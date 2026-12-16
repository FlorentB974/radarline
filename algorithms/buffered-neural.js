// Reconstruct positions using the velocities at both endpoints plus a
// learned residual. With no later fix available, fall back to forward IMM.
import { createImmTracker } from './imm-kalman.js';
import { rtsSegment, validCoverage, plausibleLeg } from './rts.js';

export function createBufferedTracker(config, models) {
  return {
    forecast: createImmTracker(config).forecast,
    segment: createReconstruction(config, models),
  };
}

// Gain 0 leaves the base Hermite curve. Gain 1 restores the training scale.
// Velocity, duration and motion guards still apply at all settings.
export function createReconstruction({ gain = 1 }, { reconstruct: weights }) {
  return function segment(history, from, to, times) {
    if (!validCoverage(history, from, to, times)) return null;
    if (Number.isFinite(gain)) {
      const scale = Math.min(1.5, Math.max(0, gain));
      const points = reconstruct(weights, history, from, to, times, scale);
      if (points) return { points, method: 'neural' };
    }
    return rtsSegment(history, from, to, times);
  };
}

const RADIANS = Math.PI / 180;
const METERS_PER_DEGREE = 6_371_008.8 * RADIANS;
const KNOTS_TO_MPS = 1852 / 3600;
const wrap = (degrees) => ((degrees + 540) % 360) - 180;

function hasVelocity(fix) {
  return (
    fix &&
    Number.isFinite(fix.gs) &&
    fix.gs > 0 &&
    fix.gs <= 750 &&
    Number.isFinite(fix.track) &&
    fix.track >= 0 &&
    fix.track <= 360
  );
}

// Leave exact straight, circular, and half-turn/half-straight legs to the
// existing RTS hypotheses. A learned residual would add drift to these paths.
function matchesRtsMotion(from, to) {
  if (Math.abs(from.gs - to.gs) > 0.25) return false;
  const east = wrap(to.lon - from.lon) * METERS_PER_DEGREE * Math.cos(from.lat * RADIANS);
  const north = (to.lat - from.lat) * METERS_PER_DEGREE;
  const distance = (((from.gs + to.gs) * KNOTS_TO_MPS) / 2) * (to.t - from.t);
  const halfTurn = (wrap(to.track - from.track) * RADIANS) / 2;
  const heading = from.track * RADIANS + halfTurn;
  if (
    Math.abs(halfTurn) < 1e-6 &&
    Math.abs(east * Math.cos(heading) - north * Math.sin(heading)) < 0.1 &&
    Math.abs(Math.hypot(east, north) - distance) < 0.01 * distance
  )
    return true;

  const chord = distance * (Math.abs(halfTurn) < 1e-8 ? 1 : Math.sin(halfTurn) / halfTurn);
  const arcEast = chord * Math.sin(heading);
  const arcNorth = chord * Math.cos(heading);
  if (Math.hypot(east - arcEast, north - arcNorth) < 1) return true;
  return [from.track, to.track].some((track) => {
    const angle = track * RADIANS;
    return (
      Math.hypot(
        east - (arcEast + distance * Math.sin(angle)) / 2,
        north - (arcNorth + distance * Math.cos(angle)) / 2,
      ) < 1
    );
  });
}

// Fixed 32 → 48 → 32 → 6 network. Each layer stores output-major rows and
// biases. Feature order, scaling and signs below are part of the trained model.
function predict(weights, features) {
  let inputs = features.map((value) => Math.asinh(value));
  for (const [layer, [rows, biases]] of weights.entries()) {
    inputs = rows.map((row, i) => {
      let sum = biases[i];
      for (let j = 0; j < row.length; j++) sum += row[j] * inputs[j];
      return layer === weights.length - 1 ? sum : Math.tanh(sum);
    });
  }
  return inputs;
}

function reconstruct(weights, fixes, from, to, times, gain) {
  const duration = to.t - from.t;
  const lonScale = METERS_PER_DEGREE * Math.cos(((from.lat + to.lat) * RADIANS) / 2);
  if (
    duration < 15 ||
    duration > 135 ||
    lonScale < METERS_PER_DEGREE * 0.015 ||
    !hasVelocity(from) ||
    !hasVelocity(to) ||
    matchesRtsMotion(from, to)
  )
    return null;

  // Express motion along and across the measured chord in metres and seconds.
  const east = wrap(to.lon - from.lon) * lonScale;
  const north = (to.lat - from.lat) * METERS_PER_DEGREE;
  const length = Math.hypot(east, north);
  const speed = length / duration;
  if (speed < 25 || speed > 380) return null;
  const x = east / length;
  const y = north / length;
  const rotate = (e, n) => [e * x + n * y, -e * y + n * x];
  function velocity(fix) {
    const magnitude = fix.gs * KNOTS_TO_MPS;
    const track = fix.track * RADIANS;
    return rotate(magnitude * Math.sin(track), magnitude * Math.cos(track));
  }

  const [along0, across0] = velocity(from);
  const [along1, across1] = velocity(to);
  const speed0 = from.gs * KNOTS_TO_MPS;
  const speed1 = to.gs * KNOTS_TO_MPS;
  // Reflect right and left turns into one orientation for inference.
  const sign = Math.sign(across0 - across1) || 1;
  const features = [
    (duration - 40) / 40,
    (speed - 140) / 90,
    (speed0 - speed1) / 12,
    (speed0 + speed1 - 2 * speed) / 12,
    (along0 - speed) / 15,
    (along1 - speed) / 15,
    (across0 * sign) / 22,
    (across1 * sign) / 22,
    ((across0 + across1) * sign) / 12,
    ((across0 - across1) * sign) / 24,
    ((across0 * sign) / speed0) * 3,
    ((across1 * sign) / speed1) * 3,
    (((speed0 + speed1) / 2 - speed) * 8) / speed,
    (along0 + along1 - 2 * speed) / 10,
    (Math.abs(across0) + Math.abs(across1)) / duration,
    ((across0 + across1) * sign) / duration,
  ];

  function addNeighbor(neighbor, anchor, along, across, anchorSpeed) {
    const dt = neighbor && neighbor.t - anchor.t;
    if (!hasVelocity(neighbor) || Math.abs(dt) < 8 || Math.abs(dt) > 75) {
      features.push(0, 0, 0, 0, 0, 0, 0, 0);
      return;
    }
    const [legAlong, legAcross] = rotate(
      (wrap(neighbor.lon - anchor.lon) * lonScale) / dt,
      ((neighbor.lat - anchor.lat) * METERS_PER_DEGREE) / dt,
    );
    const [otherAlong, otherAcross] = velocity(neighbor);
    features.push(
      1,
      Math.abs(dt) / 30,
      (neighbor.gs * KNOTS_TO_MPS - anchorSpeed) / 12,
      (along - legAlong) / 15,
      ((across - legAcross) * sign) / 18,
      ((across - otherAcross) * sign) / 30,
      (along + otherAlong - 2 * legAlong) / 8,
      ((across + otherAcross - 2 * legAcross) * sign) / 10,
    );
  }
  addNeighbor(
    fixes.findLast((fix) => fix.t < from.t),
    from,
    along0,
    across0,
    speed0,
  );
  addNeighbor(
    fixes.find((fix) => fix.t > to.t),
    to,
    along1,
    across1,
    speed1,
  );

  // The six outputs correct a cubic Hermite curve. All three basis functions
  // vanish at both ends, keeping the measured anchors fixed.
  const output = predict(weights, features);
  const alongScale =
    (duration / 8) *
    (5 + 0.33 * Math.abs(speed0 - speed1) + 0.25 * Math.abs(speed0 + speed1 - 2 * speed));
  const acrossScale =
    (duration / 8) *
    (5 + 0.24 * (Math.abs(across0) + Math.abs(across1)) + 0.4 * Math.abs(across0 + across1));
  const along = [(duration * (along0 - along1)) / 8, (duration * (2 * speed - along0 - along1)) / 8, 0];
  const across = [
    (sign * duration * (across0 - across1)) / 8,
    (-sign * duration * (across0 + across1)) / 8,
    0,
  ];
  for (let i = 0; i < 3; i++) {
    along[i] += gain * alongScale * output[i];
    across[i] += gain * acrossScale * output[i + 3];
  }

  const result = times.map((t) => {
    const fraction = (t - from.t) / duration;
    const u = 2 * fraction - 1;
    const a = 1 - u * u;
    const offset = (coefficients) =>
      a * coefficients[0] + a * u * coefficients[1] + a * u * u * coefficients[2];
    const forward = length * fraction + offset(along);
    const lateral = sign * offset(across);
    return {
      t,
      lat: from.lat + (forward * y + lateral * x) / METERS_PER_DEGREE,
      lon: wrap(from.lon + (forward * x - lateral * y) / lonScale),
    };
  });

  // Reject the whole curve if any leg, including the last one back to the
  // measured endpoint, exceeds the model's 385 m/s limit or the feed limit.
  let previous = from;
  for (const point of [...result, to]) {
    const distance = Math.hypot(
      wrap(point.lon - previous.lon) * lonScale,
      (point.lat - previous.lat) * METERS_PER_DEGREE,
    );
    if (!plausibleLeg(previous, point) || distance > 385 * (point.t - previous.t)) return null;
    previous = point;
  }
  return result;
}

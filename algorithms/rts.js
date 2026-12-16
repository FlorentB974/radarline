// Switching Rauch–Tung–Striebel smoother. For each candidate turn profile,
// estimate [east, north, east speed, north speed] forward and then backward.
// Use the likelihood of the observations to blend the resulting paths.
export function rtsSegment(history, from, to, times) {
  const points = smoothSegment(history, from, to, times);
  return points ? { points, method: 'rts' } : null;
}

const RADIANS = Math.PI / 180;
const EARTH_RADIUS_METERS = 6_371_008.8;
const KNOTS_TO_METERS_PER_SECOND = 1852 / 3600;
const MAX_GROUND_SPEED_KNOTS = 750;
const MAX_SPEED = MAX_GROUND_SPEED_KNOTS * KNOTS_TO_METERS_PER_SECOND;
const MAX_TURN_RATE = 3.6 * RADIANS;
const POSITION_VARIANCE = 14 ** 2;
const VELOCITY_VARIANCE = 2.3 ** 2;
const INITIAL_VELOCITY_VARIANCE = 25 ** 2;
const ACCELERATION_SPECTRAL_DENSITY = 0.42;
const STATE_SIZE = 4;

function matrix(entry) {
  const rows = new Array(STATE_SIZE);
  for (let i = 0; i < STATE_SIZE; i++) {
    const row = (rows[i] = new Array(STATE_SIZE));
    for (let j = 0; j < STATE_SIZE; j++) row[j] = entry(i, j);
  }
  return rows;
}

function transpose(a) {
  return matrix((i, j) => a[j][i]);
}

function multiply(a, b) {
  return matrix((i, j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j] + a[i][3] * b[3][j]);
}

function multiplyVector(a, x) {
  return a.map((row) => row.reduce((total, value, j) => total + value * x[j], 0));
}

function invertCovariance(covariance) {
  // Cholesky factorization followed by two triangular solves per column.
  const lower = matrix(() => 0);
  for (let i = 0; i < STATE_SIZE; i++) {
    for (let j = 0; j <= i; j++) {
      let value = covariance[i][j];
      for (let k = 0; k < j; k++) value -= lower[i][k] * lower[j][k];
      if (!Number.isFinite(value) || (i === j && value <= 0)) return null;
      lower[i][j] = i === j ? Math.sqrt(value) : value / lower[j][j];
    }
  }
  const inverse = matrix(() => 0);
  for (let column = 0; column < STATE_SIZE; column++) {
    const forward = [];
    for (let i = 0; i < STATE_SIZE; i++) {
      let value = Number(i === column);
      for (let j = 0; j < i; j++) value -= lower[i][j] * forward[j];
      forward[i] = value / lower[i][i];
    }
    for (let i = STATE_SIZE - 1; i >= 0; i--) {
      let value = forward[i];
      for (let j = i + 1; j < STATE_SIZE; j++) value -= lower[j][i] * inverse[j][column];
      inverse[i][column] = value / lower[i][i];
    }
  }
  return inverse;
}

function turnTransition(dt, rate) {
  const angle = rate * dt;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const along = Math.abs(rate) > 1e-8 ? sin / rate : dt;
  const across = Math.abs(rate) > 1e-8 ? (1 - cos) / rate : 0;
  return [
    [1, 0, along, -across],
    [0, 1, across, along],
    [0, 0, cos, -sin],
    [0, 0, sin, cos],
  ];
}

function processCovariance(dt, rate) {
  // Integrate isotropic white acceleration through the same turn transition.
  // The series preserve the small-turn limit when query times are close.
  const angle = rate * dt;
  const angleSquared = angle ** 2;
  const small = Math.abs(angle) < 0.01;
  const doubleIntegral = small
    ? 1 / 3 - angleSquared / 60 + angleSquared ** 2 / 2520
    : (2 * (1 - Math.sin(angle) / angle)) / angleSquared;
  const crossIntegral = small
    ? 1 / 2 - angleSquared / 24 + angleSquared ** 2 / 720
    : (1 - Math.cos(angle)) / angleSquared;
  const position = ACCELERATION_SPECTRAL_DENSITY * dt ** 3 * doubleIntegral;
  const cross = ACCELERATION_SPECTRAL_DENSITY * dt ** 2 * crossIntegral;
  const rotation = (ACCELERATION_SPECTRAL_DENSITY * dt ** 2 * angle * doubleIntegral) / 2;
  const velocity = ACCELERATION_SPECTRAL_DENSITY * dt;
  return [
    [position, 0, cross, rotation],
    [0, position, -rotation, cross],
    [cross, -rotation, velocity, 0],
    [rotation, cross, 0, velocity],
  ];
}

function update(state, observed, component, variance) {
  const residual = observed - state.mean[component];
  const prior = state.covariance;
  const innovationVariance = prior[component][component] + variance;
  const gain = prior.map((row) => row[component] / innovationVariance);
  state.mean = state.mean.map((value, i) => value + gain[i] * residual);
  state.covariance = matrix((i, j) => prior[i][j] - gain[i] * gain[j] * innovationVariance);
  return -0.5 * (Math.log(innovationVariance) + residual ** 2 / innovationVariance);
}

function signedAngle(value) {
  return Math.atan2(Math.sin(value), Math.cos(value));
}

function measuredVelocity(fix) {
  if (
    !Number.isFinite(fix.gs) ||
    fix.gs < 0 ||
    fix.gs > MAX_GROUND_SPEED_KNOTS ||
    !Number.isFinite(fix.track) ||
    fix.track < 0 ||
    fix.track > 360
  )
    return null;
  const speed = fix.gs * KNOTS_TO_METERS_PER_SECOND;
  const track = fix.track * RADIANS;
  return [speed * Math.sin(track), speed * Math.cos(track)];
}

function observedTurnRate(from, to) {
  const before = from.velocity;
  const after = to.velocity;
  if (!before || !after || Math.min(Math.hypot(...before), Math.hypot(...after)) < 20) return 0;
  const turn = signedAngle(Math.atan2(after[1], after[0]) - Math.atan2(before[1], before[0]));
  return Math.max(-MAX_TURN_RATE, Math.min(MAX_TURN_RATE, turn / (to.t - from.t)));
}

function smoothHypothesis(nodes, first, initialVelocity, hypothesis) {
  const history = [];
  // Each state is [east, north, east velocity, north velocity] in metres and seconds.
  let mean = [first.east, first.north, ...initialVelocity];
  let covariance = matrix((i, j) =>
    i === j ? (i < 2 ? POSITION_VARIANCE : INITIAL_VELOCITY_VARIANCE) : 0,
  );
  let logLikelihood = 0;
  for (const [index, node] of nodes.entries()) {
    let transition;
    let predicted;
    if (index) {
      const previous = nodes[index - 1];
      const dt = node.t - previous.t;
      const midpoint = previous.t + dt / 2;
      const rate = hypothesis.turn(midpoint, node.observedTurnRate);
      transition = turnTransition(dt, rate);
      const propagated = multiply(multiply(transition, covariance), transpose(transition));
      const process = processCovariance(dt, rate);
      predicted = {
        mean: multiplyVector(transition, mean),
        covariance: matrix((i, j) => propagated[i][j] + process[i][j]),
      };
      ({ mean, covariance } = predicted);
    }
    const state = { mean, covariance };
    if (node.fix) {
      const { fix } = node;
      if (index) {
        logLikelihood += update(state, fix.east, 0, POSITION_VARIANCE);
        logLikelihood += update(state, fix.north, 1, POSITION_VARIANCE);
      }
      if (fix.velocity) {
        logLikelihood += update(state, fix.velocity[0], 2, VELOCITY_VARIANCE);
        logLikelihood += update(state, fix.velocity[1], 3, VELOCITY_VARIANCE);
      }
    }
    ({ mean, covariance } = state);
    history.push({ mean, covariance, transition, predicted });
  }
  if (!Number.isFinite(logLikelihood)) return null;
  // Rauch–Tung–Striebel backward pass conditions each state on the whole window.
  const estimates = new Map([[nodes.at(-1).t, mean]]);
  for (let index = nodes.length - 2; index >= 0; index--) {
    const current = history[index];
    const next = history[index + 1];
    const inverse = invertCovariance(next.predicted.covariance);
    if (!inverse) return null;
    const gain = multiply(multiply(current.covariance, transpose(next.transition)), inverse);
    const correction = multiplyVector(
      gain,
      mean.map((value, i) => value - next.predicted.mean[i]),
    );
    mean = current.mean.map((value, i) => value + correction[i]);
    if (!mean.every(Number.isFinite)) return null;
    estimates.set(nodes[index].t, mean);
  }
  // The turn rate is estimated from the same observations, so avoid giving
  // their likelihood full weight a second time.
  return { estimates, logWeight: Math.log(hypothesis.prior) + logLikelihood / 2 };
}

function validPosition(point) {
  return (
    point &&
    Number.isFinite(point.lat) &&
    Math.abs(point.lat) <= 90 &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lon) <= 180
  );
}

function matchesAnchor(fix, anchor) {
  return fix.t === anchor.t && fix.lat === anchor.lat && fix.lon === anchor.lon;
}

export function validCoverage(fixes, from, to, times) {
  if (
    !Array.isArray(fixes) ||
    !Array.isArray(times) ||
    !validPosition(from) ||
    !validPosition(to) ||
    !Number.isFinite(from.t) ||
    !Number.isFinite(to.t) ||
    !(from.t < to.t)
  )
    return false;

  let previousTime = -Infinity;
  for (const fix of fixes) {
    if (!validPosition(fix) || !Number.isFinite(fix.t) || fix.t <= previousTime) return false;
    previousTime = fix.t;
  }
  if (!fixes.some((fix) => matchesAnchor(fix, from)) || !fixes.some((fix) => matchesAnchor(fix, to)))
    return false;

  previousTime = from.t;
  for (const time of times) {
    if (!Number.isFinite(time) || time <= previousTime || time >= to.t) return false;
    previousTime = time;
  }
  return true;
}

export function plausibleLeg(from, to) {
  if (!validPosition(to)) return false;
  const latDelta = (to.lat - from.lat) * RADIANS;
  const lonDelta = (to.lon - from.lon) * RADIANS;
  const half =
    Math.sin(latDelta / 2) ** 2 +
    Math.cos(from.lat * RADIANS) * Math.cos(to.lat * RADIANS) * Math.sin(lonDelta / 2) ** 2;
  const distance = 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, half)));
  return distance <= MAX_SPEED * (to.t - from.t);
}

function smoothingNodes(points, times, midpoint) {
  const lookup = new Map(points.map((point) => [point.t, point]));
  const steps = [...new Set([...lookup.keys(), ...times, midpoint])].sort((a, b) => a - b);
  const turnRates = points.slice(1).map((point, i) => observedTurnRate(points[i], point));
  let right = 1;
  return steps.map((t) => {
    while (points[right].t < t) right++;
    return { t, fix: lookup.get(t), observedTurnRate: turnRates[right - 1] };
  });
}

function turnHypotheses(from, to, turnRate, midpoint) {
  function gapTurn(shape) {
    return (time, observedTurn) => (time > from.t && time < to.t ? shape(time) : observedTurn);
  }

  const hypotheses = [{ prior: turnRate ? 0.35 : 1, turn: gapTurn(() => 0) }];
  if (turnRate) hypotheses.push({ prior: 0.45, turn: gapTurn(() => turnRate) });
  if (turnRate && Math.abs(turnRate * 2) <= MAX_TURN_RATE) {
    hypotheses.push({ prior: 0.1, turn: gapTurn((time) => (time < midpoint ? turnRate * 2 : 0)) });
    hypotheses.push({ prior: 0.1, turn: gapTurn((time) => (time > midpoint ? turnRate * 2 : 0)) });
  }
  return hypotheses;
}

// The caller supplies exactly the observations available at publication.
// Fit the delayed track between the two measured anchors, with optional
// ground velocities in knots and true degrees clockwise from north.
function smoothSegment(fixes, from, to, times) {
  if (!validCoverage(fixes, from, to, times)) return null;
  const duration = to.t - from.t;
  const cosLat = Math.cos(from.lat * RADIANS);
  if (!Number.isFinite(duration) || Math.abs(cosLat) < 0.01 || !plausibleLeg(from, to)) return null;
  if (!times.length) return [];

  const points = fixes.map((fix) => ({
    t: fix.t,
    east: signedAngle((fix.lon - from.lon) * RADIANS) * EARTH_RADIUS_METERS * cosLat,
    north: (fix.lat - from.lat) * RADIANS * EARTH_RADIUS_METERS,
    velocity: measuredVelocity(fix),
  }));
  const start = points.find((point) => point.t === from.t);
  const end = points.find((point) => point.t === to.t);
  const [first, second] = points;
  const firstInterval = second.t - first.t;
  const initialVelocity = first.velocity ?? [
    (second.east - first.east) / firstInterval,
    (second.north - first.north) / firstInterval,
  ];
  const midpoint = from.t + duration / 2;
  const nodes = smoothingNodes(points, times, midpoint);

  // Compare straight flight, a sustained turn and turns in either half of the
  // gap. Condition each hypothesis on the supplied fixes and weight by fit.
  const hypotheses = turnHypotheses(from, to, observedTurnRate(start, end), midpoint);
  const results = hypotheses
    .map((hypothesis) => smoothHypothesis(nodes, first, initialVelocity, hypothesis))
    .filter(Boolean);
  if (!results.length) return null;
  const best = Math.max(...results.map((result) => result.logWeight));
  const weights = results.map((result) => Math.exp(result.logWeight - best));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return null;
  function estimate(time, axis) {
    return (
      results.reduce((value, result, i) => value + weights[i] * result.estimates.get(time)[axis], 0) /
      total
    );
  }

  // Distribute the estimated endpoint residuals linearly to keep the measured
  // anchors exact without a position jump at either end.
  const [startError, endError] = [start, end].map((point) => [
    point.east - estimate(point.t, 0),
    point.north - estimate(point.t, 1),
  ]);
  const intermediate = times.map((t) => {
    const fraction = (t - from.t) / duration;
    const east = estimate(t, 0) + (1 - fraction) * startError[0] + fraction * endError[0];
    const north = estimate(t, 1) + (1 - fraction) * startError[1] + fraction * endError[1];
    return {
      t,
      lat: from.lat + north / (EARTH_RADIUS_METERS * RADIANS),
      lon: signedAngle(from.lon * RADIANS + east / (EARTH_RADIUS_METERS * cosLat)) / RADIANS,
    };
  });
  const sequence = [from, ...intermediate, to];
  return sequence.every((point, i) => i === 0 || plausibleLeg(sequence[i - 1], point))
    ? intermediate
    : null;
}

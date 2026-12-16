// Interacting Multiple Model (IMM) filter with straight and coordinated-turn
// motion. The turn model propagates uncertainty with a local Jacobian.
// Measurements are east/north positions. Speed and course enter only the
// fallback projection and the separate smoother for known intervals.
import { groundForecast } from './ground-vector.js';
import { rtsSegment } from './rts.js';

export function createImmTracker({ sigma = 80 }) {
  // Each run owns its own posterior and observation variance.
  const predict = Number.isFinite(sigma) && sigma > 0 ? createImm(sigma) : null;
  return {
    forecast(input) {
      const { immHistory, t, h } = input;
      const point = predict?.(immHistory, t);
      const earlier = point && predict(immHistory, t - h);
      if (!earlier) return groundForecast(input);
      return { point, earlier, method: 'imm' };
    },
    segment: rtsSegment,
  };
}

function createImm(sigma) {
  const EARTH_RADIUS_METERS = 6_371_008.8;
  const RADIANS = Math.PI / 180;
  const STATE_SIZE = 5;

  // Approximate position uncertainty includes ADS-B fix age and its rounding.
  // Process noise lets velocity drift between arrivals. The expected time spent
  // in each mode drives the Markov transition at the actual sample interval.
  const FIX_VARIANCE = sigma ** 2;
  const MAX_GROUND_SPEED_METERS_PER_SECOND = 500;
  const POSITION_JUMP_ALLOWANCE_METERS = 4 * Math.sqrt(FIX_VARIANCE);
  const STRAIGHT_ACCELERATION_NOISE = 0.25;
  const TURN_ACCELERATION_NOISE = 1;
  const STRAIGHT_TURN_VARIANCE = (0.25 * RADIANS) ** 2;
  const INITIAL_TURN_VARIANCE = (0.75 * RADIANS) ** 2;
  const TURN_RATE_NOISE = (0.04 * RADIANS) ** 2;
  const STRAIGHT_EXIT_RATE = 1 / 600;
  const TURN_EXIT_RATE = 1 / 90;

  function matrix(entry) {
    const rows = new Array(STATE_SIZE);
    for (let i = 0; i < STATE_SIZE; i++) {
      const row = (rows[i] = new Array(STATE_SIZE));
      for (let j = 0; j < STATE_SIZE; j++) row[j] = entry(i, j);
    }
    return rows;
  }

  function transformCovariance(covariance, jacobian) {
    const left = matrix((row, column) => {
      let sum = 0;
      for (let index = 0; index < STATE_SIZE; index++)
        sum += jacobian[row][index] * covariance[index][column];
      return sum;
    });
    return matrix((row, column) => {
      let sum = 0;
      for (let index = 0; index < STATE_SIZE; index++) sum += left[row][index] * jacobian[column][index];
      return sum;
    });
  }

  function mix(first, second, firstWeight) {
    const secondWeight = 1 - firstWeight;
    const state = first.state.map(
      (value, index) => firstWeight * value + secondWeight * second.state[index],
    );
    const covariance = matrix((row, column) => {
      const stateDifference = first.state[row] - second.state[row];
      const columnDifference = first.state[column] - second.state[column];
      return (
        firstWeight * first.covariance[row][column] +
        secondWeight * second.covariance[row][column] +
        firstWeight * secondWeight * stateDifference * columnDifference
      );
    });
    return { state, covariance };
  }

  // The state is east and north in metres, horizontal velocities in metres
  // per second, and counterclockwise turn rate in radians per second.
  function straighten([east, north, eastSpeed, northSpeed], seconds) {
    return {
      state: [east + eastSpeed * seconds, north + northSpeed * seconds, eastSpeed, northSpeed, 0],
      jacobian: [
        [1, 0, seconds, 0, 0],
        [0, 1, 0, seconds, 0],
        [0, 0, 1, 0, 0],
        [0, 0, 0, 1, 0],
        [0, 0, 0, 0, 0],
      ],
    };
  }

  function turn([east, north, eastSpeed, northSpeed, turnRate], seconds) {
    const angle = turnRate * seconds;
    const squared = angle ** 2;
    const sine = Math.sin(angle);
    const cosine = Math.cos(angle);
    const smallAngle = Math.abs(angle) < 1e-3;
    // Series at zero avoid cancellation in (1 - cos(angle)) and its derivative.
    const along = seconds * (smallAngle ? 1 - squared / 6 : sine / angle);
    const across = seconds * (smallAngle ? angle * (0.5 - squared / 24) : (1 - cosine) / angle);
    const alongDerivative = seconds ** 2 * (smallAngle ? -angle / 3 : (angle * cosine - sine) / squared);
    const acrossDerivative =
      seconds ** 2 * (smallAngle ? 0.5 - squared / 8 : (angle * sine + cosine - 1) / squared);
    const nextEastSpeed = cosine * eastSpeed - sine * northSpeed;
    const nextNorthSpeed = sine * eastSpeed + cosine * northSpeed;
    return {
      state: [
        east + along * eastSpeed - across * northSpeed,
        north + across * eastSpeed + along * northSpeed,
        nextEastSpeed,
        nextNorthSpeed,
        turnRate,
      ],
      jacobian: [
        [1, 0, along, -across, alongDerivative * eastSpeed - acrossDerivative * northSpeed],
        [0, 1, across, along, acrossDerivative * eastSpeed + alongDerivative * northSpeed],
        [0, 0, cosine, -sine, -seconds * nextNorthSpeed],
        [0, 0, sine, cosine, seconds * nextEastSpeed],
        [0, 0, 0, 0, 1],
      ],
    };
  }

  function predict(estimate, seconds, turning) {
    const motion = turning ? turn(estimate.state, seconds) : straighten(estimate.state, seconds);
    const covariance = transformCovariance(estimate.covariance, motion.jacobian);
    const accelerationNoise = turning ? TURN_ACCELERATION_NOISE : STRAIGHT_ACCELERATION_NOISE;
    for (let axis = 0; axis < 2; axis++) {
      const velocity = axis + 2;
      covariance[axis][axis] += (accelerationNoise * seconds ** 3) / 3;
      covariance[axis][velocity] += (accelerationNoise * seconds ** 2) / 2;
      covariance[velocity][axis] += (accelerationNoise * seconds ** 2) / 2;
      covariance[velocity][velocity] += accelerationNoise * seconds;
    }
    covariance[4][4] += turning ? TURN_RATE_NOISE * seconds : STRAIGHT_TURN_VARIANCE;
    return { state: motion.state, covariance };
  }

  function predictModes({ straight, turning, straightProbability, turningProbability }, seconds) {
    const exitRate = STRAIGHT_EXIT_RATE + TURN_EXIT_RATE;
    // Closed-form two-state transitions over the time between observations.
    const transition = -Math.expm1(-exitRate * seconds) / exitRate;
    const turnFromStraight = STRAIGHT_EXIT_RATE * transition;
    const straightFromTurn = TURN_EXIT_RATE * transition;
    const straightStays = straightProbability * (1 - turnFromStraight);
    const straightStarts = turningProbability * straightFromTurn;
    const turnStarts = straightProbability * turnFromStraight;
    const turnStays = turningProbability * (1 - straightFromTurn);
    const nextStraightProbability = straightStays + straightStarts;
    const nextTurningProbability = turnStarts + turnStays;
    return {
      straight: predict(mix(straight, turning, straightStays / nextStraightProbability), seconds, false),
      turning: predict(mix(straight, turning, turnStarts / nextTurningProbability), seconds, true),
      straightProbability: nextStraightProbability,
      turningProbability: nextTurningProbability,
    };
  }

  function observePosition(estimate, position) {
    let { state, covariance } = estimate;
    let logLikelihood = 0;
    // The two position observations have independent noise. Assimilating them
    // in sequence also obtains the joint likelihood without inverting a matrix.
    for (let axis = 0; axis < 2; axis++) {
      const innovation = position[axis] - state[axis];
      const variance = covariance[axis][axis] + FIX_VARIANCE;
      const gain = covariance.map((row) => row[axis] / variance);
      const jacobian = matrix(
        (row, column) => Number(row === column) - (column === axis ? gain[row] : 0),
      );
      const updated = transformCovariance(covariance, jacobian);
      // Joseph covariance update preserves the symmetry and non-negativity of P.
      covariance = matrix(
        (row, column) => updated[row][column] + FIX_VARIANCE * gain[row] * gain[column],
      );
      state = state.map((value, index) => value + gain[index] * innovation);
      logLikelihood -= (Math.log(variance) + innovation ** 2 / variance) / 2;
    }
    return { state, covariance, logLikelihood };
  }

  function observeModes(modes, position) {
    const straight = observePosition(modes.straight, position);
    const turning = observePosition(modes.turning, position);
    const logOdds =
      Math.log(modes.straightProbability) -
      Math.log(modes.turningProbability) +
      straight.logLikelihood -
      turning.logLikelihood;
    return {
      straight,
      turning,
      straightProbability: 1 / (1 + Math.exp(-logOdds)),
      turningProbability: 1 / (1 + Math.exp(logOdds)),
    };
  }

  function localFrame({ latitude, longitude }) {
    const lat = latitude * RADIANS;
    const lon = longitude * RADIANS;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    return {
      toLocal(fix) {
        const fixLat = fix.latitude * RADIANS;
        const longitudeOffset = fix.longitude * RADIANS - lon;
        const east = Math.cos(fixLat) * Math.sin(longitudeOffset);
        const north = cosLat * Math.sin(fixLat) - sinLat * Math.cos(fixLat) * Math.cos(longitudeOffset);
        const up = sinLat * Math.sin(fixLat) + cosLat * Math.cos(fixLat) * Math.cos(longitudeOffset);
        const length = Math.hypot(east, north);
        if (length < 1e-12) return up < 0 ? null : [0, 0];
        // Azimuthal equidistant projection keeps the short arc across ±180°.
        const scale = (EARTH_RADIUS_METERS * Math.atan2(length, up)) / length;
        return [east * scale, north * scale];
      },
      toGeographic(east, north) {
        const distance = Math.hypot(east, north);
        if (!Number.isFinite(distance) || distance >= Math.PI * EARTH_RADIUS_METERS) return null;
        if (distance === 0) return { latitude, longitude };
        const angle = distance / EARTH_RADIUS_METERS;
        const radial = Math.cos(angle);
        const scale = Math.sin(angle) / distance;
        const northward = north * scale;
        const eastward = east * scale;
        const vertical = radial * sinLat + northward * cosLat;
        const radialHorizontal = radial * cosLat - northward * sinLat;
        const longitudeRadians = lon + Math.atan2(eastward, radialHorizontal);
        return {
          latitude: Math.atan2(vertical, Math.hypot(radialHorizontal, eastward)) / RADIANS,
          longitude: Math.atan2(Math.sin(longitudeRadians), Math.cos(longitudeRadians)) / RADIANS,
        };
      },
    };
  }

  function validFix(fix) {
    return (
      fix &&
      Number.isFinite(fix.observedAtMs) &&
      Number.isFinite(fix.latitude) &&
      Math.abs(fix.latitude) <= 90 &&
      Number.isFinite(fix.longitude) &&
      Math.abs(fix.longitude) <= 180
    );
  }

  function plausibleStep(from, to) {
    const halfLatitudeDelta = ((to.latitude - from.latitude) * RADIANS) / 2;
    const halfLongitudeDelta = ((to.longitude - from.longitude) * RADIANS) / 2;
    const haversine =
      Math.sin(halfLatitudeDelta) ** 2 +
      Math.cos(from.latitude * RADIANS) *
        Math.cos(to.latitude * RADIANS) *
        Math.sin(halfLongitudeDelta) ** 2;
    const distance = 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(haversine)));
    const elapsedSeconds = (to.observedAtMs - from.observedAtMs) / 1000;
    return (
      elapsedSeconds > 0 &&
      distance <= MAX_GROUND_SPEED_METERS_PER_SECOND * elapsedSeconds + POSITION_JUMP_ALLOWANCE_METERS
    );
  }

  function initialModes(first, second, seconds) {
    const state = [
      second[0],
      second[1],
      (second[0] - first[0]) / seconds,
      (second[1] - first[1]) / seconds,
      0,
    ];
    const positionVelocityCovariance = FIX_VARIANCE / seconds;
    const velocityVariance = (2 * FIX_VARIANCE) / seconds ** 2 + 5 ** 2;
    const covariance = matrix((row, column) => {
      if (row === column && row < 2) return FIX_VARIANCE;
      if (row === column && row < 4) return velocityVariance;
      return Math.abs(row - column) === 2 && row < 4 && column < 4 ? positionVelocityCovariance : 0;
    });
    covariance[4][4] = STRAIGHT_TURN_VARIANCE;
    const turnCovariance = covariance.map((row) => [...row]);
    turnCovariance[4][4] = INITIAL_TURN_VARIANCE;
    return {
      straight: { state, covariance },
      turning: { state, covariance: turnCovariance },
      straightProbability: 0.9,
      turningProbability: 0.1,
    };
  }

  // The frame is centred on the most recent fix. Cache that posterior
  // for a sequence of target times before the next report arrives.
  let posterior;
  function assimilate(history) {
    const fixes = history.map((p) => ({ observedAtMs: p.t * 1000, latitude: p.lat, longitude: p.lon }));
    const frame = localFrame(fixes.at(-1));
    const positions = [];
    let previous;
    for (const fix of fixes) {
      if (!validFix(fix) || (previous && !plausibleStep(previous, fix))) return null;
      const position = frame.toLocal(fix);
      if (!position) return null;
      positions.push(position);
      previous = fix;
    }
    const dt = (i) => (fixes[i].observedAtMs - fixes[i - 1].observedAtMs) / 1000;
    let modes = initialModes(positions[0], positions[1], dt(1));
    for (let i = 2; i < positions.length; i++) {
      modes = observeModes(predictModes(modes, dt(i)), positions[i]);
    }
    return { modes, frame, fixes };
  }

  return function forecastPosition(history, t) {
    if (
      !Array.isArray(history) ||
      history.length < 2 ||
      !Number.isFinite(t) ||
      !history.at(-1) ||
      t <= history.at(-1).t ||
      !history.every(Boolean)
    )
      return null;
    const same =
      posterior &&
      posterior.fixes.length === history.length &&
      posterior.fixes.every(
        (p, i) =>
          p.latitude === history[i].lat &&
          p.longitude === history[i].lon &&
          p.observedAtMs === history[i].t * 1000,
      );
    if (!same) posterior = assimilate(history);
    if (!posterior) return null;
    const { modes, frame, fixes } = posterior;
    const forecast = predictModes(modes, (t * 1000 - fixes.at(-1).observedAtMs) / 1000);
    const { state, covariance } = mix(forecast.straight, forecast.turning, forecast.straightProbability);
    const location = frame.toGeographic(state[0], state[1]);
    const eastVariance = covariance[0][0];
    const northVariance = covariance[1][1];
    const crossCovariance = (covariance[0][1] + covariance[1][0]) / 2;
    const variance =
      (eastVariance + northVariance + Math.hypot(eastVariance - northVariance, 2 * crossCovariance)) / 2;
    if (!location || !Number.isFinite(variance) || variance <= 0) return null;
    return {
      lat: location.latitude,
      lon: location.longitude,
      uncertaintyMeters: Math.sqrt(variance),
      turnProb: forecast.turningProbability,
    };
  };
}

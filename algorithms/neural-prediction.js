// Direct displacement prediction from a maximum of four measured fixes.
// Only measurements at or before the target can enter this model, even
// when the playback delay makes later reports available.
import { clamp, components, KNOTS_TO_MPS, RADIANS, project, wrap } from './geo.js';
import { groundVector } from './ground-vector.js';

export function createNeuralPredictor({ poll }, models) {
  const weights = poll < 15 ? models.weights : models.slow;
  return {
    forecast({ history, dt, h }) {
      return {
        point: projectFlight(weights, history, dt),
        earlier: projectFlight(weights, history, dt - h),
        method: 'forecast',
      };
    },
  };
}

// For live comparisons, pass null as the model to get the vector baseline.
export function projectFlight(model, history, seconds) {
  const fix = history.at(-1);
  if (!model || seconds <= 0) return groundVector(fix, seconds);

  const speed = fix.gs * KNOTS_TO_MPS;
  const scale = Math.min(0.4, (seconds + 5) * 0.005);
  let forwardRatio = 1,
    sideRatio = 0;
  // Predict in the original frame and a mirror image. Undo the lateral
  // reflection before averaging so left and right turns are symmetric.
  for (const sign of [1, -1]) {
    const [along, across] = forward(model, pack(history, seconds, sign));
    forwardRatio += along * 0.5 * scale;
    sideRatio += sign * across * 0.5 * scale;
  }

  // Cap displacement at the distance covered at 750 kt over this horizon.
  const length = Math.min(
    speed * seconds,
    (750 * KNOTS_TO_MPS * seconds) / Math.max(0.01, Math.hypot(forwardRatio, sideRatio)),
  );
  return project(fix, length * forwardRatio, length * sideRatio);
}

// Two hidden layers use tanh. The two output neurons are linear.
function forward(layers, inputs) {
  for (let layer = 0; layer < layers.length; layer++) {
    const [weights, biases] = layers[layer];
    inputs = biases.map((bias, i) => {
      const row = weights[i];
      let sum = bias;
      for (let j = 0; j < inputs.length; j++) sum += row[j] * inputs[j];
      return layer === layers.length - 1 ? sum : Math.tanh(sum);
    });
  }
  return inputs;
}

// 5 current speed and horizon terms + 3 intervals of 16 features = 53 inputs.
// Keep order and normalization constants in sync with the trained weights.
function pack(history, h, sign) {
  const v = history.at(-1).gs * KNOTS_TO_MPS;
  const features = [(v - 130) / 90, 80 / v, (h - 20) / 25, h / (h + 10), ((h / 30) * (v - 130)) / 90];
  for (let i = 1; i <= 3; i++) {
    const b = history.at(-i),
      a = history.at(-i - 1);
    if (!a) {
      features.push(...Array(16).fill(0));
      continue;
    }
    const t = b.t - a.t,
      s = b.gs * KNOTS_TO_MPS,
      u = a.gs * KNOTS_TO_MPS;
    const [along, across] = components(a, b, b.track);
    const r = sign * across;
    const delta = wrap(b.track - a.track) * RADIANS * sign;
    const turn = Math.atan2(-r, along);
    const mid = Math.atan2(Math.sin(delta / 2 - turn), Math.cos(delta / 2 - turn));
    const rate = delta / Math.max(3, t);
    features.push(
      1,
      (t - 15) / 20,
      (s - u) / 12,
      (s - u) / Math.max(t, 2),
      (along / t - s) / 14,
      r / t / 14,
      Math.sin(delta) * 2,
      (1 - Math.cos(delta)) * 2,
      rate * 35,
      ((-r / t / s) * 50) / Math.max(t, 3),
      (Math.hypot(along, r) / t - (s + u) / 2) / 8,
      mid * 10,
      Math.sin(turn) * 3,
      (Math.sin(delta) * u + (2 * r) / t) / 12,
      rate * h,
      ((s - u) * h) / Math.max(3, t) / 15,
    );
  }
  return features.map((v) => clamp(v, -4, 4));
}

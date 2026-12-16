// Hold the last observed speed and ground track constant. The distance
// grows with actual fix age even when an old report was received recently.
import { interpolate, KNOTS_TO_MPS, project } from './geo.js';

export function groundVector(fix, seconds) {
  return project(fix, seconds * (fix.gs * KNOTS_TO_MPS), 0);
}

export function groundForecast({ history, dt, h }) {
  const last = history.at(-1);
  return {
    point: groundVector(last, dt),
    earlier: groundVector(last, dt - h),
    method: 'vector',
  };
}

// With fixes either side of the target, connect the measured positions.
// This is also the final fallback when a curve fails its plausibility checks.
export function linearSegment(history, from, to) {
  return {
    point: (t) => interpolate(from, to, t),
    method: 'linear',
  };
}

export const groundTracker = { forecast: groundForecast, segment: linearSegment };

import { distance, interpolate } from '../algorithms/geo.js';
import { groundVector } from '../algorithms/ground-vector.js';

// Choose the last sample at or before the playhead. Rounding to the nearest
// sample can reveal the next poll before it arrives.
export function indexAt(points, t) {
  let lo = 0,
    hi = points.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (points[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function recordedAt(raw, t) {
  const i = indexAt(raw, t);
  return raw[i].t === t ? raw[i] : interpolate(raw[i], raw[i + 1], t);
}

// Display only. Scores and exports always use the original simulator rows.
export function playbackRow(run, i, ref) {
  const a = run.rows[i],
    b = run.rows[i + 1];
  if (a.t === ref.t || !a.position || !b) return a;
  const forecasting = a.method === 'vector' || a.method === 'imm' || a.method === 'forecast';
  if (forecasting && ref.t - a.a.t > run.c.horizon)
    return { ...a, t: ref.t, method: 'expired', position: null, err: null };

  // At a correction, continue the old velocity for the remaining fraction of
  // a sample (at most 0.5 s). Never ease towards a yet-unseen measurement.
  const position =
    b.position && a.available === b.available && a.a === b.a
      ? interpolate(a.position, b.position, ref.t)
      : { ...a.position, ...groundVector(a.position, ref.t - a.t), t: ref.t };
  return { ...a, t: ref.t, position, err: distance(position, ref) };
}

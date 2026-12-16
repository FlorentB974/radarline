// Run direct estimators against the same held-out ADS-B measurements.
// Each fix has a measurement time (t) and a reception time (poll) in seconds.
import { clamp, delta, distance, interpolate, norm, tangent } from './geo.js';
import { linearSegment } from './ground-vector.js';

export function prepare(flight) {
  // Reserve the third report and every fourth one thereafter. Keep both
  // endpoints and remove all held-out reports before sampling either run.
  const raw = flight.truth.map(([t, lat, lon, gs, track], i, all) => ({
    t,
    lat,
    lon,
    gs,
    track,
    test: i % 4 === 2 && i < all.length - 1,
  }));
  const observations = raw.filter((p) => !p.test);
  const test = raw.filter((p) => p.test);
  const end = raw.at(-1).t;
  const grid = Array.from({ length: Math.floor(end * 2) + 1 }, (_, i) => i / 2);
  const times = [...new Set([...grid, end, ...test.map((p) => p.t)])].sort((a, b) => a - b);
  let j = 0;
  const ref = times.map((t) => {
    while (j + 1 < raw.length && raw[j + 1].t <= t) j++;
    return raw[j].t === t ? raw[j] : interpolate(raw[j], raw[j + 1], t);
  });
  return { flight, raw, observations, test, end, ref, times };
}

function sample(data, cfg, gap) {
  if (!Number.isFinite(cfg.poll) || cfg.poll <= 0)
    throw new RangeError('Polling interval must be positive');
  const fixes = [],
    pool = data.observations;
  let repeated = 0,
    skipped = 0,
    j = 0;
  for (let poll = 0; poll <= Math.ceil(data.end); poll += cfg.poll) {
    // Preserve the initial seed even if an outage starts at zero.
    if (gap.length > 0 && poll >= gap.start && poll < gap.start + gap.length && poll > 0) {
      skipped++;
      continue;
    }
    while (j + 1 < pool.length && pool[j + 1].t <= poll) j++;
    const p = pool[j];
    if (fixes.at(-1)?.t === p.t) {
      repeated++;
      continue;
    }
    fixes.push({ ...p, poll, gs: clamp(p.gs + cfg.speed, 1, 750), track: norm(p.track + cfg.angle) });
  }
  return { fixes, repeated, skipped };
}

function rmse(values) {
  return values.length ? Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length) : null;
}

export function stats(rows) {
  const ok = rows.filter((q) => q.position);
  const errors = ok.map((q) => q.err).sort((a, b) => a - b);
  const quantile = (f) => errors[Math.ceil(errors.length * f) - 1] ?? null;
  return {
    total: rows.length,
    n: errors.length,
    coverage: rows.length ? (100 * errors.length) / rows.length : 0,
    rmse: rmse(errors),
    median: quantile(0.5),
    p90: quantile(0.9),
    worst: quantile(1),
    speed: rmse(ok.map((q) => q.position.gs - q.ref.gs)),
    angle: rmse(ok.map((q) => delta(q.position.track - q.ref.track))),
  };
}

// Group by BOTH endpoint index and report count. Using all available fixes
// from the end of an interval would leak later observations into earlier rows.
function queueSegment(groups, fixes, idx, query) {
  const { a, b, available } = query;
  const key = idx + '-' + available;
  if (!groups.has(key)) {
    const neighbors = fixes
      .slice(Math.max(0, idx - 16), Math.min(available, idx + 18))
      .filter((p) => p.t >= a.t - 180 && p.t <= b.t + 300);
    groups.set(key, { neighbors, queries: [] });
  }
  groups.get(key).queries.push(query);
}

// Use a common precision for nearly coincident derivative samples.
const timeKey = (t) => Math.round(t * 1e7);

function reconstructGroup(tracker, { neighbors, queries }) {
  const { a, b } = queries[0];
  const ticks = new Set();
  for (const q of queries) {
    const h = Math.min(0.2, (q.t - a.t) * 0.4, (b.t - q.t) * 0.4);
    q.before = q.t - h;
    q.after = q.t + h;
    for (const u of [q.before, q.t, q.after]) ticks.add(timeKey(u));
  }
  const times = [...ticks].sort((a, b) => a - b).map((tick) => tick / 1e7);
  const result = tracker.segment(neighbors, a, b, times) ?? linearSegment(neighbors, a, b);
  // Linear interpolation is analytic at any instant. Only sampled curves
  // need the rounded lookup, keeping the chord's full derivative precision.
  const map = result.points && new Map(result.points.map((p) => [timeKey(p.t), p]));
  const point = result.point ?? ((t) => map.get(timeKey(t)));
  for (const q of queries) {
    q.method = result.method;
    q.position = { ...point(q.t), ...tangent(point(q.before), point(q.after), q.after - q.before) };
  }
}

export function createSimulator(makeTracker) {
  function simulate(data, config, gap = { start: 0, length: 0 }) {
    const c = { ...config },
      delay = c.buffer ? c.delay : 0;
    const tracker = makeTracker(c);
    const sampling = sample(data, c, gap),
      fixes = sampling.fixes,
      groups = new Map();
    let available = 0,
      idx = 0,
      lastCache = -1,
      history,
      immHistory;
    const rows = data.ref.map((ref) => {
      // The display clock selects the target position. The wall clock controls
      // which replies have arrived. A delayed run can see beyond the target.
      const t = ref.t,
        wall = t + delay;
      while (available < fixes.length && fixes[available].poll <= wall + 1e-8) available++;
      while (idx + 1 < available && fixes[idx + 1].t <= t) idx++;
      const a = fixes[idx],
        b = idx + 1 < available ? fixes[idx + 1] : null;
      const q = { t, ref, wall, a, b, available, method: 'expired', position: null, err: null };
      if (a.t === t) {
        q.position = a;
        q.method = 'fix';
        return q;
      }
      // A forward-only tracker has no segment estimator, so later fixes
      // cannot enter its forecast even when they have already arrived.
      if (b && tracker.segment) {
        queueSegment(groups, fixes, idx, q);
        return q;
      }
      const dt = t - a.t;
      if (dt > c.horizon) return q;
      if (lastCache !== idx) {
        lastCache = idx;
        history = fixes.slice(Math.max(0, idx + 1 - c.history), idx + 1);
        immHistory = fixes.slice(Math.max(0, idx - 7), idx + 1).filter((p) => p.t >= a.t - 180);
      }
      // Differentiate this forecast with a frozen history. A discontinuous
      // correction at the next poll must not count as aircraft acceleration.
      const h = Math.min(0.2, dt * 0.45);
      const { point, earlier, method } = tracker.forecast({ history, immHistory, t, dt, h });
      q.method = method;
      q.position = { ...point, ...tangent(earlier, point, h), t };
      return q;
    });
    for (const group of groups.values()) reconstructGroup(tracker, group);
    for (const q of rows) if (q.position) q.err = distance(q.position, q.ref);
    const tests = rows.filter((q) => q.ref.test);
    return { c, delay, ...sampling, rows, tests, stats: stats(tests) };
  }
  return { prepare, simulate, stats, delta, norm, clamp, distance };
}

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAlgorithms } from '../algorithms/index.js';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const weights = (name) => json('../algorithms/weights/' + name + '.json');
const { Simulator, projectFlight } = createAlgorithms({
  weights: weights('weights'),
  slow: weights('slow'),
  reconstruct: weights('reconstruct'),
});

const flights = json('../data/flights.json');
const coast = flights.find((f) => f.name === 'Sydney Coast');
const defaults = {
  method: 'hybrid',
  poll: 30,
  buffer: true,
  delay: 45,
  history: 4,
  gain: 1,
  sigma: 80,
  speed: 0,
  angle: 0,
  horizon: 75,
};

function replay(options, flight = coast, outage = 0) {
  return Simulator.simulate(
    Simulator.prepare(flight),
    { ...defaults, ...options },
    {
      start: 120,
      length: outage,
    },
  );
}
const at = (run, t) => run.rows.find((row) => row.t === t);

test('Sydney Coast reproduces the direct estimators on the same 42 withheld fixes', () => {
  // Method, polling seconds, delay seconds, active estimator at 03:54, RMSE in metres.
  for (const [method, poll, delay, mode, rmse] of [
    ['plain', 60, 0, 'vector', 1673.7],
    ['imm', 30, 0, 'imm', 798.7],
    ['imm', 30, 45, 'rts', 184.2],
    ['predict', 2, 0, 'forecast', 40.0],
    ['buffer', 30, 300, 'neural', 181.1],
    ['hybrid', 30, 0, 'forecast', 289.7],
    ['hybrid', 30, 45, 'neural', 45.8],
  ]) {
    const run = replay({ method, poll, delay });
    assert.equal(run.stats.n, 42);
    assert.equal(run.stats.coverage, 100);
    assert.equal(at(run, 234).method, mode);
    assert.ok(Math.abs(run.stats.rmse - rmse) < 0.1, method + ' RMSE ' + run.stats.rmse);
  }
});

test('withheld coordinates affect scores but never feed the estimators', () => {
  const changed = structuredClone(coast);
  for (let i = 2; i < changed.truth.length - 1; i += 4) changed.truth[i][1] += 0.01;
  const normal = replay({ poll: 2 });
  const altered = replay({ poll: 2 }, changed);
  assert.deepEqual(normal.fixes, altered.fixes);
  assert.deepEqual(
    normal.tests.map((q) => q.position),
    altered.tests.map((q) => q.position),
  );
  assert.notEqual(normal.stats.rmse, altered.stats.rmse);
});

test('an observation at 238.17 s only becomes available at its 240 s poll', () => {
  const early = at(replay({ delay: 5 }), 234);
  const ready = at(replay({ delay: 6 }), 234);
  assert.equal(early.method, 'forecast');
  assert.equal(early.b, null);
  assert.equal(ready.method, 'neural');
  assert.equal(ready.b.t, 238.17);
  assert.equal(ready.b.poll, 240);
  assert.deepEqual(early.position, at(replay({ buffer: false, delay: 300 }), 234).position);
  assert.deepEqual(early.position, at(replay({ method: 'predict', delay: 6 }), 234).position);
});

test('changes after the reception cutoff cannot alter earlier predictions or smoothing', () => {
  const changed = structuredClone(coast);
  for (const fix of changed.truth) if (fix[0] > 240) fix[2] += 0.002;
  for (const method of ['imm', 'buffer', 'hybrid', 'predict', 'plain']) {
    const prefix = (flight) =>
      replay({ method, delay: 6 }, flight)
        .rows.filter((q) => q.wall <= 240)
        .map((q) => q.position);
    assert.deepEqual(prefix(changed), prefix(coast), method);
  }
});

test('outage suppresses three polls, expires stale forecasts and counts missing scores', () => {
  const direct = replay({ buffer: false }, coast, 90);
  const delayed = replay({ delay: 45 }, coast, 90);
  assert.equal(direct.skipped, 3);
  assert.equal(at(direct, 164).position, null);
  assert.equal(at(direct, 164).err, null);
  assert.equal(at(direct, 210).method, 'forecast');
  assert.equal(at(delayed, 164).method, 'expired');
  assert.equal(at(delayed, 165).method, 'neural');
  assert.equal(direct.stats.n, 37);
  assert.equal(delayed.stats.n, 41);
  assert.equal(direct.stats.total, 42);
  assert.equal(Simulator.stats([at(direct, 164)]).rmse, null);
});

test('tuning changes the appropriate estimator', () => {
  const error = (options) => at(replay(options), 234).err;
  const imm = { method: 'imm', buffer: false };
  assert.notEqual(error(imm), error({ ...imm, sigma: 200 }));
  assert.equal(error(imm), error({ ...imm, speed: 15, angle: 10 }));
  assert.notEqual(error({ gain: 0 }), error({ gain: 1 }));
  assert.notEqual(error({ history: 1, delay: 0 }), error({ history: 4, delay: 0 }));
});

test('a sparse capture deduplicates polls and wraps course and errors across north', () => {
  const capture = {
    truth: [
      [0, 0, 0, 100, 359],
      [10, 0.005, 0, 100, 1],
      [20, 0.01, 0, 100, 359],
      [30, 0.015, 0, 100, 1],
      [40, 0.02, 0, 100, 359],
      [50, 0.025, 0, 100, 1],
    ],
  };
  const run = replay({ method: 'plain', poll: 2, buffer: false, angle: 2, speed: 10 }, capture);
  assert.equal(run.fixes.length, 5);
  assert.equal(run.repeated, 21);
  assert.equal(run.fixes[0].gs, 110);
  assert.equal(run.fixes[0].track, 1);
  assert.equal(at(run, 5).ref.track, 0);
  assert.equal(Simulator.delta(1 - 359), 2);
  assert.equal(Simulator.delta(359 - 1), -2);
});

test('all recordings yield finite map and telemetry samples within the reception window', () => {
  for (const flight of flights) {
    const run = replay({ poll: 10, delay: 15 }, flight);
    assert.ok(run.fixes.every((fix) => fix.t <= fix.poll));
    for (const row of run.rows) {
      assert.ok(row.a.t <= row.t && row.a.poll <= row.wall);
      if (row.b) assert.ok(row.b.t > row.t && row.b.poll <= row.wall);
      const { lat, lon, track, gs } = row.position;
      assert.ok([lat, lon, track, gs, row.err].every(Number.isFinite), flight.name);
      assert.ok(track >= 0 && track < 360);
    }
  }
});

test('the vector endpoint travels one nautical mile at 120 kt over 30 seconds', () => {
  const start = { lat: 0, lon: 0, gs: 120, track: 90, t: 0 };
  const end = projectFlight(null, [start], 30);
  assert.ok(Math.abs(Simulator.distance(start, end) - 1852) < 0.01);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAlgorithms } from '../algorithms/index.js';
import { benchmark, numericBytes, weightBytes } from '../src/resources.js';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const models = Object.fromEntries(
  ['weights', 'slow', 'reconstruct'].map((name) => [
    name,
    json('../algorithms/weights/' + name + '.json'),
  ]),
);
const { Simulator } = createAlgorithms(models);
const data = Simulator.prepare(json('../data/flights.json')[0]);
const config = { method: 'plain', poll: 30, buffer: true, delay: 45, history: 4, horizon: 75 };
const gap = { start: 120, length: 30 };

test('result size counts shared positions once and excludes the input recording', () => {
  const fix = { t: 5, lat: 1, lon: 2 };
  const row = { method: 'fix', position: fix, ref: data.ref[0], err: 0 };
  assert.equal(numericBytes({ fixes: [fix], rows: [row], tests: [row] }, data.ref), 4 * 8);
});

test('weight sizes count the selected prediction network and the reconstruction network', () => {
  assert.deepEqual(weightBytes(models, 30), {
    plain: 0,
    imm: 0,
    predict: 4914 * 8,
    buffer: 3350 * 8,
    hybrid: (4914 + 3350) * 8,
  });
  const asymmetric = { weights: [1], slow: [2, 3], reconstruct: [4] };
  assert.equal(weightBytes(asymmetric, 14).hybrid, 16);
  assert.equal(weightBytes(asymmetric, 15).hybrid, 24);
});

test('every method runs on the same clip and settings, excluding warmup and timing outliers', async () => {
  const counts = {};
  let clock = 0;
  const methods = ['plain', 'imm', 'predict', 'buffer', 'hybrid'];
  const results = await benchmark({
    methods,
    config,
    data,
    gap,
    now: () => clock,
    next: () => true,
    simulate(clip, settings, outage) {
      assert.equal(clip, data);
      assert.deepEqual(outage, gap);
      const method = settings.method;
      assert.deepEqual(settings, { ...config, method });
      const i = counts[method] ?? 0;
      counts[method] = i + 1;
      clock += [99, 10, 12, 11, 9, 50][i];
      return i ? null : Simulator.simulate(clip, settings, outage);
    },
  });
  assert.deepEqual(Object.keys(results), methods);
  for (const method of methods) {
    assert.equal(counts[method], 6);
    assert.equal(results[method].ms, 11);
    assert.ok(results[method].bytes > 0);
  }
  assert.equal(config.method, 'plain');
});

test('fast replays are timed in batches and cancellation stops the next trial', async () => {
  let calls = 0;
  const options = {
    methods: ['plain'],
    config,
    data,
    gap,
    now: () => Math.floor(calls / 4),
    simulate: () => ({ count: ++calls }),
    next: () => true,
  };
  const { plain } = await benchmark(options);
  assert.equal(plain.ms, 0.25);
  calls = 0;
  assert.equal(await benchmark({ ...options, next: () => calls === 0 }), null);
  assert.equal(calls, 1);
});

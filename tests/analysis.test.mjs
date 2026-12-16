import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';

const script = buildSync({
  stdin: {
    contents: `
      export * from './src/app.js';
      export { analysisView, algorithmsView } from './src/views.js';
      export { startSweep, sweepData } from './src/sweep.js';
      export { DATA } from './src/models.js';`,
    resolveDir: process.cwd(),
  },
  external: ['radarline:sources'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'lab',
}).outputFiles[0].text;

function comparison() {
  const sweep = { isConnected: true };
  const context = {
    document: { querySelector: () => sweep, querySelectorAll: () => [] },
    setTimeout: (fn) => fn(),
    require: () => ({ codeFiles: {} }),
  };
  runInNewContext(script, context);
  const lab = context.lab;
  lab.state.configs = Object.keys(lab.methods).map((method) => lab.caption(method, 30, 0));
  return { lab, sweep };
}

test('paired errors use only fixes available to all runs, including the fifth', () => {
  const { lab } = comparison();
  lab.state.configs[4].horizon = 10;
  lab.setup(0);
  const common = lab.runs[4].tests.filter((q) => q.position).map((q) => q.t);
  assert.ok(common.length && common.length < lab.runs[0].stats.n);
  const expected = lab.runs.map((run) => {
    const errors = run.tests.filter((q) => common.includes(q.t)).map((q) => q.err);
    return lab.meters(Math.sqrt(errors.reduce((sum, e) => sum + e * e, 0) / common.length));
  });
  const html = lab.analysisView();
  assert.ok(html.includes(`Paired RMSE (${common.length})</td><td>${expected.join('</td><td>')}</td>`));
  assert.match(lab.algorithmsView(), /data-use="4"/);
});

test('sweep rows can apply a single setting to all five runs without changing the originals', async () => {
  const { lab, sweep } = comparison();
  const clip = lab.DATA.flights[0];
  lab.DATA.flights.push({ ...clip, truth: clip.truth.slice(0, 7) });
  lab.setup(lab.DATA.flights.length - 1);
  await lab.startSweep('delay');
  assert.match(sweep.innerHTML, /Run E/);
  for (const { configs, v, stats } of lab.sweepData) {
    assert.equal(stats.length, 5);
    assert.equal(configs.length, 5);
    configs.forEach((config, i) => {
      const original = lab.state.configs[i];
      assert.equal(original.buffer, false);
      assert.equal(config.method, original.method);
      assert.equal(config.delay, v);
      assert.equal(config.buffer, v > 0);
    });
  }
});

test('add and remove keep the selected recording, run settings and hidden layers aligned', () => {
  const { lab } = comparison();
  lab.loadCase(0);
  const { state, letters } = lab;
  const t = state.t,
    original = lab.runs[1];
  state.shown[letters.length] = false;
  lab.addRun();
  assert.equal(lab.runs.length, 3);
  assert.equal(lab.runs[1], original);
  assert.equal(state.configs[2].poll, state.configs[0].poll);
  state.shown[2] = false;
  state.tuning[2] = true;
  state.configs[2].poll = 10;
  lab.solve(2);
  assert.equal(lab.runs[0].c.poll, 30);
  lab.addRun();
  lab.removeRun(1);
  assert.deepEqual(Array.from(state.shown), [true, false, true, true, true, false]);
  assert.equal(lab.runs[1].c.poll, 10);
  assert.equal(state.tuning[1], true);
  assert.equal(state.t, t);
  lab.removeRun(0);
  lab.removeRun(0);
  assert.equal(lab.runs.length, 2);
  assert.equal(state.shown[letters.length], false);
});

test('compare all replaces duplicate algorithms with five independent copies of A’s settings', () => {
  const { lab } = comparison();
  lab.loadCase(1);
  const { state } = lab;
  const base = { ...state.configs[0] };
  lab.compareAll();
  lab.addRun();
  assert.equal(lab.runs.length, 5);
  assert.equal(new Set(state.configs).size, 5);
  assert.deepEqual(new Set(lab.runs.map((r) => r.c.method)), new Set(Object.keys(lab.methods)));
  for (const { c } of lab.runs) assert.deepEqual({ ...c }, { ...base, method: c.method });
  assert.match(lab.simulatorView(), /Run E algorithm/);
  lab.loadCase(0);
  assert.equal(lab.runs.length, 2);
  assert.doesNotMatch(lab.simulatorView(), /Run C algorithm/);
});

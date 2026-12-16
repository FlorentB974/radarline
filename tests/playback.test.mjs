import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild';
import { distance } from '../algorithms/geo.js';
import { indexAt, recordedAt, playbackRow } from '../src/playback.js';

const start = { t: 0, lat: 0, lon: 0, track: 359, gs: 120 };
const end = { ...start, t: 0.5, lat: 0.0003, track: 1 };
const rows = [
  { t: 0, position: start, a: start, available: 1 },
  { t: 0.5, position: end, a: start, available: 1 },
];

test('playback follows fractional times through north without changing simulator samples', () => {
  const original = structuredClone(rows);
  const raw = [start, end];
  const positions = new Set();
  for (let i = 0; i <= 30; i++) {
    const t = i / 60;
    const ref = recordedAt(raw, t);
    const row = playbackRow({ rows }, indexAt(rows, t), ref);
    positions.add(row.position.lat);
    assert.equal(row.position.track, ref.track);
    if (i === 15) assert.equal(row.position.track, 0);
  }
  assert.equal(positions.size, 31);
  assert.deepEqual(rows, original);
});

test('the recorded plane passes through fixes between simulator samples', () => {
  const turn = { ...start, t: 0.19, lon: 0.0001 };
  const raw = [start, turn, end];
  assert.equal(recordedAt(raw, turn.t), turn);
  assert.equal(recordedAt(raw, end.t), end);
  assert.equal(recordedAt(raw, 0.1).lat, start.lat);
});

test('a poll correction is not blended into the preceding forecast', () => {
  const correction = { ...rows[1], available: 2, position: { ...end, lon: 1 } };
  const run = { rows: [rows[0], correction] };
  const ref = recordedAt([start, end], 0.49);
  const frame = playbackRow(run, indexAt(run.rows, ref.t), ref);
  assert.ok(Math.abs(distance(start, frame.position) - (120 * 1852 * ref.t) / 3600) < 0.01);
  assert.equal(frame.err, distance(frame.position, ref));
  assert.equal(playbackRow(run, indexAt(run.rows, end.t), end), correction);
});

test('expired estimates stay absent until a fresh sample arrives', () => {
  const missing = { ...rows[0], position: null, err: null };
  const run = { rows: [missing, rows[1]] };
  const ref = recordedAt([start, end], 0.4);
  assert.equal(playbackRow(run, indexAt(run.rows, ref.t), ref).position, null);
});

test('fractional frames respect the forecast horizon even before the next sample', () => {
  const run = {
    c: { horizon: 5 },
    rows: [
      { ...rows[0], method: 'vector', a: { ...start, t: -4.75 } },
      { ...rows[1], position: null, err: null },
    ],
  };
  assert.ok(playbackRow(run, 0, recordedAt([start, end], 0.25)).position);
  const expired = playbackRow(run, 0, recordedAt([start, end], 0.26));
  assert.equal(expired.position, null);
  assert.equal(expired.err, null);
  assert.equal(expired.method, 'expired');
  // A correction on the next poll cannot revive the forecast prematurely.
  run.rows[1] = { ...rows[1], available: 2 };
  assert.equal(playbackRow(run, 0, recordedAt([start, end], 0.26)).position, null);
});

test('the simulator paints a new aircraft position on every animation frame between samples', async () => {
  const script = buildSync({
    entryPoints: ['src/controls.js'],
    external: ['radarline:sources'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'controls',
  }).outputFiles[0].text;
  const events = {},
    positions = new Set();
  let next;
  const noop = () => {};
  // Capture the last plane drawn on the map (the recording) on each frame.
  let plane;
  function element(selector) {
    const ctx = new Proxy(
      {
        translate(x, y) {
          if (selector === '#route') plane = [x, y].join(',');
        },
      },
      { get: (target, key) => target[key] ?? noop },
    );
    return {
      ownerDocument: { defaultView: context.window },
      addEventListener: noop,
      getBoundingClientRect: () => ({ width: 810, height: 430 }),
      getContext: () => ctx,
      style: { setProperty: noop },
      classList: { toggle: noop },
      setAttribute: noop,
    };
  }
  const elements = new Map([['#geo', { textContent: gzipSync('[]').toString('base64') }]]);
  const context = {
    window: new EventTarget(),
    location: { hash: '' },
    scrollTo: noop,
    document: {
      body: { style: {} },
      fonts: { ready: Promise.resolve() },
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element(selector));
        return elements.get(selector);
      },
      querySelectorAll: () => [],
      createElement: element,
      addEventListener(type, listener) {
        events[type] = listener;
      },
    },
    require: () => ({ codeFiles: {} }),
    atob,
    Response,
    Blob,
    DecompressionStream,
    Path2D: class {},
    performance: { now: () => 0 },
    requestAnimationFrame(callback) {
      next = callback;
    },
    cancelAnimationFrame: noop,
  };
  runInNewContext(script, context);
  await context.controls.initialise();
  events.keydown({ code: 'Space', target: { matches: noop, closest: noop }, preventDefault: noop });
  for (let i = 1; i <= 6; i++) {
    plane = null;
    next((i * 1000) / 60);
    assert.ok(plane, 'expected a plane on frame ' + i);
    positions.add(plane);
  }
  assert.equal(positions.size, 6);
});

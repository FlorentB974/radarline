import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';

// Run the actual dialog (including its click and poll handlers) under a virtual clock.
const script = buildSync({
  entryPoints: ['src/live.js'],
  external: ['radarline:sources'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'live',
}).outputFiles[0].text;

const epoch = 1797462969000;
function aircraft(hex, i) {
  return { hex, lat: -33.9, lon: 151 + i / 100, gs: 165, alt_baro: 5000, track: 90, seen_pos: 1 };
}
function capture(reply, local = false) {
  const dialog = new EventTarget();
  dialog.open = true;
  dialog.close = () => {
    dialog.open = false;
    dialog.dispatchEvent(new Event('close'));
  };
  const root = { isConnected: true, querySelector: () => ({}) };
  const timers = new Map();
  const requests = [];
  let now = epoch,
    imported;
  const context = {
    location: new URL(local ? 'http://127.0.0.1:4173/' : 'https://florentb974.github.io/radarline/'),
    window: new EventTarget(),
    document: {
      body: { hasAttribute: (k) => k === 'data-receiver' && local },
      querySelector: (k) => (k === '#dialog' ? dialog : {}),
      getElementById: (k) =>
        k === 'dialog' ? dialog : k === 'capture' ? root : { innerHTML: 'AvioADSB' },
    },
    require: () => ({ codeFiles: {} }),
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    setTimeout(fn, ms) {
      timers.set(fn, now + ms);
      return fn;
    },
    clearTimeout(fn) {
      timers.delete(fn);
    },
    setInterval() {},
    clearInterval() {},
    AbortController,
    fetch(url, options) {
      const i = requests.length;
      requests.push({ url, options });
      const body = reply(i, now);
      return body instanceof Response ? body : Response.json(body);
    },
  };
  runInNewContext(script, context);
  context.live.openLive((flight) => {
    imported = flight;
  });
  async function step() {
    await new Promise(setImmediate);
    const [fn, when] = [...timers].sort((a, b) => a[1] - b[1])[0];
    timers.delete(fn);
    now = when;
    await fn();
    return now - epoch;
  }
  function click(cp) {
    root.onclick({ target: { dataset: { cp } } });
  }
  return { requests, root, timers, step, click, dialog, result: () => imported };
}

test('Live on Pages collects six distinct fixes on one aircraft and imports them', async () => {
  const c = capture((i, now) => ({
    now,
    ac: [
      ...(i === 0 ? [aircraft('000001', i)] : []), // The first aircraft leaves the area.
      aircraft('ab0123', i),
      { ...aircraft('123456', i), alt_baro: 'ground' },
    ],
  }));
  assert.equal(c.requests.length, 1);
  assert.equal(c.requests[0].url, 'https://avioadsb.org/v1/point/-33.95/151.17/60');
  for (let i = 1; i <= 5; i++) {
    assert.equal(await c.step(), i * 11000);
    assert.doesNotMatch(c.root.innerHTML, /ab0123|123456/);
    if (i < 5) {
      c.click('open');
      assert.equal(c.result(), undefined);
    }
  }
  c.click('open');
  assert.equal(c.result().source, 'avio');
  assert.deepEqual(
    Array.from(c.result().truth, (p) => p[0]),
    [0, 11, 22, 33, 44, 55],
  );
  assert.equal(c.timers.size, 0);
});

test('the local receiver skips repeated measurements and cancels polling on close', async () => {
  const [sample] = JSON.parse(readFileSync(new URL('../data/live.json', import.meta.url))).aircraft;
  const c = capture(
    (i, now) => ({
      now,
      aircraft: [{ ...sample, age: i === 1 ? 11 : 0 }],
    }),
    true,
  );
  assert.equal(c.requests[0]?.url, '/api/live');
  await c.step();
  await c.step();
  assert.match(c.root.innerHTML, /1 fix ·/);
  c.dialog.close();
  assert.equal(c.timers.size, 0);
});

test('reconnecting waits for the next poll and cannot import a partial track', async () => {
  const c = capture((i, now) => ({ now, ac: [aircraft('111111', i)] }));
  await new Promise(setImmediate);
  c.click('toggle');
  c.click('toggle');
  assert.equal(c.requests.length, 1);
  assert.equal(await c.step(), 11000);
  assert.match(c.root.innerHTML, /2 of 6 fixes collected/);
  c.click('open');
  assert.equal(c.result(), undefined);
});

test('a failed feed stops after three attempts and never presents a saved fix as live', async () => {
  const c = capture(() => new Response(null, { status: 503 }));
  assert.equal(await c.step(), 30000);
  assert.equal(await c.step(), 60000);
  assert.equal(c.timers.size, 0);
  assert.match(c.root.innerHTML, /Capture paused/);
  assert.doesNotMatch(c.root.innerHTML, /1 fix|capture-track/);
});

test('rate limits delay the next request and a manual track selection stays pinned', async () => {
  const c = capture((i, now) =>
    i === 0
      ? new Response(null, { status: 429, headers: { 'Retry-After': '62' } })
      : { now, ac: [...(i === 1 ? [aircraft('111111', i)] : []), aircraft('222222', i)] },
  );
  assert.equal(await c.step(), 62000);
  const id = c.root.innerHTML.match(/<option value="(\w+)"/)[1];
  c.root.onchange({ target: { id: 'capture-track', value: id } });
  for (let i = 0; i < 5; i++) await c.step();
  c.click('open');
  assert.equal(c.result(), undefined);
  assert.match(c.root.innerHTML, /6 fixes ·/);
  c.click('toggle');
  assert.equal(c.timers.size, 0);
});

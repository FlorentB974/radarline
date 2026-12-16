import { $, icon } from './icons.js';
import { cam, context, path, dot, text, plane } from './map.js';
import {
  state,
  data,
  current,
  ref,
  now,
  runs,
  end,
  clamp,
  palette,
  letters,
  duration,
  number,
  meters,
  unit,
  F,
  utc,
  methodName,
} from './app.js';
import { drawInspector } from './views.js';
import { playbackRow, recordedAt } from './playback.js';

const recorded = palette.length - 1;

function playbackFrame() {
  const reference = recordedAt(data.raw, state.t);
  return { reference, rows: runs.map((run) => playbackRow(run, current, reference)) };
}

// Prefer the original upper-left / lower-right pair. When runs converge,
// try the opposite side and the rows just above and below existing labels.
function labelSlot([x, y], i, width, labels, planes) {
  const sides = [x - width - 27, x + 27];
  if (x <= 132 || (i % 2 && x <= cam.w - 138)) sides.reverse();
  if (cam.w < 450) sides.push(9, cam.w);
  const rows = i % 2 ? [y + 26, y - 56] : [y - 56, y + 26];
  rows.push(y - 13);
  for (const { top } of labels) rows.push(top - 31, top + 31);
  for (const [, b] of planes) rows.push(b - 43, b + 18);
  rows.push(55, cam.h - 48);
  let fallback,
    clearance = -Infinity;
  for (const row of rows) {
    const top = clamp(row, 55, cam.h - 48);
    const right = cam.w - width - (top < 177 ? 55 : 9);
    for (const side of sides) {
      const left = clamp(side, 9, right);
      if (
        labels.some(
          (l) => Math.abs(l.top - top) < 30 && left < l.left + l.width + 5 && left + width + 5 > l.left,
        )
      )
        continue;
      const slot = { left, top, width };
      const gap = Math.min(
        ...planes.map(([a, b]) => Math.max(left - a, a - left - width, top - b, b - top - 25)),
      );
      if (gap >= 16) return slot;
      if (gap > clearance) {
        fallback = slot;
        clearance = gap;
      }
    }
  }
  return fallback;
}

function drawLabels(g, positions, rows, src) {
  const labels = [],
    planes = positions.filter(Boolean);
  if (state.shown[recorded]) planes.push(src);
  for (const [i, p] of positions.entries()) {
    if (!p || p[0] < 0 || p[1] < 0 || p[0] > cam.w || p[1] > cam.h) continue;
    const label = letters[i] + '  ' + meters(rows[i].err),
      slot = labelSlot(p, i, label.length * 7.2 + 18, labels, planes);
    if (!slot) continue;
    const { left, top, width } = slot;
    path(g, [p, [clamp(p[0], left, left + width), top + 13]], palette[i] + 'b0', 1);
    labels.push({ ...slot, label, color: palette[i] });
  }
  // Paint text last, above every connector.
  for (const { left, top, width, label, color } of labels) {
    g.fillStyle = '#0a151fee';
    g.strokeStyle = color + 'aa';
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(left, top, width, 25, 4);
    g.fill();
    g.stroke();
    text(g, left + width / 2, top + 13, label, color, 11.6, 620, 'center', true);
  }
}
function drawMap({ reference: r, rows } = playbackFrame()) {
  if (!$('#route') || !cam.project) return;
  const [g, w, h] = context('route'),
    xy = cam.locate,
    t = r.t,
    src = xy(r),
    [x, y] = src;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (state.shown[recorded]) {
    path(g, [src, ...data.raw.filter((p) => p.t > t).map(xy)], '#d5eaf080', 1.8, [3, 6]);
  }
  for (let i = runs.length - 1; i >= 0; i--) {
    if (!state.shown[i]) continue;
    const run = runs[i],
      clr = palette[i];
    g.globalAlpha = state.focus !== null && i !== state.focus ? 0.28 : 1;
    let pts = [],
      last;
    const line = () => {
      path(g, pts, '#050a0ebe', 5.5);
      path(g, pts, clr, 2.45);
      pts = [];
    };
    for (let j = 0; j <= current; j++) {
      const p = run.rows[j];
      if (!p.position) {
        line();
        last = null;
        continue;
      }
      const coord = xy(p.position);
      if (
        last &&
        last.available !== p.available &&
        Math.hypot(coord[0] - pts.at(-1)[0], coord[1] - pts.at(-1)[1]) > 4
      ) {
        const from = pts.at(-1);
        line();
        path(g, [from, coord], clr + 'ae', 1.4, [2, 4]);
      }
      pts.push(coord);
      last = p;
    }
    if (last && last.t < t && rows[i].position) pts.push(xy(rows[i].position));
    line();
    for (const f of run.fixes) {
      if (f.poll > t + run.delay || f.t > t) break;
      dot(g, ...xy(f), run.c.poll < 10 ? 1.8 : 3.4, '#0b1b22', clr, 1.45);
    }
    g.globalAlpha = 1;
  }
  if (state.shown[recorded]) {
    const pts = data.raw
      .filter((p) => p.t <= t)
      .map(xy)
      .concat([src]);
    path(g, pts, '#061218a3', 3.2, [3, 6]);
    path(g, pts, '#f4faf9', 1.5, [3, 6]);
    dot(g, ...pts[0], 4, '#0c1721', '#e8f4ff', 1.8);
  }
  const positions = rows.map((row, i) => state.shown[i] && row.position && xy(row.position));
  for (let i = positions.length - 1; i >= 0; i--) {
    const p = positions[i];
    if (!p) continue;
    const [a, b] = p,
      dist = Math.hypot(a - x, b - y);
    if (state.shown[recorded] && dist > 18) path(g, [p, src], palette[i] + '86', 1.25, [2, 4]);
    dot(g, ...p, 8, palette[i] + '40');
    dot(g, ...p, 4.6, palette[i], '#09151e', 1.5);
    if ((!state.shown[recorded] || dist > 29) && w > 450)
      plane(g, a, b, rows[i].position.track, palette[i], 0.86);
  }
  if (state.shown[recorded]) {
    dot(g, x, y, 20, '#c4f5ff15', '#dbf3ff52', 1);
    plane(g, x, y, r.track, '#f6feff', 1.03);
  }
  drawLabels(g, positions, rows, src);
  const bx = w - 34,
    by = h - 50;
  if (w > 560) {
    text(g, bx, by - 20, 'N', '#acbdc7', 10, 660, 'center', true);
    path(
      g,
      [
        [bx - 5, by + 5],
        [bx, by - 10],
        [bx + 5, by + 5],
        [bx, by + 1],
        [bx - 5, by + 5],
      ],
      '#bed0da',
      1.35,
    );
  }
}
function valueAt(i, j, key) {
  if (i === recorded) return data.ref[j][key];
  const q = runs[i].rows[j];
  return key === 'err' ? q.err : (q.position?.[key] ?? null);
}
function chartX(el, x) {
  const rect = el.getBoundingClientRect();
  return clamp((x - rect.left - 6) / (rect.width - 66), 0, 1) * end();
}
function drawSeries(g, w, h, key) {
  const x = (t) => 6 + ((w - 66) * t) / end(),
    H = h - (key === 'track' ? 23 : 7),
    top = 9;
  const layers = [...runs.keys()];
  if (key !== 'err') layers.push(recorded);
  const indices = layers.filter((i) => state.shown[i]).reverse();
  const vals = indices
    .flatMap((i) => data.times.map((_, j) => valueAt(i, j, key)))
    .filter(Number.isFinite);
  let lo = 0,
    hi = 100;
  if (key === 'err') {
    const max = Math.max(10, ...vals),
      base = 10 ** Math.floor(Math.log10(max));
    hi = Math.ceil(max / base) * base;
  } else if (key === 'track') hi = 360;
  else if (vals.length) {
    lo = Math.floor(Math.min(...vals) / 50) * 50;
    hi = Math.max(lo + 50, Math.ceil(Math.max(...vals) / 50) * 50);
  }
  const y = (v) => H - ((H - top) * (v - lo)) / (hi - lo);
  if (state.gap.length > 0) {
    g.fillStyle = '#ffc17a15';
    g.fillRect(
      x(state.gap.start),
      0,
      x(Math.min(end(), state.gap.start + state.gap.length)) - x(state.gap.start),
      H + 2,
    );
  }
  for (let j = 0; j < 3; j++) {
    const val = lo + (j * (hi - lo)) / 2;
    path(
      g,
      [
        [6, y(val)],
        [w - 60, y(val)],
      ],
      j === 1 ? '#293944' : '#22303a',
      0.85,
      [3, 4],
    );
    text(
      g,
      w - 6,
      y(val),
      key === 'err' && val >= 1000
        ? Number((val / 1000).toFixed(2)) + 'k'
        : Math.round(val) + (key === 'track' ? '°' : ''),
      '#91a1b1',
      10,
      500,
      'right',
      true,
    );
  }
  const n = w < 460 ? 3 : 5;
  for (let k = 0; k <= n; k++) {
    const t = k === n ? end() : Math.min(end(), end() > 285 ? (300 * k) / n : (k * end()) / n);
    path(
      g,
      [
        [x(t), 0],
        [x(t), H + 7],
      ],
      '#24323d',
      0.8,
    );
    if (key === 'track')
      text(
        g,
        x(t),
        h - 8,
        duration(t),
        '#8fa1b2',
        10,
        500,
        k === 0 ? 'left' : k === n ? 'right' : 'center',
        true,
      );
  }
  g.lineJoin = 'round';
  for (const i of indices) {
    let pts = [],
      prev = null;
    const finish = () => {
      path(g, pts, palette[i], i === recorded ? 1.3 : 1.65, i === recorded ? [4, 4] : []);
      pts = [];
    };
    for (let j = 0; j < data.times.length; j++) {
      const v = valueAt(i, j, key);
      if (v == null) {
        finish();
        prev = null;
        continue;
      }
      if (key === 'track' && prev !== null && Math.abs(prev - v) > 180) finish();
      pts.push([x(data.times[j]), y(v)]);
      prev = v;
    }
    finish();
  }
  return { x, y, H, layers, indices };
}

// Only the cursor and readings move during playback. Cache the static traces
// until a full render (settings, layers, resize, etc.) replaces them.
const plots = new WeakMap();
function drawPlot(key, frame, advancing) {
  const el = $('#' + key);
  if (!el) return;
  const [g, w, h] = context(key);
  if (!el.width || !el.height) return;
  let plot = plots.get(el);
  if (!advancing || !plot || plot.canvas.width !== el.width || plot.canvas.height !== el.height) {
    const canvas = plot?.canvas ?? document.createElement('canvas');
    canvas.width = el.width;
    canvas.height = el.height;
    const background = canvas.getContext('2d');
    background.setTransform(g.getTransform());
    plot = { canvas, ...drawSeries(background, w, h, key) };
    plots.set(el, plot);
  }
  g.drawImage(plot.canvas, 0, 0, w, h);
  const { x, y, H, indices } = plot,
    cursor = x(state.t);
  const reading = (i) => {
    if (i === recorded) return frame.reference[key];
    const row = frame.rows[i];
    return key === 'err' ? row.err : row.position?.[key];
  };
  path(
    g,
    [
      [cursor, 0],
      [cursor, H + 6],
    ],
    '#c7dfebaa',
    1,
  );
  for (const i of indices) {
    const v = reading(i);
    if (v != null) dot(g, cursor, y(v), 3.6, palette[i], '#111b24', 1.3);
  }
  const readings = plot.layers
    .map((i) => {
      const v = reading(i);
      return `<b class="c${i}">${i === recorded ? 'R' : letters[i]} <span>${state.shown[i] && v != null ? (key === 'err' ? meters(v) : key === 'track' ? number(v, 1) + '°' : number(v, 1)) : '—'}</span></b>`;
    })
    .join('');
  if (readings !== plot.readings) {
    $('#v' + key).innerHTML = readings;
    plot.readings = readings;
  }
}
function tick({ advancing = false, sampleChanged = true } = {}) {
  if (state.view === 'C') return;
  const frame =
    state.view === 'A' ? playbackFrame() : { reference: ref(), rows: runs.map((_, i) => now(i)) };
  if (state.view === 'A') drawMap(frame);
  for (const key of ['err', 'gs', 'track']) drawPlot(key, frame, advancing);
  if ($('#seek')) {
    $('#seek').value = state.t;
    $('#seek').style.setProperty('--fill', (state.t * 100) / end() + '%');
    const time = duration(state.t);
    if ($('#playtime').textContent !== time) $('#playtime').textContent = time;
  }
  if (state.view === 'A') {
    const r = frame.reference;
    const hud = (el, name, size, value) => {
      if (el.textContent !== value) el.innerHTML = icon(name, size) + value;
    };
    hud($('#utc'), 'clock', 14, utc(F(), r.t));
    hud($('#gsh'), 'speed', 16, unit(r.gs, 'kt'));
    hud($('#trkh'), 'direction', 15, unit(r.track, '°', 1) + ' TRK');
    for (const i of runs.keys()) {
      const v = frame.rows[i],
        el = $('#phase' + i);
      if (el.textContent !== methodName[v.method]) el.textContent = methodName[v.method];
      el.classList.toggle('lost', !v.position);
    }
  } else if (sampleChanged) drawInspector();
}

export { tick, chartX, drawMap };

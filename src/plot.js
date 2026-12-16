import { $, icon } from './icons.js';
import { cam, context, path, dot, text, merc, plane } from './map.js';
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

const xy = (p) => cam.project(...merc(p.lat, p.lon));

function annotation(g, p, label, i, x, y) {
  const [a, b] = p,
    clr = palette[i];
  const width = label.length * 7.2 + 18,
    left = clamp(x, 9, cam.w - width - 9),
    top = clamp(y, 9, cam.h - 46);
  path(
    g,
    [
      [a, b],
      [clamp(a, left, left + width), top + 13],
    ],
    clr + 'b0',
    1,
  );
  g.fillStyle = '#0a151fee';
  g.strokeStyle = clr + 'aa';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(left, top, width, 25, 4);
  g.fill();
  g.stroke();
  text(g, left + width / 2, top + 13, label, clr, 11.6, 620, 'center', true);
}
function drawMap() {
  if (!$('#route') || !cam.project) return;
  const [g, w, h] = context('route'),
    r = ref(),
    t = r.t,
    src = xy(r),
    [x, y] = src;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (state.shown[2]) {
    path(g, [src, ...data.raw.filter((p) => p.t > t).map(xy)], '#d5eaf080', 1.8, [3, 6]);
  }
  for (const i of [1, 0]) {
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
    line();
    for (const f of run.fixes) {
      if (f.poll > t + run.delay || f.t > t) break;
      dot(g, ...xy(f), run.c.poll < 10 ? 1.8 : 3.4, '#0b1b22', clr, 1.45);
    }
    g.globalAlpha = 1;
  }
  if (state.shown[2]) {
    const pts = data.raw
      .filter((p) => p.t <= t)
      .map(xy)
      .concat([src]);
    path(g, pts, '#061218a3', 3.2, [3, 6]);
    path(g, pts, '#f4faf9', 1.5, [3, 6]);
    dot(g, ...pts[0], 4, '#0c1721', '#e8f4ff', 1.8);
  }
  const positions = [0, 1].map((i) => now(i).position && xy(now(i).position));
  for (const i of [1, 0]) {
    const p = positions[i];
    if (!p || !state.shown[i]) continue;
    const [a, b] = p,
      dist = Math.hypot(a - x, b - y);
    if (state.shown[2] && dist > 18) path(g, [p, src], palette[i] + '86', 1.25, [2, 4]);
    dot(g, ...p, 8, palette[i] + '40');
    dot(g, ...p, 4.6, palette[i], '#09151e', 1.5);
    if ((!state.shown[2] || dist > 29) && w > 450)
      plane(g, a, b, now(i).position.track, palette[i], 0.86);
  }
  if (state.shown[2]) {
    dot(g, x, y, 20, '#c4f5ff15', '#dbf3ff52', 1);
    plane(g, x, y, r.track, '#f6feff', 1.03);
  }
  for (const i of [0, 1]) {
    const p = positions[i];
    if (!p || !state.shown[i]) continue;
    const [a, b] = p,
      left = i === 0 ? a > 132 || a > w * 0.7 : a > w - 138;
    let shift = i === 0 ? -56 : 26;
    if (b + shift < 55 && i === 0) shift = 22;
    if (b + shift > h - 48 && i === 1) shift = -60;
    const label = letters[i] + '  ' + meters(now(i).err);
    if (a >= 0 && b >= 0 && a <= w && b <= h)
      annotation(g, p, label, i, a + (left ? -label.length * 7.2 - 45 : 27), b + shift);
  }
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
  if (i === 2) return key === 'err' ? null : data.ref[j][key];
  const q = runs[i].rows[j];
  return key === 'err' ? q.err : (q.position?.[key] ?? null);
}
function chartX(el, x) {
  const rect = el.getBoundingClientRect();
  return clamp((x - rect.left - 6) / (rect.width - 66), 0, 1) * end();
}
function drawPlot(key) {
  const el = $('#' + key);
  if (!el) return;
  const [g, w, h] = context(key),
    x = (t) => 6 + ((w - 66) * t) / end(),
    H = h - (key === 'track' ? 23 : 7),
    top = 9;
  const indices = [2, 1, 0].filter((i) => state.shown[i] && (key !== 'err' || i !== 2));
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
  const cursor = x(data.times[current]);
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
      path(g, pts, palette[i], i === 2 ? 1.3 : 1.65, i === 2 ? [4, 4] : []);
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
    const v = valueAt(i, current, key);
    if (v != null) dot(g, cursor, y(v), 3.6, palette[i], '#111b24', 1.3);
  }
  $('#v' + key).innerHTML = [0, 1, 2]
    .filter((i) => i !== 2 || key !== 'err')
    .map((i) => {
      const v = valueAt(i, current, key);
      return `<b class="c${i}">${i === 2 ? 'R' : letters[i]} <span>${state.shown[i] && v != null ? (key === 'err' ? meters(v) : key === 'track' ? number(v, 1) + '°' : number(v, 1)) : '—'}</span></b>`;
    })
    .join('');
}
function tick() {
  const r = ref(),
    t = r.t;
  if ($('#seek')) {
    $('#seek').value = state.t;
    $('#seek').style.setProperty('--fill', (state.t * 100) / end() + '%');
    $('#playtime').textContent = duration(state.t);
  }
  if (state.view === 'A') {
    $('#utc').innerHTML = icon('clock', 14) + utc(F(), t);
    $('#gsh').innerHTML = icon('speed', 16) + unit(r.gs, 'kt');
    $('#trkh').innerHTML = icon('direction', 15) + unit(r.track, '°', 1) + ' TRK';
    for (const i of [0, 1]) {
      const v = now(i),
        el = $('#phase' + i);
      el.textContent = methodName[v.method];
      el.classList.toggle('lost', !v.position);
    }
    drawMap();
  } else if (state.view === 'B') drawInspector();
  if (state.view !== 'C') for (const key of ['err', 'gs', 'track']) drawPlot(key);
}

export { tick, chartX, drawMap };

import { F, state, runs, current } from './app.js';
import { $ } from './icons.js';

let tiles = [],
  cam = {};
function setTiles(list) {
  tiles = list;
}
function context(name) {
  const c = $('#' + name);
  if (!c) return;
  const box = c.getBoundingClientRect(),
    w = box.width,
    h = box.height,
    d = Math.min(2, window.devicePixelRatio || 1);
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
    c.width = Math.round(w * d);
    c.height = Math.round(h * d);
  }
  const ctx = c.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return [ctx, w, h];
}
function path(ctx, pts, color, width = 1, dash = []) {
  if (!pts.length) return;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}
function dot(ctx, x, y, r, fill, edge, width = 1) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  if (edge) {
    ctx.strokeStyle = edge;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}
function text(ctx, x, y, str, color, size = 11, weight = 550, align = 'center', mono = false) {
  ctx.fillStyle = color;
  ctx.font = weight + ' ' + size + 'px ' + (mono ? 'monospace' : 'DM, sans-serif');
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function merc(lat, lon) {
  return [((lon + 180) / 360) * 1024, 512 * (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI)];
}
function toXY(p) {
  return cam.project(...merc(p[1], p[2]));
}
function fitCamera(w, h) {
  const all = F().truth.concat(
    ...runs.map((run) =>
      run.rows
        .filter((p, j) => p.position && (j % 3 === 0 || j === current || j === run.rows.length - 1))
        .map((p) => [p.t, p.position.lat, p.position.lon]),
    ),
  );
  const pts = all.map((q) => merc(q[1], q[2])),
    xx = pts.map((q) => q[0]),
    yy = pts.map((q) => q[1]);
  const a = Math.min(...xx),
    b = Math.max(...xx),
    c = Math.min(...yy),
    d = Math.max(...yy);
  const scale = Math.min((w * 0.76) / (b - a || 1), (h - 143) / (d - c || 1)) * state.zoom;
  const cx = (a + b) / 2,
    cy = (c + d) / 2;
  const project = (x, y) => [
    w * 0.515 + state.x + (x - cx) * scale,
    h * 0.526 + state.y + (y - cy) * scale,
  ];
  // The route samples stay put until the camera moves. Only the fractional
  // playhead positions need a new Mercator projection on each frame.
  const projected = new WeakMap();
  const locate = (p) => {
    if (!projected.has(p)) projected.set(p, project(...merc(p.lat, p.lon)));
    return projected.get(p);
  };
  cam = { scale, project, locate, cx, cy, w, h };
}
function buildMap() {
  if (!$('#land')) return;
  const [g, w, h] = context('land');
  fitCamera(w, h);
  g.fillStyle = '#09151f';
  g.fillRect(0, 0, w, h);
  const labels = [],
    visible = [];
  for (const t of tiles) {
    const f = 2 ** (10 - t.z),
      scale = (cam.scale * f) / (t.e || 4096);
    const [x, y] = cam.project(t.x * f, t.y * f),
      sz = cam.scale * f;
    if (x > w || y > h || x + sz < 0 || y + sz < 0) continue;
    visible.push([x, y, sz]);
    g.save();
    g.beginPath();
    g.rect(x - 0.35, y - 0.35, sz + 0.7, sz + 0.7);
    g.clip();
    g.fillStyle = '#182e37';
    g.fillRect(x - 1, y - 1, sz + 2, sz + 2);
    for (const [k, col, lw] of [
      ['built', '#1b343f', 0],
      ['park', '#15383a', 0],
      ['street', '#344e5b', 0.5],
      ['road', '#44606b', 0.82],
      ['water', '#09151f', 0],
      ['runway', '#6a8798', 1.6],
    ]) {
      const rings = t.geo[k];
      if (!rings) continue;
      g.beginPath();
      for (const pts of rings)
        for (let i = 0; i < pts.length; i += 2) {
          const a = x + pts[i] * scale,
            b = y + pts[i + 1] * scale;
          if (!i) g.moveTo(a, b);
          else g.lineTo(a, b);
        }
      if (lw) {
        g.strokeStyle = col;
        g.lineWidth = lw;
        g.stroke();
      } else {
        g.fillStyle = col;
        g.fill('nonzero');
        if (k === 'water') {
          g.strokeStyle = '#446680';
          g.lineWidth = 0.75;
          g.stroke();
        }
      }
    }
    for (const [s, tx, ty, k, r] of t.labels) {
      if (tx < 0 || ty < 0 || tx >= t.e || ty >= t.e) continue;
      labels.push([s, x + tx * scale, y + ty * scale, k, r]);
    }
    g.restore();
  }
  const unit = cam.scale * Math.pow(2, Math.round(Math.log2(95 / cam.scale)));
  const [ox, oy] = cam.project(0, 0);
  for (let x = ox % unit; x < w; x += unit) {
    path(
      g,
      [
        [x, 0],
        [x, h],
      ],
      '#9ebedf19',
      0.7,
    );
    for (let y = oy % unit; y < h; y += unit) {
      path(
        g,
        [
          [x - 3, y],
          [x + 3, y],
        ],
        '#a7bede48',
        1,
      );
      path(
        g,
        [
          [x, y - 3],
          [x, y + 3],
        ],
        '#a7bede48',
        1,
      );
    }
  }
  for (let y = oy % unit; y < h; y += unit)
    path(
      g,
      [
        [0, y],
        [w, y],
      ],
      '#9ebedf19',
      0.7,
    );
  const taken = [[0, 0, 305, 55]];
  let placed = 0;
  labels.sort((a, b) => (a[3] === 'airport' ? -10 : a[4]) - (b[3] === 'airport' ? -10 : b[4]));
  for (const [s, x, y, k, r] of labels) {
    if (x < 40 || x > w - 44 || y < 22 || y > h - 28 || placed > 17) continue;
    if (taken.some(([a, b, c, d]) => x > a - 42 && x < c + 42 && y > b - 28 && y < d + 28)) continue;
    const airport = k === 'airport',
      big = k === 'city',
      label = airport || big ? s.toUpperCase() : s;
    text(
      g,
      x,
      y,
      label,
      airport ? '#a2b9ca' : big ? '#98afc4' : '#849eb6',
      big ? 14 : airport ? 11 : 10.6,
      airport ? 650 : 560,
    );
    if (airport) dot(g, x - 24, y, 3, '#97b0c6');
    taken.push([x - label.length * 3, y - 6, x + label.length * 3, y + 6]);
    placed++;
  }
  if (state.flight === 0) {
    const [x, y] = toXY([0, -34.02, 151.436]);
    g.letterSpacing = '3px';
    text(g, x, y, 'TASMAN SEA', '#567485', 11, 550);
    g.letterSpacing = '0px';
  }
  let lat = F().truth[0][1];
  const unitNm = (cam.scale * 1024 * 1.852) / (40075 * Math.cos((lat * Math.PI) / 180));
  const nm = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].filter((a) => a * unitNm < 112).at(-1) || 0.05;
  path(
    g,
    [
      [20, h - 24],
      [20, h - 19],
      [20 + nm * unitNm, h - 19],
      [20 + nm * unitNm, h - 24],
    ],
    '#b2c9dc',
    1.3,
  );
  text(g, 20, h - 35, nm + ' NM', '#c7d9ea', 10, 550, 'left', true);
}
let silhouette;
function plane(g, x, y, heading, fill, size = 1) {
  g.save();
  g.translate(x, y);
  g.rotate((heading * Math.PI) / 180);
  g.scale(size, size);
  silhouette ??= new Path2D(
    'M0 -15 Q2 -14 2 -10 L2 -3 L13 4 L13 6 L2 3 L1.5 10 L5 12 L5 14 L0 12.5 L-5 14 L-5 12 L-1.5 10 L-2 3 L-13 6 L-13 4 L-2 -3 L-2 -10 Q-2 -14 0 -15Z',
  );
  g.shadowColor = '#061525';
  g.shadowBlur = 6;
  g.strokeStyle = '#081c31';
  g.lineWidth = 2.6;
  g.stroke(silhouette);
  g.fillStyle = fill;
  g.fill(silhouette);
  g.restore();
}

export { setTiles, cam, context, path, dot, text, merc, plane, buildMap };

import { $, icon } from './icons.js';
import { DATA, Simulator } from './models.js';

const methods = {
  plain: 'Ground vector',
  imm: 'IMM Kalman',
  predict: 'Neural prediction',
  buffer: 'Buffered neural',
  hybrid: 'Hybrid neural',
};
const methodName = {
  fix: 'Measured fix',
  linear: 'Linear interpolation',
  imm: 'IMM forecast',
  vector: 'Vector projection',
  forecast: 'Neural forecast',
  rts: 'RTS smoothing',
  neural: 'Neural reconstruction',
  expired: 'Forecast expired',
};
const palette = ['#57e1d4', '#ffb258', '#e9f1f8'],
  letters = ['A', 'B'],
  views = ['Simulator', 'Analysis', 'Algorithms'];
const segments = [
  'New South Wales',
  'Victoria',
  'Victoria',
  'New South Wales',
  'Western Australia',
  'Victoria',
  'New South Wales',
];

const { clamp } = Simulator;
const pad = (n) => String(Math.floor(n)).padStart(2, '0'),
  duration = (t) => pad(t / 60) + ':' + pad(t % 60);
const number = (v, p = 0) =>
  Number.isFinite(v)
    ? v.toLocaleString('en-AU', { minimumFractionDigits: p, maximumFractionDigits: p })
    : '—';
const unit = (v, u, p = 0) => (Number.isFinite(v) ? number(v, p) + (u === '°' ? '' : ' ') + u : '—');
const meters = (x) =>
  Number.isFinite(x) ? (x >= 1000 ? unit(x / 1000, 'km', 2) : unit(x, 'm', x < 10 ? 1 : 0)) : '—';
const utc = (flight, t) =>
  new Date(Date.parse(flight.startUTC) + t * 1000).toISOString().slice(11, 19) + ' UTC';
const btn = (a, i, label, cls = '') =>
  `<button class="${cls}" data-do="${a}" title="${label}" aria-label="${label}">${icon(i)}</button>`;
const opt = (value, label, current) =>
  `<option value="${value}" ${value == current ? 'selected' : ''}>${label}</option>`;
const badge = (i) => `<b class="badge c${i}">${letters[i]}</b>`;
const caption = (method, poll, delay) => ({
  method,
  poll,
  buffer: delay > 0,
  delay: delay || 30,
  horizon: 75,
  history: 4,
  sigma: 80,
  speed: 0,
  angle: 0,
  gain: 1,
});
const scenarios = [
  [
    'Coastal turn',
    'Compare a 45 s buffer against sparse vector updates.',
    0,
    234,
    caption('hybrid', 30, 45),
    caption('plain', 60, 0),
  ],
  [
    'Buffer on vs off',
    'Compare the same hybrid at 30 s polling.',
    0,
    233,
    caption('hybrid', 30, 0),
    caption('hybrid', 30, 45),
  ],
  [
    'Fast polling',
    'Does polling every 2 s help a forward model?',
    1,
    169,
    caption('predict', 2, 0),
    caption('predict', 30, 0),
  ],
  [
    'Missed reports',
    'Compare coverage during a 90 s outage.',
    6,
    181,
    caption('imm', 30, 0),
    caption('hybrid', 30, 45),
  ],
  [
    'Kalman vs neural',
    'Use identical reports and no delay.',
    2,
    236,
    caption('imm', 30, 0),
    caption('predict', 30, 0),
  ],
  [
    'Learned correction',
    'Compare Hermite alone and the neural residual.',
    0,
    224,
    { ...caption('buffer', 30, 300), gain: 0 },
    caption('buffer', 30, 300),
  ],
];
const state = {
  view: 'A',
  sourceFile: null,
  flight: 0,
  t: 234,
  speed: 2,
  playing: false,
  shown: [true, true, true],
  focus: null,
  configs: [],
  tuning: [false, false],
  gap: { start: 120, length: 0 },
  method: 'hybrid',
  archive: 'all',
  metric: 'rmse',
  zoom: 1,
  x: 0,
  y: 0,
};
let data,
  runs = [],
  current = 0;
const F = () => DATA.flights[state.flight],
  end = () => data.end;
const now = (i) => runs[i].rows[current],
  ref = () => data.ref[current];
function align(t) {
  state.t = clamp(t, 0, end());
  let j = 0,
    k = data.times.length - 1;
  while (j < k) {
    const h = (j + k) >> 1;
    if (data.times[h] < state.t) j = h + 1;
    else k = h;
  }
  current = j && state.t - data.times[j - 1] < data.times[j] - state.t ? j - 1 : j;
}
function resetMap() {
  state.zoom = 1;
  state.x = state.y = 0;
}
function solve(i) {
  const calculate = (j) => (runs[j] = Simulator.simulate(data, state.configs[j], state.gap));
  if (i == null) {
    calculate(0);
    calculate(1);
  } else calculate(i);
  align(state.t);
}
function setup(flight, t) {
  state.flight = flight;
  data = Simulator.prepare(F());
  state.t = t ?? end() * 0.72;
  state.gap = { start: Math.floor(Math.min(120, end() * 0.45)), length: F().gap ? 90 : 0 };
  state.shown = [true, true, true];
  resetMap();
  solve();
}
function loadCase(i) {
  const [, , flight, t, a, b] = scenarios[i];
  state.configs = [{ ...a }, { ...b }];
  state.tuning = [false, false];
  setup(flight, t);
}
function nav() {
  $('#nav').innerHTML = views
    .map(
      (s, i) =>
        `<button class="${state.view === 'ABC'[i] ? 'selected' : ''}" data-view="${'ABC'[i]}">${icon(['map', 'chart', 'book'][i])}${s}</button>`,
    )
    .join('');
  $('.data').innerHTML = icon('database') + '<span>Data & methods</span>';
}
function topBar() {
  const s = state.flight;
  const interrupted =
    F().kind === 'capture' && F().truth.some((a, i, arr) => i > 0 && a[0] - arr[i - 1][0] > 45);
  return `<div class="toprow"><div class="source"><button class="active" data-do="recordings">${icon('replay', 15)}Recorded</button><button data-do="live">${icon('radio', 16)}Live</button></div>
  <span class="divider"></span><button data-do="recordings" class="flight">${F().name}${icon('down', 18)}</button><span class="description">${segments[s] || 'Local session'} <i>·</i> ${new Date(F().startUTC).toLocaleString('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })}</span>
  <div class="topactions"><button class="outline" data-do="scenarios">${icon('layers', 16)}Experiments ${icon('down', 14)}</button>${btn('export', 'download', 'Download this comparison as CSV', 'outline square')}</div></div>${interrupted ? '<p class="capturegap">Live capture includes a gap longer than 45 s. The display interpolates between fixes. Only withheld observations contribute to scores.</p>' : ''}`;
}
function range(i, key, label, min, max, step, suffix, before = '') {
  const c = i === 'g' ? state.gap : state.configs[i],
    off = key === 'delay' && !c.buffer;
  const value = off ? 0 : c[key],
    name = (i === 'g' ? 'Shared' : 'Run ' + letters[i]) + ' ' + label;
  return `<div class="field ${off ? 'disabled' : ''}" data-field="${key}"><div class="fieldlabel">${before}<span>${label}</span></div><input type="range" data-run="${i}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-label="${name}" style="--fill:${((value - min) * 100) / (max - min)}%" >
 <label class="quantity"><input type="number" inputmode="decimal" data-run="${i}" data-key="${key}" aria-label="${name} value" min="${min}" max="${max}" step="${step}" value="${value}"><span>${suffix}</span></label></div>`;
}
function advanced(i) {
  const c = state.configs[i],
    k = c.method;
  return `<div class="advanced">
 ${['imm', 'buffer'].includes(k) ? range(i, 'sigma', 'Fix noise σ', 10, 250, 5, 'm') : ''}
 ${['hybrid', 'predict'].includes(k) ? range(i, 'history', 'NN history', 1, 4, 1, 'fix') : ''}
 ${['hybrid', 'buffer'].includes(k) ? range(i, 'gain', 'Curve gain', 0, 1.5, 0.1, '×') : ''}
 ${range(i, 'horizon', 'Max forecast', 5, 120, 5, 's')}
 ${range(i, 'speed', 'Speed bias', -50, 50, 1, 'kt')}
 ${range(i, 'angle', 'Track bias', -30, 30, 1, '°')}
 <p class="hint">${{ plain: 'Bias changes vector forecasts. Interpolation uses positions only.', imm: 'σ affects forward IMM observations. RTS uses a separate noise model and ignores σ.', predict: 'Only past measurements are used. A buffer may deliver a late report, but the predictor ignores later positions.', buffer: 'Gain 0 keeps the Hermite curve. Gain 1 uses the full neural correction on eligible legs. σ affects forward IMM only.', hybrid: 'History controls prediction. Gain controls reconstruction on eligible 15–135 s legs.' }[k]} Bias affects measured velocity only.</p></div>`;
}
function card(i) {
  const c = state.configs[i];
  return `<section class="run c${i}" id="run${i}"><div class="runname">${badge(i)}
 <label class="select method"><select aria-label="Run ${letters[i]} algorithm" data-method="${i}">${Object.entries(
   methods,
 )
   .map(([k, n]) => opt(k, n, c.method))
   .join('')}</select>${icon('down', 16)}</label>
 ${btn('read' + i, 'info', 'How ' + methods[c.method] + ' works', 'dim')}</div>
 ${range(i, 'poll', 'Polling', 2, 60, 1, 's')}
 ${range(i, 'delay', 'Buffer', 0, 300, 1, 's', `<button role="switch" aria-label="Run ${letters[i]} buffering" aria-checked="${c.buffer}" data-do="buffer${i}" class="toggle"></button>`)}
 <div class="runmore"><button class="tuning" aria-expanded="${state.tuning[i]}" data-do="tune${i}">${icon('settings', 15)}Tuning ${icon(state.tuning[i] ? 'minus' : 'plus', 12)}</button>
 <span class="phase" id="phase${i}"></span></div>
 ${state.tuning[i] ? advanced(i) : ''}</section>`;
}
function panel() {
  return `<aside class="panel settings"><div class="ph"><h2>${icon('sliders', 18)}Run settings</h2><button data-do="reset" class="tertiary">${icon('replay', 14)}Reset</button></div>
 ${card(0)}${card(1)}
 <div class="pair"><button data-do="clone">${icon('copy', 14)}Copy A to B</button><button data-do="swap">${icon('swap', 15)}Swap runs</button></div>
 <div class="drop"><div><button class="toggle" role="switch" aria-checked="${state.gap.length > 0}" aria-label="Simulate a signal gap" data-do="gap"></button> Signal outage ${btn('gaphelp', 'info', 'About simulated outages', 'dim')}</div>
 ${state.gap.length ? range('g', 'start', 'Start', 1, Math.max(1, Math.floor(end()) - 1), 1, 's') + range('g', 'length', 'Duration', 1, Math.max(1, Math.min(180, Math.floor(end()))), 1, 's') : ''}</div></aside>`;
}
function transport() {
  return `<div class="transport">${btn('prev', 'back', 'Back 10 seconds')}${btn('play', state.playing ? 'pause' : 'play', state.playing ? 'Pause' : 'Play', 'play')}${btn('next', 'next', 'Forward 10 seconds')}
 <span id="playtime"></span><input type="range" aria-label="Flight time" id="seek" min="0" max="${end()}" step=".01" value="${state.t}">
 <span class="total">${duration(end())}</span><label class="select rate"><select id="rate" aria-label="Playback speed">${[0.5, 1, 2, 5, 10, 20].map((n) => opt(n, n + '×', state.speed)).join('')}</select>${icon('down', 14)}</label></div>`;
}
function legend() {
  return [2, 0, 1]
    .map(
      (i) =>
        `<button class="legend c${i}" data-layer="${i}" aria-pressed="${state.shown[i]}"><i></i>${i === 2 ? 'Recorded' : 'Run ' + letters[i]}</button>`,
    )
    .join('');
}
function telemetry() {
  return `<section class="panel signals"><div class="ph"><h2>${icon('monitor', 18)}Telemetry ${btn('trackhelp', 'info', 'About ground speed and heading', 'dim')}</h2><div class="key">${legend()}</div></div>
 ${[
   ['err', 'Position error', 'm'],
   ['gs', 'Ground speed', 'kt'],
   ['track', 'Ground track', '°'],
 ]
   .map(
     ([key, title, unit]) =>
       `<div class="trace"><div><span>${title} <em>${unit}</em></span><div class="readings" id="v${key}"></div></div><canvas id="${key}" role="img" aria-label="${title} through the flight. Click to scrub."></canvas></div>`,
   )
   .join('')}
 </section>`;
}
function simulatorView() {
  return `<div class="grid"><div class="maincol"><section class="panel workspace">
 <div id="map"><canvas id="land"></canvas><canvas id="route" role="img" aria-label="Recorded flight and two computed tracks"></canvas>
 <div class="hud"><span id="utc"></span><span id="gsh"></span><span id="trkh"></span></div>
 <div class="tools">${btn('expand', 'expand', 'Expand map')}<div>${btn('plus', 'plus', 'Zoom in')}${btn('minus', 'minus', 'Zoom out')}</div>${btn('fit', 'locate', 'Fit flight')}</div>
 <div class="credits"><a target="_blank" rel="noopener" href="https://openfreemap.org/">OpenFreeMap</a> · <a target="_blank" rel="noopener" href="https://openmaptiles.org/">© OpenMapTiles</a> · <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></div>
 </div>${transport()}</section>${telemetry()}</div>
 <div class="rail">${panel()}<section class="panel stats" id="scores"></section></div></div>`;
}
function updateScore() {
  const s = $('#scores');
  if (!s) return;
  s.innerHTML = `<div class="ph"><h2>Clip results ${btn('scorehelp', 'info', 'How errors are scored', 'dim')}</h2><button data-view="B" class="tertiary">Analysis ${icon('arrow', 15)}</button></div>
 <div class="scoregrid"><div>Metric</div>${letters.map((v, i) => `<b class="c${i}">Run ${v}</b>`).join('')}
 ${[
   ['rmse', 'RMSE'],
   ['p90', 'P90'],
   ['speed', 'Speed RMSE'],
   ['angle', 'Track RMSE'],
   ['coverage', 'Coverage'],
 ]
   .map(
     ([key, label]) =>
       `<span>${label}</span>${runs.map((r) => `<strong>${key === 'coverage' ? unit(r.stats[key], '%', 0) : key === 'speed' ? unit(r.stats.speed, 'kt', 1) : key === 'angle' ? unit(r.stats.angle, '°', 1) : meters(r.stats[key])}</strong>`).join('')}`,
   )
   .join('')}</div>
 <p class="hint">${data.test.length} withheld fixes · ${duration(end())} recording</p>`;
}

export {
  methods,
  methodName,
  palette,
  letters,
  segments,
  clamp,
  duration,
  number,
  unit,
  meters,
  utc,
  btn,
  opt,
  badge,
  caption,
  scenarios,
  state,
  data,
  runs,
  current,
  F,
  end,
  now,
  ref,
  align,
  resetMap,
  solve,
  setup,
  loadCase,
  nav,
  topBar,
  card,
  transport,
  telemetry,
  simulatorView,
  updateScore,
};

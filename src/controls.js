import { $, $$, icon } from './icons.js';
import { DATA } from './models.js';
import {
  F,
  state,
  data,
  runs,
  current,
  letters,
  methods,
  end,
  clamp,
  caption,
  setup,
  loadCase,
  updateScore,
  card,
  nav,
  topBar,
  simulatorView,
  align,
  solve,
  addRun,
  removeRun,
  compareAll,
  resetMap,
} from './app.js';
import { attachPan } from './pan.js';
import { buildMap, setTiles } from './map.js';
import { tick, chartX, drawMap } from './plot.js';
import {
  archive,
  analysisView,
  algorithmsView,
  modal,
  listFlights,
  listCases,
  explanations,
} from './views.js';
import { sweepData, startSweep } from './sweep.js';
import { measureResources } from './resource-panel.js';
import { openLive } from './live.js';
import { codeFiles, methodForFile, copySource, saveSource } from './source.js';

let animation,
  frameId,
  job = null;
function pause() {
  state.playing = false;
  cancelAnimationFrame(animation);
  const b = $('.play');
  if (b) {
    b.innerHTML = icon('play');
    b.title = 'Play';
    b.setAttribute('aria-label', 'Play');
  }
}
function play() {
  if (state.playing) return pause();
  if (!$('#seek')) return;
  state.playing = true;
  if (state.t >= end()) align(0);
  const b = $('.play');
  b.innerHTML = icon('pause');
  b.title = 'Pause';
  b.setAttribute('aria-label', 'Pause');
  let last = performance.now();
  function next(ms) {
    if (!state.playing) return;
    const old = current;
    align(state.t + (state.speed * clamp(ms - last, 0, 200)) / 1000);
    last = ms;
    tick({ advancing: true, sampleChanged: old !== current || state.t >= end() });
    if (state.t >= end()) return pause();
    animation = requestAnimationFrame(next);
  }
  animation = requestAnimationFrame(next);
}
function updateView() {
  if ($('#map')) buildMap();
  updateScore();
  tick();
}
function render() {
  document.body.style.overflow = '';
  $('#recording-credit').hidden = F().source === 'avio';
  $('#avio-credit').hidden = F().source !== 'avio';
  nav();
  $('#top').innerHTML = topBar();
  $('#stage').innerHTML = { A: simulatorView, B: analysisView, C: algorithmsView }[state.view]();
  if (state.view === 'C') {
    const tab = $('.docs aside .chosen');
    if (tab) tab.parentElement.scrollLeft = tab.offsetLeft - tab.parentElement.offsetLeft - 10;
  }
  if (state.view !== 'C') {
    $$('.trace canvas').forEach((el) => {
      el.onpointerdown = (e) => {
        pause();
        el.setPointerCapture(e.pointerId);
        align(chartX(el, e.clientX));
        tick();
      };
      el.onpointermove = (e) => {
        if (el.hasPointerCapture(e.pointerId)) {
          align(chartX(el, e.clientX));
          tick();
        }
      };
    });
    if ($('#map'))
      attachPan($('#map'), state, () => {
        buildMap();
        drawMap();
      });
    updateView();
  }
}
function change(view, updateUrl = true) {
  pause();
  flush();
  state.view = view;
  if (updateUrl) {
    const path =
      view === 'A'
        ? 'simulator'
        : view === 'B'
          ? 'analysis'
          : state.sourceFile
            ? 'source/' + state.sourceFile
            : 'algorithms/' + state.method;
    if (location.hash !== '#' + path) history.pushState({}, '', '#' + path);
  }
  render();
  scrollTo(0, 0);
}
function followLocation() {
  const [section, id] = location.hash.slice(1).split('/');
  state.sourceFile = null;
  if (section === 'source' && Object.hasOwn(codeFiles, id)) {
    state.sourceFile = id;
    state.method = methodForFile(id) || state.method;
    change('C', false);
  } else if (section === 'algorithms') {
    state.method = Object.hasOwn(methods, id) ? id : 'hybrid';
    change('C', false);
  } else change(section === 'analysis' ? 'B' : 'A', false);
}
function importCapture(f) {
  DATA.flights.push(f);
  setup(DATA.flights.length - 1, 0);
  change('A');
}
function flush() {
  if (!job) return;
  cancelAnimationFrame(frameId);
  if (job.has('g')) solve();
  else for (const i of job) solve(+i);
  job = null;
  updateView();
}
function schedule(id) {
  if (job) return job.add(id);
  job = new Set([id]);
  frameId = requestAnimationFrame(flush);
}
function valueChanged(el) {
  const id = el.dataset.run,
    key = el.dataset.key,
    field = el.closest('.field');
  const c = id === 'g' ? state.gap : state.configs[+id];
  const step = Number(el.step);
  const val = clamp(Math.round(Number(el.value) / step) * step, +el.min, +el.max);
  c[key] = Number(val.toFixed(3));
  if (key === 'delay') {
    c.buffer = val > 0;
    field.classList.toggle('disabled', !c.buffer);
    field.querySelector('.toggle').setAttribute('aria-checked', c.buffer);
  }
  field.querySelectorAll('input').forEach((input) => {
    input.value = c[key];
    input.style.setProperty('--fill', ((val - el.min) / (el.max - el.min)) * 100 + '%');
  });
  schedule(id);
}
function applyGuide() {
  const k = state.method;
  const a = caption(k, 30, 0),
    b = caption(k, 30, 30);
  if (k === 'imm') {
    a.sigma = 25;
    b.sigma = 180;
    b.buffer = false;
  }
  if (k === 'predict') {
    a.poll = 2;
    b.buffer = false;
  }
  if (k === 'buffer') {
    a.delay = 45;
    a.buffer = true;
    a.gain = 0;
    b.delay = 45;
  }
  state.configs = [a, b];
  state.tuning = [k === 'buffer' || k === 'imm', k === 'buffer' || k === 'imm'];
  state.gap.length = 0;
  state.shown.fill(true);
  resetMap();
  solve();
  change('A');
}
function download() {
  const avio = F().source === 'avio';
  const header = [
    'recording',
    'utc',
    'elapsed_s',
    'held_out',
    'reference_lat',
    'reference_lon',
    'reference_kt',
    'reference_track_deg',
    'outage_start_s',
    'outage_length_s',
  ];
  const names = [
    'method',
    'poll_s',
    'delay_s',
    'horizon_s',
    'history',
    'sigma_m',
    'gain',
    'bias_kt',
    'bias_deg',
    'estimator',
    'input_age_s',
    'lat',
    'lon',
    'speed_kt',
    'track_deg',
    'error_m',
  ];
  const columns = [...header, ...runs.flatMap((_, i) => names.map((n) => letters[i] + '_' + n))];
  if (avio) columns.push('data_source', 'license', 'modifications');
  const csv = [columns];
  data.ref.forEach((p, j) =>
    csv.push([
      F().name,
      new Date(Date.parse(F().startUTC) + p.t * 1000).toISOString(),
      p.t,
      p.test === true ? 1 : 0,
      p.lat,
      p.lon,
      p.gs,
      p.track,
      state.gap.start,
      state.gap.length,
      ...runs.flatMap((r) => {
        const q = r.rows[j],
          c = r.c,
          v = q.position;
        return [
          methods[c.method],
          c.poll,
          r.delay,
          c.horizon,
          c.history,
          c.sigma,
          c.gain,
          c.speed,
          c.angle,
          q.method,
          (q.t - q.a.t).toFixed(3),
          v?.lat,
          v?.lon,
          v?.gs,
          v?.track,
          q.err,
        ];
      }),
      ...(avio
        ? [
            'AvioADSB https://avioadsb.org',
            'CC BY-NC 4.0 https://creativecommons.org/licenses/by-nc/4.0/',
            'Filtered and resampled',
          ]
        : []),
    ]),
  );
  const blob = new Blob([csv.map((row) => row.join(',')).join('\r\n')], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'radarline-' + F().name.toLowerCase().replaceAll(' ', '-') + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
function zoom(d) {
  const z = clamp(state.zoom * d, 0.6, 25);
  state.x *= z / state.zoom;
  state.y *= z / state.zoom;
  state.zoom = z;
  buildMap();
  drawMap();
}
function expand() {
  const yes = $('#map').classList.toggle('expanded'),
    b = $('[data-do=expand]');
  document.body.style.overflow = yes ? 'hidden' : '';
  b.innerHTML = icon(yes ? 'close' : 'expand');
  b.title = yes ? 'Close map' : 'Expand map';
  b.setAttribute('aria-label', b.title);
  buildMap();
  drawMap();
}
function clicked(e) {
  const dlg = $('#dialog');
  if (e.target === dlg) {
    const r = dlg.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dlg.close();
    return;
  }
  const b = e.target.closest('button');
  if (!b) return;
  if (b.closest('#capture')) return;
  flush();
  const d = b.dataset,
    a = d.do;
  if (d.view) {
    state.sourceFile = null;
    return change(d.view);
  }
  if (d.source) {
    state.sourceFile = d.source;
    state.method = methodForFile(d.source) || state.method;
    return change('C');
  }
  if (a === 'copycode') return copySource(b, state.sourceFile);
  if (a === 'savecode') return saveSource(state.sourceFile);

  if (d.case != null) {
    dlg.close();
    loadCase(+d.case);
    return change('A');
  }
  if (d.flight != null) {
    dlg.close();
    setup(+d.flight);
    return change('A');
  }
  if (d.guide) {
    state.sourceFile = null;
    state.method = d.guide;
    return change('C');
  }
  if (d.use != null) {
    state.configs[+d.use].method = state.method;
    state.shown[+d.use] = true;
    solve(+d.use);
    return change('A');
  }
  if (d.layer != null) {
    const i = +d.layer;
    state.shown[i] = !state.shown[i];
    b.setAttribute('aria-pressed', state.shown[i]);
    return tick();
  }
  if (d.sweep) return startSweep(d.sweep);
  if (a === 'measure') {
    pause();
    return measureResources(b);
  }
  if (d.apply != null) {
    state.configs = sweepData[+d.apply].configs.map((c) => ({ ...c }));
    solve();
    return change('A');
  }
  if (d.archive) {
    if (['all', 'outages'].includes(d.archive)) state.archive = d.archive;
    else state.metric = d.archive;
    $('#archive').innerHTML = archive();
    return;
  }
  if (!a) return;
  if (Object.hasOwn(explanations, a)) {
    pause();
    return modal(...explanations[a]);
  }
  const i = Number(a.at(-1)),
    c = state.configs[i];
  if (a.startsWith('remove')) {
    removeRun(i);
    return render();
  }
  if (a.startsWith('read')) {
    state.method = c.method;
    state.sourceFile = null;
    return change('C');
  }
  if (a.startsWith('tune')) {
    state.tuning[i] = !state.tuning[i];
    $('#run' + i).outerHTML = card(i);
    return tick();
  }
  if (a.startsWith('buffer')) {
    c.buffer = !c.buffer;
    if (!c.delay) c.delay = 30;
    solve(i);
    $('#run' + i).outerHTML = card(i);
    return updateView();
  }
  switch (a) {
    case 'close':
      return dlg.close();
    case 'export':
      return download();
    case 'live':
      pause();
      return openLive(importCapture);
    case 'recordings':
      pause();
      return listFlights();
    case 'scenarios':
      pause();
      return listCases();
    case 'reset':
      pause();
      loadCase(0);
      return render();
    case 'example':
      return applyGuide();
    case 'play':
      return play();
    case 'prev':
    case 'next':
      align(state.t + (a === 'prev' ? -10 : 10));
      return tick();
    case 'plus':
      return zoom(1.5);
    case 'minus':
      return zoom(1 / 1.5);
    case 'fit':
      resetMap();
      return zoom(1);
    case 'expand':
      return expand();
    case 'add':
      addRun();
      return render();
    case 'all':
      compareAll();
      return render();
    case 'clone':
      state.configs[1] = { ...state.configs[0] };
      state.shown[1] = true;
      solve(1);
      return render();
    case 'swap':
      for (const list of [state.configs, state.shown, state.tuning, runs])
        [list[0], list[1]] = [list[1], list[0]];
      return render();
    case 'gap':
      state.gap.length = state.gap.length ? 0 : Math.min(60, Math.floor(end() * 0.35) || 1);
      solve();
      return render();
  }
}
async function initialise() {
  const bytes = Uint8Array.from(atob($('#geo').textContent.trim()), (c) => c.charCodeAt(0));
  setTiles(
    await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json(),
  );
  loadCase(0);
  followLocation();
  window.addEventListener('popstate', followLocation);
  document.fonts.ready.then(updateView);
  document.addEventListener('click', clicked);
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'seek') {
      pause();
      align(+el.value);
      tick();
    }
    if (el.type === 'range' && el.dataset.key) valueChanged(el);
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.id === 'rate') state.speed = +el.value;
    if (el.dataset.method != null) {
      flush();
      const i = +el.dataset.method;
      state.configs[i].method = el.value;
      $('[data-layer="' + i + '"]').title = methods[el.value];
      solve(i);
      $('#run' + i).outerHTML = card(i);
      updateView();
    }
    if (el.type === 'number' && el.dataset.key) valueChanged(el);
  });
  document.addEventListener('keydown', (e) => {
    if (e.target?.type === 'number' && e.key === 'Enter') return e.target.blur();
    if ($('#dialog').open || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'Escape' && $('.expanded')) return expand();
    if (e.target.matches('input,select,textarea,[contenteditable]')) return;
    if (e.code === 'Space' && !e.target.closest('button') && $('#seek')) {
      e.preventDefault();
      play();
    }
  });
  window.addEventListener('resize', updateView);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
}
export { initialise };

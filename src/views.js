import { $, icon } from './icons.js';
import { DATA, Simulator } from './models.js';
import {
  F,
  state,
  data,
  end,
  runs,
  methods,
  now,
  ref,
  methodName,
  duration,
  badge,
  letters,
  scenarios,
  utc,
  unit,
  meters,
  number,
  transport,
  btn,
  telemetry,
  segments,
} from './app.js';
import { labNotes } from './notes.js';
import { sweepPanel } from './sweep.js';
import { resourcePanel } from './resource-panel.js';
import { methodFiles, sourceView } from './source.js';

function tableRows(rows) {
  return rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('');
}
function table(head, rows) {
  return `<div class="tablewrap"><table><thead><tr>${head.map((h) => '<th>' + h + '</th>').join('')}</tr></thead><tbody>${tableRows(rows)}</tbody></table></div>`;
}
function rowOf(title, fn) {
  return [title, ...runs.map((run, i) => fn(run, i))];
}
function headOf() {
  return ['Measure', ...runs.map((r, i) => badge(i) + ' ' + methods[r.c.method])];
}
function compareTable() {
  // All runs share the same withheld timestamps, even when an estimate expires.
  const common = runs[0].tests.flatMap((_, j) => (runs.every((r) => r.tests[j].position) ? [j] : []));
  const paired = runs.map((r) => Simulator.stats(common.map((j) => r.tests[j])));
  return table(headOf(), [
    rowOf('Polling / delay', (r) => r.c.poll + ' s / ' + r.delay + ' s'),
    rowOf('Unique / repeated fixes', (r) => r.fixes.length + ' / ' + r.repeated),
    rowOf('Skipped polls', (r) => r.skipped),
    rowOf('Coverage', (r) => r.stats.n + ' / ' + r.stats.total + ' · ' + unit(r.stats.coverage, '%', 1)),
    rowOf('Median error', (r) => meters(r.stats.median)),
    rowOf('P90 error', (r) => meters(r.stats.p90)),
    rowOf('Position RMSE', (r) => meters(r.stats.rmse)),
    rowOf('Paired RMSE (' + common.length + ')', (_, i) => meters(paired[i].rmse)),
    rowOf('Worst miss', (r) => meters(r.stats.worst)),
    rowOf('Speed RMSE', (r) => unit(r.stats.speed, 'kt', 1)),
    rowOf('Track RMSE', (r) => unit(r.stats.angle, '°', 1)),
  ]);
}
function drawInspector() {
  const el = $('#inspector');
  if (!el) return;
  // Keep the horizontal scroll container intact while the playhead advances.
  el.querySelector('h2').textContent = 'At ' + duration(ref().t);
  el.querySelector('time').textContent = utc(F(), ref().t);
  el.querySelector('.insref').innerHTML =
    `Recorded <b>${unit(ref().gs, 'kt', 1)}</b> <b>${unit(ref().track, '°', 1)}</b> <span>${ref().test ? 'Withheld fix' : ref().test === false ? 'Recorded fix' : 'Interpolated'}</span>`;
  el.querySelector('tbody').innerHTML = tableRows([
    rowOf('Reports through', (r) => duration(ref().t + r.delay)),
    rowOf('Last preceding fix', (_, i) => unit(now(i).a.t, 's', 1)),
    rowOf('Age at cursor', (_, i) => unit(now(i).t - now(i).a.t, 's', 1)),
    rowOf('Next fix available', (_, i) => (now(i).b ? unit(now(i).b.t, 's', 1) : '—')),
    rowOf('Estimator used', (_, i) => methodName[now(i).method]),
    rowOf('Position error', (_, i) => meters(now(i).err)),
    rowOf('Ground speed', (_, i) => unit(now(i).position?.gs, 'kt', 1)),
    rowOf('Track over ground', (_, i) => unit(now(i).position?.track, '°', 1)),
    rowOf('IMM turn probability', (_, i) => unit(100 * now(i).position?.turnProb, '%', 1)),
    rowOf('IMM uncertainty', (_, i) => meters(now(i).position?.uncertaintyMeters)),
  ]);
}
function archive() {
  const m = state.metric,
    group = DATA.summary[state.archive],
    out = state.archive === 'outages',
    exp = DATA.experiments[state.archive];
  const select = (k, n) =>
    `<button class="${[m, state.archive].includes(k) ? 'chosen' : ''}" data-archive="${k}">${n}</button>`;
  const metric = (v) => unit(v, 'm', 1);
  return `<div class="ph"><h2>Archived route benchmarks</h2><button class="tertiary" data-do="sources">Methodology ${icon('info', 15)}</button></div>
 <div class="archivebody"><p>These fixed experiments include the original waypoint scheduling rules across 832 windows on 106 aircraft. The simulator estimates each position directly. Its controls only affect the selected recording.</p>
 <div class="between"><div class="archivepick">${select('all', 'Regular polls')}${select('outages', 'Missed polls')}</div><div class="archivepick">${select('median', 'Median')}${select('p90', 'P90')}${select('rmse', 'RMSE')}</div></div>
 <p class="subtle">30 s polling · ${out ? '22,187 gap positions' : '68,811 reference positions'} · 11 Dec 2026 UTC</p>
 ${table(
   ['Method', 'Delay', m.toUpperCase(), 'Coverage'],
   Object.keys(group)
     .sort((a, b) => group[a][m] - group[b][m])
     .map((k) => [
       methods[k],
       (k === 'hybrid' ? 45 : k === 'buffer' ? 300 : 0) + ' s',
       metric(group[k][m]),
       unit(group[k].coverage ?? group[k].coveragePct, '%', 1),
     ]),
 )}
 <details><summary>See every tested buffer and polling interval</summary>
 ${table(
   ['Hybrid delay', m.toUpperCase(), 'Coverage'],
   Object.entries(exp.hybrid).map(([s, g]) => [s + ' s', metric(g[m]), unit(g.coverage, '%', 1)]),
 )}
 ${
   out
     ? ''
     : table(
         ['Neural prediction polling', m.toUpperCase(), 'Coverage'],
         Object.entries(exp.predict).map(([s, g]) => [s + ' s', metric(g[m]), unit(g.coverage, '%', 1)]),
       )
 }</details></div>`;
}
function analysisView() {
  return `<div class="between pageTitle"><h1>Run analysis</h1><button class="softbtn" data-view="A">${icon('settings', 15)}Edit settings</button></div>
 <div class="analysis${runs.length > 2 ? ' multi' : ''}${runs.length > 3 ? ' wide' : ''}" style="--runs:${runs.length}">
 <div class="maincol"><section class="panel run-table"><div id="inspector"><div class="ph"><h2></h2><time class="mono subtle"></time></div><div class="insref"></div>${table(headOf(), [])}</div>${transport()}</section>${telemetry()}<section class="panel" id="sweep">${sweepPanel()}</section></div>
 <div class="maincol"><section class="panel run-table"><div class="ph"><h2>Whole clip</h2><button class="tertiary" data-do="scorehelp">About scores ${icon('info', 15)}</button></div>${compareTable()}<p class="hint note">Paired RMSE uses only timestamps where every run returned a position. Other scores use each run’s available estimates.</p></section>
 ${resourcePanel(table)}
 <section class="panel" id="archive">${archive()}</section></div></div>`;
}
function diagram(k) {
  const shape = {
    plain: ['Reported motion', 'v, χ, Δt', 'Projection', 'Great circle', 'Position', 'φ, λ'],
    imm: [
      'Observations',
      'East, north',
      'IMM / EKF',
      'Straight + turn',
      'Mixture',
      'State + covariance',
    ],
    predict: [
      'Fix history',
      '≤ 4 reports',
      '53 → 56 → 32 → 2',
      'Mirrored inference',
      'Displacement',
      'Forward + lateral',
    ],
    buffer: [
      'Known endpoints',
      'Position + velocity',
      '32 → 48 → 32 → 6',
      'Hermite residual',
      'Curve',
      'RTS fallback',
    ],
    hybrid: [
      'Arrival times',
      't + buffer',
      'Later fix known?',
      'Before + after t',
      'Select model',
      'Rebuild or forecast',
    ],
  }[k];
  return `<div class="pipeline">${[0, 2, 4].map((j) => `<div><strong>${shape[j]}</strong><small>${shape[j + 1]}</small></div>`).join(icon('arrow', 21))}</div>`;
}
function algorithmsView() {
  const k = state.method,
    m = labNotes[k];
  if (state.sourceFile) return sourceView(state.sourceFile);
  return `<div class="pageTitle"><h1>Algorithms</h1></div>
 <div class="docs"><aside><h4>Tracking algorithms</h4>${Object.keys(methods)
   .map(
     (id, i) =>
       `<button class="${k === id ? 'chosen' : ''}" data-guide="${id}"><span>0${i + 1}</span>${methods[id]}${icon('right', 14)}</button>`,
   )
   .join('')}
 <p class="hint">Load a method into any run to test it on ${F().name}. Your existing polling and buffer settings stay in place.</p><button class="sourceLink" data-source="index.js">${icon('code', 16)} Browse all source files</button></aside>
 <article class="panel"><div class="between"><h2>${m.title}</h2><div class="use">Use in ${state.configs.map((_, i) => `<button data-use="${i}" aria-label="Use in run ${letters[i]}" class="outline c${i}">${badge(i)}</button>`).join('')}</div></div>
 <p class="lead">${m.lead}</p><button class="readCode" data-source="${methodFiles[k]}">${icon('code')} View source <code>${methodFiles[k]}</code></button>${diagram(k)}
 <div class="math"><div class="eq">${m.equation}</div><p>${m.terms}</p></div>
 <div class="steps">${m.steps.map((s, i) => `<section><span>0${i + 1}</span><div><h4>${s.name}</h4><p>${s.body}</p></div></section>`).join('')}</div>
 <p class="warning">${m.caveat}</p>
 <div class="try"><h4>Try it on this recording</h4><p>${m.tryIt}</p><button class="cta" data-do="example">Set up this experiment ${icon('arrow')}</button></div>
 </article></div>`;
}
function modal(title, html) {
  $('#dialog-body').innerHTML =
    `<div class="between"><h2 id="dialog-title">${title}</h2>${btn('close', 'close', 'Close', 'close')}</div>` +
    html;
  if (!$('#dialog').open) $('#dialog').showModal();
  $('#dialog').scrollTop = 0;
}
function listFlights() {
  modal(
    'Select a recording',
    `<div class="list">${DATA.flights.map((f, i) => `<button data-flight="${i}" class="${i === state.flight ? 'picked' : ''}">${icon('plane', 18)}<span>${f.name}<small>${f.kind === 'capture' ? 'Captured locally' : f.gap ? 'Signal outage enabled' : f.kind === 'turn' ? 'Turning flight' : f.kind === 'mixed' ? 'Mixed motion' : 'Straight flight'} · ${duration(f.truth.at(-1)[0])} · ${f.truth.length} fixes</small></span>${icon(i === state.flight ? 'check' : 'right', 16)}</button>`).join('')}</div>`,
  );
}
function listCases() {
  modal(
    'Choose an experiment',
    `<p>Load a recording with preset runs. You can adjust the settings or add more runs afterwards.</p><div class="list">${scenarios.map(([title, detail], i) => `<button data-case="${i}"><b class="mono">0${i + 1}</b><span>${title}<small>${detail}</small></span>${icon('right')}</button>`).join('')}</div>`,
  );
}
const explanations = {
  scorehelp: [
    'How scores work',
    `<p>Every fourth recorded position, starting with the third and excluding the endpoints, stays hidden from all trackers. Each run is scored at those exact times. The cursor interpolates the recording between fixes for display.</p><h3>Distance and coverage</h3><p>Horizontal error is the local distance from the recorded position. Median is the middle error. P90 contains 90% of the scored errors. Root mean square error (RMSE) gives large misses extra weight. Coverage counts the reference times when an estimate was available. Open Analysis for a paired comparison.</p><p>The number of test points on one short flight is small. The archived benchmarks use the larger historical evaluation with its own scheduling and scoring rules.</p>`,
  ],
  trackhelp: [
    'Speed and direction',
    `<p>ADS-B ground track is the direction the aircraft moves over the Earth, clockwise from true north. Wind can push the aircraft sideways, so its nose heading can differ. These recordings contain ground track.</p><p>Recorded speed is in knots. Run speeds and tracks come from the local slope of each predicted or reconstructed path with the input reports held fixed. At an exact measured fix, the run uses its input speed and track. When a fresh report corrects the position, the jump is excluded from speed.</p><p>Track error uses the shortest angle across north. Click a trace to move the cursor. Use the legend to hide or show a path.</p>`,
  ],
  gaphelp: [
    'Simulate missing polls',
    `<p>All runs skip every poll from the selected start up to, but excluding, the end of the outage. The source recording keeps moving. A report after the gap may arrive in time for a buffered run.</p><p>When the time since the last fix exceeds Max forecast and there is no usable future fix, the estimate expires. Unavailable positions are excluded from the error score and reduce coverage.</p>`,
  ],
  sources: [
    'Data and methods',
    `<h3>Replay inputs</h3><p>Seven Australian tracks from the <a href="https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.11-planes-readsb-prod-0" target="_blank" rel="noopener">ADSB.lol archive</a> for 11 December 2026 UTC. Each poll returns the most recent input position. Repeated timestamps add no movement history. Hollow circles show the sampled fixes, and dotted jumps mark corrections.</p>
 <h3>Two different clocks</h3><p>Polling controls how often a run requests a position. A buffer of B seconds lets it use reports received through flight time t + B. All runs share one flight clock, even when their delays differ. Reports end with the clip. Extra delay beyond the last useful report may have no effect.</p>
 <h3>Simulation and benchmarks</h3><p>The browser computes direct estimates with the filter and trained network kernels. The historical benchmarks also include immutable waypoints and scheduling, which can change error. The networks use fixed weights learned from historical flights, including separate Australian aircraft on 10 December. Nothing trains while you experiment.</p>
 <h3>Live capture</h3><p>The website uses <a href="https://avioadsb.org/docs/api" target="_blank" rel="noopener">AvioADSB</a> for personal use, education and research. The local receiver uses the <a href="https://www.adsb.lol/docs/open-data/api/" target="_blank" rel="noopener">ADSB.lol API</a>. Imported captures are resampled by fix time. Polling faster than the capture cadence repeats positions. Timing changes in the simulator never increase network traffic.</p>
 <h3>Source</h3><p><a target="_blank" rel="noopener" href="https://github.com/FlorentB974/radarline/tree/main/algorithms">Radarline algorithms on GitHub</a></p><h3>Attribution</h3><p>Website live data: <a href="https://avioadsb.org" target="_blank" rel="noopener">AvioADSB</a> (<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>), filtered and resampled. Recordings and local receiver data © ADSB.lol. Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, via OpenFreeMap and OpenMapTiles. Bundled data extracts are included under ODbL 1.0. DM Sans uses the SIL Open Font License.</p>`,
  ],
};

export {
  archive,
  drawInspector,
  analysisView,
  algorithmsView,
  modal,
  listFlights,
  listCases,
  explanations,
};

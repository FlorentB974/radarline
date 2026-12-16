import { $, $$ } from './icons.js';
import { state, data, F, letters, number, meters } from './app.js';
import { Simulator } from './models.js';

// Re-run the selected clip one setting at a time so the page stays interactive.
let batch = 0,
  sweepData = null;
function sweepPanel() {
  return `<div class="ph"><h2>Parameter sweep</h2><div class="archivepick"><button data-sweep="delay">Buffer</button><button data-sweep="poll">Polling</button></div></div>
 <div id="sweep-body"><p class="hint">Choose a parameter to test each run at several values on ${F().name}. All other controls stay fixed. Select a row to try that setting in the simulator.</p></div>`;
}
async function startSweep(key) {
  const id = ++batch;
  const values =
    key === 'delay' ? [0, 5, 15, 30, 45, 60, 90, 120, 300] : [2, 3, 5, 10, 15, 20, 30, 45, 60];
  const el = $('#sweep-body'),
    results = [];
  $$('#sweep [data-sweep]').forEach((b) => b.classList.toggle('chosen', b.dataset.sweep === key));
  for (const v of values) {
    if (!el.isConnected || id !== batch) return;
    el.innerHTML = `<div class="progress"><div style="width:${((results.length + 1) * 100) / values.length}%"></div></div><p class="hint">Testing ${v} s · ${results.length + 1} / ${values.length}</p>`;
    const configs = state.configs.map((c) =>
      key === 'delay' ? { ...c, buffer: v > 0, delay: v } : { ...c, poll: v },
    );
    const stats = [];
    for (const config of configs) {
      await new Promise((r) => setTimeout(r, 0));
      if (!el.isConnected || id !== batch) return;
      stats.push(Simulator.simulate(data, config, state.gap).stats);
    }
    results.push({ v, configs, stats });
  }
  sweepData = results;
  const high = Math.max(1, ...results.flatMap((q) => q.stats.map((s) => s.rmse || 0)));
  el.innerHTML = `<p class="hint">Position RMSE and coverage at each ${key === 'delay' ? 'buffer length' : 'poll interval'}. Select a row to apply it to all runs.</p>
 <div class="tablewrap">
 <div class="srow labels"><span>Seconds</span>${state.configs.map((_, i) => `<b class="c${i}">Run ${letters[i]}</b>`).join('')}</div>
 ${results.map(({ v, stats }, i) => `<button class="srow" data-apply="${i}"><span>${v} s</span>${stats.map((s, j) => `<span class="c${j}"><span class="band"><i style="width:${((s.rmse || 0) / high) * 100}%"></i></span><b class="sweepvalue">${meters(s.rmse)}</b> <small>${number(s.coverage)}%</small></span>`).join('')}</button>`).join('')}
 </div>
 <p class="hint">Each error uses available estimates. Check coverage before comparing a row. ${key === 'poll' ? 'The forecast network switches weights at 15 seconds. Repeated reports add no new motion history.' : 'Only reports already received by the end of the selected delay can be used. Extra delay has no benefit once all relevant reports are available.'}</p>`;
}

export { startSweep, sweepPanel, sweepData };

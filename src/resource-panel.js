import { data, methods, number, state } from './app.js';
import { DATA, Simulator } from './models.js';
import { benchmark, weightBytes } from './resources.js';

export function resourcePanel(table) {
  const config = state.configs[0];
  const weights = weightBytes(DATA, config.poll);
  return `<section class="panel" id="resources">
    <div class="ph"><h2>Resource usage</h2><button class="tertiary" data-do="measure">Measure</button></div>
    <p class="hint">Run A settings · ${config.poll} s polls · ${config.buffer ? config.delay : 0} s delay${state.gap.length ? ' · ' + state.gap.length + ' s outage' : ''} · ${number(data.ref.length)} samples</p>
    ${table(
      ['Algorithm', 'Time (ms)', 'Results (KiB)', 'Weights (KiB)'],
      Object.entries(methods).map(([id, label]) => [
        label,
        `<span data-time="${id}">—</span>`,
        `<span data-size="${id}">—</span>`,
        weights[id] ? number(weights[id] / 1024, 1) : '0',
      ]),
    )}
    <div class="hint note"><p role="status">Select Measure to pause playback and time each algorithm on this device.</p>
    <p>Size estimates count 8 bytes per number in replay results and trained weights. They exclude shared inputs, temporary allocations and object overhead.</p></div>
  </section>`;
}

export async function measureResources(button) {
  if (button.dataset.running) {
    button.dataset.running = 'cancelled';
    return;
  }
  const panel = button.closest('#resources');
  const status = panel.querySelector('[role="status"]');
  button.dataset.running = 'true';
  button.textContent = 'Cancel';
  status.textContent = 'Warming up all algorithms…';
  let lastRound = 0;
  try {
    const results = await benchmark({
      methods: Object.keys(methods),
      config: state.configs[0],
      data,
      gap: state.gap,
      simulate: Simulator.simulate,
      async next(round) {
        if (round !== lastRound) {
          lastRound = round;
          status.textContent = `Measuring replay time · ${round} / 5`;
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        return button.isConnected && !state.playing && button.dataset.running === 'true';
      },
    });
    if (!results) {
      status.textContent = 'Measurement cancelled.';
      return;
    }
    const max = Math.max(...Object.values(results).map((result) => result.ms));
    for (const [id, { ms, bytes }] of Object.entries(results)) {
      const time = panel.querySelector(`[data-time="${id}"]`);
      time.textContent = ms ? number(ms, ms < 1 ? 2 : 1) : '—';
      time.style.setProperty('--share', max ? (100 * ms) / max + '%' : '0%');
      panel.querySelector(`[data-size="${id}"]`).textContent = number(bytes / 1024, 1);
    }
    status.textContent =
      'Median time per replay over five trials after warmup, including scoring and excluding rendering.';
  } catch (error) {
    console.error(error);
    status.textContent = 'Measurement failed. Try again with a different recording.';
  } finally {
    delete button.dataset.running;
    button.textContent = 'Measure';
  }
}

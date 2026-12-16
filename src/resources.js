// Estimate only numeric payload. A measured fix can appear in several rows,
// and every test is also a row. The shared input recording belongs to neither run.
export function numericBytes(value, shared = []) {
  const seen = new Set(shared);
  function size(item) {
    if (typeof item === 'number') return Float64Array.BYTES_PER_ELEMENT;
    if (!item || typeof item !== 'object' || seen.has(item)) return 0;
    seen.add(item);
    return Object.values(item).reduce((total, field) => total + size(field), 0);
  }
  return size(value);
}

export function weightBytes(models, poll) {
  const predict = numericBytes(poll < 15 ? models.weights : models.slow);
  const buffer = numericBytes(models.reconstruct);
  return { plain: 0, imm: 0, predict, buffer, hybrid: predict + buffer };
}

// Warm up each method and inspect the result outside the timed trials. Interleave
// methods and yield between batches so navigation and cancellation stay responsive.
export async function benchmark({
  methods,
  config,
  data,
  gap,
  simulate,
  next,
  now = () => performance.now(),
}) {
  const trials = methods.map((method) => ({ settings: { ...config, method }, times: [] }));
  for (let round = 0; round <= 5; round++) {
    for (const trial of trials) {
      if (!(await next(round))) return null;
      if (round === 0) {
        trial.bytes = numericBytes(simulate(data, trial.settings, gap), data.ref);
        continue;
      }
      // Batch sub-millisecond replays on browsers with coarse timers.
      const start = now();
      let elapsed,
        count = 0;
      do {
        simulate(data, trial.settings, gap);
        count++;
        elapsed = now() - start;
      } while (elapsed < 5 && count < 64);
      trial.times.push(elapsed / count);
    }
  }
  return Object.fromEntries(
    trials.map(({ settings, bytes, times }) => [
      settings.method,
      { bytes, ms: times.sort((a, b) => a - b)[2] },
    ]),
  );
}

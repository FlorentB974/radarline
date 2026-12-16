// Switch at the measurement boundary, using the same two estimators as the
// standalone runs. The replay engine checks arrival times before dispatch.
// Forecast outputs never feed the history used by the next prediction.
import { createReconstruction } from './buffered-neural.js';
import { createNeuralPredictor } from './neural-prediction.js';

export function createHybridTracker(config, models) {
  return {
    // No eligible fix after the target. Only use the preceding history.
    forecast: createNeuralPredictor(config, models).forecast,
    // The next fix was received by target time + buffer.
    segment: createReconstruction(config, models),
  };
}

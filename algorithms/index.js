// Radarline’s estimator registry. No DOM, file system or network access.
import { createSimulator } from './engine.js';
import { groundTracker } from './ground-vector.js';
import { createImmTracker } from './imm-kalman.js';
import { createNeuralPredictor, projectFlight } from './neural-prediction.js';
import { createBufferedTracker } from './buffered-neural.js';
import { createHybridTracker } from './hybrid.js';

// Pass the same trained model data to every run. All temporal state and
// filter covariances are local to their individual run.
export function createAlgorithms(models) {
  function makeTracker(config) {
    switch (config.method) {
      case 'plain':
        return groundTracker;
      case 'imm':
        return createImmTracker(config);
      case 'predict':
        return createNeuralPredictor(config, models);
      case 'buffer':
        return createBufferedTracker(config, models);
      case 'hybrid':
        return createHybridTracker(config, models);
      default:
        throw new RangeError('Unknown tracker ' + config.method);
    }
  }
  return { Simulator: createSimulator(makeTracker), projectFlight };
}

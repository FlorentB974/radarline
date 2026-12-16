import { createAlgorithms } from '../algorithms/index.js';
import measurements from '../data/flights.json';
import experiments from '../data/experiments.json';
import summary from '../data/summary.json';
import live from '../data/live.json';
import weights from '../algorithms/weights/weights.json';
import slow from '../algorithms/weights/slow.json';
import reconstruct from '../algorithms/weights/reconstruct.json';

export const DATA = {
  flights: [...measurements],
  experiments,
  summary,
  live,
  weights,
  slow,
  reconstruct,
};
export const { Simulator, projectFlight } = createAlgorithms({ weights, slow, reconstruct });

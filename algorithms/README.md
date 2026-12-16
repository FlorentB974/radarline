# Radarline algorithms

Start with [the method registry](./index.js) or open a tracker directly. Each run has its own filter state. The models use fixed weights and keep no history between runs.

| Method | Key | With only older fixes | With fixes on both sides of the target |
| --- | --- | --- | --- |
| [Ground vector](./ground-vector.js) | `plain` | Project the last speed and ground track on a sphere | Interpolate linearly |
| [Interacting multiple model Kalman filter](./imm-kalman.js) | `imm` | Combine straight and turning motion estimates, fall back to ground vector if needed | Apply the switching RTS smoother |
| [Neural prediction](./neural-prediction.js) | `predict` | Predict forward and lateral displacement from up to four fixes | Continue forecasting from the earlier history |
| [Buffered neural](./buffered-neural.js) | `buffer` | Use the forward IMM with ground-vector fallback | Correct a Hermite curve with a learned residual, then try RTS if rejected |
| [Hybrid](./hybrid.js) | `hybrid` | Use the neural predictor | Use the same curve and fallbacks as buffered neural |

An exact known fix takes priority. If all segment estimators reject a leg, the engine connects its endpoints linearly. When the forecast horizon expires, an unbracketed estimate becomes unavailable.

## Follow a position through the engine

1. [Prepare and sample](./engine.js). Starting with the third report, hold out every fourth report except the final one. Each poll receives the most recent remaining fix. Repeated timestamps add no motion history.
2. **Separate the clocks.** To estimate flight time `t` with a delay of `B` seconds, accept reports received by `t + B`. For instance, a fix measured at 58 s and delivered at 60 s can help reconstruct the flight at 45 s when the delay reaches 15 s. A 10 s delay still requires a forecast.
3. **Choose the estimator.** A tracker with a `segment` function can reconstruct a leg if both endpoints are available. Otherwise the engine calls `forecast` with measured history ending at or before the target. Reconstructions share a batch only when the endpoints and available observations coincide.
4. [Compute the tangent](./geo.js). Differentiate each estimate using the same observations on both sides of the calculation. A correction caused by a new report therefore avoids an artificial speed spike. Ground track is measured clockwise from true north. Wind can make it differ from the aircraft’s nose heading.
5. **Score the withheld positions.** Coverage counts the proportion of test times with an estimate. Other statistics use the available estimates. Median and P90 use nearest ranks, RMSE uses the square root of mean squared error, and track differences wrap across north.

## Where the parameters enter

- **IMM.** The five-dimensional state contains horizontal position, horizontal velocity and turn rate. The coordinated-turn model uses an extended Kalman filter with a local Jacobian to propagate covariance. The initial turn probability is 10%. Measurement variance per horizontal axis is `sigma²` in square metres. Forward IMM uses up to eight fixes spanning at most 180 seconds.
- **[Rauch–Tung–Striebel smoothing](./rts.js).** The separate four-state smoother evaluates straight, sustained-turn and partial-turn motion. Its backward pass refines earlier estimates, likelihoods weight the hypotheses, and endpoint corrections keep both measured anchors fixed.
- **Neural forecast.** Poll intervals below 15 s select [robust-32](./weights/weights.json). Slower intervals select [mse-24](./weights/slow.json). Both use 53 inputs, hidden layers of 56 and 32 units, and two outputs. Inference averages mirrored inputs to treat left and right turns symmetrically.
- **Neural reconstruction.** The [Australian fine-tuned weights](./weights/reconstruct.json) map 32 inputs through 48 and 32 hidden units to six curve coefficients. A gain of zero retains the Hermite baseline on eligible legs. A gain of one applies the full correction. Gaps shorter than 15 s or longer than 135 s bypass this model.

## Run a comparison

Pass the three decoded JSON weight arrays and a recording to the library. Each row of `flight.truth` contains elapsed seconds, latitude, longitude, ground speed in knots and ground track in degrees. Rows must be chronological and start at zero.

```js
import { createAlgorithms } from "./algorithms/index.js";

const { Simulator } = createAlgorithms({ weights, slow, reconstruct });
const clip = Simulator.prepare(flight);
const config = {
  method: "hybrid",
  poll: 30,
  buffer: true,
  delay: 45,
  horizon: 75,
  history: 4,
  sigma: 80,
  gain: 1,
  speed: 0, // input speed bias in knots
  angle: 0, // input track bias in degrees
};
const outage = { start: 120, length: 0 };

const delayed = Simulator.simulate(clip, config, outage);
const immediate = Simulator.simulate(clip, { ...config, buffer: false }, outage);
console.table([delayed.stats, immediate.stats]);
```

The result includes `fixes` with arrival times, `rows` for playback, `tests` at the withheld times and `stats` for this recording. Each row’s `method` identifies the estimator that supplied the position, including fallbacks. Archived benchmarks also account for previously published waypoints, so their errors can differ from the direct estimates here.

# Radarline

[Simulator](https://florentb974.github.io/radarline/) · [Analysis](https://florentb974.github.io/radarline/#analysis) · [Algorithms](./algorithms/README.md)

Compare two to five aircraft trackers on the same ADS-B recording. Change the polling interval, playback delay and estimator settings independently. The map, speed, ground track and error plots share one playhead.

In **Run settings**, choose **Add run** to keep your existing comparisons and add a new tracker with Run A’s settings. **Compare all five with A’s settings** sets up one run per algorithm with identical inputs. Select a run’s polling summary to edit it, or use the × beside its name to remove it. Toggle a run in the telemetry legend to hide it without removing its scores. Drag the map to pan and choose **Fit flight** to recenter.

## First experiment

Choose **Experiments → Buffer on vs off**. Both runs use the hybrid tracker with 30-second polling. Pause during the turn and vary the second buffer from 0 to 45 seconds. The status under each algorithm shows whether it is predicting a future position or reconstructing the path between known fixes.

In **Analysis**, select **Parameter sweep → Buffer**. Each row recomputes all active runs on the selected recording. Select a row to apply its delay. Compare coverage alongside error, particularly if you enable an outage. The CSV export includes the input settings and each estimate.

Choose **Analysis → Resource usage → Measure** to compare all five algorithms on your device. Radarline pauses playback and gives every algorithm the current recording, Run A’s settings and the same outage. Replay time includes estimation and scoring and excludes drawing. The table reports the median of five timed trials after warmup. Results and weights are estimates in KiB, counting each numeric value as eight bytes. Actual browser memory also includes shared inputs, temporary allocations and object overhead.

## Tracker implementations

| Method | Source | Interactive guide |
| --- | --- | --- |
| Ground vector | [ground-vector.js](./algorithms/ground-vector.js) | [Project speed and track](https://florentb974.github.io/radarline/#algorithms/plain) |
| IMM Kalman | [imm-kalman.js](./algorithms/imm-kalman.js) | [Straight flight and coordinated turns](https://florentb974.github.io/radarline/#algorithms/imm) |
| Neural prediction | [neural-prediction.js](./algorithms/neural-prediction.js) | [Predict displacement](https://florentb974.github.io/radarline/#algorithms/predict) |
| Buffered neural | [buffered-neural.js](./algorithms/buffered-neural.js) | [Reconstruct a measured leg](https://florentb974.github.io/radarline/#algorithms/buffer) |
| Hybrid neural | [hybrid.js](./algorithms/hybrid.js) | [Switch between the networks](https://florentb974.github.io/radarline/#algorithms/hybrid) |

The [algorithm directory](./algorithms/) also contains the [RTS smoother](./algorithms/rts.js), [replay and scoring engine](./algorithms/engine.js), [geometry functions](./algorithms/geo.js) and [trained weights](./algorithms/weights). The source reader on the site uses the same JavaScript files as the simulator.

## Run locally

Use Node.js 20 or later. Development and deployment use Node 24.

```sh
npm ci
npm run check
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). Use `npm run dev` to rebuild and start the receiver after edits. `dist/index.html` also works offline in a current browser. A push to main runs the tests and publishes the contents of `dist/` to GitHub Pages.

## Live traffic

Choose **Live** to start collecting aircraft within 60 NM of Sydney. Keep the dialog open for about a minute. **Open in simulator** becomes available after six distinct observations of one aircraft. Choose a specific track to keep it selected, or let Radarline follow an active track until it is ready. Each track holds up to five minutes of observations. Disconnecting pauses collection. Closing the dialog stops it and discards any unimported tracks.

The static site requests [AvioADSB](https://avioadsb.org/docs/api) directly from your browser. Anonymous access allows 100 requests per network per UTC day for personal projects, education and research. Data: [AvioADSB](https://avioadsb.org) ([CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)). Radarline filters and resamples the reports. See the [terms](https://avioadsb.org/terms) for commercial use.

For [ADSB.lol](https://www.adsb.lol/docs/open-data/api/) instead, use `npm start` after building or download the [standalone receiver](https://florentb974.github.io/radarline/radarline.mjs), which needs no npm installation. Run `node radarline.mjs`, visit [127.0.0.1:4173](http://127.0.0.1:4173/) and choose **Live**.

Both feeds use per-session track identifiers. Radarline waits 11 seconds after each successful update and honours feed retry delays. Changing simulated polling has no effect on network traffic.

## Reading the results

- A buffer of B seconds lets the estimator use reports received by flight time t + B. Faster polls may repeat the same observation. The forward predictor ignores fixes measured after t.
- Every fourth fix starting with the third, excluding the endpoints, is withheld from all runs. Scores use those original timestamps. The playhead interpolates between measured positions. ADS-B positions have their own measurement error.
- Aircraft and chart cursors move on every animation frame. A forecast follows its last velocity for the fraction of a second before a correction. The new estimate appears when the poll arrives. Display interpolation leaves scores and CSV samples unchanged.
- Paired RMSE compares only timestamps when every active run returned a position. Coverage counts the fraction of test times with estimates. Ground track measures movement over Earth and may differ from aircraft heading.
- The archived benchmarks cover 832 windows from 106 Australian aircraft. They include waypoint publication rules. Interactive runs estimate each position directly. The networks use fixed weights during replay.
- The seven clips and local captures are for study only. Map extracts cover the example regions. Radarline is unsuitable for navigation.

## Data and attribution

Bundled recordings and local receiver data © [ADSB.lol](https://www.adsb.lol/), including the [11 December 2026 archive](https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.11-planes-readsb-prod-0). Australian training included separate aircraft recorded on 10 December. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). The bundled aircraft and map data extracts are included under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). DM Sans is distributed under the [SIL Open Font License](./assets/OFL.txt).

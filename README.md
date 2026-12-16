# Radarline

[Simulator](https://florentb974.github.io/radarline/) · [Analysis](https://florentb974.github.io/radarline/#analysis) · [Algorithms](./algorithms/README.md)

Compare two aircraft trackers on the same ADS-B recording. Change the polling interval, playback delay and estimator settings independently. The map, speed, ground track and error plots share one playhead.

## First experiment

Choose **Experiments → Buffer on vs off**. Both runs use the hybrid tracker with 30-second polling. Pause during the turn and vary the second buffer from 0 to 45 seconds. The status under each algorithm shows whether it is predicting a future position or reconstructing the path between known fixes.

In **Analysis**, select **Parameter sweep → Buffer**. Each row recomputes both runs on the selected recording. Select a row to apply its delay. Compare coverage alongside error, particularly if you enable an outage. The CSV export includes the input settings and each estimate.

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

The [standalone receiver](https://florentb974.github.io/radarline/radarline.mjs) includes the site and needs no npm installation. Run `node radarline.mjs`, open the local address above and choose **Live → Connect live**. The static site shows a dated Sydney snapshot until you run the receiver locally.

The receiver requests public [ADSB.lol](https://www.adsb.lol/docs/open-data/api/) reports within 60 NM of Sydney, roughly 11 seconds after each successful update. It replaces aircraft addresses with per-session identifiers. Capture stops when you close the dialog. After six distinct observations, **Open in simulator** imports the track. A longer capture provides more reference points. Changes to simulated polling never increase the upstream request rate.

## Reading the results

- A buffer of B seconds lets the estimator use reports received by flight time t + B. Faster polls may repeat the same observation. The forward predictor ignores fixes measured after t.
- Every fourth fix starting with the third, excluding the endpoints, is withheld from both runs. Scores use those original timestamps. The playhead interpolates between measured positions. ADS-B positions have their own measurement error.
- Paired RMSE compares only timestamps when both methods returned a position. Coverage counts the fraction of test times with estimates. Ground track measures movement over Earth and may differ from aircraft heading.
- The archived benchmarks cover 832 windows from 106 Australian aircraft. They include waypoint publication rules. Interactive runs estimate each position directly. The networks use fixed weights during replay.
- The seven clips and local captures are for study only. Map extracts cover the example regions. Radarline is unsuitable for navigation.

## Data and attribution

Aircraft data © [ADSB.lol](https://www.adsb.lol/), including the [11 December 2026 archive](https://github.com/adsblol/globe_history_2026/releases/tag/v2026.12.11-planes-readsb-prod-0). Australian training included separate aircraft recorded on 10 December. Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). The aircraft and map data extracts are included under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). DM Sans is distributed under the [SIL Open Font License](./assets/OFL.txt).

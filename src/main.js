import { initialise } from './controls.js';

initialise().catch((error) => {
  console.error(error);
  document.getElementById('stage').textContent =
    'Radarline could not load the flight data. Try a current browser with gzip decompression support.';
});

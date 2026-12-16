const $ = (s) => document.querySelector(s),
  $$ = (s) => Array.from(document.querySelectorAll(s));
const paths = {
  play: 'M6 4 20 12 6 20Z',
  pause: 'M8 5v14m8-14v14',
  back: 'M4 5v14m15-14L8 12l11 7z',
  next: 'M20 5v14M5 5l11 7-11 7z',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  down: 'm5 9 7 7 7-7',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  check: 'M5 12l5 5L20 6',
  close: 'M6 6l12 12M6 18 18 6',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6',
  locate:
    'M12 1v5m0 12v5M1 12h5m12 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  database: 'M3 6a9 3.5 0 1 1 18 0 9 3.5 0 1 1-18 0M3 6v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  radio:
    'M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a5.7 5.7 0 0 0 0 8M16 8a5.7 5.7 0 0 1 0 8M13.4 12a1.4 1.4 0 1 1-2.8 0 1.4 1.4 0 1 1 2.8 0',
  replay: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M11 9v6l4-3z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-3v-.1',
  map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15',
  chart: 'M4 20h16M6 16V9m6 7V4m6 12v-5',
  layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  speed: 'M3 17a10 10 0 1 1 18 0H3m9-4 5-5',
  direction: 'm4 11 16-7-7 16-2-7z',
  line: 'M2 16q5-13 10-5t10-5',
  plane:
    'M12 2c1 0 1.5 1.5 1.5 3v4l8 5v2l-8-2.7V18l2.5 2v1l-4-1-4 1v-1l2.5-2v-4.7L2.5 16v-2l8-5V5c0-1.5.5-3 1.5-3Z',
};
const icon = (k, s = 17) =>
  '<svg width="' +
  s +
  '" height="' +
  s +
  '" aria-hidden="true" viewBox="0 0 24 24" fill="' +
  (['play', 'plane'].includes(k) ? 'currentColor' : 'none') +
  '" stroke="currentColor" stroke-width="' +
  (k === 'pause' ? 4 : k === 'check' ? 2.7 : 1.8) +
  '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
Object.assign(paths, {
  code: 'm8 6-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
  sliders: 'M3 6h4m5 0h9M3 12h10m5 0h3M3 18h2m5 0h11M8 4h3v4H8zM14 10h3v4h-3zM6 16h3v4H6z',
  monitor: 'M3 12h4l3-8 4 16 3-8h4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  cross: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  book: 'M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
  copy: 'M8 8h12v13H8zM4 16H3V3h12v1',
  swap: 'M3 7h17l-4-4m5 14H4l4 4',
  dot: 'M3 12h18M12 3v18',
  spark: 'M3 18l6-7 4 3 8-10M15 4h6v6',
  settings:
    'M3 7h10m5 0h3M3 17h3m5 0h10M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
});

export { $, $$, icon };

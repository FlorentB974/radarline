// All external coordinates are degrees. Ground track increases clockwise
// from true north. Projection distances are metres.
export const RADIANS = Math.PI / 180;
export const EARTH_RADIUS = 6_371_008.8;
export const KNOTS_TO_MPS = 1852 / 3600;
const METERS_PER_DEGREE = EARTH_RADIUS * RADIANS;

export const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
export const norm = (angle) => ((angle % 360) + 360) % 360;
export const delta = (angle) => norm(angle + 540) - 180;

// The predictor operates on bounded longitude / course differences.
// Keep the same order of operations used for its training features.
export const wrap = (angle) => ((angle + 540) % 360) - 180;

// Great-circle displacement in the along-track / rightward frame.
export function components(a, b, heading) {
  const phi = a.lat * RADIANS,
    phi2 = b.lat * RADIANS;
  const dl = wrap(b.lon - a.lon) * RADIANS;
  const x = Math.sin(dl) * Math.cos(phi2);
  const y = Math.cos(phi) * Math.sin(phi2) - Math.sin(phi) * Math.cos(phi2) * Math.cos(dl);
  const d =
    EARTH_RADIUS *
    Math.atan2(
      Math.hypot(x, y),
      Math.sin(phi) * Math.sin(phi2) + Math.cos(phi) * Math.cos(phi2) * Math.cos(dl),
    );
  const beta = Math.atan2(x, y) - heading * RADIANS;
  return [d * Math.cos(beta), d * Math.sin(beta)];
}

// Destination from a measured position, forward metres and rightward metres.
export function project(fix, forward, right) {
  const d = Math.hypot(forward, right) / EARTH_RADIUS;
  const a = fix.lat * RADIANS,
    b = fix.track * RADIANS + Math.atan2(right, forward);
  const c = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b));
  const dl = Math.atan2(
    Math.sin(b) * Math.sin(d) * Math.cos(a),
    Math.cos(d) - Math.sin(a) * Math.sin(c),
  );
  return { lat: c / RADIANS, lon: wrap(fix.lon + dl / RADIANS) };
}

// A local tangent-plane approximation suffices for short error vectors.
function offset(a, b) {
  return [
    delta(b.lon - a.lon) * METERS_PER_DEGREE * Math.cos(((a.lat + b.lat) * RADIANS) / 2),
    (b.lat - a.lat) * METERS_PER_DEGREE,
  ];
}

export const distance = (a, b) => Math.hypot(...offset(a, b));

export function tangent(a, b, dt) {
  const [east, north] = offset(a, b);
  return {
    gs: ((Math.hypot(east, north) / dt) * 3600) / 1852,
    track: norm(Math.atan2(east, north) / RADIANS),
  };
}

export function interpolate(a, b, t) {
  const r = (t - a.t) / (b.t - a.t);
  return {
    t,
    lat: a.lat + r * (b.lat - a.lat),
    lon: a.lon + r * delta(b.lon - a.lon),
    gs: a.gs + r * (b.gs - a.gs),
    track: norm(a.track + r * delta(b.track - a.track)),
  };
}

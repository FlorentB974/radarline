// Radarline local receiver. Uses only Node built-ins.
import { createHmac, randomBytes } from 'node:crypto';

import { createServer } from 'node:http';
import { setDefaultResultOrder } from 'node:dns';

// Prefer IPv4 on networks advertising an unreachable IPv6 route.
setDefaultResultOrder('ipv4first');

const host = '127.0.0.1';
const port = Number(process.argv[2] ?? 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Expected a port between 1 and 65535.');
}
const authority = host + (port === 80 ? '' : ':' + port);
const origin = 'http://' + authority;

const source = 'https://api.adsb.lol/v2/point/-33.95/151.17/60';
const secret = randomBytes(32); // Stable within one local server session.

function normalize({ now, ac }) {
  if (!Number.isFinite(now) || now < 1e12 || !Array.isArray(ac)) throw new Error('Invalid feed.');
  const aircraft = [];
  for (const a of ac) {
    if (!a || typeof a.hex !== 'string' || !/^~?[a-f0-9]{6}$/i.test(a.hex) || a.alt_baro === 'ground')
      continue;
    const { lat, lon, gs, track, seen_pos: age } = a;
    const alt = Number.isFinite(a.alt_baro) ? a.alt_baro : a.alt_geom;
    if (
      ![lat, lon, gs, track, age, alt].every(Number.isFinite) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      gs <= 0 ||
      track < 0 ||
      track > 360 ||
      age < 0 ||
      age > 60
    )
      continue;
    const id = createHmac('sha256', secret).update(a.hex.toLowerCase()).digest('hex').slice(0, 10);
    aircraft.push({ id, lat, lon, gs, track: track % 360, alt, age });
  }
  return JSON.stringify({ now: Math.round(now), aircraft });
}

let cached,
  pending,
  nextAttempt = 0,
  failures = 0;
async function refresh() {
  let retry = 0;
  try {
    const response = await fetch(source, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      const wait = response.headers.get('retry-after');
      if (wait) retry = /^\d+$/.test(wait) ? Date.now() + Number(wait) * 1000 : Date.parse(wait) || 0;
      await response.body?.cancel();
      throw new Error('Feed unavailable.');
    }
    cached = normalize(await response.json());
    nextAttempt = Date.now() + 10000;
    failures = 0;
  } catch (error) {
    console.warn('Live update failed', error.cause?.code ?? error.name);
    cached = undefined;
    nextAttempt = Math.max(retry, Date.now() + Math.min(300000, 30000 * 2 ** failures++));
  }
}

export function startReceiver(page) {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    function send(status, body, type = 'text/plain') {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
      res.end(body);
    }
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== origin)) {
      return send(403, 'Local receiver only.');
    }
    if (req.method !== 'GET') return send(405, 'GET only.');
    const path = req.url.split('?')[0];
    if (path === '/' || path === '/index.html') {
      return send(200, page, 'text/html');
    }
    if (req.url !== '/api/live') return send(404, 'Not found.');
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return send(403, 'Local receiver only.');
    if (Date.now() >= nextAttempt) {
      pending ??= refresh().finally(() => {
        pending = undefined;
      });
      await pending;
    }
    if (!cached) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((nextAttempt - Date.now()) / 1000)));
      return send(503, '{"error":"Live data temporarily unavailable."}', 'application/json');
    }
    send(200, cached, 'application/json');
  }).listen(port, host, () => console.log('Radarline at ' + origin));
}

import { DATA, projectFlight } from './models.js';
import { modal } from './views.js';
import { normalizeFeed } from './feed.js';

const browserFeed = 'https://avioadsb.org/v1/point/-33.95/151.17/60';
const pollMs = 11000;
const minimum = 6;
// Reopening the dialog or reconnecting must not bypass the feed's cooldown.
let nextAllowed = 0;

// All live state belongs to this dialog. Importing copies a single track only.
function openLive(importCapture) {
  modal('Sydney live capture', '<div id="capture"></div>');
  const root = document.getElementById('capture');
  const dialog = document.getElementById('dialog');
  const local = document.body.hasAttribute('data-receiver');
  const tracks = new Map();
  const ids = new Map();
  function identify(hex) {
    if (!ids.has(hex)) ids.set(hex, (ids.size + 1).toString(16).padStart(2, '0'));
    return ids.get(hex);
  }
  let current,
    pinned = false,
    counter = 0,
    session,
    timer,
    countdown,
    due,
    feedTime,
    error = '',
    retries = 0;
  const clock = (t) => new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  const metres = (d) => Math.round(d).toLocaleString('en-AU') + ' m';
  const xy = (a, b) => [
    (b.lon - a.lon) * 111195 * Math.cos((a.lat * Math.PI) / 180),
    (b.lat - a.lat) * 111195,
  ];
  const distance = (a, b) => Math.hypot(...xy(a, b));
  const active = () => tracks.get(current);
  function intake(data) {
    if (
      !Number.isFinite(data.now) ||
      data.now < 1e12 ||
      data.now > 1e13 ||
      !Array.isArray(data.aircraft) ||
      (feedTime != null && data.now / 1000 <= feedTime)
    )
      throw Error();
    feedTime = data.now / 1000;
    for (const a of data.aircraft) {
      if (
        !a ||
        typeof a.id !== 'string' ||
        !/^[a-f0-9]{2,10}$/.test(a.id) ||
        ![a.lat, a.lon, a.gs, a.track, a.alt, a.age].every(Number.isFinite) ||
        a.gs <= 0 ||
        a.age < 0 ||
        a.age > 60 ||
        Math.abs(a.lat) > 90 ||
        Math.abs(a.lon) > 180
      )
        continue;
      const t = feedTime - a.age;
      if (!tracks.has(a.id)) tracks.set(a.id, { number: ++counter, fixes: [], pending: [] });
      const tr = tracks.get(a.id),
        prev = tr.fixes.at(-1);
      // Rounded position ages can make a repeated report look slightly newer.
      if (prev && (t - prev.t < 0.25 || (prev.lat === a.lat && prev.lon === a.lon))) continue;
      if (prev && t - prev.t > 45) {
        tr.forecastStart = t;
        tr.pending = [];
        tr.check = null;
      }
      // Check earlier forecasts only when measured fixes bracket their target.
      for (const v of tr.pending) {
        if (!prev || v.t > t || v.t < prev.t || t - prev.t > 20) continue;
        const f = (v.t - prev.t) / (t - prev.t);
        const ref = { lat: prev.lat + (a.lat - prev.lat) * f, lon: prev.lon + (a.lon - prev.lon) * f };
        tr.check = { t: v.t, vector: distance(ref, v.vector), neural: distance(ref, v.neural) };
      }
      tr.pending = tr.pending.filter((v) => v.t > t);
      tr.fixes.push({ ...a, t });
      tr.fixes = tr.fixes.filter((q) => q.t >= t - 300);
      const h = tr.fixes.filter((f) => f.t >= (tr.forecastStart ?? -Infinity)).slice(-4);
      tr.count = h.length;
      tr.forecast = {
        t: t + 30,
        vector: projectFlight(null, h, 30),
        neural: projectFlight(DATA.weights, h, 30),
      };
      if (a.age <= 10) tr.pending.push(tr.forecast);
    }
    for (const [id, tr] of tracks) if (feedTime - tr.fixes.at(-1).t > 300) tracks.delete(id);
    if (!active()) {
      pinned = false;
      current = tracks.keys().next().value;
    }
    // Until a replay is ready, prefer a track that keeps reporting. Never merge
    // tracks, or move away from an explicit choice while it is still available.
    if (!pinned && active()?.fixes.length < minimum) {
      for (const [id, tr] of tracks) {
        const best = active();
        if (feedTime - tr.fixes.at(-1).t > 15) continue;
        if (feedTime - best.fixes.at(-1).t > 15 || tr.fixes.length > best.fixes.length) current = id;
      }
    }
  }
  function plot(tr) {
    // Rotate into the latest ground track frame. Both axes use the same scale.
    const a = tr.fixes.at(-1),
      r = (a.track * Math.PI) / 180,
      { vector, neural } = tr.forecast;
    const position = (p) => {
      const [e, n] = xy(a, p);
      return [e * Math.sin(r) + n * Math.cos(r), e * Math.cos(r) - n * Math.sin(r)];
    };
    const v = position(vector),
      u = position(neural);
    const k = Math.min(
      290 / Math.max(1, Math.abs(v[0]), Math.abs(u[0])),
      44 / Math.max(1, Math.abs(v[1]), Math.abs(u[1])),
    );
    const [x, y] = [45 + v[0] * k, 62 + v[1] * k],
      [a1, b1] = [45 + u[0] * k, 62 + u[1] * k];
    return `<svg viewBox="0 0 460 124" role="img" aria-label="Thirty second forecasts along the most recent ground track">
      <path stroke="var(--line)" stroke-dasharray="3 5" d="M0 62H460M45 0V124M145 0V124M245 0V124M345 0V124M445 0V124"/>
      <g stroke="var(--amber)" stroke-width="2" fill="none"><path d="M45 62L${x} ${y}"/><circle cx="${x}" cy="${y}" r="7"/></g>
      <path d="M45 62L${a1} ${b1}" stroke="var(--cyan)" stroke-width="2" stroke-dasharray="5 5"/>
      <circle cx="${a1}" cy="${b1}" r="3.6" fill="var(--cyan)"/>
      <path fill="var(--ink)" d="M33 53L56 62L33 71L38 62Z"/>
      <g font-size="12" font-family="var(--mono)"><text x="14" y="22" fill="var(--muted)">TRACK →</text><text x="14" y="108" fill="var(--ink)">FIX</text>
      <text x="362" y="28" fill="var(--amber)">○ Vector</text><text x="362" y="105" fill="var(--cyan)">● Neural</text></g></svg>`;
  }
  function details(tr) {
    if (!tr) return feedTime ? '<p>No moving aircraft reported yet.</p>' : '';
    const last = tr.fixes.at(-1),
      f = tr.forecast,
      c = tr.check,
      n = tr.fixes.length;
    return `<select aria-label="Select a Sydney track" id="capture-track">${[...tracks]
      .map(([id, row]) => {
        const p = row.fixes.at(-1);
        return (
          '<option value="' +
          id +
          '" ' +
          (id === current ? 'selected' : '') +
          '>Track ' +
          String(row.number).padStart(2, '0') +
          ' · ' +
          Math.round(p.alt).toLocaleString('en-AU') +
          ' ft · ' +
          row.fixes.length +
          (row.fixes.length === 1 ? ' fix · ' : ' fixes · ') +
          Math.round(feedTime - p.t) +
          ' s old</option>'
        );
      })
      .join('')}</select>
    <div class="cp-line"><span>Ground speed <b>${Math.round(last.gs)} kt</b></span><span>Track <b>${last.track.toFixed(1)}°</b></span></div>
    ${plot(tr)}
    ${tr.fixes.some((a, i) => i > 0 && a.t - tr.fixes[i - 1].t > 45) ? '<p>Capture interrupted. Earlier fixes remain available for replay. The predictor restarted after a gap longer than 45 s.</p>' : ''}
    <div class="cp-line"><span>Forecast separation at +30 s</span><b>${metres(distance(f.vector, f.neural))}</b></div>
    <p>Both forecasts start at the latest fix. Separation measures disagreement. The neural predictor uses ${tr.count} of up to four fixes.</p>
    ${c ? `<div class="cp-line"><span>Vector error <b>${metres(c.vector)}</b></span><span>Neural error <b>${metres(c.neural)}</b></span></div><p>Last check at ${clock(c.t)}. Reference interpolated between fixes at most 20 s apart.</p>` : ''}
    <div class="cp-line cp-bottom"><div role="status">${n >= minimum ? n + ' fixes · ' + Math.round(last.t - tr.fixes[0].t) + ' s captured' : `${n} of ${minimum} fixes collected<progress aria-label="Capture progress" value="${n}" max="${minimum}"></progress>`}</div>
    <button type="button" data-cp="open" ${n >= minimum ? '' : 'disabled'}>Open in simulator →</button></div>
    ${session && feedTime - last.t > 20 ? '<p role="alert">This track has stopped updating. Choose a fresher track above.</p>' : ''}`;
  }
  function updateCountdown() {
    const el = root.querySelector('#capture-next');
    if (!el) return;
    const seconds = Math.max(0, Math.ceil((due - Date.now()) / 1000));
    el.textContent =
      seconds > 120
        ? 'Retry at ' + clock(due / 1000)
        : seconds
          ? (retries ? 'Retry in ' : 'Next update in ') + seconds + ' s'
          : 'Requesting update…';
  }
  function draw() {
    const status = !session
      ? 'Capture paused'
      : retries
        ? 'Waiting to reconnect'
        : feedTime
          ? 'Receiving reports'
          : 'Connecting…';
    root.innerHTML = `<div class="cp-line"><div><strong>${status}</strong>
      ${feedTime ? '<time>' + clock(feedTime) + '</time>' : ''}</div>
      <button type="button" data-cp="toggle">${session ? 'Disconnect' : 'Connect live'}</button></div>
      ${session ? '<div class="cp-line"><span id="capture-next"></span><span>60 NM · SYD</span></div>' : ''}
      ${error ? '<p role="alert">' + error + '</p>' : ''}
      ${details(active())}
      <p class="cp-help">${session ? 'Keep this window open. Six fixes usually take about a minute.' : 'Reconnect to collect more fixes.'} Each track holds up to five minutes.</p>
      <p class="cp-help">${local ? 'ADSB.lol via your local receiver.' : document.getElementById('avio-credit').innerHTML + ' · 100 requests per network per day.'}</p>
      ${!local && error ? '<p class="cp-help">For an alternative feed, <a href="./radarline.mjs" download="radarline.mjs">download the ADSB.lol receiver</a>, run <code>node radarline.mjs</code> with Node 20+ and open <a href="http://127.0.0.1:4173/" target="_blank" rel="noopener">127.0.0.1:4173</a>.</p>' : ''}`;
    updateCountdown();
  }
  function stop() {
    clearTimeout(timer);
    clearInterval(countdown);
    session?.abort();
    session = null;
    retries = 0;
  }
  function dispose() {
    stop();
    window.removeEventListener('pagehide', dispose);
  }
  function connect() {
    session = new AbortController();
    countdown = setInterval(updateCountdown, 1000);
    poll(session);
  }
  function schedule(token, delay) {
    due = Date.now() + delay;
    timer = setTimeout(() => poll(token), delay);
  }
  async function poll(token) {
    if (!root.isConnected || !dialog.open) {
      dispose();
      return;
    }
    if (Date.now() < nextAllowed) {
      schedule(token, nextAllowed - Date.now());
      return;
    }
    nextAllowed = Date.now() + pollMs;
    const request = new AbortController();
    const cancel = () => request.abort();
    token.signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 15000);
    let retry = 30,
      problem = 'Update interrupted.';
    try {
      const res = await fetch(local ? '/api/live' : browserFeed, {
        signal: request.signal,
        cache: 'no-store',
        mode: local ? 'same-origin' : 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (session !== token) return;
      if (!res.ok) {
        retry = Math.max(30, Number(res.headers.get('retry-after')) || 0);
        if (res.status === 429) problem = 'The feed has reached its request limit.';
        nextAllowed = Date.now() + retry * 1000;
        throw Error();
      }
      const data = await res.json();
      if (session !== token) return;
      intake(local ? data : normalizeFeed(data, identify));
      error = '';
      retries = 0;
      nextAllowed = Date.now() + pollMs;
      schedule(token, pollMs);
    } catch {
      if (session !== token) return;
      if (++retries <= 2) {
        error = problem;
        schedule(token, retry * 1000);
      } else {
        stop();
        error = problem + ' Capture paused after three failed updates.';
      }
    } finally {
      clearTimeout(timeout);
      token.signal.removeEventListener('abort', cancel);
    }
    draw();
  }
  root.onchange = (e) => {
    if (e.target.id === 'capture-track') {
      current = e.target.value;
      pinned = true;
      draw();
    }
  };
  root.onclick = (e) => {
    if (e.target.dataset.cp === 'toggle') {
      error = '';
      if (session) stop();
      else connect();
      draw();
    }
    if (e.target.dataset.cp === 'open' && active()?.fixes.length >= minimum) {
      const arr = active().fixes,
        t0 = arr[0].t;
      dispose();
      dialog.close();
      importCapture({
        name: 'Sydney live capture',
        kind: 'capture',
        source: local ? 'adsb.lol' : 'avio',
        startUTC: new Date(t0 * 1000).toISOString(),
        truth: arr.map((a) => [+(a.t - t0).toFixed(3), a.lat, a.lon, a.gs, a.track]),
      });
    }
  };
  dialog.addEventListener('close', dispose, { once: true });
  window.addEventListener('pagehide', dispose);
  connect();
  draw();
}

export { openLive };

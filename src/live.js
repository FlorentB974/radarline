import { DATA, projectFlight } from './models.js';
import { modal } from './views.js';

// All live state belongs to this dialog. Importing copies a single track only.
function openLive(importCapture) {
  modal('Sydney live capture', '<div id="capture"></div>');
  const root = document.getElementById('capture');
  const dialog = document.getElementById('dialog');
  const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const tracks = new Map();
  let current,
    counter = 0,
    session,
    timer,
    feedTime,
    error = '',
    saved = true,
    retries = 0;
  const clock = (t) => new Date(t * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  const metres = (d) => Math.round(d).toLocaleString('en-AU') + ' m';
  const xy = (a, b) => [
    (b.lon - a.lon) * 111195 * Math.cos((a.lat * Math.PI) / 180),
    (b.lat - a.lat) * 111195,
  ];
  const distance = (a, b) => Math.hypot(...xy(a, b));
  const active = () => tracks.get(current);
  function intake(data, snapshot = false) {
    if (
      !Number.isFinite(data.now) ||
      data.now < 1e12 ||
      data.now > 1e13 ||
      !Array.isArray(data.aircraft)
    )
      throw Error();
    if (saved && !snapshot) {
      tracks.clear();
      current = null;
      counter = 0;
      saved = false;
    }
    feedTime = data.now / 1000;
    for (const a of data.aircraft) {
      if (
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
      if (prev && t - prev.t < 0.25) continue;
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
      if (!snapshot && a.age <= 10) tr.pending.push(tr.forecast);
    }
    for (const [id, tr] of tracks) if (feedTime - tr.fixes.at(-1).t > 300) tracks.delete(id);
    if (!active()) current = tracks.keys().next().value;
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
    if (!tr) return '<p>No usable reports yet. Keep the feed connected to collect updates.</p>';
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
    ${c ? `<div class="cp-line"><span>Vector error <b>${metres(c.vector)}</b></span><span>Neural error <b>${metres(c.neural)}</b></span></div><p>Last check at ${clock(c.t)}. Reference interpolated between fixes at most 20 s apart.</p>` : saved ? '' : '<p>Forecast checks appear after fresh fixes span a 30 s prediction.</p>'}
    <div class="cp-line cp-bottom"><span>${n >= 6 ? Math.round(last.t - tr.fixes[0].t) + ' s captured' : n + ' / 6 fixes needed'}</span><button type="button" data-cp="open" ${n >= 6 ? '' : 'disabled'}>Open in simulator →</button></div>`;
  }
  function draw() {
    const status = saved
      ? 'Saved snapshot'
      : session
        ? retries
          ? 'Waiting to reconnect'
          : 'Receiving reports'
        : 'Capture paused';
    root.innerHTML = `<div class="cp-line"><div><strong>${status}</strong><time>${clock(feedTime)}</time></div>
      ${local ? '<button type="button" data-cp="toggle">' + (session ? 'Disconnect' : 'Connect live') + '</button>' : '<b>60 NM · SYD</b>'}</div>
      ${error ? '<p role="alert">' + error + '</p>' : ''}
      ${details(active())}
      <p class="cp-help">${local ? 'Connect to request ADSB.lol updates about every 11 s within 60 NM of Sydney. Keep this window open to collect up to five minutes per track. The simulator resamples the captured fixes.' : 'This is a saved observation. To capture new reports, <a href="./radarline.mjs" download="radarline.mjs">download the Radarline receiver</a>. Run <code>node radarline.mjs</code> with Node 20 or newer, then open <a href="http://127.0.0.1:4173/" target="_blank" rel="noopener">127.0.0.1:4173</a>. Choose Live, then Connect live.'}</p>`;
  }
  function stop() {
    clearTimeout(timer);
    session?.abort();
    session = null;
    retries = 0;
  }
  function dispose() {
    stop();
    window.removeEventListener('pagehide', dispose);
  }
  async function poll(token) {
    if (!root.isConnected || !dialog.open) {
      dispose();
      return;
    }
    const request = new AbortController();
    const cancel = () => request.abort();
    token.signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 15000);
    let retry = 30;
    try {
      const res = await fetch('/api/live', {
        signal: request.signal,
        cache: 'no-store',
        mode: 'same-origin',
      });
      if (!res.ok) {
        retry = Math.max(30, Number(res.headers.get('retry-after')) || 0);
        throw Error();
      }
      const data = await res.json();
      if (session !== token) return;
      intake(data);
      error = '';
      retries = 0;
      timer = setTimeout(() => poll(token), 11000);
    } catch {
      if (session !== token) return;
      if (++retries <= 2) {
        error = 'Update interrupted. The last snapshot stays visible. Retrying in ' + retry + ' s.';
        timer = setTimeout(() => poll(token), retry * 1000);
      } else {
        stop();
        error = 'Capture paused after three failed updates. The last snapshot stays visible.';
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
      draw();
    }
  };
  root.onclick = (e) => {
    if (e.target.dataset.cp === 'toggle' && local) {
      error = '';
      if (session) stop();
      else {
        session = new AbortController();
        poll(session);
      }
      draw();
    }
    if (e.target.dataset.cp === 'open' && active()?.fixes.length >= 6) {
      const arr = active().fixes,
        t0 = arr[0].t;
      dispose();
      dialog.close();
      importCapture({
        name: 'Sydney live capture',
        kind: 'capture',
        startUTC: new Date(t0 * 1000).toISOString(),
        truth: arr.map((a) => [+(a.t - t0).toFixed(3), a.lat, a.lon, a.gs, a.track]),
      });
    }
  };
  dialog.addEventListener('close', dispose, { once: true });
  window.addEventListener('pagehide', dispose);
  intake(DATA.live, true);
  draw();
}

export { openLive };

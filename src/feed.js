// Both providers use readsb fields. Only keep motion data and a session identifier.
export function normalizeFeed({ now, ac }, identify) {
  if (!Number.isFinite(now) || now < 1e12 || now > 1e13 || !Array.isArray(ac))
    throw new Error('Invalid feed.');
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
    const id = identify(a.hex.toLowerCase());
    aircraft.push({ id, lat, lon, gs, track: track % 360, alt, age });
  }
  return { now: Math.round(now), aircraft };
}

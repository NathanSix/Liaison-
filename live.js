// Live subway information: next trains, planned work, station stairs. All of it is optional; the plan works without any.
(function (g) {
'use strict';
const V = {}, BASE = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const get = async (u, as, ms) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 9000); try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r[as](); } finally { clearTimeout(t); } };
V.get = get;
/* The forecast by date. Open-Meteo sees 16 days ahead but now and then turns a shared phone address away; then the National Weather Service steps in with the next seven. */
V.forecast = async (la, lo, old = {}) => {
  try {
    const { daily: w } = await get('https://api.open-meteo.com/v1/forecast?latitude=' + la + '&longitude=' + lo + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=16', 'json'), out = {};
    w.time.forEach((d, i) => { if (w.temperature_2m_max[i] != null) out[d] = { hi: Math.round(w.temperature_2m_max[i]), lo: Math.round(w.temperature_2m_min[i]), p: w.precipitation_probability_max[i] || 0, snow: /^(7[1-7]|8[56])$/.test(String(w.weather_code[i])) }; });
    return out;
  } catch (e) {
    const at = await get('https://api.weather.gov/points/' + la + ',' + lo, 'json'), f = await get(at.properties.forecast, 'json'), out = {};
    for (const x of f.properties.periods) {
      if (+x.startTime.slice(11, 13) < 5) continue; // the rest of last night
      const d = x.startTime.slice(0, 10), p = (x.probabilityOfPrecipitation || {}).value || 0, o = out[d] || (out[d] = { hi: null, lo: null, p: 0, snow: false }); o[x.isDaytime ? 'hi' : 'lo'] = Math.round(x.temperature);
      if (p > o.p) { o.p = p; o.snow = /snow|flurr|blizzard/i.test(x.shortForecast) && !/rain|sleet/i.test(x.shortForecast); }
    }
    for (const d in out) { const o = out[d], q = old[d] || {}; if (o.hi == null) o.hi = q.hi; if (o.lo == null) o.lo = q.lo; if (o.hi == null || o.lo == null) delete out[d]; } // half a day is not a forecast
    return out;
  }
};
const feedOf = r => /^([1-7]X?|GS)$/.test(r) ? '' : /^(A|C|E|H|FS)$/.test(r) ? '-ace' : /^(B|D|F|FX|M)$/.test(r) ? '-bdfm' : /^(N|Q|R|W)$/.test(r) ? '-nqrw' : /^(J|Z)$/.test(r) ? '-jz' : r === 'G' ? '-g' : r === 'L' ? '-l' : r === 'SI' ? '-si' : null;

/* The feed is protocol buffers. These few lines read only the parts needed. */
const text = new TextDecoder();
function walk(b, p, e, cb) {
  const v = () => { let r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x & 128); return r; };
  while (p < e) { const k = v(), f = Math.floor(k / 8), w = k & 7; if (w === 0) cb(f, v()); else if (w === 2) { const n = v(); cb(f, 0, p, p + n); p += n; } else if (w === 5) p += 4; else if (w === 1) p += 8; else return; }
}
V.parse = buf => {
  const b = new Uint8Array(buf), out = [], str = (a, z) => text.decode(b.subarray(a, z));
  walk(b, 0, b.length, (f, _, a, z) => { if (f !== 2) return; walk(b, a, z, (f, _, a, z) => { if (f !== 3) return;
    const t = { r: '', s: [] };
    walk(b, a, z, (f, _, a, z) => {
      if (f === 1) walk(b, a, z, (f, _, a, z) => { if (f === 5) t.r = str(a, z); });
      if (f === 2) { const u = { id: '', a: 0, d: 0 }; walk(b, a, z, (f, _, a, z) => { if (f === 4) u.id = str(a, z); else if (f === 2 || f === 3) walk(b, a, z, (h, v) => { if (h === 2) u[f === 2 ? 'a' : 'd'] = v; }); }); t.s.push(u); }
    });
    out.push(t); }); });
  return out;
};
V.ping = () => get(BASE + 'nyct%2Fgtfs-l', 'arrayBuffer');
const cache = {};
async function feed(k) { const c = cache[k]; if (c && Date.now() - c.t < 20000) return c.p; const p = get(BASE + 'nyct%2Fgtfs' + k, 'arrayBuffer').then(V.parse); cache[k] = { t: Date.now(), p }; p.catch(() => { delete cache[k]; }); return p; }
/* Next trains that really go from the ride's first station to its last: [{r, dep, arr, last}] in epoch seconds. */
V.pick = (trips, seg, nowS) => {
  const on = seg.sid + (seg.d ? 'S' : 'N'), out = [];
  for (const t of trips) { const i = t.s.findIndex(x => x.id === on); if (i < 0) continue; const j = t.s.findIndex((x, k) => k > i && x.id.slice(0, -1) === seg.did); if (j < 0) continue; const dep = t.s[i].d || t.s[i].a; if (dep < nowS - 15) continue; out.push({ r: t.r, dep, arr: t.s[j].a || t.s[j].d, last: t.s[t.s.length - 1].id }); }
  return out.sort((a, b) => a.dep - b.dep);
};
V.next = async seg => {
  if (!seg.ids || !seg.sid || seg.sid[0] === 'P') return null;
  const ks = [...new Set(seg.ids.map(feedOf))].filter(k => k != null), all = (await Promise.all(ks.map(feed))).flat();
  return V.pick(all, seg, Date.now() / 1e3);
};

/* Planned work and delays. Kept small: only what touches the days of the trip. */
const pad = n => String(n).padStart(2, '0');
V.epoch = (date, min) => { // New York clock time to epoch seconds
  const [y, m, d] = date.split('-').map(Number), g0 = Date.UTC(y, m - 1, d, 5, Math.round(min)) / 1e3, h = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date(g0 * 1e3)).find(x => x.type === 'timeZoneName').value;
  return g0 - (/-4/.test(h) ? 3600 : 0);
};
V.shrink = (j, from, to) => (j.entity || []).map(e => {
  const a = e.alert; if (!a) return null; const m = a['transit_realtime.mercury_alert'] || {}, type = m.alert_type || '';
  if (/Station Notice|Extra Service|Special Schedule|Information/i.test(type)) return null;
  const p = (a.active_period || []).map(x => [x.start || 0, x.end || 0]).filter(x => x[0] < to && (!x[1] || x[1] > from)); if (!p.length) return null;
  const ie = a.informed_entity || [], r = [...new Set(ie.map(x => x.route_id).filter(Boolean))], s = [...new Set(ie.map(x => x.stop_id).filter(Boolean))]; if (!r.length) return null;
  const h = ((a.header_text || {}).translation || []).find(x => x.language === 'en') || {}, d = ((a.description_text || {}).translation || []).find(x => x.language === 'en') || {};
  return { id: e.id, type, r, s, p, h: (h.text || '').replace(/\s+/g, ' ').trim(), d: (d.text || '').trim().slice(0, 700) };
}).filter(Boolean);
let alerts = store.get('lz.al') || { t: 0, list: [] };
V.alertsAge = () => Date.now() - alerts.t;
V.setAlerts = a => { alerts = a; };
V.loadAlerts = async (firstDate, lastDate) => {
  const j = await get(BASE + 'camsys%2Fsubway-alerts.json', 'json', 20000), t = Date.now() / 1e3;
  alerts = { t: Date.now(), list: V.shrink(j, Math.max(t, V.epoch(firstDate, 0)), V.epoch(lastDate, 1600)).concat(V.shrink(j, t, t + 3600).filter(a => !/Planned/.test(a.type))) };
  const seen = new Set(); alerts.list = alerts.list.filter(a => !seen.has(a.id) && seen.add(a.id)); store.set('lz.al', alerts); return alerts.list.length;
};
const wrongWay = (h, seg) => {
  if (/both directions/i.test(h)) return false; const dir = seg.dir || '';
  if (/\buptown\b/i.test(h) && !/\bdowntown\b/i.test(h)) return seg.d === 1; if (/\bdowntown\b/i.test(h) && !/\buptown\b/i.test(h)) return seg.d === 0;
  const m = [...h.matchAll(/([A-Z0-9][A-Za-z0-9./ ]*?(?:-[A-Z][A-Za-z ]*?)?)-bound/g)].map(x => x[1].replace(/^(?:In|No|All)\b.*?,\s*/, '').replace(/^(all|All|some|Some|no|No) /, '').trim());
  return m.length ? !m.some(x => dir.includes(x) || (seg.head || []).some(k => k.includes(x))) : false;
};
/* Notices that touch one ride at a given moment. bad = it may not run the way the plan says.
   Trains skipping stops you only pass through do not matter, and neither does an express making extra stops. */
V.notices = (seg, date, min) => {
  if (!seg.ids || !seg.vid) return []; const t = V.epoch(date, min), out = [], ends = [seg.from[0], seg.to[0]];
  for (const a of alerts.list) {
    if (!a.r.some(r => seg.ids.includes(r)) || !a.p.some(p => p[0] <= t + seg.m * 60 && (!p[1] || p[1] >= t)) || wrongWay(a.h, seg)) continue;
    const atEnd = a.s.includes(seg.sid) || a.s.includes(seg.did), along = !a.s.length || a.s.some(s => seg.vid.includes(s)); let bad;
    if (/Stops Skipped|Local to Express/i.test(a.type)) { const named = seg.via.some(v => a.h.includes(v[0])); bad = named ? ends.some(n => a.h.includes(n)) : atEnd; if (!bad) continue; }
    else if (/Express to Local/i.test(a.type)) continue;
    else if (/Boarding Change/i.test(a.type)) { if (!a.s.includes(seg.sid)) continue; bad = false; }
    else if (/Suspend/i.test(a.type)) { if (!along) continue; bad = true; }
    else if (/Reroute|Trunk|Route Change/i.test(a.type)) { if (!along) continue; bad = atEnd || !a.s.length; }
    else { if (!along) continue; bad = /severe|no .*service/i.test(a.type); }
    out.push({ id: a.id, h: a.h, d: a.d, type: a.type, bad });
  }
  return out;
};

/* Where the subway stairs are, so walks aim at a staircase and not the middle of a station. */
V.stairs = async () => {
  const c = store.get('lz.st'); if (c && c.n > 500) return c.m;
  const j = await get("https://data.ny.gov/resource/i9wp-a4ja.json?$select=gtfs_stop_id,entrance_latitude,entrance_longitude&$where=entry_allowed='YES'&$limit=5000", 'json', 20000), m = {}; let n = 0;
  for (const x of j) for (const id of String(x.gtfs_stop_id || '').split(/[;,/\s]+/)) { if (!id) continue; (m[id] = m[id] || []).push([+(+x.entrance_latitude).toFixed(5), +(+x.entrance_longitude).toFixed(5)]); n++; }
  if (n > 500) store.set('lz.st', { n, m }); return m;
};
g.Live = V;
if (typeof module !== 'undefined') module.exports = V;
})(typeof window !== 'undefined' ? window : globalThis);

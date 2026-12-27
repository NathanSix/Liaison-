// Walking directions: turns a routing-server line into a handful of plain steps, and tracks progress along it.
(function (g) {
'use strict';
const N = {}, R = 6371e3, D = Math.PI / 180;
N.dist = (a, b) => { const x = (b[1] - a[1]) * D * Math.cos((a[0] + b[0]) / 2 * D), y = (b[0] - a[0]) * D; return R * Math.hypot(x, y); };
N.bearing = (a, b) => { const x = (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * D), y = b[0] - a[0]; return (Math.atan2(x, y) / D + 360) % 360; };
N.decode = (s, p = 1e5) => { let i = 0, la = 0, lo = 0; const o = []; while (i < s.length) { for (const k of [0, 1]) { let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += d; else la += d; } o.push([la / p, lo / p]); } return o; };
const diff = (a, b) => ((b - a + 540) % 360) - 180;
const segDist = (p, a, b) => { // distance from p to segment ab in metres, and how far along
  const k = Math.cos(a[0] * D) * R * D, m = R * D, px = (p[1] - a[1]) * k, py = (p[0] - a[0]) * m, bx = (b[1] - a[1]) * k, by = (b[0] - a[0]) * m, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0;
  return [Math.hypot(px - t * bx, py - t * by), t];
};
const dp = (c, tol) => { // Douglas-Peucker, returns kept indices
  const keep = new Set([0, c.length - 1]), st = [[0, c.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = segDist(c[i], c[a], c[b])[0]; if (d > m) { m = d; k = i; } } if (m > tol) { keep.add(k); st.push([a, k], [k, b]); } }
  return [...keep].sort((a, b) => a - b);
};
N.cum = c => { let d = 0; return c.map((p, i) => d += i ? N.dist(c[i - 1], p) : 0); };
N.heading = (br, manhattan) => {
  if (manhattan) { const r = (br - 29 + 360) % 360; return r < 45 || r >= 315 ? 'uptown' : r < 135 ? 'east' : r < 225 ? 'downtown' : 'west'; }
  return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(br / 45) % 8];
};
const SHORT = { Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Place: 'Pl', Road: 'Rd', Square: 'Sq', Drive: 'Dr', Parkway: 'Pkwy', Lane: 'Ln', Plaza: 'Plz' };
N.short = n => n.replace(/^(West|East|North|South) (?=\S)/, (m, d) => d[0] + ' ').replace(/ (Street|Avenue|Boulevard|Place|Road|Square|Drive|Parkway|Lane|Plaza)\b(?=$| (?:North|South|East|West)$)/, (m, w) => ' ' + SHORT[w]);
/* steps: [{at: metres from start, line index, text for the screen, say for the voice}] */
N.moves = (coords, names, dest, manhattan) => {
  const cum = N.cum(coords), total = cum[cum.length - 1];
  let idx = dp(coords, 14);
  // fold in short jogs (crossings, sidewalk ends)
  for (let ch = true; ch && idx.length > 2;) { ch = false; for (let i = 0; i < idx.length - 1; i++) if (cum[idx[i + 1]] - cum[idx[i]] < 28) { idx.splice(i === 0 ? 1 : i + 1 === idx.length - 1 ? i : (cum[idx[i]] - cum[idx[i - 1]] < cum[idx[i + 2]] - cum[idx[i + 1]] ? i : i + 1), 1); ch = true; break; } }
  const legs = []; for (let i = 0; i < idx.length - 1; i++) legs.push({ a: idx[i], b: idx[i + 1], br: N.bearing(coords[idx[i]], coords[idx[i + 1]]) });
  // merge legs that keep going the same way
  const m = []; for (const l of legs) { const p = m[m.length - 1]; if (p && Math.abs(diff(p.br, l.br)) < 32) { p.b = l.b; p.br = N.bearing(coords[p.a], coords[p.b]); } else m.push({ ...l }); }
  const nameFor = l => { const best = {}; for (const n of names || []) { if (!n.name) continue; const o = Math.min(n.to, cum[l.b]) - Math.max(n.from, cum[l.a]); if (o > 0) best[n.name] = (best[n.name] || 0) + o; } const k = Object.keys(best).sort((a, b) => best[b] - best[a])[0]; return k && best[k] > Math.min(25, (cum[l.b] - cum[l.a]) * .25) ? k : ''; };
  const steps = m.map((l, i) => {
    const h = N.heading(l.br, manhattan), nm = nameFor(l), way = x => x ? ' on ' + x : ''; let f, turn = 0;
    if (!i) f = x => 'Head ' + h + way(x);
    else { turn = diff(m[i - 1].br, l.br); const side = turn < 0 ? 'left' : 'right', a = Math.abs(turn); f = x => (a > 155 ? 'Turn around' : a < 50 ? 'Bear ' + side : 'Turn ' + side) + way(x) + ', heading ' + h; }
    return { at: cum[l.a], i: l.a, text: f(nm && N.short(nm)), say: f(nm), name: nm, turn, len: cum[l.b] - cum[l.a] };
  });
  steps.push({ at: total, i: coords.length - 1, text: 'Arrive at ' + dest, say: 'Arrive at ' + dest, turn: 0, len: 0, end: true });
  return { coords, cum, total, steps };
};
N.project = (p, rt) => { // nearest spot on the route
  let best = [1e9, 0, 0]; for (let i = 0; i < rt.coords.length - 1; i++) { const [d, t] = segDist(p, rt.coords[i], rt.coords[i + 1]); if (d < best[0]) best = [d, i, t]; }
  const [off, i, t] = best; return { off, along: rt.cum[i] + t * (rt.cum[i + 1] - rt.cum[i]) };
};
N.pointAt = (rt, m) => { let i = 0; while (i < rt.cum.length - 2 && rt.cum[i + 1] < m) i++; const s = rt.cum[i + 1] - rt.cum[i] || 1, t = Math.max(0, Math.min(1, (m - rt.cum[i]) / s)), a = rt.coords[i], b = rt.coords[i + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
N.next = (rt, along) => { const i = rt.steps.findIndex(s => s.at > along + 4); return i < 0 ? rt.steps.length - 1 : i; };
N.feet = m => { const f = m * 3.28084; return f < 1000 ? Math.max(10, Math.round(f / (f < 200 ? 10 : 50)) * (f < 200 ? 10 : 50)) + ' ft' : (m / 1609.34).toFixed(1) + ' mi'; };
N.fromOSRM = j => { const r = j.routes[0]; let d = 0; const names = []; for (const l of r.legs) for (const s of l.steps || []) { names.push({ name: s.name, from: d, to: d + s.distance }); d += s.distance; } return { line: r.geometry, names: names.filter(n => n.name) }; };
/* Sidewalks have no names on the map, so ask which street runs beside the middle of each stretch. */
N.askPoints = rt => { const out = []; for (const st of rt.steps) { if (st.end || st.name || st.len < 38) continue; for (const f of st.len > 130 ? [.25, .5, .75] : [.5]) out.push({ ll: N.pointAt(rt, st.at + st.len * f), at: st.at, len: st.len }); } return out.slice(0, 40); };
N.addNames = (names, pts, ways) => { const by = new Map(); pts.forEach((p, i) => { const w = ways[i]; if (!w || !w.name || w.distance > 32) return; const m = by.get(p.at) || {}; m[w.name] = (m[w.name] || 0) + 1 + (32 - w.distance) / 100; by.set(p.at, m); }); for (const [at, m] of by) { const k = Object.keys(m).sort((a, b) => m[b] - m[a])[0], p = pts.find(x => x.at === at); names.push({ name: k, from: at, to: at + p.len }); } return names; };
g.Nav = N;
if (typeof module !== 'undefined') module.exports = N;
})(typeof window !== 'undefined' ? window : globalThis);

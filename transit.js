// Route finder. Works offline from the official weekday timetable: walk, ride (up to three trains), walk.
(function (g) {
'use strict';
const X = {};
let D = null, thru = [], trf = [], ent = null, memo = new Map(), dcache = new Map(), pace = 20;
const GRID = 1.27;                 // street distance over straight-line distance
const IN = 2, OUT = 1.5;           // street to platform, platform to street
const rad = Math.PI / 180;
const mi = (a, b) => { const x = (b[1] - a[1]) * rad * Math.cos((a[0] + b[0]) / 2 * rad), y = (b[0] - a[0]) * rad; return 3958.8 * Math.sqrt(x * x + y * y); };
const B36 = c => c <= '9' ? +c : c.charCodeAt(0) - 87;
const show = r => ({ GS: 'S', FS: 'S', H: 'S', '7X': '7', '6X': '6', FX: 'F', SI: 'SIR' }[r] || r);
X.show = show;
// Trains run at a handful of different frequencies through the day, so times are grouped.
const band = t => t < 420 ? 6 : t < 570 ? 8 : t < 930 ? 12 : t < 1200 ? 17 : t < 1350 ? 21 : t < 1440 ? 23 : 25;

X.load = d => {
  D = d; memo.clear(); dcache.clear(); thru = d.st.map(() => []); trf = d.st.map(() => []);
  D.pt.forEach((p, i) => { p.f = p.f || [...p[5]].map(B36); p[3].forEach((s, k) => thru[s].push([i, k])); });
  D.tr.forEach(([a, b, m]) => trf[a].push([b, m]));
};
X.ready = () => !!D;
X.pace = m => { if (m !== pace) { pace = m; memo.clear(); } };   // minutes per mile on foot
// Real stair locations, when the phone has fetched them: {stationCode: [[lat,lon],...]}
X.entrances = e => { ent = e; memo.clear(); };
X.hasEntrances = () => !!ent;
// Measured walks between a station and a place, for spots where the map distance misleads: [stationCode, [lat,lon], miles]
let paths = [];
X.paths = p => { paths = p || []; memo.clear(); };
const door = (s, ll) => { // closest way in to a station from a point
  const st = D.st[s], c = [st[1], st[2]], list = ent && ent[st[5]]; let b = c, bd = 1e9;
  if (list) for (const p of list) { const q = mi(p, ll); if (q < bd) { bd = q; b = p; } } else bd = mi(c, ll);
  for (const p of paths) if (p[0] === st[5] && mi(p[1], ll) < .06) return [b, p[2] / GRID];
  return [b, bd];
};
const freq = (p, h) => { h -= 5; return h < 0 || h > 23 ? 0 : p.f[h]; };

// Everywhere one train takes you from station s, treating lines that share the trip as one.
function direct(s, hr, av) {
  const key = av ? s + '|' + hr + '|' + av : s * 32 + hr; let r = dcache.get(key); if (r) return r; r = new Map(); dcache.set(key, r);
  const by = new Map(), t = hr * 60 + 30;
  for (const [pi, k] of thru[s]) {
    const p = D.pt[pi]; if (av && av.includes(p[0])) continue; const off = p[4], seq = p[3], f = freq(p, Math.floor((t - off[k] / 2) / 60)); if (!f) continue;
    for (let j = k + 1; j < seq.length; j++) { const d = seq[j], c = [(off[j] - off[k]) / 2, f, pi, k, j], a = by.get(d); if (a) a.push(c); else by.set(d, [c]); }
  }
  by.forEach((a, d) => {
    if (a.length > 1) a.sort((x, y) => x[0] - y[0]);
    let F = 0, W = 0, tot = 1e9, n = 0;
    for (; n < a.length; n++) { const c = a[n]; if (c[0] >= tot) break; F += c[1]; W += c[0] * c[1]; tot = 30 / F + W / F; }
    r.set(d, { w: Math.min(15, 30 / F), ride: W / F, use: n < a.length ? a.slice(0, n) : a });
  });
  return r;
}
const near = (ll, max, n) => { const o = []; for (let i = 0; i < D.st.length; i++) { const s = D.st[i]; if (Math.abs(s[1] - ll[0]) > .016 || Math.abs(s[2] - ll[1]) > .021) continue; const [e, d] = door(i, ll); if (d <= max) o.push([i, d, e]); } return o.sort((a, b) => a[1] - b[1]).slice(0, n); };

/* Best train trip between two points leaving at minute t. Null when there is none. av lists lines to stay off. */
X.ride = (a, b, t, av) => {
  if (!D) return null; const hr = band(t);
  const key = a[0].toFixed(4) + a[1].toFixed(4) + b[0].toFixed(4) + b[1].toFixed(4) + '|' + hr + (av ? '|' + av : ''); if (memo.has(key)) return memo.get(key);
  const A = near(a, .95, 14), Z = near(b, .95, 14); let best = null;
  if (A.length && Z.length) {
    const score = (time, rides, walk) => time + (rides - 1) * 4 + walk * 6, W = pace * GRID;
    const low = mi(a, b) * 1.9;    // nothing on rails covers the ground faster than this many minutes
    let front = A.map(q => ({ s: q[0], t: q[1] * W + IN, n: 0, wk: q[1], acc: q, prev: null })), seen = new Map();
    for (let round = 0; round < 3; round++) {
      const reach = new Map();
      for (const l of front) {
        if (best && score(l.t + 1, l.n + 1, l.wk) > best.sc) continue;
        const m = direct(l.s, hr, av);
        for (const z of Z) { const x = m.get(z[0]); if (!x) continue; const tm = l.t + x.w + x.ride + OUT + z[1] * W, wk = l.wk + z[1], sc = score(tm, l.n + 1, wk); if (!best || sc < best.sc) best = { sc, m: tm, wk, l, x, z, from: l.s, to: z[0] }; }
        if (round < 2) m.forEach((x, d) => { const at = l.t + x.w + x.ride, o = reach.get(d); if (!o || at < o.t) reach.set(d, { t: at, l, x, d }); });
      }
      if (round === 2 || (best && best.m < low + 14) || (round === 1 && best && best.m < 60)) break;
      const nx = new Map(), put = (s, tm, r) => { const o = nx.get(s); if (tm < (seen.get(s) ?? 1e9) && (!o || tm < o.t)) nx.set(s, { s, t: tm, n: r.l.n + 1, wk: r.l.wk, acc: r.l.acc, prev: r }); };
      reach.forEach((r, d) => { const st = D.st[d]; if (best && score(r.t + 2 + mi([st[1], st[2]], b) * 1.9, r.l.n + 2, r.l.wk) > best.sc) return; put(d, r.t + 1.5, r); for (const [y, m] of trf[d]) put(y, r.t + m, r); });
      front = [...nx.values()]; front.forEach(l => seen.set(l.s, l.t));
    }
  }
  const out = best ? build(best, hr) : null; memo.set(key, out); return out;
};
const nm = i => D.st[i][0], pos = i => [D.st[i][1], D.st[i][2]], stn = n => /station\)?$/i.test(n) ? n : n + ' station';
const and = (l, w) => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' ' + w + ' ' + l[l.length - 1];
X.and = and;
const colour = (r, st) => (st[5][0] === 'P' && D.rt[r + '~phl']) || D.rt[r] || ['555555', 'FFFFFF'];
function rideSeg(s, d, x, hr) {
  const u = x.use, main = u.slice().sort((p, q) => q[1] - p[1])[0], p = D.pt[main[2]], dir = p[1], st = D.st[s];
  const ids = [...new Set(u.map(c => D.pt[c[2]][0]))], L = [...new Set(ids.map(show))].sort(), heads = [...new Set(u.map(c => D.hd[D.pt[c[2]][2]]))];
  // other trains on the same side of the platform that would take you wrong
  const other = new Set(), exp = new Set();
  for (const [pi, k] of thru[s]) { const q = D.pt[pi]; if (q[1] !== dir || k === q[3].length - 1 || !freq(q, Math.floor((hr * 60 + 30 - q[4][k] / 2) / 60))) continue; if (q[3].indexOf(d) > k) continue; const n = show(q[0]); if (L.includes(n)) { if (/X$/.test(q[0])) exp.add(n); } else other.add(n); }
  const label = (dir ? st[4] : st[3]).replace(/ & (?=.* & )/g, ', '), run = p[3].slice(main[3], main[4] + 1);
  return { r: and(L, 'or'), L, C: L.map(n => { const id = ids.find(i => show(i) === n); return colour(id, st).slice(0, 2); }), ids, dir: label, head: heads, n: main[4] - main[3], m: Math.max(1, Math.round(x.ride)), wait: Math.max(1, Math.round(x.w)), from: [nm(s), pos(s)], to: [nm(d), pos(d)],
    via: run.map((i, k) => [nm(i), pos(i), (p[4][main[3] + k] - p[4][main[3]]) / 2]), vid: run.map(i => D.st[i][5]), not: [...other].sort(), exp: [...exp], line: colour(p[0], st)[0], sid: st[5], did: D.st[d][5], d: dir };
}
function build(b, hr) {
  const legs = []; let l = b.l, d = b.to, x = b.x; while (l) { legs.unshift([l.s, d, x, l]); if (!l.prev) break; const r = l.prev; d = r.d; x = r.x; l = r.l; }
  const acc = legs[0][3].acc, segs = [], W = pace * GRID;
  segs.push({ w: [stn(nm(acc[0])), acc[2]], m: Math.max(1, Math.round(acc[1] * W)), mi: acc[1] * GRID, stn: 1 });
  legs.forEach(([s, e, y], i) => { if (i) { const pr = legs[i - 1][1]; segs.push({ x: 1, m: 2, at: nm(s), same: pr === s || nm(pr) === nm(s) }); } segs.push(rideSeg(s, e, y, hr)); });
  segs.push({ w: null, m: Math.max(1, Math.round(b.z[1] * W)), mi: b.z[1] * GRID, out: b.z[2] });
  return { m: Math.round(b.m), mi: b.wk * GRID, segs, rides: legs.length };
}
X.walkMiles = (a, b) => mi(a, b) * GRID;
X.walkMin = (a, b) => mi(a, b) * GRID * pace;
X.color = r => D && D.rt[r];
g.Transit = X;
if (typeof module !== 'undefined') module.exports = X;
})(typeof window !== 'undefined' ? window : globalThis);

// Day planner: takes a list of places and works out which day, what order and roughly when.
// It tries thousands of arrangements against the real travel times and keeps the best one.
(function (g) {
'use strict';
const P = {}, E = () => g.Engine, outOf = s => s.out || s.ll;
const LUNCH = [690, 870], DINNER = [1050, 1230], NEVER = 4000, SKIP = [700, 1500, 3500, 3900];
const mealOf = s => s.k !== 'food' ? 0 : s.bar ? 3 : s.dur >= 35 ? 1 : 2;     // 1 a proper meal, 2 a bite, 3 a bar
const sweetOf = s => s.k === 'food' && (s.sw || s.pm || s.am && (s.dur || 0) < 35) ? 1 : 0;   // coffee, pastry, ice cream: goes with anything
const LONG = 8, HEAVY = 5;   // hours out before a day starts to feel long, and how much that counts
const USUAL = { shop: [600, 1200], see: [540, 1290], food: [480, 1320], wander: [480, 1380] };
P.stays = s => !!(s.fix || s.flex || s.keep >= 3 || s.k === 'bed' || s.k === 'plane');

/* days: [{day, fixed: stops that keep their place}], items: stops free to go anywhere.
   An item with a list in `any` is one place out of several: the one that suits the route gets picked. A longer visit
   is not held against a place, and `lean` is how many extra minutes of travel the better-loved ones are worth.
   Returns {days: [[stops]], left: [stops], cost}. tick(0..1) is called as it works; return false from it to stop. */
P.solve = async (days, trip, items, o = {}) => {
  const e = E(), N = [], ix = new Map(), add = (s, x) => { const i = N.length; N.push({ s, i, dur: s.dur || 0, min: s.min || 0, keep: s.keep == null ? 1 : s.keep, meal: mealOf(s), sw: sweetOf(s), at: s.tm === 'at', by: s.by || 0, out: e.city(outOf(s)), city: e.city(s.ll), ...x }); return i; };
  const D = days.map((d, k) => { const c = (trip.wx || {})[d.day.city] || d.day.start.ll, sun = e.sun(d.day.date, c), r = { k, day: d.day, id: d.day.id, dow: d.day.dow, go: d.day.go, by: d.day.by, sun, s0: add(d.day.start, { home: 1 }), s1: d.day.stay ? add({ ...d.day.stay, k: 'x' }, { home: 1 }) : -1 }; r.seq = d.fixed.map(s => add(s, { lock: 1 })); return r; });
  const G = items.map(s => { const l = s.any || [s], mid = l.reduce((a, x) => a + (x.dur || 0), 0) / l.length; return l.map(x => add(x, l.length > 1 ? { bias: -(x.lean || 0) - ((x.dur || 0) - mid) / 60 * 22 } : {})); }), gid = new Map(), face = g => N[G[g][0]], T = new Int16Array(N.length * N.length).fill(-1);
  const leg = (a, b) => { const q = a * N.length + b; let m = T[q]; if (m < 0) { const l = e.leg(N[a].s, { ...N[b].s, via: null }, trip, 780); m = l.far ? 2000 : l.m + (l.mode === 'walk' ? 0 : 2); T[q] = m; } return m; };
  G.forEach((l, g) => l.forEach(i => gid.set(i, g))); let seed = o.seed || 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const T0 = () => performance.now(); let slice = T0(), told = 0; const breathe = async f => { if (T0() - slice < 22) return true; await new Promise(r => setTimeout(r, 0)); slice = T0(); told = Math.max(told, f); return !o.tick || o.tick(told) !== false; };

  // travel times first: only between places in the same city
  let done = 0;
  for (const a of N) { for (const b of N) if (a !== b && (a.out === b.city) && !(a.home && b.home)) leg(a.i, b.i); if (!await breathe(.35 * ++done / N.length)) return null; }

  const held = new Map();
  const cost = (d, seq, note) => {
    let t = d.go, p = d.s0, c = 0, go = 0, load = 0, ate = -1e4, bit = -1e4, bitSw = 0, meals = 0; const kinds = [];
    for (let q = 0; q < seq.length; q++) {
      const n = N[seq[q]], s = n.s, m = leg(p, n.i), arr = t + m; go += m; let st = arr, end;
      if (s.fix) { if (arr > s.t - n.by) c += NEVER + (arr - s.t + n.by) * 20; st = s.t; end = st + n.dur; }
      else {
        const h = s.hours ? s.hours[d.dow] : undefined; if (h === null) c += 9000; if (h && st < h[0]) st = h[0]; if (s.t != null && st < s.t) st = s.t; if (n.at && arr > s.t + 5) c += NEVER + (arr - s.t) * 20;
        if (n.meal === 1 && !n.at && !n.lock) { // dinner is not at four in the afternoon
          const was = st; if (st > 630 && st < LUNCH[0]) st = LUNCH[0]; else if (st > LUNCH[1] + (meals ? 0 : 60) && st < DINNER[0]) st = DINNER[0]; if (h && st + n.min > h[1]) st = was; if (note && st > was) note(n, st);
          c += st < 630 ? s.am ? 4 : 45 : st < LUNCH[0] ? 0 : st <= LUNCH[1] ? 0 : st < DINNER[0] ? (st - LUNCH[1]) * .6 : Math.max(0, st - DINNER[1]) * .7;
        }
        st = e.slot(s, st); end = s.lv != null ? Math.max(st + n.min, s.lv) : st + n.dur;
        if (s.flex) { const x = N[seq[q + 1]]; if (x && x.s.fix) end = Math.max(Math.min(end, x.s.t - x.by - leg(n.i, x.i)), st + n.min); }
        if (h) { if (st + n.min > h[1]) c += NEVER + (st + n.min - h[1]) * 20; else if (end > h[1]) { c += (end - h[1]) * .8; end = h[1]; } }
        const idle = st - arr; if (idle > 75) c += (idle - 75) * .08; if (n.lock) c += Math.min(75, idle) * .2; // an afternoon of nothing before check-in counts too
        if (!n.lock) {
          if (s.cat) { if (kinds.includes(s.cat)) c += 45; kinds.push(s.cat); } // the second coffee is for another day
          c += (n.bias || 0) + Math.min(75, idle) * (q ? .45 : .25); load += end - st; if (n.at) c += Math.max(0, arr - s.t + 10) * 3; if (s.light && (st + Math.min(25, n.dur) > d.sun.set || st < d.sun.rise)) c += 1600;
          const u = s.u || (h === undefined && !n.at && USUAL[s.k]); if (u && !n.at) { const w = s.u ? 1.5 : .5; c += Math.max(0, u[0] - st) * w + Math.max(0, end - u[1]) * w; }
          if (s.am) c += Math.max(0, st - 690) * .35;
          if (s.pm) c += Math.max(0, 780 - st) * .35;
          if (n.meal === 3) c += Math.max(0, 960 - st) * .4;
        }
        if (n.meal === 1) { if (st - ate < 165) c += 40 + (165 - st + ate) * 2; else if (st - bit < 120) c += bitSw ? st - bit < 45 ? 8 : 0 : 18 + (120 - st + bit) * .5; ate = bit = end; bitSw = 0; meals++; } else if (n.meal === 2) { if (st - bit < 120) c += n.sw || bitSw ? st - bit < 60 && n.sw === bitSw ? 14 : 0 : 26 + (120 - st + bit) * .4; if (!s.am && !n.lock) c += Math.max(0, 660 - st) * .3; bit = end; bitSw = n.sw; }
      }
      t = end; p = n.i;
    }
    if (d.s1 >= 0) { const m = leg(p, d.s1); go += m; t += m; } if (d.by != null && t > d.by) c += NEVER + (t - d.by) * 20;
    const hrs = (load + go) / 60; return c + go + Math.max(0, t - 1290) * .25 + hrs * hrs * 1.8 + Math.max(0, hrs - LONG) ** 2 * HEAVY + (hrs > 5 && !meals && t > 1140 && t - d.go > 420 ? 12 : 0);
  };
  const ok = (d, seq, q, n) => { const p = q ? N[seq[q - 1]] : N[d.s0], x = q < seq.length ? N[seq[q]] : null; return (q ? p.out : e.city(d.day.start.ll)) === n.city && !e.sealed(p.s, x && x.s); };
  const memo = D.map(() => new Map()), of = (d, seq) => { const k = seq.join(), m = memo[d.k]; let v = m.get(k); if (v === undefined) { v = cost(d, seq); if (m.size > 40000) m.clear(); m.set(k, v); } return v; };
  const want = n => SKIP[n.keep] + (n.at ? 300 : 0);
  const put = (S, C, g) => { // cheapest place for one item, or leave it out
    const l = G[g]; let best = want(face(g)), bd = -1, bq = 0, bi = -1, second = best; const taken = l.length > 1 && new Set(S.flatMap(q => q.map(i => N[i].s.id)));
    for (const i of l) { const n = N[i]; if (taken && taken.has(n.s.id)) continue; 
      for (const d of D) { if (n.s.on && n.s.on !== d.id) continue; const s = S[d.k], base = C[d.k]; for (let q = 0; q <= s.length; q++) { if (!ok(d, s, q, n)) continue; const v = of(d, [...s.slice(0, q), i, ...s.slice(q)]) - base; if (v < best) { second = best; best = v; bd = d.k; bq = q; bi = i; } else if (v < second) second = v; } } }
    return { best, bd, bq, bi, gap: second - best };
  };
  const place = (S, C, w) => { if (w.bd < 0) return false; S[w.bd] = [...S[w.bd].slice(0, w.bq), w.bi, ...S[w.bd].slice(w.bq)]; C[w.bd] = of(D[w.bd], S[w.bd]); return true; };
  const total = (C, out) => C.reduce((a, b) => a + b, 0) + out.reduce((a, g) => a + want(face(g)), 0);

  // first pass: whatever has the most to lose by waiting goes in first
  let S = D.map(d => d.seq.slice()), C = D.map((d, k) => of(d, S[k])), out = G.map((_, g) => g);
  for (;;) { let pick = null; for (const g of out) { const w = put(S, C, g); if (w.bd < 0) continue; const v = w.gap + face(g).keep * 60; if (!pick || v > pick.v) pick = { v, g, w }; } if (!pick) break; place(S, C, pick.w); out = out.filter(g => g !== pick.g); if (!await breathe(.35 + .15 * (1 - out.length / Math.max(1, G.length)))) return null; }
  // then keep pulling a few things out and putting them back better
  let cur = total(C, out), best = { S: S.map(x => x.slice()), out: out.slice(), v: cur }; const ms = o.ms || Math.min(3200, 500 + G.length * 130), t0 = T0(), most = o.most || 30000; let it = 0;
  if (G.length > 1 || G.length && G[0].length > 1) for (; it < most; it++) {
    const f = Math.max((T0() - t0) / ms, it / most); if (f >= 1) break; if (it % 8 === 0 && !await breathe(.5 + .5 * f)) return null;
    const inside = S.flatMap((s, k) => s.filter(i => !N[i].lock)), k = 1 + Math.floor(rnd() * Math.min(6, inside.length)); let take;
    if (rnd() < .12 && inside.length) { const q = Math.floor(rnd() * S.length); take = S[q].filter(i => !N[i].lock); } else if (rnd() < .5 && inside.length) { const a = inside[Math.floor(rnd() * inside.length)]; take = inside.slice().sort((x, y) => leg(a, x) - leg(a, y)).slice(0, k); } else take = inside.slice().sort(() => rnd() - .5).slice(0, k);
    const gone = new Set(take), S2 = S.map(s => s.some(i => gone.has(i)) ? s.filter(i => !gone.has(i)) : s), C2 = S2.map((s, q) => s === S[q] ? C[q] : of(D[q], s)), way = rnd(); let todo = [...take.map(i => gid.get(i)), ...out], left = [];
    todo.sort(way < .35 ? () => rnd() - .5 : way < .7 ? (a, b) => face(b).keep - face(a).keep || face(b).dur - face(a).dur : (a, b) => (face(b).s.hours ? 1 : 0) - (face(a).s.hours ? 1 : 0) || face(b).dur - face(a).dur);
    for (const g of todo) { const w = put(S2, C2, g); if (rnd() < .015 || !place(S2, C2, w)) left.push(g); }
    const v = total(C2, left); if (v < cur - Math.log(rnd() + 1e-9) * 14 * (1 - f)) { S = S2; C = C2; out = left; cur = v; if (v < best.v - 1e-6) best = { S: S.map(x => x.slice()), out: out.slice(), v }; }
  }
  const res = best.S.map((seq, k) => { const hold = new Map(); cost(D[k], seq, (n, st) => hold.set(n.i, st)); return seq.map(i => { const s = { ...N[i].s }; if (hold.has(i)) { s.t = hold.get(i); s.tm = 'from'; s.auto = 1; } return s; }); });
  return { days: res, left: best.out.map(g => items[g]), cost: best.v, tries: it };
};

/* The planner rounds a little. This checks every day against the exact schedule and takes out whatever breaks it. */
P.settle = (days, fixed, trip, res, free, opts = []) => {
  const e = E(), left = res.left.slice(), out = days.map((d, k) => ({ ...d, stops: res.days[k] })), whose = new Map(free.flatMap(s => (s.any || [s]).map(x => [x.id, s])));
  out.forEach((d, k) => { const base = e.badness(e.run({ ...d, stops: fixed[k] }, trip, opts[k] || {}));
    for (let n = 0; n < 40; n++) { const r = e.run(out[k], trip, opts[k] || {}); if (e.badness(r) <= base) break;
      const c = out[k].stops.filter(s => whose.has(s.id)).map(s => { const z = { ...out[k], stops: out[k].stops.filter(x => x !== s) }; return { s, z, b: e.badness(e.run(z, trip, opts[k] || {})) + (s.keep || 0) * 25 }; }).sort((a, b) => a.b - b.b)[0]; if (!c) break; out[k] = c.z; left.push(whose.get(c.s.id)); } });
  for (const it of left.slice()) { let best = null; const on = new Set(out.flatMap(d => d.stops.map(s => s.id)));
    for (const s of it.any || [it]) { if (on.has(s.id)) continue; out.forEach((d, k) => { if (s.on && s.on !== d.id || e.city(s.ll) !== d.city && !d.stops.some(x => e.city(outOf(x)) === e.city(s.ll))) return; const b = e.bestInsert(d, trip, s, opts[k] || {}); if (b && b.bad <= 0 && !b.row.dark && (!best || b.score < best.b.score)) best = { k, b }; }); }
    if (best) { out[best.k] = best.b.day; left.splice(left.indexOf(it), 1); } }
  return { days: out, left };
};
g.Planner = P;
if (typeof module !== 'undefined') module.exports = P;
})(typeof window !== 'undefined' ? window : globalThis);

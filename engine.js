// Scheduling engine: works out how to get to each stop, when you arrive, what no longer fits, and the cheapest way to fix it.
(function (g) {
'use strict';
const E = {}, T = () => g.Transit;
const pad = n => String(n).padStart(2, '0');
E.clock = m => { m = Math.round(m); const d = ((m % 1440) + 1440) % 1440, h = Math.floor(d / 60); return (h % 12 || 12) + ':' + pad(d % 60) + (h < 12 ? ' AM' : ' PM'); };
E.span = m => { m = Math.max(0, Math.round(m)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + r + ' min' : ''); };
E.miles = (a, b) => { const t = Math.PI / 180, x = (b[1] - a[1]) * t * Math.cos((a[0] + b[0]) / 2 * t), y = (b[0] - a[0]) * t; return 3958.8 * Math.hypot(x, y); };
const clone = o => JSON.parse(JSON.stringify(o));
E.clone = clone;
const outOf = s => s.out || s.ll;

// Which side of the water a point is on, so nobody is told to walk across a river. The outlines come with the plan.
let geo = { river: [], cities: {}, boxes: [] }, pace = 20, memo = new Map();
E.setGeo = x => { geo = x; memo.clear(); };
E.setPace = m => { pace = m; memo.clear(); if (T()) T().pace(m); };   // minutes per mile
E.forget = () => memo.clear();
E.known = () => null;    // the app supplies real walking distances here once it has them
E.boro = ll => {
  const [la, lo] = ll, z = geo.zone, rv = geo.river;
  if (!z || la < z[0] || la > z[1] || lo < z[2] || lo > z[3]) return 'x';
  for (const [k, a, b, c, d] of geo.boxes) if (la >= a && la <= b && lo >= c && lo <= d) return k;
  let i = 0; while (i < rv.length - 2 && rv[i + 1][0] < la) i++;
  const [a, b] = [rv[i], rv[i + 1]], edge = a[1] + (b[1] - a[1]) * (la - a[0]) / (b[0] - a[0]);
  return lo < edge ? 'M' : 'E';
};
E.city = ll => { for (const k in geo.cities) if (E.miles(ll, geo.cities[k]) < 25) return k; return 'other'; };

const onRails = (r, b) => ({ m: r.m, mode: 'train', mi: r.mi, segs: r.segs.map(s => s.w === null ? { ...s, w: [b.n, b.ll] } : s) });
/* By train, but staying off some lines. */
E.around = (a, b, t, av) => { const r = T() && T().ready() ? T().ride(outOf(a), b.ll, t, av) : null; return r ? onRails(r, b) : null; };
/* Every sensible way between two places leaving at minute t: {walk, train, car, set}. */
E.ways = (a, b, trip, t) => {
  const from = outOf(a), to = b.ll, key = a.id + '>' + b.id + '|' + from + to + Math.floor(t / 30), hit = memo.get(key); if (hit) return hit;
  const w = {}, d = E.miles(from, to), pair = trip.legs[a.id + '>' + b.id], port = (trip.ports || []).find(p => E.miles(p.ll, p.to ? to : from) < 1.6);
  const near = d < 0.02;
  if (pair) w.set = { ...pair, set: true };
  else if (near) w.walk = { m: b.k === 'plane' || b.k === 'train' || a.id === b.id || b.ob ? 0 : 1, mode: 'walk', mi: 0, segs: [] };
  else if (port && d > 3) {                         // airports: a fixed stretch, then the normal way from its city end
    const gate = { id: '_gate', n: port.gate[0], ll: port.gate[1] }, city = port.to ? E.leg(a, { ...gate, k: 'x' }, trip, t) : E.leg(gate, { ...b, via: null }, trip, t + port.m);
    if (city.mode !== 'far') w.set = { m: port.m + city.m, mode: 'train', mi: city.mi, set: true, segs: port.to ? [...city.segs, ...port.segs] : [...port.segs, ...city.segs] };
    w.car = { m: Math.round(12 + d * 1.25 * 2.4), mode: 'car', mi: 0, segs: [{ c: 'Uber or Lyft', m: Math.round(12 + d * 1.25 * 2.4) }] };
  } else if (d > 40) w.far = { m: Math.round(60 + d * 1.6), mode: 'far', mi: 0, segs: [], far: true };
  else {
    const mi = E.known(from, to) || trip.walks && trip.walks[a.id + '>' + b.id] || d * 1.27, dry = E.boro(from) === E.boro(to);
    if (dry && mi < 6) w.walk = { m: Math.max(1, Math.round(mi * pace)), mode: 'walk', mi, segs: [{ w: [b.n, to], m: Math.max(1, Math.round(mi * pace)), mi }] };
    const r = d > .25 && T() && T().ready() ? T().ride(from, to, t) : null;
    if (r) w.train = onRails(r, b);
    const cm = Math.round(7 + d * 1.27 * 4.5); if (d > .3) w.car = { m: cm, mode: 'car', mi: 0, segs: [{ c: 'Uber or Lyft', m: cm }] };
  }
  memo.set(key, w); if (memo.size > 6000) memo.delete(memo.keys().next().value);
  return w;
};
/* The way to use: yours if you picked one, otherwise walk when it is short, ride when it is not. */
E.leg = (a, b, trip, t) => {
  const v = b.via && b.via.from === a.id ? b.via : null, w = E.ways(a, b, trip, t);
  if (v && v.how === 'own') { const x = pick(w, trip, a, b); return { ...x, m: v.m, own: true }; }
  if (v && v.av) { const x = E.around(a, b, t, v.av); if (x) return { ...x, chosen: true, av: v.av }; }
  if (v && w[v.how]) return { ...w[v.how], chosen: true };
  return pick(w, trip, a, b);
};
function pick(w) {
  if (w.set) return w.set; if (w.far) return w.far;
  const k = w.walk, r = w.train, c = w.car;
  if (k && (k.m <= 20 || !r && !c || k.m <= 25 && (!r || k.m <= r.m + 4))) return k;
  if (r && !(c && r.m > c.m + 14 && r.mi > .9)) return r;   // a train that is slow and mostly walking loses to a car
  return c || k || { m: 5, mode: 'walk', mi: 0, segs: [] };
}

E.hours = (s, dow) => s.hours ? s.hours[dow] : undefined; // undefined = not listed, null = closed that day
// Boats, shows and trains that go at set times: the first one you can make, with a few minutes in hand.
const slot = (s, t) => { const q = s.slots; if (!q) return t; t += q.by || 0; if (q.list) { const x = q.list.find(v => v >= t); return x == null ? t : x; } return Math.ceil((t - (q.off || 0)) / q.every) * q.every + (q.off || 0); };
E.slot = slot;
/* Sunrise and sunset in New York minutes for a date and place. */
const suns = new Map();
E.sun = (date, ll) => {
  const key = date + ll[0].toFixed(1), hit = suns.get(key); if (hit) return hit;
  const [y, m, d] = date.split('-').map(Number), n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 864e5), R = Math.PI / 180, B = 360 / 365 * (n - 81) * R, eq = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B), dec = -23.44 * Math.cos(360 / 365 * (n + 10) * R) * R;
  const ha = Math.acos((Math.cos(90.833 * R) - Math.sin(ll[0] * R) * Math.sin(dec)) / (Math.cos(ll[0] * R) * Math.cos(dec))) / R, noon = 720 - 4 * (ll[1] + 75) - eq, dst = m > 3 && m < 11 ? 60 : 0, r = { rise: Math.round(noon - ha * 4 + dst), set: Math.round(noon + ha * 4 + dst) };
  suns.set(key, r); return r;
};
const dark = (day, s, t) => { if (!s.light) return false; const u = E.sun(day.date, s.ll); return t + 5 > u.set || t < u.rise - 20; };

/* Run a day.
   day.go  when you head out; day.by  when you want to be back
   o.now   clock in minutes, when the day is live
   o.at    {id,t} the stop you are at and when you got there
   o.done  Set of finished stop ids
   o.from  {id,ll} where you are, when not at a stop
   o.eta   when you reach the next stop, if you are on the way
   o.to    which stop that was worked out for: put something else first and the way there is worked out afresh
   o.lead  minutes before you are free to start on the next one
   o.hold  extra minutes spent before moving on (used to measure slack); o.holdAt puts them at one stop instead */
E.run = (day, trip, o = {}) => {
  const done = o.done || new Set(), stops = day.stops.filter(s => !done.has(s.id)), rows = [], issues = [], live = o.now != null;
  const started = o.at || o.enroute || done.size > 0;
  let place = o.from || day.start, hold = o.holdAt ? 0 : o.hold || 0, t = (!live ? day.go : started ? o.now : Math.max(o.now, day.go)) + (o.lead || 0), first = true;
  if (!o.at) { t += hold; hold = 0; }
  const t0 = t;
  stops.forEach((s, i) => {
    const here = !!o.at && o.at.id === s.id, next = stops[i + 1], h = E.hours(s, day.dow); let leg = null, arr, dep = t, why = '';
    if (here) arr = o.at.t;
    else { leg = place ? E.leg(place, s, trip, t) : null; arr = t + (leg ? leg.m : 0); if (first && o.eta != null && (!o.to || o.to === s.id)) arr = Math.max(o.now, o.eta) + (o.holdAt ? 0 : o.hold || 0); }
    let start = arr;
    if (s.fix) { const need = s.t - (s.by || 0); if (!here && arr > need) issues.push({ id: s.id, type: 'miss', by: Math.ceil(arr - need), i }); start = Math.max(here ? arr : 0, s.t); if (start > arr) why = 'fix'; }
    else {
      if (h && start < h[0]) { start = h[0]; why = 'opens'; }
      if (s.t != null && start < s.t && (!here || s.tm === 'at')) { start = s.t; why = s.tm === 'at' ? 'booked' : 'set'; }
      if (!here && s.t != null && s.tm === 'at' && arr > s.t + 5) issues.push({ id: s.id, type: 'late', by: Math.ceil(arr - s.t), i });
      const q = slot(s, start); if (q > start) { start = q; why = why || 'slot'; }
    }
    let end = s.lv != null ? Math.max(start + s.min, s.lv) : start + s.dur;
    if (s.flex && next && next.fix) end = Math.max(Math.min(end, next.t - (next.by || 0) - E.leg(s, next, trip, start).m), start + s.min);
    if (here && live) end = Math.max(end, o.now);
    if (here) { end += hold; hold = 0; }
    if (o.holdAt === s.id) end += o.hold;
    let trimmed = 0;
    if (h === null && !here) issues.push({ id: s.id, type: 'dayoff', by: s.dur, i });
    else if (h && !s.fix && !here) {
      if (start + s.min > h[1]) issues.push({ id: s.id, type: 'closed', by: Math.ceil(start + s.min - h[1]), i });
      else if (end > h[1]) { trimmed = end - h[1]; end = h[1]; }
    }
    if (leg && leg.far && !s.fix) issues.push({ id: s.id, type: 'far', by: 60, i });
    const lead = s.fix ? s.by || 0 : s.slots ? s.slots.by || 0 : 0;
    rows.push({ id: s.id, s, leg, dep, leave: Math.max(dep, start - lead - (leg ? leg.m : 0)), arr, start, end, wait: Math.max(0, start - arr), why, here, trimmed, dark: !here && dark(day, s, start) });
    t = end; place = s; first = false;
  });
  let back = null;
  if (day.stay) {
    const last = rows.length ? rows[rows.length - 1].s : place, leg = last.id === day.stay.id ? { m: 0, mi: 0, segs: [], mode: 'walk' } : E.leg(last, { ...day.stay, via: day.backVia }, trip, t);
    back = { t: t + leg.m, dep: t, leg, n: day.stay.n, from: last };
    if (day.by != null && back.t > day.by) issues.push({ id: '_back', type: 'back', by: Math.ceil(back.t - day.by), i: rows.length });
  }
  const walk = rows.reduce((a, r) => a + (r.leg && r.leg.mi || 0) + (r.s.mi || 0), 0) + (back ? back.leg.mi || 0 : 0);
  const open = rows.reduce((a, r) => a + (r.why === 'fix' ? 0 : r.wait), 0) + (back && day.by != null ? Math.max(0, day.by - back.t) : 0);
  return { rows, issues, back, walk, open, t0 };
};
const badness = r => r.issues.reduce((a, x) => a + 30 + x.by, 0);
E.badness = badness;

// How long you can linger before something breaks.
E.slack = (day, trip, o = {}) => {
  const b = badness(E.run(day, trip, o)); if (b > 0) return 0;
  let ok = 0; for (let d = 5; d <= 720; d += 5) { if (badness(E.run(day, trip, { ...o, hold: d })) > 0) break; ok = d; }
  return ok;
};
// The first thing that breaks when you linger past the slack.
E.breaks = (day, trip, o, slack) => E.run(day, trip, { ...o, hold: slack + 5 }).issues[0] || null;

const travel = r => r.rows.reduce((a, x) => a + (x.leg ? x.leg.m : 0), 0) + (r.back ? r.back.leg.m : 0);
const starts = r => Object.fromEntries(r.rows.map(x => [x.id, x.start]));
const slipOf = (a, b) => { const s = starts(a); return b.rows.reduce((n, x) => n + (s[x.id] != null ? Math.max(0, x.start - s[x.id]) : 0), 0) + (a.back && b.back ? Math.max(0, b.back.t - a.back.t) * .2 : 0); };
E.taste = null; // the planner knows better: how well a food stop sits in a day, in minutes of detour it would be worth avoiding
const meals = (r, row) => { if (E.taste) return E.taste(r, row); let p = 0; for (const x of r.rows) if (x !== row && x.s.k === 'food' && Math.abs(x.start - row.start) < 100) p += 25; return p; };
E.sealed = (prev, next) => !!(prev && next && (prev.seal === next.id || prev.flex && next.fix || next.flex && next.k === 'plane' && prev.k === 'train' || (prev.k === 'plane' || prev.k === 'train' && prev.fix) && next.k === 'bed')); // no gap worth filling here

/* The best place for stops that belong together, no later than position hi: the fewest problems first, then the least travel and waiting. */
E.block = (day, trip, list, hi = day.stops.length, o = {}) => {
  let best = null; for (let i = 0; i <= hi; i++) { const prev = i ? day.stops[i - 1] : day.start; if (E.miles(outOf(prev), list[0].ll) > 25 || E.sealed(prev, day.stops[i])) continue;
    const d = { ...day, stops: [...day.stops.slice(0, i), ...clone(list), ...day.stops.slice(i)] }, r = E.run(d, trip, o), v = badness(r) * 1000 + travel(r) + r.rows.reduce((a, x) => a + (x.trimmed || 0) * 2 + (x.s.fix || x.s.flex ? 0 : x.wait * .3), 0); if (!best || v < best.v) best = { v, i, day: d, run: r }; }
  return best;
};
/* What a day looks like with a stop put in at position i. */
E.insertAt = (day, trip, stop, i, o = {}, base) => {
  base = base || E.run(day, trip, o); const ns = clone(stop), d = { ...day, stops: [...day.stops.slice(0, i), ns, ...day.stops.slice(i)] }, r = E.run(d, trip, o), row = r.rows.find(x => x.id === ns.id), was = starts(base);
  return { i, day: d, pushed: r.rows.filter(x => was[x.id] != null && x.start - was[x.id] > 10).length, run: r, bad: badness(r) - badness(base), extra: travel(r) - travel(base), slip: slipOf(base, r), start: row.start, row, issues: r.issues, after: i ? day.stops[i - 1] : day.start };
};
// Best place in a day for a new stop.
E.bestInsert = (day, trip, stop, o = {}) => {
  const done = o.done || new Set(), base = E.run(day, trip, o), ll = stop.ll; let best = null, lo = 0;
  day.stops.forEach((s, i) => { if (done.has(s.id) || (o.at && o.at.id === s.id)) lo = i + 1; });
  for (let i = lo; i <= day.stops.length; i++) {
    const prev = i ? day.stops[i - 1] : day.start, nxt = day.stops[i];
    if (prev && E.miles(outOf(prev), ll) > 25 || E.sealed(prev, nxt)) continue;
    const x = E.insertAt(day, trip, stop, i, o, base);
    x.score = Math.max(0, x.bad) * 1000 + x.extra + x.slip * .7 + x.row.wait * .3 + (stop.k === 'food' ? meals(x.run, x.row) : 0) + (x.row.dark ? 90 : 0);
    if (!best || x.score < best.score) best = x;
  }
  return best;
};

const up5 = n => Math.ceil(n / 5) * 5;
E.keepWord = ['Easy to drop', 'Would like', 'Must do', 'Locked'];
const cost = [0, 10, 40, 90];

/* When the day does not fit, list ways to fix it, gentlest first.
   others: other days of the trip that a stop could move to. */
E.solve = (day, trip, o = {}, others = []) => {
  const base = E.run(day, trip, o); if (!base.issues.length) return [];
  const done = o.done || new Set(), atId = o.at && o.at.id, b0 = badness(base), out = [], live = o.now != null;
  const order = base.rows.map(r => r.id), len = Object.fromEntries(base.rows.map(r => [r.id, r.end - r.start])), lastI = Math.max(...base.issues.map(x => x.i)), firstI = Math.min(...base.issues.map(x => x.i));
  let from = -1; base.rows.forEach((r, i) => { if (r.s.fix && i < firstI) from = i; }); // trimming before a flight you still catch gains nothing
  const can = day.stops.filter(s => s.id !== o.pin && !done.has(s.id) && !s.fix && s.keep < 3 && s.id !== atId && order.indexOf(s.id) <= lastI && order.indexOf(s.id) > from);
  const test = d => { const r = E.run(d, trip, o); return { bad: badness(r), r }; };
  const add = (c, label, detail, d, extra = {}) => { const x = test(d); if (x.bad < b0) out.push({ cost: c + x.bad, label, detail, day: d, clean: x.bad === 0, kind: label.split(' ')[0], ...extra }); };
  const without = ids => ({ ...day, stops: day.stops.filter(s => !ids.includes(s.id)) });
  const cutBy = (s, c) => s.lv != null ? { ...s, lv: s.lv - c } : { ...s, dur: Math.max(s.min, len[s.id] != null ? Math.min(s.dur, len[s.id]) - c : s.dur - c) };
  const withCut = map => ({ ...day, stops: day.stops.map(s => map[s.id] ? cutBy(s, map[s.id]) : s) });
  const room = s => (len[s.id] != null ? len[s.id] : s.dur) - s.min;

  // head out earlier, while that is still possible
  const free = day.go - (live ? Math.max(o.now, 0) : 0); if (!o.noEarly && from < 0 && !atId && !done.size && !o.enroute) for (const e of [10, 15, 20, 30, 40, 45, 60, 75, 90, 105, 120]) {
    if (e > free || day.go - e < 420) break; const d = { ...day, go: day.go - e };
    if (test(d).bad === 0) { add(9 + e * .22, 'Head out at ' + E.clock(d.go), 'That is ' + E.span(e) + ' earlier.', d); break; }
  }
  // stay out later, when the only problem is the time you wanted to be back
  if (base.issues.every(x => x.type === 'back')) { const by = Math.ceil(base.back.t / 15) * 15; if (by <= 1500) add(12 + (by - day.by) * .15, 'Stay out until ' + E.clock(by), 'Everything stays on the plan.', { ...day, by }); }
  // take a car for one leg
  base.rows.forEach((r, i) => {
    if (i <= from || i > lastI || !r.leg || r.s.id === atId || !i && o.enroute) return; const prev = i ? base.rows[i - 1].s : o.from || day.start, c = E.ways(prev, r.s, trip, r.dep).car, save = c ? r.leg.m - c.m : 0;
    if (save >= 8) add(13 + r.leg.m * .05, 'Take a car to ' + r.s.n, 'About ' + E.span(c.m) + ' instead of ' + E.span(r.leg.m) + '.', { ...day, stops: day.stops.map(s => s.id === r.id ? { ...s, via: { from: prev.id, how: 'car' } } : s) });
  });
  // shorten one stop, by just enough
  for (const s of can.concat(day.stops.filter(x => x.id === atId && !x.fix && !x.flex))) {
    const rm = room(s); if (rm < 5) continue;
    for (let c = 5; c <= rm + 4; c += 5) { const cut = Math.min(c, rm), d = withCut({ [s.id]: cut }); if (test(d).bad === 0) { add(8 + cut * .2 + s.keep * 2, 'Shorten ' + s.n + ' by ' + E.span(cut), 'Leaves you ' + E.span(rm + s.min - cut) + ' there.', d); break; } }
  }
  // shave several stops, taking from the least important first
  const shave = d => {
    const list = d.stops.filter(s => (can.some(c => c.id === s.id) || (s.id === atId && !s.flex)) && !s.fix), cut = Object.fromEntries(list.map(s => [s.id, 0]));
    const mk = () => ({ ...d, stops: d.stops.map(s => cut[s.id] ? cutBy(s, cut[s.id]) : s) });
    for (let n = 0; n < 200; n++) {
      if (test(mk()).bad === 0) { const ch = list.filter(s => cut[s.id]); const c = ch.map(s => cut[s.id]), most = ch.find(s => cut[s.id] === Math.max(...c)); return { day: mk(), ch, many: ch.length > 3, text: ch.length > 3 ? Math.min(...c) + ' to ' + Math.max(...c) + ' min each, the most from ' + most.n : ch.map(s => s.n + ' by ' + cut[s.id] + ' min').join(', ') }; }
      const p = list.filter(s => room(s) - cut[s.id] >= 5).sort((a, b) => ((room(b) - cut[b.id]) / (1 + b.keep)) - ((room(a) - cut[a.id]) / (1 + a.keep)))[0];
      if (!p) return null; cut[p.id] += 5;
    }
    return null;
  };
  const sh = shave(day); if (sh && sh.ch.length > 1) add(16 + sh.ch.length * 2, 'Trim ' + sh.ch.length + ' stops a little', 'Cut ' + sh.text + '.', sh.day);
  // a stop that would be closed: go earlier
  for (const x of base.issues.filter(x => x.type === 'closed')) {
    const s = day.stops.find(z => z.id === x.id), k = day.stops.indexOf(s), two = s.seal && day.stops[k + 1] && day.stops[k + 1].id === s.seal ? [s, day.stops[k + 1]] : null;
    if (two) { const b = !done.size && !atId && E.block(without(two.map(z => z.id)), trip, two, k, o); if (b && b.i < k) add(6, (s.ob ? 'Check out at ' : 'Go at ') + E.clock(b.run.rows.find(z => z.id === s.id).start) + ' instead', s.ob ? 'Drop the bags first. The rest of the day follows from there.' : '', b.day); continue; }
    const b = E.bestInsert(without([s.id]), trip, { ...s, t: s.tm === 'at' ? s.t : null }, o);
    if (b && b.issues.length === 0) add(12, 'Go to ' + s.n + ' at ' + E.clock(b.start) + ' instead', b.after ? 'Right after ' + b.after.n + '.' : '', b.day);
  }
  // drop or move one
  for (const s of can) {
    const d = without([s.id]), x = test(d); if (x.bad >= b0) continue;
    if (x.bad === 0) for (const od of others) {
      if (E.city(s.ll) !== od.day.city) continue;
      const b = E.bestInsert(od.day, trip, { ...s, t: null }, od.o || {});
      if (b && b.issues.length === 0 && b.slip <= 40 && !b.row.dark) { add(15 + s.keep * 1.5 + b.extra * .15 + (s.k === 'food' ? meals(b.run, b.row) : 0) + (b.row.trimmed ? 8 : 0), 'Move ' + s.n + ' to ' + od.day.name, 'Fits there at ' + E.clock(b.start) + '.', d, { other: b.day }); break; }
    }
    if (x.bad > 0) { const z = shave(d); if (z) { add(24 + cost[s.keep], 'Skip ' + s.n, 'Then cut ' + z.text + '.', z.day, { skip: [s.id] }); continue; } }
    add(18 + cost[s.keep], 'Skip ' + s.n, 'Gives back ' + E.span(Math.max(5, gain(base, x.r))) + '.', d, { skip: [s.id] });
  }
  // drop two, only if nothing smaller works
  if (!out.some(x => x.clean)) for (let i = 0; i < can.length; i++) for (let j = i + 1; j < can.length; j++) {
    const a = can[i], b = can[j], d = without([a.id, b.id]);
    if (test(d).bad === 0) add(40 + cost[a.keep] + cost[b.keep], 'Skip ' + a.n + ' and ' + b.n, 'It takes both to catch up.', d, { skip: [a.id, b.id] });
  }
  // still over: drop the least important ones until it fits
  if (!out.some(x => x.clean)) {
    const leg = id => (base.rows.find(r => r.id === id).leg || { m: 0 }).m, list = can.slice().sort((a, b) => a.keep - b.keep || leg(b.id) - leg(a.id)), ids = [];
    for (const s of list) { ids.push(s.id); if (test(without(ids)).bad === 0) break; }
    if (test(without(ids)).bad === 0) {
      for (const id of ids.slice()) { const less = ids.filter(x => x !== id); if (test(without(less)).bad === 0) ids.splice(ids.indexOf(id), 1); }
      const n = ids.map(id => day.stops.find(s => s.id === id).n); if (n.length) add(60, 'Skip ' + n.slice(0, -1).join(', ') + (n.length > 1 ? ' and ' : '') + n[n.length - 1], 'That is what it takes from here.', without(ids), { skip: ids });
    }
  }
  out.sort((a, b) => (b.clean - a.clean) || a.cost - b.cost);
  // up to four, of different kinds, so there is a real choice
  const clean = out.filter(x => x.clean), top = (clean.length ? clean : out), res = [], n = {}, cap = { Move: 1, Shorten: 2, Skip: 2 };
  for (const f of top) { if (res.length >= 4) break; n[f.kind] = (n[f.kind] || 0) + 1; if (n[f.kind] <= (cap[f.kind] || 1)) res.push(f); }
  return res.length ? res : top.slice(0, 1);
};
const gain = (a, b) => { const x = a.back ? a.back.t : 0, y = b.back ? b.back.t : 0; return x - y; };

E.words = s => s.n; // how a place is called inside a sentence; the app gives a better one
E.issueText = (x, day) => {
  const s = day.stops.find(z => z.id === x.id) || {}, as = E.words(s);
  if (x.type === 'miss') return 'You would get to ' + as + ' ' + E.span(x.by) + ' too late.';
  if (x.type === 'late') return 'You would be ' + E.span(x.by) + ' late for ' + as + '.';
  if (x.type === 'closed' && s.ob) return 'Check-out is by ' + E.clock(E.hours(s, day.dow)[1]) + '. You are ' + E.span(x.by) + ' over.';
  if (x.type === 'closed') return s.n + ' would be closing. You are ' + E.span(x.by) + ' over.';
  if (x.type === 'dayoff') return s.n + ' is closed on ' + day.name + '.';
  if (x.type === 'back') return 'You would be back ' + E.span(x.by) + ' past ' + E.clock(day.by) + '.';
  if (x.type === 'far') return s.n + ' is not in this city.';
  return '';
};
// Plain sentence for what you lose by lingering past a given time.
E.breakText = (x, day, when) => {
  const s = day.stops.find(z => z.id === x.id) || {}, as = E.words(s), w = 'Stay past ' + E.clock(when) + ' and ';
  if (x.type === 'miss') return w + 'you risk missing ' + as + '.';
  if (x.type === 'late') return w + 'you are late for ' + as + '.';
  if (x.type === 'back') return w + 'you get back after ' + E.clock(day.by) + '.';
  if (s.ob) return w + 'you miss check-out.';
  return w + 'you run into closing time at ' + as + '.';
};
/* Starting times that changed between two runs, as {id: old start}. */
E.moved = (a, b) => { const s = starts(a), o = {}; for (const x of b.rows) if (s[x.id] != null && Math.abs(s[x.id] - x.start) >= 5) o[x.id] = s[x.id]; if (a.back && b.back && Math.abs(a.back.t - b.back.t) >= 5) o._back = a.back.t; return o; };
g.Engine = E;
if (typeof module !== 'undefined') module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);

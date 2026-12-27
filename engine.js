// Scheduling engine: works out arrival times, what no longer fits, and the cheapest way to fix it.
(function (g) {
'use strict';
const E = {};
const pad = n => String(n).padStart(2, '0');
E.clock = m => { m = Math.round(m); const d = ((m % 1440) + 1440) % 1440, h = Math.floor(d / 60); return (h % 12 || 12) + ':' + pad(d % 60) + (h < 12 ? ' AM' : ' PM'); };
E.span = m => { m = Math.max(0, Math.round(m)); if (m < 60) return m + ' min'; const h = Math.floor(m / 60), r = m % 60; return h + ' h' + (r ? ' ' + r + ' min' : ''); };
E.miles = (a, b) => { const t = Math.PI / 180, x = (b[1] - a[1]) * t * Math.cos((a[0] + b[0]) / 2 * t), y = (b[0] - a[0]) * t; return 3958.8 * Math.hypot(x, y); };
const clone = o => JSON.parse(JSON.stringify(o));
E.clone = clone;

// Which side of the water a point is on, so nobody is told to walk across a river. The outlines come with the plan.
let geo = { river: [], cities: {} };
E.setGeo = g => { geo = g; };
E.boro = ll => {
  const [la, lo] = ll, z = geo.zone, rv = geo.river;
  if (!z || la < z[0] || la > z[1] || lo < z[2] || lo > z[3]) return 'x';
  for (const [k, a, b, c, d] of geo.boxes) if (la >= a && la <= b && lo >= c && lo <= d) return k;
  let i = 0; while (i < rv.length - 2 && rv[i + 1][0] < la) i++;
  const [a, b] = [rv[i], rv[i + 1]], edge = a[1] + (b[1] - a[1]) * (la - a[0]) / (b[0] - a[0]);
  return lo < edge ? 'M' : 'E';
};
E.city = ll => { for (const k in geo.cities) if (E.miles(ll, geo.cities[k]) < 25) return k; return 'other'; };

// Travel between two stops. Known legs come from the trip file; anything else is estimated.
E.leg = (a, b, trip) => {
  const from = a.out || a.ll;
  if (b.via && b.via.from === a.id) return { m: b.via.m, mode: 'own', segs: [], mi: 0, own: true };
  const k = trip.legs[a.id + '>' + b.id];
  if (k) return k;
  const d = E.miles(from, b.ll);
  if (d < 0.03) return { m: 1, mode: 'walk', mi: 0, segs: [{ w: [b.n, b.ll] }], est: true };
  const split = E.boro(from) !== E.boro(b.ll), path = d * 1.27;
  if (d > 40) return { m: Math.round(60 + d * 1.6), mode: 'far', mi: 0, segs: [{ x: 1 }], est: true, far: true };
  if (!split && path <= 1.15) return { m: Math.round(path * 20 + 1), mode: 'walk', mi: path, segs: [{ w: [b.n, b.ll] }], est: true };
  if (geo.subway === E.city(b.ll)) return { m: Math.round((14 + path * 4.3) / 1), mode: 'train', mi: .5, segs: [{ x: 1 }], est: true };
  return { m: Math.round(8 + path * 4.5), mode: 'car', mi: 0, segs: [{ x: 1, car: 1 }], est: true };
};

E.hours = (s, dow) => s.hours ? s.hours[dow] : undefined; // undefined = not listed, null = closed that day

/* Run a day.
   o.now   clock in minutes, when the day is live
   o.at    {id,t} the stop you are at and when you got there
   o.done  Set of finished stop ids
   o.from  {id,ll} where you are, when not at a stop
   o.hold  extra minutes spent before moving on (used to measure slack) */
E.run = (day, trip, o = {}) => {
  const done = o.done || new Set(), stops = day.stops.filter(s => !done.has(s.id));
  const rows = [], issues = [];
  let place = o.from || (done.size || o.at || o.now != null ? null : day.start), t = o.now != null ? o.now : null, hold = o.hold || 0, first = true;
  if (o.holdAt) hold = 0;
  if (!o.at && t != null) { t += hold; hold = 0; }
  stops.forEach((s, i) => {
    const here = o.at && o.at.id === s.id, next = stops[i + 1];
    let leg = null, arr;
    if (here) arr = o.at.t;
    else if (first && t == null) { leg = place ? E.leg(place, s, trip) : null; arr = s.t != null ? s.t : (leg ? 540 + leg.m : 540); }
    else if (first && o.eta != null) { leg = E.leg(place, s, trip); arr = Math.max(o.now, o.eta) + (o.holdAt ? 0 : o.hold || 0); }
    else { leg = place ? E.leg(place, s, trip) : null; arr = t + (leg ? leg.m : 0); }
    const h = E.hours(s, day.dow);
    let start;
    if (here) start = arr;
    else if (s.fix) {
      const need = s.t - (s.by || 0);
      if (arr > need) issues.push({ id: s.id, type: 'miss', by: Math.ceil(arr - need), i });
      start = s.t;
    } else start = Math.max(arr, s.t != null ? s.t : 0, h ? h[0] : 0);
    if (here && s.fix) start = Math.max(arr, s.t);
    let end = start + s.dur;
    if (s.flex && next && next.fix) end = Math.max(Math.min(end, next.t - (next.by || 0) - E.leg(s, next, trip).m), start + s.min);
    if (here && o.now != null) end = Math.max(end, o.now);
    if (here || (first && hold && o.now == null)) { end += hold; hold = 0; }
    if (o.holdAt === s.id) end += o.hold;
    let trimmed = 0;
    if (h === null && !here) issues.push({ id: s.id, type: 'dayoff', by: s.dur, i });
    else if (h && !s.fix && !here) {
      if (start + s.min > h[1]) issues.push({ id: s.id, type: 'closed', by: Math.ceil(start + s.min - h[1]), i });
      else if (end > h[1]) { trimmed = end - h[1]; end = h[1]; }
    }
    if (leg && leg.far && !s.fix) issues.push({ id: s.id, type: 'far', by: 60, i });
    rows.push({ id: s.id, s, leg, arr, start, end, wait: Math.max(0, start - arr), late: s.t != null && !here ? Math.max(0, start - s.t) : 0, here, trimmed });
    t = end; place = s; first = false;
  });
  let back = null;
  if (day.stay && rows.length) {
    const last = rows[rows.length - 1].s;
    const leg = last.id === day.stay.id ? { m: 0, mi: 0, segs: [] } : E.leg(last, day.stay, trip);
    back = { t: t + leg.m, leg, n: day.stay.n };
    if (day.backBy && back.t > day.backBy) issues.push({ id: '_back', type: 'back', by: Math.ceil(back.t - day.backBy), i: rows.length });
  }
  const walk = rows.reduce((a, r) => a + (r.leg && r.leg.mi || 0) + (r.s.mi || 0), 0) + (back ? back.leg.mi || 0 : 0);
  const open = rows.reduce((a, r) => a + r.wait, 0);
  return { rows, issues, back, walk, open };
};
const badness = r => r.issues.reduce((a, x) => a + 30 + x.by, 0);

// How long you can linger before something breaks.
E.slack = (day, trip, o = {}) => {
  const base = E.run(day, trip, o), b = badness(base);
  if (b > 0) return 0;
  let ok = 0;
  for (let d = 5; d <= 720; d += 5) { if (badness(E.run(day, trip, { ...o, hold: d })) > 0) break; ok = d; }
  return ok;
};
// The first thing that breaks when you linger past the slack.
E.breaks = (day, trip, o, slack) => { const r = E.run(day, trip, { ...o, hold: slack + 5 }); return r.issues[0] || null; };

// Best place in a day for a new stop.
E.bestInsert = (day, trip, stop, o = {}) => {
  const done = o.done || new Set();
  const base = E.run(day, trip, o), bb = badness(base), bt = travel(base), bl = late(base);
  let best = null, lo = 0;
  day.stops.forEach((s, i) => { if (done.has(s.id) || (o.at && o.at.id === s.id)) lo = i + 1; });
  const ns = { ...clone(stop), t: null };
  for (let i = lo; i <= day.stops.length; i++) {
    const prev = i ? day.stops[i - 1] : day.start, nxt = day.stops[i];
    if (prev && E.miles(prev.out || prev.ll, ns.ll) > 25) continue;
    if (prev && prev.flex && nxt && nxt.fix) continue;
    if (prev && (prev.k === 'plane' || prev.k === 'train') && nxt && nxt.k === 'bed') continue; // bags first
    const d = { ...day, stops: [...day.stops.slice(0, i), ns, ...day.stops.slice(i)] };
    const r = E.run(d, trip, o), row = r.rows.find(x => x.id === ns.id);
    const bad = badness(r) - bb, extra = travel(r) - bt, slip = late(r) - bl;
    const score = Math.max(0, bad) * 1000 + extra * 1 + slip * .7 + row.wait * .3 + (ns.k === 'food' ? mealPenalty(r, row) : 0);
    if (!best || score < best.score) best = { i, day: d, score, bad, extra, slip, start: row.start, issues: r.issues, after: prev, run: r };
  }
  return best;
};
const travel = r => r.rows.reduce((a, x) => a + (x.leg ? x.leg.m : 0), 0) + (r.back ? r.back.leg.m : 0);
const late = r => r.rows.reduce((a, x) => a + x.late, 0);
const mealPenalty = (r, row) => { let p = 0; for (const x of r.rows) if (x !== row && x.s.k === 'food' && Math.abs(x.start - row.start) < 100) p += 25; return p; };

const up5 = n => Math.ceil(n / 5) * 5;
E.keepWord = ['Easy to drop', 'Would like', 'Must do', 'Locked'];

/* When the day does not fit, list ways to fix it, gentlest first.
   others: other days of the trip that a stop could move to. */
E.solve = (day, trip, o = {}, others = []) => {
  const base = E.run(day, trip, o);
  if (!base.issues.length) return [];
  const done = o.done || new Set(), atId = o.at && o.at.id, b0 = badness(base), out = [];
  const order = base.rows.map(r => r.id), lastI = Math.max(...base.issues.map(x => x.i)), firstI = Math.min(...base.issues.map(x => x.i));
  let from = -1; base.rows.forEach((r, i) => { if (r.s.fix && i < firstI) from = i; }); // trimming before a flight you still catch gains nothing
  const can = day.stops.filter(s => !done.has(s.id) && !s.fix && s.keep < 3 && s.id !== atId && order.indexOf(s.id) <= lastI && order.indexOf(s.id) > from);
  const need = up5(Math.max(...base.issues.map(x => x.by)));
  const test = d => { const r = E.run(d, trip, o); return { bad: badness(r), r }; };
  const add = (cost, label, detail, d, extra = {}) => { const x = test(d); if (x.bad < b0) out.push({ cost: cost + x.bad, label, detail, day: d, clean: x.bad === 0, ...extra }); };
  const without = ids => ({ ...day, stops: day.stops.filter(s => !ids.includes(s.id)) });
  const withDur = map => ({ ...day, stops: day.stops.map(s => map[s.id] != null ? { ...s, dur: map[s.id] } : s) });

  // shorten one stop, by just enough
  for (const s of can.concat(day.stops.filter(x => x.id === atId && !x.fix && !x.flex))) {
    const room = s.dur - s.min; if (room < 5) continue;
    for (let c = 5; c <= room + 4; c += 5) {
      const cut = Math.min(c, room), d = withDur({ [s.id]: s.dur - cut });
      if (test(d).bad === 0) { add(8 + cut * .25 + s.keep * 3, 'Shorten ' + s.n + ' by ' + E.span(cut), 'Leaves you ' + E.span(s.dur - cut) + ' there.', d); break; }
    }
  }
  // shave several stops, taking from the least important first
  const shave = d => {
    const list = d.stops.filter(s => (can.some(c => c.id === s.id) || (s.id === atId && !s.flex)) && !s.fix), cur = Object.fromEntries(list.map(s => [s.id, s.dur]));
    const mk = () => ({ ...d, stops: d.stops.map(s => cur[s.id] != null ? { ...s, dur: cur[s.id] } : s) });
    for (let n = 0; n < 200; n++) {
      if (test(mk()).bad === 0) { const ch = list.filter(s => cur[s.id] < s.dur); return { day: mk(), ch, text: ch.map(s => s.n + ' −' + (s.dur - cur[s.id]) + ' min').join(', ') }; }
      const pick = list.filter(s => cur[s.id] - s.min >= 5).sort((a, b) => ((cur[b.id] - b.min) / (1 + b.keep)) - ((cur[a.id] - a.min) / (1 + a.keep)))[0];
      if (!pick) return null; cur[pick.id] -= 5;
    }
    return null;
  };
  const sh = shave(day); if (sh && sh.ch.length > 1) add(16 + sh.ch.length * 2, 'Trim ' + sh.ch.length + ' stops a little', sh.text, sh.day);
  // a stop that would be closed: go earlier
  for (const x of base.issues.filter(x => x.type === 'closed')) {
    const s = day.stops.find(z => z.id === x.id), rest = without([s.id]);
    const b = E.bestInsert(rest, trip, s, o);
    if (b && b.issues.length === 0) add(12, 'Go to ' + s.n + ' at ' + E.clock(b.start) + ' instead', b.after ? 'Right after ' + b.after.n + '.' : '', b.day);
  }
  // drop or move one
  for (const s of can) {
    const d = without([s.id]), x = test(d);
    if (x.bad >= b0) continue;
    if (x.bad === 0) {
      for (const od of others) {
        if (E.city(s.ll) !== od.day.city && !(s.city === od.day.city)) continue;
        const b = E.bestInsert(od.day, trip, s, od.o || {});
        if (b && b.issues.length === 0 && b.slip <= 20) { const early = E.run(od.day, trip, od.o || {}).rows[0].start - b.run.rows[0].start > 20; add(14 + s.keep * 1.5 + (early ? 12 : 0), 'Move ' + s.n + ' to ' + od.day.name, 'Fits there at ' + E.clock(b.start) + '.', d, { other: b.day }); break; }
      }
    }
    if (x.bad > 0) { const t = shave(d); if (t) { add(24 + [0, 10, 40][s.keep], 'Skip ' + s.n, 'Then trim ' + t.text + '.', t.day, { skip: [s.id] }); continue; } }
    add(18 + [0, 10, 40][s.keep], 'Skip ' + s.n, 'Gives back ' + E.span(Math.max(5, gain(base, x.r))) + '.', d, { skip: [s.id] });
  }
  // drop two, only if nothing smaller works
  if (!out.some(x => x.clean)) for (let i = 0; i < can.length; i++) for (let j = i + 1; j < can.length; j++) {
    const a = can[i], b = can[j], d = without([a.id, b.id]);
    if (test(d).bad === 0) add(40 + [0, 10, 40][a.keep] + [0, 10, 40][b.keep], 'Skip ' + a.n + ' and ' + b.n, 'It takes both to catch up.', d, { skip: [a.id, b.id] });
  }
  // still over: drop the least important ones until it fits
  if (!out.some(x => x.clean)) {
    const list = can.slice().sort((a, b) => a.keep - b.keep || (base.rows.find(r => r.id === b.id).leg || { m: 0 }).m - (base.rows.find(r => r.id === a.id).leg || { m: 0 }).m), ids = [];
    for (const s of list) { ids.push(s.id); if (test(without(ids)).bad === 0) break; }
    if (test(without(ids)).bad === 0) {
      for (const id of ids.slice()) { const less = ids.filter(x => x !== id); if (test(without(less)).bad === 0) ids.splice(ids.indexOf(id), 1); }
      const n = ids.map(id => day.stops.find(s => s.id === id).n); add(60, 'Skip ' + n.slice(0, -1).join(', ') + (n.length > 1 ? ' and ' : '') + n[n.length - 1], 'That is what it takes from here.', without(ids), { skip: ids });
    }
  }
  out.sort((a, b) => (b.clean - a.clean) || a.cost - b.cost);
  const clean = out.filter(x => x.clean);
  return (clean.length ? clean : out).slice(0, 4);
};
const gain = (a, b) => { const x = a.back ? a.back.t : 0, y = b.back ? b.back.t : 0; return x - y; };

E.issueText = (x, day) => {
  const s = day.stops.find(z => z.id === x.id) || {};
  if (x.type === 'miss') return 'You would get to ' + s.n + ' ' + E.span(x.by) + ' too late.';
  if (x.type === 'closed') return s.n + ' would be closing. You are ' + E.span(x.by) + ' over.';
  if (x.type === 'dayoff') return s.n + ' is closed on ' + day.name + '.';
  if (x.type === 'back') return 'You would be back ' + E.span(x.by) + ' past your ' + E.clock(day.backBy) + ' limit.';
  if (x.type === 'far') return s.n + ' is not in this city.';
  return '';
};
// Plain sentence for what you lose by lingering past a given time.
E.breakText = (x, day, when) => {
  const s = day.stops.find(z => z.id === x.id) || {}, w = E.clock(when);
  if (x.type === 'miss') return 'Stay past ' + w + ' and you risk missing ' + s.n + '.';
  if (x.type === 'back') return 'Stay past ' + w + ' and you get back after ' + E.clock(day.backBy) + '.';
  return 'Stay past ' + w + ' and ' + s.n + ' closes on you.';
};
g.Engine = E;
if (typeof module !== 'undefined') module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);

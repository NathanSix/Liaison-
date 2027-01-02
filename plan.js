// Day planner: takes a list of places and works out which day, what order and roughly when.
// It tries thousands of arrangements against the real travel times and keeps the best one.
(function (g) {
'use strict';
const P = {}, E = () => g.Engine, outOf = s => s.out || s.ll;
const LUNCH = [690, 870], DINNER = [1050, 1230], NEVER = 4000, SKIP = [700, 1500, 3500, 3900];
// What kind of food stop it is. Places you add yourself carry no label, so the name has a say.
const BAR = /\b(pub|taproom|brew(ery|pub)|beer (hall|garden)|(olde? )?ale ?house|cocktails?|speakeasy|saloon)\b|\b(dive|wine|cocktail|beer|sports|rooftop|hotel|piano|irish) bar\b/i, SWEET = /\b(baker(y|ies)|pastr(y|ies)|pasticceria|patisserie|coffee|espresso|do(ugh)?nuts?|ice cream|gelato|cookies?|cupcakes?|chocolates?|desserts?|cannoli|candy|tea)\b/i;
/* When a place is at its best: {ids, re, when, why}. Worth a detour in the order of things, never worth leaving something out. */
P.best = []; const bestIx = new Map();
P.bestOf = s => { const k = s.id + '|' + (s.n || ''); if (!bestIx.has(k)) bestIx.set(k, P.best.find(b => (b.ids || []).includes(s.id) || b.re && new RegExp(b.re, 'i').test(s.n || '')) || null); return bestIx.get(k); };
P.setBest = l => { P.best = l || []; bestIx.clear(); };
/* 0 when the moment is right, up to about 45 when it is as wrong as it gets. */
P.offBest = (s, st, end, set) => { const b = P.bestOf(s); if (!b) return 0; const mid = (st + end) / 2;
  if (b.when === 'dark') return Math.min(80, Math.max(0, set + 10 - st) * .4); if (b.when === 'evening') return Math.min(32, Math.max(0, set + 20 - st) * .1);
  if (b.when === 'sunset') return Math.min(34, Math.max(0, Math.abs(mid - (set - 20)) - 25) * .16); if (b.when === 'day') return Math.min(45, Math.max(0, end - set) * .5);
  if (b.when === 'quiet') return [[710, 825], [1095, 1215]].some(([a, z]) => st >= a && st < z) ? 16 : 0; return 0; };
P.kinds = new Map();
P.bars = new Set(); // places of the plan that are bars without saying so
const barOf = s => !!(s.bar || P.bars.has(s.id) || BAR.test(s.n || '') && !SWEET.test(s.n || '')), long = s => s.d0 || s.dur || 0;
const mealOf = s => s.k !== 'food' ? 0 : barOf(s) ? 3 : long(s) >= 35 && !treatOf(s) ? 1 : 2;     // 1 a proper meal, 2 a bite, 3 a bar
const TREATS = ['coffee', 'cafe', 'donut', 'bake', 'ice', 'candy'], known = s => TREATS.includes(P.kinds.get(s.id));
const sweetOf = s => s.k === 'food' && !barOf(s) && (s.sw || s.pm || known(s) || long(s) < 35 && (s.am || SWEET.test(s.n || ''))) ? 1 : 0;   // coffee, pastry, ice cream
/* What it is you eat there, so one day does not get three pizzas. The app fills this from the guide; a place you typed goes by its name. */
P.dishes = new Map();
const DISH = [['pizza', /\b(pizzas?|pizzerias?|slices?)\b/i], ['sandwich', /\b(cheese ?steaks?|steaks|hoagies?|sandwich(es)?|subs|deli|delicatessen|heros?)\b/i], ['bagel', /\bbagels?\b/i], ['dumplings', /\b(dumplings?|momos?|noodles?|ramen|pho|udon)\b/i], ['burger', /\bburgers?\b/i], ['hotdog', /\bhot ?dogs?\b/i], ['taco', /\b(tacos?|taqueria)\b/i]];
const dishOf = s => s.k !== 'food' ? [] : P.dishes.get(s.id) || DISH.filter(x => x[1].test(s.n || '')).map(x => x[0]);
const treatOf = s => sweetOf(s) && (s.sw || s.pm || known(s) || SWEET.test(s.n || '')) ? 1 : 0; // a bagel is quick, but it is not dessert
/* Which moment of the day a food stop belongs to. The app fills P.kinds from the guide (coffee, cafe, donut, bake, ice, candy, diner); a place you typed goes by its name. */
const KIND = [['ice', /\b(ice cream|gelato|custard|water ice|sorbet)\b/i], ['coffee', /\b(coffee|espresso|caff?[eèé]|roasters?|tea)(?![a-z])/i], ['candy', /\b(candy|chocolates?)\b/i], ['donut', /\bdo(ugh)?nuts?\b/i]];
P.kindOf = s => { if (s.k !== 'food') return ''; if (barOf(s)) return 'bar'; const g = P.kinds.get(s.id); if (treatOf(s)) return g && g !== 'diner' ? g : (KIND.find(x => x[1].test(s.n || '')) || [s.pm ? 'ice' : 'bake'])[0]; return s.am ? 'morning' : g === 'diner' ? g : mealOf(s) === 1 ? 'meal' : 'bite'; };
/* [from, to, what it costs]: coffee is for the morning and the afternoon slump, pastry for mid-morning, teatime or after dinner, ice cream never before noon, a slice or a hot dog for lunch, dinner or late at night. */
const AT = {
  coffee: [[420, 690, 0], [810, 1005, 0]], cafe: [[480, 690, 0], [825, 1020, 0], [1170, 1380, 4]], donut: [[420, 690, 0], [825, 1020, 2]], bake: [[450, 585, 16], [585, 680, 4], [825, 1020, 0], [1170, 1320, 6]], ice: [[825, 1065, 0], [1140, 1350, 0]], candy: [[810, 1080, 0], [1140, 1440, 0]],
  morning: [[420, 645, 0], [690, 825, 16]], diner: [[435, 615, 8], [690, 840, 0], [1050, 1200, 4]], meal: [[690, 840, 0], [1050, 1215, 0]], bite: [[690, 855, 0], [1050, 1215, 0], [870, 1000, 14], [1275, 1410, 24]] };
/* 0 when a food stop comes at a good moment, more the further it is from one. */
P.offMeal = (s, st) => { const w = AT[P.kindOf(s)]; return w ? w.reduce((m, [a, z, x]) => Math.min(m, x + Math.max(0, a - st, st - z) * (treatOf(s) ? .9 : .7)), 200) : 0; };
P.group = s => s.k === 'food' ? barOf(s) ? 'bar' : treatOf(s) ? 'sweet' : 'meal' : s.k === 'shop' ? 'shop' : 'see';
const LONG = 11, HEAVY = 5;   // hours on the go before a day starts to feel long, and how much that counts
const LOOSE = 90, OPEN = 3.6, IDLE = 70;   // minutes a day may stay open for whatever comes up; more than that starts to count, and one big hole counts more than two small ones. A day with hours to spare and nothing in it counts extra
/* Minutes to leave between two stops with food, from the end of one to the start of the next. */
const gapOf = (a, b, ta, tb) => a === 3 || b === 3 ? a === b ? 30 : 45 : ta && tb ? 150 : tb ? 40 : ta ? 75 : a === 1 && b === 1 ? 210 : a === 1 || b === 1 ? 150 : 120; // a walk and then something sweet is how it should be; something sweet right before a meal is not
P.gap = (a, b) => gapOf(mealOf(a), mealOf(b), treatOf(a), treatOf(b));
/* Two counters under one roof, or two rivals across a corner: one stop, not two. */
const oneStop = (m, da, db, ta, tb) => m <= 1 && (da <= 20 || db <= 20) && !(ta && tb), APART = 200; // with this many minutes in between, two food stops are not in a row even with nothing planned there
/* Which food stops of a day are too close: rows is a schedule from Engine.run. */
P.close = rows => { const f = rows.map((x, q) => ({ x, q })).filter(z => mealOf(z.x.s)), out = [], one = (p, z) => z.q === p.q + 1 && z.x.leg && oneStop(z.x.leg.m, p.x.s.dur, z.x.s.dur, treatOf(p.x.s), treatOf(z.x.s));
  f.forEach((z, i) => { if (!i || one(f[i - 1], z)) return; const p = f[i - 1], g0 = Math.round(z.x.start - p.x.end); if (z.q === p.q + 1 && g0 < APART && !barOf(p.x.s) && !barOf(z.x.s)) return out.push({ a: p.x.s, b: z.x.s, gap: g0, need: P.gap(p.x.s, z.x.s), row: 1 });
    for (let j = i - 1; j >= 0; j--) { const y = f[j].x, need = P.gap(y.s, z.x.s), gap = Math.round(z.x.start - y.end); if (gap < need * .75) { out.push({ a: y.s, b: z.x.s, gap, need }); break; } } }); return out; };
/* How far a day's food is from its best hours, all told. */
P.offDay = rows => rows.reduce((a, x) => a + (P.stays(x.s) ? 0 : P.offMeal(x.s, x.start)), 0);
/* The day's food in the order it comes, the way a person would tell it: [{w: 'lunch', l: [stops]}]. Two counters next door to each other are told as one. */
P.menu = r => {
  const out = [], had = new Set(); let was = -2, end = 0;
  r.rows.forEach((x, q) => { if (!mealOf(x.s) || barOf(x.s)) return; const k = P.kindOf(x.s), tr = treatOf(x.s), last = out[out.length - 1];
    let w = tr ? k === 'coffee' || k === 'cafe' ? 'coffee' : k === 'ice' ? 'ice cream' : 'something sweet' : x.start < 640 ? 'breakfast' : x.start < 930 ? 'lunch' : x.start >= 1000 && x.start < 1320 ? 'dinner' : 'a bite'; if (!tr) { if (had.has(w)) w = 'a bite'; if (w !== 'a bite') had.add(w); }
    if (last && !tr && !last.tr && was === q - 1 && x.leg && x.leg.m <= 1 && (w === 'a bite' || w === last.w)) last.l.push(x.s); else out.push({ w, tr, l: [x.s], t: x.start }); was = q; });
  return out;
};
/* Which meals a day has time for but nothing planned: sweets, coffee and bars do not count. r is that day from Engine.run. */
P.missing = (d, r) => {
  const e = E(), holes = [], has = (a, b) => r.rows.some(x => mealOf(x.s) && !barOf(x.s) && !sweetOf(x.s) && x.start >= a && x.start <= b); let t = d.go, city = e.city(d.start.ll);
  for (const x of r.rows) if (P.stays(x.s)) { if (city === e.city(x.s.ll)) holes.push([t, x.start - (x.leg ? x.leg.m : 0)]); t = x.end; city = e.city(outOf(x.s)); }
  if (d.by != null && city === d.city) holes.push([t, d.by]); const room = (a, b) => holes.some(([x, y]) => Math.min(y, b) - Math.max(x, a) >= 60);
  return [...(room(660, 900) && !has(640, 915) ? ['lunch'] : []), ...(room(1035, 1290) && !has(1010, 1290) ? ['dinner'] : [])];
};
const USUAL = { shop: [600, 1200], see: [540, 1290], food: [480, 1320], wander: [480, 1380] };
P.stays = s => !!(s.fix || s.flex || s.keep >= 3 || s.k === 'bed' || s.k === 'plane');

/* days: [{day, fixed: stops that keep their place}], items: stops free to go anywhere.
   An item with a list in `any` is one place out of several: the one that suits the route gets picked. A longer visit
   is not held against a place, and `lean` is how many extra minutes of travel the better-loved ones are worth.
   mode 'easy' builds a comfortable day instead of a full one: it takes what is worth the way, keeps an hour or two open and leaves the rest.
   Returns {days: [[stops]], left: [stops], cost}. tick(0..1) is called as it works; return false from it to stop. */
P.solve = async (days, trip, items, o = {}) => {
  const easy = o.mode === 'easy', e = E(), N = [], ix = new Map(), add = (s, x) => { const i = N.length; N.push({ s, i, dish: dishOf(s), tr: treatOf(s), kind: P.kindOf(s), candy: s.k === 'shop' && /\b(candy|chocolates?)\b/i.test(s.n || ''), dur: s.dur || 0, min: s.min || 0, keep: s.keep == null ? 1 : s.keep, meal: mealOf(s), sw: sweetOf(s), at: s.tm === 'at', by: s.by || 0, out: e.city(outOf(s)), city: e.city(s.ll), ...x }); return i; };
  const D = days.map((d, k) => { const c = (trip.wx || {})[d.day.city] || d.day.start.ll, sun = e.sun(d.day.date, c), r = { k, day: d.day, id: d.day.id, dow: d.day.dow, go: d.day.go, by: d.day.by, sun, s0: add(d.day.start, { home: 1 }), s1: d.day.stay ? add({ ...d.day.stay, k: 'x' }, { home: 1 }) : -1 }; r.seq = d.fixed.map(s => add(s, { lock: 1 })); return r; });
  const G = items.map(s => { const l = s.any || [s], mid = l.reduce((a, x) => a + (x.dur || 0), 0) / l.length; return l.map(x => add(x, l.length > 1 ? { bias: -(x.lean || 0) - ((x.dur || 0) - mid) / 60 * 22 } : {})); }), gid = new Map(), face = g => N[G[g][0]], T = new Int16Array(N.length * N.length).fill(-1), RIDE = new Uint8Array(N.length * N.length);
  const leg = (a, b) => { const q = a * N.length + b; let m = T[q]; if (m < 0) { const l = e.leg(N[a].s, N[b].lock ? N[b].s : { ...N[b].s, via: null }, trip, 780); m = l.far ? 2000 : l.m + (l.mode === 'walk' ? 0 : 2); T[q] = m; RIDE[q] = l.mode === 'walk' ? 0 : 1; } return m; };
  G.forEach((l, g) => l.forEach(i => gid.set(i, g))); let seed = o.seed || 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const T0 = () => performance.now(); let slice = T0(), told = 0; const breathe = async f => { if (T0() - slice < 22) return true; await new Promise(r => setTimeout(r, 0)); slice = T0(); told = Math.max(told, f); return !o.tick || o.tick(told) !== false; };

  /* With more food than the days can space out, the gaps shrink evenly instead of sending you across town and back. */
  const eats = G.filter(l => mealOf(N[l[0]].s)).length, squeeze = easy ? 1 : Math.min(1, Math.max(.6, 4.5 * D.length / Math.max(1, eats)));
  const same = (f, n) => oneStop(leg(f.i, n.i), f.dur, n.dur, f.tr, n.tr), apart = (f, n) => same(f, n) ? 0 : gapOf(f.m, n.meal, f.tr, n.tr) * squeeze, late = x => x > 25 ? x + (x - 25) * 1.5 : x, ROW = 2600; // well more than it costs to leave a place out, so two food stops in a row only happen when both are a must
  // travel times first: only between places in the same city
  let done = 0;
  for (const a of N) { for (const b of N) if (a !== b && (a.out === b.city) && !(a.home && b.home)) leg(a.i, b.i); if (!await breathe(.35 * ++done / N.length)) return null; }

    const cost = (d, seq, note) => {
    let t = d.go, p = d.s0, c = 0, go = 0, load = 0, meals = 0, open = 0, lunch = 0, dinner = 0, extra = 0, rides = 0, sweets = 0, mains = 0, first = 0, count = 0, big = 0, between = 0, up = null; const kinds = [], food = [], parts = [0, 0, 0];
    for (let q = 0; q < seq.length; q++) {
      const n = N[seq[q]], s = n.s, m = leg(p, n.i), arr = t + m; go += m; rides += RIDE[p * N.length + n.i]; let st = arr, end;
      if (s.fix) { if (arr > s.t - n.by) c += NEVER + (arr - s.t + n.by) * 20; st = s.t; end = st + n.dur; }
      else {
        const h = s.hours ? s.hours[d.dow] : undefined; if (h === null) c += 9000; if (h && st < h[0]) st = h[0]; if (s.t != null && st < s.t) st = s.t; if (n.at && arr > s.t + 5) c += NEVER + (arr - s.t) * 20;
        if (!h && s.u && !n.at && !n.lock && st < s.u[0] && (!q || s.u[0] - st <= 60)) { st = s.u[0]; if (note) note(n, st); } // no hours on file: nobody is there before the usual time
        if (n.meal === 1 && !n.at) { // dinner is not at four in the afternoon
          const was = st; if (n.lock) ; else if (!s.am && st >= 600 && st < LUNCH[0]) st = LUNCH[0]; else if (st > LUNCH[1] + (meals ? 0 : 60) && st < DINNER[0]) st = DINNER[0]; if (h && st + n.min > h[1]) st = was; if (note && st > was) note(n, st);
          c += st < 630 ? s.am ? 4 : 45 : st < LUNCH[0] ? 0 : st <= LUNCH[1] ? Math.max(0, st - 795) * .25 : st < DINNER[0] ? 20 + (st - LUNCH[1]) * .6 : Math.max(0, st - DINNER[1]) * .7;
        }
        if (n.meal === 2 && !n.tr && !n.at && !n.lock) { const w = st >= 655 && st < LUNCH[0] && !s.am ? LUNCH[0] : st >= DINNER[0] - 45 && st < DINNER[0] && !food.some(f => same(f, n)) ? DINNER[0] : st; if (w > st && !(h && w + n.min > h[1])) { st = w; if (note) note(n, st); } } // a slice at a quarter past five can wait until dinner time; the stop before it gets those minutes
        if (n.meal && !n.at && !n.lock) { // a short wait keeps two food stops apart
          let w = st; for (const f of food) w = Math.max(w, f.end + apart(f, n)); if (w > st && w - st <= 45 && !(h && w + n.min > h[1])) { st = Math.ceil(w / 5) * 5; if (note) note(n, st); }
        }
        st = e.slot(s, st); end = s.lv != null ? Math.max(st + n.min, s.lv) : st + n.dur;
        if (s.flex) { const x = N[seq[q + 1]]; if (x && x.s.fix) end = Math.max(Math.min(end, x.s.t - x.by - leg(n.i, x.i)), st + n.min); }
        if (h) { if (st + n.min > h[1]) c += NEVER + (st + n.min - h[1]) * 20; else if (end > h[1]) { c += (end - h[1]) * (n.lock ? .8 : 2.5); end = h[1]; } }
        const idle = st - arr; open += idle; if (idle > 75) c += (idle - 75) * .12; if (n.lock) c += Math.min(75, idle) * .2; if (s.flex) c += Math.max(0, st - 1200) * 1.2; // an afternoon of nothing before check-in counts too
        if (!n.lock) {
          if (s.cat) { if (kinds.includes(s.cat)) c += 45; kinds.push(s.cat); } // the second coffee is for another day
          count += n.dur <= 20 && m <= 3 ? .4 : n.tr ? .5 : 1; c += (n.bias || 0) + Math.min(75, idle) * .45; if (s.extra) extra++; load += end - st; if (n.at) c += Math.max(0, arr - s.t + 10) * 3; if (s.light && (st + Math.min(25, n.dur) > d.sun.set || st < d.sun.rise)) c += 1600; if (s.light) c += Math.max(0, end - d.sun.set - 10) * .9; // most of a walk in the park should be in daylight
         
          const u = s.u || (h === undefined && !n.at && USUAL[s.k]); if (u && !n.at) { const w = s.u ? 1.5 : .5; c += Math.max(0, u[0] - st) * w + Math.max(0, end - u[1]) * w; }
          c += P.offBest(s, st, end, d.sun.set); if (s.k === 'see' && !s.light && n.dur >= 90 && ++big > 1) c += 60; // one big museum a day is plenty
          if (s.am) c += Math.max(0, st - 690) * .7;
          if (s.pm) c += Math.max(0, 780 - st) * .35;
          if (n.meal === 3) c += Math.max(0, 960 - st) * .4;
        }
        if (n.meal) {
          let short = 0; for (const f of food) { const need = apart(f, n), g = st - f.end; if (g < need) short = Math.max(short, 80 + (need - g) * 1.7); } c += short;
          const last = food[food.length - 1], one = last && !between && same(last, n); if (last && !between && !one && last.m !== 3 && n.meal !== 3) c += st - last.end < APART ? ROW : 60;
          if (n.meal === 1 && !(s.am && st < 645) && ++meals > 2) c += 70;
          if (one && last.tr && !n.tr && !n.lock) c += 35; // the doughnut comes after the sandwich
          if (!n.lock && !n.at && !one) { c += n.meal === 1 ? (n.kind === 'diner' && st < 630 ? -35 : 0) : late(P.offMeal(s, st)) + (n.kind === 'bite' && st > 870 && st < 1005 && !lunch ? 50 : 0); const since = last ? last.end : up; if (since != null && st - since > 300) c += (st - since - 300) * .25; } // nobody should go hungry either
          if (n.meal !== 3 && !n.tr) { if (st >= 660 && st <= 890) lunch = 1; if (st >= 1010 && st <= 1290) dinner = 1; }
          if (!n.lock && n.meal !== 3) { // the way somebody who plans trips for a living would: something sweet after a meal, never after something sweet, and not the same dish twice
            if (st < 645) first = Math.max(first, n.kind === 'bake' ? .4 : n.kind === 'ice' || n.kind === 'candy' ? 0 : 1);
            if (n.tr) { if (last && last.tr) c += (st - last.end < 240 ? 1 : .35) * (easy ? 130 : 80); if (++sweets > 2) c += easy ? 130 : 40; const part = st < 690 ? 0 : st < 1080 ? 1 : 2; if (parts[part]++) c += easy ? 150 : 90; }
            else { if (last && last.tr && st - last.end < 60 && !(st < 690)) c += 30; if (++mains > 3) c += easy ? 130 : 25; if (!one && food.some(f => f.dish.some(x => n.dish.includes(x)))) c += easy ? 95 : 45; }
            if (!one && food.some(f => same(f, n))) c += 150; // rivals across a corner belong together, not five hours apart
          }
          between = 0; food.push({ m: n.meal, end, lock: n.lock, i: n.i, dur: n.dur, dish: n.dish, tr: n.tr });
        } else if (!s.flex) { between++; if (n.candy && food.length && food[food.length - 1].tr && between === 1) c += 30; }
        if (n.tr && !n.lock && q && N[seq[q - 1]].candy) c += 30;
        if (!n.lock && up == null) up = st; if (s.fix) { up = end; }
      }
      t = end; p = n.i;
    }
    if (d.s1 >= 0) { const m = leg(p, d.s1); go += m; t += m; } if (d.by != null) { if (t > d.by) c += NEVER + (t - d.by) * 20; else open += d.by - t; } else if (d.day.wide) { c += Math.max(0, t - 1380) * .3; const f = N[seq[0]]; if (f && !f.s.fix) c += Math.max(0, 540 - e.slot(f.s, Math.max(d.go + leg(d.s0, f.i), f.s.hours && f.s.hours[d.dow] ? f.s.hours[d.dow][0] : 0))) * .3; } // open-ended days: early and late are fine, but only when it helps
    // The day runs from when you head out to when you want to be back. Time left open in it costs more the more there is, so stops spread over all the days and into the evenings.
    const hrs = (load + go) / 60, hole = Math.max(0, open - (easy ? 150 : LOOSE)) / 60; if (extra) c += Math.max(0, LOOSE - open) * 1.5;
    if (easy && d.by != null) c += Math.max(0, 1170 - t) * .25; if (easy) c += go * .3 + rides * 6 + (d.by != null ? Math.max(0, 80 - open) * .8 : 0) + (d.lunch && !lunch ? 100 : 0) + (d.dinner && !dinner ? 100 : 0) + (d.early ? 55 * (1 - first) : 0) + (d.slump && !parts[1] ? 45 : 0) + Math.max(0, hrs - 8) ** 2 * 7 + Math.max(0, count - d.fair) ** 2 * 15;
    return c + go + hole * hole * OPEN + Math.max(0, hrs - LONG) ** 2 * HEAVY + (d.lunch && !lunch ? 34 : 0) + (d.dinner && !dinner ? 58 : 0) + (!load && !extra && seq.length === d.seq.length && open > 210 ? IDLE : 0);
  };
  for (const d of D) { // is there an hour for lunch, and for dinner, around the bookings?
    let t = d.go, p = d.s0; const holes = []; for (const i of d.seq) { const n = N[i], m = leg(p, i), st = n.s.fix ? Math.max(t + m, n.s.t) : e.slot(n.s, Math.max(t + m, n.s.t || 0, n.s.hours && n.s.hours[d.dow] ? n.s.hours[d.dow][0] : 0)); if (e.city(N[p].s.ll) === n.city || p === d.s0) holes.push([t, st - m]); t = st + n.dur; p = i; } holes.push([t, d.by == null ? t : d.by]);
    const room = (a, b) => holes.some(([x, y]) => Math.min(y, b) - Math.max(x, a) >= 60) ? 1 : 0; d.lunch = room(660, 900); d.dinner = room(1035, 1290); d.early = room(540, 660); d.slump = room(810, 1020); d.fair = Math.max(1.5, Math.min(6, holes.reduce((a, [x, y]) => a + Math.max(0, y - x), 0) / 125)); // how many stops make a full day without a rush
  }
  const ok = (d, seq, q, n) => { const p = q ? N[seq[q - 1]] : N[d.s0], x = q < seq.length ? N[seq[q]] : null; return (q ? p.out : e.city(d.day.start.ll)) === n.city && !e.sealed(p.s, x && x.s); };
  const memo = D.map(() => new Map()), of = (d, seq) => { const k = seq.join(), m = memo[d.k]; let v = m.get(k); if (v === undefined) { v = cost(d, seq); if (m.size > 40000) m.clear(); m.set(k, v); } return v; };
  const worth = n => (n.keep < 1 ? .45 : 1) * (n.meal ? n.sw || n.meal === 3 ? 70 : n.meal === 1 ? 105 : 85 : 100 + Math.min(160, n.dur * 1.1)) + (n.s.on ? 150 : 0); // what a comfortable day gives up by leaving a place out
  const want = n => n.s.extra ? n.meal ? 40 : 75 : (easy && n.keep < 2 ? worth(n) : SKIP[n.keep]) + (n.at ? 1500 : 0); // an extra goes in only where it costs little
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
  let cur = total(C, out), best = { S: S.map(x => x.slice()), out: out.slice(), v: cur }; const ms = o.ms || (G.length > 26 ? Math.min(12000, G.length * 200) : Math.min(4500, 700 + G.length * 170)), t0 = T0(), most = o.most || 60000; let it = 0;
  if (G.length > 1 || G.length && G[0].length > 1) for (; it < most; it++) {
    const f = Math.max((T0() - t0) / ms, it / most); if (f >= 1) break; if (it % 8 === 0 && !await breathe(.5 + .5 * f)) return null;
    const inside = S.flatMap((s, k) => s.filter(i => !N[i].lock)), k = 1 + Math.floor(rnd() * Math.min(6, inside.length)); let take;
    if (rnd() < .12 && inside.length) { const q = Math.floor(rnd() * S.length); take = S[q].filter(i => !N[i].lock); } else if (rnd() < .5 && inside.length) { const a = inside[Math.floor(rnd() * inside.length)]; take = inside.slice().sort((x, y) => leg(a, x) - leg(a, y)).slice(0, k); } else take = inside.slice().sort(() => rnd() - .5).slice(0, k);
    const gone = new Set(take), S2 = S.map(s => s.some(i => gone.has(i)) ? s.filter(i => !gone.has(i)) : s), C2 = S2.map((s, q) => s === S[q] ? C[q] : of(D[q], s)), way = rnd(); let todo = [...take.map(i => gid.get(i)), ...out], left = [];
    todo.sort(way < .35 ? () => rnd() - .5 : way < .7 ? (a, b) => face(b).keep - face(a).keep || face(b).dur - face(a).dur : (a, b) => (face(b).s.hours ? 1 : 0) - (face(a).s.hours ? 1 : 0) || face(b).dur - face(a).dur);
    for (const g of todo) { const w = put(S2, C2, g); if (rnd() < .015 || !place(S2, C2, w)) left.push(g); }
    const v = total(C2, left); if (v < cur - Math.log(rnd() + 1e-9) * 30 * (1 - f)) { S = S2; C = C2; out = left; cur = v; if (v < best.v - 1e-6) best = { S: S.map(x => x.slice()), out: out.slice(), v }; }
  }
  const res = best.S.map((seq, k) => { const hold = new Map(); cost(D[k], seq, (n, st) => hold.set(n.i, st)); return seq.map(i => { const s = { ...N[i].s }; if (hold.has(i)) { s.t = hold.get(i); s.tm = 'from'; s.auto = 1; } return s; }); });
  return { days: res, left: best.out.map(g => items[g]), cost: best.v, tries: it };
};

/* The planner rounds a little. This checks every day against the exact schedule and takes out whatever breaks it. */
P.settle = (days, fixed, trip, res, free, opts = [], stay) => { // stay: what was left out was left out on purpose
  const e = E(), left = res.left.slice(), out = days.map((d, k) => ({ ...d, stops: res.days[k] })), whose = new Map(free.flatMap(s => (s.any || [s]).map(x => [x.id, s])));
  out.forEach((d, k) => { const base = e.badness(e.run({ ...d, stops: fixed[k] }, trip, opts[k] || {}));
    for (let n = 0; n < 40; n++) { const r = e.run(out[k], trip, opts[k] || {}); if (e.badness(r) <= base) break;
      const c = out[k].stops.filter(s => whose.has(s.id)).map(s => { const z = { ...out[k], stops: out[k].stops.filter(x => x !== s) }; return { s, z, b: e.badness(e.run(z, trip, opts[k] || {})) + (s.keep || 0) * 25 }; }).sort((a, b) => a.b - b.b)[0]; if (!c) break; out[k] = c.z; left.push(whose.get(c.s.id)); } });
  for (const it of stay ? [] : left.slice()) { if (it.extra) continue; let best = null; const on = new Set(out.flatMap(d => d.stops.map(s => s.id)));
    for (const s of it.any || [it]) { if (on.has(s.id)) continue; out.forEach((d, k) => { if (s.on && s.on !== d.id || e.city(s.ll) !== d.city && !d.stops.some(x => e.city(outOf(x)) === e.city(s.ll))) return; const b = e.bestInsert(d, trip, s, opts[k] || {}); if (b && b.bad <= 0 && !b.row.dark && !(s.k === 'food' && P.offMeal(s, b.row.start) > 40) && !(s.k === 'food' && P.close(b.run.rows).length > P.close(e.run(d, trip, opts[k] || {}).rows).length) && (!best || b.score < best.b.score)) best = { k, b }; }); }
    if (best) { out[best.k] = best.b.day; left.splice(left.indexOf(it), 1); } }
  return { days: out, left };
};
/* Uses the slack: a wait for lunch, for doors to open or for a booking goes into the stops before it, and a day that would end early gets longer visits.
   Never past closing, sunset or a booking, never a length somebody chose (len), and never more than half again. d0 remembers the length it had. */
P.pace = (day, trip, o = {}) => {
  const e = E(), done = o.done || new Set(), at = o.at && o.at.id; let d = { ...day, stops: day.stops.map(s => ({ ...s })) }, r = e.run(d, trip, o); const bad = e.badness(r), near = P.close(r.rows).length, cutOff = q => q.rows.reduce((a, x) => a + (x.trimmed || 0), 0), was0 = cutOff(r);
  const can = s => s.k !== 'food' && s.k !== 'bed' && !P.stays(s) && s.lv == null && !s.slots && !s.len && !done.has(s.id) && s.id !== at && s.dur >= 20, most = s => Math.min(Math.round((s.d0 || s.dur) * 1.5 / 5) * 5, (s.d0 || s.dur) + 45);
  const kind = q => q.rows.every(x => { const y = r.rows.find(z => z.id === x.id); if (!y || x.end <= y.end && x.start <= y.start) return true; // longer visits must not push lunch into the afternoon, or an outdoor stop into the dark
    if (x.s.k === 'food' && P.offMeal(x.s, x.start) > P.offMeal(y.s, y.start) + 8) return false;
    return !(mealOf(x.s) === 1 && x.start > 870 && x.start < 1010 && x.start > y.start) && !(x.s.light && x.end > y.end && x.end > e.sun(d.date, x.s.ll).set + 10); });
  const grow = (list, need, fits) => { // a little at a time, so one stop does not take it all
    for (let moved = 1; need >= 5 && moved;) { moved = 0; for (const s of list) { if (need < 5) break; if (s.dur + 5 > most(s)) continue; const was = s.dur, w0 = s.d0; s.d0 = s.d0 || s.dur; s.dur += 5; const q = e.run(d, trip, o), x = q.rows.find(z => z.id === s.id); if (e.badness(q) <= bad && !q.rows.some(z => z.dark) && cutOff(q) <= was0 && kind(q) && P.close(q.rows).length <= near && fits(q)) { need -= 5; moved = 1; r = q; } else { s.dur = was; if (w0 == null) delete s.d0; } } }
  };
  const starts0 = () => Object.fromEntries(r.rows.map(x => [x.id, x.start]));
  for (let i = 0; i < r.rows.length; i++) { const x = r.rows[i]; if (x.wait < 10 || x.here) continue; const st = starts0(), before = r.rows.slice(0, i).map(y => y.s); let cut = 0; before.forEach((s, k) => { if (s.fix) cut = k + 1; }); grow(before.slice(cut).filter(can).reverse(), x.wait, q => q.rows.slice(i).every(y => y.start <= st[y.id] + 1)); }
  if (r.back && d.by != null && d.by - r.back.t > 120) { const eve = r.rows.filter(x => mealOf(x.s) === 1 && x.start >= 1010).map(x => x.id), last = r.rows.map(x => !!x.s.fix).lastIndexOf(true); grow(r.rows.slice(last + 1).map(x => x.s).filter(can), d.by - 90 - r.back.t, q => q.back.t <= d.by - 60 && q.rows.every(x => !eve.includes(x.id) || x.start <= 1185)); }
  return d;
};
if (g.Engine) g.Engine.taste = (r, row) => Math.min(60, P.offMeal(row.s, row.start)) * .6 + P.close(r.rows).filter(c => c.a.id === row.s.id || c.b.id === row.s.id).length * 60; // a place you add by hand gets the same sense of timing
g.Planner = P;
if (typeof module !== 'undefined') module.exports = P;
})(typeof window !== 'undefined' ? window : globalThis);

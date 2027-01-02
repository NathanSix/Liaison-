(function () {
'use strict';
const E = window.Engine, N = window.Nav, X = window.Transit, V = window.Live, J = window.Journal, P = window.Planner;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], clone = E.clone, sleep = n => new Promise(r => setTimeout(r, n));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (window.ICONS[n] || '') + '</svg>';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const PREVIEW = !!window.TRIP_PREVIEW, HOSTED = !PREVIEW;
let TRIP, S, tab = 'today', planDay = null, jDay = null, sim = null, undo = [], pos = null, watch = null, wx = null, lastNudge = '', photos = [];
let moved = {}, movedBase = null, movedAt = 0, movedWho = '', series = '';

/* ---------- clock and words ---------- */
function nyNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, min: +p.hour * 60 + +p.minute + +p.second / 60 };
}
const shift = (date, n) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
function now() { // after midnight still belongs to the night before
  const n = sim ? { date: sim.date, min: sim.min } : nyNow();
  if (n.min < 180) { const y = shift(n.date, -1); if (dayOf(y)) return { date: y, min: n.min + 1440 }; }
  return n;
}
const dayOf = date => S.days.find(d => d.date === date), dayById = id => S.days.find(d => d.id === id), dayWith = id => S.days.find(d => d.stops.some(s => s.id === id));
const inWords = s => { const w = (TRIP.said || {})[s.id]; return w && w[0] === s.n ? w[1] : String(s.n || '').replace(/^The /, 'the '); }; // some names need a small word in front of them inside a sentence
const stopById = id => { const d = dayWith(id); return d && d.stops.find(s => s.id === id); };
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = d => d.date.split('-').map(Number);
const shortDate = d => d.name.slice(0, 3) + ', ' + MON[parts(d)[1] - 1].slice(0, 3) + ' ' + parts(d)[2];
const longDate = d => d.name + ', ' + MON[parts(d)[1] - 1] + ' ' + parts(d)[2];
const daysUntil = (a, b) => Math.round((Date.parse(b + 'T00:00Z') - Date.parse(a + 'T00:00Z')) / 864e5);
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const tHTML = m => { const c = E.clock(m).split(' '); return '<time>' + c[0] + '<small>' + c[1] + '</small></time>'; };
const toInput = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const fromInput = v => { const [h, m] = v.split(':').map(Number), t = h * 60 + m; return t < 240 ? t + 1440 : t; };
const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
const noStn = s => s.replace(/ station$/i, '');
const icOf = s => s.ic || kIcon[s.k] || 'map-pin', kIcon = { bag: 'luggage', plane: 'plane', train: 'train-front', bed: 'bed-double', shop: 'shopping-bag', food: 'utensils', see: 'landmark', wander: 'sparkles' };
const kName = { food: 'Food', see: 'Sight', shop: 'Shop', wander: 'Just wandering' };

/* ---------- color and tile ---------- */
/* A color always means a day; 0 is for whatever is not about one day. The style sheet has the same colors. These are for pictures: wall, lower band, words. */
const DAYCOL = [['#1b1936', '#47427f', '#fff'], ['#5f34b4', '#3a1c7c', '#fff'], ['#1557c4', '#0b3683', '#fff'], ['#08774a', '#064a2f', '#fff'], ['#ffc42e', '#b06a00', '#1b1936'], ['#c63322', '#841a0f', '#fff']], PICS = ['plane', 'tower', 'bridge', 'train', 'bell'];
const nth = d => TRIP.days.findIndex(x => x.id === d.id), cOf = d => d ? Math.max(0, nth(d)) % 5 + 1 : 0, picOf = d => PICS[Math.max(0, nth(d)) % 5];
const GLAZE = { w: '#fffdf6', s: '#c3cbe6', m: '#8f9bd0', y: '#ffc42e', o: '#ef8a1f', r: '#e2483a', b: '#2f74e0', c: '#a9d6ff', g: '#1c9c62', v: '#8a5fe0', k: '#1b1936', n: '#3c3872', t: '#a8673a' }, laid = {};
const shade = (h, k) => '#' + [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16); return Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))).toString(16).padStart(2, '0'); }).join('');
/* The tiles of a picture, each a shade off its neighbors, like fired clay. With an edge color it gets a border all around. */
function eachTile(name, edge, f) {
  let g = window.TILES[name].split('/'); if (edge) { const l = 'E'.repeat(g[0].length + 2); g = [l, ...g.map(x => 'E' + x + 'E'), l]; }
  g.forEach((l, y) => [...l].forEach((c, x) => { if (c !== '.') f(x, y, shade(c === 'E' ? edge : GLAZE[c], [.13, -.09, .05, 0, 0][(x * 31 + y * 17 + x * y * 7) % 5])); })); return [g[0].length, g.length];
}
const snowy = () => !(typeof S === 'object' && S && S.set.snow === 'off'), wname = n => snowy() && window.TILES[n + '_w'] ? n + '_w' : n;
function tilePic(name, edge) { // drawn once, then kept as an image address
  name = wname(name); const key = name + (edge || ''); if (laid[key]) return laid[key]; const by = {}, [w, h] = eachTile(name, edge, (x, y, c) => { (by[c] = by[c] || []).push('M' + x + ' ' + y + 'h.9v.9h-.9z'); });
  return laid[key] = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="' + w * 12 + '" height="' + h * 12 + '" viewBox="0 0 ' + w + ' ' + h + '">' + Object.entries(by).map(([c, d]) => '<path fill="' + c + '" d="' + d.join('') + '"/>').join('') + '</svg>'], { type: 'image/svg+xml' }));
}
/* Snow: flakes the size of a tile. They only fall over pictures, never over words. */
const FLAKES = [[4, 7, 9], [11, 11, 3], [18, 8, 6], [24, 13, 10], [31, 9, 1], [37, 7, 5], [43, 12, 8], [50, 8, 2], [56, 10, 7], [62, 7, 0], [69, 12, 4], [75, 9, 8], [81, 7, 3], [87, 11, 6], [94, 8, 1]];
const snow = n => snowy() ? '<span class="snow" aria-hidden="true">' + FLAKES.filter((f, i) => i % n === 0).map(f => '<i style="left:' + f[0] + '%;--t:' + f[1] + 's" data-o="' + f[2] + '"></i>').join('') + '</span>' : '';
const settle = () => { const t = Date.now() / 1000; $$('.snow i').forEach(i => { const d = parseFloat(i.style.getPropertyValue('--t')); i.style.animationDelay = -((t + +i.dataset.o) % d) + 's'; }); }; // a page that is drawn again keeps its flakes where they were
const globe = (pic, w, h, cls = '') => snowy() ? '<button class="globe ' + cls + '" type="button" data-a="flurry" aria-label="A winter picture. Tap for more snow"><img alt="" width="' + w + '" height="' + h + '" src="' + tilePic(pic) + '">' + snow(1) + '</button>' : '<span class="globe ' + cls + '"><img alt="" width="' + w + '" height="' + h + '" src="' + tilePic(pic) + '"></span>';
const plaque = (name, c = 0, falls) => '<span class="plq"><img alt="" width="90" height="90" src="' + tilePic(name, DAYCOL[c][1]) + '">' + (falls ? snow(2) : '') + '</span>';
/* A ledge of snow on the lower band of every page. */
function drift() {
  const H = [1, 1, 2, 2, 2, 1, 1, 0, 1, 1, 1, 2, 1, 1, 1, 0, 0, 1, 1, 2, 2, 1, 1, 1, 1, 0], W = ['#fffdf6', '#e9edfa', '#fff', '#f3f5fd']; let p = '';
  H.forEach((h, x) => { for (let y = 2 - h; y < 2; y++) p += '<path fill="' + W[(x * 7 + y * 3) % 4] + '" d="M' + x + ' ' + y + 'h.92v.92h-.92z"/>'; });
  return 'url(' + URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="208" height="16" viewBox="0 0 26 2">' + p + '</svg>'], { type: 'image/svg+xml' })) + ')';
}
const applySnow = () => { const r = document.documentElement; if (snowy()) { r.dataset.snow = '1'; if (!r.style.getPropertyValue('--drift')) r.style.setProperty('--drift', drift()); } else delete r.dataset.snow; };
/* The whole app takes the color of the day you are looking at. */
const paint = () => { settle(); const d = tab === 'plan' ? dayById(planDay) : tab === 'journal' ? dayById(jDay) : tab === 'go' ? nav && nav.day ? dayById(nav.day) : goDay() : tab === 'today' ? dayOf(now().date) : null, r = document.documentElement, c = String(cOf(d)); if (r.dataset.c !== c) r.dataset.c = c; };
const applyLook = () => { const r = document.documentElement, l = S.set.look; if (l) r.dataset.theme = l; else if (HOSTED) delete r.dataset.theme; };
/* What has been explained on this phone already. */
const seen = k => !!(store.get('lz.seen') || {})[k], saw = (...ks) => store.set('lz.seen', { ...(store.get('lz.seen') || {}), ...Object.fromEntries(ks.map(k => [k, 1])) });

/* ---------- state ---------- */
const hash = o => { const s = JSON.stringify(o); let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
/* Days are built from the list and nothing else. A phone starts with the bookings alone. The plan I first suggested ('mine') is no longer shown: its places are in Local picks. It stays in storage, because a phone on an older version still shares it. */
const PLAN = ['days', 'cut', 'off', 'base', 'newer'], own = () => S.which === 'own', free = d => d.stops.filter(s => !P.stays(s));
const begun = d => { const n = now(); if (d.date !== n.date) return d.date < n.date; const q = live(d); return !!(q.at || q.enroute || q.done.size); };
const core = s => { const { auto, ...x } = s; if (auto) { x.t = null; delete x.tm; } return hash(x); };
const suggested = () => ({ base: Object.fromEntries(TRIP.days.map(d => [d.id, hash(d)])), newer: {}, days: clone(TRIP.days), off: {}, cut: [] });
function blankDay(t) { // bookings only, and nobody leaves earlier than the ticket needs
  const d = clone(t); d.stops = d.stops.filter(P.stays); d.title = (TRIP.bare || {})[d.id] || d.name; const i = d.stops.findIndex(s => s.fix), tight = hardStart(t), j = Math.max(0, d.stops.findIndex(s => !s.bag)); if (!tight) d.go = 600; if (i < 1) return d;
  const ok = q => { const r = E.run(q, TRIP); return !r.issues.length && r.rows.every(x => !x.s.flex || x.end - x.start >= x.s.dur); };
  if (tight) while (d.go < 900 && ok({ ...d, go: d.go + 5 })) d.go += 5;
  else for (let v = d.go; v < d.stops[i].t; v += 5) { const stops = d.stops.map((s, k) => k === j ? { ...s, t: v, tm: 'from', auto: 1 } : s); if (ok({ ...d, stops })) d.stops = stops; else if (d.stops[j].auto) break; }
  return d;
}
const blank = () => ({ base: Object.fromEntries(TRIP.days.flatMap(d => d.stops.filter(P.stays).map(s => [s.id, core(s)]))), newer: {}, off: {}, cut: [], days: TRIP.days.map(t => { const d = S && dayById(t.id); return d && begun(d) ? clone(d) : blankDay(t); }) });
/* The plan with nothing left but bookings. One you changed, a later train or a new flight time, stays the way you set it. */
function bare() {
  const b = blank(); b.days = b.days.map(d => { const c = dayById(d.id); if (!c || begun(c)) return d; const l = c.stops.filter(P.stays), ch = d.stops.every(s => s.bag || l.some(x => x.id === s.id)) && l.some(s => { const o = d.stops.find(x => x.id === s.id); return !o || core(o) !== core(s); }); return ch ? { ...d, go: c.go, by: c.by, stops: clone(l) } : d; });
  return { ...b, off: S.off };
}
function usePlan(w) { if (w === S.which) return; const next = S.alt || (w === 'own' ? blank() : suggested()), keep = Object.fromEntries(PLAN.map(k => [k, S[k]])); Object.assign(S, next); S.alt = keep; S.which = w; stopWalk(); nav = null; }
const hasOwn = () => { const o = own() ? S : S.alt; return !!o && o.days.some(d => free(d).length); };
function onePlan() { if (own() || Object.keys(S.prog).length) return false; usePlan('own'); return true; } // never in the middle of the trip
function oldPhone() { // from when a day could come from the plan I suggested. What they added to it themselves goes on the list; the rest is in Local picks
  if (S.one === 4 || !own() && Object.keys(S.prog).length) return; if (own()) { S.one = 4; return; }
  const had = hasOwn(), theirs = S.days.flatMap(free).filter(s => !given().some(g => g.id === s.id)); usePlan('own'); const on = placed(); toList(theirs.filter(s => !on.has(s.id))); S.one = had ? 4 : 3; // 3: until somebody has read why the days are empty
}
const fresh = () => ({ v: 2, one: 4, which: 'own', alt: suggested(), ...blank(), prog: {}, codes: {}, todo: {}, ideas: [], j: {}, set: { voice: false, pace: 20, look: '' } });
const untouched = () => own() && !S.ideas.length && hash(S.days) === hash(blank().days); // a new phone, with nothing of its own to keep
/* The bag stops of the last day came later than most plans. They go into a day that is already filled: out right before the train, in wherever it costs the least. Taken off once, they stay off. */
function bagsIn(q, prog) {
  const gone = (store.get('lz.sh') || {}).c || {}, today = nyNow().date, has = id => q.days.some(d => d.stops.some(s => s.id === id));
  for (const d of TRIP.days) { const day = q.days.find(x => x.id === d.id), p = (prog || {})[d.date], l = d.stops.filter(s => s.bag && q.base[s.id] === undefined && !has(s.id) && !(gone['own|S|' + s.id] && gone['own|S|' + s.id][2] == null)); if (!day || l.length < d.stops.filter(s => s.bag).length || !l.length || d.date < today || p && (p.at || p.enroute || p.done && p.done.length)) continue;
    const at = day.stops.findIndex(s => s.id === l[l.length - 1].seal || s.k === 'plane'); if (at < 0) continue; const x = { ...day, stops: [...day.stops.slice(0, at), clone(l[l.length - 1]), ...day.stops.slice(at)] }, b = E.block(x, TRIP, l.slice(0, -1), at); if (b) day.stops = b.day.stops; }
}
/* An app update can bring a new plan. Days you have not touched take it; days you changed are left alone and you are asked. */
function adopt(s) {
  const p = s.which === 'own' ? s.alt || (s.alt = suggested()) : s, q = s.which === 'own' ? s : s.alt;
  for (const d of TRIP.days) {
    const i = p.days.findIndex(x => x.id === d.id), h = hash(d);
    if (i < 0) { p.days.push(clone(d)); p.base[d.id] = h; } else if (p.base[d.id] === h) continue;
    else if (hash(p.days[i]) === p.base[d.id]) { p.days[i] = clone(d); p.base[d.id] = h; delete p.newer[d.id]; } else if (hash(p.days[i]) === h) { p.base[d.id] = h; delete p.newer[d.id]; } else p.newer[d.id] = h;
  }
  if (q) bagsIn(q, s.prog); if (q) for (const d of TRIP.days) for (const t of d.stops.filter(P.stays)) { // your own plan follows a booking when its details change
    const h = core(t), was = q.base[t.id], day = q.days.find(x => x.id === d.id), k = day ? day.stops.findIndex(x => x.id === t.id) : -1; if (was === h) continue;
    if (k >= 0 && core(day.stops[k]) === was) { const o = day.stops[k]; day.stops[k] = { ...clone(t), ...(o.auto ? { t: o.t, tm: o.tm, auto: 1 } : {}) }; } q.base[t.id] = h;
  }
  return s;
}
function save() { if (!sim && !store.set('lz.s', S)) toast('This phone is out of space for the app. The last change may not be kept.'); keepPast(); noteSoon(); }
const snap = () => JSON.stringify({ ideas: S.ideas, which: S.which, alt: S.alt, ...Object.fromEntries(PLAN.map(k => [k, S[k]])) });
const runs = () => Object.fromEntries(S.days.map(d => [d.id, E.run(d, TRIP, live(d) || {})]));
/* Every change to the plan goes through here, so it can be undone and so the app can show what moved because of it. */
function mutate(label, fn, o = {}) {
  if (!(o.series && o.series === series && Date.now() - movedAt < 20000)) { movedBase = runs(); undo.push(snap()); if (undo.length > 40) undo.shift(); }
  series = o.series || ''; fn(); save(); const after = runs(); moved = {}; movedAt = Date.now(); movedWho = '';
  if (!o.quiet) for (const d of S.days) { const m = E.moved(movedBase[d.id], after[d.id]); if (Object.keys(m).length) moved[d.id] = m; }
  render(); if (label) toast(label, 'Undo', doUndo);
}
function doUndo() { const u = undo.pop(); if (!u) return; Object.assign(S, JSON.parse(u)); moved = {}; series = ''; save(); render(); toast('Undone'); }
const progFor = date => { const box = sim ? sim.prog : S.prog; return box[date] || (box[date] = { done: [], at: null, last: null, dep: null, log: {} }); };

/* What the engine needs to know about today. */
function live(day) {
  const n = now(); if (!day || n.date !== day.date) return null;
  const p = progFor(day.date); if (!p.seen) seed(day, p, n.min);
  const o = { now: n.min, done: new Set(p.done), at: p.at && day.stops.some(s => s.id === p.at.id) ? p.at : null };
  if (!o.at) {
    const last = p.last && [...day.stops, ...(p.gone || [])].find(s => s.id === p.last);
    o.from = last ? { id: last.id, n: last.n, k: last.k, ll: last.out || last.ll } : day.start;
    const nx = day.stops.find(s => !o.done.has(s.id)); if (p.dep != null) o.enroute = true;
    if (o.enroute && p.toStay) { // heading back to rest: the remaining stops start from the hotel
      const at = !sim && fixOK() && E.city(pos.ll) === day.city ? { id: '_here', n: 'where you are', ll: pos.ll } : o.from; o.home = E.leg(at, { ...day.stay, k: 'bed' }, TRIP, n.min);
      o.lead = at === o.from ? Math.max(0, Math.round(p.dep + o.home.m - n.min)) : o.home.m; o.from = { ...day.stay, k: 'bed' }; return o;
    }
    if (!sim && fixOK() && nx && !nx.fix && !(nx.via && nx.via.from === o.from.id) && E.city(pos.ll) !== 'other' && E.miles(pos.ll, o.from.ll) > .25 && E.miles(pos.ll, nx.ll) > .1) { o.from = { id: '_here', n: 'where you are', ll: pos.ll }; if (o.enroute) { o.eta = n.min + E.leg(o.from, nx, TRIP, n.min).m; o.to = nx.id; } }
    else if (o.enroute && nx) { o.eta = walkEta(nx, n.min) ?? (p.dep + E.leg(o.from, nx, TRIP, p.dep).m); o.to = nx.id; }
  }
  return o;
}
const fixOK = () => pos && Date.now() - pos.t < 90000 && pos.acc < 120;
function walkEta(stop, t) { if (sim || !fixOK()) return null; const d = E.miles(pos.ll, stop.ll); return d < .9 && E.boro(pos.ll) === E.boro(stop.ll) ? t + d * 1.27 * S.set.pace : null; }
/* First look of the day: guess where you are from the clock. */
function seed(day, p, t) {
  p.seen = true; p.log = p.log || {}; const r = E.run(day, TRIP); let k = -1; r.rows.forEach((x, i) => { if (t >= x.start) k = i; }); if (k < 0) return;
  const x = r.rows[k]; p.done = r.rows.slice(0, k).map(z => z.id); r.rows.slice(0, k + 1).forEach(z => p.log[z.id] = [z.start, z.end]);
  if (t < x.end) { p.at = { id: x.id, t: x.start }; p.log[x.id] = [x.start]; } else { p.done.push(x.id); p.last = x.id; p.dep = x.end; }
  p.guess = true; p.out = true;
}
function arrive(id) {
  const d = dayOf(now().date), p = progFor(d.date), i = d.stops.findIndex(s => s.id === id), t = now().min;
  if (p.at && p.at.id !== id) { p.log[p.at.id] = [p.at.t, p.dep != null ? p.dep : t]; }
  p.done = d.stops.slice(0, i).map(s => s.id); p.at = { id, t }; p.log[id] = [t]; p.dep = null; p.last = d.stops[i - 1] ? d.stops[i - 1].id : null; p.guess = false; p.seen = p.out = true; p.home = p.toStay = false;
  save(); render();
}
function depart() {
  const d = dayOf(now().date), p = progFor(d.date), t = now().min;
  if (p.at) { if (!p.done.includes(p.at.id)) p.done.push(p.at.id); p.log[p.at.id] = [p.at.t, t]; p.last = p.at.id; p.at = null; }
  p.dep = t; p.guess = false; p.out = true; p.home = p.toStay = false; save();
}
const goneHome = day => { const p = progFor(day.date), more = day.stops.some(s => !p.done.includes(s.id)); if (p.at) { p.done.push(p.at.id); p.log[p.at.id] = [p.at.t, now().min]; p.at = null; } p.dep = null; p.toStay = false; p.home = !more; if (more) { p.gone = [{ id: day.stay.id, n: day.stay.n, k: 'bed', ll: day.stay.ll }]; p.last = day.stay.id; } save(); };
const withStop = (id, f) => { const d = dayWith(id); if (d) f(d.stops.find(s => s.id === id), d); };
const setDay = d => { const i = S.days.findIndex(x => x.id === d.id); S.days[i] = clone(d); };
function keepCut(list) { for (const s of list) { if (!s || s.fix || s.k === 'wander') continue; const i = S.ideas.find(c => c.id === s.id); if (i) i.no = 1; else if (!S.cut.some(c => c.id === s.id)) S.cut.push(clone(s)); } } // no: you took it off, so it is not planned again until you say so
const plainLen = s => { if (s && s.d0) { s.dur = s.d0; delete s.d0; } return s; }; // the planner may have made a visit longer to use up a wait; d0 is what it was
function toList(list) { // back on the list with whatever you changed about it
  for (const s of list) { if (!s || s.fix || s.k === 'wander') continue; const { auto, no, extra, ...x } = plainLen(clone(s)), i = S.ideas.findIndex(c => c.id === s.id); x.via = null; x.st = 'ok'; if (x.tm !== 'at') { x.t = null; delete x.tm; } if (i >= 0) { if (S.ideas[i].who) x.who = S.ideas[i].who; S.ideas[i] = { ...S.ideas[i], ...x }; delete S.ideas[i].no; } else S.ideas.push(x); S.cut = S.cut.filter(c => c.id !== s.id); }
}
const titleOf = d => { // your own plan names each day after what is on it, unless you named it
  if (!own() || d.named) return d.title; const l = realStops(d).filter(s => s.k !== 'wander'); if (!l.length) return d.title; const top = l.slice().sort((a, b) => b.keep - a.keep || b.dur - a.dur).slice(0, 2).sort((a, b) => l.indexOf(a) - l.indexOf(b)).map(s => s.n);
  return top.length > 1 && top.join(' and ').length <= 40 ? top.join(' and ') : top[0] + (l.length > 1 ? ' and more' : '');
};

/* ---------- small ui ---------- */
// Only touch the page when something really changed, and never while a finger is down, so taps are not lost.
let pressing = false; const drawn = new WeakMap(), put = (el, h) => { if (drawn.get(el) === h && el.firstChild) return false; drawn.set(el, h); el.innerHTML = h; return true; };
addEventListener('pointerdown', () => { pressing = true; }, true); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => setTimeout(() => { pressing = false; }, 60), true);
let toastT;
// A message sits where it covers no button: over the tabs at the bottom, above an open pop-up, or on the map.
function placeToast() {
  const t = $('#toast'), c = t.classList, pic = !$('#viewer').hidden, over = !pic && !$('#sheet').hidden; c.remove('low'); c.toggle('pic', pic); c.toggle('up', over); c.toggle('onmap', !pic && !over && tab === 'go'); c.toggle('lift', !pic && !over && tab === 'plan');
  if (over && !t.hidden && t.getBoundingClientRect().bottom > $('#sheet').getBoundingClientRect().top + 12) { c.remove('up'); c.add('low'); } // no room above a tall pop-up
}
function toast(msg, act, fn) { const t = $('#toast'); t.innerHTML = '<span></span>' + (act ? '<button type="button"></button>' : ''); t.firstChild.textContent = msg; if (act) { t.lastChild.textContent = act; t.lastChild.onclick = () => { t.hidden = true; fn(); }; } t.hidden = false; placeToast(); clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, act ? 7000 : 4000); }
/* Sheets can open on top of each other. Each one knows how to draw itself again, so Back returns to the one before it. */
let sheetBack = null, sheetKey = '', trail = [], redo = null, stepping = false, held = false;
function sheet(html, title, key, again) {
  const el = $('#sheet'), was = !el.hidden, same = was && key && key === sheetKey, top = same ? el.scrollTop : 0, open = same ? $$('#sheet details[open]').map(d => d.id) : [];
  if (!was && !held) trail = []; else if (was && !same && !stepping && redo) { redo.keep = { open: $$('#sheet details[open]').map(d => d.id), top: el.scrollTop }; trail.push(redo); } held = false; redo = again || null;
  if (!was) sheetBack = document.activeElement; sheetKey = key || '';
  el.innerHTML = '<div class="sh">' + (trail.length ? '<button class="x" type="button" data-a="sback" aria-label="Back">' + ic('chevron-left') + '</button>' : '') + '<h2>' + esc(title) + '</h2><button class="x" type="button" data-a="close" aria-label="Close">' + ic('x') + '</button></div>' + html;
  open.forEach(id => { const d = id && document.getElementById(id); if (d) d.open = true; });
  el.setAttribute('aria-label', title); el.hidden = false; $('#shade').hidden = false; el.scrollTop = top; if (!same) $('#toast').hidden = true;
}
function closeSheet() { if (pend) commit(); if (sheetKey === 'job') job++; const wasTour = sheetKey === 'howto'; $('#sheet').hidden = true; $('#shade').hidden = true; placeToast(); sheetKey = ''; trail = []; redo = null; if (sheetBack && sheetBack.isConnected) sheetBack.focus({ preventScroll: true }); if (wasTour) tourOver(); }
// Go back to the sheet underneath, or draw one in its place after a choice has been made.
function stepBack(f) { if (pend) commit(); const g = trail.pop(), was = redo; stepping = true; try { (f || g || closeSheet)(); if (!f && g && g.keep) { g.keep.open.forEach(id => { const d = id && document.getElementById(id); if (d) d.open = true; }); $('#sheet').scrollTop = g.keep.top; } } finally { stepping = false; } // back to where it was, folds and all
  if (redo === was) closeSheet(); }
const backBtn = (a, x = '') => '<button class="bk" type="button" data-a="' + a + '" ' + x + '>' + ic('chevron-left') + 'Back</button>';
const chipset = (vals, cur, a, fmt = E.span, extra = '') => '<div class="chips">' + vals.map(v => '<button type="button" data-a="' + a + '" data-v="' + v + '" ' + extra + ' aria-pressed="' + (v === cur) + '">' + esc(fmt(v)) + '</button>').join('') + '</div>';
const btn = (a, t, x = '', c = 'big') => '<button class="btn ' + c + '" type="button" data-a="' + a + '" ' + x + '>' + t + '</button>';
const wxOf = day => wx && wx[day.date];
const snowDay = day => { const w = wxOf(day); return !!(w && w.snow && w.p >= 25); }; // flakes over a day's picture mean snow is in its forecast
const wxIcon = day => { const w = wxOf(day); return !w || w.p < 25 ? 'cloud-sun' : w.snow ? 'cloud-snow' : 'cloud-rain'; };
const wxText = day => { const w = wxOf(day); return w ? w.hi + '°\u00a0/\u00a0' + w.lo + '°' + (w.p >= 25 ? ', ' + w.p + '%\u00a0' + (w.snow ? 'snow' : 'rain') : '') : ''; };
const moreBtn = '<button class="mb" type="button" data-a="tab" data-t="trip" aria-label="More: bookings, help and settings">' + ic('ellipsis') + 'More</button>';
const topBar = h => '<header class="tb"><div class="wrap"><div class="in">' + h + '</div></div></header>';
/* The tiled wall at the top of a page. */
const wall = (c, h1, say, pic, under = '', falls = false) => '<div class="sign c' + c + '"><div class="wrap"><div class="plate"><div class="ttl"><div><h1>' + esc(h1) + '</h1>' + (say ? '<p>' + say + '</p>' : '') + '</div>' + plaque(pic, c, falls) + '</div>' + under + '</div></div></div>';
const fact = (i, t) => '<li>' + ic(i) + '<span>' + t + '</span></li>';
const card = (i, h, body) => '<div class="sug"><div class="hd2"><i>' + ic(i) + '</i><h3>' + h + '</h3></div>' + body + '</div>';
const tag = (d, t) => '<em class="tag c' + cOf(d) + '">' + esc(t) + '</em>';

/* ---------- directions, drawn as a strip map ---------- */
const bulSet = (L, C, cls = '') => L.map((l, i) => '<em class="bul ' + cls + (l.length > 1 ? ' wide' : '') + '" style="background:#' + C[i][0] + ';color:#' + C[i][1] + '">' + esc(l) + '</em>').join('');
const bul = (s, cls) => bulSet(s.L, s.C, cls);
const dirOf = s => s.dir ? (/^(Uptown|Downtown)/.test(s.dir) ? s.dir : 'To ' + s.dir) : s.head && s.head.length ? 'Toward ' + s.head[0] : '';
const stopsWord = n => n === 1 ? 'one stop' : n + ' stops';
// "[D] trains" in an official notice becomes a proper bullet
const mtaText = t => esc(t).replace(/\[accessibility icon\]/gi, '').replace(/\[([A-Z0-9]{1,3})\]/g, (m, r) => { const c = X.color(r); return c ? bulSet([X.show(r)], [c]) : m; });
const legNotices = (leg, day, t) => { const out = []; if (!leg || !day) return out; for (const s of leg.segs) { if (s.r) { out.push(...V.notices(s, day.date, t)); } t += (s.wait || 0) + (s.m || 0); } const seen = new Set(); return out.filter(a => !seen.has(a.id) && seen.add(a.id)).sort((a, b) => b.bad - a.bad); };
function segRows(leg, full) {
  if (!leg) return ''; const solo = leg.segs.length === 1, S1 = (c, h, st = '') => '<span class="sg ' + c + '"' + st + '><i></i><span>' + h + '</span></span>';
  return leg.segs.map((s, i) => {
    if (s.r) return S1('r', '<span class="hd' + (s.L.length > 2 ? ' many' : '') + '"><span class="bs">' + bul(s) + '</span><span>' + esc(dirOf(s)) + '</span></span><small>' + (s.n ? esc(stopsWord(s.n).replace(/^./, c => c.toUpperCase())) + (full ? ', about ' + E.span(s.m) + '. Get off at <b>' + esc(s.to[0]) + '</b>' : ', off at <b>' + esc(s.to[0]) + '</b>') : 'To ' + esc(s.to[0]) + (full ? ', about ' + E.span(s.m) + '. ' + esc(s.txt || '') : '')) + '</small>' +
      (s.exp && s.exp.length ? '<small>Skip the express, shown as a diamond</small>' : '') + (full && s.not && s.not.length ? '<small>The ' + esc(X.and(s.not, 'and')) + ' use the same platform and go somewhere else</small>' : '') + (full && s.wait && s.n ? '<small>One comes about every ' + E.span(Math.max(2, s.wait * 2)) + '</small>' : ''), ' style="--lc:#' + s.line + '"');
    if (s.x) return S1('x', 'Change trains' + (s.same ? ' here' : ', follow the signs'));
    if (s.i) return S1('w n', esc(s.i) + '<small>About ' + E.span(s.m) + '</small>');
    if (s.c) return S1('c', esc(s.c) + '<small>About ' + E.span(leg.own ? leg.m : s.m) + (full && s.txt ? '. ' + esc(s.txt) : '') + '</small>');
    if (s.w) return S1('w', 'Walk ' + (solo ? E.span(leg.m) : E.span(s.m)) + (solo ? s.mi >= .15 ? ', ' + s.mi.toFixed(1) + ' miles' : '' : i === leg.segs.length - 1 ? '' : ' to ' + esc(noStn(s.w[0]))));
    return '';
  }).join('') || '<span class="sg w"><i></i><span>' + (leg.m > 1 ? 'About ' + E.span(leg.m) : 'Right there') + '</span></span>';
}
/* The same directions in short, for the plan: which train, where from, where to. */
function segShort(leg) {
  const rides = leg.segs.filter(s => s.r), w = leg.segs[0] || {}; if (!rides.length) return leg.segs.length === 1 && (w.w || w.c) ? '<span class="sg ' + (w.w ? 'w' : 'c') + '"><i></i><span>' + (w.w ? 'Walk' + (w.mi >= .15 ? ' ' + w.mi.toFixed(1) + (w.mi.toFixed(1) === '1.0' ? ' mile' : ' miles') : '') : esc(w.c)) + '</span></span>' : segRows(leg); const feet = leg.segs.reduce((n, s) => n + (s.w ? s.m : 0), 0);
  return rides.map((s, i) => '<span class="sg r" style="--lc:#' + s.line + '"><i></i><span><span class="hd' + (s.L.length > 2 ? ' many' : '') + '"><span class="bs">' + bul(s) + '</span><span>to <b>' + esc(noStn(s.to[0])) + '</b></span></span>' + (i ? '' : '<small>From ' + esc(noStn(s.from[0])) + '</small>') + (i === rides.length - 1 && feet >= 1.5 ? '<small>' + E.span(feet) + ' walking</small>' : '') + '</span></span>').join('');
}
const noticeHTML = (list, max) => list.slice(0, max || 9).map(a => '<span class="note">' + (a.bad ? '<b>Check this one.</b> ' : '') + mtaText(a.h) + '</span>').join('');
const an = m => (/^(8|11|18)\b/.test(E.span(m)) || /^8\d/.test(E.span(m)) ? 'an ' : 'a ') + E.span(m);
const legWord = l => !l ? '' : ({ walk: an(l.m) + ' walk', train: E.span(l.m) + ' by train', car: E.span(l.m) + ' by car', far: E.span(l.m) + ' or more' })[l.mode] || E.span(l.m);
const legAway = l => !l ? '' : l.mode === 'walk' ? an(l.m) + ' walk away' : E.span(l.m) + ' away' + ({ train: ' by train', car: ' by car' }[l.mode] || '');
const hasTrip = l => l && (l.m > 1 || l.segs.length > 1);

/* ---------- fixes ---------- */
let fixes = [];
function fixCard(day, o) {
  const r = E.run(day, TRIP, o || {}); if (!r.issues.length || o && !r.rows.some(x => !x.here)) return ''; // nothing left today to change
  const others = S.days.filter(d => d.id !== day.id && d.city === day.city && d.date > now().date).map(d => ({ day: d }));
  fixes = E.solve(day, TRIP, o || {}, others).map(f => ({ ...f, dayId: day.id }));
  return '<div class="fix"><h2>' + ic('triangle-alert') + 'Something has to give</h2><p>' + esc(E.issueText(r.issues[0], day)) + (r.issues.length > 1 ? ' ' + (r.issues.length - 1) + ' more after that.' : '') + '</p>' +
    (fixes.length ? '<p>' + (fixes[0].clean ? 'Any one of these keeps the rest intact:' : 'Nothing saves all of it. These help most:') + '</p>' + fixes.map((f, i) => '<button class="opt" type="button" data-a="fix" data-i="' + i + '"><b>' + esc(f.label) + '</b><span>' + esc(f.detail) + '</span></button>').join('')
      : '<p>Cutting stops will not fix this one. Go now, take a car, and call ahead if it is a booking.</p>') + '</div>';
}
const past = s => s.replace(/^Skip/, 'Skipped').replace(/^Move/, 'Moved').replace(/^Shorten/, 'Shortened').replace(/^Trim/, 'Trimmed').replace(/^Head out/, 'Heading out').replace(/^Stay out/, 'Staying out').replace(/^Take/, 'Taking').replace(/^Go/, 'Going').replace(/^Swap/, 'Swapped');
function applyFix(i) {
  const f = fixes[i]; if (!f) return;
  mutate(past(f.label), () => { if (f.skip) keepCut(f.skip.map(id => dayById(f.dayId).stops.find(s => s.id === id))); setDay(f.day); if (f.other) setDay(f.other); });
}

/* ---------- TODAY ---------- */
const spareOf = m => m >= 10;
const hardStart = d => d.stops.slice(0, 3).some(s => s.fix);
function carStrip(day, r, o) { // the day as the strip above a subway door
  const nextI = day.stops.findIndex(s => !o.done.has(s.id)), real = realStops(day), dn = real.filter(s => o.done.has(s.id)).length; let h = '';
  day.stops.forEach((s, i) => { const d = o.done.has(s.id), here = o.at && o.at.id === s.id; h += '<s class="' + (d || here ? 'done' : '') + (o.enroute && i === nextI ? ' on' : '') + '"></s><i class="' + (real.includes(s) ? '' : 'sm ') + (d ? 'done' : here ? 'here' : '') + '"></i>'; });
  h += '<s class="' + (o.enroute && nextI < 0 ? 'on' : '') + '"></s>';
  return '<div class="car" aria-hidden="true">' + h + '</div><div class="carl"><span>' + (dn ? dn + ' of ' + plural(real.length, 'stop') + ' done' : real.length ? plural(real.length, 'stop') + ' today' : 'Bookings only today') + '</span><span>' + (r.back ? 'Back ' + E.clock(r.back.t) : '') + '</span></div>';
}
function shootCard(s) { // nudge to add a photo and a note, only until there is one
  const j = S.j[s.id], has = photos.some(p => p.stop === s.id); if (has && j) return '';
  return '<div class="blk"><button class="shoot" type="button" data-a="write" data-id="' + esc(s.id) + '"><i>' + ic('camera') + '</i><span><b>' + (has ? 'Write a note about ' : 'Photo and note for ') + esc(s.n) + '</b><small>It goes in your Journal.</small></span></button></div>';
}
function renderToday() {
  const el = $('#v-today'), n = now(), day = dayOf(n.date); if (!day) return renderOff(el, n);
  const o = live(day), p = progFor(day.date), r = E.run(day, TRIP, o), top = el.scrollTop;
  if (!p.out && !o.at && !o.enroute && !p.done.length && !hardStart(day) && n.min < 900) return renderMorning(el, day, n);
  const cur = o.at && day.stops.find(s => s.id === o.at.id), left = r.rows.filter(x => !x.here), nx = left[0], bad = r.issues.length > 0 && !!nx;
  const slack = bad ? 0 : E.slack(day, TRIP, o), brk = !bad && slack < 720 ? E.breaks(day, TRIP, o, slack) : null;
  let cls = bad ? 'late' : '', big = '', h1, sub = '', btns = '', legCard = '', leaveIn = 0;
  const num = (a, b) => '<div class="num">' + a + '<small>' + b + '</small></div>', atGate = nx && nx.s.fix && !hasTrip(nx.leg);
  if (o.home) {
    big = num(Math.max(1, o.lead), 'min to go'); h1 = 'Heading back to ' + day.stay.n; sub = nx ? 'The rest of the day waits for you there.' : '';
    btns = btn('home', 'We are back') + btn('navstay', 'Directions', '', 'line'); legCard = '<div class="blk"><h2>The way back</h2><div class="segs" style="margin-top:8px">' + segRows(o.home) + '</div></div>';
  } else if (!day.stops.length) {
    h1 = 'Nothing planned for today'; sub = waiting().length ? 'There are places waiting on your list.' : 'Go where you like. Add things as you find them.'; btns = btn('tab', waiting().length ? 'Open the list' : 'Look at the plan', 'data-t="' + (waiting().length ? 'ideas' : 'plan') + '"');
  } else if (!nx) {
    const away = r.back && hasTrip(r.back.leg) && !p.home;
    h1 = p.home ? 'That was ' + day.name : cur ? 'Last stop: ' + cur.n : 'That is everything for today';
    sub = p.home ? 'You are back at ' + day.stay.n + '. ' + (photos.some(q => q.day === day.id) ? plural(photos.filter(q => q.day === day.id).length, 'photo') + ' in the journal so far.' : 'Add a few photos while the day is fresh.') : away ? day.stay.n + ' is ' + legAway(r.back.leg) + '.' : '';
    btns = away ? btn('navstay', 'Take us back') : btn('tab', 'Open the journal', 'data-t="journal"');
    if (away) legCard = '<div class="blk"><h2>Back to ' + esc(day.stay.n) + '</h2><div class="segs" style="margin-top:8px">' + segRows(r.back.leg) + '</div></div>';
  } else if (o.enroute) {
    const eta = Math.max(1, Math.round(nx.arr - n.min));
    big = num(eta, 'min to go'); h1 = 'On the way to ' + inWords(nx.s);
    sub = nx.s.fix ? 'Leaves at ' + E.clock(nx.s.t) + '.' : nx.s.tm === 'at' ? 'Booked for ' + E.clock(nx.s.t) + '. You should get there about ' + E.clock(nx.arr) + '.' : 'You should get there about ' + E.clock(nx.arr) + '.' + (nx.s.slots ? ' ' + nx.s.sw.replace(/^./, c => c.toUpperCase()) + ' at ' + E.clock(nx.start) + '.' : '');
    btns = btn('arrive', 'We are here', 'data-id="' + esc(nx.id) + '"') + btn('godir', 'Directions', 'data-id="' + esc(nx.id) + '"', 'line');
  } else {
    const leave = nx.s.fix && atGate ? nx.s.t - (nx.s.by || 0) : nx.leave, go = Math.floor(leave - n.min + .01); leaveIn = go;
    if (cur && cur.fix) {
      const e = Math.max(0, Math.round(Math.max(o.at.t, cur.t) + cur.dur - n.min)); big = e > 90 ? num(Math.floor(e / 60), 'h ' + e % 60 + ' min left') : num(e, 'min left'); h1 = cur.n; sub = 'Next is ' + inWords(nx.s) + ', ' + legWord(nx.leg) + ' from there.'; btns = btn('go', 'We have arrived', 'data-id="' + esc(nx.id) + '"');
    } else {
      const rest = !cur && p.last === day.stay.id && !bad && spareOf(slack) && go <= 10;
      if (go <= 10 && !bad && !rest) cls = 'soon';
      big = go > 0 ? go >= 100 ? num(Math.floor(go / 60), 'h ' + (go % 60 ? go % 60 + ' min' : '')) : num(go, 'min') : '<div class="num">Go</div>';
      h1 = go > 0 ? 'until you leave for ' + inWords(nx.s) : 'Time to head to ' + inWords(nx.s);
      const why = nx.why === 'slot' ? ' That gets you the ' + E.clock(nx.start) + ' ' + nx.s.sw + '.' : nx.why === 'booked' ? ' Booked for ' + E.clock(nx.s.t) + '.' : nx.why === 'opens' ? ' It opens at ' + E.clock(nx.start) + '.' : '';
      sub = (go > 0 ? 'Leave at ' + E.clock(leave) + '. ' : '') + (hasTrip(nx.leg) ? 'It is ' + legWord(nx.leg) + '.' : '') + why;
      if (rest) { big = slack >= 720 ? '' : slack >= 60 ? num(Math.floor(slack / 60), 'h' + (slack % 60 ? ' ' + slack % 60 + ' min' : '')) : num(slack, 'min'); h1 = slack >= 720 ? 'Rest as long as you like' : 'you can rest and still make it all'; sub = 'Next is ' + inWords(nx.s) + ', ' + legWord(nx.leg) + '.'; }
      if (atGate) { const gate = nx.s.k === 'plane'; h1 = go > 0 ? 'until you should be at the ' + (gate ? 'gate' : 'track') : 'Be at the ' + (gate ? 'gate' : 'track'); sub = nx.s.n + ' leaves at ' + E.clock(nx.s.t) + '.'; }
      if (bad && !r.issues.some(x => x.type === 'miss')) { big = ''; h1 = 'You are running over'; sub = E.issueText(r.issues[0], day) + ' Pick a fix below.'; }
      btns = (atGate ? btn('arrive', 'We are on board', 'data-id="' + esc(nx.id) + '"') : btn('go', 'Go to ' + esc(inWords(nx.s)), 'data-id="' + esc(nx.id) + '"') + (cur && !rest && go <= 30 ? btn('stay', ic('plus') + 'Stay 15 min longer', 'data-id="' + esc(cur.id) + '"', 'line wide') : ''));
    }
  }
  if (nx && !o.home && hasTrip(nx.leg)) legCard = '<div class="blk"><h2>' + (o.enroute ? 'The way there' : 'Getting to ' + esc(inWords(nx.s))) + '</h2><button class="segs" type="button" data-a="leg" data-id="' + esc(nx.id) + '" style="margin-top:8px;display:block;width:100%">' + segRows(nx.leg) + '</button>' + noticeHTML(legNotices(nx.leg, day, Math.max(n.min, nx.leave)), 2) + '</div>';
  const latest = (o.at ? r.rows[0].end : Math.max(n.min, r.t0)) + slack, spare = latest - n.min;
  const more = '<div class="rowb" style="margin-top:14px">' + btn('found', ic('sparkles') + 'We are stopping here', '', 'soft') + btn('add', ic('plus') + 'Add a stop', 'data-d="' + day.id + '"', 'soft') + '</div>';
  const wander = !nx && !p.home && !o.home && day.stay.id !== 'home' ? '<div class="blk"><h2>Still going?</h2>' + more + '</div>' : bad || !nx || o.home || atGate || (cur && cur.fix) ? '' : '<div class="blk"><div class="amt"><b>' + (slack >= 720 ? 'No rush' : spare < 5 ? 'No time to spare' : E.span(spare)) + '</b><span class="mute">' + (o.enroute ? 'for detours on the way' : slack >= 720 || spare < 5 ? '' : 'to spare') + '</span></div><p style="margin-top:8px">' + esc(slack >= 720 ? 'Nothing left today is time sensitive.' : brk ? E.breakText(brk, day, latest) : '') + '</p>' + more + '</div>';
  const last = cur && !cur.fix ? cur : p.last && day.stops.find(s => s.id === p.last && !s.fix && s.k !== 'plane');
  put(el, dayBar(day, n) + '<div class="field c' + cOf(day) + ' ' + cls + '">' + (cls === 'soon' ? '<div class="edge10">' + ic('clock-alert') + (leaveIn > 0 ? 'Nearly time to go' : 'Time to go') + '</div>' : cls === 'late' ? '<div class="edge10">' + ic('triangle-alert') + 'Needs a fix</div>' : '') + '<div class="wrap"><div class="plate"><div class="ttl"><div>' + (big || '<h1 style="margin-top:8px">' + esc(h1) + '</h1>') + '</div>' + plaque(picOf(day), cOf(day), snowDay(day)) + '</div>' + (big ? '<h1>' + esc(h1) + '</h1>' : '') + '<p class="sub">' + esc(sub) + '</p><div class="rowb">' + btns + '</div>' + (day.stops.length ? carStrip(day, r, o) : '') + '</div></div></div><div class="wrap">' +
    (bad ? fixCard(day, o) : '') + (p.guess ? '<div class="blk"><p>I guessed where you are from the time. <button class="link" type="button" data-a="where">Not right?</button></p></div>' : '') + legCard + (cur && cur.pts && nx ? '<div class="blk"><button class="shoot" type="button" data-a="tour" data-id="' + esc(cur.id) + '"><i>' + ic('footprints') + '</i><span><b>A walk through ' + esc(cur.n) + '</b><small>' + plural(cur.pts.length, 'spot') + ' worth seeing, in a good order.</small></span></button></div>' : '') + (last ? shootCard(last) : '') + wander +
    (left.length > (o.home ? 0 : 1) ? '<div class="blk"><h2>After that</h2><ul class="next">' + left.slice(o.home ? 0 : 1, 5).map(x => '<li><button type="button" data-a="stop" data-id="' + esc(x.s.id) + '"><time>' + E.clock(x.start) + '</time><span><b>' + esc(x.s.n) + '</b><small>' + esc(cap([hasTrip(x.leg) ? legWord(x.leg) : '', x.s.cash ? 'bring cash' : ''].filter(Boolean).join(', '))) + '</small></span>' + ic('chevron-right') + '</button></li>').join('') + '</ul></div>' : !left.length ? tomorrow(day) : '') +
    '<div class="blk">' + (nx && !o.home && p.last !== day.stay.id && day.stay.id !== 'home' && !(cur && cur.fix) && (o.at || o.done.size) && !left.some(x => x.s.id === day.stay.id) ? btn('homenow', ic('bed-double') + 'Back to ' + esc(day.stay.n) + ' now', '', 'soft') : '') + '<div class="rowb">' + (p.guess ? '' : '<button class="link" type="button" data-a="where">Change where we are</button>') + (!o.at && !o.enroute && !p.done.length ? '<button class="link" type="button" data-a="remorning">Change when we head out</button>' : '') + '</div></div></div>');
  el.scrollTop = top; if (nx && !o.home && p.last !== day.stay.id) nudge(day, r, o, nx);
}
const dayBar = (day, n) => topBar('<b>' + day.name.slice(0, 3) + ' ' + E.clock(n.min) + '</b><span class="wx">' + esc(wxText(day)) + '</span>' + moreBtn);
function renderMorning(el, day, n) {
  const first = E.run(day, TRIP).rows[0], opts = outOptions(day, n.min), top = el.scrollTop;
  put(el, dayBar(day, n) + '<div class="field c' + cOf(day) + '"><div class="wrap"><div class="plate"><div class="ttl"><h1 style="font-size:37px;margin-top:6px">' + esc(titleOf(day)) + '</h1>' + plaque(picOf(day), cOf(day), snowDay(day)) + '</div><p class="sub">' + (first ? 'First up: ' + esc(first.s.n) + (hasTrip(first.leg) ? ', ' + legAway(first.leg) : '') + '.' : 'Nothing is planned yet.') + '</p></div></div></div><div class="wrap"><div class="blk"><h2>When are you heading out?</h2><p class="mute">Pick a time and the day adjusts to it.</p><div class="outs" style="margin-top:12px">' +
    opts.map(x => '<button type="button" data-a="out" data-v="' + x.t + '" class="' + (x.ok ? '' : 'no') + '"><b>' + (x.t - n.min < 5 ? 'Now' : E.clock(x.t)) + '</b><span>' + ic(x.ok ? 'check' : 'triangle-alert') + '<span>' + esc(x.txt) + '</span></span>' + ic('chevron-right') + '</button>').join('') + '</div></div><div class="blk">' + btn('tab', 'Look at the whole day', 'data-t="plan"', 'soft') + '</div></div>');
  el.scrollTop = top;
}
function outOptions(day, t) {
  const first = Math.max(420, Math.ceil(t / 5) * 5), set = new Set([first]); if (day.go >= t) set.add(day.go);
  for (let q = Math.ceil((first + 10) / 30) * 30; set.size < 7 && q <= 810; q += 30) set.add(q);
  const others = S.days.filter(d => d.id !== day.id && d.city === day.city && d.date > day.date).map(d => ({ day: d }));
  return [...set].sort((a, b) => a - b).map(go => {
    const d = { ...day, go }, r = E.run(d, TRIP, {}); if (!r.issues.length) { const s = E.slack(d, TRIP, {}); return { t: go, ok: 1, txt: 'Everything fits' + (s >= 240 ? ', with hours to spare' : s >= 10 ? ', ' + E.span(s) + ' to spare' : ', just') }; }
    const f = E.solve(d, TRIP, { noEarly: true }, others)[0]; return { t: go, ok: 0, txt: f ? f.label : E.issueText(r.issues[0], d) };
  });
}
function tomorrow(day) { const d = S.days[S.days.indexOf(day) + 1]; if (!d) return ''; const x = E.run(d, TRIP).rows[0]; return '<div class="blk"><h2>Tomorrow, out the door at ' + E.clock(d.go) + '</h2><p>' + (x ? 'First up: ' + esc(x.s.n) + '. ' : '') + esc(wxText(d)) + '</p></div>'; }
const dayBuls = r => { const m = new Map(); for (const x of [...r.rows, r.back || {}]) for (const s of (x.leg || { segs: [] }).segs) if (s.r) s.L.forEach((l, i) => m.set(l + s.C[i][0], [l, s.C[i]])); const v = [...m.values()]; return bulSet(v.map(x => x[0]), v.map(x => x[1])); };
const realStops = d => d.stops.filter(s => !s.fix && !s.flex && s.k !== 'bed' && s.k !== 'plane' && s.k !== 'train');
function renderOff(el, n) {
  const first = S.days[0], last = S.days[S.days.length - 1], top = el.scrollTop, bar = topBar('<b>' + esc(TRIP.title) + '</b>' + moreBtn);
  if (n.date > last.date) {
    put(el, bar + '<div class="field c0"><div class="wrap"><div class="plate"><div class="ttl"><h1 style="font-size:46px">You made it home</h1>' + plaque('home') + '</div><p class="sub">' + (photos.length ? plural(photos.length, 'photo') + ' in the journal. ' : '') + 'The plan stays here if you want to look back.</p><div class="rowb">' + btn('tab', 'Open the journal', 'data-t="journal"') + '</div></div></div></div><div class="wrap"><div class="blk"><h2>Your five days</h2>' + S.days.map(dayRow).join('') + '</div></div>'); return;
  }
  const d = daysUntil(n.date, first.date), open = TRIP.todo.filter(t => !S.todo[t[0]]).length, fly = first.stops.find(s => s.fix);
  put(el, bar + '<div class="field c0 home0"><div class="wrap"><div class="plate"><div class="num">' + d + '<small>' + (d === 1 ? 'day' : 'days') + '</small></div><h1>until you fly</h1><p class="sub">' + esc(longDate(first)) + '. Leave home at ' + E.clock(first.go) + (fly ? ' for the ' + E.clock(fly.t) + ' flight.' : '.') + '</p><div class="rowb">' + btn('tab', 'Open the plan', 'data-t="plan"') + btn('howto', 'How it works', '', 'line big') + '</div></div>' + globe('trip', 624, 204, 'pano') + '</div></div><div class="wrap">' +
    installHint() +
    '<div class="blk"><h2>Your ' + (NUMS[S.days.length] || S.days.length) + ' days</h2><p class="mute">Each day has its own color, everywhere in the app.</p>' + S.days.map(dayRow).join('') + '</div>' +
    '<div class="blk"><h2>' + (open ? (open === 1 ? 'One thing' : open + ' things') + ' to settle before you go' : 'All set before you go') + '</h2><div style="margin-top:12px">' + todoHTML() + '</div></div></div>'); el.scrollTop = top;
}
const NUMS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
/* A day in a list, with its color. */
function dayRow(x) {
  const q = E.run(x, TRIP), k = realStops(x).length;
  return '<button class="dayr" type="button" data-a="openday" data-d="' + x.id + '"><span class="dt c' + cOf(x) + '">' + x.name.slice(0, 3) + '<b>' + parts(x)[2] + '</b></span><span><b>' + esc(titleOf(x)) + '</b><small>' + (k ? plural(k, 'stop') : x.stops.length ? 'Only your bookings' : 'Nothing planned yet') + (x.stops.length ? ', ' + E.clock(x.go) + ' to ' + E.clock(q.back.t) : '') + '</small>' + (wxText(x) ? '<small>' + esc(wxText(x)) + '</small>' : '') + (q.issues.length ? '<small class="no">' + esc(E.issueText(q.issues[0], x)) + '</small>' : '') + '</span>' + ic('chevron-right') + '</button>';
}
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, iOS = /iPhone|iPad/.test(navigator.userAgent);
const installHint = () => HOSTED && iOS && !standalone() ? card('smartphone', 'Put this on your Home Screen', '<p>You are in Safari. Tap the three dots beside the address bar, then Share, then Add to Home Screen, and use it from there. It opens full screen and works without a signal. What you change here in Safari does not carry over.</p>') : '';
const todoHTML = () => TRIP.todo.map(t => '<button class="chk" type="button" role="checkbox" aria-checked="' + !!S.todo[t[0]] + '" data-a="todo" data-id="' + t[0] + '"><i>' + ic('check') + '</i><span>' + esc(t[1]) + '</span></button>').join('');
/* A sound and a line of speech when it is time to move. Only works while the app is open. */
function nudge(day, r, o, nx) {
  if (o.enroute || (o.at && r.rows[0].s.fix)) return; const go = nx.leave - o.now, k = go <= 0 ? 'go' : go <= 10 ? 'ten' : '', key = k && day.id + nx.id + k; if (!key || key === lastNudge) return; lastNudge = key;
  beep(); say(k === 'go' ? 'Time to head to ' + inWords(nx.s) : 'Leave for ' + inWords(nx.s) + ' in ' + plural(Math.max(1, Math.round(go)), 'minute'));
}

const winterEnd = day => snowy() ? '<div class="scene">' + globe('end' + cOf(day), 360, 156) + '</div>' : '<div style="height:26px"></div>'; // a small scene at the end of the day
/* ---------- PLAN ---------- */
function dayPicker(cur, act) { // each day in its own color; the open one joins the wall below
  const t = now().date;
  return '<header class="tb day c' + cOf(dayById(cur)) + '"><div class="wrap"><div class="days" style="--nd:' + S.days.length + '">' + S.days.map(d => { const bad = act === 'day' && E.run(d, TRIP, live(d) || {}).issues.length; return '<button class="d c' + cOf(d) + (bad ? ' bad' : '') + '" type="button" data-a="' + act + '" data-d="' + d.id + '" aria-pressed="' + (d.id === cur) + '" aria-label="' + longDate(d) + (bad ? ', needs a fix' : '') + '">' + (d.date === t ? 'Today' : d.name.slice(0, 3)) + '<b>' + parts(d)[2] + '</b></button>'; }).join('') + moreBtn + '</div></div></header>';
}
const thumbs = id => photos.filter(p => p.stop === id);
function stopRow(day, x, st, issues, o) {
  const s = x.s, lock = s.keep >= 3, is = issues.find(q => q.id === s.id), was = !st && moved[day.id] && moved[day.id][s.id], j = S.j[s.id], ph = thumbs(s.id), sw = s.sw || '';
  const len = x.end - x.start, dest = s.fix || (s.k === 'train' && s.out);
  const meta = st ? '' : [dest && s.to ? 'Gets to ' + s.to + ' at ' + E.clock(x.end) : s.flex ? 'Until ' + E.clock(x.end) : E.span(len) + ', until ' + E.clock(x.end)].join('');
  const flags = st ? [] : [x.here && x.why === 'slot' ? cap(sw) + ' at ' + E.clock(x.start) : '', !x.here && x.why === 'slot' && x.wait >= 5 && x.wait < 25 ? x.wait + ' min wait for the ' + sw : '', x.why === 'booked' || s.tm === 'at' ? 'Booked for ' + E.clock(s.t) : '', !x.here && x.why === 'opens' && x.wait >= 5 && x.wait < 25 ? 'Opens ' + E.clock(x.start) + ', you are ' + x.wait + ' min early' : '', s.cash ? 'Cash only' : '', s.unsure ? 'Hours not confirmed' : '', x.trimmed ? 'Closes at ' + E.clock(x.end) : '', x.dark ? 'After dark by then' : ''].filter(Boolean).join('. ');
  return '<li class="st ' + [s.fix ? 'fixd' : '', st || '', x.here ? 'here' : '', is ? 'bad' : ''].join(' ') + '" data-id="' + esc(s.id) + '">' + (st ? tHTML(x.start) : '<button class="tm" type="button" data-a="stopwhen" data-id="' + esc(s.id) + '" aria-label="' + E.clock(x.here && !s.fix ? x.arr : x.start) + ', change the time">' + tHTML(x.here && !s.fix ? x.arr : x.start) + '</button>') + '<span class="dot">' + ic(st ? 'check' : is ? 'triangle-alert' : icOf(s)) + '</span><button class="b" type="button" data-a="stop" data-id="' + esc(s.id) + '"><b>' + esc(s.n) + '</b>' + (x.here ? '<small class="was">You are here</small>' : '') + (meta ? '<small>' + esc(meta) + '</small>' : '') + (is ? '<small class="why">' + esc(E.issueText(is, day)) + '</small>' : '') + (was != null && was !== false && was !== undefined ? '<small class="was">Was ' + E.clock(was) + '</small>' : '') + (flags ? '<small>' + esc(flags) + '</small>' : '') + (j ? '<small class="ln">' + esc(j) + '</small>' : '') + (ph.length ? '<span class="ths">' + ph.slice(0, 4).map(p => '<img alt="" src="' + J.thumb(p.id) + '">').join('') + '</span>' : '') + '</button>' +
    (lock || st || x.here ? '' : '<span class="grip" data-id="' + esc(s.id) + '" aria-hidden="true">' + ic('grip-vertical') + '</span>') + '</li>';
}
function legRow(day, leg, o) { // o: {to id, by leave-by time, at when you set off, label, next}
  if (!hasTrip(leg)) return ''; const bad = legNotices(leg, day, o.at);
  return '<li class="lg"><button class="way1" type="button" data-a="leg" data-id="' + esc(o.to) + '" data-d="' + day.id + '" aria-label="How to get to ' + esc(o.label) + '"><span class="t">' + E.span(leg.m) + '</span><span class="segs">' + (o.by ? '<span class="sg w"><i></i><span><b>Leave by ' + E.clock(o.by) + '</b></span></span>' : '') + (o.next && leg.segs.length > 1 ? segRows(leg) : segShort(leg)) + (bad.length ? '<span class="sg w"><i></i><span>' + noticeHTML(bad, 1) + '</span></span>' : '') + '</span></button>' + (o.next ? '<button class="goto now" type="button" data-a="goleg" data-id="' + esc(o.to) + '" data-d="' + day.id + '" aria-label="Directions to ' + esc(o.label) + '">Go</button>' : '') + '</li>';
}
const gapRow = (day, i, mins) => '<li><button class="gap" type="button" data-a="addat" data-d="' + day.id + '" data-i="' + i + '"><b></b><i></i><span><span>' + E.span(mins) + ' free</span><em>' + ic('plus') + 'Add</em></span></button></li>';
let showDone = false;
function renderPlan() {
  const el = $('#v-plan'), n = now(); if (!planDay || !dayById(planDay)) planDay = (dayOf(n.date) || S.days[0]).id;
  const day = dayById(planDay), o = live(day), r = E.run(day, TRIP, o || {}), p = o ? progFor(day.date) : null, top = el.scrollTop, c = TRIP.wx[day.city], sun = E.sun(day.date, c);
  const doneRows = o ? day.stops.filter(s => o.done.has(s.id)).map(s => { const g = p.log[s.id] || []; return { s, id: s.id, start: g[0] || s.t || day.go, end: g[1] || g[0] || 0 }; }) : [];
  const some = realStops(day).length, facts = [some ? fact('map-pin', plural(some, 'stop')) : fact('calendar-days', day.stops.length ? 'Only your bookings' : 'Nothing planned yet'), some ? fact('footprints', r.walk.toFixed(1) + ' miles on foot') : '', r.open >= 30 ? fact('clock', E.span(r.open) + ' free') : '', some && !o && noMeal(day, r) ? fact('utensils', noMeal(day, r)) : '', wxText(day) ? fact(wxIcon(day), esc(wxText(day))) : ''].join('');
  const sugs = TRIP.suggest.filter(s => s.day === day.id && (!own() || s.type === 'trains') && !S.off[s.id] && sugOK(s)), twin = S.days.find(d => d.id !== day.id && d.wx && day.wx), w = wxOf(day), w2 = twin && wxOf(twin), wet = twin && w && w2 && w.p >= 50 && w2.p <= w.p - 20 && !(o && p.out) && (!own() || free(day).some(s => s.light));
  const movedN = Object.keys(moved[day.id] || {}).filter(k => k !== '_back').length;
  let li = '', sunset = false; const started = !!(o && (o.at || o.enroute || o.done.size)), dayBegan = doneRows.length ? doneRows[0].start : r.rows.length && r.rows[0].here ? r.rows[0].arr : r.t0;
  if (!started) li += '<li class="edge top">'  + tHTML(o ? Math.max(day.go, o.now) : day.go) + '<span class="dot">' + ic(day.start.id === 'home' ? 'house' : 'bed-double') + '</span><button class="b" type="button" data-a="times" data-d="' + day.id + '"><b>Head out</b> from ' + esc(day.start.n) + '</button><button class="ed" type="button" data-a="times" data-d="' + day.id + '" aria-label="Change when you head out">' + ic('pencil') + '</button></li>';
  if (doneRows.length > 1) li += '<li class="fin"><button type="button" data-a="showdone" aria-expanded="' + showDone + '"><i></i><span class="dot">' + ic('check') + '</span><span><b>' + doneRows.length + ' done</b><small>' + (showDone ? 'Tap to hide them' : 'Tap to see them') + '</small></span>' + ic('chevron-down') + '</button></li>';
  if (doneRows.length < 2 || showDone) doneRows.forEach(x => li += stopRow(day, x, 'done', [], o));
  let prev = doneRows.length ? doneRows[doneRows.length - 1].s : day.start;
  r.rows.forEach((x, k) => {
    const i = day.stops.indexOf(x.s), sealed = E.sealed(prev, x.s), open = !x.here && x.wait >= 25 && x.why !== 'fix' && !sealed;
    if (open) li += gapRow(day, i, x.wait);
    if (!sunset && dayBegan < sun.set && x.start >= sun.set && !x.s.fix && !(k === 0 && x.here)) { sunset = true; if (E.city((prev && (prev.out || prev.ll)) || c) === day.city) li += '<li class="sun"><b>' + E.clock(sun.set).replace(' PM', '') + '</b><i>' + ic('sunset') + '</i><span>Sunset</span></li>'; }
    if (!x.here) li += legRow(day, x.leg, { to: x.id, by: open ? x.leave : 0, at: x.leave, label: x.s.n, next: !!o && k === (r.rows[0].here ? 1 : 0) });
    li += stopRow(day, x, '', r.issues, o); prev = x.s;
  });
  if (r.back && day.stops.length) {
    li += legRow(day, r.back.leg, { to: '_back', at: r.back.dep, label: day.stay.n });
    li += '<li class="edge end">'  + tHTML(r.back.t) + '<span class="dot">' + ic(day.stay.id === 'home' ? 'house' : 'bed-double') + '</span><button class="b" type="button" data-a="times" data-d="' + day.id + '"><b>' + (day.stay.id === 'home' ? 'Home' : 'Back at ' + esc(day.stay.n)) + '</b></button><span></span></li>';
  }
  put(el, dayPicker(day.id, 'day') + wall(cOf(day), titleOf(day), '', picOf(day), '<ul class="fx">' + facts + '</ul>', snowDay(day)) + '<div class="wrap">' + (oneCard() || listCard() || (seen('plan') || o || !free(day).length ? '' : planTip())) + fixCard(day, o) +
    (S.newer[day.id] ? card('info', 'There is an updated plan for ' + day.name, '<p>You changed this day yourself, so I left it alone.</p><div class="rowb">' + btn('newer', 'Use the update', 'data-d="' + day.id + '"', 'small') + btn('nonewer', 'Keep ours', 'data-d="' + day.id + '"', 'small soft') + '</div>') : '') +
    (wet ? card(w.snow ? 'cloud-snow' : 'cloud-rain', w.snow ? 'Snow is likely on ' + day.name : day.name + ' looks wet', '<p>' + w.p + '% chance, against ' + w2.p + '% on ' + twin.name + '. ' + (own() ? 'Some of this day is outdoors.' : 'Both days are mostly outdoors.') + '</p>' + btn('swap', 'Swap the two days', 'data-d="' + day.id + '" data-e="' + twin.id + '"', 'small')) : sugs.slice(0, 1).map(s => sugCard(s, day)).join('')) +
    (movedN && Date.now() - movedAt < 90000 ? '<p class="mute" style="margin-top:14px">' + plural(movedN, 'stop') + (movedWho ? ' moved after a change from ' + esc(movedWho) + '. The old times are marked.</p>' : ' moved. The old times are marked. <button class="link" type="button" data-a="undo">Undo</button></p>') : '') +
    '<ol class="tl">' + li + '</ol>' + (r.back && day.by != null && day.by - r.back.t >= 30 ? '<button class="tail" type="button" data-a="addat" data-d="' + day.id + '" data-i="' + day.stops.length + '"><span>' + E.span(day.by - r.back.t) + ' free<small>until ' + E.clock(day.by).replace(':00', '') + '</small></span><em>' + ic('plus') + 'Add</em></button>' : '') + winterEnd(day) + '</div><div class="pbar"><div class="wrap">' + btn('add', ic('plus') + 'Add a stop', 'data-d="' + day.id + '"', 'small') + (undo.length ? btn('undo', ic('undo-2') + 'Undo', '', 'small soft') : '') + btn('dayopts', ic('ellipsis') + 'Day options', 'data-d="' + day.id + '"', 'small soft') + '</div></div></div>');
  el.scrollTop = top;
}

/* Why the days are empty, once, on a phone that was showing the plan I suggested. */
const oneCard = () => S.one === 3 ? card('list-checks', 'Your days now come only from your list', '<p>The stops I had suggested are off your days and in Local picks. Anything you added yourself is on your list.</p><div class="rowb">' + btn('picks', 'See Local picks', '', 'small') + btn('oldlist', 'Put the old stops on our list', '', 'small soft') + '</div>') : '';
/* How the day works, until somebody says they have got it. */
const HOWDAY = () => '<li><i>' + ic('hand') + '</i><span>Tap a stop to change it, or its time to set when it starts.</span></li><li><i>' + ic('footprints') + '</i><span>Tap the way between two stops to see how to get there.</span></li><li><i>' + ic('grip-vertical') + '</i><span>Drag the dots to change the order.</span></li><li><i>' + ic('plus') + '</i><span>Add a stop at the bottom. Everything after a change adjusts by itself.</span></li>';
const planTip = () => '<div class="tip"><h3>How a day works</h3><ul>' + HOWDAY() + '</ul>' + btn('gotit', 'Got it', 'data-v="plan"', 'small soft') + '</div>';
const listCard = () => { if (!own()) return ''; const w = waiting().length, on = S.days.some(d => !begun(d) && free(d).length); return w ? card('list-checks', w === 1 ? 'One place on your list is not on a day yet' : w + ' places on your list are not on a day yet', '<div class="rowb" style="margin-top:12px">' + (on ? btn('planfill', w === 1 ? 'Fit it in' : 'Fit them in', '', 'small') : btn('planeasy', 'A good pace', '', 'small') + btn('planall', 'As much as fits', '', 'small soft')) + btn('tab', 'Open the list', 'data-t="ideas"', 'small soft') + '</div>') : on ? '' : card('list-checks', 'Only your bookings are here', '<p>Put the places you want on the list and I sort them into days, with the travel, meals and opening hours worked out.</p><div class="rowb">' + btn('tab', 'Open the list', 'data-t="ideas"', 'small') + btn('picks', 'See Local picks', '', 'small soft') + '</div>'); };

/* suggestions that come with the plan */
const sugOK = s => { const n = now(), d0 = dayById(s.day), began = d => { const q = live(d); return d.date < n.date || q && (q.at || q.enroute || q.done.size); }; if (began(d0)) return false; if (s.type === 'trains') { const d = dayWith(s.stop), o = TRIP.days.find(x => x.id === s.day).stops.find(x => x.id === s.stop), t = d && d.stops.find(x => x.id === s.stop); return !!t && t.t === o.t; } const d = dayWith(s.act.stop); if (!d || d.id !== s.day) return false; if (s.act.type !== 'move') return true; const to = dayById(s.act.to), b = to.date < n.date ? null : E.bestInsert(to, TRIP, d.stops.find(x => x.id === s.act.stop), live(to) || {}); return !!b && !b.issues.length; };
function withTrain(day, s, op) { // the day on a different train, out the door at 10 if that still works
  const stops = day.stops.map(x => x.id === s.stop ? { ...x, n: op.n, t: op.t, dur: op.dur, min: op.dur, note: (x.note || '').replace(/Arrives [\d:]+ [AP]M/, 'Arrives ' + E.clock(op.t + op.dur)) } : x);
  for (let go = 600; go >= 480; go -= 5) { const d = { ...day, go, stops }; if (!E.run(d, TRIP).issues.some(x => x.type === 'miss')) return d; } return { ...day, stops };
}
function sugCard(s, day) {
  if (s.type === 'trains') return card('train-front', esc(s.title), '<p>' + esc(s.why) + '</p><p style="margin-bottom:4px">' + esc(s.after) + '</p>' + s.opts.map((op, i) => { const d = withTrain(day, s, op), r = E.run(d, TRIP), f = r.issues.length ? E.solve(d, TRIP, { noEarly: true }, [])[0] : null; return '<button class="opt" type="button" data-a="train" data-id="' + s.id + '" data-i="' + i + '"><b>' + E.clock(op.t) + ', gets in at ' + E.clock(op.t + op.dur) + '</b><span>Out the door at ' + E.clock(d.go) + '. ' + (r.issues.length ? esc(f ? f.label + '.' : E.issueText(r.issues[0], d)) : 'Everything on the day still fits.') + '</span></button>'; }).join('') + '<p class="mute">' + esc(s.src) + '</p><button class="link" type="button" data-a="nosug" data-id="' + s.id + '">Keep the ' + E.clock(stopById(s.stop).t) + '</button>');
  return card('lightbulb', esc(s.title) + '?', '<p>' + esc(s.why) + '</p><div class="rowb">' + btn('sug', 'Do it', 'data-id="' + s.id + '"', 'small') + btn('nosug', 'No thanks', 'data-id="' + s.id + '"', 'small soft') + '</div>');
}
function doSug(id) {
  const s = TRIP.suggest.find(x => x.id === id), a = s.act;
  mutate(past(s.title), () => {
    const d = dayWith(a.stop), i = d.stops.findIndex(x => x.id === a.stop), st = d.stops[i];
    if (a.type === 'move') { d.stops.splice(i, 1); const t = dayById(a.to), k = t.stops.findIndex(x => x.id === a.before); t.stops.splice(k < 0 ? t.stops.length : k, 0, { ...st, t: null, via: null }); planDay = t.id; }
    if (a.type === 'replace') { d.stops[i] = { ...clone(TRIP.ideas.find(x => x.id === a.with)), t: st.t, tm: st.tm }; keepCut([st]); }
    S.off[id] = 1;
  });
}

/* ---------- editing a stop ---------- */
const field = (label, input) => '<label class="f">' + label + input + '</label>';
const timeIn = (c, id, v, label) => '<input type="time" data-c="' + c + '" data-id="' + esc(id) + '" value="' + (v == null ? '' : toInput(v)) + '" aria-label="' + esc(label) + '">';
const openDays = s => { const l = S.days.filter(d => s.hours && s.ll && d.city === E.city(s.ll)).map(d => ({ d, h: E.hours(s, d.dow) })); return l.map(({ d, h }) => d.name.slice(0, 3) + ' ' + (h ? h[1] - h[0] >= 1435 ? 'all day' : E.clock(h[0]).replace(':00', '') + ' to ' + (h[1] === 1440 ? 'midnight' : E.clock(h[1] % 1440).replace(':00', '')) : 'closed')).join(', '); }, hoursText = (s, day) => { const h = E.hours(s, day.dow); return s.ob && h ? 'Out by ' + E.clock(h[1]) : h === null ? 'Closed ' + day.name + 's' : h ? 'Open ' + E.clock(h[0]) + ' to ' + (h[1] >= 1440 && h[1] < 1500 ? 'midnight' : E.clock(h[1])) + (s.unsure ? ', not confirmed' : '') : ''; };
function stopSheet(id) {
  const day = dayWith(id); if (!day) return; const s = stopById(id), o = live(day), i = day.stops.indexOf(s), r = E.run(day, TRIP, o || {}), x = r.rows.find(z => z.id === id), locked = s.keep >= 3, D = 'data-id="' + esc(id) + '"';
  const others = S.days.filter(d => d.id !== day.id && d.city === E.city(s.ll)), facts = [s.a, (P.bestOf(s) || {}).why, hoursText(s, day), s.cash ? 'Cash only' : ''].filter(Boolean), stp = s.dur >= 60 ? 15 : 10; // bigger steps for long stays
  const bk = TRIP.bookings.find(b => (b.of || []).includes(id)), kf = kindFor(s), day1 = d => btn('today', 'To ' + d.name, D + ' data-d="' + d.id + '"', 'small c' + cOf(d)), ph = thumbs(id).length;
  const long = s.fix ?
    '<div class="sec"><h3>Times on the ticket</h3><div class="two">' + field('Leaves', timeIn('fixt', id, s.t, 'Leaves at')) + field('Gets in', timeIn('fixe', id, s.t + s.dur, 'Gets in at')) + '</div><p class="mute" style="margin-top:9px">Running late? Put in the new times and everything after it moves.</p></div>' :
    '<div class="sec"><h3>How long</h3>' + (s.lv != null ? field('Leave at', timeIn('lv', id, s.lv, 'Leave at')) : '<div class="step"><button type="button" data-a="dur" ' + D + ' data-v="-' + stp + '" aria-label="' + stp + ' minutes less">−</button><span>' + E.span(s.dur) + '</span><button type="button" data-a="dur" ' + D + ' data-v="' + stp + '" aria-label="' + stp + ' minutes more">+</button></div>') + '</div>';
  const memo = s.k === 'plane' ? '' : mrow('camera', 'Photo and note', ph ? plural(ph, 'photo') + ' so far' : 'For the journal', 'write', D), go = (i || day.start.id !== s.id) && (!x || !x.leg || hasTrip(x.leg));
  const more = [x ? memo : '', s.pts ? mrow('footprints', 'Walking route', plural(s.pts.length, 'spot') + ' in a good order', 'tour', D) : '', s.fix ? '' : mrow('clock', 'Start time and priority', esc(startsText(s)) + '. ' + esc(E.keepWord[s.keep]) + '.', 'stopwhen', D),
    x && x.leg && hasTrip(x.leg) ? mrow({ walk: 'footprints', train: 'train-front', car: 'car' }[x.leg.mode] || 'route', 'Another way to get there', ({ walk: 'On foot', train: 'By train', car: 'By car' }[x.leg.mode] || 'On your way') + ' now, ' + E.span(x.leg.m), 'leg', D + ' data-d="' + day.id + '"') : '',
    x && !x.here && !s.fix ? mrow('plus', 'Add something before this', 'It goes in right here', 'addat', 'data-d="' + day.id + '" data-i="' + i + '"') : '', kf ? mrow('arrow-left-right', 'Swap it for ' + (s.cat ? 'another one' : 'other ' + esc(manyOf(kf))), 'Same spot in the day', 'others', D) : '', s.fix || s.bag ? '' : mrow('bookmark', 'Save it for later', 'Goes back on your list', 'later', D), mrow('pencil', s.fix ? 'Name, place and notes' : 'Name, place, hours and notes', 'Fix anything that is wrong', 'editstop', D)].join('');
  sheet((x ? '<p class="when">' + (tab === 'ideas' ? esc(day.name) + ', ' : '') + E.clock(x.start) + ' to ' + E.clock(x.end) + '</p>' : '<p class="when">Done</p>') + (facts.length ? '<p class="facts">' + facts.map(esc).join('<br>') + '</p>' : '') + (s.note ? '<p style="margin-top:9px">' + esc(s.note) + '</p>' : '') + (s.hn ? '<p class="mute" style="margin-top:6px">' + esc(s.hn) + '</p>' : '') + (s.cat && kf ? '<p class="mute" style="margin-top:6px">For "' + esc(kf.n) + '" on your list.</p>' : '') +
    (go || x || bk ? '<div class="rowb" style="margin-top:14px">' + (go ? btn('goleg', ic('navigation') + 'Directions', D + ' data-d="' + day.id + '"', 'small') : '') + (o && !(o.at && o.at.id === id) && x ? btn('arrive', ic('map-pin') + 'We are here', D, 'small soft') : '') + (bk ? btn('ticket', ic('ticket') + 'See the booking', 'data-v="' + esc(bk.code) + '"', 'small soft') : '') + '</div>' : '') + (x ? '' : memo) +
    long +
    '<div class="sec"><h3>' + (s.fix ? 'Not taking it?' : 'Move it') + '</h3>' + (s.fix ? '' : '<div class="rowb">' + btn('mv', ic('arrow-up') + 'Earlier', D + ' data-v="-1" ' + (i ? '' : 'disabled'), 'small soft') + btn('mv', ic('arrow-down') + 'Later', D + ' data-v="1" ' + (i < day.stops.length - 1 ? '' : 'disabled'), 'small soft') + '</div>') + (!s.fix && !s.bag && others.length ? '<div class="rowb" style="margin-top:9px">' + others.map(day1).join('') + '</div>' : '') + '<div class="rowb" style="margin-top:9px">' + btn('skip', ic('x') + 'Take it off the plan', D, 'small off') + '</div>' + (s.fix || locked ? '<p class="mute" style="margin-top:9px">Taking a booking off the plan does not cancel it.</p>' : '') + '</div>' +
    '<div class="sec"><details id="more"><summary><span>More</span>' + ic('chevron-down') + '</summary>' + more + '</details></div>', s.n, 'stop' + id, () => stopSheet(id));
}
const startsText = s => s.t == null || !s.tm ? 'Starts when we get there' : s.tm === 'at' ? 'Booked for ' + E.clock(s.t) : 'Not before ' + E.clock(s.t);
/* When a stop starts and how much it matters. A tap on its time opens this. */
function whenSheet(id) {
  const day = dayWith(id); if (!day) return; const s = stopById(id); if (s.fix) return stopSheet(id); const x = E.run(day, TRIP, live(day) || {}).rows.find(z => z.id === id), D = 'data-id="' + esc(id) + '"', tm = s.t == null ? '' : s.tm || '', inner = trail.length || !$('#sheet').hidden && sheetKey !== 'when' + id;
  sheet((x ? '<p class="when">' + E.clock(x.start) + ' to ' + E.clock(x.end) + '</p>' : '') + '<div class="sec"><h3>When it starts</h3>' + chipset(['', 'from', 'at'], tm, 'tmode', v => v === '' ? 'When we get there' : v === 'from' ? 'Not before' : 'Booked for', D) + (tm ? '<div style="margin-top:12px">' + timeIn('aim', id, s.t, tm === 'at' ? 'Booked for' : 'Not before') + '</div>' : '') + '</div>' +
    '<div class="sec"><h3>When it ends</h3>' + chipset(['dur', 'lv'], s.lv != null ? 'lv' : 'dur', 'lenmode', v => v === 'lv' ? 'At a set time' : 'After ' + E.span(s.dur), D) + (s.lv != null ? '<div style="margin-top:12px">' + timeIn('lv', id, s.lv, 'Leave at') + '</div>' : '') + '</div>' +
    '<div class="sec"><h3>If the day runs over</h3>' + chipset(s.keep >= 3 ? [0, 1, 2, 3] : [0, 1, 2], s.keep, 'keep', v => E.keepWord[v], D) + '</div>' + (inner ? '' : '<div class="rowb" style="margin-top:20px">' + btn('close', 'Done', '', 'small') + btn('stop', 'Everything about this stop', D, 'small soft') + '</div>'), s.n, 'when' + id, () => whenSheet(id));
}
/* Putting right what the app knows about a place. */
function editSheet(id) {
  const day = dayWith(id); if (!day) return; const s = stopById(id), D = 'data-id="' + esc(id) + '"', h = E.hours(s, day.dow);
  sheet(field('Name', '<input type="text" data-c="name" ' + D + ' value="' + esc(s.n) + '" autocomplete="off">') +
    (['food', 'see', 'shop', 'wander'].includes(s.k) ? '<label class="f" style="margin-bottom:6px">Kind</label>' + chipset(['food', 'see', 'shop', 'wander'], s.k, 'kind', v => kName[v], D) : '') +
    '<label class="f" style="margin-bottom:6px">Where it is</label>' + (s.a ? '<p class="mute">' + esc(s.a) + '</p>' : '') + '<div class="rowb" style="margin-top:9px">' + btn('replace', ic('map-pin') + 'Change the place', D, 'small soft') + '</div>' +
    (s.fix ? '' : '<div class="two">' + field('Opens ' + day.name, timeIn('ho', id, h ? h[0] : null, 'Opens')) + field('Closes', timeIn('hc', id, h ? h[1] : null, 'Closes')) + '</div>') +
    '<div style="margin-top:12px">' + chipset([1], s.cash ? 1 : 0, 'cash', () => 'Cash only', D) + '</div>' +
    field('Notes', '<textarea data-c="note" ' + D + '>' + esc(s.note || '') + '</textarea>'), s.n, 'edit' + id, () => editSheet(id));
}
const sameStop = id => (/^when/.test(sheetKey) ? whenSheet : /^edit/.test(sheetKey) ? editSheet : stopSheet)(id); // after a change, stay on the pop-up it was made in
const findForm = (v = '') => '<form id="find"><div class="field2"><input id="q" type="search" value="' + esc(v) + '" placeholder="Name or address" autocomplete="off" enterkeyhint="search" aria-label="Look up a place"><button class="btn small" type="submit">' + ic('search') + 'Find</button></div></form>';
/* A few kinds to tap, so it is plain that a kind is enough. */
const QUICK = ['pizza', 'coffee', 'books', 'bar', 'dumplings', 'bagel', 'bakery', 'records', 'metal', 'thrift', 'restroom', 'pharmacy'], kindRow = city => { const l = QUICK.map(catBy).filter(c => c && (options(c.id, city).length || !city || canLook(c, TRIP.wx[city]))); return l.length ? '<div class="kinds" role="group" aria-label="Kinds of place">' + l.map(c => '<button type="button" data-a="quick" data-v="' + esc(c.n) + '">' + esc(c.n) + '</button>').join('') + '</div>' : ''; };
function replaceSheet(id) {
  const d = dayWith(id); if (!d) return; add = { d: d.id, i: d.stops.findIndex(s => s.id === id), swap: id };
  sheet(findForm() + '<div id="found"></div><div class="rowb" style="margin-top:10px">' + btn('swappin', ic('map-pin') + 'Pin on the map', 'data-id="' + esc(id) + '"', 'small soft') + '</div>', 'Where is ' + stopById(id).n + '?', 'replace' + id, () => replaceSheet(id));
}
const offDay = () => { if (/^day/.test(sheetKey)) closeSheet(); }; // the choice is made, show the day
/* Everything about a whole day that is not a stop. */
function daySheet(id) {
  const d = dayById(id), D = 'data-d="' + id + '"', twin = S.days.find(x => x.id !== id && x.wx && d.wx);
  sheet('<p class="facts">' + esc(titleOf(d)) + '</p><div style="margin-top:8px">' + mrow('clock', 'Start, end and name', 'Out at ' + E.clock(d.go) + (d.by != null && d.stay.id !== 'home' ? ', back by ' + E.clock(d.by) : ''), 'times', D) + mrow('map', 'See it on the map', 'Every stop and the way between them', 'daymap', D) + (twin ? mrow('arrow-left-right', 'Swap with ' + twin.name, 'The two days trade places', 'swap', D + ' data-e="' + twin.id + '"') : '') + mrow('copy', 'Copy as text', 'To send in a message', 'copy', D) + mrow('rotate-ccw', own() ? 'Clear this day' : 'Start this day over', own() ? 'The stops go back on your list' : 'Back to how I suggested it', 'reset', D) + '</div>', d.name, 'day' + id, () => daySheet(id));
}
function timesSheet(dayId) {
  const d = dayById(dayId), D = 'data-id="' + d.id + '"', o = live(d);
  sheet('<div class="sec" style="border:0;margin:0;padding-top:4px"><h3>Head out from ' + esc(d.start.n) + '</h3>' + timeIn('go', d.id, d.go, 'Head out at') + '<div style="margin-top:10px">' + chipset([540, 570, 600, 630, 660], d.go, 'setgo', E.clock, D) + '</div></div>' +
    (d.stay.id === 'home' ? '' : '<div class="sec"><h3>Back at ' + esc(d.stay.n) + ' by</h3>' + timeIn('by', d.id, d.by, 'Back by') + '<div style="margin-top:10px">' + chipset([1260, 1320, 1380, 1440, -1], d.by == null ? -1 : d.by, 'setby', v => v === -1 ? 'No limit' : v === 1440 ? 'Midnight' : E.clock(v), D) + '</div></div>') +
    '<div class="sec"><h3>Call this day</h3><input type="text" data-c="dtitle" ' + D + ' value="' + esc(titleOf(d)) + '" autocomplete="off" aria-label="Name for the day"></div>', d.name + '\'s hours', 'times' + d.id, () => timesSheet(dayId));
}

/* ---------- how to get there ---------- */
function legCtx(dayId, id) {
  const day = dayById(dayId) || dayWith(id), o = live(day), r = E.run(day, TRIP, o || {});
  if (id === '_back') { const b = r.back; return b && { day, o, prev: b.from, to: { ...day.stay, via: day.backVia }, leg: b.leg, dep: b.dep, arr: b.t, back: true, next: !r.rows.filter(x => !x.here).length }; }
  const k = r.rows.findIndex(x => x.id === id), s = day.stops.find(x => x.id === id); if (!s) return null;
  if (k < 0) { const i = day.stops.indexOf(s), prev = i ? day.stops[i - 1] : day.start, leg = E.leg(prev, s, TRIP, s.t || day.go); return { day, o, prev, to: s, leg, dep: 0, arr: 0 }; }
  const x = r.rows[k], prev = k ? r.rows[k - 1].s : (o && o.from) || (day.stops.indexOf(s) ? day.stops[day.stops.indexOf(s) - 1] : day.start); return { day, o, prev, to: s, leg: x.leg || E.leg(prev, s, TRIP, x.start), dep: x.leave, arr: x.arr < x.leave ? x.start : x.leave + (x.leg ? x.leg.m : 0), next: !!o && k === (r.rows[0].here ? 1 : 0) };
}
const mapsLinks = (c, from) => { const m = c.leg.mode === 'walk' ? ['walking', 'w'] : c.leg.mode === 'car' ? ['driving', 'd'] : ['transit', 'r'], a = from ? (c.prev.out || c.prev.ll).join(',') : '', b = c.to.ll.join(','); return '<a class="btn small soft" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1' + (a ? '&origin=' + a : '') + '&destination=' + b + '&travelmode=' + m[0] + '">Google Maps</a><a class="btn small soft" target="_blank" rel="noopener" href="https://maps.apple.com/?' + (a ? 'saddr=' + a + '&' : '') + 'daddr=' + b + '&dirflg=' + m[1] + '">Apple Maps</a>'; };
function legSheet(dayId, id) {
  const c = legCtx(dayId, id); if (!c) return; const w = E.ways(c.prev, c.to, TRIP, c.dep), v = c.to.via && c.to.via.from === c.prev.id ? c.to.via : null, D = 'data-id="' + esc(id) + '" data-d="' + c.day.id + '"', cur = v ? (v.av ? 'av' : v.how) : c.leg.mode === 'walk' && !w.set ? 'walk' : w.set ? 'set' : c.leg.mode;
  const base = c.leg.mode === 'train' ? c.leg : w.train, alt = !base ? null : base.segs.filter(s => s.r && s.sid && s.sid[0] !== 'P').map(s => ({ av: s.ids, x: E.around(c.prev, c.to, c.dep, s.ids) })).filter(q => q.x && q.x.m < base.m + 45).sort((p, q) => p.x.m - q.x.m)[0], bad = legNotices(c.leg, c.day, c.dep);
  const around = !bad.some(a => a.bad) ? null : base.segs.filter(s => s.r && V.notices(s, c.day.date, c.dep).some(a => a.bad)).map(s => ({ av: s.ids, x: E.around(c.prev, c.to, c.dep, s.ids) })).filter(q => q.x)[0], other = around || alt;
  const way = (k, icon, name, small, m) => '<button class="way" type="button" data-a="way" ' + D + ' data-v="' + k + '" aria-pressed="' + (k === cur) + '">' + icon + '<span><b>' + name + '</b><small>' + small + '</small></span><span>' + E.span(m) + '</span></button>';
  const list = (w.set ? way('set', ic(w.set.mode === 'car' ? 'car' : 'route'), 'As planned', w.set.mode === 'car' ? 'Uber or Lyft' : 'Train', w.set.m) : '') + (w.walk && w.walk.m <= 90 ? way('walk', ic('footprints'), 'Walk', w.walk.mi.toFixed(1) + ' miles', w.walk.m) : '') + (w.train ? way('train', ic('train-front'), 'Train', w.train.segs.filter(s => s.r).map(s => bul(s)).join(' ') + ' ' + w.train.mi.toFixed(1) + ' miles on foot', w.train.m) : '') + (other && !around ? '<button class="way" type="button" data-a="avoid" ' + D + ' data-v="' + other.av.join() + '" aria-pressed="' + !!(v && v.av && v.av.join() === other.av.join()) + '">' + ic('train-front') + '<span><b>Another train</b><small>' + other.x.segs.filter(s => s.r).map(s => bul(s)).join(' ') + ' ' + other.x.mi.toFixed(1) + ' miles on foot</small></span><span>' + E.span(other.x.m) + '</span></button>' : '') + (w.car ? way('car', ic('car'), 'Uber or Lyft', 'My estimate, traffic decides', w.car.m) : '');
  sheet((c.dep ? '<p class="when">Leave ' + E.clock(c.dep) + ', there ' + E.clock(c.arr) + '</p>' : '') + '<p class="facts">From ' + esc(c.prev.n || 'where you are') + '</p><div class="segs" style="margin-top:12px">' + segRows(c.leg, true) + '</div>' + noticeHTML(bad, 4) + (around ? '<div style="margin-top:10px">' + btn('avoid', 'Take the ' + X.and([...new Set(around.x.segs.filter(s => s.r).map(s => s.r))], 'then the') + ' instead, ' + E.span(around.x.m), D + ' data-v="' + around.av.join() + '"', 'small') + '</div>' : '') +
    (c.leg.segs.some(s => s.r && s.sid && s.sid[0] !== 'P') ? '<p class="mute" style="margin-top:10px">Tap a phone or card at the gate, once for each of you.</p>' : '') +
    '<div class="rowb" style="margin-top:14px">' + btn('goleg', ic('navigation') + 'Start directions', D) + mapsLinks(c, !c.next) + '</div>' +
    '<div class="sec"><h3>Go another way</h3>' + (list || '<p class="mute">This one has no other way worked out.</p>') + '<label class="f" for="ownm">Or use our own time</label><div class="field2"><input id="ownm" type="number" inputmode="numeric" min="1" max="600" placeholder="Minutes" value="' + (v && v.how === 'own' ? v.m : '') + '">' + btn('ownset', 'Use it', D, 'small') + '</div></div>', c.back ? 'Back to ' + c.to.n : 'To ' + inWords(c.to), 'leg' + id, () => legSheet(dayId, id));
}
function avoid(dayId, id, av) { const c = legCtx(dayId, id); if (!c) return; const via = { from: c.prev.id, how: 'train', av }; mutate('Taking another train', () => { if (c.back) dayById(c.day.id).backVia = via; else withStop(id, s => { s.via = via; }); }); legSheet(dayId, id); }
function setWay(dayId, id, how, m) {
  const c = legCtx(dayId, id); if (!c) return; const auto = E.leg(c.prev, { ...c.to, via: null }, TRIP, c.dep), same = how === 'set' || how === auto.mode && !E.ways(c.prev, c.to, TRIP, c.dep).set;
  const via = how !== 'own' && same ? null : { from: c.prev.id, how, m };
  mutate(how === 'own' ? 'Using ' + E.span(m) : ({ walk: 'Walking', train: 'Taking the train', car: 'Taking a car' }[how] || 'Back to the plan'), () => { if (c.back) dayById(c.day.id).backVia = via; else withStop(id, s => { s.via = via; }); }); legSheet(dayId, id);
}

/* ---------- finding places ---------- */
let add = { d: null, i: null }, cand = [], found = [], pinning = false, draft = null, lastAsk = 0;
const kindOf = (c, t) => c === 'amenity' ? (/restaurant|cafe|fast_food|bar|pub|ice_cream|food_court|biergarten/.test(t) ? 'food' : /marketplace/.test(t) ? 'shop' : 'see') : c === 'shop' ? (/bakery|deli|pastry|confectionery|chocolate|coffee|cheese/.test(t) ? 'food' : 'shop') : 'see';
const lengthOf = (k, t) => /museum|gallery|zoo|aquarium|theatre|cinema/.test(t) ? 120 : /nightclub|music_venue|arts_centre|comedy/.test(t) ? 90 : /fast_food|bakery|cafe|ice_cream|pastry|coffee|confectionery|chocolate/.test(t) ? 25 : /bar|pub/.test(t) ? 60 : k === 'food' ? 60 : k === 'shop' ? 40 : /park|garden/.test(t) ? 45 : 30;
/* Opening hours as OpenStreetMap writes them. Gives up on anything seasonal and says nothing in that case. */
function parseHours(str) {
  if (!str) return; const D = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], out = {}; let any = false;
  if (/^24\/7$/.test(str.trim())) return Object.fromEntries(D.map((_, i) => [i, [0, 1440]]));
  for (let rule of str.split(/;|\|\|/)) {
    rule = rule.trim(); if (!rule || /^(PH|SH)\b/.test(rule)) continue; if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.test(rule)) { if (/off|closed/.test(rule)) continue; return; }
    const m = rule.match(/^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?\s*)*)(.*)$/), days = new Set(), body = m[2].trim();
    for (const part of m[1].split(',')) { const q = part.trim(); if (!q || /PH|SH/.test(q)) continue; const [a, b] = q.split('-').map(z => D.indexOf(z.trim())); if (a < 0) return; if (b == null) days.add(a); else for (let i = a; ; i = (i + 1) % 7) { days.add(i); if (i === b) break; } }
    const list = days.size ? [...days] : [0, 1, 2, 3, 4, 5, 6]; let h;
    if (/^(off|closed)/.test(body)) h = null; else { const t = [...body.matchAll(/(\d{1,2}):(\d\d)\s*-\s*(\d{1,2}):(\d\d)/g)]; if (!t.length) return; const a = +t[0][1] * 60 + +t[0][2], z = t[t.length - 1]; let b = +z[3] * 60 + +z[4]; if (b <= a) b += 1440; h = [a, b]; }
    list.forEach(i => { out[i] = h; }); any = true;
  }
  if (!any) return; for (let i = 0; i < 7; i++) if (!(i in out)) out[i] = null; return out;
}
const usualOf = (c, t) => /museum|gallery|zoo|aquarium/.test(t) ? [600, 1020] : /theatre|cinema|nightclub|music_venue|comedy/.test(t) ? [1080, 1440] : /library|monument|memorial/.test(t) ? [540, 1080] : null; // only used when no hours are listed
const early = (n, t) => /\b(bagels?|breakfast|brunch|pancakes?|coffee|cafe|espresso|donuts?|doughnuts?)\b/i.test(n) || /^(cafe|bakery|coffee)$/.test(t);
const outside = (c, t) => c === 'historic' || c === 'natural' || /park|garden|viewpoint|artwork|attraction|picnic|nature/.test(t);
function toPlace(x) {
  const a = x.address || {}, street = [a.house_number, a.road].filter(Boolean).join(' '), area = [a.neighbourhood, a.suburb, a.borough, a.city].find(z => z && !/Community Board/i.test(z)) || '', k = kindOf(x.category, x.type), hours = parseHours((x.extratags || {}).opening_hours);
  return { n: x.name || street || 'Unnamed place', a: [street, area].filter(Boolean).join(', '), ll: [+x.lat, +x.lon], k, dur: lengthOf(k, x.type), min: Math.max(10, Math.round(lengthOf(k, x.type) / 2 / 5) * 5), keep: 1, t: null, ...(outside(x.category, x.type) ? { light: 1 } : {}), ...(/^(bar|pub|biergarten)$/.test(x.type) ? { bar: 1 } : {}), ...(k === 'food' && early(x.name || '', x.type) ? { am: 1 } : {}), ...(!hours && usualOf(x.category, x.type) ? { u: usualOf(x.category, x.type) } : {}), ...(hours ? { hours, hn: 'Hours are from OpenStreetMap, so double-check them.' } : {}) };
}
const facts = f => ({ ll: f.ll, k: f.k, dur: f.dur, min: f.min, light: f.light, hours: f.hours, hn: f.hn, u: f.u, bar: f.bar, am: f.am }); // what the list keeps from a search result
const inZone = (ll, city) => { const b = TRIP.geo.box[city]; return ll[1] > b[0] && ll[1] < b[2] && ll[0] < b[1] && ll[0] > b[3]; };
async function nomi(q, city) { // the public server asks for no more than one question a second
  const gap = Math.max(0, lastAsk + 1100 - Date.now()); lastAsk = Date.now() + gap; if (gap) await sleep(gap);
  return (await V.get('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&addressdetails=1&extratags=1&accept-language=en&viewbox=' + TRIP.geo.box[city].join(',') + '&bounded=1&q=' + encodeURIComponent(q), 'json')).filter(x => x.category !== 'railway' || !/subway|station|platform|stop/.test(x.type)).map(toPlace);
}
async function photon(q, city) {
  const c = TRIP.wx[city]; return (await V.get('https://photon.komoot.io/api/?limit=6&lang=en&lat=' + c[0] + '&lon=' + c[1] + '&q=' + encodeURIComponent(q), 'json', 6000)).features.map(f => { const p = f.properties, k = kindOf(p.osm_key, p.osm_value); return { n: p.name || [p.housenumber, p.street].filter(Boolean).join(' '), a: [[p.housenumber, p.street].filter(Boolean).join(' '), p.district || p.city].filter(Boolean).join(', '), ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]], k, dur: lengthOf(k, p.osm_value || ''), min: 10, keep: 1, t: null, ...(/^(bar|pub|biergarten)$/.test(p.osm_value || '') ? { bar: 1 } : {}), ...(k === 'food' && early(p.name || '', p.osm_value || '') ? { am: 1 } : {}) }; }).filter(x => x.n && inZone(x.ll, city));
}
const variants = q => { const v = [], ap = q.replace(/\b([A-Za-z]{3,})s\b/g, "$1's"), w = q.split(/\s+/); if (ap !== q) v.push(ap); if (w.length > 2) v.push(w.slice(0, -1).join(' '), ap.split(/\s+/).slice(0, -1).join(' ')); return [...new Set(v)].slice(0, 3); };
/* A pasted map link or a pair of numbers. */
function fromLink(t) {
  let u = t; try { u = decodeURIComponent(t.replace(/\+/g, ' ')); } catch (e) {}
  const m = u.match(/[?&](?:coordinate|ll|sll|daddr|destination|q|query|center)=\s*(-?\d{1,2}\.\d{2,})\s*,\s*(-?\d{1,3}\.\d{2,})/) || u.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) || u.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/) || u.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/); if (!m) return null;
  const n = (u.match(/[?&]name=([^&]+)/) || u.match(/\/place\/([^/@?]+)/) || u.match(/[?&]q=([^&\d-][^&]*)/) || [])[1];
  return { n: n ? n.trim() : 'Dropped pin', a: '', ll: [+m[1], +m[2]], k: 'see', dur: 45, min: 10, keep: 1, t: null };
}
/* When the map searches have nothing, or are down: each city's own address lookup for a street address, and Wikipedia for anything well known. */
async function addressBook(q, city) {
  const t = q.split(',')[0].trim(), no = (t.match(/^(\d+)[\w-]*\s+\S/) || [])[1]; if (!no) return []; const base = { k: 'see', dur: 45, min: 10, keep: 1, t: null };
  if (city === 'nyc') return (await V.get('https://geosearch.planninglabs.nyc/v2/search?size=5&text=' + encodeURIComponent(q), 'json', 6000)).features.filter(f => String(f.properties.housenumber || '').split('-').pop() === no || String(f.properties.housenumber) === t.split(' ')[0]).map(f => ({ ...base, n: niceName(f.properties.name), a: [f.properties.neighbourhood, f.properties.borough].filter(Boolean).join(', '), ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] })).filter(x => inZone(x.ll, city));
  if (city !== 'phl') return []; const f = ((await V.get('https://api.phila.gov/ais/v1/search/' + encodeURIComponent(t) + '?include_units=false', 'json', 6000)).features || [])[0]; if (!f || !f.geometry) return []; const x = { ...base, n: niceName(f.properties.street_address || t), a: 'Philadelphia', ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] }; return inZone(x.ll, city) ? [x] : [];
}
async function wiki(q, city) {
  if (/^\d+\s/.test(q)) return []; const r = await V.get('https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=6&prop=coordinates%7Cdescription&colimit=6&gsrsearch=' + encodeURIComponent(q + ' ' + TRIP.geo.names[city]), 'json', 6000);
  return Object.values((r.query || {}).pages || {}).sort((a, b) => a.index - b.index).filter(p => p.coordinates && !/subway station|street in|neighbou?rhood|^list of/i.test((p.description || '') + ' ' + p.title)).map(p => { const d = (p.description || '').toLowerCase(), k = /restaurant|deli\b|delicatessen|baker|caf[eé]|pizzeria|diner|bar in/.test(d) ? 'food' : /store|shop|market/.test(d) ? 'shop' : 'see'; return { n: p.title.replace(/ \([^)]*\)$/, ''), a: p.description || '', ll: [p.coordinates[0].lat, p.coordinates[0].lon], k, dur: lengthOf(k, d), min: 10, keep: 1, t: null }; }).filter(x => inZone(x.ll, city) && sureOf(q, { n: x.n, a: '' }));
}
async function search(q, cities, dead = new Set()) { // dead: what has already failed to answer, so it is not asked again right away
  const l = fromLink(q); if (l) return [l]; if (/^https?:/i.test(q)) throw new Error('That link does not show where the place is. Type its name instead.');
  let ok = false; const ask = async (f, w, c) => { if (dead.has(f)) return []; try { const r = await f(w, c); if (f === nomi) ok = true; return r; } catch (e) { dead.add(f); return []; } }; // only the main search can say that a place is not there
  for (const c of cities) { let r = await ask(nomi, q, c); if (!r.length) r = await ask(photon, q, c); if (!r.length) for (const v of variants(q)) { r = await ask(nomi, v, c); if (r.length) break; } for (const f of [cityByName, addressBook, wiki]) if (!r.length) r = await ask(f, q, c); if (r.length) return r; }
  if (!ok) throw Object.assign(new Error(navigator.onLine === false ? 'There is no connection, so I cannot look that up. Pin the spot on the map instead.' : 'Place search is not answering. Try again in a minute, or pin the spot on the map.'), { down: true }); return [];
}
/* The guide: kinds of place ("pizza", "bookstore") and the ones worth going to. It comes with the plan. */
const CATS = () => (TRIP.guide && TRIP.guide.cats) || [], catBy = id => CATS().find(c => c.id === id);
const FILLER = /\b(some|any|an?|the|good|great|best|real|proper|authentic|local|cheap|quick|decent|nice|get|grab|eat|have|find|try|want|need|we|us|our|me|i|to|for|of|in|at|on|near|nearby|close|closest|nearest|around|here|by|place|places|spot|spots|joint|joints|option|options|somewhere|something|someplace|lunch|dinner|snack|bite|food|new|old|school|two|one|more|another)\b/g;
/* A kind of place and somewhere to look around: "coffee near" a stop, "pizza in" a neighborhood. */
function spotsIn(low, near) { // places we know by name first, then neighborhoods
  const out = [], m = low.match(/^(.+?) (?:near|by|around|close to|next to|beside|at|in) (.+)$/);
  if (m && /^(the |our |my )?hotel$/.test(m[2])) { const d = dayById(add.d) || S.days.find(d => d.date >= now().date) || S.days[0], h = d.stay.id === 'home' ? d.start : d.stay; if (h.ll && E.city(h.ll) !== 'other') out.push({ spot: { n: h.n, ll: h.ll, r: .8, city: E.city(h.ll) }, rest: m[1] }); }
  const k = m && known(m[2]), it = k && k.ll && { spot: { n: k.n, ll: k.ll, r: .8, city: E.city(k.ll) }, rest: m[1] }, sure = it && bareName(k.n) === bareName(m[2]); if (sure) out.push(it);
  Object.entries((TRIP.guide || {}).spots || {}).flatMap(([city, l]) => l.map(x => ({ city, x }))).sort((a, b) => (a.city === near ? 0 : 1) - (b.city === near ? 0 : 1) || b.x[1].length - a.x[1].length).forEach(({ city, x }) => { const re = new RegExp('\\b(?:' + x[1] + ')\\b'); if (re.test(low)) out.push({ spot: { n: x[0], ll: [x[2], x[3]], r: x[4], city, ...(x[5] ? { b: x[5] } : {}) }, rest: low.replace(re, ' ') }); });
  if (it && !sure) out.push(it); return out;
}
function kindIn(low) {
  let city = null; for (const k in TRIP.geo.words) if (new RegExp('\\b(' + TRIP.geo.words[k] + ')\\b').test(low)) city = k;
  const bare = low.replace(new RegExp('\\b(' + Object.values(TRIP.geo.words).join('|') + ')\\b', 'g'), ' ').replace(/\s+/g, ' ').trim(), tight = bare.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  for (const t of [bare, tight]) if (t) { const c = CATS().find(x => new RegExp('^(?:' + x.w + ')$').test(t)); if (c) return { ...c, city }; } return null;
}
function catOf(q) { // the whole line has to be about the kind of place, so names are left alone
  if (!CATS().length) return null; const low = plain(q).replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(), c = kindIn(low); if (c) return c;
  const day = dayById(add.d); for (const z of spotsIn(low, day && day.city)) { const k = kindIn(z.rest); if (k) return { ...k, city: z.spot.city, spot: z.spot }; } return null;
}
let guideAll = null; const guide = () => guideAll || (guideAll = (() => { const also = (TRIP.guide || {}).also || {}, own = [...given(), ...TRIP.ideas]; return [...((TRIP.guide || {}).places || []), ...Object.keys(also).map(id => own.find(s => s.id === id)).filter(Boolean).map(s => ({ ...s, ...(TRIP.guide.own || {})[s.id], c: also[s.id] }))]; })());
/* Hours for places that came without them: asked for when you look at the place, kept for a month. */
let HR = null; const hoursBox = () => HR || (HR = store.get('lz.gh') || {}), withHours = s => { const h = !s.hours && hoursBox()[s.id]; return h && h.h ? { ...s, hours: h.h, unsure: undefined, hn: 'Hours are from OpenStreetMap, so double-check them.' } : s; };
async function fetchHours(list, redraw, still = () => true) {
  for (const s of list) { if (!still()) return; const h = hoursBox()[s.id]; if (s.hours || s.light || !s.a || h && Date.now() - h.at < 2592e6) continue; let got; try { got = (await nomi(s.n.replace(/,.*/, '') + ' ' + s.a.split(',')[0].replace(/^\d\S*\s/, ''), E.city(s.ll))).find(x => x.hours && E.miles(x.ll, s.ll) < .12); } catch (e) { return; } hoursBox()[s.id] = { at: Date.now(), h: got ? got.hours : null }; store.set('lz.gh', HR); if (got && redraw) redraw(); }
}
const options = (cat, city) => guide().filter(s => s.c.includes(cat) && (!city || E.city(s.ll) === city)).map(({ c, aka, ...s }) => withHours(untimed(s)));
const aroundSpot = (l, z) => z ? l.filter(s => z.b ? s.b === z.b || (s.a || '').endsWith(', ' + z.b) : E.miles(z.ll, s.ll) <= z.r).sort((a, b) => E.miles(z.ll, a.ll) - E.miles(z.ll, b.ll)) : l;
const nearPoint = () => { if (add.kind && add.kind.spot) return add.kind.spot.ll; const d = dayById(add.d), h = here(), prev = add.i ? d.stops[add.i - 1] : null; return add.i != null ? prev ? prev.out || prev.ll : d.start.ll : dayOf(now().date) === d && h ? h.ll : d.stay.id === 'home' ? d.start.ll : d.stay.ll; };
const nextUp = day => { const o = live(day); if (!o) return null; const i = day.stops.findIndex(s => !o.done.has(s.id) && !(o.at && o.at.id === s.id)); return i < 0 ? day.stops.length : i; };
/* Closest to the route first, leaving out nothing without saying why. */
function rankOptions(list, day, i) {
  const u = placed(), at = i != null ? i : nextUp(day), h = i == null && at != null && here(), me = h && E.city(h.ll) === day.city ? { id: '_here', n: 'you', ll: h.ll } : null;
  return list.map(s => { const on = u.has(s.id) && dayWith(s.id); let v = on ? null : verdict(day, s, at), q = at; if (v && v.no && at != null && i == null) { const w = verdict(day, s, null); if (!w.no) { v = w; q = null; } } return { s, on, v, slot: q, me: me && E.city(s.ll) === day.city ? E.leg(me, { ...s, via: null }, TRIP, now().min) : null }; }).sort((a, b) => (a.on ? 2 : a.v.no ? 1 : 0) - (b.on ? 2 : b.v.no ? 1 : 0) || (a.me && b.me ? a.me.m - b.me.m : 0) || (a.v && a.v.b ? a.v.b.extra + a.v.b.slip * .3 : 1e6) - (b.v && b.v.b ? b.v.b.extra + b.v.b.slip * .3 : 1e6));
}
const awayFrom = (l, n) => hasTrip(l) ? cap(legAway(l)) + (n ? ' from ' + n : '') : n ? 'Right by ' + n : 'Right there';
const optText = x => x.on ? 'On ' + x.on.name + ' already' : !x.v.b ? x.v.t : (x.me ? awayFrom(x.me, 'you') : awayFrom(x.v.b.row.leg, x.v.b.after && x.v.b.after.n && x.v.b.after.n.split(':')[0])) + '. ' + cap(x.v.shut ? x.v.t : 'at ' + x.v.t) + '.';
const vKind = v => !v || v.no ? 'no' : v.b && (v.b.pushed || v.b.extra > 25 || v.b.row && v.b.row.dark) ? 'meh' : 'ok', vIcon = v => ic(!v || v.no ? v && !v.shut && v.b ? 'triangle-alert' : 'ban' : vKind(v) === 'meh' ? 'clock-alert' : 'check');
const vRow = (v, h, x = '') => '<small class="v ' + vKind(v) + '" ' + x + '>' + vIcon(v) + '<span>' + h + '</span></small>';
const optRow = (x, a, k, extra = '') => '<button class="pick" type="button" data-a="' + a + '" data-i="' + k + '" ' + extra + (x.on ? ' disabled' : '') + '><span><b>' + esc(x.s.n) + '</b>' + (x.s.note ? '<small>' + esc(x.s.note) + '</small>' : x.s.a ? '<small>' + esc(x.s.a) + '</small>' : '') + (x.on ? '<small class="v">' + ic('check') + '<span>' + tag(x.on, 'On ' + x.on.name) + ' already</span></small>' : vRow(x.v, esc(optText(x)))) + '</span><span class="plus go">' + ic(x.on ? 'check' : 'chevron-right') + '</span></button>';
/* Whatever else is close by. A city's own list of open restaurants where there is one, otherwise the map. Chains are left out unless a chain is the point, as with a pharmacy. */
const canLook = (c, ll) => !!(c.near || c.cu || c.q && ((TRIP.guide || {}).live || {})[E.city(ll)]), niceName = t => t.toLowerCase().replace(/\s+/g, ' ').trim().replace(/(^|[\s(&\/.-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Nyc|Ny|Bbq|Ii|Iii)\b/g, m => m.toUpperCase());
const isChain = n => (TRIP.guide || {}).chains && new RegExp('(?:^|[^a-z])(?:' + TRIP.guide.chains + ')', 'i').test(n), closest = (l, ll) => l.sort((a, b) => E.miles(ll, a.ll) - E.miles(ll, b.ll)).slice(0, 6);
async function cityRows(g, where) { // seen by an inspector in the last two and a half years
  const since = new Date(Date.now() - 7.9e10).toISOString(); return (await V.get(g.url + '?$select=' + encodeURIComponent(g.select) + '&$group=' + encodeURIComponent(g.group) + '&$limit=400&$where=' + encodeURIComponent(where), 'json')).filter(x => x.dba && x.la && x.d > since && !new RegExp(g.skip, 'i').test(x.dba));
}
const cityPlace = (x, c) => { const when = MON[+x.d.slice(5, 7) - 1] + ' ' + x.d.slice(0, 4); return { n: niceName(x.dba), a: [x.building, niceName(x.street || '')].filter(Boolean).join(' '), ll: [+x.la, +x.lo], ...c, keep: 1, t: null, seen: 'inspected by the city in ' + when, unsure: true, hn: 'The city last inspected it in ' + when + '. I have no opening hours for it.' }; };
async function cityByName(q, city) { // for a restaurant that neither map search has
  const g = ((TRIP.guide || {}).live || {})[city], w = plain(q).replace(new RegExp('\\b(' + Object.values(TRIP.geo.words).join('|') + ')\\b', 'g'), ' ').split(/[^a-z0-9]+/).filter(x => x.length > 2 && !SMALL.test(x)).map(x => x.length > 3 ? x.replace(/s$/, '') : x).slice(0, 4); if (!g || !w.length) return [];
  const b = bareName(q), far = n => { const m = bareName(n); return m === b ? 0 : m.startsWith(b) ? 1 : 2; }, p = $('#found') && !$('#sheet').hidden && !add.idea ? nearPoint() : null, from = p && E.city(p) === city ? p : TRIP.wx[city], away = x => E.miles(from, [+x.la, +x.lo]); // the same name twenty times over: the closest one first
  return (await cityRows(g, w.map(x => "upper(dba) like '%" + x.toUpperCase() + "%'").join(' and '))).sort((x, y) => far(x.dba) - far(y.dba) || away(x) - away(y)).slice(0, 6).map(x => { const t = /coffee|caf[eé]|espresso|bakery|bagel|do(?:ugh)?nut|gelato|ice cream|patisserie/i.test(x.dba) ? 'cafe' : /\b(bar|pub|tavern|saloon)\b/i.test(x.dba) ? 'bar' : 'restaurant', dur = lengthOf('food', t); return { ...cityPlace(x, { k: 'food', dur, min: Math.max(10, Math.round(dur / 10) * 5) }), ...(t === 'bar' ? { bar: 1 } : {}), ...(early(x.dba, t) ? { am: 1 } : {}) }; });
}
async function cityList(c, ll) {
  const g = TRIP.guide.live[E.city(ll)]; let l = [];
  for (const r of [.007, .02]) {
    const w = '(' + c.q + ') and latitude>' + (ll[0] - r).toFixed(5) + ' and latitude<' + (ll[0] + r).toFixed(5) + ' and longitude>' + (ll[1] - r * 1.3).toFixed(5) + ' and longitude<' + (ll[1] + r * 1.3).toFixed(5);
    const rows = (await cityRows(g, w)).filter(x => !isChain(x.dba)), n = {};
    for (const x of rows) { const k = bareName(x.dba); n[k] = (n[k] || 0) + 1; }
    l = rows.filter(x => n[bareName(x.dba)] < 3).map(x => cityPlace(x, { k: c.k, dur: c.dur, min: c.min }));
    if (l.length >= 3) break;
  }
  return closest(l, ll);
}
async function mapBox(w, ll, r) { const gap = Math.max(0, lastAsk + 1100 - Date.now()); lastAsk = Date.now() + gap; if (gap) await sleep(gap); return V.get('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=40&addressdetails=1&extratags=1&accept-language=en&viewbox=' + [ll[1] - r * 1.3, ll[0] + r, ll[1] + r * 1.3, ll[0] - r].map(v => v.toFixed(5)).join(',') + '&bounded=1&q=' + encodeURIComponent(w), 'json'); }
async function mapList(c, ll) {
  const all = [], seen = new Set(), words = c.near ? [].concat(c.near) : ['restaurant', 'fast food'], fits = x => { const t = x.extratags || {}; return (c.near ? !c.nt || new RegExp('^(' + c.nt + ')$').test(x.type) : new RegExp(c.cu, 'i').test((t.cuisine || '') + ' ' + (x.name || ''))) && (c.any || x.name && !t.brand && !t['brand:wikidata'] && !isChain(x.name)); };
  for (const r of [.008, .02]) { for (const w of words) for (const x of await mapBox(w, ll, r)) if (!seen.has(x.place_id) && seen.add(x.place_id) && fits(x)) all.push(x); if (all.length >= (c.near ? 3 : 2)) break; }
  const got = new Set(); return closest(all.map(toPlace).map(s => ({ ...s, ...(c.k ? { k: c.k } : {}), ...(c.any ? { dur: c.dur || 10, min: 5 } : {}) })).filter(s => !got.has(s.n + s.a) && got.add(s.n + s.a)), ll);
}
async function nearby(c, ll) { if (c.q && ((TRIP.guide || {}).live || {})[E.city(ll)]) { try { const l = await cityList(c, ll); if (l.length || !c.near && !c.cu) return l; } catch (e) { if (!c.near && !c.cu) throw e; } } return c.near || c.cu ? mapList(c, ll) : []; }
/* What happens to a day if this goes in. */
function verdict(day, s, i) {
  const o = live(day) || {}, st = { ...s, t: s.t == null ? null : s.t, via: null }, go = x => i != null ? E.insertAt(day, TRIP, x, i, o) : E.bestInsert(day, TRIP, x, o); let b = go(st); const u = !s.hours && s.t == null && s.u;
  if (b && u && b.start < u[0]) b = go({ ...st, t: u[0], tm: 'from', auto: 1 }) || b; // no confirmed hours: not before places like it usually open
  if (!b || i != null && b.issues.some(x => x.type === 'far')) return { no: 1, t: 'Too far from this day.' }; const at = E.clock(b.start);
  const own = b.issues.find(x => x.id === s.id && (x.type === 'dayoff' || x.type === 'closed')); if (own) return own.type === 'dayoff' ? { b, no: 1, shut: 1, t: 'closed on ' + day.name + 's' } : { b, no: 1, shut: 1, t: 'it closes at ' + E.clock(E.hours(s, day.dow)[1]) + ', before you could get there' };
  if (b.bad > 0) { const f = E.solve(b.day, TRIP, { ...o, pin: s.id }, [])[0]; return { b, no: 1, t: at + (f && f.clean ? ', if you ' + lower(f.label) : ', but the day no longer fits') }; }
  return { b, t: at + (u && b.start + Math.min(s.min || 10, 20) > u[1] ? ', but it may be closed by then' : b.row.dark ? ', after dark' : b.pushed ? ', pushes the rest back' : b.extra > 25 ? ', ' + E.span(b.extra) + ' more travel' : ', fits') };
}
const placed = () => new Set(S.days.flatMap(d => d.stops.map(s => s.id)));
const untimed = s => { const { via, t, tm, lv, auto, no, ...x } = clone(s); return { ...x, t: null, ...(lv != null ? { dur: Math.max(s.min, 75) } : {}), ...((TRIP.bars || []).includes(s.id) ? { bar: 1 } : {}) }; };
let givenAll = null; const given = () => givenAll || (givenAll = TRIP.days.flatMap(d => realStops(d).map(untimed))), extras = () => own() ? [...given(), ...TRIP.ideas] : TRIP.ideas; // your own plan can borrow from the suggested one
/* Local picks: places worth going to, by city and by what kind of thing they are. They never go on a day by themselves. */
const plainly = s => s.keep > 1 ? { ...s, keep: 1 } : s; // how much you want it is for you to say
const cityPicks = city => ((TRIP.guide || {}).picks || {})[city] || [], pickOf = id => { const s = guide().find(x => x.id === id) || extras().find(x => x.id === id); if (!s) return null; const { c, aka, ...x } = s; return plainly(withHours(untimed(x))); }, whySay = id => ((TRIP.guide || {}).by || {})[id] || '';
const areaOf = s => { const city = E.city(s.ll), near = (((TRIP.guide || {}).spots || {})[city] || []).filter(x => !x[5] || (s.a || '').includes(x[5])).map(x => [x[0], x[2], x[3], x[4]]).concat(((TRIP.guide || {}).near || {})[city] || []).map(x => ({ n: x[0], d: E.miles(s.ll, [x[1], x[2]]), r: x[3] })).filter(x => x.d <= x.r).sort((a, b) => a.d - b.d)[0]; return near ? cap(near.n) : s.a || ''; };
const pool = (city, at) => { const u = placed(), seen = new Set(), ok = s => s && s.ll && E.city(s.ll) === city && !u.has(s.id) && !seen.has(s.id) && seen.add(s.id), far = s => Math.min(...at.map(p => E.miles(p, s.ll))); return [...S.ideas.filter(s => !s.no && ok(s)), ...cityPicks(city).flatMap(g => g[2]).filter(id => !S.cut.some(c => c.id === id)).map(pickOf).filter(ok).sort((a, b) => far(a) - far(b)).slice(0, 12)]; }; // your list first, then the picks closest to where you will be
/* The one box for adding, the same on every page: what, and where it goes. to: a day, 'any' (the app picks), 'list' (for later) or 'now' (stopping right here). */
let ideaTo = 'list', fitSoon = false;
const canStop = () => { const d = dayOf(now().date), o = d && live(d), s = o && o.at && d.stops.find(x => x.id === o.at.id); return !!o && !o.home && !(s && s.fix); };
function toChips(cur, card) {
  const n = now(), c = (v, t, k = '') => '<button type="button" class="' + k + '" data-a="to" data-v="' + v + '" aria-pressed="' + (v === cur) + '">' + t + '</button>', days = S.days.filter(d => d.date >= n.date);
  return (card ? '' : '<p class="which">Which day?</p>') + '<div class="pickday" role="group" aria-label="Which day">' + (days.length ? '<div class="five2" style="--nd:' + days.length + '">' + days.map(d => c(d.id, (d.date === n.date ? 'Today' : d.name.slice(0, 3)) + '<b>' + parts(d)[2] + '</b>', 'c' + cOf(d))).join('') + '</div>' : '') + '<div class="also">' + (days.length ? c('any', 'You choose') : '') + c('list', 'Our list') + (!card && canStop() ? c('now', 'Right now') : '') + '</div></div>';
}
const boxForm = (form, box, to) => '<form id="' + form + '" class="addf"><div class="field2' + (to === 'now' ? ' one' : '') + '"><textarea id="' + box + '" rows="1" placeholder="' + (to === 'now' ? 'What is it? You can skip this' : 'A place or a craving') + '" autocomplete="off" enterkeyhint="' + (to === 'list' ? 'done' : 'search') + '" aria-label="What do you want to add?"></textarea><button class="btn small" type="submit"' + (to === 'now' ? ' hidden' : '') + '>' + ic(to === 'list' ? 'plus' : 'search') + (to === 'list' ? 'Add' : 'Find') + '</button></div><div class="tos">' + toChips(to) + '</div></form>';
const TOSAY = { any: 'I find the day and time that suits it best.', list: 'It waits on your list until you want it on a day.' };
function grow(t) { if (!t || !t.matches('.addf textarea')) return; t.style.height = ''; t.style.height = Math.min(190, t.scrollHeight + 4) + 'px'; }
function addSheet(dayId, i, to, q) { add = { d: dayId, i: i == null ? null : +i, to: to || dayId, q: q || '' }; drawAdd(); if (q) addText(q); }
function setTo(v) { if (v === add.to) return; add.to = v; if (dayById(v)) add.d = v; if (v === 'now') add.d = dayOf(now().date).id; add.i = null; if (draft) { delete draft.slot; draft.pickDay = 1; } }
function drawAdd(st) {
  if (st) add = st; const me = add, day = dayById(me.d), one = !!dayById(me.to), old = sheetKey === 'add' && $('#q'), typed = old ? old.value : me.q || '', nxt = me.i != null && day.stops[me.i], prev = me.i ? day.stops[me.i - 1] : day.start, near = me.i != null && prev ? E.city(prev.out || prev.ll) : day.city;
  cand = one ? pool(near, me.i != null && prev ? [prev.out || prev.ll, ...(nxt && nxt.ll ? [nxt.ll] : [])] : [day.stay, ...day.stops].map(s => s && s.ll).filter(p => p && E.city(p) === near).concat([TRIP.wx[near]]).slice(0, 12)).map(s => ({ s, v: verdict(day, s, me.i) })).sort((a, b) => (a.v.no || 0) - (b.v.no || 0) || (a.v.b ? a.v.b.extra + a.v.b.slip * .5 : 1e9) - (b.v.b ? b.v.b.extra + b.v.b.slip * .5 : 1e9)) : [];
  const show = me.more ? cand : cand.slice(0, 4);
  sheet(boxForm('find', 'q', me.to) + (me.to === 'now' ? '<p style="margin:16px 0 10px">How long do you want to stay?</p>' + chipset([15, 30, 45, 60, 90, 120], null, 'linger') + '<p class="mute" style="margin-top:12px">It goes on the day from right now. Everything after it moves, and I tell you if something no longer fits.</p>' :
    (TOSAY[me.to] ? '<p class="mute" style="margin-top:10px">' + TOSAY[me.to] + '</p>' : '') + '<div id="found"></div><div id="addrest">' + kindRow(one ? near : null) +
    (one ? '<div class="sec"><h3>' + (cand.length ? 'From your list and Local picks' : 'Nothing close by') + '</h3>' + (cand.length ? show.map((c, k) => '<button class="pick" type="button" data-a="pick" data-i="' + k + '"><span><b>' + esc(c.s.n) + '</b><small>' + esc(c.s.note || c.s.a || '') + '</small>' + vRow(c.v, esc(cap(c.v.t))) + '</span><span class="plus">' + ic('plus') + '</span></button>').join('') + (cand.length > show.length ? btn('addmore', 'Show ' + (cand.length - show.length) + ' more', '', 'small soft') : '') : '<p class="mute">Look a place up above.</p>') + '</div>' : '') +
    '<div class="sec rowb">' + btn('addpin', ic('map-pin') + 'Pin on the map', '', 'small soft') + (one ? btn('addtime', ic('clock') + 'Just free time', '', 'small soft') : '') + '</div></div>'),
    me.to === 'now' ? 'Stopping here' : me.i == null ? 'Add something' : nxt ? 'Add before ' + nxt.n : 'Add after ' + (prev ? prev.n : 'that'), 'add', () => drawAdd(me));
  const q = $('#q'); if (q) { q.value = typed; grow(q); }
  if (me.hits && me.to !== 'now') { found = me.kind ? [...me.hits.map(x => x.s), ...(Array.isArray(me.near) ? me.near : [])] : me.hits; drawFound(); }
}
/* Whatever was typed, from any page. A list goes on the list and gets sorted; one thing gets looked up. */
function addText(v) {
  const to = add.to, lines = v.split(/\n/).map(cleanLine).filter(l => l.length > 1).flatMap(oneOrMany); if (!lines.length) return;
  if (to === 'list' || lines.length > 1) { const day = dayById(to); add.q = ''; closeSheet(); if (lines.length > 1) { tab = 'ideas'; fitSoon = to !== 'list'; } addIdeas(v, day ? { on: day.id } : {}); return; }
  const link = fromLink(lines[0]); add.q = v.trim(); if (link) return draftSheet({ n: link.n, ll: link.ll, ask: 1 });
  const x = readLine(lines[0]), { on, ...say } = x.say; add.say = { ...say, ...(x.note ? { note: x.note } : {}) }; if (on && on !== add.to) { setTo(on); drawAdd(); } return findPlace(x.n || v.trim());
}
function insertStop(s, v) {
  const day = dayById(add.d), b = (v && v.b) || verdict(day, s, add.i).b; if (!b) return toast('That is not near anything on ' + day.name + '.');
  closeSheet(); const was = planDay; planDay = day.id; const far = tab === 'today' ? day.date !== now().date : tab !== 'plan' || was !== day.id; if (tab === 'ideas') tab = 'plan'; mutate(s.n + ' is in' + (far ? ', ' + day.name : '') + ' at ' + E.clock(b.start), () => { setDay(b.day); S.cut = S.cut.filter(c => c.id !== s.id); const i = S.ideas.find(c => c.id === s.id); if (i) delete i.no; });
}
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function findPlace(q) {
  const c = catOf(q); if (c) return findKind(c, q);
  const out = $('#found'), day = dayById(add.d); out.innerHTML = '<p class="mute" style="margin-top:12px">Looking…</p>'; const rest = $('#addrest'); if (rest) rest.hidden = true; const wide = add.idea || add.to === 'any', prev = add.i ? day.stops[add.i - 1] : null, city = prev ? E.city(prev.out || prev.ll) : day.city, cities = wide ? Object.keys(TRIP.geo.box) : [TRIP.geo.box[city] ? city : day.city];
  const mine = known(q), k = mine && mine.ll && cities.includes(E.city(mine.ll)) ? mine : null;
  try { found = await search(q, cities); } catch (e) { found = []; if (!k) { if (out.isConnected) out.innerHTML = '<p style="margin-top:12px">' + esc(e.message) + '</p>'; return; } }
  if (!out.isConnected) return; if (k) found = [k, ...found.filter(f => E.miles(f.ll, k.ll) > .06)]; Object.assign(add, { hits: found, kind: null, where: wide ? null : cities[0] }); drawFound();
  if (sheetKey === 'add' && found.length && (k || found.length === 1 && sureOf(q, found[0])) && !dayWith(found[0].id)) draftSheet({ ...found[0], others: found.length - 1 }); // no doubt about which one
}
async function findKind(c, q) {
  const day = dayById(add.d), prev = add.i ? day.stops[add.i - 1] : null, wide = add.idea || add.to === 'any', city = c.city || (wide ? null : prev ? E.city(prev.out || prev.ll) : day.city), l = aroundSpot(options(c.id, city), c.spot); Object.assign(add, { kind: c, near: null, all: false, hits: null }); const rest = $('#addrest'); if (rest) rest.hidden = true;
  if (add.i == null && !c.spot && !wide && !add.swap && live(day) && !here() && !sim && !PREVIEW && navigator.geolocation && !told) { // out on the day, "pizza" means close to us
    const mine = add, out = $('#found'); out.innerHTML = '<p class="mute" style="margin-top:12px">Finding where you are…</p>'; startGPS(); for (let k = 0; k < 12 && !here() && watch != null; k++) await sleep(250); if (add !== mine || add.kind !== c || !$('#found')) return; }
  if (add.i == null && !wide && !add.swap && live(day) && pos && here() && !sim) { leftN = 3; lastAuto = 0; onPos(); } // already walked off from the last stop? then the clock starts now
  const rank = (l, was) => { let r = wide || add.swap ? l.map(s => ({ s, v: { t: '' } })) : rankOptions(l, day, add.i); if (was) r = was.map(o => r.find(x => x.s.id === o.s.id) || o); else if (c.spot) r = l.map(s => r.find(x => x.s.id === s.id)); add.hits = r; found = [...add.hits.map(x => x.s), ...(Array.isArray(add.near) ? add.near : [])]; drawFound(); }, mine = add; rank(l); if (!l.length) { if (canLook(c, nearPoint())) moreNear(); } else { const still = () => add === mine && add.kind === c && add.near !== 'wait' && !!$('#found'); fetchHours(found.slice(0, 5), () => { if (still()) rank(aroundSpot(options(c.id, city), c.spot), add.hits); }, still); } // new hours change the words, never the order under your finger
}
async function moreNear() { const mine = add; add.near = 'wait'; drawFound(); let r; try { r = await nearby(add.kind, nearPoint()); } catch (e) { r = null; } if (add !== mine) return; if (r) { const got = options(add.kind.id); r = r.filter(x => !got.some(g => E.miles(g.ll, x.ll) < .04)); } add.near = r || 'off'; if (r) found = [...add.hits.map(x => x.s), ...r]; drawFound(); }
const milesAway = m => m < .1 ? 'Right there' : m.toFixed(1) + ' mile' + (m.toFixed(1) === '1.0' ? '' : 's') + ' away';
function drawKind(out) {
  const c = add.kind, l = add.hits, plainly = add.idea || add.swap || add.to === 'any', show = add.all ? l : l.slice(0, 5), plainRow = (s, k) => '<button class="pick" type="button" data-a="hit" data-i="' + k + '"><span><b>' + esc(s.n) + '</b><small>' + esc(s.note || s.a) + '</small></span><span class="plus go">' + ic('chevron-right') + '</span></button>', near = add.near;
  out.innerHTML = (l.length ? '<p class="mute" style="margin:12px 0 2px;font-size:15px">Picked by hand' + (c.spot ? ', closest to ' + esc(c.spot.n) + ' first' : l.some(x => x.me) ? ', closest to you first' : plainly ? '' : ', closest to your route first') + '.</p>' + (add.to === 'any' && l.length > 1 ? '<button class="pick" type="button" data-a="anyof"><span><b>Any of these</b><small>I use the one that is closest to where you already are.</small></span><span class="plus go">' + ic('chevron-right') + '</span></button>' : '') + show.map((x, k) => plainly ? plainRow(x.s, k) : optRow(x, 'hit', k)).join('') + (l.length > show.length ? btn('kindall', 'Show ' + (l.length - show.length) + ' more', '', 'small soft') : '') : '') +
    (!l.length && !c.any && Array.isArray(near) && near.length ? '<p style="margin-top:12px">Nothing on my own list ' + (c.spot ? 'around ' + esc(c.spot.n) : 'for that here') + '.</p>' : '') + (near === 'wait' ? '<p class="mute" style="margin-top:12px">Looking at what is close by…</p>' : near === 'off' ? '<p style="margin-top:12px">' + (navigator.onLine === false ? 'That needs a connection.' : 'The map did not answer. Try again in a minute, or type a name.') + '</p>' : near ? near.length ? '<p class="mute" style="margin:16px 0 2px;font-size:15px">' + (c.say ? esc(c.say) : c.any ? 'Closest on the map.' : near[0].seen ? 'Closest on the city\'s list of open restaurants, chains left out. I cannot vouch for these.' : 'Closest on the map, chains left out. I cannot vouch for these.') + '</p>' + near.map((s, k) => plainRow({ ...s, note: [milesAway(E.miles(nearPoint(), s.ll)), s.a, s.seen].filter(Boolean).join(', ') }, l.length + k)).join('') : '<p style="margin-top:12px">Nothing on the map close by. Try a name or a street.</p>' : !canLook(c, nearPoint()) ? l.length ? '' : '<p style="margin-top:12px">I have nothing for that ' + (c.spot ? 'around ' + esc(c.spot.n) : 'here') + '. Try the name of a place.</p>' : '<div style="margin-top:10px">' + btn('kindnear', ic('search') + 'What else is close by', '', 'small soft') + '</div>');
}
function drawFound() {
  const out = $('#found'), day = dayById(add.d), rest = $('#addrest'); if (!out) return; if (rest) rest.hidden = true; if (add.kind) return drawKind(out);
  const on = f => !add.swap && !add.idea && f.id && dayWith(f.id);
  out.innerHTML = (found.length ? found.map((f, k) => '<button class="pick" type="button" data-a="hit" data-i="' + k + '"' + (on(f) ? ' disabled' : '') + '><span><b>' + esc(f.n) + '</b><small>' + esc([f.a || f.note, f.seen].filter(Boolean).join(', ')) + '</small>' + (on(f) ? '<small class="v">' + ic('check') + '<span>' + tag(on(f), 'On ' + on(f).name) + ' already</span></small>' : f.hours && !add.swap && !add.idea ? '<small>' + esc(hoursText(f, day)) + '</small>' : '') + '</span><span class="plus go">' + ic(on(f) ? 'check' : 'chevron-right') + '</span></button>').join('') : '<p style="margin-top:12px">Nothing by that name in ' + esc(add.where === null ? X.and(Object.values(TRIP.geo.names), 'or') : TRIP.geo.names[add.where || day.city]) + '. Try the street address, or pin it on the map.</p>') + (sheetKey === 'add' ? '<div class="rowb" style="margin-top:10px">' + btn('addpin', ic('map-pin') + (found.length ? 'None of these? Pin it on the map' : 'Pin it on the map'), '', 'small soft') + '</div>' : '');
}
function draftSheet(p) { draft = { id: newId('n'), n: '', k: 'see', t: null, dur: 45, min: 10, keep: 1, ...p, ...(({ k, ...x }) => x)(add.say || {}) }; if (draft.dur < draft.min) draft.min = Math.max(5, Math.round(draft.dur / 10) * 5); drawDraft(add); }
const slotOf = d => d.slot !== undefined ? d.slot : add.i, bareDraft = () => { const { v, slot, seen, others, ask, pickDay, ...s } = draft; return { ...s, n: s.n || 'New stop' }; };
function drawDraft(st) {
  if (st) add = st; const me = add, mine = draft; if (me.to === 'any') { const f = fitOf(draft); if (f) me.d = f.d.id; } const list = me.to === 'list', day = dayById(me.d), v = verdict(day, draft, me.to === 'any' ? null : slotOf(draft)); draft.v = v; const pick = draft.pickDay || v.no && !list && me.to !== 'any', open = draft.ask;
  const who = field('Name', '<input type="text" data-c="dn" value="' + esc(draft.n) + '" autocomplete="off">') + '<label class="f">Kind</label>' + chipset(['food', 'see', 'shop', 'wander'], draft.k, 'dk', x => kName[x]);
  sheet((draft.note ? '<p>' + esc(draft.note) + '</p>' : '') + (draft.a ? '<p class="facts"' + (draft.note ? ' style="margin-top:8px"' : '') + '>' + esc(draft.a) + (hoursText(draft, day) ? '<br>' + esc(hoursText(draft, day)) : '') + (draft.cash ? '<br>Cash only' : '') + '</p>' : '') + (draft.hn ? '<p class="mute" style="margin-top:6px;font-size:15px">' + esc(draft.hn) + '</p>' : '') + (draft.others ? '<button class="link" type="button" data-a="sback">Not this one? See the others</button>' : '') + (open ? who : '') + '<label class="f">How long</label>' + chipset([...new Set([15, 30, 45, 60, 90, 120, draft.dur])].sort((a, b) => a - b), draft.dur, 'dd') +
    (pick ? '<label class="f">Which day</label>' + toChips(me.to, 1) : '') +
    '<p style="margin:16px 0 12px">' + (list ? TOSAY.list : vRow(v, (v.b && !v.shut ? tag(day, day.name) + ' ' : esc(day.name) + ': ') + esc(v.shut || !v.b ? lower(v.t) : 'at ' + v.t) + '.').replace('<small', '<small style="font-size:17px"')) + '</p><div class="rowb">' + btn('dadd', list ? 'Put it on our list' : 'Add it to ' + day.name, !list && !v.b ? 'disabled' : '') + (pick ? '' : btn('another', 'Another day', '', 'soft')) + '</div>' + (open ? '' : '<div class="sec"><details id="who"><summary><span>Change the name or kind</span>' + ic('chevron-down') + '</summary>' + who + '</details></div>'), draft.n || 'New stop', 'draft', () => { draft = mine; drawDraft(me); });
}

/* ---------- IDEAS ---------- */
let fits = new Map(), fitKey = '', fitBusy = false;
const planKey = () => hash(S.days) + (sim ? 's' : '');
function fitOf(s) { // best day and time for an idea
  const n = now(); let best = null; for (const d of S.days) { if (d.city !== E.city(s.ll) || d.date < n.date) continue; const v = verdict(d, s); if (v.b && (!best || (v.no || 0) < (best.v.no || 0) || (v.no || 0) === (best.v.no || 0) && v.b.score < best.v.b.score)) best = { d, v }; }
  return best;
}
/* The same with the day in its color. */
const fitHTML = f => { if (!f || f.v.shut) return esc(fitText(f)); const [, t, rest] = f.v.t.match(/^([^,]+),?\s*(.*)$/); return tag(f.d, f.d.name.slice(0, 3) + ' ' + t) + ' ' + esc([f.who, rest].filter(Boolean).join(', ')); };
const fitText = f => !f ? 'Not near anything on the plan.' : f.v.shut ? 'Closed or closing whenever you could go.' : (f.who ? f.who + ', ' : '') + f.d.name + ' at ' + f.v.t + '.';
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
async function fillFits() { // worked out a few at a time so scrolling stays smooth
  if (fitBusy) return; fitBusy = true;
  try { for (;;) { const k = planKey(); if (k !== fitKey) { fits = new Map(); fitKey = k; } const id = tab === 'ideas' && $$('#v-ideas [data-fit]').map(x => x.dataset.fit).find(x => !fits.has(x)); if (!id) break; const s = ideaBy(id); let f = null; if (s && anyOf(s)) { for (const x of optionsFor(s)) { const g = fitOf({ ...x, keep: s.keep }); if (g && (!f || (g.v.no || 0) < (f.v.no || 0) || (g.v.no || 0) === (f.v.no || 0) && g.v.b.score < f.v.b.score)) f = { ...g, who: x.n }; await sleep(4); } } else if (s) f = fitOf(s); fits.set(id, f); const el = document.querySelector('[data-fit="' + id + '"]'); if (el) { el.className = 'v ' + vKind(f && f.v); el.innerHTML = vIcon(f && f.v) + '<span>' + fitHTML(f) + '</span>'; } await sleep(8); } } finally { fitBusy = false; }
}
const anyOf = s => s.st === 'any', optionsFor = s => { const u = placed(), mine = new Set(S.ideas.map(x => x.id)); return aroundSpot(options(s.cat, s.city), s.spot).filter(x => !u.has(x.id) && !mine.has(x.id)); };
const waiting = () => { const u = placed(), tw = twins(); return S.ideas.filter(s => (s.ll || anyOf(s)) && s.st !== 'look' && !s.no && !u.has(s.id) && !tw.has(s.id) && !shutSay(s)); };
const KEEP = ['If there is time', 'Would like', 'Must do'];
const wishText = s => [E.span(s.dur), s.keep === 2 ? 'must do' : s.keep === 0 ? 'if there is time' : '', s.tm === 'at' ? 'booked for ' + E.clock(s.t) + (s.on ? ' ' + dayById(s.on).name : '') : s.on ? 'on ' + dayById(s.on).name : ''].filter(Boolean).join(', ');
function planBlock(apart) { // what to do with the list
  const w = waiting().length, look = S.ideas.filter(s => s.st === 'look').length, lost = S.ideas.filter(s => !s.ll && s.st !== 'look' && !anyOf(s)).length, on = S.days.filter(d => !begun(d)).reduce((n, d) => n + free(d).length, 0), box = (h, p, b, m, i = 'calendar-days') => h ? card(i, h, (p ? '<p>' + p + '</p>' : '') + (b ? '<div class="rowb"' + (p ? '' : ' style="margin-top:12px"') + '>' + b + '</div>' : '') + (m ? '<p class="mute">' + m + '</p>' : '')) : card('triangle-alert', m, '');
  const miss = lost ? (lost === 1 ? 'One place could not be found. Tap it below to help.' : lost + ' places could not be found. Tap them below to help.') : '';
  if (look && !lookOff) return box('Finding ' + (look === 1 ? 'one more place' : look + ' more places') + '…', 'You can plan once they are all found.', '', '', 'search');
  if (look && !apart) return box((look === 1 ? 'One place is' : look + ' places are') + ' waiting to be looked up', (navigator.onLine === false ? 'There is no connection. I look ' + (look === 1 ? 'it' : 'them') + ' up as soon as there is one.' : 'Place search is not answering. I keep trying.') + ' Everything else works.', btn('lookagain', 'Try now', '', 'small soft'), '', navigator.onLine === false ? 'wifi-off' : 'search') + planBlock(true);
  if (!own()) return w ? box(w === 1 ? 'One place on your list is not on a day yet' : w + ' places on your list are not on a day yet', '', btn('planfill', w === 1 ? 'Fit it in' : 'Fit them in', '', 'small'), miss) : miss ? box('', '', '', miss) : '';
  if (!w && !on) return miss ? box('', '', '', miss) : '';
  const way = (act, h, p, c) => '<button class="way2 ' + c + '" type="button" data-a="' + act + '"><b>' + h + '</b><span>' + p + '</span></button>';
  return card('calendar-days', on ? 'Build the days again' : 'Build our days', '<p>I group places by neighborhood and work around opening hours and daylight. Meals at mealtimes, coffee and snacks in between, and something to do between food stops.</p>' +
    way('planeasy', 'A good pace', 'Proper meals and time to wander. What does not suit the day waits on the list.', 'go') + way('planall', 'As much as fits', 'Early starts, late nights, every place I can reach.', '') + (miss ? '<p class="mute">' + miss + '</p>' : '')) +
    (on && w ? box(w === 1 ? 'One place is not on a day' : w + ' places are not on a day', 'I can fit ' + (w === 1 ? 'it' : 'them') + ' in and keep the days you have.', btn('planfill', w === 1 ? 'Fit it in' : 'Fit them in', '', 'small soft'), '', 'plus') : '');
}
let ideaView = 'list', pickCity = '';
const allPicked = () => [...S.ideas, ...(own() ? S.days.flatMap(free).filter(s => s.k !== 'wander' && !S.ideas.some(i => i.id === s.id)) : [])];
/* A pick: its name opens it, the plus puts it on the list and takes it off again. */
function pickRow(s) {
  const on = dayWith(s.id), mine = S.ideas.some(i => i.id === s.id && !i.no), D = 'data-id="' + esc(s.id) + '"';
  return '<div class="pkr"><button class="b" type="button" data-a="idea" ' + D + '><b>' + esc(s.n) + '</b><small>' + esc(s.note || '') + '</small><small class="at">' + esc([areaOf(s), E.span(s.dur)].filter(Boolean).join(', ')) + '</small></button>' + (on ? '<span class="plus on">' + tag(on, on.name.slice(0, 3)) + '</span>' : '<button class="plus' + (mine ? ' on' : '') + '" type="button" data-a="' + (mine ? 'untake' : 'take') + '" ' + D + ' aria-label="' + (mine ? 'Take ' + esc(s.n) + ' off your list' : 'Put ' + esc(s.n) + ' on your list') + '">' + ic(mine ? 'check' : 'plus') + '</button>') + '</div>';
}
const DISHES = { pizza: 'pizza', cheesesteak: 'sandwich', pork: 'sandwich', sandwich: 'sandwich', deli: 'sandwich', bagel: 'bagel', dumplings: 'dumplings', noodles: 'dumplings', chinese: 'dumplings', dimsum: 'dumplings', ramen: 'dumplings', pho: 'dumplings', thai: 'thai', korean: 'korean', indian: 'indian', mexican: 'mexican', burger: 'burger', hotdog: 'hotdog', italian: 'italian', sushi: 'sushi' };
/* A place you typed in may be one the guide knows: then the planner gets to know what it is and when it is open. */
const knownOf = s => { const l = [...guide(), ...extras()]; return l.find(x => x.id === s.id) || s.ll && s.n && l.find(x => x.ll && E.miles(x.ll, s.ll) < .3 && [x.n, ...(x.aka || [])].some(n => loose(n) === loose(s.n))) || null; };
const learned = s => { const g = knownOf(s); if (!g) return s; for (const m of [P.kinds, P.dishes]) if (!m.has(s.id) && m.has(g.id)) m.set(s.id, m.get(g.id)); if (P.bars.has(g.id)) P.bars.add(s.id); const x = {}; for (const k of ['sw', 'pm', 'am']) if (g[k] && !s[k]) x[k] = g[k]; if (!s.hours && g.hours && s.tm !== 'at') { x.hours = g.hours; if (g.hn) x.hn = g.hn; } return { ...s, ...x }; };
/* Which treat it is, so the planner knows coffee from ice cream. */
const treatMap = t => { const g = t.guide || {}, of = (c = []) => c.includes('coffee') ? c.includes('bakery') ? 'cafe' : 'coffee' : c.includes('candy') ? 'candy' : c.includes('icecream') ? 'ice' : c.includes('donut') ? 'donut' : c.some(x => ['bakery', 'waffle', 'pretzel'].includes(x)) ? 'bake' : c.includes('diner') ? 'diner' : ''; return new Map([...(g.places || []).map(s => [s.id, of(s.c)]), ...Object.entries(g.also || {}).map(([id, c]) => [id, of(c)])].filter(x => x[1])); };
const dishMap = t => { const g = t.guide || {}, of = c => [...new Set((c || []).map(x => DISHES[x]).filter(Boolean))]; return new Map([...(g.places || []).map(s => [s.id, of(s.c)]), ...Object.entries(g.also || {}).map(([id, c]) => [id, of(c)])]); };
function freshHours() { for (const s of [...S.ideas, ...S.days.flatMap(d => d.stops), ...S.cut]) if (!s.hours && !P.stays(s)) { const g = guide().find(x => x.id === s.id); if (g && g.hours) { s.hours = clone(g.hours); s.hn = g.hn; delete s.unsure; delete s.u; } } }
/* Every place that was ever on the list or a day: {id: {s: the place, a: when it came, g: when it went}}. Kept on this phone, and starting over leaves it alone.
   Places that went before this was kept left only a mark in what the two phones share. One of the known places still has its name; one that was typed in has just its time. */
let pastAll = null; const pastBox = () => pastAll || (pastAll = store.get('lz.all') || {}), aPlace = s => s && s.n && s.k !== 'wander' && !P.stays(s);
function keepPast() {
  if (sim || !S || PREVIEW) return; const B = pastBox(), t = Date.now(), was = JSON.stringify(B), here = new Set(), put = (s, g) => { const { fit, auto, ...x } = untimed(s), o = B[s.id]; B[s.id] = { s: x, a: o ? o.a : t, g: g ? (o && o.g) || t : 0 }; };
  for (const s of allPicked()) if (aPlace(s)) { here.add(s.id); put(s, 0); } for (const s of S.cut) if (aPlace(s) && !here.has(s.id)) { here.add(s.id); put(s, 1); }
  const C = SH && SH.c || {}, first = new Set(given().map(s => s.id)), when = c => c && c[0] > 1.7e12 ? c[0] : 0;
  for (const id in B) if (!here.has(id) && !B[id].g) B[id].g = when(C['I|' + id]) || t;
  for (const k in C) { const m = /^(I|(own|mine)\|[SC])\|(.+)$/.exec(k), id = m && m[3]; if (!m || B[id] || C[k][0] < 1e12 || m[2] === 'mine' && first.has(id) || /^w[0-9a-z]{11,}$/.test(id)) continue;
    const s = C[k][2] ? C[k][2].s : pickOf(id); if (s ? !aPlace(s) : !/^[in][0-9a-z]{11,}$/.test(id)) continue; B[id] = { s: s ? untimed(s) : null, a: /^[in][0-9a-z]{11,}$/.test(id) ? parseInt(id.slice(1, 9), 36) : when(C[k]), g: when(C[k]) || 1 }; }
  if (JSON.stringify(B) !== was) store.set('lz.all', B);
}
const dayStamp = t => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
function pastLists() { // by city, in one fixed order, so nothing jumps when you put one back
  const B = Object.values(pastBox()), l = B.filter(x => x.s).map(x => ({ ...x, on: dayWith(x.s.id), li: S.ideas.some(i => i.id === x.s.id && !i.no) })).sort((a, b) => a.s.n.localeCompare(b.s.n)), city = x => x.s.city || (x.s.ll ? E.city(x.s.ll) : '');
  return { l, off: l.filter(x => !x.on && !x.li), lost: B.filter(x => !x.s).length, by: [['New York', 'nyc'], ['Philadelphia', 'phl'], ['Somewhere else', '']].map(([n, c]) => [n, l.filter(x => c ? city(x) === c : !['nyc', 'phl'].includes(city(x)))]).filter(x => x[1].length) };
}
function pastSheet() {
  const { l, off, lost, by } = pastLists(), say = x => [x.on ? 'On ' + x.on.name : x.li ? 'On your list' : 'Taken off' + (x.g > 1.7e12 ? ' ' + dayStamp(x.g) : '')].join('');
  sheet(!l.length && !lost ? '<p style="margin-top:4px">Nothing yet. Every place you add shows up here, and stays here when you take it off.</p>' :
    '<p style="margin-top:4px">' + plural(l.length, 'place') + ' so far. ' + (off.length ? (l.length - off.length) + ' on your list or a day now, ' + off.length + ' taken off.' : 'All of them are on your list or a day.') + '</p>' +
    (l.length ? '<div class="rowb" style="margin-top:14px">' + (off.length ? btn('pastall', 'Put back all ' + off.length) : '') + btn('pastcopy', 'Copy the list', '', 'soft') + '</div>' : '') +
    by.map(([n, x]) => '<div class="sec"><h3>' + n + '<i class="n">' + x.length + '</i></h3>' + x.map(y => '<div class="pkr"><div class="b"><b>' + esc(y.s.n) + '</b><small>' + esc(say(y)) + '</small></div>' + (y.on || y.li ? '<span class="plus on">' + ic('check') + '</span>' : '<button class="plus" type="button" data-a="pastback" data-id="' + esc(y.s.id) + '" aria-label="Put ' + esc(y.s.n) + ' back on your list">' + ic('plus') + '</button>') + '</div>').join('') + '</div>').join('') +
    (lost ? '<div class="note" style="margin-top:18px">' + (lost === 1 ? 'One more place you typed in was' : lost + ' more places you typed in were') + ' taken off before the app kept this list, so ' + (lost === 1 ? 'its name is' : 'their names are') + ' gone.</div>' : ''), 'Every place so far', 'past', pastSheet);
}
function pastBack(ids) { const B = pastBox(); for (const id of ids) { const x = B[id]; if (!x || !x.s || dayWith(id)) continue; const i = S.ideas.find(s => s.id === id); if (i) { delete i.no; continue; } const s = clone(x.s); S.ideas.push({ ...s, st: s.st && s.st !== 'look' ? s.st : s.ll ? 'ok' : s.cat ? 'any' : 'none' }); S.cut = S.cut.filter(c => c.id !== id); } }
/* The whole list in one place: everything that was ever added, by city and by kind. A check means it is in when the days get built; a plus means it was left out and waits here. */
const shutSay = s => { const t = plain(s.n || ''), x = ((TRIP.guide || {}).shut || []).find(x => new RegExp('^(?:' + x[0] + ')\\b', 'i').test(t)); return x ? x[1] : ''; };
const twinKey = s => anyOf(s) ? '' : (s.city || (s.ll ? E.city(s.ll) : '')) + '|' + loose(s.n || ''), twins = () => { const seen = new Map(), out = new Set(), l = allPicked().filter(x => !x.no), on = placed(); for (const s of [...l.filter(x => on.has(x.id)), ...l.filter(x => !on.has(x.id))]) { const k = twinKey(s); if (!k || k.endsWith('|')) continue; if (seen.has(k) && seen.get(k) !== s.id) out.add(s.id); else seen.set(k, s.id); } return out; }; // the same name twice in one city counts once
const KINDS = [['meal', 'Places to eat'], ['sweet', 'Sweets and coffee'], ['bar', 'Bars'], ['see', 'Sights and walks'], ['shop', 'Shops']];
const wholeList = () => { const l = allPicked(), has = new Set(l.map(s => s.id)); return [...l, ...S.cut.filter(s => s.k !== 'wander' && !has.has(s.id))].sort((x, y) => x.n.replace(/^the /i, '').localeCompare(y.n.replace(/^the /i, ''))); };
const isOut = s => !dayWith(s.id) && (!!s.no || !S.ideas.includes(s) || !!shutSay(s));
function listRow(s, few, tw, some) {
  const day = dayWith(s.id), out = isOut(s), look = s.st === 'look', any = anyOf(s), none = !s.ll && !look && !any && !day, gone = shutSay(s), twin = !out && !gone && tw.has(s.id), D = 'data-id="' + esc(s.id) + '"', f = fits.get(s.id), say = (c, i, t) => '<small class="v ' + c + '">' + (i ? ic(i) : '') + '<span>' + t + '</span></small>';
  const wish = [s.keep === 2 ? 'must do' : s.keep === 0 ? 'if there is time' : '', s.tm === 'at' ? 'booked for ' + E.clock(s.t) : '', s.on && !day ? dayById(s.on).name : ''].filter(Boolean).join(', '), facts = [any || !s.ll ? '' : areaOf(s), any || look || none ? '' : E.span(s.dur), wish, gone || day || look || none ? '' : out ? 'left out' : some && !few && !twin ? 'not on a day' : ''].filter(Boolean).join(', ');
  return '<div class="pkr li' + (out || gone ? ' out' : '') + '"><button class="b" type="button" data-a="idea" ' + D + '><b>' + esc(s.n) + '</b>' + (facts ? '<small>' + esc(cap(facts)) + '</small>' : '') +
    (gone ? say('no', 'ban', esc(gone)) : day ? say('ok', '', tag(day, 'On ' + day.name)) : look ? lookOff ? say('no', 'search', 'Waiting for place search. Tap to pin it yourself.') : say('', 'search', 'Looking it up…') : none ? say('no', 'triangle-alert', 'I could not find this one. Tap to help.') : out ? '' : (s.guess ? say('no', 'triangle-alert', 'My best guess. Tap if it is the wrong place.') : '') + (twin ? '<small>On here twice, so I plan it once</small>' : any ? '<small>Any good one. I use whichever is closest, or tap to choose.</small>' : few ? f === undefined ? '<small class="v" data-fit="' + esc(s.id) + '">Checking where it fits…</small>' : vRow(f && f.v, fitHTML(f), 'data-fit="' + esc(s.id) + '"') : '')) +
    '</button><button class="plus' + (out || gone ? '' : ' on') + '" type="button" data-a="' + (gone ? 'untake' : out ? 'take' : 'leave') + '" ' + D + ' aria-label="' + (gone ? 'Take ' + esc(s.n) + ' off the list' : out ? 'Put ' + esc(s.n) + ' back in' : 'Leave ' + esc(s.n) + ' out') + '">' + ic(gone ? 'x' : out ? 'plus' : 'check') + '</button></div>';
}
function listBlocks() {
  const all = wholeList(), shutF = new Set($$('#idrest details.lk:not([open])').map(d => d.id)), outs = all.filter(isOut).length, some = S.days.some(d => free(d).length), few = waiting().length <= 8 && some, tw = twins(), city = s => s.city || (s.ll ? E.city(s.ll) : dayWith(s.id) ? dayWith(s.id).city : ''), names = TRIP.geo.names;
  const fold = (id, h, l) => l.length ? '<details class="pk lk" id="' + id + '"' + (shutF.has(id) ? '' : ' open') + '><summary><span>' + h + '</span><em>' + l.length + '</em>' + ic('chevron-down') + '</summary>' + l.map(s => listRow(s, few, tw, some)).join('') + '</details>' : '', lost = all.filter(s => !names[city(s)]);
  return '<div class="blk"><h2>Every place<i class="n">' + all.length + '</i></h2><p class="mute">' + (outs ? (all.length - outs) + ' in, ' + outs + ' left out. ' : '') + 'A check means I use it when I build the days. Tap the check to leave a place out. It stays on this list.</p></div>' + (lost.length ? fold('li-x', 'No place yet', lost) : '') +
    Object.keys(names).map(c => { const l = all.filter(s => city(s) === c); return l.length ? '<div class="blk"><h2>' + esc(names[c]) + '<i class="n">' + l.length + '</i></h2>' + KINDS.map(([k, h]) => fold('li-' + c + '-' + k, h, l.filter(s => P.group(s) === k))).join('') + '</div>' : ''; }).join('');
}
/* Once, after the update that made this one list: what was taken off before comes back as left out, so the list is complete. */
function gather() { if (store.get('lz.full') || sim || PREVIEW) return; const has = new Set([...S.ideas, ...S.cut].map(s => s.id)), l = Object.values(pastBox()).filter(x => x.s && !has.has(x.s.id) && !dayWith(x.s.id)).map(x => x.s.id); store.set('lz.full', 1); if (l.length) { pastBack(l); for (const s of S.ideas) if (l.includes(s.id)) s.no = 1; } save(); if (tab === 'ideas' && $('#sheet').hidden) renderIdeas(); }
function renderIdeas() {
  const el = $('#v-ideas'), top = el.scrollTop, u = placed(), k = planKey(), O = own(), some = !O || S.days.some(d => free(d).length); if (k !== fitKey) { fits = new Map(); fitKey = k; }
  const say = (c, i, t) => '<small class="v ' + c + '">' + ic(i) + '<span>' + t + '</span></small>', row = s => { const f = fits.get(s.id), day = u.has(s.id) && dayWith(s.id), look = s.st === 'look', any = anyOf(s), none = !s.ll && !look && !any, w = O || s.keep !== 1 || s.on || s.tm === 'at' ? cap(wishText(s)) : '';
    return '<button class="pick k" type="button" data-a="idea" data-id="' + esc(s.id) + '"><i>' + ic(kIcon[s.k] || 'map-pin') + '</i><span><b>' + esc(s.n) + '</b>' + (any ? '<small>Any good one. I use whichever is closest, or tap to choose.</small>' : s.note || s.a ? '<small>' + esc(s.note || s.a) + '</small>' : '') + (w && !none && !look && S.ideas.includes(s) ? '<small>' + esc(w) + '</small>' : '') + (s.guess && !day ? say('no', 'triangle-alert', 'My best guess. Tap if it is the wrong place.') : '') + (day ? '<small class="v ok">' + ic('check') + '<span>' + tag(day, 'On ' + day.name) + '</span></small>' : look ? lookOff ? say('no', 'search', 'Waiting for place search. Tap to pin it yourself.') : say('', 'search', 'Looking it up…') : none ? say('no', 'triangle-alert', 'I could not find this one. Tap to help.') : s.no ? say('no', 'ban', 'You took this off the plan') : some ? f === undefined ? '<small class="v" data-fit="' + esc(s.id) + '">Checking where it fits…</small>' : vRow(f && f.v, fitHTML(f), 'data-fit="' + esc(s.id) + '"') : '') + '</span><span class="plus go">' + ic('chevron-right') + '</span></button>'; };
  const cut = S.cut.filter(s => !u.has(s.id));
  const sig = ideaTo + now().date + canStop(), f0 = $('#ideaform'); if (!f0 || f0.dataset.sig !== sig) { const v = f0 ? $('#ideabox').value : ''; el.innerHTML = '<div id="idtop"></div><div class="wrap" id="idseg"></div><div class="wrap" id="idadd">' + boxForm('ideaform', 'ideabox', ideaTo) + '<p class="mute" style="margin-top:10px;font-size:15px">' + (ideaTo === 'list' ? 'One at a time, or paste a whole list. Details work too: the zoo, 2 hours, must do, Wed 1pm.' : ideaTo === 'any' ? TOSAY.any : 'I look it up and show when it fits on ' + dayById(ideaTo).name + '.') + '</p></div><div class="wrap" id="idrest"></div>'; $('#ideaform').dataset.sig = sig; $('#ideabox').value = v; grow($('#ideabox')); } // the box stays put while the rest is drawn again, so typing is never cut off
  $('#idtop').innerHTML = topBar('<b>' + esc(TRIP.title) + '</b>' + moreBtn) + wall(0, 'Ideas', O ? 'Everything you two want to do. I sort it into days.' : 'Anything you two want to do. I find it and show where it fits.', 'bulb', canShare() ? '<button class="pill" type="button" data-a="together">' + ic('users') + '<span id="shareline">' + esc(shareTitle()) + '</span></button>' : '');
  const seg = (l, cur, act) => '<div class="seg2" role="group">' + l.map(([v, t, n]) => '<button type="button" data-a="' + act + '" data-v="' + v + '" aria-pressed="' + (v === cur) + '">' + t + (n ? '<i>' + n + '</i>' : '') + '</button>').join('') + '</div>';
  $('#idseg').innerHTML = seg([['list', 'Our list', wholeList().length], ['picks', 'Local picks']], ideaView, 'iview'); $('#idadd').hidden = ideaView === 'picks';
  if (ideaView === 'picks') { const city = pickCity || (dayOf(now().date) || {}).city || S.days[0].city, open = $$('#idrest details.pk').length ? $$('#idrest details.pk[open]').map(d => d.id) : null, L = cityPicks(city);
    $('#idrest').innerHTML = '<p class="mute" style="margin-top:14px">My picks for you two. The plus puts one on your list. Tap a name to read more, and to see which guide backs it up, if one does.</p>' + seg(Object.keys(TRIP.geo.names).map(k => [k, TRIP.geo.names[k]]), city, 'pcity') +
      L.map(([h, say, ids], i) => '<details class="pk" id="pk-' + city + i + '"' + ((open && open.some(d => d.startsWith('pk-' + city)) ? open.includes('pk-' + city + i) : open && $('#pk-' + city + '0') ? false : !i) ? ' open' : '') + '><summary><span>' + h + (say ? '<small>' + say + '</small>' : '') + '</span><em>' + ids.length + '</em>' + ic('chevron-down') + '</summary>' + ids.map(id => { const s = pickOf(id); return s ? pickRow(s) : ''; }).join('') + '</details>').join('') + '<div style="height:26px"></div>';
    el.scrollTop = top; return; }
  $('#idrest').innerHTML = planBlock() +
    (O && wholeList().length ? listBlocks() : '<div class="blk"><h2>Your list</h2>' + (S.ideas.length ? '<div style="margin-top:10px">' + S.ideas.map(row).join('') + '</div>' : '<p class="mute">' + (O ? 'Your days get built from what is here. Add places above, or look through Local picks.' : 'Nothing yet. What you add above lands here, and you can put it on a day whenever you are ready.') + '</p>' + btn('picks', ic('lightbulb') + 'See Local picks', 'style="margin-top:12px"', 'small soft')) + '</div>') +
    (!O && cut.length ? '<div class="blk"><h2>Taken off the plan</h2><div style="margin-top:10px">' + cut.map(row).join('') + '</div></div>' : '') +
    (O && (S.ideas.length || cut.length || S.days.some(d => !begun(d) && free(d).length)) ? '<div class="blk">' + btn('askwipe', ic('trash-2') + 'Clear everything and start over', '', 'small soft') + '</div>' : '') +
    (O && !wholeList().length && Object.keys(pastBox()).length ? '<div class="blk">' + btn('past', ic('clock') + 'Every place so far', '', 'small soft') + '</div>' : '');
  el.scrollTop = top; fillFits();
}
const plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’.]/g, ''), SMALL = /^(the|and|for|street|avenue|ave|in|of|on|at|st)$/;
const sureOf = (q, p) => { const hay = plain(p.n + ' ' + p.a); return plain(q).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !SMALL.test(w) && !new RegExp(Object.values(TRIP.geo.words).join('|'), 'i').test(w)).every(w => hay.includes(w) || hay.includes(w.replace(/s$/, ''))); };
const tidy = n => /[A-Z]/.test(n) ? n : n.replace(/(^|\s)([a-z])/g, (m, a, c) => a + c.toUpperCase()); // typed in a hurry
const nameFor = (s, f) => f.n && (s.n.length < 3 || !/[A-Z]/.test(s.n) && sureOf(s.q, f) && f.n.length < 36) ? f.n : tidy(s.n);
const cleanLine = l => l.replace(/^\s*(?:[-*•–]|\d{1,2}[.)])\s*/, '').trim();
const bareName = t => plain(t).replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|of|at|and|in)\b/g, ' ').replace(new RegExp('\\b(' + Object.values(TRIP.geo.words).join('|') + ')\\b', 'g'), ' ').replace(/\s+/g, ' ').trim();
const stem = t => bareName(t).replace(/ (shops?|stores?|bookstore|books|market|tree|lights|cafe|restaurant|bar|station|terminal|hall|pizza|pizzeria|deli|delicatessen|bagels|bakery|diner|records|steaks|tavern|saloon)$/, '');
const loose = t => stem(t).split(' ').map(w => w.length > 3 ? w.replace(/s$/, '') : w).join(' '); // a name typed without its 's still counts
const known = q => { const b = loose(q); if (b.length < 3) return null; const key = t => loose(t).split(' ').sort().join(' '), w = key(q), all = [...given(), ...TRIP.ideas, ...guide()], s = all.find(s => loose(s.n) === b) || all.find(s => key(s.n) === w || (s.aka || []).some(t => key(t) === w)); if (!s) return null; const { c, aka, ...x } = s; return plainly(withHours(untimed(x))); }; // something the suggested plan already knows well
/* A detail after a comma: "2 hours", "must do", "Wed 8pm", "lunch". Null when it is anything else. */
function hint(t) {
  const o = {}; let r = ' ' + t.toLowerCase().replace(/[.!]/g, '') + ' '; const eat = (re, f) => { r = r.replace(re, (...m) => { f(m); return ' '; }); }, span = m => { o.len = 1; o.dur = Math.max(5, Math.min(600, Math.round(m))); o.min = Math.max(5, Math.round(o.dur / 10) * 5); };
  eat(/ (?:about |around |for )?(\d+(?:\.\d+)?) ?(?:h|hrs?|hours?)(?: (?:and )?(\d+) ?(?:m|mins?|minutes?))? /, m => span(m[1] * 60 + +(m[2] || 0))); eat(/ (?:about |around |for )?(\d+) ?(?:m|mins?|minutes?) /, m => span(+m[1])); eat(/ (?:for )?half an hour /, () => span(30)); eat(/ (?:for )?an hour /, () => span(60));
  eat(/ (?:must(?: (?:do|see|eat|go|have))?|definitely|have to|a must) /, () => { o.keep = 2; }); eat(/ (?:maybe|optional|if (?:there is|theres|there's|we have) time) /, () => { o.keep = 0; });
  eat(/ (?:at |booked for |booked )?(\d{1,2})(?::(\d\d))? ?([ap])m? /, m => { if (+m[1] > 12) return; o.t = (+m[1] % 12 + (m[3] === 'p' ? 12 : 0)) * 60 + +(m[2] || 0); if (o.t < 240) o.t += 1440; o.tm = 'at'; });
  eat(/ (?:on )?(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|nes|ur)?(?:day)? /, m => { const d = S.days.find(x => x.name.toLowerCase().startsWith(m[1])); if (d) o.on = d.id; });
  eat(/ (?:for )?(breakfast|brunch|lunch|dinner) /, m => { o.u = { breakfast: [480, 690], brunch: [570, 780], lunch: [690, 900], dinner: [1050, 1320] }[m[1]]; o.k = 'food'; });
  return r.trim() || !Object.keys(o).length ? null : o;
}
function readLine(l) {
  const say = {}, notes = [], dash = l.split(/\s+[-–—]\s+/); let n = dash.shift().split(/\s*[,(]\s*|\)\s*/).filter(Boolean).filter((b, i) => { const h = i && hint(b); if (h) Object.assign(say, h); return !h; }).join(', ');
  for (const d of dash) { const left = d.split(/\s*,\s*/).filter(b => { const h = hint(b); if (h) Object.assign(say, h); return !h; }).join(', '); if (left) notes.push(left); }
  const m = n.match(/^(.{3,}?)\s+((?:(?:on\s+)?(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\s+)?(?:at\s+)?\d{1,2}(?::\d\d)?\s*[ap]m)$/i), h = m && hint(m[2]); if (h) { Object.assign(say, h); n = m[1]; }
  return { n: n.slice(0, 80), note: notes.join('. ').slice(0, 200), say };
}
const STREET = /\b(st|street|ave|avenue|rd|road|blvd|pl|place|sq|square|east|west|north|south|side|village|\w*town|heights|hill)\b/i, area = x => TRIP.geo.areas && new RegExp('\\b(' + TRIP.geo.areas + ')\\b', 'i').test(x);
const oneOrMany = l => { const b = l.split(/\s*,\s*/).filter(Boolean), city = new RegExp('^(' + Object.values(TRIP.geo.words).join('|') + ')$', 'i'); return b.length >= 3 && !/\s[-–—]\s/.test(l) && b.every(x => !/\d/.test(x) && !hint(x) && !STREET.test(x) && !area(x) && !city.test(x)) ? b : [l]; }; // a list dictated on one line
function addIdeas(text, extra = {}) {
  const lines = text.split(/\n/).map(cleanLine).filter(l => l.length > 1).flatMap(oneOrMany).slice(0, 60); if (!lines.length) return; let n = 0, dup = '';
  for (const l of lines) {
    const p = fromLink(l), x = p ? { n: p.n, note: '', say: {} } : readLine(l), k = p ? null : known(x.n), on = k && dayWith(k.id), old = S.ideas.find(i => !anyOf(i) && (k ? i.id === k.id : bareName(i.n) === bareName(x.n) && bareName(x.n))); if (!x.n) continue; x.say = { ...extra, ...x.say };
    if (on) { dup = k.n + ' is already on ' + on.name; continue; } if (old) { Object.assign(old, x.say); if (old.no) { delete old.no; n++; } else dup = old.n + ' is already on the list'; continue; }
    const c = !p && !k && catOf(x.n); if (c && aroundSpot(options(c.id, c.city), c.spot).length) { S.ideas.push({ id: newId('i'), n: c.n, cat: c.id, st: 'any', k: c.k || 'food', dur: c.dur || 45, min: c.min || 15, keep: 1, t: null, ll: null, ...(c.spot ? { city: c.city, spot: c.spot, n: c.n + ' around ' + c.spot.n } : c.city ? { city: c.city, n: c.n + ' in ' + TRIP.geo.names[c.city] } : {}), ...x.say }); n++; continue; }
    const base = { id: newId('i'), n: x.n, note: x.note, k: 'see', t: null, dur: 45, min: 10, keep: 1, ll: null }; S.cut = S.cut.filter(c => !k || c.id !== k.id);
    S.ideas.push({ ...(k ? { ...untimed(k), st: 'ok', ...(x.note ? { note: x.note } : {}), ...x.say } : p ? { ...base, ll: p.ll, st: 'ok', ...x.say } : { ...base, ...x.say, st: 'look', q: x.n, say: x.say }) }); n++;
  }
  save(); render(); toast([n === 1 ? 'Added to your list' : n ? n + ' places added' : '', dup].filter(Boolean).join('. ')); lookUp();
}
let looking = false, lookOff = false, lookT = 0, lookN = 0, lookBad = ''; // lookOff: place search is not answering, so the rest of the list waits for it
async function lookUp() {
  if (looking || PREVIEW) { if (PREVIEW) { S.ideas.forEach(s => { if (s.st === 'look') s.st = 'none'; }); save(); if (tab === 'ideas') renderIdeas(); } return; } looking = true; clearTimeout(lookT); const off = new Set(), dead = new Set(), redraw = () => { if (tab === 'ideas' && $('#sheet').hidden) renderIdeas(); };
  try { for (;;) { const left = S.ideas.filter(x => x.st === 'look' && !off.has(x.id)), s = left.find(x => x.id !== lookBad) || left[0]; if (!s) break; const all = Object.keys(TRIP.geo.box), cities = all.slice().sort((a, b) => new RegExp(TRIP.geo.words[b], 'i').test(s.q) - new RegExp(TRIP.geo.words[a], 'i').test(s.q)), names = new RegExp('\\b(' + Object.values(TRIP.geo.words).join('|') + ')\\b', 'gi'); let r = null; try { r = await search(s.q.replace(names, '').trim() || s.q, cities, dead); if (!dead.size) { lookOff = false; lookN = 0; } } catch (e) { if (e.down) { if (!off.size) lookBad = s.id; off.add(s.id); continue; } } if (s.st !== 'look') continue; // found or pinned by hand meanwhile
    if (r && r.length) { const f = r[0], note = s.note; Object.assign(s, facts(f), { a: f.a, st: 'ok', guess: !sureOf(s.q, f), n: nameFor(s, f), note }, s.say || {}); if (f.n && f.n.toLowerCase() !== s.n.toLowerCase()) s.a = [f.n, f.a].filter(Boolean).join(', '); } else { s.st = 'none'; s.n = tidy(s.n); }
    save(); redraw(); } } finally { looking = false; }
  const wait = S.ideas.some(x => x.st === 'look'); if (fitSoon) { fitSoon = false; if (!wait && tab === 'ideas' && $('#sheet').hidden && waiting().length) planRun(false); } if (wait !== lookOff) { lookOff = wait; redraw(); } if (wait) lookT = setTimeout(lookUp, Math.min(3e5, 3e4 * 2 ** lookN++));
  if (!dead.size) for (const s of S.ideas.filter(anyOf)) await fetchHours(optionsFor(s));
}
const ideaBy = id => [...S.ideas, ...S.cut].find(s => s.id === id) || pickOf(id);
function ideaSheet(id) {
  const s = ideaBy(id); if (!s) return; if (anyOf(s)) return anySheet(id); const on = dayWith(id); if (on) { planDay = on.id; return stopSheet(id); }
  const mine = S.ideas.some(x => x.id === id), D = 'data-id="' + esc(id) + '"', n = now(), city = s.ll && E.city(s.ll), days = s.ll ? S.days.filter(d => d.city === city && d.date >= n.date).map(d => ({ d, v: verdict(d, s) })) : [];
  const wish = !mine || !s.ll ? '' : wishParts(s, days.map(x => x.d)) + '<div class="sec"><h3>Kind</h3>' + chipset(['food', 'see', 'shop', 'wander'], s.k, 'ikind', v => kName[v], D) + '</div>';
  const where = days.length ? '<div class="sec"><h3>' + (own() && mine ? 'Or put it on a day yourself' : 'Where it could go') + '</h3>' + days.map(({ d, v }) => '<button class="pick" type="button" data-a="put" ' + D + ' data-d="' + d.id + '"' + (v.b ? '' : ' disabled') + '><span>' + tag(d, d.name) + vRow(v, esc(cap(v.t)) + (v.b && v.b.after && !v.shut ? '. After ' + esc(v.b.after.n) : '')) + '</span><span class="plus">' + ic('plus') + '</span></button>').join('') + '</div>' : s.ll ? '<p style="margin-top:12px">That is not near ' + esc(X.and(Object.values(TRIP.geo.names), 'or')) + '.</p>' : '<p style="margin-top:4px">I need to know where it is before I can fit it in.</p>';
  sheet((s.note ? '<p>' + esc(s.note) + '</p>' : '') + (s.a ? '<p class="facts">' + esc(s.a) + (s.cash ? '. Cash only' : '') + '</p>' : '') + (openDays(s) ? '<p class="facts">' + esc(openDays(s)) + '</p>' : '') + (s.hn ? '<p class="facts">' + esc(s.hn) + '</p>' : '') + (whySay(id) ? '<p class="facts">' + esc(whySay(id)) + '</p>' : '') +
    (mine && s.no ? '<div style="margin-top:14px">' + btn('take', 'Put it back on the list', D, 'small') + '</div>' : !mine && own() ? '<div style="margin-top:14px">' + btn('take', ic('plus') + 'Put it on our list', D) + '</div>' : '') +
    (mine && s.guess ? '<div class="note" style="margin-top:12px">I was not sure about this one. Check that it is the place you meant.</div>' : '') + (own() ? wish + where : where + wish) +
    (mine && s.ll && pickOf(id) ? '<div class="sec">' + btn('untake', ic('x') + 'Take it off our list', D + ' data-all="1"', 'small off') + '</div>' : mine ? '<div class="sec"><h3>' + (s.ll ? 'Wrong place?' : 'Find it') + '</h3>' + findForm(s.ll ? '' : s.n) + '<div id="found"></div><div class="rowb" style="margin-top:10px">' + btn('ideapin', ic('map-pin') + 'Pin on the map', D, 'small soft') + btn('idel', ic('trash-2') + 'Delete idea', D, 'small soft') + '</div></div>' : ''), s.n, 'idea' + id, () => ideaSheet(id));
  add = { d: (days[0] || {}).d ? days[0].d.id : S.days[0].id, i: null, idea: mine ? id : null };
}
function wishParts(s, days) {
  const D = 'data-id="' + esc(s.id) + '"', lens = [...new Set([15, 30, 45, 60, 90, 120, 180, s.dur])].sort((a, b) => a - b);
  return '<div class="sec"><h3>How long</h3>' + chipset(lens, s.dur, 'idur', E.span, D) + '</div><div class="sec"><h3>How much do you want it?</h3>' + chipset([2, 1, 0], s.keep, 'ikeep', v => KEEP[v], D) + '</div><div class="sec"><h3>When</h3>' + (days.length > 1 ? chipset(['', ...days.map(d => d.id)], s.on || '', 'ion', v => v ? dayById(v).name : 'Any day', D) + '<div style="height:8px"></div>' : '') + chipset(['', 'at'], s.tm === 'at' ? 'at' : '', 'itm', v => v ? 'Booked for' : 'Any time', D) + (s.tm === 'at' ? '<div style="margin-top:12px">' + timeIn('it', s.id, s.t, 'Booked for') + '</div>' : '') + '</div>';
}
function anySheet(id) { // "pizza": choose one, or leave it to the planner
  const s = S.ideas.find(x => x.id === id), l = optionsFor(s), D = 'data-id="' + esc(id) + '"', n = now(), by = Object.keys(TRIP.geo.names).map(k => [k, l.filter(x => E.city(x.ll) === k)]).filter(x => x[1].length), days = S.days.filter(d => d.date >= n.date && (!s.city || d.city === s.city));
  sheet('<p>Leave it like this and I use whichever one is closest to the rest of the day. Or choose one yourself.</p>' + by.map(([k, x]) => '<div class="sec"><h3>' + esc(TRIP.geo.names[k]) + '</h3>' + x.map(o => '<button class="pick" type="button" data-a="choose" ' + D + ' data-v="' + esc(o.id) + '"><span><b>' + esc(o.n) + '</b><small>' + esc(o.note || o.a) + '</small></span><span class="plus">' + ic('plus') + '</span></button>').join('') + '</div>').join('') + wishParts(s, days) + '<div class="sec">' + btn('idel', ic('trash-2') + 'Take it off the list', D, 'small soft') + '</div>', s.n, 'idea' + id, () => anySheet(id));
}
const manyOf = c => c.o || lower(c.n);
const kindFor = s => { const c = s.cat || s.k !== 'see' && !s.fix && (guide().find(x => x.id === s.id) || { c: [] }).c[0]; return c && options(c, E.city(s.ll)).length > 1 ? catBy(c) : null; };
function otherSheet(id) { // a stop I picked for you: the others of its kind, in its place
  const day = dayWith(id), s = stopById(id), c = s && kindFor(s); if (!c) return; const i = day.stops.indexOf(s), gone = { ...day, stops: day.stops.filter(x => x !== s) }, u = placed();
  others = options(c.id, E.city(s.ll)).filter(x => !u.has(x.id)).map(x => ({ s: x, v: verdict(gone, x, i) })).sort((a, b) => (a.v.no || 0) - (b.v.no || 0) || (a.v.b ? a.v.b.extra : 1e6) - (b.v.b ? b.v.b.extra : 1e6));
  sheet('<p class="mute">These could go in place of ' + esc(s.n) + ', at the same point in the day.</p><div style="margin-top:10px">' + (others.length ? others.map((x, k) => optRow(x, 'trade', k, 'data-id="' + esc(id) + '"')).join('') : '<p>There is nothing else like it near here.</p>') + '</div>', 'Other ' + manyOf(c), 'other' + id, () => otherSheet(id));
}
let others = [];
function wish(id, f) { const s = S.ideas.find(x => x.id === id); if (s) { f(s); s.say = { ...(s.say || {}), dur: s.dur, min: s.min, keep: s.keep }; save(); } ideaSheet(id); }

/* ---------- PLAN OUR DAYS: the list sorted into days ---------- */
let job = 0;
/* A day has no set hours. It gets planned from ten to eleven first, and when that leaves a place out or cuts a visit short, it may start as early and end as late as it takes. A time you set yourself stays. */
const usualDay = d => blankDay(TRIP.days.find(x => x.id === d.id)), narrow = d => { if (!d.wide) return d; const u = usualDay(d), { wide, ...x } = d; return { ...x, go: u.go, by: u.by }; };
const widen = d => { const u = usualDay(d), early = d.go === u.go && !hardStart(d), late = d.by != null && d.by === u.by; return early || late ? { ...d, wide: 1, ...(early ? { go: 390 } : {}), ...(late ? { by: null } : {}) } : d; };
const easyDay = d => { const u = usualDay(d), early = d.go === u.go && !hardStart(d), late = d.by != null && d.by === u.by; return early || late ? { ...d, wide: 1, ...(early ? { go: 540 } : {}), ...(late ? { by: 1350 } : {}) } : d; }; // out around nine, back by half past ten
const lateStart = (d, o) => { // no earlier than the day needs: later for as long as the rest of it stays where it is
  if (!d.wide || hardStart(d)) return d; const was = E.run(d, TRIP, o), end = r => r.rows.length ? r.rows[r.rows.length - 1].end : 0, bad = E.badness(was), near = P.close(was.rows).length, off = P.offDay(was.rows), cut = r => r.rows.reduce((t, x) => t + (x.trimmed || 0), 0); let y = d;
  while (y.go < 600) { const z = { ...y, go: y.go + 5 }, r = E.run(z, TRIP, o); if (end(r) !== end(was) || E.badness(r) > bad || cut(r) > cut(was) || P.close(r.rows).length > near || P.offDay(r.rows) > off + 8) break; y = z; } return y; };
async function planRun(how) {
  const all = how !== false, easy = how === 'easy';
  const n = now(), days = S.days.filter(d => d.date >= n.date && !begun(d)), today = S.days.find(d => d.date === n.date && begun(d)); if (!days.length && !today) return toast('There are no days left to plan.');
  const taken = new Set([...placed(), ...S.ideas.map(s => s.id)]); const tw = twins(), again = all ? days.flatMap(d => free(d).filter(s => !shutSay(s) && !tw.has(s.id)).map(s => { const { auto, ...x } = plainLen(clone(s)); x.via = null; if (auto) { x.t = null; delete x.tm; } if (x.on || x.tm === 'at') x.on = d.id; return x.cat ? { ...x, ref: x.id, any: [x, ...options(x.cat, d.city).filter(o => !taken.has(o.id)).map(o => ({ ...o, cat: x.cat, keep: x.keep, ...(x.on ? { on: x.on } : {}), ...(x.tm === 'at' ? { t: x.t, tm: 'at' } : {}) }))] } : x; })) : [];
  const items = [...again, ...waiting().map(s => { const { st, q, say, guess, no, ...x } = plainLen(clone(s)); const y = { ...x, via: null, ...(x.tm === 'at' ? {} : { t: null }) }; return st !== 'any' ? y : { ...y, ref: s.id, fresh: 1, any: optionsFor(s).map(o => ({ ...o, cat: s.cat, keep: s.keep, ...(s.on ? { on: s.on } : {}), ...(s.tm === 'at' ? { t: s.t, tm: 'at' } : {}), ...(s.len || s.say && s.say.dur ? { dur: s.dur, min: s.min } : {}), ...(s.len ? { len: 1 } : {}), ...(s.u ? { u: s.u } : {}) })) }; }).filter(x => !x.any || x.any.length)].map(x => x.any ? x : learned(x)); if (!items.length) return toast('Put some places on the list first.');
  closeSheet(); const me = ++job; sheet('<div class="bar"><i></i></div><p class="mute" id="jobsay">Working out how to get between ' + (items.length === 1 ? 'the stops' : 'all ' + items.length + ' places') + '…</p><div style="margin-top:16px">' + btn('close', 'Stop', '', 'soft') + '</div>', 'Planning your days', 'job');
  const tick = f => { const b = $('.bar i'), t = $('#jobsay'); if (b) b.style.width = Math.round(4 + f * 92) + '%'; if (t && f > .5) t.textContent = 'Trying different days and orders…'; return me === job; }, soon = d => d.date === n.date ? { ...d, go: Math.max(d.go, Math.ceil(n.min / 5) * 5) } : narrow(d);
  await sleep(30); const opts = days.map(d => live(d) || {}); if (today) opts.push(live(today));
  const attempt = async wide => { const box = days.map(d => ({ day: d.date === n.date ? soon(d) : easy ? easyDay(soon(d)) : wide ? widen(soon(d)) : soon(d), fixed: all ? d.stops.filter(P.stays) : d.stops.map(s => plainLen(clone(s))) })), res = await P.solve(box, TRIP, items, { mode: easy ? 'easy' : '', ...(full ? { ms: 20000 } : {}), tick: f => tick(easy || full ? f : wide ? .5 + f / 2 : f / 2) }); if (!res || me !== job) return null;
    if (today) { box.push({ day: today, fixed: today.stops }); res.days.push(today.stops); } const z = P.settle(box.map(b => b.day), box.map(b => b.fixed), TRIP, res, items, opts, easy); return { ...z, short: z.days.reduce((s, d, k) => s + E.run(d, TRIP, opts[k]).rows.reduce((t, x) => t + (x.trimmed || 0), 0), 0) }; };
  const full = !easy && items.length > days.length * 7; // a list this long never fits the usual hours, so all the time goes into the long days
  let z = await attempt(full); if (!z) return;
  if (!easy && !full && (z.left.length || z.short > 5)) { const y = await attempt(true); if (!y) return; if (y.left.length < z.left.length || y.left.length === z.left.length && y.short < z.short) z = y; }
  z.days = z.days.map((d, k) => { const q = k < days.length ? P.pace(lateStart(d, opts[k]), TRIP, opts[k]) : d; return { ...q, stops: q.stops.map(({ extra, ...s }) => s) }; });
  mutate(null, () => {
    for (const d of z.days) { const x = dayById(d.id); x.stops = d.stops; if (d.date === n.date) continue; x.go = d.go; x.by = d.by; if (d.wide) x.wide = 1; else delete x.wide; } toList(z.left.filter(s => !s.fresh).map(s => s.any ? s.any[0] : s));
    const on = z.days.flatMap(d => d.stops), used = new Set(); for (const g of items) { if (!g.any || z.left.includes(g)) continue; const c = on.find(x => x.cat === g.cat && !used.has(x.id) && g.any.some(o => o.id === x.id)); if (!c) continue; used.add(c.id); const i = S.ideas.findIndex(x => x.id === g.ref), { auto, ...x } = plainLen(clone(c)); if (x.tm !== 'at') { x.t = null; delete x.tm; } if (i >= 0) S.ideas[i] = { ...x, st: 'ok' }; }
  }, { quiet: true });
  if (linked()) { const u = placed(); noteMine({ whole: S.which, gone: S.ideas.filter(s => !u.has(s.id)).map(s => s.id) }); }
  const left = []; if (easy) for (const s of z.left) left.push({ id: s.id, n: s.n, why: '' }); else for (const s of z.left) { await sleep(0); if (me !== job) return; left.push({ id: s.id, n: s.n, why: s.any ? 'None of them fit around the rest.' : whyOut(s) }); }
  closeSheet(); planDone({ days: z.days.map(d => d.id).sort((a, b) => S.days.findIndex(d => d.id === a) - S.days.findIndex(d => d.id === b)), left, all: items.length, easy }); topUp();
}
const whyOut = s => { const f = fitOf(s), b = f && f.v.b; return b && b.run && s.k === 'food' && P.close(b.run.rows).some(c => c.a.id === s.id || c.b.id === s.id) ? 'It would put two food stops too close together. The best gap is ' + f.d.name + ' at ' + E.clock(b.row.start) + '.' : fitText(f); };
const openTime = d => { const r = E.run(d, TRIP); return r.open || 0; };
const roomLeft = () => { const n = now(); return S.days.filter(d => d.date >= n.date && !begun(d) && d.by != null).some(d => openTime(d) >= 150); };
const noMeal = (d, r) => { const m = P.missing(d, r); return m.length ? 'No ' + m.join(' or ') + ' yet' : ''; };
const closeFood = ds => ds.flatMap(d => P.close(E.run(d, TRIP).rows).map(c => ({ ...c, d })));
function planDone(o) {
  const ds = o.days.map(dayById), tight = closeFood(ds), bare = ds.flatMap(free).filter(s => !s.hours && !s.light && s.k !== 'wander' && s.tm !== 'at' && !given().some(g => g.id === s.id));
  const wellBy = {}; ds.forEach(d => { const set = E.sun(d.date, (TRIP.wx || {})[d.city] || d.stay.ll).set; for (const x of E.run(d, TRIP).rows) { const b = !P.stays(x.s) && P.bestOf(x.s); if (b && !['quiet', 'day'].includes(b.when) && P.offBest(x.s, x.start, x.end, set) < 4) (wellBy[b.say] = wellBy[b.say] || []).push(x.s.n); } }); const wells = Object.entries(wellBy).map(([k, l]) => X.and(l, 'and') + ' ' + k);
  const menu = r => { const l = P.menu(r).map(m => m.w + ' at ' + X.and(m.l.map(s => s.n), 'and')); return l.length ? '<small>' + esc(cap(l.join(', '))) + '</small>' : ''; };
  sheet(ds.map(d => { const f = free(d), r = E.run(d, TRIP); return '<button class="dayr" type="button" data-a="openday" data-d="' + d.id + '"><span class="dt c' + cOf(d) + '">' + d.name.slice(0, 3) + '<b>' + parts(d)[2] + '</b></span><span><b>' + esc(f.length > 5 ? f.slice(0, 4).map(s => s.n).join(', ') + ' and ' + (f.length - 4) + ' more' : f.length ? f.map(s => s.n).join(', ') : d.stops.length ? 'Only your bookings' : 'Free all day') + '</b>' + (f.length ? '<small>' + E.clock(d.go) + ' to ' + E.clock(r.back.t) + (openTime(d) >= 30 ? ', ' + E.span(openTime(d)) + ' free' : '') + '</small>' + menu(r) + (noMeal(d, r) ? '<small>' + noMeal(d, r) + '</small>' : '') : '') + '</span>' + ic('chevron-right') + '</button>'; }).join('') +
    (wells.length ? '<p style="margin-top:14px">Timed on purpose: ' + esc(wells.join('; ')) + '.</p>' : '') +
    (tight.length ? '<div class="note" style="margin-top:14px">' + tight.slice(0, 3).map(c => esc(c.d.name) + ': ' + esc(c.a.n) + ' and ' + esc(c.b.n) + (c.row ? ' come right after each other.' : ' are only ' + (c.gap < 5 ? 'minutes' : E.span(c.gap)) + ' apart.')).join(' ') + ' There is more food on the list than ' + (tight.length > 1 ? 'the days' : 'the day') + ' can space out. Take one off, or keep it as a small bite.</div>' : '') +
    (o.left.length && o.easy ? '<div class="sec"><h3>' + plural(o.left.length, 'place') + ' still on the list</h3><p>' + esc(X.and(o.left.map(s => s.n), 'and')) + '.</p><p class="mute" style="margin-top:8px">They stay there for when you have time, or you can squeeze them in now.</p><div class="rowb" style="margin-top:10px">' + btn('planfill', 'Fit in what I can', '', 'small soft') + '</div></div>' :
    o.left.length ? '<div class="sec"><h3>' + (o.left.length === 1 ? 'One did not fit' : o.left.length + ' did not fit') + '</h3>' + o.left.map(x => '<button class="pick" type="button" data-a="idea" data-id="' + esc(x.id) + '"><span><b>' + esc(x.n) + '</b><small class="v no">' + ic('ban') + '<span>' + esc(x.why) + '</span></small></span><span class="plus go">' + ic('chevron-right') + '</span></button>').join('') + '</div>' : '') +
    (bare.length ? '<div class="note" style="margin-top:14px">I found no opening hours for ' + esc(X.and(bare.slice(0, 6).map(s => s.n), 'and')) + (bare.length > 6 ? ' and ' + (bare.length - 6) + ' more' : '') + ', so I went by what is usual. Check before you go.</div>' : '') +
    '<div class="rowb" style="margin-top:16px">' + btn('seeplan', 'Open the plan') + btn('unplan', 'Undo', '', 'soft') + '</div>' + (roomLeft() && !(o.easy && o.left.length) ? '<div class="rowb" style="margin-top:9px">' + btn('picks', ic('lightbulb') + 'Find more in Local picks', '', 'soft') + '</div>' : ''), o.easy || o.left.length || tight.length ? 'Here are your days' : 'Everything fits', 'done', () => planDone(o));
}

/* ---------- GO: map and directions ---------- */
let map, meM, routeL, pins, nav = null, follow = true, offN = 0, lastRoute = 0, wake = null, walkT = null, compass = null, RT = {}, trains = {}, stNames = null;
function initMap() {
  if (map) return; const c = TRIP.wx[TRIP.days[0].city]; map = L.map('map', { zoomControl: false, attributionControl: true }).setView(c, 13);
  const t = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }); if (HOSTED) t.addTo(map); map.attributionControl.setPrefix(false);
  routeL = L.layerGroup().addTo(map); pins = L.layerGroup().addTo(map);
  map.on('dragstart', () => { follow = false; mapBtns(); });
  map.on('click', e => { if (!pinning) return; const ll = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)], how = pinning; pinning = false; goPanel(); dropPin(how, ll); });
}
const pinFrom = () => ({ tab, sheet: redo, trail: trail.slice() });
function reopen(b, over) { tab = b.tab; render(); held = true; trail = b.trail.slice(); if (over) { if (b.sheet) trail.push(b.sheet); over(); } else if (b.sheet) b.sheet(); held = false; }
function unpin() { const b = pinning.back; pinning = false; reopen(b); }
function dropPin(how, ll) {
  if (how.idea) { const s = S.ideas.find(x => x.id === how.idea); if (s) { s.ll = ll; s.st = 'ok'; s.guess = false; s.a = 'Pinned on the map'; save(); } return reopen(how.back); }
  if (how.swap) { mutate('Moved the pin', () => withStop(how.swap, s => { s.ll = ll; delete s.out; delete s.pts; s.via = null; s.a = 'Pinned on the map'; })); how.back.sheet = how.back.trail.pop() || (() => stopSheet(how.swap)); return reopen(how.back); }
  reopen(how.back, () => { add = { d: how.d, i: how.i, to: how.to }; draftSheet({ n: 'Pinned spot', ll, ask: 1 }); });
}
let goFrom = 'go'; // where Back leads from the map
const cameFrom = () => { if (tab !== 'go') goFrom = tab; else if (!nav) goFrom = 'go'; };
function mapBack() { const el = $('#mapback'); if (el) put(el, nav || pinning ? backBtn('goback') : '<span></span>'); }
function mapBtns() { mapBack(); $('#mapbtns').innerHTML = '<button type="button" data-a="center" aria-pressed="' + follow + '" aria-label="Me: follow my location">' + ic('locate-fixed') + 'Me</button><button type="button" data-a="fit" aria-label="All: show the whole way">' + ic('maximize') + 'All</button><button type="button" data-a="voice" aria-pressed="' + S.set.voice + '" aria-label="Voice: spoken directions">' + ic(S.set.voice ? 'volume-2' : 'volume-x') + 'Voice</button>'; }
const here = () => sim ? (sim.ll ? { ll: sim.ll, acc: 5, t: Date.now() } : null) : pos && Date.now() - pos.t < 180000 ? pos : null;
const goDay = () => dayOf(now().date) || dayById(planDay) || S.days[0];
function renderGo() { initMap(); mapBtns(); setTimeout(() => { map.invalidateSize(); if (!nav && !pinning) fit(); }, 40); goPanel(); drawMap(); }
/* Turn a leg into the pieces the map walks you through. A change of trains is folded into the ride after it. */
function navSegs(leg, to) {
  const out = []; let chg = null; for (const s of clone(leg.segs || [])) { if (s.x) { chg = s; continue; } if (chg) { s.chg = chg; chg = null; } out.push(s); }
  return out.length ? out : [{ w: [to.n, to.ll], m: leg.m, mi: leg.mi || 0 }];
}
function setNav(c) { nav = { day: c.day.id, to: c.to, id: c.back ? '_back' : c.to.id, from: c.prev, leg: c.leg, live: c.next, segs: navSegs(c.leg, c.to), i: 0, rt: null, at: c.dep }; follow = true; offN = 0; seg(); }
function setTour(s) { nav = { from: s, to: s, leg: { m: s.dur, segs: [] }, tour: true, segs: s.pts.map(p => ({ w: p })), i: 0, rt: null }; follow = true; seg(); }
const curSeg = () => nav && nav.segs[nav.i];
function segStart() { // where this piece begins on paper
  for (let k = nav.i - 1; k >= 0; k--) { const s = nav.segs[k]; if (s.w) return s.w[1]; if (s.r) { const n = nav.segs[nav.i]; return n && n.out || s.to[1]; } } return nav.from.out && !nav.tour ? nav.from.out : nav.from.ll;
}
async function seg() {
  stopWalk(); const s = curSeg(); nav.rt = null; nav.p = null; if (tab === 'go') { goPanel(); drawMap(); } if (!s) return;
  if (!s.w) { if (s.r) { say((s.chg ? 'Change here. ' : '') + 'Take the ' + s.r + ', ' + dirOf(s) + '. Get off at ' + s.to[0]); loadTrains(s); } if (tab === 'go') fit(); return; }
  const h = here(), paper = segStart(), near = h && E.miles(h.ll, s.w[1]) < 3; nav.far = h && !near; const a = near ? h.ll : paper, mine = nav, k = nav.i;
  const rt = await route(a, s.w[1], s.w[0], !near); if (nav !== mine || nav.i !== k) return;
  nav.rt = rt; lastRoute = Date.now(); nav.said = -1; if (tab === 'go') { drawMap(); fit(); goPanel(); } if (near) track();
}
const rkey = (a, b) => [a, b].map(p => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join('|');
function keepRoute(k, c) { const ks = Object.keys(RT); if (ks.length > 220) ks.slice(0, 40).forEach(x => delete RT[x]); RT[k] = c; store.set('lz.rt2', RT); }
let osrmAt = 0;
async function osrm(path) { const gap = Math.max(0, osrmAt + 1080 - Date.now()); osrmAt = Date.now() + gap; if (gap) await sleep(gap); return V.get('https://routing.openstreetmap.de/' + path, 'json'); }
const llq = p => p[1].toFixed(6) + ',' + p[0].toFixed(6);
async function fetchRoute(a, b, keep = true) {
  const j = await osrm('routed-foot/route/v1/foot/' + llq(a) + ';' + llq(b) + '?overview=full&steps=true'); if (!j.routes || !j.routes[0]) throw new Error('no route');
  const c = N.fromOSRM(j); c.m = +(j.routes[0].distance / 1609.34).toFixed(3); if (keep) keepRoute(rkey(a, b), c); return c;
}
async function nameRoute(c, k) { // second question: what are these streets called
  if (c.nm) return false; const pts = N.askPoints(N.moves(N.decode(c.line), c.names, '', false)); if (pts.length === 1) pts.push(pts[0]); if (!pts.length) { c.nm = 1; return false; }
  const j = await osrm('routed-car/route/v1/driving/' + pts.map(p => llq(p.ll)).join(';') + '?overview=false&steps=false'); N.addNames(c.names, pts, j.waypoints || []); c.nm = 1; if (k && RT[k]) keepRoute(k, c); return true;
}
async function route(a, b, name, keep = true) {
  const k = rkey(a, b); let c = RT[k]; const man = E.boro(a) === 'M' && E.boro(b) === 'M', make = c => N.moves(N.decode(c.line), c.names, name, man); if (!c && HOSTED) try { c = await fetchRoute(a, b, keep); } catch (e) {}
  if (!c) { const r = N.moves([a, b], [], name, man); r.crow = true; return r; }
  const rt = make(c); if (!c.nm && HOSTED) nameRoute(c, keep ? k : null).then(ok => { if (!ok) return; const s = make(c).steps; if (s.length === rt.steps.length) rt.steps = s; if (nav && nav.rt === rt && tab === 'go') goPanel(); }).catch(() => {}); return rt;
}
/* Real walking distances, once known, make every estimate better. */
E.known = (a, b) => { const c = RT[rkey(a, b)]; return c && c.m && c.m < 3 * E.miles(a, b) + .4 ? c.m : null; };
const line = (pts, o) => L.polyline(pts, o).addTo(routeL);
function drawLeg(from, segs, cur) {
  let a = from; segs.forEach((s, i) => {
    const on = cur == null || i === cur, op = on ? 1 : .4;
    if (s.w) { const start = s.out || a, c = RT[rkey(start, s.w[1])], pts = on && nav && nav.rt && cur != null ? nav.rt.coords : c ? N.decode(c.line) : [start, s.w[1]]; if (cur != null && on) line(pts, { color: '#fff', weight: 11, opacity: .9 }); line(pts, { color: '#0a62b0', weight: cur != null && on ? 7 : 5, opacity: op, dashArray: '1 10', lineCap: 'round' }); a = s.w[1]; }
    else if (s.r) { const pts = s.via ? s.via.map(v => v[1]) : [s.from ? s.from[1] : a, s.to[1]]; line(pts, { color: '#fff', weight: 10, opacity: .85 * op }); line(pts, { color: '#' + s.line, weight: 6, opacity: op }); a = s.to[1]; }
  });
}
function drawMap() {
  if (!map) return; pins.clearLayers(); routeL.clearLayers(); const day = nav && nav.day ? dayById(nav.day) : goDay(), o = live(day), r = E.run(day, TRIP, {});
  if (nav && nav.tour) { if (nav.rt) { line(nav.rt.coords, { color: '#fff', weight: 11, opacity: .9 }); line(nav.rt.coords, { color: '#0a62b0', weight: 7, dashArray: nav.rt.crow ? '1 12' : null, lineCap: 'round' }); } }
  else if (nav) { drawLeg(nav.from.out || nav.from.ll, nav.segs, nav.i); }
  else { let prev = day.start; r.rows.forEach(x => { if (x.leg && !x.s.fix && !(x.leg.segs[0] || {}).c && E.city(prev.out || prev.ll) === E.city(x.s.ll)) drawLeg(prev.out || prev.ll, navSegs(x.leg, x.s), null); prev = x.s; }); }
  const s = curSeg(), t = s && (s.w || s.to);
  r.rows.filter(x => !x.s.fix).forEach((x, i) => { if (nav && !nav.tour && nav.id === x.id && s === nav.segs[nav.segs.length - 1]) return; const d = o && o.done.has(x.id); L.marker(x.s.ll, { icon: L.divIcon({ className: '', html: '<div class="pin' + (d ? ' done' : '') + (nav ? ' sm' : '') + '">' + (i + 1) + '</div>', iconSize: [28, 28] }), opacity: nav ? .75 : 1, title: x.s.n }).on('click', () => { if (!pinning) stopSheet(x.id); }).addTo(pins); });
  if (t) L.marker(t[1], { icon: L.divIcon({ className: '', html: '<div class="pin to">' + ic('flag') + '</div>', iconSize: [28, 28] }), zIndexOffset: 500, title: t[0] }).addTo(pins);
  drawMe();
}
function drawMe() {
  const h = here(); if (!map || !h) return; if (!meM) meM = L.marker(h.ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [26, 26] }), zIndexOffset: 900, interactive: false }).addTo(map); meM.setLatLng(h.ll);
  const el = meM.getElement() && meM.getElement().firstChild, dir = compass != null ? compass : h.dir; if (el) { el.classList.toggle('dir', dir != null); el.style.transform = dir != null ? 'rotate(' + dir + 'deg)' : ''; }
}
function fit() {
  if (!map) return; let b = []; const s = curSeg();
  if (nav && nav.rt) b = nav.rt.coords; else if (s && s.r) b = s.via ? s.via.map(v => v[1]) : [segStart(), s.to[1]]; else if (s && s.w) b = [segStart(), s.w[1]];
  else if (!nav) { const d = goDay(); b = d.stops.filter(x => !x.fix && E.city(x.ll) === d.city).flatMap(x => x.out ? [x.ll, x.out] : [x.ll]).filter(ll => E.city(ll) === d.city); if (d.stay.id !== 'home') b.push(d.stay.ll); }
  if (b.length > 1) map.fitBounds(b, { padding: [44, 44], maxZoom: 17 }); else if (nav) map.setView(nav.to.ll, 15);
}
function track() { // called on every new position
  const h = here(); drawMe(); if (!nav || !h) return; const s = curSeg(); if (!s) return;
  if (s.r) { if (E.miles(h.ll, s.to[1]) < .11 && h.acc < 100 && (nav.on || E.miles(s.from ? s.from[1] : h.ll, s.to[1]) > .5)) { nextSeg(); return; } if (tab === 'go' && nav.on) goPanel(); return; }
  if (!s.w || !nav.rt) return;
  const p = N.project(h.ll, nav.rt), left = nav.rt.total - p.along, direct = N.dist(h.ll, s.w[1]); nav.p = p;
  if (direct < 28 || (left < 18 && p.off < 30)) { nextSeg(); return; }
  if (p.off > 45 && !nav.rt.crow && !sim) { if (++offN >= 3 && Date.now() - lastRoute > 12000) { offN = 0; say('Finding a new way'); seg(); return; } } else offN = 0;
  const k = N.next(nav.rt, p.along), st = nav.rt.steps[k], d = st.at - p.along; if (d < 45 && nav.said !== k) { nav.said = k; say(st.say); }
  if (tab === 'go') { goPanel(); if (follow) map.setView(h.ll, Math.max(map.getZoom(), 17), { animate: true }); }
}
function nextSeg() {
  stopWalk(); if (!nav) return; nav.on = null; if (nav.i < nav.segs.length - 1) { nav.i++; follow = true; seg(); return; }
  const day = dayOf(now().date), n = nav; nav = null; say('You have arrived at ' + inWords(n.to));
  if (n.tour) { drawMap(); render(); return; }
  if (n.id === '_back') { if (day && n.live) goneHome(day); tab = 'today'; render(); toast('You are back at ' + n.to.n); return; }
  if (day && n.live && day.stops.some(s => s.id === n.id)) { beep(); tab = 'today'; arrive(n.id); toast('You are at ' + inWords(stopById(n.id))); return; }
  render();
}
/* live trains */
const stName = id => { if (!stNames) stNames = Object.fromEntries(TRIP.transit.st.map(s => [s[5], s[0]])); return stNames[id.replace(/[NS]$/, '')] || ''; };
const tkey = s => s.sid + s.d + s.did;
async function loadTrains(s) {
  if (sim || PREVIEW || !s || !s.sid || s.sid[0] === 'P') return; const k = tkey(s), c = trains[k]; if (c && Date.now() - c.t < 18000) return; trains[k] = { t: Date.now(), list: c ? c.list : null };
  try { trains[k].list = await V.next(s); trains[k].bad = false; } catch (e) { trains[k].bad = true; } if (tab === 'go' && curSeg() === s) goPanel();
}
function boardHTML(s) {
  if (!s.sid || s.sid[0] === 'P') return s.n ? '<p class="mute">About every ' + E.span(Math.max(4, s.wait * 2)) + ' at that hour.</p>' : ''; const c = trains[tkey(s)], t = Date.now() / 1e3, isLive = nav.live && !sim, list = (c && c.list || []).filter(x => x.dep > t - 20).slice(0, 4);
  if (!c || !c.list && !c.bad) return sim || PREVIEW ? '<p class="mute">Live train times show here on the real app. About every ' + E.span(Math.max(2, s.wait * 2)) + ' at that hour.</p>' : '<div class="board"><p>Getting live times…</p></div>';
  if (c.bad || !list.length) return '<div class="board"><p>' + (c.bad ? 'No live times without a signal. One comes about every ' + E.span(Math.max(2, s.wait * 2)) + '.' : 'No trains listed from here to ' + esc(s.to[0]) + ' right now. Check the signs in the station.') + '</p></div>';
  return '<div class="board"><p style="padding-bottom:3px">' + (isLive ? 'Next trains from ' : 'Just for a look, right now at ') + esc(s.from[0]) + '</p><ul>' + list.map(x => { const col = X.color(x.r) || ['555555', 'FFFFFF'], m = Math.max(0, Math.round((x.dep - t) / 60)); return '<li>' + bulSet([X.show(x.r)], [col]) + '<span>' + esc(stName(x.last)) + (x.arr ? '<br><small>' + esc(s.to[0]) + ' ' + new Date(x.arr * 1e3).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }) + '</small>' : '') + '</span><em class="e">' + (m < 1 ? 'now' : m + ' min') + '</em></li>'; }).join('') + '</ul></div>';
}
function runHTML(s) { // stops along the ride, with your place in it
  const h = here(), t0 = nav.on, t = now().min; let at = -1; if (h && h.acc < 200) { let best = .22; s.via.forEach((v, i) => { const d = E.miles(h.ll, v[1]); if (d < best) { best = d; at = i; } }); } if (at < 0) s.via.forEach((v, i) => { if (t - t0 >= v[2]) at = i; });
  const from = s.via.length > 9 ? Math.max(0, Math.min(at - 1, s.via.length - 8)) : 0;
  return '<ul class="run" style="--lc:#' + s.line + ';margin-top:10px">' + s.via.slice(from).map((v, j) => { const i = j + from; return '<li class="' + (i < at ? 'gone' : i === at ? 'at' : '') + (i === s.via.length - 1 ? ' off' : '') + '"><i></i><span>' + esc(v[0]) + (i === s.via.length - 1 ? ', get off here' : '') + '</span><time>' + (i > at ? E.clock(t0 + v[2]) : '') + '</time></li>'; }).join('') + '</ul>';
}
function goPanel() {
  const el = $('#gopanel'), top = el.scrollTop, open = !!$('#gopanel details[open]'); let h = '';
  if (pinning) h = '<h1>Tap the spot on the map</h1><p class="mute">Pinch and drag to find it first.</p><div style="margin-top:10px">' + btn('nopin', 'Cancel', '', 'small soft') + '</div>';
  else if (!nav) {
    const day = goDay(), o = live(day), r = E.run(day, TRIP, o || {}), list = r.rows.filter(x => !x.here && hasTrip(x.leg)), pick = list.slice(0, o ? 4 : 9);
    h = '<h1>' + (o ? 'Where to?' : esc(day.name) + ' on the map') + '</h1>' + (pick.length || r.back ? pick.map(x => '<button class="pick" type="button" data-a="goleg" data-id="' + esc(x.id) + '" data-d="' + day.id + '"><span><b>' + esc(x.s.n) + '</b><small>' + esc(cap(legWord(x.leg))) + ', leave at ' + E.clock(x.leave) + '</small></span><span class="goto">Go</span></button>').join('') + (r.back && hasTrip(r.back.leg) ? '<button class="pick" type="button" data-a="goleg" data-id="_back" data-d="' + day.id + '"><span><b>Back to ' + esc(day.stay.n) + '</b><small>' + esc(cap(legWord(r.back.leg))) + '</small></span><span class="goto">Go</span></button>' : '') : ''); if (!/data-a="goleg"/.test(h)) h += '<p class="mute">' + (day.stops.length ? 'Nothing left to get to.' : 'Nothing on ' + esc(day.name) + ' yet.') + '</p>' + btn('add', ic('plus') + 'Add a stop', 'data-d="' + day.id + '"', 'small soft');
  } else {
    const s = curSeg(), last = nav.i === nav.segs.length - 1, H = here(); let word = 'Done', links = '';
    if (s.w) {
      const rt = nav.rt; word = last ? (nav.tour ? 'Finished' : 'We are here') : nav.tour ? 'Next' : 'We are at the station'; if (!nav.tour) links = mapsLinks({ prev: { ll: segStart() }, to: { ll: s.w[1] }, leg: { mode: 'walk' } }, !nav.live);
      if (!rt) h = '<h1>Finding the way to ' + esc(s.w[0]) + '…</h1>';
      else {
        const al = nav.p && !nav.far && H ? nav.p.along : 0, k = N.next(rt, al), st = rt.steps[k], cur = al < 8 ? rt.steps[0] : null, left = rt.total - al, t = rt.crow ? 'Straight line to ' + s.w[0] : cur ? cur.text : st.text, d = rt.crow ? left : cur ? cur.len : st.at - al;
        h = '<div class="turn"><span class="d">' + N.feet(d) + '</span><h1>' + esc(t) + '</h1></div><p class="mute">' + esc(s.w[0]) + ', ' + Math.max(1, Math.round(left / 1609.34 * S.set.pace)) + ' min and ' + N.feet(left) + ' to go.</p>' +
          (rt.crow ? '<p>' + (PREVIEW ? 'Street directions need the real app.' : 'No street directions without a signal, so this is the direction and distance.') + '</p>' : '') + (nav.far && !sim ? '<p class="mute">You are not nearby yet, so this shows the planned walk.</p>' : !H && HOSTED ? '<p><button class="link" type="button" data-a="gps">Turn on my location</button></p>' : '') +
          (rt.crow || rt.steps.length < 3 ? '' : '<details' + (open ? ' open' : '') + ' style="margin-top:6px"><summary>Every turn' + ic('chevron-down') + '</summary><ul class="turns">' + rt.steps.map((x, i) => '<li' + (i < k - 1 ? ' class="mute"' : '') + '><b>' + (x.end ? '' : N.feet(x.len)) + '</b><span>' + esc(x.text) + '</span></li>').join('') + '</ul></details>');
      }
    } else if (s.r) {
      word = nav.on ? 'We are off the train' : 'We are on it'; links = mapsLinks({ prev: { ll: segStart() }, to: { ll: nav.to.ll }, leg: { mode: 'train' } }, !nav.live); const day = nav.day && dayById(nav.day), alerts = day ? V.notices(s, day.date, nav.live ? now().min : nav.at) : [];
      h = '<div class="turn"><span class="big">' + bul(s, 'xl') + '</span><h1>' + esc(dirOf(s)) + '</h1></div><p>' + (s.chg ? 'Change here' + (s.chg.same ? '' : ', follow the signs') + '. ' : '') + (s.n ? stopsWord(s.n).replace(/^./, c => c.toUpperCase()) + ', about ' + E.span(s.m) + '. Get off at <b>' + esc(s.to[0]) + '</b>.' : esc(s.txt || '') + ' About ' + E.span(s.m) + '.') + '</p>' +
        (nav.on && s.via ? runHTML(s) : boardHTML(s) + (s.exp && s.exp.length ? '<p>Skip the express, shown as a diamond. It passes your stop.</p>' : '') + (s.not && s.not.length ? '<p class="mute">The ' + esc(X.and(s.not, 'and')) + ' leave from the same platform and go somewhere else.</p>' : '')) + noticeHTML(alerts, 3);
    } else if (s.i) h = '<h1>' + esc(s.i) + '</h1><p class="mute">About ' + E.span(s.m) + '.</p>';
    else { word = 'We are there'; links = mapsLinks({ prev: { ll: nav.from.out || nav.from.ll }, to: nav.to, leg: { mode: 'car' } }, !nav.live); h = '<h1>' + esc(s.c || 'Ride') + ' to ' + esc(inWords(nav.to)) + '</h1><p>' + esc(s.txt || '') + ' About ' + E.span(nav.leg.m) + '.</p>'; }
    h += '<div class="rowb" style="margin-top:13px">' + btn(s.r && !nav.on && s.via ? 'onit' : 'nextseg', word, '', 'small') + (sim && nav.rt ? btn('walk', walkT ? 'Pause' : 'Pretend to walk', '', 'small soft') : '') + '</div><div class="trio">' + links + btn('stopnav', ic('x') + 'End', '', 'small soft') + '</div>';
    if (nav.segs.length > 1) h += '<ol class="segb">' + nav.segs.map((x, i) => '<li><button type="button" data-a="seg" data-i="' + i + '" class="' + (i < nav.i ? 'past' : '') + '" ' + (i === nav.i ? 'aria-current="step"' : '') + '>' + (x.r ? bul(x) : ic(x.w ? 'footprints' : x.i ? 'train-front' : 'car') + esc(nav.tour ? x.w[0] : x.ic || (x.w ? 'Walk' : 'Ride'))) + '</button></li>').join('') + '</ol>';
  }
  put(el, '<div class="wrap">' + h + '</div>'); el.scrollTop = top; mapBack();
}
function stopWalk() { clearInterval(walkT); walkT = null; }
function walkIt() { if (walkT) { stopWalk(); goPanel(); return; } let m = nav.p ? nav.p.along : 0; const mine = nav.rt; walkT = setInterval(() => { if (!nav || nav.rt !== mine) return stopWalk(); m += 14; const a = N.pointAt(mine, m), b = N.pointAt(mine, m + 12); sim.ll = a; sim.min += .17; compass = N.bearing(a, b); track(); simBar(true); }, 260); goPanel(); }

/* ---------- location, sound, screen ---------- */
function startGPS(ask) {
  if (watch != null || sim || PREVIEW || !navigator.geolocation) return;
  watch = navigator.geolocation.watchPosition(p => { const c = p.coords; pos = { ll: [c.latitude, c.longitude], acc: c.accuracy, t: Date.now(), dir: c.speed > .6 && c.heading != null && !isNaN(c.heading) ? c.heading : null }; onPos(); }, e => { if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; if (ask && (!told || ask === 2)) { told = true; toast('Location is off for this app. In Settings, open Privacy, Location Services, Safari Websites, and allow it.'); } } }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 30000 });
}
let compassOn = false, told = false;
function askCompass() { // iPhones only allow this straight from a tap
  if (compassOn || sim || PREVIEW || !window.DeviceOrientationEvent) return; compassOn = true; const on = () => addEventListener('deviceorientation', e => { if (e.webkitCompassHeading != null && !sim) { compass = e.webkitCompassHeading; if (tab === 'go') drawMe(); } });
  if (DeviceOrientationEvent.requestPermission) DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') on(); }).catch(() => { compassOn = false; }); else on();
}
let lastAuto = 0, leftN = 0;
function onPos() {
  if (nav) track(); else if (tab === 'go') drawMe();
  const day = dayOf(now().date); if (!day || pos.acc > 90 || Date.now() - lastAuto < 5000) return; lastAuto = Date.now();
  const o = live(day), nx = E.run(day, TRIP, o).rows.find(x => !x.here);
  if (nx && !nx.s.fix && (o.enroute || !o.at) && N.dist(pos.ll, nx.s.ll) < 60) { if (nav && nav.id === nx.id) nav = null; arrive(nx.id); return toast('You are at ' + nx.s.n); } // walked in the door
  const at = o.at && stopById(o.at.id); // walked off without tapping anything
  if (at && !at.fix && nx && !nx.s.fix && pos.acc < 60 && [at.ll, at.out, ...(at.pts || []).map(p => p[1])].filter(Boolean).every(ll => N.dist(pos.ll, ll) > 320)) {
    if (++leftN >= 4) { leftN = 0; const p = progFor(day.date), was = JSON.stringify(p); depart(); render(); toast('Looks like you left ' + at.n + '.', 'We did not', () => { Object.assign(p, JSON.parse(was)); save(); render(); }); }
  } else leftN = 0;
}
let ac; function beep() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); [0, .22].forEach((d, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = i ? 880 : 660; g.gain.setValueAtTime(.0001, ac.currentTime + d); g.gain.exponentialRampToValueAtTime(.25, ac.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d + .2); o.connect(g).connect(ac.destination); o.start(ac.currentTime + d); o.stop(ac.currentTime + d + .22); }); } catch (e) {} }
function say(t) { if (!S.set.voice || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; speechSynthesis.speak(u); } catch (e) {} }
async function awake(on) { try { if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } if (!on && wake) { await wake.release(); wake = null; } } catch (e) { wake = null; } }
/* Every walk on the plan, saved ahead so it draws without a signal. The free routing server asks for one request a second. */
function needWalks() {
  const list = [], n = now(); for (const d of S.days) { if (d.date < n.date) continue; const r = E.run(d, TRIP); let prev = d.start; for (const x of [...r.rows, r.back && { leg: r.back.leg, s: d.stay }]) { if (!x || !x.leg) continue; let a = prev.out || prev.ll; for (const g of x.leg.segs) { if (g.w) { const b = g.out || a; if (E.miles(b, g.w[1]) > .03 && E.miles(b, g.w[1]) < 3) list.push([b, g.w[1]]); a = g.w[1]; } else if (g.r) a = g.to[1]; } if (x.s.pts) { let q = x.s.ll; for (const p of x.s.pts) { list.push([q, p[1]]); q = p[1]; } } prev = x.s; } }
  const seen = new Set(); return list.filter(([a, b]) => { const k = rkey(a, b); return !(RT[k] && RT[k].nm) && !seen.has(k) && seen.add(k); });
}
let topping = false, topMiss = 0;
async function topUp() {
  if (topping || PREVIEW || sim || !navigator.onLine) return; topping = true; topMiss = 0;
  try { for (;;) { const l = needWalks().filter(([a, b]) => !topUp.skip.has(rkey(a, b))); if (!l.length || topMiss > 3 || document.hidden) break; const [a, b] = l[0], k = rkey(a, b); try { const c = RT[k] || await fetchRoute(a, b); E.forget(); await nameRoute(c, k); topMiss = 0; } catch (e) { topMiss++; topUp.skip.add(k); } const st = $('#saved'); if (st) st.textContent = savedText(l.length - 1); } } finally { topping = false; if (tab === 'plan' && $('#sheet').hidden && !$('.drag')) renderPlan(); }
}
topUp.skip = new Set();
const savedText = n => n ? n + ' walking routes still to save. Keep the app open on wifi for a minute.' : 'Every planned walk is saved on this phone, so directions draw without a signal.';

/* ---------- JOURNAL: photos and a note for each stop ---------- */
let picks = null, shown = null;
const dayTimes = d => { const p = (sim ? sim.prog : S.prog)[d.date], log = p && p.log || {}, r = E.run(d, TRIP); return r.rows.map(x => { const g = log[x.id]; return { id: x.id, s: x.s, leg: x.leg, start: g ? g[0] : x.start, end: g ? g[1] || Math.max(g[0] + 5, x.end - x.start + g[0]) : x.end, real: !!g }; }); };
const gridHTML = l => l.length ? '<div class="pg n' + Math.min(l.length, 6) + '">' + l.map(p => '<button type="button" data-a="view" data-id="' + p.id + '" aria-label="Open photo"><img alt="" src="' + J.thumb(p.id) + '"></button>').join('') + '</div>' : '';
function renderJournal() {
  const el = $('#v-journal'), n = now(), top = el.scrollTop; if (!jDay || !dayById(jDay)) jDay = (dayOf(n.date) || S.days[0]).id; const day = dayById(jDay), rows = dayTimes(day), ph = photos.filter(p => p.day === day.id), lines = day.stops.filter(s => S.j[s.id]).length, ids = new Set(rows.map(x => x.id)), loose = ph.filter(p => !ids.has(p.stop));
  const item = (x, i) => { const s = x.s, l = thumbs(s.id), j = S.j[s.id], nx = rows[i + 1], ride = nx && nx.leg && nx.leg.segs.find(g => g.r && g.line), has = l.length || j, W = 'data-a="write" data-id="' + esc(s.id) + '"';
    return '<li class="js' + (nx ? ride ? ' ride' : ' foot' : '') + '"' + (ride ? ' style="--lc:#' + ride.line + '"' : '') + '><span class="dot' + (has ? ' has' : '') + '">' + ic(icOf(s)) + '</span><div class="c"><div class="hr"><div><h3>' + esc(s.n) + '</h3><p class="tm">' + (x.real ? '' : 'Planned for ') + E.clock(x.start) + '</p></div>' + (has ? '' : '<button class="cam" type="button" ' + W + ' aria-label="Photo and note for ' + esc(s.n) + '">' + ic('camera') + '</button>') + '</div>' + gridHTML(l) + (j ? '<button class="say" type="button" ' + W + '>' + esc(j) + '</button>' : has ? '<button class="say empty" type="button" ' + W + '>Write a note</button>' : '') + '</div></li>'; };
  put(el, dayPicker(day.id, 'jday') + wall(cOf(day), titleOf(day), ph.length || lines ? '' : 'Photos and a note for every stop, kept on this phone.', picOf(day), ph.length || lines ? '<ul class="fx">' + fact('camera', plural(ph.length, 'photo')) + fact('notebook-pen', plural(lines, 'note')) + '</ul>' : '') + '<div class="wrap"><div class="rowb" style="margin-top:16px">' + btn('bulk', ic('image-plus') + 'Add photos', '', 'small') + btn('share', ic('image-down') + 'Save as a picture', 'data-d="' + day.id + '"' + (ph.length || lines ? '' : ' disabled'), 'small soft') + '</div><p class="mute" style="margin-top:10px;font-size:15px">Pick as many as you like. They sort themselves by the time they were taken.</p><ol class="jr">' + rows.map(item).join('') + (loose.length ? '<li class="js"><span class="dot has">' + ic('image-plus') + '</span><div class="c"><h3>Also that day</h3>' + gridHTML(loose) + '</div></li>' : '') + '</ol></div>');
  el.scrollTop = top;
}
function writeSheet(id) {
  const s = stopById(id); if (!s) return; const l = thumbs(id);
  sheet(gridHTML(l) + '<div class="rowb" style="margin-top:12px">' + btn('pics', ic('image-plus') + (l.length ? 'Add more photos' : 'Add photos'), 'data-id="' + esc(id) + '"', 'small') + '</div><label class="f" for="jl" style="margin-top:18px">A note about it</label><textarea id="jl" data-c="line" data-id="' + esc(id) + '" placeholder="What do you want to remember?" maxlength="400">' + esc(S.j[id] || '') + '</textarea><p class="mute" style="margin-top:10px;font-size:15px">Take pictures with the Camera app, then add them from your library. A photo taken from inside this app is not saved to your library.</p><div style="margin-top:14px">' + btn('wdone', 'Done') + '</div>', s.n, 'write' + id, () => writeSheet(id));
}
/* Find the stop a photo belongs to from when it was taken. */
function stopAt(date, min) { if (min < 180) { date = shift(date, -1); min += 1440; } const d = dayOf(date); if (!d) return null; let best = null; for (const x of dayTimes(d)) { const off = min < x.start ? (x.start - min) * 1.2 : min > x.end ? min - x.end : 0; if (!best || off < best.off) best = { off, id: x.id }; } return best && { day: d.id, stop: best.id }; }
async function addPhotos(files) {
  const how = picks; picks = null; if (!files.length || !how) return; if (!J.ok()) return toast('This browser will not store photos.');
  let ok = 0, sorted = 0, err = '', other = new Set(); for (let i = 0; i < files.length; i++) {
    if (files.length > 1) toast('Adding ' + (i + 1) + ' of ' + files.length + '…');
    try { let stop = how.id, day = how.day; if (!stop) { const t = await J.taken(files[i]), a = t && stopAt(t.date, t.min); if (a) { stop = a.stop; day = a.day; sorted++; if (day !== how.day) other.add(day); } else { const d = dayById(day), p = S.prog[d.date]; stop = p && (p.at && p.at.id || p.last) || (d.stops.find(s => !s.fix && !s.flex) || d.stops[0] || {}).id; } } photos.push(await J.add(files[i], stop, day)); ok++; } catch (e) { err = /quota/i.test(String(e && e.name)) ? 'This phone is out of space for photos.' : e.message || 'One photo would not open.'; }
  }
  photos.sort((a, b) => (a.t && b.t ? a.t.min - b.t.min : 0) || a.n - b.n); render(); if (how.id && sheetKey === 'write' + how.id) writeSheet(how.id);
  toast(ok ? plural(ok, 'photo') + ' added' + (!how.id && sorted < ok ? '. ' + (ok - sorted) + ' had no time on ' + (ok - sorted === 1 ? 'it' : 'them') + ', so check where ' + (ok - sorted === 1 ? 'it' : 'they') + ' went.' : other.size ? ', some to ' + [...other].map(x => dayById(x).name).join(' and ') + '.' : '') + (err ? ' ' + err : '') : err || 'Nothing was added.');
}
async function view(id) {
  const p = photos.find(x => x.id === id), v = $('#viewer'); if (!p) return; const b = await J.full(id); if (!b) return; if (shown) URL.revokeObjectURL(shown.u); shown = { id, u: URL.createObjectURL(b) }; const s = stopById(p.stop);
  v.innerHTML = '<div class="top">' + backBtn('unview') + '<span>' + esc(s ? s.n : '') + (p.t ? ', ' + E.clock(p.t.min) : '') + '</span></div><div class="c"><img alt="" src="' + shown.u + '"></div><div class="rowb">' + btn('pmove', 'Move to another stop', 'data-id="' + id + '"', 'small') + btn('pdel', ic('trash-2') + 'Delete', 'data-id="' + id + '"', 'small') + '</div>'; $('#toast').hidden = true; v.hidden = false;
}
const unview = () => { $('#viewer').hidden = true; placeToast(); $('#viewer').innerHTML = ''; if (shown) { URL.revokeObjectURL(shown.u); shown = null; } };
/* The day drawn as one tall picture to keep or send. */
async function poster(dayId) {
  const day = dayById(dayId), W = 1080, L = 150, R = W - 64, rows = dayTimes(day).map(x => ({ ...x, ph: thumbs(x.id), j: S.j[x.id] || '' })).filter(x => x.ph.length || x.j || !x.s.flex && x.s.k !== 'bed'), c = document.createElement('canvas'), g = c.getContext('2d'), F = (w, s) => w + ' ' + s + 'px "Helvetica Neue",Helvetica,"Liberation Sans",Arial,sans-serif', T = s => '800 ' + s + 'px "League Spartan","Helvetica Neue",Helvetica,Arial,sans-serif', [wallC, bandC, wordC] = DAYCOL[cOf(day)]; try { await document.fonts.load(T(82)); } catch (e) {}
  const wrapT = (t, w) => { const out = []; let l = ''; for (const q of t.split(/\s+/)) { if (g.measureText(l + ' ' + q).width > w && l) { out.push(l); l = q; } else l = l ? l + ' ' + q : q; } if (l) out.push(l); return out; };
  const grid = n => n === 1 ? [[0, 0, 1, .72]] : n === 2 ? [[0, 0, .5, .5], [.5, 0, .5, .5]] : n === 3 ? [[0, 0, 1 / 3, 1 / 3], [1 / 3, 0, 1 / 3, 1 / 3], [2 / 3, 0, 1 / 3, 1 / 3]] : n === 4 ? [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]] : Array.from({ length: Math.min(n, 9) }, (_, i) => [i % 3 / 3, Math.floor(i / 3) / 3, 1 / 3, 1 / 3]);
  const pw = R - L, u = 13, pic = 18 * u; g.font = T(86); const title = wrapT(titleOf(day), W - 128 - pic - 40), hh = Math.max(pic + 104, 96 + title.length * 84 + 74) + 26; let y = hh + 62, plan = [];
  for (const x of rows) { g.font = F(400, 36); const txt = x.j ? wrapT(x.j, pw) : [], cells = grid(x.ph.length || 0), gh = x.ph.length ? Math.max(...cells.map(z => z[1] + z[3])) * pw : 0; plan.push({ x, y, txt, cells, gh }); y += 62 + 44 + (txt.length ? txt.length * 48 + 14 : 0) + (gh ? gh + 22 : 0) + 50; }
  const H = y + 70, K = Math.min(1, 15000 / H); c.width = Math.round(W * K); c.height = Math.round(H * K); g.scale(K, K); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = wallC; g.fillRect(0, 0, W, hh); g.fillStyle = wordC; g.globalAlpha = .13; for (let q = 0; q < W; q += 54) g.fillRect(q, 0, 2, hh); for (let q = 0; q < hh; q += 54) g.fillRect(0, q, W, 2); g.globalAlpha = 1; g.fillStyle = bandC; g.fillRect(0, hh - 26, W, 26); g.fillStyle = 'rgba(255,255,255,.24)'; for (let q = 0; q < W; q += 26) g.fillRect(q, hh - 26, 2, 26);
  eachTile(wname(picOf(day)), bandC, (x, z, col) => { g.fillStyle = col; g.fillRect(W - 64 - pic + x * u, 52 + z * u, u * .9, u * .9); }); g.fillStyle = wordC; g.font = T(86); title.forEach((t, i) => g.fillText(t, 60, 128 + i * 84)); g.font = F(500, 35); g.fillText(longDate(day) + ', ' + parts(day)[0], 64, hh - 58);
  const X0 = 96; plan.forEach((q, i) => { const nx = plan[i + 1]; if (!nx) return; const ride = nx.x.leg && nx.x.leg.segs.find(s => s.r && s.line), a = q.y + 22, b = nx.y + 22; g.save(); if (ride) { g.strokeStyle = '#' + ride.line; g.lineWidth = 16; } else { g.strokeStyle = '#8e8aa8'; g.lineWidth = 9; g.lineCap = 'round'; g.setLineDash([1, 20]); } g.beginPath(); g.moveTo(X0, a); g.lineTo(X0, b); g.stroke(); g.restore(); });
  for (const q of plan) {
    const { x } = q; g.fillStyle = '#fff'; g.fillRect(X0 - 31, q.y - 9, 62, 62); g.fillStyle = wallC; g.fillRect(X0 - 25, q.y - 3, 50, 50); g.fillStyle = wordC; g.font = F(700, 32); g.textAlign = 'center'; g.fillText(String(plan.indexOf(q) + 1), X0, q.y + 33); g.textAlign = 'left'; g.fillStyle = '#1b1936'; g.font = F(700, 50); let nm = x.s.n; while (g.measureText(nm).width > pw && nm.length > 4) nm = nm.slice(0, -2) + '…'; g.fillText(nm, L, q.y + 40); g.fillStyle = '#565470'; g.font = F(400, 32); g.fillText(E.clock(x.start), L, q.y + 84); let yy = q.y + 106;
    if (q.txt.length) { g.fillStyle = '#1b1936'; g.font = F(400, 36); q.txt.forEach((t, i) => g.fillText(t, L, yy + 38 + i * 48)); yy += q.txt.length * 48 + 14; }
    if (q.gh) { yy += 8; for (let i = 0; i < q.cells.length; i++) { const [cx, cy, cw, ch] = q.cells[i], b = await J.full(x.ph[i].id); if (!b) continue; const u = URL.createObjectURL(b), im = await new Promise(ok => { const z = new Image(); z.onload = () => ok(z); z.onerror = () => ok(null); z.src = u; }); URL.revokeObjectURL(u); if (!im) continue; const dx = L + cx * pw + 4, dy = yy + cy * pw, dw = cw * pw - 8, dh = ch * pw - 8, k = Math.max(dw / im.width, dh / im.height), sw = dw / k, sh = dh / k; g.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, dx, dy, dw, dh); } }
  }
  g.fillStyle = '#565470'; g.font = F(500, 30); g.fillText(TRIP.title, 64, H - 34);
  return new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
}
let sharing = null;
async function shareDay(dayId) {
  toast('Drawing the day…'); const day = dayById(dayId); let b; try { b = await poster(dayId); } catch (e) { return toast('That did not work. Try with fewer photos.'); } if (!b) return toast('That did not work. Try with fewer photos.');
  sharing = new File([b], day.name + ' ' + titleOf(day).replace(/[^\w ]/g, '') + '.jpg', { type: 'image/jpeg' }); if (shown) URL.revokeObjectURL(shown.u); shown = { u: URL.createObjectURL(b) }; $('#toast').hidden = true; const v = $('#viewer');
  v.innerHTML = '<div class="top">' + backBtn('unview') + '<span>' + esc(day.name) + '</span></div><div class="c" style="overflow:auto;place-items:start center;-webkit-overflow-scrolling:touch"><img alt="' + esc(day.name) + ' as a strip of stops" src="' + shown.u + '" style="max-height:none;width:100%"></div><div class="rowb" style="padding-top:10px">' + btn('doshare', ic('share') + 'Save or send it', '', 'small') + '</div>'; v.hidden = false;
}

/* ---------- TWO PHONES, ONE PLAN ---------- */
/* Off until somebody turns it on and says whose phone this is. After that every change goes to the other phone and theirs comes here. How two sets of changes become one is in share.js. */
let SH = null, net = null, shKeys = null, shVals = null, inbox = {}, shSt = { open: 0, read: 0, stored: 0 }, waiting4 = null, capT = 0, tellT = 0, inT = 0, sleptAt = 0, noteId = '', baseV = null, pairing = 0;
const canShare = () => HOSTED && !!TRIP.share && !!window.Share && !!window.LIB && 'WebSocket' in window, linked = () => !!(SH && SH.on), saveSH = () => store.set('lz.sh', SH);
const world = s => ({ ideas: s.ideas, todo: s.todo || {}, pace: s.set ? s.set.pace : 20, mine: s.which === 'own' ? s.alt : s, own: s.which === 'own' ? s : s.alt });
const baseVals = () => baseV || (baseV = Share.flat({ ideas: [], todo: {}, pace: 20, mine: suggested(), own: null }, {})), planVals = () => shVals = Share.flat(world(S), shVals || baseVals());
const others2 = () => Object.values((SH && SH.who) || {}).filter(x => x.n !== SH.name).sort((a, b) => b.t - a.t), partner = () => (others2()[0] || {}).n || (TRIP.who || []).find(n => !SH || n !== SH.name) || 'the other phone';
function putVals(s, V) { // cells back into a plan
  if (V['own|X'] && !world(s).own) s.alt = blank(); const w = world(s), n = Share.build(w, V); s.ideas = n.ideas; for (const p of ['mine', 'own']) if (w[p]) Object.assign(w[p], n[p]); return n;
}
/* What changed on this phone since last time. */
function noteMine(o) { clearTimeout(capT); if (!linked() || sim) return 0; const n = Share.capture(SH, planVals(), baseVals(), SH.dev, o); if (n) { SH.dirty = 1; saveSH(); tellSoon(); } return n; }
const noteSoon = () => { if (!linked() || sim) return; clearTimeout(capT); capT = setTimeout(noteMine, 200); }, tellSoon = ms => { clearTimeout(tellT); tellT = setTimeout(tell, ms == null ? 600 : ms); };
async function tell() {
  clearTimeout(tellT); if (!linked() || !shKeys || !net) return; const last = TRIP.days[TRIP.days.length - 1], stamp = SH.t, at = Math.max(Math.floor(Date.now() / 1000), (SH.sent || 0) + 1); SH.sent = at;
  const n = Share.note(shKeys, SH.dev, await Share.pack({ v: 1, n: SH.name, w: S.which, c: Share.mine(SH.c) }, shKeys), at, Math.floor(Date.parse(last.date + 'T00:00Z') / 1000) + 45 * 86400); if (at !== SH.sent) return;
  noteId = n.id; SH.wait = stamp; saveSH(); net.send(n);
}
async function heard(dev, n) { let doc; try { doc = await Share.unpack(n.content, shKeys); } catch (e) { return; } if (!doc || doc.v !== 1 || !doc.c) return; doc.at = n.created_at; if (inbox[dev] && inbox[dev].at > doc.at) return; inbox[dev] = doc; if (linked()) takeIn(); }
// Never while a sheet is open or somebody is typing or dragging: it waits its turn.
let typedAt = 0; addEventListener('input', () => { typedAt = Date.now(); }, true); addEventListener('focusin', () => { typedAt = Date.now(); }, true);
const busyField = () => { const f = document.activeElement; return !!f && /^(INPUT|TEXTAREA)$/.test(f.tagName) && (f.id !== 'ideabox' || Date.now() - typedAt < (f.value.trim() ? 20000 : 2500)); };
const calm = () => !sim && !pinning && !pressing && !$('.drag') && $('#viewer').hidden && ($('#sheet').hidden || sheetKey === 'together') && !busyField();
function takeIn() {
  clearTimeout(inT); if (!linked() || !Object.keys(inbox).length) return; if (!calm()) { inT = setTimeout(takeIn, 700); return; }
  noteMine(); const got = inbox, ch = []; inbox = {};
  for (const dev in got) { SH.who[dev] = { n: got[dev].n, at: got[dev].at, t: Object.values(got[dev].c).reduce((m, c) => c[1] === dev ? Math.max(m, c[0]) : m, 0) }; ch.push(...Share.merge(SH, got[dev].c)); }
  if (!ch.length) { saveSH(); return shareLine(); }
  movedBase = runs(); undo = undo.slice(-12).map(u => { const o = JSON.parse(u), V = Share.flat(world(o), shVals); for (const c of ch) if (!/^(T\||P$)/.test(c.k)) { if (c.is === undefined) delete V[c.k]; else V[c.k] = c.is; } putVals(o, V); return JSON.stringify(o); }); // Undo takes back your own step, not theirs
  fromCells(); saveSH(); 
  const turned = onePlan(); if (turned) { movedBase = runs(); save(); } const after = runs(); moved = {}; movedAt = Date.now(); movedWho = (SH.who[ch[ch.length - 1].by] || {}).n || 'the other phone'; series = ''; for (const d of S.days) { const m = movedBase[d.id] && E.moved(movedBase[d.id], after[d.id]); if (m && Object.keys(m).length) moved[d.id] = m; }
  if (nav && nav.id && !stopById(nav.id)) { stopWalk(); nav = null; } render(); shareLine(); if (turned) toast(movedWho + ' is planning from your list. These are your days now'); else sayChanges(ch); lookUp();
}
function fromCells() {
  const V = Share.alive(SH.c), n = putVals(S, V), m = world(S).mine; S.todo = n.todo; if (S.set.pace !== n.pace) { S.set.pace = n.pace; E.setPace(n.pace); } shVals = V;
  for (const d of m.days) if (m.newer[d.id] && hash(d) === m.newer[d.id]) { m.base[d.id] = m.newer[d.id]; delete m.newer[d.id]; } if (!store.set('lz.s', S)) toast('This phone is out of space for the app. The last change may not be kept.'); keepPast();
}
/* One line on what the other person did: who, what, and which day. */
function sayChanges(ch) {
  const by = ch[ch.length - 1].by, who = (SH.who[by] || {}).n || 'The other phone', w = S.which, day = c => (dayById(c.d) || {}).name, bits = [], here = ch.filter(c => !c.k.startsWith(w === 'own' ? 'mine|' : 'own|')), st = here.filter(c => c.k.startsWith(w + '|S|')), id = here.filter(c => c.k.startsWith('I|')); let go = null;
  for (const c of st) { const d = c.is || c.was, n = d.s.n; if (c.is) go = c.is.d; bits.push(!c.was ? 'added ' + n + ' to ' + day(c.is) : !c.is ? id.some(x => x.is && !x.was && x.k.endsWith('|' + d.s.id)) ? 'moved ' + n + ' from ' + day(c.was) + ' to the list' : 'took ' + n + ' off ' + day(c.was) : c.was.d !== c.is.d ? 'moved ' + n + ' to ' + day(c.is) : 'changed ' + n + ' on ' + day(c.is)); }
  for (const c of id) if (!c.was || !c.is) { const n = (c.is || c.was).s; if (!st.some(x => x.k.endsWith('|' + n.id))) bits.push(c.is ? 'added ' + n.n + ' to the list' : 'took ' + n.n + ' off the list'); }
  if (!here.length) return; // only in the plan nobody looks at anymore
  if (own() && st.length + id.length > 1 && [...st, ...id].every(c => !c.is) && !S.ideas.length && !S.days.some(d => free(d).length)) return toast(who + ' cleared everything to start over', tab === 'ideas' ? '' : 'Show', tab === 'ideas' ? null : () => { tab = 'ideas'; ideaView = 'list'; render(); });
  const ds = [...new Set(st.map(c => (c.is || c.was).d))], text = bits.length && bits.length < 3 ? bits.join(' and ') : st.length > 2 && ds.length === 1 && !id.length ? 'changed ' + (dayById(ds[0]) || {}).name : st.length > 2 && st.every(c => c.t === st[0].t) ? 'planned the days' : bits.length ? 'made ' + bits.length + ' changes' : id.length ? 'changed the list' : 'changed the plan', at = go ? tab === 'plan' && planDay === go ? null : () => { planDay = go; tab = 'plan'; render(); $('#v-plan').scrollTop = 0; } : tab !== 'ideas' && id.length ? () => { tab = 'ideas'; render(); } : null;
  toast(who + ' ' + text, at ? 'Show' : '', at);
}
/* Getting connected, and staying so. */
async function netUp() {
  if (!shKeys) shKeys = await Share.keys(TRIP.share); if (net) net.stop();
  net = Share.net({ pk: shKeys.pk, dev: SH.dev, relays: TRIP.relays, since: () => { const l = linked() ? Object.values(SH.who).map(x => x.at || 0) : []; return l.length ? Math.min(...l) + 1 : 0; }, onNote: heard, onState: st => { shSt = st; if (linked() && st.stored && st.note === noteId && SH.dirty && SH.wait === SH.t) { SH.dirty = 0; saveSH(); } if (waiting4) waiting4(); shareLine(); } }); net.start();
}
async function shareStart() { // at every start, once it has been turned on
  if (!canShare()) return gather(); SH = store.get('lz.sh'); if (!linked()) { SH = null; gather(); return; } keepPast(); gather(); noteMine(); try { await netUp(); if (SH.dirty || Date.now() / 1000 - SH.sent > 43200) tell(); } catch (e) { net = null; }
}
const shareWake = () => { if (!linked() || !net) return; net.again(); if (SH.dirty) tellSoon(300); };
const ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : plural(Math.round(m / 1440), 'day') + ' ago'; };
const shareSay = () => { const o = others2().find(x => x.t > 1e12 + 5), l = others2().length; return !l ? 'Waiting for ' + partner() + ' to join.' : !shSt.open ? 'No connection. Changes go over when there is one.' : SH.dirty ? 'Sending your changes…' : o ? 'Up to date. Last change from ' + o.n + ' ' + ago(o.t) + '.' : 'Up to date.'; };
const shareTitle = () => !linked() ? 'Plan together on two phones' : others2().length ? 'Shared with ' + partner() : 'Waiting for ' + partner() + ' to join';
let togSig = ''; const togetherSig = () => linked() ? [others2().length, shareSay(), !!shSt.open, SH.dirty].join('|') : 'off'; // draw the open sheet again only when it would say something new, so a tap is never lost
function shareLine() { const e = $('#shareline'); if (e) e.textContent = shareTitle(); const p = $('#sharesay'), sig = togetherSig(); if (sheetKey === 'together' && !$('#sheet').hidden && !pairing && sig !== togSig) { if (pressing) setTimeout(shareLine, 200); else together(); } if (p && linked()) p.textContent = shareSay(); }
/* The sheet: who is this, looking, choose, and how it is going. */
const shareFine = () => '<p class="mute" style="margin-top:16px;font-size:15px">Photos, notes and confirmation codes stay on the phone they were put into. The plan travels scrambled through a few free public servers, and nobody can read it without your passcode.</p>';
function together(first) {
  togSig = togetherSig(); if (linked()) { const l = others2().length, p = partner();
    return sheet('<p style="margin-top:4px">' + (l ? 'You two are on the same plan. Whatever either of you adds, moves or takes off shows up on both phones.' : 'This phone is ready. Now ' + esc(p) + ' opens the same address, types the same passcode and picks a name.') + '</p><p class="mute" style="margin-top:10px">' + esc(l ? shareSay() : shSt.open ? SH.dirty ? 'Sending your plan…' : 'Your plan is ready to be picked up.' : 'No connection right now. It goes out when there is one.') + '</p><div class="rowb" style="margin-top:16px">' + (l ? btn('close', 'Done') : btn('sendlink', ic('share') + 'Send ' + esc(p) + ' the link')) + (l ? btn('sendlink', 'Send the link again', '', 'soft') : btn('close', 'Done', '', 'soft')) + '</div>' + (Object.values(SH.who).some(x => x.n === SH.name && x.at * 1000 > SH.from + 2000) ? '<p style="margin-top:14px">Another phone also goes by ' + esc(SH.name) + '. Stop sharing on one of them and pick the other name.</p>' : '') + shareFine() + '<div style="margin-top:14px">' + btn('unshare', 'Stop sharing on this phone', '', 'small line') + '</div>', 'Plan together', 'together', () => together()); }
  sheet('<p style="margin-top:4px">' + (first ? 'You can both change this plan. Whatever one of you adds, moves or takes off shows up on the other phone.' : 'Turn this on for both phones. Whatever one of you adds, moves or takes off shows up on the other.') + '</p><label class="f">Who is holding this phone?</label><div class="rowb">' + (TRIP.who || []).map(n => btn('iam', esc(n), 'data-v="' + esc(n) + '"')).join('') + '</div>' + (first ? '<div style="margin-top:10px">' + btn('close', 'Not now', '', 'soft') + '</div>' : '') + shareFine(), 'Plan together', 'together', () => together(first));
}
async function pairUp(name) {
  const me = ++pairing, off = () => { pairing = 0; waiting4 = null; if (net) net.stop(); net = null; SH = null; }, gone = () => me !== pairing || sheetKey !== 'together';
  SH = { on: false, dev: Math.random().toString(36).slice(2, 10), name, c: {}, t: 0, who: {}, sent: 0, dirty: 0, from: Date.now() }; inbox = {}; shVals = null; sheet('<p style="margin-top:4px" aria-live="polite">Looking for the other phone\'s plan…</p><div class="bar" style="margin-top:14px"><i style="width:60%"></i></div>', 'Plan together', 'together');
  try { await netUp(); } catch (e) { off(); return sheet('<p style="margin-top:4px">This browser is too old to share a plan. Update the phone and try again.</p>', 'Plan together', 'together', () => together()); }
  const t0 = Date.now(); let found = 0; await new Promise(ok => { const look = () => { const n = Object.keys(inbox).length, t = Date.now() - t0, a = net ? net.answered : 0; if (n && !found) found = t; if (gone() || n && (a >= 3 || t - found > 1500) || !n && (a === net.tried || a >= 3 && t > 2500 || a && t > 6000 || t > 11000)) { clearInterval(iv); waiting4 = null; ok(); } }, iv = setInterval(look, 200); waiting4 = look; });
  if (gone()) return off();
  if (!net.answered) { off(); return sheet('<p style="margin-top:4px">I could not get through. Check your connection and try again.</p><div class="rowb" style="margin-top:16px">' + btn('iam', 'Try again', 'data-v="' + esc(name) + '"') + btn('close', 'Not now', '', 'soft') + '</div>', 'Plan together', 'together', () => together()); }
  await sleep(150); pairing = 0; for (const d in inbox) if (!Object.keys(inbox[d].c).length) { SH.who[d] = { n: inbox[d].n, at: inbox[d].at, t: 0 }; delete inbox[d]; }
  if (!Object.keys(inbox).length) return joinIn(true);
  const n = Share.capture({ c: {}, t: 0 }, Share.flat(untouched() ? { ...world(S), own: null } : world(S), baseVals()), baseVals(), SH.dev), from = (Object.values(inbox).find(d => d.n !== name) || {}).n; if (!n) return joinIn(false);
  pairing = me; sheet('<p style="margin-top:4px">' + (from ? esc(from) + ' is already sharing a plan' : 'There is a shared plan already') + ', and this phone has changes of its own.</p><div class="rowb" style="margin-top:16px">' + btn('joinboth', 'Put both together') + btn('jointheirs', 'Use the shared plan', '', 'soft') + '</div><p class="mute" style="margin-top:12px;font-size:15px">Together keeps everything. Where you both changed the same stop, the shared one stays. Using the shared plan drops what was changed on this phone.</p>', 'Plan together', 'together', () => together());
}
function joinIn(keep) { // keep: what was already changed on this phone goes in too, underneath whatever the shared plan says
  if (!SH) return together(); pairing = 0; const docs = Object.values(inbox).sort((a, b) => b.at - a.at); if (!keep) { const { prog, codes, j, set } = S; S = { ...fresh(), prog, codes, j, set }; }
  undo = []; moved = {}; shVals = null; SH.on = true; noteMine(docs.length ? { low: 1 } : {}); for (const d in inbox) { SH.who[d] = { n: inbox[d].n, at: inbox[d].at, t: Object.values(inbox[d].c).reduce((m, c) => c[1] === d ? Math.max(m, c[0]) : m, 0) }; Share.merge(SH, inbox[d].c); } inbox = {}; fromCells();
  if (onePlan()) save(); SH.dirty = 1; saveSH(); tell(); render(); together(); lookUp();
}
function unshare() { if (net && shKeys && SH) { const n = net, at = (SH.sent || 0) + 1; Share.pack({ v: 1, n: SH.name, w: 'mine', c: Share.mine(SH.c) }, shKeys).then(c => n.send(Share.note(shKeys, SH ? SH.dev : 'x', c, Math.max(at, Math.floor(Date.now() / 1000))))).catch(() => {}).then(() => setTimeout(() => n.stop(), 1500)); } net = null; store.del('lz.sh'); SH = null; shVals = null; inbox = {}; closeSheet(); render(); toast('This phone keeps its own copy from here on'); }
async function sendLink() { const url = location.origin + location.pathname, text = 'Our trip plan. Open this on your phone and type the passcode I give you.'; try { if (navigator.share) return await navigator.share({ title: 'Trip liaison', text, url }); } catch (e) { if (e && e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(url); toast('The link is copied. Paste it into a message.'); } catch (e) { sheet('<p style="margin-top:4px;word-break:break-all">' + esc(url) + '</p>', 'The link'); } }

/* ---------- BOOKINGS AND SETTINGS ---------- */
function bookingOf(b) { // follow the plan if a ticket was changed there
  const s = b.stop && stopById(b.stop), o = b.stop && TRIP.days.flatMap(d => d.stops).find(x => x.id === b.stop); if (!s || s.t === o.t && s.dur === o.dur) return b; return { ...b, n: s.n.replace(/ to .*$/, ''), a: [b.a[0], E.clock(s.t)], b: [b.b[0], E.clock(s.t + s.dur)] };
}
let openTk = null; // the ticket somebody asked to see
const mrow = (i, b, s, act, x = '', c = 0, id = '') => '<button class="mrow c' + c + '" type="button" data-a="' + act + '" ' + x + '><i>' + ic(i) + '</i><span><b>' + b + '</b><small' + (id ? ' id="' + id + '"' : '') + '>' + s + '</small></span>' + ic('chevron-right') + '</button>';
function ticketCard(b, open) {
  const d = dayWith((b.of || [])[0]) || TRIP.days.find(x => x.stops.some(s => (b.of || []).includes(s.id)));
  return '<details class="tk c' + cOf(d) + '" id="tk-' + b.code + '"' + (open ? ' open' : '') + '><summary><i>' + ic(kIcon[b.k]) + '</i><span><b>' + esc(b.n) + '</b><small>' + esc(b.when) + ', ' + esc(b.k === 'bed' ? 'check in ' + b.a[1] : b.a[1] + ' to ' + b.b[1]) + '</small></span>' + ic('chevron-down') + '</summary><div class="ab"><div><small>' + esc(b.a[0]) + '</small><b>' + esc(b.a[1]) + '</b></div><div><small>' + esc(b.b[0]) + '</small><b>' + esc(b.b[1]) + '</b></div></div><ul>' + b.rows.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul><div class="code">' + (b.tel ? '<a class="btn small soft" style="width:100%" href="tel:+1' + b.tel.replace(/\D/g, '') + '">' + ic('phone') + 'Call ' + esc(b.tel) + '</a>' : '') + '<label class="f" for="c-' + b.code + '">Confirmation code</label><input id="c-' + b.code + '" type="text" data-c="code" data-id="' + b.code + '" autocomplete="off" autocapitalize="characters" placeholder="Stays on this phone" value="' + esc(S.codes[b.code] || '') + '"></div></details>';
}
function renderTrip() {
  const el = $('#v-trip'), top = el.scrollTop, act = document.activeElement; if (act && el.contains(act) && /INPUT|TEXTAREA/.test(act.tagName)) return;
  const was = $$('#v-trip details[open]').map(x => x.id), l = TRIP.bookings.map(bookingOf), left = TRIP.todo.filter(t => !S.todo[t[0]]).length, open = id => was.includes(id), fold = (id, h, s, body) => '<div class="box"><details id="' + id + '"' + (open(id) ? ' open' : '') + '><summary><span>' + h + '<small>' + s + '</small></span>' + ic('chevron-down') + '</summary><div style="padding:4px 0 12px">' + body + '</div></details></div>';
  el.innerHTML = '<header class="tb"><div class="wrap"><div class="in">' + backBtn('tab', 'data-t="' + tripBack + '"') + '</div></div></header>' + wall(0, 'Bookings and more', 'Tickets, help and settings.', 'ticket') + '<div class="wrap" style="padding-bottom:34px">' +
    '<section class="grp"><h2>Bookings</h2><p>Tap one for the details and a place to keep its confirmation code.</p>' + l.map(b => ticketCard(b, openTk === b.code || open('tk-' + b.code))).join('') + '</section>' +
    '<section class="grp"><h2>Help</h2>' + mrow('circle-help', 'How it works', 'A one minute tour of the app', 'howto') + mrow('play', 'Practice a day', 'Try it with a pretend clock. Your real plan is not touched', 'rehearse') + '</section>' +
    '<section class="grp"><h2>Before you go</h2>' + fold('todo', left ? plural(left, 'thing') + ' left to settle' : 'All set', left ? 'Tap to see the list' : 'Everything is checked off', todoHTML()) + '</section>' +
    (canShare() ? '<section class="grp"><h2>Two phones</h2>' + mrow('users', linked() ? 'Planning together' : 'Plan together', esc(linked() ? shareSay() : 'What one of you changes shows up on the other phone'), 'together', '', 0, 'sharesay') + '</section>' : '') +
    '<section class="grp"><h2>Settings</h2><div class="box"><h3>How fast you two walk</h3><p>Changes every walking time in the plan.</p>' + chipset([25, 20, 17], S.set.pace, 'pace', v => ({ 25: 'Easy', 20: 'Normal', 17: 'Quick' })[v]) + '</div>' +
    '<div class="box"><h3>Winter look</h3><p>Snow on the pictures. Flakes over a day\'s picture mean snow is in the forecast.</p>' + chipset(['', 'off'], S.set.snow || '', 'snowset', v => v ? 'Off' : 'On') + '</div>' +
    '<div class="box"><h3>Light or dark</h3><p>Automatic follows your phone.</p>' + chipset(['', 'light', 'dark'], S.set.look || '', 'look', v => ({ '': 'Automatic', light: 'Light', dark: 'Dark' })[v]) + '</div>' +
    (HOSTED ? '<div class="box"><h3>Without a signal</h3><p id="saved">' + esc(savedText(needWalks().length)) + '</p></div>' : '') +
    fold('bak', 'Backup', 'Keep a copy of your plan', '<p class="mute">' + (linked() ? 'Your plan is on this phone and the one you share with.' : 'Everything you change lives on this phone.') + ' Copy a backup into a note now and then. Photos are not in it, so save each day as a picture from Journal.</p><div class="rowb">' + btn('backup', ic('copy') + 'Copy a backup', '', 'small soft') + btn('restore', 'Bring one in', '', 'small soft') + '</div>') +
    fold('priv', 'What leaves your phone', 'And what never does', '<p class="mute">' + (PREVIEW ? 'Nothing. This is the try-out copy.' : 'The start and end of a walk go to a free OpenStreetMap routing server. Places you look up go to its search, in New York to the city\'s own restaurant list, and when those have nothing to the two cities\' address lookups and Wikipedia. The map loads pictures of the area on screen. Train times come from the MTA and the forecast from Open-Meteo, or the National Weather Service when that does not answer. ' + (linked() ? 'While you share, a scrambled copy of the plan and the list goes to the other phone through a few free public servers that cannot read it. Codes, photos and notes stay here.' : 'Your plan, codes, photos and notes stay here.')) + '</p>') +
    (HOSTED ? mrow('gauge', 'Test this phone', 'Checks maps, directions, trains and the rest', 'tab', 'data-t="check"') + mrow('lock', 'Lock this phone', 'It asks for the passcode again', 'asklock') : '') +
    mrow('rotate-ccw', own() ? 'Empty our days' : 'Put back the original plan', own() ? 'Every stop goes back on your list' : 'Undoes every change to the suggested plan', 'resetall') + (own() ? mrow('trash-2', 'Start over', 'Empties your list and your days. Bookings stay', 'askwipe') : '') + (Object.keys(pastBox()).length ? mrow('clock', 'Every place so far', 'What you added, and what you took off again', 'past') : '') + '</section></div>';
  if (openTk) { const t = $('#tk-' + openTk); openTk = null; if (t) { el.scrollTop = t.offsetTop - 70; return; } } el.scrollTop = top;
}
let tripBack = 'today';
/* Everything the app leans on, tested on this phone. */
let checks = [], checking = false, locSay = '';
const checkList = () => {
  const city = TRIP.days[0].city, c = TRIP.wx[city], n = 2 ** 15, r = c[0] * Math.PI / 180, x = Math.floor((c[1] + 180) / 360 * n), y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  return [['Map pictures', () => new Promise((ok, no) => { const i = new Image(), t = setTimeout(no, 12000); i.onload = () => { clearTimeout(t); ok(); }; i.onerror = no; i.src = 'https://tile.openstreetmap.org/15/' + x + '/' + y + '.png'; })],
    ['Walking directions', () => osrm('routed-foot/route/v1/foot/' + llq(c) + ';' + llq([c[0] + .004, c[1] + .002]) + '?overview=false')], ['Place search', async () => { if (!(await nomi('library', city)).length) throw 0; }],
    ['Backup place search', async () => { const l = [await addressBook('350 5th Avenue', 'nyc'), await addressBook('1400 John F Kennedy Blvd', 'phl'), await wiki('Statue of Liberty', 'nyc')]; if (l.some(x => !x.length)) throw 0; }], ['Weather', () => V.forecast(c[0], c[1])], ['Live subway trains', () => V.ping()], ['Subway stairs', () => V.stairs()], ...Object.values((TRIP.guide || {}).live || {}).map(g => ['Open restaurants', () => V.get(g.url + '?$limit=1&$select=dba', 'json').then(x => x.length || Promise.reject())]),
    ...(canShare() ? [['Sharing between phones', () => Share.reach(2)]] : []), ['Photo storage', async () => { if (!J.ok()) throw 0; await J.all(); }], ['Opening without a signal', async () => { if (!navigator.serviceWorker || !navigator.serviceWorker.controller) throw 0; }]];
};
async function runChecks() { if (checking) return; checking = true; const l = checkList(); checks = l.map(x => ({ n: x[0], st: 0 })); renderCheck(); for (let i = 0; i < l.length; i++) { try { await l[i][1](); checks[i].st = 1; } catch (e) { checks[i].st = 2; } if (tab === 'check') renderCheck(); } checking = false; if (tab === 'check') renderCheck(); }
function renderCheck() {
  const el = $('#v-check'), top = el.scrollTop, bad = checks.filter(x => x.st === 2).length, done = checks.length && !checking;
  put(el, '<header class="tb"><div class="wrap"><div class="in">' + backBtn('tab', 'data-t="trip"') + '</div></div></header>' + wall(0, 'Phone check', !done ? 'Testing everything the app leans on.' : bad ? plural(bad, 'thing') + ' did not answer.' : 'Everything answered.', 'ticket') + '<div class="wrap"><div class="blk"><h2>Your location</h2><p class="mute">' + esc(locSay || 'GPS needs your permission once.') + '</p>' + btn('whereami', ic('locate-fixed') + 'Test my location', 'style="margin-top:12px"') + '</div><ul class="ck">' + checks.map(x => '<li><span>' + x.n + '</span><b class="' + (x.st === 2 ? 'no' : x.st ? '' : 'mute') + '">' + (x.st ? ic(x.st === 1 ? 'check' : 'triangle-alert') : '') + ['Checking…', 'Works', 'Not working'][x.st] + '</b></li>').join('') + '</ul>' + (done && bad ? '<p class="mute" style="margin-top:12px">Check that you are online, then run it again. If only opening without a signal failed, close the app and open it once more.</p>' : '') + (done ? '<div style="margin:16px 0 34px">' + btn('recheck', 'Run it again', '', 'soft') + '</div>' : '') + '</div>'); el.scrollTop = top;
}
function backup() { const { prog, ...s } = S, t = 'LIAISON1 ' + btoa(unescape(encodeURIComponent(JSON.stringify({ ...s, prog })))), done = () => toast('Copied. Paste it somewhere safe, like Notes.'); if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => sheet('<textarea style="height:240px" readonly>' + t + '</textarea>', 'Copy all of this')); else sheet('<textarea style="height:240px" readonly>' + t + '</textarea>', 'Copy all of this'); }
function restore(t) { try { const o = JSON.parse(decodeURIComponent(escape(atob(t.replace(/^\s*LIAISON1\s*/, '').replace(/\s+/g, ''))))); if (!o.days || o.v !== 2) throw 0; store.set('lz.s', o); S = adopt({ ...fresh(), one: 0, ...o }); oldPhone(); save(); E.setPace(S.set.pace); closeSheet(); render(); toast('Your plan is back'); } catch (e) { toast('That is not a backup from this app.'); } }

/* ---------- how it works: a short tour, with the real pieces of the app as pictures ---------- */
const TOUR = [
  () => ['Every day has a color', '<div class="demo" style="background:var(--night)"><div class="five5">' + S.days.map(d => '<span class="c' + cOf(d) + '">' + d.name.slice(0, 3) + '<b>' + parts(d)[2] + '</b></span>').join('') + '</div></div>', '<p>It is an old subway trick: stations had their own tile color so riders knew where they were. Here the color tells you which day you are looking at.</p>'],
  () => ['Today says what to do next', '<div class="demo c2"><div class="field c2"><div class="wrap"><div class="plate"><div class="num" style="font-size:74px;margin-top:4px">16<small>min</small></div><h1 style="font-size:25px">until you leave</h1><div class="car" style="margin-top:12px"><s class="done"></s><i class="done"></i><s class="done"></s><i class="here"></i><s></s><i></i><s></s><i></i><s></s></div></div></div></div></div>', '<p>On the trip it counts down to when you should head out and how much time you have to spare. If the day runs over, it tells you what to cut.</p>'],
  () => ['Change anything on the Plan', '<div class="demo c3"><div class="pad"><ol class="tl" style="margin:0"><li class="st"><time>2:36<small>PM</small></time><span class="dot">' + ic('shopping-bag') + '</span><span class="b"><b>A bookstore</b><small>2 h, until 4:36 PM</small></span><span class="grip">' + ic('grip-vertical') + '</span></li><li class="lg"><span class="way1"><span class="t">10 min</span><span class="segs"><span class="sg w"><i></i><span>Walk 0.5 miles</span></span></span></span></li></ol></div></div>', '<ul class="how">' + HOWDAY().replace(/<i>/g, '<i>') + '</ul>'],
  () => ['Your list builds the days', '<div class="demo"><div class="pad"><div style="background:var(--card);border-radius:9px;padding:12px 13px;box-shadow:inset 0 0 0 2px var(--mute)">pizza</div><div class="pickday" style="margin-top:10px"><div class="five2" style="--nd:' + S.days.length + '">' + S.days.map((d, i) => '<span class="c' + cOf(d) + '"' + (i === Math.min(2, S.days.length - 1) ? ' aria-pressed="true"' : '') + '>' + d.name.slice(0, 3) + '<b>' + parts(d)[2] + '</b></span>').join('') + '</div><div class="also"><span>You choose</span><span>Our list</span></div></div></div></div>', '<p>Type a place, an address or just a craving, or look through Local picks. When you are ready I sort the list into days, with travel, meals and opening hours worked out. Nothing goes on a day unless you put it on the list. I can build them at a good pace, or fit in as much as you can take.</p>'],
  () => ['Map, Journal and More', '<div class="demo"><div class="pad"><ul class="how" style="margin:0"><li><i class="f">' + ic('map') + '</i><span><b>Map</b> walks you to the next stop with GPS and shows live trains.</span></li><li><i class="f">' + ic('camera') + '</i><span><b>Journal</b> keeps your photos and notes, stop by stop.</span></li><li><i class="f">' + ic('ellipsis') + '</i><span><b>More</b>, at the top right, has your bookings, settings and this tour.</span></li></ul></div></div>', '<p>Want a dry run first? Practice a day plays it through with a pretend clock.</p>']
];
let tourAt = 0, tourThen = null;
function howto(k = 0) {
  tourAt = k; const [h, pic, txt] = TOUR[k](), last = k === TOUR.length - 1;
  sheet('<div class="tour">' + pic + '<h3>' + h + '</h3>' + txt + '<div class="dots" aria-hidden="true">' + TOUR.map((x, i) => '<i class="' + (i <= k ? 'on' : '') + '"></i>').join('') + '</div><div class="rowb">' + (k ? btn('tourgo', ic('chevron-left') + 'Back', 'data-v="' + (k - 1) + '"', 'soft') : btn('close', 'Skip', '', 'soft')) + (last ? btn('close', 'Done', 'data-v="done"') : btn('tourgo', 'Next', 'data-v="' + (k + 1) + '"')) + '</div>' + (last ? '<div class="rowb" style="margin-top:9px">' + btn('rehearse', ic('play') + 'Practice a day', '', 'small soft') + '</div>' : '') + '</div>', 'How it works', 'howto', () => howto(k));
}
/* Whatever way the tour is left, it counts as seen, and a new phone is then asked whose it is. */
function tourOver() { if (tourAt === TOUR.length - 1) saw('plan'); saw('tour'); const f = tourThen; tourThen = null; if (f) f(); }

/* ---------- practice ---------- */
function startSim() { const d = dayOf(now().date) || dayById(planDay) || S.days[0]; undo = []; moved = {}; sim = { date: d.date, min: 600, prog: {}, keep: JSON.stringify({ ...JSON.parse(snap()), j: S.j }), ll: null }; nav = null; tab = 'today'; simDay(d.stops[0] && d.stops[0].k === 'plane' ? 15 * 60 + 30 : hardStart(d) ? null : Math.max(540, d.go - 50)); render(); $('#v-today').scrollTop = 0; }
function simDay(t) { const d = dayOf(sim.date), r = E.run(d, TRIP); sim.min = t || r.rows[Math.min(1, r.rows.length - 1)].start + 5; sim.prog = {}; live(d); simPlace(); lastNudge = 'x'; }
function simPlace() { const d = dayOf(sim.date), p = sim.prog[sim.date], id = p && (p.at ? p.at.id : p.last), s = d.stops.find(x => x.id === id); sim.ll = s ? (p.at ? s.ll : s.out || s.ll) : d.start.ll; compass = null; }
function endSim() { stopWalk(); Object.assign(S, JSON.parse(sim.keep)); sim = null; nav = null; undo = []; moved = {}; compass = null; if (meM) { meM.remove(); meM = null; } tab = 'today'; render(); toast('Practice over. Your real plan is unchanged.'); noteSoon(); }
function simBar(light) {
  const el = $('#simbar'); el.hidden = !sim; if (!sim) return; const m = Math.round(sim.min); if (light && el.firstChild) { el.querySelector('output').textContent = E.clock(m); el.querySelector('input').value = m; return; }
  el.innerHTML = '<div class="t"><span>Practice <select data-c="simday" aria-label="Day to practice">' + S.days.map(d => '<option value="' + d.date + '"' + (d.date === sim.date ? ' selected' : '') + '>' + d.name + '</option>').join('') + '</select></span><output>' + E.clock(m) + '</output><button type="button" data-a="endsim">Stop</button></div><input id="simt" type="range" min="420" max="1430" step="5" value="' + m + '" data-c="simt" aria-label="Pretend time">';
}

/* ---------- render ---------- */
function render() {
  const tabs = [['today', 'clock', 'Today'], ['plan', 'route', 'Plan'], ['go', 'map', 'Map'], ['ideas', 'lightbulb', 'Ideas'], ['journal', 'camera', 'Journal']];
  $('#tabs').innerHTML = tabs.map(t => '<button type="button" data-a="tab" data-t="' + t[0] + '" ' + (tab === t[0] ? 'aria-current="page"' : '') + '><span>' + ic(t[1]) + '</span>' + t[2] + '</button>').join('');
  for (const t of [...tabs, ['trip'], ['check']]) $('#v-' + t[0]).hidden = tab !== t[0];
  ({ today: renderToday, plan: renderPlan, go: renderGo, ideas: renderIdeas, journal: renderJournal, trip: renderTrip, check: renderCheck })[tab](); paint(); placeToast(); simBar(); awake(tab === 'go' && !!nav && !sim);
}
function copyText(d) {
  const r = E.run(d, TRIP, {}), t = longDate(d) + ': ' + titleOf(d) + '\n' + E.clock(d.go) + '  Head out\n' + r.rows.map(x => E.clock(x.start) + '  ' + x.s.n + (x.s.a ? ' (' + x.s.a + ')' : '') + (hasTrip(x.leg) ? '\n    ' + legWord(x.leg) + x.leg.segs.filter(s => s.r).map(s => ', ' + s.r + ' to ' + s.to[0]).join('') : '')).join('\n') + (r.back ? '\n' + E.clock(r.back.t) + '  Back at ' + r.back.n : '');
  const done = () => toast('Copied. Paste it in a text.'); if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => sheet('<textarea style="height:280px" readonly>' + esc(t) + '</textarea>', 'Copy this')); else sheet('<textarea style="height:280px" readonly>' + esc(t) + '</textarea>', 'Copy this');
}
const moveTo = (d, id, to) => { const i = d.stops.findIndex(s => s.id === id), [s] = d.stops.splice(i, 1); if (s.tm === 'from') { s.t = null; s.tm = undefined; delete s.auto; } d.stops.splice(Math.max(0, Math.min(d.stops.length, to)), 0, s); };
/* Walking into a later stop: what about the ones in between? */
function weAreAt(id) {
  const d = dayOf(now().date), p = progFor(d.date), i = d.stops.findIndex(s => s.id === id), miss = d.stops.slice(0, i).filter(s => !p.done.includes(s.id) && !(p.at && p.at.id === s.id) && !s.fix && !s.flex);
  if (!miss.length) return goArrive(id); const names = X.and(miss.map(s => s.n), 'and');
  sheet('<p style="margin-top:4px">You have not been to ' + esc(names) + ' yet.</p><div class="rowb" style="margin-top:16px">' + btn('after', miss.length === 1 ? 'Do it after this' : 'Do them after this', 'data-id="' + esc(id) + '"') + btn('skipto', miss.length === 1 ? 'Skip it' : 'Skip them', 'data-id="' + esc(id) + '"', 'soft') + btn('been', miss.length === 1 ? 'We did go there' : 'We did go to them', 'data-id="' + esc(id) + '"', 'soft') + '</div>', 'You are at ' + stopById(id).n, 'at' + id, () => weAreAt(id));
}
function goArrive(id) { closeSheet(); nav = null; if (tab !== 'plan') tab = 'today'; arrive(id); if (sim) simPlace(); }

/* ---------- what each button does ---------- */
const startNav = c => { if (!c) return; cameFrom(); closeSheet(); startGPS(true); askCompass(); if (c.next) { depart(); if (c.back) { progFor(dayOf(now().date).date).toStay = true; save(); } if (sim) sim.ll = c.prev.out || c.prev.ll; } planDay = c.day.id; setNav(c); tab = 'go'; render(); };
const A = {
  tab: b => { const t = b.dataset.t, tab0 = tab; if (t === 'trip' && tab !== 'trip' && tab !== 'check') tripBack = tab; if (t === 'go' && tab !== 'go') goFrom = tab; if (tab === t && t !== 'go') { const v = $('#v-' + t); v.scrollTo({ top: 0, behavior: 'smooth' }); } tab = t; pinning = t === 'go' ? pinning : false; const fresh = t === 'check' || t === 'trip' && tab0 !== 'check' && tab0 !== 'trip'; if (tab === 'go') startGPS(true); render(); if (fresh) $('#v-' + t).scrollTop = 0; if (t === 'check') runChecks(); },
  howto: () => { tourThen = null; howto(0); }, tourgo: b => howto(+b.dataset.v), gotit: b => { saw(b.dataset.v); render(); }, quick: b => { const q = $('#q'); if (q) q.value = b.dataset.v; addText(b.dataset.v); }, ticket: b => { closeSheet(); if (tab !== 'trip') tripBack = tab; openTk = b.dataset.v; tab = 'trip'; render(); }, snowset: b => { S.set.snow = b.dataset.v; save(); applySnow(); render(); }, flurry: b => { const s = b.querySelector('.snow'); if (!s || s.classList.contains('hard')) return; s.classList.add('hard'); setTimeout(() => s.classList.remove('hard'), 6000); }, look: b => { S.set.look = b.dataset.v; applyLook(); save(); render(); },
  close: () => { closeSheet(); render(); }, sback: () => stepBack(), wdone: () => { if (trail.length) stepBack(); else A.close(); }, unview,
  day: b => { planDay = b.dataset.d; $('#v-plan').scrollTop = 0; render(); }, jday: b => { jDay = b.dataset.d; $('#v-journal').scrollTop = 0; render(); }, openday: b => { closeSheet(); planDay = b.dataset.d; tab = 'plan'; render(); $('#v-plan').scrollTop = 0; },
  stop: b => stopSheet(b.dataset.id), stopwhen: b => whenSheet(b.dataset.id), editstop: b => editSheet(b.dataset.id), dayopts: b => daySheet(b.dataset.d), daymap: b => { closeSheet(); planDay = b.dataset.d; nav = null; tab = 'go'; startGPS(true); render(); }, showdone: () => { showDone = !showDone; render(); },
  stay: b => { const d = dayWith(b.dataset.id), x = E.run(d, TRIP, live(d) || {}).rows[0]; if (!x || !x.here) return; const end = Math.round(Math.max(x.end, now().min) / 5) * 5 + 15; mutate('Staying until ' + E.clock(end), () => withStop(x.id, s => { if (s.lv != null) s.lv = end; else s.dur = Math.max(5, Math.min(600, end - Math.round(x.arr))); }), { series: 'stay' + x.id }); }, leg: b => legSheet(b.dataset.d, b.dataset.id), times: b => timesSheet(b.dataset.d),
  fix: b => applyFix(+b.dataset.i), sug: b => doSug(b.dataset.id), nosug: b => { S.off[b.dataset.id] = 1; save(); render(); },
  train: b => { const s = TRIP.suggest.find(x => x.id === b.dataset.id), op = s.opts[+b.dataset.i], d = dayWith(s.stop); mutate(op.n.replace(/ to .*/, '') + ' at ' + E.clock(op.t), () => { setDay(withTrain(d, s, op)); S.off[s.id] = 1; }); },
  newer: b => { const id = b.dataset.d, o = TRIP.days.find(d => d.id === id); mutate('Updated ' + o.name, () => { setDay(clone(o)); S.base[id] = hash(o); delete S.newer[id]; }); }, nonewer: b => { const id = b.dataset.d; S.base[id] = S.newer[id]; delete S.newer[id]; save(); render(); },
  homenow: () => { const d = dayOf(now().date), o = live(d), h = here(), t = now().min, prev = nav && nav.id === '_back' ? nav.from : h && !sim ? { id: '_here', n: 'where you are', ll: h.ll } : o.at ? stopById(o.at.id) : o.from, leg = E.leg(prev, { ...d.stay, k: 'bed' }, TRIP, t); startNav({ day: d, o, prev, to: d.stay, leg, dep: t, arr: t + leg.m, back: true, next: true }); },
  home: () => { goneHome(dayOf(now().date)); nav = null; render(); },
  past: pastSheet, pastback: b => { const x = pastBox()[b.dataset.id]; if (!x) return; mutate(x.s.n + ' is back on your list', () => pastBack([x.s.id]), { quiet: true }); pastSheet(); },
  pastall: () => { const l = pastLists().off; closeSheet(); tab = 'ideas'; ideaView = 'list'; mutate(plural(l.length, 'place') + ' back on your list', () => pastBack(l.map(x => x.s.id)), { quiet: true }); },
  pastcopy: () => { const t = pastLists().by.map(([n, x]) => n + ' (' + x.length + ')\n' + x.map(y => '- ' + y.s.n + (y.on || y.li ? '' : ' (taken off)')).join('\n')).join('\n\n'), done = () => toast('Copied. Paste it anywhere.'); if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => sheet('<textarea style="height:260px" readonly>' + esc(t) + '</textarea>', 'Copy the list')); else sheet('<textarea style="height:260px" readonly>' + esc(t) + '</textarea>', 'Copy the list'); },
  undo: doUndo, out: b => { const d = dayOf(now().date), t = +b.dataset.v; progFor(d.date).out = true; mutate(t - now().min < 5 ? 'Off you go' : 'Heading out at ' + E.clock(t), () => { d.go = t; }); }, remorning: () => { progFor(now().date).out = false; save(); render(); },
  add: b => addSheet(b.dataset.d, null), addat: b => addSheet(b.dataset.d, b.dataset.i), pick: b => { const c = cand[+b.dataset.i]; insertStop(c.s, c.v); },
  hit: b => { const f = found[+b.dataset.i], x = add.kind && add.hits && add.hits[+b.dataset.i]; if (add.swap) { const id = add.swap; add.swap = null; mutate('Now at ' + (f.a || f.n), () => withStop(id, s => { s.ll = f.ll; s.a = f.a; s.via = null; delete s.out; delete s.pts; if (f.hours) { s.hours = f.hours; s.hn = f.hn; } })); return stepBack(); } if (add.idea) { const s = S.ideas.find(x => x.id === add.idea); if (s) { Object.assign(s, { a: [f.n.toLowerCase() === s.n.toLowerCase() ? '' : f.n, f.a].filter(Boolean).join(', '), ...facts(f), st: 'ok', guess: false }, s.say || {}); save(); render(); } return ideaSheet(add.idea); } draftSheet(x && x.slot !== undefined ? { ...f, slot: x.slot } : f); },
  dk: b => { draft.k = b.dataset.v; drawDraft(); }, dd: b => { draft.dur = +b.dataset.v; draft.min = Math.min(10, draft.dur); drawDraft(); },
  dadd: () => { const x = bareDraft(); if (add.to !== 'list') return insertStop(x, verdict(dayById(add.d), x, add.to === 'any' ? null : slotOf(draft))); S.cut = S.cut.filter(c => c.id !== x.id); if (!S.ideas.some(s => s.id === x.id)) S.ideas.push({ ...x, st: 'ok' }); save(); closeSheet(); render(); toast(x.n + ' is on your list'); },
  another: () => { draft.pickDay = 1; drawDraft(); }, addmore: () => { add.more = 1; drawAdd(); },
  to: b => { const v = b.dataset.v; if (sheetKey === 'draft') { setTo(v); return drawDraft(); } if (!$('#sheet').hidden) { const q = $('#q').value.trim(), had = add.hits; setTo(v); add.hits = null; drawAdd(); if (had && q && v !== 'now' && v !== 'list') addText(q); return; } ideaTo = v; if (v === 'now') { ideaTo = 'list'; return A.found(); } renderIdeas(); },
  anyof: () => { const c = add.kind, say = add.say || {}; closeSheet(); tab = 'ideas'; fitSoon = true; addIdeas(c.n + (c.spot ? ' near ' + c.spot.n : ''), say); },
  addpin: () => { const back = pinFrom(); closeSheet(); nav = null; pinning = { d: add.d, i: add.i, to: add.to, back }; tab = 'go'; render(); map.setView(TRIP.wx[dayById(add.d).city], 13); },
  addtime: () => { const d = dayById(add.d), i = add.i == null ? d.stops.length : add.i, prev = i ? d.stops[i - 1] : d.start; draftSheet({ n: 'Free time', k: 'wander', ll: prev.out || prev.ll, ask: 1 }); }, nopin: unpin,
  together: () => together(), iam: b => pairUp(b.dataset.v), joinboth: () => joinIn(true), jointheirs: () => joinIn(false), unshare: () => unshare(), sendlink: () => sendLink(),
  picks: b => { if (!$('#sheet').hidden) closeSheet(); if (S.one === 3) S.one = 4; ideaView = 'picks'; tab = 'ideas'; save(); render(); $('#v-ideas').scrollTop = 0; }, iview: b => { ideaView = b.dataset.v; renderIdeas(); $('#v-ideas').scrollTop = 0; }, pcity: b => { pickCity = b.dataset.v; renderIdeas(); },
  oldlist: () => { const u = placed(), l = (S.alt || suggested()).days.flatMap(free).filter(s => !u.has(s.id) && !S.ideas.some(i => i.id === s.id)); ideaView = 'list'; tab = 'ideas'; mutate(plural(l.length, 'place') + ' went on your list', () => { S.one = 4; toList(l.map(untimed)); }, { quiet: true }); $('#v-ideas').scrollTop = 0; },
  kindall: () => { add.all = true; drawFound(); }, kindnear: () => moreNear(), others: b => otherSheet(b.dataset.id),
  trade: b => { const x = others[+b.dataset.i], id = b.dataset.id; if (!x || !x.v.b) return; mutate(x.s.n + ' instead', () => { withStop(id, (o, d) => { d.stops[d.stops.indexOf(o)] = { ...clone(x.s), t: o.tm === 'at' ? o.t : null, ...(o.tm === 'at' ? { tm: 'at' } : {}), keep: o.keep, via: null, ...(o.cat ? { cat: o.cat } : {}) }; const i = S.ideas.findIndex(q => q.id === id); if (i >= 0) S.ideas[i] = { ...clone(x.s), st: 'ok', keep: o.keep, ...(o.cat ? { cat: o.cat } : {}) }; }); }); stepBack(() => stopSheet(x.s.id)); },
  choose: b => { const i = S.ideas.findIndex(x => x.id === b.dataset.id), o = guide().find(x => x.id === b.dataset.v); if (i < 0 || !o) return; const s = S.ideas[i], { c, aka, ...x } = o; S.ideas[i] = { ...withHours(untimed(x)), st: 'ok', keep: s.keep, ...(s.on ? { on: s.on } : {}), ...(s.tm === 'at' ? { t: s.t, tm: 'at' } : {}) }; save(); closeSheet(); render(); toast(o.n + ' is on your list'); },
  planall: () => planRun(true), planeasy: () => planRun('easy'), planfill: () => planRun(false), seeplan: () => { closeSheet(); const d = S.days.find(x => !begun(x) && free(x).length); if (d) planDay = d.id; tab = 'plan'; render(); $('#v-plan').scrollTop = 0; }, unplan: () => { closeSheet(); doUndo(); },
  untake: b => { const id = b.dataset.id, s = S.ideas.find(x => x.id === id); if (!s) return;
    if (!$('#sheet').hidden) closeSheet(); mutate(s.n + ' is off your list', () => { S.ideas = S.ideas.filter(x => x.id !== id); }, { quiet: true }); },
  take: b => { const id = b.dataset.id, i = S.ideas.find(x => x.id === id), s = ideaBy(id); if (!s) return; if (i) delete i.no; else { S.ideas.push({ ...untimed(s), st: 'ok' }); S.cut = S.cut.filter(c => c.id !== id); }
    save(); if (!$('#sheet').hidden) closeSheet(); render(); toast(s.n + (i ? ' is back in' : ' is on your list')); },
  leave: b => { const id = b.dataset.id, d = dayWith(id), s = stopById(id) || ideaBy(id); if (!s) return; if (d && begun(d) && progFor(d.date).done.includes(id)) return toast(s.n + ' is already behind you'); mutate(s.n + (d ? ' is off ' + d.name + '. It stays on this list' : ' is left out'), () => { let i = S.ideas.find(x => x.id === id); if (!i) { const { auto, extra, ...x } = untimed(s); i = { ...x, st: 'ok' }; S.ideas.push(i); } i.no = 1; for (const q of S.days) q.stops = q.stops.filter(x => x.id !== id); }, { quiet: true }); },
  idur: b => wish(b.dataset.id, s => { s.dur = +b.dataset.v; s.len = 1; s.min = Math.max(5, Math.round(s.dur / 10) * 5); }), ikeep: b => wish(b.dataset.id, s => { s.keep = +b.dataset.v; }), ikind: b => wish(b.dataset.id, s => { s.k = b.dataset.v; s.say = { ...(s.say || {}), k: s.k }; }),
  ion: b => wish(b.dataset.id, s => { if (b.dataset.v) s.on = b.dataset.v; else delete s.on; }), itm: b => wish(b.dataset.id, s => { if (b.dataset.v) { s.tm = 'at'; if (s.t == null) s.t = 1140; } else { delete s.tm; s.t = null; } }),
  idea: b => ideaSheet(b.dataset.id), lookagain: () => { lookOff = false; lookN = 0; renderIdeas(); lookUp(); }, put: b => { const s = ideaBy(b.dataset.id), d = dayById(b.dataset.d); add = { d: d.id, i: null }; tab = 'plan'; insertStop(s, verdict(d, s)); }, idel: b => { const id = b.dataset.id; closeSheet(); mutate('Idea deleted', () => { S.ideas = S.ideas.filter(s => s.id !== id); }); }, ideapin: b => { const id = b.dataset.id, back = pinFrom(); closeSheet(); nav = null; pinning = { idea: id, back }; tab = 'go'; render(); map.setView(TRIP.wx[TRIP.days[0].city], 12); },
  replace: b => replaceSheet(b.dataset.id),
  swappin: b => { const id = b.dataset.id, s = stopById(id), back = pinFrom(); closeSheet(); nav = null; pinning = { swap: id, back }; tab = 'go'; render(); map.setView(s.ll, 15); },
  way: b => setWay(b.dataset.d, b.dataset.id, b.dataset.v), avoid: b => avoid(b.dataset.d, b.dataset.id, b.dataset.v.split(',')), ownset: b => { const m = Math.round(+$('#ownm').value); if (m > 0 && m <= 600) setWay(b.dataset.d, b.dataset.id, 'own', m); else toast('Put in the minutes first.'); },
  go: b => { const d = dayOf(now().date); startNav(legCtx(d.id, b.dataset.id)); }, goleg: b => startNav(legCtx(b.dataset.d, b.dataset.id)), godir: b => { const d = dayOf(now().date); if (!nav || nav.id !== b.dataset.id) { const c = legCtx(d.id, b.dataset.id); c.next = true; setNav(c); } cameFrom(); startGPS(true); tab = 'go'; render(); }, navstay: () => { const d = dayOf(now().date); if (live(d).home) return A.homenow(); startNav(legCtx(d.id, '_back')); },
  arrive: b => weAreAt(b.dataset.id), been: b => goArrive(b.dataset.id),
  skipto: b => { const id = b.dataset.id, d = dayOf(now().date), p = progFor(d.date), i = d.stops.findIndex(s => s.id === id), miss = d.stops.slice(0, i).filter(s => !p.done.includes(s.id) && !(p.at && p.at.id === s.id) && !s.fix && !s.flex); mutate(null, () => { keepCut(miss); d.stops = d.stops.filter(s => !miss.includes(s)); }); goArrive(id); toast('Skipped ' + X.and(miss.map(s => s.n), 'and')); },
  after: b => { const id = b.dataset.id, d = dayOf(now().date), p = progFor(d.date), first = d.stops.findIndex(s => !p.done.includes(s.id) && !(p.at && p.at.id === s.id)); mutate(null, () => moveTo(d, id, first)); goArrive(id); },
  tour: b => { const s = stopById(b.dataset.id); cameFrom(); closeSheet(); startGPS(true); if (sim) sim.ll = s.ll; setTour(s); tab = 'go'; render(); },
  nextseg: () => nextSeg(), onit: () => { nav.on = now().min; goPanel(); }, seg: b => { stopWalk(); nav.i = +b.dataset.i; nav.on = null; seg(); }, walk: walkIt, stopnav: () => { stopWalk(); nav = null; render(); },
  goback: () => { if (pinning) return unpin(); stopWalk(); if (nav && (!nav.live || goFrom === 'go')) nav = null; tab = goFrom; goFrom = 'go'; render(); }, // directions you are following keep running
  center: () => { follow = true; startGPS(2); askCompass(); const h = here(); if (h) map.setView(h.ll, 17); else toast(sim ? '' : PREVIEW ? 'Location works in the real app, not in this copy.' : 'Finding you…'); mapBtns(); }, fit: () => { follow = false; fit(); mapBtns(); }, gps: () => { startGPS(2); askCompass(); }, voice: () => { S.set.voice = !S.set.voice; save(); mapBtns(); say('Voice is on'); },
  found: () => addSheet(dayOf(now().date).id, null, 'now'),
  linger: b => { const m = +b.dataset.v, name = (($('#q') || {}).value || '').split('\n')[0], d = dayOf(now().date), o = live(d), n = now().min; closeSheet(); const cur = o.at && d.stops.find(x => x.id === o.at.id); mutate(E.span(m) + (name ? ' for ' + name : ' added'), () => {
    if (cur && !name.trim()) { cur.lv = undefined; cur.dur = Math.max(cur.dur, Math.round(n - o.at.t)) + m; return; }
    const p = progFor(d.date), k = cur ? d.stops.indexOf(cur) + 1 : d.stops.findIndex(s => !o.done.has(s.id)), ll = here() ? here().ll.map(x => +x.toFixed(5)) : cur ? cur.out || cur.ll : o.from.ll, id = newId('w'); d.stops.splice(k < 0 ? d.stops.length : k, 0, { id, n: name.trim() || 'Whatever you found', k: name ? 'see' : 'wander', t: null, dur: m, min: 5, keep: 1, ll }); if (cur) { p.done.push(cur.id); p.log[cur.id] = [o.at.t, n]; p.last = cur.id; } p.at = { id, t: n }; p.log[id] = [n]; p.dep = null; p.out = true; }); },
  where: () => { const d = dayOf(now().date); sheet('<p class="mute">Pick the stop you are at. Anything before it gets marked done.</p>' + d.stops.map(s => '<button class="pick" type="button" data-a="been" data-id="' + esc(s.id) + '"><b>' + esc(s.n) + '</b>' + ic('chevron-right') + '</button>').join(''), 'Where are you?'); },
  dur: b => { const id = b.dataset.id, v = +b.dataset.v; mutate('Updated', () => withStop(id, s => { s.dur = Math.max(5, Math.min(600, s.dur + v)); s.min = Math.min(s.min, s.dur); delete s.d0; s.len = 1; }), { series: 'dur' + id }); sameStop(id); },
  lenmode: b => { const id = b.dataset.id, d = dayWith(id); if ((stopById(id).lv != null) === (b.dataset.v === 'lv')) return; const x = E.run(d, TRIP, live(d) || {}).rows.find(z => z.id === id); mutate('Updated', () => withStop(id, s => { if (b.dataset.v === 'lv') s.lv = Math.round((x ? x.end : s.dur + 600) / 5) * 5; else { if (x) s.dur = Math.max(5, Math.round((x.end - x.start) / 5) * 5); delete s.lv; } })); sameStop(id); },
  tmode: b => { const id = b.dataset.id, d = dayWith(id), x = E.run(d, TRIP, live(d) || {}).rows.find(z => z.id === id), v = b.dataset.v; mutate(v ? 'Set to ' + E.clock(stopById(id).t ?? Math.round((x ? x.start : 720) / 5) * 5) : 'Starts when you get there', () => withStop(id, s => { delete s.auto; if (!v) { s.t = null; delete s.tm; } else { if (s.t == null) s.t = Math.round((x ? x.start : 720) / 5) * 5; s.tm = v; } })); sameStop(id); },
  keep: b => { mutate(E.keepWord[+b.dataset.v], () => withStop(b.dataset.id, s => { s.keep = +b.dataset.v; })); sameStop(b.dataset.id); }, kind: b => { mutate('Updated', () => withStop(b.dataset.id, s => { s.k = b.dataset.v; })); sameStop(b.dataset.id); }, cash: b => { mutate('Updated', () => withStop(b.dataset.id, s => { s.cash = !s.cash; })); sameStop(b.dataset.id); },
  mv: b => { const id = b.dataset.id; mutate('Moved ' + (b.dataset.v < 0 ? 'earlier' : 'later'), () => withStop(id, (s, d) => moveTo(d, id, d.stops.indexOf(s) + +b.dataset.v))); stopSheet(id); },
  today: b => { const id = b.dataset.id, t = dayById(b.dataset.d), s = stopById(id), ok = E.bestInsert(t, TRIP, { ...s, t: s.tm === 'at' ? s.t : null, via: null }, live(t) || {}); if (!ok) return toast('It does not fit anywhere on ' + t.name + '.'); closeSheet(); mutate('Moved to ' + t.name + ', ' + E.clock(ok.start), () => { withStop(id, (x, d) => d.stops.splice(d.stops.indexOf(x), 1)); setDay(ok.day); planDay = t.id; }); },
  later: b => { closeSheet(); const id = b.dataset.id, s = stopById(id); mutate(s.n + ' is on your list', () => withStop(id, (x, d) => { toList([x]); d.stops.splice(d.stops.indexOf(x), 1); })); }, skip: b => { closeSheet(); const id = b.dataset.id, s = stopById(id); if (s.bag && s.ic) return mutate('Dropping and picking up the bags is off the plan', () => { const d = dayWith(id); d.stops = d.stops.filter(x => !(x.bag && x.ic)); }); mutate(s.n + ' is off the plan', () => withStop(id, (x, d) => { keepCut([x]); d.stops.splice(d.stops.indexOf(x), 1); })); },
  setgo: b => { mutate('Heading out at ' + E.clock(+b.dataset.v), () => { const d = dayById(b.dataset.id); d.go = +b.dataset.v; delete d.wide; }); timesSheet(b.dataset.id); }, setby: b => { const v = +b.dataset.v; mutate(v < 0 ? 'No time limit' : 'Back by ' + E.clock(v), () => { const d = dayById(b.dataset.id); d.by = v < 0 ? null : v; delete d.wide; }); timesSheet(b.dataset.id); },
  swap: b => { offDay(); const x = dayById(b.dataset.d), y = dayById(b.dataset.e); mutate('Swapped ' + x.name + ' and ' + y.name, () => { for (const k of ['stops', 'title', 'go', 'by', 'wide', 'named']) [x[k], y[k]] = [y[k], x[k]]; }); },
  copy: b => (offDay(), copyText(dayById(b.dataset.d))),
  reset: b => { offDay(); if (own()) { const d = dayById(b.dataset.d), l = free(d); return l.length ? mutate(d.name + ' is clear. ' + (l.length === 1 ? 'The stop is' : 'The stops are') + ' back on your list', () => { d.stops = d.stops.filter(P.stays); if (d.wide) { const u = narrow(d); d.go = u.go; d.by = u.by; delete d.wide; } toList(l); }, { quiet: true }) : toast('There is nothing to clear on ' + d.name + '.'); } const id = b.dataset.d, o = clone(TRIP.days.find(d => d.id === id)); mutate(o.name + ' is back to the original', () => { const ids = new Set(o.stops.map(s => s.id)); for (const d of S.days) if (d.id !== id) d.stops = d.stops.filter(s => !ids.has(s.id)); S.cut = S.cut.filter(c => !ids.has(c.id)); setDay(o); S.base[id] = hash(o); delete S.newer[id]; TRIP.suggest.forEach(s => { if (s.day === id) delete S.off[s.id]; }); }); },
  askwipe: () => { const n = new Set([...S.ideas, ...S.cut, ...S.days.filter(d => !begun(d)).flatMap(free)].map(s => s.id)).size, on = S.days.some(begun); if (!n) return toast('It is already empty. Only your bookings are here.');
    sheet('<p style="margin-top:4px">This takes ' + (n === 1 ? 'the one place' : 'all ' + n + ' places') + ' off your list and your days' + (linked() ? ', on both phones' : '') + '.</p><p style="margin-top:10px">Your flights, hotels and train stay, and so do your confirmation codes, photos and notes. If you want a place back later, it is under Every place so far.' + (on ? ' Days that have already started stay as they are.' : '') + '</p><div class="rowb" style="margin-top:16px">' + btn('wipe', 'Clear it all') + btn('close', 'Keep it', '', 'soft') + '</div>', 'Start over?'); },
  wipe: () => { closeSheet(); fitSoon = false; stopWalk(); nav = null; tab = 'ideas'; ideaView = 'list'; mutate('All clear. Your bookings are still here', () => { Object.assign(S, bare(), { cut: [], ideas: [] }); S.one = 4; }, { quiet: true }); $('#v-ideas').scrollTop = 0; },
  resetall: () => own() ? mutate('Only your bookings are left. The rest is back on your list', () => { const l = S.days.filter(d => !begun(d)).flatMap(free), b = bare(); Object.assign(S, b, { cut: S.cut }); toList(l); }, { quiet: true }) : mutate('The original plan is back', () => { S.days = clone(TRIP.days); S.cut = []; S.off = {}; S.newer = {}; S.base = fresh().base; }),
  todo: b => { S.todo[b.dataset.id] = !S.todo[b.dataset.id]; save(); render(); }, pace: b => { S.set.pace = +b.dataset.v; save(); E.setPace(S.set.pace); render(); }, backup, restore: () => sheet('<textarea id="rs" style="height:180px" placeholder="Paste the backup here"></textarea><div style="margin-top:12px">' + btn('dorestore', 'Bring it in') + '</div><p class="mute" style="margin-top:10px">This replaces the plan on this phone.</p>', 'Bring in a backup'), dorestore: () => restore($('#rs').value),
  rehearse: () => { tourThen = null; if (!$('#sheet').hidden) closeSheet(); startSim(); }, endsim: endSim, lock: () => { store.del('lz.k'); location.reload(); },
  write: b => writeSheet(b.dataset.id), pics: b => { picks = { id: b.dataset.id, day: dayWith(b.dataset.id).id }; $('#pics').click(); }, bulk: () => { picks = { day: jDay }; $('#pics').click(); }, view: b => view(b.dataset.id),
  pdel: async b => { const id = b.dataset.id; await J.del(id); photos = photos.filter(p => p.id !== id); unview(); render(); if (/^write/.test(sheetKey)) writeSheet(sheetKey.slice(5)); toast('Photo deleted'); },
  pmove: b => { const p = photos.find(x => x.id === b.dataset.id), d = dayById(p.day); unview(); sheet(S.days.map(q => '<div class="sec"' + (q === S.days[0] ? ' style="border:0;margin:0;padding:0"' : '') + '><h3>' + q.name + '</h3>' + q.stops.map(s => '<button class="pick" type="button" data-a="pto" data-id="' + p.id + '" data-s="' + esc(s.id) + '"><b>' + esc(s.n) + '</b>' + (s.id === p.stop ? ic('check') : '<span></span>') + '</button>').join('') + '</div>').join(''), 'Which stop is it from?', 'pmove', () => A.pmove(b)); },
  pto: async b => { const p = photos.find(x => x.id === b.dataset.id), d = dayWith(b.dataset.s); p.stop = b.dataset.s; p.day = d.id; await J.move(p.id, p.stop, p.day); render(); if (trail.length) stepBack(); else closeSheet(); toast('Moved to ' + stopById(p.stop).n); },
  share: b => shareDay(b.dataset.d), doshare: async () => { try { if (navigator.canShare && navigator.canShare({ files: [sharing] })) await navigator.share({ files: [sharing] }); else { const a = document.createElement('a'); a.href = shown.u; a.download = sharing.name; a.click(); } } catch (e) {} },
  recheck: () => runChecks(),
  whereami: () => { const say = t => { locSay = t; if (tab === 'check') renderCheck(); }; if (!navigator.geolocation) return say('This browser has no location.'); say('Asking your phone…'); navigator.geolocation.getCurrentPosition(p => say('Found you, to within about ' + Math.max(10, Math.round(p.coords.accuracy * 3.28 / 10) * 10) + ' feet. Directions will work.'), e => say(e.code === 1 ? 'Location is blocked. In Settings, open Privacy, Location Services, Safari Websites, and allow it.' : 'No location from here. Try near a window.'), { enableHighAccuracy: true, timeout: 20000 }); },
  asklock: () => sheet('<p style="margin-top:4px">You will need the passcode to get back in. Your plan and photos stay on this phone.</p><div class="rowb" style="margin-top:16px">' + btn('lock', 'Lock it') + btn('close', 'Never mind', '', 'soft') + '</div>', 'Lock the app?'),
  reload: () => location.reload()
};
const TIMES = /^(it|aim|lv|fixt|fixe|go|by|ho|hc)$/;
function applyTime(c, id, v) {
  if (c === 'it') return wish(id, s => { if (v) { s.t = fromInput(v); s.tm = 'at'; } else { s.t = null; delete s.tm; } });
  if (!v) { if (c === 'ho' || c === 'hc') { mutate('Hours cleared', () => withStop(id, (s, d) => { if (s.hours) { delete s.hours; } })); sameStop(id); } return; } const t = fromInput(v);
  if (c === 'go') { mutate('Heading out at ' + E.clock(t), () => { const d = dayById(id); d.go = t; delete d.wide; }); return timesSheet(id); } if (c === 'by') { mutate('Back by ' + E.clock(t), () => { const d = dayById(id); d.by = t; delete d.wide; }); return timesSheet(id); }
  mutate(c === 'lv' ? 'Leaving at ' + E.clock(t) : c === 'fixe' ? 'Gets in at ' + E.clock(t) : c === 'ho' || c === 'hc' ? 'Hours changed' : 'Set to ' + E.clock(t), () => withStop(id, (s, d) => {
    if (c === 'aim' || c === 'fixt') { s.t = t; delete s.auto; } else if (c === 'lv') s.lv = t; else if (c === 'fixe') { s.dur = Math.max(5, (t < s.t ? t + 1440 : t) - s.t); s.min = s.dur; }
    else { const h = s.hours && s.hours[d.dow] || [540, 1320]; s.hours = { ...(s.hours || {}), [d.dow]: c === 'ho' ? [t, Math.max(h[1], t + 30)] : [Math.min(h[0], t - 30), t] }; s.unsure = false; }
  })); sameStop(id);
}
let pend = null;
function commit() { const p = pend; pend = null; if (p) applyTime(p.c, p.id, p.v); }
document.addEventListener('click', e => { if (pend) commit(); if (e.target.id === 'shade') return A.close(); const b = e.target.closest('[data-a]'); if (b && !b.disabled && A[b.dataset.a]) A[b.dataset.a](b); });
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!$('#viewer').hidden) unview(); else if (!$('#sheet').hidden) A.close(); });
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'find') { const q = $('#q').value.trim(); if (q) { $('#q').blur(); if (sheetKey === 'add') addText(q); else findPlace(q); } } if (e.target.id === 'ideaform') { const t = $('#ideabox'), v = t.value; if (!v.trim()) return t.focus(); t.value = ''; grow(t); if (ideaTo !== 'list') { t.blur(); return addSheet(dayById(ideaTo) ? ideaTo : (S.days.find(d => d.date >= now().date) || S.days[0]).id, null, ideaTo, v); } if (e.submitter) t.blur(); addIdeas(v); t.placeholder = 'Added. What else?'; } });
/* Return adds or looks up what is typed. A pasted list keeps its lines. */
document.addEventListener('keydown', e => { const t = e.target; if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !t.matches || !t.matches('.addf textarea') || t.value.includes('\n')) return; e.preventDefault(); if (add.to === 'now' && t.id === 'q') return t.blur(); t.form.requestSubmit(); });
document.addEventListener('input', e => { grow(e.target); if (e.target.id === 'q' && sheetKey === 'add' && add.hits && !e.target.value.trim()) { add.hits = null; add.q = ''; $('#found').innerHTML = ''; $('#addrest').hidden = false; } });
$('#pics').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; addPhotos(f); });
document.addEventListener('input', e => {
  const c = e.target.dataset && e.target.dataset.c, id = e.target.dataset && e.target.dataset.id; if (!c) return;
  if (c === 'code') { S.codes[id] = e.target.value.trim(); save(); }
  if (c === 'line') { const v = e.target.value.trim(); if (v) S.j[id] = v; else delete S.j[id]; save(); }
  if (c === 'dn') draft.n = e.target.value.trim();
  if (c === 'simt') { const v = +e.target.value; if (v < sim.min - 1) { sim.min = v; sim.prog = {}; live(dayOf(sim.date)); simPlace(); nav = null; } else sim.min = v; lastNudge = 'x'; if (tab === 'today') renderToday(); else if (tab === 'plan') renderPlan(); simBar(true); }
});
document.addEventListener('change', e => {
  const c = e.target.dataset && e.target.dataset.c, id = e.target.dataset && e.target.dataset.id, v = e.target.value; if (!c) return;
  if (c === 'simday') { sim.date = v; planDay = dayOf(v).id; nav = null; const d = dayOf(v); simDay(hardStart(d) ? null : Math.max(540, d.go - 50)); return render(); }
  if (c === 'name' && v.trim()) { mutate('Renamed', () => withStop(id, s => { s.n = v.trim(); })); const h = $('#sheet .sh h2'); if (h) h.textContent = v.trim(); return; } if (c === 'note') { mutate('Note saved', () => withStop(id, s => { s.note = v.trim(); })); return; } if (c === 'dtitle' && v.trim()) { mutate('Renamed', () => { const d = dayById(id); d.title = v.trim(); if (own()) d.named = 1; }); return; }
  if (!TIMES.test(c)) return; pend = { c, id, v }; if (document.activeElement !== e.target) commit();
});
document.addEventListener('focusout', e => { if (pend && e.target.dataset && TIMES.test(e.target.dataset.c || '')) setTimeout(commit, 300); }); // a moment's grace, so a tap on another button is not lost
document.addEventListener('keydown', e => { if (e.key === 'Enter' && pend) commit(); });
/* A pop-up closes with a swipe down on its heading, within reach of a thumb. */
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('#sheet .sh'); if (!h || e.target.closest('button') || e.button) return; const el = $('#sheet'), y0 = e.clientY; let dy = 0, t0 = Date.now(); try { h.setPointerCapture(e.pointerId); } catch (x) {}
  const mv = ev => { dy = Math.max(0, ev.clientY - y0); el.style.transform = dy ? 'translateY(' + dy + 'px)' : ''; };
  const end = ev => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', end); h.removeEventListener('pointercancel', end); el.style.transform = ''; if (ev.type === 'pointerup' && (dy > 90 || dy > 30 && Date.now() - t0 < 220)) closeSheet(); };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
});
function backOut() { // one step back; false when there is nowhere left to go
  if (!$('#viewer').hidden) { unview(); return true; } if (!$('#sheet').hidden) { trail.length ? stepBack() : closeSheet(); return true; }
  const b = $('.view:not([hidden]) .bk, #mapback:not(:empty) button'); if (b && b.offsetParent) { b.click(); return true; } if (tab !== 'today') { tab = 'today'; render(); return true; } return false;
}
if (/Android/.test(navigator.userAgent)) { let guard = false; document.addEventListener('click', () => { if (!guard && !$('#app').hidden) { guard = true; history.pushState({ app: 1 }, ''); } }); addEventListener('popstate', () => { if (!guard) return; guard = false; if (!backOut()) history.back(); else if (!guard) { guard = true; history.pushState({ app: 1 }, ''); } }); }
/* drag to reorder */
document.addEventListener('pointerdown', e => {
  const g = e.target.closest && e.target.closest('.grip'); if (!g) return; e.preventDefault();
  const li = g.closest('.st'), day = dayById(planDay), id = g.dataset.id, sc = $('#v-plan'), y0 = e.clientY, s0 = sc.scrollTop, rows = $$('.tl .st').filter(x => x !== li).map(x => { const r = x.getBoundingClientRect(); return { id: x.dataset.id, y: r.top + r.height / 2 + s0 }; });
  li.classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (x) {} let y = y0;
  const mv = ev => { y = ev.clientY; const b = sc.getBoundingClientRect(); if (y < b.top + 110) sc.scrollTop -= 9; if (y > b.bottom - 60) sc.scrollTop += 9; li.style.transform = 'translateY(' + (y - y0 + sc.scrollTop - s0) + 'px)'; };
  const end = ev => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end); li.classList.remove('drag'); li.style.transform = ''; if (Math.abs(y - y0 + sc.scrollTop - s0) < 24 || ev.type === 'pointercancel') return; const at = y + sc.scrollTop, below = rows.filter(r => r.y < at).pop(), list = day.stops.filter(s => s.id !== id), to = below ? list.findIndex(s => s.id === below.id) + 1 : 0; if (to !== day.stops.findIndex(s => s.id === id)) mutate('Moved ' + stopById(id).n, () => moveTo(day, id, to)); };
  g.addEventListener('pointermove', mv); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
});

/* ---------- weather, notices, background work ---------- */
async function weather() {
  const c = store.get('lz.wx'); if (c) wx = c.d; if (PREVIEW || c && Date.now() - c.t < 72e5) return;
  try { const out = {}; for (const k in TRIP.wx) { const f = await V.forecast(TRIP.wx[k][0], TRIP.wx[k][1], wx || {}); for (const d of TRIP.days) if (d.city === k && f[d.date]) out[d.date] = f[d.date]; } wx = { ...wx, ...out }; store.set('lz.wx', { t: Date.now(), d: wx }); if ($('#sheet').hidden) render(); } catch (e) {}
}
async function notices() { // planned subway work and delays, checked often on the day and rarely before it
  if (PREVIEW) return; const n = nyNow().date, last = TRIP.days[TRIP.days.length - 1].date, first = TRIP.days[0].date; if (n > last || V.alertsAge() < (dayOf(n) ? 6e5 : 216e5)) return; try { await V.loadAlerts(first, last); if ((tab === 'plan' || tab === 'today') && $('#sheet').hidden) render(); } catch (e) {}
}
async function stairs() { if (PREVIEW) return; try { X.entrances(await V.stairs()); E.forget(); if ($('#sheet').hidden) render(); } catch (e) {} }

/* ---------- unlock and start ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
async function openTrip(raw) { const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(window.SEALED.iv) }, k, b64(window.SEALED.d)); return JSON.parse(new TextDecoder().decode(p)); }
async function derive(pass) { const m = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(window.SEALED.s), iterations: window.SEALED.n }, m, 256)); }
async function start(t) {
  TRIP = t; E.setGeo(t.geo); E.words = inWords; P.dishes = dishMap(t); P.kinds = treatMap(t); P.bars = new Set(t.bars || []); P.setBest(t.best); X.load(t.transit); X.paths(t.paths); RT = store.get('lz.rt2') || {}; const s = store.get('lz.s'); S = s && s.days && s.v === 2 ? adopt({ ...fresh(), one: 0, ...s, set: { ...fresh().set, ...s.set } }) : fresh(); oldPhone(); E.setPace(S.set.pace); applyLook(); applySnow(); const first = !s; save();
  try { photos = J.ok() ? await J.all() : []; } catch (e) { photos = []; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  $('#lock').hidden = true; $('#app').hidden = false; freshHours(); keepPast(); render(); weather(); notices(); stairs().then(() => sleep(2500)).then(topUp); lookUp(); shareStart(); const ask = () => { if (first && canShare() && (TRIP.who || []).length) together(true); }; if (seen('tour') || dayOf(nyNow().date) && !first) ask(); else { tourThen = ask; howto(0); }
  setInterval(() => { if (document.hidden) return; const quiet = $('#sheet').hidden && !$('.drag') && $('#viewer').hidden && !pressing; if (quiet && tab === 'today') { renderToday(); paint(); } else if (quiet && tab === 'plan') renderPlan(); if (tab === 'go' && nav && curSeg() && curSeg().r) { loadTrains(curSeg()); goPanel(); } }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { sleptAt = Date.now(); if (linked()) { noteMine(); if (SH.dirty) tell(); } } else if (sleptAt && Date.now() - sleptAt > 8000) shareWake(); if (!document.hidden) { if ($('#sheet').hidden && tab !== 'trip' && $('#viewer').hidden) render(); weather(); notices(); topUp(); lookUp(); } }); addEventListener('online', () => { lookUp(); topUp(); notices(); shareWake(); });
  if (HOSTED && dayOf(nyNow().date) && navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(p => p.state === 'granted' && startGPS()).catch(() => {});
}
window.liaison = { get state() { return S; }, get sim() { return sim; }, get nav() { return nav; }, get trip() { return TRIP; }, setPos: (la, lo) => { pos = { ll: [la, lo], acc: 8, t: Date.now() }; onPos(); }, parseHours, fromLink, stopAt, kindOfPlace: q => (catOf(q) || {}).id || null, spotOf: q => ((catOf(q) || {}).spot || {}).n || null };
(async () => {
  if (window.TRIP) return start(window.TRIP);
  const k = store.get('lz.k'); let t = null; if (k) try { t = await openTrip(b64(k)); } catch (e) { store.del('lz.k'); } if (t) return start(t);
  applySnow(); $('#lockpic').innerHTML = '<span class="globe"><img alt="" width="624" height="204" src="' + tilePic('trip') + '">' + snow(1) + '</span>'; settle(); $('#lockhow').innerHTML = iOS && !standalone() ? '<p>Set it up in this order, so everything stays in one place:</p><ol style="margin-top:12px"><li><span>Tap the three dots beside the address bar, then Share, then Add to Home Screen. Leave Open as Web App on.</span></li><li><span>Close Safari and open Liaison from your Home Screen.</span></li><li><span>Type the passcode there. You only do it once.</span></li></ol>' : '<p>Type the passcode to open the plan on this phone. You only do this once.</p>';
  $('#lock').hidden = false;
  $('#lock').addEventListener('submit', async e => { e.preventDefault(); const m = $('#lockmsg'); m.textContent = 'Checking…'; let raw, t; try { raw = await derive($('#pass').value); t = await openTrip(raw); } catch (x) { m.textContent = window.crypto && crypto.subtle ? 'That is not it. Check the spelling and try again.' : 'This page has to be opened over https.'; return; } store.set('lz.k', btoa(String.fromCharCode(...raw))); start(t); });
})();
if (HOSTED && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  const had = !!navigator.serviceWorker.controller, t0 = Date.now(); navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (Date.now() - t0 < 6000 && $('#sheet').hidden) location.reload(); else toast('There is a new version of the app.', 'Load it', () => location.reload()); });
}
})();

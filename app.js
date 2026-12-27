(function () {
'use strict';
const E = window.Engine, N = window.Nav, $ = s => document.querySelector(s), clone = E.clone;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = n => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + (window.ICONS[n] || '') + '</svg>';
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
const PREVIEW = !!window.TRIP_PREVIEW;
let TRIP, S, tab = 'now', planDay = null, sim = null, undo = [], pos = null, watch = null, wx = null, lastNudge = '';

/* ---------- clock ---------- */
function nyNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, min: +p.hour * 60 + +p.minute + +p.second / 60 };
}
const now = () => sim ? { date: sim.date, min: sim.min } : nyNow();
const dayOf = date => S.days.find(d => d.date === date);
const dayById = id => S.days.find(d => d.id === id);
const shortDate = d => { const [y, m, n] = d.date.split('-').map(Number); return d.name.slice(0, 3) + ', ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] + ' ' + n; };
const longDate = d => { const [y, m, n] = d.date.split('-').map(Number); return d.name + ', ' + new Date(y, m - 1, n).toLocaleDateString('en-US', { month: 'long' }) + ' ' + n; };
const daysUntil = (a, b) => Math.round((Date.UTC(...b.split('-').map((v, i) => i === 1 ? v - 1 : +v)) - Date.UTC(...a.split('-').map((v, i) => i === 1 ? v - 1 : +v))) / 864e5);

/* ---------- state ---------- */
const fresh = () => ({ v: 1, base: TRIP.v, days: clone(TRIP.days), prog: {}, codes: {}, todo: {}, dismissed: {}, cut: [], set: { voice: false } });
function save() { if (!sim) store.set('lz.s', S); }
function mutate(label, fn) {
  undo.push(JSON.stringify({ days: S.days, cut: S.cut, dismissed: S.dismissed })); if (undo.length > 25) undo.shift();
  fn(); save(); render();
  toast(label, 'Undo', doUndo);
}
function doUndo() { const u = undo.pop(); if (!u) return; Object.assign(S, JSON.parse(u)); save(); render(); toast('Undone'); }
const progFor = date => { const box = sim ? sim.prog : S.prog; return box[date] || (box[date] = { done: [], at: null, last: null, dep: null, eta: null }); };

/* What the engine needs to know about today. */
function live(day) {
  const n = now(); if (!day || n.date !== day.date) return null;
  const p = progFor(day.date); if (!p.seen) seed(day, p, n.min);
  const o = { now: n.min, done: new Set(p.done), at: p.at && day.stops.some(s => s.id === p.at.id) ? p.at : null };
  if (!o.at) {
    const last = p.last && [...day.stops, ...(p.gone || [])].find(s => s.id === p.last);
    o.from = last ? { id: last.id, ll: last.out || last.ll } : day.start;
    if (p.dep != null) { const nx = day.stops.find(s => !o.done.has(s.id)); if (nx) { o.eta = walkEta(nx, n.min) ?? (p.dep + E.leg(o.from, nx, TRIP).m); o.enroute = true; } }
  }
  return o;
}
const fixOK = () => pos && Date.now() - pos.t < 90000 && pos.acc < 120;
function walkEta(stop, t) { if (sim || !fixOK()) return null; const d = E.miles(pos.ll, stop.ll); return d < 1 && E.boro(pos.ll) === E.boro(stop.ll) ? t + d * 1.27 * 20 : null; }
/* First look of the day: guess where you are from the clock. */
function seed(day, p, t) {
  p.seen = true; const r = E.run(day, TRIP); let k = -1;
  r.rows.forEach((x, i) => { if (t >= x.start) k = i; });
  if (k < 0) return;
  const x = r.rows[k]; p.done = r.rows.slice(0, k).map(z => z.id);
  if (t < x.end || k === r.rows.length - 1 && t < x.end) p.at = { id: x.id, t: x.start };
  else { p.done.push(x.id); p.last = x.id; }
  if (k > 0) p.guess = true;
}
function arrive(id) {
  const d = dayOf(now().date), p = progFor(d.date), i = d.stops.findIndex(s => s.id === id);
  p.done = d.stops.slice(0, i).map(s => s.id); p.at = { id, t: now().min }; p.dep = null; p.last = d.stops[i - 1] ? d.stops[i - 1].id : null; p.guess = false; p.seen = true;
  save(); render();
}
function depart() {
  const d = dayOf(now().date), p = progFor(d.date);
  if (p.at) { if (!p.done.includes(p.at.id)) p.done.push(p.at.id); p.last = p.at.id; p.at = null; }
  p.dep = now().min; p.guess = false; save();
}

/* ---------- small ui ---------- */
let toastT;
function toast(msg, act, fn) { const t = $('#toast'); t.innerHTML = '<span></span>' + (act ? '<button type="button"></button>' : ''); t.firstChild.textContent = msg; if (act) { t.lastChild.textContent = act; t.lastChild.onclick = () => { t.hidden = true; fn(); }; } t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, act ? 7000 : 3500); }
let sheetBack = null;
function sheet(html, title) {
  $('#toast').hidden = true; const el = $('#sheet'); if (el.hidden) sheetBack = document.activeElement;
  el.innerHTML = '<div class="sh"><h2>' + esc(title) + '</h2><button class="x" type="button" data-a="close" aria-label="Close">' + ic('x') + '</button></div>' + html;
  el.setAttribute('aria-label', title); el.hidden = false; $('#shade').hidden = false; el.scrollTop = 0;
}
function closeSheet() { $('#sheet').hidden = true; $('#shade').hidden = true; pinning = false; if (sheetBack && sheetBack.isConnected) sheetBack.focus({ preventScroll: true }); }
const chipset = (vals, cur, a, fmt = E.span) => '<div class="chips">' + vals.map(v => '<button type="button" data-a="' + a + '" data-v="' + v + '" aria-pressed="' + (v === cur) + '">' + fmt(v) + '</button>').join('') + '</div>';
const wxText = (day) => { const w = wx && wx[day.date]; if (!w) return ''; return w.hi + '°\u00a0/\u00a0' + w.lo + '°' + (w.p >= 25 ? ', ' + w.p + '%\u00a0wet' : ''); };
const legText = l => !l ? '' : l.m <= 1 ? '' : ({ walk: E.span(l.m) + ' walk', train: E.span(l.m) + ' by train', car: E.span(l.m) + ' by car', own: E.span(l.m) + ' (your time)', far: E.span(l.m) + ' or more' }[l.mode]) + (l.est ? ', estimated' : '');
const legIcon = l => ({ walk: 'footprints', train: 'train-front', car: 'car' }[l.mode] || 'clock');
const kIcon = { plane: 'plane', train: 'train-front', bed: 'bed-double', shop: 'shopping-bag', food: 'utensils', see: 'landmark', wander: 'sparkles' };

/* ---------- fixes ---------- */
let fixes = [];
function fixCard(day, o) {
  const r = E.run(day, TRIP, o || {}); if (!r.issues.length) { return ''; }
  const others = S.days.filter(d => d.id !== day.id && d.city === day.city && d.date > day.date || (d.id !== day.id && d.city === day.city && d.date !== now().date && d.date > now().date)).map(d => ({ day: d }));
  fixes = E.solve(day, TRIP, o || {}, others).map(f => ({ ...f, dayId: day.id }));
  return '<div class="fix"><h2>Something has to give</h2><p>' + esc(E.issueText(r.issues[0], day)) + (r.issues.length > 1 ? ' ' + (r.issues.length - 1) + ' more after that.' : '') + '</p>' +
    (fixes.length ? '<p>' + (fixes[0].clean ? 'Any one of these keeps the rest intact:' : 'Nothing saves all of it. These help most:') + '</p>' + fixes.map((f, i) => '<button class="opt" type="button" data-a="fix" data-i="' + i + '"><b>' + esc(f.label) + '</b><span>' + esc(f.detail) + '</span></button>').join('')
      : '<p>Cutting stops will not fix this one. Go now, take a cab, and call ahead if it is a booking.</p>') + '</div>';
}
function applyFix(i) {
  const f = fixes[i]; if (!f) return;
  mutate(f.label.replace(/^Skip/, 'Skipped').replace(/^Move/, 'Moved').replace(/^Shorten/, 'Shortened').replace(/^Trim/, 'Trimmed'), () => {
    if (f.skip) keepCut(f.skip.map(id => dayById(f.dayId).stops.find(s => s.id === id)));
    setDay(f.day); if (f.other) setDay(f.other);
  });
}
const setDay = d => { const i = S.days.findIndex(x => x.id === d.id); S.days[i] = clone(d); };
function keepCut(list) { for (const s of list) if (s && !s.fix && s.k !== 'wander' && !S.cut.some(c => c.id === s.id)) S.cut.push({ ...clone(s), city: s.city || E.city(s.ll) }); }

/* ---------- NOW ---------- */
function strip(day, r, o) {
  const plan = E.run(day, TRIP, {}), rows = r.rows, doneRows = plan.rows.filter(x => o.done.has(x.id));
  const a = Math.min(plan.rows[0].start, o.now) - 20, b = Math.max(r.back ? r.back.t : 0, plan.back ? plan.back.t : 0, o.now) + 10, w = b - a, pc = x => ((x - a) / w * 100).toFixed(2) + '%';
  const bar = [...doneRows.map(x => ({ ...x, c: 'done', end: Math.min(x.end, o.now) })), ...rows].filter(x => x.end > x.start);
  return '<div class="strip" aria-hidden="true"><div class="bar"><i class="open" style="left:0;right:0"></i>' + bar.map(x => '<i class="' + (x.c || '') + '" style="left:' + pc(x.start) + ';width:max(3px,calc(' + ((x.end - x.start) / w * 100).toFixed(2) + '% - 2px))"></i>').join('') + '<b style="left:' + pc(o.now) + '"></b></div><div class="ends"><span>' + E.clock(plan.rows[0].start) + '</span><span>Back ' + E.clock(r.back ? r.back.t : b) + '</span></div></div>';
}
function renderNow() {
  const el = $('#v-now'), n = now(), day = dayOf(n.date);
  if (!day) return renderIdle(el, n);
  const o = live(day), r = E.run(day, TRIP, o), cur = o.at && day.stops.find(s => s.id === o.at.id), left = r.rows.filter(x => !x.here), nx = left[0];
  const top = '<div class="top"><span>' + esc(shortDate(day)) + ', ' + E.clock(n.min) + '</span><span>' + esc(wxText(day)) + '</span></div>';
  const bad = r.issues.length > 0, slack = bad ? 0 : E.slack(day, TRIP, o), brk = !bad && slack < 720 ? E.breaks(day, TRIP, o, slack) : null;
  let cls = bad ? 'late' : '', big = '', h1, sub = '', btns = ''; const atGate = nx && nx.s.fix && (!nx.leg || nx.leg.m <= 1);
  const B = (a, t, x = '', c = 'big') => '<button class="btn ' + c + '" type="button" data-a="' + a + '" ' + x + '><span>' + t + '</span></button>';
  if (!nx) {
    h1 = cur ? 'Last stop: ' + cur.n : 'That is everything for today';
    sub = r.back ? day.stay.n + ' is ' + (E.leg(cur || o.from, day.stay, TRIP).m) + ' minutes away.' : '';
    btns = B('navstay', 'Take us back');
  } else if (o.enroute) {
    const eta = Math.max(1, Math.round(nx.arr - n.min));
    big = '<div class="num">' + eta + '<small>min to go</small></div>'; h1 = 'On the way to ' + nx.s.n;
    sub = nx.s.fix ? 'Leaves at ' + E.clock(nx.s.t) + '.' : 'You should get there about ' + E.clock(nx.arr) + '.';
    btns = B('arrive', 'We are here', 'data-id="' + nx.id + '"') + B('tab', 'Directions', 'data-t="go"', 'line');
  } else {
    const lm = nx.leg ? nx.leg.m : 0, board = nx.s.fix && lm <= 1, leave = (nx.s.fix ? nx.s.t - (nx.s.by || 0) : nx.start) - (board ? 0 : lm), go = Math.floor(leave - n.min + .01);
    if (cur && cur.fix) {
      const e = Math.max(0, Math.round(Math.max(o.at.t, cur.t) + cur.dur - n.min)); big = '<div class="num">' + (e > 90 ? Math.floor(e / 60) + '<small>h ' + e % 60 + ' min left</small>' : e + '<small>min left</small>') + '</div>'; h1 = cur.n; sub = 'Next: ' + nx.s.n + ', ' + E.span(lm) + ' from there.'; btns = B('go', 'We have arrived', 'data-id="' + nx.id + '"');
    } else {
      if (go <= 10 && !bad) cls = 'soon';
      big = go > 0 ? '<div class="num">' + (go >= 100 ? Math.floor(go / 60) + '<small>h ' + (go % 60 ? go % 60 + ' min' : '') + '</small>' : go + '<small>min</small>') + '</div>' : '<div class="num">Go</div>';
      h1 = go > 0 ? 'until you leave for ' + nx.s.n : 'Time to head to ' + nx.s.n;
      sub = (go > 0 ? 'Leave at ' + E.clock(leave) + '. ' : '') + (lm > 1 ? 'It is ' + (nx.leg.mode === 'walk' ? 'a ' : '') + legText(nx.leg).replace(', estimated', '') + '.' : '') + (cur ? ' You are at ' + cur.n + '.' : '');
      if (board) { const gate = nx.s.k === 'plane'; h1 = go > 0 ? (gate ? 'until you should be at the gate' : 'until you should be at the track') : gate ? 'Be at the gate' : 'Be at the track'; sub = nx.s.n + ' leaves at ' + E.clock(nx.s.t) + '.'; }
      const soft = bad && !r.issues.some(x => x.type === 'miss'); // over time, but nothing leaves without you
      if (soft) { big = ''; h1 = 'You are running over'; sub = E.issueText(r.issues[0], day) + ' Pick a fix below.'; }
      btns = (board ? B('arrive', 'We are on board', 'data-id="' + nx.id + '"') : B('go', 'Go to ' + esc(nx.s.n), 'data-id="' + nx.id + '"')) + (cur && cur.pts ? B('tour', 'Walk it', 'data-id="' + cur.id + '"', 'line') : '');
    }
  }
  const latest = (o.at ? r.rows[0].end : n.min) + slack;
  const wander = bad || !nx || atGate || (cur && cur.fix) ? '' : '<div class="blk wander"><div class="amt"><b>' + (slack >= 720 ? 'No rush' : latest - n.min < 5 ? 'No slack' : E.span(latest - n.min)) + '</b><span class="mute">' + (o.enroute ? 'for detours on the way' : 'before anything breaks') + '</span></div><p style="margin-top:8px">' + esc(slack >= 720 ? 'Nothing left today is time sensitive.' : brk ? E.breakText(brk, day, latest) : '') + '</p><div class="rowb" style="margin-top:14px"><button class="btn soft" type="button" data-a="found">' + ic('sparkles') + 'We found something</button><button class="btn soft" type="button" data-a="add" data-d="' + day.id + '">' + ic('plus') + 'Add a stop</button></div></div>';
  const guess = progFor(day.date).guess ? '<div class="blk"><p>I placed you by the clock. <button class="link" type="button" data-a="where">Not right?</button></p></div>' : '';
  el.innerHTML = '<div class="field ' + cls + '"><div class="wrap">' + top + big + '<h1' + (big ? '' : ' style="margin-top:34px"') + '>' + esc(h1) + '</h1><p class="sub">' + esc(sub) + '</p><div class="rowb">' + btns + '</div>' + strip(day, r, o) + '</div></div><div class="wrap">' +
    (bad ? fixCard(day, o) : '') + guess + wander +
    (left.length ? '<div class="blk"><h2>Coming up</h2><ul class="next">' + left.slice(0, 4).map(x => '<li><time>' + E.clock(x.start) + '</time><span><b>' + esc(x.s.n) + '</b><small>' + esc([legText(x.leg), x.s.cash ? 'bring cash' : ''].filter(Boolean).join(', ')) + '</small></span></li>').join('') + '</ul></div>' : tomorrow(day)) +
    '<div class="blk"><button class="link" type="button" data-a="where">Change where we are</button></div></div>';
  nudge(day, r, o, nx);
}
function tomorrow(day) { const d = S.days[S.days.indexOf(day) + 1]; if (!d) return ''; const r = E.run(d, TRIP), x = r.rows[0]; return '<div class="blk"><h2>Tomorrow starts at ' + E.clock(x.start) + '</h2><p>' + esc(x.s.n) + '. ' + (x.leg ? 'Leave by ' + E.clock(x.start - x.leg.m) + '.' : '') + ' ' + esc(wxText(d)) + '</p></div>'; }
function renderIdle(el, n) {
  const first = S.days[0], last = S.days[S.days.length - 1], after = n.date > last.date;
  if (after) { el.innerHTML = '<div class="field"><div class="wrap"><h1 style="margin-top:60px">You made it home</h1><p class="sub">The plan stays here if you want to look back.</p></div></div>'; return; }
  const d = daysUntil(n.date, first.date), r = E.run(first, TRIP), x = r.rows[0], open = TRIP.todo.filter(t => !S.todo[t[0]]).length;
  el.innerHTML = '<div class="field"><div class="wrap"><div class="top"><span>' + esc(TRIP.title) + '</span><span>' + esc(wxText(first)) + '</span></div><div class="num">' + d + '<small>' + (d === 1 ? 'day' : 'days') + '</small></div><h1>until you fly</h1><p class="sub">' + esc(longDate(first)) + '. Leave home at ' + E.clock(x.start - x.leg.m) + ' for a ' + E.clock(first.stops.find(s => s.fix).t) + ' flight.</p><div class="rowb"><button class="btn big" type="button" data-a="rehearse"><span>Rehearse a day</span></button></div></div></div>' +
    '<div class="wrap"><div class="blk"><h2>Rehearse first</h2><p class="mute">Pick a day, drag the clock, and watch what the app tells you when you linger too long. Nothing you do there touches the real plan.</p></div><div class="blk"><h2>' + (open ? open + ' things to settle before you go' : 'All set before you go') + '</h2><div style="margin-top:12px">' + todoHTML() + '</div></div></div>';
}
const todoHTML = () => TRIP.todo.map(t => '<button class="chk" type="button" role="checkbox" aria-checked="' + !!S.todo[t[0]] + '" data-a="todo" data-id="' + t[0] + '"><i>' + ic('check') + '</i><span>' + esc(t[1]) + '</span></button>').join('');
/* A sound, a line of speech and a banner when it is time to move. Only works while the app is open. */
function nudge(day, r, o, nx) {
  if (!nx || o.enroute || (o.at && r.rows[0].s.fix)) return;
  const go = (nx.s.fix ? nx.s.t - (nx.s.by || 0) : nx.start) - (nx.leg ? nx.leg.m : 0) - o.now, k = go <= 0 ? 'go' : go <= 10 ? 'ten' : '';
  const key = k && day.id + nx.id + k; if (!key || key === lastNudge) return; lastNudge = key;
  beep(); say(k === 'go' ? 'Time to head to ' + nx.s.n : 'Leave for ' + nx.s.n + ' in ' + Math.max(1, Math.round(go)) + ' minutes');
}

/* ---------- PLAN ---------- */
function renderPlan() {
  const el = $('#v-plan'), n = now(); if (!planDay || !dayById(planDay)) planDay = (dayOf(n.date) || S.days[0]).id;
  const day = dayById(planDay), o = live(day), r = E.run(day, TRIP, o || {}), badIds = new Set(r.issues.map(x => x.id)), top = el.scrollTop;
  const p = o ? progFor(day.date) : null, full = E.run(day, TRIP, {}), doneRows = o ? full.rows.filter(x => o.done.has(x.id)) : [];
  const chips = S.days.map(d => '<button type="button" data-a="day" data-d="' + d.id + '" aria-pressed="' + (d.id === day.id) + '" class="' + (E.run(d, TRIP, live(d) || {}).issues.length ? 'bad' : '') + '">' + d.name.slice(0, 3) + '<b>' + +d.date.slice(-2) + '</b></button>').join('');
  const sum = [r.rows.filter(x => !x.s.fix && x.s.k !== 'bed').length + ' stops', r.walk.toFixed(1) + ' miles on foot', E.span(r.open) + ' open', wxText(day)].filter(Boolean).join(', ');
  const row = (x, st) => {
    const s = x.s, lock = s.keep >= 3, cls = ['stop', s.fix ? 'fixd' : '', st || '', x.here ? 'here' : '', badIds.has(x.id) ? 'bad' : ''].join(' ');
    const meta = [E.span(x.end - x.start), s.cash ? 'cash only' : '', s.unsure ? 'hours unconfirmed' : '', x.trimmed ? 'closes ' + E.clock(x.end) : '', x.late > 10 && !badIds.has(x.id) ? E.span(x.late) + ' later than planned' : ''].filter(Boolean).join(', ');
    return '<li class="' + cls + '" data-id="' + esc(s.id) + '"><button class="m" type="button" data-a="stop" data-id="' + esc(s.id) + '"><time>' + E.clock(x.start).replace(' ', '<small>') + '</small></time><span class="n"><b>' + ic(kIcon[s.k] || 'map-pin') + ' ' + esc(s.n) + '</b><small>' + esc(meta) + '</small></span></button>' + (lock || st || o && x.here ? '<span></span>' : '<span class="grip" data-id="' + esc(s.id) + '" aria-hidden="true">' + ic('grip-vertical') + '</span>') + '</li>';
  };
  const leg = (x, prev) => {
    let h = ''; if (x.leg && x.leg.m > 1) h += '<li class="leg ' + (x.leg.own ? 'own' : '') + '">' + ic(legIcon(x.leg)) + '<span>' + esc(legText(x.leg)) + (prev ? '' : ', leave by ' + E.clock(x.start - x.leg.m)) + '</span></li>'; else if (prev) h += '<li style="height:6px"></li>';
    const flight = x.s.fix || (prev && prev.s.flex);
    if (prev && x.wait >= 25 && !flight) h += '<li><button class="gap" type="button" data-a="add" data-d="' + day.id + '">' + E.span(x.wait) + ' open <span>' + ic('plus') + 'add</span></button></li>';
    return h;
  };
  const all = [...doneRows.map(x => ({ x, st: 'done' })), ...r.rows.map(x => ({ x }))];
  const sugs = TRIP.suggest.filter(s => (s.day === day.id || s.also === day.id) && !S.dismissed[s.id] && sugOK(s));
  const twin = S.days.find(d => d.id !== day.id && d.out && day.out);
  const wet = twin && wx && wx[day.date] && wx[twin.date] && wx[day.date].p >= 50 && wx[twin.date].p <= wx[day.date].p - 20;
  el.innerHTML = '<div class="phead"><div class="wrap"><div class="days">' + chips + '</div></div></div><div class="wrap"><div class="dsum"><h1>' + esc(day.title) + '</h1><p>' + esc(sum) + '</p></div>' +
    fixCard(day, o) +
    (wet ? '<div class="sug"><h3>' + day.name + ' looks wet</h3><p>' + wx[day.date].p + '% chance of rain or snow, against ' + wx[twin.date].p + '% on ' + twin.name + '. Both days are mostly outdoors.</p><button class="btn small" type="button" data-a="swap" data-d="' + day.id + '" data-e="' + twin.id + '">Swap the two days</button></div>' : '') +
    sugs.map(s => '<div class="sug"><h3>' + esc(s.title) + '</h3><p>' + esc(s.why) + '</p><div class="rowb"><button class="btn small" type="button" data-a="sug" data-id="' + s.id + '">Do it</button><button class="btn small line" type="button" data-a="nosug" data-id="' + s.id + '">No thanks</button></div></div>').join('') +
    '<ol class="tl">' + all.map((q, i) => (q.st || !i && q.x.here ? (i ? '<li style="height:6px"></li>' : '') : leg(q.x, i ? all[i - 1].x : null)) + row(q.x, q.st)).join('') +
    (r.back ? '<li class="leg">' + ic(legIcon(r.back.leg)) + '<span>' + (r.back.leg.m > 1 ? esc(legText(r.back.leg)) + ', b' : 'B') + 'ack at ' + esc(r.back.n) + ' about ' + E.clock(r.back.t) + '</span></li>' : '') + '</ol>' +
    '<div class="pfoot"><button class="btn big" type="button" data-a="add" data-d="' + day.id + '">' + ic('plus') + 'Add a stop</button><div class="rowb" style="margin-top:10px">' + (twin ? '<button class="btn soft small" type="button" data-a="swap" data-d="' + day.id + '" data-e="' + twin.id + '">Swap with ' + twin.name + '</button>' : '') + '<button class="btn soft small" type="button" data-a="copy" data-d="' + day.id + '">Copy as text</button><button class="btn soft small" type="button" data-a="reset" data-d="' + day.id + '">Start this day over</button>' + (undo.length ? '<button class="btn soft small" type="button" data-a="undo">' + ic('undo-2') + 'Undo</button>' : '') + '</div></div></div>';
  el.scrollTop = top;
}
const sugOK = s => { const d = S.days.find(d => d.stops.some(x => x.id === s.act.stop)); return d && d.id === s.day; };
function doSug(id) {
  const s = TRIP.suggest.find(x => x.id === id), a = s.act;
  mutate(s.title.replace(/^Move/, 'Moved').replace(/^Swap/, 'Swapped'), () => {
    const d = S.days.find(d => d.stops.some(x => x.id === a.stop)), i = d.stops.findIndex(x => x.id === a.stop), st = d.stops[i];
    if (a.type === 'move') { d.stops.splice(i, 1); const t = dayById(a.to), k = t.stops.findIndex(x => x.id === a.before); t.stops.splice(k < 0 ? t.stops.length : k, 0, { ...st, t: null }); }
    if (a.type === 'replace') { d.stops[i] = { ...clone(TRIP.ideas.find(x => x.id === a.with)), t: st.t }; keepCut([st]); }
    S.dismissed[id] = 1;
  });
}

/* ---------- stop sheet ---------- */
function stopSheet(id) {
  const day = S.days.find(d => d.stops.some(s => s.id === id)); if (!day) return; const s = day.stops.find(x => x.id === id), o = live(day), h = E.hours(s, day.dow), i = day.stops.indexOf(s), lock = s.keep >= 3;
  const r = E.run(day, TRIP, o || {}), x = r.rows.find(z => z.id === id);
  let stretch = 0; if (x && !s.fix) for (let d = 5; d <= 480; d += 5) { if (E.run(day, TRIP, { ...(o || {}), holdAt: id, hold: d }).issues.length > r.issues.length) break; stretch = d; }
  const others = S.days.filter(d => d.id !== day.id && d.city === (s.city || E.city(s.ll)));
  sheet('<dl>' + (x ? '<dt>When</dt><dd>' + E.clock(x.start) + ' to ' + E.clock(x.end) + '</dd>' : '') + (s.a ? '<dt>Where</dt><dd>' + esc(s.a) + '</dd>' : '') + (s.k !== 'plane' && s.k !== 'train' && !s.fix ? '<dt>Hours</dt><dd>' + (h === null ? 'Closed ' + day.name : h ? E.clock(h[0]) + ' to ' + E.clock(h[1]) + (s.unsure ? ', unconfirmed' : '') : 'Not listed') + '</dd>' : '') + (s.cash ? '<dt>Pay</dt><dd>Cash only</dd>' : '') + (x && !lock && !r.issues.length ? '<dt>Room to linger</dt><dd>' + (stretch >= 480 ? 'As long as you like' : E.span(stretch)) + '</dd>' : '') + '</dl>' +
    (s.note ? '<p>' + esc(s.note) + '</p>' : '') + (s.hn ? '<p class="mute" style="margin-top:6px">' + esc(s.hn) + '</p>' : '') +
    '<div class="rowb" style="margin-top:16px"><button class="btn small" type="button" data-a="navto" data-id="' + id + '">' + ic('navigation') + 'Directions</button>' + (o && !(o.at && o.at.id === id) ? '<button class="btn small soft" type="button" data-a="arrive" data-id="' + id + '">We are here</button>' : '') + (s.pts ? '<button class="btn small soft" type="button" data-a="tour" data-id="' + id + '">Walking route</button>' : '') + '</div>' +
    (s.fix ? '<div class="sec"><h3>Delayed?</h3><p class="mute">Set the new departure time and I will rework everything after it.</p><label class="f" for="aim">Leaves at</label><input id="aim" type="time" data-c="aim" data-id="' + id + '" value="' + String(Math.floor(s.t / 60) % 24).padStart(2, '0') + ':' + String(s.t % 60).padStart(2, '0') + '"></div>' :
      '<div class="sec"><h3>Time there</h3><div class="step"><button type="button" data-a="dur" data-id="' + id + '" data-v="-10" aria-label="10 minutes less">−</button><span>' + E.span(s.dur) + '</span><button type="button" data-a="dur" data-id="' + id + '" data-v="10" aria-label="10 minutes more">+</button></div>' +
      '<label class="f" for="aim">Aim to start at</label><div class="rowb"><input id="aim" type="time" data-c="aim" data-id="' + id + '" value="' + (s.t != null ? String(Math.floor(s.t / 60) % 24).padStart(2, '0') + ':' + String(s.t % 60).padStart(2, '0') : '') + '" style="flex:1 1 140px">' + (s.t != null ? '<button class="btn small soft" type="button" data-a="notime" data-id="' + id + '">No set time</button>' : '<span class="mute" style="align-self:center">No set time. Starts when you arrive.</span>') + '</div></div>' +
      (lock ? '' : '<div class="sec"><h3>If the day runs over</h3>' + chipset([0, 1, 2], s.keep, 'keep', v => E.keepWord[v]).replace(/data-a="keep"/g, 'data-a="keep" data-id="' + id + '"') + '</div>') +
      '<div class="sec"><h3>Move it</h3><div class="rowb"><button class="btn small soft" type="button" data-a="mv" data-id="' + id + '" data-v="-1" ' + (i ? '' : 'disabled') + '>Earlier</button><button class="btn small soft" type="button" data-a="mv" data-id="' + id + '" data-v="1" ' + (i < day.stops.length - 1 ? '' : 'disabled') + '>Later</button>' + (lock ? '' : others.map(d => '<button class="btn small soft" type="button" data-a="today" data-id="' + id + '" data-d="' + d.id + '">To ' + d.name + '</button>').join('')) + '</div></div>' +
      (lock ? '' : '<div class="sec"><button class="btn line" style="width:100%" type="button" data-a="skip" data-id="' + id + '">Take it off the plan</button></div>')), s.n);
}
const withStop = (id, f) => { const d = S.days.find(d => d.stops.some(s => s.id === id)); f(d.stops.find(s => s.id === id), d); };

/* ---------- add ---------- */
let addDay = null, cand = [], pinning = false, draft = null;
function verdict(day, s) {
  const o = live(day) || {}, b = E.bestInsert(day, TRIP, s, o); if (!b) return { no: 1, t: 'Not near anything on this day.' };
  if (b.bad > 0) { const f = E.solve(b.day, TRIP, o, [])[0]; return { b, no: 1, t: f && f.clean ? 'Only if you ' + f.label.charAt(0).toLowerCase() + f.label.slice(1) + '.' : 'Would break the day.' }; }
  return { b, t: 'Fits at ' + E.clock(b.start) + (b.slip > 15 ? ', pushes later stops back ' + E.span(b.slip) : b.extra > 8 ? ', ' + E.span(b.extra) + ' of extra travel' : '') + '.' };
}
function addSheet(dayId) {
  addDay = dayId; const day = dayById(dayId), used = new Set(S.days.flatMap(d => d.stops.map(s => s.id)));
  const pool = [...S.cut, ...TRIP.ideas].filter((s, i, a) => !used.has(s.id) && a.findIndex(z => z.id === s.id) === i && (s.city || E.city(s.ll)) === day.city);
  cand = pool.map(s => ({ s, v: verdict(day, s) })).sort((a, b) => (a.v.no || 0) - (b.v.no || 0) || (a.v.b ? a.v.b.score : 1e9) - (b.v.b ? b.v.b.score : 1e9));
  sheet('<form id="find" style="margin-top:14px"><label class="f" for="q" style="margin-top:0">Look up a place</label><div style="display:grid;grid-template-columns:1fr auto;gap:10px"><input id="q" type="search" placeholder="Name or address" autocomplete="off"><button class="btn small" type="submit">Find</button></div></form><div id="found"></div><div class="rowb" style="margin-top:12px"><button class="btn small soft" type="button" data-a="addhere">' + ic('locate-fixed') + 'Where I am standing</button><button class="btn small soft" type="button" data-a="addpin">' + ic('map-pin') + 'Pin it on the map</button></div>' +
    '<div class="sec"><h3>Ideas near this day</h3>' + (cand.length ? cand.map((c, i) => '<button class="pick" type="button" data-a="pick" data-i="' + i + '"><span><b>' + esc(c.s.n) + '</b><small>' + esc(c.s.note || '') + '</small><small class="' + (c.v.no ? 'no' : '') + '" style="margin-top:3px;' + (c.v.no ? '' : 'color:inherit;font-weight:700') + '">' + esc(c.v.t) + '</small></span>' + ic('plus') + '</button>').join('') : '<p class="mute">Everything I had for this day is already on it.</p>') + '</div>', 'Add to ' + day.name);
}
function insertStop(s, v) {
  const day = dayById(addDay), b = (v && v.b) || (verdict(day, s).b);
  if (!b) { toast('That is not near anything on ' + day.name + '.'); return; }
  closeSheet(); mutate(s.n + ' added at ' + E.clock(b.start), () => { setDay(b.day); S.cut = S.cut.filter(c => c.id !== s.id); });
}
async function findPlace(q) {
  const out = $('#found'), day = dayById(addDay), c = TRIP.wx[day.city]; out.innerHTML = '<p class="mute" style="margin-top:12px">Looking…</p>';
  const m = q.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/); let res = [];
  if (m) res = [{ n: 'Dropped pin', a: m[1] + ', ' + m[2], ll: [+m[1], +m[2]] }];
  else {
    const tries = [
      async () => (await getJSON('https://photon.komoot.io/api/?limit=6&lang=en&lat=' + c[0] + '&lon=' + c[1] + '&q=' + encodeURIComponent(q))).features.map(f => ({ n: f.properties.name || [f.properties.housenumber, f.properties.street].filter(Boolean).join(' '), a: [[f.properties.housenumber, f.properties.street].filter(Boolean).join(' '), f.properties.district || f.properties.city].filter(Boolean).join(', '), ll: [f.geometry.coordinates[1], f.geometry.coordinates[0]] })),
      async () => (await getJSON('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=us&bounded=1&viewbox=' + (c[1] - .3) + ',' + (c[0] + .25) + ',' + (c[1] + .3) + ',' + (c[0] - .25) + '&q=' + encodeURIComponent(q))).map(f => ({ n: f.name || f.display_name.split(',')[0], a: f.display_name.split(',').slice(1, 4).join(',').trim(), ll: [+f.lat, +f.lon] }))];
    for (const t of tries) { try { res = (await t()).filter(x => x.n && E.miles(x.ll, c) < 22); } catch (e) { res = []; } if (res.length) break; }
  }
  if (!$('#found')) return;
  if (!res.length) { out.innerHTML = '<p style="margin-top:12px">' + (navigator.onLine === false ? 'You are offline, so search will not work. ' : 'Nothing came back. ') + 'Pin it on the map instead.</p>'; return; }
  found = res; out.innerHTML = '<div style="margin-top:8px">' + res.map((x, i) => '<button class="pick" type="button" data-a="hit" data-i="' + i + '"><span><b>' + esc(x.n) + '</b><small>' + esc(x.a) + '</small></span>' + ic('plus') + '</button>').join('') + '</div>';
}
let found = [];
async function getJSON(u, ms = 8000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); } finally { clearTimeout(t); } }
function draftSheet(p) {
  draft = { id: 'x' + Date.now().toString(36), n: p.n, a: p.a || '', ll: p.ll, k: p.k || 'see', dur: p.dur || 45, min: 10, keep: 1, t: null, mine: true, note: '' };
  drawDraft();
}
function drawDraft() {
  const day = dayById(addDay), v = verdict(day, draft);
  sheet('<label class="f" for="dn">Name</label><input id="dn" type="text" data-c="dn" value="' + esc(draft.n) + '"><label class="f">What is it</label>' + chipset(['food', 'see', 'shop'], draft.k, 'dk', v => ({ food: 'Food or drink', see: 'Something to see', shop: 'Shop' }[v])) + '<label class="f">How long</label>' + chipset([15, 30, 45, 60, 90, 120], draft.dur, 'dd') + '<p style="margin:18px 0 12px;font-weight:700">' + esc(v.t) + '</p><button class="btn big" type="button" data-a="dadd">Add to ' + day.name + '</button><p class="mute" style="margin-top:10px">I do not have hours for places you add, so check they are open.</p>', 'New stop');
}

/* ---------- GO: map and directions ---------- */
let map, meM, routeL, pins, nav = null, follow = true, offN = 0, lastRoute = 0, wake = null, walkT = null, compass = null;
function initMap() {
  if (map) return; map = L.map('map', { zoomControl: false, attributionControl: true }).setView([40.75, -73.985], 13);
  const t = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }); if (!PREVIEW) t.addTo(map); map.attributionControl.setPrefix(false);
  routeL = L.layerGroup().addTo(map); pins = L.layerGroup().addTo(map);
  map.on('dragstart', () => { follow = false; mapBtns(); });
  map.on('click', e => { if (pinning) { pinning = false; goPanel(); draftSheet({ n: 'Pinned spot', ll: [e.latlng.lat, e.latlng.lng] }); } });
}
function mapBtns() { $('#mapbtns').innerHTML = '<button type="button" data-a="center" aria-pressed="' + follow + '" aria-label="Follow my location">' + ic('locate-fixed') + '</button><button type="button" data-a="fit" aria-label="Show the whole route">' + ic('route') + '</button><button type="button" data-a="voice" aria-pressed="' + S.set.voice + '" aria-label="Spoken directions">' + ic(S.set.voice ? 'volume-2' : 'volume-x') + '</button>'; }
const here = () => sim ? (sim.ll ? { ll: sim.ll, acc: 5, t: Date.now() } : null) : pos;
function renderGo() { initMap(); mapBtns(); setTimeout(() => map.invalidateSize(), 30); if (!nav) defaultNav(); goPanel(); drawPins(); }
function defaultNav() {
  const day = dayOf(now().date); if (day) { const o = live(day), r = E.run(day, TRIP, o), nx = r.rows.find(x => !x.here); if (nx) { setNav(o.at ? day.stops.find(s => s.id === o.at.id) : o.from, nx.s, true); return; } }
}
function setNav(from, to, quiet) {
  const leg = E.leg(from, to, TRIP), segs = leg.segs && leg.segs.length ? leg.segs : [{ w: [to.n, to.ll] }];
  nav = { from, to, leg, segs: clone(segs), i: 0, rt: null, quiet, done: false }; follow = true; offN = 0; seg();
}
function setTour(s) { nav = { from: s, to: s, leg: { m: s.dur }, tour: true, segs: s.pts.map(p => ({ w: p })), i: 0, rt: null }; follow = true; seg(); }
const curSeg = () => nav && nav.segs[nav.i];
function segStart() { // where this piece begins on paper
  for (let k = nav.i - 1; k >= 0; k--) { const s = nav.segs[k]; if (s.w) return s.w[1]; if (s.r) return s.to[1]; } return nav.from.out && !nav.tour ? nav.from.out : nav.from.ll;
}
async function seg() {
  const s = curSeg(); nav.rt = null; nav.msg = ''; if (routeL) routeL.clearLayers(); if (tab === 'go') { goPanel(); drawPins(); } if (!s) return;
  if (!s.w) { if (s.r) say((s.r === 'L' ? 'Take the L. ' : 'Take ' + (s.r.length < 3 ? 'the ' : '') + s.r + '. ') + s.txt); return; }
  const h = here(), paper = segStart(), near = h && E.miles(h.ll, s.w[1]) < 3; nav.far = h && !near; const a = near ? h.ll : paper, mine = nav, k = nav.i;
  const rt = await route(a, s.w[1], s.w[0]); if (nav !== mine || nav.i !== k) return;
  nav.rt = rt; lastRoute = Date.now(); nav.said = -1;
  if (map) { drawRoute(); fit(); } goPanel(); if (near) track();
}
const rkey = (a, b) => [a, b].map(p => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join('|');
async function route(a, b, name) {
  const box = store.get('lz.rt') || {}, k = rkey(a, b); let c = box[k], man = E.boro(a) === 'M' && E.boro(b) === 'M';
  if (!c && !PREVIEW) try { c = N.fromOSRM(await getJSON('https://routing.openstreetmap.de/routed-foot/route/v1/foot/' + a[1].toFixed(6) + ',' + a[0].toFixed(6) + ';' + b[1].toFixed(6) + ',' + b[0].toFixed(6) + '?overview=full&steps=true')); const ks = Object.keys(box); if (ks.length > 140) delete box[ks[0]]; box[k] = c; store.set('lz.rt', box); } catch (e) {}
  if (!c) { const r = N.moves([a, b], [], name, man); r.crow = true; return r; }
  return N.moves(N.decode(c.line), c.names, name, man);
}
function drawRoute() {
  routeL.clearLayers(); const rt = nav && nav.rt; if (!rt) return; const cs = getComputedStyle(document.body);
  L.polyline(rt.coords, { color: '#fff', weight: 11, opacity: .9 }).addTo(routeL); L.polyline(rt.coords, { color: '#c4122f', weight: 6, dashArray: rt.crow ? '2 12' : null }).addTo(routeL);
}
function drawPins() {
  if (!map) return; pins.clearLayers(); const day = dayOf(now().date) || dayById(planDay || S.days[0].id);
  E.run(day, TRIP).rows.filter(x => !x.s.fix).forEach((x, i) => { if (nav && nav.to.id === x.id) return; L.marker(x.s.ll, { icon: L.divIcon({ className: '', html: '<div class="pin">' + (i + 1) + '</div>', iconSize: [30, 30] }), title: x.s.n }).on('click', () => stopSheet(x.id)).addTo(pins); });
  const s = curSeg(), t = s && (s.w || s.to); if (t) L.marker(t[1], { icon: L.divIcon({ className: '', html: '<div class="pin to">' + ic('flag') + '</div>', iconSize: [30, 30] }), zIndexOffset: 500, title: t[0] }).addTo(pins);
  drawMe();
}
function drawMe() {
  const h = here(); if (!map || !h) return; if (!meM) meM = L.marker(h.ll, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [26, 26] }), zIndexOffset: 900, interactive: false }).addTo(map); meM.setLatLng(h.ll);
  const el = meM.getElement() && meM.getElement().firstChild, dir = compass != null ? compass : h.dir; if (el) { el.classList.toggle('dir', dir != null); el.style.transform = dir != null ? 'rotate(' + dir + 'deg)' : ''; }
}
function fit() { if (!map) return; const b = []; if (nav && nav.rt) b.push(...nav.rt.coords); const s = curSeg(); if (s && s.r) b.push(segStart(), s.to[1]); if (b.length > 1) map.fitBounds(b, { padding: [46, 46], maxZoom: 17 }); else if (nav) map.setView(nav.to.ll, 15); }
function track() { // called on every new position
  const h = here(); drawMe(); if (!nav || !h) return; const s = curSeg(); if (!s) return;
  if (s.r) { if (E.miles(h.ll, s.to[1]) < .13 && h.acc < 120) nextSeg(); return; }
  if (!s.w || !nav.rt) return;
  const p = N.project(h.ll, nav.rt), left = nav.rt.total - p.along, direct = N.dist(h.ll, s.w[1]); nav.p = p;
  if (direct < 28 || (left < 18 && p.off < 30)) { nextSeg(); return; }
  if (p.off > 45 && !nav.rt.crow && !sim) { if (++offN >= 3 && Date.now() - lastRoute > 12000) { offN = 0; say('Finding a new route'); seg(); return; } } else offN = 0;
  const k = N.next(nav.rt, p.along), st = nav.rt.steps[k], d = st.at - p.along; if (d < 45 && nav.said !== k) { nav.said = k; say(st.text); }
  if (tab === 'go') { goPanel(); if (follow) map.setView(h.ll, Math.max(map.getZoom(), 17), { animate: true }); }
}
function nextSeg() {
  stopWalk(); if (!nav) return; if (nav.i < nav.segs.length - 1) { nav.i++; follow = true; seg(); return; }
  nav.done = true; const day = dayOf(now().date); say('You have arrived at ' + nav.to.n);
  if (!nav.tour && day && day.stops.some(s => s.id === nav.to.id)) { const id = nav.to.id; nav = null; beep(); tab = 'now'; arrive(id); toast('You are at ' + day.stops.find(s => s.id === id).n); return; }
  nav = null; if (routeL) routeL.clearLayers(); render();
}
const gmaps = (ll, m) => 'https://www.google.com/maps/dir/?api=1&destination=' + ll[0] + ',' + ll[1] + '&travelmode=' + m;
const amaps = (ll, m) => 'https://maps.apple.com/?daddr=' + ll[0] + ',' + ll[1] + '&dirflg=' + m;
function goPanel() {
  const el = $('#gopanel'), top = el.scrollTop; let h = '';
  if (pinning) h = '<h1>Tap the spot on the map</h1><p class="mute">Then give it a name and I will fit it in.</p><button class="link" type="button" data-a="nopin">Cancel</button>';
  else if (!nav) h = '<h1>Pick a stop to get directions</h1><p class="mute">Tap a number on the map, or open a stop in Plan.</p>';
  else {
    const s = curSeg(), dest = s && s.w ? s.w : s && s.to ? s.to : [nav.to.n, nav.to.ll], ride = s && !s.w; const last = nav.i === nav.segs.length - 1;
    if (s && s.w) {
      const rt = nav.rt, H = here();
      if (!rt) h = '<h1>Finding the way to ' + esc(s.w[0]) + '…</h1>';
      else {
        const al = nav.p && !nav.far && H ? nav.p.along : 0, k = N.next(rt, al), st = rt.steps[k], cur = al < 8 ? rt.steps[0] : null, left = rt.total - al;
        const t = rt.crow ? 'Straight line to ' + s.w[0] : cur ? cur.text : st.text, d = rt.crow ? left : cur ? cur.len : st.at - al;
        h = '<div class="turn"><span class="d">' + N.feet(d) + '</span><h1>' + esc(t) + '</h1></div><p class="mute">' + esc(s.w[0]) + ', ' + Math.max(1, Math.round(left / 80)) + ' min and ' + N.feet(left) + ' to go.' + (s.note ? ' ' + esc(s.note) + '.' : '') + '</p>' +
          (rt.crow ? '<p>' + (PREVIEW ? 'Street directions need the version on your own site.' : 'No street directions right now, so this is the direction and distance.') + '</p>' : '') + (nav.far && !sim ? '<p class="mute">You are not nearby yet, so this shows the planned walk.</p>' : !H && !PREVIEW ? '<p><button class="link" type="button" data-a="gps">Turn on my location</button></p>' : '');
      }
    } else if (s && s.r) h = '<div class="turn"><span class="badge">' + esc(s.r) + '</span><h1>' + esc(s.to[0]) + '</h1></div><p>' + esc(s.txt) + ' About ' + E.span(s.m) + ' on board.</p>';
    else if (s && s.i) h = '<h1>' + esc(s.i) + '</h1><p class="mute">About ' + E.span(s.m) + '.</p>';
    else if (s && s.c) h = '<h1>' + esc(s.c) + ' to ' + esc(nav.to.n) + '</h1><p>' + esc(s.txt || '') + ' About ' + E.span(nav.leg.m) + '.</p>';
    else h = '<h1>' + esc(nav.to.n) + (nav.leg.est ? ', about ' + E.span(nav.leg.m) : '') + '</h1><p>I do not have this trip worked out. Use your maps app for the live route, it knows about delays.</p>';
    const m = ride && !(s && s.c) ? ['transit', 'r'] : s && s.c ? ['driving', 'd'] : ['walking', 'w'], fin = ride ? nav.to.ll : dest[1];
    const word = ride ? ({ i: 'Done', r: 'We are off the train', c: 'We are there' }[s.i ? 'i' : s.r ? 'r' : 'c'] || 'We are there') : last ? (nav.tour ? 'Finished' : 'We are here') : nav.tour ? 'Next' : 'At the station';
    h += '<div class="rowb" style="margin-top:14px"><button class="btn small" type="button" data-a="nextseg">' + word + '</button><a class="btn small soft" target="_blank" rel="noopener" href="' + gmaps(fin, m[0]) + '">Google Maps</a><a class="btn small soft" target="_blank" rel="noopener" href="' + amaps(fin, m[1]) + '">Apple Maps</a>' + (sim && nav.rt ? '<button class="btn small soft" type="button" data-a="walk">' + (walkT ? 'Pause' : 'Walk it') + '</button>' : '') + '</div>';
    if (nav.segs.length > 1) h += '<ol class="segs">' + nav.segs.map((x, i) => '<li><button type="button" data-a="seg" data-i="' + i + '" class="' + (i < nav.i ? 'past' : '') + '" ' + (i === nav.i ? 'aria-current="step"' : '') + '>' + ic(x.w ? 'footprints' : x.r || x.i ? 'train-front' : 'car') + esc(nav.tour ? x.w[0] : x.r || (x.i ? 'AirTrain' : x.w ? 'Walk' : 'Ride')) + '</button></li>').join('') + '</ol>';
  }
  el.innerHTML = '<div class="wrap">' + h + '</div>'; el.scrollTop = top;
}
function stopWalk() { clearInterval(walkT); walkT = null; }
function walkIt() { if (walkT) { stopWalk(); goPanel(); return; } let m = nav.p ? nav.p.along : 0; const mine = nav.rt; walkT = setInterval(() => { if (!nav || nav.rt !== mine) return stopWalk(); m += 14; const a = N.pointAt(mine, m), b = N.pointAt(mine, m + 12); sim.ll = a; sim.dir = N.bearing(a, b); sim.min += .17; compass = sim.dir; track(); simBar(true); }, 260); goPanel(); }

/* ---------- location, voice ---------- */
function startGPS(ask) {
  if (watch != null || sim || PREVIEW || !navigator.geolocation) return;
  watch = navigator.geolocation.watchPosition(p => { const c = p.coords; pos = { ll: [c.latitude, c.longitude], acc: c.accuracy, t: Date.now(), dir: c.speed > .6 && c.heading != null && !isNaN(c.heading) ? c.heading : null }; onPos(); }, e => { if (e.code === 1) { navigator.geolocation.clearWatch(watch); watch = null; if (ask) toast('Location is off for this app. Turn it on in Settings, Privacy, Location Services.'); } }, { enableHighAccuracy: true, maximumAge: 4000, timeout: 30000 });
  if (ask && window.DeviceOrientationEvent) { const on = () => addEventListener('deviceorientation', e => { if (e.webkitCompassHeading != null) { compass = e.webkitCompassHeading; if (tab === 'go') drawMe(); } }); if (DeviceOrientationEvent.requestPermission) DeviceOrientationEvent.requestPermission().then(r => r === 'granted' && on()).catch(() => {}); else on(); }
}
let lastAuto = 0;
function onPos() {
  if (tab === 'go' || nav) track();
  const day = dayOf(now().date); if (!day || pos.acc > 90 || Date.now() - lastAuto < 5000) return; lastAuto = Date.now();
  const o = live(day), nx = E.run(day, TRIP, o).rows.find(x => !x.here); // walked in the door of the next stop
  if (nx && !nx.s.fix && (o.enroute || !o.at) && N.dist(pos.ll, nx.s.ll) < 60) { if (nav && nav.to.id === nx.id) nav = null; arrive(nx.id); toast('You are at ' + nx.s.n); }
}
let ac; function beep() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); [0, .22].forEach((d, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = i ? 880 : 660; g.gain.setValueAtTime(.0001, ac.currentTime + d); g.gain.exponentialRampToValueAtTime(.25, ac.currentTime + d + .02); g.gain.exponentialRampToValueAtTime(.0001, ac.currentTime + d + .2); o.connect(g).connect(ac.destination); o.start(ac.currentTime + d); o.stop(ac.currentTime + d + .22); }); } catch (e) {} }
function say(t) { if (!S.set.voice || !window.speechSynthesis) return; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; speechSynthesis.speak(u); } catch (e) {} }
async function awake(on) { try { if (on && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); } if (!on && wake) { await wake.release(); wake = null; } } catch (e) { wake = null; } }

/* ---------- TRIP ---------- */
function renderTrip() {
  const el = $('#v-trip'), top = el.scrollTop, act = document.activeElement; if (act && el.contains(act) && act.tagName === 'INPUT') return;
  el.innerHTML = '<div class="wrap" style="padding-top:calc(var(--safe-t) + 18px)"><h1 style="font-size:34px">Bookings</h1>' + TRIP.bookings.map(b => '<div class="tk"><div class="h"><span>' + ic(kIcon[b.k]) + esc(b.n) + '</span><span>' + esc(b.when) + '</span></div><div class="ab"><div><small>' + esc(b.a[0]) + '</small><b>' + esc(b.a[1]) + '</b></div><div><small>' + esc(b.b[0]) + '</small><b>' + esc(b.b[1]) + '</b></div></div><ul>' + b.rows.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul><div class="code"><label class="f" for="c-' + b.code + '">Confirmation code</label><input id="c-' + b.code + '" type="text" data-c="code" data-id="' + b.code + '" autocomplete="off" autocapitalize="characters" placeholder="Stays on this phone" value="' + esc(S.codes[b.code] || '') + '"></div></div>').join('') +
    '<div class="blk"><h2>Before you go</h2><div style="margin-top:12px">' + todoHTML() + '</div></div>' +
    '<div class="blk"><h2>Rehearse</h2><p class="mute">Run any day with a pretend clock and location. Your real plan is not touched.</p><button class="btn small soft" style="margin-top:12px" type="button" data-a="rehearse">Rehearse a day</button></div>' +
    (PREVIEW ? '' : '<div class="blk"><h2>No signal underground</h2><p class="mute">Save the planned walking routes to this phone so they draw without a connection. Takes about a minute on wifi.</p><button class="btn small soft" style="margin-top:12px" type="button" data-a="prefetch" id="pf">' + (S.set.saved ? 'Routes saved. Save again' : 'Save walking routes') + '</button></div>') +
    '<div class="blk"><h2>What leaves your phone</h2><p class="mute">' + (PREVIEW ? 'Nothing. This is the try-out copy.' : 'When you ask for walking directions, the start and end points go to a free OpenStreetMap routing server, and the map loads tiles for the area on screen. Your plan, codes and history stay on this phone.') + '</p></div>' +
    '<div class="blk"><div class="rowb"><button class="btn small soft" type="button" data-a="resetall">Put back the original plan</button>' + (PREVIEW ? '' : '<button class="btn small soft" type="button" data-a="lock">Lock this phone</button>') + '</div></div></div>'; el.scrollTop = top;
}
async function prefetch(btn) {
  const list = []; for (const d of S.days) { let prev = d.start; for (const s of [...d.stops, d.stay]) { if (!s || s.id === prev.id) continue; const l = E.leg(prev, s, TRIP); let a = prev.out || prev.ll; for (const g of l.segs || []) { if (g.w) { if (E.miles(a, g.w[1]) < 3) list.push([a, g.w[1], g.w[0]]); a = g.w[1]; } else if (g.r) a = g.to[1]; } if (s.pts) { let q = s.ll; for (const p of s.pts) { list.push([q, p[1], p[0]]); q = p[1]; } } prev = s; } }
  let ok = 0; btn.disabled = true; for (let i = 0; i < list.length; i++) { btn.textContent = 'Saving ' + (i + 1) + ' of ' + list.length; const had = (store.get('lz.rt') || {})[rkey(list[i][0], list[i][1])]; const r = await route(...list[i]); if (!r.crow) ok++; if (!had) await new Promise(z => setTimeout(z, 1150)); }
  btn.disabled = false; S.set.saved = ok === list.length; save(); btn.textContent = ok === list.length ? 'All ' + ok + ' routes saved' : ok + ' of ' + list.length + ' saved. Try again';
}

/* ---------- rehearsal ---------- */
function startSim() { const d = dayById(planDay) || S.days[0]; undo = []; sim = { date: d.date, min: 0, prog: {}, keep: JSON.stringify({ days: S.days, cut: S.cut, dismissed: S.dismissed }), ll: null }; simDay(d.id === 'tue' ? 15 * 60 + 40 : null); nav = null; tab = 'now'; render(); }
function simDay(t) { const d = dayOf(sim.date), r = E.run(d, TRIP); sim.min = t || r.rows[Math.min(1, r.rows.length - 1)].start + 5; sim.prog = {}; live(d); simPlace(); lastNudge = 'x'; }
function simPlace() { const d = dayOf(sim.date), p = sim.prog[sim.date], id = p && (p.at ? p.at.id : p.last), s = d.stops.find(x => x.id === id); sim.ll = s ? (p.at ? s.ll : s.out || s.ll) : d.start.ll; compass = null; }
function endSim() { stopWalk(); Object.assign(S, JSON.parse(sim.keep)); sim = null; nav = null; undo = []; compass = null; if (meM) { meM.remove(); meM = null; } tab = 'now'; render(); toast('Rehearsal over. Your real plan is unchanged.'); }
function simBar(light) {
  const el = $('#simbar'); el.hidden = !sim; if (!sim) return; const m = Math.round(sim.min);
  if (light && el.firstChild) { el.querySelector('output').textContent = E.clock(m); el.querySelector('input').value = m; return; }
  el.innerHTML = '<div class="t"><span>Rehearsing <select data-c="simday" aria-label="Day to rehearse">' + S.days.map(d => '<option value="' + d.date + '"' + (d.date === sim.date ? ' selected' : '') + '>' + d.name + '</option>').join('') + '</select></span><output>' + E.clock(m) + '</output><button type="button" data-a="endsim">Stop</button></div><input id="simt" type="range" min="420" max="1410" step="5" value="' + m + '" data-c="simt" aria-label="Pretend time">';
}

/* ---------- render ---------- */
function render() {
  const tabs = [['now', 'clock', 'Now'], ['plan', 'list', 'Plan'], ['go', 'navigation', 'Go'], ['trip', 'ticket', 'Trip']];
  $('#tabs').innerHTML = tabs.map(t => '<button type="button" data-a="tab" data-t="' + t[0] + '" ' + (tab === t[0] ? 'aria-current="page"' : '') + '>' + ic(t[1]) + t[2] + '</button>').join('');
  for (const t of tabs) $('#v-' + t[0]).hidden = tab !== t[0];
  ({ now: renderNow, plan: renderPlan, go: renderGo, trip: renderTrip })[tab](); simBar(); awake(tab === 'go' && !!nav && !sim);
}
function copyText(d) {
  const r = E.run(d, TRIP, {}), t = longDate(d) + '\n' + r.rows.map(x => E.clock(x.start) + '  ' + x.s.n + (x.s.a ? ' (' + x.s.a + ')' : '')).join('\n') + (r.back ? '\n' + E.clock(r.back.t) + '  Back at ' + r.back.n : '');
  const done = () => toast('Copied. Paste it in a text.');
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, () => sheet('<textarea style="width:100%;height:260px;font:inherit" readonly>' + esc(t) + '</textarea>', 'Copy this')); else done();
}
const moveTo = (d, id, to) => { const i = d.stops.findIndex(s => s.id === id), [s] = d.stops.splice(i, 1); s.t = null; d.stops.splice(Math.max(0, Math.min(d.stops.length, to)), 0, s); };

/* ---------- events ---------- */
const A = {
  tab: b => { tab = b.dataset.t; if (tab === 'go') startGPS(true); render(); },
  close: closeSheet,
  day: b => { planDay = b.dataset.d; $('#v-plan').scrollTop = 0; render(); },
  stop: b => stopSheet(b.dataset.id),
  fix: b => applyFix(+b.dataset.i),
  sug: b => doSug(b.dataset.id),
  nosug: b => { S.dismissed[b.dataset.id] = 1; save(); render(); },
  undo: doUndo,
  add: b => addSheet(b.dataset.d),
  pick: b => { const c = cand[+b.dataset.i]; insertStop(c.s, c.v); },
  hit: b => draftSheet(found[+b.dataset.i]),
  dk: b => { draft.k = b.dataset.v; drawDraft(); }, dd: b => { draft.dur = +b.dataset.v; draft.min = Math.min(10, draft.dur); drawDraft(); },
  dadd: () => insertStop(draft),
  addhere: () => { const h = here(); if (h) draftSheet({ n: 'Something we found', ll: h.ll }); else { startGPS(true); toast(PREVIEW ? 'Location works on your own site, not in this copy.' : 'Waiting for your location. Try again in a few seconds.'); } },
  addpin: () => { const d = addDay; closeSheet(); addDay = d; tab = 'go'; pinning = true; render(); pinning = true; goPanel(); map.setView(TRIP.wx[dayById(d).city], 14); },
  nopin: () => { pinning = false; goPanel(); },
  go: b => { const d = dayOf(now().date), o = live(d), from = o.at ? d.stops.find(s => s.id === o.at.id) : o.from, to = d.stops.find(s => s.id === b.dataset.id); depart(); startGPS(true); if (sim) sim.ll = from.out || from.ll; setNav(from, to); tab = 'go'; render(); },
  arrive: b => { closeSheet(); nav = null; const id = b.dataset.id; tab = tab === 'plan' ? 'plan' : 'now'; arrive(id); if (sim) { simPlace(); } },
  navto: b => { const id = b.dataset.id, d = S.days.find(x => x.stops.some(s => s.id === id)), i = d.stops.findIndex(s => s.id === id); closeSheet(); planDay = d.id; startGPS(true); setNav(i ? d.stops[i - 1] : d.start, d.stops[i]); tab = 'go'; render(); },
  tour: b => { const id = b.dataset.id, s = S.days.flatMap(d => d.stops).find(x => x.id === id); closeSheet(); startGPS(true); if (sim) sim.ll = s.ll; setTour(s); tab = 'go'; render(); },
  navstay: () => { const d = dayOf(now().date), o = live(d), from = o.at ? d.stops.find(s => s.id === o.at.id) : o.from; depart(); startGPS(true); setNav(from, d.stay); tab = 'go'; render(); },
  nextseg: () => nextSeg(), seg: b => { stopWalk(); nav.i = +b.dataset.i; seg(); }, walk: walkIt,
  center: () => { follow = true; startGPS(true); const h = here(); if (h) map.setView(h.ll, 17); mapBtns(); }, fit: () => { follow = false; fit(); mapBtns(); }, gps: () => startGPS(true),
  voice: () => { S.set.voice = !S.set.voice; save(); mapBtns(); say('Voice is on'); },
  found: () => { const d = dayOf(now().date); sheet('<p style="margin-top:10px">How long do you want?</p>' + chipset([15, 30, 45, 60, 90, 120], null, 'linger') + '<p class="mute" style="margin-top:16px">I will move everything after it and tell you if something no longer fits.</p>', 'We found something'); },
  linger: b => { const m = +b.dataset.v, d = dayOf(now().date), o = live(d), n = now().min; closeSheet(); mutate(E.span(m) + ' added', () => { if (o.at) { const s = d.stops.find(x => x.id === o.at.id); s.dur = Math.max(s.dur, Math.round(n - o.at.t)) + m; } else { const k = d.stops.findIndex(s => !o.done.has(s.id)), ll = (here() && !sim ? here().ll : o.from.ll), id = 'w' + Date.now().toString(36); d.stops.splice(k, 0, { id, n: 'Whatever you found', k: 'wander', t: null, dur: m, min: 5, keep: 1, ll }); const p = progFor(d.date); p.at = { id, t: n }; p.dep = null; } }); },
  where: () => { const d = dayOf(now().date); sheet('<p class="mute" style="margin-top:8px">Pick the stop you are at. Anything before it gets marked done.</p>' + d.stops.map(s => '<button class="pick" type="button" data-a="arrive" data-id="' + esc(s.id) + '"><b>' + esc(s.n) + '</b>' + ic('chevron-right') + '</button>').join(''), 'Where are you?'); },
  dur: b => { const id = b.dataset.id, v = +b.dataset.v; mutate('Updated', () => withStop(id, s => { s.dur = Math.max(5, Math.min(480, s.dur + v)); s.min = Math.min(s.min, s.dur); })); $('#toast').hidden = true; stopSheet(id); },
  notime: b => { mutate('No set time', () => withStop(b.dataset.id, s => { s.t = null; })); stopSheet(b.dataset.id); },
  keep: b => { mutate(E.keepWord[+b.dataset.v], () => withStop(b.dataset.id, s => { s.keep = +b.dataset.v; })); stopSheet(b.dataset.id); },
  mv: b => { const id = b.dataset.id; mutate('Moved', () => withStop(id, (s, d) => moveTo(d, id, d.stops.indexOf(s) + +b.dataset.v))); closeSheet(); },
  today: b => { const id = b.dataset.id, t = dayById(b.dataset.d); let ok = null; withStop(id, s => { ok = E.bestInsert(t, TRIP, s, live(t) || {}); }); if (!ok) return toast('It does not fit anywhere on ' + t.name + '.'); closeSheet(); mutate('Moved to ' + t.name + ', ' + E.clock(ok.start), () => { withStop(id, (s, d) => d.stops.splice(d.stops.indexOf(s), 1)); setDay(ok.day); }); },
  skip: b => { closeSheet(); const id = b.dataset.id; let n = ''; withStop(id, s => n = s.n); mutate(n + ' is off the plan', () => withStop(id, (s, d) => { keepCut([s]); d.stops.splice(d.stops.indexOf(s), 1); })); },
  swap: b => { const x = dayById(b.dataset.d), y = dayById(b.dataset.e); mutate('Swapped ' + x.name + ' and ' + y.name, () => { [x.stops, y.stops] = [y.stops, x.stops]; [x.title, y.title] = [y.title, x.title]; }); },
  copy: b => copyText(dayById(b.dataset.d)),
  reset: b => { const id = b.dataset.d, o = clone(TRIP.days.find(d => d.id === id)); mutate(o.name + ' is back to the original', () => { const ids = new Set(o.stops.map(s => s.id)); for (const d of S.days) if (d.id !== id) d.stops = d.stops.filter(s => !ids.has(s.id)); S.cut = S.cut.filter(c => !ids.has(c.id)); setDay(o); TRIP.suggest.forEach(s => { if (s.day === id) delete S.dismissed[s.id]; }); }); },
  resetall: () => { mutate('Original plan is back', () => { S.days = clone(TRIP.days); S.cut = []; S.dismissed = {}; }); },
  todo: b => { S.todo[b.dataset.id] = !S.todo[b.dataset.id]; save(); render(); },
  rehearse: startSim, endsim: endSim, prefetch: b => prefetch(b),
  lock: () => { store.del('lz.k'); location.reload(); }
};
document.addEventListener('click', e => { if (e.target.id === 'shade') return closeSheet(); const b = e.target.closest('[data-a]'); if (b && !b.disabled && A[b.dataset.a]) A[b.dataset.a](b); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
document.addEventListener('submit', e => { if (e.target.id === 'find') { e.preventDefault(); const q = $('#q').value.trim(); if (q) { $('#q').blur(); findPlace(q); } } });
document.addEventListener('input', e => {
  const c = e.target.dataset && e.target.dataset.c; if (!c) return;
  if (c === 'code') { S.codes[e.target.dataset.id] = e.target.value.trim(); save(); }
  if (c === 'dn') draft.n = e.target.value.trim() || 'New stop';
  if (c === 'simt') { const v = +e.target.value; if (v < sim.min - 1) { sim.min = v; sim.prog = {}; live(dayOf(sim.date)); simPlace(); nav = null; } else sim.min = v; lastNudge = 'x'; if (tab === 'now') renderNow(); else if (tab === 'plan') renderPlan(); simBar(true); }
});
document.addEventListener('change', e => {
  const c = e.target.dataset && e.target.dataset.c;
  if (c === 'aim' && e.target.value) { const [h, m] = e.target.value.split(':').map(Number), id = e.target.dataset.id; mutate('Set to ' + E.clock(h * 60 + m), () => withStop(id, s => { s.t = h * 60 + m; })); }
  if (c === 'simday') { sim.date = e.target.value; planDay = dayOf(sim.date).id; nav = null; simDay(null); render(); }
});
/* drag to reorder */
document.addEventListener('pointerdown', e => {
  const g = e.target.closest && e.target.closest('.grip'); if (!g) return; e.preventDefault();
  const li = g.closest('.stop'), day = dayById(planDay), id = g.dataset.id, sc = $('#v-plan'), y0 = e.clientY, s0 = sc.scrollTop, rows = [...document.querySelectorAll('.tl .stop')].filter(x => x !== li).map(x => { const r = x.getBoundingClientRect(); return { id: x.dataset.id, y: r.top + r.height / 2 + s0 }; });
  li.classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (x) {} let y = y0;
  const mv = ev => { y = ev.clientY; const b = sc.getBoundingClientRect(); if (y < b.top + 110) sc.scrollTop -= 9; if (y > b.bottom - 60) sc.scrollTop += 9; li.style.transform = 'translateY(' + (y - y0 + sc.scrollTop - s0) + 'px)'; };
  const end = ev => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end); li.classList.remove('drag'); li.style.transform = ''; if (Math.abs(y - y0 + sc.scrollTop - s0) < 24 || ev.type === 'pointercancel') return; const at = y + sc.scrollTop, below = rows.filter(r => r.y < at).pop(), list = day.stops.filter(s => s.id !== id), to = below ? list.findIndex(s => s.id === below.id) + 1 : 0; if (to !== day.stops.findIndex(s => s.id === id)) mutate('Moved', () => moveTo(day, id, to)); };
  g.addEventListener('pointermove', mv); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
});

/* ---------- weather ---------- */
async function weather() {
  const c = store.get('lz.wx'); if (c && Date.now() - c.t < 108e5) { wx = c.d; return; } if (c) wx = c.d; if (PREVIEW) return;
  try { const out = {}; for (const k in TRIP.wx) { const j = await getJSON('https://api.open-meteo.com/v1/forecast?latitude=' + TRIP.wx[k][0] + '&longitude=' + TRIP.wx[k][1] + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=16'); j.daily.time.forEach((d, i) => { const day = TRIP.days.find(x => x.date === d && x.city === k); if (day && j.daily.temperature_2m_max[i] != null) out[d] = { hi: Math.round(j.daily.temperature_2m_max[i]), lo: Math.round(j.daily.temperature_2m_min[i]), p: j.daily.precipitation_probability_max[i] || 0 }; }); } wx = out; store.set('lz.wx', { t: Date.now(), d: out }); render(); } catch (e) {}
}

/* ---------- unlock and start ---------- */
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
async function openTrip(raw) { const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(window.SEALED.iv) }, k, b64(window.SEALED.d)); return JSON.parse(new TextDecoder().decode(p)); }
async function derive(pass) { const m = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm(pass)), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(window.SEALED.s), iterations: window.SEALED.n }, m, 256)); }
function start(t) {
  TRIP = t; E.setGeo(t.geo); const s = store.get('lz.s'); S = s && s.days && s.v === 1 ? { ...fresh(), ...s } : fresh();
  $('#lock').hidden = true; $('#app').hidden = false; render(); weather();
  setInterval(() => { if (document.hidden) return; if (tab === 'now') renderNow(); else if (tab === 'plan' && $('#sheet').hidden && !document.querySelector('.drag')) renderPlan(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (tab !== 'trip') render(); weather(); } });
  if (!PREVIEW && dayOf(nyNow().date) && navigator.permissions && navigator.permissions.query) navigator.permissions.query({ name: 'geolocation' }).then(p => p.state === 'granted' && startGPS()).catch(() => {});
}
window.liaison = { get state() { return S; }, get sim() { return sim; }, get nav() { return nav; }, setPos: (la, lo) => { pos = { ll: [la, lo], acc: 8, t: Date.now() }; onPos(); } };
(async () => {
  if (window.TRIP) return start(window.TRIP);
  const k = store.get('lz.k'); if (k) try { return start(await openTrip(b64(k))); } catch (e) { store.del('lz.k'); }
  $('#lock').hidden = false;
  $('#lock').addEventListener('submit', async e => { e.preventDefault(); const m = $('#lockmsg'); m.textContent = 'Checking…'; try { const raw = await derive($('#pass').value), t = await openTrip(raw); store.set('lz.k', btoa(String.fromCharCode(...raw))); start(t); } catch (x) { m.textContent = window.crypto && crypto.subtle ? 'That is not it. Check the spelling and try again.' : 'This page has to be opened over https.'; } });
})();
if (!PREVIEW && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();

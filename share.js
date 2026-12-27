// Two phones, one plan. Every stop, idea and day is a cell with a time stamp, and the newest change to a cell wins on both phones,
// so both can change things at once, or with no signal, and still end up the same.
// Each phone leaves one scrambled note with a few free public relays (Nostr) and reads the other's. The key sits inside the locked plan.
(function (g) {
'use strict';
const H = {}, L = () => g.LIB || globalThis.LIB, STEP = 1024, REAL = 1e12, KIND = 30078; // stamps below REAL are the app's own plan, which every phone already has
const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, y) => { o[y] = x[y]; return o; }, {}) : x);
const eq = H.eq = (a, b) => a === b || canon(a) === canon(b), live = c => c && c[2] != null, copy = v => JSON.parse(JSON.stringify(v));
H.relays = ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://offchain.pub', 'wss://nostr.bitcoiner.social', 'wss://relay.nostr.net'];

/* ---------- the plan as cells ---------- */
// Order numbers for a list. Whatever is still in order keeps its number, so moving one stop changes one cell.
H.orders = (ids, was) => {
  const n = ids.length, v = ids.map(was), less = (a, b) => v[a] < v[b] || v[a] === v[b] && ids[a] < ids[b], tail = [], back = [];
  for (let i = 0; i < n; i++) { if (v[i] == null) continue; let lo = 0, hi = tail.length; while (lo < hi) { const m = lo + hi >> 1; if (less(tail[m], i)) lo = m + 1; else hi = m; } back[i] = lo ? tail[lo - 1] : -1; tail[lo] = i; }
  const keep = new Set(); for (let i = tail.length ? tail[tail.length - 1] : -1; i >= 0; i = back[i]) keep.add(i);
  const out = []; let prev = null;
  for (let i = 0; i < n;) {
    if (keep.has(i)) { out[i] = prev = v[i++]; continue; }
    let j = i; while (j < n && !keep.has(j)) j++;
    const k = j - i, a = prev == null ? (j < n ? v[j] - STEP * (k + 1) : 0) : prev, b = j < n ? v[j] : a + STEP * (k + 1), gap = (b - a) / (k + 1);
    if (!(gap > 1e-6)) return ids.map((_, q) => (q + 1) * STEP); // no room left between two: number the list again
    for (let q = 0; q < k; q++) out[i + q] = a + gap * (q + 1); prev = out[j - 1]; i = j;
  }
  return out;
};
/* w: {ideas, todo, pace, mine: {days, cut, off}, own: the same or null}. was: the cells from last time, for the order numbers. */
H.flat = (w, was = {}) => {
  const out = {}, list = (pre, all, val, same) => { // a place is on a plan once: a double is dropped
    const seen = new Set(), l = all.filter(s => !(pre + s.id in out) && !seen.has(s.id) && seen.add(s.id)), o = H.orders(l.map(s => s.id), id => { const c = was[pre + id]; return c && same(c) ? c.o : null; });
    l.forEach((s, i) => { out[pre + s.id] = val(s, o[i]); });
  };
  list('I|', w.ideas.filter(s => s.st !== 'look'), (s, o) => ({ o, s }), () => true); // one still being looked up is not ready to send
  for (const id in w.todo) if (w.todo[id]) out['T|' + id] = 1;
  out.P = w.pace;
  for (const p of ['mine', 'own']) { const q = w[p]; if (!q) continue; if (p === 'own') out['own|X'] = 1;
    for (const d of q.days) { const { stops, ...m } = d; out[p + '|D|' + d.id] = m; list(p + '|S|', stops, (s, o) => ({ d: d.id, o, s }), c => c.d === d.id); }
    list(p + '|C|', q.cut, (s, o) => ({ o, s }), () => true);
    for (const id in q.off) if (q.off[id]) out[p + '|O|' + id] = 1; }
  return out;
};
/* The other way round. Whatever did not change stays the very same object. */
H.build = (w, V) => {
  const keys = Object.keys(V), rows = pre => keys.filter(k => k.startsWith(pre)).sort((a, b) => V[a].o - V[b].o || (a < b ? -1 : 1)).map(k => V[k]);
  const old = l => { const m = new Map(l.map(s => [s.id, s])); return s => { const x = m.get(s.id); return x && eq(x, s) ? x : copy(s); }; };
  const io = old(w.ideas), n = { ideas: [...rows('I|').map(c => io(c.s)), ...w.ideas.filter(s => s.st === 'look')], todo: {}, pace: V.P == null ? w.pace : V.P };
  for (const k of keys) if (k.startsWith('T|')) n.todo[k.slice(2)] = true;
  for (const p of ['mine', 'own']) { const q = w[p]; if (!q) { n[p] = null; continue; }
    const so = old(q.days.flatMap(d => d.stops)), all = rows(p + '|S|'), off = {}; for (const k of keys) if (k.startsWith(p + '|O|')) off[k.slice(p.length + 3)] = 1;
    n[p] = { off, cut: rows(p + '|C|').map(c => old(q.cut)(c.s)), days: q.days.map(d => {
      const m = V[p + '|D|' + d.id] || d, stops = all.filter(c => c.d === d.id).map(c => so(c.s)), x = {};
      for (const k of Object.keys(d)) if (k === 'stops') x.stops = stops; else if (k in m) x[k] = eq(d[k], m[k]) ? d[k] : copy(m[k]); // same order of fields as before: the app compares days by their text
      for (const k of Object.keys(m)) if (!(k in x) && k !== 'stops') x[k] = copy(m[k]); return x; }) }; }
  return n;
};
H.alive = C => { const V = {}; for (const k in C) if (live(C[k])) V[k] = C[k][2]; return V; };

/* ---------- stamps ---------- */
/* Notes down what this phone changed since last time. sh: {c: cells {key: [time, phone, value]}, t: latest time seen}. base: the app's own plan.
   whole: a plan that was just sorted from scratch, sent as one piece so two of those never mix. low: older than any real change. */
H.capture = (sh, V, base, dev, o = {}) => {
  const C = sh.c; let n = 0, T = 0; const now = () => T || (T = o.low ? REAL + 1 : sh.t = Math.max(Date.now(), (sh.t || 0) + 1)), all = o.whole && o.whole + '|S|';
  for (const k in V) { const c = C[k], v = V[k], w = all && k.startsWith(all); if (!w && live(c) && eq(c[2], v) && (c[0] >= REAL || k in base && eq(base[k], v))) continue;
    if (!w && k in base && eq(base[k], v) && (!c || c[0] < REAL)) { C[k] = [1, '', copy(v)]; continue; } C[k] = [now(), dev, copy(v)]; n++; }
  for (const k in C) if (!(k in V) && live(C[k])) { if (C[k][0] < REAL && !(k in base)) delete C[k]; else { C[k] = [now(), dev]; n++; } }
  for (const k in base) if (!(k in V) && !(k in C)) { C[k] = [now(), dev]; n++; }
  if (all) for (const id of o.gone || []) if (!(all + id in V)) { C[all + id] = [now(), dev]; n++; }
  return n;
};
H.mine = C => { const out = {}; for (const k in C) if (C[k][0] >= REAL) out[k] = C[k]; return out; }; // what the other phone cannot know by itself
/* Takes in the other phone's cells. Returns what changed: [{k, was, is, by, t}]. */
H.merge = (sh, R) => {
  const C = sh.c, out = [];
  for (const k in R) { const r = R[k], c = C[k]; if (!Array.isArray(r) || !(r[0] >= REAL) || c && (c[0] > r[0] || c[0] === r[0] && c[1] >= r[1])) continue;
    const was = live(c) ? c[2] : undefined, is = live(r) ? r[2] : undefined; C[k] = is === undefined ? [r[0], r[1]] : [r[0], r[1], is]; sh.t = Math.max(sh.t || 0, r[0]); if (!(was === undefined && is === undefined) && !eq(was === undefined ? null : was, is === undefined ? null : is)) out.push({ k, was, is, by: r[1], t: r[0] }); }
  return out;
};

/* ---------- the scrambled note ---------- */
const enc = new TextEncoder(), hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join(''), join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), to64 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
H.keys = async secret => { const s = un64(secret), sk = L().sha256(join(s, enc.encode('sign'))), ak = L().sha256(join(s, enc.encode('lock'))); return { sk, pk: hex(L().pub(sk)), ak: await crypto.subtle.importKey('raw', ak, 'AES-GCM', false, ['encrypt', 'decrypt']) }; };
H.pack = async (doc, keys) => { const iv = crypto.getRandomValues(new Uint8Array(12)); return to64(join(iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.ak, L().deflate(enc.encode(JSON.stringify(doc))))))); };
H.unpack = async (t, keys) => { const b = un64(t); return JSON.parse(new TextDecoder().decode(L().inflate(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, keys.ak, b.slice(12)))))); };
H.note = (keys, dev, content, at, until) => { const tags = [['d', dev]]; if (until) tags.push(['expiration', String(until)]); const id = L().sha256(enc.encode(JSON.stringify([0, keys.pk, at, KIND, tags, content]))); return { id: hex(id), pubkey: keys.pk, created_at: at, kind: KIND, tags, content, sig: hex(L().sign(id, keys.sk)) }; };

/* ---------- the relays ---------- */
/* o: {pk, dev, relays, since(): only notes from then on, onNote(phone, note), onState({open, read, stored})}. Any one relay is enough; several cover for each other. */
H.net = o => {
  const R = (o.relays || H.relays).map(u => ({ u, ws: null, up: false, read: false, seen: 0, have: '', tries: 0, timer: 0, ask: 0 })), last = {}; let on = false, mine = null, beat = 0;
  const state = () => o.onState && o.onState({ open: R.filter(r => r.up).length, read: R.filter(r => r.read).length, stored: mine ? R.filter(r => r.have === mine.id).length : 0, note: mine && mine.id });
  const put = (r, x) => { try { r.ws.send(JSON.stringify(x)); } catch (e) {} }, ask = r => { const s = o.since ? o.since() : 0; r.ask = Date.now(); put(r, ['REQ', 'plan', { kinds: [KIND], authors: [o.pk], ...(s ? { since: s } : {}) }]); };
  const open = r => {
    if (!on || r.ws) return; let ws; try { ws = new WebSocket(r.u); } catch (e) { return; } r.ws = ws; r.read = false; const dead = setTimeout(() => ws.close(), 12000);
    ws.onopen = () => { clearTimeout(dead); r.up = true; r.tries = 0; ask(r); state(); };
    ws.onmessage = m => {
      if (r.ws !== ws) return; let d; try { d = JSON.parse(m.data); } catch (e) { return; }
      if (d[0] === 'EVENT' && d[2] && d[2].kind === KIND && d[2].pubkey === o.pk) { const n = d[2], who = ((n.tags || []).find(t => t[0] === 'd') || [])[1]; if (!who) return;
        if (who === o.dev) { r.seen = Math.max(r.seen, n.created_at); if (mine && n.id === mine.id) { r.have = n.id; state(); } return; }
        if (last[who] && (last[who].created_at > n.created_at || last[who].id === n.id)) return; last[who] = n; o.onNote(who, n); }
      else if (d[0] === 'EOSE') { r.read = true; r.ask = 0; if (mine && r.have !== mine.id && r.seen < mine.created_at) put(r, ['EVENT', mine]); state(); }
      else if (d[0] === 'OK' && mine && d[1] === mine.id) { if (d[2] || /^duplicate/.test(d[3] || '')) r.have = mine.id; state(); }
    };
    ws.onclose = () => { clearTimeout(dead); if (r.ws !== ws) return; r.ws = null; r.up = r.read = false; r.ask = 0; state(); if (on) { clearTimeout(r.timer); r.timer = setTimeout(() => open(r), Math.min(60000, 1500 * 2 ** r.tries++)); } };
  };
  const shut = r => { clearTimeout(r.timer); const w = r.ws; r.ws = null; r.up = r.read = false; r.ask = 0; if (w) try { w.close(); } catch (e) {} };
  // A phone that was asleep or changed networks can hold a line that looks open and is dead: ask again now and then, and hang up if nobody answers.
  const pulse = () => { for (const r of R) { if (r.up && r.ask && Date.now() - r.ask > 9000) { shut(r); r.tries = 0; open(r); } else if (r.up) ask(r); else if (!r.ws) open(r); } };
  return {
    start() { on = true; R.forEach(open); clearInterval(beat); beat = setInterval(pulse, 45000); }, again() { on = true; R.forEach(shut); R.forEach(r => { r.tries = 0; open(r); }); clearInterval(beat); beat = setInterval(pulse, 45000); state(); },
    stop() { on = false; clearInterval(beat); R.forEach(shut); state(); }, send(n) { mine = n; for (const r of R) if (r.up) put(r, ['EVENT', n]); state(); }, get on() { return on; }, get answered() { return R.filter(r => r.read).length; }, get tried() { return R.length; },
  };
};
/* Do enough relays pick up? For the phone check. */
H.reach = (want, list) => new Promise((ok, no) => { let up = 0, left = 0; const l = list || H.relays, w = [], end = () => { clearTimeout(t); w.forEach(x => { try { x.close(); } catch (e) {} }); }, t = setTimeout(() => { end(); no(new Error('time')); }, 10000); left = l.length; for (const u of l) { const x = new WebSocket(u); w.push(x); x.onopen = () => { if (++up === want) { end(); ok(up); } }; x.onerror = () => { if (--left < want - up) { end(); no(new Error('none')); } }; } });
g.Share = H;
if (typeof module !== 'undefined') module.exports = H;
})(typeof window !== 'undefined' ? window : globalThis);

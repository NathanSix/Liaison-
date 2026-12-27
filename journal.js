// Photos live in the phone's own database. Nothing here is ever sent anywhere.
(function (g) {
'use strict';
const J = {}; let db = null, urls = new Map();
const open = () => db || (db = new Promise((ok, no) => { const r = indexedDB.open('liaison', 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore('ph', { keyPath: 'id' }); s.createIndex('stop', 'stop'); s.createIndex('day', 'day'); }; r.onsuccess = () => ok(r.result); r.onerror = () => { db = null; no(r.error); }; }));
const tx = async (mode, f) => { const d = await open(); return new Promise((ok, no) => { const t = d.transaction('ph', mode), q = f(t.objectStore('ph')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
/* When a photo was taken, read from the camera data inside the file. Returns {date:'YYYY-MM-DD', min} or null. */
J.taken = async file => {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer()); if (v.getUint16(0) !== 0xFFD8) return null;
    for (let p = 2; p < v.byteLength - 10;) {
      const mk = v.getUint16(p), len = v.getUint16(p + 2);
      if (mk === 0xFFE1 && v.getUint32(p + 4) === 0x45786966) {
        const b = p + 10, le = v.getUint16(b) === 0x4949, u2 = o => v.getUint16(b + o, le), u4 = o => v.getUint32(b + o, le);
        const find = (o, tag) => { const n = u2(o); for (let i = 0; i < n; i++) if (u2(o + 2 + i * 12) === tag) return o + 2 + i * 12; return 0; };
        const ifd = u4(4), ex = find(ifd, 0x8769), e = ex ? find(u4(ex + 8), 0x9003) : 0, at = e ? u4(e + 8) : (x => x ? u4(x + 8) : 0)(find(ifd, 0x0132)); if (!at) return null;
        let s = ''; for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(b + at + i));
        const m = s.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d)/); return m ? { date: m[1] + '-' + m[2] + '-' + m[3], min: +m[4] * 60 + +m[5] } : null;
      }
      if ((mk & 0xFF00) !== 0xFF00 || mk === 0xFFDA) return null; p += 2 + len;
    }
  } catch (e) {} return null;
};
const load = file => new Promise((ok, no) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); no(new Error('That file is not a photo this phone can open.')); }; i.src = u; });
const shrink = (img, max, q) => { const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return new Promise((ok, no) => c.toBlob(b => b ? ok({ b, w: c.width, h: c.height }) : no(new Error('Could not save that photo.')), 'image/jpeg', q)); };
J.add = async (file, stop, day) => {
  const when = await J.taken(file), img = await load(file), full = await shrink(img, 1800, .84), th = await shrink(img, 420, .8), id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const rec = { id, stop, day, t: when, n: Date.now(), w: full.w, h: full.h, full: await full.b.arrayBuffer(), th: await th.b.arrayBuffer() };
  await tx('readwrite', s => s.put(rec)); urls.set(id, URL.createObjectURL(th.b)); return { id, stop, day, t: when, n: rec.n, w: rec.w, h: rec.h };
};
/* Everything except the picture data itself, oldest first. */
J.all = async () => { const o = []; const d = await open(); await new Promise((ok, no) => { const r = d.transaction('ph').objectStore('ph').openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(); const { full, th, ...m } = c.value; o.push(m); if (!urls.has(m.id)) urls.set(m.id, URL.createObjectURL(new Blob([th], { type: 'image/jpeg' }))); c.continue(); }; r.onerror = () => no(r.error); }); return o.sort((a, b) => (a.t && b.t ? a.t.min - b.t.min : 0) || a.n - b.n); };
J.thumb = id => urls.get(id) || '';
J.full = async id => { const r = await tx('readonly', s => s.get(id)); return r && new Blob([r.full], { type: 'image/jpeg' }); };
J.move = async (id, stop, day) => { const r = await tx('readonly', s => s.get(id)); if (r) { r.stop = stop; r.day = day; await tx('readwrite', s => s.put(r)); } };
J.del = async id => { await tx('readwrite', s => s.delete(id)); const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id); } };
J.ok = () => !!g.indexedDB;
g.Journal = J;
})(window);

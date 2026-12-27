// Keeps the app, the plan and any map pictures you have already seen on the phone, so it opens without a signal.
const V='liaison-8793fc56',T='liaison-tiles',F=["index.html","app.css","transit.js","engine.js","plan.js","nav.js","live.js","journal.js","lib.js","share.js","app.js","leaflet.js","leaflet.css","icons.js","tiles.js","sealed.js","manifest.webmanifest","home-180.png"];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!==T).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
const tile=async q=>{const c=await caches.open(T),h=await c.match(q);if(h)return h;const r=await fetch(q);if(r.ok||r.type==='opaque'){c.put(q,r.clone());c.keys().then(k=>{if(k.length>1800)k.slice(0,250).forEach(x=>c.delete(x))})}return r};
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET')return;
 if(u.hostname==='tile.openstreetmap.org')return e.respondWith(tile(e.request));
 if(u.origin!==location.origin||!u.href.startsWith(self.registration.scope))return;
 const p=u.href.slice(self.registration.scope.length).split(/[?#]/)[0]||'index.html';if(!F.includes(p))return;
 e.respondWith(caches.open(V).then(c=>c.match(p)).then(r=>r||fetch(e.request)));
});

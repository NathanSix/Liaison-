// Keeps the app, the plan and any map tiles you have already seen available without a signal.
const V='liaison-ac5c2d39',T='liaison-tiles',F=["./","index.html","app.css","engine.js","nav.js","app.js","leaflet.js","leaflet.css","icons.js","overpass.woff2","sealed.js","manifest.webmanifest","icon-180.png"];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!==T).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET')return;
 if(u.hostname==='tile.openstreetmap.org'){e.respondWith(caches.open(T).then(async c=>{const h=await c.match(e.request);if(h)return h;const r=await fetch(e.request);if(r.ok||r.type==='opaque'){c.put(e.request,r.clone());c.keys().then(k=>{if(k.length>1500)k.slice(0,200).forEach(x=>c.delete(x))})}return r}));return}
 if(u.origin===location.origin)e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();caches.open(V).then(c=>c.put(e.request,k))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('index.html'))));
});

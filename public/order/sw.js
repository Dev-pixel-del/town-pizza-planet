/* TPP_RELEASE_V1218 — public shell only, no private API caching */
const CACHE='tpp-customer-release1218-customerflow141-v154';
const SHELL=["/order/","/order/manifest.webmanifest","/order/styles.css?v=release1218","/order/premium.css?v=v148","/order/app.js?v=v154","/order/logo.jpg","/order/icons/icon-192.png","/order/icons/icon-512.png","/order/customer-flow-v141.js?v=customerflow141","/order/customer-flow-v141.css?v=customerflow141"];
const ASSETS=new Set(SHELL.filter(p=>p!=='/order/'));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('tpp-customer-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);if(req.method!=='GET'||u.origin!==self.location.origin)return;
 const key=u.pathname+u.search;
 if(req.mode==='navigate'&&(u.pathname==='/order/'||u.pathname==='/order')){event.respondWith(fetch(req).catch(()=>caches.open(CACHE).then(c=>c.match('/order/')).then(r=>r||new Response('Offline. Reconnect to order.',{status:503}))));return;}
 if(!ASSETS.has(key))return;
 event.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(req);if(hit)return hit;const r=await fetch(req);if(r.ok)try{await c.put(req,r.clone());}catch{}return r;}));
});

'use strict';
const CACHE='mi-grupo-shell-v1';
const ASSETS=['./','./index.html','./style.css?v=1','./app.js?v=1','./config.js?v=1','./manifest.json','./icon-192.png','./icon-512.png','./privacidad.html'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mi-grupo-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url),origin=new URL(self.registration.scope);
 if(event.request.method!=='GET'||url.origin!==origin.origin||!url.pathname.startsWith(origin.pathname))return;
 const allow=ASSETS.some(asset=>new URL(asset,origin).href===url.href);
 if(!allow&&event.request.mode!=='navigate')return;
 event.respondWith(fetch(event.request).then(response=>{if(response.ok&&allow){const copy=response.clone();caches.open(CACHE).then(c=>c.put(event.request,copy)).catch(()=>{})}return response}).catch(async()=>await caches.match(event.request)|| (event.request.mode==='navigate'?await caches.match('./index.html'):Response.error())));
});

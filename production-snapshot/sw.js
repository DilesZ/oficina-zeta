const CACHE='oficina-zeta-v22';
const ARCHIVOS=['.','index.html','ui.css','ui.js','oficina.js','anime.js','anime-modelo.js','vrm-modelo.js','identidad-vrm.js','toon.js','post.js','datos.js','cuenta-atras.js','tokens.js','social.js','social.css','departamentos.js','departamentos.css','estado.json','manifest.webmanifest','icono.svg','icono-192.png','icono-512.png','icono-maskable.png','lib/three.module.min.js','lib/three.core.min.js','lib/GLTFLoader.js','lib/BufferGeometryUtils.js','lib/SkeletonUtils.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(ARCHIVOS.map(a=>c.add(a)))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;const u=new URL(e.request.url);if(u.origin!==location.origin)return;
 if(u.pathname.endsWith('estado.json') || u.pathname.startsWith('/api/')){e.respondWith(fetch(e.request).then(r=>{const cl=r.clone();caches.open(CACHE).then(c=>c.put(e.request,cl));return r;}).catch(()=>caches.match(e.request)));return;}
 e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(resp=>{const cl=resp.clone();caches.open(CACHE).then(c=>c.put(e.request,cl));return resp;})));});

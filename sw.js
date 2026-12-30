const version='muse-pages-embedded-v4',assets=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'].map(p=>new URL(p,self.registration.scope).href);
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('muse-pages-')&&k!==version).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||!assets.includes(e.request.url))return;
 e.respondWith(fetch(e.request,{cache:"no-cache"}).then(async r=>{if(r.ok)try{await (await caches.open(version)).put(e.request,r.clone())}catch{}return r}).catch(()=>caches.match(e.request)))});

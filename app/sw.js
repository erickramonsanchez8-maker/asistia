const CACHE_NAME='asistia-mobile-20261218-1';
const APP='/asistia/app/';
const PRECACHE=[
  APP,
  APP+'index.html',
  APP+'style.css',
  APP+'compliance.css',
  APP+'face-scanner.css',
  APP+'face-scanner.js',
  APP+'core.js',
  APP+'compliance-core.js',
  APP+'app.js',
  APP+'compliance-ui.js',
  APP+'manifest.webmanifest',
];
const OPTIONAL_PRECACHE=[
  'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js'
];
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE_NAME).then(async cache=>{
    await cache.addAll(PRECACHE);
    // The facial engine is cross-origin and optional: cache it when online, but never let a CDN outage block the PWA shell.
    await Promise.all(OPTIONAL_PRECACHE.map(url=>cache.add(url).catch(()=>null)));
    await self.skipWaiting();
  }));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('asistia-mobile-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  const local=url.origin===self.location.origin&&url.pathname.startsWith(APP);
  const faceCdn=url.hostname==='cdn.jsdelivr.net';
  if(!local&&!faceCdn)return;
  event.respondWith(caches.match(req,{ignoreSearch:true}).then(cached=>{
    if(cached)return cached;
    return fetch(req).then(response=>{
      if(response&&(response.ok||response.type==='opaque')){
        const copy=response.clone();
        caches.open(CACHE_NAME).then(cache=>cache.put(req,copy)).catch(()=>{});
      }
      return response;
    }).catch(error=>{
      if(req.mode==='navigate')return caches.match(APP+'index.html',{ignoreSearch:true});
      throw error;
    });
  }));
});

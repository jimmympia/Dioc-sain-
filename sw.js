const VERSION='examen-anonyme-static-v2';
const STATIC=['/','/index.html','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(VERSION).then(cache=>cache.addAll(STATIC)));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==VERSION).map(key=>caches.delete(key)))));self.clients.claim()});
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  // Ne jamais mettre en cache les API : elles contiennent des données personnelles et des notes.
  if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  event.respondWith(caches.open(VERSION).then(async cache=>{
    try{const response=await fetch(request);if(response.ok)cache.put(request,response.clone());return response;}
    catch(error){return (await cache.match(request))||(await cache.match('/index.html'));}
  }));
});

const CACHE='medstock-alert-v14-watch-tour';
const CORE_FILES=['./','./index.html','./manifest.webmanifest','./icon.svg','./native-bridge.js'];
const OPTIONAL_OFFLINE_FILES=[
  './media/medstock-app-tour.mp4',
  './media/medstock-app-tour-poster.png',
  './media/medstock-app-tour-captions.vtt',
  './media/medstock-app-tour-chapters.json'
];

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await cache.addAll(CORE_FILES);
    // The video is an optional feature. Its absence must never prevent the
    // application shell from installing or working offline.
    await Promise.allSettled(OPTIONAL_OFFLINE_FILES.map(file=>cache.add(file)));
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;

  const url=new URL(request.url);
  if(url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;

  // Keep app navigation fresh after updates, but fall back to the cached shell offline.
  if(request.mode==='navigate'||url.pathname.endsWith('.html')){
    event.respondWith(
      fetch(request)
        .then(response=>{
          if(response&&response.ok){
            const copy=response.clone();
            caches.open(CACHE).then(cache=>cache.put(request,copy));
          }
          return response;
        })
        .catch(()=>caches.match(request).then(cached=>cached||caches.match('./index.html')))
    );
    return;
  }

  // Static app files, including the Watch Tour, use cache-first delivery.
  event.respondWith(
    caches.match(request)
      .then(cached=>cached||fetch(request).then(response=>{
        if(response&&response.ok){
          const copy=response.clone();
          caches.open(CACHE).then(cache=>cache.put(request,copy));
        }
        return response;
      }))
  );
});

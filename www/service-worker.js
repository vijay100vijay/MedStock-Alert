const CACHE='medstock-alert-v12';
const FILES=['./','./index.html','./manifest.webmanifest','./icon.svg','./native-bridge.js','./vendor/supabase.js','./vendor/xlsx.full.min.js','./media/medstock-app-tour.mp4','./media/medstock-app-tour-poster.png'];

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)));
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

  // Static app files use cache-first delivery for fast, reliable offline startup.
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

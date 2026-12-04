const cacheName='pedal-studio-v10';
const root=new URL('./',self.location.href);
const assets=['./','style.css?v=10','app.mjs?v=10','protocol.mjs?v=10','usb.mjs?v=10','parameters.mjs?v=10','library.mjs?v=10','midi.mjs?v=10','chocolate.mjs?v=10','backup.mjs?v=10','monitor.mjs?v=10','manifest.webmanifest','icon-192.png','icon-512.png'];
const urls=new Set(assets.map(path=>new URL(path,root).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await Promise.all([...urls].map(async url=>{
    const response=await fetch(url,{cache:'reload'});
    if(!response.ok||response.redirected) throw Error('Recurso offline indisponível');
    await cache.put(url,response);
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key.startsWith('pedal-studio-')&&key!==cacheName) await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==root.origin) return;
  if(event.request.mode==='navigate'&&(url.pathname===root.pathname||url.pathname===root.pathname+'index.html')){
    event.respondWith(fetch(event.request).catch(async()=>await caches.match(root.href)||Response.error()));
  }else if(urls.has(url.href)){
    event.respondWith(caches.match(url.href).then(response=>response||fetch(event.request)));
  }
});

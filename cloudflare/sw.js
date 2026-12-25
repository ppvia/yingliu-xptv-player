// Service worker: keeps the page shell, scripts and covers on the device so a
// repeat visit starts without waiting for the network. API calls that return
// data or signed URLs are never handled here.
const VERSION='__VERSION__';
const SHELL='yl-shell-'+VERSION;
const IMAGES='yl-covers-v1';
const PRECACHE=__PRECACHE__;
const IMAGE_LIMIT=500;

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(SHELL).then(cache=>Promise.all(PRECACHE.map(path=>
    fetch(path,{cache:'reload',credentials:'same-origin'}).then(response=>{if(response.ok)return cache.put(path,response);}).catch(()=>{})
  ))));
});
// Old caches go only when this worker takes over, i.e. after every tab that
// was running the previous build has closed and can no longer ask for its files.
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('yl-shell-')&&key!==SHELL).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});

async function trim(cache){
  const keys=await cache.keys();
  for(const key of keys.slice(0,Math.max(0,keys.length-IMAGE_LIMIT)))await cache.delete(key);
}
async function cacheFirst(request,cacheName,limit){
  const hit=await caches.match(request);if(hit)return hit;
  const response=await fetch(request);
  if(response.ok&&response.status===200){
    const copy=response.clone();
    caches.open(cacheName).then(async cache=>{await cache.put(request,copy);if(limit&&Math.random()<.05)await trim(cache);}).catch(()=>{});
  }
  return response;
}
// Show the stored shell at once and fetch a newer one in the background. If
// the site was redeployed since the stored copy, tell the page so it can
// reload into the new version instead of showing the old one for a whole visit.
async function shell(event){
  const cache=await caches.open(SHELL);
  const hit=await caches.match('/');
  const before=hit?await hit.clone().text():'';
  const update=fetch('/',{credentials:'same-origin'}).then(async response=>{
    if(!response.ok||!(response.headers.get('content-type')||'').includes('text/html'))return response;
    const text=await response.clone().text();
    await cache.put('/',response.clone());
    if(before&&text!==before&&event.resultingClientId){const client=await self.clients.get(event.resultingClientId);client?.postMessage('yl-update');}
    return response;
  });
  if(hit){event.waitUntil(update.catch(()=>{}));return hit;}
  return update.catch(()=>fetch(event.request));
}
self.addEventListener('fetch',event=>{
  const request=event.request;if(request.method!=='GET')return;
  const url=new URL(request.url);if(url.origin!==self.location.origin)return;
  if(request.mode==='navigate'){if(!url.pathname.startsWith('/api/'))event.respondWith(shell(event));return;}
  if(url.pathname.startsWith('/assets/'))event.respondWith(cacheFirst(request,SHELL));
  else if(url.pathname==='/api/image')event.respondWith(cacheFirst(request,IMAGES,true));
});

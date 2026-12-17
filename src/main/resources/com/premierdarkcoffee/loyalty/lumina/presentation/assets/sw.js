// Cache only the public connection screen. Never store a visited URL or replay a submission.
const prefix='lumina-offline-';
const cacheName=prefix+'5.0.0-1';
const fallback='/offline';
const resources=[fallback,'/assets/offline.css','/assets/lumina-192.png'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    const entries=await Promise.all(resources.map(async path=>{
      const response=await fetch(path,{cache:'no-store',credentials:'omit',redirect:'error'});
      if(!response.ok||response.type!=='basic')throw new Error('No se pudo preparar la pantalla de conexión.');
      return [path,response];
    }));
    await Promise.all(entries.map(([path,response])=>cache.put(path,response)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  const navigate=request.mode==='navigate'&&request.destination==='document';
  if(!navigate&&(url.search||!resources.includes(url.pathname)))return;
  event.respondWith(fetch(request).catch(async()=>{
    const backup=await caches.match(navigate?fallback:url.pathname,{cacheName});
    return backup||Response.error();
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const href=new URL('/notifications',self.location.origin).href;
  event.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:'window'});
    const current=pages.find(page=>page.url===href);
    if(current)return current.focus();
    return self.clients.openWindow(href);
  })());
});

// Cache only the public connection screen. Never store a visited URL or replay a submission.
const prefix='lumina-offline-';
const cacheName=prefix+'6.0.0-1';
const fallback='/offline';
const resources=[fallback,'/assets/offline.css','/assets/offline.js','/assets/lumina-192.png'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    for(const path of resources){
      const response=await fetch(path,{cache:'no-store',credentials:'omit',redirect:'error'});
      if(!response.ok||response.type!=='basic')throw new Error('No se pudo preparar la pantalla de conexión.');
      await cache.put(path,response);
    }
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
  // These two resources belong only to the already verified fallback page.
  // A captive network must not delay the instructions for reconnecting.
  if(!navigate&&['/assets/offline.css','/assets/offline.js'].includes(url.pathname)){
    event.respondWith(caches.match(url.pathname,{cacheName}).catch(()=>null).then(saved=>saved||fetch(request)));
    return;
  }
  event.respondWith(fetch(request).catch(async()=>{
    const backup=await caches.match(navigate?fallback:url.pathname,{cacheName});
    return backup||Response.error();
  }));
});
self.addEventListener('push',event=>{
  let ref;
  try{ref=event.data?.json()?.ref;}catch{}
  event.waitUntil(self.registration.showNotification('Lúmina Digital',{
    body:'Tienes novedades. Abre la campana para revisarlas.',tag:'lumina-updates',icon:'/assets/lumina-192.png',
    data:{ref:typeof ref==='string'&&/^[0-9a-f]{64}$/.test(ref)?ref:null},
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const ref=event.notification.data?.ref;
  const path=typeof ref==='string'&&/^[0-9a-f]{64}$/.test(ref)?'/notifications/open?ref='+ref:'/notifications';
  const href=new URL(path,self.location.origin).href;
  event.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:'window'});
    const current=pages.find(page=>page.url===href);
    if(current)return current.focus();
    return self.clients.openWindow(href);
  })());
});

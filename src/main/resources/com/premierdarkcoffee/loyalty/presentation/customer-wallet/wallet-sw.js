'use strict';
// The service worker never stores cards, sign-in requests, codes or images from a business.
const prefix='lumina-customer-offline-';
const version=prefix+'10.0.0-1';
const fallback='/app/offline';
const files=[fallback,'/app/offline.css','/app/offline.js','/app/icon-192.png'];
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version);
    await Promise.all(files.map(async path=>{
      const response=await fetch(path,{credentials:'omit',cache:'no-store',redirect:'error'});
      if(!response.ok||response.type!=='basic')throw new Error('No se pudo preparar la pantalla de conexión.');
      await cache.put(path,response);
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
// Only bound public app navigation. Leave registration and recovery links untouched.
async function openApp(request){
  // Do not put a disk lookup on the critical path of a successful visit.
  const backup=caches.match(fallback,{cacheName:version}).catch(()=>null);
  const controller=new AbortController();
  let pending=true;
  const timer=setTimeout(async()=>{
    if(await backup&&pending)controller.abort();
  },9000);
  try{
    const response=await fetch(request,{signal:controller.signal});
    return [408,502,503,504].includes(response.status)?(await backup)||response:response;
  }catch(error){
    const saved=await backup;
    if(!saved)throw error;
    return saved;
  }finally{pending=false;clearTimeout(timer);}
}
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin)return;
  if(event.request.mode==='navigate'&&(/^\/app(?:\/(?:install|add|offline))?$/.test(url.pathname)||/^\/join\/[a-z0-9-]+$/.test(url.pathname))){
    const safe=!url.search&&['/app','/app/install','/app/add'].includes(url.pathname);
    event.respondWith(safe?openApp(event.request):fetch(event.request).catch(()=>caches.match(fallback,{cacheName:version})));
  }else if((!url.search&&files.includes(url.pathname))||(url.pathname==='/app/offline.js'&&url.search==='?boot=1')){
    event.respondWith(caches.open(version).then(async cache=>(await cache.match(url.pathname))||fetch(event.request)));
  }
});
self.addEventListener('push',event=>{
  // Keep even the lock screen generic. Never navigate to a URL supplied by a push.
  event.waitUntil(self.registration.showNotification('Lúmina Wallet',{
    body:'Tienes novedades. Abre tu Wallet para verlas.',tag:'lumina-wallet-news',icon:'/app/icon-192.png'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL('/app#news',self.location.origin).href;
  event.waitUntil((async()=>{
    const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of list){
      const url=new URL(client.url);
      if(url.origin===self.location.origin&&url.pathname==='/app'){
        await client.focus();
        client.postMessage({type:'open-news'});
        return;
      }
    }
    return self.clients.openWindow(target);
  })());
});

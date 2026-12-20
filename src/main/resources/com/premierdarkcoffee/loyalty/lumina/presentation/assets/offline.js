'use strict';
// This document is public. Read only display preferences, never the requested URL
// or any account data. Reconnecting should not navigate or resubmit a form.
(()=>{
  const root=document.documentElement;
  const dark=matchMedia('(prefers-color-scheme: dark)');
  const solid=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const bar=document.querySelector('meta[name="theme-color"]');
  function paint(){
    let color,finish;
    try{color=localStorage.getItem('lumina.appearance');finish=localStorage.getItem('lumina.finish');}catch{}
    const night=color==='dark'||(color!=='light'&&dark.matches);
    root.dataset.appearance=night?'dark':'light';
    root.dataset.material=solid.matches?'solid':['solid','tinted'].includes(finish)?finish:'glass';
    if(bar)bar.content=night?'#0c1423':'#eef3fa';
  }
  paint();
  for(const query of [dark,solid])query.addEventListener?.('change',paint);
  addEventListener('storage',paint);
  function start(){
    const title=document.querySelector('h1');
    const status=document.querySelector('[data-signal]');
    if(!status)return;
    // Some browsers report "online" even while serving this fallback. Verify
    // the public, uncached manifest without cookies, referrer or private URLs.
    const delays=[1500,4500,12000];
    let timer,probe,attempt=0;
    function update(connected){
      if(title)title.textContent=connected?'Señal recuperada':'Sin conexión';
      status.textContent=connected?'Lúmina volvió a responder. Ya puedes abrir la página que elegiste.':
        'Comprueba tu conexión a internet y vuelve a intentarlo.';
      status.dataset.online=String(connected);
    }
    function stop(){
      clearTimeout(timer);
      probe?.abort();
      probe=null;
    }
    function schedule(){
      if(document.hidden||navigator.onLine===false||attempt>=delays.length)return;
      timer=setTimeout(check,delays[attempt++]);
    }
    async function check(){
      if(document.hidden||probe||navigator.onLine===false)return;
      const active=probe=new AbortController();
      const deadline=setTimeout(()=>active.abort(),4000);
      let ready=false;
      try{
        const res=await fetch('/manifest.webmanifest',{credentials:'omit',cache:'no-store',
          referrerPolicy:'no-referrer',redirect:'error',signal:active.signal});
        ready=res.ok&&res.headers.get('content-type')?.startsWith('application/manifest+json')&&
          (await res.json()).start_url==='/home';
      }catch{/* Leave both links available. */}
      finally{clearTimeout(deadline);}
      if(probe!==active)return;
      probe=null;
      if(ready&&!active.signal.aborted)update(true);
      else {update(false);schedule();}
    }
    function resume(){
      stop();
      attempt=0;
      if(navigator.onLine===false)update(false);
      else check();
    }
    if(navigator.onLine===false)update(false);
    else schedule();
    addEventListener('online',resume);
    addEventListener('offline',()=>{stop();update(false);});
    addEventListener('pagehide',stop);
    addEventListener('pageshow',event=>{if(event.persisted){paint();resume();}});
    document.addEventListener('visibilitychange',()=>document.hidden?stop():resume());
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();

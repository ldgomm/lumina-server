'use strict';
(()=>{
  // Paint the saved palette during a slow start or on the offline page.
  if(!document.documentElement.hasAttribute('data-appearance')){
    let palette,finish;
    try{palette=localStorage.getItem('lumina.appearance');finish=localStorage.getItem('lumina.finish');}catch{}
    const opaque=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
    document.documentElement.dataset.material=opaque.matches?'solid':['solid','tinted'].includes(finish)?finish:'glass';
    const dark=palette==='dark'||palette!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.appearance=dark?'dark':'light';
    for(const meta of document.querySelectorAll('meta[name="theme-color"]'))meta.content=dark?'#091327':'#f1f5fb';
  }
  // A cached, independent script can still help if one of the app scripts never loads.
  if(document.currentScript?.hasAttribute('data-start')){
    if(history.state?.walletRetry)history.replaceState(null,'');
    const show=()=>{
      const box=document.getElementById('wallet-delay');
      if(!box)return;
      box.hidden=false;
      box.querySelector('button').onclick=()=>location.reload();
      addEventListener('online',()=>{if(box.isConnected&&!document.hidden)location.reload();},{once:true});
    };
    setTimeout(show,8000);
    return;
  }
  const button=document.querySelector('button'),status=document.getElementById('status');
  const safe=!location.search&&['/app','/app/install','/app/add'].includes(location.pathname)&&
    !new URLSearchParams(location.hash.slice(1)).has('restore');
  let timer,loading=false,attempt=0,probe;
  function retry(auto){
    if(loading)return;
    if(auto){
      // Only retry this navigation once, including when the server fails immediately after a probe.
      try{history.replaceState({walletRetry:true},'');}catch{return;}
    }
    loading=true;
    clearTimeout(timer);probe?.abort();
    status.textContent='Abriendo tu Wallet…';
    button.disabled=true;
    if(location.pathname==='/app/offline')location.replace('/app');
    else location.reload();
  }
  button.addEventListener('click',()=>retry(false));
  // Registration and recovery URLs can contain one-use instructions. Never follow them automatically.
  if(!safe){
    if(location.pathname.startsWith('/join/'))status.textContent='Cuando tengas conexión, vuelve a abrir el registro con el botón de abajo.';
    return;
  }
  const delays=[2000,6000,15000];
  function schedule(immediate=false){
    clearTimeout(timer);
    if(document.hidden||loading||probe)return;
    // OS connectivity can stay false even after this origin is reachable.
    // Only a bounded read of the public page can trigger a single reload.
    if(!immediate&&(history.state?.walletRetry||attempt>=delays.length)){
      status.textContent='Todavía no podemos conectar con Lúmina. Comprueba tu red y vuelve a intentarlo.';
      return;
    }
    status.textContent=navigator.onLine?'Estamos comprobando la conexión. Tus tarjetas se conservan.':
      'Tus tarjetas se conservan. Intentaremos abrir Wallet cuando vuelva la señal.';
    timer=setTimeout(check,immediate?0:delays[attempt++]);
  }
  async function check(){
    if(loading||document.hidden||probe)return;
    const controller=new AbortController();
    probe=controller;
    const timeout=setTimeout(()=>controller.abort(),5000);
    try{
      const res=await fetch(location.pathname,{headers:{Accept:'text/html'},credentials:'omit',cache:'no-store',
        redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
      if(res.ok&&res.headers.get('content-type')?.startsWith('text/html')&&!document.hidden&&!controller.signal.aborted)retry(true);
    }catch{/* The manual retry stays available. */}
    finally{clearTimeout(timeout);probe=null;if(!loading)schedule();}
  }
  addEventListener('online',()=>{attempt=0;schedule(true);});
  addEventListener('offline',()=>{probe?.abort();schedule();});
  addEventListener('pagehide',()=>{clearTimeout(timer);probe?.abort();});
  addEventListener('pageshow',event=>{if(event.persisted){loading=false;button.disabled=false;schedule(true);}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)probe?.abort();schedule(!document.hidden);});
  schedule();
})();

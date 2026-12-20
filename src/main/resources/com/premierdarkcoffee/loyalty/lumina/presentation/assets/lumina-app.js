(() => {
  if(window.top!==window)return;
  const worker='serviceWorker' in navigator && isSecureContext
    ? navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>null)
    : Promise.resolve(null);
  const button=document.querySelector('[data-install]');
  const info=document.querySelector('[data-install-state]');
  const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  if(button && info){
    const ua=navigator.userAgent;
    const platform=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&(navigator.maxTouchPoints>1||/Mobile\//.test(ua)))?'ios':
      /Android/.test(ua)?'android':/Edg\//.test(ua)?'edge':/Macintosh/.test(ua)&&!/Chrome\//.test(ua)?'mac':'desktop';
    const instructions=document.querySelector('.install-steps');
    const platformGuide=instructions?.querySelector('[data-platform="'+platform+'"]');
    if(platformGuide)instructions.querySelector('h2').after(platformGuide);
    const help=document.querySelector('[data-install-how]');
    if(help&&platformGuide){
      help.hidden=false;
      help.addEventListener('click',()=>{
        platformGuide.open=true;
        instructions.focus({preventScroll:true});
        instructions.scrollIntoView({block:'start'});
      });
    }
    document.querySelectorAll('[data-platform]').forEach(section=>{section.open=section===platformGuide;});
    let prompt,completed=false;
    const pending='Instalación solicitada. Busca Lúmina en tus aplicaciones. Puede tardar un momento.';
    function installed(){
      // Android can still be generating or installing the WebAPK.
      completed=platform!=='android'||standalone();
      prompt=null;
      button.hidden=true;
      if(help)help.hidden=completed||!platformGuide;
      info.textContent=completed?'Lúmina ya está instalada en este dispositivo.':pending;
    }
    if(standalone()){
      // Some Home Screen shortcuts save the installation URL itself.
      if(!document.referrer&&performance.getEntriesByType('navigation')[0]?.type==='navigate'){
        location.replace('/home');return;
      }
      installed();
    }
    window.addEventListener('appinstalled',installed);
    window.addEventListener('beforeinstallprompt',event=>{
      event.preventDefault();
      if(completed||standalone())return;
      prompt=event;
      info.textContent='';
      if(help)help.hidden=true;
      button.hidden=false;
    });
    button.addEventListener('click',async()=>{
      if(!prompt)return;
      const current=prompt;
      prompt=null;
      button.hidden=true;
      if(help&&platformGuide)help.hidden=false;
      try{
        await current.prompt();
        const choice=await current.userChoice;
        if(!completed)info.textContent=choice.outcome==='dismissed'?'Puedes instalarla más adelante.':platform==='android'?pending:'Se está instalando Lúmina…';
      }catch{info.textContent='Puedes instalarla desde el menú del navegador.';}
    });
  }

  const bell=document.querySelector('[data-alert-bell]');
  const token=document.querySelector('meta[name="lumina-csrf"]')?.content;
  if(!bell||!token)return;
  const badge=bell.querySelector('[data-alert-count]');
  const toggle=document.querySelector('[data-device-alerts]');
  const status=document.querySelector('[data-alert-status]');
  const storageKey='lumina.device-alerts';
  let active=false,owner='',previous=null,busy=false,stopped=false;
  const supported='Notification' in window && 'serviceWorker' in navigator && isSecureContext;
  const pushHost=document.querySelector('[data-push-options]');
  const foreground=document.querySelector('[data-foreground]');
  const activity=new AbortController();
  async function deviceSettings(body){
    const headers={'X-Lumina-CSRF':token,Accept:'application/json'};
    if(body)headers['Content-Type']='application/json';
    const response=await fetch('/notifications/device',{headers,credentials:'same-origin',cache:'no-store',redirect:'error',
      method:body?'POST':'GET',body:JSON.stringify(body),signal:activity.signal});
    const result=await response.json();
    if(!response.ok)throw Object.assign(new Error(result.message),{code:result.code,status:response.status});
    return result;
  }
  if(pushHost&&foreground)window.addEventListener('DOMContentLoaded',async()=>{
    const ready=await window.luminaDeviceAlerts?.setup(pushHost,{
      portal:true,request:deviceSettings,registration:worker,signal:activity.signal,
      onChange:()=>{
        active=false;
        try{sessionStorage.removeItem(storageKey);}catch{}
      }
    });
    if(ready&&!stopped){foreground.hidden=true;pushHost.hidden=false;}
  },{once:true});
  function syncToggle(){
    if(!toggle||!status)return;
    toggle.hidden=!supported||!owner||Notification.permission==='denied';
    toggle.textContent=active?'Silenciar avisos del dispositivo':'Activar avisos del dispositivo';
    toggle.setAttribute('aria-pressed',String(active));
    status.textContent=!supported?'Este navegador permite consultar la campana.':
      Notification.permission==='denied'?'Los avisos están bloqueados en los ajustes del navegador.':
      active?'Activos en esta pestaña mientras usas Lúmina.':'Opcionales mientras usas Lúmina en esta pestaña.';
  }
  function reset(){
    stopped=true;active=false;owner='';previous=null;
    activity.abort();
    if(pushHost)pushHost.hidden=true;
    if(foreground)foreground.hidden=false;
    badge.hidden=true;badge.textContent='';bell.setAttribute('aria-label','Avisos');
    try{sessionStorage.removeItem(storageKey);}catch{}
    if(standalone())navigator.clearAppBadge?.().catch(()=>{});
    syncToggle();
  }
  toggle?.addEventListener('click',async()=>{
    if(!supported||!owner||toggle.disabled)return;
    toggle.disabled=true;
    try{
      const granted=!active && (Notification.permission==='granted'||await Notification.requestPermission()==='granted');
      const entry=await worker;
      if(stopped)return;
      active=granted&&Boolean(entry);
      try {
        if(active)sessionStorage.setItem(storageKey,owner);
        else sessionStorage.removeItem(storageKey);
      }catch{/* The preference lasts only on this page when storage is disabled. */}
      syncToggle();
      if(granted&&!entry)status.textContent='No pudimos activar los avisos. Vuelve a intentarlo.';
    }catch{status.textContent='No se pudo solicitar el permiso. Puedes seguir usando la campana.';}
    finally{toggle.disabled=false;}
  });
  function display({count,snapshot,partial}){
    badge.hidden=!count;
    badge.textContent=count>99?'99+':String(count);
    bell.setAttribute('aria-label',count?'Avisos, '+count+(count===1?' nuevo':' nuevos'):'Avisos');
    if(standalone()){
      if(count)navigator.setAppBadge?.(count).catch(()=>{});
      else navigator.clearAppBadge?.().catch(()=>{});
    }
    const refresh=document.querySelector('[data-refresh-alerts]');
    if(refresh)refresh.hidden=refresh.dataset.refreshAlerts===snapshot&&refresh.dataset.partial===String(partial);
  }
  async function refresh(includeWallet=false){
    if(stopped||busy||document.hidden||!navigator.onLine)return;
    busy=true;
    try{
      const url=includeWallet===true?'/notifications/summary?wallet=1':'/notifications/summary';
      const res=await fetch(url,{headers:{'X-Lumina-CSRF':token,Accept:'application/json'},
        credentials:'same-origin',cache:'no-store',redirect:'manual'});
      if(res.type==='opaqueredirect'||[401,403,423].includes(res.status)){reset();return;}
      if(!res.ok)return;
      const data=await res.json();
      if(stopped||!Number.isSafeInteger(data.count)||data.count<0||!Array.isArray(data.recent))return;
      if(owner&&owner!==data.session){reset();return;}
      if(!owner){
        owner=data.session;
        try{active=supported&&Notification.permission==='granted'&&sessionStorage.getItem(storageKey)===owner;}catch{}
      }
      if(active&&Notification.permission!=='granted')active=false;
      syncToggle();
      display(data);
      const changed=previous&&data.recent.some(id=>!previous.ids.has(id));
      if(!data.partial){
        if(changed&&active&&data.count>=previous.count&&document.hasFocus()&&!document.hidden){
          const entry=await worker;
          if(!stopped&&active&&entry?.active)await entry.showNotification('Lúmina Digital',{
            body:'Tienes novedades. Abre la campana para revisarlas.',tag:'lumina-updates',icon:'/assets/lumina-192.png'});
        }
        previous={ids:new Set(data.recent),count:data.count};
      }
      if(includeWallet===true&&!stopped)return data.wallet;
    }catch{/* A temporary outage must not clear unread items. */}
    finally{busy=false;}
  }
  document.addEventListener('submit',event=>{if(event.target.matches('form[action="/logout"]'))reset();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
  window.addEventListener('online',refresh);
  window.setInterval(refresh,60000);
  syncToggle();
  const panel=document.querySelector('[data-wallet-status="DEFERRED"]');
  if(!panel||document.hidden)refresh();
  else{
    // Share the first read with wallet-status.js only within this document.
    panel.luminaFirstStatus=refresh(true);
    const clear=()=>{delete panel.luminaFirstStatus;};
    window.addEventListener('pagehide',clear,{once:true});
    setTimeout(clear,5000);
  }
})();

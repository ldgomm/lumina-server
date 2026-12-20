// Observe local acknowledgements for the versions on screen. Never trigger a Google sync.
(()=>{
  'use strict';
  const rows=new Map([...document.querySelectorAll('[data-sync-booking]')].map(el=>[el.dataset.syncBooking,el]));
  const hint=document.querySelector('[data-sync-hint]'),note=document.querySelector('[data-sync-note]');
  if(!rows.size||rows.size>25||!note||!hint)return;
  const delays=[1000,3000,6000,12000];
  let timer,checking,attempt=0,stopped=false;
  function finish(message){
    stopped=true;
    if(!message)return;
    const link=document.createElement('a');
    link.href=location.pathname+location.search;
    link.textContent='Actualizar agenda';
    note.replaceChildren(message+' ',link);
    note.hidden=false;
  }
  function schedule(){
    if(stopped||checking||document.hidden)return;
    clearTimeout(timer);
    if(!rows.size)return finish();
    if(attempt>=delays.length)return finish('Aún no hemos confirmado todos los envíos a Google Calendar.');
    timer=setTimeout(check,delays[attempt]);
  }
  function pause(){
    clearTimeout(timer);
    if(checking){
      checking.abort();
      checking=null;
    }
  }
  async function check(){
    if(stopped||checking||document.hidden)return;
    const request=new AbortController();
    checking=request;
    attempt++;
    const timeout=setTimeout(()=>request.abort(),7000);
    try{
      const url='/bookings/sync-status?'+new URLSearchParams({items:[...rows.keys()].join(',')});
      const response=await fetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:request.signal});
      if(checking!==request)return;
      if(response.status>=400&&response.status<500)return finish('Vuelve a abrir la agenda para verificar el estado.');
      if(!response.ok)return;
      const data=await response.json();
      if(checking!==request)return;
      if(data.connected===false){
        hint.textContent='Google sin conexión';
        for(const el of rows.values())el.textContent='Google Calendar · Sin conexión';
        return finish('Cambió la conexión con Google Calendar.');
      }
      if(data.connected!==true||!Number.isSafeInteger(data.pending)||data.pending<0||!Array.isArray(data.items)||data.items.length!==rows.size||
        new Set(data.items.map(item=>item.id)).size!==rows.size||data.items.some(item=>!rows.has(item.id)))return;
      let changed=false;
      for(const {id,revision,synced} of data.items){
        const el=rows.get(id);
        if(revision!==Number(el.dataset.revision)){
          el.textContent='La reserva cambió. Revisa la versión actual.';
          changed=true;
        }else if(synced===true){
          el.textContent='Google Calendar · Sincronizada';
          rows.delete(id);
        }
      }
      if(changed)return finish('Hay cambios en las reservas que estás viendo.');
      hint.textContent=!data.fresh?'Nuevas confirmaciones en pausa hasta actualizar Google Calendar':data.review?'Revisar Google Calendar':
        data.pending||rows.size?'Envíos pendientes en Google':'Google al día';
    }catch{
      // A timeout or a lost connection never implies success.
    }finally{
      clearTimeout(timeout);
      if(checking===request){
        checking=null;
        schedule();
      }
    }
  }
  document.addEventListener('visibilitychange',()=>document.hidden?pause():schedule());
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',event=>{if(event.persisted)schedule();});
  schedule();
})();

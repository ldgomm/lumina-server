'use strict';
(() => {
  const panel=document.querySelector('[data-wallet-status]');
  const action=panel?.querySelector('.wallet-status-action');
  if(!action)return;
  const title=panel.querySelector('[data-wallet-title]'),plan=panel.querySelector('.wallet-status-plan'),
    dates=panel.querySelector('dl'),note=panel.querySelector('.wallet-status-note');
  const urls=['/plans/wallet','/billing','/billing?view=charges#pago-wallet','/billing?view=charges#mis-cargos','/billing/transfers'];
  const trialCard=panel.classList.contains('trial-invitation');
  let pending=false,lastCheck=Date.now(),lastResult='';
  const retryLabel='Reintentar aquí';
  const retry=field('button',retryLabel);
  retry.type='button';
  retry.className='secondary wallet-status-retry';
  retry.hidden=panel.dataset.walletStatus!=='UNVERIFIED';
  retry.addEventListener('click',()=>refresh(true));
  note.setAttribute('role','status');
  note.after(retry);
  function field(tag,value) {
    const element=document.createElement(tag);element.textContent=value;return element;
  }
  function draw(data){
    if(data.companyId!==panel.dataset.walletCompany){window.location.reload();return;}
    if(!urls.includes(data.href)||!Array.isArray(data.facts))throw Error();
    const roster=document.querySelector('.service-roster [data-service="WALLET"]');
    if(roster && window.location.pathname==='/services' && (panel.dataset.walletStatus!==data.key || (roster.dataset.serviceState==='ACTIVE')!==data.canOpen)){
      // The service list groups cards and counts by status. Read its updated groups together.
      window.location.reload();return;
    }
    const focusedRetry=document.activeElement===retry;
    retry.hidden=data.key!=='UNVERIFIED';
    if(retry.hidden&&focusedRetry)action.focus({preventScroll:true});
    const revision=JSON.stringify(data);
    if(lastResult===revision)return;
    lastResult=revision;
    panel.dataset.walletStatus=data.key;
    panel.dataset.attention=String(data.attention);
    panel.classList.toggle('trial-invitation',trialCard&&['TRIAL_AVAILABLE','TRIAL_ACTIVE','TRIAL_PAUSED'].includes(data.key));
    title.textContent=data.title;
    const info=panel.closest('.journey-info'),summary=info?.querySelector('[data-plan-summary]');
    if(summary)summary.textContent=info.classList.contains('wallet-brief')||data.title.includes('Wallet')?data.title:'Wallet · '+data.title;
    const trialEnd=info?.querySelector('[data-plan-date]');
    if(trialEnd){
      const last=data.key==='TRIAL_ACTIVE'&&data.facts.find(f=>f.day&&f.label==='Último día gratis');
      trialEnd.hidden=!last;
      trialEnd.textContent=last?last.label+' · '+last.value:'';
    }
    if(info&&(data.attention||info.classList.contains('wallet-brief')&&!['TRIAL_ACTIVE','ACTIVE'].includes(data.key)))info.open=true;
    plan.hidden=!data.plan;plan.textContent=data.plan;
    note.hidden=!data.note;note.textContent=data.note;
    action.href=data.href;action.textContent=data.action;
    dates.replaceChildren(...data.facts.map(f=>{
      const row=document.createElement('div'),value=document.createElement('dd');
      if(f.day){const day=field('time',f.value);day.dateTime=f.day;value.append(day);}
      else value.textContent=f.value;
      row.append(field('dt',f.label),value);return row;
    }));
    for(const shortcut of document.querySelectorAll('[data-wallet-counter],.task-panel[data-area="wallet"] .task-action[href*="section=sales"]')){
      const item=shortcut.closest('.task-panel')||shortcut;item.hidden=!data.canOpen;
    }
  }
  async function refresh(force=false){
    if(document.hidden||pending||(!force&&Date.now()-lastCheck<60000))return;
    pending=true;lastCheck=Date.now();
    if(!retry.hidden){
      retry.setAttribute('aria-disabled','true');
      retry.textContent='Consultando…';
    }
    try{
      const initial=panel.luminaFirstStatus;
      delete panel.luminaFirstStatus;
      if(initial){
        const snapshot=await initial;
        if(snapshot){draw(snapshot);return;}
      }
      const res=await fetch('/plans/wallet/status',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
      if(res.status===401||res.status===403){window.location.reload();return;}
      if(!res.ok)throw Error();
      draw(await res.json());
    }catch{
      const info=panel.closest('.journey-info');if(info)info.open=true;
      lastResult='';note.hidden=false;
      retry.hidden=false;
      if(panel.dataset.walletStatus==='DEFERRED')action.textContent='Abrir mi suscripción';
      note.textContent=panel.dataset.walletStatus==='DEFERRED'?'No pudimos consultar tu suscripción de Wallet.':
        'No pudimos actualizar el estado. Se muestra la última consulta.';
    }finally{
      pending=false;
      retry.removeAttribute('aria-disabled');
      retry.textContent=retryLabel;
    }
  }
  window.addEventListener('pageshow',event=>{if(event.persisted){delete panel.luminaFirstStatus;refresh(true);}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
  if(panel.dataset.walletStatus==='DEFERRED'){
    // Keep regular navigation and the owner-only link working with scripts disabled.
    const info=panel.closest('.journey-info');
    if(info)info.addEventListener('toggle',()=>{if(info.open&&retry.hidden&&panel.dataset.walletStatus==='DEFERRED')refresh(true);},{once:true});
    if(document.readyState==='complete')refresh(true);
    else window.addEventListener('load',()=>refresh(true),{once:true});
  }
  window.setInterval(refresh,60000);
})();

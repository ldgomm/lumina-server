(()=>{
  'use strict';
  const panel=document.querySelector('[data-ia-now]');
  if(!panel)return;
  let timers,base,start,until,alarm;
  function bindTimers(){
    timers=Array.from(panel.querySelectorAll('[data-ia-due]'));
    base=Number(panel.dataset.iaNow);
    start=performance.now();
    until=panel.querySelector('[data-ia-until]');
    tick();
  }
  function replyWindow(now) {
    const left=Number(until.dataset.iaUntil)-now;
    until.dataset.urgent=String(left<=900);
    if(left<=0){
      until.textContent='El plazo terminó. Conserva tu texto y actualiza el chat cuando el cliente vuelva a escribir.';
      const button=until.closest('form').querySelector('button[type=submit]');
      button.disabled=true;
      return 0;
    }
    const h=Math.floor(left/3600),m=Math.floor(left%3600/60);
    const label=h?h+' h'+(m?' '+m+' min':''):m?m+' min':'menos de 1 min';
    const copy='Tiempo para responder · '+label;
    if(until.textContent!==copy)until.textContent=copy;
    return Math.min(60,left);
  }
  function tick(){
    clearTimeout(alarm);
    if(document.hidden)return;
    const now=base+Math.floor((performance.now()-start)/1000);
    let pending=false;
    for(const timer of timers){
      const left=Number(timer.dataset.iaDue)-now;
      if(left>0){
        pending=true;
        timer.textContent='Faltan '+Math.floor(left/60)+' min '+String(left%60).padStart(2,'0')+' s';
      }else{
        timer.textContent=timer.dataset.iaMode==='next'?'Plazo cumplido · Requiere un mensaje nuevo':'Plazo cumplido · Actualiza para verificar';
      }
    }
    const next=until?replyWindow(now):0;
    if(pending||next)alarm=setTimeout(tick,pending?1000:next*1000);
  }
  const history=panel.querySelector('.ia-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pageshow',tick);
  panel.addEventListener('lumina:desk',bindTimers);
  bindTimers();
})();

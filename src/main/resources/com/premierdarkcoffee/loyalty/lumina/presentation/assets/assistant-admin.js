(()=>{
  'use strict';
  const panel=document.querySelector('[data-ia-now]');
  if(!panel)return;
  const history=panel.querySelector('.ia-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  const timers=Array.from(panel.querySelectorAll('[data-ia-due]'));
  const base=Number(panel.dataset.iaNow);
  const start=performance.now();
  function tick(){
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
    if(pending)window.setTimeout(tick,1000);
  }
  tick();
})();

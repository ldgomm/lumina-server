(()=>{
  'use strict';
  const panel=document.querySelector('[data-ia-now]');
  if(!panel)return;
  let timers,base,start,until,alarm,checking=false;
  let nextCheck=0;
  const home=panel.id==='atencion-personal';
  const watched=panel.hasAttribute('data-activity');
  const path=location.pathname+location.search;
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
      until.dataset.closed='true';
      until.textContent='Se cerró la ventana de WhatsApp. Conserva tu texto y actualiza el chat cuando el cliente vuelva a escribir.';
      const button=until.closest('form').querySelector('button[type=submit]');
      button.disabled=true;
      return 0;
    }
    const h=Math.floor(left/3600),m=Math.floor(left%3600/60);
    const label=h?h+' h'+(m?' '+m+' min':''):m?m+' min':'menos de 1 min';
    const copy='Tiempo para responder por WhatsApp · '+label;
    if(until.textContent!==copy)until.textContent=copy;
    return Math.min(60,left);
  }
  // Refresh only the inbox. The preference form and any open profile draft stay put.
  async function checkInbox(){
    if(checking||!window.fetch||!window.AbortController||navigator.onLine===false)return;
    const call=new AbortController(),timeout=setTimeout(()=>call.abort(),10000);
    checking=true;
    try{
      const result=await fetch(path,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:call.signal});
      if(!result.ok||!result.headers.get('content-type')?.startsWith('text/html'))return;
      const template=document.createElement('template');
      template.innerHTML=await result.text();
      const root=template.content,previous=document.querySelector('meta[name=lumina-csrf]')?.content;
      if(!previous||previous!==root.querySelector('meta[name=lumina-csrf]')?.content||
        document.hidden||!panel.isConnected||location.pathname+location.search!==path||
        panel.querySelector('form[data-busy]')||panel.contains(document.activeElement))return;
      const fresh=root.querySelector('#atencion-personal[data-ia-now]');
      if(!fresh||!/^\d+$/.test(fresh.dataset.iaNow)||fresh.querySelector('script,iframe,object'))return;
      for(const form of fresh.querySelectorAll('form')){
        if(form.method!=='post'||!/^\/assistant\/thread\?page=\d+$/.test(form.getAttribute('action'))||
          form.querySelector('[name=_csrf]')?.value!==previous)return;
      }
      const counter=document.querySelector('.ai-inbox-link'),label=root.querySelector('.ai-inbox-link');
      if(counter&&label)counter.textContent=label.textContent;
      panel.replaceChildren(...fresh.childNodes);
      panel.dataset.iaNow=fresh.dataset.iaNow;
      bindTimers();
    }catch{/* The next visible check retries. The native actions remain available. */}
    finally{clearTimeout(timeout);checking=false;}
  }
  function tick(){
    clearTimeout(alarm);
    if(document.hidden)return;
    const now=base+Math.floor((performance.now()-start)/1000);
    let pending=false,expired=false;
    for(const timer of timers){
      const left=Number(timer.dataset.iaDue)-now;
      if(left>0){
        pending=true;
        timer.textContent='Faltan '+Math.floor(left/60)+' min '+String(left%60).padStart(2,'0')+' s';
      }else{
        expired=true;
        timer.textContent=home||watched?'Plazo cumplido · Comprobando el regreso de la IA…':'Plazo cumplido · Actualiza para verificar';
      }
    }
    const next=until?replyWindow(now):0;
    // A local clock is never confirmation. The server can defer a return during a send.
    const check=expired&&(home||watched);
    if(check&&performance.now()>=nextCheck){
      nextCheck=performance.now()+6000;
      if(home)checkInbox();
      else panel.dispatchEvent(new Event('lumina:return-due'));
    }
    if(pending||check||next)alarm=setTimeout(tick,pending?1000:Math.min(next||60,check?6:60)*1000);
  }
  const history=panel.querySelector('.ia-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pageshow',tick);
  panel.addEventListener('lumina:desk',bindTimers);
  bindTimers();
})();

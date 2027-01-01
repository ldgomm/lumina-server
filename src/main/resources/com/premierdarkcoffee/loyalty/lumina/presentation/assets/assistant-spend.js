(()=>{
  'use strict';
  const page=document.querySelector('[data-spend-scope]');
  if(!page)return;
  const url=location.pathname+location.search;
  let busy=false,changed=false;
  // Never replace a limit, consent checkbox, open disclosure or focused control.
  page.addEventListener('input',()=>{changed=true;});
  const safe=()=>page.isConnected&&!document.hidden&&!changed&&!page.contains(document.activeElement)&&
    !page.querySelector('details[open],:checked')&&url===location.pathname+location.search;
  async function update(){
    if(busy||!safe())return;
    busy=true;
    try{
      const r=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(9000)});
      if(!r.ok)return;
      const next=new DOMParser().parseFromString(await r.text(),'text/html').querySelector('[data-spend-scope]');
      if(!safe()||!next||next.dataset.spendScope!==page.dataset.spendScope||next.textContent===page.textContent)return;
      page.replaceChildren(...next.childNodes);
    }catch{
      // Keep the last successful view and its manual refresh link.
    }finally{busy=false;}
  }
  document.addEventListener('visibilitychange',update);
  window.addEventListener('pageshow',e=>{if(e.persisted)update();});
  setInterval(update,30000);
})();

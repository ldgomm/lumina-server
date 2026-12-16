(() => {
  'use strict';
  const toggle=document.querySelector('.workspace-topbar .lw-rail');
  const nav=document.getElementById('workspace-nav');
  if(!toggle||!nav||!window.matchMedia)return;
  const desktop=matchMedia('(min-width:761px)');
  const preference='lumina.sidebar';
  let layout;
  function read(){
    try { layout=localStorage.getItem(preference); } catch { /* keep the session choice */ }
  }
  function sync(){
    const folded=desktop.matches&&layout==='icons';
    if(folded){
      const input=nav.querySelector('[data-nav-search]');
      if(input?.value){
        input.value='';
        input.dispatchEvent(new Event('input',{bubbles:true}));
      }
    }
    document.body.toggleAttribute('data-rail',folded);
    toggle.hidden=!desktop.matches;
    toggle.setAttribute('aria-pressed',String(folded));
    toggle.title=folded?'Mostrar nombres del menú':'Usar solo iconos';
  }
  for(const item of nav.querySelectorAll(':scope > a'))item.title=item.textContent.trim();
  toggle.addEventListener('click',()=>{
    layout=document.body.hasAttribute('data-rail')?'full':'icons';
    try { localStorage.setItem(preference,layout); } catch { /* storage is optional */ }
    sync();
  });
  desktop.addEventListener('change',sync);
  window.addEventListener('storage',e=>{if(e.key===preference){read();sync();}});
  read();
  sync();

  const preview=document.getElementById('db-payments');
  const link=document.querySelector('[data-db-payments]');
  if(link&&typeof preview?.showModal==='function'){
    link.setAttribute('aria-haspopup','dialog');
    link.setAttribute('aria-controls',preview.id);
    link.addEventListener('click',event=>{
      if(event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
      preview.showModal();
      event.preventDefault();
    });
    preview.querySelector('[data-db-close]').addEventListener('click',()=>preview.close());
    preview.addEventListener('close',()=>link.focus({preventScroll:true}));
    preview.addEventListener('click',event=>{
      const rect=preview.getBoundingClientRect();
      if(event.target===preview&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom))preview.close();
    });
  }

  // Only announce slow same-site navigations. Leave the browser in charge of history,
  // downloads, validation, form submissions and the existing unsaved-changes prompt.
  const bar=document.createElement('div');
  bar.className='lw-loading';
  bar.hidden=true;
  bar.setAttribute('role','status');
  document.body.appendChild(bar);
  let wait,expiry;
  function reset(){
    clearTimeout(wait);
    clearTimeout(expiry);
    bar.hidden=true;
    bar.textContent='';
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href]');
    if(!link||event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||
        link.hasAttribute('download')||link.target&&link.target!=='_self'||link.origin!==location.origin||
        link.pathname.endsWith('.ics')||link.pathname===location.pathname&&link.search===location.search)return;
    reset();
    wait=setTimeout(()=>{
      if(event.defaultPrevented)return;
      bar.hidden=false;
      bar.textContent='Cargando…';
      expiry=setTimeout(reset,12000);
    },350);
  });
  window.addEventListener('pagehide',reset);
  window.addEventListener('pageshow',()=>{reset();read();sync();});
})();

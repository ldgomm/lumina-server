(() => {
  'use strict';
  const toggle=document.querySelector('.workspace-topbar .lw-rail');
  const nav=document.getElementById('workspace-nav');
  if(!toggle||!nav||!window.matchMedia)return;
  const desktop=matchMedia('(min-width:761px)');
  const preference='lumina.sidebar';
  let layout;
  // Draw outside the scrollable rail. The link text remains the accessible name.
  const hint=document.createElement('div');
  hint.className='lw-name';
  hint.hidden=true;
  hint.setAttribute('aria-hidden','true');
  const caption=document.createElement('span');
  hint.appendChild(caption);
  document.body.appendChild(hint);
  let current=null;
  function hideName(){
    current=null;
    hint.hidden=true;
  }
  function showName(item){
    if(!desktop.matches||!document.body.hasAttribute('data-rail')||item.hidden)return hideName();
    current=item;
    caption.textContent=item.querySelector('span:not(.nav-dot)')?.textContent.trim()||item.textContent.trim();
    hint.hidden=false;
    const rect=item.getBoundingClientRect();
    const top=rect.top+(rect.height-hint.offsetHeight)/2;
    hint.style.top=Math.round(Math.max(6,Math.min(top,innerHeight-hint.offsetHeight-6)))+'px';
    hint.style.left=Math.round(Math.max(0,Math.min(rect.right-1,innerWidth-hint.offsetWidth-8)))+'px';
  }
  for(const item of nav.querySelectorAll(':scope > a')){
    item.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')showName(item);});
    item.addEventListener('pointerleave',event=>{
      if(current===item&&!hint.contains(event.relatedTarget))hideName();
    });
    item.addEventListener('focus',()=>showName(item));
    item.addEventListener('blur',()=>{if(current===item)hideName();});
    item.addEventListener('click',hideName);
  }
  hint.addEventListener('pointerleave',event=>{if(!current?.contains(event.relatedTarget))hideName();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideName();});
  nav.addEventListener('scroll',hideName,{passive:true});
  window.addEventListener('resize',hideName);
  window.addEventListener('blur',hideName);
  function read(){
    try { layout=localStorage.getItem(preference); } catch { /* keep the session choice */ }
  }
  function sync(){
    hideName();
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

  const files=document.getElementById('workspace-files')?.content;
  if(files&&document.createElement('link').relList.supports?.('prefetch')){
    const reduced=matchMedia('(prefers-reduced-data: reduce)');
    let timer,waiting;
    function stop(){
      clearTimeout(timer);
      waiting=null;
    }
    function prepare(link){
      if(waiting===link)return;
      stop();
      if(!link||link.origin!==location.origin||link.pathname===location.pathname||
         !['/assistant','/bookings'].includes(link.pathname)||link.hasAttribute('download'))return;
      waiting=link;
      timer=setTimeout(()=>{
        waiting=null;
        if(!link.isConnected||document.hidden||navigator.onLine===false||navigator.connection?.saveData||
           reduced.matches||link.origin!==location.origin||link.pathname===location.pathname)return;
        for(const item of files.querySelectorAll('link')){
          if(item.dataset.go!==link.pathname)continue;
          const path=item.getAttribute('href');
          if(!/^\/assets\/[a-z0-9.-]+\.(?:css|m?js)\?v=[0-9a-f]{20}$/.test(path)||
             document.querySelector('link[href="'+path+'"],script[src="'+path+'"]'))continue;
          const asset=document.createElement('link');
          asset.rel='prefetch';
          asset.href=path;
          asset.referrerPolicy='no-referrer';
          document.head.appendChild(asset);
        }
      },110);
    }
    document.addEventListener('pointerover',event=>{
      if(event.pointerType==='mouse'&&!event.buttons)prepare(event.target.closest?.('a[href]'));
    });
    document.addEventListener('focusin',event=>{
      if(event.target.matches?.('a[href]:focus-visible'))prepare(event.target);
    });
    for(const name of ['pointerout','focusout'])document.addEventListener(name,event=>{
      if(waiting?.contains(event.target)&&!waiting.contains(event.relatedTarget))stop();
    });
    document.addEventListener('pointerdown',stop,{passive:true});
    window.addEventListener('pagehide',stop);
    window.addEventListener('blur',stop);
  }

  // Only announce slow same-site navigations. Leave the browser in charge of history,
  // downloads, validation, form submissions and the existing unsaved-changes prompt.
  const bar=document.createElement('div');
  bar.className='lw-loading';
  bar.hidden=true;
  bar.setAttribute('role','status');
  const label=document.createElement('span');
  bar.append(label);
  document.body.appendChild(bar);
  // Only use known module names. A link may contain a customer's name
  // or a private search and may be opened in a separate tab.
  const destinations=new Map([
    ['/home','Inicio'],['/dashboard','Inicio'],['/wallet','Wallet'],['/cashier','Caja'],
    ['/requests','Solicitudes'],['/content','Contenido'],['/services','Mis servicios'],
    ['/assistant','Lúmina IA'],['/assistant/threads','WhatsApp'],['/assistant/web','Chat web'],
    ['/bookings','Agenda'],['/calendar','Calendario'],['/plans','Paquetes y servicios'],
    ['/account','Mi cuenta'],['/notifications','Avisos'],['/businesses','Negocios']
  ]);
  let wait,slow,expiry,opening,filtering=false;
  function reset(){
    clearTimeout(wait);
    clearTimeout(slow);
    clearTimeout(expiry);
    opening?.removeAttribute('data-opening');
    opening=null;
    filtering=false;
    bar.hidden=true;
    bar.classList.remove('lw-slow');
    label.textContent='';
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href]');
    if(!link||event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||
        link.hasAttribute('download')||link.target&&link.target!=='_self'||link.origin!==location.origin||
        !/^https?:$/.test(link.protocol)||link.pathname.endsWith('.ics')||
        link.pathname===location.pathname&&link.search===location.search)return;
    reset();
    wait=setTimeout(()=>{
      if(event.defaultPrevented||!link.isConnected)return;
      const destination=destinations.get(link.pathname);
      opening=link;
      link.setAttribute('data-opening','');
      bar.hidden=false;
      label.textContent=destination?'Abriendo '+destination+'…':'Cargando…';
      slow=setTimeout(()=>bar.classList.add('lw-slow'),650);
      expiry=setTimeout(reset,12000);
    },120);
  });
  // Reuse the navigation indicator, including its reduced-motion behavior.
  for(const kind of ['inbox','agenda'])document.addEventListener('lumina:'+kind+'-start',()=>{
    reset();
    filtering=true;
    wait=setTimeout(()=>{
      bar.hidden=false;
      label.textContent=kind==='agenda'?'Actualizando Agenda…':'Filtrando solicitudes…';
      slow=setTimeout(()=>bar.classList.add('lw-slow'),650);
    },150);
  });
  for(const kind of ['inbox','agenda'])document.addEventListener('lumina:'+kind+'-end',()=>{if(filtering)reset();});
  window.navigation?.addEventListener?.('navigateerror',reset);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')reset();});
  window.addEventListener('pagehide',reset);
  window.addEventListener('pageshow',()=>{reset();read();sync();});
})();

// Links stay available through native disclosures even before the workspace loads.
(()=>{
  function bind(group,signal){
    const min=group.matches('.directory-follow')?1025:group.matches('.ag-views')?821:
      group.matches('.inbox-response-menu')?441:0;
    if(min&&window.matchMedia){
      const wide=matchMedia('(min-width:'+min+'px)');
      function fit(){
        const focused=group.contains(document.activeElement);
        const onSummary=focused&&document.activeElement.tagName==='SUMMARY';
        group.open=wide.matches||focused;
        group.classList.toggle('is-wide',wide.matches);
        if(wide.matches&&onSummary){
          group.querySelector('[aria-current],a')?.focus({preventScroll:true});
        }
      }
      fit();
      wide.addEventListener?.('change',fit,{signal});
    }
    group.addEventListener('keydown',event=>{
      if(event.key!=='Escape'||event.defaultPrevented||!group.open||group.classList.contains('is-wide'))return;
      event.preventDefault();event.stopPropagation();
      group.open=false;
      group.querySelector('summary').focus();
    },{signal});
  }
  for(const group of document.querySelectorAll('.ag-resources,.directory-follow,.directory-options'))bind(group);
  let agenda;
  function views(){
    agenda?.abort();
    const group=document.querySelector('.ag-views');
    if(!group)return;
    agenda=new AbortController();
    bind(group,agenda.signal);
  }
  views();
  document.addEventListener('lumina:agenda',views);
  let current;
  function inbox(){
    current?.abort();
    const groups=document.querySelectorAll('.inbox-response-menu,.inbox-compact,.case-inbox .inbox-more');
    if(!groups.length)return;
    current=new AbortController();
    for(const group of groups)bind(group,current.signal);
  }
  inbox();
  document.addEventListener('lumina:inbox',inbox);
})();

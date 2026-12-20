import { rankTasks } from './task-search.mjs';

// Keep the ordinary directory as the destination for new tabs and older browsers.
export function initQuickTasks(window) {
  const {document}=window;
  const entry=document.querySelector('[data-task-entry]');
  const csrf=document.querySelector('meta[name="lumina-csrf"]')?.content;
  const sheet=document.createElement('dialog');
  if(!entry || !csrf || !sheet.showModal || !window.fetch || !window.AbortController)return;

  sheet.id='quick-tasks';
  sheet.className='quick-tasks';
  sheet.setAttribute('aria-label','Buscar tareas');
  sheet.innerHTML=`<div class="qt-bar">
    <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
    <input type="search" maxlength="100" enterkeyhint="go" autofocus aria-label="Buscar tareas" aria-controls="qt-items" placeholder="¿Qué quieres hacer?" autocomplete="off" autocapitalize="off" spellcheck="false">
    <button type="button" class="qt-close" aria-label="Cerrar buscador"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M6 18 18 6"/></svg></button>
  </div>
  <div class="qt-body">
    <div class="qt-status" role="status" aria-live="polite" aria-atomic="true"></div>
    <button type="button" class="qt-retry" hidden>Volver a intentar</button>
    <button type="button" class="qt-reset" hidden>Limpiar búsqueda</button>
    <ul id="qt-items" aria-label="Resultados"></ul>
  </div>
  <div class="qt-foot"><span>↑ ↓ Elegir · ↵ Abrir</span><button class="qt-saved" type="button" aria-pressed="false" hidden>Mis atajos</button><a href="/actions#task-query" data-task-route>Todas las tareas <span aria-hidden="true">→</span></a></div>`;
  const input=sheet.querySelector('input'), list=sheet.querySelector('ul');
  const body=sheet.querySelector('.qt-body'),status=sheet.querySelector('.qt-status');
  const retry=sheet.querySelector('.qt-retry');
  const clear=sheet.querySelector('.qt-reset'),myPins=sheet.querySelector('.qt-saved');
  let pinnedOnly=false,round=0,partial=false,navigated=false;
  const nodes=(tag,cls,text)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text)el.textContent=text;
    return el;
  };
  function icon(d) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('class','icon');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('width','20');
    svg.setAttribute('height','20');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.7');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    path.setAttribute('d',d);
    svg.append(path);
    return svg;
  }
  let tasks=[],pins=new Set(),icons={},canPin=false,active=-1,loading=null,saving=false;
  const plain=event=>!event.button && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
  const count=()=>list.children.length;
  function row(task,home=false,explain=false) {
    const item=nodes('li'),link=nodes('a'),label=nodes('span','',home?task.title:'');
    const mark=nodes('span',home?'task-mark':'qt-mark');
    link.href=task.href;
    link.dataset.group=task.group;
    mark.append(icon(task.icon));
    link.append(mark,label);
    item.append(link);
    if(home) {
      link.append(icon(icons.arrow));
      return item;
    }
    item.dataset.key=task.key;
    link.dataset.taskRoute='';
    label.append(nodes('strong','',task.title),nodes('small','',task.groupLabel));
    if(explain)label.append(nodes('span','qt-explanation',task.detail));
    if(canPin) {
      const saved=pins.has(task.key);
      const button=nodes('button','qt-pin');
      button.type='button';
      button.title=saved?'Quitar de mi inicio':'Fijar en mi inicio';
      button.setAttribute('aria-label',button.title+' · '+task.title);
      button.setAttribute('aria-pressed',String(saved));
      button.append(icon(icons.pin));
      button.addEventListener('click',()=>pin(task,saved));
      item.append(button);
    }
    return item;
  }
  function refreshHome() {
    const home=document.querySelector('.personal-tasks');
    if(!home)return;
    const edit=home.querySelector('.personal-edit');
    if(edit)edit.textContent=pins.size?'Editar atajos':'Elegir atajos';
    const latest=pins.size?nodes('ul','personal-links'):nodes('p','','Fija las tareas que usas a diario para abrirlas desde aquí.');
    for(const key of pins)latest.append(row(tasks.find(t=>t.key===key),true));
    home.querySelector(':scope > .personal-links,:scope > p')?.replaceWith(latest);
    const shortcuts=document.querySelector('.db-tools');
    if(shortcuts){
      const destinations=new Set([...latest.querySelectorAll('a')].map(link=>link.href));
      for(const link of shortcuts.querySelectorAll('a:not(.db-more)'))link.hidden=destinations.has(link.href);
    }
  }
  function select(index,announce=false) {
    list.children[active]?.removeAttribute('data-selected');
    active=index;
    const current=list.children[index];
    if(!current)return;
    current.dataset.selected='';
    if(announce) {
      navigated=true;
      current.scrollIntoView({block:'nearest'});
      status.textContent=current.querySelector('strong').textContent+' · '+(index+1)+' de '+count();
    }
  }
  function render() {
    if(!tasks.length)return;
    if(!pins.size)pinnedOnly=false;
    myPins.hidden=partial||!pins.size;
    myPins.textContent='Mis atajos ('+pins.size+')';
    myPins.setAttribute('aria-pressed',String(pinnedOnly));
    const found=rankTasks(tasks,input.value,pinnedOnly?'pinned':'',pins);
    if(!input.value.trim())found.sort((a,b)=>Number(pins.has(b.key))-Number(pins.has(a.key)));
    const explain=!!input.value.trim()&&found.length<=3;
    list.replaceChildren(...found.map(t=>row(t,false,explain)));
    clear.hidden=partial||found.length>0;
    body.scrollTop=0;
    select(found.length?0:-1);
    navigated=false;
    status.textContent=partial?'Consultando las tareas de Wallet…':!found.length?(pinnedOnly?'No hay coincidencias en tus atajos.':'Sin resultados. Prueba con otra palabra.'):
      pinnedOnly?found.length+(found.length===1?' atajo':' atajos'):
      input.value.trim()?found.length+(found.length===1?' resultado':' resultados'):
      pins.size?'Tus atajos aparecen primero':'Tareas de tu espacio';
  }
  async function request(init={},core=false) {
    const url=(init.method?'/actions/pins':'/actions')+'?view=quick';
    const response=await window.fetch(url,{...init,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','X-Lumina-CSRF':csrf,...(core?{'X-Lumina-Tasks':'core'}:{})}});
    if(!response.ok)throw new Error('tasks');
    const model=await response.json();
    for(const t of model.tasks) {
      if(!t.href.startsWith('/') || new URL(t.href,window.location.href).origin!==window.location.origin)throw new Error('route');
    }
    return model;
  }
  function update(model) {
    const restore=partial&&sheet.open;
    const link=restore&&document.activeElement?.closest?.('#qt-items li');
    const previous=link||(restore&&navigated&&list.children[active]);
    const top=previous?previous.getBoundingClientRect().top:0;
    partial=Boolean(model.partial);
    tasks=model.tasks;
    pins=new Set(model.pins);
    icons=model.icons;
    canPin=model.canPin&&!partial;
    if(!partial)refreshHome();
    if(!sheet.open)return;
    render();
    if(previous){
      const index=Array.from(list.children).findIndex(row=>row.dataset.key===previous.dataset.key);
      if(index<0){if(link)input.focus({preventScroll:true});return;}
      select(index);
      const next=list.children[index];
      body.scrollTop+=next.getBoundingClientRect().top-top;
      if(link)next.querySelector('a').focus({preventScroll:true});
    }
  }
  async function load() {
    loading?.abort();
    const controller=new window.AbortController();
    loading=controller;
    retry.hidden=true;
    clear.hidden=true;
    retry.textContent='Volver a intentar';
    input.focus({preventScroll:true});
    status.textContent='Buscando tus tareas…';
    // Fast responses need just one request. While Wallet is slow, ask the
    // server for fresh, read-only navigation to the other services.
    let preview;
    const timer=entry.hasAttribute('data-check-wallet')&&!tasks.length?window.setTimeout(async()=>{
      if(loading!==controller||controller.signal.aborted||!sheet.open)return;
      preview=new window.AbortController();
      controller.signal.addEventListener('abort',()=>preview.abort(),{once:true});
      try{
        const model=await request({signal:preview.signal},true);
        if(model.partial&&loading===controller&&!controller.signal.aborted&&sheet.open)update(model);
      }catch{/* The full request owns errors and retries. */}
    },240):null;
    try {
      const model=await request({signal:controller.signal});
      if(!controller.signal.aborted && sheet.open)update(model);
    } catch {
      if(controller.signal.aborted || !sheet.open)return;
      tasks=[];partial=false;list.replaceChildren();myPins.hidden=true;clear.hidden=true;
      status.textContent='No se pudieron cargar tus tareas. Revisa tu sesión o vuelve a intentarlo.';
      retry.hidden=false;
    }finally{
      if(timer!==null)window.clearTimeout(timer);
      preview?.abort();
      if(loading===controller)loading=null;
    }
  }
  async function pin(task,saved) {
    if(saving)return;
    saving=true;
    const top=body.scrollTop,requested=round,query=input.value;
    const keepFocus=document.activeElement?.classList.contains('qt-pin');
    list.setAttribute('aria-busy','true');
    try {
      const model=await request({method:'POST',body:new URLSearchParams({_csrf:csrf,key:task.key,intent:saved?'unpin':'pin'})});
      // A reopened sheet must use a new read, even when an earlier save finishes last.
      if(requested!==round){
        if(sheet.open)load();
        return;
      }
      loading?.abort();
      retry.hidden=true;
      update(model);
      if(!sheet.open||query!==input.value)return;
      body.scrollTop=top;
      status.textContent=task.title+(saved?' · Se quitó de tu inicio':' · Se fijó en tu inicio');
      const target=Array.from(list.children).find(li=>li.dataset.key===task.key);
      if(keepFocus && target && !input.matches(':focus')) {
        const button=target.querySelector('button');
        button?.focus({preventScroll:true});
        button?.scrollIntoView({block:'nearest'});
      }
    } catch {
      if(sheet.open&&requested===round){
        status.textContent='No se pudo confirmar el cambio. Consulta tus atajos antes de volver a intentarlo.';
        retry.textContent='Consultar mis atajos';
        retry.hidden=false;
        body.scrollTop=0;
      }
    } finally {
      saving=false;
      list.removeAttribute('aria-busy');
    }
  }
  function fit() {
    const view=window.visualViewport;
    sheet.style.setProperty('--qt-view',(view?.height||window.innerHeight)+'px');
    sheet.style.setProperty('--qt-top',(view?.offsetTop||0)+'px');
  }
  function show() {
    if(!sheet.isConnected)document.body.append(sheet);
    round++;
    pinnedOnly=false;
    myPins.hidden=true;
    input.value='';
    tasks=[];partial=false;navigated=false;
    list.replaceChildren();
    fit();
    // Ctrl+K invokes the link without focusing it. Give the dialog a
    // visible return target so another shortcut works immediately on Escape.
    if(document.activeElement===document.body||sheet.contains(document.activeElement))
      entry.focus({preventScroll:true});
    sheet.showModal();
    window.visualViewport?.addEventListener('resize',fit);
    window.visualViewport?.addEventListener('scroll',fit);
    load();
  }
  sheet.addEventListener('close',()=>{
    if(sheet.open)return;
    loading?.abort();
    window.visualViewport?.removeEventListener('resize',fit);
    window.visualViewport?.removeEventListener('scroll',fit);
    input.value='';
    list.replaceChildren();
  });
  sheet.querySelector('.qt-close').addEventListener('click',()=>sheet.close());
  sheet.addEventListener('click',e=>{
    if(e.target!==sheet)return;
    const box=sheet.getBoundingClientRect();
    if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom)sheet.close();
  });
  retry.addEventListener('click',load);
  clear.addEventListener('click',()=>{
    input.value='';render();input.focus();
  });
  myPins.addEventListener('click',()=>{
    pinnedOnly=!pinnedOnly;
    render();
    input.focus({preventScroll:true});
  });
  input.addEventListener('input',e=>{if(!e.isComposing)render();});
  input.addEventListener('compositionend',render);
  input.addEventListener('keydown',event=>{
    if(event.isComposing || event.altKey || event.metaKey || event.ctrlKey)return;
    if(event.key==='Escape') {
      event.preventDefault();
      sheet.close();
    } else if(count() && ['ArrowDown','ArrowUp','Enter'].includes(event.key)) {
      event.preventDefault();
      if(event.key==='Enter')list.children[active]?.querySelector('a')?.click();
      else select((active+(event.key==='ArrowDown'?1:-1)+count())%count(),true);
    }
  });
  entry.setAttribute('aria-haspopup','dialog');
  window.addEventListener('click',event=>{
    if(event.defaultPrevented || !plain(event))return;
    const target=event.target.closest?.('a');
    if(!target)return;
    if(sheet.open && target.hasAttribute('data-task-route')) {
      // Let the normal navigation guards handle any unsaved form or sale.
      sheet.close();
      return;
    }
    if((target!==entry && !target.matches('.personal-tasks .personal-edit')) || sheet.open ||
        document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([hidden])'))return;
    show();
    event.preventDefault();
    event.stopPropagation();
  },true);
  window.addEventListener('pagehide',()=>{if(sheet.open)sheet.close();});
}

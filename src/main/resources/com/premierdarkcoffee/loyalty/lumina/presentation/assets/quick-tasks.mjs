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
    <input type="search" autofocus aria-label="Buscar tareas" aria-controls="qt-items" placeholder="¿Qué quieres hacer?" autocomplete="off" autocapitalize="off" spellcheck="false">
    <button type="button" class="qt-close" aria-label="Cerrar buscador"><svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M6 18 18 6"/></svg></button>
  </div>
  <div class="qt-body">
    <div class="qt-status" role="status" aria-live="polite" aria-atomic="true"></div>
    <button type="button" class="qt-retry" hidden>Volver a intentar</button>
    <ul id="qt-items" aria-label="Resultados"></ul>
  </div>
  <div class="qt-foot"><span>↑ ↓ Elegir · ↵ Abrir</span><a href="/actions#task-query" data-task-route>Todas las tareas <span aria-hidden="true">→</span></a></div>`;
  const input=sheet.querySelector('input'), list=sheet.querySelector('ul');
  const body=sheet.querySelector('.qt-body'),status=sheet.querySelector('.qt-status');
  const retry=sheet.querySelector('.qt-retry');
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
  function row(task,home=false) {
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
      current.scrollIntoView({block:'nearest'});
      status.textContent=current.querySelector('strong').textContent+' · '+(index+1)+' de '+count();
    }
  }
  function render() {
    if(!tasks.length)return;
    const found=rankTasks(tasks,input.value,'',pins);
    if(!input.value.trim())found.sort((a,b)=>Number(pins.has(b.key))-Number(pins.has(a.key)));
    list.replaceChildren(...found.map(t=>row(t)));
    body.scrollTop=0;
    select(found.length?0:-1);
    status.textContent=!found.length?'Sin resultados. Prueba con otra palabra.':
      input.value.trim()?found.length+(found.length===1?' resultado':' resultados'):
      pins.size?'Tus atajos aparecen primero':'Tareas de tu espacio';
  }
  async function request(init={}) {
    const url=(init.method?'/actions/pins':'/actions')+'?view=quick';
    const response=await window.fetch(url,{...init,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','X-Lumina-CSRF':csrf}});
    if(!response.ok)throw new Error('tasks');
    const model=await response.json();
    for(const t of model.tasks) {
      if(!t.href.startsWith('/') || new URL(t.href,window.location.href).origin!==window.location.origin)throw new Error('route');
    }
    return model;
  }
  function update(model) {
    tasks=model.tasks;
    pins=new Set(model.pins);
    icons=model.icons;
    canPin=model.canPin;
    refreshHome();
    if(sheet.open)render();
  }
  async function load() {
    loading?.abort();
    const controller=new window.AbortController();
    loading=controller;
    retry.hidden=true;
    input.focus({preventScroll:true});
    status.textContent='Buscando tus tareas…';
    try {
      const model=await request({signal:controller.signal});
      if(!controller.signal.aborted && sheet.open)update(model);
    } catch {
      if(controller.signal.aborted || !sheet.open)return;
      status.textContent='No se pudieron cargar tus tareas. Revisa tu sesión o vuelve a intentarlo.';
      retry.hidden=false;
    }
  }
  async function pin(task,saved) {
    if(saving)return;
    saving=true;
    const top=body.scrollTop;
    const keepFocus=document.activeElement?.classList.contains('qt-pin');
    list.setAttribute('aria-busy','true');
    try {
      const model=await request({method:'POST',body:new URLSearchParams({_csrf:csrf,key:task.key,intent:saved?'unpin':'pin'})});
      loading?.abort();
      update(model);
      if(!sheet.open)return;
      body.scrollTop=top;
      status.textContent=task.title+(saved?' · Se quitó de tu inicio':' · Se fijó en tu inicio');
      const target=Array.from(list.children).find(li=>li.dataset.key===task.key);
      if(keepFocus && target && !input.matches(':focus')) {
        const button=target.querySelector('button');
        button?.focus({preventScroll:true});
        button?.scrollIntoView({block:'nearest'});
      }
    } catch {
      if(sheet.open)status.textContent='No se pudo confirmar el cambio. Vuelve a abrir el buscador.';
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
    input.value='';
    tasks=[];
    list.replaceChildren();
    fit();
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
  input.addEventListener('input',render);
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

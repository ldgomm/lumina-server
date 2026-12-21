// Deliberate submission only. Keep customer names out of links and browser storage.
(()=>{
  if(!window.fetch||!window.AbortController)return;
  let active;
  function clear(){
    if(!active)return;
    const {box,controller,results}=active;
    controller.abort();
    box.removeAttribute('aria-busy');
    results.replaceChildren();
    active=null;
  }
  function rows(html){
    const template=document.createElement('template');
    template.innerHTML=html;
    const safe=new Set(['p','ul','li','a','span','strong','small','svg','path']);
    for(const node of template.content.querySelectorAll('*')){
      if(!safe.has(node.localName)||node.getAttributeNames().some(k=>/^(on|style|src|target|xlink:)/i.test(k)))throw Error();
      if(node.localName==='a'){
        if(!/^\/bookings\/open\/[0-9a-f]{32}$/.test(node.getAttribute('href')))throw Error();
      }
    }
    return template.content;
  }
  async function lookup(form){
    clear();
    const box=form.closest('.ag-find'),results=box.querySelector('.ag-matches');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),9000);
    active={box,controller,results};
    const message=text=>{
      const note=document.createElement('p');
      note.setAttribute('role','status');
      note.textContent=text;
      results.replaceChildren(note);
    };
    box.setAttribute('aria-busy','true');
    message('Buscando en tu Agenda…');
    try{
      const reply=await fetch('/bookings/find',{cache:'no-store',credentials:'same-origin',mode:'same-origin',
        method:'POST',redirect:'error',headers:{Accept:'application/json'},body:new URLSearchParams(new FormData(form)),signal:controller.signal});
      if(active?.controller!==controller||!box.isConnected)return;
      if([401,403,423].includes(reply.status)){
        message('Vuelve a abrir la Agenda para comprobar tu acceso.');
        return;
      }
      if(!reply.ok||!reply.headers.get('content-type')?.startsWith('application/json'))throw Error();
      const result=await reply.json();
      if(active?.controller!==controller||!box.isConnected)return;
      if(typeof result.results!=='string'||!result.results)throw Error();
      results.replaceChildren(rows(result.results));
      if(form.contains(document.activeElement)){
        results.focus({preventScroll:true});
        if(results.getBoundingClientRect().top>innerHeight-185)results.scrollIntoView({block:'center',behavior:'instant'});
      }
    }catch{
      if(active?.controller===controller)message('No pudimos completar la búsqueda. Revisa tu conexión y pulsa Buscar otra vez.');
    }finally{
      clearTimeout(timeout);
      if(active?.controller===controller)box.removeAttribute('aria-busy');
    }
  }
  document.addEventListener('submit',event=>{
    if(event.defaultPrevented||!event.target.matches('.ag-find-form'))return;
    event.preventDefault();
    lookup(event.target);
  },true);
  function resetResults(event){
    const box=event.target.closest?.('.ag-find');
    if(!box)return;
    clear();
    box.querySelector('.ag-matches').replaceChildren();
  }
  for(const type of ['input','change'])document.addEventListener(type,resetResults);
  document.addEventListener('keydown',event=>{
    const box=event.target.closest?.('details.ag-find[open]');
    if(box&&event.key==='Escape'&&!event.defaultPrevented){
      event.preventDefault();
      box.open=false;
      box.querySelector('summary').focus();
    }
  });
  function hide(box){
    clear();
    box.querySelector('.ag-matches').replaceChildren();
    box.querySelector('[name=term_text]').value='';
  }
  document.addEventListener('toggle',e=>{
    if(e.target.matches('details.ag-find')&&!e.target.open)hide(e.target);
  },true);
  document.addEventListener('lumina:agenda',clear);
  function openFinder(){
    if(location.hash!=='#agenda-find')return;
    const box=document.querySelector('details.ag-find');
    if(!box||box.open)return;
    box.open=true;
    box.querySelector('[name=term_text]').focus({preventScroll:true});
    box.scrollIntoView({block:'start',behavior:'instant'});
  }
  window.addEventListener('hashchange',openFinder);
  window.addEventListener('pageshow',openFinder);
  openFinder();
  window.addEventListener('pagehide',()=>document.querySelectorAll('details.ag-find').forEach(hide));
})();

// Refresh the selected dates from the same authenticated, read-only view.
// Never retain reservations in history, prefetch availability or replay a form.
(()=>{
  'use strict';
  let board=document.querySelector('.ag-space[data-agenda-context]');
  const csrf=document.querySelector('meta[name=lumina-csrf]')?.content;
  if(!board||!csrf||location.pathname!=='/bookings'||!window.fetch||!window.AbortController||!history.pushState)return;
  const availability=Boolean(board.querySelector('.ag-query'));
  const allowedKeys=new Set(['tab','date','resource','span','page',...(availability?['time','units','nights']:['only'])]);
  const views=availability?['availability']:['day','next','pending'];
  const anchors=availability?['','#openings']:['','#agenda-calendar','#agenda-day','#upcoming'];
  function accepts(url){
    const query=url.searchParams;
    return url.origin===location.origin&&url.pathname==='/bookings'&&!url.username&&!url.password&&
      anchors.includes(url.hash)&&
      views.includes(query.get('tab')||'day')&&
      [...query.keys()].every(k=>allowedKeys.has(k)&&query.getAll(k).length===1);
  }
  const permitted=new Set(('div section nav details summary p h2 h3 article a small b strong label span button '+
    'form select option input br svg path').split(' '));
  function parse(html){
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content.firstElementChild;
    if(template.content.childElementCount!==1||!root.matches('div.ag-space')||
       board.dataset.agendaContext!==root.dataset.agendaContext||!root.querySelector(availability?'#openings':'#agenda-day,#upcoming'))throw Error();
    for(const el of root.querySelectorAll('*')){
      if(!permitted.has(el.localName)||el.getAttributeNames().some(name=>/^(on|style$|form|autofocus$|target$|src|xlink:)/i.test(name)))throw Error();
      if(!el.matches('form,a'))continue;
      const link=el.localName==='a';
      const dest=new URL(el.getAttribute(link?'href':'action'),location.href);
      if(dest.origin!==location.origin||dest.username||dest.password)throw Error();
      if(link){
        if(dest.pathname!=='/bookings'&&!/^\/assistant\/threads\/[^/]+$/.test(dest.pathname))throw Error();
      }else if(el.method==='get'){
        if(dest.pathname!=='/bookings'||!el.matches(availability?'.ag-query':'.ag-calendar-filter,.ag-by-resource'))throw Error();
      }else if(availability||el.method!=='post'||!/^\/bookings\/(approve|cancel|move|find)$/.test(dest.pathname)||
        el.querySelector('input[name=_csrf]')?.value!==csrf)throw Error();
    }
    return root;
  }
  const live=document.createElement('div');
  live.setAttribute('role','status');
  live.className='bs-sr';
  board.before(live);
  let request,shown=new URL(location.href);
  function cancel(){
    if(!request)return;
    request.abort();
    request=null;
    board.removeAttribute('inert');
    board.removeAttribute('aria-busy');
    document.dispatchEvent(new Event('lumina:agenda-end'));
  }
  function reveal(url,back){
    const section=board.querySelector(url.hash||(availability?'#openings':'#upcoming'))||board.querySelector('#agenda-calendar');
    const heading=section?.querySelector('.ag-inspection h3')?.textContent||section?.querySelector('h2')?.textContent;
    live.textContent=heading||'Agenda actualizada';
    if(!section||back)return;
    section.focus({preventScroll:true});
    section.scrollIntoView({block:'start',behavior:'instant'});
  }
  const edited=()=>window.luminaDraftExit?.changed?.()||board.querySelector('form[data-busy=yes]');
  async function read(url,back=false){
    cancel();
    const task=request=new AbortController();
    const deadline=setTimeout(()=>task.abort(),10000);
    board.setAttribute('aria-busy','true');
    if(back)board.setAttribute('inert','');
    live.textContent='';
    document.dispatchEvent(new Event('lumina:agenda-start'));
    try{
      const response=await fetch(url,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',
        signal:task.signal,headers:{Accept:'application/json','X-Lumina-Agenda':'1','X-Lumina-CSRF':csrf}});
      if(!response.ok||!response.headers.get('content-type')?.startsWith('application/json'))throw Error();
      const data=await response.json();
      if(request!==task||edited())return;
      // Google acknowledgements have their own observer in the full document.
      if(data.reload===true)throw Error();
      const next=parse(data.html);
      if(!back&&url.href!==location.href)history.pushState(null,'',url);
      shown=url;
      board.replaceWith(next);
      board=next;
      board.dispatchEvent(new Event('lumina:agenda',{bubbles:true}));
      reveal(url,back);
    }catch{
      if(request!==task||edited())return;
      // A role, session or software change requires a fresh document.
      board.hidden=true;
      if(back||url.href===location.href)location.reload();
      else location.assign(url.href);
    }finally{
      clearTimeout(deadline);
      if(request===task)cancel();
    }
  }
  // Wait for the existing draft and POST guards on document.
  window.addEventListener('click',event=>{
    const a=event.target.closest?.('a[href]');
    if(!a||event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||a.target||a.hasAttribute('download'))return;
    cancel();
    if(event.defaultPrevented||!board.contains(a)||edited()||a.getAttribute('href').startsWith('#'))return;
    const url=new URL(a.href);
    if(!accepts(url)||url.search===location.search)return;
    event.preventDefault();
    read(url);
  });
  window.addEventListener('submit',event=>{
    cancel();
    const form=event.target;
    if(event.defaultPrevented||!board.contains(form)||!form.matches(availability?'form[method=get].ag-query':'form[method=get].ag-calendar-filter,form[method=get].ag-by-resource'))return;
    const url=new URL(form.action);
    url.search=new URLSearchParams(new FormData(form));
    if(!accepts(url))return;
    event.preventDefault();
    if(edited())window.luminaDraftExit?.leave(url);
    else read(url);
  });
  // A changed group size, stay or time invalidates every old slot.
  // Do not let the last results look like a reply to the new criteria.
  function criteria(form){
    if(!availability||!form?.matches('.ag-query'))return;
    const slots=board.querySelector('#openings');
    if(!slots)return;
    const changed=[...form.querySelectorAll('input[name]')].some(el=>el.value!==el.defaultValue);
    slots.hidden=changed;
    let note=board.querySelector('.ag-recheck');
    if(changed&&!note){
      note=document.createElement('p');
      note.className='ag-detail ag-recheck';
      note.setAttribute('role','status');
      form.after(note);
      note.textContent='Pulsa «Consultar cupos» para ver los horarios con estos datos.';
    }else if(!changed)note?.remove();
  }
  for(const type of ['input','change'])document.addEventListener(type,event=>{
    if(!board.contains(event.target))return;
    cancel();
    criteria(event.target.form);
  });
  window.addEventListener('pageshow',()=>criteria(board.querySelector('.ag-query')));
  window.addEventListener('pagehide',cancel);
  window.addEventListener('pageshow',e=>{
    if(e.persisted&&(board.hidden||location.search!==shown.search))location.reload();
  });
  window.addEventListener('popstate',()=>{
    cancel();
    const next=new URL(location.href);
    if(next.search===shown.search){shown=next;return;}
    if(edited()){
      // Restore the address while the owner decides whether to leave the draft.
      history.pushState(null,'',shown);
      window.luminaDraftExit?.leave(next);
      return;
    }
    if(accepts(next))read(next,true);
    else location.reload();
  });
})();

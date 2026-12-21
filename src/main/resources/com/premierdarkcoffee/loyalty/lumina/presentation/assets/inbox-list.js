// The inbox is a GET view. Always request current, authorized rows and counts.
// Only the URL goes into history. Conversations and POSTs use normal navigation.
(()=>{
  let box=document.querySelector('.case-inbox[data-inbox-context]');
  const csrf=document.querySelector('meta[name=lumina-csrf]')?.content;
  if(!box||!csrf||!/^\/(?:agency\/)?requests$/.test(location.pathname)||
     !window.fetch||!window.AbortController||!history.pushState)return;
  const start=new URL(location.href);
  const same=url=>url.origin===start.origin&&url.pathname===start.pathname&&!url.hash&&
    !url.username&&!url.password&&!url.searchParams.has('saved')&&
    url.searchParams.getAll('company').length<=1&&url.searchParams.get('company')===start.searchParams.get('company');
  const status=document.createElement('div');
  status.className='inbox-feedback';
  status.setAttribute('role','status');
  box.before(status);

  function parse(html){
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content.firstElementChild;
    if(template.content.childElementCount!==1||!root.matches('div.case-inbox')||
       root.dataset.inboxContext!==box.dataset.inboxContext||!root.querySelector('.inbox-list form.inbox-filters'))throw Error();
    const allowed=new Set('div section header nav form label span input select option button details summary a h2 p b small strong ul li mark time progress svg path'.split(' '));
    for(const el of template.content.querySelectorAll('*')){
      if(!allowed.has(el.localName)||el.getAttributeNames().some(a=>/^(on|style$|form|autofocus$|target$|src|xlink:)/i.test(a)))throw Error();
      if(el.matches('a,form')){
        const url=new URL(el.getAttribute(el.matches('a')?'href':'action'),location.href);
        if(url.origin!==start.origin)throw Error();
        if(el.localName==='form'){
          if(el.matches('.inbox-filters')?el.method!=='get'||url.pathname!==start.pathname:
             el.method!=='post'||!/^\/(?:agency\/)?requests\/cases\/(work|ai|order)\/[^/]+\/folder$/.test(url.pathname)||
             el.querySelector('input[name=_csrf]')?.value!==csrf)throw Error();
        }
      }
    }
    return root;
  }

  let request,displayed=location.search;
  function cancel(){
    if(!request)return;
    request.abort();
    request=null;
    box.removeAttribute('aria-busy');
    box.removeAttribute('inert');
    document.dispatchEvent(new Event('lumina:inbox-end'));
  }
  function reveal(kind){
    const totals=box.querySelector('.inbox-totals');
    const heading=box.querySelector('h2');
    const count=box.querySelector('.workday-paging p')?.textContent||'Sin resultados';
    status.textContent=heading.textContent+'. '+count+'. '+totals.querySelector('span').textContent;
    if(kind==='history')return;
    const focus=kind==='folder'?heading:kind==='area'?box.querySelector('.inbox-tabs [aria-current]'):
      kind==='response'?box.querySelector('.inbox-response-menu'+(matchMedia('(min-width:441px)').matches?' [aria-current]':' summary')):totals;
    const target=focus||totals;
    if(target.tabIndex<0)target.tabIndex=-1;
    target.focus({preventScroll:true});
    const bounds=target.getBoundingClientRect();
    if(bounds.top<96||bounds.bottom>innerHeight-132)target.scrollIntoView({block:'center',behavior:'instant'});
  }
  async function update(url,kind){
    cancel();
    const controller=request=new AbortController(),back=kind==='history';
    box.setAttribute('aria-busy','true');
    if(back)box.setAttribute('inert','');
    status.textContent='';
    document.dispatchEvent(new Event('lumina:inbox-start'));
    const deadline=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(url,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',
        signal:controller.signal,headers:{Accept:'application/json','X-Lumina-Inbox':'1','X-Lumina-CSRF':csrf}});
      if(!response.ok||!response.headers.get('content-type')?.startsWith('application/json'))throw Error();
      const data=await response.json();
      if(request!==controller)return;
      const next=parse(data.html);
      if(!back&&url.href!==location.href)history.pushState(null,'',url);
      displayed=url.search;
      box.parentElement.querySelector(':scope > .notice[role="status"]')?.remove();
      box.replaceWith(next);
      box=next;
      document.dispatchEvent(new Event('lumina:inbox'));
      reveal(kind);
    }catch{
      // A new login, permissions or software version require a fresh shell.
      if(request===controller){
        box.hidden=true;
        if(back||url.href===location.href)location.reload();
        else location.assign(url);
      }
    }finally{
      clearTimeout(deadline);
      if(request===controller)cancel();
    }
  }
  document.addEventListener('click',event=>{
    const link=event.target.closest?.('a[href]');
    if(!link||event.defaultPrevented||event.button||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||
       link.hasAttribute('download')||link.target||!box.contains(link))return;
    const url=new URL(link.href);
    if(!same(url)){cancel();return;}
    event.preventDefault();
    update(url,link.closest('.inbox-folders')?'folder':link.closest('.inbox-tabs')?'area':
      link.closest('.inbox-when')?'response':'results');
  });
  document.addEventListener('submit',event=>{
    const form=event.target;
    if(event.defaultPrevented||!box.contains(form))return;
    if(!form.matches('.inbox-filters[method=get]')){cancel();return;}
    const url=new URL(form.action);
    url.search=new URLSearchParams(new FormData(form));
    if(!same(url))return;
    event.preventDefault();
    update(url,'results');
  });
  // Typing a new search while an earlier one is in flight must keep the new text.
  document.addEventListener('input',event=>{if(request&&box.contains(event.target))cancel();});
  window.addEventListener('pagehide',cancel);
  window.addEventListener('pageshow',event=>{
    if(event.persisted&&(box.hidden||location.search!==displayed))location.reload();
  });
  window.addEventListener('popstate',()=>{
    cancel();
    if(location.search===displayed)return;
    const url=new URL(location.href);
    if(same(url))update(url,'history');
    else location.reload();
  });
})();

// Compare two opaque revisions while the inbox is visible. A check never
// inserts, marks as read or submits messages. Refresh a WhatsApp panel after
// a reply, when delivery changes or when the inactivity timer expires.
(() => {
  'use strict';
  const desk=document.querySelector('.ia-desk[data-activity],.web-desk[data-activity]');
  if(!desk || !window.fetch || !window.AbortController || !('content' in document.createElement('template')))return;
  const path=location.pathname+location.search;
  const web=desk.classList.contains('web-desk');
  const list=()=>desk.querySelector('#conversaciones');
  const chat=()=>desk.querySelector('#mensajes:has(.ia-transcript,.web-transcript)');
  const log='.ia-transcript,.web-transcript';
  const field='.ia-answer textarea,.web-answer textarea,textarea[data-unsent]';
  if(!CSS.supports('selector(:has(*))')||!list())return;
  const version=/^[\w-]{43}\.[\w-]{43}\.[\w-]{43}$/;
  const sending=()=>!web&&Boolean(chat()?.querySelector('[data-ia-sending]'));
  let posting=false;
  let stamp=desk.dataset.activity;
  if(!version.test(stamp))return;
  let timer,request,failures=0,stopped=false,away=false,notified=false;
  const ready=()=>!away&&!document.hidden&&navigator.onLine!==false&&!stopped&&
    desk.isConnected&&location.pathname+location.search===path;
  window.luminaDraftExit?.track(()=>Boolean(chat()?.querySelector('[data-unsent]')?.value));

  // Keep the line being edited still when a notice appears above it, including
  // on mobile browsers without scroll anchoring.
  function keepPosition(change){
    const anchor=document.activeElement;
    if(!anchor?.matches('textarea,input[type=search]')||!desk.contains(anchor))return change();
    const top=anchor.getBoundingClientRect().top;
    change();
    const delta=anchor.getBoundingClientRect().top-top;
    if(Math.abs(delta)>=1)window.scrollBy({top:delta,behavior:'instant'});
  }
  function banner(panel,text,action,kind='update'){
    if(!panel)return;
    let note=panel.querySelector('.conversation-news');
    if(!text){note?.remove();return;}
    if(note?.dataset.mode===kind&&note.firstChild.textContent===text)return;
    if(!note){
      note=document.createElement('div');
      note.className='conversation-news';
      const title=document.createElement('span'),button=document.createElement('button');
      title.setAttribute('role','status');
      button.type='button';
      button.className='secondary';
      note.append(title,button);
      const history=panel.querySelector(log);
      if(history)history.after(note);
      else panel.querySelector('.ia-peers,.web-rows').before(note);
    }
    if(note.firstChild.textContent!==text)note.firstChild.textContent=text;
    note.dataset.mode=kind;
    note.lastChild.hidden=!action;
    note.lastChild.textContent=action||'';
  }
  function updated(panel,message){
    banner(panel,message,'','done');
    const notice=panel.querySelector('.conversation-news');
    setTimeout(()=>{if(notice?.dataset.mode==='done'&&notice.isConnected)keepPosition(()=>notice.remove());},6000);
  }
  function announce(changes){
    if(changes.list)banner(list(),'Hay actividad nueva en la bandeja.','Actualizar lista');
    if(changes.chat&&chat())banner(chat(),'Esta conversación cambió.','Ver cambios');
    notified=chat()?changes.chat:changes.list;
  }

  function parse(html,selector) {
    // Only same-origin, server-rendered conversation panels are accepted.
    // Inspect the inert fragment before mounting a form or any user text.
    const template=document.createElement('template');
    template.innerHTML=html;
    const root=template.content.firstElementChild;
    if(template.content.childElementCount!==1||!root.matches(selector))throw Error();
    const allowed=new Set('section h2 div nav form label span input small strong b button textarea p time ol li a'.split(' '));
    const graphic=new Set('class viewBox width height fill stroke stroke-width stroke-linecap stroke-linejoin aria-hidden d'.split(' '));
    for(const el of template.content.querySelectorAll('*')){
      if(el.localName==='svg'||el.localName==='path'){
        if(!el.closest('.conversation-head>a')||[...el.attributes].some(a=>!graphic.has(a.name)))throw Error();
        continue;
      }
      const disclosure=!web&&el.matches('details.ia-bookings,details.ia-bookings>summary')&&el.closest('#mensajes');
      if(!disclosure&&!allowed.has(el.localName)||[...el.attributes].some(a=>/^(on|style$|formaction$|autofocus$|form$|target$)/i.test(a.name)))throw Error();
      if(el.matches('a,form')){
        const target=new URL(el.getAttribute(el.matches('a')?'href':'action'),location.href);
        const booking=!web&&el.localName==='a'&&el.closest('#mensajes .ia-bookings')&&
          (/^\/bookings\/open\/[0-9a-f]{32}$/.test(target.pathname)&&!target.search&&!target.hash||
            target.pathname==='/bookings'&&/^\?tab=google&reference=[0-9A-F]{10}$/.test(target.search)&&target.hash==='#calendar-check');
        if(target.origin!==location.origin||target.username||target.password||
          !booking&&!/^\/assistant\/(?:web|thread|threads(?:\/\d+)?)$/.test(target.pathname))throw Error();
      }
      if(el.matches('form[method="post"]')&&el.querySelector('[name=_csrf]')?.value!==document.querySelector('meta[name=lumina-csrf]')?.content)throw Error();
    }
    return root;
  }
  function keepText(previous,next){
    if(!previous?.value)return;
    next.value=previous.value;
    next.dispatchEvent(new Event('input',{bubbles:true}));
    next.setSelectionRange(previous.selectionStart,previous.selectionEnd,previous.selectionDirection);
    next.scrollTop=previous.scrollTop;
  }
  function restore(panel,previous){
    let next=panel.querySelector(field);
    if(previous?.value&&!next){
      // A lease, timeout or a change of handler may have closed the form.
      // Leave a local, copyable draft without creating a submit action.
      const label=document.createElement('label');
      label.className='conversation-unsent';
      label.textContent='Tu respuesta sin enviar';
      next=document.createElement('textarea');
      next.readOnly=true;
      next.dataset.unsent='';
      next.rows=3;
      label.append(next);
      (panel.querySelector('.card')||panel).append(label);
    }
    if(next)keepText(previous,next);
    return next;
  }
  function apply(data,part,automatic=false,accepted=false){
    if(!version.test(data.stamp)||!Number.isSafeInteger(data.now))throw Error();
    const [scope,rows,turn]=stamp.split('.');
    const [next,items,message]=data.stamp.split('.');
    if(scope!==next||Boolean(data.chat)!==Boolean(chat()))throw Error();
    const active=document.activeElement;
    const updating=part==='chat';
    const panel=updating?chat():list();
    const changed=updating?message!==turn:items!==rows;
    if(!changed){
      updated(panel,'Sin cambios.');
    }else if(updating){
      const fragment=parse(data.chat,web?'section.card':'#mensajes.ia-history');
      const history=fragment.querySelector(log);
      if(panel.querySelector('.ia-bookings[open]'))fragment.querySelector('.ia-bookings')?.setAttribute('open','');
      if(!history)throw Error();
      const previous=panel.querySelector(field);
      const searchField=panel.querySelector('.mf-panel:not([hidden]) .mf-query');
      const search=searchField?{query:searchField.value,focus:active===searchField}:null;
      if(web)panel.replaceChildren(fragment);
      else panel.replaceWith(fragment);
      const current=chat();
      current.dispatchEvent(new CustomEvent('lumina:chat',{bubbles:true,detail:{search}}));
      const input=restore(current,accepted?null:previous);
      if(!current.querySelector('.mf-root'))history.scrollTop=history.scrollHeight;
      if(!accepted&&!sending())updated(current,previous?.value?(input?.readOnly?'Puedes copiar tu borrador.':'Tu texto sigue aquí. Revisa el chat.'):'Conversación actualizada.');
      if((active===previous||accepted&&panel.contains(active))&&input)input.focus({preventScroll:true});
      else if(!automatic&&!search?.focus&&(!active?.isConnected||active===document.body)){
        history.focus({preventScroll:true});
        history.scrollIntoView({block:'center',behavior:'instant'});
      }
    }else{
      const fragment=parse(data.list,'#conversaciones');
      const filter=panel.querySelector('input[name=q]'),input=fragment.querySelector('input[name=q]');
      if(filter&&!input)throw Error();
      panel.replaceWith(fragment);
      if(filter){input.value=filter.value;keepText(filter,input);}
      updated(fragment,'Bandeja actualizada.');
      if(active===filter)input.focus({preventScroll:true});
      else if(!automatic&&(!active?.isConnected||active===document.body)){
        fragment.tabIndex=-1;
        fragment.focus({preventScroll:true});
        fragment.scrollIntoView({block:'start',behavior:'instant'});
      }
    }
    // A list refresh must never advance the stamp of an unseen message.
    stamp=[scope,updating?rows:items,updating?message:turn].join('.');
    desk.dataset.activity=stamp;
    if(!web)desk.dataset.iaNow=String(data.now);
    desk.dispatchEvent(new Event('lumina:desk'));
    if(!automatic)announce({list:updating&&rows!==items,chat:!updating&&turn!==message});
  }

  function plan(delay){
    clearTimeout(timer);
    if(!ready()||request||posting)return;
    if(sending()){
      timer=setTimeout(()=>read('delivery'),Math.min(12000,800*2**Math.min(failures,4)));
    }else if(!notified){
      const wait=failures?Math.min(150000,15000*2**failures):20000;
      timer=setTimeout(()=>read(),delay??wait+Math.floor(Math.random()*3000));
    }
  }
  function cancel(){
    clearTimeout(timer);
    request?.abort();
    request=null;
    desk.removeAttribute('aria-busy');
  }
  function unavailable(){
    stopped=true;
    const target=chat()||list();
    banner(target,'El acceso o la conversación cambió. Vuelve a abrir Lúmina IA.','','stopped');
    for(const button of desk.querySelectorAll('#mensajes form[method="post"] button[type=submit]'))button.disabled=true;
    for(const link of desk.querySelectorAll('.conversation-refresh')){
      link.href='/assistant';
      link.removeAttribute('aria-label');
      link.removeAttribute('title');
      link.classList.remove('conversation-refresh');
      link.textContent='Volver a Lúmina IA';
    }
  }
  async function read(part){
    if(!ready()||request||posting)return;
    if(desk.querySelector('form[data-busy]')){plan();return;}
    clearTimeout(timer);
    const call=new AbortController();
    request=call;
    const deadline=setTimeout(()=>call.abort(),10000);
    const automatic=part==='timer'||part==='delivery';
    if(part&&!automatic)desk.setAttribute('aria-busy','true');
    try{
      const res=await fetch(path,{method:'GET',cache:'no-store',credentials:'same-origin',
        redirect:'error',signal:call.signal,headers:{Accept:'application/json','X-Lumina-Activity':(part?'read ':'check ')+stamp}});
      if(request!==call||!ready())return;
      if([400,401,403,404,409,423].includes(res.status)){unavailable();return;}
      if(!res.ok||!res.headers.get('content-type')?.startsWith('application/json'))throw Error();
      const data=await res.json();
      if(request!==call||!ready()||desk.querySelector('form[data-busy]'))return;
      if(automatic){
        if(!version.test(data.stamp)||!Number.isSafeInteger(data.now))throw Error();
        const [scope,rows,turn]=stamp.split('.');
        const [fresh,items,message]=data.stamp.split('.');
        if(scope!==fresh||Boolean(data.chat)!==Boolean(chat()))throw Error();
        const expired=panel=>Array.from(panel?.querySelectorAll('[data-ia-due]')||[])
          .some(el=>Number(el.dataset.iaDue)<=data.now);
        const updateChat=(sending()||expired(chat()))&&turn!==message;
        const updateList=(part==='delivery'||expired(list()))&&rows!==items;
        keepPosition(()=>{
          if(updateChat)apply(data,'chat',true);
          if(updateList)apply(data,'list',true);
          if(updateChat||updateList)announce({list:!updateList&&rows!==items,chat:!updateChat&&turn!==message});
        });
      }
      else if(part)apply(data,part);
      else{
        if(typeof data.list!=='boolean'||typeof data.chat!=='boolean')throw Error();
        const retries=desk.querySelectorAll('.conversation-news[data-mode=retry]');
        if(data.chat||data.list||retries.length)keepPosition(()=>{
          for(const n of retries)n.remove();
          announce(data);
        });
      }
      failures=0;
    }catch{
      if(request!==call||!ready())return;
      failures++;
      if(part||failures>1)keepPosition(()=>banner(part==='list'?list():chat()||list(),
        'No pudimos comprobar los cambios.','Reintentar','retry'));
    }finally{
      clearTimeout(deadline);
      if(request===call){
        request=null;
        desk.removeAttribute('aria-busy');
        plan();
      }
    }
  }
  if(!web)desk.addEventListener('lumina:return-due',()=>read('timer'));
  desk.addEventListener('click',event=>{
    // Follow only a disclosure the reader opened. Restoring its open state
    // during a chat refresh must not move a draft or a search result.
    const bookings=!web&&event.target.closest('#mensajes .ia-bookings>summary')?.parentElement;
    if(bookings&&!bookings.open&&!event.defaultPrevented)requestAnimationFrame(()=>{
      if(bookings.isConnected&&bookings.open)bookings.querySelector('li')?.scrollIntoView({block:'nearest',behavior:'instant'});
    });
    const target=event.target.closest('.conversation-refresh,.conversation-news button');
    if(!target||stopped||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    if(desk.hasAttribute('aria-busy'))return;
    const fromList=list().contains(target);
    if(navigator.onLine===false){
      banner(fromList?list():chat(),'Sin conexión. Tu texto sigue en esta página.','Reintentar','retry');
      return;
    }
    // A user request takes priority over a background check.
    cancel();
    read(fromList?'list':'chat');
  });
  // A POST is always initiated by the agent pressing Send. A delayed response,
  // a visibility change or a lost acknowledgement can only trigger reads.
  desk.addEventListener('submit',async event=>{
    if(event.defaultPrevented)return;
    const form=event.target;
    if(posting){event.preventDefault();return;}
    cancel();
    if(web||!form.matches('#mensajes form.ia-answer')){plan();return;}
    event.preventDefault();
    if(!ready()){
      if(navigator.onLine===false)banner(chat(),'Sin conexión. Tu texto sigue aquí. Cuando vuelvas a tener señal, pulsa Enviar.','','offline');
      return;
    }
    const button=form.querySelector('button[type=submit]');
    if(button.disabled||sending()){plan();return;}
    const input=form.querySelector('textarea');
    const body=new URLSearchParams(new FormData(form));
    body.set('live_scope',stamp.split('.')[0]);
    const call=new AbortController(),timeout=setTimeout(()=>call.abort(),15000);
    posting=true;
    button.disabled=input.readOnly=true;
    button.textContent='Enviando…';
    try{
      const pathToReply=new URL(form.getAttribute('action'),location.href);
      if(pathToReply.origin!==location.origin||pathToReply.pathname!=='/assistant/thread')throw Error();
      const res=await fetch(pathToReply,{method:'POST',body,credentials:'same-origin',redirect:'error',
        cache:'no-store',signal:call.signal,headers:{Accept:'application/json'}});
      if([401,403,404,423].includes(res.status)){unavailable();return;}
      if(!res.headers.get('content-type')?.startsWith('application/json'))throw Error();
      const data=await res.json();
      if(typeof data.accepted!=='boolean'||data.accepted!==res.ok||!form.isConnected)throw Error();
      if(!data.accepted&&data.stamp===stamp){
        banner(chat(),'No se envió el mensaje. Revisa el texto y el estado del chat.','Ver cambios','retry');
        return;
      }
      apply(data,'chat',true,data.accepted);
      if(!form.isConnected&&data.stamp.split('.')[1]!==stamp.split('.')[1])apply(data,'list',true);
      notified=false;
      failures=0;
    }catch{
      if(form.isConnected)banner(chat(),'No se pudo confirmar el envío. Revisa el chat antes de repetirlo.','Ver cambios','retry');
    }finally{
      clearTimeout(timeout);
      posting=false;
      if(form.isConnected){
        input.readOnly=false;
        button.disabled=stopped||Boolean(form.querySelector('[data-ia-until][data-closed]'));
        button.textContent='Enviar por WhatsApp';
      }
      plan();
    }
  });
  document.addEventListener('visibilitychange',()=>document.hidden?cancel():plan(500));
  window.addEventListener('offline',cancel);
  window.addEventListener('online',()=>plan(500));
  window.addEventListener('pagehide',()=>{away=true;cancel();});
  window.addEventListener('pageshow',event=>{away=false;if(event.persisted)plan(500);});
  plan();
})();

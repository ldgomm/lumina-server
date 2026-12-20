(() => {
  'use strict';
  const form=document.querySelector('form[data-session]'),field=document.querySelector('#consulta');
  const log=document.querySelector('[role=log]'),note=document.querySelector('[role=status]'),button=form.querySelector('button');
  const starters=document.querySelector('.starters'),counter=document.querySelector('[data-count]');
  const latest=document.querySelector('[data-latest]');
  const labels={visitor:'Tú',ai:'Asistente',team:'Equipo'};
  let unread=0;
  const atEnd=()=>log.scrollHeight-log.clientHeight-log.scrollTop<=18;
  function indicate(amount){
    unread=amount;
    latest.hidden=!unread;
    latest.textContent=unread===1?'1 mensaje nuevo ↓':unread+' mensajes nuevos ↓';
  }
  latest.addEventListener('click',()=>{
    log.scrollTop=log.scrollHeight;
    indicate(0);log.focus({preventScroll:true});
  });
  log.addEventListener('scroll',()=>{if(unread&&atEnd())indicate(0);},{passive:true});
  let after=0,pending=null,active=null,closed=false,mode=false,timer;
  let checkOnce=false,interrupted=false;
  const offline=()=>navigator.onLine===false;
  const status=()=>mode?'Atiende el equipo. Deja esta página abierta.':'Evita datos sensibles. Recargar inicia otro chat.';
  function connection(){
    if(closed)return;
    button.disabled=offline()||Boolean(active?.turn);
    if(offline()){
      clearTimeout(timer);
      note.textContent=pending?'Sin conexión. Comprobaremos el envío al volver.':
        'Sin conexión. Puedes escribir aquí y enviar cuando vuelvas a tener internet.';
    }
  }
  function count(){
    counter.textContent=String(field.value.length);
    if(starters)starters.hidden=Boolean(after||field.value||closed);
    if(!active?.turn)button.textContent=pending?.body===field.value.trim()?'Reintentar':'Enviar';
  }
  field.addEventListener('input',count);
  field.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.shiftKey||
        event.altKey||event.ctrlKey||event.metaKey||event.defaultPrevented)return;
    event.preventDefault();
    if(!event.repeat&&field.value.trim())form.requestSubmit();
  });
  starters?.addEventListener('click',event=>{
    const target=event.target.closest('[data-question]');
    if(!target||closed||active?.turn||field.value)return;
    field.value=target.dataset.question;
    count();field.focus();
  });
  function append(entry){
    if(entry.seq<=after)return;
    const bubble=document.createElement('p'),author=document.createElement('small');
    author.textContent=labels[entry.author];
    bubble.className=entry.author;
    bubble.dir='auto';
    bubble.append(author,document.createTextNode(entry.body));
    log.append(bubble);
    after=entry.seq;
    return bubble;
  }
  function schedule(){
    clearTimeout(timer);
    if(closed||active||offline()||document.hidden)return;
    if(pending&&checkOnce)timer=setTimeout(()=>exchange(null),4000);
    else if(after&&!pending)timer=setTimeout(()=>exchange(null),mode?5000:15000);
  }
  async function exchange(turn){
    if(closed||active?.turn||!turn&&active||offline())return;
    // An update is read-only. A send takes precedence and requests any unseen
    // messages too. A late response must not overwrite the newer request.
    active?.controller.abort();
    const verify=!turn&&pending;
    const request={turn,controller:new AbortController()};
    if(turn||verify)checkOnce=false;
    active=request;
    clearTimeout(timer);
    const timeout=setTimeout(()=>request.controller.abort(),turn?65000:12000);
    if(turn){
      note.textContent='Enviando…';field.readOnly=true;button.disabled=true;
      button.textContent='Enviando';form.setAttribute('aria-busy','true');
    }
    if(verify)note.textContent='Comprobando si llegó tu mensaje…';
    try{
      const response=await fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json'},signal:request.controller.signal,
        body:JSON.stringify({token:form.dataset.session,after:String(after),...turn,
          ...(verify?{receipt:verify.message}:{}),action:turn?'send':'updates'})});
      const data=await response.json();
      if(active!==request)return;
      if(!response.ok){
        if([403,404,410].includes(response.status))closed=true;
        note.textContent=closed?'El chat ya no está disponible. Recarga la página.':data.message||'Vuelve a intentarlo.';
        return;
      }
      const received=verify&&pending===verify&&data.received===true;
      const follow=turn||atEnd();
      let first=null,fresh=0;
      for(const message of data.messages){
        const bubble=append(message);
        if(bubble&&message.author!=='visitor'){
          first??=bubble;
          fresh++;
        }
      }
      mode=data.human;
      closed=Boolean(data.closed);
      if(turn||received){
        if(turn||field.value.trim()===verify.body)field.value='';
        pending=null;
      }
      if(starters&&after)starters.hidden=true;
      note.textContent=closed?'Este chat llegó a su límite. Recarga para iniciar otro.':
        received?'Mensaje recibido. '+status():verify?'No pudimos confirmar tu envío. Reintenta con el mismo texto.':status();
      if(follow){
        // Long replies start within view. Incoming updates never move a reader
        // who has scrolled up to consult earlier messages.
        log.scrollTop=first?Math.max(0,first.offsetTop-9):log.scrollHeight;
        indicate(0);
      }else if(fresh)indicate(unread+fresh);
    }catch{
      if(active===request){
        if(turn)checkOnce=true;
        note.textContent=turn||verify?'No se pudo confirmar el envío. Reintenta con el mismo texto.':
          'Conexión interrumpida. Volveremos a consultar el chat.';
      }
    }finally{
      clearTimeout(timeout);
      if(active===request){
        active=null;
        button.disabled=closed;field.readOnly=closed;
        form.removeAttribute('aria-busy');
        count();connection();
        if(turn&&!closed&&(document.activeElement===document.body||form.contains(document.activeElement)))field.focus({preventScroll:true});
        if(interrupted&&!offline()){interrupted=false;resume();}
        else schedule();
      }
    }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const body=field.value.trim();
    if(!body||closed||active?.turn||offline())return;
    if(pending?.body!==body)pending={message:crypto.randomUUID(),body};
    exchange(pending);
  });
  function resume(){
    if(closed||active)return;
    interrupted=false;
    if(!document.hidden&&!offline()&&(after||pending))exchange(null);
    else schedule();
  }
  window.addEventListener('offline',()=>{
    interrupted=Boolean(active);
    if(active?.turn)checkOnce=true;
    active?.controller.abort();
    connection();
  });
  window.addEventListener('online',()=>{
    if(!closed&&!active)note.textContent=pending?'Comprobando si llegó tu mensaje…':status();
    connection();resume();
  });
  document.addEventListener('visibilitychange',resume);
  count();connection();
})();

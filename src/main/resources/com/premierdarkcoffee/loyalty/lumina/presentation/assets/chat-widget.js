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
  let interrupted=false;
  // The device holds a random capability, never personal data or session tokens.
  const remember=document.querySelector('[data-remember]');
  const localKey=remember&&'chat-memory-v1:'+location.pathname;
  let device,forgetting=false;
  if(remember){
    try{
      device=window.localStorage.getItem(localKey)||undefined;
      remember.checked=Boolean(device);
      remember.closest('label').hidden=false;
    }catch{}
    remember.addEventListener('change',async()=>{
      if(remember.checked){
        try{
          const fresh=crypto.randomUUID();
          window.localStorage.setItem(localKey,fresh);
          device=fresh;
          note.textContent='Se recordarán tu nombre y gustos desde tu próximo mensaje. Desmarca para borrarlos.';
        }catch{remember.checked=false;note.textContent='Este navegador solo permite recordar durante el chat.';}
        return;
      }
      if(!device)return;
      forgetting=true;
      remember.disabled=button.disabled=true;
      try{
        const response=await fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',
          headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
          body:JSON.stringify({token:form.dataset.session,action:'forget',device})});
        if(!response.ok||!(await response.json()).forgotten)throw Error();
        device=undefined;
        window.localStorage.removeItem(localKey);
        note.textContent='Nombre y gustos olvidados. El historial de este chat se conserva.';
      }catch{
        remember.checked=Boolean(device);
        note.textContent='No se pudo confirmar el borrado. Recarga la página y vuelve a intentarlo.';
      }finally{forgetting=false;connection();}
    });
    window.addEventListener('storage',event=>{
      if(event.key===localKey||event.key===null){
        device=event.newValue||undefined;
        remember.checked=Boolean(device);
      }
    });
  }
  // A first receipt can arrive while the reply still holds its 90 s lease.
  // Only read acknowledgements. Sending always requires a visitor action.
  const delays=[4000,8000,15000,30000,35000];
  let nextCheck=delays.length;
  function watchReceipt(){nextCheck=0;}
  const offline=()=>navigator.onLine===false;
  const status=()=>mode?'Atiende el equipo. Deja esta página abierta.':'Evita datos sensibles. Recargar inicia otro chat.';
  // Keep a provisional bubble separate from the messages acknowledged by
  // the server. The visitor can edit the next draft during the whole turn.
  let provisional=null,restored=false,original='';
  const retry=document.createElement('button');
  retry.type='button';
  retry.textContent='Reintentar anterior';
  retry.addEventListener('click',()=>{
    if(!pending||active||offline()||closed)return;
    field.focus({preventScroll:true});
    exchange(pending);
  });
  function progress(){
    if(!pending||restored){
      provisional?.remove();
      provisional=null;
      return;
    }
    const sending=Boolean(active?.turn),checking=Boolean(active);
    const state=sending?'Enviando…':checking?'Comprobando…':'Sin confirmar';
    if(!provisional){
      provisional=document.createElement('p');
      provisional.className='sending-message';
      provisional.dir='auto';
      provisional.append(document.createElement('small'),document.createTextNode(original),retry);
      log.append(provisional);
    }
    const label=provisional.firstChild;
    if(label.textContent!=='Tú · '+state)label.textContent='Tú · '+state;
    retry.hidden=checking||closed;
    retry.disabled=offline()||checking||closed;
  }
  function begin(){
    restored=false;
    field.value='';
  }
  function restore(){
    if(!pending||field.value)return;
    field.value=original;
    restored=true;
  }
  function feedback(){
    if(nextCheck<delays.length)return 'Envío sin confirmar. Volveremos a comprobar si llegó.';
    return restored?'No se pudo confirmar el envío. Reintenta con el mismo texto.':
      'Envío sin confirmar. Puedes reintentar el anterior o enviar tu borrador.';
  }
  function connection(){
    progress();
    if(remember)remember.disabled=forgetting||Boolean(pending)||Boolean(active?.turn)||offline();
    if(closed)return;
    button.disabled=forgetting||offline()||Boolean(active?.turn);
    if(offline()){
      clearTimeout(timer);
      note.textContent=pending?'Sin conexión. Comprobaremos el envío al volver.':
        'Sin conexión. Puedes escribir aquí y enviar cuando vuelvas a tener internet.';
    }
  }
  function count(){
    counter.textContent=String(field.value.length);
    if(starters)starters.hidden=Boolean(after||field.value||pending||closed);
    progress();
    if(!active?.turn)button.textContent=pending?.body===field.value.trim()?'Reintentar':'Enviar';
  }
  field.addEventListener('input',()=>{
    if(restored){
      restored=false;
      if(!offline()&&!active)note.textContent=feedback();
    }
    count();
  });
  field.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.shiftKey||
        event.altKey||event.ctrlKey||event.metaKey||event.defaultPrevented)return;
    event.preventDefault();
    if(!event.repeat&&!button.disabled&&field.value.trim())form.requestSubmit();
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
    if(pending&&nextCheck<delays.length){
      timer=setTimeout(()=>{if(!document.hidden)exchange(null);},delays[nextCheck]);
    }
    else if(after&&!pending)timer=setTimeout(()=>exchange(null),mode?5000:15000);
  }
  async function exchange(turn){
    if(closed||active?.turn||!turn&&active||offline())return;
    // An update is read-only. A send takes precedence and requests any unseen
    // messages too. A late response must not overwrite the newer request.
    active?.controller.abort();
    const verify=!turn&&pending;
    const request={turn,controller:new AbortController()};
    if(turn)nextCheck=delays.length;
    else if(verify&&nextCheck<delays.length)nextCheck++;
    active=request;
    if(remember&&turn)remember.disabled=true;
    clearTimeout(timer);
    const timeout=setTimeout(()=>request.controller.abort(),turn?65000:12000);
    if(turn){
      note.textContent='Enviando… Puedes escribir tu próximo mensaje.';
      button.disabled=true;count();
      log.scrollTop=log.scrollHeight;
      indicate(0);
      button.textContent='Enviando';button.setAttribute('aria-busy','true');
      field.focus({preventScroll:true});
    }
    if(verify){
      note.textContent='Comprobando si llegó tu mensaje…';
      progress();
    }
    try{
      const response=await fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json'},signal:request.controller.signal,
        body:JSON.stringify({token:form.dataset.session,after:String(after),...turn,
          ...(verify?{receipt:verify.message}:{}),action:turn?'send':'updates'})});
      const data=await response.json();
      if(active!==request)return;
      if(!response.ok){
        if([403,404,410].includes(response.status))closed=true;
        if(turn){
          restore();
          if([408,409].includes(response.status)||response.status>=500)watchReceipt();
        }
        if(verify&&response.status===429)nextCheck=delays.length;
        note.textContent=closed?'Chat cerrado. Copia el texto pendiente antes de recargar.':data.message||'Vuelve a intentarlo.';
        return;
      }
      const received=verify&&pending===verify&&data.received===true;
      const follow=atEnd();
      if(turn||received){
        if(received&&restored)field.value='';
        pending=null;
        original='';
        restored=false;
        progress();
      }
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
      if(provisional)log.append(provisional);
      if(starters&&after)starters.hidden=true;
      note.textContent=closed?'Chat completo. Copia tu borrador antes de recargar.':
        received?'Mensaje recibido. '+status():verify?feedback():status();
      if(follow){
        // Long replies start within view. Incoming updates never move a reader
        // who has scrolled up to consult earlier messages.
        log.scrollTop=first?Math.max(0,first.offsetTop-9):log.scrollHeight;
        indicate(0);
      }else if(fresh)indicate(unread+fresh);
    }catch{
      if(active===request){
        if(turn){restore();watchReceipt();}
        note.textContent=turn||verify?feedback():
          'Conexión interrumpida. Volveremos a consultar el chat.';
      }
    }finally{
      clearTimeout(timeout);
      if(active===request){
        active=null;
        button.disabled=closed;field.readOnly=closed;
        button.removeAttribute('aria-busy');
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
    if(!body||closed||forgetting||active?.turn||offline())return;
    if(pending?.body!==body){
      provisional?.remove();
      provisional=null;
      pending={message:crypto.randomUUID(),body,...(device?{device}:{})};
    }
    original=field.value;
    begin();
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

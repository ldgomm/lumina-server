(() => {
  const form=document.querySelector('form[data-session]'),field=document.querySelector('#consulta');
  const log=document.querySelector('[role=log]'),note=document.querySelector('[role=status]'),button=form.querySelector('button');
  let after=0,pending=null,busy=false,closed=false,mode=false;
  const labels={visitor:'Tú',ai:'Asistente',team:'Equipo'};
  const count=()=>{document.querySelector('[data-count]').textContent=String(field.value.length);};
  field.addEventListener('input',count);
  function append(entry){
    if(entry.seq<=after)return;
    const bubble=document.createElement('p'),author=document.createElement('small');
    author.textContent=labels[entry.author];
    bubble.className=entry.author;
    bubble.append(author,document.createTextNode(entry.body));
    log.append(bubble);
    after=entry.seq;
    log.scrollTop=log.scrollHeight;
  }
  async function exchange(turn){
    if(busy||closed)return;
    busy=true;
    if(turn){note.textContent='Enviando…';field.readOnly=true;button.disabled=true;}
    try{
      const response=await fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(65000),
        body:JSON.stringify({token:form.dataset.session,after:String(after),...turn,action:turn?'send':'updates'})});
      const data=await response.json();
      if(!response.ok){
        if([403,404,410].includes(response.status))closed=true;
        throw new Error(data.message||'Vuelve a intentarlo.');
      }
      data.messages.forEach(append);
      mode=data.human;
      if(turn){field.value='';pending=null;count();}
      note.textContent=mode?'Atiende el equipo. Deja esta página abierta para recibir la respuesta.':'Evita compartir datos sensibles. Al recargar se inicia otro chat.';
    }catch(error){
      note.textContent=closed?'El chat ya no está disponible. Recarga la página.':error.name==='Error'?error.message:'Conexión interrumpida. Vuelve a intentarlo.';
    }finally{
      busy=false;button.disabled=closed;field.readOnly=closed;
      if(turn&&!closed)field.focus();
    }
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const body=field.value.trim();
    if(!body||closed)return;
    if(busy){note.textContent='Actualizando el chat. Intenta de nuevo en un momento.';return;}
    if(pending?.body!==body)pending={message:crypto.randomUUID(),body};
    await exchange(pending);
  });
  function refresh(){
    if(after&&!busy&&!closed&&!document.hidden)exchange(null);
    if(!closed)setTimeout(refresh,mode?5000:15000);
  }
  refresh();
})();

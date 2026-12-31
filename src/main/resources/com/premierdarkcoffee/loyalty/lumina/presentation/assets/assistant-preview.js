(() => {
  const form=document.getElementById('assistant-preview');
  if(!form||!window.fetch||!window.AbortController)return;
  const card=form.closest('.card'),samples=form.querySelector('.ai-samples');
  const ready=card.querySelector('[data-preview-ready]'),empty=card.querySelector('[data-preview-empty]');
  const log=form.querySelector('.ai-preview'),button=form.querySelector('button[type=submit]');
  const status=form.querySelector('[data-trial-status]'),reset=form.querySelector('[data-new-trial]');
  const {channel,source,question,conversation}=form.elements;
  const editor=source.value==='draft'?document.getElementById('assistant-profile'):null;
  const chats=new Map();
  let active;
  function chat(){
    if(!chats.has(channel.value))chats.set(channel.value,{id:'',messages:[],text:'',error:''});
    return chats.get(channel.value);
  }
  function bubble(own,label,text){
    const box=document.createElement('div'),name=document.createElement('strong'),p=document.createElement('p');
    box.className=own?'ai-trial-user':'ai-trial-reply';
    name.textContent=label;
    p.textContent=text;
    box.append(name,p);
    return box;
  }
  function controls(){
    button.disabled=!!active.request;
    button.textContent=active.request?'Respondiendo…':'Enviar prueba';
    log.setAttribute('aria-busy',String(!!active.request));
    status.hidden=!active.error&&!active.request;
    status.textContent=active.error||(active.request?'Lúmina IA está respondiendo…':'');
    status.classList.toggle('ai-trial-error',!!active.error);
    reset.hidden=!active.id&&!active.request&&!active.error;
    question.setCustomValidity(question.value&&!question.value.trim()?'Escribe un mensaje.':'');
  }
  function display(){
    active=chat();
    conversation.value=active.id;
    log.replaceChildren(...active.messages);
    log.hidden=!active.messages.length;
    log.dataset.state=active.request?'loading':'success';
    log.scrollTop=log.scrollHeight;
    question.value=active.text;
    question.dispatchEvent(new Event('input',{bubbles:true}));
    controls();
  }
  function clear(){
    for(const state of chats.values())state.request?.abort();
    chats.clear();
    if(editor){
      ready.hidden=!editor.elements.offering.value.trim();
      empty.hidden=!ready.hidden;
    }
    display();
  }
  samples.hidden=false;
  samples.addEventListener('click',event=>{
    const choice=event.target.closest('button[data-example]');
    if(!choice)return;
    question.value=choice.dataset.example;
    question.dispatchEvent(new Event('input',{bubbles:true}));
    question.focus();
  });
  editor?.addEventListener('input',clear);
  channel.addEventListener('change',display);
  reset.addEventListener('click',()=>{
    active.request?.abort();
    chats.delete(channel.value);
    display();
    question.focus();
  });
  question.addEventListener('input',()=>{
    active.text=question.value;
    controls();
  });
  question.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.shiftKey||event.isComposing)return;
    event.preventDefault();
    if(!active.request)form.requestSubmit();
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(active.request||ready.hidden)return;
    const state=active,abort=new AbortController(),sent=question.value;
    const key=channel.value,label=channel.selectedOptions[0].textContent;
    const body=new URLSearchParams(new FormData(form));
    state.request=abort;
    state.error='';
    log.dataset.state='loading';
    controls();
    let timer;
    try {
      if(editor){
        const detail={};
        editor.dispatchEvent(new CustomEvent('lumina-prepare-preview',{detail}));
        const saved=await detail.saving;
        if(abort.signal.aborted)return;
        if(!saved){
          state.error='Guarda los cambios del borrador antes de volver a probar.';
          return;
        }
        body.set('sheet_revision',editor.elements.sheet_revision.value);
      }
      timer=setTimeout(()=>abort.abort(),35000);
      const response=await fetch(form.action,{
        method:'POST',credentials:'same-origin',signal:abort.signal,redirect:'error',
        headers:{Accept:'application/json'},body
      });
      const result=await response.json();
      if(!response.ok){
        state.error=result.message||'Revisa la conexión y vuelve a probar.';
        return;
      }
      if(typeof result.answer!=='string'||!result.conversation||result.channel!==key||result.source!==source.value)throw new Error();
      const heading=result.simulation?'Agenda · Simulación':result.handoff?'La atendería tu equipo':'Lúmina IA';
      state.id=result.conversation;
      state.messages.push(bubble(true,'Cliente',sent),bubble(false,heading+' · '+label,result.answer));
      if(state.messages.length>40)state.messages.splice(0,2);
      if(state.text===sent)state.text='';
    } catch {
      state.error='No se completó la prueba. Revisa la conexión y vuelve a intentarlo.';
    } finally {
      clearTimeout(timer);
      state.request=null;
      if(state===active){
        display();
        if(!state.error&&document.activeElement===button)question.focus({preventScroll:true});
      }
    }
  });
  Object.assign(chat(),{id:conversation.value,messages:[...log.children],text:question.value});
  display();
  window.addEventListener('pagehide',clear);
})();

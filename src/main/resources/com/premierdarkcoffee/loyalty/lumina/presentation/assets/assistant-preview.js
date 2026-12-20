(() => {
  const form=document.getElementById('assistant-preview');
  if(!form||!window.fetch||!window.AbortController)return;
  const card=form.closest('.card'),samples=form.querySelector('.ai-samples');
  const ready=card.querySelector('[data-preview-ready]'),empty=card.querySelector('[data-preview-empty]');
  const output=card.querySelector('.ai-preview'),button=form.querySelector('button[type=submit]');
  const {channel,source,question}=form.elements;
  const editor=source.value==='draft'?document.getElementById('assistant-profile'):null;
  let controller,revision=0;
  function display(title,answer,state) {
    output.querySelector('strong').textContent=title;
    output.querySelector('p').textContent=answer;
    output.dataset.state=state;
    output.hidden=false;
  }
  function enable() {
    button.disabled=false;
    button.textContent='Probar respuesta';
    form.removeAttribute('aria-busy');
  }
  function available() {
    if(!editor)return;
    ready.hidden=!editor.elements.offering.value.trim();
    empty.hidden=!ready.hidden;
  }
  function change() {
    revision++;
    controller?.abort();
    controller=null;
    output.hidden=true;
    enable();
    available();
    question.setCustomValidity(question.value&&!question.value.trim()?'Escribe tu pregunta.':'');
  }
  samples.hidden=false;
  samples.addEventListener('click',event=>{
    const choice=event.target.closest('button[data-example]');
    if(!choice)return;
    question.value=choice.dataset.example;
    question.dispatchEvent(new Event('input',{bubbles:true}));
    question.focus();
  });
  editor?.addEventListener('input',change);
  channel.addEventListener('change',change);
  question.addEventListener('input',change);
  available();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(controller||ready.hidden)return;
    const token=revision,abort=new AbortController();
    controller=abort;
    form.setAttribute('aria-busy','true');
    button.disabled=true;
    button.textContent='Probando…';
    output.hidden=true;
    let timer;
    try {
      if(editor){
        const detail={};
        editor.dispatchEvent(new CustomEvent('lumina-prepare-preview',{detail}));
        const saved=await detail.saving;
        if(token!==revision)return;
        if(!saved){
          display('Revisa el borrador','Guarda los cambios antes de volver a probar.','error');
          return;
        }
        form.elements.sheet_revision.value=editor.elements.sheet_revision.value;
      }
      timer=setTimeout(()=>abort.abort(),30000);
      const response=await fetch(form.action,{
        method:'POST',credentials:'same-origin',signal:abort.signal,redirect:'error',
        headers:{Accept:'application/json'},body:new URLSearchParams(new FormData(form))
      });
      const result=await response.json();
      if(token!==revision)return;
      if(!response.ok) {
        display('No se completó la prueba',result.message||'Revisa la conexión y vuelve a probar.','error');
        return;
      }
      if(typeof result.answer!=='string'||result.channel!==channel.value||result.source!==source.value)throw new Error();
      const heading=result.simulation?'Simulación de Agenda · Sin guardar':result.handoff?'La atendería tu equipo':'Respuesta de prueba';
      display(heading+' · '+channel.selectedOptions[0].textContent,result.answer,'success');
      if(output.getBoundingClientRect().bottom>innerHeight-80)output.scrollIntoView({block:'nearest'});
    } catch {
      if(token===revision)display('No se completó la prueba','Tu pregunta sigue aquí. Revisa la conexión y vuelve a probar.','error');
    } finally {
      clearTimeout(timer);
      if(controller===abort){controller=null;enable();}
    }
  });
  window.addEventListener('pagehide',change);
})();

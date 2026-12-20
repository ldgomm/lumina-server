(() => {
  let onShow;
  window.addEventListener('pageshow',()=>onShow?.());
  document.addEventListener('lumina:chat',bindAnswer);
  bindAnswer();
  function bindAnswer(){
    onShow=null;
    const form=document.querySelector('.ia-answer,.web-answer');
    if(!form)return;
    const answer=form.querySelector('textarea');
    const button=form.querySelector('button[type=submit]');
    const resume=document.querySelector('form.ia-resume,form.web-resume');
    function check() {
      answer.setCustomValidity(answer.value&&!answer.value.trim()?'Escribe algo más que espacios.':'');
    }
    button.dataset.pendingLabel='Enviando…';
    answer.addEventListener('input',check);
    check();
    if(!resume)return;
    const action=resume.querySelector('button[type=submit]');
    const notice=document.createElement('p'),edit=document.createElement('button');
    const label=action.textContent;
    notice.textContent='Aún tienes una respuesta sin enviar. Si devuelves el chat a la IA, la descartarás.';
    notice.setAttribute('role','alert');
    edit.type='button';
    edit.className='secondary';
    edit.textContent='Seguir escribiendo';
    resume.prepend(notice,edit);
    function reset(){
      action.textContent=label;
      notice.hidden=edit.hidden=true;
      delete resume.dataset.discard;
    }
    function keep() {
      reset();
      answer.focus();
    }
    reset();
    answer.addEventListener('input',reset);
    edit.addEventListener('click',keep);
    resume.addEventListener('keydown',e=>{if(e.key==='Escape'&&!edit.hidden){e.preventDefault();keep();}});
    resume.addEventListener('submit',event=>{
      if(!answer.value.trim()||resume.dataset.busy)return;
      if(resume.dataset.discard==='yes'){
        form.dispatchEvent(new Event('lumina-draft-saved'));
        return;
      }
      event.preventDefault();
      resume.dataset.discard='yes';
      notice.hidden=edit.hidden=false;
      action.textContent='Descartar y devolver';
      edit.focus();
    });
    onShow=reset;
  }
})();

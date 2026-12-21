// Illustrate the saved timers and preview edits without touching a real conversation.
(()=>{
  const form=document.querySelector('form.ai-return-settings');
  if(!form)return;
  const undo=form.querySelector('[type=reset]'),pending=form.querySelector('[data-return-change]');
  const controls=[...form.querySelectorAll('select')];
  const saved=controls.map(el=>[...el.options].find(o=>o.defaultSelected)?.value??el.options[0].value);
  function sync(){
    for(const preview of form.querySelectorAll('.ai-return-rule')){
      const minutes=Number(preview.querySelector('select').value);
      const auto=preview.querySelector('[data-auto]');
      auto.hidden=!minutes;
      preview.querySelector('[data-manual]').hidden=Boolean(minutes);
      if(minutes)auto.querySelector('strong').textContent=String(10+Math.floor(minutes/60))+':'+String(minutes%60).padStart(2,'0');
    }
    const dirty=controls.some((control,i)=>control.value!==saved[i]);
    undo.hidden=pending.hidden=!dirty;
    const notice=form.closest('.ai-returns').querySelector('.ai-return-saved');
    if(notice)notice.hidden=dirty;
  }
  form.addEventListener('change',sync);
  form.addEventListener('reset',()=>setTimeout(()=>{
    sync();
    form.dispatchEvent(new Event('lumina-draft-saved'));
    controls[0].focus();
  },0));
  window.addEventListener('pageshow',sync);
  sync();
})();

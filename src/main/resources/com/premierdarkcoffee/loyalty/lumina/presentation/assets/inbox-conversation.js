(() => {
  const form=document.querySelector('form.inbox-composer');
  if(!form)return;
  const body=form.elements.body,wants=form.elements.needs_reply;
  const preview=form.querySelector('.inbox-preview'),message=preview.querySelector('p');
  const explain=form.querySelector('#reply-explain');
  wants.setAttribute('aria-describedby',explain.id);
  function intent() {
    explain.textContent=wants.checked?'La otra parte verá que tiene una respuesta pendiente.':'El mensaje se enviará sin pedir respuesta.';
  }
  function update() {
    const clean=body.value.trim();
    body.setCustomValidity(!clean&&body.value?'Escribe algo más que espacios.':'');
    preview.hidden=!clean;
    if(!clean)preview.open=false;
    message.textContent=preview.open?clean:'';
  }
  preview.addEventListener('toggle',update);
  body.addEventListener('input',update);
  wants.addEventListener('change',intent);
  addEventListener('pageshow',()=>{intent();update();});
  intent();
  update();
  const warning=document.getElementById('reply-error');
  if(warning)warning.focus();
})();

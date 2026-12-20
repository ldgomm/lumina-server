(() => {
  const history=document.querySelector('.web-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  const choices=document.querySelector('.web-switch');
  function clearCopy(){
    for(const b of document.querySelectorAll('[data-copy-widget]'))b.textContent=b.dataset.caption;
  }
  if(choices){
    function select(which){
      for(const btn of choices.querySelectorAll('[data-variant]'))btn.setAttribute('aria-pressed',String(btn.dataset.variant===which));
      for(const code of document.querySelectorAll('[data-code]'))code.hidden=code.dataset.code!==which;
    }
    choices.addEventListener('click',event=>{
      const variant=event.target.closest('[data-variant]');
      if(variant){clearCopy();select(variant.dataset.variant);}
    });
    select('chat');
    choices.hidden=false;
  }
  for(const button of document.querySelectorAll('[data-copy-widget]')){
    const code=document.getElementById(button.dataset.copyWidget);
    if(!code)continue;
    button.dataset.caption=button.textContent;
    button.hidden=false;
    button.addEventListener('click',async()=>{
      try {
        await navigator.clipboard.writeText(code.value);
        if(button.getClientRects().length)button.textContent='Código copiado';
      }
      catch {
        if(!button.getClientRects().length)return;
        code.focus();code.select();button.textContent='Copia el texto seleccionado';
      }
    });
  }
  const field=document.querySelector('.site-config [name=origin]');
  if(!field)return;
  const tools=field.form.querySelector('.web-check'),registered=tools.dataset.registered;
  const hint=tools.querySelector('[role=status]'),use=tools.querySelector('[data-use-domain]');
  const reset=tools.querySelector('[data-reset-domain]'),codes=document.querySelector('.web-codes');
  function parse(raw){
    // Offer only a public hostname. Never echo paths, credentials or queries.
    if(!raw||/[\s\\]/.test(raw)||/^(?!https?:)[a-z]+:/i.test(raw))return null;
    try{
      const url=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw);
      const host=url.hostname,origin='https://'+host;
      if(url.port||url.username||url.password||host.length>253||!host.includes('.')||
          /\.(?:local|internal|localhost|\d+)$/i.test(host)||origin===location.origin||
          !host.split('.').every(part=>/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(part)))return null;
      return origin;
    }catch{return null;}
  }
  function review(){
    const raw=field.value.trim(),site=parse(raw);
    const ready=site&&/^https:\/\/[^/?#@\\\s]+\/?$/i.test(raw);
    const dirty=Boolean(registered&&(!ready||site!==registered));
    use.hidden=!site||ready;
    reset.hidden=!dirty;
    if(codes)codes.hidden=dirty;
    const error=!raw?'':!site?'Revisa el dominio. Debe ser una dirección pública sin credenciales.':
      !ready?'Usa la dirección con https, sin rutas ni parámetros.':'';
    const tip=!raw?'':!site?error:!ready?'Dominio sugerido · '+site:
      dirty?'Al guardar se cerrarán las sesiones del sitio y tendrás que sustituir el código.':'';
    if(hint.textContent!==tip)hint.textContent=tip;
    if(!use.hidden)use.textContent='Usar '+site;
    field.setCustomValidity(error);
    if(error)field.setAttribute('aria-invalid','true');
    else field.removeAttribute('aria-invalid');
  }
  function change(site){
    if(!site)return;
    field.value=site;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
    field.focus();
  }
  use.addEventListener('click',()=>change(parse(field.value.trim())));
  reset.addEventListener('click',()=>change(registered));
  field.addEventListener('input',()=>{review();clearCopy();});
  field.addEventListener('change',review);
  window.addEventListener('pageshow',review);
  review();
})();

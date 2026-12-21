(() => {
  const history=document.querySelector('.web-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  const choices=document.querySelector('.web-switch');
  let copyVersion=0;
  function clearCopy(){
    copyVersion++;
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
      const ticket=++copyVersion;
      const current=()=>ticket===copyVersion && button.getClientRects().length;
      try {
        await navigator.clipboard.writeText(code.value);
        if(current())button.textContent='Código copiado';
      }
      catch {
        if(!current())return;
        code.focus();code.select();button.textContent='Copia el texto seleccionado';
      }
    });
  }
  const demo=document.querySelector('#web-demo');
  if(demo && typeof demo.showModal==='function' && 'attachShadow' in Element.prototype && 'inert' in HTMLElement.prototype){
    const area=demo.querySelector('.web-sample');
    const shadow=area.attachShadow({mode:'open'});
    const note=demo.querySelector('[data-preview-status]');
    let trigger;
    function mount(){
      if(shadow.firstElementChild)return;
      area.hidden=true;
      note.textContent='Preparando la vista previa…';
      const copy=document.querySelector('#web-sample').content.cloneNode(true);
      const sheet=copy.querySelector('link');
      sheet.onload=()=>{area.hidden=false;note.textContent='';};
      sheet.onerror=()=>{
        shadow.replaceChildren();
        note.textContent='No pudimos cargar la muestra. Cierra esta vista y vuelve a intentarlo.';
      };
      shadow.append(copy);
    }
    for(const button of document.querySelectorAll('[data-open-preview]')){
      button.hidden=false;
      button.addEventListener('click',()=>{
        trigger=button;
        const both=button.closest('[data-code]').dataset.code==='both';
        mount();
        for(const link of shadow.querySelectorAll('.jump,.reserve'))link.hidden=!both;
        demo.querySelector('#demo-name').textContent=both?'Chat + WhatsApp':'Solo chat';
        demo.showModal();
        demo.querySelector('.web-demo-scroll').scrollTop=0;
        demo.querySelector('[data-demo-close]').focus();
      });
    }
    const widths=demo.querySelectorAll('[data-size]');
    for(const button of widths)button.addEventListener('click',()=>{
      area.dataset.width=button.dataset.size;
      for(const item of widths)item.setAttribute('aria-pressed',String(button===item));
    });
    demo.querySelector('[data-demo-close]').onclick=()=>demo.close();
    demo.addEventListener('close',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});});
  }
  // Do not reload the workspace or close an open conversation to check the
  // installation. A full GET remains available when scripts are unavailable.
  const proof=document.getElementById('web-receipt');
  const verify=proof?.querySelector('form');
  const csrf=document.querySelector('meta[name=lumina-csrf]')?.content;
  if(verify&&csrf&&window.fetch&&window.AbortController){
    const heading=proof.querySelector('h3 span'),text=proof.querySelector('[role=status]');
    const button=verify.querySelector('button'),initial=text.textContent;
    let active;
    verify.addEventListener('submit',async event=>{
      if(event.defaultPrevented)return;
      event.preventDefault();
      if(active)return;
      const req=active=new AbortController(),limit=setTimeout(()=>req.abort(),8000);
      const focused=verify.contains(document.activeElement);
      button.setAttribute('aria-disabled','true');
      button.textContent='Comprobando…';
      proof.setAttribute('aria-busy','true');
      try{
        const response=await fetch('/assistant/web?install=check',{credentials:'same-origin',mode:'same-origin',
          redirect:'error',cache:'no-store',signal:req.signal,headers:{
            Accept:'application/json','X-Lumina-Web-Version':proof.dataset.version,'X-Lumina-CSRF':csrf
          }});
        if([401,403,409,423].includes(response.status)){
          location.replace('/assistant/web#web-install');
          return;
        }
        if(!response.ok)throw Error();
        const {received}=await response.json();
        if(received===null){
          heading.textContent='Aún no recibimos un mensaje web';
          text.textContent=initial;
          return;
        }
        if(!/^[a-f0-9-]{36}$/i.test(received?.id)||!Number.isSafeInteger(received.at)||typeof received.date!=='string')throw Error();
        const date=document.createElement('time'),open=document.createElement('a');
        date.dateTime=new Date(received.at*1000).toISOString();
        date.textContent=received.date;
        open.className='btn secondary';
        open.href='/assistant/web?chat='+encodeURIComponent(received.id)+'#mensajes';
        open.textContent='Ver conversación';
        proof.setAttribute('data-received','');
        heading.textContent='Mensaje recibido';
        text.replaceChildren('Con la configuración actual · ',date);
        const restore=focused&&verify.contains(document.activeElement);
        verify.replaceWith(open);
        if(restore)open.focus({preventScroll:true});
      }catch{
        heading.textContent='Comprobación pendiente';
        text.textContent='No pudimos comprobar la recepción. Revisa tu conexión y vuelve a intentarlo.';
      }finally{
        clearTimeout(limit);
        active=null;
        proof.removeAttribute('aria-busy');
        button.removeAttribute('aria-disabled');
        button.textContent='Comprobar recepción';
      }
    });
    window.addEventListener('pagehide',()=>active?.abort());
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

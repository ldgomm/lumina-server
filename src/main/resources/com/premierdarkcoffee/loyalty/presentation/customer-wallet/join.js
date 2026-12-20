'use strict';
(()=>{
  if(!/^\/join\/[a-z0-9-]+$/.test(location.pathname))return;
  document.body.classList.add('wallet-join');
  document.addEventListener('visibilitychange',()=>document.body.toggleAttribute('data-concealed',document.hidden));
  const heading=document.querySelector('body>header .brand');
  if(heading){
    const home=document.createElement('a');
    home.className='client-brand';home.href='/app';
    home.innerHTML='<img src="/app/icon-192.png" alt="" width="34" height="34">Lúmina Wallet';
    heading.replaceWith(home);
  }
  function canSave(){
    try{
      const flags='; Path=/; SameSite=Strict'+(location.protocol==='https:'?'; Secure':'');
      document.cookie='lumina-check=yes; Max-Age=10'+flags;
      const enabled=document.cookie.split(';').some(value=>value.trim()==='lumina-check=yes');
      document.cookie='lumina-check=; Max-Age=0'+flags;
      return enabled;
    }catch{return false;}
  }
  const headers={'X-Lumina-Wallet':'1'};
  const read=signal=>fetch('/api/pocket',{headers,cache:'no-store',signal}).then(response=>response.ok?response.json():null);
  async function offerExisting(mount,slug){
    if(!mount)return false;
    // This read is advisory. Don't wait indefinitely for a second service or
    // let a late response replace a successful registration.
    const probe=new AbortController();
    const timeout=setTimeout(()=>probe.abort(),4500);
    let data;
    try{data=await read(probe.signal);}catch{return false;}
    finally{clearTimeout(timeout);}
    if(!mount.isConnected||!data?.connected||!Array.isArray(data.cards))return false;
    const found=data.cards.find(card=>card?.slug===slug&&card.id);
    if(!found)return false;
    const link=document.createElement('a');
    link.className='existing-card';
    link.href='/app#card/'+encodeURIComponent(found.id);
    link.textContent='Abrir mi tarjeta guardada';
    mount.querySelector('.registration-progress')?.remove();
    const intro=mount.querySelector('.registration-intro');
    intro.setAttribute('role','status');
    const panel=mount.querySelector('.registration-panel');
    const form=panel.querySelector('#enroll');
    const started=Array.from(form.elements).some(el=>el.type==='checkbox'?el.checked:
      el.matches('select,input:not([type=hidden])')&&el.value);
    const focus=form.contains(document.activeElement)||form.hasAttribute('aria-busy');
    const help=document.createElement('details');
    help.className='registration-help';
    help.innerHTML='<summary>¿Es una tarjeta para otra persona?</summary><p>Para mantener sus tarjetas separadas, cada persona debe registrarse desde su propio dispositivo.</p>';
    intro.textContent='Ya guardaste tu tarjeta de este negocio.'+(started?' Los datos que acabas de escribir no se enviaron.':'');
    panel.replaceChildren(link,help);
    if(started){
      const draft=document.createElement('details');
      draft.className='registration-help';
      draft.innerHTML='<summary>Ver los datos sin enviar</summary><fieldset disabled></fieldset><button type="button" class="quiet">Borrar estos datos</button>';
      form.dataset.unsent='true';
      form.querySelector('button[type=submit]').remove();
      draft.querySelector('fieldset').append(form);
      panel.append(draft);
      draft.querySelector(':scope > button').onclick=()=>{
        form.reset();
        draft.remove();
        intro.textContent='Ya guardaste tu tarjeta de este negocio.';
        link.focus();
      };
    }
    if(focus&&!document.querySelector('#incomingRecovery'))link.focus();
    return true;
  }

  function offerSave(root,proof,isCurrent){
    const host=root.querySelector('#walletMount');
    if(!host||!proof||!isCurrent())return;
    const panel=document.createElement('section');
    panel.className='client-save';
    panel.innerHTML=`<div class="client-id"><img src="/app/icon-192.png" alt="" width="44" height="44">
      <div><span>Lúmina Wallet</span><h2>Todos tus beneficios</h2></div></div>
      <p>Consulta tus sellos, puntos, saldo promocional y premios junto a tus otras tarjetas. Guarda el acceso solo en un dispositivo tuyo.</p>
      <button type="button" data-save>Guardar en Lúmina Wallet</button>
      <details><summary>Ya uso la app en otro navegador</summary>
        <p>Si ya instalaste Lúmina Wallet, abre <b>Agregar tarjeta</b> allí e ingresa este código para añadir solo esta tarjeta.</p>
        <button type="button" data-transfer>Crear código de un solo uso</button><div data-code hidden>
          <strong></strong><button type="button" data-copy>Copiar código</button>
          <p>No lo compartas. Vence en tres minutos.</p></div>
      </details><p role="status" aria-live="polite"></p>`;
    host.before(panel);
    const title=root.querySelector('h1');
    if(title){title.tabIndex=-1;title.focus({preventScroll:true});}
    window.scrollTo(0,0);
    const save=panel.querySelector('[data-save]'),transfer=panel.querySelector('[data-transfer]');
    const feedback=panel.querySelector('[role=status]'),codeBox=panel.querySelector('[data-code]');
    const copy=panel.querySelector('[data-copy]');
    const live=()=>panel.isConnected&&isCurrent();
    let timeout,code='',pending=false;
    function wipe(){clearTimeout(timeout);codeBox.hidden=true;codeBox.querySelector('strong').textContent='';code='';}
    const reset=()=>{wipe();if(!live())panel.remove();};
    window.addEventListener('pagehide',reset,{once:true});
    copy.hidden=!navigator.clipboard?.writeText;
    copy.onclick=async()=>{
      if(!live()||!code)return;
      try{await navigator.clipboard.writeText(code);feedback.textContent='Código copiado.';}
      catch{feedback.textContent='Escribe el código en tu app.';}
    };
    async function send(attach){
      if(!live()||pending)return;
      if(attach&&!canSave()){
        feedback.textContent='Permite las cookies de este sitio para guardar el acceso o usa un código en otro dispositivo.';return;
      }
      wipe();pending=save.disabled=transfer.disabled=true;
      feedback.textContent=attach?'Guardando tu tarjeta…':'Creando código…';
      try{
        const response=await fetch('/api/pocket/'+(attach?'cards':'card-code'),{
          method:'POST',headers:{...headers,Authorization:'Bearer '+proof,'Content-Type':'application/json'},
          body:JSON.stringify({confirmed:true}),cache:'no-store',redirect:'error'});
        const data=await response.json();
        if(!live())return;
        if(!response.ok)throw new Error(data.message||'No pudimos guardar tu tarjeta.');
        if(attach){
          const account=await read();
          if(!live())return;
          if(!account?.cards?.some(item=>item.id===data.card)){
            feedback.textContent='No pudimos comprobar el acceso. Permite las cookies de este sitio y abre Mis tarjetas.';
            return;
          }
          try{
            const updates=new BroadcastChannel('lumina-wallet-state');
            updates.postMessage('changed');updates.close();
          }catch{}
          location.replace('/app#card/'+encodeURIComponent(data.card));return;
        }
        code=data.code;
        codeBox.querySelector('strong').textContent=code.match(/.{1,4}/g).join(' ');
        codeBox.hidden=false;feedback.textContent='';
        timeout=setTimeout(()=>{wipe();if(live())feedback.textContent='El código venció. Puedes crear otro.';},data.expiresIn*1000);
      }catch(error){
        if(live())feedback.textContent=error instanceof TypeError?'Revisa tu conexión e inténtalo de nuevo.':error.message;
      }finally{pending=save.disabled=transfer.disabled=false;}
    }
    save.onclick=()=>send(true);transfer.onclick=()=>send(false);
  }
  window.customerWallet={offerExisting,offerSave};
})();

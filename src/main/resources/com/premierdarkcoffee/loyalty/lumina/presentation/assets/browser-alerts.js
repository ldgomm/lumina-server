'use strict';
// Shared by the two installations. The browser and the signed-in session must both agree.
(()=>{
  const field=(form,key)=>form.elements.namedItem(key);
  const publicBytes=key=>{
    const value=key.replaceAll('-','+').replaceAll('_','/');
    const bytes=Uint8Array.from(atob(value+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
    if(bytes.length!==65||bytes[0]!==4)throw new Error('Actualiza la app y vuelve a intentarlo.');
    return bytes;
  };
  const digest=async value=>{
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  };
  function contents(portal){
    const choices=portal?[
      ['messages','Solicitudes y comentarios'],['rewards','Entregas y grabaciones']
    ]:[['rewards','Premios disponibles'],['messages','Novedades y cumpleaños']];
    return `<form class="browser-alerts"><p data-status role="status"></p>
      <fieldset><legend>Qué quieres recibir</legend>${choices.map(([key,title])=>
        `<label><input type="checkbox" name="${key}"><span>${title}</span></label>`).join('')}
        <label><input type="checkbox" name="quiet"><span>Silenciar de 21:00 a 08:00</span></label>
      </fieldset>
      <small>${portal?'Los avisos se detienen al vencer o cerrar tu sesión.':'Los mensajes respetan el permiso de cada tarjeta.'} No se muestran datos privados en el aviso.</small>
      <div class="browser-controls"><button type="submit" class="button primary">Activar avisos</button>
        <button type="button" class="button secondary" data-stop hidden>Desactivar</button></div>
      <p role="alert" data-error></p></form>`;
  }
  async function setup(host,{portal=false,request,registration,onChange,signal}){
    if(!host||!isSecureContext||!('PushManager'in window)||!('Notification'in window)||!navigator.serviceWorker)return false;
    const live=()=>host.isConnected&&!signal?.aborted;
    let worker,settings,existing;
    try{
      worker=await registration;
      if(!worker||!live())return false;
      settings=await request();
      if(!settings.publicKey||!live()||!worker?.pushManager||!worker.showNotification)return false;
      publicBytes(settings.publicKey);
      // Do not ask the OS for a subscription before the browser has permission.
      if(Notification.permission==='granted')existing=await worker.pushManager.getSubscription();
    }catch{return false;}
    let enabled=settings.enabled;
    let valid=false;
    if(enabled&&existing&&Notification.permission==='granted'){
      try{valid=settings.target===await digest(existing.endpoint);}catch{return false;}
    }
    if(!live())return false;
    host.innerHTML=contents(portal);
    const form=host.querySelector('form'),status=form.querySelector('[data-status]'),warning=form.querySelector('[data-error]');
    const submit=form.querySelector('button[type=submit]'),stop=form.querySelector('[data-stop]');
    field(form,'rewards').checked=enabled?settings.rewards:true;
    field(form,'messages').checked=enabled?settings.messages:portal;
    field(form,'quiet').checked=enabled?settings.quiet:true;
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'America/Guayaquil';
    form.addEventListener('input',()=>{form.dataset.dirty='1';});
    function update(){
      const denied=Notification.permission==='denied';
      status.textContent=denied?'Las notificaciones están bloqueadas. Puedes permitirlas en los ajustes de este dispositivo.':
        valid?'Avisos activos en este dispositivo, incluso con la app cerrada.':
        enabled?'Tu navegador cambió. Reactiva los avisos para recibirlos aquí.':
        'Recibe novedades aunque cierres la app. Puedes cambiar de opinión en cualquier momento.';
      submit.textContent=valid?'Guardar cambios':enabled?'Reactivar avisos':'Activar avisos';
      submit.hidden=denied;stop.hidden=!enabled;
      form.querySelector('fieldset').hidden=denied;
      if(valid&&settings.quiet&&settings.timezone!==zone)status.textContent+=' El horario de silencio sigue la hora de '+settings.timezone+'. Guarda para actualizarlo.';
      onChange?.(Boolean(valid));
    }
    function busy(value){
      form.setAttribute('aria-busy',String(value));
      for(const item of form.querySelectorAll('button,fieldset'))item.disabled=value;
    }
    async function remove(){
      if(stop.disabled)return;
      busy(true);warning.textContent='';
      try{
        // Revoke server delivery first, even if the user has already blocked browser permissions.
        await request({enabled:false});
        enabled=valid=false;delete form.dataset.dirty;
        try{await existing?.unsubscribe();}catch{/* The server has already removed the target. */}
        existing=null;
        update();status.textContent='Avisos desactivados en este dispositivo.';
      }catch{warning.textContent='No pudimos confirmar el cambio. Revisa tu conexión y vuelve a intentarlo.';}
      finally{busy(false);}
    }
    stop.addEventListener('click',remove);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(submit.disabled||!live())return;
      warning.textContent='';
      const choices={rewards:field(form,'rewards').checked,messages:field(form,'messages').checked,quiet:field(form,'quiet').checked};
      if(!choices.rewards&&!choices.messages){warning.textContent='Elige al menos un tipo de aviso.';return;}
      busy(true);
      let created;
      try{
        const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
        if(permission!=='granted'||!live()){
          update();if(permission==='default')warning.textContent='Los avisos siguen desactivados.';return;
        }
        if(!worker.active)throw new Error('Espera a que la app termine de instalarse e inténtalo de nuevo.');
        if(!valid){
          // A new cookie or account must never inherit an earlier browser subscription.
          if(existing)await existing.unsubscribe();
          created=await worker.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicBytes(settings.publicKey)});
          existing=created;
        }
        const details=existing.toJSON();
        if(!details.keys?.auth||!details.keys?.p256dh||!live())throw new Error('No pudimos completar la activación.');
        const subscription={endpoint:existing.endpoint,keys:{auth:details.keys.auth,p256dh:details.keys.p256dh}};
        const response=await request({enabled:true,...choices,timezone:zone,key:settings.publicKey,subscription});
        if(!response?.enabled)throw new Error('No pudimos confirmar el permiso.');
        settings={...settings,...choices,timezone:zone};
        enabled=valid=true;created=null;delete form.dataset.dirty;
        if(live()){update();status.textContent='Avisos guardados. Podrás recibirlos con la app cerrada.';}
      }catch(error){
        if(created){try{await created.unsubscribe();}catch{}existing=null;}
        if(!live())return;
        update();warning.textContent=error.code&&error.status?error.message:
          'No se pudo activar el aviso. Revisa los permisos y la conexión. Tus novedades siguen en la app.';
      }finally{busy(false);}
    });
    update();
    return true;
  }
  window.luminaDeviceAlerts={setup};
})();

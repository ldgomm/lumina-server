'use strict';
(()=>{
  const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  const worker='serviceWorker' in navigator&&isSecureContext
    ? navigator.serviceWorker.register('/wallet-sw.js',{scope:'/',updateViaCache:'none'}).catch(()=>null)
    : Promise.resolve(null);
  const ua=navigator.userAgent;
  const platform=/iPhone|iPad|iPod/.test(ua)||(/Macintosh/.test(ua)&&(navigator.maxTouchPoints>1||/Mobile\//.test(ua)))?'ios':
    /Android/.test(ua)?'android':/Edg\//.test(ua)?'edge':/Macintosh/.test(ua)&&!/Chrome\//.test(ua)?'mac':'desktop';
  const browser=/Instagram|FBAN|FBAV|WhatsApp|Line\/|;\s*wv\)/i.test(ua);
  let prompt=null,completed=false,requested=false,status='';
  const pending='Instalación solicitada. Busca Lúmina Wallet en tus aplicaciones. Puede tardar un momento.';
  const installed=()=>completed||standalone();
  function refresh(){
    document.querySelectorAll('[data-install-link]').forEach(a=>a.hidden=installed());
    document.querySelectorAll('[data-install-button]').forEach(b=>b.hidden=installed()||!prompt);
    document.querySelectorAll('[data-install-how]').forEach(b=>b.hidden=installed()||!!prompt);
    document.querySelectorAll('[data-install-state]').forEach(el=>{
      el.textContent=installed()?'Lúmina Wallet está instalada.':requested?pending:status;
    });
  }
  window.addEventListener('beforeinstallprompt',event=>{
    // Let the browser handle installation on the registration form and other pages.
    if(!document.querySelector('#main')||standalone())return;
    event.preventDefault();prompt=event;requested=false;status='';refresh();
  });
  // On Android this event can precede WebAPK delivery. Keep the instructions available.
  window.addEventListener('appinstalled',()=>{
    prompt=null;
    requested=platform==='android'&&!standalone();
    completed=!requested;
    refresh();
  });
  document.addEventListener('click',async event=>{
    if(event.target.closest('[data-install-how]')){
      const guide=document.getElementById('install-steps');
      const current=guide?.querySelector('[data-platform="'+platform+'"]');
      if(current)current.open=true;
      guide?.focus({preventScroll:true});
      guide?.scrollIntoView({block:'start'});
      return;
    }
    const button=event.target.closest('[data-install-button]');
    if(!button||!prompt||installed()||button.disabled)return;
    const current=prompt;
    button.disabled=true;prompt=null;
    try{
      await current.prompt();
      const choice=await current.userChoice;
      if(choice?.outcome==='accepted'&&platform==='android')requested=true;
      status=choice?.outcome==='accepted'?'Confirma la instalación en tu dispositivo.':'Puedes volver a instalarla desde el menú del navegador.';
    }catch{status='Sigue los pasos del navegador para instalarla.';}
    finally{button.disabled=false;refresh();}
  });
  const steps={
    ios:['iPhone y iPad','Abre esta página en Safari y toca <b>Compartir</b>. Si no lo ves, abre el <b>Menú de página</b> junto a la dirección o el menú de los tres puntos.',
      'Toca <b>Ver más</b> si aparece. Elige <b>Añadir a pantalla de inicio</b> o <b>Agregar a la pantalla de inicio</b>. Si falta, revisa <b>Editar acciones</b>.',
      'Activa <b>Abrir como app web</b> si aparece y toca <b>Añadir</b> o <b>Agregar</b>.'],
    android:['Android','Abre esta página en Chrome y toca el menú de los tres puntos.',
      'Busca <b>Instalar aplicación</b> o <b>Agregar a la pantalla principal</b>. Puede estar en <b>Instalar y crear acceso directo</b>.',
      'Toca <b>Instalar</b>. Si Chrome te pide agregar el icono a la pantalla de inicio, confirma y abre Lúmina Wallet desde allí.',
      'Si el icono tarda en aparecer, revisa tus aplicaciones. Puedes volver a intentarlo o elegir <b>Crear acceso directo</b> para abrir la página en Chrome.'],
    mac:['Safari en Mac','Abre esta página en Safari con macOS Sonoma 14 o posterior.',
      'En <b>Archivo</b>, elige <b>Agregar al Dock</b>.','Confirma con <b>Agregar</b> y abre Lúmina Wallet desde el Dock.'],
    desktop:['Chrome en computadora','Abre esta página en Chrome y pulsa el icono de instalación de la barra de direcciones.',
      'También puedes abrir el menú y buscar <b>Instalar página como aplicación</b> en <b>Enviar, guardar y compartir</b>.',
      'Selecciona <b>Abrir como ventana</b> si aparece y confirma con <b>Instalar</b>.'],
    edge:['Microsoft Edge','Abre esta página en Edge y busca el icono de instalación en la barra de direcciones.',
      'En el menú, también puedes usar <b>Aplicaciones</b> y <b>Instalar este sitio como una aplicación</b>.',
      'Confirma con <b>Instalar</b>.']
  };
  function instructions(){
    const order=[platform,...Object.keys(steps).filter(key=>key!==platform)];
    return (browser?'<p class="hint">Abre el enlace en '+(platform==='ios'?'Safari':'Chrome')+' desde el menú de esta aplicación para instalarla.</p>':'')+
      order.map(key=>{
        const [heading,...items]=steps[key];
        return `<details data-platform="${key}" ${key===platform?'open':''}><summary>${heading}</summary>
          <ol>${items.map(step=>'<li>'+step+'</li>').join('')}</ol></details>`;
      }).join('');
  }
  window.walletInstall={installed,worker,refresh,instructions};
})();

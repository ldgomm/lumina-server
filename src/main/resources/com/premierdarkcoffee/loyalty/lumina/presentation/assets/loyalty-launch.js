'use strict';
(async()=>{
 exit.onclick=null;
 document.addEventListener('click',event=>{const link=event.target.closest('[data-task-entry],[data-task-route],[data-lumina-account],[data-lumina-back],.workspace-chrome a[href],.mobile-shortcuts a,.wallet-subscription-note a,.wallet-status-action,.wallet-plan-link,body>footer a[href]');if(link?.matches('[data-task-entry],[data-task-route]') && (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey))return;if(link){event.preventDefault();leave(link.getAttribute('href'));}},true);
 const central={administration:'/management',business:'/management/business',branches:'/management/branches',team:'/team',activity:'/management/activity',operations:'/management/operations',account:'/plans?view=agreements',reports:'/management/reports'};
 const leave=path=>{if(document.querySelector('form[aria-busy=true]')){notice('Espera a que termine el guardado.');return;}const go=()=>location.assign(path),design=()=>window.loyaltyDesignLeave?window.loyaltyDesignLeave(go):go(),operation=()=>window.loyaltyOperationLeave?window.loyaltyOperationLeave(design):design();window.loyaltyAdminLeave?window.loyaltyAdminLeave(operation):operation();};
 try{
  const company=document.querySelector('meta[name="lumina-wallet-company"]')?.content;
  // Only the public enrollment QR belongs in a downloadable poster.
  function enrollmentPoster(qr,business,slug,status){
   const canvas=document.createElement('canvas');
   canvas.width=1200;canvas.height=1560;
   const ctx=canvas.getContext('2d');
   const box=(x,y,w,h,r,color)=>{
    ctx.fillStyle=color;ctx.beginPath();
    if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);else ctx.rect(x,y,w,h);
    ctx.fill();
   };
   const line=(value,size,y,color,weight=600,width=1000)=>{
    ctx.font=weight+' '+size+'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
    ctx.textAlign='center';ctx.fillStyle=color;
    ctx.fillText(value,600,y,width);
   };
   box(0,0,1200,1560,0,'#fff');
   box(38,38,1124,1484,64,'#112952');
   box(43,43,1114,1474,60,'#eef5ff');
   box(43,43,1114,302,60,'#112952');
   box(43,250,1114,110,0,'#112952');
   line('LÚMINA  WALLET',32,130,'#85f1d0',680);
   const chars=Array.from(business.trim()),middle=Math.floor(chars.length/2);
   if(chars.length>32){
    const breakAt=chars.reduce((n,ch,i)=>ch===' '&&Math.abs(i-middle)<Math.abs(n-middle)?i:n,0)||middle;
    line(chars.slice(0,breakAt).join('').trim(),58,213,'#fff',740);
    line(chars.slice(breakAt).join('').trim(),58,284,'#fff',740);
   }else line(business,72,246,'#fff',740);
   line('Escanea y guarda tu tarjeta',58,474,'#112952',730);
   box(244,529,712,712,45,'#fff');
   ctx.imageSmoothingEnabled=false;
   ctx.drawImage(qr,270,555,660,660);
   line('1.  Abre la cámara y escanea este QR.',38,1311,'#20395c');
   line('2.  Regístrate y elige Guardar en Lúmina Wallet.',38,1372,'#20395c');
   line('¿Ya tienes tarjeta? Pide ayuda en caja para recuperarla.',32,1452,'#37526e',500);
   canvas.toBlob(blob=>{
    if(!status.isConnected)return;
    if(!blob){status.textContent='No pudimos generar el cartel. Puedes imprimir el QR.';return;}
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='Lumina-Wallet-'+slug+'.png';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent='Cartel preparado para descargar.';
   },'image/png');
  }
  renderJoinQR=function(){
   const slug=encodeURIComponent(state.data.business.slug),scope=company?'?company='+encodeURIComponent(company):'';
   const join='/join/'+slug+scope;
   let publicLink='';
   try {
    const url=new URL(state.data.enrollmentUrl);
    if((url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))&&
       url.pathname==='/join/'+slug&&!url.username&&!url.password&&!url.search&&!url.hash)publicLink=url.href;
   }catch{}
   const guide=publicLink?new URL('/app/install',publicLink).href:'';
   const content=document.querySelector('#content');
   content.innerHTML=`<section class="join-station"><div class="join-sign">
     <span class="join-wordmark">Lúmina Wallet</span><strong>${esc(state.data.business.name)}</strong>
     <img class="qr" alt="QR de registro" src="/api/public/${slug}/qr${scope}">
     <p>Escanea para guardar tu tarjeta</p>
     <small>Abre la cámara, regístrate y elige <b>Guardar en Lúmina Wallet</b>. Si ya tienes tarjeta, pide ayuda en caja para recuperarla.</small>
    </div>
    <div class="join-controls"><h2>Invita a tus clientes</h2><p>Coloca este QR en caja o comparte el enlace. Cada cliente podrá guardar su tarjeta, instalar Lúmina Wallet y consultar sus premios desde el teléfono.</p>
    ${publicLink?'<label for="joinAddress">Enlace de registro</label><input id="joinAddress" readonly type="url">':''}
    <div class="actions">${publicLink?'<button type="button" data-share-join hidden>Compartir invitación</button><button type="button" data-copy-join>Copiar enlace</button>':''}
     <button type="button" class="quiet" data-print-join disabled>Imprimir QR</button>
     <button type="button" class="quiet" data-download-join disabled>Descargar cartel</button></div>
    <p data-join-status role="status"></p>
    <details class="join-help"><summary>Si ya tiene una tarjeta</summary>
      <p>Si la ve en otro equipo, puede usar <b>Ajustes → Vincular dispositivo</b>. Si perdió el acceso o solo tiene el pase de Apple o Google, el dueño puede verificar su identidad en persona y generar un QR de recuperación en Caja.</p>
      ${guide?`<label for="walletGuide">Guía de instalación para clientes</label><input id="walletGuide" readonly type="url">
       <div class="actions"><button type="button" data-share-guide hidden>Compartir guía</button>
        <button type="button" data-copy-guide>Copiar guía</button></div>
       <p data-guide-status role="status"></p>`:''}</details>
    <a class="text-button" href="${esc(publicLink||join)}" rel="noreferrer">Abrir formulario de registro</a></div></section>`;
   const field=content.querySelector('#joinAddress'),status=content.querySelector('[data-join-status]');
   const print=content.querySelector('[data-print-join]'),qr=content.querySelector('.qr');
   // Share only the public registration URL or the installation guide, never a recovery link.
   function invitation(kind,address,input,feedback,text){
    input.value=address;
    const copy=content.querySelector('[data-copy-'+kind+']');
    const share=content.querySelector('[data-share-'+kind+']');
    copy.onclick=async()=>{
     try{
      await navigator.clipboard.writeText(address);
      feedback.textContent=kind==='guide'?'Enlace de la guía copiado.':'Enlace copiado.';
     }catch{
      input.focus();input.select();feedback.textContent='El enlace está seleccionado. Elige Copiar en tu dispositivo.';
     }
    };
    const payload={title:'Lúmina Wallet',text,url:address};
    try{
     if(!navigator.share||(navigator.canShare&&!navigator.canShare(payload)))return;
    }catch{return;}
    share.hidden=false;
    copy.classList.add('quiet');
    share.onclick=async()=>{
     if(share.disabled)return;
     feedback.textContent='';share.disabled=true;
     try{await navigator.share(payload);}
     catch(error){
      if(error.name!=='AbortError')feedback.textContent='No se pudo abrir el menú para compartir. Puedes copiar el enlace.';
     }finally{share.disabled=false;}
    };
   }
   if(publicLink){
    invitation('join',publicLink,field,status,
     'Guarda tu tarjeta de '+state.data.business.name+' en Lúmina Wallet para consultar tus beneficios y mostrar tu QR en caja.');
    invitation('guide',guide,content.querySelector('#walletGuide'),content.querySelector('[data-guide-status]'),
     'Instala Lúmina Wallet y consulta las tarjetas de tus negocios favoritos.');
   }
   const download=content.querySelector('[data-download-join]');
   print.onclick=()=>window.print();
   download.onclick=()=>{
    try{enrollmentPoster(qr,state.data.business.name,slug,status);}
    catch{status.textContent='No pudimos generar el cartel. Puedes imprimir el QR.';}
   };
   qr.onload=()=>{print.disabled=false;download.disabled=false;};
   qr.onerror=()=>{status.textContent=publicLink?'El QR no se pudo cargar. Puedes compartir el enlace.':'El QR no se pudo cargar. Vuelve a abrir esta sección.';};
   if(qr.complete&&qr.naturalWidth)qr.onload();
  };
  state.token='lumina-delegated-wallet-session';
  const first=typeof takeWalletOpening==='function'?await takeWalletOpening():null;
  if(first&&!first.data)throw Object.assign(new Error('No se pudo abrir Wallet.'),{status:first.status});
  state.data=first?first.data:await api('/api/staff/dashboard');
  state.member=null;
  const allowed=JSON.parse(document.querySelector('meta[name="lumina-wallet-sections"]').content);
  if(!Array.isArray(allowed)||!allowed.length)throw new Error('No hay áreas de Wallet asignadas a tu cuenta.');
  const owner=document.querySelector('meta[name="lumina-wallet-owner"]')?.content==='yes';
  const editable=JSON.parse(document.querySelector('meta[name="lumina-wallet-editable"]')?.content||'[]');
  // The native console still includes commercial.js. In this portal the only
  // sections that use it are Radar and the card status report.
  const deferred=document.querySelector('meta[name="lumina-wallet-insights"]')?.content==='deferred';
  if(deferred){
   let pending;
   const ready=()=>typeof window.renderReturnRadar==='function'&&typeof window.LoyaltyManagement?.walletHealth==='function';
   function loadReports(){
    if(ready())return Promise.resolve();
    if(pending)return pending;
    pending=new Promise((resolve,reject)=>{
     const script=document.createElement('script');
     script.dataset.walletInsights='';
     script.src='/loyalty-assets/commercial.js';
     const timer=setTimeout(()=>finish(false),15000);
     function finish(loaded){
      clearTimeout(timer);
      script.onload=script.onerror=null;
      script.remove();
      if(loaded&&ready())resolve();else reject(new Error('Informes no disponibles.'));
     }
     script.onload=()=>finish(true);
     script.onerror=()=>finish(false);
     document.head.append(script);
    }).finally(()=>{pending=null;});
    return pending;
   }
   window.luminaWalletInsights=(content,tab)=>{
    if(!allowed.includes(tab)||!['radar','walletHealth'].includes(tab))return;
    const session=state.token,company=state.data.business.id;
    const panel=document.createElement('div');
    content.replaceChildren(panel);
    const current=()=>panel.isConnected&&state.token===session&&state.tab===tab&&
     state.data?.business?.id===company&&state.data.role==='OWNER';
    async function open(){
     if(!current())return;
     const retry=panel.querySelector('button');
     const moveFocus=retry&&retry===document.activeElement;
     panel.innerHTML='<section class="panel" role="status">Abriendo el informe…</section>';
     if(moveFocus)document.querySelector('#sectionTitle')?.focus();
     try{
      await loadReports();
      if(!current())return;
      if(tab==='radar')window.renderReturnRadar(panel,{path:'/api/staff/return-radar',valid:current,owner:true});
      else await window.LoyaltyManagement.walletHealth(panel,{path:'/api/staff',business:state.data.business,
       allowRetry:owner,allowCustomer:allowed.includes('customers')});
     }catch{
      if(!current())return;
      panel.innerHTML='<section class="panel"><p role="alert">No pudimos abrir el informe. Comprueba tu conexión.</p><button type="button" class="quiet" data-retry-insights>Volver a intentar</button></section>';
      panel.querySelector('button').onclick=open;
     }
    }
    open();
   };
  }
  const render=renderMerchant;
  const restrict=()=>{
   for(const control of app.querySelectorAll('[data-tab]'))if(!allowed.includes(control.dataset.tab))control.remove();
   for(const group of app.querySelectorAll('.nav-group'))if(!group.querySelector('[data-tab]'))group.remove();
   app.querySelector('.workspace-search')?.remove();if(!allowed.includes('sales'))app.querySelector('#quickCounter')?.remove();
   const nav=app.querySelector('.workspace-nav');
   if(nav&&document.querySelector('meta[name="lumina-wallet-cash"]')?.content==='yes'&&!nav.querySelector('[data-lumina-cash]')){
    const a=document.createElement('a');a.dataset.luminaCash='yes';a.className='wallet-section-link';a.href='/cashier';a.textContent='Caja · Compras y canjes';a.onclick=e=>{e.preventDefault();leave('/cashier');};nav.prepend(a);
   }
   const caption=app.querySelector('.workspace-business small');const text=owner?'Wallet de tu negocio':'Equipo · Mis áreas';if(caption&&caption.textContent!==text)caption.textContent=text;
   const content=app.querySelector('#content');
   if(!owner&&content&&!editable.includes(state.tab)&&state.tab!=='qr'){
    if(!content.querySelector('[data-lumina-readonly]')){const note=document.createElement('p');note.dataset.luminaReadonly='yes';note.className='pill';note.textContent='Solo consulta';content.prepend(note);}
    const controls={design:'#saveDesign,#restoreDesign,#designFixColors,#useAutomaticReward',programs:'#newPromotion,[data-program-edit],[data-program-delete],[data-program-status],[data-add-reward],[data-reward-goal],[data-reward]',rewards:'[data-reward],[data-reward-goal]',customers:'#openWalletRecovery,[data-customer-restore]'};
    for(const control of content.querySelectorAll(controls[state.tab]||'[data-no-control]'))control.hidden=true;
    if(state.tab==='programs'&&!state.data.programs.length){const empty=content.querySelector('#emptyPromotionAction');if(empty)empty.hidden=true;}
    for(const form of content.querySelectorAll('#walletDesign,#program,#programV7,#reward,#promotionTemplate,#customerPreferences,#customerEvent,#restoreIssue')){
      for(const control of form.querySelectorAll('input,select,textarea,button[type=submit],button:not([type])'))control.disabled=true;
      if(form.id==='reward'||form.id==='program'||form.id==='promotionTemplate')form.closest('section')?.setAttribute('hidden','');
    }
   }
  };
  renderMerchant=function(){
   if(central[state.tab]){leave(central[state.tab]);return;}
   if(!allowed.includes(state.tab))state.tab=allowed[0];
   render();
   if(deferred&&state.tab!=='walletHealth')showStaffAccess(app.querySelector('#content'));
   restrict();
   window.luminaWalletTabs(app,state.tab);
   if(owner)document.dispatchEvent(new CustomEvent('lumina-wallet-section',{detail:state.tab}));
  };
  document.addEventListener('click',event=>{const control=event.target.closest('[data-tab],[data-destination],[data-branch-team],#openTeam');if(!control)return;const tab=control.dataset.tab||control.dataset.destination||'team';if(central[tab]){event.preventDefault();event.stopImmediatePropagation();leave(central[tab]);}else if(control.dataset.tab&&!allowed.includes(tab)){event.preventDefault();event.stopImmediatePropagation();}},true);
  new MutationObserver(records=>{
   // Updating a preview label cannot insert new controls. Keep the full
   // pass for permission changes, collaborators and structural edits.
   if(owner&&records.every(record=>record.target.closest?.('#content')&&
       !Array.from(record.addedNodes).some(n=>n.nodeType===1)&&!Array.from(record.removedNodes).some(n=>n.nodeType===1)))return;
   restrict();
  }).observe(app,{childList:true,subtree:true});
  state.tab=document.querySelector('meta[name="lumina-wallet-section"]').content;exit.hidden=false;renderMerchant();
 }catch(error){
  const panel=document.createElement('section'),title=document.createElement('h2'),description=document.createElement('p');
  panel.className='wallet-load-error';
  title.textContent='No pudimos abrir Wallet';
  description.setAttribute('role','alert');
  const denied=[401,403].includes(error?.status);
  description.textContent=denied?'Abre tu cuenta para verificar el acceso.':
    error?.status===423?'La administración de Wallet está en pausa.':'Comprueba tu conexión y vuelve a intentar.';
  const retry=document.createElement('a'),home=document.createElement('a');
  retry.href=location.pathname+location.search;retry.className='btn';retry.textContent='Volver a intentar';
  home.href=denied?'/account':'/home';home.textContent=denied?'Abrir mi cuenta':'Volver a Mi negocio';
  panel.append(title,description,retry,home);app.replaceChildren(panel);
 }
})();

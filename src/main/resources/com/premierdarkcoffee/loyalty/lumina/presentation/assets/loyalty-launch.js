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
   line('1.  Abre la cámara y escanea este QR.',38,1320,'#20395c');
   line('2.  Regístrate y elige Guardar en Lúmina Wallet.',38,1382,'#20395c');
   line('Muestra tu tarjeta en caja para sumar beneficios.',32,1462,'#37526e',500);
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
   const content=document.querySelector('#content');
   content.innerHTML=`<section class="join-station"><div class="join-sign">
     <span class="join-wordmark">Lúmina Wallet</span><strong>${esc(state.data.business.name)}</strong>
     <img class="qr" alt="QR de registro" src="/api/public/${slug}/qr${scope}">
     <p>Escanea para guardar tu tarjeta</p>
     <small>Abre la cámara, regístrate y elige <b>Guardar en Lúmina Wallet</b>. Muestra tu tarjeta en caja para sumar beneficios.</small>
    </div>
    <div class="join-controls"><h2>Invita a tus clientes</h2><p>Coloca este QR en caja o comparte el enlace. Cada cliente podrá guardar su tarjeta, instalar Lúmina Wallet y consultar sus premios desde el teléfono.</p>
    ${publicLink?'<label for="joinAddress">Enlace de registro</label><input id="joinAddress" readonly type="url">':''}
    <div class="actions">${publicLink?'<button type="button" data-copy-join>Copiar enlace</button>':''}<button type="button" class="quiet" data-print-join disabled>Imprimir QR</button>
     <button type="button" class="quiet" data-download-join disabled>Descargar cartel</button></div>
    <p data-join-status role="status"></p>
    <details class="join-help"><summary>Si ya tiene una tarjeta</summary>
      <p>Si ya la guardó en Lúmina Wallet, puede abrirla o vincular otro dispositivo en Ajustes. Si perdió el acceso, el dueño puede verificar su identidad y emitir el QR de recuperación en Caja. Conserva sus puntos y canjes.</p></details>
    <a class="text-button" href="${esc(publicLink||join)}" rel="noreferrer">Abrir formulario de registro</a></div></section>`;
   const field=content.querySelector('#joinAddress'),status=content.querySelector('[data-join-status]');
   const print=content.querySelector('[data-print-join]'),qr=content.querySelector('.qr');
   if(field)field.value=publicLink;
   if(publicLink)content.querySelector('[data-copy-join]').onclick=async()=>{
    try{await navigator.clipboard.writeText(publicLink);status.textContent='Enlace copiado.';}
    catch{field.focus();field.select();status.textContent='El enlace está seleccionado. Elige Copiar en tu dispositivo.';}
   };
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
  state.token='lumina-delegated-wallet-session';state.data=await api('/api/staff/dashboard');state.member=null;
  const allowed=JSON.parse(document.querySelector('meta[name="lumina-wallet-sections"]').content);
  if(!Array.isArray(allowed)||!allowed.length)throw new Error('No hay áreas de Wallet asignadas a tu cuenta.');
  const owner=document.querySelector('meta[name="lumina-wallet-owner"]')?.content==='yes';
  const editable=JSON.parse(document.querySelector('meta[name="lumina-wallet-editable"]')?.content||'[]');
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
  renderMerchant=function(){if(central[state.tab]){leave(central[state.tab]);return;}if(!allowed.includes(state.tab))state.tab=allowed[0];render();restrict();window.luminaWalletTabs(app,state.tab);if(owner)document.dispatchEvent(new CustomEvent('lumina-wallet-section',{detail:state.tab}));};
  document.addEventListener('click',event=>{const control=event.target.closest('[data-tab],[data-destination],[data-branch-team],#openTeam');if(!control)return;const tab=control.dataset.tab||control.dataset.destination||'team';if(central[tab]){event.preventDefault();event.stopImmediatePropagation();leave(central[tab]);}else if(control.dataset.tab&&!allowed.includes(tab)){event.preventDefault();event.stopImmediatePropagation();}},true);
  new MutationObserver(restrict).observe(app,{childList:true,subtree:true});
  state.tab=document.querySelector('meta[name="lumina-wallet-section"]').content;exit.hidden=false;renderMerchant();
 }catch(error){app.textContent=error.message;}
})();

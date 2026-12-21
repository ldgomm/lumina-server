'use strict';
(()=>{
  const $=(selector,root=document)=>root.querySelector(selector);
  const main=$('#main'),sheet=$('#sheet'),nav=$('#nav'),actions=$('#actions');
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const paths={
    wallet:'M20 8H5a2 2 0 0 1-.3-4L17 2v6 M3 6v12a3 3 0 0 0 3 3h14V8 M20 12h-5a2.5 2.5 0 0 0 0 5h5 M16 14.5h.01',
    gift:'M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8C1 9 4-3 10 4l2 4c11 1 8-11 2-4z',
    bell:'M5 10a7 7 0 0 1 14 0c0 4 1 5 2 7H3c1-2 2-3 2-7 M10 20a2.2 2.2 0 0 0 4 0',
    user:'M20 21v-2a6 6 0 0 0-6-6h-4a6 6 0 0 0-6 6v2 M16 6a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    qr:'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M13 13h3v3h-3z M20 13v4h-2 M13 20h3 M20 20h1',
    scan:'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3 M21 16v3a2 2 0 0 1-2 2h-3 M8 21H5a2 2 0 0 1-2-2v-3 M2 12h20 M7 8V7m5 1V7m5 1V7 M7 17v-1m5 1v-1m5 1v-1',
    calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2 M7 3v4m10-4v4M3 10h18 M8 15h.01m4 0h.01m4 0h.01',
    arrow:'M4 12h16m-6-6 6 6-6 6',right:'m9 5 7 7-7 7',back:'M20 12H4m6-6-6 6 6 6',
    plus:'M5 12h14M12 5v14',close:'M5 5l14 14M5 19 19 5',
    refresh:'M20 10a8.5 8.5 0 0 0-15-4L3 9m0-6v6h6 M4 14a8.5 8.5 0 0 0 15 4l2-3m0 6v-6h-6',
    download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',check:'m5 12 4.5 4.5L20 6',
    coffee:'M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z M17 10h2a3 3 0 0 1 0 6h-2 M6 3v2m4-2v2m4-2v2',
    key:'M14 15a6.5 6.5 0 1 0-5-5l-6 6v5h5v-3h3z M16 7h.01',
    history:'M3 11a9 9 0 1 1 2 7M3 5v6h6 M12 7v5l4 2',
    mobile:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M11 18h2',
    devices:'M7 16H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2 M8 20h2m-1-4v4 M14 10h8v11h-8z M18 18h.01',
    image:'M3 4h18v16H3z M3 17l5-5 5 5 3-3 5 5 M14.5 9h.01',
    link:'M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2',
    copy:'M8 8h13v13H8z M4 15H3V3h12v1',
    shield:'M12 2 4 6v5c0 6 4 9 8 11 4-2 8-5 8-11V6z M9 11l2.5 2.5 4-4',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0 M16 16l5 5',
    trash:'M3 6h18 M5 6l1 15h12l1-15 M9 6V3h6v3 M10 10v7 M14 10v7',
    star:'m12 2 3 6.6 7 .9-5.2 5 1.4 7-6.2-3.6-6.2 3.6 1.4-7L2 9.5l7-.9z',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 16v-4h-1 M12 8h.01',
    logout:'M10 4H4v16h6 M9 12h12 M16 7l5 5-5 5'
  };
  const icon=name=>`<svg class="ico" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const img=`<img class="app-icon" src="/app/icon-192.png" alt="" width="64" height="64">`;
  const idPattern=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/;
  const color=value=>/^#[a-f\d]{6}$/i.test(value)?value:null;
  const plain=value=>String(value).toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu,'');
  const numberFormat=new Intl.NumberFormat('es-EC');
  const integer=value=>numberFormat.format(BigInt(value));
  function money(value,currency='USD'){
    const v=BigInt(value),amount=integer(v/100n)+','+String(v%100n).padStart(2,'0');
    return currency==='USD'?'$'+amount:amount+' '+currency;
  }
  function units(value,kind,card){
    if(kind==='CASHBACK')return money(value,card.currency);
    return integer(value)+' '+(kind==='STAMPS'?'sello':'punto')+(String(value)==='1'?'':'s');
  }
  let lastZone,dates;
  function date(value,card){
    // Entries on the same card share a zone, but the next business may not.
    if(!dates||lastZone!==card?.timezone){
      lastZone=card?.timezone;
      dates=new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeStyle:'short',timeZone:lastZone});
    }
    return dates.format(new Date(value));
  }
  const confirmed={confirmed:true};
  // Keep open tabs in sync on this origin without passing credentials, card data or URLs.
  let updates;
  try{
    updates=new BroadcastChannel('lumina-wallet-state');
    updates.onmessage=event=>{
      if(event.data==='changed'&&!document.hidden)refresh(true);
    };
  }catch{/* Browsers with storage restrictions still refresh on focus. */}
  function changed(){try{updates?.postMessage('changed');}catch{}}
  const installer=window.walletInstall;
  let account={connected:false,cards:[]},current=null,screen='',iteration=0,controller=new AbortController();
  let clearSheet=()=>{},snackTimer,loading=false,mutation=false;
  // Remember a list only while its card is open, in memory on this tab.
  let returnView=null;
  // Key lookups by the authorized response itself. A refresh or a revoked
  // device replaces that collection, never reusing results from another one.
  const indices=new WeakMap();
  function index(cards){
    if(!indices.has(cards))indices.set(cards,new Map(cards.map(card=>[card.id,card])));
    return indices.get(cards);
  }
  const byId=id=>index(account.cards).get(id);
  const valid=seq=>iteration===seq&&!controller.signal.aborted;
  const message=(text,root=main)=>{
    const area=$('[data-message]',root);
    if(area)area.textContent=text;
    else snack(text);
  };
  function snack(text){
    clearTimeout(snackTimer);
    const toast=$('#toast');toast.textContent=text;toast.hidden=false;
    snackTimer=setTimeout(()=>{toast.hidden=true;},5500);
  }
  const network=$('#wallet-network');
  let reconnectTimer,reconnectCount=0;
  function online(){
    clearTimeout(reconnectTimer);
    reconnectCount=0;
    if(network)network.hidden=true;
  }
  function offline(){
    if(screen==='install')return;
    if(network)network.hidden=!account.connected;
    clearTimeout(reconnectTimer);
    if(document.hidden||!navigator.onLine||reconnectCount>=3)return;
    reconnectTimer=setTimeout(()=>refresh(true),[5000,15000,30000][reconnectCount++]);
  }
  async function api(path='',body,blob=false,signal=controller.signal){
    const headers={'X-Lumina-Wallet':'1'};
    if(body!==undefined)headers['Content-Type']='application/json';
    const read=body===undefined;
    // At most one retry for a collection read, or a busy card read.
    // Never replay a code, a pass request, a QR, an activity page or a write.
    for(let attempt=0;;attempt++){
      if(signal.aborted)throw new DOMException('Consulta cancelada','AbortError');
      const request=new AbortController(),cancel=()=>request.abort();
      signal.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(cancel,read?10000:30000);
      try{
        const response=await fetch('/api/pocket'+path,{method:read?'GET':'POST',headers,
          credentials:'same-origin',cache:'no-store',redirect:'error',signal:request.signal,body:JSON.stringify(body)});
        if(blob&&response.ok&&response.headers.get('content-type')?.startsWith('image/png'))return await response.blob();
        const result=await response.json().catch(()=>null);
        if(request.signal.aborted)throw new DOMException('Consulta cancelada','AbortError');
        if(!response.ok||!result||blob)throw Object.assign(new Error(result?.message||'No se pudo completar la consulta. Vuelve a intentarlo.'),
          {status:response.status,code:result?.code,transient:[408,502,503,504].includes(response.status)&&!response.headers.has('Retry-After')});
        return result;
      }catch(error){
        if(signal.aborted)throw new DOMException('Consulta cancelada','AbortError');
        const transient=error.status===undefined||error.transient;
        const busyCard=error.status===503&&error.code==='DATABASE_BUSY'&&
          path.startsWith('/cards/')&&idPattern.test(path.slice(7));
        if(attempt||(path&&!busyCard)||!read||blob||!transient||(!navigator.onLine&&!error.status)||document.hidden){
          if(error.status!==undefined)throw error;
          throw Object.assign(new Error(read?'No hay conexión con Lúmina. Comprueba tu red y vuelve a intentarlo.':
            'No pudimos confirmar el resultado. Revisa tu Wallet antes de repetir la acción.'),{transient:true});
        }
      }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
  const cardPath=id=>'/cards/'+encodeURIComponent(id);
  function modal(title,body,kind=''){
    dismiss();
    sheet.innerHTML=`<div class="sheet-top"><h2 id="sheet-title">${esc(title)}</h2>
      <button type="button" class="round" data-action="close" aria-label="Cerrar">${icon('close')}</button></div>${body}`;
    sheet.className=kind;sheet.showModal();
  }
  function dismiss(){
    const checkout=sheet.open&&sheet.classList.contains('qr-sheet');
    clearSheet();clearSheet=()=>{};
    if(sheet.open)sheet.close();
    sheet.replaceChildren();
    // Leave the QR steady while it is being scanned. Check the sale as soon as it closes.
    if(checkout&&!document.hidden)queueMicrotask(()=>{if(!sheet.open&&!loading)refresh(true);});
  }
  sheet.addEventListener('cancel',event=>{event.preventDefault();if(!mutation)dismiss();});
  sheet.addEventListener('click',event=>{
    if(event.target!==sheet||mutation)return;
    const b=sheet.getBoundingClientRect();
    if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dismiss();
  });
  function back(label='Mis tarjetas',route='home'){
    return `<a class="back" data-go="${esc(route)}" href="/app#${esc(route)}">${icon('back')}${esc(label)}</a>`;
  }
  const heading=(title,lead='',actions='')=>`<div class="page-head"><div><h1>${esc(title)}</h1>${lead?'<p>'+esc(lead)+'</p>':''}</div>${actions}</div>`;
  const hint=(name,title,text,extra='')=>`<div class="hint"><span class="badge-icon">${icon(name)}</span><div><h3>${esc(title)}</h3><p>${esc(text)}</p>${extra}</div></div>`;
  const row=(name,title,caption,attributes)=>`<button class="row-link" ${attributes}><span class="badge-icon">${icon(name)}</span>
    <span><strong>${esc(title)}</strong>${caption?'<small>'+esc(caption)+'</small>':''}</span>${icon('right')}</button>`;
  const go=(name,title,i='arrow',type='primary')=>`<a class="button ${type}" data-go="${esc(name)}" href="/app#${esc(name)}">${icon(i)}${esc(title)}</a>`;
  const retry=()=>`<button class="button primary" data-action="refresh">${icon('refresh')}Volver a intentar</button>`;
  function navigation(){
    const group=screen==='card'?(returnView?.name||'home'):screen;
    const news=account.cards.reduce((n,c)=>n+c.news+Number(c.ready>0),0);
    const icons=[['home','Tarjetas','wallet'],['benefits','Beneficios','gift'],['news','Avisos','bell'],['settings','Ajustes','user']];
    nav.innerHTML=icons.map(([name,label,image])=>`<a href="/app#${name}" data-go="${name}" ${group===name?'aria-current="page"':''}>
        ${icon(image)}<span>${label}</span>${name==='news'&&news?'<b aria-label="'+news+' avisos vigentes">'+(news>9?'9+':news)+'</b>':''}</a>`).join('');
    actions.innerHTML=`<a class="round" href="/app/install" data-go="install" data-install-link aria-label="Instalar Lúmina Wallet" title="Instalar Lúmina Wallet" ${screen==='install'?'hidden':''}>${icon('download')}</a>
      <a class="add" href="/app/add" data-go="add" aria-label="Agregar tarjeta">${icon('plus')}<span>Agregar</span></a>`;
    if(screen==='install')$('[data-install-link]',actions)?.remove();
    installer.refresh();
  }
  function emptyArt(){
    // Keep the tilted cards in one drawing. Some Android compositors repeat
    // parts of the page when rotated text is mixed with several CSS layers.
    const stamps=Array.from({length:6},(_,i)=>`<g transform="translate(${88+53*i} 214)">
      <circle r="21.5" fill="${i<4?'#a2f6de':'#112d57'}" stroke="${i<4?'#a2f6de':'#8eacd1'}"/>
      <path transform="translate(-12 -12)" d="${i===5?paths.gift:paths.coffee}" fill="none" stroke="${i<4?'#093a50':'#dcedff'}" stroke-width="2"/>
    </g>`).join('');
    return `<svg class="art" aria-hidden="true" focusable="false" viewBox="0 0 448 350" fill="#fff"
        stroke-linejoin="round" stroke-linecap="round">
      <defs>
        <linearGradient id="card-mint"><stop stop-color="#2bb3b9"/><stop offset="1" stop-color="#95f3d7"/></linearGradient>
        <linearGradient id="card-blue"><stop stop-color="#4a60d1"/><stop offset="1" stop-color="#a4c1ff"/></linearGradient>
        <radialGradient id="card-night" cx="98%" cy="0%" r="118%">
          <stop stop-color="#438ff1"/><stop offset=".58" stop-color="#143771"/><stop offset="1" stop-color="#0c2148"/>
        </radialGradient>
        <clipPath id="card-frame"><rect x="34" y="78" width="372" height="246" rx="27"/></clipPath>
      </defs>
      <rect transform="rotate(11 226 153)" x="53" y="33" width="360" height="243" rx="27" fill="url(#card-mint)"/>
      <rect transform="rotate(3 226 183)" x="44" y="58" width="370" height="247" rx="27" fill="url(#card-blue)"/>
      <g transform="rotate(-7 220 201)">
        <rect x="34" y="85" width="372" height="245" rx="27" fill="#0d2856" opacity=".13"/>
        <rect x="34" y="78" width="372" height="246" rx="27" fill="url(#card-night)"/>
        <g clip-path="url(#card-frame)" fill="none" stroke="#d6f8ff" stroke-opacity=".105" stroke-width="1.6">
          ${Array.from({length:16},(_,i)=>`<circle cx="421" cy="91" r="${18+i*18}"/>`).join('')}
        </g>
        <path transform="translate(62 103) scale(1.2)" d="${paths.coffee}" stroke="#b3f4ff" fill="none" stroke-width="1.8"/>
        <text x="101" y="128" font-size="27" font-weight="700">Café del Río</text>
        <text x="65" y="155" font-size="16" fill="#d5e8ff">Tarjeta de ejemplo</text>
        ${stamps}
        <text x="65" y="292" font-size="18" font-weight="700">4 de 6 sellos</text>
        <path transform="translate(354 272)" d="${paths.star}" fill="#8df0dc"/>
      </g>
    </svg>`;
  }

  function welcome(){
    return `<section class="intro">
      <div><p class="eyebrow">Mis tarjetas</p><h1>Tus premios,<br>siempre a mano</h1>
        <p class="lead">Escanea el QR de tu negocio favorito y guarda tu tarjeta. Aquí podrás ver cuánto llevas y qué puedes canjear.</p>
        <div class="inline">${go('add','Agregar tarjeta','scan')}<button class="button secondary" data-action="code">${icon('key')}Tengo un código</button></div>
      </div>${emptyArt()}</section>
      <section class="welcome-links">${row('mobile','Instalar Lúmina Wallet','Ábrela desde el inicio de tu dispositivo.','data-go="install" data-install-link')}
        ${row('shield','Ya tengo una tarjeta','Cómo recuperarla sin perder mis beneficios.','data-action="help"')}
        ${row('devices','Vincular otro dispositivo','Accede a las tarjetas que ya guardaste.','data-action="code"')}</section>`;
  }
  function installation(){
    return `<section class="install-grid">
      <div class="install-intro">${img}<p class="eyebrow">Lúmina Wallet</p><h1>${installer.installed()?'Tu Wallet está lista':'Instala tu Wallet'}</h1>
        <p class="lead">Guarda las tarjetas de tus negocios favoritos y muestra tu QR en caja desde el teléfono.</p>
        <div class="inline"><button type="button" class="button primary" data-install-how aria-controls="install-steps" hidden>${icon('mobile')}Ver pasos de instalación</button>
          <button type="button" data-install-button class="button primary" hidden>${icon('download')}Instalar Lúmina Wallet</button>
          ${go('home','Abrir mi Wallet','wallet',installer.installed()?'primary':'secondary')}</div>
        <p role="status" data-install-state></p>
      </div><div class="box install-steps" id="install-steps" tabindex="-1"><h2>Cómo instalarla</h2>${installer.instructions()}</div>
    </section>
    ${hint('devices','Si se abre sin tus tarjetas','En el equipo o navegador donde ya las ves, abre Ajustes y pulsa «Vincular dispositivo». Escribe el código en la app nueva.',
      '<button class="link" data-action="code">Ingresar un código</button>')}`;
  }
  function brand(card){
    const mark=card.theme.logo?`<img loading="lazy" decoding="async" src="/wallet/brand/${encodeURIComponent(card.slug)}/logo.png?v=${encodeURIComponent(card.theme.logoVersion??0)}" alt="">`:esc(card.business.trim()[0]?.toUpperCase());
    return `<span class="brand-mark" aria-hidden="true">${mark}</span>`;
  }
  function theme(root=main){
    for(const el of root.querySelectorAll('[data-theme-card]')){
      const card=byId(el.dataset.themeCard)||current;
      if(!card)continue;
      const conf=card.theme;
      el.style.setProperty('--face',color(conf.background)||'#11325d');
      el.style.setProperty('--print',color(conf.foreground)||'#ffffff');
      el.style.setProperty('--accent',color(conf.accent)||color(conf.foreground)||'#ffffff');
      el.classList.toggle('flat',conf.style==='SOLID');
      el.classList.toggle('aurora',conf.style==='AURORA');
    }
  }
  function progress(reward,card,large=false){
    const balance=BigInt(reward.balance),target=BigInt(reward.goal);
    const completed=balance>=target;
    const count=completed?target:balance;
    const percent=Number((10000n*count)/target)/100;
    const unit=units(reward.goal,reward.kind,card);
    const earned=completed?'':reward.kind==='CASHBACK'?money(balance,card.currency):integer(balance);
    const description=esc(completed?'Saldo de '+units(reward.balance,reward.kind,card)+' · Canje por '+unit:earned+' de '+unit);
    // Older servers during a rolling update only provide the mode and the unit.
    const goal=Number(reward.goal);
    const stamps=goal>=1&&goal<=20&&(reward.individualStamps??(reward.kind==='STAMPS'&&reward.mode!=='BAR'));
    const columns=stamps&&goal>10?Math.ceil(goal/2):0;
    const track=stamps?`<div class="stamps" ${columns?'data-columns="'+columns+'"':''} aria-hidden="true">${Array.from({length:goal},(_,i)=>
      `<span class="${i<Number(count)?'lit':''}">${i<Number(count)?esc(card.theme.stampSymbol ?? card.theme.symbol):i===goal-1?icon('gift'):''}</span>`).join('')}</div>`
      :`<progress value="${percent}" max="100" aria-label="${description}"></progress>`;
    return `<div class="progress${large?' large':''}">${track}<div class="values"><span>${description}</span>
      <b>${completed?icon('check'):Math.floor(percent)+'%'}</b></div></div>`;
  }
  function face(card,preview=false){
    const gift=card.highlight;
    const balance=gift||card.balance;
    const multiple=gift&&(card.otherBalances.length||card.rewards.some(item=>item.programId!==gift.programId));
    const body=gift&&card.active?`<div class="target"><small>${card.ready?'Disponible en caja':'Tu próximo premio'}${gift.protection?' · Meta protegida':multiple?' · '+esc(gift.program):''}</small>
       <strong>${esc(gift.name)}</strong></div>${progress(gift,card,true)}`:
       `<div class="target"><small>${!card.active?'En pausa · ':''}${esc(gift?.program||balance?.name||'Tarjeta')}</small><strong>${balance?esc(units(balance.balance,balance.kind,card)):card.active?'Muestra tu QR en caja':'Servicio en pausa'}</strong></div>`;
    const inner=`<div class="face-top">${brand(card)}<span class="brand-name">${esc(card.theme.name)}</span>
      ${preview&&card.favorite?'<span class="starred" aria-label="Favorita">'+icon('star')+'</span>':preview?icon('right'):icon('wallet')}</div>${body}`;
    const props=`class="face" data-theme-card="${esc(card.id)}"`;
    return preview?`<a ${props} href="/app#card/${card.id}" data-go="card/${card.id}" aria-label="Abrir tarjeta de ${esc(card.business)}${card.favorite?', favorita':''}">${inner}</a>`:
      `<div ${props}>${inner}</div>`;
  }
  const qrLabel=(card,reward)=>'Mostrar QR de '+card.business+(reward?' para '+reward.name:'');
  const qrButton=(card,reward=null)=>'<button class="button qr-btn" data-qr="'+esc(card.id)+'"'+
    (reward?' data-qr-choice="'+esc(reward.id)+'"':'')+
    ' aria-label="'+esc(qrLabel(card,reward))+'">'+icon('qr')+'Mostrar QR</button>';
  const filtered=()=>`<div class="none" hidden>
    <span class="badge-icon">${icon('search')}</span><strong>Sin coincidencias</strong>
    <p></p><button class="link" data-action="clear-group" hidden>Ver en todos los filtros</button></div>`;
  const search=label=>`<label class="search">${icon('search')}<input id="search" type="search" maxlength="80" aria-label="${label}" placeholder="${label}" autocomplete="off"></label>`;
  function installCallout(){
    return `<div class="install-callout" data-install-link>${img}<div><strong>Ten tu Wallet a mano</strong><p>Agrégala a la pantalla de inicio.</p></div>
      ${go('install','Instalar','download','secondary')}</div>`;
  }
  const results=`<div class="search-results" hidden><span role="status"></span>
    <button class="link" type="button" data-action="clear-filters">Limpiar filtros</button></div>`;
  function cardTools(){
    const cards=account.cards;
    if(cards.length<2)return '';
    const ready=cards.filter(c=>c.active&&c.ready>0).length;
    const liked=cards.filter(c=>c.favorite).length;
    const choices=[['all','Todas',cards.length]];
    if(ready)choices.push(['ready','Con premio',ready]);
    if(liked)choices.push(['favorite','Favoritas',liked]);
    const groups=choices.length>1?filters('tarjetas',choices):'';
    return `<div class="filter-block">${groups}${search('Buscar un negocio')}</div>`+results;
  }
  function home(){
    if(!account.cards.length)return welcome();
    const total=account.cards.reduce((a,c)=>a+c.ready,0);
    const overlap=account.cards.some(card=>card.ready>1&&sharedBalances(card,true).size);
    const summary=total===1?'Tienes un premio disponible.':total?
      (overlap?`Hay ${total} opciones de canje. Algunas comparten saldo.`:`Tienes ${total} premios disponibles para elegir.`):
      'Elige una tarjeta para ver todos sus beneficios.';
    return heading('Mis tarjetas',summary,`<button class="round" data-action="refresh" aria-label="Actualizar tarjetas" title="Actualizar">${icon('refresh')}</button>`)+
      cardTools()+`<div class="cards">${account.cards.map(card=>`<article class="card-box" data-filter="${card.active&&card.ready?'ready ':''}${card.favorite?'favorite':''}" data-search="${esc(card.business+' '+card.theme.name)}">
        ${face(card,true)}<div class="card-foot">
        <a class="link" href="/app#card/${card.id}" data-go="card/${card.id}">${card.active?'Ver beneficios':'En pausa'}${icon('right')}</a>
        ${qrButton(card)}</div></article>`).join('')}
      <a href="/app/add" data-go="add" class="add-card">${icon('plus')}Agregar otra tarjeta</a></div>${filtered()}${installCallout()}`;
  }
  function sharedBalances(card,redeemable=false){
    const seen=new Set(),shared=new Set();
    for(const {programId,remaining} of card.rewards){
      if(redeemable&&remaining!=='0')continue;
      if(seen.has(programId))shared.add(programId);
      seen.add(programId);
    }
    return shared;
  }
  function compareRewards(cardId,choice){
    if(pendingChange){snack('Actualiza tu tarjeta para comparar con el saldo actual.');return;}
    const card=byId(cardId);
    const reward=card?.active&&card.rewards.find(r=>r.id===choice&&r.remaining==='0');
    if(!reward?.programId)return;
    // Simulate exactly one redemption, using the effective price for this
    // holder. Never add balances or presume another use of a protected goal.
    const peers=card.rewards.filter(r=>r.programId===reward.programId);
    if(peers.length<2||peers.some(r=>r.kind!==reward.kind||r.balance!==reward.balance||
        BigInt(r.goal)<=0n||(r.remaining==='0')!==(BigInt(r.goal)<=BigInt(r.balance)))){
      snack('La promoción cambió. Actualiza tu tarjeta antes de comparar.');
      return;
    }
    const moneyOrUnits=value=>units(value,reward.kind,card);
    const funds=BigInt(reward.balance);
    const singular=value=>value===1n&&reward.kind!=='CASHBACK';
    const choices=peers.map((item,i)=>{
      const caption='<span><strong>'+esc(item.name)+'</strong><small>'+esc(moneyOrUnits(item.goal))+
        (item.protection?' · Meta protegida':'')+'</small></span><span class="after-choice"></span>';
      return item.remaining==='0'?'<button type="button" data-try="'+i+'" aria-pressed="'+(item.id===choice)+'">'+caption+'</button>':
        '<div>'+caption+'</div>';
    }).join('');
    const switchable=peers.filter(item=>item.remaining==='0').length>1;
    modal('Simular un canje','<div class="balance-test">'+
      '<p class="compare-shop">'+esc(card.business)+' · '+esc(reward.program)+'</p>'+
      '<p>Tienes <b>'+esc(moneyOrUnits(funds))+'</b> para estos premios. Puedes probar sin gastar saldo.</p>'+
      '<div class="compare-result"><div role="status" aria-atomic="true"><span></span><strong></strong></div>'+
      qrButton(card,reward)+'</div>'+
      (switchable?'<p>Elige otro premio para comparar con tu saldo inicial.</p>':'')+
      '<div class="compare-list" role="group" aria-label="Premios con el mismo saldo">'+choices+'</div>'+
      '<p>El QR identifica tu tarjeta. Confirma el premio en caja.</p></div>',
      'comparison-sheet');
    const rows=Array.from($('.compare-list',sheet).children);
    function show(index){
      const selected=peers[index];
      if(selected?.remaining!=='0')return;
      const after=funds-BigInt(selected.goal);
      const next=$('.compare-result [data-qr]',sheet);
      next.dataset.qrChoice=selected.id;
      next.setAttribute('aria-label',qrLabel(card,selected));
      $('.compare-result span',sheet).textContent='Si eliges «'+selected.name+'»';
      $('.compare-result strong',sheet).textContent=(singular(after)?'Te quedaría ':'Te quedarían ')+moneyOrUnits(after);
      for(const [i,row] of rows.entries()){
        const other=peers[i],left=BigInt(other.goal)-after;
        if(row.matches('button'))row.setAttribute('aria-pressed',String(i===index));
        const caption=$('.after-choice',row);
        caption.classList.toggle('enough',i!==index&&left<=0n);
        caption.textContent=i===index?'Elegido':left<=0n?'Aún te alcanza':
          (singular(left)?'Faltaría ':'Faltarían ')+moneyOrUnits(left);
      }
    }
    for(const [i,row] of rows.entries())if(row.matches('button'))row.addEventListener('click',()=>show(i));
    show(peers.indexOf(reward));
  }
  function rewardTile(card,reward,shared,cross=false){
    const ready=reward.remaining==='0'&&card.active;
    const condition=!card.active?'El negocio tiene en pausa los canjes.':ready?
      (reward.conditions?'Solicita el descuento al hacer tu compra.':'Pide el premio en caja y muestra tu QR.'):
      (reward.kind==='CASHBACK'?'Te faltan ':'Te falta'+(reward.remaining==='1'?' ':'n '))+units(reward.remaining,reward.kind,card)+'.';
    return `<article class="reward box" data-filter="${!card.active?'paused':ready?'ready':'pending'}" data-search="${esc(card.business+' '+card.theme.name+' '+reward.program+' '+reward.name)}">
      ${cross?`<a class="shop-link" data-entry="reward-${esc(reward.id)}" data-go="card/${card.id}" href="/app#card/${card.id}" data-theme-card="${card.id}">
        ${brand(card)}<b>${esc(card.business)}</b>${icon('right')}</a>`:''}
      <div class="reward-heading"><small>${esc(reward.program)}</small>
        <span class="chip ${ready?'positive':''}">${!card.active?'En pausa':ready?'Disponible':'En progreso'}</span></div>
      ${cross?'<h2>'+esc(reward.name)+'</h2>':'<h3>'+esc(reward.name)+'</h3>'}${card.active?progress(reward,card):'<b>Saldo conservado · '+esc(units(reward.balance,reward.kind,card))+'</b>'}
      ${reward.protection&&card.active?`<p class="protected-goal"><strong>Meta protegida de ${esc(units(reward.goal,reward.kind,card))}</strong> para ${esc(reward.protection.uses)} ${reward.protection.uses==='1'?'canje':'canjes'}. Meta general de ${esc(units(reward.protection.standardCost,reward.kind,card))}.</p>`:''}
      <p>${esc(condition)}${ready?'<br>Después del canje tendrás '+esc(units(BigInt(reward.balance)-BigInt(reward.goal),reward.kind,card))+'.':''}${reward.conditions?'<br>'+esc(reward.conditions):''}</p>
      ${card.active&&shared.has(reward.programId)?`<small class="shared-balance"><b>Saldo compartido.</b> Cada canje reduce el saldo de «${esc(reward.program)}» para todos sus premios.</small>`:''}
      ${ready&&reward.programId&&shared.has(reward.programId)?`<button type="button" class="link try-choice" data-try-card="${esc(card.id)}"
        data-try-choice="${esc(reward.id)}" aria-haspopup="dialog" aria-label="Comparar premios con ${esc(reward.name)}">${icon('gift')}Comparar premios</button>`:''}
      ${ready?qrButton(card,reward):''}</article>`;
  }
  function emptyPage(title,caption){
    return `<section class="box empty"><span class="badge-icon">${icon('wallet')}</span>
        <h2>${esc(title)}</h2><p>${esc(caption)}</p>${go('add','Agregar tarjeta','plus')}</section>`;
  }
  const filters=(group,choices)=>`<div class="filters" role="group" aria-label="Filtrar ${group}">${choices.map(([key,title,count],i)=>
    `<button data-${group}="${key}" aria-pressed="${i===0}">${title}${count===undefined?'':' <span class="quantity">'+count+'</span>'}</button>`).join('')}</div>`;
  function balanceTile(card,program){
    return `<article class="reward box" data-filter="${card.active?'pending':'paused'}" data-search="${esc(card.business+' '+card.theme.name+' '+program.name)}">
      <a class="shop-link" data-entry="balance-${esc(program.id)}" data-go="card/${card.id}" href="/app#card/${card.id}" data-theme-card="${card.id}">
        ${brand(card)}<b>${esc(card.business)}</b>${icon('right')}</a>
      <div class="reward-heading"><small>${esc(program.name)}</small>
        <span class="chip">${card.active?'Saldo':'En pausa'}</span></div>
      <h2>${esc(units(program.balance,program.kind,card))}</h2>
      <p>${card.active?'Abre tu tarjeta para ver cómo acumular.':'El negocio tiene en pausa la acumulación.'}</p>
      ${card.active?qrButton(card):''}</article>`;
  }
  function byProgress(a,b){
    const active=Number(b.card.active)-Number(a.card.active);
    if(active||!a.card.active)return active;
    const readyA=a.reward.remaining==='0',readyB=b.reward.remaining==='0';
    if(readyA||readyB)return Number(readyB)-Number(readyA);
    // Compare exact ratios without rounding currency or converting point
    // balances to floating point. Stable ties keep the original preference.
    const left=BigInt(a.reward.balance)*BigInt(b.reward.goal);
    const right=BigInt(b.reward.balance)*BigInt(a.reward.goal);
    return left===right?0:left>right?-1:1;
  }
  function benefits(){
    const items=account.cards.flatMap(card=>{
      const shared=sharedBalances(card);
      return card.rewards.map(reward=>({card,reward,shared}));
    });
    const extras=account.cards.some(card=>card.otherBalances.length);
    const title=heading('Mis beneficios');
    if(!items.length&&!extras)return title+emptyPage('Todavía no hay premios','Cuando uno de tus negocios tenga premios activos, aparecerán aquí.');
    items.sort(byProgress);
    const total=account.cards.reduce((n,c)=>n+c.otherBalances.length,items.length);
    const ready=items.filter(row=>row.card.active&&row.reward.remaining==='0').length;
    const paused=account.cards.reduce((n,c)=>c.active?n:n+c.rewards.length+c.otherBalances.length,0);
    const choices=[['all','Todos',total],['ready','Disponibles',ready],['pending','En progreso',total-ready-paused]];
    if(paused)choices.push(['paused','En pausa',paused]);
    const tiles=active=>items.filter(row=>row.card.active===active)
      .map(({card,reward,shared})=>rewardTile(card,reward,shared,true)).join('')+
      account.cards.filter(card=>card.active===active).flatMap(card=>card.otherBalances.map(item=>balanceTile(card,item))).join('');
    return title+`<div class="filter-block">${filters('beneficios',choices)}
        ${search('Buscar premio o negocio')}</div>${results}
        <div class="grid">${tiles(true)}${tiles(false)}</div>${filtered()}`;
  }
  function noticeTile(item,card){
    return `<article class="box announcement"><div class="shop-link" data-theme-card="${card.id}">${brand(card)}
      <strong>${esc(card.business)}</strong></div>${screen==='news'?'<h2>'+esc(item.title)+'</h2>':'<h3>'+esc(item.title)+'</h3>'}<p>${esc(item.body)}</p>
      ${item.until?'<small>Hasta el '+esc(date(item.until,card))+'</small>':''}
      <a class="link" data-entry="news-${esc(item.id||'ready')}" href="/app#card/${card.id}" data-go="card/${card.id}">Abrir tarjeta ${icon('right')}</a></article>`;
  }
  function news(){
    const title=heading('Avisos','Premios disponibles y mensajes vigentes de tus negocios.');
    if(!account.connected)return title+emptyPage('Tu primera tarjeta','Agrega una tarjeta y elige los avisos que quieres recibir.');
    const feed=[];
    for(const card of account.cards){
      for(const note of card.announcements)feed.push(noticeTile(note,card));
      if(card.ready)feed.push(noticeTile({title:card.ready===1?'Tienes un premio disponible':`Tienes ${card.ready} premios disponibles`,
        body:card.highlight.name+'. Consulta las condiciones y presenta tu QR en caja.'},card));
    }
    return title+`<details class="box notify" id="notify">
        <summary>${icon('bell')}<span>Avisos del dispositivo</span><small id="notify-summary"></small></summary>
        <p id="notify-state"></p>
        <button class="button secondary" data-action="notifications" hidden>Activar</button>
        <div id="device-notices" hidden></div></details>`+
      (feed.length?`<div class="grid">${feed.join('')}</div>`:'<div class="box empty"><h2>Todo al día</h2><p>Aquí aparecerán tus próximos premios y los mensajes que hayas autorizado.</p></div>')+
      hint('bell','Tú eliges','Entra en una tarjeta y abre «Mi tarjeta» para cambiar tus preferencias de cumpleaños y novedades.');
  }
  function programs(card){
    const shared=sharedBalances(card);
    const rules=card.programs.map(program=>`<details class="rule" data-program="${esc(program.id)}">
      <summary><span>${esc(program.name)}</span><b>${esc(units(program.balance,program.kind,card))}</b></summary>
      ${card.active?`<ul>${program.rules.map(line=>`<li>${esc(line)}</li>`).join('')}</ul>
        ${program.branches.length?'<p>Sucursales · '+esc(program.branches.join(' · '))+'</p>':''}`:'<p>La acumulación está pausada.</p>'}
    </details>`).join('');
    return `<div class="benefits-heading"><h2>Beneficios</h2><button type="button" class="link" data-action="reload-card">${icon('refresh')}Actualizar</button></div>
      ${!card.active?hint('info','Servicio en pausa','Tu saldo y tus movimientos se conservan. Consulta al negocio antes de tu próxima compra.'):''}
      ${card.rewards.length?`<div class="grid rewards">${card.rewards.map(item=>rewardTile(card,item,shared)).join('')}</div>`:
        hint('gift','Esta tarjeta todavía no tiene premios','Aquí verás las metas que active el negocio.')}
      ${rules?`<div class="box rules"><h3>Saldos y reglas</h3><p>Abre cada promoción para consultar sus condiciones.</p>${rules}</div>`:''}
      ${card.announcements.length?`<h2>Para ti</h2>${card.announcements.map(item=>noticeTile(item,card)).join('')}`:''}`;
  }
  // The birthday contract is MM-DD. It accepts leap day and never needs a year.
  const months=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const dayLimit=month=>[31,29,31,30,31,30,31,31,30,31,30,31][Number(month)-1]||0;
  const pad=value=>String(value).padStart(2,'0');
  function birthdayPicker(form){
    const {day,month}=form.elements;
    let chosen=Number(month.value);
    modal('Tu cumpleaños','<div class="birth-choice"></div><div class="birth-bottom"><button type="button" class="link" data-erase>Borrar fecha</button>'+
      '<button type="button" class="button secondary" data-action="close">Cancelar</button></div>','picker-sheet birth-picker');
    const box=$('.birth-choice',sheet);
    function apply(d){
      dismiss();
      if(!form.isConnected||mutation)return;
      month.value=d?pad(chosen):'';
      day.value=d?pad(d):'';
      preferenceChange(form);
    }
    function step(pickDay){
      const title=pickDay?months[chosen-1]:'Elige el mes';
      const count=pickDay?dayLimit(chosen):12;
      const active=pickDay?Number(day.value):chosen;
      const start=active>0&&active<=count?active:1;
      box.innerHTML='<div class="flex"><strong id="birth-step">'+title+'</strong>'+
        (pickDay?'<button type="button" class="link" data-back-month>Cambiar mes</button>':'')+'</div>'+
        '<div class="birth-grid '+(pickDay?'days':'months')+'" role="group" aria-labelledby="birth-step">'+
        Array.from({length:count},(_,i)=>{
          const value=i+1,label=pickDay?value+' de '+title.toLowerCase():months[i];
          return '<button type="button" tabindex="'+(value===start?0:-1)+'" aria-label="'+label+'" aria-pressed="'+
            (active===value)+'" data-value="'+value+'">'+(pickDay?value:label.slice(0,3))+'</button>';
        }).join('')+'</div>';
      const grid=$('.birth-grid',box),items=[...grid.children];
      grid.onkeydown=event=>{
        const index=items.indexOf(event.target);
        const cols=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
        const next={ArrowDown:index+cols,ArrowUp:index-cols,ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:count-1};
        if(!Object.hasOwn(next,event.key))return;
        event.preventDefault();
        const button=items[Math.max(0,Math.min(count-1,next[event.key]))];
        items.forEach(item=>item.tabIndex=item===button?0:-1);
        button.focus();
      };
      grid.onclick=event=>{
        const value=Number(event.target.closest('button')?.dataset.value);
        if(!value)return;
        if(pickDay)apply(value);
        else{chosen=value;step(true);}
      };
      if(pickDay)$('[data-back-month]',box).onclick=()=>step(false);
      items[start-1].focus();
    }
    $('[data-erase]',sheet).onclick=()=>apply(0);
    step(Boolean(chosen));
  }
  function preferenceChange(form){
    const {day,month,consent}=form.elements;
    const saved=month.querySelector('[selected]')?.value||'';
    const draft=day.value.trim();
    const changed=consent.checked!==consent.defaultChecked||saved!==month.value||
      (draft?pad(draft):'')!==day.defaultValue;
    if(changed)form.dataset.dirty='1';
    else delete form.dataset.dirty;
    $('[data-reset]',form).hidden=!changed;
    for(const field of [day,month])field.removeAttribute('aria-invalid');
    message(changed?'Tienes cambios sin guardar.':'',form);
  }
  function validBirthday(form){
    const {day,month}=form.elements;
    const value=day.value.trim();
    if(!value&&!month.value)return true;
    let field,text;
    if(!value||!month.value){
      field=value?month:day;
      text='Completa el día y el mes, o deja ambos vacíos.';
    }else if(!/^[0-9]{1,2}$/.test(value)||Number(value)<1||Number(value)>dayLimit(month.value)){
      field=day;
      text='Fecha inválida. Elige un día del 1 al '+dayLimit(month.value)+' para '+months[Number(month.value)-1].toLowerCase()+'.';
    }else return true;
    message(text,form);
    field.setAttribute('aria-invalid','true');
    field.focus();
    return false;
  }
  function cardSettings(card){
    const birthday=card.preferences.birthday?.split('-')||['',''];
    const buttons=['apple','google'].filter(key=>card.providers[key]).map(key=>
      `<button class="button secondary" data-pass="${key}">${icon('wallet')}${key==='apple'?'Apple':'Google'} Wallet</button>`).join('');
    return `<h2>Mi tarjeta</h2><div class="box"><h3>${esc(card.holder)}</h3><p>${esc(card.usage)}</p>
      ${buttons?`<p>También puedes guardar esta tarjeta en la aplicación de tu teléfono.</p>
        <div class="inline">${buttons}</div><div id="pass-link"></div>`:''}</div>
      <form id="preferences" class="box" novalidate><h3>Novedades del negocio</h3>
        <label class="checkbox"><input type="checkbox" name="consent" ${card.preferences.marketingConsent?'checked':''}>
          <span>Quiero recibir noticias y felicitaciones de ${esc(card.business)} en mis tarjetas.</span></label>
        <fieldset><legend>Cumpleaños opcional</legend>
          <button type="button" class="link" data-action="birthday" aria-haspopup="dialog">${icon('calendar')}Elegir fecha</button><div class="birthday">
          <label>Día<input name="day" aria-describedby="birthday-info preferences-status" type="text" autocomplete="bday-day" inputmode="numeric" maxlength="2" pattern="[0-9]{1,2}" value="${esc(birthday[1])}" placeholder="DD"></label>
          <label>Mes<select name="month" autocomplete="bday-month" aria-describedby="birthday-info preferences-status"><option value="">Mes</option>${Array.from({length:12},(_,i)=>{
            const number=String(i+1).padStart(2,'0');
            return `<option value="${number}" ${birthday[0]===number?'selected':''}>${months[i]}</option>`;
          }).join('')}</select></label></div></fieldset>
        <p id="birthday-info">Solo se comparte el día y el mes. Deja ambos vacíos para quitar la fecha.</p>
        <p id="preferences-status" data-message role="status"></p>
        <div class="preference-actions"><button type="submit" class="button primary">Guardar preferencias</button>
          <button type="button" class="link" data-reset data-action="undo-preferences" hidden>Deshacer cambios</button></div>
      </form>
      <div class="box">${row('trash','Quitar de mi Wallet','Conserva tus saldos en el negocio.','data-action="forget"')}</div>`;
  }
  function activity(card){
    const zone=({'America/Guayaquil':'Ecuador continental','Pacific/Galapagos':'Galápagos'})[card.timezone]||card.timezone;
    return `<h2>Movimientos</h2>${filters('movimientos',[['ALL','Todos'],['PURCHASE','Compras'],['REWARD','Canjes']])}
      ${zone?'<p class="history-zone">Hora de '+esc(zone)+'</p>':''}
      <div class="box history"><div id="events"></div><button data-action="more" class="button secondary" hidden>Ver más movimientos</button>
      <p data-message role="status"></p></div>`;
  }
  function detail(card,tab){
    const tabs=[['benefits','Beneficios'],['history','Movimientos'],['more','Mi tarjeta']];
    return `<div class="card-actions">${returnView?back(titles[returnView.name],returnView.name):back()}<button class="link" data-action="favorite" aria-pressed="${card.favorite}" aria-label="Tarjeta favorita">
        ${icon('star')}<span>${card.favorite?'Favorita':'Destacar'}</span></button></div><div class="detail"><aside>
      ${face(card)}${qrButton(card)}<h1>${esc(card.business)}</h1><p>${esc(card.welcome)}</p>
      ${installCallout()}</aside>
      <section class="card-details"><nav class="sections" aria-label="Secciones de la tarjeta">${tabs.map(([name,title])=>
        `<a data-go="card/${card.id}/${name}" href="/app#card/${card.id}/${name}" ${name===tab?'aria-current="page"':''}>${title}</a>`).join('')}</nav>
        ${tab==='history'?activity(card):tab==='more'?cardSettings(card):programs(card)}</section></div>`;
  }
  function historyItem(entry,card,hour){
    const purchase=entry.kind==='PURCHASE';
    const amount=purchase?money(entry.paid,card.currency):'−'+units(entry.cost,entry.unit,card);
    return `<article class="history-item" tabindex="-1"><span class="badge-icon">${icon(purchase?'history':'gift')}</span>
      <div><div class="flex"><strong>${purchase?'Compra':esc(entry.name)}</strong><b>${esc(amount)}</b></div>
        <small><time datetime="${esc(entry.at)}">${esc(hour)}</time>${entry.branch?' · '+esc(entry.branch):''}</small>
        ${entry.saved&&BigInt(entry.saved)>0n?'<p>Descuento · '+esc(money(entry.saved,card.currency))+'</p>':''}
        ${entry.earned.map(b=>`<p>+${esc(units(b.amount,b.kind,card))} · ${esc(b.program)}</p>`).join('')}</div></article>`;
  }
  let activityRequest,passSeq=0;
  function readActivity(id,kind,before){
    activityRequest?.abort();
    const request=activityRequest=new AbortController();
    const query=new URLSearchParams({kind});
    if(before)query.set('before',before);
    // This read can finish before the list. Keep its outcome inside this
    // navigation until the device and card are both authorized again.
    const result=api(cardPath(id)+'/activity?'+query,undefined,false,request.signal)
      .then(data=>({data}),error=>({error}));
    return {id,kind,request,result};
  }
  async function loadActivity(before,opening){
    const list=$('#events'),button=$('[data-action="more"]');
    if(!list||!current)return;
    const group=$('[data-movimientos][aria-pressed="true"]').dataset.movimientos;
    const read=opening&&opening.request===activityRequest&&!before&&
      opening.id===current.id&&opening.kind===group?opening:readActivity(current.id,group,before);
    const {signal}=read.request;
    const returnFocus=document.activeElement===button;
    list.setAttribute('aria-busy','true');
    button.disabled=true;
    if(!before){list.replaceChildren();button.hidden=true;delete button.dataset.next;}
    message('Buscando movimientos…');
    try{
      const {data,error}=await read.result;
      if(signal.aborted||!list.isConnected||read.request!==activityRequest)return;
      if(error)throw error;
      const timeZone=current.timezone;
      const day=new Intl.DateTimeFormat('es-EC',{timeZone,weekday:'long',day:'numeric',month:'long',year:'numeric'});
      const hour=new Intl.DateTimeFormat('es-EC',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      // The next page can continue the same business day, even across UTC midnight.
      let previous=list.querySelector('.history-day:last-of-type')?.textContent;
      const count=list.querySelectorAll('.history-item').length;
      const html=data.items.map(item=>{
        const instant=new Date(item.at),date=day.format(instant);
        const heading=previous===date?'':'<h3 class="history-day">'+esc(date)+'</h3>';
        previous=date;
        return heading+historyItem(item,current,hour.format(instant));
      }).join('');
      list.insertAdjacentHTML('beforeend',html);
      const shown=count+data.items.length;
      message(!shown?'Todavía no tienes movimientos de este tipo.':
        (shown===1?'1 movimiento':'Mostrando '+shown+' movimientos')+(data.next?' · Hay más por consultar.':''));
      button.dataset.next=data.next||'';button.hidden=!data.next;
      button.textContent='Ver más movimientos';
      if(before&&returnFocus&&(document.activeElement===document.body||document.activeElement===button)){
        const first=list.querySelectorAll('.history-item')[count];
        first?.focus({preventScroll:true});
        first?.scrollIntoView({block:'nearest'});
      }
    }catch(error){
      if(signal.aborted||!list.isConnected||read.request!==activityRequest)return;
      if([401,404].includes(error.status)){
        await navigate('home',true);snack('El acceso a esta tarjeta cambió. Revisa tus tarjetas.');return;
      }
      button.hidden=false;button.textContent='Volver a intentar';message(error.message);
    }finally{
      if(read.request===activityRequest)activityRequest=null;
      if(!signal.aborted){button.disabled=false;list.removeAttribute('aria-busy');}
    }
  }
  function add(){
    return back()+heading('Agregar tarjeta','Usa el QR de registro o de recuperación que te entrega el negocio.')+
      `<section class="split"><div class="box scan-box"><div aria-hidden="true" class="scan-icon">${icon('scan')}</div>
        <h2>Escanea el QR del negocio</h2><p>Si ya tienes la imagen, también puedes abrirla desde aquí. La lectura se hace en este dispositivo.</p>
        <div class="inline"><button class="button primary" data-action="scan">${icon('scan')}Abrir cámara</button>
          <button class="button secondary" data-action="image">${icon('image')}Elegir imagen</button></div>
        <input type="file" id="photo" accept="image/*" hidden><p id="scan-error" role="status"></p></div>
        <div><form id="business-link" class="box"><h2>Tengo un enlace</h2>
          <label>Enlace de registro o recuperación<input type="text" inputmode="url" placeholder="Pega el enlace del negocio" name="join" required maxlength="320" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
          <button type="submit" class="button secondary">Continuar ${icon('arrow')}</button><p data-message role="alert"></p></form>
        <div class="box">${row('key','Ingresar código','Añade la tarjeta que acabas de registrar en otro navegador.','data-action="code"')}
          ${row('shield','Recuperar mi tarjeta','Conserva tus saldos y premios.','data-action="help"')}</div></div></section>`;
  }
  let devices=[];
  function accessNotice(){
    const due=account.renewal;
    if(!due||!['settings','home','benefits','news'].includes(screen))return '';
    return `<aside class="access-notice" aria-label="Vencimiento del acceso"><span class="badge-icon">${icon('shield')}</span>
      <div><strong>Tu acceso vence el ${esc(date(due.until))}</strong>
        <p>${due.other?'Renueva por 180 días con un código de otro equipo vinculado.':
          'Este es tu único acceso. Vincula otro equipo tuyo para poder renovar. Tus saldos se conservan.'}</p>
        <button type="button" class="link" data-action="${due.other?'renew':'pair'}">${due.other?'Renovar acceso':'Vincular otro equipo'}${icon('arrow')}</button>
      </div></aside>`;
  }
  function settings(){
    return heading('Ajustes','Administra el acceso a tus tarjetas.')+`<section class="split"><div><div class="box">
        <h2>Mi Wallet</h2>${row('mobile','Instalar Lúmina Wallet','Guía para tu dispositivo.','data-go="install" data-install-link')}
        ${account.connected?row('devices','Vincular dispositivo','Accede a tus tarjetas desde otro equipo.','data-action="pair"'):row('devices','Tengo un código','Vincula este dispositivo a tu Wallet.','data-action="code"')}
        ${row('bell','Avisos','Configura tus preferencias.','data-go="news"')}
        ${row('shield','Recuperar una tarjeta','Si cambias de teléfono o pierdes el acceso.','data-action="help"')}
        <label class="palette">Apariencia<select id="palette"><option value="system">Sistema</option><option value="light">Claro</option><option value="dark">Oscuro</option></select></label>
        <fieldset id="finishes" aria-describedby="finish-info"><legend>Acabado</legend>
          <div class="finish-options">${[['glass','Cristal'],['tinted','Teñido'],['solid','Sólido']].map(([value,title])=>
            `<label><input type="radio" name="finish" value="${value}"><span>${title}</span></label>`).join('')}</div>
        </fieldset>
        <p id="finish-info" role="status"></p>
      </div>${hint('info','Tu información','Cada negocio administra su propia tarjeta. Los saldos de cada promoción se mantienen separados.')}</div>
      <div>${account.connected?`<div class="box"><h2>Dispositivos con acceso</h2><p>Si no reconoces uno, retira su acceso.</p>
      ${devices.map(d=>`<div class="device"><div><b>${esc(d.kind)}${d.current?' · Este dispositivo':''}</b>
        <small>Desde ${esc(date(d.added))}</small><small>Acceso hasta ${esc(date(d.expires))}</small></div>
        <button class="link danger" data-revoke="${d.id}">${d.current?'Cerrar sesión':'Desvincular'}</button></div>`).join('')}</div>`:
        emptyPage('Agrega tu primera tarjeta','Tus dispositivos vinculados aparecerán aquí.')}</div></section>`;
  }
  // Match the public registration surface on this origin, even when storage is blocked.
  const systemDark=matchMedia('(prefers-color-scheme: dark)');
  const opaque=matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const normalPalette=value=>['light','dark'].includes(value)?value:'system';
  const normalFinish=value=>['solid','tinted'].includes(value)?value:'glass';
  let palette='system',finish='glass';
  function appearance(){
    const dark=palette==='dark'||palette==='system'&&systemDark.matches;
    const root=document.documentElement,material=opaque.matches?'solid':finish;
    root.dataset.appearance=dark?'dark':'light';
    root.dataset.material=material;
    for(const meta of document.querySelectorAll('meta[name="theme-color"]'))meta.content=dark?'#091327':'#f1f5fb';
    const choice=$('#palette'),options=$('#finishes');
    if(choice)choice.value=palette;
    if(options){
      options.disabled=opaque.matches;
      for(const radio of options.elements)radio.checked=radio.value===material;
      $('#finish-info').textContent=opaque.matches?'Tu dispositivo limita la transparencia. Se usará el acabado sólido.':{
        glass:'Los controles dejan ver los colores del fondo.',
        tinted:'El tinte resalta los controles y las opciones elegidas.',
        solid:'Las barras y controles tienen un fondo opaco.'
      }[material];
    }
  }
  function readDisplay(){
    try{
      palette=normalPalette(localStorage.getItem('lumina.appearance'));
      finish=normalFinish(localStorage.getItem('lumina.finish'));
    }catch{/* Keep the current choice in memory. */}
    appearance();
  }
  readDisplay();
  systemDark.addEventListener?.('change',appearance);
  opaque.addEventListener?.('change',appearance);
  addEventListener('storage',event=>{
    if(!event.key||['lumina.appearance','lumina.finish'].includes(event.key))readDisplay();
  });
  // Engines without customizable selects use the Wallet sheet. Keep native
  // controls for forced colors, keyboard type-ahead and assistive input.
  if(typeof sheet.showModal==='function'&&!CSS.supports('appearance: base-select')){
    const forced=matchMedia('(forced-colors: active)');
    const allowed=field=>field instanceof HTMLSelectElement&&field.matches('#palette,.birthday select')&&
      !forced.matches&&!mutation&&!sheet.open&&!field.disabled;
    function choose(field){
      field.focus({preventScroll:true});
      modal(field.id==='palette'?'Apariencia':'Mes de cumpleaños',
        '<div class="picker-list">'+Array.from(field.options,(option,index)=>
          '<button type="button" data-option="'+index+'" aria-pressed="'+option.selected+'">'+
          esc(option.value?option.label:'Sin mes')+(option.selected?icon('check'):'')+'</button>').join('')+'</div>','picker-sheet');
      const list=$('.picker-list',sheet),items=[...list.children];
      items[field.selectedIndex]?.focus();
      list.onclick=event=>{
        const selected=event.target.closest('[data-option]');
        if(!selected)return;
        const index=Number(selected.dataset.option);
        dismiss();
        if(!field.isConnected||field.disabled||field.selectedIndex===index)return;
        field.selectedIndex=index;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
      };
      list.onkeydown=event=>{
        const current=items.indexOf(event.target);
        const next={ArrowDown:current+1,ArrowUp:current-1,Home:0,End:items.length-1};
        if(!Object.hasOwn(next,event.key))return;
        event.preventDefault();
        items[Math.max(0,Math.min(items.length-1,next[event.key]))].focus();
      };
    }
    document.addEventListener('mousedown',event=>{
      if(event.button===0&&allowed(event.target))event.preventDefault();
    });
    document.addEventListener('click',event=>{
      if(!event.defaultPrevented&&allowed(event.target)){event.preventDefault();choose(event.target);}
    });
    document.addEventListener('keydown',event=>{
      if(!event.defaultPrevented&&!event.isComposing&&!event.ctrlKey&&!event.metaKey&&allowed(event.target)&&
          (['F4',' ','Enter'].includes(event.key)||event.altKey&&event.key==='ArrowDown')){
        event.preventDefault();choose(event.target);
      }
    });
  }
  function help(){
    modal('Recupera tu tarjeta',`<div class="dialog-body"><p>Si puedes abrir tu Wallet en otro equipo, entra en <b>Ajustes → Vincular dispositivo</b> y usa el código aquí.</p>
      <button class="button secondary" data-action="code">Tengo un código</button>
      <h3>Si ya no tienes acceso</h3><ol><li>Visita el negocio y pide al dueño que verifique tu identidad.</li>
        <li>Escanea el QR de recuperación antes de que venza. Dura cinco minutos y se usa una sola vez.</li>
        <li>Pulsa <b>Recuperar mi tarjeta</b> y guárdala en Lúmina Wallet.</li></ol>
      <p>Se conservan tus saldos y premios. Al confirmar la recuperación se retira esta tarjeta de los equipos anteriores en Lúmina Wallet. Si perdiste un equipo, desvincúlalo en Ajustes.</p>
      <p>El QR que presentas en caja solo identifica tu tarjeta.</p>
      ${go('add','Agregar tarjeta','scan')}</div>`);
  }
  function codeDialog(renew=false){
    const instructions=renew?'En otro equipo con esta Wallet, abre Ajustes → Vincular dispositivo → Crear código. Escríbelo aquí para renovar este acceso durante 180 días.':
      'Usa tu código de Ajustes o de registro. Nunca uses el de otra persona.';
    modal(renew?'Renovar acceso':'Ingresar código',`<form id="connect" data-renew="${renew}"><p id="code-hint">${instructions}</p>
      <label>Código de 12 caracteres<input name="code" required class="code" aria-describedby="code-hint" placeholder="XXXX XXXX XXXX" maxlength="17" autocapitalize="characters" spellcheck="false" autocomplete="off"></label>
      <p data-message role="alert"></p><button class="button primary" type="submit">${renew?'Renovar acceso':'Vincular'} ${icon('arrow')}</button></form>`,'code-sheet');
    $('#connect input').focus();
  }
  async function perform(root,action){
    if(mutation)return;
    mutation=true;
    const controls=[...root.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled])')];
    const active=iteration;
    root.setAttribute('aria-busy','true');controls.forEach(button=>button.disabled=true);
    try{await action();}
    catch(error){
      if(active!==iteration||error.name==='AbortError')return;
      if(error.status===401){dismiss();await render();snack('Vuelve a vincular este dispositivo.');return;}
      message(error.message,root);
    }finally{
      mutation=false;root.removeAttribute('aria-busy');controls.forEach(button=>button.disabled=false);
    }
  }
  function favorite(button){
    const card=current;
    if(!card)return;
    perform(button.closest('.card-actions'),async()=>{
      const response=await api(cardPath(card.id)+'/favorite',{favorite:!card.favorite});
      if(!button.isConnected||current!==card)return;
      card.favorite=response.favorite;
      changed();
      button.setAttribute('aria-pressed',String(response.favorite));
      button.querySelector('span').textContent=response.favorite?'Favorita':'Destacar';
      snack(response.favorite?'Esta tarjeta aparecerá primero en tu Wallet.':'Tarjeta retirada de favoritas.');
    });
  }
  function confirmation(title,copy,cta,run,destructive=false){
    modal(title,`<div class="dialog-body"><p>${esc(copy)}</p><p data-message role="alert"></p>
      <div class="inline"><button class="button secondary" data-action="close">Cancelar</button>
        <button id="confirm" class="button ${destructive?'destructive':'primary'}">${esc(cta)}</button></div></div>`);
    $('#confirm').onclick=()=>perform(sheet,run);
  }
  function pair(){
    confirmation('Vincular dispositivo','Crea un código solo si tienes a mano tu otro dispositivo. Quien lo use podrá ver todas tus tarjetas, tus movimientos y tus QR. Nunca lo envíes a otra persona.','Crear código',async()=>{
      const data=await api('/device-code',confirmed);
      modal('Vincula tu otro equipo',`<div class="dialog-body"><p>En el otro equipo abre Lúmina Wallet y toca <b>Tengo un código</b>. Si su acceso está por vencer, elige <b>Renovar acceso</b>.</p>
        <strong class="passcode">${esc(data.code.match(/.{1,4}/g).join(' '))}</strong><p id="expiry"></p>
        <p>Este código solo puede usarse una vez. No lo compartas.</p><p data-message role="status"></p>
        <div class="inline"><button class="button secondary" data-action="cancel-code">Anular código</button>
        <button class="button primary" data-action="close">Listo</button></div></div>`);
      const until=Date.now()+data.expiresIn*1000;
      const tick=()=>{
        const seconds=Math.ceil((until-Date.now())/1000);
        if(seconds<=0){dismiss();snack('El código venció.');return;}
        $('#expiry').textContent=`Vence en ${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
      };
      const timer=setInterval(tick,1000);clearSheet=()=>clearInterval(timer);tick();
    });
  }
  function revoke(id){
    const device=devices.find(d=>d.id===id);
    if(!device)return;
    const title=device.current?'Cerrar sesión':'Desvincular '+device.kind;
    const copy=devices.length===1?'Este es tu único acceso. Tus saldos se conservan. Para volver, deberás recuperar cada tarjeta en el negocio.':
      'Este acceso dejará de funcionar. Las tarjetas seguirán disponibles en tus otros dispositivos vinculados.';
    confirmation(title,copy,title,async()=>{
      await api('/disconnect',{id});
      changed();
      dismiss();await render();snack(device.current?'Sesión cerrada.':'Dispositivo desvinculado.');
    },true);
  }
  function forget(){
    const card=current;
    confirmation('Quitar tarjeta de mi Wallet',`${card.business} dejará de aparecer en tus dispositivos vinculados. Tu saldo se conserva en el negocio. Para volver a agregarla necesitarás recuperar la tarjeta.`,
      'Quitar tarjeta',async()=>{await api('/forget',{id:card.id});changed();dismiss();await navigate('home');snack('Tarjeta retirada de Lúmina Wallet.');},true);
  }
  async function showQr(id,choice){
    const card=byId(id);
    if(!card)return;
    // The choice is a reminder for the holder. Only the card is encoded,
    // and the cashier still verifies availability and confirms redemption.
    const reward=card.active&&choice&&card.rewards.find(r=>r.id===choice&&r.remaining==='0');
    const detail=reward?
      '<span class="qr-choice">Quiero canjear</span><strong>'+esc(reward.name)+'</strong>'+
      '<p>Confirma el premio en caja. El QR solo identifica tu tarjeta.</p>':
      '<strong>Presenta este código en caja</strong><p>Para canjear, indica el premio y confirma con la persona que te atiende.</p>';
    modal(card.business,'<div class="qr-dialog"><div class="qr-frame"><p role="status">Abriendo tu QR…</p></div>'+
      '<div class="qr-note">'+detail+'<p class="qr-clock" role="timer" hidden></p></div></div>','qr-sheet');
    const frame=$('.qr-frame',sheet),countdown=$('.qr-clock',sheet);
    try{
      const blob=await api(cardPath(id)+'/qr',undefined,true);
      if(!frame.isConnected)return;
      const url=URL.createObjectURL(blob);
      const image=new Image();image.alt='QR personal de '+card.business;image.src=url;
      let ticker;
      const end=Date.now()+180000;
      const timer=setTimeout(()=>{if(frame.isConnected)dismiss();},180000);
      clearSheet=()=>{clearTimeout(timer);clearInterval(ticker);URL.revokeObjectURL(url);};
      await image.decode();
      if(!frame.isConnected)return;
      frame.replaceChildren(image);
      const tick=()=>{
        if(!frame.isConnected)return;
        const left=Math.ceil((end-Date.now())/1000);
        if(left<=0){dismiss();return;}
        countdown.textContent='Se oculta en '+Math.floor(left/60)+':'+pad(left%60);
      };
      countdown.hidden=false;ticker=setInterval(tick,1000);tick();
    }catch(error){
      if(!frame.isConnected)return;
      if([401,404].includes(error.status)){dismiss();await render();snack(error.message);return;}
      clearSheet();clearSheet=()=>{};
      frame.classList.add('qr-retry');
      frame.innerHTML='<p role="alert">No se pudo abrir el QR. Revisa tu conexión.</p>'+
        '<button class="button secondary" type="button">Volver a intentar</button>';
      $('button',frame).addEventListener('click',()=>showQr(id,choice),{once:true});
    }
  }
  async function pass(provider){
    const name=provider==='apple'?'Apple Wallet':'Google Wallet';
    const card=current,seq=++passSeq;
    const host=$('#pass-link');
    if(!host||!card)return;
    host.textContent='Preparando tu tarjeta…';
    const start=Date.now();
    const controls=[...main.querySelectorAll('[data-pass]')];
    controls.forEach(el=>el.disabled=true);
    try{
      const response=await api(cardPath(card.id)+'/pass/'+provider,confirmed);
      if(!host.isConnected||seq!==passSeq)return;
      const url=new URL(response.url);
      const ok=!url.username&&!url.password&&!url.hash&&!url.search&&(provider==='apple'?
        url.origin===location.origin&&/^\/wallet\/apple\/download\/[A-Za-z0-9_-]{43}$/.test(url.pathname):
        url.origin==='https://pay.google.com'&&/^\/gp\/v\/save\/[A-Za-z0-9_.-]+$/.test(url.pathname));
      if(!ok||!Number.isFinite(response.expiresIn)||response.expiresIn<=0||response.expiresIn>3600)throw new Error('No se pudo comprobar el enlace.');
      const end=start+response.expiresIn*1000;
      const link=document.createElement('a');
      link.className='button primary';link.textContent='Añadir a '+name;link.rel='noreferrer';link.href=url.href;
      const expire=()=>{if(link.isConnected)host.textContent='El enlace venció. Vuelve a elegir '+name+'.';};
      link.onclick=event=>{if(Date.now()>=end||current!==card||seq!==passSeq){event.preventDefault();expire();}};
      host.replaceChildren(link);setTimeout(expire,Math.max(0,end-Date.now()));
    }catch(error){if(host.isConnected&&seq===passSeq)host.textContent=error.message;}
    finally{controls.forEach(el=>el.disabled=false);}
  }

  // Only a QR published by this installation can open a registration or a restore.
  // Neither the contents of an image nor the camera frames leave the device.
  function openRegistration(raw){
    let link;
    try{link=new URL(raw.trim());}catch{}
    if(!link||link.origin!==location.origin||link.username||link.password||link.search||
       !/^\/join\/[a-z0-9][a-z0-9-]{2,59}$/.test(link.pathname)||
       (link.hash&&!/^#restore=[A-Za-z0-9_-]{43}$/.test(link.hash))){
      throw new Error('Usa el QR de registro o recuperación del negocio. El QR personal solo se presenta en caja.');
    }
    dismiss();
    $('#business-link')?.reset();
    location.assign(link.pathname+link.hash);
  }
  let codec;
  function decoder(){
    if(!codec)codec=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/jsqr.js';
      script.onload=()=>typeof window.jsQR==='function'?resolve(window.jsQR):script.onerror();
      script.onerror=()=>{codec=null;reject(new Error('No pudimos abrir el lector. Puedes pegar el enlace del negocio.'));};
      document.head.append(script);
    });
    return codec;
  }
  function decode(input,read){
    const width=input.videoWidth||input.naturalWidth,height=input.videoHeight||input.naturalHeight;
    if(!width||!height)return;
    const scale=Math.min(1,1280/Math.max(width,height));
    const frame=document.createElement('canvas');
    frame.width=Math.max(1,Math.round(width*scale));frame.height=Math.max(1,Math.round(height*scale));
    const context=frame.getContext('2d',{willReadFrequently:true});
    context.drawImage(input,0,0,frame.width,frame.height);
    const pixels=context.getImageData(0,0,frame.width,frame.height);
    return read(pixels.data,pixels.width,pixels.height,{inversionAttempts:'attemptBoth'})?.data;
  }
  async function readPhoto(file){
    const status=$('#scan-error');
    if(!file||!status)return;
    if(!file.type.startsWith('image/')||file.size>20*1024*1024){
      status.textContent='Elige una imagen de hasta 20 MB.';return;
    }
    status.textContent='Buscando el QR…';
    const image=new Image(),url=URL.createObjectURL(file);
    try{
      image.src=url;
      const [read]=await Promise.all([decoder(),image.decode()]);
      if(!status.isConnected)return;
      const value=decode(image,read);
      if(!value){status.textContent='No encontramos un QR. Prueba con una foto más cercana o pega el enlace.';return;}
      status.textContent='';
      try{openRegistration(value);}catch(error){status.textContent=error.message;}
    }catch{if(status.isConnected)status.textContent='No se pudo leer la imagen. Prueba con otra o pega el enlace.';}
    finally{URL.revokeObjectURL(url);}
  }
  async function scan(){
    const fallback='Puedes elegir una foto o pegar el enlace de registro.';
    if(!navigator.mediaDevices?.getUserMedia){$('#scan-error').textContent='Cámara no disponible. '+fallback;return;}
    modal('Escanea el QR',`<div class="camera"><video autoplay muted playsinline></video>
      <p data-message role="status">Permite usar la cámara y centra el QR del negocio.</p>
      <button data-action="image" class="button secondary">Elegir imagen</button></div>`,'camera-sheet');
    const video=$('video',sheet);
    let timer,stream;
    function stop(){
      stream?.getTracks().forEach(track=>track.stop());
      video.srcObject=null;
      clearTimeout(timer);
    }
    clearSheet=stop;
    try{
      const read=await decoder();
      if(!video.isConnected)return;
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
      if(!video.isConnected||document.hidden){stop();return;}
      video.srcObject=stream;
      await video.play();
      const step=()=>{
        if(!video.isConnected||document.hidden){stop();return;}
        try{
          const value=decode(video,read);
          if(value){openRegistration(value);return;}
        }catch(error){message(error.message||fallback,sheet);}
        timer=setTimeout(step,250);
      };
      step();
    }catch{
      stop();
      if(video.isConnected)message('No se pudo abrir la cámara. '+fallback,sheet);
    }
  }

  const alertsKey='lumina.customer-notices';
  function alertsEnabled(){
    try{return Notification.permission==='granted'&&localStorage.getItem(alertsKey)==='yes';}
    catch{return false;}
  }
  function resetAlerts(){
    try{localStorage.removeItem(alertsKey);}catch{}
  }
  async function notificationSettings(){
    const info=$('#notify-state'),button=$('[data-action="notifications"]');
    if(!info||!button)return;
    const push=$('#device-notices'),signal=controller.signal;
    const supported=await window.luminaDeviceAlerts?.setup(push,{
      request:body=>api('/alerts',body,false,signal),registration:installer.worker,signal,
      onChange:active=>{
        resetAlerts();
        if(info.isConnected)$('#notify-summary').textContent=active?'Activos':'Configurar';
        if(active&&info.isConnected&&!document.hidden){
          api('/alerts/read',{snapshots:account.cards.map(c=>c.snapshot)},false,signal).catch(()=>{});
        }
      }
    });
    if(!info.isConnected)return;
    if(supported){info.hidden=true;button.hidden=true;push.hidden=false;return;}
    if(!('Notification'in window)||!isSecureContext||!(await installer.worker)?.showNotification){
      info.textContent=/iPhone|iPad|iPod/.test(navigator.userAgent)&&!installer.installed()?
        'Instala tu Wallet y ábrela desde la pantalla de inicio para activar los avisos.':
        'Consulta las novedades aquí. Este navegador no ofrece avisos del sistema.';return;
    }
    if(Notification.permission==='denied'){
      info.textContent='Para usar los avisos, permite las notificaciones en los ajustes del dispositivo.';return;
    }
    const enabled=alertsEnabled();
    $('#notify-summary').textContent=enabled?'Activos':'Configurar';
    info.textContent=enabled?'Recibirás un aviso si llegan novedades mientras usas la app.':'Opcional. Recibe avisos de nuevos premios y mensajes mientras usas la app.';
    button.hidden=false;button.textContent=enabled?'Desactivar':'Activar';
  }
  async function toggleNotifications(){
    try{
      if(alertsEnabled())resetAlerts();
      else{
        const allowed=await Notification.requestPermission();
        if(allowed==='granted'&&account.connected)localStorage.setItem(alertsKey,'yes');
        else snack('Puedes consultar tus avisos aquí en cualquier momento.');
      }
    }catch{snack('No fue posible cambiar los avisos en este dispositivo.');}
    await notificationSettings();
  }
  async function announce(previous,next){
    if(!alertsEnabled()||document.hidden||!document.hasFocus())return;
    const fresh=next.cards.some(card=>{
      const before=index(previous.cards).get(card.id);
      return before&&(card.ready>before.ready||card.announcements.some(note=>!before.announcements.some(old=>old.id===note.id)));
    });
    if(!fresh)return;
    try{
      const worker=await installer.worker;
      if(!alertsEnabled()||document.hidden)return;
      await worker?.showNotification('Lúmina Wallet',{body:'Tienes novedades. Abre tu Wallet para verlas.',
        icon:'/app/icon-192.png',tag:'lumina-wallet-news'});
    }catch{ /* The in-app announcements remain accessible. */ }
  }

  const selectedGroup=()=>$('.filter-block [aria-pressed="true"]',main);
  const groupOf=choice=>choice?.dataset.beneficios||choice?.dataset.tarjetas||'all';
  function listView(){
    return {name:screen,query:$('#search')?.value||'',group:groupOf(selectedGroup()),y:window.scrollY};
  }
  // A render replaces the search box and its rows together. Normalize the
  // business, program and award labels once for that view, never in storage.
  const searches=new WeakMap();
  function filter(){
    const input=$('#search');
    if(!input)return;
    const query=plain(input.value).trim(),group=groupOf(selectedGroup());
    const words=query?query.split(/\s+/):[];
    if(!searches.has(input)){
      searches.set(input,Array.from(main.querySelectorAll('[data-search]'),el=>
        ({el,text:plain(el.dataset.search),groups:el.dataset.filter.split(' ')})));
    }
    const entries=searches.get(input),counts={all:0,ready:0,favorite:0,pending:0,paused:0};
    let visible=0;
    for(const {el,text,groups} of entries){
      const match=words.every(word=>text.includes(word));
      if(match){
        counts.all++;
        for(const name of groups)if(Object.hasOwn(counts,name))counts[name]++;
      }
      const show=match&&(group==='all'||groups.includes(group));
      if(el.hidden===show)el.hidden=!show;
      if(show)visible++;
    }
    for(const badge of main.querySelectorAll('.filters .quantity')){
      const count=String(counts[groupOf(badge.parentElement)]);
      if(badge.textContent!==count)badge.textContent=count;
    }
    const none=$('.none'),add=$('.cards .add-card');
    if(add)add.hidden=Boolean(query)||group!=='all';
    if(none){
      none.hidden=visible!==0;
      if(!visible){
        const other=counts.all>0;
        $('p',none).textContent=other?'Hay resultados en otros filtros.':
          screen==='home'?'Prueba con otro nombre de negocio.':'Busca otro premio, promoción o negocio.';
        $('[data-action=clear-group]',none).hidden=!other;
      }
    }
    const info=$('.search-results',main);
    if(info){
      info.hidden=!query&&group==='all';
      const status=$('[role=status]',info);
      const result=visible+(visible===1?' resultado':' resultados')+' de '+entries.length;
      if(status.textContent!==result)status.textContent=result;
    }
  }
  function restoreList(view){
    const attr=view.name==='home'?'data-tarjetas':'data-beneficios';
    const button=Array.from(main.querySelectorAll('['+attr+']')).find(el=>el.getAttribute(attr)===view.group);
    if(button)select(button,attr);
    if($('#search'))$('#search').value=view.query;
    filter();
  }
  function select(button,attribute){
    for(const item of main.querySelectorAll('['+attribute+']'))item.setAttribute('aria-pressed',String(item===button));
  }
  const locationFor=name=>['install','add'].includes(name)?'/app/'+name:'/app'+(name==='home'?'':'#'+name);
  async function navigate(name,replace=false,source=null){
    const target=locationFor(name);
    $('#toast').hidden=true;
    if(location.pathname+location.search+location.hash!==target)history[replace?'replaceState':'pushState'](null,'',target);
    await render(undefined,false,source);
  }
  function destination(){
    const part=location.pathname.split('/')[2];
    if(['install','add'].includes(part))return [part];
    const [name,id,tab]=location.hash.slice(1).split('/');
    if(name==='card'&&idPattern.test(id))return ['card',id,['more','history'].includes(tab)?tab:'benefits'];
    return [['home','settings','benefits','news','install','add'].includes(name)?name:'home'];
  }
  function normalize(response){
    if(!response.connected)return {connected:false,cards:[]};
    if(!Array.isArray(response.cards))throw new Error('No se pudo leer tu Wallet. Vuelve a intentarlo.');
    return response;
  }
  function updateAccount(next){
    if(!next.connected){returnView=null;resetAlerts();}
    account=next;
  }
  function reset(){
    clearTimeout(reconnectTimer);
    iteration++;controller.abort();controller=new AbortController();
    activityRequest?.abort();activityRequest=null;
    dismiss();current=null;devices=[];passSeq++;
  }
  function focus(){
    window.scrollTo(0,0);
    main.focus({preventScroll:true});
  }
  const titles={home:'Mis tarjetas',settings:'Ajustes',benefits:'Mis beneficios',news:'Avisos',add:'Agregar tarjeta',install:'Instalación',card:'Mi tarjeta'};
  let routeKey='',pendingChange=false;
  async function render(snapshot,quiet=false,source=null){
    const [name,id,tab]=destination();
    const switchingTab=screen==='card'&&id&&current?.id===id;
    const known=switchingTab&&current.snapshot;
    const list=['home','benefits','news'].includes(screen)?listView():null;
    if(name==='card'&&list&&byId(id)){
      const links=[...main.querySelectorAll('[data-go="card/'+id+'"]')];
      const index=links.indexOf(source||document.activeElement);
      returnView={...list,id,index:Math.max(0,index),entry:links[index]?.dataset.entry,top:links[index]?.getBoundingClientRect().top};
    }else if(name==='card'&&returnView?.id!==id)returnView=null;
    const returning=screen==='card'&&returnView?.name===name?returnView:null;
    if(name!=='card')returnView=null;
    const movement=quiet&&switchingTab?$('[data-movimientos][aria-pressed=true]')?.dataset.movimientos:null;
    const choicesOpen=quiet&&$('#notify')?.open;
    const openRules=quiet&&switchingTab?new Set([...main.querySelectorAll('.rule[open]')].map(el=>el.dataset.program)):null;
    const y=window.scrollY;
    reset();
    const seq=iteration;
    screen=name;routeKey=location.pathname+location.hash;pendingChange=false;loading=true;
    document.title=titles[screen]+' · Lúmina Wallet';
    main.setAttribute('aria-busy','true');
    main.inert=true;
    let opening=null;
    const paintTimer=setTimeout(()=>{
      if(!valid(seq)||quiet)return;
      const wait=name==='card'&&tab==='history'?'Buscando tus movimientos…':
        name==='card'?'Abriendo tu tarjeta…':name==='benefits'?'Buscando tus beneficios…':
        name==='news'?'Consultando tus avisos…':name==='settings'?'Abriendo tus ajustes…':'Abriendo tu Wallet…';
      main.innerHTML='<div class="loading" role="status">'+img+'<p>'+wait+'</p></div>';
      main.inert=false;
    },220);
    try{
      if(screen!=='install'){
        // Only request a detail concurrently for an already known card.
        // Both endpoints authorize the current device. Render nothing until
        // the current collection also confirms access to that exact card.
        let next=snapshot,detailRead;
        // Refresh in order after editing preferences. On the customer's birthday
        // the first authorized read can select the greeting for this year.
        if(!quiet&&!next&&screen==='card'&&account.connected&&byId(id)){
          const pair=Promise.all([api().then(normalize),api(cardPath(id))]);
          if(known&&tab==='history')opening=readActivity(id,'ALL');
          [next,detailRead]=await pair;
        }else if(!next)next=normalize(await api());
        if(!valid(seq))return;
        updateAccount(next);
        if(screen==='card'&&!byId(id)){
          await navigate('home',true);
          snack('Esta tarjeta no está en este dispositivo. Puedes vincularlo o recuperar la tarjeta en el negocio.');
          return;
        }
        if(screen==='card'){
          const card=detailRead?.snapshot&&detailRead.snapshot===byId(id).snapshot?detailRead:await api(cardPath(id));
          if(!valid(seq))return;
          if(card.id!==id)throw new Error('La tarjeta cambió. Actualiza tu Wallet.');
          // Re-read history if the account or card changed while opening.
          if(opening&&(known!==byId(id).snapshot||known!==detailRead?.snapshot||known!==card.snapshot)){
            opening.request.abort();
            opening=null;
          }
          current=card;
          account.cards=account.cards.map(c=>c.id===id?card:c);
        }
        if(screen==='settings'&&account.connected){
          const result=await api('/devices');
          if(!valid(seq))return;
          devices=result.devices;
        }
      }
      const pages={settings,benefits,home,install:installation,news,add,card:()=>detail(current,tab)};
      main.innerHTML=accessNotice()+pages[screen]();
      online();
      main.inert=false;
      navigation();theme();appearance();
      if($('#events')){
        if(movement){
          const button=[...main.querySelectorAll('[data-movimientos]')].find(el=>el.dataset.movimientos===movement);
          if(button)select(button,'data-movimientos');
        }
        loadActivity(undefined,opening);
      }
      if($('#notify-state'))notificationSettings();
      if(quiet){
        if(choicesOpen&&$('#notify'))$('#notify').open=true;
        if(openRules?.size)for(const rule of main.querySelectorAll('.rule'))rule.open=openRules.has(rule.dataset.program);
        if(list&&list.name===name)restoreList(list);
        window.scrollTo(0,y);
      }else if(returning&&byId(returning.id)){
        restoreList(returning);
        const links=[...main.querySelectorAll('[data-go="card/'+returning.id+'"]')];
        const link=(returning.entry&&links.find(el=>el.dataset.entry===returning.entry))||links[returning.index];
        const target=link&&!link.closest('[hidden]')?link:main;
        target.focus({preventScroll:true});
        window.scrollTo(0,returning.y);
        if(target===link&&Number.isFinite(returning.top)){
          // Off-screen cards may have a different final height after layout.
          // Align the actual link, including after rotate or a rank change.
          const top=Math.min(Math.max(returning.top,$('.top').getBoundingClientRect().bottom+8),
            (matchMedia('(max-width:900px)').matches?nav.getBoundingClientRect().top:innerHeight)-link.offsetHeight-8);
          const align=()=>window.scrollBy(0,link.getBoundingClientRect().top-top);
          align();
          const y=window.scrollY;
          requestAnimationFrame(()=>{
            if(valid(seq)&&document.activeElement===link&&window.scrollY===y)align();
          });
        }
      }else if(switchingTab&&matchMedia('(max-width:740px)').matches){
        const section=$('.sections');
        section.querySelector('[aria-current]').focus({preventScroll:true});section.scrollIntoView({block:'start'});
      }else focus();
    }catch(error){
      if(!valid(seq)||error.name==='AbortError')return;
      if(opening){opening.request.abort();if(activityRequest===opening.request)activityRequest=null;}
      if((error.status===401||error.status===404)&&screen==='card'){
        await navigate('home',true);snack(error.message);return;
      }
      returnView=null;account={connected:false,cards:[]};current=null;devices=[];
      main.innerHTML=`<section class="box empty" role="alert"><h1>No pudimos abrir tu Wallet</h1><p>${esc(error.message)}</p>${retry()}</section>`;
      if(error.transient)offline();
      main.inert=false;navigation();focus();
    }finally{
      clearTimeout(paintTimer);
      if(valid(seq)){$('#wallet-delay')?.remove();main.removeAttribute('aria-busy');loading=false;}
    }
  }
  let checking=false;
  async function refresh(foreground=false){
    if(loading||checking||document.hidden||mutation||screen==='install')return;
    if(!foreground&&(!account.connected||!navigator.onLine))return;
    const seq=iteration;
    checking=true;
    try{
      const next=normalize(await api());
      if(!valid(seq)||mutation)return;
      const removed=account.cards.some(c=>!index(next.cards).has(c.id));
      const changed=account.connected!==next.connected||next.cards.length!==account.cards.length||
        next.renewal?.other!==account.renewal?.other||next.renewal?.until!==account.renewal?.until||
        next.cards.some(c=>c.snapshot!==byId(c.id)?.snapshot);
      if(!$('.empty[role=alert]'))online();
      if(changed||foreground&&screen==='settings'||$('.empty[role=alert]')){
        if(!removed&&next.connected&&account.connected&&!pendingChange)announce(account,next);
        if(!removed&&account.connected===next.connected&&((sheet.open&&!sheet.classList.contains('comparison-sheet'))||$('#preferences')?.dataset.dirty||$('.browser-alerts[data-dirty],.browser-alerts[aria-busy=true]')||$('#business-link input')?.value||$('#search:focus'))){
          if(!pendingChange)snack('Hay novedades. Actualiza tus tarjetas al terminar.');
          pendingChange=true;return;
        }
        await render(next,true);
        if(removed)snack('El acceso a tus tarjetas cambió. Actualizamos la lista.');
      }
    }catch(error){
      if(!valid(seq))return;
      if(error.transient)offline();
      if(!foreground)return;
      if(account.connected&&document.documentElement.hasAttribute('data-concealed')){
        reset();returnView=null;account={connected:false,cards:[]};
        main.innerHTML=`<section class="box empty" role="alert"><h1>Comprueba tu conexión</h1>
          <p>Vuelve a conectarte para abrir tus tarjetas de forma segura.</p>${retry()}</section>`;
        if(network)network.hidden=true;
        if(error.transient)offline();
        navigation();focus();
      }else snack('Sin conexión. Vuelve a actualizar cuando tengas señal.');
    }finally{checking=false;}
  }

  document.addEventListener('click',event=>{
    const item=event.target.closest('button,a');
    if(!item||item.disabled||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const data=item.dataset;
    if(item.matches('.skip')){event.preventDefault();main.focus();return;}
    if(data.go||item.matches('.logo')){
      event.preventDefault();
      if(mutation)return;
      const next=data.go||'home';
      if($('#preferences[data-dirty]')){
        confirmation('Cambios sin guardar','Al salir se descartarán los cambios de esta tarjeta.','Salir sin guardar',async()=>{
          dismiss();await navigate(next);
        },true);
      }else navigate(next,false,item);
      return;
    }
    if(mutation)return;
    if(data.tryCard){compareRewards(data.tryCard,data.tryChoice);return;}
    if(data.qr){showQr(data.qr,data.qrChoice);return;}
    if(data.pass){pass(data.pass);return;}
    if(data.beneficios||data.tarjetas){select(item,data.tarjetas?'data-tarjetas':'data-beneficios');filter();return;}
    if(data.movimientos){select(item,'data-movimientos');loadActivity();return;}
    if(data.revoke){revoke(data.revoke);return;}
    switch(data.action){
      case 'close':dismiss();break;
      case 'code':codeDialog();break;
      case 'renew':codeDialog(true);break;
      case 'check':refresh(true);break;
      case 'help':help();break;
      case 'scan':scan();break;
      case 'image':dismiss();$('#photo')?.click();break;
      case 'clear-group':
      case 'clear-filters':
        restoreList({name:screen,query:data.action==='clear-group'?$('#search').value:'',group:'all'});
        $('#search')?.focus();break;
      case 'refresh':render(undefined,screen==='home'&&!$('.empty[role=alert]'));break;
      case 'reload-card':render(undefined,true);break;
      case 'pair':pair();break;
      case 'cancel-code':perform(sheet,async()=>{await api('/cancel-code',confirmed);dismiss();snack('Código anulado.');});break;
      case 'more':loadActivity(data.next);break;
      case 'favorite':favorite(item);break;
      case 'birthday':birthdayPicker(item.form);break;
      case 'undo-preferences':{
        const form=item.form;
        form.reset();preferenceChange(form);$('[type=submit]',form).focus();
        break;
      }
      case 'forget':forget();break;
      case 'notifications':toggleNotifications();break;
    }
  });
  document.addEventListener('input',event=>{
    if(event.target.id==='search')filter();
    const form=event.target.closest('#preferences');if(form)preferenceChange(form);
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='photo'){
      const file=event.target.files[0];event.target.value='';readPhoto(file);
    }else if(event.target.id==='palette'){
      palette=normalPalette(event.target.value);
      appearance();
      try{localStorage.setItem('lumina.appearance',palette);}catch{}
    }else if(event.target.matches('#finishes input:checked')&&!opaque.matches){
      finish=normalFinish(event.target.value);
      appearance();
      try{localStorage.setItem('lumina.finish',finish);}catch{}
    }
  });
  document.addEventListener('submit',event=>{
    if(event.defaultPrevented)return;
    const form=event.target;
    event.preventDefault();
    const data=new FormData(form);
    if(form.id==='business-link'){
      try{openRegistration(data.get('join'));}catch(error){message(error.message,form);}
    }else if(form.id==='connect'){
      const code=data.get('code').trim().replace(/[- ]/g,'').toUpperCase();
      if(!/^[2-9A-HJ-NP-Z]{12}$/.test(code)){message('Comprueba los 12 caracteres del código.',form);return;}
      perform(sheet,async()=>{
        const renew=form.dataset.renew==='true';
        const result=await api('/connect',renew?{code,renew:true}:{code});
        changed();
        const next=normalize(await api());
        if(!next.connected||renew&&(!result.renewed||next.renewal)||(result.card&&!next.cards.some(c=>c.id===result.card))){
          throw new Error('No pudimos comprobar el acceso. Permite las cookies de Lúmina Wallet y revisa tus tarjetas.');
        }
        dismiss();await navigate(renew?'settings':result.card?'card/'+result.card:'home');
        snack(renew?'Acceso renovado por 180 días.':result.card?'Tarjeta agregada.':'Dispositivo vinculado.');
      });
    }else if(form.id==='preferences'&&current){
      const day=data.get('day').trim(),month=data.get('month');
      if(!validBirthday(form))return;
      const body={birthday:day?month+'-'+day.padStart(2,'0'):null,marketingConsent:data.has('consent'),revision:current.revision};
      perform(form,async()=>{
        const id=current.id;
        await api(cardPath(id)+'/preferences',body);
        changed();
        if(current?.id!==id||!form.isConnected)return;
        await render(undefined,true);
        if(current?.id===id)snack('Preferencias guardadas.');
        else if(screen==='card'&&$('.empty[role=alert]'))snack('Preferencias guardadas. Vuelve a abrir la tarjeta para verlas.');
      });
    }
  });
  function historyNavigation(){if(routeKey!==location.pathname+location.hash)render();}
  addEventListener('popstate',historyNavigation);
  addEventListener('hashchange',historyNavigation);
  addEventListener('pagehide',()=>{
    reset();returnView=null;account={connected:false,cards:[]};main.replaceChildren();nav.replaceChildren();actions.replaceChildren();
    $('#toast').hidden=true;
  });
  addEventListener('pageshow',event=>{
    if(event.persisted){
      readDisplay();
      document.documentElement.toggleAttribute('data-concealed',document.hidden);
      render();
    }
  });
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden){
      document.documentElement.setAttribute('data-concealed','');
      if(!mutation&&sheet.matches('.camera-sheet,.qr-sheet'))dismiss();
    }else{
      if(!account.connected)document.documentElement.removeAttribute('data-concealed');
      try{await refresh(true);}
      finally{if(!document.hidden)document.documentElement.removeAttribute('data-concealed');}
    }
  });
  addEventListener('online',()=>{reconnectCount=0;refresh(true);});
  addEventListener('offline',()=>{offline();snack('Sin conexión. Los saldos se actualizarán cuando vuelva la señal.');});
  navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='open-news')navigate('news');});
  setInterval(()=>refresh(),60000);
  if(installer.installed()&&location.pathname==='/app/install')history.replaceState(null,'','/app');
  render();
})();

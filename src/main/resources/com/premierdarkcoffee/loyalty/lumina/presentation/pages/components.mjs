import { appearanceStart, appearanceLinks, appearanceControl, pickerAssets } from './appearance.mjs';
import { operationLabels, workHold } from '../../businesses/operation-state.mjs';
import { brandSocial } from './brand-social.mjs';
import { legalLinks } from './legal-links.mjs';
import { icon } from './icons.mjs';
import { can } from '../../access/accounts.mjs';
import { channels, areas, walletScopes, labels, services, socialChannels, zone, portalVersion } from '../../shared/domain.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g,ch => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
})[ch]);
export const label = value => labels[value] || channels[value] || walletScopes[value] || services[value] || value;
export const displayAmount = (minor,currency='USD') => minor == null ? 'A medida' :
  new Intl.NumberFormat('es-EC',{style:'currency',currency}).format(minor / 100);
export const number = value => new Intl.NumberFormat('es-EC').format(value);
const shortDate = new Intl.DateTimeFormat('es-EC',{timeZone:zone,dateStyle:'medium',timeStyle:'short'});
const localDateInput = new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const timestamp = value => value ? shortDate.format(new Date(value)) : '—';
export const localValue = value => value ? localDateInput.format(new Date(value)).replace(' ','T') : '';
export function conversationTime(seconds) {
  if(!seconds)return 'Sin actividad';
  const local=localValue(seconds*1000),day=local.slice(0,10),today=localValue(Date.now()).slice(0,10);
  const label=day===today?'Hoy\u00a0'+local.slice(11):day.split('-').reverse().join('/')+' '+local.slice(11);
  return '<time datetime="'+new Date(seconds*1000).toISOString()+'" title="'+esc(timestamp(seconds*1000))+'">'+esc(label)+'</time>';
}
export function conversationHead(title,status,back,current,web=false){
  return `<div class="conversation-head">
    <a class="${web?'web-back':'ia-up'}" href="${esc(back)}" aria-label="Volver a las conversaciones" title="Volver a las conversaciones">${icon('chevron')}</a>
    <div class="conversation-contact"><h2>${esc(title)}</h2>${status}</div>
    <a class="conversation-refresh" href="${esc(current)}" aria-label="Actualizar chat" title="Actualizar chat">${icon('refresh')}<span>Actualizar</span></a>
  </div>`;
}
export const badge = (value, variant = '') => `<span class="badge ${variant}">${esc(label(value))}</span>`;
export const message = (copy) => `<div class="empty">${esc(copy)}</div>`;
export const hidden = (name,value) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`;
function counter(extra,value){
  const max=/\bmaxlength="(\d+)"/.exec(extra)?.[1];
  if(!max||extra.includes('readonly'))return '';
  const size=String(value??'').replace(/\r\n?/g,'\n').length;
  return `<small class="field-counter" data-max="${max}"><span>${size}</span> / ${max}<span class="count-unit"> caracteres</span></small>`;
}
export const input = (name,caption,type='text',extra='',value='') => {
  const meter=['text','url'].includes(type)?counter(extra,value):'';
  const label=meter&&caption&&!/\baria-label(?:ledby)?=/.test(extra)?` aria-label="${esc(caption)}"`:'';
  return `<label${meter?' class="counted-field"':''}><span>${esc(caption)}</span><input type="${esc(type)}" name="${esc(name)}" ${extra}${label} value="${esc(value)}">${meter}</label>`;
};
export const textarea = (name,caption,extra='',value='') =>
  `<label><span>${esc(caption)}</span><textarea name="${esc(name)}" ${extra}>${esc(value)}</textarea>${counter(extra,value)}</label>`;
export const options = (values, selected) => values.map(([key,caption]) =>
  `<option value="${esc(key)}"${key === selected ? ' selected' : ''}>${esc(caption)}</option>`).join('');
export const select = (name,caption,values,selected,extra='') =>
  `<label><span>${esc(caption)}</span><select name="${esc(name)}" ${extra}>${options(values,selected)}</select></label>`;
const checkbox = (name,caption,checked,required,fresh) =>
  `<label class="check"><input type="checkbox" name="${esc(name)}" value="yes"${fresh?' autocomplete="off" data-fresh-consent':''} ${checked ? 'checked' : ''} ${required ? 'required' : ''}><span>${esc(caption)}</span></label>`;
export const check = (name,caption,checked=false,required=false)=>checkbox(name,caption,checked,required,false);
export const consentCheck = (name,caption)=>checkbox(name,caption,false,true,true);
export const form = (action,actor,body,css='',id='') =>
  `<form method="post" action="${esc(action)}" class="${css}"${id?' id="'+esc(id)+'"':''}>${actor ? hidden('_csrf',actor.csrf) : ''}${body}</form>`;
export const passwordField = (name,caption,extra='',id='password-'+name) => `<div class="password-field"><label for="${esc(id)}">${esc(caption)}</label><div class="password-control"><input id="${esc(id)}" name="${esc(name)}" type="password" ${extra || 'required minlength="12" maxlength="128" autocomplete="new-password"'}><button type="button" class="secondary" data-password-toggle aria-controls="${esc(id)}" aria-label="Mostrar ${esc(caption.toLowerCase().replace(/^crea (?:una |tu )/,''))}" aria-pressed="false" hidden>Mostrar</button></div></div>`;
export const button = (caption,css='') => `<button type="submit" class="${css}">${esc(caption)}</button>`;
export const localLink = (url,caption,css='') => `<a class="${css}" href="${esc(url)}">${esc(caption)}</a>`;
export const external = (url,caption) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(caption)} ↗</a>`;
export const card = (heading,body,description='') =>
  `<section class="card"><h2>${esc(heading)}</h2>${description ? `<p class="muted">${esc(description)}</p>` : ''}${body}</section>`;
export const disclosure = (heading,body) => `<details class="disclosure"><summary>${esc(heading)}</summary><div>${body}</div></details>`;
export const table = (headers,rows,empty='Todavía no hay registros.') => rows.length ?
  `<div class="table-wrap" tabindex="0" role="region" aria-label="${esc(headers.join(', '))}"><table><thead><tr>${headers.map(col=>`<th scope="col">${esc(col)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : message(empty);
export function pathFor(actor,company) {
  return (path, query = {}) => {
    const params = new URLSearchParams(query);
    if (actor?.kind === 'AGENCY' && company) params.set('company',company.id);
    const provider=actor?.kind==='AGENCY'&&actor.agencyWork&&/^\/(home|content|requests|calendar|plans|maps|businesses\/verify)(\/|$)/.test(path);
    return (provider?'/agency':'') + path + (params.size ? '?' + params : '');
  };
}
function navLinks(actor,company,url,cash) {
  const items=[];
  if(actor.businessBlocked&&actor.kind!=='AGENCY')return [
    ['/home','Mi negocio','home','Mi espacio'],['/services','Estado de mis servicios','grid'],
    ...(actor.kind==='OWNER'?[['/billing','Cargos y pagos','receipt','Gestión']]:[]),
    ['/help','Ayuda','help'],
  ];
  if(actor.kind==='AGENCY')items.push(['/dashboard','Vista general','home','Agencia'],['/businesses','Clientes','briefcase'],[company?'/admin/businesses/'+company.id+'/team':'/teams','Equipos y roles','clients'],['/production','Producción','studio'],['/requests','Solicitudes','inbox'],['/agency-calendar','Agenda','calendar'],['/finance','Finanzas','metrics']);
  if(actor.kind!=='AGENCY'||company){
    items.push([url('/home'),company&&actor.kind==='AGENCY'?'Resumen del negocio':'Mi negocio',company&&actor.kind==='AGENCY'?'shop':'home',company&&actor.kind==='AGENCY'?'Negocio seleccionado':'Mi espacio']);
    if(actor.kind==='OWNER')items.push(['/team','Equipos y roles','clients']);
    if(actor.kind==='AGENCY'&&company)items.push(['/admin/businesses/'+company.id,'Estado y pagos','receipt']);
    if(actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&Object.keys(channels).some(scope=>can(actor,scope)))items.push([url('/requests'),'Solicitudes','inbox']);
    if(actor.kind==='AGENCY'&&company)items.push([url('/requests'),'Solicitudes del negocio','content']);
    if(Object.keys(channels).some(scope=>can(actor,scope)))items.push([url('/calendar'),'Grabaciones','video']);
    if(actor.kind!=='AGENCY'&&(actor.kind==='OWNER'||Object.keys(areas).some(scope=>can(actor,scope,'APPROVE'))))items.push([url('/attention'),'Pendientes','check']);
  }
  if(actor.kind==='AGENCY')items.push(['/admin/assistant','Lúmina IA','chat','Servicios']);
  else items.push(['/services','Mis servicios','grid','Servicios']);
  if(can(actor,'WALLET')||cash)items.push([url('/wallet'),'Wallet','wallet']);
  if(actor.kind!=='AGENCY'&&can(actor,'AI'))items.push(['/assistant','Lúmina IA','chat']);
  for(const [scope,route,mark] of [['SOCIAL','/content','social'],['MAPS','/services/maps','maps'],['WEB','/services/web','web'],['BRAND','/services/brand','drawing']])if(can(actor,scope))items.push([url(route),areas[scope],mark]);
  if(actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&can(actor,'AI'))items.push(['/bookings','Agenda','calendar']);
  if(actor.kind==='AGENCY'&&!company)items.push(['/admin/agenda-google','Google Calendar','googleCalendar']);
  if(actor.kind!=='COLLABORATOR')items.push([url('/plans'),'Paquetes y servicios','plans','Gestión']);
  if((actor.kind!=='AGENCY'||company)&&socialChannels.some(scope=>can(actor,scope)))items.push([url('/reports'),'Estadísticas','chart']);
  if((actor.kind!=='AGENCY'||company)&&can(actor,'MAPS'))items.push([url('/maps'),'Reseñas y ubicaciones','reviews']);
  if(actor.kind==='OWNER')items.push(['/management','Administración','controls']);
  if(actor.kind==='OWNER'&&can(actor,'WALLET')||actor.kind==='COLLABORATOR'&&can(actor,'WALLET')&&can(actor,'WALLET_REPORTS'))items.push(['/management/reports','Informes de fidelización','award']);
  if(actor.kind==='OWNER')items.push(['/billing','Cargos y pagos','receipt']);
  items.push(['/help','Ayuda','help']);
  return items;
}
export function mobileShortcuts(items,current,parent=false) {
  if(!items.length)return '';
  return `<nav class="mobile-shortcuts" aria-label="Accesos rápidos" data-count="${items.length}">${items.map(([href,name,mark])=>
    `<a href="${esc(href)}"${href===current?(parent?' aria-current="location"':' aria-current="page"'):''}>${icon(mark)}<span>${esc(name)}</span></a>`).join('')}</nav>`;
}
export const taskAssets='<link rel="modulepreload" href="/assets/quick-tasks.mjs"><link rel="modulepreload" href="/assets/task-search.mjs"><script type="module" src="/assets/workspace-tasks.mjs"></script>';
export function taskEntry(actor) {
  const label=actor.kind==='AGENCY'?'Buscar tareas de la agencia':'Buscar tareas';
  const wallet=actor.kind==='OWNER'&&!actor.businessBlocked&&actor.services?.includes('WALLET');
  return `<a class="task-entry" href="/actions#task-query" data-task-entry${wallet?' data-check-wallet':''} aria-label="${label}" aria-keyshortcuts="Control+K Meta+K" title="${label}">${icon('search')}<span>Buscar tareas</span><kbd hidden></kbd></a>${actor.businessBlocked?'':`<a class="al-bell" href="/notifications" aria-label="Avisos" title="Centro de avisos" data-alert-bell>${icon('bell')}<b data-alert-count hidden></b></a>`}`;
}
export function navigationSearch(placeholder='Equipo, pagos…') {
  return `<div class="navigation-find" hidden><label>Filtrar este menú<input type="search" data-nav-search autocomplete="off" placeholder="${esc(placeholder)}"></label><button type="button" data-nav-clear hidden>Limpiar</button><p data-nav-result role="status" aria-live="polite"></p></div>`;
}
// Load an enhancement only when its matching controls are on the page.
const enhancements = [
  ['requests', /data-request-composer/],
  ['answer-tools', /class="(?:ia-answer|web-answer)"| data-activity="[^"]+"[\s\S]*?class="(?:ia-transcript|web-transcript)"/],
  ['inbox-list', /class="case-inbox" data-inbox-context=/],
  ['inbox-conversation', /class="inbox-composer"/],
  ['packages', /catalog-layout/],
  ['offers', /data-offer-editor/],
  ['management-frame', /data-management-frame/],
  ['deliveries', /data-(?:request-detail|file-upload|piece-preview|delivery-review)/],
  ['billing-workspace', /data-(?:print-receipt|ledger)|transfer-(?:form|review)/],
  ['team', /data-(?:team-editor|team-form|copy-activation)/],
  ['booking-openings', /data-booking-times|data-agenda-context/],
  ['booking-list', /data-agenda-context/],
  ['booking-find', /id="agenda-find"/],
  ['booking-settings', /id="booking-settings"/],
  ['assistant-return', /class="ai-return-settings"/],
  ['assistant-admin', /id="atencion-personal"[^>]*data-ia-now=.*data-ia-due=/s],
  ['assistant-preview', /id="assistant-preview"/],
];

// Match the server-rendered components, including mixed dashboards, never a URL
// from the request. Optional modules keep their order before the appearance layer.
const workspaceStyles = [
  ['offers', /(?:^| )offer-editor(?: |$)/],
  ['deliveries', /(?:^| )(?:request-detail|detail-|delivery-|video-(?:time-link|review-nav)|correction-timing)/],
  ['team', /(?:^| )(?:team-|(?:permissions|details|history)(?: |$))/],
  ['billing-workspace', /(?:^| )(?:directory-|business-(?:directory|monogram|control|state|contact|work)|billing-|account-(?:tabs|pagination)|control-(?:state|history|pending)|payment-receipt|receipt-|first-wallet-charge|contract-account|owner-(?:account|invoice|payments)|wallet-(?:cut|collection)|transfer-|notification-card|plan-(?:compare|rates)|cut-summary|follow-up-row|outlook-|collection-|closing-totals|mis-cargos)/],
  ['welcome', /(?:^| )(?:services-intro|activation-services|service-(?:choice|state|manage|center|group|roster|price-note|impact|sync)|welcome-|legacy-access|business-status-|assistant-notice)/],
  ['portal-workspace', null],
  ['inbox', /(?:^| )(?:inbox-|case-inbox|conversation(?: |$)|case-reply|reply-error)/]
];
function pageStyles(body) {
  const names=Array.from(body.matchAll(/\s(?:class|id)="([^"]+)"/g),m=>m[1]).join(' ').replace(/\s+/g,' ');
  return workspaceStyles.filter(([,uses])=>!uses || uses.test(names))
    .map(([name])=>'<link rel="stylesheet" href="/assets/'+name+'.css">').join('');
}
// Inert until a person points to a destination or focuses it via the keyboard.
// versionedPage pins only the public styles and scripts, just like in the head.
function navigationFiles(links,owner) {
  const items=[];
  function add(route,files) {
    if(links.some(([href])=>href===route)){
      for(const file of files)items.push('<link data-go="'+route+'" href="/assets/'+file+'">');
    }
  }
  add('/assistant',owner?['assistant.css','assistant-preview.js']:['assistant.css']);
  add('/bookings',['agenda.css','date-tools.css','date-tools.mjs',...(owner?['booking-settings.js']:[])]);
  return items.length?'<template id="workspace-files">'+items.join('')+'</template>':'';
}

function pageScripts(body) {
  const scripts=enhancements.filter(([,uses])=>uses.test(body))
    .map(([name])=>'<script defer src="/assets/'+name+'.js"></script>');
  if(body.includes(' data-activity="'))
    scripts.push('<link rel="stylesheet" href="/assets/conversation-activity.css"><script defer src="/assets/conversation-activity.js"></script>');
  if(/class="(?:inbox-messages|ia-transcript|web-transcript)"/.test(body))
    scripts.push('<link rel="stylesheet" href="/assets/message-search.css"><script defer src="/assets/message-search.js"></script>');
  if(body.includes('data-report-period')) scripts.push('<link rel="stylesheet" href="/assets/report-period.css"><script defer src="/assets/report-period.js"></script>');
  if(/data-identity|type="password"/.test(body))scripts.push('<link rel="modulepreload" href="/assets/identity-rules.mjs"><script type="module" src="/assets/identity.js"></script>');
  return scripts.join('');
}

export function page({actor,company,path='/',title,description='',body,cash=false,notice='',salutation='',section='',sectionAssets='',titleAction='',sectionNav=''}) {
  const wallet=section==='wallet'||section==='cashier';
  const social=section==='content';
  const sectionPath=wallet?'/wallet':social?'/content':null;
  const mainId=wallet?'wallet-workspace':'content';
  const url=pathFor(actor,company);
  const workspaceName=company?.name||actor?.company_name;
  const initial=(actor?.name||workspaceName||'Lúmina').trim().charAt(0).toUpperCase();
  const brandContext=workspaceName?`<small class="brand-context" title="${esc(workspaceName)}">${esc(workspaceName)}</small>`:'';
  const mark = `<img class="lumina-symbol" src="/assets/lumina-symbol.png" srcset="/assets/lumina-symbol-small.webp 1x" width="44" height="44" alt=""><span>Lúmina <strong>Digital</strong>${brandContext}</span>`;
  const links=actor?navLinks(actor,company,url,cash):[];
  const navBase=href=>href.split('?')[0].replace(/^\/agency(?=\/)/,'');
  const activePath=sectionPath||(actor?.kind==='AGENCY'&&company&&path==='/teams'?'/admin/businesses/'+company.id+'/team':path);
  const activeBase=links.map(([href])=>navBase(href)).filter(base=>activePath===base||activePath.startsWith(base+'/')).sort((a,b)=>b.length-a.length)[0];
  const sheetReview=actor?.kind==='AGENCY' && /^\/admin\/businesses\/[^/]+\/assistant$/.test(path);
  const isOverview = Boolean(actor && ['/home','/dashboard'].includes(path));
  let shortcuts='';
  const agency=actor?.kind==='AGENCY';
  // The global agency inbox is not a substitute for a company's scoped inbox.
  if(actor&&!(agency&&company&&activeBase==='/requests')){
    const routes=agency?['/dashboard','/businesses','/requests','/production','/agency-calendar']:['/home','/wallet','/requests','/content','/services'];
    const names={'/requests':'Bandeja','/dashboard':'Inicio','/home':'Inicio','/businesses':'Clientes','/production':'Producción','/agency-calendar':'Agenda','/wallet':'Wallet','/content':'Contenido','/services':'Servicios'};
    const items=routes.map(route=>links.find(([href])=>navBase(href)===route)).filter(Boolean);
    let current=activeBase;
    if(agency) {
      if(sheetReview)current='/requests';
      else if(company&&(path==='/home'||path.startsWith('/admin/businesses/')||path==='/teams'))current='/businesses';
    } else if(!actor.businessBlocked) {
      if(['/assistant','/bookings','/plans','/maps'].includes(activeBase)||activeBase?.startsWith('/services/'))current='/services';
      if(activeBase==='/management/reports')current='/wallet';
    }
    const selected=items.find(([href])=>navBase(href)===current);
    if(selected||sectionPath)shortcuts=mobileShortcuts(items.map(([href,,mark])=>[href,names[navBase(href)],mark]),selected?.[0],current!==path);
  }
  const menu=actor?links.map(([href,name,mark,group])=>{
    const active=sheetReview ? href==='/requests' : navBase(href)===activeBase;
    return `${group?`<p class="nav-label">${esc(group)}</p>`:''}<a href="${esc(href)}"${active?' aria-current="page"':''}>${icon(mark)}<span>${esc(name)}</span>${mark==='wallet'?'<span class="nav-dot" aria-hidden="true"></span>':''}</a>`;
  }).join(''):'';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="application-name" content="Lúmina ${portalVersion}">${actor?`<meta name="lumina-csrf" content="${esc(actor.csrf)}">`:""}
    <title>${esc(title)}${social?' · Contenido':''} · Lúmina Digital</title>${appearanceStart}${section==='wallet'?'<script defer src="/assets/loyalty-context.js" fetchpriority="high"></script>':''}${section?'<script defer src="/assets/service-tabs.js"></script>':''}${sectionAssets}${path==='/assistant'||path.startsWith('/assistant/')||path==='/admin/assistant'||/^\/admin\/businesses\/[^/]+\/assistant$/.test(path)?'<link rel="stylesheet" href="/assets/assistant.css">':''}
    <link rel="stylesheet" href="/assets/portal-base.css">
    <link rel="stylesheet" href="/assets/practical.css">
    ${pageStyles(body+' '+sectionNav+' '+titleAction)}
    <script defer src="/assets/lumina.js"></script>${pageScripts(body)}${pickerAssets(body,section==='wallet')}
    ${actor?taskAssets:''}<link rel="icon" href="/assets/lumina-symbol-small.webp">${appearanceLinks}${actor?'<link rel="stylesheet" href="/assets/liquid-workspace.css"><script defer src="/assets/liquid-workspace.js"></script>':''}${actor&&(social||path.startsWith('/requests/'))?'<link rel="stylesheet" href="/assets/studio.css">'+(path.startsWith('/requests/')?'<script defer src="/assets/studio.js"></script>':''):''}${salutation?'<link rel="stylesheet" href="/assets/business-home.css">':''}${path.startsWith('/account')||path.startsWith('/billing')?'<link rel="stylesheet" href="/assets/account-center.css"><link rel="stylesheet" href="/assets/payments.css">':body.includes('data-ledger')||body.includes('data-payment-proof')?'<link rel="stylesheet" href="/assets/payments.css">':''}${(path==='/services'||path.startsWith('/services/manage/'))?'<link rel="stylesheet" href="/assets/service-center.css">':''}${path==='/plans'||path==='/plans/combine'||path.startsWith('/plans/service')||path==='/plans/assistant'||path==='/billing'?'<link rel="stylesheet" href="/assets/service-rates.css"><script defer src="/assets/service-rates.js"></script>':''}${path==='/finance'?'<link rel="stylesheet" href="/assets/finance.css"><script defer src="/assets/finance.js"></script>':''}${section?'<link rel="stylesheet" href="/assets/service-tabs.css">':''}${path.startsWith('/bookings')||path==='/admin/agenda-google'?'<link rel="stylesheet" href="/assets/agenda.css">':''}</head>
    <body class="${actor?'signed-in':'signed-out'}${wallet?' lumina-loyalty'+(section==='cashier'?' lumina-cashier':''):social?' module-content':''}"><a class="skip" href="#${mainId}">Saltar al contenido</a>
    ${actor?'<div class="workspace-chrome">':''}<header class="site-header"><div class="top"><a class="brand"${wallet?' id="exit" data-lumina-back':''} href="${actor?esc(actor.kind==='AGENCY'?'/dashboard':'/home'):'/'}" aria-label="Lúmina Digital · Inicio">${mark}</a>${appearanceControl}
    ${actor?'':`<div class="top-links">${localLink('/login','Ingresar')}${localLink('/register','Registrar negocio cliente')}</div>`}</div>
    ${actor?`<nav class="lumina-sidebar-nav" id="workspace-nav" aria-label="Área de trabajo"><button class="navigation-close" type="button" aria-label="Cerrar navegación">Cerrar menú ×</button><div class="workspace-context"><small>ESPACIO DE TRABAJO</small><strong>${esc(company?.name||actor.company_name||(actor.kind==='AGENCY'?'Lúmina Digital':'Mi negocio'))}</strong><span>${esc(label(actor.kind))}</span></div>${navigationSearch()}${menu}${navigationFiles(links,actor.kind==='OWNER')}<div class="nav-foot"><p><a class="release-link" href="/help#updates"><small>Versión ${portalVersion}</small>Ver novedades</a></p></div></nav>`:''}</header>
    ${actor?`<div class="workspace-topbar" role="region" aria-label="Herramientas de mi cuenta"><button type="button" class="lw-rail" hidden aria-controls="workspace-nav" aria-pressed="false" aria-label="Barra lateral compacta"><svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="4"/><path d="M9 4v16M5 8h1.5M5 11h1.5M5 14h1.5"/></svg></button><span>${esc(company?.name||actor.company_name||'Lúmina Digital')}<small>${actor.kind==='AGENCY'&&company?(path.startsWith('/admin/businesses/')?'Administración del negocio':'Consulta de cliente'):'Tu centro de trabajo'}</small></span>${taskEntry(actor)}<div class="identity"><span class="avatar" aria-hidden="true">${esc(initial)}</span><span>${esc(actor.name)}<small>${esc(label(actor.kind))}</small></span><a class="account-link"${wallet?' data-lumina-account':''} href="/account" aria-label="Mi cuenta"${path==='/account'?' aria-current="page"':''}><span class="account-initial" aria-hidden="true">${esc(initial)}</span><span class="account-label">Mi cuenta</span></a></div></div><button class="menu-toggle quiet" type="button" aria-label="Abrir navegación" aria-controls="workspace-nav" aria-expanded="false">${icon('menu')}</button></div>`:''}
    <button class="navigation-backdrop" type="button" aria-label="Cerrar navegación" hidden></button><main id="${mainId}">${sectionNav}${wallet?'':`<header class="page-title"${salutation?' data-greeting':isOverview?' data-glass-cover':''}><p class="eyebrow">${social?'Contenido · ':''}${salutation?esc(title)+' · ':''}${isOverview?esc(new Intl.DateTimeFormat('es-EC',{weekday:'long',day:'numeric',month:'long',timeZone:zone}).format(new Date())):esc(company?.name||actor?.company_name||(actor?'LÚMINA / ESPACIO PRIVADO':'LÚMINA DIGITAL'))}</p><h1>${esc(salutation||title)}</h1>${description?`<p>${esc(description)}</p>`:''}${titleAction}</header>`}
    ${social?'':actor?.kind==='AGENCY'&&company&&actor.businessBlocked&&!path.startsWith('/admin/businesses/')?businessNotice(actor,company):actor?.kind==='AGENCY'&&company&&!path.startsWith('/admin/businesses/')?`<aside class="consultation-notice" role="note"><strong>${actor.agencyWork?'Trabajo de Lúmina':'Consulta del negocio · Solo lectura'}</strong><p>${actor.agencyWork?'Las acciones se registran a nombre de la agencia. Las solicitudes y aprobaciones corresponden al negocio.':'Estás consultando '+esc(company.name)+' como administrador de Lúmina. Conservas tu identidad de agencia.'}</p></aside>`:''}
    ${notice?`<p class="notice" role="status">${esc(notice)}</p>`:''}${body}${shortcuts}</main><footer><div><span>Lúmina Digital <span class="footer-dot">·</span> Marketing y fidelización</span>${brandSocial(true)}<span>Ecuador continental · UTC−5</span>${legalLinks()}</div></footer></body></html>`;
}

export function businessNotice(actor,company) {
  return `<aside class="business-operation-notice" data-business-state="${esc(actor.businessState)}" role="note"><div><span class="eyebrow">HISTORIAL · SOLO LECTURA</span><h2>Negocio ${esc((operationLabels[actor.businessState]||'no disponible').toLowerCase())}</h2><p>Sus servicios y trabajos están detenidos. Las solicitudes, entregas y registros se conservan para consulta.</p></div>${localLink('/admin/businesses/'+company.id,'Administrar estado','btn secondary')}</aside>`;
}
export function workBadge(row) {
  const hold=workHold(row);
  return hold?`<span class="badge warning" data-work-state="${esc(hold.state)}">${esc(hold.title)}</span><small class="work-last-state">Última etapa: ${esc(label(row.status))}</small>`:badge(row.status,row.status==='DELIVERED'?'success':'');
}

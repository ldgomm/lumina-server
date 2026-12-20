import { appearanceStart, appearanceLinks, pickerAssets } from './appearance.mjs';
import { walletStatusPanel, walletStatusView } from './subscription-status.mjs';
import { portalVersion } from '../../shared/domain.mjs';
import { can } from '../../access/accounts.mjs';
import { walletSections } from '../../wallet/access-policy.mjs';
import { page, badge, button, card, check, displayAmount, esc, form, hidden, input, localLink, number, select, table } from './components.mjs';
import { icon } from './icons.mjs';
import { cashierAssets } from '../../wallet/bridge.mjs';
export function walletPage({actor,company,contact,companies=[],data,error,blocked=[]}) {
  const admin=actor.kind==='AGENCY';
  if(admin) return card(company?'Wallet de '+company.name:'Wallet de los negocios',
    company?`<p>${company.loyalty_tenant?badge('Wallet activa','success'):badge('Preparación pendiente')}</p>
      <p>Consulta de fidelización. El dueño y su equipo administran tarjetas, promociones y Caja desde sus propias cuentas.</p>
      ${contact?`<p>${esc(contact.name)} · ${esc(contact.phone)}</p>`:''}
      ${error?`<p class="notice" role="status">${esc(error)}</p>`:''}
      ${data?.health?.summary?table(['Seguimiento','Registros'],[['Registros por proveedor',number(data.health.summary.total??0)],['Actualizaciones pendientes',number(data.health.summary.pending??0)],['Requieren atención',number(data.health.summary.attention??0)]]):''}`:
      table(['Negocio','Consulta'],companies.map(item=>[esc(item.name),localLink('/wallet?company='+item.id,'Consultar Wallet','btn secondary')]),'Los negocios aparecerán aquí al crear su cuenta.'),
    'Acceso de agencia · Solo lectura');
  return `${error?card('No pudimos abrir Wallet',`<p role="alert">${esc(error)}</p><div class="actions">${localLink('/wallet','Volver a intentar','btn')}</div>`):''}
    ${actor.kind==='OWNER'?card('Accesos del equipo',blocked.length?blocked.map(row=>form('/wallet/repair',actor,`<h3>${esc(row.name)}</h3>${hidden('account',row.account_id)}${hidden('account_revision',row.revision)}${input('reason','Motivo de la reparación','text','required minlength="5" maxlength="500"')}${check('confirm','Confirmo que esta persona debe recuperar su acceso a Wallet.',false,true)}${button('Reparar acceso interno','secondary')}`)).join(''):`<p>No hay accesos bloqueados.</p>${localLink('/wallet','Abrir Wallet','btn')}`):''}
    ${actor.kind==='COLLABORATOR'&&!walletSections(actor).length?card('Falta asignarte compras o canjes',`<p>Tu cuenta puede consultar solicitudes de fidelización, pero aún no tiene acceso a Caja.</p><p>El dueño puede habilitarlo en <strong>Equipos y roles → tu nombre → Wallet → Atención en Caja</strong>, eligiendo tu sucursal y guardando las operaciones que podrás realizar.</p>${localLink('/requests?channel=WALLET','Ver solicitudes','btn secondary')}`):''}`;
}
// Scripts that implement another tab are needed only when that tab can
// open inside the same document. A cashier's extra areas use a new URL.
function walletAssets(surface,sections){
  const cashier=surface==='cashier',management=surface==='management';
  const root=cashier?'/cashier-assets/':'/loyalty-assets/';
  const allows=(...tabs)=>!cashier&&!management&&(!sections||tabs.some(tab=>sections.includes(tab)));
  const scriptsNeeded=new Set(['app.js','experience.js']);
  if(management)scriptsNeeded.add('commercial.js');
  if(cashier||allows('sales'))scriptsNeeded.add('scanner.js');
  // The authenticated scanner loads its decoder on the first camera
  // request, including a direct link to sales. Manual lookup needs neither.
  if(allows('overview','programs','rewards'))scriptsNeeded.add('promotion-editor.js');
  if(allows('overview','programs','design','customers','radar','walletHealth','events'))scriptsNeeded.add('engagement.js');
  const names=Object.keys(cashierAssets).filter(name=>name.endsWith('.css')||scriptsNeeded.has(name));
  const css=names.filter(n=>n.endsWith('.css')).map(n=>`<link rel="stylesheet" href="${root+n}">`).join('');
  const scripts=names.filter(n=>n.endsWith('.js')).map(n=>`<script defer src="${root+n}"></script>`).join('');
  return css+'<link rel="stylesheet" href="/assets/loyalty-workspace.css">'+
    (management?'<script defer src="/assets/loyalty-context.js" fetchpriority="high"></script>':'')+scripts;
}
function walletSurface(actor,company,section,sectionAssets,loading,status,cash,extra=''){
  const cashier=section==='cashier';
  const info=actor.kind==='OWNER'&&status?walletStatusView(status):null;
  let plan=info?walletStatusPanel(status,{workspace:true}):'';
  if(info&&!info.attention&&['TRIAL_ACTIVE','ACTIVE'].includes(info.key)){
    const last=info.key==='TRIAL_ACTIVE'&&info.facts.find(f=>f.day===status.lastDay);
    const summary=info.title;
    plan='<details class="journey-info wallet-brief"><summary><span>'+icon('wallet')+
      '<span data-plan-summary>'+esc(summary)+'</span></span><small data-plan-date'+(last?'':' hidden')+'>'+
      (last?esc(last.label+' · '+last.value):'')+'</small></summary><div>'+plan+'</div></details>';
  }
  return page({actor,company,section,sectionAssets,cash,path:cashier?'/cashier':'/wallet',
    title:cashier?'Caja · Wallet':'Wallet',
    body:`${plan||extra?`<div data-wallet-context>${plan}${extra}</div>`:''}<div id="app"><div class="wallet-loading" role="status"><span aria-hidden="true">${icon(cashier?'qr':'wallet')}</span><strong>${loading}</strong></div>
      <div class="wallet-wait" data-wallet-wait hidden><p role="status"></p><a class="btn" data-wallet-reload href="${cashier?'/cashier':'/wallet'}">Volver a intentar</a><a href="/home">Volver a Mi negocio</a></div>
      <noscript>Activa JavaScript en tu navegador para abrir las herramientas de Wallet.</noscript></div>
      <p id="notice" role="status" aria-live="polite"></p>`});
}
export function cashierHtml(actor,company,grant,status=null) {
  const assets=`<meta name="lumina-wallet-sections" content="${esc(JSON.stringify(walletSections(actor)))}">
    ${walletAssets('cashier')}<script defer src="/assets/cashier.js"></script>`;
  return walletSurface(actor,company,'cashier',assets,'Abriendo Caja…',status,true,
    `<p class="wallet-branch">Caja · ${esc(grant.branch_name)}</p>`);
}
export function loyaltyWorkspaceHtml(actor,section='design',sections=null,company=null,cash=null,status=null,embedded=false) {
  if(actor.kind==='AGENCY')throw new Error('Agency cannot render an owner workspace.');
  const owner=actor.kind==='OWNER';
  const editable=owner?sections:Object.entries({design:'WALLET_DESIGN',programs:'WALLET_PROGRAMS',rewards:'WALLET_PROGRAMS',customers:'WALLET_CUSTOMERS'})
    .filter(([,scope])=>can(actor,scope,'EDIT')).map(([section])=>section);
  const metadata=`<meta name="lumina-wallet-owner" content="${owner?'yes':'no'}"><meta name="lumina-wallet-agency" content="no"><meta name="lumina-wallet-team" content="${owner?'/team':'/home'}"><meta name="lumina-wallet-company" content="${esc(company?.id||actor.company_id||'')}"><meta name="lumina-wallet-back" content="${embedded?'/management':'/home'}"><meta name="lumina-wallet-mode" content="owner"><meta name="lumina-wallet-section" content="${esc(section)}">
    <meta name="lumina-wallet-cash" content="${cash?'yes':'no'}"><meta name="lumina-wallet-editable" content="${esc(JSON.stringify(editable))}"><meta name="lumina-wallet-sections" content="${esc(JSON.stringify(sections))}">`;
  const colors=editable?.includes('design')?'<link rel="stylesheet" href="/assets/color-tools.css"><script type="module" src="/assets/color-tools.mjs"></script>':'';
  if(embedded)return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="application-name" content="Lúmina ${portalVersion}"><meta name="lumina-csrf" content="${esc(actor.csrf)}"><meta name="lumina-management" content="yes">${metadata}
    <title>Administración · Lúmina Digital</title>${appearanceStart}${walletAssets('management',sections)}<link rel="stylesheet" href="/assets/central.css"><link rel="stylesheet" href="/assets/practical.css"><link rel="stylesheet" href="/assets/lumina-2.css">
    <script defer src="/assets/management-launch.js"></script>${pickerAssets()}${colors}${appearanceLinks}</head>
    <body class="lumina-loyalty lumina-embedded"><button type="button" id="exit" hidden>Administración</button><main id="app"></main><p id="notice" role="status"></p></body></html>`;
  const opening=owner?'<script async src="/assets/wallet-opening.js" fetchpriority="high" data-wallet-opening></script>':'';
  const insights='<meta name="lumina-wallet-insights" content="deferred">'+
    (['radar','walletHealth'].includes(section)&&sections?.includes(section)?'<link rel="preload" as="script" href="/loyalty-assets/commercial.js">':'');
  const assets=metadata+opening+insights+walletAssets('wallet',sections)+colors+(owner&&!status?'<script defer src="/assets/wallet-subscription.js"></script>':'')+
    '<script defer src="/assets/loyalty-launch.js"></script>';
  const subscription=owner&&!status?`<a class="wallet-plan-link" href="/plans/wallet">Mi suscripción</a><aside class="wallet-subscription-note" data-wallet-reminder="overview" role="status" aria-label="Aviso de Wallet" hidden></aside>`:'';
  return walletSurface(actor,company,'wallet',assets,'Abriendo tu espacio de Wallet…',status,Boolean(cash),subscription);
}

export function walletReportPage(data) {
 const items=[['Clientes registrados',data.totalClients],['Nuevos en el período',data.newClients],['Clientes con compras',data.activeClients],['Clientes con dos o más compras',data.repeatClients],['Compras',data.purchases],['Premios canjeados',data.redemptions]];
 return `<form class="filter" method="get" action="/management/reports">${hidden('section','reports')}${select('days','Período',[7,30,90,365].map(n=>[String(n),n+' días']),String(data.days))}${button('Consultar','secondary')}</form>
  <p class="muted">${esc(data.fromDate)} → ${esc(data.throughDate)} · Compras y canjes registrados en Loyalty.</p>
  <section class="metric-grid">${items.map(([title,value])=>`<article class="metric-card"><span>${title}</span><strong>${number(value??0)}</strong></article>`).join('')}<article class="metric-card"><span>Total pagado</span><strong>${esc(displayAmount(data.salesMinor))}</strong></article></section>
  ${card('Resultados por sucursal',table(['Sucursal','Compras','Total pagado','Clientes','Canjes'],(data.branches||[]).map(b=>[esc(b.name),number(b.purchases),esc(displayAmount(b.salesMinor)),number(b.clients),number(b.redemptions)])), 'Los clientes pueden comprar en varias sucursales. No sumes estas columnas para obtener personas únicas.')}
  ${card('Actividad diaria',table(['Día','Compras','Clientes','Total pagado'],(data.daily||[]).map(d=>[esc(d.day),number(d.purchases),number(d.clients),esc(displayAmount(d.salesMinor))])))}
  ${card('Premios canjeados',table(['Premio','Canjes'],(data.topRewards||[]).map(r=>[esc(r.name),number(r.claims)])))}`;
}

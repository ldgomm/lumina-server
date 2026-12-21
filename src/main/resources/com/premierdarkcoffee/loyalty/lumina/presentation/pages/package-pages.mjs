import { assistantRecord } from './assistant-plan.mjs';
import { priceDeck, servicePanel } from './rate-pages.mjs';
import { fixedPackagePrice } from '../../campaigns/december-video.mjs';
import { offerAvailable } from '../../memberships/offers.mjs';
import { contactField, contactLine } from './contact.mjs';
import { describeOffer, serviceName } from '../../memberships/catalog.mjs';
import { contentOptions } from '../../content/service-options.mjs';
import { icon } from './icons.mjs';
import { areas, formats, localDay, services, uuid } from '../../shared/domain.mjs';
import { inclusiveEnd, scheduledOrderState } from '../../memberships/orders.mjs';
import { inTrial, standardFor, standardIds, trialDate, trialOffer, visibleContracts } from '../../memberships/trial.mjs';
import { firstStatement, walletLine } from '../../memberships/calendar.mjs';
import { walletReviewPage } from './wallet-checkout-pages.mjs';
import { includesWallet } from '../../memberships/wallet-checkout.mjs';
import { badge, button, card, consentCheck, disclosure, displayAmount, esc, form, hidden, input, label, localLink, message, select, table, textarea, timestamp } from './components.mjs';

const termName=plan=>plan.months===12?'Anual':plan.term==='MONTHLY'?'Mensual':'Trabajo puntual';
const stateName=state=>({REQUESTED:'Selección recibida',QUOTED:'Propuesta lista',ACCEPTED:'Aceptada · por activar',ACTIVE:'Activada',CANCELLED:'Cancelada'}[state]||state);
const walletNote=wallet=>wallet==='NONE'?'':`<p class="commercial-wallet">${wallet==='GIFT'?'Servicio de Wallet de cortesía, sin recargo en este paquete.':'Incluye servicio de Wallet dentro del precio del paquete.'}</p>`;
const itemsList=(items,units=1)=>`<ul class="package-items">${items.map(i=>`<li><strong>${i.quantity*units}</strong> ${esc(i.service==='WALLET'?'servicio de fidelización':serviceName(i.service))}</li>`).join('')}</ul>`;
export function packageNav(url,active='catalog',agency=false) {
  return `<nav class="module-tabs" aria-label="Paquetes y servicios">${[['catalog',agency?'Catálogo':'Contratar'],['agreements',agency?'Acuerdos':'Mis servicios'],['orders',agency?'Propuestas':'Solicitudes']].map(([key,title])=>
    `<a href="${esc(url('/plans',{view:key}))}"${active===key?' aria-current="page"':''}>${title}</a>`).join('')}</nav>`;
}
export function totalsPanel(totals,lines=null) {
  return `<div class="commercial-totals">${[['MONTHLY','Por mes'],['ANNUAL','Por año'],['ONE_OFF','Una sola vez']].filter(([term])=>!lines?Boolean(totals[term]):lines.some(line=>(line.months===12?'ANNUAL':line.term)===term)).map(([term,name])=>{
    const value=totals[term];
    return `<div><span>${name}</span><strong>${value.pending?'Por cotizar':esc(displayAmount(value.amount))}</strong><small>${value.pending?`${value.pending} oferta(s) por cotizar; aún no hay total definitivo. Subtotal con precio: ${esc(displayAmount(value.amount))}.`:'Importe total de esta modalidad.'}</small></div>`;
  }).join('')}</div>`;
}
function trialOfferNote(plan){
  if(plan.reserved)return 'Ya programaste '+plan.reserved.name+' para el '+trialDate(plan.reserved.starts_on)+'.';
  if(plan.pending)return 'Tu selección de '+plan.pending.name+' está pendiente.';
  if(plan.term!=='MONTHLY')return 'Puedes usar Wallet durante tu prueba.';
  const end=trialDate(inclusiveEnd(plan.deferredStart)),start=trialDate(plan.deferredStart);
  if(plan.trialPreview==='available')return 'Si confirmas hoy, Wallet es gratis hasta el '+end+'. El plan se activa automáticamente el '+start+'.';
  const state=plan.trialPreview==='paused'?'Tu prueba está en pausa. ':'';
  return state+'Tu último día gratis es el '+end+'. Si confirmas el plan, se activa automáticamente el '+start+'.';
}

const pauseLink=plan=>esc(plan.blockedNow)+' '+localLink('/services/manage/'+plan.pauseArea.toLowerCase(),'Revisar servicio');
function deferredOfferAction(actor,company,url,plan,forms){
  if(plan.pauseArea)return plan.trialPreview?pauseLink(plan):'';
  if(plan.reserved)return localLink(url('/plans/wallet')+'#after-trial','Ver mi plan programado');
  if(plan.pending){
    const same=plan.pending.source_plan_id===plan.id;
    return localLink(url('/plans/orders/'+plan.pending.id),same?'Continuar mi selección de '+plan.name:'Revisar mi selección pendiente de '+plan.pending.name,'btn secondary');
  }
  if(plan.term!=='MONTHLY')return localLink(url('/plans/wallet'),'Ver mi prueba de Wallet');
  if(plan.deferredBlock)return '<span>'+esc(plan.deferredBlock)+'</span>';
  if(!company.phone || standardFor(plan) && company.loyalty_tenant && !plan.registeredBranches){
    return localLink(url('/plans/wallet')+'#oferta-'+plan.id,'Consultar '+plan.name+' en Mi suscripción','btn secondary');
  }
  const id='after-trial-'+plan.id;
  forms.push(form(url('/plans/request'),actor,hidden('source','wallet')+hidden('start_when','AFTER_TRIAL')+
    hidden('qty_'+plan.id,'1')+hidden('key',uuid()),'',id));
  const title=plan.trialBundle?'Revisar paquete completo':(plan.price_minor===null?'Solicitar precio de ':'Revisar ')+plan.name;
  return '<button type="submit" form="'+esc(id)+'">'+esc(title)+'</button>';
}

export function catalog(actor,company,url,plans,values={},free=false) {
  const selectable=actor.kind==='OWNER'&&Boolean(company),active=plans.filter(offerAvailable);
  const canSelect=selectable&&active.some(p=>!p.trialPreview&&!(p.blockedNow&&p.blockedNext));
  const deferredForms=[];
  const cards=active.map(plan=>{
    const info=describeOffer(plan),perBranch=Boolean(standardFor(plan));
    const trialLink=selectable&&(plan.trialPreview||plan.trialBundle&&plan.term==='MONTHLY')?deferredOfferAction(actor,company,url,plan,deferredForms):'';
    const count=perBranch&&selectable?(plan.registeredBranches??(company.loyalty_tenant?null:1)):1;
    const regular=plan.price_minor==null||count===null?null:plan.price_minor*count;
    const fixed=fixedPackagePrice(plan);
    const price=fixed??regular;
    const nextPrice=price;
    const branchNote=perBranch?(selectable&&count!==null?count+' '+(count===1?'sucursal':'sucursales')+' × '+displayAmount(plan.price_minor)+' por sucursal.':'Tarifa por sucursal · '+displayAmount(plan.price_minor)+'.'):'';
    const mixed=plan.trialBundle&&plan.term==='MONTHLY';
    const areasShown=mixed?[...new Set([...info.areas,'WALLET'])]:info.areas;
    return `<article class="package-card price-card" id="offer-${esc(plan.id)}" data-package data-kind="${mixed?'package':info.kind}" data-areas="${areasShown.join(' ')}" data-name="${esc(plan.name)}" data-term="${plan.months===12?'ANNUAL':plan.term}" data-price="${price??''}"${fixed!==null?' data-price-next="'+(nextPrice??'')+'"':''}>
      <div class="offer-labels">${badge(!mixed&&info.kind==='individual'?'Individual':'Paquete')}${badge(termName(plan))}</div>
      <h3>${esc(plan.name)}</h3><p class="package-price"><span data-offer-amount>${count===null?'Total por confirmar':price===null?'Por cotizar':esc(displayAmount(price))}</span><small>${plan.months===12?'por año':plan.term==='MONTHLY'?'por mes':'pago único'}</small></p>
      ${actor.kind==='AGENCY'&&walletLine(plan)?'<p>Tarifa de catálogo para después de la prueba. El primer mes de Wallet cuesta $0 por negocio.</p>':''}${branchNote?'<p>'+esc(branchNote)+'</p>':''}${plan.trialBundle?'<p class="commercial-wallet">'+(plan.fullWallet==='GIFT'?'Este precio cubre los otros servicios. Tu paquete incluye Wallet de cortesía, sin recargo.':'Este precio cubre los otros servicios. Puedes activar Wallet gratis durante la prueba.')+'</p>'+(mixed?'<div class="wallet-trial-offer"><p><strong>Paquete completo después de la prueba</strong><br>'+esc(plan.fullPrice==null?'Precio por cotizar':displayAmount(plan.fullPrice)+(plan.months===12?' por año':' por mes'))+' con Wallet incluido. '+(plan.deferredStart?'El plan completo puede empezar el '+esc(trialDate(plan.deferredStart))+'.':'')+'</p>'+trialLink+'</div>':''):''}${fixed===null&&info.unitMinor!==null?`<p class="unit-price">≈ ${esc(displayAmount(info.unitMinor))} por unidad · referencia dentro de este paquete</p>`:''}
      <p class="prewrap">${esc(plan.description)}</p><h4>Incluye${mixed?' durante la prueba':plan.months===12?' cada año':plan.term==='MONTHLY'?' cada mes':''}</h4>${itemsList(plan.items)}${plan.trialPreview?'':walletNote(plan.wallet)}
      ${plan.trialPreview?`<div class="wallet-trial-offer"><p><strong>Primer mes gratis.</strong> ${esc(trialOfferNote(plan))}</p>${trialLink}</div>`:selectable&&plan.blockedNow&&plan.blockedNext?`<p class="member-selected">${plan.pauseArea?pauseLink(plan):esc(plan.blockedNow)}</p>`:selectable?`<div class="offer-selection" data-now="${esc(plan.blockedNow||'')}" data-next="${esc(plan.blockedNext||'')}">${plan.blockedNow||plan.blockedNext?`<p data-period-note>${esc(plan.blockedNow||plan.blockedNext)} ${plan.blockedNow?'Elige el próximo período para revisar un cambio.':''}</p>`:''}<span>${info.kind==='individual'?'Cantidad':'Número de paquetes'}</span><div class="quantity-control"><button type="button" data-quantity-change="-1" aria-label="Quitar una unidad de ${esc(plan.name)}" hidden>−</button><label><span class="sr-only">Cantidad de ${esc(plan.name)}</span><input type="number" name="qty_${plan.id}" min="0" max="${plan.wallet!=='NONE'?1:10}" step="1" inputmode="numeric" value="${esc(values['qty_'+plan.id]??'0')}" data-package-quantity></label><button type="button" data-quantity-change="1" aria-label="Añadir una unidad de ${esc(plan.name)}" hidden>+</button></div></div>`:''}</article>`;
  }).join('');
  const selection=`<div class="catalog-offers"><details class="catalog-filter-options" data-catalog-filters hidden><summary>Filtrar ofertas <span data-active-filters></span></summary><div class="catalog-filters"><label class="catalog-search">Buscar ofertas<input type="search" autocomplete="off" maxlength="100" placeholder="Nombre o servicio" data-catalog-search></label>${select('catalog_kind','Tipo de oferta',[['','Todas'],['individual','Servicios individuales'],['package','Paquetes']])}${select('catalog_area','Servicio',[['','Todos los servicios'],...Object.entries(areas)])}${select('catalog_term','Modalidad',[['','Todas'],['MONTHLY','Mensual'],['ANNUAL','Anual'],['ONE_OFF','Pago único']])}<button type="button" class="secondary" data-clear-filters>Ver todas</button></div></details><p class="muted" data-catalog-count aria-live="polite"></p><div class="package-grid">${cards||message('Todavía no hay ofertas publicadas en este catálogo.')}</div><div data-catalog-empty hidden><p>No hay ofertas con estos filtros. Prueba otra modalidad o servicio.</p><button class="secondary" type="button">Quitar filtros</button></div>${actor.kind==='OWNER'?localLink(url('/requests/new'),'¿Necesitas algo distinto? Pide una cotización →'):''}</div>`;
  const summary=canSelect?`<aside class="selection-summary" id="your-selection" tabindex="-1"><h3>Tu selección</h3><p>Combina servicios sueltos y paquetes como necesites.</p><div data-package-lines><p>Elige un servicio para ver el total.</p></div><div data-package-totals aria-live="polite"><p>Revisaremos los importes antes de confirmar.</p></div>
    ${select('start_when','¿Cuándo quieres empezar?',[['TODAY','Ahora'],['NEXT_MONTH','El próximo mes']],values.start_when||'TODAY')}${contactField(values.phone??company.phone)}${disclosure('Añadir una indicación (opcional)',textarea('notes','Detalles para tu propuesta','maxlength="2000" rows="3" placeholder="Puedes pedir ajustes o combinar servicios."',values.notes||''))}<p class="purchase-note">Revisa el total y las condiciones antes de contratar. ${free?'La prueba de Wallet se activa por separado.':'Wallet se activa al confirmar una oferta con precio publicado.'}</p>${hidden('key',values.key||uuid())}${button('Revisar selección')}</aside>`:'';
  const layout=canSelect?form(url('/plans/request'),actor,selection+summary+'<a class="selection-jump" href="#your-selection" data-selection-jump hidden><span data-selection-count></span><strong>Revisar selección →</strong></a>','package-selection catalog-layout'):`<div class="catalog-layout catalog-readonly">${selection}</div>`;
  // Keep deferred plans independent from the cart, including without JavaScript.
  return layout+(deferredForms.length?'<div hidden>'+deferredForms.join('')+'</div>':'');
}
function publishForm(actor,url) {
  return `<section class="catalog-editor"><div class="split"><div><h2>Tu catálogo</h2><p>Publica un servicio o un paquete en tres pasos: servicios, precio y revisión.</p></div>${localLink(url('/plans/new'),'Crear oferta','btn')}</div></section>`;
}
function contractsPanel(actor,company,url,contracts,history=[],hasAssistant=false) {
  if(!company)return message('Selecciona un negocio para consultar sus acuerdos.');
  contracts=visibleContracts(contracts);
  const current=contracts.filter(c=>!c.cancelled_at&&c.starts_on<=localDay()&&c.ends_before>localDay());
  const today=localDay();
  for(const row of history){
    if(row.months&&row.starts_on<=today&&(!row.stops_before||row.stops_before>today)&&row.status!=='CANCELLED')
      current.push({term:'MONTHLY',months:row.months,agreed_minor:row.rate_minor});
  }
  const monthly=current.filter(c=>c.term==='MONTHLY'&&c.months!==12),annual=current.filter(c=>c.months===12);
  const total=rows=>rows.some(c=>c.agreed_minor===null)?'Por confirmar':esc(displayAmount(rows.reduce((sum,c)=>sum+c.agreed_minor,0)));
  return `${actor.kind==='OWNER'?localLink('/plans/wallet','Mi suscripción de Wallet'):''}<section class="agreement-summary"><span>Mensualidad de los acuerdos vigentes hoy</span><strong>${total(monthly)}</strong>${annual.length?`<span>Tarifa anual de los acuerdos vigentes</span><strong>${total(annual)}</strong>`:''}<p>No incluye trabajos puntuales, acuerdos futuros ni períodos finalizados. No es un saldo de deuda.</p></section>
    <p>Los cupos se reservan al iniciar una pieza y se usan al entregarla. Publicarla en varias redes consume una sola pieza. Los cupos no utilizados no se acumulan al siguiente período.</p>
    <p>Cada acuerdo muestra su vigencia y los servicios incluidos.</p>
    ${contracts.map(c=>{
      const status=c.cancelled_at?'Cancelado':c.starts_on>localDay()?'Programado':c.ends_before<=localDay()?'Finalizado':'Vigente';
      const renew=actor.kind==='OWNER'&&!c.schedule_id&&!c.cancelled_at&&c.term==='MONTHLY'&&c.ends_before>=localDay()&&!contracts.some(n=>n.renewal_of===c.id);
      return `<article class="card"><div class="split"><h2>${esc(c.name)}${c.units>1?' × '+c.units:''}</h2>${badge(status)}</div>
        <p class="agreement-price">${c.agreed_minor===null?'Por confirmar':esc(displayAmount(c.agreed_minor))} <small>${c.months===12?'tarifa anual':c.term==='MONTHLY'?'tarifa mensual':'por este trabajo puntual'}</small></p>
        <p>Desde <strong>${esc(c.starts_on)}</strong> hasta <strong>${esc(inclusiveEnd(c.ends_before))}</strong>, ambos días incluidos.</p>${walletNote(c.wallet)}
        ${table(['Servicio','Incluidos','Entregados','Reservados','Disponibles'],c.items.map(i=>[esc(i.service==='WALLET'?'Servicio de fidelización':serviceName(i.service)),i.quantity,i.used,i.reserved,Math.max(0,i.quantity-i.used-i.reserved)]))}
        ${c.schedule_id&&actor.kind==='OWNER'?localLink('/plans/wallet','Gestionar suscripción','btn secondary'):''}
        ${renew?form(url('/plans/request'),actor,hidden('key',uuid())+hidden('renewal',c.id)+button('Solicitar siguiente período','secondary'),'inline'):''}
        ${actor.kind==='AGENCY'&&!actor.readOnlyCompany&&!c.cancelled_at&&c.ends_before>localDay()?disclosure('Cancelar este acuerdo',form(url('/plans/cancel'),actor,
          hidden('contract',c.id)+input('reason','Motivo','text','required minlength="5" maxlength="500"')+
          '<p>Conserva entregas e historial. Detiene nuevas reservas de este acuerdo. Los demás acuerdos y el espacio Wallet continúan.</p>'+button('Cancelar este acuerdo','danger'))):''}
      </article>`;
    }).join('')||(history.length||hasAssistant?'':message('Todavía no hay acuerdos. Puedes comenzar por el catálogo.'))}`;
}
function orderStatus(order){
  if(order.trial_archive)return 'Historial';
  switch(scheduledOrderState(order)){
    case 'CANCELLED_BEFORE_START':return 'Programación cancelada';
    case 'SCHEDULED':return 'Programada para el '+trialDate(order.scheduled_start);
    case 'ENDED':return 'Finalizada el '+trialDate(inclusiveEnd(order.scheduled_end));
    case 'IN_EFFECT':return order.scheduled_end?'Vigente hasta el '+trialDate(inclusiveEnd(order.scheduled_end)):'Vigente';
    default:return stateName(order.status);
  }
}
function ordersPanel(actor,company,url,orders) {
  const link=row=>actor.kind==='AGENCY'?(actor.agencyWork||!company?'/agency':'')+'/plans/orders/'+row.id+'?company='+row.company_id:'/plans/orders/'+row.id;
  const nav=localLink(url('/plans',orders.archive?{view:'orders'}:{view:'orders',history:'trial'}),orders.archive?'Volver a solicitudes':'Ver historial de la prueba');
  return card(orders.archive?'Historial de la prueba de Wallet':'Solicitudes de contratación',table(['Registro','Negocio','Estado','Detalle'],orders.rows.map(o=>[
    esc(timestamp(o.created_at)),esc(o.company_name),badge(orderStatus(o)),localLink(link(o),o.trial_archive?'Ver detalle':'Ver solicitud'),
  ]),'No hay solicitudes en esta vista.')+`<div class="actions">${nav}${orders.page>0?localLink(url('/plans',{view:'orders',page:orders.page-1,...(orders.archive?{history:'trial'}:{})}),'← Anterior','btn secondary'):''}${orders.more?localLink(url('/plans',{view:'orders',page:orders.page+1,...(orders.archive?{history:'trial'}:{})}),'Siguiente →','btn secondary'):''}</div>`);
}
export function packagesPage({actor,company,url,plans,contracts,orders,view,free=false,values={},error='',history=[],selection={},assistant=null,directPrices=false,pauses}) {
  const deck=view==='catalog'?priceDeck({admin:actor.kind==='AGENCY',history,selection,plans,assistant,pauses}):'';
  if(directPrices&&view==='catalog'&&actor.kind==='OWNER'){
    return packageNav(url,view,false)+deck+
      '<div class="actions">'+localLink('/plans#other-packages','Ver paquetes y servicios a medida','btn secondary')+'</div>';
  }
  const intro='<h2 id="other-packages">Paquetes y servicios a medida</h2>';
  const unstarted=plans.some(p=>p.trialPreview==='available' && !p.reserved);
  const walletShortcut=actor.kind==='OWNER'&&view==='catalog'?localLink('/plans/wallet',free&&unstarted?'Elegir mi plan de Wallet':'Consultar mi suscripción de Wallet'):'';
  const notice=actor.kind==='AGENCY' && view==='catalog'
    ? '<aside class="notice"><strong>Wallet · Primer mes gratis</strong><p>Cada negocio empieza su prueba cuando activa Wallet por primera vez. Al terminar, se activa automáticamente el plan que el dueño haya confirmado. La tarifa estándar por sucursal es de $5 al mes o $50 al año.</p></aside>' : '';
  return packageNav(url,view,actor.kind==='AGENCY')+notice+(error?`<p class="notice" role="alert">${esc(error)}</p>`:'')+(view==='catalog'?deck+(actor.kind==='AGENCY'&&!actor.readOnlyCompany?publishForm(actor,url):intro+walletShortcut)+catalog(actor,company,url,plans,values,free)+(actor.kind==='AGENCY'&&!actor.readOnlyCompany?disclosure('Retirar ofertas del catálogo',
    plans.filter(p=>p.published).map(p=>form(url('/plans/withdraw'),actor,hidden('plan',p.id)+`<p>${esc(p.name)}</p>`+button('Retirar oferta','secondary'))).join('')):''):
    view==='agreements'?assistantRecord(assistant)+servicePanel(actor,url,history,{assistant})+contractsPanel(actor,company,url,contracts,history,assistant?.tracked):ordersPanel(actor,company,url,orders));
}
export function orderPage({actor,company,url,order,audit,values={},error='',walletAvailable=false,walletScheduled=false,comparison=''}) {
  if(order.trial_archive)return packageNav(url,'orders',actor.kind==='AGENCY')+card('Historial de la prueba gratuita',
    '<p>'+esc(order.lines.map(l=>l.name).join(' + '))+'</p><p>Esta selección se hizo durante la prueba. El negocio puede elegir una suscripción al terminar su prueba. Esta solicitud no autoriza cargos de Wallet.</p>'+
    (actor.kind==='OWNER'?localLink('/plans/wallet','Ver mi Wallet','btn'):''));
  const schedule=scheduledOrderState(order);
  if(schedule==='CANCELLED_BEFORE_START'){
    const name=order.lines.map(l=>l.name).join(' + ');
    return packageNav(url,'orders',actor.kind==='AGENCY')+card('Programación cancelada',
      '<h3>'+esc(name)+'</h3><p>El inicio estaba previsto para el '+esc(trialDate(order.scheduled_start))+'. La programación se canceló antes de esa fecha.</p>'+
      '<p>Importe a pagar por esta programación <strong>'+esc(displayAmount(0))+'</strong>.</p>'+
      disclosure('Ver el acuerdo original',totalsPanel(order.totals,order.lines)+'<p class="prewrap">'+esc(order.terms)+'</p>')+
      (actor.kind==='OWNER'?localLink('/plans/wallet','Ver mi suscripción','btn'):localLink(url('/plans',{view:'orders'}),'Volver a solicitudes')));
  }
  const acceptedAt=order.accepted_at||order.created_at;
  const acceptedDay=acceptedAt&&localDay(new Date(acceptedAt));
  if(acceptedDay&&['ACTIVE','CANCELLED'].includes(order.status) && !order.rolling_wallet && acceptedDay<'2027-01-01' && includesWallet(order)){
    const other=order.lines.map(l=>trialOffer({...l,price_minor:l.unit_minor},true)).filter(Boolean);
    return packageNav(url,'orders',actor.kind==='AGENCY')+card('Acuerdo durante la prueba de Wallet',
      '<p>Wallet fue gratis durante este acuerdo. Para continuar con un plan de pago, el dueño debe aceptarlo.</p>'+
      (other.length?table(['Servicio','Importe acordado','Modalidad'],other.map(l=>[esc(l.name),l.price_minor==null?'Sin desglose acordado':esc(displayAmount(l.price_minor*l.units)),esc(termName(l))])):'')+
      (actor.kind==='OWNER'?localLink('/plans/wallet','Ver mi Wallet','btn secondary'):'')+
      (order.terms?disclosure('Consultar las condiciones originales','<p class="prewrap">'+esc(order.terms)+'</p>'):''));
  }
  const base='/plans/orders/'+order.id;
  const version=hidden('revision',values.revision??order.revision);
  const value=(key,fallback)=>values[key]??fallback;
  const wallet=includesWallet(order),instant=Boolean(order.checkoutHash);
  const confirmed=instant||order.status!=='REQUESTED';
  const walletPlan=order.lines.find(l=>walletLine(l)&&l.term==='MONTHLY'&&l.starts_on&&l.unit_minor!==null);
  if(order.lines.length===1 && walletPlan && !walletPlan.campaign && confirmed && actor.kind==='OWNER' && ['REQUESTED','QUOTED','ACCEPTED','ACTIVE'].includes(order.status)){
    return walletReviewPage({actor,url,order,line:walletPlan,error,walletAvailable,walletScheduled,comparison});
  }
  let statement='';
  if(walletPlan){
    const price=walletPlan.unit_minor*walletPlan.units;
    const other=(walletPlan.wallet==='GIFT'?walletPlan.unit_minor:walletPlan.other_minor||0)*walletPlan.units;
    const perBranch=standardIds.includes(walletPlan.plan_id);
    const branchCount=perBranch?(walletPlan.branchCount||order.initial_branches||1):1;
    const first=firstStatement(walletPlan.starts_on,(price-other)*branchCount,walletPlan.ends_before,walletPlan.months);
    const signedEstimate=order.after_trial && order.status==='ACTIVE' && perBranch;
    statement=`<section class="member-bill"><h3>${signedEstimate?'Primer cargo de Wallet estimado al confirmar':'Tu primer cargo de Wallet'}</h3>
      ${first.days&&first.amount?`<p>Se registra el ${esc(first.cut)}. Puedes pagar hasta el ${esc(first.due)}.</p>
      <dl><div><dt>${first.days!==first.monthDays?first.days+' de '+first.monthDays+' días':walletPlan.months===12?'Tarifa anual':'Mes terminado'}</dt><dd>${esc(displayAmount(first.amount))}</dd></div></dl>`:'<p>Wallet de cortesía para este período.</p>'}
      ${perBranch?`<p>${branchCount===1?'1 sucursal':branchCount+' sucursales'} · ${esc(displayAmount(walletPlan.unit_minor))} por sucursal.</p>`:''}
      ${other?`<p>Los otros servicios de este paquete cuestan ${esc(displayAmount(other))} por ${walletPlan.months===12?'año':'mes'}. Se registran por separado.</p>`:''}</section>`;

  }
  const lines=order.lines.map(line=>`<article class="package-card"><div class="split">${badge(termName(line))}<span>${standardIds.includes(line.plan_id)?((line.branchCount||order.initial_branches||1)===1?'1 sucursal':(line.branchCount||order.initial_branches)+' sucursales'):line.units+' × oferta'}</span></div><h3>${esc(line.name)}</h3>
    <p><strong>${line.unit_minor===null?'Por cotizar':esc(displayAmount(line.unit_minor*line.units*(standardIds.includes(line.plan_id)?line.branchCount||order.initial_branches||1:1)))}</strong> ${line.months===12?'por año':line.term==='MONTHLY'?'por mes':'una sola vez'}${line.units>1&&line.unit_minor!==null?' · '+esc(displayAmount(line.unit_minor))+' por oferta':''}</p>
    ${line.campaign?.conditions && ['ACCEPTED','ACTIVE'].includes(order.status)?'<p>'+esc(line.campaign.conditions)+'</p>':''}${itemsList(line.items,line.units)}${walletNote(line.wallet)}${line.starts_on?`<p>${esc(line.starts_on)} al ${esc(inclusiveEnd(line.ends_before))}, ambos incluidos.</p>`:''}</article>`).join('');
  const expired=order.lines.some(l=>l.campaign&&!l.campaign_available)&&['REQUESTED','QUOTED'].includes(order.status);
  const editor=!expired&&actor.kind==='AGENCY'&&!actor.readOnlyCompany&&['REQUESTED','QUOTED'].includes(order.status)?card('Preparar propuesta',form(url(base+'/quote'),actor,version+order.lines.map(line=>`
    <fieldset><legend>${esc(line.name)} × ${line.units}</legend><div class="fields three">
      ${input('price_'+line.id,'Precio por oferta en USD','text','required inputmode="decimal"',value('price_'+line.id,line.unit_minor===null?'':(line.unit_minor/100).toFixed(2)))}
      ${order.after_trial?'<p>El inicio del paquete se calcula al confirmar. Se respeta el último día de la prueba de Wallet.</p>':line.renewal_of?'<p>Renovación: conserva el inicio del siguiente período y su día de corte.</p>':input('start_'+line.id,'Fecha de inicio','date','required',value('start_'+line.id,line.starts_on||localDay()))}
      ${line.term==='ONE_OFF'?input('end_'+line.id,'Último día del trabajo puntual','date','required',value('end_'+line.id,line.ends_before?inclusiveEnd(line.ends_before):'')):line.months===12?'<p>Los cupos corresponden al período anual.</p>':'<p>Los cupos corresponden al período mensual.</p>'}</div></fieldset>`).join('')+
    textarea('terms','Alcance, plazos, revisiones y condiciones de pago','required minlength="5" maxlength="4000" rows="5"',value('terms',order.terms))+
    '<p class="muted">El cliente debe aceptar esta versión. Prepararla no envía correos ni realiza cobros.</p>'+button('Dejar propuesta lista para el cliente'))):'';
  const consent=walletPlan&&order.after_trial&&walletPlan.starts_on>localDay()
    ? 'Acepto los términos de uso y cobro y la activación automática del plan el '+trialDate(walletPlan.starts_on)+', con los importes y las fechas indicados.'
    : 'Acepto los servicios, los precios, las fechas y los términos de uso y cobro de esta propuesta.';
  const accept=!expired&&actor.kind==='OWNER'&&(instant||order.status==='QUOTED'||wallet&&order.status==='ACCEPTED')?card('Confirma tu combinación',form(url(base+'/accept'),actor,version+(instant?hidden('offerHash',order.checkoutHash):'')+
    (wallet?'<a href="/terms#wallet-plan" target="_blank" rel="noopener noreferrer">Leer los términos de uso y cobro</a>':'')+consentCheck('confirm',consent)+button(order.start_when==='NEXT_MONTH'?'Confirmar para el próximo período':wallet?'Aceptar y activar Wallet':'Aceptar esta propuesta')),
    order.start_when==='NEXT_MONTH'?'Tus servicios actuales siguen disponibles hasta la fecha del cambio.':wallet&&order.after_trial&&walletPlan?.starts_on>localDay()?'El plan empieza después de la prueba gratis. Puedes cancelar la programación antes de esa fecha sin cargos. No hay débito bancario automático.':wallet?'Wallet estará lista para configurar y usar. Sin esperar aprobación y sin débito bancario.':'Lúmina activará los acuerdos después de tu aceptación. Este botón no debita dinero.') : '';
  const activate=actor.kind==='AGENCY'&&!actor.readOnlyCompany&&order.status==='ACCEPTED'?card('Aceptada por el dueño',form(url(base+'/activate'),actor,version+button('Activar todos los acuerdos aceptados')),
    'Cada oferta mantiene sus fechas y cupos. La activación es conjunta y no ejecuta un cobro bancario.') : '';
  const cancel=!actor.readOnlyCompany&&!['ACTIVE','CANCELLED'].includes(order.status)?disclosure('Cancelar esta propuesta',form(url(base+'/cancel'),actor,version+
    input('reason','Motivo','text','required minlength="5" maxlength="500"')+button('Cancelar propuesta','danger'))):'';
  const next=expired?'Esta oferta fue retirada. Puedes elegir otra del catálogo.':instant?(order.start_when==='NEXT_MONTH'?'Revisa el precio y la fecha. Al aceptar, tu cambio quedará programado.':'Revisa el precio y las condiciones. Al aceptar podrás entrar a Wallet.'):wallet&&order.status==='ACCEPTED'?'Tu propuesta ya está aceptada. Continúa para abrir Wallet.':{REQUESTED:'Lúmina revisará tu selección y preparará el precio final.',QUOTED:'Revisa el precio, las fechas y las condiciones. El dueño confirma la propuesta.',ACCEPTED:'La propuesta está aceptada. Lúmina debe activar los servicios acordados.',ACTIVE:'Tus servicios están activados. Consulta las fechas y los cupos en Mis servicios.',CANCELLED:'Esta propuesta está cancelada. Puedes elegir otra combinación en el catálogo.'}[order.status];
  return packageNav(url,'orders',actor.kind==='AGENCY')+(error?`<div class="feedback-error" role="alert"><strong>Revisa la propuesta</strong><p>${esc(error)}</p>${localLink(url(base),'Recargar la versión guardada')}</div>`:'')+`<div class="split"><p>${badge(instant?'Lista para activar':orderStatus(order))} · Versión ${order.revision}</p>${localLink(url('/plans',{view:'agreements'}),'Ver acuerdos','btn secondary')}</div>
    <aside class="request-next"><strong>${schedule?'Estado del plan':'Siguiente paso'}</strong><p>${esc(schedule?orderStatus(order):next)}</p></aside>${comparison}${contactLine(order.contact_phone,company.phone)}${statement}${totalsPanel(order.totals,order.lines)}<p>${confirmed?'Precio final de esta contratación.':'Los servicios sin precio o plazo definido necesitan una cotización.'} El total mensual y el pago único se muestran por separado.</p>
    <div class="package-grid">${lines}</div>${order.notes?card('Tus indicaciones',`<p class="prewrap">${esc(order.notes)}</p>`):''}
    ${order.terms?card('Condiciones de la propuesta',`<p class="prewrap">${esc(order.terms)}</p>`):''}
    <p class="muted">Una pieza cuenta una sola vez aunque se publique en varias redes. Los cupos no usados no se acumulan. Consulta las condiciones de renovación y las fechas de cada acuerdo.</p>
    ${wallet&&order.status==='ACTIVE'&&actor.kind==='OWNER'?localLink('/wallet','Abrir Wallet','btn'):''}${expired?card('Esta oferta fue retirada','<p>Esta propuesta no se puede aceptar. Puedes elegir las ofertas vigentes del catálogo.</p>'+localLink(url('/plans'),'Ver servicios y precios','btn')):''}${editor}${accept}${activate}${cancel}${disclosure('Historial de esta contratación',table(['Fecha','Responsable','Acción'],audit.map(row=>[esc(timestamp(row.happened_at)),esc(row.actor_name),esc(row.action.replaceAll('_',' '))])))}`;
}

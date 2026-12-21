import { periodBranchCount, standardFor, standardIds, standards, trialDate, trialEnd, lastTrialDay } from '../../memberships/trial.mjs';
import { serviceArea, serviceName } from '../../memberships/catalog.mjs';
import { inclusiveEnd, scheduledOrderState } from '../../memberships/orders.mjs';
import { firstPackageStatement, firstStatement, nextCut, paidFrom, scheduledTrialPlan, walletLine } from '../../memberships/calendar.mjs';
import { outlookAmounts } from '../../memberships/cut-outlook.mjs';
import { walletDues } from '../../memberships/wallet-balance.mjs';
import { areas, localDay, uuid } from '../../shared/domain.mjs';
import { button, consentCheck, disclosure, displayAmount, esc, form, hidden, localLink } from './components.mjs';
import { contactField } from './contact.mjs';
import { icon } from './icons.mjs';
import { firstChargePreview, upcomingWalletCharge, walletCutUrl } from './billing-account-pages.mjs';
import { outlookDetail } from './plan-comparison.mjs';
import { trialDeadline, walletTransferNotice } from './wallet-reminders.mjs';
import { walletDates } from '../../memberships/wallet-dates.mjs';
import { walletStatusPanel } from './subscription-status.mjs';

const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle:'long', timeZone:'UTC' });
const dayLabel = day => dateFormat.format(new Date(day+'T12:00:00Z'));
const money = amount => esc(displayAmount(amount));
const branchesLabel = count => count+' '+(count===1?'sucursal':'sucursales');
const bundled = plan => plan.items.some(item=>item.service!=='WALLET');
const standard = plan => plan.plan_id?standardIds.includes(plan.plan_id):Boolean(standardFor(plan));
const interval = plan => plan.months===12?'año':plan.term==='MONTHLY'?'mes':'trabajo';
const choiceForm = (actor,choice,title,css='') => form('/plans/wallet/choice',actor,hidden('choice',choice)+button(title,css));
const fact = (label,value) => '<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>';

function trialPauseForm(actor,trial,next,revision) {
  if(!trial.enabled)return '';
  const binding=hidden('choice','stop')+hidden('until',trial.endsBefore)+hidden('revision',revision);
  const choice=(value,title,detail)=>'<label class="check"><input type="radio" name="continuation" value="'+value+'" required><span><strong>'+esc(title)+'</strong><br>'+esc(detail)+'</span></label>';
  let options=hidden('continuation','none');
  if(next){
    const date=dayLabel(next.starts_on);
    options=hidden('schedule',next.schedule_id)+'<fieldset><legend>¿Qué quieres hacer con '+esc(next.name)+'?</legend>'+
      choice('keep','Conservar el plan','Las tarjetas volverán a activarse el '+date+' con el precio que aceptaste.')+
      choice('cancel','Cancelar también el plan','El importe a pagar por este plan quedará en '+displayAmount(0)+'.')+
      packageScope(next)+'</fieldset>';
  }
  const detail=(next?'<p>Para evitar el primer cobro sin interrumpir la prueba, usa «Cancelar renovación».</p>':'')+
    '<p>Las tarjetas se pausarán ahora. Puedes reanudar la prueba hasta el '+esc(trialDate(trial.lastDay))+' y tus clientes conservarán sus puntos.</p>';
  return disclosure('Pausar mi prueba',detail+form('/plans/wallet/choice',actor,binding+options+button('Confirmar pausa','secondary'),'wallet-trial-pause'));
}

function packageScope(plan) {
  const included=[...new Set(plan.items.map(i=>serviceArea(i.service)))].filter(area=>area&&area!=='WALLET');
  return included.length?'<p>Al cancelar este paquete también se cancela el inicio de '+esc(included.map(area=>areas[area]).join(', '))+'.</p>':'';
}

function trialPage(actor,company,trial,pending,status,account,plans,booked,orders,pauseRevision) {
  const today=status?.today||localDay(), until=trial.endsBefore||trialEnd(today);
  const end=trialDate(lastTrialDay(until)), benefit='Tus clientes guardan su tarjeta en Apple Wallet o Google Wallet y acumulan premios en tu negocio.';
  const branches=Number.isSafeInteger(account?.branchCount)&&account.branchCount>0?account.branchCount:null;
  const scale=branches||1;
  const first=firstStatement(until,standards[0].price_minor*scale);
  const yearlyRate=standards[1].price_minor*scale;
  const annual=firstStatement(until,yearlyRate,null,standards[1].months);
  const scope=branches?'por '+branchesLabel(branches):'por sucursal';
  const annualExample=annual.days===annual.monthDays?'Ese mismo corte incluiría el año completo.':
    'El año completo se cobraría el '+esc(dayLabel(nextCut(annual.cut)))+' por '+money(yearlyRate)+' '+scope+'.';
  const deadline=trialDeadline(today,trial);
  const trialPlan=scheduledTrialPlan(booked,until);
  const next=trialPlan||booked.find(c=>c.schedule_id && c.starts_on===until && (!c.stop_on||c.stop_on>until));
  const pause=trialPauseForm(actor,trial,next,pauseRevision);
  const choose=!trial.used&&!trial.enabled&&!next;
  const context={current:[],booked,branches,afterTrial:true};
  const rank=p=>standard(p)?p.months:13;
  const sorted=choose?[...plans].sort((a,b)=>rank(a)-rank(b)):plans;
  const choices='<div class="wallet-offers">'+sorted.map(plan=>offerCard(actor,company,plan,context)).join('')+'</div>';
  const shortcuts=choose?standards.map((rate,i)=>{
    const plan=sorted.find(p=>standard(p)&&p.months===rate.months&&!p.blockedNext);
    return plan?localLink('#oferta-'+plan.id,(i?'Anual':'Mensual')+' · '+displayAmount(plan.price_minor),i?'btn secondary':'btn'):'';
  }).join(''):'';
  const action=trial.enabled
    ? pending?localLink('/plans/wallet','Actualizar estado','btn'):localLink('/wallet','Abrir Wallet','btn')
    : choose?shortcuts||localLink('#after-trial','Ver planes con mes gratis','btn')
      : choiceForm(actor,'start','Reanudar mi prueba gratuita');
  return `<div class="wallet-flow"><section class="wallet-hero" aria-label="Suscripción de Wallet"${status?' data-wallet-status="'+esc(status.key)+'"':''}><div>
    <div class="wallet-symbol">${icon('wallet')}</div><h2>${pending&&trial.enabled?'Estamos activando tu prueba':trial.enabled?'Tu prueba está activa':trial.used?'Tu prueba está en pausa':'Tu primer mes de Wallet es gratis'}</h2>
    <p>${trial.enabled?'La prueba cubre todas tus sucursales. Al continuar, tus clientes conservan sus tarjetas y sus puntos.':trial.used?'Conservas tu fecha original de fin de prueba. Puedes reanudarla hasta ese día.':benefit+' Elige el plan mensual o el anual por sucursal. Al aceptar los términos de uso y cobro empieza tu mes gratis. El plan se activa automáticamente al terminar la prueba.'}</p>
    ${deadline?'<p><strong>'+esc(deadline)+'</strong></p>':''}${pending&&trial.used?'<p role="status">'+(trial.enabled?'Estamos preparando el acceso a tus tarjetas.':'Estamos enviando la pausa a las tarjetas.')+'</p>':''}<div class="actions">${action}</div>
    </div><dl class="wallet-facts">${trial.startedOn?fact('Activación de la prueba',trialDate(trial.startedOn)):''}${fact('Precio de la prueba',displayAmount(0))}${fact(trial.used?'Último día de la prueba':'Si activas hoy, usas Wallet gratis hasta',end)}</dl></section>
    ${openSelections(orders.rows)}
    <section id="wallet-changes" class="wallet-choices" aria-labelledby="after-trial"><h2 id="after-trial" tabindex="-1">${next?'Tu plan está confirmado':choose?'Elige un plan para iniciar tu mes gratis':'Elige qué pasa después de tu prueba'}</h2>
    ${next?'<p><strong>'+esc(next.name)+'</strong> empezará automáticamente el '+esc(dayLabel(next.starts_on))+'. '+(trial.enabled?'Conservas el mes gratis completo.':'Tus tarjetas volverán a activarse ese día.')+'</p>'+firstChargePreview(trialPlan,account)+(next.order_id?localLink('/plans/orders/'+next.order_id,'Ver el acuerdo confirmado','btn secondary'):'')+cancelFuture(actor,next,trial)+pause:
      `<p>${trial.used?'Aún no tienes un plan de pago programado. ':''}Puedes confirmar tu paquete hoy por ${money(0)}. ${trial.used?'':'Al confirmar también activas tu mes gratis. '}El plan se activa automáticamente el <strong>${esc(dayLabel(until))}</strong> y se renueva hasta que lo canceles. Puedes cancelar antes de esa fecha sin costo.</p>`+pause+choices}
    ${!next?disclosure('¿Cuándo se paga el primer mes?','<h3>'+esc(branches?'Precios para '+branchesLabel(branches):'Precios por sucursal')+'</h3><p>Si tu plan mensual empieza el '+esc(dayLabel(until))+', usarías '+first.days+' de los '+first.monthDays+' días de ese mes. El primer cargo sería de <strong>'+money(first.amount)+'</strong> '+scope+'. Se registraría el '+esc(dayLabel(first.cut))+' y podrías pagarlo hasta el '+esc(dayLabel(first.due))+'.</p>'+
      '<p>Si el plan anual empieza ese mismo día, el primer cargo sería de <strong>'+money(annual.amount)+'</strong> '+scope+'. '+annualExample+'</p>'):''}</section>
    ${dateCalendar(status)}
    <nav class="wallet-links" aria-label="Más opciones">${trial.enabled&&company.loyalty_tenant?localLink('/management/branches','Gestionar mis sucursales'):''}${localLink('/wallet/benefits','Qué incluye Wallet')}</nav></div>`;
}

function reviewOfferForm(actor,company,plan,when,title,period=null) {
  const continuation=period?hidden('continuation_period',period.id)+hidden('continue_on',period.ends_before):'';
  return form('/plans/request',actor,hidden('qty_'+plan.id,'1')+hidden('source','wallet')+hidden('start_when',when)+hidden('key',uuid())+
    continuation+(company.phone?hidden('phone',company.phone):contactField(''))+button(title));
}

function offerCard(actor,company,plan,context) {
  const {current,booked,legacy,branches,annualSavings}=context;
  const matches=c=>(c.source_plan_id||c.plan_id)===plan.id;
  const present=current.find(matches);
  const future=booked.some(matches);
  const existing=current.length||booked.length||legacy;
  const locked=plan.blockedNow&&plan.blockedNext;
  const state=future?'Cambio programado':present?'Tu plan actual':plan.pauseArea?'Revisar servicio':locked?'Ya incluido o solicitado':'';
  const recurring=present?.schedule_id&&!present.stop_on;
  const unit=standard(plan),unitPrice=plan.price_minor,priced=unitPrice!=null;
  const unknown=unit&&company.loyalty_tenant&&!(Number.isSafeInteger(branches)&&branches>0);
  const total=priced&&unit&&branches>1?unitPrice*branches:unitPrice;
  let description;
  if(unknown)description='Tarifa de '+displayAmount(unitPrice)+' por sucursal. Vuelve a consultar para confirmar cuántas se incluyen.';
  else if(unit && branches>1)description=branchesLabel(branches)+' × '+displayAmount(unitPrice)+' por sucursal.';
  else if(unit)description='Por sucursal.';
  else description=plan.description;
  const explanation=plan.months===12&&unit&&annualSavings>0
    ? '<p class="wallet-saving">Ahorras '+money(annualSavings)+' al año por sucursal frente al plan mensual.</p>':'';
  const period=plan.term==='ONE_OFF'?'una sola vez':'/ '+interval(plan);
  let action='';
  if(!unknown && !future && !recurring && !locked) {
    const when=context.afterTrial?'AFTER_TRIAL':(existing||plan.blockedNow)&&!plan.blockedNext?'NEXT_MONTH':'TODAY';
    const title=context.afterTrial?(unit?(plan.months===12?'Revisar plan anual':'Revisar plan mensual'):priced?'Revisar para después de mi prueba':'Solicitar precio para después de mi prueba'):!priced?'Solicitar precio':present?'Revisar renovación':existing&&plan.months===12?'Cambiar a anual':existing?'Revisar cambio':unit?(plan.months===12?'Elegir plan anual':'Elegir plan mensual'):'Elegir este plan';
    action=present?.schedule_id && present.stop_on && priced && !booked.length && !plan.blockedNext
      ? localLink('#wallet-changes','Gestionar mi renovación','btn secondary') : reviewOfferForm(actor,company,plan,when,title);
  } else if(plan.pauseArea&&!future&&!present){
    action='<p class="wallet-explain">'+esc(plan.blockedNext)+'</p>'+localLink('/services/manage/'+plan.pauseArea.toLowerCase(),'Revisar servicio','btn secondary');
  } else if(locked && !future && !present)action='<p class="wallet-explain">'+esc(plan.blockedNext)+'</p>';
  const items=unit?'':'<ul>'+plan.items.map(i=>'<li>'+esc(i.service==='WALLET'?'Tarjetas de fidelización':i.quantity+' × '+serviceName(i.service))+'</li>').join('')+'</ul>';
  return `<article id="oferta-${esc(plan.id)}" tabindex="-1" class="wallet-offer${state?' wallet-offer-held':''}"><div class="wallet-offer-head"><h3>${esc(plan.name)}</h3>${state?'<strong class="wallet-state">'+esc(state)+'</strong>':''}</div>
    <p class="wallet-price">${unknown?'Total por confirmar':priced?money(total):'Por cotizar'} ${priced&&!unknown?'<small>'+period+'</small>':''}</p>
    ${description?'<p>'+esc(description)+'</p>':''}${explanation}${items}${action}</article>`;
}

function catalogue(actor,company,plans,filter,context,collapsed) {
  const catalog=plans.filter(walletLine);
  const packs=catalog.filter(bundled);
  const standards=catalog.filter(standard).sort((a,b)=>a.months-b.months);
  const custom=catalog.filter(p=>!bundled(p)&&!standard(p));
  const monthly=standards.find(p=>p.months===1),annual=standards.find(p=>p.months===12);
  const opts={...context,annualSavings:monthly?.months===1&&annual?.months===12?monthly.price_minor*12-annual.price_minor:0};
  const grid=offers=>'<div class="wallet-offers">'+offers.map(p=>offerCard(actor,company,p,opts)).join('')+'</div>';
  const packages=filter==='packages'&&packs.length>0;
  const nav=packs.length?`<nav class="wallet-tabs" aria-label="Servicios del plan"><a href="/plans/wallet?offers=wallet#planes-wallet"${packages?'':' aria-current="page"'}>Solo Wallet</a>
    <a href="/plans/wallet?offers=packages#planes-wallet"${packages?' aria-current="page"':''}>Wallet con otros servicios</a></nav>`:'';
  const options=packages&&packs.length?grid(packs):grid(standards)+(custom.length?disclosure('Otras ofertas de Wallet',grid(custom)):'');
  const hint=packages?'El precio corresponde al paquete completo.':'El total se calcula por sucursal. Al abrir una sucursal verás el importe proporcional hasta la renovación. Se registra el día 1 del mes siguiente.';
  const content=nav+'<p>'+hint+'</p>'+options;
  if(collapsed)return `<details class="disclosure wallet-options" id="planes-wallet"${filter==='all'?'':' open'}><summary>Comparar y cambiar de plan</summary><div>${content}</div></details>`;
  return '<section class="wallet-choices" id="planes-wallet"><h2>Elige tu plan de Wallet</h2>'+content+'</section>';
}

function openSelections(rows) {
  if(!rows.length)return '';
  return '<section class="wallet-next"><div class="wallet-mark">'+icon('plans')+'</div><div><h3>Continúa con tu selección</h3>'+
    rows.map(o=>{
      const waiting=o.status==='REQUESTED'&&o.ready===false;
      const message=waiting?'Lúmina está preparando tu cotización.':o.status==='ACCEPTED'?'La propuesta ya está aceptada.':'Puedes revisar el importe y las fechas antes de confirmar.';
      return '<div class="wallet-selection"><strong>'+esc(o.names)+'</strong><p>'+message+'</p>'+localLink('/plans/orders/'+o.id,waiting?'Ver solicitud':'Revisar mi selección','btn secondary')+'</div>';
    }).join('')+'</div></section>';
}

function cancelFuture(actor,next,trial=null) {
  const impact=trial?'<p>Si cancelas este plan ahora, el importe a pagar por él quedará en '+money(0)+'. '+
    (trial.enabled?'Tu prueba seguirá activa hasta el '+esc(trialDate(trial.lastDay))+'.':'Tu prueba seguirá en pausa.')+'</p>'+packageScope(next):'';
  const change='Cancelar el cambio a '+next.name;
  const title=trial?'Cancelar renovación':change;
  const message=trial?change+' evita que se active el '+dayLabel(next.starts_on)+'.':'Este cambio está previsto para el '+dayLabel(next.starts_on)+'.';
  return disclosure(title,'<p>'+esc(message)+'</p>'+impact+
    form('/plans/wallet/stop',actor,hidden('schedule',next.schedule_id)+hidden('intent','change')+hidden('until',next.starts_on)+
      consentCheck('confirm',trial?'Confirmo que el plan no se activará al terminar mi prueba.':'Quiero cancelar este cambio programado.')+button(trial?'Confirmar cancelación':'Cancelar cambio','secondary')));
}

function closingAmounts(account,outlook) {
  const {balanceMinor}=walletDues(account);
  const estimate=outlookAmounts(outlook),cut=outlook?.cut||nextCut(account?.today||localDay());
  const amount=value=>value===null?'Por confirmar':displayAmount(value);
  const rows=fact('Saldo pendiente hoy en Wallet',amount(balanceMinor))+
    fact('Estimación de Wallet para el '+dayLabel(cut),amount(estimate.walletMinor))+
    (estimate.otherMinor>0?fact('Otros servicios de los paquetes en ese corte',amount(estimate.otherMinor)):'');
  const deadline=estimate.walletMinor>0&&outlook.due?' Si se emite el cargo estimado de Wallet, podrás pagarlo hasta el '+esc(dayLabel(outlook.due))+'.':'';
  return '<div class="wallet-closing-amounts" role="group" aria-label="Saldo y próximo corte"><dl>'+rows+'</dl>'+
    '<p>Detener la renovación conserva los importes del período contratado y los pagos registrados.'+deadline+'</p>'+
    (balanceMinor>0?localLink('/billing?view=charges#pago-wallet','Ver mis cargos pendientes'):'')+'</div>';
}

function renewalManagement(actor,company,{schedule,booked,plans,ongoing,blocked,account,outlook}) {
  const changes=[];
  if(schedule&&!schedule.stop_on){
    const end=dayLabel(inclusiveEnd(schedule.ends_before));
    const members=[...new Set(schedule.items.map(i=>serviceArea(i.service)))].filter(area=>area&&area!=='WALLET');
    const bundled=members.length>0;
    const scope=bundled?'<p>La baja se aplica a todo el paquete. Incluye Wallet y '+esc(members.map(area=>areas[area]).join(', '))+'.</p>':'';
    changes.push(disclosure('Cancelar renovación','<p>El período contratado de <strong>'+esc(schedule.name)+'</strong> termina el <strong>'+esc(end)+'</strong>. Si confirmas, será el último período.</p>'+
      scope+closingAmounts(account,outlook)+form('/plans/wallet/stop',actor,hidden('schedule',schedule.schedule_id)+hidden('intent','renewal')+hidden('until',schedule.ends_before)+
        consentCheck('confirm',bundled?'Confirmo que el paquete completo no se renovará.':'Confirmo que Wallet no se renovará al terminar este período.')+button('Confirmar cancelación','secondary'))));
  }else if(schedule?.stop_on&&!booked.length){
    const end=dayLabel(inclusiveEnd(schedule.stop_on));
    const offer=plans.find(p=>p.id===(schedule.source_plan_id||schedule.plan_id));
    const canReview=!blocked && !ongoing.length && offer && !offer.blockedNext && offer.price_minor!=null && schedule.stop_on===schedule.ends_before &&
      (!standard(offer)||Number.isSafeInteger(account?.branchCount)&&account.branchCount>0);
    const review=canReview?'<p>Puedes revisar el precio para continuar desde el '+esc(dayLabel(schedule.stop_on))+'. Tú decides si confirmas.</p>'+
      reviewOfferForm(actor,company,offer,'NEXT_MONTH','Revisar continuidad de '+offer.name,schedule):'';
    changes.push('<section class="wallet-next"><div class="wallet-mark">'+icon('calendar')+'</div><div><h3>Renovación desactivada</h3><p>Tu período de <strong>'+
      esc(schedule.name)+'</strong> termina el '+esc(end)+'.</p>'+review+disclosure('Ver saldo y próximo corte',closingAmounts(account,outlook))+'</div></section>');
  }
  for(const next of booked.filter(c=>c.schedule_id))changes.push(cancelFuture(actor,next));
  return changes.length?'<section id="wallet-changes" aria-label="Cambios de renovación">'+changes.join('')+'</section>':'';
}

function subscriptionSummary(actor,{current,booked,account,active,legacy,pending,error}) {
  const contract=current[0];
  const {today,cut:open,overdueMinor,hasOverdue:overdue,suspendedForDebt:late,restricted,review}=walletDues(account);
  const held=Boolean(open||overdue);
  if(!contract&&!booked.length&&!legacy&&!active&&!held&&!restricted&&!pending&&!account?.nextBranchCharge)return '';
  const dates=booked.map(c=>'<p><strong>'+esc(c.name)+'</strong> comienza el '+esc(dayLabel(c.starts_on))+'.</p>').join('');
  let title=contract?.name||(legacy?'Tu acuerdo de Wallet':booked.length?'Cambio programado':'Tu Wallet');
  let text='';
  let action='';
  if(restricted){
    title='Wallet en pausa';
    text='Consulta el estado de tu cuenta y el detalle de los movimientos.';
    action=localLink('/billing','Ver mi cuenta','btn');
  }else if(held){
    const notice=walletTransferNotice(review);
    title=late?'Wallet suspendida por pago pendiente':overdue?'Tienes un pago vencido de Wallet':notice?.title||'Tienes un pago de Wallet pendiente';
    text=notice?.description||'Consulta el cargo y su fecha límite en tu cuenta.';
    if(late)text=(notice?text+' ':'')+'Para reactivar las tarjetas de tus clientes, Lúmina debe registrar el pago del saldo vencido.';
    action=localLink(notice?.href||'/billing?view=charges#pago-wallet',notice?.action||'Ver pago pendiente','btn');
  }else if(error){
    text=contract?'Wallet está incluida en tu plan.':'';
  }else if(pending){
    text='Estamos actualizando el acceso y las fechas de tu suscripción.';
    action=localLink('/plans/wallet','Actualizar estado','btn');
  }else if(!active&&contract&&!error){
    text='Ya tienes un plan. Activa el acceso para usar tus tarjetas.';
    action=form('/plans/wallet/resume',actor,hidden('confirm','yes')+button('Activar mi Wallet'));
  }else if(active){
    text=contract?'Wallet está incluida en tu plan.':legacy?'Tu acuerdo anterior sigue vigente.':'Wallet está activa.';
    action=localLink('/wallet','Abrir Wallet','btn');
  }else if(legacy){
    text='Tu acuerdo anterior sigue disponible.';
    action=localLink('/plans/wallet/legacy','Ver mi acuerdo anterior','btn');
  }else if(booked.length)text='Tu selección está confirmada.';
  const facts=[];
  if(held){
    if(overdueMinor>0)facts.push(fact(late?'Saldo vencido para reactivar Wallet':'Saldo vencido de Wallet',displayAmount(overdueMinor)));
    if(open){
      if(!overdueMinor || overdueMinor!==open.remainingMinor)facts.push(fact(review?'Saldo del vencimiento':'Por pagar en este vencimiento',displayAmount(open.remainingMinor)));
      facts.push(fact(open.dueOn<today?'Venció el':open.dueOn===today?'Vence hoy':'Pagar hasta',dayLabel(open.dueOn)));
    }
  }else if(contract) {
    const price=contract.monthly_minor??contract.agreed_minor;
    if(price!=null){
      const count=standard(contract)?periodBranchCount(contract):1;
      const caption=standard(contract)&&count!==null?'Tarifa para '+branchesLabel(count):'Tarifa del período';
      facts.push(fact(caption,count===null?'Por confirmar':displayAmount(price*count)+' / '+interval(contract)));
    }
  }
  const nextCharge = !held && !restricted && !pending && !error
    ? upcomingWalletCharge(account?.nextWalletChargeOn, account?.nextBranchCharge, dayLabel) : '';
  return `<section class="wallet-hero${held?' wallet-payment':''}"><div><div class="wallet-symbol">${icon(held?'clock':'wallet')}</div><h2>${esc(title)}</h2>
    ${text?'<p>'+esc(text)+'</p>':''}${nextCharge}${dates}
    <div class="actions">${action}${held&&active&&!late&&!restricted&&!pending?localLink('/wallet','Abrir Wallet','btn secondary'):''}</div></div>
    ${facts.length?'<dl class="wallet-facts">'+facts.join('')+'</dl>':''}</section>`;
}

function dateCalendar(status) {
  const dates=walletDates(status);
  if(!dates.length)return '';
  return `<details class="wallet-date-list"><summary>${icon('calendar')} Fechas de mi Wallet</summary><ol>${dates.map(({day,title})=>`<li><time datetime="${esc(day)}">${esc(trialDate(day))}</time><span>${esc(title)}</span></li>`).join('')}</ol>
    <p>Guarda una copia en tu calendario. Si cambias de plan, consulta aquí las fechas vigentes.</p>
    <a href="/plans/wallet/calendar.ics" download="lumina-wallet.ics" class="btn secondary">Añadir a mi calendario</a></details>`;
}

export function walletCheckoutPage({actor,company,plans=[],contracts=[],orders={rows:[]},active,legacy=false,error='',selectionError='',filter='all',booked=[],account=null,pending=false,trial=null,status=null,outlook=null,pauseRevision=0}) {
  if(actor.businessBlocked)return walletStatusPanel(status,{detail:true})+'<div class="wallet-flow"><section class="wallet-next"><div class="wallet-mark">'+icon('wallet')+'</div><div><h2>Wallet en pausa</h2><p>El negocio tiene el acceso restringido. Puedes consultar sus cargos y pagos registrados.</p>'+localLink('/billing?view=charges','Ver cuenta y pagos','btn secondary')+'</div></section></div>';
  if(trial)return (error?'<p class="notice" role="alert">'+esc(error)+'</p>':'')+trialPage(actor,company,trial,pending,status,account,plans,booked,orders,pauseRevision);
  const current=contracts.filter(walletLine),schedule=current.find(c=>c.schedule_id);
  const ongoing=orders.rows.filter(o=>['REQUESTED','QUOTED','ACCEPTED'].includes(o.status)&&o.wallet);
  const existing=Boolean(current.length||booked.length||legacy);
  const {restricted,suspendedForDebt}=walletDues(account);
  const blocked=Boolean(pending || restricted || suspendedForDebt || error);
  const sections=[walletStatusPanel(status,{detail:true}),dateCalendar(status)];
  if(error&&pending&&status?.trial?.used&&!status.trial.enabled){
    const continuation=status.scheduledOn?esc(status.scheduledName||'Tu plan')+' sigue programado para el '+esc(dayLabel(status.scheduledOn))+'.':'Al terminar la prueba, Wallet seguirá en pausa.';
    sections.push('<p class="notice" role="status">Tu decisión está guardada. Estamos enviando la pausa a las tarjetas. '+continuation+'</p>');
  }
  if(selectionError)sections.push('<p class="notice" role="alert">'+esc(selectionError)+'</p>');
  sections.push(subscriptionSummary(actor,{current,booked,account,active,legacy,pending,error}));
  if(outlook)sections.push('<section class="wallet-next" aria-labelledby="wallet-outlook"><div class="wallet-mark">'+icon('calendar')+'</div><div><h3 id="wallet-outlook">Estimación de Wallet para el '+esc(dayLabel(outlook.cut))+'</h3>'+outlookDetail(outlook,{compact:true})+'<p>'+localLink(walletCutUrl(outlook.cut),'Consultar el corte de Wallet')+'</p></div></section>');
  if(error)sections.push('<p class="notice" role="alert">'+esc(error)+' '+localLink('/plans/wallet','Volver a consultar')+'</p>');
  sections.push(openSelections(ongoing),renewalManagement(actor,company,{schedule,booked,plans,ongoing,blocked,account,outlook}));
  if(!blocked)sections.push(catalogue(actor,company,plans,filter,{current,booked,legacy,branches:account?.branchCount},existing||ongoing.length));
  if(!existing&&!ongoing.length&&!blocked)sections.push(choiceForm(actor,'later','Ahora no','secondary'));
  const links=[];
  if(company.loyalty_tenant && (active||existing))links.push(localLink('/management/branches','Gestionar mis sucursales'));
  if(existing)links.push(localLink('/billing?view=charges','Cargos y pagos'));
  if(legacy&&(active||blocked))links.push(localLink('/plans/wallet/legacy','Ver mi acuerdo anterior'));
  links.push(localLink('/wallet/benefits','Qué incluye Wallet'),localLink('/plans?view=catalog','Agregar otro servicio'));
  return '<div class="wallet-flow">'+sections.join('')+'<nav class="wallet-links" aria-label="Más opciones">'+links.join('')+'</nav></div>';
}

export function walletReviewPage({actor,url,order,line,error,walletAvailable,walletScheduled,comparison=''}) {
  const annual=line.months===12, perBranch=standard(line);
  const count=perBranch?(line.branchCount||order.initial_branches||1):1;
  const price=line.unit_minor*line.units;
  const other=(line.wallet==='GIFT'?line.unit_minor:line.other_minor||0)*line.units;
  const total=(price-other)*count+other;
  const walletBill=firstPackageStatement(line.starts_on,price,other,count,line.ends_before,line.months);
  const firstTotal=walletBill.amount;
  const partial=walletBill.days<walletBill.monthDays;
  const today=localDay(),active=order.status==='ACTIVE',previouslyAccepted=order.status==='ACCEPTED',future=line.starts_on>today;
  const phase=scheduledOrderState(order,today);
  const historical=active && (phase==='ENDED' || (future?phase!=='SCHEDULED'&&!walletScheduled:!walletAvailable||!phase&&line.ends_before<=today));
  const base='/plans/orders/'+order.id;
  const identity=hidden('revision',order.revision)+hidden('source','wallet');
  const discard=form(url(base+'/cancel'),actor,identity+hidden('reason','El dueño decidió no contratar este plan.')+button('Descartar esta selección','secondary'),'wallet-decline');
  if(!active && !actor.businessBlocked && (line.starts_on<today || line.available===false)){
    const reason=line.starts_on<today?'La fecha de inicio del '+dayLabel(line.starts_on)+' ya pasó.':'Esta oferta ya se retiró del catálogo.';
    return '<div class="wallet-flow wallet-review">'+localLink('/plans/wallet','← Mi suscripción de Wallet')+
      '<section class="wallet-next"><div><h2>Revisa una nueva selección</h2><p><strong>'+esc(line.name)+'</strong></p><p>'+esc(reason)+
      ' Puedes descartar esta selección y elegir una oferta con las fechas y el precio vigentes.</p>'+discard+'</div></section></div>';
  }
  const title=historical?'Comprobante del plan':active?(future?'Tu cambio está programado':'Suscripción confirmada'):
    previouslyAccepted?'Tu plan ya está aceptado':'Confirma tu plan de Wallet';
  const rate=(annual?'Precio anual':'Precio mensual')+(perBranch&&count>1?' del negocio':'');
  const description=perBranch?branchesLabel(count)+' × '+displayAmount(line.unit_minor)+' por sucursal.':
    line.items.map(i=>i.service==='WALLET'?'Tarjetas de fidelización':i.quantity*line.units+' × '+serviceName(i.service)).join(' · ');
  const nextYear=annual&&partial?'<p>El cargo de '+money(total)+' por el primer año completo se registra el '+esc(dayLabel(nextCut(walletBill.cut)))+'.</p>':'';
  const breakdown=other>0&&walletBill.walletMinor>0?'<p>Wallet '+money(walletBill.walletMinor)+' y otros servicios '+money(walletBill.otherMinor)+'.</p>':
    other>0&&line.wallet==='GIFT'?'<p>Wallet es de cortesía. El importe corresponde a los demás servicios del paquete.</p>':'';
  const signedEstimate=Boolean(active && perBranch && order.after_trial);
  const billTitle=signedEstimate?'Estimación al confirmar el plan':'Primer cargo del plan';
  const bill=walletBill.cut&&firstTotal>0?'<section class="wallet-review-bill"><div><h3>'+billTitle+'</h3><p class="wallet-price">'+money(firstTotal)+'</p>'+
    (partial?'<p>Por '+walletBill.days+' de los '+walletBill.monthDays+' días del mes de inicio.</p>':'')+breakdown+nextYear+'</div>'+
    '<dl class="wallet-facts">'+fact('Se registra el',dayLabel(walletBill.cut))+fact('Pagar hasta el',dayLabel(walletBill.due))+'</dl></section>':
    '<section class="wallet-next"><div><h3>'+billTitle+'</h3><p>El primer período tiene un importe de '+money(0)+'.</p>'+nextYear+'</div></section>';
  const renewal=active?'Al confirmar elegiste una renovación '+(annual?'anual.':'mensual.')+' Puedes consultar su estado actual en Mi suscripción de Wallet.':
    'El plan se renueva cada '+(annual?'año':'mes')+'. '+(perBranch?'El total de cada renovación usa las sucursales registradas al empezar ese período. ':'')+'Puedes detener la renovación desde Mi suscripción de Wallet.';
  const conditions='<details class="disclosure"><summary>Leer las condiciones del plan</summary><div><p class="prewrap">'+esc(order.terms)+'</p></div></details>';
  const consent='Acepto los términos de uso y cobro de Wallet. '+
    (future?'Autorizo la activación automática el '+dayLabel(line.starts_on):'Autorizo la activación hoy')+
    ' por '+displayAmount(total)+(annual?' al año':' al mes')+' y la renovación '+(annual?'anual.':'mensual.');
  const cta=order.after_trial && future?'Confirmar para después de mi prueba':previouslyAccepted?'Completar la activación':order.start_when==='NEXT_MONTH'||future?'Confirmar para el próximo período':'Aceptar y activar Wallet';
  let action;
  if(active){
    const mayOpen=!historical&&!future&&walletAvailable&&!actor.businessBlocked;
    action=localLink(mayOpen?'/wallet':'/plans/wallet',mayOpen?'Abrir Wallet':'Ver mi suscripción','btn');
  }else if(actor.businessBlocked){
    action='<p>El negocio puede consultar la propuesta mientras el acceso está restringido.</p>';
  }else{
    action=form(url(base+'/accept'),actor,identity+(order.checkoutHash?hidden('offerHash',order.checkoutHash):'')+
      (previouslyAccepted?hidden('confirm','yes'):'<a href="/terms#wallet-plan" target="_blank" rel="noopener noreferrer">Leer los términos de uso y cobro</a>'+consentCheck('confirm',consent))+button(cta),'wallet-confirm')+
      discard;
  }
  return '<div class="wallet-flow wallet-review">'+localLink('/plans/wallet','← Mi suscripción de Wallet')+
    (error?'<p class="notice" role="alert">'+esc(error)+'</p>':'')+
    '<section class="wallet-hero"><div><div class="wallet-symbol">'+icon(active?'check':'wallet')+'</div><h2>'+title+'</h2><p class="wallet-review-name">'+esc(line.name)+'</p><p>'+esc(description)+'</p></div>'+
    '<dl class="wallet-facts">'+fact(rate,displayAmount(total))+fact('Inicio del plan',dayLabel(line.starts_on))+'</dl></section>'+
    (order.after_trial&&future&&!historical?'<section class="wallet-next"><div><h3>'+ (active?'Plan programado':'Al confirmar hoy pagas '+money(0))+'</h3><p>Wallet sigue gratis hasta el <strong>'+esc(dayLabel(inclusiveEnd(line.starts_on)))+'</strong>, inclusive. '+esc(line.name)+' empieza automáticamente el '+esc(dayLabel(line.starts_on))+'. Puedes cancelar la programación sin cargo antes de esa fecha en Mi suscripción de Wallet.</p></div></section>':'')+
    (historical?'<p>Estos importes y fechas corresponden al acuerdo original.</p>':'')+bill+
    (signedEstimate&&future&&!historical?'<p>Este cálculo usa las sucursales que tenías al confirmar. '+localLink('/plans/wallet#after-trial','Ver la estimación actual')+'</p>':'')+comparison+
    '<section class="wallet-acceptance" aria-labelledby="wallet-terms"><h3 id="wallet-terms">Renovación y cobro</h3><p class="wallet-renewal">'+esc(renewal)+' Los cargos aparecen en Cargos y pagos. No se realiza un débito bancario automático.'+
    (!active&&walletBill.walletMinor>0?' Si queda un saldo vencido de Wallet, las tarjetas se pausan a partir del día 16.':'')+'</p>'+conditions+action+'</section></div>';
}

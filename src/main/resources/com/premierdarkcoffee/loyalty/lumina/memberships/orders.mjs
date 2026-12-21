import { fixedPackagePrice } from '../campaigns/december-video.mjs';
import { offerAvailable } from './offers.mjs';
import { requestPhone } from '../shared/contact.mjs';
import { requireAgency, requireOwner } from '../access/accounts.mjs';
import { dateOnly, event, integer, isId, localDay, salePrice, priceFromInput, now, requireThat, text, uuid } from '../shared/domain.mjs';
import { addSchedule, applyDueServices, coveredThrough, periodEnd, queueServices, selectionStart, walletLine } from './calendar.mjs';
import { checkSelection } from './coverage.mjs';
import { dirtyCalendar, inTrial, standardFor, standardIds, trialMessage } from './trial.mjs';
import { getPlan, pendingTrialOrder, purchasePlan } from './billing.mjs';

export const walletCalendarTerms='El primer mes de Wallet es gratuito desde la primera activación del negocio. Para iniciar una prueba nueva, el dueño confirma el plan mensual, el anual o un paquete que incluya Wallet. Al aceptar los términos de uso y cobro, el dueño autoriza la activación automática del plan elegido al día siguiente del último día gratis y su renovación mensual o anual. Puede cancelar la programación sin cargo antes del inicio del plan. Sin plan confirmado, Wallet queda en pausa al terminar la prueba. No hay débito bancario automático. El cargo mensual se registra el día 1 por el mes terminado. Si empiezas a mitad de mes, pagas los días usados. La tarifa anual se registra una vez, al cierre de su primer mes completo. En planes por sucursal, antes de añadir un local el dueño acepta el importe proporcional desde su apertura hasta el fin del período. Se registra el día 1 del mes siguiente. Puedes pagar hasta el día 15 inclusive. Desde el 16, un saldo vencido de Wallet pausa el servicio y las tarjetas hasta registrar el pago.';
const commercial = (actor,company) => {
  requireThat(actor.kind==='AGENCY'||actor.kind==='OWNER'&&actor.company_id===company.id,'Tu acceso no incluye contrataciones.',403);
};
export const inclusiveEnd = end => new Date(Date.parse(end+'T12:00:00Z')-86400000).toISOString().slice(0,10);
const afterDay = day => new Date(Date.parse(day+'T12:00:00Z')+86400000).toISOString().slice(0,10);
export function monthlyEnd(start,anchor=start,months=1) {
  const [year,month]=start.split('-').map(Number),day=Number(anchor.slice(-2));
  return new Date(Date.UTC(year,month-1+months,Math.min(day,new Date(Date.UTC(year,month+months,0)).getUTCDate()))).toISOString().slice(0,10);
}
export function orderTotals(lines,branches=1) {
  const totals={MONTHLY:{amount:0,pending:0},ANNUAL:{amount:0,pending:0},ONE_OFF:{amount:0,pending:0}};
  for(const line of lines) {
    const quantity=line.units*(standardIds.includes(line.plan_id)?branches:1);
    if(line.items && walletLine(line) && line.unit_minor!==null)requireThat(line.unit_minor*quantity<=1_000_000_000,'El importe supera el máximo de un cargo de Wallet.');
    if(line.unit_minor===null)totals[line.months===12?'ANNUAL':line.term].pending++;
    else totals[line.months===12?'ANNUAL':line.term].amount+=line.unit_minor*quantity;
  }
  requireThat(Object.values(totals).every(t=>Number.isSafeInteger(t.amount)&&t.amount<=10_000_000_000),'La combinación excede el importe permitido.');
  return totals;
}
// A signed order remains historical evidence after a scheduled plan is stopped.
const orderSource=`SELECT o.*,b.name AS company_name,s.starts_on AS scheduled_start,s.ends_before AS scheduled_end
  FROM package_orders o JOIN companies b ON b.id=o.company_id
  LEFT JOIN wallet_schedules s ON o.after_trial=1 AND s.company_id=o.company_id AND s.id=(
    SELECT c.id FROM package_order_lines l JOIN contracts c ON c.order_line_id=l.id AND c.company_id=l.company_id
    WHERE l.order_id=o.id AND l.company_id=o.company_id AND c.schedule_id=c.id LIMIT 1)`;

export function scheduledOrderState(order,today=localDay()){
  if(order.status!=='ACTIVE' || !order.after_trial || !order.scheduled_start)return null;
  if(order.scheduled_end===order.scheduled_start)return 'CANCELLED_BEFORE_START';
  if(order.scheduled_start>today)return 'SCHEDULED';
  if(order.scheduled_end && order.scheduled_end<=today)return 'ENDED';
  return 'IN_EFFECT';
}

export function getOrder(db,actor,company,id) {
  commercial(actor,company);
  const order=db.get(orderSource+' WHERE o.company_id=? AND o.id=?',company.id,id||'');
  requireThat(order,'Contratación no encontrada.',404);
  const lines=db.all('SELECT * FROM package_order_lines WHERE company_id=? AND order_id=? ORDER BY term,name,id',company.id,id)
    .map(line=>{const plan=getPlan(db,line.source_plan_id||line.plan_id);return {...line,items:JSON.parse(line.items_json),months:plan.months,other_minor:line.quoted_other_minor,campaign:plan.campaign,campaign_available:offerAvailable(plan)};});
  return {...order,lines,totals:orderTotals(lines,order.initial_branches)};
}
export function ordersFor(db,actor,company,page=0,archive=false) {
  requireThat(actor.kind!=='COLLABORATOR','Tu acceso no incluye contrataciones.',403);
  if(company)commercial(actor,company);else requireAgency(actor);
  const rows=db.all(`${orderSource}
    WHERE o.trial_archive=? AND (? IS NULL OR o.company_id=?) ORDER BY o.created_at DESC,o.id DESC LIMIT 21 OFFSET ?`,Number(archive),company?.id||null,company?.id||null,page*20);
  return {rows:rows.slice(0,20),more:rows.length>20,page,archive};
}
function renewable(db,company,id) {
  const contract=db.get(`SELECT c.*,p.name,p.term,p.wallet FROM contracts c JOIN plans p ON p.id=c.plan_id
    WHERE c.id=? AND c.company_id=?`,id||'',company.id);
  requireThat(contract&&!contract.cancelled_at&&contract.term==='MONTHLY','Este acuerdo no admite renovación.',409);
  requireThat(contract.ends_before>=localDay(),'Este período ya terminó. Selecciona una nueva contratación con fechas actuales.',409);
  requireThat(!contract.schedule_id,'Esta suscripción se renueva automáticamente. Puedes cambiar de plan desde Mi suscripción.',409);
  requireThat(!db.get('SELECT id FROM contracts WHERE renewal_of=?',id),'Ya existe el siguiente período.',409);
  return contract;
}
function continuationStart(db,company,data,selections,walletNotBefore) {
  const day=localDay();
  const period=db.get(`SELECT c.ends_before,coalesce(l.source_plan_id,s.source_plan_id,c.plan_id) AS offer
    FROM contracts c JOIN wallet_schedule_offers s ON s.id=c.schedule_id AND s.company_id=c.company_id
    LEFT JOIN package_order_lines l ON l.id=c.order_line_id AND l.company_id=c.company_id
    WHERE c.company_id=? AND c.id=? AND c.cancelled_at IS NULL AND c.starts_on<=? AND c.ends_before>?
      AND s.consent_on IS NOT NULL AND s.ends_before=c.ends_before`,company.id,data.continuation_period||'',day,day);
  const item=selections[0];
  const message='Las condiciones para continuar cambiaron. Revisa el plan y sus fechas antes de elegir.';
  requireThat(period && period.ends_before===data.continue_on && data.start_when==='NEXT_MONTH' && !data.renewal &&
    selections.length===1 && item.units===1 && item.plan.id===period.offer,message,409);
  const start=selectionStart(db,{company_id:company.id,start_when:'NEXT_MONTH',wallet_not_before:walletNotBefore},item.plan,day);
  requireThat(start===period.ends_before,message,409);
  return start;
}
export function submitOrder(db,actor,company,data,walletNotBefore=null) {
  requireOwner(actor);commercial(actor,company);
  requireThat(isId(data.key),'Vuelve a abrir el catálogo antes de enviar.',400);
  const afterTrial=data.start_when==='AFTER_TRIAL';
  const startWhen=afterTrial?'TODAY':data.start_when||'TODAY';
  requireThat(['TODAY','NEXT_MONTH'].includes(startWhen),'Elige cuándo deben empezar los servicios.');
  const notes=text(data.notes||'','indicaciones',0,2000);
  return db.transaction(()=>{
    const replay=db.get('SELECT id FROM package_orders WHERE company_id=? AND submission_key=?',company.id,data.key);
    if(replay) {
      const saved=getOrder(db,actor,company,replay.id);
      const requested=Object.entries(data).filter(([key,value])=>key.startsWith('qty_')&&Number(value)>0);
      const sameOffer=([key,qty])=>{
        const id=key.slice(4);
        return saved.lines.some(line=>{
          if(line.units!==Number(qty))return false;
          if(line.source_plan_id)return line.source_plan_id===id;
          // Selections made before the source offer was recorded used billing IDs.
          return line.plan_id===id || standardFor(getPlan(db,id))?.id===line.plan_id ||
            db.get('SELECT source_id FROM wallet_trial_variants WHERE plan_id=?',line.plan_id)?.source_id===id;
        });
      };
      const same=data.renewal?saved.lines.length===1 && saved.lines[0].renewal_of===data.renewal:
        requested.length===saved.lines.length && requested.every(sameOffer);
      requireThat(same && saved.start_when===startWhen && Boolean(saved.after_trial)===afterTrial,'Esta selección ya se envió con otros servicios o fechas. Abre el catálogo para iniciar una nueva.',409);
      return saved.id;
    }
    const phone=requestPhone(data,company);
    let selections=[];
    if(data.renewal) {
      const previous=renewable(db,company,data.renewal);
      requireThat(!db.get(`SELECT l.id FROM package_order_lines l JOIN package_orders o ON o.id=l.order_id
        WHERE l.renewal_of=? AND o.status<>'CANCELLED'`,previous.id),'Ya solicitaste renovar este período.',409);
      const oldPlan=getPlan(db,previous.plan_id);
      const plan=oldPlan.campaign?getPlan(db,oldPlan.campaign.base_plan_id):oldPlan;
      requireThat(!oldPlan.campaign||offerAvailable(plan),'La tarifa habitual ya no está publicada. Elige una oferta del catálogo.',409);
      selections=[{plan,units:previous.units,previous,regularRenewal:Boolean(oldPlan.campaign)}];
    } else {
      for(const [key,value] of Object.entries(data).filter(([key])=>key.startsWith('qty_'))) {
        const units=integer(value,'cantidad de paquetes',{min:0,max:10});
        if(!units)continue;
        const plan=getPlan(db,key.slice(4));
        requireThat(!db.get('SELECT 1 FROM wallet_trial_variants WHERE plan_id=?',plan.id),'Elige una oferta vigente del catálogo.',409);
        requireThat(offerAvailable(plan),'Una oferta fue retirada o la promoción terminó. Actualiza el catálogo.',409);
        selections.push({plan,units});
      }
    }
    requireThat(selections.length>0&&selections.length<=30,'Selecciona entre 1 y 30 ofertas. Puedes combinarlas libremente.');
    const continueOn=data.continuation_period!==undefined || data.continue_on!==undefined
      ? continuationStart(db,company,data,selections,walletNotBefore) : null;
    if(afterTrial){
      requireThat(inTrial(db,company.id),'La prueba ya terminó. Revisa los planes disponibles para empezar hoy.',409);
      requireThat(!data.renewal && selections.length===1 && selections[0].units===1 && selections[0].plan.term==='MONTHLY' && walletLine(selections[0].plan),
        'Elige un paquete mensual o anual que incluya Wallet para después de tu prueba.',409);
      const pending=pendingTrialOrder(db,company.id);
      if(pending && pending.source_plan_id===selections[0].plan.id && pending.notes===notes && pending.contact_phone===phone)return pending.id;
    }
    const id=uuid();
    db.run(`INSERT INTO package_orders(id,company_id,submitted_by,submission_key,status,notes,created_at,contact_phone,start_when,wallet_not_before,after_trial)
      VALUES(?,?,?,?,'REQUESTED',?,?,?,?,?,?)`,id,company.id,actor.id,data.key,notes,now(),phone,startWhen,walletNotBefore,Number(afterTrial));
    const storedPlans=new Set();
    for(const {plan:source,units,previous,regularRenewal} of selections) {
      const plan=purchasePlan(db,source,company.id,afterTrial);
      requireThat(!storedPlans.has(plan.id),'La selección incluye la misma modalidad de Wallet más de una vez.',409);
      storedPlans.add(plan.id);
      const baseline=previous&&!regularRenewal&&source.id===plan.id?salePrice(previous.agreed_minor/previous.units):plan.price_minor;
      const price=fixedPackagePrice(plan)??baseline;
      requireThat(price===null||Number.isSafeInteger(price),'Revisa el precio unitario del acuerdo.');
      db.run(`INSERT INTO package_order_lines(id,company_id,order_id,plan_id,name,term,wallet,units,items_json,catalog_minor,unit_minor,renewal_of,quoted_other_minor,source_plan_id,starts_on)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,uuid(),company.id,id,plan.id,plan.name,plan.term,plan.wallet,units,JSON.stringify(plan.items),baseline,price,previous?.id||null,plan.other_minor??null,source.id,continueOn);
    }
    const saved=getOrder(db,actor,company,id);
    checkSelection(db,saved,saved.lines);
    event(db,actor,company.id,'ORDER',id,'COMBINACIÓN_SOLICITADA',notes);
    return id;
  });
}
const checkVersion = (db,order,data) => {
  requireThat(!order.trial_archive,'Esta solicitud pertenece al historial de la prueba gratuita.',409);
  if(!order.after_trial && inTrial(db,order.company_id) && order.lines.some(walletLine))requireThat(false,trialMessage,409);
  return requireThat(order.revision===integer(data.revision,'versión',{min:1}),
  'La propuesta cambió. Revisa la versión actual antes de continuar.',409);
};
export function offerOrder(db,actor,company,id,data) {
  requireAgency(actor);
  return db.transaction(()=>{
    const order=getOrder(db,actor,company,id);checkVersion(db,order,data);
    requireThat(['REQUESTED','QUOTED'].includes(order.status),'La propuesta ya fue aceptada o cerrada.',409);
    const quotedTerms=text(data.terms,'alcance y condiciones',5,4000);
    const terms=order.lines.some(l=>walletLine(l)&&l.term==='MONTHLY')?quotedTerms+'\n'+walletCalendarTerms:quotedTerms;
    const lines=order.lines.map(line=>{
      requireThat(!line.campaign,'Esta oferta ya está retirada. Elige un servicio del catálogo.',409);
      const previous=line.renewal_of?renewable(db,company,line.renewal_of):null;
      const starts=order.after_trial?selectionStart(db,order,line):previous?.ends_before||dateOnly(data['start_'+line.id],'fecha de inicio');
      requireThat(starts>=localDay() && (order.start_when!=='NEXT_MONTH'||starts>=selectionStart(db,order,line)),'Revisa la fecha de inicio solicitada por el negocio.');
      if(order.after_trial && data['start_'+line.id])requireThat(data['start_'+line.id]===starts,'El inicio se calcula a partir de la fecha de tu prueba.',409);
      const end=line.term==='MONTHLY'?(walletLine(line)?periodEnd(starts,line.months):monthlyEnd(starts,previous?.renewal_anchor||previous?.starts_on||starts,line.months)):
        afterDay(dateOnly(data['end_'+line.id],'último día del trabajo puntual'));
      requireThat(end>starts,'El último día debe ser igual o posterior al inicio.');
      const fixedAmount=fixedPackagePrice(line);
      const supplied=data['price_'+line.id];
      const amount=fixedAmount??priceFromInput(supplied);
      requireThat(!standardIds.includes(line.plan_id)||amount===line.catalog_minor,'La tarifa de Wallet por sucursal es fija.',409);
      requireThat(!line.other_minor || line.other_minor<=amount,'El importe total debe cubrir los otros servicios incluidos.');
      return {...line,starts_on:starts,ends_before:end,unit_minor:amount};
    });
    orderTotals(lines);
    checkSelection(db,order,lines);
    for(const line of lines)db.run('UPDATE package_order_lines SET unit_minor=?,starts_on=?,ends_before=? WHERE id=?',line.unit_minor,line.starts_on,line.ends_before,line.id);
    db.run("UPDATE package_orders SET status='QUOTED',terms=?,revision=revision+1 WHERE id=?",terms,id);
    event(db,actor,company.id,'ORDER',id,'PROPUESTA_PREPARADA',JSON.stringify({revision:order.revision+1,terms,lines:lines.map(l=>({id:l.id,price:l.unit_minor,units:l.units,start:l.starts_on,end:l.ends_before}))}));
  });
}
export function acceptOrder(db,actor,company,id,data) {
  requireOwner(actor);
  return db.transaction(()=>{
    const order=getOrder(db,actor,company,id);checkVersion(db,order,data);
    if(['ACCEPTED','ACTIVE'].includes(order.status))return;
    requireThat(order.status==='QUOTED','La agencia debe preparar la propuesta primero.',409);
    requireThat(data.confirm==='yes','Confirma los importes, fechas y condiciones.');
    for(const line of order.lines){
      requireThat(!line.campaign,'Esta oferta ya está retirada. Elige un servicio del catálogo.',409);
      const rate=fixedPackagePrice(line);
      requireThat(rate===null || rate===line.unit_minor,'La tarifa cambió. Pide a Lúmina que actualice la propuesta antes de aceptarla.',409);
    }
    requireThat(order.lines.every(l=>l.starts_on>=localDay()),'Las fechas vencieron. Solicita a Lúmina una propuesta actualizada.',409);
    checkSelection(db,order,order.lines);
    db.run("UPDATE package_orders SET status='ACCEPTED',accepted_at=?,rolling_wallet=? WHERE id=?",now(),Number(order.lines.some(walletLine)),id);
    event(db,actor,company.id,'ORDER',id,'PROPUESTA_ACEPTADA','Versión '+order.revision);
  });
}
export function activateOrder(db,actor,company,id,data) {
  requireAgency(actor);
  requireThat(company.approved,'Verifica el negocio antes de activar los servicios.',409);
  return activateAccepted(db,actor,company,id,data);
}
export function activateCatalogOrder(db,actor,company,id,data) {
  requireOwner(actor);
  const order=getOrder(db,actor,company,id);
  requireThat(order.lines.some(walletLine)||order.start_when==='NEXT_MONTH'&&order.lines.every(l=>l.term==='MONTHLY'&&l.unit_minor!==null),'Revisa las condiciones de contratación.',409);
  return activateAccepted(db,actor,company,id,data);
}
function activateAccepted(db,actor,company,id,data) {
  return db.transaction(()=>{
    const order=getOrder(db,actor,company,id);checkVersion(db,order,data);
    if(order.status==='ACTIVE')return;
    requireThat(order.status==='ACCEPTED','El dueño debe aceptar esta propuesta antes de activarla.',409);
    requireThat(order.lines.every(l=>l.starts_on>=localDay()),'Las fechas vencieron. Cierra esta propuesta y prepara una nueva.',409);
    checkSelection(db,order,order.lines);
    for(const line of order.lines) {
      const previous=line.renewal_of?renewable(db,company,line.renewal_of):null;
      const contract=uuid();
      db.run(`INSERT INTO contracts(id,company_id,plan_id,agreed_minor,starts_on,ends_before,created_at,units,order_line_id,renewal_of,renewal_anchor)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`,contract,company.id,line.plan_id,line.unit_minor*line.units,line.starts_on,line.ends_before,now(),line.units,line.id,line.renewal_of,
        line.term==='MONTHLY'?(previous?.renewal_anchor||previous?.starts_on||line.starts_on):null);
      queueServices(db,contract,line.starts_on);
      if(walletLine(line)&&line.starts_on>localDay()&&line.starts_on<=coveredThrough(db,company.id,localDay()))db.run("INSERT INTO company_services VALUES(?,'WALLET','ACTIVE',?,?) ON CONFLICT(company_id,service) DO UPDATE SET status='ACTIVE'",company.id,actor.id,now());
      if(walletLine(line) && line.term==='MONTHLY')addSchedule(db,actor,company,contract,line,order);
      else if(walletLine(line))dirtyCalendar(db,company.id);
      event(db,actor,company.id,'CONTRACT',contract,'PAQUETE_ACTIVADO',line.name+' · '+line.units+' unidad(es)');
    }
    applyDueServices(db);
    db.run("UPDATE package_orders SET status='ACTIVE',activated_at=? WHERE id=?",now(),id);
    event(db,actor,company.id,'ORDER',id,'COMBINACIÓN_ACTIVADA','Versión '+order.revision);
  });
}
export function cancelOrder(db,actor,company,id,data) {
  commercial(actor,company);
  return db.transaction(()=>{
    const order=getOrder(db,actor,company,id);checkVersion(db,order,data);
    if(order.status==='CANCELLED')return;
    requireThat(order.status!=='ACTIVE','Gestiona cada acuerdo activo por separado.',409);
    const reason=text(data.reason,'motivo',5,500);
    db.run("UPDATE package_orders SET status='CANCELLED' WHERE id=?",id);
    event(db,actor,company.id,'ORDER',id,'PROPUESTA_CANCELADA',reason);
  });
}

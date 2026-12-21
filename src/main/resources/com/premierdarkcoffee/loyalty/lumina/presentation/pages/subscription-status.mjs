import { trialDate } from '../../memberships/trial.mjs';
import { displayAmount, esc, localLink } from './components.mjs';
import { icon } from './icons.mjs';
import { trialDeadline, walletTransferNotice } from './wallet-reminders.mjs';

const titles = {
  TRIAL_AVAILABLE:'Tu primer mes de Wallet es gratis', TRIAL_ACTIVE:'Prueba gratuita activa', TRIAL_PAUSED:'Tu prueba de Wallet está en pausa',
  TRIAL_ENDED:'Tu prueba gratuita terminó', ACTIVE:'Suscripción activa', ENDING:'Suscripción vigente hasta su fecha de fin',
  ACCESS_PAUSED:'Plan contratado · acceso en pausa', ENDED:'Suscripción finalizada', INACTIVE:'Sin suscripción activa',
  SCHEDULED:'Activación programada', SYNCING:'Activación o cambio en proceso', UNVERIFIED:'Estado de Wallet por confirmar',
  RESTRICTED:'Acceso a Wallet restringido', PAYMENT_DUE:'Pago pendiente', OVERDUE:'Pago vencido', SUSPENDED_DEBT:'Wallet suspendida por pago vencido',
  BUSINESS_BLOCKED:'Wallet en pausa por el estado del negocio',
};
const dateFields = [
  ['startedOn','Activación'],['lastDay','Último día de acceso'],['renewsOn','Próxima renovación'],
  ['scheduledOn','Próxima activación'],['chargeOn','Próximo cargo'],['dueOn','Fecha límite de pago'],
];
function scheduledTariff(rate) {
  const unit=displayAmount(rate.minor);
  const label=rate.once?'Pago único programado':rate.months===12?'Tarifa anual programada':'Tarifa mensual programada';
  if(!rate.perBranch)return {label,value:unit+' por el paquete'};
  const {branches}=rate;
  if(!branches || !Number.isSafeInteger(rate.minor*branches))return {label,value:unit+' por sucursal · Total por confirmar'};
  if(branches===1)return {label,value:unit+' para 1 sucursal'};
  return {label,value:displayAmount(rate.minor*branches)+' estimados para '+branches+' sucursales ('+unit+' por sucursal)'};
}

export function walletStatusView(status) {
  const k=status.key;
  if(k==='DEFERRED')return {key:k,companyId:status.companyId,title:'Mi suscripción',plan:'',facts:[],
    note:'',action:'Consultar Wallet',href:'/plans/wallet',attention:false};
  const isTrial=k.startsWith('TRIAL_')||!!status.trial?.used;
  const changing=k==='ENDING' && !!status.scheduledOn;
  let lastDayLabel='Último día de acceso';
  if(isTrial)lastDayLabel='Último día gratis';
  else if(changing)lastDayLabel='Último día del plan actual';
  else if(['PAYMENT_DUE','OVERDUE','SUSPENDED_DEBT','ACCESS_PAUSED'].includes(k))lastDayLabel='Último día contratado';
  const deadline=(k==='TRIAL_ACTIVE' || k==='TRIAL_PAUSED') && trialDeadline(status.today,status.trial);
  const facts=dateFields.filter(([key])=>status[key]).map(([key,label])=>({
    label:key==='lastDay'?lastDayLabel:key==='scheduledOn'&&status.scheduledName?'Inicio de '+status.scheduledName:
      key==='dueOn' && ['OVERDUE','SUSPENDED_DEBT'].includes(k) && status.dueOn<status.today?'Vencimiento pendiente más antiguo':label,
    value:trialDate(status[key]),day:status[key],
  }));
  if(status.rate){
    const {minor,months,perBranch,branches,once}=status.rate,period=months===12?'año':'mes';
    const price=amount=>displayAmount(amount)+(once?'':' / '+period);
    facts.push({label:perBranch?'Tarifa por sucursal':once?'Pago único del plan':'Tarifa del plan',value:price(minor)});
    if(perBranch && !once && status.renewsOn && branches && Number.isSafeInteger(minor*branches)){
      facts.push({label:'Renovación estimada con '+branches+(branches===1?' sucursal':' sucursales'),value:price(minor*branches)});
    }
  }
  if(status.scheduledOn && status.scheduledRate)facts.push(scheduledTariff(status.scheduledRate));
  let action=changing?'Ver cambio de plan':'Mi suscripción', href='/plans/wallet', note='', title=titles[k];
  if(k==='TRIAL_AVAILABLE'){action='Probar Wallet gratis';note='Elige mensual o anual. Al terminar el mes gratis se activa automáticamente el plan que aceptes.';}
  if(k==='TRIAL_PAUSED'){
    action='Ver mi prueba';
    note='Puedes reanudar la prueba. Si termina sin un plan, Wallet seguirá en pausa.';
  }
  if(k==='TRIAL_ACTIVE')note='Al terminar la prueba, Wallet quedará en pausa si aún no has elegido un plan.';
  if(isTrial && status.scheduledOn){
    const date=trialDate(status.scheduledOn);
    note=k==='TRIAL_PAUSED'?'Las tarjetas volverán a activarse automáticamente el '+date+' con '+(status.scheduledName||'tu plan')+'.':
      'Tu plan está confirmado. Empezará automáticamente el '+date+'.';
    action='Ver mi plan programado';
  }
  if(deadline){
    note=deadline+' '+note;
    if(!status.scheduledOn)action='Ver mi prueba y precios';
  }
  if(k==='ENDING' && status.renewalStopped && !status.renewsOn && !status.scheduledOn){
    note='La renovación está desactivada. El período contratado conserva su fecha de fin.';
    action='Gestionar mi plan';
  }
  if(k==='TRIAL_ENDED'||k==='ENDED'||k==='INACTIVE')action='Ver planes de Wallet';
  if(k==='SUSPENDED_DEBT'||k==='OVERDUE'||k==='PAYMENT_DUE'){
    action='Ver pago de Wallet';href='/billing?view=charges#pago-wallet';
    const review=walletTransferNotice(status.paymentReview);
    const label=k!=='PAYMENT_DUE'?'Saldo vencido':review?'Saldo del vencimiento':'Por pagar';
    if(status.dueMinor!=null)facts.unshift({label,value:displayAmount(status.dueMinor)});
    if(k==='PAYMENT_DUE' && status.dueOn===status.today)note='Tu pago de Wallet vence hoy.';
    if(review){
      href=review.href;action=review.action;note=review.description;
      if(k==='PAYMENT_DUE' && review.title)title=review.title;
      if(k==='PAYMENT_DUE' && status.dueOn===status.today)note+=' El cargo vence hoy.';
      if(k==='SUSPENDED_DEBT')note+=' Las tarjetas se reactivan cuando Lúmina registre los pagos vencidos.';
    }
  }
  if(k==='UNVERIFIED')note='No pudimos consultar el estado actual. Puedes volver a intentarlo.';
  if(k==='BUSINESS_BLOCKED')note='Consulta el estado de tu negocio en Cargos y pagos.';
  if(k==='BUSINESS_BLOCKED'||k==='RESTRICTED'){action='Cargos y pagos';href='/billing';}
  if(changing)title='Cambio de plan programado';
  if(k==='ACCESS_PAUSED' && isTrial)title=titles.TRIAL_PAUSED;
  return {key:k,companyId:status.companyId,title,plan:status.planName||'',facts,note,action,href,attention:status.attention||Boolean(deadline),canOpen:status.canOpen};
}
// Keep the current task first. Payment or access problems stay visible.
export function journeyNotices({body,status,promotion,below,overview}) {
  const panel=walletStatusPanel(status,{trialCard:overview});
  if(below)return body+panel+promotion;
  const info=status&&walletStatusView(status);
  const important=info?.attention?panel:'';
  const extra=(important?'':panel)+promotion;
  if(!extra)return important+body;
  const labels=[
    info&&!important?`<span>${icon('wallet')}<span data-plan-summary>${esc(info.title.includes('Wallet')?info.title:'Wallet · '+info.title)}</span></span>`:'',
    promotion?`<span>${icon('social')}Videos a $10</span>`:''
  ].join('');
  const details=`<details class="journey-info"><summary>${labels}</summary><div>${extra}</div></details>`;
  return important+(overview?details+body:body+details);
}

export function walletStatusPanel(status,{admin=false,detail=false,trialCard=false,workspace=false}={}) {
  if(!status)return '';
  const v=walletStatusView(status);
  const facts=v.facts.map(f=>`<div><dt>${esc(f.label)}</dt><dd>${f.day?'<time datetime="'+esc(f.day)+'">'+esc(f.value)+'</time>':esc(f.value)}</dd></div>`).join('');
  const css='wallet-status'+(trialCard&&v.key.startsWith('TRIAL_')&&v.key!=='TRIAL_ENDED'?' trial-invitation':'');
  const link=admin||detail?'':localLink(v.href,v.action,workspace?'wallet-status-action wallet-plan-link':'wallet-status-action');
  return `<section class="${css}" data-wallet-status="${esc(v.key)}" data-attention="${v.attention}" data-wallet-company="${esc(v.companyId)}" aria-label="Suscripción de Wallet">
    <span class="wallet-status-icon" aria-hidden="true">${icon('wallet')}</span><div class="wallet-status-copy">
    <h2><span class="wallet-status-label">Wallet</span><span data-wallet-title aria-live="polite">${esc(v.title)}</span></h2>
    <p class="wallet-status-plan"${v.plan?'':' hidden'}>${esc(v.plan)}</p><dl>${facts}</dl>
    <p class="wallet-status-note"${v.note?'':' hidden'}>${esc(v.note)}</p></div>${link}</section>
    ${admin||detail?'':'<script defer src="/assets/wallet-status.js"></script>'}`;
}

import { paidFrom, paidWallet, trialChoice, trialDate } from '../../memberships/trial.mjs';
import { walletDues } from '../../memberships/wallet-balance.mjs';
import { localDay } from '../../shared/domain.mjs';
import { displayAmount } from './components.mjs';

const date = new Intl.DateTimeFormat('es-EC', {day:'numeric', month:'long', timeZone:'UTC'});
export function trialEnding(day,endsBefore) {
  if(!endsBefore || day>=endsBefore)return false;
  return Date.parse(endsBefore)-Date.parse(day)<=7*86400000;
}
export function trialDeadline(day,trial) {
  if(!trial?.lastDay || !trialEnding(day,trial.endsBefore))return '';
  const days=(Date.parse(trial.lastDay)-Date.parse(day))/86400000;
  if(days===0)return 'Hoy es el último día de tu prueba.';
  return days===1?'Tu prueba termina mañana.':'Tu prueba termina en '+days+' días.';
}

// Only a business that used the trial and has never made its next choice needs the invitation.
export function walletHomeEntry(db, company, day = localDay()) {
  const choice = trialChoice(db, company.id, day);
  if (choice.available) return {trial:choice.enabled, counterAvailable:choice.enabled, trialEnding:choice.enabled && trialEnding(day,choice.endsBefore), lastDay:choice.lastDay};
  const chosePlan = db.get(`SELECT 1 FROM wallet_choices WHERE company_id=? AND legacy_until IS NOT NULL
    UNION ALL SELECT 1 FROM wallet_schedules WHERE company_id=? AND consent_on IS NOT NULL AND (ends_before IS NULL OR starts_on<ends_before)
    UNION ALL SELECT 1 FROM package_orders o JOIN package_order_lines l ON l.order_id=o.id
    WHERE o.company_id=? AND o.after_trial=0 AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?) AND l.wallet<>'NONE' LIMIT 1`,
    company.id, company.id, company.id, paidFrom);
  return {choosePlan:choice.participated && !choice.declined && !chosePlan, counterAvailable:paidWallet(db,company.id,day),
    checkPayment:Boolean(company.loyalty_tenant && chosePlan)};
}

export function walletTransferNotice(review) {
  if(!review)return null;
  const amount=displayAmount(review.pending);
  if(review.available)return {description:amount+' en revisión. Quedan '+displayAmount(review.available)+' por informar para este vencimiento.',
    href:'/billing?view=charges#pago-wallet',action:'Ver el saldo del vencimiento'};
  const description='Ya informaste '+amount+' para este vencimiento. Lúmina está verificando el ingreso.';
  if(review.coversBalance)return {title:'Transferencia de Wallet en revisión',description,href:'/billing/transfers',action:'Ver mis transferencias'};
  if(review.otherCharges)return {description:description+' Hay otros cargos de Wallet.',href:'/billing?view=charges#mis-cargos',action:'Ver mis otros cargos'};
  return {description,href:'/billing?view=charges#pago-wallet',action:'Consultar mis cargos'};
}

export function walletPaymentReminder(account) {
  if (!account) return null;
  const {today,cut,overdueMinor,hasOverdue,suspendedForDebt,restricted,inactive,review}=walletDues(account);
  if(restricted)return {type:'suspended',title:'Revisa el acceso a Wallet',
    description:'Wallet está suspendida. Consulta tu cuenta para conocer el estado del negocio.',href:'/billing',action:'Revisar mi cuenta'};
  if(!cut && !hasOverdue)return inactive?{type:'inactive',title:'Wallet está en pausa',
    description:'Puedes consultar tus planes y elegir cuándo volver.',href:'/plans/wallet',action:'Ver mi suscripción'}:null;
  const when=cut?.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(cut.dueOn) ? date.format(new Date(cut.dueOn+'T12:00:00Z')) : '';
  let type='payment', title='Tienes un pago de Wallet pendiente';
  let detail=cut?.remainingMinor>0?'Quedan '+displayAmount(cut.remainingMinor)+' por pagar. ':'';
  if(hasOverdue){
    type=suspendedForDebt?'overdue':'late';
    title=suspendedForDebt?'Wallet suspendida por falta de pago':'Tienes un pago vencido de Wallet';
    detail=overdueMinor>0?'Saldo vencido de Wallet: '+displayAmount(overdueMinor)+'. ':'Hay pagos vencidos de Wallet. ';
    detail+=suspendedForDebt?'Las tarjetas volverán a estar disponibles cuando Lúmina registre los pagos vencidos.':'Revisa los cargos y los pagos registrados.';
  }else if(when){
    if(cut.dueOn===today)title='Tu pago de Wallet vence hoy';
    detail+=(cut.dueOn===today?'Vence hoy, ':'Paga hasta el ')+when+'.';
  }
  const notice=walletTransferNotice(review);
  if(notice){
    if(hasOverdue)return {type,title,description:detail.trim()+' '+notice.description,href:notice.href,action:notice.action};
    return {type,title:notice.title||title,description:notice.description+(when?' Vencimiento del cargo el '+when+'.':''),
      href:notice.href,action:notice.action};
  }
  return {type,title,description:detail.trim(),href:'/billing?view=charges#pago-wallet',action:'Revisar pago'};
}

export function walletTrialReminder(trial, day=localDay(), scheduledName=null) {
  const title=(trial?.enabled||scheduledName)&&trialDeadline(day,trial);
  if(!title)return null;
  if(scheduledName)return {type:'trial',title,description:'Tu plan '+scheduledName+' empieza automáticamente el '+trialDate(trial.endsBefore)+'.'+
    (trial.enabled?'':' Las tarjetas volverán a activarse ese día.'),href:'/plans/wallet',action:'Ver mi plan programado'};
  return {type:'trial',title,description:'Puedes elegir un plan mensual o anual desde hoy. Wallet sigue gratis hasta el último día de la prueba.',href:'/plans/wallet',action:'Ver mi prueba'};
}

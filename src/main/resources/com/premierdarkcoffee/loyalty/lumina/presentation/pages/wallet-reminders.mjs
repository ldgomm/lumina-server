import { trialDate, paidFrom, paidWallet, trialChoice } from '../../memberships/trial.mjs';
import { walletDues } from '../../memberships/wallet-balance.mjs';
import { localDay } from '../../shared/domain.mjs';
import { displayAmount, esc, localLink } from './components.mjs';
import { icon } from './icons.mjs';

const date = new Intl.DateTimeFormat('es-EC', {day:'numeric', month:'long', timeZone:'UTC'});
export function trialEnding(day,endsBefore) {
  if(!endsBefore || day>=endsBefore)return false;
  return Date.parse(endsBefore)-Date.parse(day)<=7*86400000;
}

export function walletTrialNotice(trial) {
  if (!trial?.available) return '';
  const end = trial.lastDay && trialDate(trial.lastDay);
  const title = trial.enabled ? 'Wallet gratis hasta el '+end
    : trial.used ? 'Tu prueba de Wallet está en pausa' : 'Tu primer mes de Wallet es gratis';
  const detail = trial.enabled ? 'Al terminar, tú eliges si continúas con un plan mensual o anual.'
    : trial.used ? 'Puedes volver a usarla gratis hasta el '+end+'.'
    : 'Actívalo cualquier mes del año. La prueba empieza el día que tú elijas.';
  const action = trial.enabled ? 'Ver mi suscripción' : trial.used ? 'Ver mi prueba' : 'Probar Wallet gratis';
  return `<section class="trial-invitation" aria-label="Prueba de Wallet"><span class="trial-symbol" aria-hidden="true">${icon('wallet')}</span><div><h2>${esc(title)}</h2><p>${esc(detail)}</p></div>${localLink('/plans/wallet',action,'btn')}</section>`;
}

// Only a business that used the trial and has never made its next choice needs the invitation.
export function walletHomeEntry(db, company, day = localDay()) {
  const choice = trialChoice(db, company.id, day);
  if (choice.available) return {trial:choice.enabled, counterAvailable:choice.enabled, trialEnding:choice.enabled && trialEnding(day,choice.endsBefore), lastDay:choice.lastDay};
  const chosePlan = db.get(`SELECT 1 FROM wallet_choices WHERE company_id=? AND legacy_until IS NOT NULL
    UNION ALL SELECT 1 FROM wallet_schedules WHERE company_id=? AND consent_on IS NOT NULL
    UNION ALL SELECT 1 FROM package_orders o JOIN package_order_lines l ON l.order_id=o.id
    WHERE o.company_id=? AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?) AND l.wallet<>'NONE' LIMIT 1`,
    company.id, company.id, company.id, paidFrom);
  return {choosePlan:choice.participated && !choice.declined && !chosePlan, counterAvailable:paidWallet(db,company.id,day),
    checkPayment:Boolean(company.loyalty_tenant && chosePlan)};
}

export function walletPaymentReminder(account) {
  if (!account) return null;
  const {today,cut,overdueMinor,hasOverdue,suspendedForDebt,restricted,inactive}=walletDues(account);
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
  return {type,title,description:detail.trim(),href:'/billing?view=charges#pago-wallet',action:'Revisar pago'};
}

export function walletTrialReminder(trial, day=localDay()) {
  if (!trial?.enabled || !trialEnding(day,trial.endsBefore)) return null;
  return {type:'trial', title:'Tu prueba termina el '+trialDate(trial.lastDay),
    description:'Al terminar puedes elegir un plan mensual o anual. Hoy sigues usando Wallet gratis.'};
}

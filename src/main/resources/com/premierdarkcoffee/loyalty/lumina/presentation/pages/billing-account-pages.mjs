import { firstWalletCut, upcomingCut } from '../../memberships/cut-outlook.mjs';
import { scheduledFirstCharge, scheduledTrialPlan } from '../../memberships/calendar.mjs';
import { ledgerTools, ledgerDates, chargeKind, chargeMeter } from './ledger-tools.mjs';
import { icon } from './icons.mjs';
import { walletStatusPanel } from './subscription-status.mjs';
import { walletDues } from '../../memberships/wallet-balance.mjs';
import { contractSummary } from './contract-summary.mjs';
import { randomUUID } from 'node:crypto';
import { inclusiveEnd } from '../../memberships/orders.mjs';
import { periodBranchCount, standardIds, trialDate, nativeConsent, paidFrom, walletLine } from '../../memberships/trial.mjs';
import { isBillingDate, isId, localDay, requireThat } from '../../shared/domain.mjs';
import { newTransferUrl, transferCoverage } from '../../billing/transfer-updates.mjs';
import { transferActivityCard, transferBreakdown } from './transfer-pages.mjs';
import { badge, button, card, check, displayAmount, esc, form, hidden, input, localLink, number, select, table, textarea } from './components.mjs';

export const paymentMethods = Object.freeze({ TRANSFER: 'Transferencia', CASH: 'Efectivo', CARD: 'Tarjeta', OTHER: 'Otro' });
export const invoiceStates = Object.freeze({ OPEN: 'Pendiente', PARTIAL: 'Pago parcial', PAID: 'Pagado', OVERDUE: 'Vencido', VOID: 'Anulado' });
export const money = (value,currency) => esc(displayAmount(value,currency));
const dateFormat=new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeZone:'UTC'});
export { isBillingDate };
export const billingDate = value => isBillingDate(value) ? dateFormat.format(new Date(value)) : '—';
export function upcomingWalletCharge(day, addition, formatDate = billingDate) {
  const hasAddition = addition && /^\d{4}-\d{2}-\d{2}$/.test(addition.cutOn) &&
    Number.isSafeInteger(addition.amountMinor) && addition.amountMinor > 0 &&
    Number.isSafeInteger(addition.branchCount) && addition.branchCount > 0;
  const date = day && (!hasAddition || day !== addition.cutOn)
    ? '<p>Próximo cargo de Wallet el <strong>' + esc(formatDate(day)) + '</strong>.</p>' : '';
  if (!hasAddition) return date;
  const branches = addition.branchCount === 1 ? 'una sucursal' : number(addition.branchCount) + ' sucursales';
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(addition.dueOn)
    ? ' El plazo de pago termina el <strong>' + esc(formatDate(addition.dueOn)) + '</strong>.' : '';
  return date + '<p>El cargo del <strong>' + esc(formatDate(addition.cutOn)) + '</strong> incluye <strong>' +
    money(addition.amountMinor) + '</strong> por la apertura de ' + branches + '.' + deadline + '</p>';
}
export function firstChargePreview(plan,account,{walletOnly=false}={}) {
  if(!plan)return '';
  const bill=scheduledFirstCharge(plan,account?.branchCount);
  const cadence=plan.months===12?'año':'mes';
  const mixed=plan.other_minor>0;
  const title=mixed?'Primer cargo estimado '+(walletOnly?'de Wallet':'del paquete'):'Primer cargo estimado';
  const amount=walletOnly && bill.amount!==null ? bill.walletMinor : bill.amount;
  const date=day=>'<time datetime="'+esc(day)+'">'+esc(trialDate(day))+'</time>';
  let detail='';
  if(amount===null)detail='<p>Vuelve a consultar el resumen para verificar el importe.</p>';
  else {
    const rate=walletOnly?bill.rate-plan.other_minor:bill.rate;
    const basis=bill.perBranch ? bill.count+' '+(bill.count===1?'sucursal':'sucursales')+' × '+money(bill.unit)+' por '+cadence :
      (walletOnly?'Tarifa de Wallet de ':'Tarifa del paquete de ')+money(rate)+' por '+cadence;
    detail='<p>'+basis+'.'+(bill.days<bill.monthDays?' El primer cargo cubre '+bill.days+' de los '+bill.monthDays+' días del mes.':'')+'</p>';
    if(mixed)detail+=walletOnly?'<p>Los demás servicios tienen un cargo separado de '+money(bill.otherMinor)+'.</p>':
      '<p>Del primer cargo, '+money(bill.walletMinor)+' corresponden a Wallet y '+money(bill.otherMinor)+' a los demás servicios.</p>';
    if(bill.nextFull && rate>0)detail+='<p>El '+date(bill.nextFull)+' se registraría '+(plan.months===12?'el primer año':'el primer mes')+' completo por '+money(rate)+'.</p>';
    if(bill.perBranch)detail+='<p class="muted">La estimación usa las sucursales de hoy. Se actualiza si el negocio abre otra antes del inicio del plan.</p>';
  }
  return '<section class="first-wallet-charge" aria-label="'+title+'"><h3>'+title+'</h3>'+
    '<p class="billing-plan-price"><strong>'+(amount===null?'Por confirmar':money(amount))+'</strong></p>'+
    (amount===0?'':'<dl class="billing-amounts"><div><dt>Se registra el</dt><dd>'+date(bill.cut)+'</dd></div><div><dt>Plazo de pago</dt><dd>'+date(bill.due)+'</dd></div></dl>')+detail+'</section>';
}
const invoiceStatus = row => badge(invoiceStates[row.status] || row.status, row.status === 'PAID' ? 'success' : row.status === 'OVERDUE' ? 'warning' : '');
const receiptPath = (base, id) => base + '/payments/' + id;
export const walletCutUrl = day => '/billing?view=cuts' + (day ? '&month='+encodeURIComponent(day.slice(0,7)) : '');
export function accountNavigation(base, view) {
  const tabs=[['overview','Resumen'],['charges','Cargos'],['transfers','Transferencias'],['payments','Pagos']];
  if(base==='/billing')tabs.push(['cuts','Cortes de Wallet']);
  const symbols={overview:'home',charges:'receipt',transfers:'arrow',payments:'check',cuts:'calendar'};
  return `<nav class="account-tabs" aria-label="Cuenta del negocio">${tabs.map(([key, name]) => `<a href="${esc(key==='transfers'?base+'/transfers':base+'?view='+key)}"${view === key ? ' aria-current="page"' : ''}>${base==='/billing'?icon(symbols[key]):''}${name}</a>`).join('')}</nav>`;
}
function pagination(base, view, account, count) {
  const offset = account.offset || 0;
  const url = next => base + '?' + new URLSearchParams({ view: view, offset: next });
  return `<nav class="account-pagination" aria-label="Páginas de ${view}"><span>${count && offset < count ? `${offset + 1}–${Math.min(count, offset + 100)} de ${number(count)}` : 'Sin registros en esta página'}</span><div class="actions">${offset > 0 ? localLink(url(Math.max(0, offset - 100)), '← Anterior', 'btn secondary') : ''}${count > offset + 100 ? localLink(url(offset + 100), 'Siguiente →', 'btn secondary') : ''}</div></nav>`;
}
export function paymentForm(actor, account, base, invoice, values = {}, view = 'charges') {
  const walletView = view === 'wallet';
  return form(base + '/payment?view=' + view + '&offset=' + (account.offset || 0), actor,
    (values.walletCut==='yes'?hidden('walletCut','yes'):'') + hidden('invoiceId', values.invoiceId || invoice?.id) + hidden('requestKey', values.requestKey || randomUUID()) +
    (walletView ? '' : `<p><strong>${esc(values.walletCut==='yes'?'Todos los cargos de Wallet con este vencimiento':invoice?.description || 'Pago enviado')}</strong>${invoice ? ' · Pendiente actual: ' + money(values.walletCut==='yes'?invoice.walletCutMinor:invoice.remainingMinor) : ''}</p>`) + '<div class="fields two">' +
    input('amount', walletView ? 'Pago completo de Wallet (USD)' : 'Importe recibido (USD)', 'number',
      'required min="0.01" step="0.01"' + (walletView ? ' readonly' : ''), values.amount ?? (((values.walletCut==='yes'?invoice?.walletCutMinor:invoice?.remainingMinor) || 0) / 100).toFixed(2)) +
    select('method', 'Medio de pago', Object.entries(paymentMethods), values.method || 'TRANSFER', 'required') +
    input('paidOn', 'Fecha de pago', 'date', 'required max="' + esc(account.today) + '"', values.paidOn || account.today) +
    input('reference', 'Referencia o comprobante', 'text', 'required maxlength="100"', values.reference || '') + '</div>' +
    check('confirm', 'Verifiqué que el pago fue recibido.', false, true) + button(values.requestKey ? 'Comprobar y guardar pago' : 'Guardar pago'), 'billing-form');
}
export function billingDraft(actor, account, base, action, values) {
  if (actor.kind !== 'AGENCY' || !action) return '';
  const today = account?.today || localDay();
  if (action === 'payment') return card('Revisa el pago enviado', `<p>Conservamos este intento. Puedes comprobarlo de nuevo; el mismo envío no registra otro pago.</p>` + paymentForm(actor, account || { today }, base, account?.invoices.find(row => row.id === values.invoiceId), values));
  if (action === 'charge') return chargeForm(actor, { today }, base, values, true);
  if (action === 'reverse' || action === 'void') return card('Revisa la corrección', correctionForm(actor, base, action, values[action === 'reverse' ? 'paymentId' : 'invoiceId'], values));
  return '';
}
function correctionForm(actor, base, action, id, values = {}) {
  const reversing = action === 'reverse';
  return form(base + '/' + action + '?view=' + (reversing ? 'payments' : 'charges'), actor,
    hidden(reversing ? 'paymentId' : 'invoiceId', id) + hidden('requestKey', values.requestKey || randomUUID()) +
    textarea('reason', 'Motivo de la corrección', 'required minlength="5" maxlength="500" rows="3"', values.reason || '') +
    check('confirm', reversing ? 'Confirmo la corrección del registro. No efectúa una devolución bancaria.' : 'Confirmo la anulación. El historial se conserva.', false, true) +
    button(reversing ? 'Revertir registro' : 'Anular cargo', 'secondary'), 'billing-form');
}
function chargeForm(actor, account, base, values = {}, open = false) {
  return `<details class="card billing-charge"${open ? ' open' : ''}><summary>Registrar un cargo acordado</summary><p>Contenido, web, diseño u otro servicio ya aceptado por el negocio.</p>${form(base + '/charge?view=charges', actor,
    hidden('requestKey', values.requestKey || randomUUID()) + input('description', 'Concepto y referencia del acuerdo', 'text', 'required minlength="5" maxlength="200"', values.description || '') +
    '<div class="fields two">' + input('amount', 'Total acordado (USD)', 'number', 'required min="0.01" step="0.01"', values.amount || '') + input('dueOn', 'Vencimiento', 'date', 'required', values.dueOn || account.today) + '</div>' +
    check('confirm', 'Verifiqué el acuerdo y que este cargo no está registrado.', false, true) + button('Registrar cargo'), 'billing-form')}</details>`;
}
function agencySubscriptionSummary(account, base, scheduledPlan) {
  if(scheduledPlan)return card(scheduledPlan.name,'<p>Wallet está en su mes gratuito. El plan confirmado comienza el '+esc(trialDate(scheduledPlan.starts_on))+'.</p>'+firstChargePreview(scheduledPlan,account));
  const membership=account.membership,saved=membership?.plan;
  const signed=saved?.walletAgreement?.activationOn||saved?.startedOn;
  const plan=signed&&signed<paidFrom&&!nativeConsent(saved?.walletAgreement)?null:saved,agreement=plan?.walletAgreement;
  const state=account.access?.walletSubscriptionState;
  if(state==='TRIAL' || state==='INACTIVE')return card('Wallet',state==='TRIAL'?
    '<p><strong>Primer mes gratuito de Wallet.</strong> El dueño puede programar su plan durante la prueba. Wallet cuesta $0,00 hasta el último día gratis.</p>'+(state==='TRIAL'?'<p>Prueba activa.</p>':state==='INACTIVE'?'<p>Prueba desactivada.</p>':''):
    '<p>Sin suscripción activa. El dueño puede elegir mensual o anual cuando quiera volver.</p>' + upcomingWalletCharge(account.nextWalletChargeOn, account.nextBranchCharge));
  if (!plan) return card('Wallet', upcomingWalletCharge(account.nextWalletChargeOn, account.nextBranchCharge) || localLink(base+'?view=wallet','Ver el estado de Wallet'));
  const total = membership.branchMonthlyMinor ?? plan.feeMinor;
  const branches=agreement&&plan.feeMinor>0&&Number.isSafeInteger(total/plan.feeMinor)?total/plan.feeMinor:null;
  const interval = plan.intervalMonths === 12 ? 'año' : plan.intervalMonths === 1 ? 'mes' : `${plan.intervalMonths} meses`;
  const nextDate = Object.hasOwn(account, 'nextWalletChargeOn') ? account.nextWalletChargeOn : membership.nextChargeOn;
  const next = agreement || account.nextBranchCharge ? upcomingWalletCharge(nextDate, account.nextBranchCharge) : '';
  return card(plan.name, `<p class="muted">${plan.recurring?'Tarifa del plan':'Última tarifa acordada'}</p><p class="billing-plan-price"><strong>${money(total)}</strong> / ${interval}${agreement ? ' en total' : ''}</p>
    ${branches!==null?`<p class="billing-branch-calculation"><strong>${branches} ${branches===1?'sucursal':'sucursales'}</strong> × ${money(plan.feeMinor)} = <strong>${money(total)} / ${interval}</strong></p>`:''}
    ${next}${!plan.recurring ? '<p><strong>Renovación desactivada</strong></p>' : !next && !agreement && membership.nextChargeOn ? '<p>Próximo cargo el <strong>' + esc(billingDate(membership.nextChargeOn)) + '</strong>.</p>' : ''}
    ${!plan.recurring && plan.walletEndsOn ? `<p>La suscripción finaliza el ${esc(billingDate(inclusiveEnd(plan.walletEndsOn)))}.</p>` : ''}
    ${agreement ? `<p class="muted">Aceptado por ${esc(agreement.ownerName)}. Al añadir una sucursal, el dueño ve y acepta su importe proporcional. Se registra el primer día del mes siguiente.</p>` : ''}`);
}
function walletPayment(account) {
  const {today,cut,overdueMinor:overdue,hasOverdue,suspendedForDebt,restricted,review}=walletDues(account);
  const suspended=suspendedForDebt || restricted;
  if ((!cut || cut.remainingMinor <= 0) && !hasOverdue && !suspended) {
    const message = account.walletBilling?.balanceMinor === 0 ? 'Wallet no tiene pagos pendientes.' : 'Revisa los cargos registrados del negocio para consultar tu pago.';
    return `<section class="card owner-wallet-paid" id="pago-wallet" tabindex="-1"><h2>Pagos de Wallet</h2><p>${message}</p></section>`;
  }
  const recorded = cut?.remainingMinor > 0;
  const coverage=transferCoverage(cut?.remainingMinor,cut?.pendingMinor);
  let paymentAction='';
  if (recorded && isId(cut.invoiceId)) {
    if (coverage?.available===0) paymentAction=localLink('/billing/transfers','Ver mis transferencias','btn secondary');
    else if (coverage?.pending && cut.invoiceCount>1) paymentAction=localLink('/billing?view=charges#mis-cargos','Elegir el cargo que pagué','btn');
    else paymentAction=localLink(newTransferUrl(cut.invoiceId,cut.invoiceCount>1),coverage?.pending?'Informar otro abono':'Ya transferí','btn');
  }
  const moreCharges=coverage?.available===0 && review?.otherCharges;
  if(moreCharges)paymentAction=localLink('/billing?view=charges#mis-cargos','Ver mis otros cargos','btn')+paymentAction;
  const title = moreCharges?'Este vencimiento de Wallet está en revisión':coverage?.available===0 && recorded ? 'Pago de Wallet en revisión' : recorded || hasOverdue ? 'Pago pendiente de Wallet' : 'Revisa el acceso a Wallet';
  const multipleOverdue=overdue>0 && (!recorded || overdue!==cut.remainingMinor);
  const deadline = recorded && cut.dueOn ? `<p>${coverage?.available===0 ? 'Fecha de vencimiento del cargo' : cut.dueOn < today ? 'Venció el' : cut.dueOn === today ? 'Vence hoy,' : 'Pagar hasta el'} <strong>${esc(billingDate(cut.dueOn))}</strong>.</p>` : '';
  let suspension = '';
  if (suspended) {
    suspension = suspendedForDebt
      ? '<p>Las tarjetas están suspendidas hasta que Lúmina registre los pagos vencidos de Wallet.</p>'
      : '<p>El acceso a Wallet está suspendido. Consulta con Lúmina qué registro necesita revisión.</p>';
  }
  return `<section class="card owner-balance${overdue > 0 || suspended ? ' attention' : ''}" id="pago-wallet" tabindex="-1"><h2>${title}</h2>
    ${multipleOverdue ? `<p class="owner-balance-total"><span>${suspendedForDebt?'Saldo vencido para reactivar Wallet':'Saldo vencido de Wallet'}</span><strong>${money(overdue,account.business?.currency)}</strong></p>` : ''}
    ${recorded ? `<p class="${multipleOverdue?'owner-balance-cut':'owner-balance-total'}"><span>${multipleOverdue?'Del vencimiento más antiguo':'Importe para este vencimiento'}</span> <strong>${money(cut.remainingMinor,account.business?.currency)}</strong></p>` : ''}${transferBreakdown(coverage,account.business?.currency)}${deadline}${suspension}
    <div class="actions">${paymentAction}
    ${localLink('/help?topic=payment', 'Consultar mi pago')}</div></section>`;
}
function ownerBalance(account, base, view) {
  const {balanceMinor, overdueMinor, nextDueOn} = account.summary;
  const wallet=walletDues(account);
  const coverage=transferCoverage(balanceMinor,account.summary.pendingMinor);
  const suspended = view === 'overview' && (wallet.suspendedForDebt || wallet.restricted);
  const walletOverdue = wallet.overdueMinor;
  if (!Number.isSafeInteger(balanceMinor)) return card('Saldo no disponible', localLink(base,'Volver a consultar'));
  if (balanceMinor===0 && !suspended) {
    return view === 'overview' ? `<section class="card owner-balance me-clear">
      <h2>${icon('check')}Tu cuenta está al día</h2>
      <p class="owner-balance-total"><span>Saldo pendiente del negocio</span><strong>${money(balanceMinor,account.business?.currency)}</strong></p>
      <p>No tienes pagos pendientes.</p>
      ${localLink(base+'?view=payments','Ver comprobantes','btn')}</section>` : '';
  }
  let title = overdueMinor > 0 ? 'Tienes un saldo vencido' : 'Tienes un pago pendiente', detail = '';
  if (suspended) {
    title = wallet.suspendedForDebt ? 'Wallet suspendida por pago pendiente' : 'Revisa el acceso a Wallet';
    detail = wallet.suspendedForDebt && walletOverdue > 0 ? `<p>Saldo vencido de Wallet: <strong>${money(walletOverdue,account.business?.currency)}</strong>.</p>` : '<p>El acceso a Wallet está suspendido. Consulta el detalle o contacta a Lúmina.</p>';
  } else if (overdueMinor > 0) {
    detail = `<p>El importe vencido es <strong>${money(overdueMinor,account.business?.currency)}</strong>.</p>`;
  } else if (nextDueOn) {
    detail = `<p>${nextDueOn === account.today ? 'El primer cargo pendiente vence hoy' : 'El primer cargo pendiente vence el ' + esc(billingDate(nextDueOn))}.</p>`;
  }
  let action = view === 'overview' ? localLink(base + '?view=charges' + (suspended ? '#pago-wallet' : ''), suspended ? 'Revisar Wallet' : 'Ver mis cargos', 'btn') : '';
  if (coverage?.pending && coverage.available===0) {
    if (!suspended) title='Tu transferencia está en revisión';
    action=localLink(base+'/transfers','Ver mis transferencias','btn secondary');
  } else if(view==='overview' && balanceMinor>0 && (coverage || !account.transferActivity?.pending)) {
    const cut=wallet.cut, open=account.invoices.filter(row=>row.remainingMinor>0 && row.status!=='VOID' &&
      transferCoverage(row.remainingMinor,row.pendingMinor)?.available!==0);
    const only=open.length===1 && !account.offset && account.summary.invoiceCount<=100 ? open[0] : null;
    const wholeCut=cut && cut.remainingMinor===balanceMinor && !(cut.invoiceCount>1 && cut.pendingMinor>0) ? cut : null;
    const invoiceId=wholeCut?.invoiceId || only?.id;
    if(isId(invoiceId))action='<div class="actions">'+localLink(newTransferUrl(invoiceId,Boolean(wholeCut && wholeCut.invoiceCount>1)),coverage?.pending?'Informar otro abono':'Ya transferí','btn')+
      localLink(base+'?view=charges','Ver mis cargos')+'</div>';
    else if(open.length>1 || isId(cut?.invoiceId) || coverage?.pending)action=localLink(base+'?view=charges#mis-cargos','Elegir el cargo que pagué','btn');
  }
  if (view === 'charges' && !coverage?.pending && !wallet.cut && !wallet.suspendedForDebt && !wallet.restricted) action = localLink('/help?topic=payment', 'Consultar mi pago', 'btn secondary');
  return `<section class="card owner-balance${suspended || overdueMinor > 0 ? ' attention' : ''}"><h2>${icon('clock')}${title}</h2>${balanceMinor > 0 ? `<p class="owner-balance-total"><span>Saldo pendiente del negocio</span><strong>${money(balanceMinor,account.business?.currency)}</strong></p>` : ''}${transferBreakdown(coverage,account.business?.currency)}${detail}${action}</section>`;
}
function ownerWallet(account, options) {
  const today = account.today, membership = account.membership, plan = membership?.plan;
  const action = (text, path = '/plans/wallet') => localLink(path, text);
  if (options.walletStatus ? options.walletStatus.key.startsWith('TRIAL_') && (options.embeddedStatus||options.trial) : options.trial || account.access?.walletSubscriptionState==='TRIAL') {
    const enabled = options.trial?.enabled ?? (account.access?.walletSubscriptionState === 'TRIAL');
    const scheduled=options.walletStatus?.scheduledName;
    const plan=scheduledTrialPlan(options.contracts||[],options.trial?.endsBefore);
    if(options.embeddedStatus)return walletStatusPanel(options.walletStatus)+firstChargePreview(plan,account);
    const continuation=scheduled?esc(scheduled)+' empieza automáticamente el '+esc(trialDate(options.walletStatus.scheduledOn))+'.'+
      (enabled?'':' Las tarjetas volverán a activarse ese día.'):options.trial?.used?'Si termina tu prueba sin un plan, Wallet quedará en pausa.':'Puedes confirmar hoy el plan que empezará después de la prueba.';
    return card('Wallet', `<p><strong>Primer mes de Wallet gratis.</strong></p><p>${enabled ? 'Tu prueba está activa.' : options.trial?.used ? 'La prueba está en pausa.' : 'Puedes activarla cuando quieras.'} ${options.trial?.lastDay?'Último día gratuito: '+esc(trialDate(options.trial.lastDay))+'. ':''}${continuation}</p>${firstChargePreview(plan,account)}${action(scheduled?'Ver mi plan programado':enabled ? 'Gestionar mi prueba' : 'Ver la prueba gratuita')}`);
  }
  const walletContracts = (options.contracts || []).filter(c => !c.cancelled_at && (c.consent_on || c.rolling_wallet || (c.accepted_on || '')>=paidFrom) && walletLine(c));
  const current = walletContracts.find(c => c.starts_on <= today && today < c.ends_before);
  const next = walletContracts.filter(c => c.starts_on > today).sort((a,b) => a.starts_on.localeCompare(b.starts_on))[0];
  const nextCharge = Object.hasOwn(account, 'nextWalletChargeOn') ? account.nextWalletChargeOn : membership?.nextChargeOn;
  const chargeDate = upcomingWalletCharge(nextCharge, account.nextBranchCharge);
  if (current || next) {
    let service = current ? `<p>Tu plan: <strong>${esc(current.name)}</strong>.</p>` : '';
    if(current&&standardIds.includes(current.plan_id)){
      const count=periodBranchCount(current),unit=current.monthly_minor??current.agreed_minor;
      service+=count===null||unit==null?'<p>Tarifa del período por confirmar.</p>':
        '<p>'+count+' '+(count===1?'sucursal':'sucursales')+' × '+money(unit)+' = <strong>'+money(unit*count)+'</strong> por '+(current.months===12?'año':'mes')+'.</p>';
    }
    if (next) service += `<p><strong>${esc(next.name)}</strong> comienza el ${esc(billingDate(next.starts_on))}.</p>`;
    else if (current.stop_on) service += `<p>La renovación está desactivada. El período contratado termina el ${esc(billingDate(inclusiveEnd(current.stop_on)))}.</p>`;
    return card('Mi suscripción de Wallet', service + chargeDate + action('Gestionar mi suscripción'));
  }
  const legacy = plan?.walletAgreement;
  if (nativeConsent(legacy) && (plan.recurring || plan.walletEndsOn > today)) {
    const total = membership.branchMonthlyMinor ?? plan.feeMinor;
    const branches = plan.feeMinor > 0 && Number.isSafeInteger(total / plan.feeMinor) ? total / plan.feeMinor : null;
    const interval = plan.intervalMonths === 12 ? 'año' : plan.intervalMonths === 1 ? 'mes' : `${plan.intervalMonths} meses`;
    const calculation = branches ? `<p>${number(branches)} ${branches === 1 ? 'sucursal' : 'sucursales'} × ${money(plan.feeMinor)} = <strong>${money(total)} / ${interval}</strong></p>` : '';
    const ends = !plan.recurring && plan.walletEndsOn ? `<p>Tu plan termina el ${esc(billingDate(inclusiveEnd(plan.walletEndsOn)))}.</p>` : '';
    return card('Mi suscripción de Wallet', `<p>${esc(plan.name)}</p>${calculation}${ends}${chargeDate}${action('Gestionar mi acuerdo', '/plans/wallet/legacy')}`);
  }
  if (account.access?.walletSubscriptionState === 'ACTIVE') {
    return card('Mi suscripción de Wallet', '<p>Tu negocio tiene cobertura de Wallet.</p>' + chargeDate + action('Ver mi suscripción'));
  }
  if(options.walletStatus&&['SUSPENDED_DEBT','RESTRICTED','PAYMENT_DUE','OVERDUE','UNVERIFIED','BUSINESS_BLOCKED','SYNCING','ACCESS_PAUSED'].includes(options.walletStatus.key))
    return '';
  return card('Wallet', '<p>Tu negocio puede activar un plan mensual o anual cuando lo necesite.</p>' + chargeDate + action('Ver opciones de Wallet'));
}
function chargeDates(row){
  return row.periodStart && row.periodEnd
    ? ledgerDates(row.dueOn,row.periodStart,inclusiveEnd(row.periodEnd))
    : ledgerDates(row.dueOn);
}
function ownerCharges(account, base) {
  const outstanding = row => row.remainingMinor > 0 && row.status !== 'VOID';
  const invoices = [...account.invoices].sort((a,b) =>
    Number(outstanding(b)) - Number(outstanding(a)) || (outstanding(a) ? a.dueOn.localeCompare(b.dueOn) : 0));
  const latest=upcomingCut(account.today||localDay());
  const rows = invoices.map(row => {
    const coverage=transferCoverage(row.remainingMinor,row.pendingMinor);
    const cut=row.walletDue && isBillingDate(row.dueOn) ? row.dueOn.slice(0,7)+'-01' : null;
    const cutLink=cut && cut>=firstWalletCut && cut<=latest ? '<p>'+localLink(walletCutUrl(cut),'Ver el corte de Wallet de este cargo')+'</p>' : '';
    const period = row.periodStart && row.periodEnd ? `<p>Período del ${esc(billingDate(row.periodStart))} al ${esc(billingDate(inclusiveEnd(row.periodEnd)))}.</p>` : '';
    const meter=chargeMeter(row,row.currency||account.business?.currency);
    return `<article class="billing-record owner-invoice" data-entry="${chargeKind(row)}" ${chargeDates(row)}><div class="split"><div><h3>${esc(row.description)}</h3><p>${row.walletDue ? 'Wallet · ' : ''}${row.status === 'OVERDUE' ? 'Venció el ' : coverage?.available===0 ? 'Vencimiento del cargo el ' : outstanding(row) ? 'Pagar hasta el ' : 'Fecha de vencimiento: '}${esc(billingDate(row.dueOn))}</p></div>${chargeKind(row)==='review'?badge('En revisión'):invoiceStatus(row)}</div>
      <p class="owner-invoice-amount">${outstanding(row) ? coverage?.pending?'Saldo del cargo':'Por pagar' : 'Importe del cargo'} <strong>${money(outstanding(row) ? row.remainingMinor : row.amountMinor,row.currency||account.business?.currency)}</strong></p>
      ${meter||transferBreakdown(coverage,row.currency||account.business?.currency)}
      ${outstanding(row) && isId(row.id) ? coverage?.available===0 ? localLink('/billing/transfers','Ver mis transferencias') : localLink(newTransferUrl(row.id),coverage?.pending?'Informar otro abono':'Informar transferencia de este cargo') : ''}
      <details class="billing-action"><summary>Ver detalle del cargo</summary>${period}<dl class="billing-amounts"><div><dt>Total</dt><dd>${money(row.amountMinor,row.currency||account.business?.currency)}</dd></div><div><dt>Pagado</dt><dd>${money(row.paidMinor,row.currency||account.business?.currency)}</dd></div><div><dt>Pendiente</dt><dd>${money(row.remainingMinor,row.currency||account.business?.currency)}</dd></div></dl>${row.status === 'VOID' ? `<p>${esc(row.voidReason || 'Cargo anulado')}</p>` : ''}${cutLink}</details></article>`;
  }).join('');
  const tools=ledgerTools('Buscar en los cargos','Importe, fecha…',{late:'Vencidos',due:'Por pagar',review:'En revisión',closed:'Cerrados'},
    invoices.map(chargeKind),account.summary.invoiceCount>100||account.offset);
  return '<div id="mis-cargos" data-ledger tabindex="-1">'+card('Cargos del negocio',tools+(rows || '<p>Todavía no hay cargos en esta página.</p>') + (account.summary.invoiceCount > 100 || account.offset ? pagination(base, 'charges', account, account.summary.invoiceCount) : ''))+'</div>';
}
function paymentRows(payments, base) {
  return `<div class="billing-recent owner-payments">${payments.map(row =>
    `<a href="${esc(receiptPath(base,row.id))}" data-entry="${row.reversed?'reversed':'paid'}" ${ledgerDates(row.paidOn)}>
      <span><strong>${esc(row.reference)}</strong>
        <small>${esc(billingDate(row.paidOn))} · ${esc(paymentMethods[row.method] || row.method)}</small>
        ${row.invoiceDescription ? `<small>${esc(row.invoiceDescription)}</small>` : ''}
      </span><span class="pay-figure"><strong>${money(row.amountMinor)}</strong>
        ${badge(row.reversed?'Revertido':'Confirmado',row.reversed?'warning':'success')}
        <small data-ledger-action>Ver comprobante</small>
      </span>
    </a>`
  ).join('')}</div>`;
}
function paymentHistory(account,base,agency){
  const paged=account.paymentCount>100||account.offset;
  const tools=ledgerTools('Buscar en los pagos','Referencia, fecha…',{paid:'Confirmados',reversed:'Revertidos'},
    account.payments.map(row=>row.reversed?'reversed':'paid'),paged);
  const empty=agency?'Los pagos confirmados por Lúmina aparecerán aquí.':'Cuando Lúmina registre un pago, podrás abrir su comprobante aquí.';
  const rows=account.payments.length?paymentRows(account.payments,base):'<p>'+empty+'</p>';
  const nav=agency||paged?pagination(base,'payments',account,account.paymentCount):'';
  return '<div class="pay-history" data-ledger>'+card('Pagos registrados',tools+rows+nav)+'</div>';
}
function ownerAccount(account, base, error, options) {
  const view = options.view || 'overview';
  const contracts = options.contracts || [];
  let content;
  if (view === 'charges') {
    const alsoShowBalance = account.summary.balanceMinor > (account.walletBilling?.nextCut?.remainingMinor || 0);
    content = walletPayment(account) + (alsoShowBalance ? ownerBalance(account, base, view) : '') + ownerCharges(account, base);
  } else if (view === 'payments') {
    content = paymentHistory(account,base,false);
  } else {
    const wallet=ownerWallet(account,options);
    content = `<div class="billing-overview-grid">${ownerBalance(account, base, view)}${wallet?`<div class="me-wallet">${wallet}</div>`:''}</div>
      ${options.schedule||''}`;
    if (account.payments.length) content += card('Últimos pagos', paymentRows(account.payments.slice(0, 3), base) + localLink(base + '?view=payments', 'Ver todos los pagos'));
    if (contracts.length) content += contractSummary(contracts, account.today, true, {omitEmpty:true});
  }
  return `<div class="billing-workspace owner-account">${error ? `<p role="alert" class="notice">${esc(error)}</p>` : ''}${accountNavigation(base, view)}${transferActivityCard(account.transferActivity,base,account)}${content}<div class="me-bill-foot"><p class="billing-footnote">Los cargos no se debitan de una tarjeta bancaria. Lúmina actualiza el saldo al confirmar el pago.</p>
     ${localLink('/account','Volver a mi cuenta')}</div></div>`;
}
export function accountPage(actor, account, base = '/billing', error = '', values = {}, options = {}) {
  if (actor.kind !== 'AGENCY') return ownerAccount(account, base, error, options);
  const summary = account.summary;
  const view = options.view || 'overview', action = options.action || '';
  const stats = `<section class="stat-grid billing-stats" aria-label="Saldo de la cuenta"><a class="stat" href="${esc(base + '?view=charges')}"><span>Pendiente de pago</span><strong>${money(summary.balanceMinor)}</strong></a><div class="stat"><span>Saldo vencido</span><strong>${money(summary.overdueMinor)}</strong></div><div class="stat"><span>Próximo vencimiento pendiente</span><strong class="billing-stat-date">${esc(billingDate(summary.nextDueOn))}</strong></div></section>`;
  let content;
  if (view === 'charges') content = `<section class="card" data-ledger><div class="split"><h2>Cargos del negocio</h2><span class="muted">${number(summary.invoiceCount)} en total</span></div>
      ${ledgerTools('Buscar en los cargos','Importe, fecha…',invoiceStates,account.invoices.map(row=>row.status),summary.invoiceCount>100||account.offset)}
      <div class="billing-records">${account.invoices.map(row => `<article class="billing-record" data-entry="${esc(row.status)}" ${chargeDates(row)}><div class="split"><div><h3>${esc(row.description)}</h3><p>${row.periodStart && row.periodEnd ? esc(billingDate(row.periodStart) + ' → ' + billingDate(inclusiveEnd(row.periodEnd))) : 'Cargo individual'} · Vence ${esc(billingDate(row.dueOn))}</p></div>${invoiceStatus(row)}</div><dl class="billing-amounts"><div><dt>Total</dt><dd>${money(row.amountMinor)}</dd></div><div><dt>Pagado</dt><dd>${money(row.paidMinor)}</dd></div><div><dt>Pendiente</dt><dd>${money(row.remainingMinor)}</dd></div></dl>${row.status === 'VOID' ? `<p class="muted">${esc(row.voidReason || 'Cargo anulado')}</p>` : ''}
      ${row.remainingMinor > 0 ? `<details class="billing-action"><summary>Registrar pago</summary>${paymentForm(actor, account, base, row)}</details>` : ''}
      ${row.walletDue && row.remainingMinor>0 && row.walletCutMinor>row.remainingMinor ? `<details class="billing-action"><summary>Registrar todo el corte de Wallet · ${money(row.walletCutMinor)}</summary>${paymentForm(actor,account,base,row,{walletCut:'yes'})}</details>` : ''}
      ${row.paidMinor === 0 && row.status !== 'VOID' ? `<details class="billing-action secondary-action"><summary>Anular cargo</summary>${correctionForm(actor, base, 'void', row.id)}</details>` : ''}</article>`).join('') || '<div class="empty">Todavía no hay cargos en esta página.</div>'}</div>${pagination(base, view, account, summary.invoiceCount)}</section>${action !== 'charge' ? chargeForm(actor, account, base) : ''}`;
  else if (view === 'payments') content = paymentHistory(account,base,true);
  else content = `<div class="billing-overview-grid">${agencySubscriptionSummary(account, base,options.scheduledPlan)}${card(summary.balanceMinor > 0 ? 'Cuenta con saldo pendiente' : 'Cuenta al día', `<p>${summary.balanceMinor > 0 ? 'Pendiente: <strong>' + money(summary.balanceMinor) + '</strong>.' : 'El negocio no tiene cargos pendientes de pago.'}</p>${summary.overdueMinor > 0 ? '<p class="billing-warning">Hay pagos vencidos. Revisa los cargos o contacta a Lúmina.</p>' : ''}<div class="actions">${localLink(base + '?view=charges', 'Revisar y registrar pagos', 'btn')}</div>`)}</div>
    ${contractSummary(options.contracts||[],account.today,false)}
    ${card('Últimos pagos', account.payments.length ? `<div class="billing-recent">${account.payments.slice(0, 3).map(row => `<a href="${esc(receiptPath(base, row.id))}"><span><strong>${esc(row.reference)}</strong><small>${esc(billingDate(row.paidOn))} · ${row.reversed ? 'Revertido' : 'Confirmado'}</small></span><strong>${money(row.amountMinor)}</strong><span aria-hidden="true">→</span></a>`).join('')}</div>${localLink(base + '?view=payments', 'Ver todos los pagos')}` : '<p>Los pagos confirmados por Lúmina aparecerán aquí.</p>')}`;
  return `<div class="billing-workspace">${error ? `<p role="alert" class="notice">${esc(error)}</p>` : ''}${accountNavigation(base, view)}${stats}${options.action ? billingDraft(actor, account, base, action, values) : ''}${content}<p class="billing-footnote">Cuenta en USD. Los cargos se registran en tu cuenta; no se debitan de una tarjeta bancaria. Los pagos confirmados no sustituyen la factura tributaria.</p></div>`;
}
function receiptCharges(receipt) {
  const rows=receipt.allocations??[];
  requireThat(Array.isArray(rows) && rows.every(a=>a && typeof a.description==='string' && Number.isSafeInteger(a.amountMinor) && a.amountMinor>0) &&
    (!rows.length || rows.reduce((sum,a)=>sum+a.amountMinor,0)===receipt.payment.amountMinor),'No pudimos verificar el reparto de este pago.',502);
  const grouped=rows.length>1;
  const balances=grouped && rows.every(a=>Number.isSafeInteger(a.remainingMinor) && a.remainingMinor>=0);
  return {rows,grouped,balances,concept:grouped?'Pago de '+rows.length+' cargos de Wallet':receipt.invoice.description};
}

export function receiptPage(actor, receipt, base, provider = null, chargeHistory = null) {
  const p = receipt.payment, invoice = receipt.invoice;
  const {rows,grouped,balances,concept}=receiptCharges(receipt);
  const walletCollection = actor.kind === 'AGENCY' && receipt.allocations?.length;
  const back=chargeHistory ? localLink(chargeHistory,'← Volver a los abonos del cargo','btn secondary') : walletCollection ? localLink(base + '?view=wallet', '← Volver a cobros de Wallet', 'btn secondary') : localLink(base + '?view=payments', '← Volver a pagos', 'btn secondary');
  return `<div class="billing-workspace" data-payment-proof><div class="actions">${back}${localLink(receiptPath(base, p.id) + '.txt', 'Descargar comprobante', 'btn')}<button type="button" class="secondary" data-print-receipt>Imprimir</button></div>
    <article class="card payment-receipt"><div class="split"><div><p class="eyebrow">LÚMINA DIGITAL</p><h2>Comprobante de pago</h2></div>${badge(p.reversed ? 'Registro revertido' : 'Pago confirmado', p.reversed ? 'warning' : 'success')}</div>
    <p class="receipt-business">${esc(receipt.business.name)}</p><p class="receipt-total">${money(p.amountMinor)}</p>
    <dl class="receipt-details">${[['Referencia', p.reference], ['Fecha de pago', billingDate(p.paidOn)], ['Medio de pago', paymentMethods[p.method] || p.method], ['Concepto', concept], ['Identificador del registro', p.id]].map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
    ${rows.length?table(['Cargo de Wallet',p.reversed?'Importe revertido':'Importe aplicado',...(balances?['Por pagar hoy']:[])],rows.map(a=>[esc(a.description),money(a.amountMinor),...(balances?[money(a.remainingMinor)]:[])])):''}
    ${p.reversed ? `<p class="notice"><strong>Este registro fue revertido.</strong> ${esc(p.reversalReason)}. No representa un pago vigente.</p>` : ''}
    ${grouped?'<p>Consultado el '+esc(billingDate(receipt.today))+'.</p>':`<div class="receipt-balance"><span>Saldo actual del cargo</span><strong>${money(invoice.remainingMinor)}</strong><small>${invoiceStatus(invoice)} · Consultado el ${esc(billingDate(receipt.today))}</small></div>`}
    ${provider ? `<p>${esc(provider.legalName)} · RUC ${esc(provider.ruc)}<br>${esc(provider.email)} · ${esc(provider.phone)}</p>` : ''}
    <p class="billing-footnote">Comprobante interno de un pago registrado por Lúmina. No sustituye la factura tributaria ni confirma una operación bancaria.</p></article>
    ${actor.kind === 'AGENCY' && !p.reversed ? `<details class="card"><summary>Corregir este registro</summary>${correctionForm(actor, base, 'reverse', p.id)}</details>` : ''}</div>`;
}
export function receiptText(receipt, provider = null) {
  const p = receipt.payment, invoice = receipt.invoice;
  const {rows,grouped,balances,concept}=receiptCharges(receipt);
  const plain = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ');
  return ['LÚMINA DIGITAL · COMPROBANTE DE PAGO', p.reversed ? 'ESTADO: REVERTIDO — no representa un pago vigente' : 'ESTADO: CONFIRMADO',
    'Negocio: ' + plain(receipt.business.name), 'Identificador: ' + plain(p.id), 'Referencia: ' + plain(p.reference),
    'Fecha del pago: ' + p.paidOn, 'Medio: ' + plain(paymentMethods[p.method] || p.method), 'Importe: USD ' + (p.amountMinor / 100).toFixed(2),
    'Concepto: ' + plain(concept), ...(!grouped?['Saldo actual del cargo: USD ' + (invoice.remainingMinor / 100).toFixed(2)]:[]), 'Consultado: ' + receipt.today,
    ...rows.map(a=>plain(a.description)+(p.reversed?' · Revertido USD ':' · Aplicado USD ')+(a.amountMinor/100).toFixed(2)+
      (balances?' · Por pagar hoy USD '+(a.remainingMinor/100).toFixed(2):'')),
    ...(p.reversed ? ['Motivo de reversión: ' + plain(p.reversalReason)] : []),
    ...(provider ? ['Proveedor: ' + plain(provider.legalName), 'RUC: ' + plain(provider.ruc), 'Contacto: ' + plain(provider.email) + ' · ' + plain(provider.phone)] : []),
    'Comprobante interno. No sustituye la factura tributaria ni confirma una operación bancaria.', ''].join('\n');
}

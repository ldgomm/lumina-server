import { walletStatusPanel } from './subscription-status.mjs';
import { walletDues } from '../../memberships/wallet-balance.mjs';
import { maximumPaymentMinor } from '../../billing/payment-input.mjs';
import { isId, localDay } from '../../shared/domain.mjs';
import { collectionViews } from '../../businesses/wallet-collections.mjs';
import { badge, button, displayAmount, esc, hidden, input, localLink } from './components.mjs';
import { billingDate, firstChargePreview, money, paymentForm, upcomingWalletCharge } from './billing-account-pages.mjs';
import { paging } from './workday-pages.mjs';
import { transferActivityCard } from './transfer-pages.mjs';

export function collectionListPage({q,view,company,page,size,total,counts,totals,rows,missingTransfers=0}) {
  const path='/businesses/wallet-collections',scope=company?{company}:{};
  const url=(path,params)=>path+'?'+new URLSearchParams(params);
  const tabs=Object.entries(collectionViews).filter(([key])=>key!=='unverified' || counts[key] || view===key)
    .map(([key,label])=>`<a href="${esc(url(path,{...scope,q,view:key}))}"${key===view?' aria-current="page"':''}>${esc(label)} <span>${counts[key]??0}</span></a>`).join('');
  const search=`<form class="workday-search" action="${path}" method="get">${hidden('view',view)}${company?hidden('company',company):''}
    ${input('q','Nombre del negocio','search','maxlength="100"',q)}${button('Buscar','secondary')}${q?localLink(url(path,{...scope,view}),'Limpiar búsqueda'):''}</form>`;
  const figures=totals.map(sum=>`<dl class="collection-totals">
    <div><dt>Saldo pendiente</dt><dd>${esc(displayAmount(sum.balance,sum.currency))}</dd></div>
    <div><dt>De ese saldo, vencido</dt><dd>${esc(displayAmount(sum.overdue,sum.currency))}</dd></div></dl>`).join('');
  const missing=counts.unverified;
  const notice=view==='transfers' ? (missingTransfers?'<p class="notice" role="status">Queda por consultar el estado de transferencias de '+missingTransfers+' '+(missingTransfers===1?'negocio.':'negocios.')+'</p>':'') : missing && view!=='unverified' ? '<p class="notice" role="status">'+
    localLink(url(path,{...scope,q,view:'unverified'}),missing===1?'Hay un negocio con saldo por confirmar':missing+' negocios con saldo por confirmar')+
    '. Los importes incluyen solo los saldos confirmados.</p>' : '';
  const list=rows.map(row=>{
    const base='/admin/businesses/'+row.id;
    const review=row.pending>0?localLink(base+'/transfers',row.pending===1?'Revisar transferencia':'Revisar '+row.pending+' transferencias','btn secondary'):'';
    if(row.state==='transfers')return '<li><div><h3>'+esc(row.name)+'</h3><p>'+row.pending+(row.pending===1?' aviso pendiente':' avisos pendientes')+'</p></div>'+review+'</li>';
    if(row.state==='unverified')return '<li><div><h3>'+esc(row.name)+'</h3><p>Saldo por confirmar</p></div>'+localLink(base,'Revisar negocio','btn secondary')+'</li>';
    const value=n=>esc(displayAmount(n,row.currency));
    const when={overdue:'Venció el',today:'Vence hoy,',upcoming:'Vence el'}[row.state];
    const detail=row.overdue>row.first?'<p>Saldo vencido <strong>'+value(row.overdue)+'</strong></p>':'';
    return `<li><div><h3>${esc(row.name)}</h3><p>${badge(when+' '+billingDate(row.due),row.state==='upcoming'?'':'warning')} · ${value(row.first)}</p>
      ${detail}</div><div class="collection-action"><strong>${value(row.balance)} pendientes</strong>${review || localLink(base+'?view=wallet','Revisar cobro','btn secondary')}</div></li>`;
  }).join('');
  const empty={open:'Ningún negocio tiene saldo pendiente confirmado.',overdue:'Ningún negocio tiene un cobro vencido confirmado.',
    today:'Ningún negocio tiene hoy su primer vencimiento pendiente.',upcoming:'Ningún negocio tiene un primer vencimiento pendiente después de hoy.',
    transfers:'Sin avisos de transferencia pendientes en las cuentas consultadas.',unverified:'Todos los saldos de esta consulta están confirmados.'}[view];
  return localLink('/businesses','← Negocios')+`<section class="card wallet-collection-list">${search}
    <nav class="workday-tabs" aria-label="Filtrar cobros por vencimiento">${tabs}</nav>
    <p>${view==='transfers'?'Revisa la referencia de cada aviso en tu cuenta bancaria antes de registrar el pago.':'Cada negocio aparece por su vencimiento pendiente más antiguo.'}</p>${figures}${notice}
    ${list?'<ul class="collection-rows">'+list+'</ul>':'<p>'+esc(q?'Sin coincidencias para esta búsqueda.':empty)+'</p>'}
    ${paging({url,path,params:{...scope,q,view},page,size,total})}</section>`;
}

function walletStatus(account) {
  const state = account.access?.walletSubscriptionState;
  if (state === 'TRIAL') return 'Prueba gratuita activa';
  if (state === 'OVERDUE') return account.walletBilling?.overdueMinor > 0 ? 'Pago vencido' : 'Revisar acceso de Wallet';
  return { ACTIVE: 'Suscripción vigente', INACTIVE: 'Sin suscripción activa', LEGACY: 'Acuerdo anterior' }[state] || '';
}

export function walletCollections(actor, company, account, error, values, options) {
  const base = '/admin/businesses/' + company.id;
  const balance = account?.walletBilling;
  const cut = balance?.nextCut;
  const retrying = options.action === 'payment' && values.walletCut === 'yes' && isId(values.invoiceId) && isId(values.requestKey);
  const state = account && walletStatus(account);
  const nav = `<div class="actions">${localLink('/businesses/wallet-collections','← Cobros pendientes de Wallet')}${localLink(base,'Administrar negocio')}${localLink(base+'?view=payments','Ver pagos y comprobantes')}${localLink('/businesses/wallet-outlook?company='+company.id,'Previsión del próximo corte')}</div>`;
  const heading = state && !options.walletStatus ? badge(state, state === 'Pago vencido' ? 'warning' : '') : '';
  const alert = error ? `<p class="notice" role="alert">${esc(error)}</p>` : '';
  const settle = cut && {id: cut.invoiceId, walletCutMinor: cut.remainingMinor};
  let action = '';
  if (retrying) {
    action = `<section class="card"><h2>Comprobar el pago enviado</h2><p>Si el pago ya se guardó, recuperarás el mismo comprobante.</p>
      ${paymentForm(actor, account || {today: localDay()}, base, null, values, 'wallet')}
      ${localLink(base+'?view=wallet','Volver al saldo actualizado','btn secondary')}</section>`;
  } else if (cut && cut.remainingMinor > maximumPaymentMinor) {
    action = `<p>Registra por separado los pagos de este vencimiento.</p>${localLink(base+'?view=charges','Registrar un pago por cargo','btn')}`;
  } else if (cut) {
    action = `<details class="card billing-charge"><summary>Registrar pago de ${money(cut.remainingMinor)}</summary>
      <p>Verifica el ingreso recibido de ${esc(company.name)} para el vencimiento del ${esc(billingDate(cut.dueOn))}.</p>
      ${paymentForm(actor,account,base,settle,{walletCut:'yes'},'wallet')}
      ${localLink(base+'?view=charges','Registrar un abono en un cargo individual')}</details>`;
  }
  let detail;
  if (!balance) {
    detail = `<p>El saldo de Wallet no está disponible.</p>${localLink(base+'?view=wallet','Reintentar consulta','btn secondary')}`;
  } else if (!cut) {
    const state = account.access?.walletSubscriptionState;
    let next = 'Puedes consultar los pagos anteriores en el historial.';
    if (options.scheduledPlan) next = 'El plan '+options.scheduledPlan.name+' empieza el '+billingDate(options.scheduledPlan.starts_on)+'.';
    else if (state === 'TRIAL') next = account.nextWalletChargeOn?'La prueba sigue siendo gratuita. El primer cargo previsto es el '+billingDate(account.nextWalletChargeOn)+'.':'La prueba es gratuita. El dueño puede confirmar un plan para después.';
    else if (state === 'OVERDUE') next = 'Revisa el estado del negocio y su cuenta general antes de solicitar un pago.';
    else if (account.nextWalletChargeOn && state !== 'LEGACY') next = 'El próximo cargo de Wallet se registrará el '+billingDate(account.nextWalletChargeOn)+'.';
    else if (state === 'INACTIVE') next = 'El dueño puede elegir su plan desde Mi suscripción cuando quiera volver.';
    const forecast = state !== 'OVERDUE' && account.nextBranchCharge
      ? upcomingWalletCharge(account.nextWalletChargeOn, account.nextBranchCharge) : '';
    detail = '<h3>Sin cobros pendientes de Wallet</h3>' + (forecast || '<p>'+esc(next)+'</p>');
  } else {
    const late = cut.dueOn < account.today;
    const {suspendedForDebt,overdueMinor}=walletDues(account);
    const afterCut=late && suspendedForDebt ? Math.max(0,overdueMinor-cut.remainingMinor) : 0;
    const notice=suspendedForDebt ? `<div class="billing-warning"><strong>Wallet está suspendida por mora.</strong>
      ${afterCut ? `<p>Saldo vencido para reactivar Wallet: <strong>${money(overdueMinor)}</strong>. Después de registrar este vencimiento quedarán <strong>${money(afterCut)}</strong> vencidos.</p>` :
      '<p>Revisa el ingreso antes de registrar el pago.</p>'}</div>` : '';
    detail = `${notice}<p>${late ? 'Pago vencido el' : cut.dueOn === account.today ? 'El plazo de pago termina hoy,' : 'Fecha límite de pago'} <strong>${esc(billingDate(cut.dueOn))}</strong></p>
      <p class="billing-plan-price"><strong>${money(cut.remainingMinor)}</strong></p>
      <p>${cut.invoiceCount === 1 ? 'Un cargo de Wallet' : esc(cut.invoiceCount) + ' cargos de Wallet con el mismo vencimiento'}.</p>
      ${balance.balanceMinor > cut.remainingMinor ? `<p>Quedan <strong>${money(balance.balanceMinor)}</strong> pendientes entre todos los vencimientos de Wallet. Se muestra primero el más antiguo.</p>` : ''}`;
  }
  return `<div class="billing-workspace">${nav}${alert}${transferActivityCard(account?.transferActivity,base)}
    ${walletStatusPanel(options.walletStatus,{admin:true})}<section class="card"><div class="split"><h2>${esc(company.name)}</h2>${heading}</div>${detail}${firstChargePreview(options.scheduledPlan,account,{walletOnly:true})}</section>
    ${action}<div class="actions">${localLink(base+'?view=charges','Ver cargos de todos los servicios','btn secondary')}</div></div>`;
}

import { firstWalletCut, upcomingCut, walletCutAmounts } from '../../memberships/cut-outlook.mjs';
import { accountNavigation, billingDate, isBillingDate, money, walletCutUrl } from './billing-account-pages.mjs';
import { badge, button, disclosure, esc, hidden, input, localLink } from './components.mjs';
import { outlookDetail } from './plan-comparison.mjs';

export function walletCutBills(bills,today) {
  const knownToday=isBillingDate(today);
  const rows=bills.map(bill=>{
    const name=esc(bill.name||'Cargo de Wallet');
    if(bill.void){
      const original=Number.isSafeInteger(bill.issued) && bill.issued>=0?'<div>Importe anulado '+money(bill.issued)+'</div>':'';
      return '<li><div><strong>'+name+'</strong> '+badge('Anulado')+'</div>'+original+'</li>';
    }
    const remaining=bill.issued-bill.paid;
    const due=remaining>0 && isBillingDate(bill.dueOn) ? bill.dueOn : null;
    const past=due && knownToday && due<today, dueToday=due && due===today;
    const status=remaining===0?'Pagado':bill.paid>0?'Pago parcial':past?'Vencido':'Pendiente';
    const balance=remaining && bill.paid ? '<small>Pagado '+money(bill.paid)+' · Por pagar '+money(remaining)+'</small>' : '';
    const label=past?'Venció el ':dueToday?'Vence hoy, ':knownToday?'Pagar hasta el ':'Fecha límite · ';
    const deadline=due?'<small>'+label+'<time datetime="'+due+'">'+billingDate(due)+'</time></small>':'';
    return '<li><div><strong>'+name+'</strong> '+badge(status,remaining===0?'success':past||dueToday?'warning':'')+deadline+'</div><div>'+money(bill.issued)+balance+'</div></li>';
  }).join('');
  return '<ul class="wallet-cut-charges">'+rows+'</ul>';
}

function registeredCharges(outlook, amounts, upcoming) {
  if(amounts.issued===null)return '<p role="status">Los cargos y pagos de este corte están por confirmar.</p>';
  if(!outlook.bills.length)return '<p>'+ (upcoming?'Aquí aparecerán los cargos cuando Lúmina los registre.':'Este corte no tiene cargos registrados.')+'</p>';
  const figures=[['Cargos emitidos',amounts.issued],['Pagos registrados',amounts.paid],['Por pagar',amounts.pending]];
  const totals='<dl class="closing-totals">'+figures.map(([label,value])=>'<div><dt>'+label+'</dt><dd><strong>'+money(value)+'</strong></dd></div>').join('')+'</dl>';
  const due=amounts.pending>0 ? '<p>'+localLink('/billing?view=charges','Ver mis cargos y fechas de pago')+'</p>' : '';
  return totals+walletCutBills(outlook.bills,outlook.today)+due;
}

export function walletCutPage({cut,latest}, outlook) {
  const upcoming=cut===latest,amounts=walletCutAmounts(outlook);
  const previous=cut>firstWalletCut ? new Date(Date.parse(cut)-86400000).toISOString().slice(0,7) : null;
  const nav='<nav class="actions" aria-label="Cambiar de corte">'+
    (previous?localLink(walletCutUrl(previous),'← Corte anterior'):'')+
    (upcoming?'':localLink(walletCutUrl(upcomingCut(cut)),'Corte siguiente →'))+'</nav>';
  const picker='<form method="get" action="/billing" class="wallet-cut-picker">'+hidden('view','cuts')+
    input('month','Mes del corte','month','required min="'+firstWalletCut.slice(0,7)+'" max="'+latest.slice(0,7)+'"',cut.slice(0,7))+button('Ver corte','secondary')+'</form>';
  const heading='<section class="card wallet-cut-header"><div><h2>Corte del '+esc(billingDate(cut))+'</h2>'+nav+'</div>'+picker+'</section>';
  const records='<section class="card wallet-cut-records"><h2>Cargos y pagos de este corte</h2>'+registeredCharges(outlook,amounts,upcoming)+'</section>';
  let estimate;
  if(upcoming){
    estimate='<section class="card"><h2>Estimación del próximo corte</h2>'+outlookDetail(outlook,{compact:true})+'</section>';
  }else if(outlook.referenceAvailable===false){
    estimate='<p>No hay una estimación guardada para este corte.</p>';
  }else if(amounts.expected===null){
    estimate='<p>La estimación de este corte está por confirmar.</p>';
  }else{
    const date=isBillingDate(outlook.observedOn)?' del '+billingDate(outlook.observedOn):'';
    const difference=amounts.issued===null?0:amounts.issued-amounts.expected;
    const comparison=difference?'<p>Los cargos registrados suman '+money(Math.abs(difference))+(difference>0?' más':' menos')+' que la estimación guardada.</p>':'';
    estimate='<section class="card">'+disclosure('Ver estimación guardada'+date,outlookDetail(outlook,{historical:true}))+comparison+'</section>';
  }
  const links=(!outlook.available || amounts.issued===null ? localLink(walletCutUrl(cut),'Volver a consultar este corte','btn secondary') : '')+
    localLink('/plans/wallet','Mi suscripción de Wallet')+localLink('/billing?view=payments','Ver todos mis pagos');
  return '<div class="billing-workspace owner-account wallet-cut">'+accountNavigation('/billing','cuts')+heading+
    (upcoming?estimate+records:records+estimate)+'<nav class="actions" aria-label="Opciones de Wallet">'+links+'</nav></div>';
}

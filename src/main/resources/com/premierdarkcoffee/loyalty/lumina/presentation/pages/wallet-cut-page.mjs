import { firstWalletCut, upcomingCut, walletCutAmounts } from '../../memberships/cut-outlook.mjs';
import { isId, requireThat } from '../../shared/domain.mjs';
import { accountNavigation, billingDate, isBillingDate, money, walletCutUrl } from './billing-account-pages.mjs';
import { badge, button, disclosure, esc, hidden, input, localLink } from './components.mjs';
import { outlookDetail } from './plan-comparison.mjs';

export const chargePaymentsUrl=(base,id)=>base+'/charges/'+id+'/payments';

export function walletCutBills(bills,today,base='/billing') {
  const knownToday=isBillingDate(today);
  const rows=bills.map(bill=>{
    const name=esc(bill.name||'Cargo de Wallet');
    const receipts=bill.hasPayments===true && isId(bill.id)?'<small>'+localLink(chargePaymentsUrl(base,bill.id),'Ver abonos y comprobantes')+'</small>':'';
    if(bill.void){
      const original=Number.isSafeInteger(bill.issued) && bill.issued>=0?'<div>Importe anulado '+money(bill.issued)+'</div>':'';
      return '<li><div><strong>'+name+'</strong> '+badge('Anulado')+receipts+'</div>'+original+'</li>';
    }
    const remaining=bill.issued-bill.paid;
    const due=remaining>0 && isBillingDate(bill.dueOn) ? bill.dueOn : null;
    const past=due && knownToday && due<today, dueToday=due && due===today;
    const status=remaining===0?'Pagado':bill.paid>0?'Pago parcial':past?'Vencido':'Pendiente';
    const balance=remaining && bill.paid ? '<small>Pagado '+money(bill.paid)+' · Por pagar '+money(remaining)+'</small>' : '';
    const label=past?'Venció el ':dueToday?'Vence hoy, ':knownToday?'Pagar hasta el ':'Fecha límite · ';
    const deadline=due?'<small>'+label+'<time datetime="'+due+'">'+billingDate(due)+'</time></small>':'';
    return '<li><div><strong>'+name+'</strong> '+badge(status,remaining===0?'success':past||dueToday?'warning':'')+deadline+receipts+'</div><div>'+money(bill.issued)+balance+'</div></li>';
  }).join('');
  return '<ul class="wallet-cut-charges">'+rows+'</ul>';
}

export function chargePaymentsPage(data,base,company,before) {
  const {bill,payments,next}=data;
  const validAmount=n=>Number.isSafeInteger(n) && n>=0;
  requireThat(typeof bill.name==='string' && typeof bill.void==='boolean' && validAmount(bill.issued) && validAmount(bill.paid) &&
    bill.paid<=bill.issued && (!bill.void || bill.paid===0) && isBillingDate(bill.dueOn) && Array.isArray(payments) &&
    payments.length<=20 && payments.every(p=>p && isId(p.id) && typeof p.reference==='string' && isBillingDate(p.paidOn) &&
      typeof p.reversed==='boolean' && validAmount(p.appliedMinor) && p.appliedMinor>0 && p.appliedMinor<=bill.issued && validAmount(p.amountMinor) && p.amountMinor>=p.appliedMinor) &&
    new Set(payments.map(p=>p.id)).size===payments.length && (next===null || isId(next) && next===payments.at(-1)?.id && next!==before),
    'No pudimos verificar los abonos de este cargo.',502);
  const month=bill.dueOn.slice(0,7),cut=month+'-01',url=chargePaymentsUrl(base,bill.id);
  const listed=cut>=firstWalletCut && cut<=upcomingCut();
  const back=listed?(base==='/billing'?walletCutUrl(month):'/businesses/wallet-outlook?month='+month+'&company='+company.id):base+'?view=charges';
  const totals=[['Importe del cargo',bill.issued],['Pagado',bill.paid],['Por pagar',bill.void?0:bill.issued-bill.paid]];
  const summary='<dl class="closing-totals">'+totals.map(([label,n])=>'<div><dt>'+label+'</dt><dd><strong>'+money(n)+'</strong></dd></div>').join('')+'</dl>';
  const rows=payments.map(p=>{
    const status=p.reversed?badge('Revertido','warning'):'';
    const share=p.amountMinor>p.appliedMinor?'<small>De un pago de '+money(p.amountMinor)+' por varios cargos</small>':'';
    return '<li><div><strong>'+esc(p.reference)+'</strong> '+status+'<small>'+billingDate(p.paidOn)+'</small>'+
      localLink(base+'/payments/'+p.id+'?charge='+bill.id,'Ver comprobante')+'</div><div><strong>'+money(p.appliedMinor)+'</strong>'+
      '<small>'+(p.reversed?'Abono revertido':'Aplicado a este cargo')+'</small>'+share+'</div></li>';
  }).join('');
  const nav=(before?localLink(url,'Ver los abonos más recientes'):'')+(next?localLink(url+'?before='+next,'Ver abonos anteriores'):'');
  return '<div class="billing-workspace wallet-cut">'+localLink(back,listed?'← Volver al corte de Wallet':'← Volver a los cargos')+
    '<section class="card"><h2>'+esc(bill.name)+'</h2><p>'+esc(company.name)+' · Corte del '+billingDate(cut)+'</p>'+(bill.void?badge('Cargo anulado'):'')+summary+
    (rows?'<ul class="wallet-cut-charges">'+rows+'</ul>':before?'<p>Has llegado al primer abono de este cargo.</p>':'<p>Este cargo todavía no tiene abonos registrados.</p>')+
    (nav?'<nav class="actions" aria-label="Historial de abonos">'+nav+'</nav>':'')+'</section></div>';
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

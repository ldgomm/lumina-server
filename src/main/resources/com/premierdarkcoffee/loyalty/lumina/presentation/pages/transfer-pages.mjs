import { randomUUID } from 'node:crypto';
import { isId } from '../../shared/domain.mjs';
import { maximumPaymentMinor } from '../../billing/payment-input.mjs';
import { button, check, displayAmount, esc, form, hidden, input, localLink, textarea } from './components.mjs';
import { accountNavigation, billingDate } from './billing-account-pages.mjs';

const states={
  PENDING:['En revisión','pending'],CONFIRMED:['Pago confirmado','confirmed'],
  DECLINED:['Necesita corrección','declined'],REVERSED:['Pago revertido','declined']
};
const pill=state=>{
  const [label,variant]=states[state];
  return `<span class="transfer-state ${variant}">${label}</span>`;
};
const amount=(minor,currency)=>esc(displayAmount(minor,currency));
const due=row=>row.walletCut?'Vencimiento de Wallet del '+billingDate(row.dueOn):row.description;
export const newTransferUrl=(invoice,cut=false,previous)=>'/billing/transfers/new?'+new URLSearchParams({invoice,...(cut?{cut:'1'}:{}),...(previous?{previous}:{})});

export function transferActivityCard(activity,base) {
  if(!activity || !Object.hasOwn(states,activity.state) || !isId(activity.id))return '';
  const {state,pending,paymentId}=activity;
  const owner=base==='/billing',history=base+'/transfers';
  const label=state==='PENDING' ? (pending>1?pending+' transferencias en revisión':'Una transferencia en revisión') :
    state==='DECLINED'?'Revisa tu transferencia':state==='REVERSED'?'Se revirtió un pago':'Transferencia confirmada';
  const detail=state==='PENDING' ? (owner?'Lúmina está verificando el ingreso.':'Compara la referencia con el movimiento de tu banco.') :
    state==='DECLINED'?activity.reason:'Referencia '+activity.reference;
  const link=(state==='CONFIRMED' || state==='REVERSED') && isId(paymentId) ? localLink(base+'/payments/'+paymentId,'Ver comprobante') :
    pending>1 ? localLink(history,owner?'Ver mis transferencias':'Revisar transferencias') :
    localLink(history+'?focus='+activity.id+'#transfer-'+activity.id,owner?'Ver mi aviso':'Revisar transferencia');
  return `<section class="transfer-activity" aria-label="Estado de la transferencia"><div><h2>${esc(label)}</h2>
    <p>${pending>1?'':('<strong>'+amount(activity.amountMinor,activity.currency)+'</strong> · ')}${esc(detail)}</p></div>${link}</section>`;
}

export function reportForm(actor,quote,values={},error='') {
  const grouped=quote.walletCut, cap=Math.min(quote.remainingMinor,maximumPaymentMinor);
  const from=localLink('/billing?view=charges','← Volver a mis cargos');
  const history=localLink('/billing/transfers','Mis transferencias');
  const alert=error?'<p class="notice" role="alert">'+esc(error)+'</p>':'';
  if(!quote.remainingMinor || (grouped && quote.remainingMinor>maximumPaymentMinor))return from+
    `<section class="card"><h2>${quote.remainingMinor?'Elige un cargo individual':'Este cargo ya no tiene saldo pendiente'}</h2>
    ${alert}<div class="actions">${quote.remainingMinor?localLink('/billing?view=charges','Ver mis cargos','btn secondary'):localLink('/billing?view=payments','Ver pagos registrados','btn secondary')}${history}</div></section>`;
  const suggested=(cap/100).toFixed(2);
  const fields=hidden('invoiceId',quote.invoiceId)+hidden('walletCut',grouped?'yes':'no')+
    hidden('requestKey',isId(values.requestKey)?values.requestKey:randomUUID())+
    input('reference','Referencia de la transferencia','text','required maxlength="100" autocomplete="off" aria-describedby="reference-help"',values.reference||'')+
    '<p id="reference-help" class="field-help">Es el número o código que aparece en el comprobante de tu banco.</p>'+
    '<div class="fields two">'+input('amount','Importe transferido ('+quote.currency+')','text',
      (grouped?'readonly ':'')+'required inputmode="decimal" maxlength="11" aria-describedby="amount-help" pattern="[0-9]{1,8}([.,][0-9]{1,2})?" data-transfer-maximum="'+cap+'"',values.amount??suggested)+
    input('paidOn','Fecha de la transferencia','date','required max="'+esc(quote.today)+'"',values.paidOn??quote.today)+'</div>'+
    '<p id="amount-help" class="field-help" aria-live="polite" data-transfer-amount-help>'+
      (grouped?'El aviso cubre el vencimiento completo.':'Si hiciste un abono, escribe el importe que transferiste.')+'</p>'+
    '<p class="transfer-note">Lúmina verificará el ingreso y actualizará tu saldo al confirmar el pago.</p>'+button('Enviar aviso de transferencia');
  return `<div class="transfer-workspace">${from}<section class="card transfer-form-card"><div class="transfer-amount">
    <div><span>${grouped?'Total del vencimiento':'Saldo del cargo'}</span><strong>${amount(quote.remainingMinor,quote.currency)}</strong></div>
    <div><b>${esc(due(quote))}</b>${grouped?'':'<small>Vence el '+esc(billingDate(quote.dueOn))+'</small>'}</div></div>
    ${alert}
    ${form('/billing/transfers',actor,fields,'billing-form transfer-form')}</section>${history}</div>`;
}

export function transferHistory(actor,base,result,{offset=0,sent='',focus='',error='',target='',values={}}={}) {
  const agency=actor.kind==='AGENCY',path=base+'/transfers';
  const rows=result.rows.map(row=>{
    const pending=row.state==='PENDING',reason=row.reason?'<p class="transfer-reason"><strong>Motivo</strong> '+esc(row.reason)+'</p>':'';
    let actions='';
    if(agency && pending) {
      const confirm=check('confirm','Verifiqué el ingreso en el banco.',false,true)+button('Confirmar y registrar pago');
      const decline=textarea('reason','¿Qué debe revisar el negocio?','required minlength="5" maxlength="350" rows="2"',target===row.id?values.reason||'':'')+button('Enviar motivo','secondary');
      actions='<div class="transfer-review">'+form(path+'/'+row.id+'/confirm',actor,confirm,'billing-form')+
        '<details'+(target===row.id && values.reason!=null?' open':'')+'><summary>Solicitar corrección</summary>'+form(path+'/'+row.id+'/decline',actor,decline,'billing-form')+'</details></div>';
    } else if(!agency && row.state==='DECLINED')actions=localLink(newTransferUrl(row.invoiceId,row.walletCut,row.id),'Corregir y volver a informar');
    else if(isId(row.paymentId))actions=localLink(base+'/payments/'+row.paymentId,'Ver comprobante');
    return `<li class="transfer-item" id="transfer-${esc(row.id)}"><div class="transfer-item-head"><strong>${amount(row.amountMinor,row.currency)}</strong>${pill(row.state)}</div>
      <h3>${esc(due(row))}</h3><dl class="transfer-meta"><div><dt>Referencia bancaria</dt><dd>${esc(row.reference)}</dd></div>
      <div><dt>Fecha de transferencia</dt><dd>${esc(billingDate(row.paidOn))}</dd></div></dl>${reason}${actions}</li>`;
  }).join('');
  const pages=(offset || result.hasMore)?'<nav class="account-pagination" aria-label="Páginas de transferencias">'+
    (offset?localLink(path+'?offset='+Math.max(0,offset-20),'← Anterior'):'')+
    (result.hasMore?localLink(path+'?offset='+(offset+20),'Siguiente →'):'')+'</nav>':'';
  return `<div class="billing-workspace transfer-workspace">${agency?localLink('/businesses/wallet-collections?view=transfers','← Negocios con transferencias por revisar'):''}
    ${accountNavigation(base,'transfers')}${isId(sent) && result.rows.some(row=>row.id===sent)?'<p class="notice" role="status">Aviso recibido. Puedes seguir su estado aquí.</p>':''}
    ${error?'<p class="notice" role="alert">'+esc(error)+'</p>':''}<section class="card transfer-history">
    ${focus?localLink(path,agency?'Ver todas las transferencias del negocio':'Ver todas mis transferencias'):''}
    ${rows?'<ul>'+rows+'</ul>':focus?'<p>No encontramos ese aviso en esta cuenta.</p>':'<h2>'+ (agency?'Este negocio aún no ha informado transferencias':'Aún no has informado transferencias')+'</h2><p>'+
      (agency?'Aquí verás sus avisos y podrás verificar cada ingreso.':'Cuando transfieras por un cargo, elige «Ya transferí» en tu cuenta.')+'</p>'+localLink(base+'?view=charges',agency?'Ver cargos del negocio':'Ver mis cargos','btn secondary')}
    ${pages}</section></div>`;
}

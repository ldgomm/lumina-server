import { randomUUID } from 'node:crypto';
import { isId } from '../../shared/domain.mjs';
import { maximumPaymentMinor } from '../../billing/payment-input.mjs';
import { newTransferUrl, transferUrl, transferUpdates, transferCoverage } from '../../billing/transfer-updates.mjs';
import { button, card, check, displayAmount, esc, form, hidden, input, localLink, textarea } from './components.mjs';
import { ledgerDates, ledgerTools } from './ledger-tools.mjs';
import { icon } from './icons.mjs';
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
export function ownerTransferCard(row,{actor,total=1}={}) {
  const seen=actor?form('/attention/seen',actor,hidden('key',row.key)+hidden('fingerprint',row.fingerprint)+hidden('from','home')+button('Marcar como visto','transfer-seen')):'';
  const inbox=total>1?localLink('/attention?view=transfers&state=new','Ver los '+total+' avisos'):'';
  const mark={PENDING:'clock',DECLINED:'content',CONFIRMED:'check',REVERSED:'wallet'}[row.state];
  return `<section class="transfer-update" data-state="${esc(row.state)}" aria-label="Estado de la transferencia">
    <div class="transfer-update-main"><span class="transfer-update-icon" aria-hidden="true">${icon(mark)}</span><div>
      <h2>${esc(row.title)}</h2><p><strong>${amount(row.amount,row.currency)}</strong> · Referencia <bdi>${esc(row.reference)}</bdi></p>
      ${row.detail?'<p class="transfer-update-message">'+esc(row.detail)+'</p>':''}</div></div>
    <div class="transfer-update-actions">${localLink(row.path,row.action,'btn')}${inbox}${seen}</div></section>`;
}

export function transferActivityCard(activity,base,account) {
  if(base==='/billing' && Array.isArray(account?.transferUpdates)) {
    const [first]=transferUpdates(account);
    if(first && (first.priority<2 || first.state!=='PENDING' || !(activity?.pending>1)))return ownerTransferCard(first);
    if(!first && activity?.state==='DECLINED')return '';
  }
  if(!activity || !Object.hasOwn(states,activity.state) || !isId(activity.id))return '';
  const {state,pending,paymentId}=activity;
  const owner=base==='/billing',history=base+'/transfers';
  const label=state==='PENDING' ? (pending>1?pending+' transferencias en revisión':'Una transferencia en revisión') :
    state==='DECLINED'?'Revisa tu transferencia':state==='REVERSED'?'Se revirtió un pago':'Transferencia confirmada';
  const detail=state==='PENDING' ? (owner?'Lúmina está verificando el ingreso.':'Compara la referencia con el movimiento de tu banco.') :
    state==='DECLINED'?activity.reason:'Referencia '+activity.reference;
  const link=(state==='CONFIRMED' || state==='REVERSED') && isId(paymentId) ? localLink(base+'/payments/'+paymentId,'Ver comprobante') :
    pending>1 ? localLink(history,owner?'Ver mis transferencias':'Revisar transferencias') :
    localLink(transferUrl(activity.id,base),owner?'Ver mi aviso':'Revisar transferencia');
  return `<section class="transfer-activity" aria-label="Estado de la transferencia"><div><h2>${esc(label)}</h2>
    <p>${pending>1?'':('<strong>'+amount(activity.amountMinor,activity.currency)+'</strong> · ')}${esc(detail)}</p></div>${link}</section>`;
}

export function transferBreakdown(coverage,currency) {
  if (!coverage?.pending) return '';
  return `<dl class="transfer-breakdown"><div><dt>Transferencias en revisión</dt><dd>${amount(coverage.pending,currency)}</dd></div>
    <div><dt>Por informar</dt><dd>${amount(coverage.available,currency)}</dd></div></dl>`;
}

export function reportForm(actor,quote,values={},error='') {
  const coverage=transferCoverage(quote.remainingMinor,quote.pendingMinor);
  const grouped=quote.walletCut, cap=Math.min(coverage?.available ?? quote.remainingMinor,maximumPaymentMinor);
  const from=localLink('/billing?view=charges','← Volver a mis cargos');
  const history=localLink('/billing/transfers','Mis transferencias');
  const alert=error?'<p class="notice" role="alert">'+esc(error)+'</p>':'';
  if(isId(quote.draft?.replacementId))return from+card('Ya enviaste una corrección',
    '<p>El nuevo aviso tiene su propio estado.</p>'+localLink(transferUrl(quote.draft.replacementId),'Ver aviso corregido','btn'));
  if(!quote.remainingMinor || (grouped && quote.remainingMinor>maximumPaymentMinor))return from+
    `<section class="card"><h2>${quote.remainingMinor?'Elige un cargo individual':'Este cargo ya no tiene saldo pendiente'}</h2>
    ${alert}<div class="actions">${quote.remainingMinor?localLink('/billing?view=charges','Ver mis cargos','btn secondary'):localLink('/billing?view=payments','Ver pagos registrados','btn secondary')}${history}</div></section>`;
  if(coverage?.pending && (grouped || !coverage.available)) {
    const title=coverage.available?'Ya informaste parte de este vencimiento':'La transferencia está en revisión';
    const next=coverage.available?localLink('/billing?view=charges#mis-cargos','Elegir un cargo para otro abono','btn'):'';
    return from+card(title,alert+transferBreakdown(coverage,quote.currency)+
      '<p>Lúmina actualizará tu saldo cuando confirme el ingreso.</p><div class="actions">'+next+history+'</div>');
  }
  const suggested=(cap/100).toFixed(2);
  const correcting=isId(values.previous) && Boolean(quote.draft);
  const reason=correcting?'<aside class="transfer-feedback"><h3>Lo que debes revisar</h3><p>'+esc(quote.draft.reason)+'</p></aside>':'';
  const available=coverage?.available??quote.remainingMinor;
  const controls=!grouped&&cap>1?`<div class="pay-quick" role="group" aria-label="Importe de este aviso" hidden>
    <button type="button" data-use-full aria-pressed="false">${cap<available?'Máximo':'Total disponible'}</button>
    <button type="button" data-use-part aria-pressed="false">Abono parcial</button></div>`:'';
  const fields=hidden('invoiceId',quote.invoiceId)+hidden('walletCut',grouped?'yes':'no')+(correcting?hidden('previous',values.previous):'')+
    hidden('requestKey',isId(values.requestKey)?values.requestKey:randomUUID())+
    '<div class="fields two">'+input('amount','Importe transferido ('+quote.currency+')','text',
      (grouped?'readonly ':'')+'required inputmode="decimal" maxlength="11" aria-describedby="amount-help" pattern="[0-9]{1,8}([.,][0-9]{1,2})?" data-transfer-maximum="'+cap+'" data-transfer-limit-label="'+amount(cap,quote.currency)+'"',values.amount??suggested)+
    input('paidOn','Fecha de la transferencia','date','required max="'+esc(quote.today)+'"',values.paidOn??quote.today)+'</div>'+
    '<p id="amount-help" class="field-help" aria-live="polite" data-transfer-amount-help>'+
      (grouped?'El aviso cubre el vencimiento completo.':'Si hiciste un abono, escribe el importe que transferiste.')+'</p>'+
    '<p class="pay-inline" hidden>Saldo estimado <b aria-live="polite"></b><small>'+(coverage?.pending?'Si Lúmina confirma todos los avisos de este cargo.':'Si Lúmina confirma este importe.')+'</small></p>'+
    input('reference','Referencia de la transferencia','text','required maxlength="100" autocomplete="off" aria-describedby="reference-help" placeholder="Ej. 0086214"',values.reference||'')+
    '<p id="reference-help" class="field-help">Es el número o código que aparece en el comprobante de tu banco.</p>'+
    '<p class="transfer-note">'+icon('shield')+'Lúmina verificará el ingreso y actualizará tu saldo al confirmar el pago.</p>'+
    button(correcting?'Enviar corrección':'Enviar aviso de transferencia');
  return `<div class="transfer-workspace pay-report" data-available="${available}" data-currency="${esc(quote.currency)}">
    <nav class="pay-return" aria-label="Transferencias">${from}${history}</nav>
    <div class="pay-layout">
      <section class="pay-slip" aria-label="Resumen del cargo">
        <div class="pay-kicker">${icon('receipt')}${grouped?'Total del vencimiento':'Saldo del cargo'}</div>
        <strong>${amount(quote.remainingMinor,quote.currency)}</strong>
        <h2>${esc(due(quote))}</h2>
        ${grouped?'':'<small>'+(quote.dueOn<quote.today?'Venció el ':'Vence el ')+esc(billingDate(quote.dueOn))+'</small>'}
        ${transferBreakdown(coverage,quote.currency)}
        <div class="pay-calc" hidden>
          <dl><div><dt>Este aviso</dt><dd data-preview>—</dd></div>
            <div><dt>Saldo estimado</dt><dd data-remainder aria-live="polite">—</dd></div></dl>
          <small>${coverage?.pending?'Si se confirman este aviso y los importes en revisión.':'Si Lúmina confirma este importe.'}</small>
        </div>
      </section>
      <section class="card transfer-form-card"><h2>Datos de la transferencia</h2>
        ${reason}${alert}${controls}${form('/billing/transfers',actor,fields,'billing-form transfer-form')}
      </section>
    </div>
  </div>`;
}

export function transferHistory(actor,base,result,{offset=0,sent='',focus='',error='',target='',values={}}={}) {
  const agency=actor.kind==='AGENCY',path=base+'/transfers';
  const type=row=>isId(row.replacementId)?'replaced':row.state;
  const tools=focus||error?'':ledgerTools('Buscar en las transferencias','Referencia, fecha…',
    {PENDING:'En revisión',CONFIRMED:'Confirmadas',DECLINED:'Por corregir',REVERSED:'Revertidas',replaced:'Corregidas'},
    result.rows.map(type),offset||result.hasMore);
  const rows=result.rows.map(row=>{
    const pending=row.state==='PENDING',reason=row.reason?'<p class="transfer-reason"><strong>Motivo</strong> '+esc(row.reason)+'</p>':'';
    let actions='';
    if(agency && pending) {
      const confirm=check('confirm','Verifiqué el ingreso en el banco.',false,true)+button('Confirmar y registrar pago');
      const decline=textarea('reason','¿Qué debe revisar el negocio?','required minlength="5" maxlength="350" rows="2"',target===row.id?values.reason||'':'')+button('Enviar motivo','secondary');
      actions='<div class="transfer-review">'+form(path+'/'+row.id+'/confirm',actor,confirm,'billing-form')+
        '<details'+(target===row.id && values.reason!=null?' open':'')+'><summary>Solicitar corrección</summary>'+form(path+'/'+row.id+'/decline',actor,decline,'billing-form')+'</details></div>';
    } else if(isId(row.replacementId))actions=localLink(transferUrl(row.replacementId,base),'Ver aviso corregido');
    else if(!agency && row.state==='DECLINED'){
      if(row.chargeOpen===false)actions='<p>Este cargo ya no tiene saldo pendiente.</p>';
      else if(row.waitsForReview)actions='<p>Hay otra transferencia en revisión para este cargo.</p>'+
        (isId(row.laterReportId)?localLink(transferUrl(row.laterReportId),'Ver el aviso posterior'):localLink('/billing?view=charges#mis-cargos','Ver mis cargos'));
      else {
        const later=isId(row.laterReportId)?'<p>Hay otro aviso posterior para este cargo. '+localLink(transferUrl(row.laterReportId),'Ver el aviso posterior')+'</p>':'';
        actions=later+localLink(newTransferUrl(row.invoiceId,row.walletCut,row.id),'Corregir y volver a informar');
      }
    }
    else if(isId(row.paymentId))actions=localLink(base+'/payments/'+row.paymentId,'Ver comprobante');
    if(isId(row.previousId))actions+='<p>'+localLink(transferUrl(row.previousId,base),'Ver aviso original')+'</p>';
    const status=isId(row.replacementId)?'<span class="transfer-state confirmed">Corrección enviada</span>':pill(row.state);
    return `<li class="transfer-item" id="transfer-${esc(row.id)}" data-entry="${esc(type(row))}" ${ledgerDates(row.paidOn)}><div class="transfer-item-head"><strong>${amount(row.amountMinor,row.currency)}</strong>${status}</div>
      <h3>${esc(due(row))}</h3><dl class="transfer-meta"><div><dt>Referencia bancaria</dt><dd>${esc(row.reference)}</dd></div>
      <div><dt>Fecha de transferencia</dt><dd>${esc(billingDate(row.paidOn))}</dd></div></dl>${reason}${actions}</li>`;
  }).join('');
  const delivered=isId(sent) && result.rows.find(row=>row.id===sent);
  const pages=(offset || result.hasMore)?'<nav class="account-pagination" aria-label="Páginas de transferencias">'+
    (offset?localLink(path+'?offset='+Math.max(0,offset-20),'← Anterior'):'')+
    (result.hasMore?localLink(path+'?offset='+(offset+20),'Siguiente →'):'')+'</nav>':'';
  return `<div class="billing-workspace transfer-workspace" data-ledger${agency?'':' data-owner-transfers'}>${agency?localLink('/businesses/wallet-collections?view=transfers','← Negocios con transferencias por revisar'):''}
    ${accountNavigation(base,'transfers')}${delivered?'<p class="notice" role="status">'+(isId(delivered.previousId)?'Corrección recibida.':'Aviso recibido.')+' Puedes seguir su estado aquí.</p>':''}
    ${error?'<p class="notice" role="alert">'+esc(error)+'</p>':''}<section class="card transfer-history">
    ${focus?localLink(path,agency?'Ver todas las transferencias del negocio':'Ver todas mis transferencias'):''}
    ${tools}${rows?'<ul>'+rows+'</ul>':focus?'<p>No encontramos ese aviso en esta cuenta.</p>':'<h2>'+ (agency?'Este negocio aún no ha informado transferencias':'Aún no has informado transferencias')+'</h2><p>'+
      (agency?'Aquí verás sus avisos y podrás verificar cada ingreso.':'Cuando transfieras por un cargo, elige «Ya transferí» en tu cuenta.')+'</p>'+localLink(base+'?view=charges',agency?'Ver cargos del negocio':'Ver mis cargos','btn secondary')}
    ${pages}</section></div>`;
}

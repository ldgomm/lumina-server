// DOM behavior only. Rendering and physical Wallet delivery require separate evidence.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { page } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/components.mjs';
import { controlPage } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/business-control-pages.mjs';
import { receiptPage, accountPage } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/billing-account-pages.mjs';
import { chargePaymentsPage, walletCutBills, walletCutPage } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/wallet-cut-page.mjs';
import { collectionListPage } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/wallet-collections.mjs';
import { reportForm, transferHistory, transferActivityCard } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/transfer-pages.mjs';
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM || 'jsdom');
const errors = [], windows = [], actor = { kind: 'AGENCY', csrf: 'fictional', name: 'Prueba' };
const company = { id: randomUUID(), name: 'Negocio ficticio', phone: '0990000000' }, invoiceId = randomUUID(), paymentId = randomUUID();
const account = { business: company, today: '2026-11-14', offset: 0, membership: null, summary: { balanceMinor: 4501, overdueMinor: 0, invoiceCount: 1 },
  invoices: [{ id: invoiceId, description: 'Servicio acordado', amountMinor: 5000, paidMinor: 499, remainingMinor: 4501, dueOn: '2026-11-30', status: 'PARTIAL' }],
  payments: [{ id: paymentId, invoiceId, reference: 'REC-1', paidOn: '2026-11-13', amountMinor: 499, method: 'CASH' }], paymentCount: 1 };
const base = '/admin/businesses/' + company.id;
function dom(body) {
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const browser = new JSDOM(page({ actor, company, title: 'Prueba', body, path: base }).replace(/<script\b[^>]*src[^>]*><\/script>/g, ''), { runScripts: 'dangerously', url: 'http://127.0.0.1' + base, virtualConsole: vc });
  windows.push(browser.window); return browser.window;
}
const run = window => window.eval(readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/billing-workspace.js', import.meta.url), 'utf8'));
try {
  const window = dom(controlPage(actor, company, { state: 'ACTIVE', revision: 3 }, [], account, '', {}, { view: 'charges' })), d = window.document;
  // Before enhancement every consequence remains available to a no-script browser.
  assert.equal(d.querySelectorAll('[data-state-effect]:not([hidden])').length, 3);
  assert.equal(d.querySelectorAll('.control-state-editor form [name=confirm]:checked').length, 0);
  run(window);
  const stateForm = d.querySelector('.control-state-editor form');
  assert.equal(stateForm.querySelector('[name=state]:checked'), null);
  for (const value of ['CLOSED', 'PAUSED', 'SUSPENDED']) {
    stateForm.querySelector('[name=state][value='+value+']').click();
    assert.equal(stateForm.querySelectorAll('[name=state]:checked').length, 1);
    assert.equal(stateForm.querySelector('[name=state]:checked').value, value);
    assert.equal(stateForm.querySelector('[name=state]:checked').closest('label').querySelector('[data-state-effect]').dataset.stateEffect, value);
  }
  const payment = d.querySelector('form[action*="/payment?"]');
  assert.equal(payment.checkValidity(), false);
  payment.querySelector('[name=reference]').value = 'REG-1'; payment.querySelector('[name=confirm]').checked = true;
  assert.equal(payment.checkValidity(), true);
  payment.querySelector('[name=amount]').value = '4.999'; assert.equal(payment.checkValidity(), false);
  payment.querySelector('[name=amount]').value = '4.99'; assert.equal(payment.checkValidity(), true);
  const saved = { invoiceId, requestKey: randomUUID(), amount: '50', reference: 'REENVIAR', paidOn: '2026-11-14', method: 'TRANSFER' };
  const draft = dom(accountPage(actor, { ...account, invoices: [] }, base, 'Respuesta interrumpida', saved, { view: 'charges', action: 'payment' })).document;
  const retry = draft.querySelector('form[action*="/payment?"]');
  assert.equal(retry.querySelector('[name=requestKey]').value, saved.requestKey);
  assert.equal(retry.querySelector('[name=reference]').value, 'REENVIAR');
  assert.equal(retry.querySelector('[name=confirm]').checked, false);
  assert.equal(retry.querySelector('[name=amount]').max, '');
  let printed = 0;
  const receipt = dom(receiptPage({ kind: 'OWNER' }, { business: company, payment: account.payments[0], invoice: account.invoices[0], today: account.today }, '/billing'));
  receipt.print = () => { printed++; }; run(receipt);
  assert.equal(printed, 0); receipt.document.querySelector('[data-print-receipt]').click(); assert.equal(printed, 1);
  assert.equal(receipt.document.querySelector('form[action*="/reverse"]'), null);
  assert.ok(receipt.document.querySelector('a[href$="' + paymentId + '.txt"]'));
  const period = { cut: '2027-02-01', latest: '2027-03-01' };
  const cutWindow = dom(walletCutPage(period, {
    cut: period.cut, available: true, referenceAvailable: true, observedOn: '2027-01-22',
    lines: [{ name: 'Lealtad', branchNames: ['Local <Norte>'], branchCount: 1, walletMinor: 161, otherMinor: 0, from: '2027-01-22', through: '2027-01-31' }],
    today: '2027-02-15', bills: [{ name: 'Sucursal <Norte>', issued: 161, paid: 100, void: false, dueOn: '2027-02-15' }]
  }));
  const cut = cutWindow.document.querySelector('.wallet-cut');
  assert.equal(cut.querySelector('[aria-current="page"]').textContent, 'Cortes de Wallet');
  const picker = cut.querySelector('form');
  assert.equal(picker.method, 'get'); assert.equal(picker.getAttribute('action'), '/billing');
  assert.equal(picker.elements.month.labels[0].textContent.trim(), 'Mes del corte');
  assert.equal(picker.elements.month.min, '2026-12'); assert.equal(picker.elements.month.max, '2027-03');
  assert.deepEqual([...new cutWindow.FormData(picker)], [['view','cuts'], ['month','2027-02']]);
  assert.deepEqual([...cut.querySelectorAll('[aria-label="Cambiar de corte"] a')].map(link => link.getAttribute('href')),
    ['/billing?view=cuts&month=2027-01','/billing?view=cuts&month=2027-03']);
  const estimate = cut.querySelector('details');
  assert.equal(estimate.open, false); estimate.querySelector('summary').click(); assert.equal(estimate.open, true);
  assert.match(estimate.textContent, /10 días/); assert.match(estimate.textContent, /Local <Norte>/);
  assert.equal(cut.querySelector('norte, form[method="post"]'), null);
  assert.equal(cut.querySelector('.wallet-cut-records a').getAttribute('href'), '/billing?view=charges');
  assert.equal(cut.querySelector('.wallet-cut-records time').dateTime,'2027-02-15');
  assert.match(cut.querySelector('.wallet-cut-records time').parentElement.textContent,/Vence hoy/);
  const regular={kind:'PLAN',name:'Lealtad',walletMinor:500,otherMinor:0,branchCount:1,branchNames:['Centro']};
  const opening={kind:'BRANCH_OPENING',name:'Alta de local',walletMinor:161,otherMinor:0,branchCount:1,branchNames:['Local <Norte>']};
  function forecast(lines){
    return dom(walletCutPage({cut:period.cut,latest:period.cut},{cut:period.cut,available:true,lines,bills:[]})).document.querySelector('.wallet-cut');
  }
  const one=forecast([regular,opening]);
  assert.match(one.querySelector('.billing-plan-price').textContent,/6,61/);
  const split=one.querySelector('.wallet-cut-breakdown');
  assert.equal(split.closest('details'),null);
  assert.deepEqual([...split.querySelectorAll('dt')].map(dt=>dt.textContent),['Plan de Wallet','Apertura de Local <Norte>']);
  assert.equal(split.querySelector('norte'),null);
  const two=forecast([regular,opening,{...opening,walletMinor:81,branchNames:['Sur']}]);
  assert.match(two.querySelector('.wallet-cut-breakdown').textContent,/Apertura de 2 sucursales.*2,42/);
  const annual=forecast([opening]);
  assert.match(annual.querySelector('.billing-plan-price + p').textContent,/Apertura de Local <Norte>/);
  assert.equal(annual.querySelector('.wallet-cut-breakdown'),null);
  const historical=forecast([regular,{...opening,kind:undefined,name:'Alta de Norte'}]);
  assert.equal(historical.querySelector('.wallet-cut-breakdown'),null);
  assert.match(historical.querySelector('.billing-plan-price').textContent,/6,61/);

  const invoice = account.invoices[0];
  const invoices = [
    { ...invoice, description: 'Wallet de enero', walletDue: true, dueOn: '2027-02-15' },
    { ...invoice, description: 'Contenido de enero', dueOn: '2027-02-15' },
    { ...invoice, description: 'Cargo antiguo', walletDue: true, dueOn: '2026-11-15' },
    { ...invoice, description: 'Cargo posterior', walletDue: true, dueOn: '2027-08-15' }
  ];
  const ownerCharges = dom(accountPage({kind:'OWNER'}, {...account, today:'2027-02-06', invoices}, '/billing', '', {}, {view:'charges'})).document;
  const links = ownerCharges.querySelectorAll('.owner-invoice details a');
  assert.equal(links.length, 1);
  assert.equal(links[0].getAttribute('href'), '/billing?view=cuts&month=2027-02');
  assert.equal(links[0].closest('article').querySelector('h3').textContent, 'Wallet de enero');
  const bill={id:invoiceId,name:'Apertura <Norte>',issued:161,paid:0,void:true,dueOn:'2027-02-15',hasPayments:true};
  const list=dom(walletCutBills([bill,{...bill,void:false,hasPayments:false,name:'Sin abonos'},{...bill,id:null,name:'Cargo antiguo'}],account.today,base)).document;
  const proofs=list.querySelectorAll('.wallet-cut-charges a');
  assert.equal(proofs.length,1);
  assert.equal(proofs[0].pathname,base+'/charges/'+invoiceId+'/payments');
  assert.match(proofs[0].closest('li').textContent,/Anulado/);
  const reversed={id:paymentId,reference:'Pago por ambas sucursales',paidOn:'2027-02-07',amountMinor:661,appliedMinor:161,reversed:true};
  const history=dom(chargePaymentsPage({bill,payments:[reversed],next:null},base,company,null)).document;
  assert.equal(history.querySelector('.wallet-cut nav'),null);
  assert.equal(history.querySelector('.wallet-cut-charges a').search,'?charge='+invoiceId);
  assert.match(history.querySelector('.wallet-cut-charges li').textContent,/1,61Abono revertido.*6,61/);
  assert.deepEqual([...history.querySelectorAll('.closing-totals dd')].map(el=>el.textContent.match(/[\d,]+/)[0]),['1,61','0,00','0,00']);
  const data={q:'Taller & Sol',view:'overdue',company:company.id,page:0,size:20,total:21,
    counts:{open:24,overdue:21,today:1,upcoming:2,unverified:1},totals:[{currency:'USD',balance:1161,overdue:661}],
    rows:[{id:company.id,name:'Taller <Sol>',state:'overdue',due:'2027-01-15',balance:1161,overdue:661,first:500,currency:'USD'}]};
  const collections=dom(collectionListPage(data)).document.querySelector('.wallet-collection-list');
  const filter=collections.querySelector('[aria-current="page"]');
  assert.equal(filter.textContent.trim(),'Vencidos 21');
  assert.equal(filter.href.includes('view=overdue'),true);
  assert.equal(collections.querySelector('form').method,'get');
  assert.equal(collections.querySelector('[name=q]').value,data.q);
  assert.equal(collections.querySelector('li h3').textContent,'Taller <Sol>');
  assert.equal(collections.querySelector('li a').getAttribute('href'),base+'?view=wallet');
  assert.deepEqual([...collections.querySelectorAll('dd')].map(el=>el.textContent.match(/[\d,]+/)[0]),['11,61','6,61']);
  for(const link of collections.querySelectorAll('nav a, [role=status] a')){
    assert.equal(new URL(link.href).searchParams.get('q'),data.q);
    assert.equal(new URL(link.href).searchParams.get('company'),company.id);
  }
  assert.equal(new URL(collections.querySelector('.workday-paging a').href).searchParams.get('page'),'1');
  const unavailable=dom(collectionListPage({...data,view:'unverified',rows:[{...data.rows[0],state:'unverified'}],totals:[]})).document;
  assert.equal(unavailable.querySelector('.collection-rows a').pathname,base);
  assert.equal(unavailable.querySelector('.collection-totals'),null);
  const owner={kind:'OWNER',csrf:'prueba'}, quote={invoiceId,description:'Video <Enero>',dueOn:'2027-02-15',today:'2027-02-04',currency:'USD',remainingMinor:500,walletCut:false};
  const report=dom(reportForm(owner,quote)), form=report.document.querySelector('.transfer-form');
  assert.equal(form.elements.amount.value,'5.00'); assert.equal(form.elements.paidOn.value,quote.today);
  assert.equal(form.checkValidity(),false); assert.match(form.elements.reference.labels[0].textContent,/Referencia/);
  assert.equal(form.querySelector('button').disabled,false); // Native required validation before JavaScript loads.
  run(report);
  const type=(field,value)=>{field.value=value;field.dispatchEvent(new report.Event('input',{bubbles:true}));};
  assert.equal(form.querySelector('button').disabled,true);
  type(form.elements.reference,'   '); assert.equal(form.querySelector('button').disabled,true);
  type(form.elements.reference,'001-CAFÉ'); type(form.elements.amount,'1,25'); assert.equal(form.querySelector('button').disabled,false);
  type(form.elements.amount,'5,01'); assert.equal(form.querySelector('button').disabled,true);
  const hint=report.document.getElementById(form.elements.amount.getAttribute('aria-describedby'));
  assert.match(hint.textContent,/hasta .*5,00/);assert.equal(form.elements.amount.getAttribute('aria-invalid'),'true');
  const partial=dom(reportForm(owner,{...quote,pendingMinor:200}));
  run(partial);
  const remaining=partial.document.querySelector('.transfer-form').elements.amount;
  assert.equal(remaining.value,'3.00');
  const calc=partial.document.querySelector('[data-remainder]');
  assert.equal(calc.textContent,'$0,00');
  partial.document.querySelector('[data-use-part]').click();
  assert.equal(remaining.value,'');
  assert.equal(calc.textContent,'—');
  remaining.value='1,07';remaining.dispatchEvent(new partial.Event('input',{bubbles:true}));
  assert.equal(calc.textContent,'$1,93');
  partial.document.querySelector('[data-use-full]').click();
  assert.equal(remaining.value,'3.00');assert.equal(calc.textContent,'$0,00');
  partial.document.querySelector('[data-use-part]').click();
  assert.equal(remaining.value,'1,07');
  remaining.value='3,01';remaining.dispatchEvent(new partial.Event('input',{bubbles:true}));
  assert.equal(remaining.getAttribute('aria-invalid'),'true');
  assert.match(partial.document.getElementById('amount-help').textContent,/hasta .*3,00/);
  type(form.elements.amount,'0');assert.equal(form.querySelector('button').disabled,true);
  type(form.elements.amount,'5.00'); assert.match(hint.textContent,/abono/);
  assert.equal(form.elements.amount.hasAttribute('aria-invalid'),false);
  type(form.elements.paidOn,'2027-02-05'); assert.equal(form.querySelector('button').disabled,true);
  type(form.elements.paidOn,quote.today); assert.equal(form.querySelector('button').disabled,false);
  assert.ok(dom(reportForm(owner,{...quote,walletCut:true})).document.querySelector('[name=amount]').readOnly);
  const settled=dom(reportForm(owner,{...quote,remainingMinor:0},{},'La referencia ya tiene un comprobante.')).document;
  assert.match(settled.querySelector('[role=alert]').textContent,/comprobante/);
  assert.ok(settled.querySelector('a[href="/billing?view=payments"]'));assert.equal(settled.querySelector('.transfer-form'),null);
  const row={...quote,id:randomUUID(),paidOn:quote.today,reference:'Banco <001>',amountMinor:500,state:'PENDING'};
  const review=dom(transferHistory(actor,base,{rows:[row],hasMore:false})); run(review);
  const checkForm=review.document.querySelector('.transfer-review form');
  assert.equal(checkForm.querySelector('button').disabled,true); checkForm.elements.confirm.click();
  assert.equal(checkForm.querySelector('button').disabled,false);
  const fix=review.document.querySelector('.transfer-review details'); fix.querySelector('summary').click();
  assert.equal(fix.open,true);const why=fix.querySelector('textarea');why.value='Solo  ';why.dispatchEvent(new review.Event('input',{bubbles:true}));assert.equal(fix.querySelector('button').disabled,true);
  why.value='Falta un dígito';why.dispatchEvent(new review.Event('input',{bubbles:true}));assert.equal(fix.querySelector('button').disabled,false);
  const declined={...row,state:'DECLINED',reason:'Revisa <referencia>'};
  const filterPage=dom(transferHistory(owner,'/billing',{rows:[row,{...declined,id:randomUUID(),reference:'AÑO-001'}],hasMore:true}));
  const ledger=filterPage.document;
  assert.ok(ledger.querySelector('.pay-tools').hidden);
  run(filterPage);
  const search=ledger.querySelector('.pay-search input[type=search]');
  search.value='ano-001';search.dispatchEvent(new filterPage.Event('input',{bubbles:true}));
  assert.equal(ledger.querySelectorAll('[data-entry]:not([hidden])').length,1);
  assert.equal(ledger.querySelector('[data-entry=DECLINED]').hidden,false);
  assert.equal(ledger.querySelector('[data-filter=PENDING] span').textContent,'0');
  assert.equal(ledger.querySelector('[data-filter=DECLINED] span').textContent,'1');
  ledger.querySelector('[data-filter=PENDING]').click();
  assert.match(ledger.querySelector('[data-match]').textContent,/Sin coincidencias/);
  ledger.querySelector('[data-clear]').click();
  assert.equal(ledger.querySelectorAll('[data-entry]:not([hidden])').length,2);
  assert.equal(search.value,'');
  assert.ok(!filterPage.location.href.includes('001'));
  const reviewList=dom(transferHistory(actor,base,{rows:[row,{...declined,id:randomUUID()}],hasMore:true}));
  run(reviewList);
  const findTransfer=reviewList.document.querySelector('.pay-search input');
  findTransfer.value='Verifiqué';findTransfer.dispatchEvent(new reviewList.Event('input'));
  assert.equal(reviewList.document.querySelectorAll('[data-entry]:not([hidden])').length,0);
  findTransfer.value='banco 5.00';findTransfer.dispatchEvent(new reviewList.Event('input'));
  assert.equal(reviewList.document.querySelectorAll('[data-entry]:not([hidden])').length,2);
  const waiting=dom(transferHistory(owner,'/billing',{rows:[{...declined,chargeOpen:true,waitsForReview:true}],hasMore:false})).document;
  assert.match(waiting.querySelector('.transfer-item').textContent,/Hay otra transferencia en revisión/);
  assert.doesNotMatch(waiting.querySelector('.transfer-item').textContent,/Corregir y volver a informar/);
  const ownerNotices=dom(transferHistory(owner,'/billing',{rows:[declined],hasMore:false},{sent:row.id})).document;
  assert.equal(ownerNotices.querySelector('.transfer-workspace [aria-current=page]').textContent,'Transferencias');
  assert.equal(ownerNotices.querySelector('.transfer-reason').textContent,'Motivo Revisa <referencia>');
  assert.equal(ownerNotices.querySelector('.transfer-review, referencia'),null);
  assert.equal(new URL(ownerNotices.querySelector('.transfer-item a').href).searchParams.get('previous'),row.id);
  assert.match(ownerNotices.querySelector('.transfer-workspace [role=status]').textContent,/Aviso recibido/);
  assert.doesNotMatch(transferActivityCard({...row,pending:2},'/billing'),/5,00/);
  const changedAt='2027-02-05T16:00:00Z', correctionNotice={...declined,changedAt}, pending={...row,id:randomUUID(),changedAt:'2027-02-06T16:00:00Z'};
  const updates=dom(transferActivityCard({...row,pending:2},'/billing',{transferUpdates:[pending,correctionNotice]})).document;
  assert.equal(updates.querySelector('h2').textContent,'Lúmina pidió una corrección');
  assert.equal(new URL(updates.querySelector('.transfer-update a').href).searchParams.get('previous'),correctionNotice.id);
  assert.match(updates.querySelector('.transfer-update').textContent,/Referencia/);
  const correction=dom(reportForm(owner,{...quote,draft:{reason:'Verifica el dígito <final>'}},{previous:correctionNotice.id,amount:'1.61',reference:'012-Ä',paidOn:quote.today})).document;
  assert.equal(correction.querySelector('.transfer-feedback p').textContent,'Verifica el dígito <final>');
  assert.equal(correction.querySelector('[name=previous]').value,correctionNotice.id);
  assert.equal(correction.querySelector('.transfer-form button').textContent,'Enviar corrección');
  const old=dom(transferHistory(owner,'/billing',{rows:[{...correctionNotice,replacementId:pending.id}],hasMore:false})).document;
  assert.equal(old.querySelector('.transfer-state').textContent,'Corrección enviada');
  assert.equal(old.querySelector('.transfer-item a').hash,'#transfer-'+pending.id);
  const uncertain=dom(transferHistory(owner,'/billing',{rows:[{...correctionNotice,laterReportId:pending.id}],hasMore:false})).document;
  assert.match(uncertain.querySelector('.transfer-item').textContent,/aviso posterior/);
  assert.ok(uncertain.querySelector('.transfer-item a[href*="/new?"]'));
  const paid=dom(transferHistory(owner,'/billing',{rows:[{...correctionNotice,chargeOpen:false}],hasMore:false})).document;
  assert.equal(paid.querySelector('.transfer-item a[href*="/new?"]'),null);
  assert.deepEqual(errors, []);
  console.log('LUMINA_BILLING_DOM_PASS: state consequences, native validation, retained retry, explicit print, owner statement navigation and invoice detail');
} finally { for (const window of windows) window.close(); }

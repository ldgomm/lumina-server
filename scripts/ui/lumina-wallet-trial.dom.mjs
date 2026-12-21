import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {priorWalletTrial, agency, documentFor, password, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import { lastTrialDay, trialDate, trialEnd } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/trial.mjs';
import { firstStatement } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/calendar.mjs';
import { localDay } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';

const {JSDOM}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const cleanups=[];
const t={after:fn=>cleanups.push(fn)};
try {
  const native=await fakeLoyalty(t);
  const world=await portal(t,native.origin,{platformToken:native.platformToken});
  const admin=await agency(world);
  const client=world.session();
  async function screen(path,viewer=client) {
    const page=await viewer.get(path);
    assert.equal(page.status,200,path);
    const dom=new JSDOM(page.body,{url:world.origin+path});
    cleanups.push(()=>dom.window.close());
    return dom.window.document;
  }
  const home=await screen('/');
  const entry=home.querySelector('.hero a[href="#loyalty"]');
  assert.match(entry.textContent,/Primer mes gratis/);
  const wallet=home.querySelector(entry.hash).closest('article');
  assert.match(wallet.querySelector('h3').textContent,/primer mes de Wallet es gratis/);
  const registerLink=wallet.querySelector('a');
  const registration=await screen(registerLink.pathname+registerLink.search);
  const preference=registration.querySelector('form input[name=service]').value;
  assert.equal(preference,'WALLET');
  const document=documentFor('trial-dom');
  const signup=await client.post('/register',{company:'Café de prueba',name:'Persona de prueba',category:'CAFE',document,ruc:document+'001',
    phone:'0991234567',password,consent:'yes',service:preference});
  assert.equal(signup.status,303);
  const welcome=await screen(signup.location);
  assert.equal(welcome.querySelector('input[name=service]:checked').value,'WALLET');
  await client.post('/welcome',{service:'LATER'});
  const journey=await screen('/home');
  const banner=journey.querySelector('section[data-wallet-status="TRIAL_AVAILABLE"]');
  assert.match(banner.querySelector('h2').textContent,/primer mes de Wallet es gratis/);
  const december=journey.querySelector('.courtesy-notice');
  if(december)assert.ok(banner.compareDocumentPosition(december)&4);
  const checkout=await screen(banner.querySelector('a').pathname);
  const lastDay=trialDate(lastTrialDay(trialEnd(localDay())));
  const facts=checkout.querySelector('.wallet-facts');
  assert.ok(facts.textContent.includes(lastDay));
  const comparison=checkout.querySelector('[aria-labelledby="after-trial"]');
  assert.deepEqual([...comparison.querySelectorAll('article h3')].map(x=>x.textContent),['Wallet mensual','Wallet anual']);
  assert.deepEqual([...comparison.querySelectorAll('.wallet-price')].map(x=>x.textContent.match(/\d+,\d+/)[0]),['5,00','50,00']);
  const choices=[...comparison.querySelectorAll('form[action="/plans/request"]')];
  assert.equal(choices.length,2);
  for(const offer of choices)assert.equal(offer.elements.start_when.value,'AFTER_TRIAL');
  const explanation=comparison.querySelector('details');assert.equal(explanation.open,false);
  explanation.querySelector('summary').click();assert.equal(explanation.open,true);assert.match(explanation.textContent,/primer cargo sería/);
  assert.equal(checkout.querySelector('form[action="/plans/wallet/choice"]'),null);
  const links=[...checkout.querySelectorAll('.wallet-hero a[href^="#oferta-"]')];
  assert.deepEqual(links.map(a=>checkout.querySelector(a.hash+' h3').textContent),['Wallet mensual','Wallet anual']);
  async function catalogScreen(){
    const response=await client.get('/plans?view=catalog');
    assert.equal(response.status,200);
    const dom=new JSDOM(response.body,{url:world.origin+'/plans',runScripts:'outside-only'});
    cleanups.push(()=>dom.window.close());
    const doc=dom.window.document;
    const script=doc.querySelector('script[src*="packages.js"]');
    const asset=await client.get(script.getAttribute('src'));assert.equal(asset.status,200);
    dom.window.eval(asset.body);
    return doc;
  }
  const empty=await catalogScreen();
  assert.equal(empty.querySelector('[data-catalog-filters]').hidden,true);
  assert.equal(empty.querySelector('[data-catalog-empty]').hidden,true);
  assert.match(empty.querySelector('.package-grid').textContent,/Todavía no hay ofertas publicadas/);
  assert.equal((await admin.post('/plans',{catalog_version:'SIMPLE',name:'Lealtad',term:'MONTHLY',price_type:'FIXED',price:'5',WALLET:'1',confirm_offer:'yes'})).status,303);
  const catalog=await catalogScreen(),card=catalog.querySelector('[data-package]');
  assert.equal(card.querySelector('h3').textContent,'Lealtad');
  assert.match(card.querySelector('.package-price').textContent,/5,00.*por mes/);
  assert.match(card.textContent,/1 sucursal × .*5,00 por sucursal/);
  assert.equal(card.querySelector('[data-package-quantity]'),null);
  const direct=card.querySelector('button[type=submit]');
  assert.equal(direct.textContent,'Revisar Lealtad');
  assert.equal(direct.form.getAttribute('action'),'/plans/request');
  assert.equal(direct.form.elements.start_when.value,'AFTER_TRIAL');
  assert.ok(direct.form.elements._csrf.value);
  const area=catalog.querySelector('[name=catalog_area]'),term=catalog.querySelector('[name=catalog_term]');
  for(const [field,value,count] of [[area,'WALLET',1],[term,'MONTHLY',1],[term,'ANNUAL',0]]){
    field.value=value;field.dispatchEvent(new catalog.defaultView.Event('change',{bubbles:true}));
    assert.equal(card.hidden,!count);
    assert.equal(catalog.querySelector('[data-catalog-empty]').hidden,Boolean(count));
    assert.ok(catalog.querySelector('[data-catalog-count]').textContent.startsWith(String(count)));
  }
  catalog.querySelector('[data-clear-filters]').click();
  assert.equal(card.hidden,false);assert.equal(catalog.querySelector('[data-catalog-empty]').hidden,true);
  assert.equal((await admin.post('/plans',{catalog_version:'SIMPLE',name:'Contenido con Wallet',term:'MONTHLY',price_type:'FIXED',price:'25',other_price:'20',VIDEO:'1',WALLET:'1',confirm_offer:'yes'})).status,303);
  const combined=await catalogScreen(),cart=combined.querySelector('.package-selection');
  const bundle=[...combined.querySelectorAll('[data-package]')].find(c=>c.dataset.name==='Contenido con Wallet');
  const full=bundle.querySelector('button[form]'),immediate=bundle.querySelector('[data-package-quantity]');
  const cartSubmit=cart.querySelector('.selection-summary button[type=submit]');
  assert.match(bundle.textContent,/25,00 por mes con Wallet incluido/);
  assert.ok(bundle.dataset.areas.split(' ').includes('WALLET'));
  assert.equal(immediate.form,cart);assert.notEqual(full.form,cart);
  assert.equal(cartSubmit.disabled,true);assert.equal(full.disabled,false);
  immediate.value='1';immediate.dispatchEvent(new combined.defaultView.Event('input',{bubbles:true}));
  assert.equal(cartSubmit.disabled,false);
  // The browser must submit the offer's own form even when its button is inside the cart.
  for(const doc of [combined,await screen('/plans')]){
    const control=doc.getElementById(bundle.id).querySelector('button[form]');
    let submitted=null;
    doc.addEventListener('submit',event=>{event.preventDefault();submitted=event.target;assert.equal(event.submitter,control);},{once:true});
    assert.ok(control.form.checkValidity());control.click();
    assert.equal(submitted,control.form);assert.notEqual(submitted,doc.querySelector('.package-selection'));
  }
  const deferredFields=Object.fromEntries(new combined.defaultView.FormData(full.form));
  assert.equal(deferredFields.start_when,'AFTER_TRIAL');assert.equal(deferredFields['qty_'+bundle.id.slice(6)],'1');
  assert.equal(Object.keys(deferredFields).filter(k=>k.startsWith('qty_')).length,1);
  const draft=await client.post(full.form.getAttribute('action'),deferredFields);
  assert.equal(draft.status,303);assert.match((await client.get(draft.location)).body,/Contenido con Wallet/);
  assert.equal(world.db.get('SELECT COUNT(*) n FROM wallet_trials').n,0);
  assert.equal(world.db.get('SELECT COUNT(*) n FROM wallet_schedules').n,0);
  const resume=(await catalogScreen()).querySelector('#'+bundle.id+' a[href^="/plans/orders/"]');
  assert.equal(resume.getAttribute('href'),draft.location);
  assert.equal((await client.post(draft.location+'/cancel',{revision:'1',reason:'Revisar otro paquete después.'})).status,303);
  priorWalletTrial(world.db,world.db.get('SELECT id FROM companies').id);
  const paused=await screen('/plans/wallet');
  const resumeForm=paused.querySelector('form[action="/plans/wallet/choice"]');
  assert.equal(resumeForm.elements.choice.value,'start');
  assert.equal((await client.post(resumeForm.getAttribute('action'),{choice:'start',confirm:'yes'})).status,303);
  const workspace=await screen('/wallet?section=sales');
  assert.ok(workspace.querySelector('[data-wallet-status]').textContent.includes(lastDay));
  assert.equal(workspace.querySelector('.wallet-plan-link').pathname,'/plans/wallet');
  for(const path of ['/plans','/plans?view=agreements','/plans?view=orders']) {
    for(const viewer of [client,admin]){
      const page=await screen(path,viewer);
      assert.equal(page.querySelector('[href*="black-friday"],[src*="black-friday"],[src*="wallet-season"]'),null);
    }
  }
  // Refresh the existing card, preserving keyboard focus and the service screen.
  await client.post('/services/activate',{service:'SOCIAL'});
  const content=await client.get('/content');
  const live=new JSDOM(content.body,{url:world.origin+'/content',runScripts:'outside-only',pretendToBeVisual:true});
  cleanups.push(()=>live.window.close());
  const win=live.window,screenDoc=win.document,panel=screenDoc.querySelector('[data-wallet-status]'),action=panel.querySelector('a');
  const initial=JSON.parse((await client.get('/plans/wallet/status')).body);
  let updated={...initial,key:'PAYMENT_DUE',title:'Pago pendiente',facts:[{label:'Fecha límite de pago',day:'2027-03-15',value:'15 de marzo de 2027'}],
    href:'/billing?view=charges#pago-wallet',action:'Ver pago de Wallet',attention:true,canOpen:false};
  let calls=0,tick;
  win.fetch=async(path,options)=>{
    assert.equal(path,'/plans/wallet/status');assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');
    calls++;if(!updated)throw Error('Sin conexión');
    return {ok:true,status:200,json:async()=>updated};
  };
  win.setInterval=(fn,ms)=>{assert.equal(ms,60000);tick=fn;return 1;};
  win.eval(readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/wallet-status.js',import.meta.url),'utf8'));
  action.focus();assert.equal(calls,0);await tick();assert.equal(calls,0);
  const refresh=async()=>{screenDoc.dispatchEvent(new win.Event('visibilitychange'));await new Promise(resolve=>setImmediate(resolve));};
  await refresh();
  assert.equal(panel.dataset.walletStatus,'PAYMENT_DUE');assert.equal(panel.querySelector('time').dateTime,'2027-03-15');
  assert.equal(action.hash,'#pago-wallet');assert.equal(screenDoc.activeElement,action);
  assert.equal(action.pathname,'/billing');
  updated={...updated,title:'Transferencia de Wallet en revisión',note:'Lúmina está verificando el ingreso.',href:'/billing/transfers',action:'Ver mis transferencias'};
  await refresh();assert.equal(action.pathname,'/billing/transfers');assert.equal(action.textContent,'Ver mis transferencias');assert.equal(screenDoc.activeElement,action);
  updated={...updated,href:'/billing?view=charges#mis-cargos',action:'Ver mis otros cargos'};
  await refresh();assert.equal(action.hash,'#mis-cargos');
  updated=null;await refresh();
  assert.match(panel.querySelector('.wallet-status-note').textContent,/última consulta/);
  updated=initial;await refresh();assert.equal(panel.dataset.walletStatus,'TRIAL_ACTIVE');assert.equal(action.pathname,'/plans/wallet');
  const published=(await catalogScreen()).getElementById(card.id).querySelector('button[form]');
  const booking=await client.post(published.form.getAttribute('action'),Object.fromEntries(new catalog.defaultView.FormData(published.form)));
  assert.equal(booking.status,303);
  const agreement=await screen(booking.location);
  const accept=agreement.querySelector('form.wallet-confirm');
  const consent=Object.fromEntries(new agreement.defaultView.FormData(accept));
  assert.equal(accept.checkValidity(),false);
  assert.equal(accept.elements.confirm.checked,false);
  assert.match(accept.textContent,/Acepto los términos de uso y cobro de Wallet/);
  assert.ok(accept.textContent.includes('activación automática el '+trialDate(trialEnd(localDay()))));
  assert.equal(accept.querySelector('a').getAttribute('href'),'/terms#wallet-plan');
  assert.equal((await client.post(accept.getAttribute('action'),consent)).status,400);
  assert.equal(world.db.get('SELECT COUNT(*) AS n FROM wallet_schedules').n,0);
  accept.elements.confirm.click();
  assert.equal(accept.checkValidity(),true);
  assert.equal((await client.post(accept.getAttribute('action'),{...consent,confirm:'yes'})).status,303);
  const ownerCompany=world.db.get('SELECT id,loyalty_tenant FROM companies WHERE name=?','Café de prueba');
  native.branches.get(ownerCompany.loyalty_tenant).push({id:crypto.randomUUID(),name:'Segunda sucursal'});
  const expected=firstStatement(trialEnd(localDay()),1000);
  for(const [path,viewer] of [['/plans/wallet',client],['/billing',client],['/admin/businesses/'+ownerCompany.id+'?view=wallet',admin]]){
    const summary=await screen(path,viewer),box=summary.querySelector('section[aria-label="Primer cargo estimado"]');
    assert.ok(box,path);assert.equal(box.closest('details,[hidden],[aria-hidden="true"]'),null,path);
    assert.ok(box.querySelector('.billing-plan-price').textContent.includes((expected.amount/100).toFixed(2).replace('.',',')));
    assert.match(box.textContent,/2 sucursales/);
    assert.deepEqual([...box.querySelectorAll('dl time')].map(time=>time.dateTime),[expected.cut,expected.due]);
    assert.equal(box.querySelector('form,button'),null);
  }
  const signed=await screen(booking.location);
  const currentLink=signed.querySelector('a[href="/plans/wallet#after-trial"]');
  assert.ok((await screen(currentLink.pathname)).getElementById(currentLink.hash.slice(1)));
  const membership=await screen('/plans/wallet');
  const pause=membership.querySelector('#wallet-changes form.wallet-trial-pause');
  assert.equal(pause.closest('details').querySelector('summary').textContent,'Pausar mi prueba');
  assert.match(pause.querySelector('legend').textContent,/Lealtad/);
  const alternatives=[...pause.querySelectorAll('input[type="radio"]')];
  assert.deepEqual(alternatives.map(input=>input.value),['keep','cancel']);
  assert.ok(alternatives.every(input=>input.required && !input.checked && input.labels.length===1));
  assert.equal(pause.checkValidity(),false);
  const enhanced=new JSDOM(pause.outerHTML,{url:world.origin+'/plans/wallet',runScripts:'outside-only'});
  cleanups.push(()=>enhanced.window.close());
  enhanced.window.eval(readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/lumina.js',import.meta.url),'utf8'));
  const enhancedForm=enhanced.window.document.querySelector('form');
  const submit=enhancedForm.querySelector('button');
  assert.equal(submit.disabled,true);
  enhancedForm.querySelector('label').click();
  assert.equal(submit.disabled,false);
  enhancedForm.reset();
  enhanced.window.dispatchEvent(new enhanced.window.Event('pageshow'));
  assert.equal(submit.disabled,true);
  for(const option of alternatives){
    option.labels[0].click();
    assert.equal(pause.checkValidity(),true);
    assert.equal(new membership.defaultView.FormData(pause).get('continuation'),option.value);
  }
  const decision=Object.fromEntries(new membership.defaultView.FormData(pause));
  assert.equal((await client.post(pause.getAttribute('action'),decision)).status,303);
  const after=await screen('/plans/wallet');
  assert.match(after.querySelector('.wallet-hero h2').textContent,/prueba está en pausa/);
  assert.match(after.getElementById('wallet-changes').textContent,/Aún no tienes un plan de pago programado/);
  const returning=world.session(),returnDoc=documentFor('renewal-dom');
  assert.equal((await returning.post('/register',{company:'Café con suscripción',name:'Dueña',category:'CAFE',document:returnDoc,
    ruc:returnDoc+'001',phone:'0991234567',password,consent:'yes'})).status,303);
  await returning.get('/welcome');await returning.post('/welcome',{service:'LATER'});
  const returningId=world.db.get('SELECT id FROM companies WHERE name=?','Café con suscripción').id;
  world.db.run('INSERT INTO wallet_trials VALUES(?,?,?)',returningId,'2020-01-01','2020-02-02');
  const subscribe=await screen('/plans/wallet',returning);
  const lealtad=world.db.get('SELECT id FROM plans WHERE name=?','Lealtad').id;
  const choose=subscribe.querySelector('input[name="qty_'+lealtad+'"]').form;
  const chosen=await returning.post(choose.getAttribute('action'),Object.fromEntries(new subscribe.defaultView.FormData(choose)));
  assert.equal(chosen.status,303);
  const payment=await screen(chosen.location,returning),signature=payment.querySelector('form.wallet-confirm');
  assert.equal((await returning.post(signature.getAttribute('action'),{...Object.fromEntries(new payment.defaultView.FormData(signature)),confirm:'yes'})).status,303);
  const activePlan=await screen('/plans/wallet',returning);
  const stop=activePlan.querySelector('#wallet-changes form[action="/plans/wallet/stop"]'),details=stop.closest('details');
  assert.equal(details.open,false);details.querySelector('summary').click();assert.equal(details.open,true);
  const billingFacts=details.querySelector('.wallet-closing-amounts');
  assert.equal(billingFacts.getAttribute('aria-label'),'Saldo y próximo corte');assert.equal(billingFacts.querySelectorAll('dt').length,2);
  assert.equal(stop.checkValidity(),false);stop.elements.confirm.click();assert.equal(stop.checkValidity(),true);
  assert.equal((await returning.post(stop.getAttribute('action'),Object.fromEntries(new activePlan.defaultView.FormData(stop)))).status,303);
  const ending=await screen('/plans/wallet',returning),changes=ending.querySelector('#wallet-changes');
  const again=changes.querySelector('form[action="/plans/request"]');
  assert.equal(again.closest('details,[hidden]'),null);assert.equal(again.querySelector('button').textContent,'Revisar continuidad de Lealtad');
  assert.equal(again.elements.continue_on.value,stop.elements.until.value);assert.equal(changes.querySelector('form[action="/plans/wallet/stop"]'),null);
  console.log('LUMINA_WALLET_TRIAL_DOM_PASS');
} finally {
  for(const cleanup of cleanups.reverse())await cleanup();
}

import {documentFor} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
// Real portal/session/bridge and browser scripts; native engine responses use fictional fixtures.
// This verifies DOM interaction, not physical Wallet installation or browser layout.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {agency,owner,colleague,portal,teamRevision} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
const {JSDOM,VirtualConsole}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const cleanups=[],errors=[],checks=[],t={after:f=>cleanups.push(f)};
const source=(name,native=false)=>readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/'+(native?'presentation/loyalty/':'lumina/presentation/assets/')+name,import.meta.url),'utf8');
function dom(html,url){
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const w=new JSDOM(html.replace(/<script\b[^>]*src[^>]*><\/script>/g,''),{url,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc}).window;
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.Request=Request;w.Headers=Headers;w.ResizeObserver=class{observe(){}disconnect(){}};w.confirm=()=>false;cleanups.push(()=>w.close());return w;
}
function load(w,name,native=false){const script=w.document.createElement('script');script.textContent=source(name,native);w.document.head.append(script);}
async function settle(predicate){for(let i=0;i<200;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('UI not ready: '+errors.join('; '));}
const reward={id:'reward-fixture',programId:'program-fixture',name:'Premio de prueba',active:true,cost:1,version:1};
const fixture={programs:[{id:'program-fixture',version:1,config:{name:'Visitas',kind:'STAMPS',active:true,minimumSpendMinor:100,stampsPerPurchase:1,branchIds:[]}}],rewards:[reward],member:{member:{id:'member-fixture',name:'Persona ficticia',cardCode:'FICTIONAL-CARD',revision:1},balances:[{programId:'program-fixture',name:'Visitas',kind:'STAMPS',available:3}],rewards:[reward]}};
try{
 const native=await fakeLoyalty(t,null,fixture),world=await portal(t,native.origin,{platformToken:native.platformToken});await agency(world);
 const business=await owner(world,'Negocio ficticio','9'),person=await colleague(world,business.client,{name:'Caja de prueba',document:documentFor('caja-dom@example.test')});
 const tenant=world.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',business.id).loyalty_tenant,branch=native.branches.get(tenant)[0].id;
 const assign=async values=>{const r=await business.client.post('/team/'+person.id+'/cashier/save',{revision:teamRevision(world,person.id),branch,...values});assert.equal(r.status,303,r.body);};
 const team=dom((await business.client.get('/team/'+person.id)).body,world.origin+'/team/'+person.id);load(team,'team.js');
 const cashForm=team.document.querySelector('form[action$="/access"]');assert.equal(cashForm.checkValidity(),true);
 const choose=mode=>{cashForm.elements.cash_mode.value=mode;cashForm.elements.cash_mode.dispatchEvent(new team.Event('change',{bubbles:true}));};
 choose('BOTH');assert.equal(cashForm.elements.cash_mode.value,'BOTH');assert.equal(cashForm.checkValidity(),true);
 let before=new team.Event('beforeunload',{cancelable:true});team.dispatchEvent(before);assert.equal(before.defaultPrevented,true);
 choose('REWARDS');assert.equal(cashForm.elements.cash_mode.value,'REWARDS');assert.equal(world.db.get('SELECT COUNT(*) n FROM cash_grants').n,0);
 checks.push('Owner operations use one selector and one Save; changing the draft never grants permissions');
 async function open(values){
  await assign(values);assert.equal((await person.session.get('/wallet')).location,'/cashier');
  const html=(await person.session.get('/cashier')).body;
  const names=[...html.matchAll(/<script defer src="\/cashier-assets\/([a-z.-]+)"/g)].map(match=>match[1]);
  assert.deepEqual(names,['app.js','scanner.js','experience.js']);
  const w=dom(html,world.origin+'/cashier');
  w.fetch=async(resource,options={})=>{
   const url=new URL(String(resource),w.location.href);assert.equal(url.origin,world.origin);
   const h=new Headers(options.headers);assert.equal(h.has('Authorization'),false);assert.equal(h.get('X-Lumina-CSRF'),person.session.csrf);h.set('Cookie',person.session.cookie);h.set('Origin',world.origin);
   return fetch(url,{...options,headers:h});
  };
  for(const name of names)load(w,name,true);
  load(w,'service-tabs.js');load(w,'cashier.js');await settle(()=>w.document.querySelector('#lookup'));
  assert.equal(w.document.querySelector('[data-tab=qr]'),null);assert.equal(w.document.querySelector('[data-tab=design]'),null);assert.equal(w.document.querySelector('#staffLogin'),null);assert.equal(w.document.querySelector('.workspace-sidebar'),null);assert.ok(w.document.querySelector('.module-track [data-tab=sales]'));assert.doesNotMatch(w.document.body.textContent,/Volver a Lúmina/);return w;
 }
 async function lookup(w){const f=w.document.querySelector('#lookup');f.elements.value.value='FICTIONAL-CARD';f.requestSubmit(f.querySelector('button'));await settle(()=>w.document.querySelector('#counterChoose')&&!f.hasAttribute('aria-busy'));}
 const w=await open({purchases:'yes',rewards:'yes'});await lookup(w);
 const account=w.document.querySelector('[data-lumina-account]');assert.equal(account.getAttribute('href'),'/account');
 const pending=w.document.querySelector('#purchase');pending.setAttribute('aria-busy','true');account.click();assert.match(w.document.querySelector('#notice').textContent,/Espera a que termine/);pending.removeAttribute('aria-busy');
 const originalLeave=w.loyaltyOperationLeave;let protectedLeave=false;w.loyaltyOperationLeave=()=>{protectedLeave=true;};account.click();assert.equal(protectedLeave,true);w.loyaltyOperationLeave=originalLeave;
 checks.push('Mi cuenta keeps the pending-operation guard; no sign-out control appears inside Caja');

 const f=w.document.querySelector('#purchase'),generate=f.querySelector('[data-reference-for="receipt"] button');
 assert.equal(generate.textContent,'Generar folio');assert.equal(f.querySelector('[data-reference-for="receipt"] select'),null);
 generate.click();assert.match(f.elements.receipt.value,/^REF-[A-F0-9]{16}$/);
 assert.equal(f.elements.description.required,false);
 f.elements.description.value='Café y pan';
 f.elements.receipt.value='FIXTURE-ONE';generate.click();assert.equal(f.elements.receipt.value,'FIXTURE-ONE');f.elements.amount.value='20';f.requestSubmit([...f.querySelectorAll('button')].find(b=>b.type==='submit'));
 await settle(()=>w.document.querySelector('#finishSimplePurchase')&&!f.hasAttribute('aria-busy'));
 assert.match(w.document.querySelector('#purchaseReview').textContent,/Café y pan/);
 const finish=w.document.querySelector('#finishSimplePurchase');finish.requestSubmit();await settle(()=>w.document.querySelector('.counter-receipt'));
 assert.match(w.document.querySelector('.counter-receipt').textContent,/Compra registrada/);assert.equal(native.calls.filter(c=>c.path==='/api/staff/purchases').length,1);assert.ok(native.calls.find(c=>c.path==='/api/staff/purchases').key);
 assert.match(w.document.querySelector('.counter-receipt').textContent,/Café y pan/);
 checks.push('Actual cashier UI → authenticated portal → restricted native bridge: customer lookup, quote, confirmation and purchase receipt');
 // Older receipts have no reward snapshot. The current card still opens through the cashier bridge.
 assert.equal(w.document.querySelector('.receipt-reward'),null);
 const cardButton=w.document.querySelector('#receiptCard'),originalFetch=w.fetch;
 const lookupCount=()=>native.calls.filter(c=>c.path==='/api/staff/members/lookup').length;
 const beforeLookup=lookupCount();
 w.fetch=async()=>{throw Error('offline');};
 cardButton.click();await settle(()=>!cardButton.disabled);
 assert.match(w.document.querySelector('.receipt-feedback').textContent,/operación está registrada/);
 w.fetch=async()=>new Response(JSON.stringify({member:{id:'diferente'}}),{status:200});
 cardButton.click();await settle(()=>!cardButton.disabled);
 assert.match(w.document.querySelector('.receipt-feedback').textContent,/confirmar la tarjeta/);
 w.fetch=(url,options)=>{
  if(String(url).endsWith('/members/lookup'))assert.deepEqual(JSON.parse(options.body),{cardCode:'FICTIONAL-CARD'});
  return originalFetch(url,options);
 };
 cardButton.click();cardButton.click();await settle(()=>w.document.querySelector('#counterChoose'));
 assert.equal(lookupCount(),beforeLookup+1);
 w.fetch=originalFetch;
 assert.equal(native.calls.filter(c=>c.path==='/api/staff/purchases').length,1);
 assert.equal(w.document.querySelector('#purchase').elements.receipt.value,'');
 assert.equal(w.document.activeElement.id,'counterWalletReward');
 fixture.redemptionWalletReward={name:'Café al séptimo sello',kind:'STAMPS',goal:7,available:'6',walletProgressMode:'AUTOMATIC'};
 w.document.querySelector('[data-counter-mode=redemption]').click();w.document.querySelector('#counterChoose').requestSubmit();await settle(()=>w.document.querySelector('#counterConfirm'));
 const confirm=w.document.querySelector('#counterConfirm');assert.equal(confirm.checkValidity(),false);confirm.elements.identityVerified.checked=true;confirm.elements.customerConfirmed.checked=true;confirm.requestSubmit();await settle(()=>w.document.querySelector('.counter-receipt'));
 assert.match(w.document.querySelector('.counter-receipt').textContent,/Canje confirmado/);assert.equal(native.calls.filter(c=>c.path==='/api/staff/counter-redemptions').length,1);
 assert.equal(w.document.querySelectorAll('.receipt-reward i.marked').length,6);
 assert.match(w.document.querySelector('.receipt-reward').textContent,/Falta 1 sello/);
 let finishLookup;
 w.fetch=(...args)=>new Promise((resolve,reject)=>{finishLookup=()=>originalFetch(...args).then(resolve,reject);});
 w.document.querySelector('#receiptCard').click();
 await settle(()=>finishLookup);w.document.querySelector('#nextCustomer').click();
 await finishLookup();await new Promise(r=>setTimeout(r,20));
 assert.equal(w.document.querySelector('.customer-counter'),null);
 assert.equal(w.document.querySelector('#value').value,'');
 assert.equal(native.calls.filter(c=>c.path==='/api/staff/counter-redemptions').length,1);
 checks.push('Direct reward redemption requires holder verification and consent, then produces its receipt');
 checks.push('A receipt can reopen only its own current card. Failed and late lookups preserve the receipt or the next customer and never repeat a sale or a redemption');
 const purchases=await open({purchases:'yes'});await lookup(purchases);assert.equal(purchases.document.querySelector('[data-counter-mode=redemption]').hidden,true);assert.equal(purchases.document.querySelector('#counterPurchase').hidden,false);
 const discount={...reward,id:'discount-first',name:'Descuento con compra',cost:3,benefit:{percentBps:1000,scope:'ITEM',group:'cafe'}};
 const currentProgram={kind:'STAMPS',programName:'Visitas de hoy',walletProgressMode:'AUTOMATIC'};
 fixture.programs[0].config.walletProgressMode='BAR';
 fixture.member.rewards.splice(0,1,{...discount,...currentProgram},{...reward,...currentProgram},
   {id:'cash-near',programId:'cash-fixture',name:'Bono de saldo',kind:'CASHBACK',programName:'Saldo por volver',walletProgressMode:'BAR',active:true,cost:500,version:1});
 fixture.member.balances.push({programId:'cash-fixture',kind:'CASHBACK',available:499});
 const rewards=await open({rewards:'yes'});await lookup(rewards);assert.equal(rewards.document.querySelector('[data-counter-mode=purchase]').hidden,true);assert.equal(rewards.document.querySelector('#counterRedemption').hidden,false);
 await settle(()=>rewards.document.querySelector('#counterPriorityAction')?.hidden===false);
 const doc=rewards.document,priority=doc.querySelector('#counterPriorityAction');
 assert.equal(doc.querySelector('#counterWalletReward').textContent,discount.name);
 assert.match(doc.querySelector('.counter-wallet-reward').textContent,/otro colaborador con permiso/);
 assert.equal(priority.dataset.reward,reward.id);assert.ok(priority.textContent.includes(reward.name));
 const first=doc.querySelector('.counter-reward-card');
 assert.equal(first.querySelector('.counter-reward-program').textContent,'Visitas de hoy');assert.equal(first.querySelector('h4').textContent,discount.name);
 assert.equal(first.querySelectorAll('.promo-stamp-example i.marked').length,3);
 assert.match(first.querySelector('.promo-stamp-example').getAttribute('aria-label'),/3 de 3 sellos/);
 assert.match(first.querySelector('.counter-shared-balance').textContent,/«Premio de prueba».*faltaría 1 sello/);
 assert.ok(first.querySelector('button').disabled);first.querySelector('button').click();assert.equal(doc.querySelector('#counterRewardSelection').textContent,'');
 doc.querySelector('#moreCounterRewards').click();
 const cash=[...doc.querySelectorAll('.counter-reward-card')].find(card=>card.querySelector('h4').textContent==='Bono de saldo');
 assert.equal(cash.querySelector('progress').getAttribute('max'),'500');assert.equal(cash.querySelector('progress').getAttribute('value'),'499');
 assert.match(cash.querySelector('.counter-reward-status').textContent,/0\.01 USD/);assert.equal(cash.querySelector('button'),null);
 priority.click();assert.match(doc.querySelector('#counterRewardSelection').textContent,/Premio de prueba/);
 assert.equal(rewards.document.querySelector('#rewardId').value,reward.id);
 assert.equal(native.calls.filter(c=>c.path==='/api/staff/counter-redemptions').length,1);
 checks.push('Cashier keeps the card winner regardless of permissions, prepares the permitted alternative without redeeming, uses the latest stamp or bar model and explains the shared balance');
 assert.equal(purchases.document.querySelector('[data-bf-summary],#createWalletBF'),null);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'LUMINA_CASHIER_DOM_PASS',checks},null,2));
}finally{for(const cleanup of cleanups.reverse())await cleanup();}

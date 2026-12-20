// DOM interaction checks; no browser rendering, live accounts or Wallet devices.
// Run with Node and jsdom installed, or set LOYALTY_TEST_JSDOM to that module.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { agency, owner, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import { loyaltyWorkspaceHtml } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/wallet-pages.mjs';
import { managementDocument } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/management-pages.mjs';
import { walletSections } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/wallet/access-policy.mjs';
const {JSDOM,VirtualConsole}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const file=(name,native=false)=>readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/'+(native?'presentation/loyalty/':'lumina/presentation/assets/')+name,import.meta.url),'utf8');
const checks=[],cleanups=[],t={after:f=>cleanups.push(f)},errors=[];
function dom(html,path='/'){
 const console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e.message));
 const d=new JSDOM(html.replace(/<script\b[^>]*src[^>]*><\/script>/g,''),{url:'https://lumina.test'+path,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:console}),w=d.window;
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.ResizeObserver=class{observe(){}disconnect(){}};w.Request=Request;w.Headers=Headers;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 cleanups.push(()=>w.close());return w;
}
function load(w,name,native=false){const script=w.document.createElement('script');script.textContent=file(name,native);w.document.head.append(script);}
const settle=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw Error('UI not ready: '+predicate+'; '+errors.join('; '));};
try{
 const l=await fakeLoyalty(t),world=await portal(t,l.origin,{platformToken:l.platformToken}),admin=await agency(world);await owner(world,'Prueba aislada','1');
 const w=dom((await admin.get('/plans/new')).body),q=s=>w.document.querySelector(s),form=q('.offer-publish-form'),field=n=>form.elements[n];
 for(const name of ['lumina.js','requests.js','packages.js','offers.js'])load(w,name);
 const edit=(name,value)=>{field(name).value=value;field(name).dispatchEvent(new w.Event('input',{bubbles:true}));};
 const click=s=>q(s).click(),submit=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 assert.equal([...w.document.querySelectorAll('[data-offer-area]')].filter(e=>!e.hidden).length,1);
 assert.equal(submit(),false);assert.equal(form.dataset.busy,undefined);assert.match(q('[data-offer-error]').textContent,/al menos/);
 edit('VIDEO','2');click('[data-offer-tab=WALLET]');edit('WALLET','1');field('wallet_gift').checked=true;field('wallet_gift').dispatchEvent(new w.Event('change',{bubbles:true}));
 click('[data-offer-tab=WEB]');edit('MAINTENANCE','1');assert.equal(field('VIDEO').value,'2');assert.match(q('[data-offer-summary]').textContent,/2 · Videos/);
 for(let i=0;i<30;i++)edit('VIDEO',String(i+1));assert.equal(w.document.querySelectorAll('[data-offer-summary]').length,1);assert.match(q('[data-offer-review]').textContent,/30 · Videos/);assert.ok(q('[data-offer-review]').innerHTML.length<2000);
 edit('VIDEO','2');assert.equal(submit(),false);assert.equal(form.dataset.busy,undefined);assert.equal(q('[data-offer-step="1"]').hidden,false);
 edit('name','Oferta de ejemplo');field('term').value='MONTHLY';edit('price','123.45');click('[data-offer-next]');assert.equal(q('[data-offer-step="2"]').hidden,false);assert.match(q('[data-offer-review]').textContent,/123[,.]45/);
 assert.equal(submit(),false);assert.equal(form.dataset.busy,undefined);field('confirm_offer').checked=true;assert.equal(submit(),true);assert.equal(form.dataset.busy,'yes');assert.equal(form.querySelector('button[type=submit]').disabled,true);
 w.dispatchEvent(new w.Event('pageshow'));assert.equal(form.dataset.busy,undefined);assert.equal(form.querySelector('button[type=submit]').disabled,false);
 click('[data-offer-prev]');click('[data-offer-prev]');click('[data-offer-tab=BRAND]');edit('IDENTITY','1');assert.equal(field('term').value,'ONE_OFF');assert.equal(q('[name=term][value=MONTHLY]').disabled,true);edit('IDENTITY','0');assert.equal(q('[name=term][value=MONTHLY]').disabled,false);
 field('price_type').value='QUOTE';field('price_type')[1].dispatchEvent(new w.Event('change',{bubbles:true}));assert.ok(field('price').disabled);assert.equal(new w.FormData(form).has('price'),false);
 checks.push('Offer wizard: selection across areas, Enter, live review, exact price, brand one-off, quote, confirmation, duplicate submit and back navigation');
 const noJS=dom((await admin.get('/plans/new')).body);assert.equal(noJS.document.querySelectorAll('[data-offer-step][hidden]').length,0);assert.equal(noJS.document.querySelectorAll('[data-offer-area][hidden]').length,0);checks.push('No-JavaScript form retains all fields and server confirmation');
 // Reuse the native administration suite’s fictional fixtures with no network.
 const source=readFileSync(new URL('./administration.spec.cjs',import.meta.url),'utf8');
 const f=runInNewContext(source.slice(source.indexOf('const business='),source.indexOf('(async()=>{'))+';({business,baseBranches,baseProfile,account,users,daily})');
 const actor={kind:'OWNER',name:'Dueña de muestra',company_id:'fictional',csrf:'fictional-csrf'},company={id:'fictional',name:f.business.name},calls=[];
 const saleId='a1054484-a8b7-4afd-b30c-167bedee8b73';
 let corrected=false;
 async function native(section,central=false,branchResponse=null){
  const html=central?managementDocument(actor,company,section):loyaltyWorkspaceHtml(actor,section,walletSections(actor),company);
  const names=[...html.matchAll(/<script defer src="\/loyalty-assets\/([a-z.-]+)"/g)].map(match=>match[1]);
  if(central)assert.deepEqual(names,['app.js','commercial.js','experience.js']);
  const win=dom(html,central?'/management/view?section='+section+'&branchId=norte&days=7'+(section==='activity'?'&kind=PURCHASE&q=caja-1':''):'/wallet');
  win.fetch=async(url,opt={})=>{
   const u=new URL(String(url),win.location.href),headers=new Headers(opt.headers);calls.push({section,path:u.pathname,query:u.search,headers});assert.equal(headers.has('Authorization'),false);assert.equal(headers.get('X-Lumina-CSRF'),'fictional-csrf');assert.equal(headers.get('X-Lumina-Company'),'fictional');
   assert.ok(u.pathname.startsWith(central?'/management-api/':'/wallet-api/'));const path=u.pathname.replace(/^\/(management|wallet)-api/,'');let data;
   if(path.endsWith('/dashboard'))data={role:'OWNER',business:f.business,branches:f.baseBranches,programs:[],rewards:[]};
   else if(path.endsWith('/access'))data={canOperate:true};
   else if(path.endsWith('/branch-directory')&&branchResponse)return branchResponse(opt,u);
   else if(path.endsWith('/branch-directory'))data={business:f.business,items:f.baseBranches,total:2,offset:0,hasMore:false,branchOffer:{hash:'vista',from:'2027-01-22',through:'2027-01-31',cut:'2027-02-01',unitMinor:500,months:1,inBase:false,amountMinor:161,branchesAfter:3,renewalMinor:1500},opening:u.searchParams.get('opening')==='1'?{cut:'2027-02-01',beforeMinor:1000,afterMinor:1161}:undefined};
   else if(path.endsWith('/business-profile'))data={business:f.business,profile:f.baseProfile,version:1,requests:[],categoryOptions:[{id:'cafe',name:'Cafetería',group:'Alimentación'}],categoryContext:{id:'cafe',name:'Cafetería',source:'CATEGORY'}};
   else if(path.endsWith('/account'))data=f.account;
   else if(path.endsWith('/correction/preview')){const change=JSON.parse(opt.body);assert.equal(change.reason,'Se anotó otro importe');data={review:'revision-1',canSave:true,before:{paidMinor:500},after:{paidMinor:change.amountMinor,benefits:[]}};}
   else if(path.endsWith('/correction')){assert.equal(JSON.parse(opt.body).review,'revision-1');assert.ok(headers.get('Idempotency-Key'));corrected=true;data={version:1};}
   else if(path.endsWith('/activity'))data={business:f.business,users:f.users,branches:f.baseBranches,total:2,hasMore:false,from:'2026-11-01T05:00:00Z',asOf:'2026-11-10T18:00:00Z',summary:{purchases:2,redemptions:0,changes:0,paidMinor:corrected?1200:1300},items:[
    {id:saleId,receipt:'CAJA-1',at:'2026-11-10T17:00:00Z',kind:'PURCHASE',actorName:'Dueña',customer:'Cliente de prueba',branch:'Norte',paidMinor:corrected?400:500,earnings:[{name:'Visitas',kind:'STAMPS',amount:1}],items:[],corrections:corrected?[{version:1,actor:'Dueña',at:'2026-11-10T18:00:00Z',before:500,after:400,reason:'Se anotó otro importe'}]:[]},
    {id:'b2054484-a8b7-4afd-b30c-167bedee8b73',receipt:'CAJA-10',at:'2026-11-10T16:00:00Z',kind:'PURCHASE',actorName:'Cajera',customer:'Segunda persona',concept:'Para llevar',branch:'Norte',paidMinor:800,discountMinor:200,items:[{name:'Café <doble>',quantity:2,unitMinor:500}],earnings:[{name:'Saldo',kind:'CASHBACK',amount:40}]}]};
   else if(path.endsWith('/operations'))data={business:f.business,summary:{purchases:84,buyers:27,paidMinor:138450,discountMinor:4200,redemptions:12,detailedPurchases:60,activeDays:21},previous:{purchases:70,paidMinor:105000,redemptions:8},returningOnAnotherDay:16,days:7,fromDate:'2026-11-04',throughDate:'2026-11-10',asOf:'2026-11-10T18:00:00Z',previousFromDate:'2026-10-28',previousThroughDate:'2026-11-03',allUsers:f.users,allBranches:f.baseBranches,userCount:0,branchCount:2,users:[],branches:f.baseBranches.map(b=>({...b,buyers:20,redemptions:b.rewards})),daily:f.daily,hours:[],rewards:[]};
   else if(path.endsWith('/metrics'))data={fromDate:'2026-10-12',throughDate:'2026-11-10',previousFromDate:'2026-09-12',previousThroughDate:'2026-10-11',salesMinor:138450,purchases:84,redemptions:12,activeClients:27,repeatClients:16,totalClients:120,newClients:10,previousNewClients:8,previousSalesMinor:105000,previousPurchases:70,detailedPurchases:60,branches:[],daily:f.daily,categories:[],topRewards:[]};
   else throw Error('Unexpected endpoint '+path);
   return{ok:true,status:200,json:async()=>structuredClone(data)};
  };
  load(win,'service-tabs.js');load(win,'loyalty-context.js');for(const name of names)load(win,name,true);load(win,central?'management-launch.js':'loyalty-launch.js');return win;
 }
 const wallet=await native('programs');await settle(()=>wallet.document.querySelector('.workspace-nav'));
 for(const tab of ['account','reports','operations','team','business','branches','activity','administration'])assert.equal(wallet.document.querySelector('[data-tab='+tab+']'),null);
 assert.ok(wallet.document.querySelector('[data-tab=design]'));assert.equal(wallet.document.querySelector('.workspace-search'),null);assert.equal(wallet.document.querySelector('.workspace-sidebar'),null);assert.ok(wallet.document.querySelector('.module-track [data-tab=design]'));
 let adminGuard=0,operationGuard=0,designGuard=0;wallet.loyaltyAdminLeave=f=>{adminGuard++;f();};wallet.loyaltyOperationLeave=f=>{operationGuard++;f();};wallet.loyaltyDesignLeave=()=>designGuard++;wallet.document.querySelector('#exit').click();assert.deepEqual([adminGuard,operationGuard,designGuard],[1,1,1]);
 const taskEntry=wallet.document.querySelector('[data-task-entry]');assert.equal(taskEntry.getAttribute('href'),'/actions#task-query');taskEntry.click();assert.deepEqual([adminGuard,operationGuard,designGuard],[2,2,2]);checks.push('Actual Wallet scripts remove common administration and preserve exit draft guards');
 for(const [section,selector] of [['branches','.admin-branch'],['business','.business-profile'],['activity','#managementFilters'],['operations','#operationsFilters'],['account','.admin-account-card'],['reports','#reportChart svg']]){
  const win=await native(section,true);await settle(()=>win.document.querySelector(selector)).catch(e=>{throw Error(section+': '+e.message+'; '+win.document.querySelector('#app').textContent+'; '+win.document.querySelector('#notice').textContent);});assert.equal(win.document.querySelector('.workspace-sidebar'),null);assert.ok(win.document.querySelector('#app > #content'));assert.doesNotMatch(win.document.querySelector('#content').textContent,/undefined/);
  if(section==='operations'){const call=calls.findLast(c=>c.section===section&&c.path.endsWith('/operations'));assert.match(call.query,/branchId=norte/);assert.match(call.query,/days=7/);}
  if(section==='activity'){
   const rows=()=>[...win.document.querySelectorAll('.management-event')];
   const [first,second]=rows();
   assert.ok(first.open);assert.equal(second.open,false);
   assert.match(first.querySelector('summary').textContent,/CAJA-1\b/);
   assert.match(second.querySelector('summary').textContent,/CAJA-10\b/);
   const before=calls.length;
   first.querySelector('.admin-copy').click();await settle(()=>win.getSelection().toString()==='CAJA-1');
   first.querySelector('[data-copy-sale]').click();
   const manual=first.querySelector('.sale-copy textarea');await settle(()=>manual.value);
   assert.match(manual.value,/Comprobante: CAJA-1\n/);assert.match(manual.value,/Visitas: \+1 sello/);
   assert.doesNotMatch(manual.value,/Cliente de prueba|Dueña|a10544|CAJA-10|Segunda persona/);
   second.open=true;let printed;
   win.print=()=>{win.dispatchEvent(new win.Event('beforeprint'));const papers=[...win.document.querySelectorAll('.sale-print-layout > .sale-print')];assert.equal(papers.length,1);printed=papers[0].textContent;win.dispatchEvent(new win.Event('afterprint'));};
   second.querySelector('[data-print-sale]').click();
   assert.match(printed,/Comprobante: CAJA-10\n/);assert.match(printed,/2 × Café <doble>.*10\.00 USD/);
   assert.match(printed,/Subtotal: 10\.00 USD\nDescuento: 2\.00 USD\nTotal pagado: 8\.00 USD/);
   assert.match(printed,/Saldo: \+0\.40 USD de cashback/);
   assert.doesNotMatch(printed,/Dueña|Segunda persona|Cajera|CAJA-1\n|Próximo premio/);
   assert.equal(win.document.querySelector('.sale-print-layout'),null);assert.equal(calls.length,before);
   const form=win.document.querySelector('[data-correct-sale]'),edit=(field,value)=>{form.elements[field].value=value;form.elements[field].dispatchEvent(new win.Event('input',{bubbles:true}));};
   assert.equal(form.querySelector('button').disabled,true);
   edit('reason','Se anotó otro importe');assert.equal(form.querySelector('button').disabled,true);
   edit('amount','5,00');assert.equal(form.querySelector('button').disabled,true);
   edit('amount','5.001');assert.equal(form.querySelector('button').disabled,true);
   edit('description','Solo una nota');assert.equal(form.querySelector('button').disabled,true);
   edit('amount','5');assert.equal(form.querySelector('button').disabled,false);
   edit('description','');assert.equal(form.querySelector('button').disabled,true);
   edit('amount','4');assert.equal(form.querySelector('button').disabled,false);
   form.requestSubmit();await settle(()=>form.querySelector('[data-correction-result] button'));
   edit('amount','4.50');assert.equal(form.querySelector('[data-correction-result] button'),null);
   edit('amount','4');form.requestSubmit();await settle(()=>form.querySelector('[data-correction-result] button'));
   form.querySelector('[data-correction-result] button').click();await settle(()=>corrected&&win.document.querySelector('.management-event')?.textContent.includes('Historial de correcciones'));
   const updated=rows()[0].querySelector('.sale-print').textContent;
   assert.match(updated,/Total pagado: 4\.00 USD/);assert.match(updated,/corrección|corregido/i);
   assert.doesNotMatch(updated,/5\.00 USD|Se anotó otro importe|Dueña/);
  }
  if(section==='branches'){
   win.document.querySelector('#addManagedBranch').click();const dialog=win.document.querySelector('#adminDialogForm'),accepted=dialog.querySelector('[name=acceptBranch]');
   await settle(()=>accepted.required);
   const prices=dialog.querySelector('[data-branch-pricing]').textContent;
   assert.match(prices,/Cargo de la nueva sucursal.*1[,.]61/);assert.match(prices,/actuales.*10[,.]00/);
   assert.match(prices,/añadir esta sucursal.*11[,.]61/);assert.match(prices,/Al renovar el plan mensual.*15[,.]00/);
   dialog.querySelector('[data-close]').click();
  }
  if(section==='account'){assert.equal(win.document.querySelector('#membershipForm'),null);assert.equal(win.document.querySelector('#addCharge'),null);}
  if(section==='branches'){win.document.querySelector('[data-branch-edit=centro]').click();await settle(()=>win.document.querySelector('#adminDialogForm'));const field=win.document.querySelector('#adminDialogForm [name=name]');field.value='Borrador';field.dispatchEvent(new win.Event('input',{bubbles:true}));let left=false;win.loyaltyAdminLeave(()=>left=true);assert.equal(left,false);win.document.querySelector('#adminDraftDialog [data-stay]').click();assert.equal(field.value,'Borrador');win.loyaltyAdminLeave(()=>left=true);win.document.querySelector('#adminDraftDialog [data-discard]').click();assert.equal(left,true);}
 }
 const scheduled={hash:'hay-una',kind:'AFTER_TRIAL',planName:'Lealtad',trialThrough:'2027-01-10',from:'2027-01-11',through:'2027-01-31',cut:'2027-02-01',due:'2027-02-15',months:1,branchesBefore:1,branchesAfter:2,firstBeforeMinor:339,firstAfterMinor:677,renewalMinor:1000};
 const updated={...scheduled,hash:'hay-dos',branchesBefore:2,branchesAfter:3,firstBeforeMinor:677,firstAfterMinor:1016,renewalMinor:1500};
 for(const revised of [updated,null]){
  let offer=scheduled,failRead=false;
  const posts=[], reply=(status,data)=>({ok:status<400,status,json:async()=>structuredClone(data)});
  const win=await native('branches',true,opt=>{
   if(opt.method==='POST'){
    const data=JSON.parse(opt.body);posts.push(data);
    if(posts.length===1){offer=revised;failRead=true;return reply(409,{code:'BRANCH_QUOTE_CHANGED'});}
    return reply(201,{id:'sur',name:data.name,code:data.code});
   }
   if(failRead){failRead=false;return reply(503,{});}
   return reply(200,{business:f.business,items:f.baseBranches,total:2,offset:0,hasMore:false,branchOffer:offer});
  });
  await settle(()=>win.document.querySelector('#addManagedBranch'));
  win.document.querySelector('#addManagedBranch').click();
  const form=win.document.querySelector('#adminDialogForm'),status=form.querySelector('[data-branch-conflict]'),submit=form.querySelector('button[type=submit]');
  const pricing=()=>form.querySelector('[data-branch-pricing]').textContent;
  await settle(()=>form.elements.acceptBranch.required);
  assert.match(pricing(),/mes gratis termina el 10/);assert.match(pricing(),/Apertura hoy.*0[,.]00/s);assert.match(pricing(),/3[,.]39/);assert.match(pricing(),/6[,.]77/);assert.match(pricing(),/15.*feb/s);
  for(const [name,value] of [['name','Sucursal sur'],['code','SUR']]){
   form.elements[name].value=value;form.elements[name].dispatchEvent(new win.Event('input',{bubbles:true}));
  }
  assert.ok(submit.disabled);form.elements.acceptBranch.click();assert.equal(submit.disabled,false);
  form.requestSubmit();await settle(()=>status.querySelector('button'));
  assert.ok(submit.disabled);assert.equal(posts.length,1);assert.equal(posts[0].acceptedBranchQuote,scheduled.hash);
  status.querySelector('button').click();await settle(()=>status.textContent.includes('El precio cambió'));
  assert.equal(form.elements.name.value,'Sucursal sur');assert.equal(form.elements.code.value,'SUR');assert.equal(posts.length,1);
  if(revised){
   assert.match(pricing(),/10[,.]16/);assert.doesNotMatch(pricing(),/3[,.]39/);
   assert.equal(form.elements.acceptBranch.checked,false);assert.ok(submit.disabled);form.elements.acceptBranch.click();
  }else{assert.ok(form.querySelector('[data-branch-accept]').hidden);assert.equal(form.elements.acceptBranch.required,false);assert.equal(form.elements.acceptBranch.checked,false);assert.match(pricing(),/conserva la suscripción/);}
  assert.equal(submit.disabled,false);form.requestSubmit();await settle(()=>!form.isConnected);
  await settle(()=>win.document.querySelector('[data-branch-created]'));
  assert.match(win.document.activeElement.textContent,/Sucursal creada.*Sucursal sur.*SUR/);assert.equal(win.document.querySelector('#branchDirectorySearch [name=q]').value,'SUR');
  assert.equal(posts.length,2);assert.equal(posts[1].acceptedBranchQuote,revised?.hash);assert.equal(posts[1].name,'Sucursal sur');
 }
 // An open dialog can outlive the price in the directory. A failed read or an outstanding one must never permit submission.
 const scenarios=[
  {offer:null,opening:{trialThrough:'2027-02-10'},text:/Tu prueba cubre esta sucursal.*0[,.]00.*10.*feb/s,receipt:/prueba hasta el 10.*feb/},
  {offer:null,opening:{fixedPlan:'Wallet y Contenido'},text:/Esta sucursal está incluida.*Wallet y Contenido/s,receipt:/incluida en Wallet y Contenido/},
  {offer:{hash:'mensual',amountMinor:161,inBase:false,from:'2027-01-22',through:'2027-01-31',cut:'2027-02-01',months:1,renewalMinor:1000,branchesAfter:2},opening:{estimatePending:true},text:/Cargo de la nueva sucursal.*1[,.]61.*este cortePor confirmar.*10[,.]00/s,receipt:/cargo por este local.*1[,.]61.*feb/s},
  {offer:{hash:'anual',amountMinor:5000,inBase:true,from:'2027-01-01',through:'2027-12-31',cut:'2027-02-01',months:12,branchesAfter:2,renewalMinor:10000},opening:{},text:/Importe incluido en el período.*50[,.]00.*Al renovar el plan anual.*100[,.]00/s,receipt:/ya está incluido/}
 ];
 for(const scenario of scenarios){
  let resolvePrice,reads=0,saved=null;
  const reply=(status,data)=>({ok:status<400,status,json:async()=>structuredClone(data)});
  const win=await native('branches',true,(opt,url)=>{
   if(opt.method==='POST'){saved=JSON.parse(opt.body);return reply(201,{id:'nueva',name:saved.name,code:saved.code});}
   if(url.searchParams.get('opening')==='1'){
    reads++;
    if(reads===1)return new Promise(r=>{resolvePrice=()=>r(scenario.offer?reply(200,{business:f.business}):reply(503,{}));});
    return reply(200,{business:f.business,branchOffer:scenario.offer,opening:scenario.opening});
   }
   return reply(200,{business:f.business,items:f.baseBranches,total:2,branchOffer:scheduled});
  });
  await settle(()=>win.document.querySelector('#addManagedBranch'));assert.equal(reads,0);
  win.document.querySelector('#addManagedBranch').click();const form=win.document.querySelector('#adminDialogForm'),btn=form.querySelector('button[type=submit]');
  for(const [name,value] of [['name','Local <sur>'],['code','SUR']]){form.elements[name].value=value;form.elements[name].dispatchEvent(new win.Event('input',{bubbles:true}));}
  assert.ok(btn.disabled);assert.equal(saved,null);await settle(()=>resolvePrice);resolvePrice();
  await settle(()=>form.querySelector('[data-branch-conflict] button'));assert.ok(btn.disabled);
  form.querySelector('[data-branch-conflict] button').click();await settle(()=>form.querySelector('[data-branch-pricing]').textContent);
  assert.equal(form.elements.name.value,'Local <sur>');assert.match(form.querySelector('[data-branch-pricing]').textContent,scenario.text);
  assert.equal(form.elements.acceptBranch.required,Boolean(scenario.offer));assert.equal(form.querySelector('[data-branch-accept]').hidden,!scenario.offer);
  if(scenario.offer){assert.ok(btn.disabled);form.elements.acceptBranch.click();}
  assert.equal(btn.disabled,false);form.requestSubmit();await settle(()=>win.document.querySelector('[data-branch-created]'));
  const receipt=win.document.querySelector('[data-branch-created]');assert.match(receipt.textContent,/Local <sur>/);assert.equal(receipt.querySelector('sur'),null);
  if(scenario.receipt)assert.match(receipt.textContent,scenario.receipt);
  assert.equal(saved.acceptedBranchQuote,scenario.offer?.hash);
  const cutLink=receipt.querySelector('a[target="_top"]');
  if(scenario.offer)assert.equal(cutLink?.getAttribute('href'),'/billing?view=cuts&month=2027-02');
  else assert.equal(cutLink,null);
 }
 const platformWindow=await native('branches',true);
 await settle(()=>platformWindow.document.querySelector('#addManagedBranch'));
 await platformWindow.LoyaltyAdministration.branches(platformWindow.document.querySelector('#content'),{path:'/api/platform/tenants/demo'});
 platformWindow.document.querySelector('#addManagedBranch').click();
 const platformForm=platformWindow.document.querySelector('#adminDialogForm');
 await settle(()=>platformForm.querySelector('[data-branch-conflict]').textContent.includes('El dueño debe revisar'));
 for(const [name,value] of [['name','Sucursal nueva'],['code','NUEVA']]){platformForm.elements[name].value=value;platformForm.elements[name].dispatchEvent(new platformWindow.Event('input',{bubbles:true}));}
 assert.ok(platformForm.querySelector('[data-branch-accept]').hidden);assert.ok(platformForm.querySelector('button[type=submit]').disabled);
 checks.push('Alta con prueba compartida, paquete fijo, corte pendiente o tarifa anual, con confirmación y enlace al corte correspondiente');
 checks.push('Alta durante la prueba con precio antes y después, revisión caducada, reintento sin perder el borrador y cambio a plan sin recargo');
 const outer=dom('<main>Información interna</main><iframe data-management-frame></iframe><p data-frame-status></p>');
 const frame=outer.document.querySelector('iframe'),inner=frame.contentDocument;
 inner.body.innerHTML='<details class="management-event" open><div class="sale-print-layout"><pre class="sale-print"></pre></div></details><details class="management-event" open><pre class="sale-print">Otro folio</pre></details>';
 const customerText='Comprobante: CAFÉ-7\n2 × Café <doble> · 10.00 USD';
 inner.querySelector('pre').textContent=customerText;
 const outerPaper=()=>outer.document.querySelector('body > .management-print-receipt');
 let prints=0;
 outer.print=()=>{prints++;assert.ok(outer.document.body.classList.contains('printing-sale-receipt'));assert.equal(outerPaper().textContent,customerText);assert.equal(outerPaper().childElementCount,0);};
 load(outer,'management-frame.js');
 const askToPrint=()=>frame.dispatchEvent(new outer.Event('lumina-print-sale',{cancelable:true}));
 assert.equal(askToPrint(),false);assert.equal(prints,1);
 outer.dispatchEvent(new outer.Event('afterprint'));assert.equal(outerPaper(),null);
 inner.querySelector('details').open=false;
 assert.equal(askToPrint(),true);assert.equal(prints,1);assert.equal(outerPaper(),null);
 checks.push('El dueño recupera el recibo de una venta corregida y lo imprime desde Administración con solo los datos para el cliente');
 checks.push('Six native management views embedded in Lúmina, no duplicate menu, profile/branches/reports/history, preserved filters and dirty-form guard');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({status:'LUMINA_MANAGEMENT_DOM_PASS',checks},null,2));
}finally{for(const clean of cleanups.reverse())await clean();}

// Real browser, intercepted fictional fixtures. Never connects to a production business.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const walletPage = require('./wallet-page-fixture.cjs');
const evidence=process.env.LOYALTY_UI_EVIDENCE;
const business={id:'demo',name:'Café Aurora',currency:'USD',timezone:'America/Guayaquil',joinedAt:'2026-01-01',tenureDays:314};
const baseBranches=[{id:'centro',name:'Centro',code:'C',version:1,cashiers:2,purchases:84,paidMinor:138450,rewards:12},{id:'norte',name:'Norte',code:'N',version:1,cashiers:0,purchases:29,paidMinor:38450,rewards:3}];
const users=[{id:'owner',name:'María Torres',role:'OWNER',state:'ACTIVE',version:1,createdAt:'2026-01-01'},{id:'ana',name:'Ana Pérez',contact:'ana@example.test',role:'CASHIER',branchId:'centro',branch:'Centro',state:'ACTIVE',version:1,permissions:{purchases:true,rewards:false},createdAt:'2026-04-01'},{id:'luis',name:'Luis Vera',role:'CASHIER',branchId:'norte',branch:'Norte',state:'INACTIVE',version:2,permissions:{purchases:true,rewards:true},createdAt:'2026-02-01'}];
const baseProfile={legalName:'Café Aurora S.A.',ruc:'1791234567001',activity:'Cafetería',category:'cafe',contactName:'María Torres',email:'cafe@example.test',phone:'+593 991234567',province:'Pichincha',city:'Quito',address:'Dirección ficticia para pruebas',website:'https://example.test',socialLinks:{instagram:'https://instagram.com/example'}};
const account={business,today:'2026-11-10',access:{state:'ACTIVE',effectiveState:'ACTIVE',version:1},summary:{balanceMinor:3500,overdueMinor:1000,nextDueOn:'2026-11-08',invoiceCount:3},membership:{plan:{name:'Plan Crecimiento',feeMinor:2500,intervalMonths:1,startedOn:'2026-01-01',recurring:true},nextChargeOn:'2026-12-01'},invoices:[{id:'bill-1',description:'Membresía noviembre',dueOn:'2026-11-08',amountMinor:2500,paidMinor:1500,remainingMinor:1000,status:'OVERDUE'},{id:'bill-2',description:'Membresía diciembre',dueOn:'2026-12-08',amountMinor:2500,paidMinor:0,remainingMinor:2500,status:'OPEN'},{id:'bill-3',description:'Membresía octubre',dueOn:'2026-10-08',amountMinor:2500,paidMinor:2500,remainingMinor:0,status:'PAID'}],payments:[{id:'pay-1',reference:'=prueba CSV',invoiceId:'bill-1',paidOn:'2026-11-08',amountMinor:1500,method:'TRANSFER',reversed:false}],paymentCount:1,notices:[{id:'n',title:'Pago por revisar',body:'Consulta los datos del cargo en tu cuenta.',severity:'INFO',read:false,createdAt:'2026-11-10'}],accessHistory:[],history:[]};
const daily=Array.from({length:30},(_,i)=>({day:new Date(Date.UTC(2026,9,12+i)).toISOString().slice(0,10),purchases:i%4+1,clients:i%3+1,salesMinor:(i%4+1)*1200,paidMinor:(i%4+1)*1200,redemptions:i%2}));
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 const calls=[],errors=[];let branches,profile,profileVersion,failBranch=false,failProfile=false,delayHome=false,pendingHome;
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce',acceptDownloads:true});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),body=req.postDataJSON();assert.equal(u.origin,'https://loyalty.test');
  const ok=json=>route.fulfill({json});
  if(u.pathname.startsWith('/api/')){
   calls.push({path:u.pathname,query:u.search,method:req.method(),body,key:req.headers()['idempotency-key']});
   if(u.pathname==='/api/staff/promotion-performance'&&req.method()==='GET')
    return ok(walletPage.emptyPerformance(business,branches,{purchases:84,salesMinor:138450,
     fromDate:'2026-10-12',throughDate:'2026-11-10',previousFromDate:'2026-09-12',previousThroughDate:'2026-10-11'}));
   if(u.pathname==='/api/staff/access')return ok({canOperate:true});
   if(u.pathname.endsWith('/dashboard'))return ok({role:'OWNER',business,branches,programs:[],rewards:[]});
   if(u.pathname.endsWith('/administration')){const d={business,asOf:'2026-11-10T18:00:00Z',profile:{present:true,category:{name:'Cafetería'},city:'Quito'},team:{active:3,owners:1,inactive:1,archived:0},branches:{total:branches.length,withoutCashier:1},pendingProfileRequests:0,account:{...account,notices:{active:1,unread:1},membership:{name:'Plan Crecimiento',recurring:true}}};if(delayHome){pendingHome=()=>ok(d);return;}return ok(d);}
   if(u.pathname.endsWith('/branch-directory')&&req.method()==='GET'){const q=u.searchParams.get('q')?.toLowerCase()||'',offset=Number(u.searchParams.get('offset')||0),list=branches.filter(b=>(b.name+' '+b.code).toLowerCase().includes(q));return ok({business,items:list.slice(offset,offset+25),total:list.length,offset,hasMore:list.length>offset+25,from:'2026-10-12T05:00:00Z',asOf:'2026-11-10T18:00:00Z',branchOffer:null});}
   if(u.pathname.endsWith('/branch-directory')&&req.method()==='POST'){const b={id:'new-'+branches.length,version:1,...body,cashiers:0,purchases:0,paidMinor:0,rewards:0};branches.push(b);return ok(b);}
   if(u.pathname.includes('/branch-directory/')&&req.method()==='PUT'){if(failBranch)return route.fulfill({status:409,json:{code:'BRANCH_CHANGED',message:'Otra persona cambió la sucursal.'}});const b=branches.find(b=>u.pathname.endsWith('/'+b.id));Object.assign(b,body,{version:b.version+1});return ok(b);}
   if(u.pathname.endsWith('/business-profile')||u.pathname.endsWith('/profile')){if(req.method()==='PUT'){if(failProfile)return route.fulfill({status:409,json:{code:'PROFILE_CHANGED',message:'Otra persona cambió la ficha.'}});profile={...body.profile};profileVersion++;}return ok({business,profile,version:profileVersion,requests:[],categoryOptions:[{id:'cafe',name:'Cafetería',group:'Alimentación'}],categoryContext:{id:'cafe',name:'Cafetería',source:'CATEGORY'}});}
   if(u.pathname.endsWith('/team'))return ok({users,branches,currentUserId:u.pathname.startsWith('/api/platform')?'platform':'owner'});
   if(u.pathname.endsWith('/account'))return ok(account);
   if(u.pathname.endsWith('/activity'))return ok({business,users,branches,total:1,hasMore:false,from:'2026-10-12T05:00:00Z',asOf:'2026-11-10T18:00:00Z',summary:{purchases:0,redemptions:0,changes:1,paidMinor:0},items:[{id:'edit-1',kind:'ADMIN',at:'2026-11-10T17:30:00Z',actorId:'owner',actorName:'María Torres',historicalName:true,action:'EDIT_BRANCH',details:{reason:'Corrección verificada',before:{name:'Centro',code:'C'},after:{name:'Centro renovado',code:'CTR'}}}]});
   if(u.pathname.endsWith('/operations'))return ok({business,summary:{purchases:84,buyers:27,paidMinor:138450,discountMinor:4200,redemptions:12,detailedPurchases:60,activeDays:21},previous:{purchases:70,paidMinor:105000,redemptions:8},returningOnAnotherDay:16,days:30,fromDate:'2026-10-12',throughDate:'2026-11-10',asOf:'2026-11-10T18:00:00Z',previousFromDate:'2026-09-12',previousThroughDate:'2026-10-11',allUsers:users,allBranches:branches,userCount:1,branchCount:2,users:[{...users[1],purchases:50,buyers:20,paidMinor:90000,redemptions:8}],branches:branches.map(b=>({...b,buyers:20,redemptions:b.rewards})),daily,hours:[{weekday:1,hour:9,purchases:20,paidMinor:30000}],rewards:[{id:'r',name:'Café de cortesía',claims:12}]});
   if(u.pathname.endsWith('/metrics'))return ok({fromDate:'2026-10-12',throughDate:'2026-11-10',previousFromDate:'2026-09-12',previousThroughDate:'2026-10-11',salesMinor:138450,purchases:84,redemptions:12,activeClients:27,repeatClients:16,totalClients:120,newClients:10,previousNewClients:8,previousSalesMinor:105000,previousPurchases:70,detailedPurchases:60,branches:branches.map(b=>({...b,clients:20,salesMinor:b.paidMinor,redemptions:b.rewards})),daily,categories:[],topRewards:[]});
   if(u.pathname==='/api/platform/overview')return ok({summary:{businesses:1,branches:2,clients:120,newClients:10,purchases:84,redemptions:12},currencies:[{currency:'USD',paidMinor:138450,purchases:84}],businesses:[{...business,clients:120,buyers:27,purchases:84,paidMinor:138450,rewards:12,state:'ACTIVE'}],total:1,hasMore:false});
   throw Error('Unexpected API '+u.pathname);
  }
  return walletPage(route);
 });
 const show=tab=>page.evaluate(({business,branches,tab})=>{state.data={role:'OWNER',business,branches,programs:[],rewards:[]};state.token='FICTIONAL-PRIVATE';state.tab=tab;exit.hidden=false;renderMerchant();},{business,branches,tab});
 const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+page.viewportSize().width);
 const shot=async name=>{if(evidence){await page.locator('#notice').waitFor({state:'hidden'});fs.mkdirSync(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,name+'.png'),fullPage:true});}};
 const discard=async()=>{await page.locator('#adminDraftDialog [data-discard]').click();await page.waitForSelector('#adminDraftDialog',{state:'detached'});};
 for(const width of [1440,1024,390,320]){
  branches=structuredClone(baseBranches);profile=structuredClone(baseProfile);profileVersion=1;
  await page.setViewportSize({width,height:1080});await page.goto('https://loyalty.test/');await show('administration');await page.locator('.admin-destination').first().waitFor();assert.equal(await page.locator('.admin-destination').count(),7);assert.match(await page.locator('.admin-priorities').textContent(),/cajero asignado/);await fit();if([1440,390].includes(width))await shot('administration-'+width);
  await page.locator('.admin-destination[data-destination=branches]').click();await page.locator('.admin-branch').first().waitFor();await fit();if(width===1440)await shot('branches-'+width);
  await page.locator('[data-branch-team=norte]').click();await page.locator('#teamList').waitFor();assert.equal(await page.locator('[name=teamBranch]').inputValue(),'norte');assert.equal(await page.locator('.team-user').count(),1);await page.locator('[name=teamState]').selectOption('ALL');assert.equal(await page.locator('.team-user').count(),2);await page.locator('[name=teamRole]').selectOption('CASHIER');assert.equal(await page.locator('.team-user').count(),1);await fit();
  await show('branches');await page.locator('[data-branch-edit=centro]').click();await page.locator('#adminDialogForm [name=name]').fill('Centro renovado');await page.locator('#adminDialogForm [name=reason]').fill('Corrección verificada');failBranch=true;await page.locator('#adminDialogForm button[type=submit]').click();await page.locator('[data-branch-reload]').waitFor();assert.equal(await page.locator('#adminDialogForm [name=name]').inputValue(),'Centro renovado');await fit();
  await page.locator('#adminDialog [data-close]').click();await page.locator('#adminDraftDialog [data-stay]').click();assert.equal(await page.locator('#adminDialogForm [name=name]').inputValue(),'Centro renovado');failBranch=false;await page.locator('#adminDialogForm button[type=submit]').click();await page.waitForSelector('#adminDialog',{state:'detached'});await page.locator('.admin-branch h3').filter({hasText:'Centro renovado'}).waitFor();const edits=calls.filter(c=>c.method==='PUT'&&c.path.endsWith('/centro'));assert.equal(edits.at(-1).key,edits.at(-2).key);assert.equal(edits.at(-1).body.expectedVersion,1);
  await page.locator('#addManagedBranch').click();await page.locator('#adminDialogForm [name=name]').fill('Sucursal Sur');await page.locator('#adminDialogForm [name=code]').fill('SUR');await page.locator('#adminDialogForm button[type=submit]').click();await page.waitForSelector('#adminDialog',{state:'detached'});await page.locator('.admin-branch h3').filter({hasText:'Sucursal Sur'}).waitFor();assert.ok(calls.filter(c=>c.method==='POST'&&c.path.endsWith('/branch-directory')).at(-1).key);
  assert.equal(await page.locator('#branchDirectorySearch [name=q]').inputValue(),'SUR');
  await page.locator('[data-branch-reset]').click();
  await page.waitForFunction(()=>document.querySelectorAll('.admin-branch').length===3);
  // A saving confirmation is a status, never a barrier over the next control.
  const search=page.locator('#branchDirectorySearch button[type=submit]');
  const status=await page.evaluate(()=>{
    notice('Cambios de la sucursal guardados.');
    const popup=document.querySelector('#notice');
    const box=popup.getBoundingClientRect();
    const under=document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2);
    return {role:popup.getAttribute('role'),visible:box.height>0,touch:under!==popup,
      fits:box.left>=8&&box.right<=innerWidth-8,events:getComputedStyle(popup).pointerEvents};
  });
  assert.deepEqual(status,{role:'status',visible:true,touch:true,fits:true,events:'none'});
  const keypad=await page.evaluate(()=>{
    const key=document.createElement('button');
    key.type='button';
    key.textContent='Prueba de foco';
    const popup=document.querySelector('#notice'),area=popup.getBoundingClientRect();
    Object.assign(key.style,{position:'fixed',left:area.left+'px',top:area.top+'px'});
    document.body.append(key);
    try{
      key.focus({preventScroll:true});
      const moved=popup.getBoundingClientRect(),target=key.getBoundingClientRect();
      return document.activeElement===key&&moved.height>0&&moved.bottom<target.top;
    }finally{key.remove();}
  });
  assert.equal(keypad,true);
  if(width===1440||width===320){
    const {readable}=await import('./render-contrast.mjs');
    for(const colorScheme of ['dark','light']){
      await page.emulateMedia({colorScheme});
      await page.waitForFunction(mode=>getComputedStyle(document.documentElement).colorScheme===mode,colorScheme);
      await page.evaluate(()=>notice('Cambios de la sucursal guardados.'));
      await readable(page,'#notice');
    }
  }
  const field=page.locator('#branchDirectorySearch [name=q]');
  const matches=page.locator('#branchQuery-suggestions');
  const y=await search.evaluate(el=>el.getBoundingClientRect().top+scrollY);
  await field.fill('Norte');
  await matches.getByRole('option').waitFor();
  assert.equal(await field.getAttribute('aria-controls'),'branchQuery-suggestions');
  assert.equal(await matches.getByRole('option').count(),1);
  assert.equal(await page.locator('.admin-branch').count(),3);
  assert.match(await matches.innerText(),/Norte/);
  const layout=await search.evaluate(button=>{
    const box=button.getBoundingClientRect(),list=document.querySelector('#branchQuery-suggestions').getBoundingClientRect();
    return {y:box.top+scrollY,separate:list.top>=box.bottom&&list.left>=0&&list.right<=innerWidth};
  });
  assert.ok(layout.separate&&Math.abs(layout.y-y)<=1,JSON.stringify({width,y,layout}));
  await field.press('ArrowDown');
  assert.equal(await field.getAttribute('aria-activedescendant'),'branchQuery-suggestions-0');
  await field.press('Escape');
  assert.ok(await matches.isHidden());
  await field.fill('Nort');
  await matches.getByRole('option').waitFor();
  await search.click();
  await page.locator('.admin-branch h3').filter({hasText:'Norte'}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.admin-branch').length===1);
  assert.match(await page.locator('.admin-branch h3').textContent(),/Norte/);
  assert.equal(await field.inputValue(),'Nort');
  await field.fill('Sucur');
  const suggestion=matches.getByRole('option',{name:/Sucursal Sur/});
  if(width===320||width===1024){
    await suggestion.waitFor();
    await field.press('ArrowDown');
    await field.press('Enter');
  }else await suggestion.click();
  await page.locator('.admin-branch h3').filter({hasText:'Sucursal Sur'}).waitFor();
  assert.equal(await field.inputValue(),'SUR');
  assert.equal(await page.locator('.admin-branch').count(),1);
  await fit();
  await show('business');await page.locator('.admin-protected').waitFor();assert.match(await page.locator('.admin-protected').textContent(),/1791234567001/);assert.equal(await page.locator('[name=ruc]').isVisible(),false);await fit();if([1440,390].includes(width))await shot('business-'+width);
  await page.locator('[name=contactName]').fill('María actualizada');assert.match(await page.locator('[data-draft-status]').textContent(),/Cambios pendientes de guardar/);await page.locator('[data-profile-review]').click();assert.match(await page.locator('.admin-review').textContent(),/María actualizada/);await page.locator('#adminDialog [data-close]').click();assert.equal(await page.locator('#adminDraftDialog').count(),0);
  await page.evaluate(()=>window.loyaltyNavigate('branches'));await page.locator('#adminDraftDialog [data-stay]').click();assert.equal(await page.locator('[name=contactName]').inputValue(),'María actualizada');failProfile=true;await page.locator('#businessProfileForm button[type=submit]').click();await page.locator('.profile-conflict').waitFor();await page.locator('.profile-conflict button').click();await discard();await page.waitForFunction(()=>document.querySelector('[name=contactName]')?.value==='María Torres');
  failProfile=false;await page.locator('[name=contactName]').fill('María actualizada');await page.locator('#businessProfileForm button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#profileSaved')?.textContent==='Datos guardados.');assert.equal(calls.filter(c=>c.method==='PUT'&&c.path.endsWith('business-profile')).at(-1).body.profile.category,'cafe');assert.match(await page.locator('[data-draft-status]').textContent(),/Sin cambios/);
  await page.locator('[data-request-template]').first().click();await page.evaluate(()=>window.loyaltyNavigate('account'));await discard();await page.locator('.admin-account-card').waitFor();await fit();if([1440,390].includes(width))await shot('account-'+width);
  await page.locator('#accountPageSearch').fill('noviembre');assert.match(await page.locator('[data-account-scope]').textContent(),/1 de 3/);const download=page.waitForEvent('download');await page.locator('[data-account-export]').click();const out=await download;assert.match(out.suggestedFilename(),/loyalty-cuenta-charges/);assert.match(fs.readFileSync(await out.path(),'utf8'),/Membresía noviembre/);assert.doesNotMatch(fs.readFileSync(await out.path(),'utf8'),/diciembre/);
  await page.locator('#accountPageSearch').fill('');await page.locator('[data-ledger=payments]').click();const paymentDownload=page.waitForEvent('download');await page.locator('[data-account-export]').click();const pout=await paymentDownload;assert.match(fs.readFileSync(await pout.path(),'utf8'),/'=prueba CSV/);await fit();
  await show('activity');await page.locator('.management-event').waitFor();await page.locator('[data-expand-events]').click();assert.match(await page.locator('.event-details').textContent(),/Código CTR/);assert.doesNotMatch(await page.locator('.event-details').textContent(),/undefined/);await page.locator('[data-activity-kind=REWARD]').click();await page.waitForFunction(()=>document.querySelector('[name=kind]')?.value==='REWARD');assert.ok(calls.filter(c=>c.path.endsWith('/activity')).at(-1).query.includes('kind=REWARD'));await fit();
  await show('operations');await page.locator('#opsDay').waitFor();await page.locator('#opsDay').fill('0');await page.locator('#opsDay').dispatchEvent('input');await page.getByRole('button',{name:'Ver comprobantes de este día →'}).click();await page.locator('#managementFilters').waitFor();assert.ok(calls.filter(c=>c.path.endsWith('/activity')).at(-1).query.includes('fromDate=2026-10-12'));await fit();
  await show('reports');await page.locator('#reportChart svg').waitFor();await page.locator('#promotionBranch').waitFor();await fit();if(width===1440)await shot('reports-'+width);await page.getByRole('button',{name:'Explorar Norte'}).click();await page.locator('#operationsFilters').waitFor();assert.equal(await page.locator('#operationsFilters [name=branchId]').inputValue(),'norte');await fit();
 }
 await page.goto('https://loyalty.test/platform');await page.locator('#platformToken').fill('FICTIONAL-PLATFORM');await page.locator('#platformLogin button').click();await page.locator('[data-open=demo][data-pane=administration]').click();await page.locator('.admin-destination').first().waitFor();await page.locator('.admin-destination[data-destination=branches]').click();await page.locator('.admin-branch').first().waitFor();assert.ok(calls.some(c=>c.path==='/api/platform/tenants/demo/branch-directory'));await fit();
 await page.goto('https://loyalty.test/');await show('branches');await page.locator('[data-branch-edit=centro]').click();await page.evaluate(()=>{state.token='OTHER';state.tab='sales';renderMerchant();});await page.waitForSelector('#adminDialog',{state:'detached'});
 await show('branches');await page.locator('[data-branch-edit=centro]').click();await page.locator('#adminDialogForm [name=name]').fill('Borrador privado');await page.locator('#adminDialog [data-close]').click();await page.locator('#adminDraftDialog').waitFor();await page.evaluate(()=>{state.token='NEW-SESSION';state.tab='sales';renderMerchant();});await page.waitForSelector('#adminDraftDialog',{state:'detached'});await page.waitForSelector('#adminDialog',{state:'detached'});
 delayHome=true;await show('administration');await page.waitForFunction(()=>document.querySelector('#content')?.textContent.includes('Preparando'));await page.evaluate(()=>{state.token='OTHER';state.tab='sales';renderMerchant();});await pendingHome();delayHome=false;assert.equal(await page.locator('.admin-hero').count(),0);
 assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({status:'ADMINISTRATION_BROWSER_PASS',widths:[1440,1024,390,320],checks:['7 connected sections','Branch search and scope','Idempotent creation and edit retries','Version conflict preserves draft','Protected identity and editable contact','Review restore and leave confirmation','Profile category preserved on contact saves','CSV page filtering and formula safety','Activity before-after and daily drilldown','Platform business isolation','Modal and late response session guards','No persistent browser storage']},null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import { serviceReview,priorWalletTrial,portal,agency,owner,password,documentFor,colleague} from './helpers.mjs';
import {fakeLoyalty} from './loyalty-fixture.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/database.mjs';
import {getPlan} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/billing.mjs';
import {localDay, priceFromInput} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';

import {standardIds,trialChoice,trialEnd} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/trial.mjs';
import {advanceCalendar,calendarSnapshot,firstStatement,nextCut,expiryAlerts,scheduledFirstCharge,scheduledTrialPlan} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/calendar.mjs';

async function world(t,configuration={},date='2027-01-22T17:00:00Z',launchCustomer=true) {
 t.mock.timers.enable({apis:['Date'],now:new Date(date)});
 const native=await fakeLoyalty(t,null,configuration),w=await portal(t,native.origin,{platformToken:native.platformToken}),admin=await agency(w),client=w.session(),document=documentFor('checkout');
 const r=await client.post('/register',{company:'Comercio sin verificar',name:'Dueña',document,ruc:document+'001',phone:'0991234567',password,consent:'yes',category:'CAFE'});assert.equal(r.status,303);
 await client.get('/welcome');await client.post('/welcome',{service:'LATER'});await client.get('/services');
 const id=w.db.get('SELECT id FROM companies').id;
 // These checkout scenarios use a business that already participated in the launch.
 if(launchCustomer)w.db.run("INSERT INTO wallet_trials VALUES(?,'2026-11-15','2027-01-01')",id);
 return {...w,admin,client,id,native};
}
async function plan(w,extra={}) {
 const r=await w.admin.post('/plans',{catalog_version:'SIMPLE',name:'Mi oferta publicada',term:'MONTHLY',price_type:'FIXED',price:'13.75',WALLET:'1',confirm_offer:'yes',description:'Mi programa de fidelización, configuración y soporte.',...extra});assert.equal(r.status,303,r.body);
 return w.db.get('SELECT id FROM plans ORDER BY rowid DESC').id;
}
async function selection(w,plans,extra={}) {
 const r=await w.client.post('/plans/request',{key:randomUUID(),...Object.fromEntries(plans.map(id=>['qty_'+id,'1'])),...extra});assert.equal(r.status,303,r.body);
 const page=await w.client.get(r.location);assert.equal(page.status,200,page.body);
 return {path:r.location,body:page.body,data:{revision:page.body.match(/name="revision" value="([^"]+)"/)[1],offerHash:page.body.match(/name="offerHash" value="([^"]+)"/)?.[1],confirm:'yes'}};
}
async function signIn(w){
  w.client=w.session();
  assert.equal((await w.client.post('/login',{document:documentFor('checkout'),password})).status,303);
  await w.client.get('/home');
}
const state=w=>w.db.get("SELECT status FROM company_services WHERE company_id=? AND service='WALLET'",w.id)?.status||'INACTIVE';
const count=(w,table)=>w.db.get('SELECT count(*) n FROM '+table).n;

test('cobros pendientes integra la cuenta de agencia y protege las consultas incompletas',async t=>{
 let report=[],requested=[];
 const w=await world(t,{collections:ids=>{requested=ids;return report;}});
 const tenant=w.native.business.id;
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,w.id);
 const staff=await colleague(w,w.client,{name:'Cajera',document:documentFor('cobros-agencia'),'WALLET.VIEW':'yes'});
 const route='/businesses/wallet-collections',state={balanceMinor:661,overdueMinor:500,
   nextCut:{invoiceId:randomUUID(),invoiceCount:1,dueOn:'2026-12-15',remainingMinor:500}};
 report=[{tenant,currency:'USD',today:'2027-01-22',walletBilling:state}];
 assert.match((await w.admin.get('/businesses')).body,/href="\/businesses\/wallet-collections"/);
 const start=w.native.calls.length,before=[count(w,'wallet_access'),count(w,'audit')];
 const due=await w.admin.get(route+'?view=overdue&q=Comercio');assert.equal(due.status,200,due.body);
 assert.deepEqual(requested,[tenant]);assert.match(due.body,/Venció el 15 dic/);assert.match(due.body,/6,61/);assert.match(due.body,/5,00/);
 assert.ok(due.body.includes('/admin/businesses/'+w.id+'?view=wallet'));assert.doesNotMatch(due.body,/<form[^>]+action="[^"]*\/payment\?/);
 assert.deepEqual(w.native.calls.slice(start).map(c=>[c.method,c.path]),[['GET','/api/platform/wallet-collections']]);
 assert.deepEqual([count(w,'wallet_access'),count(w,'audit')],before);
 assert.equal((await w.client.get(route)).status,403);assert.equal((await staff.session.get(route)).status,403);
 assert.equal((await w.admin.post(route)).status,405);assert.equal((await w.session().get(route)).status,303);
 assert.equal((await w.admin.get(route+'?company='+w.id,{headers:{'x-lumina-company':randomUUID()}})).status,400);
 assert.equal((await w.admin.get(route+'?view=overdue&company='+randomUUID())).body.includes('6,61'),false);
 report.push({...report[0],tenant:randomUUID()});
 const unverified=await w.admin.get(route+'?view=unverified');assert.equal(unverified.status,200);assert.match(unverified.body,/Saldo por confirmar/);assert.doesNotMatch(unverified.body,/6,61/);
 report.pop();
 w.native.beforeRequest(({path})=>{if(path==='/api/platform/wallet-collections'){
   w.native.beforeRequest(null);w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',randomUUID(),w.id);
 }});
 const moved=await w.admin.get(route);assert.match(moved.body,/un negocio con saldo por confirmar/);assert.doesNotMatch(moved.body,/6,61/);
 w.native.beforeRequest(({path})=>{if(path==='/api/platform/wallet-collections'){
   w.native.beforeRequest(null);w.db.run("UPDATE accounts SET revision=revision+1 WHERE kind='AGENCY'");
 }});
 assert.equal((await w.admin.get(route)).status,403);
});

async function reviewedStop(w,id){
 const page=await w.client.get('/plans/wallet');
 assert.equal(page.status,200);
 const forms=page.body.match(/<form\b[^>]*action="\/plans\/wallet\/stop"[^>]*>[\s\S]*?<\/form>/g)||[];
 const form=forms.find(html=>html.includes('name="schedule" value="'+id+'"'));
 assert.ok(form,'el dueño puede revisar la decisión de este plan');
 const field=name=>form.match(new RegExp('name="'+name+'" value="([^"]+)"'))[1];
 return {schedule:id,intent:field('intent'),until:field('until'),confirm:'yes'};
}

async function reviewedPause(w) {
  const page=await w.client.get('/plans/wallet');
  assert.equal(page.status,200);
  const html=page.body.match(/<form\b[^>]*class="wallet-trial-pause"[^>]*>[\s\S]*?<\/form>/)?.[0];
  assert.ok(html,'la prueba activa ofrece una pausa revisable');
  return Object.fromEntries([...html.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)]
    .filter(([,name])=>name!=='_csrf').map(([,name,value])=>[name,value]));
}

async function reviewedContinuity(w) {
 const response=await w.client.get('/plans/wallet');
 assert.equal(response.status,200);
 const forms=response.body.match(/<form\b[^>]*action="\/plans\/request"[^>]*>[\s\S]*?<\/form>/g)||[];
 const form=forms.find(html=>html.includes('name="continuation_period"'));
 assert.ok(form,'el dueño puede revisar la continuidad de su oferta publicada');
 return Object.fromEntries([...form.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)]
   .filter(([,name])=>name!=='_csrf').map(([,name,value])=>[name,value]));
}

test('renovación de Wallet distingue saldo, corte proporcional y tarifa de las sucursales para el mes siguiente',async t=>{
 let db,branches=1;
 const w=await world(t,{
   account:business=>({business,today:localDay(),branchCount:branches,access:{state:'ACTIVE',effectiveState:'ACTIVE'},
     summary:{balanceMinor:3450,overdueMinor:0,invoiceCount:0},invoices:[],payments:[],paymentCount:0,
     walletBilling:{balanceMinor:450,overdueMinor:0,nextCut:null}}),
   outlook:()=>({cut:'2027-02-01',due:'2027-02-15',revision:db.get('SELECT revision FROM wallet_calendar_sync')?.revision??0,
     branches,branchHistory:[{on:'2027-01-22',count:1},...(branches===2?[{on:'2027-01-26',count:1}]:[])],
     lines:[{from:'2027-01-22',through:'2027-01-31',walletMinor:161,otherMinor:0,unitMinor:500,months:1,branchCount:1,name:'Principal'},
       ...(branches===2?[{from:'2027-01-26',through:'2027-01-31',walletMinor:97,otherMinor:0,unitMinor:500,months:1,branchCount:1,name:'Segunda'}]:[])]})
 });
 db=w.db;
 const lealtad=await plan(w,{name:'Lealtad',price:'5'});
 const first=await selection(w,[lealtad]);
 assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 t.mock.timers.setTime(Date.parse('2027-01-26T18:00:00Z'));await signIn(w);
 w.native.branches.get(w.native.registrations.get(w.id).id).push({id:randomUUID(),name:'Segunda'});branches=2;
 await w.client.post('/services/activate',{service:'WEB'});
 const home=await statusOn(w.client,'/home','ACTIVE'),web=await statusOn(w.client,'/services/web','ACTIVE');
 for(const status of [home,web]){
   assert.match(status,/Tarifa por sucursal<\/dt><dd>[^<]*5,00/);
   assert.match(status,/Renovación estimada con 2 sucursales<\/dt><dd>[^<]*10,00/);
 }
 const schedule=db.get('SELECT id FROM wallet_schedules').id;
 for(const stop of [false,true]){
   if(stop)assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule))).status,303);
   const page=await w.client.get('/plans/wallet');assert.equal(page.status,200);
   const detail=page.body.match(/<div class="wallet-closing-amounts"[\s\S]*?<\/dl>[\s\S]*?<\/p>/)?.[0];
   assert.ok(detail);assert.match(detail,/Saldo pendiente hoy en Wallet<\/dt><dd>[^<]*4,50/);
   assert.match(detail,/Estimación de Wallet para el 1 de febrero de 2027<\/dt><dd>[^<]*2,58/);
   assert.match(detail,/15 de febrero de 2027/);assert.doesNotMatch(detail,/34,50|10,00/);
 }
 assert.doesNotMatch(await statusOn(w.client,'/services/web','ENDING'),/Renovación estimada/);
 const follow=await reviewedContinuity(w);assert.equal(follow['qty_'+lealtad],'1');assert.equal(follow.continue_on,'2027-02-01');
 const draft=await selection(w,[lealtad],follow);
 t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));advanceCalendar(db);await signIn(w);
 assert.equal((await w.client.post('/plans/request',{...follow,key:randomUUID()})).status,409);
 t.mock.timers.setTime(Date.parse('2027-02-02T05:00:00Z'));await signIn(w);
 const expired=await w.client.get(draft.path);assert.equal(expired.status,200);assert.match(expired.body,/fecha de inicio del 1 de febrero de 2027 ya pasó/);
 assert.doesNotMatch(expired.body,/class="wallet-confirm"/);assert.match(expired.body,/Descartar esta selección/);
 assert.equal((await w.client.post(draft.path+'/accept',draft.data)).status,409);
 assert.equal((await w.client.post(draft.path+'/cancel',{revision:draft.data.revision,reason:'Voy a elegir las fechas de hoy.'})).status,303);
 assert.equal(count(w,'contracts'),1);assert.equal(count(w,'package_orders'),2);
});

test('renovación anual detenida permite revisar el mismo plan y confirmarlo una sola vez para el aniversario',async t=>{
 const w=await world(t,{},'2027-02-01T17:00:00Z');
 const p=await plan(w,{name:'Lealtad anual',term:'ANNUAL',price:'50'});
 const first=await selection(w,[p]);assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 const original=w.db.get('SELECT id FROM wallet_schedules').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,original))).status,303);
 const form=await reviewedContinuity(w);assert.equal(form.continue_on,'2028-02-01');
 await reviewedContinuity(w);
 assert.equal(count(w,'package_orders'),1);assert.equal(count(w,'contracts'),1);
 const review=await w.client.post('/plans/request',form);assert.equal(review.status,303,review.body);
 assert.equal((await w.client.post('/plans/request',form)).location,review.location);assert.equal(count(w,'package_orders'),2);
 const before=await w.client.get('/plans/wallet');assert.match(before.body,/Revisar mi selección/);assert.doesNotMatch(before.body,/Revisar continuidad de Lealtad anual/);
 assert.equal(count(w,'contracts'),1);
 const page=await w.client.get(review.location);assert.equal(page.status,200);
 const confirm={revision:page.body.match(/name="revision" value="([^"]+)"/)[1],offerHash:page.body.match(/name="offerHash" value="([^"]+)"/)[1],confirm:'yes'};
 assert.match(page.body,/1 de febrero de 2028/);
 for(let i=0;i<2;i++)assert.equal((await w.client.post(review.location+'/accept',confirm)).status,303);
 const periods=w.db.all('SELECT starts_on,ends_before FROM contracts ORDER BY starts_on').map(x=>[x.starts_on,x.ends_before]);
 assert.deepEqual(periods,[['2027-02-01','2028-02-01'],['2028-02-01','2029-02-01']]);
 assert.equal(count(w,'wallet_trials'),1);assert.equal(count(w,'wallet_schedules'),2);
 const state=await membershipState(w);assert.equal(state.key,'ENDING');assert.ok(state.facts.some(f=>f.day==='2028-02-01'));
 assert.doesNotMatch((await w.client.get('/plans/wallet')).body,/Revisar continuidad de/);
});

test('renovación rechaza cambios de período, oferta y fecha local y respeta una oferta retirada',async t=>{
 const w=await world(t);
 const original=await plan(w,{name:'Lealtad',price:'5'}),other=await plan(w,{name:'Lealtad anual',term:'ANNUAL',price:'50'});
 const first=await selection(w,[original]);assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 const schedule=w.db.get('SELECT id FROM wallet_schedules').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule))).status,303);
 const reviewed=await reviewedContinuity(w);
 const foreign=w.session(),document=documentFor('otro comercio de continuidad');
 assert.equal((await foreign.post('/register',{company:'Otro comercio',name:'Otra dueña',document,ruc:document+'001',phone:'0991234567',password,consent:'yes'})).status,303);
 await foreign.get('/welcome');await foreign.post('/welcome',{service:'LATER'});await foreign.get('/plans/wallet');
 assert.equal((await foreign.post('/plans/request',{...reviewed,key:randomUUID()})).status,409);
 for(const altered of [{continue_on:'2027-03-01'},{continuation_period:randomUUID()},{start_when:'TODAY'},{['qty_'+original]:'0',['qty_'+other]:'1'}]){
   assert.equal((await w.client.post('/plans/request',{...reviewed,...altered})).status,409);
 }
 assert.equal((await w.client.post('/plans/request',{...reviewed,_csrf:'incorrecto'})).status,403);
 t.mock.timers.setTime(Date.parse('2027-02-01T04:59:59Z'));await signIn(w);
 const last=await reviewedContinuity(w);
 const admin=w.session();
 assert.equal((await admin.post('/login',{document:w.db.get("SELECT document FROM accounts WHERE kind='AGENCY'").document,password})).status,303);
 await admin.get('/businesses');
 assert.equal((await admin.post('/plans/withdraw',{plan:original})).status,303);
 assert.doesNotMatch((await w.client.get('/plans/wallet')).body,/Revisar continuidad de Lealtad/);
 assert.equal((await w.client.post('/plans/request',last)).status,409);
 t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));advanceCalendar(w.db);
 assert.equal((await membershipState(w)).key,'ENDED');
 assert.equal((await w.client.post('/plans/request',last)).status,409);assert.equal(count(w,'package_orders'),1);
});

test('renovación de paquete muestra Wallet y Contenido por separado y reconoce un corte sin datos verificables',async t=>{
 let db,revisionValid=true,paged=false;
 const w=await world(t,{
   account:business=>({business,today:localDay(),branchCount:1,summary:{invoiceCount:paged?2:0,balanceMinor:3000,overdueMinor:0},
     invoices:[],payments:[],paymentCount:0}),
   outlook:()=>({cut:'2027-02-01',due:'2027-02-15',revision:revisionValid?(db.get('SELECT revision FROM wallet_calendar_sync')?.revision??0):-1,
     branches:1,lines:[{from:'2027-01-01',through:'2027-01-31',walletMinor:0,otherMinor:3000,unitMinor:0,months:1,branchCount:null,name:'Wallet y Contenido'}]})
 },'2027-01-01T18:00:00Z');
 db=w.db;const bundle=await plan(w,{name:'Wallet y Contenido',VIDEO:'2',price:'30',wallet_gift:'yes'});
 const first=await selection(w,[bundle]);assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 const amounts=async()=>{const page=await w.client.get('/plans/wallet');assert.equal(page.status,200);return page.body.match(/<div class="wallet-closing-amounts"[\s\S]*?<\/dl>/)[0];};
 const branchPreview=await w.client.get('/management-api/api/staff/branch-directory?opening=1');
 assert.equal(branchPreview.status,200,branchPreview.body);
 assert.deepEqual(JSON.parse(branchPreview.body).opening,{fixedPlan:'Wallet y Contenido'});
 const verified=await amounts();
 assert.match(verified,/Saldo pendiente hoy en Wallet<\/dt><dd>[^<]*0,00/);
 assert.match(verified,/Estimación de Wallet para el 1 de febrero de 2027<\/dt><dd>[^<]*0,00/);
 assert.match(verified,/Otros servicios de los paquetes en ese corte<\/dt><dd>[^<]*30,00/);
 revisionValid=false;paged=true;
 const unknown=await amounts();assert.equal((unknown.match(/Por confirmar/g)||[]).length,2);assert.doesNotMatch(unknown,/0,00/);
 const schedule=db.get('SELECT id FROM wallet_schedules').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule))).status,303);
 assert.equal(count(w,'contracts'),1);
});

test('la pausa revisada exige elegir y protege el plan confirmado entre dos pestañas',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false),path='/plans/wallet/choice';
  priorWalletTrial(w.db,w.id);
  assert.equal((await w.client.post(path,{choice:'start'})).status,303);
  const empty=await reviewedPause(w);
  assert.equal(empty.continuation,'none');
  const first=await selection(w,[standardIds[0]],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
  const monthly=await reviewedPause(w);
  for(const [data,expected] of [[empty,409],[{choice:'stop'},409],[monthly,400],[{...monthly,continuation:'cancel',_csrf:'wrong'},403]]){
    assert.equal((await w.client.post(path,data)).status,expected);
  }
  assert.equal(trialChoice(w.db,w.id).enabled,true);
  assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,monthly.schedule))).status,303);
  const annual=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(annual.path+'/accept',annual.data)).status,303);
  const current=await reviewedPause(w);
  assert.notEqual(current.schedule,monthly.schedule);
  assert.equal((await w.client.post(path,{...monthly,revision:current.revision,continuation:'cancel'})).status,409);
  assert.equal((await w.client.post(path,{...current,continuation:'none'})).status,409);
  assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',current.schedule).ends_before,null);
  assert.equal(trialChoice(w.db,w.id).enabled,true);
});

test('la pausa revisada permite conservar el plan, volver durante la prueba y reactivarse a la fecha aceptada',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false),path='/plans/wallet/choice';
  const offer=await plan(w,{name:'Lealtad',price:'5'});
  const signed=await selection(w,[offer],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(signed.path+'/accept',signed.data)).status,303);
  const keep={...await reviewedPause(w),continuation:'keep'};
  for(let i=0;i<2;i++)assert.equal((await w.client.post(path,keep)).status,303);
  const paused=await membershipState(w);
  assert.equal(paused.key,'TRIAL_PAUSED');assert.match(paused.note,/volverán a activarse automáticamente.*11 de enero de 2027.*Lealtad/);
  const statement=await w.client.get('/billing');
  assert.equal(statement.status,200);
  assert.equal((statement.body.match(/data-wallet-status="TRIAL_PAUSED"/g)||[]).length,1);
  assert.equal(statement.body.split(paused.note).length,2,'Mostrar una sola vez el plan y la fecha de reactivación');
  assert.match(statement.body,/Las tarjetas volverán a activarse automáticamente el 11 de enero de 2027 con Lealtad\./);
  assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
  assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',keep.schedule).ends_before,null);
  assert.equal((await w.client.post(path,{...keep,continuation:'cancel'})).status,409);
  assert.equal((await w.client.post(path,{choice:'start'})).status,303);
  assert.equal((await w.client.post(path,keep)).status,409);
  assert.equal(trialChoice(w.db,w.id).lastDay,'2027-01-10');
  assert.equal((await w.client.post(path,{...await reviewedPause(w),continuation:'keep'})).status,303);
  t.mock.timers.setTime(Date.parse('2027-01-10T16:00:00Z'));await signIn(w);
  const last=JSON.parse((await w.client.get('/plans/wallet/state')).body);
  assert.match(last.description,/Prueba en pausa/);assert.match(last.subscription.note,/Hoy es el último día.*activarse automáticamente/);
  assert.match(last.reminder.description,/Lealtad.*11 de enero de 2027.*volverán a activarse/);assert.equal(last.reminder.href,'/plans/wallet');
  t.mock.timers.setTime(Date.parse('2027-01-11T05:00:00Z'));advanceCalendar(w.db);await signIn(w);
  assert.equal((await membershipState(w)).key,'ACTIVE');assert.equal(count(w,'contracts'),1);
});

test('la pausa revisada cancela el paquete completo en una sola transacción con reintento de envío y sin días facturables',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false),path='/plans/wallet/choice';
  assert.equal((await w.client.post('/services/activate',{service:'WEB'})).status,303);
  const bundle=await plan(w,{name:'Wallet con contenido',VIDEO:'2',price:'30',wallet_gift:'yes'});
  const selectionPage=await selection(w,[bundle],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(selectionPage.path+'/accept',selectionPage.data)).status,303);
  const cancel={...await reviewedPause(w),continuation:'cancel'};
  const rev=()=>w.db.get('SELECT revision,sent FROM wallet_calendar_sync WHERE company_id=?',w.id);
  const scheduling=()=>w.db.get('SELECT starts_on,ends_before FROM wallet_schedules WHERE id=?',cancel.schedule);
  const original=rev();
  w.db.run("CREATE TRIGGER failed_pause BEFORE UPDATE OF status ON company_services WHEN NEW.service='WALLET' AND NEW.status='SETUP' BEGIN SELECT RAISE(ABORT,'Interrupción simulada'); END");
  assert.equal((await w.client.post(path,cancel)).status,500);
  w.db.run('DROP TRIGGER failed_pause');
  assert.equal(trialChoice(w.db,w.id).enabled,true);assert.deepEqual(rev(),original);assert.equal(scheduling().ends_before,null);
  w.native.registrationUnavailable(true);
  assert.equal((await w.client.post(path,cancel)).status,303);
  const pending=rev();assert.ok(pending.revision>pending.sent);
  const snapshot=calendarSnapshot(w.db,w.id);
  assert.equal(snapshot.trialActive,false);assert.equal(snapshot.trialEndsBefore,'2027-01-11');
  assert.equal(snapshot.entries.length,1);assert.equal(snapshot.entries[0].startsOn,snapshot.entries[0].endsBefore);
  assert.match((await w.client.get('/plans/wallet')).body,/Estamos enviando la pausa/);
  w.native.registrationUnavailable(false);
  assert.equal((await w.client.post(path,cancel)).status,303);assert.equal(rev().revision,pending.revision);assert.equal(rev().sent,pending.revision);
  assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='RENOVACIÓN_DETENIDA'").n,1);
  assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='PRUEBA_DESACTIVADA'").n,1);
  assert.equal(trialChoice(w.db,w.id).lastDay,'2027-01-10');
  assert.match((await w.client.get(selectionPage.path)).body,/Importe a pagar por esta programación <strong>[^<]*0,00/);
  t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));advanceCalendar(w.db);advanceCalendar(w.db);
  assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE cancelled_at IS NULL').n,0);
  assert.equal(w.db.get('SELECT applied FROM scheduled_services WHERE contract_id=?',cancel.schedule).applied,0);
  const service=key=>w.db.get('SELECT status FROM company_services WHERE company_id=? AND service=?',w.id,key)?.status;
  assert.equal(service('WEB'),'ACTIVE');assert.notEqual(service('SOCIAL'),'ACTIVE');assert.notEqual(service('WALLET'),'ACTIVE');
});

test('la pausa revisada al pasar la medianoche de Ecuador conserva el período que ya comenzó',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false);
  const order=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
  t.mock.timers.setTime(Date.parse('2027-01-11T04:59:59Z'));await signIn(w);
  const review={...await reviewedPause(w),continuation:'cancel'};
  t.mock.timers.setTime(Date.parse('2027-01-11T05:00:00Z'));
  const response=await w.client.post('/plans/wallet/choice',review);
  assert.equal(response.status,409);assert.match(response.body,/Ver mi suscripción/);
  assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',review.schedule).ends_before,null);
  advanceCalendar(w.db);assert.equal((await membershipState(w)).key,'ACTIVE');
});

test('four reported routes lead to Wallet without redirect loops or provisioning',async t=>{
 const w=await world(t);await plan(w);
 for(const route of ['/plans','/plans/wallet','/wallet','/services']) {
  let r=await w.client.get(route),steps=0;
  while(r.status===303){assert.ok(++steps<3,route);r=await w.client.get(r.location);}
  assert.equal(r.status,200,route);assert.doesNotMatch(r.body,/identificación del proveedor/);
 }
 assert.equal(w.native.registrations.size,0);assert.equal(state(w),'INACTIVE');assert.equal(count(w,'contracts'),0);
});
test('published price review needs explicit owner consent and never admin approval or configured legal provider',async t=>{
 const w=await world(t),p=await plan(w),o=await selection(w,[p]);
 assert.ok(o.data.offerHash);assert.match(o.body,/13,75/);assert.match(o.body,/Aceptar y activar Wallet/);assert.doesNotMatch(o.body,/Lúmina revisará tu selección/);
 const checkbox=o.body.match(/<input[^>]*name="confirm"[^>]*>/)[0];assert.match(checkbox,/required/);assert.doesNotMatch(checkbox,/checked/);
 assert.equal((await w.client.post(o.path+'/accept',{...o.data,confirm:''})).status,400);assert.equal(w.native.registrations.size,0);
 const r=await w.client.post(o.path+'/accept',{...o.data,amount:'0',price:'0',companyId:randomUUID()});assert.equal(r.status,303,r.body);assert.equal(r.location,'/wallet');
 assert.equal(state(w),'ACTIVE');assert.equal(w.db.get('SELECT approved FROM companies').approved,0);assert.equal(count(w,'agency_legal'),0);
 assert.equal(w.db.get('SELECT agreed_minor FROM contracts').agreed_minor,1375);assert.equal(w.db.get('SELECT status FROM package_orders').status,'ACTIVE');
 assert.equal(w.native.registrations.size,1);assert.equal((await w.client.get('/wallet')).status,200);
 const status=JSON.parse((await w.client.get('/plans/wallet/state')).body);assert.equal(status.kind,'CATALOG');assert.equal(status.active,true);assert.match(status.description,/Mi oferta publicada/);
 assert.ok(!w.native.calls.some(c=>c.path.includes('lumina-subscription')));
});
test('duplicate clicks and response retry create one agreement and one native business',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);
 const results=await Promise.all([1,2,3].map(()=>w.client.post(o.path+'/accept',o.data)));assert.ok(results.every(r=>r.status===303),results.map(r=>r.status));
 assert.equal(count(w,'contracts'),1);assert.equal(w.native.registrations.size,1);assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='PROPUESTA_ACEPTADA'").n,1);
});
test('a lost native registration response retains the order and recovers the same tenant',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);w.native.loseRegistrationResponse();
 const failed=await w.client.post(o.path+'/accept',o.data);assert.equal(failed.status,503);assert.match(failed.body,/Aceptar y activar Wallet/);assert.equal(count(w,'contracts'),0);assert.equal(state(w),'INACTIVE');
 const tenant=w.native.registrations.get(w.id).id;
 const retry=await w.client.post(o.path+'/accept',o.data);assert.equal(retry.status,303,retry.body);assert.equal(w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant,tenant);assert.notEqual(tenant,w.native.business.id);assert.equal(w.native.registrations.size,1);
});
test('provider unavailable cannot create accepted agreements or active services',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);w.native.registrationUnavailable(true);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,503);assert.equal(count(w,'contracts'),0);assert.equal(state(w),'INACTIVE');assert.equal(w.db.get('SELECT status FROM package_orders').status,'REQUESTED');
 w.native.registrationUnavailable(false);assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
});
test('withdrawn offers, altered review hashes and stale revisions cannot activate',async t=>{
 const w=await world(t),p=await plan(w),o=await selection(w,[p]);
 for(const data of [{...o.data,offerHash:'tampered'},{...o.data,revision:'0'}])assert.equal((await w.client.post(o.path+'/accept',data)).status,409);
 await w.admin.post('/plans/withdraw',{plan:p});assert.equal((await w.client.post(o.path+'/accept',o.data)).status,409);assert.equal(w.native.registrations.size,0);assert.equal(count(w,'contracts'),0);
});
test('agency, collaborator, another owner and invalid CSRF cannot accept for the owner',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]),member=await colleague(w,w.client,{name:'Cajera',document:documentFor('cashier'),'WALLET.VIEW':'yes'});
 assert.equal((await w.admin.post('/agency'+o.path+'/accept?company='+w.id,o.data)).status,403);
 assert.equal((await member.session.post(o.path+'/accept',o.data)).status,403);
 assert.equal((await w.client.post(o.path+'/accept',{...o.data,_csrf:'wrong'})).status,403);
 const other=w.session(),document=documentFor('another');await other.post('/register',{company:'Otro',name:'Otra',document,ruc:document+'001',phone:'0991112233',password,consent:'yes',category:'CAFE'});await other.get('/welcome');await other.post('/welcome',{service:'LATER'});
 assert.equal((await other.post(o.path+'/accept',{...o.data,company:w.id})).status,404);assert.equal(count(w,'contracts'),0);
});
test('business suspension during native preparation prevents agreement acceptance and service access',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);
 w.native.beforeRequest(async({path})=>{if(path==='/api/staff/account')w.db.run("INSERT INTO business_controls(company_id,state,reason,revision,updated_at) VALUES(?,'SUSPENDED','Test pause',1,'2026-11-15') ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id);});
 const r=await w.client.post(o.path+'/accept',o.data);assert.equal(r.status,423,r.body);assert.equal(count(w,'contracts'),0);assert.notEqual(state(w),'ACTIVE');
});
test('owner revision revoked during preparation never signs an agreement',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);
 w.native.beforeRequest(async({path})=>{if(path==='/api/staff/account')w.db.run('UPDATE accounts SET revision=revision+1 WHERE company_id=?',w.id);});
 const r=await w.client.post(o.path+'/accept',o.data);assert.ok([401,403].includes(r.status),String(r.status));assert.equal(count(w,'contracts'),0);assert.notEqual(state(w),'ACTIVE');
});
test('a monthly package with Wallet activates included services at its published total',async t=>{
 const w=await world(t),p=await plan(w,{VIDEO:'2',WEBSITE:'1',name:'Contenido con Wallet',price:'120',wallet_gift:'yes'}),o=await selection(w,[p]);
 const r=await w.client.post(o.path+'/accept',o.data);assert.equal(r.status,303,r.body);assert.equal(w.db.get('SELECT agreed_minor FROM contracts').agreed_minor,12000);
 for(const code of ['WALLET','SOCIAL','WEB'])assert.equal(w.db.get('SELECT status FROM company_services WHERE service=?',code)?.status,'ACTIVE',code);
 const page=await w.client.get('/plans/wallet');assert.match(page.body,/Contenido con Wallet/);assert.match(page.body,/120,00/);assert.match(page.body,/Wallet mensual/);
});
test('two overlapping Wallet selections cannot create duplicate commercial agreements',async t=>{
 const w=await world(t),p=await plan(w),key=randomUUID();
 const submit=key=>w.client.post('/plans/request',{key,['qty_'+p]:'1'});
 const responses=await Promise.all([submit(key),submit(randomUUID())]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[303,409]);
 const path=responses.find(r=>r.status===303).location,body=(await w.client.get(path)).body;
 const data={revision:'1',confirm:'yes',offerHash:body.match(/name="offerHash" value="([^"]+)"/)[1]};
 assert.equal((await w.client.post(path+'/accept',data)).status,303);
 assert.equal((await submit(randomUUID())).status,409);
 const alias=await plan(w,{name:'Otra mensual'});
 assert.equal((await w.client.post('/plans/request',{key:randomUUID(),start_when:'NEXT_MONTH',['qty_'+alias]:'1'})).status,409);
 const annual=await plan(w,{name:'Wallet anual',term:'ANNUAL',price:'50'});
 const offers=(await w.client.get('/plans/wallet')).body;
 assert.match(offers,/Tu plan actual/);assert.match(offers,/Cambiar a anual/);
 const change=await selection(w,[annual],{start_when:'NEXT_MONTH'});
 assert.match(change.body,/Wallet anual/i);assert.match(change.body,/Confirmar para el próximo período/);assert.equal((await w.client.post(change.path+'/accept',change.data)).status,303);
 const periods=w.db.all('SELECT * FROM wallet_schedules ORDER BY starts_on');
 assert.equal(periods.length,2);assert.equal(periods[0].ends_before,periods[1].starts_on);
 assert.equal((await w.client.post('/plans/request',{key:randomUUID(),start_when:'NEXT_MONTH',['qty_'+annual]:'1'})).status,409);
 assert.equal(count(w,'contracts'),2);
});
test('unpriced and custom one-off work does not fabricate a final price or duration',async t=>{
 const w=await world(t),p=await plan(w,{price_type:'QUOTE',price:''}),o=await selection(w,[p]);assert.equal(o.data.offerHash,undefined);assert.match(o.body,/Por cotizar/);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,409);assert.equal(count(w,'contracts'),0);assert.equal(w.native.registrations.size,0);
});
test('previously quoted Wallet orders activate on owner acceptance without a second admin action',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]),line=w.db.get('SELECT id FROM package_order_lines');
 const quote=await w.admin.post('/agency'+o.path+'/quote?company='+w.id,{revision:'1',['price_'+line.id]:'11.25',['start_'+line.id]:localDay(),terms:'Precio final acordado para este período.'});assert.equal(quote.status,303,quote.body);
 const r=await w.client.post(o.path+'/accept',{revision:'2',confirm:'yes'});assert.equal(r.status,303,r.body);assert.equal(state(w),'ACTIVE');assert.equal(w.db.get('SELECT agreed_minor FROM contracts').agreed_minor,1125);
});
test('old active contracts repair pending service through explicit POST, never by reading',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant;w.db.run("UPDATE company_services SET status='SETUP' WHERE service='WALLET'");
 const p=await w.client.get('/plans/wallet');assert.equal(p.status,200);assert.match(p.body,/Activar mi Wallet/);assert.equal(state(w),'SETUP');
 assert.equal((await w.client.post('/plans/wallet/resume',{confirm:'yes'})).status,303);assert.equal(state(w),'ACTIVE');assert.equal(count(w,'contracts'),1);assert.equal(w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant,tenant);
});
test('a mid-transaction failure rolls back consent, contract and all service changes',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]),run=w.db.run;
 w.db.run=(sql,...args)=>{if(sql.startsWith('INSERT INTO company_services'))throw new Error('Test transaction failure');return run(sql,...args);};
 const r=await w.client.post(o.path+'/accept',o.data);assert.equal(r.status,500);w.db.run=run;
 assert.equal(w.db.get('SELECT status FROM package_orders').status,'REQUESTED');assert.equal(count(w,'contracts'),0);assert.equal(state(w),'INACTIVE');
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);assert.equal(w.native.registrations.size,1);
});

test('automatic renewal keeps the published price and produces one agreement per first of month',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 const first=w.db.get('SELECT * FROM contracts');
 assert.equal((await w.client.post('/plans/request',{key:randomUUID(),renewal:first.id})).status,409);
 advanceCalendar(w.db,first.ends_before);advanceCalendar(w.db,first.ends_before);
 const periods=w.db.all('SELECT * FROM contracts ORDER BY starts_on');
 assert.equal(periods.length,2);assert.equal(periods[1].starts_on,first.ends_before);
 assert.equal(periods[1].agreed_minor,first.agreed_minor);assert.equal(periods[1].schedule_id,first.schedule_id);
 assert.equal(w.native.registrations.size,1);assert.equal(state(w),'ACTIVE');
});
test('Wallet owners can add Content next month and replace Wallet with one combined plan at the cut',async t=>{
 const w=await world(t),single=await plan(w),first=await selection(w,[single]);
 assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant;
 const add=await selection(w,[await plan(w,{name:'Contenido mensual',WALLET:'0',VIDEO:'1',price:'20'})],{start_when:'NEXT_MONTH'});
 assert.ok(add.data.offerHash);assert.equal((await w.client.post(add.path+'/accept',add.data)).status,303);
 const combo=await plan(w,{name:'Wallet y página web',WEBSITE:'1',price:'30',wallet_gift:'yes'});
 const change=await selection(w,[combo],{start_when:'NEXT_MONTH'});
 assert.equal((await w.client.post(change.path+'/accept',change.data)).status,303);
 assert.notEqual(w.db.get("SELECT status FROM company_services WHERE service='SOCIAL'")?.status,'ACTIVE');
 assert.notEqual(w.db.get("SELECT status FROM company_services WHERE service='WEB'")?.status,'ACTIVE');
 const cut=nextCut(localDay());advanceCalendar(w.db,cut);advanceCalendar(w.db,cut);
 assert.equal(w.db.get("SELECT count(*) n FROM contracts c JOIN plan_items p ON p.plan_id=c.plan_id AND p.service='WALLET' WHERE c.starts_on<=? AND c.ends_before>?",cut,cut).n,1);
 for(const service of ['SOCIAL','WEB','WALLET'])assert.equal(w.db.get('SELECT status FROM company_services WHERE service=?',service)?.status,'ACTIVE');
 assert.equal(w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant,tenant);
 const week=new Date(Date.parse(nextCut(cut))-4*86400000).toISOString().slice(0,10);
 assert.deepEqual(expiryAlerts(w.db,w.id,week).map(n=>n.name),['Contenido mensual']);
});
test('cancelling a scheduled replacement keeps the original plan and fee',async t=>{
 const w=await world(t),o=await selection(w,[await plan(w)]);await w.client.post(o.path+'/accept',o.data);
 const next=await selection(w,[await plan(w,{name:'Otros servicios',VIDEO:'1'})],{start_when:'NEXT_MONTH'});
 assert.equal((await w.client.post(next.path+'/accept',next.data)).status,303);
 const current=w.db.get('SELECT * FROM wallet_schedules ORDER BY starts_on LIMIT 1'),future=w.db.get('SELECT * FROM wallet_schedules ORDER BY starts_on DESC LIMIT 1');
 const review=await reviewedStop(w,future.id);
 assert.equal((await w.client.post('/plans/wallet/stop',review)).status,303);
 assert.equal((await w.client.post('/plans/wallet/stop',review)).status,303);
 assert.equal(w.db.get("SELECT count(*) AS n FROM audit WHERE subject_id=? AND action='RENOVACIÓN_DETENIDA'",future.id).n,1);
 assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',current.id).ends_before,null);
 advanceCalendar(w.db,future.starts_on);
 assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE starts_on=? AND cancelled_at IS NULL AND plan_id=?',future.starts_on,current.plan_id).n,1);
});
test('first statement counts the enrollment date and actual calendar days',()=>{
 assert.deepEqual(firstStatement('2027-04-22',499),{cut:'2027-05-01',due:'2027-05-15',days:9,monthDays:30,amount:150});
 assert.equal(firstStatement('2028-02-29',499).amount,17);
 assert.deepEqual(firstStatement('2026-11-22',499),{cut:'2026-12-01',due:'2026-12-15',days:9,monthDays:30,amount:150});
 assert.equal(firstStatement('2026-12-31',499,'2027-01-01').amount,16);
 assert.equal(firstStatement('2027-01-22',499).amount,161);
 assert.equal(firstStatement('2027-02-01',499).cut,'2027-03-01');
 assert.equal(firstStatement('2027-01-01',5000,null,12).amount,5000);
});

test('free Wallet has a single reversible choice and never creates a purchase in November or December',async t=>{
 const w=await world(t,{},'2026-11-20T17:00:00Z'),p=await plan(w,{name:'Lealtad',price:'4.99'});
 for(const date of ['2026-11-20T17:00:00Z','2026-12-31T23:00:00Z']){
  t.mock.timers.setTime(new Date(date).getTime());await signIn(w);
  const page=await w.client.get('/plans/wallet');
  assert.match(page.body,/Se registraría el 1 de febrero de 2027 y podrías pagarlo hasta el 15 de febrero de 2027/);
  assert.match(page.body,/Reanudar mi prueba gratuita/);assert.match(page.body,/<h3>Lealtad<\/h3>/);assert.match(page.body,/value="AFTER_TRIAL"/);assert.doesNotMatch(page.body,/4,99/);
  const catalog=await w.client.get('/plans');assert.match(catalog.body,/<h3>Lealtad<\/h3>/);assert.ok(catalog.body.includes('form="after-trial-'+p+'"'));assert.doesNotMatch(catalog.body,/data-package-quantity/);
  assert.equal((await w.client.post('/requests',{type:'PLAN',plan:p})).status,409);
  for(const start_when of ['TODAY','NEXT_MONTH'])assert.equal((await w.client.post('/plans/request',{key:randomUUID(),['qty_'+p]:'1',start_when})).status,409);
  for(const choice of ['start','start','stop','start','stop'])assert.equal((await w.client.post('/plans/wallet/choice',{choice})).status,303);
 }
 assert.equal(count(w,'package_orders'),0);assert.equal(count(w,'contracts'),0);assert.equal(count(w,'wallet_schedules'),0);assert.equal(w.native.registrations.size,1);
 assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
});

test('a new business can discover its published Wallet price before activation and throughout its own free month',async t=>{
 const w=await world(t,{},'2026-12-01T17:00:00Z',false);
 const published=await plan(w,{name:'Lealtad',price:'5'});
 const hidden=await plan(w,{name:'Plan retirado',price:'5'});
 assert.equal((await w.admin.post('/plans/withdraw',{plan:hidden})).status,303);
 for(const choice of [null,'start','stop']){
  if(choice==='start')priorWalletTrial(w.db,w.id);
  if(choice)assert.equal((await w.client.post('/plans/wallet/choice',{choice})).status,303);
  const page=await w.client.get('/plans?view=catalog');
  assert.equal(page.status,200);
  const cards=page.body.match(/<article\b[^>]*data-package[^>]*>[\s\S]*?<\/article>/g)||[];
  assert.equal(cards.length,1);
  if(!choice)assert.match(page.body,/href="\/plans\/wallet">Elegir mi plan de Wallet/);
  assert.match(cards[0],/<h3>Lealtad<\/h3>/);assert.match(cards[0],/5,00/);
  assert.match(cards[0],/por sucursal/);assert.match(cards[0],/Primer mes gratis/);
  assert.ok(cards[0].includes('Revisar Lealtad'));assert.ok(cards[0].includes('form="after-trial-'+published+'"'));
  assert.ok(page.body.includes('name="start_when" value="AFTER_TRIAL"'));assert.ok(page.body.includes('name="qty_'+published+'" value="1"'));
  assert.doesNotMatch(page.body,/data-package-quantity|Todavía no hay ofertas publicadas|Plan retirado/);
  const wallet=await w.client.get('/plans/wallet');assert.match(wallet.body,/<h3>Lealtad<\/h3>/);assert.ok(wallet.body.includes('id="oferta-'+published+'"'));
  for(const id of [published,standardIds[0]])assert.equal((await w.client.post('/plans/request',{key:randomUUID(),['qty_'+id]:'1'})).status,409);
 }
 for(const table of ['package_orders','contracts','wallet_schedules'])assert.equal(count(w,table),0);
 t.mock.timers.setTime(Date.parse('2027-01-02T17:00:00Z'));await signIn(w);
 const page=await w.client.get('/plans');
 assert.match(page.body,new RegExp('name="qty_'+published+'"'));
 assert.doesNotMatch(page.body,/<h3>Wallet mensual<\/h3>|Plan retirado/);assert.match(page.body,/<h3>Wallet anual<\/h3>/);
 const review=await selection(w,[published]);assert.match(review.body,/Lealtad/);
 const admin=w.session();
 assert.equal((await admin.post('/login',{document:'1748225842',password})).status,303);
 await admin.get('/businesses');await admin.post('/plans/withdraw',{plan:published});
 assert.equal(w.db.get('SELECT published FROM plans WHERE id=?',published).published,0);
 assert.equal((await w.client.post(review.path+'/accept',review.data)).status,409);
 assert.equal(count(w,'wallet_schedules'),0);
});

test('two publications for the same Wallet rate retain their names and cannot reserve it twice',async t=>{
 const w=await world(t), first=await plan(w,{name:'Lealtad',price:'5'}),second=await plan(w,{name:'Fidelidad',price:'5'});
 const catalog=await w.client.get('/plans/wallet');
 for(const name of ['Lealtad','Fidelidad','Wallet anual'])assert.ok(catalog.body.includes('<h3>'+name+'</h3>'));
 assert.doesNotMatch(catalog.body,/<h3>Wallet mensual<\/h3>/);
 const send=(ids,key=randomUUID())=>w.client.post('/plans/request',{key,...Object.fromEntries(ids.map(id=>['qty_'+id,'1']))});
 assert.equal((await send([first,second])).status,409);assert.equal(count(w,'package_orders'),0);
 const key=randomUUID(),order=await selection(w,[first],{key});
 assert.match(order.body,/Lealtad/);assert.equal((await send([first],key)).location,order.path);
 assert.equal((await send([second],key)).status,409);
 assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
 assert.equal((await send([second])).status,409);assert.equal(count(w,'wallet_schedules'),1);
 assert.equal(w.db.get('SELECT name FROM wallet_schedule_offers').name,'Lealtad');
 w.db.run('UPDATE wallet_calendar_sync SET sent=0 WHERE company_id=?',w.id);
 const entry=calendarSnapshot(w.db,w.id).entries.find(e=>e.feeMinor===500);
 assert.equal(entry.name,'Lealtad');assert.equal(entry.perBranch,true);
 assert.equal(w.db.get('SELECT plan_id FROM wallet_schedules').plan_id,standardIds[0]);
 assert.match((await w.client.get('/plans?view=agreements')).body,/Lealtad/);
 assert.match((await w.client.get('/plans/wallet')).body,/Lealtad/);
});

test('midnight in Ecuador requires fresh consent and a returning owner is billed only from confirmation',async t=>{
 const w=await world(t,{},'2027-01-01T04:59:59Z');
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant;
 t.mock.timers.setTime(Date.parse('2027-01-01T05:00:00Z'));
 assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 const page=await w.client.get('/plans/wallet');assert.match(page.body,/Wallet mensual/);assert.match(page.body,/Wallet anual/);assert.match(page.body,/Ahora no/);
 assert.match((await w.client.get('/home')).body,/¿Quieres continuar con Wallet/);
 await w.client.post('/plans/wallet/choice',{choice:'later'});assert.doesNotMatch((await w.client.get('/home')).body,/¿Quieres continuar con Wallet/);
 t.mock.timers.setTime(Date.parse('2027-01-22T16:00:00Z'));await signIn(w);
 const standard='b32a3473-4d70-45ee-9937-9d702510a001',o=await selection(w,[standard]);
 assert.match(o.body,/1,61/);assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 const schedule=w.db.get('SELECT * FROM wallet_schedules');assert.equal(schedule.starts_on,'2027-01-22');assert.equal(schedule.consent_on,schedule.starts_on);
 await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule.id));
 t.mock.timers.setTime(Date.parse('2027-02-08T16:00:00Z'));advanceCalendar(w.db);await signIn(w);
 assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 const back=await selection(w,[standard]);assert.equal((await w.client.post(back.path+'/accept',back.data)).status,303);
 assert.equal(w.db.get('SELECT loyalty_tenant FROM companies').loyalty_tenant,tenant);
 assert.deepEqual(w.db.all('SELECT starts_on,ends_before FROM wallet_schedules ORDER BY starts_on').map(x=>[x.starts_on,x.ends_before]),[['2027-01-22','2027-02-01'],['2027-02-08',null]]);
});

test('standard Wallet freezes the reviewed branch count and charges the displayed business total once',async t=>{
 let branches=2,revision=0;
 const w=await world(t,{outlook:()=>({cut:'2027-02-01',due:'2027-02-15',revision,branches,branchHistory:[],lines:[]}),
   account:async()=>({branchCount:branches,membership:null,summary:{balanceMinor:0}}),
   subscription:async()=>({body:{accepted:false,recurring:false,branches:Array.from({length:branches||0},(_,i)=>({name:'Sucursal '+(i+1)}))}})},'2027-01-01T04:59:00Z');
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 t.mock.timers.setTime(Date.parse('2027-01-01T05:01:00Z'));
 const rate=await plan(w,{price:'4.99',name:'Lealtad'}),o=await selection(w,[rate]);
 assert.match(o.body,/10,00/);assert.match(o.body,/2 sucursales/);
 const catalog=(await w.client.get('/plans?view=catalog')).body;
 assert.match(catalog,new RegExp('id="offer-'+rate+'"[^>]*data-price="1000"'));
 assert.match(catalog,new RegExp('id="offer-'+standardIds[1]+'"[^>]*data-price="10000"'));
 assert.match(o.body,/Pagar hasta el<\/dt><dd>15 de febrero de 2027/);
 assert.match(o.body,/Se registra el<\/dt><dd>1 de febrero de 2027/);
 assert.match(o.body,/Precio mensual del negocio<\/dt><dd>[^<]*10,00/);
 branches=undefined;
 const uncertain=await w.client.get('/plans/wallet');
 assert.match(uncertain.body,/Total por confirmar/);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,503);
 assert.equal(count(w,'contracts'),0);
 branches=3;
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,409);
 const updated=await w.client.get(o.path);
 assert.match(updated.body,/15,00/);
 const form={...o.data,offerHash:updated.body.match(/name="offerHash" value="([^"]+)"/)[1]};
 assert.equal((await w.client.post(o.path+'/accept',form)).status,303);
 assert.equal((await w.client.post(o.path+'/accept',form)).status,303);
 assert.equal(w.db.get('SELECT initial_branches FROM wallet_schedules').initial_branches,3);
 assert.equal(count(w,'contracts'),1);
 assert.match((await w.client.get(o.path)).body,/15,00/);
 revision=w.db.get('SELECT revision FROM wallet_calendar_sync WHERE company_id=?',w.id).revision;
 assert.equal((await w.admin.post('/plans',{name:'Contenido mensual',term:'MONTHLY',VIDEO:'1',wallet:'NONE',price:'30'})).status,303);
 const extra=w.db.get("SELECT id FROM plans WHERE name='Contenido mensual'").id;
 const change=await selection(w,[extra],{start_when:'NEXT_MONTH'});
 const compare=change.body.split('aria-label="Comparación de servicios"')[1];
 assert.match(compare,/Tarifas desde el/);assert.match(compare,/45,00 por mes/);
});
test('trial bundles quote only other services and cannot authorize Wallet for January',async t=>{
 const w=await world(t,{},'2026-12-15T16:00:00Z'),p=await plan(w,{name:'Wallet y contenido',price:'24.99',VIDEO:'1',other_price:'20'});
 const page=await w.client.get('/plans');assert.match(page.body,/20,00/);assert.doesNotMatch(page.body,/24,99/);
 const o=await selection(w,[p],{start_when:'NEXT_MONTH'});assert.match(o.body,/20,00/);assert.ok(o.data.offerHash);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 t.mock.timers.setTime(Date.parse('2027-01-01T05:00:00Z'));advanceCalendar(w.db);await signIn(w);
 assert.equal(w.db.get("SELECT status FROM company_services WHERE service='SOCIAL'").status,'ACTIVE');
 assert.equal(count(w,'wallet_schedules'),0);assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 // Simulate an activated mixed order carried forward from the previous release.
 w.db.run("UPDATE package_order_lines SET plan_id=?,wallet='INCLUDED',unit_minor=2499,quoted_other_minor=2000,items_json=?",p,JSON.stringify([{service:'WALLET',quantity:1},{service:'VIDEO',quantity:1}]));
 const old=await w.client.get(o.path);assert.match(old.body,/Acuerdo durante la prueba/);assert.match(old.body,/20,00/);assert.doesNotMatch(old.body,/24,99|Tu primer cargo de Wallet/);
});

test('archived trial requests stay readable and cannot reserve a paid period or be accepted by direct link',async t=>{
 const w=await world(t),p=await plan(w,{name:'Lealtad'}),o=await selection(w,[p]);
 w.db.run("UPDATE package_orders SET trial_archive=1,created_at='2026-11-20T14:00:00Z'");
 const historical=await w.client.get(o.path);assert.match(historical.body,/Historial de la prueba/);assert.doesNotMatch(historical.body,/Aceptar y activar|offerHash|13,75/);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,409);
 assert.doesNotMatch((await w.client.get('/plans?view=orders')).body,new RegExp(o.path));
 assert.match((await w.client.get('/plans?view=orders&history=trial')).body,new RegExp(o.path));
 const fresh=await selection(w,[p]);assert.equal((await w.client.post(fresh.path+'/accept',fresh.data)).status,303);
});

test('Wallet selections return to the subscription on conflicts and open an idempotent confirmation after acceptance',async t=>{
  const w=await world(t);
  const rate=await plan(w,{name:'Wallet mensual de prueba',price:'4.99'});
  const first=await selection(w,[rate],{source:'wallet'});
  const conflict=await w.client.post('/plans/request',{source:'wallet',key:randomUUID(),['qty_'+rate]:'1'});
  assert.equal(conflict.status,409);
  assert.match(conflict.body,/Mi suscripción de Wallet/);
  assert.match(conflict.body,/role="alert"/);
  assert.ok(conflict.body.includes(first.path));
  assert.equal(count(w,'package_orders'),1);
  for(let attempt=0;attempt<2;attempt++){
    const result=await w.client.post(first.path+'/accept',{...first.data,source:'wallet'});
    assert.equal(result.status,303,result.body);
    assert.equal(result.location,first.path);
  }
  const confirmed=await w.client.get(first.path);
  assert.equal(confirmed.status,200);
  assert.ok(!confirmed.body.includes('action="'+first.path+'/accept"'));
  assert.match(confirmed.body,/Abrir Wallet/);
  assert.equal(count(w,'contracts'),1);
  assert.equal(count(w,'wallet_schedules'),1);
});

test('a pending Wallet order stays visible after other business orders and can be discarded from the subscription',async t=>{
  const w=await world(t),rate=await plan(w),wallet=await selection(w,[rate]);
  const ownerId=w.db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",w.id).id;
  for(let i=0;i<22;i++){
    w.db.run(`INSERT INTO package_orders(id,company_id,submitted_by,submission_key,status,notes,created_at)
      VALUES(?,?,?,?,'CANCELLED','','2027-01-23T14:00:00Z')`,randomUUID(),w.id,ownerId,randomUUID());
  }
  assert.ok(!(await w.client.get('/plans?view=orders')).body.includes(wallet.path));
  const center=await w.client.get('/plans/wallet');
  assert.equal(center.status,200);
  assert.ok(center.body.includes(wallet.path));
  const cancel=await w.client.post(wallet.path+'/cancel',{revision:wallet.data.revision,reason:'Prefiero decidir más adelante.',source:'wallet'});
  assert.equal(cancel.status,303);
  assert.equal(cancel.location,'/plans/wallet');
  assert.ok(!(await w.client.get(cancel.location)).body.includes(wallet.path));
  assert.equal(count(w,'contracts'),0);
});

test('catalog prices round once per unit across services and preserve other cents and quotes',async t=>{
 const w=await world(t);
 assert.equal(priceFromInput('0,99'),100);assert.equal(priceFromInput('18.98'),1898);
 assert.equal(priceFromInput('99999999.99'),priceFromInput('100000000.00'));assert.equal(priceFromInput('',true),null);
 for(const [service,scope] of [['VIDEO','MONTHLY'],['WEBSITE','ONE_OFF'],['IDENTITY','ONE_OFF']]){
   const id=await plan(w,{name:'Servicio '+service,WALLET:'0',[service]:'1',term:scope,price:'29.99'});
   assert.equal(w.db.get('SELECT price_minor FROM plans WHERE id=?',id).price_minor,3000);
   // Previously published immutable catalog records also use the new price for a new purchase.
   w.db.run('UPDATE plans SET price_minor=2999 WHERE id=?',id);
   assert.equal(getPlan(w.db,id).price_minor,3000);
 }
 const bundle=await plan(w,{name:'Paquete con contenido',price:'34,99',VIDEO:'1',other_price:'29.99'});
 const o=await selection(w,[bundle]);assert.match(o.body,/35,00/);
 const line=w.db.get('SELECT * FROM package_order_lines WHERE order_id=?',o.path.split('/').at(-1));
 assert.equal(line.unit_minor,3500);assert.equal(line.quoted_other_minor,3000);
});
test('installing over earlier prices reissues unsigned quotes once and preserves accepted amounts',async t=>{
 const w=await world(t), id=await plan(w,{name:'Paquete',price:'24.99',VIDEO:'1',other_price:'19.99'});
 const o=await selection(w,[id]), order=o.path.split('/').at(-1);
 const dir=mkdtempSync(join(tmpdir(),'lumina-prices-')),file=join(dir,'prior.sqlite');
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 w.db.run('VACUUM INTO ?',file);
 const prior=new DatabaseSync(file);
 const open=prior.prepare('SELECT id,company_id,submitted_by FROM package_orders WHERE id=?').get(order);
 prior.prepare("DELETE FROM lumina_extensions WHERE name='commercial-prices'").run();
 prior.exec('ALTER TABLE package_order_lines DROP COLUMN quoted_other_minor');
 prior.prepare('UPDATE plan_billing SET other_minor=1999 WHERE plan_id=?').run(id);
 prior.prepare('UPDATE package_order_lines SET catalog_minor=2499,unit_minor=2499 WHERE order_id=?').run(order);
 const closed=randomUUID(),now='2027-01-02T18:00:00.000Z';
 prior.prepare("INSERT INTO package_orders(id,company_id,submitted_by,submission_key,status,notes,created_at,accepted_at) VALUES(?,?,?,?,'ACCEPTED','',?,?)").run(closed,open.company_id,open.submitted_by,randomUUID(),now,now);
 prior.prepare('INSERT INTO package_order_lines(id,company_id,order_id,plan_id,name,term,wallet,units,items_json,catalog_minor,unit_minor) SELECT ?,company_id,?,plan_id,name,term,wallet,units,items_json,catalog_minor,unit_minor FROM package_order_lines WHERE order_id=?').run(randomUUID(),closed,order);
 const request=randomUUID();
 prior.prepare("INSERT INTO requests(id,company_id,owner_id,type,channel,service,quantity,title,brief,status,created_at) VALUES(?,?,?,'QUOTE','GENERAL','VIDEO',1,'Video','Trabajo solicitado','QUOTED',?)").run(request,w.id,open.submitted_by,now);
 const quote=randomUUID();
 prior.prepare("INSERT INTO quotes(id,company_id,request_id,revision,amount_minor,terms,status,created_at) VALUES(?,?,?,1,1499,'Alcance','OFFERED',?)").run(quote,w.id,request,now);
 prior.close();
 for(let run=0;run<2;run++){
   const db=openDatabase(file);
   try {
     const line=db.get('SELECT catalog_minor,unit_minor,quoted_other_minor FROM package_order_lines WHERE order_id=?',order);
     assert.deepEqual(Object.values(line),[2500,2500,2000]);
     assert.equal(db.get('SELECT revision FROM package_orders WHERE id=?',order).revision,Number(o.data.revision)+1);
     assert.deepEqual(Object.values(db.get('SELECT unit_minor,quoted_other_minor FROM package_order_lines WHERE order_id=?',closed)),[2499,1999]);
     assert.deepEqual(Object.values(db.get('SELECT amount_minor,status FROM quotes WHERE id=?',quote)),[1499,'SUPERSEDED']);
     const fresh=db.get("SELECT * FROM quotes WHERE request_id=? AND status='OFFERED'",request);
     assert.notEqual(fresh.id,quote);assert.equal(fresh.amount_minor,1500);assert.equal(fresh.revision,2);
   } finally { db.close(); }
 }
});

test('el dueño puede regresar después de la prueba o de una baja y una suspensión real bloquea la confirmación',async t=>{
 const inactive={state:'ACTIVE',effectiveState:'SUSPENDED',walletSubscriptionState:'INACTIVE',overdueSuspension:false};
 let access=inactive;
 const nativeAccount=async()=>({branchCount:1,access,membership:null,summary:{balanceMinor:0},
   walletBilling:access.overdueSuspension?{overdueMinor:500,balanceMinor:500,nextCut:{remainingMinor:500,dueOn:'2027-02-15'}}:{overdueMinor:0,balanceMinor:0,nextCut:null}});
 const w=await world(t,{account:nativeAccount},'2026-12-31T16:00:00Z'),[monthly,annual]=standardIds;
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant;
 assert.ok(tenant);assert.equal(count(w,'contracts'),0);
 t.mock.timers.setTime(new Date('2027-01-01T05:01:00Z').getTime());await signIn(w);
 const plans=async()=>{const page=await w.client.get('/plans/wallet');assert.equal(page.status,200);return page.body;};
 assert.match(await plans(),/Elegir plan mensual/);assert.match(await plans(),/Elegir plan anual/);
 const info=JSON.parse((await w.client.get('/plans/wallet/state')).body);
 assert.equal(info.active,false);assert.equal(info.reminder.href,'/plans/wallet');
 const first=await selection(w,[monthly]);
 for(const state of ['SUSPENDED','CLOSED']){
   access={...inactive,state,effectiveState:state};
   assert.doesNotMatch(await plans(),/Elegir plan mensual/);
   const held=JSON.parse((await w.client.get('/plans/wallet/state')).body);
   assert.equal(held.active,false);assert.equal(held.reminder.type,'suspended');
   assert.equal((await w.client.post(first.path+'/accept',first.data)).status,423);assert.equal(count(w,'contracts'),0);
 }
 access=inactive;assert.equal((await w.client.post(first.path+'/accept',first.data)).status,303);
 const initial=w.db.get('SELECT * FROM wallet_schedules');
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,initial.id))).status,303);
 t.mock.timers.setTime(new Date('2027-02-17T16:00:00Z').getTime());await signIn(w);
 assert.match(await plans(),/Elegir plan anual/);
 const comeback=await selection(w,[annual]);
 access={...inactive,walletSubscriptionState:'OVERDUE',overdueSuspension:true};
 assert.doesNotMatch(await plans(),/Elegir plan anual/);
 assert.equal((await w.client.post(comeback.path+'/accept',comeback.data)).status,423);
 assert.equal(count(w,'wallet_schedules'),1);
 access=inactive;assert.equal((await w.client.post(comeback.path+'/accept',comeback.data)).status,303);
 const periods=w.db.all('SELECT starts_on,ends_before FROM wallet_schedules ORDER BY starts_on');
 assert.equal(periods.length,2);assert.equal(periods[0].ends_before,'2027-02-01');assert.equal(periods[1].starts_on,'2027-02-17');
 assert.equal(w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant,tenant);
});

test('dueño y agencia ven el mismo corte, la cotización abierta y los cambios de sucursal sin emitir cargos',async t=>{
 const forecast={cut:'2027-02-01',due:'2027-02-15',revision:0,branchHistory:[],lines:[{name:'Wallet mensual',from:'2027-01-01',through:'2027-01-31',walletMinor:1000,otherMinor:0,branchCount:2,branchNames:['Centro','Norte'],unitMinor:500,months:1}]};
 const w=await world(t,{outlook:()=>forecast});
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',w.native.business.id,w.id);
 const res=await w.admin.post('/plans',{name:'Contenido a medida',term:'ONE_OFF',VIDEO:'1',wallet:'NONE',price:''});
 assert.equal(res.status,303,res.body);
 const id=w.db.get("SELECT id FROM plans WHERE name='Contenido a medida'").id;
 const pending=await w.client.post('/plans/request',{key:randomUUID(),['qty_'+id]:'1'});
 const before=w.db.all('SELECT * FROM contracts');
 const page=await w.client.get(pending.location);
 assert.equal(page.status,200,page.body);
 const comparison=page.body.split('aria-label="Comparación de servicios"')[1];
 assert.match(comparison,/Wallet mensual/);assert.match(comparison,/Contenido a medida/);
 assert.match(comparison,/Corte del [^<]+<\/h3><strong>Por confirmar/);
 assert.match(comparison,/fecha de cargo confirmada · [^<]*10,00/);
 const admin=await w.admin.get('/businesses/wallet-outlook');
 assert.equal(admin.status,200,admin.body);assert.match(admin.body,/2 sucursales × [^<]*5,00/);assert.match(admin.body,/Centro · Norte/);
 assert.equal((await w.client.get('/businesses/wallet-outlook')).status,403);
 assert.deepEqual(w.db.all('SELECT * FROM contracts'),before);
 w.db.run('INSERT INTO wallet_calendar_sync(company_id,revision,sent) VALUES(?,2,1) ON CONFLICT(company_id) DO UPDATE SET revision=2,sent=1',w.id);
 const unsynced=(await w.admin.get('/businesses/wallet-outlook')).body;assert.match(unsynced,/Por confirmar/);assert.doesNotMatch(unsynced,/2 sucursales ×/);
});

test('el dueño abre el corte desde su suscripción y reconoce el prorrateo de la sucursal antes de la emisión',async t=>{
 let revision=0;const calls=[];
 const lines=[
  {kind:'PLAN',name:'Lealtad',from:'2027-01-01',through:'2027-01-31',walletMinor:500,otherMinor:0,branchCount:1,unitMinor:500,months:1,branchNames:['Centro']},
  {kind:'BRANCH_OPENING',name:'Alta de Norte',from:'2027-01-22',through:'2027-01-31',walletMinor:161,otherMinor:0,branchCount:1,unitMinor:500,months:1,branchNames:['Norte']}
 ];
 const w=await world(t,{outlook:(tenant,cut)=>{calls.push({tenant,cut});return {cut:cut||'2027-02-01',due:'2027-02-15',revision,branches:2,lines,referenceAvailable:true,bills:[]};}});
 const order=await selection(w,[standardIds[0]]);assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
 revision=w.db.get('SELECT revision FROM wallet_calendar_sync WHERE company_id=?',w.id).revision;
 const wallet=await w.client.get('/plans/wallet');assert.match(wallet.body,/href="\/billing\?view=cuts&amp;month=2027-02">Consultar el corte de Wallet/);
 const schedules=w.db.all('SELECT * FROM wallet_schedules'),contracts=w.db.all('SELECT * FROM contracts');
 const start=w.native.calls.length;calls.length=0;
 for(let i=0;i<2;i++){
  const res=await w.client.get('/billing?view=cuts');assert.equal(res.status,200,res.body);
  assert.match(res.body,/Estimación del próximo corte[\s\S]*?6,61/);
  const summary=res.body.split('Estimación del próximo corte')[1].split('<details')[0];
  assert.match(summary,/Plan de Wallet<\/dt><dd>[^<]*5,00/);
  assert.match(summary,/Apertura de Norte<\/dt><dd>[^<]*1,61/);
  assert.match(res.body,/Alta de Norte[\s\S]*?10 días · Wallet [^<]*1,61/);
  assert.match(res.body,/Aquí aparecerán los cargos cuando Lúmina los registre/);
  assert.doesNotMatch(res.body,/Pagos registrados<\/dt>|Corte siguiente|Registrar pago|undefined sucursales/);
  assert.match(res.body,/min="2026-12" max="2027-02"/);assert.match(res.body,/href="\/billing\?view=cuts&amp;month=2027-01"/);
 }
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant;
 assert.deepEqual(calls,[{tenant,cut:'2027-02-01'},{tenant,cut:'2027-02-01'}]);
 assert.ok(w.native.calls.slice(start).every(c=>c.method==='GET'&&c.path.endsWith('/wallet-outlook')));
 assert.deepEqual(w.db.all('SELECT * FROM wallet_schedules'),schedules);assert.deepEqual(w.db.all('SELECT * FROM contracts'),contracts);
});

test('el corte de Wallet pasa de estimado a emitido a medianoche y conserva pagos parciales, reversiones y anulaciones',async t=>{
 const lines=[{name:'Lealtad y apertura',walletMinor:661,otherMinor:3000}],bills=[];
 const w=await world(t,{outlook:(_tenant,cut)=>({cut,revision:0,lines,bills,referenceAvailable:true,observedOn:'2027-01-22'})},'2027-02-01T04:59:59Z');
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',w.native.business.id,w.id);
 const path='/billing?view=cuts&month=2027-02';
 assert.match((await w.client.get(path)).body,/Estimación del próximo corte/);
 t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));
 bills.push({name:'Lealtad',issued:500,paid:200,void:false},{name:'Sucursal <Norte>',issued:161,paid:161,void:false},{name:'Alta corregida',issued:800,paid:0,void:true});
 const read=async()=>{const r=await w.client.get(path);assert.equal(r.status,200,r.body);return r.body;};
 const page=await read();
 assert.match(page,/Cargos emitidos<\/dt><dd><strong>[^<]*6,61/);assert.match(page,/Pagos registrados<\/dt><dd><strong>[^<]*3,61/);assert.match(page,/Por pagar<\/dt><dd><strong>[^<]*3,00/);
 assert.match(page,/Pago parcial/);assert.match(page,/Sucursal &lt;Norte&gt;/);assert.match(page,/Anulado/);
 assert.match(page,/Ver estimación guardada del 22/);assert.match(page,/href="\/billing\?view=cuts&amp;month=2027-03"/);
 assert.doesNotMatch(page,/14,61|36,61|Si se emite este cargo|Estimación del próximo corte|<Norte>/);
 bills[0].paid=0;const reversed=await read();assert.match(reversed,/Pagos registrados<\/dt><dd><strong>[^<]*1,61/);assert.match(reversed,/Por pagar<\/dt><dd><strong>[^<]*5,00/);
 const agency=await w.admin.get('/businesses/wallet-outlook?month=2027-02&company='+w.id);assert.equal(agency.status,200,agency.body);
 assert.match(agency.body,/Previsto [^<]*6,61 · Emitido [^<]*6,61 · Pagado [^<]*1,61 · Pendiente [^<]*5,00/);
 assert.match(agency.body,/min="2026-12" max="2027-03"/);
});

test('corte de Wallet separa días cubiertos, servicios del paquete y vencimientos reales para negocio y agencia',async t=>{
 const line={name:'Lealtad y contenido',from:'2027-01-01',through:'2027-01-31',coveredThrough:'2027-01-21',
   branchCount:null,unitMinor:500,months:1,walletMinor:161,otherMinor:2000};
 const bills=[];
 const w=await world(t,{outlook:(_tenant,cut)=>({cut,revision:0,lines:[line],bills,today:localDay(),referenceAvailable:true})},'2027-02-16T04:59:59Z');
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',w.native.business.id,w.id);
 const path='/billing?view=cuts&month=2027-02';
 const read=async(session=w.client,url=path)=>{const res=await session.get(url);assert.equal(res.status,200,res.body);return res.body;};
 bills.push({name:'Cargo de Wallet',issued:161,paid:50,dueOn:'2027-02-15'}, {name:'Pagado',issued:500,paid:500,dueOn:'2027-02-12'},
   {name:'Anulado',issued:300,paid:0,void:true,dueOn:'2027-02-13'}, {name:'Otra sucursal',issued:100,paid:0,dueOn:'2027-02-17'});
 const baseline=w.native.calls.length;
 for(const page of [await read(),await read(w.admin,'/businesses/wallet-outlook?month=2027-02&company='+w.id)]){
   assert.match(page,/Del 22[^<]*10 días · Wallet [^<]*1,61/);
   assert.match(page,/acuerdo anterior cubre Wallet del 1[^<]* al 21/);
   assert.match(page,/Otros servicios del paquete[^<]*20,00 · Del 1[^<]*31 días/);
   assert.match(page,/Pago parcial/);assert.match(page,/Por pagar [^<]*1,11/);
   assert.match(page,/Vence hoy, <time datetime="2027-02-15">/);
   assert.match(page,/Pagar hasta el <time datetime="2027-02-17">/);
   assert.doesNotMatch(page,/<time datetime="2027-02-1[23]">|31 días · Wallet/);
 }
 t.mock.timers.setTime(Date.parse('2027-02-16T05:00:00Z'));
 assert.match(await read(),/Venció el <time datetime="2027-02-15">/);
 Object.assign(line,{walletMinor:0,coveredThrough:line.through});
 const covered=await read();assert.match(covered,/Wallet [^<]*0,00<\/span><small>El acuerdo anterior cubre Wallet del 1[^<]* al 31/);
 assert.doesNotMatch(covered,/0 días|31 días · Wallet/);
 Object.assign(line,{coveredThrough:'2027-02-30',walletMinor:161});bills[0].dueOn='2027-02-30';
 const invalid=await read();assert.match(invalid,/Fechas de cobertura por confirmar/);
 assert.doesNotMatch(invalid,/El acuerdo anterior cubre|<time datetime="2027-02-30">/);
 delete line.coveredThrough;delete bills[0].dueOn;
 Object.assign(line,{branchCount:2,branchNames:['Centro'],otherMinor:0});
 const old=await read();assert.match(old,/2 sucursales/);assert.match(old,/solo la cantidad de sucursales/);
 assert.match(old,/Período del plan · Del 1[^<]*31 días/);
 assert.doesNotMatch(old,/El acuerdo anterior cubre|Fechas de cobertura por confirmar|<small>Centro|Venció el <time|31 días · Wallet/);
 line.branchNames=['Centro','Norte <Sur>'];const named=await read();assert.match(named,/Centro · Norte &lt;Sur&gt;/);
 assert.ok(w.native.calls.slice(baseline).every(c=>c.method==='GET' && c.path.endsWith('/wallet-outlook')));
});

test('cada cargo enlaza sus abonos y el comprobante compartido desde el corte del dueño y de la agencia',async t=>{
 const charge=randomUUID(),baseCharge=randomUUID(),payment=randomUUID(),older=randomUUID();
 const bill={id:charge,name:'Apertura Norte',issued:161,paid:161,void:false,dueOn:'2027-02-15',hasPayments:true};
 const nextRow={id:payment,reference:'TRANSFERENCIA <NORTE>',paidOn:'2027-02-07',amountMinor:661,appliedMinor:161,reversed:false};
 const oldRow={id:older,reference:'EFECTIVO ANTERIOR',paidOn:'2027-02-03',amountMinor:50,appliedMinor:50,reversed:true};
 let tenant,invalid=false;
 const chargePayments=(account,id,before)=>{
   if(account!==tenant || id!==charge)return {status:404,body:{message:'Cargo no encontrado.'}};
   const previous=before===payment;
   return {body:{tenant,bill,payments:[previous?oldRow:{...nextRow,appliedMinor:invalid?700:161}],next:previous?null:payment}};
 };
 const w=await world(t,{chargePayments,outlook:(_tenant,cut)=>({cut,revision:0,lines:[],bills:[bill],today:localDay()}),administration:({path,url})=>{
   const parts=path.split('/');
   if(parts[4]!==tenant)return {status:404,body:{message:'Registro no encontrado.'}};
   if(parts[5]==='wallet-charges')return chargePayments(parts[4],parts[6],url.searchParams.get('before'));
   if(parts[5]==='payments' && parts[6]===payment)return {body:{business:{id:tenant,name:'Local Norte'},payment:{...nextRow,method:'TRANSFER'},
     invoice:{id:baseCharge,description:'Lealtad',walletDue:true,remainingMinor:0,status:'PAID'},today:localDay(),
     allocations:[{invoiceId:baseCharge,description:'Lealtad',amountMinor:500,remainingMinor:0},{invoiceId:charge,description:bill.name,amountMinor:161,remainingMinor:0}]}};
   return {status:404,body:{message:'Registro no encontrado.'}};
 }},'2027-02-09T15:00:00Z');
 tenant=w.native.business.id;w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,w.id);
 const businessBase='/admin/businesses/'+w.id,segment='/charges/'+charge+'/payments';
 const other=await owner(w,'Otro negocio','comprobantes',{},{activeTrial:false}),foreign=[...w.native.businesses.keys()].find(id=>id!==tenant);
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',foreign,other.id);
 const staff=await colleague(w,w.client,{name:'Asistente',document:documentFor('abonos-restringidos'),'WALLET.VIEW':'yes'});
 const baseline=w.native.calls.length;
 for(const [session,base,cut] of [[w.client,'/billing','/billing?view=cuts&month=2027-02'],[w.admin,businessBase,'/businesses/wallet-outlook?month=2027-02&company='+w.id]]){
   const statement=await session.get(cut);assert.equal(statement.status,200);assert.ok(statement.body.includes(base+segment+'"'));
   const detail=await session.get(base+segment);assert.equal(detail.status,200,detail.body);
   assert.match(detail.body,/TRANSFERENCIA &lt;NORTE&gt;/);assert.match(detail.body,/1,61<\/strong><small>Aplicado a este cargo/);
   assert.match(detail.body,/De un pago de [^<]*6,61 por varios cargos/);
   const link=base+'/payments/'+payment+'?charge='+charge;
   assert.ok(detail.body.includes(link+'"'));assert.ok(detail.body.includes('?before='+payment));
   const old=await session.get(base+segment+'?before='+payment);
   assert.equal(old.status,200);assert.match(old.body,/Abono revertido/);assert.doesNotMatch(old.body,/TRANSFERENCIA &lt;NORTE&gt;/);
   const proof=await session.get(link);assert.equal(proof.status,200,proof.body);assert.match(proof.body,/Volver a los abonos del cargo/);
   assert.ok(proof.body.includes(base+segment+'"'));assert.ok(proof.body.includes(base+'/payments/'+payment+'.txt'));
   assert.match(proof.body,/Pago de 2 cargos de Wallet/);assert.match(proof.body,/Por pagar hoy/);assert.doesNotMatch(proof.body,/Saldo actual del cargo/);
   const file=await session.get(base+'/payments/'+payment+'.txt');
   assert.equal(file.status,200);assert.match(file.body,/Apertura Norte · Aplicado USD 1\.61 · Por pagar hoy USD 0\.00/);
   const unrelated=await session.get(base+'/payments/'+payment+'?charge='+randomUUID());
   assert.doesNotMatch(unrelated.body,/Volver a los abonos del cargo/);
 }
 assert.equal((await staff.session.get('/billing'+segment)).status,403);
 assert.equal((await w.client.get(businessBase+segment)).status,403);
 assert.equal((await other.client.get('/billing'+segment)).status,404);
 assert.equal((await w.client.get('/billing'+segment+'?company='+other.id)).status,403);
 assert.equal((await w.client.get('/billing'+segment+'?before=incorrecto')).status,400);
 invalid=true;const broken=await w.client.get('/billing'+segment);assert.equal(broken.status,502);assert.doesNotMatch(broken.body,/TRANSFERENCIA &lt;NORTE&gt;/);
 assert.ok(w.native.calls.slice(baseline).every(c=>c.method==='GET'));
 const ownerId=w.db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",w.id).id;
 assert.equal(w.db.get('SELECT count(*) n FROM wallet_access WHERE account_id=?',ownerId).n,0);
 await w.client.get('/billing?view=payments');
 assert.equal(w.db.get('SELECT status FROM wallet_access WHERE account_id=?',ownerId).status,'ACTIVE');
 invalid=false;
 const scoped=await w.client.get('/billing'+segment);assert.equal(scoped.status,200,scoped.body);
 assert.equal(w.native.calls.at(-1).path,'/api/staff/wallet-charges/'+charge+'/payments');
 w.native.beforeRequest(({path})=>{
   if(path.includes('/api/staff/wallet-charges/')){
     w.native.beforeRequest(null);
     w.db.run("UPDATE wallet_access SET status='BLOCKED',sealed_token=NULL WHERE account_id=?",ownerId);
   }
 });
 const revoked=await w.client.get('/billing'+segment);
 assert.equal(revoked.status,403);assert.doesNotMatch(revoked.body,/TRANSFERENCIA &lt;NORTE&gt;/);
 const count=w.native.calls.length;
 assert.equal((await w.client.get('/billing/payments/'+payment)).status,403);
 assert.equal(w.native.calls.length,count);
});

test('el historial distingue falta de estimación, falta de cargos y falta de conexión sin inventar saldos',async t=>{
 let model={cut:'2027-02-01',revision:0,lines:[],bills:[{name:'Alta real',issued:161,paid:0,void:false}],referenceAvailable:false};
 const w=await world(t,{outlook:()=>model},'2027-02-10T18:00:00Z');
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',w.native.business.id,w.id);
 const path='/billing?view=cuts&month=2027-02',get=()=>w.client.get(path);
 const saved=await get();assert.equal(saved.status,200);assert.match(saved.body,/No hay una estimación guardada/);assert.match(saved.body,/Cargos emitidos<\/dt><dd><strong>[^<]*1,61/);
 model={...model,referenceAvailable:true,lines:[{walletMinor:500}],bills:[]};const empty=await get();
 assert.match(empty.body,/Este corte no tiene cargos registrados/);assert.match(empty.body,/5,00 menos que la estimación/);
 model.bills=[{name:'Importe incompleto',issued:161,paid:null}];const invalid=await get();
 assert.match(invalid.body,/cargos y pagos de este corte están por confirmar/);assert.doesNotMatch(invalid.body,/Cargos emitidos<\/dt>|menos que la estimación/);
 model.lines=[{walletMinor:null}];model.bills=[{name:'Cargo registrado',issued:500,paid:80}];
 const ledger=await get();assert.equal(ledger.status,200);assert.match(ledger.body,/Por pagar<\/dt><dd><strong>[^<]*4,20/);assert.match(ledger.body,/estimación de este corte está por confirmar/);
 model.cut='2027-01-01';const wrong=await get();assert.equal(wrong.status,503);assert.doesNotMatch(wrong.body,/Cargo registrado|4,20/);assert.match(wrong.body,/Volver a consultar este corte/);
 w.native.unavailable(true);const offline=await get();assert.equal(offline.status,503);assert.doesNotMatch(offline.body,/Este corte no tiene cargos registrados|Cargos emitidos<\/dt>/);
});

test('los cortes de Wallet son privados, de lectura y están limitados a meses disponibles',async t=>{
 let reads=0;const seen=[];
 const w=await world(t,{outlook:(tenant,cut)=>{reads++;seen.push(tenant);return {cut,revision:0,lines:[],bills:[]};}});
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',w.native.business.id,w.id);
 const second=await owner(w,'Negocio vecino','cortes',{},{activeTrial:false}),other=second.id;
 const neighbor=[...w.native.businesses.keys()].find(id=>id!==w.native.business.id);
 w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',neighbor,other);
 const path='/billing?view=cuts';
 const staff=await colleague(w,w.client,{name:'Informes',document:documentFor('cortes-vista'),'WALLET.VIEW':'yes','WALLET_REPORTS.VIEW':'yes'});
 const baseline=reads;
 assert.equal((await w.admin.get(path)).status,403);assert.equal((await staff.session.get(path)).status,403);
 assert.equal((await w.client.get(path+'&company='+other)).status,403);
 assert.equal((await w.client.get(path,{headers:{'X-Lumina-Company':other}})).status,403);
 for(const month of ['2026-11','2027-03','2027-00','2027-13','hoy'])assert.equal((await w.client.get(path+'&month='+month)).status,400,month);
 assert.equal(reads,baseline);
 const own=await second.client.get(path);assert.equal(own.status,200,own.body);assert.equal(seen.at(-1),neighbor);
 w.db.run("INSERT INTO business_controls(company_id,state,updated_at) VALUES(?,'SUSPENDED',?) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id,new Date().toISOString());
 const first=await w.client.get(path+'&month=2026-12');assert.equal(first.status,200,first.body);assert.doesNotMatch(first.body,/← Corte anterior/);assert.equal(seen.at(-1),w.native.business.id);
 w.native.beforeRequest(({path})=>{if(path.endsWith('/wallet-outlook')){w.native.beforeRequest(null);w.db.run('UPDATE accounts SET revision=revision+1 WHERE company_id=?',w.id);}});
 const stale=await w.client.get(path);assert.ok([401,403].includes(stale.status));assert.doesNotMatch(stale.body,/Estimación del próximo corte/);
});

test('los acuerdos de una renovación usan el número histórico de sucursales al inicio del período',async()=>{
 const {withPeriodBranches}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/cut-outlook.mjs');
 const {visibleContracts}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/trial.mjs');
 for(const [months,unit] of [[1,500],[12,5000]]){
   const start=months===1?'2027-02-01':'2028-01-01';
   const first={plan_id:standardIds[months===1?0:1],starts_on:'2027-01-01',schedule_start:'2027-01-01',initial_branches:2,agreed_minor:unit,consent_on:'2027-01-01',wallet:'INCLUDED',items:[{service:'WALLET'}]};
   const later={...first,starts_on:start};
   const rows=withPeriodBranches([first,later],{available:true,branchHistory:[{on:'2027-01-02',count:2},{on:'2027-01-23',count:1},{on:'2028-02-01',count:1}]},'2028-02-01');
   assert.deepEqual(visibleContracts(rows).map(c=>c.agreed_minor),[2*unit,3*unit]);
   assert.equal(visibleContracts([later])[0].agreed_minor,null);
 }
});

test('el primer mes se cuenta desde la activación y respeta el último día de febrero',()=>{
 const cases=[
  ['2026-11-10','2026-12-11'],['2027-03-10','2027-04-11'],['2027-04-10','2027-05-11'],
  ['2027-01-29','2027-03-01'],['2027-01-31','2027-03-01'],['2028-01-31','2028-03-01'],
  ['2026-12-31','2027-02-01'],['2027-11-30','2027-12-31']
 ];
 for(const [start,end] of cases)assert.equal(trialEnd(start),end,start);
 assert.deepEqual(firstStatement('2027-04-11',500),{cut:'2027-05-01',due:'2027-05-15',days:20,monthDays:30,amount:333});
 assert.equal(firstStatement('2027-05-11',500).amount,339);
 assert.equal(firstStatement('2027-05-01',500).amount,500);
});

test('una prueba anterior atraviesa el aniversario en Ecuador y solo el dueño inicia el período de pago',async t=>{
 const w=await world(t,{},'2027-03-03T16:00:00Z',false);
 assert.equal(trialChoice(w.db,w.id).endsBefore,null);
 const at=async date=>{t.mock.timers.setTime(Date.parse(date));await signIn(w);};
 await at('2027-03-10T15:00:00Z');
 priorWalletTrial(w.db,w.id);
 for(const choice of ['start','stop','start','start'])assert.equal((await w.client.post('/plans/wallet/choice',{choice})).status,303);
 assert.equal(trialChoice(w.db,w.id).endsBefore,'2027-04-11');
 await at('2027-04-11T04:59:59Z');
 assert.equal(trialChoice(w.db,w.id).enabled,true);
 assert.equal((await w.client.post('/plans/request',{key:randomUUID(),['qty_'+standardIds[0]]:'1'})).status,409);
 assert.equal(count(w,'wallet_schedules'),0);
 t.mock.timers.setTime(Date.parse('2027-04-11T05:00:00Z'));
 assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,409);
 assert.equal(count(w,'contracts'),0);
 const offer=await selection(w,[standardIds[0]]);
 assert.match(offer.body,/3,33/);
 assert.equal((await w.client.post(offer.path+'/accept',offer.data)).status,303);
 const row=w.db.get('SELECT * FROM wallet_schedules WHERE company_id=?',w.id);
 assert.equal(row.starts_on,'2027-04-11');assert.equal(row.consent_on,row.starts_on);
 advanceCalendar(w.db,'2027-05-01');
 const periods=w.db.all('SELECT starts_on,ends_before FROM contracts WHERE schedule_id=? ORDER BY starts_on',row.id);
 assert.deepEqual(periods.map(p=>[p.starts_on,p.ends_before]),[['2027-04-11','2027-05-01'],['2027-05-01','2027-06-01']]);
 assert.equal(w.db.get('SELECT count(*) n FROM wallet_trials').n,1);
});

test('esperar después de la prueba nunca factura los días sin plan',async t=>{
 const w=await world(t,{},'2026-12-10T18:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 assert.equal(trialChoice(w.db,w.id).endsBefore,'2027-01-11');
 t.mock.timers.setTime(Date.parse('2027-02-22T15:00:00Z'));await signIn(w);
 advanceCalendar(w.db);
 assert.equal(count(w,'wallet_schedules'),0);assert.equal(count(w,'contracts'),0);
 await w.client.post('/plans/wallet/choice',{choice:'later'});
 const offer=await selection(w,[standardIds[0]]);
 assert.match(offer.body,/1,25/);
 assert.equal((await w.client.post(offer.path+'/accept',offer.data)).status,303);
 assert.equal(w.db.get('SELECT starts_on FROM wallet_schedules').starts_on,'2027-02-22');
});


async function membershipState(w,viewer=w.client,query=''){
 const page=await viewer.get('/plans/wallet/status'+query);
 assert.equal(page.status,200,'consulta de la suscripción');
 return JSON.parse(page.body);
}
async function statusOn(viewer,path,expected){
 const response=await viewer.get(path);
 assert.equal(response.status,200,path);
 const section=response.body.match(/<section\b[^>]*data-wallet-status="[^"]+"[^>]*>[\s\S]*?<\/section>/g)||[];
 assert.equal(section.length,1,path);
 assert.ok(section[0].includes('data-wallet-status="'+expected+'"'),path+' esperaba '+expected);
 return section[0];
}

test('estado compartido: el negocio descubre y activa la prueba desde cada servicio sin contratar por visitar',async t=>{
 const w=await world(t,{},'2027-03-10T17:00:00Z',false);
 for(const service of ['SOCIAL','WEB','MAPS','BRAND'])assert.equal((await w.client.post('/services/activate',{service})).status,303);
 const paths=['/home','/content','/services/web','/services/maps','/services/brand','/services','/plans'];
 for(const path of paths)assert.match(await statusOn(w.client,path,'TRIAL_AVAILABLE'),/Probar Wallet gratis/);
 assert.equal(count(w,'wallet_trials'),0);assert.equal(w.native.registrations.size,0);
 priorWalletTrial(w.db,w.id);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 const s=await membershipState(w);
 assert.equal(s.key,'TRIAL_ACTIVE');assert.equal(s.canOpen,true);
 assert.deepEqual(s.facts.map(f=>[f.label,f.day]),[['Activación','2027-03-10'],['Último día gratis','2027-04-10']]);
 for(const path of [...paths,'/wallet?section=sales','/wallet?section=customers','/billing']){
   const panel=await statusOn(w.client,path,s.key);
   assert.match(panel,/datetime="2027-03-10"/);assert.match(panel,/datetime="2027-04-10"/);
 }
 assert.match(await statusOn(w.client,'/plans/wallet',s.key),/Activación de la prueba/);
 assert.equal(count(w,'wallet_schedules'),0);assert.equal(count(w,'contracts'),0);
});

test('estado compartido: pausar, volver y llegar al fin de la prueba conserva el aniversario y separa el último día del primer día pagado',async t=>{
 const w=await world(t,{},'2028-01-31T17:00:00Z',false);
 await w.client.post('/services/activate',{service:'WEB'});
 priorWalletTrial(w.db,w.id);
 await w.client.post('/plans/wallet/choice',{choice:'start'});await w.client.post('/plans/wallet/choice',{choice:'stop'});
 let s=await membershipState(w);assert.equal(s.key,'TRIAL_PAUSED');assert.equal(s.canOpen,false);
 assert.ok(s.facts.some(f=>f.day==='2028-02-29'));
 await statusOn(w.client,'/services/web',s.key);
 await w.client.post('/plans/wallet/choice',{choice:'start'});assert.equal(count(w,'wallet_trials'),1);
 t.mock.timers.setTime(Date.parse('2028-03-01T04:59:59Z'));await signIn(w);
 assert.equal((await membershipState(w)).key,'TRIAL_ACTIVE');
 t.mock.timers.setTime(Date.parse('2028-03-01T05:00:00Z'));
 s=await membershipState(w);assert.equal(s.key,'TRIAL_ENDED');assert.equal(s.canOpen,false);assert.ok(s.facts.some(f=>f.day==='2028-02-29'));
 for(const path of ['/services','/services/web','/plans/wallet','/home'])await statusOn(w.client,path,s.key);
 assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 assert.equal(count(w,'contracts'),0);assert.equal(count(w,'wallet_schedules'),0);
});

test('estado compartido: un cambio mensual a anual distingue activación, renovación y último día sin duplicar acuerdos',async t=>{
 const w=await world(t);await w.client.post('/services/activate',{service:'WEB'});
 const offer=await selection(w,[standardIds[0]]);
 assert.equal((await w.client.post(offer.path+'/accept',offer.data)).status,303);
 const current=await membershipState(w);assert.equal(current.key,'ACTIVE');
 const day=(s,label)=>s.facts.find(f=>f.label===label)?.day;
 assert.equal(day(current,'Activación'),'2027-01-22');assert.equal(day(current,'Próxima renovación'),'2027-02-01');
 assert.equal(day(current,'Último día de acceso'),undefined);
 const next=await selection(w,[standardIds[1]],{start_when:'NEXT_MONTH'});
 assert.equal((await w.client.post(next.path+'/accept',next.data)).status,303);
 const booked=await membershipState(w);
 assert.equal(booked.key,'ENDING');assert.equal(booked.title,'Cambio de plan programado');
 assert.equal(day(booked,'Último día del plan actual'),'2027-01-31');assert.equal(day(booked,'Último día de acceso'),undefined);
 assert.equal(day(booked,'Próxima renovación'),undefined);
 assert.ok(booked.facts.some(f=>f.label.includes('anual')&&f.day==='2027-02-01'));
 await statusOn(w.client,'/services/web',booked.key);
 t.mock.timers.setTime(Date.parse('2027-02-01T17:00:00Z'));advanceCalendar(w.db);await signIn(w);
 const annual=await membershipState(w);assert.equal(annual.key,'ACTIVE');assert.match(annual.plan,/anual/i);
 assert.equal(day(annual,'Activación'),'2027-02-01');assert.equal(day(annual,'Próxima renovación'),'2028-02-01');
 const schedule=w.db.get('SELECT id FROM wallet_schedules WHERE plan_id=?',standardIds[1]);
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule.id))).status,303);
 const stopped=await membershipState(w);assert.equal(day(stopped,'Último día de acceso'),'2028-01-31');
 t.mock.timers.setTime(Date.parse('2028-02-01T17:00:00Z'));advanceCalendar(w.db);await signIn(w);
 assert.equal((await membershipState(w)).key,'ENDED');assert.equal(count(w,'wallet_schedules'),2);
});

test('el último día contratado y el vencimiento del pago se conservan por separado en la pantalla y el calendario',async t=>{
 let charged=false,late=false;
 const w=await world(t,{account:business=>({business,today:localDay(),branchCount:1,
   invoices:[],payments:[],summary:{invoiceCount:0,balanceMinor:charged?500:0,overdueMinor:late?500:0},
   walletBilling:{balanceMinor:charged?500:0,overdueMinor:late?500:0,nextCut:charged?{dueOn:'2027-02-15',remainingMinor:500}:null},
   access:{state:'ACTIVE',effectiveState:late?'SUSPENDED':'ACTIVE',walletSubscriptionState:late?'OVERDUE':'ACTIVE',overdueSuspension:late}})});
 const selectionInfo=await selection(w,[standardIds[0]]);
 assert.equal((await w.client.post(selectionInfo.path+'/accept',selectionInfo.data)).status,303);
 t.mock.timers.setTime(Date.parse('2027-02-05T17:00:00Z'));advanceCalendar(w.db);await signIn(w);
 const schedule=w.db.get('SELECT id FROM wallet_schedules').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule))).status,303);
 charged=true;
 async function dates(state){
   const status=await membershipState(w);
   assert.equal(status.key,state);
   assert.ok(status.facts.some(f=>f.label==='Último día contratado' && f.day==='2027-02-28'));
   const page=await w.client.get('/plans/wallet'),file=await w.client.get('/plans/wallet/calendar.ics');
   assert.equal(page.status,200);
   assert.match(page.body,/<time datetime="2027-02-28">[^<]+<\/time><span>Último día del plan de Wallet<\/span>/);
   assert.equal(file.status,200);
   assert.match(file.body,/DTSTART;VALUE=DATE:20270228\r\nSUMMARY:Último día del plan de Wallet/);
   assert.doesNotMatch(file.body,/SUMMARY:Renovación de Wallet/);
   return file.body;
 }
 assert.match(await dates('PAYMENT_DUE'),/DTSTART;VALUE=DATE:20270215\r\nSUMMARY:Fecha límite de pago/);
 t.mock.timers.setTime(Date.parse('2027-02-16T17:00:00Z'));late=true;await signIn(w);
 assert.doesNotMatch(await dates('SUSPENDED_DEBT'),/SUMMARY:Fecha límite de pago/);
 assert.equal(count(w,'wallet_schedules'),1);
});

test('estado compartido: negocio y agencia ven solo la deuda de Wallet, el plazo y la reactivación tras el pago',async t=>{
 let late=false,paid=false,branches=1;
 const w=await world(t,{account:business=>({business,branchCount:branches,membership:null,today:localDay(),
   summary:{balanceMinor:paid?3000:3500,overdueMinor:3000,invoiceCount:0},invoices:[],payments:[],paymentCount:0,offset:0,
   walletBilling:{overdueMinor:late&&!paid?500:0,nextCut:paid?null:{dueOn:'2027-02-15',remainingMinor:500}},
   access:{state:'ACTIVE',effectiveState:late&&!paid?'SUSPENDED':'ACTIVE',walletSubscriptionState:late&&!paid?'OVERDUE':'ACTIVE',overdueSuspension:late&&!paid}})});
 await w.client.post('/services/activate',{service:'WEB'});
 const offer=await selection(w,[standardIds[0]]);assert.equal((await w.client.post(offer.path+'/accept',offer.data)).status,303);
 const locations=w.native.branches.get(w.native.registrations.get(w.id).id);
 locations.push({id:randomUUID(),name:'Segunda sucursal'});branches=locations.length;
 t.mock.timers.setTime(Date.parse('2027-02-15T17:00:00Z'));await signIn(w);
 const due=await membershipState(w);assert.equal(due.key,'PAYMENT_DUE');assert.equal(due.canOpen,true);assert.match(due.facts.find(f=>f.label==='Tarifa por sucursal').value,/5,00/);
 assert.match(due.facts.find(f=>f.label==='Renovación estimada con 2 sucursales').value,/10,00/);
 assert.equal(due.facts.find(f=>f.label==='Fecha límite de pago').day,'2027-02-15');
 assert.match(due.note,/vence hoy/);
 const admin=w.session();
 t.mock.timers.setTime(Date.parse('2027-02-16T17:00:00Z'));late=true;await signIn(w);
 const adminLogin=w.db.get("SELECT document FROM accounts WHERE kind='AGENCY'").document;
 assert.equal((await admin.post('/login',{document:adminLogin,password})).status,303);
 const unpaid=await membershipState(w);assert.equal(unpaid.key,'SUSPENDED_DEBT');assert.equal(unpaid.canOpen,false);
 assert.equal(unpaid.facts.find(f=>f.label==='Vencimiento pendiente más antiguo').day,'2027-02-15');
 const counter=await w.client.get('/wallet?section=sales');assert.equal(counter.status,423);
 assert.match(counter.body,/data-wallet-status="SUSPENDED_DEBT"/);
 const view=await statusOn(w.client,'/services/web',unpaid.key);
 assert.match(view,/Saldo vencido/);assert.match(view,/5,00/);assert.doesNotMatch(view,/30,00|35,00/);
 assert.match(view,/\/billing\?view=charges#pago-wallet/);await statusOn(w.client,'/billing?view=charges',unpaid.key);
 await statusOn(admin,'/admin/businesses/'+w.id+'?view=wallet',unpaid.key);
 paid=true;const settled=await membershipState(w);assert.equal(settled.key,'ACTIVE');assert.equal(settled.canOpen,true);
 assert.ok(!settled.facts.some(f=>f.label==='Saldo vencido'||f.label==='Fecha límite de pago'));
 assert.equal(count(w,'wallet_schedules'),1);
});

test('el negocio ve cuánto informó de Wallet y sigue la revisión sin contar dos veces el mismo pago',async t=>{
 const invoiceId=randomUUID();
 let bill={balanceMinor:0,overdueMinor:0,nextCut:null},suspended=false;
 const w=await world(t,{account:business=>({business,branchCount:1,membership:null,today:localDay(),invoices:[],payments:[],paymentCount:0,
   summary:{balanceMinor:bill.balanceMinor+3000,overdueMinor:bill.overdueMinor,pendingMinor:3000,invoiceCount:0},walletBilling:bill,
   access:{state:'ACTIVE',effectiveState:suspended?'SUSPENDED':'ACTIVE',walletSubscriptionState:suspended?'OVERDUE':'ACTIVE',overdueSuspension:suspended}})});
 await w.client.post('/services/activate',{service:'WEB'});
 const offer=await selection(w,[standardIds[0]]);
 assert.equal((await w.client.post(offer.path+'/accept',offer.data)).status,303);
 t.mock.timers.setTime(Date.parse('2027-02-14T17:00:00Z'));await signIn(w);
 const cut={invoiceId,invoiceCount:1,dueOn:'2027-02-15',remainingMinor:500,pendingMinor:300};
 bill={balanceMinor:500,overdueMinor:0,nextCut:cut};
 let status=await membershipState(w);
 assert.equal(status.key,'PAYMENT_DUE');assert.equal(status.canOpen,true);
 assert.match(status.note,/3,00 en revisión.*2,00 por informar/);
 assert.equal(status.href,'/billing?view=charges#pago-wallet');
 assert.doesNotMatch(status.note,/30,00/);
 cut.pendingMinor=500;
 status=await membershipState(w);
 assert.equal(status.title,'Transferencia de Wallet en revisión');
 assert.equal(status.href,'/billing/transfers');assert.equal(status.canOpen,true);
 assert.equal(status.facts.find(f=>f.label==='Fecha límite de pago').day,'2027-02-15');
 assert.match(await statusOn(w.client,'/services/web','PAYMENT_DUE'),/Transferencia de Wallet en revisión/);
 const page=await w.client.get('/plans/wallet');
 assert.match(page.body,/href="\/billing\/transfers"/);
 assert.doesNotMatch(page.body,/Ver pago pendiente|Tienes un pago de Wallet pendiente/);
 const reminder=async()=>JSON.parse((await w.client.get('/plans/wallet/state')).body).reminder;
 assert.equal((await reminder()).href,'/billing/transfers');
 bill.balanceMinor=1200;
 status=await membershipState(w);
 assert.match(status.note,/este vencimiento/);assert.match(status.note,/otros cargos/);
 assert.equal(status.href,'/billing?view=charges#mis-cargos');
 t.mock.timers.setTime(Date.parse('2027-02-16T17:00:00Z'));await signIn(w);
 bill.overdueMinor=1200;suspended=true;
 status=await membershipState(w);
 assert.equal(status.key,'SUSPENDED_DEBT');assert.equal(status.canOpen,false);
 assert.match(status.facts.find(f=>f.label==='Saldo vencido').value,/12,00/);
 assert.match((await reminder()).description,/registre los pagos vencidos/);
 delete cut.pendingMinor;
 status=await membershipState(w);
 assert.equal(status.href,'/billing?view=charges#pago-wallet');assert.doesNotMatch(status.note,/en revisión/);
 bill={balanceMinor:0,overdueMinor:0,nextCut:null};suspended=false;
 status=await membershipState(w);assert.equal(status.key,'ACTIVE');assert.equal(await reminder(),null);
 assert.equal(count(w,'wallet_schedules'),1);
});

test('estado compartido: una caída o una respuesta de otro negocio permite abrir Web y conserva solo fechas propias',async t=>{
 let mode='normal';const foreign=randomUUID();
 const w=await world(t,{account:business=>({business:mode==='foreign'?{id:foreign}:business,branchCount:1,
    summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0},invoices:[],payments:[],membership:null})},
    '2027-09-10T15:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/services/activate',{service:'WEB'});await w.client.post('/plans/wallet/choice',{choice:'start'});
 mode='foreign';let s=await membershipState(w);assert.equal(s.key,'UNVERIFIED');
 assert.equal(s.companyId,w.id);assert.doesNotMatch(JSON.stringify(s),new RegExp(foreign));
 assert.match(await statusOn(w.client,'/services/web',s.key),/2027-10-10/);
 w.native.registrationUnavailable(true);mode='normal';assert.equal((await membershipState(w)).key,'UNVERIFIED');
 w.native.registrationUnavailable(false);assert.equal((await membershipState(w)).key,'TRIAL_ACTIVE');assert.equal(count(w,'wallet_trials'),1);
});

test('estado compartido: solo el dueño ve sus importes y ninguna consulta puede seleccionar otro negocio',async t=>{
 const w=await world(t,{},'2027-07-10T17:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/services/activate',{service:'SOCIAL'});await w.client.post('/plans/wallet/choice',{choice:'start'});
 const member=await colleague(w,w.client,{name:'Editora',document:documentFor('account-status-editor'),'SOCIAL.VIEW':'yes'});
 const endpoint='/plans/wallet/status';
 assert.equal((await w.session().get(endpoint)).status,401);
 for(const viewer of [member.session,w.admin])assert.equal((await viewer.get(endpoint)).status,403);
 assert.doesNotMatch((await member.session.get('/home')).body,/data-wallet-status=|wallet-status\.js/);
 assert.doesNotMatch((await w.session().get('/')).body,/data-wallet-company=|wallet-status\.js/);
 const second=w.session(),doc=documentFor('status-other-shop');
 await second.post('/register',{company:'Otro comercio',name:'Otro dueño',document:doc,ruc:doc+'001',phone:'0997654321',password,consent:'yes',category:'CAFE'});
 await second.post('/welcome',{service:'LATER'});
 const own=await membershipState(w,second,'?company='+w.id);
 assert.notEqual(own.companyId,w.id);assert.equal(own.key,'TRIAL_AVAILABLE');assert.deepEqual(own.facts,[]);
});

test('la prueba permite comparar el total de las sucursales y el primer cargo simulado sin contratar',async t=>{
 let branches=2;
 const w=await world(t,{account:business=>({business,branchCount:branches,membership:null})},'2026-12-21T16:00:00Z',false);
 const open=async()=>(await w.client.get('/plans/wallet')).body;
 assert.match(await open(),/Precios por sucursal/);
 priorWalletTrial(w.db,w.id);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 const page=await open();
 assert.match(page,/Precios para 2 sucursales/);
 assert.match(page,/10,00 <small>\/ mes/);assert.match(page,/100,00 <small>\/ año/);
 assert.match(page,/22 de enero de 2027/);assert.match(page,/10 de los 31 días/);
 assert.match(page,/3,23<\/strong> por 2 sucursales/);
 assert.match(page,/2,69<\/strong> por 2 sucursales/);assert.match(page,/año completo se cobraría el 1 de marzo de 2027/);
 assert.match(page,/1 de febrero de 2027/);assert.match(page,/15 de febrero de 2027/);
 assert.match(page,/name="start_when" value="AFTER_TRIAL"/);assert.doesNotMatch(page,/action="\/plans\/wallet\/accept"/);
 branches=null;
 const unknown=await open();
 assert.match(unknown,/Precios por sucursal/);assert.match(unknown,/1,61<\/strong> por sucursal/);assert.doesNotMatch(unknown,/Precios para 1 sucursal|3,23/);
 assert.equal(count(w,'package_orders'),0);assert.equal(count(w,'wallet_schedules'),0);
});

test('si el fin de la prueba coincide con fin de mes el anual se estima una sola vez y por su importe completo',async t=>{
 const w=await world(t,{},'2027-01-31T16:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 const page=(await w.client.get('/plans/wallet')).body;
 assert.match(page,/28 de febrero de 2027/);assert.match(page,/1 de marzo de 2027/);
 assert.match(page,/1 de abril de 2027/);assert.match(page,/15 de abril de 2027/);
 assert.match(page,/50,00<\/strong> por 1 sucursal. Ese mismo corte incluiría el año completo/);
 assert.doesNotMatch(page,/año completo se cobraría el/);assert.equal(count(w,'contracts'),0);
});

test('todos los servicios usan los últimos siete días gratuitos en Ecuador, incluso si la prueba está en pausa',async t=>{
 const w=await world(t,{},'2027-03-10T16:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/services/activate',{service:'WEB'});await w.client.post('/plans/wallet/choice',{choice:'start'});
 t.mock.timers.setTime(Date.parse('2027-04-04T04:59:59Z'));await signIn(w);
 assert.equal((await membershipState(w)).attention,false);
 t.mock.timers.setTime(Date.parse('2027-04-04T05:00:00Z'));
 const week=await membershipState(w);assert.equal(week.attention,true);assert.match(week.note,/en 6 días/);
 assert.ok((await statusOn(w.client,'/services/web','TRIAL_ACTIVE')).includes(week.note));
 t.mock.timers.setTime(Date.parse('2027-04-09T17:00:00Z'));await signIn(w);
 assert.match((await membershipState(w)).note,/mañana/);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'stop'})).status,303);
 t.mock.timers.setTime(Date.parse('2027-04-11T04:59:59Z'));await signIn(w);
 const last=await membershipState(w);assert.equal(last.key,'TRIAL_PAUSED');assert.match(last.note,/Hoy es el último día/);
 assert.match((await w.client.get('/plans/wallet')).body,/Hoy es el último día/);
 t.mock.timers.setTime(Date.parse('2027-04-11T05:00:00Z'));
 const ended=await membershipState(w);assert.equal(ended.key,'TRIAL_ENDED');assert.equal(ended.attention,false);
 assert.equal(count(w,'wallet_schedules'),0);assert.equal(count(w,'package_orders'),0);
});

test('una decisión anterior al corte no puede detener el nuevo período ni convertir un cambio programado en cancelación del anual',async t=>{
 const w=await world(t);
 const first=await selection(w,[standardIds[0]]);await w.client.post(first.path+'/accept',first.data);
 const monthlyId=w.db.get('SELECT id FROM wallet_schedules').id;
 const monthly=await reviewedStop(w,monthlyId);
 assert.equal(monthly.until,'2027-02-01');assert.equal(monthly.intent,'renewal');
 const legacy=await w.client.post('/plans/wallet/stop',{schedule:monthlyId,confirm:'yes'});
 assert.equal(legacy.status,303);assert.match(legacy.location,/review=stop/);
 assert.match((await w.client.get(legacy.location)).body,/Revisa el período/);
 assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules').ends_before,null);
 const next=await selection(w,[standardIds[1]],{start_when:'NEXT_MONTH'});await w.client.post(next.path+'/accept',next.data);
 const annualId=w.db.get('SELECT id FROM wallet_schedules WHERE plan_id=?',standardIds[1]).id;
 const scheduled=await reviewedStop(w,annualId);
 assert.equal(scheduled.until,'2027-02-01');assert.equal(scheduled.intent,'change');
 t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));advanceCalendar(w.db);await signIn(w);
 const revision=w.db.get('SELECT revision FROM wallet_calendar_sync').revision;
 for(const old of [monthly,scheduled]){
   const response=await w.client.post('/plans/wallet/stop',old);
   assert.equal(response.status,409);assert.match(response.body,/El período de tu plan cambió/);assert.match(response.body,/Ver mi suscripción/);
 }
 assert.equal(w.db.get('SELECT revision FROM wallet_calendar_sync').revision,revision);
 assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='RENOVACIÓN_DETENIDA'").n,0);
 assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',annualId).ends_before,null);
 const active=await reviewedStop(w,annualId);assert.equal(active.intent,'renewal');assert.equal(active.until,'2028-02-01');
 for(let i=0;i<2;i++)assert.equal((await w.client.post('/plans/wallet/stop',active)).status,303);
 assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='RENOVACIÓN_DETENIDA'").n,1);
});

test('una renovación mensual que ya avanzó requiere confirmar la nueva fecha aun cuando sigue siendo el mismo plan',async t=>{
 const w=await world(t);
 const order=await selection(w,[standardIds[0]]);await w.client.post(order.path+'/accept',order.data);
 const id=w.db.get('SELECT id FROM wallet_schedules').id;
 const original=await reviewedStop(w,id);
 t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));advanceCalendar(w.db);await signIn(w);
 const stale=await w.client.post('/plans/wallet/stop',original);assert.equal(stale.status,409);
 assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules').ends_before,null);
 const fresh=await reviewedStop(w,id);assert.equal(fresh.until,'2027-03-01');
 assert.equal((await w.client.post('/plans/wallet/stop',fresh)).status,303);
 assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules').ends_before,'2027-03-01');
});

test('Mi suscripción muestra únicamente la estimación verificada del negocio y mantiene el importe de otros servicios en el detalle',async t=>{
 let revision=0,lines=[],reads=0;
 const w=await world(t,{outlook:()=>{reads++;return {cut:'2027-02-01',due:'2027-02-15',revision,lines,branchHistory:[]};}});
 const order=await selection(w,[standardIds[0]]);await w.client.post(order.path+'/accept',order.data);
 revision=w.db.get('SELECT revision FROM wallet_calendar_sync').revision;
 lines=[{name:'Paquete contratado',from:'2027-01-22',through:'2027-01-31',unitMinor:500,branchCount:null,branchNames:[],months:1,walletMinor:161,otherMinor:2000}];
 const before=w.db.all('SELECT * FROM wallet_schedules');
 const section=async()=>{const response=await w.client.get('/plans/wallet');assert.equal(response.status,200);return response.body.match(/<section [^>]*aria-labelledby="wallet-outlook"[^>]*>[\s\S]*?<\/section>/)[0];};
 reads=0;await membershipState(w);await w.client.get('/home');assert.equal(reads,0);
 const first=await section();assert.equal(reads,1);
 assert.match(first,/Estimación de Wallet para el 1 de febrero/);assert.match(first,/billing-plan-price">[^<]*1,61/);
 assert.match(first,/Otros servicios del paquete: [^<]*20,00/);assert.doesNotMatch(first,/21,61/);
 lines=[];assert.match(await section(),/0,00.*Sin períodos de pago confirmados/);
 lines=[{walletMinor:null}];assert.match(await section(),/Por confirmar/);
 revision++;assert.doesNotMatch(await section(),/billing-plan-price|0,00/);
 assert.deepEqual(w.db.all('SELECT * FROM wallet_schedules'),before);
});

test('after-trial Lealtad starts a new free month at consent and switches once at Ecuador midnight',async t=>{
 const w=await world(t,{},'2026-12-10T16:00:00Z',false),lealtad=await plan(w,{name:'Lealtad',price:'5'});
 const order=await selection(w,[lealtad],{start_when:'AFTER_TRIAL'});
 assert.equal(count(w,'wallet_trials'),0);assert.equal(count(w,'wallet_schedules'),0);
 assert.equal((await w.client.get('/plans/wallet/calendar.ics')).status,409);
 assert.match(order.body,/Al confirmar hoy pagas.{0,12}0,00/);assert.match(order.body,/10 de enero de 2027/);
 assert.match(order.body,/11 de enero de 2027/);assert.match(order.body,/3,39/);assert.match(order.body,/1 de febrero de 2027/);
 assert.match(order.body,/Acepto los términos de uso y cobro de Wallet\. Autorizo la activación automática el 11 de enero de 2027 por \$\s*5,00 al mes y la renovación mensual\./);
 assert.match(order.body,/Puedes cancelar la programación sin cargo/);
 assert.match(order.body,/No se realiza un débito bancario automático/);
 assert.match(order.body,/href="\/terms#wallet-plan"/);
 assert.match((await w.client.get('/terms')).body,/id="wallet-plan"/);
 assert.equal((await w.client.post(order.path+'/accept',{...order.data,confirm:'no'})).status,400);
 assert.equal(count(w,'wallet_trials'),0);
 for(let i=0;i<2;i++)assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
 const row=w.db.get('SELECT name,consent_on,starts_on FROM wallet_schedule_offers');
 const terms=w.db.get("SELECT terms FROM package_orders WHERE status='ACTIVE'").terms;
 assert.match(terms,/aceptar los términos de uso y cobro.*activación automática.*renovación mensual o anual/);
 assert.deepEqual({...row},{name:'Lealtad',consent_on:'2026-12-10',starts_on:'2027-01-11'});
 assert.equal(count(w,'contracts'),1);assert.equal(count(w,'wallet_trials'),1);
 const calendar=await w.client.get('/plans/wallet/calendar.ics');assert.equal(calendar.status,200);
 assert.match(calendar.body,/DTSTART;VALUE=DATE:20270110\r?\nSUMMARY:Último día gratis de Wallet/);
 assert.match(calendar.body,/DTSTART;VALUE=DATE:20270111\r?\nSUMMARY:Inicio del plan confirmado/);
 assert.doesNotMatch(calendar.body,/Fecha límite de pago de Wallet/);
 assert.equal((await w.client.post('/plans/request',{key:randomUUID(),['qty_'+lealtad]:1,start_when:'AFTER_TRIAL'})).status,409);
 assert.equal(trialChoice(w.db,w.id).enabled,true);
 const status=JSON.parse((await w.client.get('/plans/wallet/status')).body);
 assert.equal(status.key,'TRIAL_ACTIVE');assert.ok(status.canOpen);assert.match(status.note,/automáticamente/);
 for(const date of ['2026-12-10','2027-01-10','2027-01-11'])assert.ok(status.facts.some(f=>f.day===date));
 const page=await w.client.get('/plans/wallet');assert.match(page.body,/Tu plan está confirmado/);assert.match(page.body,/Cancelar el cambio a Lealtad/);
 assert.doesNotMatch(page.body,/name="start_when"/);
 const catalog=await w.client.get('/plans');assert.match(catalog.body,/Ver mi plan programado/);assert.doesNotMatch(catalog.body,/form="after-trial-|Revisar Lealtad/);
 w.db.run('UPDATE wallet_calendar_sync SET sent=0 WHERE company_id=?',w.id);
 const snapshot=calendarSnapshot(w.db,w.id);
 assert.equal(snapshot.trialEndsBefore,'2027-01-11');assert.equal(snapshot.trialActive,true);
 assert.equal(snapshot.entries[0].consentOn,'2026-12-10');assert.equal(snapshot.entries[0].startsOn,'2027-01-11');
 t.mock.timers.setTime(Date.parse('2027-01-11T04:59:59Z'));advanceCalendar(w.db);
 assert.equal(trialChoice(w.db,w.id).enabled,true);assert.equal(w.db.get('SELECT applied FROM scheduled_services').applied,0);
 t.mock.timers.setTime(Date.parse('2027-01-11T05:00:00Z'));
 assert.deepEqual(calendarSnapshot(w.db,w.id),snapshot);
 w.db.run('UPDATE wallet_calendar_sync SET sent=revision WHERE company_id=?',w.id);advanceCalendar(w.db);advanceCalendar(w.db);
 assert.equal(trialChoice(w.db,w.id).available,false);assert.equal(w.db.get('SELECT applied FROM scheduled_services').applied,1);
 assert.equal(state(w),'ACTIVE');assert.equal(count(w,'contracts'),1);
 await signIn(w);assert.equal(JSON.parse((await w.client.get('/plans/wallet/status')).body).key,'ACTIVE');
});

test('la tarifa programada distingue la prueba, las sucursales y el precio completo del paquete desde la cuenta del negocio',async t=>{
 let branches=2;
 const w=await world(t,{account:business=>({business,branchCount:branches,membership:null})},'2027-01-10T17:00:00Z',false);
 await w.client.post('/services/activate',{service:'WEB'});
 priorWalletTrial(w.db,w.id);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 const annual=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
 assert.equal((await w.client.post(annual.path+'/accept',annual.data)).status,303);
 const futureRate=async()=>{const status=await membershipState(w);assert.equal(status.key,'TRIAL_ACTIVE');
   assert.ok(status.facts.some(f=>f.label==='Último día gratis' && f.day==='2027-02-10'));
   assert.ok(status.facts.some(f=>f.day==='2027-02-11'));
   return status.facts.find(f=>f.label==='Tarifa anual programada')?.value;};
 assert.match(await futureRate()||'',/100,00.*2 sucursales.*50,00 por sucursal/);
 assert.match(await statusOn(w.client,'/services/web','TRIAL_ACTIVE'),/Tarifa anual programada/);
 branches=1;assert.match(await futureRate(),/100,00.*2 sucursales/);
 branches=3;assert.match(await futureRate(),/150,00.*3 sucursales/);
 branches=null;assert.match(await futureRate(),/50,00 por sucursal.*[Tt]otal por confirmar/);
 branches=2;
 const row=w.db.get('SELECT id FROM wallet_schedules');
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,row.id))).status,303);
 const ended=await membershipState(w);
 assert.equal(ended.key,'TRIAL_ACTIVE');assert.ok(!ended.facts.some(f=>f.label==='Tarifa anual programada'));
 const mixed=await plan(w,{name:'Contenido y Wallet',VIDEO:'2',WALLET:'1',price:'30',wallet_gift:'yes'});
 const bundle=await selection(w,[mixed],{start_when:'AFTER_TRIAL'});
 assert.equal((await w.client.post(bundle.path+'/accept',bundle.data)).status,303);
 const booked=await membershipState(w);
 assert.equal(booked.key,'TRIAL_ACTIVE');
 assert.match(booked.facts.find(f=>f.label==='Tarifa mensual programada')?.value||'',/30,00 por el paquete/);
 assert.ok(!booked.facts.some(f=>/60,00|Por pagar/.test(f.label+' '+f.value)));
});

test('after-trial annual cancellation and replacement preserve the original free days and isolate other services',async t=>{
 const w=await world(t,{},'2028-01-31T17:00:00Z',false);
 const mixed=await plan(w,{name:'Wallet y contenido',VIDEO:'2',price:'30',wallet_gift:'yes'});
 priorWalletTrial(w.db,w.id);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 t.mock.timers.setTime(Date.parse('2028-02-20T17:00:00Z'));await signIn(w);
 const annual=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
 assert.match(annual.body,/29 de febrero de 2028/);assert.match(annual.body,/50,00/);
 assert.equal((await w.client.post(annual.path+'/accept',annual.data)).status,303);
 const booked=w.db.get('SELECT id,starts_on FROM wallet_schedules');
 assert.equal(booked.starts_on,'2028-03-01');
 const cancel=await reviewedStop(w,booked.id);
 for(let i=0;i<2;i++)assert.equal((await w.client.post('/plans/wallet/stop',cancel)).status,303);
 assert.equal(trialChoice(w.db,w.id).enabled,true);assert.equal(trialChoice(w.db,w.id).lastDay,'2028-02-29');
 const combined=await selection(w,[mixed],{start_when:'AFTER_TRIAL'});
 assert.equal((await w.client.post(combined.path+'/accept',combined.data)).status,303);
 assert.equal(w.db.get("SELECT count(*) n FROM wallet_schedules WHERE ends_before IS NULL").n,1);
 const social=()=>w.db.get("SELECT status FROM company_services WHERE service='SOCIAL'")?.status;
 t.mock.timers.setTime(Date.parse('2028-03-01T04:59:59Z'));advanceCalendar(w.db);assert.notEqual(social(),'ACTIVE');
 t.mock.timers.setTime(Date.parse('2028-03-01T05:00:00Z'));advanceCalendar(w.db);assert.equal(social(),'ACTIVE');
 assert.equal(count(w,'wallet_trials'),1);assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE cancelled_at IS NULL').n,1);
});

test('after-trial review cannot silently move the anniversary or start a paid plan during a paused trial',async t=>{
 const w=await world(t,{},'2027-01-21T04:59:59Z',false);
 const order=await selection(w,[standardIds[0]],{start_when:'AFTER_TRIAL'});
 t.mock.timers.setTime(Date.parse('2027-01-21T05:00:00Z'));
 assert.equal((await w.client.post(order.path+'/accept',order.data)).status,409);assert.equal(count(w,'wallet_trials'),0);
 priorWalletTrial(w.db,w.id);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
 assert.equal((await w.client.post('/plans/wallet/choice',{choice:'stop'})).status,303);
 const updated=await w.client.get(order.path);
 const hash=updated.body.match(/name="offerHash" value="([^"]+)"/)[1];
 assert.notEqual(hash,order.data.offerHash);
 assert.equal((await w.client.post(order.path+'/accept',{...order.data,offerHash:hash})).status,303);
 assert.equal(trialChoice(w.db,w.id).enabled,false);assert.equal(trialChoice(w.db,w.id).lastDay,'2027-02-21');
 assert.equal(w.db.get('SELECT starts_on FROM wallet_schedules').starts_on,'2027-02-22');
 assert.notEqual(state(w),'ACTIVE');assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
 t.mock.timers.setTime(Date.parse('2027-02-22T05:00:00Z'));advanceCalendar(w.db);assert.equal(state(w),'ACTIVE');
});

test('after-trial selection protects its date, publication and scope before any agreement is signed',async t=>{
 const w=await world(t,{},'2027-01-10T16:00:00Z',false);
 const wallet=await plan(w,{name:'Lealtad',price:'5'});
 const content=await plan(w,{name:'Solo video',WALLET:'0',VIDEO:'1',price:'20'});
 const send=(key,items,when)=>w.client.post('/plans/request',{key,...Object.fromEntries(items.map(i=>['qty_'+i,'1'])),start_when:when});
 for(const items of [[content],[wallet,standardIds[1]]]) assert.equal((await send(randomUUID(),items,'AFTER_TRIAL')).status,409);
 const key=randomUUID(),review=await selection(w,[wallet],{key,start_when:'AFTER_TRIAL'});
 assert.equal((await send(key,[wallet],'TODAY')).status,409);
 assert.equal((await send(key,[wallet],'AFTER_TRIAL')).location,review.path);
 await w.admin.post('/plans/withdraw',{plan:wallet});
 assert.equal((await w.client.post(review.path+'/accept',review.data)).status,409);
 assert.equal(count(w,'contracts'),0);assert.equal(count(w,'wallet_trials'),0);assert.equal(count(w,'wallet_schedules'),0);
});

test('after-trial quoted packages use the real signing day to give a new owner the entire free month',async t=>{
 const w=await world(t,{},'2027-02-20T18:00:00Z',false),published=await plan(w,{price_type:'QUOTE',price:'',VIDEO:'1',wallet_gift:'yes'});
 const order=await selection(w,[published],{start_when:'AFTER_TRIAL'}),line=w.db.get('SELECT id FROM package_order_lines');
 const url='/agency'+order.path+'/quote?company='+w.id;
 const data={revision:'1',['price_'+line.id]:'25',terms:'Un video y Wallet por mes.'};
 assert.equal((await w.admin.post(url,{...data,['start_'+line.id]:'2027-02-21'})).status,409);
 assert.equal((await w.admin.post(url,data)).status,303);
 let page=await w.client.get(order.path);
 const confirm=page=>({revision:'2',offerHash:page.body.match(/name="offerHash" value="([^"]+)"/)[1],confirm:'yes'});
 const old=confirm(page);
 t.mock.timers.setTime(Date.parse('2027-02-24T18:00:00Z'));await signIn(w);
 assert.equal((await w.client.post(order.path+'/accept',old)).status,409);
 page=await w.client.get(order.path);assert.match(page.body,/25 de marzo de 2027/);assert.match(page.body,/25,00/);
 assert.equal((await w.client.post(order.path+'/accept',confirm(page))).status,303);
 assert.equal(trialChoice(w.db,w.id).startedOn,'2027-02-24');assert.equal(trialChoice(w.db,w.id).lastDay,'2027-03-24');
 assert.equal(w.db.get('SELECT starts_on FROM wallet_schedules').starts_on,'2027-03-25');
 assert.notEqual(w.db.get("SELECT status FROM company_services WHERE service='SOCIAL'")?.status,'ACTIVE');
});

test('dos pestañas retoman la selección publicada exacta de su propio negocio',async t=>{
 const w=await world(t,{},'2026-12-10T17:00:00Z',false);
 const first=await plan(w,{name:'Lealtad',price:'5'}),second=await plan(w,{name:'Fidelidad',price:'5'});
 const fields=(id,extra={})=>({key:randomUUID(),['qty_'+id]:'1',start_when:'AFTER_TRIAL',...extra});
 const submit=(session,id,extra)=>session.post('/plans/request',fields(id,extra));
 const tab=w.session();
 await tab.post('/login',{document:documentFor('checkout'),password});await tab.get('/plans');
 const [a,b]=await Promise.all([submit(w.client,first),submit(tab,first)]);
 assert.equal(a.status,303);assert.equal(b.status,303);assert.equal(a.location,b.location);
 assert.equal(count(w,'package_orders'),1);
 assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='COMBINACIÓN_SOLICITADA'").n,1);
 assert.equal((await submit(tab,second)).status,409);
 assert.equal((await submit(tab,first,{notes:'Necesito algo diferente.'})).status,409);
 assert.equal((await submit(tab,first,{_csrf:'invalid'})).status,403);
 const page=await w.client.get('/plans');
 assert.ok(page.body.includes('href="'+a.location+'">Continuar mi selección de Lealtad'));
 assert.ok(page.body.includes('Revisar mi selección pendiente de Lealtad'));
 assert.doesNotMatch(page.body,/form="after-trial-/);
 const other=w.session(),document=documentFor('another');
 await other.post('/register',{company:'Otro local',name:'Otra dueña',document,ruc:document+'001',phone:'0991112233',password,consent:'yes',category:'CAFE'});
 await other.get('/welcome');await other.post('/welcome',{service:'LATER'});
 assert.ok(!(await other.get('/plans')).body.includes(a.location));
 assert.equal((await other.get(a.location)).status,404);
 const separate=await submit(other,first);assert.equal(separate.status,303);assert.notEqual(separate.location,a.location);
 assert.equal(count(w,'wallet_trials'),0);assert.equal(count(w,'contracts'),0);
 assert.equal((await tab.post(a.location+'/cancel',{revision:'1',reason:'Quiero la otra oferta.'})).status,303);
 const fresh=await submit(w.client,second);assert.equal(fresh.status,303);assert.notEqual(fresh.location,a.location);
});

test('el catálogo de la prueba muestra el total mensual y anual de las sucursales verificadas',async t=>{
 let branches=2;
 const w=await world(t,{account:business=>({business,branchCount:branches,membership:null})},'2027-01-10T17:00:00Z',false);
 const monthly=await plan(w,{name:'Lealtad',price:'5'}),annual=await plan(w,{name:'Lealtad anual',price:'50',term:'ANNUAL'});
 priorWalletTrial(w.db,w.id);
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 const catalog=async()=>(await w.client.get('/plans')).body;
 const card=(page,id)=>page.split('id="offer-'+id+'"')[1].split('</article>')[0];
 const page=await catalog(),m=card(page,monthly),a=card(page,annual);
 assert.match(m,/data-price="1000"/);assert.match(a,/data-price="10000"/);
 assert.match(m,/2 sucursales × [^<]*5,00 por sucursal/);
 assert.match(m,/último día gratis es el 10 de febrero de 2027/);assert.match(m,/Si confirmas el plan, se activa automáticamente el 11 de febrero de 2027/);
 assert.match(a,/2 sucursales × [^<]*50,00 por sucursal/);
 assert.ok(m.includes('form="after-trial-'+monthly+'"'));
 branches=null;
 const unknown=card(await catalog(),monthly);
 assert.match(unknown,/Total por confirmar/);assert.match(unknown,/5,00/);
 assert.doesNotMatch(unknown,/1 sucursal ×|form="after-trial-/);
 assert.equal(count(w,'package_orders'),0);
});

test('el historial distingue confirmar, cancelar antes del inicio, usar y terminar el plan',async t=>{
 const w=await world(t,{},'2027-01-10T17:00:00Z',false),p=await plan(w,{name:'Lealtad',price:'5'});
 const reserve=async()=>{
   const o=await selection(w,[p],{start_when:'AFTER_TRIAL'});
   assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
   return o;
 };
 const listing=async()=>(await w.client.get('/plans?view=orders')).body;
 const agencyListing=async()=>(await w.admin.get('/agency/plans?view=orders&company='+w.id)).body;
 const first=await reserve();
 assert.match(await listing(),/Programada para el 11 de febrero de 2027/);
 assert.match(await agencyListing(),/Programada para el 11 de febrero de 2027/);
 const schedule=w.db.get('SELECT id FROM wallet_schedules').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,schedule))).status,303);
 for(const html of [await listing(),await agencyListing(),(await w.client.get(first.path)).body]){
   assert.match(html,/Programación cancelada/);
 }
 const receipt=(await w.client.get(first.path)).body;
 assert.match(receipt,/Importe a pagar por esta programación <strong>[^<]*0,00/);
 assert.doesNotMatch(receipt,/Primer cargo del plan|Pagar hasta el/);
 const again=await reserve();assert.notEqual(again.path,first.path);
 assert.match(await listing(),/Programación cancelada/);
 t.mock.timers.setTime(Date.parse('2027-02-11T05:00:00Z'));await signIn(w);advanceCalendar(w.db);
 assert.match(await listing(),/>Vigente</);
 const current=w.db.get('SELECT id FROM wallet_schedules WHERE ends_before IS NULL').id;
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,current))).status,303);
 assert.match(await listing(),/Vigente hasta el 28 de febrero de 2027/);
 t.mock.timers.setTime(Date.parse('2027-03-01T05:00:00Z'));await signIn(w);advanceCalendar(w.db);
 assert.match(await listing(),/Finalizada el 28 de febrero de 2027/);
 assert.match((await w.client.get(first.path)).body,/Programación cancelada/);
 assert.equal(count(w,'wallet_trials'),1);
});

test('al vincular dos sucursales la primera respuesta corrige el total y requiere la aceptación del nuevo importe',async t=>{
 const w=await world(t,{account:business=>({business,branchCount:2,membership:null})},'2027-01-10T17:00:00Z',false);
 const initial=await selection(w,[standardIds[0]],{start_when:'AFTER_TRIAL'});
 assert.match(initial.body,/1 sucursal × [^<]*5,00 por sucursal/);
 const retry=await w.client.post(initial.path+'/accept',initial.data);
 assert.equal(retry.status,409);
 assert.match(retry.body,/Revisa el total actualizado/);
 assert.match(retry.body,/2 sucursales × [^<]*5,00 por sucursal/);
 assert.match(retry.body,/activación automática el 11 de febrero de 2027 por \$\s*10,00 al mes/);
 assert.doesNotMatch(retry.body,/name="confirm"[^>]*checked/);
 const hash=retry.body.match(/name="offerHash" value="([^"]+)"/)[1];
 assert.notEqual(hash,initial.data.offerHash);
 const corrected={...initial.data,offerHash:hash};
 assert.equal((await w.client.post(initial.path+'/accept',{...corrected,confirm:''})).status,400);
 for(const table of ['wallet_trials','wallet_schedules','contracts'])assert.equal(count(w,table),0);
 assert.equal((await w.client.post(initial.path+'/accept',corrected)).status,303);
 assert.equal(w.native.registrations.size,1);
 assert.equal(count(w,'wallet_trials'),1);
 assert.equal(count(w,'wallet_schedules'),1);
 assert.equal(w.db.get('SELECT initial_branches FROM wallet_schedules').initial_branches,2);
});

test('after-trial unsigned drafts wait for fresh consent after expiry and charge only from the return',async t=>{
 const w=await world(t,{account:business=>({business,branchCount:2,membership:null})},'2027-01-10T18:00:00Z',false);
 priorWalletTrial(w.db,w.id);
 await w.client.post('/plans/wallet/choice',{choice:'start'});
 const order=await selection(w,[standardIds[0]],{start_when:'AFTER_TRIAL'});
 t.mock.timers.setTime(Date.parse('2027-02-11T05:00:00Z'));await signIn(w);
 assert.equal((await w.client.post(order.path+'/accept',order.data)).status,409);
 t.mock.timers.setTime(Date.parse('2027-02-22T17:00:00Z'));await signIn(w);advanceCalendar(w.db);
 assert.equal(count(w,'contracts'),0);assert.equal(count(w,'wallet_schedules'),0);
 const page=await w.client.get(order.path);
 assert.match(page.body,/2 sucursales/);assert.match(page.body,/22 de febrero de 2027/);assert.match(page.body,/2,50/);
 const hash=page.body.match(/name="offerHash" value="([^"]+)"/)[1];
 assert.equal((await w.client.post(order.path+'/accept',{...order.data,offerHash:hash})).status,303);
 const row=w.db.get('SELECT starts_on,initial_branches,consent_on FROM wallet_schedules');
 assert.deepEqual({...row},{starts_on:'2027-02-22',initial_branches:2,consent_on:'2027-02-22'});
 assert.equal(trialChoice(w.db,w.id).lastDay,'2027-02-10');
});

test('la prueba muestra el primer cargo actualizado en Wallet y en pagos sin cambiar el acuerdo firmado',async t=>{
 let branches=1,outlookReads=0;
 const w=await world(t,{
   account:business=>({business,branchCount:branches,today:localDay(),membership:null,summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0},invoices:[],payments:[],paymentCount:0,walletBilling:{nextCut:null,overdueMinor:0}}),
   outlook:()=>{outlookReads++;return {cut:nextCut(localDay()),revision:0,lines:[]};}
 },'2026-12-10T16:00:00Z',false);
 const p=await plan(w,{name:'Lealtad',price:'5'});
 const o=await selection(w,[p],{start_when:'AFTER_TRIAL'});
 assert.doesNotMatch((await w.client.get('/plans/wallet')).body,/class="first-wallet-charge"/);
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 const agreements=w.db.all('SELECT * FROM wallet_schedules');
 const offers=w.db.all('SELECT * FROM package_orders');
 async function preview(path,viewer=w.client){
   const response=await viewer.get(path);
   assert.equal(response.status,200);
   return response.body.match(/<section class="first-wallet-charge"[^>]*>[\s\S]*?<\/section>/)?.[0];
 }
 for(const path of ['/plans/wallet','/billing'])assert.match(await preview(path),/3,39/);
 branches=2;
 for(const path of ['/plans/wallet','/billing']){
   const box=await preview(path);
   assert.match(box,/6,77/);assert.match(box,/2 sucursales × [^<]*5,00/);
   assert.match(box,/21 de los 31 días/);assert.match(box,/1 de febrero de 2027/);assert.match(box,/15 de febrero de 2027/);
   assert.match(box,/1 de marzo de 2027[\s\S]*mes completo por [^<]*10,00/);
 }
 const adminPath='/admin/businesses/'+w.id;
 for(const path of [adminPath,adminPath+'?view=wallet'])assert.match(await preview(path,w.admin),/6,77/);
 const collections=(await w.admin.get(adminPath+'?view=wallet')).body;
 assert.match(collections,/Sin cobros pendientes de Wallet/);assert.doesNotMatch(collections,/Registrar pago de|name="invoiceId"/);
 assert.equal((await w.client.get(adminPath+'?view=wallet')).status,403);
 const receipt=(await w.client.get(o.path)).body;
 assert.match(receipt,/Estimación al confirmar el plan/);assert.match(receipt,/3,39/);assert.doesNotMatch(receipt,/6,77/);
 assert.match(receipt,/href="\/plans\/wallet#after-trial"/);
 branches=null;
 for(const path of ['/plans/wallet','/billing']){
   const box=await preview(path);assert.match(box,/Por confirmar/);assert.doesNotMatch(box,/0,00|3,39|6,77/);
 }
 assert.equal(await preview('/billing?view=charges'),undefined);
 assert.equal(await preview('/billing?view=payments'),undefined);
 assert.equal(outlookReads,0);
 w.native.unavailable(true);
 const offline=await w.client.get('/billing?view=charges');
 assert.equal(offline.status,503);assert.match(offline.body,/Saldo no disponible/);assert.match(offline.body,/Lealtad/);
 assert.doesNotMatch(offline.body,/class="first-wallet-charge"/);
 w.native.unavailable(false);
 assert.deepEqual(w.db.all('SELECT * FROM wallet_schedules'),agreements);
 assert.deepEqual(w.db.all('SELECT * FROM package_orders'),offers);
 assert.equal(count(w,'contracts'),1);assert.equal(trialChoice(w.db,w.id).lastDay,'2027-01-10');
 assert.equal((await w.client.post('/plans/wallet/stop',await reviewedStop(w,agreements[0].id))).status,303);
 for(const path of ['/plans/wallet','/billing'])assert.equal(await preview(path),undefined);
 assert.equal(await preview(adminPath+'?view=wallet',w.admin),undefined);
});

test('el primer período con consentimiento anticipado usa las sucursales que existían al comenzar',async()=>{
 const {withPeriodBranches}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/cut-outlook.mjs');
 const {visibleContracts}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/trial.mjs');
 const initial={plan_id:standardIds[0],starts_on:'2027-01-11',schedule_start:'2027-01-11',consent_on:'2026-12-10',initial_branches:1,agreed_minor:500,wallet:'INCLUDED',items:[]};
 const outlook={available:true,branches:3,branchHistory:[{on:'2026-12-10',count:1},{on:'2027-01-11',count:1},{on:'2027-01-12',count:1}]};
 const amount=(c,day,source=outlook,live=null)=>visibleContracts(withPeriodBranches([c],source,day,live))[0].agreed_minor;
 assert.equal(amount(initial,'2027-01-10',null,2),1000);
 assert.equal(amount(initial,'2027-01-12'),1000);
 assert.equal(amount({...initial,initial_branches:3},'2027-01-12'),1500);
 assert.equal(amount({...initial,consent_on:initial.starts_on},'2027-01-12'),500);
 assert.equal(amount({...initial,starts_on:'2027-02-01'},'2027-02-02'),1500);
 assert.equal(amount(initial,'2027-01-12',null,3),null);
 assert.equal(amount(initial,'2027-01-12',{...outlook,branches:4}),null);
 assert.equal(amount(initial,'2027-01-12',{...outlook,branchHistory:[null]}),null);
 assert.equal(amount(initial,'2027-01-12',{available:true,branchHistory:[]}),null);
});

test('la estimación anual distingue el mes proporcional del primer año completo',()=>{
 const row={id:'a',schedule_id:'a',schedule_start:'2027-01-11',starts_on:'2027-01-11',ends_before:'2027-02-01',initial_branches:1,plan_id:standardIds[1],months:12,monthly_minor:5000,other_minor:0,consent_on:'2026-12-10',after_trial:1};
 const bill=scheduledFirstCharge(row,2);
 assert.equal(bill.amount,565);assert.equal(bill.rate,10000);assert.equal(bill.nextFull,'2027-03-01');
 const firstDay=scheduledFirstCharge({...row,starts_on:'2027-02-01',schedule_start:'2027-02-01',ends_before:'2028-02-01'},2);
 assert.equal(firstDay.amount,10000);assert.equal(firstDay.cut,'2027-03-01');assert.equal(firstDay.nextFull,null);
 assert.equal(scheduledFirstCharge({...row,stop_on:row.ends_before},2).nextFull,null);
 assert.equal(firstStatement('2027-02-01',5000,'2027-04-01',12).amount,878);
 const stopped={...row,stop_on:row.starts_on},renewal={...row,id:'b'},draft={...row,consent_on:null};
 assert.equal(scheduledTrialPlan([stopped,renewal,draft,row],row.starts_on),row);
 assert.equal(scheduledTrialPlan([stopped,renewal,draft],row.starts_on),undefined);
});

test('un paquete mixto se calcula por los importes aceptados y redondea cada servicio por separado',async()=>{
 const {firstChargePreview}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/billing-account-pages.mjs');
 const plan={plan_id:'combined',monthly_minor:202,other_minor:101,months:1,starts_on:'2027-01-16',ends_before:'2027-02-01'};
 const mixed=scheduledFirstCharge(plan,3);
 assert.equal(mixed.perBranch,false);assert.equal(mixed.walletMinor,52);assert.equal(mixed.otherMinor,52);assert.equal(mixed.rate,202);
 const agency=firstChargePreview(plan,null,{walletOnly:true}),owner=firstChargePreview(plan,null);
 assert.match(agency,/Primer cargo estimado de Wallet<\/h3>[\s\S]*?<strong>[^<]*0,52/);
 assert.match(owner,/Primer cargo estimado del paquete<\/h3>[\s\S]*?<strong>[^<]*1,04/);
 const split=scheduledFirstCharge({...plan,monthly_minor:200,other_minor:100},3);
 assert.equal(split.amount,104);assert.equal(Math.round(200*16/31),103);
 const gift=scheduledFirstCharge({...plan,monthly_minor:500,other_minor:500},null);
 assert.equal(gift.walletMinor,0);assert.equal(gift.otherMinor,258);assert.equal(gift.amount,258);
 assert.equal(scheduledFirstCharge({...plan,monthly_minor:null},3).amount,null);
});

test('al empezar Lealtad, los acuerdos y el primer corte conservan el censo de la medianoche local',async t=>{
 let branches=1,db;
 const w=await world(t,{
   account:business=>({business,branchCount:branches,today:localDay(),membership:null,summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0},invoices:[],payments:[],paymentCount:0}),
   outlook:()=>({cut:'2027-02-01',due:'2027-02-15',revision:db.get('SELECT revision FROM wallet_calendar_sync').revision,branches,branchHistory:[
     {on:'2026-12-11',count:1},{on:'2027-01-11',count:1},{on:'2027-01-12',count:1}],
     lines:[{name:'Lealtad',from:'2027-01-11',through:'2027-01-31',months:1,unitMinor:500,branchCount:2,branchNames:[],walletMinor:677,otherMinor:0}]})
 },'2026-12-10T16:00:00Z',false);
 db=w.db;
 const p=await plan(w,{name:'Lealtad',price:'5'});
 const o=await selection(w,[p],{start_when:'AFTER_TRIAL'});
 assert.equal((await w.client.post(o.path+'/accept',o.data)).status,303);
 t.mock.timers.setTime(Date.parse('2027-01-12T18:00:00Z'));
 branches=3;advanceCalendar(db);await signIn(w);
 const wallet=await w.client.get('/plans/wallet');
 assert.equal(wallet.status,200);assert.doesNotMatch(wallet.body,/class="first-wallet-charge"/);
 assert.match(wallet.body,/2 sucursales × [^<]*5,00/);assert.match(wallet.body,/6,77/);
 const billing=await w.client.get('/billing');
 assert.equal(billing.status,200);assert.match(billing.body,/2 sucursales × [^<]*5,00 = <strong>[^<]*10,00/);
 const agreements=await w.client.get('/plans?view=agreements');
 assert.equal(agreements.status,200);assert.match(agreements.body,/agreement-price">[^<]*10,00 <small>tarifa mensual/);
 assert.equal(db.get('SELECT initial_branches FROM wallet_schedules').initial_branches,1);
});

test('una alta nueva exige aceptar el plan de Wallet y el enlace anterior solo abre las opciones',async t=>{
 const w=await world(t,{},'2028-01-31T16:00:00Z',false);
 const url='/plans/wallet/choice';
 const previous={choice:'start',confirm:'yes',plan:standardIds[1],after_trial:'yes'};
 assert.equal((await w.client.post(url,{...previous,_csrf:'incorrect'})).status,403);
 for(const fields of [{choice:'start'},previous]){
   const answer=await w.client.post(url,fields);
   assert.equal(answer.status,303);
   assert.equal(answer.location,'/plans/wallet#after-trial');
 }
 const plans=(await w.client.get('/plans/wallet')).body;
 assert.doesNotMatch(plans,/trial-only|Probar sin plan|Activar prueba gratuita|action="\/plans\/wallet\/choice"/);
 assert.match(plans,/Mensual · \$\s*5,00[\s\S]*Anual · \$\s*50,00/);
 assert.match(plans,/se activa automáticamente al terminar la prueba/);
 for(const table of ['wallet_trials','wallet_schedules','contracts','package_orders'])assert.equal(count(w,table),0,table);
 assert.equal(w.native.registrations.size,0);
 const annual=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
 assert.match(annual.body,/activación automática el 1 de marzo de 2028 por \$\s*50,00 al año y la renovación anual/);
 assert.doesNotMatch(annual.body,/name="confirm"[^>]+checked/);
 const path=annual.path+'/accept';
 assert.equal((await w.client.post(path,{...annual.data,confirm:''})).status,400);
 assert.equal(count(w,'wallet_trials'),0);assert.equal(count(w,'wallet_schedules'),0);
 for(let i=0;i<2;i++)assert.equal((await w.client.post(path,annual.data)).status,303);
 assert.equal(count(w,'wallet_trials'),1);assert.equal(count(w,'wallet_schedules'),1);
 assert.equal(trialChoice(w.db,w.id).lastDay,'2028-02-29');
 const saved=w.db.get('SELECT name,starts_on,consent_on FROM wallet_schedule_offers');
 assert.deepEqual({...saved},{name:'Wallet anual',starts_on:'2028-03-01',consent_on:'2028-01-31'});
});

test('Mis servicios · cancelar la continuidad de Wallet conserva el mes gratis sin activar el plan',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false);
  const order=await selection(w,[await plan(w,{name:'Lealtad',price:'5'})],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
  const terms=w.db.get('SELECT terms FROM package_orders').terms;
  const r=await serviceReview(w.client,'wallet');
  assert.match(r.body,/10 de enero de 2027/);
  assert.match(r.body,/Al terminar la prueba<\/dt><dd>\$0,00/);
  const before=(await w.client.get('/services')).body;
  assert.match(before,/Lealtad se activa automáticamente el 11 ene 2027/);
  assert.match(before,/aria-label="Cancelar renovación de Wallet"/);
  assert.equal(r.data.until,'2027-01-11');
  const response=await w.client.post(r.path,r.data);
  assert.equal(response.status,303);
  assert.match((await w.client.get(response.location)).body,/La prueba terminará sin cobro/);
  const after=(await w.client.get('/services')).body;
  assert.match(after,/Gratis hasta el 10 ene 2027\. La prueba termina sin cobro\./);
  assert.doesNotMatch(after,/aria-label="Cancelar renovación de Wallet"/);
  assert.equal(trialChoice(w.db,w.id).enabled,true);
  assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules').ends_before,'2027-01-11');
  assert.ok(w.db.get('SELECT cancelled_at FROM contracts').cancelled_at);
  assert.equal(terms,w.db.get('SELECT terms FROM package_orders').terms);
  t.mock.timers.setTime(Date.parse('2027-01-11T04:59:59Z'));
  advanceCalendar(w.db);
  assert.equal(trialChoice(w.db,w.id).enabled,true);
  t.mock.timers.setTime(Date.parse('2027-01-11T05:00:00Z'));
  advanceCalendar(w.db);await signIn(w);
  assert.equal(trialChoice(w.db,w.id).enabled,false);
  assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
  assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE cancelled_at IS NULL').n,0);
  assert.equal(count(w,'wallet_trials'),1);
});

test('Mis servicios · Wallet guarda la baja aun si la sincronización necesita un reintento',async t=>{
  const w=await world(t);
  const order=await selection(w,[await plan(w,{name:'Lealtad',price:'5'})]);
  assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
  const r=await serviceReview(w.client,'wallet');
  assert.equal(r.data.until,'2027-02-01');
  assert.match(r.body,/31 de enero de 2027/);
  assert.match((await w.client.get('/services')).body,/href="\/services\/manage\/wallet"[^>]*>Cancelar renovación/);
  const old=w.db.get('SELECT * FROM contracts');
  w.native.unavailable(true);
  const result=await w.client.post(r.path,r.data);
  assert.equal(result.status,303);
  assert.match((await w.client.get(result.location)).body,/confirmar la sincronización/);
  const due=calendarSnapshot(w.db,w.id);
  assert.equal(due.entries[0].endsBefore,'2027-02-01');
  assert.equal(due.entries[0].feeMinor,500);
  assert.deepEqual(w.db.get('SELECT * FROM contracts'),old);
  w.native.unavailable(false);
  assert.equal((await w.client.post(r.path,r.data)).status,303);
  assert.equal(calendarSnapshot(w.db,w.id),null);
  assert.equal(count(w,'service_pauses'),1);
  assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='RENOVACIÓN_DETENIDA'").n,1);
  t.mock.timers.setTime(Date.parse('2027-02-01T05:00:00Z'));
  advanceCalendar(w.db);await signIn(w);
  assert.equal(count(w,'contracts'),1);
  assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
});

test('Mis servicios · un paquete se cancela como unidad con sus componentes a la vista',async t=>{
  const w=await world(t);
  const id=await plan(w,{name:'Lealtad y videos',VIDEO:'2',price:'30',wallet_gift:'yes'});
  const order=await selection(w,[id]);
  assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
  const info=await w.client.get('/services/manage/social');
  assert.equal(info.status,200);
  assert.doesNotMatch(info.body,/class="sc-decision-form"/);
  assert.match(info.body,/href="\/services\/manage\/wallet"/);
  const r=await serviceReview(w.client,'wallet');
  assert.match(r.body,/Wallet · Contenido/);
  assert.match(r.body,/baja de todo el paquete/);
  const quick=(await w.client.get('/services')).body;
  assert.match(quick,/href="\/services\/manage\/wallet" aria-label="Gestionar paquete de Contenido con Wallet"/);
  const full=(await w.client.get('/plans/wallet')).body;
  assert.match(full,/La baja se aplica a todo el paquete\. Incluye Wallet y Contenido para redes\./);
  assert.match(full,/Confirmo que el paquete completo no se renovará\./);
  assert.equal((await w.client.post(r.path,r.data)).status,303);
  assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules').ends_before,r.data.until);
  assert.equal(w.db.get('SELECT cancelled_at FROM contracts').cancelled_at,null);
  const again=await w.client.get(r.path);
  assert.match(again.body,/id="decision-title">Sin renovación/);
  assert.match(again.body,/Este cambio cubre el paquete completo/);
  assert.doesNotMatch(again.body,/Confirmar cancelación/);
});

test('Mis servicios · la baja de un plan anual conserva las tarjetas en pausa y no inicia otro mes gratis',async t=>{
  const w=await world(t,{},'2026-12-10T16:00:00Z',false);
  const order=await selection(w,[standardIds[1]],{start_when:'AFTER_TRIAL'});
  assert.equal((await w.client.post(order.path+'/accept',order.data)).status,303);
  const previous=await serviceReview(w.client,'wallet');
  const page=await w.client.get('/plans/wallet');
  assert.match(page.body,/Para evitar el primer cobro sin interrumpir la prueba, usa «Cancelar renovación»/);
  const keep={...await reviewedPause(w),continuation:'keep'};
  assert.equal((await w.client.post('/plans/wallet/choice',keep)).status,303);
  assert.equal((await w.client.post(previous.path,previous.data)).status,409);
  const review=await serviceReview(w.client,'wallet');
  assert.match(review.body,/Tus tarjetas están en pausa\. Puedes reanudar la prueba hasta el 10 de enero de 2027/);
  assert.doesNotMatch(review.body,/Podrás usar el servicio hasta|type="radio"|type="date"/);
  const response=await w.client.post(review.path,review.data);
  assert.equal(response.status,303);
  const receipt=await w.client.get(response.location);
  assert.match(receipt.body,/Tus tarjetas siguen en pausa\. La prueba termina el 10 de enero de 2027 sin cobro/);
  assert.doesNotMatch(receipt.body,/Tu último día de acceso será|Confirmar cancelación/);
  assert.equal(trialChoice(w.db,w.id).enabled,false);
  assert.equal((await w.client.get('/wallet')).location,'/plans/wallet');
  assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE cancelled_at IS NULL').n,0);
  assert.equal(count(w,'wallet_trials'),1);
  assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
  assert.equal(trialChoice(w.db,w.id).lastDay,'2027-01-10');
  assert.equal(count(w,'wallet_trials'),1);
  assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE cancelled_at IS NULL').n,0);
});

test('Catálogo · el paquete con un servicio en pausa se revisa antes de volver a ofrecerlo',async t=>{
  const w=await world(t);
  const id=await plan(w,{name:'Lealtad y videos',VIDEO:'2',price:'30',wallet_gift:'yes'});
  assert.equal((await w.client.post('/services/activate',{service:'SOCIAL'})).status,303);
  const pause=await serviceReview(w.client,'social');
  assert.equal((await w.client.post(pause.path,pause.data)).status,303);
  const card=async(path,anchor)=>{
    const r=await w.client.get(path);
    assert.equal(r.status,200);
    const block=r.body.split('id="'+anchor+id+'"')[1]?.split('</article>')[0];
    assert.ok(block,'La oferta se conserva en '+path);
    return block;
  };
  for(const [path,prefix] of [['/plans','offer-'],['/plans/wallet?offers=packages','oferta-']]){
    const blocked=await card(path,prefix);
    assert.match(blocked,/Contenido está en pausa/);
    assert.ok(blocked.includes('href="/services/manage/social"'));
    assert.ok(!blocked.includes('name="qty_'+id+'"'));
  }
  const denied=await w.client.post('/plans/request',{key:randomUUID(),['qty_'+id]:'1'});
  assert.equal(denied.status,409);
  assert.match(denied.body,/data-mix-paused="SOCIAL"/);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM package_orders').n,0);
  const resume=await serviceReview(w.client,'social','resume');
  assert.equal((await w.client.post(resume.path,resume.data)).status,303);
  assert.ok((await card('/plans','offer-')).includes('name="qty_'+id+'"'));
  assert.equal(w.db.get('SELECT COUNT(*) n FROM package_orders').n,0);
});

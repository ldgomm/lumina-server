import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import { serviceReview,agency,owner,portal,planConsent,colleague,documentFor} from './helpers.mjs';
import {assistantPlan,assistantCut} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/assistant-plan.mjs';
import {closeServicePeriods,syncServiceRates} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/service-charges.mjs';
import {usageReport,countWebReply} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/assistant-usage.mjs';
import {ingest} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/messages.mjs';
// AI plan tests must also prove that no Wallet trial was created.
const paid=w=>w.db.get('SELECT count(*) n FROM assistant_metered_channels').n;
function previousPermission(w,channel){
  const owner=w.db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",w.id);
  w.db.run("INSERT INTO assistant_channel_terms VALUES(?,?,?,?,?,?,?)",randomUUID(),w.id,owner.id,channel,new Date().toISOString(),'Sin cobro por ahora','legacy');
}
const at=day=>Date.parse(day+'T16:30:00Z');
const path='/plans/assistant',web='/assistant/web';
const site={origin:'https://taller.example.test',version:'0',action:'enable'};
async function ready(t,day='2027-01-15'){
  t.mock.timers.enable({apis:['Date'],now:at(day)});
  const world=await portal(t,undefined,{}, {assistant:{aiReady:true,metaReady:true}});
  const {db}=world,admin=await agency(world);
  const {id,client}=await owner(world,'El Café de la Esquina','whatsapp-plan',{},{activeTrial:false});
  const prepare=await client.post('/services/activate',{service:'AI',offer:'AI'});
  assert.equal(prepare.location,'/assistant?offer=AI');
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Café | $2'})).status,303);
  assert.equal((await admin.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  db.run(`UPDATE assistant_profiles SET connected=1,phone_id='401',waba_id='201',display_phone='+12025550101',sealed_token='fixture'
    WHERE company_id=?`,id);
  db.run("UPDATE sessions SET expires_at='2032-01-01T05:00:00.000Z'");
  const state=()=>assistantPlan(db,id);
  const toggle=async(mode,data={})=>client.post('/assistant/replies',{mode,...data,revision:String(db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',id).revision)});
  // Preserve and exercise the old opt-in path for a business whose trial
  // began before the automatic offer. It has no signed plan on file.
  const legacyTrial=async()=>{
    const today=state().day;
    const ownerId=db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",id).id;
    db.run('INSERT INTO assistant_trials(company_id,owner_id,started_on,ends_before) VALUES(?,?,?,?)',id,ownerId,today,assistantCut(today));
    return toggle('on');
  };
  return {...world,id,client,admin,toggle,state,legacyTrial,time:day=>t.mock.timers.setTime(at(day))};
}

// Historical rows have the same shape as the previously accepted private agreement.
// New forms must never be able to insert one.
function signed(w,start='2027-02-15',offer='AI',rate=500){
  const ownerId=w.db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",w.id).id;
  const key=randomUUID();
  w.db.run(`INSERT INTO assistant_agreements(id,company_id,owner_id,offer,rate_minor,accepted_at,terms,fingerprint,starts_on,next_start)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,key,w.id,ownerId,offer,rate,new Date().toISOString(),'Condiciones pactadas antes del cambio','legacy',start,start);
  return {plan_key:key,fingerprint:'legacy',consent:'yes'};
}
function noCharge(w){
  for(const table of ['assistant_agreements','assistant_charges','service_charges','wallet_trials']){
    assert.equal(w.db.get('SELECT count(*) n FROM '+table).n,0,table);
  }
}
const useWa=w=>planConsent(w.client,'/assistant');
const useSite=async w=>w.client.post(web,{...site,...await planConsent(w.client,web)});
const countTerms=w=>w.db.get('SELECT count(*) n FROM assistant_channel_terms').n;



test('Lúmina IA publica la comisión promocional sin contratar al consultar el catálogo',async t=>{
  const w=await ready(t);
  for(const client of [w.client,w.admin,w.session()]){
    const page=await client.get(client.cookie?'/plans?months=12':'/');
    assert.equal(page.status,200);
    const card=page.body.match(/data-plan="AI"([\s\S]*?)<\/article>/)?.[1];
    assert.match(card,/Lúmina IA[\s\S]*Promoción[\s\S]*WhatsApp \+ chat web[\s\S]*Comisión promocional de \$5 al mes/);
    assert.doesNotMatch(card,/gratis|sin cobro|\$25/i);
    assert.ok(page.body.indexOf('data-plan="AI"')<page.body.indexOf('data-cycle="1"'));
    if(client===w.admin)assert.match(card,/href="\/admin\/assistant"/);
    else if(client===w.client)assert.match(card,/href="\/assistant\?offer=AI"/);
    else assert.match(card,/href="\/register\?service=AI"/);
  }
  for(const p of [path,web,'/services','/plans?kind=mix','/assistant'])assert.equal((await w.client.get(p)).status,200,p);
  assert.deepEqual(await planConsent(w.client),{});
  assert.equal(w.state().available,true);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);
  assert.equal(countTerms(w),0);
  noCharge(w);
  w.db.run('INSERT INTO assistant_prior_access(company_id) VALUES(?)',w.id);
  const prior=(await w.client.get('/plans')).body.match(/data-plan="AI"([\s\S]*?)<\/article>/)?.[1];
  assert.match(prior,/Acceso anterior[\s\S]+Conservas las condiciones[\s\S]+Configurar chat web/);
  assert.doesNotMatch(prior,/\$|Primer mes gratis|Ver combo/);
});

import {meter,monthly,withUsage,BudgetStop} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/spend.mjs';
const sampleUsage={input_tokens:100000,output_tokens:0};
function measured(w,channel,respond=()=>({usage:sampleUsage}),count=100000,output=500){
  return withUsage(w.db,w.id,channel,'1',()=>meter('/responses',
    {body:JSON.stringify({model:'gpt-6.1-terra',input:[],max_output_tokens:output})},
    async url=>url.endsWith('input_tokens')?{input_tokens:count}:respond()));
}

test('tarifa Terra · precio final aceptado, doble canal, caché, audio y corte mensual sin redondeo por mensaje',async t=>{
  const w=await ready(t,'2027-01-01');
  const html=(await w.client.get('/assistant')).body;
  for(const price of ['$1,37','$6,85','$0,0685','$1,7125','$3,425','$10,275','$0,0045'])assert.ok(html.includes(price),price);
  assert.equal((await w.toggle('on',await useWa(w))).status,303);
  assert.equal((await useSite(w)).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_terra_terms').n,1);
  assert.equal(w.state().ratePercent,137);
  await measured(w,'whatsapp');
  await measured(w,'web',()=>({usage:{input_tokens:1,output_tokens:0,input_tokens_details:{cached_tokens:1}}}));
  await measured(w,'preview',()=>({usage:{input_tokens:1,output_tokens:0,input_tokens_details:{cache_write_tokens:1}}}));
  assert.equal(monthly(w.db,w.id).cost,137001781);
  const audio=new FormData();
  audio.set('model','gpt-transcribe');
  await withUsage(w.db,w.id,'whatsapp','1',()=>meter('/audio/transcriptions',{body:audio},async()=>({duration:60})));
  assert.equal(monthly(w.db,w.id).cost,141501781);
  const page=(await w.client.get('/assistant/usage')).body;
  assert.match(page,/0,141501781/);
  assert.doesNotMatch(page,/Costo estimado de OpenAI|aceptar nueva tarifa|37%/i);
  const admin=(await w.admin.get('/admin/assistant/usage?business='+w.id)).body;
  assert.match(admin,/0,1045013/);assert.match(admin,/0,141501781/);
  w.time('2027-02-01');closeServicePeriods(w.db);closeServicePeriods(w.db);
  assert.deepEqual(w.db.all('SELECT amount_minor FROM assistant_charges').map(r=>r.amount_minor),[514]);
});

test('tarifa Terra · el acuerdo anterior y el consumo en curso solo cambian hacia adelante con consentimiento',async t=>{
  const w=await ready(t,'2027-01-01'),{db,id}=w;
  const before=signed(w,'2027-01-01');
  db.run("INSERT INTO assistant_metered_channels SELECT id,company_id,id,owner_id,offer,accepted_at,terms,fingerprint FROM assistant_agreements");
  const signedRow=db.get('SELECT * FROM assistant_agreements');
  assert.equal(w.state().ratePercent,100);
  assert.equal((await useSite(w)).status,303);
  assert.equal(w.state().ratePercent,100);
  const path='/assistant/usage';
  const choice={...await planConsent(w.client,path),channel:'all',revision:'0',action:'accept-rate'};
  assert.equal(choice.plan_key,before.plan_key);
  assert.equal((await w.client.post(path,{...choice,consent:'no'})).status,400);
  assert.equal((await w.client.post(path,{...choice,fingerprint:'stale'})).status,409);
  assert.equal(w.state().ratePercent,100);
  let finish;
  const first=measured(w,'whatsapp',()=>new Promise(resolve=>{finish=resolve;}));
  assert.equal((await w.client.post(path,choice)).status,303);
  finish({usage:sampleUsage});await first;
  assert.equal((await w.client.post(path,choice)).status,409);
  assert.equal(w.state().ratePercent,137);
  await measured(w,'web');
  assert.deepEqual(db.all('SELECT rate_percent FROM assistant_ai_calls ORDER BY id').map(r=>r.rate_percent),[100,137]);
  assert.equal(monthly(db,id).cost,237000000);
  assert.deepEqual(db.get('SELECT * FROM assistant_agreements'),signedRow);
  w.time('2027-02-01');closeServicePeriods(db);
  assert.equal(db.get('SELECT amount_minor FROM assistant_charges').amount_minor,524);
});

test('tarifa Terra · uso informativo sin cobro y tope aplicado al precio de Lúmina antes de generar',async t=>{
  const w=await ready(t);
  const p={channel:'all',action:'limit',revision:'0',amount:'0.01'};
  assert.equal((await w.client.post('/assistant/usage',p)).status,303);
  let calls=0;
  await assert.rejects(measured(w,'preview',()=>{calls++;},1000,1000),BudgetStop);
  assert.equal(calls,0);
  assert.equal((await w.client.post('/assistant/usage',{...p,revision:'1',amount:'10'})).status,303);
  await measured(w,'preview');
  const row=w.db.get('SELECT * FROM assistant_ai_calls');
  assert.equal(row.agreement_id,null);
  assert.equal(row.rate_percent,137);
  assert.equal(monthly(w.db,w.id).cost,137000000);
  assert.match((await w.client.get('/assistant/usage')).body,/informativa/);
  w.time('2027-02-01');closeServicePeriods(w.db);
  noCharge(w);
});

test('comisión promocional · corte común el día 1, consumo agregado una vez, baja y límite mensual independiente',async t=>{
  const w=await ready(t,'2028-04-16');
  const {db,id}=w;
  assert.equal((await w.client.post('/assistant/usage',{channel:'all',action:'limit',revision:'0',amount:'10'})).status,303);
  const opening=(await w.client.get('/assistant')).body;
  assert.match(opening,/Comisión promocional de \$5 al mes.+\$2.50 por 15 de 30 días/);
  assert.equal((await w.toggle('on',await useWa(w))).status,303);
  assert.equal((await useSite(w)).status,303);
  assert.equal(w.state().cut,'2028-05-01');
  const key=w.state().agreement.id;
  const add=(channel,day,cost,agreement=key)=>db.run(`INSERT INTO assistant_ai_calls
    (channel,company_id,agreement_id,day,thread,model,kind,state,started,held,cost)
    VALUES(?,?,?,?,'1','gpt-6.1-terra','response','settled',0,0,?)`,channel,id,agreement,day,cost);
  add('preview','2028-04-16',300000000,null);
  add('whatsapp','2028-04-17',204000000);
  add('web','2028-04-30',104000000);
  add('preview','2028-04-30',10000000);
  add('web','2028-05-01',120000000);
  closeServicePeriods(db,'2028-04-30');
  assert.equal(db.get('SELECT count(*) n FROM assistant_charges').n,0);
  w.time('2028-05-01');
  for(let i=0;i<2;i++)closeServicePeriods(db);
  const first=db.get('SELECT * FROM assistant_charges');
  assert.equal(first.amount_minor,282);
  assert.match(first.description,/Comisión promocional \$2.50 \+ consumo \$0.32/);
  assert.equal(first.due_on,'2028-05-01');
  assert.equal(first.service_from,'2028-04-16');
  assert.equal(first.through_day,'2028-04-30');
  const report=await w.client.get('/assistant/usage?month=2028-04');
  assert.equal(report.status,200);
  assert.match(report.body,/Importe del corte · \$2.82/);
  assert.match(report.body,/Comisión promocional de \$2.50 por 15 de 30 días/);
  assert.doesNotMatch(report.body,/Guardar límite/);
  assert.equal((await w.client.post('/assistant/usage',{channel:'all',action:'limit',revision:'1',amount:'0.15'})).status,303);
  const review=await serviceReview(w.client,'ai');
  assert.equal(review.data.until,'2028-06-01');
  assert.equal((await w.client.post(review.path,review.data)).status,303);
  closeServicePeriods(db,'2028-10-01');
  assert.deepEqual(db.all('SELECT amount_minor FROM assistant_charges ORDER BY due_on').map(r=>r.amount_minor),[282,512]);
  assert.equal(db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  assert.equal(db.get('SELECT count(*) n FROM assistant_trials').n,0);
});

test('una prueba de WhatsApp anterior sin acuerdo firmado se conserva al pausar y termina sin cargos',async t=>{
  const w=await ready(t);
  w.time('2027-01-31');
  assert.equal((await w.legacyTrial()).status,303);
  const first=w.db.get('SELECT * FROM assistant_trials');
  assert.equal(first.started_on,'2027-01-31');assert.equal(first.ends_before,'2027-02-28');
  assert.ok(w.state().whatsapp);assert.equal(w.state().web,false);
  w.time('2027-02-18');
  assert.equal((await w.toggle('off')).status,303);assert.equal((await w.toggle('on')).status,303);
  assert.deepEqual(w.db.get('SELECT * FROM assistant_trials'),first);
  assert.match((await w.client.get('/plans?view=agreements')).body,/Mes gratis activo/);
  w.time('2027-02-28');
  assert.equal(w.state().whatsapp,false);
  ingest(w.db,{object:'whatsapp_business_account',entry:[{id:'201',changes:[{field:'messages',value:{messaging_product:'whatsapp',
    metadata:{phone_number_id:'401'},messages:[{id:'after',type:'text',from:'593000000099',timestamp:String(Date.now()/1000),text:{body:'Hola'}}]}}]}]});
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages').n,0);
  closeServicePeriods(w.db);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal((await w.toggle('on')).status,400);
  assert.equal(countTerms(w),0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM wallet_trials').n,0);
});

test('solo el dueño puede ver el consumo y una oferta retirada nunca permite contratar',async t=>{
  const w=await ready(t);
  const form=await useWa(w);assert.ok(form.fingerprint);
  assert.equal((await w.admin.get(path)).status,403);
  assert.equal((await w.admin.post(path,form)).status,403);
  const outsider=await owner(w,'Otros Servicios','otro-plan',{},{activeTrial:false});
  assert.equal((await outsider.client.post(path,form)).status,409);
  const member=await colleague(w,w.client,{name:'Lucía',document:documentFor('ai-analista'),'AI.VIEW':'yes'});
  assert.equal((await member.session.get(path)).status,403);
  assert.equal((await member.session.post(path,form)).status,403);
  assert.equal((await w.client.get(path+'?company='+w.id)).status,403);
  assert.equal((await w.client.post(path,{...form,_csrf:'bad'})).status,403);
  for(const input of [{...form,rate_minor:'1'},{...form,offer:'AI_WEB'},{plan_key:randomUUID(),consent:'yes'}]){
    const r=await w.client.post(path,input);
    assert.equal(r.status,409);
    assert.match(r.body,/Esta oferta ya no está disponible/);
  }
  assert.equal(countTerms(w),0);noCharge(w);
});

test('un acuerdo histórico de WhatsApp sigue mostrando las condiciones y conserva sus cortes exactos',async t=>{
  const w=await ready(t);await w.legacyTrial();
  signed(w);
  assert.match((await w.client.get(path)).body,/Condiciones pactadas antes del cambio/);
  assert.equal(w.state().scheduled,true);
  const calendar=await w.client.get('/services/calendar.ics');
  assert.equal(calendar.status,200);assert.match(calendar.body,/DTSTART;VALUE=DATE:20270315/);
  assert.match(calendar.body,/Lúmina IA · WhatsApp/);assert.doesNotMatch(calendar.body,/1202555|fixture/);
  assert.match((await w.client.get('/services')).body,/Lúmina IA · WhatsApp/);
  assert.match((await w.client.get('/billing')).body,/Lúmina IA · WhatsApp/);
  for(const day of ['2027-02-14','2027-02-15','2027-03-14']){
    w.time(day);closeServicePeriods(w.db);assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
    assert.ok(w.state().whatsapp);
  }
  closeServicePeriods(w.db,'2027-04-15');closeServicePeriods(w.db,'2027-04-15');
  assert.deepEqual(w.db.all('SELECT * FROM assistant_charges ORDER BY due_on').map(r=>[r.service_from,r.through_day,r.due_on,r.amount_minor]),
    [['2027-02-15','2027-03-14','2027-03-15',500],['2027-03-15','2027-04-14','2027-04-15',500]]);
});

test('cancelar antes de terminar la prueba conserva el mes gratis sin facturar ningún período',async t=>{
  const w=await ready(t);await w.legacyTrial();
  const form=signed(w);
  const stop={plan_key:form.plan_key,confirm:'yes',end:'2027-02-15'};
  assert.equal((await w.client.post(path+'/stop',{...stop,end:'2027-03-15'})).status,409);
  assert.equal((await w.client.post(path+'/stop',{...stop,confirm:'no'})).status,400);
  assert.equal((await w.client.post(path+'/stop',stop)).status,303);
  assert.equal((await w.client.post(path+'/stop',stop)).status,303);
  assert.ok(w.state().whatsapp);assert.equal(w.state().agreement,null);
  assert.equal((await w.client.get('/services/calendar.ics')).status,409);
  w.time('2027-02-15');closeServicePeriods(w.db);
  assert.equal(w.state().whatsapp,false);
  closeServicePeriods(w.db,'2028-09-20');
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  assert.equal((await w.client.post(path,form)).status,409);
  assert.equal(w.state().agreement,null);
});

test('el chat web se autoriza por separado sin iniciar ni habilitar WhatsApp',async t=>{
  const w=await ready(t,'2028-01-31');
  const form=await planConsent(w.client,web);
  assert.ok(form.fingerprint);
  assert.equal((await w.client.post(web,site)).status,400);
  assert.equal((await w.client.post(web,{...site,...form,consent:'no'})).status,400);
  assert.equal((await w.client.post(web,{...site,...form,origin:'https://bad.example/invalid'})).status,400);
  assert.equal((await w.client.post(web,{...site,...await useWa(w)})).status,409);
  assert.equal(countTerms(w),0);
  assert.equal((await w.client.post(web,{...site,...form,rate_minor:'2500',offer:'AI'})).status,303);
  assert.equal((await w.client.post(web,{...site,...form})).status,409);
  assert.equal(w.state().web,true);assert.equal(w.state().whatsapp,false);
  assert.equal((await w.toggle('on')).status,400);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_prior_access').n,0);
  assert.equal(paid(w),1);
  const row=w.db.get('SELECT * FROM assistant_metered_channels');
  assert.equal(row.id,form.plan_key);assert.equal(row.channel,'AI_WEB');
  assert.match(row.terms,/Comisión promocional de \$5.+cobro.+chat web/);assert.match(row.terms,/\$0.16 por 1 de 31 días/);
  assert.match((await w.client.get('/services')).body,/Chat web activo/);
  assert.equal((await w.toggle('on',await useWa(w))).status,303);
  assert.equal(paid(w),2);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);
  w.time('2029-05-01');closeServicePeriods(w.db);
  assert.ok(w.state().web&&w.state().whatsapp);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_agreements").n,1);
  assert.deepEqual(w.db.all('SELECT amount_minor FROM assistant_charges ORDER BY due_on LIMIT 2').map(r=>r.amount_minor),[16,500]);
});

test('el combo firmado antes del cambio conserva importe, cobertura, cancelación y ancla de febrero',async t=>{
  const w=await ready(t,'2028-01-31');
  const form=signed(w,'2028-01-31','AI_WEB',2500);
  assert.equal((await w.client.post(web,site)).status,303);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  assert.equal(w.state().agreement.rate_minor,2500);
  assert.equal(w.state().cut,'2028-02-29');
  w.time('2028-03-03');closeServicePeriods(w.db);
  assert.equal(w.state().cut,'2028-03-31');
  assert.equal((await w.client.post(path+'/stop',{plan_key:form.plan_key,confirm:'yes',end:'2028-03-31'})).status,303);
  assert.equal(w.state().web,true);
  const embed=w.db.get('SELECT embed_id FROM assistant_web_sites').embed_id;
  w.time('2028-03-31');
  assert.equal((await fetch(w.origin+'/chat/'+embed,{headers:{referer:site.origin+'/'}})).status,404);
  closeServicePeriods(w.db);closeServicePeriods(w.db,'2030-01-01');
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,0);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.deepEqual(w.db.all('SELECT * FROM assistant_charges ORDER BY due_on').map(r=>[r.amount_minor,r.due_on]),[[2500,'2028-02-29'],[2500,'2028-03-31']]);
  assert.equal(assistantCut('2027-01-31','2027-02-28'),'2027-03-31');
  assert.equal(assistantCut('2027-12-31'),'2028-01-31');
});

test('una factura pendiente de IA usa el tenant y la clave originales al reintentar',async t=>{
  const w=await ready(t);await w.legacyTrial();
  signed(w);
  const tenant=randomUUID(),invoice=randomUUID(),calls=[];
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,w.id);
  const wallets={ensureBillingAccount:async id=>w.db.get('SELECT * FROM companies WHERE id=?',id),
    controlRemote:async (id,operation,opts)=>{calls.push([id,operation,opts]);if(calls.length===1)throw Error('timeout');return {id:invoice};}};
  w.time('2027-03-15');
  await syncServiceRates(w.db,wallets);
  w.time('2027-03-16');
  await syncServiceRates(w.db,wallets);await syncServiceRates(w.db,wallets);
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0][0],tenant);
  assert.equal(calls[0][2].body.amountMinor,500);
  assert.equal(w.db.get('SELECT invoice_id FROM assistant_charges').invoice_id,invoice);
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
});

test('la extensión conserva líneas anteriores, uso pausado y sitios publicados sin inferir ningún precio',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const ext=name=>readFileSync(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/extensions/'+name+'.sql',import.meta.url),'utf8');
    db.exec(`CREATE TABLE companies(id TEXT PRIMARY KEY); CREATE TABLE accounts(id TEXT PRIMARY KEY,kind TEXT);
      CREATE TABLE audit(seq INTEGER PRIMARY KEY,company_id TEXT,scope TEXT,subject TEXT,subject_id TEXT,action TEXT,happened_at TEXT);
      INSERT INTO companies VALUES ('old'),('paused'),('web'),('draft'),('late');`);
    db.exec(ext('business-assistant'));db.exec(ext('assistant-review'));db.exec(ext('assistant-web'));
    db.exec(`INSERT INTO assistant_profiles(company_id) SELECT id FROM companies;
      UPDATE assistant_profiles SET review_state='APPROVED',offering='Prueba',enabled_since=1,connected=1,waba_id='201',phone_id='401',display_phone='+12025550101',sealed_token='fixture' WHERE company_id='old';
      INSERT INTO audit VALUES(1,'paused','AI','SERVICE','AI','RESPUESTAS_ACTIVADAS','2026-12-01');
      INSERT INTO assistant_web_sites VALUES('web','unique','https://taller.example.test',1,1);`);
    db.exec(ext('assistant-plans'));db.exec(ext('assistant-usage'));
    assert.deepEqual(db.prepare('SELECT company_id FROM assistant_prior_access ORDER BY company_id').all().map(v=>v.company_id),['old','paused','web']);
    db.exec("INSERT INTO audit VALUES(3,'late','AI','SERVICE','AI','RESPUESTAS_ACTIVADAS','2026-12-02')");
    assert.equal(db.prepare("SELECT count(*) n FROM assistant_prior_access WHERE company_id='late'").get().n,1);
    for(const table of ['assistant_trials','assistant_agreements','assistant_charges','assistant_channel_terms','assistant_reply_usage','assistant_web_usage'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
    assert.equal(db.prepare("SELECT enabled_since FROM assistant_profiles WHERE company_id='old'").get().enabled_since,1);
  }finally{db.close()}
});

test('activar la web mantiene el mes gratis y el calendario de un acuerdo anterior sin sustituirlo',async t=>{
  const w=await ready(t);
  await w.legacyTrial();
  const form=signed(w);
  const before=w.db.get('SELECT * FROM assistant_agreements');
  assert.equal((await useSite(w)).status,303);
  assert.equal(w.state().agreement.id,form.plan_key);
  assert.equal(w.state().web,true);assert.equal(w.state().free,true);
  assert.deepEqual(w.db.get('SELECT * FROM assistant_agreements'),before);
  w.time('2027-03-15');closeServicePeriods(w.db);
  assert.deepEqual(w.db.all('SELECT amount_minor FROM assistant_charges').map(row=>row.amount_minor),[500]);
  assert.equal((await w.client.post(path+'/stop',{plan_key:form.plan_key,confirm:'yes',end:'2027-04-15'})).status,303);
  w.time('2027-04-15');closeServicePeriods(w.db);
  assert.equal(w.state().web,true);assert.equal(w.state().whatsapp,false);
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,1);
});

test('si vence una prueba anterior solo una aceptación nueva habilita WhatsApp y no duplica el mes gratis',async t=>{
  const w=await ready(t);await w.legacyTrial();
  const first=w.db.get('SELECT * FROM assistant_trials');
  const previous=w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since;
  w.time('2027-02-15');
  assert.doesNotMatch((await w.client.get('/assistant')).body,/Pausar respuestas|Abrir chat de WhatsApp/);
  assert.equal((await w.toggle('on')).status,400);
  const form=await useWa(w);
  assert.equal((await w.toggle('on',form)).status,303);
  assert.equal(w.state().whatsapp,true);assert.equal(w.state().free,false);
  assert.ok(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since>previous);
  assert.deepEqual(w.db.get('SELECT * FROM assistant_trials'),first);
  assert.equal(paid(w),1);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
});

test('reactivar solo la web al vencer el combo cierra sesiones antiguas sin encender WhatsApp',async t=>{
  const w=await ready(t);
  const first=signed(w,'2027-01-15','AI_WEB',2500);
  assert.equal((await w.client.post(web,site)).status,303);
  await w.toggle('on');
  assert.equal((await w.client.post(path+'/stop',{plan_key:first.plan_key,confirm:'yes',end:'2027-02-15'})).status,303);
  w.time('2027-02-15');
  const page=await w.client.get(web);
  assert.match(page.body,/Chat web en pausa/);
  assert.doesNotMatch(page.body,/Copiar código/);
  const renew=await planConsent(w.client,web);
  assert.equal((await w.client.post(web,{...site,...renew,version:'1'})).status,303);
  const active=w.db.get('SELECT enabled,version FROM assistant_web_sites');
  assert.equal(active.enabled,1);
  assert.ok(active.version>1);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements WHERE stops_before IS NULL').n,1);
  assert.equal(paid(w),1);assert.equal(w.state().whatsapp,false);
});

test('WhatsApp exige consentimiento y cobra la comisión proporcional incluso sin consumo',async t=>{
  const w=await ready(t,'2027-01-30');
  const trial=()=>useWa(w),quote=await trial();
  assert.ok(quote.fingerprint);
  const opening=(await w.client.get('/assistant')).body;
  assert.match(opening,/Comisión promocional de \$5 al mes por negocio.+\$0.32 por 2 de 31 días/);
  assert.match(opening,/Acepto los términos de uso y cobro.+consumo adicional/);
  assert.doesNotMatch(opening,/Primer mes gratis|sin cobro por ahora|\$25 al mes/i);
  assert.match(opening,/href="\/terms#assistant-plan"/);
  assert.match((await w.client.get('/terms')).body,/id="assistant-plan"/);
  assert.doesNotMatch(opening,/name="consent"[^>]*checked/);
  assert.equal((await w.toggle('on')).status,400);
  assert.equal((await w.toggle('on',{...quote,consent:'no'})).status,400);
  assert.equal((await w.toggle('on',{...quote,fingerprint:'old'})).status,409);
  assert.equal((await w.toggle('on',{...quote,_csrf:'bad'})).status,403);
  assert.equal((await w.admin.post('/assistant/replies',{...quote,mode:'on',revision:'3'})).status,403);
  assert.equal((await w.client.post(path,quote)).status,409,'el alta solo se confirma al habilitar la línea');
  w.time('2027-01-31');
  const expired=await w.toggle('on',quote);
  assert.equal(expired.status,409);
  assert.match(expired.body,/Cambiaron las condiciones o la fecha/);
  assert.doesNotMatch(expired.body,/name="consent"[^>]*checked/);
  for(const name of ['assistant_trials','assistant_agreements','assistant_charges'])
    assert.equal(w.db.get('SELECT count(*) n FROM '+name).n,0);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  const form=await trial();
  const rev=w.db.get('SELECT revision FROM assistant_profiles').revision;
  assert.equal((await w.toggle('on',{...form,offer:'AI_WEB',rate_minor:'1',starts_on:'2027-01-01'})).status,303);
  assert.equal((await w.client.post('/assistant/replies',{mode:'on',revision:rev,...form})).status,409);
  const terms=w.db.get('SELECT * FROM assistant_metered_channels');
  assert.equal(terms.id,form.plan_key);assert.equal(terms.channel,'AI');
  assert.equal(terms.owner_id,w.db.get('SELECT owner_id FROM assistant_agreements').owner_id);
  assert.match(terms.terms,/Comisión promocional.+\$0.16 por 1 de 31 días.+renovación mensual/);
  assert.doesNotMatch(terms.terms,/gratis|\$25/);
  assert.equal(w.state().cut,'2027-02-01');
  assert.equal(w.state().free,false);
  assert.equal(w.state().web,false);
  assert.equal((await w.toggle('off')).status,303);assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);assert.equal(paid(w),1);
  for(const day of ['2027-02-27','2027-02-28','2027-03-01','2027-03-31','2028-05-01']){
    w.time(day);closeServicePeriods(w.db);closeServicePeriods(w.db);
    assert.equal(w.state().free,false);
    assert.equal(w.state().whatsapp,true);
    assert.ok(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since);
    const charges=w.db.all('SELECT * FROM assistant_charges ORDER BY due_on');
    assert.equal(charges[0].amount_minor,16);assert.equal(charges[0].due_on,'2027-02-01');
    assert.ok(charges.slice(1).every(c=>c.amount_minor===500&&c.due_on.endsWith('-01')));
    assert.equal(charges.length,new Set(charges.map(c=>c.due_on)).size);
  }
  assert.equal((await w.client.get('/services/calendar.ics')).status,200);
});

test('aceptaciones caducadas, cruzadas o repetidas no autorizan el otro canal',async t=>{
  const w=await ready(t);
  const guide=async expected=>{
    const state=(await w.client.get('/assistant')).body.match(/<details class="ai-guide">[\s\S]*?<\/details>/)?.[0];
    assert.ok(state);
    assert.ok(state.includes('<strong>'+expected+'</strong>'),expected);
    assert.equal((state.match(/<a href=/g)||[]).length,4);
    assert.doesNotMatch(state,/fixture|example\.test|<form|\$|1202555/);
  };
  await guide('Respuestas apagadas');
  const webForm=await planConsent(w.client,web);
  assert.equal((await w.toggle('on',webForm)).status,409);
  const first=await useWa(w);
  assert.equal((await w.toggle('on',first)).status,303);
  assert.equal((await w.client.post(web,{...site,...webForm})).status,409);
  const fresh=await planConsent(w.client,web);
  assert.equal((await w.client.post(web,{...site,...fresh,plan_key:first.plan_key})).status,409);
  assert.equal(paid(w),1);
  const month=w.db.get('SELECT * FROM assistant_trials');
  await guide('WhatsApp activo');
  assert.equal((await w.client.post(web,{...site,...fresh})).status,303);
  await guide('WhatsApp y chat web activos');
  assert.equal((await w.toggle('off')).status,303);
  await guide('Chat web activo');
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,1);
  assert.equal((await w.toggle('on',first)).status,409);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal((await w.client.post(web,{version:'1',action:'pause'})).status,303);
  assert.ok(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since);
  assert.equal((await w.client.post(web,{...site,version:'2'})).status,303);
  assert.equal(paid(w),2);assert.deepEqual(w.db.get('SELECT * FROM assistant_trials'),month);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
});

test('consumo por canal y fecha de Ecuador, con límites inclusivos de 7 y 30 días y datos aislados',async t=>{
  const w=await ready(t,'2028-02-29');
  const {db,id}=w;
  for(const [day,n] of [['2028-01-30',90],['2028-01-31',3],['2028-02-22',5],['2028-02-23',7],['2028-02-28',8],['2028-03-01',95]])
    db.run('INSERT INTO assistant_web_usage VALUES(?,?,?)',id,day,n);
  t.mock.timers.setTime(Date.parse('2028-03-01T04:59:59Z'));
  countWebReply(db,id);countWebReply(db,id);
  const report=usageReport(db,id);
  assert.equal(report.today,'2028-02-29');assert.equal(report.from,'2028-01-31');
  assert.deepEqual(report.periods.map(p=>[p.whatsapp,p.web,p.total]),[[0,2,2],[0,17,17],[0,25,25]]);
  const outsider=await owner(w,'Otra tienda','informe',{},{activeTrial:false});
  assert.equal(usageReport(db,outsider.id).periods.at(-1).total,0);
  const page=await w.client.get(path);
  assert.equal(page.status,200);
  assert.match(page.body,/Consumo de Lúmina IA/);assert.match(page.body,/<strong>25<\/strong> respuestas de IA/);
  const columns=page.body.match(/<g transform="translate\(\d+ 0\)" data-date="[^"]+" data-phone="0" data-site="(\d+)"/g);
  assert.equal(columns.length,37);
  assert.equal(columns.filter(c=>c.endsWith('data-site="8"')).length,2);
  assert.match(page.body,/assistant-usage\.js\?v=[a-f0-9]{20}/);
  assert.doesNotMatch((await outsider.client.get(path)).body,/class="ai-trend"|assistant-usage\.js/);
  assert.doesNotMatch(page.body,/12025550101|fixture|2028-01-30|2028-03-01|chat web \$25|WhatsApp \$5/);
  noCharge(w);
});

test('Combinar · distingue el chat web del sitio y conserva los acuerdos privados de IA fuera del presupuesto',async t=>{
  const w=await ready(t);
  const message=async(client,location='/plans?kind=mix')=>{
    const page=await client.get(location);
    assert.equal(page.status,200);
    const row=page.body.match(/<div class="mix-channel">([\s\S]*?)<\/a><\/div>/)?.[1];
    assert.ok(row);
    assert.doesNotMatch(row,/data-mix-price|data-price-|type="checkbox"/);
    return row;
  };
  const first=await message(w.client);
  assert.match(first,/Comisión promocional de \$5 al mes.*sin contratar el plan Web/);
  assert.doesNotMatch(first,/\$25|sin cobro/);
  signed(w,'2027-02-15','AI');
  const previous=w.db.get('SELECT * FROM assistant_agreements');
  const future=await message(w.client);
  assert.match(future,/Continuidad confirmada/);
  assert.match(future,/WhatsApp · \$5 al mes/);
  assert.match(future,/href="\/plans\/assistant"/);
  assert.doesNotMatch(future,/Sin cobro por ahora|WhatsApp \+ chat web/);
  for(const row of [await message(w.admin),await message(w.session(),'/')]){
    assert.doesNotMatch(row,/Continuidad confirmada|WhatsApp · \$5 al mes|Plan activo/);
  }
  w.time('2027-02-15');
  const active=await message(w.client);
  assert.match(active,/Plan activo/);assert.match(active,/Fuera de este presupuesto/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  assert.deepEqual(w.db.get('SELECT * FROM assistant_agreements'),previous);
  assert.equal(countTerms(w),0);
});

test('Mis servicios · la baja de IA respeta el mes gratis y al terminar impide responder por ambos canales',async t=>{
  const w=await ready(t);
  previousPermission(w,'AI');previousPermission(w,'AI_WEB');
  const owner=w.db.get("SELECT id FROM accounts WHERE kind='OWNER' AND company_id=?",w.id);
  w.db.run("INSERT INTO assistant_trials VALUES(?,?,'2027-01-15','2027-02-16')",w.id,owner.id);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal((await useSite(w)).status,303);
  const review=await serviceReview(w.client,'ai');
  const embed=w.db.get('SELECT embed_id FROM assistant_web_sites').embed_id;
  const terms=w.db.all('SELECT * FROM assistant_channel_terms ORDER BY channel');
  assert.equal(review.data.until,w.state().endsBefore);
  assert.match(review.body,/Último día gratis/);
  assert.doesNotMatch(review.body,/\$5\b|\$25\b|por mensaje/);
  assert.equal((await w.client.post(review.path,review.data)).status,303);
  w.time('2027-02-15');
  assert.ok(w.state().whatsapp&&w.state().web);
  w.time(review.data.until);
  assert.ok(w.state().paused&&!w.state().whatsapp&&!w.state().web);
  assert.equal((await w.client.get(web)).status,423);
  assert.equal((await w.toggle('on')).status,423);
  assert.equal((await fetch(w.origin+'/chat/'+embed,{headers:{referer:site.origin+'/'}})).status,404);
  const tasks=async()=>{
    const response=await w.client.get('/actions');
    assert.equal(response.status,200);
    return new Set([...response.body.matchAll(/data-task="([^"]+)"/g)].map(row=>row[1]));
  };
  const pausedOffers=(await w.client.get('/plans?kind=mix')).body;
  for(const panel of [pausedOffers.match(/data-plan="AI"([\s\S]*?)<\/article>/)?.[1],
    pausedOffers.match(/<div class="mix-channel">([\s\S]*?)<\/a><\/div>/)?.[1]]){
    assert.match(panel,/href="\/services\/manage\/ai"[^>]*>Revisar pausa/);
    assert.doesNotMatch(panel,/href="\/assistant[?/]/);
  }
  const hidden=await tasks();
  for(const key of ['assistant','assistant-web','assistant-sheet','whatsapp-team','assistant-return','booking-test'])
    assert.ok(!hidden.has(key),key+' no debe llevar a un servicio desactivado');
  for(const key of ['reopen-ai','end-service','assistant-plan','bookings'])
    assert.ok(hidden.has(key),key+' debe seguir disponible');
  const guide=await w.client.get('/help');
  assert.match(guide.body,/¿Cómo vuelvo a abrir Lúmina IA/);
  assert.match(guide.body,/href="\/services\/manage\/ai"/);
  assert.equal((await w.client.get('/bookings')).status,200);
  assert.equal((await w.client.get(path)).status,200);
  const resume=await serviceReview(w.client,'ai','resume');
  assert.equal((await w.client.post(resume.path,resume.data)).status,303);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,0);
  assert.deepEqual(w.db.all('SELECT * FROM assistant_channel_terms ORDER BY channel'),terms);
  const open=await tasks();
  assert.ok(open.has('assistant')&&open.has('assistant-web')&&!open.has('reopen-ai'));
  assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,0);
  closeServicePeriods(w.db,'2028-10-01');
  noCharge(w);
});

test('Mis servicios · la baja del chat web sin tarifa es inmediata y conserva la instalación',async t=>{
  const w=await ready(t);
  previousPermission(w,'AI_WEB');
  assert.equal((await useSite(w)).status,303);
  const before=w.db.get('SELECT * FROM assistant_web_sites');
  const review=await serviceReview(w.client,'ai');
  assert.equal(review.data.until,'2027-01-15');
  assert.match(review.body,/Sin cobro por ahora/);
  assert.equal((await w.client.post(review.path,review.data)).status,303);
  assert.equal((await w.client.get('/assistant')).status,423);
  const after=w.db.get('SELECT * FROM assistant_web_sites');
  assert.equal(after.enabled,0);
  assert.equal(after.embed_id,before.embed_id);
  assert.equal(after.version,before.version+1);
  assert.equal((await w.client.post(web,{...site,version:String(after.version)})).status,423);
  noCharge(w);
});

test('Mis servicios · el combo anterior de IA mantiene el cargo ya contratado y su corte de febrero',async t=>{
  const w=await ready(t,'2028-01-31');
  signed(w,'2028-01-31','AI_WEB',2500);
  assert.equal((await w.client.post(web,site)).status,303);
  assert.equal((await w.toggle('on')).status,303);
  const decision=await serviceReview(w.client,'ai');
  assert.equal(decision.data.until,'2028-02-29');
  assert.match(decision.body,/\$25,00 al mes/);
  assert.match(decision.body,/Se factura el<\/dt><dd><time datetime="2028-02-29">/);
  assert.equal((await w.client.post(decision.path,decision.data)).status,303);
  w.time('2028-02-28');
  assert.ok(w.state().whatsapp&&w.state().web);
  w.time('2028-02-29');
  closeServicePeriods(w.db);closeServicePeriods(w.db,'2029-02-28');
  assert.deepEqual(w.db.all('SELECT amount_minor FROM assistant_charges').map(row=>row.amount_minor),[2500]);
  assert.ok(w.state().paused&&!w.state().whatsapp&&!w.state().web);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal(w.db.get('SELECT enabled FROM assistant_web_sites').enabled,0);
});

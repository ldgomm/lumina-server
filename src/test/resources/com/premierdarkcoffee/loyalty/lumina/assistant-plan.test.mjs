import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {agency,owner,portal,planConsent,colleague,documentFor} from './helpers.mjs';
import {assistantPlan,assistantCut} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/assistant-plan.mjs';
import {closeServicePeriods,syncServiceRates} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/service-charges.mjs';
import {ingest} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/messages.mjs';

const at=day=>Date.parse(day+'T16:30:00Z');
const path='/plans/assistant',web='/assistant/web';
const site={origin:'https://taller.example.test',version:'0',action:'enable'};
async function ready(t,day='2027-01-15'){
  t.mock.timers.enable({apis:['Date'],now:at(day)});
  const world=await portal(t,undefined,{}, {assistant:{aiReady:true,metaReady:true}});
  const {db}=world,admin=await agency(world);
  const {id,client}=await owner(world,'El Café de la Esquina','whatsapp-plan');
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

test('Lúmina IA figura en suscripciones por $5 y el combo por $25, sin iniciar la prueba en visitas, registro o revisión',async t=>{
  const w=await ready(t);
  for(const client of [w.client,w.admin,w.session()]){
    const page=await client.get(client.cookie?'/plans':'/');
    assert.equal(page.status,200);
    const card=page.body.match(/data-cycle="1"[\s\S]*?data-plan="AI"([\s\S]*?)<\/article>/)?.[1];
    assert.match(card,/Primer mes gratis[\s\S]+Lúmina IA[\s\S]+<strong>\$5<\/strong>[\s\S]+WhatsApp \+ chat web · \$25 al mes en total/);
    assert.doesNotMatch(page.body,/WhatsApp \$10 al mes/);
    if(client===w.admin)assert.match(card,/href="\/admin\/assistant"/);
    else if(client===w.client)assert.match(card,/href="\/assistant\?offer=AI"/);
    else assert.match(card,/href="\/register\?service=AI"/);
  }
  for(const p of [path,web,'/services','/plans?kind=mix','/assistant'])assert.equal((await w.client.get(p)).status,200,p);
  assert.deepEqual(await planConsent(w.client),{});
  assert.equal(w.state().available,true);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,0);
  w.db.run('INSERT INTO assistant_prior_access(company_id) VALUES(?)',w.id);
  const prior=(await w.client.get('/plans')).body.match(/data-plan="AI"([\s\S]*?)<\/article>/)?.[1];
  assert.match(prior,/Acceso anterior[\s\S]+Se mantienen las condiciones[\s\S]+Configurar chat web/);
  assert.doesNotMatch(prior,/\$5|\$25|Primer mes gratis|Ver combo/);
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
  assert.equal((await w.toggle('on')).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM wallet_trials').n,0);
});
test('el dueño acepta una sola vez, con CSRF y una cotización de su negocio vigente, incluso si reintenta',async t=>{
  const w=await ready(t);await w.legacyTrial();
  const form=await planConsent(w.client);assert.ok(form.fingerprint);
  assert.equal((await w.admin.get(path)).status,403);
  assert.equal((await w.admin.post(path,form)).status,403);
  const outsider=await owner(w,'Otros Servicios','otro-plan');
  assert.equal((await outsider.client.post(path,form)).status,409);
  const member=await colleague(w,w.client,{name:'Lucía',document:documentFor('ai-analista'),'AI.VIEW':'yes'});
  assert.equal((await member.session.get(path)).status,403);
  assert.equal((await member.session.post(path,form)).status,403);
  assert.equal((await w.client.post(path,{...form,_csrf:'bad'})).status,403);
  assert.equal((await w.client.post(path,{...form,consent:''})).status,400);
  assert.equal((await w.client.post(path,{...form,fingerprint:'invalid'})).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,0);
  w.time('2027-01-16');
  assert.equal((await w.client.post(path,form)).status,409);
  const correct=await planConsent(w.client);
  for(let i=0;i<2;i++)assert.equal((await w.client.post(path,{...correct,rate_minor:'1',offer:'AI_WEB'})).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  const row=w.db.get('SELECT * FROM assistant_agreements');
  assert.equal(row.rate_minor,500);assert.equal(row.offer,'AI');assert.equal(row.starts_on,'2027-02-15');
  assert.equal(w.state().scheduled,true);
  const calendar=await w.client.get('/services/calendar.ics');
  assert.equal(calendar.status,200);assert.match(calendar.body,/DTSTART;VALUE=DATE:20270315/);
  assert.match(calendar.body,/Lúmina IA · WhatsApp/);assert.doesNotMatch(calendar.body,/1202555|fixture/);
  assert.match((await w.client.get('/services')).body,/Lúmina IA · WhatsApp/);
  assert.match((await w.client.get('/billing')).body,/Lúmina IA · WhatsApp/);
  assert.equal((await w.client.post(web,{...site,...correct})).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_sites').n,0);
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
  const form=await planConsent(w.client);
  assert.equal((await w.client.post(path,form)).status,303);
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
  assert.equal((await w.client.post(path,form)).status,303);
  assert.equal(w.state().agreement,null);
});
test('el chat web requiere consentimiento propio, cobra el total de $25 y conserva el ancla tras febrero',async t=>{
  const w=await ready(t,'2028-01-31');
  const form=await planConsent(w.client,web);
  assert.ok(form.fingerprint);
  assert.equal((await w.client.post(web,site)).status,400);
  assert.equal((await w.client.post(web,{...site,...form,consent:'no'})).status,400);
  assert.equal((await w.client.post(web,{...site,...form,origin:'https://bad.example/invalid'})).status,400);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,0);
  assert.equal((await w.client.post(web,{...site,...form})).status,303);
  assert.equal(w.state().web,true);assert.equal(w.state().whatsapp,true);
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
  assert.equal((await w.client.post(path,await planConsent(w.client))).status,303);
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
    db.exec(ext('assistant-plans'));
    assert.deepEqual(db.prepare('SELECT company_id FROM assistant_prior_access ORDER BY company_id').all().map(v=>v.company_id),['old','paused','web']);
    db.exec("INSERT INTO audit VALUES(3,'late','AI','SERVICE','AI','RESPUESTAS_ACTIVADAS','2026-12-02')");
    assert.equal(db.prepare("SELECT count(*) n FROM assistant_prior_access WHERE company_id='late'").get().n,1);
    for(const table of ['assistant_trials','assistant_agreements','assistant_charges'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
    assert.equal(db.prepare("SELECT enabled_since FROM assistant_profiles WHERE company_id='old'").get().enabled_since,1);
  }finally{db.close()}
});

test('planes IA · cambiar de prueba a combo exige revisar el fin de la prueba y no suma cuotas',async t=>{
  const w=await ready(t);
  const old=await planConsent(w.client,web);
  assert.equal((await w.legacyTrial()).status,303);
  const basic=await planConsent(w.client);
  const changed=await w.client.post(web,{...site,...old});
  assert.equal(changed.status,409);
  assert.match(changed.body,/role="alert"[^>]*>Cambiaron las condiciones/);
  assert.match(changed.body,/Al activar el combo termina hoy tu prueba de WhatsApp/);
  assert.match(changed.body,/name="origin"[^>]*value="https:\/\/taller.example.test"/);
  assert.doesNotMatch(changed.body,/name="consent"[^>]*checked/);
  assert.equal(w.state().web,false);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_sites').n,0);
  const invalid=await w.client.post(web,{...site,...old,origin:'https://invalid.example/secret?token=private-url-token'});
  assert.equal(invalid.status,400);
  assert.doesNotMatch(invalid.body,/private-url-token/);
  const reviewed=await planConsent(w.client,web);
  assert.equal((await w.client.post(web,{...site,...reviewed})).status,303);
  assert.equal((await w.client.post(path,basic)).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  assert.equal(w.state().agreement.rate_minor,2500);
  assert.ok(w.state().web&&!w.state().free);
  assert.ok(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since);
  closeServicePeriods(w.db,'2027-02-15');
  assert.deepEqual(w.db.all('SELECT amount_minor FROM assistant_charges').map(row=>row.amount_minor),[2500]);
});

test('planes IA · al cambiar la fecha vuelve a mostrar la oferta sin aceptar y conserva la pausa al contratar',async t=>{
  const w=await ready(t);
  await w.legacyTrial();
  const before=await planConsent(w.client);
  w.time('2027-02-15');
  assert.doesNotMatch((await w.client.get('/assistant')).body,/Pausar respuestas|Abrir chat de WhatsApp/);
  const reply=await w.client.post(path,before);
  assert.equal(reply.status,409);
  assert.match(reply.body,/role="alert"[^>]*>Cambiaron las condiciones/);
  assert.doesNotMatch(reply.body,/name="consent"[^>]*checked/);
  assert.match(reply.body,/Primer cargo<\/dt>[^]*datetime="2027-03-15"/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,0);
  const form=await planConsent(w.client);
  assert.equal((await w.client.post(path,form)).status,303);
  assert.equal(w.state().whatsapp,true);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,1);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
});

test('planes IA · recontratar el combo tras el corte cierra sesiones anteriores aunque no haya pasado el proceso de pausa',async t=>{
  const w=await ready(t);
  const first=await planConsent(w.client,web);
  assert.equal((await w.client.post(web,{...site,...first})).status,303);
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
});

test('contratar WhatsApp exige el consentimiento vigente, programa un único plan de $5 y solo factura después del mes de pago',async t=>{
  const w=await ready(t,'2027-01-30');
  const trial=async()=>planConsent(w.client,'/assistant');
  const quote=await trial();
  assert.ok(quote.fingerprint);
  const opening=(await w.client.get('/assistant')).body;
  assert.match(opening,/Primer mes gratis[\s\S]*Hoy pagas \$0/);
  assert.match(opening,/Gratis hasta[\s\S]*datetime="2027-02-28"/);
  assert.match(opening,/Inicio automático del plan de pago[\s\S]*\$5 al mes[\s\S]*datetime="2027-03-01"/);
  assert.match(opening,/Primer cargo[\s\S]*datetime="2027-04-01"/);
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
  const agreement=w.state().agreement;
  assert.equal(agreement.id,form.plan_key);
  assert.equal(agreement.owner_id,w.db.get('SELECT owner_id FROM assistant_trials').owner_id);
  assert.equal(agreement.offer,'AI');
  assert.equal(agreement.rate_minor,500);
  assert.equal(agreement.starts_on,'2027-03-01');
  assert.equal(w.db.get('SELECT ends_before FROM assistant_trials').ends_before,agreement.starts_on);
  assert.match(agreement.terms,/Hoy pagas \$0.+términos de uso y cobro.+automática.+\$5 al mes/);
  assert.match(agreement.terms,/Puedes cancelar la continuidad sin cargo/);
  assert.equal(w.state().free,true);
  assert.equal(w.state().scheduled,true);
  assert.equal((await w.toggle('off')).status,303);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_trials').n,1);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  for(const day of ['2027-02-27','2027-02-28','2027-03-01','2027-03-31']){
    w.time(day);closeServicePeriods(w.db);
    assert.equal(w.state().free,day<'2027-03-01');
    assert.equal(w.state().whatsapp,true);
    assert.ok(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since);
    assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  }
  w.time('2027-04-01');closeServicePeriods(w.db);closeServicePeriods(w.db);
  assert.deepEqual(w.db.all('SELECT service_from,due_on,amount_minor FROM assistant_charges')
    .map(c=>[c.service_from,c.due_on,c.amount_minor]),[['2027-03-01','2027-04-01',500]]);
});

test('el dueño conserva el mes gratis si cancela y se invalida una oferta de combo anterior',async t=>{
  const w=await ready(t);
  const quote=await planConsent(w.client,'/assistant');
  assert.equal((await w.toggle('on',quote)).status,303);
  const combo=await planConsent(w.client,web);
  assert.ok(combo.fingerprint);
  assert.match((await w.client.get(web)).body,/Se cancela el plan de \$5[\s\S]+Acepto sustituir el plan pendiente por el combo/);
  assert.equal((await w.client.post(web,{...site,...combo,consent:'no'})).status,400);
  assert.equal(w.state().agreement.id,quote.plan_key);
  const stop={plan_key:quote.plan_key,confirm:'yes',end:'2027-02-16'};
  assert.equal((await w.client.post(path+'/stop',stop)).status,303);
  assert.equal(w.state().agreement,null);
  assert.equal(w.state().free,true);
  assert.equal((await w.client.post(web,{...site,...combo})).status,409);
  assert.equal((await w.toggle('off')).status,303);
  assert.equal((await w.toggle('on')).status,303);
  assert.equal(w.state().agreement,null);
  w.time('2027-02-15');assert.equal(w.state().free,true);
  w.time('2027-02-16');closeServicePeriods(w.db);closeServicePeriods(w.db,'2027-03-15');
  assert.equal(w.state().whatsapp,false);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
});

test('el combo aceptado durante la prueba reemplaza el automático, conserva el historial y factura solo $25',async t=>{
  const w=await ready(t);
  const start=await planConsent(w.client,'/assistant');
  assert.equal((await w.toggle('on',start)).status,303);
  const combo=await planConsent(w.client,web);
  assert.equal((await w.client.post(web,{...site,...combo,origin:'http://wrong.test'})).status,400);
  assert.equal(w.state().agreement.id,start.plan_key);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_sites').n,0);
  assert.equal((await w.client.post(web,{...site,...combo,rate_minor:'500'})).status,303);
  const all=w.db.all('SELECT * FROM assistant_agreements');
  assert.equal(all.length,2);
  const replaced=all.find(a=>a.id===start.plan_key);
  assert.equal(replaced.stops_before,replaced.starts_on);
  assert.equal(w.state().agreement.id,combo.plan_key);
  assert.match(w.state().agreement.terms,/Acepto sustituir el plan pendiente/);
  const current=(await w.client.get('/plans')).body.match(/data-plan="AI"([\s\S]*?)<\/article>/)?.[1];
  assert.match(current,/<strong>\$25<\/strong>[\s\S]*Chat web incluido[\s\S]*href="\/assistant\/web"/);
  assert.doesNotMatch(current,/\$5|Primer mes gratis|Ver combo/);
  assert.equal(w.state().agreement.rate_minor,2500);
  assert.equal(w.state().web,true);
  assert.equal(w.state().free,false);
  assert.equal((await w.client.post(web,{...site,...combo})).status,409);
  w.time('2027-03-15');
  closeServicePeriods(w.db);closeServicePeriods(w.db);
  const bills=w.db.all('SELECT agreement_id,amount_minor FROM assistant_charges ORDER BY due_on');
  assert.deepEqual(bills.map(b=>[b.agreement_id,b.amount_minor]),[[combo.plan_key,2500],[combo.plan_key,2500]]);
});

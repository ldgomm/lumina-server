import assert from 'node:assert/strict';
import {test} from 'node:test';
import {priorWalletTrial,agency,owner,colleague,portal,teamRevision,documentFor,password} from './helpers.mjs';
import {uuid} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,readdirSync,statSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDatabase} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/database.mjs';
import {fakeLoyalty} from './loyalty-fixture.mjs';
test('migración v5 conserva los vínculos Wallet, realiza respaldo privado y puede abrirse de nuevo',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bf-migration-')),path=join(dir,'agency.sqlite');
 try{let raw=new DatabaseSync(path);for(const file of ['schema.sql','migrations/002_unified.sql','migrations/003_onboarding.sql','migrations/004_packages.sql','migrations/005_request_contact.sql'])raw.exec(readFileSync(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/'+file,import.meta.url),'utf8'));
 raw.exec('PRAGMA user_version=5');const id=uuid(),tenant=uuid();raw.prepare('INSERT INTO companies(id,name,registration_key,document_hint,phone,created_at,loyalty_tenant) VALUES(?,?,?,?,?,?,?)').run(id,'Sin alterar','private','1234','0990000000','2026-10-01',tenant);const before=raw.prepare('SELECT * FROM companies').get();raw.close();
 let db=openDatabase(path);assert.deepEqual(db.get('SELECT * FROM companies'),Object.assign(Object.create(null),before,{category:'',ruc:null}));assert.equal(db.get('PRAGMA user_version').user_version,12);db.close();
 const files=readdirSync(join(dir,'migrations'));assert.equal(files.length,1);const backup=join(dir,'migrations',files[0]);assert.equal(statSync(backup).mode&0o777,0o600);raw=new DatabaseSync(backup,{readOnly:true});assert.equal(raw.prepare('PRAGMA user_version').get().user_version,5);raw.close();
 db=openDatabase(path);assert.deepEqual(db.get('SELECT * FROM companies'),Object.assign(Object.create(null),before,{category:'',ruc:null}));assert.equal(db.get('SELECT count(*) n FROM seasonal_offers').n,0);db.close();assert.equal(readdirSync(join(dir,'migrations')).length,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Wallet permite publicar solamente al dueño y al editor autorizado, y revoca el acceso inmediatamente',async t=>{
 const l=await fakeLoyalty(t),w=await portal(t,l.origin,{platformToken:l.platformToken}),admin=await agency(w),business=await owner(w,'Campaña del negocio','1');
 const editor=await colleague(w,business.client,{name:'Editor',document:'1743990283','WALLET.VIEW':'yes','WALLET_PROGRAMS.VIEW':'yes','WALLET_PROGRAMS.EDIT':'yes'});
 const reader=await colleague(w,business.client,{name:'Consulta',document:'1734948027','WALLET.VIEW':'yes','WALLET_PROGRAMS.VIEW':'yes'});
 const endpoint='/wallet-api/api/staff/promotion-setups',payload={program:{name:'Promoción',kind:'POINTS'},rewardName:'Premio',rewardCost:3},opts={json:true,headers:{'Idempotency-Key':uuid()}};
 const retired={...payload,program:{...payload.program,blackFridayYear:2026}};
 assert.equal((await business.client.post(endpoint,retired,opts)).status,409);
 assert.equal((await editor.session.post(endpoint,retired,opts)).status,409);
 assert.equal((await reader.session.post(endpoint,retired,opts)).status,403);
 const own=await business.client.post(endpoint,payload,opts),edited=await editor.session.post(endpoint,payload,opts);assert.equal(own.status,200);assert.equal(edited.status,200);assert.equal(JSON.parse(own.body).company,JSON.parse(edited.body).company);
 const before=l.calls.filter(c=>c.path==='/api/staff/promotion-setups').length;
 const impactEndpoint='/wallet-api/api/staff/rewards/'+JSON.parse(own.body).rewardId+'/impact';
 const review={expectedVersion:1,cost:6};
 for(const session of [business.client,editor.session]){
   const result=await session.post(impactEndpoint,review,{json:true});
   assert.equal(result.status,200);
   assert.deepEqual(JSON.parse(result.body),{impact:'review-6',eligibleCustomers:2,redemptions:'3',atRisk:1,reserved:0});
 }
 for(const session of [reader.session,admin])assert.equal((await session.post(impactEndpoint,review,opts)).status,403);
 assert.equal((await business.client.post(impactEndpoint.replace('/wallet-api/','/management-api/'),review,opts)).status,403);
 assert.equal((await editor.session.get(impactEndpoint)).status,403);
 assert.equal((await reader.session.post(endpoint,payload,opts)).status,403);assert.equal((await admin.post(endpoint,payload,opts)).status,403);
 await business.client.post('/team/'+editor.id+'/permissions',{revision:teamRevision(w,editor.id),'WALLET.VIEW':'yes','WALLET_PROGRAMS.VIEW':'yes'});
 assert.equal((await editor.session.post(impactEndpoint,review,opts)).status,403);
 assert.equal(l.calls.filter(c=>c.path.endsWith('/impact')).length,2);
 assert.equal((await editor.session.post(endpoint,payload,opts)).status,403);assert.equal(l.calls.filter(c=>c.path==='/api/staff/promotion-setups').length,before);
});


const retiredPath='/plans/black-friday';
const noSeason=/viernes negro|black-friday|wallet-(campaigns|season)\.js/i;
const trialHeading=/Tu primer mes de Wallet es gratis/;
function clock(t,day='2026-11-20') {
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T17:00:00Z')});
}
async function fresh(t,day='2028-03-10') {
  clock(t,day);
  const native=await fakeLoyalty(t),world=await portal(t,native.origin,{platformToken:native.platformToken});
  const admin=await agency(world),client=world.session(),document=documentFor('trial business');
  const data={company:'Taller nuevo',category:'CAFE',name:'Dueña',document,ruc:document+'001',phone:'0991234567',password,consent:'yes'};
  const register=async(service='')=>{
    const result=await client.post('/register',{...data,service});
    assert.equal(result.status,303);
    await client.get(result.location);
    return result.location;
  };
  return {...world,native,client,register,admin};
}
async function trading(t) {
  clock(t);
  const w=await portal(t),admin=await agency(w),business=await owner(w,'Taller de prueba','2');
  await admin.post('/agency/businesses/verify?company='+business.id);
  async function plan(name,price,term='ONE_OFF') {
    const res=await admin.post('/plans',{name,term,price,PHOTO:'1',wallet:'NONE'});
    assert.equal(res.status,303,res.body);
    return w.db.get('SELECT id FROM plans WHERE name=?',name).id;
  }
  async function order(planId) {
    const res=await business.client.post('/plans/request',{key:uuid(),['qty_'+planId]:'1',phone:'0991234567'});
    assert.equal(res.status,303,res.body);
    return res.location;
  }
  async function quote(path) {
    const line=w.db.get('SELECT id FROM package_order_lines WHERE order_id=?',path.split('/').pop());
    return admin.post('/agency'+path+'/quote?company='+business.id,{revision:'1',terms:'Entrega del servicio acordado.',
      ['price_'+line.id]:'15',['start_'+line.id]:'2026-11-22',['end_'+line.id]:'2026-11-30'});
  }
  return {...w,...business,admin,plan,order,quote};
}
// Emulate rows written by a previous release. Never infer their identity from a plan name.
function markHistorical(w,base,offer) {
  w.db.run('DROP TRIGGER seasonal_offers_closed');
  w.db.run('DELETE FROM lumina_extensions WHERE name=?','retired-offers');
  w.db.run('INSERT INTO seasonal_offers VALUES(?,?,?,?,?,?,?,?,?)',offer,base,2026,'2026-11-01','2026-12-01',2000,'GOLD','Precio acordado por el cliente.',uuid());
}
test('portada muestra el mes gratis junto a los videos en diciembre y después de la promoción',async t=>{
  const w=await fresh(t,'2026-12-01');
  for(const day of ['2026-12-01','2027-02-10','2028-11-26']) {
    t.mock.timers.setTime(Date.parse(day+'T17:00:00Z'));
    const page=await w.session().get('/');
    assert.equal(page.status,200);assert.match(page.body,/<a class="hero-secondary" href="#loyalty">Wallet · Primer mes gratis/);
    assert.match(page.body,/href="\/register\?service=WALLET">Probar Wallet gratis/);assert.doesNotMatch(page.body,noSeason);
    assert.ok(page.body.includes('$10 por video'));assert.doesNotMatch(page.body,/videos de diciembre/i);
  }
});
test('la portada conduce al registro y preselecciona Wallet sin activar la prueba',async t=>{
  const w=await fresh(t);
  assert.match((await w.client.get('/register?service=WALLET')).body,/type="hidden" name="service" value="WALLET"/);
  assert.equal(await w.register('WALLET'),'/welcome?service=WALLET');
  assert.match((await w.client.get('/welcome?service=WALLET')).body,/value="WALLET" checked/);
  assert.equal(w.db.get('SELECT count(*) n FROM wallet_trials').n,0);
});
test('se conserva la elección de Wallet al corregir un registro y se ignora un valor desconocido',async t=>{
  const w=await fresh(t);
  const invalid=await w.client.post('/register',{service:'WALLET'});
  assert.equal(invalid.status,400);assert.match(invalid.body,/type="hidden" name="service" value="WALLET"/);
  assert.equal(await w.register('UNKNOWN'),'/welcome');
  const page=await w.client.get('/welcome');assert.match(page.body,/value="LATER" checked/);assert.doesNotMatch(page.body,/value="WALLET" checked/);
});
test('negocio sin servicios ve la prueba en inicio, servicios, catálogo y contratación',async t=>{
  const w=await fresh(t);await w.register();await w.client.post('/welcome',{service:'LATER'});
  for(const path of ['/home','/services','/plans','/plans/wallet']){
    const page=await w.client.get(path);assert.equal(page.status,200);assert.match(page.body,trialHeading);
    assert.match(page.body,path==='/plans/wallet'?/Elige un plan para iniciar tu mes gratis/:/href="\/plans\/wallet"[^>]*>Probar Wallet gratis/);
  }
  assert.equal(w.db.get('SELECT count(*) n FROM wallet_trials').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM wallet_schedules').n,0);
});
test('el aviso activo muestra la misma fecha inclusive en el inicio, catálogo y todas las secciones Wallet',async t=>{
  const w=await fresh(t);await w.register();await w.client.post('/welcome',{service:'WALLET'});
  priorWalletTrial(w.db,w.db.get('SELECT id FROM companies').id);
  const chosen=await w.client.post('/plans/wallet/choice',{choice:'start',confirm:'yes'});
  assert.equal(chosen.status,303,chosen.body);
  for(const path of ['/home','/plans','/services','/plans/wallet','/wallet','/wallet?section=programs']){
    const page=await w.client.get(path);assert.equal(page.status,200,page.body);assert.match(page.body,/10 de abril de 2028/);
    assert.doesNotMatch(page.body,/>Probar Wallet gratis<|>Activar prueba gratuita</);
  }
  const company=w.db.get('SELECT id FROM companies').id;
  const admin=await w.admin.get('/admin/businesses/'+company+'?view=wallet');
  assert.equal(admin.status,200,admin.body);assert.match(admin.body,/10 de abril de 2028/);
  assert.deepEqual({...w.db.get('SELECT started_on,ends_before FROM wallet_trials')},{started_on:'2028-03-10',ends_before:'2028-04-11'});
});
test('una pausa conserva el último día gratis y distingue reanudar de empezar',async t=>{
  const w=await fresh(t);await w.register();await w.client.post('/welcome',{service:'WALLET'});
  priorWalletTrial(w.db,w.db.get('SELECT id FROM companies').id);
  await w.client.post('/plans/wallet/choice',{choice:'start',confirm:'yes'});
  await w.client.post('/plans/wallet/choice',{choice:'stop',confirm:'yes'});
  const home=await w.client.get('/home');assert.match(home.body,/Tu prueba de Wallet está en pausa/);assert.match(home.body,/10 de abril de 2028/);
  assert.match((await w.client.get('/plans/wallet')).body,/Reanudar mi prueba gratuita/);
  t.mock.timers.setTime(Date.parse('2028-04-11T15:00:00Z'));
  assert.equal((await w.client.post('/login',{document:documentFor('trial business'),password})).status,303);
  const after=await w.client.get('/home');assert.equal(after.status,200);assert.doesNotMatch(after.body,/class="trial-invitation"/);
  const wallet=await w.client.get('/plans/wallet');assert.equal(wallet.status,200);assert.doesNotMatch(wallet.body,/Reanudar mi prueba gratuita|Activar prueba gratuita/);
});
test('un negocio que ya pagó no recibe invitación a empezar otra prueba',async t=>{
  const w=await fresh(t);await w.register();await w.client.post('/welcome',{service:'LATER'});
  const id=w.db.get('SELECT id FROM companies').id;
  w.db.run('INSERT INTO wallet_choices(company_id,legacy_until) VALUES(?,?)',id,'2028-12-01');
  assert.doesNotMatch((await w.client.get('/home')).body,/class="trial-invitation"/);
  assert.doesNotMatch((await w.client.get('/services')).body,/>Probar Wallet gratis</);
});
test('la agencia ve la política permanente y el equipo no recibe una acción comercial',async t=>{
  const w=await trading(t);
  assert.match((await w.admin.get('/plans')).body,/Cada negocio empieza su prueba cuando activa Wallet por primera vez/);
  const staff=await colleague(w,w.client,{name:'Equipo',document:'1743990283','SOCIAL.VIEW':'yes'});
  const home=await staff.session.get('/home');assert.equal(home.status,200);assert.doesNotMatch(home.body,/class="trial-invitation"|Probar Wallet gratis/);
});
test('enlaces y formularios retirados responden 404 también desde una sesión antigua',async t=>{
  const w=await trading(t);
  for(const path of [retiredPath,'/planes/viernes-negro','/paquetes/viernes-negro','/agency/plans/black-friday?company='+w.id]){
    for(const client of [w.admin,w.client,w.session()]){
      assert.equal((await client.get(path)).status,404);
      assert.equal((await client.post(path,{confirm:'yes'})).status,404);
    }
  }
  assert.equal(w.db.get('SELECT count(*) n FROM seasonal_offers').n,0);
});
test('las pantallas y sus recursos ya no cargan la campaña retirada',async t=>{
  const w=await trading(t);
  for(const path of ['/home','/plans','/plans?view=agreements','/plans?view=orders','/requests/new?area=SOCIAL']){
    const page=await w.client.get(path);assert.equal(page.status,200);assert.doesNotMatch(page.body,noSeason);
  }
  for(const name of ['black-friday.js','black-friday.css','wallet-campaigns.js','wallet-season.js']){
    assert.equal((await w.session().get('/assets/'+name)).status,404);
  }
});
test('las ofertas anteriores se omiten incluso si están publicadas en noviembre',async t=>{
  const w=await trading(t),base=await w.plan('Plan habitual','20'),offer=await w.plan('Tarifa antigua','15');
  markHistorical(w,base,offer);
  for(const client of [w.admin,w.client]){
    const catalog=await client.get('/plans');
    assert.match(catalog.body,/Plan habitual/);assert.doesNotMatch(catalog.body,/Tarifa antigua/);
  }
  assert.doesNotMatch((await w.client.get('/requests/new?area=SOCIAL')).body,/Tarifa antigua/);
});
test('un identificador histórico no permite contratar la oferta ni usar la solicitud anterior',async t=>{
  const w=await trading(t),base=await w.plan('Base','20'),offer=await w.plan('Oferta retirada','15');
  markHistorical(w,base,offer);
  assert.equal((await w.client.post('/plans/request',{key:uuid(),['qty_'+offer]:'1'})).status,409);
  assert.equal((await w.client.post('/requests',{type:'PLAN',plan:offer,channel:'SOCIAL',service:'PHOTO',title:'Antigua',brief:''})).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM contracts').n,0);
});
test('una propuesta antigua sin aceptar ya no admite cotización ni aceptación',async t=>{
  const w=await trading(t),base=await w.plan('Base','20'),offer=await w.plan('Anterior','15');
  const pending=await w.order(offer),quoted=await w.order(offer);
  assert.equal((await w.quote(quoted)).status,303);markHistorical(w,base,offer);
  assert.equal((await w.quote(pending)).status,409);
  assert.equal((await w.client.post(quoted+'/accept',{revision:'2',confirm:'yes'})).status,409);
  assert.doesNotMatch((await w.client.get(quoted)).body,/action="[^"]*\/accept"/);
});
test('un pedido ya aceptado conserva precio y condiciones al activar la entrega',async t=>{
  const w=await trading(t),base=await w.plan('Base','20'),offer=await w.plan('Anterior','15');
  const path=await w.order(offer);assert.equal((await w.quote(path)).status,303);
  assert.equal((await w.client.post(path+'/accept',{revision:'2',confirm:'yes'})).status,303);
  markHistorical(w,base,offer);
  assert.equal((await w.admin.post('/agency'+path+'/activate?company='+w.id,{revision:'2'})).status,303);
  assert.equal(w.db.get('SELECT agreed_minor FROM contracts').agreed_minor,1500);
  assert.match((await w.client.get(path)).body,/Precio acordado por el cliente/);
});
test('al migrar se retiran sólo las ofertas identificadas y los borradores sin aceptar; reabrir es idempotente',async t=>{
  const w=await trading(t),base=await w.plan('Fotos','20'),offer=await w.plan('Otra tarifa','15');
  const pending=await w.order(offer),regular=await w.order(base),accepted=await w.order(offer);
  assert.equal((await w.quote(accepted)).status,303);assert.equal((await w.client.post(accepted+'/accept',{revision:'2',confirm:'yes'})).status,303);
  markHistorical(w,base,offer);
  const dir=mkdtempSync(join(tmpdir(),'retired-offers-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'agency.sqlite');w.db.run('VACUUM INTO ?',path);
  for(let i=0;i<2;i++){
    const db=openDatabase(path);
    try{
      const status=link=>db.get('SELECT status FROM package_orders WHERE id=?',link.split('/').pop()).status;
      assert.equal(status(pending),'CANCELLED');assert.equal(status(regular),'REQUESTED');assert.equal(status(accepted),'ACCEPTED');
      assert.equal(db.get('SELECT published FROM plans WHERE id=?',offer).published,0);
      assert.equal(db.get('SELECT published FROM plans WHERE id=?',base).published,1);
      assert.equal(db.get("SELECT count(*) n FROM audit WHERE action='OFERTA_RETIRADA'").n,1);
      assert.throws(()=>db.run('INSERT INTO seasonal_offers SELECT * FROM seasonal_offers'),/Oferta retirada/);
    }finally{db.close();}
  }
});
test('una renovación de un acuerdo histórico propone sólo la tarifa habitual',async t=>{
  const w=await trading(t),base=await w.plan('Base mensual','20','MONTHLY'),offer=await w.plan('Anterior','15','MONTHLY');
  const path=await w.order(offer);assert.equal((await w.quote(path)).status,303);
  assert.equal((await w.client.post(path+'/accept',{revision:'2',confirm:'yes'})).status,303);
  assert.equal((await w.admin.post('/agency'+path+'/activate?company='+w.id,{revision:'2'})).status,303);
  markHistorical(w,base,offer);t.mock.timers.setTime(Date.parse('2026-12-01T15:00:00Z'));
  assert.equal((await w.client.post('/login',{document:documentFor('negocio2@example.test'),password})).status,303);
  await w.client.get('/home');
  const id=w.db.get('SELECT id FROM contracts').id;
  assert.equal((await w.client.post('/plans/request',{key:uuid(),renewal:id})).status,303);
  const next=w.db.get('SELECT plan_id,unit_minor FROM package_order_lines WHERE renewal_of=?',id);
  assert.equal(next.plan_id,base);assert.equal(next.unit_minor,2000);
});

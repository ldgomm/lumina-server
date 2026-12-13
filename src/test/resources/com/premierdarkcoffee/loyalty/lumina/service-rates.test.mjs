import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { agency, colleague, documentFor, owner, portal } from './helpers.mjs';
import { calendarPrice, rates } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/rates.mjs';
import { closeServicePeriods, syncServiceRates } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/service-charges.mjs';

const noon=day=>Date.parse(day+'T17:00:00Z');
async function setup(t,day='2026-12-12') {
  t.mock.timers.enable({apis:['Date'],now:noon(day)});
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Papelería de prueba','s411');
  assert.equal((await admin.post('/agency/businesses/verify?company='+b.id)).status,303);
  return {...w,...b,admin};
}
async function review(w,query) {
  const page=await w.client.get('/plans/service?'+query);
  assert.equal(page.status,200);
  const data=Object.fromEntries([...page.body.matchAll(/name="(area|months|quantity|request_key|fingerprint)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  assert.ok(data.fingerprint&&data.request_key);
  return {...data,consent:'yes',brief:'Revisar la propuesta con nuestro equipo.'};
}
async function buy(w,query){
  const data=await review(w,query);
  const res=await w.client.post('/plans/service',data);
  assert.equal(res.status,303,res.body.match(/role="alert">([^<]+)/)?.[1]);
  assert.equal(res.location,'/requests/'+data.request_key);
  return data;
}
test('Web y Maps usan días reales, redondeo al centavo y corte el primer día',()=>{
  assert.deepEqual(calendarPrice('2026-12-12',1,2000),{start:'2026-12-12',end:'2027-01-01',through:'2026-12-31',days:20,total:31,cut:'2027-01-01',amount:1290});
  for(const [day,months,rate,amount] of [['2026-12-12',12,20000,1096],['2028-02-29',1,500,17],['2028-02-29',12,5000,4194],
    ['2027-01-01',12,20000,20000],['2027-01-31',1,2000,65],['2028-12-31',12,5000,14],['2027-02-01',1,500,500]])
    assert.equal(calendarPrice(day,months,rate).amount,amount,day);
  assert.throws(()=>calendarPrice('2027-02-29',1,2000));
  assert.throws(()=>calendarPrice('2027-02-01',2,2000));
});
test('el listado público informa sin reservar ni pedir datos, con ambas frecuencias y pagos únicos',async t=>{
  const w=await setup(t);
  for(const [client,path] of [[w.session(),'/'],[w.client,'/plans']]){
    const {body}=await client.get(path);
    for(const item of Object.values(rates)){
      assert.ok(body.includes(item.name));
      for(const cents of [item.monthly,item.yearly,item.unit].filter(Boolean))assert.ok(body.includes('<strong>$'+cents/100+'</strong>'));
    }
    assert.match(body,/12\.90 el 1 ene 2027/);assert.match(body,/10\.96 el 1 ene 2027/);
    assert.match(body,/Logos y tipografías/);assert.match(body,/Ahorras \$40 al año/);
  }
  assert.equal(w.db.get('SELECT count(*) n FROM service_agreements').n,0);
});
test('solo el dueño verificado puede aceptar, aunque otro negocio copie su formulario',async t=>{
  const w=await setup(t),form=await review(w,'area=MAPS&months=12');
  const team=await colleague(w,w.client,{name:'Contenidos',document:documentFor('411-maps'),'SOCIAL.VIEW':'yes'});
  assert.equal((await team.session.get('/plans/service?area=MAPS&months=12')).status,403);
  assert.equal((await team.session.post('/plans/service',form)).status,403);
  const second=await owner(w,'Otro negocio','s412');
  assert.equal((await second.client.post('/plans/service',form)).status,409);
  await w.admin.post('/agency/businesses/verify?company='+second.id);
  assert.equal((await second.client.post('/plans/service',form)).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM service_agreements').n,0);
});
test('precio vinculado al día de Ecuador, consentimiento y cantidad antes de activar el servicio',async t=>{
  const w=await setup(t);
  w.db.run("UPDATE sessions SET expires_at='2027-01-01T05:00:00.000Z'");
  w.db.run("DELETE FROM company_services WHERE company_id=? AND service='WEB'",w.id);
  const f=await review(w,'area=WEB&months=1');
  assert.equal((await w.client.post('/plans/service',{...f,consent:''})).status,400);
  assert.equal((await w.client.post('/plans/service',{...f,months:'12'})).status,409);
  assert.equal((await w.client.get('/plans/service?area=WEB&months=2')).status,400);
  assert.equal((await w.client.get('/plans/service?area=SOCIAL&quantity=0')).status,400);
  assert.equal((await w.client.get('/plans/service?area=WALLET&months=1')).status,400);
  t.mock.timers.setTime(Date.parse('2026-12-13T05:00:00Z'));
  assert.equal((await w.client.post('/plans/service',f)).status,409);
  assert.equal(w.db.get("SELECT count(*) n FROM company_services WHERE company_id=? AND service='WEB'",w.id).n,0);
  const data=await buy(w,'area=WEB&months=1');
  assert.equal((await w.client.get('/requests/'+data.request_key)).status,200);
});
test('doble envío y dos sesiones producen una suscripción y un solo cargo por mes',async t=>{
  const w=await setup(t);
  const other=await review(w,'area=WEB&months=12');
  const data=await buy(w,'area=WEB&months=1');
  assert.equal((await w.client.post('/plans/service',data)).status,303);
  assert.equal((await w.client.post('/plans/service',other)).status,409);
  assert.equal((await w.client.get('/plans/service?area=WEB&months=12')).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM requests').n,1);
  assert.match((await w.client.get('/plans?view=agreements')).body,/Detener renovación/);
  closeServicePeriods(w.db,'2026-12-31');
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
  for(let i=0;i<2;i++)closeServicePeriods(w.db,'2027-03-01');
  assert.deepEqual(w.db.all('SELECT * FROM service_charges ORDER BY due_on').map(r=>[r.amount_minor,r.due_on]),
    [[1290,'2027-01-01'],[2000,'2027-02-01'],[2000,'2027-03-01']]);
});
test('Maps anual cierra el 31 de diciembre y renueva por el año natural',async t=>{
  const w=await setup(t);
  await buy(w,'area=MAPS&months=12');
  closeServicePeriods(w.db,'2028-01-01');
  assert.deepEqual(w.db.all('SELECT * FROM service_charges ORDER BY due_on').map(r=>[r.amount_minor,r.due_on]),[[274,'2027-01-01'],[5000,'2028-01-01']]);
});
test('detener renovación conserva el último período y permite volver a contratar al terminarlo',async t=>{
  const w=await setup(t);
  const {request_key:id}=await buy(w,'area=WEB&months=1');
  assert.equal((await w.client.post('/plans/service/stop',{id,confirm:'yes',end:'2027-01-01'})).status,303);
  assert.equal((await w.client.get('/plans/service?area=WEB&months=1')).status,409);
  w.db.run("UPDATE sessions SET expires_at='2027-01-02T05:00:00.000Z'");
  t.mock.timers.setTime(noon('2027-01-01'));
  await buy(w,'area=WEB&months=12');
  closeServicePeriods(w.db,'2027-12-31');
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,1);
});
test('videos sin fecha de caducidad y marca se facturan por entrega una sola vez',async t=>{
  const w=await setup(t,'2030-08-04');
  const first=await buy(w,'area=SOCIAL&quantity=3');
  const design=await buy(w,'area=BRAND');
  assert.equal((await w.client.post('/plans/service',{...first,quantity:'4'})).status,409);
  assert.match(w.db.get('SELECT terms FROM quotes WHERE request_id=?',design.request_key).terms,/logos y tipografías/);
  closeServicePeriods(w.db,'2030-09-01');
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
  w.db.run("UPDATE requests SET status='DELIVERED' WHERE company_id=?",w.id);
  closeServicePeriods(w.db,'2030-09-01');closeServicePeriods(w.db,'2032-01-01');
  assert.deepEqual(w.db.all('SELECT amount_minor FROM service_charges ORDER BY amount_minor').map(x=>x.amount_minor),[3000,5000]);
});
test('una respuesta perdida de facturación reintenta la misma clave sin duplicar la factura',async t=>{
  const w=await setup(t),tenant=randomUUID(),invoice=randomUUID(),calls=[];
  await buy(w,'area=MAPS&months=1');
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,w.id);
  const wallets={ensureBillingAccount:async id=>w.db.get('SELECT * FROM companies WHERE id=?',id),
    controlRemote:async (destination,operation,opts)=>{calls.push([destination,operation,opts]);if(calls.length===1)throw Error('timeout');return {id:invoice};}};
  t.mock.timers.setTime(noon('2027-01-01'));
  await syncServiceRates(w.db,wallets);
  t.mock.timers.setTime(noon('2027-01-01')+60000);
  await syncServiceRates(w.db,wallets);await syncServiceRates(w.db,wallets);
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);
  assert.equal(calls[0][2].body.amountMinor,323);
  assert.equal(w.db.get('SELECT invoice_id FROM service_charges').invoice_id,invoice);
});

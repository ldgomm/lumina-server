import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { serviceReview, agency, colleague, documentFor, owner, portal, password } from './helpers.mjs';
import { calendarPrice, rates, activePeriod } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/rates.mjs';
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
  const management=(await w.client.get('/plans?view=agreements')).body;
  assert.match(management,/Detener renovación/);
  assert.match(management,/href="\/services\/manage\/web"/);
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

async function combined(w,query='cycle=1&web=yes&maps=yes&brand=yes&videos=3'){
  const page=await w.client.get('/plans/combine?'+query);
  assert.equal(page.status,200);
  const data=Object.fromEntries([...page.body.matchAll(/name="(pick|selection_key|version)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  assert.ok(data.pick&&data.selection_key&&data.version);
  return {body:page.body,form:{...data,consent:'yes',brief_WEB:'Menú del negocio.'}};
}
test('el saldo del período en curso no baja al consultar el contrato más tarde',async t=>{
  const w=await setup(t);
  await buy(w,'area=WEB&months=1');
  w.db.run("UPDATE sessions SET expires_at='2028-01-01T00:00:00.000Z'");
  t.mock.timers.setTime(noon('2026-12-29'));
  for(const path of ['/plans?view=agreements','/billing']){
    const page=await w.client.get(path);
    assert.equal(page.status,200);
    // The compact statement uses the same es-EC formatting as its balance.
    const expected=path==='/billing'?'$12,90':'$12.90';
    assert.ok(page.body.includes('<strong>'+expected+'</strong>'),path);
    assert.doesNotMatch(page.body,/<strong>\$1[.,]94<\/strong>/);
  }
  const row=w.db.get("SELECT * FROM service_agreements WHERE area='WEB'");
  assert.equal(activePeriod(row,'2027-02-26').amount,2000);
  assert.equal(activePeriod({...row,months:12,rate_minor:20000},'2028-02-29').total,366);
  assert.equal(activePeriod({...row,stops_before:'2027-01-01'},'2027-01-01'),null);
});
test('Combinar separa el primer período, la renovación y el pago por entrega sin incluir Wallet',async t=>{
  const w=await setup(t),{form,body}=await combined(w);
  assert.equal(form.pick,'1-111-3');
  assert.match(body,/data-mix-coverage>Del 12 dic 2026 al 31 dic 2026</);
  assert.ok(body.includes('Desde el 1 feb 2027')&&body.includes('renovación automática mensual'));
  assert.ok(body.includes('data-mix-first>$16.13')&&body.includes('data-mix-full>$25')&&body.includes('data-mix-once>$80'));
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,0);
  const res=await w.client.post('/plans/combine',{...form,amount:'1',rate:'1'});
  assert.equal(res.status,303);
  assert.equal(res.location,'/plans?view=agreements#service-payments');
  const rows=w.db.all('SELECT * FROM service_agreements ORDER BY area');
  assert.deepEqual(rows.map(r=>[r.area,r.units,r.rate_minor,r.months]),[['BRAND',1,5000,0],['MAPS',1,500,1],['SOCIAL',3,1000,0],['WEB',1,2000,1]]);
  const summary=await w.client.get(res.location.split('#')[0]);
  assert.ok(summary.body.includes('<strong>$16.13</strong>')&&summary.body.includes('<strong>$80</strong>'));
  for(const row of rows)assert.ok(summary.body.includes('id="rate-'+row.id+'"'));
  closeServicePeriods(w.db,'2027-02-01');
  assert.deepEqual(w.db.all('SELECT due_on,sum(amount_minor) AS cents FROM service_charges GROUP BY due_on ORDER BY due_on')
    .map(r=>[r.due_on,r.cents]),[['2027-01-01',1613],['2027-02-01',2500]]);
});
test('reintentar el mismo pedido incluso al día siguiente no duplica solicitudes ni contratos',async t=>{
  const w=await setup(t),{form,body}=await combined(w,'pick=12-111-3');
  assert.ok(body.includes('Desde el 1 ene 2028')&&body.includes('renovación automática anual'));
  assert.ok(body.includes('data-mix-first>$13.70')&&body.includes('data-mix-full>$250')&&body.includes('Ahorras $50'));
  w.db.run("UPDATE sessions SET expires_at='2027-01-01T05:00:00.000Z'");
  for(const day of ['2026-12-12','2026-12-12','2026-12-13']){
    t.mock.timers.setTime(noon(day));
    assert.equal((await w.client.post('/plans/combine',form)).status,303);
  }
  assert.equal((await w.client.post('/plans/combine',{...form,brief_WEB:'Otro texto'})).status,409);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,4);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM requests WHERE company_id=?',w.id).n,4);
});
test('una última línea inválida revierte las altas anteriores y permite corregir el pedido',async t=>{
  const w=await setup(t),{form}=await combined(w);
  w.db.run("DELETE FROM company_services WHERE company_id=? AND service='WEB'",w.id);
  const bad=await w.client.post('/plans/combine',{...form,brief_SOCIAL:'x'.repeat(2001)});
  assert.equal(bad.status,400);
  for(const table of ['service_agreements','requests','quotes'])
    assert.equal(w.db.get('SELECT count(*) n FROM '+table).n,0);
  assert.equal(w.db.get("SELECT count(*) n FROM company_services WHERE company_id=? AND service='WEB'",w.id).n,0);
  assert.equal((await w.client.post('/plans/combine',form)).status,303);
});
test('solo el dueño del negocio puede aceptar la selección exacta y vigente',async t=>{
  const w=await setup(t),{form}=await combined(w);
  const team=await colleague(w,w.client,{name:'Ayudante',document:documentFor('412'), 'SOCIAL.VIEW':'yes'});
  const second=await owner(w,'Otro comercio','412');
  await w.admin.post('/agency/businesses/verify?company='+second.id);
  assert.equal((await team.session.get('/plans/combine?pick=1-111-3')).status,403);
  assert.equal((await team.session.post('/plans/combine',form)).status,403);
  assert.equal((await second.client.post('/plans/combine',form)).status,409);
  assert.equal((await w.client.post('/plans/combine',{...form,consent:''})).status,400);
  for(const patch of [{pick:'1-111-4'},{pick:'12-111-3'},{selection_key:randomUUID()},{version:'0'}])
    assert.equal((await w.client.post('/plans/combine',{...form,...patch})).status,409);
  w.db.run("UPDATE sessions SET expires_at='2027-01-01T05:00:00.000Z'");
  t.mock.timers.setTime(Date.parse('2026-12-13T05:00:00Z'));
  assert.equal((await w.client.post('/plans/combine',form)).status,409);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,0);
});
test('se rechazan combinaciones vacías, cantidades inválidas y suscripciones que se solapan',async t=>{
  const w=await setup(t);
  for(const query of ['pick=1-000-0','pick=12-111-101','pick=6-100-0','cycle=1&videos=-1','cycle=1&web=yes&videos=1.5','pick=https://example.org/'])
    assert.equal((await w.client.get('/plans/combine?'+query)).status,400);
  const {form}=await combined(w);
  await buy(w,'area=MAPS&months=12');
  assert.equal((await w.client.post('/plans/combine',form)).status,409);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,1);
});
test('el registro y el ingreso conservan solo servicios y cantidades, sin contratar ni redirigir a terceros',async t=>{
  const w=await setup(t),client=w.session(),pick='12-101-2';
  for(const [path,next] of [['/register','/login'],['/login','/register']]){
    const page=await client.get(path+'?pick='+pick);
    assert.ok(page.body.includes('href="'+next+'?pick='+pick+'"'));
    assert.ok(page.body.includes('Web anual · Diseño de marca · 2 videos'));
    assert.ok(!(await client.get(path+'?pick=//example.org')).body.includes('example.org'));
  }
  const document=w.db.get("SELECT document FROM accounts WHERE company_id=? AND kind='OWNER'",w.id).document;
  assert.equal((await client.post('/login',{document,password,pick})).location,'/plans?kind=mix&pick='+pick+'#prices');
  const fresh=w.session(),id=documentFor('alta412');
  const register=await fresh.post('/register',{company:'Tienda de prueba',name:'Dueña de Tienda',document:id,ruc:id+'001',phone:'0981234567',password,consent:'yes',pick});
  assert.equal(register.location,'/welcome?pick='+pick);
  assert.ok((await fresh.get(register.location)).body.includes('Revisar mi selección'));
  assert.equal((await fresh.post('/welcome',{service:'LATER',pick})).location,'/plans?kind=mix&pick='+pick+'#prices');
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,0);
});

test('Mis servicios distingue el acceso de la contratación y enlaza cada acuerdo del dueño',async t=>{
  const w=await setup(t);
  const empty=await w.client.get('/services');
  assert.equal(empty.status,200);
  assert.match(empty.body,/Espacio abierto/);
  assert.doesNotMatch(empty.body,/class="sc-due"|href="\/services\/calendar\.ics"/);
  assert.equal((await w.client.get('/services/calendar.ics')).status,409);
  const web=await buy(w,'area=WEB&months=1'),order=await buy(w,'area=SOCIAL&quantity=3');
  const page=await w.client.get('/services');
  assert.ok(page.body.includes('/plans?view=agreements#rate-'+web.request_key));
  assert.ok(page.body.includes('/requests/'+order.request_key));
  assert.match(page.body,/3 videos · \$30,00/);
  assert.match(page.body,/20 de 31 días = \$12,90/);
  assert.match(page.body,/<time datetime="2027-01-01">/);
  assert.match((await w.client.get('/account')).body,/href="\/services"/);
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
});

test('el calendario reúne Web y Maps el mismo día sin sumar trabajos, Wallet ni importes hipotéticos',async t=>{
  const w=await setup(t);
  await buy(w,'area=WEB&months=1');
  await buy(w,'area=MAPS&months=12');
  await buy(w,'area=BRAND');
  await buy(w,'area=SOCIAL&quantity=3');
  const before=w.db.all('SELECT * FROM service_agreements');
  const page=await w.client.get('/services');
  assert.match(page.body,/<strong>\$15,64<\/strong>/);
  assert.match(page.body,/Al entregar<\/span><strong>\$80,00<\/strong>/);
  for(const path of ['/services','/plans?view=agreements']){
    assert.match((await w.client.get(path)).body,/href="\/services\/calendar\.ics"/);
  }
  for(let i=0;i<2;i++){
    const file=await w.client.get('/services/calendar.ics');
    assert.equal(file.status,200);
    assert.match(file.headers.get('content-type'),/^text\/calendar/);
    assert.match(file.headers.get('cache-control'),/no-store/);
    assert.match(file.headers.get('content-disposition'),/attachment; filename="lumina-servicios.ics"/);
    assert.equal((file.body.match(/BEGIN:VEVENT/g)||[]).length,1);
    assert.ok(file.body.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
    const text=file.body.replaceAll('\r\n ','');
    assert.match(text,/DTSTART;VALUE=DATE:20270101/);
    assert.match(text,/Web · \$12\.90/);assert.match(text,/Google Maps · \$2\.74/);
    assert.match(text,/Total previsto · \$15\.64 USD/);
    assert.match(text,/CLASS:PRIVATE/);
    assert.doesNotMatch(text,/Wallet|marca|video|RRULE|brief|_csrf/i);
  }
  assert.deepEqual(w.db.all('SELECT * FROM service_agreements'),before);
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
});

test('las fechas pertenecen al dueño y se calculan solo para su negocio operativo',async t=>{
  const w=await setup(t);
  await buy(w,'area=WEB&months=12');
  const team=await colleague(w,w.client,{name:'Área web',document:documentFor('member-415'),'WEB.VIEW':'yes'});
  const second=await owner(w,'Otro negocio de prueba','415-2');
  const path='/services/calendar.ics';
  for(const client of [team.session,w.admin]){
    const file=await client.get(path);
    assert.equal(file.status,403);
    assert.doesNotMatch(file.body,/BEGIN:VEVENT/);
  }
  const attempt=await second.client.get(path+'?company='+w.id);
  assert.notEqual(attempt.status,200);assert.doesNotMatch(attempt.body,/BEGIN:VEVENT/);
  const workspace=(await team.session.get('/services')).body;
  assert.match(workspace,/Web: consultar/);
  assert.doesNotMatch(workspace,/sc-summary|calendar\.ics|Ver contrato|Aprobar entregas/);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id);
  const suspended=await w.client.get(path);
  assert.notEqual(suspended.status,200);assert.doesNotMatch(suspended.body,/BEGIN:VEVENT/);
});

test('el calendario conserva el último corte y excluye renovaciones terminadas o anuladas',async t=>{
  const w=await setup(t,'2028-02-29');
  const web=await buy(w,'area=WEB&months=1');
  await buy(w,'area=MAPS&months=12');
  const path='/services/calendar.ics';
  const file=await w.client.get(path);
  assert.deepEqual([...file.body.matchAll(/DTSTART;VALUE=DATE:(\d+)/g)].map(m=>m[1]),['20280301','20290101']);
  assert.match(file.body,/Web · \$0\.69/);
  assert.match(file.body,/Google Maps · \$41\.94/);
  assert.equal((await w.client.post('/plans/service/stop',{id:web.request_key,confirm:'yes',end:'2028-03-01'})).status,303);
  assert.match((await w.client.get('/services')).body,/Sin renovación/);
  assert.match((await w.client.get(path)).body,/DTSTART;VALUE=DATE:20280301/);
  w.db.run("UPDATE sessions SET expires_at='2028-03-15T00:00:00.000Z'");
  t.mock.timers.setTime(noon('2028-03-01'));
  assert.doesNotMatch((await w.client.get(path)).body,/20280301@lumina|Web ·/);
  w.db.run("UPDATE requests SET status='CANCELLED' WHERE company_id=? AND id IN (SELECT id FROM service_agreements WHERE area='MAPS')",w.id);
  assert.equal((await w.client.get(path)).status,409);
});

test('un trabajo entregado ya no figura entre los pagos al entregar antes de emitir el cargo',async t=>{
  const w=await setup(t);
  const order=await buy(w,'area=SOCIAL&quantity=2');
  const path='/services';
  assert.match((await w.client.get(path)).body,/Al entregar<\/span><strong>\$20,00/);
  w.db.run("UPDATE requests SET status='DELIVERED' WHERE id=?",order.request_key);
  assert.doesNotMatch((await w.client.get(path)).body,/class="sc-delivery"|href="\/services\/calendar.ics"/);
  assert.doesNotMatch((await w.client.get('/plans?view=agreements')).body,/\$20 al entregar/);
  closeServicePeriods(w.db);
  assert.doesNotMatch((await w.client.get(path)).body,/class="sc-delivery"/);
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,1);
});

test('combos · al regresar se conserva el presupuesto y se excluyen los servicios contratados',async t=>{
  const w=await setup(t);
  const open=()=>w.client.get('/plans?kind=mix&pick=1-111-3');
  const {body}=await open();
  assert.match(body,/data-mix-preset="110-0"/);
  assert.match(body,/data-mix-preset="101-0"/);
  assert.match(body,/data-mix-preset="001-1"/);
  assert.ok(body.includes('data-mix-first>$16.13')&&body.includes('data-mix-full>$25')&&body.includes('data-mix-once>$80'));
  assert.match(body,/Además, \$80 al entregar/);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,0);
  await buy(w,'area=WEB&months=1');
  const active=(await open()).body;
  assert.doesNotMatch(active,/data-mix-preset="1/);assert.match(active,/data-mix-preset="001-1"/);
  assert.ok(active.includes('data-mix-full>$5')&&active.includes('data-mix-once>$80'));
  assert.equal(w.db.get('SELECT COUNT(*) n FROM service_agreements').n,1);
});

test('Mis servicios · la baja del dueño mantiene el último período hasta medianoche y no renueva por doble envío',async t=>{
  const w=await setup(t),purchase=await buy(w,'area=WEB&months=1');
  const team=await colleague(w,w.client,{name:'Apoyo web',document:documentFor('web-view'),'WEB.VIEW':'yes'});
  const other=await owner(w,'Otro local','otro-web');
  const raw=()=>w.db.get('SELECT * FROM service_agreements WHERE id=?',purchase.request_key);
  const before=raw(),decision=await serviceReview(w.client,'web'),{path,data}=decision;
  assert.ok(decision.body.includes('$12,90')&&decision.body.includes('31 de diciembre de 2026'));
  assert.match(decision.body,/Se factura el<\/dt><dd><time datetime="2027-01-01">/);
  assert.doesNotMatch(decision.body,/data-wallet-status|data-notice-service="WALLET"/);
  assert.equal(data.until,'2027-01-01');
  assert.match((await w.client.get('/services')).body,/href="\/services\/manage\/web"[^>]*>Cancelar renovación/);
  assert.doesNotMatch((await team.session.get('/services')).body,/\/services\/manage\//);
  for(const client of [w.admin,team.session]){
    assert.equal((await client.get(path)).status,403);
    assert.equal((await client.post(path,data)).status,403);
  }
  assert.equal((await w.client.get(path+'?company='+other.id)).status,403);
  assert.equal((await other.client.post(path,data)).status,409);
  assert.equal((await w.client.post(path+'?company='+other.id,data)).status,403);
  for(const [diff,status] of [[{_csrf:'bad'},403],[{confirm:'no'},400],[{until:'2026-12-12'},409],
    [{version:'a'.repeat(64)},409],[{action:'resume'},409],[{renewal:'keep'},400]]){
    assert.equal((await w.client.post(path,{...data,...diff})).status,status);
  }
  assert.deepEqual(raw(),before);
  assert.equal(w.db.get('SELECT count(*) n FROM service_pauses').n,0);
  const old=await serviceReview(w.client,'web');
  for(let i=0;i<2;i++){
    const result=await w.client.post(path,data);
    assert.equal(result.status,303);
    assert.match((await w.client.get(result.location)).body,/Sin renovación/);
  }
  assert.equal((await w.client.post(path,old.data)).status,409);
  assert.deepEqual({...raw()},{...before,stops_before:data.until});
  assert.equal(w.db.get("SELECT count(*) n FROM service_pauses WHERE service='WEB'").n,1);
  assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE action='BAJA_AL_CORTE'").n,1);
  w.db.run("UPDATE sessions SET expires_at='2027-03-01T05:00:00.000Z'");
  t.mock.timers.setTime(Date.parse('2027-01-01T04:59:59Z'));
  assert.equal((await w.client.get('/services/web')).status,200);
  assert.equal((await team.session.get('/services/web')).status,200);
  assert.doesNotMatch((await w.client.get(path)).body,/class="sc-decision-form"/);
  t.mock.timers.setTime(Date.parse('2027-01-01T05:00:00Z'));
  assert.equal((await w.client.get('/services/web')).status,423);
  assert.equal((await team.session.get('/services/web')).status,423);
  assert.match((await team.session.get('/services')).body,/El dueño pausó este servicio/);
  assert.equal((await w.client.post('/services/activate',{service:'WEB'})).status,409);
  assert.equal((await w.client.get('/services/maps')).status,200);
  closeServicePeriods(w.db,'2027-02-01');
  assert.deepEqual(w.db.all('SELECT amount_minor,due_on FROM service_charges').map(r=>[r.amount_minor,r.due_on]),[[1290,'2027-01-01']]);
  const resume=await serviceReview(w.client,'web','resume');
  assert.equal((await w.client.post(path,resume.data)).status,303);
  assert.equal((await w.client.post(path,data)).status,303);
  assert.equal((await w.client.get('/services/web')).status,200);
  assert.equal(raw().stops_before,data.until);
  assert.equal(w.db.get('SELECT count(*) n FROM service_agreements').n,1);
});

test('Mis servicios · las fechas se vuelven a comprobar y una baja anual conserva el precio aceptado',async t=>{
  const w=await setup(t,'2027-01-31');
  await buy(w,'area=MAPS&months=12');
  const first=await serviceReview(w.client,'maps');
  assert.equal(first.data.until,'2028-01-01');
  w.db.run("UPDATE sessions SET expires_at='2028-03-01T05:00:00.000Z'");
  t.mock.timers.setTime(noon('2027-02-01'));
  assert.equal((await w.client.post(first.path,first.data)).status,409);
  const pending=await serviceReview(w.client,'maps');
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id);
  assert.equal((await w.client.post(pending.path,pending.data)).status,423);
  w.db.run("UPDATE business_controls SET state='ACTIVE',revision=revision+1 WHERE company_id=?",w.id);
  assert.equal((await w.client.post(pending.path,pending.data)).status,409);
  const next=await serviceReview(w.client,'maps');
  assert.equal((await w.client.post(next.path,next.data)).status,303);
  closeServicePeriods(w.db,'2029-01-01');
  const rows=w.db.all('SELECT amount_minor FROM service_charges');
  assert.deepEqual(rows.map(row=>row.amount_minor),[calendarPrice('2027-01-31',12,5000).amount]);
});

test('Mis servicios · un espacio sin período se desactiva ahora y el pedido único se liquida al entregar',async t=>{
  const w=await setup(t);
  const brand=await buy(w,'area=BRAND');
  const view=await serviceReview(w.client,'brand');
  assert.match(view.body,/Los pedidos ya aceptados/);
  assert.equal(view.data.until,'2026-12-12');
  assert.equal((await w.client.post(view.path,view.data)).status,303);
  assert.equal((await w.client.get('/services/brand')).status,423);
  assert.equal((await w.client.get('/requests/'+brand.request_key)).status,200);
  assert.equal((await w.client.get('/plans/service?area=BRAND')).status,409);
  w.db.run("UPDATE requests SET status='DELIVERED' WHERE id=?",brand.request_key);
  closeServicePeriods(w.db,'2026-12-15');
  closeServicePeriods(w.db,'2026-12-31');
  assert.deepEqual(w.db.all('SELECT amount_minor FROM service_charges').map(r=>r.amount_minor),[5000]);
  const restore=await serviceReview(w.client,'brand','resume');
  assert.equal((await w.client.post(restore.path,restore.data)).status,303);
  assert.equal((await w.client.get('/services/brand')).status,200);
});

test('Catálogo · una baja y dos pausas se excluyen al abrir un combo guardado antes de contratar',async t=>{
  const w=await setup(t),another=await owner(w,'Otra papelería','s412');
  await buy(w,'area=WEB&months=1');
  const path='/plans?kind=mix&pick=1-111-3';
  const change=async (area,action='pause')=>{
    const view=await serviceReview(w.client,area,action);
    assert.equal((await w.client.post(view.path,view.data)).status,303);
  };
  for(const area of ['web','social','brand'])await change(area);
  for(const query of [path,'/plans','/plans?kind=once']){
    const page=await w.client.get(query);
    assert.equal(page.status,200);
    const {body}=page;
    for(const area of ['WEB','BRAND','SOCIAL']){
      assert.ok(body.includes('data-mix-paused="'+area+'"'));
      assert.ok(body.includes('href="/services/manage/'+area.toLowerCase()+'"'));
    }
    assert.match(body,/Baja programada/);
    assert.match(body,/Último día de acceso el 31[^<]+2026/);
    assert.match(body,/type="hidden" name="videos" value="0"/);
    assert.doesNotMatch(body,/data-mix-preset=|id="rate-count"|id="mix-videos"|action="\/plans\/service"|href="\/plans\/service\?area=WEB/);
    assert.match(body,/data-mix="MAPS"/);
    if(query===path){
      assert.ok(body.includes('data-mix-first>$3.23')&&body.includes('data-mix-full>$5')&&body.includes('data-mix-once>$0'));
      assert.match(body,/Fuera del presupuesto[^<]+Web, Diseño de marca, Contenido/);
    }
  }
  assert.equal((await w.client.get('/plans/combine?cycle=1&maps=yes&videos=0')).status,200);
  assert.equal((await w.client.get('/plans/combine?cycle=1&maps=yes&videos=3')).status,409);
  const other=(await another.client.get(path)).body;
  assert.doesNotMatch(other,/data-mix-paused/);
  assert.match(other,/data-mix-preset="110-0"/);
  assert.ok(other.includes('data-mix-full>$25')&&other.includes('data-mix-once>$80'));
  await change('maps');
  const empty=(await w.client.get(path)).body;
  assert.doesNotMatch(empty,/data-mix-preset=|>Revisar selección<\/button>/);
  assert.match(empty,/No quedan servicios disponibles para combinar/);
  await change('brand','resume');await change('social','resume');
  const available=(await w.client.get(path)).body;
  assert.match(available,/data-mix-preset="001-1"/);
  assert.match(available,/id="mix-videos"/);
  assert.ok(available.includes('data-mix-full>$0')&&available.includes('data-mix-once>$80'));
  assert.equal(w.db.get('SELECT count(*) n FROM service_agreements').n,1);
});

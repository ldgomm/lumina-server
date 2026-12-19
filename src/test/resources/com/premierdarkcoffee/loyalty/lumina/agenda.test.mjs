import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';
import {provider} from './calendar-fixture.mjs';
import {portal,agency,owner} from './helpers.mjs';
import {dateAt,plus,day,midnight,saveResource,change,interval,resource,remaining,clock} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';
import {syncGoogle,disconnect} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/google.mjs';

const tomorrow=plus(dateAt(),1);
const hours=Object.fromEntries(Array.from({length:7},(_,n)=>['day'+n,'09:00-12:00,13:00-18:00']));
const config={kind:'slot',mode:'auto',name:'Consultorio',capacity:1,notice:0,horizon:90,duration:60,step:30,...hours};
const row=(r,x={})=>({resource:r,date:tomorrow,time:'10:00',name:'Cliente privado',...x});
const settings={client:'example.apps.googleusercontent.com',secret:'fictional-secret-abcdef',rev:'0'};
async function sample(t,options={}){
  const w=await portal(t,undefined,{},{...options});
  const admin=await agency(w),a=await owner(w,'Agenda A',501);
  const r=saveResource(w.db,a.id,config);
  const run=(action,data)=>w.db.transaction(()=>change(w.db,a.id,{actor:'test'},action,data));
  return {...w,admin,a,r,run};
}
test('agenda · dos peticiones concurrentes, cancelar y mover con revisión',async t=>{
  const {db,a,r}=await sample(t);
  const results=await Promise.all([a.client.post('/bookings/create',row(r)),a.client.post('/bookings/create',row(r))]);
  assert.deepEqual(results.map(v=>v.status).sort(),[303,409]);
  const b=db.get('SELECT * FROM agenda_bookings');
  const data={booking:b.id,revision:1,date:tomorrow,time:'11:00'};
  assert.equal((await a.client.post('/bookings/move',data)).status,303);
  assert.equal((await a.client.post('/bookings/cancel',{...data,confirm:'yes'})).status,409);
  assert.equal((await a.client.post('/bookings/cancel',{...data,revision:2,confirm:'yes'})).status,303);
  assert.equal((await a.client.post('/bookings/create',row(r,{time:'11:00'}))).status,303);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM agenda_log').n,4);
});
test('agenda · negocio aislado, rutas protegidas, horario y datos escapados',async t=>{
  const {db,a,r,admin,run,session}=await sample(t),b=await owner({db,session},'Agenda B',502);
  const book=run('create',row(r,{name:'<b>Privado</b>'}));
  assert.equal((await b.client.post('/bookings/create',row(r))).status,404);
  assert.equal((await b.client.post('/bookings/cancel',{booking:book.id,revision:1,confirm:'yes'})).status,404);
  assert.equal((await a.client.post('/bookings/create',row(r,{_csrf:'bad'}))).status,403);
  assert.equal((await a.client.get('/bookings?company='+b.id)).status,403);
  assert.equal((await admin.get('/bookings')).status,403);
  assert.equal((await a.client.get('/admin/agenda-google')).status,403);
  assert.equal((await admin.get('/admin/agenda-google')).status,200);
  const detail=await a.client.get('/bookings?date='+tomorrow);
  assert.match(detail.body,/&lt;b&gt;Privado/);
  assert.doesNotMatch((await b.client.get('/bookings?tab=next')).body,/Privado/);
  for(const tab of ['next','day','pending','settings','new','google']){
    const result=await a.client.get('/bookings?tab='+tab+'&resource='+r);
    assert.equal(result.status,200,tab);
  }
  assert.equal((await a.client.get('/assets/agenda.css')).status,200);
  assert.equal((await a.client.post('/bookings/resource',{...config,id:r,revision:1,capacity:2})).status,303);
  assert.equal((await a.client.post('/bookings/resource',{...config,id:r,revision:2})).status,409);
});
test('agenda · media hora, descansos, feriados, cortes y horizontes',async t=>{
  const {db,a,r,run}=await sample(t);
  for(const time of ['11:30','10:05','08:00','17:30','24:00'])assert.throws(()=>run('create',row(r,{time})));
  assert.throws(()=>midnight('2027-02-29'));
  assert.throws(()=>interval(resource(db,a.id,r),row(r,{date:plus(tomorrow,92)})));
  assert.throws(()=>saveResource(db,a.id,{...config,name:'Otro',day0:'12:00-16:00,13:00-17:00'}));
  run('block',row(r,{until:tomorrow,end:'11:00'}));
  assert.throws(()=>run('create',row(r,{time:'10:30'})));
  run('create',row(r,{time:'11:00'}));
  run('create',row(r,{time:'09:00'}));
  assert.throws(()=>run('block',row(r,{time:'11:30',until:tomorrow,end:'15:00'})));
});
test('agenda · el aforo se mide por concurrencia, con entradas y salidas el mismo día',async t=>{
  const {db,a,run}=await sample(t);
  const r=saveResource(db,a.id,{...config,kind:'party',name:'Salón',capacity:10});
  run('create',row(r,{units:6}));run('create',row(r,{time:'11:00',units:7}));
  assert.equal(remaining(db,resource(db,a.id,r),midnight(tomorrow)+10.5*3600,midnight(tomorrow)+11.5*3600),3);
  run('create',row(r,{time:'10:30',units:3}));
  assert.throws(()=>run('create',row(r,{time:'10:30',units:1})));
  const hotel=saveResource(db,a.id,{...config,kind:'night',name:'Estudio',arrival:'15:00',departure:'11:00'});
  run('create',row(hotel,{nights:2}));
  assert.throws(()=>run('create',row(hotel,{date:plus(tomorrow,1),nights:2})));
  run('create',row(hotel,{date:plus(tomorrow,2),nights:1}));
});
async function linked(t){
  const g=provider(),key=randomBytes(32),w=await sample(t,{googleTransport:g.transport,key}),{a,admin,db}=w;
  assert.equal((await admin.post('/admin/agenda-google',settings)).status,303);
  const start=await a.client.post('/bookings/google/start');
  const target=new URL(start.body.match(/href="(https:\/\/accounts.google.com[^"]+)"/)[1].replaceAll('&amp;','&'));
  const state=target.searchParams.get('state');
  assert.equal(target.searchParams.get('scope'),'https://www.googleapis.com/auth/calendar.app.created');
  assert.equal(target.searchParams.get('redirect_uri'),w.origin+'/bookings/google/callback');
  const url='/bookings/google/callback?state='+state+'&code=example';
  assert.equal((await w.session().get(url)).status,200);
  assert.equal((await w.session().get(url)).status,400);
  const b=await owner(w,'Otro local',503);
  assert.equal((await b.client.post('/bookings/google/finish',{state})).status,403);
  assert.equal((await a.client.get('/bookings/google/confirm?state='+state)).status,200);
  assert.equal((await a.client.post('/bookings/google/finish',{state})).status,303);
  for(let i=0;i<100&&!db.get('SELECT last_sync FROM agenda_google').last_sync;i++)await delay(10);
  assert.equal(g.challenge,target.searchParams.get('code_challenge'));
  assert.ok(db.get('SELECT last_sync FROM agenda_google').last_sync);
  assert.notEqual(db.get('SELECT token FROM agenda_google').token,'fictional-refresh');
  assert.notEqual(db.get('SELECT secret FROM agenda_oauth_client').secret,settings.secret);
  const sync=async()=>{db.run('UPDATE agenda_google SET next_sync=0');await syncGoogle(db,key,g.transport,a.id);};
  return {...w,g,sync,state};
}
test('agenda · OAuth ligado a sesión, código de un uso, escritura repetible, actualización y baja',async t=>{
  const {a,run,g,sync,r,state}=await linked(t);
  assert.equal((await a.client.post('/bookings/google/finish',{state})).status,403);
  g.drop=true;
  const b=run('create',row(r));await sync();await sync();
  assert.equal(g.events.size,1);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.endsWith('/events')).length,1);
  const event=()=>g.events.get('la'+b.id);
  assert.doesNotMatch(JSON.stringify(event()),/Cliente privado/);
  run('move',{booking:b.id,revision:1,date:plus(tomorrow,1),time:'11:00'});await sync();
  assert.equal(Date.parse(event().start.dateTime),1000*(b.start_at+day+3600));
  run('cancel',{booking:b.id,revision:2});await sync();
  assert.equal(g.events.size,0);
});
test('agenda · bloqueos Google importados, conflictos visibles, error recuperable y desconexión local',async t=>{
  const {db,a,r,run,g,sync}=await linked(t);
  run('create',row(r));await sync();
  g.events.set('personal',{id:'personal',start:{date:tomorrow},end:{date:plus(tomorrow,1)}});
  await sync();
  assert.equal(db.get('SELECT conflict FROM agenda_google').conflict,1);
  assert.throws(()=>run('create',row(r,{time:'11:00'})),/bloqueo/);
  g.events.clear();g.failure=true;await sync();
  assert.ok(db.get('SELECT failure FROM agenda_google').failure);
  db.run('UPDATE agenda_google SET last_sync=?',clock()-500);
  assert.throws(()=>run('create',row(r,{time:'13:00'})),/actualizar/);
  g.failure=false;await sync();
  assert.equal(db.get('SELECT conflict FROM agenda_google').conflict,0);
  run('create',row(r,{time:'13:00'}));
  disconnect(db,a.id);await sync();
  assert.equal(db.get('SELECT token FROM agenda_google').token,null);
  assert.equal(db.get('SELECT count(*) AS n FROM agenda_busy').n,0);
});

test('agenda · el dueño edita su servicio existente sin duplicarlo y los cupos quedan aislados por negocio',async t=>{
  const w=await sample(t),other=await owner(w,'Otro negocio',504);
  const page=await w.a.client.get('/bookings?tab=settings');
  assert.equal(page.status,200);
  assert.match(page.body,/¿Cómo recibes reservas\?/);
  assert.match(page.body,/Confirmación/);
  assert.match(page.body,/value="Consultorio"/);
  assert.match(page.body,/option value="auto" selected/);
  assert.match(page.body,/09:00-12:00, 13:00-18:00/);
  assert.equal((await other.client.get('/bookings?tab=settings&resource='+w.r)).status,404);
  assert.equal((await other.client.post('/bookings/resource',{...config,id:w.r,revision:1,mode:'closed'})).status,404);
  assert.equal((await other.client.get('/assets/booking-settings.js')).status,200);
  const initial=await other.client.get('/bookings?tab=settings&preset=party');
  assert.match(initial.body,/name="kind" value="party" checked/);
  assert.doesNotMatch(initial.body,/value="Consultorio"/);
  assert.equal((await w.a.client.post('/bookings/resource',{...config,id:w.r,revision:1,mode:'manual'})).status,303);
  assert.match((await w.a.client.get('/bookings?tab=settings')).body,/option value="manual" selected/);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM agenda_resources').n,1);
});

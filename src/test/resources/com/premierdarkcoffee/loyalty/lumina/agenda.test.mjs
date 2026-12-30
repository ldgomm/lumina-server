import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {randomBytes} from 'node:crypto';
import {provider} from './calendar-fixture.mjs';
import {attentionToday} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/attention.mjs';
import {portal,agency,owner,colleague,documentFor,planConsent} from './helpers.mjs';
import {dateAt,plus,day,midnight,saveResource,change,interval,resource,remaining,clock,suggest,availabilityForDay,human} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';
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
  const retry=results.find(v=>v.status===409);
  assert.equal(retry.headers.get('cache-control'),'no-store');
  assert.match(retry.body,/No se registró la reserva/);
  assert.match(retry.body,/name="name"[^>]+value="Cliente privado"/);
  assert.match(retry.body,/name="time"[^>]+value="10:00"/);
  assert.doesNotMatch(retry.body,/href="[^"]*Cliente|action="\/bookings\/(?:move|cancel|block)"/);
  const block=await a.client.post('/bookings/block',row(r,{name:'Mantenimiento "A" <privado>',until:tomorrow,end:'11:00',contact:'SOLO DEL CLIENTE'}));
  assert.equal(block.status,409);
  assert.match(block.body,/Mantenimiento &quot;A&quot; &lt;privado&gt;/);
  assert.match(block.body,/name="end"[^>]+value="11:00"/);
  assert.doesNotMatch(block.body,/SOLO DEL CLIENTE/);
  const b=db.get('SELECT * FROM agenda_bookings');
  const data={booking:b.id,revision:1,date:tomorrow,time:'11:00'};
  const late=await a.client.post('/bookings/move',{...data,time:'20:00',contact:'PRIVADO'});
  assert.equal(late.status,409);assert.match(late.body,/name="time"[^>]+value="20:00"/);
  assert.match(late.body,/name="revision" value="1"/);assert.doesNotMatch(late.body,/PRIVADO/);
  const forgotten=await a.client.post('/bookings/cancel',data);
  assert.equal(forgotten.status,400);
  assert.match(forgotten.body,/name="confirm"[^>]+required/);
  assert.doesNotMatch(forgotten.body,/name="confirm"[^>]+checked/);
  assert.equal((await a.client.post('/bookings/move',data)).status,303);
  const stale=await a.client.post('/bookings/cancel',{...data,confirm:'yes'});
  assert.equal(stale.status,409);
  assert.match(stale.body,/La reserva cambió/);
  assert.doesNotMatch(stale.body,/name="(?:booking|revision|confirm)"|Cliente privado/);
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
  const extra=saveResource(db,a.id,{...config,name:'Consultorio B'});
  const start=midnight('2024-02-28'),end=midnight('2024-03-01');
  const calendarItem=(resource,code,status,source,begin,until)=>db.run(
    "INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,'',?,?,1,?,?,?,?)",
    randomBytes(16).toString('hex'),a.id,resource,code,code,begin,until,status,source,clock(),clock());
  calendarItem(r,'NOCHE','confirmed','portal',start+82800,end);
  calendarItem(r,'RETIRADA','cancelled','portal',start+3600,end);
  calendarItem(extra,'BLOQUEO','confirmed','block',start+day+3600,end);
  const read=async(date,resource='')=>{
    const page=await a.client.get('/bookings?date='+date+'&span=month&resource='+resource);
    assert.equal(page.status,200);
    return page.body;
  };
  const all=await read('2024-02-02');
  assert.equal(all.match(/class="ag-day"/g)?.length,29);
  assert.match(all,/28\/02\/2024 · 1 registro"/);
  assert.match(all,/29\/02\/2024 · 2 registros"/);
  assert.doesNotMatch(all,/NOCHE|BLOQUEO|RETIRADA/);
  assert.match(await read('2024-02-02',r),/29\/02\/2024 · 1 registro"/);
  assert.match(await read('2024-03-01'),/01\/03\/2024 · 0 registros"/);
  assert.doesNotMatch(await read('2001-01-01'),/Mes anterior|date=2000-/);
  assert.doesNotMatch(await read('2098-12-31'),/Mes siguiente|date=2099-/);
  assert.equal((await b.client.get('/bookings?span=month&resource='+r)).status,404);
  assert.equal(db.get('SELECT count(*) n FROM agenda_log').n,1);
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
  return {...w,g,sync,state,key};
}
test('agenda · permiso vencido detiene reintentos y la renovación recupera el calendario y el envío original',async t=>{
  const {db,a,r,key,run,g,session}=await linked(t);
  const b=run('create',row(r,{detail:'Reunión de equipo',share_detail:'yes'}));
  const status=()=>db.get('SELECT * FROM agenda_google');
  const original=status();
  let attempts=0;
  const expired=async url=>{
    attempts++;
    assert.equal(new URL(url).hostname,'oauth2.googleapis.com');
    return Response.json({error:'invalid_grant',error_description:'privado del proveedor'},{status:400});
  };
  await syncGoogle(db,key,expired,a.id);
  assert.equal(attempts,1);assert.equal(status().renew_required,1);
  assert.equal(status().token,original.token);
  db.run('UPDATE agenda_google SET next_sync=0');
  assert.equal(await syncGoogle(db,key,expired,a.id),false);assert.equal(attempts,1);
  assert.throws(()=>run('create',row(r,{time:'11:00'})),/actualizar/);
  const page=await a.client.get('/bookings?tab=google');
  assert.match(page.body,/Renovar autorización/);assert.doesNotMatch(page.body,/privado del proveedor|Sincronizar ahora/);
  assert.equal((await a.client.post('/bookings/google/sync')).status,409);
  const start=await a.client.post('/bookings/google/start');
  const url=new URL(start.body.match(/href="(https:\/\/accounts.google.com[^"]+)"/)[1].replaceAll('&amp;','&'));
  assert.equal(url.searchParams.get('access_type'),'offline');
  const state=url.searchParams.get('state');
  assert.equal((await session().get('/bookings/google/callback?state='+state+'&code=renew')).status,200);
  assert.equal((await a.client.post('/bookings/google/finish',{state})).status,303);
  for(let i=0;i<150&&!g.events.size;i++)await delay(10);
  assert.equal(status().renew_required,0);assert.equal(status().calendar,original.calendar);
  assert.equal(status().failure,'');assert.equal(status().attempts,0);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.endsWith('/calendars')).length,1);
  assert.equal(g.events.size,1);
  assert.match(g.events.get('la'+b.id).description,/Reunión de equipo/);
  assert.equal(db.get('SELECT dirty FROM agenda_exports').dirty,0);
});

test('agenda · los límites de Google reintentan y el permiso rotado se conserva cifrado',async t=>{
  const {db,a,key,g}=await linked(t);
  const status=()=>db.get('SELECT * FROM agenda_google');
  const old=status().token;
  const calls=[];
  const transport=async(url,opt)=>{
    if(new URL(url).hostname==='oauth2.googleapis.com'){
      calls.push(opt.body.get('refresh_token'));
      return Response.json(calls.length===1?{access_token:'temporal',refresh_token:'rotado',refresh_token_expires_in:3600}:{access_token:'temporal2'});
    }
    return calls.length===1?Response.json({error:{errors:[{reason:'rateLimitExceeded'}]}},{status:403}):g.transport(url,opt);
  };
  const sync=()=>{db.run('UPDATE agenda_google SET next_sync=0');return syncGoogle(db,key,transport,a.id);};
  await sync();
  const rotated=status();
  assert.notEqual(rotated.token,old);assert.notEqual(rotated.token,'rotado');
  assert.ok(rotated.refresh_expires>clock()+3500);assert.equal(rotated.renew_required,0);
  assert.match(rotated.failure,/reintentará/);assert.ok(rotated.next_sync>clock());
  await sync();
  assert.deepEqual(calls,['fictional-refresh','rotado']);
  assert.equal(status().token,rotated.token);assert.equal(status().failure,'');
  assert.equal(status().refresh_expires,rotated.refresh_expires);
});

test('agenda · campo de detalle opcional y privado, con inclusión expresa en el evento',async t=>{
  const {a,r,g,db,sync,run}=await linked(t);
  const page=await a.client.get('/bookings?tab=new&resource='+r);
  assert.match(page.body,/Motivo o detalle/);assert.match(page.body,/name="detail"/);
  assert.doesNotMatch(page.body,/name="share_detail"[^>]+checked/);
  const note='Privado <evento>';
  assert.equal((await a.client.post('/bookings/create',row(r,{detail:note}))).status,303);
  for(let i=0;i<120&&!g.events.size;i++)await delay(10);
  assert.equal(g.events.size,1);
  assert.doesNotMatch(JSON.stringify([...g.events.values()]),/Privado|Cliente privado/);
  const result=(await a.client.get('/bookings?tab=next')).body;
  assert.match(result,/Privado &lt;evento&gt;/);
  assert.doesNotMatch(result,/<evento>/);
  const other=run('create',row(r,{time:'11:00',detail:'Aniversario <b> & flores',share_detail:'yes'}));
  await sync();
  const event=()=>g.events.get('la'+other.id);
  assert.equal(event().description,'Motivo o detalle · Aniversario &lt;b&gt; &amp; flores');
  assert.doesNotMatch(JSON.stringify(event()),/Cliente privado/);
  run('move',{booking:other.id,revision:1,date:tomorrow,time:'14:00'});await sync();
  assert.equal(g.events.size,2);assert.match(event().description,/Aniversario/);
  assert.throws(()=>run('create',row(r,{time:'15:00',detail:'a'.repeat(241)})),/detalle/);
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,2);
});
test('asunto · la agenda permite agregar, editar, hacer privado y retirar en el mismo evento',async t=>{
  const {a,r,run,db,sync,g}=await linked(t);
  const b=run('create',row(r));
  const post=(revision,data)=>a.client.post('/bookings/detail',{booking:b.id,revision,...data});
  const current=()=>db.get('SELECT * FROM agenda_bookings WHERE id=?',b.id);
  const event=()=>g.events.get('la'+b.id);
  const sent=async rev=>{
    for(let n=0;n<140&&db.get('SELECT synced FROM agenda_exports WHERE booking_id=?',b.id)?.synced!==rev;n++)await delay(12);
    assert.equal(db.get('SELECT synced FROM agenda_exports WHERE booking_id=?',b.id).synced,rev);
    assert.equal(g.events.size,1);
  };
  await sync();
  const first=(await a.client.get('/bookings?tab=next')).body;
  assert.match(first,/Agregar asunto/);
  assert.match(first,/action="\/bookings\/detail"/);
  const added=await post(1,{detail:'Reunión <equipo>',share_detail:'yes',date:'2028-05-08',time:'14:00',units:7});
  assert.equal(added.status,303);assert.match(added.location,/saved=detail/);
  await sent(2);assert.match(event().description,/Reunión &lt;equipo&gt;/);
  const seen=(await a.client.get('/bookings?tab=next')).body;
  assert.match(seen,/Editar asunto/);assert.match(seen,/Quitar asunto/);
  assert.doesNotMatch(seen,/Reunión <equipo>/);
  assert.equal((await post(1,{detail:'Cambio de otra sesión'})).status,409);
  assert.equal((await post(2,{detail:'a'.repeat(241)})).status,400);
  assert.equal((await post(2,{detail:''})).status,400);
  assert.equal((await post(2,{detail:'Reunión de trabajo'})).status,303);
  await sent(3);assert.equal(event().description,undefined);
  assert.equal(current().share_detail,0);assert.equal(current().detail,'Reunión de trabajo');
  assert.equal((await post(3,{detail:'Con proyector',share_detail:'yes'})).status,303);
  await sent(4);assert.match(event().description,/Con proyector/);
  assert.equal((await post(4,{clear:'yes'})).status,400);
  assert.equal(current().detail,'Con proyector');
  assert.equal((await post(4,{clear:'yes',confirm:'yes'})).status,303);
  await sent(5);assert.equal(event().description,undefined);
  assert.equal(current().detail,'');
  for(const key of ['id','code','name','contact','units','start_at','end_at','status','reminder'])assert.equal(current()[key],b[key]);
  assert.equal(g.calls.filter(x=>x.method==='POST'&&x.url.endsWith('/events')).length,1);
  assert.equal(db.get('SELECT count(*) n FROM agenda_alerts').n,0);
});

test('asunto · respeta negocio, permiso de edición, estado de la reserva y bloqueos',async t=>{
  const w=await sample(t),{a,run,r,db}=w;
  const b=run('create',row(r,{detail:'Origen'}));
  const other=await owner(w,'Agenda B',508);
  const viewer=await colleague(w,a.client,{name:'Lectura',document:documentFor('agenda-subject'),'AI.VIEW':'yes'});
  const data={booking:b.id,revision:1,detail:'Otro'};
  assert.equal((await other.client.post('/bookings/detail',data)).status,404);
  assert.equal((await viewer.session.post('/bookings/detail',data)).status,403);
  assert.doesNotMatch((await viewer.session.get('/bookings?tab=next')).body,/Editar asunto|Quitar asunto/);
  const block=run('block',row(r,{time:'14:00',until:tomorrow,end:'15:00'}));
  assert.equal((await a.client.post('/bookings/detail',{...data,booking:block.id})).status,409);
  run('cancel',{booking:b.id,revision:1});
  assert.equal((await a.client.post('/bookings/detail',{...data,revision:2})).status,409);
  assert.equal(db.get('SELECT detail FROM agenda_bookings WHERE id=?',b.id).detail,'Origen');
});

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

test('disponibilidad · solo muestra cupos del negocio y vuelve a comprobarlos antes de guardar',async t=>{
  const w=await sample(t),{a,r,db,run}=w,other=await owner(w,'Otro negocio',511);
  const url='/bookings?tab=availability&date='+tomorrow+'&resource='+r;
  assert.equal((await other.client.get(url)).status,404);
  const open=await a.client.get(url);
  assert.equal(open.status,200);
  assert.match(open.body,/<b>09:00<\/b><small>1 libre/);assert.doesNotMatch(open.body,/<b>12:00<\/b>/);
  const link=open.body.match(/href="([^"]*tab=new[^"]*time=10%3A00)"/)[1].replaceAll('&amp;','&');
  assert.match((await a.client.get(link)).body,/name="time"[^>]*value="10:00"/);
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,0);
  const first=run('create',row(r));
  const options='/bookings/openings?resource='+r+'&rules=1&date='+tomorrow;
  const move=options+'&booking='+first.id+'&revision=1';
  const suggestion=await a.client.get(options);
  assert.equal(suggestion.status,200);
  assert.equal(suggestion.headers.get('cache-control'),'no-store');
  assert.doesNotMatch(suggestion.body,/Cliente privado|contact|resource|thread|revision|booking/);
  assert.ok(!JSON.parse(suggestion.body).slots.some(x=>x.time==='10:00'));
  const movable=JSON.parse((await a.client.get(move)).body);
  assert.ok(movable.slots.some(x=>x.time==='10:30'));
  assert.equal((await a.client.get(options+'&contact=private')).status,400);
  assert.equal((await a.client.get(options+'&rules=2')).status,400);
  assert.equal((await a.client.get(options.replace('rules=1','rules=2'))).status,409);
  assert.equal((await a.client.get(move.replace('revision=1','revision=2'))).status,409);
  assert.equal((await a.client.get(move+'&company='+a.id)).status,403);
  assert.equal((await a.client.post(options)).status,405);
  assert.equal((await w.admin.get(options)).status,403);
  assert.equal((await other.client.get(move)).status,404);
  assert.equal((await w.session().get(options)).status,401);
  const viewer=await colleague(w,a.client,{name:'Lectura',document:documentFor('agenda-viewer'),'AI.VIEW':'yes'});
  assert.equal((await viewer.session.get(options)).status,403);
  assert.equal(db.get('SELECT count(*) AS n FROM agenda_log').n,1);
  const busy=(await a.client.get(url)).body;
  assert.doesNotMatch(busy,/<b>09:30<|<b>10:00<|<b>10:30<|Cliente privado/);
  assert.match(busy,/<b>11:00</);
  assert.equal((await a.client.post('/bookings/create',row(r))).status,409);
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,1);
});

test('disponibilidad · aforo, intervalos retenidos y estancias completas',async t=>{
  const {a,db,run}=await sample(t);
  const party=saveResource(db,a.id,{...config,kind:'party',name:'Salón',capacity:8,mode:'review'});
  const access=(id,extra='')=>a.client.get('/bookings?tab=availability&date='+tomorrow+'&resource='+id+extra);
  const held=run('create',row(party,{units:5}));
  db.run("UPDATE agenda_bookings SET status='pending' WHERE id=?",held.id);
  const free=await access(party,'&units=3');
  assert.match(free.body,/<b>10:00<\/b><small>3 libres/);
  assert.doesNotMatch((await access(party,'&units=4')).body,/<b>10:00</);
  assert.equal((await access(party,'&units=-1')).status,400);
  const night=saveResource(db,a.id,{...config,name:'Habitación',kind:'night',arrival:'15:00',departure:'11:00'});
  run('create',row(night,{date:plus(tomorrow,1),nights:1}));
  assert.match((await access(night,'&nights=1')).body,/<b>15:00<\/b><small>1 libre/);
  const full=await access(night,'&nights=2');
  assert.match(full.body,/No hay cupo/);
  assert.match(full.body,/Próximas opciones/);
  const url=new URL(full.body.match(/class="ag-alternatives"[^]*?href="([^"]+)"/)[1].replaceAll('&amp;','&'),'https://example.test');
  assert.equal(url.searchParams.get('resource'),night);
  assert.equal(url.searchParams.get('nights'),'2');
  assert.equal(url.searchParams.get('date'),plus(tomorrow,2));
  assert.match((await a.client.get(url.pathname+url.search)).body,/<b>15:00<\/b><small>1 libre/);
  assert.match(free.body,/class="ag-switch-day"[^]*?units=3#openings/);
  assert.equal((await access(night,'&nights=91')).status,400);
  const times=(resource,qty)=>a.client.get('/bookings/openings?rules=1&date='+tomorrow+'&resource='+resource+'&'+qty);
  const room=JSON.parse((await times(night,'nights=2')).body);
  assert.equal(room.slots.length,0);
  assert.equal(room.alternatives[0].date,plus(tomorrow,2));
  assert.equal(room.alternatives[0].departure,human(midnight(plus(tomorrow,4))+11*3600));
  const heldTime=JSON.parse((await times(party,'units=3')).body).slots.find(s=>s.time==='10:00');
  assert.equal(heldTime.free,3);
  assert.equal((await times(party,'units=9')).status,400);
  assert.equal((await times(party,'units=3&booking='+held.id+'&revision=1')).status,200);
  assert.equal((await times(night,'nights=1&booking='+held.id+'&revision=1')).status,409);
});

test('disponibilidad · Google ocupado o sin sincronización reciente impide anunciar cupos',async t=>{
  const {a,r,db,g,sync}=await linked(t);
  const url='/bookings?tab=availability&date='+tomorrow+'&resource='+r;
  g.events.set('occupied',{id:'occupied',start:{dateTime:tomorrow+'T10:00:00-05:00'},end:{dateTime:tomorrow+'T11:00:00-05:00'}});
  await sync();
  const day=await a.client.get(url);
  assert.match(day.body,/<b>09:00</);assert.match(day.body,/<b>11:00</);
  assert.doesNotMatch(day.body,/<b>09:30<|<b>10:00<|<b>10:30</);
  const item=resource(db,a.id,r);
  assert.deepEqual(suggest(db,item,{date:tomorrow}),['09:00','11:00','13:00'].map(time=>human(interval(item,{date:tomorrow,time}).start_at)));
  db.run('UPDATE agenda_google SET last_sync=?,next_sync=?',clock()-301,clock()+600);
  const stale=await a.client.get(url);
  assert.match(stale.body,/Falta actualizar Google Calendar/);assert.doesNotMatch(stale.body,/class="ag-openings"|Próximas opciones/);
  assert.deepEqual(suggest(db,item,{date:tomorrow}),[]);
  const noSupply=JSON.parse((await a.client.get('/bookings/openings?rules=1&date='+tomorrow+'&resource='+r)).body);
  assert.deepEqual(noSupply.slots,[]);assert.deepEqual(noSupply.alternatives,[]);
  assert.match(noSupply.reason,/Falta actualizar Google Calendar/);
  assert.equal(g.events.size,1);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
});

test('disponibilidad · WhatsApp revisa una vez por día y al mover excluye solo la reserva propia',async t=>{
  const {a,db,run}=await sample(t);
  const id=saveResource(db,a.id,{...config,name:'Turnos cortos',duration:30,step:5});
  const r=resource(db,a.id,id),date=tomorrow;
  run('create',row(id,{time:'09:00'}));
  run('create',row(id,{time:'09:30'}));
  const own=db.get('SELECT id FROM agenda_bookings WHERE resource_id=? ORDER BY start_at LIMIT 1',id).id;
  let reads=0;
  const source={all(...args){reads++;return db.all(...args);},get(...args){reads++;return db.get(...args);}};
  const expected=availabilityForDay(db,r,date).slots.slice(0,3).map(s=>human(s.start_at));
  assert.equal(expected.length,3);assert.match(expected[0],/10:00$/);
  assert.deepEqual(suggest(source,r,{date}),expected);
  assert.equal(reads,2);
  const moving=suggest(db,r,{date},own);
  assert.match(moving[0],/09:00$/);assert.match(moving[1],/10:00$/);
  const now=midnight(date)+8*3600;
  const daily=Object.fromEntries(Array.from({length:7},(_,n)=>['day'+n,'00:00-24:00']));
  const always=resource(db,a.id,saveResource(db,a.id,{...config,...daily,name:'Guardia',duration:30,step:5}));
  for(const notice of [1,2,21]){
    const selected={...always,notice:notice*1440};
    const next=plus(date,notice);
    reads=0;
    const available=suggest(source,selected,{date},'',now);
    assert.equal(reads,2);
    const times=['08:00','08:05','08:10'].map(time=>interval(selected,{date:next,time},now).start_at);
    assert.deepEqual(available,times.map(human));
    assert.deepEqual(suggest(source,selected,{date},'',now+1),times.map(t=>human(t+300)));
    const check=availabilityForDay(db,selected,date,1,undefined,now);
    assert.equal(check.slots.length,0);
    assert.deepEqual(check.alternatives.map(s=>s.start_at),times);
    assert.deepEqual(suggest(db,{...selected,horizon:notice-1},{date},'',now),[]);
    assert.match(suggest(db,selected,{date:plus(next,1)},'',now)[0],/00:00$/);
  }
  const reopening=plus(date,3);
  run('block',row(always.id,{time:'00:00',until:reopening,end:'00:00'}));
  const choices=suggest(db,always,{date},'',now);
  assert.deepEqual(choices,[0,5,10].map(n=>human(midnight(reopening)+n*60)));
  assert.deepEqual(availabilityForDay(db,always,date,1,1,now).alternatives.map(s=>human(s.start_at)),choices);
  assert.deepEqual(suggest(db,{...always,horizon:2},{date},'',now),[]);
  run('block',row(always.id,{date:reopening,time:'00:00',until:reopening,end:'00:11'}));
  assert.match(suggest(db,always,{date},'',now)[0],/00:15$/);
  assert.equal(db.get("SELECT count(*) n FROM agenda_bookings WHERE source!='block' AND resource_id=?",always.id).n,0);
});

test('atención del negocio · reservas de hoy, cupos pendientes y límites del día local',async t=>{
  const {db,r,a}=await sample(t),start=midnight(tomorrow),now=start+3600;
  const owner={company_id:a.id,kind:'OWNER'},read=at=>attentionToday(db,owner,at);
  const booking=(code,status,source,from,to)=>db.run(
    'INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?,?,?)',
    randomBytes(16).toString('hex'),a.id,r,code,'Nombre privado','Dato privado',from,to,status,source,now,now);
  booking('noche','confirmed','portal',start-3600,now+100);
  booking('curso','confirmed','portal',now+1800,now+2700);
  booking('fuera','confirmed','portal',start+day,start+day+3600);
  booking('bloqueo','confirmed','block',now+200,now+300);
  booking('cancelada','cancelled','portal',now+350,now+390);
  booking('aprobar','pending','whatsapp',now+900,now+1100);
  booking('vencida','pending','whatsapp',start,now);
  assert.deepEqual({...read(now).agenda},{today:2,next:now+1800,pending:1});
  assert.deepEqual({...read(now+2700).agenda},{today:0,next:null,pending:0});
  assert.deepEqual({...read(start+day).agenda},{today:1,next:start+day,pending:0});
  assert.equal(attentionToday(db,{...owner,kind:'AGENCY'},now),null);
  assert.equal(attentionToday(db,{...owner,businessBlocked:true},now),null);
  const home=await a.client.get('/home');
  assert.match(home.body,/data-queue="agenda" href="\/bookings\?tab=pending"/);
  assert.doesNotMatch(home.body,/Nombre privado|Dato privado|data-queue="whatsapp"/);
});

test('atención del negocio · el acceso a la próxima reserva omite bloqueos y conserva su filtro al paginar',async t=>{
  const {a,db,r}=await sample(t);
  const from=midnight(tomorrow);
  for(let i=0;i<30;i++){
    db.run("INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,'',?,?,1,?,?,?,?)",
      randomBytes(16).toString('hex'),a.id,r,'Q'+i,'Turno número '+i,from+i*600,from+i*600+600,
      i===0?'pending':i===1?'cancelled':'confirmed',i===2?'block':'portal',clock(),clock());
  }
  const address='/bookings?tab=next&only=confirmed';
  const page=await a.client.get(address);
  assert.equal(page.status,200);
  assert.match(page.body,/Turno número 3<\/h3>/);
  assert.doesNotMatch(page.body,/Turno número (0|1|2|28)<\/h3>|data-calendar-days/);
  assert.match(page.body,/page=1&amp;only=confirmed/);
  assert.match((await a.client.get(address+'&page=1')).body,/Turno número 28<\/h3>/);
  const pending=(await a.client.get('/bookings?tab=pending')).body;
  assert.doesNotMatch(pending,/data-calendar-days|Turno número 1<\/h3>/);
  assert.match(pending,/Turno número 0<\/h3>/);
  assert.match(pending,/Aprobar reserva/);
  const month='/bookings?tab=day&span=month&date='+tomorrow+'&resource='+r;
  const planner=await a.client.get(month);
  assert.equal(planner.status,200);
  assert.match(planner.body,/29 registros · 1 por confirmar/);
  assert.match(planner.body,/page=1&amp;span=month#agenda-day/);
  assert.match((await a.client.get(month+'&page=1')).body,/Turno número 28<\/h3>/);
  assert.match((await a.client.get(month+'&page=100000')).body,/Turno número 28<\/h3>/);
  assert.equal((await a.client.get(month+'&page=100001')).status,400);
  assert.match(planner.body,/name="after" value="month"/);
  const created=await a.client.post('/bookings/create',row(r,{after:'month',after_scope:'same',after_page:'91'}));
  assert.equal(created.status,303);
  const saved=new URL(created.location,'https://example.test');
  assert.equal(saved.pathname,'/bookings');
  assert.equal(saved.searchParams.get('page'),'1');
  assert.equal(saved.searchParams.get('span'),'month');
  assert.equal(saved.searchParams.get('resource'),r);
  assert.match(saved.hash,/^#booking-[a-f0-9]{32}$/);
  assert.ok((await a.client.get(saved.pathname+saved.search)).body.includes('id="'+saved.hash.slice(1)+'"'));
  const cancel=await a.client.post('/bookings/cancel',{booking:saved.hash.slice(9),revision:1,confirm:'yes',
    after:'confirmed',after_scope:'same',after_page:'1',url:'https://outside.example/'});
  assert.equal(cancel.status,303);
  assert.equal(cancel.location,'/bookings?tab=next&date='+tomorrow+'&saved=cancel&resource='+r+'&only=confirmed&page=1#agenda-result');
  const unknown=await a.client.post('/bookings/create',row(r,{after:'https://outside.example/',after_scope:'other',after_page:'-42'}));
  assert.equal(unknown.status,303);
  assert.match(unknown.location,/^\/bookings\?tab=day&date=/);
  assert.doesNotMatch(unknown.location,/resource=|other|outside|Cliente/);
});

test('horarios · conserva el intento rechazado sin aplicar cambios ni reciclar una revisión vencida',async t=>{
  const {a,r,db}=await sample(t);
  const invalid={...config,id:r,revision:1,name:'Consulta <tarde>',capacity:7,day3:'09:00-12:00, 10:00-13:00'};
  const failed=await a.client.post('/bookings/resource',invalid);
  assert.equal(failed.status,400);
  assert.match(failed.body,/No se guardaron los cambios/);
  assert.match(failed.body,/value="Consulta &lt;tarde&gt;"/);
  assert.match(failed.body,/value="09:00-12:00, 10:00-13:00"/);
  assert.doesNotMatch(failed.body,/<tarde>/);
  assert.equal(resource(db,a.id,r).revision,1);
  const saved=await a.client.post('/bookings/resource',{...config,id:r,revision:1,name:'Turno guardado'});
  assert.equal(saved.status,303);
  const stale=await a.client.post('/bookings/resource',{...invalid,day3:''});
  assert.equal(stale.status,409);
  assert.match(stale.body,/horario guardado más reciente/);
  assert.match(stale.body,/value="Turno guardado"/);
  assert.doesNotMatch(stale.body,/Consulta &lt;tarde&gt;/);
  assert.equal(resource(db,a.id,r).capacity,1);
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,0);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
  const form=await a.client.get('/bookings?tab=settings&new=1');
  assert.match(form.body,/Revisar mi semana/);
  assert.match(form.body,/name="capacity"[^>]+value=""/);
});

test('agenda · el acuse de Google es de solo lectura y pertenece a la misma empresa y revisión',async t=>{
  const w=await linked(t),{a,admin,db,run,r,sync,g}=w;
  const other=await owner(w,'Agenda C',514);
  db.run('UPDATE agenda_google SET lease=?',clock()+120);
  const b=run('create',row(r));
  const path='/bookings/sync-status?items='+b.id;
  const status=async()=>{
    const reply=await a.client.get(path);
    assert.equal(reply.status,200);
    assert.match(reply.headers.get('cache-control'),/no-store/);
    assert.match(reply.headers.get('content-type'),/application\/json/);
    assert.doesNotMatch(reply.body,/Cliente privado|Consultorio|example|fictional|token|contact|event_id|la[a-f0-9]{32}/);
    return JSON.parse(reply.body);
  };
  const before=g.calls.length;
  assert.equal((await w.session().get(path)).status,401);
  assert.equal((await admin.get(path)).status,403);
  assert.equal((await other.client.get(path)).status,404);
  assert.equal((await a.client.post(path,{})).status,405);
  assert.equal((await a.client.get(path+'&company='+other.id)).status,403);
  assert.equal((await a.client.get(path,{headers:{'X-Lumina-Company':other.id}})).status,403);
  for(const extra of [','+b.id,',abc','&items='+b.id,','+Array.from({length:25},()=>randomBytes(16).toString('hex')).join(',')])
    assert.equal((await a.client.get(path+extra)).status,400);
  assert.equal((await a.client.get(path+','+randomBytes(16).toString('hex'))).status,404);
  assert.match((await a.client.get('/bookings?tab=next')).body,/booking-sync\.js/);
  const refreshList=async()=>JSON.parse((await a.client.get('/bookings?tab=next',
    {headers:{Accept:'application/json','X-Lumina-Agenda':'1'}})).body);
  assert.deepEqual(await refreshList(),{reload:true});
  assert.deepEqual(await status(),{connected:true,fresh:true,pending:1,review:false,items:[{id:b.id,revision:1,synced:false}]});
  assert.match((await a.client.get('/bookings?tab=google')).body,/0 de 1<\/strong> con envío confirmado/);
  assert.equal(g.calls.length,before);
  db.run('UPDATE agenda_google SET lease=0');
  await sync();
  assert.deepEqual((await status()).items,[{id:b.id,revision:1,synced:true}]);
  assert.doesNotMatch((await a.client.get('/bookings?tab=next')).body,/booking-sync\.js/);
  assert.match((await refreshList()).html,/Google Calendar · Sincronizada/);
  run('move',{booking:b.id,revision:1,date:tomorrow,time:'11:00'});
  assert.deepEqual((await status()).items,[{id:b.id,revision:2,synced:false}]);
  assert.match((await a.client.get('/bookings?tab=google')).body,/0 de 1<\/strong> con envío confirmado/);
  await sync();
  assert.deepEqual((await status()).items,[{id:b.id,revision:2,synced:true}]);
  disconnect(db,a.id);
  assert.equal((await status()).items[0].synced,false);
  assert.doesNotMatch((await a.client.get('/bookings?tab=google')).body,/con envío confirmado por Google/);
});

test('atención del negocio · Google conectado orienta al dueño sin suponer horarios ni revelar la cuenta',async t=>{
  const w=await portal(t);
  await agency(w);
  const a=await owner(w,'Mi hostal',518),b=await owner(w,'Mi restaurante',519);
  const now=clock();
  w.db.run("INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,lease) VALUES(?,'calendario-interno','token-privado','fixture',?,?)",a.id,now,now+300);
  const current=async()=>await a.client.get('/home');
  const start=await current();
  assert.equal(start.status,200);
  assert.match(start.body,/class="today-calendar" href="\/bookings\?tab=settings"[^]*Google Calendar vinculado[^]*Define horarios y cupos/);
  assert.doesNotMatch(start.body,/token-privado|calendario-interno/);
  assert.doesNotMatch((await b.client.get('/home')).body,/class="today-calendar"/);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_resources').n,0);
  const resource=saveResource(w.db,a.id,{...config,mode:'review'});
  assert.doesNotMatch((await current()).body,/class="today-calendar"/);
  w.db.transaction(()=>change(w.db,a.id,{actor:'test'},'create',row(resource)));
  assert.match((await current()).body,/Hay cambios pendientes de envío/);
  w.db.run('UPDATE agenda_google SET conflict=1 WHERE company_id=?',a.id);
  assert.match((await current()).body,/Horarios que coinciden/);
  w.db.run("UPDATE agenda_google SET failure='Detalle de proveedor privado' WHERE company_id=?",a.id);
  const failed=await current();
  assert.match(failed.body,/class="today-calendar" href="\/bookings\?tab=google"[^]*Revisa Google Calendar/);
  assert.doesNotMatch(failed.body,/Detalle de proveedor privado|token-privado|calendario-interno|Cliente privado/);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_exports WHERE dirty=1').n,1);
});

test('agenda · al crear, mover y cancelar desde el portal se actualiza el mismo evento sin sincronización manual',async t=>{
  const w=await linked(t),{a,db,r,g}=w;
  const google=()=>a.client.get('/bookings?tab=google');
  const empty=await google();
  assert.equal(empty.status,200);
  assert.match(empty.body,/Todavía no hay reservas confirmadas/);
  const other=await owner(w,'Agenda de otro negocio',521);
  const awaitReceipt=async revision=>{
    for(let i=0;i<200;i++){
      const saved=db.get('SELECT synced,dirty FROM agenda_exports WHERE company_id=?',a.id);
      if(saved?.synced===revision&&!saved.dirty)return;
      await delay(10);
    }
    assert.fail('Google no confirmó la revisión '+revision);
  };
  assert.equal((await a.client.post('/bookings/create',row(r))).status,303);
  await awaitReceipt(1);
  assert.equal(g.events.size,1);
  const b=db.get('SELECT * FROM agenda_bookings WHERE company_id=?',a.id);
  const key='la'+b.id;
  const receipt=await google();
  assert.match(receipt.body,/1 de 1<\/strong> con envío confirmado por Google/);
  assert.doesNotMatch(receipt.body,/Cliente privado|fictional-refresh/);
  assert.doesNotMatch((await other.client.get('/bookings?tab=google')).body,/1 de 1|Consultorio/);
  assert.equal((await a.client.post('/bookings/move',{booking:b.id,revision:1,date:tomorrow,time:'11:00'})).status,303);
  await awaitReceipt(2);
  assert.equal(g.events.size,1);
  assert.equal(Date.parse(g.events.get(key).start.dateTime),1000*(b.start_at+3600));
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.endsWith('/events')).length,1);
  assert.equal((await a.client.post('/bookings/cancel',{booking:b.id,revision:2,confirm:'yes'})).status,303);
  await awaitReceipt(3);
  assert.equal(g.events.size,0);
  assert.match((await google()).body,/Todavía no hay reservas confirmadas/);
});

test('agenda · consulta exacta de un comprobante de Google sin datos del cliente, incluso después de mover y cancelar',async t=>{
  const w=await linked(t),{a,admin,db,r,g,run,sync}=w;
  const other=await owner(w,'Otra Agenda',594);
  const member=await colleague(w,a.client,{name:'Equipo',document:documentFor('agenda-check'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  db.run('UPDATE agenda_google SET lease=?',clock()+120);
  const b=run('create',row(r,{contact:'0900000000'}));
  const base='/bookings?tab=google&reference=';
  const read=async(code=b.code,user=a.client)=>{
    const prior=g.calls.length;
    const result=await user.get(base+encodeURIComponent(code));
    assert.equal(result.status,200);
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.equal(g.calls.length,prior);
    assert.doesNotMatch(result.body,/Cliente privado|0900000000|fictional-refresh/);
    return result.body.match(/<section class="ag-panel ag-verify"[\s\S]*?<\/section>/)?.[0]||'';
  };
  assert.match(await read(' #'+b.code.toLowerCase()+' '),/Envío pendiente/);
  const invalid=await read('no soy una referencia');
  assert.match(invalid,/10 caracteres/);assert.doesNotMatch(invalid,/no soy una referencia/);
  assert.match((await a.client.get(base+b.code+'&reference='+b.code)).body,/10 caracteres/);
  const unknown=await read(b.code,other.client);
  assert.match(unknown,/No encontramos ese código/);assert.doesNotMatch(unknown,/Consultorio|Envío pendiente/);
  assert.equal((await member.session.get(base+b.code)).status,403);
  assert.equal((await admin.get(base+b.code)).status,403);
  db.run('UPDATE agenda_google SET lease=0');
  await sync();
  const ack=await read();
  assert.match(ack,/Envío confirmado/);assert.match(ack,/Consultorio/);
  assert.ok(ack.includes('#booking-'+b.id));
  assert.match(ack,/10:00 – 11:00/);
  run('move',{booking:b.id,revision:1,date:tomorrow,time:'11:00'});
  const moved=await read();
  assert.match(moved,/Cambio pendiente/);assert.match(moved,/11:00 – 12:00/);
  assert.doesNotMatch(moved,/Envío confirmado/);
  await sync();
  assert.match(await read(),/Envío confirmado/);
  run('cancel',{booking:b.id,revision:2,confirm:'yes'});
  assert.match(await read(),/Cancelación pendiente/);
  await sync();
  assert.match(await read(),/Cancelación procesada/);
  assert.equal(g.events.size,0);
  disconnect(db,a.id);
  assert.match(await read(),/Sin conexión con Google/);
});

async function enableTeamAgenda({a,admin}){
  const {client,id}=a;
  assert.equal((await client.post('/services/activate',{service:'AI'})).status,303);
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Citas de prueba'})).status,303);
  assert.equal((await admin.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  const url='/assistant/web';
  const access=await planConsent(client,url);
  assert.equal((await client.post(url,{action:'enable',version:'0',origin:'https://agenda.example.test',...access})).status,303);
}

test('agenda · la vista rápida conserva sesión, permisos, negocio, estados y revisión',async t=>{
  const w=await sample(t,{assistant:{aiReady:true}}),{db,a,r,run}=w;
  const other=await owner(w,'Agenda rápida B',585);
  const theirs=saveResource(db,other.id,{...config,name:'Servicio ajeno'});
  const member=await colleague(w,a.client,{name:'Lectura',document:documentFor('agenda-lectura'),'AI.VIEW':'yes'});
  const b=run('create',row(r,{name:'Paciente <ejemplo> & compañía'}));
  const headers={Accept:'application/json','X-Lumina-Agenda':'1'};
  const url='/bookings?tab=day&date='+tomorrow+'&resource='+r+'&span=month';
  const get=(client=a.client,path=url,extra={})=>client.get(path,{headers:{...headers,...extra}});
  const read=async(client,path)=>{
    const reply=await get(client,path);
    assert.equal(reply.status,200);
    assert.match(reply.headers.get('content-type'),/^application\/json/);
    assert.equal(reply.headers.get('cache-control'),'no-store');
    const {html}=JSON.parse(reply.body);
    assert.match(html,/^<div class="ag-space" data-agenda-context=/);
    assert.doesNotMatch(html,/<script|<html|<footer|Servicio ajeno|<ejemplo>/);
    assert.ok((await client.get(path)).body.includes(html));
    return html;
  };
  const availability='/bookings?tab=availability&resource='+r+'&date='+tomorrow+'&time=12%3A00';
  const hourView=await read(a.client,availability);
  assert.match(hourView,/id="openings"/);
  assert.match(hourView,/class="ag-inspection"/);
  assert.doesNotMatch(hourView,/Paciente|agenda-find|<form method="post"/);
  assert.equal((await get(member.session,availability)).status,403);
  assert.equal((await get(a.client,availability+'&time=11%3A00')).status,400);
  assert.equal((await get(a.client,availability+'&contact=x')).status,400);
  assert.equal((await get(a.client,url+'&units=4')).status,400);
  assert.equal((await get(other.client,availability)).status,404);
  const day=await read(a.client,url);
  assert.match(day,/Paciente &lt;ejemplo&gt; &amp; compañía/);
  assert.match(day,/data-calendar-days/);
  assert.match(day,/action="\/bookings\/move"/);
  assert.equal((await get(member.session)).status,403);
  await enableTeamAgenda(w);
  assert.doesNotMatch(await read(member.session,availability),/Preparar reserva|Editar horarios y cupos/);
  assert.doesNotMatch(await read(member.session,url),/action="\/bookings\/(move|cancel|approve)"|tab=google/);
  assert.doesNotMatch(await read(other.client,'/bookings?tab=next'),/Paciente|Consultorio/);
  assert.doesNotMatch(await read(a.client,'/bookings?tab=pending'),/Paciente/);
  for(const [call,status] of [
    [()=>get(a.client,url,{Accept:'text/html'}),403],
    [()=>get(a.client,url,{'X-Lumina-CSRF':other.client.csrf}),403],
    [()=>get(w.session()),401],[()=>get(w.admin),403],
    [()=>get(other.client),404],[()=>get(a.client,url+'&company='+other.id),403],
    [()=>get(a.client,url+'&tab=next'),400],[()=>get(a.client,'/bookings?tab=google'),400],
    [()=>get(a.client,url+'&saved=move'),400],[()=>get(a.client,url+'&contact=privado'),400]
  ]){
    const denied=await call();
    assert.equal(denied.status,status);
    assert.doesNotMatch(denied.body,/ag-space|Paciente|Servicio ajeno/);
  }
  assert.equal(db.get('SELECT count(*) n FROM agenda_log').n,1);
  run('move',{booking:b.id,revision:1,date:tomorrow,time:'11:00'});
  assert.match(await read(a.client,'/bookings?tab=next'),/name="revision" value="2"/);
  db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",a.id);
  for(const client of [a.client,member.session]){
    const denied=await get(client);
    assert.equal(denied.status,423);
    assert.doesNotMatch(denied.body,/Paciente|ag-space/);
  }
});

test('agenda · el equipo busca por nombre o código sin publicar datos ni cambiar reservas',async t=>{
  const w=await sample(t,{assistant:{aiReady:true}}),{db,a,r,run}=w;
  await enableTeamAgenda(w);
  const b=run('create',row(r,{name:'José <Demo> Álvarez',contact:'Contacto que no debe aparecer'}));
  const old=run('create',row(r,{name:'Álvarez prueba',time:'13:00'}));
  const earlier=clock()-4*day;
  db.run("UPDATE agenda_bookings SET start_at=?,end_at=?,status='cancelled' WHERE id=?",earlier,earlier+3600,old.id);
  const other=await owner(w,'Agenda privada B',586);
  const member=await colleague(w,a.client,{name:'Equipo',document:documentFor('agenda-buscar'),'AI.VIEW':'yes'});
  const denied=await colleague(w,a.client,{name:'Otro puesto',document:documentFor('agenda-sin-acceso'),'SOCIAL.VIEW':'yes'});
  const snapshot=()=>JSON.stringify([db.all('SELECT * FROM agenda_bookings'),db.all('SELECT * FROM agenda_log')]);
  const before=snapshot(),url='/bookings/find';
  const send=(client,fields={},path=url)=>client.post(path,{term_text:'alvarez',period:'next',...fields},{headers:{Accept:'application/json'}});
  const result=async(client,fields)=>{
    const resp=await send(client,fields);
    assert.equal(resp.status,200);
    assert.equal(resp.headers.get('cache-control'),'no-store');
    assert.match(resp.headers.get('content-type'),/^application\/json/);
    const {results}=JSON.parse(resp.body);
    assert.doesNotMatch(results,/script|_csrf|Contacto que|<Demo>|<form|<html|name=/);
    return results;
  };
  const next=await result(member.session);
  assert.match(next,/José &lt;Demo&gt; Álvarez/);
  assert.ok(next.includes('href="/bookings/open/'+b.id+'"'));
  assert.ok((await member.session.get('/bookings/open/'+b.id)).location.endsWith('#booking-'+b.id));
  assert.doesNotMatch(next,/Álvarez prueba|Cancelada/);
  const recent=await result(a.client,{period:'recent'});
  assert.match(recent,/Álvarez prueba/);assert.match(recent,/Cancelada/);
  assert.doesNotMatch(recent,/José/);
  const key='# '+db.get('SELECT code FROM agenda_bookings WHERE id=?',old.id).code.toLowerCase();
  assert.match(await result(a.client,{term_text:key}),/Cancelada/);
  assert.match(await result(a.client,{term_text:'#incompleto'}),/10 caracteres/);
  assert.match(await result(a.client,{term_text:' %_ '}),/al menos dos/);
  const plain=await a.client.post(url,{term_text:'jose',period:'next'});
  assert.equal(plain.status,200);assert.ok(plain.body.includes(next));
  for(const fields of [{},{term_text:key}]){
    const mine=await result(other.client,fields);
    assert.match(mine,/Sin coincidencias/);assert.doesNotMatch(mine,/José|Álvarez|Consultorio/);
  }
  for(const client of [denied.session,w.admin])assert.equal((await send(client)).status,403);
  assert.equal((await send(a.client,{_csrf:'vencido'})).status,403);
  assert.equal((await send(a.client,{company:other.id})).status,400);
  assert.equal((await send(a.client,{period:'all'})).status,400);
  assert.equal((await send(a.client,{},url+'?company='+other.id)).status,403);
  assert.equal((await a.client.get(url)).status,405);
  assert.equal(snapshot(),before);
});

test('disponibilidad · explica la hora con las reglas reales, sin apartar cupos ni revelar clientes',async t=>{
  const w=await sample(t),{a,db,run,r}=w;
  const party=saveResource(db,a.id,{...config,name:'Mesas en la terraza',kind:'party',mode:'review',capacity:8});
  const room=saveResource(db,a.id,{...config,name:'Suite familiar',kind:'night',arrival:'15:00',departure:'11:00'});
  const reservation=run('create',row(party,{units:5,name:'Nombre reservado'}));
  db.run("UPDATE agenda_bookings SET status='pending' WHERE id=?",reservation.id);
  run('block',row(r,{time:'11:00',end:'11:30',until:tomorrow,name:'Cierre confidencial'}));
  run('create',row(room,{date:plus(tomorrow,1),nights:1}));
  const count=()=>db.get('SELECT (SELECT count(*) FROM agenda_bookings) AS slots,(SELECT count(*) FROM agenda_log) AS moves,(SELECT count(*) FROM agenda_exports) AS exports');
  const before=count();
  const route=(id,params)=>'/bookings?'+new URLSearchParams({tab:'availability',resource:id,date:tomorrow,...params});
  const expect=async(id,params,kind)=>{
    const answer=await a.client.get(route(id,params));
    assert.equal(answer.status,200);
    assert.equal(answer.headers.get('cache-control'),'no-store');
    assert.doesNotMatch(answer.body,/Nombre reservado|Cierre confidencial|Cliente privado|token-privado|calendario-interno/);
    const explanation=answer.body.match(/<section class="ag-inspection"[^]*?<\/section>/)?.[0];
    assert.ok(explanation?.includes('data-reason="'+kind+'"'),explanation||'Falta la explicación de '+kind);
    return explanation;
  };
  assert.match(await expect(party,{time:'10:00',units:4},'capacity'),/3 cupos libres[\s\S]*grupo necesita 4/);
  assert.match(await expect(party,{time:'10:00',units:3},'available'),/3 cupos libres hasta 11:00[\s\S]*Preparar reserva/);
  assert.match(await expect(r,{time:'10:15'},'rules'),/cada 30 min[\s\S]*Hora libre más cercana · 10:00/);
  assert.match(await expect(r,{time:'11:30'},'rules'),/fuera de los horarios/);
  assert.match(await expect(r,{time:'10:30'},'block'),/equipo bloqueó/);
  assert.match(await expect(r,{time:'10:00'},'available'),/1 cupo libre/);
  assert.match(await expect(room,{nights:2},'capacity'),/2 noches/);
  assert.match(await expect(room,{nights:1},'available'),/1 noche/);
  assert.equal((await a.client.get(route(r,{time:'24:00'}))).status,400);
  assert.equal((await a.client.get(route(r,{time:'11:00'})+'&time=10:00')).status,400);
  const other=await owner(w,'Negocio con otros cupos',581);
  assert.equal((await other.client.get(route(party,{time:'10:00',units:4}))).status,404);
  db.run("INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,lease) VALUES(?,'calendario-interno','token-privado','fixture',?,?)",a.id,clock(),clock()+600);
  const start=midnight(tomorrow)+10*3600;
  db.run('INSERT INTO agenda_busy(company_id,start_at,end_at) VALUES(?,?,?)',a.id,start,start+600);
  assert.match(await expect(party,{time:'09:30',units:1},'google'),/bloqueo de Google Calendar/);
  assert.match(await expect(party,{time:'09:00',units:8},'available'),/8 cupos libres/);
  db.run('UPDATE agenda_google SET last_sync=? WHERE company_id=?',clock()-301,a.id);
  const stale=await a.client.get(route(party,{time:'09:00',units:8}));
  assert.match(stale.body,/Falta actualizar Google Calendar/);
  assert.doesNotMatch(stale.body,/data-reason="available"|Preparar reserva|Hora libre más cercana/);
  assert.deepEqual(count(),before);
});

test('agenda · al abrir el resultado se resuelve su fecha y página vigentes aunque lo hayan movido',async t=>{
  const {db,a,r,run}=await sample(t);
  const b=run('create',row(r,{name:'Equipo de ejemplo'}));
  const find=await a.client.post('/bookings/find',{period:'next',term_text:'equipo de ejemplo'});
  const href=find.body.match(/href="(\/bookings\/open\/[0-9a-f]{32})"/)?.[1];
  assert.equal(href,'/bookings/open/'+b.id);
  const target=plus(tomorrow,2),from=midnight(target);
  run('move',{booking:b.id,revision:1,date:target,time:'15:00'});
  for(let i=0;i<27;i++){
    db.run("INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,'',?,?,1,'cancelled','portal',?,?)",
      randomBytes(16).toString('hex'),a.id,r,'Q'+i,'Turno '+i,from+9*3600,from+10*3600,clock(),clock());
  }
  const jump=await a.client.get(href);
  assert.equal(jump.status,303);
  assert.equal(jump.location,'/bookings?tab=day&date='+target+'&resource='+r+'&page=1#booking-'+b.id);
  const page=await a.client.get(jump.location.split('#')[0]);
  assert.equal(page.status,200);assert.ok(page.body.includes('id="booking-'+b.id+'"'));
  assert.match(page.body,/Equipo de ejemplo/);
});

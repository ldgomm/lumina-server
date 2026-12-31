import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {priorWalletTrial, agency,colleague,documentFor,owner,portal,password } from './helpers.mjs';
import { fakeLoyalty } from './loyalty-fixture.mjs';
import { getSession } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/access/accounts.mjs';
import { openDatabase } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/database.mjs';
import { walletDates,walletCalendar } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/wallet-dates.mjs';
import { workspaceTasks } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/production/workspace-tasks.mjs';
import { rankTasks } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/task-search.mjs';
import { uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';

const pin=(client,key,intent='pin',extra={})=>client.post('/actions/pins',{key,intent,...extra});
const results=html=>[...html.matchAll(/<li class="directory-row"[^>]+data-task="([^"]+)"([^>]*)>/g)].filter(([,key,attrs])=>!attrs.includes('hidden')).map(([,key])=>key);
const homePins=html=>html.match(/<section class="personal-tasks".*?<\/section>/s)?.[0]||'';
const session=(w,client)=>getSession(w.db,client.cookie.split('=')[1]);
const walletStatus={key:'TRIAL_ACTIVE',today:'2027-01-10',companyId:uuid(),trial:{used:true,lastDay:'2027-02-10'},scheduledOn:null};

async function trialWorld(t) {
  t.mock.timers.enable({apis:['Date'],now:new Date('2027-01-10T16:00:00Z')});
  const native=await fakeLoyalty(t),w=await portal(t,native.origin,{platformToken:native.platformToken}),client=w.session();
  const document=documentFor('4.0 calendario'),r=await client.post('/register',{company:'Café de la Plaza',name:'Dueña',document,ruc:document+'001',phone:'0991234567',password,consent:'yes'});
  assert.equal(r.status,303);await client.get('/welcome');await client.post('/welcome',{service:'LATER'});await client.get('/plans/wallet');
  return {...w,client,id:w.db.get('SELECT id FROM companies').id};
}

test('task search ranks natural Spanish, respects groups and ignores accents',()=>{
  const tasks=[
    {key:'sale',title:'Abrir Caja',group:'wallet',detail:'Registra una venta.',terms:'registrar venta'},
    {key:'design',title:'Diseñar la tarjeta',group:'wallet',detail:'Elige los colores.',terms:'diseño sellos'},
    {key:'review',title:'Revisar una entrega',group:'studio',detail:'Revisa piezas de video.',terms:'revisar vídeo'},
  ],pins=new Set(['design']);
  const find=(q,group='')=>rankTasks(tasks,q,group,pins).map(row=>row.key);
  assert.deepEqual(find('¿Cómo puedo registrar una venta?'),['sale']);
  assert.deepEqual(find('  VíDEO '),['review']);assert.deepEqual(find('diseñar','pinned'),['design']);
  assert.deepEqual(find('vídeo','wallet'),[]);assert.deepEqual(find(''),['sale','design','review']);
});

test('search renders real destinations, filters without JS and escapes arbitrary text',async t=>{
  const w=await portal(t),b=await owner(w,'Taller Prueba','tasks-search');
  const page=await b.client.get('/actions?q=revisar+un+v%C3%ADdeo');assert.equal(page.status,200);
  assert.deepEqual(results(page.body),['review']);assert.equal((await b.client.get('/content?view=reviews')).status,200);
  const empty=await b.client.get('/actions?q=%3Cimg%20onerror%3D1%3E&group=studio');
  assert.deepEqual(results(empty.body),[]);assert.doesNotMatch(empty.body,/<img onerror/);
  assert.ok((await b.client.get('/actions?group=pinned')).body.includes('Aún no tienes atajos'));
  assert.equal((await w.session().get('/actions')).location,'/login');
});

test('pinned tasks survive a new session and duplicate or concurrent submissions',async t=>{
  const w=await portal(t),b=await owner(w,'Taller Prueba','tasks-pins');
  for(const r of await Promise.all([pin(b.client,'team'),pin(b.client,'profile'),pin(b.client,'team')]))assert.equal(r.status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM workspace_pins').n,2);
  const newSession=w.session();assert.equal((await newSession.post('/login',{document:documentFor('negociotasks-pins@example.test'),password})).status,303);
  const home=homePins((await newSession.get('/home')).body);assert.match(home,/href="\/team"/);assert.match(home,/href="\/account"/);
  const removed=await pin(newSession,'team','unpin',{group:'pinned'});assert.match(removed.location,/group=pinned/);
  assert.equal((await pin(newSession,'team','unpin')).status,303);
  assert.deepEqual(results((await b.client.get('/actions?group=pinned')).body),['profile']);
});

test('personal pins and search permissions stay with the person and business',async t=>{
  const w=await portal(t),b=await owner(w,'Primero','tasks-first'),other=await owner(w,'Segundo','tasks-second');
  const m=await colleague(w,b.client,{name:'Editora',document:documentFor('tasks-editor'),'SOCIAL.VIEW':'yes'});
  assert.equal((await pin(b.client,'team')).status,303);
  assert.deepEqual(results((await other.client.get('/actions?group=pinned')).body),[]);
  let body=(await m.session.get('/actions')).body;
  assert.doesNotMatch(body,/data-task="(?:payments|counter|team|subscription|new-content|hours|bookings|calendar-sync|assistant-plan|assistant-web|combos)"/);assert.match(body,/data-task="review"/);
  assert.equal((await pin(m.session,'team')).status,403);
  assert.equal((await pin(m.session,'review')).status,303);
  w.db.run("DELETE FROM grants WHERE account_id=? AND scope='SOCIAL'",m.id);
  body=(await m.session.get('/actions')).body;assert.doesNotMatch(body,/data-task="review"/);
  assert.doesNotMatch(homePins((await m.session.get('/home')).body),/view=reviews/);
  assert.equal((await pin(m.session,'review')).status,403);
});

test('pin writes require CSRF and a current authorized key, never a client destination',async t=>{
  const w=await portal(t),b=await owner(w,'Taller Prueba','tasks-csrf');
  assert.equal((await pin(b.client,'profile','pin',{_csrf:'incorrecto'})).status,403);
  assert.equal((await pin(b.client,'https://example.test/')).status,403);
  assert.equal((await pin(b.client,'team','replace')).status,400);
  assert.equal((await b.client.get('/actions/pins?key=team')).status,405);
  const r=await pin(b.client,'profile','pin',{returnTo:'https://example.test',q:'cuenta'});
  assert.equal(r.location,'/actions?q=cuenta&pin=added&task=profile');
  assert.equal(w.db.get('SELECT count(*) n FROM workspace_pins').n,1);
});

test('a held business can still find billing and cannot enter operations through a pin',async t=>{
  const w=await portal(t),b=await owner(w,'Taller Prueba','tasks-hold');
  await pin(b.client,'review');
  w.db.run("INSERT INTO business_controls(company_id,state,reason,revision,updated_at) VALUES(?,'SUSPENDED','Prueba',1,?)",b.id,new Date().toISOString());
  const r=await b.client.get('/actions');assert.equal(r.status,200);
  assert.deepEqual(results(r.body).sort(),['services','subscription','payments','profile','help'].sort());
  assert.doesNotMatch(r.body,/class="task-pin-form"/);assert.equal((await pin(b.client,'review')).status,423);
});

test('agency actions open real agency pages and are separate from business preferences',async t=>{
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Taller Prueba','tasks-agency');
  const page=await admin.get('/actions');assert.equal(page.status,200);
  assert.ok(results(page.body).includes('cut'));assert.ok(results(page.body).includes('google-settings'));
  assert.doesNotMatch(page.body,/data-task="(?:subscription|counter|review|hours|bookings|calendar-sync|assistant-plan|assistant-web|combos)"/);
  for(const match of page.body.matchAll(/<a class="task-destination" href="([^"]+)"/g))assert.equal((await admin.get(match[1])).status,200,match[1]);
  assert.equal((await pin(admin,'cut')).status,303);
  assert.match(homePins((await admin.get('/dashboard')).body),/wallet-outlook/);
  assert.equal((await admin.get('/actions?company='+b.id)).status,403);
  assert.deepEqual(results((await b.client.get('/actions?group=pinned')).body),[]);
});

test('cashier task distinguishes a sale from a redemption-only or withdrawn assignment',async t=>{
  const w=await portal(t),b=await owner(w,'Taller Prueba','tasks-cash');
  const viewer={...session(w,b.client),kind:'COLLABORATOR',grants:[],services:['WALLET']};
  const lookup=cash=>workspaceTasks(w.db,viewer,{cash}).tasks;
  const redeem=lookup({purchases:0,rewards:1}).find(row=>row.key==='counter');
  assert.equal(redeem.href,'/cashier');assert.doesNotMatch(redeem.detail+' '+redeem.terms,/venta|compra/);
  assert.match(lookup({purchases:1,rewards:0}).find(row=>row.key==='counter').terms,/venta/);
  assert.ok(!lookup(null).some(row=>row.key==='counter'));viewer.services=[];
  assert.ok(!lookup({purchases:1,rewards:1}).some(row=>row.key==='counter'));
});

test('an unactivated Wallet has no calendar or counter, an activated trial enables both',async t=>{
  const w=await trialWorld(t);
  assert.doesNotMatch((await w.client.get('/plans/wallet')).body,/calendar\.ics/);
  assert.equal((await w.client.get('/plans/wallet/calendar.ics')).status,409);
  assert.ok(!results((await w.client.get('/actions')).body).includes('counter'));
  priorWalletTrial(w.db,w.id);
  assert.equal((await w.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
  assert.deepEqual(results((await w.client.get('/actions?q=registrar+una+venta')).body),['counter']);
  const counter=await w.client.get('/wallet?section=sales');assert.equal(counter.status,200);assert.match(counter.body,/data-task-entry/);
  const plan=await w.client.get('/plans/wallet');assert.match(plan.body,/Añadir a mi calendario/);
  const file=await w.client.get('/plans/wallet/calendar.ics');assert.equal(file.status,200);
  assert.match(file.headers.get('content-type'),/text\/calendar/);assert.match(file.headers.get('content-disposition'),/lumina-wallet\.ics/);
  assert.match(file.body,/DTSTART;VALUE=DATE:20270210\r\n/);assert.doesNotMatch(file.body,/Inicio del plan|Corte previsto|Fecha límite/);
  assert.ok(file.body.includes('CLASS:PRIVATE'));assert.equal((await w.client.get('/plans/wallet/calendar.ics?company='+uuid())).status,403);
  const admin=await agency(w);assert.equal((await admin.get('/plans/wallet/calendar.ics?company='+w.id)).status,403);
  assert.equal((await pin(w.client,'counter')).status,303);
  w.db.run("UPDATE wallet_access SET status='BLOCKED',sealed_token=NULL WHERE company_id=? AND account_id=?",w.id,session(w,w.client).id);
  assert.ok(!results((await w.client.get('/actions')).body).includes('counter'));
  assert.doesNotMatch((await w.client.get('/home')).body,/href="\/wallet\?section=sales"/);

});

test('Wallet exports upcoming confirmed dates in order and keeps events distinct on the same day',()=>{
  const status={...walletStatus,scheduledOn:'2027-02-11',chargeOn:'2027-03-01',renewsOn:'2027-03-01',dueOn:'2027-03-15',dueMinor:306};
  assert.deepEqual(walletDates(status).map(d=>d.key),['trial','start','renew','cut','due']);
  const name='Café de prueba, '.repeat(15)+'\r\nBEGIN:VEVENT';
  const file=walletCalendar(status,name,new Date('2027-01-10T16:12:33Z'));
  assert.equal(file.split('\r\n').filter(line=>line==='BEGIN:VEVENT').length,5);
  assert.ok(file.split('\r\n').every(line=>Buffer.byteLength(line)<=75));
  const uids=file.match(/^UID:.*$/gm);assert.equal(new Set(uids).size,5);assert.deepEqual(walletCalendar(status,name).match(/^UID:.*$/gm),uids);
  assert.deepEqual(walletDates({...status,today:'2027-03-02',dueMinor:0}),[]);
  for(const key of ['UNVERIFIED','SYNCING','RESTRICTED','BUSINESS_BLOCKED'])assert.deepEqual(walletDates({...status,key}),[]);
});

test('existing portal databases gain an empty personal workspace and retain accounts on reopening',()=>{
  const dir=mkdtempSync(join(tmpdir(),'lumina-upgrade-')),file=join(dir,'agency.sqlite');
  try {
    let db=openDatabase(file);
    const stamp=db.get("SELECT checksum FROM lumina_extensions WHERE name='wallet-after-trial'").checksum;
    db.run('DROP TABLE workspace_pins');db.run("DELETE FROM lumina_extensions WHERE name='workspace-pins'");
    db.run("INSERT INTO accounts(id,name,kind,password,email,active) VALUES(?,'Prueba','AGENCY','hash','agency@example.test',1)",walletStatus.companyId);db.close();
    db=openDatabase(file);assert.equal(db.get('SELECT count(*) n FROM workspace_pins').n,0);
    db.run("INSERT INTO workspace_pins VALUES(?,'','profile')",walletStatus.companyId);db.close();
    db=openDatabase(file);assert.equal(db.get('SELECT name FROM accounts').name,'Prueba');assert.equal(db.get('SELECT task_key FROM workspace_pins').task_key,'profile');
    assert.equal(db.get("SELECT checksum FROM lumina_extensions WHERE name='wallet-after-trial'").checksum,stamp);db.close();
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test('quick search uses fresh account permissions, isolated pins and same-session JSON',async t=>{
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Taller Prueba','quick-actions');
  const opt={headers:{Accept:'application/json'}},path='/actions?view=quick';
  const show=async client=>{
    const reply=await client.get(path,opt);
    assert.equal(reply.status,200);
    assert.match(reply.headers.get('cache-control'),/no-store/);
    return JSON.parse(reply.body);
  };
  const first=await show(b.client);
  assert.equal(first.canPin,true);
  assert.ok(first.tasks.every(t=>t.icon && t.groupLabel && t.href.startsWith('/') && !t.href.startsWith('//')));
  assert.ok(!first.tasks.some(t=>t.key==='assistant'||t.group==='agency'));
  for(const key of ['bookings','hours','calendar-sync','assistant-plan','assistant-web','combos']){
    const task=first.tasks.find(t=>t.key===key);
    assert.ok(task,key);
    assert.equal((await b.client.get(task.href.split('#')[0])).status,200,key);
  }
  assert.equal(w.db.get('SELECT count(*) AS n FROM assistant_profiles WHERE company_id=?',b.id).n,0);
  assert.ok((await show(admin)).tasks.some(t=>t.key==='inbox'));
  assert.equal((await b.client.get(path,{headers:{...opt.headers,'X-Lumina-CSRF':admin.csrf}})).status,403);
  assert.equal((await admin.get(path+'&company='+b.id,opt)).status,403);
  const set=async (key,intent)=>b.client.post('/actions/pins?view=quick',{key,intent},opt);
  assert.equal((await set('inbox','pin')).status,403);
  const reply=await set('team','pin');
  assert.equal(reply.status,200);
  assert.deepEqual(JSON.parse(reply.body).pins,['team']);
  assert.deepEqual((await show(admin)).pins,[]);
  assert.deepEqual((await show(b.client)).pins,['team']);
  assert.deepEqual(JSON.parse((await set('team','unpin')).body).pins,[]);
  await b.client.post('/services/activate',{service:'AI'});
  assert.ok((await show(b.client)).tasks.some(t=>t.href==='/assistant'));
  assert.equal((await b.client.get('/assistant')).status,200);
  const colleagueView={...session(w,b.client),kind:'COLLABORATOR',services:['AI'],grants:[{scope:'AI',action:'VIEW'}]};
  const available=()=>workspaceTasks(w.db,colleagueView).tasks.map(x=>x.key);
  assert.ok(available().includes('bookings'));
  assert.ok(!available().some(key=>['assistant','assistant-web','hours','calendar-sync','assistant-plan','combos'].includes(key)));
  colleagueView.grants=[];
  assert.ok(!available().includes('bookings'));
});

test('novedades · la versión del portal, el menú y la ayuda explican los cambios',async t=>{
  const w=await portal(t),admin=await agency(w);
  const home=await admin.get('/help');
  assert.equal(home.status,200);
  assert.match(home.body,/href="\/help#updates"/);
  assert.match(home.body,/id="updates"[\s\S]*Novedades[\s\S]*Versión 12\.1\.0/);
  assert.match(home.body,/Lúmina IA · Catálogo/);
  assert.match(home.body,/Agenda · Reservas/);
  assert.match((await admin.get('/sw.js')).body,/12\.1\.0-1/);
});

test('guías y atajos de atención solo llevan a acciones disponibles en la cuenta actual',async t=>{
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Guías','guide'),other=await owner(w,'Otro','others');
  const guides=async client=>{
    const page=await client.get('/help');
    assert.equal(page.status,200);
    assert.match(page.body,/Soporte prioritario de Wallet/);
    assert.match(page.body,/href="\/actions#task-query"/);
    return page.body.match(/<section class="help-guide"[\s\S]*?<\/section>/)[0];
  };
  const first=await guides(b.client);
  assert.match(first,/Cómo activo WhatsApp/);
  assert.match(first,/Cómo cancelo un servicio/);
  for(const term of ['dar de baja','desactivar servicio','cancelar renovación']){
    const hits=rankTasks(workspaceTasks(w.db,session(w,b.client)).tasks,term,'',new Set());
    assert.equal(hits[0]?.key,'end-service',term);
    assert.equal(hits[0].href,'/services');
  }
  const privateTools=/booking-test|whatsapp-return|#calendar-check/;
  assert.doesNotMatch(first,privateTools);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_profiles').n,0);
  assert.equal((await b.client.post('/services/activate',{service:'AI'})).status,303);
  assert.equal((await b.client.post('/assistant/profile',{revision:'1',offering:'Consulta'})).status,303);
  assert.equal((await admin.post('/admin/businesses/'+b.id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  w.db.run("UPDATE assistant_profiles SET phone_id='401' WHERE company_id=?",b.id);
  const service={kind:'party',mode:'review',name:'Mesas',notice:0,horizon:60,capacity:4,duration:60,step:30,day2:'09:00-17:00'};
  assert.equal((await b.client.post('/bookings/resource',service)).status,303);
  const page=await guides(b.client);
  assert.match(page,/Cuándo vuelve la IA a WhatsApp/);
  assert.match(page,/data-guide-filter/);
  assert.match(page,/por qué no aparece una hora libre/i);
  assert.doesNotMatch(first,/booking-availability|#agenda-find|#assistant-profile|tab=availability/);
  const tools=workspaceTasks(w.db,session(w,b.client));
  for(const [term,key] of [['¿Cuándo vuelve la IA?','assistant-return'],['¿Cómo saber si se creó el evento?','calendar-check'],['Probar una reserva por WhatsApp','booking-test'],
    ['¿Dónde busco una reserva por nombre?','booking-find'],['¿Por qué no aparece una hora?','booking-availability'],['Editar ficha de IA','assistant-sheet']]){
    const best=rankTasks(tools.tasks,term,'',new Set())[0];
    assert.equal(best?.key,key,term);
    assert.ok(page.includes('href="'+best.href+'"'),key);
    const [route,fragment]=best.href.split('#');
    const destination=await b.client.get(route);
    assert.equal(destination.status,200,route);
    if(fragment)assert.ok(destination.body.includes('id="'+fragment+'"'),fragment);
    assert.equal((await pin(b.client,key)).status,303);
    assert.equal((await pin(other.client,key)).status,403);
    if(['booking-find','booking-availability','assistant-sheet'].includes(key))assert.equal((await pin(b.client,key,'unpin')).status,303);
  }
  assert.match(homePins((await b.client.get('/home')).body),/booking-test/);
  const member=await colleague(w,b.client,{name:'Editora',document:documentFor('guide-colleague'),'SOCIAL.VIEW':'yes'});
  const collaborator=await guides(member.session);
  assert.doesNotMatch(collaborator,/Mi suscripción|plans\/assistant|bookings|assistant|planes|cobros|Cómo cancelo un servicio/i);
  assert.doesNotMatch(await guides(other.client),privateTools);
  const agencyGuide=await guides(admin);
  assert.match(agencyGuide,/admin\/assistant/);
  assert.doesNotMatch(agencyGuide,privateTools);
  w.db.run("UPDATE agenda_resources SET mode='manual' WHERE company_id=?",b.id);
  w.db.run("UPDATE assistant_profiles SET phone_id=NULL WHERE company_id=?",b.id);
  const reduced=await guides(b.client);
  assert.doesNotMatch(reduced,/booking-test|whatsapp-return/);
  assert.match(reduced,/#calendar-check/);
  assert.deepEqual(workspaceTasks(w.db,session(w,b.client)).pinned.map(t=>t.key),['calendar-check']);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_bookings').n,0);
  w.db.run("INSERT INTO business_controls(company_id,state,reason,revision,updated_at) VALUES(?,'SUSPENDED','Prueba',1,?)",b.id,new Date().toISOString());
  const blocked=await guides(b.client);
  assert.doesNotMatch(blocked,/assistant|bookings|combos|requests/);
  assert.match(blocked,/estado de tus servicios/);
});

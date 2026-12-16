import test from 'node:test';
import assert from 'node:assert/strict';
import { agency, colleague, documentFor, owner, portal } from './helpers.mjs';
import { greeting } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/production/business-day.mjs';
import { balanceCard } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/day-panels.mjs';
import { event, now, uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';

async function setup(t){
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-16T18:00:00Z')});
  const w=await portal(t),admin=await agency(w),business=await owner(w,'Taller de prueba','416',{name:'María Torres'});
  assert.equal((await admin.post('/agency/businesses/verify?company='+business.id)).status,303);
  return {...w,...business,admin};
}
async function order(w,title='Una campaña de invierno'){
  const r=await w.client.post('/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'3',title,phone:'0991234567'});
  assert.equal(r.status,303);
  return r.location.split('/').at(-1);
}
function piece(w,id,status,title){
  const key=uuid();
  w.db.run(`INSERT INTO pieces(id,company_id,request_id,title,service,status,observations,created_at)
    VALUES(?,?,?,?,'VIDEO',?,'',?)`,key,w.id,id,title,status,now());
  return key;
}
const board=async client=>{
  const page=await client.get('/home');
  assert.equal(page.status,200);
  return page.body;
};

test('Mi negocio utiliza la fecha y la hora de Ecuador continental',async t=>{
  const date=hour=>new Date('2027-01-01T'+hour+':00Z');
  for(const [time,text] of [['04:59','Buenas noches'],['10:00','Buenos días'],['16:59','Buenos días'],['17:00','Buenas tardes'],['00:00','Buenas noches']]){
    assert.equal(greeting('María Torres',date(time)),text+', María');
  }
  const w=await setup(t),home=await board(w.client);
  assert.match(home,/<title>Mi negocio · Lúmina Digital/);
  assert.match(home,/<h1>Buenas tardes, María<\/h1>/);
  assert.match(home,/business-home\.css/);
  assert.match(home,/aria-controls="workspace-nav" aria-pressed="false"/);
  const admin=await w.admin.get('/home?company='+w.id);
  assert.doesNotMatch(admin.body,/class="db-board"|db-payments|Buenas tardes, María/);
});

test('dos videos para aprobar en un pedido dan dos accesos y solo un asunto prioritario',async t=>{
  const w=await setup(t),id=await order(w);
  const first=piece(w,id,'REVIEW','El primer corte'),second=piece(w,id,'REVIEW','Otra toma');
  piece(w,id,'DELIVERED','Versión ya entregada');
  const home=await board(w.client);
  assert.match(home,/2 videos por revisar/);
  assert.equal((home.match(/data-state="ready"/g)||[]).length,2);
  for(const key of [first,second])assert.ok(home.includes('/requests/'+id+'#piece-'+key));
  assert.doesNotMatch(home,/Versión ya entregada/);
  w.db.run("UPDATE pieces SET status='APPROVED' WHERE id=?",first);
  const updated=await board(w.client);
  assert.match(updated,/1 video por revisar/);
  assert.ok(updated.includes('class="task-action" href="/requests/'+id+'#piece-'+second+'"'));
  w.db.run("UPDATE requests SET status='CANCELLED' WHERE id=?",id);
  assert.doesNotMatch(await board(w.client),/class="db-glass db-pieces"|data-state="ready"/);
});

test('cada colaborador consulta el trabajo de sus áreas sin exponer cobros o aprobaciones',async t=>{
  const w=await setup(t),id=await order(w,'Pedido de producción');
  piece(w,id,'REVIEW','Solo en Contenido');
  const reader=await colleague(w,w.client,{name:'Lector',document:documentFor('416reader'),'SOCIAL.VIEW':'yes'});
  const web=await colleague(w,w.client,{name:'Web',document:documentFor('416web'),'WEB.VIEW':'yes'});
  const extra=await owner(w,'Segundo negocio','416other');
  const read=await board(reader.session);
  assert.match(read,/Solo en Contenido/);
  assert.doesNotMatch(read,/db-balance|db-payments|data-state="ready"|Revisar entrega|Saldo pendiente/);
  for(const c of [web.session,extra.client]){
    const page=await c.get('/home?company='+w.id);
    assert.doesNotMatch(page.body,/Solo en Contenido|Pedido de producción/);
  }
});

test('la actividad del equipo escapa los nombres, limita eventos y omite detalles privados',async t=>{
  const w=await setup(t),id=await order(w);
  const actor=w.db.get("SELECT id FROM accounts WHERE company_id=? AND kind='OWNER'",w.id);
  event(w.db,{...actor,name:'Nombre <prueba>'},w.id,'REQUEST',id,'CAMBIOS_SOLICITADOS','nota reservada');
  event(w.db,{...actor,name:'Dato privado'},w.id,'REQUEST',id,'CLAVE_EDITADA','sin publicar');
  const before=w.db.get('SELECT count(*) AS n FROM audit').n;
  const home=await board(w.client);
  assert.match(home,/Actividad del equipo/);
  assert.match(home,/Nombre &lt;prueba&gt;/);
  assert.match(home,/Pidió cambios/);
  assert.doesNotMatch(home,/nota reservada|<prueba>|Dato privado|CLAVE_EDITADA/);
  assert.equal(w.db.get('SELECT count(*) AS n FROM audit').n,before);
});

test('el panel ordena las próximas grabaciones y deja las pasadas y canceladas fuera del conteo',async t=>{
  const w=await setup(t),id=await order(w);
  const add=(day,status)=>w.db.run(`INSERT INTO visits(id,company_id,request_id,starts_at,place,notes,status,created_at)
    VALUES(?,?,?,?,?,'',?,?)`,uuid(),w.id,id,'2026-12-'+day+'T20:00:00.000Z','Lugar '+day,status,now());
  for(const day of [18,17,19,21,14])add(day,'SCHEDULED');
  add(20,'CANCELLED');
  const home=await board(w.client);
  assert.match(home,/<strong>4<\/strong><span>Próximas visitas/);
  assert.match(home,/Ver las 4/);
  assert.ok(home.includes('Lugar 17')&&home.indexOf('Lugar 17')<home.indexOf('Lugar 18'));
  assert.doesNotMatch(home,/Lugar 14|Lugar 20|Lugar 21/);
});

test('el saldo no disponible, el vencimiento y el abono por verificar son estados distintos',()=>{
  const model={agenda:{days:[],jobs:[]}};
  const draw=summary=>balanceCard({model,walletRead:summary?{account:{summary}}:{unavailable:true}});
  assert.match(draw(),/Saldo no disponible/);
  assert.doesNotMatch(draw(),/\$0,00|Al día/);
  assert.match(draw({balanceMinor:0}),/Al día/);
  const partial=draw({balanceMinor:3200,pendingMinor:1200,nextDueOn:'2027-01-05'});
  assert.match(partial,/\$32,00/);
  assert.match(partial,/\$12,00 en revisión · \$20,00 por informar/);
  assert.match(partial,/5 ene 2027/);
  assert.match(draw({balanceMinor:1500,overdueMinor:300}),/Hay cargos vencidos/);
});

test('los importes por fecha de Web y Maps se agrupan sin crear cargos por abrir el panel',async t=>{
  const w=await setup(t);
  for(const q of ['area=WEB&months=1','area=MAPS&months=12','area=SOCIAL&quantity=3']){
    const payment=await w.client.get('/plans/service?'+q);
    const data=Object.fromEntries([...payment.body.matchAll(/name="(area|months|quantity|request_key|fingerprint)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
    assert.equal((await w.client.post('/plans/service',{...data,consent:'yes',brief:'Nuestra campaña de prueba.'})).status,303);
  }
  const page=await board(w.client),dialog=page.match(/<dialog class="db-pop"[^]*?<\/dialog>/)?.[0];
  assert.ok(dialog);
  const team=page.match(/<ul class="db-timeline"[^]*?<\/ul>/)?.[0]||'';
  assert.equal((team.match(/Confirmó un servicio/g)||[]).length,3);
  assert.doesNotMatch(team,/Creó una solicitud/);
  assert.match(dialog,/1 ene 2027<b>\$12,51/);
  assert.match(dialog,/\$20,00 × 16 de 31 días/);
  assert.match(dialog,/\$50,00 × 16 de 365 días/);
  assert.match(dialog,/Al entregar<b>\$30,00/);
  assert.match(dialog,/href="\/services\/calendar\.ics"/);
  assert.match(page,/href="\/services#sc-agenda" data-db-payments/);
  assert.equal(w.db.get('SELECT count(*) n FROM service_charges').n,0);
});

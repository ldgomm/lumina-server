import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { agency, colleague, documentFor, owner, portal } from './helpers.mjs';

const field=(html,name)=>html.match(new RegExp('name="'+name+'" value="([^"]+)"'))?.[1];
const records=body=>body.match(/<ul class="inbox-records">[\s\S]*?<\/ul>/)?.[0]||'';
const labelLink=(body,title)=>records(body).includes('>'+title+'</a>');
async function setup(t) {
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Taller de prueba','inbox');
  assert.equal((await admin.post('/agency/businesses/verify?company='+b.id)).status,303);
  return {...w,...b,admin};
}
async function job(client,title='Trabajo compartido',channel='SOCIAL',service='VIDEO') {
  const result=await client.post('/requests',{channel,service,type:'CONTENT',quantity:'1',title,brief:'Indicaciones del negocio',phone:'0991234567',request_key:randomUUID()});
  assert.equal(result.status,303);
  const id=result.location.split('/').at(-1);
  return {id,path:'/requests/cases/work/'+id,native:result.location,title};
}
async function ai(w) {
  assert.equal((await w.client.post('/services/activate',{service:'AI'})).status,303);
  assert.equal((await w.client.post('/assistant/profile',{revision:'1',offering:'Mantenimiento semanal'})).status,303);
  return '/requests/cases/ai/'+w.id;
}
async function order(w) {
  assert.equal((await w.admin.post('/plans',{name:'Wallet de muestra',term:'MONTHLY',price:'9.99',WALLET:'1',wallet:'INCLUDED'})).status,303);
  const plan=w.db.get("SELECT id FROM plans WHERE name='Wallet de muestra'").id;
  const res=await w.client.post('/plans/request',{key:randomUUID(),['qty_'+plan]:'1',start_when:'AFTER_TRIAL',notes:'Se solicita un plan para el taller.',phone:'0991234567'});
  assert.equal(res.status,303,Array.from(res.body.matchAll(/<(?:p|div)[^>]*(?:alert|notice|error)[^>]*>([^<]*)/g),m=>m[1]).join(' '));
  return '/requests/cases/order/'+res.location.split('/').at(-1);
}
async function move(client,path,folder,extra={}) {
  const before=await client.get(path);
  assert.equal(before.status,200);
  return client.post(path+'/folder',{version:field(before.body,'version'),folder,...extra});
}
const reply=(client,path,body,extra={})=>client.post(path+'/reply',{body,key:randomUUID(),needs_reply:'yes',...extra});

test('one inbox groups all existing service records for the owner and across clients for the agency',async t=>{
  const w=await setup(t),work=await job(w.client,'Video de temporada'),web=await job(w.client,'Página de reservas','WEB','WEBSITE');
  const sheet=await ai(w),pack=await order(w);
  const other=await owner(w,'Otro comercio','inbox-2'),otherCase=await job(other.client,'Pedido del segundo comercio');
  for(const viewer of [w.admin,w.client]) {
    const list=await viewer.get('/requests');assert.equal(list.status,200);
    if(viewer===w.client)assert.ok(list.body.indexOf('class="case-inbox"')<list.body.indexOf('data-wallet-status='));
    assert.match(list.body,/<h1>Solicitudes<\/h1>/);assert.doesNotMatch(list.body,/Solicitudes de Lúmina IA/);
    for(const path of [sheet,pack,work.path,web.path])assert.ok(records(list.body).includes(path));
    assert.equal(records(list.body).includes(otherCase.path),viewer===w.admin);
    for(const [area,paths] of [['AI',[sheet]],['WALLET',[pack]],['WEB',[web.path]],['SOCIAL',viewer===w.admin?[work.path,otherCase.path]:[work.path]]]){
      const filtered=records((await viewer.get('/requests?area='+area)).body);
      assert.equal((filtered.match(/class="inbox-row"/g)||[]).length,paths.length);
      for(const path of paths)assert.ok(filtered.includes(path));
    }
  }
  assert.equal((await w.admin.get('/admin/assistant?view=CHANGES')).location,'/requests?area=AI&state=CHANGES');
  assert.equal((await w.client.get('/admin/assistant')).status,403);
  assert.ok(records((await w.admin.get('/requests?q=reservas')).body).includes(web.path));
  assert.ok(!records((await w.admin.get('/requests?q=reservas')).body).includes(work.path));
});

test('draft IA stays private, approval updates one case, and the original workflow opens the conversation',async t=>{
  const w=await setup(t),initial=await w.client.get('/requests/new?area=AI');
  assert.equal(initial.status,200);assert.match(initial.body,/Preparar ficha de Lúmina IA/);
  assert.equal((await w.client.post('/services/activate',{service:'AI'})).status,303);
  const path='/requests/cases/ai/'+w.id;
  assert.equal((await w.admin.get(path)).status,404);
  assert.ok(!records((await w.client.get('/requests')).body).includes(path));
  await w.client.post('/assistant/profile',{revision:'1',offering:'Información enviada'});
  assert.match((await w.client.get('/assistant')).body,/Conversación de la solicitud/);
  assert.equal((await reply(w.admin,path,'¿Qué horario prefieres?')).status,303);
  assert.equal((await w.admin.post('/admin/businesses/'+w.id+'/assistant',{revision:'2',decision:'approve'})).status,303);
  assert.equal((records((await w.client.get('/requests?area=AI')).body).match(/class="inbox-row"/g)||[]).length,1);
  const detail=await w.client.get(path);assert.match(detail.body,/¿Qué horario prefieres\?/);assert.match(detail.body,/Aprobada/);
  assert.match((await w.client.get('/assistant')).body,/Editar ficha/);
  assert.doesNotMatch((await w.client.get('/assistant')).body,/id="assistant-profile"/);
});

test('both parties can reply in the same thread; retries are idempotent and identity comes from the session',async t=>{
  const w=await setup(t),r=await job(w.client);
  const message={key:randomUUID(),body:'Consulta sobre <precio> y envío.',needs_reply:'yes',side:'AGENCY',actor_name:'Impostor'};
  const two=await Promise.all([w.client.post(r.path+'/reply',message),w.client.post(r.path+'/reply',message)]);
  assert.deepEqual(two.map(x=>x.status),[303,303]);assert.equal(w.db.get('SELECT count(*) AS n FROM inbox_messages').n,1);
  const first=await w.admin.get(r.path);
  assert.match(first.body,/Consulta sobre &lt;precio&gt;/);assert.doesNotMatch(first.body,/Impostor|<precio>/);
  assert.equal(w.db.get('SELECT side FROM inbox_messages').side,'BUSINESS');
  assert.equal((await w.client.post(r.path+'/reply',{...message,body:'Un mensaje diferente'})).status,409);
  assert.equal((await reply(w.admin,r.path,'Te lo confirmamos mañana.')).status,303);
  assert.match((await w.client.get(r.path)).body,/Te lo confirmamos mañana/);
  assert.ok(records((await w.client.get('/requests?waiting=mine')).body).includes(r.path));
  assert.ok(!records((await w.admin.get('/requests?waiting=mine')).body).includes(r.path));
  assert.equal((await reply(w.client,r.path,'Gracias',{needs_reply:''})).status,303);
  assert.ok(!records((await w.admin.get('/requests?waiting=mine')).body).includes(r.path));
  assert.equal((await reply(w.client,r.path,'Bloqueado',{_csrf:'caducado'})).status,403);
});

test('after 24 hours unanswered work moves ahead of newer items; reading or reiterating does not reset the clock',async t=>{
  const w=await setup(t),old=await job(w.client,'Trabajo que espera'),other=await job(w.client,'Trabajo reciente');
  function age(hours){const at=new Date(Date.now()-hours*3600000).toISOString();w.db.run("UPDATE audit SET happened_at=? WHERE company_id=? AND subject='REQUEST' AND subject_id=?",at,w.id,old.id);return at;}
  age(23.9);assert.ok(!records((await w.admin.get('/requests?waiting=late')).body).includes(old.path));
  const at=age(24.1);
  for(const viewer of [w.client,w.admin]){
    const page=await viewer.get('/requests?waiting=late');assert.ok(records(page.body).includes(old.path));assert.ok(!records(page.body).includes(other.path));
    assert.match(records(page.body),/Sin respuesta · le toca a Lúmina/);
    const normal=records((await viewer.get('/requests')).body);assert.ok(normal.indexOf(old.path)<normal.indexOf(other.path));
    assert.match((await viewer.get(viewer===w.admin?'/dashboard':'/home')).body,/al menos 24 horas sin respuesta/);
  }
  assert.equal((await reply(w.client,old.path,'Sigo a la espera')).status,303);
  assert.equal(w.db.get('SELECT waiting_since FROM inbox_messages').waiting_since,at);
  assert.equal((await reply(w.admin,old.path,'Tengo una pregunta para el taller')).status,303);
  w.db.run(`INSERT INTO audit(company_id,actor_id,actor_name,subject,subject_id,scope,action,details,happened_at)
    SELECT company_id,actor_id,actor_name,subject,subject_id,scope,'MÉTRICAS_REGISTRADAS','',?
    FROM audit WHERE subject='REQUEST' AND subject_id=? LIMIT 1`,new Date().toISOString(),old.id);
  assert.ok(!records((await w.client.get('/requests?waiting=late')).body).includes(old.path));
  assert.ok(records((await w.client.get('/requests?waiting=mine')).body).includes(old.path));
});

test('archive, trash, restore and confirmed removal are independent for the two sides and preserve the service',async t=>{
  const w=await setup(t),r=await job(w.client);
  assert.equal((await move(w.admin,r.path,'archive')).status,303);
  assert.ok(!labelLink((await w.admin.get('/requests')).body,r.title));assert.ok(labelLink((await w.client.get('/requests')).body,r.title));
  assert.ok(labelLink((await w.admin.get('/requests?folder=archive')).body,r.title));
  assert.equal((await reply(w.client,r.path,'Nuevos detalles')).status,303);
  assert.ok(labelLink((await w.admin.get('/requests')).body,r.title));
  const stale=field((await w.client.get(r.path)).body,'version');
  await reply(w.admin,r.path,'Ya revisé los detalles');
  assert.equal((await w.client.post(r.path+'/folder',{folder:'trash',version:stale})).status,409);
  assert.equal((await move(w.client,r.path,'trash')).status,303);
  assert.doesNotMatch(records((await w.client.get('/home')).body),/Trabajo compartido/);
  assert.equal((await reply(w.client,r.path,'Desde la papelera')).status,403);
  await reply(w.admin,r.path,'Un seguimiento');
  assert.ok(labelLink((await w.client.get('/requests?folder=trash')).body,r.title));
  assert.equal((await move(w.client,r.path,'inbox')).status,303);
  assert.ok(labelLink((await w.client.get('/requests')).body,r.title));
  await move(w.client,r.path,'trash');assert.equal((await move(w.client,r.path,'removed')).status,400);
  assert.equal((await move(w.client,r.path,'removed',{confirm:'yes'})).status,303);
  assert.equal((await w.client.get(r.path)).status,404);
  assert.equal((await w.client.get(r.native)).status,200);assert.doesNotMatch((await w.client.get(r.native)).body,/Conversación de la solicitud/);
  assert.match((await w.admin.get(r.path)).body,/Un seguimiento/);
  assert.equal(w.db.get('SELECT status FROM requests WHERE id=?',r.id).status,'NEW');
});

test('company boundaries, read-only agency consultation, collaborator grants and suspension apply to every action',async t=>{
  const w=await setup(t),r=await job(w.client),sheet=await ai(w),elsewhere=await owner(w,'Privado','inbox-private');
  const other=await job(elsewhere.client,'Texto de otro negocio');
  const member=await colleague(w,w.client,{name:'Lectura',document:documentFor('inbox-reader'),'SOCIAL.VIEW':'yes'});
  assert.equal((await member.session.get(r.path)).status,200);
  assert.equal((await member.session.get(sheet)).status,404);
  assert.equal((await reply(member.session,r.path,'Sin permiso')).status,403);
  assert.equal((await member.session.post(r.path+'/folder',{folder:'archive',version:'0'})).status,403);
  assert.equal((await w.client.get(other.path+'?company='+elsewhere.id)).status,404);
  assert.equal((await reply(w.client,other.path,'Otra cuenta')).status,404);
  assert.equal((await w.admin.post(r.path+'/reply?company='+w.id,{body:'Consulta',key:randomUUID()})).status,403);
  assert.doesNotMatch((await w.admin.get(r.path+'?company='+w.id)).body,/Enviar respuesta/);
  assert.equal((await w.admin.post('/agency'+r.path+'/reply?company='+w.id,{body:'Desde administración',key:randomUUID()})).status,303);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id);
  assert.doesNotMatch((await w.admin.get(r.path)).body,/Enviar respuesta/);
  assert.equal((await reply(w.admin,r.path,'Trabajo detenido')).status,423);
  assert.doesNotMatch(records((await w.admin.get('/requests')).body),/Trabajo compartido/);
});

test('Wallet remains actionable in its own agreement, while the business can remove its conversation and the agency can keep replying',async t=>{
  const w=await setup(t),path=await order(w),id=path.split('/').at(-1);
  const native='/plans/orders/'+id;
  assert.match((await w.client.get(native)).body,/Conversación de la solicitud/);
  assert.equal((await reply(w.client,path,'¿Cuándo comienza el plan?')).status,303);
  assert.equal((await move(w.client,path,'trash')).status,303);
  assert.equal((await w.client.get(native)).status,200);
  assert.match((await w.admin.get(path)).body,/¿Cuándo comienza el plan\?/);
  assert.equal((await reply(w.admin,path,'Revisaremos la fecha')).status,303);
  assert.equal(w.db.get('SELECT status FROM package_orders WHERE id=?',id).status,'REQUESTED');
  assert.equal(w.db.get('SELECT count(*) AS n FROM contracts WHERE company_id=?',w.id).n,0);
});

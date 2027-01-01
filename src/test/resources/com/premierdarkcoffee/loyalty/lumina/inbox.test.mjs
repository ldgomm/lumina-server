import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { agency, colleague, documentFor, owner, portal, priorWalletTrial } from './helpers.mjs';

const field=(html,name)=>html.match(new RegExp('name="'+name+'" value="([^"]+)"'))?.[1];
const records=body=>body.match(/<ul class="inbox-records">[\s\S]*?<\/ul>/)?.[0]||'';
const labelLink=(body,title)=>records(body).includes('>'+title+'</a>');
async function setup(t,activeTrial=true) {
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Taller de prueba','inbox',{},{activeTrial});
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
  assert.match((await w.admin.get('/admin/assistant?view=CHANGES')).body,/<h1>Lúmina IA<\/h1>/);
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

function destination(body,pattern) {
  const href=body.match(pattern)?.[1];
  assert.ok(href,'Se esperaba un enlace o formulario de la bandeja');
  return href.replaceAll('&amp;','&');
}
const matchLink=body=>destination(body,/<a class="inbox-match" href="([^"]+)"/);
const backLink=body=>destination(body,/<a class="inbox-back" href="([^"]+)"/);
const urlOf=href=>new URL(href,'http://localhost');

test('message search returns one case and an escaped excerpt around the newest literal accent-insensitive match',async t=>{
  const w=await setup(t),work=await job(w.client),other=await job(w.client,'Otra solicitud');
  await reply(w.client,work.path,'Anterior: código de reserva al 50%_');
  const phrase='Co\u0301digo de reserva al 50%_';
  await reply(w.client,work.path,'👩🏽‍💻 '.repeat(60)+phrase+' <detalle> & precio. '+'Continuación '.repeat(20));
  await reply(w.client,other.path,'Código de reserva al 500');
  const q='codigo de reserva al 50%_',history=w.db.get('SELECT max(seq) AS n FROM inbox_messages WHERE item_id=?',work.id).n;
  const found=records((await w.client.get('/requests?q='+encodeURIComponent(q))).body);
  assert.equal((found.match(/class="inbox-row"/g)||[]).length,1);
  assert.ok(found.includes('<mark>'+phrase+'</mark>')&&found.includes('&lt;detalle&gt; &amp; precio.'));
  assert.doesNotMatch(found,/Anterior|<detalle>|Continuación Continuación Continuación Continuación Continuación/);
  const link=urlOf(matchLink(found)); assert.equal(link.searchParams.get('message'),String(history));
  assert.equal(link.hash,'#mensaje-'+history); assert.ok(!found.includes(other.path));
  assert.equal(records((await w.client.get('/requests?q='+encodeURIComponent('\u0301'))).body),'');
});

test('an exact message link survives new pages and cannot resolve a message from another case',async t=>{
  const w=await setup(t),item=await job(w.client),other=await job(w.client,'Segunda conversación');
  await reply(w.admin,item.path,'Mensaje único del muelle');
  const href=matchLink(records((await w.client.get('/requests?area=SOCIAL&q=muelle')).body));
  const link=urlOf(href),seq=link.searchParams.get('message');
  for(let i=1;i<=32;i++) await reply(w.admin,item.path,'Novedad '+i);
  const thread=await w.client.get(href);assert.equal(thread.status,200);
  assert.match(thread.body,new RegExp('class="inbox-message is-match" id="mensaje-'+seq+'"'));
  assert.match(thread.body,/Mensaje único del muelle/); assert.doesNotMatch(thread.body,/Novedad 32/);
  assert.match(thread.body,/Hay 30 mensajes más recientes/);
  assert.doesNotMatch(thread.body,/class="inbox-composer"/);
  const latest=destination(thread.body,/<a class="" href="([^"]+)">Ir al último mensaje/);
  assert.match(urlOf(latest).hash,/^#mensaje-\d+$/);
  assert.equal(urlOf(latest).searchParams.get('q'),'muelle');
  const last=await w.client.get(latest);
  assert.match(last.body,/Novedad 32/);
  assert.match(last.body,/class="inbox-composer"/);
  const next=destination(thread.body,/<a class="" href="([^"]+)">Más recientes/);
  assert.equal(urlOf(next).searchParams.get('q'),'muelle');assert.equal(urlOf(next).searchParams.get('message'),null);
  assert.match((await w.client.get(next)).body,/Novedad 32/);
  assert.equal((await w.client.get(other.path+'?message='+seq)).status,404);
  assert.equal((await w.client.get(item.path+'?message=-1')).status,400);
});

test('list context keeps its real page across reading, validation, reply and archive, independent of the history page',async t=>{
  const w=await setup(t);
  for(let i=0;i<32;i++) await job(w.client,'Cobertura del café '+i);
  const result=await w.client.get('/requests?area=SOCIAL&q=cafe&view=open&page=600');
  const path=destination(records(result.body),/<a class="request-record inbox-title" href="([^"]+)"/);
  const id=urlOf(path).pathname.split('/').at(-1);assert.equal(urlOf(path).searchParams.get('listPage'),'1');
  const thread=await w.client.get(path+'&return=https://example.invalid/cambio');
  const back=urlOf(backLink(thread.body));assert.equal(back.pathname,'/requests');assert.equal(back.hash,'#solicitud-work-'+id);
  assert.deepEqual(Object.fromEntries(back.searchParams),{area:'SOCIAL',view:'open',q:'cafe',page:'1'});
  const post=destination(thread.body,/<form method="post" action="([^"]+)" class="inbox-composer"/);
  const invalid=await w.client.post(post,{key:randomUUID(),body:''});assert.equal(invalid.status,400);assert.equal(backLink(invalid.body),backLink(thread.body));
  const sent=await w.client.post(post,{key:randomUUID(),body:'Gracias por los detalles.'});assert.equal(sent.status,303);
  const after=await w.client.get(sent.location);assert.equal(backLink(after.body),backLink(thread.body));
  const movePath=destination(after.body,/<form method="post" action="([^"]+\/folder\?[^"]+)"/);
  const moved=await w.client.post(movePath,{version:field(after.body,'version'),folder:'archive'});
  assert.equal(moved.status,303);const dest=urlOf(moved.location);assert.equal(dest.pathname,'/requests');
  assert.deepEqual(Object.fromEntries(dest.searchParams),{area:'SOCIAL',view:'open',q:'cafe',page:'1',saved:'archive'});
  assert.ok(!records((await w.client.get(moved.location)).body).includes(id));
});

test('searching replies respects company, service grants, the selected agency context and personal folders',async t=>{
  const w=await setup(t),native=await job(w.client),sheet=await ai(w),pack=await order(w);
  const other=await owner(w,'Otro taller','inbox-message-scope'),foreign=await job(other.client,'Encargo ajeno');
  for(const path of [native.path,sheet,pack])await reply(w.admin,path,'Seguimiento de la entrega');
  await reply(other.client,foreign.path,'Seguimiento reservado del otro negocio');
  const member=await colleague(w,w.client,{name:'Solo contenidos',document:documentFor('inbox-scope-reader'),'SOCIAL.VIEW':'yes'});
  const ownerRows=records((await w.client.get('/requests?q=seguimiento')).body);
  for(const path of [native.path,sheet,pack])assert.ok(ownerRows.includes(path));
  assert.ok(!ownerRows.includes(foreign.path));
  const allowed=records((await member.session.get('/requests?q=seguimiento')).body);
  assert.equal((allowed.match(/class="inbox-match"/g)||[]).length,1);assert.ok(allowed.includes(native.path));
  assert.doesNotMatch(allowed,/class="inbox-reply"/);
  const partial=await colleague(w,w.client,{name:'Instagram',document:documentFor('inbox-writer-platform'),'INSTAGRAM.VIEW':'yes','INSTAGRAM.REQUEST':'yes'});
  for(const platform of ['INSTAGRAM','TIKTOK'])w.db.run('INSERT INTO request_platforms(company_id,request_id,platform) VALUES(?,?,?)',w.id,native.id,platform);
  assert.ok(!records((await partial.session.get('/requests?waiting=mine')).body).includes(native.path));
  assert.doesNotMatch((await partial.session.get('/home')).body,/class="reply-lane"/);
  const partialList=records((await partial.session.get('/requests?q=seguimiento')).body);assert.ok(partialList.includes(native.path));assert.doesNotMatch(partialList,/class="inbox-reply"/);
  assert.equal((await reply(partial.session,native.path,'Prueba de alcance')).status,403);
  w.db.run("DELETE FROM request_platforms WHERE company_id=? AND request_id=? AND platform='TIKTOK'",w.id,native.id);
  assert.match(records((await partial.session.get('/requests?q=seguimiento')).body),/class="inbox-reply"/);
  assert.equal((await reply(partial.session,native.path,'Confirmado desde Instagram')).status,303);
  const scoped=records((await w.admin.get('/agency/requests?company='+w.id+'&q=seguimiento')).body);
  const href=matchLink(scoped);assert.ok(!scoped.includes(foreign.path));assert.ok(href.startsWith('/agency/requests/cases/'));assert.equal(urlOf(href).searchParams.get('company'),w.id);
  assert.match(backLink((await w.admin.get(href)).body),/^\/agency\/requests\?/);
  await move(w.client,native.path,'trash');
  assert.ok(!records((await w.client.get('/requests?q=seguimiento')).body).includes(native.path));
  assert.ok(records((await w.client.get('/requests?folder=trash&q=seguimiento')).body).includes(native.path));
  assert.ok(records((await w.admin.get('/requests?q=seguimiento')).body).includes(native.path));
});

test('one-tap response filters are real GET links that compose with search and clear when the turn changes',async t=>{
  const w=await setup(t),work=await job(w.client);
  await reply(w.admin,work.path,'Pendiente de confirmar');
  const list=await w.client.get('/requests?area=SOCIAL&q=confirmar');
  const controls=list.body.match(/<nav class="inbox-response"[\s\S]*?<\/nav>/)?.[0];assert.ok(controls);
  const mine=destination(controls,/<a href="([^"]+)">Me toca responder/);
  const late=destination(controls,/<a href="([^"]+)">Sin respuesta/);
  assert.equal(urlOf(mine).searchParams.get('q'),'confirmar');assert.equal(urlOf(late).searchParams.get('area'),'SOCIAL');
  const active=await w.client.get(mine);assert.match(active.body,/aria-current="page">Me toca responder/);
  assert.ok(records(active.body).includes(work.path));assert.equal(records((await w.client.get(late)).body),'');
  const quickReply=destination(records(active.body),/<a class="inbox-reply" href="([^"]+)">Responder/);
  assert.equal(urlOf(quickReply).hash,'#case-reply');assert.equal(urlOf(quickReply).searchParams.get('waiting'),'mine');
  assert.match((await w.client.get(quickReply)).body,/<textarea name="body" id="case-reply"/);
  await reply(w.client,work.path,'Confirmado');const done=await w.client.get(mine);
  assert.equal(records(done.body),'');assert.match(done.body,/Prueba otra palabra del título o de la conversación/);
  assert.ok(records((await w.admin.get('/requests?waiting=mine&q=confirmar')).body).includes(work.path));
});
test('a reader can follow a conversation without inheriting responsibility for a reply',async t=>{
  const w=await setup(t),first=await job(w.client,'Entrega del miércoles');
  await reply(w.admin,first.path,'¿Te sirve el miércoles?');
  const reader=await colleague(w,w.client,{name:'Lectura',document:documentFor('reader-only-410'),'SOCIAL.VIEW':'yes'});
  const list=records((await reader.session.get('/requests')).body);
  assert.ok(list.includes(first.path));
  assert.match(list,/Le toca responder al equipo/);
  assert.doesNotMatch(list,/Te toca responder|#case-reply/);
  assert.equal(records((await reader.session.get('/requests?waiting=mine')).body),'');
  assert.doesNotMatch((await reader.session.get('/home')).body,/class="reply-lane"/);
  assert.ok(records((await w.client.get('/requests?waiting=mine')).body).includes(first.path));
  assert.ok(records((await w.admin.get('/requests?waiting=theirs')).body).includes(first.path));
  assert.equal(records((await w.client.get('/requests?waiting=theirs')).body),'');
});

test('the oldest actionable message comes first and the next link respects the service and text filters',async t=>{
  const w=await setup(t),first=await job(w.client,'Novedades A'),second=await job(w.client,'Novedades B');
  const unrelated=await job(w.client,'Tienda nueva','WEB','WEBSITE');
  for(const [i,r] of [first,unrelated,second].entries()) {
    await reply(w.admin,r.path,'¿Confirmas la fecha?');
    w.db.run('UPDATE inbox_messages SET waiting_since=? WHERE item_id=?',new Date(Date.now()-(3-i)*3600000).toISOString(),r.id);
  }
  const lane=body=>body.match(/<section class="reply-lane"[\s\S]*?<\/section>/)?.[0]||'';
  const home=lane((await w.client.get('/home')).body);
  assert.ok(home.includes(first.path)&&home.includes('3 por responder'));
  const list=records((await w.client.get('/requests?waiting=mine')).body);
  assert.ok(list.indexOf(first.path)<list.indexOf(second.path));
  const origin='?from=inbox&area=SOCIAL&waiting=mine&q=Novedades';
  const post=await w.client.post(first.path+'/reply'+origin,{key:randomUUID(),body:'Confirmado',needs_reply:'yes'});
  assert.equal(post.status,303);
  const after=(await w.client.get(post.location)).body;
  assert.match(after,/id="conversation"><p class="reply-sent" role="status">[\s\S]*?Respuesta enviada/);
  assert.ok(!backLink(after).includes('#solicitud-'));
  const next=lane(after);
  assert.ok(next.includes(second.path)&&next.includes('1 por responder'));
  assert.match(next,/area=SOCIAL&amp;waiting=mine&amp;q=Novedades#case-reply/);
  assert.ok(!next.includes(unrelated.path));
  assert.ok(records((await w.client.get('/requests?waiting=theirs')).body).includes(first.path));
  assert.ok(lane((await w.admin.get('/dashboard')).body).includes(first.path));
  assert.ok(!records((await w.admin.get('/requests?company='+w.id+'&waiting=mine')).body).includes(first.path));
  const done=await w.client.post(second.path+'/reply'+origin,{key:randomUUID(),body:'Confirmado'});
  assert.match((await w.client.get(done.location)).body,/Sin más respuestas pendientes en esta vista/);
});

test('a new message in another tab keeps the draft and requires review, while a network retry is idempotent',async t=>{
  const w=await setup(t),item=await job(w.client);
  const page=(await w.client.get(item.path)).body;
  const draft={key:field(page,'key'),reply_version:field(page,'reply_version'),body:'Antes de las 10 <por favor>',needs_reply:'yes'};
  assert.ok(draft.key&&draft.reply_version);
  assert.equal((await reply(w.admin,item.path,'Podemos ir a las nueve.')).status,303);
  const stale=await w.client.post(item.path+'/reply',draft);
  assert.equal(stale.status,409);
  assert.match(stale.body,/La conversación cambió/);
  assert.match(stale.body,/Podemos ir a las nueve/);
  assert.match(stale.body,/Antes de las 10 &lt;por favor&gt;/);
  assert.equal(field(stale.body,'key'),draft.key);
  assert.equal(w.db.get('SELECT count(*) n FROM inbox_messages').n,1);
  draft.reply_version=field(stale.body,'reply_version');
  for(let i=0;i<2;i++)assert.equal((await w.client.post(item.path+'/reply',draft)).status,303);
  assert.equal(w.db.get('SELECT count(*) n FROM inbox_messages').n,2);
});

test('non-urgent notices leave the request task visible and the owner can navigate without scripts',async t=>{
  const w=await setup(t,false);
  // A fresh month is not the last week of the legacy December entitlement.
  priorWalletTrial(w.db,w.id);
  const choices=(await w.client.get('/requests/new')).body;
  assert.match(choices,/data-wallet-status="TRIAL_ACTIVE" data-attention="false"/);
  assert.match(choices,/class="service-choice" href="\/requests\/new\?area=AI"><span class="service-symbol">/);
  assert.equal(choices.split('Elige un servicio y cuéntanos tu idea.').length,2);
  assert.ok(choices.indexOf('service-choice-grid')<choices.indexOf('data-wallet-status='));
  const form=(await w.client.get('/requests/new?area=SOCIAL')).body;
  assert.ok(form.includes('data-request-preview')&&form.includes('name="quantity"'));
  assert.ok(form.includes('name="preferred"')&&form.includes('Enviar solicitud'));
  assert.match((await w.client.get('/home')).body,/class="mobile-shortcuts"[^>]*>[\s\S]*?href="\/requests"[\s\S]*?>Bandeja<\/span>/);
});

test('Solicitudes · el aviso de fin de prueba próximo sigue visible antes de escoger un servicio',async t=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-28T16:00:00Z')});
  const w=await setup(t);
  priorWalletTrial(w.db,w.id,'2026-11-30');
  const page=await w.client.get('/requests/new');
  assert.equal(page.status,200);
  assert.match(page.body,/data-wallet-status="TRIAL_ACTIVE" data-attention="true"/);
  assert.match(page.body,/Tu prueba termina en 2 días/);
  assert.ok(page.body.indexOf('data-wallet-status=')<page.body.indexOf('service-choice-grid'));
});

test('correo de solicitudes · carpetas por lado, vista previa y acciones desde la lista con versión',async t=>{
  const w=await setup(t),r=await job(w.client,'Nuevo sitio');
  const list=async(client,folder)=>records((await client.get('/requests?folder='+folder)).body);
  assert.ok((await list(w.client,'sent')).includes(r.path));
  assert.ok(!(await list(w.client,'received')).includes(r.path));
  const inbox=await list(w.admin,'received');
  assert.ok(inbox.includes(r.path));assert.match(inbox,/Archivar/);assert.match(inbox,/>Eliminar</);
  assert.ok(!(await list(w.admin,'replies')).includes(r.path));
  assert.equal((await reply(w.admin,r.path,'Ya podemos <revisar>')).status,303);
  assert.match(await list(w.client,'replies'),/Ya podemos &lt;revisar&gt;/);
  assert.ok((await list(w.admin,'sent')).includes(r.path));
  assert.ok(!(await list(w.admin,'replies')).includes(r.path));
  const html=await list(w.client,'received');
  const version=field(html,'version');
  const action=html.match(/action="([^"]+\/folder\?[^"]+)"/)[1].replaceAll('&amp;','&');
  assert.equal((await w.client.post(action,{version,folder:'trash'})).location,'/requests?folder=received&saved=trash');
  assert.match(await list(w.client,'trash'),/Restaurar.*Eliminar definitivamente/s);
  assert.ok(!(await list(w.client,'sent')).includes(r.path));
  assert.ok((await list(w.admin,'sent')).includes(r.path));
  assert.equal((await move(w.client,r.path,'inbox')).status,303);
  assert.ok((await list(w.client,'replies')).includes(r.path));
});

test('los contadores por respuesta conservan carpeta, alcance, texto y estado al cambiar de filtro',async t=>{
  const w=await setup(t),a=await job(w.client,'Menú de hoy'),b=await job(w.client,'Menú de mañana');
  const extra=await job(w.client,'Menú web','WEB','WEBSITE');
  for(const c of [a,extra])await reply(w.admin,c.path,'¿Revisamos las fotos?');
  await reply(w.client,b.path,'¿Nos avisan?');
  w.db.run("UPDATE inbox_messages SET waiting_since=? WHERE item_id=?",new Date(Date.now()-90000000).toISOString(),a.id);
  const counters=async (session,query)=>{
    const r=await session.get('/requests?'+query);
    assert.equal(r.status,200);
    const nav=r.body.match(/<nav class="inbox-response"[^>]*>([\s\S]*?)<\/nav>/)[1];
    return [...nav.matchAll(/<b>(\d+)<\/b>/g)].map(m=>Number(m[1]));
  };
  const q='area=SOCIAL&q=menu&view=open';
  assert.deepEqual(await counters(w.client,q+'&waiting=mine'),[2,1,1,1]);
  assert.deepEqual(await counters(w.client,q+'&waiting=late'),[2,1,1,1]);
  assert.deepEqual(await counters(w.client,q+'&folder=received'),[1,1,0,1]);
  assert.deepEqual(await counters(w.client,'area=SOCIAL&view=closed'),[0,0,0,0]);
  await move(w.client,a.path,'archive');
  assert.deepEqual(await counters(w.client,q),[1,0,1,0]);
  assert.deepEqual(await counters(w.client,q+'&folder=archive'),[1,1,0,1]);
  assert.deepEqual(await counters(w.admin,q),[2,1,1,1]);
  assert.deepEqual(await counters(w.admin,q+'&company='+w.id),[2,0,1,1]);
});

test('atención del negocio · la bandeja prioriza mi turno antes de novedades ajenas a la respuesta',async t=>{
  const w=await setup(t),first=await job(w.client,'Fotos para el jueves');
  await reply(w.admin,first.path,'¿Te sirve a las 10?');
  const newer=await job(w.client,'Otro pedido posterior');
  const older=new Date(Date.now()-1200000).toISOString();
  w.db.run('UPDATE inbox_messages SET waiting_since=?,sent_at=? WHERE item_id=?',older,older,first.id);
  const list=async session=>records((await session.get('/requests')).body);
  const mine=await list(w.client),theirs=await list(w.admin);
  for(const page of [mine,theirs])assert.ok(page.includes(first.path)&&page.includes(newer.path));
  assert.ok(mine.indexOf(first.path)<mine.indexOf(newer.path));
  assert.ok(theirs.indexOf(newer.path)<theirs.indexOf(first.path));
  const late=new Date(Date.now()-90000000).toISOString();
  w.db.run("UPDATE audit SET happened_at=? WHERE subject='REQUEST' AND subject_id=?",late,newer.id);
  const escalation=await list(w.client);
  assert.ok(escalation.indexOf(newer.path)<escalation.indexOf(first.path));
  assert.equal(records((await w.client.get('/requests?waiting=mine')).body).includes(newer.path),false);
});

test('filtrar en la bandeja devuelve solo la vista vigente y aplica sesión, permisos y negocio',async t=>{
  const w=await setup(t),item=await job(w.client,'Taller <prueba>'),sheet=await ai(w);
  const elsewhere=await owner(w,'Privado','inbox-live');
  await job(elsewhere.client,'Solo de otra cuenta');
  const member=await colleague(w,w.client,{name:'Lectura',document:documentFor('inbox-web'),'SOCIAL.VIEW':'yes'});
  const headers={Accept:'application/json','X-Lumina-Inbox':'1'};
  const read=(client,url='/requests',extra)=>client.get(url,{headers:{...headers,...extra}});
  const html=async(client,url)=>{
    const res=await read(client,url);
    assert.equal(res.status,200);
    assert.match(res.headers.get('content-type'),/^application\/json/);
    assert.equal(res.headers.get('cache-control'),'no-store');
    const {html}=JSON.parse(res.body);
    assert.match(html,/^<div class="case-inbox" data-inbox-context=/);
    assert.doesNotMatch(html,/<script|<html|<footer|workspace-chrome|Solo de otra cuenta/);
    const full=await client.get(url);
    assert.ok(full.body.includes(html));
    return html;
  };
  const cross=await read(w.client,'/requests?area=SOCIAL&q=taller&company='+elsewhere.id);
  assert.equal(cross.status,404);
  assert.doesNotMatch(cross.body,/case-inbox|Solo de otra cuenta/);
  const mine=await html(w.client,'/requests?area=SOCIAL&q=taller');
  assert.ok(mine.includes(item.path));
  assert.match(mine,/Taller &lt;prueba&gt;/);
  assert.doesNotMatch(mine,/<prueba>/);
  assert.doesNotMatch(await html(w.client,'/requests?folder=trash'),/Taller &lt;/);
  assert.ok((await html(w.client,'/requests')).includes(sheet));
  const team=await html(member.session,'/requests');
  assert.ok(team.includes(item.path)&&!team.includes(sheet));
  assert.doesNotMatch(team,/Organizar solicitud|\/folder\?/);
  assert.doesNotMatch(await html(w.admin,'/requests?company='+w.id),/\/folder\?/);
  assert.match(await html(w.admin,'/agency/requests?company='+w.id),/\/agency\/requests\/cases\/work\/[^/]+\/folder\?/);
  for(const extra of [{'X-Lumina-CSRF':''},{'X-Lumina-CSRF':elsewhere.client.csrf},{Accept:'text/html'}]){
    const denied=await read(w.client,'/requests',extra);
    assert.equal(denied.status,403);assert.doesNotMatch(denied.body,/case-inbox|Taller/);
  }
  assert.equal((await read(w.session())).status,401);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",w.id);
  for(const client of [w.client,member.session]){
    const denied=await read(client);
    assert.equal(denied.status,423);
    assert.doesNotMatch(denied.body,/case-inbox|Taller/);
  }
});

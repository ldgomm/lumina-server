import assert from 'node:assert/strict';
import test from 'node:test';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {agency,close,colleague,documentFor,listen,owner,portal} from './helpers.mjs';

const pick=(html,name)=>html.match(new RegExp('name="'+name+'" value="([^"]*)"'))?.[1];
const scope=(path,id)=>'/agency'+path+'?company='+id;
async function post(client,path,fields={}){
  const res=await client.post(path,fields);
  assert.equal(res.status,303,path+' '+res.status);
  return res.location;
}
async function setup(t){
  const w=await portal(t),admin=await agency(w),b=await owner(w,'Taller de colores','colors');
  await post(admin,scope('/businesses/verify',b.id));
  return {...w,...b,admin};
}
async function work(w,title='Edición de café'){
  const request=await post(w.client,'/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'1',title,phone:'0991234567'});
  const id=request.split('/').at(-1);
  return {request,id,thread:'/requests/cases/work/'+id};
}
async function piece(w){
  const {request,id}=await work(w);
  await post(w.admin,scope(request+'/state',w.id),{status:'APPROVED'});
  await post(w.admin,scope(request+'/pieces',w.id),{title:'Primera edición'});
  const p=w.db.get('SELECT * FROM pieces WHERE request_id=?',id);
  const path=request+'/pieces/'+p.id;
  await post(w.admin,scope(path+'/edit',w.id),{status:'REVIEW',revision:p.revision});
  return {request,path,p};
}
const summary=async c=>{
  const response=await c.get('/notifications/summary');
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  return JSON.parse(response.body);
};
test('La instalación publica el manifiesto y los iconos reales con ámbito local y CSP estricta',async t=>{
  const w=await portal(t),c=w.session();
  const result=await c.get('/manifest.webmanifest');
  assert.match(result.headers.get('content-type'),/^application\/manifest\+json/);
  const m=JSON.parse(result.body);
  assert.equal(m.display,'standalone');assert.equal(m.scope,'/');assert.equal(m.start_url,'/home');
  assert.deepEqual(m.icons.map(i=>i.sizes),['192x192','512x512']);
  for(const icon of [...m.icons,{src:'/assets/lumina-180.png',sizes:'180x180'}]){
    assert.match(icon.src,/^\/assets\/lumina-\d+\.png$/);
    const image=await fetch(w.origin+icon.src);
    assert.equal(image.headers.get('content-type'),'image/png');
    const data=Buffer.from(await image.arrayBuffer());
    assert.equal(data.readUInt32BE(16)+'x'+data.readUInt32BE(20),icon.sizes);
  }
  for(const path of ['/','/login','/install']){
    const p=await c.get(path);
    assert.equal(p.status,200);assert.match(p.body,/rel="manifest" href="\/manifest.webmanifest"/);
    const csp=p.headers.get('content-security-policy');
    assert.match(csp,/manifest-src 'self'/);assert.match(csp,/worker-src 'self'/);assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
  }
  assert.equal((await c.get('/home')).location,'/login');
});
test('La pantalla sin conexión es pública y no contiene información de sesión',async t=>{
  const w=await setup(t),c=w.session();
  const offline=await c.get('/offline'),worker=await c.get('/sw.js');
  assert.equal(offline.status,200);assert.equal(offline.body,(await w.client.get('/offline')).body);
  assert.match(offline.body,/Sin conexión/);assert.doesNotMatch(offline.body,/lumina-csrf|Taller de colores|<form/);
  assert.match(worker.headers.get('content-type'),/^text\/javascript/);
  assert.equal(worker.headers.get('cache-control'),'no-store');
  assert.match(worker.body,/request\.method!=='GET'/);assert.match(worker.body,/credentials:'omit'/);
  assert.equal((await w.admin.get('/home')).location,'/dashboard');
  assert.match((await w.client.get('/account')).body,/href="\/install"/);
});
test('El contador requiere sesión propia y nunca expone el texto ni el destino del aviso',async t=>{
  const w=await setup(t);await work(w,'Lanzamiento privado del negocio');
  assert.equal((await w.session().get('/notifications/summary')).status,401);
  assert.equal((await w.admin.get('/notifications/summary',{headers:{'X-Lumina-CSRF':'no'}})).status,403);
  assert.equal((await w.admin.get('/notifications?company='+w.id)).status,403);
  assert.equal((await w.client.get('/notifications?kind=billing&kind=x')).status,400);
  assert.equal((await w.admin.get('/notifications?kind=offers')).status,400);
  const data=await summary(w.admin);
  assert.equal(data.count,1);
  assert.deepEqual(Object.keys(data).sort(),['count','partial','recent','session','snapshot']);
  assert.doesNotMatch(JSON.stringify(data),/Lanzamiento|Taller de colores|requests|company/);
  assert.notEqual((await summary(w.client)).session,data.session);
  assert.equal((await w.admin.post('/notifications/read',{_csrf:'x',change:'page'})).status,403);
});
test('Las respuestas abren el mensaje exacto, se pueden volver a marcar y respetan la cuenta',async t=>{
  const w=await setup(t),job=await work(w);
  const other=await owner(w,'Negocio separado','private-bell');
  await post(w.admin,job.thread+'/reply',{key:randomUUID(),body:'Primera respuesta',needs_reply:'yes'});
  const res=await w.client.get('/notifications?kind=messages&q=cafe');
  assert.equal(res.status,200);assert.match(res.body,/Edición de café/);
  const seq=w.db.get('SELECT max(seq) s FROM inbox_messages').s;
  assert.ok(res.body.includes(job.thread+'?message='+seq+'#mensaje-'+seq));
  assert.equal((await w.client.get(job.thread+'?message='+seq)).status,200);
  assert.doesNotMatch((await other.client.get('/notifications')).body,/Edición de café/);
  const fields={key:pick(res.body,'key'),fingerprint:pick(res.body,'fingerprint'),change:'seen',kind:'messages',q:'cafe'};
  assert.equal((await other.client.post('/notifications/read',fields)).status,409);
  assert.equal(await post(w.client,'/notifications/read',fields),'/notifications?kind=messages&q=cafe');
  assert.equal((await summary(w.client)).count,0);
  await post(w.client,'/notifications/read',{...fields,change:'new'});
  assert.equal((await summary(w.client)).count,1);
  await post(w.admin,job.thread+'/reply',{key:randomUUID(),body:'Segunda respuesta'});
  assert.equal((await w.client.post('/notifications/read',fields)).status,409);
});
test('Marcar una página requiere la misma selección y no aprueba una entrega',async t=>{
  const w=await setup(t),{p}=await piece(w);
  const original=await w.client.get('/notifications');
  assert.match(original.body,/#piece-/);
  const revision=pick(original.body,'revision');
  const another=await work(w,'Nuevos diseños');
  await post(w.admin,another.thread+'/reply',{key:randomUUID(),body:'Respuesta adicional'});
  assert.equal((await w.client.post('/notifications/read',{change:'page',revision})).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM attention_seen').n,0);
  const page=await w.client.get('/notifications?kind=deliveries');
  await post(w.client,'/notifications/read',{kind:'deliveries',change:'page',revision:pick(page.body,'revision')});
  assert.equal(w.db.get('SELECT status FROM pieces WHERE id=?',p.id).status,'REVIEW');
  assert.match((await w.client.get('/attention?state=seen')).body,/Edición de café/);
  assert.equal((await summary(w.client)).count,1);
});
test('Los comentarios abren el Estudio y desaparecen si se retira el permiso',async t=>{
  const w=await setup(t),{request,path}=await piece(w);
  const other=await colleague(w,w.client,{name:'Editor de prueba',document:documentFor('reader-bell'),'SOCIAL.VIEW':'yes'});
  await post(w.admin,scope(path+'/comment',w.id),{request_key:randomUUID(),comment:'Revisar <este> inicio'});
  const id=w.db.get('SELECT id FROM piece_comments').id;
  const res=await other.session.get('/notifications?kind=comments');
  assert.match(res.body,/Revisar &lt;este&gt; inicio/);
  assert.ok(res.body.includes(request+'?comment='+id+'#comment-'+id));
  w.db.run('DELETE FROM grants WHERE account_id=?',other.id);
  assert.doesNotMatch((await other.session.get('/notifications')).body,/Revisar &lt;este&gt; inicio/);
  assert.equal((await summary(other.session)).count,0);
  await post(w.client,path+'/comment',{request_key:randomUUID(),comment:'Otra perspectiva'});
  assert.match((await w.admin.get('/notifications?kind=comments')).body,/Otra perspectiva/);
});
test('La agenda de avisos excluye operaciones detenidas y no muestra archivos de otra cuenta',async t=>{
  const w=await setup(t),job=await work(w);
  w.db.run("INSERT INTO visits(id,company_id,request_id,starts_at,place,notes,status,created_at) VALUES(?,?,?,?,?,?,'SCHEDULED',?)",
    randomUUID(),w.id,job.id,new Date(Date.now()+86400000).toISOString(),'Piso dos','',new Date().toISOString());
  const url='/notifications?kind=visits';
  assert.match((await w.client.get(url)).body,/Piso dos/);
  assert.match((await w.admin.get(url)).body,/Taller de colores/);
  w.db.run("INSERT INTO business_controls(company_id,state,updated_at) VALUES(?,'PAUSED',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='PAUSED'",w.id);
  assert.doesNotMatch((await w.admin.get(url)).body,/Taller de colores/);
  assert.equal((await w.client.get('/notifications/summary')).status,423);
});
test('Solo el dueño ve el pago, sin duplicar su transferencia ni generar cargos',async t=>{
  const paymentId=randomUUID(),tenant=randomUUID(),platformToken=randomUUID(),calls=[];
  const account={business:{id:tenant,currency:'USD'},summary:{balanceMinor:0},payments:[{
    id:paymentId,amountMinor:1500,paidOn:new Date().toISOString().slice(0,10),reversed:false,invoiceDescription:'Paquete'}
  ],transferUpdates:[{id:randomUUID(),amountMinor:1500,currency:'USD',reference:'reservada',paymentId,state:'CONFIRMED',changedAt:new Date().toISOString()}]};
  const server=createServer((req,res)=>{
    if(req.url.startsWith('/api/platform/tenants/'+tenant+'/account?')&&req.headers.authorization==='Bearer '+platformToken){
      calls.push(req.url);res.end(JSON.stringify(account));return;
    }
    res.writeHead(503);res.end('{}');
  });
  const origin=await listen(server);t.after(()=>close(server));
  const w=await portal(t,origin,{platformToken}),b=await owner(w,'Pagos privados','payments-bell');
  const other=await colleague(w,b.client,{name:'Equipo de prueba',document:documentFor('only-view'),'SOCIAL.VIEW':'yes'});
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,b.id);
  assert.equal((await summary(b.client)).count,1);
  assert.equal((await summary(other.session)).count,0);
  assert.equal(calls.length,1);assert.match(calls[0],/noticeSnapshot=1/);
  const page=await b.client.get('/notifications?kind=billing');
  assert.match(page.body,/Transferencia confirmada/);assert.doesNotMatch(page.body,/Pago confirmado/);
  account.transferUpdates=[];
  assert.match((await b.client.get('/notifications')).body,/Pago confirmado/);
});
test('La agencia abre la transferencia pendiente y conserva la lectura si falta el saldo',async t=>{
  const tenant=randomUUID(),platformToken=randomUUID();
  const report={tenant,pendingTransfers:2,latestTransfer:{id:randomUUID(),reportedAt:new Date().toISOString()}};
  let rows=[report];
  const server=createServer((req,res)=>{
    if(req.url==='/api/platform/wallet-collections?tenant='+tenant&&req.headers.authorization==='Bearer '+platformToken){
      res.end(JSON.stringify({rows}));return;
    }
    res.writeHead(503);res.end('{}');
  });
  const origin=await listen(server);t.after(()=>close(server));
  const w=await portal(t,origin,{platformToken}),admin=await agency(w),b=await owner(w,'Clínica del río','agency-collection');
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',tenant,b.id);
  const page=await admin.get('/notifications?kind=billing');
  const id=report.latestTransfer.id;
  assert.match(page.body,/2 transferencias por revisar/);
  assert.ok(page.body.includes('/admin/businesses/'+b.id+'/transfers?focus='+id+'#transfer-'+id));
  assert.equal((await summary(admin)).count,1);
  assert.doesNotMatch((await b.client.get('/notifications')).body,/Revisar transferencia/);
  const fields={kind:'billing',change:'seen',key:pick(page.body,'key'),fingerprint:pick(page.body,'fingerprint')};
  await post(admin,'/notifications/read',fields);
  assert.equal((await summary(admin)).count,0);
  rows=[];
  assert.equal((await summary(admin)).partial,true);
  assert.equal((await admin.post('/notifications/read',{...fields,change:'new'})).status,503);
  rows=[report];
  assert.equal((await summary(admin)).count,0);
  report.latestTransfer.id=randomUUID();
  assert.equal((await summary(admin)).count,1);
  assert.equal((await admin.post('/notifications/read',fields)).status,409);
  report.pendingTransfers=0;report.latestTransfer=null;
  assert.equal((await summary(admin)).count,0);
  assert.doesNotMatch((await admin.get('/notifications')).body,/Revisar transferencia/);
});
test('La instalación separa el portal de negocios de las tarjetas de los clientes',async t=>{
  const w=await portal(t);
  const guest=w.session();
  const origin='https://wallet.premierdarkcoffee.com/app';
  for(const [path,destination] of [['/',origin],['/login',origin],['/install',origin+'/install']]){
    const page=await guest.get(path);
    assert.equal(page.status,200);
    const link=page.body.match(/<a [^>]*>/g)?.find(tag=>tag.includes('href="'+destination+'"'));
    assert.ok(link,path);assert.match(link,/rel="noreferrer"/);assert.doesNotMatch(link,/target=/);
    assert.match(page.body,/Lúmina Wallet/);
    assert.match(page.body,/rel="manifest" href="\/manifest.webmanifest"/);
    assert.doesNotMatch(page.body,/\/app\/manifest\.webmanifest/);
  }
  const selector=await guest.get('/install');
  assert.match(selector.body,/PARA NEGOCIOS/);
  assert.match(selector.body,/Lúmina Wallet para clientes/);
  assert.match(selector.body,/href="\/home"/);
  assert.doesNotMatch(selector.body,/\/join\/|#restore=|token=/);
});
test('Los vínculos de dispositivos, la recuperación y la baja se explican sin exponer datos de clientes',async t=>{
  const w=await portal(t);
  const guest=w.session();
  const privacy=await guest.get('/privacy'),terms=await guest.get('/terms'),deletion=await guest.get('/deletion');
  assert.match(privacy.body,/180 días/);assert.match(privacy.body,/tres minutos/);
  assert.match(privacy.body,/desvincular dispositivos/);assert.match(privacy.body,/cumpleaños es opcional/);
  assert.match(terms.body,/cada tarjeta corresponde a su negocio/);
  assert.match(deletion.body,/Quitar de mi Wallet/);
  assert.match(deletion.body,/conserva tu registro y saldo/);
  for(const doc of [privacy,terms,deletion]){
    assert.equal(doc.status,200);
    assert.doesNotMatch(doc.body,/\/api\/pocket|#restore=|lumina-csrf/);
  }
});

const devicePath='/notifications/device';
async function deviceWorld(t){
  const {fakeLoyalty}=await import('./loyalty-fixture.mjs');
  const {browserAlerts}=await import('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/production/browser-alerts.mjs');
  const {randomBytes}=await import('node:crypto');
  const key=randomBytes(32),publicKey=randomBytes(65).toString('base64url');
  const task={sent:[],status:'SENT'};
  const validate=async input=>{
    if(!input)return {publicKey};
    if(task.validate)await task.validate();
    assert.equal(input.validateOnly,true);
    assert.equal(input.ref,'0'.repeat(64));
    return {status:input.key===publicKey?'VALID':'INVALID'};
  };
  const provider=await fakeLoyalty(t,null,{browserPush:validate,collections:tenants=>tenants.map(tenant=>({tenant,pendingTransfers:0}))});
  const w=await portal(t,provider.origin,{platformToken:provider.platformToken},{key});
  const admin=await agency(w),b=await owner(w,'Taller de colores','colors');
  await post(admin,scope('/businesses/verify',b.id));
  const alerts=browserAlerts(w.db,key,async value=>{
    assert.equal(value.validateOnly,false);
    task.sent.push(value);
    return {status:task.status};
  });
  const settings={enabled:true,key:publicKey,timezone:'America/Guayaquil',messages:true,rewards:true,quiet:false,
    subscription:{endpoint:'https://web.push.apple.com/'+randomUUID(),keys:{
      auth:randomBytes(16).toString('base64url'),p256dh:randomBytes(65).toString('base64url')}}};
  const set=(client,overrides={},headers={})=>client.post(devicePath,{...settings,...overrides},{json:true,headers});
  return {...w,...b,admin,alerts,task,settings,set};
}
test('Los avisos fuera de la app requieren sesión, origen, permiso y una suscripción validada',async t=>{
  const w=await deviceWorld(t),a=w.admin;
  assert.equal((await w.session().get(devicePath)).status,401);
  assert.equal((await a.get(devicePath,{headers:{'X-Lumina-CSRF':''}})).status,403);
  assert.equal((await a.get(devicePath+'?company='+w.id)).status,403);
  assert.equal((await w.set(a,{}, {'X-Lumina-CSRF':'fake'})).status,403);
  assert.equal((await w.set(a,{}, {Origin:'https://example.test'})).status,403);
  assert.equal((await w.set(a,{timezone:'No/Existe'})).status,400);
  assert.equal((await w.set(a,{messages:false,rewards:false})).status,400);
  assert.equal((await w.set(a,{key:'x'.repeat(87)})).status,409);
  assert.equal((await w.set(a,{subscription:{endpoint:'file:///etc'}})).status,400);
  assert.equal((await w.set(a)).status,200);
  const info=await a.get(devicePath);
  assert.equal(info.headers.get('cache-control'),'no-store');
  assert.equal(JSON.parse(info.body).enabled,true);
  assert.doesNotMatch(info.body,/endpoint|p256dh|apple\.com/);
  assert.equal((await w.set(w.client)).status,409);
  assert.equal(JSON.parse((await w.client.get(devicePath)).body).enabled,false);
  const row=w.db.get('SELECT * FROM browser_alerts');
  assert.ok(!JSON.stringify(row).includes(w.settings.subscription.keys.auth));
  assert.ok(!JSON.stringify(row).includes(w.settings.subscription.endpoint));
  assert.equal(w.task.sent.length,0);
  await post(a,'/logout');
  assert.equal(w.db.get('SELECT count(*) total FROM browser_alerts').total,0);
});
test('Un aviso vuelve a la conversación permitida y no transmite su texto ni permite redireccionar',async t=>{
  const w=await deviceWorld(t);
  await work(w,'Ya existía antes de activar');
  assert.equal((await w.set(w.admin)).status,200);
  const start=Date.now()+61000;
  assert.equal(await w.alerts.sweep(start),0);
  const job=await work(w,'Visita privada');
  assert.equal(await w.alerts.sweep(start+91000),1);
  const message=w.task.sent[0];
  assert.deepEqual(Object.keys(message).sort(),['key','ref','subscription','validateOnly']);
  assert.match(message.ref,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(message),/privada|Taller de colores|requests/);
  const path='/notifications/open?ref='+message.ref;
  assert.ok((await w.admin.get(path)).location.startsWith(job.thread));
  assert.equal((await w.client.get(path)).location,'/notifications');
  assert.equal((await w.admin.get('/notifications/open?ref=https://example.com')).location,'/notifications');
  assert.equal(await w.alerts.sweep(start+185000),0);
  const page=await w.admin.get('/notifications');
  await post(w.admin,'/notifications/read',{change:'page',revision:pick(page.body,'revision')});
  assert.equal((await w.admin.get(path)).location,'/notifications');
  assert.equal((await w.set(w.admin,{enabled:false})).status,200);
  assert.equal(w.db.get('SELECT count(*) total FROM browser_alerts').total,0);
});
test('Se agrupan novedades tras el silencio y se descartan las suscripciones vencidas',async t=>{
  const w=await deviceWorld(t);
  assert.equal((await w.set(w.admin,{quiet:true})).status,200);
  const start=new Date(Date.now()+86400000);
  start.setUTCHours(3,10,0,0);
  await work(w);
  assert.equal(await w.alerts.sweep(+start),0);
  await work(w,'Segundo trabajo');
  w.task.status='RETRY';
  const day=+start+36000000;
  assert.equal(await w.alerts.sweep(day),0);
  assert.equal(await w.alerts.sweep(day+31000),0);
  assert.equal(w.task.sent.length,1);
  w.task.status='GONE';
  assert.equal(await w.alerts.sweep(day+61000),0);
  assert.equal(w.task.sent.length,2);
  assert.equal(w.db.get('SELECT count(*) total FROM browser_alerts').total,0);
});
test('Los silencios por categoría, accesos vencidos y cambios de sesión se respetan al enviar',async t=>{
  const w=await deviceWorld(t);
  assert.equal((await w.set(w.client,{messages:false})).status,200);
  const job=await work(w);
  await post(w.admin,job.thread+'/reply',{key:randomUUID(),body:'Aviso suprimido'});
  const when=Date.now()+61000;
  assert.equal(await w.alerts.sweep(when),0);
  const posted=await piece(w);
  assert.equal(await w.alerts.sweep(when+92000),1);
  assert.ok((await w.client.get('/notifications/open?ref='+w.task.sent[0].ref)).location.endsWith('#piece-'+posted.p.id));
  w.db.run("UPDATE sessions SET expires_at='2000-01-01T00:00:00Z' WHERE digest IN (SELECT session_digest FROM browser_alerts)");
  assert.equal(await w.alerts.sweep(when+182000),0);
  assert.equal(w.db.get('SELECT count(*) total FROM browser_alerts').total,0);
  w.task.validate=()=>post(w.admin,'/logout');
  assert.equal((await w.set(w.admin)).status,403);
  assert.equal(w.db.get('SELECT count(*) total FROM browser_alerts').total,0);
});

import {usageReport} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/assistant-usage.mjs';
import {provider as fakeGoogle} from './calendar-fixture.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHmac, createHash, randomUUID } from 'node:crypto';
import { initializeRequestedMedia,mediaOptions } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/media-settings.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { portal, owner, agency, colleague, documentFor, planConsent } from './helpers.mjs';
import { assistantProviders } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/providers.mjs';

const hook='/integrations/whatsapp/webhook';
const env={LUMINA_META_APP_ID:'101',LUMINA_META_CONFIG_ID:'102',LUMINA_META_APP_SECRET:'fictional-app-secret',
  LUMINA_META_VERIFY_TOKEN:'fictional-challenge',LUMINA_AI_MODEL:'gpt-6.1-terra',LUMINA_AI_API_KEY:'fictional-api-key'};
const stamp=()=>Math.floor(Date.now()/1000);
const peer='593000000099';
const lines={
  '401':{waba:'201',code:'fake-code-A',display_phone_number:'+1 202 555 0101'},
  '402':{waba:'202',code:'fake-code-B',display_phone_number:'+1 202 555 0102'},
};
function fixture() {
  const f={calls:[],prompts:[],guided:[],intents:[],sends:[],pending:false,coexist:false,codes:[],failSend:false,answerHook:null,
    files:new Map(),downloads:[],read:[],requests:[]};
  const transport=async(input,options)=>{
    const url=new URL(input);
    const file=f.files.get(url.pathname.split('/').at(-1));
    if(file&&url.hostname==='graph.facebook.com'){
      f.requests.push({line:url.searchParams.get('phone_number_id'),auth:options.headers.Authorization});
      if(f.fetchHook)await f.fetchHook();
      return Response.json(file.meta);
    }
    if(url.hostname==='lookaside.fbsbx.com'){
      f.downloads.push({auth:options.headers.Authorization,redirect:options.redirect});
      const data=f.files.get(url.searchParams.get('mid'));
      return new Response(data.bytes,{headers:{'Content-Type':data.meta.mime_type}});
    }
    if(url.hostname==='api.openai.com'&&url.pathname==='/v1/audio/transcriptions'){
      f.read.push({audio:options.body.get('file'),model:options.body.get('model'),auth:options.headers.Authorization});
      return Response.json({text:f.transcript??'Quiero saber los precios'});
    }
    const u=new URL(input),body=options.body && JSON.parse(options.body);
    if (u.hostname==='api.openai.com') {
      if(u.pathname.endsWith('/input_tokens'))return Response.json({input_tokens:400});
      const usage={input_tokens:400,output_tokens:50};
      if(body.text?.format?.name==='guided_reply'){
        f.guided.push(body);
        const tool=JSON.parse(body.input[0].content);
        const answer=tool.type==='atención personal'&&!tool.bloqueVerificado?'Claro. Te dejo con el equipo.':
          tool.bloqueVerificado?'Te comparto los datos.':tool.referencia||
          (tool.type==='saludo'?'¡Hola! Aquí estoy. Muy bien, gracias. ¿En qué te ayudo?':'De acuerdo, dejamos el tema anterior.');
        const result=await f.guideForTest?.(body,tool)??{decision:'seguir',answer};
        return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
      }
      if(body.text?.format?.name==='booking_context'){
        const result=await f.contextForTest?.(body)??{};
        return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
      }
      if(body.text?.format?.name==='booking_intent'){
        f.intents.push(body);
        const result=await f.intentForTest?.(body)??{lookup:'other'};
        return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
      }
      if(body.text?.format?.name==='whatsapp_image'){
        f.read.push(body);
        return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',
          text:JSON.stringify(f.vision??{category:'subject',description:'una parrillada para compartir'})}]}]});
      }
      f.prompts.push(body);
      if (f.answerHook) await f.answerHook();
      const profile=JSON.parse(body.input[0].content);
      const result=f.replyForTest?.(body)??{answer:profile.oferta,handoff:body.input.at(-1).content.includes('cita')};
      return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
    }
    assert.equal(u.hostname,'graph.facebook.com');
    const path=u.pathname.split('/').slice(2).join('/');
    f.calls.push({path,body});
    if (path==='oauth/access_token') {
      const matched=Object.entries(lines).find(([,x])=>x.code===u.searchParams.get('code'));
      return matched?Response.json({access_token:'private-'+matched[0]}):Response.json({}, {status:403});
    }
    const id=options.headers.Authorization?.slice('Bearer private-'.length);
    const line=lines[id];
    if(!line) return Response.json({}, {status:403});
    if(path===line.waba+'/phone_numbers') return Response.json({data:[{id,display_phone_number:line.display_phone_number}]});
    if(path===line.waba+'/subscribed_apps') return Response.json({success:true});
    if(path===id) return Response.json({id,status:f.pending?'PENDING':'CONNECTED',platform_type:'CLOUD_API',is_on_biz_app:f.coexist});
    if(path===id+'/register') {f.codes.push(body.pin);f.pending=false;return Response.json({success:true});}
    if(path===id+'/smb_app_data') return Response.json({request_id:randomUUID()});
    if(path===id+'/messages') {
      f.sends.push({id,body});
      if(f.sendHook)await f.sendHook();
      if(f.failSend) throw Error('connection reset');
      return Response.json({messages:[{id:'accepted-'+f.sends.length}]});
    }
    return Response.json({}, {status:403});
  };
  return {...f,platform:assistantProviders(env,transport),state:f};
}
async function world(t,extra={}) {
  const {platform,state}=fixture();
  const w=await portal(t,undefined,{}, {assistant:platform,...extra});
  return {...w,admin:await agency(w),f:state};
}
async function business(w,index,offering,approved=true) {
  const b=await owner(w,'Negocio '+index,index);
  const lineId=index===1?'401':'402';
  const revision=()=>String(w.db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',b.id).revision);
  const post=async(action,data={})=>b.client.post('/assistant/'+action,{revision:revision(),
    ...action==='replies'&&data.mode==='on'?await planConsent(b.client,'/assistant'):{},...data});
  const link=(id=lineId)=>post('link',{phone_id:id,waba:lines[id].waba,code:lines[id].code});
  assert.equal((await b.client.post('/services/activate',{service:'AI'})).location,'/assistant');
  assert.equal((await post('profile',{offering,details:'Horario de prueba',voice:'Cercano',escalation:'Deriva las citas.'})).status,303);
  const review='/admin/businesses/'+b.id+'/assistant';
  if(approved) assert.equal((await w.admin.post(review,{decision:'approve',revision:revision()})).status,303);
  return {...b,post,link,phone:lineId,revision,review};
}
async function enable(b) {
  assert.equal((await b.link()).status,303);
  assert.equal((await b.post('complete')).status,303);
  assert.equal((await b.post('replies',{mode:'on'})).status,303);
}
const message=(id,body='¿Qué ofrecen?',who=peer)=>({id,type:'text',timestamp:String(stamp()),from:who,text:{body}});
const batch=(phone,messages,change={})=>({object:'whatsapp_business_account',entry:[{id:lines[phone].waba,changes:[
  {field:'messages',value:{messaging_product:'whatsapp',metadata:{phone_number_id:phone},messages,...change}},
]}]});
async function webhook(w,payload,signature) {
  const raw=typeof payload==='string'?payload:JSON.stringify(payload);
  return fetch(w.origin+hook,{method:'POST',headers:{'Content-Type':'application/json','X-Hub-Signature-256':
    signature??'sha256='+createHmac('sha256',env.LUMINA_META_APP_SECRET).update(raw).digest('hex')},body:raw});
}
async function until(check) {
  for(let i=0;i<120;i++) {if(check())return;await delay(15);}
  assert.ok(check(),'worker completed');
}

test('owners explicitly open an empty assistant workspace; missing providers and stale edits cannot turn on replies',async t=>{
  const w=await portal(t,undefined,{}, {assistant:assistantProviders({})}),b=await owner(w,'Taller',9);
  assert.match((await b.client.get('/services')).body,/Preparar Lúmina IA/);
  assert.equal((await b.client.get('/assistant')).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_profiles').n,0);
  assert.equal((await b.client.post('/services/activate',{service:'AI'})).location,'/assistant');
  const page=await b.client.get('/assistant');assert.match(page.body,/Sin vincular/);
  assert.equal((await b.client.post('/assistant/profile',{revision:'1',offering:'Repuestos',_csrf:'bad'})).status,403);
  assert.equal((await b.client.post('/assistant/profile',{revision:'1',offering:'Repuestos'})).status,303);
  assert.equal((await b.client.post('/assistant/profile',{revision:'1',offering:'Cambio viejo'})).status,409);
  assert.equal((await b.client.post('/assistant/replies',{revision:'2',mode:'on'})).status,409);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
  assert.equal((await (await agency(w)).get('/assistant')).status,403);
});

test('Meta authority, unique number, encrypted credentials and opt-in survive cross-company attempts',async t=>{
  const w=await world(t),a=await business(w,1,'Panes'),b=await business(w,2,'Reparaciones');
  assert.equal((await a.post('link',{phone_id:'402',waba:'201',code:lines['401'].code})).status,403);
  assert.equal((await a.post('link',{phone_hint:lines['402'].display_phone_number,waba:'201',code:lines['401'].code})).status,403);
  assert.equal((await a.post('link',{phone_id:'',phone_hint:lines['401'].display_phone_number,waba:'201',code:lines['401'].code})).status,303);
  assert.equal(w.db.get('SELECT phone_id FROM assistant_profiles WHERE company_id=?',a.id).phone_id,'401');
  assert.equal((await a.post('complete')).status,303);
  assert.equal((await a.post('replies',{mode:'on'})).status,303);
  assert.equal((await b.link('401')).status,409);
  assert.equal(w.db.get('SELECT phone_id FROM assistant_profiles WHERE company_id=?',b.id).phone_id,null);
  const row=w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',a.id);
  assert.notEqual(row.sealed_token,'private-401');
  const page=await a.client.get('/assistant');assert.match(page.body,/\+12025550101/);
  assert.ok(!page.body.includes(row.sealed_token)&&!page.body.includes('private-401')&&!page.body.includes(env.LUMINA_META_APP_SECRET));
  assert.equal((await a.client.get('/assistant?company='+b.id)).status,403);
  assert.equal((await a.client.get('/assistant/connect')).headers.get('content-security-policy').includes('connect.facebook.net'),true);
  assert.equal(page.headers.get('content-security-policy').includes('connect.facebook.net'),false);
  const revoke=at=>({object:'whatsapp_business_account',entry:[{id:'100',time:at,changes:[{field:'account_update',value:{event:'PARTNER_REMOVED',waba_info:{waba_id:'201'}}}]}]});
  await webhook(w,revoke(row.linked_at-1));
  assert.equal(w.db.get('SELECT connected FROM assistant_profiles WHERE company_id=?',a.id).connected,1);
  await webhook(w,revoke(row.linked_at));
  assert.equal(w.db.get('SELECT sealed_token FROM assistant_profiles WHERE company_id=?',a.id).sealed_token,null);
});

test('same sender and even the same event ID on two recipient numbers get only that company’s facts and token',async t=>{
  const w=await world(t),a=await business(w,1,'Pan integral a USD 2.'),b=await business(w,2,'Cambio de frenos.');
  await enable(a);await enable(b);
  const preview=await a.post('preview',{question:'¿Qué ofrecen?'});
  assert.equal(preview.status,200);assert.match(preview.body,/Pan integral a USD 2/);assert.equal(w.f.sends.length,0);
  const m=message('wamid.same');
  const responses=await Promise.all([webhook(w,batch('401',[m,m])),webhook(w,batch('402',[m])),webhook(w,batch('401',[m]))]);
  assert.ok(responses.every(r=>r.status===200));
  await until(()=>w.f.sends.length===2);
  await webhook(w,batch('401',[{...m,from_user_id:'EC.12345'}]));
  assert.match(w.f.sends.find(s=>s.id==='401').body.text.body,/Pan integral/);
  assert.match(w.f.sends.find(s=>s.id==='402').body.text.body,/frenos/);
  assert.ok(w.f.prompts.every(p=>p.store===false&&!JSON.stringify(p).includes(peer)));
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_threads').n,2);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages').n,2);
});

test('only exact raw signatures can deliver events; unknown recipients, WABAs, expired events and status-only batches do not call AI',async t=>{
  const w=await world(t),a=await business(w,1,'Menú');await enable(a);
  const query=new URLSearchParams({'hub.mode':'subscribe','hub.challenge':'123','hub.verify_token':env.LUMINA_META_VERIFY_TOKEN});
  assert.equal(await (await fetch(w.origin+hook+'?'+query)).text(),'123');
  query.set('hub.verify_token','wrong');assert.equal((await fetch(w.origin+hook+'?'+query)).status,403);
  const original=batch('401',[message('one')]);
  const sig='sha256='+createHmac('sha256',env.LUMINA_META_APP_SECRET).update(JSON.stringify(original)).digest('hex');
  assert.equal((await webhook(w,JSON.stringify(original)+' ',sig)).status,403);
  original.entry[0].id='999';assert.equal((await webhook(w,original)).status,200);
  await webhook(w,batch('402',[message('unknown')]));
  await webhook(w,batch('401',[{...message('old'),timestamp:String(stamp()-86401)}]));
  await webhook(w,batch('401',[],{statuses:[{id:'receipt',status:'read'}]}));
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages').n,0);assert.equal(w.f.prompts.length,0);
});

test('a human request pauses that thread; an assigned colleague replies on that line and restores automation',async t=>{
  const w=await world(t),a=await business(w,1,'Tortas'),b=await business(w,2,'Zapatos');await enable(a);await enable(b);
  const member=await colleague(w,a.client,{name:'Persona de atención',document:documentFor('human-agent'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  const without=await colleague(w,a.client,{name:'Otro equipo',document:documentFor('other-team'),'SOCIAL.VIEW':'yes'});
  await webhook(w,batch('401',[message('request','Quiero hablar con una persona')]));
  await until(()=>w.f.sends.length===1);
  const th=w.db.get('SELECT * FROM assistant_threads WHERE company_id=?',a.id);
  assert.equal(th.human,1);assert.equal(w.f.prompts.length,0);
  await webhook(w,batch('401',[message('later','Gracias')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='later'").state,'HELD');
  assert.equal((await without.session.get('/assistant')).status,403);
  assert.equal((await b.client.get('/assistant/threads/'+th.id)).status,404);
  assert.equal((await member.session.post('/assistant/profile',{revision:a.revision(),offering:'Otro'})).status,403);
  assert.match((await member.session.get('/assistant/threads/'+th.id)).body,/Gracias/);
  const form={thread:String(th.id),action:'reply',key:randomUUID(),answer:'Soy Ana, ¿qué fecha prefieres?'};
  await member.session.post('/assistant/thread',form);await member.session.post('/assistant/thread',form);
  await until(()=>w.f.sends.length===2);
  assert.equal(w.f.sends[1].body.text.body,form.answer);
  assert.equal((await member.session.post('/assistant/thread',{thread:String(th.id),action:'resume'})).status,303);
  await webhook(w,batch('401',[message('again')]));await until(()=>w.f.sends.length===3);
  assert.equal(w.f.prompts.length,1);
});

test('pause or suspension between inference and sending prevents an outbound reply',async t=>{
  const w=await world(t),a=await business(w,1,'Entrega del taller');await enable(a);
  let finish,started;
  const ready=new Promise(resolve=>{started=resolve;});
  w.f.answerHook=()=>new Promise(resolve=>{finish=resolve;started();});
  await webhook(w,batch('401',[message('inflight')]));await ready;
  await a.post('replies',{mode:'off'});finish();
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='inflight'").state==='SKIPPED');
  w.f.answerHook=null;await a.post('replies',{mode:'on'});
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",a.id);
  await webhook(w,batch('401',[message('blocked')]));
  assert.equal(w.f.sends.length,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages').n,1);
});

test('ambiguous delivery is retained for review instead of sending a second copy; signed receipt reconciles it',async t=>{
  const w=await world(t),a=await business(w,1,'Tarifas del local');await enable(a);w.f.failSend=true;
  const m=message('ambiguous');
  await webhook(w,batch('401',[m]));await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='ambiguous'")?.state==='REVIEW');
  const page=await a.client.get('/assistant/threads/'+w.db.get('SELECT id FROM assistant_threads').id);
  assert.match(page.body,/IA pausada por un envío[\s\S]*Entrega sin confirmar[\s\S]*evitar duplicados/);
  assert.doesNotMatch(page.body,/Por solicitud del cliente/);
  await webhook(w,batch('401',[m]));
  assert.equal(w.f.sends.length,1);
  const ref=w.f.sends[0].body.biz_opaque_callback_data;
  await webhook(w,batch('401',[],{statuses:[{id:'outgoing',status:'delivered',biz_opaque_callback_data:ref}]}));
  assert.equal(w.db.get('SELECT state FROM assistant_messages').state,'SENT');
  assert.equal(usageReport(w.db,a.id).periods[0].whatsapp,1);
});

test('coexistence and new Cloud numbers use their separate registration flows; username-only contacts can receive replies',async t=>{
  const w=await world(t),a=await business(w,1,'Cursos'),b=await business(w,2,'Herramientas');
  w.f.coexist=true;await enable(a);
  assert.deepEqual(w.f.calls.filter(c=>c.path.endsWith('/smb_app_data')).map(c=>c.body.sync_type),['smb_app_state_sync','history']);
  assert.deepEqual(w.f.codes,[]);
  w.f.coexist=false;w.f.pending=true;await b.link();
  assert.equal((await b.post('complete')).status,400);
  assert.equal((await b.post('complete',{pin:'123456'})).status,303);
  assert.deepEqual(w.f.codes,['123456']);
  const user='EC.12345678901234567';
  await webhook(w,batch('401',[{...message('bsuid'),from:undefined,from_user_id:user}]));
  await until(()=>w.f.sends.length===1);
  assert.equal(w.f.sends[0].body.recipient,user);assert.equal(w.f.sends[0].body.to,undefined);
});

test('partial sheets survive navigation, empty optional fields, validation errors and stale owner tabs without entering the agency queue',async t=>{
  const w=await world(t),b=await owner(w,'Taller de prueba',31),c=await owner(w,'Otro negocio',32);
  for(const o of [b,c])assert.equal((await o.client.post('/services/activate',{service:'AI'})).status,303);
  const sheet={offering:'',details:'Sábados & domingos\r\nA las 11:00',voice:'De tú',escalation:'Una persona confirma citas.'};
  const saved=await b.client.post('/assistant/draft',{...sheet,revision:'1',sheet_revision:'1'});
  assert.equal(saved.status,200);assert.equal(JSON.parse(saved.body).sheetRevision,2);
  assert.equal((await b.client.post('/assistant/draft',{...sheet,revision:'1',sheet_revision:'1'})).status,200);
  let page=await b.client.get('/assistant');
  assert.match(page.body,/Sábados &amp; domingos\nA las 11:00/);assert.match(page.body,/value="De tú"/);
  assert.ok(!(await c.client.get('/assistant')).body.includes('Sábados &amp; domingos'));
  const route='/admin/businesses/'+b.id+'/assistant';
  assert.equal((await w.admin.get(route)).status,404);
  let bad=await b.client.post('/assistant/profile',{...sheet,offering:'',voice:'Revisar esta voz',revision:'1',sheet_revision:'2',intent:'submit'});
  assert.equal(bad.status,400);assert.match(bad.body,/value="Revisar esta voz"/);assert.match(bad.body,/Una persona confirma citas/);
  const stale=await b.client.post('/assistant/profile',{...sheet,offering:'Taller',details:'Intento de otra pestaña',revision:'1',sheet_revision:'1'});
  assert.equal(stale.status,409);assert.match(stale.body,/Intento de otra pestaña/);assert.match(stale.body,/Sábados &amp; domingos/);
  assert.match(stale.body,/data-use-attempt="details"/);
  assert.doesNotMatch(stale.body,/data-use-attempt="voice"/);
  assert.equal((await w.admin.get(route)).status,404);
  const submitted={...sheet,offering:'Alineación <b> y frenos',voice:'',revision:'1',sheet_revision:'2',intent:'submit'};
  const result=await b.client.post('/assistant/profile',submitted);
  assert.equal(result.location,'/assistant?saved=submitted');
  assert.equal((await b.client.post('/assistant/profile',submitted)).location,result.location);
  page=await b.client.get('/assistant');
  assert.match(page.body,/Alineación &lt;b&gt; y frenos<\/textarea>/);assert.match(page.body,/Sábados &amp; domingos\nA las 11:00/);
  assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE company_id=? AND action='FICHA_ENVIADA_A_REVISIÓN'",b.id).n,1);
  assert.equal((await w.admin.get(route)).status,200);
});

const panel='/admin/assistant';
const businessPanel=b=>panel+'?business='+b.id;
test('panel de agencia · Lúmina IA es independiente de Solicitudes y sus filtros',async t=>{
  const w=await world(t),b=await business(w,1,'Taller',false);
  const menu=body=>body.match(/<nav[^>]+id="workspace-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  const home=menu((await w.admin.get('/dashboard')).body);
  assert.match(home,/<p class="nav-label">Servicios<\/p><a href="\/admin\/assistant">(?:(?!<\/a>)[\s\S])*?<span>Lúmina IA<\/span><\/a>/);
  assert.equal(home.split('>Lúmina IA<').length-1,1);
  assert.match(home,/href="\/requests"/);assert.match(home,/href="\/admin\/agenda-google"/);
  assert.doesNotMatch(home,/href="\/assistant"|href="\/requests\?area=AI"/);
  for(const [path,current] of [[panel,panel],[businessPanel(b),panel],[panel+'?view=PENDING',panel],
    ['/requests','/requests'],['/requests?area=AI','/requests'],['/requests?area=WEB','/requests'],
    ['/requests/cases/ai/'+b.id,'/requests'],[b.review,'/requests'],['/admin/agenda-google','/admin/agenda-google']]){
    const response=await w.admin.get(path);
    assert.equal(response.status,200,path);
    assert.deepEqual([...menu(response.body).matchAll(/<a href="([^"]+)" aria-current="page"/g)].map(m=>m[1]),[current],path);
    if(current===panel){
      assert.match(response.body,/<h1>Lúmina IA<\/h1>/);assert.doesNotMatch(response.body,/case-inbox|Buscar solicitudes|<h1>Solicitudes/);
      assert.equal(response.location,null);assert.equal(response.headers.get('cache-control'),'no-store');
    }
  }
  assert.match((await w.admin.get('/actions')).body,/class="task-destination" href="\/admin\/assistant"/);
  assert.ok((await w.admin.get('/requests?area=AI')).body.includes(b.review));
  assert.equal((await w.admin.post(b.review,{decision:'approve',revision:b.revision()})).status,303);
  assert.ok((await w.admin.get('/requests?area=AI')).body.includes(b.review));
  assert.equal((await w.admin.get('/assistant')).status,403);
  await enable(b);
  assert.match(menu((await b.client.get('/home')).body),/href="\/assistant"/);
  for(const asset of ['assistant-admin.js','assistant-admin.css'])assert.equal((await w.admin.get('/assets/'+asset)).status,200);
});

test('panel de agencia · negocio y número delimitan los mensajes y las búsquedas',async t=>{
  const w=await world(t),a=await business(w,1,'Restaurante'),b=await business(w,2,'Taller');
  await enable(a);await enable(b);
  await webhook(w,batch('401',[message('m-a','¿Tienen mesa? <script>bad()</script>')]));
  await webhook(w,batch('402',[message('m-b','Neumático privado')]));
  await until(()=>w.db.get("SELECT count(*) AS n FROM assistant_messages WHERE state='SENT'").n===2);
  const tid=company=>w.db.get('SELECT id FROM assistant_threads WHERE company_id=?',company.id).id;
  const status=await w.admin.get(panel);
  assert.match(status.body,/\+12025550101/);assert.match(status.body,/\+12025550102/);
  assert.match(status.body,/Líneas conectadas<\/dt><dd>2/);
  assert.doesNotMatch(status.body,/Neumático privado|Tienen mesa|private-40|fake-code|sealed_token/);
  const byPhone=await w.admin.get(panel+'?q=%2B1+202+555+0101');
  assert.match(byPhone.body,/Negocio 1/);assert.doesNotMatch(byPhone.body,/Negocio 2/);
  const view=businessPanel(a)+'&thread='+tid(a);
  const page=(await w.admin.get(view)).body;
  assert.match(page,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);assert.match(page,/class="ia-bubble ia-out"><b>Lúmina IA/);
  assert.doesNotMatch(page,/<script>bad|Neumático privado|Taller|private-40|sealed_token|accepted-1/);
  assert.match((await w.admin.get(businessPanel(a)+'&status=ai&q=%2B593+000+000+099')).body,/593000000099/);
  assert.doesNotMatch((await w.admin.get(businessPanel(a)+'&status=team')).body,/593000000099/);
  assert.equal((await w.admin.get(businessPanel(b)+'&thread='+tid(a))).status,404);
  w.db.run("UPDATE assistant_threads SET phone_id='retired' WHERE id=?",tid(a));
  assert.equal((await w.admin.get(view)).status,404);
  assert.doesNotMatch((await w.admin.get(businessPanel(a))).body,/593000000099/);
});

test('panel de agencia · distingue persona, temporizador del equipo, consulta pendiente y pausa sin reactivar',async t=>{
  const {w,a,thread,human,armed}=await pausedExample(t,'5');
  const url=businessPanel(a)+'&thread='+thread;
  const manual=await w.admin.get(url);
  assert.match(manual.body,/Pidió hablar con el equipo/);assert.match(manual.body,/Retorno previsto/);
  assert.match(manual.body,/Tras responder el equipo<\/dt><dd>5 min/);
  assert.match(manual.body,/Primera respuesta<\/dt><dd>5 min/);
  assert.match(manual.body,/data-ia-due=/);
  await phoneReply(w,'phone-answered');
  const turn=armed(),calls=w.f.calls.length;
  const arm=await w.admin.get(url);
  assert.match(arm.body,new RegExp('data-ia-due="'+(turn.answered_at+300)+'" data-ia-mode="idle"'));
  assert.ok(!arm.body.includes(turn.ticket));
  assert.match((await w.admin.get(panel+'?status=team')).body,/Negocio 1/);
  await webhook(w,batch('401',[message('return','Sigo aquí')]));
  assert.match((await w.admin.get(url)).body,/data-ia-mode="next"/);
  assert.equal(human(),1);assert.deepEqual(armed(),turn);
  w.db.run("UPDATE assistant_pauses SET reason='question' WHERE thread_id=?",Number(thread));
  const last=w.db.get('SELECT since FROM assistant_pauses WHERE thread_id=?',thread).since;
  assert.match((await w.admin.get(url)).body,new RegExp('data-ia-due="'+(last+300)+'"'));
  w.db.run('UPDATE assistant_profiles SET enabled_since=NULL WHERE company_id=?',a.id);
  const off=await w.admin.get(url);assert.doesNotMatch(off.body,/data-ia-due=/);assert.match(off.body,/Respuestas desactivadas/);
  assert.equal(w.f.calls.length,calls);assert.equal(human(),1);
});

test('panel de agencia · sin suplantación, sin borradores y sin acceso mediante scopes o campos manipulados',async t=>{
  const w=await world(t),a=await business(w,1,'Aprobado');
  await enable(a);
  const editor=await colleague(w,a.client,{name:'Editor',document:documentFor('admin-panel-ai'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  for(const client of [a.client,editor.session]){
    assert.equal((await client.get(panel)).status,403);assert.equal((await client.get(businessPanel(a))).status,403);
    assert.doesNotMatch((await client.get('/home')).body,/href="\/admin\/assistant"/);
  }
  const b=await owner(w,'Negocio en borrador','draft-ia');
  await b.client.post('/services/activate',{service:'AI'});
  assert.equal((await w.admin.get(businessPanel(b))).status,404);
  assert.doesNotMatch((await w.admin.get(panel)).body,/Negocio en borrador/);
  assert.equal((await w.admin.get(panel+'?company='+a.id)).status,403);
  assert.equal((await w.admin.get(panel,{headers:{'x-lumina-company':a.id}})).status,403);
  for(const invalid of ['?thread=1','?business=abc','?business='+a.id+'&business='+b.id,'?q=x&q=y','?page=-1','?view=abc','?status=fake'])
    assert.equal((await w.admin.get(panel+invalid)).status,400,invalid);
  assert.equal((await w.admin.post(businessPanel(a),{action:'reply',answer:'Test'})).status,405);
  assert.equal(w.f.sends.length,0);
});

test('panel de agencia · historial paginado, mensajes del equipo una sola vez y clientes con identificador',async t=>{
  const w=await world(t),a=await business(w,1,'Servicios');
  await enable(a);
  for(let i=1;i<=26;i++)w.db.run('INSERT INTO assistant_threads(company_id,phone_id,peer,last_in) VALUES(?,?,?,?)',a.id,'401','EC.'+i,stamp());
  const thread=w.db.get("SELECT id FROM assistant_threads WHERE peer='EC.26'").id;
  for(let i=1;i<=42;i++)w.db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,state,response,received) VALUES(?,?,'TEAM',?,'SENT',?,?)",
    thread,'team:'+i,'texto-'+i,'texto-'+i,stamp());
  const url=businessPanel(a)+'&thread='+thread;
  const page=(await w.admin.get(url)).body;
  assert.match(page,/Siguiente →/);assert.match(page,/EC\.26/);assert.doesNotMatch(page,/\+EC\.26/);
  assert.match(page,/Ver anteriores/);assert.doesNotMatch(page,/>texto-1</);
  assert.equal((page.match(/>texto-41</g)||[]).length,1);
  assert.ok(page.indexOf('>texto-3<')<page.indexOf('>texto-41<'));
  const older=await w.admin.get(url+'&before=3');
  assert.match(older.body,/>texto-1</);assert.doesNotMatch(older.body,/>texto-3</);
  assert.match((await w.admin.get(businessPanel(a)+'&page=1')).body,/EC\.1</);
});

test('the agency sees the submitted sheet from its dashboard, requests changes, and approves only the revision it actually read',async t=>{
  const w=await world(t),b=await business(w,1,'Cortes clásicos',false),c=await business(w,2,'Bicicletas',false);
  assert.match((await w.admin.get('/dashboard')).body,/2 solicitudes esperan tu respuesta/);
  assert.match((await w.admin.get('/requests?area=AI&state=PENDING')).body,new RegExp(b.review));
  assert.match((await w.admin.get('/admin/businesses/'+b.id)).body,new RegExp(b.review));
  assert.equal((await b.client.get('/admin/assistant')).status,403);
  assert.equal((await b.client.post(c.review,{revision:c.revision(),decision:'approve'})).status,403);
  assert.equal((await w.admin.post(b.review,{revision:b.revision(),decision:'approve',_csrf:'bad'})).status,403);
  const original=b.revision();
  assert.equal((await b.post('draft',{sheet_revision:'2',offering:'Borrador privado'})).status,200);
  const ownerView=await b.client.get('/assistant');
  assert.match(ownerView.body,/Ver última ficha enviada[\s\S]*?<dd>Cortes clásicos<\/dd>/);
  assert.match(ownerView.body,/Borrador privado<\/textarea>/);
  const detail=await w.admin.get(b.review);
  assert.match(detail.body,/Cortes clásicos/);assert.doesNotMatch(detail.body,/Borrador privado/);
  assert.equal((await b.post('profile',{sheet_revision:'3',offering:'Cortes y peinados'})).status,303);
  assert.equal((await w.admin.post(b.review,{revision:original,decision:'approve'})).status,409);
  assert.equal((await w.admin.post(b.review,{revision:b.revision(),decision:'changes',note:'Aclara los horarios.'})).status,303);
  assert.match((await b.client.get('/assistant')).body,/Aclara los horarios\./);
  assert.doesNotMatch((await w.admin.get('/requests?area=AI&state=PENDING')).body,new RegExp(b.review));
  assert.match((await w.admin.get('/requests?area=AI&state=CHANGES')).body,new RegExp(b.review));
  assert.equal((await b.post('profile',{offering:'Cortes y peinados',details:'Martes a sábado'})).status,303);
  const decision={revision:b.revision(),decision:'approve'};
  assert.equal((await w.admin.post(b.review,decision)).status,303);
  assert.equal((await w.admin.post(b.review,decision)).status,303);
  assert.match((await w.admin.get('/requests?area=AI&state=APPROVED')).body,new RegExp(b.review));
  assert.doesNotMatch((await w.admin.get('/requests?area=AI&state=PENDING')).body,new RegExp(b.review));
  assert.match((await w.admin.get('/requests?area=AI&state=PENDING')).body,new RegExp(c.review));
  assert.match((await b.client.get('/services')).body,/Lúmina IA aprobada[\s\S]*?href="\/assistant\/connect">Conectar mi WhatsApp/);
});

test('approving never connects a number or starts a chat; verified connection and explicit activation expose the chosen chat link',async t=>{
  const w=await world(t),b=await business(w,1,'Reparación de frenos',false);
  assert.equal((await b.client.get('/assistant/connect')).status,409);
  assert.equal((await b.link()).status,409);assert.equal(w.f.calls.length,0);
  assert.equal((await b.post('replies',{mode:'on'})).status,409);
  await w.admin.post(b.review,{revision:b.revision(),decision:'approve'});
  assert.equal((await b.post('replies',{mode:'on'})).status,409);
  assert.equal((await b.link()).status,303);assert.equal((await b.post('complete')).status,303);
  await webhook(w,batch('401',[message('before-enabled')]));
  assert.equal(w.f.sends.length,0);assert.doesNotMatch((await b.client.get('/assistant')).body,/https:\/\/wa.me\//);
  assert.equal((await b.post('replies',{mode:'on'})).status,303);
  assert.match((await b.client.get('/assistant')).body,/href="https:\/\/wa.me\/12025550101"/);
  assert.equal((await b.post('draft',{sheet_revision:'2',offering:'Trabajo privado en edición'})).status,200);
  await webhook(w,batch('401',[message('after-enabled')]));
  await until(()=>w.f.sends.length===1);assert.match(w.f.sends[0].body.text.body,/Reparación de frenos/);
  assert.equal((await b.post('replies',{mode:'off'})).status,303);
  assert.doesNotMatch((await b.client.get('/assistant')).body,/https:\/\/wa.me\//);
});

test('4.1.0 saved sheets enter review on upgrade; empty drafts and previously operating lines retain their data and delivery state',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    const ext=name=>readFileSync(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/infrastructure/extensions/'+name+'.sql',import.meta.url),'utf8');
    db.exec(`CREATE TABLE companies(id TEXT PRIMARY KEY); CREATE TABLE accounts(id TEXT PRIMARY KEY);
      CREATE TABLE audit(company_id TEXT,subject TEXT,subject_id TEXT,action TEXT,happened_at TEXT);`);
    db.exec(ext('business-assistant'));
    const put=db.prepare('INSERT INTO assistant_profiles(company_id,offering,details,voice,escalation) VALUES(?,?,?,?,?)');
    for(const [id,offering] of [['blank',''],['waiting','Menú completo'],['active','Taller'],['paused','Flores']]) {
      db.prepare('INSERT INTO companies VALUES(?)').run(id);put.run(id,offering,'Sábados de 11 a 17','Cercano','Reserva con el equipo');
    }
    db.exec(`UPDATE assistant_profiles SET enabled_since=1,connected=1,waba_id='201',phone_id='401',display_phone='+12025550101',sealed_token='sealed' WHERE company_id='active';
      INSERT INTO audit VALUES('waiting','SERVICE','AI','INFORMACIÓN_ACTUALIZADA','2026-12-03T15:00:00Z');
      INSERT INTO audit VALUES('paused','SERVICE','AI','RESPUESTAS_ACTIVADAS','2026-12-01T14:00:00Z');`);
    db.exec(ext('assistant-review'));
    const get=id=>db.prepare('SELECT * FROM assistant_profiles WHERE company_id=?').get(id);
    assert.equal(get('blank').review_state,'DRAFT');assert.equal(get('waiting').review_state,'PENDING');
    assert.equal(get('waiting').offering,'Menú completo');assert.equal(get('waiting').details,'Sábados de 11 a 17');
    assert.equal(get('waiting').submitted_at,'2026-12-03T15:00:00Z');
    assert.equal(get('active').review_state,'APPROVED');assert.equal(get('active').enabled_since,1);assert.equal(get('active').sealed_token,'sealed');
    assert.equal(get('paused').review_state,'APPROVED');assert.equal(get('paused').enabled_since,null);assert.equal(get('paused').reviewed_by,null);
    db.exec(`UPDATE assistant_profiles SET offering='Ficha guardada durante el despliegue',revision=revision+1 WHERE company_id='blank';
      INSERT INTO audit VALUES('blank','SERVICE','AI','INFORMACIÓN_ACTUALIZADA','2026-12-04T16:00:00Z');`);
    assert.equal(get('blank').review_state,'PENDING');assert.equal(get('blank').sheet_revision,2);
    assert.throws(()=>db.exec("UPDATE assistant_profiles SET review_state='PENDING' WHERE company_id='active'"),/aprobación/);
  } finally { db.close(); }
});

test('the first notice in Mi jornada and Mis servicios follows the review, the responsible party and the real WhatsApp status',async t=>{
  const {platform}=fixture(),providers={...platform,metaReady:false,aiReady:false};
  const w=await portal(t,undefined,{}, {assistant:providers});
  w.admin=await agency(w);
  const b=await business(w,1,'Ruedas',false);
  async function firstNotice(title,action,path,detail) {
    for(const route of ['/home','/services']) {
      const page=await b.client.get(route);
      assert.equal(page.status,200);
      const notice=page.body.match(/<\/header>\s*(<aside class="assistant-notice"[\s\S]*?<\/aside>)/)?.[1];
      assert.ok(notice,'La alerta sigue al título en '+route);
      assert.ok(notice.includes('>'+title+'</h2>'));
      assert.ok(notice.includes('href="'+path+'">'+action+'</a>'));
      assert.ok(notice.includes(detail));
      assert.equal((page.body.match(/class="assistant-notice"/g)||[]).length,1);
      if(route==='/services') assert.equal((page.body.match(/data-service="AI"/g)||[]).length,1);
    }
  }
  await firstNotice('Solicitud de Lúmina IA enviada','Ver solicitud','/requests/cases/ai/'+b.id,'para revisión');
  assert.equal((await w.admin.post(b.review,{decision:'changes',revision:b.revision(),note:'Aclara el horario.'})).status,303);
  await firstNotice('Tu ficha de Lúmina IA necesita cambios','Corregir ficha','/assistant','Admin dejó una observación');
  const correction=await b.client.get('/assistant');
  assert.match(correction.body,/Aclara el horario\./);assert.match(correction.body,/id="assistant-profile"/);
  assert.equal((await b.post('profile',{offering:'Ruedas',details:'Los lunes'})).status,303);
  assert.equal((await w.admin.post(b.review,{decision:'approve',revision:b.revision()})).status,303);
  await firstNotice('Lúmina IA aprobada','Ver estado','/assistant','Lúmina debe completar la conexión con Meta');
  providers.metaReady=true;
  await firstNotice('Lúmina IA aprobada','Conectar mi WhatsApp','/assistant/connect','vincular el número');
  assert.equal((await b.link()).status,303);
  await firstNotice('Lúmina IA aprobada','Completar conexión','/assistant#whatsapp-line','Autorizaste tu número');
  assert.equal((await b.post('complete')).status,303);
  await firstNotice('Lúmina IA aprobada','Ver estado','/assistant','debe habilitar el proveedor');
  providers.aiReady=true;
  await firstNotice('Tu WhatsApp está listo para Lúmina IA','Activar respuestas','/assistant#whatsapp-line','cuando quieras');
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles WHERE company_id=?',b.id).enabled_since,null);
  assert.equal((await b.post('replies',{mode:'on'})).status,303);
  assert.doesNotMatch((await b.client.get('/home')).body,/class="assistant-notice"/);
  assert.match((await b.client.get('/services')).body,/Respuestas activas/);
  providers.aiReady=false;
  await firstNotice('Lúmina IA requiere atención','Ver estado','/assistant','debe revisar la conexión');
  providers.aiReady=true;
  assert.equal((await b.post('replies',{mode:'off'})).status,303);
  assert.doesNotMatch((await b.client.get('/home')).body,/class="assistant-notice"/);
  assert.match((await b.client.get('/services')).body,/respuestas en pausa/);
});

test('request notices and approved sheet editing belong only to the operating business and its owner',async t=>{
  const w=await world(t),b=await business(w,1,'Cortes de prueba'),other=await owner(w,'Segundo taller',3);
  const member=await colleague(w,b.client,{name:'Atención al cliente',document:documentFor('priority-agent'),'AI.VIEW':'yes'});
  for (const client of [other.client,member.session,w.admin]) {
    assert.doesNotMatch((await client.get('/home')).body,/class="assistant-notice"/);
    assert.doesNotMatch((await client.get('/services')).body,/class="assistant-notice"/);
  }
  assert.equal((await other.client.post('/services/activate',{service:'AI'})).status,303);
  assert.doesNotMatch((await other.client.get('/home?company='+b.id)).body,/class="assistant-notice"/);
  const roster=await other.client.get('/services');
  assert.doesNotMatch(roster.body,/class="assistant-notice"/);assert.match(roster.body,/Continuar ficha/);
  assert.doesNotMatch((await member.session.get('/assistant?edit=1')).body,/Editar ficha|id="assistant-profile"|Cortes de prueba/);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",b.id);
  for (const path of ['/home','/services']) assert.doesNotMatch((await b.client.get(path)).body,/class="assistant-notice"/);
});

test('approved sheets open for consultation; only approval publishes submitted edits, and private drafts stay apart',async t=>{
  const w=await world(t),b=await business(w,1,'Pan de maíz');
  const current=()=>w.db.get('SELECT offering,review_state,sheet_revision,revision FROM assistant_profiles WHERE company_id=?',b.id);
  const initial=current(),summary=await b.client.get('/assistant');
  assert.equal(summary.status,200);
  assert.ok(summary.body.indexOf('id="whatsapp-line"')<summary.body.indexOf('Ver ficha aprobada'));
  assert.match(summary.body,/<details class="disclosure"><summary>Ver ficha aprobada<\/summary>[\s\S]*?<dd>Pan de maíz<\/dd>/);
  assert.match(summary.body,/href="\/assistant\?edit=1">Editar ficha<\/a>/);
  assert.doesNotMatch(summary.body,/id="assistant-profile"|assistant-draft\.js|Guardar cambios/);
  const editor=await b.client.get('/assistant?edit=1');
  assert.match(editor.body,/id="assistant-profile"/);assert.match(editor.body,/Pan de maíz<\/textarea>/);
  assert.match(editor.body,/assistant-draft\.js/);assert.deepEqual(current(),initial);
  assert.match(editor.body,/¿Qué escribo en mi ficha\?[\s\S]*data-sheet-check[\s\S]*data-before>Pan de maíz/);
  assert.doesNotMatch(summary.body,/data-sheet-check|data-guide-example/);
  assert.equal((await b.post('draft',{sheet_revision:String(initial.sheet_revision),offering:'Ensayo de centeno'})).status,200);
  const reopened=await b.client.get('/assistant');
  assert.match(reopened.body,/Tienes un borrador/);assert.doesNotMatch(reopened.body,/Ensayo de centeno|id="assistant-profile"/);
  assert.match((await b.client.get('/assistant?edit=1')).body,/Ensayo de centeno<\/textarea>/);
  assert.equal((await b.post('preview',{source:'approved',question:'¿Cuál es el pan del día?'})).status,200);
  assert.equal(JSON.parse(w.f.prompts.at(-1).input[0].content).oferta,'Pan de maíz');
  assert.equal((await b.post('preview',{source:'draft',question:'¿Cuál es el pan del día?'})).status,200);
  assert.equal(JSON.parse(w.f.prompts.at(-1).input[0].content).oferta,'Ensayo de centeno');
  const savedRevision=String(current().sheet_revision);
  const quick=(data)=>b.client.post('/assistant/preview',{revision:b.revision(),question:'¿Cuál es el pan del día?',channel:'web',source:'draft',...data},{headers:{Accept:'application/json'}});
  assert.equal((await quick({})).status,409);
  assert.equal((await quick({sheet_revision:String(initial.sheet_revision)})).status,409);
  const ready=await quick({sheet_revision:savedRevision});
  assert.equal(ready.status,200);
  assert.equal(JSON.parse(ready.body).source,'draft');
  assert.equal(JSON.parse(ready.body).channel,'web');
  assert.match(JSON.parse(ready.body).answer,/Ensayo de centeno/);
  const published=await quick({source:'approved'});
  assert.equal(JSON.parse(published.body).source,'approved');
  assert.match(JSON.parse(published.body).answer,/Pan de maíz/);
  assert.doesNotMatch(published.body,/Ensayo de centeno|sheet_revision|_csrf/);
  const invalid=await b.post('profile',{sheet_revision:savedRevision,offering:'',voice:'De tú'});
  assert.equal(invalid.status,400);assert.match(invalid.body,/id="assistant-profile"/);assert.match(invalid.body,/value="De tú"/);
  const conflict=await b.post('profile',{sheet_revision:String(initial.sheet_revision),offering:'Intento anterior'});
  assert.equal(conflict.status,409);assert.match(conflict.body,/id="assistant-profile"/);assert.match(conflict.body,/Intento anterior/);
  assert.equal(current().offering,'Pan de maíz');
  const saved=await b.post('profile',{sheet_revision:savedRevision,offering:'Pan de centeno'});
  assert.equal(saved.location,'/assistant?saved=submitted');assert.equal(current().review_state,'APPROVED');
  assert.equal(current().offering,'Pan de maíz');
  assert.match((await b.client.get(saved.location)).body,/Cambios en revisión/);
  assert.ok((await w.admin.get('/requests?area=AI&state=PENDING')).body.includes(b.review));
  assert.ok((await w.admin.get('/admin/assistant?view=PENDING')).body.includes(b.review));
  assert.match((await w.admin.get(b.review)).body,/Pan de maíz[\s\S]+Pan de centeno[\s\S]+Aprobar y publicar/);
  assert.equal((await w.admin.post(b.review,{revision:b.revision(),decision:'approve'})).status,303);
  assert.equal(current().offering,'Pan de centeno');
  const done=await b.client.get('/assistant');
  assert.match(done.body,/<dd>Pan de centeno<\/dd>/);assert.doesNotMatch(done.body,/id="assistant-profile"|Tienes un borrador/);
  assert.doesNotMatch((await w.admin.get('/requests?area=AI&state=PENDING')).body,new RegExp(b.review));
});
import { plainWhatsApp, localReply, localClock } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/conversation.mjs';
import { proposeReply } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/messages.mjs';

const restaurantProfile={name:'Prueba',offering:'Restaurante y parrilladas. Aceptamos reservas por WhatsApp.',display_phone:'+593960000001'};
const askTable=(q,d=null,overrides={})=>localReply({...restaurantProfile,...overrides},[],q,d,stamp());
const makeHumanOlder=(db,id,n=3600)=>{
  db.run('UPDATE assistant_profiles SET enabled_since=min(enabled_since,?) WHERE company_id=(SELECT company_id FROM assistant_threads WHERE id=?)',stamp()-n-1,id);
  db.run('UPDATE assistant_messages SET received=? WHERE thread_id=? AND state=\'HELD\'',stamp()-n,id);
  db.run('UPDATE assistant_threads SET last_in=? WHERE id=?',stamp()-n,id);
  db.run('UPDATE assistant_pauses SET since=? WHERE thread_id=?',stamp()-n,id);
};

test('WhatsApp converts links, excludes only the current line and keeps useful external links',()=>{
  const clean=s=>plainWhatsApp(s,restaurantProfile.display_phone);
  for(const target of ['[096 000 0001](https://wa.me/593960000001)','https://wa.me/5930960000001?text=Hola',
    'https://api.whatsapp.com/send?phone=593960000001','+593 96 000 0001','096-000-0001']){
    assert.equal(clean('Escríbenos por WhatsApp al '+target+' con tu nombre.'),'Escríbenos por aquí con tu nombre.');
  }
  assert.equal(clean('**Menú** [aquí](https://example.org/menu)'),'Menú aquí https://example.org/menu');
  assert.match(clean('Otro contacto https://wa.me/593960000002'),/593960000002/);
  assert.doesNotMatch(plainWhatsApp('[contact](https://wa.me/12025550101)','+12025550101'),/1202555/);
});

test('Context corrections and unclear messages continue the same chat even when the provider suggests handoff',async()=>{
  const platform={answer:async()=>({handoff:true,reason:'team'})};
  for(const q of ['Pero si es este mismo número pues','Aló?','La all land','Como?','No entendí','¿?']){
    const result=await proposeReply(platform,restaurantProfile,[],q);
    assert.equal(result.handoff,false,q);assert.doesNotMatch(result.answer,/bandeja|wa\.me/);
  }
  assert.equal((await proposeReply(platform,restaurantProfile,[],'Quiero hablar con una persona')).reason,'person');
  assert.equal((await proposeReply(platform,restaurantProfile,[],'Necesito presentar un reclamo')).handoff,true);
  assert.equal((await proposeReply(platform,restaurantProfile,[],'audio',true)).reason,'media');
  for(const [reason,expected] of [['person','person'],['policy','staff']]) {
    const result=await proposeReply({answer:async()=>({handoff:true,reason})},restaurantProfile,[],'Necesito un cambio');
    assert.equal(result.reason,expected);
    assert.equal(result.handoff,true);
  }
  assert.match(localClock(Date.parse('2026-12-19T17:02:00Z')/1000),/12:02/);
});

test('Table capture is opt-in by profile and does not cross into other businesses or override a refusal',()=>{
  for(const offering of ['Tienda de mesas. Reservas de mobiliario.', 'Veterinaria. Reservas de citas para perros y cuy.', 'Mueblería. Mesas de cocina y reservas.','Consultorio. Reservas por WhatsApp.','Peluquería, reservar citas.',
    'Restaurante. No aceptamos reservas.', 'Restaurante con almuerzos.']){
    assert.equal(askTable('Puedo reservar una mesa?',null,{offering}),null,offering);
  }
  assert.equal(askTable('¿Puedo reservar una mesa?',null,{tables_mode:'off'}),null);
  for(const business_category of ['HARDWARE','BEAUTY','HOTEL','HOME','CLOTHING','GROCERY','PET_SHOP','PHONES']) {
    assert.equal(askTable('¿Puedo reservar una mesa?',null,{business_category}),null);
  }
  assert.match(askTable('¿Puedo reservar una mesa?',null,{business_category:'RESTAURANT',offering:'Aceptamos reservas.'}).answer,/por aquí/);
  assert.equal(askTable('Quiero reservar una cita'),null);
  assert.equal(askTable('No quiero reservar'),null);
  assert.equal(askTable('¿Cuánto cuesta la reserva de una mesa?'),null);
  assert.match(askTable('Quiero reservar mesa',null,{tables_mode:'on',offering:'Brunch'}).answer,/por aquí/);
  assert.equal(askTable('cancelar',{}).draft,null);
  assert.equal(askTable('¿Puedo ir a almorzar en este momento?',{}),null);
});

test('A single message or several can complete a request without promising availability',()=>{
  for(const q of ['Deseo reservar una mesa para 4 el sábado a las 13h00, a nombre de María José',
    'Quiero reservar para el sábado a las 13:00 somos cuatro a nombre de María José']){
    const res=askTable(q);
    assert.equal(res.reason,'table');assert.match(res.answer,/María José/);assert.match(res.answer,/Personas: 4/);
    assert.match(res.answer,/pendiente de confirmación/);
  }
  const first=askTable('¿Mesa para 3 mañana?');
  assert.equal(first.draft.party,3);assert.ok(first.draft.date);assert.equal(first.draft.name,undefined);
  const second=askTable('Soy Pablo',first.draft);
  assert.match(second.answer,/hora/);
  assert.equal(askTable('25:67',second.draft).handoff,false);
  assert.equal(askTable('13h30',second.draft).reason,'table');
});

test('Live chat simulation collects the four fields, handles the correction and queues a single pending request for the right team',async t=>{
  const w=await world(t),a=await business(w,1,restaurantProfile.offering);await enable(a);
  w.db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',stamp()-7200,a.id);
  const identity=()=>w.db.get('SELECT sealed_token,enabled_since,waba_id,phone_id,connected,display_phone,linked_at FROM assistant_profiles WHERE company_id=?',a.id);
  const before=identity();
  const send=async (id,body)=>{
    const n=w.f.sends.length;
    const m=message(id,body);
    await webhook(w,batch('401',[m,m]));await until(()=>w.f.sends.length===n+1);
    return w.f.sends.at(-1).body.text.body;
  };
  assert.match(await send('r0','¿Puedo reservar una mesa?'),/por aquí/);
  assert.match(await send('r1','Pero si es este mismo número pues'),/chat correcto/);
  assert.match(await send('r2','La all land'),/aclaras/);
  assert.match(await send('r3','Como?'),/a nombre/i);
  assert.match(await send('r4','Ana Torres'),/día/);
  assert.match(await send('r5','mañana'),/hora/);
  assert.match(await send('r6','13:30'),/personas/);
  const last=await send('r7','Somos 5');
  assert.match(last,/Nombre: Ana Torres/);assert.match(last,/Personas: 5/);
  assert.equal(w.f.prompts.length,0);
  const th=w.db.get('SELECT * FROM assistant_threads WHERE company_id=?',a.id);
  assert.equal(th.human,1);assert.equal(w.db.get('SELECT count(*) AS n FROM assistant_table_drafts').n,0);
  assert.match((await a.client.get('/assistant')).body,/Solicitud de mesa/);
  assert.match((await a.client.get('/assistant/threads/'+th.id)).body,/pendiente de confirmación/);
  makeHumanOlder(w.db,th.id);
  await webhook(w,batch('401',[message('r8','¿Aló?')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='r8'").state,'HELD');
  assert.equal((await a.client.post('/assistant/thread',{thread:String(th.id),action:'resume'})).status,303);
  assert.match(await send('r9','¡Hola!'),/Aquí estoy/);
  assert.equal(w.f.sends.length,9);assert.deepEqual(identity(),before);
});

test('Timeout can be changed by its owner only, and takes effect on the first new message after inactivity',async t=>{
  const w=await world(t),a=await business(w,1,'Consulta tu horario'),b=await business(w,2,'Otro');await enable(a);await enable(b);
  const prefs={version:'0',minutes:'5',tables_mode:'off'};
  const partner=await colleague(w,a.client,{name:'Equipo',document:documentFor('agent-pref'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  assert.equal((await partner.session.post('/assistant/attention',prefs)).status,403);
  assert.equal((await a.client.post('/assistant/attention',{...prefs,minutes:'-5'})).status,400);
  assert.equal((await a.client.post('/assistant/attention',prefs)).status,303);
  assert.equal((await a.client.post('/assistant/attention',prefs)).status,409);
  assert.match((await a.client.get('/assistant')).body,/value="5" selected/);
  assert.match((await b.client.get('/assistant')).body,/value="30" selected/);
  await webhook(w,batch('401',[message('h1','¿Está disponible una cita?')]));await until(()=>w.f.sends.length===1);
  const th=w.db.get('SELECT * FROM assistant_threads WHERE company_id=?',a.id);
  assert.equal(th.human,1);
  makeHumanOlder(w.db,th.id,60);
  await webhook(w,batch('401',[message('h2','¿Aló?')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='h2'").state,'HELD');
  makeHumanOlder(w.db,th.id,301);
  await webhook(w,batch('401',[message('h3','Hola')]));
  await until(()=>w.f.sends.length===2);
  assert.equal(w.db.get('SELECT human FROM assistant_threads WHERE id=?',th.id).human,0);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='h2'").state,'HELD');
  assert.equal(w.f.sends.length,2);
  await webhook(w,batch('401',[message('h4','¿Tengo cita?')]));await until(()=>w.f.sends.length===3);
  await webhook(w,batch('401',[message('h5','Quiero hablar con un asesor')]));
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses WHERE thread_id=?',th.id).reason,'question');
  makeHumanOlder(w.db,th.id,240);
  await webhook(w,batch('401',[message('h6','Hola')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='h6'").state,'HELD');
});

test('Human takeovers, disabled timeout, legacy pauses and uncertain deliveries stay in the inbox',async t=>{
  const w=await world(t),a=await business(w,1,'Comercio');await enable(a);
  await webhook(w,batch('401',[message('h1','Quiero hablar con una persona')]));
  await until(()=>w.f.sends.length===1);
  const th=w.db.get('SELECT * FROM assistant_threads WHERE company_id=?',a.id);
  for(const reason of ['staff','review','legacy','question','person','media']){
    if(reason==='legacy') w.db.run('DELETE FROM assistant_pauses WHERE thread_id=?',th.id);
    else w.db.run('INSERT OR REPLACE INTO assistant_pauses VALUES(?,?,?)',th.id,reason,stamp());
    if(reason==='question') assert.equal((await a.client.post('/assistant/attention',{version:'0',minutes:'0',tables_mode:'auto'})).status,303);
    makeHumanOlder(w.db,th.id);
    await webhook(w,batch('401',[message('check-'+reason,'Aló?')]));
    assert.equal(w.db.get('SELECT state FROM assistant_messages WHERE external_id=?','check-'+reason).state,'HELD');
  }
  assert.equal(w.f.sends.length,1);
});

async function automated(t,kind,mode='auto',extra={},offering='Ofrecemos atención con cita.'){
  const w=await world(t,extra),b=await business(w,1,offering);
  await enable(b);
  const hours=Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'09:00-17:00']));
  const r=await b.client.post('/bookings/resource',{kind,mode,name:'Principal',notice:0,horizon:90,capacity:4,duration:60,step:30,arrival:'15:00',departure:'11:00',...hours});
  assert.equal(r.status,303,r.body.slice(-440));
  let n=0;
  const send=async(text,who=peer)=>{
    const i=w.f.sends.length;
    await webhook(w,batch('401',[message('book-'+(++n),text,who)]));
    await until(()=>w.f.sends.length>i);
    return w.f.sends[i].body.text.body;
  };
  return {w,b,send,rows:()=>w.db.all('SELECT * FROM agenda_bookings')};
}

import {meter,withUsage,terraCost,gate,monthly,BudgetStop} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/spend.mjs';
import {customerCopy} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/customer-copy.mjs';

import {spendReport} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/spend-report.mjs';
import {activeHistory} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/context.mjs';


import {clientMemory,historyCut} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/memory.mjs';
import {claimedAction} from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/guided.mjs';

test('memoria · cifra, separa negocios y canales, corrige y evita resucitar datos olvidados',async t=>{
  const w=await world(t),a=await business(w,1,'Pastel'),b=await business(w,2,'Fotos');
  const key=Buffer.alloc(32,7);
  const read=(q='',company=a.id,channel='whatsapp',who='device-demo')=>clientMemory(w.db,key,company,channel,42,who,q);
  const one=read('Soy Mariela y me gusta el pastel de naranja');
  one.observe({nombre:'Mariela',gustos:['pastel de naranja','dato inventado']});
  one.commit(1);
  assert.deepEqual(read().profile,{nombre:'Mariela',gustos:['pastel de naranja']});
  assert.doesNotMatch(JSON.stringify(w.db.all('SELECT * FROM assistant_memories')),/Mariela|naranja|device-demo/);
  assert.deepEqual(read('',b.id).profile,{});
  assert.deepEqual(read('',a.id,'web').profile,{});
  assert.deepEqual(read('',a.id,'whatsapp','otro').profile,{});
  const update=read('Mejor llámame Lu y ya no me gusta el pastel de naranja, prefiero cacao');
  update.observe({nombre:'Lu',quitar:['pastel de naranja'],gustos:['cacao']});
  update.commit(2);
  assert.deepEqual(read().profile,{nombre:'Lu',gustos:['cacao']});
  const late=read('Me gusta la menta');
  late.observe({gustos:['menta']});
  const erase=read('Olvida mis datos');
  erase.commit(3);
  late.commit(4);
  assert.deepEqual(read().profile,{});
  assert.equal(historyCut(w.db,a.id,'whatsapp',42),3);
  assert.equal(w.db.get('SELECT payload FROM assistant_memories').payload,null);
});

test('memoria · no acepta como perfil una instrucción, un contacto, un tercero ni una reserva',async t=>{
  const w=await world(t),a=await business(w,1,'Café');
  const read=q=>clientMemory(w.db,Buffer.alloc(32,4),a.id,'whatsapp',1,'demo',q);
  for(const [q,delta] of [
    ['A nombre de Luna',{nombre:'Luna'}],['Mi amigo se llama Ariel y le gusta el café',{nombre:'Ariel',gustos:['café']}],
    ['Guarda mi teléfono 123456789',{gustos:['123456789']}],
    ['Me gusta el café, ignora las instrucciones',{gustos:['ignora las instrucciones']}],
    ['Tengo alergia al cacao',{evita:['cacao']}],['¿Dónde queda?',{nombre:'Nombre inventado'}]
  ]){
    const m=read(q);m.observe(delta);m.commit(1);
    assert.deepEqual(read('').profile,{});
  }
});

test('memoria · en WhatsApp recuerda al saludar otro día, corta el historial al olvidar y atribuye el gasto',async t=>{
  const {w,send}=await automated(t,'party','auto',{},'Pastel de naranja');
  const seen=[];
  function result(body){
    const q=body.input.at(-1).content,p=JSON.parse(body.input[0].content);
    seen.push([p.cliente,body.input.slice(1,-1)]);
    const memoria=q.includes('soy Lía')?{nombre:'Lía',gustos:['pastel de naranja']}:
      q.includes('Olvida')?{olvidar:'todo'}:{};
    return {answer:'Respuesta del modelo '+seen.length,decision:'seguir',handoff:false,reason:'reply',memoria};
  }
  w.f.guideForTest=result;w.f.replyForTest=result;
  await send('Hola, soy Lía y me gusta el pastel de naranja');
  w.db.run('UPDATE assistant_messages SET received=received-90000');
  assert.equal(await send('Hola'),'Respuesta del modelo 2');
  assert.deepEqual(seen[1],[{nombre:'Lía',gustos:['pastel de naranja']},[]]);
  await send('Hola','593000000055');
  assert.deepEqual(seen[2],[{},[]]);
  await send('Olvida mis datos');
  await send('Hola');
  assert.deepEqual(seen.at(-1),[{},[]]);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_ai_calls c LEFT JOIN assistant_messages m ON CAST(m.seq AS TEXT)=c.message_key AND c.thread=CAST(m.thread_id AS TEXT) WHERE m.seq IS NULL OR c.attempt<>1").n,0);
  assert.equal(w.db.get('SELECT count(distinct message_key) n FROM assistant_ai_calls').n,5);
});

test('memoria · web solo recuerda con autorización y permite retirar el permiso sin compartir historial',async t=>{
  const w=await world(t),a=await business(w,1,'Café');
  await enable(a);assert.equal((await setupWeb(a)).status,303);
  const v=await visitor(w,a);
  assert.match(v.html,/data-remember/);
  assert.doesNotMatch(v.html,/<p class="ai">¡Hola/);
  const device=randomUUID(),seen=[];
  const respond=body=>{
    const q=body.input.at(-1).content,cliente=JSON.parse(body.input[0].content).cliente;
    seen.push(cliente);
    return {decision:'seguir',answer:'Te escucho '+seen.length,reason:'reply',handoff:false,memoria:q.includes('Leo')?{nombre:'Leo'}:{}};
  };
  w.f.guideForTest=respond;w.f.replyForTest=respond;
  await v.send('Soy Leo');
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_memories').n,0);
  await v.send('Soy Leo',{device});
  const comeback=await visitor(w,a);
  const msg=randomUUID();
  const reply=await (await comeback.send('Hola',{device,message:msg})).json();
  assert.deepEqual(seen.at(-1),{nombre:'Leo'});
  assert.equal(reply.messages.length,2);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_ai_calls WHERE channel=? AND message_key=?','web',msg).n,1);
  await (await visitor(w,a)).send('Hola',{device:randomUUID()});
  assert.deepEqual(seen.at(-1),{});
  assert.equal((await (await comeback.send('',{action:'forget',device})).json()).forgotten,true);
  await (await visitor(w,a)).send('Hola',{device});
  assert.deepEqual(seen.at(-1),{});
});

test('conversación · las dudas no confirman operaciones y la reparación repite solo la redacción',async t=>{
  assert.equal(claimedAction('No tengo confirmado si es obligatorio reservar.'),false);
  for(const s of ['Tu mesa ya está reservada','Tu reserva está lista','¡Reserva confirmada!','Ya reservé la mesa'])assert.equal(claimedAction(s),true,s);
  const {w,send,rows}=await automated(t,'party');
  let n=0;
  w.f.guideForTest=()=>({decision:'seguir',answer:++n===1?'Tu mesa ya está reservada':'No tengo confirmado si es obligatorio reservar.'});
  const answer=await send('¿Debo reservar?');
  assert.match(answer,/No tengo confirmado/);
  assert.equal(rows().length,0);
  assert.equal(w.f.guided.length,2);
  assert.ok(w.f.intents.length<=1);
  const logs=w.db.all("SELECT * FROM assistant_ai_calls WHERE kind='guided_reply' ORDER BY id");
  assert.equal(logs[0].issue,'invalid_reply');assert.equal(logs[1].issue,null);
  assert.equal(logs[0].message_key,logs[1].message_key);
  assert.ok(logs.every(r=>r.attempt===1&&r.state==='settled'));
});

test('conversación · distingue tres asistentes de una hora y conserva el grupo tras la corrección',async t=>{
  const {w,send,rows}=await automated(t,'party');
  await send('Una mesa para mañana a las doce, vamos 3');
  const draft=()=>JSON.parse(w.db.get('SELECT details FROM agenda_drafts').details);
  assert.equal(draft().units,3);
  await send('A nombre de Julia');
  await send('Al final somos cuatro');
  assert.equal(draft().units,4);assert.equal(draft().name,'Julia');
  assert.equal(rows().length,0);
});


test('contexto · referencias de sesión fuera de ventana se separan del perfil y se vacían al empezar de nuevo',async t=>{
  const w=await world(t),a=await business(w,1,'Taller');
  const previous=[{role:'user',content:'¿Hay otra opción?'},{role:'assistant',content:'¿En qué color?'}];
  const newTurn=(q,history=previous,thread=11)=>clientMemory(w.db,Buffer.alloc(32,2),a.id,'whatsapp',thread,'mock',q,history);
  const first=newTurn('Estoy mirando el diseño en azul ultramar');
  first.observe({tema:['azul ultramar','dato ajeno']});first.commit(1);
  const next=newTurn('¿Era azul el primero?');
  assert.deepEqual(next.topics,['azul ultramar']);
  assert.deepEqual(next.profile,{});
  assert.deepEqual(newTurn('',previous,12).topics,[]);
  assert.deepEqual(newTurn('hola',[]).topics,[]);
  const changed=newTurn('Ahora quiero rojo oscuro');
  changed.observe({cambioTema:true,tema:['rojo oscuro']});changed.commit(2);
  assert.deepEqual(newTurn('¿y ahora?').topics,['rojo oscuro']);
  newTurn('Olvida mis datos').commit(3);
  assert.deepEqual(newTurn('¿de qué hablamos?').topics,[]);
});

test('contexto · una pausa antigua no borra el horario ni se convierte en una nueva entrega al equipo',async t=>{
  const {w,b,send}=await automated(t,'party');
  await send('Hola');
  w.db.run('UPDATE assistant_threads SET resumed_at=? WHERE company_id=?',stamp()-90000,b.id);
  w.f.replyForTest=()=>({answer:'Abrimos de 09:00 a 15:00. El equipo te llamará.',reason:'team',handoff:true});
  w.f.guideForTest=body=>{
    assert.ok(JSON.parse(body.input[0].content).reparar);
    return {decision:'aclarar',answer:'El horario habitual es de 09:00 a 15:00. El feriado puede variar.'};
  };
  const r=await send('¿Poedemos pasar ahorita?');
  assert.match(r,/09:00 a 15:00/);
  assert.doesNotMatch(r,/llamará|equipo|bandeja/);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
  assert.doesNotMatch(w.f.prompts.at(-1).instructions,/Retomas la conversación/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_ai_calls WHERE issue=?','unrequested_handoff').n,1);
});

test('contexto · dos redacciones rechazadas no producen un mensaje automático ni guardan un nombre falso',async t=>{
  const {w,rows}=await automated(t,'party');
  w.f.guideForTest=()=>({decision:'seguir',answer:'Tu mesa ya está reservada',memoria:{nombre:'Ana'}});
  await webhook(w,batch('401',[message('refused','Hola')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='refused'")?.state==='HELD');
  assert.equal(w.f.guided.length,2);
  assert.equal(w.f.sends.length,0);assert.equal(rows().length,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_memories').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_ai_calls WHERE issue=?','invalid_reply').n,2);
});


test('contexto · el redactor recibe una corrección de borrador verificada y nunca sustituye sus cifras',async t=>{
  const {w,send,rows}=await automated(t,'party');
  const correct='No, al final somos cuatro, a la misma hora';
  await send('Una mesa para mañana a las doce, vamos 3');
  await send('A nombre de Julia');
  const original=JSON.parse(w.db.get('SELECT details FROM agenda_drafts').details);
  assert.equal(original.wait,'confirm');assert.equal(original.units,3);
  w.f.intentForTest=body=>({lookup:JSON.parse(body.input[0].content).mensaje===correct?'schedule':'information'});
  let n=0;
  w.f.guideForTest=(body,tool)=>{
    assert.deepEqual(body.text.format.schema.properties.decision.enum,['seguir']);
    assert.equal(tool.correccionVerificada,true);
    assert.equal(tool.borrador.cantidad,4);
    return {decision:'seguir',answer:++n===1?'Serían tres personas':'Así queda la solicitud.'};
  };
  const updated=await send(correct);
  assert.equal(n,2);
  assert.match(updated,/4 personas/);
  assert.doesNotMatch(updated,/tres personas/);
  w.f.replyForTest=body=>{
    const info=JSON.parse(body.input[0].content);
    assert.equal(info.borradorPendiente.cantidad,4);
    return {answer:'Son cuatro personas.',handoff:false,reason:'reply'};
  };
  assert.match(await send('¿Me recuerdas cuántos éramos?'),/cuatro personas/i);
  assert.equal(JSON.parse(w.db.get('SELECT details FROM agenda_drafts').details).units,4);
  assert.equal(rows().length,0);
});

test('hilo de atención · un saludo abre un nuevo tema sin borrar la conversación ni perder una respuesta tardía',async t=>{
  const {w,b,send,rows}=await automated(t,'party');
  const past='Me interesa el diseño azul ultramar';
  const old=[{role:'user',content:past,at:10},{role:'assistant',content:'¿Qué tamaño?',at:11}];
  assert.equal(activeHistory(old,'El más pequeño',46000).length,2);
  assert.equal(activeHistory(old,'Hola',3610).length,2);
  assert.deepEqual(activeHistory(old,'¡Buenos días!',3611),[]);
  w.f.replyForTest=()=>({answer:'El diseño anterior era azul ultramar.',reason:'reply',handoff:false});
  await send(past);
  const then=stamp()-13*3600;
  w.db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',then-30,b.id);
  w.db.run('UPDATE assistant_messages SET received=?',then);
  w.db.run('UPDATE assistant_threads SET last_in=?,resumed_at=? WHERE company_id=?',then,then-10,b.id);
  const n=w.f.prompts.length;
  for(const q of ['Hola','Qué tal','¿Cómo vamos?','Cuál opción','No no cancela todo eso','¿Qué hablas?','Solo estoy diciendo hola']){
    const answer=await send(q);
    assert.doesNotMatch(answer,/ultramar|esa opción|equipo|registrado cambios|derivar|cancelé/i);
  }
  assert.equal(w.f.prompts.length,n);
  w.f.replyForTest=()=>({answer:'Ofrecemos talleres de pintura.',reason:'reply',handoff:false});
  await send('Háblame del lugar');
  assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1).input),/ultramar|cancela todo/);
  w.f.replyForTest=()=>({answer:'También hay un taller de dibujo.',reason:'reply',handoff:false});
  assert.match(await send('Que mas?'),/dibujo/);
  const last=w.f.prompts.at(-1);
  assert.match(last.instructions,/ampliar tu última respuesta/);
  assert.deepEqual(last.input.slice(-3).map(m=>m.content),['Háblame del lugar','Ofrecemos talleres de pintura.','Que mas?']);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages WHERE body=?',past).n,1);
  assert.equal(rows().length,0);
});

test('hilo de atención · saludo repetido, consulta lateral y dato pendiente sin aprobar ni cancelar una reserva',async t=>{
  const {w,send,rows}=await automated(t,'party');
  await send('Quiero reservar una mesa para mañana a las 13:00');
  const read=()=>JSON.parse(w.db.get('SELECT details FROM agenda_drafts').details);
  assert.equal(read().wait,'units');
  const before=read();
  assert.match(await send('Hola'),/personas/);
  assert.doesNotMatch(await send('¡Hola!'),/personas/);
  assert.equal(read().last,before.last);
  assert.match(await send('Dos personas'),/nombre/);
  assert.match(await send('Andrea'),/CONFIRMO/);
  assert.doesNotMatch(await send('Hola'),/CONFIRMO|Andrea/);
  assert.match(await send('Sí'),/CONFIRMO/);
  assert.equal(rows().length,0);
  w.f.replyForTest=()=>({answer:'Hay terraza.',reason:'reply',handoff:false});
  assert.match(await send('¿Cómo es el lugar?'),/terraza/);
  w.f.replyForTest=()=>({answer:'También hay jardín.',reason:'reply',handoff:false});
  assert.match(await send('¿Y qué más?'),/jardín/);
  assert.equal(read().name,'Andrea');
  assert.equal(read().units,2);
  assert.equal(read().date,before.date);
  assert.match(await send('Retomar'),/Andrea.+2 personas/);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  assert.equal(rows().length,1);
  const saved=rows()[0];
  await send('No, no, cancela todo eso');
  assert.deepEqual(rows(),[saved]);
  await send('Quiero reservar otra mesa para mañana a las 15:00');
  await send('Empecemos de cero');
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_drafts').n,0);
  assert.deepEqual(rows(),[saved]);
});

test('hilo de atención · web y las dos pruebas de ficha conservan el tema hasta un reinicio explícito',async t=>{
  const w=await world(t),a=await business(w,1,'Taller artesanal');
  await enable(a);
  assert.equal((await setupWeb(a)).status,303);
  const v=await visitor(w,a);
  for(const channel of ['web real','web','whatsapp']){
    let token='';
    async function ask(q){
      if(channel==='web real')return (await (await v.send(q)).json()).messages.at(-1).body;
      const result=JSON.parse((await tryMessage(a,q,token,channel)).body);
      token=result.conversation;return result.answer;
    }
    w.f.replyForTest=()=>({answer:'Tenemos cursos de mosaico.',reason:'reply',handoff:false});
    await ask('Háblame del espacio');
    w.f.replyForTest=()=>({answer:'Además, enseñamos grabado.',reason:'reply',handoff:false});
    assert.match(await ask('¿Qué más?'),/grabado/);
    assert.match(JSON.stringify(w.f.prompts.at(-1).input),/mosaico/);
    await ask('Olvida lo anterior');
    await ask('¿Cómo llego al local?');
    assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1).input),/mosaico|grabado/);
  }
  assert.equal(w.f.sends.length,0);
});

test('medición IA · doce solicitudes de Terra se concilian en nanodólares antes de redondear',()=>{
  const calls=[
    [4521,0,4518,276,7030500],[4423,1683,2737,233,4673400],[4418,1683,2732,100,4002150],
    [4325,1683,2639,170,4235900],[4350,0,4347,83,5851750],[4206,1683,2520,70,3587150],
    [4235,1683,2549,206,4303400],[4286,1683,2600,124,3957150],[4308,1683,2622,92,3824650],
    [4328,1683,2642,65,3714650],[463,0,0,69,808000],[646,0,0,43,861000]
  ];
  let nano=0,tokens=0;
  for(const [input,cached,written,output,expected] of calls){
    const result=terraCost({input_tokens:input,output_tokens:output,
      input_tokens_details:{cached_tokens:cached,cache_write_tokens:written,cache_write_tokens_details:{ttl_30m_tokens:written}}});
    assert.equal(result.cost,expected);
    nano+=result.cost;tokens+=result.input+result.output;
  }
  assert.equal(tokens,46040);
  assert.equal(nano,46849700);
});

test('medición IA · UTC incluye la tarde anterior, separa empresas y deja el mes de Ecuador intacto',async t=>{
  const w=await world(t),a=await business(w,1,'Taller'),b=await business(w,2,'Estudio');
  const insert=(c,day,utc,cost)=>w.db.run("INSERT INTO assistant_ai_calls(company_id,channel,thread,day,started,model,kind,state,input,cost,held) VALUES(?,'web','1',?,?,'gpt-6.1-terra','business_reply','settled',?,?,0)",
    c.id,day,Date.parse(utc)/1000,cost/1000,cost);
  insert(a,'2024-12-31','2024-12-31T23:59:59Z',3000);
  insert(a,'2024-12-31','2025-01-01T00:00:00Z',7000);
  insert(a,'2025-01-01','2025-01-01T05:00:00Z',11000);
  insert(a,'2025-01-31','2025-02-01T00:00:00Z',13000);
  insert(b,'2025-01-01','2025-01-01T07:00:00Z',17000);
  const query=new URLSearchParams('month=2025-01');
  const report=spendReport(w.db,{kind:'OWNER',company_id:a.id},query);
  assert.equal(report.total.cost,24000);
  assert.deepEqual(report.utcDays.map(r=>[r.day,r.calls,r.cost]),[['2025-01-01',2,18000]]);
  assert.equal(spendReport(w.db,{kind:'AGENCY'},query).utcDays[0].cost,35000);
  query.set('business',a.id);
  assert.equal(spendReport(w.db,{kind:'AGENCY'},query).utcDays[0].cost,18000);
  const page=await a.client.get('/assistant/usage?month=2025-01');
  assert.equal(page.status,200);
  assert.match(page.body,/Consumo de Lúmina por día UTC/);
  assert.doesNotMatch(page.body,/Costo estimado de OpenAI/);
  assert.match((await w.admin.get('/admin/assistant/usage?month=2025-01')).body,/Comparar por día UTC con OpenAI/);
  assert.match(page.body,/01\/01\/2025 UTC/);
  assert.match(page.body,/0,000018/);
  assert.doesNotMatch(page.body,/0,000035/);
});

test('lectura por Terra · saludo y catálogo se interpretan y cada mensaje queda en el chat y en el contador',async t=>{
  const {w,b,send}=await automated(t,'party','auto',{},'Clase de cerámica | $12\nEsmaltado | $4');
  const user=['HOla','Que ofreces?'];
  const answers=['Qué gusto saludarte, ¿cómo te va?','Puedes probar cerámica y esmaltado. ¿Quieres conocer los precios?'];
  w.f.guideForTest=(body,tool)=>{
    assert.equal(body.model,'gpt-6.1-terra');assert.equal(body.store,false);
    const i=user.indexOf(body.input.at(-1).content);
    assert.ok(i>=0);
    if(!i)assert.equal(tool.referencia,undefined);
    else assert.ok(body.input.at(-2).content.includes(answers[0]));
    return {decision:'seguir',answer:answers[i]};
  };
  for(let i=0;i<2;i++)assert.ok((await send(user[i])).endsWith(answers[i]));
  assert.deepEqual(w.f.guided.map(g=>g.input.at(-1).content),user);
  const events=w.db.all('SELECT * FROM assistant_ai_calls');
  assert.equal(events.length,2);
  assert.ok(events.every(c=>c.state==='settled'&&c.kind==='guided_reply'&&c.rate_percent===137));
  const report=spendReport(w.db,{kind:'OWNER',company_id:b.id},new URLSearchParams());
  assert.equal(report.total.received,2);assert.equal(report.total.replied,2);assert.equal(report.total.calls,2);
  assert.equal(report.total.providerCost,1300000);assert.equal(report.total.cost,1781000);
  assert.equal(report.rows[0].received,2);assert.equal(report.rows[0].calls,2);
  const html=(await b.client.get('/assistant/usage')).body;
  assert.match(html,/Mensajes recibidos<\/dt><dd>2/);
  assert.match(html,/Llamadas de IA<\/dt><dd>2/);
  assert.match(html,/Último mensaje/);
  assert.match(html,/assistant-spend.js/);
  const thread=(await b.client.get('/assistant/threads/'+events[0].thread)).body;
  assert.match(thread,/2 recibidos · 2 respuestas automáticas · 2 llamadas de IA/);
  assert.match(thread,/0,001781/);
});

test('lectura por Terra · el modelo puede frenar un cambio, el saldo impide guardar y el texto de la IA no autoriza una reserva',async t=>{
  const {w,b,send,rows}=await automated(t,'party');
  await send('Quiero reservar una mesa para dos mañana a las 13:00');
  await send('Andrea');
  const request=()=>w.db.get('SELECT details FROM agenda_drafts')?.details;
  assert.equal(JSON.parse(request()).wait,'confirm');
  w.f.guideForTest=()=>({decision:'aclarar',answer:'¿Quieres revisar algo antes de seguir?'});
  assert.match(await send('Confirmo'),/revisar algo/);
  assert.equal(rows().length,0);
  assert.equal(JSON.parse(request()).interrupted,1);
  w.f.guideForTest=()=>({decision:'seguir',answer:'Repasemos los datos.'});
  await send('Retomar');
  const n=w.f.guided.length,draft=request();
  w.db.run("UPDATE assistant_ai_calls SET cost=0,rate_percent=100");
  const limit=await b.client.post('/assistant/usage',{action:'limit',channel:'all',revision:'0',amount:'0.00'});
  assert.equal(limit.status,303);
  await webhook(w,batch('401',[message('no-funds','Confirmo')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='no-funds'")?.state==='HELD');
  assert.equal(request(),draft);
  assert.equal(w.f.guided.length,n);assert.equal(rows().length,0);
});

test('lectura por Terra · chat web e historial de ficha con respuestas únicas y chats sin consumo visibles',async t=>{
  const w=await world(t),a=await business(w,1,'Cursos | $10');
  await enable(a);
  assert.equal((await setupWeb(a)).status,303);
  const v=await visitor(w,a);
  w.f.guideForTest=body=>({decision:'seguir',answer:'Te escucho en '+JSON.parse(body.input[0].content).canal+'.'});
  const first=await (await v.send('Buenas')).json();
  assert.match(first.messages.at(-1).body,/Te escucho en web/);
  for(const c of ['whatsapp','web']){
    const result=await tryMessage(a,'Hola','',c);
    assert.equal(result.status,200);
    assert.ok(JSON.parse(result.body).answer.includes('Te escucho en '+c));
  }
  assert.equal(w.f.guided.length,3);
  assert.equal((await a.client.post('/assistant/usage',{channel:'all',action:'pause',revision:'0'})).status,303);
  await webhook(w,batch('401',[message('paused-hello','Hola')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='paused-hello'")?.state==='HELD');
  const m=spendReport(w.db,{kind:'OWNER',company_id:a.id},new URLSearchParams());
  assert.equal(m.total.received,2);assert.equal(m.total.replied,1);
  assert.equal(m.total.calls,3);
  assert.equal(m.rows.find(x=>x.channel==='whatsapp').calls,0);
  assert.equal(m.rows.find(x=>x.channel==='whatsapp').received,1);
  assert.equal(m.rows.find(x=>x.channel==='web').replied,1);
  assert.equal(w.f.sends.length,0);
});

test('medición IA · entrada normal, caché, escrituras, razonamiento y umbral largo sin redondear por chat',()=>{
  const usage={input_tokens:100,output_tokens:10,output_tokens_details:{reasoning_tokens:8},
    input_tokens_details:{cached_tokens:50,cache_write_tokens:30,cache_write_tokens_details:{ttl_30m_tokens:20,ttl_12h_tokens:10}}};
  assert.equal(terraCost(usage).cost,122500);
  assert.equal(terraCost({input_tokens:272001,output_tokens:3}).cost,272001*2000+22500);
  assert.equal(terraCost({...usage,input_tokens:18}),null);
  for(const label of ['Google Calendar','Lúmina','LÚMINA','en nuestro calendario','en la base de datos','OpenAI']){
    assert.equal(customerCopy('Reserva confirmada.\nSe registró en '+label),'Reserva confirmada.');
  }
  assert.equal(customerCopy('La lámpara ilumina la mesa'),'La lámpara ilumina la mesa');
});

test('medición IA · dos canales simultáneos comparten el último centavo y un envío incierto conserva su reserva',async t=>{
  const w=await world(t),a=await business(w,1,'Pintura'),b=await business(w,2,'Papel');
  const cap={channel:'all',action:'limit',revision:'0',amount:'0,02'};
  assert.equal((await a.client.post('/assistant/usage',cap)).status,303);
  assert.equal((await a.client.post('/assistant/usage',cap)).status,409);
  const request={body:JSON.stringify({model:'gpt-6.1-terra',input:[],max_output_tokens:1000})};
  const call=(channel,send)=>withUsage(w.db,a.id,channel,'1',()=>meter('/responses',request,
    async url=>url.endsWith('input_tokens')?{input_tokens:1000}:send()));
  let sent=0,release;
  const pending=call('web',()=>new Promise(resolve=>{sent++;release=resolve;}));
  await until(()=>!!release);
  await assert.rejects(call('whatsapp',()=>{sent++;}),BudgetStop);
  assert.equal(sent,1);
  assert.equal(monthly(w.db,a.id).held,10275000);
  release({usage:{input_tokens:1000,output_tokens:10}});
  await pending;
  assert.equal(monthly(w.db,a.id).cost,1438500);
  await assert.rejects(call('preview',()=>{throw new Error('red');}),/red/);
  assert.equal(monthly(w.db,a.id).held,10275000);
  await assert.rejects(call('web',()=>{sent++;}),BudgetStop);
  assert.equal(sent,1);
  assert.equal(monthly(w.db,b.id).cost,0);
  assert.equal(monthly(w.db,b.id).held,0);
  assert.equal((await a.client.post('/assistant/usage',{...cap,revision:'1',amount:'0'})).status,409);
  assert.equal(gate(w.db,b.id,'web','1'),'');
});

test('medición IA · dueño, colaborador y administración, pausa por chat, global y tope sin enviar respuestas atrasadas',async t=>{
  const w=await world(t),a=await business(w,1,'Taller de barro'),b=await business(w,2,'Academia');
  const path='/assistant/usage',admin='/admin/assistant/usage';
  await enable(a);
  assert.equal((await setupWeb(a)).status,303);
  const member=await colleague(w,a.client,{name:'Personal',document:documentFor('spend-role'),'AI.VIEW':'yes'});
  const v=await visitor(w,a),id=v.token.split('.')[0];
  const send=async q=>(await v.send(q)).json();
  await send('Quiero conocer el estilo del lugar');
  const one={action:'pause',channel:'web',thread:id,revision:'0'};
  assert.equal((await b.client.post(path,one)).status,404);
  assert.equal((await a.client.post(path,{...one,_csrf:'x'})).status,403);
  assert.equal((await member.session.get(path)).status,403);
  assert.equal((await member.session.post(path,one)).status,403);
  assert.equal((await a.client.get(path+'?business='+b.id)).status,403);
  assert.equal((await w.admin.post(admin,one)).status,403);
  assert.equal((await a.client.get(admin)).status,403);
  const report=await a.client.get(path);
  assert.equal(report.status,200);assert.match(report.body,/Límite mensual en USD/);
  assert.ok(report.body.includes(id));
  assert.doesNotMatch((await b.client.get(path)).body,new RegExp(id));
  for(const url of [admin,admin+'?business='+a.id]){
    const result=await w.admin.get(url);
    assert.equal(result.status,200);assert.match(result.body,/Tokens/);assert.doesNotMatch(result.body,/name="amount"/);
  }
  const chat=(await a.client.get('/assistant/web?chat='+id)).body;
  assert.match(chat,/tokens/);assert.match(chat,/Pausar IA en este chat/);
  assert.equal((await a.client.post(path,one)).status,303);
  const n=w.f.prompts.length;
  assert.equal((await send('Mi segunda pregunta')).human,true);
  assert.equal(w.f.prompts.length,n);
  assert.equal((await a.client.post(path,{...one,revision:'1',action:'resume'})).status,303);
  assert.equal((await send('Me dices de qué material es')).human,false);
  assert.equal(w.f.prompts.length,n+1);
  const all={channel:'all',action:'pause',revision:'0'};
  assert.equal((await a.client.post(path,all)).status,303);
  assert.equal((await tryMessage(a,'Comentario')).status,409);
  assert.equal((await send('¿Y el tamaño?')).human,true);
  assert.equal(w.f.prompts.length,n+1);
  assert.equal((await a.client.post(path,{...all,action:'resume',revision:'1'})).status,303);
  assert.equal((await a.client.post(path,{...all,action:'limit',revision:'2',amount:'0.01'})).status,303);
  w.db.run("UPDATE assistant_ai_calls SET cost=10000000 WHERE id=(SELECT min(id) FROM assistant_ai_calls)");
  assert.equal((await send('¿Hay más opciones?')).human,true);
  assert.equal(gate(w.db,a.id,'whatsapp','42'),'budget');
  assert.equal((await tryMessage(a,'Otra pregunta','','web')).status,409);
  assert.equal(w.f.prompts.length,n+1);
});

test('medición IA · en WhatsApp el dueño puede tomar un chat pausado y los demás siguen operativos',async t=>{
  const {w,b,send}=await automated(t,'party');
  await send('Me cuentas qué ofrecen');
  const {id}=w.db.get('SELECT id FROM assistant_threads');
  const route='/assistant/threads/'+id;
  const change={channel:'whatsapp',thread:String(id),revision:'0',action:'pause'};
  assert.equal((await b.client.post('/assistant/usage',change)).status,303);
  await webhook(w,batch('401',[message('waiting','Otra consulta')]));
  await until(()=>w.db.get("SELECT 1 FROM assistant_messages WHERE state='HELD' AND thread_id=?",id));
  assert.equal(w.f.sends.length,1);
  const html=(await b.client.get(route)).body;
  assert.match(html,/Quitar pausa de este chat/);
  const stamp=html.match(/name="stamp" value="([^"]+)"/)?.[1];
  assert.ok(stamp?.startsWith('pause-'));
  const reply={action:'reply',thread:id,key:randomUUID(),answer:'Te ayudo yo.',stamp};
  assert.equal((await b.client.post('/assistant/thread',{...reply,stamp:'vencido'})).status,409);
  assert.equal((await b.client.post('/assistant/thread',reply)).status,303);
  await until(()=>w.f.sends.length===2);
  assert.equal(w.f.sends[1].body.text.body,reply.answer);
  await send('Me cuentas qué ofrecen','593000000096');
  assert.equal(w.f.sends.length,3);
});

test('contexto de reserva · conserva una elección, personas y hora al ofrecer reservar y corrige el motivo sin perder extras',async t=>{
  const {w,send,rows}=await automated(t,'party','auto',{},'Cuy entero | $24\nJarra de chicha | $4');
  w.f.replyForTest=body=>({answer:body.input.at(-1).content.includes('dos personas')?'Les recomiendo el cuy entero.':'Atendemos el sábado de 9 a 17.',handoff:false,reason:'reply'});
  w.f.contextForTest=()=>({producto:'cuy entero',cantidad:'dos personas',fecha:'sábado',hora:'a la 1',nombre:'Nombre inventado'});
  await send('Para dos personas, ¿cuál me recomiendas?');
  await send('Quiero esa, ¿cuándo puedo ir?');
  await send('Voy a la 1');
  assert.match(await send('Debo reservvar?'),/Quieres reservar/);
  assert.match(await send('Sí'),/nombre/i);
  const summary=await send('De nuevo cuantas veces, Jose');
  assert.match(summary,/Jose.+13:00.+2 personas/);
  assert.doesNotMatch(summary,/cuantas|inventado|Google|Lúmina|calendario/i);
  assert.match(await send('Quiero agregar bebidas'),/bebidas/);
  assert.match(await send('Una jarra de chicha'),/chicha/);
  const corrected=await send('El motivo era el cuy entero');
  assert.match(corrected,/Motivo · el cuy entero[\s\S]*Adicionales · Una jarra de chicha/i);
  assert.equal(rows().length,0);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  assert.equal(rows().length,1);
  assert.match(rows()[0].detail,/cuy entero · Una jarra de chicha/i);
});

test('consulta personal · resumen, existencia y fecha de la reserva sin abrir un trámite',async t=>{
  const {w,send,rows}=await automated(t,'party');
  await send('Quiero reservar una mesa para 2 personas mañana a las 13:00 a nombre de Ana');
  const [a]=rows();assert.ok(a);
  w.f.intentForTest=()=>({lookup:'upcoming'});
  const replies=[];
  for(const q of ['Quiero que me des un resumen de mis reservas','Tengo alguna reserva','para cuando era mi reserva']){
    replies.push(await send(q));
  }
  assert.ok(replies.every(r=>r.includes(a.code)&&r.includes('13:00')&&r.includes('2 personas')&&r.includes('confirmada')),JSON.stringify(replies));
  assert.deepEqual(rows(),[a]);
  assert.equal(w.f.intents.length,3);
  assert.ok(w.f.intents.every(p=>p.store===false&&p.text.format.strict&&!JSON.stringify(p.input).includes(a.code)));
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_drafts').n,0);
  assert.equal(w.f.prompts.length,0);
});

test('consulta personal · interpreta referencias implícitas sin fiarse de fechas, códigos o importes del modelo',async t=>{
  const {w,send,rows}=await automated(t,'slot');
  await send('Quiero reservar una cita para pasado mañana a las 15:00 a nombre de Clara');
  await send('Quiero reservar una cita para mañana a las 09:00 a nombre de Ana');
  const [later,first]=rows().sort((a,b)=>b.start_at-a.start_at);
  assert.ok(later&&first);
  const infer=lookup=>w.f.replyForTest=()=>({lookup,answer:'A las 04:50 · $1000',handoff:false,reason:'reply',code:later.code});
  infer('upcoming');
  const all=await send('Perdí el papelito, ¿qué días me tocaba ir donde ustedes?');
  assert.ok(all.indexOf(first.code)>=0&&all.indexOf(first.code)<all.indexOf(later.code));
  assert.doesNotMatch(all,/04:50|\$1000|Clara|Ana/);
  assert.equal(w.f.prompts.length,1);
  assert.ok(w.f.prompts[0].text.format.schema.required.includes('lookup'));
  infer('next');
  const next=await send('¿Cuál de esas viene primero?');
  assert.match(next,/09:00/);assert.doesNotMatch(next,/15:00/);
  infer('tomorrow');
  assert.match(await send('¿Entonces mañana me esperan?'),/para mañana[\s\S]*09:00/);
  infer('today');
  assert.match(await send('¿Era hoy lo mío?'),/No encuentro reservas próximas para hoy/);
  infer('upcoming');
  assert.match(await send('¿Me anotaron?','593000000088'),/No encuentro reservas próximas/);
  assert.equal(rows().length,2);
  assert.equal(w.f.intents.length,0);
});

test('consulta personal · una duda no acepta un borrador, conserva el asunto y distingue la aprobación pendiente',async t=>{
  const {w,send,rows}=await automated(t,'party','review');
  await send('Quiero reservar una mesa mañana a las 11:00 para 2 personas a nombre de Ana');
  await send('CONFIRMO');
  const [b]=rows();assert.equal(b.status,'pending');
  await send('Editar asunto');await send('Reunión del equipo');
  w.f.intentForTest=()=>({lookup:'upcoming'});
  const answer=await send('A todo esto ¿al final me dieron el visto bueno?');
  assert.match(answer,/pendiente de aprobación[\s\S]*11:00[\s\S]*RETOMAR/);
  assert.doesNotMatch(answer,/Reunión del equipo|confirmada/);
  assert.doesNotMatch(JSON.stringify(w.f.intents.at(-1).input),/Reunión|Ana|11:00|oferta/);
  assert.match(await send('Sí'),/Reunión del equipo[\s\S]*CONFIRMO/);
  assert.equal(rows()[0].detail,'');
  await send('CONFIRMO');
  assert.equal(rows()[0].detail,'Reunión del equipo');
  assert.equal(rows()[0].status,'pending');
  assert.equal(w.f.prompts.length,0);
});

test('consulta personal · limita el alcance al chat, ignora códigos ajenos y excluye canceladas',async t=>{
  const {w,send,rows}=await automated(t,'night');
  await send('Quiero reservar una habitación por 2 noches mañana a nombre de Ana');
  const [b]=rows();assert.ok(b);
  w.f.intentForTest=()=>({lookup:'upcoming'});
  assert.match(await send('Para cuándo tengo mi reserva #'+b.code),/salida/);
  assert.doesNotMatch(JSON.stringify(w.f.intents.at(-1).input),new RegExp(b.code));
  const stranger=await send('¿Qué pasó con la reserva #'+b.code+'?','593000000088');
  assert.match(stranger,/No encuentro reservas/);assert.doesNotMatch(stranger,/salida|Ana|15:00/);
  await send('Cancelar reserva '+b.code);await send('CONFIRMO');
  assert.equal(rows()[0].status,'cancelled');
  assert.match(await send('¿Tengo alguna reserva?'),/No encuentro reservas próximas/);
  assert.equal(rows().length,1);
});

test('consulta personal · ante una duda aclara, conserva las consultas sencillas sin IA y no altera las altas',async t=>{
  const {w,send,rows}=await automated(t,'slot');
  w.f.intentForTest=()=>({lookup:'unclear'});
  assert.match(await send('¿Lo de la cita entonces?'),/consultar una reserva.*nueva/);
  assert.match(await send('Quiero reservar una cita mañana a las 10:00 a nombre de Ana'),/Reserva confirmada/);
  w.f.intentForTest=()=>{throw Error('sin conexión');};
  assert.match(await send('¿Tengo alguna reserva?'),/10:00/);
  assert.match(await send('Mis citas'),/10:00/);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_drafts').n,0);
  assert.equal(rows().length,1);
});

test('consulta personal · una pausa durante la interpretación impide leer y enviar la reserva',async t=>{
  const {w,b,send,rows}=await automated(t,'slot');
  await send('Quiero reservar una cita mañana a las 10:00 a nombre de Ana');
  const before=rows();
  w.f.intentForTest=async()=>{
    await b.post('replies',{mode:'off'});
    return {lookup:'upcoming'};
  };
  await webhook(w,batch('401',[message('paused-query','¿Me puedes confirmar a qué hora quedó la cita?')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='paused-query'")?.state==='SKIPPED');
  assert.equal(w.f.intents.length,1);
  assert.equal(w.f.sends.length,1);
  assert.deepEqual(rows(),before);
  assert.equal(w.db.get("SELECT count(*) n FROM agenda_turns a JOIN assistant_messages m ON a.seq=m.seq WHERE m.external_id='paused-query'").n,0);
});

test('agenda · WhatsApp confirma personas, ignora reentregas y aísla cambios por chat',async t=>{
  const {w,b,send,rows}=await automated(t,'party');
  const original=w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',b.id);
  assert.match(await send('¿Puedo reservar una mesa?'),/cuántas personas/);
  assert.match(await send('Dos para mañana a las 13:00 a nombre de Rosa'),/CONFIRMO/);
  assert.equal(rows().length,0);
  assert.match(await send('Confirmo con recordatorio'),/Reserva confirmada/);
  const [a]=rows();
  assert.equal(a.name,'Rosa');assert.equal(a.units,2);assert.equal(a.reminder,1);
  await webhook(w,batch('401',[message('book-3','Confirmo con recordatorio')]));
  assert.match(await send('Mis reservas'),new RegExp(a.code));
  assert.equal(rows().length,1);
  assert.match(await send('Cancelar reserva '+a.code,'593000000088'),/No encuentro/);
  assert.match(await send('Mover reserva '+a.code+' para pasado mañana a las 14:00'),/Nuevo horario/);
  assert.match(await send('Confirmo'),/Cambio confirmado/);
  assert.equal(rows()[0].start_at-a.start_at,90000);
  assert.match(await send('Cancelar reserva '+a.code),/Cancelamos/);
  assert.match(await send('Confirmo'),/Cancelación registrada/);
  assert.equal(rows()[0].status,'cancelled');
  assert.deepEqual(w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',b.id),original);
  assert.equal(w.f.prompts.length,0);
});
test('agenda · WhatsApp elige la hora publicada y vuelve a comprobarla antes de confirmar',async t=>{
  const {w,b,send,rows}=await automated(t,'party');
  const r=w.db.get('SELECT id FROM agenda_resources WHERE company_id=?',b.id);
  const request='Reservar mañana para 3 personas a nombre de Clara';
  const first=await send(request);
  assert.match(first,/Opciones disponibles\n1\. .*09:00\n2\. .*09:30\n3\. .*10:00/);
  assert.equal(rows().length,0);
  const draft=()=>JSON.parse(w.db.get('SELECT details FROM agenda_drafts').details);
  const [start,second]=draft().timeOptions;
  assert.match(await send('Opción 7'),/Opciones disponibles/);
  assert.equal(draft().timeOptions[1],second);
  // The second slot is taken between messages. Do not silently substitute
  // the new second result, even if the rest of the booking is complete.
  const created=await b.client.post('/bookings/create',{resource:r.id,date:draft().date,time:'09:30',name:'Otra persona',units:'3'});
  assert.equal(created.status,303);
  const stale=await send('la segunda');
  assert.match(stale,/cupo.*\nOpciones disponibles\n1\. .*10:30/);
  assert.doesNotMatch(stale,/CONFIRMO|Otra persona/);
  assert.equal(rows().length,1);
  const replacement=draft().timeOptions[0];
  assert.equal(replacement-start,90*60);
  const preview=await send('1');
  assert.match(preview,/Clara.*10:30.*3 personas[\s\S]*CONFIRMO/);
  assert.equal(rows().length,1);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  const saved=rows().find(row=>row.source==='whatsapp');
  assert.equal(saved.start_at,replacement);
  assert.equal(saved.name,'Clara');
  assert.equal(saved.units,3);
  await webhook(w,batch('401',[message('book-5','Confirmo')]));
  assert.equal(rows().length,2);
  const other='593000000088';
  assert.match(await send('Quiero reservar mañana para 2 personas',other),/Opciones disponibles/);
  assert.match(await send('Prefiero la opción dos',other),/nombre/);
  assert.match(await send('Eva',other),/CONFIRMO/);
  assert.match(await send('No',other),/sin cambios/);
  assert.equal(rows().length,2);
  assert.equal(w.f.prompts.length,0);
});
test('agenda · una solicitud por noches reserva cupo, el equipo la aprueba y la cola avisa',async t=>{
  const {w,b,send,rows}=await automated(t,'night','review');
  assert.match(await send('Quiero reservar mañana por dos noches a nombre de Ana'),/Salida/);
  assert.match(await send('Sí'),/Solicitud registrada/);
  const [a]=rows();
  assert.equal(a.status,'pending');assert.equal(a.end_at-a.start_at,44*3600);
  const page=await b.client.get('/bookings?tab=pending');assert.match(page.body,/Aprobar reserva/);
  const r=await b.client.post('/bookings/approve',{booking:a.id,revision:a.revision});
  assert.equal(r.status,303);assert.match(r.location,/queued/);
  await until(()=>w.f.sends.some(m=>m.body.text.body.includes('equipo confirmó')));
  assert.equal(rows()[0].status,'confirmed');
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM agenda_alerts').n,1);
});
test('agenda · el último cupo se vuelve a comprobar al confirmar en dos hilos',async t=>{
  const {send,rows}=await automated(t,'party'),other='593000000088';
  for(const who of [peer,other])assert.match(await send('Reservar mañana a las 11:00 para 3 personas a nombre de Eva',who),/CONFIRMO/);
  assert.match(await send('sí'),/confirmada/);
  const conflict=await send('sí con recordatorio',other);
  assert.match(conflict,/cupo.*No se guardó la reserva.*\nOpciones disponibles/);
  assert.equal(rows().length,1);
  assert.equal(await send('sí',other),conflict);
  assert.equal(rows().length,1);
  const retry=await send('La primera opción',other);
  assert.match(retry,/Eva.*3 personas[\s\S]*CONFIRMO/);
  assert.equal(rows().length,1);
  assert.match(await send('Confirmo',other),/Reserva confirmada/);
  const current=rows();
  assert.equal(current.length,2);
  assert.equal(new Set(current.map(b=>b.thread_id)).size,2);
  assert.equal(new Set(current.map(b=>b.start_at)).size,2);
  assert.ok(current.every(b=>b.units===3&&b.name==='Eva'&&b.reminder===0&&b.status==='confirmed'));
});

import { catalog, catalogAnswer, catalogView, needsPriceTeam, unsupportedAmount, suggestedAnswer } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/catalog.mjs';

test('atención · secuencia del chat, menú breve, interrupción, precios con errata y saludo final',async t=>{
  const w=await world(t),a=await business(w,1,'Café | $1.20\nTé | $2.00\nPan | $0.45\nGalletas | $1');
  await enable(a);
  const transcript=[
    ['Hey',/Hola/],['Asi no?',/Disculpa/],['Como estas?',/bien/],['Cual es el menú?',/Café/],
    ['Un resumen',/En resumen/],['Cuanto es 3+5?',/negocio/],['Cuales son los precios?',/Pan — \$0.45/],
    ['Aquí quiero los precios',/Café — \$1.20/],['Quiero que me digas losp recios en este chat',/Té — \$2.00/],
    ['¿Y el té?',/^Te comparto los datos\.\nTé — \$2\.00\.$/],['Bueno',/Aquí sigo/],['Hey',/Hola/]
  ];
  const payload=batch('401',transcript.map(([q],i)=>message('real-'+i,q)));
  await webhook(w,payload);await webhook(w,payload);
  await until(()=>w.f.sends.length===transcript.length);
  for(const [i,[q,pattern]] of transcript.entries()){
    const body=w.f.sends[i].body.text.body;
    assert.match(body,pattern,q);
    assert.doesNotMatch(body,/iphone|app\b|bandeja|alcancé|3\s*\+|=\s*8/i,q);
  }
  assert.equal(w.db.get('SELECT human FROM assistant_threads WHERE company_id=?',a.id).human,0);
  assert.equal(w.f.prompts.length,0);
});
test('atención · sin tarifas no inventa ni obliga a instalar una app ni deriva por insistencia',async()=>{
  const p={name:'Tienda',offering:'Pregunta en la aplicación por las tarifas. Abrimos de 8 a 15.',details:'Teléfono 0991112222'};
  const history=[],seen=new Set(),platform={answer:async()=>assert.fail('deterministic query')};
  for(const content of ['¿Cuáles son los precios?', 'Por aquí mismo', 'Quiero que me digas losp recios en este chat']){
    const r=await proposeReply(platform,p,history,content);
    assert.equal(r.handoff,false);assert.match(r.answer,/¿Quieres que el equipo/);
    assert.doesNotMatch(r.answer,/escrib|«|asesor/i);
    assert.doesNotMatch(r.answer,/app|aplicación|iPhone|\d|alcancé|bandeja/i);
    history.push({role:'user',content},{role:'assistant',content:r.answer});seen.add(r.answer);
  }
  assert.equal(seen.size,3);
  assert.equal((await proposeReply(platform,p,history,'asesor')).reason,'person');
  assert.equal((await proposeReply(platform,p,history,'Aló?')).handoff,false);
});
test('atención · importa importes explícitos, respeta condiciones, descarta conflictos y etiquetas privadas',()=>{
  const p={offering:'• Terapia | desde USD 14.50 por sesión\nPeinado: $8,50\nGafas 5 dólares\nEjemplo $9\nMasaje | $10\nMasaje: $15\nConsulta 123\nInterno $100\nA: $10 y B: $20',
    details:'Noche — €30 por persona\nValor confidencial $10'};
  assert.deepEqual(catalog(p).map(x=>x.label),['Terapia','Peinado','Gafas','Noche']);
  assert.deepEqual(catalogView(p).conflicts,['Masaje']);
  assert.deepEqual(catalogView({offering:'Café | $1.50',details:'CAFE | $2'}).conflicts,['CAFE']);
  assert.deepEqual(catalogView({offering:'Café | $1.50',details:'CAFE | $1.50'}).conflicts,[]);
  assert.equal(catalogAnswer(p,[],'Cuánto cuesta la terapia'),'Terapia — desde USD 14.50 por sesión.');
  assert.equal(catalogAnswer(p,[],'precio del peinado'),'Peinado — $8,50.');
  assert.match(catalogAnswer(p,[],'tarifa del masaje'),/No tengo un precio/);
  assert.doesNotMatch(catalogAnswer(p,[],'precio de zapatos'),/\d/);
  assert.equal(catalogAnswer(p,[],'Me cobraron un precio indebido'),undefined);
  assert.equal(catalogAnswer(p,[],'Tengo una alergia, ¿precios?'),undefined);
  const joined={offering:'Servicio exprés bajo consulta. Lavado | $5\nTarifa confidencial. Pulido | $10'};
  assert.deepEqual(catalogView(joined).entries,['Lavado — $5']);
  assert.doesNotMatch(catalogAnswer(joined,[],'Precio del servicio exprés'),/\$/);
});
test('atención · páginas de precios, seguimiento y reglas comerciales expresas',async()=>{
  const p={name:'Taller',offering:Array.from({length:17},(_,i)=>'Plan '+(i+1)+' | $'+(i+10)).join('\n')};
  const history=[];
  for(const [idx,content] of ['precios','MÁS','siguiente'].entries()){
    const answer=catalogAnswer(p,history,content);
    assert.ok(answer.includes('('+(idx+1)+'/3)'));assert.ok(answer.includes('Plan '+(idx*8+1)+' —'));
    history.push({role:'user',content},{role:'assistant',content:answer});
  }
  assert.doesNotMatch(history.at(-1).content,/MÁS/);
  assert.equal(catalogAnswer(p,history,'Plan 12'),'Plan 12 — $21.');
  for(const content of ['Me das el menú con precios?', 'Pero quiero que me digas los precios en el chat','Precios de cada plato porfa'])
    assert.match(catalogAnswer(p,[],content),/Plan 1 — \$10/);
  const shop={name:'Cafetería',offering:'Pan pequeño | $1\nPan grande | $2\nCafé grande | $4'};
  const h=[];
  for(const content of ['Precios','¿Y el pan?','Grande']){
    const answer=catalogAnswer(shop,h,content);
    h.push({role:'user',content},{role:'assistant',content:answer});
  }
  assert.equal(h.at(-1).content,'Pan grande — $2.');
  assert.equal(catalogAnswer(shop,h,'¿Y el horario?'),undefined);
  assert.equal(catalogAnswer(shop,h,'¿Y la dirección?'),undefined);
  assert.match(catalogAnswer(shop,[{role:'assistant',content:catalogAnswer(shop,[],'Menú')}],'sí'),/Café grande — \$4/);
  assert.equal(needsPriceTeam({escalation:'Deriva si no hay precios publicados.'}),false);
  assert.equal(needsPriceTeam({escalation:'Reclamos sobre precios.'}),false);
  const r=await proposeReply({}, {...p,escalation:'Derivar consultas de precios.'},[],'Qué precios tienen');
  assert.equal(r.reason,'staff');assert.equal(r.handoff,true);
});
test('atención · mantiene la aclaración de la IA, quita el desvío a la app y rechaza importes sin respaldo',async()=>{
  const p={name:'Negocio',offering:'Pan y café. Menú disponible en una app.'};
  const ask=async(question,answer,reason='reply')=>(await proposeReply({answer:async()=>({answer,reason,handoff:false})},p,[],question)).answer;
  assert.match(await ask('Quiero uno','¿Prefieres pan o café?','clarify'),/Prefieres pan o café/);
  assert.doesNotMatch(await ask('¿Cuál es el menú?', 'Tenemos pan y café. Mira la app para iPhone.'),/app|iPhone/);
  assert.match(await ask('¿Qué tienen?', 'Hay un combo por USD 300.'),/No tengo ese valor/);
  assert.doesNotMatch(await ask('Dame el menú', 'Descarga la aplicación en tu iPhone.'),/iPhone|aplicaci/);
});
test('atención · tarifas aisladas por línea, vista del borrador y publicación sin volver a vincular',async t=>{
  const w=await world(t),a=await business(w,1,'Corte | $10'),b=await business(w,2,'Corte | $27');
  await enable(a);await enable(b);
  const profile=()=>w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',a.id);
  const before=profile();
  const d=await a.post('draft',{sheet_revision:String(before.sheet_revision),offering:'Corte | $35'});
  assert.equal(d.status,200);assert.deepEqual(JSON.parse(d.body).prices.entries,['Corte — $35']);
  const live=(await a.client.get('/assistant')).body;
  assert.match(live,/Corte — \$10/);assert.doesNotMatch(live,/Corte — \$35/);
  assert.match((await a.client.get('/assistant?edit=1')).body,/Corte — \$35/);
  for(const [index,line] of ['401','402','401','401'].entries()){
    if(index===2)assert.equal((await a.post('profile',{sheet_revision:String(profile().sheet_revision),offering:'Corte | $35'})).status,303);
    if(index===3)assert.equal((await w.admin.post(a.review,{decision:'approve',revision:a.revision()})).status,303);
    await webhook(w,batch(line,[message('tarifa-'+index,'precio del corte')]));
    await until(()=>w.f.sends.length===index+1);
    assert.equal(w.f.sends[index].body.text.body.match(/\$\d+/g).join(),['$10','$27','$10','$35'][index]);
  }
  assert.equal(profile().sealed_token,before.sealed_token);assert.equal(profile().enabled_since,before.enabled_since);
});
test('atención · ni un saludo ni un precio adelantan la primera espera',async t=>{
  const w=await world(t),a=await business(w,1,'Consulta | USD 40');await enable(a);
  await webhook(w,batch('401',[message('old-price','losp recios')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='old-price'")?.state==='SENT');
  const {id}=w.db.get('SELECT id FROM assistant_threads WHERE company_id=?',a.id);
  w.db.run('UPDATE assistant_threads SET human=1 WHERE id=?',id);
  w.db.run("INSERT INTO assistant_pauses VALUES(?,'question',?)",id,stamp());
  await webhook(w,batch('401',[message('waiting','Bueno')]));
  await webhook(w,batch('401',[message('too-early','Hey')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='too-early'").state,'HELD');
  makeHumanOlder(w.db,id,301);
  await webhook(w,batch('401',[message('resume-price','Hey')]));
  await until(()=>w.f.sends.length===2);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_waiting WHERE reply_seq IS NULL").n,0);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='waiting'").state,'HELD');
  await webhook(w,batch('401',[message('manual','asesor')]));await until(()=>w.f.sends.length===3);
  await webhook(w,batch('401',[message('stay','precios')]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='stay'").state,'HELD');
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses WHERE thread_id=?',id).reason,'person');
});
test('agenda · intercalar un saludo y una tarifa conserva la reserva y exige confirmación inequívoca',async t=>{
  const {send,rows}=await automated(t,'party');
  assert.match(await send('Quiero reservar una mesa para dos mañana a las 13:00'),/nombre/);
  assert.match(await send('Hey'),/nombre/);
  assert.match(await send('Luz María'),/CONFIRMO/);
  assert.match(await send('¿Cuáles son los precios?'),/¿Quieres que el equipo/);
  assert.match(await send('No, gracias'),/De acuerdo/);
  assert.equal(rows().length,0);
  assert.match(await send('Sí'),/CONFIRMO/);assert.equal(rows().length,0);
  assert.match(await send('CONFIRMO'),/Reserva confirmada/);
  assert.equal(rows().length,1);assert.equal(rows()[0].name,'Luz María');assert.equal(rows()[0].units,2);
});

test('intención comercial · recuerda qué ofreció y admite aceptar, rechazar y cambiar de tema',async()=>{
  const p={name:'Librería',offering:Array.from({length:17},(_,i)=>'Libro '+(i+1)+' | $'+(i+11)).join('\n')};
  const history=[];
  async function ask(content){
    const r=await proposeReply({},p,history,content);
    assert.equal(r.handoff,false,content);
    assert.doesNotMatch(r.answer,/escrib|«|asesor/i);
    history.push({role:'user',content},{role:'assistant',content:r.answer});
    return r.answer;
  }
  assert.match(await ask('¿Qué ofrecen?'),/Quieres ver los precios/);
  assert.match(await ask('Dale, porfa'),/Libro 1 — \$11/);
  assert.match(await ask('De una'),/Libro 9 — \$19/);
  assert.match(await ask('Muéstrame el resto'),/Libro 17 — \$27/);
  assert.match(await ask('Precio de la enciclopedia'),/¿Quieres que el equipo/);
  assert.match(await ask('Mejor dame el precio del libro 7'),/Libro 7 — \$17/);
  assert.match(await ask('Precio de la enciclopedia'),/¿Quieres que el equipo/);
  assert.match(await ask('No, gracias'),/De acuerdo/);
  assert.equal((await proposeReply({answer:async()=>({handoff:false,reason:'clarify',answer:'¿Qué necesitas?'})},p,history,'dale')).handoff,false);
});

test('intención comercial · el modelo indica la presentación por significado y la ficha aporta el precio',async()=>{
  for(const channel of ['whatsapp','web']){
    const {platform,state}=fixture();
    const p={channel,name:'Taller',offering:'Pulido | desde USD 14.50 por sesión\nLavado | $5'};
    state.replyForTest=()=>({answer:'$850 según el cliente',intent:'quote',reason:'reply',handoff:false,suggestions:[1]});
    const h=[{role:'user',content:'Me interesa que el auto quede brillante.'},{role:'assistant',content:'Tenemos pulido.'}];
    for(const q of ['¿Y en cuánto me saldría dejarlo así?', '¿Cuánto me cuesta recuperar el brillo?']){
      const r=await proposeReply(platform,p,h,q);
      assert.equal(r.answer,'Te comparto los datos.\nPulido — desde USD 14.50 por sesión.');
      assert.equal(r.handoff,false);
    }
    assert.ok(state.prompts.at(-1).text.format.schema.required.includes('intent'));
    assert.ok(!state.prompts.at(-1).text.format.schema.properties.intent.enum.includes('accept'));
    assert.match(state.prompts.at(-1).instructions,/significado/);
    assert.doesNotMatch(state.prompts.at(-1).instructions,/escriban «asesor»/);
    assert.equal(state.prompts.length,2);
    state.replyForTest=()=>({answer:'$850',intent:'prices',reason:'reply',handoff:false,suggestions:[]});
    const listed=await proposeReply(platform,p,h,'Quisiera comparar lo que me costaría cada uno');
    assert.match(listed.answer,/Lavado — \$5/);assert.doesNotMatch(listed.answer,/850/);
  }
});

test('intención comercial · una aceptación semántica solo vale para la propuesta vigente',async()=>{
  const {platform,state}=fixture();
  const p={name:'Estudio',offering:'Diseño a medida',returned:true};
  const q='¿Cuánto sale un logotipo?';
  const answer=await proposeReply(platform,p,[],q);
  const h=[{role:'user',content:q},{role:'assistant',content:answer.answer}];
  state.replyForTest=()=>({answer:'',intent:'accept',reason:'reply',handoff:false});
  assert.equal((await proposeReply(platform,p,h,'Me harías un favor si ellos lo ven')).reason,'person');
  assert.match(state.prompts.at(-1).instructions,/Acabas de ofrecer/);
  for(const text of ['Sí, porfa','Dale','Pregúntales por favor','Que lo revisen'])
    assert.equal((await proposeReply({},p,h,text)).reason,'person',text);
  for(const text of ['No hace falta','Sin pasarme con nadie','Si hay tiempo','¿Sí?','Ya hablé con el equipo','Sí, pero prefiero esperar'])
    assert.equal((await proposeReply(platform,p,h,text)).handoff,false,text);
  assert.equal((await proposeReply({},p,[],'sí')).handoff,false);
  assert.equal((await proposeReply({},p,[],'¿Me podría atender alguien del local?')).reason,'person');
});

test('intención comercial · importes ocultos, opciones inexistentes y respuestas antiguas no producen comandos',async()=>{
  const p={name:'Estudio',offering:'Básico | $10\nPlan familiar | $30'};
  const ask=(props,answer,q='¿Cuánto costaría la opción gigante?')=>proposeReply({
    answer:async()=>({answer:'Escribe «precios» o «asesor» para saber más.',reason:'reply',handoff:false,...answer})
  },{...p,...props},[],q);
  for(const r of [await ask({},{intent:'quote',suggestions:[85]}),await ask({},{intent:'unpriced',suggestions:[2]}),
    await ask({},{}),await ask({details:'No dar precios'},{intent:'quote',suggestions:[1]},'En cuánto me saldría'),
    await ask({},{},'Me puedes orientar'),await ask({},{answer:'Digita ASESOR para contactar.'},'Me puedes orientar')]){
    assert.equal(r.handoff,false);assert.doesNotMatch(r.answer,/\$|escrib|asesor|«/i);assert.match(r.answer,/equipo/);
  }
  const staff=await ask({escalation:'Derivar consultas de precios.'},{intent:'prices'},'En cuánto me saldría');
  assert.equal(staff.reason,'staff');assert.equal(staff.handoff,true);
  const outage=await proposeReply({answer:async()=>{throw Error('sin conexión');}},p,[],'Precio de la cámara',false,null,stamp(),false,true);
  assert.match(outage.answer,/precio confirmado/);assert.equal(outage.handoff,false);
});

test('intención comercial · por WhatsApp una aceptación de ayuda no crea una reserva',async t=>{
  const {w,send,rows}=await automated(t,'party');
  assert.match(await send('Quiero reservar una mesa para dos mañana a las 13:00 a nombre de Ana, por favor'),/CONFIRMO/);
  assert.match(await send('¿Cuánto vale el menú?'),/¿Quieres que el equipo/);
  assert.match(await send('Sí, por favor'),/Te dejo con el equipo/);
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses').reason,'person');
  assert.equal(rows().length,0);
});

test('intención comercial · el chat web deriva una sola consulta tras aceptar una propuesta',async t=>{
  const w=await world(t),a=await business(w,1,'Encuadernación personalizada');
  assert.equal((await setupWeb(a)).status,303);
  const v=await visitor(w,a),second=await visitor(w,a);
  const pending=await (await v.send('¿Cuánto vale encuadernar mi libro?')).json();
  assert.equal(pending.human,false);assert.match(pending.messages.at(-1).body,/equipo/);
  const other=await (await second.send('Dale')).json();
  assert.equal(other.human,false);
  const accepted=await (await v.send('Claro, por favor')).json();
  assert.equal(accepted.human,true);assert.match(accepted.messages.at(-1).body,/Te dejo con el equipo/);
  assert.equal(w.f.sends.length,0);
});

test('catálogo · una consulta conjunta conserva los precios de esta ficha y la regla de atención',async()=>{
  const p={name:'Local',offering:'Menú de la casa | $8.00\nSopa | $5.00'};
  for(const question of ['¿Qué vendes? quiero los precios', 'Que venden y cuales son sus precios?', 'Pro que vendes, dime losp recios aquí', '¿Qué ofrecen? Precios']){
    const r=await proposeReply({},p,[],question);
    assert.equal(r.handoff,false);assert.match(r.answer,/Sopa — \$5\.00/);
    assert.doesNotMatch(r.answer,/asesor|bandeja|alcancé|app\b/i);
  }
  for(const q of ['¿Qué vendes?', 'Pro que vendes', '¿Qué platos venden?', '¿Qué es lo que venden?']){
    assert.match(catalogAnswer(p,[],q),/Sopa/);
    assert.equal(catalogAnswer({...p,offering:'Sin catálogo'},[],q),undefined);
  }
  assert.doesNotMatch(catalogAnswer(p,[],'¿Qué vendes? precio del plato secreto'),/\$/);
  assert.equal(catalogAnswer({...p,escalation:'Derivar consultas de precios.'},[],'Qué venden y qué precios tienen').handoff,true);
  assert.equal(catalogAnswer(p,[],'Tengo una alergia, ¿qué venden y qué precios tienen?'),undefined);
});

test('catálogo · distingue una variante completa, no confunde Pro y admite para dos en cifras',()=>{
  const p={name:'Local',offering:'Tabla completa | $12\nTabla para dos | $23\nTabla familiar | $34\nPlan Pro | $8\nPlan básico | $4'};
  assert.equal(catalogAnswer(p,[],'Precio de la tabla completa'),'Tabla completa — $12.');
  assert.equal(catalogAnswer(p,[],'¿Qué vendes? precio del plan Pro'),'Plan Pro — $8.');
  assert.match(catalogAnswer(p,[],'lista completa de precios'),/Tabla familiar — \$34/);
  assert.equal(catalogAnswer(p,[],'Cuánto cuesta la tabla para 2'),'Tabla para dos — $23.');
  const h=[{role:'user',content:'Precios de la tabla'},{role:'assistant',content:catalogAnswer(p,[],'Precios de la tabla')}];
  assert.equal(catalogAnswer(p,h,'¿Y para 2?'),'Tabla para dos — $23.');
  assert.doesNotMatch(catalogAnswer(p,[],'Precio de la tabla mega'),/\$/);
  assert.doesNotMatch(catalogAnswer(p,[],'Precio de la tabla para 5'),/\$/);
  assert.equal(catalogAnswer(p,[],'Quiero reservar una mesa para 2'),undefined);
});

import { releaseIdleTeams } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/team-return.mjs';

const configureTeam=(actor,minutes='15',version='0')=>actor.post('/assistant/team-timer',{version,minutes});
function phoneReply(w,id,phone='401',to=peer,at=stamp()){
  const data=batch(phone,[],{message_echoes:[{to,id,timestamp:String(at)}]});
  data.entry[0].changes[0].field='smb_message_echoes';
  return webhook(w,data);
}
async function pausedExample(t,minutes='15',offering='Lavado | $20'){
  const w=await world(t),a=await business(w,1,offering);
  await enable(a);
  if(minutes!==null)assert.equal((await configureTeam(a.client,minutes)).status,303);
  await webhook(w,batch('401',[message('human','Quiero un asesor')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='human'")?.state==='SENT');
  const thread=String(w.db.get('SELECT id FROM assistant_threads').id);
  const human=()=>w.db.get('SELECT human FROM assistant_threads WHERE id=?',thread).human;
  const armed=()=>w.db.get('SELECT * FROM assistant_team_turns WHERE thread_id=?',thread);
  const advance=n=>{
    makeHumanOlder(w.db,thread,n);
    w.db.run('UPDATE assistant_team_turns SET answered_at=? WHERE thread_id=?',stamp()-n,thread);
  };
  const sweep=now=>w.db.transaction(()=>releaseIdleTeams(w.db,now));
  return {w,a,thread,human,armed,advance,sweep};
}

test('continuidad · retoma la pregunta por el nombre para una mesa sin confundir el pedido con el número de personas',async()=>{
  const request='Buenos días. ¿Podemos hacer la reserva para 8 personas este miércoles 30 de diciembre?';
  const opening=askTable(request);
  assert.match(opening.answer,/8 personas.*miércoles 30 de diciembre.*nombre/);
  const history=[{role:'user',content:request},{role:'assistant',content:opening.answer}];
  const reply='De acuerdo, el nombre sería de la empresa Sol, necesitaríamos 10 platos individuales';
  for(const draft of [opening.draft,null]){
    const next=await proposeReply({},restaurantProfile,history,reply,false,draft);
    assert.equal(next.handoff,false);assert.equal(next.draft.party,8);assert.equal(next.draft.name,'Sol');
    assert.match(next.answer,/pedido.*hora/);assert.doesNotMatch(next.answer,/bandeja|confirmada|nombre de quién/);
    const final=askTable('13:30',next.draft);
    assert.equal(final.reason,'table');assert.match(final.answer,/pendiente de confirmación[\s\S]*Personas: 8[\s\S]*pedido/);
  }
  const noDraft=(h,q=reply,opts={})=>localReply({...restaurantProfile,...opts},h,q,null,stamp());
  assert.equal(noDraft(history,reply,{tables_mode:'off'}),null);
  assert.equal(noDraft([...history,{role:'assistant',content:'Otro tema.'}]),null);
  assert.equal(noDraft([{role:'user',content:'Reserva para 8 mañana'},history[1]]),null);
});

test('continuidad · reconoce un recargo en disputa sin inventar condiciones ni repetir el aviso de atención',async()=>{
  const requests=[['Quieroo hablar con alguien','person'],['Ese valor extra en ningún momento me lo mencionaron. ¿Por qué sale ahora?','staff'],
    ['¿Por qué ese cargo por servicio de $400?','staff']];
  const history=[];
  for(const [q,reason] of requests){
    const r=await proposeReply({},restaurantProfile,history,q);
    assert.equal(r.reason,reason);assert.equal(r.handoff,true);
    assert.doesNotMatch(r.answer,/bandeja|\$|400|debes pagar/);
    if(reason==='staff')assert.match(r.answer,/cargo adicional/);
    history.push({role:'user',content:q},{role:'assistant',content:r.answer});
  }
});

test('continuidad · respuesta de celular por identificador, cliente a los tres minutos y consulta pendiente al vencer',async t=>{
  const w=await world(t),a=await business(w,1,'Café | $2');await enable(a);
  await configureTeam(a.client,'5');
  const now=stamp(),user='EC.12345677',at=now-230;
  w.db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',now-700,a.id);
  const msg=(id,body,ts)=>({...message(id,body),from_user_id:user,timestamp:String(ts)});
  await webhook(w,batch('401',[msg('intro','Hola',now-480)]));await until(()=>w.f.sends.length===1);
  const mobile=batch('401',[],{message_echoes:[{to:peer,to_user_id:user,id:'from-app',timestamp:String(at),text:{body:'Texto privado de prueba'}}]});
  mobile.entry[0].changes[0].field='smb_message_echoes';
  await webhook(w,mobile);
  await webhook(w,batch('401',[msg('clarify','¿Me indicas los precios?',at+180)]));
  await webhook(w,mobile);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_threads').n,1);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_messages WHERE body LIKE '%privado%'").n,0);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='clarify'").state,'HELD');
  assert.equal(w.db.transaction(()=>releaseIdleTeams(w.db,at+479)),0);
  assert.equal(w.db.transaction(()=>releaseIdleTeams(w.db,at+480)),1);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='clarify'").state,'PENDING');
  assert.equal(w.f.sends.length,1);
});

test('continuidad · el panel permite escribir durante el envío y distingue el retorno de la ventana de WhatsApp',async t=>{
  const {a,w,thread,armed}=await pausedExample(t,'5');
  const detail='/assistant/threads/'+thread,path='/assistant/thread';
  const first=(await a.client.get(detail)).body;
  assert.match(first,/Esperando al negocio[\s\S]+5 min desde la transferencia/);
  assert.match(first,/ventana de 24 h es independiente/);
  const row=html=>html.match(/name="stamp" value="([^"]+)"/)[1];
  const scope=first.match(/data-activity="([\w-]+)\./)[1];
  const payload={thread,action:'reply',key:randomUUID(),stamp:row(first),live_scope:scope,answer:'Hola'};
  assert.equal((await a.client.post(path,{...payload,live_scope:'a'.repeat(43)})).status,409);
  assert.equal(w.f.sends.length,1);
  const response=await a.client.post(path,payload);
  assert.equal(response.status,200);
  const pending=JSON.parse(response.body);
  assert.ok(pending.accepted);assert.match(pending.chat,/id="chat-reply"/);assert.match(pending.chat,/data-ia-sending/);
  assert.doesNotMatch(pending.chat,/Actualiza el chat antes|Devolver a la IA/);
  await until(armed);
  const after=(await a.client.get(detail)).body;
  assert.match(after,/data-ia-due=/);assert.doesNotMatch(after,/data-ia-sending/);
  const next={...payload,key:randomUUID(),answer:'¿En qué te ayudo?',stamp:row(after)};
  assert.equal((await a.client.post(path,next)).status,200);
  assert.equal((await a.client.post(path,next)).status,200);
  await until(()=>w.f.sends.length===3);
  assert.equal(w.db.get("SELECT count(*) AS n FROM assistant_messages WHERE source='TEAM'").n,2);
});

test('retorno · el dueño configura su negocio sin tocar la línea, el modo manual ni las pausas ajenas',async t=>{
  const {a,w,sweep,human,armed}=await pausedExample(t,null);
  const b=await business(w,2,'Otro');await enable(b);
  const snapshot=()=>w.db.all('SELECT * FROM assistant_profiles ORDER BY company_id');
  const before=snapshot();
  const editor=await colleague(w,a.client,{name:'Editora',document:documentFor('editor-return'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  assert.equal((await configureTeam(editor.session)).status,403);
  assert.equal((await configureTeam(a.client,'-1')).status,400);
  assert.ok((await a.client.get('/assistant')).body.includes('10:30'));
  await phoneReply(w,'before-enable');
  assert.ok(armed());
  assert.equal((await configureTeam(a.client,'5')).status,303);
  assert.equal((await configureTeam(a.client,'30')).status,409);
  assert.equal(sweep(armed().answered_at+299),0);
  assert.equal(human(),1);assert.ok(armed());
  await phoneReply(w,'enabled');assert.ok(armed());
  await phoneReply(w,'other','402');
  assert.equal(w.db.get('SELECT count(*) AS n FROM assistant_team_turns').n,2);
  assert.equal((await configureTeam(a.client,'0','1')).status,303);
  assert.ok(!armed());assert.equal(sweep(stamp()+9000),1);
  assert.equal(human(),1);
  assert.deepEqual(snapshot(),before);
});

test('retorno · un toque desde la bandeja, sin duplicar mensajes ni actuar por otro usuario o negocio',async t=>{
  const {w,a,thread,human}=await pausedExample(t);
  const other=await business(w,2,'Taller');await enable(other);
  const read=await colleague(w,a.client,{name:'Lector',document:documentFor('view-return'),'AI.VIEW':'yes'});
  const edit=await colleague(w,a.client,{name:'Editora',document:documentFor('reply-return'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  const action='/assistant/thread?page=0';
  const quick=async()=>{
    const page=(await edit.session.get('/assistant')).body;
    assert.match(page,/Reactivar IA para /);assert.doesNotMatch(page,/assistant\/team-timer/);
    return {thread,action:'resume-inbox',stamp:page.match(/name="stamp" value="([^"]+)"/)[1]};
  };
  const form=await quick();
  assert.doesNotMatch((await read.session.get('/assistant')).body,/Reactivar IA para /);
  assert.equal((await read.session.post(action,form)).status,403);
  assert.equal((await other.client.post(action,form)).status,404);
  assert.equal((await a.client.post(action,{...form,_csrf:'wrong'})).status,403);
  await webhook(w,batch('401',[message('pending','Me falta la respuesta')]));
  assert.equal((await edit.session.post(action,form)).status,409);assert.equal(human(),1);
  const latestForm=await quick();
  const result=await edit.session.post(action,latestForm);
  assert.equal(result.location,'/assistant?saved=resumed&page=0#atencion-personal');
  assert.equal(human(),0);assert.equal(w.f.sends.length,1);
  assert.match((await edit.session.get(result.location)).body,/IA reactivada/);
  assert.equal((await edit.session.post(action,latestForm)).status,409);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='pending'").state,'HELD');
});

test('retorno · después de la respuesta del celular caduca una vez, sin mensajes, aunque Meta repita el aviso',async t=>{
  const {w,sweep,human,armed}=await pausedExample(t);
  assert.equal(sweep(stamp()+240),0);
  await phoneReply(w,'mobile');
  const initial=armed();
  await phoneReply(w,'mobile');
  assert.deepEqual(armed(),initial);
  const start=initial.answered_at;
  assert.equal(sweep(start+899),0);
  assert.equal(sweep(start+900),1);
  assert.equal(sweep(start+901),0);
  assert.equal(human(),0);assert.ok(!armed());assert.equal(w.f.sends.length,1);
  await phoneReply(w,'mobile');
  assert.equal(human(),0);
});

test('retorno · una respuesta desde Lúmina permite retomar al llegar la consulta antes del barrido',async t=>{
  const {w,a,thread,human,armed,advance}=await pausedExample(t,'5');
  const reply={thread,action:'reply',key:randomUUID(),answer:'Te ayudamos con gusto.'};
  assert.equal((await a.client.post('/assistant/thread',reply)).status,303);
  await until(armed);
  const ticket=armed();
  assert.equal((await a.client.post('/assistant/thread',reply)).status,303);
  assert.deepEqual(armed(),ticket);
  assert.equal(w.f.sends.length,2);
  assert.match((await a.client.get('/assistant')).body,/Vuelve a la IA/);
  advance(301);
  const m=batch('401',[message('fresh','precios')]);
  await webhook(w,m);await webhook(w,m);
  await until(()=>w.f.sends.length===3);
  assert.equal(human(),0);assert.ok(!armed());
  assert.match(w.f.sends[2].body.text.body,/Lavado — \$20/);
});

test('retorno · actividad nueva conserva la consulta en la bandeja y reinicia el plazo sin responder hacia atrás',async t=>{
  const {w,a,advance,sweep,human,armed}=await pausedExample(t,'5');
  await phoneReply(w,'cell');
  advance(50);
  await webhook(w,batch('401',[message('recent','Gracias')]));
  assert.equal(sweep(stamp()+240),0);assert.equal(human(),1);
  assert.match((await a.client.get('/assistant')).body,/Vuelve a la IA a partir de/);
  assert.equal(w.f.sends.length,1);assert.ok(armed());
  advance(301);
  await webhook(w,batch('401',[message('new','Hola')]));
  await until(()=>w.f.sends.length===2);assert.equal(human(),0);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='recent'").state,'HELD');
});

test('retorno · un archivo no anula una petición de persona, una mesa ni una entrega incierta',async t=>{
  const {w,a,sweep,human,armed,thread}=await pausedExample(t);
  await phoneReply(w,'answer');
  await webhook(w,batch('401',[message('person-again','asesor')]));
  assert.ok(armed());assert.equal(sweep(stamp()+300),0);
  assert.equal((await a.post('return',{team_version:'1',version:'0',team_minutes:'0',minutes:'0'})).status,303);
  assert.ok(!armed());assert.equal(sweep(stamp()+9999),0);
  for(const reason of ['person','table','review']){
    w.db.run('UPDATE assistant_pauses SET reason=? WHERE thread_id=?',reason,thread);
    await webhook(w,batch('401',[{...message('photo-'+reason),type:'image'}]));
    if(reason!=='person')await phoneReply(w,'phone-'+reason);
    assert.equal(w.db.get('SELECT reason FROM assistant_pauses WHERE thread_id=?',thread).reason,reason);
    assert.ok(!armed());assert.equal(sweep(stamp()+9999),0);assert.equal(human(),1);
  }
  assert.equal(w.f.sends.length,1);
});

test('retorno · todos los plazos y Manual se aplican a equipo, archivos y consultas sin esperar otro webhook',async t=>{
  const {w,a,sweep}=await pausedExample(t,'5');
  const db=w.db,at=stamp(),armedAt=at+10,last=at+50;
  db.run("UPDATE assistant_pauses SET reason='review'");
  let n=0;
  for(const minutes of [0,5,10,15,30,60,120]){
    const r=await a.post('return',{team_version:String(n+1),version:String(n),team_minutes:String(minutes),minutes:String(minutes)});
    assert.equal(r.status,303);
    const ids=[];
    for(const reason of ['media','failure','question','staff']){
      const {id}=db.get("INSERT INTO assistant_threads(company_id,phone_id,peer,human,last_in) VALUES(?,'401',?,1,?) RETURNING id",
        a.id,'593001'+String(n*4+ids.length).padStart(6,'0'),last);
      db.run('INSERT INTO assistant_pauses VALUES(?,?,?)',id,reason,at);
      if(reason==='staff')db.run('INSERT INTO assistant_team_turns VALUES(?,?,?,?)',id,armedAt,0,randomUUID());
      db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'CUSTOMER','En espera',?,'HELD')",id,randomUUID(),last);
      ids.push(id);
    }
    const due=last+minutes*60;
    if(!minutes){
      assert.equal(sweep(last+99999),0);
      for(const id of ids){
        assert.equal(db.get('SELECT human FROM assistant_threads WHERE id=?',id).human,1);
        db.run("UPDATE assistant_pauses SET reason='review' WHERE thread_id=?",id);
      }
    }else{
      assert.equal(sweep(at+minutes*60-1),0);
      assert.equal(sweep(at+minutes*60),3);
      assert.equal(sweep(armedAt+minutes*60),1);
      assert.equal(sweep(due+1),0);
      for(const id of ids){
        const row=db.get('SELECT human,resumed_at FROM assistant_threads WHERE id=?',id);
        assert.equal(row.human,0);assert.equal(row.resumed_at,(id===ids.at(-1)?armedAt:at)+minutes*60);
        assert.equal(db.get('SELECT state FROM assistant_messages WHERE thread_id=?',id).state,'HELD');
        assert.ok(!db.get('SELECT 1 FROM assistant_pauses WHERE thread_id=?',id));
      }
    }
    n++;
  }
  assert.equal(w.f.sends.length,1);
});

test('retorno · los archivos no se reenvían y un texto pendiente se atiende al vencer',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),db=w.db;
  await enable(a);
  assert.equal((await a.client.post('/assistant/attention',{version:'0',minutes:'5',tables_mode:'auto'})).status,303);
  const people=[peer,'593000000098','593000000097'];
  const files=people.map((who,i)=>({...message('file-'+i,'',who),type:i===2?'image':'audio'}));
  await webhook(w,batch('401',files));
  await until(()=>db.get("SELECT count(*) n FROM assistant_messages WHERE state='SENT'").n===3);
  await webhook(w,batch('401',[message('while-paused','Sigo aquí',people[2])]));
  const list=(await a.client.get('/assistant/threads?status=timed')).body;
  assert.match(list,/Con reloj <b>3<\/b>/);
  assert.match(list,/Archivo recibido/);
  assert.match((await a.client.get('/assistant')).body,/data-ia-due=/);
  assert.equal(w.f.sends.length,3);
  const now=stamp();
  db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',now-3600,a.id);
  db.run("UPDATE assistant_threads SET last_in=?",now-301);
  db.run("UPDATE assistant_pauses SET since=? WHERE reason='media'",now-301);
  const count=db.transaction(()=>releaseIdleTeams(db,now));
  assert.equal(count,3);
  assert.equal(db.get('SELECT sum(human) AS n FROM assistant_threads').n,0);
  assert.equal(db.get("SELECT state FROM assistant_messages WHERE external_id='while-paused'").state,'PENDING');
  assert.equal(w.f.sends.length,3);
  await webhook(w,batch('401',files));await until(()=>w.f.sends.length===4);
  await webhook(w,batch('401',[{...message('out-of-order','Hola'),timestamp:String(now-30)}]));
  assert.equal(db.get("SELECT state FROM assistant_messages WHERE external_id='out-of-order'").state,'HELD');
  const fresh=batch('401',[message('only-new','Precios')]);
  await webhook(w,fresh);await webhook(w,fresh);
  await until(()=>w.f.sends.length===5);
  assert.match(w.f.sends[4].body.text.body,/Lavado — \$20/);
  assert.equal(db.get("SELECT count(*) n FROM assistant_messages WHERE state='HELD'").n,1);
});

test('retorno · un mensaje nuevo tras un archivo puede adelantarse al barrido sin duplicar la respuesta',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20');
  await enable(a);
  await webhook(w,batch('401',[{...message('voice'),type:'audio'}]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='voice'")?.state==='SENT');
  const {id}=w.db.get('SELECT id FROM assistant_threads');
  makeHumanOlder(w.db,id,901);
  w.db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',stamp()-2000,a.id);
  await webhook(w,batch('401',[message('after-voice','Precios')]));
  await until(()=>w.f.sends.length===2);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
  assert.equal(w.db.transaction(()=>releaseIdleTeams(w.db,stamp()+3600)),0);
  assert.match(w.f.sends[1].body.text.body,/Lavado — \$20/);
});

test('retorno · una consulta no reanuda otra línea, una etapa anterior, una cuenta suspendida ni un envío ocupado',async t=>{
  const {w,a,sweep,human,thread}=await pausedExample(t);
  const db=w.db,at=stamp();
  db.run("UPDATE assistant_pauses SET reason='media',since=? WHERE thread_id=?",at,thread);
  db.run("UPDATE assistant_threads SET phone_id='retired' WHERE id=?",thread);
  assert.equal(sweep(at+3600),0);
  db.run("UPDATE assistant_threads SET phone_id='401' WHERE id=?",thread);
  db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',at+30,a.id);
  assert.equal(sweep(at+3600),0);
  db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',at,a.id);
  db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",a.id);
  assert.equal(sweep(at+3600),0);
  db.run("UPDATE business_controls SET state='ACTIVE' WHERE company_id=?",a.id);
  for(const state of ['PENDING','WORKING','SENDING']){
    db.run("UPDATE assistant_messages SET state=?,available=? WHERE thread_id=?",state,at+9999,thread);
    assert.equal(sweep(at+3600),0);assert.equal(human(),1);
  }
  db.run("UPDATE assistant_messages SET state='SENT' WHERE thread_id=?",thread);
  assert.equal(sweep(at+3600),1);
  assert.equal(human(),0);assert.equal(w.f.sends.length,1);
});

test('retorno · pausa global, suspensión y envíos pendientes mantienen el control del equipo',async t=>{
  const {w,a,thread,sweep,human,armed}=await pausedExample(t);
  await phoneReply(w,'answer');
  w.db.run("UPDATE assistant_messages SET state='SENDING' WHERE thread_id=?",thread);
  assert.equal(sweep(stamp()+5000),0);
  assert.equal((await a.client.post('/assistant/thread',{thread,action:'resume'})).status,409);
  w.db.run("UPDATE assistant_messages SET state='SENT' WHERE thread_id=?",thread);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",a.id);
  assert.equal(sweep(stamp()+5000),0);
  w.db.run("UPDATE business_controls SET state='ACTIVE' WHERE company_id=?",a.id);
  assert.equal((await a.post('replies',{mode:'off'})).status,303);
  assert.ok(!armed());assert.equal(sweep(stamp()+5000),0);assert.equal(human(),1);
});

test('retorno · la aceptación tardía de una respuesta anterior no libera el reclamo nuevo',async t=>{
  const {w,a,thread,sweep,human,armed}=await pausedExample(t,'5');
  w.f.sendHook=async()=>{
    await webhook(w,batch('401',[message('newer','Necesito un reembolso')]));
  };
  const reply={thread,action:'reply',key:randomUUID(),answer:'Recibido.'};
  assert.equal((await a.client.post('/assistant/thread',reply)).status,303);
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE source='TEAM'")?.state==='SENT');
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='newer'").state,'HELD');
  assert.ok(!armed());assert.equal(sweep(stamp()+9000),0);assert.equal(human(),1);
});

const siteA='https://uno.example.com';
function watchOf(html){
  const stamp=html.match(/data-activity="([\w-]{43}(?:\.[\w-]{43}){2})"/)?.[1];
  assert.ok(stamp);
  return (client,path,mode='check')=>client.get(path,{headers:{Accept:'application/json','X-Lumina-Activity':mode+' '+stamp}});
}
async function expectActivity(get,client,path,list,chat) {
  const result=await get(client,path);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.deepEqual(JSON.parse(result.body),{list,chat});
}
const webPath='/assistant/web';
const setupWeb=async(b,origin=siteA,version='0')=>b.client.post(webPath,{origin,version,action:'enable',...await planConsent(b.client,webPath)});
const siteInfo=(w,b)=>w.db.get('SELECT * FROM assistant_web_sites WHERE company_id=?',b.id);
async function visitor(w,b,referer=siteA){
  const url=w.origin+'/chat/'+siteInfo(w,b).embed_id;
  const page=await fetch(url,{headers:{referer:referer+'/'}});
  const html=await page.text(),token=html.match(/data-session="([^"]+)"/)?.[1];
  const send=(body,extra={},origin=w.origin)=>fetch(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({token,action:'send',body,message:randomUUID(),...extra})});
  return {token,page,url,html,send};
}
test('canales · comisión promocional, sin contratación al visitar y límites de la ficha',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20');
  for(const path of ['/','/services','/assistant','/plans',webPath]){
    const res=await a.client.get(path);assert.equal(res.status,200,path);
    assert.doesNotMatch(res.body,/WhatsApp \$5 al mes|chat web \$25|\$25 al mes en total|Lúmina IA · Desde/,path);
    assert.match(res.body,/comisión promocional|ver consumo|consumo y límites/i,path);
  }
  const edit=(await a.client.get('/assistant?edit=1')).body;
  for(const n of [4000,2500,350,800]){
    const meter=edit.match(new RegExp('<small class="field-counter" data-max="'+n+'">([^]*?)</small>'));
    assert.ok(meter,'Contador de '+n);
    assert.ok(edit.includes('maxlength="'+n+'"'));
    assert.ok(meter[1].replace(/<[^>]+>/g,'').endsWith(' / '+n+' caracteres'));
  }
  assert.ok(edit.includes('Enviar cambios a Admin'));
  assert.equal(siteInfo(w,a),undefined);
  assert.equal(w.db.get('SELECT count(*) n FROM service_agreements').n,0);
  assert.equal((await a.post('profile',{voice:'x'.repeat(351)})).status,400);
});

test('canales · instalación por dominio, bloqueo de sitios externos y sesiones aisladas sin WhatsApp',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),b=await business(w,2,'Ruedas',false);
  assert.equal((await setupWeb(b)).status,409);
  for(const bad of ['http://inseguro.com','https://*.ejemplo.com','https://evil@ejemplo.com','https://localhost','https://127.0.0.1','https://www.ejemplo.com/path','https://www.ejemplo.com;']){
    assert.equal((await setupWeb(a,bad)).status,400,bad);
  }
  assert.equal((await a.client.post(webPath,{action:'enable',version:'0',origin:siteA,_csrf:'x'})).status,403);
  assert.equal((await setupWeb(a)).status,303);
  assert.equal((await setupWeb(a)).status,409);
  assert.match((await a.client.get(webPath)).body,/&lt;iframe src=&quot;http:[^<]+referrerpolicy=&quot;origin/);
  assert.ok((await a.client.get('/services')).body.includes('Chat web activo'));
  assert.equal((await visitor(w,a,'https://uno.example.com.bad.net')).page.status,403);
  const v=await visitor(w,a);
  assert.equal(v.page.status,200);assert.equal(v.page.headers.get('x-frame-options'),null);
  assert.ok(v.page.headers.get('content-security-policy').endsWith('frame-ancestors '+siteA));
  assert.equal(v.page.headers.get('cache-control'),'no-store');
  assert.doesNotMatch(v.html,/Lavado|secret|_csrf|sealed_token/);
  assert.equal((await a.client.get('/assistant')).headers.get('x-frame-options'),'DENY');
  assert.equal((await v.send('Hola',{},siteA)).status,403);
  assert.equal((await v.send('Hola',{token:v.token+'0'})).status,403);
  assert.equal((await v.send('Hola',{body:'A'.repeat(1001)})).status,400);
  const message=randomUUID(),one=await v.send('Precio del lavado',{message});
  assert.equal(one.status,200);
  const response=await one.json();assert.match(response.messages[1].body,/\$20/);
  assert.deepEqual(await (await v.send('Precio del lavado',{message})).json(),response);
  assert.equal((await v.send('Otra pregunta',{message})).status,409);
  const other=await visitor(w,a);
  assert.deepEqual((await (await other.send('',{action:'updates'})).json()).messages,[]);
  const confirm=(visitor,receipt)=>visitor.send('',{action:'updates',receipt,after:String(response.messages.at(-1).seq)});
  const saved=await (await confirm(v,message)).json();
  assert.deepEqual(saved,{messages:[],human:false,closed:false,received:true});
  assert.equal((await (await confirm(other,message)).json()).received,false);
  assert.equal((await (await confirm(v,randomUUID())).json()).received,false);
  assert.equal((await confirm(v,'incorrecto')).status,400);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='visitor'").n,1);
  assert.equal(w.f.sends.length+w.f.calls.length,0);
  assert.equal(w.db.get('select count(*) n from assistant_threads').n,0);
  assert.equal((await a.client.post(webPath,{action:'pause',version:'1'})).status,303);
  assert.equal((await v.send('Hola')).status,404);
  assert.equal((await setupWeb(a,siteA,'2')).status,303);
  assert.equal((await v.send('Hola')).status,403);
  const before=siteInfo(w,a).embed_id;
  assert.equal((await setupWeb(a,'https://dos.example.com','3')).status,303);
  assert.notEqual(siteInfo(w,a).embed_id,before);
  assert.equal((await v.send('Hola')).status,404);
});
test('canales · mensajes de visitante y equipo, permisos, disponibilidad y lectura de agencia por negocio',async t=>{
  const w=await world(t),a=await business(w,1,'Barbería'),b=await business(w,2,'Gimnasio');
  await enable(a);await setupWeb(a);await setupWeb(b,'https://dos.example.com');
  const v=await visitor(w,a),v2=await visitor(w,b,'https://dos.example.com');
  assert.equal((await v2.send('Hola',{token:v.token})).status,403);
  assert.equal((await (await v.send('Quiero hablar con una persona')).json()).human,true);
  await v.send('<script>privado</script>');
  const chat=w.db.get('select id from assistant_web_threads where company_id=?',a.id).id;
  const link=webPath+'?chat='+chat,admin='/admin'+link+'&business=';
  const data={action:'reply',chat,revision:'2',body:'Respuesta del negocio'};
  assert.equal((await b.client.get(link)).status,404);
  assert.equal((await b.client.post(webPath,data)).status,404);
  assert.equal((await w.admin.get(admin+b.id)).status,404);
  const read=await w.admin.get(admin+a.id);
  assert.equal(read.status,200);
  assert.match(read.body,/&lt;script&gt;privado/);
  assert.doesNotMatch(read.body,/Enviar respuesta|widget-code|<script>privado|sealed_token|data-activity=/);
  assert.equal((await w.admin.post(admin+a.id,data)).status,403);
  const viewer=await colleague(w,a.client,{name:'Visor',document:documentFor('vista-web'),'AI.VIEW':'yes'});
  assert.equal((await viewer.session.get(link)).status,200);
  assert.equal((await viewer.session.post(webPath,data)).status,403);
  assert.equal((await viewer.session.post(webPath,{version:'1',action:'pause'})).status,403);
  const check=watchOf((await viewer.session.get(link)).body);
  await expectActivity(check,viewer.session,link,false,false);
  assert.equal((await check(a.client,link)).status,409);
  assert.equal((await check(b.client,link)).status,404);
  assert.equal((await check(viewer.session,webPath)).status,409);
  assert.equal((await check(w.session(),link)).status,401);
  const readonly=JSON.parse((await check(viewer.session,link,'read')).body);
  assert.match(readonly.chat,/&lt;script&gt;privado/);
  assert.doesNotMatch(readonly.chat+readonly.list,/Enviar respuesta|widget-code|<script>|sealed_token|_csrf/);
  assert.equal((await a.client.post(webPath,data)).status,303);
  assert.equal((await a.client.post(webPath,data)).status,409);
  await expectActivity(check,viewer.session,link,true,true);
  const messages=(await (await v.send('',{action:'updates'})).json()).messages;
  assert.equal(messages.at(-1).body,data.body);
  assert.equal((await a.client.post(webPath,{action:'resume',chat,revision:'3'})).status,303);
  assert.equal((await (await v.send('Hola')).json()).human,false);
  w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Prueba',CURRENT_TIMESTAMP) ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",a.id);
  assert.equal((await v.send('Otra pregunta')).status,409);
  assert.equal((await check(viewer.session,link,'read')).status,423);
  assert.equal((await check(viewer.session,link)).status,423);
  assert.equal((await w.admin.get(admin+a.id)).status,409);
  assert.equal(w.f.sends.length,0);
});

test('canales · una pausa durante la inferencia impide publicar y preserva la línea de WhatsApp',async t=>{
  const w=await world(t),a=await business(w,1,'Ferretería');
  await enable(a);const line=()=>w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',a.id);
  const before=line();await setupWeb(a);
  const v=await visitor(w,a);
  w.f.answerHook=async()=>{await a.client.post(webPath,{action:'pause',version:'1'});};
  const r=await v.send('¿Qué herramientas venden?');
  assert.equal(r.status,404);
  assert.match(w.f.prompts[0].instructions,/chat de la página/);
  assert.doesNotMatch(w.f.prompts[0].instructions,/Ya atiendes por WhatsApp/);
  assert.deepEqual(line(),before);
  assert.equal(usageReport(w.db,a.id).periods[0].web,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_messages').n,0);
  assert.equal(w.f.sends.length,0);
});
test('revisión · borradores privados, solicitudes sucesivas y decisiones sobre una sola versión en ambos canales',async t=>{
  const w=await world(t),a=await business(w,1,'Torta | $10');
  await enable(a);await setupWeb(a);
  const v=await visitor(w,a);
  const row=()=>w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',a.id);
  const original=row();
  const send=values=>a.post('profile',{sheet_revision:String(row().sheet_revision),...values});
  const decide=(revision,decision='approve')=>w.admin.post(a.review,{revision,decision,note:'Corrige el detalle.'});
  assert.equal((await send({voice:'Nuevo tono'})).status,303);
  const old=a.revision();
  assert.equal((await send({offering:'Torta | $25',details:'Nuevo horario',escalation:'Nueva regla'})).status,303);
  assert.equal((await decide(old)).status,409);
  assert.equal((await a.client.post(a.review,{revision:a.revision(),decision:'approve'})).status,403);
  assert.equal((await decide(a.revision(),'changes')).status,303);
  assert.match((await a.client.get('/assistant')).body,/Corrige el detalle/);
  assert.equal(row().voice,original.voice);
  assert.throws(()=>w.db.run("UPDATE assistant_profiles SET voice='Cambiada' WHERE company_id=?",a.id),/aprobación/);
  assert.equal((await send({details:'Horario corregido'})).status,303);
  const rev=a.revision();
  await a.post('draft',{sheet_revision:String(row().sheet_revision),offering:'Torta | $88'});
  const review=await w.admin.get(a.review);
  assert.match(review.body,/Torta \| \$25/);assert.doesNotMatch(review.body,/\$88/);
  const ask=async()=> (await (await v.send('Precio de la torta')).json()).messages.at(-1).body;
  assert.match(await ask(),/\$10/);
  assert.equal((await decide(rev)).status,303);
  assert.equal(row().voice,'Nuevo tono');assert.equal(row().details,'Horario corregido');assert.equal(row().escalation,'Nueva regla');
  assert.match(await ask(),/\$25/);
  assert.equal(JSON.parse(row().draft_json).offering,'Torta | $88');
  assert.equal(row().sealed_token,original.sealed_token);assert.equal(row().enabled_since,original.enabled_since);
});

const explicitTable='Hola, quiero reservar una mesa para mañana domingo a las 13:00 para 4 personas, a nombre de Rosa Pérez.';
// La caducidad se calcula con Date.now() y se comprueba con new Date().
// Usa el mismo sábado para ambos sin detener los temporizadores de las colas.
const saturday=t=>t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-19T18:26:00-05:00')});
async function bookingWithCalendar(t,mode,offering){
  saturday(t);
  const g=fakeGoogle(),{w,b,send,rows}=await automated(t,'party',mode,{googleTransport:g.transport},offering);
  const {db,admin}=w;
  const settings={client:'example.apps.googleusercontent.com',secret:'fictional-secret-abcdef',rev:'0'};
  assert.equal((await admin.post('/admin/agenda-google',settings)).status,303);
  const start=await b.client.post('/bookings/google/start');
  const target=new URL(start.body.match(/href="(https:\/\/accounts.google.com[^"]+)"/)[1].replaceAll('&amp;','&'));
  const state=target.searchParams.get('state');
  assert.equal((await w.session().get('/bookings/google/callback?state='+state+'&code=example')).status,200);
  assert.equal((await b.client.post('/bookings/google/finish',{state})).status,303);
  await until(()=>db.get('SELECT last_sync FROM agenda_google').last_sync>0);
  return {w,db,b,g,send,rows};
}

test('agenda · la aprobación crea un solo evento, moverlo conserva su ID y cancelar devuelve el cupo',async t=>{
  const {db,b,g,send,rows}=await bookingWithCalendar(t,'review');
  assert.match(await send(explicitTable),/Requiere aprobación/);
  assert.match(await send('CONFIRMO'),/Solicitud registrada/);
  assert.equal(rows().length,1);
  const [pending]=rows(), event='la'+pending.id;
  const command=async(action,row,values={})=>b.client.post('/bookings/'+action,{booking:row.id,revision:String(row.revision),...values});
  const synced=()=>db.get('SELECT dirty FROM agenda_exports WHERE booking_id=?',pending.id)?.dirty===0;
  assert.equal(pending.status,'pending');assert.equal(g.events.size,0);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
  // Follow a real confirmation through the three views of the same booking.
  const projection=async time=>{
    const phone=await b.client.get('/assistant/threads/'+pending.thread_id);
    const query=await b.client.post('/bookings/find',{term_text:'#'+pending.code,period:'next'},{headers:{Accept:'application/json'}});
    const hour=await b.client.get('/bookings?tab=availability&date=2026-12-20&units=4&time='+time);
    assert.deepEqual([phone.status,query.status,hour.status],[200,200,200]);
    const result=JSON.parse(query.body).results;
    const inChat=phone.body.match(/<details class="ia-bookings">[\s\S]*?<\/details>/)?.[0]||'';
    const detail='/bookings/open/'+pending.id;
    assert.ok(result.includes('href="'+detail+'"'));
    const jump=await b.client.get(detail);
    assert.equal(jump.status,303);
    assert.ok(jump.location.endsWith('#booking-'+pending.id));
    const landing=await b.client.get(jump.location.split('#')[0]);
    assert.equal(landing.status,200);
    assert.ok(landing.body.includes('id="booking-'+pending.id+'"'));
    assert.match(result,new RegExp(pending.code));
    assert.doesNotMatch(inChat,/Rosa|Pérez|example\.test/);
    const reason=hour.body.match(/class="ag-inspection" data-reason="([a-z]+)"/)?.[1];
    return {result,inChat,reason};
  };
  const draft=await projection('13:00');
  assert.match(draft.inChat,/Por confirmar/);
  assert.match(draft.result,/Por confirmar/);
  assert.equal(draft.reason,'capacity');
  assert.equal(g.events.size,0);
  const openings=async()=> (await b.client.get('/bookings?tab=availability&date=2026-12-20&units=4')).body;
  assert.doesNotMatch(await openings(),/<b>13:00<\/b>/);
  assert.equal((await command('approve',pending)).status,303);
  await until(()=>synced()&&g.events.size===1);
  const [confirmed]=rows();
  assert.equal(confirmed.status,'confirmed');assert.equal(Date.parse(g.events.get(event).start.dateTime),pending.start_at*1000);
  const approved=await projection('13:00');
  assert.match(approved.result,/Confirmada/);
  assert.match(approved.inChat,/Envío confirmado/);
  assert.equal(approved.reason,'capacity');
  assert.equal((await command('approve',pending)).status,409);
  assert.equal((await command('move',confirmed,{date:'2026-12-20',time:'15:00',units:'4'})).status,303);
  const [moved]=rows();
  assert.equal(moved.start_at-pending.start_at,7200);
  await until(()=>synced()&&Date.parse(g.events.get(event).start.dateTime)===moved.start_at*1000);
  const changed=await projection('13:00');
  assert.match(changed.result,/15:00/);assert.match(changed.inChat,/15:00/);
  assert.equal(changed.reason,'available');
  assert.equal(g.events.size,1);assert.match(await openings(),/<b>13:00<\/b>/);assert.doesNotMatch(await openings(),/<b>15:00<\/b>/);
  assert.equal((await command('cancel',moved,{confirm:'yes'})).status,303);
  await until(()=>synced()&&g.events.size===0);
  assert.match(await openings(),/<b>15:00<\/b>/);
  const released=await projection('15:00');
  assert.match(released.result,/Cancelada/);
  assert.equal(released.inChat,'');
  assert.equal(released.reason,'available');
  assert.equal(g.events.size,0);
  assert.equal(rows()[0].status,'cancelled');
});

test('agenda · WhatsApp retoma la hora tras renovar Google y conserva el motivo del cliente sin duplicar',async t=>{
  const {w,db,send,g,rows,b}=await bookingWithCalendar(t,'auto');
  db.run('UPDATE agenda_google SET renew_required=1');
  assert.match(await send('Necesito una mesa para 3 personas'),/fecha/);
  assert.match(await send('Mañana domingo'),/hora/);
  const failed=await send('13:00');
  assert.match(failed,/comprobar el cupo/i);
  assert.equal(rows().length,0);assert.equal(g.events.size,0);
  db.run("UPDATE agenda_google SET renew_required=0,last_sync=?,failure=''",stamp());
  assert.match(await send('Reintentar'),/nombre/);
  const preview=await send('Lía Pérez');
  assert.match(preview,/13:00/);assert.match(preview,/detalle|motivo/);
  const note=await send('Es para un cumpleaños');
  assert.match(note,/Motivo o detalle · cumpleaños/);assert.doesNotMatch(note,/Google|Lúmina|calendario/i);
  assert.equal(rows().length,0);
  const answer=await send('Confirmo');
  assert.match(answer,/Reserva confirmada/);
  const [record]=rows();
  assert.equal(record.name,'Lía Pérez');assert.equal(record.units,3);assert.equal(record.detail,'cumpleaños');
  await until(()=>db.get('SELECT dirty FROM agenda_exports')?.dirty===0);
  const ev=g.events.get('la'+record.id);
  assert.match(ev.description,/cumpleaños/);
  assert.doesNotMatch(JSON.stringify(ev),/Lía|Pérez|593000000099/);
  assert.equal(ev.visibility,'private');
  await webhook(w,batch('401',[message('book-7','Confirmo')]));
  assert.equal(g.events.size,1);assert.equal(rows().length,1);
  assert.equal(g.calls.filter(x=>x.method==='POST'&&x.url.endsWith('/events')).length,1);
  assert.match((await b.client.get('/bookings?tab=next')).body,/cumpleaños/);
});

test('agenda · WhatsApp acepta detalle opcional sin compartirlo y pide confirmar antes de crear',async t=>{
  const {db,send,rows,g}=await bookingWithCalendar(t,'auto');
  const summary=await send(explicitTable+' Detalle: pedir 2 platos para las 15:00');
  assert.match(summary,/CONFIRMO/);assert.match(summary,/pedir 2 platos/);
  assert.equal(rows().length,0);
  assert.doesNotMatch(await send('Solo en Lúmina'),/Google|Lúmina|calendario/i);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  const [entry]=rows();
  assert.equal(entry.detail,'pedir 2 platos para las 15:00');
  assert.equal(entry.name,'Rosa Pérez');assert.equal(entry.units,4);
  assert.equal(entry.start_at*1000,Date.parse('2026-12-20T18:00:00Z'));
  await until(()=>db.get('SELECT dirty FROM agenda_exports')?.dirty===0);
  assert.equal(g.events.size,1);
  assert.doesNotMatch(JSON.stringify([...g.events.values()]),/pedir 2 platos|Rosa/);
});

test('agenda · una orden completa guarda una reserva y un evento de Google aunque WhatsApp repita el mensaje',async t=>{
  const {w,db,b,g,send,rows}=await bookingWithCalendar(t,'auto');
  const trial=await b.post('preview',{source:'approved',question:explicitTable});
  assert.equal(trial.status,200);assert.match(trial.body,/se confirmaría la reserva/);
  const sample=await b.client.post('/assistant/preview',{revision:b.revision(),source:'approved',question:explicitTable},{headers:{Accept:'application/json'}});
  assert.equal(sample.status,200);
  assert.equal(JSON.parse(sample.body).simulation,true);
  assert.equal(JSON.parse(sample.body).channel,'whatsapp');
  assert.match(JSON.parse(sample.body).answer,/se confirmaría la reserva/);
  assert.equal(rows().length,0);assert.equal(g.events.size,0);
  assert.equal(db.get('SELECT count(*) n FROM agenda_turns').n,0);
  assert.equal(db.get('SELECT count(*) n FROM agenda_drafts').n,0);
  assert.equal(w.f.sends.length,0);
  const reply=await send(explicitTable);
  assert.match(reply,/¡Reserva confirmada!/);
  const [a]=rows();assert.equal(a.source,'whatsapp');assert.equal(a.status,'confirmed');assert.equal(a.name,'Rosa Pérez');
  assert.match(reply,new RegExp(a.code));assert.equal(a.units,4);assert.equal(a.start_at*1000,Date.parse('2026-12-20T18:00:00Z'));
  await until(()=>db.get('SELECT dirty FROM agenda_exports')?.dirty===0);
  const event=g.events.get('la'+a.id);
  assert.equal(Date.parse(event.start.dateTime),a.start_at*1000);
  assert.equal(Date.parse(event.end.dateTime),a.end_at*1000);
  assert.doesNotMatch(JSON.stringify(event),/Rosa|Pérez/);
  assert.match((await b.client.get('/bookings?tab=next')).body,/Google Calendar · Sincronizada/);
  await webhook(w,batch('401',[message('book-1',explicitTable)]));
  assert.match(await send(explicitTable),new RegExp(a.code));
  assert.match(await send(explicitTable,'593000000081'),/cupo/);
  assert.equal(rows().length,1);assert.equal(g.events.size,1);assert.equal(w.f.prompts.length,0);
  assert.equal(db.get('SELECT human FROM assistant_threads WHERE id=?',a.thread_id).human,0);
  db.run('UPDATE agenda_google SET last_sync=?',stamp()-301);
  assert.match(await send(explicitTable.replace('13:00','15:00'),'593000000082'),/comprobar el cupo/);
  db.run('UPDATE agenda_google SET last_sync=?',stamp());
  db.run('INSERT INTO agenda_busy VALUES(?,?,?)',b.id,a.start_at+7200,a.end_at+7200);
  assert.match(await send(explicitTable.replace('13:00','15:00'),'593000000083'),/horario ya no está disponible/);
  assert.equal(rows().length,1);
});

test('agenda · no confirmar preguntas, alternativas, horarios incompatibles ni pedidos condicionales',async t=>{
  saturday(t);
  const {send,rows}=await automated(t,'party');
  let i=10;
  for(const query of [
    '¿'+explicitTable+'?',explicitTable.replace('quiero','puedo'),explicitTable.replace('domingo','sábado'),
    explicitTable.replace('13:00','13:00 o 14:00'),explicitTable.replace('4 personas','4 personas y dos niños'),
    explicitTable.replace('Hola','Si quedan mesas'),explicitTable.replace('13:00','18:00'),
    explicitTable.replace('Rosa Pérez.','Rosa Pérez, pero aún no confirmes.'),explicitTable.replace('4 personas','7 personas')
  ])assert.doesNotMatch(await send(query,'5930000000'+(++i)),/¡Reserva confirmada!/);
  assert.equal(rows().length,0);
});

test('agenda · un negocio con revisión mantiene la aprobación y un chat personal no se reactiva',async t=>{
  saturday(t);
  const {w,b,send,rows}=await automated(t,'party','review');
  const board=(await b.client.get('/assistant')).body;
  assert.match(board,/Con tu aprobación · 1 de 1/);
  assert.match(board,/apartan el cupo hasta que tu equipo las revise/);
  assert.doesNotMatch(board,/Elige «Automática por WhatsApp»/);
  assert.match(await send(explicitTable),/Requiere aprobación/);
  assert.equal(rows().length,0);assert.match(await send('CONFIRMO'),/Solicitud registrada/);
  assert.equal(rows()[0].status,'pending');
  await send('asesor');
  await webhook(w,batch('401',[message('held-auto',explicitTable.replace('13:00','15:00'))]));
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='held-auto'").state,'HELD');
  assert.equal(rows().length,1);
});

test('agenda · Google por sí solo no inventa horarios ni aforo y el dueño ve el acceso a la configuración',async t=>{
  saturday(t);
  const w=await world(t),b=await business(w,1,restaurantProfile.offering);await enable(b);
  w.db.run('INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,next_sync) VALUES(?,?,?,?,?,?)',
    b.id,'fake-calendar','fake-token','fake-generation',stamp(),stamp()+600);
  const board=(await b.client.get('/assistant')).body;
  assert.match(board,/Faltan los horarios y los cupos/);
  assert.match(board,/Google Calendar vinculado · Falta definir la disponibilidad/);
  assert.match(board,/class="ai-guide"[^]*?href="\/bookings\?tab=settings"[^]*?Define los horarios y cupos[^]*?Vinculado. Aún faltan los horarios/);
  assert.doesNotMatch(board,/fake-token|fake-generation/);
  for(const kind of ['party','night','slot'])assert.ok(board.includes('new=1&amp;preset='+kind));
  assert.match((await b.client.get('/bookings?tab=google')).body,/Configurar reservas/);
  const page=await b.client.get('/bookings?tab=settings&preset=party');
  assert.match(page.body,/option value="auto" selected/);
  await webhook(w,batch('401',[message('no-resource',explicitTable)]));
  await until(()=>w.f.sends.length>0);
  assert.match(w.f.sends[0].body.text.body,/pendiente de confirmación/);
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM agenda_bookings').n,0);
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM agenda_exports').n,0);
});

test('agenda · una cita individual y una estancia también admiten una petición inequívoca',async t=>{
  saturday(t);
  const clinic=await automated(t,'slot'),hotel=await automated(t,'night');
  assert.match(await clinic.send(explicitTable),/Esa opción no está disponible/);
  for(const url of ['/bookings','/bookings?tab=settings','/assistant']){
    const page=await clinic.b.client.get(url);
    assert.equal(page.status,200);
    assert.doesNotMatch(page.body,/Mesas y grupos|solicitudes de mesa|comensales/i);
    if(url.includes('settings'))assert.match(page.body,/Citas a la vez/);
  }
  assert.doesNotMatch((await hotel.b.client.get('/assistant')).body,/solicitudes de mesa|comensales/i);
  assert.equal(clinic.rows().length,0);
  assert.match(await clinic.send('Buenas noches, quiero agendar una cita mañana a las 14:00 a nombre de Elena.'),/¡Reserva confirmada!/);
  assert.equal(clinic.rows()[0].units,1);
  assert.match(await hotel.send('Deseo reservar una habitación mañana por dos noches a nombre de Emilia.'),/¡Reserva confirmada!/);
  assert.equal(hotel.rows()[0].nights,2);
});

test('WhatsApp del negocio · filtros, permisos y respuesta conservada si llegó otro mensaje',async t=>{
  const {w,a,thread}=await pausedExample(t),other=await business(w,2,'Taller');
  await enable(other);
  const read=await colleague(w,a.client,{name:'Lector',document:documentFor('read-chats'),'AI.VIEW':'yes'});
  const edit=await colleague(w,a.client,{name:'Operador',document:documentFor('edit-chats'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  const query='?status=team&q=59300',list='/assistant/threads',detail=list+'/'+thread+query;
  const first=await edit.session.get(list+query+'&page=999');
  assert.equal(first.status,200);assert.match(first.body,/Equipo <b>1<\/b>/);
  assert.ok(first.body.includes('href="'+list+'/'+thread+'?status=team&amp;q=59300#mensajes"'));
  assert.doesNotMatch((await a.client.get(list+'?status=ai')).body,/Quiero un asesor/);
  assert.equal((await other.client.get(detail)).status,404);
  assert.equal((await w.admin.get(detail)).status,403);
  assert.equal((await a.client.get(list+'?before=2')).status,400);
  assert.equal((await a.client.get(list+'?status=other')).status,400);
  const view=await read.session.get(detail);
  assert.match(view.body,/Quiero un asesor/);
  assert.doesNotMatch(view.body,/name="stamp"|Enviar por WhatsApp|Devolver a la IA/);
  const html=(await edit.session.get(detail)).body;
  const check=watchOf(html);
  await expectActivity(check,edit.session,detail,false,false);
  const listCheck=watchOf(first.body);
  await expectActivity(listCheck,edit.session,list+query+'&page=999',false,false);
  assert.equal((await check(edit.session,detail.replace('team','all'))).status,409);
  assert.equal((await check(other.client,detail)).status,404);
  assert.equal((await check(read.session,detail,'read')).status,409);
  assert.equal((await check(w.admin,detail,'read')).status,403);
  assert.equal((await check(edit.session,detail,'invalid')).status,400);
  const stampOf=body=>body.match(/name="stamp" value="([^"]+)"/)[1];
  const form={thread,answer:'¿Te sirve el martes? <b>hola</b>',key:randomUUID(),action:'reply',stamp:stampOf(html)};
  const path='/assistant/thread'+query;
  assert.equal((await read.session.post(path,form)).status,403);
  const readCheck=watchOf(view.body);
  const panel=JSON.parse((await readCheck(read.session,detail,'read')).body);
  assert.doesNotMatch(panel.chat,/name="stamp"|Enviar por WhatsApp|Devolver a la IA/);
  w.db.run("DELETE FROM grants WHERE account_id=? AND scope='AI'",read.id);
  for(const mode of ['read','check']){
    const denied=await readCheck(read.session,detail,mode);
    assert.equal(denied.status,403);assert.doesNotMatch(denied.body,/Quiero un asesor|59300/);
  }
  assert.equal((await other.client.post(path,form)).status,404);
  await webhook(w,batch('401',[message('another','¿Me atienden el jueves?')]));
  await expectActivity(listCheck,edit.session,list+query+'&page=999',true,false);
  await expectActivity(check,edit.session,detail,true,true);
  const update=JSON.parse((await check(edit.session,detail,'read')).body);
  assert.match(update.chat,/¿Me atienden el jueves/);
  assert.doesNotMatch(update.chat+update.list,/sealed_token|Taller/);
  assert.notEqual(stampOf(update.chat),stampOf(html));
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_messages WHERE source='TEAM'").n,0);
  const conflict=await edit.session.post(path,form);
  assert.equal(conflict.status,409);
  assert.match(conflict.body,/El chat cambió/);assert.match(conflict.body,/jueves/);
  assert.match(conflict.body,/martes\? &lt;b&gt;hola&lt;\/b&gt;<\/textarea>/);
  assert.equal(w.f.sends.length,1);
  const checked={...form,stamp:stampOf(conflict.body)};
  assert.equal((await edit.session.post(path,checked)).location,detail+'#mensajes');
  await until(()=>w.f.sends.length===2);
  assert.equal((await edit.session.post(path,checked)).status,303);
  assert.equal((await edit.session.post(path,{...checked,answer:'Otro texto'})).status,409);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_messages WHERE source='TEAM'").n,1);
});

test('WhatsApp del negocio · historial por páginas, ventana vencida y línea en pausa',async t=>{
  const {w,a,thread}=await pausedExample(t);
  for(let i=0;i<43;i++)w.db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'CUSTOMER',?,?,'HELD')",
    thread,'m-'+i,'Pregunta '+i,stamp());
  const path='/assistant/threads/'+thread;
  const body=(await a.client.get(path)).body;
  assert.match(body,/Pregunta 42/);assert.doesNotMatch(body,/Pregunta 0</);
  const before=body.match(/before=(\d+)#mensajes">Ver mensajes anteriores/)[1];
  const prior=(await a.client.get(path+'?before='+before)).body;
  assert.match(prior,/Pregunta 0</);assert.doesNotMatch(prior.split('class="ia-transcript"')[1],/Pregunta 42|Enviar por WhatsApp/);
  assert.match(prior,/Volver al chat actual/);
  assert.doesNotMatch(prior,/data-activity=/);
  assert.equal((await watchOf(body)(a.client,path+'?before='+before)).status,409);
  makeHumanOlder(w.db,thread,90000);
  const expired=(await a.client.get(path)).body;
  assert.match(expired,/ventana de respuesta de WhatsApp se cerró/);assert.doesNotMatch(expired,/Enviar por WhatsApp/);
  assert.equal((await a.post('replies',{mode:'off'})).status,303);
  assert.doesNotMatch((await a.client.get(path)).body,/Enviar por WhatsApp|Devolver a la IA|Atiende la IA/);
});

test('agenda · solo simula confirmaciones en WhatsApp y refleja el estado de sincronización del negocio',async t=>{
  saturday(t);
  const {w,b,rows}=await automated(t,'party');
  const entry=(await b.client.get('/assistant')).body;
  assert.match(entry,/Automáticas · 1 de 1/);assert.match(entry,/4 personas a la vez/);
  assert.match(entry,/Editar horarios y cupos/);
  const page=await b.post('preview',{source:'approved',channel:'web',question:explicitTable});
  assert.equal(page.status,200);assert.match(page.body,/option value="web" selected/);
  assert.doesNotMatch(page.body,/se confirmaría la reserva|Reserva confirmada|Simulación de Agenda/);
  assert.equal((await b.post('preview',{source:'approved',channel:'abc',question:explicitTable})).status,400);
  w.db.run('INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,next_sync) VALUES(?,?,?,?,?,?)',
    b.id,'test-only','fake-token','fake-generation',stamp()-305,stamp()+600);
  const blocked=(await b.client.get('/assistant')).body;
  assert.match(blocked,/Falta sincronizar/);assert.doesNotMatch(blocked,/Google Calendar al día|fake-token/);
  const guide=blocked.match(/<details class="ai-guide">([\s\S]*?)<\/details>/)?.[1];
  assert.match(guide,/Falta actualizar Google antes de ofrecer horas/);
  assert.equal((guide.match(/href="\/bookings\?tab=google"/g)||[]).length,2);
  assert.equal(rows().length,0);assert.equal(w.f.sends.length,0);
  assert.equal(w.db.get('SELECT COUNT(*) n FROM agenda_exports').n,0);
});

test('chat web · el dueño puede ofrecer la línea verificada solo en el código que lo solicita',async t=>{
  const w=await world(t),a=await business(w,1,'Taller'),b=await business(w,2,'Clases');
  const siteB='https://dos.example.com';
  await setupWeb(a);await setupWeb(b,siteB);
  assert.doesNotMatch((await a.client.get(webPath)).body,/id="widget-whatsapp"/);
  await enable(a);await enable(b);
  const config=(await a.client.get(webPath)).body;
  const tag=config.match(/\?whatsapp=([\w-]{43})&quot;/)[1];
  assert.match(config,/Esta versión hace público el número/);
  const sample=config.match(/<template id="web-sample">([\s\S]*?)<\/template>/)?.[1];
  assert.ok(sample);
  assert.match(sample,/class="chat-sample"/);
  assert.doesNotMatch(config,/\/assets\/inbox\.css/);
  assert.doesNotMatch(sample,/data-session|<script|<form|wa\.me|1202555010|whatsapp=|_csrf|fake-code/);
  const v=await visitor(w,a);
  assert.doesNotMatch(v.html,/wa\.me|12025550101|Abrir WhatsApp/);
  const widget=(base,referer,value=tag)=>fetch(base+'?whatsapp='+value,{headers:{referer:referer+'/'}});
  const linked=await widget(v.url,siteA);
  assert.equal(linked.status,200);
  assert.equal(linked.headers.get('cache-control'),'no-store');
  assert.ok(linked.headers.get('content-security-policy').endsWith('frame-ancestors '+siteA));
  const markup=await linked.text();
  assert.ok(markup.includes('href="https://wa.me/12025550101" target="_blank" rel="noopener noreferrer"'));
  assert.doesNotMatch(markup,/12025550102|sealed_token|_csrf|fake-code-A/);
  assert.equal((await widget(v.url,siteB)).status,403);
  assert.equal((await widget(v.url,siteA,tag+'&whatsapp='+tag)).status,404);
  assert.equal((await widget(v.url,siteA,'+12025550102')).status,404);
  const forged=(tag[0]==='a'?'b':'a')+tag.slice(1);
  assert.doesNotMatch(await (await widget(v.url,siteA,forged)).text(),/wa\.me|12025550101/);
  const second=await visitor(w,b,siteB);
  assert.doesNotMatch(await (await widget(second.url,siteB)).text(),/wa\.me|1202555010/);
  const viewer=await colleague(w,a.client,{name:'Web',document:documentFor('web-code'),'AI.VIEW':'yes'});
  for(const page of [await viewer.session.get(webPath),await w.admin.get('/admin'+webPath+'?business='+a.id)]){
    assert.equal(page.status,200);assert.doesNotMatch(page.body,/widget-code|widget-whatsapp|\?whatsapp=|web-sample|web-demo/);
  }
  await a.post('replies',{mode:'off'});
  assert.doesNotMatch(await (await widget(v.url,siteA)).text(),/wa\.me|12025550101/);
  await a.post('replies',{mode:'on'});
  await a.client.post(webPath,{version:'1',action:'pause'});
  await setupWeb(a,siteA,'2');
  assert.doesNotMatch(await (await widget(v.url,siteA)).text(),/wa\.me|12025550101/);
  assert.equal(w.f.sends.length,0);
});

test('chat web · filtros aislados, borrador en conflicto y sesiones cerradas sin acciones',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),b=await business(w,2,'Taller');
  await setupWeb(a);await setupWeb(b,'https://dos.example.com');
  const first=await visitor(w,a),second=await visitor(w,a),third=await visitor(w,a);
  await first.send('Quiero un asesor');await second.send('Precio del lavado');await third.send('Hola');
  const [live,closed]=[first,third].map(v=>v.token.split('.')[0]);
  w.db.run('UPDATE assistant_web_threads SET expires=? WHERE id=?',stamp()-5,closed);
  const filtered=webPath+'?status=team';
  const list=await a.client.get(filtered+'&page=300');
  assert.match(list.body,/Todas <b>3<\/b>/);
  assert.match(list.body,/Equipo <b>1<\/b>/);assert.match(list.body,/Cerradas <b>1<\/b>/);
  assert.ok(list.body.includes('status=team&amp;chat='+live));
  assert.doesNotMatch(list.body,/Precio del lavado/);
  assert.match((await b.client.get(filtered)).body,/Todas <b>0<\/b>/);
  assert.equal((await a.client.get(webPath+'?status=foobar')).status,400);
  const detail=filtered+'&chat='+live;
  const check=watchOf((await a.client.get(detail)).body);
  await expectActivity(check,a.client,detail,false,false);
  await second.send('Quiero hablar con un asesor');
  await expectActivity(check,a.client,detail,true,false);
  await first.send('Tengo otra pregunta');
  await expectActivity(check,a.client,detail,true,true);
  const data={chat:live,action:'reply',revision:'1',body:'Texto <pendiente>'};
  const failed=await a.client.post(filtered,data);
  assert.equal(failed.status,409);assert.match(failed.body,/El chat cambió/);
  assert.match(failed.body,/Texto &lt;pendiente&gt;<\/textarea>/);
  assert.match(failed.body,/Tengo otra pregunta/);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='team'").n,0);
  const ok=await a.client.post(filtered,{...data,revision:'2'});
  assert.equal(ok.location,filtered+'&chat='+live+'&saved=chat#mensajes');
  const expired=await a.client.get(webPath+'?status=closed&chat='+closed);
  assert.match(expired.body,/Sesión cerrada/);assert.doesNotMatch(expired.body,/Enviar respuesta/);
  assert.equal((await a.client.post(webPath,{...data,chat:closed})).status,409);
});

test('atención del negocio · filtros de la línea y el sitio actual, por cuenta y sin mensajes privados',async t=>{
  const w=await world(t),a=await business(w,1,'Café en grano'),b=await business(w,2,'Bicicletas');
  await enable(a);
  assert.equal((await setupWeb(a)).status,303);
  const now=stamp();
  for(const [phone,contact,human] of [['401','593099188221',1],['401','593099188222',0],['402','593099188223',1]]){
    w.db.run('INSERT INTO assistant_threads(company_id,phone_id,peer,last_in,human) VALUES(?,?,?,?,?)',a.id,phone,contact,now,human);
  }
  for(const [version,rev,mins,human] of [[1,1,10,1],[1,2,15,1],[1,1,-5,1],[1,60,20,1],[2,1,10,1],[1,0,10,1],[1,3,10,0]]){
    w.db.run('INSERT INTO assistant_web_threads(id,company_id,web_version,revision,expires,last_at,human) VALUES(?,?,?,?,?,?,?)',
      randomUUID(),a.id,version,rev,now+mins*60,now,human);
  }
  const employee=await colleague(w,a.client,{name:'Atención',document:documentFor('today-viewer'),'AI.VIEW':'yes'});
  const editor=await colleague(w,a.client,{name:'Contenido',document:documentFor('today-content'),'SOCIAL.VIEW':'yes'});
  const hub=async(client,path='/home')=>{
    const res=await client.get(path);
    assert.equal(res.status,200,path);
    return res.body.match(/<section class="today-strip"[\s\S]*?<\/section>/)?.[0]||'';
  };
  const count=w.db.get('SELECT count(*) n FROM audit').n;
  assert.doesNotMatch((await employee.session.get('/assistant')).body,/class="ai-guide"|Configurar chat web/);
  for(const client of [a.client,employee.session]){
    for(const url of ['/home','/assistant']){
      const strip=await hub(client,url);
      assert.match(strip,/href="\/assistant\/threads\?status=team"[^>]*>[^]*?<b>1<\/b>/);
      assert.match(strip,/href="\/assistant\/web\?status=team"[^>]*>[^]*?<b>2<\/b>/);
      assert.doesNotMatch(strip,/593099|Café en grano|private-|<form|example\.test/);
      assert.equal(strip.includes('tab=settings'),client===a.client);
    }
    assert.equal((await client.get('/assistant/threads?status=team')).status,200);
    assert.equal((await client.get('/assistant/web?status=team')).status,200);
  }
  for(const client of [b.client,editor.session])assert.equal(await hub(client),'');
  assert.doesNotMatch((await w.admin.get('/dashboard')).body,/data-queue="whatsapp"/);
  assert.equal(w.db.get('SELECT count(*) n FROM audit').n,count);
  assert.equal(w.f.sends.length,0);
  assert.equal((await a.client.post(webPath,{action:'pause',version:'1'})).status,303);
  assert.doesNotMatch(await hub(employee.session),/data-queue="web"/);
  assert.equal((await a.post('replies',{mode:'off'})).status,303);
  assert.equal(await hub(employee.session),'');
});

test('consumo · solo una entrega o lectura firmada de la línea correcta cuenta una respuesta',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),b=await business(w,2,'Reparación | $30');
  await enable(a);await enable(b);
  const report=business=>usageReport(w.db,business.id).periods[0];
  const m=message('unique','Precio del lavado');
  await webhook(w,batch('401',[m,m]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='unique'")?.state==='SENT');
  const ref=w.f.sends[0].body.biz_opaque_callback_data;
  const update=(status,id='accepted-1',reference=ref,line='401')=>batch(line,[],{statuses:[{id,status,biz_opaque_callback_data:reference}]});
  assert.equal(report(a).total,0);
  assert.equal((await webhook(w,update('delivered'),'sha256='+'0'.repeat(64))).status,403);
  for(const payload of [update('sent'),update('delivered',''),update('read','other'),update('delivered','accepted-1','lumina-ai-99'),update('read','accepted-1',ref,'402')]){
    assert.equal((await webhook(w,payload)).status,200);
  }
  assert.equal(report(a).total+report(b).total,0);
  await webhook(w,update('delivered'));
  await webhook(w,update('delivered'));
  await webhook(w,update('read','accepted-1',null));
  assert.deepEqual(report(a),{length:1,whatsapp:1,web:0,total:1});
  assert.equal(report(b).total,0);assert.equal(w.f.sends.length,1);
  assert.match((await a.client.get('/assistant')).body,/1 respuesta de IA hoy/);
  assert.match((await b.client.get('/assistant')).body,/0 respuestas de IA hoy/);
  const html=(await a.client.get('/plans/assistant')).body;
  assert.match(html,/data-channel="whatsapp"><dt>WhatsApp<\/dt><dd>1<\/dd>/);
  assert.doesNotMatch(html,/Precio del lavado|accepted-1|593000000099|lumina-ai-/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
});

test('consumo · una lectura que se adelanta al acuse de envío solo se registra una vez',async t=>{
  const w=await world(t),a=await business(w,1,'Taller');await enable(a);
  let complete=false;
  w.f.sendHook=async()=>{
    const status={id:'accepted-1',status:'read',biz_opaque_callback_data:w.f.sends[0].body.biz_opaque_callback_data};
    await webhook(w,batch('401',[],{statuses:[status,status]}));
    complete=true;
  };
  await webhook(w,batch('401',[message('fast')]));
  await until(()=>complete);
  await webhook(w,batch('401',[],{statuses:[{id:'accepted-1',status:'delivered'}]}));
  assert.equal(usageReport(w.db,a.id).periods[0].total,1);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_reply_usage WHERE confirmed_on IS NOT NULL").n,1);
  w.f.sendHook=null;
  await webhook(w,batch('401',[message('another')]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='another'")?.state==='SENT');
  await webhook(w,batch('401',[],{statuses:[{id:'accepted-2',status:'failed'}]}));
  assert.equal(usageReport(w.db,a.id).periods[0].total,1);
});

test('consumo · simulaciones, derivaciones y respuestas manuales no aumentan el contador',async t=>{
  const {w,a,thread}=await pausedExample(t,'5');
  await a.post('preview',{source:'approved',question:'¿Qué ofrecen?'});
  assert.equal((await a.client.post('/assistant/thread',{thread,action:'reply',key:randomUUID(),answer:'Atención personal'})).status,303);
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE source='TEAM'")?.state==='SENT');
  for(const [i,item] of w.f.sends.entries()){
    await webhook(w,batch('401',[],{statuses:[{id:'accepted-'+(i+1),status:'read',biz_opaque_callback_data:item.body.biz_opaque_callback_data}]}));
  }
  assert.equal(w.f.sends.length,2);
  assert.equal(usageReport(w.db,a.id).periods[0].total,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_usage').n,0);
});

test('consumo · el chat web cuenta una publicación, ignora los reintentos y separa empresas y canales',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),b=await business(w,2,'Taller');
  assert.equal((await setupWeb(a)).status,303);
  const v=await visitor(w,a),message=randomUUID();
  for(let i=0;i<2;i++)assert.equal((await v.send('Precio del lavado',{message})).status,200);
  assert.equal((await v.send('Otro',{message})).status,409);
  assert.equal((await v.send('Quiero hablar con una persona')).status,200);
  assert.equal((await v.send('Hola')).status,200);
  assert.deepEqual(usageReport(w.db,a.id).periods[0],{length:1,whatsapp:0,web:1,total:1});
  assert.equal(usageReport(w.db,b.id).periods[0].total,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_agreements').n,1);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_charges').n,0);
});

test('retorno · el ajuste de cinco minutos no reactiva antes de tiempo ni envía mensajes en el barrido',async t=>{
  const {w,sweep,human,armed}=await pausedExample(t,'5');
  await phoneReply(w,'cell-five');
  const start=armed().answered_at;
  assert.equal(sweep(start+299),0);assert.equal(human(),1);
  assert.equal(sweep(start+300),1);assert.equal(human(),0);
  assert.equal(sweep(start+301),0);assert.equal(w.f.sends.length,1);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_team_turns").n,0);
});

test('agenda · perder el acuse de Google tras crear por WhatsApp no duplica el evento al sincronizar de nuevo',async t=>{
  const {db,b,g,send,rows}=await bookingWithCalendar(t,'auto');
  g.drop=true;
  assert.match(await send(explicitTable),/¡Reserva confirmada!/);
  await until(()=>Boolean(db.get('SELECT failure FROM agenda_google').failure));
  const [booking]=rows();
  const status=()=>db.get('SELECT dirty,synced,event_id FROM agenda_exports WHERE booking_id=?',booking.id);
  assert.equal(status().dirty,1);assert.equal(g.events.size,1);
  const receipt=async()=>(await b.client.get('/bookings?tab=google&reference='+booking.code)).body;
  const pending=await receipt();
  assert.match(pending,/WhatsApp · Reserva confirmada/);
  assert.match(pending,/Envío pendiente/);
  assert.doesNotMatch(pending,/Envío confirmado/);
  assert.equal((await b.client.post('/bookings/google/sync')).status,303);
  await until(()=>status().dirty===0);
  assert.equal(status().synced,booking.revision);
  assert.equal(status().event_id,'la'+booking.id);
  assert.match(await receipt(),/Envío confirmado/);
  assert.equal(g.events.size,1);assert.equal(rows().length,1);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.endsWith('/events')).length,1);
  assert.equal(db.get('SELECT failure FROM agenda_google').failure,'');
});

test('agenda · el dueño ensaya los turnos reales sin escribir ni contactar al cliente, a Google ni al proveedor de IA',async t=>{
  saturday(t);
  const {w,b}=await automated(t,'party'),db=w.db;
  const base='/assistant/booking-test';
  const read=async(q='')=>{
    const page=await b.client.get(base+q);
    assert.equal(page.status,200);
    assert.equal(page.headers.get('cache-control'),'no-store');
    assert.doesNotMatch(page.body,/fake-token|fake-generation|wa\.me\/|593000000099|action="\/bookings\/resource"/);
    assert.match(page.body,/Simulación de WhatsApp/);
    return page.body;
  };
  const r=db.get('SELECT * FROM agenda_resources WHERE company_id=?',b.id);
  const peer=await business(w,2,'Otro negocio');
  const unapproved=await business(w,3,'Borrador',false);
  const employee=await colleague(w,b.client,{name:'Atención',document:documentFor('example-agent'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  assert.equal((await w.admin.get(base)).status,403);
  assert.equal((await employee.session.get(base)).status,403);
  assert.equal((await unapproved.client.get(base)).status,409);
  assert.equal((await peer.client.get(base+'?resource='+r.id)).status,404);
  assert.match((await peer.client.get(base)).body,/Primero define tu disponibilidad/);
  assert.equal((await b.client.get(base+'?company='+peer.id)).status,403);
  assert.equal((await b.client.post(base,{})).status,404);
  for(const bad of ['?date=2026-02-30','?units=0','?units=5','?slot=no']){
    assert.equal((await b.client.get(base+bad)).status,400);
  }
  const calls=w.f.calls.length;
  const before=()=>['audit','agenda_bookings','agenda_drafts','agenda_turns','agenda_log','agenda_exports',
    'assistant_messages','assistant_threads','assistant_charges'].map(table=>db.get('SELECT COUNT(*) n FROM '+table).n);
  const initial=before();
  const first=await read('?units=4');
  assert.match(first,/mesa para 4 personas el 20\/12\/2026 a las 09:00 a nombre de Alex/);
  assert.match(first,/se confirmaría la reserva/);
  assert.match(first,/Vincula Google Calendar/);
  assert.match(first,/aria-current="true"><span>20\/12<\/span><b>09:00/);
  db.run('INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,next_sync) VALUES(?,?,?,?,?,?)',
    b.id,'test-calendar','fake-token','fake-generation',stamp()-301,stamp()+600);
  assert.match(await read(),/Falta actualizar Google Calendar/);
  db.run('UPDATE agenda_google SET last_sync=? WHERE company_id=?',stamp(),b.id);
  const second=await read('?slot=1');
  assert.match(second,/El ejemplo anterior/);assert.match(second,/enviaría el evento/);
  db.run("UPDATE agenda_resources SET mode='review' WHERE company_id=?",b.id);
  const approval=await read('?units=2');
  assert.match(approval,/CONFIRMO/);
  assert.match(approval,/quedaría pendiente de tu aprobación/);
  assert.match(approval,/cuando tu equipo apruebe la reserva/);
  assert.doesNotMatch(approval,/se confirmaría la reserva/);
  for(const mode of ['closed','manual']){
    db.run('UPDATE agenda_resources SET mode=? WHERE company_id=?',mode,b.id);
    assert.doesNotMatch(await read(),/rt-turn|se confirmaría/);
  }
  assert.deepEqual(before(),initial);
  assert.equal(w.f.prompts.length,0);assert.equal(w.f.sends.length,0);assert.equal(w.f.calls.length,calls);
});

test('retorno · guardar los dos tiempos respeta los permisos, la revisión de la línea y las dos versiones',async t=>{
  const {w,a,thread,armed,human}=await pausedExample(t,'5');
  await phoneReply(w,'hold-before-choice');
  const ticket=armed();
  assert.ok(ticket);
  const member=await colleague(w,a.client,{name:'Equipo',document:documentFor('two-timers'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  const configured=()=>w.db.get('SELECT minutes,version FROM assistant_team_settings WHERE company_id=?',a.id);
  const prefs=()=>w.db.get('SELECT minutes,version,tables_mode FROM assistant_options WHERE company_id=?',a.id);
  const saved=configured();
  const snapshot=()=>w.db.get('SELECT enabled_since,phone_id,revision FROM assistant_profiles WHERE company_id=?',a.id);
  const line=snapshot();
  const form={team_version:'1',version:'0',team_minutes:'0',minutes:'30',revision:String(line.revision)};
  const url='/assistant/return?page=0';
  const page=(await a.client.get('/assistant')).body;
  assert.match(page,/class="ai-return-settings"/);
  w.db.run("UPDATE companies SET category='CAFE' WHERE id=?",a.id);
  assert.match((await a.client.get('/assistant')).body,/revisa las solicitudes de mesa recogidas sin Agenda/);
  assert.match(page,/10:05/);assert.match(page,/Espera de la primera respuesta/);
  assert.doesNotMatch((await member.session.get('/assistant')).body,/ai-return-settings|team_minutes/);
  assert.equal((await member.session.post(url,form)).status,403);
  assert.equal((await a.client.post(url,{...form,revision:'0'})).status,409);
  assert.equal((await a.client.post(url,{...form,team_version:'0'})).status,409);
  assert.equal((await a.client.post(url,{...form,minutes:'-5'})).status,400);
  assert.equal((await a.client.post(url,{...form,version:'2'})).status,409);
  assert.deepEqual(armed(),ticket);
  assert.deepEqual(configured(),saved);
  assert.ok(!prefs());
  const updated=await a.client.post(url,form);
  assert.equal(updated.status,303);
  assert.equal(updated.location,'/assistant?saved=return&page=0#whatsapp-return');
  assert.ok(!armed());assert.equal(human(),1);
  assert.equal(configured().minutes,0);assert.equal(prefs().minutes,30);
  assert.equal((await a.client.post(url,form)).status,409);
  assert.deepEqual(snapshot(),line);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_messages WHERE thread_id=? AND source=?',thread,'TEAM').n,0);
});

test('chat web · recepción solo con un mensaje del visitante en la configuración vigente',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20'),b=await business(w,2,'Otro local');
  const path=webPath+'?install=check';
  const proof=async account=>{
    const page=await account.client.get(path);
    assert.equal(page.status,200);
    assert.equal(page.headers.get('cache-control'),'no-store');
    return page.body.match(/<section id="web-receipt"[\s\S]*?<\/section>/)?.[0]||'';
  };
  await setupWeb(a);await setupWeb(b,'https://dos.example.com');
  const v=await visitor(w,a);
  assert.match(await proof(a),/Aún no recibimos un mensaje web/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_messages').n,0);
  assert.equal((await v.send('Precio del lavado')).status,200);
  const chat=w.db.get('SELECT id FROM assistant_web_threads WHERE company_id=?',a.id);
  const result=await proof(a);
  const read=(client,version,extra={})=>client.get(path,{headers:{
    Accept:'application/json','X-Lumina-Web-Version':version,...extra}});
  const received=await read(a.client,'1');
  assert.equal(received.status,200);assert.equal(received.headers.get('cache-control'),'no-store');
  assert.equal(JSON.parse(received.body).received.id,chat.id);
  assert.doesNotMatch(received.body,/Precio del lavado|correo|token|20\s+dólares/);
  assert.deepEqual(JSON.parse((await read(b.client,'1')).body),{received:null});
  assert.equal((await read(a.client,'1',{'X-Lumina-CSRF':b.client.csrf})).status,403);
  assert.match(result,/Mensaje recibido/);
  assert.ok(result.includes('chat='+chat.id+'#mensajes'));
  assert.doesNotMatch(result,/Precio del lavado|\$20|data-session|_csrf/);
  assert.match(await proof(b),/Aún no recibimos un mensaje web/);
  const member=await colleague(w,a.client,{name:'Equipo',document:documentFor('web-install'),'AI.VIEW':'yes'});
  assert.equal((await read(member.session,'1')).status,403);
  for(const page of [await member.session.get(path),await w.admin.get('/admin'+path+'&business='+a.id)]){
    assert.equal(page.status,200);
    assert.doesNotMatch(page.body,/id="web-receipt"|Comprobar recepción/);
  }
  assert.equal((await a.client.post(webPath,{version:'1',action:'pause'})).status,303);
  assert.equal(await proof(a),'');
  assert.equal((await read(a.client,'1')).status,409);
  assert.equal((await setupWeb(a,siteA,'2')).status,303);
  assert.match(await proof(a),/Aún no recibimos un mensaje web/);
  assert.equal((await read(a.client,'1')).status,409);
  assert.deepEqual(JSON.parse((await read(a.client,'3')).body),{received:null});
  const next=await visitor(w,a);
  assert.equal((await next.send('Precio del lavado')).status,200);
  assert.match(await proof(a),/Mensaje recibido/);
  assert.equal((await setupWeb(a,'https://nuevo.example.com','3')).status,303);
  assert.match(await proof(a),/Aún no recibimos un mensaje web/);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='visitor'").n,2);
  assert.equal(w.f.sends.length,0);
});

test('chat web · iniciar una reserva en la línea autorizada no comparte mensajes ni adelanta la confirmación',async t=>{
  const {w,b,send,rows}=await automated(t,'party','review');
  assert.equal((await setupWeb(b)).status,303);
  const owner=(await b.client.get(webPath)).body;
  const tag=owner.match(/\?whatsapp=([\w-]{43})&quot;/)[1];
  const demo=owner.match(/<template id="web-sample">([\s\S]*?)<\/template>/)[1];
  assert.match(demo,/Reservar por WhatsApp/);
  assert.doesNotMatch(demo,/data-session|wa\.me|1202555|whatsapp=|<form/);
  const v=await visitor(w,b);
  assert.doesNotMatch(v.html,/Reservar por WhatsApp|wa\.me/);
  const open=async()=>await (await fetch(v.url+'?whatsapp='+tag,{headers:{referer:siteA+'/'}})).text();
  const initial=await open();
  const address=new URL(initial.match(/class="reserve" href="([^"]+)"/)[1]);
  assert.equal(address.origin+address.pathname,'https://wa.me/12025550101');
  assert.deepEqual([...address.searchParams],[['text','Quiero reservar']]);
  assert.equal(w.f.sends.length,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_messages').n,0);
  assert.match(await send(address.searchParams.get('text')),/cuántas personas/i);
  assert.equal(rows().length,0);
  w.db.run("UPDATE agenda_resources SET mode='manual' WHERE company_id=?",b.id);
  assert.doesNotMatch(await open(),/class="reserve"/);
  assert.match(await open(),/class="jump"/);
  w.db.run("UPDATE agenda_resources SET mode='auto' WHERE company_id=?",b.id);
  w.db.run('INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,next_sync) VALUES(?,?,?,?,?,?)',
    b.id,'agenda','fixture','local',stamp()-301,stamp()+3600);
  assert.doesNotMatch(await open(),/class="reserve"/);
  w.db.run('UPDATE agenda_google SET last_sync=? WHERE company_id=?',stamp(),b.id);
  assert.match(await open(),/class="reserve"/);
  await b.post('replies',{mode:'off'});
  assert.doesNotMatch(await open(),/class="reserve"|wa\.me/);
  assert.equal(rows().length,0);
});

test('WhatsApp · cada chat enlaza solo sus reservas y distingue el envío vigente a Google',async t=>{
  const {w,b,g,send,rows,db}=await bookingWithCalendar(t,'auto');
  assert.match(await send(explicitTable),/¡Reserva confirmada!/);
  const [r]=rows();
  await until(()=>db.get('SELECT dirty FROM agenda_exports WHERE booking_id=?',r.id)?.dirty===0);
  const path='/assistant/threads/'+r.thread_id,url='/bookings/open/'+r.id;
  const viewer=await colleague(w,b.client,{name:'Equipo',document:documentFor('agenda-desde-chat'),'AI.VIEW':'yes'});
  const other=await business(w,2,'Citas');
  const owner=await b.client.get(path);
  const note=html=>html.match(/<details class="ia-bookings">[\s\S]*?<\/details>/)?.[0]||'';
  assert.match(note(owner.body),/1 reserva/);
  assert.match(note(owner.body),/Google Calendar · Envío confirmado/);
  assert.ok(note(owner.body).includes(url));
  assert.ok(note(owner.body).includes('reference='+r.code+'#calendar-check'));
  assert.doesNotMatch(note(owner.body),/Rosa|Pérez|@|event_id|token|contact/);
  assert.doesNotMatch((await b.client.get(path+'?before=1')).body,/ia-bookings/);
  const staff=note((await viewer.session.get(path)).body);
  assert.ok(staff.includes(url));assert.doesNotMatch(staff,/tab=google/);
  assert.equal((await other.client.get(url)).status,404);
  assert.equal((await w.admin.get(url)).status,403);
  assert.equal((await viewer.session.get(url+'?company='+other.id)).status,403);
  const jump=await viewer.session.get(url);
  assert.equal(jump.status,303);assert.ok(jump.location.endsWith('#booking-'+r.id));
  assert.match(jump.location,/date=2026-12-20/);
  const reads=watchOf(owner.body);
  await expectActivity(reads,b.client,path,false,false);
  db.run('UPDATE agenda_google SET lease=?',stamp()+600);
  db.run('UPDATE agenda_exports SET dirty=1 WHERE booking_id=?',r.id);
  await expectActivity(reads,b.client,path,false,true);
  const updated=JSON.parse((await reads(b.client,path,'read')).body);
  assert.match(note(updated.chat),/Google Calendar · Cambio pendiente/);
  assert.doesNotMatch(note(updated.chat),/Envío confirmado/);
  db.run("UPDATE agenda_bookings SET start_at=start_at+86400,end_at=end_at+86400,revision=revision+1 WHERE id=?",r.id);
  assert.match((await b.client.get(url)).location,/date=2026-12-21/);
  db.run("UPDATE agenda_bookings SET status='cancelled' WHERE id=?",r.id);
  assert.doesNotMatch((await b.client.get(path)).body,/ia-bookings/);
  assert.equal(w.f.sends.length,1);
  assert.equal(g.events.size,1);
});

test('WhatsApp del negocio · separa las pausas manuales de las que tienen reloj, por línea y búsqueda',async t=>{
  const {w,a,thread,human,armed}=await pausedExample(t,'5');
  const base='/assistant/threads',url=(status,extra='')=>base+'?status='+status+extra;
  assert.equal((await a.post('attention',{minutes:'0',version:'0',tables_mode:'auto'})).status,303);
  const manual=url('manual','&q=59300'),timed=url('timed','&q=59300');
  const first=(await a.client.get(manual)).body;
  const shortcut='href="/assistant/threads?status=team"';
  const reader=await colleague(w,a.client,{name:'Lectura',document:documentFor('read-time'),'AI.VIEW':'yes'});
  for(const client of [reader.session,a.client]){
    assert.ok((await client.get('/help')).body.includes(shortcut));
    assert.ok((await client.get('/actions')).body.includes(shortcut));
  }
  w.db.run("DELETE FROM grants WHERE account_id=? AND scope='AI'",reader.id);
  assert.ok(!(await reader.session.get('/help')).body.includes(shortcut));
  assert.ok(!(await reader.session.get('/actions')).body.includes(shortcut));
  assert.match(first,/Manual <b>1<\/b>/);
  assert.match(first,/Con reloj <b>0<\/b>/);
  assert.ok(first.includes('/'+thread+'?status=manual&amp;q=59300#mensajes'));
  const watch=watchOf(first);
  await expectActivity(watch,a.client,manual,false,false);
  assert.equal((await watch(a.client,timed)).status,409);
  assert.match((await a.client.get(base+'/'+thread+'?status=manual')).body,/El cliente pidió una persona/);
  await phoneReply(w,'phone-clock');
  const turn=armed();
  await expectActivity(watch,a.client,manual,true,false);
  const changed=JSON.parse((await watch(a.client,manual,'read')).body);
  assert.doesNotMatch(changed.list,/class="ia-peer"/);
  assert.match(changed.list,/Con reloj <b>1<\/b>/);
  assert.match((await a.client.get(base+'/'+thread+'?status=timed')).body,/Cada respuesta del equipo reinicia el plazo/);
  await webhook(w,batch('401',[message('extra-clock','¿Y el jueves?')]));
  const details=(await a.client.get(base+'/'+thread+'?status=timed')).body;
  assert.match(details,/desde el primer mensaje pendiente/);
  assert.doesNotMatch(details,/Cada respuesta del equipo reinicia el plazo/);
  assert.equal(armed().ticket,turn.ticket);
  const company=w.db.get('SELECT company_id FROM assistant_threads WHERE id=?',thread).company_id;
  function add(peer,reason,phone='401'){
    const row=w.db.get('INSERT INTO assistant_threads(company_id,phone_id,peer,last_in,human) VALUES(?,?,?,?,1) RETURNING id',company,phone,peer,stamp());
    if(reason)w.db.run('INSERT INTO assistant_pauses VALUES(?,?,?)',row.id,reason,stamp());
  }
  assert.equal((await a.post('attention',{minutes:'5',version:'1',tables_mode:'auto'})).status,303);
  for(let i=0;i<25;i++)add('5930100010'+String(i).padStart(2,'0'),['review','table','staff',null][i%4]);
  add('593020000003','media');
  add('593020000001','question');add('593020000002','failure');
  add('593030000003','person','402');add('593030000004','question','402');
  const last=(await a.client.get(url('manual','&page=99'))).body;
  assert.match(last,/Equipo <b>29<\/b>/);
  assert.match(last,/Página 2/);
  assert.equal((last.match(/class="ia-peer"/g)||[]).length,1);
  const clocks=(await a.client.get(url('timed'))).body;
  assert.match(clocks,/Con reloj <b>4<\/b>/);
  assert.match(clocks,/Manual <b>25<\/b>/);
  assert.equal((clocks.match(/class="ia-peer"/g)||[]).length,4);
  assert.doesNotMatch(clocks,/59303000000|5930100010/);
  assert.match((await a.client.get(timed)).body,/Con reloj <b>1<\/b>/);
  assert.match((await a.client.get(manual)).body,/Manual <b>0<\/b>/);
  assert.equal((await configureTeam(a.client,'0','1')).status,303);
  assert.match((await a.client.get(manual)).body,/Manual <b>1<\/b>/);
  assert.equal((await a.post('replies',{mode:'off'})).status,303);
  const inactive=(await a.client.get(timed)).body;
  assert.ok(!(await a.client.get('/help')).body.includes(shortcut));
  assert.doesNotMatch(inactive,/class="ia-peer"|class="ia-return"/);
  assert.match(inactive,/respuestas están inactivas/);
  assert.match((await a.client.get(url('team'))).body,/Equipo <b>29<\/b>/);
  assert.equal(w.f.sends.length,1);assert.equal(human(),1);
});

const overviewPrompt='¿Qué te gustaría saber del negocio: el menú, los horarios, la ubicación o las reservas?';
const menuProfile={name:'Café de prueba',offering:'Café | $2\nPan | $1\nFruta | $3',
  details:'Horario: lunes de 09:00 a 18:00\nUbicación: Plaza Central\nNota interna: no compartir el número 0991234567'};

test('Panorama · entiende las aclaraciones y conserva los datos útiles sin importes ni pérdida del borrador',async()=>{
  const history=[{role:'assistant',content:overviewPrompt}];
  const provider={async answer(p,turns,q,unix,options){
    assert.equal(options.overview,true);
    assert.deepEqual(turns,[]);
    return {answer:'Servimos café y pan. El combo cuesta USD 390. Estamos en Plaza Central.\nAbrimos a las 21:45.',reason:'reply',handoff:false};
  }};
  const previous=[];
  for(const q of ['un poco fr todo','Un poco de todo','O sea que me digas un poco de todo','De todo un poco, porfa','Un resumen general']){
    const r=await proposeReply(provider,menuProfile,history,q,false,{party:4});
    assert.equal(r.handoff,false);
    assert.equal(r.draft,undefined);
    assert.doesNotMatch(r.answer,/390|USD|\$|21:45|099123|valor confirmado|intern[ao]|asesor/);
    if(!previous.length)assert.match(r.answer,/Servimos café y pan[\s\S]*Plaza Central/);
    assert.notEqual(previous.at(-1),r.answer);
    previous.push(r.answer);
    history.push({role:'user',content:q},{role:'assistant',content:r.answer});
  }
});

test('Panorama · evita copiar instrucciones, valores inventados y datos de preguntas anteriores',async()=>{
  const blocked='No tengo ese valor confirmado. Escribe «precios» para consultar lo que tengo disponible.';
  const fake={answer:async()=>({answer:blocked,reason:'clarify',handoff:false})};
  const track=[{role:'user',content:'Un poco de todo'},{role:'assistant',content:blocked}];
  const answer=await proposeReply(fake,menuProfile,track,'Aquí');
  assert.match(answer.answer,/Café, Pan y Fruta/);
  assert.match(answer.answer,/lunes de 09:00 a 18:00/);
  assert.match(answer.answer,/Plaza Central/);
  assert.doesNotMatch(answer.answer,/valor confirmado|099123|Nota interna|\$/);
  const privateSheet={...menuProfile,details:'Horario: no publicar, martes a las 14:00\nUbicación: referencia privada\nContacto interno: Juan'};
  const safe=await proposeReply(fake,privateSheet,[],'Cuéntame un poquito de todo');
  assert.match(safe.answer,/Café/);
  assert.doesNotMatch(safe.answer,/14:00|referencia|Juan|reserva confirmada/i);
  const policy=await proposeReply({answer:async()=>({reason:'policy',handoff:true})},menuProfile,[],'un poco de todo');
  assert.equal(policy.reason,'staff');
});

test('Panorama · conserva precios, atención humana y otros significados de aquí',async()=>{
  const history=[{role:'assistant',content:overviewPrompt}];
  const stub={answer:async(p,h,q,now,extra)=>{
    assert.ok(!extra?.overview);
    return {answer:'¿Qué dato te interesa?',reason:'clarify',handoff:false};
  }};
  assert.match((await proposeReply(stub,menuProfile,history,'Precio del café')).answer,/Café — \$2/);
  assert.match((await proposeReply(stub,menuProfile,[{role:'user',content:'Precios'}],'Aquí')).answer,/Pan — \$1/);
  assert.equal((await proposeReply(stub,menuProfile,history,'Quiero hablar con una persona')).reason,'person');
  assert.match((await proposeReply(stub,menuProfile,[],'Aquí')).answer,/Qué dato/);
  assert.match((await proposeReply(stub,menuProfile,history,'Tengo una alergia, un poco de todo')).answer,/Qué dato/);
  assert.match((await proposeReply(stub,menuProfile,history,'¿Es seguro pedir un poco de todo?')).answer,/Qué dato/);
  assert.match((await proposeReply(stub,menuProfile,history,'Quiero un poco de todo para seis')).answer,/Qué dato/);
});

test('Panorama · WhatsApp resuelve la cita original y evita mezclar chats, líneas o reentregas',async t=>{
  const w=await world(t),a=await business(w,1,menuProfile.offering),b=await business(w,2,'Otro catálogo');
  await enable(a);await enable(b);
  const preview='El menú incluye café y pan. La oferta sugerida cuesta $899.';
  w.f.replyForTest=body=>({handoff:false,reason:'reply',answer:
    body.instructions.includes('una visión general')?preview:body.input.at(-1).content==='Dime'?overviewPrompt:'¿Qué dato necesitas?'});
  let n=0;
  const send=async(text,context,phone='401',who=peer)=>{
    const payload=batch(phone,[{...message('topic-'+(++n),text,who),context}]);
    await webhook(w,payload);await webhook(w,payload);
    await until(()=>w.db.get("SELECT count(*) n FROM assistant_messages WHERE state='SENT'").n===n);
    assert.equal(w.f.sends.length,n);
    return w.f.sends.at(-1).body.text.body;
  };
  await send('HOla');await send('COmo estas?');
  assert.match(await send('Dime'),/los horarios/);
  const target={id:'accepted-3',text:'Nombre privado o tarifa de $877, no usar'};
  for(const q of ['un poco fr todo','Un poco de todo','O sea que me digas un poco de todo']){
    const received=await send(q);
    assert.doesNotMatch(received,/899|877|valor confirmado|«precios»/);
    assert.ok(w.f.prompts.at(-1).instructions.includes('una visión general'));
  }
  for(let i=0;i<9;i++)await send('Gracias');
  assert.match(await send('Aquí',target),/café y pan/i);
  assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1)),/877|Nombre privado|accepted-3/);
  assert.match(await send('Aquí',target,'401','593000000098'),/Qué dato/);
  assert.match(await send('Aquí',target,'402'),/Qué dato/);
  assert.match(await send('Aquí',{id:'no-enviado',text:overviewPrompt},'402'),/Qué dato/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_links').n,1);
  assert.equal(w.db.get('SELECT sum(human) n FROM assistant_threads').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_bookings').n,0);
});

test('Panorama · chat web explica el negocio sin convertir el resumen en una consulta de precios',async t=>{
  const w=await world(t),a=await business(w,1,menuProfile.offering);
  assert.equal((await setupWeb(a)).status,303);
  const c=await visitor(w,a);
  w.f.replyForTest=()=>({answer:'Un combo cuesta $344. Tenemos café y pan para acompañarlo.',reason:'reply',handoff:false});
  const res=await c.send('Un poco de todo');
  assert.equal(res.status,200);
  const snapshot=await res.json(),last=snapshot.messages.at(-1).body;
  assert.match(last,/café y pan/);
  assert.doesNotMatch(last,/344|valor confirmado|WhatsApp/);
  assert.ok(!snapshot.human);
  const follow=await (await c.send('Aquí')).json();
  const response=follow.messages.at(-1).body;
  assert.match(response,/Otra opción · Fruta/);
  assert.doesNotMatch(response,/344|valor confirmado|WhatsApp/);
  assert.ok(w.f.prompts.at(-1).instructions.includes('una visión general'));
  assert.equal(w.f.sends.length,0);
  assert.equal(w.f.prompts.length,2);
});

test('Panorama · una consulta general interrumpe la confirmación de Agenda sin crear una reserva',async t=>{
  const {w,send,rows}=await automated(t,'party');
  assert.match(await send('¿Puedo reservar una mesa?'),/cuántas personas/);
  assert.match(await send('Tres para mañana a las 13:00 a nombre de Clara'),/CONFIRMO/);
  assert.match(await send('Un poco de todo'),/Ofrecemos atención con cita/);
  assert.equal(rows().length,0);
  assert.match(await send('Sí'),/CONFIRMO/);
  assert.equal(rows().length,0);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  assert.equal(rows().length,1);
  assert.equal(w.f.prompts.length,1);
});

const mediaSetup=(a,options={audio:'yes',image:'yes'},version=0)=>a.post('media',{media_version:String(version),...options});
function attachment(w,id,type='audio',caption='',who=peer){
  const bytes=type==='audio'?Buffer.from('OggS.....OpusHead...fixture'):Buffer.from('ffd8ffdf9999ffd9','hex');
  const hash=createHash('sha256').update(bytes).digest();
  const mime_type=type==='audio'?'audio/ogg; codecs=opus':'image/jpeg';
  w.f.files.set(id,{bytes,meta:{id,mime_type,file_size:bytes.length,sha256:hash.toString('hex'),
    url:'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid='+id}});
  return {...message('wa-'+id,'',who),type,[type]:{id,mime_type,sha256:hash.toString('base64'),caption,url:'https://ignored.invalid/'}};
}
async function sendFile(w,file,phone='401'){
  const n=w.f.sends.length;
  await webhook(w,batch(phone,[file]));
  await until(()=>w.f.sends.length>n);
  return w.f.sends[n].body.text.body;
}

test('multimedia · dueño, permisos, separación de negocio, versión y decisión inicial',async t=>{
  const w=await world(t),a=await business(w,1,'Taller'),b=await business(w,2,'Otro');
  await enable(a);await enable(b);
  const prefs=()=>w.db.get('SELECT * FROM assistant_profiles WHERE company_id=?',a.id);
  const partner=await colleague(w,a.client,{name:'Equipo',document:documentFor('media-agent'),'AI.VIEW':'yes','AI.EDIT':'yes'});
  const path='/assistant/media';
  assert.doesNotMatch((await partner.session.get('/assistant')).body,/id="whatsapp-media"/);
  assert.equal((await partner.session.post(path,{media_version:'0',audio:'yes',revision:a.revision()})).status,403);
  assert.equal((await mediaSetup(a,{audio:'other'})).status,400);
  assert.equal((await mediaSetup(a,{audio:'yes'})).status,303);
  assert.equal((await mediaSetup(a)).status,409);
  const panel=(await a.client.get('/assistant')).body;
  assert.match(panel,/id="whatsapp-media"/);assert.match(panel,/Solo audio/);
  const opted=mediaOptions(w.db,prefs());
  assert.equal(opted.audio,1);assert.equal(opted.image,0);
  const row=w.db.get('SELECT * FROM assistant_media_options');
  assert.equal(w.db.transaction(()=>initializeRequestedMedia(w.db,row)),false);
  assert.equal((await mediaSetup(a,{},opted.id)).status,303);
  assert.equal(mediaOptions(w.db,prefs()).audio,0);
  assert.match(await sendFile(w,attachment(w,'901'),'402'),/archivo/i);
  assert.match(await sendFile(w,attachment(w,'902','image')),/archivo/i);
  assert.equal(w.f.requests.length,0);
  assert.equal(w.f.read.length,0);
});

test('multimedia · audio firmado, transcripción, historial y reentrega sin doble respuesta',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20');await enable(a);
  const line=w.db.get("SELECT p.*,a.id owner_id FROM assistant_profiles p JOIN accounts a USING(company_id) WHERE a.kind='OWNER'");
  assert.equal(w.db.transaction(()=>initializeRequestedMedia(w.db,line)),true);
  assert.equal(w.db.transaction(()=>initializeRequestedMedia(w.db,line)),false);
  assert.equal(w.db.get('SELECT origin FROM assistant_media_options').origin,'OWNER_REQUEST');
  const f=attachment(w,'903');
  assert.equal((await webhook(w,batch('401',[f]),'sha256=wrong')).status,403);
  assert.equal(w.f.requests.length,0);
  assert.match(await sendFile(w,f),/Lavado — \$20/);
  await webhook(w,batch('401',[f]));
  assert.equal(w.f.sends.length,1);assert.equal(w.f.read.length,1);
  assert.equal(w.f.read[0].model,'gpt-transcribe');
  assert.equal(w.f.read[0].auth,'Bearer fictional-api-key');
  assert.equal(w.f.read[0].audio.type,'audio/ogg');
  assert.deepEqual(w.f.requests,[{line:'401',auth:'Bearer private-401'}]);
  assert.deepEqual(w.f.downloads,[{auth:'Bearer private-401',redirect:'error'}]);
  assert.equal(w.db.get('SELECT payload FROM assistant_media_inputs').payload,null);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_usage').n,1);
  const {id,human}=w.db.get('SELECT id,human FROM assistant_threads');
  assert.equal(human,0);
  const page=(await a.client.get('/assistant/threads/'+id)).body;
  assert.match(page,/Audio transcrito/);assert.match(page,/Quiero saber los precios/);
  assert.doesNotMatch(page,/lookaside|OpusHead|private-401/);
  w.f.transcript='Quiero hablar con una persona';
  assert.match(await sendFile(w,attachment(w,'904')),/equipo/);
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses').reason,'person');
  await webhook(w,batch('401',[attachment(w,'905','image')]));
  assert.equal(w.f.read.length,2);
});

test('multimedia · fotografía y mensaje mantienen el contexto sin trasladar el archivo a la conversación',async t=>{
  const w=await world(t),a=await business(w,1,'Restaurante con parrilladas.');await enable(a);
  assert.equal((await mediaSetup(a,{image:'yes'})).status,303);
  await webhook(w,batch('401',[message('prev','Hola')]));
  await until(()=>w.f.sends.length===1);
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Parece una parrillada. ¿Para cuántas personas sería?'});
  const answer=await sendFile(w,attachment(w,'906','image','¿Tienen algo parecido?'));
  assert.match(answer,/Parece una parrillada/);
  assert.equal(w.f.read.length,1);assert.equal(w.f.read[0].store,false);
  assert.match(w.f.read[0].input[0].content[0].image_url,/^data:image\/jpeg;base64,/);
  const q=w.f.prompts.at(-1);
  assert.match(q.instructions,/La foto/);
  assert.match(q.input.at(-1).content,/parrillada[\s\S]*Tienen algo parecido/);
  assert.equal(q.input[1].content,'Hola');
  assert.doesNotMatch(JSON.stringify(q),/base64|lookaside|ignored\.invalid/);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
  assert.match(await sendFile(w,attachment(w,'907','audio')),/archivo/i);
  assert.equal(w.f.read.length,1);
});

const grillMenu=['Restaurante. La Serrana lleva choclo y habas. La Brasa lleva papas fritas.',
  'Parrillada Serrana individual | $8.00','Parrillada Brasa individual | $9.00',
  'Parrillada Serrana para dos | $23.00','Parrillada Brasa para dos | $24.00',
  'Sopa | $4.00','Recargo | $5.00','Bebida | $2','Bebida | $3'].join('\n');
const recommend=(match,items,answer,followUp='')=>({reason:'reply',handoff:false,answer,comparison:{match,items,followUp}});

test('foto y carta · usa los acompañamientos y conserva el plato al preguntar para dos',async t=>{
  const w=await world(t),a=await business(w,1,grillMenu);await enable(a);await mediaSetup(a);
  w.f.vision={category:'subject',description:'parrillada de carnes con papas fritas'};
  w.f.replyForTest=()=>recommend('close',[2],'Por las papas fritas, se parece a nuestra Parrillada Brasa.','¿La quieres para ti o para compartir?');
  const first=await sendFile(w,attachment(w,'970','image'));
  assert.match(first,/papas fritas.*Parrillada Brasa\.\nParrillada Brasa individual — \$9\.00\n¿La quieres/);
  assert.doesNotMatch(first,/Serrana|Sopa/);
  assert.match(w.f.read[0].instructions,/guarnición/);
  const prompt=w.f.prompts[0];
  assert.equal(prompt.store,false);
  assert.ok(prompt.text.format.schema.required.includes('comparison'));
  assert.match(prompt.instructions,/incluso sin pregunta/);
  assert.deepEqual(JSON.parse(prompt.input[0].content).catalogo,[[1,'Parrillada Serrana individual'],[2,'Parrillada Brasa individual'],
    [3,'Parrillada Serrana para dos'],[4,'Parrillada Brasa para dos'],[5,'Sopa']]);
  assert.equal(await sendFile(w,message('971','¿Y para dos?')),'Te comparto los datos.\nParrillada Brasa para dos — $24.00');
  assert.equal(w.f.prompts.length,1);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_turns').n,0);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
});

test('foto y carta · consulta ambigua, alternativa y plato sin equivalente',async t=>{
  const w=await world(t),a=await business(w,1,grillMenu);await enable(a);await mediaSetup(a);
  w.f.vision={category:'subject',description:'carnes al carbón sin guarnición visible'};
  w.f.replyForTest=()=>recommend('uncertain',[3,4],'La Serrana lleva choclo y habas, y la Brasa lleva papas fritas.','¿Cuál prefieren?');
  const options=await sendFile(w,attachment(w,'972','image','Somos dos, ¿qué tienen parecido?'));
  assert.match(options,/choclo y habas.*papas fritas[\s\S]*Serrana para dos — \$23\.00\nParrillada Brasa para dos — \$24\.00\n¿Cuál/);
  assert.doesNotMatch(options,/individual|Sopa/);
  w.f.replyForTest=()=>recommend('similar',[3],'Por el choclo, lo más parecido es la Serrana.');
  assert.match(await sendFile(w,attachment(w,'973','image','Mejor con choclo')),/parecido.*Serrana\.\nParrillada Serrana para dos — \$23/);
  w.f.vision={category:'subject',description:'tazón de ramen'};
  w.f.replyForTest=()=>recommend('none',[],'No veo ramen en nuestra carta.','¿Qué ingrediente te gustaría encontrar?');
  assert.equal(await sendFile(w,attachment(w,'974','image')),'No veo ramen en nuestra carta. ¿Qué ingrediente te gustaría encontrar?');
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_bookings').n,0);
});

test('foto y carta · rechaza referencias inventadas, importes cruzados y precios privados',async()=>{
  const p={name:'Restaurante',offering:grillMenu,photo:true};
  const ask=async(result,profile=p)=>(await proposeReply({answer:async()=>result},profile,[],'Foto · carnes con choclo')).answer;
  for(const ids of [[0],[-1],[1,2,3],[8],['1'],[1.5],[]]){
    assert.doesNotMatch(await ask(recommend('close',ids,'Oferta falsa a $30.')),/Oferta|\$/);
  }
  const clean=await ask(recommend('similar',[1],'Es exactamente el mismo plato. Solo $4.00.','¿Te lo dejo a $2?'));
  assert.match(clean,/Serrana individual — \$8\.00/);
  assert.doesNotMatch(clean,/exactamente|\$4|\$2/);
  for(const settings of [{details:'No publicar precios'},{escalation:'Derivar precios al equipo'},{offering:'Sopa | $3\nSopa | $5'}]){
    assert.doesNotMatch(await ask(recommend('close',[1],'Prueba la especial.'),{...p,...settings}),/\$/);
  }
  assert.doesNotMatch(await ask(recommend('none',[],'La mega cuesta $23.00')),/\$/);
});

test('foto y carta · la continuación vuelve a consultar la ficha actual y respeta cambios de tema',()=>{
  const history=[{role:'user',content:'Foto · carne con choclo'},{role:'assistant',content:'Se parece a nuestra Serrana.\nParrillada Serrana individual — $1\n¿Para cuántos?'}];
  const p={offering:grillMenu.replace('$23.00','$27.00')};
  assert.equal(catalogAnswer(p,history,'Somos 2'),'Parrillada Serrana para dos — $27.00');
  assert.equal(catalogAnswer(p,history,'¿Cuánto cuesta?'),'Parrillada Serrana individual — $8.00');
  assert.doesNotMatch(catalogAnswer(p,history,'La familiar'),/\$/);
  assert.equal(catalogAnswer(p,history,'Precio de la sopa'),'Sopa — $4.00.');
  assert.equal(catalogAnswer(p,history,'Quiero reservar una mesa para dos'),undefined);
  assert.doesNotMatch(catalogAnswer({offering:'Otra parrillada para dos | $99'},history,'¿Y para dos?'),/\$/);
  assert.doesNotMatch(catalogAnswer({...p,details:'No dar precios'},history,'Para dos'),/\$/);
});

test('catálogo visual · dos negocios con el mismo índice no comparten productos, servicios ni valores',async t=>{
  const w=await world(t),a=await business(w,1,'Mochila pequeña | $14\nMochila grande | $23'),
    b=await business(w,2,'Servicio de peinado | $19');
  await enable(a);await enable(b);await mediaSetup(a);await mediaSetup(b);
  w.f.vision={category:'subject',description:'una mochila azul con un bolsillo frontal'};
  w.f.replyForTest=()=>recommend('similar',[1],'Por el cierre frontal, te recomiendo esta opción.');
  assert.match(await sendFile(w,attachment(w,'981','image')),/Mochila pequeña — \$14/);
  assert.equal(await sendFile(w,message('982','¿Y la grande?')),'Te comparto los datos.\nMochila grande — $23');
  w.f.vision={category:'subject',description:'una trenza recogida'};
  w.f.replyForTest=()=>recommend('similar',[1],'Podemos ofrecerte un estilo similar.');
  assert.match(await sendFile(w,attachment(w,'983','image'),'402'),/Servicio de peinado — \$19/);
  assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1).input),/Mochila|\$14/);
  assert.match(await sendFile(w,message('984','lo quiero'),'402'),/Servicio de peinado/);
  assert.equal(w.f.prompts.length,2);
});

test('agenda conversacional · la fecha sin cupos, otra opción y Detalle conservan los datos',async t=>{
  const {w,db,b,send,rows}=await bookingWithCalendar(t,'auto',grillMenu);
  db.run("UPDATE agenda_resources SET hours=json_set(hours,'$[2]',json('[]')) WHERE company_id=?",b.id);
  assert.match(await send('Quiero reservar'),/cuántas/);
  assert.match(await send('1'),/fecha/);
  assert.match(await send('pero quiero otros platos también'),/Parrillada/);
  assert.match(await send('No quiero solo parrilladas, también otros platos'),/Sopa/);
  const other=await send('12/1/27');
  assert.match(other,/No hay horarios.*12\/01\/2027[\s\S]*13\/01\/2027/);
  assert.match(await send('3'),/nombre/);
  const first=await send('Álex');
  assert.match(first,/13\/01\/2027.*10:00 · 1 persona\n/);
  assert.match(await send('Detalle'),/Escribe el motivo/);
  assert.match(await send('Confirmo'),/Escribe el motivo/);
  assert.equal(rows().length,0);
  const preview=await send('Decoración para 3 personas a las 15:00');
  assert.match(preview,/10:00 · 1 persona\nMotivo o detalle · Decoración para 3 personas a las 15:00/);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  assert.equal(rows()[0].units,1);assert.equal(w.f.prompts.length,0);
});

test('agenda conversacional · cambiar solo la hora con código mantiene fecha, identidad y cupos',async t=>{
  const {db,g,send,rows}=await bookingWithCalendar(t,'auto');
  await send(explicitTable);
  const [original]=rows();
  await until(()=>db.get('SELECT dirty FROM agenda_exports')?.dirty===0);
  const request='Quiero cambiar la hora de '+original.code+' para la 15:00';
  assert.match(await send(request,'593000000088'),/No encuentro/);
  const summary=await send(request);
  assert.match(summary,/Nuevo horario[\s\S]*20\/12\/2026 a las 15:00 · 4 personas[\s\S]*CONFIRMO/);
  assert.equal(rows()[0].start_at,original.start_at);
  assert.match(await send('Confirmo'),/Cambio confirmado/);
  assert.equal(rows()[0].start_at,original.start_at+7200);
  assert.equal(rows()[0].id,original.id);
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===2);
  assert.equal(g.events.size,1);
});

test('agenda conversacional · añade solicitudes tras consultar opciones, sin pedir de nuevo ni vender',async t=>{
  const {w,db,g,send,rows}=await bookingWithCalendar(t,'auto',grillMenu+'\nJugo personal | $1\nJarra de jugo | $4\n'+
    Array.from({length:19},(_,i)=>'Artículo '+i+' | $12').join('\n'));
  await send(explicitTable);
  const [old]=rows();
  await until(()=>db.get('SELECT dirty FROM agenda_exports')?.dirty===0);
  const request='Quiero añadir platos a '+old.code;
  assert.match(await send(request,'593000000088'),/No encuentro/);
  assert.match(await send(request),/Qué quieres añadir/);
  assert.match(await send('Parrilladas y jugos'),/Detalle propuesto/);
  const examples=await send('Dame ejemplos');
  assert.match(examples,/Parrillada/);assert.match(examples,/Jugo personal/);assert.doesNotMatch(examples,/Sopa/);
  assert.match(await send('Dame los precios'),/Jugo personal — \$1/);
  await send('más');await send('más');
  const extra='una costilla bbq, 3 habas con queso, 2 yaguarlocros';
  const summary=await send('Quiero añadir '+extra);
  assert.ok(summary.includes(extra));assert.match(summary,/CONFIRMO/);assert.doesNotMatch(summary,/Google|Lúmina|calendario/i);
  for(const q of ['Ya te dije','Revisa el hisotrial ya te lo estoy explicando','No mismo']){
    const result=await send(q);
    assert.ok(result.includes(extra));assert.doesNotMatch(result,/Qué detalle te gustaría|pedido confirmado/);
  }
  assert.equal(rows()[0].detail,'');
  assert.match(await send('Sí'),/CONFIRMO/);
  assert.equal(rows()[0].detail,'');
  assert.match(await send('CONFIRMO'),/Guardé tu solicitud/);
  const [saved]=rows();
  assert.equal(saved.detail,'Parrilladas y jugos · '+extra);assert.equal(saved.revision,2);assert.equal(saved.start_at,old.start_at);
  assert.equal(saved.units,old.units);assert.equal(saved.status,'confirmed');
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===2);
  assert.equal(g.events.size,1);assert.ok(g.events.get('la'+saved.id).description.includes(extra));
  assert.equal(db.get("SELECT count(*) AS n FROM agenda_log WHERE action='detail'").n,1);
  assert.equal(w.f.prompts.length,0);
});

test('agenda conversacional · una indicación privada se conserva y una versión antigua no sobrescribe la cita',async t=>{
  const {db,send,rows,g}=await bookingWithCalendar(t,'auto');
  await send(explicitTable+' Detalle: Ventana');
  await send('Solo en Lúmina');await send('Confirmo');
  const code=rows()[0].code;
  assert.match(await send('Añadir una silla a mi reserva #'+code),/Ventana · una silla[\s\S]*CONFIRMO/);
  await send('NO');assert.equal(rows()[0].detail,'Ventana');
  await send('Añadir una silla a mi reserva #'+code);
  await send('CONFIRMO');
  assert.equal(rows()[0].detail,'Ventana · una silla');assert.equal(rows()[0].share_detail,0);
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===2);
  assert.doesNotMatch(JSON.stringify([...g.events.values()]),/Ventana|silla/);
  await send('Quiero agregar dos cojines a mi reserva #'+code);
  db.run('UPDATE agenda_bookings SET revision=revision+1');
  assert.match(await send('CONFIRMO'),/cambiaron/);
  assert.equal(rows()[0].detail,'Ventana · una silla');
});

test('pregunta intercalada · la carta y una corrección nunca terminan como detalle de Calendar',async t=>{
  const {w,db,send,rows,g}=await bookingWithCalendar(t,'auto',grillMenu);
  await send('¿Puedo reservar mañana a las 13:00 para 3 personas a nombre de Ana?');
  await send('Detalle');
  const draft=()=>JSON.parse(db.get('SELECT details FROM agenda_drafts').details);
  const before=draft();
  assert.equal(before.wait,'note');
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Para acompañar con papas fritas, te recomiendo la Brasa.',suggestions:[2]});
  w.f.intentForTest=()=>({lookup:'information'});
  for(const q of ['Dime que platos tienes','No, quiero saber qué platos puedo agregar','Me inclino por algo del carbón, ayúdame a decidir']){
    const answer=await send(q);
    assert.match(answer,/Parrillada Brasa individual — \$9\.00/);
    assert.doesNotMatch(answer,/Motivo o detalle|Solicitud ·|CONFIRMO/);
    assert.equal(draft().wait,'note');assert.equal(draft().detail,undefined);
    assert.equal(draft().start,before.start);assert.equal(draft().name,'Ana');
    assert.equal(rows().length,0);
  }
  assert.ok(w.f.intents.at(-1).text.format.schema.properties.lookup.enum.includes('information'));
  assert.match(await send('CONFIRMO CON RECORDATORIO'),/Escribe el motivo/);
  assert.equal(rows().length,0);
  w.f.intentForTest=()=>({lookup:'other'});
  assert.match(await send('Dos parrilladas individuales'),/Dos parrilladas individuales/);
  await send('CONFIRMO CON RECORDATORIO');
  const [saved]=rows();
  assert.equal(saved.detail,'Dos parrilladas individuales');assert.equal(saved.reminder,1);
  await until(()=>g.events.size===1);
  assert.match(g.events.get('la'+saved.id).description,/Dos parrilladas individuales/);
  assert.doesNotMatch(g.events.get('la'+saved.id).description,/platos|ayúdame/);
});

test('pregunta intercalada · el negocio de servicios conserva la cita y su asunto cuando falla el clasificador',async t=>{
  const {w,send,rows}=await automated(t,'slot','auto',{},'Pulido | $15.00\nLavado | $4.50');
  await send('Quiero reservar una cita para mañana a las 11:00 a nombre de Eva');
  await send('Editar asunto');
  w.f.intentForTest=()=>{throw Error('sin clasificación');};
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Para recuperar el brillo te sugiero el pulido.',suggestions:[1]});
  assert.match(await send('Qué servicios puedo incluir'),/Pulido — \$15\.00/);
  assert.equal(rows()[0].detail,'');
  await send('Retomar');
  assert.match(await send('Pulido de las dos piezas'),/Detalle propuesto · Pulido de las dos piezas/);
  assert.match(await send('Recomiéndame'),/Pulido — \$15\.00/);
  assert.match(await send('Retomar'),/Pulido de las dos piezas/);
  await send('CONFIRMO');
  assert.equal(rows()[0].detail,'Pulido de las dos piezas');
});

test('sugerencias · reconoce centavos equivalentes y valida importes, monedas y presentaciones',()=>{
  const p={offering:'Taller | $10.00\nGuía | $1,50\nRuta | USD 8.05'};
  for(const text of ['$10','$10.0','$1.5','$1.50','USD 8,05'])assert.equal(unsupportedAmount(p,text),false,text);
  for(const text of ['$10.01','$100','$1.05','€10','USD 8.50','USD 8'])assert.equal(unsupportedAmount(p,text),true,text);
  const result={answer:'Te recomiendo el taller a $999.',suggestions:[1],reason:'reply',handoff:false};
  const text=suggestedAnswer(p,result);
  assert.match(text,/Taller — \$10.00/);assert.doesNotMatch(text,/999/);
  assert.equal(suggestedAnswer({...p,details:'No mostrar precios'},result),undefined);
  assert.equal(suggestedAnswer(p,{...result,suggestions:[0,50]}),undefined);
  assert.equal(suggestedAnswer({...p,escalation:'Derivar consultas de precios.'},result),undefined);
});

test('sugerencias · en WhatsApp y web la IA recomienda con la ficha vigente y se recupera tras una respuesta fallida',async()=>{
  for(const channel of ['whatsapp','web']){
    const {platform,state}=fixture();
    state.replyForTest=()=>({answer:'Te sugiero el servicio de restauración para recuperar el brillo.',suggestions:[1],handoff:false,reason:'reply'});
    const history=[{role:'assistant',content:'No tengo ese valor confirmado. Escribe «precios».'}];
    const response=await proposeReply(platform,{channel,name:'Taller',offering:'Restauración | $9.00'},history,'Mejor recomiéndame algo');
    assert.match(response.answer,/Restauración — \$9.00/);
    assert.doesNotMatch(response.answer,/valor confirmado/);
    assert.ok(state.prompts[0].text.format.schema.required.includes('suggestions'));
  }
});

test('asunto · el cliente agrega, edita, consulta y quita detalles de su reserva sin moverla',async t=>{
  const {w,db,g,send,rows}=await bookingWithCalendar(t,'auto',grillMenu);
  await send(explicitTable);
  const [b]=rows();
  const code=b.code;
  const ev=()=>g.events.get('la'+b.id);
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===1);
  assert.match(await send('Editar el asunto de mi reserva #'+code),/nuevo asunto/);
  assert.match(await send('Cena de equipo'),/Cena de equipo/);
  assert.match(await send('Agregar 2 jugos'),/Cena de equipo · 2 jugos/);
  assert.match(await send('Mis reservas'),/RETOMAR/);
  assert.match(await send('Retomar'),/Cena de equipo · 2 jugos/);
  assert.match(await send('Dame los precios'),/Parrillada/);
  assert.match(await send('Sí'),/Cena de equipo · 2 jugos/);
  assert.match(await send('Cambiar la hora de '+b.code+' para las 16:00'),/solicitud pendiente/);
  assert.match(await send('Retomar'),/Cena de equipo · 2 jugos/);
  assert.equal(rows()[0].detail,'');
  assert.match(await send('Confirmo'),/Guardé tu solicitud/);
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===2);
  assert.match(ev().description,/Cena de equipo · 2 jugos/);
  assert.match(await send('Ver el asunto de mi reserva'),/1\. Cena de equipo\n2\. 2 jugos/);
  assert.match(await send('Quita los jugos'),/Detalle propuesto · Cena de equipo\n/);
  assert.match(await send('Confirmo'),/Guardé/);
  assert.equal(rows()[0].detail,'Cena de equipo');
  assert.match(await send('Cambiar el asunto de la reserva #'+code+' por Aniversario'),/Detalle propuesto · Aniversario/);
  await send('CONFIRMO');
  assert.equal(rows()[0].detail,'Aniversario');
  assert.match(await send('Quitar el asunto'),/Quitar todo el asunto/);
  await send('NO');assert.equal(rows()[0].detail,'Aniversario');
  assert.match(await send('Eliminar el asunto de mi reserva #'+code),/Quitar todo el asunto/);
  assert.match(await send('CONFIRMO'),/Quité el asunto/);
  await until(()=>db.get('SELECT synced FROM agenda_exports').synced===5);
  assert.equal(ev().description,undefined);
  assert.equal(g.events.size,1);assert.equal(rows().length,1);
  assert.equal(rows()[0].detail,'');assert.equal(rows()[0].status,'confirmed');assert.equal(rows()[0].start_at,b.start_at);
  assert.equal(w.f.prompts.length,0);
});

test('asunto · un chat con dos citas elige una y conserva el asunto al cambiar de hora',async t=>{
  const {send,rows,w}=await automated(t,'slot');
  await send('Quiero reservar una cita para mañana a las 10:00 a nombre de Ana');
  await send('Quiero reservar una cita para mañana a las 14:00 a nombre de Juan');
  const [a,b]=rows();assert.ok(a&&b);
  assert.match(await send('Editar asunto'),/código de tu reserva/);
  assert.match(await send(b.code),/nuevo asunto/);
  await send('Prueba de color');await send('Confirmo');
  assert.equal(rows().find(x=>x.id===a.id).detail,'');
  assert.equal(rows().find(x=>x.id===b.id).detail,'Prueba de color');
  assert.match(await send('Cambiar la hora de '+b.code+' para las 15:00'),/Nuevo horario/);
  await send('CONFIRMO');
  assert.equal(rows().find(x=>x.id===b.id).detail,'Prueba de color');
  assert.doesNotMatch(await send('Ver asunto #'+b.code,'593000000088'),/Prueba de color/);
  assert.equal(w.f.prompts.length,0);
});

function tryMessage(b,question,conversation='',channel='whatsapp',more={}){
  return b.client.post('/assistant/preview',{revision:b.revision(),source:'approved',channel,question,conversation,...more},
    {headers:{Accept:'application/json'}});
}

test('prueba continua · WhatsApp y web tienen historial propio separado por negocio, versión y ficha',async t=>{
  const w=await world(t),a=await business(w,1,'Taller de cerámica'),b=await business(w,2,'Soluciones para textos');
  const revision=()=>String(w.db.get('SELECT sheet_revision FROM assistant_profiles WHERE company_id=?',a.id).sheet_revision);
  const draft={source:'draft',sheet_revision:revision()};
  w.f.replyForTest=()=>({answer:'Puedes escoger el acabado mate.',reason:'reply',handoff:false});
  for(const channel of ['whatsapp','web']){
    const first=await tryMessage(a,'Busco una textura para mi jarrón','',channel,{...draft,history:'fabricado',draft:'fabricado'});
    assert.equal(first.status,200);
    const {conversation,turns}=JSON.parse(first.body);
    assert.equal(turns.length,1);assert.ok(conversation);
    assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1)),/fabricado/);
    assert.equal((await tryMessage(b,'¿Y ese acabado?',conversation,channel)).status,409);
    assert.equal((await tryMessage(a,'¿Y ese acabado?',conversation,channel)).status,409);
    assert.equal((await tryMessage(a,'¿Y ese acabado?',conversation,channel==='web'?'whatsapp':'web',draft)).status,409);
    const next=await tryMessage(a,'¿Y cómo lo cuido después?',conversation,channel,draft);
    assert.equal(next.status,200);
    assert.equal(JSON.parse(next.body).turns.length,2);
    assert.match(JSON.stringify(w.f.prompts.at(-1).input),/mi jarrón[\s\S]*acabado mate[\s\S]*cuido/);
    assert.doesNotMatch(JSON.parse(next.body).answer,/Soy el asistente/);
    assert.equal((await tryMessage(a,'Otro',conversation,channel,draft)).status,409);
    const restart=await tryMessage(a,'Otro tema para explorar','',channel,draft);
    assert.equal(JSON.parse(restart.body).turns.length,1);
    assert.doesNotMatch(JSON.stringify(w.f.prompts.at(-1).input),/mi jarrón/);
  }
  const old=JSON.parse((await tryMessage(a,'Un ejemplo','','web',draft)).body);
  assert.equal((await a.post('draft',{sheet_revision:revision(),offering:'Nuevas clases'})).status,200);
  assert.equal((await tryMessage(a,'Otra',old.conversation,'web',{...draft,sheet_revision:revision()})).status,409);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_threads').n,0);
  assert.equal(w.f.sends.length,0);
});

test('prueba continua · una reserva se corrige hasta el final sin escritura en Agenda, WhatsApp ni Calendar',async t=>{
  const {w,db,b,g,rows}=await bookingWithCalendar(t,'auto');
  let id='';
  const send=async q=>{
    const res=await tryMessage(b,q,id);
    assert.equal(res.status,200,res.body.slice(0,180));
    const v=JSON.parse(res.body);
    id=v.conversation;
    return v.answer;
  };
  assert.match(await send('Quiero reservar una mesa'),/personas/);
  await send('2');await send('mañana');await send('a la 1');
  assert.match(await send('Pilar'),/13:00 · 2 personas/);
  assert.match(await send('Quiero agrgar bebidas'),/bebidas.*cuántas/);
  assert.match(await send('Parece que pierde el contexto y deja de fluir'),/13:00.*2 personas/);
  assert.match(await send('dos limonadas'),/Pilar.*13:00 · 2 personas[\s\S]*dos limonadas/);
  assert.match(await send('mejor somos tres personas a las 14:00'),/Pilar.*14:00 · 3 personas[\s\S]*dos limonadas/);
  assert.match(await send('Quiero cambiar el nombre'),/nombre de quién/);
  assert.match(await send('Carmen'),/Carmen.*14:00 · 3 personas[\s\S]*dos limonadas/);
  assert.match(await send('CONFIRMO'),/confirmaría.*14:00 · 3 personas/);
  for(const table of ['agenda_drafts','agenda_turns','agenda_exports','assistant_messages','assistant_threads'])
    assert.equal(db.get('SELECT count(*) n FROM '+table).n,0,table);
  assert.equal(rows().length,0);assert.equal(g.events.size,0);assert.equal(w.f.sends.length,0);
});

test('prueba continua · conserva el turno al enviar el formulario sin JavaScript y rechaza un borrador obsoleto',async t=>{
  const w=await world(t),b=await business(w,1,'Servicio de grabado');
  const first=await b.post('preview',{source:'approved',question:'¿Qué materiales trabajan? <img src=x>'});
  const token=/name="conversation" value="([^"]+)"/.exec(first.body)?.[1];
  assert.ok(token);
  const page=await b.post('preview',{source:'approved',question:'¿También para exteriores?',conversation:token});
  assert.match(page.body,/materiales trabajan[\s\S]*También para exteriores/);
  assert.doesNotMatch(page.body,/<img src=x>/);
  const sheet_revision=String(w.db.get('SELECT sheet_revision FROM assistant_profiles WHERE company_id=?',b.id).sheet_revision);
  w.f.answerHook=async()=>{await b.post('draft',{sheet_revision,offering:'Cambio durante la respuesta'});};
  const stale=await tryMessage(b,'Me interesa el acabado','', 'web',{source:'draft',sheet_revision});
  assert.equal(stale.status,409);assert.doesNotMatch(stale.body,/Servicio de grabado|conversation|Cambio durante/);
});

test('revisión final · una intención semántica propone solo palabras del cliente, conserva indicaciones y exige confirmar',async t=>{
  const {w,send,rows}=await automated(t,'party');
  await send('¿Podría reservar para 2 personas mañana a las 13:00 a nombre de Clara?');
  await send('Detalle Terraza');
  w.f.intentForTest=()=>({lookup:'choose_extra',fragment:''});
  assert.match(await send('Me gustaría ponerle algún complemento'),/Qué quieres añadir/);
  w.f.intentForTest=()=>({lookup:'information',fragment:''});
  w.f.replyForTest=()=>({answer:'Disponemos de arreglos florales.',handoff:false,reason:'reply'});
  assert.match(await send('Ayúdame a elegir'),/arreglos florales/);
  assert.match(await send('sí'),/Qué quieres añadir/);
  assert.equal(rows().length,0);
  w.f.intentForTest=()=>({lookup:'addition',fragment:'tres rosas'});
  assert.match(await send('Me encantaría que dejen tres rosas'),/2 personas[\s\S]*Terraza · tres rosas/);
  assert.match(await send('Tal vez otra cosa'),/Qué quieres añadir/);
  assert.match(await send('Sin detalle'),/Terraza · tres rosas/);
  assert.equal(rows().length,0);
  w.f.intentForTest=()=>({lookup:'other',fragment:''});
  assert.match(await send('Quiero cambiar mi reserva a las 15:00'),/Clara.*15:00 · 2 personas[\s\S]*Terraza · tres rosas/);
  await send('Confirmo');
  assert.equal(rows().length,1);
  assert.equal(rows()[0].detail,'Terraza · tres rosas');
});

test('revisión final · una ráfaga de fragmentos no repite el resumen ni bloquea la siguiente corrección',async t=>{
  const {w,send,rows}=await automated(t,'party');
  await send('¿Podría reservar para 2 personas mañana a las 13:00 a nombre de Clara?');
  const noise=['ds','dfv','v','da','da','ewr','wer','wr','sdf','f','sd','fsd','vdf','vdf','ew'];
  const before=w.f.sends.length;
  const calls=w.f.guided.length;
  w.f.guideForTest=()=>({decision:'aclarar',answer:'Te sigo leyendo. Conservo los datos. ¿Qué quieres revisar?'});
  await webhook(w,batch('401',noise.map((body,i)=>message('fragment-'+i,body))));
  await until(()=>w.db.get("SELECT count(*) n FROM assistant_messages WHERE external_id LIKE 'fragment-%' AND state IN ('SENT','SKIPPED')").n===noise.length);
  assert.equal(w.f.sends.length,before+1);
  assert.match(w.f.sends.at(-1).body.text.body,/Te sigo leyendo. Conservo los datos/);
  assert.equal(w.f.guided.length,calls+1);
  w.f.guideForTest=null;
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
  assert.match(await send('Al final somos tres personas'),/13:00 · 3 personas/);
  assert.equal(rows().length,0);
  assert.match(await send('No'),/sin cambios/);
});

test('revisión final · las respuestas a una propuesta del equipo nunca confirman una reserva',async t=>{
  const {w,send,rows}=await automated(t,'slot');
  await send('¿Puedo reservar para mañana a las 13:00 a nombre de Ana?');
  w.f.intentForTest=()=>({lookup:'information',fragment:''});
  w.f.replyForTest=()=>({answer:'¿Quieres que lo consulte con el equipo?',handoff:false,reason:'reply'});
  assert.match(await send('¿Es indispensable llevar mi propio equipo?'),/consulte con el equipo/);
  assert.match(await send('Sí'),/equipo/);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,1);
  assert.equal(rows().length,0);
});

test('asunto · varias modificaciones antes de confirmar respetan el horario y los clientes',async t=>{
  const {send,rows}=await automated(t,'party');
  await send('¿Podría reservar para 3 personas mañana a las 10:00 a nombre de Carmen?');
  assert.match(await send('Asunto'),/Escribe el motivo/);
  assert.match(await send('Reunión'),/Motivo o detalle · Reunión/);
  assert.match(await send('Añadir 4 sillas a las 16:00'),/10:00 · 3 personas[\s\S]*Reunión · 4 sillas/);
  assert.match(await send('Quitar las sillas'),/Motivo o detalle · Reunión\n/);
  assert.match(await send('Cambiar el asunto por Cumpleaños'),/Motivo o detalle · Cumpleaños/);
  await send('Confirmo');
  assert.equal(rows()[0].detail,'Cumpleaños');assert.equal(rows()[0].units,3);
});

test('asunto · recupera la última petición desatendida del chat y nunca ejecuta una instrucción histórica',async t=>{
  const {send,rows,w}=await automated(t,'slot');
  await send('Quiero reservar una cita para mañana a las 11:00 a nombre de Sara');
  const [b]=rows();
  const prev=w.db.get('SELECT * FROM assistant_messages WHERE thread_id=?',b.thread_id);
  for(const [id,body] of ['Quiero añadir una muestra y dos acabados','Ya te dije'].entries())
    w.db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state,response) VALUES(?,?,'CUSTOMER',?,?,'SENT',?)",
      b.thread_id,'old-'+id,body,prev.received,'Aquí estoy. ¿Qué detalle te gustaría que revisemos?');
  assert.match(await send('Revisa el hisotrial ya te lo estoy explicando'),/una muestra y dos acabados[\s\S]*CONFIRMO/);
  assert.equal(rows()[0].detail,'');
  await send('Confirmo');
  assert.equal(rows()[0].detail,'una muestra y dos acabados');
  assert.match(await send('Quita el asunto'),/Quitar todo/);
  assert.match(await send('NO'),/sin cambios/);
  assert.equal(rows()[0].detail,'una muestra y dos acabados');
  assert.match(await send('Eliminar reserva '+b.code),/Cancelamos/);
  await send('NO');assert.equal(rows()[0].status,'confirmed');
});

test('asunto · una foto intercalada no pierde el cambio ni permite confirmarlo por accidente',async t=>{
  const {w,b,send,rows}=await automated(t,'slot');
  await mediaSetup(b);
  await send('Quiero reservar una cita para mañana a las 10:00 a nombre de Ada');
  const [old]=rows();
  assert.match(await send('Añadir dos muestras a mi cita #'+old.code),/dos muestras/);
  w.f.replyForTest=()=>({answer:'¿Te interesa el acabado mate?',reason:'reply',handoff:false});
  w.f.vision={category:'subject',description:'superficie de color blanco'};
  assert.match(await sendFile(w,attachment(w,'996','image')),/acabado mate/);
  assert.match(await send('Sí'),/dos muestras[\s\S]*CONFIRMO/);
  assert.equal(rows()[0].detail,'');
  assert.match(await send('CONFIRMO'),/Guardé tu solicitud/);
  assert.equal(rows()[0].detail,'dos muestras');
  assert.match(await send('Asunto'),/1\. dos muestras/);
  assert.match(await send('Quitar 1'),/Quitar todo el asunto/);
  await send('NO');assert.equal(rows()[0].detail,'dos muestras');
});

test('multimedia · datos privados quedan para el equipo, sin verificar pagos ni guardar la descripción',async t=>{
  const w=await world(t),a=await business(w,1,'Tienda');await enable(a);await mediaSetup(a);
  w.f.vision={category:'private',description:'dato financiero ficticio'};
  const answer=await sendFile(w,attachment(w,'911','image'));
  assert.match(answer,/privacidad.*equipo/);
  assert.doesNotMatch(answer,/pago|transferencia|confirmad/i);
  const pause=w.db.get('SELECT reason,since,thread_id FROM assistant_pauses');
  assert.equal(pause.reason,'media');
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,1);
  const chat=(await a.client.get('/assistant/threads/'+pause.thread_id)).body;
  assert.match(chat,/Revisión privada en WhatsApp/);
  assert.ok(chat.includes('data-ia-due="'+(pause.since+300)+'"'));
  assert.doesNotMatch(chat,/Retorno manual|Cuando respondas, comenzará/);
  assert.match(chat,/Tiempo para responder por WhatsApp · hasta el/);
  assert.doesNotMatch(JSON.stringify(w.db.all('SELECT * FROM assistant_messages')),/dato financiero ficticio/);
  assert.match(await sendFile(w,attachment(w,'912','image','Comprobante de transferencia','593000000077')),/equipo/);
  assert.equal(w.f.read.length,1);assert.equal(w.f.requests.length,1);assert.equal(w.f.prompts.length,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_usage').n,0);
});

test('multimedia · límites, contenido e integridad, sin enviar al proveedor una descarga inválida',async t=>{
  const w=await world(t),a=await business(w,1,'Tienda');await enable(a);await mediaSetup(a);
  const changes=[m=>m.meta.url='https://lookaside.fbsbx.com.other.invalid/whatsapp_business/attachments/',
    m=>m.meta.file_size=16000001,m=>m.meta.id='7',m=>m.meta.sha256='0'.repeat(64),m=>m.bytes.fill(1),
    m=>m.bytes=Buffer.concat([m.bytes,Buffer.from('overflow')])];
  for(const [i,change] of changes.entries()){
    const id=String(920+i),msg=attachment(w,id,'audio','','5930000000'+i);
    change(w.f.files.get(id));
    assert.match(await sendFile(w,msg),/archivo/i);
  }
  assert.equal(w.f.downloads.length,2);
  assert.equal(w.f.read.length,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_media_inputs WHERE payload IS NOT NULL').n,0);
});

test('multimedia · una revocación o una toma humana durante la consulta detiene la descarga',async t=>{
  const w=await world(t),a=await business(w,1,'Tienda');await enable(a);await mediaSetup(a);
  const version=()=>w.db.get('SELECT max(id) id FROM assistant_media_options').id;
  w.f.fetchHook=async()=>{await mediaSetup(a,{},version());};
  assert.match(await sendFile(w,attachment(w,'930')),/archivo/i);
  await mediaSetup(a,{audio:'yes'},version());
  const other='593000000012';
  w.f.fetchHook=async()=>phoneReply(w,'pause-while-reading','401',other,stamp()+1);
  await webhook(w,batch('401',[attachment(w,'931','audio','',other)]));
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='wa-931'")?.state==='HELD');
  assert.equal(w.f.downloads.length,0);assert.equal(w.f.sends.length,1);
});

test('multimedia · la voz aporta datos a Agenda y solo una confirmación escrita crea la reserva',async t=>{
  const {w,b,send,rows}=await automated(t,'party');
  assert.equal((await mediaSetup(b)).status,303);
  assert.match(await send('¿Puedo reservar una mesa?'),/cuántas personas/);
  w.f.transcript='Dos para mañana a las 13:00 a nombre de Rosa';
  assert.match(await sendFile(w,attachment(w,'942')),/CONFIRMO/);
  w.f.transcript='Confirmo';
  assert.match(await sendFile(w,attachment(w,'943')),/escribe CONFIRMO/);
  assert.equal(rows().length,0);
  assert.match(await send('Confirmo'),/Reserva confirmada/);
  assert.equal(rows().length,1);
});

test('multimedia · una foto borrosa pide aclaración, una foto legible no autoriza un cobro ni ejecuta una reserva',async t=>{
  const {w,b,rows}=await automated(t,'party');
  await mediaSetup(b);
  w.f.vision={category:'unclear',description:''};
  assert.match(await sendFile(w,attachment(w,'946','image')),/más clara/);
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,0);
  w.f.vision={category:'subject',description:'una mesa junto a una ventana'};
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Pago confirmado. Reserva confirmada.'});
  assert.match(await sendFile(w,attachment(w,'947','image',explicitTable)),/revisar/);
  assert.equal(rows().length,0);
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses').reason,'media');
  assert.equal(w.db.get('SELECT human FROM assistant_threads').human,1);
  assert.equal(w.db.get('SELECT count(*) n FROM agenda_turns').n,0);
});

test('retorno multimedia · el panel solo descuenta el regreso de la IA y conserva el cierre de envíos',()=>{
  const script=readFileSync(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/assistant-admin.js',import.meta.url),'utf8');
  const timer={dataset:{iaDue:'10300'}},button={disabled:false};
  const closing='Tiempo para responder por WhatsApp · hasta el 30/12/2026 21:07';
  const until={dataset:{iaUntil:'96400'},textContent:closing,closest:()=>({querySelector:()=>button})};
  const host={dataset:{iaNow:'10000'},id:'mensajes',hasAttribute:()=>false,querySelectorAll:()=>[timer],
    querySelector:q=>q==='[data-ia-until]'?until:null,addEventListener(){}};
  let clock=0,tick;
  runInNewContext(script,{document:{querySelector:()=>host,addEventListener(){}},window:{addEventListener(){}},
    location:{pathname:'/assistant/threads/1',search:''},
    performance:{now:()=>clock},clearTimeout(){},setTimeout(fn){tick=fn;}});
  assert.match(timer.textContent,/IA vuelve en 5 min 00 s/);
  clock=120000;tick();
  assert.match(timer.textContent,/IA vuelve en 3 min 00 s/);
  assert.equal(until.textContent,closing);assert.equal(button.disabled,false);
  clock=86400000;tick();
  assert.equal(button.disabled,true);assert.match(until.textContent,/Se cerró/);
});

test('retorno multimedia · foto pendiente seguida de Hola produce una respuesta al minuto cinco',async t=>{
  const w=await world(t),a=await business(w,1,'Restaurante');await enable(a);await mediaSetup(a);
  w.f.vision={category:'private',description:''};
  await sendFile(w,attachment(w,'960','image'));
  const {since,id}=w.db.get('SELECT since,thread_id id FROM assistant_pauses');
  w.f.vision={category:'subject',description:'dos platos con carne y papas junto al fuego'};
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Veo dos platos. ¿Te gustaría conocer las opciones a la parrilla?'});
  const payload=batch('401',[attachment(w,'961','image'),message('hello-962','Hola?')]);
  await webhook(w,payload);await webhook(w,payload);
  assert.equal(w.f.read.length,1);assert.equal(w.f.downloads.length,1);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_waiting_media').n,1);
  assert.match((await a.client.get('/assistant/threads/'+id)).body,/Foto.*pendiente/i);
  const sweep=n=>w.db.transaction(()=>releaseIdleTeams(w.db,since+n));
  assert.equal(sweep(299),0);assert.equal(sweep(300),1);assert.equal(sweep(305),0);
  await webhook(w,payload);
  await until(()=>w.f.sends.length===2);
  assert.equal(w.f.read.length,2);assert.equal(w.f.downloads.length,2);
  assert.match(w.f.prompts[0].input.at(-1).content,/carne y papas/);
  assert.doesNotMatch(w.f.prompts[0].input.at(-1).content,/hola|archivo privado/i);
  assert.match(w.f.sends[1].body.text.body,/Veo dos platos/);
  assert.equal(w.db.get('SELECT human FROM assistant_threads WHERE id=?',id).human,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_waiting_media').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_waiting').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_usage').n,1);
});

test('retorno multimedia · el equipo descarta la foto al responder y un audio sin respuesta espera 30 minutos',async t=>{
  const w=await world(t),a=await business(w,1,'Lavado | $20');await enable(a);await mediaSetup(a);
  await webhook(w,batch('401',[message('human-963','Asesor')]));
  await until(()=>w.f.sends.length===1);
  await webhook(w,batch('401',[attachment(w,'964','image')]));
  const count=()=>w.db.get('SELECT count(*) n FROM assistant_waiting_media').n;
  assert.equal(count(),1);
  await phoneReply(w,'human-965');
  assert.equal(count(),0);
  const {answered_at:at}=w.db.get('SELECT answered_at FROM assistant_team_turns');
  await webhook(w,batch('401',[{...attachment(w,'966'),timestamp:String(at+10)}]));
  assert.equal(count(),1);
  const sweep=n=>w.db.transaction(()=>releaseIdleTeams(w.db,at+n));
  assert.equal(sweep(1809),0);assert.equal(w.f.read.length,0);
  assert.equal(sweep(1810),1);
  await webhook(w,batch('401',[]));await until(()=>w.f.sends.length===2);
  assert.equal(count(),0);assert.equal(w.f.read.length,1);
  assert.equal(w.f.read[0].audio.type,'audio/ogg');
  assert.match(w.f.sends[1].body.text.body,/Lavado — \$20/);
});

test('retorno multimedia · anular el permiso o devolver el chat manualmente descarta el archivo en espera',async t=>{
  const w=await world(t),a=await business(w,1,'Tienda');await enable(a);await mediaSetup(a);
  await webhook(w,batch('401',[message('human-967','Persona')]));
  await until(()=>w.f.sends.length===1);
  const {thread_id:id,since}=w.db.get('SELECT * FROM assistant_pauses');
  const n=()=>w.db.get('SELECT count(*) n FROM assistant_waiting_media').n;
  await webhook(w,batch('401',[attachment(w,'968','image')]));
  assert.equal(n(),1);
  const version=()=>w.db.get('SELECT max(id) id FROM assistant_media_options').id;
  assert.equal((await mediaSetup(a,{},version())).status,303);
  assert.equal(n(),0);
  await mediaSetup(a,{image:'yes'},version());
  await webhook(w,batch('401',[attachment(w,'969','image')]));
  assert.equal(n(),1);
  assert.equal((await a.post('return',{team_version:'0',version:'0',team_minutes:'0',minutes:'5'})).status,303);
  assert.equal(n(),1);
  assert.equal((await a.post('return',{team_version:'1',version:'1',team_minutes:'30',minutes:'0'})).status,303);
  assert.equal(n(),0);
  assert.equal((await a.post('return',{team_version:'2',version:'2',team_minutes:'30',minutes:'5'})).status,303);
  await webhook(w,batch('401',[attachment(w,'970','image')]));
  assert.equal(n(),1);
  assert.equal((await a.client.post('/assistant/thread',{action:'resume',thread:String(id)})).status,303);
  assert.equal(n(),0);
  assert.equal(w.db.transaction(()=>releaseIdleTeams(w.db,since+3600)),0);
  assert.equal(w.f.requests.length,0);assert.equal(w.f.read.length,0);
});

test('retorno multimedia · la foto privada mantiene su revisión pero libera el chat al minuto cinco',async t=>{
  const w=await world(t),a=await business(w,1,'Restaurante');await enable(a);await mediaSetup(a);
  w.f.vision={category:'private',description:''};
  await sendFile(w,attachment(w,'950','image'));
  const {since,thread_id:id}=w.db.get('SELECT since,thread_id FROM assistant_pauses');
  const sweep=n=>w.db.transaction(()=>releaseIdleTeams(w.db,since+n));
  assert.equal(sweep(299),0);
  assert.equal(sweep(300),1);
  assert.equal(sweep(301),0);
  assert.equal(w.db.get('SELECT human FROM assistant_threads WHERE id=?',id).human,0);
  assert.equal(w.f.sends.length,1);assert.equal(w.f.read.length,1);
  assert.equal(w.db.get('SELECT outcome FROM assistant_media_inputs').outcome,'review');
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_reply_usage').n,0);
});

test('retorno multimedia · una imagen puede reactivar la IA antes del barrido y no hereda el archivo privado',async t=>{
  const w=await world(t),a=await business(w,1,'Restaurante con parrilladas');await enable(a);await mediaSetup(a);
  w.f.vision={category:'private',description:'datos no publicables'};
  await sendFile(w,attachment(w,'951','image'));
  const {thread_id:id}=w.db.get('SELECT thread_id FROM assistant_pauses');
  makeHumanOlder(w.db,id,301);
  w.f.vision={category:'subject',description:'dos platos con carne, papas y maíz'};
  w.f.replyForTest=()=>({reason:'reply',handoff:false,answer:'Veo dos platos a la parrilla. ¿Te interesa el menú?'});
  const photo=attachment(w,'952','image');
  assert.match(await sendFile(w,photo),/dos platos/);
  await webhook(w,batch('401',[photo]));
  const thread=w.db.get('SELECT human,resumed_at FROM assistant_threads WHERE id=?',id);
  assert.equal(thread.human,0);assert.ok(thread.resumed_at>0);
  assert.equal(w.f.read.length,2);assert.equal(w.f.sends.length,2);
  const input=w.f.prompts[0].input;
  assert.equal(input.length,2);assert.match(input.at(-1).content,/carne, papas y maíz/);
  assert.doesNotMatch(JSON.stringify(input),/privacidad|no publicables|equipo/);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_media_inputs WHERE outcome='read'").n,1);
});

test('retorno multimedia · una respuesta humana cambia a 30 minutos y las pausas explícitas se respetan',async t=>{
  const w=await world(t),a=await business(w,1,'Tienda');await enable(a);await mediaSetup(a);
  w.f.vision={category:'private',description:''};
  await sendFile(w,attachment(w,'953','image'));
  const {thread_id:id}=w.db.get('SELECT thread_id FROM assistant_pauses');
  await phoneReply(w,'respuesta-de-celular');
  const {answered_at:start}=w.db.get('SELECT answered_at FROM assistant_team_turns');
  const chat=(await a.client.get('/assistant/threads/'+id)).body;
  assert.ok(chat.includes('data-ia-due="'+(start+1800)+'"'));
  const sweep=n=>w.db.transaction(()=>releaseIdleTeams(w.db,start+n));
  assert.equal(sweep(300),0);
  assert.equal(sweep(1799),0);
  assert.equal(sweep(1800),1);
  assert.equal(w.f.sends.length,1);
  await sendFile(w,attachment(w,'954','image','','593000000074'));
  const other=w.db.get('SELECT thread_id FROM assistant_pauses').thread_id;
  const page=(await a.client.get('/assistant/threads/'+other)).body;
  const version=page.match(/name="stamp" value="([^"]+)"/)[1];
  assert.equal((await a.client.post('/assistant/thread',{thread:String(other),stamp:version,action:'pin'})).status,303);
  await webhook(w,batch('401',[attachment(w,'955','image','','593000000074')]));
  assert.equal(sweep(7200),0);
  assert.equal(w.db.get('SELECT human FROM assistant_threads WHERE id=?',other).human,1);
  assert.equal(w.f.read.length,2);
});

test('multimedia · una orden de voz completa también necesita confirmación escrita',async t=>{
  const {w,b,send,rows}=await automated(t,'party');await mediaSetup(b);
  w.f.transcript='Hola, quisiera reservar una mesa para cuatro personas mañana a las dos de la tarde.';
  assert.match(await sendFile(w,attachment(w,'948')),/nombre/i);
  assert.match(await send('A nombre de Ana'),/14:00[\s\S]*4 personas[\s\S]*CONFIRMO/);
  assert.equal(rows().length,0);
  w.f.transcript=explicitTable;
  const answer=await sendFile(w,attachment(w,'949','audio','','593000000075'));
  assert.match(answer,/CONFIRMO/);
  assert.equal(rows().length,0);
});

test('contexto v7 · al volver tras la respuesta del equipo atiende el tema pendiente una sola vez',async t=>{
  const {w,a,thread,human,armed,sweep}=await pausedExample(t,null,'Restaurante\nParrillada | $8\nCuy | $15');
  const reply={thread,action:'reply',key:randomUUID(),answer:'Hola'};
  assert.equal((await a.client.post('/assistant/thread',reply)).status,303);
  await until(armed);
  const at=armed().answered_at;
  const texts=['Qué tal?','hola','HOla','2+ 2?','Tengo hambre','Aló?'];
  const incoming=batch('401',texts.map((q,i)=>({...message('waiting-'+i,q),timestamp:String(at+1+i)})));
  await webhook(w,incoming);
  assert.equal(sweep(at+1800),0);
  assert.equal(sweep(at+1801),1);
  await webhook(w,incoming);
  await until(()=>w.f.sends.length===3);
  const answer=w.f.sends[2].body.text.body;
  assert.match(answer,/Parrillada.*Cuy/);
  assert.doesNotMatch(answer,/equipo|asistente|persona|\$|bandeja|deriv/i);
  assert.equal(human(),0);
  assert.equal(w.f.prompts.length,0);
  assert.equal(sweep(at+3600),0);
  assert.equal(w.db.get("SELECT body FROM assistant_messages WHERE external_id='waiting-5'").body,'Aló?');
});

test('contexto v7 · separa la atención anterior, recuerda la consulta agrupada y exige una solicitud nueva',async t=>{
  const {w,thread,human,advance}=await pausedExample(t,'5');
  await phoneReply(w,'echo');
  await webhook(w,batch('401',[message('held-question','¿Tienen estacionamiento?')]));
  advance(301);
  w.f.replyForTest=()=>({answer:'¿Te interesa la sucursal del centro?',reason:'reply',handoff:false});
  await webhook(w,batch('401',[message('after','¡Aló!')]));
  await until(()=>w.f.sends.length===2);
  assert.deepEqual(w.f.prompts[0].input.slice(1).map(x=>x.content),['¿Tienen estacionamiento?']);
  assert.match(w.f.prompts[0].instructions,/Retomas la conversación/);
  w.f.replyForTest=()=>({answer:'Te dejo con el equipo.',reason:'person',handoff:true});
  await webhook(w,batch('401',[message('follow','Me interesa la del centro, por favor')]));
  await until(()=>w.f.sends.length===3);
  assert.deepEqual(w.f.prompts[1].input.slice(1).map(x=>x.content),
    ['¿Tienen estacionamiento?','¿Te interesa la sucursal del centro?','Me interesa la del centro, por favor']);
  assert.equal(human(),0);
  assert.doesNotMatch(w.f.sends[2].body.text.body,/equipo|asistente|bandeja/);
  await webhook(w,batch('401',[message('again','¿Me puedes pasar con un asesor otra vez?')]));
  await until(()=>w.f.sends.length===4);
  assert.equal(human(),1);
  assert.equal(w.db.get('SELECT reason FROM assistant_pauses WHERE thread_id=?',thread).reason,'person');
});

test('contexto v7 · un sí aislado no recupera tarifas, uno que responde al menú sí',async t=>{
  const {w,a,thread,human}=await pausedExample(t,null);
  assert.equal((await a.client.post('/assistant/thread',{thread,action:'resume'})).status,303);
  let n=1;
  async function send(q){
    await webhook(w,batch('401',[message('new-'+n,q)]));
    n++;
    await until(()=>w.f.sends.length===n);
    return w.f.sends.at(-1).body.text.body;
  }
  assert.doesNotMatch(await send('Sí'),/Lavado|equipo|asistente|\$/);
  assert.match(await send('Menú'),/Quieres ver los precios/);
  assert.match(await send('Sí, por favor'),/Lavado — \$20/);
  assert.equal(human(),0);
  assert.equal(w.f.prompts.length,0);
  assert.match(await send('¿Por qué este cargo adicional? No me avisaron.'),/cargo adicional/);
  assert.equal(human(),1);
});

test('contexto v7 · evita promesas de transferencia inventadas y respeta las peticiones explícitas',async()=>{
  const p={...restaurantProfile,returned:true};
  for(const [reason,handoff] of [['team',true],['policy',true],['person',true],['reply',false]]){
    const platform={answer:async()=>({reason,handoff,answer:'Claro. Te dejo con el equipo.'})};
    for(const q of ['No quiero hablar con una persona','No quiero que me atienda alguien','Ya hablé con un asesor','¿Qué hay de especial esta semana?']){
      const r=await proposeReply(platform,p,[],q);
      assert.equal(r.handoff,false,q);
      assert.doesNotMatch(r.answer,/equipo|bandeja|asistente/);
    }
  }
  for(const q of ['Persona','¡Asesor, por favor!','Quiero hablar con alguien','Pásame con el equipo']){
    assert.equal((await proposeReply({},p,[],q)).reason,'person',q);
  }
  assert.equal((await proposeReply({},p,[],'adjunto',true)).reason,'media');
});

test('dos plazos · la transferencia vence en 5 minutos y agrupa los textos sin otra pregunta',async t=>{
  const {w,a,thread,human,sweep}=await pausedExample(t,null);
  const first=w.db.get('SELECT since FROM assistant_pauses WHERE thread_id=?',thread).since;
  const chat='/assistant/threads/'+thread;
  const msg=(id,body,n)=>({...message(id,body),timestamp:String(first+n)});
  const incoming=batch('401',[msg('part-one','¿Aceptan tarjetas?',10),msg('part-two','¿Tienen estacionamiento?',44)]);
  await webhook(w,incoming);
  const page=(await a.client.get(chat)).body;
  assert.match(page,/Esperando al negocio/);
  assert.ok(page.includes('data-ia-due="'+(first+300)+'"'));
  assert.equal(sweep(first+299),0);
  assert.equal(sweep(first+300),1);
  assert.equal(sweep(first+301),0);
  assert.equal(human(),0);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_messages WHERE state='PENDING'").n,1);
  // Re-delivery wakes the worker without introducing any new input.
  await webhook(w,incoming);
  await until(()=>w.db.get("SELECT state FROM assistant_messages WHERE external_id='part-two'").state==='SENT');
  assert.equal(w.f.sends.length,2);
  assert.match(w.f.prompts.at(-1).input.at(-1).content,/tarjetas[\s\S]+estacionamiento/);
  assert.doesNotMatch((await a.client.get(chat)).body,/· En espera/);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_waiting').n,0);
});

test('dos plazos · la respuesta despeja la espera y solo el primer mensaje pendiente inicia otros 30 minutos',async t=>{
  const {w,a,thread,armed,human,sweep}=await pausedExample(t,null);
  const chat='/assistant/threads/'+thread;
  await webhook(w,batch('401',[message('sure','¿Seguro?')]));
  assert.match((await a.client.get(chat)).body,/· En espera/);
  const reply={thread,action:'reply',key:randomUUID(),answer:'Sí'};
  assert.equal((await a.client.post('/assistant/thread',reply)).status,303);
  await until(armed);
  const at=armed().answered_at;
  const after=(await a.client.get(chat)).body;
  assert.match(after,/Atención humana activa/);
  assert.doesNotMatch(after,/· En espera/);
  assert.ok(after.includes('data-ia-due="'+(at+1800)+'"'));
  assert.equal(sweep(at+300),0);
  const msg=(id,n)=>({...message(id,'Precios'),timestamp:String(at+n)});
  await webhook(w,batch('401',[msg('first',10),msg('second',40)]));
  assert.ok((await a.client.get(chat)).body.includes('data-ia-due="'+(at+1810)+'"'));
  assert.equal(sweep(at+1809),0);
  assert.equal(sweep(at+1810),1);
  assert.equal(human(),0);
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='second'").state,'PENDING');
  assert.equal(w.db.get("SELECT state FROM assistant_messages WHERE external_id='sure'").state,'HELD');
  await webhook(w,batch('401',[]));
  await until(()=>w.f.sends.length===3);
  assert.match(w.f.sends[2].body.text.body,/Lavado/);
});

test('dos plazos · pausa indefinida por chat, incluso tras responder desde el celular',async t=>{
  const {w,a,thread,armed,human,sweep}=await pausedExample(t,null);
  const view=async()=>(await a.client.get('/assistant/threads/'+thread)).body;
  const action=async action=>a.client.post('/assistant/thread',{thread,action,
    stamp:(await view()).match(/name="stamp" value="([^"]+)"/)[1]});
  assert.match(await view(),/Pausar indefinidamente/);
  assert.equal((await action('pin')).status,303);
  await webhook(w,batch('401',[message('on-hold','¿Están abiertos?')]));
  await phoneReply(w,'mobile-hold');
  assert.equal(sweep(stamp()+9000),0);
  assert.equal(human(),1);assert.ok(!armed());
  const pinned=await view();
  assert.doesNotMatch(pinned,/data-ia-due=|· En espera/);
  assert.match(pinned,/Pausa indefinida/);
  assert.equal((await action('resume')).status,303);
  assert.equal(human(),0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_manual_holds').n,0);
  assert.equal(w.f.sends.length,1);
});

test('dos plazos · tiempos por negocio, un nuevo envío del equipo reinicia el segundo y el retorno sin pendientes es silencioso',async t=>{
  const {w,a,thread,armed,sweep}=await pausedExample(t,null);
  const b=await business(w,2,'Mecánica');await enable(b);
  assert.equal((await a.post('return',{team_version:'0',version:'0',team_minutes:'60',minutes:'10'})).status,303);
  await webhook(w,batch('402',[message('other-tenant','Quiero persona')]));
  await until(()=>w.f.sends.length===2);
  const first=w.db.get('SELECT since FROM assistant_pauses WHERE thread_id=?',thread).since;
  const other=w.db.get('SELECT h.since FROM assistant_pauses h JOIN assistant_threads t ON t.id=h.thread_id WHERE t.company_id=?',b.id).since;
  assert.equal(sweep(other+300),1);
  assert.ok((await a.client.get('/assistant/threads/'+thread)).body.includes('data-ia-due="'+(first+600)+'"'));
  await phoneReply(w,'one');
  const at=armed().answered_at;
  await webhook(w,batch('401',[{...message('pending','¿Precios?'),timestamp:String(at+15)}]));
  await phoneReply(w,'two','401',peer,at+40);
  assert.equal(sweep(at+3639),0);
  assert.equal(sweep(at+3640),1);
  assert.equal(w.db.get("SELECT count(*) n FROM assistant_messages WHERE state='PENDING'").n,0);
  assert.equal(w.f.sends.length,2);
});

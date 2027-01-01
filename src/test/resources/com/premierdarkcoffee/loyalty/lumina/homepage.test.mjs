import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { portal, agency, owner, colleague, password, documentFor } from './helpers.mjs';
import { canonicalPath } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/routes.mjs';
const root=fileURLToPath(new URL('../../../../../../main/',import.meta.url));
const retired=/WhatsApp Business|asistentes con IA|Business e IA|href="\/coming-soon/;
const snapshot=db=>Object.fromEntries(['accounts','companies','company_services','contracts','requests','sessions','audit'].map(name=>[name,db.all('SELECT * FROM '+name)]));

test('public homepage presents the six services without login or account creation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-05T15:00:00Z')});
 const w=await portal(t),before=snapshot(w.db),response=await w.session().get('/');
 assert.equal(response.status,200);assert.equal(response.location,null);assert.match(response.body,/<title>Lúmina Digital/);
 assert.equal((response.body.match(/<h1\b/g)||[]).length,1);
 for(const id of ['content','web','maps','brand','loyalty','assistant'])assert.match(response.body,new RegExp('id="service-'+id+'"'));
 assert.match(response.body,/href="\/login"/);assert.match(response.body,/href="\/register"/);
 assert.match(response.body,/<a\b[^>]*href="\/register"[^>]*>\s*Crear mi cuenta/);
 assert.match(response.body,/\$10 por video/);assert.doesNotMatch(response.body,/video de cortesía|video gratis/i);
 assert.doesNotMatch(response.body,/name="password"|method="post"|lumina-csrf|Configurar la agencia/);assert.doesNotMatch(response.body,retired);
 assert.deepEqual(snapshot(w.db),before);assert.equal(response.headers.get('set-cookie'),null);
});
test('homepage assets are public, typed, same-origin and served under restrictive headers',async t=>{
 const w=await portal(t),client=w.session(),response=await client.get('/');
 assert.match(response.headers.get('content-security-policy'),/default-src 'none'/);
 assert.doesNotMatch(response.headers.get('content-security-policy'),/unsafe-inline|unsafe-eval/);
 assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-frame-options'),'DENY');
 const paths=new Set([...response.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match=>match[1]));
 for(const [,candidates] of response.body.matchAll(/srcset="([^"]+)"/g)){
  for(const candidate of candidates.split(','))paths.add(candidate.trim().split(/\s+/)[0]);
 }
 for(const path of paths){
  assert.ok(path.startsWith('/assets/'),path);
  const resource=await client.get(path);assert.equal(resource.status,200,path);assert.notEqual(resource.headers.get('content-type'),'text/html; charset=utf-8');
  if(path.endsWith('.webp'))assert.equal(resource.headers.get('content-type'),'image/webp',path);
 }
 assert.ok(paths.has('/assets/portada.webp'));assert.ok(paths.has('/assets/portada-small.webp'));
 assert.ok(paths.has('/assets/portada.css'));
 for(const [asset,mime] of [['appearance.css','text/css'],['appearance-dark.css','text/css'],['liquid-glass.css','text/css'],['workspace-surfaces.css','text/css'],['appearance.js','text/javascript']]){
  const url='/assets/'+asset;assert.ok(paths.has(url));assert.ok((await client.get(url)).headers.get('content-type').startsWith(mime));
 }
 assert.match(response.body,/<link[^>]*appearance-dark\.css[^>]+media="\(prefers-color-scheme: dark\)"/);
 assert.match(response.body,/<select aria-label="Apariencia">/);
 assert.match((await client.get('/assets/portada.css')).headers.get('content-type'),/text\/css/);
 for (const name of ['crystal-pearl.webp','crystal-night.webp','lumina-prism.webp']) {
  const art = await fetch(w.origin+'/assets/'+name);
  assert.equal(art.status,200);
  assert.equal(art.headers.get('content-type'),'image/webp');
  const signature = Buffer.from(await art.arrayBuffer());
  assert.equal(signature.toString('ascii',0,4),'RIFF');
  assert.equal(signature.toString('ascii',8,12),'WEBP');
 }
 const sharePath='/assets/portada-social.jpg';
 const image=await fetch(w.origin+sharePath);
 assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/jpeg');
 assert.deepEqual(Buffer.from(await image.arrayBuffer()).subarray(0,3),Buffer.from([0xff,0xd8,0xff]));
 const host='agency.example.test',configured=await portal(t,undefined,{}, {publicOrigin:'https://'+host});
 const requestWithHost=value=>new Promise((resolve,reject)=>{
  httpGet(configured.origin+'/',{headers:{Host:value,'X-Forwarded-Host':'alias.example.test'}},res=>{
   let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;});
   res.on('end',()=>resolve({status:res.statusCode,body}));res.on('error',reject);
  }).on('error',reject);
 });
 const share=await requestWithHost(host);
 assert.equal(share.status,200);assert.ok(share.body.includes('property="og:image" content="https://'+host+sharePath+'"'));
 assert.match(share.body,/property="og:image:width" content="1200"/);assert.match(share.body,/property="og:image:height" content="630"/);
 assert.doesNotMatch(share.body,/alias\.example\.test/);
 const alternate=await requestWithHost('alias.example.test');
 assert.equal(alternate.status,400);assert.doesNotMatch(alternate.body,/property="og:image"|alias\.example\.test/);
});
test('public homepage links and section anchors resolve without private destinations',async t=>{
 const w=await portal(t),client=w.session(),response=await client.get('/');
 const ids=[...response.body.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 const paths=new Set();
 for(const [,href] of response.body.matchAll(/href="([^"]+)"/g)){
  if(href.startsWith('#'))assert.ok(ids.includes(href.slice(1)),href);
  else if(href.startsWith('/')){assert.equal(canonicalPath(href),href);paths.add(href);}
  else if(href.startsWith('https://wallet.'))assert.ok([
    'https://wallet.premierdarkcoffee.com/app','https://wallet.premierdarkcoffee.com/app/install'
  ].includes(href),href);
  else assert.ok(/^https:\/\/www\.(instagram\.com\/luminadigital360\/|tiktok\.com\/@luminadigital360)$/.test(href),href);
 }
 for(const path of paths)assert.equal((await client.get(path)).status,200,path);
 assert.doesNotMatch(response.body,/href="\/(wallet|plans|businesses|team|setup)(?:[/?"])/);
});
test('login stays a dedicated page and failed submissions keep the login form',async t=>{
 const w=await portal(t),client=w.session();
 const form=await client.get('/login');assert.equal(form.status,200);assert.match(form.body,/action="\/login"/);assert.doesNotMatch(form.body,/class="agency-home"/);
 const bad=await client.post('/login',{document:'1748225842',password:'never-echo-this'});assert.equal(bad.status,401);assert.match(bad.body,/action="\/login"/);assert.match(bad.body,/role="alert"/);assert.doesNotMatch(bad.body,/never-echo-this|class="agency-home"/);
});
test('signed-in agency owner and collaborator can view the homepage without account leakage',async t=>{
 const w=await portal(t),admin=await agency(w),business=await owner(w,'Private company',1),member=await colleague(w,business.client,{name:'Private member',document:'1712423381','SOCIAL.VIEW':'yes'});
 for(const client of [admin,business.client,member.session]){
  const before=snapshot(w.db),response=await client.get('/');assert.equal(response.status,200);assert.match(response.body,/<a\b[^>]*href="\/home"[^>]*>\s*Ir a mi espacio/);
  assert.doesNotMatch(response.body,/href="\/(?:register|login)"/);
  assert.doesNotMatch(response.body,/Private company|Private member|1712423381|name="_csrf"|lumina-csrf/);
  assert.deepEqual(snapshot(w.db),before);assert.equal((await client.get('/login')).location,'/home');
 }
});
test('expired or revoked sessions open the public homepage and private paths go to login',async t=>{
 const w=await portal(t),business=await owner(w,'Inactive account',1);w.db.run('UPDATE accounts SET active=0 WHERE company_id=?',business.id);
 const page=await business.client.get('/');assert.equal(page.status,200);assert.match(page.body,/href="\/login"/);assert.doesNotMatch(page.body,/Ir a mi espacio/);
 for(const path of ['/home','/wallet','/content','/team','/plans'])assert.equal((await business.client.get(path)).location,'/login');
 assert.equal((await business.client.get('/wallet-api/api/staff/dashboard')).status,401);
});
test('registration from the public page remains opt-in and never activates Wallet',async t=>{
 const w=await portal(t),client=w.session();await client.get('/');
 const response=await client.post('/register',{company:'New business',category:'RESTAURANT',name:'Fictional person',document:'1748225842',ruc:'1748225842001',phone:'0991234567',password,consent:'yes'});
 assert.equal(response.status,303);assert.equal(response.location,'/welcome');
 assert.equal(w.db.get("SELECT count(*) n FROM company_services WHERE status='ACTIVE'").n,0);
 const before=snapshot(w.db);assert.equal((await client.get('/')).status,200);assert.deepEqual(snapshot(w.db),before);assert.equal((await client.get('/home')).location,'/welcome');
});
test('logout returns to the public homepage and invalidates access to private workspaces',async t=>{
 const w=await portal(t),business=await owner(w,'Logout case',1);await business.client.get('/account');
 assert.equal((await business.client.post('/logout')).location,'/');
 const page=await business.client.get('/');assert.equal(page.status,200);assert.match(page.body,/href="\/login"/);
 assert.equal((await business.client.get('/account')).location,'/login');assert.equal(w.db.get('SELECT count(*) n FROM sessions').n,0);
});
test('retired service routes cannot render or accept new requests for any role',async t=>{
 const w=await portal(t),admin=await agency(w),business=await owner(w,'Retirement check',1),member=await colleague(w,business.client,{name:'Team member',document:'1712423381','SOCIAL.VIEW':'yes'});
 for(const client of [w.session(),admin,business.client,member.session]){
  assert.equal((await client.get('/coming-soon')).status,404);assert.equal((await client.post('/coming-soon')).status,404);
  const old=await client.get('/proximamente');assert.equal(old.location,'/coming-soon');assert.equal((await client.get(old.location)).status,404);
 }
 const count=w.db.get('SELECT count(*) n FROM requests').n;
 assert.equal((await business.client.post('/requests',{type:'CONTENT',channel:'WHATSAPP',service:'AI',title:'Unsupported request',quantity:'1',phone:'0991234567'})).status,400);
 assert.equal(w.db.get('SELECT count(*) n FROM requests').n,count);
});
test('agency owner and collaborator navigation no longer advertise the retired service',async t=>{
 const w=await portal(t),admin=await agency(w),business=await owner(w,'Service menu',1),member=await colleague(w,business.client,{name:'Team member',document:'1712423381','SOCIAL.VIEW':'yes'});
 for(const client of [admin,business.client,member.session])for(const path of ['/home','/content','/account','/help']){
  const r=await client.get(path);if(r.status===303){assert.doesNotMatch((await client.get(r.location)).body,retired);}else{assert.equal(r.status,200);assert.doesNotMatch(r.body,retired);}
 }
 assert.match((await w.session().get('/register')).body,/WhatsApp del negocio/);
});
test('bootstrap is absent from the public homepage and stays closed after agency creation',async t=>{
 const w=await portal(t),client=w.session();assert.doesNotMatch((await client.get('/')).body,/\/setup|Configurar la agencia/);assert.equal((await client.get('/setup')).status,200);
 await agency(w);assert.equal((await client.get('/setup')).status,404);assert.doesNotMatch((await client.get('/login')).body,/href="\/setup"/);
});
test('homepage ignores untrusted display parameters and never reflects credentials or company selection',async t=>{
 const w=await portal(t),client=w.session(),plain=await client.get('/');
 const injected=await client.get('/?company=secret-business&name=%3Cscript%3Ealert(1)%3C/script%3E&token=secret-token');
 assert.equal(injected.status,200);assert.equal(injected.body,plain.body);assert.doesNotMatch(injected.body,/secret-business|secret-token|alert\(1\)/);
});
test('runtime route literals use English outside the explicit legacy compatibility boundary',()=>{
 const legacy=JSON.parse(readFileSync(join(root,'resources/com/premierdarkcoffee/loyalty/lumina/shared/legacy-routes.json'),'utf8'));
 const spanish=Object.keys(legacy.routes).filter(key=>key!==legacy.routes[key]);
 const pattern=new RegExp('[\'"`]\\/(?:'+spanish.join('|')+')(?:[\\/\\?\\#\'"`]|$)','g');
 const visit=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?visit(join(dir,entry.name)):[join(dir,entry.name)]);
 for(const file of visit(root).filter(file=>/\.(mjs|js|kt|html)$/.test(file))){
  if(file.endsWith('/lumina/shared/routes.mjs'))continue;
  const body=readFileSync(file,'utf8');assert.doesNotMatch(body,pattern,relative(root,file));
  if(file.includes('/lumina/presentation/'))assert.doesNotMatch(body,/WhatsApp Business|asistentes con IA|Business e IA/,relative(root,file));
 }
});
test('homepage remains usable without scripts and provides native disclosure, focus and reduced-motion support',async t=>{
 const w=await portal(t),page=await w.session().get('/'),css=await w.session().get('/assets/portada.css');
 assert.doesNotMatch(page.body,/\sonclick=|style="|localStorage|sessionStorage/);
 for(const [script] of page.body.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/g)){
  assert.match(script,/\bdefer\b/);assert.match(script,/src="\/assets\/[^"]+\.js"[^>]*><\/script>/);
 }
 assert.match(page.body,/<html\b[^>]*lang="es"/);assert.match(page.body,/<a\b[^>]*href="#main"/);assert.match(page.body,/<main\b[^>]*id="main"/);
 assert.match(page.body,/<details\b[^>]*class="[^"]*\bmobile-menu\b[^"]*"[^>]*>\s*<summary\b/);
 const faq=page.body.match(/<section\b[^>]*id="questions"[^>]*>[\s\S]*?<\/section>/)?.[0];
 assert.ok(faq,'native FAQ');assert.match(faq,/<details\b[^>]*>\s*<summary\b[^>]*>[\s\S]+?<\/summary>\s*<[a-z]/);
 assert.match(css.body,/prefers-reduced-motion/);assert.match(css.body,/:focus-visible/);
 const hero=page.body.match(/<img\b[^>]*src="\/assets\/portada\.webp"[^>]*>/)?.[0];
 assert.ok(hero,'responsive hero image');assert.match(page.body,/<source\b(?=[^>]*media="[^"]*max-width)(?=[^>]*srcset="[^"]*portada-small\.webp)[^>]*>/);
 assert.match(hero,/\bwidth="\d+"/);assert.match(hero,/\bheight="\d+"/);
});

test('Wallet y Lúmina IA encabezan la portada, los dos menús y los ejemplos antes de Contenido',async t=>{
 const w=await portal(t),home=(await w.session().get('/')).body;
 assert.match(home,/<h1[^>]*>Wallet y<br><em>Lúmina IA<\/em>/);
 for(const mark of ['desktop-nav','mobile-menu','hero-actions']){
   const section=home.split('class="'+mark+'"')[1].split(mark==='desktop-nav'?'</nav>':mark==='mobile-menu'?'</details>':'</div>')[0];
   assert.match(section,/href="#loyalty">Wallet/);
   assert.match(section,/href="#service-assistant">Lúmina IA/);
 }
 assert.ok(home.indexOf('data-visit-demo')<home.indexOf('id="service-content"'));
 assert.ok(home.indexOf('data-chat-demo')<home.indexOf('id="service-content"'));
 assert.match(home,/Wallet · Primer mes gratis/);
 assert.match(home,/\$5 al mes.*\$50 al año.*por sucursal/);
 for(const code of ['WALLET','AI','AI_WEB'])assert.ok(home.includes('href="/register?service='+code+'"'));
 assert.match(home,/Comisión promocional de \$5 al mes por negocio/);
 assert.doesNotMatch(home,/WhatsApp \$5 al mes|chat web \$25|Lúmina IA · Desde/);
 assert.doesNotMatch(home,/href="\/requests/);
});

test('los dos canales conservan la elección al registrarse o ingresar y requieren la aprobación de la ficha',async t=>{
 for(const code of ['AI','AI_WEB']){
  const w=await portal(t),admin=await agency(w),client=w.session(),document=documentFor(code);
  for(const route of ['login','register']){
    const html=(await client.get('/'+route+'?service='+code)).body;
    assert.ok(html.includes('name="service" value="'+code+'"')&&html.includes('Comisión promocional de $5 al mes')&&!html.includes('$25 al mes'));
    assert.ok(html.includes('href="/'+(route==='login'?'register':'login')+'?service='+code+'"'));
  }
  const failed=await client.post('/login',{document,password,service:code});
  assert.equal(failed.status,401);assert.ok(failed.body.includes('name="service" value="'+code+'"'));
  const result=await client.post('/register',{company:'Taller '+code,category:'RESTAURANT',name:'Dueño',document,ruc:document+'001',phone:'0991234567',password,consent:'yes',service:code});
  assert.equal(result.location,'/welcome?service='+code);
  const first=(await client.get(result.location)).body;
  assert.match(first,/name="service" value="AI" checked/);assert.ok(first.includes('name="offer" value="'+code+'"'));
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_profiles').n,0);
  const path='/assistant?offer='+code;
  assert.equal((await client.post('/welcome',{service:'AI',offer:code})).location,path);
  assert.ok((await client.get(path)).body.includes('Comisión promocional de $5 al mes'));
  assert.equal((await w.session().post('/login',{document,password,service:code})).location,path);
  assert.equal((await client.get('/assistant?offer=AI_WEB')).location,null);
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Café',details:'Horario de prueba',voice:'Cercano',escalation:'Pide ayuda al equipo.'})).status,303);
  const {revision,company_id}=w.db.get('SELECT * FROM assistant_profiles');
  assert.equal((await admin.post('/admin/businesses/'+company_id+'/assistant',{revision:String(revision),decision:'approve'})).status,303);
  const approved=await client.get(path);
  if(code==='AI_WEB')assert.equal(approved.location,'/assistant/web');
  else assert.match(approved.body,/Configurar chat web/);
  assert.equal(w.db.get('SELECT count(*) n FROM contracts').n,0);
  assert.equal(w.db.get('SELECT count(*) n FROM assistant_web_sites').n,0);
  assert.equal(w.db.get('SELECT enabled_since FROM assistant_profiles').enabled_since,null);
 }
});

test('un dueño existente prepara IA solo con una confirmación, Wallet conserva su elección y Admin entra al panel',async t=>{
 const w=await portal(t),admin=await agency(w),{client,id}=await owner(w,'Negocio demo',101);
 const doc=documentFor('negocio101@example.test'),landing=(await client.get('/')).body;
 assert.match(landing,/href="\/assistant\?offer=AI_WEB"/);assert.match(landing,/href="\/wallet"/);
 const start=await client.get('/assistant?offer=AI_WEB');
 assert.equal(start.status,200);assert.match(start.body,/Preparar mi ficha/);
 assert.equal(w.db.get('SELECT count(*) n FROM assistant_profiles').n,0);
 assert.equal((await client.post('/services/activate',{service:'AI',offer:'AI_WEB'})).location,'/assistant?offer=AI_WEB');
 assert.equal(w.db.get('SELECT company_id FROM assistant_profiles').company_id,id);
 assert.equal((await w.session().post('/login',{document:doc,password,service:'WALLET'})).location,'/wallet');
 assert.match((await w.session().get('/register?service=WALLET')).body,/href="\/login\?service=WALLET"/);
 assert.doesNotMatch((await w.session().get('/register?service=AI_FAKE')).body,/name="service"/);
 assert.equal((await w.session().post('/login',{document:doc,password,service:'https://example.org'})).location,'/home');
 const agencyHome=(await admin.get('/')).body;
 assert.match(agencyHome,/href="\/admin\/assistant"/);
 assert.doesNotMatch(agencyHome,/href="\/requests|href="\/assistant\?/);
});

test('cada acceso lateral tiene su propio símbolo y Mi cuenta aparece una vez en la cabecera',async t=>{
 const w=await portal(t),admin=await agency(w),biz=await owner(w,'Barra de prueba',112);
 const member=await colleague(w,biz.client,{name:'Equipo',document:documentFor('barra'),'SOCIAL.VIEW':'yes'});
 for(const [session,path] of [[admin,'/dashboard'],[admin,'/home?company='+biz.id],[biz.client,'/home'],[member.session,'/home']]){
  const page=await session.get(path);assert.equal(page.status,200,path);
  const rail=page.body.split('id="workspace-nav"')[1].split('</nav>')[0];
  const marks=[...rail.matchAll(/<path d="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(marks.length>=3);
  assert.equal(marks.length,new Set(marks).size,path);
  assert.doesNotMatch(rail,/href="\/account"|>Mi cuenta/);
  const header=page.body.split('<main id=')[0];
  assert.equal(header.match(/href="\/account"/g)?.length,1);
  assert.doesNotMatch(header,/title="Mi cuenta"/);
 }
});

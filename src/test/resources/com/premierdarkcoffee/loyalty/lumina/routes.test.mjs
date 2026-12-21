import test from 'node:test';
import {request as httpRequest} from 'node:http';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {fileURLToPath} from 'node:url';
import { canonicalPath, canonicalTarget } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/routes.mjs';
import { portal, agency, owner, colleague, documentFor, password } from './helpers.mjs';
import { fakeLoyalty } from './loyalty-fixture.mjs';
const target=value=>canonicalTarget(new URL(value,'https://lumina.test'));
const request={type:'CONTENT',channel:'SOCIAL',service:'VIDEO',title:'Una idea sin plataforma',quantity:'1',phone:'0991234567'};

test('legacy route migration covers nested agency, team, account, billing and Wallet navigation',()=>{
 for(const [before,after] of Object.entries({
 '/entrar':'/login','/registro':'/register','/planes':'/plans','/cuenta/sesiones/cerrar':'/account/sessions/close',
 '/agencia/solicitudes/123/piezas/456/revisar':'/agency/requests/123/pieces/456/review',
 '/equipo/123/caja/guardar':'/team/123/cashier/save','/administracion/negocios/123/pago':'/admin/businesses/123/payment',
 '/gestion/sucursales':'/management/branches','/wallet/gestion':'/wallet/management','/salud/listo':'/health/ready',
 '/assets/caja.js':'/assets/cashier.js','/caja-assets/api.js':'/cashier-assets/api.js'
 }))assert.equal(canonicalPath(before),after);
});
test('canonical URLs translate filters and preserve free text and exact identifiers',()=>{
 const url=target('/contenido?empresa=id-001&vista=metricas&desde=2026-11-01&hasta=2026-11-14&q=registro%20de%20visitas');
 assert.equal(url.pathname,'/content');assert.equal(url.searchParams.get('company'),'id-001');assert.equal(url.searchParams.get('view'),'metrics');assert.equal(url.searchParams.get('q'),'registro de visitas');assert.equal(url.searchParams.get('from'),'2026-11-01');
 assert.equal(target('/content?view=calendar&period=pendientes').search,'?view=calendar&period=pending');
 assert.equal(target('/team/123?guardado=caja').search,'?saved=cashier');
 assert.equal(target('/plans?view=agreements').href,'https://lumina.test/plans?view=agreements');
});
test('conflicting legacy and canonical filters fail before selecting a business',()=>{
 for(const path of ['/content?empresa=one&company=two','/content?company=one&company=two','/content?vista=agenda&view=metrics'])assert.throws(()=>target(path),e=>e.status===400);
 assert.equal(target('/content?empresa=one&company=one&vista=agenda&view=calendar').search,'?company=one&view=calendar');
});
test('public QR slugs, provider routes and opaque tokens never undergo translation',()=>{
 for(const path of ['/join/registro?token=entrada%2Fplanes','/api/apple/v1/devices/registro/registrations/planes/entrar?passesUpdatedSince=123','/wallet-api/api/staff/members/registro?search=entrar','/loyalty-assets/planes.svg','/other/entrar'])assert.equal(target(path).pathname+target(path).search,path);
});
test('login is a GET page and an old bookmark opens its English equivalent',async t=>{
 const w=await portal(t),s=w.session();
 const page=await s.get('/login');assert.equal(page.status,200);assert.match(page.body,/action="\/login"/);assert.match(page.body,/name="document"/);assert.match(page.body,/autocomplete="current-password"/);assert.doesNotMatch(page.body,/action="\/entrar"/);
 const old=await s.get('/entrar');assert.equal(old.status,303);assert.equal(old.location,'/login');assert.equal(w.db.get('SELECT count(*) n FROM accounts').n,0);
 const login=await s.post('/login',{document:'1748225842',password:'wrong'});assert.equal(login.status,401);assert.doesNotMatch(login.body,/value="wrong"/);
});
test('legacy registration and login preserve account identity and opt-in service activation',async t=>{
 const w=await portal(t),s=w.session();
 assert.equal((await s.post('/registro',{company:'Registro compatible',category:'RESTAURANT',name:'Persona ficticia',document:'1748225842',ruc:'1748225842001',phone:'0991234567',password,consent:'yes'})).status,303);
 assert.equal(w.db.get('SELECT count(*) n FROM accounts').n,1);assert.equal(w.db.get("SELECT count(*) n FROM company_services WHERE status='ACTIVE'").n,0);
 const id=w.db.get('SELECT id FROM accounts').id;
 const other=w.session();assert.equal((await other.post('/entrar',{document:'1748225842',password})).status,303);assert.equal(w.db.get('SELECT id FROM accounts').id,id);
});
test('cached request forms keep CSRF, business ownership and their original payload',async t=>{
 const w=await portal(t),admin=await agency(w),a=await owner(w,'Solicitudes compatibles',1);
 const before=w.db.get('SELECT count(*) n FROM requests').n;
 assert.equal((await a.client.post('/solicitudes',{...request,_csrf:'wrong'})).status,403);assert.equal(w.db.get('SELECT count(*) n FROM requests').n,before);
 const response=await a.client.post('/solicitudes',request);assert.equal(response.status,303);assert.match(response.location,/^\/requests\//);
 const stored=w.db.get('SELECT * FROM requests');assert.equal(stored.company_id,a.id);assert.equal(stored.title,request.title);
 assert.equal((await admin.post('/solicitudes?empresa='+a.id,request)).status,403);assert.equal((await admin.post('/agencia/solicitudes?empresa='+a.id,request)).status,403);
 assert.equal(w.db.get('SELECT count(*) n FROM requests').n,before+1);
});
test('legacy deep links retain consultation scope without granting owner privileges',async t=>{
 const w=await portal(t),admin=await agency(w),a=await owner(w,'Consulta compatible',1),b=await owner(w,'Otro negocio',2);
 const old=await admin.get('/contenido?empresa='+a.id+'&vista=solicitudes');assert.equal(old.status,303);
 const page=await admin.get(old.location);assert.equal(page.status,200);assert.match(page.body,/Solo lectura/);assert.doesNotMatch(page.body,/form method="post"/);
 const ownTeam=await b.client.get('/team?company='+a.id);assert.equal(ownTeam.status,200);assert.match(ownTeam.body,/Otro negocio/);assert.doesNotMatch(ownTeam.body,/Consulta compatible/);
 assert.equal((await admin.get('/content?empresa='+a.id+'&company='+b.id)).status,400);
});
test('health probes and cached assets keep their response types across the route migration',async t=>{
 const w=await portal(t),s=w.session();
 for(const path of ['/salud','/salud/listo','/health','/health/ready']){const r=await s.get(path);assert.equal(r.status,200);assert.equal(JSON.parse(r.body).status,'UP');assert.equal(r.location,null);}
 const asset=await s.get('/assets/caja.js'),current=await s.get('/assets/cashier.js');assert.equal(asset.status,200);assert.equal(asset.body,current.body);assert.match(asset.headers.get('content-type'),/javascript/);
});
test('generated links and forms use English paths for agency owner and collaborator',async t=>{
 const fake=await fakeLoyalty(t),w=await portal(t,fake.origin,{platformToken:fake.platformToken}),admin=await agency(w),a=await owner(w,'Navegación en inglés',1),member=await colleague(w,a.client,{name:'Colaborador',document:'1712423381','SOCIAL.VIEW':'yes','SOCIAL.REQUEST':'yes'});
 const legacy=JSON.parse(readFileSync(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/legacy-routes.json',import.meta.url),'utf8'));
 for(const session of [admin,a.client,member.session])for(const path of ['/account','/content','/requests','/help',session===admin?'/teams':session===a.client?'/team':'/home',session===member.session?'/content?view=calendar':'/plans']){
  const selected=session===admin&&path==='/requests'?path+'?company='+a.id:path;
  const page=await session.get(selected);assert.equal(page.status,200,selected);
  for(const match of page.body.matchAll(/(?:href|action|src)="([^"#]+)"/g)){
   const raw=match[1].replaceAll('&amp;','&');if(!raw.startsWith('/'))continue;
   const url=new URL(raw,w.origin);assert.equal(canonicalPath(url.pathname),url.pathname,raw);
   for(const key of url.searchParams.keys())assert.ok(!Object.hasOwn(legacy.parameters,key),raw);
   for(const key of ['view','period','saved','section']){const value=url.searchParams.get(key);if(value)assert.ok(!Object.hasOwn(legacy.values,value),raw);}
  }
 }
});
test('legacy actions still require the original host and form origin',async t=>{
 const w=await portal(t),s=w.session();
 assert.equal((await s.post('/entrar',{document:'1748225842',password},{headers:{Origin:'https://untrusted.test'}})).status,403);
 const status=await new Promise((resolve,reject)=>{const req=httpRequest(w.origin+'/entrar',{headers:{Host:'untrusted.test'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();});assert.equal(status,400);
 assert.equal(w.db.get('SELECT count(*) n FROM accounts').n,0);
});

test('recursos compartidos · compresión, cambio de versión y revalidación sin almacenar el espacio privado', async t=>{
 const w=await portal(t), {client}=await owner(w,'Café de prueba','cache');
 const page=await client.get('/requests');
 assert.equal(page.headers.get('cache-control'),'no-store');
 assert.doesNotMatch(page.body,/src="\/assets\/(team|management-frame|packages|offers)\.js/);
 assert.match(page.body,/glass-pickers\.mjs\?v=[a-f0-9]{20}/);
 const guest=w.session(),register=await guest.get('/register'),login=await guest.get('/login');
 assert.match(register.body,/glass-pickers\.css\?v=[a-f0-9]{20}/);
 assert.doesNotMatch(register.body,/date-tools\.|report-period\./);
 assert.doesNotMatch(login.body,/glass-pickers\.|date-tools\.|report-period\./);
 const href=page.body.match(/href="(\/assets\/portal-base\.css\?v=[a-f0-9]{20})"/)?.[1];
 assert.ok(href);
 const raw=await client.get(href,{headers:{'Accept-Encoding':'identity'}});
 assert.equal(raw.status,200);
 assert.match(raw.headers.get('cache-control'),/public, max-age=31536000, immutable/);
 assert.equal(raw.headers.get('content-encoding'),null);
 assert.equal(raw.headers.get('set-cookie'),null);
 assert.ok(raw.body.length>10000);
 assert.ok(href.endsWith(raw.headers.get('etag').slice(3,-1)));
 const css=await Promise.all(['lumina','workspace','modules','experience','central'].map(async name=>(await client.get('/assets/'+name+'.css')).body));
 assert.equal(raw.body,css.join('\n'));
 for(const [parent,child] of [['workspace-tasks.mjs','quick-tasks.mjs'],['workspace-tasks.mjs','task-search.mjs'],
   ['date-tools.mjs','glass-pickers.mjs'],['quick-tasks.mjs','task-search.mjs'],['identity.js','identity-rules.mjs']]){
  const entry=await client.get('/assets/'+parent);
  const module=await client.get('/assets/'+child);
  const pinned=child+'?v='+module.headers.get('etag').slice(3,-1);
  assert.ok(entry.body.includes('./'+pinned),parent+' debe referenciar '+pinned);
  assert.match((await client.get('/assets/'+pinned)).headers.get('cache-control'),/immutable/);
 }
 for(const [accept,encoding] of [['gzip, br','br'],['br;q=0, gzip','gzip'],['br;q=0, gzip;q=0',null]]){
  const response=await w.session().get(href,{headers:{'Accept-Encoding':accept}});
  assert.equal(response.headers.get('vary'),'Accept-Encoding');
  assert.equal(response.headers.get('content-encoding'),encoding);
  assert.equal(response.body,raw.body);
  if(encoding)assert.ok(Number(response.headers.get('content-length'))<Buffer.byteLength(raw.body)/2);
 }
 // Measure the actual compressed responses of the shared shell, independent of
 // browser caches. A module page may add its own styles or functionality.
 const shared=['appearance.js','portal-base.css','practical.css','portal-workspace.css','appearance.css',
   'appearance-dark.css','liquid-glass.css','workspace-surfaces.css','liquid-workspace.css','lumina.js'];
 let sharedBytes=0;
 for(const key of shared){
  const url=page.body.match(/(?:src|href)="(\/assets\/[^"]+\?v=[a-f0-9]{20})"/g)
    .find(tag=>tag.includes('/'+key+'?'))?.split('"')[1];
  assert.ok(url,key);
  const file=await guest.get(url,{headers:{'Accept-Encoding':'br'}});
  assert.equal(file.status,200);
  assert.equal(file.headers.get('content-encoding'),'br');
  const bytes=Number(file.headers.get('content-length'));
  assert.ok(bytes>0,key);
  sharedBytes+=bytes;
 }
 assert.ok(sharedBytes<86*1024,'Apertura del portal · '+sharedBytes+' bytes');
 assert.equal((page.body.match(/<img [^>]*loading="lazy"[^>]*fetchpriority="low"/g)||[]).length,2);
 const plain=href.split('?')[0];
 for(const path of [plain,plain+'?v=old',href+'&ignored=1']){
  const previous=await client.get(path);
  assert.equal(previous.headers.get('cache-control'),'public, no-cache');
  const reuse=await client.get(path,{headers:{'If-None-Match':'"old", '+raw.headers.get('etag')}});
  assert.equal(reuse.status,304);assert.equal(reuse.body,'');
  assert.equal((await client.get(path,{headers:{'If-None-Match':'"old"'}})).status,200);
 }
 for(const path of ['/sw.js','/manifest.webmanifest','/offline','/login','/requests?area=SOCIAL','/home','/assets/not-a-file.css']){
  const r=await client.get(path,{headers:{'If-None-Match':'*'}});
  assert.notEqual(r.status,304,path);
  assert.equal(r.headers.get('cache-control'),'no-store',path);
  assert.equal(r.headers.get('etag'),null,path);
 }
});

test('Solicitudes y Agenda no esperan el saldo de Wallet, pero la consulta del dueño conserva su autorización',async t=>{
  const walletFolder=fileURLToPath(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url));
  const native=await fakeLoyalty(t,walletFolder);
  const w=await portal(t,native.origin,{platformToken:native.platformToken});
  const admin=await agency(w),{id,client}=await owner(w,'Taller del Parque','lazy-wallet');
  const reads=[];
  native.beforeRequest(({path})=>{if(path.endsWith('/account'))reads.push(path);});
  assert.ok(w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',id).loyalty_tenant);
  for(const path of ['/reports','/maps','/management','/management/activity','/content?view=reviews','/content?view=calendar','/content/recording','/plans?view=orders','/plans?view=agreements',
    '/requests','/requests/new','/calendar','/help','/plans/assistant','/plans?kind=once','/plans?kind=mix','/plans?pick=1-111-3','/plans/combine?pick=1-100-0','/plans/service?area=WEB&months=1']){
    const page=await client.get(path);
    assert.equal(page.status,200,path);assert.equal(page.headers.get('cache-control'),'no-store');
    assert.match(page.body,/data-wallet-status="DEFERRED"/,path);
    assert.ok(page.body.includes('data-wallet-company="'+id+'"'));
    assert.match(page.body,/href="\/plans\/wallet"[^>]*>Consultar Wallet/);
    if(path.startsWith('/plans?')&&!path.startsWith('/plans?view=')){
      assert.ok(page.body.includes('href="/plans#other-packages"'));
      assert.match(page.body,/data-rate-deck/);
      assert.doesNotMatch(page.body,/action="\/plans\/request"/);
    }
    assert.deepEqual(reads,[],path);
  }
  const result=await client.get('/plans/wallet/status');
  assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');
  const snapshot=JSON.parse(result.body);assert.equal(snapshot.companyId,id);
  assert.notEqual(snapshot.key,'DEFERRED');assert.equal(reads.length,1);
  for(const path of ['/plans','/plans/assistant','/bookings']){
    const page=await client.get(path);
    assert.match(page.body,/class="mobile-shortcuts"[^>]*>[\s\S]+href="\/services" aria-current="location"/,path);
  }
  const overview=(await client.get('/wallet')).body;
  assert.doesNotMatch(overview,/data-wallet-status="DEFERRED"|\/loyalty-assets\/jsqr\.js/);
  assert.match(overview,/script defer src="\/assets\/loyalty-context\.js[^"]*"[\s\S]*script defer src="\/loyalty-assets\/scanner\.js/);
  const sales=(await client.get('/wallet?section=sales')).body;
  assert.match(sales,/\/loyalty-assets\/scanner\.js/);
  assert.doesNotMatch(sales,/\/loyalty-assets\/(?:jsqr|commercial)\.js/);
  assert.doesNotMatch(overview,/\/loyalty-assets\/commercial\.js/);
  for(const tab of ['radar','walletHealth']){
    const report=await client.get('/wallet?section='+tab);
    assert.equal(report.status,200);
    assert.match(report.body,/rel="preload" as="script" href="\/loyalty-assets\/commercial\.js"/);
    assert.doesNotMatch(report.body,/<script[^>]+src="\/loyalty-assets\/commercial\.js"/);
  }
  // Exercise actual informational HTTP responses. Ordinary clients, API
  // requests and deferred screens still receive just the final response.
  async function navigation(path,cookie=client.cookie,mode='navigate'){
    const hints=[];
    await new Promise((done,reject)=>{
      const req=httpRequest(w.origin+path,{headers:{Cookie:cookie,'Sec-Fetch-Dest':'document','Sec-Fetch-Mode':mode}});
      req.on('information',info=>hints.push([info.statusCode,info.headers.link]));
      req.on('response',res=>{res.on('end',done);res.on('error',reject);res.resume();});
      req.on('error',reject);
      req.end();
    });
    return hints;
  }
  const hints=await navigation('/wallet');
  assert.equal(hints.length,1);
  assert.equal(hints[0][0],103);
  const files=hints[0][1].split(/,\s*/);
  assert.equal(new Set(files).size,9);
  const home=(await client.get('/home')).body;
  for(const entry of files){
    const match=/^<(\/assets\/[\w-]+\.(css|js)\?v=[a-f0-9]{20})>; rel=preload; as=(style|script)$/.exec(entry);
    assert.ok(match);
    assert.equal(match[3],match[2]==='js'?'script':'style');
    assert.ok(overview.includes('"'+match[1]+'"')&&home.includes('"'+match[1]+'"'));
  }
  assert.deepEqual(await navigation('/home'),hints);
  for(const path of ['/services/web','/services/brand','/services/maps','/wallet/benefits','/actions']){
    const before=reads.length;
    const current=await client.get(path);
    assert.equal(current.status,200,path);
    assert.equal(reads.length,before+1,path);
    if(path==='/actions')assert.match(current.body,/value="counter"/,path);
    else assert.match(current.body,/data-wallet-status=/,path);
    assert.doesNotMatch(current.body,/data-wallet-status="DEFERRED"/,path);
    assert.deepEqual(await navigation(path),hints);
    for(const entry of files)assert.ok(current.body.includes('"'+entry.slice(1,entry.indexOf('>'))+'"'),path);
  }
  assert.deepEqual(await navigation('/wallet',''),[]);
  assert.deepEqual(await navigation('/wallet',client.cookie,'cors'),[]);
  assert.deepEqual(await navigation('/plans/wallet/status'),[]);
  assert.deepEqual(await navigation('/requests'),[]);
  const decoder=await client.get('/loyalty-assets/jsqr.js');
  assert.equal(decoder.status,200);
  assert.match(decoder.headers.get('cache-control'),/private/);
  assert.ok(reads.length>=2);
  assert.equal((await admin.get('/plans/wallet/status')).status,403);
  assert.doesNotMatch((await admin.get('/requests')).body,/data-wallet-status="DEFERRED"/);
  // A slow Wallet account may not block the other owner shortcuts. The
  // limited response never supplies a way to manage passes or edit pins.
  const quick='/actions?view=quick',headers={Accept:'application/json'};
  const core={...headers,'X-Lumina-Tasks':'core'};
  const beforeQuick=reads.length;
  assert.equal((await client.get(quick,{headers:{...core,'X-Lumina-CSRF':'bad'}})).status,403);
  assert.equal((await client.get(quick+'&company='+id,{headers:core})).status,403);
  const early=await client.get(quick,{headers:core});
  assert.equal(early.status,200);
  assert.equal(early.headers.get('cache-control'),'no-store');
  const fast=JSON.parse(early.body);
  assert.ok(fast.partial&&!fast.canPin);
  assert.ok(fast.tasks.some(t=>t.key==='hours'));
  assert.ok(!fast.tasks.some(t=>t.group==='wallet'));
  assert.equal(reads.length,beforeQuick);
  const all=JSON.parse((await client.get(quick,{headers})).body);
  assert.ok(!all.partial&&all.canPin&&all.tasks.some(t=>t.key==='counter'));
  assert.equal(reads.length,beforeQuick+1);
  native.beforeRequest(({path})=>{
    if(!path.endsWith('/account'))return;
    reads.push(path);
    w.db.run("UPDATE company_services SET status='SETUP' WHERE company_id=? AND service='WALLET'",id);
  });
  const changed=JSON.parse((await client.get(quick,{headers})).body);
  assert.ok(!changed.tasks.some(t=>t.group==='wallet'));
  assert.equal(reads.length,beforeQuick+2);
  const inactive=JSON.parse((await client.get(quick,{headers})).body);
  assert.ok(inactive.canPin&&inactive.tasks.some(t=>t.key==='team')&&!inactive.tasks.some(t=>t.group==='wallet'));
  assert.equal(reads.length,beforeQuick+2);
  await client.post('/logout');
  assert.equal((await client.get('/plans/wallet/status')).status,401);
});
test('la aplicación anticipa solo módulos públicos versionados y conserva el orden de estilos',async t=>{
  const w=await portal(t),{client}=await owner(w,'Música y café','css-budget');
  const page=await client.get('/home');
  const files=['quick-tasks.mjs','task-search.mjs'];
  for(const file of files){
    const item=await client.get('/assets/'+file);
    assert.ok(page.body.includes('rel="modulepreload" href="/assets/'+file+'?v='+item.headers.get('etag').slice(3,-1)+'"'));
  }
  const parts=['deliveries','team','account','billing-workspace','welcome','lumina-2','alerts','workspace-4','inbox'];
  const css=await client.get('/assets/portal-tools.css');
  assert.equal(css.body,(await Promise.all(parts.map(async key=>(await client.get('/assets/'+key+'.css')).body))).join('\n'));
  const common=await client.get('/assets/portal-workspace.css');
  const shared=['account','lumina-2','alerts','workspace-4'];
  assert.equal(common.body,(await Promise.all(shared.map(async key=>(await client.get('/assets/'+key+'.css')).body))).join('\n'));
  assert.ok(common.body.length < css.body.length*.6);
  assert.match(common.body, /@media print\s*\{\s*\.signed-in \.site-header/);
  for (const [path,expected] of [
    ['/home',[]], ['/requests',['inbox']], ['/team',['team']], ['/billing',['billing-workspace']],
    ['/plans',[]], ['/account',[]], ['/services',['welcome']]
  ]) {
    const {status,body}=path==='/home'?page:await client.get(path);
    assert.equal(status,200,path);
    assert.doesNotMatch(body,/rel="stylesheet" href="\/assets\/(?:portal-tools|alerts|workspace-4)\.css/);
    const links=[...body.matchAll(/rel="stylesheet" href="\/assets\/([\w-]+)\.css\?v=[a-f0-9]+"/g)].map(m=>m[1]);
    const group=links.filter(name=>parts.includes(name)||name==='portal-workspace');
    assert.deepEqual(group,expected.filter(key=>key!=='inbox').concat('portal-workspace',expected.filter(key=>key==='inbox')),path);
    assert.ok(links.indexOf('appearance')>links.indexOf(group.at(-1)),path);
  }
});

test('avisos · una lectura opcional de Wallet queda limitada al dueño y a la sesión vigente',async t=>{
  const native=await fakeLoyalty(t),w=await portal(t,native.origin,{platformToken:native.platformToken});
  const admin=await agency(w),{client,id}=await owner(w,'Los Girasoles','one-status');
  const member=await colleague(w,client,{name:'Miembro',document:documentFor('wallet-notices'),'SOCIAL.VIEW':'yes'});
  const path='/notifications/summary?wallet=1',reads=[];
  native.beforeRequest(({path})=>{if(path.endsWith('/account'))reads.push(path);});
  assert.equal((await w.session().get(path)).status,401);
  assert.equal((await member.session.get(path)).status,403);
  assert.equal((await admin.get(path)).status,403);
  assert.equal((await client.get(path,{headers:{'X-Lumina-CSRF':'previous'}})).status,403);
  assert.equal((await client.get(path+'&company='+id)).status,403);
  assert.equal((await client.get(path+'&wallet=1')).status,400);
  assert.equal(reads.length,0);
  const status=await client.get(path);
  assert.equal(status.status,200);
  assert.equal(status.headers.get('cache-control'),'no-store');
  assert.equal(reads.length,1);
  const data=JSON.parse(status.body);
  assert.equal(data.partial,false);
  assert.equal(data.wallet.companyId,id);
  assert.deepEqual(data.wallet,JSON.parse((await client.get('/plans/wallet/status')).body));
  assert.doesNotMatch(status.body,/invoices|transferUpdates|platformToken|sealed_token|loyalty_tenant/);
  assert.equal('wallet' in JSON.parse((await client.get('/notifications/summary')).body),false);
  native.unavailable(true);
  const degraded=JSON.parse((await client.get(path)).body);
  assert.equal(degraded.partial,true);
  assert.equal(degraded.wallet.companyId,id);
  native.unavailable(false);
  native.beforeRequest(({path})=>{
    if(path.endsWith('/account'))w.db.run('UPDATE accounts SET revision=revision+1 WHERE company_id=?',id);
  });
  assert.equal((await client.get(path)).status,403);
});

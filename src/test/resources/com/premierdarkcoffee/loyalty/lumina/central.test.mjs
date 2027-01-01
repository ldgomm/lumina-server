import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { agency, colleague, owner, portal, acceptedContract } from './helpers.mjs';
import { fakeLoyalty } from './loyalty-fixture.mjs';
import { localDay, uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
import { walletSections } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/wallet/access-policy.mjs';
const data={catalog_version:'SIMPLE',name:'Contenido y fidelización',term:'MONTHLY',price_type:'FIXED',price:'100.25',VIDEO:'2',WALLET:'1',wallet_gift:'yes',confirm_offer:'yes',description:'Dos videos y configuración de fidelización.'};
async function setup(t,configuration={},activeTrial=true){const l=await fakeLoyalty(t,null,configuration),w=await portal(t,l.origin,{platformToken:l.platformToken}),admin=await agency(w),a=await owner(w,'Negocio central','1',{},{activeTrial});return {...w,...a,admin,l};}
const provider=(path,id)=>'/agency'+path+'?company='+id;
async function api(w,actor,path,method='GET',body,headers={}){const r=await fetch(w.origin+path,{method,headers:{Cookie:actor.cookie,Origin:w.origin,'X-Lumina-CSRF':actor.csrf,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});return {status:r.status,body:await r.text()};}

test('editor publica por áreas con ocho servicios claros y no mezcla los antiguos veintidós tipos',async t=>{
 const w=await setup(t),p=await w.admin.get('/plans/new');assert.equal(p.status,200);
 assert.equal([...p.body.matchAll(/data-offer-tab=/g)].length,5);assert.equal([...p.body.matchAll(/data-offer-item /g)].length,8);
 assert.doesNotMatch(p.body,/name="individual_service"|value="REEL"|value="MAPS_RESPONSES"|value="STORY"/);assert.match(p.body,/1\. Servicios/);assert.match(p.body,/3\. Revisión/);assert.match(p.body,/name="confirm_offer"/);
 assert.match((await w.admin.get('/plans')).body,/Crear oferta/);assert.doesNotMatch((await w.admin.get('/plans')).body,/name="individual_service"|name="VIDEO"/);
 assert.equal((await w.client.get('/plans/new')).status,403);assert.equal((await w.admin.get('/plans/new?company='+w.id)).status,403);
});

test('oferta nueva conserva cantidades y precio exacto, con Wallet de cortesía y sin alta adicional',async t=>{
 const w=await setup(t),tenant=w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant,registrations=w.l.registrations.size;
 assert.equal((await w.admin.post('/plans',data)).status,303);const p=w.db.get('SELECT * FROM plans');assert.equal(p.price_minor,10025);assert.equal(p.wallet,'GIFT');
 assert.deepEqual(w.db.all('SELECT service,quantity FROM plan_items ORDER BY service').map(r=>({...r})),[{service:'VIDEO',quantity:2},{service:'WALLET',quantity:1}]);
 const catalog=await w.client.get('/plans');assert.match(catalog.body,/100[,.]25/);assert.match(catalog.body,/<strong>2<\/strong> Video/);assert.match(catalog.body,/sin recargo|activar Wallet gratis/);assert.equal(w.l.registrations.size,registrations);assert.equal(w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant,tenant);
});

test('publicación exige revisión y valida selección, cortesía, cantidad, modalidad y precio en el servidor',async t=>{
 const w=await setup(t);
 for(const change of [{confirm_offer:''},{VIDEO:'0',WALLET:'0'},{price:''},{price:'NaN'},{REEL:'1'},{WALLET:'2'},{VIDEO:'0'},{IDENTITY:'1'},{VIDEO:'101'}])assert.equal((await w.admin.post('/plans',{...data,...change})).status,400,JSON.stringify(change));
 assert.equal(w.db.get('SELECT count(*) n FROM plans').n,0);
 const invalid=await w.admin.post('/plans',{...data,name:'<img src=x>',price:'bad'});assert.match(invalid.body,/Conservamos tu borrador/);assert.match(invalid.body,/&lt;img src=x&gt;/);assert.match(invalid.body,/name="VIDEO"[^>]*value="2"/);assert.doesNotMatch(invalid.body,/<img src=x>/);
});

test('cotización pendiente y precio cero son distintos, y una nueva tarifa no cambia la anterior',async t=>{
 const w=await setup(t);await w.admin.post('/plans',{...data,name:'A medida',price_type:'QUOTE',price:'999'});await w.admin.post('/plans',{...data,name:'Cortesía confirmada',price:'0'});
 const rows=w.db.all('SELECT name,price_minor FROM plans ORDER BY name');assert.equal(rows[0].price_minor,null);assert.equal(rows[1].price_minor,0);
 const before=w.db.all('SELECT * FROM plans');await w.admin.post('/plans',{...data,name:'Tarifa nueva',price:'125'});assert.deepEqual(w.db.all('SELECT * FROM plans WHERE name<>?', 'Tarifa nueva'),before);
});

test('Wallet del dueño solo ofrece herramientas de fidelización y los enlaces anteriores regresan a Lúmina',async t=>{
 const w=await setup(t),body=(await w.client.get('/wallet')).body;assert.match(body,/lumina-wallet-owner" content="yes"/);assert.doesNotMatch(body,/lumina-wallet-sections" content="null"/);
 const sections=walletSections({kind:'OWNER'});for(const key of ['account','reports','operations','team','business','branches','administration','activity'])assert.ok(!sections.includes(key));for(const key of ['sales','customers','radar','programs','rewards','events','design','qr'])assert.ok(sections.includes(key));
 for(const [from,to] of [['account','/plans?view=agreements'],['reports','/management/reports'],['team','/team'],['operations','/management/operations'],['administration','/management']])assert.equal((await w.client.get('/wallet/management?section='+from)).location,to);
 assert.equal((await w.client.get('/wallet/management?section=unknown')).status,403);
});

test('administración central usa la misma sesión, tiene navegación común y prohíbe la suplantación de agencia',async t=>{
 const w=await setup(t);await w.client.get('/wallet');const before=w.db.all('SELECT * FROM wallet_access');
 assert.match((await w.client.get('/management')).body,/Equipos y roles/);
 for(const slug of ['business','branches','activity','operations','history','reports']){const r=await w.client.get('/management/'+slug);assert.equal(r.status,200);assert.match(r.body,/lumina-sidebar-nav/);assert.match(r.body,/data-management-frame/);assert.equal((await w.admin.get('/management/'+slug+'?company='+w.id)).status,403);}
 const doc=await w.client.get('/management/view?section=branches');assert.equal(doc.status,200);assert.match(doc.body,/lumina-management/);assert.equal(doc.headers.get('x-frame-options'),'SAMEORIGIN');assert.match(doc.headers.get('content-security-policy'),/frame-ancestors 'self'/);assert.match(doc.body,/management-launch.js/);
 const styles=[...doc.body.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match=>match[1]);
 const themes=['/assets/appearance.css','/assets/appearance-dark.css','/assets/liquid-glass.css','/assets/workspace-surfaces.css'];
 const paths=styles.map(href=>href.split('?')[0]);
 assert.deepEqual(paths.slice(-4),themes);
 for(const path of ['/assets/central.css',...themes]){
  const links=styles.filter((_,index)=>paths[index]===path);
  assert.equal(links.length,1,path);
  const file=await w.client.get(links[0],{headers:{'Accept-Encoding':'identity'}});
  assert.equal(file.status,200,path);
  assert.match(file.headers.get('content-type'),/^text\/css/);
  assert.match(file.headers.get('cache-control'),/immutable/);
  const version=createHash('sha256').update(file.body).digest('hex').slice(0,20);
  assert.equal(links[0],path+'?v='+version);
 }
 assert.equal((await w.client.get('/management/view?section=team')).status,404);assert.deepEqual(w.db.all('SELECT * FROM wallet_access'),before);
});

test('API de Wallet rechaza gestión común y contratación; API central conserva autoridad y no emite credenciales',async t=>{
 const w=await setup(t);await w.client.get('/wallet');
 for(const path of ['account','operations','metrics','business-profile','branch-directory','activity','administration'])assert.equal((await api(w,w.client,'/wallet-api/api/staff/'+path)).status,403,path);
 assert.equal((await api(w,w.client,'/management-api/api/staff/metrics')).status,200);
 for(const prefix of ['/management-api','/wallet-api'])for(const [method,path,payload] of [['POST','/api/staff/credentials',{}],['PUT','/api/platform/tenants/'+w.l.business.id+'/membership',{}],['POST','/api/staff/team/'+uuid()+'/actions',{}]])assert.equal((await api(w,w.client,prefix+path,method,payload)).status,403);
 const correction='/api/staff/activity/'+uuid()+'/correction';
 for(const suffix of ['', '/preview']){
   assert.equal((await api(w,w.client,'/management-api'+correction+suffix,'POST',{}, {'Idempotency-Key':uuid()})).status,200);
   assert.equal((await api(w,w.client,'/wallet-api'+correction+suffix,'POST',{})).status,403);
   assert.equal((await api(w,w.admin,'/management-api'+correction+suffix,'POST',{})).status,403);
 }
 const foreign=await owner(w,'Negocio ajeno','2');assert.equal((await api(w,w.client,'/management-api/api/staff/metrics','GET',undefined,{'X-Lumina-Company':foreign.id})).status,403);
 assert.equal((await api(w,w.admin,'/management-api/api/staff/metrics')).status,403);
});

test('el alta de sucursal espera al calendario confirmado de ese negocio antes de llegar a Wallet',async t=>{
 const w=await setup(t);await w.client.get('/wallet');
 const route='/management-api/api/staff/branch-directory', payload={name:'Sucursal norte',code:'NORTE'};
 const changes=()=>w.l.calls.filter(c=>c.path==='/api/staff/branch-directory'&&c.method==='POST').length;
 const pending=()=>w.db.get('SELECT revision>sent AS pending FROM wallet_calendar_sync WHERE company_id=?',w.id).pending;
 w.db.run('INSERT INTO wallet_calendar_sync(company_id) VALUES(?) ON CONFLICT(company_id) DO UPDATE SET revision=revision+1',w.id);
 w.l.registrationUnavailable(true);
 const blocked=await api(w,w.client,route,'POST',payload);
 assert.equal(blocked.status,503);assert.match(blocked.body,/actualizando el plan/);
 assert.equal(changes(),0);assert.equal(pending(),1);
 w.l.registrationUnavailable(false);
 const reviewed=await api(w,w.client,route);assert.equal(reviewed.status,200);assert.equal(pending(),0);assert.equal(changes(),0);
 assert.equal((await api(w,w.client,route,'POST',payload)).status,201);
 assert.equal(changes(),1);
});

test('el alta suma al corte solo el cargo de Wallet confirmado para las sucursales del negocio',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-01-22T17:00:00Z')});
 const offer={hash:'alta-enero',inBase:false,amountMinor:161,from:'2027-01-22',through:'2027-01-31',cut:'2027-02-01',months:1,branchesAfter:2,renewalMinor:1000};
 const forecast={cut:offer.cut,due:'2027-02-15',branches:1,lines:[{walletMinor:500,otherMinor:3000}]};
 let reads=0,quoted=offer,revision=0;
 const w=await setup(t,{branchOffer:()=>quoted,outlook:()=>{reads++;return {...forecast,revision};}},false);
 const route='/management-api/api/staff/branch-directory';
 const get=async suffix=>{const r=await api(w,w.client,route+suffix);assert.equal(r.status,200,r.body);return JSON.parse(r.body);};
 const startingReads=reads;assert.ok((await get('?q=Centro')).items);assert.equal(reads,startingReads);
 const tenant=w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',w.id).loyalty_tenant;
 revision=w.db.get('SELECT revision FROM wallet_calendar_sync WHERE company_id=?',w.id)?.revision??0;
 const originalBranches=w.l.branches.get(tenant).length,schedules=()=>w.db.all('SELECT * FROM wallet_schedules');
 const originalSchedules=schedules();
 for(let i=0;i<2;i++){
   const preview=await get('?opening=1');assert.equal(preview.business.id,tenant);assert.deepEqual(preview.branchOffer,offer);
   assert.deepEqual(preview.opening,{cut:'2027-02-01',beforeMinor:500,afterMinor:661});assert.equal(preview.items,undefined);
 }
 assert.equal(reads,startingReads+2);
 forecast.branches=2;assert.deepEqual((await get('?opening=1')).opening,{estimatePending:true});forecast.branches=1;
 revision++;assert.deepEqual((await get('?opening=1')).opening,{estimatePending:true});revision--;
 forecast.lines=[{otherMinor:1000}];const incomplete=await get('?opening=1');
 assert.deepEqual(incomplete.opening,{estimatePending:true});assert.equal(incomplete.branchOffer.hash,offer.hash);
 forecast.lines=[];quoted={...offer,months:12,amountMinor:1180,renewalMinor:10000};
 assert.deepEqual((await get('?opening=1')).opening,{cut:offer.cut,beforeMinor:0,afterMinor:1180});
 const beforeIncluded=reads;
 for(const quote of [{...offer,inBase:true},{...offer,kind:'AFTER_TRIAL'}]){
   quoted=quote;const result=await get('?opening=1');assert.deepEqual(result.opening,{});assert.deepEqual(result.branchOffer,quote);
 }
 quoted={...offer,cut:'2027-03-01'};
 assert.deepEqual((await get('?opening=1')).opening,{estimatePending:true});assert.equal(reads,beforeIncluded);
 w.l.beforeRequest(({path})=>{
   if(path!=='/api/staff/branch-directory')return;
   w.l.beforeRequest(null);
   w.db.run('INSERT INTO wallet_calendar_sync(company_id) VALUES(?) ON CONFLICT(company_id) DO UPDATE SET revision=revision+1',w.id);
 });
 const changed=await api(w,w.client,route+'?opening=1');assert.equal(changed.status,409);assert.match(changed.body,/plan de Wallet cambió/);
 assert.deepEqual(schedules(),originalSchedules);assert.equal(w.l.branches.get(tenant).length,originalBranches);
 assert.equal(w.l.calls.filter(c=>c.path==='/api/staff/branch-directory' && c.method==='POST').length,0);
});

test('una sucursal comparte la fecha final de la prueba del negocio incluso al cruzar medianoche en Ecuador',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-02-11T04:59:59Z')});
 const w=await setup(t,{},false);w.db.run("INSERT INTO wallet_trials(company_id,started_on,ends_before) VALUES(?,'2027-01-10','2027-02-11')",w.id);
 const route='/management-api/api/staff/branch-directory?opening=1';
 const get=async()=>{const r=await api(w,w.client,route);assert.equal(r.status,200,r.body);return JSON.parse(r.body);};
 const before=await get();assert.equal(before.branchOffer,null);assert.deepEqual(before.opening,{trialThrough:'2027-02-10'});
 assert.match((await w.client.get('/management/branches')).body,/href="\/plans\/wallet"[^>]*>Ver mi suscripción de Wallet/);
 assert.match((await w.client.get('/plans/wallet')).body,/href="\/management\/branches"[^>]*>Gestionar mis sucursales/);
 t.mock.timers.setTime(Date.parse('2027-02-11T05:00:00Z'));assert.deepEqual((await get()).opening,{});
 assert.equal(w.db.get('SELECT COUNT(*) AS n FROM wallet_trials WHERE company_id=?',w.id).n,1);
});

test('solo el dueño del negocio puede consultar el precio de apertura de sus sucursales',async t=>{
 const w=await setup(t),other=await owner(w,'Otro local','2'),staff=await colleague(w,w.client,{name:'Informes',document:'1749844500','WALLET.VIEW':'yes','WALLET_REPORTS.VIEW':'yes'});
 const route='/management-api/api/staff/branch-directory?opening=1',start=w.l.calls.length;
 assert.equal((await api(w,w.admin,route)).status,403);
 assert.equal((await api(w,staff.session,route)).status,403);
 assert.equal((await api(w,w.client,route,'GET',undefined,{'X-Lumina-Company':other.id})).status,403);
 assert.equal(w.l.calls.length,start);
 const own=await api(w,other.client,route);assert.equal(own.status,200);
 assert.equal(JSON.parse(own.body).business.id,w.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',other.id).loyalty_tenant);
});

test('permisos de informes se aplican desde Lúmina sin exponer cargos, equipo ni datos de otros negocios',async t=>{
 const w=await setup(t),a=await colleague(w,w.client,{name:'Análisis',document:'1749844500','WALLET.VIEW':'yes','WALLET_REPORTS.VIEW':'yes'});
 assert.equal((await a.session.get('/management/reports')).status,200);assert.equal((await a.session.get('/management')).status,403);assert.equal((await a.session.get('/management/view?section=reports')).status,403);
 for(const suffix of ['', '/preview'])assert.equal((await api(w,a.session,'/management-api/api/staff/activity/'+uuid()+'/correction'+suffix,'POST',{})).status,403);
 const cost='/management-api/api/staff/promotion-estimates',report='/management-api/api/staff/promotion-performance';
 const absent='/management-api/api/staff/promotion-absences';
 const settings={expectedRevision:0,marginBps:3500,rewards:[]};
 assert.equal((await api(w,w.client,absent+'?group=POINTS&days=7')).status,200);
 assert.equal((await api(w,w.client,report)).status,200);
 assert.equal((await api(w,w.client,cost,'PUT',settings,{'Idempotency-Key':uuid()})).status,200);
 const prior=w.l.calls.length;
 for(const actor of [w.admin,a.session]){
   assert.equal((await api(w,actor,report)).status,403);
   assert.equal((await api(w,actor,absent)).status,403);
   assert.equal((await api(w,actor,cost,'PUT',settings)).status,403);
 }
 assert.equal((await api(w,w.client,report.replace('/management-api/','/wallet-api/'))).status,403);
 assert.equal((await api(w,w.client,absent.replace('/management-api/','/wallet-api/'))).status,403);
 assert.equal((await api(w,w.client,cost.replace('/management-api/','/wallet-api/'),'PUT',settings)).status,403);
 assert.equal(w.l.calls.length,prior);
 const before=w.l.calls.length;for(const path of ['account','operations','team','business-profile','branch-directory'])assert.equal((await api(w,a.session,'/management-api/api/staff/'+path)).status,403);assert.equal(w.l.calls.length,before);
 w.db.run('DELETE FROM grants WHERE account_id=? AND scope=?',a.id,'WALLET_REPORTS');assert.equal((await a.session.get('/management/reports')).status,403);assert.equal((await api(w,a.session,'/management-api/api/staff/metrics')).status,403);
});

test('escrituras de gestión exigen origen y CSRF, las lecturas también revalidan sesión',async t=>{
 const w=await setup(t);await w.client.get('/wallet');const before=w.l.calls.length;
 assert.equal((await api(w,w.client,'/management-api/api/staff/business-profile','PUT',{}, {'X-Lumina-CSRF':'wrong'})).status,403);
 assert.equal((await api(w,w.client,'/management-api/api/staff/business-profile','PUT',{}, {Origin:'https://foreign.test'})).status,403);assert.equal(w.l.calls.length,before);
 const cookie=w.client.cookie;await w.client.post('/logout');const r=await fetch(w.origin+'/management-api/api/staff/metrics',{headers:{Cookie:cookie}});assert.equal(r.status,401);
});

test('no hay activación alternativa sin aceptación; la propuesta conjunta activa una vez y conserva Wallet',async t=>{
 const w=await setup(t);await w.admin.post(provider('/businesses/verify',w.id));await w.admin.post('/plans',data);const plan=w.db.get('SELECT id FROM plans').id;
 assert.equal((await w.admin.post(provider('/plans/activate',w.id),{plan,startsOn:localDay()})).status,410);assert.equal(w.db.get('SELECT count(*) n FROM contracts').n,0);
 await w.client.get('/wallet');const before=w.db.all('SELECT * FROM wallet_access');const contract=await acceptedContract(w,w.admin,w.client,w.id,plan);assert.equal(contract.agreed_minor,10025);
 const order=w.db.get('SELECT * FROM package_orders');assert.equal((await w.admin.post(provider('/plans/orders/'+order.id+'/activate',w.id),{revision:String(order.revision)})).status,303);assert.equal(w.db.get('SELECT count(*) n FROM contracts').n,1);
 assert.deepEqual(w.db.all('SELECT * FROM wallet_access'),before);
});

test('cancelar un servicio no revoca Wallet ni los demás contratos y el historial no vende otro plan',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2027-01-22T16:00:00Z')});
 const w=await setup(t,{},false);await w.admin.post(provider('/businesses/verify',w.id));await w.admin.post('/plans',data);const plan=w.db.get('SELECT id FROM plans').id;
 const a=await acceptedContract(w,w.admin,w.client,w.id,plan);await w.admin.post('/plans',{name:'Solo fotos adicionales',term:'MONTHLY',price:'20',PHOTO:'1',wallet:'NONE'});const content=w.db.get("SELECT id FROM plans WHERE name='Solo fotos adicionales'").id,b=await acceptedContract(w,w.admin,w.client,w.id,content);await w.client.get('/wallet');const before=w.db.all('SELECT * FROM wallet_access');
 assert.equal((await w.admin.post(provider('/plans/cancel',w.id),{contract:a.id,reason:'Cancelación acordada para la prueba.'})).status,303);assert.equal(w.db.get('SELECT ends_before FROM wallet_schedules WHERE id=?',a.id).ends_before,a.ends_before);assert.equal(w.db.get('SELECT cancelled_at FROM contracts WHERE id=?',b.id).cancelled_at,null);
 assert.equal((await w.client.get('/wallet')).status,200);assert.deepEqual(w.db.all('SELECT * FROM wallet_access'),before);const page=await w.client.get('/management/history');assert.match(page.body,/acuerdos anteriores de Wallet/);assert.match(page.body,/Toda contratación nueva/);assert.doesNotMatch(page.body,/membership.*form|name="price"/);
});

test('la portada usa el símbolo WebP y el acceso, Lúmina, Contenido y Wallet conservan el PNG', async t => {
  const w = await setup(t);
  const assets = new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/', import.meta.url);
  for (const [name, mime] of [
    ['lumina-logo.png', 'image/png'],
    ['lumina-symbol.png', 'image/png'],
    ['lumina-symbol-small.webp', 'image/webp'],
  ]) {
    const response = await fetch(w.origin + '/assets/' + name);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('content-type'), mime, name);
    const served = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
    const original = createHash('sha256').update(readFileSync(new URL(name, assets))).digest('hex');
    assert.equal(served, original, name);
  }

  const guest = w.session();
  for (const session of [guest, w.client]) {
    const page = await session.get('/');
    assert.equal(page.status, 200);
    assert.match(page.body, /<img\b[^>]*\bsrc="\/assets\/lumina-symbol-small\.webp"/);
  }
  for (const [session, path] of [[guest, '/login'], [w.client, '/home'], [w.client, '/content'], [w.client, '/wallet']]) {
    const page = await session.get(path);
    assert.equal(page.status, 200, path);
    assert.match(page.body, /<img\b[^>]*\bsrc="\/assets\/lumina-symbol\.png"/, path);
    assert.match(page.body, /<select aria-label="Apariencia">/, path);
    assert.match(page.body, /<link[^>]*appearance-dark\.css[^>]*data-dark-palette/, path);
  }
});

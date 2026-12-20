import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agency,owner,colleague,portal,teamRevision } from './helpers.mjs';
import { fakeLoyalty } from './loyalty-fixture.mjs';
import { uuid } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
async function setup(t,grants={},webFolder=null){
 const native=await fakeLoyalty(t,webFolder),world=await portal(t,native.origin,{platformToken:native.platformToken}),admin=await agency(world),business=await owner(world,'Caja propia','8');
 const person=await colleague(world,business.client,{name:'Operador',document:'1759607508',...grants});
 const tenant=world.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',business.id).loyalty_tenant,branch=native.branches.get(tenant)[0].id;
 const assign=data=>business.client.post('/team/'+person.id+'/cashier/save',{revision:teamRevision(world,person.id),branch,...data});
 return {...world,native,admin,business,person,branch,assign};
}
test('Wallet comprime sólo recursos autorizados y vuelve a comprobar el servicio antes de responder 304',async t=>{
 const folder=fileURLToPath(new URL('../../../../../../main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url));
 const w=await setup(t,{},folder),client=w.business.client,path='/loyalty-assets/style.css';
 const page=await client.get('/wallet');
 assert.equal(page.status,200);
 assert.match(page.body,/href="\/assets\/loyalty-workspace\.css\?v=[\da-f]{20}"/);
 assert.match(page.body,/src="\/assets\/loyalty-launch\.js\?v=[\da-f]{20}"/);
 assert.equal(page.headers.get('cache-control'),'no-store');
 const original=await client.get(path,{headers:{'Accept-Encoding':'identity'}});
 assert.equal(original.status,200);
 assert.equal(original.headers.get('cache-control'),'private, no-cache, must-revalidate');
 assert.equal(original.headers.get('vary'),'Cookie, Accept-Encoding');
 const tag=original.headers.get('etag'),headers={'If-None-Match':tag};
 assert.match(tag,/^W\/"[0-9a-f]{20}"$/);
 for(const format of ['gzip','br']){
  const encoded=await client.get(path,{headers:{'Accept-Encoding':format}});
  assert.equal(encoded.status,200);assert.equal(encoded.body,original.body);
  assert.equal(encoded.headers.get('content-encoding'),format);
  assert.equal(encoded.headers.get('etag'),tag);
  assert.ok(+encoded.headers.get('content-length')<Buffer.byteLength(original.body)/2);
 }
 const hit=await client.get(path,{headers});
 assert.equal(hit.status,304);assert.equal(hit.body,'');
 assert.equal(hit.headers.get('cache-control'),original.headers.get('cache-control'));
 assert.equal((await w.admin.get(path,{headers})).status,403);
 assert.equal((await w.session().get(path,{headers})).location,'/login');
 assert.equal((await w.person.session.get(path,{headers})).status,403);
 assert.equal((await client.get('/loyalty-assets/other.js',{headers})).status,404);
 w.native.unavailable(true);
 assert.equal((await client.get(path,{headers})).status,503);
 w.native.unavailable(false);
 w.native.beforeRequest(({path})=>{
  if(path==='/style.css')w.db.run("UPDATE company_services SET status='SETUP' WHERE company_id=? AND service='WALLET'",w.business.id);
 });
 const denied=await client.get(path,{headers});
 assert.equal(denied.status,409);assert.equal(denied.headers.get('etag'),null);
 assert.equal(denied.headers.get('cache-control'),'no-store');
});

test('Caja reemplaza los archivos cambiados y rechaza incluso una revalidación si el permiso cambia durante la descarga',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'lumina-caja-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const body=n=>'/* '+String(n).repeat(800)+' */',file=join(dir,'app.js');
 writeFileSync(file,body(1));
 const w=await setup(t,{},dir),client=w.person.session,path='/cashier-assets/app.js';
 assert.equal((await w.assign({purchases:'yes'})).status,303);
 const page=await client.get('/cashier');
 assert.equal(page.status,200);assert.match(page.body,/src="\/assets\/cashier\.js\?v=[\da-f]{20}"/);
 assert.equal(page.headers.get('cache-control'),'no-store');
 const first=await client.get(path);
 assert.equal(first.status,200);assert.equal(first.body,body(1));
 const headers={'If-None-Match':first.headers.get('etag')};
 assert.equal((await client.get(path,{headers})).status,304);
 writeFileSync(file,body(2));
 const newFile=await client.get(path,{headers});
 assert.equal(newFile.status,200);assert.equal(newFile.body,body(2));
 assert.notEqual(newFile.headers.get('etag'),headers['If-None-Match']);
 headers['If-None-Match']=newFile.headers.get('etag');
 w.native.beforeRequest(({path})=>{
  if(path==='/app.js')w.db.run("UPDATE cash_grants SET status='REVOKING' WHERE account_id=?",w.person.id);
 });
 const denied=await client.get(path,{headers});
 assert.equal(denied.status,403);assert.equal(denied.headers.get('cache-control'),'no-store');
 assert.equal(denied.headers.get('etag'),null);assert.doesNotMatch(denied.body,/22222222/);
});
test('Wallet es la entrada única de un cajero sin permisos de servicios y conserva el módulo visual',async t=>{
 const w=await setup(t);assert.equal((await w.assign({purchases:'yes',rewards:'yes'})).status,303);
 const home=await w.person.session.get('/home');assert.match(home.body,/href="\/wallet"/);assert.doesNotMatch(home.body,/Loyalty · Caja/);
 const wallet=await w.person.session.get('/wallet');assert.equal(wallet.status,303);assert.equal(wallet.location,'/cashier');
 const cash=await w.person.session.get('/cashier');assert.equal(cash.status,200);assert.match(cash.body,/lumina-loyalty lumina-cashier/);assert.match(cash.body,/loyalty-workspace.css/);assert.match(cash.body,/practical.css/);assert.match(cash.body,/id="workspace-nav"/);assert.doesNotMatch(cash.body,/Volver a Lúmina/);assert.doesNotMatch(cash.body,/wallet-campaigns\.js|wallet-season\.js|Viernes Negro/i);
 assert.doesNotMatch(cash.body,/name="credential"|name="password"|Tus servicios de Wallet/);
 assert.equal(w.db.get('SELECT COUNT(*) AS n FROM wallet_access WHERE account_id=?',w.person.id).n,0);
});
test('acceso mixto abre Caja primero y conserva sólo las áreas expresamente asignadas',async t=>{
 const w=await setup(t,{'WALLET.VIEW':'yes','WALLET_DESIGN.VIEW':'yes'});await w.assign({purchases:'yes'});
 assert.equal((await w.person.session.get('/wallet')).location,'/cashier');
 const design=await w.person.session.get('/wallet?section=design');assert.equal(design.status,200);assert.match(design.body,/lumina-wallet-cash" content="yes"/);assert.match(design.body,/lumina-wallet-editable" content="\[\]"/);
 assert.equal((await w.person.session.get('/wallet?section=programs')).status,403);
 assert.equal((await w.person.session.post('/wallet-api/api/staff/programs',{}, {json:true})).status,403);
 const dashboard=JSON.parse((await w.person.session.get('/api/staff/dashboard')).body);assert.equal(dashboard.role,'CASHIER');assert.equal(dashboard.permissions.rewards,false);
});
test('consultar Wallet no concede compras o canjes ni crea credenciales al abrir la página',async t=>{
 const w=await setup(t,{'WALLET.VIEW':'yes'}),before=w.native.staff.size;
 const r=await w.person.session.get('/wallet');assert.equal(r.status,200);assert.match(r.body,/Falta asignarte compras o canjes/);assert.match(r.body,/Wallet → Atención en Caja/);
 assert.equal((await w.person.session.get('/cashier')).status,403);assert.equal((await w.person.session.get('/api/staff/dashboard')).status,403);
 assert.equal(w.native.staff.size,before);assert.equal(w.db.get('SELECT COUNT(*) AS n FROM cash_grants').n,0);
});
test('el dueño ve la asignación de Caja antes de otros servicios; no se seleccionan operaciones sin su decisión',async t=>{
 const w=await setup(t),r=await w.business.client.get('/team/'+w.person.id);assert.equal(r.status,200);
 assert.ok(r.body.indexOf('data-module="WALLET"')<r.body.indexOf('data-module="SOCIAL"'));assert.match(r.body,/Guardar acceso/);assert.match(r.body,/<option value="OFF" selected>/);assert.equal((r.body.match(/data-module="WALLET"/g)||[]).length,1);
 assert.doesNotMatch(r.body,/name="(?:purchases|rewards)"[^>]*checked/);
 assert.equal((await w.admin.get('/team/'+w.person.id)).status,403);assert.equal((await w.person.session.get('/team/'+w.person.id)).status,403);
});
test('un cajero registra compras y canjea con su sucursal, CSRF e idempotencia sin acceder a diseño',async t=>{
 const w=await setup(t);await w.assign({purchases:'yes',rewards:'yes'});
 const data={branchId:w.branch,memberId:uuid(),amountMinor:2000,receipt:'TEST-ONLY',currency:'USD'};
 assert.equal((await w.person.session.post('/api/staff/members/lookup',{cardCode:'fake'}, {json:true})).status,200);
 assert.equal((await w.person.session.post('/api/staff/purchases/quote',data,{json:true})).status,200);
 for(const path of ['/api/staff/purchases','/api/staff/counter-redemptions']){
  const key=uuid();assert.equal((await w.person.session.post(path,data,{json:true,headers:{'Idempotency-Key':key}})).status,200);assert.equal(w.native.calls.at(-1).key,key);
  assert.equal((await w.person.session.post(path,{...data,branchId:uuid()},{json:true})).status,403);
  assert.equal((await w.person.session.post(path,data,{json:true,headers:{'X-Lumina-CSRF':'stale'}})).status,403);
 }
 assert.equal((await w.person.session.post('/api/staff/programs',{}, {json:true})).status,404);assert.equal((await w.person.session.get('/wallet-api/api/staff/dashboard')).status,403);
 assert.equal((await w.admin.get('/cashier')).status,403);assert.equal((await w.business.client.get('/cashier')).status,403);
});
test('compras y canjes permanecen independientes al cambiar el permiso en una sesión existente',async t=>{
 const w=await setup(t),data={branchId:w.branch,memberId:uuid(),amountMinor:1000};await w.assign({purchases:'yes'});
 assert.equal((await w.person.session.post('/api/staff/purchases',data,{json:true})).status,200);
 assert.equal((await w.person.session.post('/api/staff/counter-redemptions',data,{json:true})).status,403);
 await w.assign({rewards:'yes'});
 assert.equal((await w.person.session.post('/api/staff/purchases',data,{json:true})).status,403);
 assert.equal((await w.person.session.post('/api/staff/counter-redemptions',data,{json:true})).status,200);
 assert.equal((await w.person.session.get('/wallet')).location,'/cashier');
});

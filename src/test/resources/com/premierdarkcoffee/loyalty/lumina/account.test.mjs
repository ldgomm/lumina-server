import test from 'node:test';
import assert from 'node:assert/strict';
import { portal, agency, owner, colleague, password } from './helpers.mjs';
import { cashierHtml, loyaltyWorkspaceHtml } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/wallet-pages.mjs';
import { fakeLoyalty } from './loyalty-fixture.mjs';
import { chargeKind, chargeMeter } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/ledger-tools.mjs';
import { accountPage } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/pages/account-pages.mjs';
import { randomUUID } from 'node:crypto';

for(const role of ['AGENCY','OWNER','COLLABORATOR'])test('Mi cuenta concentra perfil y salida para '+role,async t=>{
 const w=await portal(t);const admin=await agency(w);const business=await owner(w,'Cuenta prueba',1);
 const staff=await colleague(w,business.client,{name:'Colaborador',document:'1712423381','SOCIAL.VIEW':'yes'});
 const session=role==='AGENCY'?admin:role==='OWNER'?business.client:staff.session;
 const account=await session.get('/account');assert.equal(account.status,200);
 assert.match(account.body,/TU PERFIL/);assert.match(account.body,/name="confirmation"/);assert.equal((account.body.match(/action="\/logout"/g)||[]).length,1);
 const profile=account.body.split('<div class="me-hub">')[1];
 assert.ok(profile);
 assert.equal((profile.match(/name="me-palette"/g)||[]).length,3);
 assert.equal((profile.match(/name="me-finish"/g)||[]).length,3);
 assert.equal(profile.includes('class="me-balance"'),role==='OWNER');
 assert.equal(profile.includes('action="/account/contact"'),role!=='COLLABORATOR');
 assert.equal(profile.includes('href="/account/provider"'),role==='AGENCY');
 assert.equal(profile.includes('href="/billing?view=payments"'),role==='OWNER');
 for(const path of [role==='AGENCY'?'/businesses':'/home','/content']) {
  const page=await session.get(path);assert.equal(page.status,200,page.body);assert.match(page.body,/href="\/account"/);assert.doesNotMatch(page.body,/action="\/logout"|>Cerrar sesión</);
 }
});

test('Mi cuenta muestra el saldo y la fecha verificados para el dueño sin exponer su cédula',async t=>{
 const invoice=randomUUID();
 const native=await fakeLoyalty(t,null,{account:business=>({business,today:'2027-02-03',offset:0,membership:null,
   invoices:[{id:invoice,amountMinor:1234,remainingMinor:1234,paidMinor:0,description:'Contenido',dueOn:'2027-02-15',status:'OPEN'}],
   payments:[],paymentCount:0,summary:{balanceMinor:1234,overdueMinor:0,invoiceCount:1,nextDueOn:'2027-02-15'}})});
 const w=await portal(t,native.origin,{platformToken:native.platformToken});
 const b=await owner(w,'Cuenta del negocio',1);
 const account=await b.client.get('/account');
 assert.equal(account.status,200);
 assert.match(account.body,/class="me-balance" href="\/billing"[\s\S]*?<strong>\$12[.,]34<\/strong>[\s\S]*?Vence el 15 .*2027/);
 assert.match(account.body,/Cédula ····9844/);
 assert.doesNotMatch(account.body,/1748639844/);
 assert.match(account.body,/href="\/plans\?view=agreements"/);
});
test('Mi cuenta distingue saldo no disponible, saldo en cero y transferencias en revisión',()=>{
 const actor={kind:'OWNER',name:'Ana',document:'1748639844',revision:1,csrf:'test'};
 const show=summary=>accountPage(actor,{walletRead:summary?{account:{summary}}:{unavailable:true}});
 assert.match(show(null),/Saldo no disponible/);
 assert.doesNotMatch(show(null),/Sin pagos pendientes|\$0/);
 assert.match(show({balanceMinor:0}),/Sin pagos pendientes/);
 assert.match(show({balanceMinor:100,pendingMinor:100}),/Transferencia en revisión/);
 assert.match(show({balanceMinor:100,overdueMinor:10}),/Hay cargos vencidos/);
});
test('Mi cuenta separa avisos y saldos y conserva la corrección solo para el dueño',()=>{
 const actor={kind:'OWNER',name:'Ana',document:'1748639844',revision:1,csrf:'test'};
 const correction={id:randomUUID(),invoiceId:randomUUID(),state:'DECLINED',walletCut:false,amountMinor:1000,
    changedAt:'2026-12-09T12:00:00Z',currency:'USD',reference:'No revelar aquí'};
 const account={paymentCount:3,summary:{balanceMinor:6500,pendingMinor:1500,nextDueOn:'2027-01-05',invoiceCount:2}};
 const show=(actor,blocked=false)=>accountPage(actor,{blocked,walletRead:{account}});
 const main=show(actor);
 assert.match(main,/Por informar<\/small><b>\$50,00/);
 assert.match(main,/En revisión<\/small><b>\$15,00/);
 assert.match(main,/Pagos y comprobantes<\/small><b>3 registros/);
 assert.match(main,/Primer vencimiento el 5 .*2027/);
 account.transferUpdates=[correction];
 const next=show(actor);
 assert.ok(next.includes('previous='+correction.id));
 assert.doesNotMatch(next,/No revelar aquí/);
 assert.doesNotMatch(show(actor,true),/me-activity|previous=/);
 for(const kind of ['COLLABORATOR','AGENCY'])assert.doesNotMatch(show({...actor,kind}),/me-activity|class="me-balance"|previous=/);
 account.transferUpdates=[];
 account.summary.pendingMinor=7000;
 assert.doesNotMatch(show(actor),/Por informar<\/small>/);
});

test('la barra de un cargo reconcilia centavos sin tratar avisos como pagos',()=>{
 const row={status:'PARTIAL',amountMinor:5000,remainingMinor:3000,paidMinor:2000,pendingMinor:1000};
 assert.equal(chargeKind(row),'due');
 const meter=chargeMeter(row,'USD');
 assert.match(meter,/part-ok" x="0" width="2000"/);
 assert.match(meter,/part-wait" x="2000" width="1000"/);
 assert.match(meter,/part-due" x="3000" width="2000"/);
 assert.equal(chargeKind({...row,status:'OVERDUE'}),'late');
 assert.equal(chargeKind({...row,pendingMinor:3000}),'review');
 assert.equal(chargeKind({...row,status:'VOID'}),'closed');
 for(const invalid of [{paidMinor:0},{pendingMinor:-1},{status:'VOID'},{pendingMinor:4000},{pendingMinor:undefined}]){
   assert.equal(chargeMeter({...row,...invalid},'USD'),'');
 }
});

test('un teléfono inválido conserva las otras sesiones y abre solo el formulario con error',async t=>{
 const w=await portal(t), b=await owner(w,'Cuenta del negocio',1), extra=w.session();
 const {document,revision}=w.db.get("SELECT document,revision FROM accounts WHERE company_id=? AND kind='OWNER'",b.id);
 assert.equal((await extra.post('/login',{document,password})).status,303);
 await b.client.get('/account');
 const r=await b.client.post('/account/contact',{phone:'099',revision:String(revision)});
 assert.equal(r.status,400);
 assert.match(r.body,/Tienes otra sesión abierta/);
 assert.equal((r.body.match(/name="profile-edit" open/g)||[]).length,1);
 assert.match(r.body,/name="profile-edit" open>[\s\S]+?action="\/account\/contact"[\s\S]+?role="alert"/);
 assert.match(r.body,/value="099"/);
 assert.equal((await extra.get('/account')).status,200);
});

test('cerrar otras sesiones conserva la actual y las cuentas ajenas',async t=>{
 const w=await portal(t);const a=await owner(w,'Primero',1),b=await owner(w,'Segundo',2);
 const extra=w.session();assert.equal((await extra.post('/login',{document:'1748639844',password})).status,303);await extra.get('/account');
 assert.match((await a.client.get('/account')).body,/otra sesión abierta/);
 assert.equal((await a.client.post('/account/sessions/close',{account_id:w.db.get('SELECT id FROM accounts WHERE company_id=?',b.id).id})).status,303);
 assert.equal((await a.client.get('/account')).status,200);assert.equal((await extra.get('/account')).location,'/login');assert.equal((await b.client.get('/account')).status,200);
});
test('cerrar otras sesiones exige CSRF y no admite GET mutante',async t=>{
 const w=await portal(t);const a=await owner(w,'Primero',1);const count=()=>w.db.get('SELECT count(*) n FROM sessions').n;
 const n=count();assert.equal((await a.client.post('/account/sessions/close',{_csrf:'wrong'})).status,403);assert.equal(count(),n);
 assert.equal((await a.client.get('/account/sessions/close')).status,404);assert.equal(count(),n);
});
test('contraseña incorrecta y confirmación fallida no cambian sesiones ni exponen campos',async t=>{
 const w=await portal(t);const a=await owner(w,'Cuenta',1);const secret='Secreto nuevo distinto 567!';
 const before=w.db.all('SELECT * FROM sessions');
 for(const data of [{current:password,password:secret,confirmation:'otra'},{current:'incorrecta',password:secret,confirmation:secret}]) {
  const result=await a.client.post('/account/password',data);assert.ok([400,403].includes(result.status));assert.match(result.body,/role="alert"/);assert.doesNotMatch(result.body,new RegExp(secret));assert.deepEqual(w.db.all('SELECT * FROM sessions'),before);
 }
});
test('cambiar contraseña mantiene identidad, negocio y permisos y renueva la sesión actual',async t=>{
 const w=await portal(t);const a=await owner(w,'Cuenta',1),next='Contraseña nueva fuerte 456!';const oldCookie=a.client.cookie;
 const before=w.db.get('SELECT id,company_id,kind FROM accounts WHERE company_id=?',a.id),company=w.db.get('SELECT * FROM companies WHERE id=?',a.id);
 const result=await a.client.post('/account/password',{current:password,password:next,confirmation:next});assert.equal(result.location,'/account?state=password');assert.notEqual(a.client.cookie,oldCookie);
 assert.deepEqual(w.db.get('SELECT id,company_id,kind FROM accounts WHERE company_id=?',a.id),before);assert.deepEqual(w.db.get('SELECT * FROM companies WHERE id=?',a.id),company);
 const other=w.session();assert.equal((await other.post('/login',{document:'1748639844',password})).status,401);assert.equal((await other.post('/login',{document:'1748639844',password:next})).status,303);
});
test('cerrar sesión bloquea también el proxy de Wallet sin cambiar asociaciones',async t=>{
 const w=await portal(t);const a=await owner(w,'Cuenta',1);const company=w.db.get('SELECT * FROM companies WHERE id=?',a.id);
 assert.equal((await a.client.post('/logout')).status,303);assert.equal((await a.client.get('/wallet-api/api/staff/dashboard')).status,401);assert.equal((await a.client.get('/account')).location,'/login');assert.deepEqual(w.db.get('SELECT * FROM companies WHERE id=?',a.id),company);
});
test('Wallet y Caja enlazan la cuenta central desde la navegación principal',()=>{
 const actor={kind:'COLLABORATOR',name:'Equipo',company_id:'c',csrf:'test',grants:[{scope:'WALLET',action:'VIEW'},{scope:'WALLET_DESIGN',action:'VIEW'}]};
 for(const html of [cashierHtml(actor,{name:'Prueba'},{branch_name:'Principal'}),loyaltyWorkspaceHtml(actor,'design',['design'],{id:'c',name:'Prueba'})]) {
  assert.match(html,/data-lumina-account href="\/account"/);assert.match(html,/id="workspace-nav"/);assert.doesNotMatch(html,/Volver a Lúmina/);assert.doesNotMatch(html,/action="\/logout"/);
 }
});
test('Mi cuenta escapa nombres y no muestra credenciales internas',async t=>{
 const w=await portal(t);const a=await owner(w,'Cuenta',1);w.db.run('UPDATE accounts SET name=? WHERE company_id=?','<script>personal</script>',a.id);
 const p=await a.client.get('/account');assert.match(p.body,/&lt;script&gt;personal/);assert.doesNotMatch(p.body,/<script>personal|password_hash|auth_cipher|session_id/);
});

test('el dueño informa desde el cargo y la agencia verifica antes de emitir el comprobante',async t=>{
 const invoice=randomUUID(),payment=randomUUID(),key=randomUUID(),items=[],posted=[];
 let interrupt=true;
 const fixture=await fakeLoyalty(t,null,{transfers:async({tenant,path,url,body,key:requestKey,method})=>{
   if(path==='/quote/'+invoice)return {body:{tenant,invoiceId:invoice,walletCut:false,description:'Wallet de enero',dueOn:'2027-02-15',today:'2027-02-04',remainingMinor:500,currency:'USD'}};
   if(method==='GET')return {body:{tenant,rows:url.searchParams.has('focus')?items.filter(r=>r.id===url.searchParams.get('focus')):items,hasMore:false}};
   if(!path){
     assert.equal(requestKey,key);assert.equal(body.amountMinor,261);assert.equal(body.method,'TRANSFER');assert.equal(body.reference,'Banco <001>');
     if(!items.length)items.push({id:key,...body,currency:'USD',description:'Wallet de enero',dueOn:'2027-02-15',state:'PENDING'});
     if(interrupt){interrupt=false;return {status:503,body:{message:'Interrumpido'}};}
     return {body:{id:key,tenant}};
   }
   assert.equal(path,'/'+key+'/confirm');assert.deepEqual(body,{confirm:true});posted.push(body);
   items[0]={...items[0],state:'CONFIRMED',paymentId:payment};
   return {body:{tenant,id:key,state:'CONFIRMED',paymentId:payment}};
 }});
 const w=await portal(t,fixture.origin,{platformToken:fixture.platformToken}),admin=await agency(w),business=await owner(w,'Tienda del Valle',321),client=business.client;
 const base='/admin/businesses/'+business.id+'/transfers';
 const page=await client.get('/billing/transfers/new?invoice='+invoice);assert.equal(page.status,200);assert.match(page.body,/Referencia de la transferencia/);
 const data={invoiceId:invoice,walletCut:'no',amount:'2,61',paidOn:'2027-02-02',reference:'Banco <001>',requestKey:key};
 const wrong=await client.post('/billing/transfers',{...data,amount:'-1'});assert.equal(wrong.status,400);assert.match(wrong.body,/Banco &lt;001&gt;/);
 const uncertain=await client.post('/billing/transfers',data);assert.equal(uncertain.status,503);assert.match(uncertain.body,/Reenviar el mismo aviso/);assert.ok(uncertain.body.includes(key));
 const saved=await client.post('/billing/transfers',data);assert.equal(saved.location,'/billing/transfers?sent='+key+'#transfer-'+key);
 const history=await client.get(saved.location);assert.match(history.body,/Aviso recibido/);assert.match(history.body,/Ver todas mis transferencias/);assert.doesNotMatch((await client.get('/billing/transfers?sent='+randomUUID())).body,/Aviso recibido/);assert.match(history.body,/En revisión/);assert.match(history.body,/Banco &lt;001&gt;/);assert.doesNotMatch(history.body,/Confirmar y registrar pago/);
 assert.equal((await admin.get(base)).status,200);assert.equal((await admin.post(base+'/'+key+'/confirm',{})).status,400);assert.equal(posted.length,0);
 const confirmed=await admin.post(base+'/'+key+'/confirm',{confirm:'yes'});assert.equal(confirmed.location,'/admin/businesses/'+business.id+'/payments/'+payment);
 assert.match((await client.get('/billing/transfers')).body,/Pago confirmado/);
 assert.ok((await client.get('/billing/transfers')).body.includes('/billing/payments/'+payment));
 assert.equal(w.db.get("SELECT count(*) n FROM audit WHERE subject='TRANSFER_REPORT' AND subject_id=?",key).n,1);
});

test('los avisos preservan al dueño y su negocio aun con la sesión o el acceso cambiados',async t=>{
 const invoice=randomUUID();let onRead=null, reads=0;
 const native=await fakeLoyalty(t,null,{account:business=>({business,today:'2027-02-03',offset:0,membership:null,
   invoices:[{id:invoice,amountMinor:500,remainingMinor:500,paidMinor:0,description:'Contenido',dueOn:'2027-02-15',status:'OPEN'}],
   payments:[],paymentCount:0,summary:{balanceMinor:500,overdueMinor:0,invoiceCount:1}}),transfers:async({tenant})=>{
   reads++;onRead?.();return {body:{tenant,rows:[],hasMore:false}};
 }});
 const w=await portal(t,native.origin,{platformToken:native.platformToken}),admin=await agency(w);
 const first=await owner(w,'Taller Uno',322),other=await owner(w,'Taller Dos',323);
 const staff=await colleague(w,first.client,{name:'Equipo de caja',document:'1712423381','SOCIAL.VIEW':'yes'});
 const url='/billing/transfers',adminUrl='/admin/businesses/'+first.id+'/transfers';
 assert.equal((await staff.session.get(url)).status,403);assert.equal((await admin.get(url)).status,403);
 assert.equal((await first.client.get(adminUrl)).status,403);
 assert.equal((await first.client.get(url+'?company='+other.id)).status,403);
 assert.equal((await first.client.post(url,{_csrf:'incorrecto',requestKey:invoice})).status,403);
 assert.equal(reads,0);
 w.db.run("INSERT INTO business_controls(company_id,state,revision,reason,updated_at) VALUES(?,'SUSPENDED',1,'Cuenta en revisión','2027-02-03') ON CONFLICT(company_id) DO UPDATE SET state='SUSPENDED'",first.id);
 const statement=await first.client.get('/billing');assert.equal(statement.status,200);assert.match(statement.body,/Ya transferí/);
 assert.equal((await first.client.get(url)).status,200);
 onRead=()=>w.db.run('UPDATE accounts SET revision=revision+1 WHERE company_id=?',first.id);
 assert.equal((await first.client.get(url)).status,403);
});

test('corregir conserva el motivo y los datos después de un error y abre el aviso que lo reemplazó',async t=>{
  const invoice=randomUUID(),previous=randomUUID(),next=randomUUID();
  let submitted=false;
  const native=await fakeLoyalty(t,null,{transfers:({tenant,path,url,method,body})=>{
    assert.equal(url.searchParams.get('previous'),previous);
    if(method==='GET'){
      assert.equal(path,'/quote/'+invoice);
      return {body:{tenant,invoiceId:invoice,walletCut:false,description:'Video de diciembre',currency:'USD',dueOn:'2027-01-15',
        today:'2027-01-03',remainingMinor:500,draft:{reference:'TR-ANTERIOR',amountMinor:161,paidOn:'2027-01-02',reason:'Revisa el código <bancario>.',replacementId:submitted?next:null}}};
    }
    assert.equal(body.reference,'TR-CORREGIDA');submitted=true;return {body:{tenant,id:next}};
  }});
  const w=await portal(t,native.origin,{platformToken:native.platformToken}),{client}=await owner(w,'Pagos del Sur',403);
  const path='/billing/transfers/new?invoice='+invoice+'&previous='+previous;
  const form=await client.get(path);assert.equal(form.status,200);assert.match(form.body,/Revisa el código &lt;bancario&gt;/);
  assert.match(form.body,/value="1.61"/);assert.match(form.body,/value="TR-ANTERIOR"/);assert.match(form.body,/Enviar corrección/);
  assert.ok(form.body.includes('name="previous" value="'+previous+'"'));
  const values={invoiceId:invoice,previous,walletCut:'no',requestKey:randomUUID(),amount:'0',reference:'TR-CORREGIDA',paidOn:'2027-01-02'};
  const invalid=await client.post('/billing/transfers',values);assert.equal(invalid.status,400);
  assert.match(invalid.body,/Revisa el código &lt;bancario&gt;/);assert.match(invalid.body,/value="TR-CORREGIDA"/);
  const res=await client.post('/billing/transfers',{...values,amount:'1,61'});assert.equal(res.location,'/billing/transfers?sent='+next+'#transfer-'+next);
  const replay=await client.get(path);assert.match(replay.body,/Ya enviaste una corrección/);
  assert.ok(replay.body.includes('/billing/transfers?focus='+next+'#transfer-'+next));assert.doesNotMatch(replay.body,/class="billing-form transfer-form"/);
});

test('un abono en revisión muestra el importe por informar en cuenta, formulario y pendientes', async t => {
  const invoice=randomUUID(), day='2027-02-04';
  let pending=400;
  const native=await fakeLoyalty(t,null,{
    account:business=>({business,today:day,offset:0,invoices:[{id:invoice,description:'Contenido',dueOn:'2027-02-15',
      amountMinor:1000,remainingMinor:1000,pendingMinor:pending,paidMinor:0,walletDue:false,status:'OPEN'}],
      summary:{balanceMinor:1000,pendingMinor:pending,overdueMinor:0,nextDueOn:'2027-02-15',invoiceCount:1},
      payments:[],paymentCount:0}),
    transfers:({tenant})=>({body:{tenant,invoiceId:invoice,description:'Contenido',walletCut:false,currency:'USD',
      dueOn:'2027-02-15',today:day,remainingMinor:1000,pendingMinor:pending}})
  });
  const w=await portal(t,native.origin,{platformToken:native.platformToken}), {client}=await owner(w,'Taller del Valle',621);
  const path='/billing/transfers/new?invoice='+invoice;
  let page=await client.get('/billing');
  assert.equal(page.status,200); assert.match(page.body,/Transferencias en revisión<\/dt><dd>[^<]*4,00/);
  assert.match(page.body,/Por informar<\/dt><dd>[^<]*6,00/); assert.match(page.body,/Informar otro abono/);
  let form=await client.get(path);
  assert.equal(form.status,200); assert.match(form.body,/data-transfer-maximum="600"/); assert.match(form.body,/value="6.00"/);
  let inbox=await client.get('/attention?view=payments');
  assert.equal(inbox.status,200); assert.match(inbox.body,/Saldo pendiente de informar/);
  pending=1000;
  page=await client.get('/billing?view=charges'); assert.equal(page.status,200);
  assert.doesNotMatch(page.body,/Informar otro abono|Informar transferencia de este cargo|Ya transferí/);
  assert.match(page.body,/Ver mis transferencias/);
  form=await client.get(path); assert.match(form.body,/La transferencia está en revisión/); assert.doesNotMatch(form.body,/name="amount"/);
  inbox=await client.get('/attention?view=payments'); assert.doesNotMatch(inbox.body,/Saldo pendiente de informar|Tienes un saldo pendiente/);
});

test('un corte con varios cargos permite informar solo los abonos que faltan', async t => {
  const first=randomUUID(), second=randomUUID(), due='2027-02-15', today='2027-02-04';
  const native=await fakeLoyalty(t,null,{
    account:business=>({business,today,offset:0,payments:[],paymentCount:0,
      summary:{balanceMinor:1000,pendingMinor:500,overdueMinor:0,invoiceCount:2,nextDueOn:due},
      walletBilling:{balanceMinor:1000,overdueMinor:0,nextCut:{invoiceId:first,dueOn:due,remainingMinor:1000,pendingMinor:500,invoiceCount:2}},
      invoices:[first,second].map((id,i)=>({id,amountMinor:500,remainingMinor:500,paidMinor:0,pendingMinor:i?0:500,
        description:i?'Segunda sucursal':'Matriz',walletDue:true,status:'OPEN',dueOn:due}))}),
    transfers:({tenant})=>({body:{tenant,invoiceId:first,walletCut:true,remainingMinor:1000,pendingMinor:500,currency:'USD',today,dueOn:due,description:'Wallet'}})
  });
  const w=await portal(t,native.origin,{platformToken:native.platformToken}), {client}=await owner(w,'Dos sucursales',622);
  for(const url of ['/billing','/billing?view=charges']) {
    const page=await client.get(url); assert.equal(page.status,200);
    assert.ok(page.body.includes('invoice='+second)); assert.ok(!page.body.includes('invoice='+first));
  }
  const grouped=await client.get('/billing/transfers/new?invoice='+first+'&cut=1');
  assert.equal(grouped.status,200); assert.match(grouped.body,/Ya informaste parte de este vencimiento/);
  assert.match(grouped.body,/href="\/billing\?view=charges#mis-cargos"/); assert.doesNotMatch(grouped.body,/name="amount"/);
});

test('un formulario abierto antes de otro aviso refresca el saldo ante un conflicto', async t => {
  const invoice=randomUUID(); let pending=0;
  const native=await fakeLoyalty(t,null,{transfers:({tenant,method})=>{
    if(method==='POST'){pending=1000;return {status:409,body:{message:'Ya hay un aviso en revisión.'}};}
    return {body:{tenant,invoiceId:invoice,walletCut:false,currency:'USD',description:'Contenido',today:'2027-02-05',
      dueOn:'2027-02-15',remainingMinor:1000,pendingMinor:pending}};
  }});
  const w=await portal(t,native.origin,{platformToken:native.platformToken}), {client}=await owner(w,'Galería',623);
  const path='/billing/transfers/new?invoice='+invoice;
  assert.match((await client.get(path)).body,/data-transfer-maximum="1000"/);
  const response=await client.post('/billing/transfers',{invoiceId:invoice,walletCut:'no',reference:'EC-200',requestKey:randomUUID(),amount:'10',paidOn:'2027-02-05'});
  assert.equal(response.status,409); assert.match(response.body,/La transferencia está en revisión/); assert.doesNotMatch(response.body,/name="amount"/);
  pending=1001;
  const inconsistent=await client.get(path); assert.equal(inconsistent.status,502); assert.doesNotMatch(inconsistent.body,/name="amount"/);
});

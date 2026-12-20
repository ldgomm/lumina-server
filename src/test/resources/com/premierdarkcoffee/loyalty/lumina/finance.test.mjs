import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { agency, close, listen, owner, portal } from './helpers.mjs';
import { agencyFinance, financeCsv } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/billing/agency-finance.mjs';
import { closeServicePeriods } from '../../../../../../main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/service-charges.mjs';

const actor={kind:'AGENCY'};
function ledger(tenant,currency='USD'){
  return {tenant,currency,balance:2300,overdue:800,pending:400,due:'2026-11-01',payments:[
    {wallet:true,invoice:null,month:2,amount:2500},{wallet:false,invoice:randomUUID(),month:10,amount:301}]};
}
async function setup(t){
  const platformToken=randomUUID(),calls=[],report=ledger(randomUUID());
  const server=createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname!=='/api/platform/agency-finance'||req.headers.authorization!=='Bearer '+platformToken){
      res.writeHead(503);res.end('{}');return;
    }
    calls.push(url);
    res.end(JSON.stringify({rows:[report],year:Number(url.searchParams.get('year'))}));
  });
  const origin=await listen(server);
  t.after(()=>close(server));
  const w=await portal(t,origin,{platformToken}),admin=await agency(w);
  const b=await owner(w,'Café Nácar','finance');
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',report.tenant,b.id);
  const read=(query='',wallets={financeBalances:async()=>({year:2026,rows:[report]})})=>
    agencyFinance(w.db,wallets,actor,new URLSearchParams(query),'2026-12-12');
  return {...w,...b,calls,admin,report,read};
}
test('Finanzas y su CSV son privados de la agencia y rechazan un contexto prestado',async t=>{
  const w=await setup(t);
  for(const path of ['/finance','/finance.csv']){
    assert.equal((await w.session().get(path)).location,'/login');
    assert.equal((await w.client.get(path)).status,403);
    assert.equal((await w.admin.get(path+'?company='+w.id)).status,403);
    assert.equal((await w.admin.get(path,{headers:{'X-Lumina-Company':w.id}})).status,403);
    assert.equal((await w.admin.post(path)).status,405);
  }
  assert.equal(w.calls.length,0);
});
test('El informe distingue cobros anuales y mensuales de saldo, mora y transferencias actuales',async t=>{
  const w=await setup(t),result=await w.read('month=2&q=cafe+nacar');
  assert.deepEqual([result.total.paid,result.total.annual,result.total.balance,result.total.pending,result.total.overdue],[2500,2801,2300,400,800]);
  assert.deepEqual(result.total.services,{WALLET:2500});
  assert.equal((await w.read('month=1')).total.paid,0);
  const html=await w.admin.get('/finance?month=2');
  assert.equal(html.status,200);
  assert.match(html.body,/Café Nácar/);assert.match(html.body,/Exportar CSV/);
  assert.match(html.body,/Comparar importes por mes/);
  assert.match(html.body,/class="selected"><dt>Febrero<\/dt><dd>[^<]*25[,.]00/);
  assert.match(html.body,/Enero · [^"<]*0[,.]00/);
  assert.equal((html.body.match(/class="fn-value"/g)||[]).length,12);
  assert.doesNotMatch(html.body,new RegExp(w.report.tenant));
  assert.deepEqual(w.calls[0].searchParams.getAll('tenant'),[w.report.tenant]);
  const csv=await w.admin.get('/finance.csv?month=10');
  assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);
  assert.equal(csv.headers.get('cache-control'),'no-store');
  assert.match(csv.body,/"3\.01","28\.01"/);assert.doesNotMatch(csv.body,new RegExp(w.report.tenant));
});
test('Filtros inválidos se rechazan antes de consultar el libro de cobros',async t=>{
  const w=await setup(t);
  for(const query of ['view=__proto__','month=13','year=200','page=-1','currency=123','year=2025&year=2026','client=mal'])
    assert.equal((await w.admin.get('/finance?'+query)).status,400,query);
  assert.equal(w.calls.length,0);
});
test('Las cuentas incompletas, cruzadas o incoherentes se excluyen y bloquean la exportación',async t=>{
  const w=await setup(t);
  for(const rows of [[],[w.report,w.report],[ledger(randomUUID())],[{...w.report,pending:9999}],[{...w.report,balance:-1}],[{...w.report,payments:[{month:3,amount:1,wallet:true,invoice:randomUUID()}]}]]){
    const result=await w.read('',{financeBalances:async()=>({year:2026,rows})});
    assert.equal(result.missing.length,1);assert.equal(result.total.paid,0);
    assert.throws(()=>financeCsv(result),e=>e.status===503);
  }
  w.report.tenant=randomUUID();
  for(const route of ['/finance','/finance?month=2']){
    const page=(await w.admin.get(route)).body;
    assert.match(page,/Informe parcial/);
    assert.match(page,/Febrero · Sin verificar/);
    assert.match(page,/Vencido<\/span><b>Sin verificar/);
    assert.match(page,/En revisión<\/span><b>Sin verificar/);
    assert.doesNotMatch(page,/Total de [0-9]{4}|fn-value|fn-amounts|Exportar CSV|Sin cobros confirmados/);
  }
  assert.equal((await w.admin.get('/finance.csv')).status,503);
});
test('Un cambio de asociación durante la consulta descarta el resultado anterior',async t=>{
  const w=await setup(t);
  const result=await w.read('',{financeBalances:async()=>{
    w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',randomUUID(),w.id);
    return {year:2026,rows:[w.report]};
  }});
  assert.equal(result.rows.length,0);assert.equal(result.missing.length,1);
});
test('Las monedas no se suman entre sí y las celdas no ejecutan nombres como fórmulas',async t=>{
  const w=await setup(t),other=await owner(w,'=SUM(1,2) "A"','finance2');
  const eur=ledger(randomUUID(),'EUR');eur.payments[0].amount=550;
  w.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',eur.tenant,other.id);
  const source={financeBalances:async()=>({year:2026,rows:[eur,w.report]})};
  assert.equal((await w.read('',source)).total.paid,2801);
  const result=await w.read('currency=EUR&view=overdue',source);
  assert.equal(result.total.paid,851);assert.equal(result.rows.length,1);
  assert.match(financeCsv(result),/"'=SUM\(1,2\) ""A"""/);
});
test('Los cortes futuros respetan el prorrateo y los pagos se asignan al contrato por ID',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-16T14:00:00Z')});
  const w=await setup(t);
  assert.equal((await w.admin.post('/agency/businesses/verify?company='+w.id)).status,303);
  const page=await w.client.get('/plans/service?area=WEB&months=1');
  const data=Object.fromEntries([...page.body.matchAll(/name="(area|months|quantity|request_key|fingerprint)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  assert.equal((await w.client.post('/plans/service',{...data,consent:'yes',brief:'Página web para mi negocio.'})).status,303);
  const report=await agencyFinance(w.db,{financeBalances:async()=>({year:2026,rows:[w.report]})},actor,new URLSearchParams(),'2026-11-16');
  assert.equal(report.total.forecast,1000);assert.equal(report.cuts[0].due,'2026-12-01');
  assert.equal(report.total.services.OTHER,301);
  closeServicePeriods(w.db,'2026-12-01');
  w.db.run('UPDATE service_charges SET tenant_id=?,invoice_id=? WHERE company_id=?',w.report.tenant,w.report.payments[1].invoice,w.id);
  assert.deepEqual((await w.read()).total.services,{WALLET:2500,WEB:301});
});

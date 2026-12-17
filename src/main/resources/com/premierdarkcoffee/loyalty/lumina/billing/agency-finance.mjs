import { requireAgency } from '../access/accounts.mjs';
import { operatingSql } from '../businesses/operation-state.mjs';
import { activePeriod, rates } from '../memberships/rates.mjs';
import { integer, isBillingDate, isId, localDay, Problem, requireThat, text } from '../shared/domain.mjs';

export const financeViews = Object.freeze({all:'Todos',open:'Con saldo',overdue:'Vencidos',pending:'En revisión'});
export const financeServices = Object.freeze({...Object.fromEntries(Object.entries(rates).map(([id,r])=>[id,r.name])),OTHER:'Otros cargos'});
const amount=n=>Number.isSafeInteger(n)&&n>=0;
const valid=value=>requireThat(value,'No pudimos verificar el informe de cobros.',502);
function add(a,b){
  valid(amount(a)&&amount(b)&&amount(a+b));
  return a+b;
}
function verified(report){
  return report && isId(report.tenant) && typeof report.currency==='string' && /^[A-Z]{3}$/.test(report.currency) &&
    amount(report.balance) && amount(report.overdue) && report.overdue<=report.balance &&
    amount(report.pending) && report.pending<=report.balance && (report.balance?isBillingDate(report.due):report.due===null) &&
    Array.isArray(report.payments) && report.payments.every(p=>p&&Number.isInteger(p.month)&&p.month>=1&&p.month<=12&&
      amount(p.amount)&&p.amount>0 && (p.wallet===true&&p.invoice===null||p.wallet===false&&isId(p.invoice)));
}
function summary(){
  return {months:Array(12).fill(0),services:{},paid:0,annual:0,balance:0,pending:0,overdue:0,forecast:0};
}
function addReport(result,report,links,month){
  if(!report)return;
  for(const key of ['balance','pending','overdue'])result[key]=add(result[key],report[key]);
  for(const p of report.payments){
    const service=p.wallet?'WALLET':links?.get(p.invoice)||'OTHER';
    result.months[p.month-1]=add(result.months[p.month-1],p.amount);
    result.annual=add(result.annual,p.amount);
    if(!month||p.month===month){
      result.paid=add(result.paid,p.amount);
      result.services[service]=add(result.services[service]||0,p.amount);
    }
  }
}

export async function agencyFinance(db,wallets,actor,query,today=localDay()){
  requireAgency(actor);
  for(const key of ['q','month','year','view','currency','page','client'])requireThat(query.getAll(key).length<=1,'Filtro repetido.');
  const q=text(query.get('q')||'','negocio',0,100);
  const year=integer(query.get('year')??today.slice(0,4),'año',{min:2000,max:Number(today.slice(0,4))});
  const month=integer(query.get('month')??'0','mes',{max:12});
  const requested=integer(query.get('page')??'0','página',{max:100000});
  const client=query.get('client')||'',view=query.get('view')||'all',code=query.get('currency')||'';
  requireThat((!client||isId(client))&&Object.hasOwn(financeViews,view)&&(!code||/^[A-Z]{3}$/.test(code)),'Revisa los filtros del informe.');
  const candidates=()=>db.all(`SELECT c.id,c.name,c.loyalty_tenant FROM companies c
    WHERE (?='' OR c.id=?) AND instr(search_text(c.name),search_text(?))>0
    AND (c.loyalty_tenant IS NOT NULL OR EXISTS(SELECT 1 FROM service_agreements a WHERE a.company_id=c.id))
    ORDER BY c.id`,client,client,q);
  const before=candidates(),linked=before.filter(c=>isId(c.loyalty_tenant));
  const reports=new Map();
  for(let i=0;i<linked.length;i+=50){
    const batch=linked.slice(i,i+50),tenants=batch.map(c=>c.loyalty_tenant);
    try{
      const data=await wallets.financeBalances(actor,tenants,year);
      valid(data?.year===year && Array.isArray(data.rows) &&
        data.rows.every(row=>verified(row)&&tenants.includes(row.tenant)) &&
        new Set(data.rows.map(r=>r.tenant)).size===data.rows.length);
      const byId=new Map(data.rows.map(row=>[row.tenant,row]));
      for(const c of batch)reports.set(c.id,byId.get(c.loyalty_tenant));
    }catch(error){
      if(!(error instanceof Problem)||![404,429,502,503,504].includes(error.status))throw error;
    }
  }
  // Match by immutable identifiers after the remote read. Never classify a charge by its display name.
  const links=new Map(),upcoming=new Map(),currencies=new Set();
  for(const row of db.all(`SELECT s.company_id,s.invoice_id,a.area FROM service_charges s
    JOIN service_agreements a ON (a.company_id,a.id)=(s.company_id,s.agreement_id)
    JOIN companies c ON c.id=s.company_id AND s.tenant_id=c.loyalty_tenant WHERE s.invoice_id IS NOT NULL`)){
    if(!links.has(row.company_id))links.set(row.company_id,new Map());
    links.get(row.company_id).set(row.invoice_id,row.area);
  }
  for(const row of db.all(`SELECT a.*,r.status FROM service_agreements a JOIN requests r ON (r.company_id,r.id)=(a.company_id,a.id)
    WHERE a.months>0 AND ${operatingSql()}`)){
    const period=activePeriod(row,today);
    if(period){
      if(!upcoming.has(row.company_id))upcoming.set(row.company_id,[]);
      upcoming.get(row.company_id).push({area:row.area,due:period.cut,amount:period.amount});
    }
  }
  const businesses=candidates(),missing=[];
  for(const c of businesses){
    const r=reports.get(c.id);
    if(c.loyalty_tenant!==null && (!r||r.tenant!==c.loyalty_tenant)){
      missing.push({id:c.id,name:c.name});
      reports.delete(c.id);
    }else if(r)currencies.add(r.currency);
    if(upcoming.has(c.id))currencies.add('USD');
  }
  const codes=[...currencies].sort();
  const currency=code||(currencies.has('USD')?'USD':codes[0]||'USD');
  const total=summary(),rows=[],cuts=[];
  for(const c of businesses){
    const report=reports.get(c.id);
    const ledger=report?.currency===currency?report:null;
    const next=currency==='USD'?upcoming.get(c.id)||[]:[];
    if(!ledger&&!next.length)continue;
    if(view!=='all'&&!ledger?.[view==='open'?'balance':view])continue;
    const row={...summary(),id:c.id,name:c.name,due:ledger?.due,hasLedger:Boolean(ledger)};
    for(const target of [row,total]){
      addReport(target,ledger,links.get(c.id),month);
      for(const cut of next)target.forecast=add(target.forecast,cut.amount);
    }
    for(const cut of next)cuts.push({...cut,id:c.id,name:c.name});
    rows.push(row);
  }
  rows.sort((a,b)=>b.overdue-a.overdue||b.balance-a.balance||b.paid-a.paid||a.name.localeCompare(b.name,'es')||a.id.localeCompare(b.id));
  cuts.sort((a,b)=>a.due.localeCompare(b.due)||a.name.localeCompare(b.name,'es'));
  const page=Math.min(requested,Math.max(0,Math.ceil(rows.length/20)-1));
  return {today,year,month,q,view,currency,codes,client,page,total,rows,cuts,missing};
}

// Excel treats user-supplied names beginning with =, +, @, or - as formulas even in quoted fields.
const csvCell=value=>{
  let s=String(value).replace(/[\u0000-\u001f\u007f]/g,' ');
  if(/^[\s\u200B-\u200F\uFEFF]*[=+@\-＝＋＠－]/u.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
function decimal(n){return Math.floor(n/100)+'.'+String(n%100).padStart(2,'0');}
export function financeCsv(report){
  requireThat(!report.missing.length,'Completa la verificación de los negocios antes de exportar.',503);
  const {year,month,today,currency,rows}=report;
  const data=[['Negocio','Moneda','Año','Mes','Cobrado período','Cobrado año','Saldos al','Saldo','Vencido','En revisión','Próximos cortes Web y Maps',
    ...Object.values(financeServices),...Array.from({length:12},(_,i)=>year+'-'+String(i+1).padStart(2,'0'))]];
  for(const r of rows)data.push([r.name,currency,year,month||'Todo el año',decimal(r.paid),decimal(r.annual),today,
    ...[r.balance,r.overdue,r.pending].map(value=>r.hasLedger?decimal(value):''),decimal(r.forecast),
    ...Object.keys(financeServices).map(key=>decimal(r.services[key]||0)),...r.months.map(decimal)]);
  return '\uFEFF'+data.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}

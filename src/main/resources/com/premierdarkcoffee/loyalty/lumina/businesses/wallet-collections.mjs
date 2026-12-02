import { requireAgency } from '../access/accounts.mjs';
import { integer, isBillingDate, isId, Problem, requireThat, text } from '../shared/domain.mjs';

export const collectionViews = {open:'Con saldo',overdue:'Vencidos',today:'Vencen hoy',upcoming:'Por vencer',transfers:'Transferencias por revisar',unverified:'Por confirmar'};
const amount = value => Number.isSafeInteger(value) && value>=0;
const byName = new Intl.Collator('es-EC',{sensitivity:'base'});

function collectionState(report) {
  const ledger=report?.walletBilling;
  if(!ledger || !isBillingDate(report.today) || typeof report.currency!=='string' || !/^[A-Z]{3}$/.test(report.currency) ||
    !amount(ledger.balanceMinor) || !amount(ledger.overdueMinor) || ledger.overdueMinor>ledger.balanceMinor)return 'unverified';
  const cut=ledger.nextCut;
  if(!ledger.balanceMinor)return cut===null ? 'settled' : 'unverified';
  if(!cut || !isId(cut.invoiceId) || !Number.isSafeInteger(cut.invoiceCount) || cut.invoiceCount<1 ||
    !isBillingDate(cut.dueOn) || !amount(cut.remainingMinor) || !cut.remainingMinor || cut.remainingMinor>ledger.balanceMinor)return 'unverified';
  if(cut.dueOn<report.today)return ledger.overdueMinor>=cut.remainingMinor ? 'overdue' : 'unverified';
  if(ledger.overdueMinor)return 'unverified';
  return cut.dueOn===report.today ? 'today' : 'upcoming';
}

export async function agencyCollections(db,wallets,actor,params,company='') {
  requireAgency(actor);
  const q=text(params.get('q')||'','negocio',0,100),view=params.get('view')||'open';
  requireThat(Object.hasOwn(collectionViews,view),'Elige un filtro de cobros válido.');
  const requested=integer(params.get('page')||'0','página',{max:100000});
  // Keep past Wallet users in scope even if access was subsequently suspended or closed.
  const candidates=()=>db.all(`SELECT c.id,c.name,c.loyalty_tenant FROM companies c
    WHERE (?='' OR c.id=?) AND instr(search_text(c.name),search_text(?))>0 AND
    (c.loyalty_tenant IS NOT NULL OR EXISTS(SELECT 1 FROM wallet_schedules w WHERE w.company_id=c.id AND w.consent_on IS NOT NULL)
     OR EXISTS(SELECT 1 FROM company_services s WHERE s.company_id=c.id AND s.service='WALLET' AND s.status='ACTIVE'))
    ORDER BY c.id`,company,company,q);
  const businesses=candidates(), linked=businesses.filter(row=>isId(row.loyalty_tenant)), reports=new Map();
  for(let i=0;i<linked.length;i+=50){
    const batch=linked.slice(i,i+50);
    try {
      const balances=await wallets.collectionBalances(actor,batch.map(b=>b.loyalty_tenant));
      const byTenant=new Map(balances.map(row=>[row.tenant,row]));
      for(const business of batch)reports.set(business.id,byTenant.get(business.loyalty_tenant));
    } catch(error) {
      if(!(error instanceof Problem) || ![404,429,502,503,504].includes(error.status))throw error;
    }
  }
  const rows=[],totals=new Map(),counts={open:0,overdue:0,today:0,upcoming:0,transfers:0,unverified:0};
  let missingTransfers=0;
  // Recheck the company-to-tenant association after waiting for the billing engine.
  for(const business of linked.length?candidates():businesses){
    const report=reports.get(business.id);
    const verified=report && report.tenant===business.loyalty_tenant;
    const state=verified ? collectionState(report) : 'unverified';
    const pending=verified && amount(report.pendingTransfers)?report.pendingTransfers:null;
    if(pending===null)missingTransfers++;
    if(pending>0){
      counts.transfers++;
      if(view==='transfers')rows.push({id:business.id,name:business.name,state:'transfers',pending});
    }
    if(state==='settled')continue;
    counts[state]++;
    if(state!=='unverified')counts.open++;
    if(state!==view && !(view==='open' && state!=='unverified'))continue;
    const row={id:business.id,name:business.name,state,pending};
    if(state!=='unverified'){
      const {walletBilling:ledger,currency}=report;
      Object.assign(row,{currency,due:ledger.nextCut.dueOn,first:ledger.nextCut.remainingMinor,balance:ledger.balanceMinor,overdue:ledger.overdueMinor});
      const sum=totals.get(currency)||{currency,balance:0,overdue:0};
      sum.balance+=row.balance;
      sum.overdue+=row.overdue;
      requireThat(amount(sum.balance) && amount(sum.overdue),'No pudimos verificar el total de los cobros.',503);
      totals.set(currency,sum);
    }
    rows.push(row);
  }
  const order={overdue:0,today:1,upcoming:2,unverified:3,transfers:4};
  rows.sort((a,b)=>order[a.state]-order[b.state] || (a.due||'').localeCompare(b.due||'') || byName.compare(a.name,b.name) || a.id.localeCompare(b.id));
  const size=20,total=rows.length,page=Math.min(requested,Math.max(0,Math.ceil(total/size)-1));
  return {q,view,company,page,size,total,counts,missingTransfers,totals:[...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)),rows:rows.slice(page*size,(page+1)*size)};
}

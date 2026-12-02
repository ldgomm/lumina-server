import { dateOnly, localDay, Problem, requireThat } from '../shared/domain.mjs';
import { firstPackageStatement, nextCut, selectionStart, walletLine } from './calendar.mjs';
import { estimatedBranchCount, needsBranchCensus, standardIds, trialChoice, visibleContracts } from './trial.mjs';
import { contractsFor } from './billing.mjs';
import { subscriptionStatus } from './subscription-status.mjs';

const minor=value=>Number.isSafeInteger(value)&&value>=0;

export const upcomingCut=(today=localDay())=>nextCut(today);

export const firstWalletCut = '2026-12-01';

export function walletCutPeriod(month, today=localDay()) {
  const latest=upcomingCut(today);
  const cut=month==null || month==='' ? latest : dateOnly(month+'-01','el mes del corte');
  requireThat(cut>=firstWalletCut && cut<=latest,'Selecciona un corte disponible.');
  return {cut,latest};
}

// Bills are already posted. A missing forecast does not invalidate a confirmed ledger.
export function walletCutAmounts(outlook) {
  const expected=outlook.referenceAvailable===false ? null : outlookAmounts(outlook).walletMinor;
  const unknown={expected,issued:null,paid:null,pending:null};
  if(!Array.isArray(outlook.bills))return unknown;
  let issued=0,paid=0;
  for(const bill of outlook.bills){
    if(!bill || (bill.void!==undefined && typeof bill.void!=='boolean'))return unknown;
    if(bill.void)continue;
    if(!minor(bill.issued) || !minor(bill.paid) || bill.paid>bill.issued)return unknown;
    issued+=bill.issued;
    paid+=bill.paid;
  }
  if(!minor(issued) || !minor(paid))return unknown;
  return {expected,issued,paid,pending:issued-paid};
}

export function outlookAmounts(outlook) {
  function total(field){
    if(!outlook?.available || !Array.isArray(outlook.lines) || !outlook.lines.every(line=>minor(line?.[field])))return null;
    const sum=outlook.lines.reduce((amount,line)=>amount+line[field],0);
    return minor(sum)?sum:null;
  }
  return {walletMinor:total('walletMinor'),otherMinor:total('otherMinor')};
}

export async function accountOutlook(db,wallets,actor,company,today=localDay(),selectedCut=null) {
  const cut=selectedCut||upcomingCut(today);
  const unknown={cut,lines:[],available:false};
  if(!company.loyalty_tenant) {
    const scheduled=db.get('SELECT 1 FROM wallet_schedules WHERE company_id=? AND consent_on IS NOT NULL LIMIT 1',company.id);
    return {cut,lines:[],available:!scheduled,referenceAvailable:!scheduled && cut===upcomingCut(today),bills:scheduled?null:[]};
  }
  try {
    const forecast=await wallets.outlook(actor,company,selectedCut);
    const stored=db.get('SELECT revision FROM wallet_calendar_sync WHERE company_id=?',company.id);
    if(forecast?.cut!==cut)return unknown;
    if(!Array.isArray(forecast.lines) || forecast.lines.some(line=>!minor(line?.walletMinor)) || !Number.isSafeInteger(forecast.revision) ||
       (cut===upcomingCut(today) && stored && stored.revision!==forecast.revision)){
      return selectedCut ? {...unknown,today:forecast.today,bills:forecast.bills} : unknown;
    }
    const historical=selectedCut && cut<upcomingCut(today);
    if(historical && !forecast.lines.length && forecast.referenceAvailable!==true)return {...forecast,available:true,referenceAvailable:false};
    return {...forecast,available:true};
  } catch(e){
    if(!(e instanceof Problem)||![404,409,502,503].includes(e.status))throw e;
    return unknown;
  }
}

// The native quote authorizes the cost of the branch. The account forecast is a separate estimate.
export async function branchOpeningSummary(db,wallets,actor,company,offer,reviewRevision,today=localDay()) {
  if(!offer){
    const status=subscriptionStatus(db,company.id,{today});
    if(status.key==='TRIAL_ACTIVE' && status.trial?.lastDay)return {trialThrough:status.trial.lastDay};
    if(['ACTIVE','ENDING'].includes(status.key) && status.rate && !status.rate.perBranch)return {fixedPlan:status.planName};
    return {};
  }
  // At the exact renewal instant this branch belongs to the regular census. A trial offer
  // already contains the first bill for both rosters, rounded by the billing engine.
  if(offer.inBase===true || offer.kind==='AFTER_TRIAL')return {};
  if(offer.inBase!==false || !minor(offer.amountMinor) || offer.cut!==upcomingCut(today))return {estimatePending:true};
  const forecast=await accountOutlook(db,wallets,actor,company,today);
  if(!forecast.available || forecast.revision!==reviewRevision || !Number.isSafeInteger(forecast.branches) ||
     forecast.branches<1 || forecast.branches+1!==offer.branchesAfter)return {estimatePending:true};
  const {walletMinor:beforeMinor}=outlookAmounts(forecast);
  if(beforeMinor===null || !minor(beforeMinor+offer.amountMinor))return {estimatePending:true};
  return {cut:forecast.cut,beforeMinor,afterMinor:beforeMinor+offer.amountMinor};
}

export function withPeriodBranches(contracts,outlook,today=localDay(),liveCount=null) {
  const history=outlook?.available?outlook.branchHistory:null;
  const complete=Array.isArray(history) && history.every(b=>b && /^\d{4}-\d{2}-\d{2}$/.test(b.on) &&
    Number.isSafeInteger(b.count) && b.count>0) && (outlook.branches===undefined ? history.length>0 :
    history.reduce((sum,b)=>sum+b.count,0)===outlook.branches);
  const roster=liveCount??(outlook?.available?outlook.branches:null);
  return contracts.map(c=>{
    if(!needsBranchCensus(c))return c;
    let count=null;
    if(c.starts_on>today)count=estimatedBranchCount(c,roster);
    else if(complete){
      const atStart=history.reduce((sum,b)=>sum+(b.on<=c.starts_on?b.count:0),0);
      count=c.starts_on===c.schedule_start?Math.max(c.initial_branches||1,atStart):atStart;
    }
    return {...c,period_branches:count};
  });
}
export async function pricedContracts(db,wallets,actor,company,contracts,account=null) {
  const today=localDay();
  const census=contracts.filter(needsBranchCensus);
  if(!census.length)return contracts;
  const needHistory=census.some(c=>c.starts_on<=today);
  const outlook=needHistory || !account ? await accountOutlook(db,wallets,actor,company,today) : null;
  return withPeriodBranches(contracts,outlook,today,account?.branchCount);
}
// Only combine prices that apply on the same day. Monthly and yearly amounts
// are independent commitments; a job is shown once, at its agreed price.
function ratesAfterChange(contracts,changes,outlook) {
  const day=changes[0]?.start;
  if(!day||!outlook.available||changes.some(c=>c.start!==day))return null;
  if((outlook.legacyActive||outlook.lines.some(line=>line.walletMinor>0))&&!contracts.some(c=>walletLine(c)&&c.starts_on<=day&&day<c.ends_before))return null;
  const groups=new Map(),seen=new Set();
  let estimatedBranches=false;
  function add(term,amount){
    const group=groups.get(term)||{term,amount:0,pending:false};
    if(amount===null)group.pending=true;else group.amount+=amount;
    groups.set(term,group);
  }
  for(const c of contracts){
    if(c.cancelled_at||c.term!=='MONTHLY'||c.starts_on>day||changes.some(change=>change.replaces===c.id||change.hasWallet&&walletLine(c)))continue;
    let price=c.agreed_minor;
    if(c.ends_before<=day){
      if(!c.schedule_id||!c.consent_on||c.stop_on&&c.stop_on<=day)continue;
      if(standardIds.includes(c.plan_id)){
        price=Number.isSafeInteger(outlook.branches)&&c.monthly_minor!=null?c.monthly_minor*outlook.branches:null;
        estimatedBranches=true;
      }
    }
    if(c.schedule_id){if(seen.has(c.schedule_id))continue;seen.add(c.schedule_id);}
    add(c.months===12?'por año':'por mes',price);
  }
  for(const change of changes)add(change.term,change.amount);
  return {day,estimatedBranches,groups:[...groups.values()]};
}

export function planComparison(db,company,order,outlook,today=localDay()) {
  const contracts=visibleContracts(withPeriodBranches(contractsFor(db,company.id),outlook,today));
  const current=contracts.filter(c=>!c.cancelled_at && c.starts_on<=today && today<c.ends_before);
  const trial=trialChoice(db,company.id,today).enabled;
  const changes=order.lines.map(line=>{
    const start=line.starts_on||selectionStart(db,order,line,today);
    const priced=line.unit_minor!==null;
    const count=standardIds.includes(line.plan_id)?(line.branchCount||order.initial_branches||1):1;
    const amount=priced?line.unit_minor*line.units*count:null;
    const scheduled=walletLine(line)&&line.term==='MONTHLY'&&line.starts_on&&priced;
    let bill=null;
    if(scheduled){
      const other=(line.wallet==='GIFT'?line.unit_minor:(line.other_minor||0))*line.units;
      const end=line.ends_before;
      bill=firstPackageStatement(start,line.unit_minor*line.units,other,count,end,line.months);
    }
    return {name:line.name,term:line.months===12?'por año':line.term==='MONTHLY'?'por mes':'por este trabajo',start,requested:!line.starts_on,amount,bill,hasWallet:walletLine(line),replaces:line.renewal_of};
  });
  const switchAt=order.start_when==='NEXT_MONTH'?changes.find(change=>change.hasWallet&&!change.requested)?.start:null;
  const retained=outlook.lines.filter(line=>!switchAt||line.from<switchAt);
  const known=retained.every(line=>minor(line.otherMinor))
    ? retained.reduce((sum,row)=>sum+row.walletMinor+row.otherMinor,0)+changes.reduce((sum,row)=>sum+(row.bill?.cut===outlook.cut?row.bill.amount:0),0)
    : null;
  const separate=[...new Set([
    ...current.filter(c=>!c.schedule_id&&!walletLine(c)).map(c=>c.name),
    ...changes.filter(c=>!c.bill&&c.start<=outlook.cut).map(c=>c.name)
  ])];
  return {today,current,trial,changes,outlook,known,separate,switchAt,rates:ratesAfterChange(contracts,changes,outlook)};
}

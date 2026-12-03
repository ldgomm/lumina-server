import { localDay } from '../shared/domain.mjs';
import { transferCoverage } from '../billing/transfer-updates.mjs';

// Older Wallet servers return invoice pages without the account-wide Wallet totals.
function legacyDues(account,today) {
  const rows=account?.invoices||[], cuts=new Map();
  const complete=!account?.offset && (account?.summary?.invoiceCount!=null
    ? rows.length===account.summary.invoiceCount : rows.length<100);
  for(const row of rows){
    if(!row.walletDue || row.status==='VOID' || !(row.remainingMinor>0) || !row.dueOn)continue;
    const cut=cuts.get(row.dueOn)||{dueOn:row.dueOn,remainingMinor:0,overdue:false};
    cut.remainingMinor=row.walletCutMinor??(cut.remainingMinor+row.remainingMinor);
    cut.overdue ||= row.status==='OVERDUE' || row.dueOn<today;
    cuts.set(row.dueOn,cut);
  }
  const open=[...cuts.values()].sort((a,b)=>a.dueOn.localeCompare(b.dueOn));
  const late=open.filter(cut=>cut.overdue);
  const known=Array.isArray(account?.invoices)&&complete&&rows.every(r=>r.status==='VOID' || r.remainingMinor===0 ||
    typeof r.walletDue==='boolean' && Number.isSafeInteger(r.remainingMinor) && r.remainingMinor>=0);
  const first=open[0];
  if(first && known){
    const invoices=rows.filter(row=>row.walletDue && row.status!=='VOID' && row.remainingMinor>0 && row.dueOn===first.dueOn);
    if(invoices.every(row=>transferCoverage(row.remainingMinor,row.pendingMinor)) &&
       invoices.reduce((n,row)=>n+row.remainingMinor,0)===first.remainingMinor){
      first.pendingMinor=invoices.reduce((n,row)=>n+row.pendingMinor,0);
    }
  }
  const sum=known?rows.reduce((total,r)=>total+(r.walletDue&&r.status!=='VOID'?r.remainingMinor:0),0):null;
  return {cut:first,balanceMinor:Number.isSafeInteger(sum)?sum:null,overdueMinor:complete?late.reduce((total,cut)=>total+cut.remainingMinor,0):null,
    hasOverdue:late.length>0};
}

export function walletDues(account) {
  const today=account?.today||localDay(), ledger=account?.walletBilling;
  const {cut,balanceMinor,overdueMinor,hasOverdue}=ledger
    ? {cut:ledger.nextCut,balanceMinor:Number.isSafeInteger(ledger.balanceMinor)&&ledger.balanceMinor>=0?ledger.balanceMinor:null,
        overdueMinor:ledger.overdueMinor,hasOverdue:ledger.overdueMinor>0}
    : legacyDues(account,today);
  const access=account?.access;
  const suspendedForDebt=Boolean(access?.overdueSuspension && hasOverdue);
  // The native service also suspends card operations when an otherwise open account has no plan.
  const inactive=access?.state==='ACTIVE' && access.effectiveState==='SUSPENDED' && access.walletSubscriptionState==='INACTIVE' && !access.overdueSuspension;
  const restricted=!suspendedForDebt && !inactive && Boolean(access?.overdueSuspension ||
    ['SUSPENDED','CLOSED'].includes(access?.state) || ['SUSPENDED','CLOSED'].includes(access?.effectiveState));
  const coverage=transferCoverage(cut?.remainingMinor,cut?.pendingMinor);
  const review=coverage?.pending ? {...coverage,otherCharges:balanceMinor>cut.remainingMinor,
    coversBalance:coverage.available===0 && balanceMinor===cut.remainingMinor} : null;
  return {today,cut,balanceMinor,overdueMinor,hasOverdue,suspendedForDebt,restricted,inactive,review};
}

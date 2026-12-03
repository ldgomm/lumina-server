import { localDay } from '../shared/domain.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { serviceState } from '../businesses/services.mjs';
import { estimatedBranchCount, lastTrialDay, nativeConsent, paidFrom, standardIds, trialChoice } from './trial.mjs';
import { periodEnd } from './calendar.mjs';
import { walletDues } from './wallet-balance.mjs';

// Schedules keep the original activation even after the calendar opens a new contract period.
function agreements(db, company, today) {
  const rows = db.all(`SELECT s.name, s.starts_on AS start, s.ends_before AS stop, s.next_period AS renewal,
      coalesce(b.months,1) AS months,s.amount_minor AS price,s.plan_id AS id,p.term,s.initial_branches FROM wallet_schedule_offers s JOIN plans p ON p.id=s.plan_id
      LEFT JOIN plan_billing b ON b.plan_id=p.id
      WHERE s.company_id=? AND s.consent_on IS NOT NULL AND (s.ends_before IS NULL OR s.starts_on<s.ends_before)
    UNION ALL SELECT l.name,c.starts_on,
      CASE WHEN c.cancelled_at IS NULL THEN c.ends_before ELSE min(c.ends_before,date(c.cancelled_at,'-5 hours')) END,
      NULL,coalesce(b.months,1),c.agreed_minor,c.plan_id,l.term,o.initial_branches FROM contracts c JOIN package_order_lines l ON l.id=c.order_line_id AND l.company_id=c.company_id
      LEFT JOIN plan_billing b ON b.plan_id=c.plan_id
      JOIN package_orders o ON o.id=l.order_id
      WHERE c.company_id=? AND c.schedule_id IS NULL AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?)
      AND (l.wallet<>'NONE' OR EXISTS(SELECT 1 FROM json_each(l.items_json) i WHERE json_extract(i.value,'$.service')='WALLET'))
    ORDER BY start DESC`,company,company,paidFrom).filter(row=>!row.stop || row.stop>row.start);
  const current=rows.find(row=>row.start<=today && (!row.stop || today<row.stop));
  const scheduled=rows.filter(row=>row.start>today).at(-1);
  const ended=rows.filter(row=>row.stop && row.stop<=today).sort((a,b)=>b.stop.localeCompare(a.stop))[0];
  if(current?.renewal) {
    current.renewalStopped=Boolean(current.stop);
    while(current.renewal<=today) current.renewal=periodEnd(current.renewal,current.months);
    if(current.stop && current.renewal>=current.stop) current.renewal=null;
  }
  return {current,scheduled,ended};
}

function savedAgreement(account,today) {
  const p=account?.membership?.plan;
  if(!nativeConsent(p?.walletAgreement))return null;
  return {name:p.name,start:p.walletAgreement.activationOn,stop:p.walletEndsOn??null,
    renewal:p.recurring&&!p.walletEndsOn&&account.membership.coveredUntil>today?account.membership.coveredUntil:null,
    months:p.intervalMonths,price:p.feeMinor,perBranch:true,renewalStopped:Boolean(p.walletEndsOn&&!p.recurring)};
}

function agreementRate(plan, branches) {
  if(!Number.isSafeInteger(plan?.price) || plan.price<0)return null;
  return {minor:plan.price,months:plan.months,once:plan.term==='ONE_OFF',
    perBranch:Boolean(plan.perBranch || standardIds.includes(plan.id)),branches};
}

export function subscriptionStatus(db,company,{account=null,unavailable=false,today=localDay()}={}) {
  const trial=trialChoice(db,company,today);
  const {current,scheduled,ended}=agreements(db,company,today);
  const saved=savedAgreement(account,today);
  const previous=db.get('SELECT legacy_until FROM wallet_choices WHERE company_id=?',company)?.legacy_until;
  const legacy=saved && saved.start<=today && (!saved.stop || today<saved.stop) ? saved :
    previous>today ? {name:'Acuerdo de Wallet',start:null,stop:previous} : null;
  const prepaid=(!current && scheduled) ? db.get(`SELECT name,starts_on AS start,ends_before AS stop FROM wallet_prepaid_coverage
    WHERE company_id=? AND starts_on<=? AND ends_before>? ORDER BY ends_before DESC LIMIT 1`,company,today,today) : null;
  const plan=current||prepaid||legacy;
  const upcoming=scheduled||(!plan&&saved?.start>today?saved:null);
  const past=ended||(!plan&&saved?.stop&&saved.stop<=today?saved:null);
  const dues=walletDues(account);
  const business=operationState(db,company);
  const access=serviceState(db,company,'WALLET')==='ACTIVE';
  const syncing=Boolean(db.get('SELECT 1 FROM wallet_calendar_sync WHERE company_id=? AND sent<revision',company));
  const eligible=trial.available && !saved && !plan && !past && (!upcoming || upcoming.start===trial.endsBefore);
  let key;
  if(business!=='ACTIVE')key='BUSINESS_BLOCKED';
  else if(dues.suspendedForDebt)key='SUSPENDED_DEBT';
  else if(dues.restricted)key='RESTRICTED';
  else if(dues.hasOverdue)key='OVERDUE';
  else if(dues.cut?.remainingMinor>0)key='PAYMENT_DUE';
  else if(unavailable || !plan&&!upcoming&&!past&&account?.access?.walletSubscriptionState==='ACTIVE')key='UNVERIFIED';
  else if(syncing)key='SYNCING';
  else if(eligible && trial.used)key=trial.enabled?(dues.inactive?'ACCESS_PAUSED':'TRIAL_ACTIVE'):'TRIAL_PAUSED';
  else if(plan)key=!access||dues.inactive?'ACCESS_PAUSED':plan.stop?'ENDING':'ACTIVE';
  else if(upcoming)key='SCHEDULED';
  else if(past)key='ENDED';
  else if(eligible)key='TRIAL_AVAILABLE';
  else if(trial.used && !trial.available && !previous)key='TRIAL_ENDED';
  else key='INACTIVE';
  const branches=Number.isSafeInteger(account?.branchCount)&&account.branchCount>0?account.branchCount:null;
  const rate=agreementRate(plan,branches);
  const scheduledRate=upcoming && agreementRate(upcoming,estimatedBranchCount({
    starts_on:upcoming.start,schedule_start:upcoming.start,initial_branches:upcoming.initial_branches
  },branches));
  const trialPeriod=eligible || key==='TRIAL_ENDED';
  const addition=account?.nextBranchCharge;
  const branchCut=addition?.amountMinor>0&&addition.branchCount>0?addition.cutOn:null;
  const chargeOn=plan||upcoming||past ? [account?.nextWalletChargeOn,branchCut].filter(Boolean).sort()[0] : null;
  return {key,companyId:company,today,business,rate,scheduledRate:scheduledRate??null,trial:eligible?trial:null,planName:(plan||upcoming||past)?.name??null,
    startedOn:plan?.start??(trialPeriod?trial.startedOn:past?.start)??null,
    lastDay:plan?.stop?lastTrialDay(plan.stop):past&&!plan&&!upcoming?lastTrialDay(past.stop):trialPeriod?trial.lastDay:null,
    renewsOn:plan?.renewal??null,renewalStopped:Boolean(plan?.renewalStopped),scheduledOn:upcoming?.start??null,scheduledName:upcoming?.name??null,
    chargeOn:chargeOn??null,dueOn:dues.cut?.dueOn??null,paymentReview:dues.review,
    dueMinor:dues.hasOverdue?dues.overdueMinor:dues.cut?.remainingMinor??null,
    canOpen:access && (key==='TRIAL_ACTIVE' || ['ACTIVE','ENDING','PAYMENT_DUE','OVERDUE'].includes(key) && !dues.inactive),
    attention:['SUSPENDED_DEBT','OVERDUE','PAYMENT_DUE','BUSINESS_BLOCKED','RESTRICTED','UNVERIFIED'].includes(key)};
}

import { contentKind } from '../content/service-options.mjs';
import { event, localDay, nextMonth, now, requireThat, uuid } from '../shared/domain.mjs';
import { serviceArea } from './catalog.mjs';

export const monthStart = date => date.slice(0,7)+'-01';
export const nextCut = date => nextMonth(monthStart(date));
import { afterTrialStart, dirtyCalendar as dirty, estimatedBranchCount, paidFrom, setChoice, standardIds, trialChoice, walletLine } from './trial.mjs';
export {paidFrom,walletLine};
export function periodEnd(start,months=1) {
  if(months!==12)return nextCut(start);
  return start.endsWith('-01')?(Number(start.slice(0,4))+1)+start.slice(4):nextCut(start);
}
export function firstStatement(start, amount, end=null, months=1) {
  const from=start,cut=nextCut(from);
  const boundary=periodEnd(start,months);
  const stop=end&&end<boundary?end:boundary;
  const fullYear=months===12 && from===monthStart(from) && stop===boundary;
  const monthDays=(Date.parse(cut)-Date.parse(monthStart(from)))/86400000;
  const days=fullYear?monthDays:Math.max(0,(Date.parse(stop)-Date.parse(from))/86400000);
  const fee=fullYear?amount:Math.round(amount*days/(monthDays*months));
  return {cut,due:cut.slice(0,8)+'15',days,monthDays,amount:fee};
}


// Wallet and the other services are separate invoice lines. Round each line in cents.
export function firstPackageStatement(start,fee,other,branches,end,months) {
  const wallet=firstStatement(start,(fee-other)*branches,end,months);
  const services=firstStatement(start,other,end,months);
  return {...wallet,amount:wallet.amount+services.amount,walletMinor:wallet.amount,otherMinor:services.amount};
}

export function scheduledTrialPlan(contracts,firstPaidDay) {
  return contracts.find(c=>c.after_trial && c.consent_on && !c.cancelled_at && c.id===c.schedule_id &&
    c.starts_on===firstPaidDay && (!c.stop_on || c.starts_on<c.stop_on));
}

export function scheduledFirstCharge(plan,roster) {
  const perBranch=standardIds.includes(plan.plan_id);
  const count=perBranch?estimatedBranchCount(plan,roster):1;
  const fee=plan.monthly_minor, other=plan.other_minor;
  const valid=Number.isSafeInteger(fee)&&Number.isSafeInteger(other)&&other>=0&&fee>=other;
  const end=plan.stop_on && plan.stop_on<plan.ends_before?plan.stop_on:plan.ends_before;
  const cut=nextCut(plan.starts_on);
  if(!valid || count===null)return {cut,due:cut.slice(0,8)+'15',amount:null,perBranch,count};
  const first=firstPackageStatement(plan.starts_on,fee,other,count,end,plan.months);
  const rate=(fee-other)*count+other;
  const nextFull=first.days<first.monthDays && (!plan.stop_on || periodEnd(cut,plan.months)<=plan.stop_on)
    ? nextCut(cut) : null;
  return {...first,perBranch,count,unit:fee-other,rate,nextFull};
}

// Accepted fixed-term contracts continue through their exclusive end. A recurring
// plan can be replaced at the first uncommitted calendar cut.
export function coveredThrough(db,company,day){
  let end=day;
  const periods=db.all('SELECT starts_on,ends_before FROM wallet_prepaid_coverage WHERE company_id=? AND ends_before>? ORDER BY starts_on',company,day);
  for(const p of periods){if(p.starts_on>end)break;if(p.ends_before>end)end=p.ends_before;}
  return end;
}
export function selectionStart(db, order, line, today=localDay()) {
  if(order.after_trial)return afterTrialStart(db,order.company_id,today);
  if(line.renewal_of) {
    const previous=db.get('SELECT ends_before FROM contracts WHERE id=? AND company_id=? AND cancelled_at IS NULL',line.renewal_of,order.company_id);
    if(previous)return previous.ends_before;
  }
  let start=order.start_when==='NEXT_MONTH'?nextCut(today):today;
  if(order.start_when==='NEXT_MONTH') {
    const wanted=new Set(line.items.map(i=>contentKind(i.service)));
    const fixed=db.all(`SELECT c.ends_before,i.service,o.rolling_wallet,date(o.accepted_at,'-5 hours') AS accepted_on,ws.consent_on FROM contracts c JOIN plan_items i ON i.plan_id=c.plan_id LEFT JOIN wallet_schedules ws ON ws.id=c.schedule_id LEFT JOIN package_order_lines l ON l.id=c.order_line_id LEFT JOIN package_orders o ON o.id=l.order_id
      WHERE c.company_id=? AND c.cancelled_at IS NULL AND c.starts_on<=? AND c.ends_before>?
        AND (i.service='WALLET' OR EXISTS(SELECT 1 FROM plans p WHERE p.id=c.plan_id AND p.term='MONTHLY'))`,order.company_id,today,start);
    for(const period of fixed){
      if(period.service==='WALLET' && !period.consent_on && !period.rolling_wallet && (period.accepted_on||'')<paidFrom)continue;
      if(wanted.has(contentKind(period.service)) && period.ends_before>start)start=period.ends_before;
    }
    if(walletLine(line) && order.wallet_not_before && order.wallet_not_before>start)start=order.wallet_not_before;
  }
  return walletLine(line)?coveredThrough(db,order.company_id,start):start;
}
export function addSchedule(db,actor,company,contract,line,order) {
  const start=line.starts_on;
  const overlapping=db.all('SELECT * FROM wallet_schedules WHERE company_id=? AND consent_on IS NOT NULL AND (ends_before IS NULL OR starts_on<ends_before AND ends_before>?) ORDER BY starts_on',company.id,start);
  const previous=overlapping[0];
  if(overlapping.length) {
    const old=overlapping[0];
    requireThat(order.start_when==='NEXT_MONTH' && overlapping.length===1 && old.starts_on<start && old.plan_id!==line.plan_id,
      'Ya tienes Wallet para estas fechas. Elige un paquete distinto para el próximo mes o agrega solo el servicio que necesitas.',409);
    db.run('UPDATE wallet_schedules SET ends_before=? WHERE id=?',start,old.id);
  }
  // Seasonal prices apply only to their accepted period.
  const end=line.campaign?line.ends_before:null;
  db.run('INSERT INTO wallet_schedules(id,company_id,plan_id,starts_on,ends_before,next_period,amount_minor,units,owner_id,replaces_id,prior_end,other_minor,consent_on,initial_branches) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    contract,company.id,line.plan_id,start,end,line.ends_before,line.unit_minor*line.units,line.units,actor.id,previous?.id??null,previous?.ends_before??null,(line.wallet==='GIFT'?line.unit_minor:line.other_minor||0)*line.units,localDay(new Date(order.accepted_at)),order.initial_branches||1);
  db.run('UPDATE contracts SET schedule_id=? WHERE id=?',contract,contract);
  dirty(db,company.id);
}
export function stopSchedule(db,company,schedule,day,review=null) {
  const row=db.get('SELECT * FROM wallet_schedules WHERE id=? AND company_id=?',schedule,company);
  requireThat(row,'Suscripción no encontrada.',404);
  const current=db.get('SELECT ends_before FROM contracts WHERE schedule_id=? AND starts_on<=? AND ends_before>? AND cancelled_at IS NULL',row.id,day,day);
  const future=row.starts_on>day;
  const end=future?row.starts_on:current?.ends_before||nextCut(day);
  if(review){
    // Replaying a completed decision must not touch the replacement or its predecessor.
    if(row.ends_before===review.until && (review.intent==='change' ? row.starts_on===review.until : row.starts_on<review.until) &&
      db.get("SELECT 1 FROM audit WHERE company_id=? AND subject='CONTRACT' AND subject_id=? AND action='RENOVACIÓN_DETENIDA'",company,row.id))return false;
    requireThat(review.intent===(future?'change':'renewal') && review.until===end && (!row.ends_before || row.ends_before>end),
      'El período de tu plan cambió. Revisa las fechas actuales y vuelve a confirmar.',409);
  }
  if(row.ends_before && row.ends_before<=end)return false;
  db.run('UPDATE wallet_schedules SET ends_before=? WHERE id=?',end,row.id);
  if(end===row.starts_on && row.replaces_id && row.starts_on>day){
    db.run('UPDATE wallet_schedules SET ends_before=? WHERE id=? AND company_id=? AND ends_before=?',row.prior_end,row.replaces_id,company,row.starts_on);
  }
  if(end===row.starts_on)db.run('UPDATE contracts SET cancelled_at=? WHERE schedule_id=? AND starts_on>=? AND cancelled_at IS NULL',now(),row.id,end);
  dirty(db,company);
  return true;
}
export function stopReviewedSchedule(db,actor,schedule,day,review) {
  if(stopSchedule(db,actor.company_id,schedule,day,review)){
    event(db,actor,actor.company_id,'CONTRACT',schedule,'RENOVACIÓN_DETENIDA','Solicitud del dueño.');
  }
}

export function pauseTrial(db,actor,review) {
  requireThat(actor.kind==='OWNER','Solo el dueño puede pausar la prueba.',403);
  db.transaction(()=>{
    const company=actor.company_id, day=localDay(), trial=trialChoice(db,company,day);
    const changed='Revisa el estado actual de tu prueba y de tu plan antes de confirmar la pausa.';
    requireThat(trial.available,changed,409);
    const next=db.get(`SELECT id FROM wallet_schedules WHERE company_id=? AND consent_on IS NOT NULL
      AND starts_on=? AND (ends_before IS NULL OR starts_on<ends_before)`,company,trial.endsBefore);
    const {continuation,until,schedule,revision}=review;
    const legacy=[continuation,until,schedule,revision].every(value=>value===undefined);
    if(legacy){
      requireThat(!next,changed,409);
    }else{
      requireThat(['keep','cancel','none'].includes(continuation),'Elige qué pasará con tu plan al pausar las tarjetas.');
      requireThat(until===trial.endsBefore && /^\d+$/.test(revision||''),changed,409);
      if(!trial.enabled && continuation==='cancel' && !next && schedule){
        const done=db.get(`SELECT 1 FROM wallet_schedules s JOIN audit a ON a.company_id=s.company_id AND a.subject='CONTRACT'
          AND a.subject_id=s.id AND a.action='RENOVACIÓN_DETENIDA' WHERE s.company_id=? AND s.id=? AND s.starts_on=? AND s.ends_before=s.starts_on`,company,schedule,until);
        if(done)return;
      }
      requireThat(continuation==='none' ? !next&&!schedule : next&&next.id===schedule,changed,409);
      if(!trial.enabled){
        requireThat(continuation!=='cancel',changed,409);
        return;
      }
      const current=db.get('SELECT revision FROM wallet_calendar_sync WHERE company_id=?',company);
      requireThat(String(current?.revision??0)===revision,changed,409);
      if(continuation==='cancel')stopReviewedSchedule(db,actor,schedule,day,{intent:'change',until});
    }
    // Both decisions commit together, before the new calendar is sent to Wallet.
    setChoice({...db,transaction:work=>work()},actor,'stop');
  });
}

export function queueServices(db,contract,day) {
  db.run('INSERT OR IGNORE INTO scheduled_services(contract_id,starts_on) VALUES(?,?)',contract,day);
}
export function applyDueServices(db,today=localDay()) {
  const due=db.all(`SELECT q.contract_id,c.company_id,c.plan_id,a.submitted_by FROM scheduled_services q JOIN contracts c ON c.id=q.contract_id
    JOIN package_order_lines l ON l.id=c.order_line_id JOIN package_orders a ON a.id=l.order_id
    LEFT JOIN business_controls b ON b.company_id=c.company_id
    WHERE q.applied=0 AND q.starts_on<=? AND c.ends_before>? AND c.cancelled_at IS NULL
    AND coalesce(b.state,'ACTIVE')='ACTIVE' AND b.pending_id IS NULL`,today,today);
  for(const row of due) {
    for(const {service} of db.all('SELECT service FROM plan_items WHERE plan_id=?',row.plan_id)) {
      const area=serviceArea(service); if(!area || area==='WALLET' && !db.get('SELECT 1 FROM package_orders o JOIN package_order_lines l ON l.order_id=o.id JOIN contracts c ON c.order_line_id=l.id WHERE c.id=? AND (o.rolling_wallet=1 OR date(o.accepted_at,\'-5 hours\')>=?)',row.contract_id,paidFrom))continue;
      db.run(`INSERT INTO company_services VALUES(?,?,'ACTIVE',?,?) ON CONFLICT(company_id,service) DO UPDATE SET status='ACTIVE'`,row.company_id,area,row.submitted_by,now());
    }
    db.run('UPDATE scheduled_services SET applied=1 WHERE contract_id=?',row.contract_id);
  }
}
export function advanceCalendar(db,today=localDay()) {
  db.transaction(()=>{
    // A closed business stops renewing. Explicit service choices survive a pause.
    for(const row of db.all(`SELECT s.id,s.company_id,s.starts_on,b.updated_at FROM wallet_schedules s JOIN business_controls b ON b.company_id=s.company_id
      WHERE b.state='CLOSED' AND (s.ends_before IS NULL OR s.ends_before>?)`,today)) {
      const closedOn=localDay(new Date(row.updated_at || now()));
      stopSchedule(db,row.company_id,row.id,closedOn);
    }
    for(const row of db.all('SELECT s.*,coalesce(b.months,1) months FROM wallet_schedules s LEFT JOIN plan_billing b ON b.plan_id=s.plan_id WHERE next_period<=? AND (ends_before IS NULL OR next_period<ends_before)',today)) {
      let start=row.next_period;
      while(start<=today && (!row.ends_before||start<row.ends_before)) {
        let end=periodEnd(start,row.months); if(row.ends_before && row.ends_before<end)end=row.ends_before;
        db.run(`INSERT INTO contracts(id,company_id,plan_id,agreed_minor,starts_on,ends_before,created_at,units,schedule_id,renewal_anchor)
          VALUES(?,?,?,?,?,?,?,?,?,?)`,uuid(),row.company_id,row.plan_id,row.amount_minor,start,end,now(),row.units,row.id,monthStart(start));
        start=end;
      }
      db.run('UPDATE wallet_schedules SET next_period=? WHERE id=?',start,row.id);
      dirty(db,row.company_id);
    }
    applyDueServices(db,today);
  });
}
export function calendarSnapshot(db,company) {
  const state=db.get('SELECT * FROM wallet_calendar_sync WHERE company_id=?',company);
  if(!state || state.sent===state.revision)return null;
  const entries=db.all(`SELECT s.id,s.plan_id,s.consent_on AS "consentOn",s.initial_branches AS "initialBranches",s.name,s.starts_on AS "startsOn",s.ends_before AS "endsBefore",s.amount_minor AS "feeMinor",s.next_period AS "billBefore",coalesce(b.months,1) months,s.other_minor AS "otherMinor"
    FROM wallet_schedule_offers s LEFT JOIN plan_billing b ON b.plan_id=s.plan_id WHERE s.company_id=? ORDER BY s.starts_on,s.id`,company);
  const paid=db.all('SELECT contract_id AS id,name,starts_on AS startsOn,ends_before AS endsBefore,0 AS feeMinor FROM wallet_prepaid_coverage WHERE company_id=? ORDER BY starts_on,ends_before',company);
  // Previously sold bundles may share coverage; one zero-charge interval suffices.
  const coverage=[];
  for(const interval of paid){
    const prior=coverage.at(-1);
    if(prior && interval.startsOn<prior.endsBefore)prior.endsBefore=prior.endsBefore>interval.endsBefore?prior.endsBefore:interval.endsBefore;
    else coverage.push(interval);
  }
  const fixed=db.all(`SELECT c.id,p.name,c.starts_on AS "startsOn",CASE WHEN c.cancelled_at IS NULL THEN c.ends_before ELSE max(c.starts_on,min(c.ends_before,date(c.cancelled_at,'-5 hours'))) END AS "endsBefore",c.ends_before AS "billBefore",date(o.accepted_at,'-5 hours') AS "consentOn"
    FROM contracts c JOIN plans p ON p.id=c.plan_id JOIN package_order_lines l ON l.id=c.order_line_id JOIN package_orders o ON o.id=l.order_id
    WHERE c.company_id=? AND c.schedule_id IS NULL AND l.wallet<>'NONE' AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?)`,company,paidFrom);
  const trial=trialChoice(db,company);
  // During a rolling trial the saved choice and deadline travel together. A retry of the same
  // revision must have identical contents even if delivery crosses the last free midnight.
  return {companyId:company,revision:state.revision,trialActive:trial.startedOn?trial.active:trial.enabled,trialEndsBefore:trial.endsBefore,
    entries:[...coverage.map(c=>({...c,billBefore:c.endsBefore,replacesLegacy:false})),...fixed.map(c=>({...c,feeMinor:0})),
      ...entries.map(({plan_id,...e})=>({...e,perBranch:standardIds.includes(plan_id)}))]};
}
export async function syncCalendars(db,remote,companyId=null) {
  const pending=db.all(`SELECT q.company_id,c.loyalty_tenant FROM wallet_calendar_sync q JOIN companies c ON c.id=q.company_id
    WHERE q.sent<q.revision AND c.loyalty_tenant IS NOT NULL` + (companyId?' AND q.company_id=?':''),...(companyId?[companyId]:[]));
  for(const row of pending) {
    const snapshot=calendarSnapshot(db,row.company_id);
    if(!snapshot)continue;
    try {
      const result=await remote(row.loyalty_tenant,'wallet-calendar',{method:'PUT',body:snapshot});
      if(result?.revision===snapshot.revision)db.run('UPDATE wallet_calendar_sync SET sent=max(sent,?) WHERE company_id=?',snapshot.revision,row.company_id);
    } catch { /* The durable revision stays pending for the next worker pass. */ }
  }
}
export function expiryAlerts(db,company,today=localDay()) {
  const limit=new Date(Date.parse(today)+7*86400000).toISOString().slice(0,10);
  const rows=db.all(`SELECT c.id,c.ends_before,p.name,i.service FROM contracts c JOIN plans p ON p.id=c.plan_id JOIN plan_items i ON i.plan_id=p.id
    WHERE c.company_id=? AND c.cancelled_at IS NULL AND p.term='MONTHLY' AND c.starts_on<=? AND c.ends_before>? AND c.ends_before<=?
    AND NOT EXISTS(SELECT 1 FROM wallet_schedules s WHERE s.id=c.schedule_id AND (s.ends_before IS NULL OR s.ends_before>c.ends_before))
    AND NOT EXISTS(SELECT 1 FROM contracts n WHERE n.company_id=c.company_id AND n.cancelled_at IS NULL AND n.starts_on=c.ends_before AND n.plan_id=c.plan_id)
    ORDER BY c.ends_before,p.name`,company,today,today,limit);
  const seen=new Set();
  return rows.filter(row=>{
    if(!['SOCIAL','WEB'].includes(serviceArea(row.service))||seen.has(row.id))return false;
    seen.add(row.id); return true;
  });
}

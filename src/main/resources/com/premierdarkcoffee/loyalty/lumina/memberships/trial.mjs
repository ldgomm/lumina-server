import { event, localDay, nextMonth, now, requireThat } from '../shared/domain.mjs';

export const paidFrom='2027-01-01';
export const nativeConsent=agreement=>Boolean(agreement && (agreement.activationOn>=paidFrom || agreement.version?.startsWith('wallet-') && agreement.version>='wallet-2026-11-29-'));
// The anniversary is the final free day in the business's local calendar.
export function trialEnd(start) {
  return new Date(Date.parse(nextMonth(start))+86400000).toISOString().slice(0,10);
}
export const lastTrialDay=end=>new Date(Date.parse(end)-86400000).toISOString().slice(0,10);
export const trialDate=day=>new Intl.DateTimeFormat('es-EC',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
export const walletLine=line=>['INCLUDED','GIFT'].includes(line.wallet)||line.items.some(i=>i.service==='WALLET');
export const walletOnly=line=>walletLine(line)&&line.items.every(i=>i.service==='WALLET');
export const trialMessage='Tu primer mes de Wallet es gratis. Puedes confirmar un plan para que empiece al día siguiente de la prueba.';
export const standardIds=['b32a3473-4d70-45ee-9937-9d702510a001','b32a3473-4d70-45ee-9937-9d702510a012'];
export const standards=standardIds.map((id,i)=>({id,name:i?'Wallet anual':'Wallet mensual',term:'MONTHLY',months:i?12:1,price_minor:i?5000:500,
  wallet:'INCLUDED',description:'Tarjetas, puntos y premios para tus clientes.',published:1,items:[{service:'WALLET',quantity:1}],other_minor:null}));
export function standardFor(plan){
  if(plan.term!=='MONTHLY' || plan.campaign || !walletOnly(plan))return null;
  return standards.find(s=>s.months===plan.months && s.price_minor===plan.price_minor);
}
export function trialOffer(plan,free){
  if(!free||!walletLine(plan))return plan;
  if(walletOnly(plan))return null;
  const price=plan.wallet==='GIFT'?plan.price_minor:plan.other_minor??null;
  return {...plan,items:plan.items.filter(i=>i.service!=='WALLET'),wallet:'NONE',price_minor:price,trialBundle:true};
}
export function trialChoice(db,company,day=localDay()){
  const choice=db.get('SELECT * FROM wallet_choices WHERE company_id=?',company);
  const period=db.get('SELECT started_on,ends_before FROM wallet_trials WHERE company_id=?',company);
  const priorPaid=Boolean(choice?.legacy_until || db.get(`SELECT 1 FROM wallet_schedules s WHERE s.company_id=? AND s.consent_on IS NOT NULL
    AND ((s.starts_on<=? AND (s.ends_before IS NULL OR s.starts_on<s.ends_before)) OR NOT EXISTS(
      SELECT 1 FROM contracts c JOIN package_order_lines l ON l.id=c.order_line_id JOIN package_orders o ON o.id=l.order_id WHERE c.id=s.id AND o.after_trial=1))
    UNION ALL SELECT 1 FROM package_orders o JOIN package_order_lines l ON l.order_id=o.id
    WHERE o.company_id=? AND o.after_trial=0 AND l.wallet<>'NONE' AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?) LIMIT 1`,company,day,company,paidFrom));
  const active=choice?Boolean(choice.trial_active):Boolean(db.get("SELECT 1 FROM company_services WHERE company_id=? AND service='WALLET' AND status='ACTIVE'",company));
  // A pre-upgrade activation is evidence of use even if no trial-choice row was saved.
  const endsBefore=period?.ends_before??(active || choice?.declined?paidFrom:null);
  const available=!priorPaid && (!endsBefore || day<endsBefore);
  return {enabled:available&&active,active,available,used:!!endsBefore,participated:active||Boolean(choice?.trial_active)||Boolean(period),declined:Boolean(choice?.declined),
    startedOn:period?.started_on??null,endsBefore,lastDay:endsBefore?lastTrialDay(endsBefore):null};
}
export function afterTrialStart(db,company,day=localDay()){
  const {endsBefore}=trialChoice(db,company,day);
  return endsBefore ? (endsBefore>day?endsBefore:day) : trialEnd(day);
}
export const inTrial=(db,company,day)=>Boolean(company && trialChoice(db,company,day).available);
export function setChoice(db,actor,action,reviewed=null){
  requireThat(actor.kind==='OWNER','Solo el dueño puede elegir la suscripción.',403);
  const company=actor.company_id, enable=action==='start';
  db.transaction(()=>{
    const day=localDay(),before=trialChoice(db,company,day),trial=before.available;
    requireThat(trial?['start','stop'].includes(action):action==='later',trial?trialMessage:'La prueba gratuita terminó. Elige mensual o anual para activar Wallet.',409);
    if(enable&&!before.used)requireThat(reviewed?.after_trial&&reviewed.company_id===company&&reviewed.lines.some(walletLine),
      'Elige tu plan y acepta los términos de uso y cobro antes de iniciar la prueba.',409);
    if(trial && !before.startedOn && (enable || before.endsBefore)){
      const first=before.endsBefore && db.get("SELECT date(activated_at,'-5 hours') AS day FROM company_services WHERE company_id=? AND service='WALLET'",company)?.day;
      db.run('INSERT INTO wallet_trials(company_id,started_on,ends_before) VALUES(?,?,?)',company,first&&first<=day?first:day,before.endsBefore||trialEnd(day));
    }
    if(trial?before.enabled===enable:before.declined)return;
    db.run('INSERT INTO wallet_choices(company_id,trial_active,declined) VALUES(?,?,?) ON CONFLICT(company_id) DO UPDATE SET trial_active=excluded.trial_active,declined=excluded.declined',
      company,Number(trial?enable:before.used),Number(!trial));
    if(trial){
      db.run("INSERT INTO company_services VALUES(?,'WALLET',?,?,?) ON CONFLICT(company_id,service) DO UPDATE SET status=excluded.status",company,enable?'ACTIVE':'SETUP',actor.id,now());
      dirtyCalendar(db,company);
    }
    event(db,actor,company,'WALLET',company,trial?(enable?'PRUEBA_ACTIVADA':'PRUEBA_DESACTIVADA'):'CONTINUACIÓN_POSPUESTA','','WALLET');
  });
}
// Show only the commercial part that was actually authorized. The original
// amounts and signed terms remain available on the individual agreement.
export function confirmedBranchCount(account) {
  const count=account?.branchCount;
  requireThat(Number.isSafeInteger(count)&&count>=1,'No pudimos confirmar cuántas sucursales tiene tu negocio. Vuelve a consultar antes de aceptar el precio de Wallet.',503);
  return count;
}
// Same-day acceptance fixes the first period's count. Advance consent uses the
// opening roster, with the signed count as its minimum (WalletCalendar.kt).
export function needsBranchCensus(c) {
  return standardIds.includes(c.plan_id) && c.schedule_start &&
    (c.starts_on!==c.schedule_start || c.consent_on && c.consent_on<c.schedule_start);
}
export function periodBranchCount(c) {
  return needsBranchCensus(c) ? c.period_branches??null : c.initial_branches||1;
}
export function estimatedBranchCount(c,roster) {
  if(!Number.isSafeInteger(roster) || roster<1)return null;
  return c.starts_on===c.schedule_start ? Math.max(c.initial_branches||1,roster) : roster;
}
export function visibleContracts(contracts){
  return contracts.flatMap(c=>{
    if(!walletLine(c))return [c];
    if(c.consent_on || c.rolling_wallet || (c.accepted_on||'')>=paidFrom){
      const count=standardIds.includes(c.plan_id)?periodBranchCount(c):1;
      return [{...c,agreed_minor:count===null?null:c.agreed_minor*count}];
    }
    if(walletOnly(c))return [];
    const others=c.catalog_other_minor!=null?c.catalog_other_minor*(c.units||1):c.other_minor>0?c.other_minor:null;
    return [{...c,wallet:'NONE',items:c.items.filter(i=>i.service!=='WALLET'),agreed_minor:c.wallet==='GIFT'?c.agreed_minor:others}];
  });
}
export function dirtyCalendar(db,company){
  db.run('INSERT INTO wallet_calendar_sync(company_id) VALUES(?) ON CONFLICT(company_id) DO UPDATE SET revision=revision+1',company);
}
export function paidWallet(db,company,day=localDay()){
  return Boolean(db.get(`SELECT 1 FROM wallet_choices WHERE company_id=? AND legacy_until>?
    UNION ALL SELECT 1 FROM wallet_schedules s WHERE company_id=? AND consent_on IS NOT NULL AND consent_on<=? AND (ends_before IS NULL OR ends_before>?) AND (starts_on<=? OR (starts_on<coalesce(ends_before,'9999-12-31') AND EXISTS(SELECT 1 FROM wallet_prepaid_coverage pc WHERE pc.company_id=s.company_id AND pc.starts_on<=? AND pc.ends_before>?)))
    UNION ALL SELECT 1 FROM contracts c JOIN package_order_lines l ON c.order_line_id=l.id JOIN package_orders o ON o.id=l.order_id
    WHERE c.company_id=? AND c.cancelled_at IS NULL AND c.schedule_id IS NULL AND l.wallet<>'NONE'
    AND (o.rolling_wallet=1 OR date(o.accepted_at,'-5 hours')>=?) AND c.starts_on<=? AND c.ends_before>? LIMIT 1`,company,day,company,day,day,day,day,day,company,paidFrom,day,day));
}

import {createHash} from 'node:crypto';
import {requireOwner} from '../access/accounts.mjs';
import {requireOperating} from '../businesses/control.mjs';
import {pauseChoice} from '../businesses/service-pause-state.mjs';
import {activationState,serviceCatalog} from '../businesses/services.mjs';
import {event,isId,localDay,now,requireThat} from '../shared/domain.mjs';
import {pauseEnded} from '../assistant/channels.mjs';
import {assistantPlan,stopAssistant} from './assistant-plan.mjs';
import {activePeriod} from './rates.mjs';
import {serviceHistory,stopService} from './service-checkout.mjs';
import {stopReviewedSchedule} from './calendar.mjs';
import {contractsFor} from './billing.mjs';
import {serviceArea} from './catalog.mjs';
import {standardIds,trialChoice,visibleContracts,walletLine} from './trial.mjs';

const same='El servicio o las fechas cambiaron. Revisa el estado actual antes de confirmar.';
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const active=(choice,day)=>choice?.action==='pause'&&choice.starts_on<=day;

function authorize(db,actor,service){
  requireOwner(actor);
  requireThat(Object.hasOwn(serviceCatalog,service),'Servicio no encontrado.',404);
  requireThat(db.get("SELECT 1 FROM accounts WHERE id=? AND company_id=? AND kind='OWNER' AND active=1 AND revision=?",
    actor.id,actor.company_id,actor.revision),'Vuelve a entrar con la cuenta del dueño.',403);
  requireOperating(db,actor.company_id);
}
function walletPeriod(db,company,today){
  const trial=trialChoice(db,company,today);
  const schedule=db.all(`SELECT s.id,s.name,s.starts_on,s.ends_before,s.amount_minor,s.plan_id,s.next_period,s.replaces_id,
      coalesce(p.months,1) AS months,s.other_minor,
      EXISTS(SELECT 1 FROM plan_items i WHERE i.plan_id=s.plan_id AND i.service<>'WALLET') AS shared,
      (SELECT c.ends_before FROM contracts c WHERE c.schedule_id=s.id AND c.company_id=s.company_id
        AND c.starts_on<=? AND c.ends_before>? AND c.cancelled_at IS NULL) AS period_end
    FROM wallet_schedule_offers s LEFT JOIN plan_billing p ON p.plan_id=s.plan_id
    WHERE s.company_id=? AND s.consent_on IS NOT NULL AND
      (s.ends_before IS NULL OR (s.ends_before>s.starts_on AND s.ends_before>?)) ORDER BY s.starts_on,s.id`,
    today,today,company,today);
  const inTrial=trial.available&&trial.endsBefore&&schedule.every(s=>s.starts_on>=trial.endsBefore);
  const s=schedule[0];
  const current=s?.starts_on<=today;
  const end=inTrial?trial.endsBefore:current?s.period_end:null;
  const cut=end&&current&&s.ends_before&&s.ends_before<end?s.ends_before:end;
  const sync=db.get('SELECT revision,sent FROM wallet_calendar_sync WHERE company_id=?',company);
  const previous=db.get("SELECT legacy_until FROM wallet_choices WHERE company_id=? AND legacy_until>?",company,today);
  const info={legacy:!!previous,end:cut,trial:!!inTrial,trialPaused:!!inTrial&&!trial.enabled,schedule,revision:sync?.revision??0,pending:sync?.sent<sync?.revision};
  // Cancelling a future replacement can restore the previous schedule.
  // Keep complex changes in their own reviewed workflow.
  if(!s)return {...info,needsReview:!inTrial};
  const included=s.shared?db.all("SELECT service FROM plan_items WHERE plan_id=? AND service<>'WALLET' ORDER BY service",s.plan_id)
    .map(row=>serviceCatalog[serviceArea(row.service)]?.name||'Otro servicio'):[];
  const shared=Boolean(s.shared||s.other_minor);
  const multiple=!!previous||schedule.length>1||(!current&&(!inTrial||s.starts_on!==cut||s.replaces_id));
  const renewal=!!(current&&cut&&(!s.ends_before||s.ends_before>cut));
  const reviewable=!!cut&&!multiple&&(!shared||included.length>0)&&(current?renewal:!!inTrial);
  return {...info,shared,included:[...new Set(included)],multiple,plan:s.name,price:s.amount_minor,perBranch:standardIds.includes(s.plan_id),
    months:s.months,renewal,needsReview:!reviewable&&(multiple||!cut||shared&&!included.length),
    stop:reviewable?{kind:'wallet',id:s.id,intent:current?'renewal':'change',until:cut}:null};
}
function agreement(db,actor,code,today){
  const company=actor.company_id;
  if(code==='WALLET')return walletPeriod(db,company,today);
  if(code==='AI'){
    const plan=assistantPlan(db,company,today),a=plan.agreement;
    const channels=db.get(`SELECT p.revision,p.enabled_since,p.connected,w.version,w.enabled
      FROM assistant_profiles p LEFT JOIN assistant_web_sites w USING(company_id) WHERE p.company_id=?`,company);
    const end=a?(a.stops_before||(plan.scheduled?a.starts_on:plan.cut)):plan.free?plan.endsBefore:null;
    return {channels,end,free:!a,legacy:!!plan.prior,trial:!!(plan.scheduled||plan.free),summary:plan.summary,
      paid:a?.id,price:a?.rate_minor,offer:a?.offer,trialBefore:plan.free?plan.endsBefore:null,
      ...(plan.metered?{promotion:plan.period.amount}:{}),
      stop:a&&!a.stops_before?{kind:'ai',id:a.id,until:end}:null};
  }
  const rows=serviceHistory(db,{id:company}).filter(row=>row.area===code&&row.status!=='CANCELLED');
  const direct=rows.find(r=>activePeriod(r,today));
  const work=rows.filter(r=>!r.months&&r.status!=='DELIVERED'&&!r.issued&&!r.pending)
    .map(r=>({id:r.id,amount:r.rate_minor*r.units}));
  const packages=visibleContracts(contractsFor(db,company,{activeOn:today}))
    .filter(c=>c.items.some(i=>serviceArea(i.service)===code))
    .map(c=>({id:c.id,name:c.name,until:c.ends_before,shared:walletLine(c)||c.items.some(i=>serviceArea(i.service)!==code),
      recurring:!!c.schedule_id&&!c.stop_on}));
  const future=db.all(`SELECT DISTINCT i.service FROM contracts c JOIN plan_items i ON i.plan_id=c.plan_id
    JOIN scheduled_services q ON q.contract_id=c.id AND q.applied=0
    WHERE c.company_id=? AND c.cancelled_at IS NULL AND c.starts_on>?`,company,today)
    .some(row=>serviceArea(row.service)===code);
  const period=direct&&activePeriod(direct,today);
  const end=period?.end||packages.map(pkg=>pkg.until).sort().at(-1);
  const needsReview=!!future||packages.some(pkg=>pkg.recurring||period&&pkg.until>period.end);
  return {work,packages,end,period,needsReview,price:direct?.rate_minor,months:direct?.months,paid:direct?.id,
    stop:direct&&!direct.stops_before?{kind:'rate',id:direct.id,until:period.cut}:null};
}

export function serviceDecision(db,actor,code){
  authorize(db,actor,code);
  const today=localDay(),company=actor.company_id;
  const last=pauseChoice(db,company,code);
  const current=code!=='WALLET'&&last?.action==='pause'?last:null;
  const status=activationState(db,company,code);
  const billing=agreement(db,actor,code,today);
  requireThat(current||status==='ACTIVE'||billing.stop||billing.paid||last||code==='WALLET'&&(status==='SETUP'||billing.schedule.length),'Primero activa el servicio desde Mis servicios.',409);
  const source=db.get('SELECT status,activated_at FROM company_services WHERE company_id=? AND service=?',company,code);
  const paused=active(current,today);
  const canStop=code==='WALLET'?!!billing.stop:!billing.needsReview;
  const action=paused?'resume':current||!canStop||(status!=='ACTIVE'&&!billing.stop)?null:'pause';
  const until=action==='pause'&&billing.end?billing.end:today;
  const view={code,name:serviceCatalog[code].name,today,status,current,paused,billing,action,until,last};
  const {pending,...binding}=billing;
  const lifecycle=db.get('SELECT state,revision FROM business_controls WHERE company_id=?',company);
  const version=fingerprint([company,actor.id,actor.revision,code,today,last?.id,status,source,lifecycle,binding]);
  return {...view,version};
}

// A GET is the complete, dated review. Hidden fields bind the POST to that
// review. Replays return the original receipt, even after another decision.
export function commitServiceDecision(db,actor,code,input){
  return db.transaction(()=>{
    authorize(db,actor,code);
    const company=actor.company_id;
    const fields=['_csrf','key','version','action','until','confirm'];
    requireThat(Object.keys(input).every(key=>fields.includes(key))&&isId(input.key)&&
      ['pause','resume'].includes(input.action)&&/^[a-f0-9]{64}$/.test(input.version||'')&&
      /^\d{4}-\d{2}-\d{2}$/.test(input.until||''),'Vuelve a abrir la ficha del servicio.',400);
    requireThat(input.confirm==='yes','Confirma que revisaste la fecha y las condiciones.',400);
    const decision=fingerprint([actor.id,company,code,input.version,input.action,input.until]);
    const saved=db.get('SELECT decision FROM service_pauses WHERE id=?',input.key);
    if(saved){
      requireThat(saved.decision===decision,same,409);
      return input.key;
    }
    const state=serviceDecision(db,actor,code);
    const {action,today,until,billing}=state;
    requireThat(action&&state.version===input.version&&action===input.action&&until===input.until&&today===localDay(),same,409);
    const stop=action==='pause'&&billing.stop;
    if(stop?.kind==='wallet'){
      stopReviewedSchedule(db,actor,stop.id,today,stop);
    }else if(stop?.kind==='ai'){
      stopAssistant(db,actor,{plan_key:stop.id,confirm:'yes',end:stop.until},today);
    }else if(stop?.kind==='rate'){
      stopService({...db,transaction:fn=>fn()},actor,{id:company},{id:stop.id,confirm:'yes',end:stop.until});
    }
    // If midnight passed before the worker ran, clear both channel switches
    // before reopening. Old pending messages must not be replayed.
    if(code==='AI'&&(state.paused||until===today))
      pauseEnded(db,company,{tracked:true,whatsapp:false,web:false});
    db.run(`INSERT INTO service_pauses(id,company_id,service,owner_id,action,starts_on,period_end,renewal,decision,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,input.key,company,code,actor.id,action,until,billing.end||null,stop?'stop':'none',decision,now());
    event(db,actor,company,'SERVICE',code,action==='resume'?'SERVICIO_REABIERTO':stop?'BAJA_AL_CORTE':'PAUSA_DE_SERVICIO',
      input.key+' · '+until,code);
    requireThat(today===localDay(),same,409);
    return input.key;
  });
}

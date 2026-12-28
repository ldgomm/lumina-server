import { randomUUID } from 'node:crypto';
import { operatingSql } from '../businesses/operation-state.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { requireThat } from '../shared/domain.mjs';
import { defaults, minuteOptions, pendingSql, resume, writeOptions, optionsFor } from './followup.mjs';
import { seconds } from './profile.mjs';

export function teamSettings(db,company) {
  return db.get('SELECT minutes,version FROM assistant_team_settings WHERE company_id=?',company)
    || {minutes:0,version:0};
}

export function setTeamTimer(db,profile,data) {
  db.transaction(()=>writeTimer(db,profile,data));
}

function writeTimer(db,profile,data) {
  requireThat(profile.review_state==='APPROVED','Primero debes tener una ficha aprobada.',409);
  requireThat(minuteOptions.map(String).includes(data.minutes),'Selecciona un tiempo de inactividad válido.');
  const c=profile.company_id;
  const previous=teamSettings(db,c);
  requireThat(data.version===String(previous.version),'Las preferencias cambiaron. Recarga Lúmina IA.',409);
  db.run(`INSERT INTO assistant_team_settings(company_id,minutes,version) VALUES(?,?,?)
    ON CONFLICT(company_id) DO UPDATE SET minutes=excluded.minutes,version=excluded.version`,
    c,Number(data.minutes),previous.version+1);
  if(data.minutes==='0') db.run(`DELETE FROM assistant_team_turns WHERE thread_id IN
    (SELECT id FROM assistant_threads WHERE company_id=?)`,c);
}

// The owner sees both timers together. Reject a stale version of either setting
// and roll back both writes, including any removed timer tickets.
export function setReturnPolicy(db,profile,data) {
  db.transaction(()=>{
    writeTimer(db,profile,{minutes:data.team_minutes,version:data.team_version});
    const {tables_mode}=optionsFor(db,profile.company_id);
    writeOptions(db,profile,{minutes:data.minutes,version:data.version,tables_mode:data.tables_mode??tables_mode});
  });
}

// Within the same transaction as an accepted team message or a verified mobile echo.
// Never arm a timer for a delivery receipt, an automatic reminder or a policy handoff.
const latest='coalesce((SELECT max(m.seq) FROM assistant_messages m WHERE m.thread_id=t.id),0)';
export function teamAnswered(db,id,at,seq=null) {
  db.run(`INSERT INTO assistant_team_turns(thread_id,answered_at,through_seq,ticket)
    SELECT t.id,?,coalesce(?,${latest}),? FROM assistant_threads t
    JOIN assistant_pauses h ON h.thread_id=t.id
    JOIN assistant_team_settings s ON s.company_id=t.company_id
    JOIN assistant_profiles p ON p.company_id=t.company_id AND p.phone_id=t.phone_id
    WHERE t.id=? AND h.reason='staff' AND t.human=1 AND s.minutes>0 AND h.since<=?
      AND p.connected=1 AND p.enabled_since<=? AND p.review_state='APPROVED'
      AND t.last_in<=? AND (? IS NULL OR ?=${latest})
    ON CONFLICT(thread_id) DO UPDATE SET answered_at=excluded.answered_at,
      through_seq=excluded.through_seq,ticket=excluded.ticket`,at,seq,randomUUID(),id,at,at,at,seq,seq);
}

const row=`SELECT t.id,t.peer,t.last_in,t.resumed_at,h.reason,h.since,a.ticket,a.answered_at,
  a.through_seq,${latest} AS seq,coalesce(s.minutes,0) AS minutes FROM assistant_threads t
  LEFT JOIN assistant_pauses h ON h.thread_id=t.id
  LEFT JOIN assistant_team_turns a ON a.thread_id=t.id
  LEFT JOIN assistant_team_settings s ON s.company_id=t.company_id`;
const snapshot=t=>[t.reason,t.since,t.last_in,t.seq,t.resumed_at,t.ticket].join('.');
const due=t=>t.reason==='staff' && t.minutes && t.ticket
  ? Math.max(t.last_in,t.since,t.answered_at)+60*t.minutes : null;
export { due as teamDeadline };
export function personalInbox(db,profile,page) {
  const items=db.all(row+` WHERE t.company_id=? AND t.phone_id=? AND t.human=1 AND t.last_in>0
    ORDER BY t.last_in DESC,t.id DESC LIMIT 31 OFFSET ?`,profile.company_id,profile.phone_id,page*30);
  return items.map(t=>({...t,stamp:snapshot(t),due:due(t),waiting:t.through_seq<t.seq}));
}

export function inboxStamp(db,id) {
  const current=db.get(row+' WHERE t.id=? AND t.human=1',id);
  return current?snapshot(current):null;
}

export function checkInboxRow(db,thread,data) {
  const current=inboxStamp(db,thread.id);
  requireThat(current && data.stamp===current,'El chat cambió. Revisa el último mensaje antes de continuar.',409);
}

export function busySending(db,id) {
  return Boolean(db.get(`SELECT 1 FROM assistant_messages WHERE thread_id=? AND
    (state='SENDING' OR (source='TEAM' AND state IN ('PENDING','WORKING'))) LIMIT 1`,id));
}

// A newly arriving message can beat the periodic sweep. Use its original timestamp.
// The caller already validated the business, line, receipt, type and manual requests.
export function resumeOnTurn(db,thread,received) {
  const t=db.get(row+" WHERE t.id=? AND t.human=1 AND h.reason='staff'",thread.id);
  const deadline=t && due(t);
  if(!deadline || Math.min(received,seconds())<deadline || busySending(db,t.id))return false;
  resume(db,t.id,deadline);
  return true;
}

// The queue owns the transaction. Use the same deadlines as the inbox and the
// webhook, including activity after a team reply. No message is created here.
const readySql=`SELECT t.id,t.company_id,
    CASE WHEN h.reason='staff' AND a.ticket IS NOT NULL AND s.minutes>0
          AND p.enabled_since<=a.answered_at AND h.since<=a.answered_at
      THEN max(a.answered_at,t.last_in,h.since)+s.minutes*60
      WHEN h.reason IN ${pendingSql} AND coalesce(o.minutes,${defaults.minutes})>0
          AND p.enabled_since<=h.since
      THEN max(t.last_in,h.since)+coalesce(o.minutes,${defaults.minutes})*60
    END AS deadline
  FROM assistant_pauses h JOIN assistant_threads t ON t.id=h.thread_id
  JOIN assistant_profiles p ON p.company_id=t.company_id AND p.phone_id=t.phone_id
  LEFT JOIN assistant_team_turns a ON a.thread_id=t.id
  LEFT JOIN assistant_team_settings s ON s.company_id=t.company_id
  LEFT JOIN assistant_options o ON o.company_id=t.company_id
  WHERE h.thread_id>? AND t.human=1 AND p.connected=1 AND p.review_state='APPROVED'
    AND p.enabled_since IS NOT NULL AND deadline<=? AND ${operatingSql('t.company_id')}
    AND NOT EXISTS(SELECT 1 FROM assistant_messages m WHERE m.thread_id=t.id
      AND m.state IN ('PENDING','WORKING','SENDING'))
  ORDER BY h.thread_id LIMIT 100`;

export function releaseIdleTeams(db,now=seconds()) {
  const access=new Map();
  let after=0,released=0;
  // Skip blocked subscriptions without letting them starve other businesses.
  while(released<100){
    const rows=db.all(readySql,after,now);
    for(const t of rows){
      if(!access.has(t.company_id))access.set(t.company_id,assistantPlan(db,t.company_id).whatsapp);
      if(!access.get(t.company_id))continue;
      resume(db,t.id,t.deadline);
      if(++released===100)return released;
    }
    if(rows.length<100)break;
    after=rows.at(-1).id;
  }
  return released;
}

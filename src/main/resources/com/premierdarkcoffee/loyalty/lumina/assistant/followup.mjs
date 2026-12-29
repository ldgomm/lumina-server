import { requireThat } from '../shared/domain.mjs';
import { seconds } from './profile.mjs';

export const defaults = {minutes:5,tables_mode:'auto',version:0};
export const minuteOptions = [0,5,10,15,30,60,120];
export const defaultTeamMinutes = 30;
export const pendingReasons = Object.freeze(['person','question','failure','media']);
export const pendingSql = '('+pendingReasons.map(reason=>"'"+reason+"'").join(',')+')';
export const pendingDeadline=(t,minutes)=>!t.pinned && minutes && pendingReasons.includes(t.reason)
  ? t.since+60*minutes : null;
export const reasons = {
  question:'Consulta pendiente', failure:'Respuesta pendiente', person:'Pidió hablar con el equipo',
  staff:'Atiende el equipo', table:'Solicitud de mesa', media:'Archivo recibido', review:'Revisar envío',
};
export function optionsFor(db,company) {
  const row=db.get(`SELECT c.category AS business_category,o.minutes,o.tables_mode,o.version FROM companies c
    LEFT JOIN assistant_options o ON o.company_id=c.id WHERE c.id=?`,company);
  return row?.version ? row : {...defaults,business_category:row?.business_category||''};
}

export function saveOptions(db,profile,data) {
  db.transaction(()=>writeOptions(db,profile,data));
}

// Shared by the legacy preference form and the combined return settings transaction.
export function writeOptions(db,profile,data) {
  requireThat(profile.review_state==='APPROVED','Primero debes tener una ficha aprobada.',409);
  requireThat(minuteOptions.map(String).includes(data.minutes) && ['auto','on','off'].includes(data.tables_mode),
    'Selecciona una opción de atención válida.');
  const old=optionsFor(db,profile.company_id);
  requireThat(String(old.version)===data.version,'Las preferencias cambiaron. Abre Lúmina IA de nuevo.',409);
  db.run(`INSERT INTO assistant_options(company_id,minutes,tables_mode,version) VALUES(?,?,?,?)
    ON CONFLICT(company_id) DO UPDATE SET minutes=excluded.minutes,tables_mode=excluded.tables_mode,version=excluded.version`,
    profile.company_id,Number(data.minutes),data.tables_mode,old.version+1);
  if(data.tables_mode!==old.tables_mode) db.run(`DELETE FROM assistant_table_drafts WHERE thread_id IN
    (SELECT id FROM assistant_threads WHERE company_id=?)`,profile.company_id);
}

export function pause(db,id,reason,at=seconds()) {
  db.run('DELETE FROM agenda_drafts WHERE thread_id=?',id);
  db.run('DELETE FROM assistant_team_turns WHERE thread_id=?',id);
  db.run('UPDATE assistant_threads SET human=1 WHERE id=?',id);
  db.run(`INSERT INTO assistant_pauses(thread_id,reason,since) VALUES(?,?,?)
    ON CONFLICT(thread_id) DO UPDATE SET reason=CASE WHEN assistant_pauses.reason IN ('review','table')
    AND excluded.reason='staff' THEN assistant_pauses.reason ELSE excluded.reason END,since=max(assistant_pauses.since,excluded.since)`,id,reason,at);
  db.run('DELETE FROM assistant_table_drafts WHERE thread_id=?',id);
}

// The queue reuses one original message and its idempotent send path. Only
// unanswered text from this turn can be grouped, never a previous handoff.
export function groupWaiting(db,id,seq) {
  db.run(`UPDATE assistant_waiting SET reply_seq=? WHERE thread_id=? AND reply_seq IS NULL
    AND can_reply=1 AND seq<? AND seq IN (SELECT seq FROM assistant_messages WHERE thread_id=?
      AND received>? AND state='HELD' AND response IS NULL AND outbound_id IS NULL)`,seq,id,seq,id,seconds()-86400);
  db.run('DELETE FROM assistant_waiting WHERE thread_id=? AND reply_seq IS NULL',id);
}

export function resume(db,id,at=seconds(),mode='manual') {
  db.run("UPDATE assistant_messages SET state='HELD',claim=NULL WHERE thread_id=? AND source<>'TEAM' AND state IN ('PENDING','WORKING')",id);
  if(mode==='timeout'){
    const pending=db.get(`SELECT m.seq FROM assistant_waiting w JOIN assistant_messages m ON m.seq=w.seq
      JOIN assistant_threads t ON t.id=m.thread_id JOIN assistant_profiles p ON p.company_id=t.company_id AND p.phone_id=t.phone_id
      WHERE w.thread_id=? AND m.thread_id=w.thread_id AND w.reply_seq IS NULL AND w.can_reply=1
        AND m.source='CUSTOMER' AND m.state='HELD' AND m.response IS NULL AND m.outbound_id IS NULL
        AND m.received>=p.enabled_since AND m.received>? ORDER BY m.seq DESC LIMIT 1`,id,seconds()-86400);
    if(pending){
      groupWaiting(db,id,pending.seq);
      db.run("UPDATE assistant_messages SET state='PENDING',available=0,claim=NULL WHERE seq=?",pending.seq);
    }
  }
  if(mode!=='incoming')db.run('DELETE FROM assistant_waiting WHERE thread_id=? AND reply_seq IS NULL',id);
  db.run('UPDATE assistant_threads SET human=0,resumed_at=? WHERE id=?',at,id);
  db.run('DELETE FROM assistant_pauses WHERE thread_id=?',id);
  db.run('DELETE FROM assistant_table_drafts WHERE thread_id=?',id);
}

export function tableDraft(db,id) {
  const row=db.get('SELECT details FROM assistant_table_drafts WHERE thread_id=? AND expires>?',id,seconds());
  return row ? JSON.parse(row.details) : null;
}

export function recordDraft(db,id,draft) {
  if(draft === undefined) return;
  if(draft === null) {db.run('DELETE FROM assistant_table_drafts WHERE thread_id=?',id);return;}
  db.run(`INSERT INTO assistant_table_drafts VALUES(?,?,?)
    ON CONFLICT(thread_id) DO UPDATE SET details=excluded.details,expires=excluded.expires`,id,JSON.stringify(draft),seconds()+3600);
}

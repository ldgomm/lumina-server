import { asksPrice, isGreeting, sensitive } from './catalog.mjs';
import { requireThat } from '../shared/domain.mjs';
import { seconds } from './profile.mjs';

export const defaults = {minutes:15,tables_mode:'auto',version:0};
export const minuteOptions = [0,5,10,15,30,60,120];
// A file hands off this turn, just like a question the assistant couldn't answer.
// A request for a person, a reservation or a delivery review has no such deadline.
export const pendingReasons = Object.freeze(['question','failure','media']);
export const pendingSql = '('+pendingReasons.map(reason=>"'"+reason+"'").join(',')+')';
export const pendingDeadline=(t,minutes)=>minutes && pendingReasons.includes(t.reason)
  ? Math.max(t.last_in,t.since)+60*minutes : null;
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

export function resume(db,id,at=seconds()) {
  // The new turn gets a fresh job. Never replay old replies or messages held for a human.
  db.run("UPDATE assistant_messages SET state='HELD',claim=NULL WHERE thread_id=? AND source<>'TEAM' AND state IN ('PENDING','WORKING')",id);
  db.run('UPDATE assistant_threads SET human=0,resumed_at=? WHERE id=?',at,id);
  db.run('DELETE FROM assistant_pauses WHERE thread_id=?',id);
  db.run('DELETE FROM assistant_table_drafts WHERE thread_id=?',id);
}

export function mayResume(db,profile,thread,received,plain,body) {
  if(!plain || !thread.human || received < thread.last_in) return false;
  const wait=db.get('SELECT reason,since FROM assistant_pauses WHERE thread_id=?',thread.id);
  if(!wait || !pendingReasons.includes(wait.reason)) return false;
  const {minutes}=optionsFor(db,profile.company_id);
  const deadline=pendingDeadline({...wait,last_in:thread.last_in},minutes);
  if(!deadline)return false;
  if(Math.min(received,seconds()) < deadline){
    // Recover only an old automated false positive on a fresh customer turn.
    // Never wake a thread because a release was installed or a receipt retried.
    if(wait.reason!=='question'||(!isGreeting(body)&&!asksPrice(body))||sensitive(body))return false;
    const last=db.get(`SELECT body,source,received FROM assistant_messages WHERE thread_id=?
      AND state='SENT' ORDER BY seq DESC LIMIT 1`,thread.id);
    if(last?.source!=='CUSTOMER'||sensitive(last.body)||(!asksPrice(last.body)&&!isGreeting(last.body)))return false;
  }
  if(db.get(`SELECT 1 FROM assistant_messages WHERE thread_id=? AND (state='SENDING'
      OR (source='TEAM' AND state IN ('WORKING','PENDING'))) LIMIT 1`,thread.id)) return false;
  resume(db,thread.id,Math.min(received,deadline,seconds()));
  return true;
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

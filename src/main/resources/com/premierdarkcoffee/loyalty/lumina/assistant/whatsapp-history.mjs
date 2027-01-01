import { requireThat, searchText } from '../shared/domain.mjs';
import { pendingDeadline, pendingSql, reasons } from './followup.mjs';
import { teamDeadline } from './team-return.mjs';
import {gate} from './spend.mjs';

// Effective routing includes spend controls but leaves existing delivery
// reviews and human handoff deadlines untouched.
const pauseSql=`EXISTS(SELECT 1 FROM assistant_spend_controls s WHERE s.company_id=t.company_id
  AND s.channel='whatsapp' AND s.thread=CAST(t.id AS TEXT) AND s.paused=1)`;
const blockedSql=(db,company)=>gate(db,company,'preview','')?'1':pauseSql;

const batchSize=24, historySize=40;
export function phoneQuery(value) {
  return /^[\d\s+().-]+$/.test(value)?value.replace(/\D/g,''):'';
}

// Only the current company/line pair, including team conversations that started on the phone.
// SELECT the presence of a timer ticket, never its value or an API credential.
const threadRows=`SELECT t.id,t.peer,t.human,t.last_in,h.reason,h.since,h.first_pending,h.pinned,
    a.ticket IS NOT NULL AS ticket,a.answered_at,a.through_seq,coalesce(m.seq,0) AS seq,
    max(t.last_in,coalesce(h.since,0),coalesce(m.received,0)) AS activity,
    substr(CASE WHEN m.state='SENT' AND m.response<>'' THEN m.response ELSE m.body END,1,120) AS preview
  FROM assistant_threads t
  LEFT JOIN assistant_return_pauses h ON h.thread_id=t.id
  LEFT JOIN assistant_team_turns a ON a.thread_id=t.id
  LEFT JOIN assistant_messages m ON m.seq=(SELECT max(x.seq) FROM assistant_messages x WHERE x.thread_id=t.id)
  WHERE t.company_id=? AND t.phone_id=?`;

export function describe(t,p) {
  const reason=t.human?(reasons[t.reason]||'Atención del equipo'):'IA';
  let due=null,mode='';
  if(t.human && p.active) {
    due=teamDeadline({...t,minutes:p.team_minutes});
    if(due)mode=t.first_pending!=null?'next':'idle';
    else if((due=pendingDeadline(t,p.auto_minutes)))mode='next';
  }
  const waitingForTeam=Boolean(t.human && p.active && p.team_minutes && !due && !t.pinned &&
    (t.reason==='person'||t.reason==='staff'));
  return {...t,reasonLabel:t.pinned?'Pausa indefinida':reason,due,mode,waitingForTeam};
}

function history(db,p,f,check) {
  const t=db.get(threadRows+' AND t.id=?',p.company_id,p.phone_id,f.thread);
  requireThat(t,'Conversación no encontrada en esta línea.',404);
  const columns=check?'m.seq,m.state':`m.seq,m.body,m.response,m.received,m.state,m.source,
      (SELECT kind FROM assistant_media_inputs x WHERE x.seq=m.seq AND x.outcome='read') AS interpreted,
      EXISTS(SELECT 1 FROM assistant_media_inputs x WHERE x.seq=m.seq AND x.outcome='review') AS privateFile,
      EXISTS(SELECT 1 FROM assistant_waiting_media x WHERE x.seq=m.seq) AS waitingFile,
      EXISTS(SELECT 1 FROM assistant_waiting w WHERE w.seq=m.seq AND w.reply_seq IS NULL) AS waiting,
      (m.source='TEAM' AND m.external_id LIKE 'agenda:%') AS reminder`;
  const rows=db.all(`SELECT ${columns}
    FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
    WHERE t.company_id=? AND t.phone_id=? AND t.id=? AND (? IS NULL OR m.seq<?)
    ORDER BY m.seq DESC LIMIT ?`,p.company_id,p.phone_id,t.id,f.before,f.before,historySize+1);
  const messages=rows.slice(0,historySize).reverse();
  return {selected:describe(t,p),messages,older:rows.length>historySize?messages[0].seq:null};
}

// All three views use the same server settings and the current line.
// With the line paused, neither return mode is available.
function returns(profile,blocked) {
  if(!profile?.active)return {timed:'0',manual:blocked};
  const conditions=[];
  if(profile.team_minutes)conditions.push("(h.reason='staff' AND a.ticket IS NOT NULL)");
  if(profile.auto_minutes)conditions.push("h.reason IN "+pendingSql);
  const timer=conditions.length?'coalesce((h.pinned=0 AND ('+conditions.join(' OR ')+')),0)':'0';
  return {timed:'t.human=1 AND NOT '+blocked+' AND '+timer,manual:'('+blocked+' OR t.human=1 AND NOT '+timer+')'};
}
export function threadCounts(db,company,phone,q='',settings=null){
  const blocked=blockedSql(db,company);
  const modes=settings&&returns(settings,blocked);
  const fields=modes?`,count(*) FILTER(WHERE ${modes.timed}) AS timed,
    count(*) FILTER(WHERE ${modes.manual}) AS manual`:'';
  const joins=modes?` LEFT JOIN assistant_return_pauses h ON h.thread_id=t.id
    LEFT JOIN assistant_team_turns a ON a.thread_id=t.id`:'';
  const total=db.get(`SELECT count(*) AS n,count(*) FILTER(WHERE t.human=1 OR ${blocked}) AS team${fields}
    FROM assistant_threads t${joins} WHERE t.company_id=? AND t.phone_id=?`+
    (q?' AND instr(search_text(t.peer),?)':''),company,phone,...(q?[q]:[]));
  return {all:total.n,team:total.team,ai:total.n-total.team,
    ...(modes?{timed:total.timed,manual:total.manual}:{})};
}

// The caller supplies an authorized profile. Neither query parameters nor posted
// contact details may select a different company or WhatsApp receiver.
export function threadHistory(db,profile,filters,{check=false}={}) {
  const q=phoneQuery(filters.q)||searchText(filters.q);
  const condition=q?' AND instr(search_text(t.peer),?)':'';
  const args=[profile.company_id,profile.phone_id,...(q?[q]:[])];
  const grouped=['team','timed','manual'].includes(filters.status);
  const counts=threadCounts(db,profile.company_id,profile.phone_id,q,grouped?profile:null);
  const n=counts[filters.status];
  const page=Math.min(filters.page,Math.max(0,Math.ceil(n/batchSize)-1));
  const f={...filters,page};
  const blocked=blockedSql(db,profile.company_id);
  const modes=returns(profile,blocked);
  const filter={all:'',team:' AND (t.human=1 OR '+blocked+')',ai:' AND t.human=0 AND NOT '+blocked,
    manual:' AND '+modes.manual,timed:' AND '+modes.timed}[f.status];
  const items=db.all(threadRows.replace('SELECT t.id,','SELECT '+blocked+' AS blocked,t.id,')+filter+condition+' ORDER BY activity DESC,t.id DESC LIMIT ? OFFSET ?',
    ...args,batchSize,page*batchSize);
  return {f,counts,items:items.map(t=>describe(t,profile)),more:(page+1)*batchSize<n,
    ...(f.thread?history(db,profile,f,check):{})};
}

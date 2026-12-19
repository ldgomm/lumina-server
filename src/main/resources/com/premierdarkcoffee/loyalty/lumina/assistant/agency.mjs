import { requireAgency } from '../access/accounts.mjs';
import { businessStateSql, operationLabels } from '../businesses/operation-state.mjs';
import { choice, integer, isId, requireThat, searchText, text } from '../shared/domain.mjs';
import { defaults, reasons } from './followup.mjs';
import { seconds } from './profile.mjs';
import { assistantStatus } from './status.mjs';
import { teamDeadline } from './team-return.mjs';

const batchSize=24, historySize=40;
const operating=businessStateSql('p.company_id');
const visible=`p.review_state<>'DRAFT' AND ${operating}<>'ARCHIVED'`;
const directory=`WITH lines AS (
  SELECT p.company_id,c.name,p.display_phone,p.phone_id,p.connected,p.enabled_since,p.review_state,u.state AS updating,w.enabled AS web_enabled,
    CASE WHEN p.review_state='APPROVED' AND ${operating}='ACTIVE' THEN
      (SELECT count(*) FROM assistant_web_threads wt WHERE wt.company_id=p.company_id AND wt.revision>0) ELSE 0 END AS web_chats,
    ${operating} AS operation,coalesce(s.minutes,0) AS team_minutes,coalesce(o.minutes,${defaults.minutes}) AS auto_minutes
  FROM assistant_profiles p JOIN companies c ON c.id=p.company_id
  LEFT JOIN assistant_web_sites w ON w.company_id=p.company_id
  LEFT JOIN assistant_sheet_updates u ON u.company_id=p.company_id
  LEFT JOIN assistant_team_settings s ON s.company_id=p.company_id
  LEFT JOIN assistant_options o ON o.company_id=p.company_id
  WHERE ${visible} AND (?='' OR p.company_id=?) AND (?='' OR coalesce(u.state,p.review_state)=?)
    AND (?='' OR instr(search_text(c.name),?) OR (?<>'' AND instr(p.display_phone,?)))
), businesses AS (
  SELECT l.*,count(t.id) AS chats,coalesce(sum(t.human),0) AS human,max(t.last_in) AS last_in
  FROM lines l LEFT JOIN assistant_threads t ON t.company_id=l.company_id AND t.phone_id=l.phone_id
    AND l.connected=1 AND l.operation='ACTIVE' AND l.review_state='APPROVED'
  GROUP BY l.company_id
) `;

function line(row,platform) {
  const readable=Boolean(row.connected && row.operation==='ACTIVE' && row.review_state==='APPROVED');
  const active=readable && row.enabled_since!=null && platform.metaReady && platform.aiReady;
  const status=row.operation!=='ACTIVE' ? 'Negocio · '+operationLabels[row.operation]
    : readable && row.enabled_since==null ? 'Respuestas desactivadas' : assistantStatus(row,platform).label;
  return {...row,readable,active,status};
}

function parse(query) {
  const business=query.get('business')??'';
  const keys=query.has('business')?['business','q','status','page','thread','before']:['q','status','page','view'];
  for(const key of query.keys())requireThat(keys.includes(key)&&query.getAll(key).length===1,'Revisa los filtros de Lúmina IA.');
  requireThat(!query.has('business')||isId(business),'Negocio no válido.');
  requireThat(!query.has('before')||query.has('thread'),'Selecciona una conversación.');
  const value=key=>query.has(key)?integer(query.get(key),key,{min:1}):null;
  const status=choice(query.get('status')||'all',business?['all','ai','team']:['all','linked','unlinked','team','web'],'el filtro');
  const view=choice(query.get('view')||'',['','PENDING','CHANGES','APPROVED'],'el estado');
  const page=integer(query.get('page')??'0','página',{max:100000});
  const q=text(query.get('q')||'','búsqueda',0,80);
  return {business,page,status,view,q,thread:value('thread'),before:value('before')};
}

function phoneQuery(value) {
  return /^[\d\s+().-]+$/.test(value)?value.replace(/\D/g,''):'';
}

function businesses(db,platform,f) {
  const q=searchText(f.q),digits=phoneQuery(q);
  const params=['','',f.view,f.view,q,q,digits,digits];
  const filter={all:'',linked:' WHERE connected=1',unlinked:' WHERE connected=0',web:` WHERE web_enabled=1 AND operation='ACTIVE' AND review_state='APPROVED'`,team:' WHERE human>0'}[f.status];
  const source=directory+'SELECT * FROM businesses'+filter;
  const totals=db.get(`SELECT count(*) AS n,coalesce(sum(connected),0) AS linked,coalesce(sum(chats),0) AS chats,
    coalesce(sum(human),0) AS human FROM (${source})`,...params);
  const items=db.all(source+` ORDER BY connected DESC,last_in DESC,name COLLATE NOCASE,company_id LIMIT ? OFFSET ?`,
    ...params,batchSize,f.page*batchSize).map(row=>line(row,platform));
  return {totals,items,more:(f.page+1)*batchSize<totals.n};
}

// Only the current company/line pair, including team conversations that started on the phone.
// SELECT the presence of a timer ticket, never its value or an API credential.
const threadRows=`SELECT t.id,t.peer,t.human,t.last_in,h.reason,h.since,
    a.ticket IS NOT NULL AS ticket,a.answered_at,a.through_seq,coalesce(m.seq,0) AS seq,
    max(t.last_in,coalesce(h.since,0),coalesce(m.received,0)) AS activity,
    substr(CASE WHEN m.state='SENT' AND m.response<>'' THEN m.response ELSE m.body END,1,120) AS preview
  FROM assistant_threads t
  LEFT JOIN assistant_pauses h ON h.thread_id=t.id
  LEFT JOIN assistant_team_turns a ON a.thread_id=t.id
  LEFT JOIN assistant_messages m ON m.seq=(SELECT max(x.seq) FROM assistant_messages x WHERE x.thread_id=t.id)
  WHERE t.company_id=? AND t.phone_id=?`;

function describe(t,p) {
  const reason=t.human?(reasons[t.reason]||'Atención del equipo'):'IA';
  let due=null,mode='';
  if(t.human && p.active) {
    due=teamDeadline({...t,minutes:p.team_minutes});
    if(due)mode=t.through_seq<t.seq?'next':'idle';
    else if(['question','failure'].includes(t.reason)&&p.auto_minutes) {
      due=Math.max(t.last_in,t.since)+60*p.auto_minutes;
      mode='next';
    }
  }
  return {...t,reasonLabel:reason,due,mode};
}

function history(db,p,f) {
  const t=db.get(threadRows+' AND t.id=?',p.company_id,p.phone_id,f.thread);
  requireThat(t,'Conversación no encontrada en esta línea.',404);
  const rows=db.all(`SELECT m.seq,m.body,m.response,m.received,m.state,m.source,
      (m.source='TEAM' AND m.external_id LIKE 'agenda:%') AS reminder
    FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
    WHERE t.company_id=? AND t.phone_id=? AND t.id=? AND (? IS NULL OR m.seq<?)
    ORDER BY m.seq DESC LIMIT ?`,p.company_id,p.phone_id,t.id,f.before,f.before,historySize+1);
  const messages=rows.slice(0,historySize).reverse();
  return {selected:describe(t,p),messages,older:rows.length>historySize?messages[0].seq:null};
}

export function agencyOverview(db,actor,platform,query) {
  requireAgency(actor);
  const f=parse(query),now=seconds();
  if(!f.business)return {f,now,...businesses(db,platform,f)};
  const row=db.get(directory+'SELECT * FROM businesses',f.business,f.business,'','','','','','');
  requireThat(row,'Negocio no encontrado en Lúmina IA.',404);
  const profile=line(row,platform);
  if(!profile.readable) {
    requireThat(!f.thread,'Conversación no disponible.',404);
    return {f,now,profile};
  }
  const q=phoneQuery(f.q)||searchText(f.q);
  const filter={all:'',team:' AND t.human=1',ai:' AND t.human=0'}[f.status];
  const items=db.all(threadRows+filter+` AND (?='' OR instr(search_text(t.peer),?))
    ORDER BY activity DESC,t.id DESC LIMIT ? OFFSET ?`,profile.company_id,profile.phone_id,q,q,batchSize+1,f.page*batchSize);
  return {f,now,profile,items:items.slice(0,batchSize).map(t=>describe(t,profile)),more:items.length>batchSize,
    ...(f.thread?history(db,profile,f):{})};
}

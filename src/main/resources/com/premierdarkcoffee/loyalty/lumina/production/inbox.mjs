import { can } from '../access/accounts.mjs';
import { canRequest, replyAccessSql, requestAccessSql } from '../access/content-policy.mjs';
import { businessStateSql } from '../businesses/operation-state.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { channels, integer, isId, now, requireThat, searchText, socialChannels, text } from '../shared/domain.mjs';
import { promoUnits } from '../campaigns/december-video.mjs';
import { requestProgressSql } from './request-progress.mjs';

export const inboxAreas=Object.freeze({AI:'IA',WALLET:'Wallet',SOCIAL:'Contenido',WEB:'Web',MAPS:'Google Maps',BRAND:'Marca',PACKAGES:'Paquetes'});
export const inboxStates=Object.freeze({NEW:'Recibida',PENDING:'En revisión de Admin',CHANGES:'Cambios solicitados',REQUESTED:'Solicitada',REVIEW:'En revisión',QUOTED:'Cotizada',APPROVED:'Aprobada',ACCEPTED:'Aceptada',ACTIVE:'Activa',SCHEDULED:'Programada',PRODUCTION:'En producción',DELIVERED:'Entregada',CANCELLED:'Cancelada'});
export const inboxSide=actor=>actor.kind==='AGENCY'?'AGENCY':'BUSINESS';
export const casePath=(kind,id)=>'/requests/cases/'+kind+'/'+id;
export const replyHours=24;
export function inboxAccess(actor) {
  return actor.kind!=='COLLABORATOR' || Object.keys(channels).some(scope=>can(actor,scope));
}

export function inboxFilters(actor,query) {
  const legacyChannel=query.get('channel')||'';
  if(legacyChannel)requireThat(Object.hasOwn(channels,legacyChannel)&&can(actor,legacyChannel),'Tu acceso no incluye esa área.',403);
  const area=query.get('area')||(socialChannels.includes(legacyChannel)?'SOCIAL':legacyChannel);
  const folder=query.get('folder')||'inbox',waiting=query.get('waiting')||'',view=query.get('view')||'all',state=query.get('state')||'';
  requireThat(!area||Object.hasOwn(inboxAreas,area),'Servicio inválido.');
  requireThat(!area||actor.kind!=='COLLABORATOR'||can(actor,area)&&!['AI','PACKAGES'].includes(area),'Tu acceso no incluye esa área.',403);
  requireThat(['inbox','received','replies','sent','archive','trash'].includes(folder)&&['','mine','theirs','late'].includes(waiting),'Filtro de bandeja inválido.');
  requireThat(['all','open','closed','blocked'].includes(view)&&(!state||Object.hasOwn(inboxStates,state)),'Estado de solicitud inválido.');
  return {area,folder,waiting,view,state,q:text(query.get('q')||'','búsqueda',0,100),page:integer(query.get('page')||'0','página',{max:10000})};
}

// The list and the message history have independent page numbers. Only known filters travel between them.
export function listParams({area, folder, waiting, view, state, q, page}) {
  return Object.fromEntries(Object.entries({area, folder, waiting, view, state, q, page})
    .filter(([key, value]) => value && !(key === 'folder' && value === 'inbox') && !(key === 'view' && value === 'all')));
}

export function caseListParams(filters) {
  if (!filters) return {};
  const {page, ...selection} = listParams(filters);
  return {from: 'inbox', ...selection, ...(page ? {listPage: page} : {})};
}

// Apply the same company and platform grants to rows, totals, reminders and direct case URLs.
function caseQuery(actor,companyId,kind,id) {
  const where=[],params=[inboxSide(actor)];
  if(actor.kind!=='AGENCY'||companyId) {where.push('s.company_id=?');params.push(actor.kind==='AGENCY'?companyId:actor.company_id);}
  if(actor.kind==='COLLABORATOR') {
    const policy=requestAccessSql(actor,'s');
    where.push("s.kind='work'",policy.sql);params.push(...policy.params);
  }
  if(kind){where.push('s.kind=? AND s.id=?');params.push(kind,id);}
  const access=replyAccessSql(actor,'s');
  const sql=`WITH sources AS (
    SELECT s.*,c.name AS company_name,${businessStateSql('s.company_id')} AS business_state,
      coalesce(f.folder,s.initial_folder) AS folder,coalesce(f.revision,0) AS folder_revision,
      s.state||'/'||coalesce(s.turn_at,s.source_at) AS mark,m.seq AS last_seq,m.sent_at,m.side,m.source_mark,
      m.needs_reply,m.waiting_since AS message_since,substr(m.body,1,155) AS last_body,m.actor_name AS sender
    FROM inbox_review_sources s JOIN companies c ON c.id=s.company_id
    LEFT JOIN inbox_folders f ON f.company_id=s.company_id AND f.kind=s.kind AND f.item_id=s.id AND f.side=?
    LEFT JOIN inbox_messages m ON m.seq=(
      SELECT seq FROM inbox_messages WHERE company_id=s.company_id AND kind=s.kind AND item_id=s.id ORDER BY seq DESC LIMIT 1
    )
    ${where.length?'WHERE '+where.join(' AND '):''}
  ), turns AS (
    SELECT s.*, (business_state='ACTIVE' AND folder<>'trash' AND ${access.sql}) AS reply_allowed,
      CASE WHEN source_mark IS NULL OR source_mark<>mark THEN source_wait
        WHEN needs_reply=0 THEN NULL WHEN side='AGENCY' THEN 'BUSINESS' ELSE 'AGENCY' END AS waiting_for,
      CASE WHEN source_mark=mark THEN message_since ELSE coalesce(turn_at,source_at) END AS waiting_since,
      max(source_at,coalesce(sent_at,source_at)) AS activity
    FROM sources s
  ), cases AS (
    SELECT *,CASE WHEN business_state='ACTIVE' AND waiting_for IS NOT NULL
      THEN julianday('now')-julianday(waiting_since)>=? ELSE 0 END AS overdue FROM turns
  ) `;
  params.push(...access.params,replyHours/24);
  return {sql,params};
}

const replyOrder='waiting_since ASC,activity DESC,kind,id';
export function listCases(db,actor,companyId,filters) {
  let {sql,params}=caseQuery(actor,companyId);
  const {area,folder,waiting,view,state,q}=filters;
  const needle=searchText(q);
  if (needle) {
    sql+=`, matching_cases AS (
      SELECT c.*, hit.seq AS match_seq, hit.body AS match_body FROM cases c
      LEFT JOIN inbox_messages hit ON hit.seq=(
        SELECT m.seq FROM inbox_messages m
        WHERE m.company_id=c.company_id AND m.kind=c.kind AND m.item_id=c.id
          AND instr(search_text(m.body), ?) > 0
        ORDER BY m.seq DESC LIMIT 1)
    ) `;
    params.push(needle);
  }
  const where=[],values=[];
  if(actor.kind==='AGENCY'&&!companyId&&view!=='blocked')where.push("business_state='ACTIVE'");
  if(area) {
    where.push("(channel=? OR (kind='order' AND EXISTS(SELECT 1 FROM inbox_order_areas a WHERE a.company_id=c.company_id AND a.order_id=c.id AND a.area=?)))");
    values.push(area,area);
  }
  if (needle) {
    where.push("(instr(search_text(company_name||' '||title||' '||summary), ?) > 0 OR match_seq IS NOT NULL)");
    values.push(needle);
  } else if (q) where.push('0');
  if(state){where.push('state=?');values.push(state);}
  // The two sides file their copies independently. Virtual folders only project the active copy.
  const from=' FROM '+(needle?'matching_cases':'cases')+' c WHERE '+(where.join(' AND ')||'1');
  const own=inboxSide(actor),other=own==='AGENCY'?'BUSINESS':'AGENCY';
  const hasMail=side=>side==='BUSINESS'?"1":`(state IN ('QUOTED','ACCEPTED','CHANGES','APPROVED','ACTIVE','DELIVERED','PRODUCTION','SCHEDULED','REVIEW') OR
    EXISTS(SELECT 1 FROM inbox_messages x WHERE x.company_id=c.company_id AND x.kind=c.kind AND x.item_id=c.id AND x.side='AGENCY'))`;
  const foldersSql={inbox:"folder='inbox'",received:`folder='inbox' AND ${hasMail(other)}`,
    replies:`folder='inbox' AND side='${other}' AND source_mark=mark`,
    sent:`folder='inbox' AND ${hasMail(own)}`,archive:"folder='archive'",trash:"folder='trash'"};
  const stages={all:'1',open:"closed=0 AND business_state='ACTIVE'",blocked:"closed=0 AND business_state<>'ACTIVE'",closed:'closed=1'};
  const replies={all:'1',mine:`reply_allowed=1 AND waiting_for='${own}'`,
    theirs:`business_state='ACTIVE' AND waiting_for='${other}'`,late:'overdue=1'};
  const scope={folder:foldersSql,stage:stages,reply:replies};
  const chosen={folder,stage:view,reply:waiting||'all'};
  // One aggregate pass. Each counter holds the other two filters constant.
  const predicate=(change={})=>Object.entries({...chosen,...change})
    .map(([key,value])=>'('+scope[key][value]+')').join(' AND ');
  const columns=Object.entries(scope).flatMap(([key,choices])=>Object.keys(choices).map(value=>
    `count(*) FILTER(WHERE ${predicate({[key]:value})}) AS ${key}_${value}`));
  const aggregate=db.get(sql+'SELECT '+columns.join(',')+from,...params,...values);
  const group=key=>Object.fromEntries(Object.keys(scope[key]).map(value=>[value,aggregate[key+'_'+value]]));
  const folders=group('folder'),responses=group('reply'),counts=group('stage');
  counts.total=counts.all;
  const total=counts[view],page=Math.min(filters.page,Math.max(0,Math.ceil(total/30)-1));
  // Keep the 24-hour escalation first on both sides. Within the regular
  // inbox, show actionable turns before newer records waiting on someone else.
  const priority=folder==='inbox'&&!waiting?
    `CASE WHEN ${replies.mine} THEN 0 ELSE 1 END,CASE WHEN ${replies.mine} THEN waiting_since END ASC,`:'';
  const order=waiting==='mine'?replyOrder:
    'overdue DESC,CASE WHEN overdue THEN waiting_since END ASC,'+priority+'activity DESC,kind,id';
  const rows=db.all(sql+'SELECT *'+from+' AND '+predicate()+' ORDER BY '+order+' LIMIT 30 OFFSET ?',...params,...values,page*30);
  attachWorkProgress(db,rows);
  return {rows,page,total,counts,folders,responses};
}

function attachWorkProgress(db,rows) {
  const works=rows.filter(row=>row.kind==='work');
  if(works.length) {
    const details=db.all('SELECT r.*,'+promoUnits+' AS quantity,'+requestProgressSql+' FROM requests r WHERE r.id IN ('+works.map(()=>'?').join(',')+')',...works.map(row=>row.id));
    const byId=new Map(details.map(work=>[work.id,work]));
    for(const row of works) {
      const detail=byId.get(row.id);
      row.work={...detail,platforms:detail.targets?detail.targets.split(','):[],business_state:row.business_state};
    }
  }
  return rows;
}

export function recentCases(db,actor,companyId,limit=5) {
  if(!inboxAccess(actor))return [];
  const {sql,params}=caseQuery(actor,companyId);
  return attachWorkProgress(db,db.all(sql+"SELECT * FROM cases WHERE folder='inbox' AND business_state='ACTIVE' ORDER BY activity DESC,kind,id LIMIT ?",...params,limit));
}

export function caseFolder(db,actor,companyId,kind,id) {
  return db.get('SELECT folder FROM inbox_folders WHERE company_id=? AND kind=? AND item_id=? AND side=?',
    companyId,kind,id,inboxSide(actor))?.folder;
}

export function inboxSummary(db,actor,companyId) {
  if(!inboxAccess(actor))return {due:0,mine:0,open:0};
  const {sql,params}=caseQuery(actor,companyId);
  const summary=db.get(sql+"SELECT count(*) FILTER(WHERE overdue=1) AS due,count(*) FILTER(WHERE reply_allowed=1 AND waiting_for=?) AS mine,count(*) FILTER(WHERE closed=0) AS open FROM cases WHERE folder='inbox' AND business_state='ACTIVE'",...params,inboxSide(actor));
  if(summary.mine)summary.next=db.get(sql+"SELECT kind,id,title,company_name,channel,overdue FROM cases WHERE folder='inbox' AND reply_allowed=1 AND waiting_for=? ORDER BY "+replyOrder+" LIMIT 1",...params,inboxSide(actor));
  return summary;
}

export function findCase(db,actor,companyId,kind,id) {
  const {sql,params}=caseQuery(actor,companyId,kind,id);
  const row=db.get(sql+"SELECT * FROM cases WHERE folder<>'removed'",...params);
  requireThat(row,'Solicitud no encontrada.',404);
  attachWorkProgress(db,[row]);
  return row;
}
export function caseMessages(db,row,page,message=null) {
  const keys=[row.company_id,row.kind,row.id];
  let current;
  const history=' FROM inbox_messages WHERE company_id=? AND kind=? AND item_id=?';
  const total=db.get('SELECT count(*) AS n'+history,...keys).n;
  if (message !== null) {
    const anchor=db.get('SELECT seq'+history+' AND seq=?',...keys,message);
    requireThat(anchor,'Mensaje no encontrado.',404);
    const newer=db.get('SELECT count(*) AS n'+history+' AND seq>?',...keys,message).n;
    current=Math.floor(newer/30);
  } else {
    current=Math.min(page,Math.max(0,Math.ceil(total/30)-1));
  }
  const rows=db.all('SELECT seq,actor_name,side,body,sent_at'+history+' ORDER BY seq DESC LIMIT 30 OFFSET ?',...keys,current*30).reverse();
  return {rows,current,older:(current+1)*30<total,newer:current*30,message};
}
export function mayReply(actor,row) {
  if(actor.readOnlyCompany||row.business_state!=='ACTIVE'||row.folder==='trash')return false;
  if(actor.kind!=='COLLABORATOR')return true;
  return row.kind==='work' && canRequest(actor,row.work) && canRequest(actor,row.work,'REQUEST');
}
export function replyToCase(db,actor,companyId,kind,id,data) {
  const body=text(data.body,'respuesta',1,4000);
  requireThat(isId(data.key),'Abre la conversación para responder.');
  const wants=Number(data.needs_reply==='yes');
  return db.transaction(()=>{
    const row=findCase(db,actor,companyId,kind,id);
    requireOperating(db,row.company_id);
    requireThat(mayReply(actor,row),'No puedes responder a esta solicitud en su estado actual.',403);
    const keys=[row.company_id,row.kind,row.id],side=inboxSide(actor);
    const old=db.get('SELECT body,needs_reply FROM inbox_messages WHERE company_id=? AND kind=? AND item_id=? AND actor_id=? AND submission_key=?',...keys,actor.id,data.key);
    if(old){requireThat(old.body===body&&old.needs_reply===wants,'Esa respuesta ya se envió con otro texto.',409);return;}
    // A retry of a successful send is handled above, even if another message arrived since.
    if(data.reply_version!==undefined)requireThat(data.reply_version===folderToken(row),
      'La conversación cambió. Conservamos tu texto. Revisa los últimos mensajes antes de enviarlo.',409);
    const other=side==='AGENCY'?'BUSINESS':'AGENCY',sent=now();
    const since=wants?(row.waiting_for===other?row.waiting_since:sent):null;
    db.run('INSERT INTO inbox_messages(company_id,kind,item_id,actor_id,actor_name,side,submission_key,body,sent_at,needs_reply,waiting_since,source_mark) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      ...keys,actor.id,actor.name,side,data.key,body,sent,wants,since,row.mark);
    db.run("UPDATE inbox_folders SET folder='inbox',revision=revision+1 WHERE company_id=? AND kind=? AND item_id=? AND folder='archive'",...keys);
    if(row.initial_folder==='archive')for(const party of [side,other])db.run("INSERT INTO inbox_folders(company_id,kind,item_id,side,folder) VALUES(?,?,?,?,'inbox') ON CONFLICT DO NOTHING",...keys,party);
  });
}
export const folderToken=row=>[row.folder_revision,row.last_seq||0,row.mark].join('|');
export function moveCase(db,actor,companyId,kind,id,data) {
  const transitions={inbox:['archive','trash'],archive:['inbox','trash'],trash:['inbox','removed']};
  return db.transaction(()=>{
    const row=findCase(db,actor,companyId,kind,id);
    requireOperating(db,row.company_id);
    requireThat(actor.kind!=='COLLABORATOR'&&!actor.readOnlyCompany,'Esta acción corresponde al dueño o a Administración.',403);
    const target=data.folder;
    requireThat(transitions[row.folder]?.includes(target),'La solicitud ya cambió de carpeta. Abre su estado actual.',409);
    requireThat(data.version===folderToken(row),'La solicitud cambió. Ábrela de nuevo antes de moverla.',409);
    if(target==='removed')requireThat(data.confirm==='yes','Confirma que deseas quitarla definitivamente de tu bandeja.');
    db.run("INSERT INTO inbox_folders(company_id,kind,item_id,side,folder) VALUES(?,?,?,?,?) ON CONFLICT(company_id,kind,item_id,side) DO UPDATE SET folder=excluded.folder,revision=inbox_folders.revision+1",
      row.company_id,kind,id,inboxSide(actor),target);
    return target;
  });
}

export function incomingCases(db,actor,since) {
  if(!inboxAccess(actor))return [];
  const {sql,params}=caseQuery(actor,actor.company_id);
  const side=inboxSide(actor);
  // One actionable entry per conversation. A new incoming reply changes its read fingerprint.
  return db.all(sql+`SELECT kind,id,title,company_name,last_seq,mark,sent_at,activity FROM cases
    WHERE folder='inbox' AND business_state='ACTIVE' AND state<>'CANCELLED' AND (
      (side<>? AND (sent_at>=? OR (waiting_for=? AND reply_allowed=1))) OR
      ((last_seq IS NULL OR source_mark<>mark) AND waiting_for=? AND reply_allowed=1 AND closed=0))`,...params,side,since,side,side);
}

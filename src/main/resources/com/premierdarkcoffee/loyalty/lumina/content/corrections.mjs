import { requestAccessSql } from '../access/content-policy.mjs';
import { operatingSql } from '../businesses/operation-state.mjs';
import { isId, requireThat } from '../shared/domain.mjs';

export const correctionFilters = Object.freeze({
  all:'Todas', pending:'Pendientes', ready:'Por verificar', done:'Resueltas',
});

// Only an explicit link to a later file means that a change was made. A new
// upload may be a candidate, but never marks a correction as resolved.
const source = `piece_corrections x
  JOIN piece_comments n ON n.id=x.comment_id
  JOIN pieces p ON p.id=n.piece_id AND p.company_id=n.company_id
  JOIN requests r ON r.id=p.request_id AND r.company_id=p.company_id`;

function scope(actor,company) {
  const policy=requestAccessSql(actor);
  return {sql:`r.channel='SOCIAL' AND r.status IN ('PRODUCTION','DELIVERED') AND p.status<>'CANCELLED'
    AND ${operatingSql()} AND (${policy.sql}) AND (? IS NULL OR r.company_id=?)`,
    params:[...policy.params,company?.id||null,company?.id||null]};
}

export function pendingCorrections(db,actor,company) {
  const access=scope(actor,company);
  return db.get(`SELECT count(*) AS total FROM ${source} WHERE ${access.sql} AND x.resolved_file IS NULL`,...access.params).total;
}

export function correctionInbox(db,actor,company,{q,filter,requestedPage,item}) {
  requireThat(Object.hasOwn(correctionFilters,filter),'Filtro de correcciones no disponible.',400);
  const access=scope(actor,company);
  // Pick exactly one eligible alternative per note. Never join a newer file
  // belonging to a different asset, piece or company.
  const base=`WITH notes AS (
    SELECT n.id,n.company_id,n.piece_id,n.actor_name,n.body,n.created_at,n.file_id,
      p.title,r.id AS request_id,r.title AS project,
      c.name AS company_name,m.seconds,f.version,f.media_type,f.label,
      x.resolved_file,x.resolved_at,x.resolved_name,x.resolved_seconds,
      coalesce(x.resolved_file,(
        SELECT v.id FROM content_files v WHERE v.company_id=n.company_id AND v.piece_id=n.piece_id
          AND ((n.file_id IS NULL AND v.created_at>=n.created_at)
            OR (v.asset_id=f.asset_id AND v.version>f.version))
        ORDER BY v.created_at DESC,v.version DESC,v.id LIMIT 1
      )) AS candidate
    FROM ${source} JOIN companies c ON c.id=r.company_id
    LEFT JOIN content_files f ON f.id=n.file_id AND f.company_id=n.company_id AND f.piece_id=n.piece_id
    LEFT JOIN video_comment_moments m ON m.comment_id=n.id
    WHERE ${access.sql} AND (?='' OR instr(search_text(n.body||' '||n.actor_name||' '||r.title||' '||p.title||' '||c.name||' '||coalesce(f.label,'')),search_text(?))>0)
  ), inbox AS (
    SELECT notes.*, CASE WHEN resolved_file IS NOT NULL THEN 'done'
      WHEN candidate IS NOT NULL THEN 'ready' ELSE 'pending' END AS state FROM notes
  )`;
  const params=[...access.params,q,q];
  const counts={all:0,pending:0,ready:0,done:0};
  for(const row of db.all(base+' SELECT state,count(*) AS n FROM inbox GROUP BY state',...params)){
    counts.all+=row.n;
    counts[row.state]=row.n;
  }
  const total=counts[filter],page=Math.min(requestedPage,Math.max(0,Math.ceil(total/20)-1));
  const rows=db.all(base+` SELECT i.*,v.version AS new_version,v.media_type AS new_type,v.label AS new_label,v.id AS new_id
    FROM inbox i LEFT JOIN content_files v ON v.id=i.candidate AND v.company_id=i.company_id AND v.piece_id=i.piece_id
    WHERE (?='all' OR i.state=?)
    ORDER BY CASE i.state WHEN 'ready' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
      CASE WHEN i.state='done' THEN i.resolved_at END DESC,i.created_at ASC,i.id ASC LIMIT 20 OFFSET ?`,
    ...params,filter,filter,page*20);
  const selected=rows.find(row=>row.id===item);
  return {view:'corrections',title:'Correcciones',q,filter,page,total,rows,counts,
    selected:selected?.id||rows[0]?.id,detail:Boolean(selected)};
}

// Round-trip a small set of validated values. A return destination or a
// company ID supplied by a form must never determine where the user goes.
export function correctionContext(query,actor) {
  const comment=query.get('comment');
  if(query.get('via')!=='corrections'||!isId(comment))return null;
  const values={via:'corrections',comment};
  if(actor.kind==='AGENCY'&&actor.agencyWork&&query.get('scope')==='global')values.scope='global';
  const filter=query.get('filter'),page=query.get('page'),q=query.get('q');
  if(filter&&Object.hasOwn(correctionFilters,filter))values.filter=filter;
  if(page&&/^\d{1,6}$/.test(page)&&Number(page)<=100000)values.page=page;
  if(q&&q.length<=100)values.q=q;
  return values;
}

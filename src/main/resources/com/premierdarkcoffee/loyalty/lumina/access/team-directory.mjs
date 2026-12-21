import { requireTeamManager } from './team-administration.mjs';
import { teamMember } from './accounts.mjs';
import { teamAreas as areas } from './team-policy.mjs';
import { integer, now, requireThat, text } from '../shared/domain.mjs';

export function teamDirectory(db, actor, query = new URLSearchParams()) {
  requireTeamManager(actor);
  const q = text(query.get('q') || '', 'búsqueda', 0, 100);
  let phoneQuery = q.replace(/[ ()-]/g, '');
  if (/^0[2-79]\d{1,8}$/.test(phoneQuery)) phoneQuery = '+593' + phoneQuery.slice(1);
  if (!/^\+?\d{3,15}$/.test(phoneQuery)) phoneQuery = '';
  const state = query.get('state') || '';
  const area = query.get('area') || '';
  const requested = integer(query.get('page') || '0', 'página', { max: 100000 });
  requireThat(['', 'ACTIVE', 'PENDING', 'INACTIVE', 'EXPIRED', 'SUSPENDED', 'ARCHIVED'].includes(state), 'Estado de acceso inválido.');
  requireThat(!area || area === 'CASH' || Object.hasOwn(areas, area), 'Área inválida.');
  const at = now();
  const stateSql = `CASE WHEN a.archived_at IS NOT NULL THEN 'ARCHIVED' WHEN a.suspended_at IS NOT NULL THEN 'SUSPENDED' WHEN a.active=0 THEN 'INACTIVE' WHEN a.password IS NOT NULL THEN 'ACTIVE'
    WHEN EXISTS(SELECT 1 FROM codes k WHERE k.account_id=a.id AND k.kind='ACTIVATE' AND k.expires_at>?) THEN 'PENDING' ELSE 'EXPIRED' END`;
  // The chips, row list and page count share the same company, query, area
  // and moment. An expired invitation must not count as one ready to use.
  const scope=`a.company_id=? AND a.kind='COLLABORATOR' AND (a.archived_at IS NULL OR ?='ARCHIVED') AND (?='' OR instr(search_text(a.name||' '||coalesce(a.document,'')||' '||coalesce(a.contact_phone,'')),search_text(?))>0 OR (?<>'' AND instr(coalesce(a.contact_phone,''),?)>0))
    AND (?='' OR (?='CASH' AND EXISTS(SELECT 1 FROM cash_grants c WHERE c.account_id=a.id AND c.company_id=a.company_id AND c.status='ACTIVE'))
    OR EXISTS(SELECT 1 FROM grants g WHERE g.account_id=a.id AND g.action='VIEW' AND (g.scope=? OR (?='SOCIAL' AND g.scope IN ('INSTAGRAM','TIKTOK','FACEBOOK','YOUTUBE')))))`;
  const args=[actor.company_id,state,q,q,phoneQuery,phoneQuery,area,area,area,area];
  const counts={total:0,active:0,pending:0,inactive:0,expired:0,suspended:0,archived:0};
  for(const row of db.all(`SELECT ${stateSql} AS stage,count(*) AS n FROM accounts a WHERE ${scope} GROUP BY stage`,at,...args)){
    counts[row.stage.toLowerCase()]=row.n;
    if(row.stage!=='ARCHIVED')counts.total+=row.n;
  }
  const total=state?counts[state.toLowerCase()]:counts.total;
  const page=Math.min(requested,Math.max(0,Math.ceil(total/20)-1));
  const ids=db.all(`SELECT a.id FROM accounts a WHERE ${scope} AND (?='' OR ${stateSql}=?) ORDER BY a.active DESC,lower(a.name),a.id LIMIT 20 OFFSET ?`,
    ...args,state,at,state,page*20);
  const hasArchive=!counts.total&&!q&&!area&&!state&&Boolean(db.get("SELECT 1 FROM accounts WHERE company_id=? AND kind='COLLABORATOR' AND archived_at IS NOT NULL",actor.company_id));
  return { rows: ids.map(row => teamMember(db, actor, row.id)), total, counts, hasArchive, q, state, area, page, more: (page + 1) * 20 < total };
}
export function teamHistory(db, actor, id) {
  teamMember(db, actor, id);
  return db.all(`SELECT actor_name,action,details,happened_at FROM audit
    WHERE company_id=? AND subject='ACCOUNT' AND subject_id=? ORDER BY seq DESC LIMIT 30`, actor.company_id, id);
}

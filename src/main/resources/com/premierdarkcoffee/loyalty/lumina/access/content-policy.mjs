import { can } from './accounts.mjs';
import { areas, socialChannels } from '../shared/domain.mjs';
export function platformTargets(db,request) {
  return db.all('SELECT platform FROM request_platforms WHERE company_id=? AND request_id=? ORDER BY platform',request.company_id,request.id).map(row=>row.platform);
}
export function canRequest(actor,request,action='VIEW') {
  if (actor.kind==='AGENCY') return action==='VIEW';
  if (actor.company_id!==request.company_id) return false;
  if (actor.kind==='OWNER') return action==='VIEW'||((request.type==='COURTESY'||request.videoOrder)&&action==='APPROVE')||can(actor,request.channel,action);
  if (['PLAN','QUOTE','COURTESY'].includes(request.type)) return false;
  if(!can(actor,request.channel,action))return false;
  if (request.channel!=='SOCIAL') return can(actor,request.channel,action);
  if (actor.grants.some(g=>g.scope==='SOCIAL' && g.action===action)) return true;
  const targets=request.platforms || [];
  // New requests are common content. A platform grant permits viewing/requesting,
  // while approval of the whole piece requires explicit SOCIAL.APPROVE.
  if (!targets.length) return action!=='APPROVE' && can(actor,'SOCIAL',action);
  return (action==='VIEW' ? targets.some(p=>can(actor,p,action)) : targets.every(p=>can(actor,p,action)));
}
export function requestAccessSql(actor,alias='r') {
  if(actor.kind==='AGENCY')return {sql:'1=1',params:[]};
  if(actor.kind==='OWNER')return {sql:`${alias}.company_id=?`,params:[actor.company_id]};
  return collaboratorSql(actor,alias,'VIEW');
}

// Applied to rows that already passed requestAccessSql. Reading one target is
// sufficient for visibility, but a response covers the whole request.
export function replyAccessSql(actor,alias) {
  if(actor.readOnlyCompany)return {sql:'0',params:[]};
  if(actor.kind!=='COLLABORATOR')return {sql:'1',params:[]};
  return collaboratorSql(actor,alias,'REQUEST');
}
function collaboratorSql(actor,alias,action) {
  const areasAllowed=Object.keys(areas).filter(scope=>scope!=='SOCIAL'&&can(actor,scope,action));
  const platforms=socialChannels.filter(scope=>can(actor,scope,action));
  const whole=can(actor,'SOCIAL',action)&&actor.grants.some(g=>g.scope==='SOCIAL'&&g.action===action);
  const targets=`rp.company_id=${alias}.company_id AND rp.request_id=${alias}.id`;
  const list=platforms.map(()=>'?').join(',');
  const permitted=action==='VIEW'
    ? `NOT EXISTS(SELECT 1 FROM request_platforms rp WHERE ${targets}) OR EXISTS(SELECT 1 FROM request_platforms rp WHERE ${targets} AND rp.platform IN (${list}))`
    : `NOT EXISTS(SELECT 1 FROM request_platforms rp WHERE ${targets} AND rp.platform NOT IN (${list}))`;
  const social=whole ? `${alias}.channel='SOCIAL'` : platforms.length ?
    `(${alias}.channel='SOCIAL' AND (${permitted}))` : '0=1';
  const ordinary=areasAllowed.length?`${alias}.channel IN (${areasAllowed.map(()=>'?').join(',')})`:'0=1';
  return {sql:`(${alias}.company_id=? AND ${alias}.type NOT IN ('PLAN','QUOTE','COURTESY') AND (${ordinary} OR ${social}))`,params:[actor.company_id,...areasAllowed,...(whole?[]:platforms)]};
}

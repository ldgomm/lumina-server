import { createHash } from 'node:crypto';
import { requestAccessSql } from '../access/content-policy.mjs';
import { requireBusinessActor } from '../access/accounts.mjs';
import { businessOverview, attentionDestination, attentionRows } from './overview.mjs';
import { expiryAlerts } from '../memberships/calendar.mjs';
import { inclusiveEnd } from '../memberships/orders.mjs';
import { transferCoverage, transferUpdates } from '../billing/transfer-updates.mjs';
import { integer, now, requireThat, text } from '../shared/domain.mjs';

export const notificationKinds={deliveries:'Entregas por revisar',quotes:'Cotizaciones',proposals:'Propuestas',visits:'Grabaciones próximas',payments:'Pagos pendientes',transfers:'Mis transferencias'};
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function withReadState(db,actor,rows) {
  if(!rows.length)return [];
  const seen=new Map(db.all('SELECT notification_key,fingerprint FROM attention_seen WHERE account_id=?',actor.id).map(r=>[r.notification_key,r.fingerprint]));
  return rows.map(row=>({...row,seen:seen.get(row.key)===row.fingerprint}));
}
function transferNotices(actor,account) {
  if(actor.kind!=='OWNER')return [];
  return transferUpdates(account).map(row=>({...row,fingerprint:fingerprint([row.key,row.state,row.created_at])}));
}
export function homeTransferNotices(db,actor,account) {
  return withReadState(db,actor,transferNotices(actor,account)).filter(row=>!row.seen);
}
export function notificationRows(db,actor,companyId,account=null) {
  requireBusinessActor(actor,{id:companyId});
  const result=attentionRows(businessOverview(db,actor,companyId)).map(row=>{
    let version;
    if(row.kind==='deliveries'){
      version=db.all("SELECT id,revision FROM pieces WHERE company_id=? AND request_id=? AND status='REVIEW' ORDER BY id",companyId,row.id);
    }else if(row.kind==='quotes')version=db.get("SELECT id,revision FROM quotes WHERE company_id=? AND request_id=? AND status='OFFERED'",companyId,row.id);
    else version=db.get('SELECT revision FROM package_orders WHERE company_id=? AND id=?',companyId,row.id);
    return {...row,path:attentionDestination(row),key:row.kind+':'+row.id,fingerprint:fingerprint(version)};
  });
  const policy=requestAccessSql(actor),start=now(),end=new Date(Date.now()+7*86400000).toISOString();
  const visits=db.all(`SELECT v.id,v.revision,v.starts_at,v.place,r.title,r.id request_id FROM visits v
    JOIN requests r ON r.id=v.request_id AND r.company_id=v.company_id
    WHERE v.company_id=? AND v.status='SCHEDULED' AND v.starts_at>=? AND v.starts_at<?
    AND r.status<>'CANCELLED' AND ${policy.sql} ORDER BY v.starts_at,v.id`,companyId,start,end,...policy.params);
  for(const v of visits)result.push({key:'visits:'+v.id,kind:'visits',title:v.title,detail:v.place,created_at:v.starts_at,
    path:'/requests/'+v.request_id+'#visits',fingerprint:fingerprint([v.revision,v.starts_at,v.place])});
  const balance=account?.summary?.balanceMinor, coverage=transferCoverage(balance,account?.summary?.pendingMinor);
  const available=coverage?.available ?? balance;
  if(actor.kind==='OWNER' && available>0)result.push({key:'payments:balance',kind:'payments',
    title:coverage?.pending?'Saldo pendiente de informar':'Tienes un saldo pendiente',
    amount:available,created_at:account.summary.nextDueOn?account.summary.nextDueOn+'T12:00:00-05:00':start,path:'/billing?view=charges',
    fingerprint:fingerprint([account.summary,...(account.invoices||[]).map(i=>[i.id,i.status,i.remainingMinor])])});
  if(actor.kind==='OWNER')for(const row of expiryAlerts(db,companyId))result.push({
    key:'payments:renew:'+row.id,kind:'payments',title:row.name+' está por vencer',
    detail:'Vigente hasta el '+inclusiveEnd(row.ends_before)+'. Por favor, realiza el pago para renovar.',
    created_at:row.ends_before+'T00:00:00-05:00',path:'/plans?view=agreements',fingerprint:fingerprint([row.id,row.ends_before])
  });
  result.push(...transferNotices(actor,account));
  const order=row=>row.kind==='transfers'?(row.priority===0?0:row.priority+1):1;
  return withReadState(db,actor,result).sort((a,b)=>Number(a.seen)-Number(b.seen)||
    order(a)-order(b)||(a.kind==='transfers'?-1:1)*a.created_at.localeCompare(b.created_at)||a.key.localeCompare(b.key));
}
export function notificationFilters(params=new URLSearchParams()) {
  const view=params.get('view')||'all',state=params.get('state')||'all',q=text(params.get('q')||'','búsqueda',0,100);
  requireThat(view==='all'||Object.hasOwn(notificationKinds,view),'Vista de pendientes no disponible.');
  requireThat(['all','new','seen'].includes(state),'Filtro de avisos inválido.');
  return {view,state,q,page:integer(params.get('page')||'0','página',{max:10000})};
}
export function notificationReturn(filters) {
  const params=new URLSearchParams();
  if(filters.view!=='all')params.set('view',filters.view);
  if(filters.state!=='all')params.set('state',filters.state);
  if(filters.q)params.set('q',filters.q);
  if(filters.page)params.set('page',String(filters.page));
  return '/attention'+(params.size?'?'+params:'');
}
export function notifications(db,actor,companyId,params=new URLSearchParams(),account=null) {
  const {view,state,q,page:requested}=notificationFilters(params),all=notificationRows(db,actor,companyId,account);
  const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const matching=all.filter(r=>(state==='all'||r.seen===(state==='seen'))&&fold([r.title,r.detail,r.reference].filter(Boolean).join(' ')).includes(fold(q)));
  const counts={all:matching.length,...Object.fromEntries(Object.keys(notificationKinds).map(k=>[k,matching.filter(r=>r.kind===k).length]))};
  const filtered=matching.filter(r=>view==='all'||r.kind===view);
  const total=filtered.length,page=Math.min(requested,Math.max(0,Math.ceil(total/20)-1));
  return {view,state,q,counts,total,page,newCount:all.filter(r=>!r.seen).length,rows:filtered.slice(page*20,(page+1)*20)};
}
export function seeNotification(db,actor,companyId,data,account=null) {
  const row=notificationRows(db,actor,companyId,account).find(r=>r.key===data.key);
  requireThat(row&&row.fingerprint===data.fingerprint,'Este pendiente cambió. Actualiza la bandeja.',409);
  db.run(`INSERT INTO attention_seen VALUES(?,?,?,?) ON CONFLICT(account_id,notification_key)
    DO UPDATE SET fingerprint=excluded.fingerprint,seen_at=excluded.seen_at`,actor.id,row.key,row.fingerprint,now());
}
export function reopenNotification(db,actor,companyId,data,account=null) {
  const row=notificationRows(db,actor,companyId,account).find(r=>r.key===data.key);
  requireThat(row&&row.fingerprint===data.fingerprint,'Este pendiente cambió. Actualiza la bandeja.',409);
  db.run('DELETE FROM attention_seen WHERE account_id=? AND notification_key=? AND fingerprint=?',actor.id,row.key,row.fingerprint);
}

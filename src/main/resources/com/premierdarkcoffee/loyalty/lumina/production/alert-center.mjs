import { createHash } from 'node:crypto';
import { requireAgency } from '../access/accounts.mjs';
import { transferUrl } from '../billing/transfer-updates.mjs';
import { requestAccessSql } from '../access/content-policy.mjs';
import { operatingSql } from '../businesses/operation-state.mjs';
import { integer, isBillingDate, isId, now, Problem, requireThat, searchText, text } from '../shared/domain.mjs';
import { incomingCases } from './inbox.mjs';
import { notificationRows, withReadState } from './notifications.mjs';

export const alertKinds=Object.freeze({
  messages:'Solicitudes',comments:'Comentarios',deliveries:'Entregas',visits:'Grabaciones',
  billing:'Pagos',offers:'Propuestas',
});
const category=kind=>({transfers:'billing',payments:'billing',quotes:'offers',proposals:'offers'})[kind]||kind;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stamp=row=>digest([row.key,row.fingerprint]);
const order=(a,b)=>Number(a.seen)-Number(b.seen)||b.created_at.localeCompare(a.created_at)||a.key.localeCompare(b.key);

function comments(db,actor,since) {
  const agency=actor.kind==='AGENCY',access=requestAccessSql(actor);
  const rows=db.all(`SELECT n.id,n.company_id,n.actor_id,n.actor_name,n.body,n.created_at,
      a.kind,c.name AS company_name,p.title,r.id AS request_id,x.resolved_at,x.resolved_file
    FROM piece_comments n JOIN accounts a ON a.id=n.actor_id
    JOIN companies c ON c.id=n.company_id
    JOIN pieces p ON p.id=n.piece_id AND p.company_id=n.company_id
    JOIN requests r ON r.id=p.request_id AND r.company_id=n.company_id
    LEFT JOIN piece_corrections x ON x.comment_id=n.id
    WHERE ${operatingSql()} AND ${access.sql} AND r.status<>'CANCELLED' AND p.status<>'CANCELLED'
      AND coalesce(x.resolved_at,n.created_at)>=?`,...access.params,since);
  return rows.flatMap(r=>{
    const solved=!agency&&Boolean(r.resolved_file);
    if(!solved&&(r.kind==='AGENCY')===agency)return [];
    if(agency&&r.resolved_file)return [];
    const link=(agency?'/agency':'')+'/requests/'+r.request_id+'?'+new URLSearchParams({
      ...(agency?{company:r.company_id}:{}),comment:r.id});
    return [{key:'comments:'+r.id,kind:'comments',title:r.title,
      detail:(solved?'Corrección resuelta':agency?r.company_name:r.actor_name)+' · '+r.body.slice(0,150),
      action:solved?'Ver corrección':'Ver comentario',path:link+'#comment-'+r.id,
      created_at:r.resolved_at||r.created_at,fingerprint:digest([r.id,r.resolved_file])}];
  });
}

function agencyVisits(db){
  return db.all(`SELECT v.id,v.revision,v.starts_at,v.request_id,v.company_id,r.title,c.name FROM visits v
    JOIN requests r ON r.id=v.request_id AND r.company_id=v.company_id
    JOIN companies c ON c.id=v.company_id
    WHERE v.status='SCHEDULED' AND r.status<>'CANCELLED' AND ${operatingSql()} AND v.starts_at>=? AND v.starts_at<?`,
    now(),new Date(Date.now()+7*86400000).toISOString()).map(v=>({
      key:'visits:'+v.id,kind:'visits',title:v.title,detail:v.name,created_at:v.starts_at,
      action:'Ver grabación',path:'/agency/requests/'+v.request_id+'?company='+v.company_id+'#visits',
      fingerprint:digest([v.id,v.revision,v.starts_at])}));
}

export async function agencyTransferAlerts(db,actor,wallets){
  requireAgency(actor);
  const businesses=()=>db.all(`SELECT c.id,c.name,c.loyalty_tenant FROM companies c
    WHERE c.loyalty_tenant IS NOT NULL AND ${operatingSql('c.id')} ORDER BY c.id`);
  const linked=businesses(),reports=new Map();
  let partial=false;
  for(let offset=0;offset<linked.length;offset+=50){
    const batch=linked.slice(offset,offset+50);
    try{
      const rows=await wallets.collectionBalances(actor,batch.map(c=>c.loyalty_tenant));
      for(const row of rows)reports.set(row.tenant,row);
    }catch(error){
      if(!(error instanceof Problem)||![404,429,502,503,504].includes(error.status))throw error;
      partial=true;
      break;
    }
  }
  const initial=new Map(linked.map(c=>[c.id,c.loyalty_tenant]));
  const agencyAlerts=[];
  for(const c of businesses()){
    const tenant=c.loyalty_tenant,report=reports.get(tenant),n=report?.pendingTransfers,latest=report?.latestTransfer;
    if(initial.get(c.id)!==tenant||!Number.isSafeInteger(n)||n<0){partial=true;continue;}
    if(!n)continue;
    if(!isId(latest?.id)||typeof latest.reportedAt!=='string'||!Number.isFinite(Date.parse(latest.reportedAt))){
      partial=true;continue;
    }
    agencyAlerts.push({key:'collection:'+c.id,kind:'billing',title:c.name,
      detail:n===1?'1 transferencia por revisar':n+' transferencias por revisar',
      action:'Revisar transferencia',path:transferUrl(latest.id,'/admin/businesses/'+c.id),
      created_at:new Date(latest.reportedAt).toISOString(),fingerprint:digest([tenant,latest.id,n])});
  }
  return {account:{agencyAlerts},partial};
}

function receipts(account,since){
  const linked=new Set((Array.isArray(account?.transferUpdates)?account.transferUpdates:[]).map(t=>t?.paymentId));
  const currency=account?.business?.currency;
  if(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency)||!Array.isArray(account?.payments))return [];
  return account.payments.filter(p=>isId(p?.id)&&!linked.has(p.id)&&isBillingDate(p.paidOn)&&p.paidOn>=since.slice(0,10)
    &&Number.isSafeInteger(p.amountMinor)&&p.amountMinor>0&&typeof p.reversed==='boolean').map(p=>({
      key:'receipt:'+p.id,kind:'payments',title:p.reversed?'Pago revertido':'Pago confirmado',
      detail:p.invoiceDescription,amount:p.amountMinor,currency,action:'Ver comprobante',path:'/billing/payments/'+p.id,
      created_at:p.paidOn+'T12:00:00-05:00',fingerprint:digest([p.id,p.reversed])}));
}

function allAlerts(db,actor,account){
  const agency=actor.kind==='AGENCY',since=new Date(Date.now()-30*86400000).toISOString();
  const known=agency?[]:notificationRows(db,actor,actor.company_id,account);
  const other=[...incomingCases(db,actor,since).map(r=>{
    const params=new URLSearchParams();
    if(r.last_seq)params.set('message',r.last_seq);
    return {key:'inbox:'+r.kind+':'+r.id,kind:'messages',title:r.title,
      detail:[agency?r.company_name:'',r.last_seq?'Nueva respuesta':'Nueva solicitud'].filter(Boolean).join(' · '),
      action:'Ver conversación',path:'/requests/cases/'+r.kind+'/'+r.id+(r.last_seq?'?'+params+'#mensaje-'+r.last_seq:'#conversation'),
      created_at:r.sent_at||r.activity,fingerprint:digest([r.id,r.last_seq||r.mark])};
  }),...comments(db,actor,since),...(agency?[...agencyVisits(db),...(account?.agencyAlerts||[])]:actor.kind==='OWNER'?receipts(account,since):[])];
  return [...known,...withReadState(db,actor,other)].map(r=>({...r,category:category(r.kind)})).sort(order);
}

// Device notices use the same access checks and read state as the bell.
export function deviceFeed(db,actor,{messages,rewards}){
  return allAlerts(db,actor,null).filter(row=>!row.seen&&(
    messages&&['messages','comments'].includes(row.category)||
    rewards&&['deliveries','visits'].includes(row.category)
  )).map(row=>({ref:stamp(row),path:row.path}));
}

function unreadSnapshot(all){
  const rows=all.filter(row=>!row.seen);
  return {count:rows.length,recent:rows.slice(0,40).map(stamp),snapshot:digest(rows.map(stamp).sort())};
}
export function alertSummary(db,actor,account,partial){
  return {...unreadSnapshot(allAlerts(db,actor,account)),partial,session:digest(actor.session_id).slice(0,24)};
}
export function alertPage(db,actor,account,params){
  for(const key of ['state','kind','page','q'])requireThat(params.getAll(key).length<=1,'Filtro de avisos repetido.');
  const state=params.get('state')||'all',kind=params.get('kind')||'all',q=text(params.get('q')||'','búsqueda',0,100);
  const requested=integer(params.get('page')||'0','página',{max:100000});
  const kinds=Object.fromEntries(Object.entries(alertKinds).filter(([key])=>(
    key!=='offers'||actor.kind==='OWNER')&&(key!=='billing'||['AGENCY','OWNER'].includes(actor.kind))
    &&(key!=='deliveries'||actor.kind!=='AGENCY')));
  requireThat(['all','new','seen'].includes(state)&&(kind==='all'||Object.hasOwn(kinds,kind)),'Filtro de avisos inválido.');
  const all=allAlerts(db,actor,account);
  const matched=all.filter(r=>(state==='all'||r.seen===(state==='seen'))&&searchText([r.title,r.detail,r.reference].join(' ')).includes(searchText(q)));
  const counts={all:matched.length,...Object.fromEntries(Object.keys(kinds).map(k=>[k,matched.filter(r=>r.category===k).length]))};
  const filtered=matched.filter(r=>kind==='all'||kind===r.category);
  const total=filtered.length,page=Math.min(requested,Math.max(0,Math.ceil(total/20)-1));
  const rows=filtered.slice(page*20,page*20+20);
  return {state,kind,q,page,kinds,rows,total,counts,...unreadSnapshot(all),
    revision:digest(rows.map(r=>[stamp(r),r.seen]))};
}
export function changeAlerts(db,actor,account,data){
  const params=new URLSearchParams(data);
  return db.transaction(()=>{
    const set=alertPage(db,actor,account,params);
    requireThat(['seen','new','page'].includes(data.change),'Elige cómo marcar el aviso.');
    let selected;
    if(data.change==='page'){
      requireThat(data.revision===set.revision,'Los avisos cambiaron. Revisa la lista antes de marcarla.',409);
      selected=set.rows.filter(r=>!r.seen);
    }else{
      selected=set.rows.filter(row=>row.key===data.key&&row.fingerprint===data.fingerprint);
      requireThat(selected.length===1,'El aviso cambió. Actualiza la lista.',409);
    }
    for(const r of selected){
      if(data.change==='new')db.run('DELETE FROM attention_seen WHERE account_id=? AND notification_key=? AND fingerprint=?',actor.id,r.key,r.fingerprint);
      else db.run(`INSERT INTO attention_seen VALUES(?,?,?,?) ON CONFLICT(account_id,notification_key)
        DO UPDATE SET fingerprint=excluded.fingerprint,seen_at=excluded.seen_at`,actor.id,r.key,r.fingerprint,now());
    }
    return alertUrl(set);
  });
}
export function alertUrl({kind,state,q,page}){
  const params=new URLSearchParams();
  if(kind&&kind!=='all')params.set('kind',kind);
  if(state&&state!=='all')params.set('state',state);
  if(q)params.set('q',q);
  if(page)params.set('page',page);
  return '/notifications'+(params.size?'?'+params:'');
}

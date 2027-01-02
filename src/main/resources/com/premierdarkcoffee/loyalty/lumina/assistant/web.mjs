import {clientMemory,historyCut} from './memory.mjs';
import { countWebReply } from '../memberships/assistant-usage.mjs';
import {customerCopy} from './customer-copy.mjs';
import {gate,withUsage,BudgetStop} from './spend.mjs';
import { assistantPlan,acceptAssistant } from '../memberships/assistant-plan.mjs';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { can, limit } from '../access/accounts.mjs';
import { equal } from '../access/security.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { choice, event, integer, isId, requireThat, text, uuid } from '../shared/domain.mjs';
import { seconds } from './profile.mjs';
import { optionsFor } from './followup.mjs';
import {activeHistory} from './context.mjs';
import { proposeReply } from './messages.mjs';

export function webSite(db,company,plan) {
  const site=db.get('SELECT * FROM assistant_web_sites WHERE company_id=?',company) || {enabled:0,version:0,origin:''};
  if(site.enabled&&!(plan||assistantPlan(db,company)).web)return {...site,enabled:0};
  return site;
}

export function webBusiness(db,company) {
  const profile=db.get(`SELECT c.name,p.review_state,p.offering,p.details,p.voice,p.escalation,p.sheet_revision
    FROM assistant_profiles p JOIN companies c ON c.id=p.company_id WHERE p.company_id=?`,company);
  requireThat(profile?.review_state==='APPROVED' && profile.offering && operationState(db,company)==='ACTIVE',
    'El chat requiere un negocio activo y una ficha aprobada.',409);
  return profile;
}

function normalizeOrigin(value,portal) {
  const msg='Indica solo el dominio con https, por ejemplo https://www.tunegocio.com.';
  const raw=text(value,'sitio web',10,260);
  let u;
  try {u=new URL(raw);} catch {}
  requireThat(/^https:\/\/[^/?#@\\\s]+\/?$/i.test(raw) && u && u.origin!==portal && !u.port &&
    !isIP(u.hostname) && u.hostname.length<=253 && u.hostname.includes('.') && !/\.(local|localhost|internal)$/.test(u.hostname) &&
    u.hostname.split('.').every(v=>/^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(v)),msg);
  return u.origin;
}

export function configureWeb(db,actor,data,portal,platform) {
  requireThat(actor.kind==='OWNER','Solo el dueño administra los canales.',403);
  const company=actor.company_id;
  db.transaction(()=>{
    webBusiness(db,company);
    const site=webSite(db,company);
    requireThat(data.version===String(site.version),'La configuración cambió. Vuelve a abrir el chat web.',409);
    const enable=data.action==='enable';
    requireThat(enable || data.action==='pause' && site.enabled,'Acción no disponible.');
    if(enable)requireThat(platform.aiReady,'El proveedor de IA está pendiente.',409);
    const origin=enable?normalizeOrigin(data.origin,portal):site.origin;
    if(enable&&!assistantPlan(db,company).web){
      acceptAssistant(db,actor,'AI_WEB',data);
      requireThat(assistantPlan(db,company).web,'Revisa el acceso al chat web.',409);
    }
    if(site.enabled===Number(enable)&&origin===site.origin)return;
    const embed=site.origin===origin?site.embed_id:uuid();
    db.run(`INSERT INTO assistant_web_sites(company_id,embed_id,origin,enabled,version) VALUES(?,?,?,?,1)
      ON CONFLICT(company_id) DO UPDATE SET embed_id=excluded.embed_id,origin=excluded.origin,
      enabled=excluded.enabled,version=assistant_web_sites.version+1`,company,embed,origin,Number(enable));
    event(db,actor,company,'SERVICE','AI',enable?'CHAT_WEB_HABILITADO':'CHAT_WEB_PAUSADO','','AI');
  });
}

// A public embed identifier never grants history. Sign one random, time-limited tab in a separate namespace.
const sign=(key,site,value)=>createHmac('sha256',key).update(['lumina/web/1',site.embed_id,site.version,value].join('|')).digest('base64url');
function session(key,site,token) {
  const [id,end,mac,extra]=typeof token==='string'?token.split('.'):[];
  requireThat(isId(id)&&/^\d{10}$/.test(end)&&!extra&&token.split('.').length===3&&Number(end)>seconds()&&
    equal(sign(key,site,id+'.'+end),mac),'La sesión del chat terminó. Recarga la página.',403);
  return {id,expires:Number(end)};
}
function published(db,embed) {
  const site=db.get('SELECT * FROM assistant_web_sites WHERE embed_id=? AND enabled=1',embed);
  requireThat(site&&assistantPlan(db,site.company_id).web,'Chat no disponible.',404);
  return {site,profile:webBusiness(db,site.company_id)};
}
// Only the owner's optional embed opts in to publishing the verified line.
// A copied tag cannot select a number or grant access to either conversation.
export function widgetWhatsApp(db,key,site,platform){
  if(!site.enabled||!platform.metaReady||!platform.aiReady)return null;
  const plan=assistantPlan(db,site.company_id);
  if(!plan.web||!plan.whatsapp)return null;
  const line=db.get(`SELECT phone_id,waba_id,display_phone,linked_at FROM assistant_profiles
    WHERE company_id=? AND connected=1 AND enabled_since IS NOT NULL AND review_state='APPROVED'`,site.company_id);
  if(!line?.phone_id||!line.waba_id||!/^\+[1-9]\d{5,14}$/.test(line.display_phone))return null;
  const tag=createHmac('sha256',key).update(JSON.stringify(['lumina/web/whatsapp/1',site.company_id,
    site.embed_id,site.origin,site.version,line.phone_id,line.waba_id,line.linked_at,line.display_phone])).digest('base64url');
  // Offer only a shortcut. Availability, service choice and confirmation
  // belong to a new WhatsApp conversation, never to the embedded chat.
  const booking=Boolean(db.get(`SELECT 1 FROM agenda_resources r
    WHERE r.company_id=? AND r.mode IN ('auto','review')
      AND NOT EXISTS(SELECT 1 FROM agenda_google g WHERE g.company_id=r.company_id
        AND g.token IS NOT NULL AND (g.renew_required=1 OR g.last_sync<?)) LIMIT 1`,site.company_id,seconds()-300));
  return {tag,phone:line.display_phone,booking};
}
export function openWeb(db,key,embed,referer,platform,tag) {
  const {site,profile}=published(db,embed);
  let from;
  try {from=new URL(referer).origin;} catch {}
  requireThat(from===site.origin,'Sitio sin autorización para mostrar el chat.',403);
  limit(db,'chat:open:'+embed,1200,10);
  const value=uuid()+'.'+(seconds()+3600);
  const line=tag&&widgetWhatsApp(db,key,site,platform);
  const whatsapp=line&&equal(tag,line.tag)?'https://wa.me/'+line.phone.slice(1):'';
  return {name:profile.name,origin:site.origin,token:value+'.'+sign(key,site,value),whatsapp,booking:Boolean(whatsapp&&line.booking)};
}
function visibleMessages(db,id,after) {
  return db.all('SELECT seq,author,body,sent FROM assistant_web_messages WHERE thread_id=? AND seq>? ORDER BY seq LIMIT 150',id,after)
    .map(m=>m.author==='ai'?{...m,body:customerCopy(m.body)}:m);
}
const threadFor=(db,id,company)=>db.get('SELECT * FROM assistant_web_threads WHERE id=? AND company_id=?',id,company);
const record=(db,id,author,body,message)=>db.run('INSERT INTO assistant_web_messages(thread_id,author,body,sent,message_id) VALUES(?,?,?,?,?)',id,author,body,seconds(),message);

export async function webTurn(db,key,platform,embed,data) {
  const {site,profile}=published(db,embed),company=site.company_id;
  const {id,expires}=session(key,site,data.token);
  const after=integer(data.after??'0','último mensaje',{max:Number.MAX_SAFE_INTEGER});
  const snapshot=()=>{
    const current=threadFor(db,id,company);
    return {messages:visibleMessages(db,id,after),human:Boolean(current?.human||gate(db,company,'web',id)),closed:current?.revision>=60};
  };
  if(data.action==='updates'){
    limit(db,'chat:read:'+embed,3000,1);
    const result=snapshot();
    if(data.receipt!==undefined){
      // Reconcile one interrupted send without resubmitting the message or
      // exposing message identifiers from this or any other conversation.
      requireThat(isId(data.receipt),'Revisa el envío.');
      result.received=Boolean(db.get(`SELECT 1 FROM assistant_web_messages m
        JOIN assistant_web_threads t ON t.id=m.thread_id
        WHERE t.company_id=? AND t.id=? AND m.author='visitor' AND m.message_id=?`,company,id,data.receipt));
    }
    return result;
  }
  requireThat(data.device===undefined||isId(data.device),'Revisa la opción para recordar este dispositivo.');
  const identity=data.device?[site.embed_id,site.origin,data.device]:null;
  if(data.action==='forget'){
    requireThat(identity,'Falta el identificador de este dispositivo.');
    limit(db,'chat:forget:'+embed,100,10);
    return db.transaction(()=>{
      const last=db.get('SELECT max(seq) seq FROM assistant_web_messages WHERE thread_id=?',id);
      clientMemory(db,key,company,'web',id,identity,'').forget(last.seq||0);
      return {forgotten:true};
    });
  }
  requireThat(data.action==='send'&&isId(data.message),'Revisa el mensaje.');
  const question=text(data.body,'mensaje',1,1000);
  const lease=uuid(),clock=seconds();
  const start=db.transaction(()=>{
    db.run(`INSERT INTO assistant_web_threads(id,company_id,web_version,expires,last_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING`,
      id,company,site.version,expires,clock);
    const thread=threadFor(db,id,company);
    requireThat(thread?.web_version===site.version,'Vuelve a abrir el chat.',403);
    const already=db.get("SELECT body FROM assistant_web_messages WHERE thread_id=? AND message_id=? AND author='visitor'",id,data.message);
    if(already){
      requireThat(already.body===question,'Este envío ya se usó.',409);
      return null;
    }
    requireThat(thread.lease_until<=clock,'Hay una respuesta en curso.',409);
    requireThat(thread.revision<60,'Esta conversación llegó al límite.',429);
    limit(db,'chat:turns:'+embed,100,10);
    limit(db,'chat:day:'+company,600,1440);
    db.run('UPDATE assistant_web_threads SET lease=?,lease_until=? WHERE id=?',lease,clock+90,id);
    const recent=db.all(`SELECT author,body,sent FROM assistant_web_messages WHERE thread_id=? AND seq>? ORDER BY seq DESC LIMIT 48`,id,historyCut(db,company,'web',id))
      .reverse().map(m=>({role:m.author==='visitor'?'user':'assistant',content:m.body,at:m.sent}));
    const history=activeHistory(recent,question,clock);
    const draft=thread.draft&&clock-thread.last_at<3600?thread.draft:null;
    return {thread:{...thread,draft},history,options:optionsFor(db,company)};
  });
  if(!start)return snapshot();
  const {thread,history,options}=start;
  try{
    const memory=clientMemory(db,key,company,'web',id,identity,question,history);
    let result=null;
    if(!thread.human&&!gate(db,company,'web',id)){
      try{
        requireThat(platform.aiReady,'La IA no está disponible.',503);
        result=await withUsage(db,company,'web',id,()=>proposeReply(platform,{...profile,...options,channel:'web',memory},history,question,false,
          thread.draft?JSON.parse(thread.draft):null,clock),{message:data.message});
      }catch(error){
        if(!(error instanceof BudgetStop))result={handoff:true};
      }
    }
    return db.transaction(()=>{
      const latest=published(db,embed);
      requireThat(latest.site.version===site.version && latest.site.company_id===company && expires>seconds() &&
        ['name','offering','voice','details','escalation'].every(k=>latest.profile[k]===profile[k]) &&
        optionsFor(db,company).version===options.version && threadFor(db,id,company)?.lease===lease,
        'El chat cambió. Vuelve a intentarlo.',409);
      if(gate(db,company,'web',id,true))result=null;
      record(db,id,'visitor',question,data.message);
      if(result?.answer){
        requireThat(memory.current(),'Tus preferencias cambiaron. Vuelve a enviar el mensaje.',409);
        const reply=record(db,id,'ai',result.answer,data.message);
        memory.commit(reply.lastInsertRowid);
      }
      if(result&&!result.handoff)countWebReply(db,company);
      const draft=result?.handoff?null:result?.draft===undefined?thread.draft:JSON.stringify(result.draft);
      db.run(`UPDATE assistant_web_threads SET last_at=?,lease=NULL,lease_until=0,human=?,draft=?,revision=revision+1 WHERE id=?`,
        seconds(),Number(Boolean(thread.human||result?.handoff)),draft,id);
      return snapshot();
    });
  } catch(error){
    db.run('UPDATE assistant_web_threads SET lease=NULL,lease_until=0 WHERE id=? AND lease=?',id,lease);
    throw error;
  }
}

export function webFilters(query){
  const page=integer(query.get('page')||'0','página',{max:100000});
  const status=choice(query.get('status')||'all',['all','team','ai','closed'],'el filtro');
  return {page,status};
}
const webScope=`WITH scoped AS (
    SELECT t.id,t.last_at,t.human,t.revision,t.expires,t.web_version,t.lease_until,
      CASE WHEN t.web_version<>? OR t.expires<=? OR t.revision>=60 THEN 'closed'
        WHEN t.human=1 OR ? OR EXISTS(SELECT 1 FROM assistant_spend_controls s
         WHERE s.company_id=t.company_id AND s.channel='web' AND s.thread=t.id AND s.paused=1) THEN 'team' ELSE 'ai' END AS mode
    FROM assistant_web_threads t WHERE t.company_id=? AND t.revision>0) `;
export function webCounts(db,company,site,now=seconds()){
  return db.get(webScope+`SELECT count(*) AS "all",count(*) FILTER (WHERE mode='team') AS team,
    count(*) FILTER (WHERE mode='ai') AS ai,count(*) FILTER (WHERE mode='closed') AS closed FROM scoped`,site.enabled?site.version:-1,now,Number(!!gate(db,company,'preview','')),company);
}
// Confirm reception only upon a stored visitor message for the current
// installation. Opening the widget, previewing it or copying HTML proves nothing.
// Use the most recently active conversation. Never load the visitor text here.
export function webReceipt(db,site){
  if(!site.enabled)return null;
  const result=db.get(`SELECT t.id, (SELECT m.sent FROM assistant_web_messages m
      WHERE m.thread_id=t.id AND m.author='visitor' ORDER BY m.seq DESC LIMIT 1) AS received
    FROM assistant_web_threads t
    WHERE t.company_id=? AND t.web_version=? AND t.revision>0
    ORDER BY t.last_at DESC,t.id LIMIT 1`,site.company_id,site.version);
  return result?.received?result:null;
}

export function webInbox(db,company,site,filters,chat,{check=false}={}){
  const now=seconds(),scope=webScope;
  const args=[site.enabled?site.version:-1,now,Number(!!gate(db,company,'preview','')),company];
  const counts=webCounts(db,company,site,now);
  const {status}=filters;
  const page=Math.min(filters.page,Math.max(0,Math.ceil(counts[status]/25)-1));
  const rows=db.all(scope+`SELECT t.*,
    (SELECT substr(m.body,1,112) FROM assistant_web_messages m WHERE m.thread_id=t.id ORDER BY seq DESC LIMIT 1) AS preview
    FROM scoped t WHERE (?='all' OR mode=?) ORDER BY last_at DESC,id LIMIT 25 OFFSET ?`,...args,status,status,page*25);
  const selected=chat&&isId(chat)?db.get(scope+'SELECT * FROM scoped WHERE id=?',...args,chat):null;
  requireThat(chat==null||selected,'Conversación no encontrada.',404);
  return {page,status,counts,rows,now,more:counts[status]>(page+1)*25,selected,messages:selected&&!check?visibleMessages(db,chat,0):[]};
}
export function webWrite(db,actor,data) {
  requireThat(actor.kind!=='AGENCY' && can(actor,'AI','EDIT'),'Sin permiso para responder.',403);
  const company=actor.company_id;
  db.transaction(()=>{
    webBusiness(db,company);
    const site=webSite(db,company);
    const chat=isId(data.chat)&&threadFor(db,data.chat,company);
    requireThat(chat?.revision,'Conversación no encontrada.',404);
    requireThat(site.enabled&&assistantPlan(db,company).web&&chat.web_version===site.version&&chat.expires>seconds(),'La sesión de la página terminó.',409);
    requireThat(String(chat.revision)===data.revision && chat.lease_until<=seconds() && chat.revision<60,
      'El chat cambió. Actualízalo antes de responder.',409);
    const reply=data.action==='reply';
    requireThat(reply||data.action==='resume'&&chat.human,'Acción no disponible.');
    if(reply)record(db,chat.id,'team',text(data.body,'respuesta',1,2000),uuid());
    db.run(`UPDATE assistant_web_threads SET last_at=?,human=?,draft=NULL,revision=revision+1,lease=NULL,lease_until=0 WHERE id=?`,
      seconds(),Number(reply),chat.id);
    event(db,actor,company,'SERVICE','AI',reply?'CHAT_WEB_RESPUESTA':'CHAT_WEB_REANUDADO',chat.id,'AI');
  });
}

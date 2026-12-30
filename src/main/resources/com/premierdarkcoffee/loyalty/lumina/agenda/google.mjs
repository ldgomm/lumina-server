import {createHash} from 'node:crypto';
import {seal,unseal,randomCode,digest} from '../access/security.mjs';
import {Problem,requireThat as need,zone} from '../shared/domain.mjs';
import {operatingSql,operationState} from '../businesses/operation-state.mjs';
import {clock,id,midnight,dateAt,day} from './bookings.mjs';

export const callback='/bookings/google/callback';
const endpoint='https://www.googleapis.com/calendar/v3/calendars';
const scope='https://www.googleapis.com/auth/calendar.app.created';
const iso=seconds=>new Date(seconds*1000).toISOString();
const config=db=>db.get('SELECT * FROM agenda_oauth_client WHERE id=1');
const connection=(db,c)=>db.get('SELECT * FROM agenda_google WHERE company_id=?',c);
const ctx=(c,cal)=>'agenda:'+c+':'+cal;
const calendarPath=cal=>endpoint+'/'+encodeURIComponent(cal)+'/events';
const delay=120;
export function googleStatus(db,c){
  const link=connection(db,c);
  const pending=db.get('SELECT count(*) AS n FROM agenda_exports WHERE company_id=? AND dirty=1',c).n;
  return {configured:Boolean(config(db)),connected:Boolean(link?.token),url:link?.token?
    'https://calendar.google.com/calendar/u/0/r?cid='+encodeURIComponent(link.calendar):'',pending,
    last:link?.last_sync,error:link?.failure,busy:link?.conflict,
    renew:Boolean(link?.renew_required),expires:link?.refresh_expires||0};
}
export function clientInfo(db){
  const cfg=config(db);
  return {client:cfg?.client||'',rev:cfg?.rev||0};
}
export function saveClient(db,key,data){
  const client=data.client?.trim()||'', secret=data.secret?.trim()||'';
  need(/^[a-zA-Z0-9_-]{5,180}\.apps\.googleusercontent\.com$/.test(client)&&/^[!-~]{8,512}$/.test(secret),'Revisa las credenciales del cliente web.');
  db.transaction(()=>{
    const old=clientInfo(db);
    need(String(old.rev)===data.rev,'Otro administrador actualizó Google. Recarga el formulario.',409);
    need(!old.client||client===old.client||!db.get('SELECT 1 FROM agenda_google LIMIT 1'),
      'Este cliente OAuth ya tiene calendarios. Conserva su identificador.',409);
    db.run('INSERT OR REPLACE INTO agenda_oauth_client VALUES(1,?,?,?)',client,seal(key,'agenda:client:'+client,secret),old.rev+1);
    db.run('DELETE FROM agenda_auth');
    db.run("UPDATE agenda_google SET next_sync=0,generation=lower(hex(randomblob(16))),lease=0 WHERE token IS NOT NULL");
  });
}
export function authorize(db,key,actor,origin){
  const cfg=config(db);
  need(cfg,'Primero configura el acceso a Google en Administración.',409);
  const state=randomCode(),verifier=randomCode(),now=clock();
  db.transaction(()=>{
    db.run('DELETE FROM agenda_auth WHERE expires<=?',now);
    need(!db.get("SELECT 1 FROM agenda_auth WHERE company_id=? AND code=''",actor.company_id),'La autorización está en curso. Espera un momento.',409);
    db.run('INSERT OR REPLACE INTO agenda_auth VALUES(?,?,?,?,?,?,?,NULL)',digest(state),actor.company_id,actor.id,digest(actor.csrf),
      seal(key,'agenda:state:'+state,verifier),now+600,cfg.rev);
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:cfg.client,scope,state,
    redirect_uri:origin+callback,access_type:'offline',response_type:'code',prompt:'consent',
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')});
}
// Strict cookies stay strict. Stage the encrypted code, then resume on a same-origin page with CSRF.
export function receive(db,key,query){
  const state=query.get('state'),code=query.get('code');
  if(!/^[a-zA-Z0-9_-]{43}$/.test(state)||query.has('error')||!code||code.length>4096)return null;
  const row=db.get('UPDATE agenda_auth SET code=? WHERE state=? AND expires>? AND code IS NULL RETURNING actor',
    seal(key,'agenda:code:'+state,code),digest(state),clock());
  return row?state:null;
}
export function sessionFor(db,actor,state){
  const row=db.get('SELECT * FROM agenda_auth WHERE state=? AND company_id=? AND actor=? AND session=? AND expires>?',
    digest(String(state)),actor.company_id,actor.id,digest(actor.csrf),clock());
  need(row?.code&&row.rev===config(db)?.rev,'Este enlace venció o pertenece a otra sesión. Abre Google desde tu Agenda.',403);
  return row;
}
class RemoteError extends Error{
  constructor(status,reason=''){super('Google Calendar');this.status=status;this.reason=reason;}
}
async function request(transport,url,options={}){
  const resp=await transport(url,{...options,redirect:'error',signal:AbortSignal.timeout(9000)});
  if(!resp.ok){
    // Never log OAuth responses, URLs with account identifiers or provider text.
    let error;
    try{error=(await resp.json()).error;}catch{}
    const reason=url==='https://oauth2.googleapis.com/token'?
      (['invalid_grant','invalid_client','unauthorized_client'].includes(error)?error:'oauth'):
      (['rateLimitExceeded','userRateLimitExceeded','quotaExceeded'].includes(error?.errors?.[0]?.reason)?'quota':'calendar');
    throw new RemoteError(resp.status,reason);
  }
  return resp.status===204?{}:resp.json();
}
async function exchange(transport,key,cfg,fields){
  const tokens=await request(transport,'https://oauth2.googleapis.com/token',{method:'POST',
    body:new URLSearchParams({...fields,client_id:cfg.client,client_secret:unseal(key,'agenda:client:'+cfg.client,cfg.secret)})});
  if(!tokens.access_token)throw new RemoteError(502);
  if(tokens.scope&&!tokens.scope.split(' ').includes(scope))throw new RemoteError(403,'scope');
  return tokens;
}
const expiresAt=(auth,now)=>Number.isSafeInteger(auth.refresh_token_expires_in)&&auth.refresh_token_expires_in>0
  ? now+auth.refresh_token_expires_in : 0;
const api=(transport,token)=>(url,method='GET',json,etag)=>request(transport,url,{method,headers:{
  Authorization:'Bearer '+token,'Content-Type':'application/json',...(etag?{'If-Match':etag}:{})},
  body:json?JSON.stringify(json):undefined});
export async function finish({db,key,actor,origin,transport,current},state){
  const c=actor.company_id, cfg=config(db);
  const row=db.transaction(()=>{
    const auth=sessionFor(db,actor,state);
    db.run("UPDATE agenda_auth SET code='',expires=? WHERE state=?",clock()+60,auth.state);
    return auth;
  });
  const stillValid=()=>{
    current();
    need(db.get("SELECT 1 FROM agenda_auth WHERE state=? AND code='' AND expires>?",row.state,clock())&&config(db)?.rev===row.rev,
      'La configuración cambió. Solicita la autorización otra vez.',409);
  };
  try{
    const auth=await exchange(transport,key,cfg,{grant_type:'authorization_code',redirect_uri:origin+callback,
      code_verifier:unseal(key,'agenda:state:'+state,row.verifier),code:unseal(key,'agenda:code:'+state,row.code)});
    stillValid();
    need(auth.refresh_token,'Permite el acceso sin conexión para poder sincronizar.',409);
    const go=api(transport,auth.access_token);
    let calendar=connection(db,c)?.calendar;
    if(calendar)await go(calendarPath(calendar)+'?maxResults=1');
    else {
      const name=db.get('SELECT name FROM companies WHERE id=?',c).name;
      calendar=(await go(endpoint,'POST',{summary:'Lúmina · '+name,timeZone:zone})).id;
      need(calendar,'Google no pudo crear el calendario del negocio.',502);
    }
    db.transaction(()=>{
      stillValid();
      db.run(`INSERT INTO agenda_google(company_id,calendar,token,generation,refresh_expires) VALUES(?,?,?,?,?)
        ON CONFLICT(company_id) DO UPDATE SET token=excluded.token,generation=excluded.generation,
        last_sync=0,next_sync=0,lease=0,failure='',attempts=0,renew_required=0,refresh_expires=excluded.refresh_expires`,
        c,calendar,seal(key,ctx(c,calendar),auth.refresh_token),id(),expiresAt(auth,clock()));
      db.run(`INSERT INTO agenda_exports(company_id,booking_id,event_id)
        SELECT company_id,id,'la'||id FROM agenda_bookings WHERE company_id=? AND end_at>? AND status='confirmed'
        ON CONFLICT(booking_id) DO UPDATE SET dirty=1`,c,clock());
    });
  }catch(e){
    if(e instanceof Problem)throw e;
    throw new Problem('No se pudo autorizar Google Calendar. Revisa el cliente web, el permiso y la cuenta elegida.',502);
  }finally{db.run('DELETE FROM agenda_auth WHERE state=?',row.state);}
}
export function disconnect(db,c){
  db.transaction(()=>{
    db.run('DELETE FROM agenda_auth WHERE company_id=?',c);
    db.run("UPDATE agenda_google SET token=NULL,lease=0,generation=?,last_sync=0,failure='',conflict=0,renew_required=0,refresh_expires=0 WHERE company_id=?",id(),c);
    db.run('DELETE FROM agenda_busy WHERE company_id=?',c);
  });
}
const timestamp=e=>e?.date?midnight(e.date):Date.parse(e?.dateTime)/1000;
const owned=(event,b)=>event?.extendedProperties?.private?.lumina===b.booking_id;
const label=b=>(b.source==='block'?'Bloqueo':'Reserva')+' · '+b.resource_name+' · #'+b.code+(b.units>1?' · '+b.units+' cupos':'');
// Google treats descriptions as HTML. Only include a deliberately shared
// booking detail, never the customer's name, contact or conversation.
const detail=b=>b.share_detail&&b.detail?'Motivo o detalle · '+b.detail.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'):'';
const fields=b=>({summary:label(b),...(detail(b)?{description:detail(b)}:{}),
  start:{dateTime:iso(b.start_at),timeZone:zone},end:{dateTime:iso(b.end_at),timeZone:zone},
  extendedProperties:{private:{lumina:b.booking_id}},visibility:'private'});
const exportsSql=`SELECT x.*,b.start_at,b.end_at,b.status,b.source,b.units,b.code,b.revision,b.detail,b.share_detail,r.name AS resource_name
  FROM agenda_exports x JOIN agenda_bookings b ON x.booking_id=b.id AND x.company_id=b.company_id
  JOIN agenda_resources r ON b.resource_id=r.id AND r.company_id=b.company_id WHERE x.company_id=?`;
function same(e,b){
  return e.summary===label(b)&&timestamp(e.start)===b.start_at&&timestamp(e.end)===b.end_at&&
    (detail(b)?e.description===detail(b):!e.description?.startsWith('Motivo o detalle · '));
}
async function pull(db,c,go,path,now){
  const from=midnight(dateAt(now)),until=from+367*day;
  const remote=new Map(),busy=[],seen=new Set();
  const query=new URLSearchParams({timeMin:iso(from),timeMax:iso(until),singleEvents:'true',maxResults:'1000',
    fields:'nextPageToken,items(id,status,start,end,summary,description,transparency,extendedProperties,etag)'});
  let page;
  do{
    if(page)query.set('pageToken',page);
    const response=await go(path+'?'+query);
    if(!Array.isArray(response.items)||seen.size>=100)throw new RemoteError(503);
    for(const event of response.items){
      if(event.status==='cancelled')continue;
      remote.set(event.id,event);
    }
    page=response.nextPageToken;
    if(page&&seen.has(page))throw new RemoteError(503);
    if(page)seen.add(page);
  }while(page);
  db.transaction(()=>{
    const managed=new Map(db.all(exportsSql+' AND (b.end_at>? OR x.dirty=1)',c,from).map(b=>[b.event_id,b]));
    for(const [eventId,event] of remote){
      const b=managed.get(eventId);
      if(b&&owned(event,b))continue;
      if(event.transparency==='transparent')continue;
      const start=Math.floor(timestamp(event.start)),end=Math.ceil(timestamp(event.end));
      if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new RemoteError(503);
      busy.push([start,end]);
    }
    db.run('DELETE FROM agenda_busy WHERE company_id=?',c);
    for(const [start,end] of busy)db.run('INSERT INTO agenda_busy VALUES(?,?,?)',c,start,end);
    for(const b of managed.values()){
      const event=remote.get(b.event_id);
      if(b.status==='confirmed'&&b.end_at>now&&b.start_at<until&&(!event||!same(event,b)||!owned(event,b)))
        db.run('UPDATE agenda_exports SET dirty=1 WHERE booking_id=?',b.booking_id);
    }
    const conflicts=db.get(`SELECT COUNT(*) AS n FROM agenda_bookings b WHERE company_id=? AND end_at>? AND status!='cancelled'
      AND EXISTS(SELECT 1 FROM agenda_busy g WHERE g.company_id=b.company_id AND g.start_at<b.end_at AND g.end_at>b.start_at)`,c,now).n;
    db.run('UPDATE agenda_google SET last_sync=?,conflict=? WHERE company_id=?',now,conflicts,c);
  });
  return remote;
}
async function exportOne(db,c,go,path,remote,b){
  const url=path+'/'+b.event_id;
  let e=remote.get(b.event_id);
  if(!e){
    try{e=await go(url);}
    catch(err){if(![404,410].includes(err.status))throw err;if(err.status===410)e={status:'cancelled'};}
  }
  if(e?.status==='cancelled'){
    // Google can retain tombstones. A deleted managed appointment gets a new durable ID.
    if(b.status==='confirmed'){
      db.run('UPDATE agenda_exports SET event_id=?,dirty=1 WHERE company_id=? AND booking_id=? AND event_id=?',
        'la'+id(),c,b.booking_id,b.event_id);
      return;
    }
  }else if(e){
    if(!owned(e,b)||!e.etag)throw new RemoteError(412);
    if(b.status!=='confirmed')await go(url,'DELETE',null,e.etag);
    else if(!same(e,b))await go(url,'PUT',fields(b),e.etag);
  }else if(b.status==='confirmed'){
    await go(path,'POST',{id:b.event_id,...fields(b)});
  }
  db.run(`UPDATE agenda_exports SET synced=?,dirty=0 WHERE company_id=? AND booking_id=? AND event_id=?
    AND EXISTS(SELECT 1 FROM agenda_bookings b JOIN agenda_resources r ON b.resource_id=r.id
    WHERE b.id=? AND b.revision=? AND r.name=?)`,b.revision,c,b.booking_id,b.event_id,b.booking_id,b.revision,b.resource_name);
}
export async function syncGoogle(db,key,transport=fetch,only=null,halt=()=>false){
  const start=clock();
  const row=db.transaction(()=>{
    const r=db.get(`SELECT g.* FROM agenda_google g WHERE token IS NOT NULL AND renew_required=0 AND lease<=? AND next_sync<=?
      AND (? IS NULL OR company_id=?) AND `+operatingSql('g.company_id')+' ORDER BY next_sync LIMIT 1',start,start,only,only);
    if(r)db.run('UPDATE agenda_google SET lease=?,next_sync=? WHERE company_id=?',start+120,start+delay,r.company_id);
    return r;
  });
  if(!row)return false;
  const c=row.company_id;
  const guard=()=>{
    const g=connection(db,c);
    if(halt()||!g?.token||g.generation!==row.generation||g.lease!==start+120||clock()>=start+110||
       operationState(db,c)!=='ACTIVE')throw new RemoteError(503);
  };
  try{
    const token=await exchange(transport,key,config(db),{grant_type:'refresh_token',refresh_token:unseal(key,ctx(c,row.calendar),row.token)});
    guard();
    // A short-lived access token never replaces the offline grant. Save a
    // rotation only while we still own this exact calendar and worker lease.
    if(token.refresh_token||token.refresh_token_expires_in){
      const next=token.refresh_token?seal(key,ctx(c,row.calendar),token.refresh_token):row.token;
      db.run(`UPDATE agenda_google SET token=?,refresh_expires=? WHERE company_id=? AND generation=? AND lease=?`,
        next,expiresAt(token,start)||(token.refresh_token?0:row.refresh_expires),c,row.generation,start+120);
    }
    const fetchGoogle=api(transport,token.access_token);
    const go=async(...args)=>{
      guard();
      let response;
      try{response=await fetchGoogle(...args);}finally{guard();}
      return response;
    };
    const path=calendarPath(row.calendar);
    const remote=await pull(db,c,go,path,start);
    guard();
    let failed=null;
    const changes=db.all(exportsSql+' AND x.dirty=1 ORDER BY x.synced,b.updated_at LIMIT 40',c);
    for(const b of changes){
      guard();
      try{await exportOne(db,c,go,path,remote,b);}
      catch(e){if(e.status!==412)throw e;failed=e;}
    }
    if(failed)throw failed;
    db.run(`UPDATE agenda_google SET lease=0,attempts=0,failure='',
      next_sync=CASE WHEN EXISTS(SELECT 1 FROM agenda_exports WHERE company_id=? AND dirty=1)
      THEN ? ELSE next_sync END WHERE company_id=? AND generation=?`,c,clock()+3,c,row.generation);
  }catch(e){
    const renew=e.reason==='invalid_grant'||e.reason==='scope';
    const failure=renew?'Google ya no acepta el permiso anterior. Renueva la autorización con la misma cuenta para recuperar el calendario.':
      ['invalid_client','unauthorized_client'].includes(e.reason)?'La agencia debe revisar el cliente de Google configurado en Lúmina.':
      e.status===412?'Conflicto de edición en Google. Revisa los eventos.':
      e.reason==='calendar'&&[403,404].includes(e.status)?'Revisa el acceso al calendario del negocio en Google.':
      'Google Calendar pendiente. Lúmina reintentará automáticamente.';
    db.run('UPDATE agenda_google SET lease=0,failure=?,renew_required=?,attempts=attempts+1,next_sync=? WHERE company_id=? AND generation=? AND lease=?',
      failure,Number(renew),clock()+Math.min(240,15*2**Math.min(4,row.attempts)),c,row.generation,start+120);
  }
  return true;
}
export function googleWorker(db,key,transport){
  let stopped=false,work;
  const wake=()=>{
    if(!stopped&&!work)work=(async()=>{
      db.run('DELETE FROM agenda_auth WHERE expires<=?',clock());
      for(let i=0;i<12&&!stopped;i++)if(!await syncGoogle(db,key,transport,null,()=>stopped))break;
    })().catch(()=>console.warn('Agenda · se reintentará la sincronización.')).finally(()=>{work=null;});
    return work;
  };
  return {wake,stop:()=>{stopped=true;return work;}};
}

import {can,requireAgency} from '../access/accounts.mjs';
import {requireOperating} from '../businesses/control.mjs';
import {ownerCheck} from '../assistant/profile.mjs';
import {requireThat as need,integer,Problem,searchText} from '../shared/domain.mjs';
import {assistantPlan} from '../memberships/assistant-plan.mjs';
import {send,json} from '../presentation/pages/http.mjs';
import {agendaPage,adminPage,consentPage,bookingIssue,bookingSearchPage} from '../presentation/pages/agenda-page.mjs';
import {notify} from '../agenda/chat.mjs';
import {clock,pendingReservations,resources,resource,byId,day,dateAt,midnight,plus,dow,saveResource,change,updateDetail,availabilityForDay,minutes,human} from '../agenda/bookings.mjs';
import {authorize,callback,clientInfo,disconnect,finish,googleStatus,receive,saveClient,sessionFor} from '../agenda/google.mjs';

export function googleReturn(db,key,query,res){
  const state=receive(db,key,query);
  res.setHeader('Referrer-Policy','no-referrer');
  const path=state?'/bookings/google/confirm?state='+state:'/bookings?tab=google';
  const message=state?'Regresa a la sesión donde abriste la Agenda para terminar la vinculación.':'La autorización se canceló o el enlace ya se utilizó.';
  return send(res,state?200:400,'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lúmina · Google Calendar</title><link rel="stylesheet" href="/assets/agenda.css"></head><body class="ag-return"><main><h1>Google Calendar</h1><p>'+message+'</p><a href="'+path+'">Continuar en Lúmina</a></main></body></html>');
}
const root='/bookings';
// Reflect only the local export acknowledgement. A read never wakes Google or creates events.
// Only an editor can ask for a slot in a booking form. Exclude an existing
// reservation from the capacity check solely when that exact, editable
// revision still belongs to this service. No client data is required.
function openTimes(db,company,query){
  const changing=query.has('booking');
  const r=resource(db,company,query.get('resource'));
  const expected=['resource','rules','date',...(changing?['booking','revision']:[]),
    ...(r.kind==='night'?['nights']:r.kind==='party'?['units']:[])];
  need(query.size===expected.length&&expected.every(name=>query.getAll(name).length===1),
    'Revisa los datos del horario.');
  need(query.get('rules')===String(r.revision),'Los horarios cambiaron. Vuelve a abrir la Agenda.',409);
  const now=clock();
  const b=changing?byId(db,company,query.get('booking')):null;
  if(b)need(b.resource_id===r.id&&b.source!=='block'&&b.status!=='cancelled'&&b.end_at>now&&
    String(b.revision)===query.get('revision'),'La reserva cambió. Vuelve a abrir la Agenda.',409);
  const date=query.get('date');
  midnight(date);
  need(date>='2001-01-01'&&date<='2098-12-31','Fecha fuera de rango.');
  const units=r.kind==='party'?integer(query.get('units'),'personas',{min:1,max:r.capacity}):1;
  const nights=r.kind==='night'?integer(query.get('nights'),'noches',{min:1,max:90}):1;
  const {slots,reason,alternatives=[]}=availabilityForDay(db,r,date,units,nights,now,b?.id);
  const option=slot=>({date:dateAt(slot.start_at),time:slot.time,free:slot.free,
    ...(r.kind==='night'?{departure:human(slot.end_at)}:{})});
  return {date,slots:slots.map(option),reason:reason||'',alternatives:alternatives.map(option)};
}

function syncStatus(db,c,query){
  const ids=(query.get('items')||'').split(',');
  need(query.size===1&&ids.length<=25&&new Set(ids).size===ids.length&&ids.every(id=>/^[0-9a-f]{32}$/.test(id)),
    'Elige las reservas visibles de tu agenda.');
  const rows=db.all(`SELECT b.id,b.revision,b.status,x.synced,x.dirty
    FROM agenda_bookings b LEFT JOIN agenda_exports x ON x.company_id=b.company_id AND x.booking_id=b.id
    WHERE b.company_id=? AND b.id IN (${ids.map(()=>'?').join(',')})`,c,...ids);
  need(rows.length===ids.length,'Actualiza tu agenda.',404);
  const g=googleStatus(db,c);
  return {connected:g.connected,fresh:Boolean(g.last&&clock()-g.last<=300&&!g.error),pending:g.pending,review:!!(g.error||g.busy),
    items:rows.map(b=>({id:b.id,revision:b.revision,
      synced:g.connected&&b.status==='confirmed'&&b.dirty===0&&b.synced===b.revision}))};
}
// Count a stay on each day it overlaps. The right endpoint is exclusive,
// so a reservation ending at midnight never occupies the following day.
function calendarDates(db,date,monthly,filterExpr,values,now){
  const [year,month]=date.split('-').map(Number);
  const length=monthly?new Date(Date.UTC(year,month,0)).getUTCDate():7;
  const start=monthly?midnight(date.slice(0,8)+'01'):midnight(date)-day*((dow(date)+6)%7);
  const slots=Array.from({length},(_,i)=>start+i*day);
  // One indexed read per week or month. No customer details are loaded
  // until the user opens a particular day.
  const columns=slots.map((_,i)=>
    'count(*) FILTER (WHERE start_at<? AND end_at>?) AS d'+i+
    ",count(*) FILTER (WHERE status='pending' AND start_at<? AND end_at>?) AS p"+i);
  const totals=db.get('SELECT '+columns.join(',')+" FROM agenda_bookings b WHERE "+filterExpr+
    " AND status!='cancelled' AND start_at<? AND end_at>?",
    ...slots.flatMap(at=>[at+day,at,at+day,Math.max(at,now)]),...values,start+length*day,start);
  return slots.map((at,i)=>({date:dateAt(at),n:totals['d'+i],pending:totals['p'+i]}));
}
// An owner's lookup refers to one exact, company-scoped code. Read the last
// local acknowledgement only. Neither customer details nor Google credentials
// belong in a receipt, even for the owner.
function calendarCheck(db,c,query){
  if(!query.has('reference'))return null;
  const code=query.get('reference').trim().replace(/^#\s*/,'').toUpperCase();
  if(query.getAll('reference').length!==1||!/^[0-9A-F]{10}$/.test(code))
    return {error:'Escribe los 10 caracteres del código. Puedes incluir el signo #.'};
  const b=db.get(`SELECT b.company_id,b.id,b.code,b.resource_id,b.source,b.status,b.start_at,b.end_at,b.created_at,b.revision,
      r.name AS service,x.synced,x.dirty,
      EXISTS(SELECT 1 FROM agenda_busy g WHERE g.company_id=b.company_id AND g.start_at<b.end_at AND g.end_at>b.start_at) AS conflict
    FROM agenda_bookings b JOIN agenda_resources r ON r.company_id=b.company_id AND r.id=b.resource_id
    LEFT JOIN agenda_exports x ON x.company_id=b.company_id AND x.booking_id=b.id
    WHERE b.company_id=? AND b.code=?`,c,code);
  if(!b)return {error:'No encontramos ese código en tu negocio. Revisa la referencia de la reserva o del bloqueo.'};
  return {...b,href:bookingReturn(db,b,{after_scope:'same'})};
}

function view(db,actor,query,edit,platform,recovery={}){
  const c=actor.company_id,now=clock();
  const date=query.get('date')||dateAt(),begin=midnight(date);
  need(date>='2001-01-01'&&date<='2098-12-31','Fecha fuera de rango.');
  const tab=query.get('tab')||'day',offset=integer(query.get('page')||'0','página',{min:0,max:100000})*25;
  if(['settings','google'].includes(tab))need(actor.kind==='OWNER','Esta sección es para el dueño.',403);
  const list=resources(db,c),newItem=tab==='settings'&&query.get('new')==='1';
  const filter=query.get('resource')||((tab==='settings'&&!newItem||tab==='availability')?list[0]?.id||'':'');
  const category=db.get('SELECT category FROM companies WHERE id=?',c)?.category;
  const preset=query.get('preset');
  const kind=['party','night','slot'].includes(preset)?preset:
    category==='HOTEL'?'night':['CAFE','PIZZERIA','RESTAURANT','BURGERS','FAST_FOOD'].includes(category)?'party':'slot';
  need(!filter||list.some(x=>x.id===filter),'Recurso desconocido.',404);
  const values=[c,filter,filter];
  const filterExpr=" b.company_id=? AND (?='' OR b.resource_id=?) ";
  const count=pendingReservations(db,c,now,filter);
  const wa=db.get('SELECT connected,enabled_since,review_state FROM assistant_profiles WHERE company_id=?',c);
  const plan=wa?.review_state==='APPROVED'?assistantPlan(db,c):null;
  const frame={actor,edit,date,tab,list,filter,kind,count,offset,now,monthly:query.get('span')==='month',...recovery,saved:query.get('saved'),google:googleStatus(db,c),
    canTest:actor.kind==='OWNER'&&plan&&!plan.paused,
    wa:Boolean(wa?.connected&&wa.enabled_since!==null&&wa.review_state==='APPROVED'&&platform.metaReady&&platform.aiReady&&plan.whatsapp)};
  // Count current revisions only. A previously exported time does not acknowledge a move.
  if(tab==='google') {
    const receipts=db.get(`SELECT
      count(*) FILTER (WHERE b.status='confirmed' AND b.source!='block') AS bookings,
      count(*) FILTER (WHERE b.status='confirmed' AND b.source='block') AS blocks,
      count(*) FILTER (WHERE b.status='pending') AS review,
      count(*) FILTER (WHERE b.status='confirmed' AND (x.booking_id IS NULL OR x.dirty=0 AND x.synced<>b.revision)) AS untracked,
      count(*) FILTER (WHERE b.status='confirmed' AND x.synced=b.revision AND x.dirty=0) AS synced
      FROM agenda_bookings b LEFT JOIN agenda_exports x ON x.company_id=b.company_id AND x.booking_id=b.id
      WHERE b.company_id=? AND b.status!='cancelled' AND b.end_at>?`,c,now);
    return agendaPage({...frame,receipts,check:calendarCheck(db,c,query)});
  }
  if(!list.length||tab==='settings')return agendaPage(frame);
  if(tab==='availability'||tab==='new'&&edit){
    const r=list.find(x=>x.id===filter)||list[0];
    const units=r.kind==='party'?integer(query.get('units')||'1','personas',{min:1,max:100000}):1;
    const nights=r.kind==='night'?integer(query.get('nights')||'1','noches',{min:1,max:90}):1;
    const time=query.get('time')||'';
    if(time)minutes(time);
    if(tab==='availability')need(query.getAll('time').length<=1,'Elige una sola hora para consultar.');
    const inspectAt=r.kind==='night'?'arrival':time;
    const availability=tab==='availability'?availabilityForDay(db,r,date,units,nights,now,'',inspectAt):null;
    return agendaPage({...frame,r,units,nights,time,availability});
  }

  const timeline=tab==='next'||tab==='pending';
  const confirmed=tab==='next'&&query.get('only')==='confirmed';
  const monthly=tab==='day'&&query.get('span')==='month';
  const dates=timeline?[]:calendarDates(db,date,monthly,filterExpr,values,now);
  const condition=tab==='pending'?["AND b.status='pending' AND b.end_at>?",now]:
    confirmed?["AND b.status='confirmed' AND b.source!='block' AND b.start_at>=?",now]:
    tab==='next'?["AND b.status!='cancelled' AND b.end_at>?",now]:['AND b.start_at<? AND b.end_at>?',begin+day,begin];
  // A cancellation or approval can empty the last page of a queue.
  if(offset){
    const total=db.get('SELECT COUNT(*) AS n FROM agenda_bookings b WHERE '+filterExpr+condition[0],
      ...values,...condition.slice(1)).n;
    frame.offset=Math.min(offset,Math.max(0,Math.floor((total-1)/25))*25);
  }
  const rows=db.all(`SELECT b.*,t.peer,x.synced AS exported,x.dirty AS waiting
    FROM agenda_bookings b LEFT JOIN agenda_exports x ON x.company_id=b.company_id AND x.booking_id=b.id
    LEFT JOIN assistant_threads t ON t.id=b.thread_id AND t.company_id=b.company_id
    WHERE `+filterExpr+condition[0]+' ORDER BY b.start_at,b.created_at,b.id LIMIT 26 OFFSET ?',...values,...condition.slice(1),frame.offset);
  const busy=tab==='day'?db.all('SELECT * FROM agenda_busy WHERE company_id=? AND start_at<? AND end_at>? ORDER BY start_at LIMIT 100',c,begin+day,begin):[];
  return agendaPage({...frame,dates,rows,busy,confirmed,monthly});
}
// Names stay in the POST body. The exact code is company-scoped and works
// even for an old cancellation. A partial name uses a bounded date range.
function bookingLookup(db,company,data){
  need(Object.keys(data).every(k=>['_csrf','term_text','period'].includes(k)),'Usa los campos de Buscar en Agenda.');
  const raw=String(data.term_text||'').trim().replace(/\s+/gu,' '),past=data.period==='recent';
  need(past||data.period==='next','Elige cuándo buscar.');
  const code=raw.replace(/^#\s*/,'').toUpperCase(),exact=/^[0-9A-F]{10}$/.test(code);
  if(raw.startsWith('#')&&!exact)return {error:'Escribe los 10 caracteres del código que aparece junto al horario.'};
  if(raw.length<2||raw.length>80||!/\p{L}|\p{N}/u.test(raw))return {error:'Escribe al menos dos caracteres del nombre o el código completo.'};
  // Ongoing blocks can start up to 366 days ago.
  const now=clock(),oldest=past?midnight(plus(dateAt(now),-90)):now-366*day;
  const period=past?'b.start_at>=? AND b.end_at<=?':'b.start_at>=? AND b.end_at>?';
  const where=exact?'b.code=?':period+' AND instr(search_text(b.name),?)>0';
  const args=exact?[code]:[oldest,now,searchText(raw)];
  const order=past?'DESC':'ASC';
  const rows=db.all('SELECT b.id,b.name,b.code,b.status,b.start_at,b.end_at,b.source,r.name AS service '+
    'FROM agenda_bookings b JOIN agenda_resources r ON r.company_id=b.company_id AND r.id=b.resource_id '+
    'WHERE b.company_id=? AND '+where+' ORDER BY b.start_at '+order+',b.created_at '+order+',b.id '+order+' LIMIT 9',company,...args);
  return {past,exact,more:rows.length>8,rows:rows.slice(0,8).map(b=>({
    ...b,href:root+'/open/'+encodeURIComponent(b.id)
  }))};
}

// Only fixed, local views can be restored. Never accept a client-supplied
// destination, business, service id or free text for the return address.
function afterView(data,resourceId){
  const view=data.after;
  const tab=view==='pending'?'pending':view==='next'||view==='confirmed'?'next':'day';
  const page=tab!=='day'&&/^\d{1,5}$/.test(data.after_page||'')?Number(data.after_page):0;
  return {tab,monthly:view==='month',confirmed:view==='confirmed',
    offset:page*25,filter:data.after_scope==='same'?resourceId:''};
}
function bookingReturn(db,b,data,saved){
  const v=afterView(data,b.resource_id);
  const date=dateAt(b.start_at);
  const query=new URLSearchParams({tab:v.tab,date});
  if(saved)query.set('saved',saved);
  if(v.filter)query.set('resource',v.filter);
  if(v.confirmed)query.set('only','confirmed');
  if(v.tab!=='day'){
    if(v.offset)query.set('page',String(v.offset/25));
    return root+'?'+query+'#agenda-result';
  }
  if(v.monthly)query.set('span','month');
  // The exact ordering of the day view, including cancelled rows and stays
  // already in progress. The saved reservation may be beyond the first page.
  const begin=midnight(date);
  const {n}=db.get(`SELECT COUNT(*) AS n FROM agenda_bookings b
    WHERE b.company_id=? AND (?='' OR b.resource_id=?) AND b.start_at<? AND b.end_at>?
      AND (b.start_at,b.created_at,b.id)<(?,?,?)`,b.company_id,v.filter,v.filter,
    begin+day,begin,b.start_at,b.created_at,b.id);
  if(n>=25)query.set('page',String(Math.floor(n/25)));
  return root+'?'+query+'#booking-'+encodeURIComponent(b.id);
}

// Recover only the expected fields of the failed form. Do not reflect
// arbitrary POST fields, confirmation, scope or revision into a retry.
function recoverBooking(db,actor,action,data,issue) {
  const company=actor.company_id;
  const booking=['move','cancel','approve','detail'].includes(action)?byId(db,company,data.booking):null;
  const r=resource(db,company,booking?.resource_id||data.resource);
  const stale=Boolean(booking&&(String(booking.revision)!==data.revision ||
    booking.status==='cancelled'||booking.end_at<=clock()||
    action==='approve'&&(booking.status!=='pending'||booking.start_at<=clock())||
    ['move','detail'].includes(action)&&booking.source==='block'));
  const draft={};
  const clean=(name,max)=>typeof data[name]==='string'&&data[name].length<=max?data[name]:'';
  function safeDay(key){
    const value=clean(key,10);
    if(value<'2001-01-01'||value>'2098-12-31')return '';
    try{midnight(value);return value;}catch(error){if(!(error instanceof Problem))throw error;return '';}
  }
  if(!stale&&action==='detail'&&data.clear!=='yes'){
    draft.detail=clean('detail',240);
    draft.share_detail=data.share_detail==='yes'?'yes':'';
  }
  if(!stale&&['create','block','move'].includes(action)){
    draft.date=safeDay('date');
    draft.time=clean('time',5);
    if(action!=='move')draft.name=clean('name',100);
    if(action==='create'){
      draft.contact=clean('contact',80);
      draft.detail=clean('detail',240);
      draft.share_detail=data.share_detail==='yes'?'yes':'';
    }
    if(action==='block'){
      draft.until=safeDay('until');
      draft.end=clean('end',5);
    }else{
      if(r.kind==='party')draft.units=clean('units',6);
      if(r.kind==='night')draft.nights=clean('nights',2);
    }
  }
  return bookingIssue({actor,action,resource:r,booking,draft,issue,stale,origin:afterView(data,r.id)});
}

export async function agendaRoutes({db,key,res,actor,getActor,method,path,query,data,render,redirect,origin,google,queue,transport,platform}){
  if(path==='/admin/agenda-google'){
    requireAgency(actor);
    if(method==='GET')return render(adminPage(actor,origin+callback,clientInfo(db),query.get('saved')));
    saveClient(db,key,data);
    google.wake();
    return redirect(path+'?saved=1');
  }
  const c=actor.company_id,owner=actor.kind==='OWNER',edit=owner||can(actor,'AI','EDIT');
  need(c&&(owner||actor.kind==='COLLABORATOR'&&can(actor,'AI')),'Tu cuenta no tiene acceso a esta agenda.',403);
  requireOperating(db,c);
  if(path.startsWith(root+'/open/')){
    need(method==='GET','Consulta la reserva desde Agenda.',405);
    const key=path.slice((root+'/open/').length);
    need(/^[0-9a-f]{32}$/.test(key)&&!query.size,'No encontramos esa reserva.',404);
    // Resolve the current date and page at click time, even after a move.
    return redirect(db.readSnapshot(()=>{
      const row=db.get('SELECT id,company_id,resource_id,start_at,created_at FROM agenda_bookings WHERE company_id=? AND id=?',c,key);
      need(row,'No encontramos esa reserva.',404);
      return bookingReturn(db,row,{after_scope:'same'});
    }));
  }
  if(path===root+'/find'){
    need(method==='POST','Abre la búsqueda desde Agenda.',405);
    need(query.size===0,'Busca desde tu propia Agenda.');
    const result=db.readSnapshot(()=>bookingLookup(db,c,data));
    return render(bookingSearchPage(actor,result,data));
  }
  if(path===root+'/openings'){
    need(method==='GET','Solo puedes consultar los horarios.',405);
    need(edit,'Necesitas permiso para editar la Agenda.',403);
    return json(res,200,db.readSnapshot(()=>openTimes(db,c,query)));
  }
  if(path===root+'/sync-status'){
    need(method==='GET','Solo puedes consultar el estado de los envíos.',405);
    return json(res,200,db.readSnapshot(()=>syncStatus(db,c,query)));
  }
  if(method==='GET'&&path===root)return render(db.readSnapshot(()=>view(db,actor,query,edit,platform)));
  if(path.startsWith(root+'/google/')){
    need(owner,'Solo el dueño puede vincular Google Calendar.',403);
    const googlePage=root+'?tab=google';
    if(method==='GET'&&path===root+'/google/confirm'){
      const state=query.get('state');sessionFor(db,actor,state);
      return render(consentPage(actor,null,state));
    }
    need(method==='POST','Usa la Agenda para continuar.',405);
    if(path===root+'/google/start')return render(consentPage(actor,authorize(db,key,actor,origin)));
    if(path===root+'/google/finish'){
      await finish({db,key,actor,origin,transport,current:()=>ownerCheck(db,getActor,actor)},data.state);
    }else if(path===root+'/google/disconnect'){
      need(data.confirm==='yes','Confirma la desvinculación.');
      disconnect(db,c);
      return redirect(googlePage+'&saved=off');
    }else if(path===root+'/google/sync'){
      need(!googleStatus(db,c).renew,'Primero renueva la autorización de Google Calendar.',409);
      db.run('UPDATE agenda_google SET next_sync=0 WHERE company_id=? AND token IS NOT NULL',c);
    }else throw new Problem('Acción desconocida.',404);
    google.wake();
    return redirect(googlePage+'&saved=sync');
  }
  need(method==='POST'&&edit,'Necesitas permiso para editar la Agenda.',403);
  if(path===root+'/resource'){
    need(owner,'Solo el dueño configura los horarios.',403);
    let r;
    try{
      r=saveResource(db,c,data);
    }catch(error){
      if(!(error instanceof Problem)||![400,409].includes(error.status))throw error;
      // A rejected edit cannot borrow a newer revision, create a different
      // resource or reveal fields from another business.
      const q=new URLSearchParams({tab:'settings',...(data.id?{resource:data.id}:{new:'1'})});
      return render(db.readSnapshot(()=>view(db,actor,q,edit,platform,{draft:data,issue:error.message})),error.status);
    }
    return redirect(root+'?tab=settings&saved=resource&resource='+r);
  }
  const action=path.slice(root.length+1);
  let saved;
  try{
    if(action==='cancel')need(data.confirm==='yes','Confirma la cancelación.');
    saved=db.transaction(()=>{
      if(action==='detail'){
        const b=updateDetail(db,c,{actor:actor.id},data);
        return {alert:false,destination:bookingReturn(db,b,data,b.detail?'detail':'cleared')};
      }
      const b=change(db,c,{actor:actor.id},action,data);
      const alert=notify(db,b,action);
      return {alert,destination:bookingReturn(db,b,data,alert?'queued':b.thread_id?'manual':action)};
    });
  }catch(error){
    if(!(error instanceof Problem)||![400,409].includes(error.status)||
      !['create','block','approve','move','cancel','detail'].includes(action))throw error;
    return render(db.readSnapshot(()=>recoverBooking(db,actor,action,data,error.message)),error.status);
  }
  if(saved.alert)queue.wake();
  google.wake();
  return redirect(saved.destination);
}

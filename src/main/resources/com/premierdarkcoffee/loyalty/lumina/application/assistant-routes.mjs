import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { usageToday } from '../memberships/assistant-usage.mjs';
import { googleStatus } from '../agenda/google.mjs';
import { attentionToday } from '../assistant/attention.mjs';
import { activityVersion } from '../assistant/activity.mjs';
import { threadHistory } from '../assistant/whatsapp-history.mjs';
import { whatsappPage, whatsappPanels, threadUrl } from '../presentation/pages/whatsapp-history.mjs';
import {previewTurn} from '../assistant/preview.mjs';
import {withUsage,gate,BudgetStop,monthly} from '../assistant/spend.mjs';
import {threadSpend} from '../assistant/spend-report.mjs';
import {reservationTest} from '../agenda/reservation-test.mjs';
import {bookingTestPage} from '../presentation/pages/booking-test.mjs';
import {resources} from '../agenda/bookings.mjs';
import { assistantOffer } from '../memberships/rates.mjs';
import { webSite } from '../assistant/web.mjs';
import { agencyOverview } from '../assistant/agency.mjs';
import { agencyAssistantPage } from '../presentation/pages/assistant-admin.mjs';
import { catalogView } from '../assistant/catalog.mjs';
import { createHmac } from 'node:crypto';
import { can, limit, requireOwner } from '../access/accounts.mjs';
import { equal } from '../access/security.mjs';
import { busySending, inboxStamp, personalInbox, setReturnPolicy, setTeamTimer, teamSettings } from '../assistant/team-return.mjs';
import { optionsFor, saveOptions } from '../assistant/followup.mjs';
import { mediaOptions, saveMediaOptions } from '../assistant/media-settings.mjs';
import { ingest, inWindow, teamAction } from '../assistant/messages.mjs';
import { checkRevision, completeConnection, disconnectPhone, linkPhone, ownerCheck, profileFor, setReplies, seconds } from '../assistant/profile.mjs';
import { caseFolder, casePath } from '../production/inbox.mjs';
import { decideReview, editableProfile, editorSheet, requireApproved, saveAssistantSheet, submittedSheet } from '../assistant/review.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { assistantPage, signupPage } from '../presentation/pages/assistant-page.mjs';
import { reviewDetailPage, reviewPath } from '../presentation/pages/assistant-review-pages.mjs';
import { json, readBytes, send } from '../presentation/pages/http.mjs';
import { assistantStart, inactiveServicePage } from '../presentation/pages/welcome-pages.mjs';
import { choice, integer, Problem, requireThat, text, uuid } from '../shared/domain.mjs';

export async function assistantWebhook({db,platform,queue,req,res,target}) {
  requireThat(platform.secret && platform.verifyToken,'La conexión con WhatsApp está pendiente.',503);
  if (req.method === 'GET') {
    requireThat(target.searchParams.get('hub.mode') === 'subscribe' && equal(target.searchParams.get('hub.verify_token'),platform.verifyToken),'Verificación de WhatsApp inválida.',403);
    const challenge = target.searchParams.get('hub.challenge');
    requireThat(challenge?.length && challenge.length <= 512,'Desafío inválido.');
    return send(res,200,challenge,'text/plain; charset=utf-8');
  }
  requireThat(req.method === 'POST','Método no permitido.',405);
  requireThat(req.headers['content-type']?.split(';')[0] === 'application/json','Se requiere JSON.',415);
  const signature = req.headers['x-hub-signature-256'];
  requireThat(typeof signature === 'string' && /^sha256=[a-f0-9]{64}$/.test(signature),'Firma de Meta inválida.',403);
  const raw = await readBytes(req,4*1024*1024);
  requireThat(equal(signature,'sha256='+createHmac('sha256',platform.secret).update(raw).digest('hex')),'Firma de Meta inválida.',403);
  let body;
  try { body=JSON.parse(raw.toString('utf8')); } catch { throw new Problem('Mensaje de Meta inválido.'); }
  ingest(db,body);
  send(res,200,'OK','text/plain; charset=utf-8');
  queue.wake();
}

// The selected conversation must still belong to the authorized receiver.
// No names, phone numbers, contacts, tokens or calendar IDs in this projection.
function linkedBookings(db,profile,thread){
  const now=seconds();
  return db.all(`SELECT b.id,b.code,b.status,b.start_at,b.end_at,b.revision,r.name AS service,
      CASE WHEN length(g.token)>0 THEN 1 ELSE 0 END AS connected,x.synced,x.dirty
    FROM agenda_bookings b JOIN assistant_threads t ON t.id=b.thread_id AND t.company_id=b.company_id
    JOIN agenda_resources r ON r.company_id=b.company_id AND r.id=b.resource_id
    LEFT JOIN agenda_google g ON g.company_id=b.company_id
    LEFT JOIN agenda_exports x ON x.company_id=b.company_id AND x.booking_id=b.id
    WHERE b.company_id=? AND t.phone_id=? AND b.thread_id=? AND b.source='whatsapp' AND b.end_at>?
      AND (b.status='confirmed' OR (b.status='pending' AND b.start_at>?))
    ORDER BY b.start_at,b.created_at,b.id LIMIT 4`,profile.company_id,profile.phone_id,thread,now,now);
}

export async function assistantRoutes({db,key,platform,queue,compactPreview=false,activity,getActor,actor,method,path,query,data,res,render,redirect}) {
  requireThat(actor.kind !== 'AGENCY' && actor.company_id && !query.has('company'),'Abre esta área desde la cuenta de tu negocio.',403);
  requireOperating(db,actor.company_id);
  const ownerProfile=()=>editableProfile(db,profileFor(db,actor.company_id));
  let p = ownerProfile();
  const offer=actor.kind==='OWNER'&&method==='GET'&&path==='/assistant'?assistantOffer(query.get('offer')):null;
  if(offer&&!p)return render({title:'Lúmina IA',body:assistantStart(actor,offer),omitCourtesy:true});
  if(offer?.web&&p?.review_state==='APPROVED')return redirect('/assistant/web');
  if (!p && method === 'GET' && path === '/assistant' && actor.kind === 'OWNER')
    return render({title:'Lúmina IA',body:inactiveServicePage(actor,'AI')},409);
  requireThat(p,'Activa Lúmina IA desde Mis servicios.',409);
  const plan=assistantPlan(db,actor.company_id);
  if(plan.tracked&&!plan.whatsapp)p={...p,enabled_since:null};
  const web=webSite(db,actor.company_id,plan);
  if (actor.kind==='COLLABORATOR'&&method==='GET'&&path==='/assistant'&&p.enabled_since===null&&web.enabled&&can(actor,'AI'))return redirect('/assistant/web');
  if (actor.kind !== 'OWNER') requireThat(p.enabled_since !== null && can(actor,'AI'),'No tienes acceso a las conversaciones de este negocio.',403);
  const current = () => ownerCheck(db,getActor,actor);
  const context = {db,key,platform,current};
  const pageNo = integer(query.get('page') || '0','página',{max:100000});
  const view = (preview=null,extra={},status=200) => {
    const threads = personalInbox(db,p,pageNo);
    const teamTimer=teamSettings(db,p.company_id);
    const canReply=can(actor,'AI','EDIT');
    const notices = {attention:'Preferencias de atención guardadas.',draft:'Borrador guardado.',submitted:p.review_state==='PENDING'?'Ficha enviada a Admin.':p.update?'Cambios enviados a Admin. La ficha aprobada sigue vigente.':null,
      profile:p.review_state==='APPROVED'?'Tu ficha aprobada sigue vigente.':null,linked:'Número autorizado. Completa la conexión de WhatsApp.',connected:'Conexión confirmada. Ya puedes activar las respuestas.',replies:'Estado de las respuestas actualizado.',disconnected:'Número desvinculado.'};
    const saved = query.get('saved');
    const conversation=actor.kind==='OWNER'&&p.review_state!=='DRAFT'&&caseFolder(db,actor,p.company_id,'ai',p.company_id)!=='removed'?casePath('ai',p.company_id):null;
    return render(assistantPage({actor,offer,profile:p,web,canReply,attention:attentionToday(db,actor),plan:actor.kind==='OWNER'?plan:null,
      ...(actor.kind==='OWNER'&&p.review_state==='APPROVED'?{bookings:resources(db,p.company_id),google:googleStatus(db,p.company_id),
        usage:{...usageToday(db,p.company_id,plan.day),month:monthly(db,p.company_id)},media:mediaOptions(db,p)}:{}),
      teamTimer,teamSaved:query.get('saved'),prefs:optionsFor(db,p.company_id),platform,conversation,threads:threads.slice(0,30),pageNo,more:threads.length>30,preview,edit:query.get('edit')==='1',notice:!extra.error&&Object.hasOwn(notices,saved)?notices[saved]:'',...extra}),status);
  };
  if (method === 'GET' && path === '/assistant') return view();
  const threadPath = /^\/assistant\/threads(?:\/(\d+))?$/.exec(path);
  const filters=()=>({
    status:choice(query.get('status')||'all',['all','team','ai','manual','timed'],'el filtro'),
    q:text(query.get('q')||'','búsqueda',0,80),page:pageNo,
  });
  const liveReply=method==='POST'&&path==='/assistant/thread'&&data.action==='reply'&&data.live_scope!==undefined;
  function conversations(id,error='',status=200) {
    requireThat(p.review_state==='APPROVED'&&p.phone_id&&p.connected,'Vincula primero la línea de WhatsApp.',409);
    const thread=id?integer(String(id),'conversación',{min:1}):null;
    const before=query.has('before')?integer(query.get('before'),'mensaje',{min:1}):null;
    requireThat(!before||thread,'Elige una conversación.');
    requireThat(!activity||!before,'Vuelve al chat actual para ver los cambios.',409);
    const filter=filters();
    const model=db.readSnapshot(()=>{
      const profile={company_id:p.company_id,phone_id:p.phone_id,display_phone:p.display_phone,
        active:p.enabled_since!==null&&platform.metaReady&&platform.aiReady,
        team_minutes:teamSettings(db,p.company_id).minutes,auto_minutes:optionsFor(db,p.company_id).minutes};
      const chats=threadHistory(db,profile,{...filter,thread,before},{check:activity?.check});
      if(chats.selected)chats.selected.spend=threadSpend(db,actor,p.company_id,'whatsapp',thread);
      return {actor,profile,web:web.enabled,now:seconds(),...chats,canReply:can(actor,'AI','EDIT'),
        bookings:chats.selected&&!before?linkedBookings(db,profile,chats.selected.id):[],
        windowOpen:inWindow(chats.selected?.last_in),busy:thread&&busySending(db,thread),
        stamp:chats.selected?.human?inboxStamp(db,thread):chats.selected?.spend.stamp||null,
        draft:error&&data?.action==='reply'?(data.answer||''):'',error};
    });
    if((method==='GET'||liveReply)&&!before) {
      const {selected,profile,canReply,stamp,windowOpen,busy}=model;
      const scope=['whatsapp',profile.phone_id,thread,selected?.peer,canReply,filter];
      const list=[profile,model.counts,model.items,model.f.page];
      const chat=selected?[selected,profile.active,profile.team_minutes,windowOpen,busy,stamp,model.bookings,model.messages.map(m=>[m.seq,m.state])]:null;
      const version=activityVersion(key,actor,scope,list,chat,activity);
      if(liveReply)return json(res,status,{accepted:!error,stamp:version.stamp,now:model.now,...whatsappPanels(model)});
      if(activity?.check)return json(res,200,version.changed);
      if(activity)return json(res,200,{stamp:version.stamp,now:model.now,...whatsappPanels(model)});
      model.activity=version.stamp;
    }
    return render(whatsappPage(model),status);
  }
  if (method==='GET' && threadPath)return conversations(threadPath[1]);
  if (method === 'POST' && path === '/assistant/thread') {
    requireThat(can(actor,'AI','EDIT'),'Necesitas permiso para responder conversaciones.',403);
    const quick=data.action==='resume-inbox';
    const selection=filters();
    if(liveReply){
      requireThat(data.stamp && !query.has('before'),'Vuelve a abrir la conversación.',409);
      const thread=integer(data.thread,'conversación',{min:1});
      const current=db.get('SELECT peer FROM assistant_threads WHERE id=? AND company_id=? AND phone_id=?',thread,p.company_id,p.phone_id);
      requireThat(current,'Conversación no encontrada.',404);
      activityVersion(key,actor,['whatsapp',p.phone_id,thread,current.peer,true,selection],null,null,{scope:data.live_scope});
    }
    try { teamAction(db,p,data); }
    catch(e) {
      if(quick && e instanceof Problem && e.status===409)return view(null,{teamError:e.message},409);
      if(!quick&&data.stamp!==undefined&&e instanceof Problem&&[400,409].includes(e.status))
        return conversations(data.thread,e.message,e.status);
      throw e;
    }
    if(quick) {
      const back=pageNo && !personalInbox(db,p,pageNo).length ? pageNo-1 : pageNo;
      return redirect('/assistant?saved=resumed&page='+back+'#atencion-personal');
    }
    queue.wake();
    if(liveReply)return conversations(data.thread);
    return redirect(threadUrl(selection,encodeURIComponent(data.thread))+'#mensajes');
  }
  requireOwner(actor);
  if (method==='GET'&&path==='/assistant/booking-test'){
    requireApproved(p);
    const ready=Boolean(p.connected&&p.enabled_since!==null&&platform.metaReady&&platform.aiReady&&p.offering?.trim());
    return render(bookingTestPage(reservationTest(db,p.company_id,query),ready));
  }
  if (method === 'GET' && path === '/assistant/connect') {
    requireApproved(p);
    requireThat(platform.signup,'Lúmina debe habilitar la conexión con Meta.',503);
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' https://connect.facebook.net; style-src 'self'; img-src 'self' data: https://*.facebook.com; connect-src 'self' https://*.facebook.com https://connect.facebook.net; frame-src https://*.facebook.com; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    return send(res,200,signupPage(actor,p,platform.signup));
  }
  requireThat(method === 'POST','Página no encontrada.',404);
  switch (path) {
    case '/assistant/media': {
      saveMediaOptions(db,current(),data);
      return redirect('/assistant?saved=media#whatsapp-media');
    }
    case '/assistant/return': {
      current();
      requireApproved(p);
      checkRevision(p,data.revision);
      requireThat(p.phone_id,'Vincula primero tu línea de WhatsApp.',409);
      try {setReturnPolicy(db,p,data);}
      catch(error){
        if(error instanceof Problem&&[400,409].includes(error.status)){
          const returnError=error.status===409?'Los tiempos cambiaron mientras editabas.':error.message;
          return view(null,{returnError},error.status);
        }
        throw error;
      }
      return redirect('/assistant?saved=return&page='+pageNo+'#whatsapp-return');
    }
    case '/assistant/team-timer': {
      current();
      setTeamTimer(db,p,data);
      return redirect('/assistant?saved=timer&page='+pageNo+'#atencion-personal');
    }
    case '/assistant/attention': {
      current();
      saveOptions(db,p,data);
      return redirect('/assistant?saved=attention');
    }
    case '/assistant/draft': {
      const result=saveAssistantSheet(db,actor,data,false);
      return json(res,200,{sheetRevision:result.sheetRevision,prices:catalogView(editorSheet(ownerProfile()))});
    }
    case '/assistant/profile': {
      requireThat(['submit','draft'].includes(data.intent??'submit'),'Acción de ficha no válida.');
      const submit=data.intent!=='draft';
      try {
        const result=saveAssistantSheet(db,actor,data,submit);
        return redirect('/assistant?saved='+(!submit?'draft':result.state==='APPROVED'?'profile':'submitted'));
      } catch (issue) {
        if (!(issue instanceof Problem) || ![400,409].includes(issue.status)) throw issue;
        p=ownerProfile();
        const conflict=issue.status===409;
        return view(null,{edit:true,error:issue.message,values:conflict?editorSheet(p):{...editorSheet(p),...data},attempt:conflict?data:null},issue.status);
      }
    }
    case '/assistant/link':
      limit(db,'assistant-meta:'+actor.id,15);
      await linkPhone(context,data);return redirect('/assistant?saved=linked');
    case '/assistant/complete':
      await completeConnection(context,data);return redirect('/assistant?saved=connected');
    case '/assistant/disconnect':
      disconnectPhone(db,actor,data);return redirect('/assistant?saved=disconnected');
    case '/assistant/replies':
      try { setReplies(db,actor,data,platform); }
      catch(issue) {
        if(!(issue instanceof Problem)||![400,409].includes(issue.status)||actor.kind!=='OWNER'||!plan.available)throw issue;
        return view(null,{edit:false,error:issue.message},issue.status);
      }
      return redirect('/assistant?saved=replies');
    case '/assistant/preview': {
      checkRevision(p,data.revision);
      const useDraft=p.review_state!=='APPROVED'||data.source!=='approved';
      if(useDraft&&(compactPreview||data.sheet_revision!==undefined))requireThat(String(p.sheet_revision)===data.sheet_revision,
        'El borrador cambió. Revisa la versión guardada antes de probar.',409);
      const sheet=useDraft?editorSheet(p):p;
      requireThat(sheet.offering.trim(),'Guarda la información del negocio antes de probar la respuesta.',409);
      const question=text(data.question,'pregunta',1,1000);
      limit(db,'assistant-preview:'+actor.id,25);
      const channel=choice(data.channel||'whatsapp',['whatsapp','web'],'el canal de prueba');
      const prefs=optionsFor(db,p.company_id);
      const validate=()=>{
        current();
        const latest=profileFor(db,actor.company_id);
        checkRevision(latest,data.revision);
        requireThat((!useDraft||latest.sheet_revision===p.sheet_revision)&&latest.review_state===p.review_state&&
          optionsFor(db,p.company_id).version===prefs.version,'La ficha cambió. Vuelve a probar tu consulta.',409);
      };
      const profile={...p,...sheet,...prefs,channel,...(channel==='web'?{display_phone:undefined}:{})};
      if(gate(db,p.company_id,'preview',channel))throw new BudgetStop();
      const result=await withUsage(db,p.company_id,'preview',channel,()=>
        previewTurn(db,platform,actor,profile,useDraft?'draft':'approved',question,data.conversation,validate),{message:uuid()});
      if(compactPreview)return json(res,200,result);
      return view(result,{edit:useDraft&&p.review_state==='APPROVED'});
    }
    default: throw new Problem('Acción de Lúmina IA no encontrada.',404);
  }
}

export function assistantAdminRoutes({db,platform,actor,company,method,query,data,render,redirect}) {
  if (!company) {
    requireThat(method==='GET','El panel de la agencia es de consulta.',405);
    return render(agencyAssistantPage(db.readSnapshot(()=>agencyOverview(db,actor,platform,query))));
  }
  const show=(extra={},status=200)=>{
    const p=submittedSheet(db,company.id);
    requireThat(p,'Este negocio todavía no ha enviado una ficha de Lúmina IA.',404);
    return render(reviewDetailPage(actor,p,operationState(db,company.id),platform,{...extra,conversation:caseFolder(db,actor,company.id,'ai',company.id)!=='removed'?casePath('ai',company.id):null}),status);
  };
  if(method==='GET') return show();
  try {decideReview(db,actor,company.id,data);return redirect(reviewPath(company.id));}
  catch(issue) {
    if (!(issue instanceof Problem) || ![400,409].includes(issue.status)) throw issue;
    return show({error:issue.message,note:data.note||''},issue.status);
  }
}

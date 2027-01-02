import {clientMemory,historyCut} from './memory.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { customerCopy } from './customer-copy.mjs';
import {gate,withUsage,BudgetStop,blockedStamp,markIssue} from './spend.mjs';
import { confirmReply, stageReply } from '../memberships/assistant-usage.mjs';
import {interpretLocal} from './guided.mjs';
import { agendaProposal, agendaTurn, bookingGuide, pendingBooking, dueReminders, lookupContext, validAlert } from '../agenda/chat.mjs';
import { lookupKinds } from '../agenda/lookup.mjs';
import { createHash,randomUUID } from 'node:crypto';
import { unseal } from '../access/security.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { isId, requireThat, text } from '../shared/domain.mjs';
import { handoffReply, partnerRemoved, profileFor, seconds, tokenContext } from './profile.mjs';
import { afterInference, localReply, offerReply, waitingQuestion } from './conversation.mjs';
import { groupWaiting, optionsFor, pause, recordDraft, resume, tableDraft } from './followup.mjs';
import { busySending, checkInboxRow, releaseIdleTeams, resumeOnTurn, teamAnswered, timedWait } from './team-return.mjs';
import {activeHistory} from './context.mjs';
import { notListed, sensitive, words } from './catalog.mjs';
import { isPointer, offersOverview, wantsOverview } from './overview.mjs';
import { ProviderFailure } from './providers.mjs';
import { mediaReference } from './media-provider.mjs';
import { mediaOptions } from './media-settings.mjs';

const day = 86400;
const validPeer = peer => typeof peer === 'string' && /^(?:[1-9]\d{5,14}|[A-Z]{2}\.(?:ENT\.)?[0-9]{1,32})$/.test(peer);
export const inWindow = time => Number.isSafeInteger(time) && time > seconds()-day && time <= seconds()+60;
const person='(?:persona|human[oa]|asesora?|encargad[oa]|agente|atencion humana)';
const directPerson=new RegExp('^(?:una? )?'+person+'(?: por favor| porfa| otra vez| de nuevo)?$');
const requestPerson=new RegExp('\\b(?:quiero|necesito|prefiero|quisiera|atencion de) (?:un |una |el |la )?'+person+'\\b');
const contactPerson=new RegExp('\\b(?:pasame|comunicame|conectame|transfiereme|pasar|comunicar|conectar|transferir|hablar?|comunicarme|contactar|conversar) (?:con |a )?(?:un |una |el |la |al )?(?:'+person+'|equipo|alguien)\\b');
export function manualRequest(body){
  const s=words(body).split(/\b(?:pero|ahora si)\b/).at(-1).trim().replace(/^(?:(?:hola|por favor|porfa|otra vez) )+/,'');
  if(/\b(?:no (?:quiero|necesito|deseo|hace falta)|sin|evita) que (?:me |nos )?(?:atienda|responda|ayude|escriba|llame)\b/.test(s))return false;
  if(/\b(?:no (?:me |quiero |necesito |hace falta |deseo |prefiero |volver a )*(?:pases|derives|transfieras|hablar|conversar|comunicarme|contactar|(?:una? )?(?:persona|asesora?|agente|humano))|ya (?:hable|me atendio|pedi|solicite)|antes (?:pedi|solicite))\b/.test(s))return false;
  return directPerson.test(s)||requestPerson.test(s)||contactPerson.test(s)||
    /\b(?:que (?:me |nos )?(?:atienda|responda|ayude|escriba|llame)|(?:me |nos )?(?:puede|podria) (?:atender|ayudar|responder)) (?:alguien|(?:una? |el |la )?(?:equipo|persona|human[oa]|asesora?|encargad[oa]|agente))\b/.test(s)||
    /\b(?:human agent|speak to a (?:person|human))\b/.test(s);
}
const rows = value => Array.isArray(value) ? value : [];
const sleepBackoff = n => Math.min(900,5*2**Math.min(n,7));

export function disputedFee(question){
  const s=words(question);
  return /\b(?:recargos?|(?:valor|cargo|importe|cobro|costo|precio) (?:extras?|adicional(?:es)?|de servicio|por servicio)|cobran (?:de mas|extra))\b/.test(s)
    && /\b(?:por ?que|no (?:me |nos |lo )?(?:dijeron|dijo|avisaron|aviso|informaron|mencion\w*|explicaron|entiendo|estoy de acuerdo)|en ningun momento|nunca|reclamo|de donde|ahora|al inicio)\b/.test(s);
}
function handoffText(reason,history,question){
  if(reason==='person')return 'Claro. Te dejo con el equipo. Puedes seguir escribiendo por aquí.';
  if(reason==='media')return 'Gracias por enviarlo. Dejo el archivo para que el equipo lo revise por aquí.';
  if(reason==='staff')return 'Para darte una respuesta precisa, dejo este tema con el equipo.';
  if(/\b(?:reserva\w*|mesa|cita|pedido)\b/.test(words(question)))
    return 'Gracias por los datos. El equipo necesita revisar tu solicitud antes de poder confirmarla.';
  if(history.at(-1)?.role==='assistant'&&history.at(-1).content.endsWith(handoffReply))
    return 'Gracias por la aclaración. El equipo puede ver los nuevos detalles en este chat.';
  return handoffReply;
}

export async function proposeReply(platform,profile,history,question,media=false,draft=null,unix=seconds(),quoted=false,lookup=false) {
  let result,ground=false;
  if (media || (!profile.photo&&manualRequest(question))) result={handoff:true,reason:media?'media':'person'};
  else if(disputedFee(question))result={handoff:true,reason:'staff',
    answer:'Entiendo tu duda sobre el cargo adicional. No tengo cómo verificar por qué se añadió. Dejo la consulta al equipo para que te explique el desglose.'};
  else if(profile.photo){
    const answer=await platform.answer(profile,history,question,unix);
    result=afterInference(answer,question,profile,draft,history);
  }else if(wantsOverview(history,question,quoted)){
    // Start from the approved sheet instead of feeding an earlier pricing loop back to the model.
    const summary=await platform.answer(profile,[],question,unix,{overview:true});
    result=afterInference(summary,question,profile,draft,history,true);
  }else{
    result=offerReply(profile,history,question)||localReply(profile,history,question,draft,unix);
    // A failed word match is not proof the product is missing. Allow a
    // semantic match, retaining the safe answer if inference is unavailable.
    const unmatched=result?.answer===notListed&&typeof platform.answer==='function';
    ground=Boolean(result);
    if(!result||unmatched){
      let inferred;
      try{inferred=await platform.answer(profile,history,question,unix,{lookup});}
      catch(error){if(!unmatched||error instanceof BudgetStop)throw error;}
      if(lookup&&lookupKinds.includes(inferred?.lookup))return {lookup:inferred.lookup};
      if(!unmatched||inferred&&(['policy','person','clarify'].includes(inferred.reason)||
          !inferred.handoff&&['prices','quote','more','unpriced'].includes(inferred.intent)))
        result=afterInference(inferred,question,profile,draft,history);
      ground=Boolean(!inferred||['prices','quote','more','unpriced','accept','decline'].includes(inferred.intent));
    }
  }
  // Tool output is evidence. Let the model phrase the response, even for
  // greetings, clarification after a pause and requests for a person.
  if(result.rephrase)markIssue('unrequested_handoff');
  if(!media&&!profile.photo&&(ground||result.rephrase||result.handoff)&&platform.interpret)
    result=await interpretLocal(platform,profile,history,question,result);
  return {...result,answer:customerCopy(result.answer || handoffText(result.reason,history,question))};
}

// Never queue a second handoff notice for an attachment or a request for a person.
function waitForTeam(db,id,seq,body,plain,received) {
  const answerable=plain&&!manualRequest(body)&&!sensitive(body)&&!disputedFee(body);
  db.run(`INSERT OR IGNORE INTO assistant_waiting(seq,thread_id,can_reply)
    SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM assistant_team_turns WHERE thread_id=? AND answered_at>?)`,
    seq,id,Number(answerable),id,received);
}

function enqueue(db, profile, message) {
  const peer = message.from_user_id || message.from;
  const received = Number(message.timestamp);
  if (!validPeer(peer) || !inWindow(received) || received < profile.enabled_since ||
      typeof message.id !== 'string' || !message.id.length || message.id.length > 500 || message.type === 'system') return;
  const plain = message.type === 'text' && typeof message.text?.body === 'string';
  const body = plain ? message.text.body.trim().slice(0,4096) : 'Mensaje de tipo '+String(message.type || 'multimedia').slice(0,40);
  if (!body) return;
  const receipt = db.run('INSERT INTO assistant_receipts VALUES(?,?,?) ON CONFLICT DO NOTHING',profile.company_id,profile.phone_id,message.id);
  if (!receipt.changes) return;
  const ref=!plain&&mediaReference(message);
  const opt=ref&&mediaOptions(db,profile);
  const authorized=opt&&opt[message.type]&&received>=opt.since;
  const prior=db.get('SELECT id,human,last_in,resumed_at FROM assistant_threads WHERE company_id=? AND phone_id=? AND peer=?',profile.company_id,profile.phone_id,peer);
  const late=prior && received<prior.resumed_at;
  let resumed=false;
  if(prior?.human && !late && received>=prior.last_in) {
    if(plain && (sensitive(body)||disputedFee(body))){
      // A new dispute requires a person even during an active timed conversation.
      pause(db,prior.id,'staff',received);
    }else if((plain&&!manualRequest(body))||authorized)resumed=resumeOnTurn(db,prior,received);
    // A repeated request, an attachment or a follow-up never restarts the first clock.
  }
  const thread = db.get(`INSERT INTO assistant_threads(company_id,phone_id,peer,last_in) VALUES(?,?,?,?)
    ON CONFLICT(company_id,phone_id,peer) DO UPDATE SET last_in=max(last_in,excluded.last_in)
    RETURNING id,human`,profile.company_id,profile.phone_id,peer,received);
  const inserted=db.get(`INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,?,?,?,?)
    ON CONFLICT(thread_id,external_id) DO NOTHING RETURNING seq`,thread.id,message.id,plain?'CUSTOMER':'MEDIA',body,received,thread.human||late?'HELD':'PENDING');
  if(inserted&&!late&&thread.human)waitForTeam(db,thread.id,inserted.seq,body,plain,received);
  if(inserted&&authorized&&!late){
    const args=[inserted.seq,opt.id,message.type,JSON.stringify(ref)];
    if(!thread.human)db.run('INSERT INTO assistant_media_inputs(seq,decision,kind,payload) VALUES(?,?,?,?)',...args);
    else if(timedWait(db,thread.id)){
      db.run(`INSERT INTO assistant_waiting_media(seq,decision,kind,payload)
        SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM assistant_waiting WHERE seq=? AND thread_id=? AND reply_seq IS NULL)`,
        ...args,inserted.seq,thread.id);
    }
  }
  if(inserted&&resumed)groupWaiting(db,thread.id,inserted.seq);
  const reference=message.context?.id;
  if(!inserted||thread.human||late||!plain||!isPointer(body)||typeof reference!=='string'||!reference||reference.length>500)return;
  // The webhook may identify a reply. Never trust quoted text or look up an ID outside this chat.
  const replies=db.all(`SELECT seq,response FROM assistant_messages WHERE thread_id=? AND outbound_id=?
      AND source='CUSTOMER' AND state='SENT' AND seq<? AND received BETWEEN ? AND ? LIMIT 2`,
    thread.id,reference,inserted.seq,Math.max(profile.enabled_since,prior?.resumed_at||0,seconds()-day),received);
  if(replies.length===1&&offersOverview(replies[0].response))
    db.run('INSERT INTO assistant_reply_links(seq,quoted_seq) VALUES(?,?)',inserted.seq,replies[0].seq);
}

function deliveryStatus(db, profile, status) {
  if (typeof status.id !== 'string'||!status.id.trim()||status.id.length>500) return;
  const seq = /^lumina-ai-(\d+)$/.exec(status.biz_opaque_callback_data || '')?.[1] || null;
  // Prefer an already acknowledged outbound ID over a hint. If both are supplied
  // they must identify the same send, including while another request is in flight.
  const row = db.get(`SELECT m.seq,m.thread_id,m.state FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
    WHERE t.company_id=? AND t.phone_id=? AND m.outbound_id=?`,profile.company_id,profile.phone_id,status.id)
    || (seq&&db.get(`SELECT m.seq,m.thread_id,m.state FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
      WHERE t.company_id=? AND t.phone_id=? AND m.seq=? AND m.outbound_id IS NULL`,profile.company_id,profile.phone_id,seq));
  if (!row || seq&&String(row.seq)!==seq || !['SENDING','REVIEW','SENT'].includes(row.state)) return;
  if (status.status === 'failed') {
    db.run("UPDATE assistant_messages SET state='REVIEW',outbound_id=?,claim=NULL WHERE seq=?",status.id,row.seq);
    pause(db,row.thread_id,'review');
  } else if (['sent','delivered','read'].includes(status.status)) {
    db.run("UPDATE assistant_messages SET state='SENT',outbound_id=?,claim=NULL WHERE seq=?",status.id,row.seq);
    if(status.status==='delivered'||status.status==='read')confirmReply(db,profile.company_id,row.seq,status.id);
  }
}

export function ingest(db, payload) {
  if (payload?.object !== 'whatsapp_business_account') return;
  db.transaction(()=>{
    for (const entry of rows(payload.entry)) for (const change of rows(entry?.changes)) {
      const value = change?.value;
      if (change?.field === 'account_update' && value?.event === 'PARTNER_REMOVED') {
        partnerRemoved(db,value.waba_info?.waba_id,Number(entry.time));
        continue;
      }
      const line = value?.metadata?.phone_number_id;
      if (typeof entry.id !== 'string' || typeof line !== 'string' || value.messaging_product !== 'whatsapp') continue;
      const p = db.get('SELECT company_id,phone_id,waba_id,linked_at,connected,enabled_since,review_state FROM assistant_profiles WHERE phone_id=? AND waba_id=?',line,entry.id);
      if (!p || operationState(db,p.company_id) !== 'ACTIVE') continue;
      const active=p.review_state==='APPROVED'&&p.enabled_since!==null&&assistantPlan(db,p.company_id).whatsapp;
      if (change.field === 'messages') {
        for (const status of rows(value.statuses)) if (status) deliveryStatus(db,p,status);
        if (active) for (const message of rows(value.messages)) if (message) enqueue(db,p,message);
      } else if (change.field === 'smb_message_echoes' && active) {
        for (const echo of rows(value.message_echoes)) {
          if (!echo || !inWindow(Number(echo.timestamp)) || Number(echo.timestamp)<p.enabled_since) continue;
          const peer = echo.to_user_id || echo.to;
          if (validPeer(peer)) {
            const at=Number(echo.timestamp);
            if(typeof echo.id==='string' && echo.id && echo.id.length<=500 && !db.run(
              'INSERT INTO assistant_receipts VALUES(?,?,?) ON CONFLICT DO NOTHING',p.company_id,line,echo.id).changes)continue;
            const contact=db.get(`INSERT INTO assistant_threads(company_id,phone_id,peer,human) VALUES(?,?,?,1)
              ON CONFLICT(company_id,phone_id,peer) DO UPDATE SET human=1 WHERE resumed_at<? RETURNING id`,
              p.company_id,line,peer,at);
            if(contact) {
              const h=db.get('SELECT since FROM assistant_pauses WHERE thread_id=?',contact.id);
              if(h && h.since>at)continue;
              pause(db,contact.id,'staff',at);
              teamAnswered(db,contact.id,at);
            }
          }
        }
      }
    }
  });
}

export function threadFor(db, profile, rawId) {
  const thread = db.get('SELECT * FROM assistant_threads WHERE id=? AND company_id=? AND phone_id=?',String(rawId),profile.company_id,profile.phone_id);
  requireThat(thread,'Conversación no encontrada.',404);
  return thread;
}

export function teamAction(db, profile, data) {
  db.transaction(()=>{
    const thread = threadFor(db,profile,data.thread);
    requireThat(['resume','resume-inbox','reply','pin'].includes(data.action),'Acción de conversación desconocida.');
    const pausedReply=data.action==='reply'&&!thread.human&&data.stamp&&data.stamp===blockedStamp(db,profile.company_id,thread.id);
    requireThat(profile.review_state==='APPROVED' && profile.enabled_since !== null && assistantPlan(db,profile.company_id).whatsapp && (thread.human||pausedReply),'La conversación cambió. Vuelve a abrirla.',409);
    if (data.action==='pin') {
      checkInboxRow(db,thread,data);
      requireThat(!busySending(db,thread.id),'Espera a que termine el envío de la respuesta.',409);
      db.run('INSERT OR IGNORE INTO assistant_manual_holds SELECT thread_id FROM assistant_pauses WHERE thread_id=?',thread.id);
      return;
    }
    if (data.action === 'resume' || data.action==='resume-inbox') {
      if(data.action==='resume-inbox'||data.stamp!==undefined)checkInboxRow(db,thread,data);
      requireThat(!busySending(db,thread.id),'Espera a que termine el envío de la respuesta.',409);
      resume(db,thread.id);
      return;
    }
    requireThat(isId(data.key) && inWindow(thread.last_in),'La ventana de respuesta de WhatsApp se cerró. Espera otro mensaje del cliente.',409);
    const body = text(data.answer,'respuesta',1,3500);
    const previous=db.get("SELECT body FROM assistant_messages WHERE thread_id=? AND external_id=? AND source='TEAM'",thread.id,'team:'+data.key);
    if(previous){
      requireThat(previous.body===body,'Esta respuesta ya se envió con otro texto.',409);
      return;
    }
    if(!pausedReply&&data.stamp!==undefined)checkInboxRow(db,thread,data);
    const queued=db.run(`INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'TEAM',?,?,'PENDING')
      ON CONFLICT(thread_id,external_id) DO NOTHING`,thread.id,'team:'+data.key,body,seconds());
    if(queued.changes)pause(db,thread.id,'staff');
  });
}

function historyFor(db,job,seq,enabledSince,turn) {
  const cutoff=Math.max(seconds()-day+1,enabledSince);
  const messages=db.all(`SELECT seq,body,response,received FROM assistant_messages
    WHERE thread_id=? AND seq<? AND received>=? AND source='CUSTOMER' AND state='SENT' AND seq>?
    ORDER BY seq DESC LIMIT 24`,job.thread_id,seq,cutoff,Math.max(job.previous||0,historyCut(db,job.company_id,'whatsapp',job.thread_id))).reverse();
  const history = [];
  for (const m of messages) {
    if(!m.response)continue;
    if(manualRequest(m.body)){history.length=0;continue;}
    // The first answer may concern texts received *before* the deadline.
    // Rebuild that one answered turn from its IDs, never the entire pause.
    if(turn?.seq===m.seq&&turn.at===job.resumed_at){
      const parts=db.all(`SELECT body FROM assistant_messages WHERE thread_id=? AND received>=?
        AND seq IN (SELECT value FROM json_each(?)) ORDER BY seq`,job.thread_id,cutoff,JSON.stringify(turn.ids));
      m.body=waitingQuestion([...parts.map(x=>x.body),m.body]);
    }else if(m.received<job.resumed_at)continue;
    history.push({role:'user',content:m.body,at:m.received},{role:'assistant',content:m.response,at:m.received});
  }
  return activeHistory(history,job.body,job.received);
}

export function assistantQueue(db,key,platform,wakeCalendar=()=>{}) {
  // Bounded, per worker. No extra copy of chat text or change to the transcript.
  const returnedTurns=new Map();
  // Keep only a successful classification for a transient drafting retry.
  // Invalidate it if even one input, draft or configuration item changed.
  const classifications=new Map();
  async function classification(job,check,p,prefs){
    if(!check||!platform.bookingIntent)return null;
    const key=createHash('sha256').update(JSON.stringify([job.thread_id,job.resumed_at,p.revision,prefs.version,check])).digest('hex');
    const hit=classifications.get(job.seq);
    if(hit?.key===key&&hit.expires>seconds())return hit.value;
    const value=await platform.bookingIntent(check);
    if(value!=null){
      if(classifications.size>=128)classifications.delete(classifications.keys().next().value);
      classifications.set(job.seq,{key,value,expires:seconds()+90});
    }
    return value;
  }
  let draining;
  let again = false;
  let closed = false;

  let lastCleanup=0, lastReminders=0, lastReturn=0;
  function claimNext() {
    return db.transaction(()=>{
      if(platform.aiReady && seconds()-lastReturn>=5){releaseIdleTeams(db);lastReturn=seconds();}
      if(seconds()-lastReminders>=30){dueReminders(db);lastReminders=seconds();}
      if(seconds()-lastCleanup>=300) {
        for(const [id,entry] of classifications)if(entry.expires<=seconds())classifications.delete(id);
        db.run('DELETE FROM assistant_table_drafts WHERE expires<=?',seconds());
        db.run('DELETE FROM agenda_drafts WHERE expires<=?',seconds());
        db.run(`DELETE FROM assistant_waiting_media WHERE seq IN (
          SELECT f.seq FROM assistant_waiting_media f JOIN assistant_messages m ON m.seq=f.seq WHERE m.received<=?)`,seconds()-day);
        lastCleanup=seconds();
      }
      // Sending is committed before the HTTP request. A lost acknowledgement belongs to the team.
      const expired = db.all("SELECT seq,thread_id FROM assistant_messages WHERE state='SENDING' AND available<=? LIMIT 100",seconds());
      for (const m of expired) {
        db.run("UPDATE assistant_messages SET state='REVIEW',claim=NULL WHERE seq=?",m.seq);
        pause(db,m.thread_id,'review');
      }
      const job = db.get(`SELECT m.*,t.peer,t.phone_id,t.company_id,t.resumed_at FROM assistant_messages m
        JOIN assistant_threads t ON t.id=m.thread_id WHERE m.state IN ('PENDING','WORKING') AND m.available<=?
        AND NOT EXISTS(SELECT 1 FROM assistant_messages prev WHERE prev.thread_id=m.thread_id AND prev.seq<m.seq
          AND prev.state IN ('PENDING','WORKING','SENDING')) ORDER BY m.seq LIMIT 1`,seconds());
      if (!job) return null;
      job.claim = randomUUID();
      job.attempts++;
      db.run("UPDATE assistant_messages SET state='WORKING',claim=?,available=?,attempts=? WHERE seq=?",job.claim,seconds()+100,job.attempts,job.seq);
      return job;
    });
  }

  function update(job,state,available = 0) {
    return db.run('UPDATE assistant_messages SET state=?,available=?,claim=NULL WHERE seq=? AND claim=?',state,available,job.seq,job.claim).changes;
  }

  function live(job,authorized=false) {
    const p = profileFor(db,job.company_id);
    const t = db.get('SELECT human,last_in FROM assistant_threads WHERE id=?',job.thread_id);
    if (!p || p.review_state!=='APPROVED' || p.enabled_since === null || !p.connected || p.phone_id !== job.phone_id || !assistantPlan(db,job.company_id).whatsapp ||
      job.received < p.enabled_since || !inWindow(job.received) || operationState(db,job.company_id) !== 'ACTIVE' || !inWindow(t.last_in)) {
      update(job,'SKIPPED');
      return null;
    }
    if(job.source!=='TEAM'&&gate(db,job.company_id,'whatsapp',job.thread_id,authorized)){
      update(job,'HELD');
      return null;
    }
    if (job.source==='TEAM'&&job.external_id.startsWith('agenda:')) {
      if(validAlert(db,job,t))return p;
      update(job,'SKIPPED');return null;
    }
    if ((job.source === 'TEAM') !== Boolean(t.human)) {
      if(update(job,'HELD') && job.source!=='TEAM' && !job.response && !job.outbound_id){
        if(sensitive(job.body)||disputedFee(job.body))pause(db,job.thread_id,'staff');
        waitForTeam(db,job.thread_id,job.seq,job.body,job.source==='CUSTOMER',job.received);
      }
      return null;
    }
    return p;
  }

  async function handle(job) {
    const p = live(job);
    if (!p) return;
    const media=job.source==='TEAM'?null:db.get('SELECT * FROM assistant_media_inputs WHERE seq=?',job.seq);
    function stillAllowed(profile){
      const decision=mediaOptions(db,profile);
      return decision.id===media.decision&&Boolean(decision[media.kind])&&job.received>=decision.since;
    }
    // The owner can withdraw permission between retries or during inference.
    if(media?.outcome==='read'&&!stillAllowed(p)){
      if(update(job,'HELD'))pause(db,job.thread_id,'media');
      return;
    }
    if(media?.payload&&job.source==='MEDIA'){
      const current=()=>{
        if(!db.get("SELECT 1 FROM assistant_messages WHERE seq=? AND claim=? AND state='WORKING'",job.seq,job.claim))return false;
        const fresh=live(job);
        return Boolean(fresh&&fresh.revision===p.revision&&stillAllowed(fresh));
      };
      let result;
      try{
        const ref=JSON.parse(media.payload);
        if(current()&&manualRequest(ref.caption))result={outcome:'person'};
        else if(current())result=await platform.readMedia({ref,kind:media.kind,phone:p.phone_id,current,
          token:unseal(key,tokenContext(p.company_id,p.phone_id),p.sealed_token)});
      }catch(error){
        if(error instanceof BudgetStop){update(job,'HELD');return;}
        if(error.retry&&job.attempts<3&&current()){
          update(job,'PENDING',seconds()+sleepBackoff(job.attempts));
          return;
        }
      }
      if(!db.get("SELECT 1 FROM assistant_messages WHERE seq=? AND claim=? AND state='WORKING'",job.seq,job.claim)||!live(job))return;
      if(current()&&result){
        // Persist the interpretation once. A later send retry must never
        // re-upload the file or execute the same agenda action twice.
        db.transaction(()=>{
          db.run('UPDATE assistant_media_inputs SET payload=NULL,outcome=? WHERE seq=?',result.outcome,job.seq);
          media.outcome=result.outcome;
          if(result.outcome==='read'){
            db.run("UPDATE assistant_messages SET source='CUSTOMER',body=? WHERE seq=? AND claim=?",result.text,job.seq,job.claim);
            job.body=result.text;
            job.source='CUSTOMER';
          }
        });
      }
    }
    if(media&&db.get('SELECT 1 FROM assistant_waiting WHERE seq=? AND thread_id=? AND reply_seq IS NOT NULL',job.seq,job.thread_id)){
      // The last message of the group owns the send and any booking action.
      // A failed download is an unreadable part, never an instruction.
      update(job,'HELD');
      return;
    }
    // One reply for the whole unanswered turn. Preserve each original message
    // in the transcript, and use the same group on provider retries.
    const group=job.source!=='TEAM'?db.all(`SELECT m.seq,m.body,m.source,i.kind,i.outcome,i.decision FROM assistant_waiting w
      JOIN assistant_messages m ON m.seq=w.seq AND m.thread_id=w.thread_id
      LEFT JOIN assistant_media_inputs i ON i.seq=m.seq
      WHERE w.thread_id=? AND w.reply_seq=? AND m.state='HELD' AND m.received>=? AND m.received>?
      ORDER BY m.seq DESC LIMIT 20`,job.thread_id,job.seq,p.enabled_since,seconds()-day).reverse():[];
    const files=[...group,media].filter(f=>f?.kind);
    const readable=files.filter(f=>f.outcome==='read');
    const photo=readable.some(f=>f.kind==='image');
    if(photo){
      // A reply to a picture cannot also accept the previous reservation.
      db.run("UPDATE agenda_drafts SET details=json_set(details,'$.interrupted',1) WHERE thread_id=? AND expires>?",job.thread_id,seconds());
    }
    const audio=readable.some(f=>f.kind==='audio');
    const unread=files.find(f=>f.outcome==='unclear'||(!f.outcome&&f.seq!==job.seq));
    const person=files.some(f=>f.outcome==='person')||group.some(m=>m.kind!=='image'&&manualRequest(m.body))||
      (photo&&media?.kind!=='image'&&job.source==='CUSTOMER'&&manualRequest(job.body));
    const review=files.some(f=>f.outcome==='review');
    if(readable.length&&readable.some(f=>f.decision!==mediaOptions(db,p).id)){
      if(update(job,'HELD'))pause(db,job.thread_id,'media');
      return;
    }
    const boundary=job.resumed_at&&db.get('SELECT last_sent FROM assistant_return_boundaries WHERE thread_id=? AND since=?',
      job.thread_id,job.resumed_at);
    job.previous=boundary?.last_sent||0;
    const returned=job.resumed_at>seconds()-day&&!db.get(`SELECT 1 FROM assistant_messages
      WHERE thread_id=? AND source='CUSTOMER' AND state='SENT' AND received>=? AND seq>? AND seq<? LIMIT 1`,
      job.thread_id,boundary?0:job.resumed_at,job.previous,job.seq);
    if(group.length)job.body=waitingQuestion([...group.filter(m=>m.source==='CUSTOMER').map(m=>m.body),job.body]);
    const history=job.source==='CUSTOMER'?historyFor(db,job,group[0]?.seq??job.seq,p.enabled_since,returnedTurns.get(job.thread_id)):[];
    if(job.source==='CUSTOMER'&&!photo&&!person&&!review&&!unread&&!manualRequest(job.body)&&!disputedFee(job.body)){
      p.memory=clientMemory(db,key,job.company_id,'whatsapp',job.thread_id,
        [job.phone_id,job.thread_id,job.peer],job.body,history);
    }
    let answer = job.body, handoff = false, reason='failure', draft;
    const prefs=optionsFor(db,p.company_id);
    if (job.source !== 'TEAM') {
      try {
        const quoted=job.source==='CUSTOMER'&&isPointer(job.body)&&Boolean(db.get(`SELECT 1 FROM assistant_reply_links l
          JOIN assistant_messages m ON m.seq=l.quoted_seq JOIN assistant_threads t ON t.id=m.thread_id
          WHERE l.seq=? AND m.thread_id=? AND m.source='CUSTOMER' AND m.state='SENT'
            AND m.received>=max(t.resumed_at,?,?) AND t.company_id=? AND t.phone_id=?`,
          job.seq,job.thread_id,p.enabled_since,seconds()-day,p.company_id,p.phone_id));
        const eligible=job.source==='CUSTOMER'&&!photo&&!person&&!review&&!unread&&!manualRequest(job.body);
        const context=eligible&&!disputedFee(job.body)?lookupContext(db,job,history,seconds()):null;
        if(context?.skip){update(job,'SKIPPED');return;}
        const scope=await classification(job,context?.check,p,prefs);
        async function agenda(lookup){
          const task={...job,quoted,audio,lookup,fragment:context?.fragment,context:context?.context};
          const proposal=agendaProposal(db,task,seconds(),history);
          const spec=bookingGuide(proposal,job.body);
          if(spec){
            const turn=await platform.interpret(p,history,job.body,spec);
            task.guidance={...turn,block:spec.bloqueVerificado};
          }
          return db.transaction(()=>{
            if(!db.get("SELECT 1 FROM assistant_messages WHERE seq=? AND state='WORKING' AND claim=?",job.seq,job.claim))return;
            const current=live(job,Boolean(spec));
            if(!current)return;
            const again=agendaProposal(db,task,seconds(),history);
            if(current.revision!==p.revision||optionsFor(db,p.company_id).version!==prefs.version||
              JSON.stringify(bookingGuide(again,job.body))!==JSON.stringify(spec)||Boolean(again?.replay)!==Boolean(proposal?.replay)){
              update(job,'PENDING');return;
            }
            return agendaTurn(db,task,seconds(),history);
          });
        }
        const direct=eligible?await agenda(scope):null;
        if(direct===undefined)return;
        const interrupted=eligible&&!direct&&db.get("SELECT details FROM agenda_drafts WHERE thread_id=? AND expires>? AND json_extract(details,'$.interrupted')=1",job.thread_id,seconds());
        if(direct&&db.get(`SELECT 1 FROM agenda_turns t JOIN agenda_exports e ON e.booking_id=t.booking_id
          WHERE t.seq=? AND e.company_id=? AND e.dirty=1`,job.seq,job.company_id))wakeCalendar();
        const localAnswer=text=>({answer:text,handoff:false,draft:null});
        let result=person?{handoff:true,reason:'person',answer:handoffText('person',history,job.body)}:
          // A private file remains for review. It is not a staff reply and
          // cannot start the second timer or block the next conversation.
          review?{handoff:true,reason:'media',
          answer:'Por privacidad, dejo este archivo para que el equipo lo revise en WhatsApp. Si tienes otra consulta, puedes escribir aquí.'}:
          unread?{handoff:false,answer:unread.kind==='audio'?
            'No logré entender bien la nota de voz. ¿Me lo puedes escribir o enviar otro audio?':
            'No distingo bien la foto. ¿Me cuentas qué te gustaría consultar o me envías una imagen más clara?'}:
          direct?localAnswer(direct):
          await proposeReply(platform,{...p,...prefs,returned,protectReturn:job.resumed_at>0,photo,
            ...(interrupted?{tables_mode:'off',interrupted:true,pendingBooking:pendingBooking(JSON.parse(interrupted.details))}:scope==='information'?{tables_mode:'off'}:{})},history,job.body,job.source==='MEDIA',
          tableDraft(db,job.thread_id),job.received,quoted,Boolean(context?.ordinary));
        if(result.lookup){
          const text=await agenda(result.lookup);
          if(!text)return;
          result=localAnswer(text);
        }
        reason=result.reason;
        draft=result.draft;
        handoff = result.handoff;
        answer = result.answer;
        if(person||review||unread){
          const notice=await platform.interpret(p,history,person?'Solicitud de atención personal':unread?'Archivo ilegible':'Archivo privado',
            {type:'aviso',bloqueVerificado:false,referencia:answer});
          answer=notice.text;
        }
      } catch (error) {
        if(error instanceof BudgetStop){classifications.delete(job.seq);update(job,'HELD');return;}
        if (error.retry && job.attempts < 3) {
          update(job,'PENDING',seconds()+sleepBackoff(job.attempts));
          return;
        }
        classifications.delete(job.seq);
        // Never send a fabricated reply on failure. Keep the inbound question
        // available to the operator and to the first turn after resumption.
        db.transaction(()=>{
          if(!update(job,'HELD'))return;
          pause(db,job.thread_id,reason);
          if(job.attempts<3)waitForTeam(db,job.thread_id,job.seq,job.body,
            job.source==='CUSTOMER'&&!photo&&!review&&!person&&!unread,job.received);
        });
        return;
      }
    }

    classifications.delete(job.seq);
    if(job.source!=='TEAM'||job.external_id.startsWith('agenda:'))answer=customerCopy(answer);
    const sending = db.transaction(()=>{
      const fresh = live(job,true);
      if (!fresh) return false;
      if(readable.length&&readable.some(f=>f.decision!==mediaOptions(db,fresh).id)){
        if(update(job,'HELD'))pause(db,job.thread_id,'media');
        return false;
      }
      if (fresh.revision !== p.revision || optionsFor(db,p.company_id).version!==prefs.version) { update(job,'PENDING'); return false; }
      const changed = db.run("UPDATE assistant_messages SET state='SENDING',available=?,response=? WHERE seq=? AND claim=? AND state='WORKING'",
        seconds()+90,answer,job.seq,job.claim).changes;
      if(changed && handoff) pause(db,job.thread_id,reason);
      if(changed&&job.source==='CUSTOMER'){
        if(!handoff)stageReply(db,job);
        else if(job.attempts>1)db.run('DELETE FROM assistant_reply_usage WHERE seq=? AND confirmed_on IS NULL',job.seq);
      }
      return Boolean(changed);
    });
    if (!sending) return;
    try {
      const token=unseal(key,tokenContext(p.company_id,p.phone_id),p.sealed_token);
      const id=await platform.send({phone:p.phone_id,waba:p.waba_id,token,peer:job.peer,body:answer,reference:'lumina-ai-'+job.seq});
      db.transaction(()=>{
        const accepted=db.run("UPDATE assistant_messages SET state='SENT',outbound_id=?,claim=NULL WHERE seq=? AND claim=?",id,job.seq,job.claim);
        const earlyAck=!accepted.changes && db.get("SELECT 1 FROM assistant_messages WHERE seq=? AND state='SENT' AND outbound_id=?",job.seq,id);
        if(accepted.changes || earlyAck)p.memory?.commit(job.seq);
        if(accepted.changes || earlyAck)db.run('DELETE FROM assistant_waiting WHERE thread_id=? AND reply_seq=?',job.thread_id,job.seq);
        if((accepted.changes || earlyAck) && job.source==='TEAM' && job.external_id.startsWith('team:'))
          teamAnswered(db,job.thread_id,seconds(),job.seq);
        if((accepted.changes||earlyAck)&&!handoff&&job.source==='CUSTOMER'&&returned&&(group.length||job.received<job.resumed_at)){
          returnedTurns.delete(job.thread_id);
          returnedTurns.set(job.thread_id,{seq:job.seq,at:job.resumed_at,ids:group.map(m=>m.seq)});
          if(returnedTurns.size>1000)returnedTurns.delete(returnedTurns.keys().next().value);
        }
        if((accepted.changes || earlyAck) && draft!==undefined && optionsFor(db,p.company_id).version===prefs.version &&
          db.get('SELECT 1 FROM assistant_threads WHERE id=? AND human=0',job.thread_id)) recordDraft(db,job.thread_id,draft);
      });
    } catch (error) {
      db.transaction(()=>{
        if (!handoff && error instanceof ProviderFailure && error.retry && !error.uncertain && job.attempts < 4) {
          update(job,'PENDING',seconds()+sleepBackoff(job.attempts));
        } else if (update(job,'REVIEW')) pause(db,job.thread_id,'review');
      });
    }
  }

  async function run() {
    do {
      again = false;
      const workers = Array.from({length:4},async()=>{
        while (!closed) {
          const job = claimNext();
          if (!job) break;
          await withUsage(db,job.company_id,'whatsapp',job.thread_id,()=>handle(job),{message:String(job.seq),attempt:job.attempts});
        }
      });
      await Promise.all(workers);
    } while (again && !closed);
  }
  function wake() {
    if (closed || !platform.metaReady) return;
    if (draining) { again = true; return draining; }
    draining = Promise.resolve().then(run).catch(()=>{process.stderr.write('Lúmina IA: revisión de bandeja pendiente.\n');}).finally(()=>{draining=null;});
    return draining;
  }
  return {wake,stop(){closed=true;return draining;}};
}

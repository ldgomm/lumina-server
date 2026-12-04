import { randomUUID } from 'node:crypto';
import { unseal } from '../access/security.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { isId, requireThat, text } from '../shared/domain.mjs';
import { handoffReply, partnerRemoved, profileFor, seconds, tokenContext } from './profile.mjs';
import { ProviderFailure } from './providers.mjs';

const day = 86400;
const validPeer = peer => typeof peer === 'string' && /^(?:[1-9]\d{5,14}|[A-Z]{2}\.(?:ENT\.)?[0-9]{1,32})$/.test(peer);
const inWindow = time => Number.isSafeInteger(time) && time > seconds()-day && time <= seconds()+60;
const manualRequest = body => /\b(?:hablar|comunicarme|contactar|conversar|atenci[oó]n)\s+(?:(?:con|a|de)\s+)?(?:(?:un|una|el|la)\s+)?(?:persona|humano|humana|asesor[a]?|agente)|\b(?:human agent|speak to a (?:person|human))\b/i.test(body);
const rows = value => Array.isArray(value) ? value : [];
const sleepBackoff = n => Math.min(900,5*2**Math.min(n,7));

export async function proposeReply(platform,profile,history,question,media=false) {
  const result = media || manualRequest(question) ? {handoff:true} : await platform.answer(profile,history,question);
  const body = result.handoff ? handoffReply : result.answer;
  const intro = history.some(m=>m.role==='assistant') ? '' : 'Soy el asistente virtual de '+profile.name+'. ';
  return {handoff:result.handoff,answer:intro+body};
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
  const thread = db.get(`INSERT INTO assistant_threads(company_id,phone_id,peer,last_in) VALUES(?,?,?,?)
    ON CONFLICT(company_id,phone_id,peer) DO UPDATE SET last_in=max(last_in,excluded.last_in)
    RETURNING id,human`,profile.company_id,profile.phone_id,peer,received);
  db.run(`INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,?,?,?,?)
    ON CONFLICT(thread_id,external_id) DO NOTHING`,thread.id,message.id,plain?'CUSTOMER':'MEDIA',body,received,thread.human?'HELD':'PENDING');
}

function deliveryStatus(db, profile, status) {
  if (typeof status.id !== 'string') return;
  const seq = /^lumina-ai-(\d+)$/.exec(status.biz_opaque_callback_data || '')?.[1] || null;
  const row = db.get(`SELECT m.seq,m.thread_id,m.state FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
    WHERE t.company_id=? AND t.phone_id=? AND ((m.seq=? AND (m.outbound_id IS NULL OR m.outbound_id=?)) OR m.outbound_id=?)`,
    profile.company_id,profile.phone_id,seq,status.id,status.id);
  if (!row || !['SENDING','REVIEW','SENT'].includes(row.state)) return;
  if (status.status === 'failed') {
    db.run("UPDATE assistant_messages SET state='REVIEW',outbound_id=?,claim=NULL WHERE seq=?",status.id,row.seq);
    db.run('UPDATE assistant_threads SET human=1 WHERE id=?',row.thread_id);
  } else if (['sent','delivered','read'].includes(status.status)) {
    db.run("UPDATE assistant_messages SET state='SENT',outbound_id=?,claim=NULL WHERE seq=?",status.id,row.seq);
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
      const p = db.get('SELECT company_id,phone_id,enabled_since,review_state FROM assistant_profiles WHERE phone_id=? AND waba_id=?',line,entry.id);
      if (!p || operationState(db,p.company_id) !== 'ACTIVE') continue;
      if (change.field === 'messages') {
        for (const status of rows(value.statuses)) if (status) deliveryStatus(db,p,status);
        if (p.review_state==='APPROVED' && p.enabled_since !== null) for (const message of rows(value.messages)) if (message) enqueue(db,p,message);
      } else if (change.field === 'smb_message_echoes' && p.review_state==='APPROVED' && p.enabled_since !== null) {
        for (const echo of rows(value.message_echoes)) {
          if (!echo || !inWindow(Number(echo.timestamp)) || Number(echo.timestamp)<p.enabled_since) continue;
          const peer = echo.to_user_id || echo.to;
          if (validPeer(peer)) db.run(`INSERT INTO assistant_threads(company_id,phone_id,peer,human) VALUES(?,?,?,1)
            ON CONFLICT(company_id,phone_id,peer) DO UPDATE SET human=1 WHERE resumed_at<?`,p.company_id,line,peer,Number(echo.timestamp));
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
    requireThat(['resume','reply'].includes(data.action),'Acción de conversación desconocida.');
    requireThat(profile.review_state==='APPROVED' && profile.enabled_since !== null && thread.human,'La conversación cambió. Vuelve a abrirla.',409);
    if (data.action === 'resume') {
      const waiting = db.get("SELECT 1 FROM assistant_messages WHERE thread_id=? AND source='TEAM' AND state IN ('PENDING','WORKING','SENDING')",thread.id);
      requireThat(!waiting,'Espera a que termine el envío de tu respuesta.',409);
      db.run("UPDATE assistant_messages SET state='HELD',claim=NULL WHERE thread_id=? AND source<>'TEAM' AND state IN ('PENDING','WORKING')",thread.id);
      db.run('UPDATE assistant_threads SET human=0,resumed_at=? WHERE id=?',seconds(),thread.id);
      return;
    }
    requireThat(isId(data.key) && inWindow(thread.last_in),'La ventana de respuesta de WhatsApp se cerró. Espera otro mensaje del cliente.',409);
    const body = text(data.answer,'respuesta',1,3500);
    db.run(`INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'TEAM',?,?,'PENDING')
      ON CONFLICT(thread_id,external_id) DO NOTHING`,thread.id,'team:'+data.key,body,seconds());
  });
}

function historyFor(db, thread, seq) {
  const messages = db.all(`SELECT source,body,response,state FROM assistant_messages WHERE thread_id=? AND seq<? AND received>?
    ORDER BY seq DESC LIMIT 8`,thread,seq,seconds()-day).reverse();
  const history = [];
  for (const m of messages) {
    if (m.source === 'CUSTOMER') history.push({role:'user',content:m.body});
    if (m.state === 'SENT' && m.response) history.push({role:'assistant',content:m.response});
  }
  return history;
}

export function assistantQueue(db,key,platform) {
  let draining;
  let again = false;
  let closed = false;

  function claimNext() {
    return db.transaction(()=>{
      // Sending is committed before the HTTP request. A lost acknowledgement belongs to the team.
      const expired = db.all("SELECT seq,thread_id FROM assistant_messages WHERE state='SENDING' AND available<=? LIMIT 100",seconds());
      for (const m of expired) {
        db.run("UPDATE assistant_messages SET state='REVIEW',claim=NULL WHERE seq=?",m.seq);
        db.run('UPDATE assistant_threads SET human=1 WHERE id=?',m.thread_id);
      }
      const job = db.get(`SELECT m.*,t.peer,t.phone_id,t.company_id FROM assistant_messages m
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

  function live(job) {
    const p = profileFor(db,job.company_id);
    const t = db.get('SELECT human,last_in FROM assistant_threads WHERE id=?',job.thread_id);
    if (!p || p.review_state!=='APPROVED' || p.enabled_since === null || !p.connected || p.phone_id !== job.phone_id ||
      job.received < p.enabled_since || !inWindow(job.received) || operationState(db,job.company_id) !== 'ACTIVE' || !inWindow(t.last_in)) {
      update(job,'SKIPPED');
      return null;
    }
    if ((job.source === 'TEAM') !== Boolean(t.human)) {
      update(job,'HELD');
      return null;
    }
    return p;
  }

  async function handle(job) {
    const p = live(job);
    if (!p) return;
    const history = historyFor(db,job.thread_id,job.seq);
    let answer = job.body, handoff = false;
    if (job.source !== 'TEAM') {
      try {
        const result = await proposeReply(platform,p,history,job.body,job.source==='MEDIA');
        handoff = result.handoff;
        answer = result.answer;
      } catch (error) {
        if (error.retry && job.attempts < 3) {
          update(job,'PENDING',seconds()+sleepBackoff(job.attempts));
          return;
        }
        handoff = true;
        answer = 'Soy el asistente virtual de '+p.name+'. '+handoffReply;
      }
    }

    const sending = db.transaction(()=>{
      const fresh = live(job);
      if (!fresh) return false;
      if (fresh.revision !== p.revision) { update(job,'PENDING'); return false; }
      const changed = db.run("UPDATE assistant_messages SET state='SENDING',available=?,response=? WHERE seq=? AND claim=? AND state='WORKING'",
        seconds()+90,answer,job.seq,job.claim).changes;
      if (changed && handoff) db.run('UPDATE assistant_threads SET human=1 WHERE id=?',job.thread_id);
      return Boolean(changed);
    });
    if (!sending) return;
    try {
      const token=unseal(key,tokenContext(p.company_id,p.phone_id),p.sealed_token);
      const id=await platform.send({phone:p.phone_id,waba:p.waba_id,token,peer:job.peer,body:answer,reference:'lumina-ai-'+job.seq});
      db.run("UPDATE assistant_messages SET state='SENT',outbound_id=?,claim=NULL WHERE seq=? AND claim=?",id,job.seq,job.claim);
    } catch (error) {
      db.transaction(()=>{
        if (!handoff && error instanceof ProviderFailure && error.retry && !error.uncertain && job.attempts < 4) {
          update(job,'PENDING',seconds()+sleepBackoff(job.attempts));
        } else if (update(job,'REVIEW')) db.run('UPDATE assistant_threads SET human=1 WHERE id=?',job.thread_id);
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
          await handle(job);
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

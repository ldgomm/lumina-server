import { activateAssistantTrial,assistantPlan } from '../memberships/assistant-plan.mjs';
import { randomUUID } from 'node:crypto';
import { seal, unseal } from '../access/security.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { event, requireThat } from '../shared/domain.mjs';
import { requireApproved } from './review.mjs';

export const seconds = () => Math.floor(Date.now()/1000);
export const tokenContext = (company, phone) => ['assistant',company,phone].join(':');
export const handoffReply = 'Voy a dejar tu consulta en la bandeja del equipo para que una persona pueda atenderte.';

export function profileFor(db, company) {
  return db.get('SELECT p.*, c.name FROM assistant_profiles p JOIN companies c ON c.id=p.company_id WHERE p.company_id=?',company);
}

export function checkRevision(profile, revision) {
  requireThat(profile && String(profile.revision) === String(revision),'La configuración cambió. Abre Lúmina IA de nuevo.',409);
}

function stopPending(db, company) {
  db.run('DELETE FROM assistant_team_turns WHERE thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)',company);
  db.run('DELETE FROM agenda_drafts WHERE thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)',company);
  db.run(`UPDATE assistant_messages SET state='SKIPPED',claim=NULL WHERE state IN ('PENDING','WORKING')
    AND thread_id IN (SELECT id FROM assistant_threads WHERE company_id=?)`,company);
}

export function setReplies(db, actor, data, platform) {
  requireThat(['on','off'].includes(data.mode),'Elige si quieres activar o pausar las respuestas.');
  db.transaction(()=>{
    const profile = profileFor(db,actor.company_id);
    checkRevision(profile,data.revision);
    const enable = data.mode === 'on';
    if (enable) requireApproved(profile);
    if (enable) requireThat(platform.metaReady && platform.aiReady && profile.connected && profile.offering,'Guarda la información del negocio y completa la conexión antes de activar las respuestas.',409);
    if (enable) activateAssistantTrial(db,actor);
    if (enable === (profile.enabled_since !== null)) return;
    if (!enable) stopPending(db,actor.company_id);
    db.run('UPDATE assistant_profiles SET enabled_since=?,revision=revision+1 WHERE company_id=?',enable ? seconds() : null,actor.company_id);
    event(db,actor,actor.company_id,'SERVICE','AI',enable ? 'RESPUESTAS_ACTIVADAS':'RESPUESTAS_PAUSADAS','','AI');
  });
}

// Actual sends recheck the plan too, including before the next sweep after midnight.
export function pauseExpiredChannels(db,day){
  const ended=db.all(`SELECT p.company_id,p.enabled_since,w.enabled AS web FROM assistant_profiles p
    LEFT JOIN assistant_web_sites w USING(company_id) LEFT JOIN business_controls b USING(company_id)
    WHERE coalesce(b.state,'ACTIVE')='ACTIVE' AND b.pending_id IS NULL AND b.archived_at IS NULL AND (p.enabled_since IS NOT NULL OR w.enabled=1) AND p.company_id IN (
      SELECT company_id FROM assistant_trials WHERE ends_before<=?
      UNION SELECT company_id FROM assistant_agreements WHERE stops_before<=?)`,day,day);
  for(const line of ended){
    const id=line.company_id,plan=assistantPlan(db,id,day);
    if(!plan.whatsapp&&line.enabled_since!==null){
      stopPending(db,id);
      db.run('UPDATE assistant_profiles SET enabled_since=NULL,revision=revision+1 WHERE company_id=?',id);
    }
    if(!plan.web&&line.web)db.run('UPDATE assistant_web_sites SET enabled=0,version=version+1 WHERE company_id=?',id);
  }
}

export async function linkPhone({db,key,platform,current}, data) {
  const actor = current();
  const original=profileFor(db,actor.company_id);
  requireApproved(original);
  checkRevision(original,data.revision);
  const verified = await platform.exchange(data.code,data.waba,data.phone_id,data.phone_hint);
  db.transaction(()=>{
    const fresh = current();
    const p = profileFor(db,fresh.company_id);
    checkRevision(p,data.revision);
    requireThat(!p.phone_id || (p.phone_id === verified.phoneId && p.waba_id === data.waba),'Desvincula la línea actual antes de cambiar de número o cuenta de Meta.',409);
    const taken = db.get('SELECT 1 FROM assistant_profiles WHERE company_id<>? AND (phone_id=? OR display_phone=?)',fresh.company_id,verified.phoneId,verified.display);
    requireThat(!taken,'Esta línea ya está vinculada a otro negocio de Lúmina.',409);
    stopPending(db,fresh.company_id);
    db.run(`UPDATE assistant_profiles SET waba_id=?,phone_id=?,display_phone=?,sealed_token=?,linked_at=?,connected=0,
      enabled_since=NULL,connect_lock=NULL,revision=revision+1 WHERE company_id=?`,data.waba,verified.phoneId,verified.display,
      seal(key,tokenContext(fresh.company_id,verified.phoneId),verified.token),seconds(),fresh.company_id);
    event(db,fresh,fresh.company_id,'SERVICE','AI','NÚMERO_AUTORIZADO','','AI');
  });
}

export async function completeConnection({db,key,platform,current}, data) {
  const actor = current();
  const p = profileFor(db,actor.company_id);
  checkRevision(p,data.revision);
  requireApproved(p);
  requireThat(p.phone_id && p.sealed_token && platform.metaReady,'Primero autoriza el número con Meta.',409);
  if (p.connected) return;
  const lock = randomUUID();
  const acquired = db.run(`UPDATE assistant_profiles SET connect_lock=?,connect_until=? WHERE company_id=?
    AND (connect_lock IS NULL OR connect_until<?)`,lock,seconds()+240,actor.company_id,seconds());
  requireThat(acquired.changes,'Ya se está vinculando la línea. Vuelve a consultar en un momento.',409);
  const live = () => {
    const fresh = current();
    const latest = profileFor(db,fresh.company_id);
    checkRevision(latest,p.revision);
    requireThat(latest.connect_lock === lock,'La vinculación cambió. Vuelve a abrirla.',409);
    return latest;
  };
  try {
    const token = unseal(key,tokenContext(p.company_id,p.phone_id),p.sealed_token);
    const phone = await platform.phoneState(p.phone_id,token);
    live();
    const coexist = phone.is_on_biz_app === true;
    if (coexist) requireThat(phone.platform_type === 'CLOUD_API','Meta aún está conectando este número con la aplicación. Vuelve a verificarlo.',409);
    else if (phone.status !== 'CONNECTED' || phone.platform_type !== 'CLOUD_API') {
      requireThat(/^\d{6}$/.test(data.pin || ''),'Escribe el PIN de seis dígitos para completar el registro de esta línea.',400);
      await platform.register(p.phone_id,token,data.pin);
      live();
    }
    await platform.subscribe(p.waba_id,token);
    live();
    if (coexist) {
      for (const [field,type] of [['contact_sync','smb_app_state_sync'],['history_sync','history']]) {
        if (live()[field]) continue;
        await platform.syncApp(p.phone_id,token,type);
        live();
        db.run('UPDATE assistant_profiles SET '+field+'=1 WHERE company_id=? AND connect_lock=?',p.company_id,lock);
      }
    }
    db.transaction(()=>{
      live();
      db.run('UPDATE assistant_profiles SET connected=1,revision=revision+1 WHERE company_id=?',p.company_id);
      event(db,actor,p.company_id,'SERVICE','AI','NÚMERO_CONECTADO','','AI');
    });
  } finally {
    db.run('UPDATE assistant_profiles SET connect_lock=NULL WHERE company_id=? AND connect_lock=?',p.company_id,lock);
  }
}

function unlink(db, company) {
  stopPending(db,company);
  db.run(`UPDATE assistant_profiles SET waba_id=NULL,phone_id=NULL,display_phone=NULL,sealed_token=NULL,enabled_since=NULL,
    connected=0,connect_lock=NULL,contact_sync=0,history_sync=0,revision=revision+1 WHERE company_id=?`,company);
}

export function partnerRemoved(db,waba,at) {
  if (typeof waba !== 'string' || !Number.isSafeInteger(at)) return;
  for (const row of db.all('SELECT company_id FROM assistant_profiles WHERE waba_id=? AND linked_at<=?',waba,at))
    unlink(db,row.company_id);
}

export function disconnectPhone(db,actor,data) {
  db.transaction(()=>{
    const p = profileFor(db,actor.company_id);
    checkRevision(p,data.revision);
    requireThat(data.confirm === 'yes','Confirma que quieres desvincular este número.');
    unlink(db,p.company_id);
    event(db,actor,p.company_id,'SERVICE','AI','NÚMERO_DESVINCULADO','','AI');
  });
}

export function ownerCheck(db, getActor, original) {
  const actor = getActor();
  requireThat(actor?.kind === 'OWNER' && actor.id === original.id && actor.company_id === original.company_id && actor.revision === original.revision && actor.csrf === original.csrf,'Tu sesión cambió. Vuelve a entrar a Lúmina IA.',403);
  requireOperating(db,actor.company_id);
  return actor;
}

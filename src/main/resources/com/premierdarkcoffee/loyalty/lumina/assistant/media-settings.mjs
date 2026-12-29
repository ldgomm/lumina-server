import { requireThat } from '../shared/domain.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { checkRevision, profileFor, seconds } from './profile.mjs';

const off={id:0,audio:0,image:0};
export function mediaOptions(db,p){
  if(!p?.phone_id||!p.connected)return off;
  return db.get(`SELECT o.id,o.audio,o.image,o.since FROM assistant_media_options o
    JOIN accounts a ON a.id=o.owner_id AND a.company_id=o.company_id AND a.kind='OWNER' AND a.active=1
    WHERE o.id=(SELECT id FROM assistant_media_options WHERE company_id=? AND phone_id=?
      AND waba_id=? AND linked_at=? ORDER BY id DESC LIMIT 1)`,
    p.company_id,p.phone_id,p.waba_id,p.linked_at)||off;
}

function record(db,p,owner,origin,audio,image){
  requireThat(p.connected&&p.phone_id&&p.waba_id&&p.review_state==='APPROVED'&&operationState(db,p.company_id)==='ACTIVE',
    'Revisa la conexión de WhatsApp antes de guardar.',409);
  requireThat(db.get("SELECT 1 FROM accounts WHERE id=? AND company_id=? AND kind='OWNER' AND active=1",
    owner,p.company_id),'Solo el dueño puede cambiar esta preferencia.',403);
  db.run(`INSERT INTO assistant_media_options(company_id,phone_id,waba_id,linked_at,owner_id,origin,audio,image,since)
    VALUES(?,?,?,?,?,?,?,?,?)`,p.company_id,p.phone_id,p.waba_id,p.linked_at,owner,origin,Number(audio),Number(image),seconds());
}

export function saveMediaOptions(db,actor,data){
  requireThat(actor.kind==='OWNER','Solo el dueño puede cambiar esta preferencia.',403);
  db.transaction(()=>{
    const p=profileFor(db,actor.company_id);
    checkRevision(p,data.revision);
    requireThat(data.media_version===String(mediaOptions(db,p).id),'Los ajustes cambiaron. Vuelve a abrir Lúmina IA.',409);
    requireThat([data.audio,data.image].every(v=>v===undefined||v==='yes'),'Revisa los formatos seleccionados.');
    record(db,p,actor.id,'OWNER',data.audio==='yes',data.image==='yes');
  });
}

// Offline provisioning for a verified owner request. Never replace an owner's
// choice, start a trial, switch on replies or represent this as a portal login.
export function initializeRequestedMedia(db,line){
  const p=profileFor(db,line.company_id);
  requireThat(p&&p.phone_id===line.phone_id&&p.waba_id===line.waba_id&&p.linked_at===line.linked_at&&
    p.enabled_since!==null&&assistantPlan(db,p.company_id).whatsapp,'La línea cambió.',409);
  if(db.get('SELECT 1 FROM assistant_media_options WHERE company_id=? AND phone_id=?',p.company_id,p.phone_id))return false;
  record(db,p,line.owner_id,'OWNER_REQUEST',true,true);
  return true;
}

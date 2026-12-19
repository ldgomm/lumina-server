import { requireAgency, requireOwner } from '../access/accounts.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { event, now, requireThat, text } from '../shared/domain.mjs';
import { assistantStatus } from './status.mjs';

export const sheetFields = Object.freeze({
  offering:['Productos, servicios y precios',4000],
  details:['Horarios, ubicación y preguntas frecuentes',2500],
  voice:['Cómo quieres hablarle al cliente',350],
  escalation:['Cuándo debe atender una persona',800],
});

export function editableProfile(db,p) {
  if(!p||p.review_state!=='APPROVED')return p;
  const update=db.get('SELECT sheet,state,note,submitted_at FROM assistant_sheet_updates WHERE company_id=?',p.company_id);
  return update?{...p,update:{...update,sheet:JSON.parse(update.sheet)}}:p;
}

export function editorSheet(profile) {
  if (profile.draft_json) return JSON.parse(profile.draft_json);
  if(profile.update)return profile.update.sheet;
  return Object.fromEntries(Object.keys(sheetFields).map(key=>[key,profile[key]]));
}

function formSheet(data, profile, submit) {
  const base=editorSheet(profile);
  return Object.fromEntries(Object.entries(sheetFields).map(([key,[caption,max]])=>{
    const input=data[key] ?? base[key];
    const normalized=typeof input==='string' ? input.replace(/\r\n?/g,'\n') : input;
    requireThat(typeof normalized==='string' && normalized.length<=max,`Revisa el campo ${caption}. Admite hasta ${max} caracteres.`);
    if (submit && key==='offering') requireThat(normalized?.trim(),'Añade los productos o servicios antes de enviar la ficha.');
    const clean=text(normalized,caption,0,max);
    return [key,submit?clean:normalized];
  }));
}

const matches = (a,b) => Object.keys(sheetFields).every(key=>a[key]===b[key]);

export function saveAssistantSheet(db,actor,data,submit) {
  requireOwner(actor);
  return db.transaction(()=>{
    requireOperating(db,actor.company_id);
    const p=editableProfile(db,db.get('SELECT * FROM assistant_profiles WHERE company_id=?',actor.company_id));
    requireThat(p,'Abre Lúmina IA desde Mis servicios.',409);
    const values=formSheet(data,p,submit);
    const sameDraft=matches(values,editorSheet(p));
    const legacy=data.sheet_revision===undefined;
    const current=legacy ? String(p.revision)===data.revision && !p.draft_json : String(p.sheet_revision)===data.sheet_revision;
    if (!submit && sameDraft) return {sheetRevision:p.sheet_revision,state:p.review_state};
    if (submit && !p.update && !p.draft_json && matches(values,p) && ['PENDING','APPROVED'].includes(p.review_state)
        && (current && String(p.revision)===data.revision || String(p.revision-1)===data.revision))
      return {sheetRevision:p.sheet_revision,state:p.review_state};
    requireThat(current && (!submit || String(p.revision)===data.revision),'La ficha cambió en otra pestaña. Revisa la versión guardada antes de enviar tus cambios.',409);
    if (submit) {
      if(p.review_state==='APPROVED') {
        if(p.update?.state==='PENDING' && matches(values,p.update.sheet) && !p.draft_json)
          return {sheetRevision:p.sheet_revision,state:'PENDING'};
        if(!p.update&&matches(values,p)){
          db.run('UPDATE assistant_profiles SET draft_json=NULL,sheet_revision=sheet_revision+1 WHERE company_id=?',p.company_id);
          return {sheetRevision:p.sheet_revision+1,state:'APPROVED'};
        }
        db.run(`INSERT INTO assistant_sheet_updates(company_id,sheet,state,submitted_at) VALUES(?,?,'PENDING',?)
          ON CONFLICT(company_id) DO UPDATE SET sheet=excluded.sheet,state='PENDING',submitted_at=excluded.submitted_at,
          note='',reviewed_at=NULL,reviewed_by=NULL`,p.company_id,JSON.stringify(values),now());
        db.run(`UPDATE assistant_profiles SET draft_json=NULL,sheet_revision=sheet_revision+1,revision=revision+1 WHERE company_id=?`,p.company_id);
      }else{
        db.run(`UPDATE assistant_profiles SET offering=?,details=?,voice=?,escalation=?,draft_json=NULL,
          sheet_revision=sheet_revision+1,revision=revision+1,review_state='PENDING',submitted_at=? WHERE company_id=?`,
          values.offering,values.details,values.voice,values.escalation,now(),p.company_id);
      }
      db.run("UPDATE inbox_folders SET folder='inbox',revision=revision+1 WHERE company_id=? AND kind='ai' AND folder='archive'",p.company_id);
      event(db,actor,p.company_id,'SERVICE','AI','FICHA_ENVIADA_A_REVISIÓN','','AI');
      return {sheetRevision:p.sheet_revision+1,state:'PENDING'};
    }
    db.run('UPDATE assistant_profiles SET draft_json=?,sheet_revision=sheet_revision+1 WHERE company_id=?',
      matches(values,p.update?.sheet||p)?null:JSON.stringify(values),p.company_id);
    return {sheetRevision:p.sheet_revision+1,state:p.review_state};
  });
}

export function requireApproved(profile) {
  requireThat(profile?.review_state==='APPROVED','Admin debe aprobar la ficha antes de conectar el número o activar las respuestas.',409);
}

const reviewNames={DRAFT:'Borrador',PENDING:'En revisión de Admin',CHANGES:'Cambios solicitados',APPROVED:'Aprobada'};
export const reviewLabel = state => reviewNames[state];

export function assistantStage(p, platform) {
  return assistantStatus(p,platform).label;
}

export function submittedSheet(db,company) {
  const active=db.get(`SELECT c.name,p.company_id,p.offering,p.details,p.voice,p.escalation,p.review_state,p.review_note,
    p.submitted_at,p.reviewed_at,p.revision,p.phone_id,p.display_phone,p.connected,p.enabled_since FROM assistant_profiles p
    JOIN companies c ON c.id=p.company_id WHERE p.company_id=? AND p.review_state<>'DRAFT'`,company);
  if(active?.review_state!=='APPROVED')return active;
  const proposal=db.get('SELECT * FROM assistant_sheet_updates WHERE company_id=?',company);
  return !proposal?active:{...active,...JSON.parse(proposal.sheet),review_state:proposal.state,review_note:proposal.note,
    submitted_at:proposal.submitted_at,reviewed_at:proposal.reviewed_at,live:active};
}

export function decideReview(db,actor,company,data) {
  requireAgency(actor);
  const approve=data.decision==='approve';
  requireThat(approve || data.decision==='changes','Elige cómo resolver la solicitud.');
  const note=approve?'':text(data.note,'cambios solicitados',1,800);
  return db.transaction(()=>{
    requireOperating(db,company);
    const p=submittedSheet(db,company);
    requireThat(p,'No hay una ficha enviada por este negocio.',404);
    const state=approve?'APPROVED':'CHANGES';
    if (p.review_state===state && p.review_note===note && String(p.revision-1)===data.revision) return;
    requireThat(p.review_state==='PENDING' && String(p.revision)===data.revision,'La ficha o su revisión cambió. Revisa los datos actuales antes de decidir.',409);
    if(p.live) {
      const time=now();
      db.run(`UPDATE assistant_sheet_updates SET state=?,note=?,reviewed_by=?,reviewed_at=? WHERE company_id=?`,
        approve?'PUBLISHING':'CHANGES',note,actor.id,time,company);
      if(approve){
        // Only publish the reviewed snapshot. Never promote an autosave made after submission.
        db.run(`UPDATE assistant_profiles SET offering=?,details=?,voice=?,escalation=?,review_note='',submitted_at=?,
          reviewed_by=?,reviewed_at=?,revision=revision+1,sheet_revision=sheet_revision+1 WHERE company_id=?`,
          p.offering,p.details,p.voice,p.escalation,p.submitted_at,actor.id,time,company);
        db.run('DELETE FROM assistant_sheet_updates WHERE company_id=?',company);
      }else db.run('UPDATE assistant_profiles SET revision=revision+1 WHERE company_id=?',company);
    }else db.run(`UPDATE assistant_profiles SET review_state=?,review_note=?,reviewed_by=?,reviewed_at=?,revision=revision+1
      WHERE company_id=?`,state,note,actor.id,now(),company);
    db.run("UPDATE inbox_folders SET folder='inbox',revision=revision+1 WHERE company_id=? AND kind='ai' AND folder='archive'",company);
    event(db,actor,company,'SERVICE','AI',approve?'FICHA_APROBADA':'CAMBIOS_SOLICITADOS','','AI');
  });
}

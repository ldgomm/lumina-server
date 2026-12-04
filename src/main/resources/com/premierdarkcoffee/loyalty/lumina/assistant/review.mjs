import { requireAgency, requireOwner } from '../access/accounts.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { event, now, requireThat, text } from '../shared/domain.mjs';

export const sheetFields = Object.freeze({
  offering:['Productos, servicios y precios',4000],
  details:['Horarios, ubicación y preguntas frecuentes',2500],
  voice:['Cómo quieres hablarle al cliente',350],
  escalation:['Cuándo debe atender una persona',800],
});

export function editorSheet(profile) {
  if (profile.draft_json) return JSON.parse(profile.draft_json);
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
    const p=db.get('SELECT * FROM assistant_profiles WHERE company_id=?',actor.company_id);
    requireThat(p,'Abre Lúmina IA desde Mis servicios.',409);
    const values=formSheet(data,p,submit);
    const sameDraft=matches(values,editorSheet(p));
    const legacy=data.sheet_revision===undefined;
    const current=legacy ? String(p.revision)===data.revision && !p.draft_json : String(p.sheet_revision)===data.sheet_revision;
    if (!submit && sameDraft) return {sheetRevision:p.sheet_revision,state:p.review_state};
    if (submit && !p.draft_json && matches(values,p) && ['PENDING','APPROVED'].includes(p.review_state)
        && (current && String(p.revision)===data.revision || String(p.revision-1)===data.revision))
      return {sheetRevision:p.sheet_revision,state:p.review_state};
    requireThat(current && (!submit || String(p.revision)===data.revision),'La ficha cambió en otra pestaña. Revisa la versión guardada antes de enviar tus cambios.',409);
    if (submit) {
      const approved=p.review_state==='APPROVED';
      db.run(`UPDATE assistant_profiles SET offering=?,details=?,voice=?,escalation=?,draft_json=NULL,
        sheet_revision=sheet_revision+1,revision=revision+1,review_state=?,submitted_at=? WHERE company_id=?`,
        values.offering,values.details,values.voice,values.escalation,approved?'APPROVED':'PENDING',now(),p.company_id);
      event(db,actor,p.company_id,'SERVICE','AI',approved?'INFORMACIÓN_ACTUALIZADA':'FICHA_ENVIADA_A_REVISIÓN','','AI');
      return {sheetRevision:p.sheet_revision+1,state:approved?'APPROVED':'PENDING'};
    }
    db.run('UPDATE assistant_profiles SET draft_json=?,sheet_revision=sheet_revision+1 WHERE company_id=?',
      matches(values,p)?null:JSON.stringify(values),p.company_id);
    return {sheetRevision:p.sheet_revision+1,state:p.review_state};
  });
}

export function requireApproved(profile) {
  requireThat(profile?.review_state==='APPROVED','Admin debe aprobar la ficha antes de conectar el número o activar las respuestas.',409);
}

const reviewNames={DRAFT:'Borrador',PENDING:'En revisión de Admin',CHANGES:'Cambios solicitados',APPROVED:'Aprobada'};
export const reviewLabel = state => reviewNames[state];

export function assistantStage(p, platform) {
  if (p.review_state!=='APPROVED') return reviewLabel(p.review_state);
  if (p.enabled_since!==null) return platform && (!platform.metaReady || !platform.aiReady) ? 'Revisar conexión de Lúmina' : 'Respuestas activas';
  if (platform && !platform.metaReady) return 'Aprobada · Lúmina debe conectar Meta';
  if (p.connected && platform && !platform.aiReady) return 'Aprobada · Lúmina debe configurar la IA';
  if (p.connected) return 'Aprobada · respuestas apagadas';
  return p.phone_id?'Aprobada · verificar la línea':'Aprobada · conectar WhatsApp';
}

export function pendingReviews(db) {
  return db.get("SELECT count(*) AS n FROM assistant_profiles WHERE review_state='PENDING'").n;
}

export function reviewList(db,state,page) {
  requireThat(['PENDING','APPROVED','CHANGES'].includes(state),'Estado de revisión no válido.');
  return db.all(`SELECT p.company_id,c.name,p.review_state,p.submitted_at,p.reviewed_at FROM assistant_profiles p
    JOIN companies c ON c.id=p.company_id WHERE p.review_state=? ORDER BY
    (CASE WHEN p.review_state='PENDING' THEN p.submitted_at ELSE p.reviewed_at END) DESC,c.name,p.company_id LIMIT 31 OFFSET ?`,state,page*30);
}

export function submittedSheet(db,company) {
  return db.get(`SELECT c.name,p.company_id,p.offering,p.details,p.voice,p.escalation,p.review_state,p.review_note,
    p.submitted_at,p.reviewed_at,p.revision,p.phone_id,p.display_phone,p.connected,p.enabled_since FROM assistant_profiles p
    JOIN companies c ON c.id=p.company_id WHERE p.company_id=? AND p.review_state<>'DRAFT'`,company);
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
    db.run(`UPDATE assistant_profiles SET review_state=?,review_note=?,reviewed_by=?,reviewed_at=?,revision=revision+1
      WHERE company_id=?`,state,note,actor.id,now(),company);
    event(db,actor,company,'SERVICE','AI',approve?'FICHA_APROBADA':'CAMBIOS_SOLICITADOS','','AI');
  });
}

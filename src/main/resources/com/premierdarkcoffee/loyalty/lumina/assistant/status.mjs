import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { caseFolder, casePath } from '../production/inbox.mjs';

const approved = 'Lúmina IA aprobada';
const stages = {
  DRAFT: {label:'Borrador', action:'Continuar ficha'},
  PENDING: {label:'En revisión de Admin', title:'Solicitud de Lúmina IA enviada',
    detail:'El equipo de Lúmina tiene tu ficha para revisión.', action:'Ver solicitud', icon:'clock'},
  CHANGES: {label:'Cambios solicitados', title:'Tu ficha de Lúmina IA necesita cambios',
    detail:'Admin dejó una observación. Revisa qué debes ajustar y envía la ficha de nuevo.', action:'Corregir ficha', href:'/assistant', icon:'content'},
  META: {label:'Aprobada · Lúmina debe conectar Meta', title:approved,
    detail:'Lúmina debe completar la conexión con Meta para habilitar la atención por WhatsApp.', action:'Ver estado'},
  CONNECT: {label:'Aprobada · conectar WhatsApp', title:approved,
    detail:'Ya puedes vincular el número de WhatsApp con el que atiendes a tus clientes.', action:'Conectar mi WhatsApp', href:'/assistant/connect'},
  VERIFY: {label:'Aprobada · verificar la línea', title:approved,
    detail:'Autorizaste tu número. Completa la conexión para que Lúmina pueda usarlo.', action:'Completar conexión', href:'/assistant#whatsapp-line'},
  PROVIDER: {label:'Aprobada · Lúmina debe configurar la IA', title:approved,
    detail:'Tu WhatsApp está vinculado. El equipo de Lúmina debe habilitar el proveedor de IA.', action:'Ver estado'},
  READY: {label:'Aprobada · respuestas apagadas', title:'Tu WhatsApp está listo para Lúmina IA',
    detail:'Activa las respuestas cuando quieras empezar a atender a tus clientes.', action:'Activar respuestas', href:'/assistant#whatsapp-line'},
  PAUSED: {label:'Aprobada · respuestas en pausa', action:'Ver configuración'},
  ACTIVE: {label:'Respuestas activas', action:'Abrir Lúmina IA'},
  UNAVAILABLE: {label:'Revisar conexión de Lúmina', title:'Lúmina IA requiere atención',
    detail:'El equipo de Lúmina debe revisar la conexión para que tu WhatsApp pueda responder.', action:'Ver estado'},
};

export function assistantStatus(profile, platform) {
  if (profile.review_state!=='APPROVED') return stages[profile.review_state];
  if(profile.web_enabled && (!platform||platform.aiReady)){
    if(profile.enabled_since===null)return {label:'Chat web activo',action:'Abrir Lúmina IA'};
    if(!platform||platform.metaReady)return {label:'WhatsApp y chat web activos',action:'Abrir Lúmina IA'};
  }
  if (profile.enabled_since!==null)
    return platform && (!platform.metaReady || !platform.aiReady) ? stages.UNAVAILABLE : stages.ACTIVE;
  if (profile.connected && profile.last_line_action==='RESPUESTAS_PAUSADAS') return stages.PAUSED;
  if (platform && !platform.metaReady) return stages.META;
  if (profile.connected) return platform && !platform.aiReady ? stages.PROVIDER : stages.READY;
  return profile.phone_id ? stages.VERIFY : stages.CONNECT;
}

export function ownerAssistantStatus(db, actor, platform) {
  if (actor.kind!=='OWNER' || actor.businessBlocked) return null;
  const profile=db.get(`SELECT p.review_state,p.enabled_since,p.connected,p.phone_id,w.enabled AS web_enabled,u.state AS editing,
    CASE WHEN p.connected=1 AND p.enabled_since IS NULL THEN (
      SELECT action FROM audit WHERE company_id=p.company_id AND scope='AI' AND subject='SERVICE' AND subject_id='AI'
        AND action IN ('NÚMERO_CONECTADO','RESPUESTAS_ACTIVADAS','RESPUESTAS_PAUSADAS') ORDER BY seq DESC LIMIT 1
    ) END AS last_line_action FROM assistant_profiles p LEFT JOIN assistant_web_sites w USING(company_id) LEFT JOIN assistant_sheet_updates u USING(company_id) WHERE p.company_id=?`,actor.company_id);
  if(!profile)return null;
  const approved=profile.review_state==='APPROVED';
  const plan=assistantPlan(db,actor.company_id);
  if(plan.paused)return {approved,label:'En pausa',title:'Lúmina IA en pausa',
    detail:'Conservas tu ficha y el historial. Solo el dueño puede volver a abrir el servicio.',
    action:'Revisar servicio',href:'/services/manage/ai',activation:'PAUSED'};
  if(plan.tracked&&!plan.whatsapp)profile.enabled_since=null;
  if(!plan.web)profile.web_enabled=0;
  const status={...assistantStatus(profile,platform),approved,activation:approved && (profile.enabled_since!==null||profile.web_enabled)?'ACTIVE':'SETUP'};
  if(approved&&plan.tracked&&!plan.whatsapp&&!plan.web)Object.assign(status,{label:plan.label,title:'Lúmina IA en pausa',
    detail:plan.summary,action:'Revisar canales',href:'/assistant',activation:'SETUP'});
  if(profile.editing)Object.assign(status,{title:profile.editing==='PENDING'?'Cambios en revisión':'Admin solicitó correcciones',
    detail:'La última ficha aprobada sigue en uso en tus canales.',action:'Revisar ficha',href:'/assistant'});
  if(profile.review_state==='PENDING'){
    if(caseFolder(db,actor,actor.company_id,'ai',actor.company_id)==='removed')status.action='Ver ficha';
    else status.href=casePath('ai',actor.company_id);
  }
  return status;
}

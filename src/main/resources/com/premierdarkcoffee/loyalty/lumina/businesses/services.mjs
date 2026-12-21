import {servicePaused,servicePauses} from './service-pause-state.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { event, localDay, now, requireThat } from '../shared/domain.mjs';
import { paidWallet, trialChoice } from '../memberships/trial.mjs';
import { requireOperating } from './control.mjs';

export const serviceCatalog = Object.freeze({
  WALLET: {name:'Wallet', description:'Tarjetas, puntos y premios para tus clientes.', icon:'wallet', path:'/wallet'},
  AI: {name:'Lúmina IA', description:'Atiende por WhatsApp y en tu página web con una misma ficha.', icon:'chat', path:'/assistant'},
  SOCIAL: {name:'Contenido', description:'Videos, fotografías y diseños para tus redes.', icon:'social', path:'/content'},
  MAPS: {name:'Google Maps', description:'Tu negocio, sus reseñas y resultados.', icon:'maps', path:'/services/maps'},
  WEB: {name:'Web', description:'Tu página, tienda o menú digital.', icon:'web', path:'/services/web'},
  BRAND: {name:'Diseño de marca', description:'Tu logo e identidad visual.', icon:'content', path:'/services/brand'},
});
export function serviceState(db,companyId,service) {
  if(servicePaused(db,companyId,service))return 'PAUSED';
  return activationState(db,companyId,service);
}
export function activationState(db,companyId,service) {
  if (service === 'AI') {
    const profile = db.get('SELECT p.enabled_since,p.review_state,w.enabled AS web_enabled FROM assistant_profiles p LEFT JOIN assistant_web_sites w USING(company_id) WHERE p.company_id=?',companyId);
    if(!profile)return 'INACTIVE';
    if(profile.review_state!=='APPROVED')return 'SETUP';
    const plan=assistantPlan(db,companyId);
    return profile.enabled_since!==null&&plan.whatsapp||profile.web_enabled&&plan.web?'ACTIVE':'SETUP';
  }
  if(service==='WALLET'){
    if(!trialChoice(db,companyId).enabled && !paidWallet(db,companyId)){
      const raw=db.get("SELECT status FROM company_services WHERE company_id=? AND service='WALLET'",companyId)?.status;
      return raw?'SETUP':'INACTIVE';
    }
  }
  return db.get('SELECT status FROM company_services WHERE company_id=? AND service=?',companyId,service)?.status || 'INACTIVE';
}
export function activeServices(db,companyId) {
  const pauses=servicePauses(db,companyId),day=localDay();
  const open=code=>!pauses.has(code)||pauses.get(code).starts_on>day;
  const active = db.all("SELECT service FROM company_services WHERE company_id=? AND status='ACTIVE'",companyId)
    .map(row=>row.service).filter(s=>open(s)&&(s!=='WALLET'||activationState(db,companyId,s)==='ACTIVE'));
  if (open('AI')&&activationState(db,companyId,'AI') === 'ACTIVE') active.push('AI');
  return active;
}
export function requireService(db,companyId,service,{setup=false}={}) {
  const status=serviceState(db,companyId,service);
  requireThat(status==='ACTIVE'||setup&&status==='SETUP', 'Activa este servicio desde Mis servicios antes de continuar.',409);
}
export function beginService(db,actor,service) {
  requireThat(Object.hasOwn(serviceCatalog,service),'Servicio no disponible.',404);
  return db.transaction(()=>{
    const fresh=db.get("SELECT id,name,company_id FROM accounts WHERE id=? AND kind='OWNER' AND active=1 AND revision=?",actor.id,actor.revision);
    requireThat(fresh&&fresh.company_id===actor.company_id,'Solo el dueño puede activar servicios.',403);
    requireOperating(db,fresh.company_id);
    requireThat(!servicePaused(db,fresh.company_id,service),'El servicio está en pausa. Revisa tu decisión en Mis servicios.',409);
    if (service === 'AI') {
      const result = db.run('INSERT INTO assistant_profiles(company_id) VALUES(?) ON CONFLICT DO NOTHING',fresh.company_id);
      if (result.changes) event(db,fresh,fresh.company_id,'SERVICE','AI','CONFIGURACIÓN_INICIADA','','AI');
      return serviceState(db,fresh.company_id,service);
    }
    const result=db.run(`INSERT INTO company_services VALUES(?,?,?,?,?) ON CONFLICT(company_id,service) DO NOTHING`,fresh.company_id,service,service==='WALLET'?'SETUP':'ACTIVE',fresh.id,now());
    if(result.changes)event(db,fresh,fresh.company_id,'SERVICE',service,service==='WALLET'?'ACTIVACIÓN_SOLICITADA':'SERVICIO_ACTIVADO','',service);
    return serviceState(db,fresh.company_id,service);
  });
}
export function completeWalletActivation(db,actor) {
  return db.transaction(()=>{
    requireThat(db.get("SELECT id FROM accounts WHERE id=? AND kind='OWNER' AND active=1 AND revision=?",actor.id,actor.revision),'La cuenta cambió. Inicia sesión nuevamente.',403);
    requireOperating(db,actor.company_id);
    if(db.run("UPDATE company_services SET status='ACTIVE' WHERE company_id=? AND service='WALLET' AND status='SETUP'",actor.company_id).changes)
      event(db,actor,actor.company_id,'SERVICE','WALLET','SERVICIO_ACTIVADO','Condiciones aceptadas por el dueño.','WALLET');
  });
}
export function finishWelcome(db,actor) {
  requireThat(db.run('UPDATE accounts SET welcome_done=1 WHERE id=? AND active=1 AND revision=?',actor.id,actor.revision).changes===1,'Tu cuenta cambió. Inicia sesión nuevamente.',409);
}
export function routeService(path) {
  if(/^\/(wallet(?:-api)?|cashier(?:-assets)?|loyalty-assets|join)(?:\/|$)/.test(path)||path.startsWith('/api/'))return 'WALLET';
  if(/^\/(content|calendar|reports)(?:\/|$)/.test(path))return 'SOCIAL';
  if(path==='/maps'||path.startsWith('/maps/'))return 'MAPS';
  return /^\/services\/(social|maps|web|brand)$/.exec(path)?.[1].toUpperCase()||null;
}

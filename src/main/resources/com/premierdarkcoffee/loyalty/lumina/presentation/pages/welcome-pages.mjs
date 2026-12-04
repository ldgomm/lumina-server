import { subscriptionStatus } from '../../memberships/subscription-status.mjs';
import { walletStatusView } from './subscription-status.mjs';
import { serviceCatalog, serviceState } from '../../businesses/services.mjs';
import { assistantStage } from '../../assistant/review.mjs';
import { can } from '../../access/accounts.mjs';
import { button, card, esc, form, hidden, localLink } from './components.mjs';
import { icon } from './icons.mjs';

function serviceRows(list,actor,wallet,assistant) {
 return `<ul class="service-roster">${list.map(([code,service,status])=>{
  const active=status==='ACTIVE',pending=status==='SETUP',plan=code==='WALLET'?wallet:null;
  const ai=code==='AI'?assistant:null;
  const label=ai?.label || plan?.label || (active?'Activo':pending?'Activación pendiente':'Disponible');
  const action=active?localLink(service.path,'Abrir '+service.name,'btn secondary')
    :pending||plan?.manage?localLink(plan?plan.href:service.path,ai?.action || plan?.action || 'Ver servicio','btn')
    :form('/services/activate',actor,hidden('service',code)+button(plan?.action || (code==='AI'?'Preparar Lúmina IA':'Activar '+service.name),'secondary'));
  return `<li class="service-roster-item" data-service="${code}" data-service-state="${status}"><span class="service-symbol">${icon(service.icon)}</span><div class="service-roster-copy"><div><h3>${esc(service.name)}</h3><span class="service-state${active?' is-active':pending?' is-pending':''}">${label}</span></div><p>${esc(service.description)}</p>${plan?.detail?`<small>${esc(plan.detail)}</small>`:''}${active&&plan?`<small>${localLink('/plans/wallet','Mi suscripción')}</small>`:''}</div><div class="service-roster-action">${action}</div></li>`;
 }).join('')}</ul>`;
}
export function servicesPage(db,actor,status=subscriptionStatus(db,actor.company_id),platform) {
 const all=Object.entries(serviceCatalog).map(([code,service])=>[code,service,serviceState(db,actor.company_id,code)]);
 const p=db.get('SELECT review_state,enabled_since,phone_id,connected FROM assistant_profiles WHERE company_id=?',actor.company_id);
 const assistant=p?{label:assistantStage(p,platform),action:{DRAFT:'Continuar ficha',PENDING:'Ver solicitud',CHANGES:'Corregir ficha',APPROVED:'Configurar WhatsApp'}[p.review_state]}:null;
 const view=walletStatusView(status);
 const wallet={label:view.title,action:view.action,href:view.href,manage:status.key!=='TRIAL_AVAILABLE'};
 const walletRow=all.find(([code])=>code==='WALLET');
 if(!status.canOpen && walletRow[2]==='ACTIVE')walletRow[2]='SETUP';
 const active=all.filter(item=>item[2]==='ACTIVE'),pending=all.filter(item=>item[2]==='SETUP'),available=all.filter(item=>item[2]==='INACTIVE');
 const section=(id,title,items)=>items.length?`<section class="service-group" id="${id}" aria-labelledby="${id}-title"><div class="service-group-heading"><h2 id="${id}-title">${title}</h2><span>${items.length}</span></div>${serviceRows(items,actor,wallet,assistant)}</section>`:'';
 return `<div class="service-center"><div class="service-center-main"><div class="service-center-intro"><p>${active.length?`Tienes ${active.length} ${active.length===1?'servicio activo':'servicios activos'}. Entra directamente o añade otro cuando lo necesites.`:'Empieza por un servicio. Puedes añadir los demás después.'}</p></div>${section('active-services','Listos para trabajar',active)}${section('pending-services',status.attention?'Servicios que requieren atención':'Servicios por activar',pending)}${section('available-services',active.length||pending.length?'Añade otro servicio':'Elige por dónde empezar',available)}</div><aside class="service-center-aside"><h2>Servicios y precios</h2><p>Activar Contenido, Web, Maps o Marca abre tu espacio de trabajo. Los pedidos y paquetes se contratan por separado.</p><div class="service-price-note"><strong>¿Buscas precios o paquetes?</strong><p>Consulta lo publicado o solicita una propuesta a tu medida.</p>${localLink('/plans','Ver paquetes y servicios →')}</div></aside></div>`;
}
export function welcomePage(actor,{cash=false,trial=null,wantsWallet=false}={}) {
 const owner=actor.kind==='OWNER';
 const options=Object.entries(serviceCatalog).filter(([code])=>can(actor,code)||code==='WALLET'&&cash);
 return `<section class="welcome-panel"><div class="welcome-heading"><span class="eyebrow">${owner?'TU NEGOCIO, A TU RITMO':'TU ESPACIO DE TRABAJO'}</span><h2>Hola, ${esc(actor.name.split(' ')[0])}.</h2><p>${owner?'Elige con qué quieres empezar. Los demás servicios quedan disponibles para después.':'Ya eres parte de '+esc(actor.company_name)+'. Aquí encontrarás las tareas que te asignaron.'}</p></div>
 ${form('/welcome',actor,owner?`<fieldset class="welcome-options"><legend>¿Por dónde empezamos?</legend>${Object.entries(serviceCatalog).map(([code,s])=>`<label class="welcome-option"><input type="radio" name="service" value="${code}"${wantsWallet&&code==='WALLET'?' checked':''}><span class="service-symbol">${icon(s.icon)}</span><span><strong>${esc(s.name)}</strong><small>${code==='WALLET'&&trial?.available&&!trial.used?'Primer mes gratis desde que lo activas.':esc(s.description)}</small></span></label>`).join('')}<label class="welcome-option welcome-later"><input type="radio" name="service" value="LATER"${wantsWallet?'':' checked'}><span>Explorar primero</span></label></fieldset><p class="welcome-note">Si eliges Wallet, podrás revisar la prueba y las condiciones antes de activar el servicio.</p><div class="welcome-footer">${button('Continuar')}</div>`:`<div class="welcome-access">${options.length?options.map(([code,s])=>`<div>${icon(s.icon)}<strong>${esc(code==='WALLET'&&cash?'Wallet · Caja':s.name)}</strong><span>Acceso asignado</span></div>`).join(''):'<p>Tu cuenta está lista. El dueño todavía debe asignarte una tarea o activar el servicio correspondiente.</p>'}</div><p class="welcome-note">Tu cédula y contraseña sirven en todos tus módulos.</p><div class="welcome-footer">${button('Entrar a mi espacio')}</div>`)}
 </section>`;
}
export function inactiveServicePage(actor,service) {
 const item=serviceCatalog[service];
 return card(item.name,`<p>${actor.kind==='OWNER'?'Este servicio todavía no está activado en tu negocio.':'El dueño todavía no ha activado este servicio para el negocio.'}</p>${actor.kind==='OWNER'?localLink('/services','Elegir mis servicios','btn'):localLink('/home','Volver al inicio','btn secondary')}`);
}

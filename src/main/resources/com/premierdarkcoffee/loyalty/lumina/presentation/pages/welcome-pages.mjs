import { assistantOffer } from '../../memberships/rates.mjs';
import { serviceCatalog } from '../../businesses/services.mjs';
import { can } from '../../access/accounts.mjs';
import { button, card, esc, form, hidden, localLink } from './components.mjs';
import { icon } from './icons.mjs';

export function assistantStatusNotice(status) {
  if (!status?.title) return '';
  return `<aside class="assistant-notice" data-notice-service="AI" data-service-state="${esc(status.activation)}" aria-labelledby="assistant-notice-title">
    <span class="assistant-notice-icon" aria-hidden="true">${icon(status.icon || 'chat')}</span>
    <div><h2 id="assistant-notice-title">${esc(status.title)}</h2><p>${esc(status.detail)}</p></div>
    ${localLink(status.href || '/assistant',status.action,'btn assistant-notice-action')}</aside>`;
}

export function welcomePage(actor,{cash=false,trial=null,wantsWallet=false,offer=null}={}) {
 const owner=actor.kind==='OWNER';
 const channel=offer||assistantOffer('AI');
 const options=Object.entries(serviceCatalog).filter(([code])=>can(actor,code)||code==='WALLET'&&cash);
 return `<section class="welcome-panel"><div class="welcome-heading"><span class="eyebrow">${owner?'TU NEGOCIO, A TU RITMO':'TU ESPACIO DE TRABAJO'}</span><h2>Hola, ${esc(actor.name.split(' ')[0])}.</h2><p>${owner?'Elige con qué quieres empezar. Los demás servicios quedan disponibles para después.':'Ya eres parte de '+esc(actor.company_name)+'. Aquí encontrarás las tareas que te asignaron.'}</p></div>
 ${form('/welcome',actor,owner?`${offer?hidden('offer',offer.code):''}<fieldset class="welcome-options"><legend>¿Por dónde empezamos?</legend>${Object.entries(serviceCatalog).map(([code,s])=>`<label class="welcome-option"><input type="radio" name="service" value="${code}"${(offer&&code==='AI')||(wantsWallet&&code==='WALLET')?' checked':''}><span class="service-symbol" aria-hidden="true">${icon(s.icon)}</span><span><strong>${esc(s.name)}</strong><small>${code==='AI'?esc(channel.label+' · '+channel.price+' al mes'+(channel.web?' en total':' · Primer mes gratis')):code==='WALLET'&&trial?.available&&!trial.used?'Primer mes gratis desde que lo activas.':esc(s.description)}</small></span></label>`).join('')}<label class="welcome-option welcome-later"><input type="radio" name="service" value="LATER"${wantsWallet||offer?'':' checked'}><span>Explorar primero</span></label></fieldset><p class="welcome-note">Puedes preparar la ficha de Lúmina IA sin cargos. Con Wallet, tú eliges cuándo activar la prueba.</p><div class="welcome-footer">${button('Continuar')}</div>`:`<div class="welcome-access">${options.length?options.map(([code,s])=>`<div>${icon(s.icon)}<strong>${esc(code==='WALLET'&&cash?'Wallet · Caja':s.name)}</strong><span>Acceso asignado</span></div>`).join(''):'<p>Tu cuenta está lista. El dueño todavía debe asignarte una tarea o activar el servicio correspondiente.</p>'}</div><p class="welcome-note">Tu cédula y contraseña sirven en todos tus módulos.</p><div class="welcome-footer">${button('Entrar a mi espacio')}</div>`)}
 </section>`;
}
export function inactiveServicePage(actor,service) {
 const item=serviceCatalog[service];
 return card(item.name,`<p>${actor.kind==='OWNER'?'Este servicio todavía no está activado en tu negocio.':'El dueño todavía no ha activado este servicio para el negocio.'}</p>${actor.kind==='OWNER'?localLink('/services','Elegir mis servicios','btn'):localLink('/home','Volver al inicio','btn secondary')}`);
}

export function assistantStart(actor,offer) {
  return card(offer.label+' · '+offer.price+' al mes'+(offer.web?' en total':''),
    (offer.trial?'<p><strong>Primer mes gratis.</strong> Empieza al activar las respuestas de WhatsApp. Al terminar, tú decides si continúas.</p>':'')+
    '<p>Prepara la ficha con tus productos, precios y horarios. Cuando Lúmina la apruebe, podrás conectar tu WhatsApp'+
    (offer.web?' y copiar el código del chat para tu página web':'')+'.</p><p>Preparar la ficha no genera cargos.</p>'+
    form('/services/activate',actor,hidden('service','AI')+hidden('offer',offer.code)+button('Preparar mi ficha'))+
    localLink('/services','Ver mis servicios','btn secondary'));
}

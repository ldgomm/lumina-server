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

function channelChoices(selected){
  return `<fieldset class="welcome-channels"><legend>Elige cómo atender</legend>
    ${['AI','AI_WEB'].map(assistantOffer).map(option=>`<label class="welcome-channel">
      <input type="radio" name="offer" value="${option.code}"${selected===option.code?' checked':''}>
      <span><strong>${esc(option.label)}</strong>
        <span class="welcome-price">${esc(option.price)} al mes${option.web?' en total':''}</span>
        <small>${option.web?'Incluye el chat para tu página web.':'Primer mes gratis. Después continúa automáticamente hasta que canceles.'}</small>
      </span></label>`).join('')}</fieldset>`;
}

function welcomeOptions({offer,wantsWallet,trial}){
  const chosen=offer?'AI':wantsWallet?'WALLET':'';
  const option=code=>{
    const item=serviceCatalog[code];
    const note=code==='AI'?'WhatsApp desde '+assistantOffer('AI').price+' al mes. Elige si quieres incluir tu página.':
      code==='WALLET'&&trial?.available&&!trial.used?'Primer mes gratis. Elige mensual o anual antes de activar.':item.description;
    const tile=`<label class="welcome-option">
      <input type="radio" name="service" value="${code}"${chosen===code?' checked':''}>
      <span class="service-symbol" aria-hidden="true">${icon(item.icon)}</span>
      <span><strong>${esc(item.name)}</strong><small>${esc(note)}</small></span></label>`;
    return code==='AI'?`<div class="welcome-ia">${tile}${channelChoices(offer?.code||'AI')}</div>`:tile;
  };
  const rest=Object.keys(serviceCatalog).filter(code=>code!==chosen).map(option).join('')+
    `<label class="welcome-option welcome-later"><input type="radio" name="service" value="LATER"${chosen?'':' checked'}><span>Explorar primero</span></label>`;
  return `<fieldset class="welcome-options${chosen?' welcome-picked':''}"><legend>${chosen?'Tu elección':'¿Por dónde empezamos?'}</legend>
      ${chosen?option(chosen)+'<details class="welcome-other"><summary>Elegir otro servicio</summary><div>'+rest+'</div></details>':rest}
    </fieldset>
    <p class="welcome-note">
      <span data-welcome-action="AI">Preparar la ficha es gratis. Tú decides cuándo activar las respuestas.</span>
      <span data-welcome-action="WALLET">Revisa las opciones de Wallet. El plan que aceptes empezará automáticamente al terminar la prueba.</span>
      <span data-welcome-action="LATER">Entra a tu espacio. Puedes elegir un servicio más adelante.</span>
      <span data-welcome-action="start">Al continuar, habilitarás el servicio elegido en tu espacio.</span>
      ${['SOCIAL','MAPS','WEB','BRAND'].map(code=>'<span data-welcome-action="'+code+'">Al continuar, habilitarás '+esc(serviceCatalog[code].name)+' en tu espacio.</span>').join('')}
    </p><div class="welcome-footer">${button('Continuar')}</div>`;
}

export function welcomePage(actor,{cash=false,trial=null,wantsWallet=false,offer=null}={}) {
  const owner=actor.kind==='OWNER';
  const options=owner?[]:Object.entries(serviceCatalog).filter(([code])=>can(actor,code)||code==='WALLET'&&cash);
  const team=owner?'':`<div class="welcome-access">${options.length?options.map(([code,s])=>`<div>${icon(s.icon)}
      <strong>${esc(code==='WALLET'&&cash?'Wallet · Caja':s.name)}</strong><span>Acceso asignado</span></div>`).join(''):
      '<p>Tu cuenta está lista. El dueño todavía debe asignarte una tarea o activar el servicio correspondiente.</p>'}</div>
    <p class="welcome-note">Tu cédula y contraseña sirven en todos tus módulos.</p>
    <div class="welcome-footer">${button('Entrar a mi espacio')}</div>`;
  const directed=owner&&Boolean(wantsWallet||offer);
  const intro=owner?'Elige con qué quieres empezar. Los demás servicios quedan disponibles para después.':
    'Ya eres parte de '+esc(actor.company_name)+'. Aquí encontrarás las tareas que te asignaron.';
  return `<section class="welcome-panel"><div class="welcome-heading">
    ${directed?'':'<span class="eyebrow">'+(owner?'TU NEGOCIO, A TU RITMO':'TU ESPACIO DE TRABAJO')+'</span>'}
    <h2>Hola, ${esc(actor.name.split(' ')[0])}.</h2>${directed?'':'<p>'+intro+'</p>'}</div>
    ${form('/welcome',actor,owner?welcomeOptions({offer,wantsWallet,trial}):team)}
  </section>`;
}
export function inactiveServicePage(actor,service) {
 const item=serviceCatalog[service];
 return card(item.name,`<p>${actor.kind==='OWNER'?'Este servicio todavía no está activado en tu negocio.':'El dueño todavía no ha activado este servicio para el negocio.'}</p>${actor.kind==='OWNER'?localLink('/services','Elegir mis servicios','btn'):localLink('/home','Volver al inicio','btn secondary')}`);
}

export function assistantStart(actor,offer) {
  return card(offer.label+' · '+offer.price+' al mes'+(offer.web?' en total':''),
    (offer.trial?'<p><strong>Primer mes gratis.</strong> Empieza al activar las respuestas de WhatsApp. Después se activa automáticamente el plan de '+offer.price+' al mes. Puedes cancelar la continuidad antes de que termine la prueba sin pagar.</p>':'')+
    '<p>Prepara la ficha con tus productos, precios y horarios. Cuando Lúmina la apruebe, podrás conectar tu WhatsApp'+
    (offer.web?' y copiar el código del chat para tu página web':'')+'.</p><p>Preparar la ficha no genera cargos.</p>'+
    form('/services/activate',actor,hidden('service','AI')+hidden('offer',offer.code)+button('Preparar mi ficha'))+
    localLink('/services','Ver mis servicios','btn secondary'));
}

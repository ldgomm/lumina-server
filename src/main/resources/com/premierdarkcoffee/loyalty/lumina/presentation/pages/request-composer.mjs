import { money, rates } from '../../memberships/rates.mjs';
import { visibleContracts } from '../../memberships/trial.mjs';
import { contactField } from './contact.mjs';
import { can } from '../../access/accounts.mjs';
import { areas, formats, services, uuid } from '../../shared/domain.mjs';
import { offerGroups } from '../../memberships/offers.mjs';
import { contentOptions } from '../../content/service-options.mjs';
import { requestCommercial, serviceName } from '../../memberships/catalog.mjs';
import { card, displayAmount, esc, form, hidden, input, localLink, select, textarea } from './components.mjs';
import { icon } from './icons.mjs';
const details={SOCIAL:['social','Videos, fotografías y diseños para comunicar tu negocio.'],WALLET:['wallet','Diseño de tarjetas, promociones y programa de fidelización.'],MAPS:['maps','Información, fotografías, reseñas y presencia en Google Maps.'],WEB:['web','Páginas, tiendas, catálogos y mantenimiento.'],BRAND:['plans','Logo e identidad visual para tu negocio.']};
export function serviceChoices(actor,url) {
  const options=Object.entries(areas).filter(([scope])=>can(actor,scope,'REQUEST'))
    .map(([scope,name])=>[scope,name,...details[scope]]);
  if(actor.kind==='OWNER')options.unshift(['AI','Lúmina IA','chat','Atiende por WhatsApp y añade el chat de tu web si lo necesitas.']);
  return `<div class="service-choice-grid request-choices">${options.map(([scope,name,mark,description])=>`<a class="service-choice" href="${esc(url('/requests/new',{area:scope}))}"><span class="service-symbol">${icon(mark)}</span><h3>${esc(name)}</h3><p>${esc(description)}</p><span class="choice-action"><span>Elegir servicio</span> ${icon('arrow')}</span></a>`).join('')}</div>`;
}
export function priceGuide(actor,url,area,plans=[],contracts=[]) {
  if(actor.kind!=='OWNER')return '';
  const entries=requestCommercial(plans,visibleContracts(contracts),area);
  return `<aside class="request-price-guide"><p class="eyebrow">PRECIOS Y CUPOS</p><h2>Antes de solicitar</h2>${entries.map(entry=>{
    const unit=rates[area]?.service===entry.service?rates[area].unit:null;
    const standard={WEBSITE:'Web · $20 al mes o $200 al año',MAPS_PROFILE:'Google Maps · $5 al mes o $50 al año',
      VIDEO:money(rates.SOCIAL.unit)+' por video, todo el año',IDENTITY:money(rates.BRAND.unit)+' por diseño de marca · Logos y tipografías'}[entry.service];
    const priced=entry.offers.filter(o=>o.price!==null);
    const offers=priced.slice(0,4).map(o=>`<li><span>${esc(o.name)} · ${o.quantity} ${esc(serviceName(entry.service))}</span><strong>${esc(displayAmount(o.price))}<small>${o.months===12?' / año':o.term==='MONTHLY'?' / mes':' · pago único'}</small></strong></li>`).join('');
    const available=entry.available.reduce((n,q)=>n+q.remaining,0);
    return `<section data-price-service="${esc(entry.service)}" data-remaining="${available}" data-unit="${unit||''}"><h3>${esc(serviceName(entry.service))}</h3>${standard?'<p>'+standard+'</p>':''}${offers?`<ul>${offers}</ul>`:standard?'':'<p class="muted">Precio a cotizar según lo que necesites.</p>'}${available?`<p class="available-quota">${available} ${available===1?'cupo disponible':'cupos disponibles'} en tus acuerdos.</p>`:''}</section>`;
  }).join('')}<p class="muted">Enviar una solicitud no reserva cupos ni realiza un cobro.</p>${localLink(url('/plans'),'Comparar precios y paquetes →')}</aside>`;
}
export function composer(actor,url,{area='SOCIAL',onlySocial=false,values={}}={}) {
  if(actor.kind==='AGENCY'||!can(actor,area,'REQUEST'))return '';
  const choices=[...(area==='SOCIAL'?contentOptions:offerGroups[area])];
  if(values.service&&formats[area].includes(values.service)&&!choices.some(([code])=>code===values.service))choices.push([values.service,services[values.service]]);
  const hints={VIDEO:'Grabación y edición para contar tu idea.',PHOTO:'Imágenes de tus productos o de tu negocio.',GRAPHIC:'Diseños para promociones, novedades y anuncios.',WEBSITE:'Página, tienda, catálogo, menú o reservas.',MAINTENANCE:'Mejoras y actualizaciones de tu web.'};
  const serviceControl=choices.length===1?hidden('service',choices[0][0]):`<fieldset class="choice-field"><legend>${area==='SOCIAL'?'Elige el formato':'Elige el servicio'}</legend><div class="format-choices">${choices.map(([value,name],i)=>`<label class="format-choice"><input type="radio" name="service" value="${value}"${(values.service?values.service===value:i===0)?' checked':''} required><span><strong>${esc(name)}</strong><small>${hints[value]||'Describe los detalles de este trabajo.'}</small></span></label>`).join('')}</div></fieldset>`;
  const extraOpen=!!values.type&&values.type!=='CONTENT'||!!values.quantity&&values.quantity!=='1'||!!values.preferred;
  const examples={SOCIAL:'Presentar el nuevo menú',WEB:'Un catálogo de productos',MAPS:'Actualizar los horarios',BRAND:'Renovar nuestro logo',WALLET:'Premiar las visitas'};
  return form(url('/requests'),actor,`<div data-request-composer data-format-label="${esc(choices[0][1])}">
    ${hidden('request_key',values.request_key||uuid())}${hidden('channel',area)}${hidden('composer',onlySocial?'content':'service')}${onlySocial?hidden('type','CONTENT'):''}
    ${serviceControl}
    ${!onlySocial?select('type','Tipo de solicitud',[['CONTENT','Solicitar el servicio'],...(actor.kind==='OWNER'?[['QUOTE','Pedir una cotización']]:[]),...(area==='SOCIAL'?[['VISIT','Coordinar una grabación']]:[])],values.type):''}
    <details class="request-options"${extraOpen?' open':''}><summary>Cantidad y preferencias</summary><div>
    <div class="composer-details" data-quantity>${input('quantity','Cantidad','number','min="1" max="100" step="1" inputmode="numeric" required',values.quantity||'1')}<p>Solicita una pieza o varias. ${area==='SOCIAL'?'La misma pieza puede usarse en todas tus redes.':'Coordinaremos el alcance antes de comenzar.'}</p></div>
    ${!onlySocial&&area==='SOCIAL'?`<div data-visit>${input('preferred','Fecha y hora que te conviene (opcional)','datetime-local','',values.preferred||'')}<p class="muted">Te confirmaremos la disponibilidad. Esta fecha es una sugerencia.</p></div>`:''}
    </div></details>
    ${input('title','¿Qué quieres lograr?','text',`required minlength="2" maxlength="150" placeholder="${examples[area]}"`,values.title||'')}
    ${textarea('brief','Tu idea (opcional)','maxlength="4000" rows="4" placeholder="Incluye los detalles que te gustaría destacar."',values.brief||'')}
    ${contactField(values.phone)}
    <div class="request-submit"><div><strong data-request-preview aria-live="polite" aria-atomic="true" hidden></strong><p>Te contactaremos para coordinar. Cualquier costo se confirma contigo.</p></div><button type="submit" data-pending-label="Enviando…">Enviar solicitud</button></div></div>`,'request-composer');
}
export function newRequestPage({actor,url,area,plans,contracts,values={},error=''}) {
  if(!area)return `<div class="request-intro"><p class="eyebrow">PASO 1 DE 2</p><h2>¿En qué te ayudamos?</h2><p>Elige un servicio y cuéntanos tu idea.</p></div>${serviceChoices(actor,url)}`;
  return `<div class="request-heading"><div><p class="eyebrow">PASO 2 DE 2</p><h2>${esc(areas[area])}</h2><p>${details[area][1]}</p></div>${localLink(url('/requests/new'),'Cambiar servicio','btn secondary')}</div>
    <div class="request-workspace">${card('Detalles de la solicitud',(error?`<p class="notice" role="alert">${esc(error)}</p>`:'')+composer(actor,url,{area,onlySocial:values.composer==='content',values}))}${priceGuide(actor,url,area,plans,contracts)}</div>`;
}
export { requestCards } from './work-progress.mjs';

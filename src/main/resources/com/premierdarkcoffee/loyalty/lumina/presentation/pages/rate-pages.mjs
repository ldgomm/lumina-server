import { assistantOffer, assistantPrice } from '../../memberships/rates.mjs';
import { combination, rateMark } from './selection-pages.mjs';
import { decodePick } from '../../memberships/service-selection.mjs';
export { servicePanel } from './payment-schedule.mjs';
import { rates, calendarPrice, readableDay, money } from '../../memberships/rates.mjs';
import { standardFor, standardIds } from '../../memberships/trial.mjs';
import { localDay, uuid } from '../../shared/domain.mjs';
import { esc, form, check, hidden, textarea, button, localLink } from './components.mjs';
import { icon } from './icons.mjs';

const pill=(href,title)=>localLink(href,title,'rate-cta');
const unitName=months=>months===1?'mes':'año';
const serviceHeading=area=>`<div class="rate-heading">${rateMark(area)}<h3>${rates[area].name}</h3></div>`;
const price=(amount,unit)=>`<div class="rate-fig"><strong>${money(amount)}</strong> <span>${unit}</span></div>`;
function recurring(area,months,{day,publicPage,signedIn,admin,history,plans}) {
  const item=rates[area],wallet=area==='WALLET',year=months===12;
  const rate=year?item.yearly:item.monthly;
  const p=calendarPrice(day,months,rate);
  const current=history.find(s=>s.status!=='CANCELLED'&&s.area===area&&s.months&&(!s.stops_before||s.stops_before>day));
  const walletId=standardIds[year?1:0];
  const walletPlan=wallet&&plans.find(plan=>standardFor(plan)?.id===walletId);
  const path=wallet?'/plans/wallet?offers=wallet#oferta-'+(walletPlan?.id||walletId):
    current?'/plans?view=agreements#rate-'+current.id:'/plans/service?area='+area+'&months='+months;
  const cta=publicPage?(signedIn?'Ver en mi espacio':wallet?'Probar Wallet gratis':'Crear cuenta'):current?'Ver mi contrato':wallet?'Ver Wallet':'Elegir '+item.name;
  const planPick=(year?'12':'1')+'-'+(area==='WEB'?'100':'010')+'-0';
  const guest=wallet?'/register?service=WALLET':'/register?pick='+planPick;
  const detail=current?'<b>Ya tienes este servicio</b><span>Consulta el importe de tu contrato.</span>':wallet?'<b>Según tus sucursales</b><span>Verás el total y las fechas antes de confirmar.</span>':
    `<b>${money(p.amount)} el ${readableDay(p.cut)}</b><span>${p.days===p.total?'Período completo':p.days+' de '+p.total+' días'} si empiezas hoy.</span>`;
  return `<article class="rate-card${wallet?' rate-highlight':''}" data-plan="${area}">
    ${wallet?'<div class="rate-ribbon">Un mes gratis en tu primera activación</div>':''}
    <div class="rate-inside">${serviceHeading(area)}<p>${item.intro}</p>
    ${price(rate,'/ '+unitName(months)+(wallet?' por sucursal':''))}
    <p class="rate-save">${year?'Ahorras '+money(item.monthly*12-rate)+' al año':'O '+money(item.yearly)+' al año'}</p>
    ${admin?'':pill(publicPage?(signedIn?'/plans?months='+months+'#prices':guest):path,cta)}
    <ul>${item.features.map(s=>'<li>'+icon('check')+esc(s)+'</li>').join('')}</ul>
    <div class="rate-note">${detail}</div></div></article>`;
}
function assistantCard({publicPage,signedIn,admin,assistant}) {
  const basic=assistantOffer('AI'),bundle=assistantOffer('AI_WEB');
  const href=code=>admin?'/admin/assistant':publicPage?(signedIn?'#service-assistant':'/register?service='+code):'/assistant?offer='+code;
  const review=assistant?.tracked;
  const path=review?'/plans/assistant':href(basic.code);
  const title=admin?'Administrar Lúmina IA':review?'Ver mi plan de IA':assistant?.prepared?'Continuar en Lúmina IA':publicPage&&signedIn?'Ver Lúmina IA':'Probar Lúmina IA';
  const intro=!review||assistant.free;
  const managed=assistant?.web;
  const kind=assistant?.prior?'':intro?price(0,'primer mes'):price(assistant.agreement?.rate_minor??basic.rate,assistant.agreement?'/ mes':'/ mes al reactivar');
  const note=review?assistant.summary:'La prueba empieza al activar las respuestas. Luego el plan continúa automáticamente hasta que lo canceles.';
  return `<article class="rate-card rate-highlight rate-assistant" data-plan="AI" id="plan-assistant" tabindex="-1">
    <div class="rate-ribbon">${review?esc(assistant.label):'Primer mes gratis'}</div>
    <div class="rate-inside"><div class="rate-heading"><span class="rate-mark" aria-hidden="true" data-mark="AI">${icon('chat')}</span><h3>Lúmina IA</h3></div>
    <p>Responde por WhatsApp y toma reservas.</p>
    ${kind}
    <p class="rate-save">${intro&&!review?'Después, <strong>'+esc(basic.price)+'</strong> / mes. ':''}${esc(note)}</p>
    ${pill(path,title)}
    <ul><li>${icon('check')}Respuestas con tu ficha aprobada</li><li>${icon('check')}Horarios y cupos que tú defines</li><li>${icon('check')}Tu equipo puede retomar el chat</li></ul>
    <div class="rate-note">${managed?'<b>Chat web incluido</b><span>'+localLink('/assistant/web','Configurar chat web')+'</span>':
      '<b>'+esc(bundle.label)+' · '+esc(bundle.price)+' al mes en total</b><span>Para tu página existente. '+localLink(href(bundle.code),admin?'Ver canales':'Ver combo')+'</span>'}</div></div></article>`;
}
function fixed(area,{publicPage,signedIn,admin,units}) {
  const item=rates[area],video=area==='SOCIAL';
  const path=signedIn?'/plans?kind=once#prices':video?'/register?pick=1-000-'+units:'/register?pick=1-001-0';
  const fields=publicPage?'':hidden('area',area);
  const cta=publicPage?(signedIn?'Ver en mi espacio':'Crear cuenta'):video?'Revisar pedido':'Elegir diseño de marca';
  const qty=`<div class="rate-quantity"><label for="rate-count">Videos</label>
    <div class="rate-step"><button type="button" data-step="-1" aria-label="Quitar un video" hidden>−</button>
    <input type="number" name="quantity" id="rate-count" min="1" max="100" inputmode="numeric" value="${units}" required>
    <button type="button" data-step="1" aria-label="Añadir un video" hidden>+</button></div>
    <output for="rate-count" aria-live="polite" data-unit="${item.unit}">${money(item.unit*units)}</output></div>`;
  return `<article class="rate-card" data-plan="${area}"><div class="rate-inside">${serviceHeading(area)}
    <p>${item.intro}</p>${price(item.unit,video?'/ video':'pago único')}
    ${publicPage?'<div class="rate-order">':'<form class="rate-order" action="/plans/service" method="get">'}
      ${fields}${video?qty:'<div class="rate-quantity rate-include">'+icon('check')+' Logos y tipografías</div>'}
      ${admin?'':publicPage?pill(path,cta):button(cta,'rate-cta')}${publicPage?'</div>':'</form>'}</div></article>`;
}
const switcher=(key,label,choices,selected)=>`<div class="rate-switch" role="radiogroup" aria-label="${label}">${choices.map(([id,name])=>
  `<label><input type="radio" name="${key}" value="${id}"${selected===id?' checked':''}><span>${name}</span></label>`).join('')}</div>`;
export function priceDeck({publicPage=false,signedIn=true,admin=false,history=[],selection={},plans=[],assistant=null}={}) {
  const day=localDay(),units=/^(?:[1-9]\d?|100)$/.test(selection.quantity)?Number(selection.quantity):1;
  const chosen=decodePick(selection.pick);
  const term=chosen?.months||(selection.months==='12'?'12':'1');
  const options={publicPage,signedIn,admin,history,day,units,plans,selection,term,assistant,radio:switcher};
  return `<section aria-labelledby="price-title" id="prices" class="rate-ui${publicPage?' rate-public':''}" data-rate-deck>
    <header class="rate-top"><h2 id="price-title">${publicPage?'Precios por servicio':'Elige tus servicios'}</h2>
    ${switcher('rate-kind','Tipo de servicio',[['plans','Suscripciones'],['once','Pagos únicos'],['mix','Combinar']],chosen||selection.kind==='mix'?'mix':selection.kind==='once'?'once':'plans')}</header>
    <div class="rate-periods">
      <div class="rate-tools">${switcher('rate-term','Frecuencia de pago',[['1','Mensual'],['12','Anual']],term)}
      <span>Ahorra dos meses en Wallet, Web y Google Maps</span></div>
      <div data-cycle="1" class="rate-grid">${assistantCard(options)}${['WALLET','WEB','MAPS'].map(area=>recurring(area,1,options)).join('')}</div>
      <div data-cycle="12" class="rate-grid">${['WALLET','WEB','MAPS'].map(area=>recurring(area,12,options)).join('')}</div>
      <p class="rate-help rate-month-only">${icon('chat')}<span>Lúmina IA solo tiene planes mensuales. ${esc(assistantPrice)}. ${localLink(admin?'/admin/assistant':publicPage?'#service-assistant':selection.months==='1'?'/plans#plan-assistant':'/plans?months=1#plan-assistant','Ver Lúmina IA')}</span></p>
      <p class="rate-help">${icon('calendar')}<span>Web y Google Maps se pagan el día 1 de cada mes o el 1 de enero. El primer pago cubre solo los días desde tu alta, incluido ese día.</span></p>
    </div>
    <div class="rate-singles"><div class="rate-grid">${['SOCIAL','BRAND'].map(area=>fixed(area,options)).join('')}</div>
    <p class="rate-help">${icon('check')}<span>Pagas una vez, al recibir el trabajo. Puedes pedir más videos cuando quieras.</span></p></div>
    ${combination(options)}
    <span class="sr-only" data-rate-updates role="status"></span>
    </section>`;
}
export function serviceReview(actor,company,q) {
  const p=q.period;
  const back='/plans?'+(q.months?'months='+q.months:'kind=once&quantity='+q.units)+'#prices';
  const summary=p?`<dl><dt>Inicio</dt><dd>${readableDay(q.day)}</dd><dt>Hasta</dt><dd>${readableDay(p.through)}</dd>
      <dt>Primer período</dt><dd>${p.days} de ${p.total} días</dd><dt>Primer pago</dt><dd>${readableDay(p.cut)}</dd>
      <dt>Después</dt><dd>${money(q.rate)} ${q.months===1?'el día 1 de cada mes':'cada 1 de enero'}</dd></dl>
      <p>La renovación es automática. Puedes detenerla en la pestaña Mis servicios antes del próximo período.</p>`:
    `<dl><dt>Precio unitario</dt><dd>${money(q.rate)}</dd><dt>Cantidad</dt><dd>${q.units}</dd><dt>Pago</dt><dd>Al entregar</dd></dl><p>${q.area==='BRAND'?'Incluye logos y tipografías.':q.item.intro}</p>`;
  const confirm=hidden('request_key',uuid())+hidden('fingerprint',q.fingerprint)+hidden('area',q.area)+hidden('months',q.months)+hidden('quantity',q.units)+
    textarea('brief','Indicaciones para el equipo (opcional)','maxlength="2000" rows="3"')+
    check('consent','Acepto '+(p?'el primer pago de '+money(q.amount)+' y la renovación '+(q.months===1?'mensual':'anual')+' de '+money(q.rate):'el pago único de '+money(q.amount))+' para '+company.name+'.',false,true)+
    button(p?'Confirmar suscripción':'Confirmar pedido','rate-cta');
  return `<section class="rate-ui rate-review">${localLink(back,'← Volver a los precios')}
    <div class="rate-grid"><div class="rate-card"><div class="rate-inside">${serviceHeading(q.area)}
    ${price(q.amount,p?'primer pago':'total')}${summary}</div></div>
    <div class="rate-card"><div class="rate-inside"><h2>${esc(company.name)}</h2>
    <p>El cargo aparecerá en Cargos y pagos. No se debitará dinero de tu banco.</p>
    ${company.approved?form('/plans/service',actor,confirm,'rate-confirm'):'<p role="status">Lúmina debe verificar tu negocio antes de que puedas contratar.</p>'+pill('/account','Revisar mis datos')}
    </div></div></div></section>`;
}

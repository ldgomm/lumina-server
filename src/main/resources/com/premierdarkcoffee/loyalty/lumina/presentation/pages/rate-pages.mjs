import { combination, rateMark, pauseInfo } from './selection-pages.mjs';
import { decodePick } from '../../memberships/service-selection.mjs';
export { servicePanel } from './payment-schedule.mjs';
import { rates, calendarPrice, readableDay, money } from '../../memberships/rates.mjs';
import { standardFor, standardIds } from '../../memberships/trial.mjs';
import { localDay, uuid } from '../../shared/domain.mjs';
import { esc, form, consentCheck, hidden, textarea, button, localLink } from './components.mjs';
import { icon } from './icons.mjs';

const pill=(href,title)=>localLink(href,title,'rate-cta');
const unitName=months=>months===1?'mes':'año';
const serviceHeading=area=>`<div class="rate-heading">${rateMark(area)}<h3>${rates[area].name}</h3></div>`;
const price=(amount,unit)=>`<div class="rate-fig"><strong>${money(amount)}</strong> <span>${unit}</span></div>`;
function recurring(area,months,{day,publicPage,signedIn,admin,history,plans,pauses}) {
  const hold=pauseInfo(area,pauses,day);
  const item=rates[area],wallet=area==='WALLET',year=months===12;
  const rate=year?item.yearly:item.monthly;
  const p=calendarPrice(day,months,rate);
  const current=history.find(s=>s.status!=='CANCELLED'&&s.area===area&&s.months&&(!s.stops_before||s.stops_before>day));
  const walletId=standardIds[year?1:0];
  const walletPlan=wallet&&plans.find(plan=>standardFor(plan)?.id===walletId);
  const path=hold?hold.path:wallet?'/plans/wallet?offers=wallet#oferta-'+(walletPlan?.id||walletId):
    current?'/plans?view=agreements#rate-'+current.id:'/plans/service?area='+area+'&months='+months;
  const cta=hold?hold.action:publicPage?(signedIn?'Ver en mi espacio':wallet?'Probar Wallet gratis':'Crear cuenta'):current?'Ver mi contrato':wallet?'Ver Wallet':'Elegir '+item.name;
  const planPick=(year?'12':'1')+'-'+(area==='WEB'?'100':'010')+'-0';
  const guest=wallet?'/register?service=WALLET':'/register?pick='+planPick;
  const detail=hold?'<b>'+esc(hold.state)+'</b><span>'+esc(hold.note)+'</span>':current?'<b>Ya tienes este servicio</b><span>Consulta el importe de tu contrato.</span>':wallet?'<b>Según tus sucursales</b><span>Verás el total y las fechas antes de confirmar.</span>':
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
  const href=code=>admin?'/admin/assistant':publicPage?(signedIn?'#service-assistant':'/register?service='+code):'/assistant?offer='+code;
  const review=assistant?.tracked;
  const path=review?'/plans/assistant':href('AI');
  const title=admin?'Administrar Lúmina IA':review?'Ver consumo de IA':assistant?.prepared?'Continuar en Lúmina IA':publicPage&&signedIn?'Ver Lúmina IA':'Probar Lúmina IA';
  const web=assistant?.approved||assistant?.prior?'/assistant/web':href('AI_WEB');
  const note=review?assistant.summary:'Comisión promocional de $5 al mes por negocio, incluso sin uso, más el consumo real de ambos canales. Tú eliges el límite de consumo. El día 1 se registra el mes anterior. La primera comisión se calcula por los días activos. Puedes usar el chat sin contratar el plan Web.';
  return `<article class="rate-card rate-assistant" data-plan="AI" id="plan-assistant" tabindex="-1">
    <div class="rate-inside"><div class="rate-heading"><span class="rate-mark" aria-hidden="true" data-mark="AI">${icon('chat')}</span>
    <h3>Lúmina IA</h3><span class="rate-access">${review?esc(assistant.label):'Promoción'}</span></div>
    <div class="rate-channels"><strong>${assistant?.agreement?'Tu acuerdo de IA':'WhatsApp + chat web'}</strong>
    <p>${esc(note)}</p></div>
    <div class="rate-channel-links">${pill(path,title)}
    ${admin||publicPage&&signedIn?'':assistant?.paused?localLink('/services/manage/ai','Revisar pausa'):localLink(web,assistant?.prepared?'Configurar chat web':'Incluir chat web')}</div></div></article>`;
}
function fixed(area,{publicPage,signedIn,admin,units,pauses,day}) {
  const item=rates[area],video=area==='SOCIAL',hold=pauseInfo(area,pauses,day);
  if(hold)return `<article class="rate-card" data-plan="${area}"><div class="rate-inside">${serviceHeading(area)}
    <p>${item.intro}</p>${price(item.unit,video?'/ video':'pago único')}
    <div class="rate-note"><b>${esc(hold.state)}</b><span>${esc(hold.note)}</span></div>
    ${pill(hold.path,hold.action)}</div></article>`;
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
export function priceDeck({publicPage=false,signedIn=true,admin=false,history=[],selection={},plans=[],assistant=null,pauses}={}) {
  const day=localDay(),units=/^(?:[1-9]\d?|100)$/.test(selection.quantity)?Number(selection.quantity):1;
  const chosen=decodePick(selection.pick);
  const term=chosen?.months||(selection.months==='12'?'12':'1');
  const options={publicPage,signedIn,admin,history,day,units,plans,selection,term,assistant,radio:switcher,pauses:publicPage||admin?undefined:pauses};
  return `<section aria-labelledby="price-title" id="prices" class="rate-ui${publicPage?' rate-public':''}" data-rate-deck>
    <header class="rate-top"><h2 id="price-title">${publicPage?'Precios por servicio':'Elige tus servicios'}</h2>
    ${switcher('rate-kind','Tipo de servicio',[['plans','Suscripciones'],['once','Pagos únicos'],['mix','Combinar']],chosen||selection.kind==='mix'?'mix':selection.kind==='once'?'once':'plans')}</header>
    <div class="rate-periods">
      ${assistantCard(options)}
      <div class="rate-tools">${switcher('rate-term','Frecuencia de pago',[['1','Mensual'],['12','Anual']],term)}
      <span>Ahorra dos meses en Wallet, Web y Google Maps</span></div>
      <div data-cycle="1" class="rate-grid">${['WALLET','WEB','MAPS'].map(area=>recurring(area,1,options)).join('')}</div>
      <div data-cycle="12" class="rate-grid">${['WALLET','WEB','MAPS'].map(area=>recurring(area,12,options)).join('')}</div>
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
    consentCheck('consent','Acepto '+(p?'el primer pago de '+money(q.amount)+' y la renovación '+(q.months===1?'mensual':'anual')+' de '+money(q.rate):'el pago único de '+money(q.amount))+' para '+company.name+'.')+
    button(p?'Confirmar suscripción':'Confirmar pedido','rate-cta');
  return `<section class="rate-ui rate-review">${localLink(back,'← Volver a los precios')}
    <div class="rate-grid"><div class="rate-card"><div class="rate-inside">${serviceHeading(q.area)}
    ${price(q.amount,p?'primer pago':'total')}${summary}</div></div>
    <div class="rate-card"><div class="rate-inside"><h2>${esc(company.name)}</h2>
    <p>El cargo aparecerá en Cargos y pagos. No se debitará dinero de tu banco.</p>
    ${company.approved?form('/plans/service',actor,confirm,'rate-confirm'):'<p role="status">Lúmina debe verificar tu negocio antes de que puedas contratar.</p>'+pill('/account','Revisar mis datos')}
    </div></div></div></section>`;
}

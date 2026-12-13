import { rates, calendarPrice, readableDay, money, through } from '../../memberships/rates.mjs';
import { standardFor, standardIds } from '../../memberships/trial.mjs';
import { localDay, uuid } from '../../shared/domain.mjs';
import { esc, form, check, hidden, textarea, button, localLink } from './components.mjs';
import { icon } from './icons.mjs';

const pill=(href,title)=>localLink(href,title,'rate-cta');
const unitName=months=>months===1?'mes':'año';
const serviceHeading=item=>`<div class="rate-heading">${icon(item.icon)}<h3>${item.name}</h3></div>`;
const price=(amount,unit)=>`<div class="rate-fig"><strong>${money(amount)}</strong> <span>${unit}</span></div>`;
function recurring(area,months,{day,publicPage,signedIn,admin,history,plans}) {
  const item=rates[area],wallet=area==='WALLET',year=months===12;
  const rate=year?item.yearly:item.monthly;
  const p=calendarPrice(day,months,rate);
  const current=history.find(s=>s.area===area&&s.months&&(!s.stops_before||s.stops_before>day));
  const walletId=standardIds[year?1:0];
  const walletPlan=wallet&&plans.find(plan=>standardFor(plan)?.id===walletId);
  const path=wallet?'/plans/wallet?offers=wallet#oferta-'+(walletPlan?.id||walletId):
    current?'/plans?view=agreements#rate-'+current.id:'/plans/service?area='+area+'&months='+months;
  const cta=publicPage?(signedIn?'Ver en mi espacio':wallet?'Probar Wallet gratis':'Crear cuenta'):current?'Ver mi contrato':wallet?'Ver Wallet':'Elegir '+item.name;
  const detail=wallet?'<b>Según tus sucursales</b><span>Verás el total y las fechas antes de confirmar.</span>':
    `<b>${money(p.amount)} el ${readableDay(p.cut)}</b><span>${p.days===p.total?'Período completo':p.days+' de '+p.total+' días'} si empiezas hoy.</span>`;
  return `<article class="rate-card${wallet?' rate-highlight':''}" data-plan="${area}">
    ${wallet?'<div class="rate-ribbon">Un mes gratis en tu primera activación</div>':''}
    <div class="rate-inside">${serviceHeading(item)}<p>${item.intro}</p>
    ${price(rate,'/ '+unitName(months)+(wallet?' por sucursal':''))}
    <p class="rate-save">${year?'Ahorras '+money(item.monthly*12-rate)+' al año':'O '+money(item.yearly)+' al año'}</p>
    ${admin?'':pill(publicPage?(signedIn?'/plans?months='+months+'#prices':wallet?'/register?service=WALLET':'/register'):path,cta)}
    <ul>${item.features.map(s=>'<li>'+icon('check')+esc(s)+'</li>').join('')}</ul>
    <div class="rate-note">${detail}</div></div></article>`;
}
function fixed(area,{publicPage,signedIn,admin,units}) {
  const item=rates[area],video=area==='SOCIAL';
  const path=signedIn?'/plans?kind=once#prices':'/register';
  const fields=publicPage?'':hidden('area',area);
  const cta=publicPage?(signedIn?'Ver en mi espacio':'Crear cuenta'):video?'Revisar pedido':'Elegir diseño de marca';
  const qty=`<div class="rate-quantity"><label for="rate-count">Videos</label>
    <div class="rate-step"><button type="button" data-step="-1" aria-label="Quitar un video" hidden>−</button>
    <input type="number" name="quantity" id="rate-count" min="1" max="100" inputmode="numeric" value="${units}" required>
    <button type="button" data-step="1" aria-label="Añadir un video" hidden>+</button></div>
    <output for="rate-count" aria-live="polite" data-unit="${item.unit}">${money(item.unit*units)}</output></div>`;
  return `<article class="rate-card" data-plan="${area}"><div class="rate-inside">${serviceHeading(item)}
    <p>${item.intro}</p>${price(item.unit,video?'/ video':'pago único')}
    ${publicPage?'<div class="rate-order">':'<form class="rate-order" action="/plans/service" method="get">'}
      ${fields}${video?qty:'<div class="rate-quantity rate-include">'+icon('check')+' Logos y tipografías</div>'}
      ${admin?'':publicPage?pill(path,cta):button(cta,'rate-cta')}${publicPage?'</div>':'</form>'}</div></article>`;
}
const switcher=(key,label,choices,selected)=>`<div class="rate-switch" role="radiogroup" aria-label="${label}">${choices.map(([id,name])=>
  `<label><input type="radio" name="${key}" value="${id}"${selected===id?' checked':''}><span>${name}</span></label>`).join('')}</div>`;
export function priceDeck({publicPage=false,signedIn=true,admin=false,history=[],selection={},plans=[]}={}) {
  const day=localDay(),units=/^(?:[1-9]\d?|100)$/.test(selection.quantity)?Number(selection.quantity):1;
  const options={publicPage,signedIn,admin,history,day,units,plans};
  return `<section aria-labelledby="price-title" id="prices" class="rate-ui${publicPage?' rate-public':''}" data-rate-deck>
    <header class="rate-top"><h2 id="price-title">${publicPage?'Precios por servicio':'Elige tus servicios'}</h2>
    ${switcher('rate-kind','Tipo de servicio',[['plans','Suscripciones'],['once','Pagos únicos']],selection.kind==='once'?'once':'plans')}</header>
    <div class="rate-periods">
      <div class="rate-tools">${switcher('rate-term','Frecuencia de pago',[['1','Mensual'],['12','Anual']],selection.months==='12'?'12':'1')}
      <span>Con el anual ahorras dos meses</span></div>
      ${[1,12].map(months=>`<div data-cycle="${months}" class="rate-grid">${['WEB','WALLET','MAPS'].map(area=>recurring(area,months,options)).join('')}</div>`).join('')}
      <p class="rate-help">${icon('calendar')}<span>Web y Google Maps se pagan el día 1 de cada mes o el 1 de enero. El primer pago cubre solo los días desde tu alta, incluido ese día.</span></p>
    </div>
    <div class="rate-singles"><div class="rate-grid">${['SOCIAL','BRAND'].map(area=>fixed(area,options)).join('')}</div>
    <p class="rate-help">${icon('check')}<span>Pagas una vez, al recibir el trabajo. Puedes pedir más videos cuando quieras.</span></p></div>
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
    <div class="rate-grid"><div class="rate-card"><div class="rate-inside">${serviceHeading(q.item)}
    ${price(q.amount,p?'primer pago':'total')}${summary}</div></div>
    <div class="rate-card"><div class="rate-inside"><h2>${esc(company.name)}</h2>
    <p>El cargo aparecerá en Mi cuenta y pagos. No se debitará dinero de tu banco.</p>
    ${company.approved?form('/plans/service',actor,confirm,'rate-confirm'):'<p role="status">Lúmina debe verificar tu negocio antes de que puedas contratar.</p>'+pill('/account','Revisar mis datos')}
    </div></div></div></section>`;
}
export function servicePanel(actor,url,rows,{compact=false}={}) {
  if(!rows.length)return '';
  const today=localDay(),owner=actor.kind==='OWNER';
  const cards=rows.map(s=>{
    const closed=s.status==='CANCELLED'||s.stops_before&&s.stops_before<=today;
    const cycle=s.months&&!closed?calendarPrice(today,s.months,s.rate_minor,s.stops_before):null;
    const note=closed?'Finalizado':cycle?money(cycle.amount)+' el '+readableDay(cycle.cut)+(s.stops_before?' · Sin renovación':''):
      s.issued?'Cargo registrado':money(s.rate_minor*s.units)+' al entregar';
    const stop=owner&&cycle&&!s.stops_before&&!compact?`<details><summary>Detener renovación</summary>${form('/plans/service/stop',actor,
      hidden('id',s.id)+hidden('end',cycle.cut)+check('confirm','Mantener el servicio hasta el '+readableDay(through(cycle.cut))+' y pagar ese período.',false,true)+button('Confirmar fin de renovación','secondary'),'rate-confirm')}</details>`:'';
    return `<article id="rate-${s.id}" class="rate-record"><div><h3>${rates[s.area].name} · ${s.months===1?'Mensual':s.months?'Anual':'Pago único'}</h3>
      <p>${note}</p>${s.pending?'<p>Cargo en proceso del '+readableDay(s.pending)+'.</p>':''}</div>
      ${localLink(url('/requests/'+s.id),'Ver solicitud')}${stop}</article>`;
  });
  return `<section class="rate-ui rate-history"><h2>Servicios contratados</h2>${cards.join('')}${compact&&owner?localLink('/plans?view=agreements','Gestionar mis servicios'):''}</section>`;
}

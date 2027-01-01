import {assistantOffer,money,readableDay,through} from '../../memberships/rates.mjs';
import {card,consentCheck,esc,hidden,localLink,disclosure} from './components.mjs';
import {icon} from './icons.mjs';
import {usd} from './assistant-spend.mjs';

export const planLink=(label='Ver consumo de IA')=>localLink('/plans/assistant',label);

export function assistantConsent(quote){
  return hidden('plan_key',quote.key)+hidden('fingerprint',quote.fingerprint)+
    '<div class="ai-terms"><p class="ai-free-title"><strong>'+esc(quote.introduction)+'</strong></p>'+
    '<p>'+esc(quote.notice)+'</p>'+
    '<a href="/terms#assistant-plan" target="_blank" rel="noopener noreferrer">Leer los términos de uso</a>'+
    (quote.metered?'<p><a href="/assistant/usage" target="_blank" rel="noopener noreferrer">Revisar mi límite de consumo antes de activar</a></p>':'')+
    consentCheck('consent',quote.consent)+'</div>';
}

export function assistantRecord(plan){
  if(!plan?.tracked)return '';
  return card('Lúmina IA','<p><strong>'+esc(plan.label)+'</strong></p><p>'+esc(plan.summary)+'</p>'+planLink());
}

const numbers=new Intl.NumberFormat('es-EC');
const count=n=>numbers.format(n);
const label={1:'Hoy',7:'7 días',30:'30 días'};

export function todayLink({whatsapp,web,month}){
  const total=whatsapp+web;
  return `<a class="ai-today" href="/plans/assistant">${icon('metrics')}
    <span><strong>${count(total)} ${total===1?'respuesta de IA hoy':'respuestas de IA hoy'}</strong>
    <small>WhatsApp · ${count(whatsapp)} &nbsp; Chat web · ${count(web)}</small></span>
    <span>Ver consumo</span>${icon('chevron')}</a>${month?localLink('/assistant/usage','Este mes · '+count(month.tokens)+' tokens · '+usd(month.cost)+' · Consumo y límites','btn secondary'):''}`;
}

function channel(name,key,n,total){
  return `<div class="ai-count" data-channel="${key}"><dt>${name}</dt><dd>${count(n)}</dd>
    <dd aria-hidden="true"><meter min="0" max="${total||1}" value="${n}"></meter></dd></div>`;
}
function trend(usage,period){
  if(period.length===1||!period.total)return '';
  // The tabular detail below remains available to keyboard and screen
  // reader users. Never infer usage before recording began.
  const days=usage.days.slice(0,period.length).reverse();
  const active=days.filter(d=>d.whatsapp+d.web>0).length;
  const peak=Math.max(...days.map(d=>d.whatsapp+d.web));
  const latest=days.findLastIndex(d=>d.whatsapp+d.web===peak);
  const focus=days[latest];
  const columns=days.map(({day,whatsapp,web},i)=>{
    const green=Math.round(64*whatsapp/peak),height=Math.round(64*(whatsapp+web)/peak);
    return `<g transform="translate(${i*12} 0)" data-date="${esc(readableDay(day))}" data-phone="${whatsapp}" data-site="${web}"${i===latest?' data-selected':''}>
      <rect class="usage-track" x="1" y="2" width="10" height="70" rx="2"/>
      <rect class="usage-phone" x="2" y="${69-green}" width="8" height="${green}"/>
      <rect class="usage-site" x="2" y="${69-height}" width="8" height="${height-green}"/>
    </g>`;
  }).join('');
  const fmt=d=>d.day.slice(5).split('-').reverse().join('/');
  return `<figure class="ai-trend">
    <figcaption>Actividad diaria <small>${active===1?'1 día con respuestas':active+' días con respuestas'}</small></figcaption>
    <div class="usage-chart">
      <svg aria-hidden="true" focusable="false" viewBox="0 0 ${days.length*12} 74" preserveAspectRatio="none">${columns}</svg>
      <input type="range" aria-label="Consultar respuestas por día" min="0" max="${days.length-1}" value="${latest}" step="1" hidden>
    </div>
    <div class="usage-axis" aria-hidden="true"><span>${fmt(days[0])}</span><span>Hoy</span></div>
    <div class="usage-daily">
      <button hidden type="button" aria-label="Día anterior" data-step="-1">${icon('chevron')}</button>
      <div class="usage-readout" aria-live="polite" aria-atomic="true">
        <strong>${esc(readableDay(focus.day).replace(/ \d{4}$/,''))} · ${count(peak)} ${peak===1?'respuesta':'respuestas'}</strong>
        <div><span>WhatsApp <b>${count(focus.whatsapp)}</b></span><span>Chat web <b>${count(focus.web)}</b></span></div>
      </div>
      <button hidden type="button" aria-label="Día siguiente" data-step="1">${icon('chevron')}</button>
    </div>
  </figure>`;
}

function period(usage,p){
  const start=usage.days[p.length-1].day;
  const days=usage.days.slice(0,p.length).filter(d=>d.whatsapp||d.web);
  const detail=days.length&&p.length>1?disclosure('Ver días con actividad',
    '<table><caption class="sr-only">Respuestas por día</caption><thead><tr><th scope="col">Fecha</th><th scope="col">WhatsApp</th><th scope="col">Web</th></tr></thead><tbody>'+
    days.map(d=>`<tr><th scope="row"><time datetime="${d.day}">${esc(readableDay(d.day))}</time></th><td>${count(d.whatsapp)}</td><td>${count(d.web)}</td></tr>`).join('')+
    '</tbody></table>'):'';
  const caption=p.length===1?readableDay(usage.today):readableDay(start)+' – '+readableDay(usage.today);
  return `<section class="ai-period" id="usage-${p.length}" aria-label="${label[p.length]}">
    <p class="ai-range">${esc(caption)}</p>
    <h2><strong>${count(p.total)}</strong> ${p.total===1?'respuesta de IA':'respuestas de IA'}</h2>
    <dl>${channel('WhatsApp','whatsapp',p.whatsapp,p.total)}${channel('Chat web','web',p.web,p.total)}</dl>
    ${p.total?'':'<p class="ai-empty">Todavía no se han registrado respuestas en este período.</p>'}
    ${trend(usage,p)}${detail}</section>`;
}

function dashboard(usage){
  const controls=usage.periods.map(p=>`<label><input type="radio" name="usage" value="${p.length}" aria-controls="usage-${p.length}"${p.length===30?' checked':''}><span>${label[p.length]}</span></label>`).join('');
  return `<article class="rate-card ai-report"><div class="rate-inside">
    <p class="ai-usage-note">${icon('metrics')}<span>Respuestas entregadas · La IA se mide por separado</span></p>
    <div class="rate-switch" role="radiogroup" aria-label="Período de consumo">${controls}</div>
    ${usage.periods.map(p=>period(usage,p)).join('')}
    ${disclosure('Cómo se cuentan las respuestas',
      '<p>WhatsApp cuenta una respuesta cuando Meta confirma que se entregó o se leyó. El chat web la cuenta cuando se publica en la conversación. Cada respuesta se registra una vez.</p>'+
      '<p>Se excluyen los mensajes de clientes, las pruebas, las respuestas del equipo, las derivaciones y los recordatorios. Los reintentos no se suman.</p>'+
      '<p>Se muestran registros desde Lúmina 10.0, con la fecha de confirmación en Ecuador continental. No se reconstruye el historial anterior.</p>')}
  </div></article>`;
}

export function assistantPlanPage(actor,company,plan,usage,history,notice,error){
  const {agreement,scheduled}=plan;
  const title=plan.label||'Comisión promocional';
  const text=plan.summary||'$5 al mes por negocio más consumo real desde la contratación. Tú eliges el límite de consumo.';
  const link=plan.paused?'/services/manage/ai':plan.prepared?'/assistant':'/assistant?offer=AI';
  const renew=agreement&&!agreement.stops_before?
    localLink('/services/manage/ai',scheduled?'Cancelar continuidad':'Detener renovación','ai-web-access'):'';
  const channels=row=>!row.channels?assistantOffer(row.offer).label:row.channels.includes(',')?'WhatsApp y chat web':
    row.channels==='AI_WEB'?'Chat web':'WhatsApp';
  const signed=history.map(row=>disclosure(channels(row)+' · '+(row.channels?'Comisión promocional de ':'')+money(row.rate_minor)+' · '+readableDay(row.starts_on),
    '<p>'+esc(row.terms)+'</p>'+(row.additional?'<p>'+esc(row.additional)+'</p>':'')+(row.stops_before?'<p>'+esc(row.stops_before===row.starts_on?'Cancelado antes del inicio.':
      'Último día de servicio · '+readableDay(through(row.stops_before)))+'</p>':'')+
    '<p>'+esc('Cargos registrados · '+row.issued+(row.pending?' · Pendientes de envío · '+money(row.pending):''))+'</p>')).join('');
  const sectionAssets=usage.periods.some(p=>p.total>0)?
    '<link rel="stylesheet" href="/assets/assistant-usage.css"><script defer src="/assets/assistant-usage.js"></script>':'';
  return {title:'Consumo de Lúmina IA',sectionAssets,omitCourtesy:true,walletStatusBelow:true,notice,
    body:`<section class="rate-ui rate-review ai-membership">${localLink('/plans#plan-assistant','← Paquetes y servicios')}${plan.prepared&&!plan.paused?localLink('/assistant/usage','Consumo y límites','btn secondary'):''}
    ${error?'<p class="notice" role="alert">'+esc(error)+'</p>':''}
    <div class="rate-grid">${dashboard(usage)}
    <article class="rate-card ai-conditions"><div class="rate-inside">
    <div class="rate-heading"><span class="rate-mark" data-mark="AI">${icon('chat')}</span><h2>${esc(title)}</h2></div>
    <p>${esc(text)}</p>
    ${localLink(link,plan.paused?'Revisar la pausa de IA':plan.prepared?'Abrir Lúmina IA':'Preparar mi ficha','rate-cta')}
    ${!plan.paused&&(plan.approved||plan.prior)?localLink('/assistant/web','Abrir chat web','ai-web-access'):''}
    ${renew}</div></article></div>
    ${signed?card('Condiciones aceptadas',signed):''}</section>`};
}

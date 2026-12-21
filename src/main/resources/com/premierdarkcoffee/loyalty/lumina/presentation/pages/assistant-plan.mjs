import {assistantOffer,money,readableDay,through} from '../../memberships/rates.mjs';
import {button,card,check,esc,form,hidden,localLink,disclosure} from './components.mjs';
import {icon} from './icons.mjs';

export const planLink=(label='Ver mi plan de IA')=>localLink('/plans/assistant',label);
export function assistantConsent(quote){
  const detail=(label,day,prefix='')=>'<div><dt>'+label+'</dt><dd>'+prefix+'<time datetime="'+esc(day)+'">'+esc(readableDay(day))+'</time></dd></div>';
  return hidden('plan_key',quote.key)+hidden('fingerprint',quote.fingerprint)+
    '<div class="ai-terms">'+(quote.transition?'<p class="ai-transition">'+esc(quote.transition)+'</p>':'')+
    (quote.initial?'<p class="ai-free-title"><strong>Primer mes gratis</strong> · Hoy pagas $0</p>':'')+
    '<dl>'+(quote.trial?detail('Gratis hasta',quote.trial):'')+detail(quote.initial?'Inicio automático del plan de pago':'Inicio del plan',quote.start,quote.initial?esc(quote.offer.price)+' al mes · ':'')+
    detail('Primer cargo',quote.cut,esc(quote.offer.price)+' · ')+'</dl>'+
    '<p>'+esc(quote.renewal)+'</p>'+
    '<a href="/terms#assistant-plan" target="_blank" rel="noopener noreferrer">Leer los términos de uso y cobro</a>'+
    check('consent',quote.consent,false,true)+'</div>';
}
export function assistantRecord(plan){
  if(!plan?.tracked)return '';
  return card('Lúmina IA','<p><strong>'+esc(plan.label)+'</strong></p><p>'+esc(plan.summary)+'</p>'+planLink());
}
export function assistantPlanPage(actor,company,plan,quote,history,notice,error){
  const {agreement,available,free,scheduled,cut,prior}=plan;
  const basic=assistantOffer('AI'),bundle=assistantOffer('AI_WEB');
  const title=plan.label||'Primer mes gratis';
  const text=plan.summary||'Tu prueba de WhatsApp empieza al activar las respuestas por primera vez. Preparar tu ficha no genera cargos.';
  const link=plan.prepared?'/assistant':'/assistant?offer=AI';
  const stop=scheduled?agreement.starts_on:cut;
  const renew=agreement&&!agreement.stops_before?disclosure(scheduled?'Cancelar continuidad':'Detener renovación',
    form('/plans/assistant/stop',actor,hidden('plan_key',agreement.id)+hidden('end',stop)+
      '<p>'+esc(scheduled?'Tu prueba termina el '+readableDay(through(stop))+'. No se generarán cargos.':
        'El último día de servicio será el '+readableDay(through(stop))+'. El '+readableDay(stop)+' se registrará el último cargo de '+money(agreement.rate_minor)+'.')+'</p>'+
      check('confirm',scheduled?'Quiero cancelar el plan antes de que empiece.':'Quiero terminar al cierre de este período.',false,true)+
      button('Confirmar','secondary'),'rate-confirm')):'';
  const signed=history.map(row=>disclosure(assistantOffer(row.offer).label+' · '+money(row.rate_minor)+' · '+readableDay(row.starts_on),
    '<p>'+esc(row.terms)+'</p>'+(row.stops_before?'<p>'+esc(row.stops_before===row.starts_on?'Cancelado antes del inicio.':
      'Último día de servicio · '+readableDay(through(row.stops_before)))+'</p>':'')+
    '<p>'+esc('Cargos registrados · '+row.issued+(row.pending?' · Pendientes de envío · '+money(row.pending):''))+'</p>')).join('');
  const next=quote?form('/plans/assistant',actor,assistantConsent(quote)+button(free?'Continuar después de la prueba':'Confirmar plan de WhatsApp','rate-cta'),'rate-confirm'):
    '<p>'+esc(available?'Al aceptar la prueba, el plan de '+basic.price+' al mes se activa automáticamente cuando termina el mes gratis. Puedes cancelar la continuidad antes, sin cargo.':
      agreement?'Puedes gestionar las respuestas y la conexión sin modificar las condiciones que aceptaste.':
      prior?'Tus canales conservan su configuración.':'Conecta tu número antes de elegir el plan de WhatsApp.')+'</p>';
  const offer=agreement?assistantOffer(agreement.offer):basic;
  return {title:'Mi plan de Lúmina IA',omitCourtesy:true,walletStatusBelow:true,notice,
    body:`<section class="rate-ui rate-review ai-membership">${localLink('/plans#plan-assistant','← Paquetes y servicios')}
    ${error?'<p class="notice" role="alert">'+esc(error)+'</p>':''}
    <div class="rate-grid"><article class="rate-card"><div class="rate-inside">
    <div class="rate-heading"><span class="rate-mark" data-mark="AI">${icon('chat')}</span><h2>${esc(title)}</h2></div>
    <p>${esc(text)}</p>
    ${available||free?'<div class="rate-fig"><strong>$0</strong><span>durante la prueba de WhatsApp</span></div>':''}
    ${localLink(link,plan.prepared?'Abrir Lúmina IA':'Preparar mi ficha','rate-cta')}
    ${scheduled?'<p>Si cancelas la continuidad antes del '+esc(readableDay(agreement.starts_on))+', mantienes el mes gratis y pagas $0.</p>':''}
    ${renew}
    </div></article>
    <article class="rate-card"><div class="rate-inside"><h2>${quote?(free?'Después del mes gratis':'Reactivar el plan'):esc(company.name)}</h2>
    ${prior?'':`<div class="rate-fig"><strong>${esc(agreement?money(agreement.rate_minor):basic.price)}</strong><span>/ mes · ${esc(offer.label)}</span></div>`}
    ${next}
    ${agreement&&!scheduled||prior?'':'<div class="rate-note"><b>WhatsApp + chat web · '+bundle.price+' al mes en total</b><span>Incluye el chat en tu sitio actual. '+localLink('/assistant?offer=AI_WEB','Ver combo')+'</span></div>'}
    </div></article></div>
    ${signed?card('Condiciones aceptadas',signed):''}</section>`};
}

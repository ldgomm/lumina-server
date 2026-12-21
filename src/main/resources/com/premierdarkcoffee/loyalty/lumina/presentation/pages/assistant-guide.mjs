import {esc} from './components.mjs';
import {icon} from './icons.mjs';

// Only for an approved owner. The route has applied each channel's terms.
// This is a view of saved settings, never a test message or a slot promise.
export function channelGuide({profile:p,platform,web,bookings,google,teamTimer,ready,stale}){
  const site=web.enabled&&platform.aiReady&&p.offering?.trim();
  const attention=(p.connected&&p.enabled_since!==null&&!ready)||(web.enabled&&!site);
  const headline=attention?'Revisar conexión':ready&&site?'WhatsApp y chat web activos':
    ready?'WhatsApp activo':site?'Chat web activo':p.connected?'Respuestas apagadas':'Ficha aprobada';
  const phone=!platform.metaReady?'Lúmina debe completar la conexión con Meta.':
    !p.connected?(p.phone_id?'Termina de verificar tu línea.':'Conecta el número de tu negocio.'):
    !p.offering?.trim()?'Completa los productos o servicios de tu ficha.':
    !platform.aiReady?'Lúmina debe revisar la conexión de IA.':
    !ready?'Activa las respuestas cuando estés listo.':
    teamTimer.minutes?'Tras responder el equipo, la IA vuelve después de '+teamTimer.minutes+' min sin actividad.':
    'Tras atender, pulsa «Reactivar IA» en Atención personal.';
  const website=site?'Activo. Comprueba el chat en tu página.':web.enabled?'Revisa la conexión antes de atender.':
    web.version?'En pausa. Puedes reactivarlo por separado.':'Elige la dirección de tu página y copia el código del chat.';
  const auto=bookings.some(r=>r.mode==='auto'),review=bookings.some(r=>r.mode==='review');
  const booking=!bookings.length?'Define los horarios y cupos que acepta tu negocio.':
    !auto&&!review?bookings.some(r=>r.mode==='manual')?'Solo el equipo registra reservas.':'Todos los servicios están en pausa.':
    !ready?'Activa WhatsApp para recibir solicitudes.':
    stale?'Falta actualizar Google antes de ofrecer horas.':
    auto&&review?'Según el servicio, la reserva es automática o requiere tu aprobación.':
    review?'Tu equipo debe aprobar cada solicitud.':'Automáticas cuando el cliente confirma y hay cupo.';
  const calendar=!google.connected?'Opcional. Vincula Google para guardar las reservas confirmadas.':
    google.error||stale?'Revisa la sincronización con Google.':
    google.busy?'Revisa las reservas que coinciden con un bloqueo.':
    google.pending?'Hay cambios por enviar a Google.':
    !bookings.length?'Vinculado. Aún faltan los horarios del negocio.':'Al día. Los eventos se crean al confirmar la reserva.';
  function item(href,symbol,title,body,active){
    return '<a href="'+href+'"'+(active?' data-ready':'')+'>'+icon(symbol)+
      '<span><strong>'+title+'</strong><small>'+esc(body)+'</small></span>'+icon('chevron')+'</a>';
  }
  return '<details class="ai-guide"><summary'+(!attention&&(ready||site)?' data-ready':'')+'>'+icon(attention?'controls':ready||site?'check':'grid')+
    '<strong>'+headline+'</strong><span class="ai-see">Ver estado</span><span class="ai-hide">Cerrar</span>'+icon('chevron')+'</summary>'+
    '<nav aria-label="Estado y configuración de Lúmina IA">'+
    item(ready&&teamTimer.minutes?'#whatsapp-return':ready?'#atencion-personal':'#whatsapp-line','chat','WhatsApp',phone,ready)+
    item('/assistant/web','web','Chat web',website,site)+
    item(!bookings.length||!auto&&!review?'/bookings?tab=settings':stale?'/bookings?tab=google':!ready?'#whatsapp-line':'#reservas',
      'calendar','Reservas por WhatsApp',booking,(auto||review)&&ready&&!stale)+
    item('/bookings?tab=google','googleCalendar','Google Calendar',calendar,google.connected&&!google.error&&!stale&&!google.busy&&!google.pending)+
    '</nav></details>';
}

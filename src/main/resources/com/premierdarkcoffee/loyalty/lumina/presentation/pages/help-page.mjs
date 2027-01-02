import {card,esc} from './components.mjs';
import {icon} from './icons.mjs';
import {portalVersion} from '../../shared/domain.mjs';

const areaNames={assistant:'Lúmina IA',bookings:'Agenda',wallet:'Wallet',requests:'Solicitudes',content:'Contenido',
  services:'Mis servicios',workspace:'Navegación y ayuda',platform:'Plataforma'};
const notes={
  '12.1.5':[
    ['Lúmina IA · Memoria','El asistente recuerda el nombre y los gustos que el cliente comparte en WhatsApp. En la web el visitante decide si quiere que lo recuerden en ese dispositivo. Puede corregir sus preferencias o pedir que se olviden.'],
    ['Conversaciones · WhatsApp y web','El asistente conserva más intercambios, distingue las correcciones de las consultas y puede retomar el tema después de una interrupción. Un saludo también pasa por la IA.'],
    ['Consumo · Negocio y Administración','En el consumo del chat puedes revisar cuántas respuestas se descartaron y cuántas llamadas correspondieron a reintentos.']
  ],
  '12.1.4':[
    ['Lúmina IA · Conversaciones','Un saludo después de una hora de inactividad abre una nueva conversación. Al pedir más información, el asistente continúa con el tema que estaban tratando.'],
    ['Agenda · WhatsApp','Puedes saludar o hacer otra consulta durante una reserva sin repetir el formulario. Para seguir, envía el dato pendiente.'],
    ['Consumo de IA · Negocio y Administración','Consulta los consumos por día UTC y los tokens de entrada sin caché. Revisa la tarifa de Lúmina al contratar. Los acuerdos vigentes conservan su tarifa hasta que su dueño acepte un cambio.']
  ],
  '12.1.3':[
    ['Lúmina IA · Consumo','Consulta los tokens y el importe por chat, canal y día. Elige tu límite mensual o pausa la IA en una conversación o en todo el negocio.'],
    ['Agenda · WhatsApp','Las reservas recuperan los datos que el cliente ya indicó y permiten corregir el motivo sin perder los adicionales. El cliente recibe solo el resumen de su reserva.'],
    ['Administración · Consumo','Revisa el consumo del mes y el desglose de cada negocio. Las nuevas altas requieren aceptar la comisión promocional y el consumo.']
  ],
  '12.1.2':[
    ['Lúmina IA · Editar ficha','Prueba una conversación completa con el borrador. Puedes alternar entre WhatsApp y chat web, continuar cada conversación o empezar otra.'],
    ['Agenda · WhatsApp','Antes de confirmar una reserva puedes corregir datos, preguntar por las opciones y añadir indicaciones. Revisa los cambios en el resumen antes de confirmar.']
  ],
  '12.1.1':[
    ['Lúmina IA · WhatsApp y chat web','Tus clientes pueden consultar precios con sus propias palabras. Lúmina usa la conversación para reconocer el producto, la presentación o el servicio.'],
    ['Atención del equipo','Cuando falta un precio, Lúmina ofrece consultarlo. El cliente puede aceptar, rechazar o seguir preguntando sin escribir comandos.'],
    ['Agenda · Reservas','Responder a una pregunta sobre el catálogo o la atención del equipo deja la reserva sin confirmar.']
  ],
  '12.1.0':[
    ['Lúmina IA · Catálogo','Al pedir una recomendación por WhatsApp o en la web, verás opciones con sus precios publicados.'],
    ['Agenda · Reservas','Puedes preguntar por opciones mientras completas el motivo de una reserva. Escribe «Retomar» para volver al paso pendiente.'],
    ['Ayuda · Novedades','El número de versión cambia con cada actualización. Puedes volver aquí desde el menú lateral.']
  ]
};
function updates(){
  const changes=notes[portalVersion];
  const areas=(process.env.LUMINA_UPDATED_AREAS||'platform').split(',').filter(key=>Object.hasOwn(areaNames,key));
  const detail=changes?'<ul>'+changes.map(([title,description])=>'<li><strong>'+esc(title)+'</strong>'+esc(description)+'</li>').join('')+'</ul>':
    '<p>Áreas actualizadas</p><ul>'+areas.map(key=>'<li>'+esc(areaNames[key])+'</li>').join('')+'</ul>';
  return '<section class="release-notes" id="updates" aria-labelledby="release-title" tabindex="-1">'+
    '<header><h2 id="release-title">Novedades</h2><span>Versión '+esc(portalVersion)+'</span></header>'+detail+'</section>';
}

// Reuse the current task catalogue, including its role and lifecycle checks.
// This screen never requests a Wallet operation or a provider refresh.
export function helpPage(actor,catalog,provider) {
  const tasks=new Map(catalog.tasks.map(t=>[t.key,t]));
  const owner=actor.kind==='OWNER',agency=actor.kind==='AGENCY';
  const rows=[];
  function guide(title,steps,first,...more){
    const target=tasks.get(first);
    if(!target)return;
    const links=[first,...more].map(key=>tasks.get(key)).filter(Boolean);
    rows.push('<details class="help-topic" name="guide" data-help-terms="'+esc(target.terms)+'"><summary>'+
      '<span class="help-mark">'+icon(target.mark)+'</span><span>'+esc(title)+'</span>'+icon('chevron')+'</summary>'+
      '<div><ol>'+steps.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ol><div class="help-links">'+
      links.map(t=>'<a href="'+esc(t.href)+'">'+esc(t.title)+icon('arrow')+'</a>').join('')+'</div></div></details>');
  }
  if(agency) {
    guide('¿Cómo reviso una ficha de Lúmina IA?',[
      'En Solicitudes elige IA y abre la conversación del negocio.',
      'Revisa la ficha enviada. Apruébala o explica qué falta corregir.',
      'El dueño autoriza su línea y activa las respuestas. Puedes revisar el estado desde Lúmina IA.'
    ],'inbox','assistant');
    guide('¿Qué hago si faltan eventos en Google?',[
      'Comprueba que la conexión con Google esté disponible para los negocios.',
      'Pide al dueño que verifique su calendario en Agenda y consulte el código de la reserva. Una solicitud pendiente todavía espera aprobación.'
    ],'google-settings');
    guide('¿Dónde reviso el trabajo de un negocio?',[
      'Localiza su ficha y revisa el estado del negocio y de sus servicios.',
      'Abre Producción para consultar las entregas o la agenda para ver grabaciones pendientes.'
    ],'clients','work','agenda');
    guide('¿Cómo distingo un cobro de una previsión?',[
      'Busca el saldo y los pagos registrados en Cobros de Wallet.',
      'Consulta el próximo corte para ver la previsión por sucursal. El importe puede cambiar antes del corte.'
    ],'collect','cut');
  }else if(actor.businessBlocked){
    guide('¿Por qué no puedo trabajar en mi negocio?',[
      'Revisa el motivo y el estado de tus servicios. Las operaciones quedan en pausa mientras dure el bloqueo.',
      owner?'Consulta los acuerdos y pagos vigentes. Si necesitas ayuda, contacta a soporte.':'Habla con el dueño del negocio para revisar tu acceso.'
    ],'services','payments');
  }else{
    if(owner) {
      if(tasks.has('assistant-return'))guide('¿Cuándo vuelve la IA a WhatsApp?',[
        'Configura la espera de la primera respuesta del equipo (5 min) y la de atención humana activa (30 min).',
        'Elige los minutos o «Manual». Revisa la hora del ejemplo y guarda los cambios.',
        'Cada respuesta del equipo reinicia el segundo plazo. Si el cliente escribe, solo el primer mensaje pendiente inicia una nueva espera.'
      ],'assistant-return','assistant');
      else guide('¿Cómo activo WhatsApp?',[
        'Prepara la ficha de tu negocio y envíala a revisión desde Lúmina IA.',
        'Con la ficha aprobada, vincula tu línea en Meta. Revisa las condiciones y activa las respuestas cuando estés listo.'
      ],tasks.has('assistant')?'assistant':'services','assistant-plan');
      guide('¿Cómo recibo reservas por WhatsApp?',[
        'Define qué ofreces, en qué horarios y cuántos cupos puedes atender a la vez.',
        'Con «Automática por WhatsApp», una reserva completa se confirma si hay cupo. Si eliges «Con mi aprobación», decides tú.',
        tasks.has('booking-test')?'Simula una reserva con el horario guardado. La prueba no envía mensajes ni ocupa cupos.':'Guarda el servicio y comprueba que las respuestas de WhatsApp estén activas.'
      ],'hours','booking-test','bookings');
      guide('¿Mi reserva llegó a Google Calendar?',[
        'Comprueba que el calendario del negocio esté vinculado en Agenda.',
        'Si Google pide renovar la autorización, usa la cuenta con la que creaste el calendario. Lúmina volverá a enviar los cambios pendientes.',
        'Puedes añadir un motivo al reservar. En WhatsApp, escribe «Detalle» seguido de tu indicación antes de confirmar.',
        'Las reservas confirmadas se envían automáticamente. Si requieren tu aprobación, primero revisa la solicitud.',
        tasks.has('calendar-check')?'Usa el código en «Comprobar un evento». Si el envío sigue pendiente, vuelve a consultar antes de crear otro evento.':'Configura tus horarios y cupos para empezar a recibir reservas.'
      ],tasks.has('calendar-check')?'calendar-check':'calendar-sync',tasks.has('calendar-check')?'bookings':'hours');
      guide('¿Cómo pongo el chat en mi página?',[
        'Con la ficha aprobada, guarda el dominio exacto de tu sitio. Si eliges «Chat + WhatsApp», el número de tu línea será público.',
        'Copia el código en tu sitio y abre la página publicada. Envía una consulta de prueba desde allí.',
        'Comprueba la recepción en Lúmina. Si cambias de dominio o vuelves a activar el chat, revisa el código vigente.'
      ],'assistant-web');
      guide('¿Cómo se cuentan las respuestas de la IA?',[
        'Elige 7 o 30 días y revisa el detalle por canal. En WhatsApp cuentan las respuestas entregadas o leídas. En la web cuentan las que aparecen en el chat.',
        'En Consumo y límites, revisa los tokens y el audio, incluidas las pruebas. En nuevas altas se aplica una comisión promocional de $5 al mes más consumo real.'
      ],'assistant-plan');
      guide('¿Cómo cancelo un servicio?',[
        'En Mis servicios, busca el servicio y pulsa «Cancelar renovación». Revisa el último día de uso y los importes antes de confirmar.',
        'Mantienes el acceso hasta el final del período contratado. Si cancelas la continuidad de Wallet durante el mes gratis, el plan de pago no empieza.',
        'Sin período contratado, «Desactivar» pausa el acceso al confirmar. Los pedidos ya aceptados se conservan.'
      ],'end-service','payments');
      guide('¿Cómo vuelvo a abrir Lúmina IA?',[
        'Reabre el servicio para recuperar el acceso a la ficha. La prueba sigue su calendario original.',
        'Activa por separado WhatsApp y el chat web. Las respuestas anteriores no se vuelven a enviar.'
      ],'reopen-ai','assistant-plan');
      guide('¿Cómo reviso el plan de Wallet?',[
        'Consulta las fechas, las sucursales y el importe del plan en tu suscripción.',
        'En una prueba con renovación automática, el plan elegido empieza al terminar el mes gratis. Revisa la fecha límite si prefieres cancelar.',
        'Comprueba los cargos registrados y los pagos por separado.'
      ],'subscription','payments');
      guide('¿Cómo combino servicios?',[
        'Agrega tus servicios y abre «Comparar mensual y anual». Revisa el primer pago y la renovación de cada opción.',
        'Los trabajos de pago único se suman aparte. Cambiar de frecuencia en el cálculo no confirma el pedido.',
        'Antes de confirmar, revisa qué incluye el combo y qué trabajos requieren una cotización.'
      ],'combos');
    }else{
      guide('¿Dónde consulto las próximas reservas?',[
        'Abre Agenda y elige el día y el servicio que quieres revisar.',
        'Comprueba si la cita está confirmada o espera aprobación antes de ofrecer el horario.'
      ],'bookings');
      guide('¿Dónde veo los mensajes?',[
        'Elige la conversación del canal en que escribió el cliente. WhatsApp y el sitio web mantienen historiales separados.',
        'Revisa el último mensaje antes de responder. Si falta una opción, consulta tus permisos con el dueño.'
      ],tasks.has('assistant')?'assistant':'assistant-web');
      guide('¿Cómo evito repetir una operación de Caja?',[
        'Verifica la sucursal, el cliente y la operación antes de confirmar.',
        'Si se interrumpe la conexión, revisa el movimiento con el responsable antes de volver a intentarlo.'
      ],'counter');
    }
    guide('¿Qué chats de WhatsApp necesitan atención manual?',[
      'En «Equipo» elige «Con reloj» para revisar los plazos. Al vencer la espera, el chat vuelve a la IA aunque nadie escriba.',
      'En «Manual» quedan los chats que no vuelven a la IA por el paso del tiempo. Usa «Pausar indefinidamente» para mantener un chat con tu equipo.',
      'La IA atiende los mensajes pendientes, incluidos los audios y fotos autorizados. Si no hay ninguno, vuelve en silencio. Si hay un envío por verificar, comprueba en WhatsApp si llegó antes de responder.'
    ],'whatsapp-team','assistant-return');
    if(owner)guide('¿Qué datos debo poner en mi ficha de IA?',[
      'Abre «¿Qué escribo en mi ficha?» y elige un ejemplo. Los ejemplos nunca se copian a tu borrador.',
      'Escribe tus productos o servicios. Con «Añadir y seguir» puedes cargar varios precios con la misma moneda y unidad.',
      'Abre «Revisar antes de enviar» y comprueba los cambios. El borrador es privado hasta que lo envíes a Admin.'
    ],'assistant-sheet');
    guide('¿Por qué no aparece una hora libre?',[
      'Elige el servicio y la fecha. Escribe la hora que te pidió el cliente y pulsa «Consultar cupos». Para una estancia, indica cuántas noches necesita.',
      'Comprueba si el turno cabe completo, si hay cupo o si un bloqueo impide reservar. Si hay otra hora libre ese día, puedes saltar a la más cercana.',
      'La consulta no aparta cupos. Al reservar se comprueba de nuevo la disponibilidad.'
    ],'booking-availability','hours');
    guide('¿Cómo encuentro una reserva de un cliente?',[
      'Escribe una parte del nombre o pega el código de diez caracteres en «Buscar en Agenda».',
      'Elige si quieres buscar por nombre entre las próximas reservas o las de los últimos 90 días. El código busca en cualquier fecha.',
      'Abre el resultado para ver la reserva en su día. En WhatsApp también puedes consultar las reservas de la conversación.'
    ],'booking-find','bookings');
    guide('¿Dónde encuentro una solicitud?',[
      'Busca por nombre o filtra por servicio. Revisa quién tiene el siguiente paso.',
      'Si la archivaste, abre Archivadas. Para recuperar una conversación de «Eliminadas», pulsa Restaurar.'
    ],'requests');
  }
  guide('¿Cómo personalizo mi espacio?',[
    'En Apariencia puedes elegir el color y el material. Usa Sólido si prefieres menos transparencias.',
    actor.businessBlocked?'Consulta tus datos y opciones de acceso en Mi cuenta.':'Abre Buscar tareas, escribe lo que quieres hacer y fija tus tareas frecuentes en el inicio.'
  ],'profile');
  const filter='<div class="help-filter" data-guide-filter role="search" aria-label="Preguntas de Ayuda" hidden>'+
    '<div>'+icon('search')+'<input type="search" autocomplete="off" spellcheck="false" maxlength="100" enterkeyhint="search" '+
    'aria-label="Buscar en las guías" aria-controls="help-results" placeholder="Buscar en las guías">'+
    '<button type="button" hidden>Limpiar</button></div><p role="status" aria-atomic="true"></p></div>';
  const tools='<nav class="help-tools" aria-label="Accesos de ayuda">'+
    '<a href="/actions#task-query">'+icon('search')+'Buscar tareas</a>'+
    '<a href="#support">'+icon('chat')+'Soporte</a></nav>';
  const support=card('Soporte prioritario de Wallet',
    '<p>Indica el negocio, la sucursal y qué operación necesitas resolver. Damos prioridad a incidencias que impiden registrar compras o canjear.</p>'+
    (provider?'<div class="actions"><a class="btn" href="mailto:'+esc(provider.email)+'?subject=Soporte%20Wallet">'+esc(provider.email)+'</a>'+
      '<a class="btn secondary" href="tel:'+esc(provider.phone.replace(/[^+0-9]/g,''))+'">'+esc(provider.phone)+'</a></div>':
      '<p>El contacto de Lúmina está pendiente de configuración.</p>')+
    '<p class="muted">No compartas contraseñas ni datos completos de clientes.</p>');
  return {title:'Ayuda de Lúmina',omitCourtesy:true,sectionAssets:'<link rel="stylesheet" href="/assets/help.css"><script type="module" src="/assets/help-search.mjs"></script>',
    body:'<div class="help-hub"><section class="help-guide" aria-labelledby="help-title"><header><h2 id="help-title">¿Qué quieres resolver?</h2>'+
      tools+'</header>'+filter+'<div id="help-results">'+rows.join('')+'</div></section><div class="help-aside">'+updates()+'<div id="support" tabindex="-1">'+support+'</div></div></div>'};
}

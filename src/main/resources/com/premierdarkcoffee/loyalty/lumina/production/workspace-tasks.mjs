import { can } from '../access/accounts.mjs';
import { areas, requireThat } from '../shared/domain.mjs';
import {servicePaused} from '../businesses/service-pause-state.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { webSite } from '../assistant/web.mjs';
import { walletSections } from '../wallet/access-policy.mjs';

export const taskGroups = {
  wallet:'Wallet', studio:'Contenido', services:'Servicios', account:'Cargos y pagos', agency:'Agencia'
};

const walletTools = [
  ['customers','Buscar un cliente','Consulta su tarjeta, saldo e historial.','clients','persona cédula cedula clientes puntos contacto'],
  ['programs','Gestionar promociones','Configura cómo acumulan puntos, sellos o saldo.','social','crear editar promoción promociones sellos cafés cashback visitas'],
  ['rewards','Ver premios','Consulta las metas y recompensas de tus promociones.','check','premios recompensas canjes metas'],
  ['design','Diseñar la tarjeta','Personaliza sellos y puntos por separado y prueba qué diseño verá cada cliente.','wallet','modelo barra sellos puntos personalizar colores apple google alternancia comparar promociones'],
  ['radar','Ver quién puede volver','Encuentra a clientes cerca de un premio o sin visitas recientes.','clients','radar regreso inactivos recuperar clientes'],
  ['events','Gestionar eventos y cumpleaños','Prepara los mensajes para las tarjetas de tus clientes.','calendar','cumpleaños fechas felicitar aniversario'],
  ['walletHealth','Consultar el estado de las tarjetas','Revisa el estado de las actualizaciones de Wallet.','wallet','estado apple google instaladas actualizaciones salud'],
  ['qr','Ver el QR de registro','Abre el código con el que se registran tus clientes.','qr','escanear registrar inscripción afiliar tarjeta imprimir']
];

export function workspaceTasks(db,actor,{cash=null,wallet=null}={}) {
  const tasks=[];
  function add(key,group,title,detail,mark,href,terms='') {
    tasks.push({key,group,title,detail,mark,href,terms});
  }
  if(actor.kind==='AGENCY') {
    add('clients','agency','Buscar un negocio','Abre su ficha, sus servicios y su equipo.','clients','/businesses','clientes locales tienda empresa verificar');
    add('inbox','agency','Responder solicitudes','Abre la bandeja de los negocios por servicio.','conversation','/requests','pendientes fichas aprobaciones');
    add('assistant','agency','Abrir Lúmina IA','Consulta líneas, mensajes y temporizadores por negocio.','conversation','/admin/assistant','whatsapp chat conversaciones números equipo asistente inteligencia artificial');
    add('work','agency','Revisar producción','Sigue los trabajos por negocio y etapa.','social','/production','videos piezas contenido proyectos solicitudes');
    add('agenda','agency','Ver la agenda de grabaciones','Consulta las visitas programadas de la agencia.','calendar','/agency-calendar','calendario rodajes fechas');
    add('google-settings','agency','Configurar Google Calendar','Revisa la configuración de la conexión para los negocios.','googleCalendar','/admin/agenda-google','reservas calendario sincronizar agenda');
    add('finance','agency','Finanzas','Compara ingresos, saldos y vencimientos.','metrics','/finance','cobros mes ingresos pagos csv exportar margen');
    add('collect','agency','Revisar cobros de Wallet','Consulta saldos y pagos pendientes por negocio.','plans','/businesses/wallet-collections','cobranza cobrar pago deuda transferencias');
    add('cut','agency','Prever el corte de Wallet','Revisa el próximo cobro por negocio y sucursal.','metrics','/businesses/wallet-outlook','facturar proyección sucursales cargos');
    add('follow','agency','Dar seguimiento a un negocio','Encuentra los negocios que necesitan acompañamiento.','check','/businesses/follow-up','acompañamiento primera compra activación');
    add('offers','agency','Administrar paquetes','Revisa las ofertas que pueden contratar los negocios.','plans','/plans','publicar precios planes catálogo');
  } else {
    const owner=actor.kind==='OWNER';
    if(!actor.businessBlocked) {
      if(owner || can(actor,'AI')){
        const profile=db.get("SELECT enabled_since,review_state,connected,coalesce(phone_id,'')<>'' AS has_phone,coalesce(offering,'')<>'' AS has_offering FROM assistant_profiles WHERE company_id=?",actor.company_id);
        const approved=profile?.review_state==='APPROVED'&&!!profile.has_offering;
        const onHold=owner&&profile&&servicePaused(db,actor.company_id,'AI');
        const plan=!owner&&profile?assistantPlan(db,actor.company_id):null;
        const hasWeb=approved&&(owner||webSite(db,actor.company_id,plan).enabled);
        const hasLine=profile&&profile.enabled_since!==null&&(!plan?.tracked||plan.whatsapp);
        if(onHold)add('reopen-ai','services','Revisar la pausa de Lúmina IA',
          'Reabre el servicio para volver a configurar las respuestas.','conversation','/services/manage/ai',
          'reanudar volver abrir whatsapp chat web ficha acceso activar inteligencia artificial');
        if(!onHold&&profile&&(owner||hasLine||hasWeb)){
          add('assistant','services','Abrir Lúmina IA',owner?'Revisa la ficha, WhatsApp y el chat web.':'Consulta las conversaciones del negocio.',
            'conversation','/assistant','whatsapp mensajes chat conversaciones asistente inteligencia artificial'+(owner?' configurar editar ficha precios':''));
        }
        if(!onHold&&approved&&profile.connected&&profile.has_phone&&hasLine){
          add('whatsapp-team','services','Ver chats de WhatsApp del equipo',
            'Distingue las conversaciones con reloj de las que requieren atención manual.',
            'conversation','/assistant/threads?status=team','ver mensajes cliente persona atender asesor pendientes con reloj manual bandeja whatsapp pausas');
        }
        if(!onHold&&(owner||hasWeb))add('assistant-web','services',hasWeb?'Abrir el chat web':'Preparar el chat web',
          owner?'Consulta el canal de tu página y los pasos para instalarlo.':'Consulta los mensajes de tu página.',
          'web',hasWeb?'/assistant/web':'/assistant?offer=AI_WEB',
          'lumina ia conversaciones mensajes sitio pagina web'+(owner?' combo whatsapp widget instalar codigo dominio integrar comprobar mensaje recibido sitio probar':''));
        add('bookings','services','Ver reservas y citas','Abre la agenda del negocio y revisa los turnos del día.',
          'calendar','/bookings','agendamiento reservar mesas noches calendario citas');
        const agenda=owner?db.get(`SELECT
            EXISTS(SELECT 1 FROM agenda_google WHERE company_id=? AND token IS NOT NULL) AS linked,
            EXISTS(SELECT 1 FROM agenda_resources WHERE company_id=?) AS configured,
            EXISTS(SELECT 1 FROM agenda_resources WHERE company_id=? AND mode IN ('auto','review')) AS accepts`,
            actor.company_id,actor.company_id,actor.company_id):
            db.get('SELECT EXISTS(SELECT 1 FROM agenda_resources WHERE company_id=?) AS configured',actor.company_id);
        if(agenda.configured){
          add('booking-find','services','Buscar una reserva','Encuentra la cita por nombre o referencia en tu Agenda.',
            'search','/bookings#agenda-find','reservas persona cliente buscar encontrar encuentro busco cita anterior próximas');
          add('booking-availability','services','Consultar cupos libres','Comprueba una hora de inicio y las alternativas del servicio.',
            'clock','/bookings?tab=availability','horario comprobar hora libre falta disponible aparece porque por que no acepta cabe bloqueo cupo lugar');
        }
        if(owner&&profile&&!onHold)add('assistant-sheet','services','Editar ficha de IA','Revisa el borrador, los ejemplos y los cambios antes de enviarlos a Admin.',
          'conversation','/assistant?edit=1#assistant-profile','escribo poner productos precios servicios cargar explicar guia modificar tono cambios datos');
        if(owner){
          add('hours','services','Configurar disponibilidad','Elige qué reservas aceptas, los horarios y cuántas personas puedes atender.',
            'calendar','/bookings?tab=settings','agenda turnos horarios dias cupos capacidad servicios duracion automaticas mesas habitaciones');
          add('calendar-sync','services',agenda.linked?'Revisar Google Calendar':'Vincular Google Calendar',
            'Revisa la conexión y el envío de las reservas de tu agenda.',
            'googleCalendar','/bookings?tab=google','vincular conectar sincronizar calendario eventos enviar automaticos actualizar desconectar');
          if(agenda.configured)add('calendar-check','services','Comprobar un evento',
            'Usa el código de la reserva para saber si Google Calendar recibió el cambio.',
            'googleCalendar','/bookings?tab=google#calendar-check','ver buscar ya referencia reserva cita whatsapp enviado envio confirmar creó guardó calendario');
          if(!onHold&&approved&&profile.has_phone)add('assistant-return','services','Ajustar el regreso de la IA',
            'Elige cuánto espera la IA en WhatsApp tras la respuesta del equipo o ante una consulta pendiente.',
            'clock','/assistant#whatsapp-return','tiempos minutos espera responde responder vuelve regresa tiempo tarda reanuda reanudan reactiva reactivar activa solo automática automáticamente pausa manual');
          if(!onHold&&approved&&agenda.accepts)add('booking-test','services','Simular una reserva',
            'Prueba los horarios de WhatsApp sin enviar mensajes ni ocupar cupos.',
            'calendar','/assistant/booking-test','probar simular prueba cita conversacion ejemplo agenda mesa alojamiento turno');
          add('assistant-plan','services','Ver consumo de Lúmina IA','Consulta las respuestas por WhatsApp y chat web.',
            'plans','/plans/assistant','consumo respuestas uso mensajes por canal whatsapp chat web condiciones asistente inteligencia artificial');
        }
      }
      const walletService=actor.services?.includes('WALLET');
      const walletAccess=walletService && (owner?wallet?.canOpen:true);
      const canManageWallet=walletAccess && can(actor,'WALLET') &&
        !db.get("SELECT 1 FROM wallet_access WHERE account_id=? AND company_id=? AND status='BLOCKED'",actor.id,actor.company_id);
      if(owner?canManageWallet:walletAccess && (cash?.purchases || cash?.rewards)) {
        const sells=owner || cash.purchases, redeems=owner || cash.rewards;
        const detail=sells && redeems?'Registra una venta o canjea un premio.':sells?'Registra la compra de un cliente.':'Canjea el premio de un cliente.';
        add('counter','wallet','Abrir Caja',detail,'qr',owner?'/wallet?section=sales':'/cashier',
          [sells?'registrar compras ventas cobrar folio factura escanear tarjeta':'',redeems?'canjear premio canje recompensa escanear tarjeta':''].join(' '));
      }
      if(canManageWallet) {
        const sections=walletSections(actor);
        for(const [section,title,detail,mark,terms] of walletTools) {
          if(sections.includes(section))add(section,'wallet',title,detail,mark,'/wallet?section='+section,terms);
        }
      }
      if(can(actor,'SOCIAL')) {
        if(can(actor,'SOCIAL','REQUEST')){
          add('new-content','studio','Solicitar contenido','Pide un video, una foto o un diseño para tus redes.','social','/requests/new?area=SOCIAL','crear pedir publicación reel pieza video nuevo');
          add('record','studio','Solicitar una grabación','Coordina una visita para grabar en tu negocio.','calendar','/content/recording','agendar filmar rodaje cita nueva');
        }
        add('review','studio','Revisar una entrega','Abre las piezas que están en revisión.','check','/content?view=reviews','revisar video ver versión comentario correcciones ajustes');
        add('delivered','studio','Ver contenido entregado','Abre la versión entregada de cada pieza.','social','/content?view=deliveries','videos listos descargar fotos publicaciones entrega final');
        add('visits','studio','Ver próximas grabaciones','Consulta las fechas y los lugares de tus visitas.','calendar','/content?view=calendar','agenda calendario rodajes grabar');
      }
      for(const [scope,mark,title,detail,terms] of [
        ['WEB','web','Ver mi página web','Sigue las solicitudes y entregas de tu sitio.','sitio tienda menú digital'],
        ['MAPS','maps','Ver mis ubicaciones y reseñas','Consulta la presencia de tu negocio en Google Maps.','google mapas ubicación opiniones'],
        ['BRAND','content','Ver diseño de marca','Abre los trabajos de identidad visual de tu negocio.','logo branding diseño']
      ])if(can(actor,scope))add(scope.toLowerCase(),'services',title,detail,mark,scope==='MAPS'?'/maps':'/services/'+scope.toLowerCase(),terms);
      if(Object.keys(areas).some(scope=>can(actor,scope)))add('requests','services','Seguir solicitudes abiertas','Revisa los trabajos que siguen en curso.','content','/requests?view=open','bandeja estado proyectos pedidos trabajos conversaciones');
      if(owner || Object.keys(areas).some(scope=>can(actor,scope,'APPROVE')))add('attention','services','Revisar pendientes','Abre las entregas, propuestas y avisos que requieren atención.','check','/attention','aprobar aceptar cotización notificaciones avisos');
      if(owner) {
        add('end-service','services','Cancelar la renovación de un servicio',
          'En Mis servicios, revisa cuándo termina el acceso y qué se facturará antes de confirmar.',
          'plans','/services','cancelar renovación dar de baja desactivar suspender pausar reabrir servicio plan web maps contenido wallet inteligencia artificial whatsapp parar cobro');
        add('plans','services','Elegir un paquete','Compara servicios y planes para tu negocio.','plans','/plans','paquetes contratar agregar combinar lealtad mensual anual precios');
        add('combos','services','Armar un combo','Combina servicios y revisa el precio mensual o anual.','plans','/plans?kind=mix#prices',
          'combos paquetes cotizar calcular combinar presupuesto videos mapas wallet web');
        add('team','services','Gestionar mi equipo','Administra colaboradores, roles y accesos.','clients','/team','personal personas permisos cajeros empleados');
      }
    }
    add('services','services',actor.businessBlocked?'Ver el estado del negocio':'Ver mis servicios','Consulta el estado de los servicios de tu negocio.','plans','/services','activar servicios acceso estado');
    if(owner) {
      add('subscription','account','Ver mi suscripción Wallet','Consulta la prueba gratuita, tu plan y sus fechas.','wallet','/plans/wallet','próximo cobro vencimiento renovar cancelar activar plan mes gratis');
      add('payments','account','Ver mis cobros y pagos','Consulta los cargos, el saldo y los pagos registrados.','plans','/billing?view=charges','pagar pago factura deuda transferencia próximo cobro comprobante');
    }
  }
  add('profile','account','Abrir mi cuenta','Consulta tus datos y opciones de acceso.','settings','/account','teléfono contraseña perfil contacto');
  add('help','account','Buscar ayuda','Consulta la ayuda disponible en Lúmina.','help','/help','soporte dudas contacto');
  const scope=actor.company_id||'';
  const pinned=new Set(db.all('SELECT task_key FROM workspace_pins WHERE account_id=? AND workspace=? ORDER BY rowid',actor.id,scope).map(row=>row.task_key));
  const byKey=new Map(tasks.map(task=>[task.key,task]));
  return {tasks,pinned:[...pinned].map(key=>byKey.get(key)).filter(Boolean)};
}

export function setTaskPin(db,actor,catalog,key,intent) {
  requireThat(!actor.businessBlocked && catalog.tasks.some(task=>task.key===key),'Esta tarea ya no está disponible en tu espacio.',403);
  requireThat(intent==='pin'||intent==='unpin','Elige si quieres fijar o quitar el acceso.',400);
  const scope=actor.company_id||'';
  if(intent==='pin')db.run('INSERT INTO workspace_pins(account_id,workspace,task_key) VALUES(?,?,?) ON CONFLICT DO NOTHING',actor.id,scope,key);
  else db.run('DELETE FROM workspace_pins WHERE account_id=? AND workspace=? AND task_key=?',actor.id,scope,key);
}

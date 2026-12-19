import { can } from '../access/accounts.mjs';
import { areas, requireThat } from '../shared/domain.mjs';
import { walletSections } from '../wallet/access-policy.mjs';

export const taskGroups = {
  wallet:'Wallet', studio:'Contenido', services:'Servicios', account:'Mi cuenta y pagos', agency:'Agencia'
};

const walletTools = [
  ['customers','Buscar un cliente','Consulta su tarjeta, saldo e historial.','clients','persona cédula cedula clientes puntos contacto'],
  ['programs','Gestionar promociones','Configura cómo acumulan puntos, sellos o saldo.','social','crear editar promoción promociones sellos cafés cashback visitas'],
  ['rewards','Ver premios','Consulta las metas y recompensas de tus promociones.','check','premios recompensas canjes metas'],
  ['design','Diseñar la tarjeta','Elige el diseño que verán tus clientes en Wallet.','wallet','modelo barra sellos personalizar colores apple google'],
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
    add('finance','agency','Finanzas','Compara ingresos, saldos y vencimientos.','metrics','/finance','cobros mes ingresos pagos csv exportar margen');
    add('collect','agency','Revisar cobros de Wallet','Consulta saldos y pagos pendientes por negocio.','plans','/businesses/wallet-collections','cobranza cobrar pago deuda transferencias');
    add('cut','agency','Prever el corte de Wallet','Revisa el próximo cobro por negocio y sucursal.','metrics','/businesses/wallet-outlook','facturar proyección sucursales cargos');
    add('follow','agency','Dar seguimiento a un negocio','Encuentra los negocios que necesitan acompañamiento.','check','/businesses/follow-up','acompañamiento primera compra activación');
    add('offers','agency','Administrar paquetes','Revisa las ofertas que pueden contratar los negocios.','plans','/plans','publicar precios planes catálogo');
  } else {
    const owner=actor.kind==='OWNER';
    if(!actor.businessBlocked) {
      if(owner || can(actor,'AI')) {
        const profile=db.get('SELECT enabled_since FROM assistant_profiles WHERE company_id=?',actor.company_id);
        if(profile && (owner || profile.enabled_since!==null))
          add('assistant','services','Abrir Lúmina IA',owner?'Revisa la ficha y la conexión de WhatsApp.':'Consulta las conversaciones del negocio.',
            'conversation','/assistant','whatsapp mensajes chat conversaciones asistente inteligencia artificial');
      }
      const walletService=actor.services?.includes('WALLET');
      const walletAccess=walletService && (owner?wallet?.canOpen:true);
      const canManageWallet=walletAccess && can(actor,'WALLET') &&
        !db.get("SELECT 1 FROM wallet_access WHERE account_id=? AND company_id=? AND status='BLOCKED'",actor.id,actor.company_id);
      if(owner?canManageWallet:walletAccess && (cash?.purchases || cash?.rewards)) {
        const sells=owner || cash.purchases, redeems=owner || cash.rewards;
        const detail=sells && redeems?'Registra una venta o canjea un premio.':sells?'Registra la compra de un cliente.':'Canjea el premio de un cliente.';
        add('counter','wallet','Abrir Caja',detail,'qr',owner?'/wallet?section=sales':'/cashier',
          [sells?'registrar compra venta cobrar folio factura escanear tarjeta':'',redeems?'canjear premio canje recompensa escanear tarjeta':''].join(' '));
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
      if(Object.keys(areas).some(scope=>can(actor,scope)))add('requests','services','Seguir solicitudes abiertas','Revisa los trabajos que siguen en curso.','content','/requests?view=open','estado proyectos pedidos trabajos');
      if(owner || Object.keys(areas).some(scope=>can(actor,scope,'APPROVE')))add('attention','services','Revisar pendientes','Abre las entregas, propuestas y avisos que requieren atención.','check','/attention','aprobar aceptar cotización notificaciones avisos');
      if(owner) {
        add('plans','services','Elegir un paquete','Compara servicios y planes para tu negocio.','plans','/plans','contratar agregar combinar lealtad mensual anual');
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

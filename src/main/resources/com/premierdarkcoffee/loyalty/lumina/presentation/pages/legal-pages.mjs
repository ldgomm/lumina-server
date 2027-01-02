import { portalVersion } from '../../shared/domain.mjs';
import { appearanceAssets, appearanceControl } from './appearance.mjs';
import { esc } from './components.mjs';
import { publicBrand } from './public-shell.mjs';
import { legalDocuments, legalLinks, legalOrigin } from './legal-links.mjs';

const rightsGuide = 'https://www.spdp.gob.ec/docs/proteccion-de-datos-personales/cuales-son-mis-derechos/derecho-de-eliminacion/';

function contact(provider) {
  const identity = provider?.legalName ? `<p>El proveedor del servicio es <strong>${esc(provider.legalName)}</strong>.</p>` : '';
  const instagram = '<a href="https://www.instagram.com/luminadigital360/">@luminadigital360 en Instagram</a>';
  const email = provider?.email;
  // This is the agency's designated rights inbox, independent of the visitor and their business.
  const mail = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)
    ? `<p>Puedes escribir a <a href="mailto:${esc(encodeURIComponent(email).replace('%40','@'))}">${esc(email)}</a>.</p>`
    : '';
  return `<section class="legal-contact" id="contacto"><h2>Contacto de Lúmina Digital</h2>${identity}${mail}<p>Puedes enviar un mensaje privado a ${instagram}. Indica que se trata de una consulta sobre tus datos.</p></section>`;
}

const documents = {
  '/privacy': `
    <section><h2>Quién trata tus datos</h2>
    <p>Lúmina Digital gestiona las cuentas del portal, los encargos de sus clientes y la relación comercial con los negocios. Cuando usas la tarjeta Wallet de un comercio o escribes a su WhatsApp, ese negocio decide cómo funciona su programa o cómo atiende la conversación. Lúmina le proporciona la plataforma.</p></section>
    <section><h2>Qué información usamos y para qué</h2>
    <ul><li><strong>Cuenta y equipo.</strong> Usamos el nombre, la cédula, los datos de contacto y el rol para identificar a las personas y darles acceso al negocio correspondiente. El RUC y los datos del negocio permiten gestionar sus servicios.</li>
    <li><strong>Trabajo y facturación.</strong> Tratamos los archivos, comentarios y enlaces que envías para preparar y entregar tus encargos. Los acuerdos, cargos, pagos registrados y comprobantes sustentan el estado de cuenta.</li>
    <li><strong>Wallet.</strong> El comercio utiliza los datos de registro, la tarjeta, las compras y los canjes para acreditar beneficios y atender consultas. Si añades un pase a Apple Wallet o Google Wallet, el proveedor correspondiente recibe los datos necesarios para emitirlo y actualizarlo.</li>
    <li><strong>Chat web de Lúmina IA.</strong> Si escribes desde la página de un negocio, se guardan el texto, la hora, un identificador de conversación y las respuestas. El negocio y el personal autorizado de Lúmina pueden consultar el historial. Para preparar una respuesta, podemos enviar tu consulta, mensajes recientes y la ficha del negocio al proveedor de IA. Cerrar la pestaña no borra el historial. Evita enviar contraseñas o datos sensibles.</li>
    <li><strong>WhatsApp y Lúmina IA.</strong> Cuando el dueño conecta su línea mediante Meta, Lúmina recibe identificadores del negocio y del número, así como la autorización técnica para operar esa conexión. WhatsApp entrega mensajes, identificadores del remitente y estados de envío. Si el negocio activa respuestas con IA, Lúmina envía a OpenAI el texto de la consulta, contexto de la conversación y la información comercial necesaria para redactar la respuesta. Si el dueño autoriza audios o imágenes para su línea, también se envían a OpenAI los archivos nuevos de esos tipos que atiende la IA. Lúmina procesa el archivo en memoria y conserva la transcripción o la descripción en el chat. El equipo del negocio puede atender la conversación personalmente.</li></ul></section>
    <section><h2>Personalización de la conversación</h2>
    <p>El asistente puede recordar el nombre que indicas y tus preferencias sobre productos o servicios para futuras conversaciones con ese negocio. La memoria se cifra y se asocia por separado al chat de WhatsApp o, si eliges «Recordarme en este dispositivo», a un identificador aleatorio de ese navegador y sitio web. Quien tenga acceso a ese chat o navegador podría recibir respuestas personalizadas.</p>
    <p>Estos datos pueden enviarse al proveedor de IA como contexto y se conservan hasta que los corrijas o pidas al asistente que los olvide. Puedes desmarcar la opción en la web para borrar la personalización antes de eliminar los datos del navegador. Olvidar las preferencias no elimina los mensajes, las reservas ni el historial del negocio.</p></section>
    <section><h2>Lúmina Wallet para clientes</h2>
    <p>Si eliges guardar una tarjeta, Lúmina la vincula a tu Wallet para que puedas consultar tus saldos, premios, compras y canjes. Cada negocio solo administra su propia tarjeta. Leemos las imágenes y la cámara en tu dispositivo para reconocer el QR.</p>
    <p>Una cookie privada mantiene el acceso hasta 180 días en cada dispositivo. Para mostrarte qué equipos tienen acceso guardamos el tipo de dispositivo, la fecha de vinculación y el vencimiento. Los códigos para vincular un equipo o agregar una tarjeta a la app duran tres minutos y tienen un solo uso.</p>
    <p>En Ajustes puedes desvincular dispositivos o cerrar la sesión. En cada tarjeta puedes autorizar o desactivar novedades y felicitaciones. Compartir el día y el mes de tu cumpleaños es opcional. La pantalla sin conexión guarda solo recursos públicos.</p></section>
    <section><h2>Avisos opcionales</h2>
    <p>Si activas avisos en Lúmina Digital o Lúmina Wallet, almacenamos cifrada la suscripción de tu navegador, junto con tus preferencias, la zona horaria y referencias de las novedades para evitar avisos repetidos. El servicio de notificaciones de tu navegador entrega un mensaje cifrado. El aviso de la pantalla de bloqueo omite nombres, importes y detalles de tus actividades.</p>
    <p>Puedes cambiar los temas y el horario de silencio o desactivar el envío en Avisos. Los envíos se detienen al vencer o cerrar tu sesión, o al desvincular el dispositivo. Las promociones requieren también tu autorización en la tarjeta del negocio.</p></section>
    <section><h2>Acceso, proveedores y conservación</h2>
    <p>El acceso del equipo depende del negocio y de los permisos asignados. Lúmina usa una cookie de sesión para mantener tu acceso y guarda en tu navegador tus preferencias de modo claro, oscuro y transparencia cuando las eliges.</p>
    <p>El tratamiento responde al servicio solicitado, a las autorizaciones aplicables y a las obligaciones legales. Meta, OpenAI, Apple o Google pueden procesar datos fuera de Ecuador según la función que utilices. Los datos operativos se conservan mientras resulten necesarios para el servicio. Los registros contractuales, de pagos o de reclamaciones pueden requerir un plazo adicional por obligación legal.</p></section>
    <section><h2>Tus derechos</h2>
    <p>Puedes pedir acceso a tus datos, su corrección, actualización o eliminación y, cuando corresponda, oponerte al tratamiento, solicitar la portabilidad o retirar tu consentimiento. Si eres cliente de un comercio, también puedes dirigirte a ese negocio. Para pedir el borrado, sigue las <a href="/deletion">instrucciones de eliminación de datos</a>.</p>
    <p>Puedes consultar tus derechos o presentar una reclamación ante la <a href="https://www.spdp.gob.ec/">Superintendencia de Protección de Datos Personales de Ecuador</a>.</p></section>`,
  '/terms': `
    <section><h2>Cuenta y permisos</h2><p>Estas condiciones se aplican al uso de Lúmina Digital. Registra datos correctos y usa las invitaciones y credenciales que te corresponden. El dueño del negocio gestiona a sus colaboradores y los permisos para ver operaciones, atender solicitudes o trabajar en caja.</p></section>
    <section><h2>Servicios, precios y entregas</h2><p>Elige los servicios que quieres contratar. Cada propuesta o suscripción detalla su alcance, precio, sucursales, fechas y condiciones de renovación o cancelación. Puedes revisar esas condiciones antes de aceptar y consultar después el acuerdo de tu negocio. La contratación comienza cuando aceptas las condiciones del servicio.</p>
    <p>En los encargos de contenido, los archivos, los comentarios de revisión y la entrega se gestionan dentro de la solicitud. Comparte material que tengas derecho a utilizar. Los derechos de uso y las entregas acordadas son los que figuran en la propuesta aceptada.</p></section>
    <section id="wallet-plan"><h2>Prueba y cobro de Wallet</h2>
    <p>Para empezar tu primer mes gratis de Wallet, elige un plan mensual o anual y acepta los términos de uso y cobro. Verás los precios y las fechas antes de contratar. El plan de pago se activa automáticamente al día siguiente del último día gratis. Puedes cancelar la programación sin cargo en Mi suscripción de Wallet antes de esa fecha. Si cancelas la continuidad o ya tenías una prueba sin plan confirmado, Wallet queda en pausa al terminar el mes gratis.</p>
    <p>El plan se renueva cada mes o cada año según tu elección. Puedes detener la renovación en Mi suscripción de Wallet. En los planes por sucursal, el total depende del número de sucursales. Antes de confirmar verás el primer cargo, los días que cubre y el plazo de pago. Lúmina registra los cargos en la cuenta del negocio sin realizar débitos bancarios automáticos.</p></section>
    <section id="assistant-plan"><h2>Uso de Lúmina IA</h2>
    <p>El dueño autoriza las respuestas por separado para WhatsApp y web. Para nuevas altas, desde la contratación se aplica una comisión promocional de $5 al mes por negocio, incluso sin uso. El día 1 se registra el período anterior, con una primera comisión proporcional a los días activos, incluido el día del alta. El servicio se renueva mensualmente hasta que el dueño detenga la renovación en Mis servicios. Pausar la IA o alcanzar el límite conserva la comisión. No hay débito bancario automático.</p>
    <p>Se suma el consumo real desde el alta, incluidas las pruebas, el análisis de contexto, las imágenes y el audio. Las consultas a Terra se calculan por tokens y el audio por duración, según las tarifas aceptadas. Se redondea la suma del mes al centavo. El límite opcional del negocio se comparte entre canales y pruebas. Una solicitud puede detenerse si su coste máximo supera el saldo disponible. El contador de respuestas entregadas es independiente del consumo.</p>
    <p>Cualquier tarifa futura deberá presentarse antes de entrar en vigor y requerirá la aceptación expresa del dueño. Las condiciones de los acuerdos y pruebas anteriores se conservan. Puedes consultar el consumo y gestionar cualquier acuerdo anterior en Paquetes y servicios.</p></section>
    <section><h2>Wallet, WhatsApp y atención con IA</h2><p>El comercio define las condiciones de sus promociones y valida las compras y los canjes. Si conectas un número de WhatsApp, debes tener autorización para administrarlo y para comunicarte con las personas a las que escribes. Las funciones de Meta, Apple y Google también dependen de las condiciones de sus respectivas plataformas.</p>
    <p>El negocio decide cuándo activar, pausar o desvincular la atención de WhatsApp. Las respuestas de IA pueden contener errores. Revisa con el equipo del negocio los precios, la disponibilidad y los compromisos que requieran confirmación.</p></section>
    <section><h2>Tu tarjeta de cliente</h2><p>Guarda las tarjetas en dispositivos de uso personal. Mantén en privado tus códigos de acceso y presenta el QR en caja al solicitar un beneficio. El saldo de cada tarjeta corresponde a su negocio. Si pierdes el acceso, puedes pedir al dueño del negocio que verifique tu identidad y emita un enlace de recuperación.</p></section>
    <section><h2>Consultas sobre el servicio</h2><p>Para revisar un encargo o un cargo, identifica el negocio y la solicitud o acuerdo correspondiente al contactar a Lúmina. La <a href="/privacy">política de privacidad</a> explica el uso de tus datos. También puedes <a href="/deletion">solicitar su eliminación</a>.</p></section>`,
  '/deletion': `
    <section><h2>Cómo presentar tu solicitud</h2><ol>
    <li><strong>Identifica el servicio.</strong> Indica si se trata de tu cuenta de Lúmina, de una tarjeta Wallet o de una conversación de WhatsApp o del chat web. Incluye el nombre del negocio con el que interactuaste.</li>
    <li><strong>Escribe a Lúmina.</strong> Usa uno de los <a href="#contacto">canales de contacto de Lúmina</a>. Puedes empezar con «Solicito la eliminación de mis datos de WhatsApp en Lúmina» y especificar qué quieres eliminar. Si eres cliente de un comercio, también puedes escribir desde tu número habitual al negocio o acudir a la sucursal que emitió tu tarjeta.</li>
    <li><strong>Confirma la titularidad en privado.</strong> El equipo te indicará qué dato mínimo necesita para localizar el registro y verificar que te pertenece. Conserva para ti tus contraseñas y códigos de verificación.</li></ol></section>
    <section><h2>Qué datos puedes pedir que se eliminen</h2><p>Puedes identificar, por ejemplo, tus datos de contacto y de cuenta, el registro de fidelización de un comercio o el número y los mensajes de tu conversación con un negocio. Si administras una línea, también puedes solicitar la eliminación de los datos de su integración con Meta.</p></section>
    <section><h2>Si usas Lúmina Wallet</h2><p>En <strong>Mi tarjeta → Quitar de mi Wallet</strong> puedes retirar una tarjeta de tus dispositivos vinculados. El negocio conserva tu registro y saldo. Si también quieres que se elimine el registro del negocio, sigue los pasos de solicitud indicados arriba.</p></section>
    <section><h2>Si administras un WhatsApp conectado</h2><p>Abre <strong>Mis servicios → Lúmina IA</strong> y elige <strong>Desvincular número</strong> para detener esa conexión y retirar la autorización almacenada en Lúmina. Para eliminar conversaciones ya registradas, presenta la solicitud anterior. Tu copia en el teléfono se administra desde tu propio WhatsApp.</p></section>
    <section><h2>Qué sucede después</h2><p>La solicitud es gratuita. Una vez identificados los registros, Lúmina o el comercio responsable te comunicará el resultado por el canal de contacto. Si corresponde conservar algún registro, por ejemplo un comprobante sujeto a una obligación legal, recibirás la explicación. En Ecuador, el plazo legal de atención de la solicitud de eliminación es de 15 días.</p>
    <p><a href="${rightsGuide}">Consulta el derecho de eliminación en la Superintendencia de Protección de Datos Personales</a>.</p></section>`,
};

export function legalPage(path, provider) {
  const {title, description} = legalDocuments.get(path);
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="application-name" content="Lúmina ${portalVersion}"><meta name="description" content="${esc(description)}">
    <title>${title} · Lúmina Digital</title><link rel="canonical" href="${legalOrigin}${path}"><link rel="icon" href="/assets/lumina-symbol-small.webp">
    <link rel="stylesheet" href="/assets/portada.css">${appearanceAssets}<link rel="stylesheet" href="/assets/legal.css"></head>
    <body class="agency-home legal-page"><a class="skip-link" href="#main">Saltar al contenido</a>
    <header class="public-header"><div class="wrap header-row">${publicBrand(true)}<div class="header-actions">${appearanceControl}</div></div></header>
    <main class="legal-reading" id="main" data-legal-document="${path.slice(1)}"><header class="legal-intro"><h1>${title}</h1><p>${esc(description)}</p><p class="legal-date">Actualizado el <time datetime="2026-12-17">17 de diciembre de 2026</time>.</p></header>
    <article aria-label="${title}">${documents[path]}${contact(provider)}</article></main>
    <footer class="public-footer"><div class="wrap foot-row">${publicBrand(true)}${legalLinks(path)}</div></footer></body></html>`;
}

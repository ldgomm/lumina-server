import { assistantOffer, money, rates } from '../../memberships/rates.mjs';
import { appearanceAssets, appearanceControl } from './appearance.mjs';
import { priceDeck } from './rate-pages.mjs';
import { customerWalletUrl, portalVersion } from '../../shared/domain.mjs';
import { esc } from './components.mjs';
import { engagementGuide } from './engagement-guide.mjs';
import { brandSocial } from './brand-social.mjs';
import { legalLinks } from './legal-links.mjs';
import { icon } from './icons.mjs';
import { publicArrow as arrow, publicBrand } from './public-shell.mjs';

const nav = '<a href="#loyalty">Wallet</a><a href="#service-assistant">Lúmina IA</a><a href="#services">Servicios</a><a href="#prices">Precios</a><a href="#contact">Contacto</a>';

const services = [
  ['web', 'Páginas web', 'Del interés al pedido.', 'Una página, un menú digital o una tienda para quien ya quiere saber más de tu negocio.'],
  ['maps', 'Google Maps', 'Que encuentren tu puerta.', 'Pon al día tu ubicación, tus horarios y tus fotos para que la próxima visita empiece en el mapa.'],
  ['brand', 'Diseño de marca', 'Que te reconozcan.', 'Un logo, una paleta y una identidad que se sientan tuyos, desde tu empaque hasta tus redes.'],
];

const questions = [
  ['¿Cómo funciona la tarjeta de Wallet?', 'El cliente guarda la tarjeta en su celular. Tu equipo registra la compra en caja y, según la promoción que armes, el cliente acumula puntos o sellos para canjear un premio.'],
  ['¿Cuándo empieza mi mes gratis de Lúmina IA?', 'Al activar por primera vez las respuestas de WhatsApp. Preparar la ficha, esperar la aprobación y vincular el número no consumen tu prueba. Al aceptar la prueba, el plan continúa automáticamente por '+assistantOffer('AI').price+' al mes. Puedes cancelar antes de que termine el mes gratis y pagar $0. El chat web pertenece al plan combinado.'],
  ['¿Puedo integrar Lúmina IA en la página que ya tengo?', 'Sí. El plan de WhatsApp + chat web cuesta '+assistantOffer('AI_WEB').price+' al mes en total. Con la ficha aprobada, abre Configurar chat web, indica la dirección HTTPS de tu sitio y pega el código en tu página. El diseño y el alojamiento del sitio se contratan aparte.'],
  ['¿Quién controla las respuestas de Lúmina IA?', 'Tú preparas la ficha con los datos de tu negocio. El equipo de Lúmina revisa los cambios antes de publicarlos. Mientras tanto, los canales activos usan la última versión aprobada. Tu equipo puede retomar los chats.'],
  ['¿Puedo empezar con un solo servicio?', 'Sí. Puedes pedir un trabajo puntual, elegir un plan o combinar servicios. Después puedes sumar otros desde la misma cuenta.'],
  ['¿Dónde veo cuánto cuesta?', 'Consulta los precios por servicio aquí mismo. En tu cuenta encontrarás también los paquetes disponibles. Si necesitas algo a medida, puedes pedir una propuesta y revisar el precio, el alcance y las fechas antes de aceptar.'],
  ['¿Crear una cuenta activa Wallet?', 'Tú decides cuándo activar Wallet. El primer mes es gratis desde que activas Wallet para tu negocio. Al iniciar la prueba eliges el plan mensual o anual. Se activa automáticamente al terminar el mes gratis. Puedes cancelar antes sin cargo.'],
];

function serviceArt(id) {
  if (id === 'web') return '<span class="web-window"><i></i><i></i><i></i><b></b><em></em></span>';
  if (id === 'maps') return '<span class="map-street"></span><span class="map-pin"></span>';
  return '<span class="brand-type">Aa</span><span class="brand-chip"></span>';
}

function walletDemo() {
  return `<div class="wallet-exhibit">
    <div class="pass" aria-label="Ejemplo de tarjeta de fidelidad"><div class="pass-head"><span>Café de la casa</span>${icon('wallet')}</div>
      <div class="pass-offer">Un café <em>de regalo.</em></div><div class="stamps" aria-hidden="true"><span>✳</span><span>✳</span><span>✳</span><span>✳</span><span class="last-stamp">✳</span></div>
      <div class="pass-foot"><strong data-visit-status aria-live="polite">4 de 5 sellos</strong><span class="pass-bars" aria-hidden="true"></span></div></div>
    <div class="demo-caption"><span>Ejemplo de tarjeta</span><button type="button" data-visit-demo hidden>Simular una visita</button></div></div>`;
}

function chatDemo() {
  const examples=[
    ['Premios','¿Cómo me gano un café?', 'Guarda tu tarjeta en el celular y presenta tu código en caja. ¡Al quinto sello te invitamos un café!'],
    ['Tarjeta','¿Dónde guardo mi tarjeta?', 'En Lúmina Wallet, Apple Wallet o Google Wallet. Al pagar, muestra la tarjeta en caja.'],
    ['Sellos','Tengo cuatro sellos. ¿Cuántos me faltan?', '¡Solo uno! Con el quinto sello ya puedes canjear tu café.']
  ];
  return `<div class="chat-exhibit" data-chat-demo>
    <div class="sample-chat"><div class="sample-head">${icon('chat')} Café de la casa <small>Ejemplo de chat</small></div>
      <div class="sample-thread" aria-live="polite" aria-atomic="true"><p data-question>${esc(examples[0][1])}</p><p data-answer>${esc(examples[0][2])}</p></div></div>
    <div class="sample-options" role="group" aria-label="Probar otra pregunta en el ejemplo" hidden>${examples.map(([label,question,answer],i)=>`<button type="button" aria-pressed="${i===0}" data-ask="${esc(question)}" data-reply="${esc(answer)}">${esc(label)}</button>`).join('')}</div></div>`;
}

function assistantFeature(signedIn,role) {
  const plans=['AI','AI_WEB'].map(code=>{
    const {label,price,web}=assistantOffer(code);
    const href=!signedIn?'/register?service='+code:role==='OWNER'?'/assistant?offer='+code:role==='AGENCY'?'/admin/assistant':'/home';
    const action=!signedIn?'Empezar':role==='OWNER'?'Configurar':role==='AGENCY'?'Administrar':'Ir a mi espacio';
    return `<a class="channel-offer" href="${href}" aria-label="${action} · Lúmina IA · ${label} · ${price} al mes${web?' en total':' · Primer mes gratis'}"><span>${label}${web?'':'<small class="channel-free">Primer mes gratis</small>'}</span><strong>${price}<small>/mes${web?' en total':''}</small></strong>${arrow}</a>`;
  }).join('');
  return `<article id="service-assistant" class="feature assistant-feature" aria-labelledby="ia-title">
    ${chatDemo()}
    <div class="feature-copy"><p class="kicker">Lúmina IA</p><h3 id="ia-title">Responde mientras trabajas.</h3>
      <p>Atiende preguntas sobre precios, productos y horarios en tu WhatsApp y en tu web con la misma ficha aprobada. Por WhatsApp, Lúmina también confirma reservas según tus horarios y cupos y las sincroniza con Google Calendar. Tu equipo puede tomar la conversación cuando haga falta.</p>
      <div class="channel-plans">${plans}</div><p class="install-info">Al terminar el mes gratis, WhatsApp continúa automáticamente por ${assistantOffer('AI').price} al mes salvo que canceles. ¿Ya tienes página web? Copia el código de Lúmina IA y pégalo en tu sitio. El diseño y el alojamiento van aparte.</p></div></article>`;
}

export function homepage({signedIn = false, role = '', origin = ''} = {}) {
  const start = signedIn ? '/home' : '/register';
  const action = signedIn ? 'Ir a mi espacio' : 'Crear mi cuenta';
  const entry = signedIn ? '<a class="entry-link" href="/home">Ir a mi espacio</a>' : '<a class="entry-link" href="/login">Ingresar</a>';
  const cta = `<a class="hero-account" href="${start}">${action} ${arrow}</a>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Lúmina Digital · Wallet y Lúmina IA para tu negocio</title>
    <meta name="application-name" content="Lúmina ${portalVersion}">
    <meta name="description" content="Prueba Wallet un mes gratis y premia cada visita. Con Lúmina IA, prueba WhatsApp un mes gratis y continúa por ${assistantOffer('AI').price} al mes o suma el chat en tu web por ${assistantOffer('AI_WEB').price} al mes en total.">
    <meta property="og:type" content="website"><meta property="og:title" content="Lúmina Digital · Wallet y Lúmina IA"><meta property="og:description" content="Responde en WhatsApp y en tu web con Lúmina IA. Premia las compras de tus clientes con una tarjeta digital de Wallet.">
    <meta property="og:locale" content="es_EC"><meta name="twitter:card" content="summary_large_image">
    <meta property="og:image" content="${esc(origin)}/assets/portada-social.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="Una barista sonríe detrás del mostrador de su cafetería.">
    <link rel="icon" type="image/webp" href="/assets/lumina-symbol-small.webp"><link rel="stylesheet" href="/assets/portada.css"><script defer src="/assets/homepage.js"></script>${appearanceAssets}<link rel="stylesheet" href="/assets/service-rates.css"><script defer src="/assets/service-rates.js"></script></head>
    <body class="agency-home"><a class="skip-link" href="#main">Saltar al contenido</a>
    <header class="public-header"><div class="wrap header-row">${publicBrand(true)}<nav class="desktop-nav" aria-label="Navegación principal">${nav}</nav>
      <div class="header-actions">${appearanceControl}${entry}<details class="mobile-menu"><summary aria-label="Menú de navegación">${icon('menu')}<span class="sr-only">Menú</span></summary><nav aria-label="Navegación móvil">${nav}<a href="${start}">${signedIn ? 'Ir a mi espacio' : 'Crear mi cuenta'}</a></nav></details></div></div></header>
    <main id="main"><section class="hero" aria-labelledby="hero-title">
      <picture class="hero-photo"><source media="(max-width: 650px)" srcset="/assets/portada-small.webp" width="760" height="900"><img src="/assets/portada.webp" alt="" width="1448" height="1086" fetchpriority="high"></picture>
      <div class="wrap hero-inner"><div class="hero-copy"><p class="kicker hero-kicker">Las supernovedades de Lúmina</p>
      <h1 id="hero-title">Wallet y<br><em>Lúmina IA</em></h1>
      <p class="hero-description">Lúmina IA responde a tus clientes en WhatsApp y en tu web. Con Wallet, cada compra los acerca a su próximo premio.</p>
      <div class="hero-actions"><a class="hero-secondary" href="#loyalty">Wallet · Primer mes gratis <span aria-hidden="true">↓</span></a><a class="hero-secondary" href="#service-assistant">Lúmina IA · Desde ${assistantOffer('AI').price}/mes <span aria-hidden="true">↓</span></a></div>
      ${cta}</div></div></section>
    <section class="wrap section services-section" id="services" aria-labelledby="services-title"><p class="kicker">Prueba Wallet y Lúmina IA</p>
      <div class="section-heading"><h2 id="services-title">Una pregunta.<br><em>Una visita más.</em></h2><p>Mira cómo funcionan en una cafetería. Simula una visita para ganar un café o elige una pregunta para el asistente.</p></div>
      <div class="features">
        <article id="service-loyalty" class="feature wallet-feature" aria-labelledby="wallet-title"><div id="loyalty">${walletDemo()}</div>
        <div class="feature-copy"><p class="kicker">Wallet</p><h3 id="wallet-title">Tu primer mes de Wallet es gratis.</h3><p>Tus clientes guardan su tarjeta en Lúmina Wallet, Apple Wallet o Google Wallet. En caja suman puntos o sellos y canjean sus premios.</p>
        <p class="wallet-fees">Al terminar el mes gratis, el plan que confirmes se activa automáticamente por <strong>${money(rates.WALLET.monthly)} al mes</strong> o <strong>${money(rates.WALLET.yearly)} al año</strong> por sucursal.</p><a class="text-link" href="${!signedIn ? '/register?service=WALLET' : role==='COLLABORATOR'?'/home':'/wallet'}">${!signedIn ? 'Probar Wallet gratis' : role==='COLLABORATOR'?'Ir a mi espacio':'Ir a Wallet'} ${arrow}</a>
        <p class="customer-link">¿Ya tienes una tarjeta de cliente? <a href="${customerWalletUrl}" rel="noreferrer">Ver mis beneficios ${arrow}</a></p></div></article>
        ${assistantFeature(signedIn,role)}
      </div>
      <h2 class="other-services">Otros servicios de Lúmina</h2>
      <article id="service-content" class="feature content-feature">
        <div class="studio-visual"><img src="/assets/studio.webp" srcset="/assets/studio-small.webp 640w, /assets/studio.webp 1200w" sizes="(max-width: 760px) 100vw, 45vw" width="1200" height="800" loading="lazy" alt="Cámara y luz de estudio preparadas para fotografiar un espresso."></div>
        <div class="feature-copy"><p class="kicker">Contenido para redes</p><h3>Tu negocio, en primer plano.</h3><p>Del plato que sale de tu cocina al detalle de tu último producto. Creamos fotos y videos para mostrar lo que haces.</p><a class="text-link" href="#first-video">Ver opciones de video ${arrow}</a></div></article>
      <div class="service-cards">${services.map(([id, name, title, copy]) => `<article id="service-${id}" class="small-service"><div class="service-art art-${id}" aria-hidden="true">${serviceArt(id)}</div><div class="small-copy"><p class="kicker">${name}</p><h3>${title}</h3><p>${copy}</p></div></article>`).join('')}</div>
    </section>
    <section id="first-video" class="offer" aria-labelledby="offer-title"><div class="wrap offer-inner"><div><p class="kicker">Videos para redes</p>
      <h2 id="offer-title">Tu historia, <em>$10 por video.</em></h2></div><div class="offer-action"><p>Uno por $10, tres por $30. Elige cuántos videos necesitas, en cualquier mes del año.</p><a class="button primary" href="#prices" data-open-once>Calcular mi total ${arrow}</a></div></div></section>
    ${priceDeck({publicPage:true,signedIn})}
    <section id="process" class="wrap section process-section" aria-labelledby="process-title"><p class="kicker">Cómo trabajamos</p>
      <div class="section-heading"><h2 id="process-title">De la idea <em>a la entrega.</em></h2></div><ol class="process-list">
        <li><h3>Cuéntanos tu idea</h3><p>Elegimos contigo qué mostrar, a quién y en qué formato.</p></li><li><h3>Revisa el trabajo</h3><p>Abre tu entrega desde la cuenta de tu negocio y deja tus comentarios.</p></li><li><h3>Recibe la versión final</h3><p>Encuentra el archivo aprobado en tu espacio de Lúmina.</p></li></ol></section>
    ${engagementGuide()}
    <section class="wrap section faq" id="questions" aria-labelledby="questions-title"><div><p class="kicker">Antes de empezar</p><h2 id="questions-title">¿Tienes <em>preguntas?</em></h2></div><div class="faq-list">${[...questions,['¿Cómo pido los videos a $10?','En Precios, elige Pagos únicos y ajusta la cantidad de videos. Entra en tu cuenta para revisar y confirmar el pedido.']].map(([q,a]) => `<details><summary>${q}<span aria-hidden="true"></span></summary><p>${a}</p></details>`).join('')}</div></section>
    <section class="contact" id="contact" aria-labelledby="contact-title"><div class="wrap contact-row"><div><p class="kicker">Contacto</p><h2 id="contact-title">Hablemos de <em>tu negocio.</em></h2></div><a class="button primary" href="https://www.instagram.com/luminadigital360/" target="_blank" rel="noopener noreferrer">Escribir en Instagram ${arrow}<span class="sr-only"> (abre otra pestaña)</span></a></div></section>
    </main><footer class="public-footer"><div class="wrap foot-row">${publicBrand(true)}${brandSocial(true)}<a href="/activate">Activar mi invitación de equipo</a><a href="/install">Instalar Lúmina</a><a href="${customerWalletUrl}/install" rel="noreferrer">Lúmina Wallet para clientes</a><a href="#main">Volver arriba ↑</a>${legalLinks()}</div></footer></body></html>`;
}

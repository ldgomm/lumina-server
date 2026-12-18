import { customerWalletUrl,portalVersion } from '../../shared/domain.mjs';
import { appearanceAssets,appearanceControl } from './appearance.mjs';
import { icon } from './icons.mjs';

export function installPage(signedIn){
  return `<!doctype html><html lang="es"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="application-name" content="Lúmina ${portalVersion}">
  <title>Instalar Lúmina Digital</title><link rel="icon" href="/assets/lumina-192.png">
  ${appearanceAssets}<link rel="stylesheet" href="/assets/install.css"></head>
  <body class="install-page">
    <header><a href="/"> <img src="/assets/lumina-192.png" alt="" width="38" height="38">Lúmina Digital</a>${appearanceControl}</header>
    <main>
      <a href="${customerWalletUrl}/install" class="client-wallet-link" rel="noreferrer">
        <span class="client-wallet-mark">${icon('wallet')}</span>
        <span><strong>¿Buscas tus puntos y premios?</strong><small>Instala Lúmina Wallet para clientes y guarda tus tarjetas de distintos negocios.</small></span>
        <span>Instalar Lúmina Wallet ${icon('arrow')}</span>
      </a>
      <section class="install-hero">
        <img src="/assets/lumina-192.png" width="84" height="84" alt="">
        <span>PARA NEGOCIOS · ${portalVersion}</span>
        <h1>Lúmina en tu dispositivo</h1>
        <p>Gestiona tu negocio, tu equipo y tus servicios de Wallet y Contenido desde el teléfono o la computadora.</p>
        <div><button type="button" data-install-how aria-controls="install-steps" hidden>Ver pasos de instalación</button>
        <button type="button" data-install hidden>Instalar Lúmina</button>
        <a href="/home" class="install-open">${signedIn?'Abrir mi espacio':'Ingresar'} ${icon('arrow')}</a></div>
        <p role="status" data-install-state></p>
      </section>
      <section class="install-steps" id="install-steps" tabindex="-1">
        <h2>Cómo instalarla</h2>
        <details data-platform="ios" open><summary>iPhone y iPad</summary>
          <ol><li>Abre esta página en Safari y toca <b>Compartir</b>. Si no lo ves, abre el <b>Menú de página</b> junto a la dirección o el menú de los tres puntos.</li>
            <li>Toca <b>Ver más</b> si aparece. Elige <b>Añadir a pantalla de inicio</b> o <b>Agregar a la pantalla de inicio</b>. Si falta, revisa <b>Editar acciones</b>.</li>
            <li>Activa <b>Abrir como app web</b> si aparece y toca <b>Añadir</b> o <b>Agregar</b>.</li></ol>
        </details>
        <details data-platform="android"><summary>Android</summary>
          <ol><li>Abre esta página en Chrome.</li>
            <li>En el menú de los tres puntos, elige <b>Instalar aplicación</b> o <b>Agregar a la pantalla de inicio</b>.</li>
            <li>Toca <b>Instalar</b>. Si Chrome te pide agregar el icono a la pantalla de inicio, confirma y abre Lúmina desde allí.</li>
            <li>Si el icono tarda en aparecer, revisa tus aplicaciones. Puedes volver a intentarlo o elegir <b>Crear acceso directo</b> para abrir la página en Chrome.</li></ol>
        </details>
        <details data-platform="mac"><summary>Safari en Mac</summary>
          <ol><li>Abre esta página en Safari con macOS Sonoma 14 o posterior.</li>
            <li>En <b>Archivo</b>, elige <b>Agregar al Dock</b>.</li>
            <li>Confirma con <b>Agregar</b> y abre Lúmina desde el Dock.</li></ol>
        </details>
        <details data-platform="desktop"><summary>Chrome en computadora</summary>
          <ol><li>Pulsa el icono de instalación en la barra de direcciones.</li>
            <li>También puedes abrir el menú de Chrome y elegir <b>Enviar, guardar y compartir</b> y <b>Instalar página como aplicación</b>.</li>
            <li>Si se ofrece <b>Abrir como ventana</b>, selecciónalo. Confirma con <b>Instalar</b>.</li></ol>
        </details>
        <details data-platform="edge"><summary>Microsoft Edge en computadora</summary>
          <ol><li>Busca el icono de instalación de la barra de direcciones o abre el menú de los tres puntos.</li>
            <li>En <b>Más herramientas</b>, abre <b>Aplicaciones</b> y elige <b>Instalar este sitio como una aplicación</b>.</li>
            <li>Confirma la instalación.</li></ol>
        </details>
        <p>Si tu navegador no ofrece la instalación, puedes seguir usando Lúmina desde la web.</p>
      </section>
    </main>
    <footer>Necesitas conexión a internet para consultar datos y guardar cambios. ${signedIn?'<a href="/account">Mi cuenta</a>':'<a href="/login">Iniciar sesión</a>'}</footer>
  </body></html>`;
}

import { appearanceStart, appearanceLinks, appearanceControl, pickerAssets } from './appearance.mjs';
import { customerWalletUrl, portalVersion } from '../../shared/domain.mjs';
import { esc } from './components.mjs';
import { brandSocial } from './brand-social.mjs';
import { legalLinks } from './legal-links.mjs';

export const publicArrow = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const publicBrand = (compact = false) => `<a class="home-brand" href="/" aria-label="Lúmina Digital, inicio"><img src="/assets/${compact ? 'lumina-symbol-small.webp' : 'lumina-symbol.png'}" srcset="/assets/lumina-symbol-small.webp 1x" alt="" width="42" height="42"><span>Lúmina<span class="brand-subtitle">DIGITAL</span></span></a>`;

const stories={
  login:['TU ESPACIO EN LÚMINA','Las ideas crecen.','El trabajo fluye.','Contenido, proyectos y clientes que vuelven. Todo lo que tienes en marcha, desde tu cuenta.'],
  register:['EMPECEMOS POR TU NEGOCIO','Una buena idea.','Un nuevo comienzo.','Elige los servicios que necesita tu negocio. El primer mes de Wallet es gratis desde que lo activas.'],
  activate:['PARTE DEL MISMO EQUIPO','Tu trabajo importa.','Tu espacio también.','Una cuenta personal para las tareas que te asignó tu negocio, con acceso a sus servicios.'],
  legacy:['EL MISMO ESPACIO, TU NUEVO ACCESO','Tus proyectos siguen.','Tu cuenta también.','Actualiza tu forma de ingresar y continúa con el trabajo que ya tienes en Lúmina.'],
  setup:['LÚMINA DIGITAL / AGENCIA','Aquí empiezan','las buenas ideas.','Un espacio para acompañar a tus negocios, coordinar proyectos y dar seguimiento a cada entrega.'],
};

/** Public access presentation only. No account, company, token or session projections. */
export function accessShell({title,description='',body,mode='login',assistantAccess}) {
  const web=assistantAccess==='AI_WEB';
  const assistant=(web||assistantAccess==='AI')&&['login','register'].includes(mode);
  const [eyebrow,first,second,copy]=assistant?
    (web?['LÚMINA IA','WhatsApp','y chat web','Usa la misma ficha aprobada en ambos canales. El equipo puede atender cada conversación desde Lúmina.']:
      ['LÚMINA IA','Atiende por','WhatsApp','Prepara tus servicios, precios y horarios. El primer mes gratis empieza cuando activas las respuestas por primera vez.']):
    stories[mode]||stories.login;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="application-name" content="Lúmina ${portalVersion}"><meta name="robots" content="noindex,follow"><title>${esc(title)} · Lúmina Digital</title>${appearanceStart}<link rel="icon" href="/assets/lumina-symbol-small.webp"><link rel="stylesheet" href="/assets/homepage.css"><link rel="stylesheet" href="/assets/access.css"><script defer src="/assets/lumina.js"></script><script type="module" src="/assets/identity.js"></script>${pickerAssets(body)}${appearanceLinks}</head>
  <body class="public-access"><a class="skip-link" href="#main">Saltar al contenido</a><header class="public-header"><div class="home-container header-row">${publicBrand()}<div class="access-header-actions">${appearanceControl}<a class="access-back" href="/">Inicio ${publicArrow}</a></div></div></header>
    <main id="main" class="home-container access-layout access-${esc(mode)}">
      <aside class="access-story" aria-label="Tu espacio en Lúmina"><p class="eyebrow">${eyebrow}</p><h2>${first}<br><em>${second}</em></h2><p>${copy}</p>
        <figure class="access-photo"><img src="/assets/studio-small.webp" width="640" height="427" alt="" loading="lazy" decoding="async"></figure>
        <div class="access-story-foot">${assistant?
          '<span>El negocio decide qué reservas acepta y en qué horarios.</span><span>Crear la cuenta o preparar la ficha no activa el cobro.</span>':
          mode==='register'?'<span>Una cuenta para ti y accesos propios para tu equipo.</span><span>Wallet se activa solo cuando lo eliges y aceptas sus condiciones.</span>':'<span>Una cuenta. Tus servicios. Tu equipo.</span><a href="/#services">Conoce lo que hacemos →</a>'}</div>
      </aside>
      <section class="access-panel" aria-labelledby="access-title"><header><span class="eyebrow">${mode==='register'?'REGISTRO DE NEGOCIO':mode==='activate'?'ACTIVA TU ACCESO':'BIENVENIDO A LÚMINA'}</span><h1 id="access-title">${esc(title)}</h1><p>${esc(description)}</p></header>${body}
      ${mode==='login'?`<a class="customer-entry" href="${customerWalletUrl}" rel="noreferrer"><span><b>¿Buscas tu tarjeta de cliente?</b><span>Abre tus puntos y premios en Lúmina Wallet</span></span>${publicArrow}</a>`:''}</section>
    </main><footer class="access-footer home-container"><span>Lúmina Digital · Marketing y fidelización</span><a href="/install">Instalar Lúmina</a>${brandSocial(true)}${legalLinks()}</footer>
  </body></html>`;
}

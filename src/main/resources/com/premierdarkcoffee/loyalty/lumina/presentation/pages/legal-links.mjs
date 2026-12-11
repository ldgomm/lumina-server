export const legalOrigin = 'https://lumina.premierdarkcoffee.com';
export const legalDocuments = new Map([
  ['/privacy', {label: 'Privacidad', title: 'Política de privacidad', description: 'Qué datos usa Lúmina Digital en el portal, Wallet y WhatsApp, con quién se comparten y cómo ejercer tus derechos.'}],
  ['/terms', {label: 'Términos de servicio', title: 'Términos de servicio', description: 'Las condiciones de uso del portal de Lúmina Digital, sus servicios para negocios y sus integraciones.'}],
  ['/deletion', {label: 'Eliminación de datos', title: 'Eliminación de datos', description: 'Cómo solicitar que se eliminen tus datos de Lúmina Digital, Wallet o una conversación de WhatsApp.'}],
]);

export function legalLinks(currentPath = '') {
  const links = Array.from(legalDocuments, ([path, doc]) =>
    `<a href="${path}"${path === currentPath ? ' aria-current="page"' : ''}>${doc.label}</a>`);
  return `<nav class="legal-links" aria-label="Información legal">${links.join('')}</nav>`;
}

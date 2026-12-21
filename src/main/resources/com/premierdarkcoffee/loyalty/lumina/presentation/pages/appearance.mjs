// Wallet builds its controls after loading the authenticated workspace.
export function pickerAssets(body=null,walletDates=body===null) {
  const calendar=walletDates||body?.includes('data-agenda-context')||/<input\b[^>]*\btype="(?:date|month|time|datetime-local)"/.test(body||'');
  if (!calendar&&body!==null&&!/<select\b|id="app"|data-team-editor|data-price-add/.test(body)) return '';
  const skin='<link rel="stylesheet" href="/assets/glass-pickers.css" data-picker-style="glass">';
  if (!calendar) return skin+'<script type="module" src="/assets/glass-pickers.mjs"></script>';
  return skin+'<link rel="modulepreload" href="/assets/glass-pickers.mjs">'+
    '<link rel="stylesheet" href="/assets/date-tools.css" data-picker-style="date"><script type="module" src="/assets/date-tools.mjs"></script>';
}

// The media query also selects the palette when scripting is unavailable.
// This must be the first deferred script in a workspace. A slow optional
// module (for example, the camera reader) must not hold up the first paint.
export const appearanceStart = `<script defer blocking="render" fetchpriority="high" src="/assets/appearance.js"></script>
  <link rel="preload" as="style" href="/assets/appearance-dark.css" media="(prefers-color-scheme: light)">`;
export const appearanceLinks = `
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" sizes="180x180" href="/assets/lumina-180.png">
  <meta name="apple-mobile-web-app-title" content="Lúmina">
  <meta name="mobile-web-app-capable" content="yes">
  <script defer src="/assets/lumina-app.js"></script>
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" media="(prefers-color-scheme: light)" content="#eef3fa">
  <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0c1423">
  <link rel="stylesheet" href="/assets/appearance.css">
  <link rel="stylesheet" href="/assets/appearance-dark.css" media="(prefers-color-scheme: dark)" data-dark-palette>
  <link rel="stylesheet" href="/assets/liquid-glass.css">
  <link rel="stylesheet" href="/assets/workspace-surfaces.css">`;
export const appearanceAssets = appearanceStart + appearanceLinks;

export const appearanceControl = `<label class="appearance-control" title="Apariencia" hidden>
  <span class="appearance-symbol" aria-hidden="true"></span>
  <select aria-label="Apariencia">
    <option value="system">Sistema</option>
    <option value="light">Claro</option>
    <option value="dark">Oscuro</option>
  </select>
</label>`;

// Wallet builds its controls after loading the authenticated workspace.
export function pickerAssets(body=null,walletDates=body===null) {
  const calendar=walletDates||/<input\b[^>]*\btype="(?:date|month|time|datetime-local)"/.test(body||'');
  if (!calendar&&body!==null&&!/<select\b|id="app"|data-team-editor|data-price-add/.test(body)) return '';
  const skin='<link rel="stylesheet" href="/assets/glass-pickers.css">';
  if (!calendar) return skin+'<script type="module" src="/assets/glass-pickers.mjs"></script>';
  return skin+'<link rel="modulepreload" href="/assets/glass-pickers.mjs">'+
    '<link rel="stylesheet" href="/assets/date-tools.css"><script type="module" src="/assets/date-tools.mjs"></script>';
}

// The media query also selects the palette when scripting is unavailable.
export const appearanceAssets = `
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
  <link rel="stylesheet" href="/assets/workspace-surfaces.css">
  <script defer blocking="render" src="/assets/appearance.js"></script>`;

export const appearanceControl = `<label class="appearance-control" title="Apariencia" hidden>
  <span class="appearance-symbol" aria-hidden="true"></span>
  <select aria-label="Apariencia">
    <option value="system">Sistema</option>
    <option value="light">Claro</option>
    <option value="dark">Oscuro</option>
  </select>
</label>`;

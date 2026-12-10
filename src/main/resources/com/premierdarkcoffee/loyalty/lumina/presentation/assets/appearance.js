(() => {
  'use strict';
  const key = 'lumina.appearance';
  const systemQuery = '(prefers-color-scheme: dark)';
  const system = window.matchMedia(systemQuery);
  const root = document.documentElement;
  const sheet = document.querySelector('link[data-dark-palette]');
  const controls = document.querySelectorAll('.appearance-control');
  if (!sheet) return;

  let preference = 'system';
  const valid = value => value === 'light' || value === 'dark' ? value : 'system';

  function read() {
    try { preference = valid(localStorage.getItem(key)); }
    catch { /* Keep the current page usable with storage disabled. */ }
  }

  function apply() {
    const dark = preference === 'dark' || (preference === 'system' && system.matches);
    const media = {system: systemQuery, light: 'not all', dark: 'all'}[preference];
    if (sheet.media !== media) sheet.media = media;
    root.dataset.appearance = preference;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = dark ? '#0c1423' : '#eef3fa';
    }
    for (const label of controls) {
      label.querySelector('select').value = preference;
      label.hidden = false;
    }
  }

  read();
  apply();
  for (const label of controls) {
    label.querySelector('select').addEventListener('change', event => {
      preference = valid(event.target.value);
      try {
        if (preference === 'system') localStorage.removeItem(key);
        else localStorage.setItem(key, preference);
      } catch { /* The selection still applies for this page. */ }
      apply();
    });
  }
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) { read(); apply(); }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { read(); apply(); }
  });
})();

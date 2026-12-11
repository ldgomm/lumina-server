(() => {
  'use strict';
  const key = 'lumina.appearance';
  const systemQuery = '(prefers-color-scheme: dark)';
  const system = window.matchMedia(systemQuery);
  const root = document.documentElement;
  const sheet = document.querySelector('link[data-dark-palette]');
  const controls = document.querySelectorAll('.appearance-control');
  if (!sheet) return;

  // The embedded management document follows its visible parent control, even if
  // storage is unavailable. No preference or tenant information crosses origins.
  const host = window.frameElement?.matches('iframe[data-management-frame]') ? window.parent.document : null;
  let preference = 'system';
  const valid = value => value === 'light' || value === 'dark' ? value : 'system';

  function read() {
    if (host?.documentElement.hasAttribute('data-appearance')) {
      preference = valid(host.documentElement.dataset.appearance);
      return;
    }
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
    if (!host) document.dispatchEvent(new Event('lumina:appearance'));
  }

  const syncFromHost = () => { read(); apply(); };
  host?.addEventListener('lumina:appearance', syncFromHost);
  if (host) window.addEventListener('pagehide', () => host.removeEventListener('lumina:appearance', syncFromHost));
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
    if (event.persisted) {
      host?.addEventListener('lumina:appearance', syncFromHost);
      read(); apply();
    }
  });

  // A single frame per pointer update, only over glass that can catch the light.
  const pointer = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const solid = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const materials = document.querySelectorAll('.public-header, .site-header, .workspace-topbar, .content-header, .lumina-loyalty > header, [data-glass-cover], .mobile-shortcuts');
  let frame = 0;
  let surface = null;
  let clientX = 0;
  let clientY = 0;

  function reflect() {
    frame = 0;
    const rect = surface.getBoundingClientRect();
    if (!rect.width) return;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    if (surface.hasAttribute('data-glass-cover')) {
      const y = rect.height ? Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)) : .5;
      surface.style.setProperty('--lens-rise', ((y - .5) * 8).toFixed(1) + 'px');
      surface.style.setProperty('--prism-angle', ((x - .5) * 12).toFixed(1) + 'deg');
      surface.style.setProperty('--lens-shift', ((x - .5) * Math.min(18, rect.width * .035)).toFixed(1) + 'px');
    } else {
      surface.style.setProperty('--glass-x', (x * 100).toFixed(1) + '%');
    }
  }
  function clear() {
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    if (!surface) return;
    surface.style.removeProperty('--lens-shift');
    surface.style.removeProperty('--lens-rise');
    surface.style.removeProperty('--prism-angle');
    surface.style.removeProperty('--glass-x');
    surface = null;
  }
  function move(event) {
    if (event.pointerType === 'touch') return;
    if (surface !== event.currentTarget) { clear(); surface = event.currentTarget; }
    clientX = event.clientX;
    clientY = event.clientY;
    if (!frame) frame = window.requestAnimationFrame(reflect);
  }
  function followPreference() {
    clear();
    for (const element of materials) {
      if (pointer.matches && !solid.matches) {
        element.addEventListener('pointermove', move, {passive:true});
        element.addEventListener('pointerleave', clear);
        element.addEventListener('pointercancel', clear);
      } else {
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerleave', clear);
        element.removeEventListener('pointercancel', clear);
      }
    }
  }
  pointer.addEventListener('change', followPreference);
  solid.addEventListener('change', followPreference);
  followPreference();
})();

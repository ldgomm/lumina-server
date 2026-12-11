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
  const finishKey = 'lumina.finish';
  const reduced = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  let preference = 'system', finish = 'glass';
  let panel, opener;
  let refreshMaterial = () => {};
  const triggers = [];
  const normalFinish = value => value === 'solid' ? 'solid' : 'glass';
  const paletteLabels = {system:'Sistema',light:'Claro',dark:'Oscuro'};
  const finishLabels = {glass:'Cristal',solid:'Sólido'};
  const valid = value => value === 'light' || value === 'dark' ? value : 'system';

  function read() {
    if (host?.documentElement.hasAttribute('data-appearance')) {
      preference = valid(host.documentElement.dataset.appearance);
      finish = normalFinish(host.documentElement.dataset.finish);
      return;
    }
    try { preference = valid(localStorage.getItem(key)); finish = normalFinish(localStorage.getItem(finishKey)); }
    catch { /* Keep the current page usable with storage disabled. */ }
  }

  function apply() {
    const dark = preference === 'dark' || (preference === 'system' && system.matches);
    const media = {system: systemQuery, light: 'not all', dark: 'all'}[preference];
    if (sheet.media !== media) sheet.media = media;
    root.dataset.appearance = preference;
    root.dataset.finish = finish;
    const material = (finish === 'solid' || reduced.matches) ? 'solid' : 'glass';
    if (root.dataset.material !== material) { root.dataset.material = material; refreshMaterial(); }
    for (const button of triggers) {
      button.title = 'Apariencia: '+paletteLabels[preference]+' · '+finishLabels[root.dataset.material];
    }
    if (panel) {
      for (const radio of panel.querySelectorAll('input')) {
        radio.checked = radio.value === (radio.name === 'display-palette' ? preference : finish);
      }
      panel.querySelector('[data-system-material]').hidden = !reduced.matches;
    }
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = dark ? '#0c1423' : '#eef3fa';
    }
    for (const label of controls) {
      label.querySelector('select').value = preference;
      label.hidden = triggers.length > 0;
    }
    if (!host) document.dispatchEvent(new Event('lumina:appearance'));
  }

  // Native radios give arrow-key navigation; browsers without modal dialogs retain the select.
  function addAppearancePanel() {
    if (!controls.length || host || typeof document.createElement('dialog').showModal !== 'function') return;
    panel = document.createElement('dialog');
    panel.className = 'display-panel';
    panel.id = 'lumina-display-settings';
    panel.setAttribute('aria-labelledby','lumina-display-title');
    const choice = (group,value,label) => `<label class="display-choice"><input type="radio" name="display-${group}" value="${value}"><span class="display-option"><i class="display-sample sample-${value}" aria-hidden="true"></i><span>${label}</span><i class="display-tick" aria-hidden="true">✓</i></span></label>`;
    panel.innerHTML = `<div class="display-head"><div><p>LÚMINA DIGITAL</p><h2 id="lumina-display-title">Apariencia</h2></div><button type="button" class="display-close" aria-label="Cerrar apariencia">×</button></div>
      <fieldset><legend>Color</legend><div class="display-options">${Object.entries(paletteLabels).map(([v,l])=>choice('palette',v,l)).join('')}</div></fieldset>
      <fieldset><legend>Material</legend><div class="display-options display-finishes">${Object.entries(finishLabels).map(([v,l])=>choice('finish',v,l)).join('')}</div></fieldset>
      <p class="display-hint">Sistema sigue el color de tu dispositivo. Sólido elimina las transparencias.</p>
      <p class="display-hint" data-system-material hidden>El dispositivo está reduciendo la transparencia.</p>`;
    document.body.append(panel);
    for (const label of controls) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'appearance-control display-trigger';
      button.setAttribute('aria-label','Apariencia');
      button.setAttribute('aria-controls',panel.id);
      button.setAttribute('aria-haspopup','dialog');
      button.innerHTML = '<span class="appearance-symbol" aria-hidden="true"></span><span class="display-trigger-name">Apariencia</span>';
      label.after(button);triggers.push(button);
      button.addEventListener('click',() => {
        if (panel.open) return;
        opener = button; panel.showModal();
        panel.querySelector('input[name="display-palette"]:checked')?.focus({preventScroll:true});
      });
    }
    panel.querySelector('.display-close').addEventListener('click',()=>panel.close());
    // A tap in the margin inside the card is not a click on the backdrop.
    let pressedOutside = false;
    const outside = e => { const b=panel.getBoundingClientRect(); return e.target===panel && (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom); };
    panel.addEventListener('pointerdown',e=>{ pressedOutside=outside(e); });
    panel.addEventListener('click',e=>{ if(pressedOutside && outside(e)) panel.close(); pressedOutside=false; });
    panel.addEventListener('close',()=>{ opener?.focus({preventScroll:true}); });
    panel.addEventListener('change',e=>{
      const item=e.target;
      if (item.name==='display-palette') setChoice(key,valid(item.value));
      if (item.name==='display-finish') setChoice(finishKey,normalFinish(item.value));
    });
  }

  function setChoice(which,value) {
    if (which===key) preference=value; else finish=value;
    try {
      if (value==='system' || value==='glass') localStorage.removeItem(which);
      else localStorage.setItem(which,value);
    } catch { /* Use the preference for this page even when storage is disabled. */ }
    apply();
  }

  addAppearancePanel();
  const syncFromHost = () => { read(); apply(); };
  host?.addEventListener('lumina:appearance', syncFromHost);
  if (host) window.addEventListener('pagehide', () => host.removeEventListener('lumina:appearance', syncFromHost));
  read();
  apply();
  for (const label of controls) {
    label.querySelector('select').addEventListener('change', event => {
      setChoice(key,valid(event.target.value));
    });
  }
  system.addEventListener('change', apply);
  reduced.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === finishKey || event.key === null) { read(); apply(); }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      host?.addEventListener('lumina:appearance', syncFromHost);
      read(); apply();
    }
  });

  // A single frame per pointer update, only over glass that can catch the light.
  const pointer = window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');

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
      if (pointer.matches && root.dataset.material === 'glass') {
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
  refreshMaterial = followPreference;
  followPreference();
})();

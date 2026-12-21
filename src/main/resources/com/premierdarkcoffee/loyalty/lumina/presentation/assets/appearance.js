(() => {
  'use strict';
  const key = 'lumina.appearance';
  const systemQuery = '(prefers-color-scheme: dark)';
  const system = window.matchMedia(systemQuery);
  const root = document.documentElement;
  const sheet = document.querySelector('link[data-dark-palette]');
  const controls = document.querySelectorAll('.appearance-control');
  if (!sheet) return;

  // Only an explicit choice can discard a draft. Escape, a second request
  // and leaving the page all keep it. Never put the draft in the dialog.
  let checkingExit=false;
  window.luminaConfirmDiscard=async (message,title='¿Salir sin guardar?',action='Descartar y salir')=>{
    if(checkingExit)return false;
    const panel=document.createElement('dialog');
    if(typeof panel.showModal!=='function')return window.confirm(message+' '+title);
    const trigger=document.activeElement;
    panel.className='discard-sheet';
    panel.setAttribute('aria-labelledby','discardHeading');
    panel.setAttribute('aria-describedby','discardDetail');
    panel.innerHTML='<h2 id="discardHeading"></h2><p id="discardDetail"></p>'+
      '<div><button type="button" data-keep-editing autofocus>Seguir editando</button>'+
      '<button type="button" data-confirm-discard class="danger"></button></div>';
    panel.querySelector('h2').textContent=title;
    panel.querySelector('p').textContent=message;
    const keep=panel.querySelector('[data-keep-editing]'),discard=panel.querySelector('[data-confirm-discard]');
    discard.textContent=action;
    checkingExit=true;
    document.body.append(panel);
    try {
      panel.showModal();
      keep.focus({preventScroll:true});
    } catch {
      panel.remove();
      checkingExit=false;
      return window.confirm(message+' '+title);
    }
    return new Promise(resolve=>{
      // The native close event can run a frame later, after the user has
      // already pressed Escape again in the underlying editor.
      let settled=false;
      const finish=confirmed=>{
        if(settled)return;
        settled=true;
        window.removeEventListener('pagehide',stay);
        panel.removeEventListener('close',stay);
        if(panel.open)panel.close(confirmed?'discard':'stay');
        panel.remove();
        checkingExit=false;
        if(!confirmed&&trigger?.isConnected)trigger.focus?.({preventScroll:true});
        resolve(confirmed);
      };
      const stay=()=>finish(false);
      panel.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
      panel.addEventListener('cancel',event=>{event.preventDefault();stay();});
      panel.addEventListener('close',stay,{once:true});
      window.addEventListener('pagehide',stay,{once:true});
      keep.addEventListener('click',stay);
      discard.addEventListener('click',()=>finish(true));
    });
  };

  // The embedded management document follows its visible parent control, even if
  // storage is unavailable. No preference or tenant information crosses origins.
  const host = window.frameElement?.matches('iframe[data-management-frame]') ? window.parent.document : null;
  const finishKey = 'lumina.finish';
  const reduced = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  let preference = 'system', finish = 'glass';
  let panel, opener;
  let refreshMaterial = () => {};
  const triggers = [];
  const normalFinish = value => ['solid','tinted'].includes(value) ? value : 'glass';
  const paletteLabels = {system:'Sistema',light:'Claro',dark:'Oscuro'};
  const finishLabels = {glass:'Cristal',tinted:'Teñido',solid:'Sólido'};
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

  const preferences=document.querySelector('.me-hub [data-me-display]');
  function apply() {
    const dark = preference === 'dark' || (preference === 'system' && system.matches);
    const media = {system: systemQuery, light: 'not all', dark: 'all'}[preference];
    if (sheet.media !== media) sheet.media = media;
    root.dataset.appearance = preference;
    root.dataset.finish = finish;
    const material = reduced.matches ? 'solid' : finish;
    if (root.dataset.material !== material) { root.dataset.material = material; refreshMaterial(); }
    for (const button of triggers) {
      button.title = 'Apariencia: '+paletteLabels[preference]+' · '+finishLabels[root.dataset.material];
    }
    if (panel) {
      for (const radio of panel.querySelectorAll('input')) {
        radio.checked = radio.value === (radio.name === 'display-palette' ? preference : material);
      }
      panel.querySelector('.display-finishes').closest('fieldset').disabled = reduced.matches;
      panel.querySelector('[data-system-material]').hidden = !reduced.matches;
      panel.querySelector('[data-finish-hint]').textContent = {
        glass:'El cristal deja pasar los colores del fondo.',
        tinted:'El tinte aumenta el contraste de los controles.',
        solid:'Las barras y los controles tienen un fondo opaco.'
      }[material];
      if (panel.open) positionPanel();
    }
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.content = dark ? '#0c1423' : '#eef3fa';
    }
    for (const label of controls) {
      label.querySelector('select').value = preference;
      label.hidden = triggers.length > 0;
    }
    if(preferences){
      for(const radio of preferences.querySelectorAll('input[type=radio]'))
        radio.checked=radio.value===(radio.name==='me-palette'?preference:material);
      preferences.querySelector('fieldset').disabled=reduced.matches;
      preferences.querySelector('[data-me-solid]').hidden=!reduced.matches;
      preferences.hidden=false;
    }
    if (!host) document.dispatchEvent(new Event('lumina:appearance'));
  }

  // Place the native modal next to its opener. On narrow viewports CSS docks it at the bottom.
  function positionPanel() {
    if (!panel?.open || !opener) return;
    const anchor = opener.getBoundingClientRect();
    const w = panel.offsetWidth, h = panel.offsetHeight;
    const gap = 12;
    const fit = (v, max) => Math.max(gap, Math.min(v, max - gap));
    const x = fit(anchor.left + (anchor.width - w) / 2, root.clientWidth - w);
    const above = anchor.bottom + h + 2 * gap > innerHeight && anchor.top >= h + 2 * gap;
    const y = fit(above ? anchor.top - h - gap : anchor.bottom + gap, innerHeight - h);
    panel.style.setProperty('--panel-left', Math.round(x)+'px');
    panel.style.setProperty('--panel-top', Math.round(y)+'px');
    panel.style.setProperty('--panel-origin', Math.round(anchor.left + anchor.width / 2 - x)+'px '+(above ? '100%' : '0%'));
  }

  // Native radios give arrow-key navigation; browsers without modal dialogs retain the select.
  function addAppearancePanel() {
    if (!controls.length || host || typeof document.createElement('dialog').showModal !== 'function') return;
    panel = document.createElement('dialog');
    panel.className = 'display-panel';
    panel.id = 'lumina-display-settings';
    panel.setAttribute('aria-labelledby','lumina-display-title');
    const group = (name, labels) => Object.entries(labels).map(([value, title]) =>
      `<label class="display-choice"><input type="radio" name="display-${name}" value="${value}">
        <span class="display-option">${name === 'palette' ? `<i class="display-sample sample-${value}" aria-hidden="true"></i>` : ''}
        <span>${title}</span><i class="display-tick" aria-hidden="true">✓</i></span></label>`).join('');
    panel.innerHTML = `<div class="display-head"><h2 id="lumina-display-title">Apariencia</h2>
      <button type="button" class="display-close" aria-label="Cerrar apariencia"><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 4 12 12 M16 4 4 16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg></button></div>
      <fieldset><legend>Color</legend><div class="display-options">${group('palette',paletteLabels)}</div></fieldset>
      <fieldset><legend>Material</legend><div class="display-options display-finishes">${group('finish',finishLabels)}</div></fieldset>
      <p class="display-hint" data-finish-hint aria-live="polite"></p>
      <p class="display-hint" data-system-material hidden>Tu dispositivo ha activado el fondo sólido.</p>`;
    document.body.append(panel);
    for (const label of controls) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'appearance-control display-trigger';
      button.setAttribute('aria-label','Apariencia');
      button.setAttribute('aria-controls',panel.id);
      button.setAttribute('aria-haspopup','dialog');
      button.setAttribute('aria-expanded','false');
      button.innerHTML = '<span class="appearance-symbol" aria-hidden="true"></span><span class="display-trigger-name">Apariencia</span>';
      label.after(button);triggers.push(button);
      button.addEventListener('click',() => {
        if (panel.open) return;
        opener = button;
        button.setAttribute('aria-expanded','true');
        panel.showModal();
        positionPanel();
        window.addEventListener('resize',positionPanel);
        panel.querySelector('input[name="display-palette"]:checked')?.focus({preventScroll:true});
      });
    }
    panel.querySelector('.display-close').addEventListener('click',()=>panel.close());
    // A tap in the margin inside the card is not a click on the backdrop.
    let pressedOutside = false;
    const outside = e => { const b=panel.getBoundingClientRect(); return e.target===panel && (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom); };
    panel.addEventListener('pointerdown',e=>{ pressedOutside=outside(e); });
    panel.addEventListener('click',e=>{ if(pressedOutside && outside(e)) panel.close(); pressedOutside=false; });
    panel.addEventListener('close',()=>{
      window.removeEventListener('resize',positionPanel);
      opener?.setAttribute('aria-expanded','false');
      opener?.focus({preventScroll:true});
    });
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

  preferences?.addEventListener('change',event=>{
    const item=event.target;
    if(item.name==='me-palette')setChoice(key,valid(item.value));
    if(item.name==='me-finish'&&!reduced.matches)setChoice(finishKey,normalFinish(item.value));
  });
  for(const edit of document.querySelectorAll('.me-hub details.me-edit')){
    const dismiss=edit.querySelector('[data-me-cancel]');
    const form=edit.querySelector('form');
    if(!dismiss||!form)continue;
    dismiss.hidden=false;
    const reset=()=>{
      form.reset();
      const phone=form.querySelector('input[data-saved-phone]');
      if(phone){
        phone.value=phone.dataset.savedPhone;
        // Let the existing identity validator clear customValidity and its live region.
        phone.dispatchEvent(new Event('input',{bubbles:true}));
      }
      form.querySelector('.me-error')?.remove();
      for(const button of form.querySelectorAll('[data-password-toggle][aria-pressed="true"]'))button.click();
      for(const field of form.querySelectorAll('[autocomplete$="-password"]'))field.value='';
    };
    const close=()=>{reset();edit.open=false;edit.querySelector('summary').focus();};
    dismiss.addEventListener('click',close);
    edit.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&edit.open){e.preventDefault();close();}
    });
    edit.addEventListener('toggle',()=>{if(!edit.open)reset();});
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
  const compact = window.matchMedia('(max-width: 760px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const materials = document.querySelectorAll([
    '.public-header', '.workspace-chrome', '.content-header', '.content-sidebar', '.workspace-sidebar',
    '.lumina-loyalty > header', '.wallet-native > header', '[data-glass-cover]', '.mobile-shortcuts',
    '.display-panel', '.hero-actions a', '.access-submit'
  ].join(','));
  let frame = 0;
  let surface = null;
  let clientX = 0;
  let clientY = 0;

  function reflect() {
    frame = 0;
    const rect = surface.getBoundingClientRect();
    if (!rect.width) return;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = rect.height ? Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)) : .5;
    if (surface.hasAttribute('data-glass-cover')) {
      surface.style.setProperty('--lens-rise', ((y - .5) * 8).toFixed(1) + 'px');
      surface.style.setProperty('--prism-angle', ((x - .5) * 12).toFixed(1) + 'deg');
      surface.style.setProperty('--lens-shift', ((x - .5) * Math.min(18, rect.width * .035)).toFixed(1) + 'px');
    } else {
      surface.style.setProperty('--glass-y', (y * 100).toFixed(1) + '%');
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
    surface.style.removeProperty('--glass-y');
    surface = null;
  }
  function move(event) {
    // On phones the two desktop bars are display:contents. Their parent paints the lens.
    const target = event.target.closest('.site-header,.workspace-topbar');
    const layer = target && !compact.matches ? target : event.currentTarget;
    if (surface !== layer) { clear(); surface = layer; }
    clientX = event.clientX;
    clientY = event.clientY;
    if (!frame) frame = window.requestAnimationFrame(reflect);
  }
  function followPreference() {
    clear();
    const listen = !reducedMotion.matches && root.dataset.material !== 'solid' ? 'addEventListener' : 'removeEventListener';
    for (const element of materials) {
      for (const type of ['pointerdown','pointermove']) element[listen](type,move,{passive:true});
      for (const type of ['pointerleave','pointercancel','pointerup']) element[listen](type,clear);
    }
  }
  reducedMotion.addEventListener('change', followPreference);
  refreshMaterial = followPreference;
  followPreference();

  // The public navigation has variable-width links. Only measure when a different
  // link receives the pointer or focus, never on every movement.
  const nav = document.querySelector('.agency-home .desktop-nav');
  if (nav) {
    const place = event => {
      const link = event.target.closest('a');
      if (!link || (event.type === 'focusin' && !link.matches(':focus-visible'))) return;
      nav.style.setProperty('--item-start', link.offsetLeft + 'px');
      nav.style.setProperty('--item-size', link.offsetWidth + 'px');
      nav.classList.add('has-lens');
    };
    const hide = () => nav.classList.remove('has-lens');
    nav.addEventListener('pointerover', place);
    nav.addEventListener('pointerleave', hide);
    nav.addEventListener('focusin', place);
    nav.addEventListener('focusout', event => { if (!nav.contains(event.relatedTarget)) hide(); });
    window.addEventListener('resize', hide);
  }

  // Keep native links (keyboard, tap and context menu). A deliberate horizontal
  // drag of the selected lens previews the destination; only release commits it.
  const dock = document.querySelector('.mobile-shortcuts');
  if (dock && dock.children.length > 1) {
    // Labels have different widths. Keep the lens on its real target even after zoom or a font change.
    const links=Array.from(dock.children);
    const selected=dock.querySelector('a[aria-current]');
    function align(){
      const width=selected?.offsetWidth;
      if(!width)return;
      const offset=selected.offsetLeft-links[0].offsetLeft;
      dock.style.setProperty('--dock-offset',offset+'px');
      dock.style.setProperty('--dock-width',width+'px');
      dock.classList.add('has-target');
    }
    if(selected){
      if(typeof ResizeObserver==='function'){
        // ResizeObserver gives us the first measurement before paint. Reading
        // dimensions here would lay out the whole page during theme startup.
        const sizes=new ResizeObserver(align);
        for(const link of links)sizes.observe(link);
      }else{
        window.addEventListener('resize',align);
        align();
      }
    }
    let drag;
    function reset() {
      drag = null;
      dock.classList.remove('is-sliding');
      dock.style.removeProperty('--slide-x');
      dock.style.removeProperty('--slide-width');
      dock.querySelector('[data-over]')?.removeAttribute('data-over');
    }
    dock.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return reset();
      if (event.button || event.pointerType === 'mouse' ||
          !event.target.closest('a[aria-current]') || event.ctrlKey || event.metaKey) return;
      const inset=dock.getBoundingClientRect().left+dock.clientLeft;
      const boxes=links.map(link=>({link,left:inset+link.offsetLeft,width:link.offsetWidth}));
      drag = {id:event.pointerId, x:event.clientX, y:event.clientY, boxes, active:false};
    });
    dock.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      if (!drag.active) {
        if (Math.abs(event.clientY - drag.y) > 9) return reset();
        if (Math.abs(event.clientX - drag.x) < 10) return;
        dock.setPointerCapture(event.pointerId);
        dock.classList.add('is-sliding');
        drag.active = true;
      }
      const {boxes}=drag,last=boxes[boxes.length-1],start=boxes[0].left;
      const {width,link}=boxes.find(box=>event.clientX<box.left+box.width)||last;
      const x=Math.max(0,Math.min(event.clientX-start-width/2,last.left+last.width-start-width));
      if (link !== drag.link) {
        drag.link?.removeAttribute('data-over');
        drag.link = link;
        link.setAttribute('data-over','');
        dock.style.setProperty('--slide-width',width+'px');
      }
      dock.style.setProperty('--slide-x', x.toFixed(1)+'px');
    }, {passive:true});
    dock.addEventListener('pointerup', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const link = drag.active && document.elementFromPoint(event.clientX,event.clientY)?.closest('.mobile-shortcuts > a');
      reset();
      if (link && !link.hasAttribute('aria-current')) link.click();
    });
    dock.addEventListener('lostpointercapture', event => {
      if (event.target === dock) reset();
    });
    for (const type of ['pointercancel','contextmenu']) {
      dock.addEventListener(type, reset);
    }
    window.addEventListener('pagehide', reset);
  }
})();

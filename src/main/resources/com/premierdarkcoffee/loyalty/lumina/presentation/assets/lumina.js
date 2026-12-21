'use strict';

for (const panel of document.querySelectorAll('[data-request-form]')) {
  const formats = JSON.parse(panel.dataset.formats);
  const channel = panel.querySelector('[name=channel]');
  const service = panel.querySelector('[name=service]');
  const type = panel.querySelector('[name=type]');
  const allChannels = Array.from(channel.options, option => [option.value,option.textContent]);
  const videoChannels = ['SOCIAL'];
  const sync = () => {
    const previousChannel = channel.value;
    const allowed = allChannels.filter(([key]) => type.value !== 'VISIT' || videoChannels.includes(key));
    if (channel.options.length !== allowed.length) {
      channel.replaceChildren(...allowed.map(([key,title])=>new Option(title,key,false,key===previousChannel)));
    }
    const previous = service.value;
    const choices = formats[channel.value] || [];
    service.replaceChildren(...choices.map(([key,title]) => new Option(title,key,false,key === previous)));
    const visits = panel.querySelector('[data-visit]');
    const quantity = panel.querySelector('[data-quantity]');
    if (visits) visits.hidden = type.value !== 'VISIT';
    if (quantity) quantity.hidden = type.value === 'VISIT';
  };
  channel.addEventListener('change',sync);
  type.addEventListener('change',sync);
  sync();
}

const navigationButton=document.querySelector('.menu-toggle');
if(navigationButton){
  const nav=document.getElementById(navigationButton.getAttribute('aria-controls'));
  const backdrop=document.querySelector('.navigation-backdrop'),close=nav?.querySelector('.navigation-close');
  const background=[...document.querySelectorAll('main,.workspace-topbar,footer')];
  const media=window.matchMedia?.('(max-width:760px)');
  const isMobile=()=>media?media.matches:window.innerWidth<=760;
  const setOpen=(open,restore=true)=>{
    navigationButton.setAttribute('aria-expanded',String(open));document.body.classList.toggle('nav-open',open);
    if(backdrop)backdrop.hidden=!open;
    for(const node of background)node.inert=open;
    if(open)close?.focus();else if(restore)navigationButton.focus();
  };
  navigationButton.addEventListener('click',()=>setOpen(navigationButton.getAttribute('aria-expanded')!=='true'));
  close?.addEventListener('click',()=>setOpen(false));backdrop?.addEventListener('click',()=>setOpen(false));
  nav?.addEventListener('click',event=>{if(event.target.closest('a')&&document.body.classList.contains('nav-open'))setOpen(false);});
  document.addEventListener('keydown',event=>{
    if(!document.body.classList.contains('nav-open'))return;
    if(event.key==='Escape'){event.preventDefault();setOpen(false);}
    if(event.key==='Tab'&&nav){
      const focusable=[...nav.querySelectorAll('*')].filter(e=>e.tabIndex>=0&&!e.disabled&&e.type!=='hidden'&&!e.closest('[hidden]'));
      const first=focusable[0],last=focusable.at(-1),outside=!nav.contains(document.activeElement);
      if(event.shiftKey&&(document.activeElement===first||outside)){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||outside)){event.preventDefault();first?.focus();}
    }
  });
  media?.addEventListener('change',()=>{if(!isMobile())setOpen(false,false);});
  window.addEventListener('pageshow',()=>setOpen(false,false));
}
// Reveal optional controls before the browser focuses an invalid field.
document.addEventListener('invalid',event=>{
  for(let parent=event.target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
},true);
// Run after form-level validators, so a cancelled submission remains editable.
const pendingButtons = new WeakMap();
const restoreForm = form => {
  delete form.dataset.busy;
  form.removeAttribute('aria-busy');
  const saved = pendingButtons.get(form);
  if (saved) {
    saved.button.textContent = saved.caption;
    saved.button.disabled = saved.disabled;
    pendingButtons.delete(form);
  }
};
document.addEventListener('submit', event => {
  const form = event.target;
  if (form.closest('#wallet-workspace #app') || !form.matches('form[method="post"]') || event.defaultPrevented) return;
  if (form.dataset.busy === 'yes') { event.preventDefault(); return; }
  form.dataset.busy = 'yes';
  form.setAttribute('aria-busy', 'true');
  const button = event.submitter || form.querySelector('button[type="submit"],button:not([type])');
  if (button) {
    pendingButtons.set(form, {button,caption:button.textContent,disabled:button.disabled});
    button.textContent = button.dataset.pendingLabel || 'Guardando…';
    // Keep named submitters in the submitted payload.
    if (!button.name) button.disabled = true;
  }
});
window.addEventListener('pageshow', () => {
  for (const form of document.querySelectorAll('form[data-busy]')) restoreForm(form);
  // Returning to a cached review never counts as fresh consent.
  for(const confirm of document.querySelectorAll('.sc-decision-form input[name="confirm"]'))confirm.checked=false;
});

for(const form of document.querySelectorAll('form.wallet-trial-pause')){
  const options=form.querySelectorAll('input[type="radio"]');
  if(!options.length)continue;
  const button=form.querySelector('button[type="submit"]');
  const update=()=>{if(!form.dataset.busy)button.disabled=!form.querySelector('input[type="radio"]:checked');};
  form.addEventListener('change',update);
  window.addEventListener('pageshow',update);
  update();
}

// Drafts stay in the current page only; never persist customer details in storage.
const draftForms = new Map();
// A server-rendered answer is an unsent draft recovered after an error.
// Compare just that one field with an empty editor. Keep every other saved
// value (including the reply option) and the actual draft unchanged.
const draftSignature = (form,empty) => {
  const fields=new FormData(form);
  if(empty?.name&&fields.has(empty.name))fields.set(empty.name,'');
  return JSON.stringify([...fields].filter(([name,value]) =>
    name !== '_csrf' && !name.startsWith('catalog_') && !((name === 'moment' || name === 'preferred') && value === '')));
};
function protectDraft(form) {
  if (form.matches('[data-team-form],#assistant-preview') || form.querySelector('input[type="password"]')) return;
  const booking=form.matches('.ag-form:is([action="/bookings/create"],[action="/bookings/move"],[action="/bookings/block"])');
  if (!booking && !form.matches('.correction-form,.ai-return-settings') && !form.querySelector('textarea,[data-request-composer],[data-package-quantity]')) return;
  const reply=form.querySelector('textarea#case-reply,textarea#chat-reply');
  let original = draftSignature(form,reply);
  if(reply?.value)draftForms.set(form,original);
  form.addEventListener('lumina-draft-saved',()=>{original=draftSignature(form);draftForms.delete(form);});
  const mark = () => {
    if (draftSignature(form) !== original) draftForms.set(form, original);
    else draftForms.delete(form);
  };
  form.addEventListener('input', mark);
  form.addEventListener('change', mark);
}
for (const form of document.querySelectorAll('form[method="post"]'))protectDraft(form);
for(const eventName of ['lumina:chat','lumina:agenda'])document.addEventListener(eventName,event=>{
  for(const form of draftForms.keys())if(!form.isConnected)draftForms.delete(form);
  for(const form of event.target.querySelectorAll('form[method="post"]'))protectDraft(form);
});
const otherDrafts=new Set();
const heldAnswer=document.querySelector(':is(.ia-history,.web-desk) textarea[readonly][name=draft]');
if(heldAnswer&&!heldAnswer.form)otherDrafts.add(()=>heldAnswer.isConnected&&Boolean(heldAnswer.value));
const hasDrafts=()=>[...draftForms].some(([form,original])=>
  form.isConnected && form.dataset.busy!=='yes' && draftSignature(form)!==original) ||
  [...otherDrafts].some(changed=>changed());
function draftDestination(event) {
  if(event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.altKey)return null;
  const link=event.target.closest?.('a[href]');
  if(!link || link.hasAttribute('download') || (link.target && link.target!=='_self') ||
      link.matches('[aria-haspopup="dialog"]') ||
      (link.matches('.personal-tasks .personal-edit') && document.querySelector('[data-task-entry][aria-haspopup="dialog"]')))return null;
  const url=new URL(link.href,location.href);
  if(url.origin!==location.origin || !['https:','http:'].includes(url.protocol))return null;
  if(url.pathname===location.pathname && url.search===location.search && link.getAttribute('href').includes('#'))return null;
  return url;
}
let checkingDrafts=false,approvedDeparture=false;
window.addEventListener('beforeunload',event=>{
  if(approvedDeparture){approvedDeparture=false;return;}
  if(hasDrafts()){event.preventDefault();event.returnValue='';}
});
window.addEventListener('pageshow',()=>{approvedDeparture=false;checkingDrafts=false;});
async function leaveWithDrafts(url,reason='',depart) {
  if(checkingDrafts||url.origin!==location.origin||!['https:','http:'].includes(url.protocol))return;
  checkingDrafts=true;
  try {
    if(reason || hasDrafts()){
      const message=reason||'Los cambios que aún no guardaste se perderán si sales de esta página.';
      const discard=window.luminaConfirmDiscard ?
        await window.luminaConfirmDiscard(message) : window.confirm(message+' ¿Descartar y salir?');
      if(!discard)return;
      // Let this navigation through once. Retain the draft in case the
      // browser cancels navigation or restores the page from its history.
      approvedDeparture=true;
    }
    depart?.();
    location.assign(url.href);
  } finally {
    checkingDrafts=false;
    setTimeout(()=>{approvedDeparture=false;},0);
  }
}
window.luminaDraftExit={changed:hasDrafts,destination:draftDestination,leave:leaveWithDrafts,track:check=>otherDrafts.add(check)};
document.addEventListener('click',event=>{
  const url=draftDestination(event);
  if(!url||!hasDrafts())return;
  event.preventDefault();
  leaveWithDrafts(url);
});

for(const form of document.querySelectorAll('form:has([name="term"])')) {
  if(form.querySelector('[data-offer-editor]'))continue;
  const term=form.querySelector('[name="term"]');
  const sync=()=>{for(const code of ['LOGO','IDENTITY','BRAND_GUIDE']){const field=form.elements[code];if(field){field.disabled=term.value==='MONTHLY';field.closest('label').hidden=field.disabled;}}};
  term.addEventListener('change',sync);sync();
}

for(const form of document.querySelectorAll('form:has([name="individual_service"])')) {
  const service=form.querySelector('[name=individual_service]'),term=form.querySelector('[name=term]');
  const sync=()=>{const brand=['LOGO','IDENTITY','BRAND_GUIDE'].includes(service.value);const monthly=term.querySelector('option[value=MONTHLY]');monthly.disabled=brand;if(brand)term.value='ONE_OFF';};
  service.addEventListener('change',sync);sync();
}

// The empty status in a form is reserved for the next validation failure.
const validationMessage=[...document.querySelectorAll('[role=alert]')].find(node=>
  !node.closest('[hidden],[inert]')&&node.textContent.trim());
if(validationMessage){validationMessage.tabIndex=-1;validationMessage.focus();}

// This finder filters authorized navigation only. It has no network or storage access.
for(const box of document.querySelectorAll('.navigation-find')) {
  const nav=box.parentElement,input=box.querySelector('[data-nav-search]'),clear=box.querySelector('[data-nav-clear]'),result=box.querySelector('[data-nav-result]');
  const links=[...nav.children].filter(e=>e.matches('a[href]'));
  const headings=[...nav.children].filter(e=>e.matches('.nav-label'));
  const fold=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es').trim();
  const aliases={
    '/assistant':'whatsapp chat web conversaciones ficha asistente',
    '/admin/assistant':'whatsapp chat web conversaciones asistente',
    '/admin/agenda-google':'disponibilidad agenda calendario reservas',
    '/bookings':'disponibilidad reservas turnos citas horarios cupos google calendar calendario',
    '/requests':'bandeja solicitudes mensajes pendientes',
    '/wallet':'caja ventas clientes premios promociones registro qr tarjeta puntos',
    '/content':'redes videos publicaciones entregas correcciones',
    '/billing':'transferencias comprobantes saldo facturas',
    '/plans':'combos paquetes precios contratar'
  };
  const path=link=>link.pathname.replace(/^\/agency(?=\/)/,'');
  const plans=links.find(link=>path(link)==='/plans');
  const offer=plans&&!links.some(link=>['/assistant','/admin/assistant'].includes(path(link)));
  if(offer)aliases['/plans']+=' lumina ia whatsapp chat web asistente';
  const menu=links.map(link=>[link,fold(link.textContent+' '+(aliases[path(link)]||''))]);
  const filter=()=>{
    const words=fold(input.value).split(/\s+/).filter(Boolean);
    for(const [link,terms] of menu)link.hidden=!words.every(word=>terms.includes(word));
    for(const heading of headings){let next=heading.nextElementSibling,visible=false;while(next&&!next.matches('.nav-label')){if(links.includes(next)&&!next.hidden)visible=true;next=next.nextElementSibling;}heading.hidden=!!words.length&&!visible;}
    const count=links.filter(e=>!e.hidden).length;
    result.textContent=words.length?(count?count+' sección'+(count===1?'':'es'):'No encontramos esa sección.'):'';
    if(words.length&&count===1&&offer&&!plans.hidden&&words.some(word=>['whatsapp','chat','lumina','ia','asistente'].includes(word)))
      result.textContent='Consulta los planes de Lúmina IA.';
    clear.hidden=!words.length;
  };
  box.hidden=false;input.addEventListener('input',filter);
  clear.addEventListener('click',()=>{input.value='';filter();input.focus();});
  input.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||event.metaKey||event.ctrlKey||event.altKey)return;
    if(event.key==='Escape'&&input.value){event.preventDefault();event.stopPropagation();input.value='';filter();}
    else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();links.filter(link=>!link.hidden).at(event.key==='ArrowUp'?-1:0)?.focus();
    }
    else if(event.key==='Enter'&&input.value.trim()){event.preventDefault();links.find(link=>!link.hidden)?.click();}
  });
  nav.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||
      !input.value||!['ArrowUp','ArrowDown','Home','End','Escape'].includes(event.key))return;
    const shown=links.filter(link=>!link.hidden),index=shown.indexOf(event.target);
    if(index<0)return;
    event.preventDefault();event.stopPropagation();
    const next=event.key==='End'?shown.at(-1):event.key==='Home'?shown[0]:
      event.key==='Escape'?null:shown[index+(event.key==='ArrowUp'?-1:1)];
    (next||input).focus();
  });
  window.addEventListener('pageshow',filter);
}

// Password visibility is temporary and never written to browser storage.
for(const toggle of document.querySelectorAll('[data-password-toggle]')) {
  const field=document.getElementById(toggle.getAttribute('aria-controls'));
  if(!field||field.type!=='password')continue;
  const caption=toggle.getAttribute('aria-label').replace(/^Mostrar /,'');
  const setVisible=visible=>{
    field.type=visible?'text':'password';toggle.textContent=visible?'Ocultar':'Mostrar';
    toggle.setAttribute('aria-pressed',String(visible));toggle.setAttribute('aria-label',(visible?'Ocultar ':'Mostrar ')+caption);
  };
  toggle.hidden=false;
  toggle.addEventListener('click',()=>setVisible(field.type==='password'));
  field.form?.addEventListener('submit',()=>setVisible(false));
  window.addEventListener('pageshow',()=>setVisible(false));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)setVisible(false);});
}

for(const form of document.querySelectorAll('form.courtesy-display')) {
  const notice=form.closest('.courtesy-notice');
  const toggle=form.querySelector('.courtesy-toggle');
  const details=document.getElementById(toggle.getAttribute('aria-controls'));
  const error=notice.querySelector('.courtesy-error');
  function showCompact(compact) {
    notice.dataset.compact=String(compact);
    details.hidden=compact;
    toggle.setAttribute('aria-expanded',String(!compact));
    form.elements.compact.value=compact?'0':'1';
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(form.getAttribute('aria-busy')==='true')return;
    const previous=notice.dataset.compact==='true';
    const body=new URLSearchParams(new FormData(form));
    form.setAttribute('aria-busy','true');
    toggle.setAttribute('aria-disabled','true');
    error.textContent='';
    showCompact(body.get('compact')==='1');
    try {
      const response=await fetch(form.action,{method:'POST',headers:{Accept:'application/json'},body,keepalive:true});
      if(!response.ok)throw new Error();
      const {compact}=await response.json();
      if(typeof compact!=='boolean')throw new Error();
      showCompact(compact);
    } catch {
      showCompact(previous);
      error.textContent='No se pudo guardar esta vista. Vuelve a intentarlo.';
    } finally {
      toggle.removeAttribute('aria-disabled');
      form.removeAttribute('aria-busy');
    }
  });
}

for(const field of document.querySelectorAll('[data-video-quantity]')){
  const total=field.form.querySelector('[data-video-total]');
  const update=()=>{
    const n=field.valueAsNumber;
    total.textContent=Number.isSafeInteger(n)&&n>0?n+' × $10 = '+new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'}).format(n*10):'Cada video cuesta $10.';
  };
  field.addEventListener('input',update);
  update();
}


// Count the same UTF-16 units as native maxlength and server validation, including pasted content.
(() => {
  const update=field=>{
    const meter=field?.nextElementSibling;
    if(!meter?.matches('small.field-counter')||typeof field.value!=='string')return;
    meter.querySelector('[data-paste-feedback]')?.remove();
    const used=field.value.length;
    if(meter.firstElementChild.textContent!==String(used))meter.firstElementChild.textContent=String(used);
    // A full RUC or cédula is expected. Its length is not a warning.
    const fixed=field.matches('[data-identity="document"],[data-identity="ruc"],[name="document"][inputmode="numeric"]');
    meter.classList.toggle('near-limit',!fixed&&used>=field.maxLength*.9);
    const remaining=Math.max(0,field.maxLength-used);
    const title=remaining+(remaining===1?' carácter disponible':' caracteres disponibles');
    if(meter.title!==title)meter.title=title;
  };
  const refresh=()=>document.querySelectorAll('.field-counter').forEach(el=>update(el.previousElementSibling));
  document.addEventListener('paste',e=>{
    const field=e.target,meter=field?.nextElementSibling;
    if(e.defaultPrevented||!meter?.matches('small.field-counter')||field.selectionStart==null)return;
    let pasted=e.clipboardData?.getData('text/plain');
    if(!pasted)return;
    pasted=pasted.replace(/\r\n?|\n/g,field.tagName==='TEXTAREA'?'\n':'');
    const available=field.maxLength-field.value.length+(field.selectionEnd-field.selectionStart);
    if(pasted.length<=available)return;
    // Leave the original value and clipboard intact instead of silently saving part of a menu.
    e.preventDefault();
    update(field);
    const warning=document.createElement('strong');
    warning.dataset.pasteFeedback='';
    warning.setAttribute('role','alert');
    warning.textContent=' · No se pegó el texto. Excede el límite por '+(pasted.length-available)+
      (pasted.length-available===1?' carácter.':' caracteres.');
    meter.append(warning);
  });
  document.addEventListener('input',e=>update(e.target));
  document.addEventListener('reset',()=>setTimeout(refresh,0));
  window.addEventListener('pageshow',refresh);
  refresh();
})();

(() => {
  const form=document.getElementById('assistant-profile');
  if (!form) return;
  const status=document.getElementById('assistant-draft-status');
  const version=form.elements.sheet_revision;
  function pricePreview(prices) {
    const panel=form.querySelector('[data-prices]');
    if(!panel||!Array.isArray(prices?.entries))return;
    const rows=prices.entries.map(line=>{
      const row=document.createElement('li');
      row.textContent=line;
      return row;
    });
    panel.querySelector('ul').replaceChildren(...rows);
    panel.querySelector('span').textContent=String(rows.length);
    panel.hidden=!rows.length;
    form.querySelector('[data-empty-prices]').hidden=Boolean(rows.length);
    form.querySelector('[data-price-rule]').hidden=!prices.team;
  }
  const keys=['offering','details','voice','escalation'];
  const signature=()=>JSON.stringify(keys.map(name=>form.elements[name].value));
  let saved=status.hasAttribute('data-unsaved')?null:signature();
  let timer=0,pending=null,submitting=false,waitingSubmit=false,navigating=false,conflict=false;
  const change=()=>{if (!conflict) {status.textContent='Cambios sin guardar.';clearTimeout(timer);timer=setTimeout(save,700);}};
  async function save() {
    clearTimeout(timer);
    if (submitting || pending || conflict || saved===signature()) return;
    const sent=signature();
    const body=new URLSearchParams(new FormData(form));
    status.textContent='Guardando borrador…';
    let ok=false;
    pending=(async()=>{
      try {
        const response=await fetch('/assistant/draft',{method:'POST',body,keepalive:body.toString().length<60_000,credentials:'same-origin',headers:{Accept:'application/json'}});
        if(response.status===409) conflict=true;
        if(!response.ok) throw new Error();
        const reply=await response.json();
        if(!Number.isSafeInteger(reply.sheetRevision))throw new Error();
        version.value=String(reply.sheetRevision);saved=sent;ok=true;
        if (saved===signature()) {
          pricePreview(reply.prices);
          status.textContent='Borrador guardado.';
          form.dispatchEvent(new Event('lumina-draft-saved'));
        }
      } catch {
        status.textContent=conflict?'La ficha cambió en otra pestaña. Envía el formulario para comparar las versiones.':'No se pudo guardar el borrador. Tus cambios siguen en esta página.';
      }
    })();
    await pending;pending=null;
    if(ok && !submitting && saved!==signature())change();
  }
  form.addEventListener('input',change);
  if (saved===null) change();
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
  document.addEventListener('click',async event=>{
    const link=event.target.closest('a[href]');
    if (event.defaultPrevented || !link || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        link.target==='_blank' || link.hasAttribute('download') || submitting || (!pending && saved===signature())) return;
    const url=new URL(link.href,location.href);
    if (url.origin!==location.origin || url.pathname===location.pathname && url.search===location.search) return;
    event.preventDefault();
    if (navigating) return;
    navigating=true;
    try {
      if (pending) await pending;
      await save();
      if (saved===signature() || window.confirm('El borrador sigue sin guardarse. ¿Quieres salir igualmente?')) location.assign(url.href);
    } finally {navigating=false;}
  },true);
  form.addEventListener('submit',event=>{
    clearTimeout(timer);
    if (submitting || waitingSubmit) {event.preventDefault();return;}
    if (!pending) {submitting=true;return;}
    event.preventDefault();
    const submitter=event.submitter;
    waitingSubmit=true;
    pending.finally(()=>{waitingSubmit=false;if(submitter)form.requestSubmit(submitter);else form.requestSubmit();});
  });
  window.addEventListener('pageshow',()=>{submitting=false;waitingSubmit=false;navigating=false;});
})();

(() => {
  const form=document.getElementById('assistant-profile');
  if (!form) return;
  const status=document.getElementById('assistant-draft-status');
  const version=form.elements.sheet_revision;
  function pricePreview(prices) {
    const panel=form.querySelector('[data-prices]');
    if(!panel||!Array.isArray(prices?.entries))return;
    const rowFor=line=>{
      const row=document.createElement('li');
      row.textContent=line;
      return row;
    };
    const conflicts=form.querySelector('[data-price-conflicts]');
    conflicts.hidden=!prices.conflicts?.length;
    conflicts.querySelector('ul').replaceChildren(...(prices.conflicts||[]).map(rowFor));
    const rows=prices.entries.map(rowFor);
    panel.querySelector('ul').replaceChildren(...rows);
    panel.querySelector('span').textContent=String(rows.length);
    panel.hidden=!rows.length;
    form.querySelector('[data-empty-prices]').hidden=Boolean(rows.length);
    form.querySelector('[data-price-rule]').hidden=!prices.team;
  }
  const keys=['offering','details','voice','escalation'];
  const signature=()=>JSON.stringify(keys.map(name=>form.elements[name].value));
  let saved=status.hasAttribute('data-unsaved')?null:signature();
  const line=status.parentElement,retry=line.querySelector('[data-retry-draft]');
  const compare=line.querySelector('[data-compare-draft]');
  const send=form.querySelector('button[name=intent][value=submit]');
  let timer=0,pending=null,submitting=false,waitingSubmit=false,navigating=false,conflict=false;
  function report(stage,copy) {
    line.dataset.stage=stage;
    if(status.textContent!==copy)status.textContent=copy;
    retry.hidden=stage!=='error';
    compare.hidden=stage!=='conflict';
    send.disabled=conflict;
  }
  function acknowledge() {
    report('saved','Borrador guardado.');
    form.dispatchEvent(new Event('lumina-draft-saved'));
  }
  function change() {
    clearTimeout(timer);
    if(conflict||submitting)return;
    if(!pending&&saved===signature()){acknowledge();return;}
    report('changed','Cambios sin guardar.');
    timer=setTimeout(save,700);
  }
  async function save() {
    clearTimeout(timer);
    if(pending)return pending;
    if(submitting||conflict||saved===signature())return;
    const sent=signature();
    const body=new URLSearchParams(new FormData(form));
    const abort=new AbortController(),limit=setTimeout(()=>abort.abort(),15000);
    report('saving','Guardando borrador…');
    pending=(async()=>{
      try {
        const response=await fetch('/assistant/draft',{method:'POST',body,signal:abort.signal,
          keepalive:body.toString().length<60_000,credentials:'same-origin',headers:{Accept:'application/json'}});
        if(response.status===409)conflict=true;
        if(!response.ok)throw new Error();
        const reply=await response.json();
        if(!Number.isSafeInteger(reply.sheetRevision))throw new Error();
        version.value=String(reply.sheetRevision);
        saved=sent;
        if(saved===signature()){
          pricePreview(reply.prices);
          acknowledge();
        }
      }catch{
        // A lost response may have arrived at the server. A retry reuses the original revision.
        saved=null;
        if(conflict)report('conflict','La ficha cambió en otra pestaña. Compara los textos antes de continuar.');
        else report('error','No se pudo confirmar el guardado. Tu texto sigue aquí.');
      }finally{clearTimeout(limit);}
    })();
    await pending;
    pending=null;
    if(!submitting&&!conflict&&sent!==signature())change();
  }
  // Wait for the pending revision, then save any edits made while it was in flight.
  async function flush() {
    if(pending)await pending;
    if(!conflict&&saved!==signature())await save();
    return !conflict&&!pending&&saved===signature();
  }
  form.addEventListener('lumina-prepare-preview',event=>{event.detail.saving=flush();});
  retry.addEventListener('click',save);
  compare.addEventListener('click',()=>form.requestSubmit(form.querySelector('button[name=intent][value=draft]')));
  form.elements.voice.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();form.elements.escalation.focus();}
  });
  for(const pick of document.querySelectorAll('.ai-conflict [data-use-attempt]')) {
    const field=form.elements[pick.dataset.useAttempt];
    if(!field||!keys.includes(field.name))continue;
    pick.hidden=false;
    pick.addEventListener('click',()=>{
      field.value=pick.dataset.value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.focus();
    });
  }
  form.addEventListener('input',event=>{if(keys.includes(event.target.name))change();});
  if(saved===null)change();
  else if(status.textContent)line.dataset.stage='saved';
  document.addEventListener('visibilitychange',()=>{if(document.hidden)save();});
  document.addEventListener('click',async event=>{
    const link=event.target.closest('a[href]');
    if(event.defaultPrevented||!link||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||
        link.target==='_blank'||link.hasAttribute('download')||submitting||(!pending&&saved===signature()))return;
    const url=new URL(link.href,location.href);
    if(url.origin!==location.origin||url.pathname===location.pathname&&url.search===location.search)return;
    event.preventDefault();
    if(navigating||waitingSubmit)return;
    navigating=true;
    try {
      if(await flush()||window.confirm('El borrador sigue sin guardarse. ¿Quieres salir igualmente?'))location.assign(url.href);
    }finally{navigating=false;}
  },true);
  form.addEventListener('submit',async event=>{
    clearTimeout(timer);
    const submitter=event.submitter;
    if(submitting||waitingSubmit||navigating||(conflict&&submitter?.value!=='draft')){event.preventDefault();return;}
    if(!pending){submitting=true;return;}
    event.preventDefault();
    waitingSubmit=true;
    await pending;
    waitingSubmit=false;
    if(conflict){compare.focus();return;}
    if(submitter)form.requestSubmit(submitter);else form.requestSubmit();
  });
  window.addEventListener('pageshow',()=>{submitting=false;waitingSubmit=false;navigating=false;});
})();

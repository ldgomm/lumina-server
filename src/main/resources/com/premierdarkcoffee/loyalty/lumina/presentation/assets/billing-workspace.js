(() => {
  document.querySelector('[data-print-receipt]')?.addEventListener('click', () => window.print());
  // Search is confined to this server-rendered page. Never send bank references to a URL or storage.
  const normal=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/(\d)\.(?=\d{3}(?:\.\d{3})*,\d{2}\b)/g,'$1').replace(/(\d),(?=\d)/g,'$1.')
    .replace(/\$\s*(?=\d)/g,'').replace(/\s+/g,' ').trim();
  const month=new Intl.DateTimeFormat('es-EC',{month:'long',timeZone:'UTC'});
  function searchable(item){
    // Keep the search independent from action labels, drafts, confirmation forms and picker options.
    const words=[];
    const nodes=document.createTreeWalker(item,NodeFilter.SHOW_TEXT);
    const times=(item.dataset.dates||'').split(' ').filter(Boolean);
    for(let node=nodes.nextNode();node;node=nodes.nextNode()){
      if(!node.parentElement.closest('form,summary,a:not([data-entry]),[data-ledger-action]'))words.push(node.data);
    }
    for(const iso of times){
      const [y,m,d]=iso.split('-');
      words.push(iso,d+'/'+m+'/'+y,Number(d)+'/'+Number(m)+'/'+y,month.format(new Date(iso)));
    }
    return normal(words.join(' '));
  }
  for(const region of document.querySelectorAll('[data-ledger]')){
    const tools=region.querySelector('[data-ledger-tools]');
    if(!tools)continue;
    const list=Array.from(region.querySelectorAll('[data-entry]'),item=>({item,kind:item.dataset.entry}));
    const filters=Array.from(tools.querySelectorAll('[data-filter]'));
    const clear=tools.querySelector('[data-clear]'),search=tools.querySelector('input');
    const result=tools.querySelector('[data-match]'),hint=result.textContent;
    let state='all';
    function match(){
      const words=normal(search.value).split(' ').filter(Boolean);
      const counts=new Map();
      let count=0,all=0;
      for(const row of list){
        if(words.length)row.text??=searchable(row.item);
        const matches=words.every(word=>/^\d+\.\d\d$/.test(word)
          ? (' '+row.text+' ').includes(' '+word+' ') : row.text.includes(word));
        if(matches){
          all++;
          counts.set(row.kind,(counts.get(row.kind)||0)+1);
        }
        const hide=!matches||(state!=='all'&&state!==row.kind);
        if(row.item.hidden!==hide)row.item.hidden=hide;
        if(!hide)count++;
      }
      for(const f of filters){
        const key=f.dataset.filter;
        f.setAttribute('aria-pressed',String(state===key));
        f.querySelector('span').textContent=key==='all'?all:(counts.get(key)||0);
      }
      clear.hidden=!words.length&&state==='all';
      const message=count?count+' de '+list.length+' en esta página':
        all?'Sin coincidencias con este estado. Prueba con «Todo».':'Sin coincidencias en esta página.';
      result.textContent=clear.hidden?hint:message;
    }
    for(const f of filters)f.addEventListener('click',()=>{state=f.dataset.filter;match();});
    clear.addEventListener('click',()=>{search.value='';state='all';match();search.focus();});
    search.addEventListener('input',match);
    search.addEventListener('keydown',event=>{if(event.key==='Escape'&&search.value){event.preventDefault();search.value='';match();}});
    window.addEventListener('pageshow',match);
    tools.hidden=false;
    match();
  }

  for (const form of document.querySelectorAll('.transfer-form, .transfer-review form')) {
    const submit = form.querySelector('button[type="submit"]');
    const help = form.querySelector('[data-transfer-amount-help]');
    const hint = help?.textContent;
    const report=form.closest('.pay-report');
    const quick=report?.querySelector('.pay-quick'),calc=report?.querySelector('.pay-calc');
    const inline=form.querySelector('.pay-inline');
    const available=Number(report?.dataset.available);
    const currency=report&&/^[A-Z]{3}$/.test(report.dataset.currency)?report.dataset.currency:'USD';
    const formatter=new Intl.NumberFormat('es-EC',{style:'currency',currency});
    const display=cents=>formatter.format(cents/100);
    if(quick){
      const input=form.elements.namedItem('amount');
      let draft='';
      quick.querySelector('[data-use-full]').addEventListener('click',()=>{
        if(input.value&&(quick.querySelector('[data-use-part]').getAttribute('aria-pressed')==='true'))draft=input.value;
        input.value=(Number(input.dataset.transferMaximum)/100).toFixed(2);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      });
      quick.querySelector('[data-use-part]').addEventListener('click',()=>{
        if(quick.querySelector('[data-use-full]').getAttribute('aria-pressed')==='true')input.value=draft;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.focus();
        input.select();
      });
      quick.hidden=false;
    }
    function update() {
      const field = form.elements.namedItem('amount');
      if (field) {
        const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(field.value);
        const cents = match ? Number(match[1])*100 + Number((match[2]||'').padEnd(2,'0')) : 0;
        const limit = field.dataset.transferLimitLabel;
        let error = '';
        if (field.value && !cents) error = 'Escribe un importe mayor que cero.';
        else if (cents>Number(field.dataset.transferMaximum)) error = limit ? 'Puedes informar hasta '+limit+'.' : 'El importe supera el saldo disponible.';
        if(calc){
          const valid=!error&&cents>0&&Number.isSafeInteger(available)&&cents<=available;
          calc.hidden=false;
          calc.querySelector('[data-preview]').textContent=valid?display(cents):'—';
          const rest=calc.querySelector('[data-remainder]');
          const next=valid?display(available-cents):'—';
          if(rest.textContent!==next)rest.textContent=next;
          if(inline){
            inline.hidden=!valid;
            inline.querySelector('b').textContent=next;
          }
          if(quick){
            const full=valid&&cents===Number(field.dataset.transferMaximum);
            quick.querySelector('[data-use-full]').setAttribute('aria-pressed',String(full));
            quick.querySelector('[data-use-part]').setAttribute('aria-pressed',String(!full));
          }
        }
        field.setCustomValidity(error);
        if (help && help.textContent !== (error || hint)) help.textContent = error || hint;
        if (error) field.setAttribute('aria-invalid','true');
        else field.removeAttribute('aria-invalid');
      }
      const reference = form.elements.namedItem('reference');
      if (reference) reference.setCustomValidity(reference.value && !reference.value.trim() ? 'Escribe la referencia de tu banco.' : '');
      const reason = form.elements.namedItem('reason');
      if (reason) reason.setCustomValidity(reason.value && reason.value.trim().length<5 ? 'Escribe un motivo de al menos cinco caracteres.' : '');
      submit.disabled = [...form.elements].some(control=>control.willValidate && !control.validity.valid);
    }
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    window.addEventListener('pageshow', update);
    update();
  }
})();

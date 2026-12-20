'use strict';
// Both counters use the same keyboard, range and correction behavior.
// The owner form still submits only the original, server-validated integer.
function videoCounter(field,buttons,update){
  const min=Number(field.min),max=Number(field.max),block=field.parentElement;
  const error=document.createElement('p');
  error.className='rate-error';
  error.id=field.id+'-error';
  error.setAttribute('role','status');
  error.hidden=true;
  block.parentElement.after(error);
  field.setAttribute('aria-describedby',error.id);
  const delta=button=>Number(button.dataset.step||button.dataset.mixStep);
  const clamp=value=>Math.max(min,Math.min(value,max));
  function render(){
    const valid=field.validity.valid,value=field.valueAsNumber;
    for(const button of buttons){
      button.hidden=false;
      button.disabled=valid&&(delta(button)>0?value>=max:value<=min);
    }
    if(valid)field.removeAttribute('aria-invalid');
    else field.setAttribute('aria-invalid','true');
    error.hidden=valid;
    error.textContent=valid?'':'Ingresa un número entero de '+min+' a '+max+' videos.';
  }
  for(const button of buttons)button.addEventListener('click',event=>{
    const value=field.valueAsNumber,up=delta(button)>0;
    const next=Number.isFinite(value)?clamp(up?Math.floor(value)+1:Math.ceil(value)-1):Math.max(min,up?1:0);
    field.value=String(next);
    update(button);
    if(button.disabled&&event.detail===0)field.focus({preventScroll:true});
  });
  function normalize(){
    if(field.validity.valid)field.value=String(field.valueAsNumber);
  }
  field.addEventListener('change',normalize);
  field.form?.addEventListener('submit',normalize);
  return render;
}

for(const deck of document.querySelectorAll('[data-rate-deck]')){
  const input=deck.querySelector('[name=quantity]'),output=deck.querySelector('output');
  const buttons=deck.querySelectorAll('[data-step]');
  const checked=key=>deck.querySelector('[name='+key+']:checked').value;
  const counter=videoCounter(input,buttons,update);
  function update(){
    const value=input.valueAsNumber;
    counter();
    output.value=input.validity.valid?'$'+(Number(output.dataset.unit)*value/100):'—';
    const submit=input.form?.querySelector('button.rate-cta');
    if(submit&&!input.form.dataset.busy)submit.disabled=!input.validity.valid;
    const link=deck.querySelector('[data-plan=SOCIAL] a.rate-cta');
    const guest=link?.getAttribute('href')?.startsWith('/register');
    if(link){
      if(guest)link.dataset.register='yes';
      link.setAttribute('aria-disabled',String(!input.validity.valid));
      if(!input.validity.valid)link.removeAttribute('href');
    }
    if(link&&input.validity.valid)link.href=link.dataset.register?'/register?pick=1-000-'+value:'/plans?kind=once&quantity='+value+'#prices';
  }
  input.addEventListener('input',update);
  function announce(event){
    const control=event?.target;
    if(control?.name==='rate-term'||control?.name==='cycle'){
      const other=control.name==='cycle'?'rate-term':'cycle';
      deck.querySelector('[name='+other+'][value="'+control.value+'"]').checked=true;
    }
    if(checked('rate-kind')==='mix'){
      deck.querySelector('[data-rate-updates]').textContent='Combina suscripciones y pagos únicos.';
      return;
    }
    const once=checked('rate-kind')==='once';
    deck.querySelector('[data-rate-updates]').textContent=once?'Pagos únicos. Contenido y diseño de marca.':
      Array.from(deck.querySelectorAll('[data-cycle="'+checked('rate-term')+'"] .rate-card'),c=>
        c.querySelector('h3').textContent+' '+c.querySelector('.rate-fig').textContent).join('. ');
  }
  for(const control of deck.querySelectorAll('[type=radio]'))control.addEventListener('change',announce);
  for(const link of document.querySelectorAll('[data-open-once]'))link.addEventListener('click',()=>{
    const target=deck.querySelector('[name=rate-kind][value=once]');
    target.checked=true;
    target.focus({preventScroll:true});
    announce();
  });
  const assistant=deck.querySelector('#plan-assistant');
  const monthly=()=>{
    const plans=deck.querySelector('[name=rate-kind][value=plans]');
    const term=deck.querySelector('[name=rate-term][value="1"]');
    if(!assistant||!plans||!term)return;
    plans.checked=true;
    term.checked=true;
    term.dispatchEvent(new Event('change',{bubbles:true}));
    assistant.focus({preventScroll:true});
    assistant.scrollIntoView({block:'start'});
  };
  deck.querySelector('.rate-month-only a[href$="#plan-assistant"]')?.addEventListener('click',event=>{
    if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    event.preventDefault();
    history.replaceState(history.state,'',event.currentTarget.href);
    monthly();
  });
  function reveal(){
    if(location.hash==='#plan-assistant'&&assistant&&!assistant.getClientRects().length)monthly();
  }
  window.addEventListener('hashchange',reveal);
  window.addEventListener('pageshow',reveal);
  connectSelection(deck,checked);
  window.addEventListener('pageshow',update);
  update();
}

// All prices come from the same server snapshot, in cents. The review recalculates each line.
function connectSelection(deck,checked){
  const panel=deck.querySelector('[data-combination]');
  if(!panel)return;
  const get=selector=>panel.querySelector(selector);
  const bill=get('.mix-bill'),count=get('[name=videos]'),cta=get('.rate-cta');
  const clear=get('[data-mix-clear]'),guest=cta?.getAttribute('href')==='/register';
  const steps=panel.querySelectorAll('[data-mix-step]'),undo=get('[data-mix-undo]');
  const presets=panel.querySelectorAll('[data-mix-preset]');
  const rates=['WEB','MAPS','BRAND'].map(area=>get('[data-mix="'+area+'"]'));
  const usd=cents=>'$'+(cents/100).toFixed(cents%100?2:0);
  const put=(key,text)=>{get('[data-mix-'+key+']').textContent=text;};
  const show=(key,yes)=>{
    for(const node of panel.querySelectorAll('[data-mix-'+key+']'))node.hidden=!yes;
  };
  const video=Number(get('[data-mix=SOCIAL]').dataset.unit);
  const counter=videoCounter(count,steps,edit);
  const choices=rates.map(row=>row.querySelector('input'));
  const configuration=()=>choices.map(el=>el.checked&&!el.disabled?'1':'0').join('')+'-'+count.valueAsNumber;
  let previous=null,lastTerm,restoredFocus;
  function setChoice(pick){
    const [flags,units]=pick.split('-');
    choices.forEach((choice,i)=>{if(!choice.disabled)choice.checked=flags[i]==='1';});
    count.value=units;
  }
  function replace(pick,source){
    if(count.validity.valid&&pick===configuration())return;
    previous=count.validity.valid?configuration():null;
    restoredFocus=source;
    setChoice(pick);
    refresh();
  }
  function presetPrices(term){
    if(lastTerm===term)return;
    lastTerm=term;
    for(const preset of presets){
      const [flags,units]=preset.dataset.mixPreset.split('-');
      let regular=0,delivery=Number(units)*video;
      rates.forEach((row,i)=>{
        if(flags[i]!=='1')return;
        if(row.dataset.unit)delivery+=Number(row.dataset.unit);
        else regular+=Number(row.getAttribute('data-price-'+term));
      });
      preset.querySelector('small').textContent=[regular?usd(regular)+(term==='12'?'/año':'/mes'):'',
        delivery?usd(delivery)+' al entregar':''].filter(Boolean).join(' + ');
    }
  }
  function refresh(){
    const term=checked('cycle'),yearly=term==='12',valid=count.validity.valid;
    presetPrices(term);
    const names=[];
    const units=valid?count.valueAsNumber:0;
    let first=0,full=0,saving=0,once=units*video,flags='';
    put('videos',valid?usd(once):'—');
    get('[data-mix=SOCIAL]').toggleAttribute('data-selected',units>0);
    for(const row of rates){
      const choice=row.querySelector('input'),selected=choice.checked&&!choice.disabled;
      flags+=selected?'1':'0';
      if(selected)names.push(row.querySelector('.mix-info b').textContent);
      if(row.dataset.unit){
        if(selected)once+=Number(row.dataset.unit);
        continue;
      }
      const price=Number(row.getAttribute('data-price-'+term));
      row.querySelector('[data-mix-price]').textContent=usd(price)+(yearly?'/año':'/mes');
      if(!selected)continue;
      first+=Number(row.getAttribute('data-first-'+term));
      full+=price;
      if(yearly)saving+=Number(row.getAttribute('data-price-1'))*12-price;
    }
    if(units)names.push(units+(units===1?' video':' videos'));
    const any=Boolean(full||once),ready=any&&valid;
    put('items',ready?names.join(' · '):'');
    show('items',ready);
    const due=first?'Primer pago el '+bill.getAttribute('data-cut-'+term):once?'Al entregar el trabajo':'Elige los servicios que necesitas';
    put('amount',valid?usd(first||once):'—');
    put('due',valid?due:'Ingresa de 0 a 100 videos');
    put('extra',first&&once?'Además, '+usd(once)+' al entregar':'');
    show('extra',valid&&first&&once);
    show('jump',ready);
    put('short',[first?usd(first)+' primer pago':'',once?usd(once)+' al entregar':''].filter(Boolean).join(' · '));
    for(const preset of presets)preset.setAttribute('aria-pressed',String(valid&&preset.dataset.mixPreset===flags+'-'+units));
    put('days',bill.getAttribute('data-days-'+term));
    put('first',usd(first));
    put('full',usd(full));
    put('once',usd(once));
    put('label',yearly?'Cada 1 de enero':'El día 1 de cada mes');
    put('repeat','Desde el '+bill.getAttribute('data-next-'+term));
    put('saving',saving?'Ahorras '+usd(saving)+' por año completo.':'');
    show('saving',saving&&valid);
    show('empty',!any&&valid);
    show('work',once&&valid);
    show('active',first&&valid);
    clear.hidden=!any&&valid;
    undo.hidden=previous===null;
    get('[data-mix-options]').hidden=clear.hidden&&undo.hidden;
    counter();
    const pick=term+'-'+flags+'-'+units;
    if(cta?.hasAttribute('data-mix-go')){
      cta.setAttribute('aria-disabled',String(!ready));
      if(ready)cta.href=guest?'/register?pick='+pick:'/plans?kind=mix&pick='+pick+'#prices';
      else cta.removeAttribute('href');
    }else if(cta)cta.disabled=!ready;
    put('live',ready?[
      first?due+' de '+usd(first)+'. Después, '+usd(full)+(yearly?' al año.':' al mes.'):'',
      once?usd(once)+' al entregar.':'',
    ].join(' '):valid?'Sin servicios seleccionados.':'Ingresa de 0 a 100 videos.');
  }
  for(const preset of presets)preset.addEventListener('click',()=>replace(preset.dataset.mixPreset,preset));
  show('presets',true);
  function edit(field){
    // Showing the estimate above a mobile row must not move it under the
    // next tap. Measure only the active choice, never during initial render.
    const row=field.closest('.mix-choice');
    const y=row?.getBoundingClientRect().top;
    previous=null;
    refresh();
    if(y>=0&&y<innerHeight){
      const delta=row.getBoundingClientRect().top-y;
      if(Math.abs(delta)>=1)window.scrollBy({top:delta,behavior:'instant'});
    }
  }
  panel.addEventListener('input',event=>{
    if(event.target!==count&&!choices.includes(event.target))return;
    edit(event.target);
  });
  deck.addEventListener('change',refresh);
  clear.addEventListener('click',()=>{
    replace('000-0',clear);
    if(!undo.hidden)undo.focus({preventScroll:true});
    else (get('input[type=checkbox]:enabled')||count).focus();
  });
  undo.addEventListener('click',()=>{
    if(previous===null)return;
    setChoice(previous);
    previous=null;
    refresh();
    (restoredFocus?.hidden?get('input[type=checkbox]:enabled')||count:restoredFocus).focus();
    put('live','Recuperaste tu selección anterior. '+get('[data-mix-live]').textContent);
  });
  window.addEventListener('pageshow',refresh);
  panel.classList.add('mix-ready');
  refresh();
}

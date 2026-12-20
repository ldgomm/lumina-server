'use strict';
for(const deck of document.querySelectorAll('[data-rate-deck]')){
  const input=deck.querySelector('[name=quantity]'),output=deck.querySelector('output');
  const buttons=deck.querySelectorAll('[data-step]');
  const checked=key=>deck.querySelector('[name='+key+']:checked').value;
  function update(){
    const value=input.valueAsNumber;
    output.value=input.validity.valid?'$'+(Number(output.dataset.unit)*value/100):'—';
    const link=deck.querySelector('[data-plan=SOCIAL] a.rate-cta');
    const guest=link?.getAttribute('href')?.startsWith('/register');
    if(link){
      if(guest)link.dataset.register='yes';
      link.setAttribute('aria-disabled',String(!input.validity.valid));
      if(!input.validity.valid)link.removeAttribute('href');
    }
    if(link&&input.validity.valid)link.href=link.dataset.register?'/register?pick=1-000-'+value:'/plans?kind=once&quantity='+value+'#prices';
    for(const step of buttons){
      step.hidden=false;
      step.disabled=step.dataset.step==='1'?value>=Number(input.max):value<=1;
    }
  }
  input.addEventListener('input',update);
  for(const step of buttons)step.addEventListener('click',()=>{
    if(!input.validity.valid)input.value='1';
    else if(step.dataset.step==='1')input.stepUp();else input.stepDown();
    update();
  });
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
  const steps=panel.querySelectorAll('[data-mix-step]');
  const presets=panel.querySelectorAll('[data-mix-preset]');
  const rates=['WEB','MAPS','BRAND'].map(area=>get('[data-mix="'+area+'"]'));
  const usd=cents=>'$'+(cents/100).toFixed(cents%100?2:0);
  const put=(key,text)=>{get('[data-mix-'+key+']').textContent=text;};
  const show=(key,yes)=>{
    for(const node of panel.querySelectorAll('[data-mix-'+key+']'))node.hidden=!yes;
  };
  function refresh(){
    const term=checked('cycle'),yearly=term==='12',valid=count.validity.valid;
    const units=valid?count.valueAsNumber:0;
    let first=0,full=0,saving=0,once=units*Number(get('[data-mix=SOCIAL]').dataset.unit),flags='';
    put('videos',valid?usd(once):'—');
    get('[data-mix=SOCIAL]').toggleAttribute('data-selected',units>0);
    for(const row of rates){
      const choice=row.querySelector('input'),selected=choice.checked&&!choice.disabled;
      flags+=selected?'1':'0';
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
    const any=Boolean(full||once),ready=any&&valid;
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
    for(const step of steps){
      step.hidden=false;
      step.disabled=valid&&(Number(step.dataset.mixStep)>0?units>=Number(count.max):units<=0);
    }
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
  for(const preset of presets)preset.addEventListener('click',()=>{
    const [flags,quantity]=preset.dataset.mixPreset.split('-');
    rates.forEach((row,i)=>{
      const choice=row.querySelector('input');
      if(!choice.disabled)choice.checked=flags[i]==='1';
    });
    count.value=quantity;
    refresh();
  });
  show('presets',true);
  panel.addEventListener('input',refresh);
  deck.addEventListener('change',refresh);
  clear.addEventListener('click',()=>{
    for(const row of rates)row.querySelector('input').checked=false;
    count.value='0';
    (get('input[type=checkbox]:enabled')||count).focus();
    refresh();
  });
  for(const step of steps)step.addEventListener('click',()=>{
    if(!count.validity.valid)count.value='0';
    if(step.dataset.mixStep==='1')count.stepUp();else count.stepDown();
    refresh();
  });
  window.addEventListener('pageshow',refresh);
  panel.classList.add('mix-ready');
  refresh();
}

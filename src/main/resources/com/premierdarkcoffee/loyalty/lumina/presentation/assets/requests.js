'use strict';
for(const panel of document.querySelectorAll('[data-request-composer]')) {
  const type=panel.querySelector('[name=type]'), visits=panel.querySelector('[data-visit]');
  const preferred=visits?.querySelector('input'), quantity=panel.querySelector('[data-quantity]');
  const count=quantity.querySelector('input'), preview=panel.querySelector('[data-request-preview]');
  const workspace=panel.closest('.request-workspace');
  const stepper=document.createElement('div');
  stepper.className='quantity-stepper';
  const label=count.closest('label');
  label.before(stepper);
  stepper.append(label);
  function step(direction,name,sign) {
    const control=document.createElement('button');
    control.type='button';control.textContent=sign;control.setAttribute('aria-label',name);
    control.addEventListener('click',()=>{
      if(direction>0)count.stepUp();else count.stepDown();
      count.dispatchEvent(new Event('change',{bubbles:true}));
    });
    stepper.append(control);
    return control;
  }
  const less=step(-1,'Disminuir cantidad','−'), more=step(1,'Aumentar cantidad','+');
  const sync=()=>{
    const visit=type.value==='VISIT';
    if(visits){visits.hidden=!visit;preferred.disabled=!visit;}
    quantity.hidden=visit;count.disabled=visit;
    less.disabled=visit||count.valueAsNumber<=Number(count.min);
    more.disabled=visit||count.valueAsNumber>=Number(count.max);
    const service=panel.querySelector('[name=service]:checked')||panel.querySelector('select[name=service],input[type=hidden][name=service]');
    if(workspace)for(const guide of workspace.querySelectorAll('[data-price-service]'))guide.hidden=!!service&&guide.dataset.priceService!==service.value;
    if(!preview)return;
    const name=service?.closest('label')?.querySelector('strong')?.textContent||panel.dataset.formatLabel;
    const info=[name];
    if(visit) {
      info.unshift('Grabación');
      if(preferred.value&&preferred.validity.valid) {
        const [date,time]=preferred.value.split('T');
        info.push('Sugerencia '+date.split('-').reverse().join('/')+' · '+time.slice(0,5));
      }else info.push('Fecha por coordinar');
    }else{
      if(type.value==='QUOTE')info.unshift('Cotización');
      const rate=workspace?.querySelector('.request-price-guide')&&({VIDEO:10,IDENTITY:50})[service?.value];
      if(rate&&count.validity.valid)info.push('$'+rate*count.valueAsNumber+' en total');
      info.push(count.validity.valid?'Cantidad '+count.valueAsNumber:'Elige entre 1 y 100');
    }
    const text=info.join(' · ');
    if(preview.textContent!==text)preview.textContent=text;
    preview.hidden=false;
  };
  panel.addEventListener('invalid',event=>{
    const details=event.target.closest('.request-options');
    if(details)details.open=true;
  },true);
  panel.addEventListener('input',event=>{if(event.target===count||event.target===preferred)sync();});
  panel.addEventListener('change',sync);
  window.addEventListener('pageshow',sync);
  sync();
}

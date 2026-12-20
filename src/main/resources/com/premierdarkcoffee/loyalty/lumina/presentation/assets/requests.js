'use strict';
for(const panel of document.querySelectorAll('[data-request-composer]')) {
  const type=panel.querySelector('[name=type]'), visits=panel.querySelector('[data-visit]');
  const preferred=visits?.querySelector('input'), quantity=panel.querySelector('[data-quantity]');
  const count=quantity.querySelector('input'), preview=panel.querySelector('[data-request-preview]');
  const workspace=panel.closest('.request-workspace');
  const options=panel.querySelector('.request-options'),summary=options.querySelector('summary');
  const guides=[...(workspace?.querySelectorAll('[data-price-service]')||[])];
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
  const shortcuts=[];
  if(panel.querySelector('[name=channel]').value==='SOCIAL') {
    const presets=document.createElement('div');
    presets.className='request-presets';
    presets.setAttribute('role','group');
    presets.setAttribute('aria-label','Cantidades frecuentes');
    for(const n of [1,3,5,10]) {
      const pick=document.createElement('button');
      pick.type='button';
      pick.textContent=String(n);
      pick.setAttribute('aria-label',n+(n===1?' pieza':' piezas'));
      pick.addEventListener('click',()=>{
        count.value=String(n);
        count.dispatchEvent(new Event('change',{bubbles:true}));
      });
      shortcuts.push(pick);
      presets.append(pick);
    }
    stepper.after(presets);
  }
  const sync=()=>{
    const visit=type.value==='VISIT';
    if(visits){visits.hidden=!visit;preferred.disabled=!visit;}
    quantity.hidden=visit;count.disabled=visit;
    less.disabled=visit||count.valueAsNumber<=Number(count.min);
    more.disabled=visit||count.valueAsNumber>=Number(count.max);
    const service=panel.querySelector('[name=service]:checked')||panel.querySelector('select[name=service],input[type=hidden][name=service]');
    for(const guide of guides)guide.hidden=!!service&&guide.dataset.priceService!==service.value;
    for(const pick of shortcuts)pick.setAttribute('aria-pressed',String(!visit&&count.valueAsNumber===Number(pick.textContent)));
    summary.textContent=visit?'Horario sugerido':count.validity.valid?'Cantidad · '+count.valueAsNumber:'Revisar cantidad';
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
      const chosen=guides.find(el=>!el.hidden);
      const unit=Number(chosen?.dataset.unit),remaining=Number(chosen?.dataset.remaining);
      info.push(count.validity.valid?'Cantidad '+count.valueAsNumber:'Elige entre 1 y 100');
      if(remaining>0)info.push(remaining+(remaining===1?' cupo disponible':' cupos disponibles'));
      else if(unit>0&&count.validity.valid){
        const total=unit*count.valueAsNumber;
        info.push('Referencia $'+(total/100).toFixed(total%100?2:0));
      }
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
  panel.addEventListener('change',event=>{
    if(event.target===type&&type.value==='VISIT')options.open=true;
    sync();
  });
  const title=panel.querySelector('[name=title]'),phone=panel.querySelector('[name=phone]');
  function validate() {
    title.setCustomValidity(title.value&&title.value.trim().length<2?'Escribe un título de al menos dos caracteres.':'');
    const number=phone.value.trim();
    const digits=number.replace(/\D/g,'');
    phone.setCustomValidity(phone.value&&(!/^\+?[0-9() -]+$/.test(number)||digits.length<7||digits.length>15)?
      'Escribe entre 7 y 15 dígitos. Puedes incluir el prefijo del país.':'');
  }
  for(const field of [title,phone])field.addEventListener('input',validate);
  window.addEventListener('pageshow',validate);
  validate();
  window.addEventListener('pageshow',sync);
  sync();
}

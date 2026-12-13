'use strict';
for(const deck of document.querySelectorAll('[data-rate-deck]')){
  const input=deck.querySelector('[name=quantity]'),output=deck.querySelector('output');
  const buttons=deck.querySelectorAll('[data-step]');
  const checked=key=>deck.querySelector('[name='+key+']:checked').value;
  function update(){
    const value=input.valueAsNumber;
    output.value=input.validity.valid?'$'+(Number(output.dataset.unit)*value/100):'—';
    const link=deck.querySelector('[data-plan=SOCIAL] a[href^="/plans"]');
    if(link&&input.validity.valid)link.href='/plans?kind=once&quantity='+value+'#prices';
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
  function announce(){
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
  window.addEventListener('pageshow',update);
  update();
}

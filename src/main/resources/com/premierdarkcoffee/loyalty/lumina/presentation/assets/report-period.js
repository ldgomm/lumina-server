(()=>{
  'use strict';
  const form=document.querySelector('[data-report-period]');
  if (!form) return;
  const {from,to}=form.elements;
  const status=form.querySelector('#period-status'),reset=form.querySelector('[type=reset]');
  const shortcuts=form.querySelector('.rp-shortcuts'),today=to.max;
  const firstOf=day=>day.slice(0,8)+'01';
  const shift=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
  const presets=[...shortcuts.children].map(button=>{
    const key=button.dataset.days;
    const end=key==='last'?shift(firstOf(today),-1):today;
    const start=key==='month'||key==='last'?firstOf(end):shift(end,1-Number(key));
    return {button,start,end};
  });
  let chosen;
  function refresh() {
    const a=from.value,b=to.value;
    const changed=a!==from.defaultValue||b!==to.defaultValue;
    const future=a>today||b>today;
    const reversed=a&&b&&a>b;
    to.min=a&&a<=today?a:from.min;
    to.setCustomValidity(reversed?'La fecha final debe ser igual o posterior a la inicial.':'');
    const error=future?'Elige fechas hasta hoy.':reversed?'La fecha final no puede ser anterior a la inicial.':
      !a||!b?'Completa ambas fechas.':!from.validity.valid||!to.validity.valid?'Revisa las fechas del período.':'';
    const count=1+(Date.parse(b)-Date.parse(a))/86400000;
    status.textContent=error||((count===1?'1 día':count+' días')+(changed?' · Sin aplicar':' · Período mostrado'));
    status.classList.toggle('rp-error',Boolean(error));
    for (const input of [from,to]) {
      if (input.validity.valid) input.removeAttribute('aria-invalid');
      else input.setAttribute('aria-invalid','true');
    }
    reset.hidden=!changed&&!error;
    const matches=presets.filter(({start,end})=>a===start&&b===end);
    const active=matches.find(({button})=>button===chosen)||matches[0];
    for (const {button} of presets) button.setAttribute('aria-pressed',String(button===active?.button));
  }
  for (const {button,start,end} of presets) button.addEventListener('click',()=>{
    chosen=button;
    from.value=start;
    to.value=end;
    for (const input of [from,to]) input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  form.addEventListener('input',refresh);
  form.addEventListener('change',refresh);
  form.addEventListener('reset',()=>requestAnimationFrame(()=>{
    chosen=null;
    refresh();
    (shortcuts.querySelector('[aria-pressed=true]')||form.querySelector('.rp-apply')).focus({preventScroll:true});
  }));
  window.addEventListener('pageshow',refresh);
  shortcuts.hidden=false;
  refresh();
})();

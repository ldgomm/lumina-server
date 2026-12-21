// Every value comes from the same thirty daily counts as the report.
// The slider owns keyboard, touch and pointer interaction, not the SVG.
(()=>{
  const format=new Intl.NumberFormat('es-EC');
  for(const chart of document.querySelectorAll('.ai-trend')){
    const control=chart.querySelector('input[type=range]');
    const bars=[...chart.querySelectorAll('svg g[data-date]')];
    const buttons=chart.querySelectorAll('[data-step]');
    const panel=chart.querySelector('.usage-readout');
    const label=panel.querySelector('strong');
    const [phone,site]=panel.querySelectorAll('b');
    function choose(){
      const i=control.valueAsNumber;
      const selected=bars[i];
      if(!selected)return;
      const {date,phone:wa,site:web}=selected.dataset;
      const a=format.format(+wa),b=format.format(+web),total=Number(wa)+Number(web);
      for(const col of bars)col.toggleAttribute('data-selected',col===selected);
      const amount=total===0?'Sin registros':format.format(total)+(total===1?' respuesta':' respuestas');
      label.textContent=date.replace(/ \d{4}$/,'')+' · '+amount;
      phone.textContent=a;
      site.textContent=b;
      control.setAttribute('aria-valuetext',date+' · '+(total?'WhatsApp '+a+', chat web '+b:'Sin respuestas registradas'));
      for(const button of buttons)button.setAttribute('aria-disabled',String(!bars[i+Number(button.dataset.step)]));
    }
    control.addEventListener('input',choose);
    for(const button of buttons){
      button.hidden=false;
      button.addEventListener('click',()=>{
        const next=control.valueAsNumber+Number(button.dataset.step);
        if(bars[next]){
          control.value=String(next);
          choose();
        }
      });
    }
    control.hidden=false;
    choose();
    window.addEventListener('pageshow',choose);
  }
})();

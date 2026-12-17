(() => {
  const board = document.querySelector('[data-finance]');
  const calc = board?.querySelector('[data-margin]');
  if (!calc) return;
  const format = new Intl.NumberFormat('es-EC', {style:'currency',currency:board.dataset.finance,maximumFractionDigits:2});
  const percent = new Intl.NumberFormat('es-EC', {style:'percent',maximumFractionDigits:1});
  const costs = calc.querySelectorAll('[data-cost]');
  function reset(){
    for(const input of costs){
      input.value='';
      input.nextElementSibling.textContent='';
    }
  }
  for(const input of costs)input.addEventListener('input',()=>{
    const output=input.nextElementSibling,value=input.value.trim();
    if(!value){output.textContent='';return;}
    const match=/^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(value);
    if(!match){output.textContent='Escribe un costo con hasta dos decimales.';return;}
    const paid=Number(input.dataset.cost);
    const result=paid-(Number(match[1])*100+Number((match[2]||'').padEnd(2,'0')));
    output.textContent='Margen estimado · '+format.format(result/100)+' ('+percent.format(result/paid)+')';
  });
  calc.querySelector('[data-reset-cost]').addEventListener('click',reset);
  window.addEventListener('pagehide',reset);
  calc.hidden=false;
})();

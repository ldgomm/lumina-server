(() => {
  const button=document.querySelector('[data-copy-widget]'),code=document.getElementById('widget-code');
  if(!button||!code)return;
  button.hidden=false;
  button.addEventListener('click',async()=>{
    try {await navigator.clipboard.writeText(code.value);button.textContent='Código copiado';}
    catch {code.focus();code.select();button.textContent='Copia el texto seleccionado';}
  });
})();

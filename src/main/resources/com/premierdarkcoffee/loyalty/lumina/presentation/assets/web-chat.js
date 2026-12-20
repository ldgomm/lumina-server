(() => {
  const history=document.querySelector('.web-transcript');
  if(history)history.scrollTop=history.scrollHeight;
  for(const button of document.querySelectorAll('[data-copy-widget]')){
    const code=document.getElementById(button.dataset.copyWidget);
    if(!code)continue;
    button.hidden=false;
    button.addEventListener('click',async()=>{
      try {await navigator.clipboard.writeText(code.value);button.textContent='Código copiado';}
      catch {code.focus();code.select();button.textContent='Copia el texto seleccionado';}
    });
  }
})();

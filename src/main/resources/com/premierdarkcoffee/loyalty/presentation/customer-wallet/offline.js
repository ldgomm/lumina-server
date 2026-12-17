document.querySelector('button').addEventListener('click',()=>{
  if(location.pathname==='/app/offline')location.replace('/app');
  else location.reload();
});

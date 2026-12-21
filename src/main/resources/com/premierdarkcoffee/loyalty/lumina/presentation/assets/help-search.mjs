import {rankTasks} from './task-search.mjs';

// Search only the guides that the server already authorized for this account.
// Keep the query in this field, never in a URL or a task request.
const search=document.querySelector('[data-guide-filter]');
if(search){
  const field=search.querySelector('input'),clear=search.querySelector('button');
  const list=search.nextElementSibling,output=search.querySelector('[role=status]');
  const rows=Array.from(list.querySelectorAll('.help-topic'),(el,index)=>({
    el,key:String(index),title:el.querySelector('summary').textContent,
    terms:el.dataset.helpTerms,detail:[...el.querySelectorAll('li,a')].map(node=>node.textContent).join(' ')
  }));
  const pinned=new Set();
  let results=rows;
  function show() {
    const phrase=field.value.trim();
    results=phrase?rankTasks(rows,phrase,'',pinned):rows;
    for(const row of rows){
      const hide=!results.includes(row);
      if(hide)row.el.open=false;
      row.el.hidden=hide;
    }
    // Keep keyboard order aligned with relevance.
    for(const row of results)list.append(row.el);
    clear.hidden=!field.value;
    output.textContent=!phrase?'':!results.length?'Sin coincidencias. Prueba con menos palabras o abre Buscar tareas.':
      results.length===1?'1 guía disponible':results.length+' guías disponibles';
  }
  function reset(){
    field.value='';
    show();
    field.focus({preventScroll:true});
  }
  if(rows.length>2){
    search.hidden=false;
    field.addEventListener('input',show);
    field.addEventListener('keydown',event=>{
      if(event.isComposing||event.altKey||event.metaKey||event.ctrlKey)return;
      if(event.key==='Escape'&&field.value){event.preventDefault();reset();}
      if((event.key==='Enter'||event.key==='ArrowDown')&&results.length){
        event.preventDefault();
        const first=results[0].el;
        if(event.key==='Enter')first.open=true;
        const summary=first.querySelector('summary');
        summary.focus({preventScroll:true});
        first.scrollIntoView({block:'start',behavior:'instant'});
      }
    });
    clear.addEventListener('click',reset);
    window.addEventListener('pagehide',()=>{field.value='';});
    window.addEventListener('pageshow',show);
    show();
  }
}

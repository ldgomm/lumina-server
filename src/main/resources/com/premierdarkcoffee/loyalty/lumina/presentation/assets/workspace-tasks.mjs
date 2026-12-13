import { initQuickTasks } from './quick-tasks.mjs';
import { rankTasks } from './task-search.mjs';

export function initWorkspaceTasks(window) {
  const {document,history,location,navigator}=window;
  const hint=document.querySelector('[data-task-entry] kbd');
  if(hint){hint.textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';hint.hidden=false;}

  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.shiftKey ||
        !(event.ctrlKey||event.metaKey) || event.key.toLowerCase()!=='k')return;
    if(event.target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'))return;
    const entry=document.querySelector('[data-task-entry]');
    if(!entry || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([hidden])'))return;
    event.preventDefault();
    const search=document.querySelector('#task-query');
    if(search){search.focus();search.select();}
    else entry.click();
  });

  const directory=document.querySelector('[data-task-directory]');
  if(!directory)initQuickTasks(window);
  if(directory) {
    const finder=directory.querySelector('.task-finder');
    const input=finder.elements.q, group=finder.elements.group;
    const list=directory.querySelector('.directory-list');
    const links=[...directory.querySelectorAll('[data-task-filter]')];
    const tasks=[...list.children].map(node=>({node,key:node.dataset.task,group:node.dataset.group,terms:node.dataset.terms,
      title:node.querySelector('strong').textContent,detail:node.querySelector('.task-text>span').textContent,
      groupLabel:node.querySelector('small').textContent}));
    // Preserve the catalog order when reopening a bookmarked ranked search.
    tasks.sort((a,b)=>Number(a.node.dataset.order)-Number(b.node.dataset.order));
    const pinned=new Set(tasks.filter(task=>task.node.dataset.pinned==='true').map(task=>task.key));
    const empty=directory.querySelector('[data-task-empty]');
    function urlFor(area) {
      const url=new URL(finder.action,location.href);
      if(input.value.trim())url.searchParams.set('q',input.value.trim());
      if(area)url.searchParams.set('group',area);
      return url.pathname+url.search;
    }
    function update() {
      const found=rankTasks(tasks,input.value,group.value,pinned),keys=new Set(found.map(task=>task.key));
      for(const task of tasks) {
        task.node.hidden=!keys.has(task.key);
        const fields=task.node.querySelector('form')?.elements;
        if(fields){fields.q.value=input.value.trim();fields.group.value=group.value;}
      }
      for(const task of found)list.append(task.node);
      for(const link of links){
        link.href=urlFor(link.dataset.taskFilter);
        if(link.dataset.taskFilter===group.value)link.setAttribute('aria-current','true');
        else link.removeAttribute('aria-current');
      }
      directory.querySelector('[data-task-count]').textContent=found.length+(found.length===1?' tarea':' tareas');
      empty.hidden=Boolean(found.length);
      const emptyPins=group.value==='pinned' && !pinned.size;
      empty.querySelector('h2').textContent=emptyPins?'Aún no tienes atajos':'Sin resultados';
      empty.querySelector('p').textContent=emptyPins?'Abre Todas y fija las tareas que quieres ver en tu inicio.':'Prueba otra palabra o consulta todas las tareas disponibles.';
      directory.querySelector('.task-notice')?.remove();
    }
    function apply() {update();history.replaceState(null,'',urlFor(group.value));}
    input.addEventListener('input',event=>{if(!event.isComposing)apply();});
    input.addEventListener('compositionend',apply);
    if(location.hash==='#task-query')input.focus({preventScroll:true});
    document.querySelector('[data-task-entry]')?.addEventListener('click',event=>{
      if(event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
      event.preventDefault();input.focus();input.select();
    });
    input.addEventListener('keydown',event=>{
      if(event.isComposing || event.keyCode===229 || (event.key!=='ArrowDown' && event.key!=='Enter'))return;
      const visible=list.querySelectorAll('.directory-row:not([hidden]) .task-destination');
      if(!visible.length || (event.key==='Enter' && !input.value.trim()))return;
      event.preventDefault();
      if(event.key==='Enter' && visible.length===1)visible[0].click();
      else visible[0].focus();
    });
    finder.addEventListener('submit',event=>{event.preventDefault();apply();});
    for(const link of links)link.addEventListener('click',event=>{
      if(event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
      event.preventDefault();group.value=link.dataset.taskFilter;apply();
    });
    window.addEventListener('pageshow',event=>{
      if(!event.persisted)return;
      // Recheck the current session, grants and pins before reusing a cached private page.
      location.reload();
    });
  }
}

if(typeof window!=='undefined')initWorkspaceTasks(window);

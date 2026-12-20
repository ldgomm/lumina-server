import { taskGroups } from '../../production/workspace-tasks.mjs';
import { walletDates } from '../../memberships/wallet-dates.mjs';
import { trialDate } from '../../memberships/trial.mjs';
import { walletStatusView } from './subscription-status.mjs';
import { rankTasks } from '../assets/task-search.mjs';
import { esc, form, hidden, localLink } from './components.mjs';
import { icon, iconPath } from './icons.mjs';

export function taskFilters(params) {
  const group=params.get('group')||'';
  return {q:(params.get('q')||'').trim().slice(0,100),group:group==='pinned'||Object.hasOwn(taskGroups,group)?group:''};
}
export function taskUrl({q='',group=''}={}) {
  const params=new URLSearchParams();
  if(q)params.set('q',q);
  if(group)params.set('group',group);
  return '/actions'+(params.size?'?'+params:'');
}

export function personalShortcuts(pinned=[]) {
  return `<section class="personal-tasks" aria-label="Mis atajos"><div class="personal-tasks-head"><h2>${icon('pin')} Mis atajos</h2>${localLink('/actions',pinned.length?'Editar atajos':'Elegir atajos','personal-edit')}</div>
    ${pinned.length?`<ul class="personal-links">${pinned.map(task=>`<li><a href="${esc(task.href)}" data-group="${esc(task.group)}"><span class="task-mark">${icon(task.mark)}</span><span>${esc(task.title)}</span>${icon('arrow')}</a></li>`).join('')}</ul>`:'<p>Fija las tareas que usas a diario para abrirlas desde aquí.</p>'}</section>`;
}

export function quickTasks(actor,catalog) {
  return {
    canPin:!actor.businessBlocked,
    pins:catalog.pinned.map(task=>task.key),
    tasks:catalog.tasks.map(({key,title,href,group,terms,detail,mark})=>({
      key,title,href,group,terms,detail,groupLabel:taskGroups[group],icon:iconPath(mark)
    })),
    icons:{pin:iconPath('pin'),arrow:iconPath('arrow')}
  };
}

export function taskDirectory(actor,catalog,params,wallet=null) {
  const filter=taskFilters(params),pinned=new Set(catalog.pinned.map(task=>task.key));
  const tasks=catalog.tasks.map((task,order)=>({...task,order,groupLabel:taskGroups[task.group]}));
  const accountTask=tasks.find(task=>task.key==='subscription');
  if(wallet && accountTask){
    const status=walletStatusView(wallet);
    const next=walletDates(wallet)[0];
    accountTask.detail=next?status.title+'. '+next.title+' · '+trialDate(next.day):status.title;
  }
  const found=rankTasks(tasks,filter.q,filter.group,pinned);
  const foundKeys=new Set(found.map(task=>task.key));
  const groups=[['','Todas'],['pinned','Mis atajos'],...Object.entries(taskGroups).filter(([key])=>tasks.some(task=>task.group===key))];
  const pinAction=params.get('pin'),changedKey=params.get('task');
  const changed=tasks.find(task=>task.key===changedKey);
  const notice=changed && ((pinAction==='added' && pinned.has(changedKey))||(pinAction==='removed' && !pinned.has(changedKey)))?
    (pinAction==='added'?'Atajo fijado en tu inicio.':'Atajo quitado de tu inicio.'):'';
  const emptyPins=filter.group==='pinned'&&!pinned.size;
  function row(task) {
    const saved=pinned.has(task.key);
    const pinLabel=saved?'Quitar de mi inicio':'Fijar en mi inicio';
    const focus=notice && changedKey===task.key && foundKeys.has(task.key);
    return `<li class="directory-row" id="task-${esc(task.key)}" data-task="${esc(task.key)}" data-group="${task.group}" data-order="${task.order}" data-terms="${esc(task.terms)}" data-pinned="${saved}" ${foundKeys.has(task.key)?'':'hidden'}>
      <a class="task-destination" href="${esc(task.href)}"><span class="task-mark">${icon(task.mark)}</span><span class="task-text"><small>${esc(task.groupLabel)}</small><strong>${esc(task.title)}</strong><span>${esc(task.detail)}</span></span>${icon('arrow')}</a>
      ${actor.businessBlocked?'':form('/actions/pins',actor,hidden('key',task.key)+hidden('intent',saved?'unpin':'pin')+hidden('q',filter.q)+hidden('group',filter.group)+`<button class="task-pin" type="submit" aria-label="${esc(pinLabel+' · '+task.title)}" title="${esc(pinLabel)}"${focus?' autofocus':''}>${icon('pin')}<span>${saved?'Quitar':'Fijar'}</span></button>`,'task-pin-form')}</li>`;
  }
  return `<section class="task-directory" data-task-directory>
    <form class="task-finder" action="/actions" method="get" role="search"><label for="task-query">¿Qué quieres hacer?</label><div class="task-input">${icon('search')}<input id="task-query" name="q" type="search" maxlength="100" value="${esc(filter.q)}" autocomplete="off" placeholder="${actor.kind==='AGENCY'?'Negocios, cobros…':'Buscar tarea…'}" enterkeyhint="search">${hidden('group',filter.group)}<button type="submit" aria-label="Buscar">${icon('search')}<span>Buscar</span></button></div></form>
    <nav class="task-filters" aria-label="Filtrar tareas">${groups.map(([key,title])=>`<a data-task-filter="${key}" href="${esc(taskUrl({...filter,group:key}))}"${key===filter.group?' aria-current="true"':''}>${key==='pinned'?icon('pin'):''}${esc(title)}</a>`).join('')}</nav>
    ${notice?`<p class="task-notice" role="status">${icon('check')}${notice} ${localLink(actor.kind==='AGENCY'?'/dashboard':'/home','Ver mi inicio')}</p>`:''}
    <p class="task-count" data-task-count role="status" aria-live="polite" tabindex="-1"${notice && !foundKeys.has(changedKey)?' autofocus':''}>${found.length} ${found.length===1?'tarea':'tareas'}</p>
    <ul class="directory-list">${[...found,...tasks.filter(task=>!foundKeys.has(task.key))].map(row).join('')}</ul>
    <div class="task-empty" data-task-empty ${found.length?'hidden':''}><h2>${emptyPins?'Aún no tienes atajos':'Sin resultados'}</h2><p>${emptyPins?'Abre Todas y fija las tareas que quieres ver en tu inicio.':'Prueba otra palabra o consulta todas las tareas disponibles.'}</p>${localLink('/actions','Ver todas las tareas','task-reset')}</div></section>`;
}

import { correctionFilters } from '../../content/corrections.mjs';
import { esc, hidden, localLink, timestamp } from './components.mjs';
import { paging } from './workday-pages.mjs';
import { icon } from './icons.mjs';

const states={pending:'Pendiente',ready:'Por verificar',done:'Resuelta'};
const visual=type=>/^(image|video)\//.test(type);
const clock=n=>[Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
const timed=n=>Number.isSafeInteger(n);
const shortDate=new Intl.DateTimeFormat('es-EC',{day:'numeric',month:'short',timeZone:'America/Guayaquil'});
const state=row=>`<span class="rc-state" data-state="${row.state}">${states[row.state]}</span>`;
const initials=name=>name.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]).join('').toUpperCase();

function frames(row,link) {
  const versions=[
    {id:row.file_id,kind:row.media_type,time:row.seconds,n:row.version,name:row.label,caption:'Original'},
    {id:row.new_id,kind:row.new_type,time:row.resolved_seconds,n:row.new_version,name:row.new_label,caption:row.state==='done'?'Corrección':'Propuesta'},
  ].filter(v=>v.id&&visual(v.kind));
  if(!versions.length)return '';
  const active=row.state==='done'?versions.length-1:0;
  return `<div class="rc-media">
    <div class="rc-strip">${versions.map((v,i)=>`<button type="button" data-rc-side="${i}" aria-pressed="${i===active}" ${i!==active?'hidden':''}>${v.caption} · V${v.n}${timed(v.time)?' · '+clock(v.time):''}</button>`).join('')}</div>
    ${versions.map((v,i)=>{
      const src=link('/files/'+v.id),title=esc(v.name+' · versión '+v.n);
      const content=v.kind.startsWith('video/')?`<video src="${esc(src)}${timed(v.time)?'#t='+v.time:''}" aria-label="${title}" playsinline controls preload="metadata" data-moment="${v.time??''}"></video>`:
        `<img src="${esc(src)}" alt="${title}" loading="lazy">`;
      return `<div class="rc-frame" ${i!==active?'hidden':''}>${i===active?content:'<template>'+content+'</template>'}</div>`;
    }).join('')}
    <small class="rc-unavailable" role="status" hidden>Vista previa no disponible. Abre la entrega para consultar el archivo.</small>
  </div>`;
}

export function correctionPage(actor,company,url,data) {
  const {filter,q,rows,page,total,selected,counts}=data;
  const params={view:'corrections',filter,...(q?{q}:{})};
  const queue=(extra={})=>url('/content',{...params,...extra});
  const agency=actor.kind==='AGENCY',producer=agency&&!actor.readOnlyCompany;
  function detail(row) {
    // Parameter values never contain an arbitrary return URL.
    const route=(tail='',extra={})=>{
      const args=new URLSearchParams(extra);
      if(agency)args.set('company',row.company_id);
      return (producer?'/agency':'')+'/requests/'+row.request_id+tail+(args.size?'?'+args:'');
    };
    const link=route('',{comment:row.id,via:'corrections',filter,page,...(q?{q}:{}),...(agency&&!company?{scope:'global'}:{})})+'#comment-'+row.id;
    const viewable=visual(row.media_type)||visual(row.new_type);
    const compare=visual(row.media_type)&&row.media_type?.split('/')[0]===row.new_type?.split('/')[0]&&row.file_id&&row.new_id;
    const call=producer&&row.state==='ready'&&visual(row.new_type)?'Verificar cambio':
      row.state==='done'&&compare?'Comparar cambio':viewable?'Abrir en estudio':'Ver comentario';
    return `<article class="rc-inspector" data-rc-id="${row.id}">
      <div class="rc-subject"><div><small>${esc(agency?row.company_name:row.project)}</small><h2>${esc(row.title)}</h2></div>${state(row)}</div>
      ${frames(row,route)}
      <section class="rc-message" aria-label="Observación">
        <div class="rc-by"><span aria-hidden="true">${esc(initials(row.actor_name))}</span><b>${esc(row.actor_name)}</b>
          <time datetime="${esc(row.created_at)}">${esc(timestamp(row.created_at))}</time></div>
        <p>${esc(row.body)}</p>
        ${row.state==='done'?`<div class="rc-result">${icon('check')}<span>${esc(row.resolved_name)} vinculó ${esc(row.new_label)} · V${row.new_version}${timed(row.resolved_seconds)?' en '+clock(row.resolved_seconds):''}<small>${esc(timestamp(row.resolved_at))}</small></span></div>`:
          row.state==='ready'?`<div class="rc-result">${icon('content')}<span>${producer?'Comprueba el cambio en':'Lúmina revisará'} ${row.file_id?'la versión '+row.new_version:esc(row.new_label)+' · V'+row.new_version}.</span></div>`:
          `<small>${row.file_id?'Sobre '+esc(row.label)+' · V'+row.version:'Sobre toda la entrega'}${timed(row.seconds)?' · '+clock(row.seconds):''}</small>`}
      </section>
      <div class="rc-actions">${localLink(link,call,'btn rc-primary')}${localLink(route()+'#piece-'+row.piece_id,'Ver entrega','btn secondary')}</div>
    </article>`;
  }
  const active=rows.find(row=>row.id===selected);
  const subtitle=!total&&q?'Prueba con otro nombre o una palabra del comentario.':
    filter==='done'?'Aquí aparecerán las versiones que Lúmina vincule con una observación.':
    'Las observaciones marcadas como corrección aparecerán aquí.';
  const listUrl=queue({...(page?{page}:{})});
  return `<section class="rc-board" data-rc-board ${data.detail?'data-detail':''} aria-label="Seguimiento de correcciones">
    <div class="rc-controls"><nav aria-label="Estado de correcciones">${Object.entries(correctionFilters).map(([key,name])=>
      `<a href="${esc(queue({filter:key}))}" ${filter===key?'aria-current="page"':''}>${name} <b>${counts[key]}</b></a>`).join('')}</nav>
      <form action="${esc(url('/content').split('?')[0])}" role="search">${company&&agency?hidden('company',company.id):''}${hidden('view','corrections')+hidden('filter',filter)}
        <input type="search" name="q" value="${esc(q)}" aria-label="Buscar correcciones" placeholder="Buscar en correcciones" maxlength="100">
        ${q?localLink(queue({q:''}),'Limpiar','rc-clear'):''}<button type="submit" aria-label="Buscar correcciones">${icon('search')}</button>
      </form>
    </div>
    ${rows.length?`<div class="rc-panes">
      <div class="rc-index">
        <nav id="rc-index" aria-label="Correcciones" tabindex="-1">${rows.map(row=>`<a class="rc-row" href="${esc(queue({item:row.id,...(page?{page}:{})}))}#rc-focus" data-rc-row="${row.id}" ${row.id===selected?'aria-current="true"':''}>
          <span class="rc-row-meta">${state(row)}<time datetime="${esc(row.created_at)}">${esc(shortDate.format(new Date(row.created_at)))}</time></span>
          <strong>${esc(row.title)}</strong><span class="rc-summary">${esc(row.body)}</span>
          <span class="rc-person">${esc(agency?row.company_name:row.actor_name)}${timed(row.seconds)?`<b>${clock(row.seconds)}</b>`:''}</span></a>`).join('')}</nav>
        ${paging({url,path:'/content',params,page,total})}
      </div>
      <div id="rc-focus" class="rc-focus" tabindex="-1">
        <div class="rc-steps">${localLink(listUrl+'#rc-index','‹ Correcciones','rc-all')}
          <span role="status" data-rc-position>${page*20+rows.indexOf(active)+1} de ${total}</span>
          <button type="button" aria-label="Corrección anterior" data-rc-move="-1" hidden>${icon('chevron')}</button>
          <button type="button" aria-label="Corrección siguiente" data-rc-move="1" hidden>${icon('chevron')}</button>
        </div>
        ${detail(active)}
      </div>
    </div>
    ${rows.filter(row=>row!==active).map(row=>`<template data-rc-template="${row.id}">${detail(row)}</template>`).join('')}`:
    `<section class="rc-empty">${icon(q?'search':'conversation')}<h2>${q?'Sin coincidencias':filter==='pending'?'Sin cambios pendientes':filter==='ready'?'Sin versiones por verificar':filter==='done'?'Todavía no hay correcciones resueltas':'Sin correcciones'}</h2><p>${subtitle}</p>${q?localLink(queue({q:''}),'Limpiar búsqueda','btn secondary'):filter!=='all'?localLink(queue({filter:'all'}),'Ver todas','btn secondary'):localLink(url('/content',{view:'reviews'}),'Ver entregas en revisión','btn secondary')}</section>`}
  </section>`;
}

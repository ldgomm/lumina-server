import { alertUrl,alertKinds } from '../../production/alert-center.mjs';
import { displayAmount,esc,form,hidden,timestamp } from './components.mjs';
import { icon } from './icons.mjs';

const symbols={messages:'conversation',comments:'chat',deliveries:'social',visits:'calendar',billing:'receipt',offers:'plans'};
const actions={messages:'Ver conversación',comments:'Ver comentario',deliveries:'Revisar entrega',visits:'Ver grabación',billing:'Ver pagos',offers:'Ver propuesta'};

export function alertsView(actor,data,partial){
  const {state,kind,q,page,kinds,count,total,rows,counts,revision}=data;
  const params={state,kind,q,page};
  const url=extra=>esc(alertUrl({...params,page:0,...extra}));
  const filtered=kind!=='all'||q||state!=='all';
  const change=(fields,caption,css='')=>form('/notifications/read',actor,
    Object.entries({...params,...fields}).map(([key,val])=>hidden(key,val)).join('')+
    `<button class="secondary ${css}" type="submit">${caption}</button>`,'al-form');
  const record=row=>{
    const amount=Number.isSafeInteger(row.amount)?displayAmount(row.amount,row.currency):'';
    const detail=[row.detail,amount].filter(Boolean).join(' · ');
    const action=change({key:row.key,fingerprint:row.fingerprint,change:row.seen?'new':'seen'},
      row.seen?'Marcar como nuevo':'Marcar como visto');
    return `<article class="al-item" data-kind="${row.category}" data-status="${row.seen?'seen':'new'}">
      <span class="al-symbol">${icon(symbols[row.category])}</span>
      <div class="al-main">
        <div class="al-meta"><span>${alertKinds[row.category]}</span>${row.seen?'':'<strong>Nuevo</strong>'}
          <time datetime="${esc(row.created_at)}">${esc(timestamp(row.created_at))}</time></div>
        <h2>${esc(row.title)}</h2>
        ${detail?`<p>${esc(detail)}</p>`:''}
        <div class="al-actions"><a href="${esc(row.path)}">${esc(row.action||actions[row.category])} ${icon('arrow')}</a>${action}</div>
      </div></article>`;
  };
  return `<link rel="stylesheet" href="/assets/browser-alerts.css"><script defer src="/assets/browser-alerts.js"></script>
    <section class="al-board" aria-label="Avisos de tu cuenta">
    <div class="al-pane al-heading"><div><span class="al-label">${actor.kind==='AGENCY'?'AGENCIA':'MI ESPACIO'}</span>
      <h2>${count?count+(count===1?' aviso nuevo':' avisos nuevos'):'Estás al día'}</h2>
      <p>Al marcar un aviso como visto, la tarea sigue abierta.</p></div>
      <div class="al-tabs" aria-label="Lectura">${Object.entries({all:'Todos',new:'Nuevos',seen:'Vistos'}).map(([key,name])=>
        `<a href="${url({state:key})}"${key===state?' aria-current="page"':''}>${name}</a>`).join('')}</div>
    </div>
    ${partial?'<aside class="notice" role="status">Falta verificar los pagos. <a href="/notifications">Volver a consultar</a></aside>':''}
    <a class="al-refresh" href="${url({page})}" data-refresh-alerts="${data.snapshot}" data-partial="${partial}" hidden>Hay cambios en tus avisos. Actualizar lista ${icon('arrow')}</a>
    <div class="al-grid">
      <aside class="al-side">
        <nav class="al-pane al-kinds" aria-label="Filtrar avisos">${Object.entries({all:'Todo',...kinds}).map(([key,name])=>
          `<a href="${url({kind:key})}"${kind===key?' aria-current="page"':''}>${icon(symbols[key]||'bell')} ${name} <b>${counts[key]}</b></a>`).join('')}
        </nav>
        <div class="al-pane al-device"><span class="al-symbol">${icon('devices')}</span><h2>Avisos en tu dispositivo</h2>
          <div data-push-options hidden></div>
          <div data-foreground>
            <p role="status" data-alert-status>Abre la campana para consultar tus novedades.</p>
            <button type="button" class="secondary" data-device-alerts hidden>Activar avisos del dispositivo</button>
          </div>
          <a href="/install">Instalar Lúmina ${icon('arrow')}</a>
        </div>
      </aside>
      <div class="al-pane al-feed">
        <form class="al-search" action="/notifications" method="get" role="search">
          ${hidden('state',state)}
          <select name="kind" aria-label="Tipo de aviso">
            ${Object.entries({all:'Todos los tipos',...kinds}).map(([key,name])=>
              `<option value="${key}"${key===kind?' selected':''}>${name} (${counts[key]})</option>`).join('')}
          </select>
          <input type="search" name="q" maxlength="100" value="${esc(q)}" aria-label="Buscar avisos" placeholder="Buscar avisos">
          <button type="submit" aria-label="Buscar">${icon('search')}</button>
        </form>
        <div class="al-line"><span>${total} ${total===1?'resultado':'resultados'}${filtered?' · <a href="/notifications">Limpiar</a>':''}</span>
          ${!partial&&rows.some(row=>!row.seen)?change({change:'page',revision},'Marcar página como vista','al-all'):''}</div>
        ${rows.length?rows.map(record).join(''):`<div class="al-empty">${icon(filtered?'search':'check')}<h2>${filtered?'Sin coincidencias':partial?'Faltan los avisos de pago':'Sin avisos pendientes'}</h2><p>${filtered?'Cambia la búsqueda o quita los filtros.':'Las próximas novedades aparecerán aquí.'}</p></div>`}
        ${total>20?`<div class="al-line">${page?`<a href="${url({page:page-1})}">Anterior</a>`:''}<span>Página ${page+1} de ${Math.ceil(total/20)}</span>${(page+1)*20<total?`<a href="${url({page:page+1})}">Siguiente</a>`:''}</div>`:''}
      </div>
    </div>
    <p class="al-note">Mostramos la última respuesta recibida de cada conversación activa y los comentarios de los últimos 30 días. Las grabaciones aparecen con siete días de anticipación.</p>
  </section>`;
}

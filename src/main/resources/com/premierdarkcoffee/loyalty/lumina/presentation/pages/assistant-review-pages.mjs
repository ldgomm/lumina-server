import { operationLabels } from '../../businesses/operation-state.mjs';
import { assistantStage, reviewLabel, sheetFields } from '../../assistant/review.mjs';
import { badge, button, card, esc, form, hidden, localLink, textarea, timestamp } from './components.mjs';

const queue='/admin/assistant';
export const reviewPath = id => '/admin/businesses/'+id+'/assistant';
const filters=[['PENDING','Por revisar'],['CHANGES','Con cambios solicitados'],['APPROVED','Aprobadas']];

export function sheetDetails(values) {
  const fields=Object.entries(sheetFields).map(([key,[caption]])=>
    '<dt>'+esc(caption)+'</dt><dd>'+esc(values[key] || 'Sin especificar')+'</dd>');
  return '<dl class="ai-sheet">'+fields.join('')+'</dl>';
}

export function reviewQueuePage(state,page,rows) {
  const url=(value,n=0)=>queue+'?view='+value+'&page='+n;
  const tabs=filters.map(([key,name])=>`<a href="${esc(url(key))}"${state===key?' aria-current="page" class="btn"':' class="btn secondary"'}>${name}</a>`);
  const items=rows.slice(0,30).map(row=>{
    const date=state==='PENDING'?row.submitted_at:row.reviewed_at;
    return `<li><div><strong>${localLink(reviewPath(row.company_id),row.name)}</strong><small>${esc(reviewLabel(row.review_state))}${date?' · '+esc(timestamp(date)):''}</small></div>${localLink(reviewPath(row.company_id),state==='PENDING'?'Revisar ficha':'Ver ficha','btn secondary')}</li>`;
  }).join('');
  const pager=[page?localLink(url(state,page-1),'← Anterior'):'',rows.length>30?localLink(url(state,page+1),'Siguiente →'):''].join('');
  const empty=state==='PENDING'?'No hay fichas pendientes de revisión.':'No hay fichas en este estado.';
  return {title:'Solicitudes de Lúmina IA',body:`<div class="ai-workspace"><nav class="actions" aria-label="Estado de las solicitudes">${tabs.join('')}</nav>${card(filters.find(([key])=>key===state)[1],items?'<ul class="ai-reviews">'+items+'</ul>':'<p>'+empty+'</p>')}<nav class="actions">${pager}</nav></div>`};
}

export function reviewDetailPage(actor,p,state,platform,{error='',note='',notice=''}={}) {
  const path=reviewPath(p.company_id);
  let controls='';
  if (p.review_state==='PENDING' && state==='ACTIVE') {
    const rev=hidden('revision',p.revision);
    controls=card('Resolver solicitud',
      form(path,actor,rev+hidden('decision','approve')+button('Aprobar Lúmina IA'))+
      `<details${error?' open':''}><summary>Solicitar cambios</summary>${form(path,actor,rev+hidden('decision','changes')+textarea('note','Qué debe ajustar el negocio','required maxlength="800" rows="3"',note)+button('Enviar observación','secondary'))}</details>`,
      'La aprobación permite que el dueño conecte su WhatsApp y active las respuestas.');
  }
  const last=p.review_state==='CHANGES'?`<p><strong>Cambios solicitados</strong></p><p class="ai-verbatim">${esc(p.review_note)}</p>`:'';
  const date=p.submitted_at?`<p>Último envío · ${esc(timestamp(p.submitted_at))}</p>`:'';
  const blocked=state!=='ACTIVE'?`<p>Estado del negocio · ${esc(operationLabels[state])}. La ficha se conserva para consulta.</p>`:'';
  return {title:'Lúmina IA · '+p.name,notice,body:`<div class="ai-workspace">${localLink(queue,'← Solicitudes de Lúmina IA')}${error?`<p class="notice" role="alert">${esc(error)}</p>`:''}
    ${card('Ficha enviada por '+p.name,badge(assistantStage(p,platform))+date+blocked+sheetDetails(p)+last)}${controls}</div>`};
}

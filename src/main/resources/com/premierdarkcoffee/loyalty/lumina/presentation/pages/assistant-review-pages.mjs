import { operationLabels } from '../../businesses/operation-state.mjs';
import { assistantStage, reviewLabel, sheetFields } from '../../assistant/review.mjs';
import { badge, button, card, esc, form, hidden, localLink, textarea, timestamp } from './components.mjs';

const queue='/requests?area=AI';
export const reviewPath = id => '/admin/businesses/'+id+'/assistant';
export function sheetDetails(values) {
  const fields=Object.entries(sheetFields).map(([key,[caption]])=>
    '<dt>'+esc(caption)+'</dt><dd>'+esc(values[key] || 'Sin especificar')+'</dd>');
  return '<dl class="ai-sheet">'+fields.join('')+'</dl>';
}

export function reviewDetailPage(actor,p,state,platform,{error='',note='',notice='',conversation=null}={}) {
  const path=reviewPath(p.company_id);
  let controls='';
  if (p.review_state==='PENDING' && state==='ACTIVE') {
    const rev=hidden('revision',p.revision);
    controls=card('Resolver solicitud',
      form(path,actor,rev+hidden('decision','approve')+button(p.live?'Aprobar y publicar cambios':'Aprobar Lúmina IA'))+
      `<details${error?' open':''}><summary>Solicitar cambios</summary>${form(path,actor,rev+hidden('decision','changes')+textarea('note','Qué debe ajustar el negocio','required maxlength="800" rows="3"',note)+button('Enviar observación','secondary'))}</details>`,
      p.live?'La aprobación publicará únicamente la versión enviada en los canales del negocio.':'La aprobación permite al dueño configurar WhatsApp y el chat web.');
  }
  const diff=p.live?Object.keys(sheetFields).filter(key=>p[key]!==p.live[key]).map(key=>sheetFields[key][0]):[];
  const compare=p.live?card('Ficha vigente',sheetDetails(p.live),diff.length?'Campos modificados · '+diff.join(' · '):'Revalidación de la versión actual.'):'';
  const last=p.review_state==='CHANGES'?`<p><strong>Cambios solicitados</strong></p><p class="ai-verbatim">${esc(p.review_note)}</p>`:'';
  const date=p.submitted_at?`<p>Último envío · ${esc(timestamp(p.submitted_at))}</p>`:'';
  const blocked=state!=='ACTIVE'?`<p>Estado del negocio · ${esc(operationLabels[state])}. La ficha se conserva para consulta.</p>`:'';
  return {title:'Lúmina IA · '+p.name,notice,body:`<div class="ai-workspace">${localLink(queue,'← Solicitudes')+(conversation?' · '+localLink(conversation,'Conversación de la solicitud'):'')}${error?`<p class="notice" role="alert">${esc(error)}</p>`:''}
    ${compare}${card((p.live?'Cambios enviados por ':'Ficha enviada por ')+p.name,badge(assistantStage(p,platform))+date+blocked+sheetDetails(p)+last)}${controls}</div>`};
}

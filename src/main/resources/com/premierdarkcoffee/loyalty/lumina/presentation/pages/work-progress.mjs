import { workHold } from '../../businesses/operation-state.mjs';
import { canRequest } from '../../access/content-policy.mjs';
import { areas } from '../../shared/domain.mjs';
import { serviceName } from '../../memberships/catalog.mjs';
import { badge, workBadge, esc, localLink, timestamp } from './components.mjs';
import { icon } from './icons.mjs';

const marks={SOCIAL:'social',WALLET:'wallet',MAPS:'maps',WEB:'web',BRAND:'content'};
export function requestNextStep(row,actor) {
  const hold=workHold(row);
  if(hold)return {title:hold.detail,caption:'Consultar historial',anchor:'#details'};
  if(row.status==='CANCELLED')return {title:'Solicitud cancelada',caption:'Ver historial',anchor:'#history'};
  if(row.status==='DELIVERED'&&row.type==='PLAN')return {title:'Solicitud completada',caption:'Ver solicitud',anchor:'#details'};
  if(row.status==='DELIVERED')return row.type==='VISIT'?
    {title:'Visita realizada',caption:'Ver visita',anchor:'#visits'}:
    {title:'Trabajo entregado',caption:'Ver entregas',anchor:'#deliverables'};
  if(actor?.kind==='AGENCY'&&!actor.readOnlyCompany&&row.status==='PRODUCTION'&&row.approved_piece_id)return {
    title:'Una pieza ya está aprobada',caption:'Completar entrega',anchor:'#edit-'+row.approved_piece_id,
  };
  if(row.status==='QUOTED')return actor?.kind==='OWNER'?
    {title:'Tu cotización está lista',caption:'Revisar cotización',anchor:'#quote',attention:true}:
    {title:'Cotización en revisión',caption:'Ver solicitud',anchor:'#details'};
  if(row.status==='PRODUCTION'&&row.in_review>0) {
    const request={...row,platforms:row.platforms||(row.targets?row.targets.split(','):[])};
    const approve=actor&&actor.kind!=='AGENCY'&&canRequest(actor,request,'APPROVE');
    return {title:approve?`${row.in_review} ${row.in_review===1?'entrega por revisar':'entregas por revisar'}`:'Entregables en revisión',
      caption:approve?'Revisar entrega':'Ver entregables',anchor:'#piece-'+row.review_piece_id,attention:!!approve};
  }
  const states={NEW:'Recibimos tu solicitud',REVIEW:'Estamos coordinando los detalles',APPROVED:'Listo para coordinar',SCHEDULED:'Grabación programada',PRODUCTION:'Trabajo en producción'};
  return {title:states[row.status]||'Consulta el avance',caption:row.status==='SCHEDULED'?'Ver visita':'Ver detalle',anchor:row.status==='SCHEDULED'?'#visits':''};
}

export function requestCards(rows,url,{actor=null,showCompany=false,resolveLink=null}={}) {
  return `<div class="request-list">${rows.map(row=>{
    const next=requestNextStep(row,actor),work=!['VISIT','PLAN'].includes(row.type);
    const target=(resolveLink?resolveLink(row):url('/requests/'+row.id))+(work||!next.anchor.startsWith('#piece-')?next.anchor:'');
    return `<a class="request-record work-record${next.attention?' work-needs-review':''}" href="${esc(target)}">
      <span class="service-symbol" aria-hidden="true">${icon(marks[row.channel]||'content')}</span><div class="work-record-main">
      <div class="request-record-meta">${showCompany?`${esc(row.company_name)} · `:''}${esc(areas[row.channel]||row.channel)} · ${esc(serviceName(row.service))}${row.type==='COURTESY'?' · Cortesía':''}</div>
      <h3>${esc(row.title)}</h3><p class="work-next">${esc(next.title)}</p>
      ${work&&Number.isInteger(row.delivered)&&row.quantity>1?`<div class="work-progress"><span class="request-delivery-count">${row.delivered} de ${row.quantity} piezas entregadas</span><progress max="${row.quantity}" value="${row.delivered}" aria-label="Piezas entregadas de ${esc(row.title)}"></progress></div>`:''}
      ${row.created_at?`<time datetime="${esc(row.created_at)}">Solicitada: ${esc(timestamp(row.created_at))}</time>`:''}</div>
      <div class="request-record-state">${next.attention?badge('Tu revisión'):workBadge(row)}<span>${esc(next.caption)} ${icon('arrow')}</span></div></a>`;
  }).join('')||'<div class="request-empty"><h3>Tu próxima idea empieza aquí.</h3><p>Cuando envíes una solicitud, podrás seguir su avance y revisar las entregas en este espacio.</p></div>'}</div>`;
}

function piecePreview(row,requestHref) {
  if(!row.preview_id)return '';
  const address=new URL(requestHref,'http://localhost');
  address.pathname+='/files/'+encodeURIComponent(row.preview_id);
  const href=esc(address.pathname+address.search);
  return `<details class="piece-preview" data-piece-preview="${esc(row.preview_type)}"><summary>${row.preview_type==='application/pdf'?'Archivo PDF':'Vista previa'} · Versión ${esc(row.preview_version)}</summary>
    <div class="piece-media"></div><a href="${href}" target="_blank" rel="noopener" data-preview-file>${esc(row.preview_label)} <span class="sr-only">(abre otra pestaña)</span> ↗</a></details>`;
}
export function pieceCards(rows,actor,resolveLink,{showCompany=false}={}) {
  return `<div class="piece-grid">${rows.map(row=>{
    if(!row.request_id&&row.request_type==='COURTESY'){
      const href=actor.kind==='AGENCY'?'/admin/businesses/'+row.company_id+'/courtesy':'/courtesy';
      return `<article class="piece-summary"><div class="piece-summary-top"><span class="service-symbol">${icon('social')}</span>${workBadge(row)}</div>
        ${showCompany?`<p class="eyebrow">${esc(row.company_name)}</p>`:''}<h3>Video de cortesía</h3>
        <p class="piece-hint">Entrega registrada el ${esc(timestamp(row.created_at))}.</p>${localLink(href,'Consultar entrega →','btn secondary')}</article>`;
    }
    const request={...row,id:row.request_id,channel:'SOCIAL',type:row.request_type,platforms:row.targets?row.targets.split(','):[]};
    const held=workHold(row);
    const review=!held&&row.status==='REVIEW'&&row.request_status==='PRODUCTION';
    const approve=review&&actor.kind!=='AGENCY'&&canRequest(actor,request,'APPROVE');
    const agencyWork=!held&&actor.kind==='AGENCY'&&!actor.readOnlyCompany&&!['CANCELLED','DELIVERED'].includes(row.request_status);
    const action=held?'Consultar archivos':approve?'Revisar pieza':row.status==='DELIVERED'?'Ver archivos y evidencias':agencyWork&&row.status==='APPROVED'?'Completar entrega':agencyWork?'Abrir producción':'Ver archivos y avance';
    const hint=held?held.detail:row.status==='DELIVERED'?'Entrega final':row.status==='APPROVED'?'Aprobada · pendiente de entrega':approve?'Abre los archivos y aprueba o pide cambios.':review?'En revisión por el negocio':'Lúmina está preparando esta pieza.';
    const anchor=agencyWork&&row.status==='APPROVED'?'#edit-'+row.id:'#piece-'+row.id;
    return `<article class="piece-summary${approve?' work-needs-review':''}"><div class="rs-copy"><div class="piece-summary-top"><span class="service-symbol" aria-hidden="true">${icon('social')}</span>${workBadge(row)}</div>
      ${showCompany?`<p class="eyebrow">${esc(row.company_name)}</p>`:''}<h3>${esc(row.title)}</h3><p class="piece-request">${esc(row.request_title)}</p><p class="piece-hint">${esc(hint)}</p>
      <div class="piece-summary-meta"><span>${icon('content')}${row.evidence_count} ${row.evidence_count===1?'archivo o enlace':'archivos o enlaces'}</span>${row.recorded_at?`<time datetime="${esc(row.recorded_at)}">Grabado: ${esc(timestamp(row.recorded_at))}</time>`:''}</div>
      ${row.note_count?`<div class="rs-summary"><span>${row.note_count===1?'1 comentario':row.note_count+' comentarios'}</span>${row.fix_count?`<strong>${row.fix_count===1?'1 corrección pendiente':row.fix_count+' correcciones pendientes'}</strong>`:''}</div>`:''}
      </div><div class="rs-links">${piecePreview(row,resolveLink(row))}
      ${row.preview_id&&/^(image|video)\//.test(row.preview_type)?localLink(resolveLink(row)+'#studio-'+row.preview_id,'Abrir estudio','btn rs-go'):''}</div>
      ${localLink(resolveLink(row)+anchor,action+' →','btn '+(approve?'':'secondary'))}</article>`;
  }).join('')}</div>`;
}

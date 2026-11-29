import { button, card, check, textarea, displayAmount, esc, external, form, hidden, input, localLink, timestamp } from './components.mjs';
import { localDay, uuid } from '../../shared/domain.mjs';
import { videoEnd, videoStart, videoTerms, videoUnitMinor } from '../../campaigns/december-video.mjs';
import { contactField } from './contact.mjs';
import { icon } from './icons.mjs';

export function courtesyNotice(actor,state,returnTo) {
  const {compact}=state;
  const copy={summary:'Videos a $10 · Diciembre',title:'En diciembre, cada video cuesta $10',
    detail:'Para los videos que hagamos del 1 al 31 de diciembre de 2026. Uno cuesta $10, tres cuestan $30. Puedes pedir la cantidad que necesites.',
    action:'Solicitar videos'};
  const status='promotion';
  const toggle = form('/courtesy/display', actor, hidden('compact', compact ? '0' : '1') + hidden('return_to', returnTo) +
    `<button type="submit" class="courtesy-toggle" aria-expanded="${!compact}" aria-controls="courtesy-description">
      <span class="courtesy-summary">${esc(copy.summary)}<span class="sr-only">. Mostrar detalles de la promoción</span></span>
      <span class="courtesy-minimize">Minimizar<span class="sr-only"> aviso de la promoción</span></span>
      <span class="courtesy-chevron" aria-hidden="true"></span>
    </button>`, 'courtesy-display');
  return `<aside class="courtesy-notice" aria-label="Promoción de videos de diciembre" data-compact="${compact}" data-status="${status}">
    <div class="courtesy-details" id="courtesy-description"${compact ? ' hidden' : ''}>
      <span class="courtesy-symbol" aria-hidden="true">${icon('social')}</span>
      <div><h2>${esc(copy.title)}</h2><p>${esc(copy.detail)}</p></div>
    </div>
    ${toggle}${localLink('/december-videos', copy.action, 'btn courtesy-action')}
    <span class="courtesy-error" role="status"></span></aside>`;
}

export function courtesyOwnerPage(actor,company,state,values={},error='') {
  const back=localLink(actor.welcome_done?'/home':'/welcome',actor.welcome_done?'← Volver a mi negocio':'← Volver a la bienvenida');
  const alert=error?`<p class="notice" role="alert">${esc(error)}</p>`:'';
  if(state.status==='delivered') {
    const receipt=state.delivery;
    const details=receipt?`<p>Entrega registrada el ${esc(timestamp(receipt.delivered_at))}.</p>`:'';
    return {title:'Tu video de cortesía',omitCourtesy:true,body:card('Video entregado',details+
      (receipt?.video_url?`<p>${external(receipt.video_url,'Abrir mi video')}</p>`:'')+
      (state.request?localLink('/requests/'+state.request.id+'#deliverables','Consultar entrega y archivos','btn'):'')+
      ' <p>'+back+'</p>')};
  }
  return {title:'Video de cortesía',omitCourtesy:true,body:card('Solicitud anterior',back)};
}

export function decemberVideosPage(actor,company,values={},error='') {
  const today=localDay(),minimum=today>videoStart?today:videoStart;
  return {title:'Videos de diciembre',omitCourtesy:true,body:card('Cada video cuesta $10',
    (error?'<p class="notice" role="alert">'+esc(error)+'</p>':'')+
    form('/requests',actor,hidden('type','CONTENT')+hidden('channel','SOCIAL')+hidden('service','VIDEO')+
      hidden('campaign','DECEMBER_VIDEO')+hidden('request_key',values.request_key||uuid())+
      input('title','¿Qué quieres mostrar?','text','required minlength="2" maxlength="150"',values.title||'')+
      input('quantity','Cantidad de videos','number','required min="1" step="1" data-video-quantity',values.quantity||'1')+
      input('production_on','¿Qué día de diciembre te gustaría realizar los videos?','date','required min="'+minimum+'" max="'+videoEnd+'"',values.production_on||'')+
      textarea('brief','Cuéntanos tu idea (opcional)','maxlength="4000" rows="3"',values.brief||'')+contactField(values.phone??company.phone)+
      '<p aria-live="polite" data-video-total>Precio por video: '+displayAmount(videoUnitMinor)+'.</p>'+button('Revisar mi solicitud'))+
      localLink('/home','Volver a mi negocio'),videoTerms)};
}

export function courtesyAdminSummary(company,state) {
  if(!state.delivery && (!state.request||state.status==='cancelled'))return '';
  const copy={requested:'El negocio ya solicitó su video.',delivered:'Video entregado.'}[state.status];
  return card('Video de cortesía','<p>'+esc(copy)+'</p>'+localLink('/admin/businesses/'+company.id+'/courtesy',state.status==='delivered'?'Consultar entrega':'Gestionar cortesía','btn secondary'));
}

export function courtesyAdminPage(actor,company,state,operating,values={},error='') {
  const base='/admin/businesses/'+company.id, back=localLink(base,'← Volver al negocio');
  const reqLink=state.request?localLink('/agency/requests/'+state.request.id+'?company='+company.id,'Ver solicitud'):'';
  const delivered=state.status==='delivered', receipt=state.delivery;
  let body;
  if(delivered) {
    body='<p>El video de cortesía de '+esc(company.name)+' figura como entregado.</p>'+
      (receipt?'<p>'+esc(timestamp(receipt.delivered_at))+'</p>':'')+
      (receipt?.video_url?external(receipt.video_url,'Ver video'):'');
  } else {
    const current={available:'Este negocio no tiene una cortesía pendiente.',requested:'El negocio ya solicitó su video.',cancelled:'La solicitud anterior está cancelada.'}[state.status];
    body='<p>'+esc(current)+'</p>';
    if(operating && state.request && state.status==='requested')body+=form(base+'/courtesy',actor,hidden('request_id',state.request?.id||'')+hidden('revision',state.request?.revision||0)+
      '<p>Registra la entrega cuando el negocio ya haya recibido el video, incluso si se lo enviaste por otro medio.</p>'+
      (['SCHEDULED','PRODUCTION'].includes(state.request?.status)?'<p>Al confirmar, se cierra esta solicitud y se cancelan los borradores y grabaciones pendientes. El historial se conserva.</p>':'')+
      input('video_url','Enlace al video (opcional)','url','maxlength="1500" placeholder="https://…"',values.video_url||'')+
      check('confirm','Confirmo que '+company.name+' ya recibió su video gratis.',false,true)+button('Marcar como entregado'));

  }
  return {title:'Video de cortesía · '+company.name,body:card(delivered?'Video entregado':'Entrega del video de cortesía',
    (error?`<p role="alert" class="notice">${esc(error)}</p>`:'')+body+'<div class="actions">'+reqLink+back+'</div>')};
}

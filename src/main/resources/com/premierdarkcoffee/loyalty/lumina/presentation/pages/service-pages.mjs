import { channels, localDay } from '../../shared/domain.mjs';
import { metrics } from '../../analytics/reporting.mjs';
import { badge, button, card, disclosure, displayAmount, esc, external, form, hidden, input, label, message,
  number, select, table, textarea, timestamp, localLink } from './components.mjs';

export function metricsPage(actor,url,data,route='/reports') {
  const today=localDay();
  const rules='required min="2000-01-01" max="'+today+'" aria-describedby="period-status"';
  const filters = `<form action="${esc(url(route).split('?')[0])}" class="report-period" data-report-period>
    ${actor.kind==='AGENCY'?hidden('company',new URL(url('/reports'),'http://localhost').searchParams.get('company')):''}
    ${route==='/content'?hidden('view','metrics'):''}
    <div class="rp-shortcuts" role="group" aria-label="Períodos rápidos" hidden>
      <button type="button" data-days="7">7 días</button>
      <button type="button" data-days="30">30 días</button>
      <button type="button" data-days="90">90 días</button>
      <button type="button" data-days="month">Este mes</button>
      <button type="button" data-days="last">Mes anterior</button>
    </div>
    <div class="rp-fields">${input('from','Desde','date',rules,data.from)}${input('to','Hasta','date',rules,data.to)}
      ${button('Actualizar','rp-apply')}</div>
    <div class="rp-note"><span id="period-status" role="status" aria-atomic="true"></span>
      <button type="reset" hidden>Deshacer</button></div>
  </form>`;
  const freshness=data.freshness||[],missing=freshness.filter(p=>p.state==='unmeasured').length,stale=freshness.filter(p=>p.state==='stale').length;
  const status=card('Calidad de los datos',`<div class="stat-grid"><div class="stat"><span>Sin medición</span><strong>${missing}</strong></div><div class="stat"><span>Sin actualizar hace 7 días o más</span><strong>${stale}</strong></div><div class="stat"><span>Publicaciones registradas</span><strong>${freshness.length}</strong></div></div><p class="muted">Estado al cierre del período seleccionado. Los valores se registran manualmente.</p>${missing||stale?'<a class="rp-follow" href="#report-follow-up">Ver publicaciones por actualizar</a>':''}`);
  const inactive=data.rows.filter(row=>!row.publications).map(row=>esc(channels[row.channel]));
  const empty=inactive.length?card(freshness.length?'Redes sin publicaciones':'Aún no hay publicaciones para analizar',
    '<p>Sin publicaciones registradas hasta el final del período en '+inactive.join(', ')+'.</p>'):'';
  const blocks = data.rows.filter(row=>row.publications).map(row=>card(channels[row.channel],`
    <p><strong>${row.measured}</strong> de ${row.publications} publicaciones con un corte en el período</p>
    ${row.publications?`<meter class="metrics-coverage" min="0" max="${row.publications}" value="${row.measured}" aria-label="Publicaciones medidas de ${esc(channels[row.channel])}">${row.measured} de ${row.publications}</meter>`:''}
    ${table(['Indicador','Último corte','Publicaciones medidas','Cambio comparable'],Object.entries(metrics).map(([key,name])=>{
      const coverage=row.coverage[key],baseline=row.baseline?.[key]||0n;
      const percent=coverage.comparable&&baseline>0n?Number(row.changes[key]*10000n/baseline)/100:null;
      return [esc(name),coverage.observed?number(row.values[key]):'—',coverage.observed+' de '+row.publications,
        coverage.comparable?`${row.changes[key]>0n?'+':''}${number(row.changes[key])}${percent!==null?' ('+(percent>0?'+':'')+number(percent)+'%)':''}<br><small>${coverage.comparable} comparadas${baseline===0n?' · sin base para porcentaje':''}</small>`:'Sin corte anterior'];
    }))}`)).join('');
  const updates=freshness.length?card('Seguimiento de publicaciones',table(['Publicación','Red','Última medición','Estado',''],freshness.slice(0,30).map(pub=>[
    esc(pub.title),esc(channels[pub.channel]),pub.latest?esc(timestamp(pub.latest)):'Sin datos',badge(pub.state==='unmeasured'?'Sin medición':pub.state==='stale'?pub.age+' días sin actualizar':'Actualizada',pub.state==='fresh'?'success':'warning'),
    localLink(url('/requests/'+pub.request_id)+'#'+(actor.kind==='AGENCY'&&!actor.readOnlyCompany?'measure-'+pub.id:'piece-'+pub.piece_id),actor.kind==='AGENCY'&&!actor.readOnlyCompany?'Registrar medición':'Ver publicación'),
  ]))+(freshness.length>30?'<p class="muted">Primeras 30 publicaciones, priorizando las que necesitan medición.</p>':'')):'';
  const intro='Fuente manual. Comparamos cada publicación con su última medición anterior al período, si existe.';
  const note='<p class="billing-footnote">El cambio incluye las publicaciones con ambos cortes. Las vistas y el alcance de varias redes pueden incluir a una misma persona.</p>';
  return card('Período de análisis',filters,intro)+(freshness.length?status+blocks+note+'<div id="report-follow-up">'+updates+'</div>':'')+empty;

}
export function mapsPage(actor,url,locations) {
  const admin = actor.kind==='AGENCY'&&!actor.readOnlyCompany;
  const cards = locations.map(loc=>{
    const last = loc.cuts[0];
    const previous = loc.cuts[1];
    const pending=loc.reviews.filter(r=>r.status==='PENDING'||r.status==='DRAFT').length;
    const change=previous&&last?last.review_count-previous.review_count:null;
    const view=last?`<dl class="map-summary"><div><dt>Calificación registrada</dt><dd>${last.rating_hundredths===null?'Sin calificación':(last.rating_hundredths/100).toFixed(2)+' / 5'}</dd></div>
      <div><dt>Reseñas registradas</dt><dd>${number(last.review_count)} ${change!==null?'<small>Cambio '+(change>=0?'+':'')+number(change)+'</small>':''}</dd></div>
      <div><dt>Respuestas pendientes en la lista</dt><dd>${number(pending)}</dd></div></dl>`:message('Aún no hay un corte para esta ubicación.');
    const cuts = table(['Fecha de corte','Calificación','Reseñas','Observaciones'],loc.cuts.map(row=>[
      esc(timestamp(row.observed_at)),row.rating_hundredths===null ? '—' : (row.rating_hundredths/100).toFixed(2),
      number(row.review_count),esc(row.notes),
    ]),'Sin cortes registrados.');
    const reviews = table(['Fecha','Estrellas','Referencia','Resumen','Respuesta','Estado'],loc.reviews.map(row=>[
      esc(row.reviewed_on),esc(row.stars+' / 5'),esc(row.reference),esc(row.summary),esc(row.response),badge(row.status),
    ]),'Sin reseñas registradas.');
    return card(loc.name,`<p>${external(loc.url,'Abrir ficha de Google Maps')}</p>${view}
      ${disclosure('Historial de mediciones',cuts)}${disclosure('Registro de reseñas',reviews)}
      ${admin ? disclosure('Añadir medición',form(url('/maps/measurement'),actor,`${hidden('location',loc.id)}
        <div class="fields three">${input('observed','Fecha y hora','datetime-local','required')}
        ${input('count','Reseñas totales','number','required min="0"')}
        ${input('rating','Calificación de 1 a 5','text','inputmode="decimal"')}</div>
        ${textarea('notes','Observaciones','maxlength="1000"')}${button('Guardar medición')}`)) : ''}
      ${admin ? disclosure('Registrar o actualizar reseña',form(url('/maps/review'),actor,`${hidden('location',loc.id)}
        <div class="fields three">${input('reference','Referencia única','text','required maxlength="400"')}
        ${input('date','Fecha','date','required')}${input('stars','Estrellas','number','required min="1" max="5"')}</div>
        ${textarea('summary','Resumen','maxlength="1500"')}${textarea('response','Respuesta o borrador','maxlength="1500"')}
        ${select('status','Estado',['PENDING','DRAFT','ANSWERED'].map(value=>[value,label(value)]))}${button('Guardar reseña')}`)) : ''}`);
  }).join('');
  return `${admin ? disclosure('Añadir ubicación',form(url('/maps/location'),actor,`<div class="fields two">
    ${input('name','Nombre de la ubicación','text','required maxlength="120"')}
    ${input('url','Enlace HTTPS de la ficha','url','required maxlength="1500"')}</div>${button('Registrar ubicación')}`)) : ''}
    ${cards || card('Ubicaciones',message('Las fichas de tus sucursales aparecerán aquí.'))}`;
}

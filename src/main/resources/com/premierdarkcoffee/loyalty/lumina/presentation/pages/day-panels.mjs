import { icon } from './icons.mjs';
import { displayAmount, esc, localLink, timestamp } from './components.mjs';
import { visitTime } from './visit-time.mjs';
import { serviceInfo } from './service-center.mjs';
import { serviceTotal } from '../../memberships/service-agenda.mjs';
import { readableDay } from '../../memberships/rates.mjs';
import { transferCoverage } from '../../billing/transfer-updates.mjs';
import { isBillingDate, zone } from '../../shared/domain.mjs';

const calendarMonth=new Intl.DateTimeFormat('es-EC',{timeZone:zone,month:'short'});
const codeFor={wallet:'WALLET',social:'SOCIAL',maps:'MAPS',web:'WEB',content:'BRAND',chat:'AI'};

export function serviceTiles(modules,day,url){
  const model=day.model;
  if(!modules.length)return '';
  return `<section class="db-services" aria-label="Accesos a tus servicios">
    <div class="db-title"><h2>${model?'Mis servicios':'Mis áreas'}</h2>${localLink('/services',model?'Gestionar servicios':'Ver mis accesos','db-link')}</div>
    <div class="home-modules">${modules.map(([mark,title,hint,path])=>{
      const code=codeFor[mark];
      let state=model?'Espacio abierto':'Disponible';
      if(model&&code){
        const info=serviceInfo(code,true,model);
        state=info.tag||state;
        if(code==='SOCIAL'&&day.videoReviews) state=day.videoReviews===1?'1 video por revisar':day.videoReviews+' videos por revisar';
      }
      if(mark==='plans')state='Ver precios';
      if(mark==='wallet'&&!model&&title.includes('Caja'))state=hint;
      return `<a class="db-module" data-area="${mark}" href="${esc(url(path))}" aria-label="Abrir ${esc(title)}" aria-describedby="db-state-${mark}">
        <span aria-hidden="true" class="db-lens">${icon(mark)}</span><span><strong>${esc(title)}</strong><small id="db-state-${mark}">${esc(state)}</small></span>${icon('chevron')}</a>`;
    }).join('')}</div></section>`;
}

function paymentPreview({days,jobs}){
  const block=(label,lines)=>`<section><h3>${esc(label)}<b>${esc(displayAmount(serviceTotal(lines)))}</b></h3>
    ${lines.map(({name,amount,rate,period})=>`<div class="db-cost"><span>${esc(name)}
      ${period?`<small>${esc(readableDay(period.start))} – ${esc(readableDay(period.through))}</small>`:''}
      ${period&&period.days<period.total?`<small>${esc(displayAmount(rate))} × ${period.days} de ${period.total} días</small>`:''}</span>
      <b>${esc(displayAmount(amount))}</b></div>`).join('')}</section>`;
  return `<dialog class="db-pop" aria-labelledby="db-payments-title" id="db-payments">
    <header><h2 id="db-payments-title">Próximos pagos</h2><button type="button" data-db-close aria-label="Cerrar próximos pagos">×</button></header>
    ${days.map(next=>block(readableDay(next.day),next.lines)).join('')}
    ${jobs.length?block('Al entregar',jobs):''}
    <p>Estos importes aún no forman parte del saldo pendiente. Wallet y los paquetes se consultan por separado.</p>
    <nav aria-label="Acciones de pago">${days.length?`<a href="/services/calendar.ics" download>${icon('calendar')}Guardar fechas</a>`:''}
    ${localLink('/services#sc-agenda','Ver mis servicios')}</nav></dialog>`;
}

export function balanceCard({model,walletRead}){
  if(!model)return '';
  const account=walletRead?.account, s=account?.summary;
  const known=Number.isSafeInteger(s?.balanceMinor)&&s.balanceMinor>=0;
  const money=n=>displayAmount(n,account?.business?.currency);
  const coverage=known&&transferCoverage(s.balanceMinor,s.pendingMinor);
  const hasDue=known&&s.balanceMinor>0&&isBillingDate(s.nextDueOn);
  const state=!known?(walletRead?.unavailable?'Saldo no disponible':'Consultar saldo'):
    s.overdueMinor>0?'Hay cargos vencidos':!s.balanceMinor?'Al día':coverage?.pending===s.balanceMinor?'En revisión':'Por pagar';
  // Unbilled calendar cuts are separate from the balance already issued by accounting.
  const next=model.agenda.days[0];
  const deliveries=model.agenda.jobs;
  const nextCut=next||deliveries.length?`<a class="db-cut" href="/services#sc-agenda" data-db-payments>
    ${icon('calendar')}<span><b>${next?esc(next.lines.map(l=>l.name).join(' y ')):'Al entregar'}</b>
    <small>${next?'Próximo corte · '+esc(readableDay(next.day)):deliveries.length===1?esc(deliveries[0].name):deliveries.length+' pedidos'}</small></span>
    <strong>${esc(displayAmount(serviceTotal(next?.lines||deliveries)))}</strong>${icon('chevron')}</a>`:'';
  const status=known?(s.overdueMinor>0?'late':s.balanceMinor?'open':'clear'):'unknown';
  return `<section class="db-glass db-balance" aria-label="Cuenta del negocio" data-account-state="${status}">
    <a class="db-statement" href="/billing"><span>${icon('receipt')}${known?'Saldo pendiente':'Cuenta y pagos'}${icon('arrow')}</span>
    ${known?`<strong>${esc(money(s.balanceMinor))}</strong>`:''}
    <span class="db-state">${esc(state)}${hasDue?' · '+esc(readableDay(s.nextDueOn)):''}</span></a>
    ${coverage?.pending?`<a class="db-report" href="/billing/transfers">${esc(money(coverage.pending))} en revisión${coverage.available?' · '+esc(money(coverage.available))+' por informar':''}</a>`:''}
    ${nextCut||localLink('/billing?view=payments','Pagos y comprobantes','db-history')}
    ${nextCut?paymentPreview(model.agenda):''}
    </section>`;
}

export function workQueue(day,upcoming){
  const {pieces,visits}=day;
  if(!pieces.length&&!visits.length&&!day.pending)return '';
  const schedule=visits.length?`<section class="db-glass db-events">
    <div class="db-title"><h2>Grabaciones</h2>${localLink('/calendar?view=upcoming',upcoming>visits.length?'Ver las '+upcoming:'Ver agenda','db-link')}</div>
    ${visits.map(v=>{
      const t=visitTime(v.starts_at),month=calendarMonth.format(new Date(v.starts_at)).replace('.','');
      return `<a class="db-line" href="/requests/${esc(v.id)}#visits">
        <time datetime="${esc(v.starts_at)}"><b>${t.day.slice(-2)}</b>${esc(month)}</time>
        <span><b>${esc(v.title)}</b><small>${esc([t.relative||t.date,t.time,v.place].filter(Boolean).join(' · '))}</small></span>${icon('chevron')}</a>`;
    }).join('')}</section>`:'';
  const deliveries=pieces.length||day.pending?`<section class="db-glass db-pieces">
    <div class="db-title"><h2>Entregas</h2>${day.reviewCount?
      localLink('/attention?view=deliveries',day.reviewCount+' por revisar','db-link'):localLink('/requests?view=open','Ver solicitudes','db-link')}</div>
    ${day.pending?`<a class="db-line" href="/content?view=corrections"><span class="db-kind">${icon('conversation')}</span><span><b>${day.pending} ${day.pending===1?'corrección sin resolver':'correcciones sin resolver'}</b><small>Ver comentarios y versiones</small></span>${icon('chevron')}</a>`:''}
    ${pieces.map(piece=>{
      const stage=piece.canReview?'Revisar':piece.status==='APPROVED'?'Aprobada':piece.status==='REVIEW'?'En revisión':'En producción';
      const fragment=piece.studio_file?'studio-'+piece.studio_file:'piece-'+piece.id;
      return `<a class="db-line" href="/requests/${esc(piece.request_id)}#${esc(fragment)}">
        <span class="db-kind">${icon(['VIDEO','REEL','SHORT'].includes(piece.service)?'social':'content')}</span>
        <span><b>${esc(piece.title)}</b>${piece.studio_file?'<small>Abrir estudio</small>':piece.project!==piece.title?`<small>${esc(piece.project)}</small>`:''}</span>
        <span class="db-stage" data-state="${piece.canReview?'ready':piece.status}">${stage}</span>${icon('chevron')}</a>`;
    }).join('')}</section>`:'';
  return `<div class="db-queue">${deliveries}${schedule}</div>`;
}

export function recentBoard(recent,activity,url){
  const events=activity.map(event=>`<li><a href="${esc(url('/requests/'+event.id))}" class="db-line">
    <span class="db-user" aria-hidden="true">${esc(Array.from(event.person.trim())[0]||'·')}</span>
    <span><b>${esc(event.person)}</b><small>${esc(event.action)} · ${esc(event.title)}</small></span>
    <time datetime="${esc(event.happened_at)}">${esc(timestamp(event.happened_at))}</time>${icon('chevron')}</a></li>`).join('');
  return `<section class="db-glass db-inbox" aria-label="Actividad reciente">
    <div class="db-title">${events?`<fieldset class="db-switch"><legend class="sr-only">Actividad reciente</legend>
      <label><input type="radio" name="db-stream" value="requests" checked><span>Solicitudes recientes</span></label>
      <label><input type="radio" name="db-stream" value="team"><span>Actividad del equipo</span></label>
    </fieldset>`:'<h2>Solicitudes recientes</h2>'}
    ${localLink(url('/requests'),'Ver todas','db-link')}</div>
    <div class="db-recent">${recent?'<ul class="inbox-records">'+recent+'</ul>':'<p>Aún no hay solicitudes.</p>'}</div>
    ${events?`<ul class="db-timeline" aria-label="Actividad del equipo">${events}</ul>`:''}</section>`;
}

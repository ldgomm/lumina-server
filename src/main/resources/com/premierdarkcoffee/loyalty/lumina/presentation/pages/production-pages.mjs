import { contactField } from './contact.mjs';
import { businessHome } from './business-home.mjs';
import { composer, serviceChoices, requestCards } from './request-composer.mjs';
import { can } from '../../access/accounts.mjs';
import { areas, channels, uuid } from '../../shared/domain.mjs';
import { badge, button, card, esc, form, hidden, input, label, localLink, message,
  number, select, table, textarea, timestamp } from './components.mjs';

const stat = (caption,value) => `<div class="stat"><span>${esc(caption)}</span><strong>${number(value)}</strong></div>`;
export function companiesPage(companies, q) {
  const filter = `<form class="filter" action="/businesses"><div>${input('q','Buscar negocio','search','maxlength="100"',q)}</div>${button('Buscar','secondary')}</form>`;
  return card('Cartera de clientes',filter + table(['Negocio','Verificación','Contacto','Registro','Administración'],companies.map(company=>[
    localLink('/home?company='+company.id,company.name),company.approved ? badge('Verificado','success') : badge('Por verificar'),
    esc(company.phone),esc(timestamp(company.created_at)),localLink('/admin/businesses/'+company.id,'Administrar →')+' · '+localLink('/teams?company='+company.id,'Ver equipo'),
  ]),'Los negocios que se registren aparecerán aquí.'));
}
export function requestForm(actor,url,courtesy = false,selected='',onlySocial=false,values={}) {
  if (actor.kind==='AGENCY') return '';
  if(onlySocial)return composer(actor,url,{area:'SOCIAL',onlySocial:true,values});
  return Object.hasOwn(areas,selected)?composer(actor,url,{area:selected,values}):serviceChoices(actor,url);
}
export function homePage({actor,company,url,groups,videoRequested,videoDelivered,upcoming,cash,overview,day,walletEntry,transfers,pinned,summary,recent}) {
  if(actor.kind!=='AGENCY')return businessHome({actor,url,groups,videoRequested,videoDelivered,upcoming,cash,overview,day,walletEntry,transfers,pinned,summary,recent});
  const hasScopes = Object.keys(channels).some(channel=>can(actor,channel));
  const open = groups.filter(row=>!['CANCELLED','DELIVERED'].includes(row.status)).reduce((sum,row)=>sum+row.count,0);
  const approval = actor.kind === 'AGENCY' && !actor.readOnlyCompany && !company.approved ? card('Verifica el registro del negocio',
    `<p>Cédula terminada en <strong>${esc(company.document_hint)}</strong> · ${esc(company.phone)}</p>
    ${form(url('/businesses/verify'),actor,button('Marcar negocio verificado'))}`,
  'Confirma con el responsable que el negocio y sus datos le corresponden antes de iniciar producción o delegar Caja.') : '';
  return `${localLink('/admin/businesses/'+company.id,'Estado, suscripción y pagos','btn')}${approval}${actor.readOnlyCompany?`<div class="actions">${localLink('/agency/home?company='+company.id,'Abrir tareas de Lúmina','btn secondary')}</div>`:''}
    ${hasScopes ? `<section class="stat-grid" aria-label="Resumen de actividad">
      ${stat('Solicitudes abiertas',open)}${stat('Videos solicitados',videoRequested)}
      ${stat('Videos entregados',videoDelivered)}${stat('Próximas visitas',upcoming)}</section>` : ''}
    ${can(actor,'WALLET')?`<a class="wallet-entry-banner" href="${url('/wallet')}"><div><span class="eyebrow">LOYALTY / APPLE + GOOGLE</span><h2>Wallet, siempre a mano.</h2><p>Tarjetas, promociones y comunidad en un solo espacio.</p></div><span class="btn">Abrir Wallet →</span></a>`:''}
    ${can(actor,'SOCIAL')?`<a class="content-entry" href="${esc(url('/content'))}"><div><span class="eyebrow">MÓDULO DE CONTENIDO</span><h2>Tu producción, en un solo lugar.</h2><p>Solicitudes, grabaciones, aprobaciones, entregas y métricas.</p></div><span class="btn">Abrir Contenido →</span></a>`:''}
    <div class="card-grid">${hasScopes ? card('Producción y entregas',`<p>Consulta solicitudes, visitas, grabaciones, revisiones y enlaces de entrega.</p>
      <div class="actions">${localLink(url('/requests'),'Abrir solicitudes','btn')}${localLink(url('/calendar'),'Ver agenda','btn secondary')}</div>`) : ''}
    ${cash ? card('Loyalty · Caja',`<p>Sucursal asignada <strong>${esc(cash.branch_name)}</strong></p>${localLink('/cashier','Abrir Caja','btn')}`) : ''}
    ${actor.kind !== 'COLLABORATOR' ? card('Paquetes y servicios',`<p>Combina paquetes mensuales y trabajos puntuales. Consulta precios, fechas y cupos.</p>
      ${localLink(url('/plans'),'Ver paquetes','btn secondary')}`) : ''}
    ${!hasScopes && !cash ? card('Acceso pendiente',message('El dueño del negocio debe asignarte al menos un área.')) : ''}</div>`;
}
export function agendaPage(rows,url) {
  return card('Agenda de grabaciones',table(['Fecha y hora','Solicitud','Lugar','Estado','Grabación real'],rows.map(visit=>[
    esc(timestamp(visit.starts_at)),localLink(url('/requests/'+visit.request_id),visit.title),esc(visit.place),
    badge(visit.status),esc(timestamp(visit.recorded_at)),
  ]),'Las visitas programadas aparecerán aquí. Las fechas se muestran en la hora de Ecuador continental.'),
  'Las sugerencias del cliente aparecen dentro de cada solicitud. Solo las visitas confirmadas aparecen en la agenda.');
}
export { requestDetail } from './request-detail-pages.mjs';

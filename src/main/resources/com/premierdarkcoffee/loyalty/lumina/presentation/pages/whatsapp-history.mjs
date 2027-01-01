import { randomUUID } from 'node:crypto';
import {threadPanel,spendStyle} from './assistant-spend.mjs';
import {dateAt,human,timeAt} from '../../agenda/bookings.mjs';
import {receiptState} from './agenda-page.mjs';
import { badge, button, esc, form, hidden, input, localLink, conversationTime as compactTime, conversationHead, message, textarea, timestamp } from './components.mjs';

const at=seconds=>seconds?esc(timestamp(seconds*1000)):'Sin actividad';

const contact=peer=>/^\d+$/.test(peer)?'+'+peer:peer;
function timer(t,p) {
  if(!p.active)return '<span class="ia-hint">Respuestas inactivas</span>';
  if(!t.human)return '<span class="ia-hint">Sin pausa</span>';
  if(t.waitingForTeam)return '<span class="ia-hint">Retorno manual hasta que responda el equipo · Después, '+p.team_minutes+' min de espera</span>';
  if(!t.due)return '<span class="ia-hint">Retorno manual</span>';
  return `<span class="ia-clock">Retorno previsto de la IA ·
    <time datetime="${new Date(t.due*1000).toISOString()}">${at(t.due)}</time>
    <b data-ia-due="${t.due}" data-ia-mode="${t.mode}"></b></span>`;
}

const delivery={PENDING:'En cola',WORKING:'En proceso',SENDING:'Enviando',SENT:'Enviado',HELD:'En espera',REVIEW:'Envío por verificar',SKIPPED:'Sin envío'};
function bubble(name,body,info,kind) {
  return `<div class="ia-bubble ia-${kind}"><b>${esc(name)}</b><p dir="auto">${esc(body)}</p><small>${info}</small></div>`;
}
function turn(m) {
  const sent=delivery[m.state]||'Sin estado',date=compactTime(m.received);
  if(m.source==='TEAM')return bubble(m.reminder?'Agenda':'Equipo',m.body,date+' · '+sent,'out');
  const attachment=m.source==='MEDIA'?(m.body==='Mensaje de tipo image'?'Foto':m.body==='Mensaje de tipo audio'?'Audio':'Archivo'):'';
  const incoming=bubble(m.interpreted==='audio'?'Cliente · Audio transcrito':m.interpreted==='image'?'Cliente · Foto interpretada':
    attachment?'Cliente · '+attachment:'Cliente',attachment?(m.privateFile?'Revisión privada en WhatsApp':
      m.waitingFile?attachment+' pendiente. Si el equipo no responde, la IA revisará el archivo cuando vuelva.':
      'Ver archivo en WhatsApp'):m.body,
    date+(m.response||m.state==='HELD'&&!m.waiting?'':' · '+sent),'in');
  return incoming+(m.response?bubble('Lúmina IA',m.response,sent,'out'):'');
}
export { at,contact,timer,turn };

const base='/assistant/threads';
export function threadUrl({status,q,page},thread,before,path=base) {
  const query=new URLSearchParams();
  if(status && status!=='all')query.set('status',status);
  if(q)query.set('q',q);
  if(page)query.set('page',page);
  if(before)query.set('before',before);
  return path+(thread?'/'+thread:'')+(query.size?'?'+query:'');
}

const handler=(t,p,verbose=false)=>t.blocked||t.spend?.blocked?badge('IA pausada'):t.human&&t.reason==='review'?badge(verbose?'IA pausada por un envío':'IA pausada'):
  t.human?badge(verbose?'Con el equipo':'Equipo'):
  p.active?badge(verbose?'Atiende la IA':'IA','success'):badge('IA en pausa');
function returnHint(t,p){
  if(!p.active)return 'Las respuestas están inactivas. Cumplir el plazo de este chat no activa la línea.';
  if(t.pinned)return 'La IA está pausada indefinidamente. Devuélvele el chat cuando termines de atender.';
  if(t.waitingForTeam)return (t.reason==='person'?'El cliente pidió una persona. ':'')+
    'Cuando respondas, comenzará la espera de '+p.team_minutes+' min.';
  if(t.mode==='idle')return 'Cada respuesta del equipo reinicia el plazo. Si no hay consultas pendientes, la IA vuelve sin enviar nada.';
  if(t.mode==='next'&&t.reason==='staff')return 'El plazo cuenta desde el primer mensaje pendiente. Si el equipo no responde, la IA atenderá los mensajes y archivos autorizados.';
  if(t.due)return (t.reason==='media'?'Revisa el archivo en WhatsApp. ':'')+
    'El equipo dispone de '+p.auto_minutes+' min desde la transferencia. Los mensajes del cliente no amplían el plazo. Al vencer, la IA atenderá los mensajes y archivos autorizados pendientes.';
  if(t.reason==='review')return 'Lúmina no pudo confirmar la entrega de un mensaje. La IA se pausó para evitar duplicados. Comprueba en WhatsApp si llegó el envío y pulsa «Devolver a la IA ahora» para que atienda el próximo mensaje nuevo. Esta pausa no tiene temporizador.';
  if(t.reason==='media')return 'Revisa el archivo en WhatsApp. La IA espera a que tu equipo le devuelva el chat.';
  if(t.reason==='table')return 'Confirma la mesa con el cliente antes de devolver el chat a la IA.';
  if(t.reason==='person')return 'El cliente pidió una persona. El paso del tiempo no cambia quién atiende este chat.';
  return 'La IA está en pausa. Cuando termines de atender, pulsa «Devolver a la IA».';
}
function returnOptions(f,counts,profile){
  if(!['manual','timed','team'].includes(f.status))return '';
  if(!profile.active)return '<p class="ia-hint">Las respuestas están inactivas. Elige Equipo para ver todas sus conversaciones.</p>';
  if(f.status==='team'&&!counts.team)return '';
  const chips=[['timed','Con reloj'],['manual','Manual']].map(([key,label])=>
    `<a href="${esc(threadUrl({...f,status:key,page:0}))}#conversaciones"${key===f.status?' aria-current="page"':''}>${label} <b>${counts[key]}</b></a>`).join('');
  return '<div class="ia-return"><strong>Vuelta a la IA</strong>'+
    '<nav aria-label="Vuelta a la IA" class="ia-modes">'+chips+'</nav>'+
    (f.status==='timed'?'<small>Al vencer el plazo la IA atiende los mensajes y archivos autorizados pendientes. Si no hay ninguno, vuelve en silencio.</small>':
      f.status==='manual'?'<small>Estos chats siguen con el equipo. La espera por sí sola no los devuelve a la IA.</small>':'')+'</div>';
}
function people({f,counts,items,more,profile}){
  const grouped=['timed','manual'].includes(f.status);
  const links=[['all','Todas'],['team','Equipo'],['ai','IA']].map(([key,label])=>
    `<a href="${esc(threadUrl({...f,status:key,page:0}))}"${f.status===key?' aria-current="page"':grouped&&key==='team'?' aria-current="location"':''}>${label} <b>${counts[key]}</b></a>`).join('');
  const results=items.map(t=>`<a class="ia-peer" href="${esc(threadUrl(f,t.id))}#mensajes"${t.id===f.thread?' aria-current="true"':''}>
    <span class="ia-row"><strong>${esc(contact(t.peer))}</strong><small>${compactTime(t.activity)}</small></span>
    <span>${handler(t,profile)} ${t.human?esc(t.reasonLabel):''}</span>
    <span class="ia-preview" dir="auto">${esc(t.preview||'Sin texto registrado')}</span>
    ${!t.blocked&&t.human&&t.due?timer(t,profile):''}
  </a>`).join('');
  return `<section class="card ia-list" id="conversaciones">
    <div class="ia-row"><h2>Conversaciones</h2>${localLink(threadUrl(f),'Actualizar','conversation-refresh')}</div>
    <form class="ia-filters" method="get" action="${base}">
      ${hidden('status',f.status)}${input('q','Número o identificador','search','maxlength="80" autocomplete="off"',f.q)}
      ${button('Buscar','secondary')}${f.q?localLink(threadUrl({...f,q:'',page:0}),'Limpiar'):''}
    </form>
    <nav class="ia-modes" aria-label="Quién atiende">${links}</nav>
    ${returnOptions(f,counts,profile)}
    <div class="ia-peers">${results||message(f.q||f.status!=='all'?'No hay conversaciones con esos filtros.':'Todavía no hay mensajes en esta línea.')}</div>
    ${more||f.page?`<nav class="ia-row" aria-label="Conversaciones de WhatsApp">
      ${f.page?localLink(threadUrl({...f,page:f.page-1}),'← Anterior'):''}<span>Página ${f.page+1}</span>
      ${more?localLink(threadUrl({...f,page:f.page+1}),'Siguiente →'):''}</nav>`:''}</section>`;
}

function composer({actor,profile:p,selected:t,f,canReply,stamp,windowOpen,busy,error,draft}) {
  if(f.before)return localLink(threadUrl(f,t.id)+'#mensajes','Volver al chat actual','btn secondary');
  const feedback=error?'<p role="alert" class="notice">'+esc(error)+'</p>':'';
  let reason='';
  if(!canReply)reason='Tu acceso permite consultar los mensajes.';
  else if(!p.active)reason='La línea no está disponible para responder.';
  else if(!t.human&&!t.spend?.blocked)reason='Lúmina IA atiende los próximos mensajes de este chat.';
  const action=threadUrl(f,null,null,'/assistant/thread')+'#mensajes';
  const context=hidden('thread',t.id)+hidden('stamp',stamp);
  const resume=!reason&&!busy&&!t.spend?.blocked?'<div class="ia-row ia-resume">'+
    form(action,actor,context+hidden('action','resume')+button('Devolver a la IA ahora','secondary'))+
    (t.due?form(action,actor,context+hidden('action','pin')+button('Pausar indefinidamente','secondary')):'')+'</div>':'';
  if(!reason&&!windowOpen)reason='La ventana de respuesta de WhatsApp se cerró. Espera otro mensaje del cliente.';
  if(reason)return feedback+'<p class="ia-hint">'+esc(reason)+'</p>'+
    (draft?textarea('draft','Tu respuesta sin enviar','readonly rows="3"',draft):'')+resume;
  return feedback+form(action,actor,context+hidden('action','reply')+hidden('key',randomUUID())+
    textarea('answer','Respuesta del equipo','id="chat-reply" required rows="3" maxlength="3500"',draft)+
    '<div class="ia-row"><small class="ia-reply-limit"><b data-ia-until="'+(t.last_in+86400)+'">'+
    'Tiempo para responder por WhatsApp · hasta el '+compactTime(t.last_in+86400)+'</b>'+
    'La ventana de 24 h es independiente del retorno de la IA.</small>'+
    (busy?'<button type="submit" disabled data-ia-sending>Enviando…</button>':'<button type="submit" data-pending-label="Enviando…">Enviar por WhatsApp</button>')+
    '</div>','ia-answer')+(busy?'':resume+'<small>Al devolver el chat, la IA responderá al siguiente mensaje.</small>');
}

function reservations({actor,bookings,now}){
  if(!bookings?.length)return '';
  const owner=actor.kind==='OWNER';
  const label=bookings.length>3?'Más de 3 reservas':bookings.length===1?'1 reserva':bookings.length+' reservas';
  const pending=bookings.slice(0,3).some(r=>r.status==='pending');
  const cards=bookings.slice(0,3).map(b=>{
    const end=dateAt(b.start_at)===dateAt(b.end_at)?timeAt(b.end_at):human(b.end_at);
    const time=human(b.start_at)+' – '+end;
    const status=b.status==='pending'?'Por confirmar':'Confirmada';
    const schedule=localLink('/bookings/open/'+b.id,'Ver en Agenda');
    const calendar=owner?localLink('/bookings?tab=google&reference='+encodeURIComponent(b.code)+'#calendar-check',
      b.connected?'Comprobar el envío':'Revisar Google Calendar'):'';
    const state=b.status==='pending'?
      (b.connected?'Se enviará a Google si el negocio la aprueba.':'Aún falta la aprobación del negocio.'):
      b.connected?'Google Calendar · '+receiptState({google:{connected:true},now},b)[0]:'Google Calendar sin vincular';
    return '<li><strong>'+esc(b.service)+' · '+esc(status)+'</strong><span>'+esc(time)+'</span>'+
      '<small>#'+esc(b.code)+' · '+esc(state)+'</small><div>'+schedule+calendar+'</div></li>';
  });
  return '<details class="ia-bookings"><summary>Agenda · '+label+
    (pending?' · Por confirmar':'')+'</summary><p>'+
    (bookings.length>3?'Mostramos las tres primeras reservas en curso o próximas.':
      'Reservas de este chat en curso y próximas.')+'</p><ol>'+cards.join('')+'</ol></details>';
}

function conversation(model){
  const {f,profile,selected:t,messages,older}=model;
  if(!t)return '<section class="card ia-history"><h2>Mensajes</h2>'+message('Elige una conversación para ver el historial y quién la atiende.')+'</section>';
  return `<section class="card ia-history" id="mensajes" tabindex="-1">
    ${conversationHead(contact(t.peer),handler(t,profile,true),threadUrl(f)+'#conversaciones',threadUrl(f,t.id)+'#mensajes')}
    ${threadPanel(model.actor,'whatsapp',t.id,t.spend)}
    ${t.human&&!t.spend?.blocked?'<div class="ia-person"><span>'+esc(t.reason==='person'?'Por solicitud del cliente':t.reasonLabel)+'</span>'+(t.due||model.busy?'':timer(t,profile))+'</div>':''}
    ${older?localLink(threadUrl(f,t.id,older)+'#mensajes','Ver mensajes anteriores'):''}
    <div class="ia-transcript" role="region" aria-label="Historial de mensajes" tabindex="0">
      ${messages.map(turn).join('')||message('No hay texto registrado. Las respuestas desde el celular pueden pausar la IA sin guardar el mensaje.')}
    </div>
    ${t.human&&model.busy?'<p class="ia-return-explain" role="status">Enviando por WhatsApp. Ya puedes escribir el siguiente mensaje.</p>':
      t.human&&!t.spend?.blocked?'<div class="ia-return-explain"><strong>'+
      (t.pinned?'Pausa indefinida':t.reason==='review'?'Entrega sin confirmar':t.due?(t.reason==='staff'?'Atención humana activa':'Esperando al negocio'):'Vuelta de la IA')+'</strong> '+
      (t.due?timer(t,profile):'')+'<p>'+esc(returnHint(t,profile))+'</p></div>':''}
    ${reservations(model)}
    ${composer(model)}</section>`;
}

export function whatsappPanels(model) {
  return {list:people(model),chat:model.selected?conversation(model):''};
}

export function whatsappPage(model){
  const {now,profile,web}=model;
  return {title:'WhatsApp',omitCourtesy:true,
    sectionAssets:spendStyle+'<link rel="stylesheet" href="/assets/assistant-admin.css"><script defer src="/assets/assistant-admin.js"></script>',
    body:`<div class="ia-admin ia-desk" data-ia-now="${now}"${model.activity?' data-activity="'+esc(model.activity)+'"':''}>
      <div class="ia-row">${localLink('/assistant','← Lúmina IA')}<strong>${esc(profile.display_phone)}</strong>
        ${web?localLink('/assistant/web','Ver chat web'):''}</div>
      <div class="ia-columns">${people(model)}${conversation(model)}</div></div>`};
}

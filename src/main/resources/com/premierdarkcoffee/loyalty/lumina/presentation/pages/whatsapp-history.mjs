import { randomUUID } from 'node:crypto';
import { badge, button, esc, form, hidden, input, localLink, localValue, message, textarea, timestamp } from './components.mjs';

const at=seconds=>seconds?esc(timestamp(seconds*1000)):'Sin actividad';
function compactTime(seconds) {
  if(!seconds)return at(seconds);
  const local=localValue(seconds*1000),day=local.slice(0,10),today=localValue(Date.now()).slice(0,10);
  const label=day===today?'Hoy · '+local.slice(11):day.split('-').reverse().join('/')+' · '+local.slice(11);
  return '<time datetime="'+new Date(seconds*1000).toISOString()+'" title="'+at(seconds)+'">'+esc(label)+'</time>';
}
const contact=peer=>/^\d+$/.test(peer)?'+'+peer:peer;
function timer(t,p) {
  if(!p.active)return '<span class="ia-hint">Respuestas inactivas</span>';
  if(!t.human)return '<span class="ia-hint">Sin pausa</span>';
  if(!t.due)return '<span class="ia-hint">Retorno manual</span>';
  const next=t.mode==='next';
  return `<span class="ia-clock">${next?'Próximo mensaje desde':'Retorno previsto'} ·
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
  const incoming=bubble(m.source==='MEDIA'?'Cliente · Archivo':'Cliente',m.body,
    date+(m.response?'':' · '+sent),'in');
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

const handler=(t,p,verbose=false)=>t.human?badge(verbose?'Con el equipo':'Equipo'):
  p.active?badge(verbose?'Atiende la IA':'IA','success'):badge('IA en pausa');
function people({f,counts,items,more,profile}){
  const links=[['all','Todas'],['team','Equipo'],['ai','IA']].map(([key,label])=>
    `<a href="${esc(threadUrl({...f,status:key,page:0}))}"${f.status===key?' aria-current="page"':''}>${label} <b>${counts[key]}</b></a>`).join('');
  const results=items.map(t=>`<a class="ia-peer" href="${esc(threadUrl(f,t.id))}#mensajes"${t.id===f.thread?' aria-current="true"':''}>
    <span class="ia-row"><strong>${esc(contact(t.peer))}</strong><small>${compactTime(t.activity)}</small></span>
    <span>${handler(t,profile)} ${t.human?esc(t.reasonLabel):''}</span>
    <span class="ia-preview" dir="auto">${esc(t.preview||'Sin texto registrado')}</span>
    ${t.human&&t.due?timer(t,profile):''}
  </a>`).join('');
  return `<section class="card ia-list" id="conversaciones">
    <div class="ia-row"><h2>Conversaciones</h2>${localLink(threadUrl(f),'Actualizar','conversation-refresh')}</div>
    <form class="ia-filters" method="get" action="${base}">
      ${hidden('status',f.status)}${input('q','Número o identificador','search','maxlength="80" autocomplete="off"',f.q)}
      ${button('Buscar','secondary')}${f.q?localLink(threadUrl({...f,q:'',page:0}),'Limpiar'):''}
    </form>
    <nav class="ia-modes" aria-label="Quién atiende">${links}</nav>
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
  else if(!t.human)reason='Lúmina IA atiende los próximos mensajes de este chat.';
  else if(busy)reason='Hay un envío en curso. Actualiza el chat antes de responder.';
  const action=threadUrl(f,null,null,'/assistant/thread')+'#mensajes';
  const context=hidden('thread',t.id)+hidden('stamp',stamp);
  const resume=!reason?form(action,actor,context+hidden('action','resume')+button('Devolver a la IA','secondary'),'ia-resume'):'';
  if(!reason&&!windowOpen)reason='La ventana de respuesta de WhatsApp se cerró. Espera otro mensaje del cliente.';
  if(reason)return feedback+'<p class="ia-hint">'+esc(reason)+'</p>'+
    (draft?textarea('draft','Tu respuesta sin enviar','readonly rows="3"',draft):'')+resume;
  return feedback+form(action,actor,context+hidden('action','reply')+hidden('key',randomUUID())+
    textarea('answer','Respuesta del equipo','required rows="3" maxlength="3500"',draft)+
    '<div class="ia-row"><small class="ia-reply-limit">Plazo · '+compactTime(t.last_in+86400)+
    '.<b data-ia-until="'+(t.last_in+86400)+'"></b></small><button type="submit" data-pending-label="Enviando…">Enviar por WhatsApp</button></div>','ia-answer')+
    resume+'<small>Al devolver el chat, la IA responderá al siguiente mensaje.</small>';
}

function conversation(model){
  const {f,profile,selected:t,messages,older}=model;
  if(!t)return '<section class="card ia-history"><h2>Mensajes</h2>'+message('Elige una conversación para ver el historial y quién la atiende.')+'</section>';
  return `<section class="card ia-history" id="mensajes" tabindex="-1">
    ${localLink(threadUrl(f)+'#conversaciones','← Ver conversaciones','ia-up')}
    <div class="ia-row"><h2>${esc(contact(t.peer))}</h2>${localLink(threadUrl(f,t.id)+'#mensajes','Actualizar chat','conversation-refresh')}</div>
    <div class="ia-person"><span>${handler(t,profile,true)} ${t.human?esc(t.reasonLabel):''}</span>
      ${t.human?timer(t,profile):''}</div>
    ${older?localLink(threadUrl(f,t.id,older)+'#mensajes','Ver mensajes anteriores'):''}
    <div class="ia-transcript" role="region" aria-label="Historial de mensajes" tabindex="0">
      ${messages.map(turn).join('')||message('No hay texto registrado. Las respuestas desde el celular pueden pausar la IA sin guardar el mensaje.')}
    </div>
    ${composer(model)}</section>`;
}

export function whatsappPanels(model) {
  return {list:people(model),chat:model.selected?conversation(model):''};
}

export function whatsappPage(model){
  const {now,profile,web}=model;
  return {title:'WhatsApp',omitCourtesy:true,
    sectionAssets:'<link rel="stylesheet" href="/assets/assistant-admin.css"><script defer src="/assets/assistant-admin.js"></script>',
    body:`<div class="ia-admin ia-desk" data-ia-now="${now}"${model.activity?' data-activity="'+esc(model.activity)+'"':''}>
      <div class="ia-row">${localLink('/assistant','← Lúmina IA')}<strong>${esc(profile.display_phone)}</strong>
        ${web?localLink('/assistant/web','Ver chat web'):''}</div>
      <div class="ia-columns">${people(model)}${conversation(model)}</div></div>`};
}

import { at, contact, timer, turn } from './whatsapp-history.mjs';
import {threadPanel,spendStyle} from './assistant-spend.mjs';
import { badge, button, esc, hidden, input, localLink, message, select } from './components.mjs';

const path='/admin/assistant';
const url=values=>{
  const parts=new URLSearchParams();
  for(const [key,value] of Object.entries(values))
    if(value && !(key==='status' && value==='all'))parts.set(key,value);
  return parts.size ? path+'?'+parts : path;
};
const delay=minutes=>minutes?minutes+' min':'Manual';
const status=p=>badge(p.status,p.active?'success':'');
const filterOptions=[['all','Todos los negocios'],['linked','Con WhatsApp'],['unlinked','Sin WhatsApp'],['web','Con chat web'],['team','Con chats en equipo']];
const chatOptions=[['all','Todas'],['team','Con el equipo'],['ai','Con la IA']];
const scope=f=>({business:f.business,view:f.view,status:f.status,q:f.q,page:f.page});

function filters(f) {
  const chat=Boolean(f.business);
  return `<form method="get" action="${path}" class="ia-filters">
    ${chat?hidden('business',f.business):''}${f.view?hidden('view',f.view):''}
    ${input('q',chat?'Número o identificador del cliente':'Negocio o número de WhatsApp','search','maxlength="80" autocomplete="off"',f.q)}
    ${select('status',chat?'Conversaciones':'Mostrar',chat?chatOptions:filterOptions,f.status)}
    ${button('Buscar')}${f.q||f.status!=='all'||f.view?localLink(url({business:f.business}),'Limpiar'):''}
  </form>`;
}
function pager({f,more}) {
  if(!more&&!f.page)return '';
  return `<nav aria-label="Páginas de resultados" class="ia-row">
    ${f.page?localLink(url({...scope(f),page:f.page-1}),'← Anterior'):''}
    <span>Página ${f.page+1}</span>
    ${more?localLink(url({...scope(f),page:f.page+1}),'Siguiente →'):''}</nav>`;
}
function summary(pairs) {
  return '<dl class="ia-counts">'+pairs.map(([k,n])=>`<div><dt>${esc(k)}</dt><dd>${esc(n)}</dd></div>`).join('')+'</dl>';
}
function directory(model) {
  const {totals:n,f,items}=model;
  const review={PENDING:'En revisión',CHANGES:'Cambios solicitados',APPROVED:'Aprobados'};
  return summary([['Negocios',n.n],['Líneas conectadas',n.linked],['Chats de WhatsApp',n.chats],['Con el equipo',n.human]])+
    `<section class="card ia-directory"><div class="ia-row"><h2>Negocios y números de WhatsApp</h2>
    ${localLink(url(f),'Actualizar')}</div>${f.view?badge(review[f.view]):''}${filters(f)}
    ${items.map(p=>`<article class="ia-business">
      <div><h3>${esc(p.name)}</h3><strong>${esc(p.display_phone||'Sin número vinculado')}</strong>
      <div>${status(p)}</div></div>
      <div><b>${p.chats} ${p.chats===1?'conversación':'conversaciones'}</b>
      <span>${p.human} con el equipo</span>
      <small>WhatsApp · ${p.last_in?'Última entrada · '+at(p.last_in):'Sin mensajes entrantes'}</small></div>
      <div><b>Temporizadores</b><span>Primera respuesta · ${delay(p.auto_minutes)}</span><span>Equipo · ${delay(p.team_minutes)}</span></div>
      <div>${localLink(url({business:p.company_id}),p.readable?'Ver mensajes':'Ver estado','ia-open')}
      ${p.review_state==='APPROVED'&&p.operation==='ACTIVE'?localLink('/admin/assistant/web?business='+p.company_id,'Chat web · '+(p.web_enabled?p.web_chats:p.web_enabled===0?'En pausa':'Sin activar')):''}
      ${p.updating==='PENDING'||p.review_state==='PENDING'?localLink('/admin/businesses/'+p.company_id+'/assistant',p.updating?'Revisar cambios':'Revisar ficha'):''}</div>
    </article>`).join('')||message(f.q||f.view||f.status!=='all'?'No hay negocios con esos filtros.':'Todavía no hay negocios con una ficha enviada de Lúmina IA.')}
    ${pager(model)}</section>`;
}

function threadList(model) {
  const {f,items,profile:p}=model;
  return `<section class="card ia-list" id="conversaciones"><h2>Conversaciones</h2>${filters(f)}
    <div class="ia-peers">${items.map(t=>`<a class="ia-peer" href="${esc(url({...scope(f),thread:t.id}))}#mensajes"${t.id===f.thread?' aria-current="true"':''}>
      <span class="ia-row"><strong>${esc(contact(t.peer))}</strong><small>${at(t.activity)}</small></span>
      <span>${badge(t.human?'Equipo':'IA',t.human?'':'success')} ${t.human?esc(t.reasonLabel):''}</span>
      <span class="ia-preview" dir="auto">${esc(t.preview||'Sin texto registrado')}</span>
      ${timer(t,p)}
    </a>`).join('')||message(f.q||f.page||f.status!=='all'?'No se encontraron conversaciones con ese filtro.':'Aún no hay conversaciones registradas para esta línea.')}</div>${pager(model)}</section>`;
}

function messages({f,selected:t,profile:p,messages,older}) {
  if(!t)return `<section class="card ia-history"><h2>Mensajes</h2>${message('Elige una conversación para ver los mensajes y el estado de la IA.')}</section>`;
  const here={...scope(f),thread:t.id};
  return `<section class="card ia-history" id="mensajes" tabindex="-1">
    <div class="ia-row"><h2>Mensajes</h2>${localLink(url(here)+'#mensajes','Actualizar')}</div>
    <div class="ia-person"><strong>${esc(contact(t.peer))}</strong>
    <span>${esc(t.reasonLabel)}${t.human&&t.since?' · Desde '+at(t.since):''}</span>
    ${t.spend?.blocked?'':timer(t,p)}</div>
    ${threadPanel({kind:'AGENCY'},'whatsapp',t.id,t.spend)}
    <div class="ia-row">${older?localLink(url({...here,before:older})+'#mensajes','Ver anteriores'):''}
    ${f.before?localLink(url(here)+'#mensajes','Volver a los últimos'):''}</div>
    <div class="ia-transcript" role="region" tabindex="0" aria-label="Historial de mensajes">
    ${messages.map(turn).join('')||message('Sin mensajes registrados.')}</div>
    <small>Solo se muestra el historial guardado en Lúmina. Las respuestas enviadas desde el celular pueden activar el temporizador sin guardar su texto.</small>
    <a class="ia-up" href="#conversaciones">↑ Volver a las conversaciones</a></section>`;
}
function details(model) {
  const {profile:p,f}=model;
  return `<div class="ia-row">${localLink(path,'← Negocios')}${localLink(url(f),'Actualizar panel')}</div>
    <section class="card ia-line"><div class="ia-row"><div><h2>${esc(p.name)}</h2>
    <strong>${esc(p.display_phone||'Sin número vinculado')}</strong> · ${p.connected?'WhatsApp conectado':'WhatsApp sin conectar'}</div>
    ${status(p)}</div>
    ${summary([['Conversaciones',p.chats],['Con el equipo',p.human],['Primera respuesta',delay(p.auto_minutes)],['Tras responder el equipo',delay(p.team_minutes)]])}
    <details><summary>Cómo funcionan los temporizadores</summary>
    <p>El primer plazo comienza al transferir el chat. Cada respuesta del equipo inicia el segundo. Si el cliente escribe, cuenta desde el primer mensaje pendiente.</p>
    <p>Al vencer el plazo, la IA atiende los mensajes y archivos autorizados pendientes o vuelve sin enviar nada. El negocio configura los dos tiempos.</p></details></section>
    ${p.readable?'<div class="ia-columns">'+threadList(model)+messages(model)+'</div>':message(p.operation!=='ACTIVE'?'La operación de este negocio está detenida.':'Los mensajes estarán disponibles cuando el negocio tenga una línea aprobada y conectada.') }`;
}
export function agencyAssistantPage(model) {
  return {title:'Lúmina IA',omitCourtesy:true,
    sectionAssets:spendStyle+'<link rel="stylesheet" href="/assets/assistant-admin.css"><script defer src="/assets/assistant-admin.js"></script>',
    body:`<div class="ia-admin" data-ia-now="${model.now}">${localLink('/admin/assistant/usage'+(model.profile?'?business='+model.profile.company_id:''),'Consumo de IA','btn secondary')}${model.profile?details(model):directory(model)}</div>`};
}

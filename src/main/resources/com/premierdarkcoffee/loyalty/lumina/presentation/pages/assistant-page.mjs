import { randomUUID } from 'node:crypto';
import { badge,button,card,check,disclosure,esc,form,hidden,input,localLink,textarea,timestamp } from './components.mjs';

const back = localLink('/assistant','← Volver a Lúmina IA');
const rev = p => hidden('revision',p.revision);
const shortTime = n => timestamp(new Date(n*1000).toISOString());

function linePanel(actor,p,platform) {
  const open = p.enabled_since !== null;
  const stage = open && (!platform.aiReady || !platform.metaReady) ? 'Revisar conexión de Lúmina' : open ? 'Respuestas activas' : p.connected ? 'Respuestas en pausa' : p.phone_id ? 'Verificación pendiente' : 'Sin vincular';
  let controls = '';
  if (p.connected) {
    const ready = p.offering && platform.aiReady && platform.metaReady;
    controls += open || ready ? form('/assistant/replies',actor,rev(p)+hidden('mode',open?'off':'on')+button(open?'Pausar respuestas':'Activar respuestas')) : '';
    if (!p.offering) controls += '<p>Guarda los productos o servicios que puede ofrecer tu negocio.</p>';
  } else if (p.phone_id && platform.metaReady) {
    controls += form('/assistant/complete',actor,rev(p)+input('pin','PIN de registro, si tu línea es nueva','password','inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off"')+'<small>Si la línea ya está registrada, puedes dejar este campo vacío.</small>'+button('Completar conexión'));
  } else if (platform.metaReady) controls += localLink('/assistant/connect','Conectar mi WhatsApp','btn');
  else controls += '<p>Lúmina está pendiente de configurar la conexión con Meta. Ya puedes preparar tu ficha.</p>';
  if (p.phone_id) {
    controls += disclosure('Administrar conexión',
      (platform.metaReady?localLink('/assistant/connect','Renovar autorización con Meta'):'')+
      form('/assistant/disconnect',actor,rev(p)+check('confirm','Quiero desvincular este número de Lúmina IA.',false,true)+button('Desvincular número','secondary')));
  }
  return card('WhatsApp del negocio',`<p class="ai-line">${esc(p.display_phone || 'Tu número de atención')}</p>${badge(stage,open?'success':'')}${controls}`);
}

function profilePanel(actor,p) {
  return card('Lo que debe saber la IA',form('/assistant/profile',actor,rev(p)+
    textarea('offering','Productos, servicios y precios','required maxlength="4000" rows="5" placeholder="¿Qué ofreces y qué datos puedes confirmar al cliente?"',p.offering)+
    textarea('details','Horarios, ubicación y preguntas frecuentes','maxlength="2500" rows="4"',p.details)+
    input('voice','Cómo quieres hablarle al cliente','text','maxlength="350" placeholder="Por ejemplo, de tú y con respuestas cortas"',p.voice)+
    textarea('escalation','Cuándo debe atender una persona','maxlength="800" rows="2" placeholder="Por ejemplo, para confirmar una cita o preparar una cotización"',p.escalation)+
    button('Guardar información')),'Incluye solo información que puedas compartir con tus clientes.');
}

function previewPanel(actor,p,platform,preview) {
  if (!platform.aiReady) return card('Probar una consulta','<p>Lúmina debe conectar el proveedor de IA para habilitar las pruebas.</p>');
  if (!p.offering) return card('Probar una consulta','<p>Guarda la información del negocio para probar una respuesta.</p>');
  return card('Probar una consulta',form('/assistant/preview',actor,rev(p)+input('question','Pregunta de un cliente','text','required maxlength="1000"',preview?.question)+button('Probar respuesta','secondary'))+
    (preview?`<div class="ai-preview" role="status"><strong>${preview.handoff?'La atendería tu equipo':'Respuesta de prueba'}</strong><p>${esc(preview.answer)}</p></div>`:''),'La prueba se queda en este panel.');
}

export function assistantPage({actor,profile,platform,threads,pageNo,more,preview,notice}) {
  const owner = actor.kind === 'OWNER';
  const inbox=card('Atención personal',threads.length
    ? `<ul class="ai-inbox">${threads.map(t=>`<li>${localLink('/assistant/threads/'+t.id,t.peer)} <small>${esc(shortTime(t.last_in))}</small></li>`).join('')}</ul>`
    : '<p>Cuando un cliente necesite a una persona, su conversación aparecerá aquí.</p>');
  const columns = owner ? `<div class="ai-grid"><div>${profilePanel(actor,profile)}</div><div>${linePanel(actor,profile,platform)}${previewPanel(actor,profile,platform,preview)}</div></div>` : '';
  return {title:'Lúmina IA',notice,body:`<div class="ai-workspace">${columns}${inbox}<div class="actions">${pageNo?localLink('/assistant?page='+(pageNo-1),'← Anterior'):''}${more?localLink('/assistant?page='+(pageNo+1),'Siguiente →'):''}</div></div>`};
}

export function conversationPage(actor,profile,thread,messages,canReply) {
  const messagesHtml = messages.map(m=>{
    const outgoing = m.source === 'TEAM';
    const status = {PENDING:'En espera',WORKING:'Preparando respuesta',SENDING:'Envío en curso',SENT:'Aceptada por WhatsApp',HELD:'Atención personal',REVIEW:'Revisar envío',SKIPPED:'Envío omitido'}[m.state];
    return `<li><small>${esc(shortTime(m.received))}</small><strong>${outgoing?'Equipo':'Cliente'}</strong><p>${esc(m.body)}</p>${m.response && !outgoing?`<strong>Lúmina IA</strong><p>${esc(m.response)}</p>`:''}<small>${esc(status)}</small></li>`;
  }).join('');
  const actions = canReply && thread.human && profile.enabled_since !== null
    ? form('/assistant/thread',actor,hidden('thread',thread.id)+hidden('action','reply')+hidden('key',randomUUID())+textarea('answer','Respuesta del equipo','required maxlength="3500"')+button('Enviar por WhatsApp'))+
      form('/assistant/thread',actor,hidden('thread',thread.id)+hidden('action','resume')+button('Devolver la conversación a la IA','secondary')) : '';
  return {title:'Conversación con '+thread.peer,body:`<div class="ai-workspace">${back}${card('Mensajes',`<ol class="ai-transcript">${messagesHtml}</ol>`)}${actions}</div>`};
}

export function signupPage(actor,p,signup) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar mi WhatsApp · Lúmina IA</title><link rel="stylesheet" href="/assets/lumina.css"><link rel="stylesheet" href="/assets/assistant.css"></head>
    <body><main class="ai-signup ai-workspace">${back}<h1>Conectar mi WhatsApp</h1>${card('Autoriza tu número con Meta',
    '<p>Elige el número con el que atiendes a tus clientes. Meta te mostrará las opciones disponibles para esa línea. Después podrás activar las respuestas desde Lúmina.</p>'+
    `<form id="assistant-signup" method="post" action="/assistant/link" data-app-id="${esc(signup.appId)}" data-config-id="${esc(signup.configId)}" data-version="${esc(signup.version)}">`+
    hidden('_csrf',actor.csrf)+rev(p)+hidden('code','')+hidden('waba','')+hidden('phone_id','')+
    `<button type="button" id="open-meta" disabled>Continuar con Meta</button><p id="meta-status" role="status">Cargando la conexión con Meta…</p>
    <div id="confirm-line" hidden><label>Número de WhatsApp con código de país<input name="phone_hint" type="tel" autocomplete="tel" maxlength="32" disabled></label><button type="button" id="use-line">Verificar este número</button></div>
    <noscript>Habilita JavaScript para autorizar el número.</noscript></form>`)}
    </main><script defer src="/assets/assistant-signup.js"></script></body></html>`;
}

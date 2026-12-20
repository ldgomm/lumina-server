import { assistantConsent,planLink } from './assistant-plan.mjs';
import { assistantPrice,assistantOffer } from '../../memberships/rates.mjs';
import { badge, button, card, esc, form, hidden, input, localLink, message, textarea, timestamp } from './components.mjs';

export function widget({name,token,whatsapp}){
  const jump=whatsapp?`<a class="jump" href="${esc(whatsapp)}" target="_blank" rel="noopener noreferrer"
      aria-label="Abrir WhatsApp en otra ventana, sin compartir el historial">WhatsApp ↗<small>Chat aparte</small></a>`:'';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
    <title>Chat · ${esc(name)}</title><link rel="stylesheet" href="/assets/chat-widget.css">
    <script defer src="/assets/chat-widget.js"></script></head><body>
    <header><span aria-hidden="true">${esc(Array.from(name.trim())[0]||'L')}</span><div><h1>${esc(name)}</h1><small>Asistente virtual · Lúmina IA</small></div>${jump}</header>
    <main id="conversation" role="log" aria-label="Conversación" aria-live="polite" tabindex="0"><p class="ai">¡Hola! ¿En qué te puedo ayudar?</p>
      <div class="starters" hidden>
        <button type="button" data-question="¿Cuáles son sus precios?">Precios</button>
        <button type="button" data-question="¿Qué horarios tienen?">Horarios</button>
        <button type="button" data-question="Quiero hablar con una persona">Hablar con el equipo</button>
      </div></main>
    <footer><button type="button" data-latest aria-controls="conversation" hidden></button>
    <p role="status">Evita datos sensibles. Recargar inicia otro chat.</p>
    <form data-session="${esc(token)}" autocomplete="off"><label for="consulta">Tu mensaje</label>
      <textarea id="consulta" rows="1" maxlength="1000" placeholder="Escribe aquí…" enterkeyhint="send" aria-describedby="limit" required></textarea>
      <button type="submit">Enviar</button>
    </form><div class="disclosure"><small>El negocio y Lúmina procesan este chat. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacidad</a></small>
      <small id="limit"><span data-count>0</span>/1000<span class="sr"> caracteres</span></small></div></footer></body></html>`;
}
const path='/assistant/web';
const time=value=>timestamp(new Date(value*1000).toISOString());
export function webUrl({business,page,status,chat,saved}){
  const query=new URLSearchParams();
  if(business)query.set('business',business);
  if(status&&status!=='all')query.set('status',status);
  if(page)query.set('page',page);
  if(chat)query.set('chat',chat);
  if(saved)query.set('saved',saved);
  return (business?'/admin':'')+path+(query.size?'?'+query:'');
}

function snippet(url,withPhone=false){
  const id=withPhone?'widget-whatsapp':'widget-code';
  const embed=`<iframe src="${url}" title="Chat con el negocio" width="100%" height="520" loading="lazy" referrerpolicy="origin" style="border:0;max-width:460px;border-radius:20px"></iframe>`;
  return textarea(id,withPhone?'Código con botón de WhatsApp':'Código para tu web',`id="${id}" rows="4" readonly spellcheck="false"`,embed)+
    `<button type="button" data-copy-widget="${id}" hidden>${withPhone?'Copiar con WhatsApp':'Copiar código'}</button>`;
}
function settings(actor,site,origin,whatsapp,plan,quote,setup) {
  const version=hidden('version',site.version);
  const field=input('origin','Dominio autorizado','url','placeholder="https://www.tunegocio.com" required maxlength="260" inputmode="url" autocapitalize="none" spellcheck="false" autocomplete="url"',setup?.origin??site.origin);
  const url=origin+'/chat/'+site.embed_id;
  const extra=whatsapp?`<details class="web-add"><summary>Añadir un botón de WhatsApp</summary>
    <p>Esta versión hace público el número <strong>${esc(whatsapp.phone)}</strong>. El visitante puede abrir una conversación aparte sin compartir el historial web.</p>
    ${snippet(url+'?whatsapp='+whatsapp.tag,true)}
    <p>Usa este código en lugar del anterior. Si reactivas el sitio o cambias de línea, copia el código actualizado.</p></details>`:
    '<p>'+localLink('/assistant#whatsapp-line','Activa tu línea de WhatsApp')+' para ofrecer también ese canal en tu página.</p>';
  const combo=assistantOffer('AI_WEB');
  const offer=plan?.web?'':`<div class="web-price"><strong>${esc(combo.label)}</strong><span><b>${esc(combo.price)}</b> al mes en total</span></div>
    <details class="web-add web-compare"><summary>Comparar los dos planes</summary><p>${esc(assistantPrice)}</p>
    <p>El combo incluye ambos canales. Puedes instalar el chat antes de conectar tu línea.</p></details>`;
  return card('Instalar en tu página',`${offer}
    ${setup?'<p role="alert" class="notice">'+esc(setup.message)+'</p>':''}
    ${plan?.agreement&&!plan.web?'':'<p>Usa la dirección con https, sin rutas. Incluye www si tu página lo usa.'+(site.version?' Si cambias de dominio tendrás que reemplazar el código.':'')+'</p>'}
    ${plan?.agreement&&!plan.web?'<p>Ya tienes un plan de WhatsApp. Puedes cambiar al combo cuando termine tu período. '+planLink()+'</p>':
      form(path,actor,version+hidden('action','enable')+field+(quote?assistantConsent(quote):'')+button(site.enabled?'Guardar dominio':'Activar chat web'),'site-config')}
    ${plan?.web?'<p>'+esc(plan.summary)+' '+planLink()+'</p>':''}
    ${site.enabled?`<p>Pega este bloque en el HTML de tu sitio donde quieras mostrar el chat. Luego prueba una consulta desde tu página publicada.</p>
      ${snippet(url)}${extra}
      <details class="web-add"><summary>Pausar el chat web</summary>
        <p>Se cerrarán las sesiones del sitio. El historial se conserva y WhatsApp sigue igual.</p>
        ${form(path,actor,version+hidden('action','pause')+button('Pausar chat web','secondary'))}</details>`:''}`);
}

const state={closed:'Sesión cerrada',team:'Con el equipo',ai:'Atiende la IA'};
const authors={team:'Equipo',visitor:'Visitante',ai:'Lúmina IA'};
function conversation({actor,inbox,canReply,draft,error,open}){
  const {selected:chat,messages,now}=inbox;
  const fields=hidden('chat',chat.id)+hidden('revision',chat.revision);
  const action=open()+'#mensajes';
  let reason='';
  if(!canReply)reason='Tu acceso a esta conversación es de lectura.';
  else if(chat.mode==='closed')reason='El visitante tendrá que iniciar un chat nuevo.';
  else if(chat.lease_until>now)reason='Hay una respuesta en curso. Actualiza el chat antes de responder.';
  const reply=reason?message(reason)+(draft?textarea('draft','Tu respuesta sin enviar','rows="3" readonly',draft):''):
    form(action,actor,fields+hidden('action','reply')+textarea('body','Responder en la web','maxlength="2000" required rows="3"',draft)+button('Enviar respuesta'),'web-answer')+
    '<p class="muted">Al responder, tu equipo toma el chat. El visitante verá la respuesta si mantiene abierta la página.</p>'+
    (chat.human?form(action,actor,fields+hidden('action','resume')+button('Devolver a la IA','secondary'),'web-resume'):'');
  return card('Visitante · '+chat.id.slice(0,6),'<div class="actions">'+badge(state[chat.mode])+
    localLink(open(chat.id)+'#mensajes','Actualizar chat')+'</div>'+
    '<ol class="web-transcript" tabindex="0" aria-label="Historial de mensajes">'+messages.map(m=>
      `<li data-from="${m.author}"><small>${authors[m.author]} · ${time(m.sent)}</small><p dir="auto">${esc(m.body)}</p></li>`).join('')+'</ol>'+
    (error?'<p class="notice" role="alert">'+esc(error)+'</p>':'')+reply+localLink('#conversaciones','↑ Volver a la lista','web-back'));
}

export function webChatPage({actor,company,name,site,inbox,origin,agency,query,canReply,whatsapp,plan,quote,setup,error,draft}) {
  const {selected:chat,page,rows,more,status,counts}=inbox;
  const open=(id,index=page,filter=status)=>webUrl({business:agency?company:null,page:index,status:filter,chat:id});
  const nav=`<div class="actions">${localLink(agency?'/admin/assistant':'/assistant','← Lúmina IA')}
    ${whatsapp?localLink('/assistant/threads','WhatsApp'):''}${badge(site.enabled?'Chat web activo':site.version?'Chat web en pausa':'Sin configurar')}</div>`;
  const filters=[['all','Todas'],['team','Equipo'],['ai','IA'],['closed','Cerradas']].map(([key,label])=>
    `<a href="${esc(open(null,0,key))}#conversaciones"${status===key?' aria-current="page"':''}>${label} <b>${counts[key]}</b></a>`).join('');
  const items=rows.map(t=>`<a class="web-row" href="${esc(open(t.id))}#mensajes"${t.id===chat?.id?' aria-current="true"':''}>
    <strong>Visitante · ${esc(t.id.slice(0,6))}</strong><small>${time(t.last_at)} · ${state[t.mode]}</small><span dir="auto">${esc(t.preview)}</span></a>`).join('');
  const list=card('Conversaciones web','<nav class="web-modes" aria-label="Conversaciones web">'+filters+'</nav>'+
    '<div class="web-rows">'+(items||message(counts.all?'No hay chats en este filtro.':'Aquí verás las preguntas que lleguen desde tu sitio.'))+'</div>'+
    '<div class="actions">'+(page?localLink(open(null,page-1),'← Anterior'):'')+localLink(open(chat?.id),'Actualizar')+
    (more?localLink(open(null,page+1),'Siguiente →'):'')+'</div>');
  const config=actor.kind==='OWNER'?settings(actor,site,origin,whatsapp,plan,quote,setup):'';
  const detail=chat?conversation({actor,inbox,canReply,error,draft,open}):'';
  const second=detail||config||card('Mensajes',message(agency?'Abre una conversación para consultar su historial. La agencia tiene acceso de lectura.':'Abre una conversación para revisar sus mensajes.'));
  const notice=query.get('saved')==='site'?'Configuración web guardada.':query.get('saved')==='chat'?'Conversación actualizada.':'';
  return {title:'Lúmina IA · Chat web',omitCourtesy:true,notice:error||setup?'':notice,
    sectionAssets:'<link rel="stylesheet" href="/assets/web-chat.css"><script defer src="/assets/web-chat.js"></script>',
    body:`<div class="web-desk"><h2>${esc(name)}</h2>${nav}<div class="web-grid${!chat&&config&&(!counts.all||setup||!site.enabled)?' web-setup':''}">
      <div id="conversaciones">${list}</div><div id="mensajes" tabindex="-1">${second}</div></div>
      ${chat&&config?'<details class="web-add"><summary>Instalación y dominio</summary>'+config+'</details>':''}</div>`};
}

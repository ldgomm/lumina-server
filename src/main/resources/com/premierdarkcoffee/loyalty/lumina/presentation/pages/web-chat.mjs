import { assistantPrice } from '../../memberships/rates.mjs';
import { badge, button, card, esc, form, hidden, input, localLink, message, textarea, timestamp } from './components.mjs';
import { seconds } from '../../assistant/profile.mjs';

export function widget({name,token}){
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Chat · ${esc(name)}</title><link rel="stylesheet" href="/assets/chat-widget.css">
    <script defer src="/assets/chat-widget.js"></script></head><body>
    <header><span aria-hidden="true">${esc(Array.from(name.trim())[0]||'L')}</span><div><h1>${esc(name)}</h1><small>Asistente virtual · Lúmina IA</small></div></header>
    <main role="log" aria-label="Conversación" aria-live="polite"><p class="ai">¡Hola! ¿En qué te puedo ayudar?</p></main>
    <footer><p role="status">Evita compartir datos sensibles. Si recargas, iniciarás otro chat.</p>
    <form data-session="${esc(token)}" autocomplete="off"><label for="consulta">Tu mensaje</label>
      <input id="consulta" maxlength="1000" placeholder="Escribe tu pregunta…" required>
      <button type="submit">Enviar</button>
    </form><small><span data-count>0</span> / 1000 caracteres · El negocio y Lúmina procesan este chat. <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacidad</a></small></footer></body></html>`;
}
const path='/assistant/web';
const time=value=>timestamp(new Date(value*1000).toISOString());
function settings(actor,site,origin) {
  const version=hidden('version',site.version);
  const field=input('origin','Dominio autorizado','url','placeholder="https://www.tunegocio.com" required maxlength="260"',site.origin);
  const embed=`<iframe src="${origin}/chat/${site.embed_id}" title="Chat con el negocio" width="100%" height="520" loading="lazy" referrerpolicy="origin" style="border:0;max-width:460px;border-radius:20px"></iframe>`;
  return card('Instalar en tu página',`<p><strong>${esc(assistantPrice)}</strong></p><p>El chat web forma parte del plan combinado. Puedes instalarlo aunque todavía no hayas vinculado WhatsApp.</p><p>Escribe la dirección de tu sitio, sin ruta. Incluye www solo si tu página lo usa. Al cambiar el dominio tendrás que reemplazar el código.</p>
    ${form(path,actor,version+hidden('action','enable')+field+button(site.enabled?'Guardar dominio':'Activar chat web'),'site-config')}
    ${site.enabled?`<p>Pega este bloque en el HTML de tu sitio, donde quieras mostrar el chat. Luego abre la página publicada y envía una consulta de prueba.</p>
      ${textarea('snippet','Código para tu web','id="widget-code" rows="5" readonly spellcheck="false"',embed)}
      <div class="actions"><button type="button" data-copy-widget hidden>Copiar código</button>
      ${form(path,actor,version+hidden('action','pause')+button('Pausar chat web','secondary'))}</div>`:''}
    <p class="muted">El chat usa tu ficha aprobada. Pausarlo cierra las sesiones web y mantiene el historial. Tu línea de WhatsApp sigue igual.</p>`);
}

export function webChatPage({actor,company,name,site,inbox,origin,agency,query,canReply}) {
  const {selected:chat,page,rows,more,messages}=inbox;
  const open=(index,id='')=>(agency?'/admin':'')+path+'?'+new URLSearchParams({...(agency?{business:company}:{}),page:index,...(id?{chat:id}:{})});
  const active=t=>site.enabled && t.web_version===site.version && t.expires>seconds() && t.revision!==60;
  const status=t=>!active(t)?'Sesión cerrada':t.human?'Con el equipo':'Atiende la IA';
  const nav=`<div class="actions">${localLink(agency?'/admin/assistant':'/assistant','← Lúmina IA')}
    ${localLink(open(page,chat?.id),'Actualizar') }${badge(site.enabled?'Chat web activo':site.version?'Chat web en pausa':'Sin configurar')}</div>`;
  const items=rows.map(t=>`<a class="web-row" href="${esc(open(page,t.id))}#mensajes"${t.id===chat?.id?' aria-current="true"':''}>
    <strong>Visitante · ${esc(t.id.slice(0,6))}</strong><small>${time(t.last_at)} · ${status(t)}</small><span>${esc(t.preview)}</span></a>`).join('');
  const list=card('Conversaciones web',(items||message('Las preguntas que lleguen desde tu sitio aparecerán aquí.'))+
    '<div class="actions">'+(page?localLink(open(page-1),'← Anterior'):'')+(more?localLink(open(page+1),'Siguiente →'):'')+'</div>');
  const formFields=chat?hidden('chat',chat.id)+hidden('revision',chat.revision):'';
  const reply=chat&&active(chat)&&canReply?form(path,actor,formFields+hidden('action','reply')+
    textarea('body','Responder en la web','maxlength="2000" required rows="3"')+button('Enviar respuesta'))+
    '<p>Al responder, tu equipo toma el chat. El visitante verá la respuesta si mantiene abierta la página.</p>'+
    (chat.human?form(path,actor,formFields+hidden('action','resume')+button('Devolver a la IA','secondary')):''):'';
  const authors={team:'Equipo',visitor:'Visitante',ai:'Lúmina IA'};
  const detail=chat?card('Visitante · '+chat.id.slice(0,6),badge(status(chat))+
    '<ol class="web-transcript">'+messages.map(m=>`<li data-from="${m.author}"><small>${authors[m.author]} · ${time(m.sent)}</small><p>${esc(m.body)}</p></li>`).join('')+'</ol>'+reply):'';
  const config=actor.kind==='OWNER'?settings(actor,site,origin):'';
  const second=detail||config||card('Mensajes',message(agency?'Abre una conversación para consultar su historial. La agencia tiene acceso de lectura.':'Abre una conversación para revisar sus mensajes.'));
  return {title:'Lúmina IA · Chat web',omitCourtesy:true,notice:query.get('saved')==='site'?'Configuración web guardada.':query.get('saved')==='chat'?'Conversación actualizada.':'',
    sectionAssets:'<link rel="stylesheet" href="/assets/web-chat.css"><script defer src="/assets/web-chat.js"></script>',
    body:`<div class="web-desk"><h2>${esc(name)}</h2>${nav}<div class="web-grid">${list}<div id="mensajes">${second}</div></div>${chat?config:''}</div>`};
}

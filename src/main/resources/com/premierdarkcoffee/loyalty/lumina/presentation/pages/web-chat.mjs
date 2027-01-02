import {icon} from './icons.mjs';
import { assistantConsent,planLink } from './assistant-plan.mjs';
import {threadPanel,spendStyle} from './assistant-spend.mjs';
import { badge, button, card, esc, form, hidden, input, localLink, message, textarea, conversationHead, conversationTime as time } from './components.mjs';

export function widget(model){
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
    <title>Chat · ${esc(model.name)}</title><link rel="stylesheet" href="/assets/chat-widget.css">
    <script defer src="/assets/chat-widget.js"></script></head><body>
    ${chatBody(model)}</body></html>`;
}

// The owner sees the same initial layout. Preview markup has no visitor
// session, navigation, submission target or chat client.
function chatBody({name,token,whatsapp,booking},preview=false){
  const action='WhatsApp ↗<small>Chat aparte</small>';
  const caption='Reservar por WhatsApp ↗<small>Se abre otro chat. Tú envías el mensaje.</small>';
  const reserve=!whatsapp||!booking?'':preview?'<a class="reserve" hidden>'+caption+'</a>':
    '<a class="reserve" href="'+esc(whatsapp+'?text=Quiero%20reservar')+'" target="_blank" rel="noopener noreferrer">'+caption+'</a>';
  const jump=!whatsapp?'':preview?`<a class="jump" hidden>${action}</a>`:
    `<a class="jump" href="${esc(whatsapp)}" target="_blank" rel="noopener noreferrer"
      aria-label="Abrir WhatsApp en otra ventana, sin compartir el historial">${action}</a>`;
  return `<header><span aria-hidden="true">${esc(Array.from(name.trim())[0]||'L')}</span><div><h1>${esc(name)}</h1><small>Asistente virtual</small></div>${jump}</header>
    <main${preview?'':' id="conversation" role="log" aria-label="Conversación" aria-live="polite" tabindex="0"'}>
      <div class="starters"${preview?'':' hidden'}>
        <button type="button" data-question="¿Cuáles son sus precios?">Precios</button>
        <button type="button" data-question="¿Qué horarios tienen?">Horarios</button>
        <button type="button" data-question="Quiero hablar con una persona">Hablar con el equipo</button>
        ${reserve}
      </div></main>
    <footer>${preview?'':'<button type="button" data-latest aria-controls="conversation" hidden></button>'}
    ${preview?'':'<label class="remember" hidden><input type="checkbox" data-remember autocomplete="off"><span>Recordarme en este dispositivo<small>Nombre y gustos · Desmarca para borrar</small></span></label>'}
    <p role="status">Evita datos sensibles. Recargar inicia otro chat.</p>
    ${preview?'<div class="chat-composer">':`<form data-session="${esc(token)}" autocomplete="off">`}<label for="consulta">Tu mensaje</label>
      <textarea id="consulta" rows="1" maxlength="1000" placeholder="Escribe aquí…" enterkeyhint="send" aria-describedby="limit" required></textarea>
      <button type="submit">Enviar</button>
    ${preview?'</div>':'</form>'}<div class="disclosure"><small>El negocio procesa este chat con asistencia de IA. ${preview?'<a>Privacidad</a>':'<a href="/privacy" target="_blank" rel="noopener noreferrer">Privacidad</a>'}</small>
      <small id="limit"><span data-count>0</span>/1000<span class="sr"> caracteres</span></small></div></footer>`;
}

function widgetPreview(name,linked,booking) {
  return `<dialog class="web-demo" id="web-demo" aria-labelledby="demo-name" aria-describedby="demo-note">
    <div class="web-demo-top"><div><small>Vista previa</small><h3 id="demo-name">Solo chat</h3></div>
      <button type="button" class="secondary" data-demo-close>Cerrar</button></div>
    <div class="web-demo-scroll" tabindex="0" role="region" aria-label="Muestra del chat">
      <p id="demo-note">Así se verá el chat en tu página. La muestra no envía mensajes ni abre enlaces.</p>
      <div class="web-size" role="group" aria-label="Ancho de la vista previa">
        <button type="button" data-size="wide" aria-pressed="true">Ancho completo</button>
        <button type="button" data-size="mobile" aria-pressed="false">Móvil</button>
      </div>
      <div class="web-sample" inert></div>
      <p role="status" data-preview-status></p>
    </div>
  </dialog>
  <template id="web-sample"><link rel="stylesheet" href="/assets/chat-widget.css">
    <div class="chat-sample">${chatBody({name,whatsapp:linked,booking},true)}</div>
  </template>`;
}
const path='/assistant/web';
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
    `<div class="web-install-actions">
      <button type="button" data-copy-widget="${id}" aria-live="polite" hidden>${withPhone?'Copiar con WhatsApp':'Copiar código'}</button>
      <button type="button" class="secondary" data-open-preview aria-haspopup="dialog" aria-controls="web-demo" hidden>Vista previa</button>
    </div>`;
}
function installSteps(receipt,previous,version){
  const checked=previous==='check'||previous==='again';
  const next=receipt?localLink(webUrl({chat:receipt.id})+'#mensajes','Ver conversación','btn secondary'):
    '<form method="get" action="/assistant/web#web-receipt">'+hidden('install',previous==='check'?'again':'check')+
      button('Comprobar recepción','secondary')+'</form>';
  const lead=receipt?'Mensaje recibido':checked?'Aún no recibimos un mensaje web':'Comprueba la instalación';
  const body=receipt?'Con la configuración actual · '+time(receipt.received):
    'Desde tu página publicada, envía una pregunta por el chat web. Vuelve aquí para comprobar que llegó.';
  return '<section id="web-receipt" tabindex="-1" data-version="'+esc(version)+'"'+(receipt?' data-received':'')+'>'+
    '<h3 aria-live="polite">'+icon(receipt?'check':'chat')+'<span>'+lead+'</span></h3><p role="status">'+body+'</p>'+next+
    '<details><summary>¿El chat no aparece?</summary><ul>'+
      '<li>Compara el dominio de la página publicada con el autorizado, incluido <b>www</b> si lo usa.</li>'+
      '<li>Pega el bloque completo en un espacio de HTML y publica los cambios. Si cambiaste de dominio, copia el código nuevo.</li>'+
      '<li>Comprueba que tu editor admite <b>iframe</b> y conserva <b>referrerpolicy="origin"</b>.</li>'+
      '<li>Desplázate hasta el chat. La vista previa y el botón de WhatsApp no cuentan como mensajes web.</li>'+
    '</ul></details></section>';
}

function settings(actor,site,origin,whatsapp,plan,quote,setup,name,receipt,checked) {
  const version=hidden('version',site.version);
  const field=input('origin','Dominio autorizado','url','placeholder="https://www.tunegocio.com" required maxlength="260" inputmode="url" aria-describedby="web-domain-hint" autocapitalize="none" spellcheck="false" autocomplete="url"',setup?.origin??site.origin);
  const url=origin+'/chat/'+site.embed_id;
  const extra=whatsapp?`<div data-code="both">
    <p>Esta versión hace público el número <strong>${esc(whatsapp.phone)}</strong>. WhatsApp abre otro chat sin compartir el historial web.</p>
    ${whatsapp.booking?'<p class="web-instructions">También incluye un acceso a reservas por WhatsApp cuando la Agenda admite solicitudes. Cada cliente decide si envía el mensaje.</p>':''}
    ${snippet(url+'?whatsapp='+whatsapp.tag,true)}
    <p class="muted">Si reactivas el sitio o cambias de línea, vuelve a copiar esta versión.</p></div>`:
    '<p class="web-connect">'+localLink('/assistant#whatsapp-line','Activar WhatsApp')+'<span>Al vincular tu línea podrás ofrecer también ese canal en tu página.</span></p>';
  const offer=plan?.web?'':'<p>Activa el chat de tu página por separado. Tu configuración de WhatsApp se mantiene.</p>';
  const entry=`<p>Incluye https y usa www si forma parte del dominio. Omite las rutas y los parámetros.${site.version?' Un cambio de dominio cierra las sesiones del chat y requiere otro código.':''}</p>`+
    form(path,actor,version+hidden('action','enable')+field+
      `<div class="web-check" data-registered="${esc(site.origin)}">
        <p id="web-domain-hint" role="status"></p>
        <button class="secondary" type="button" data-use-domain hidden>Usar solo el dominio</button>
        <button class="secondary" type="button" data-reset-domain hidden>Conservar el actual</button>
      </div>`+(quote?assistantConsent(quote):'')+button(site.enabled?'Guardar dominio':quote?.metered&&!plan.metered?'Contratar y activar chat web':'Activar chat web'),'site-config');
  const install=site.enabled?`<div class="web-site"><span>Dominio autorizado</span><strong>${esc(site.origin)}</strong></div>
    <div class="web-codes">
      <h3 class="web-how">${whatsapp?'Elige y copia un bloque':'Copia el bloque para tu web'}</h3>
      ${whatsapp?`<div hidden class="web-switch" role="group" aria-label="Código de instalación">
        <button type="button" data-variant="chat" aria-pressed="true" aria-controls="widget-code">Solo chat</button>
        <button type="button" data-variant="both" aria-pressed="false" aria-controls="widget-whatsapp">Chat + WhatsApp</button>
      </div>`:''}
      <div data-code="chat">${snippet(url)}</div>${extra}
      <p class="web-instructions">Pega un solo bloque en el HTML donde quieras mostrar el chat y publica los cambios.</p>
      ${installSteps(receipt,checked,site.version)}
      ${widgetPreview(name,Boolean(whatsapp),Boolean(whatsapp?.booking))}
    </div>
    <details class="web-add" ${setup?'open':''}><summary>Cambiar el dominio</summary>${entry}</details>
    <details class="web-add"><summary>Pausar el chat web</summary>
      <p>Se cerrarán las sesiones del sitio. El historial se conserva. WhatsApp conserva su configuración.</p>
      ${form(path,actor,version+hidden('action','pause')+button('Pausar chat web','secondary'))}</details>`:entry;
  return '<div id="web-install">'+card('Instalar en tu página',offer+
    (setup?'<p role="alert" class="notice">'+esc(setup.message)+'</p>':'')+install+
    '<p>'+(plan?.web?esc(plan.summary)+' ':'')+planLink()+'</p>')+'</div>';
}

const state={closed:'Sesión cerrada',team:'Con el equipo',ai:'Atiende la IA'};
const authors={team:'Equipo',visitor:'Visitante',ai:'Lúmina IA'};
function conversation({actor,inbox,canReply,draft,error,open}){
  const {selected:chat,messages,now}=inbox;
  const fields=hidden('chat',chat.id)+hidden('revision',chat.revision);
  // Keep the selected chat in the address on a recoverable POST error.
  // The back link then reopens the list, including where mobile hides it.
  const action=open(chat.id)+'#mensajes';
  let reason='';
  if(!canReply)reason='Tu acceso a esta conversación es de lectura.';
  else if(chat.mode==='closed')reason='El visitante tendrá que iniciar un chat nuevo.';
  else if(chat.lease_until>now)reason='Hay una respuesta en curso. Actualiza el chat antes de responder.';
  const reply=reason?message(reason)+(draft?textarea('draft','Tu respuesta sin enviar','rows="3" readonly',draft):''):
    form(action,actor,fields+hidden('action','reply')+textarea('body','Responder en la web','id="chat-reply" maxlength="2000" required rows="3"',draft)+button('Enviar respuesta'),'web-answer')+
    '<p class="muted">Al responder, tu equipo toma el chat. El visitante verá la respuesta si mantiene abierta la página.</p>'+
    (chat.human&&!chat.spend?.blocked?form(action,actor,fields+hidden('action','resume')+button('Devolver a la IA','secondary'),'web-resume'):'');
  return '<section class="card">'+conversationHead('Visitante · '+chat.id.slice(0,6),badge(chat.spend?.blocked?'IA pausada':state[chat.mode]),
    open(null)+'#conversaciones',open(chat.id)+'#mensajes',true)+
    threadPanel(actor,'web',chat.id,chat.spend)+
    '<ol class="web-transcript" tabindex="0" aria-label="Historial de mensajes">'+messages.map(m=>
      `<li data-from="${m.author}"><small>${authors[m.author]} · ${time(m.sent)}</small><p dir="auto">${esc(m.body)}</p></li>`).join('')+'</ol>'+
    (error?'<p class="notice" role="alert">'+esc(error)+'</p>':'')+reply+'</section>';
}

export function webPanels({actor,company,inbox,agency,canReply,error,draft}) {
  const {selected:chat,page,rows,more,status,counts}=inbox;
  const open=(id,index=page,filter=status)=>webUrl({business:agency?company:null,page:index,status:filter,chat:id});
  const filters=[['all','Todas'],['team','Equipo'],['ai','IA'],['closed','Cerradas']].map(([key,label])=>
    `<a href="${esc(open(null,0,key))}#conversaciones"${status===key?' aria-current="page"':''}>${label} <b>${counts[key]}</b></a>`).join('');
  const items=rows.map(t=>`<a class="web-row" href="${esc(open(t.id))}#mensajes"${t.id===chat?.id?' aria-current="true"':''}>
    <strong>Visitante · ${esc(t.id.slice(0,6))}</strong><small>${time(t.last_at)} · ${state[t.mode]}</small><span dir="auto">${esc(t.preview)}</span></a>`).join('');
  const list=card('Conversaciones web','<nav class="web-modes" aria-label="Conversaciones web">'+filters+'</nav>'+
    '<div class="web-rows">'+(items||message(counts.all?'No hay chats en este filtro.':'Aquí verás las preguntas que lleguen desde tu sitio.'))+'</div>'+
    '<div class="actions">'+(page?localLink(open(null,page-1),'← Anterior'):'')+localLink(open(chat?.id),'Actualizar','conversation-refresh')+
    (more?localLink(open(null,page+1),'Siguiente →'):'')+'</div>');
  const detail=chat?conversation({actor,inbox,canReply,error,draft,open}):'';
  return {list:'<div id="conversaciones" tabindex="-1">'+list+'</div>',chat:detail};
}
export function webChatPage({actor,company,name,site,inbox,origin,agency,query,canReply,whatsapp,plan,quote,receipt,setup,error,draft,activity}) {
  const {selected:chat,counts}=inbox;
  const nav=`<div class="actions">${localLink(agency?'/admin/assistant':'/assistant','← Lúmina IA')}
    ${actor.kind==='OWNER'?localLink('/assistant/usage','Consumo y límites'):''}
    ${whatsapp?localLink('/assistant/threads','WhatsApp'):''}
    ${actor.kind==='OWNER'&&counts.all?localLink('#web-install','Instalación'):''}${badge(site.enabled?'Chat web activo':site.version?'Chat web en pausa':'Sin configurar')}</div>`;
  const {list,chat:detail}=webPanels({actor,company,inbox,agency,canReply,error,draft});
  const config=actor.kind==='OWNER'?settings(actor,site,origin,whatsapp,plan,quote,setup,name,receipt,query.get('install')):'';
  const second=detail||config||card('Mensajes',message(agency?'Abre una conversación para consultar su historial. La agencia tiene acceso de lectura.':'Abre una conversación para revisar sus mensajes.'));
  const notice=query.get('saved')==='site'?'Configuración web guardada.':query.get('saved')==='chat'?'Conversación actualizada.':'';
  return {title:'Lúmina IA · Chat web',omitCourtesy:true,notice:error||setup?'':notice,
    sectionAssets:spendStyle+'<link rel="stylesheet" href="/assets/web-chat.css"><script defer src="/assets/web-chat.js"></script>',
    body:`<div class="web-desk"${activity?' data-activity="'+esc(activity)+'"':''}>${agency?'<h2>'+esc(name)+'</h2>':''}${nav}<div class="web-grid${chat?' web-open':config&&(!receipt||setup||!site.enabled||query.get('saved')==='site'||query.has('install'))?' web-setup':''}">
      ${list}<div id="mensajes" tabindex="-1">${second}</div></div>
      ${chat&&config?'<details class="web-add"><summary>Instalación y dominio</summary>'+config+'</details>':''}</div>`};
}

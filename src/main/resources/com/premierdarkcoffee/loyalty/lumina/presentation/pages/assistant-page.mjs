import { assistantConsent,todayLink } from './assistant-plan.mjs';
import { trialQuote } from '../../memberships/assistant-plan.mjs';
import { attentionStrip } from './attention-strip.mjs';
import { channelGuide } from './assistant-guide.mjs';
import { icon } from './icons.mjs';
import { seconds } from '../../assistant/profile.mjs';
import { catalogView } from '../../assistant/catalog.mjs';
import { legalLinks } from './legal-links.mjs';
import { appearanceAssets, appearanceControl } from './appearance.mjs';
import { assistantStage, editorSheet, reviewLabel, sheetFields } from '../../assistant/review.mjs';
import { sheetDetails } from './assistant-review-pages.mjs';
import { sheetCheck, sheetGuide } from './assistant-sheet-guide.mjs';
import { describe as describeHandoff } from '../../assistant/whatsapp-history.mjs';
import { defaults,minuteOptions } from '../../assistant/followup.mjs';
import { select,badge,button,card,check,disclosure,esc,form,hidden,input,localLink,textarea,timestamp } from './components.mjs';

const back = localLink('/assistant','← Lúmina IA');
const rev = p => hidden('revision',p.revision);
const shortTime = n => timestamp(new Date(n*1000).toISOString());

const delayName=n=>n?n+' min':'Manual';
function mediaPanel(actor,profile,media,saved){
  if(!profile.connected||!profile.phone_id||!media)return '';
  const state=media.audio&&media.image?'Audio e imagen':media.audio?'Solo audio':media.image?'Solo imagen':'Desactivado';
  return '<section class="card" id="whatsapp-media" tabindex="-1"><h2>Audios e imágenes de WhatsApp</h2>'+
    badge(state,media.audio||media.image?'success':'')+
    (saved?'<p role="status">Preferencias de archivos guardadas para esta línea.</p>':'')+
    '<p>La IA responde por escrito. Si el chat tiene un temporizador, solo procesará los archivos pendientes cuando vuelva. Una respuesta del equipo cancela esa espera.</p>'+
    form('/assistant/media',actor,rev(profile)+hidden('media_version',media.id)+
      check('audio','Transcribir notas de voz y audios compatibles',Boolean(media.audio))+
      check('image','Interpretar fotos junto con el mensaje',Boolean(media.image))+
      '<small>La IA compara las fotos con tus productos y servicios. Describe en tu ficha qué distingue cada opción y añade el precio de cada variante.</small>'+
      '<small>Al guardar, autorizas enviar a OpenAI los nuevos archivos seleccionados. Lúmina conserva el texto o la descripción en el chat, sin guardar el archivo original. El equipo revisa los comprobantes de pago. '+
      localLink('/privacy','Privacidad')+'</small><div class="actions">'+button('Guardar formatos')+'</div>')+'</section>';
}
function returnPreferences({actor,profile,prefs,hasAgenda,teamTimer,ready,pageNo,teamSaved,returnError}){
  const dining=!hasAgenda&&['CAFE','PIZZERIA','RESTAURANT','BURGERS','FAST_FOOD'].includes(prefs.business_category);
  const times=minuteOptions.map(n=>[String(n),n?n+' min':'Manual']);
  const setting=(key,title,n,copy)=>{
    const at=String(10+Math.floor(n/60))+':'+String(n%60).padStart(2,'0');
    return '<div class="ai-return-rule">'+select(key,title,times,String(n))+
      '<div class="ai-example" aria-live="polite" aria-atomic="true">'+
        '<p data-auto'+(n?'':' hidden')+'><strong>'+at+'</strong> '+copy+'</p>'+
        '<p data-manual'+(n?' hidden':'')+'><strong>Manual</strong> Tu equipo decide cuándo devolver el chat a la IA.</p>'+
      '</div></div>';
  };
  const feedback=returnError?'<p role="alert">'+esc(returnError)+' Se muestran los ajustes guardados.</p>':
    teamSaved==='return'?'<p role="status" class="ai-return-saved">Tiempos de WhatsApp guardados.</p>':'';
  const tables=dining?disclosure('Solicitudes de mesa sin Agenda',
    select('tables_mode','Si aún no has configurado Agenda',[
      ['auto','Según la ficha del negocio'],['on','Recoger solicitudes de mesa'],['off','Desactivar la recogida de datos']
    ],prefs.tables_mode)+'<p>Esta opción solo recoge solicitudes. Para confirmar reservas por WhatsApp, '+
    localLink('/bookings?tab=settings','configura la disponibilidad')+' y elige la confirmación automática en Agenda.</p>'):'';
  const settings=rev(profile)+hidden('team_version',teamTimer.version)+hidden('version',prefs.version)+
    '<div class="ai-return-grid">'+
    setting('minutes','Espera de la primera respuesta del equipo',prefs.minutes,
      'La IA vuelve si tu equipo aún no respondió. Los mensajes del cliente no alargan el plazo.')+
    setting('team_minutes','Después de que responde tu equipo',teamTimer.minutes,
      'Cada respuesta del equipo reinicia este plazo. Si el cliente escribe, se cuenta desde el primer mensaje pendiente.')+
    '</div>'+tables+
    '<div class="ai-return-actions"><small role="status" data-return-change hidden>Hay cambios sin guardar.</small>'+
      '<button type="reset" class="secondary" hidden>Deshacer cambios</button>'+button('Guardar preferencias')+'</div>';
  const details=disclosure('¿Cuándo sigue el equipo a cargo?',
    '<p>La primera espera comienza al transferir el chat, por ejemplo, si el cliente pide una persona o envía un archivo que la IA no procesa. Los reclamos y envíos por verificar requieren revisión manual.</p>'+
    (dining&&prefs.tables_mode!=='off'?'<p>Tu equipo también revisa las solicitudes de mesa recogidas sin Agenda.</p>':'')+
    '<p>La segunda espera comienza cuando WhatsApp acepta tu respuesta o Meta avisa que respondiste desde el celular.</p>'+
    '<p>Elige «Manual» para desactivar un plazo o «Pausar indefinidamente» en un chat para mantenerlo con tu equipo.</p>');
  return '<section class="card ai-returns" id="whatsapp-return" tabindex="-1">'+
    '<h2>¿Cuándo vuelve la IA a WhatsApp?</h2>'+feedback+
    (!ready?'<p class="ai-return-off">Las respuestas están inactivas. Guardar los tiempos no activa la línea. '+localLink('#whatsapp-line','Revisar conexión')+'</p>':'')+
    '<p>Configura los dos tiempos de tu negocio. Al volver, la IA atiende los mensajes y archivos autorizados pendientes. Si no hay ninguno, espera en silencio.</p>'+
    '<p>La ventana de 24 h para responder por WhatsApp es independiente de estos tiempos.</p>'+
    '<p class="ai-example-title">Ejemplo · Última actividad a las <time>10:00</time></p>'+
    form('/assistant/return?page='+pageNo+'#whatsapp-return',actor,settings,'ai-return-settings')+details+'</section>';
}

function linePanel(actor,p,platform,prefs,plan,teamTimer) {
  const open = p.enabled_since !== null;
  const approved=p.review_state==='APPROVED';
  const stage=assistantStage(p,platform);
  let controls = '';
  if (!approved) {
    controls='<p>Cuando Admin apruebe la ficha, podrás vincular WhatsApp y configurar el chat de tu página web.</p>';
  } else if (p.connected) {
    const ready = p.offering && platform.aiReady && platform.metaReady;
    if(plan?.available&&!ready)controls+='<p>Revisa los términos antes de activar WhatsApp.</p>';
    if(plan?.tracked&&(!open||plan.agreement))controls+='<p>'+esc(plan.summary)+'</p>';
    if(!open&&ready&&plan&&(plan.whatsapp||plan.available)){
      const q=plan.available?trialQuote(actor,p,plan):null;
      controls+=form('/assistant/replies',actor,rev(p)+hidden('mode','on')+
        (q?assistantConsent(q):'')+button(q?.metered&&!plan.metered?'Contratar y activar respuestas':'Activar respuestas'),q?'ai-activation':'');
    }
    if (!p.offering) controls += '<p>Guarda los productos o servicios que puede ofrecer tu negocio.</p>';
    if (!platform.metaReady || !platform.aiReady) controls+='<p>Lúmina debe completar la conexión con '+[!platform.metaReady?'Meta':'',!platform.aiReady?'el proveedor de IA':''].filter(Boolean).join(' y ')+'.</p>';
    else if (open && /^\+[1-9]\d{5,14}$/.test(p.display_phone))
      controls+=disclosure('Probar con otro teléfono',
        `<p>El enlace abre una conversación real. Escribe desde otro teléfono para comprobar la atención.</p><a class="btn secondary" href="https://wa.me/${p.display_phone.slice(1)}" target="_blank" rel="noopener noreferrer">Abrir chat de WhatsApp</a>`);
    const quick=(platform.aiReady?localLink('#consulta','Simular consulta'):'')+localLink('#profile-sheet','Ver ficha');
    controls='<nav class="ai-actions" aria-label="Ficha y pruebas">'+quick+'</nav>'+controls;
  } else if (p.phone_id && platform.metaReady) {
    controls += form('/assistant/complete',actor,rev(p)+input('pin','PIN de registro, si tu línea es nueva','password','inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off"')+'<small>Si la línea ya está registrada, puedes dejar este campo vacío.</small>'+button('Completar conexión'));
  } else if (platform.metaReady) controls += localLink('/assistant/connect','Conectar mi WhatsApp','btn');
  else controls += '<p>La ficha está aprobada. Lúmina debe completar la conexión con Meta para que puedas vincular tu número.</p>';
  if (p.phone_id) {
    if(approved)controls+=
      '<a class="ai-timer-link" href="#whatsapp-return">'+icon('clock')+'<span><strong>¿Cuándo vuelve la IA?</strong>'+
      'Primera respuesta · '+delayName(prefs.minutes)+'<br>Tras tu equipo · '+delayName(teamTimer.minutes)+'</span>'+icon('chevron')+'</a>';
    const pause=approved&&p.connected&&open?'<p>Al pausar, la IA dejará de atender por WhatsApp. El chat web y los acuerdos anteriores se mantienen.</p>'+
      form('/assistant/replies',actor,rev(p)+hidden('mode','off')+button('Pausar respuestas','secondary')):'';
    controls += disclosure(pause?'Pausa y conexión':'Administrar conexión',pause+
      (approved&&platform.metaReady?localLink('/assistant/connect','Renovar autorización con Meta'):'')+
      form('/assistant/disconnect',actor,rev(p)+check('confirm','Quiero desvincular este número de Lúmina IA.',false,true)+button('Desvincular número','secondary')));
  }
  return '<div id="whatsapp-line" tabindex="-1">'+card('WhatsApp del negocio',`<div class="ai-line-status"><p class="ai-line">${esc(p.display_phone || 'Sin vincular')}</p>${approved?badge(stage,open&&platform.aiReady&&platform.metaReady?'success':''):''}</div>${controls}`)+'</div>';
}

function priceInfo(sheet,editing=false) {
  const {entries,conflicts,team}=catalogView(sheet);
  const help=editing?'<button type="button" class="secondary" data-price-add hidden>+ Añadir precio</button>'+
    '<small>Escribe una opción por línea con el precio y la moneda. Por ejemplo, <code>Servicio básico | $12.50</code>. Usa una línea para cada presentación. Puedes explicar tus recomendaciones con tus propias palabras, sin comandos ni etiquetas.</small>':'';
  return '<div class="ai-price-info">'+help+
    '<div data-price-conflicts role="status"'+(conflicts.length?'':' hidden')+'><strong>Revisa los precios duplicados</strong>'+
    '<p>Hay valores distintos para el mismo nombre. La IA omite estas opciones hasta que aclares la presentación o el importe.</p>'+
    '<ul>'+conflicts.map(name=>'<li>'+esc(name)+'</li>').join('')+'</ul></div>'+
    '<small data-empty-prices'+(entries.length?' hidden':'')+'>Sin precios detectados. El asistente indicará si le falta un valor.</small>'+
    '<details class="disclosure" data-prices'+(entries.length?'':' hidden')+'><summary>Precios detectados · <span>'+entries.length+'</span></summary>'+
    '<ul>'+entries.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul></details>'+
    '<small data-price-rule'+(team?'':' hidden')+'>La regla de atención personal deriva las consultas de precios al equipo. Puedes revisarla en la ficha.</small></div>';
}

function compareAttempt(attempt,latest) {
  const differences=Object.entries(sheetFields).map(([key,[name]])=>{
    const proposed=attempt[key]?.replace(/\r\n?/g,'\n');
    if(proposed===undefined||proposed===latest[key])return '';
    const revision=(title,value)=>'<div><b>'+title+'</b><p class="ai-verbatim">'+(value?esc(value):'<i>Vacío</i>')+'</p></div>';
    return '<section><h3>'+esc(name)+'</h3><div>'+
      revision('Guardado',latest[key])+revision('Tu intento',proposed)+'</div>'+
      '<button type="button" class="secondary" data-use-attempt="'+key+'" data-value="'+esc(proposed)+'" hidden>Usar mi texto en este campo</button></section>';
  }).join('');
  return differences?'<details class="ai-conflict" open><summary>Comparar versiones</summary>'+
    '<p>El formulario conserva lo guardado. Puedes recuperar cada campo de tu intento en el borrador.</p>'+differences+'</details>':'';
}

function profilePanel(actor,p,values,hasUnsavedChanges) {
  const titles={DRAFT:'Enviar a Admin',PENDING:'Actualizar solicitud',CHANGES:'Volver a enviar a Admin',APPROVED:'Enviar cambios a Admin'};
  const status=`<div class="ai-draft-line"><small id="assistant-draft-status" role="status" aria-atomic="true"${hasUnsavedChanges?' data-unsaved':''}>${hasUnsavedChanges?'Hay cambios sin guardar.':p.draft_json?'Borrador guardado.':''}</small>
    <button type="button" data-retry-draft class="secondary" hidden>Reintentar</button>
    <button type="button" data-compare-draft class="secondary" hidden>Comparar versiones</button></div>`;
  const save=`<div class="actions"><button type="submit" name="intent" value="submit" data-pending-label="Enviando…">${titles[p.review_state]}</button><button type="submit" name="intent" value="draft" formnovalidate class="secondary">Guardar borrador</button></div>`;
  return card('Lo que debe saber la IA',form('/assistant/profile',actor,rev(p)+hidden('sheet_revision',p.sheet_revision)+status+sheetGuide()+
    textarea('offering',sheetFields.offering[0],'required maxlength="'+sheetFields.offering[1]+'" rows="5"',values.offering)+priceInfo(values,true)+
    textarea('details',sheetFields.details[0],'maxlength="'+sheetFields.details[1]+'" rows="4"',values.details)+
    input('voice',sheetFields.voice[0],'text','maxlength="'+sheetFields.voice[1]+'" enterkeyhint="next" placeholder="De tú, con respuestas cortas"',values.voice)+
    textarea('escalation',sheetFields.escalation[0],'maxlength="'+sheetFields.escalation[1]+'" rows="2" placeholder="Por ejemplo, para confirmar una cita"',values.escalation)+
    sheetCheck(p)+save,'','assistant-profile'),
    p.review_state==='APPROVED'?'Cada modificación requiere aprobación de Admin. Tus canales usarán la ficha vigente mientras revisamos los cambios.':'El borrador se guarda mientras escribes. Admin recibe la ficha cuando se la envías.');
}

function reviewPanel(p) {
  if (p.review_state==='APPROVED') {
    return card('Ficha del negocio',badge('Aprobada','success')+
      (p.draft_json?'<p>Tienes un borrador privado sin enviar.</p>':'')+
      (p.update?badge(p.update.state==='PENDING'?'Cambios en revisión':'Correcciones solicitadas')+
        (p.update.note?'<p class="ai-verbatim">'+esc(p.update.note)+'</p>':'')+
        disclosure('Ver cambios enviados',sheetDetails(p.update.sheet)):'')+
      disclosure('Ver ficha aprobada',sheetDetails(p))+priceInfo(p)+localLink('/assistant?edit=1','Editar ficha','ai-edit-link'));
  }
  const copy={DRAFT:'Completa la ficha y pulsa Enviar a Admin para solicitar la aprobación.',PENDING:'Admin ya recibió tu ficha. Puedes consultarla o actualizar la solicitud.',
    CHANGES:p.review_note};
  return card('Aprobación del servicio',badge(reviewLabel(p.review_state))+`<p class="ai-verbatim">${esc(copy[p.review_state])}</p>`+
    (p.submitted_at?`<small>Último envío · ${esc(timestamp(p.submitted_at))}</small>`:'')+
    (p.review_state==='DRAFT'?'':disclosure('Ver última ficha enviada',sheetDetails(p))));
}

function previewPanel(actor,p,platform,preview,useDraft) {
  if (!platform.aiReady) return card('Probar conversación','<p>Lúmina debe conectar el proveedor de IA para habilitar las pruebas.</p>');
  const sheet=useDraft?editorSheet(p):p;
  const ready=!!sheet.offering.trim();
  const log=(preview?.turns||[]).map(turn=>
    '<div class="ai-trial-user"><strong>Cliente</strong><p>'+esc(turn.question)+'</p></div>'+
    '<div class="ai-trial-reply"><strong>'+(turn.simulation?'Agenda · Simulación':turn.handoff?'La atendería tu equipo':'Lúmina IA')+
    '</strong><p>'+esc(turn.answer)+'</p></div>').join('');
  const controls=form('/assistant/preview#consulta',actor,rev(p)+hidden('source',useDraft?'draft':'approved')+
    hidden('conversation',preview?.conversation||'')+
    (useDraft?hidden('sheet_revision',p.sheet_revision):'')+
    '<div class="ai-trial-tools">'+select('channel','Canal de prueba',[['whatsapp','WhatsApp'],['web','Chat web']],preview?.channel||'whatsapp')+
      '<button type="button" class="secondary" data-new-trial hidden>Nueva conversación</button></div>'+
    (preview?'<noscript>'+localLink('/assistant'+(useDraft?'?edit=1':'')+'#consulta','Nueva conversación')+'</noscript>':'')+
    '<div class="ai-preview" role="log" aria-label="Conversación de prueba" tabindex="0"'+(log?' data-state="success"':' hidden')+'>'+log+'</div>'+
    '<p data-trial-status role="status" aria-live="polite" hidden></p>'+
    '<div class="ai-samples" role="group" aria-label="Usar una pregunta de ejemplo" hidden>'+
      [['Precios','¿Cuáles son los precios?'],['Horarios','¿En qué horarios atienden?'],['Atención personal','Quiero hablar con un asesor.']].map(([label,question])=>
        '<button type="button" data-example="'+esc(question)+'">'+label+'</button>').join('')+'</div>'+
    textarea('question','Mensaje del cliente','required rows="2" maxlength="1000" autocomplete="off" placeholder="Escribe como lo haría un cliente…"')+
    button('Enviar prueba','secondary'),'','assistant-preview');
  return card('Probar conversación',
    '<p data-preview-empty'+(ready?' hidden':'')+'>Guarda la información del negocio para probar una respuesta.</p>'+
    '<div data-preview-ready'+(ready?'':' hidden')+'>'+controls+'</div>',
    (useDraft?'Prueba tu borrador guardado. Al editar la ficha se reinician las pruebas. ':'Prueba la ficha aprobada. ')+
    'Cada canal conserva su conversación en esta página durante 30 minutos de inactividad. La prueba no envía mensajes ni crea reservas. Prueba con un nombre ficticio y un gusto, corrígelos y pregunta qué recuerda. Esta prueba nunca modifica la memoria de clientes reales.');
}

function teamInbox({actor,profile,threads,pageNo,canReply,teamTimer,teamSaved,teamError,prefs,platform}) {
  const active=Boolean(profile.review_state==='APPROVED'&&profile.enabled_since!==null&&profile.connected&&platform.metaReady&&platform.aiReady);
  const saved=teamSaved==='timer'?(teamTimer.minutes?'Retorno automático guardado.':'Retorno manual guardado.'):
    teamSaved==='resumed'?'IA reactivada. Responderá al próximo mensaje.':'';
  const feedback=teamError?'<p role="alert">'+esc(teamError)+'</p>':saved?'<p role="status" class="ai-return-saved">'+esc(saved)+'</p>':'';
  const hint=active&&canReply&&threads.length?'<p class="muted ai-return-help">Al reactivar un chat, la IA responde al próximo mensaje. Los mensajes antiguos no se reenvían.</p>':'';
  const list=threads.map(t=>{
    const turn=describeHandoff({...t,human:true},{active,team_minutes:teamTimer.minutes,auto_minutes:prefs.minutes});
    let state=turn.reasonLabel;
    if(turn.due) {
      const time=shortTime(turn.due);
      state=turn.reasonLabel+' · Vuelve a la IA a partir de '+time;
    }else if(turn.waitingForTeam)state+=' · La IA vuelve tras responder el equipo y pasar '+teamTimer.minutes+' min de espera';
    else if(active)state+=' · Retorno manual';
    const control=active&&canReply?form('/assistant/thread?page='+pageNo,actor,
      hidden('thread',t.id)+hidden('action','resume-inbox')+hidden('stamp',t.stamp)+
      '<button type="submit" class="secondary" aria-label="Reactivar IA para '+esc(t.peer)+'">Reactivar IA</button>','ai-return-action'):'';
    const clock=turn.due?'<small data-ia-due="'+turn.due+'"></small>':'';
    return '<li><div>'+localLink('/assistant/threads/'+t.id+'#mensajes',t.peer)+'<small>'+esc(shortTime(t.last_in))+
      ' · '+esc(state)+'</small>'+clock+'</div>'+control+'</li>';
  }).join('');
  const pending=list?'<ul class="ai-inbox">'+list+'</ul>':'<p>Los chats de WhatsApp que necesitan a una persona aparecerán aquí.</p>';
  return '<div id="atencion-personal" tabindex="-1" data-ia-now="'+seconds()+'">'+card('Atención personal',feedback+pending+hint)+'</div>';
}

function reservationPanel(bookings,google,ready,stale) {
  const automatic=bookings.filter(r=>r.mode==='auto').length;
  const review=bookings.filter(r=>r.mode==='review').length;
  const paused=bookings.length&&bookings.every(r=>r.mode==='closed');
  const status=!bookings.length?'Sin configurar':paused?'Reservas en pausa':
    !automatic&&!review?'Solo el equipo':!ready?'WhatsApp en pausa':stale?'Falta sincronizar':
    (automatic?'Automáticas · '+automatic:'Con tu aprobación · '+review)+' de '+bookings.length;
  const intro=!bookings.length?'Faltan los horarios y los cupos. Elige cómo se cuenta cada reserva.':
    paused?'Los servicios están en pausa. Puedes volver a abrirlos desde sus horarios.':
    !automatic&&!review?'Tu equipo registra las reservas en Agenda. Cada servicio puede aceptar solicitudes por WhatsApp si lo configuras.':
    !ready?'Activa las respuestas por WhatsApp para recibir reservas.':
    google.renew?'Renueva el permiso de Google para volver a confirmar reservas. Se conservarán tu calendario y tus horarios.':
    stale?'Actualiza los bloqueos de Google antes de aceptar nuevos horarios.':
    !automatic?'Las solicitudes de WhatsApp apartan el cupo hasta que tu equipo las revise en Agenda.':
    review?'Algunos servicios se confirman automáticamente con cupo disponible. Los que requieren tu aprobación quedan pendientes en Agenda.':
    'Solo se confirman reservas con los datos completos y cupo disponible en tu horario.';
  const modes={auto:'Automática',review:'Con tu aprobación',manual:'Solo el equipo',closed:'En pausa'};
  const units={slot:'citas',party:'personas',night:'unidades'};
  const list=bookings.slice(0,3).map(r=>`<li>${localLink('/bookings?tab=settings&resource='+r.id,r.name)}
    <small>${modes[r.mode]} · ${r.capacity} ${r.capacity===1?{slot:'cita',party:'persona',night:'unidad'}[r.kind]:units[r.kind]} a la vez</small></li>`).join('');
  const shortcuts=!bookings.length?'<nav class="ai-book-types" aria-label="Configurar según el tipo de reserva">'+
    [['slot','clock','Citas'],['party','clients','Personas'],['night','home','Noches']].map(([type,symbol,label])=>
      '<a href="/bookings?tab=settings&amp;new=1&amp;preset='+type+'">'+icon(symbol)+'<span>'+label+'</span></a>').join('')+'</nav>':'';
  const sync=!google.connected?'Vincular Google Calendar':
    google.renew?'Renovar autorización de Google Calendar':
    google.error||google.busy||stale?'Revisa la sincronización con Google Calendar.':
    google.pending?'Cambios pendientes en Google Calendar · '+google.pending:
    !bookings.length?'Google Calendar vinculado · Falta definir la disponibilidad':
    'Google Calendar al día · '+shortTime(google.last);
  return '<div class="ai-booking" id="reservas" tabindex="-1">'+card('Reservas por WhatsApp',badge(status,(automatic||review)&&ready&&!stale?'success':'')+
    '<p>'+intro+'</p>'+(list?'<ul class="ai-booking-list">'+list+'</ul>':shortcuts)+
    '<div class="ai-book-links">'+localLink('/bookings?tab=settings',bookings.length?'Editar horarios y cupos':'Configurar reservas',bookings.length?'btn secondary':'')+
    (bookings.length?localLink('/bookings?tab=availability','Consultar disponibilidad'):'')+
    (automatic||review?localLink('/assistant/booking-test','Simular una reserva','btn secondary'):'')+'</div>'+
    '<p class="ai-sync">'+icon('googleCalendar')+'<span>'+localLink('/bookings?tab=google',sync)+
    (google.connected?'<small>Las reservas confirmadas se guardan en el calendario de Lúmina del negocio. Las pendientes esperan tu aprobación.</small>':
      '<small>Recibe un evento por cada reserva confirmada.</small>')+'</span></p>')+'</div>';
}

function channelLinks(profile,web,conversation) {
  const link=(href,mark,text)=>'<a href="'+esc(href)+'">'+icon(mark)+'<span>'+esc(text)+'</span></a>';
  const whatsapp=profile.connected&&profile.review_state==='APPROVED'?link('/assistant/threads','chat','WhatsApp'):'';
  return '<nav class="ai-destinations" aria-label="Atención del negocio">'+whatsapp+
    (web.enabled?link('/assistant/web','web','Chat web'):'')+link('/bookings','calendar','Agenda')+
    (conversation?link(conversation,'inbox','Conversación de la solicitud'):'')+'</nav>';
}

export function assistantPage({actor,offer=null,plan=null,attention=null,profile,platform,web={},google={},bookings=[],usage=null,prefs=defaults,threads,pageNo,more,preview,notice,values,error,attempt,edit=false,conversation=null,
  canReply=false,teamTimer={minutes:0,version:0},teamSaved='',teamError='',returnError='',media=null}) {
  const owner = actor.kind === 'OWNER';
  const inbox=teamInbox({actor,profile,threads,pageNo,canReply,teamTimer,teamSaved,teamError,prefs,platform});
  const shortcut=owner && profile.phone_id && profile.review_state==='APPROVED'?
    localLink('#atencion-personal','Atención personal'+(threads.length?' · '+threads.length+(more?'+':''):''),'ai-back ai-inbox-link'):'';
  const previous=attempt?compareAttempt(attempt,editorSheet(profile)):'';
  const alert=error?`<section class="notice" role="alert"><p>${esc(error)}</p>${previous}</section>`:'';
  const approved=profile.review_state==='APPROVED';
  const selection=owner&&offer&&!approved?`<p class="ai-plan">${esc(offer.label)} · Comisión promocional de $5 al mes más consumo real. Preparar la ficha es gratis. Con tu ficha aprobada podrás conectar WhatsApp${offer.web?' y configurar el chat de tu sitio web':''}.</p>`:'';
  const showEditor=owner && (!approved || edit);
  const editor=showEditor?profilePanel(actor,profile,values||editorSheet(profile),Boolean(values&&error&&!attempt)):'';
  const script=showEditor?'<script defer src="/assets/assistant-draft.js"></script>'+
    '<link rel="modulepreload" href="/assets/price-lines.mjs"><script type="module" src="/assets/assistant-prices.mjs"></script>':'';
  const trial=owner?'<div id="consulta">'+previewPanel(actor,profile,platform,preview,showEditor)+'</div>':'';
  if (approved && showEditor) {
    return {title:'Editar ficha de Lúmina IA',notice,omitCourtesy:true,body:`<div class="ai-workspace">${localLink('/assistant','← Lúmina IA','ai-back')}${alert}<div class="ai-grid">${editor}${trial}</div></div>${script}`};
  }
  let columns='',titleAction='',timing='';
  if (owner) {
    const review=reviewPanel(profile),line=linePanel(actor,profile,platform,prefs,plan,teamTimer);
    const ready=approved&&profile.connected&&profile.enabled_since!==null&&platform.aiReady&&platform.metaReady&&Boolean(profile.offering?.trim());
    const stale=google.connected&&(google.renew||!google.last||seconds()-google.last>300);
    const booking=reservationPanel(bookings,google,ready,stale);
    if(approved&&profile.phone_id)timing=returnPreferences({actor,profile,prefs,hasAgenda:bookings.length>0,teamTimer,ready,pageNo,teamSaved,returnError});
    if(approved)titleAction=channelGuide({profile,platform,web,bookings,google,teamTimer,ready,stale});
    const integrated=card('Chat para tu página web',badge(web.enabled?(platform.aiReady?'Activo':'Revisar conexión de Lúmina'):web.version?'En pausa':'Sin configurar',web.enabled&&platform.aiReady?'success':'')+
      '<p>'+esc(web.origin||'Integra el asistente en la página de tu negocio con un bloque de código.')+'</p>'+
      localLink('/assistant/web',web.enabled?'Ver conversaciones web':'Configurar chat web','btn secondary'));
    columns=approved?`<div class="ai-grid ai-approved"><div>${line}${mediaPanel(actor,profile,media,teamSaved==='media')}${integrated}<div id="profile-sheet" tabindex="-1">${review}</div></div><div>${booking}${trial}</div></div>`
      :`<div class="ai-grid"><div>${review}${editor}</div><div>${line}${trial}</div></div>`;
  }
  const setup=owner&&approved;
  const controls=setup?attentionStrip(attention||{owner:true,phone:null,web:null},{configure:true}):
    attention?attentionStrip(attention):channelLinks(profile,web,conversation);
  const related=(attention||setup)&&conversation?localLink(conversation,setup?'Ver solicitud':'Conversación de la solicitud','ai-back ai-case-link'):'';
  const support=setup&&(shortcut||related)?'<nav class="ai-destinations ai-support" aria-label="Equipo y solicitud">'+shortcut+related+'</nav>':shortcut+related;
  return {title:'Lúmina IA',notice,titleAction,omitCourtesy:true,body:`<div class="ai-workspace">
    <div class="ai-top">${controls}${owner&&approved&&usage?todayLink(usage):''}${support}</div>${selection}${alert}${columns}
    ${profile.phone_id||threads.length?inbox:''}
    <div class="actions">${pageNo?localLink('/assistant?page='+(pageNo-1)+'#atencion-personal','← Anterior'):''}${more?localLink('/assistant?page='+(pageNo+1)+'#atencion-personal','Siguiente →'):''}</div>${timing}</div>${script}`};
}

export function signupPage(actor,p,signup) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar mi WhatsApp · Lúmina IA</title><link rel="stylesheet" href="/assets/lumina.css"><link rel="stylesheet" href="/assets/assistant.css">${appearanceAssets}</head>
    <body class="assistant-connect"><main class="ai-signup ai-workspace"><div class="ai-connect-actions">${back}${appearanceControl}</div><h1>Conectar mi WhatsApp</h1>${card('Autoriza tu número con Meta',
    '<p>Elige el número con el que atiendes a tus clientes. Meta te mostrará las opciones disponibles para esa línea. Después podrás activar las respuestas desde Lúmina. Antes de autorizarla, puedes leer la <a href="/privacy">política de privacidad de Lúmina</a>.</p>'+
    `<form id="assistant-signup" method="post" action="/assistant/link" data-app-id="${esc(signup.appId)}" data-config-id="${esc(signup.configId)}" data-version="${esc(signup.version)}">`+
    hidden('_csrf',actor.csrf)+rev(p)+hidden('code','')+hidden('waba','')+hidden('phone_id','')+
    `<button type="button" id="open-meta" disabled>Continuar con Meta</button><p id="meta-status" role="status">Cargando la conexión con Meta…</p>
    <div id="confirm-line" hidden><label>Número de WhatsApp con código de país<input name="phone_hint" type="tel" autocomplete="tel" maxlength="32" disabled></label><button type="button" id="use-line">Verificar este número</button></div>
    <noscript>Habilita JavaScript para autorizar el número.</noscript></form>`)}
    ${legalLinks()}</main><script defer src="/assets/assistant-signup.js"></script></body></html>`;
}

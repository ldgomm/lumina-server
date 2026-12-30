import {portalVersion} from '../../shared/domain.mjs';
import {settings,serviceNav} from './booking-settings.mjs';
import {icon} from './icons.mjs';
import {esc,form,input,select,hidden,check,button,localLink,textarea} from './components.mjs';
import {dateAt,timeAt,minute,minutes,days,dow,humanDate,human,plus} from '../../agenda/bookings.mjs';

const base='/bookings';
const google=base+'/google/';
const panel=(title,body,css='')=>'<section class="ag-panel '+css+'"><h2>'+esc(title)+'</h2>'+body+'</section>';
const help=msg=>'<p class="ag-detail">'+esc(msg)+'</p>';
const bar=content=>'<div class="ag-bar">'+content+'</div>';
const note=msg=>'<p class="ag-note" role="status">'+esc(msg)+'</p>';
const back=localLink(base,'Volver a la Agenda');
const page=(title,body,context='')=>({title,omitCourtesy:true,agendaList:Boolean(context),
  body:'<div class="ag-space"'+(context?' data-agenda-context="'+esc(context)+'"':'')+'>'+body+'</div>'});
const modes=[['manual','Solo equipo'],['review','WhatsApp con aprobación'],['auto','Confirmación automática por WhatsApp'],['closed','En pausa']];
const types=[['slot','Turnos o citas'],['party','Cupos por persona'],['night','Estancias por noche']];
const path=(tab,date,resource='',index=0)=>base+'?'+new URLSearchParams({tab,date,resource,page:String(index)});
const tabLink=(url,label,active)=>'<a class="ag-link'+(active?' is-current':'')+'"'+(active?' aria-current="page"':'')+' href="'+esc(url)+'">'+esc(label)+'</a>';
const span=v=>v.monthly?'&span=month':'';
const jump=(tab,label,v,resource=v.filter)=>tabLink(path(tab,v.date,resource)+
  (['day','new','availability'].includes(tab)?span(v):''),label,tab===v.tab);
const num=(key,title,value,min,max)=>input(key,title,'number','required min="'+min+'" max="'+max+'"',value);
const when=(name,title,value)=>input(name,title,'date','required',value);
const time=(key,title,value='')=>input(key,title,'time','required',value);
const dictionary={
  detail:'Asunto actualizado. Se conservan el horario y los cupos.',cleared:'Asunto eliminado. La reserva sigue en la Agenda.',
  create:'Reserva registrada.',move:'Cambio de horario guardado.',block:'Horario bloqueado.',cancel:'Cancelación registrada.',
  approve:'Solicitud aprobada.',queued:'Cambio guardado. Aviso de WhatsApp en cola.',
  manual:'Cambio guardado. Avisa al cliente personalmente. No se envió un aviso automático.',
  resource:'Configuración guardada para este negocio.',sync:'Solicitud de sincronización recibida. Vuelve a esta pestaña para revisar el resultado.',
  off:'Se detuvo la sincronización. Los eventos se conservan en Google.'
};
export function adminPage(actor,uri,info,saved){
  const copy=help('Habilita Google Calendar API. Crea un cliente OAuth de tipo Aplicación web y autoriza exactamente esta URI de redirección.')+
    '<code>'+esc(uri)+'</code>'+help('En la pantalla de consentimiento configura calendar.app.created. Cada dueño dará permiso para su propio calendario. El secreto se cifra y no se vuelve a mostrar.')+
    help('Revisa Google Auth Platform → Público. Para uso continuo, publica la aplicación en producción. El permiso de Calendar en pruebas externas vence a los siete días.')+
    form('/admin/agenda-google',actor,hidden('rev',info.rev)+input('client','ID de cliente web','text','required maxlength="220"',info.client)+
      input('secret','Secreto de cliente','password','required maxlength="512" autocomplete="new-password"')+
      button(info.client?'Actualizar credenciales':'Guardar credenciales'),'ag-form');
  return page('Google Calendar',(saved==='1'?note('Credenciales guardadas. Los dueños ya pueden vincular su calendario.'):'')+
    panel(info.client?'Acceso de Google configurado':'Configurar Google para Lúmina',copy,'ag-small'));
}
export function consentPage(actor,link,state){
  return page('Google Calendar',panel(link?'Autoriza tu cuenta':'Termina la conexión',
    help('Usa una cuenta que controles. Lúmina creará un calendario para este negocio o recuperará el ya vinculado. Puedes detener la sincronización cuando quieras.')+
    (link?'<a class="ag-main" rel="noreferrer" href="'+esc(link)+'">Continuar a Google ↗</a>':
      form(google+'finish',actor,hidden('state',state)+button('Vincular mi calendario'),'ag-form'))+help('')+back,'ag-small'));
}
export function receiptState(v,b){
  const g=v.google,removed=b.status==='cancelled';
  if(b.status==='pending')return b.start_at<=v.now?
    ['Plazo de aprobación vencido','No se creó un evento para esta solicitud.']:
    ['Espera tu aprobación',g.connected?'Se enviará automáticamente cuando apruebes la reserva.':
      'Aprueba la solicitud en Agenda. Para enviar el evento también necesitas vincular Google Calendar.'];
  if(!g.connected)return ['Sin conexión con Google','Lúmina conserva el registro. Revisa el vínculo para comprobar los envíos.'];
  if(b.synced===null)return ['Sin comprobante de envío',b.end_at<=v.now?
    'El horario ya pasó y Lúmina no tiene constancia de un envío a Google.':
    'Lúmina no tiene constancia del envío. Revisa la conexión de Google Calendar.'];
  if(b.dirty||b.synced!==b.revision)return [removed?'Cancelación pendiente':b.synced?'Cambio pendiente':'Envío pendiente',
    removed?'Falta confirmar la cancelación en Google.':b.synced?'Google todavía no ha confirmado la última versión.':'Aún falta la confirmación de Google.'];
  return removed?['Cancelación procesada','Lúmina comprobó la cancelación en el calendario.','done']:
    ['Envío confirmado','Google confirmó el último envío para este horario. Busca #'+b.code+' en el calendario del negocio.','done'];
}

function verifyEvent(v){
  const b=v.check;
  const search='<form class="ag-form ag-reference" method="get" action="/bookings#calendar-check">'+
    hidden('tab','google')+input('reference','Código de la reserva o del bloqueo','search',
      'required maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ej. #A3B74C15D9" enterkeyhint="search"',
      b?.code?'#'+b.code:'')+
    button(b?.code?'Volver a consultar':'Consultar')+'</form>';
  let result='';
  if(b?.error)result='<p role="alert" class="ag-note">'+esc(b.error)+'</p>';
  else if(b){
    const [state,explanation,style]=receiptState(v,b);
    const source={block:'Bloqueo',portal:'Agenda',whatsapp:'WhatsApp'}[b.source];
    const status=b.status==='pending'?'Solicitud':b.status==='cancelled'?'Cancelación':b.source==='block'?'Horario bloqueado':'Reserva confirmada';
    const end=dateAt(b.start_at)===dateAt(b.end_at)?timeAt(b.end_at):human(b.end_at);
    const overlap=b.conflict&&b.end_at>v.now&&b.status!=='cancelled'&&v.google.connected;
    const behind=v.google.connected&&(!v.google.last||v.now-v.google.last>300||v.google.error);
    const warn=overlap?'Este horario coincide con un evento ocupado de Google. Revisa la Agenda.':
      behind?'Google necesita actualizarse. Se muestra el último estado registrado.':'';
    result='<div class="ag-receipt" role="status"'+(style?' data-confirmed':'')+'>'+
      '<h3>'+icon(style?'check':'clock')+esc(state)+'</h3><p>'+esc(explanation)+'</p>'+
      '<div><strong>'+esc(b.service)+'</strong><span>'+esc(source+' · '+status)+'</span>'+
      '<span>'+esc(human(b.start_at)+' – '+end)+'</span></div>'+
      (warn?'<p class="ag-note">'+esc(warn)+'</p>':'')+
      localLink(b.href,b.status==='pending'&&b.start_at>v.now?'Revisar solicitud en Agenda':'Ver en Agenda','ag-link')+'</div>';
  }else result=help('Usa la referencia que aparece junto al horario en Agenda o en la confirmación de WhatsApp.');
  return '<section class="ag-panel ag-verify" id="calendar-check" tabindex="-1"><h2>Comprobar un evento</h2>'+
    search+result+'</section>';
}

function googleSettings(v) {
  const g=v.google;
  const stale=!g.last||v.now-g.last>300;
  const pending=g.pending+v.receipts.untracked;
  const title=!g.connected?'Google Calendar':g.error||g.busy?'Revisa Google Calendar':
    stale?'Esperando a Google Calendar':pending?'Cambios pendientes':'Calendario vinculado';
  const link=(tab,label)=>localLink('/bookings?tab='+tab,label,'ag-link');
  const last=g.last?'Última consulta el '+human(g.last):'Esperando la primera consulta';
  const connect=form(google+'start',v.actor,button(g.connected?'Renovar autorización':'Conectar Google Calendar',g.connected?'secondary':''),'ag-form');
  const access=!g.configured?note('La agencia aún debe habilitar las credenciales de Google. Puedes utilizar la Agenda sin sincronización.'):
    !g.connected?connect:
      (g.renew?connect:bar(form(google+'sync',v.actor,button('Sincronizar ahora'))+localLink(g.url,'Abrir en Google ↗')))+
      (!g.renew&&g.expires?help('Google concedió acceso temporal hasta el '+human(g.expires)+'.'):'')+
      '<details><summary>Administrar vínculo</summary>'+(g.renew?'':connect)+
      form(google+'disconnect',v.actor,check('confirm','Dejar de consultar los bloqueos de Google y conservar los eventos ya enviados',false,true)+
      button('Desvincular Google','secondary'),'ag-form')+'</details>';
  const status=g.connected?'<p class="ag-sync-line">'+icon(g.error||g.busy||stale||pending?'clock':'check')+
    '<span>'+esc(last)+' · '+(pending===1?'1 cambio pendiente':pending+' cambios pendientes')+'</span></p>':'';
  const explainer='<details class="ag-about"><summary>Cómo se actualiza el calendario</summary>'+
    help('Cada negocio tiene su calendario. Al confirmar una reserva, Lúmina crea el evento sin que debas volver a registrarlo. Los cambios y las cancelaciones también se envían automáticamente.')+
    help('Enviamos recurso, referencia, cupo y horario. Solo añadimos el motivo si se autoriza al reservar. Los campos de nombre y contacto se quedan en Lúmina.')+
    help('Crea eventos ocupados en ese calendario para bloquear todos los recursos. Para mover o cancelar una reserva usa Lúmina. Las ediciones de sus eventos en Google se reemplazan al sincronizar.')+
    help('Se consulta Google aproximadamente cada dos minutos. Tras cinco minutos sin poder consultarlo se pausan las nuevas confirmaciones.')+'</details>';
  const sync=panel(title,status+
    help(g.connected?'Las reservas confirmadas y los bloqueos se envían automáticamente. Las solicitudes por aprobar se envían después de tu aprobación.':
      'Vincula un calendario exclusivo para este negocio y recibe los eventos de cada reserva confirmada y cada bloqueo.')+
    access+explainer,'ag-sync');
  const {bookings,blocks,synced,review}=v.receipts;
  const count=bookings+blocks;
  const summary=count?'<div class="ag-sync-counts"><div><strong>'+bookings+'</strong>Reservas confirmadas</div>'+
    '<div><strong>'+blocks+'</strong>Bloqueos</div></div>'+
    (g.connected?'<p class="ag-receipts"><strong>'+synced+' de '+count+'</strong> con envío confirmado por Google</p>':''):
    help('Todavía no hay reservas confirmadas ni bloqueos en curso o próximos.');
  const receiptPanel=panel('En curso y próximos',summary+
    (review?help(review+(review===1?' solicitud espera tu aprobación.':' solicitudes esperan tu aprobación.')):'')+
    (v.list.length?bar(link('next','Ver Agenda')+(review?link('pending','Revisar solicitudes'):'')):'')+
    (g.connected?help('Se cuenta el último envío de cada evento. Los bloqueos que creas en Google se consultan por separado.'):''),
    'ag-summary');
  const auto=v.list.filter(r=>r.mode==='auto').length;
  const approval=v.list.filter(r=>r.mode==='review').length;
  const configured=v.list.length>0;
  const noteText=!configured?'Define los días, horarios, duración y capacidad de cada servicio. Lúmina solo ofrecerá las horas que configures.':
    !auto&&!approval?'Solo tu equipo puede registrar reservas. Si quieres recibirlas por WhatsApp, cambia la confirmación de cada servicio.':
    !v.wa?'Los horarios están guardados. Activa las respuestas de Lúmina IA para recibir reservas por WhatsApp.':
    'Con la confirmación automática, Lúmina verifica el cupo antes de reservar. Con tu aprobación, aparta el cupo hasta que revises la solicitud.';
  const config=panel(configured?'Reservas por WhatsApp':'Define horarios y cupos',help(noteText)+
    (configured?'<div class="ag-service-rules">'+v.list.map(r=>localLink(path('settings',v.date,r.id),
      r.name+' · '+modes.find(([key])=>key===r.mode)[1],'ag-link')).join('')+'</div>':'')+
    bar(!configured?localLink('/bookings?tab=settings','Configurar reservas','ag-main'):
      link('availability','Consultar disponibilidad'))+
    (configured&&!v.wa&&(auto||approval)?localLink('/assistant','Revisar Lúmina IA'):''),
    'ag-config');
  return '<div class="ag-columns ag-google">'+
    (configured||v.check?'<div class="ag-group">'+sync+verifyEvent(v)+'</div><div class="ag-group">'+
      (configured?receiptPanel+config:config)+'</div>':config+sync)+'</div>';
}
function returnFields(v){
  const view=v.tab==='pending'?'pending':v.tab==='next'?(v.confirmed?'confirmed':'next'):v.monthly?'month':'day';
  return (view!=='day'?hidden('after',view):'')+(v.filter?hidden('after_scope','same'):'')+
    (v.offset&&['pending','next'].includes(v.tab)?hidden('after_page',v.offset/25):'');
}
function entryForm(action,actor,r,date,b=null,choice={},origin=choice){
  const ids=returnFields(origin)+(b?hidden('booking',b.id)+hidden('revision',b.revision):hidden('resource',r.id));
  if(action==='detail'){
    const shared=choice.share_detail===undefined?Boolean(b.share_detail):choice.share_detail==='yes';
    const editor=form(base+'/detail',actor,ids+
      textarea('detail','Asunto de la reserva','required maxlength="240" rows="3" placeholder="Escribe el motivo o una indicación"',choice.detail??b.detail)+
      help('Puedes agregar o quitar indicaciones. Hasta 240 caracteres. Evita datos privados.')+
      (b.thread_id?help('El cliente puede consultar este asunto desde el mismo chat de WhatsApp. Guardarlo aquí no envía un mensaje.'):'')+
      check('share_detail','Incluir el asunto en Google Calendar',shared)+
      help('Al desmarcar la casilla, Lúmina retira el asunto del evento en la próxima sincronización.')+
      button('Guardar asunto'),'ag-form');
    const remove=b.detail?'<details class="ag-remove-detail"><summary>Quitar todo el asunto</summary>'+
      form(base+'/detail',actor,ids+hidden('clear','yes')+
        check('confirm','Quitar el asunto de Lúmina y del evento de Google Calendar. Mantener la reserva.',false,true)+
        button('Quitar asunto','secondary'),'ag-form')+'</details>':'';
    return editor+remove;
  }
  if(action==='cancel')return form(base+'/cancel',actor,ids+
    check('confirm','Confirmo que quiero liberar este horario',false,true)+
    button('Liberar horario','secondary'),'ag-form');
  if(action==='approve')return form(base+'/approve',actor,ids+button('Aprobar reserva'));
  if(action==='block')return form(base+'/block',actor,ids+
    input('name','Motivo interno','text','required maxlength="100"',choice.name)+
    when('date','Desde',date)+time('time','Hora inicial',choice.time??'00:00')+
    when('until','Hasta',choice.until??plus(date,1))+time('end','Hora final',choice.end??'00:00')+
    button('Bloquear horario','secondary'),'ag-form');
  if(r.mode==='closed')return note('El recurso está cerrado.');
  const party=r.kind==='party'?num('units','Personas',choice.units??b?.units??1,1,r.capacity):'';
  const whenToBook=when('date',r.kind==='night'?'Llegada':'Fecha',date)+
    (r.kind==='night'?num('nights','Noches',choice.nights??b?.nights??1,1,90):
      time('time','Hora de inicio',choice.time??(b?timeAt(b.start_at):'')))+party;
  const customer=b?'':input('name','Cliente','text','required maxlength="100"',choice.name)+
    input('contact','Contacto opcional','text','maxlength="80"',choice.contact)+
    textarea('detail','Motivo o detalle (opcional)','maxlength="240" rows="2" placeholder="Ej. Cumpleaños, mesa cerca de la ventana"',choice.detail)+
    check('share_detail','Incluir el detalle en el evento de Google Calendar',choice.share_detail==='yes')+
    help('Hasta 240 caracteres. Evita datos privados. Si dejas la casilla vacía, el detalle se queda en Lúmina.');
  const choices='<div class="ag-choices" data-booking-times="'+esc(r.id)+'" data-rules="'+r.revision+'" hidden>'+
    '<button type="button" class="secondary" aria-expanded="false">'+(r.kind==='night'?'Consultar noches disponibles':'Ver horas disponibles')+'</button>'+
    '<p role="status"></p><div class="ag-time-grid" hidden></div></div>';
  return form(base+'/'+action,actor,ids+whenToBook+choices+customer+
    button(b?'Guardar y confirmar':'Confirmar reserva'),b?'ag-form ag-pair':'ag-form');
}

// This is a response to an unsuccessful POST. Never put contact data in a
// link and never lend a newer revision to a stale edit or confirmation.
export function bookingIssue({actor,action,resource:r,booking:b,draft,issue,stale,origin}){
  const title={create:'No se registró la reserva',block:'No se aplicó el bloqueo',
    detail:'No se actualizó el asunto',move:'No se cambió el horario',cancel:'No se liberó el horario',approve:'No se aprobó la reserva'}[action];
  const date=b?dateAt(b.start_at):draft.date||dateAt();
  const timeline=origin.tab!=='day';
  const back=localLink(path(origin.tab,date,origin.filter,origin.offset/25)+span(origin)+
    (origin.confirmed?'&only=confirmed':'')+(timeline?'#upcoming':'#agenda-day'),
    timeline?'Volver a la lista':'Volver al día en la Agenda','ag-link');
  const alert='<p class="ag-note ag-error" role="alert">'+esc(issue)+'</p>';
  if(stale)return page('Agenda',panel('La reserva cambió',alert+
    help('Consulta su estado actual antes de hacer otro cambio.')+bar(back),'ag-small'));
  const original=b?help((b.source==='block'?'Bloqueo':'Reserva')+' · '+b.name+' · '+human(b.start_at)):'';
  // Approval can fail after the schedule changes. Offer a deliberate move
  // using the same revision, with an explicit confirmation of the new time.
  const movePending=action==='approve'&&b.status==='pending';
  const caption=movePending?help('La solicitud sigue pendiente. Al guardar un nuevo horario también confirmarás la reserva.'):'';
  const change=entryForm(movePending?'move':action,actor,r,draft.date??date,b,draft,origin);
  const hint=action==='create'||action==='move'||movePending?help('El cupo se vuelve a comprobar al guardar.'):'';
  return page('Agenda',panel(title,alert+'<h3>'+esc(r.name)+'</h3>'+original+caption+
    change+hint+bar(back),'ag-small ag-recovery'));
}
function inspection(v){
  const {r,units,nights,availability:{inspection:check,slots}}=v;
  if(!check)return '';
  const {time,kind,free}=check,ok=kind==='available',night=r.kind==='night',party=r.kind==='party';
  const unit=party?(units===1?'persona':'personas'):(nights===1?'noche':'noches');
  const label=time+(party?' · '+units+' '+unit:night?' · '+nights+' '+unit:'');
  const capacity=n=>n===1?'1 cupo libre':n+' cupos libres';
  const line=r.mode==='manual'?'Solo tu equipo registra estas reservas.':
    !v.wa?'WhatsApp está inactivo. Tu equipo puede registrar la reserva desde Agenda.':
    r.mode==='review'?'Por WhatsApp se apartaría el cupo hasta que tu equipo lo apruebe.':
    'Por WhatsApp se confirmaría si el cliente acepta y todavía hay cupo.';
  let body='',extra='';
  if(ok){
    const end=night||dateAt(check.end)!==v.date?human(check.end):timeAt(check.end);
    body=capacity(free)+' hasta '+end+'. '+line;
    if(v.edit){
      const criteria=night?{nights}:party?{time,units}:{time};
      extra=localLink(path('new',v.date,r.id)+span(v)+'&'+new URLSearchParams(criteria),'Preparar reserva','ag-main');
    }
  }else{
    if(kind==='rules'){
      body=check.reason;
      if(check.spans)body+=' Turnos de '+r.duration+' min. Se inician cada '+r.step+' min dentro de '+check.spans+'.';
      if(r.notice)body+=' Aviso mínimo de '+r.notice+' min.';
    }else if(kind==='google'){
      body='Un bloqueo de Google Calendar coincide con parte de este horario.';
      if(v.actor.kind==='OWNER')extra=localLink('/bookings?tab=google','Revisar Google Calendar');
    }else if(kind==='block'){
      body='Tu equipo bloqueó este período en Agenda.';
    }else{
      body=free?capacity(free)+' durante todo el turno. El grupo necesita '+units+'.':
        'Las reservas ocupan todo el cupo en parte del período.';
    }
    if(kind==='block'||kind==='capacity')extra=localLink(dayPath(v.date,r.id,false)+'#agenda-day','Ver el día en Agenda');
  }
  const closest=!ok&&slots.length?slots.reduce((best,s)=>{
    const distance=t=>Math.abs(minutes(t.time)-minutes(time));
    return distance(s)<distance(best)?s:best;
  }):null;
  const suggestion=closest?'<a href="#slot-'+closest.time.replace(':','')+'">Hora libre más cercana · '+closest.time+'</a>':'';
  return '<section class="ag-inspection" data-reason="'+kind+'" aria-labelledby="ag-explanation">'+
    '<h3 id="ag-explanation">'+icon(ok?'check':'clock')+esc(label+' · '+(ok?'Disponible':'Sin disponibilidad'))+'</h3>'+
    '<p>'+esc(body)+'</p>'+(extra||suggestion?'<div>'+suggestion+extra+'</div>':'')+
    '<small>Esta consulta no aparta cupos.</small></section>';
}

function openings(v) {
  const {r,units,nights,date,availability:{slots,reason,alternatives=[]}}=v;
  const today=dateAt(v.now),last=plus(today,r.horizon);
  const tabs=v.list.length>1?bar(v.list.map(x=>tabLink(path('availability',date,x.id)+span(v),x.name,x===r)).join('')):'';
  const night=r.kind==='night',party=r.kind==='party';
  const mode=modes.find(x=>x[0]===r.mode)[1];
  const settings=v.actor.kind==='OWNER'?localLink('/bookings?tab=settings&resource='+r.id,'Editar horarios y cupos'):'';
  const query='<form action="/bookings#openings" method="get" class="ag-form ag-query'+(night||party?' ag-quantity':'')+'">'+hidden('tab','availability')+(v.monthly?hidden('span','month'):'')+
    hidden('resource',r.id)+input('date',night?'Llegada':'Fecha','date','required min="'+today+'" max="'+last+'"',date)+
    (night?num('nights','Noches',nights,1,90):party?num('units','Personas',units,1,r.capacity):'')+
    (night?'':'<div class="ag-probe">'+input('time','Comprobar una hora (opcional)','time','',v.time)+'</div>')+
    button('Consultar cupos')+'</form>';
  const unit=r.capacity===1?(night?'unidad':party?'persona':'cita'):(night?'unidades':party?'personas':'citas');
  const details=help(mode+' · '+r.capacity+' '+unit+' a la vez'+(night?'':' · '+r.duration+' min'))+
    (!v.wa&&['auto','review'].includes(r.mode)?help('Activa WhatsApp para recibir reservas por ese canal.'):'');
  const criteria=night?{nights}:party?{units}:{};
  const consult=day=>'/bookings?'+new URLSearchParams({tab:'availability',resource:r.id,date:day,...(v.time&&!night?{time:v.time}:{}),...criteria})+span(v)+'#openings';
  const links=[[plus(date,-1),'Anterior'],[today,'Hoy'],[plus(date,1),'Siguiente']];
  const navigation='<nav class="ag-switch-day" aria-label="Cambiar fecha de consulta">'+links.map(([day,label],i)=>
    day<today||day>last||day===today&&i!==1?'':
      '<a href="'+esc(consult(day))+'"'+(day===date?' aria-current="date"':'')+'>'+label+'</a>').join('')+'</nav>';
  const slotLink=s=>{
    const href=path('new',date,r.id)+span(v)+'&'+new URLSearchParams(night?criteria:{time:s.time,...criteria});
    const text='<b>'+esc(s.time)+'</b><small>'+s.free+(s.free===1?' libre':' libres')+'</small>';
    const id=' id="slot-'+s.time.replace(':','')+'"';
    return v.edit?'<a'+id+' href="'+esc(href)+'">'+text+'</a>':'<span'+id+' tabindex="-1">'+text+'</span>';
  };
  const parts=[['Mañana','Antes de las 12:00',0,12],['Tarde','De 12:00 a 17:59',12,18],['Noche','Desde las 18:00',18,24]]
    .map(([name,title,lo,hi])=>({name,title,lo,items:slots.filter(s=>Number(s.time.slice(0,2))>=lo&&Number(s.time.slice(0,2))<hi)}))
    .filter(section=>section.items.length);
  const list=items=>'<div class="ag-openings">'+items.map(slotLink).join('')+'</div>';
  const times=slots.length>12&&parts.length>1?'<nav class="ag-times" aria-label="Tramos del día">'+
    parts.map(p=>localLink('#slots-'+p.lo,p.name+' ('+p.items.length+')','ag-link')).join('')+'</nav>'+
    parts.map(p=>'<h3 id="slots-'+p.lo+'" tabindex="-1">'+esc(p.title)+'</h3>'+list(p.items)).join(''):list(slots);
  const caption=night&&slots.length?'Salida el '+human(slots[0].end_at)+'. ':slots.length===1?'Un horario disponible. ':slots.length+' horarios disponibles. ';
  const explanation=v.edit?'Elige una hora. Se comprueba el cupo al guardar.':'La consulta no aparta cupos.';
  const optionsByDay=new Map();
  for (const item of alternatives) {
    const day=dateAt(item.start_at);
    if(!optionsByDay.has(day)) optionsByDay.set(day,[]);
    optionsByDay.get(day).push(item.time);
  }
  const options=alternatives.length?'<section class="ag-alternatives"><h3>Próximas opciones</h3>'+
    help('Consulta el día para comprobar los cupos. Estas opciones no apartan una reserva.')+
    [...optionsByDay].map(([day,times])=>localLink(consult(day),humanDate(day)+' · '+times.join(', '),'ag-link')).join('')+'</section>':'';
  const status=reason?note(reason)+options:help(caption+explanation)+times;
  return tabs+'<div class="ag-layout ag-availability">'+panel(r.name,details+query+settings)+
    '<section class="ag-panel" id="openings" tabindex="-1"><h2>'+esc(humanDate(date))+'</h2>'+navigation+inspection(v)+status+
    help('Se descuentan las reservas confirmadas, las pendientes de aprobación y los bloqueos.')+'</section></div>';
}
function create(v){
  const {actor,date,r,list}=v;
  const tabs=serviceNav(list,r,x=>path('new',date,x.id)+span(v));
  if(!r)return note('Configura un recurso antes de registrar una reserva.');
  const hints=help(types.find(x=>x[0]===r.kind)[1]+' · capacidad '+r.capacity+' · '+modes.find(x=>x[0]===r.mode)[1]);
  const hours=JSON.parse(r.hours);
  return tabs+'<div class="ag-columns">'+panel('Reservar · '+r.name,hints+help(r.kind==='night'?
    'Ingreso '+minute(hours.arrival)+' · salida '+minute(hours.departure):humanDate(date)+' · '+
    (hours[dow(date)].map(([a,b])=>minute(a)+'–'+minute(b)).join(' / ')||'Cerrado')+' · '+r.duration+' min, cada '+r.step+' min')+
    entryForm('create',actor,r,date,null,v))+
    panel('Bloquear un período',help('Impide nuevas reservas en '+r.name+' por vacaciones, feriados o mantenimiento. No reemplaza reservas existentes.')+
      entryForm('block',actor,r,date,null,{},v))+'</div>';
}
const awaitingGoogle=b=>b.status==='confirmed'&&b.exported!==null&&(b.exported!==b.revision||b.waiting);
function googleReceipt(v,b){
  if(!v.google.connected)return '';
  if(b.status==='pending')return help('Al aprobarla se enviará a Google Calendar.');
  if(b.status!=='confirmed'||b.exported===null)return '';
  if(!awaitingGoogle(b))return help('Google Calendar · Sincronizada');
  return '<p class="ag-detail" role="status" data-sync-booking="'+esc(b.id)+'" data-revision="'+esc(b.revision)+'">Google Calendar · Envío pendiente</p>';
}
function item(v,b){
  const r=v.list.find(a=>a.id===b.resource_id),block=b.source==='block';
  const status=b.status==='cancelled'?'Cancelada':b.status==='pending'?'Por confirmar':block?'Bloqueado':'Confirmada';
  const mark=b.status==='cancelled'?'':icon(b.status==='pending'?'clock':block?'lock':'check');
  let actions='';
  if(v.edit&&b.end_at>v.now&&b.status!=='cancelled'){
    const edit=action=>entryForm(action,v.actor,r,dateAt(b.start_at),b,{},v);
    if(b.status==='pending'&&b.start_at>v.now)actions+=edit('approve');
    if(!block)actions+='<details class="ag-edit-detail"><summary>'+(b.detail?'Editar asunto':'Agregar asunto')+'</summary>'+edit('detail')+'</details>';
    if(!block)actions+='<details><summary>Cambiar horario</summary>'+edit('move')+'</details>';
    actions+='<details><summary>'+(block?'Retirar bloqueo':'Cancelar reserva')+'</summary>'+edit('cancel')+'</details>';
  }
  const diff=dateAt(b.start_at)!==dateAt(b.end_at);
  const text=(v.tab!=='day'||diff?human(b.start_at):timeAt(b.start_at))+' – '+(diff?human(b.end_at):timeAt(b.end_at));
  const peer=b.peer?localLink('/assistant/threads/'+b.thread_id,'WhatsApp · '+b.peer):esc(b.contact);
  const result=v.tab==='day'&&Object.hasOwn(dictionary,v.saved)?
    '<p class="ag-target-note" role="status">'+esc(dictionary[v.saved])+'</p>':'';
  return '<article class="ag-item '+b.status+'" id="booking-'+esc(b.id)+'" tabindex="-1"'+(block?' data-block':'')+'>'+result+'<div class="ag-head"><strong>'+esc(text)+'</strong><span>'+mark+status+'</span></div>'+
    '<h3>'+esc(b.name)+'</h3>'+help(r.name+' · #'+b.code+(r.kind==='party'?' · '+b.units+(b.units===1?' persona':' personas'):''))+
    (b.detail?'<p class="ag-detail"><strong>Motivo o detalle</strong> · '+esc(b.detail)+'</p>':'')+
    (v.actor.kind==='OWNER'&&v.google.connected&&b.status!=='cancelled'?
      '<a class="ag-check-link" href="/bookings?tab=google&amp;reference='+esc(b.code)+'#calendar-check">'+
        (googleReceipt(v,b)||help('Google Calendar · Comprobar envío'))+icon('chevron')+'</a>':googleReceipt(v,b))+
    (peer?'<p>'+peer+'</p>':'')+(actions?'<div class="ag-actions">'+actions+'</div>':'')+'</article>';
}
const monthNames=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const shortDay=['Lu','Ma','Mi','Ju','Vi','Sá','Do'];
const validDay=value=>value>='2001-01-01'&&value<='2098-12-31';
const dayPath=(date,filter,monthly,index=0)=>path('day',date,filter,index)+(monthly?'&span=month':'');
function stepMonth(date,direction){
  const [y,m,d]=date.split('-').map(Number);
  const dateInMonth=new Date(Date.UTC(y,m-1+direction,1));
  const last=new Date(Date.UTC(y,m+direction,0)).getUTCDate();
  dateInMonth.setUTCDate(Math.min(d,last));
  return dateInMonth.toISOString().slice(0,10);
}
function planner({date,filter,list,monthly,dates,now}){
  const today=dateAt(now),first=dates[0].date,last=dates.at(-1).date;
  const month=d=>monthNames[Number(d.slice(5,7))-1],year=d=>d.slice(0,4);
  const title=first.slice(0,7)===last.slice(0,7)?month(date)+' de '+year(date):
    month(first).slice(0,3)+(year(first)!==year(last)?' '+year(first):'')+' – '+month(last).slice(0,3)+' '+year(last);
  const dateLink=d=>esc(dayPath(d,filter,monthly));
  const modes='<nav class="ag-span" aria-label="Vista de calendario">'+
    tabLink(dayPath(date,filter,false)+'#agenda-calendar','Semana',!monthly)+
    tabLink(dayPath(date,filter,true)+'#agenda-calendar','Mes',monthly)+'</nav>';
  const arrow=direction=>{
    const target=monthly?stepMonth(date,direction):plus(date,7*direction);
    const label=monthly?(direction<0?'Mes anterior':'Mes siguiente'):(direction<0?'Semana anterior':'Semana siguiente');
    if(!validDay(target))return '<span aria-hidden="true"></span>';
    return '<a class="ag-arrow" href="'+dateLink(target)+'#agenda-calendar" aria-label="'+label+'" title="'+label+'">'+icon('chevron')+'</a>';
  };
  const weekDays=shortDay.map(label=>'<span aria-hidden="true">'+label+'</span>').join('');
  const cells=dates.map(x=>{
    const label=(x.date===today?'Hoy · ':'')+humanDate(x.date)+' · '+x.n+(x.n===1?' registro':' registros')+
      (x.pending?' · '+x.pending+' por confirmar':'');
    // Keep the count within narrow cells. The accessible name gives the exact total.
    const count=x.n>99?'99+':x.n||'';
    const content='<b>'+Number(x.date.slice(-2))+'</b><small>'+count+'</small>';
    if(!validDay(x.date))return '<span class="ag-day" aria-hidden="true"></span>';
    return '<a class="ag-day" href="'+dateLink(x.date)+'#agenda-day" aria-label="'+esc(label)+'" title="'+esc(label)+'"'+
      (x.date===date?' aria-current="date"':'')+(x.date===today?' data-today':'')+
      (x.pending?' data-pending':'')+(x.n?' data-occupied':'')+'>'+content+'</a>';
  }).join('');
  const offset=(dow(dates[0].date)+6)%7;
  const grid='<nav class="ag-dates" data-calendar-days aria-label="Días del calendario" aria-describedby="agenda-counts">'+
    weekDays+'<span aria-hidden="true"></span>'.repeat(offset)+cells+'</nav>';
  const tools='<div class="ag-month-bar">'+arrow(-1)+'<h2 id="agenda-heading">'+esc(title)+'</h2>'+arrow(1)+'</div>';
  const scoped=filter?list.find(r=>r.id===filter)?.name:null;
  const summary='<p class="ag-detail" id="agenda-counts">'+
    (scoped?'<strong>'+esc(scoped)+'</strong><br>':'')+'Reservas y bloqueos de Lúmina por día.'+
    (dates.some(x=>x.pending)?'<span class="ag-pending-key">Por confirmar</span>':'')+'</p>';
  const fields='<form method="get" action="/bookings#agenda-calendar" class="ag-form ag-calendar-filter">'+hidden('tab','day')+
    (monthly?hidden('span','month'):'')+input('date','Fecha','date','required min="2001-01-01" max="2098-12-31"',date)+
    select('resource','Recurso',[['','Todos'],...list.map(a=>[a.id,a.name])],filter)+button('Aplicar filtro','secondary')+'</form>';
  return '<section class="ag-panel ag-planner" id="agenda-calendar" aria-labelledby="agenda-heading" tabindex="-1">'+
    '<div class="ag-calendar-tools">'+modes+'<a class="ag-today" href="'+dateLink(today)+'#agenda-calendar">Hoy</a></div>'+
    tools+grid+summary+fields+'</section>';
}
function calendar(v){
  const {date,filter,tab,list,offset,rows}=v;
  const pagePath=i=>tab==='day'?dayPath(date,filter,v.monthly,i)+'#agenda-day':path(tab,date,filter,i)+(v.confirmed?'&only=confirmed':'');
  const nav=bar((offset?localLink(pagePath(offset/25-1),'← Anterior'):'')+(rows.length>25?localLink(pagePath(offset/25+1),'Siguiente →'):''));
  const entries=rows.length?rows.slice(0,25).map(b=>item(v,b)).join('')+nav:
    help(tab==='pending'?'No hay solicitudes por confirmar.':v.confirmed?'No hay reservas confirmadas por iniciar.':'Sin reservas para esta selección.');
  const add=v.edit?jump('new','+ Registrar o bloquear',v):'';
  if(tab==='pending'||tab==='next'){
    const title=tab==='pending'?'Por confirmar':v.confirmed?'Reservas confirmadas':'Próximas reservas';
    const toggle=tab==='next'?localLink(path('next',date,filter)+(v.confirmed?'':'&only=confirmed')+'#upcoming',
      v.confirmed?'Ver también bloqueos, pendientes y reservas en curso':'Solo confirmadas por iniciar'):'';
    const fields=list.length>1||filter?'<form method="get" action="/bookings#upcoming" class="ag-form ag-by-resource">'+
      hidden('tab',tab)+(v.confirmed?hidden('only','confirmed'):'')+
      select('resource','Recurso',[['','Todos'],...list.map(a=>[a.id,a.name])],filter)+button('Filtrar','secondary')+'</form>':'';
    return '<section class="ag-panel ag-timeline" id="upcoming" tabindex="-1"><h2>'+title+'</h2>'+toggle+fields+entries+add+'</section>';
  }
  const weekday=days[dow(date)];
  const title=weekday[0].toUpperCase()+weekday.slice(1)+' '+Number(date.slice(-2))+' de '+
    monthNames[Number(date.slice(5,7))-1].toLowerCase()+' de '+date.slice(0,4);
  const busy=tab==='day'?v.busy.map(a=>note('Google Calendar · ocupado desde '+human(a.start_at)+' hasta '+human(a.end_at))).join(''):'';
  const available=jump('availability','Ver disponibilidad',v);
  const back='<a class="ag-back-calendar" href="#agenda-calendar">'+icon('calendar')+'Ver calendario</a>';
  const body='<section class="ag-panel ag-daily" id="agenda-day" tabindex="-1">'+
    '<div class="ag-day-heading"><h2>'+esc(title)+'</h2>'+back+'</div>'+
    bar(add+available)+busy+entries+'</section>';
  return '<div class="ag-layout">'+planner(v)+body+'</div>';
}
function agendaNav(v,owner){
  const choices=[['day','Por día']];
  if(v.list.length)choices.push(['availability','Disponibilidad']);
  choices.push(['next','Próximas'],['pending','Por confirmar · '+v.count]);
  if(owner)choices.push(['settings','Configurar reservas'],['google','Google Calendar']);
  const add=v.edit&&v.list.length;
  if(add&&v.tab==='new')choices.push(['new','Nueva reserva']);
  const label=choices.find(([tab])=>tab===v.tab)?.[1]||'Por día';
  const pending=v.count&&v.tab!=='pending'?'<span class="ag-badge">'+icon('clock')+
    '<span class="bs-sr">Por confirmar · </span>'+v.count+'</span>':'';
  const links=choices.map(([tab,text])=>jump(tab,text,v,tab==='settings'?'':v.filter)).join('');
  return '<nav class="ag-tabs" aria-label="Agenda"><details class="ag-views">'+
    '<summary><span class="bs-sr">Cambiar vista de Agenda · </span><span>'+label+'</span>'+pending+icon('chevron')+'</summary>'+
    '<div class="ag-options">'+links+'</div></details>'+
    (add&&v.tab!=='new'?jump('new','+ Nueva reserva',v):'')+'</nav>';
}
function findResult(result){
  if(!result)return '';
  if(result.error)return '<p role="alert">'+esc(result.error)+'</p>';
  const {rows,past,exact,more}=result;
  const scope=exact?'Código completo':past?'Últimos 90 días':'En curso y próximas';
  const label=more?'Primeras 8 coincidencias. Escribe más letras para afinar la búsqueda.':
    rows.length===1?'1 coincidencia':rows.length?rows.length+' coincidencias':'Sin coincidencias';
  const body=rows.map(b=>{
    const status=b.status==='cancelled'?'Cancelada':b.status==='pending'?'Por confirmar':b.source==='block'?'Bloqueado':'Confirmada';
    const until=dateAt(b.start_at)===dateAt(b.end_at)?timeAt(b.end_at):human(b.end_at);
    return '<li><a href="'+esc(b.href)+'"><span><strong>'+esc(b.name)+'</strong>'+
      '<span>'+esc(human(b.start_at)+' – '+until)+'</span><small>'+esc(b.service)+' · #'+esc(b.code)+'</small></span>'+
      '<span class="ag-find-state">'+esc(status)+icon('chevron')+'</span></a></li>';
  }).join('');
  const tip=exact?'Revisa el código en la confirmación de WhatsApp o en Agenda.':
    'Prueba con una parte del nombre, cambia el período o pega el código completo.';
  return '<p role="status">'+esc(scope)+' · '+esc(label)+'</p>'+(body?'<ul>'+body+'</ul>':help(tip));
}
function finder(actor,results='',original={}){
  return '<details class="ag-find" id="agenda-find"'+(results?' open':'')+'>'+
    '<summary>'+icon('search')+'Buscar en Agenda'+icon('chevron')+'</summary>'+
    form(base+'/find',actor,input('term_text','Nombre o código','search',
      'required maxlength="80" minlength="2" autocomplete="off" placeholder="Ej. María o #…" ',original.term_text)+
      select('period','Buscar por nombre en',[['next','En curso y próximas'],['recent','Últimos 90 días']],original.period||'next')+
      button('Buscar'),'ag-form ag-find-form')+
    help('El código completo busca en todas las fechas. Al abrir una reserva verás su horario actual, incluso si cambió.')+
    '<div class="ag-matches" tabindex="-1">'+results+'</div></details>';
}
export function bookingSearchPage(actor,result,data){
  const results=findResult(result);
  return {...page('Buscar en Agenda',back+finder(actor,results,{term_text:String(data.term_text||'').slice(0,80),period:data.period})),results};
}
function agendaStatus(v){
  if(['settings','google'].includes(v.tab))return '';
  // Describe the selected service and its rules separately from Google freshness.
  const list=v.r?[v.r]:v.filter?v.list.filter(r=>r.id===v.filter):v.list;
  const auto=list.filter(r=>r.mode==='auto').length;
  const review=list.filter(r=>r.mode==='review').length;
  const channel=!list.length?'Sin cupos configurados':list.every(r=>r.mode==='closed')?'Reservas en pausa':
    !auto&&!review?'Reservas solo por el equipo':!v.wa?'Reservas por WhatsApp inactivas':
    auto===list.length?'WhatsApp con confirmación automática':review===list.length?'WhatsApp con aprobación':
    'WhatsApp en '+(auto+review)+' de '+list.length+' servicios'+(auto?' · '+auto+' con confirmación automática':'');
  const g=v.google;
  const sync=g.renew?'Confirmaciones en pausa hasta renovar la autorización de Google':
    !g.last||v.now-g.last>300?'Nuevas confirmaciones en pausa hasta actualizar Google Calendar':
    g.busy||g.error?'Revisar Google Calendar':g.pending?'Envíos pendientes en Google':'Google al día';
  return '<p class="ag-detail">Ecuador continental · '+channel+
    (g.connected?' · <span data-sync-hint>'+sync+'</span>':'')+'</p>';
}
export function agendaPage(v){
  const owner=v.actor.kind==='OWNER';
  if(owner&&!v.list.length&&v.tab==='day')v.tab='settings';
  const tabs=agendaNav(v,owner);
  const g=v.google;
  const result=Object.hasOwn(dictionary,v.saved)?'<p class="ag-note" role="status" id="agenda-result" tabindex="-1">'+
    esc(dictionary[v.saved])+(['pending','next'].includes(v.tab)?' '+localLink(dayPath(v.date,v.filter,false)+'#agenda-day','Ver el día'):'')+'</p>':'';
  const alerts=result+
    (owner&&v.tab==='settings'&&!v.list.length&&g.connected?note('Google Calendar vinculado. Aún no hay cupos configurados.'):'')+
    (g.connected&&g.error?note(g.error):'')+(g.connected&&g.busy?note(g.busy+' reservas o bloqueos coinciden con eventos de Google. Revisa los horarios.'):'');
  const follow=g.connected&&v.rows?.slice(0,25).some(awaitingGoogle);
  const content=v.tab==='settings'?settings(v):v.tab==='google'?googleSettings(v):!v.list.length?
    panel('Aún no hay horarios',owner?localLink(base+'?tab=settings','Configurar reservas','ag-main'):help('El dueño debe configurar las reservas de este negocio.')):
    v.tab==='availability'?openings(v):v.tab==='new'&&v.edit?create(v):calendar(v);
  const status=agendaStatus(v);
  const watch=follow?'<p class="ag-note" data-sync-note role="status" hidden></p><script defer src="/assets/booking-sync.js"></script>':'';
  // Do not detach a running Google observer or re-use an old navigation shell.
  // Permissions and lifecycle are checked at the route on every request.
  const a=v.actor;
  const context=!follow&&v.list.length&&['day','pending','next','availability'].includes(v.tab)?
    JSON.stringify([portalVersion,v.tab==='availability',a.kind,a.revision,a.businessState,a.company_name,a.services,v.edit,
      (a.grants||[]).map(g=>g.scope+'.'+g.action).sort()]):'';
  const lookup=v.list.length&&['day','next','pending'].includes(v.tab)?finder(v.actor):'';
  return page('Agenda',tabs+status+watch+alerts+lookup+content,context);
}

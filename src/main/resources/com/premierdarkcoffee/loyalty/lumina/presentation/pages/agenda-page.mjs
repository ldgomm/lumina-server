import {esc,form,input,select,hidden,check,button,localLink} from './components.mjs';
import {dateAt,timeAt,minute,days,dow,humanDate,human,plus} from '../../agenda/bookings.mjs';

const base='/bookings';
const google=base+'/google/';
const panel=(title,body,css='')=>'<section class="ag-panel '+css+'"><h2>'+esc(title)+'</h2>'+body+'</section>';
const help=msg=>'<p class="ag-detail">'+esc(msg)+'</p>';
const bar=content=>'<div class="ag-bar">'+content+'</div>';
const note=msg=>'<p class="ag-note" role="status">'+esc(msg)+'</p>';
const back=localLink(base,'Volver a la Agenda');
const page=(title,body)=>({title,omitCourtesy:true,body:'<div class="ag-space">'+body+'</div>'});
const modes=[['manual','Solo equipo'],['review','WhatsApp con aprobación'],['auto','Confirmación automática por WhatsApp'],['closed','Cerrar agenda']];
const types=[['slot','Turnos o citas'],['party','Cupos por persona'],['night','Estancias por noche']];
const path=(tab,date,resource='',index=0)=>base+'?'+new URLSearchParams({tab,date,resource,page:String(index)});
const jump=(tab,label,v,resource=v.filter)=>localLink(path(tab,v.date,resource),label,'ag-link'+(tab===v.tab?' is-current':''));
const num=(key,title,value,min,max)=>input(key,title,'number','required min="'+min+'" max="'+max+'"',value);
const when=(name,title,value)=>input(name,title,'date','required',value);
const time=(key,title,value='')=>input(key,title,'time','required',value);
const dictionary={
  create:'Reserva registrada.',move:'Cambio de horario guardado.',block:'Horario bloqueado.',cancel:'Cancelación registrada.',
  approve:'Solicitud aprobada.',queued:'Cambio guardado. Aviso de WhatsApp en cola.',
  manual:'Cambio guardado. Avisa al cliente personalmente. No se envió un aviso automático.',
  resource:'Horario guardado.',sync:'Solicitud de sincronización recibida. Vuelve a esta pestaña para revisar el resultado.',
  off:'Se detuvo la sincronización. Los eventos se conservan en Google.'
};
export function adminPage(actor,uri,info,saved){
  const copy=help('Habilita Google Calendar API. Crea un cliente OAuth de tipo Aplicación web y autoriza exactamente esta URI de redirección.')+
    '<code>'+esc(uri)+'</code>'+help('En la pantalla de consentimiento configura calendar.app.created. Cada dueño dará permiso para su propio calendario. El secreto se cifra y no se vuelve a mostrar.')+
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
function googleSettings(v){
  const g=v.google;
  const copy=help('Tendrás un calendario dedicado a este negocio. Las reservas confirmadas y los bloqueos se actualizan desde Lúmina. Enviamos recurso, referencia, cupo y horario. Conservamos el nombre y el contacto del cliente en Lúmina.')+
    help('Crea eventos ocupados en ese calendario para bloquear todos los recursos. Para mover o cancelar una reserva usa Lúmina. Las ediciones de sus eventos en Google se reemplazan al sincronizar.')+
    help('Los cambios se consultan aproximadamente cada dos minutos. Revisa las coincidencias si agregas un bloqueo cerca de una reserva. Tras cinco minutos sin poder consultar Google se pausan las nuevas confirmaciones.');
  const connect=form(google+'start',v.actor,button(g.connected?'Renovar autorización':'Conectar Google Calendar',g.connected?'secondary':''),'ag-form');
  return panel(g.connected?'Calendario vinculado':'Google Calendar',copy+(!g.configured?note('La agencia aún debe habilitar las credenciales de Google. Puedes utilizar la Agenda sin sincronización.'):
    g.connected?help((g.last?'Última consulta el '+human(g.last):'Esperando la primera consulta')+' · '+g.pending+' cambios pendientes')+
      bar(form(google+'sync',v.actor,button('Sincronizar ahora'))+localLink(g.url,'Abrir en Google ↗'))+
      '<details><summary>Administrar vínculo</summary>'+connect+
      form(google+'disconnect',v.actor,check('confirm','Dejar de consultar los bloqueos de Google y conservar los eventos ya enviados',false,true)+
      button('Desvincular Google','secondary'),'ag-form')+'</details>':connect),'ag-small');
}
function settings(v){
  const {actor,list,filter}=v,r=list.find(x=>x.id===filter),h=r?JSON.parse(r.hours):null;
  const schedule=[1,2,3,4,5,6,0].map(i=>input('day'+i,days[i],'text','placeholder="Cerrado" maxlength="90"',
    Array.isArray(h)?h[i].map(([a,b])=>minute(a)+'-'+minute(b)).join(', '):'')).join('');
  const tabs=localLink(path('settings',v.date),'+ Nuevo recurso','ag-link'+(!r?' is-current':''))+
    list.map(a=>localLink(path('settings',v.date,a.id),a.name,'ag-link'+(r===a?' is-current':''))).join('');
  const body=hidden('id',r?.id||'')+hidden('revision',r?.revision||'')+
    input('name','Nombre del recurso','text','required minlength="2" maxlength="64" placeholder="Ej. Cancha 1, salón o terapia"',r?.name||'')+
    select('kind','Qué se reserva',types,r?.kind||'slot')+
    select('mode','Confirmación',modes,r?.mode||'manual')+
    num('capacity','Capacidad simultánea',r?.capacity??1,1,100000)+
    num('notice','Anticipación mínima en minutos',r?.notice??0,0,525600)+num('horizon','Días de anticipación máxima',r?.horizon??60,1,365)+
    '<div class="ag-full"><h3>Turnos y cupos por persona</h3>'+help('Deja en blanco los días cerrados. Ejemplo de dos franjas en un día, 09:00-12:00, 14:00-18:00. Los turnos deben terminar antes del cierre. Para estancias se ignoran estos campos.')+'</div>'+
    num('duration','Duración en minutos',r&&r.kind!=='night'?r.duration:60,5,1440)+num('step','Inicios cada cuántos minutos',r&&r.kind!=='night'?r.step:30,5,1440)+schedule+
    '<div class="ag-full"><h3>Solo para estancias</h3>'+help('Se admiten llegadas todos los días. Bloquea los períodos fuera de servicio desde la Agenda.')+'</div>'+
    time('arrival','Ingreso',minute(h?.arrival??900))+time('departure','Salida',minute(h?.departure??660))+
    button('Guardar recurso');
  return '<div class="ag-layout">'+panel('Mis recursos','<nav class="ag-stack">'+tabs+'</nav>'+help('Crea uno por profesional, sucursal, servicio o espacio. Los recursos son independientes. Para compartir aforo utiliza un solo recurso.')+
    help('Un turno o estancia consume una unidad. Los grupos descuentan el número de personas. Las solicitudes pendientes también ocupan cupo.')+
    help('Las opciones de WhatsApp requieren Lúmina IA conectada y con respuestas activas.'))+
    panel(r?'Editar '+r.name:'Crear un recurso',form(base+'/resource',actor,body,'ag-form ag-pair'))+'</div>';
}
function fields(r,date,b){
  return when('date',r.kind==='night'?'Llegada':'Fecha',date)+(r.kind==='night'?num('nights','Noches',b?.nights||1,1,90):
    time('time','Hora de inicio',b?timeAt(b.start_at):''))+
    (r.kind==='party'?num('units','Personas',b?.units||1,1,r.capacity):'');
}
function create(v){
  const {actor,date,filter,list}=v,r=list.find(x=>x.id===filter)||list[0];
  const tabs=list.map(x=>localLink(path('new',date,x.id),x.name,'ag-link'+(r===x?' is-current':''))).join('');
  if(!r)return note('Configura un recurso antes de registrar una reserva.');
  const resource=hidden('resource',r.id);
  const hints=help(types.find(x=>x[0]===r.kind)[1]+' · capacidad '+r.capacity+' · '+modes.find(x=>x[0]===r.mode)[1]);
  const hours=JSON.parse(r.hours);
  return bar(tabs)+'<div class="ag-columns">'+panel('Reservar · '+r.name,hints+help(r.kind==='night'?
    'Ingreso '+minute(hours.arrival)+' · salida '+minute(hours.departure):humanDate(date)+' · '+
    (hours[dow(date)].map(([a,b])=>minute(a)+'–'+minute(b)).join(' / ')||'Cerrado')+' · '+r.duration+' min, cada '+r.step+' min')+
    (r.mode==='closed'?note('El recurso está cerrado.'):form(base+'/create',actor,resource+fields(r,date)+input('name','Cliente','text','required maxlength="100"')+
     input('contact','Contacto opcional','text','maxlength="80"')+button('Confirmar reserva'),'ag-form')))+
    panel('Bloquear un período',help('Impide nuevas reservas en '+r.name+' por vacaciones, feriados o mantenimiento. No reemplaza reservas existentes.')+
     form(base+'/block',actor,resource+input('name','Motivo interno','text','required maxlength="100"')+when('date','Desde',date)+time('time','Hora inicial','00:00')+
       when('until','Hasta',plus(date,1))+time('end','Hora final','00:00')+button('Bloquear horario','secondary'),'ag-form'))+'</div>';
}
function item(v,b){
  const r=v.list.find(a=>a.id===b.resource_id),block=b.source==='block';
  const status=b.status==='cancelled'?'Cancelada':b.status==='pending'?'Por confirmar':block?'Bloqueado':'Confirmada';
  const ids=hidden('booking',b.id)+hidden('revision',b.revision);
  let actions='';
  if(v.edit&&b.end_at>v.now&&b.status!=='cancelled'){
    if(b.status==='pending'&&b.start_at>v.now)actions+=form(base+'/approve',v.actor,ids+button('Aprobar reserva'));
    if(!block)actions+='<details><summary>Cambiar horario</summary>'+form(base+'/move',v.actor,ids+fields(r,dateAt(b.start_at),b)+button('Guardar y confirmar'),'ag-form ag-pair')+'</details>';
    actions+='<details><summary>'+(block?'Retirar bloqueo':'Cancelar reserva')+'</summary>'+
      form(base+'/cancel',v.actor,ids+check('confirm','Confirmo que quiero liberar este horario',false,true)+button('Liberar horario','secondary'),'ag-form')+'</details>';
  }
  const diff=dateAt(b.start_at)!==dateAt(b.end_at);
  const text=(v.tab!=='day'||diff?human(b.start_at):timeAt(b.start_at))+' – '+(diff?human(b.end_at):timeAt(b.end_at));
  const peer=b.peer?localLink('/assistant/threads/'+b.thread_id,'WhatsApp · '+b.peer):esc(b.contact);
  return '<article class="ag-item '+b.status+'"><div class="ag-head"><strong>'+esc(text)+'</strong><span>'+status+'</span></div>'+
    '<h3>'+esc(b.name)+'</h3>'+help(r.name+' · #'+b.code+(r.kind==='party'?' · '+b.units+' personas':''))+
    (peer?'<p>'+peer+'</p>':'')+(actions?'<div class="ag-actions">'+actions+'</div>':'')+'</article>';
}
function calendar(v){
  const {date,filter,tab,list,offset,rows}=v;
  const jumpDay=(d,title)=>localLink(path('day',d,filter),title,'ag-link');
  const week=bar(jumpDay(plus(date,-7),'← 7 días')+jumpDay(dateAt(),'Hoy')+jumpDay(plus(date,7),'7 días →'))+
    '<nav class="ag-week" aria-label="Semana">'+v.dates.map(x=>'<a href="'+esc(path('day',x.date,filter))+'" '+
    (x.date===date&&tab==='day'?'aria-current="date"':'')+'><span>'+days[dow(x.date)].slice(0,3)+'</span><b>'+x.date.slice(-2)+'</b><small>'+ (x.n||'·')+'</small></a>').join('')+'</nav>'+
    '<form method="get" action="/bookings" class="ag-form">'+hidden('tab',tab)+when('date','Fecha',date)+
    select('resource','Recurso',[['','Todos'],...list.map(a=>[a.id,a.name])],filter)+button('Aplicar filtro','secondary')+'</form>';
  const title=tab==='pending'?'Por confirmar':tab==='next'?'Próximas reservas':humanDate(date);
  const busy=tab==='day'?v.busy.map(a=>note('Google Calendar · ocupado desde '+human(a.start_at)+' hasta '+human(a.end_at))).join(''):'';
  const nav=bar((offset?localLink(path(tab,date,filter,offset/25-1),'← Anterior'):'')+(rows.length>25?localLink(path(tab,date,filter,offset/25+1),'Siguiente →'):''));
  return '<div class="ag-layout">'+panel('Semana',week)+panel(title,busy+(rows.length?rows.slice(0,25).map(b=>item(v,b)).join('')+nav:
     help(tab==='pending'?'No hay solicitudes por confirmar.':'Sin reservas para esta selección.'))+(v.edit?jump('new','+ Registrar o bloquear',v):''))+'</div>';
}
export function agendaPage(v){
  const owner=v.actor.kind==='OWNER';
  const tabs=jump('day','Por día',v)+jump('next','Próximas',v)+jump('pending','Por confirmar · '+v.count,v)+
    (v.edit&&v.list.length?jump('new','+ Nueva reserva',v):'')+(owner?jump('settings','Recursos y horarios',v,'')+jump('google','Google Calendar',v):'');
  const g=v.google;
  const alerts=(Object.hasOwn(dictionary,v.saved)?note(dictionary[v.saved]):'')+
    (g.connected&&g.error?note(g.error):'')+(g.connected&&g.busy?note(g.busy+' reservas o bloqueos coinciden con eventos de Google. Revisa los horarios.'):'');
  const info='Ecuador continental · '+(v.wa?'Lúmina IA activa':'Respuestas de WhatsApp inactivas')+(g.connected?(v.now-g.last>300?' · Google pendiente':' · Google al día'):'');
  const content=v.tab==='settings'?settings(v):v.tab==='google'?googleSettings(v):!v.list.length?
    panel('Abre tu primera agenda',help('Configura qué pueden reservar tus clientes, los horarios y la capacidad. Elige cómo confirmar por WhatsApp.')+
      (owner?localLink(base+'?tab=settings','Crear recurso','ag-main'):help('El dueño debe configurar al menos un recurso.'))):
    v.tab==='new'&&v.edit?create(v):calendar(v);
  return page('Agenda',help(info)+'<nav class="ag-tabs" aria-label="Agenda">'+tabs+'</nav>'+alerts+content);
}

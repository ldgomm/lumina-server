import {esc,form,input,hidden,button,localLink,options} from './components.mjs';
import {icon} from './icons.mjs';
import {days,minute} from '../../agenda/bookings.mjs';

const kinds=[['slot','Por cita'],['party','Por persona'],['night','Por noche']];
const modes=[
  ['auto','Automática por WhatsApp'],
  ['review','Con mi aprobación'],
  ['manual','Solo mi equipo'],
  ['closed','En pausa']
];
const dayOrder=[1,2,3,4,5,6,0];
const number=(field,label,value,min,max)=>input(field,label,'number',`${field==='duration'?'':'required '}inputmode="numeric" min="${min}" max="${max}"`,value);
const radio=(key,value,current)=>`<input type="radio" name="${key}" value="${value}" ${current===value?'checked':''} required>`;
const stage=(title,html)=>`<section class="ag-panel bs-stage"><h2>${title}</h2>${html}</section>`;
const names={party:'Reservas',slot:'Citas',night:'Estancias'};
const capacity={party:'Personas a la vez',slot:'Citas a la vez',night:'Habitaciones o unidades'};
const quick=(value,label)=>`<button type="button" data-days="${value}">${label}</button>`;
function hoursTemplate(){
  return `<template id="bs-period">
    <fieldset class="bs-period"><legend>Horario</legend>
      <div class="bs-shortcuts">${quick('12345','Lun a vie')}${quick('60','Fin de semana')}${quick('1234560','Todos los días')}</div>
      <div class="bs-days">${dayOrder.map(i=>`<label><input type="checkbox" value="${i}" aria-label="${days[i]}"><span>${days[i].slice(0,3)}</span></label>`).join('')}</div>
      <div class="bs-two"><label>Desde<input type="time" required data-from></label><label>Hasta<input type="time" required data-to></label></div>
      <p class="bs-guidance" role="status" data-guidance></p>
      <div class="bs-tools">
        <button type="button" class="bs-plain" data-split hidden>+ Turno para estos días</button>
        <button type="button" class="bs-plain" data-remove>Quitar horario</button>
      </div>
    </fieldset>
  </template>`;
}
// A service change is still a regular, authorized GET. The control itself never submits an edit.
export function serviceNav(list,current,url,add=false){
  if(!list.length||(!add&&list.length===1))return '';
  const names=list.map(a=>'<a class="ag-link'+(a===current?' is-current" aria-current="page"':'"')+
    ' href="'+esc(url(a))+'">'+esc(a.name)+'</a>').join('');
  const button=add?localLink('/bookings?tab=settings&new=1','+ Otro servicio','ag-link'+(!current?' is-current':'')):'';
  const picker=list.length>1?'<details class="ag-resources"><summary><span><small>Servicio</small>'+
    esc(current?.name||'Otro servicio')+'</span>'+icon('chevron')+'</summary><div class="ag-options">'+names+'</div></details>':names;
  return '<nav class="ag-services" aria-label="Servicios de este negocio">'+picker+button+'</nav>';
}
export function settings(v){
  const {actor,list,filter,google:g}=v;
  const r=list.find(x=>x.id===filter),h=r?JSON.parse(r.hours):null;
  const draft=v.draft||{},stale=r&&v.issue&&String(r.revision)!==draft.revision;
  const read=(key,fallback)=>!stale&&typeof draft[key]==='string'?draft[key].slice(0,96):fallback;
  const kind=kinds.find(([id])=>id===read('kind'))?.[0]||r?.kind||v.kind;
  const mode=modes.find(([id])=>id===read('mode'))?.[0]||r?.mode||(v.wa?'auto':'manual');
  const error=v.issue?'<div class="ag-note bs-failed" role="alert"><strong>No se guardaron los cambios</strong><p>'+esc(v.issue)+'</p>'+
    (stale?'<p>Se muestra el horario guardado más reciente. Revísalo antes de editar.</p>':'')+'</div>':'';
  const tabs=serviceNav(list,r,a=>'/bookings?tab=settings&resource='+a.id,true);
  const guide=`<button type="button" class="bs-guide" data-guide hidden>
    <span><small data-step></small><b data-action></b></span>${icon('chevron')}</button>`;
  const first=stage('¿Cómo recibes reservas?',`
    ${input('name','Nombre del servicio','text','required maxlength="64" minlength="2" autocomplete="off"',read('name',r?.name??names[kind]))}
    <div class="bs-kinds" role="radiogroup" aria-label="Tipo de reserva">${kinds.map(([k,title])=>`
      <label>${radio('kind',k,kind)}<span>${title}</span></label>`).join('')}</div>
    <div class="bs-two">${number('capacity',capacity[kind],read('capacity',r?.capacity??''),1,100000)}
      <div data-timed>${number('duration','Duración (min)',read('duration',Array.isArray(h)?r.duration:''),5,1440)}</div></div>
    <p class="ag-detail" data-capacity>Indica cuántas reservas puedes atender al mismo tiempo.</p>
    <noscript>Completa la duración y los horarios para citas o personas. Para estancias basta con la capacidad y las horas de ingreso y salida.</noscript>
    <div class="bs-two" data-night>${input('arrival','Ingreso','time','required',read('arrival',minute(h?.arrival??900)))}${input('departure','Salida','time','required',read('departure',minute(h?.departure??660)))}</div>`);
  const daily=dayOrder.map(i=>input('day'+i,days[i],'text','placeholder="Cerrado" maxlength="90"',
    read('day'+i,Array.isArray(h)?h[i].map(([a,b])=>minute(a)+'-'+minute(b)).join(', '):''))).join('');
  const second=stage('Horario',`
    <div data-timed><div data-simple hidden>
      <div data-periods></div>
      <div class="bs-tools">
        <button type="button" class="bs-plain" data-add>+ Añadir otro horario</button>
        <button type="button" class="bs-plain" data-recover hidden>Recuperar horario</button>
      </div>
      <p class="ag-detail">Los días sin marcar quedan cerrados. Para terminar a medianoche, elige 00:00 como hora de cierre.</p>
      ${hoursTemplate()}</div>
      <details data-raw${v.issue||r?' open':''}><summary>Escribir horarios por día</summary><p>Deja en blanco los días de cierre. Puedes indicar dos turnos, por ejemplo 09:00-12:00, 14:00-18:00.</p>${daily}</details>
    </div><p data-night>Las estancias admiten llegadas todos los días. Bloquea fechas desde Agenda.</p>
    <div class="bs-spacing" data-timed>${number('step','Iniciar cada (min)',read('step',Array.isArray(h)?r.step:30),5,1440)}
      <p data-interval>El intervalo separa las horas de inicio. La duración indica cuánto tiempo se ocupa cada cupo.</p></div>
    <details${v.issue?' open':''}><summary>Anticipación y aviso mínimo</summary>
    <div class="bs-two">
      ${number('notice','Aviso mínimo (min)',read('notice',r?.notice??0),0,525600)}${number('horizon','Anticipación máxima (días)',read('horizon',r?.horizon??60),1,365)}
    </div></details>`);
  const third=stage('Confirmación',`
      <label><span class="bs-sr">Modo de confirmación</span><select name="mode">${options(modes,mode)}</select></label>
      <div class="bs-summary" data-line="${v.wa?'active':'paused'}" aria-live="polite" hidden><strong>Así quedará tu agenda</strong><p data-preview></p><p data-export-rule data-google="${g.connected?'on':'off'}"></p></div>
      <button type="button" class="bs-plain" data-complete hidden></button>
      <details class="bs-week" data-week hidden>
        <summary>Revisar mi semana</summary>
        <strong data-rule></strong><ul data-slots></ul>
        <small>Esta vista muestra las reglas que vas a guardar. Consulta la disponibilidad guardada para ver los cupos libres después de descontar reservas y bloqueos.</small>
      </details>
      <details class="bs-sample" data-load-sample hidden>
        <summary>¿Cómo se ocupan los cupos?</summary>
        <small>Ejemplo sin reservas previas. Cambiarlo no guarda horarios ni ocupa cupos.</small>
        <p data-scene></p>
        <div class="bs-choice" role="group" aria-label="Cupos ocupados en el ejemplo"></div>
        <div class="bs-free" role="status" aria-atomic="true">
          <strong data-balance></strong><progress aria-label="Cupos libres en el ejemplo"></progress>
          <p data-next-free></p>
        </div>
      </details>
      <div class="bs-state">${icon('chat')}${v.wa?'WhatsApp activo':localLink('/assistant','Activar respuestas en Lúmina IA')}</div>
      <div class="bs-state">${icon('googleCalendar')}${!g.connected?localLink('/bookings?tab=google','Vincular Google Calendar (opcional)'):g.error||g.busy||!g.last||v.now-g.last>300?
        localLink('/bookings?tab=google','Revisar sincronización de Google'):g.pending?localLink('/bookings?tab=google','Envíos pendientes · '+g.pending):'Google Calendar al día'}</div>
      <p role="alert" class="ag-note" data-error hidden></p>
      ${button('Guardar configuración','bs-save')}
      <small>Se aplica a las próximas solicitudes de este negocio.</small>
      ${r?localLink('/bookings?tab=availability&resource='+r.id,'Ver disponibilidad guardada'):''}
      ${v.canTest&&['auto','review'].includes(r?.mode)?localLink('/assistant/booking-test?resource='+r.id,'Simular con el horario guardado'):''}`);
  const body=hidden('id',r?.id||'')+hidden('revision',r?.revision||'')+
    `<div class="bs-main">${guide}${first}${second}</div><div class="bs-side">${third}</div>`;
  return tabs+error+form('/bookings/resource',actor,body,'bs-form','booking-settings');
}

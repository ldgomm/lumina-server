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
const number=(field,label,value,min,max)=>input(field,label,'number',`required inputmode="numeric" min="${min}" max="${max}"`,value);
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
      <button type="button" class="bs-plain" data-remove>Quitar horario</button>
    </fieldset>
  </template>`;
}
export function settings(v){
  const {actor,list,filter,google:g}=v;
  const r=list.find(x=>x.id===filter),h=r?JSON.parse(r.hours):null;
  const kind=r?.kind||v.kind,mode=r?.mode||(v.wa?'auto':'manual');
  const tabs=list.length?`<nav class="ag-bar" aria-label="Servicios de este negocio">${list.map(a=>localLink('/bookings?tab=settings&resource='+a.id,a.name,'ag-link'+(a===r?' is-current':''))).join('')}
    ${localLink('/bookings?tab=settings&new=1','+ Otro servicio','ag-link'+(!r?' is-current':''))}</nav>`:'';
  const first=stage('¿Cómo recibes reservas?',`
    <div class="bs-kinds" role="radiogroup" aria-label="Tipo de reserva">${kinds.map(([k,title])=>`
      <label>${radio('kind',k,kind)}<span>${title}</span></label>`).join('')}</div>
    <div class="bs-two">${number('capacity',capacity[kind],r?.capacity??'',1,100000)}
      <div data-timed>${number('duration','Duración (min)',Array.isArray(h)?r.duration:'',5,1440)}</div></div>
    <p class="ag-detail" data-capacity>Indica cuántas reservas puedes atender al mismo tiempo.</p>
    <div class="bs-two" data-night>${input('arrival','Ingreso','time','required',minute(h?.arrival??900))}${input('departure','Salida','time','required',minute(h?.departure??660))}</div>`);
  const daily=dayOrder.map(i=>input('day'+i,days[i],'text','placeholder="Cerrado" maxlength="90"',
    Array.isArray(h)?h[i].map(([a,b])=>minute(a)+'-'+minute(b)).join(', '):'')).join('');
  const second=stage('Horario',`
    <div data-timed><div data-simple hidden>
      <div data-periods></div>
      <button type="button" class="bs-plain" data-add>+ Añadir otro horario</button>
      <p class="ag-detail">Los días sin marcar quedan cerrados. Para terminar a medianoche, elige 00:00 como hora de cierre.</p>
      ${hoursTemplate()}</div>
      <div data-raw><p>Deja los días cerrados en blanco. Puedes escribir dos franjas, por ejemplo 09:00-12:00, 14:00-18:00.</p>${daily}</div>
    </div><p data-night>Las estancias admiten llegadas todos los días. Bloquea fechas desde Agenda.</p>
    <details${list.length&&!r?' open':''}><summary>Más ajustes</summary>
    ${input('name','Nombre del servicio','text','required maxlength="64" minlength="2"',r?.name??names[kind])}
    <div class="bs-two">
      <div data-timed>${number('step','Iniciar cada (min)',Array.isArray(h)?r.step:30,5,1440)}</div>
      ${number('notice','Aviso mínimo (min)',r?.notice??0,0,525600)}${number('horizon','Anticipación máxima (días)',r?.horizon??60,1,365)}
    </div></details>`);
  const third=stage('Confirmación',`
      <label><span class="bs-sr">Modo de confirmación</span><select name="mode">${options(modes,mode)}</select></label>
      <div class="bs-summary" aria-live="polite" hidden><strong>Así quedará tu agenda</strong><p data-preview></p></div>
      <div class="bs-state">${icon('chat')}${v.wa?'WhatsApp activo':localLink('/assistant','Activar respuestas en Lúmina IA')}</div>
      <div class="bs-state">${icon('googleCalendar')}${!g.connected?localLink('/bookings?tab=google','Vincular Google Calendar (opcional)'):g.error||g.busy||!g.last||v.now-g.last>300?
        localLink('/bookings?tab=google','Revisar sincronización de Google'):g.pending?localLink('/bookings?tab=google','Envíos pendientes · '+g.pending):'Google Calendar al día'}</div>
      <p role="alert" class="ag-note" data-error hidden></p>
      ${button('Guardar configuración','bs-save')}
      <small>Se aplica a las próximas solicitudes de este negocio.</small>
      ${r?localLink('/bookings?tab=availability&resource='+r.id,'Ver disponibilidad guardada'):''}`);
  const body=hidden('id',r?.id||'')+hidden('revision',r?.revision||'')+
    `<div class="bs-main">${first}${second}</div><div class="bs-side">${third}</div>`;
  return tabs+form('/bookings/resource',actor,body,'bs-form','booking-settings')+'<script defer src="/assets/booking-settings.js"></script>';
}

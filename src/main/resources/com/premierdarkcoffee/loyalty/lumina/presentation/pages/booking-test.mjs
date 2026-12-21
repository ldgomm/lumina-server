import {esc,card,localLink,input,select,hidden,button} from './components.mjs';
import {icon} from './icons.mjs';
import {human,dateAt,timeAt} from '../../agenda/bookings.mjs';

const base='/assistant/booking-test';
const agenda='/bookings?tab=';
const modes={auto:'Automática',review:'Con mi aprobación',manual:'Solo el equipo',closed:'En pausa'};
const go=(label,url)=>localLink(url,label,'btn secondary');
const reload=(content,place='')=>'<form method="get" action="'+base+place+'">'+content+'</form>';

function controls(v){
  const {r,list}=v;
  const selectService=list.length>1?reload(select('resource','Servicio',list.map(s=>[s.id,s.name]),r.id)+button('Cambiar servicio','secondary')):'';
  const edit=go('Horarios y cupos',agenda+'settings&resource='+r.id);
  if(!v.slots)return card(r.name,selectService+'<p>'+(r.mode==='closed'?'Este servicio está en pausa.':
    'Solo tu equipo registra estas reservas. Para recibirlas por WhatsApp, elige Automática o Con mi aprobación.')+'</p>'+edit,modes[r.mode]);
  const amount=r.kind==='party'?input('units','Personas','number','required min="1" max="'+Math.min(99999,r.capacity)+'" inputmode="numeric"',v.units):
    r.kind==='night'?input('nights','Noches','number','required min="1" max="90" inputmode="numeric"',v.nights):'';
  const days=input('date','Buscar desde','date','required min="'+v.today+'" max="'+v.last+'"',v.date);
  const fields=reload(hidden('resource',r.id)+'<div class="rt-fields">'+days+amount+'</div>'+
    button('Actualizar ejemplo'),'#example');
  const group=r.kind==='party'?' · '+v.units+(v.units===1?' persona':' personas'):
    r.kind==='night'?' · '+v.nights+(v.nights===1?' noche':' noches'):'';
  const options='<details class="rt-settings"'+(!v.slot?' open':'')+'><summary>'+icon('controls')+
    '<span>Cambiar ejemplo</span>'+icon('chevron')+'</summary>'+selectService+fields+edit+'</details>';
  return card(r.name,options,modes[r.mode]+group);
}

function outcome({example,google:g},ready){
  if(!example)return '';
  const pending=example.outcome==='pending';
  const next=example.ambiguous?'El mensaje necesita aclaración. Revisa el nombre y las opciones del servicio.':
    pending?'Tu equipo recibiría una solicitud por aprobar. El cupo quedaría apartado hasta la revisión.':
    'Con el cupo disponible, la reserva quedaría confirmada en Agenda.';
  const google=!g.connected?'Vincula Google Calendar si quieres recibir un evento por cada reserva confirmada.':
    g.error||g.busy?'Revisa la sincronización con Google Calendar.':pending?'Google recibiría el evento cuando tu equipo apruebe la reserva.':
    'Lúmina enviaría el evento al calendario del negocio en Google.';
  return '<section class="rt-next card"><h2>En una conversación real</h2>'+
    (!ready?localLink('/assistant#whatsapp-line','Primero activa las respuestas de WhatsApp.'):'')+
    '<p>'+next+'</p>'+(example.ambiguous?'':localLink(agenda+'google',google))+'</section>';
}

function result(v){
  const {r,slots,slot,example}=v;
  const warning=v.changed?'El ejemplo anterior ya no aparece entre las próximas opciones.':
    v.moved?'La fecha anterior ya pasó. Buscamos desde hoy.':'';
  const notice=warning?'<p role="status" class="rt-info">'+warning+'</p>':'';
  if(v.stale)return card('Falta actualizar Google Calendar','<p>Las confirmaciones esperan a que se actualicen los bloqueos del calendario.</p>'+
    go('Revisar sincronización',agenda+'google'));
  if(!slot)return card('Prueba con otra fecha',notice+'<p>No encontramos una opción en la búsqueda de próximos horarios. Revisa el plazo de anticipación, el cupo o los bloqueos.</p>'+
    go('Consultar disponibilidad',agenda+'availability&resource='+r.id+'&date='+v.date+'&units='+v.units+'&nights='+v.nights));
  const times=slots.map(s=>{
    const url=base+'?'+new URLSearchParams({resource:r.id,date:v.date,units:v.units,nights:v.nights,slot:s.start_at})+'#example';
    const date=dateAt(s.start_at).slice(5).split('-').reverse().join('/');
    return '<a href="'+esc(url)+'"'+(slot===s?' aria-current="true"':'')+'><span>'+date+'</span><b>'+timeAt(s.start_at)+'</b></a>';
  }).join('');
  const choice='<nav class="rt-times" aria-label="Horarios de ejemplo">'+times+'</nav>';
  const chat=example.turns.map(({body,answer})=>'<div class="rt-turn"><p><small>Cliente de ejemplo</small>'+esc(body)+
    '</p><p><small>Lúmina IA</small>'+esc(answer)+'</p></div>').join('');
  return card('Conversación de prueba',notice+choice+chat,human(slot.start_at)+' · Ecuador continental');
}

export function bookingTestPage(v,ready){
  const intro='<div class="rt-intro">'+icon('chat')+'<span><strong>Simulación de WhatsApp</strong>'+
    'Prueba tus horarios sin enviar mensajes, ocupar cupos ni crear eventos.</span></div>';
  let content;
  if(!v.r)content=card('Primero define tu disponibilidad','<p>Elige qué aceptas y en qué horarios. Después podrás ensayar con el primer cupo disponible.</p>'+
    go('Definir horarios y cupos',agenda+'settings'));
  else content='<div class="rt-grid">'+controls(v)+
    (v.slots?'<div id="example" tabindex="-1">'+result(v)+'</div>':'')+outcome(v,ready)+'</div>';
  return {title:'Simular reserva',omitCourtesy:true,sectionAssets:'<link rel="stylesheet" href="/assets/booking-test.css">',
    body:'<div class="rt-workspace">'+localLink('/assistant#reservas','← Lúmina IA')+intro+content+'</div>'};
}

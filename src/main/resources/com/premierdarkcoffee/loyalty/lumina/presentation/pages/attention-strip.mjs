import { timeAt } from '../../agenda/bookings.mjs';
import { esc,localLink } from './components.mjs';
import { icon } from './icons.mjs';

export function attentionStrip(data,{home=false}={}){
  if(!data)return '';
  const {phone,web,agenda,owner}=data;
  function tile(kind,mark,title,base,filter,n,label,rest){
    const href=n?base+filter:base;
    return '<a data-queue="'+kind+'" href="'+esc(href)+'"'+(n?' data-pending="true"':'')+'>'+
      '<span class="today-glyph">'+icon(mark)+'</span><strong>'+title+'</strong>'+
      (n?'<b>'+n+'</b>':icon('chevron'))+'<small>'+(n?label:rest)+'</small></a>';
  }
  const items=[
    phone===null?'':tile('whatsapp','chat','WhatsApp','/assistant/threads','?status=team',phone,'Con el equipo','Ver chats'),
    web===null?'':tile('web','web','Chat web','/assistant/web','?status=team',web,'Con el equipo','Ver chats'),
    agenda?tile('agenda','calendar','Agenda','/bookings','?tab=pending',agenda.pending,'Por confirmar',
      agenda.today?(agenda.today===1?'1 reserva hoy':agenda.today+' reservas hoy'):'Ver el día'):
      owner?tile('settings','calendar','Agenda','/bookings?tab=settings','',0,'','Definir cupos'):''
  ].filter(Boolean);
  const headline=home?'<div class="today-head"><h2>Atención del negocio</h2>'+
    (phone!==null||web!==null?localLink('/assistant','Lúmina IA →'):'')+'</div>':'';
  const next=agenda?.next?'<a class="today-next" href="/bookings?tab=next&amp;only=confirmed#upcoming">'+icon('clock')+
    '<span>Próxima reserva</span><strong>Hoy · <time datetime="'+esc(data.date)+'T'+timeAt(agenda.next)+'-05:00">'+timeAt(agenda.next)+'</time></strong>'+icon('chevron')+'</a>':'';
  return '<section class="today-strip" aria-label="Atención del negocio">'+headline+
    '<nav aria-label="Conversaciones y reservas">'+items.join('')+'</nav>'+next+'</section>';
}

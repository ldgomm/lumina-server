import {attachFacts} from '../assistant/guided.mjs';
import {continuing,justHello,resetTopic} from '../assistant/context.mjs';
import { wantsOverview } from '../assistant/overview.mjs';
import {customerCopy} from '../assistant/customer-copy.mjs';
import {dialogue,priorFacts,bookingOffer} from './dialogue.mjs';
import { exploring, informationRequest, inquiry, isArithmetic, isGreeting, sensitive, words } from '../assistant/catalog.mjs';
import { offers, offerChoice, pendingOffer } from '../assistant/offers.mjs';
import { privateMedia } from '../assistant/media-provider.mjs';
import { Problem } from '../shared/domain.mjs';
import { subjectCommand, subjectTurn, dropPart, unansweredAddition } from './subject.mjs';
import { lookupKinds, showBookings } from './lookup.mjs';
import { updateDetail, availableResources, byId, change, checkSlot, clock, dateAt, day, days, describe, dow,
  human, humanDate, midnight, minute, minutes, nextSlots, pad, plus, resource, SlotConflict, timeAt } from './bookings.mjs';

const fold=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').trim();
const tidy=s=>fold(s).replace(/[¿?¡!.,;:]+$/g,'').replace(/\s+/g,' ').trim();
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const week=days.map(fold);
const cancel=/\b(?:cancelar|anular|cancela|anula|eliminar)\b/;
const move=/\b(?:cambiar|mover|reagendar|reprogramar|reagenda|reprograma|modificar|posponer)\b/;
const noteOnly=/^(?:asunto|motivo|detalle|nota|motivo o detalle)$/;
const remindMe=/\b(?:ya (?:te )?(?:lo )?(?:dije|explique|escribi)|(?:lee|revisa|mira) (?:el )?(?:chat|historial|hisotrial)|no mismo)\b/;
const book=/\b(?:reserva(?:r|s|cion|ciones|me)?|agendar(?:me)?|agenda(?:me)?|citas?|turno|apartar|separar|reservame|habitacion(?:es)?|hospedaje|mesa para|quiero (?:una )?mesa|hay (?:mesa|cupo|lugar|horas?)|disponibilidad|horas? libres?)\b/;
const positive=/^(?:si|si por favor|si confirmo|confirmo|confirmar|confirmar reserva|acepto|ok|de acuerdo)(?: con recordatorio)?$/;
const namePattern=/^(?=.{2,80}$)[\p{L}][\p{L}\p{M}'’.-]*(?: [\p{L}][\p{L}\p{M}'’.-]*){0,6}$/u;
const numberWords={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12};
const quantity=v=>numberWords[v]||Number(v);
const num='(\\d{1,5}|'+Object.keys(numberWords).join('|')+')';
function asDate(y,m,d){
  const v=y+'-'+pad(m)+'-'+pad(d);
  try{midnight(v);return v;}catch{return 'invalid';}
}
function parseDate(s,today){
  let m=s.match(/\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/);
  if(m)return asDate(+m[1],+m[2],+m[3]);
  m=s.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if(!m) {
    const n=s.match(new RegExp('\\b(\\d{1,2}) (?:de )?('+months.join('|')+')(?: (?:de )?(20\\d\\d))?\\b'));
    if(n)m=[0,n[1],months.indexOf(n[2])+1,n[3]];
  }
  if(m){
    const year=m[3]?Number(m[3])+(m[3].length===2?2000:0):Number(today.slice(0,4));
    const d=asDate(year,+m[2],+m[1]);
    return !m[3]&&d<today?asDate(year+1,+m[2],+m[1]):d;
  }
  if(/\bpasado manana\b/.test(s))return plus(today,2);
  if(/\bhoy\b/.test(s))return today;
  const i=week.findIndex(w=>new RegExp('\\b'+w+'\\b').test(s));
  if(i>=0)return plus(today,(i+7-dow(today))%7||(/\b(?:proximo|siguiente)\b/.test(s)?7:0));
  if(/\bmanana\b/.test(s.replace(/(?:de|por) la manana/g,'')))return plus(today,1);
}
function parseTime(s,waiting,r,date){
  const t=s.replace(/\b(?:20\d\d-)?\d{1,2}[-/]\d{1,2}(?:\/\d{2,4})?\b/g,'');
  const m=t.match(/\b([0-2]?\d)[:h](\d\d)\s*((?:a|p)\.? ?m\.?|de la (?:manana|tarde|noche))?/) ||
    t.match(/\b([0-2]?\d)()\s*((?:a|p)\.? ?m\b|de la (?:manana|tarde|noche))/) ||
    t.match(/\b(?:a (?:la|las)|hora)[: ]+(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b()(?: (de la (?:manana|tarde|noche)))?/) ||
    (waiting&&t.trim().match(/^(\d{1,2})$/));
  if(!m)return;
  let h=quantity(m[1]),min=+(m[2]||0);
  if(min>=60||h>=24||m[3]&&(h<1||h>12))return 'invalid';
  if(m[3])h=h%12+(/p|tarde|noche/.test(m[3])?12:0);
  else if(!m[2]&&h>=1&&h<12) {
    const spans=JSON.parse(r.hours)[dow(date||dateAt())];
    const fits=k=>spans.some(([a,b])=>a<=k*60&&k*60+r.duration<=b);
    if(fits(h)&&fits(h+12))return 'ambiguous';
    if(!fits(h)&&fits(h+12))h+=12;
  }
  return minute(h*60+min);
}

function parseName(raw,waiting){
  if(waiting&&/^(?:de nuevo|otra vez|cuantas veces|ya te|te dije|te repito|ya lo|como te dije|te lo dije)\b/.test(tidy(raw))){
    const reply=raw.match(/(?:[,;:]\s*|(?:ya te dije|te repito|me llamo|mi nombre es)\s+)([^,;:]+)$/iu);
    if(!reply)return;
    raw=reply[1].trim();
  }
  const prefix=raw.match(/(?:\ba nombre de|\bmi nombre es|\bme llamo|\bsoy|\bnombre *:)\s+(.+)$/iu);
  const name=(prefix?.[1]||(waiting?raw:'')).split(/[,;!?¿\n]|\s+(?:para|somos|hoy|a las?|mañana|el|fecha|hora|por favor|este|con|y somos|[0-9])\b/iu)[0].trim().replace(/\.+$/,'').trim();
  if(namePattern.test(name)&&!book.test(tidy(name))&&!/^(?:hola|buenas|gracias|si|no|alo|como|cuanto|porque|que|donde|quiero|hay|hoy|manana|el|para|ok|a las|somos|lunes|martes|miercoles|jueves|viernes|sabado|domingo|ya|eres|pero|cuantas|te dije|otra vez|de nuevo|yo|oye|perdon|ahora|por favor|no entiendo)\b/.test(tidy(name)))return name;
}
function collect(d,raw,r,now){
  const s=tidy(raw);
  const date=parseDate(s,dateAt(now));
  if(date&&date!=='invalid')d.date=date;
  else if(date==='invalid')delete d.date;
  if(r.kind!=='night'){
    const time=parseTime(s,d.wait==='time',r,d.date);
    if(time==='invalid'||time==='ambiguous')delete d.time;
    else if(time)d.time=time;
  }
  if(r.kind==='party'){
    const m=s.match(new RegExp('\\b'+num+'\\s*(?:personas?|comensales?|pax|adultos?|puestos?)\\b')) ||
      s.match(new RegExp('\\b(?:somos|para|seremos|vamos|iremos) '+num+'\\b(?!\\s*(?:[:/\\-]|de |h\\d|am|pm))')) ||
      (d.wait==='units'&&s.match(new RegExp('^(?:.*\\b(?:te dije|te repito|te mencione|eramos) )?'+num+'(?:$|,| para | a las | hoy| manana)')));
    if(m)d.units=quantity(m[1]);
  }else d.units=1;
  if(r.kind==='night'){
    const m=s.match(new RegExp('\\b'+num+' noches?\\b'))||(d.wait==='nights'&&s.match(new RegExp('^'+num+'(?:$|,| para | hoy| manana)')));
    if(m)d.nights=quantity(m[1]);
  }
  const name=parseName(raw,d.wait==='name');
  if(name&&d.action!=='move')d.name=name;
}
// A direct order may skip the extra confirmation only if every part of it
// has a single meaning. Anything else keeps the interactive review step.
function directRequest(job,d,r,now){
  if(d.action!=='create'||r.mode!=='auto'||!d.name||!d.date||job.received<now-600||
     job.received>now+60||dateAt(job.received)!==dateAt(now)||job.body.length>400||/[?¿]/.test(job.body))return false;
  let s=tidy(job.body).replace(/[,!\s¡]+/g,' ').trim().replace(/ (?:por favor|gracias)$/,'');
  const start=/^(?:(?:hola|buenas|buenos dias|buenas tardes|buenas noches) )?(?:por favor )?(?:(?:quiero|deseo|necesito|quisiera) (?:reservar|agendar|apartar|separar)|reservame|agendame|reserva|agenda) /;
  const end=' a nombre de '+fold(d.name);
  if(!start.test(s)||!s.endsWith(end)||/\b(?:no|ni|si|pero|quizas|tal vez|cuando|luego|o|y|sin|espera|todavia|prueba|ejemplo|cancelar|mejor|cambiar|excepto|puedo|solo)\b/.test(s))return false;
  s=s.slice(0,-end.length).replace(start,'');
  const service={party:/^(?:una |la )?mesa /,slot:/^(?:una? )?(?:cita|turno) /,night:/^(?:una )?habitacion /};
  s=s.replace(service[r.kind],'');
  const quantityPart=new RegExp('\\b(?:(?:para|somos|por) )?'+num+' '+(r.kind==='night'?'noches?':'(?:personas?|comensales?|pax)')+'\\b');
  if(r.kind!=='slot'){
    const q=s.match(quantityPart);
    if(!q||quantity(q[1])!==(r.kind==='night'?d.nights:d.units))return false;
    s=s.replace(quantityPart,' ').replace(/\s+/g,' ').trim();
  }
  if(r.kind!=='night'){
    const when=s.match(/\b(?:a las? )?(?:[0-2]?\d[:h]\d\d(?: ?[ap]m)?|\d{1,2} ?[ap]m)\b/);
    if(!when||parseTime(when[0],false,r,d.date)!==d.time)return false;
    s=s.replace(when[0],' ').replace(/\s+/g,' ').trim();
  }
  s=s.replace(/^(?:para )?(?:(?:el|este) )?/,'');
  const relative=s.match(/^(hoy|manana|pasado manana)(?: (\w+))?$/);
  if(relative)return (!relative[2]||relative[2]===week[dow(d.date)])&&parseDate(relative[1],dateAt(now))===d.date;
  const explicit=new RegExp('^(?:20\\d\\d-\\d\\d-\\d\\d|\\d{1,2}/\\d{1,2}(?:/20\\d\\d)?|\\d{1,2} (?:de )?(?:'+months.join('|')+')(?: (?:de )?20\\d\\d)?)$');
  return (week.includes(s)||explicit.test(s))&&parseDate(s,dateAt(now))===d.date;
}

// Re-sending a request with another WhatsApp ID must not consume capacity
// twice. Search only the current customer's active bookings on this line.
function previousBooking(db,job,d,r,now){
  if(!job.thread_id||d.action!=='create'||!d.name||!d.date)return;
  const at=midnight(d.date)+60*(r.kind==='night'?JSON.parse(r.hours).arrival:minutes(d.time));
  if(at<=now)return;
  return db.all(`SELECT * FROM agenda_bookings WHERE company_id=? AND thread_id=? AND resource_id=?
    AND start_at=? AND status!='cancelled' AND units=? AND nights=?`,
    job.company_id,job.thread_id,r.id,at,d.units,d.nights||1).find(b=>fold(b.name)===fold(d.name));
}

function active(db,job,now){
  if(!job.thread_id)return [];
  return db.all(`SELECT * FROM agenda_bookings WHERE company_id=? AND thread_id=? AND status!='cancelled'
    AND start_at>? ORDER BY start_at LIMIT 12`,job.company_id,job.thread_id,now);
}
const line=(db,b)=>describe(b,resource(db,b.company_id,b.resource_id))+(b.status==='pending'?' · pendiente':' · confirmada');
const prompt='Responde CONFIRMO para continuar o NO para salir.';
const clarify='No alcancé a entender ese mensaje. Conservo los datos de tu reserva. ¿Qué te gustaría cambiar o consultar?';
// Short fragments in a burst are not booking fields. Never filter names,
// numbers, confirmations, or an answer to a question about a product.
const fragment=s=>/^(?:[bcdfghjklmnpqrstvwxyz]{1,7}|([a-z])\1{2,7})$/.test(s);
const category=/^(?:(?:las?|los?|unos?|unas?|mas|otras?|otros?) )?(?:bebidas?|postres?|acompanamientos?|accesorios?|opciones?|extras?|complementos?|algo(?: mas)?)$/;
const editField=[
  [/\b(?:el )?nombre$/, 'name','¿A nombre de quién la dejamos?'],
  [/\b(?:la hora|otra hora|el horario|otro horario)$/, 'time','¿Qué hora prefieres?'],
  [/\b(?:la fecha|otra fecha|el dia|otro dia)$/, 'date','¿Para qué fecha la quieres?'],
  [/\b(?:numero de|cantidad de|las|los) (?:personas|asistentes|comensales)$/, 'units','¿Cuántas personas serán en total?'],
  [/\b(?:numero de|cantidad de|las) noches$/, 'nights','¿Cuántas noches serían en total?']
];
// Free conversation has a read-only intent in the usual AI response. Only
// prose that the local wizard might otherwise consume needs a separate check.
export function lookupContext(db,job,history,now,example){
  const raw=job.body.trim(),s=words(raw);
  if(resetTopic(raw)||justHello(raw)||continuing(history,raw))return;
  if(history.length&&(!job.thread_id?example===null:!db.get('SELECT 1 FROM agenda_drafts WHERE thread_id=? AND expires>?',job.thread_id,now))){
    const context=dialogue(history,raw);
    if(context&&db.get('SELECT 1 FROM agenda_resources WHERE company_id=?',job.company_id))return {context,check:context.check};
  }
  if((!job.thread_id&&example===undefined)||!s||positive.test(s)||offerChoice(history,raw)||isGreeting(raw)||sensitive(s.replace(/\bconfirmar\b/g,''))||privateMedia(raw)||
    noteOnly.test(s)||remindMe.test(s)||/^(?:no|salir|retomar|continuar|volver a la reserva|olvidalo|ya no|otro tema|solo en lumina|sin detalle|reintentar|mis reservas|mis citas|mis turnos)$/.test(s)||
    !db.get('SELECT 1 FROM agenda_resources WHERE company_id=?',job.company_id))return;
  const draft=job.thread_id?db.get("SELECT json_extract(details,'$.wait') wait,json_extract(details,'$.action') action FROM agenda_drafts WHERE thread_id=? AND expires>?",job.thread_id,now):example;
  const cmd=subjectCommand(raw);
  if(cmd&&(draft?.action!=='create'||cmd.mode!=='append'||!cmd.value||cmd.named||cmd.reference||
    category.test(words(cmd.value))||/\d/.test(cmd.value)))return;
  if(draft?.action==='create'&&draft.wait==='confirm'&&/^[a-z]{1,7}$/.test(s)&&!/[¿?]/.test(raw)){
    const burst=s.length<=4&&job.seq&&!/^(hoy|ayer|mas|menu|hora|dia|otra|otro|para|hola|como)$/.test(s)&&
      db.get("SELECT 1 FROM assistant_messages WHERE thread_id=? AND seq<? AND received BETWEEN ? AND ? AND source='CUSTOMER' AND length(body)<=4 ORDER BY seq DESC LIMIT 1 OFFSET 2",
        job.thread_id,job.seq,job.received-6,job.received);
    if(fragment(s)||burst){
      // Generated clarifications vary. Suppress a burst only after the
      // immediately preceding clarification actually left this thread.
      const repeat=job.thread_id&&db.get(`SELECT 1 FROM agenda_drafts d JOIN assistant_messages m
        ON m.thread_id=d.thread_id AND m.seq=json_extract(d.details,'$.fragmentSeq')
        WHERE d.thread_id=? AND m.received>=? AND m.state='SENT' AND m.seq=(
          SELECT max(seq) FROM assistant_messages WHERE thread_id=d.thread_id AND state='SENT' AND source!='TEAM')`,
        job.thread_id,now-90);
      return {skip:!!repeat,fragment:true};
    }
  }
  if(!draft&&!book.test(s))return {ordinary:true};
  if(move.test(s)||cancel.test(s)||/\b(?:quiero|necesito|quisiera|deseo|puedo|podria) (?:hacer (?:una )?reserva|reservar|agendar|apartar|separar|una (?:cita|mesa|habitacion))\b/.test(s)||
     /^(?:reservar|agendar|reservame|agendame|apartar|separar|reserva para|mesa para|cita para)\b/.test(s)||
     /\b(?:a nombre de|me llamo|mi nombre es)\b/.test(s)||exploring(raw)||inquiry(history,raw))return;
  // Before adopting prose as a note, distinguish a choice from a question.
  // Never interpret a new intent as permission to change a booking.
  const prose=['note','confirm'].includes(draft?.wait)&&/\p{L}/u.test(raw)&&!/\b[a-f0-9]{10}\b/i.test(raw);
  if(draft&&!prose&&!book.test(s)&&!informationRequest(raw)&&!/\b(?:cuando|cual|cuantos|que (?:dia|hora|fecha)|olvid\w*|recuerd\w*|anotad\w*|agendad\w*|qued\w*|tengo|tenia|tocaba|resum\w*|const\w*)\b/.test(s))return;
  const question=raw.replace(/#?\b[a-f0-9]{10}\b/gi,'[referencia]').replace(/\S+@\S+|\+?\d[\d .()-]{6,}\d/g,'[dato]').slice(0,900);
  return {check:{mensaje:question,solicitudEnCurso:Boolean(draft),esperandoDetalle:draft?.wait==='note',
    ...(draft?.action==='create'&&prose?{revisandoSolicitud:true}:{}),
    ...(pendingOffer(history)?{propuestaPendiente:offers[pendingOffer(history)]}:{}),
    conversacionRecienteSobreReservas:history.slice(-6).some(m=>m.role==='assistant'&&/#[a-f0-9]{10}\b/i.test(m.content))}};
}
// A note is data, never a second booking command or another source of names,
// dates and party sizes. Accept an explicit suffix or a separate occasion.
function splitDetail(input){
  const found=input.match(/(?:^|[\s,;.])(?:asunto|motivo(?: o detalle)?|detalle|ocasi[oó]n|nota)\s*(?:[:=-]\s*|es\s+)(.+)$/isu)||
    input.match(/^(?:asunto|motivo|detalle)\s+(.+)$/isu)||
    input.match(/(?:^|[\s,;.])(?:es para|por|para)\s+(?:una?\s+|el\s+|mi\s+)?((?:cumpleaños|aniversario|graduación|reunión familiar|reunión de trabajo|cena de empresa|bautizo|boda)\b[^,;\n]*)[.!]?$/iu);
  if(!found)return {raw:input};
  return {raw:input.slice(0,found.index).trim(),detail:found[1].trim().replace(/\s+/g,' ')};
}
function optionNumber(text){
  const choice=text.replace(/^(?:elijo|quiero|prefiero|me quedo con) /,'').replace(/ por favor$/,'');
  if(/^[1-3]$/.test(choice))return Number(choice);
  const number=choice.match(/^(?:la )?opcion (?:numero )?(\d{1,2}|un[oa]|dos|tres)$/);
  if(number)return quantity(number[1]);
  const order=choice.match(/^(?:la )?(primera|segunda|tercera)(?: opcion)?$/);
  return order?['primera','segunda','tercera'].indexOf(order[1])+1:null;
}
function answerFor(db,job,now,history,example=null){
  const c=job.company_id,tid=job.thread_id;
  let {raw,detail}=splitDetail(job.body.trim());
  const s=tidy(raw);
  const entry=tid!==null&&db.get('SELECT details FROM agenda_drafts WHERE thread_id=? AND expires>?',tid,now);
  let d=entry?JSON.parse(entry.details):tid===null?example:null;
  let options=availableResources(db,c);
  // A conversational reset may abandon a draft, never change a booking.
  if(resetTopic(job.body))return d?{msg:'Dejamos el trámite pendiente sin guardar. No cambié ninguna reserva.'}:null;
  if(justHello(job.body))return d?{msg:'¡Hola! Disculpa la confusión. Podemos seguir cuando quieras.',
    draft:{...d,interrupted:1},preservePrompt:true}:null;
  const fresh=!d;
  const priorContext=fresh&&job.context?priorFacts(job.context,job.lookup):null;
  const code=s.match(/\b[a-f0-9]{10}\b/)?.[0].toUpperCase();
  const recalled=!d&&tid&&remindMe.test(s)?unansweredAddition(history):null;
  const reviewing=d?.action==='create'&&(d.wait==='confirm'||d.wait==='note');
  let command=recalled||subjectCommand(job.body.trim());
  // Only the customer's own words can be proposed, never generated details.
  if(reviewing&&(!command||command.mode==='append')&&!detail&&!informationRequest(raw)&&!privateMedia(raw)&&!sensitive(raw)&&
    !/\b(?:no|nunca|tampoco|quizas|personas?|noches?|comensales?)\b/.test(s)){
    const part=job.lookup?.addition;
    if(part&&!command&&raw.includes(part))command={mode:'append',value:part};
    else if(job.lookup==='choose_extra')command={mode:'append',value:''};
  }
  const related=history.some(h=>h.role==='assistant'&&/#[A-F0-9]{10}\b/i.test(h.content));
  if(!d&&related&&noteOnly.test(s))command={mode:'view',named:true};
  const note=Boolean(command&&(code||command.reference||command.named||related||recalled));
  const newSubject=note&&d?.action!=='create'&&!(d?.action==='note'&&(!code||code===d.code));
  const changeByCode=code&&(move.test(s)||cancel.test(s));
  const actionRequest=newSubject||!command&&(changeByCode||book.test(s)&&(cancel.test(s)||!reviewing&&move.test(s)));
  const end=(msg,b=null)=>({msg,b});
  const ask=(msg,wait)=>({msg,draft:{...d,wait}});
  const interrupt=()=>{
    if(d&&tid!==null&&!job.inspect)db.run("UPDATE agenda_drafts SET details=json_set(details,'$.interrupted',1) WHERE thread_id=?",tid);
    return null;
  };
  const unavailable=()=>{
    delete d.sentAt;delete d.start;delete d.end;
    return ask('Por ahora no puedo comprobar el cupo. La reserva sigue sin confirmar. Podemos volver a intentarlo en unos minutos. '+offers.team,'calendar');
  };
  if(!d&&!options.length&&!db.get('SELECT 1 FROM agenda_resources WHERE company_id=?',c))return null;
  // Questions about booking policy are answered from the sheet. They
  // neither request a slot nor authorize an operation.
  if(!d&&!newSubject&&!code&&job.lookup==='information')return null;
  if(!d&&!newSubject&&options.length&&!code){
    const offer=bookingOffer(history,raw);
    if(offer)return end(offer);
  }
  // A yes or no belongs to the latest question. It cannot confirm, cancel
  // or edit an interrupted booking, including a calendar retry.
  if(d&&(offerChoice(history,job.body)||detail&&informationRequest(detail)))return interrupt();
  const incomplete=d?.wait==='confirm'&&(job.fragment||fragment(words(raw)));
  if(reviewing&&!command&&!detail&&(incomplete||
    /\b(?:pierde[sn]? (?:el )?contexto|perdiste (?:el )?contexto|no (?:me )?entiende[sn]?|repites? (?:siempre )?lo mismo|sigue[s]? repitiendo)\b/.test(s))){
    d.interrupted=1;
    if(incomplete&&job.seq)d.fragmentSeq=job.seq;
    return {msg:incomplete?clarify:'Perdón por la confusión. Sigo con tu solicitud'+
      (d.start?' para '+human(d.start):'')+(d.units&&d.units>1?' · '+d.units+' personas':'')+'. '+
      (d.addToDetail?'¿Qué quieres añadir y en qué cantidad?':'¿Qué dato quieres cambiar o qué te gustaría consultar?'),draft:d,preservePrompt:true};
  }
  const summary=reviewing&&!command&&!detail&&(job.lookup==='review'||
    /^(?:(?:quiero |puedo )?(?:ver |volver al |ver el |revisar |revisar el )?|muestrame (?:el )?)resumen(?: de (?:mi |la )?(?:reserva|solicitud))?$/.test(s));
  // Keep common personal queries available when inference is offline, ahead
  // of topic changes or the wizard consuming the question as a new request.
  if(!summary&&job.lookup!=='information'&&!command&&!move.test(s)&&!cancel.test(s)&&!sensitive(raw)&&!inquiry(history,raw)&&
    /\b(?:mis (?:reservas|reservaciones|citas|turnos)|ver (?:mi )?(?:cita|reserva)|(?:tengo|tenia|tenemos) (?:(?:una?|algun[ao]?) )?(?:reservas?|reservaciones?|citas?|turnos?)|mi (?:reserva|reservacion|cita|turno))\b/.test(s))
    return showBookings(db,job,'upcoming',now);
  if(!d&&!newSubject&&!changeByCode&&!book.test(s)&&!priorContext?.proposal&&!/\b(?:mis reservas|mis citas|mis turnos|reagendar|reprogramar|anular reserva)\b/.test(s))return null;
  if(!d&&!newSubject&&/\b(?:debo|obligatori[ao]|necesario|hace falta|hay que|tengo que)\b/.test(s))return null;
  if(!d&&!newSubject&&/\b(?:no quiero|sin reserva|no necesito|politicas?|anticipo|cuanto cuesta|precio|reembolso|cobran|cancelacion)\b/.test(s))return null;
  if(d&&/^(?:no|cancelar|salir|olvidalo|no gracias|ya no|dejalo|otro tema)$/.test(s))
    return end('Listo, dejé el trámite sin cambios. ¿En qué más te ayudo?');
  if((d?.action==='create'&&command&&code)||(d?.action==='note'&&d.wait==='confirm'&&actionRequest)){
    if(tid!==null&&!job.inspect)db.run("UPDATE agenda_drafts SET details=json_set(details,'$.interrupted',1) WHERE thread_id=?",tid);
    return {msg:'Hay una solicitud pendiente. Escribe NO para descartarla o RETOMAR para revisarla antes de continuar.',preserve:true};
  }
  if(detail!==undefined&&(detail.length>240||/[\u0000-\u001f\u007f]/u.test(detail))){
    const issue='El motivo puede tener hasta 240 caracteres. Envíalo de nuevo sin datos privados.';
    return d?ask(issue+'\n'+d.last,d.wait):end(issue+' Vuelve a escribir tu solicitud.');
  }
  // A price or menu question is a detour. Do not mistake it for a name, a
  // choice or an approval. A later yes must not confirm an interrupted booking.
  const consult=d&&!actionRequest&&!positive.test(s)&&(!command||reviewing&&command.mode==='append')&&(job.lookup==='information'||
    (['note','confirm'].includes(d.wait)&&informationRequest(raw)));
  const sideQuestion=consult||(!actionRequest&&exploring(raw))||(!command&&d?.action==='note'&&/[?¿]/.test(raw)&&!positive.test(s))||
    wantsOverview(history,raw,job.quoted) || inquiry(history,raw) || (isArithmetic(raw)&&(!d||!/^\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?$/.test(s))) ||
    (sensitive(raw)&&!/(?:^| )(?:cancelar|anular|confirmo|confirmar|reprogramar|agendar|reservame)\b/.test(s));
  if(d&&!detail&&continuing(history,raw))return interrupt();
  if(d&&!detail&&isGreeting(raw)){
    const repeated=isGreeting(history.at(-2)?.content)||justHello(history.at(-2)?.content);
    const gentle=repeated||d.interrupted||d.wait==='confirm';
    const msg=gentle?(history.at(-1)?.content.includes('cuando quieras')?
      '¡Hola! ¿Te ayudo con otra consulta?':'¡Hola! Podemos seguir con tu solicitud cuando quieras.'):
      'Aquí estoy. '+d.last.replace(/^Aquí estoy\. /,'');
    return {msg,draft:gentle?{...d,interrupted:1}:d,preservePrompt:true};
  }
  if(d&&!detail&&/^(?:como|retomar|continuar|volver a la reserva)$/.test(words(raw))){
    delete d.interrupted;
    return ask(d.last,d.wait);
  }
  if(d?.interrupted && positive.test(s)){
    delete d.interrupted;
    return ask(d.last,d.wait);
  }
  if(d&&remindMe.test(s)&&!actionRequest&&!consult&&(!['units','time','date','name','nights'].includes(d.wait)||
    !/\b(?:\d+|una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana)\b/.test(s)&&d.wait!=='name')){
    if(d.action==='note'&&d.wait==='confirm'){
      const reminder=s==='no mismo'?'El cambio sigue pendiente. Para salir sin guardarlo escribe NO.':
        'Tengo tu solicitud pendiente. Escribe CONFIRMO para guardarla o envía una corrección.';
      return ask('Reserva #'+d.code+' · '+d.detail+'\n'+reminder,'confirm');
    }
    return ask(d.last,d.wait);
  }
  if(!summary&&((raw&&sideQuestion) || d&&(/\b(?:donde|ubicacion|que venden|horarios? de atencion|que ofrecen|un resumen|asi no)\b/.test(words(raw))||
    /^(?:bueno|listo|vale|gracias|muchas gracias)$/.test(words(raw)))))return interrupt();
  if(d)delete d.interrupted;
  const reservations=()=>active(db,job,now);
  if(!options.length)return end('Las reservas automáticas están en pausa. '+offers.team);
  const repeated=(b,r)=>end((b.status==='pending'?'Tu solicitud ya está pendiente de aprobación.':'Esta reserva ya está confirmada.')+'\n'+describe(b,r),b);
  function alternatives(r){
    const times=nextSlots(db,r,d,d.booking,now).map(b=>b.start_at);
    if(!times.length)return '';
    d.timeOptions=times;d.optionsAt=now;
    return '\nOpciones disponibles\n'+times.map((t,i)=>(i+1)+'. '+human(t)).join('\n')+
      '\nResponde con el número de la opción o indica otra fecha'+(r.kind==='night'?' de llegada.':' y hora.');
  }
  function anotherTime(r,reason){
    if(/calendar|bloqueo/i.test(reason))reason='Ese horario ya no está disponible.';
    const choices=alternatives(r);
    delete d.start;delete d.end;delete d.sentAt;
    delete d.date;delete d.time;
    const instruction=r.kind==='night'?'Indícame otra fecha de llegada.':'Indícame otra fecha y hora.';
    return ask(reason+(choices||'\n'+instruction),'date');
  }
  function save(r,remind){
    if(job.inspect)return {operation:d.action};
    if(tid===null){
      if(d.resourceRevision!==r.revision)return end('Cambió el servicio. Inicia otra prueba con el horario actual.');
      checkSlot(db,r,d,d.booking,now);
      const pending=r.mode==='review';
      const outcome=pending?'La solicitud quedaría pendiente de tu aprobación para ':'Con este cupo, se confirmaría la reserva para ';
      const detail=r.kind==='party'?' · '+d.units+(d.units===1?' persona':' personas'):r.kind==='night'?' · Salida '+human(d.end):'';
      return {msg:outcome+human(d.start)+detail+'. Esta prueba no guarda la reserva ni envía mensajes.',
        preview:{service:r.id,start:d.start,end:d.end,units:d.units,nights:d.nights||1,outcome:pending?'pending':'confirmed'}};
    }
    if(d.action==='note'){
      const saved=updateDetail(db,c,{thread:tid},{...d,confirm:'yes'},now);
      if(!saved.detail)return end('Quité el asunto. La reserva sigue vigente.\n'+describe(saved,r),saved);
      return end('Guardé tu solicitud en la reserva #'+saved.code+'.\nMotivo o detalle · '+saved.detail+
        '\nLos extras requieren revisión del equipo. Para cambiar una indicación, escribe «Editar asunto» o «Quitar» seguido de lo que deseas retirar.',saved);
    }
    const b=change(db,c,{thread:tid},d.action,{...d,remind},now);
    const label=b.status==='cancelled'?'Cancelación registrada.':b.status==='pending'?'Solicitud registrada. El equipo debe confirmar la disponibilidad.':
      d.action==='move'?'Cambio confirmado.':'¡Reserva confirmada!';
    return end(label+'\n'+describe(b,r)+(b.status==='cancelled'?'':'\nA nombre de '+b.name+'.')+
      (d.action==='create'&&b.detail?'\nMotivo o detalle · '+b.detail:''),b);
  }
  if(d?.wait==='confirm'&&positive.test(s)&&!detail){
    if(d.action==='note'&&(job.audio||s!=='confirmo'))return ask(d.last.split('\nEscribe CONFIRMO')[0]+'\nEscribe CONFIRMO para guardar el detalle o NO para salir.','confirm');
    if(job.audio)return ask(d.last.split('\nPara evitar errores')[0].slice(0,1300)+
      '\nPara evitar errores de transcripción, revisa el resumen y escribe CONFIRMO o NO.','confirm');
    const r=resource(db,c,d.resource);
    if(job.received<d.sentAt)return end('El mensaje llegó fuera de orden. Vuelve a pedir la reserva.');
    const prior=previousBooking(db,job,d,r,now);
    if(prior)return repeated(prior,r);
    try{return save(r,s.includes('con recordatorio'));}
    catch(error){
      if(error instanceof Problem&&error.message.includes('Falta actualizar'))return unavailable();
      if(d.action!=='create'||!(error instanceof SlotConflict))throw error;
      return anotherTime(r,error.message+' No se guardó la reserva.');
    }
  }
  if(d?.wait==='confirm'&&d.action==='cancel')return ask(prompt,'confirm');
  if(!d||d.wait==='chooseBooking'||actionRequest){
    const choosing=d?.wait==='chooseBooking'&&!actionRequest;
    const action=choosing?d.action:newSubject?'note':cancel.test(s)?'cancel':move.test(s)?'move':'create';
    const intent=choosing?d.intent:recalled?'Agregar '+recalled.value:raw;
    d={action};
    if(action!=='create'){
      const list=reservations();
      const b=code?db.get(`SELECT * FROM agenda_bookings WHERE company_id=? AND thread_id=? AND status!='cancelled' AND start_at>? AND code=?`,c,tid,now,code):
        !choosing&&list.length===1&&!/#\w+|\bcodigo\s+\w+/.test(s)?list[0]:null;
      if(!list.length)return end('No encuentro reservas futuras en este chat. '+offers.team);
      if(!b){
        if(!code&&intent)d.intent=intent.slice(0,400);
        return ask('Escribe el código de tu reserva.\n'+list.map(x=>line(db,x)).join('\n'),'chooseBooking');
      }
      d={action,resource:b.resource_id,booking:b.id,revision:b.revision,name:b.name,units:b.units,nights:b.nights};
      if(action==='move'){
        if(choosing&&intent)raw=intent;
        const target=tidy(raw).replace(/\b[a-f0-9]{10}\b/g,'');
        const r=resource(db,c,b.resource_id);
        if(!parseDate(target,dateAt(now))&&r.kind!=='night'&&(/\bhora\b/.test(target)||parseTime(target,false,r,dateAt(b.start_at))))d.date=dateAt(b.start_at);
      }
      if(action==='note'){
        d.code=b.code;
        d.resourceRevision=resource(db,c,b.resource_id).revision;
        if(choosing){
          command=intent?subjectCommand(intent):{mode:'append',value:''};
          raw=intent||'';
        }
      }
      if(action==='cancel'){
        d.resourceRevision=resource(db,c,b.resource_id).revision;d.sentAt=now;
        return ask('¿Cancelamos esta reserva?\n'+line(db,b)+'\n'+prompt,'confirm');
      }
    }
  }
  if(d.action==='note')return subjectTurn(db,c,tid,d,detail||raw,command,now);
  const oldDetail=d.detail;
  const edit=reviewing&&!command&&!detail&&!summary&&/\b(?:cambia\w*|modifica\w*|corr[ei]g\w*|otra|otro)\b/.test(s)
    ?editField.find(([pattern])=>pattern.test(words(raw))):null;
  if(d.action==='create'){
    if(reviewing&&!command&&!detail&&!informationRequest(raw)&&!privateMedia(raw)){
      const primary=raw.match(/^(?:(?:en realidad|te dije que|recuerda que|no)[, ]+)?(?:el |mi )?(?:motivo|asunto|plato principal|servicio principal) (?:era|es|ser[ií]a|debe ser) (.+)$/iu)?.[1]||job.lookup?.purpose;
      if(primary&&raw.includes(primary)&&!sensitive(primary)){
        const extras=(d.detail||'').split(' · ').filter(item=>item&&item!==d.primary&&words(item)!==words(primary));
        const next=[primary,...extras].join(' · ');
        if(next.length>240)return ask('La indicación completa supera 240 caracteres. ¿Puedes acortarla?',d.wait);
        d.primary=primary;
        command={mode:'replace',value:next};
      }
    }
    const skipAddition=d.wait==='note'&&d.addToDetail&&/^(?:sin detalle|sin agregar nada|dejalo asi|mejor no)$/.test(s);
    const correction=d.wait==='note'&&d.resume==='confirm'&&!command&&!detail&&
      (job.lookup==='schedule'||/^(?:(?:mejor|en realidad|ahora|al final) )?(?:somos|seremos|vamos|iremos|a nombre de|me llamo|cambia (?:la fecha|la hora|el nombre)|a las? |para (?:el |manana|pasado ))/.test(s));
    if(summary||skipAddition||correction||edit){
      if(!correction&&!edit)raw='';
      d.wait=d.resume==='confirm'||d.wait==='confirm'?undefined:d.resume;
      delete d.resume;delete d.addToDetail;
    }
    if(reviewing&&command?.mode==='append'&&(!command.value||category.test(words(command.value)))){
      if(d.wait!=='note')d.resume=d.wait;
      d.addToDetail=true;
      return ask((/\bbebidas?\b/.test(s)?'¿Qué bebidas quieres añadir y cuántas?':'¿Qué quieres añadir y en qué cantidad?')+
        ' Puedo mostrarte las opciones o volver al resumen sin cambiar nada.','note');
    }
    if(command?.mode==='view')return ask((d.detail?'Asunto · '+d.detail:'Aún no hay asunto.')+'\n'+d.last,d.wait);
    if(command?.mode==='clear'||command?.mode==='remove'){
      const rest=command.mode==='clear'?'':dropPart(d.detail||'',command.value||'');
      if(rest===undefined)return ask('Indica qué quieres quitar del asunto actual. '+(d.detail||'Todavía está vacío.'),d.wait);
      d.detail=rest;raw='';detail=undefined;
    }else if(noteOnly.test(s)||d.wait==='note'&&positive.test(s)||command&&!command.value){
      if(d.wait!=='note')d.resume=d.wait;
      if(command||noteOnly.test(s))d.addToDetail=command?.mode==='append';
      return ask((d.detail?'Asunto actual · '+d.detail+'\n':'')+'Escribe el motivo o la indicación que quieres guardar. Para continuar sin añadir nada, escribe SIN DETALLE.','note');
    }else if(d.wait==='note'||command){
      if(s!=='sin detalle'){
        const value=command?.value||detail||raw.trim().replace(/\s+/g,' ');
        const combined=[(command?command.mode==='append':d.addToDetail)?d.detail:'',value].filter(Boolean).join(' · ');
        if(!value||combined.length>240||privateMedia(value)||/[?¿]/.test(value))
          return ask('Escribe el detalle en hasta 240 caracteres, sin datos privados. También puedes escribir SIN DETALLE.','note');
        detail=combined;
      }
      raw='';delete d.addToDetail;
      if(d.wait==='note'){d.wait=d.resume==='confirm'?undefined:d.resume;delete d.resume;}
    }
    if(detail)d.detail=detail;
    else if(!skipAddition&&/^(?:sin motivo|sin detalle|quitar detalle|quitar motivo)$/.test(s))delete d.detail;
    if(d.primary&&!d.detail?.split(' · ').includes(d.primary))delete d.primary;
    if(s==='solo en lumina')d.localDetail=true;
  }
  if(!d.resource&&d.action==='create'){
    const initial=tidy(d.seed||raw);
    const requested=/\bmesas?\b/.test(initial)?'party':/\b(?:habitaciones|habitacion|hospedaje)\b/.test(initial)||new RegExp('\\b'+num+' noches?\\b').test(initial)?'night':
      /\b(?:citas?|turnos?)\b/.test(initial)?'slot':null;
    if(requested)options=options.filter(x=>x.kind===requested);
    if(!options.length)return end('Esa opción no está disponible para reservar por aquí. '+offers.team);
  }
  let r=options.find(x=>x.id===d.resource);
  if(!r&&!d.resource){
    const hits=options.filter(x=>s.includes(tidy(x.name)));
    r=options.length===1?options[0]:hits.length===1?hits[0]:null;
    if(d.wait==='resource'&&/^\d+$/.test(s))r=options.find(x=>x.id===d.choices?.[+s-1]);
    if(!r){
      const next=(d.offset||0)+15;
      const offset=s==='mas'&&d.choices?.length&&next<options.length?next:0;
      const list=options.slice(offset,offset+15);
      d.offset=offset;d.choices=list.map(x=>x.id);
      if(!d.seed)d.seed=raw.slice(0,400);
      return ask('¿Qué quieres reservar? Elige un número.\n'+list.map((x,i)=>(i+1)+'. '+x.name).join('\n')+(options.length>15?'\nEscribe MÁS para ver otras opciones.':''),'resource');
    }
  }
  if(!r||d.resourceRevision&&d.resourceRevision!==r.revision)
    return end('El horario o el servicio cambió. Puedes solicitar otra reserva. '+offers.team);
  if(edit){
    const [,field,question]=edit;
    if(field==='units'&&r.kind!=='party'||field==='time'&&r.kind==='night'||field==='nights'&&r.kind!=='night')
      return interrupt();
    return ask(question,field);
  }
  d.resource=r.id;d.resourceRevision=r.revision;
  if(d.timeOptions&&positive.test(s))return ask(d.last,d.wait);
  const confirming=d.wait==='confirm';
  if(priorContext&&d.action==='create'){
    const ctx=priorContext;
    const date=parseDate(tidy(ctx.fecha||ctx.proposal||''),dateAt(now));
    if(date&&date!=='invalid')d.date=date;
    if(r.kind!=='night'){
      const time=parseTime(tidy(ctx.hora||ctx.proposal||''),false,r,d.date);
      if(time&&!['ambiguous','invalid'].includes(time))d.time=time;
    }
    if(ctx.cantidad){
      const quantityOnly={};
      collect(quantityOnly,ctx.cantidad,r,now);
      if(r.kind==='party'&&quantityOnly.units)d.units=quantityOnly.units;
      if(r.kind==='night'&&quantityOnly.nights)d.nights=quantityOnly.nights;
    }
    if(ctx.nombre||ctx.name)d.name=parseName(ctx.nombre||ctx.name,true);
    if(ctx.product&&!d.detail)d.primary=d.detail=ctx.product;
    d.fromContext=job.context.accepted||Boolean(d.date||d.time||d.units||d.nights||d.name||d.detail);
  }
  if(d.seed){collect(d,d.seed,r,now);delete d.seed;}
  const before=JSON.stringify([d.date,d.time,d.units,d.name,d.nights,oldDetail,d.share_detail]);
  const originalSchedule=JSON.stringify([d.date,d.time,d.units,d.name,d.nights]);
  // Resolve the exact local date and time we offered. Never select by
  // position in a newly queried list, which could book a different time.
  const option=raw&&Array.isArray(d.timeOptions)&&['time','date'].includes(d.wait)?optionNumber(s):null;
  if(option!==null){
    const start=d.timeOptions[option-1];
    if(!Number.isSafeInteger(start)||job.received<d.optionsAt)return ask(d.last,d.wait);
    d.date=dateAt(start);
    if(r.kind!=='night')d.time=timeAt(start);
  }else if(raw&&!/^(?:solo en lumina|sin motivo|sin detalle|quitar detalle|quitar motivo|reintentar)$/.test(s))collect(d,raw,r,now);
  delete d.timeOptions;delete d.optionsAt;

  d.share_detail=d.detail&&!d.localDetail&&db.get('SELECT 1 FROM agenda_google WHERE company_id=? AND token IS NOT NULL',c)?'yes':'';
  if(confirming&&before===JSON.stringify([d.date,d.time,d.units,d.name,d.nights,d.detail,d.share_detail])){
    if(d.action==='create'&&raw&&!detail&&!command&&s!=='solo en lumina')return interrupt();
    return ask(d.last,'confirm');
  }
  if(r.kind==='party'&&(!d.units||d.units>r.capacity)){
    const tooMany=d.units>r.capacity;delete d.units;
    return ask((tooMany?'El máximo es '+r.capacity+'. ':'')+'¿Para cuántas personas sería?','units');
  }
  if(r.kind==='night'&&(!d.nights||d.nights>90)){delete d.nights;return ask('¿Cuántas noches necesitas? Entre 1 y 90.','nights');}
  if(!d.date)return ask('¿Para qué fecha? Puedes escribir mañana o indicar día/mes/año.','date');
  if(!d.time&&r.kind!=='night'){
    const choices=alternatives(r);
    if(choices&&dateAt(d.timeOptions[0])!==d.date)
      return ask('No hay horarios disponibles para el '+humanDate(d.date)+'. ¿Te sirve alguna de estas otras fechas?'+choices,'time');
    return ask('¿A qué hora? Usa el formato de 24 horas, por ejemplo 13:00.'+choices,'time');
  }
  const prior=previousBooking(db,job,d,r,now);
  if(prior)return repeated(prior,r);
  let slot;
  try{slot=checkSlot(db,r,d,d.booking,now);}
  catch(e){
    if(!(e instanceof Problem))throw e;
    if(e.message.includes('Falta actualizar'))return tid===null?end(e.message):unavailable();
    return anotherTime(r,e.message);
  }
  if(!d.name)return ask('¿A nombre de quién registro la reserva?','name');
  d.start=slot.start_at;d.end=slot.end_at;d.sentAt=now;
  if(fresh&&!job.audio&&!d.detail&&directRequest(job,d,r,now)){
    const given={action:'create'};
    collect(given,raw,r,now);
    if(!d.fromContext||['date','time','units','nights','name'].every(k=>!d[k]||given[k]===d[k]))return save(r,false);
  }
  const occasion=d.action!=='create'?'':d.primary?'\nMotivo · '+d.primary+
    (d.detail!==d.primary?'\nAdicionales · '+d.detail.split(' · ').filter(v=>v!==d.primary).join(' · '):''):
    d.detail?'\nMotivo o detalle · '+d.detail:
    '\nPuedes cambiar los datos, añadir un detalle o preguntarme por las opciones antes de confirmar.';
  const msg=(d.action==='move'?'Nuevo horario':'Solicitud')+' · '+r.name+'\n'+d.name+' · '+human(d.start)+
    (r.kind==='party'?' · '+slot.units+(slot.units===1?' persona':' personas'):r.kind==='night'?'\nSalida '+human(d.end):'')+
    occasion+(r.mode==='review'?'\nRequiere aprobación del equipo.':'')+'\n'+prompt+
    (d.start>now+3600&&d.action==='create'?'\nCon CONFIRMO CON RECORDATORIO te avisaremos una hora antes si WhatsApp permite el envío.':'');
  // The intent pass and the availability check agree on a correction.
  // This can only change an unsubmitted draft. Never authorize a booking,
  // cancellation or other operation from the wording of a reply.
  const revised=reviewing&&d.action==='create'&&job.lookup==='schedule'&&!command&&!detail&&
    originalSchedule!==JSON.stringify([d.date,d.time,d.units,d.name,d.nights]);
  return {...ask(msg,'confirm'),revised};
}

export function pendingBooking(d){
  if(!d||d.action!=='create')return;
  return {fecha:d.date,hora:d.time,cantidad:d.units,noches:d.nights,pendiente:true};
}

// Inspect a possible turn without obtaining a writer or mutating the draft.
// Re-check the same proposal inside the final transaction after inference.
export function agendaProposal(db,job,now,history){
  if(db.get('SELECT 1 FROM agenda_turns WHERE seq=?',job.seq))return {replay:true};
  if(lookupKinds.includes(job.lookup))return {operation:'consulta'};
  const read={get:(...args)=>db.get(...args),all:(...args)=>db.all(...args)};
  try{return answerFor(read,{...job,inspect:true},now,history);}
  catch(error){
    if(error instanceof Problem)return {operation:'revisión'};
    throw error;
  }
}

export function bookingGuide(plan,body){
  if(!plan||plan.replay)return null;
  const msg=plan.msg||'';
  const field=plan.draft?.wait;
  const hello=isGreeting(body)||justHello(body);
  const block=Boolean(plan.operation||plan.preview||plan.b||!hello&&!plan.preservePrompt&&(
    /[\n#0-9$€]|CONFIRMO|aprobación|no disponible|sin cupo|no se pudo|no puedo comprobar|no hay|reserva confirmada/i.test(msg)||
    ['confirm','calendar','resource','choose','slot'].includes(field)));
  const draft=block&&field==='confirm'&&!plan.b&&!plan.operation&&!plan.preview&&pendingBooking(plan.draft);
  return {type:hello?'saludo':'reserva',bloqueVerificado:block,
    ...(draft?{borrador:draft,correccionVerificada:!!plan.revised}:{}),
    ...(block?{operacion:plan.operation||'presentar información verificada'}:
      {referencia:msg,datoPendiente:field||'',...(hello?{noInsistir:Boolean(plan.draft?.interrupted)}:{})})};
}

// Owner preview has no WhatsApp thread, customer history or write capability.
export function previewBooking(db,job,history,draft){
  const read={get:(...args)=>db.get(...args),all:(...args)=>db.all(...args)};
  const turn={...job,thread_id:null};
  const now=clock();
  const result=lookupKinds.includes(job.lookup)?showBookings(read,turn,job.lookup,now):
    answerFor(read,turn,now,history,structuredClone(draft));
  if(!result)return null;
  if(result.draft&&!result.preservePrompt)result.draft.last=result.msg.slice(-2200);
  else if(draft&&result.preserve)result.draft={...draft,interrupted:1};
  return result;
}

// A guided example replays only generated customer turns in this read
// snapshot. No thread, incremental state or message arrives from the browser.
// Even a future write in the real conversation path has no writer here.
export function bookingExample(db,r,slot,now=clock()) {
  const read={get:(...args)=>db.get(...args),all:(...args)=>db.all(...args)};
  const date=dateAt(slot.start_at).split('-').reverse().join('/');
  const service=r.kind==='party'?'una mesa para '+slot.units+(slot.units===1?' persona':' personas'):
    r.kind==='night'?'una habitación por '+slot.nights+(slot.nights===1?' noche':' noches'):'una cita';
  let body='Quiero reservar '+service+' el '+date+(r.kind==='night'?'':' a las '+timeAt(slot.start_at))+' a nombre de Alex.';
  const turns=[];
  let draft=null;
  // The chat offers 15 services at a time, with 100 at most per business.
  for(let i=0;i<10;i++){
    const result=answerFor(read,{company_id:r.company_id,thread_id:null,received:now,body},now,[],draft);
    const recording=result?.preview;
    if(recording){
      if(recording.service!==r.id||recording.start!==slot.start_at||recording.end!==slot.end_at||
         recording.units!==slot.units||recording.nights!==slot.nights)return {turns,ambiguous:true};
      turns.push({body,answer:result.msg});
      return {turns,outcome:recording.outcome};
    }
    if(!result)break;
    if(result.draft?.resource&&result.draft.resource!==r.id)return {turns,ambiguous:true};
    turns.push({body,answer:result.msg});
    draft=result.draft;
    if(draft?.wait==='confirm')body='CONFIRMO';
    else if(draft?.wait==='resource'){
      const index=draft.choices.indexOf(r.id);
      if(index<0&&draft.choices.length<15)break;
      body=index<0?'MÁS':String(index+1);
    }else break;
    draft.last=result.msg.slice(-2200);
  }
  return {turns,ambiguous:true};
}

// The incoming message ID and the booking share a durable transaction. HTTP retries use the same answer.
export function agendaTurn(db,job,now=clock(),history=[]){
  const prior=db.get('SELECT * FROM agenda_turns WHERE seq=?',job.seq);
  if(prior){
    if(prior.booking_id&&byId(db,job.company_id,prior.booking_id).revision!==prior.rev)
      return 'La reserva cambió. Escribe “mis reservas” para consultar el estado actual.';
    return customerCopy(prior.response);
  }
  if(job.guidance&&!job.guidance.apply){
    if(job.fragment)db.run("UPDATE agenda_drafts SET details=json_set(details,'$.fragmentSeq',?) WHERE thread_id=?",job.seq,job.thread_id);
    db.run("UPDATE agenda_drafts SET details=json_set(details,'$.interrupted',1) WHERE thread_id=? AND expires>?",job.thread_id,now);
    db.run('INSERT INTO agenda_turns VALUES(?,?,NULL,NULL)',job.seq,job.guidance.text);
    return job.guidance.text;
  }
  let answer;
  try{answer=lookupKinds.includes(job.lookup)?showBookings(db,job,job.lookup,now):answerFor(db,job,now,history);}
  catch(e){
    if(!(e instanceof Problem))throw e;
    answer={msg:e.message.endsWith(offers.team)?e.message:e.message+' No realicé cambios. Escribe “reservar” para empezar de nuevo.'};
  }
  if(!answer)return null;
  answer.msg=customerCopy(answer.msg);
  if(!answer.preserve)db.run('DELETE FROM agenda_drafts WHERE thread_id=?',job.thread_id);
  if(answer.draft){
    if(!answer.preservePrompt)answer.draft.last=answer.msg.slice(-2200);
    db.run('INSERT INTO agenda_drafts VALUES(?,?,?)',job.thread_id,now+1800,JSON.stringify(answer.draft));
  }
  if(job.guidance){
    const {text,block}=job.guidance;
    answer.msg=block?attachFacts(text,answer.msg):text;
  }
  db.run('INSERT INTO agenda_turns VALUES(?,?,?,?)',job.seq,answer.msg,answer.b?.id||null,answer.b?.revision||null);
  return answer.msg;
}

import { operationState } from '../businesses/operation-state.mjs';
export function notify(db,b,action,now=clock()){
  if(!b.thread_id||operationState(db,b.company_id)!=='ACTIVE')return false;
  const t=db.get(`SELECT t.* FROM assistant_threads t JOIN assistant_profiles p ON p.phone_id=t.phone_id AND p.company_id=t.company_id
    WHERE t.id=? AND t.company_id=? AND p.connected=1 AND p.enabled_since IS NOT NULL AND p.review_state='APPROVED'
    AND t.human=0 AND t.last_in>=p.enabled_since AND t.last_in>?`,b.thread_id,b.company_id,now-day+60);
  if(!t)return false;
  const prefix={cancel:'El equipo canceló tu reserva.',approve:'El equipo confirmó tu reserva.',move:'El equipo cambió tu reserva.',reminder:'Te recordamos tu reserva.'}[action];
  if(!prefix)return false;
  const row=db.get(`INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state)
     VALUES(?,?,'TEAM',?,?,'PENDING') ON CONFLICT DO NOTHING RETURNING seq`,t.id,
    'agenda:'+b.id+':'+b.revision+':'+action,prefix+'\n'+describe(b,resource(db,b.company_id,b.resource_id)),now);
  if(row)db.run('INSERT INTO agenda_alerts VALUES(?,?,?)',row.seq,b.id,b.revision);
  return Boolean(row);
}
export function dueReminders(db,now=clock()){
  for(const b of db.all(`SELECT * FROM agenda_bookings WHERE reminder=1 AND start_at<=? AND status='confirmed'
    ORDER BY start_at LIMIT 40`,now+3600)){
    if(b.start_at>now+60)notify(db,b,'reminder',now);
    db.run('UPDATE agenda_bookings SET reminder=2 WHERE id=?',b.id);
  }
}
export function validAlert(db,job,t,now=clock()){
  const x=db.get(`SELECT b.revision,a.rev,b.start_at FROM agenda_alerts a JOIN agenda_bookings b ON b.id=a.booking_id
    WHERE a.seq=? AND b.thread_id=? AND b.company_id=?`,job.seq,job.thread_id,job.company_id);
  return x&&x.revision===x.rev&&!t.human&&t.last_in>now-day+20&&(!job.external_id.endsWith(':reminder')||x.start_at>now);
}

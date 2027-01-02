import { words, isGreeting, isSocial, isArithmetic, catalog, catalogAnswer, inquiry, priceResponse, pricesHidden, sensitive, suggestedAnswer, unsupportedAmount } from './catalog.mjs';
import {continuing,hasTopic,justHello,resetTopic} from './context.mjs';
import { offers, offerChoice, keywordPrompt } from './offers.mjs';
import { overviewReply } from './overview.mjs';
import { photoAnswer } from './photo-catalog.mjs';
const fold=s=>String(s||'').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const digits=s=>String(s||'').replace(/\D/g,'');
const marker='\uE001';

export function localClock(unix) {
  return new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',weekday:'long',day:'numeric',month:'long',
    year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(unix*1000));
}

export function plainWhatsApp(value,display) {
  const own=digits(display),numbers=new Set();
  if(own.length>=7) numbers.add(own);
  if(/^593\d{9}$/.test(own)) {
    numbers.add('0'+own.slice(3)); numbers.add(own.slice(3)); numbers.add('5930'+own.slice(3));
  }
  function link(raw,label='') {
    try {
      const url=new URL(/^https?:/i.test(raw)?raw:'https://'+raw);
      const host=url.hostname.toLowerCase().replace(/^www\./,'');
      const n=host==='wa.me'?url.pathname.split('/')[1]:
        ['api.whatsapp.com','web.whatsapp.com','whatsapp.com'].includes(host) ? url.searchParams.get('phone') : '';
      if(numbers.has(digits(n))) return marker;
    } catch {}
    return label && label!==raw ? label+' '+raw : raw;
  }
  let body=String(value).replaceAll(marker,'').replace(/\[([^\]\n]{1,240})\]\((https?:\/\/[^\s)]+)\)/gi,(_,label,url)=>link(url,label))
    .replace(/(?:https?:\/\/)?(?:www\.)?(?:wa\.me|(?:api\.|web\.)?whatsapp\.com)\/[^\s<>()\]]+/gi,url=>{
      const raw=url.replace(/[.,!?;]+$/,'');return link(raw)+url.slice(raw.length);
    })
    .replace(/^\s*#{1,6}\s+/gm,'').replace(/\*{2}([^*\n]+)\*{2}/g,'$1').replace(/__([^_\n]+)__/g,'$1')
    .replace(/\x60{1,3}/g,'')
    .replace(/(?<![\d/])\+?\d(?:[\s().-]{0,3}\d){6,14}(?!\d)/g,v=>numbers.has(digits(v))?marker:v);
  body=body.replace(/(?:escr[ií]b(?:e(?:nos|me)?|anos)|cont[aá]ctanos|env[ií]anos (?:un|tu) mensaje|manda (?:un|tu) mensaje)(?:\s+(?:por|al?|en|este|el|nuestro|n[uú]mero|de|whats\s?app|siguiente|chat)){0,8}\s*[:\-]?\s*\uE001/gi,'Escríbenos por aquí')
    .replace(/(?:whats\s?app\s*[:\-]?\s*)?\uE001(?:[\s()[\]]*\uE001)*/gi,'este chat')
    .replace(/(?:por |a |en )?(?:nuestro )?whats\s?app\s+(?:al?|en)\s+este chat/gi,'por aquí')
    .replace(/\b(escr[ií]benos|cont[aá]ctanos|escribe)\s+(?:por|a|al)\s+(?:nuestro\s+)?whats\s?app\b(?!\s*(?:al?|en|:|\+|\d))/gi,'$1 por aquí')
    .replace(/[ \t]+([,.!?])/g,'$1').replace(/[ \t]{2,}/g,' ').trim();
  return body.slice(0,3500);
}

const corrections=/\b(?:mismo (?:numero|chat|whatsapp)|(?:este|ese) (?:es )?(?:el )?numero (?:es )?el mismo|ya (?:estoy (?:aqui|en whatsapp)|te (?:estoy )?escrib(?:o|iendo)|les (?:estoy )?escrib(?:o|iendo))|estamos (?:en whatsapp|en el mismo chat))\b/;
const unclear=/^(?:como|como asi|que|que cosa|no entendi|que quieres decir|como que|perdon|eh|mmm|ah|a ver|no entiendo)$/;
const requestTable=/\b(?:reservar|reservaciones?|reservacion|reservas?|apartar|aparten|separar|guardar(?:me)? (?:una )?mesa|quiero (?:una )?mesa|mesa para)\b/;
const restaurant=/\b(?:restaurante|restaurantes|comedor|parrilladas?|cuy|borrego|almuerzos?|cocina|cafeteria|pizzeria|cevicheria|asadero|comida|gastronomia|platos|costillas|alitas)\b/;
const refusal=/\b(?:sin reservas?|no (?:se )?(?:(?:acepta|admite|toma|hace|recibe|ofrece|realiza|maneja|permite|trabaja)\w* )?(?:las )?reserv(?:a|aciones?)\w*|solo (?:se atiende )?por orden de llegada)\b/;
const notTable=/\b(?:citas?|turnos?|habitacion(?:es)?|hospedaje|doctor|hotel|cuarto|producto|vuelo|entradas?|pedido|cancha|local completo|eventos?)\b/;
const fieldLabels={name:'¿A nombre de quién sería?',date:'¿Para qué día sería?',time:'¿A qué hora llegarían?',party:'¿Para cuántas personas?'};
const missing=d=>Object.keys(fieldLabels).filter(k=>!d[k]);
const repeat=d=>fieldLabels[missing(d)[0]];
const tableIntent=s=>requestTable.test(s) && !notTable.test(s) && !/\b(?:precio|costo|cuesta|cobran|politica|anticipo|deposito|cancela\w*|modificar|cambiar|mi reserva|ya reserve|no quiero|sin reserva|reserva hecha|tengo (?:una )?reserva)\b/.test(s);

function nameValue(text,loose=false) {
  const first=text.trim().replace(/[.?!]+$/,'');
  const prefixed=first.match(/(?:^|\s)(?:a nombre de|(?:el |mi )?nombre (?:es|ser[ií]a)(?: de)?|me llamo|soy|nombre\s*:?)\s+(?:(?:la )?empresa\s+)?(.+)/iu);
  if(!prefixed&&!loose) return;
  const candidate=(prefixed?.[1]||first).split(/(?:[,;!\n]|\s+(?:para|hoy|mañana|pasado|a la|somos|el|este|fecha|hora|y somos|por favor|(?:y )?(?:necesitar[ií]amos|necesitamos|queremos|quis[ié]eramos)|[0-9])\b)/iu)[0].trim();
  const key=words(candidate);
  if(!/^[\p{L}][\p{L}'’\-]{1,29}(?:\s+[\p{L}][\p{L}'’\-]{0,29}){0,4}$/u.test(candidate) ||
    key.length>64 || /^(?:hola|alo|si|no|por|la|las|el|que|como|cuando|gracias|para|ahi|buenas|puedo|podria|donde|cuanto|quiero|oye|una|hay|tienen|me|somos|con|ya|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|este|a|listo|bien|vale|ok|perdon|ayer|menu|en|para|pueden|ustedes|entonces|quieres|eso|tengo|es|dime|necesito|reserva|reservar|aqui|yo|sabes|abren|abierto|atienden|hora|personas|mesa|disculpa)\b/.test(key)) return;
  return candidate;
}

const partyWords={una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12};
function extract(text,draft,unix) {
  const out={...draft}, lower=fold(text).trim(), expected=missing(out)[0];
  const day=lower.match(/\b(pasado manana|hoy|manana|(?:este |proximo )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)(?:\s+[0-3]?\d(?: de [a-z]+)?)?|(?:[12]?\d|3[01]) de (?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|(?:[0-2]?\d|3[01])[/.-](?:0?[1-9]|1[0-2])(?:[/.-]\d{2,4})?)\b/);
  if(day && !/\b(?:de|por) la $/.test(lower.slice(0,day.index))) {
    const offset=['hoy','manana','pasado manana'].indexOf(day[0]);
    out.date=offset<0?text.slice(day.index,day.index+day[0].length):
      new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',year:'numeric',month:'long',day:'numeric'}).format((unix+offset*86400)*1000);
  }
  const tm=lower.match(/\b(?:a (?:la|las) |hora[: ]+)?([01]?\d|2[0-3])(?:[:h]([0-5]\d)\s*([ap]\.? ?m\.?)?|\s*([ap]\.? ?m\.?)\b)/)
    || lower.match(/\b(?:a las? |hora[: ]+)([01]?\d|2[0-3])\b(?![h:])(?: (de la (?:manana|tarde|noche)))?/)
    || (expected==='time' && lower.match(/^([01]?\d|2[0-3])$/));
  if(tm) {
    const suffix=tm[3]||tm[4]||'';
    if(!suffix||(Number(tm[1])>=1&&Number(tm[1])<=12)) out.time=tm[1]+':'+(/^\d\d$/.test(tm[2])?tm[2]:'00')+(suffix?' '+suffix:tm[2]?.startsWith('de la')?' '+tm[2]:'');
  }
  const count=lower.match(/\b(\d{1,3}|[a-z]+)\s+(?:personas?|comensales|pax)\b/) ||
      lower.match(/\b(?:somos|seremos|vamos|iremos|para)\s+(\d{1,3}|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b(?!\s*(?:[:h/.-]\d|de [a-z]|[ap]\.?m))/) ||
      (expected==='party' && lower.match(/^(\d{1,3}|[a-z]+)$/));
  if(count) {
    const size=Number(count[1])||partyWords[count[1]];
    if(Number.isInteger(size) && size>0 && size<=999) out.party=size;
  }
  const name=nameValue(text, Boolean(draft && expected==='name' && !/[?¿]/.test(text)));
  if(name) out.name=name;
  return out;
}

const say=(answer,draft)=>({answer,handoff:false,draft});

// Work on complete messages, not fragments of a customer's question. Keep
// dates, quantities and every substantive question in their original order.
export function waitingQuestion(messages){
  const topics=messages.filter(q=>!isGreeting(q));
  const relevant=topics.filter(q=>!isArithmetic(q)||/^\s*\d{1,2}\s*[/-]\s*\d{1,2}(?:\s*[/-]\s*\d{2,4})?\s*$/.test(q));
  return (relevant.length?relevant:topics.length?topics:[messages.at(-1)]).join('\n').slice(-4096);
}

function returnClarification(question,draft,history){
  if(draft)return say('Sigamos con tu solicitud. '+repeat(draft));
  const s=words(question);
  if(/\b(?:horarios?|abren|cierran|atienden)\b/.test(s))return say('¿Para qué día quieres consultar el horario?');
  if(/\b(?:precios?|opciones|costos?|cuanto|cuesta)\b/.test(s))return say('¿Qué opción te interesa? Así puedo revisar los detalles que tengo.');
  if(/\b(?:reserva|reservar|cita|mesa)\b/.test(s))return say('¿Quieres hacer una reserva nueva o consultar una que ya tienes?');
  if(/\b(?:anadir|agregar|incluir|sumar|quiero llevar|lo quiero|la quiero)\b/.test(s))
    return say('¿Quieres añadirlo a una reserva existente o consultar cómo pedirlo?');
  if(!hasTopic(history))return say('Perdón, creo que te entendí mal. ¿En qué te ayudo?');
  return say('Perdón, no quiero suponer lo que necesitas. ¿Qué parte te gustaría aclarar?');
}
// A delayed answer to our own name question can follow the one-hour draft.
// Recover only the immediately preceding, dated request in this chat. Never
// infer a new booking, an old guest's name or a date relative to a different day.
function delayedTable(history,question,unix){
  const [request,prompt]=history.slice(-2);
  if(request?.role!=='user'||prompt?.role!=='assistant'||!prompt.content.endsWith(fieldLabels.name)||
    !nameValue(question)||/[¿?]/.test(question)||!tableIntent(words(request.content))||
    /\b(?:hoy|manana|ayer)\b/.test(words(request.content)))return null;
  const previous=extract(request.content,null,unix);
  if(!previous.party||!previous.date||!/\d/.test(previous.date)||previous.name)return null;
  return previous;
}
const clarify=d=>d ? say('¿Me lo aclaras, por favor? '+repeat(d)) :
  say('No alcancé a entenderte. ¿Puedes decirme con otras palabras qué necesitas?');

export function offerReply(p,history,question,result){
  const choice=offerChoice(history,question,result?.intent);
  if(choice==='team')return {handoff:true,reason:'person'};
  if(choice==='decline')return say('De acuerdo. Si tienes otra duda, seguimos por aquí.');
  if(choice==='prices'||choice==='more'||['prices','more','quote','unpriced'].includes(result?.intent)){
    const reply=priceResponse(p,history,choice||result.intent,result?.suggestions);
    return typeof reply==='string'?say(plainWhatsApp(reply,p.display_phone)):reply;
  }
}

export function localReply(p,history,question,draft,unix) {
  const s=words(question);
  if(resetTopic(question))return say(draft?'Dejamos la solicitud sin enviar. ¿En qué más te ayudo?':
    'De acuerdo, dejamos ese tema aquí. No cambié ninguna reserva ni pedido.',null);
  if(justHello(question))return say('¡Hola! Disculpa la confusión. ¿Cómo estás?');
  // Keep an open-ended follow-up with its topic. It is not acceptance of an offer.
  if(continuing(history,question)){
    if(history.at(-1)?.content.endsWith(offers.more))return offerReply(p,history,'Sí');
    return null;
  }
  const sheet=words([p.offering,p.details].join(' '));
  const mode=p.tables_mode||'auto';
  const differentSector=/\b(?:consultorio|clinica|odontolog\w*|peluqueria|muebleria|mobiliario|veterinaria|barberia|ferreteria|dentista|inmobiliaria|repuestos)\b/.test(sheet);
  const category=p.business_category||'GENERAL';
  const dining=['CAFE','PIZZERIA','RESTAURANT','BURGERS','FAST_FOOD'].includes(category);
  const bookedTables=/\b(?:reserva\w* (?:de |una )?mesas?|apartar (?:una )?mesa)\b/.test(sheet);
  const food=dining || (category==='GENERAL' && (restaurant.test(sheet)||bookedTables)) ||
    (['BAKERY','PASTRY','ICE_CREAM','DRINKS'].includes(category) && bookedTables);
  const canCollect=mode!=='off' && !refusal.test(sheet) &&
    (mode==='on'||(!differentSector && food && /\breserv\w*|apartar (?:una )?mesa/.test(sheet)));
  const current=canCollect ? draft||delayedTable(history,question,unix) : null;
  if(food&&!differentSector&&!current&&/^(?:(?:hola|oye|pues|ya) )?(?:(?:tengo|tenemos) (?:mucha |bastante )?hambre|(?:quiero|queremos) comer(?: algo)?|que hambre)(?: que (?:me |nos )?recomiendas?)?$/.test(s)){
    const options=catalog(p).filter(item=>item.label.length<=45&&
      !/\b(?:envio|entrega|domicilio|recargo|servicio|reserva|parqueadero|entrada general|alquiler|hospedaje|precio|tarifa|secreto|contacto|asesor|pago|whatsapp)\b/.test(item.key))
      .slice(0,2).map(item=>item.label);
    return say(options.length===2?'¿Qué se te antoja más, '+new Intl.ListFormat('es',{type:'disjunction'}).format(options)+'?':
      '¡Vamos a elegir algo rico! ¿Buscas algo para ti o para compartir?');
  }
  if(p.returned&&!current&&!history.length&&/^(?:si+|claro|dale|por favor|de una)(?: por favor| porfa)?$/.test(s))
    return say(food&&!differentSector?'¿Te ayudo a elegir algo del menú o tenías otra consulta?':'¿Qué te gustaría que revisemos?');
  const correction=corrections.test(s);
  const lastReservation=history.slice(-6).some(m=>m.role==='user' && tableIntent(words(m.content)));
  if(isArithmetic(question)&&!(current&&/^\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?$/.test(question.trim())))return say('Puedo ayudarte con consultas sobre '+p.name+'. ¿Qué te gustaría saber del negocio?');
  if(isGreeting(question)){
    if(current)return say(isGreeting(history.at(-2)?.content)?
      '¡Hola! Cuando quieras seguimos con la solicitud. También puedes hacerme otra consulta.':'Aquí estoy. '+repeat(current));
    if(/^como vamos$/.test(s)&&hasTopic(history))return null;
    if(isSocial(question))return say(isSocial(history.at(-2)?.content)?
      '¡Todo bien por aquí! ¿Y tú, cómo vas?':'¡Muy bien, gracias! ¿En qué te puedo ayudar?');
    return say('¡Hola! Aquí estoy. ¿En qué te ayudo?');
  }
  if(!hasTopic(history)&&/^(?:cual opcion|de que (?:opcion )?hablas|que hablas|a que te refieres)$/.test(s))
    return say('Perdón por la confusión. ¿Qué te gustaría saber?');
  if(/^(?:bueno|ok|vale|gracias|muchas gracias|listo|de acuerdo|entendido)$/.test(s))
    return say(current?'De acuerdo. '+repeat(current):s.includes('gracias')?'¡Con gusto!':'Aquí sigo si tienes otra consulta.');
  const quote=catalogAnswer(p,history,question);
  if(quote)return typeof quote==='string'?say(plainWhatsApp(quote,p.display_phone)):quote;
  if(correction) {
    const intro='Tienes razón, ya estás en el chat correcto. Disculpa la confusión. ';
    if(current) return say(intro+repeat(current));
    if(canCollect && lastReservation) return say(intro+'Podemos tomar tu solicitud aquí. ¿A nombre de quién sería?',{});
    return say(intro+'¿En qué te puedo ayudar por aquí?');
  }
  if(/^(?:asi no|no asi|eso no|no es eso|asi no era|no me entendiste|no era eso)$/.test(s))
    return say('Disculpa, quiero entenderte bien. ¿Qué necesitas que revise?');
  if(inquiry(history,question)==='menu')return null;
  if(!s||unclear.test(s)) return current?say('Para continuar con la solicitud de mesa, dime un dato más. '+repeat(current)):
      say('Te explico. Puedo ayudarte por aquí con información del negocio. ¿Qué te gustaría saber?');
  if(!canCollect) return null;
  if(current && /^(?:cancelar|cancela|olvidalo|dejalo|ya no|mejor no|no quiero reservar|no gracias|otro tema|salir)$/.test(s))
    return say('Dejamos la solicitud sin enviar. ¿En qué más te ayudo?',null);
  const start=tableIntent(s);
  if(!start&&!current) return null;
  if(current && !start && (/[?¿]/.test(question)||/\b(?:almorzar|precios?|venden|ubicacion|horarios?|tienen|llegar|menu|parqueadero|direccion|abren|atienden)\b/.test(s))) return null;
  const next=extract(question,current,unix);
  const withOrder=Boolean(current&&!current.name&&next.name&&
    /\b(?:necesitamos|necesitariamos|queremos|quisieramos|pedimos|vamos a pedir)\s+\d{1,3} (?!personas?\b|comensales\b|pax\b)[a-z]{3,}/.test(s));
  if(withOrder)next.orderRequested=true;
  const open=missing(next);
  if(!open.length) {
    return {handoff:true,reason:'table',answer:'Tu solicitud de mesa queda pendiente de confirmación por el equipo.\nNombre: '+next.name+
      '\nDía: '+next.date+'\nHora: '+next.time+'\nPersonas: '+next.party+
      (next.orderRequested?'\nEl equipo también debe confirmar el pedido que mencionaste.':'\nTe responderán en este chat para confirmar la disponibilidad.')};
  }
  if(withOrder)return say('Gracias, tengo el nombre y los detalles del pedido. '+repeat(next)+' Así el equipo podrá revisar la mesa y el pedido juntos.',next);
  if(!current&&next.party&&next.date&&!next.name)return say('Entendido, una mesa para '+next.party+(next.party===1?' persona':' personas')+' el '+next.date.replace(/^este /i,'')+'. '+fieldLabels.name,next);
  if(!current&&!Object.keys(next).length) return say('¡Claro! Podemos tomar tu solicitud por aquí. ¿A nombre de quién, para qué día y hora y para cuántas personas? El equipo confirmará la disponibilidad.',next);
  if(current && JSON.stringify(current)===JSON.stringify(next) && !start) return clarify(current);
  return say(repeat(next),next);
}

const appPitch=/\b(?:app|aplicacion|iphone|android|descargar|descarga|play store|app store)\b/;
const escalationText=/\b(?:bandeja|derivar|derivare|transferir|transferire|caso al equipo|pasare tu|te contactara|te llamara|voy a pasar|te paso con)\b/;
function polished(answer,p,menu) {
  const body=plainWhatsApp(answer||'',p.display_phone);
  // An optional channel must never be the only answer to a request for the menu.
  if(!menu)return body;
  return body.split(/(?<=[.!?])\s+|\n+/u).map(s=>s.trim())
    .filter(s=>s&&!appPitch.test(words(s))&&!escalationText.test(words(s))).join(' ').trim();
}

export function afterInference(result,question,p,draft,history=[],overview=false) {
  const key=words(question);
  if(p.photo&&/\b(?:confirmad[oa]|verificad[oa]|recibimos tu pago|pago recibido|te reserve|se reservo|he registrado|he reservado|pago exitoso|pago valido)\b/.test(words(result.answer)))
    return {handoff:true,reason:'media',answer:'Necesitamos revisar esa información. El equipo puede ver tu foto en WhatsApp.'};
  if(!p.photo&&!overview&&!sensitive(question)&&!result.handoff&&result.reason==='reply'&&result.intent){
    const decision=offerReply(p,history,question,result);
    if(decision)return decision;
    if(['accept','decline'].includes(result.intent))return clarify(draft);
  }
  // The router already handled a fresh request for a person. A model
  // prediction alone must not reopen a conversation the team just returned.
  // Agenda handles its own records first. Checking the customer's existing
  // appointment outside Agenda is a new verification, not a request for staff.
  if((p.returned||p.protectReturn)&&result.handoff&&result.reason!=='person'&&/^(?:tengo (?:una )?(?:cita|reserva|turno)|(?:pueden )?verificar mi (?:cita|reserva|turno))$/.test(key))
    return {handoff:true,reason:'question'};
  if((p.returned||p.protectReturn)&&sensitive(question)&&result.reason==='person')return {handoff:true,reason:'staff'};
  if((p.returned||p.protectReturn)&&!sensitive(question)&&(result.handoff||['person','team','policy'].includes(result.reason)||
      escalationText.test(words(result.answer))||/\b(?:te (?:dejo|paso|comunico|conecto|pongo en contacto) con|(?:paso|dejo|envio) tu (?:consulta|mensaje|solicitud)|el equipo (?:te|se))\b/.test(words(result.answer))))
    return {...returnClarification(question,draft,history),rephrase:true};
  if(result.reason==='person'&&/\b(?:no |sin |antes |ya )/.test(key)&&!sensitive(question))return clarify(draft);
  if(result.reason==='person') return {handoff:true,reason:'person'};
  if(result.reason==='policy') return {handoff:true,reason:'staff'};
  if(overview&&!result.handoff&&result.reason!=='team')return say(plainWhatsApp(overviewReply(p,history,result.answer,question),p.display_phone));
  const menu=inquiry(history,question)==='menu';
  const choice=!p.photo&&!sensitive(question)&&!overview?suggestedAnswer(p,result):null;
  const answer=polished(p.photo&&!result.handoff?photoAnswer(p,result,question):choice||result.answer,p,menu);
  if(!result.handoff && !sensitive(question) && (unsupportedAmount(p,answer)||pricesHidden(p)&&unsupportedAmount({},answer)))
    return say(/recomiend|recomend|sugier|aconsej/.test(key)||history.at(-1)?.content.includes('No tengo ese valor confirmado')?
      '¿Qué prefieres? Con una pista sobre lo que buscas puedo recomendarte una opción del catálogo.':
      'No tengo ese valor confirmado. '+offers.team);
  if(!result.handoff&&keywordPrompt(answer))return say(offers.team);
  if(result.reason==='clarify'){
    if(answer && !result.handoff && !escalationText.test(words(answer)) && !appPitch.test(words(answer)))
      return say(answer);
    return menu?say('¿Qué opción te interesa conocer? Puedo darte los detalles por aquí.'):clarify(draft);
  }
  if(menu && (!answer||result.handoff||result.reason==='team'))
    return say('¿Qué opción te interesa conocer? Puedo darte los detalles por aquí.');
  if(!sensitive(question)&&escalationText.test(words(answer))&&!result.handoff)return clarify(draft);
  if(result.handoff || result.reason==='team') {
    if((key.split(' ').length<=4 && !question.includes('?') &&
      !/\b(?:cobro|denuncia|fraude|daño|dano|reclamos?|quejas?|problema|urgente|pedido|reserva|pago|confirmar|cita|humano|persona|asesor|encargado|cancelar|contacto|factura|reembolso|cotizacion|ayuda|emergencia|horario|precio|cuanto|ubicacion|disponibilidad|abierto|direccion|saldo|abren|tienen|envio|respuesta|agente|devolucion)\b/.test(key))) return clarify(draft);
    return {handoff:true,reason:'question'};
  }

  return answer?say(answer):clarify(draft);
}

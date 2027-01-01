import {words,informationRequest} from '../assistant/catalog.mjs';
import {pendingOffer} from '../assistant/offers.mjs';
import {privateMedia} from '../assistant/media-provider.mjs';
import {privateCopy} from '../assistant/customer-copy.mjs';

const invitation=/(?:quieres|deseas|te gustaria|prefieres|te|puedo|podemos) (?:que (?:te )?)?(?:solicitar|reservar|reservemos|reserve|confirmar una reserva|hacer una reserva|agendar|agendemos|agende|separar|apartar|separe)(?: (?:una?|la|el|tu|esa))?(?: |$)/;
const accept=/^(?:si+|si por favor|si gracias|si dale|dale|ok|de acuerdo|por favor|claro|perfecto|hagamoslo|de una|porfa)$/;
const start=/\b(?:(?:quiero|necesito|deseo|quisiera|vamos a) (?:hacer )?(?:una? )?(?:reservar|reserva|agendar|apartar|separar|cita|turno|mesa)|reservame|agendame|reservar|hacer una reserva)\b/;
const clear=/#[a-f0-9]{10}\b|dejé el trámite|sin cambios\. ¿En qué|reserva confirmada|solicitud registrada|cancelación registrada|no quiero reservar|otra reserva|otro tema|empezar de nuevo/iu;
// This is a question, never an assertion of a requirement or availability.
// A tentative weekday from a preceding answer becomes evidence only if
// the customer explicitly agrees with the new question.
export function bookingOffer(history,raw){
  const s=words(raw).replace(/\breserv+ar+\b/g,'reservar');
  if(/\bnecesito\b/.test(s)&&!/[?¿]/.test(raw))return;
  if(!/\b(?:debo|deberia|necesit[ao]|necesari[ao]|obligatori[ao]|hace falta|hay que|tengo que|conviene|recomienda[s]?)\b/.test(s)||
    !/\b(?:reserva\w*|agendar|apartar|separar|pedir cita|sacar turno)\b/.test(s)||
    /\b(?:no|cancelar|cambiar|pagar|pagos?|anticipo|deposito|precio|costo|equipo|persona|asesor|ya tengo|mi reserva)\b/.test(s))return;
  const recent=history.slice(Math.max(history.findLastIndex(m=>clear.test(m.content))+1,history.length-5));
  const hint=recent.findLast(m=>m.role==='assistant'&&/\b(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/.test(words(m.content)));
  const names=[...new Set(words(hint?.content||'').match(/\b(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)\b/g))];
  const arrival=recent.findLast(m=>m.role==='user'&&/^(?:voy|vamos|ire|llego|llegamos|seria) a las? \d{1,2}$/.test(words(m.content)));
  const day=names.length===1?names[0].replace(/^sabados?$/,'sábado').replace(/^domingos?$/,'domingo').replace('miercoles','miércoles'):'';
  const when=day&&arrival?' para el '+day+' '+words(arrival.content).replace(/^\w+ /,''):'';
  return 'Si quieres asegurar tu lugar, puedo revisar la disponibilidad. ¿Quieres reservar'+when+'?';
}
const evidence=(value,rows)=>typeof value==='string'&&value.trim()&&value.length<=110&&
  !privateCopy(value)&&!privateMedia(value)&&!/[¿?\n#$]/.test(value)&&
  rows.some(m=>(' '+words(m.content)+' ').includes(' '+words(value)+' '))?value.trim():'';

// A yes can start a draft only when the immediately preceding question
// actually offered a booking. Past text can never authorize a write.
export function dialogue(history,raw){
  const last=history.at(-1),s=words(raw);
  if(!last||last.role!=='assistant'||privateMedia(raw)||/#[a-f0-9]{10}\b/i.test(raw))return;
  const proposal=last.content.trim().match(/(?:^|¿)([^?¿\n]+)\?$/u)?.[1]||'';
  const accepted=accept.test(s)&&!/[?¿]/.test(raw)&&!pendingOffer(history)&&invitation.test(words(proposal))&&
    !/\b(?:equipo|persona|asesor|precio|cancelar|consultar|revisar|ya tienes|modificar)\b/.test(words(proposal));
  const requested=start.test(s)&&!/\b(?:no|sin|obligatori\w*|debo|deberia|como|necesario|otra|nueva|cancelar|antes|si hay|cambiar)\b/.test(s);
  if(!accepted&&!requested)return;
  const turns=history.slice(history.findLastIndex(m=>clear.test(m.content))+1)
    .filter(m=>!privateMedia(m.content)&&!privateCopy(m.content))
    .map(m=>({role:m.role,content:m.content.replace(/\S+@\S+|\+?\d[\d .()-]{6,}\d/g,'[dato]').slice(0,950)}));
  if(!turns.length||!accepted&&!turns.some(m=>/\b(?:personas?|noches?|somos|a las?|nombre|lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana|quiero|prefiero|elijo)\b/.test(words(m.content))))return;
  return {accepted,turns,proposal:accepted?proposal:'',check:{recuperar:true,conversacion:turns,peticion:raw.slice(0,400)}};
}

export function priorFacts(context,result){
  const {turns,proposal}=context;
  const user=turns.filter(m=>m.role==='user');
  // Only a selected recommendation may become a requested detail. Generic
  // interest, browsing and quantities in the product catalog are not fields.
  const chosen=turns.some((m,i)=>m.role==='user'&&!/\b(?:no|quizas|cuanto cuesta)\b/.test(words(m.content))&&
    /\b(?:quiero|elijo|prefiero|dame|me quedo con|incluye|traeme|pidamos|llevamos|esa misma)\b/.test(words(m.content))&&
    (i>0||!informationRequest(m.content)));
  const selected=chosen?evidence(result?.producto,turns):'';
  const parts={product:selected,proposal};
  const previous=turns.findLastIndex(m=>m.role==='assistant'&&/nombre de qui[eé]n|qu[eé] nombre/i.test(m.content));
  const reply=turns[previous+1];
  if(previous>=0&&reply?.role==='user'&&!informationRequest(reply.content))parts.name=reply.content;
  for(const field of ['fecha','hora','cantidad','nombre']){
    const source=field==='nombre'||field==='cantidad'?user:[...user,...(proposal?[{content:proposal}]:[])];
    const literal=evidence(result?.[field],source);
    if(literal)parts[field]=literal;
  }
  // Offline recovery only uses customer statements and the accepted question.
  if(!parts.cantidad)parts.cantidad=user.findLast(m=>/\b(?:personas?|comensales|noches|somos)\b/.test(words(m.content)))?.content;
  if(!parts.hora)parts.hora=user.findLast(m=>/\b(?:voy|vamos|llego|llegamos|seria|mejor|prefiero|ire|iremos) a las? \w+/.test(words(m.content)))?.content;
  if(!parts.fecha)parts.fecha=user.findLast(m=>!informationRequest(m.content)&&
    /\b(?:el |este |para |vamos |voy )(lunes|martes|miercoles|jueves|viernes|sabado|domingo|manana)\b/.test(words(m.content)))?.content;
  return parts;
}

import { words } from '../presentation/assets/price-lines.mjs';

// Only a question Lúmina just asked can give a short answer a meaning.
// Never scan older turns, the business sheet or a customer's quoted text.
export const offers={
  team:'¿Quieres que el equipo lo revise contigo?',
  prices:'¿Quieres ver los precios?',
  more:'¿Te muestro la siguiente parte de la lista?',
};

export function pendingOffer(history){
  const last=history.at(-1);
  if(last?.role==='assistant')return offeredQuestion(last.content);
}

export function offeredQuestion(body){
  // Also recognize an explicit offer to ask the team in the model's own words.
  if(/¿(?:quieres|deseas|prefieres|te gustar[ií]a) que (?:lo |se lo )?(?:consulte|pregunte|confirme|revise) (?:al|con el) equipo\?\s*$/iu.test(body))return 'team';
  if(/¿(?:quieres|deseas|te gustar[ií]a|prefieres) (?:ver|conocer|consultar|saber) (?:los |sus )?(?:precios|valores|costos|tarifas)\?\s*$/iu.test(body))return 'prices';
  return Object.keys(offers).find(key=>body.trimEnd().endsWith(offers[key]));
}

const yes=/^(?:(?:si+|claro|dale|de una|ok(?:ay)?|bueno|de acuerdo|adelante|perfecto|por supuesto|hazlo|esta bien|me parece bien|por favor|porfa|porfis|plis)(?: |$)){1,4}(?:gracias)?$/;
const decline=/^(?:no+|mejor no|ahora no|por ahora no|no hace falta|dejalo|paso)(?: muchas gracias| gracias| por favor| porfa)?$/;
const check=/^(?:(?:si+|claro|dale|por favor|porfa) )?(?:preguntales|preguntale|consultalo|consultales|averiguame|averigualo|que lo revisen|que lo vea el equipo|pasame con ellos)(?: por favor| porfa| gracias)?$/;
const see=/^(?:(?:si+|dale|claro|por favor) )?(?:muestrame(?:los)?|ensenamelos|pasamelos|mandamelos|compartemelos|a ver|quiero verlos|enviamelos)(?: por favor| porfa| gracias)?$/;

// Fast path for ordinary replies. Less literal responses are classified in
// the existing inference call, with the same scope and refusal checks.
export function offerChoice(history,question,intent){
  const offer=pendingOffer(history);
  if(!offer)return;
  const s=words(question);
  if(decline.test(s))return 'decline';
  if(!s||/\b(?:no|nunca|sin|tampoco|pero|despues|quizas|tal vez|ya hable|ya pedi|si es que|si pueden|si hay)\b/.test(s))return;
  if(yes.test(s)&&!/[¿?]/.test(question))return offer;
  if(offer==='team'?check.test(s):see.test(s))return offer;
  if(intent==='decline')return 'decline';
  if(intent==='accept'&&!/[¿?\n]/.test(question)&&!/\b(?:reserv\w*|cita|turno|confirm\w*|pago|cancel\w*|precio\w*|cuanto|horario\w*)\b/.test(s))return offer;
}

// An older business sheet or an old assistant turn can still contain
// instructions for typing a keyword. Do not pass those back to customers.
export function keywordPrompt(text){
  return /\b(?:escrib\w*|respond\w*|contest\w*|digit\w*|tecle\w*|envia(?:me|nos|r)?|manda(?:me|nos|r)?|di|dime|decir\w*|pon) (?:(?:aqui|con|solo|exactamente|la palabra|el texto|un mensaje con) ){0,3}(?:asesor(?:a)?|precios|mas)\b/.test(words(text));
}

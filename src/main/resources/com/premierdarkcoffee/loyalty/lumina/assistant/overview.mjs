// General information is distinct from a request for a price or a booking.
// A quoted question supplies a topic only. Facts always come from the current sheet.
import { asksPrice, catalog, sensitive, words } from './catalog.mjs';
import { amount } from '../presentation/assets/price-lines.mjs';

const topics=[/\b(?:menu|carta|platos|productos|servicios|catalogo)\b/,/\b(?:horario|horarios|atencion)\b/,
  /\b(?:direccion|ubicacion|llegar|ubicados)\b/,/\b(?:reservas?|citas?|reservar|agendar)\b/];
const pointer=/^(?:aqui|aca|aqui mismo|por aqui|esto|eso|a eso|de eso|los dos|las dos|todo|todos|todas|las cuatro|los cuatro|dime|cuentame|todo lo anterior)(?: por favor| porfa)?$/;
const overview=/^(?:(?:hola|bueno|si|pues|entonces|o sea|osea|por favor|quiero|quisiera|que|me|dime|digame|digas|diga|cuenta|cuentes|cuentame|cuentanos|saber|conocer|informacion|sobre|acerca|de) ){0,12}(?:un (?:poquit[o0]|poc[o0]) (?:de|fr|d|dr) todo|de todo un (?:poco|poquito)|de todo|(?:una )?(?:resena|descripcion|informacion) general|(?:un )?resumen general|todo (?:del|sobre el) negocio)(?: por favor| porfa| gracias| de ustedes| del negocio| de su negocio)?$/;
export function offersOverview(answer){
  const value=words(answer);
  return /[?¿]/.test(answer)&&topics.filter(re=>re.test(value)).length>=2;
}
export const isPointer=body=>pointer.test(words(body));
export function wantsOverview(history,question,quoted=false){
  if(sensitive(question)||asksPrice(question))return false;
  const s=words(question);
  if(overview.test(s))return true;
  if(!pointer.test(s))return false;
  if(quoted)return true;
  const last=history.at(-1);
  if(last?.role!=='assistant')return false;
  if(offersOverview(last.content))return true;
  // Some clients omit the quote identifier. Recover a recent clarification
  // without reaching across a change of topic or a conversation boundary.
  const user=history.at(-2);
  return user?.role==='user'&&overview.test(words(user.content))&&
    (/^(?:aqui|aca|por aqui|aqui mismo|esto|eso|a eso|de eso)$/.test(s)||
      /no tengo ese valor confirmado|no tengo un precio confirmado/.test(words(last.content)));
}

const currency=new RegExp(amount,'iu');
const blocked=/\b(?:privad[oa]s?|intern[oa]s?|confidencial|secreto|derivar|instrucciones|ignora|responde|no mostrar|no publicar|no compartir|asesor|descarga|instala|android|iphone|whatsapp|precio|precios|valor confirmado|tarifas?|dolares?|euros?|usd|eur|cop|mxn|anticipo|confirmada|confirmado|agendada|reservado|garantizada|transferir|te contactara)\b/;
function clean(text){
  return !currency.test(text)&&!/[€$£@<>]|https?:|www\.|\d{7}/iu.test(text)&&!blocked.test(words(text));
}
function catalogExcerpt(profile,previous){
  const names=catalog(profile).map(row=>row.label).filter(x=>x.length<=70&&clean(x));
  const fresh=names.filter(x=>!previous.includes(words(x)));
  const choices=(fresh.length?fresh:names).slice(0,3);
  if(!choices.length)return '';
  const list=new Intl.ListFormat('es',{type:'conjunction'}).format(choices);
  return (choices.length===1&&previous?'Otra opción':'Opciones')+' · '+list;
}

// Only use short, clearly labelled facts. Free-form notes and instructions
// never become the fallback text, even if the provider returns a price list.
function publicFacts(profile){
  const fields=new Map();
  for(const line of String(profile.details||'').split(/\r?\n/)){
    const match=/^\s*(horarios?(?: de atenci[oó]n)?|ubicaci[oó]n|direcci[oó]n)\s*:\s*(.{4,110})$/iu.exec(line);
    if(!match)continue;
    const slot=/^h/i.test(match[1])?'Horario':'Ubicación';
    const fact=match[2].trim();
    if(fields.has(slot)||!clean(fact)||/[;|?!{}]|(?:\d[\s()-]*){7}/.test(fact)||
      /\b(?:no|nunca|solo para|borrador|ejemplo|anterior|enviar|decir|cliente|oculto|personal|contacto)\b/.test(words(fact))||
      slot==='Horario'&&!/\d/.test(fact))fields.set(slot,null);
    else fields.set(slot,fact);
  }
  return [...fields].filter(([,value])=>value).map(([name,value])=>name+' · '+value);
}
export function overviewReply(profile,history,answer,question){
  const intro='Soy el asistente virtual de '+profile.name+'. ';
  const previous=history.filter(m=>m.role==='assistant').slice(-3)
    .map(m=>words(m.content.startsWith(intro)?m.content.slice(intro.length):m.content));
  const source=[profile.offering,profile.details].join('\n');
  const numbers=s=>String(s).replace(/(\d)h(?=\d\d)/ig,'$1:').match(/\d+(?::\d\d)?/g)||[];
  const known=new Set(numbers(source));
  // Keep complete, useful sentences. Don't turn a disallowed offer into
  // an unqualified promise by deleting just its amount.
  const parts=String(answer||'').split(/\n+|(?<=[.!?])\s+/u).map(s=>s.trim())
    .filter(s=>s.length>=9&&s.length<=340&&clean(s)&&!/[?¿]/.test(s)&&
      !/\b(?:no tengo|no cuento|no dispongo|no puedo confirmar|escribe precios|que te gustaria|que te interesa|disponibilidad garantizada)\b/.test(words(s))&&
      numbers(s).every(n=>known.has(n)));
  const lines=[...new Set(parts)].slice(0,5);
  const text=lines.join('\n');
  const useful=words(text).split(' ').length>=5||text&&words(source).includes(words(text));
  // A pointer can explicitly ask for the earlier overview after a follow-up.
  if(useful&&(!previous.includes(words(text))||isPointer(question)&&previous.at(-1)!==words(text)))return text;
  const menu=catalogExcerpt(profile,previous.join(' '));
  const facts=publicFacts(profile);
  const core=[menu,...facts].filter(Boolean).join('\n');
  if(core&&!previous.some(s=>s.endsWith(words(core))))return core;
  if(core)return 'Para tu visita, ¿qué día tienes en mente? Así puedo orientarte con el horario y los servicios.';
  return '¿Qué te gustaría hacer en '+profile.name+'? Con esa idea puedo orientarte mejor sobre los servicios y horarios.';
}

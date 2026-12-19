// Customer turns can filter the owner's published information, never supply an amount.
export const words = text => String(text||'').normalize('NFD').replace(/\p{M}/gu,'')
  .toLocaleLowerCase('es').replace(/[^\p{L}0-9]+/gu,' ').trim();
const normalize = text => words(text)
  .replace(/\b(los|el|un|sus|mis|y)?p\s*re\s*(?:ci|si)\s*os?\b/g,'$1 precios')
  .replace(/\b(?:preicos?|precos?|prescios?)\b/g,'precios')
  .replace(/\s+/g,' ').trim();
const money = '(?:[0-9]{1,7}(?:[.,][0-9]{1,2})?)';
const currency = '(?:US\\$|\\$|USD|EUR|€|COP|MXN|PEN|S\\/|ARS|CLP)';
const amount = '(?:'+currency+'\\s*'+money+'|'+money+'\\s*(?:'+currency+'|d[oó]lares?|euros?))';
const format = new RegExp('^(.{1,100}?)(?:\\s*(?:\\||:|[–—-])\\s*|\\s+(?:(?:a|cuesta|vale|por)\\s+)?)'+
  '((?:(?:desde|a partir de)\\s+)?'+amount+'(?:\\s*(?:a|–|-)\\s*'+amount+')?'+
  '(?:\\s*(?:c\\/u|(?:por |/|cada |al )(?:persona|unidad|hora|d[ií]a|mes|noche|sesi[oó]n|kg|año)))?)\\.?$','iu');
const privateTerms = /\b(?:anticipo|minimo de compra|descuento|intern[oa]s?|privad[oa]s?|ejemplo|oculto|anterior|antes|caducad[oa]|promocion vencida|valido hasta|valida hasta|antes de|visita la app|descarga la app|no (?:mostrar|publicar|compartir|decir|dar|informar)|instrucciones|cliente dice|ignora|responde|confidencial|costo de compra)\b/;
export function catalog(profile) {
  const items=new Map(),conflict=new Set();
  for(const field of [profile.offering,profile.details]){
    for(const raw of String(field||'').split(/[\n;]+/)){
      const line=raw.replace(/^\s*(?:[-•*]+|\d+[.)]\s)\s*/u,'').trim();
      if(!line || line.length>180)continue;
      const m=format.exec(line);
      if(!m)continue;
      const label=m[1].trim(),key=words(label);
      if(!/\p{L}/u.test(label)||/[|:$€=?<>@\[\]]|\d{7,}/.test(label)||privateTerms.test(key))continue;
      if(items.has(key)&&items.get(key).price!==m[2])conflict.add(key);
      items.set(key,{key,label,price:m[2]});
    }
  }
  for(const key of conflict)items.delete(key);
  return [...items.values()];
}

const hi=/^(?:(?:he+y+|ey+|hola+|holi+s*|alo+|buenas?|buenos dias|buen dia|buenas tardes|buenas noches|sigues ahi|estas ahi|me escuchas|hay alguien ahi|hello|hi)(?: |$)){1,6}$/;
const social=/^(?:(?:hola+|he+y+|buenas) )?(?:como estas?|como les va|como estan|que tal|como te va|que mas|como andas)$/;
export const isGreeting=q=>hi.test(words(q))||social.test(words(q));
export const isSocial=q=>social.test(words(q));
export const isArithmetic=q=>/^(?:(?:hola|oye|hey)[ ,!]+)?[¿¡ ]*(?:(?:cu[aá]nto (?:es|da|suma|son|ser[ií]a)|calcula(?:me)?|resuelve|dime cu[aá]nto es)\s*)?[-+]?\d+(?:[.,]\d+)?(?:\s*(?:[+×÷*/x−-]|m[aá]s|menos|por|entre)\s*\d+(?:[.,]\d+)?)+[ ?=!.]*$/iu.test(String(q).trim());
const prices=/\b(?:precios|tarifas?|valores|que valor tiene|cuanto (?:me |nos |se |les )?(?:cuesta[n]?|vale[n]?|cobran?|sale[n]?|costaria[n]?|es el valor)|a como|costos?|valor (?:de|del)|lista de precios|cuestan?)\b/;
const menu=/\b(?:menus?|carta|catalogo|lista de (?:productos|servicios))\b/;
const brief=/^(?:un resumen|resumelo|resumen|mas corto|en resumen|resume|resumido|mas breve)(?: por favor)?$/;
const followWords=new Set(('pero no y si mejor quiero dimelos damelos envialos escribelos aqui mismo en este el chat whatsapp por favor aca los ver dime me puedes decir mandar pasar eso asi ahora directo directamente que app sin la das digas desde descargar tengo iphone android mas todos las dame solo entonces').split(' '));
const insist=s=>/\b(?:aqui|aca|chat|whatsapp|dimelos|damelos|escribelos|envialos|directamente|app|iphone|android|todos)\b/.test(s)&&s.split(' ').every(t=>followWords.has(t));
const issue=/\b(?:quejas?|reclamos?|reclamar|denuncia|fraude|emergencia|urgente|reembolso|devolver|devolucion|cobraron|cobro (?:doble|indebido)|pague|cancelar|anular|confirmo|confirmar|reprogramar|agendar|reservame|demandar|factura|accidente|alergia|intoxicacion)\b/;
export const asksPrice=q=>prices.test(normalize(q));
export const sensitive=q=>issue.test(words(q));
const listNext=/^(?:mas|mas precios|otros precios|siguiente|siguiente pagina|ver mas|los demas|continua|el resto)$/;
const stop=new Set((
  'a aca ahi al algo algun alguna algunos app aplicacion aqui asi buenas catalogo carta chat como con costo costos cual cuales cuanto cuantas cuantos cuesta cuestan '+
  'da dame dar darme de decime decir decirme del den detalles dice dices digame digan digas dime dimelos e el en envia enviar enviame enviarme es esa ese esos esta este esto estan estoy '+
  'favor gracias hay hola informacion interesa interesan iphone la las lista listado los mandar mandame mas me menu menus mi mismo mostrar muestrame necesito no nos ofrecen o '+
  'para pasar pasame pasas por podria podrias precios producto productos puedo puedes que queria quiero saber se servicio servicios si sin solo son su sus tambien tarifa tarifas tienen tiene tengo tienes '+
  'toda todas todo todos tu un una uno ustedes vale valen valor valores ver whatsapp y ya consultar sale salen cobran cobra cobrar costaria costarian opciones proporcioname directamente quisiera pero das pasarian pasarias podrian porfa porfis fis plis please cada muestras envias mandas envien envianos diganme denme escriban indiquen indica muestren muestres darian pido mejor proporcionas decirnos mostrarme compartes compartir compartirme favorcito actualmente'
).split(' '));
// Strip a conversational lead-in, not an arbitrary product token (e.g. "Pro").
const offeringQuestion=/\b(?:pro )?que (?:es lo que )?(?:(?:productos|servicios|platos|me|nos) )?(?:vendes|venden|vende|ofreces|ofrecen|ofrece)\b/;
const terms=s=>s.replace(offeringQuestion,' ').split(' ').filter(t=>t&&!stop.has(t));
const generalOffer=s=>offeringQuestion.test(s)&&!terms(s).length;
const root=t=>t.length>4?t.replace(/s$/,''):t;
function subset(items,keys){
  return items.filter(row=>{
    const name=row.key.split(' ').map(root);
    return keys.every(t=>name.includes(root(t)));
  });
}
function previous(history){
  const last=history.at(-1);
  if(last?.role==='assistant'&&(/(?:^|\n|\. )(?:Precios \(\d+\/\d+\)|Estos son los precios que tengo disponibles)(?:\n|$)/.test(last.content)||
    /^.{1,180} — (?:(?:desde|a partir de) )?(?:[$€]|USD|\d)/.test(last.content)))
    return {kind:'price',s:normalize(history.findLast(h=>h.role==='user')?.content)};
  const users=history.filter(h=>h.role==='user').slice(-4).reverse();
  for(const h of users){
    const s=normalize(h.content);
    if(sensitive(s))return null;
    if(prices.test(s))return {kind:'price',s};
    if(menu.test(s)||generalOffer(s))return {kind:'menu',s};
    if(!brief.test(s)&&!listNext.test(s)&&!insist(s)&&!isGreeting(s))return null;
  }
  return null;
}
export const acceptsPrices=(history,q)=>/^si(?: por favor)?$/.test(normalize(q))&&history.at(-1)?.role==='assistant'&&history.at(-1).content.endsWith('¿Quieres ver los precios?');
export function inquiry(history,question){
  const s=normalize(question);
  if(!s||issue.test(s))return null;
  const prev=previous(history);
  if(listNext.test(s)&&/^Precios \(\d+\/\d+\)/m.test(history.at(-1)?.content||''))return 'price';
  const otherTopic=/\b(?:ubicacion|direccion|horarios?|atienden|abren|cierran|local|telefono|parqueadero|contacto|formas? de pago|pedido|reservas?|citas?|envios?|domicilio)\b/.test(s);
  const continuation=prev && !otherTopic && (insist(s)||brief.test(s)||listNext.test(s)||/^(?:y (?:el|la|los|las|cuanto)|cuanto|cuanto es|que valor|y ese|y esa)\b/.test(s));
  if(prices.test(s)||acceptsPrices(history,question)||prev&&/^(?:y )?(?:cuanto|que valor)(?: es| tiene)?$/.test(s))return 'price';
  if(menu.test(s)||generalOffer(s))return 'menu';
  return continuation?prev.kind:null;
}

export function needsPriceTeam(p){
  return String(p.escalation||'').split(/[.;\n]/).some(line=>{
    const rule=normalize(line);
    return /\b(?:precios|tarifas?|costos?|valores)\b/.test(rule) &&
      !/\b(?:no|excepto|salvo|sin|falt\w+|desconoc\w+|especiales?|negoci\w+|personalizad\w+|fuera|descuentos?|reclamos?|quejas?)\b/.test(rule) &&
      (/^(?:(?:consultas?|preguntas?) (?:de|sobre|por) (?:los |las )?)?(?:precios|tarifas?|costos?|valores)$/.test(rule)||
       /\b(?:deriv\w*|pasar|pasa|transferir|redirig\w*|transfier\w*|escal\w+|asesor|equipo|humano|persona)\b/.test(rule));
  });
}

// Never use the customer's suggested amount or an earlier chat as a price source.
export function unsupportedAmount(p,answer){
  const amounts=value=>Array.from(String(value).matchAll(new RegExp(amount,'giu')),
    m=>m[0].toLowerCase().replace(/\s+/g,'').replace(',','.'));
  const found=amounts(answer);
  if(!found.length)return false;
  const known=new Set(amounts([p.offering,p.details].join('\n')));
  return found.some(m=>!known.has(m));
}

const pageSize=8;
function pricePage(rows,page){
  const pages=Math.ceil(rows.length/pageSize);
  const head=pages>1?'Precios ('+page+'/'+pages+')':'Estos son los precios que tengo disponibles';
  return head+'\n'+rows.slice((page-1)*pageSize,page*pageSize).map(x=>'• '+x.label+' — '+x.price).join('\n')+
    (page<pages?'\nEscribe MÁS para ver los siguientes.':'');
}
const noPrices='Todavía no tengo precios confirmados para darte por aquí. Si quieres consultarlos con el equipo en este chat, escribe «asesor».';
const notListed='No tengo un precio confirmado para esa opción. Escribe «precios» para ver la lista disponible o «asesor» para consultarlo con el equipo.';

export function catalogAnswer(p,history,question){
  const s=normalize(question);
  let kind=inquiry(history,question);
  const prior=previous(history);
  if(!kind && prior?.kind!=='price')return;
  const rows=catalog(p);
  const followItem=!kind&&prior?.kind==='price'&&!issue.test(s)&&!isGreeting(s)&&terms(s).length&&
      (subset(rows,terms(s)).length||/^(?:y )?(?:la |el )?para 2$/.test(s));
  if(followItem)kind='price';
  if(!kind)return;
  if(kind==='menu'){
    if(!rows.length||terms(s).length&&!brief.test(s))return;
    if(brief.test(s))return 'En resumen, ofrecemos '+rows.slice(0,3).map(x=>x.label).join(', ')+'.';
    const n=6;
    return 'Estas son algunas opciones de '+p.name+'\n'+rows.slice(0,n).map(x=>'• '+x.label).join('\n')+
      '\n'+(rows.length>n?'Tengo más opciones. ':'')+'¿Quieres ver los precios?';
  }
  if(needsPriceTeam(p))return {handoff:true,reason:'staff'};
  const last=history.filter(x=>x.role==='assistant').at(-1)?.content||'';
  if(!rows.length || /\b(?:no (?:dar|mostrar|indicar|informar|publicar|compartir|enviar|decir|se dan|se comparten) (?:los )?precios|precios (?:solo|unicamente) (?:en|por))\b/.test(normalize([p.offering,p.details].join(' ')))){
    if(/\breserv(?:ar|a|as)\b/.test(s))return; // Booking fees and conditions need the full approved policy.
    if(last.endsWith(noPrices))return 'Entiendo que quieres los valores aquí mismo. No tengo una tarifa publicada. Si escribes «asesor», el equipo podrá atenderte por este chat.';
    if(prior?.kind==='price' && last.includes('«asesor»'))return 'Todavía no puedo confirmar el importe. Puedo darte más detalles de las opciones o pasarte con el equipo si escribes «asesor».';
    return noPrices;
  }
  const marker=last.match(/Precios \((\d+)\/(\d+)\)/);
  if(marker&&listNext.test(s)&&+marker[1]<+marker[2]&&+marker[2]===Math.ceil(rows.length/pageSize))return pricePage(rows,+marker[1]+1);
  let keys=terms(s);
  if(brief.test(s))return 'En resumen\n'+rows.slice(0,3).map(x=>'• '+x.label+' — '+x.price).join('\n');
  if(listNext.test(s)||insist(s))keys=[];
  if(!keys.length && prior?.kind==='price' && !prices.test(s) && insist(s) && !/\btodos\b/.test(s))keys=terms(prior.s);
  if(/\b(?:lista|menu|carta|catalogo|todos|todas|platos|productos|servicios|precios)\b/.test(s)){
    keys=keys.filter(t=>!['productos','servicios','platos','plato','vigentes','disponibles','actualizados'].includes(t));
    // A full price list is generic. "Plan completo" is a specific presentation.
    if(keys.length===1 && ['completo','completa'].includes(keys[0]) &&
        (/\b(?:lista|menu|carta|catalogo)\b/.test(s)||!subset(rows,keys).length))keys=[];
  }
  if(!keys.length&&/\b(?:cuanto cuesta|cuanto vale|que precio tiene|cuanto sale|cuanto es)\b/.test(s)){
    const before=history.filter(h=>h.role==='user').at(-1);
    if(before && !isGreeting(before.content) && !isArithmetic(before.content)){
      const hints=terms(normalize(before.content));
      keys=hints.filter(t=>subset(rows,[t]).length);
      if(!keys.length && hints.length && !menu.test(normalize(before.content)) && !generalOffer(normalize(before.content)))return notListed;
    }
  }
  let picked=keys.length?subset(rows,keys):rows;
  if(!picked.length && /\bpara 2\b/.test(s) && keys.filter(k=>k==='2').length===1){
    picked=subset(rows,keys.map(k=>k==='2'?'dos':k)).filter(row=>/\bpara dos\b/.test(row.key));
  }
  if(followItem && picked.length>1){
    // A short reply can select a presentation of the last product. Amounts
    // always come from the current profile, even if the old reply has changed.
    const narrowed=picked.filter(row=>last.includes(row.label+' — '));
    if(narrowed.length)picked=narrowed;
  }
  if(!picked.length)return notListed;
  if(picked.length===1)return picked[0].label+' — '+picked[0].price+'.';
  if(keys.length&&picked.length>pageSize)return '¿Qué presentación prefieres? '+picked.slice(0,4).map(x=>x.label).join(', ')+'.';
  return pricePage(picked,1);
}

export function catalogView(sheet){
  return {entries:catalog(sheet).map(row=>row.label+' — '+row.price),team:needsPriceTeam(sheet)};
}

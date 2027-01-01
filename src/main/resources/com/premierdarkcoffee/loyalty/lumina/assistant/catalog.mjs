// Customer turns can filter the owner's published information, never supply an amount.
import { amount, priceLines, words } from '../presentation/assets/price-lines.mjs';
import { offers, offerChoice, pendingOffer } from './offers.mjs';
export { words };
const normalize = text => words(text)
  .replace(/\b(los|el|un|sus|mis|y)?p\s*re\s*(?:ci|si)\s*os?\b/g,'$1 precios')
  .replace(/\b(?:preicos?|precos?|prescios?)\b/g,'precios')
  .replace(/\s+/g,' ').trim();
export const catalog=profile=>priceLines(profile).items;
export const recommendable=p=>catalog(p).filter(row=>!/\b(?:recargo|anticipo|pago|whatsapp)\b/.test(row.key));

const hi=/^(?:(?:he+y+|ey+|hola+|holi+s*|alo+|buenas?|buenos dias|buen dia|buenas tardes|buenas noches|sigues ahi|estas ahi|me escuchas|hay alguien ahi|hello|hi)(?: |$)){1,6}$/;
const social=/^(?:(?:hola+|he+y+|buenas) )?(?:como estas?|como les va|como estan|que tal|como te va|que mas|como andas|como vamos|como va todo|que tal todo|todo bien)$/;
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
const listNext=/^(?:(?:dame|muestrame|ensename|pasame|quiero ver|y) )?(?:mas|mas precios|otros precios|siguiente|siguiente pagina|ver mas|los demas|continua|el resto|las demas|los que faltan|lo que sigue|los siguientes)(?: por favor| porfa)?$/;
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
export function inquiry(history,question){
  const s=normalize(question);
  if(!s||issue.test(s))return null;
  const prev=previous(history);
  if(listNext.test(s)&&/^Precios \(\d+\/\d+\)/m.test(history.at(-1)?.content||''))return 'price';
  const otherTopic=/\b(?:ubicacion|direccion|horarios?|atienden|abren|cierran|local|telefono|parqueadero|contacto|formas? de pago|pedido|reservas?|citas?|envios?|domicilio)\b/.test(s);
  const continuation=prev && !otherTopic && (insist(s)||brief.test(s)||listNext.test(s)||/^(?:y (?:el|la|los|las|cuanto)|cuanto|cuanto es|que valor|y ese|y esa)\b/.test(s));
  if(prices.test(s)||['prices','more'].includes(offerChoice(history,question))||prev&&/^(?:y )?(?:cuanto|que valor)(?: es| tiene)?$/.test(s))return 'price';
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
    m=>m[0].toLowerCase().replace(/\s+/g,'').replace(',','.').replace(/\.([0-9])0(?!\d)/,'.$1').replace(/\.0(?!\d)/,''));
  const found=amounts(answer);
  if(!found.length)return false;
  const known=new Set(amounts([p.offering,p.details].join('\n')));
  return found.some(m=>!known.has(m));
}

// A model can select rows, never write their prices. Use the current approved
// presentation, including conditions such as "desde" and "por sesión".
export const suggestionsFor=p=>p.photo||pricesHidden(p)||needsPriceTeam(p)?[]:recommendable(p).slice(0,80);
function selectedRows(p,ids){
  if(!Array.isArray(ids)||!ids.length||ids.length>3)return;
  const options=suggestionsFor(p);
  if(ids.some(i=>!Number.isInteger(i)||i<1||i>options.length))return;
  return [...new Set(ids)].map(i=>options[i-1]);
}
export function suggestedAnswer(p,result){
  if(result.handoff||result.reason!=='reply')return;
  const picks=selectedRows(p,result.suggestions);
  if(!picks)return;
  const lines=picks.map(x=>x.label+' — '+x.price);
  const intro=result.answer.trim();
  const unsafe=new RegExp(amount,'iu').test(intro)||/[$€£]|\b\d+[.,]\d\d\b/.test(intro)||
    /\b(?:confirmad[ao]|anotad[ao]|agregad[ao]|reservad[ao]|disponibilidad garantizada|he (?:anadido|incluido|guardado))\b/.test(words(intro));
  return [!unsafe&&intro?intro:picks.length===1?'Te recomiendo esta opción.':'Te recomiendo estas opciones.',...lines].join('\n');
}

// A question can arrive without punctuation, even after selecting “Detalle”.
// This is the offline safety net for the semantic classifier in the wizard.
export function informationRequest(raw){
  const s=words(raw);
  return /[¿?]/.test(raw)||/\b(?:recomiendame|recomiendanos|aconsejame|sugiereme|que (?:me |nos )?(?:sugiere[ns]?|recomienda[ns]?|ofrece[ns]?|tiene[ns]?|puedo|podria)|(?:que|cuales|cuantos) (?:\w+ ){1,4}(?:hay|ofrece[ns]?|tiene[ns]?|puedo|podria|manejan|incluyen?|cuestan?|venden)|(?:me |nos )?(?:puedes|podrias) (?:decir|mostrar|pasar|enviar|recomendar)\w*|quiero saber|dime (?:que|si|cual|como|cuanto)|muestrame|cuentame|cuanto (?:cuesta|sale|vale))\b/.test(s);
}

const pageSize=8;
function pricePage(rows,page){
  const pages=Math.ceil(rows.length/pageSize);
  const head=pages>1?'Precios ('+page+'/'+pages+')':'Estos son los precios que tengo disponibles';
  return head+'\n'+rows.slice((page-1)*pageSize,page*pageSize).map(x=>'• '+x.label+' — '+x.price).join('\n')+
    (page<pages?'\n'+offers.more:'');
}
const noPrices='Todavía no tengo tarifas publicadas. '+offers.team;
export const notListed='No tengo un precio confirmado para esa opción. '+offers.team;
function unavailable(last){
  if(last.endsWith(noPrices))return 'Entiendo que quieres saber cuánto cuesta. Me falta ese dato. '+offers.team;
  if(last.endsWith(offers.team))return 'El equipo puede verificar el valor por aquí. '+offers.team;
  return noPrices;
}

export const pricesHidden=p=>/\b(?:no (?:dar|mostrar|indicar|informar|publicar|compartir|enviar|decir|se dan|se comparten) (?:los )?precios|precios (?:solo|unicamente) (?:en|por))\b/.test(normalize([p.offering,p.details].join(' ')));

// The model identifies the intent and row numbers only. Amounts, conditions,
// the next page and the business's disclosure rules belong to this turn.
export function priceResponse(p,history,intent,ids){
  if(needsPriceTeam(p))return {handoff:true,reason:'staff'};
  const last=history.at(-1)?.role==='assistant'?history.at(-1).content:'';
  const rows=catalog(p);
  if(!rows.length||pricesHidden(p))return unavailable(last);
  if(intent==='unpriced')return notListed;
  if(intent==='quote'){
    const picks=selectedRows(p,ids);
    if(!picks)return notListed;
    return picks.map(x=>x.label+' — '+x.price).join('\n')+(picks.length===1?'.':'');
  }
  if(intent==='more'){
    const marker=last.match(/Precios \((\d+)\/(\d+)\)/);
    if(marker&&+marker[1]<+marker[2]&&+marker[2]===Math.ceil(rows.length/pageSize))return pricePage(rows,+marker[1]+1);
    if(pendingOffer(history)!=='more')return '¿Qué producto o servicio te gustaría consultar?';
  }
  return pricePage(rows,1);
}

// Only follow the immediately preceding suggestion. The old reply identifies
// a product by name. Its price and any other portion come from today's sheet.
const serving=/ (individual|personal|familiar|complet[ao]|para (?:dos|2)|grande|pequen[ao]|median[ao]|talla [a-z0-9]+|premium|basico|estandar)$/;
const portion=s=>s.replace(/para 2$/,'para dos');
function photoFollowUp(history,s,rows){
  const [photo,reply]=history.slice(-2);
  if(photo?.role!=='user'||!/(?:^|\n)Foto · /.test(photo.content)||reply?.role!=='assistant')return;
  const names=reply.content.split('\n').filter(line=>line.includes(' — ')).map(line=>words(line.split(' — ')[0]));
  if(!names.length||names.length>2)return;
  const picked=names.map(key=>rows.find(row=>row.key===key));
  const target=/^(?:y )?(?:cuanto (?:vale|cuesta|sale) )?(?:el |la )?(?:somos |seria |seria para |para )?(dos|2|individual|personal|familiar|complet[ao]|grande|pequen[ao]|median[ao]|talla [a-z0-9]+|premium|basico|estandar)(?: personas?)?(?: por favor)?$/.exec(s);
  const again=/^(?:y )?(?:cuanto (?:cuesta|vale|sale)|que precio tiene|precios?|esa|ese)(?: por favor)?$/.test(s);
  if(/^(?:(?:lo|la|las|los) quiero|me interesa|quiero es[ea]|me quedo con es[ea])(?: por favor)?$/.test(s)&&picked.every(Boolean))
    return picked.length===1?'Te interesa '+picked[0].label+'. ¿Te gustaría añadir algo más?':
      '¿Cuál prefieres, '+picked[0].label+' o '+picked[1].label+'?';
  if(!target&&!again)return;
  if(picked.some(row=>!row))return notListed;
  if(!target)return picked;
  const size=/^(2|dos)$/.test(target[1])?'para dos':target[1];
  const selected=rows.filter(row=>portion(row.key).endsWith(' '+size)&&
    picked.some(prev=>prev.key.replace(serving,'')===row.key.replace(serving,'')));
  return selected.length?selected:notListed;
}

const examples=/^(?:(?:me |nos )?(?:dame|dime|muestra|muestrame|puedes darme|quiero ver|dame algunos) )?(?:algunos )?ejemplos(?: por favor)?$/;
const alternatives=/\b(?:otr[oa]s?|mas) (?:platos?|opciones|alternativas|productos?|servicios?|modelos?|ejemplos?|cosas|variedades|disenos?|articulos?)\b/;
export const exploring=q=>examples.test(normalize(q))||alternatives.test(normalize(q));
// Use the customer's recent topics to show examples from each category.
// A list of prices from the assistant never introduces a new preference.
function suggestions(p,history,s){
  const other=alternatives.test(s);
  const repeatPrices=/^(?:dame |dime )?(?:los )?precios(?: por favor)?$/.test(s)&&
    history.at(-1)?.content.includes('Algunas opciones de tu consulta');
  if(!other&&!examples.test(s)&&!repeatPrices)return;
  const rows=recommendable(p);
  if(!rows.length)return;
  const candidates=history.filter(h=>h.role==='user').slice(-5).reverse();
  const groups=[];
  for(const h of candidates){
    const key=normalize(h.content);
    if(examples.test(key)||isGreeting(key))continue;
    for(const t of new Set(terms(key).filter(t=>t.length>2))){
      const matches=subset(rows,[t]);
      if(matches.length)groups.push(matches);
    }
    if(groups.length||!prices.test(key))break;
  }
  const recentlyOffered=history.filter(h=>h.role==='assistant').slice(-4).map(h=>words(h.content));
  const skip=new Set(other?[...groups.flat(),...subsetOfMessage(rows,s),
    ...rows.filter(row=>recentlyOffered.some(text=>(' '+text+' ').includes(' '+row.key+' ')))]:[]);
  const selected=other||!groups.length?rows.filter(row=>!skip.has(row)):
    [...new Set([0,1,2].flatMap(i=>groups.map(g=>g[i]).filter(Boolean)))];
  if(!selected.length)return;
  if(repeatPrices&&needsPriceTeam(p))return {handoff:true,reason:'staff'};
  const show=!pricesHidden(p)&&!needsPriceTeam(p);
  if(repeatPrices&&!show)return noPrices;
  if(repeatPrices)return pricePage(selected.slice(0,pageSize),1);
  const header=other?'También te puedo ofrecer':'Algunas opciones de tu consulta';
  return header+'\n'+selected.slice(0,4).map(row=>'• '+row.label+(show?' — '+row.price:'')).join('\n')+
    '\n¿Cuál te interesa?';
}
function subsetOfMessage(rows,s){
  return terms(s).filter(t=>t.length>2).flatMap(t=>subset(rows,[t]));
}

export function catalogAnswer(p,history,question){
  const s=normalize(question);
  const choice=offerChoice(history,question);
  if(choice==='prices'||choice==='more')return priceResponse(p,history,choice);
  let kind=inquiry(history,question);
  const prior=previous(history);
  if(!issue.test(s)){
    const list=suggestions(p,history,s);
    if(list)return list;
  }
  if(history.at(-1)?.content.includes(' — ')){
    const selected=photoFollowUp(history,s,catalog(p));
    if(selected){
      if(needsPriceTeam(p))return {handoff:true,reason:'staff'};
      if(pricesHidden(p))return noPrices;
      if(typeof selected==='string')return selected;
      return selected.map(row=>row.label+' — '+row.price).join('\n');
    }
  }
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
      '\n'+(rows.length>n?'Tengo más opciones. ':'')+offers.prices;
  }
  if(needsPriceTeam(p))return {handoff:true,reason:'staff'};
  const last=history.filter(x=>x.role==='assistant').at(-1)?.content||'';
  if(!rows.length || pricesHidden(p)){
    if(/\breserv(?:ar|a|as)\b/.test(s))return; // Booking fees and conditions need the full approved policy.
    return unavailable(last);
  }
  if(listNext.test(s)&&/Precios \(\d+\/\d+\)/.test(last))return priceResponse(p,history,'more');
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
  const {items,conflicts}=priceLines(sheet);
  return {entries:items.map(row=>row.label+' — '+row.price),conflicts,team:needsPriceTeam(sheet)};
}

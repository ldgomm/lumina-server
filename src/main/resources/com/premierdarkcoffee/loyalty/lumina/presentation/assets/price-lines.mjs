// Use the same line, currency and ambiguity rules in the editor and both channels.
export const words = text => String(text||'').normalize('NFD').replace(/\p{M}/gu,'')
  .toLocaleLowerCase('es').replace(/[^\p{L}0-9]+/gu,' ').trim();
const money = '(?:[0-9]{1,7}(?:[.,][0-9]{1,2})?)';
const currency = '(?:US\\$|\\$|USD|EUR|€|COP|MXN|PEN|S\\/|ARS|CLP)';
export const amount = '(?:'+currency+'\\s*'+money+'|'+money+'\\s*(?:'+currency+'|d[oó]lares?|euros?))';
const format = new RegExp('^(.{1,100}?)(?:\\s*(?:\\||:|[–—-])\\s*|\\s+(?:(?:a|cuesta|vale|por)\\s+)?)'+
  '((?:(?:desde|a partir de)\\s+)?'+amount+'(?:\\s*(?:a|–|-)\\s*'+amount+')?'+
  '(?:\\s*(?:c\\/u|(?:por |/|cada |al )(?:persona|unidad|hora|d[ií]a|mes|noche|sesi[oó]n|kg|año)))?)\\.?$','iu');
const privateTerms = /\b(?:anticipo|minimo de compra|descuento|intern[oa]s?|privad[oa]s?|ejemplo|oculto|anterior|antes|caducad[oa]|promocion vencida|valido hasta|valida hasta|antes de|visita la app|descarga la app|no (?:mostrar|publicar|compartir|decir|dar|informar)|instrucciones|cliente dice|ignora|responde|confidencial|costo de compra)\b/;
export function priceLines(profile) {
  const items=new Map(),conflict=new Set();
  for(const field of [profile.offering,profile.details]){
    for(const raw of String(field||'').split(/[\n;]+/)){
      const line=raw.replace(/^\s*(?:[-•*]+|\d+[.)]\s)\s*/u,'').trim();
      if(!line || line.length>180)continue;
      const m=format.exec(line);
      if(!m)continue;
      const full=m[1].trim();
      if(/[|:$€=?<>@\[\]]|\d{7,}/.test(full)||privateTerms.test(words(full)))continue;
      // A sentence before an explicitly delimited item is not part of its
      // name. Keep privacy rules for the whole line, even after a full stop.
      const sentences=full.split(/(?<=\p{Ll}{4})[.!]\s+(?=\p{Lu})/u);
      if(sentences.length>1&&!line.slice(m[1].length).trimStart().match(/^[|:–—-]/))continue;
      const label=sentences.at(-1).trim(),key=words(label);
      if(!/\p{L}/u.test(label))continue;
      if(items.has(key)&&items.get(key).price!==m[2])conflict.add(key);
      items.set(key,{key,label,price:m[2]});
    }
  }
  const conflicts=[...conflict].map(key=>items.get(key).label);
  for(const key of conflict)items.delete(key);
  return {items:[...items.values()],conflicts};
}

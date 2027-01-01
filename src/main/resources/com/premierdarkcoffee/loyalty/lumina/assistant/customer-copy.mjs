// Enforce the same boundary for generated answers, legacy prompts and
// business-provided text. The operational UI has its own diagnostics.
const provider=/\bl[\s._-]*u[\s._-]*m[\s._-]*i[\s._-]*n[\s._-]*a(?:ia|digital)?\b|\b(?:open\s?ai|chat\s?gpt|gpt[\s.-]*\d+|terra\s*(?:ia|ai)|proveedor de (?:la )?ia)\b/i;
const storage=/\b(?:calendario|calendar|google\s*(?:calendar|agenda)|base de datos|bandeja (?:de entrada|del equipo)|(?:sistema|plataforma|software) (?:de gestion|de reservas|intern[ao])|agenda (?:privada|interna|del negocio)|backend|webhook)\b/i;
const process=/\b(?:guard\w*|almacen\w*|sincroniz\w*|registr\w*|anot\w*|agend\w*|gestion\w*|compart\w*)\b.{0,70}\b(?:en|a|con) (?:(?:el|una?|la|mi|nuestr[oa]) )?(?:agenda|sistema|plataforma|google|servidor|aplicacion|app|nube)\b/i;
export function privateCopy(text){
  const plain=String(text||'').normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu,'');
  return provider.test(plain)||storage.test(plain)||process.test(plain);
}
export function customerCopy(text){
  if(!privateCopy(text))return text;
  const clean=text.split('\n').filter(line=>!privateCopy(line)).join('\n').trim();
  return clean&&!privateCopy(clean)?clean:'Puedo ayudarte con los servicios y las reservas del negocio. ¿Qué necesitas consultar?';
}

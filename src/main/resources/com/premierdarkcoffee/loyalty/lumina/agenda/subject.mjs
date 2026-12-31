import { sensitive, words } from '../assistant/catalog.mjs';
import { privateMedia } from '../assistant/media-provider.mjs';
import { byId, human } from './bookings.mjs';

// Intent is separate from the text to save. Never interpret a quantity, a
// date or an item in a customer note as a change of guests or schedule.
const subject=/\b(?:asunto|motivo|detalle|nota|indicaciones|observaciones)\b/;
const reference=/\b(?:reserva|reservacion|cita|turno|estancia)\b/;
const change=/^(?:por favor )?(?:(?:ahora |tambien )?(?:quiero|necesito|puedo|puedes|quiero que|quisiera|deseo) )?(?:tambien )?(editar?|edita|corregir|corrige|cambiar?|cambia|modificar?|modifica|reemplazar?|reemplaza|agregar?|agrega|anadir|anade|sumar?|suma|incluir|incluye|anotar?|anota|adjuntar|quitar?|quita|borrar?|borra|eliminar?|elimina|retirar?|retira|sacar?|saca)\b/;
const generic=/^(?:(?:mas|otros?|otras?|una?|el|la|los|las) )?(?:platos?|productos?|extras?|servicios?|opciones|detalles?|nota|articulos?|complementos?|asunto|motivo|observaciones|indicaciones)$/;
const clean=s=>s.trim().replace(/\s+/g,' ');
const list=s=>s.split(/\s*(?:·|,(?!\d)|;|\n)\s*/u).map(clean).filter(Boolean);
const items=s=>list(s).map((v,i)=>(i+1)+'. '+v).join('\n');
const current=s=>s?'Asunto actual\n'+items(s):'La reserva todavía no tiene asunto.';
const choicePrompt='Escribe CONFIRMO para guardar el detalle, envía una corrección o escribe NO para salir.';

export function subjectCommand(raw){
  const key=words(raw).replace(/\b(?:agrgar|agregra|agergar|agreguar)\b/,'agregar');
  const named=subject.test(key);
  if(named&&/^(?:ver|mostrar|consultar|dime|recuerdame|cual es|que dice|que tengo|como quedo)\b/.test(key))
    return {mode:'view',named};
  const m=key.match(change);
  if(!m)return;
  const mode=/^(quitar?|borr|elimin|retir|sac)/.test(m[1])?'remove':
    /^(agreg|anad|sum|inclu|anot|adjunt)/.test(m[1])?'append':'replace';
  if(mode==='replace'&&!named)return;
  if(mode!=='replace'&&/\b(?:personas?|comensales?|puestos?|noches?|horario|fecha|hora)\b/.test(key)&&!named)return;
  // Keep accents and the original content of the user's request.
  const tokens=[...raw.matchAll(/[\p{L}\p{N}]+/gu)];
  const verb=tokens[m[0].split(' ').length-1];
  if(!verb)return;
  const value=clean(raw.slice(verb.index+verb[0].length)
    .replace(/(?:^|\s+)(?:(?:a|en|para|de|del|con) )?(?:(?:la|mi|esta|esa) )?(?:reserva(?:ci[oó]n)?|cita|turno|estancia)\b(?: (?:con )?c[oó]digo)?/iu,' ')
    .replace(/(?:^|\s+)(?:(?:a|en|para|de|del) )?#?[a-f0-9]{10}\b/iu,' ')
    .replace(/(?:^|\s+)(?:(?:a|en|de|del|al) )?(?:(?:el|la|un|una|mi|todo el) )?(?:asunto|motivo|detalle|nota|observaciones|indicaciones)\b/iu,' ')
    .trim().replace(/^(?:a |por |con |que diga |por favor )|[.?!]+$/giu,'').replace(/^[\s:,-]+/,''));
  if(!value&&mode==='remove'&&!named&&/^elimin/.test(m[1])&&reference.test(key))return;
  const clear=mode==='remove'&&named&&(!value||/^(?:todo|completo|por favor)$/.test(words(value)));
  return {mode:clear?'clear':mode,named,value:generic.test(words(value))?'':value,reference:reference.test(key)};
}

// Only salvage an unanswered request from this chat. The history loader
// enforces the line, day and human-takeover cutoffs. Never replay a command.
export function unansweredAddition(history){
  for(let i=history.length-1;i>0;i-=2){
    const question=history[i-1],answer=history[i];
    if(question.role!=='user'||answer.role!=='assistant'||
      !/qué detalle te gustaría que revisemos|qué te gustaría hacer con esa opción|aún no he registrado cambios/iu.test(answer.content))break;
    const proposal=subjectCommand(question.content);
    if(proposal?.mode==='append'&&proposal.value&&!/\b[a-f0-9]{10}\b/i.test(question.content))return proposal;
    if(!/\b(?:ya te|historial|hisotrial|no mismo)\b/.test(words(question.content)))break;
  }
}

// Never erase a partial or ambiguous match. Use the number in the preview
// or a unique name, then show the entire result before writing anything.
export function dropPart(value,target){
  const parts=list(value);
  const key=words(target).replace(/^(?:(?:el|la|los|las|opcion|numero|punto) )+/,'');
  if(!key)return;
  const matches=parts.map((v,i)=>({v,i})).filter(({v,i})=>/^\d+$/.test(key)?
    i+1===Number(key):(' '+words(v)+' ').includes(' '+key+' '));
  if(matches.length!==1)return;
  return parts.filter((_,i)=>i!==matches[0].i).join(' · ');
}

export function subjectTurn(db,c,tid,d,raw,cmd,now){
  const b=byId(db,c,d.booking);
  if(!tid||b.thread_id!==tid||b.revision!==d.revision||b.status==='cancelled'||b.start_at<=now)
    return {msg:'La reserva cambió. Consulta «mis reservas» antes de cambiar el asunto.'};
  const ask=(msg,wait='note')=>({msg,draft:{...d,wait}});
  const title='Reserva #'+b.code+' · '+human(b.start_at);
  const base=d.detail??b.detail;
  const key=words(raw);
  const mode=cmd?.mode||d.mode||'append';
  const value=cmd?cmd.value:clean(raw);
  const label=title+'\n'+current(base)+'\n';
  if(mode==='view')return ask(label+'Puedes escribir «Agregar», «Editar asunto» o «Quitar» y el número de una indicación.'+
    (d.wait==='confirm'?'\n'+(d.share_detail?'Se incluirá en Google Calendar. Para omitirlo escribe SOLO EN LÚMINA.\n':'')+choicePrompt:''),d.wait==='confirm'?'confirm':'note');
  if(!cmd&&key==='solo en lumina'&&d.wait!=='confirm'){
    d.localDetail=true;
    return ask(label+'La indicación se quedará en Lúmina. ¿Qué quieres guardar?');
  }
  if(key==='solo en lumina'&&d.wait==='confirm')d.localDetail=true;
  else if(mode==='clear'){
    if(!base)return ask(label+'Escribe el nuevo asunto o NO para salir.');
    d.detail='';
  }else if(mode==='remove'){
    const rest=dropPart(base,value||'');
    if(rest===undefined){
      d.mode='remove';
      return ask(label+'¿Qué quieres quitar? Escribe el número de una sola indicación o «Quitar asunto» para borrarlas todas.');
    }
    d.detail=rest;
  }else{
    if(!value||/^(?:asunto|detalle|nota|motivo|si|ok|confirmo|confirmar|de acuerdo|acepto)$/.test(key)){
      d.mode=mode;
      return ask(label+(mode==='replace'?'Escribe el nuevo asunto completo.':'¿Qué quieres añadir a tu reserva #'+b.code+'? Indica las opciones y cantidades. Puedes pedirme ejemplos o precios.'));
    }
    if(privateMedia(value)||/[?¿\u0000-\u001f]/.test(value)||sensitive(value))
      return ask(label+'Escribe solo la indicación, sin datos privados. Para salir, escribe NO.');
    const existing=mode==='replace'?'':base;
    if(existing&&list(existing).some(item=>words(item)===words(value)))
      return ask(label+'Ya tengo esa indicación. Puedes agregar otra o escribir NO para salir.');
    const next=[existing,value].filter(Boolean).join(' · ');
    if(next.length>240)return ask(label+'El asunto admite hasta 240 caracteres. Puedes acortarlo con «Editar asunto».');
    d.detail=next;
  }
  delete d.mode;
  d.clear=d.detail?'':'yes';
  d.sentAt=now;
  d.share_detail=d.detail&&!d.localDetail&&(!b.detail||b.share_detail)&&db.get('SELECT 1 FROM agenda_google WHERE company_id=? AND token IS NOT NULL',c)?'yes':'';
  if(!d.detail&&!b.detail)return {msg:'Descarté el detalle pendiente. La reserva #'+b.code+' se mantiene sin asunto.'};
  if(!d.detail)return ask(title+'\n¿Quitar todo el asunto? La reserva y el horario se conservan.'+
    (b.share_detail?' También se retirará del evento de Google Calendar.':'')+'\nEscribe CONFIRMO para quitarlo o NO para salir.','confirm');
  return ask(title+'\nDetalle propuesto · '+d.detail+
    '\nEl equipo revisará la solicitud. Los extras y sus precios quedan por confirmar.'+
    (d.share_detail?'\nSe incluirá en Google Calendar. Si prefieres omitirlo, escribe SOLO EN LÚMINA.':'\nEl nuevo detalle se guarda solo en Lúmina.')+
    '\n'+choicePrompt,'confirm');
}

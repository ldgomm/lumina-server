import {isGreeting,words} from './catalog.mjs';

// A short follow-up belongs to the most recent exchange. After small talk
// alone the very same words may just be a greeting.
const more=/^(?:y |pero |bueno )?(?:que mas|algo mas|que otra cosa|que mas hay|cuentame (?:algo )?mas|dime mas|sigue contandome)(?: por favor| porfa)?$/;
const helloOnly=/^(?:no |yo |pues |pero ){0,3}(?:solo |solamente |nada mas )(?:te |les )?(?:estoy |estaba |queria |vine a )?(?:saludando|saludar(?:te|les)?|diciendo hola|decir hola|dije hola|digo hola)$/;
const restart=/^(?:(?:no |mejor |bueno |por favor ){0,3})(?:(?:olvida|olvide|deja|dejemos|descarta|cancela|anula) (?:todo eso|eso|lo anterior|ese tema|todo lo anterior)|(?:empecemos|comencemos|vamos a empezar) (?:de nuevo|de cero|desde cero)|(?:hablemos de )?otro tema)(?: por favor| porfa| gracias)?$/;
export const justHello=q=>helloOnly.test(words(q));
export const resetTopic=q=>restart.test(words(q));
export function hasTopic(history){
  const user=history.findLast(m=>m.role==='user'&&!more.test(words(m.content)));
  return Boolean(user&&!isGreeting(user.content)&&!justHello(user.content)&&!resetTopic(user.content));
}
export function continuing(history,q){
  return more.test(words(q))&&hasTopic(history);
}

// Keep the transcript intact. Rebuild the boundary on each read so that
// yesterday's turns stay out of subsequent prompts, offers and booking facts.
// A delayed answer (a name, a date, etc.) is not a new greeting.
export function activeHistory(messages,question,received){
  let first=0,previous;
  function boundary(q,at){
    return resetTopic(q)||justHello(q)||(isGreeting(q)&&at-previous>=3600);
  }
  for(const [i,m] of messages.entries()){
    if(m.role==='user'&&boundary(m.content,m.at))first=i;
    previous=m.at;
  }
  if(boundary(question,received))return [];
  // Keep whole turns and cap both context and cost on unusually long chats.
  let size=0;
  for(let i=messages.length-1;i>=first;i--){
    size+=messages[i].content.length;
    if(messages[i].role==='user'&&size>14000&&i<messages.length-2){first=i+2;break;}
  }
  return messages.slice(first).map(({role,content})=>({role,content}));
}

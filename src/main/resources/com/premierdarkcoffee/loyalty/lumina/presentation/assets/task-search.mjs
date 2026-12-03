const wordsToSkip=new Set(['a','al','con','como','cual','cuando','donde','esta','hacer','necesito','puedo','quiero','quisiera','se','de','del','el','en','la','las','los','me','mi','mis','para','por','un','una','y']);
const normalize=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

export function rankTasks(tasks,query,group,pinnedKeys) {
  const phrase=normalize(query);
  const words=phrase.split(' ').filter(word=>word && !wordsToSkip.has(word));
  const matches=[];
  for(const task of tasks) {
    if(group==='pinned'?!pinnedKeys.has(task.key):group && group!==task.group)continue;
    const title=normalize(task.title);
    const terms=normalize(task.terms);
    const all=[title,terms,normalize(task.detail),normalize(task.groupLabel)].join(' ').split(' ');
    if(!words.every(word=>all.some(part=>part.startsWith(word))))continue;
    let score=0;
    if(words.length) {
      if(title===phrase)score+=30;
      else if(title.includes(phrase))score+=15;
      const titleWords=title.split(' '),aliases=terms.split(' ');
      for(const word of words)score+=titleWords.some(term=>term.startsWith(word))?5:aliases.includes(word)?2:1;
    }
    matches.push({task,score});
  }
  return matches.sort((a,b)=>b.score-a.score).map(item=>item.task);
}

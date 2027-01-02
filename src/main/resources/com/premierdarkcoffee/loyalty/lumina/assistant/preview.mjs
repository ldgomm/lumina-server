import {previewMemory} from './memory.mjs';
import {randomUUID} from 'node:crypto';
import {customerCopy} from './customer-copy.mjs';
import {attachFacts} from './guided.mjs';
import {bookingGuide,lookupContext,pendingBooking,previewBooking} from '../agenda/chat.mjs';
import {requireThat} from '../shared/domain.mjs';
import {manualRequest,disputedFee,proposeReply} from './messages.mjs';
import {activeHistory} from './context.mjs';
import {seconds} from './profile.mjs';

// The browser only carries an opaque continuation. Never accept a transcript,
// an assistant role, a booking or a customer/thread identifier from a form.
const sessions=new WeakMap();
const lifetime=1800;
function forget(entries,id){
  clearTimeout(entries.get(id)?.timer);
  entries.delete(id);
}

export async function previewTurn(db,platform,actor,profile,source,question,token,validate){
  const {company_id,channel}=profile;
  const scope=JSON.stringify([actor.id,actor.session_id,company_id,channel,source,profile.revision,
    source==='draft'?profile.sheet_revision:null,profile.version]);
  if(!sessions.has(db))sessions.set(db,new Map());
  const entries=sessions.get(db),old=token?entries.get(token):null;
  function fresh(){
    requireThat(!token||old&&old.scope===scope&&old.expires>seconds()&&entries.get(token)===old,
      'Esta prueba venció o cambió. Pulsa «Nueva conversación» para empezar de nuevo.',409);
  }
  fresh();
  const turns=old?.turns||[];
  let memory=old?.memory,cut=old?.cut||0;
  profile={...profile,memory:previewMemory(memory,question,next=>{
    memory=next.data;
    if(next.cut)cut=turns.length+1;
  })};
  const history=activeHistory(turns.slice(cut).flatMap(t=>[
    {role:'user',content:t.question},{role:'assistant',content:t.answer}
  ]),question);
  let draft=structuredClone(old?.draft||null),agenda=structuredClone(old?.agenda||null);
  let result,lookup=false;
  const job={company_id,thread_id:null,body:question,received:seconds()};
  async function simulate(){
    const direct=db.readSnapshot(()=>previewBooking(db,job,history,agenda));
    if(!direct)return;
    const spec=bookingGuide(direct,question);
    const turn=await platform.interpret(profile,history,question,spec);
    validate();fresh();
    if(turn.apply)agenda=direct.draft;
    else if(agenda)agenda.interrupted=1;
    const answer=turn.apply&&spec.bloqueVerificado?attachFacts(turn.text,direct.msg):turn.text;
    return {answer,simulation:true,draft:null};
  }
  if(channel==='whatsapp'&&!manualRequest(question)&&!disputedFee(question)){
    const context=db.readSnapshot(()=>lookupContext(db,job,history,job.received,agenda));
    lookup=!!context?.ordinary;
    job.context=context?.context;
    if(context?.check){
      job.lookup=await platform.bookingIntent?.(context.check);
      validate();fresh();
    }
    result=await simulate();
  }
  if(!result){
    if(agenda)agenda.interrupted=1;
    result=await proposeReply(platform,agenda?{...profile,tables_mode:'off',interrupted:true,pendingBooking:pendingBooking(agenda)}:job.lookup==='information'?{...profile,tables_mode:'off'}:profile,
      history,question,false,draft,job.received,false,lookup);
    if(lookup&&result.lookup){
      job.lookup=result.lookup;
      result=await simulate();
    }
  }
  validate();fresh();
  draft=result.handoff?null:result.draft===undefined?draft:result.draft;
  const turn={question,answer:customerCopy(result.answer),handoff:!!result.handoff,simulation:!!result.simulation};
  profile.memory.commit();
  const updated=[...turns.slice(-23),turn];
  cut=Math.max(0,cut-(turns.length+1-updated.length));
  const conversation=randomUUID();
  if(token)forget(entries,token);
  if(entries.size>=256)forget(entries,entries.keys().next().value);
  const timer=setTimeout(()=>entries.delete(conversation),lifetime*1000).unref();
  entries.set(conversation,{scope,expires:seconds()+lifetime,turns:updated,draft,agenda,timer,memory,cut});
  return {channel,source,conversation,turns:updated,...turn};
}

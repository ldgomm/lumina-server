import {acceptRate,agreementRate,priceFor,spendSum} from '../memberships/assistant-pricing.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { localDay, Problem, requireThat } from '../shared/domain.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { servicePaused } from '../businesses/service-pause-state.mjs';

const scopes=new AsyncLocalStorage();
export const withUsage=(db,company,channel,thread,work,{message=null,attempt=1}={})=>
  scopes.run({db,company,channel,thread:String(thread),message,attempt},work);
export function markIssue(issue){
  const ctx=scopes.getStore();
  if(ctx?.last)ctx.db.run('UPDATE assistant_ai_calls SET issue=? WHERE id=? AND issue IS NULL',issue,ctx.last);
}
export const CENT=10_000_000;
const now=()=>Math.floor(Date.now()/1000);
const natural=n=>Number.isSafeInteger(n)&&n>=0;
export class BudgetStop extends Problem{
  constructor(message='La IA está en pausa. Revisa el límite mensual y el consumo disponible.'){
    super(message,409);
  }
}
export function control(db,company,channel='all',thread=''){
  return db.get(`SELECT paused,limit_cents,revision FROM assistant_spend_controls
    WHERE company_id=? AND channel=? AND thread=?`,company,channel,String(thread))||
    {paused:0,limit_cents:null,revision:0};
}
export function monthly(db,company,month=localDay().slice(0,7)){
  return db.get(`SELECT ${spendSum} cost,coalesce(sum(held),0) held,
    coalesce(sum(input+output),0) tokens FROM assistant_ai_calls
    WHERE company_id=? AND day BETWEEN ? AND ?`,company,month+'-01',month+'-31');
}
export function gate(db,company,channel,thread,authorized=false){
  const global=control(db,company);
  if(global.paused)return 'business';
  if(channel!=='preview'&&control(db,company,channel,thread).paused)return 'thread';
  if(!authorized&&global.limit_cents!==null){
    const {cost,held}=monthly(db,company);
    if(cost+held>=global.limit_cents*CENT||db.get('SELECT 1 FROM assistant_spend_stops WHERE company_id=? AND month=? AND revision=?',
      company,localDay().slice(0,7),global.revision))return 'budget';
  }
  return '';
}
export function blockedStamp(db,company,id){
  if(!gate(db,company,'whatsapp',id))return '';
  const {seq}=db.get('SELECT max(seq) seq FROM assistant_messages WHERE thread_id=?',id);
  return ['pause',id,control(db,company).revision,control(db,company,'whatsapp',id).revision,seq].join('-');
}

export function saveControl(db,actor,data){
  const {channel,thread=''}=data,company=actor.company_id;
  return db.transaction(()=>{
    requireThat(actor.kind==='OWNER'&&db.get("SELECT 1 FROM accounts WHERE id=? AND kind='OWNER' AND company_id=? AND revision=? AND active=1",
      actor.id,company,actor.revision),'Solo el dueño puede cambiar el consumo de IA.',403);
    requireOperating(db,company);
    const valid=channel==='all'&&!thread?db.get('SELECT 1 FROM assistant_profiles WHERE company_id=?',company):
      channel==='web'?db.get('SELECT 1 FROM assistant_web_threads WHERE company_id=? AND id=? AND revision>0',company,thread):
      channel==='whatsapp'&&/^[1-9]\d*$/.test(thread)&&db.get(`SELECT 1 FROM assistant_threads t JOIN assistant_profiles p
        ON p.company_id=t.company_id AND p.phone_id=t.phone_id WHERE t.company_id=? AND t.id=?`,company,thread);
    requireThat(valid,'No se encontró esta conversación.',404);
    const old=control(db,company,channel,thread);
    requireThat(String(old.revision)===data.revision,'El control cambió. Actualiza la página antes de continuar.',409);
    if(channel==='all'&&data.action==='accept-rate')return acceptRate(db,actor,data);
    let {paused,limit_cents}=old;
    if(data.action==='pause'||data.action==='resume')paused=Number(data.action==='pause');
    else if(channel==='all'&&data.action==='limit'){
      const value=String(data.amount??'').trim().replace(',','.');
      requireThat(/^\d{1,7}(\.\d{1,2})?$/.test(value),'Indica el límite en dólares con hasta dos decimales.');
      limit_cents=Math.round(Number(value)*100);
      requireThat(limit_cents<=100000000,'Elige un límite de hasta $1.000.000.');
      const used=monthly(db,company);
      requireThat(!db.get(`SELECT 1 FROM assistant_ai_calls WHERE company_id=? AND day BETWEEN ? AND ?
        AND state IN ('unknown','reserved') AND held=0`,company,localDay().slice(0,7)+'-01',localDay().slice(0,7)+'-31'),
        'Hay consumos pendientes de valoración. Puedes pausar la IA ahora.',409);
      requireThat(used.cost+used.held<=limit_cents*CENT,'Ese límite es menor que el consumo ya realizado o reservado. Puedes pausar la IA ahora.',409);
    }else if(channel==='all'&&data.action==='unlimited')limit_cents=null;
    else throw new Problem('Acción de consumo incorrecta.',400);
    db.run(`INSERT INTO assistant_spend_controls(company_id,channel,thread,paused,limit_cents,revision,owner_id,changed_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(company_id,channel,thread) DO UPDATE SET paused=excluded.paused,
      limit_cents=excluded.limit_cents,revision=excluded.revision,owner_id=excluded.owner_id,changed_at=excluded.changed_at`,
      company,channel,thread,paused,limit_cents,old.revision+1,actor.id,now());
    // Keep the handoff and delivery state independent from owner controls.
    return channel==='all'?'/assistant/usage':channel==='web'?'/assistant/web?chat='+thread+'#mensajes':'/assistant/threads/'+thread+'#mensajes';
  });
}

// Standard USD prices in nanodollars per token. Cache writes replace regular
// input and reasoning is already included in output_tokens.
export function terraCost(usage){
  const input=usage?.input_tokens,output=usage?.output_tokens,d=usage?.input_tokens_details||{};
  const cached=d.cached_tokens??0,w=d.cache_write_tokens_details||{};
  const long=w.ttl_12h_tokens??0,written=d.cache_write_tokens??((w.ttl_30m_tokens??0)+long);
  const short=w.ttl_30m_tokens??(written-long);
  if(![input,output,cached,short,long,written].every(natural)||cached+written>input||
    short+long!==written||input>1050000||output>128000)return null;
  const heavy=input>272000;
  const cost=((input-cached-written)*1000+cached*50+short*1250+long*2500)*(heavy?2:1)+output*(heavy?7500:5000);
  return {cost,input,output,cached,written,seconds:0};
}
const terra=model=>/^gpt-6\.1-terra(?:-\d{4}-\d\d-\d\d)?$/.test(model);

// Each complete Opus packet is at most 120 ms. Bound the whole Ogg stream
// before it leaves the server. Reject malformed or unbounded media under a cap.
async function audioBound(body){
  const file=body.get('file');
  if(file?.type!=='audio/ogg')return null;
  const buf=Buffer.from(await file.arrayBuffer());
  try{
    let at=0,packets=0;
    while(at<buf.length){
      if(at+27>buf.length||buf.toString('ascii',at,at+4)!=='OggS')return null;
      const n=buf[at+26];at+=27;
      if(at+n>buf.length)return null;
      let bytes=0;
      for(let i=0;i<n;i++){const len=buf[at+i];bytes+=len;if(len<255)packets++;}
      at+=n+bytes;
    }
    return at===buf.length&&packets>2?Math.ceil(packets*0.12)+1:null;
  }finally{buf.fill(0);}
}
function authorize(scope,kind,model,maximum){
  const {db,company,channel,thread}=scope;
  return db.transaction(()=>{
    const day=localDay();
    const global=control(db,company);
    if(operationState(db,company)!=='ACTIVE'||servicePaused(db,company,'AI',day))throw new BudgetStop();
    if(global.paused||control(db,company,channel,thread).paused)throw new BudgetStop();
    const agreement=db.get(`SELECT a.id FROM assistant_agreements a WHERE a.company_id=? AND a.starts_on<=?
      AND (a.stops_before IS NULL OR a.stops_before>?) AND EXISTS(SELECT 1 FROM assistant_metered_channels m
        WHERE m.agreement_id=a.id AND m.company_id=a.company_id AND (?='preview' OR m.channel=?))`,
      company,day,day,channel,channel==='web'?'AI_WEB':'AI');
    const percent=terra(model)?agreementRate(db,company,agreement?.id):100;
    if(maximum!==null)maximum=Math.ceil(priceFor(maximum,percent));
    if(global.limit_cents!==null){
      const used=monthly(db,company,day.slice(0,7));
      if(!natural(maximum))throw new BudgetStop('No se puede verificar el coste máximo de este archivo o modelo.');
      if(gate(db,company,channel,thread))throw new BudgetStop();
      if(maximum+used.cost+used.held>global.limit_cents*CENT){
        if(maximum+used.cost>global.limit_cents*CENT)
          db.run(`INSERT INTO assistant_spend_stops VALUES(?,?,?) ON CONFLICT(company_id) DO UPDATE SET
            month=excluded.month,revision=excluded.revision`,company,day.slice(0,7),global.revision);
        return null;
      }
    }
    return db.run(`INSERT INTO assistant_ai_calls(company_id,channel,thread,day,started,model,kind,state,held,agreement_id,rate_percent,message_key,attempt)
      VALUES(?,?,?,?,?,?,?,'reserved',?,?,?,?,?)`,company,channel,thread,day,now(),model,kind,maximum??0,agreement?.id??null,percent,scope.message,scope.attempt).lastInsertRowid;
  });
}
export async function meter(url,options,send){
  const scope=scopes.getStore();
  if(!scope)return send(url,options);
  const {db,company,channel,thread}=scope;
  if(gate(db,company,channel,thread))throw new BudgetStop();
  const audio=url.endsWith('/audio/transcriptions');
  const body=audio?options.body:JSON.parse(options.body);
  const model=audio?body.get('model'):body.model;
  const kind=audio?'audio':body.text?.format?.name||'response';
  let maximum=null;
  const limited=control(db,company).limit_cents!==null;
  if(audio&&model==='gpt-transcribe'){
    const duration=await audioBound(body);
    if(duration!==null)maximum=duration*75000;
  }else if(!audio&&terra(model)&&natural(body.max_output_tokens)){
    body.service_tier='default';
    options={...options,body:JSON.stringify(body)};
    if(limited){
      // The count endpoint receives the exact same instructions, schema,
      // history and image as generation. No generated text or rate guesses.
      const {input,instructions,text}=body;
      let count;
      try{
        count=(await send('https://api.openai.com/v1/responses/input_tokens',
          {...options,body:JSON.stringify({model,input,instructions,text})},8000)).input_tokens;
      }catch{throw new BudgetStop('No se pudo verificar el consumo previo. No se generó una respuesta.');}
      if(!natural(count)||!count||count>1050000)throw new BudgetStop();
      maximum=count*(count>272000?5000:2500)+body.max_output_tokens*(count>272000?7500:5000);
    }else maximum=1050000*5000+body.max_output_tokens*7500;
  }
  const id=authorize(scope,kind,model,maximum);
  if(!id)throw new BudgetStop('No hay margen para cubrir la respuesta completa. Revisa el consumo de IA.');
  scope.last=id;
  let result;
  try{result=await send(url,options);}
  catch(e){
    const rejected=e.rejected===true;
    db.run("UPDATE assistant_ai_calls SET state=?,held=CASE WHEN ? THEN 0 ELSE held END WHERE id=? AND state='reserved'",
      rejected?'rejected':'unknown',Number(rejected),id);
    throw e;
  }
  const usage=result.usage;
  const sec=usage?.seconds??result.duration;
  const actual=audio&&model==='gpt-transcribe'&&Number.isFinite(sec)&&sec>=0?
    {seconds:Math.ceil(sec),cost:Math.ceil(sec)*75000,input:0,output:0,cached:0,written:0}:
    !audio&&terra(model)&&terra(result.model||model)?terraCost(usage):null;
  if(!actual){
    // An interrupted or unpriced request remains reserved, never zeroed
    // just because the server restarted or the provider omitted usage.
    db.run("UPDATE assistant_ai_calls SET state='unknown' WHERE id=?",id);
    return result;
  }
  db.run(`UPDATE assistant_ai_calls SET state='settled',held=0,cost=?,input=?,cached=?,written=?,output=?,seconds=?
    WHERE id=? AND state='reserved'`,actual.cost,actual.input,actual.cached,actual.written,actual.output,actual.seconds,id);
  return result;
}

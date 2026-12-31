import {randomBytes} from 'node:crypto';
import {choice,integer,requireThat as need,text,Problem} from '../shared/domain.mjs';
import {operationState} from '../businesses/operation-state.mjs';
import {offers} from '../assistant/offers.mjs';

// Only these conflicts let an in-progress request choose a new start.
// Service changes, permissions and stale calendar data are not recoverable this way.
export class SlotConflict extends Problem {
  constructor(message){super(message,409);}
}
export const clock=()=>Math.floor(Date.now()/1000);
export const day=86400;
export const id=()=>randomBytes(16).toString('hex');
export const days=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
export const pad=n=>String(n).padStart(2,'0');
export const minute=n=>pad(Math.floor(n/60))+':'+pad(n%60);
export const local=sec=>new Date((sec-18000)*1000).toISOString().slice(0,16);
export const dateAt=(sec=clock())=>local(sec).slice(0,10);
export const timeAt=sec=>local(sec).slice(11);
export const humanDate=date=>days[dow(date)]+' '+date.split('-').reverse().join('/');
export const human=sec=>humanDate(dateAt(sec))+' a las '+timeAt(sec);
export function midnight(date){
  const v=Date.parse(date+'T00:00:00-05:00')/1000;
  need(/^20\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(v)&&dateAt(v)===date,'Elige una fecha válida.');
  return v;
}
export const plus=(date,n)=>dateAt(midnight(date)+n*day);
export const dow=date=>new Date(midnight(date)*1000).getUTCDay();
export function minutes(time,end=false) {
  if(time==='24:00'&&end)return 1440;
  need(/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time),'Usa una hora válida de 00:00 a 23:59.');
  return Number(time.slice(0,2))*60+Number(time.slice(3));
}
const count=(n,min,max)=>integer(String(n),'unidades',{min,max});
const field=(n,min,max)=>text(n,'nombre o contacto',min,max).replace(/\s+/g,' ');
export function pendingReservations(db,company,now=clock(),filter=''){
  return db.get(`SELECT count(*) AS n FROM agenda_bookings
    WHERE company_id=? AND status='pending' AND end_at>?`+(filter?' AND resource_id=?':''),
    company,now,...(filter?[filter]:[])).n;
}
export const resources=(db,c)=>db.all('SELECT * FROM agenda_resources WHERE company_id=? ORDER BY name COLLATE NOCASE,id',c);
export const availableResources=(db,c)=>resources(db,c).filter(a=>['auto','review'].includes(a.mode));
export function resource(db,c,r) {
  const value=db.get('SELECT * FROM agenda_resources WHERE id=? AND company_id=?',r||'',c);
  need(value,'El recurso ya no está disponible.',404);
  return value;
}
const assertRevision=(item,rev)=>need(String(item.revision)===String(rev),'Los datos cambiaron. Abre la Agenda y vuelve a intentarlo.',409);
function schedule(data,kind){
  if(kind==='night')return {arrival:minutes(data.arrival),departure:minutes(data.departure)};
  const week=days.map((name,n)=>{
    const raw=(data['day'+n]||'').trim();
    if(!raw)return [];
    const spans=raw.split(',').map(part=>{
      const pair=part.trim().split(/\s*-\s*/);
      need(pair.length===2,'Revisa el horario del '+name+'.');
      return [minutes(pair[0]),minutes(pair[1],true)];
    }).sort((a,b)=>a[0]-b[0]);
    need(spans.length<=6&&spans.every(([a,b],i)=>b>a&&(!i||spans[i-1][1]<=a)),'Hay horarios que se cruzan el '+name+'.');
    return spans;
  });
  need(week.some(w=>w.length),'Indica al menos un horario de atención.');
  return week;
}
export function saveResource(db,c,data){
  return db.transaction(()=>{
    const old=data.id?resource(db,c,data.id):null;
    if(old)assertRevision(old,data.revision);
    else need(resources(db,c).length<100,'Ya hay 100 recursos en tu agenda.');
    const r=old?.id||id(), name=field(data.name,2,64);
    const kind=choice(data.kind,['slot','party','night'],'tipo');
    const mode=choice(data.mode,['manual','auto','review','closed'],'atención');
    const hours=schedule(data,kind), cap=count(data.capacity,1,100000);
    if(kind==='night')need(hours.departure<=hours.arrival,'La hora de salida debe ser anterior o igual a la hora de ingreso.');
    const duration=kind==='night'?1440:count(data.duration,5,1440), step=kind==='night'?1440:count(data.step,5,1440);
    need(kind==='night'||hours.flat().some(([a,b])=>b-a>=duration),'La duración no cabe en el horario elegido.');
    need(!resources(db,c).some(x=>x.id!==r&&x.name.toLocaleLowerCase('es')===name.toLocaleLowerCase('es')),'Ese nombre ya está en uso.',409);
    if(old&&(old.kind!==kind||old.capacity>cap)){
      need(!db.get("SELECT 1 FROM agenda_bookings WHERE company_id=? AND resource_id=? AND status!='cancelled' AND end_at>?",c,r,clock()),
        'No puedes reducir el cupo o cambiar el tipo mientras haya reservas o bloqueos futuros.',409);
    }
    const args=[name,kind,mode,cap,duration,step,count(data.notice,0,525600),count(data.horizon,1,365),JSON.stringify(hours),c,r];
    if(!old) db.run(`INSERT INTO agenda_resources(name,kind,mode,capacity,duration,step,notice,horizon,hours,company_id,id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`,...args);
    else db.run(`UPDATE agenda_resources SET name=?,kind=?,mode=?,capacity=?,duration=?,step=?,notice=?,horizon=?,
      hours=?,revision=revision+1 WHERE company_id=? AND id=?`,...args);
    if(old&&old.name!==name) db.run(`UPDATE agenda_exports SET dirty=1 WHERE company_id=? AND booking_id IN
      (SELECT id FROM agenda_bookings WHERE company_id=? AND resource_id=? AND end_at>?)`,c,c,r,clock());
    return r;
  });
}

// Work from one immutable rule set within a single synchronous scan. Each
// transaction starts again with the resource it has just read from the DB.
function rulesForDate(r,date,now){
  const start=midnight(date),night=r.kind==='night',h=JSON.parse(r.hours);
  const spans=night?[[h.arrival,h.arrival+1440]]:h[dow(date)];
  return {start,night,h,spans,until:midnight(dateAt(now))+(r.horizon+1)*day};
}
export function interval(r,data,now=clock()) {
  return slotInterval(r,data,now,rulesForDate(r,data.date,now));
}
function slotInterval(r,data,now,rules) {
  const {night,h,start,spans}=rules;
  const nights=night?count(data.nights,1,90):1;
  const m=night?h.arrival:minutes(data.time);
  const units=r.kind==='party'?count(data.units,1,100000):1;
  const from=start+m*60, until=night?start+nights*day+h.departure*60:from+r.duration*60;
  if(!(from>now&&from>=now+r.notice*60))throw new SlotConflict('Esa hora ya pasó o no cumple la anticipación mínima.');
  need(until<=rules.until,'La fecha supera el período disponible para reservar.',409);
  if(!night)need(spans.some(([a,b])=>m>=a && m+r.duration<=b && (m-a)%r.step===0),
    'Ese turno queda fuera de los horarios disponibles.',409);
  return {start_at:from,end_at:until,units,nights};
}

function reservations(db,r,start,end,except=''){
  return db.all(`SELECT start_at,end_at,units,source FROM agenda_bookings WHERE company_id=? AND resource_id=?
    AND status!='cancelled' AND id<>? AND start_at<? AND end_at>?`,r.company_id,r.id,except,end,start);
}

// A departure and an arrival at the same instant do not overlap. Calculate
// peak demand once per interval, including requests that still await approval.
function freeUnits(r,rows,start,end){
  if(!rows.length)return r.capacity;
  const changes=new Map();
  function add(at,n){changes.set(at,(changes.get(at)||0)+n);}
  for(const a of rows){
    if(a.start_at>=end||a.end_at<=start)continue;
    if(a.source==='block')return 0;
    add(Math.max(a.start_at,start),a.units);
    add(Math.min(a.end_at,end),-a.units);
  }
  let peak=0,used=0;
  for(const t of [...changes.keys()].sort((a,b)=>a-b)){used+=changes.get(t);peak=Math.max(peak,used);}
  return r.capacity-peak;
}
export function remaining(db,r,start,end,except=''){
  return freeUnits(r,reservations(db,r,start,end,except),start,end);
}
function googleActive(db,r,now){
  const link=db.get('SELECT last_sync,renew_required,token IS NOT NULL AS active FROM agenda_google WHERE company_id=?',r.company_id);
  if(link?.active)need(!link.renew_required&&link.last_sync>=now-300,'Falta actualizar Google Calendar. Inténtalo en unos minutos.',409);
  return Boolean(link?.active);
}
function canFit(db,r,b,except,now){
  need(r.mode!=='closed','La agenda de este recurso está cerrada.',409);
  if(googleActive(db,r,now)){
    if(db.get('SELECT 1 FROM agenda_busy WHERE company_id=? AND start_at<? AND end_at>?',r.company_id,b.end_at,b.start_at))
      throw new SlotConflict('Hay un bloqueo de Google Calendar en ese horario.');
  }
  if(!(remaining(db,r,b.start_at,b.end_at,except)>=b.units))
    throw new SlotConflict('Ya no queda suficiente cupo en ese horario.');
}

// A read-only preview of saved rules. Load occupancy for the entire date in
// one snapshot. The booking transaction always checks the selected slot anew.
export function availabilityForDay(db,r,date,units,nights,now=clock(),except='',inspectAt=''){
  const day=scanDay(db,r,date,units,nights,now,{except,inspectAt});
  // Reuse the same bounded search as the chat only if this day has no openings.
  if(!day.slots.length&&r.mode!=='closed'&&(units??1)<=r.capacity&&date<plus(dateAt(now),r.horizon)) {
    day.alternatives=nextSlots(db,r,{date:plus(date,1),units,nights},except,now);
  }
  return day;
}
function scanDay(db,r,date,units,nights,now,search){
  const rules=rulesForDate(r,date,now),{start,night,spans}=rules;
  const slots=[];
  if(r.mode==='closed')return {slots,reason:'El servicio está en pausa.'};
  if(!spans.length)return {slots,reason:'El negocio no tiene horarios para ese día.'};
  if(date<dateAt(now)||date>plus(dateAt(now),r.horizon))return {slots,reason:'La fecha está fuera del período de reserva.'};
  let linked;
  try{linked=search?.linked??googleActive(db,r,now);}
  catch(e){if(!(e instanceof Problem))throw e;return {slots,reason:e.message};}
  const end=start+(night?count(nights,1,90)+1:1)*day;
  let rows=reservations(db,r,start,end,search?.except);
  const calendar=linked?db.all(`SELECT start_at,end_at,'block' AS source FROM agenda_busy
    WHERE company_id=? AND start_at<? AND end_at>?`,r.company_id,end,start):[];
  if(calendar.length)rows=rows.concat(calendar);
  // A full-day closure must not consume the whole chat budget in 5-minute
  // increments. Partial closures still use the same overlap check as writes.
  if(search?.limit!==undefined&&!night&&rows.some(b=>b.source==='block'&&
      b.start_at<=start+spans[0][0]*60&&b.end_at>=start+spans.at(-1)[1]*60))return {slots};
  let checked=false,reason='';
  periods: for(const [a,b] of spans)for(let t=a;t+r.duration<=b;t+=r.step){
    if(search?.limit!==undefined){
      if(!search.budget||slots.length>=search.limit)break periods;
      const when=start+t*60;
      if(when<=now||when<search.notBefore)continue;
      --search.budget;
    }
    try{
      const time=minute(t);
      const value=slotInterval(r,{time,units,nights},now,rules);
      checked=true;
      const free=freeUnits(r,rows,value.start_at,value.end_at);
      if(free>=value.units)slots.push({time,free,...value});
    }catch(e){if(!(e instanceof Problem))throw e;reason=e.message;}
  }
  const result={slots,reason:slots.length?'':!checked&&reason?reason:'No hay cupo para esta selección. Prueba otra fecha.'};
  if(search?.inspectAt)result.inspection=examinedSlot(r,rules,search,units,nights,now,rows,calendar,slots);
  return result;
}
// Reuse the slot scan and the same constraints used by the booking write.
// Return only the reason and counters, without customer or calendar details.
function examinedSlot(r,rules,search,units,nights,now,rows,calendar,slots){
  const time=rules.night?minute(rules.h.arrival):search.inspectAt;
  const match=slots.find(slot=>slot.time===time);
  if(match)return {time,kind:'available',free:match.free,end:match.end_at};
  let slot;
  try{
    slot=slotInterval(r,{time,units,nights},now,rules);
  }catch(e){
    if(!(e instanceof Problem))throw e;
    const spans=rules.night?'':rules.spans.map(([a,b])=>minute(a)+' – '+minute(b)).join(' · ');
    return {time,kind:'rules',reason:e.message,spans};
  }
  const intersects=b=>b.start_at<slot.end_at&&b.end_at>slot.start_at;
  if(calendar.some(intersects))return {time,kind:'google'};
  if(rows.some(b=>b.source==='block'&&intersects(b)))return {time,kind:'block'};
  return {time,kind:'capacity',free:Math.max(0,freeUnits(r,rows,slot.start_at,slot.end_at))};
}

export function checkSlot(db,r,data,except='',now=clock()){
  const b=interval(r,data,now);
  canFit(db,r,b,except,now);
  return b;
}
export function suggest(db,r,data,except='',now=clock()){
  return nextSlots(db,r,data,except,now).map(slot=>human(slot.start_at));
}
export function nextSlots(db,r,data,except,now){
  const result=[];
  // The search stays bounded. Before the business's minimum notice,
  // no start can possibly pass interval(), so it should consume no budget.
  const search={except,budget:180,limit:3,notBefore:now+r.notice*60};
  try{search.linked=googleActive(db,r,now);}
  catch(e){if(!(e instanceof Problem))throw e;return [];}
  let date=data.date;
  try{midnight(date);}catch{date=dateAt(now);}
  const first=dateAt(search.notBefore),last=plus(dateAt(now),r.horizon);
  if(date<first)date=first;
  for(let i=0;i<15&&result.length<3&&search.budget>0;i++,date=plus(date,1)) {
    if(date>last)break;
    search.limit=3-result.length;
    const {slots}=scanDay(db,r,date,data.units,data.nights,now,search);
    result.push(...slots);
  }
  return result;
}

export function byId(db,c,bid){
  const b=db.get('SELECT * FROM agenda_bookings WHERE company_id=? AND id=?',c,bid||'');
  need(b,'No encontramos esa reserva.',404);return b;
}
export function exportChange(db,b){
  const g=db.get('SELECT token IS NOT NULL AS enabled FROM agenda_google WHERE company_id=?',b.company_id);
  if(!g?.enabled){
    if(g)db.run('UPDATE agenda_exports SET dirty=1 WHERE company_id=? AND booking_id=?',b.company_id,b.id);
    return;
  }
  if(b.status==='pending')return;
  db.run(`INSERT INTO agenda_exports(company_id,booking_id,event_id) VALUES(?,?,?)
    ON CONFLICT(booking_id) DO UPDATE SET dirty=1`,b.company_id,b.id,'la'+b.id);
  db.run("UPDATE agenda_google SET next_sync=0 WHERE company_id=? AND failure=''",b.company_id);
}
function record(db,b,action,actor,now){
  db.run('INSERT INTO agenda_log(booking_id,action,actor,at,rev) VALUES(?,?,?,?,?)',b.id,action,actor,now,b.revision);
  exportChange(db,b);
}
export function describe(b,r){
  return r.name+' · '+human(b.start_at)+(r.kind==='party'?' · '+b.units+' persona'+(b.units===1?'':'s'):
    r.kind==='night'?' · salida '+human(b.end_at):'')+' · #'+b.code;
}

// Called from the authorized portal POST or the confirmed WhatsApp turn,
// inside the caller's transaction. No sale or inventory change is implied.
export function updateDetail(db,c,who,d,now=clock()){
  need(operationState(db,c)==='ACTIVE','No se pudo actualizar la solicitud.',409);
  const old=byId(db,c,d.booking);
  assertRevision(old,d.revision);
  need(old.source!=='block'&&old.end_at>now&&old.status!=='cancelled','La reserva ya no admite cambios.',409);
  if(who.thread){
    need(old.thread_id===who.thread&&old.source==='whatsapp'&&old.start_at>now,'No puedes modificar esta reserva.',403);
    const r=resource(db,c,old.resource_id);
    assertRevision(r,d.resourceRevision);
    need(r.id===d.resource&&['auto','review'].includes(r.mode),'La atención automática está en pausa.',409);
  }else need(who.actor,'Necesitas permiso para editar la Agenda.',403);
  const clear=d.clear==='yes';
  if(clear)need(old.detail&&d.confirm==='yes','Confirma que quieres quitar el asunto sin cancelar la reserva.');
  const detail=clear?'':text(d.detail,'asunto de la reserva',1,240).replace(/\s+/g,' ');
  const share=Number(!clear&&d.share_detail==='yes'&&(!who.thread||!old.detail||old.share_detail));
  if(old.detail===detail&&old.share_detail===share)return old;
  db.run('UPDATE agenda_bookings SET detail=?,share_detail=?,revision=revision+1,updated_at=? WHERE company_id=? AND id=?',
    detail,share,now,c,old.id);
  const saved=byId(db,c,old.id);
  record(db,saved,'detail',who.actor||'WhatsApp',now);
  return saved;
}

// Call only inside the same BEGIN IMMEDIATE as the WhatsApp turn or the portal action.
export function change(db,c,who,action,data,now=clock()){
  need(operationState(db,c)==='ACTIVE','El negocio no está activo.',409);
  choice(action,['create','approve','move','cancel','block'],'acción');
  const existing=['move','cancel','approve'].includes(action);
  const old=existing?byId(db,c,data.booking):null;
  if(old){
    assertRevision(old,data.revision);
    need(old.status!=='cancelled'&&old.end_at>now,'Esta reserva ya terminó o fue cancelada.',409);
    if(who.thread)need(old.thread_id===who.thread && old.start_at>now,'No puedes modificar esta reserva.',403);
  }
  const r=resource(db,c,old?.resource_id||data.resource);
  if(who.thread){
    need(['auto','review'].includes(r.mode)&&!['block','approve'].includes(action),'La atención automática está en pausa.',409);
    assertRevision(r,data.resourceRevision);
  }
  let status=who.thread&&r.mode==='review'?'pending':'confirmed', slot;
  if(action==='cancel')status='cancelled';
  else if(action==='approve'){
    need(old.status==='pending'&&old.start_at>now,'La solicitud no admite confirmación.',409);
    const expected=interval({...r,notice:0},{date:dateAt(old.start_at),time:timeAt(old.start_at),units:old.units,nights:old.nights},now);
    need(expected.start_at===old.start_at&&expected.end_at===old.end_at,'El horario cambió. Elige una nueva hora para confirmar.',409);
    canFit(db,r,old,old.id,now);
  } else if(action==='block'){
    const start_at=midnight(data.date)+minutes(data.time)*60,end_at=midnight(data.until)+minutes(data.end,true)*60;
    need(end_at>start_at&&end_at>now&&end_at-start_at<=366*day,'Revisa el período del bloqueo.');
    need(remaining(db,r,start_at,end_at)===r.capacity,'Primero mueve o cancela las reservas de ese período.',409);
    slot={start_at,end_at,units:r.capacity,nights:1};
  } else {
    need(old?.source!=='block','Retira el bloqueo antes de cambiar su horario.');
    slot=checkSlot(db,r,data,old?.id||'',now);
    if(who.thread)need(data.start===slot.start_at && data.end===slot.end_at,'El horario cambió. Solicita la reserva de nuevo.',409);
    if(action==='move'&&who.thread&&r.mode==='review'&&old.status==='confirmed')
      throw new Problem('Se mantiene tu horario. El equipo debe revisar el cambio de esta reserva. '+offers.team,409);
  }
  const bid=old?.id||id();
  if(!existing){
    const name=field(data.name,1,100), contact=who.thread?'':field(data.contact||'',0,80);
    const detail=action==='block'?'':text(data.detail??'','motivo o detalle',0,240).replace(/\s+/g,' ');
    const shared=Number(Boolean(detail)&&data.share_detail==='yes');
    const code=bid.slice(0,10).toUpperCase();
    const origin=who.thread?'whatsapp':action==='block'?'block':'portal';
    const reminder=who.thread&&data.remind&&slot.start_at>now+3600?1:0;
    db.run(`INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,nights,status,source,thread_id,created_at,updated_at,reminder,detail,share_detail)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,bid,c,r.id,code,name,contact,slot.start_at,slot.end_at,slot.units,slot.nights,status,origin,who.thread||null,now,now,reminder,detail,shared);
  } else {
    const next=slot||old;
    db.run(`UPDATE agenda_bookings SET start_at=?,end_at=?,units=?,nights=?,status=?,revision=revision+1,updated_at=? WHERE id=? AND company_id=?`,
      next.start_at,next.end_at,next.units,next.nights,status,now,bid,c);
  }
  const result=byId(db,c,bid);
  record(db,result,action,who.actor||'WhatsApp',now);
  return result;
}

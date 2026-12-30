import {integer,requireThat} from '../shared/domain.mjs';
import {clock,dateAt,midnight,nextSlots,plus,resources} from './bookings.mjs';
import {googleStatus} from './google.mjs';
import {bookingExample} from './chat.mjs';

// Resolve every choice against this account's saved rules. In particular,
// a bookmark never supplies a slot, availability, price or calendar status.
export function reservationTest(db,company,query,now=clock()){
  return db.readSnapshot(()=>{
    const list=resources(db,company);
    const selected=query.get('resource');
    const takesOrders=row=>row.mode==='auto'||row.mode==='review';
    const r=selected?list.find(row=>row.id===selected):list.find(takesOrders)||list[0];
    requireThat(!selected||r,'El servicio no está disponible.',404);
    const model={list,r,today:dateAt(now)};
    if(!r||!takesOrders(r))return model;
    const google=googleStatus(db,company);
    const stale=google.connected&&(google.renew||!google.last||now-google.last>300);
    const units=r.kind==='party'?integer(query.get('units')??'1','personas',{min:1,max:Math.min(r.capacity,99999)}):1;
    const nights=r.kind==='night'?integer(query.get('nights')??'1','noches',{min:1,max:90}):1;
    const last=plus(model.today,r.horizon);
    let date=query.get('date')||model.today;
    midnight(date);
    const moved=date<model.today;
    if(moved)date=model.today;
    requireThat(date<=last,'Elige una fecha dentro del período de reserva.');
    const asked=query.has('slot')?integer(query.get('slot'),'horario',{min:1}):null;
    const slots=stale?[]:nextSlots(db,r,{date,units,nights},'',now);
    const slot=slots.find(s=>s.start_at===asked)||slots[0];
    const example=slot?bookingExample(db,r,slot,now):null;
    return {...model,last,google,stale,date,units,nights,slots,slot,example,
      moved,changed:asked!==null&&slot?.start_at!==asked};
  });
}

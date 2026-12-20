import { can } from '../access/accounts.mjs';
import { operationState } from '../businesses/operation-state.mjs';
import { clock, day, dateAt, midnight, pendingReservations } from '../agenda/bookings.mjs';
import { assistantPlan } from '../memberships/assistant-plan.mjs';
import { threadCounts } from './whatsapp-history.mjs';
import { webCounts } from './web.mjs';

// A summary of the same queues the viewer can open. Never select customer
// identities, messages, phone credentials, private notes or Google tokens.
export function attentionToday(db,actor,now=clock()){
  const company=actor?.company_id,owner=actor?.kind==='OWNER';
  if(!company||actor.businessBlocked||(!owner&&(actor.kind!=='COLLABORATOR'||!can(actor,'AI'))))return null;
  return db.readSnapshot(()=>{
    if(operationState(db,company)!=='ACTIVE')return null;
    const p=db.get(`SELECT p.phone_id,p.connected,p.enabled_since,
        length(trim(p.offering))>0 AS sheet,s.enabled,s.version
      FROM assistant_profiles p LEFT JOIN assistant_web_sites s USING(company_id)
      WHERE p.company_id=? AND p.review_state='APPROVED'`,company);
    const plan=p&&(p.enabled||!owner&&p.enabled_since!==null)?assistantPlan(db,company):null;
    const phone=p?.phone_id&&p.connected&&(owner||p.enabled_since!==null&&plan?.whatsapp);
    const site=Boolean(p?.enabled&&p.sheet&&plan?.web);
    const agenda=Boolean(db.get('SELECT 1 FROM agenda_resources WHERE company_id=? LIMIT 1',company));
    // The owner can act on Calendar setup. Select only the state needed to point
    // to the next step, keeping the calendar name and provider errors private.
    const link=owner&&db.get(`SELECT last_sync,conflict,failure<>'' AS problem,
      EXISTS(SELECT 1 FROM agenda_exports x WHERE x.company_id=g.company_id AND dirty=1) AS waiting
      FROM agenda_google g WHERE company_id=? AND token IS NOT NULL`,company);
    const calendar=!link?null:link.problem||!link.last_sync||now-link.last_sync>300?'review':
      link.conflict?'conflict':!agenda?'hours':link.waiting?'waiting':null;
    if(!phone&&!site&&!agenda&&!calendar)return null;
    const date=dateAt(now),end=midnight(date)+day;
    const bookings=agenda?db.get(`SELECT count(*) AS today,
        min(start_at) FILTER(WHERE start_at>=?) AS next
      FROM agenda_bookings WHERE company_id=? AND status='confirmed' AND source!='block'
        AND start_at<? AND end_at>?`,now,company,end,now):null;
    return {
      date,owner,calendar,
      phone:phone?threadCounts(db,company,p.phone_id).team:null,
      web:site?webCounts(db,company,p,now).team:null,
      agenda:agenda?{...bookings,pending:pendingReservations(db,company,now)}:null
    };
  });
}

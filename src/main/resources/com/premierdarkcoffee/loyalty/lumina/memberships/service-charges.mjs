import { localDay, now, uuid, isId, requireThat } from '../shared/domain.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { assistantCut } from './assistant-plan.mjs';
import { pauseExpiredChannels } from '../assistant/profile.mjs';
import { rates, calendarPrice, assistantOffer, through, money } from './rates.mjs';
import { CENT } from '../assistant/spend.mjs';

function queue(db,row,from,through,due,amount) {
  const description=rates[row.area].name+' · '+(row.months?from+' – '+through:
    row.units+(row.area==='SOCIAL'?' video'+(row.units===1?'':'s'):' diseño'))+' · '+row.id.slice(0,8);
  db.run(`INSERT INTO service_charges(id,company_id,agreement_id,service_from,through_day,due_on,amount_minor,description)
     VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(agreement_id,service_from) DO NOTHING`,
    uuid(),row.company_id,row.id,from,through,due,amount,description);
}
// The cursor and its outbox entry commit together. Only explicit, accepted service orders participate.
function closeAssistantPeriods(db,today){
  pauseExpiredChannels(db,today);
  const rows=db.all(`SELECT a.* FROM assistant_agreements a LEFT JOIN business_controls b ON b.company_id=a.company_id
    WHERE coalesce(b.state,'ACTIVE')='ACTIVE' AND b.pending_id IS NULL AND b.archived_at IS NULL
      AND a.next_start<? AND (a.stops_before IS NULL OR a.next_start<a.stops_before)`,today);
  for(const row of rows){
    let from=row.next_start;
    const metered=db.get('SELECT 1 FROM assistant_metered_channels WHERE agreement_id=? AND company_id=?',row.id,row.company_id);
    while(!row.stops_before||from<row.stops_before){
      const period=metered?calendarPrice(from,1,row.rate_minor,row.stops_before):null;
      const due=period?.cut||assistantCut(row.starts_on,from);
      if(due>today||row.stops_before&&due>row.stops_before)break;
      const last=through(due);
      let amount=row.rate_minor,label=assistantOffer(row.offer).label;
      if(period){
        // Never invoice a hold or an unresolved response. Allow an in-flight
        // request spanning midnight to settle before closing the period.
        const usage=db.get(`SELECT coalesce(sum(cost*rate_percent) FILTER(WHERE state='settled'),0)/100.0 total,
          count(*) FILTER(WHERE state='reserved' AND started>?) waiting
          FROM assistant_ai_calls WHERE agreement_id=? AND company_id=? AND day BETWEEN ? AND ?`,
          Math.floor(Date.now()/1000)-180,row.id,row.company_id,from,last);
        if(usage.waiting)break;
        const actual=Math.floor((usage.total+CENT/2)/CENT);
        amount=period.amount+actual;
        label='Comisión promocional '+money(period.amount)+' + consumo '+money(actual);
      }
      const description='Lúmina IA · '+label+' · '+from+' – '+last+' · '+row.id.slice(0,8);
      db.run(`INSERT INTO assistant_charges(id,company_id,agreement_id,service_from,through_day,due_on,amount_minor,description)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(agreement_id,service_from) DO NOTHING`,
        uuid(),row.company_id,row.id,from,last,due,amount,description);
      from=due;
    }
    if(from!==row.next_start)db.run('UPDATE assistant_agreements SET next_start=? WHERE id=?',from,row.id);
  }
}
export function closeServicePeriods(db,today=localDay()) {
  db.transaction(()=>{
    closeAssistantPeriods(db,today);
    const due=db.all(`SELECT a.* FROM service_agreements a JOIN requests r ON r.id=a.id
      LEFT JOIN business_controls b ON b.company_id=a.company_id
      WHERE coalesce(b.state,'ACTIVE')='ACTIVE' AND b.pending_id IS NULL AND b.archived_at IS NULL
        AND r.status<>'CANCELLED' AND (
          (a.months>0 AND a.next_start<? AND (a.stops_before IS NULL OR a.next_start<a.stops_before))
          OR (a.months=0 AND r.status='DELIVERED' AND NOT EXISTS(SELECT 1 FROM service_charges WHERE agreement_id=a.id)))`,
        today.slice(0,7)+'-01');
    for(const row of due){
      if(!row.months){
        queue(db,row,row.starts_on,today,today,row.units*row.rate_minor);
        continue;
      }
      let start=row.next_start;
      while(!row.stops_before||start<row.stops_before){
        const p=calendarPrice(start,row.months,row.rate_minor,row.stops_before);
        if(p.cut>today)break;
        queue(db,row,start,p.through,p.cut,p.amount);
        start=p.end;
      }
      if(start!==row.next_start)db.run('UPDATE service_agreements SET next_start=? WHERE id=?',start,row.id);
    }
  });
}
export async function syncServiceRates(db,wallets,today=localDay()) {
  closeServicePeriods(db,today);
  // The table names are fixed in source. The company, invoice and provider retry key stay bound to one outbox.
  for(const table of ['service_charges','assistant_charges'])await syncCharges(db,wallets,today,table);
}
async function syncCharges(db,wallets,today,table){
  const rows=db.all(`SELECT s.* FROM ${table} s LEFT JOIN business_controls b ON b.company_id=s.company_id
    WHERE s.invoice_id IS NULL AND (s.retry_after IS NULL OR s.retry_after<=?) AND s.due_on<=?
    AND coalesce(b.state,'ACTIVE')='ACTIVE' AND b.pending_id IS NULL AND b.archived_at IS NULL
    ORDER BY s.due_on,s.id LIMIT 20`,now(),today);
  for(const row of rows){
    try{
      requireOperating(db,row.company_id);
      const company=await wallets.ensureBillingAccount(row.company_id);
      const tenant=company.loyalty_tenant;
      requireOperating(db,row.company_id);
      requireThat(isId(tenant)&&company.id===row.company_id,'No se pudo verificar la cuenta de cobro.');
      // Bind the destination before sending. A lost response must retry the same key on the same account.
      const claim=db.run(`UPDATE ${table} SET tenant_id=? WHERE id=? AND invoice_id IS NULL
        AND (tenant_id IS NULL OR tenant_id=?) AND EXISTS(SELECT 1 FROM companies WHERE id=? AND loyalty_tenant=?)`,
        tenant,row.id,tenant,row.company_id,tenant);
      requireThat(claim.changes===1,'Revisa la cuenta de cobro.');
      const invoice=await wallets.controlRemote(tenant,'charges',{method:'POST',key:row.id,
        body:{amountMinor:row.amount_minor,description:row.description,dueOn:row.due_on}});
      requireThat(isId(invoice?.id),'El cargo quedó pendiente de verificación.');
      db.run(`UPDATE ${table} SET invoice_id=?,retry_after=NULL WHERE id=? AND tenant_id=? AND invoice_id IS NULL`,invoice.id,row.id,tenant);
    }catch{
      const backoff=Math.min(3600,30*2**Math.min(7,row.attempts));
      db.run(`UPDATE ${table} SET attempts=attempts+1,retry_after=? WHERE id=? AND invoice_id IS NULL`,new Date(Date.now()+backoff*1000).toISOString(),row.id);
    }
  }
}

import {localDay} from '../shared/domain.mjs';

// Registered in the send transaction, before a fast Meta callback can arrive.
// Historical SENT rows do not establish delivery. Neither do HTTP acknowledgements.
export function stageReply(db,job){
  db.run(`INSERT INTO assistant_reply_usage(seq,company_id)
    SELECT m.seq,t.company_id FROM assistant_messages m JOIN assistant_threads t ON t.id=m.thread_id
    WHERE m.seq=? AND t.company_id=? AND t.phone_id=? AND m.source='CUSTOMER' AND m.state='SENDING'
    ON CONFLICT(seq) DO NOTHING`,job.seq,job.company_id,job.phone_id);
}

export function confirmReply(db,company,seq,receipt){
  db.run(`UPDATE OR IGNORE assistant_reply_usage SET confirmed_on=?,receipt=?
    WHERE seq=? AND company_id=? AND confirmed_on IS NULL`,localDay(),receipt,seq,company);
}

export function countWebReply(db,company){
  db.run(`INSERT INTO assistant_web_usage(company_id,day,replies) VALUES(?,?,1)
    ON CONFLICT(company_id,day) DO UPDATE SET replies=replies+1`,company,localDay());
}

// Daily summary for the owner's channel shortcuts. Both lookups use the day indexes.
export function usageToday(db,company,today=localDay()){
  return db.get(`SELECT
    (SELECT count(*) FROM assistant_reply_usage WHERE company_id=? AND confirmed_on=?) AS whatsapp,
    coalesce((SELECT replies FROM assistant_web_usage WHERE company_id=? AND day=?),0) AS web`,
    company,today,company,today);
}

// Work with Ecuador calendar dates. Count WhatsApp on the day of first confirmation.
export function usageReport(db,company,today=localDay()){
  const days=Array.from({length:30},(_,i)=>({
    day:new Date(Date.parse(today)-(29-i)*86400000).toISOString().slice(0,10),whatsapp:0,web:0
  }));
  const byDate=new Map(days.map(d=>[d.day,d]));
  const range=[company,days[0].day,today];
  for(const row of db.all(`SELECT confirmed_on day,count(*) n FROM assistant_reply_usage
    WHERE company_id=? AND confirmed_on BETWEEN ? AND ? GROUP BY confirmed_on`,...range)){
    byDate.get(row.day).whatsapp=row.n;
  }
  for(const row of db.all(`SELECT day,replies FROM assistant_web_usage
    WHERE company_id=? AND day BETWEEN ? AND ?`,...range)){
    byDate.get(row.day).web=row.replies;
  }
  const periods=[1,7,30].map(length=>{
    const totals={length,whatsapp:0,web:0,total:0};
    for(const day of days.slice(-length)){
      totals.whatsapp+=day.whatsapp;
      totals.web+=day.web;
    }
    totals.total=totals.whatsapp+totals.web;
    return totals;
  });
  return {today,from:days[0].day,periods,days:days.reverse()};
}

import {isId,localDay,requireThat} from '../shared/domain.mjs';
import {blockedStamp,control,gate,CENT} from './spend.mjs';
import {calendarPrice} from '../memberships/rates.mjs';

const sums=`coalesce(sum(cost),0) cost,coalesce(sum(held),0) held,coalesce(sum(input),0) input,
  coalesce(sum(output),0) output,coalesce(sum(cached),0) cached,coalesce(sum(written),0) written,
  coalesce(sum(seconds),0) seconds,count(*) calls,count(*) FILTER(WHERE state IN ('reserved','unknown')) pending,
  count(*) FILTER(WHERE state='rejected') rejected`;

export function threadSpend(db,actor,company,channel,id){
  const blocked=gate(db,company,channel,id);
  const stamp=blocked&&channel==='whatsapp'?blockedStamp(db,company,id):'';
  if(actor.kind==='COLLABORATOR')return {blocked,stamp};
  const month=localDay().slice(0,7);
  return {blocked,stamp,...control(db,company,channel,id),...db.get(`SELECT `+sums+` FROM assistant_ai_calls
    WHERE company_id=? AND channel=? AND thread=? AND day BETWEEN ? AND ?`,
    company,channel,String(id),month+'-01',month+'-31')};
}

export function spendReport(db,actor,query){
  const admin=actor.kind==='AGENCY';
  requireThat(admin||actor.kind==='OWNER'&&!query.has('business'),'Abre el consumo desde tu negocio.',403);
  const company=admin?query.get('business'):actor.company_id;
  const current=localDay().slice(0,7),month=query.get('month')??current;
  requireThat(/^20\d\d-(?:0[1-9]|1[012])$/.test(month)&&month<=current,'Selecciona un mes válido.');
  const page=query.get('page')||'1';
  requireThat(/^[1-9]\d{0,6}$/.test(page),'La página no es válida.');
  return db.readSnapshot(()=>{
    const business=company&&isId(company)&&db.get(`SELECT c.id,c.name FROM companies c
      JOIN assistant_profiles p ON p.company_id=c.id WHERE c.id=?`,company);
    requireThat(business||admin&&company===null,'No se encontró el negocio de Lúmina IA.',404);
    const where=' FROM assistant_ai_calls WHERE day BETWEEN ? AND ?'+(company?' AND company_id=?':'');
    const params=[month+'-01',month+'-31',...(company?[company]:[])];
    const group=(key,sort)=>db.all('SELECT '+key+','+sums+where+' GROUP BY '+key+' ORDER BY '+sort,...params);
    const total=db.get('SELECT '+sums+where,...params);
    const channel=group('channel','cost DESC'),days=group('day','day DESC'),kinds=group('model,kind','cost DESC');
    const range=company?where+" AND channel!='preview' GROUP BY channel,thread":null;
    const count=db.get(company?'SELECT count(*) n FROM (SELECT 1'+range+')':'SELECT count(*) n FROM assistant_profiles',
      ...(company?params:[])).n;
    const size=25,index=Math.min(Number(page),Math.max(1,Math.ceil(count/size))),offset=(index-1)*size;
    const rows=company?db.all(`SELECT r.*,t.peer,s.paused FROM (SELECT channel,thread,`+sums+range+`
      ORDER BY cost DESC,channel,thread LIMIT ? OFFSET ?) r
      LEFT JOIN assistant_threads t ON r.channel='whatsapp' AND t.company_id=? AND t.id=r.thread
      LEFT JOIN assistant_spend_controls s ON s.company_id=? AND s.channel=r.channel AND s.thread=r.thread
      ORDER BY r.cost DESC,r.channel,r.thread`,...params,size,offset,company,company):
      db.all(`SELECT p.company_id,c.name,coalesce(a.cost,0) cost,coalesce(a.held,0) held,
        coalesce(a.input,0) input,coalesce(a.output,0) output,coalesce(a.calls,0) calls,s.paused,s.limit_cents,
        (z.revision IS NOT NULL OR coalesce(a.cost,0)+coalesce(a.held,0)>=s.limit_cents*?) blocked
        FROM assistant_profiles p JOIN companies c ON c.id=p.company_id
        LEFT JOIN (SELECT company_id,`+sums+where+` GROUP BY company_id) a ON a.company_id=p.company_id
        LEFT JOIN assistant_spend_controls s ON s.company_id=p.company_id AND s.channel='all'
        LEFT JOIN assistant_spend_stops z ON z.company_id=p.company_id AND z.month=? AND z.revision=s.revision
        ORDER BY cost DESC,c.name,p.company_id LIMIT ? OFFSET ?`,CENT,...params,month,size,offset);
    if(admin)for(const row of rows)delete row.peer;
    const settings=company&&month===current?{...control(db,company),blocked:gate(db,company,'preview','')}:null;
    const agreement=company&&db.get(`SELECT a.id,a.starts_on,a.stops_before,a.rate_minor,h.amount_minor
      FROM assistant_agreements a LEFT JOIN assistant_charges h ON h.agreement_id=a.id AND h.company_id=a.company_id
       AND h.service_from BETWEEN ? AND ?
      WHERE a.company_id=? AND a.starts_on<=? AND (a.stops_before IS NULL OR a.stops_before>?)
       AND EXISTS(SELECT 1 FROM assistant_metered_channels m WHERE m.agreement_id=a.id)
      ORDER BY a.starts_on DESC LIMIT 1`,month+'-01',month+'-31',company,month+'-31',month+'-01');
    let billing;
    if(agreement){
      const start=agreement.starts_on>month+'-01'?agreement.starts_on:month+'-01';
      const fee=calendarPrice(start,1,agreement.rate_minor,agreement.stops_before);
      const measured=db.get('SELECT coalesce(sum(cost),0) cost'+where+" AND state='settled' AND agreement_id=?",...params,agreement.id);
      billing={fee,usage:Math.floor((measured.cost+CENT/2)/CENT),issued:agreement.amount_minor};
    }
    return {business,admin,current,month,total,settings,channel,days,kinds,rows,count,index,more:index*size<count,billing};
  });
}

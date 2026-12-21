import {localDay} from '../shared/domain.mjs';

// The latest owner instruction wins. Time passing never changes contracts,
// account permissions or the original service activation record.
export function pauseChoice(db,company,service){
  return db.get('SELECT id,action,starts_on,period_end,renewal FROM service_pauses WHERE company_id=? AND service=? ORDER BY seq DESC LIMIT 1',company,service);
}
export function servicePaused(db,company,service,day=localDay()){
  // Wallet access ends on the signed calendar. A new accepted subscription
  // must never be masked by an earlier non-renewal.
  if(service==='WALLET')return false;
  const choice=pauseChoice(db,company,service);
  return choice?.action==='pause'&&choice.starts_on<=day;
}
export function servicePauses(db,company){
  return new Map(db.all("SELECT service,starts_on,period_end,renewal FROM latest_service_pauses WHERE company_id=? AND action='pause' AND service<>'WALLET'",company)
    .map(row=>[row.service,row]));
}

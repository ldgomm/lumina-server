import { createHash } from 'node:crypto';
import { requireOwner } from '../access/accounts.mjs';
import { isId, localDay, requireThat, text, uuid } from '../shared/domain.mjs';
import { rates } from './rates.mjs';
import { acceptService, serviceQuote } from './service-checkout.mjs';

// This is a public choice of services, never an amount, account identifier or redirect URL.
export function decodePick(value) {
  const hit=typeof value==='string'&&/^(1|12)-([01])([01])([01])-(0|[1-9]\d?|100)$/.exec(value);
  if(!hit||hit[2]+hit[3]+hit[4]==='000'&&hit[5]==='0')return null;
  const [,months,web,maps,brand,quantity]=hit;
  return {pick:value,months,web:web==='1',maps:maps==='1',brand:brand==='1',quantity};
}
export function selectedServices(form) {
  if(form.pick!==undefined)return decodePick(form.pick);
  const flags=[form.web,form.maps,form.brand];
  if(flags.some(value=>value!==undefined&&value!=='yes'))return null;
  return decodePick(`${form.cycle}-${flags.map(value=>value?'1':'0').join('')}-${form.videos}`);
}
export function selectedItems(selection) {
  const parts=[];
  for(const area of ['WEB','MAPS','BRAND','SOCIAL']){
    const recurring=Boolean(rates[area].monthly);
    const quantity=area==='SOCIAL'?selection.quantity:'1';
    if(area==='SOCIAL'?quantity==='0':!selection[area.toLowerCase()])continue;
    parts.push({area,months:recurring?selection.months:'0',quantity});
  }
  return parts;
}
export function selectionLabel(selection){
  return selectedItems(selection).map(i=>i.area==='SOCIAL'?i.quantity+(i.quantity==='1'?' video':' videos'):
    rates[i.area].name+(i.months==='0'?'':i.months==='1'?' mensual':' anual')).join(' · ');
}
const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const requestId=(key,area)=>{
  const h=digest(['selection-1',key,area]);
  return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'a'+h.slice(17,20),h.slice(20,32)].join('-');
};
function confirmedVersion(actor,company,selection,key,lines){
  return digest([actor.id,company.id,selection.pick,key,lines.map(l=>l.fingerprint)]);
}
export function reviewSelection(db,actor,company,input) {
  requireOwner(actor);
  const selection=selectedServices(input);
  requireThat(selection,'Selecciona al menos un servicio y revisa la cantidad de videos.');
  const key=uuid(),day=localDay();
  const lines=selectedItems(selection).map(item=>serviceQuote(db,actor,company,item,day));
  return {selection,lines,key,version:confirmedVersion(actor,company,selection,key,lines)};
}
export function acceptSelection(db,actor,company,input) {
  requireOwner(actor);
  const selection=decodePick(input.pick),key=input.selection_key;
  requireThat(selection&&isId(key)&&input.consent==='yes','Revisa tu selección y confirma los importes.');
  requireThat(actor.company_id===company?.id,'Solo puedes contratar para tu negocio.',403);
  return db.transaction(()=>{
    const items=selectedItems(selection).map(item=>({...item,request_key:requestId(key,item.area)}));
    const prior=items.map(item=>db.get('SELECT fingerprint FROM service_agreements WHERE id=? AND company_id=? AND owner_id=?',item.request_key,company.id,actor.id));
    const replay=prior.every(Boolean);
    requireThat(replay||!prior.some(Boolean),'El pedido ya se procesó con otros servicios.',409);
    // A replay reuses the accepted snapshot even after midnight. A new review uses one Ecuador business day.
    const day=localDay();
    const lines=replay?prior:items.map(item=>serviceQuote(db,actor,company,item,day));
    requireThat(input.version===confirmedVersion(actor,company,selection,key,lines),'La fecha o los servicios cambiaron. Revisa el total de nuevo.',409);
    const inner={...db,transaction:work=>work()};
    return items.map((item,i)=>acceptService(inner,actor,company,{...item,consent:'yes',
      fingerprint:lines[i].fingerprint,brief:text(input['brief_'+item.area]||'','indicaciones',0,2000)}));
  });
}

import { createHash } from 'node:crypto';
import { event, integer, isId, localDay, now, requireThat, text, uuid } from '../shared/domain.mjs';
import { requireOwner } from '../access/accounts.mjs';
import {pauseChoice} from '../businesses/service-pause-state.mjs';
import { requireOperating } from '../businesses/control.mjs';
import { checkSelection } from './coverage.mjs';
import { createRequest } from '../production/production.mjs';
import { rates, calendarPrice, money, readableDay } from './rates.mjs';

function ownerAccount(db,actor,company) {
  requireOwner(actor);
  requireThat(company?.id===actor.company_id&&db.get("SELECT 1 FROM accounts WHERE id=? AND company_id=? AND kind='OWNER' AND active=1 AND revision=?",actor.id,company.id,actor.revision),
    'Vuelve a ingresar con la cuenta del dueño.',403);
  requireOperating(db,company.id);
}
export function serviceQuote(db,actor,company,input,day=localDay()) {
  ownerAccount(db,actor,company);
  const area=input.area;
  requireThat(['WEB','MAPS','SOCIAL','BRAND'].includes(area),'Elige un servicio del catálogo.');
  requireThat(pauseChoice(db,company.id,area)?.action!=='pause',
    'Revisa la pausa de este servicio en Mis servicios antes de contratar.',409);
  const item=rates[area],months=integer(input.months||'0','período',{max:12});
  const units=integer(input.quantity||'1','cantidad',{min:1,max:area==='SOCIAL'?100:1});
  requireThat(item.unit?months===0:[1,12].includes(months),'Elige una frecuencia válida.');
  if(months){
    checkSelection(db,{company_id:company.id,start_when:'TODAY'},[{term:'MONTHLY',months,wallet:'NONE',
      name:item.name,starts_on:day,ends_before:'9999-12-31',items:[{service:item.service,quantity:1}],units:1}]);
  }
  const rate=item.unit||(months===1?item.monthly:item.yearly);
  const period=months?calendarPrice(day,months,rate):null;
  const amount=period?period.amount:rate*units;
  const name=area==='SOCIAL'?units+(units===1?' video':' videos'):item.name;
  const terms=months?`${name} · ${money(rate)} al ${months===1?'mes':'año'}. Del ${readableDay(day)} al ${readableDay(period.through)} se cobran ${money(amount)} el ${readableDay(period.cut)}. Renovación automática ${months===1?'el día 1 de cada mes':'el 1 de enero'}. Puedes detener la renovación en Paquetes y servicios, dentro de Mis servicios.`:
    `${name} · ${money(amount)} en un solo pago al entregar. ${area==='BRAND'?'Incluye logos y tipografías.':item.intro}`;
  const fingerprint=createHash('sha256').update(JSON.stringify([company.id,actor.id,area,months,units,rate,day,terms])).digest('hex');
  return {area,item,name,months,units,rate,amount,day,period,terms,fingerprint};
}
export function acceptService(db,actor,company,input) {
  return db.transaction(()=>{
    ownerAccount(db,actor,company);
    const id=input.request_key,brief=text(input.brief||'','indicaciones',0,2000);
    requireThat(input.consent==='yes'&&isId(id),'Confirma el precio y las condiciones del servicio.');
    const prior=db.get(`SELECT a.*,r.brief FROM service_agreements a JOIN requests r ON r.id=a.id WHERE a.id=?`,id);
    if(prior){
      requireThat(prior.owner_id===actor.id&&prior.company_id===company.id&&prior.fingerprint===input.fingerprint&&prior.brief===brief
        &&prior.area===input.area&&String(prior.months)===input.months&&String(prior.units)===input.quantity,'Este formulario ya fue utilizado.',409);
      return id;
    }
    requireThat(db.get('SELECT approved FROM companies WHERE id=?',company.id)?.approved,'Tu negocio necesita verificación para confirmar un servicio.',409);
    const q=serviceQuote(db,actor,company,input);
    requireThat(input.fingerprint===q.fingerprint,'El día o el precio cambiaron. Revisa de nuevo el primer pago.',409);
    requireThat(!db.get('SELECT id FROM requests WHERE id=?',id),'Vuelve a abrir el formulario.',409);
    const stamp=now();
    if(db.run(`INSERT INTO company_services VALUES(?,?,'ACTIVE',?,?) ON CONFLICT(company_id,service) DO NOTHING`,company.id,q.area,actor.id,stamp).changes)
      event(db,actor,company.id,'SERVICE',q.area,'SERVICIO_ACTIVADO','',q.area);
    // Keep service activation, production, accepted quote and billing cursor in a single SQLite transaction.
    createRequest({...db,transaction:fn=>fn()},{...actor,services:[...(actor.services||[]),q.area]},company,
      {type:'CONTENT',channel:q.area,service:q.item.service,quantity:String(q.units),title:q.name+(q.months===1?' · Mensual':q.months?' · Anual':''),
        brief,request_key:id});
    db.run("UPDATE requests SET status='APPROVED',revision=revision+1 WHERE id=? AND company_id=?",id,company.id);
    db.run("INSERT INTO quotes(id,company_id,request_id,revision,amount_minor,terms,status,created_at) VALUES(?,?,?,1,?,?,'ACCEPTED',?)",
      uuid(),company.id,id,q.amount,q.terms,stamp);
    db.run(`INSERT INTO service_agreements(id,company_id,owner_id,area,months,units,rate_minor,starts_on,next_start,accepted_at,terms,fingerprint)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,id,company.id,actor.id,q.area,q.months,q.units,q.rate,q.day,q.day,stamp,q.terms,q.fingerprint);
    event(db,actor,company.id,'REQUEST',id,'TARIFA_ACEPTADA','El dueño confirmó las condiciones del servicio.',q.area);
    return id;
  });
}
export function stopService(db,actor,company,input) {
  db.transaction(()=>{
    ownerAccount(db,actor,company);
    const row=db.get('SELECT * FROM service_agreements WHERE company_id=? AND id=? AND months>0',company.id,input.id||'');
    requireThat(row&&input.confirm==='yes','Confirma que deseas detener la renovación.');
    if(row.stops_before)return;
    const end=calendarPrice(localDay(),row.months,row.rate_minor).cut;
    requireThat(input.end===end,'El período cambió. Vuelve a revisar la fecha de finalización.',409);
    db.run('UPDATE service_agreements SET stops_before=? WHERE id=?',end,row.id);
    event(db,actor,company.id,'REQUEST',row.id,'RENOVACIÓN_DETENIDA',end,row.area);
  });
}
export function serviceHistory(db,company) {
  if(!company)return [];
  return db.all(`SELECT a.*,r.status,
    (SELECT due_on FROM service_charges WHERE agreement_id=a.id AND invoice_id IS NULL ORDER BY due_on LIMIT 1) AS pending,
    (SELECT count(*) FROM service_charges WHERE agreement_id=a.id AND invoice_id IS NOT NULL) AS issued,
    (SELECT sum(amount_minor) FROM service_charges WHERE agreement_id=a.id AND invoice_id IS NULL) AS pending_minor
    FROM service_agreements a JOIN requests r ON r.id=a.id WHERE a.company_id=?
    ORDER BY a.months>0 AND a.stops_before IS NULL DESC,a.accepted_at DESC`,company.id);
}

import {createHash} from 'node:crypto';
import {pauseEnded} from '../assistant/channels.mjs';
import {requireOwner} from '../access/accounts.mjs';
import {requireOperating} from '../businesses/control.mjs';
import {trialEnd} from './trial.mjs';
import {dateOnly,event,isId,localDay,now,requireThat,uuid} from '../shared/domain.mjs';
import {assistantOffer,money,readableDay,through} from './rates.mjs';

// End-exclusive local dates. Preserve the original billing day across short months.
export function assistantCut(start,day=start) {
  const [year,month]=dateOnly(day).split('-').map(Number);
  const anchor=Number(dateOnly(start).slice(-2));
  const on=m=>new Date(Date.UTC(year,m,Math.min(anchor,new Date(Date.UTC(year,m+1,0)).getUTCDate()))).toISOString().slice(0,10);
  const current=on(month-1);
  return current>day?current:on(month);
}

export function assistantPlan(db,company,day=localDay()){
  const profile=db.get(`SELECT p.review_state,p.connected,l.company_id AS prior,t.started_on,t.ends_before
    FROM assistant_profiles p LEFT JOIN assistant_prior_access l USING(company_id)
    LEFT JOIN assistant_trials t USING(company_id) WHERE p.company_id=?`,company);
  const base={day,prepared:Boolean(profile),tracked:false,available:true,whatsapp:false,web:false};
  if(!profile)return base;
  if(profile.prior)return {...base,prior:true,available:false,whatsapp:true,web:true,tracked:true,
    label:'Acceso anterior',summary:'Se mantienen las condiciones de tu negocio. No se contrató un plan nuevo.'};
  const row=db.get(`SELECT * FROM assistant_agreements WHERE company_id=?
    ORDER BY stops_before IS NULL DESC,(stops_before>starts_on AND stops_before>?) DESC,accepted_at DESC,rowid DESC LIMIT 1`,company,day);
  const agreement=row&&(!row.stops_before||row.stops_before>day)&&row.stops_before!==row.starts_on?row:null;
  const current=agreement&&agreement.starts_on<=day;
  const free=!current&&profile.started_on<=day&&day<profile.ends_before;
  const info={...base,tracked:Boolean(row||profile.started_on),available:!row&&!profile.started_on,
    connected:profile.review_state==='APPROVED'&&!!profile.connected,free,endsBefore:profile.ends_before,
    agreement,previous:row?.id,whatsapp:!!current||free,web:!!current&&agreement.offer==='AI_WEB'};
  if(agreement){
    const scheduled=agreement.starts_on>day;
    const cut=scheduled?assistantCut(agreement.starts_on):assistantCut(agreement.starts_on,day);
    const label=assistantOffer(agreement.offer).label;
    const detail=agreement.stops_before?'Sin renovación. Último día '+readableDay(through(agreement.stops_before))+'.':
      scheduled?'Gratis hasta el '+readableDay(through(agreement.starts_on))+'. El plan se activa automáticamente el '+readableDay(agreement.starts_on)+'. Primer cargo el '+readableDay(cut)+'.':
      'Próximo cargo el '+readableDay(cut)+'.';
    return {...info,cut,scheduled,label:scheduled?'Continuidad confirmada':agreement.stops_before?'Sin renovación':'Plan activo',
      summary:label+' · '+money(agreement.rate_minor)+' al mes. '+detail};
  }
  if(free)return {...info,label:'Mes gratis activo',summary:'WhatsApp gratis hasta el '+readableDay(through(profile.ends_before))+'. Sin renovación automática.'};
  if(info.tracked)return {...info,label:row?'Plan finalizado':'Prueba finalizada',
    summary:'Tus datos siguen disponibles. Elige un plan para volver a activar las respuestas.'};
  return info;
}

function owner(db,actor){
  requireOwner(actor);
  requireThat(db.get("SELECT 1 FROM accounts WHERE id=? AND company_id=? AND kind='OWNER' AND active=1 AND revision=?",
    actor.id,actor.company_id,actor.revision),'Tu acceso cambió. Abre tu cuenta otra vez.',403);
  requireOperating(db,actor.company_id);
}

// The only offer that starts a new trial. Bind the exact dates, account, line,
// approval revision and wording before enabling replies in the same transaction.
export function trialQuote(actor,profile,plan){
  requireThat(actor.kind==='OWNER'&&actor.company_id===profile.company_id&&plan.connected&&plan.available,
    'Vuelve a revisar la conexión y el plan de WhatsApp.',409);
  const offer=assistantOffer('AI'),day=plan.day,start=trialEnd(day),trial=through(start),cut=assistantCut(start);
  const renewal='Al terminar la prueba se activa automáticamente el plan de '+offer.price+' al mes. '+
    'Puedes cancelar la continuidad sin cargo hasta el '+readableDay(trial)+' en Mi plan de Lúmina IA. '+
    'Después se renueva cada mes hasta que lo canceles. El cargo se registra al cierre de cada mes de pago. '+
    'Pausar o desvincular WhatsApp no cancela el plan. No se debita dinero de tu banco.';
  const consent='Acepto los términos de uso y cobro de Lúmina IA, la activación automática por '+offer.price+' al mes y la renovación mensual.';
  const terms='Lúmina IA · WhatsApp. Primer mes gratis del '+readableDay(day)+' al '+readableDay(trial)+
    '. Hoy pagas $0. El plan de pago empieza el '+readableDay(start)+'. El primer cargo de '+offer.price+
    ' se registra el '+readableDay(cut)+'. '+renewal+' '+consent+' Términos de uso en /terms#assistant-plan.';
  const fingerprint=createHash('sha256').update(JSON.stringify(['assistant-trial',actor.company_id,actor.id,
    actor.revision,profile.revision,profile.phone_id,offer.code,offer.rate,day,start,cut,terms])).digest('hex');
  return {key:uuid(),fingerprint,offer,start,cut,trial,terms,consent,renewal,initial:true};
}

function saveAgreement(db,actor,key,q){
  db.run(`INSERT INTO assistant_agreements(id,company_id,owner_id,offer,rate_minor,accepted_at,terms,fingerprint,starts_on,next_start)
    VALUES(?,?,?,?,?,?,?,?,?,?)`,key,actor.company_id,actor.id,q.offer.code,q.offer.rate,now(),q.terms,q.fingerprint,q.start,q.start);
  event(db,actor,actor.company_id,'SERVICE','AI','PLAN_IA_ACEPTADO',key,'AI');
}

// Existing trials and signed plans keep their own terms. Re-enabling a line
// never starts a new free period or inserts a second agreement.
export function activateAssistantTrial(db,actor,profile,data,day=localDay()){
  owner(db,actor);
  const id=actor.company_id,plan=assistantPlan(db,id,day);
  if(plan.whatsapp){
    requireThat(data.plan_key===undefined&&data.fingerprint===undefined,'La suscripción cambió. Revisa de nuevo tu plan.',409);
    return;
  }
  requireThat(plan.connected&&plan.available,'Tu prueba terminó. Revisa tu plan de Lúmina IA para continuar.',409);
  const q=trialQuote(actor,profile,plan);
  requireThat(isId(data.plan_key)&&data.consent==='yes','Acepta los términos de uso, la continuidad y el cobro mensual para iniciar el mes gratis.');
  requireThat(data.fingerprint===q.fingerprint&&!db.get('SELECT 1 FROM assistant_agreements WHERE id=?',data.plan_key),
    'Cambiaron las condiciones o la fecha. Revisa de nuevo tu plan.',409);
  db.run('INSERT INTO assistant_trials(company_id,owner_id,started_on,ends_before) VALUES(?,?,?,?)',id,actor.id,day,q.start);
  event(db,actor,id,'SERVICE','AI','PRUEBA_IA_ACTIVADA',q.start,'AI');
  saveAgreement(db,actor,data.plan_key,q);
}

export function replaceableTrial(plan,actor){
  return plan.free&&plan.scheduled&&plan.agreement?.offer==='AI'&&!plan.agreement.stops_before&&plan.agreement.owner_id===actor.id;
}

export function assistantQuote(db,actor,code,day=localDay()){
  owner(db,actor);
  const offer=assistantOffer(code),id=actor.company_id,plan=assistantPlan(db,id,day);
  const replace=offer?.web&&replaceableTrial(plan,actor)?plan.agreement.id:null;
  requireThat(offer&&plan.prepared&&!plan.prior&&(!plan.agreement||replace),'Revisa tu plan actual de Lúmina IA.',409);
  requireThat(db.get("SELECT 1 FROM assistant_profiles WHERE company_id=? AND review_state='APPROVED'",id),'Tu ficha requiere aprobación.',409);
  requireThat(offer.web||plan.connected&&!plan.available,'Vincula WhatsApp y empieza tu mes gratis antes de contratar.',409);
  const start=!offer.web&&plan.free?plan.endsBefore:day;
  const cut=assistantCut(start);
  const amount=money(offer.rate);
  const trial=!offer.web&&plan.free?through(start):null;
  const transition=offer.web?(plan.free?'Al activar el combo termina hoy tu prueba de WhatsApp. Los días restantes no se acumulan.'+
      (replace?' Se cancela el plan de '+money(plan.agreement.rate_minor)+' al mes que todavía no empieza. Solo pagarás el combo.':''):
    'El combo no incluye el mes gratis de WhatsApp.'):'';
  const renewal='El cargo se registra al terminar cada mes de pago. La renovación es mensual hasta que la detengas en Paquetes y servicios. '+
    'Pausar las respuestas no detiene el plan. No se debita dinero de tu banco.';
  const consent=(replace?'Acepto sustituir el plan pendiente por el combo. ':'')+
    'Acepto los términos de uso y cobro de '+offer.label+' por '+offer.price+' al mes y su renovación mensual.';
  const terms=['Lúmina IA · '+offer.label+' por '+amount+' al mes'+(offer.web?' en total':'')+'.',
    trial?'Tu prueba sigue gratis hasta el '+readableDay(trial)+'.':transition,
    'El plan empieza el '+readableDay(start)+'. El primer cargo de '+amount+' se registra el '+readableDay(cut)+'.',renewal,consent,'Términos de uso en /terms#assistant-plan.'].filter(Boolean).join(' ');
  const fingerprint=createHash('sha256').update(JSON.stringify([id,actor.id,actor.revision,code,offer.rate,day,terms,plan.previous])).digest('hex');
  return {key:uuid(),fingerprint,offer,start,cut,trial,transition,renewal,terms,consent,replace};
}

// The caller owns the transaction. A website and its combined plan must commit together.
export function acceptAssistant(db,actor,code,data,day=localDay()){
  owner(db,actor);
  const id=actor.company_id,key=data.plan_key;
  requireThat(isId(key)&&data.consent==='yes','Confirma las condiciones del plan de Lúmina IA.');
  const prior=db.get('SELECT * FROM assistant_agreements WHERE id=?',key);
  if(prior){
    requireThat(prior.company_id===id&&prior.owner_id===actor.id&&prior.offer===code&&prior.fingerprint===data.fingerprint,
      'Este formulario ya se usó.',409);
    return key;
  }
  const q=assistantQuote(db,actor,code,day);
  requireThat(q.fingerprint===data.fingerprint,'Cambiaron las condiciones o la fecha. Revisa de nuevo tu plan.',409);
  pauseEnded(db,id,assistantPlan(db,id,day));
  if(q.replace){
    // The reviewed bundle explicitly replaces only a future WhatsApp plan.
    // If website setup fails, the caller rolls back both changes together.
    const update=db.run(`UPDATE assistant_agreements SET stops_before=starts_on
      WHERE id=? AND company_id=? AND owner_id=? AND starts_on>? AND offer='AI' AND stops_before IS NULL`,
      q.replace,id,actor.id,day);
    requireThat(update.changes===1,'Tu plan cambió. Vuelve a revisar los canales.',409);
    event(db,actor,id,'SERVICE','AI','PLAN_IA_REEMPLAZADO',q.replace+' · '+key,'AI');
  }
  saveAgreement(db,actor,key,q);
  return key;
}
export function stopAssistant(db,actor,data,day=localDay()){
  owner(db,actor);
  const id=actor.company_id;
  const row=db.get('SELECT * FROM assistant_agreements WHERE company_id=? AND id=?',id,data.plan_key||'');
  requireThat(row&&row.owner_id===actor.id&&data.confirm==='yes','Confirma que deseas detener la renovación de Lúmina IA.');
  if(row.stops_before)return;
  const end=day<row.starts_on?row.starts_on:assistantCut(row.starts_on,day);
  requireThat(data.end===end,'El período cambió. Vuelve a revisar la fecha.',409);
  db.run('UPDATE assistant_agreements SET stops_before=? WHERE id=?',end,row.id);
  event(db,actor,id,'SERVICE','AI','RENOVACIÓN_IA_DETENIDA',row.id+' · '+end,'AI');
}

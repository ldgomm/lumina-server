import {createHash} from 'node:crypto';
import {servicePaused} from '../businesses/service-pause-state.mjs';
import {pauseEnded} from '../assistant/channels.mjs';
import {requireOwner} from '../access/accounts.mjs';
import {requireOperating} from '../businesses/control.mjs';
import {dateOnly,event,isId,localDay,now,requireThat,uuid} from '../shared/domain.mjs';
import {agreementRate,rateText,recordRate,terraPercent} from './assistant-pricing.mjs';
import {assistantOffer,assistantFee,calendarPrice,money,readableDay,through} from './rates.mjs';

// End-exclusive local dates. Preserve the original billing day across short months.
export function assistantCut(start,day=start) {
  const [year,month]=dateOnly(day).split('-').map(Number);
  const anchor=Number(dateOnly(start).slice(-2));
  const on=m=>new Date(Date.UTC(year,m,Math.min(anchor,new Date(Date.UTC(year,m+1,0)).getUTCDate()))).toISOString().slice(0,10);
  const current=on(month-1);
  return current>day?current:on(month);
}

export function assistantPlan(db,company,day=localDay()){
  const plan=acceptedAccess(db,company,day);
  if(!plan.prepared||!servicePaused(db,company,'AI',day))return plan;
  // Retain signed terms and the trial clock. Neither channel may consume or send.
  return {...plan,paused:true,whatsapp:false,web:false,available:false,tracked:true,
    label:'En pausa',summary:'Las respuestas están en pausa. '+(plan.summary||'La ficha se conserva.')};
}
function acceptedAccess(db,company,day){
  const profile=db.get(`SELECT p.review_state,p.connected,l.company_id AS prior,t.started_on,t.ends_before,
    EXISTS(SELECT 1 FROM assistant_channel_terms WHERE company_id=p.company_id AND channel='AI') AS wa_access,
    EXISTS(SELECT 1 FROM assistant_channel_terms WHERE company_id=p.company_id AND channel='AI_WEB') AS site_access
    FROM assistant_profiles p LEFT JOIN assistant_prior_access l USING(company_id)
    LEFT JOIN assistant_trials t USING(company_id) WHERE p.company_id=?`,company);
  const base={day,prepared:Boolean(profile),tracked:false,available:true,whatsapp:false,web:false};
  if(!profile)return base;
  if(profile.prior)return {...base,prior:true,available:false,whatsapp:true,web:true,tracked:true,
    label:'Acceso anterior',summary:'Conservas las condiciones de tu negocio. Consultar el consumo no genera cargos.'};
  const row=db.get(`SELECT * FROM assistant_agreements WHERE company_id=?
    ORDER BY stops_before IS NULL DESC,(stops_before>starts_on AND stops_before>?) DESC,accepted_at DESC,rowid DESC LIMIT 1`,company,day);
  const agreement=row&&(!row.stops_before||row.stops_before>day)&&row.stops_before!==row.starts_on?row:null;
  const current=agreement&&agreement.starts_on<=day;
  const free=!current&&profile.started_on<=day&&day<profile.ends_before;
  const whatsapp=Boolean(current||free||profile.wa_access);
  const web=Boolean(current&&agreement.offer==='AI_WEB'||profile.site_access);
  const info={...base,tracked:Boolean(row||profile.started_on||whatsapp||web),available:!whatsapp&&!agreement,
    retained:Boolean(profile.wa_access||profile.site_access||free),
    connected:profile.review_state==='APPROVED'&&!!profile.connected,free,endsBefore:profile.ends_before,
    agreement,previous:row?.id,whatsapp,web,first:!row&&!profile.started_on,approved:profile.review_state==='APPROVED'};
  if(agreement){
    const permissions=db.all('SELECT channel FROM assistant_metered_channels WHERE company_id=? AND agreement_id=?',company,agreement.id);
    if(permissions.length){
      const wa=permissions.some(p=>p.channel==='AI'),site=permissions.some(p=>p.channel==='AI_WEB');
      const start=agreement.starts_on>day.slice(0,7)+'-01'?agreement.starts_on:day.slice(0,7)+'-01';
      const period=calendarPrice(start,1,agreement.rate_minor,agreement.stops_before);
      return {...info,metered:true,ratePercent:agreementRate(db,company,agreement.id),whatsapp:wa,web:site,available:!wa,period,cut:period.cut,
        label:agreement.stops_before?'Sin renovación':'Comisión promocional',
        summary:(wa&&site?'WhatsApp y chat web':wa?'WhatsApp':'Chat web')+' · Comisión promocional de '+
          money(agreement.rate_minor)+' al mes por negocio, incluso sin uso. El '+readableDay(period.cut)+
          ' se registran '+money(period.amount)+' de comisión más el consumo real del período.'+
          (agreement.stops_before?' Último día de servicio el '+readableDay(period.through)+'.':'')};
    }
    const scheduled=agreement.starts_on>day;
    const cut=scheduled?assistantCut(agreement.starts_on):assistantCut(agreement.starts_on,day);
    const label=assistantOffer(agreement.offer).label;
    const detail=agreement.stops_before?'Sin renovación. Último día '+readableDay(through(agreement.stops_before))+'.':
      scheduled?'Gratis hasta el '+readableDay(through(agreement.starts_on))+'. El plan se activa automáticamente el '+readableDay(agreement.starts_on)+'. Primer cargo el '+readableDay(cut)+'.':
      'Próximo cargo el '+readableDay(cut)+'.';
    return {...info,cut,scheduled,label:scheduled?'Continuidad confirmada':agreement.stops_before?'Sin renovación':'Plan activo',
      summary:label+' · '+money(agreement.rate_minor)+' al mes. '+detail};
  }
  if(profile.wa_access||profile.site_access){
    const channels=profile.wa_access&&profile.site_access?'WhatsApp y chat web':profile.wa_access?'WhatsApp':'Chat web';
    const month=free?(profile.wa_access?'Primer mes gratis de WhatsApp hasta el ':'Prueba anterior de WhatsApp hasta el ')+readableDay(through(profile.ends_before))+'. ':'';
    return {...info,label:'Sin cobro por ahora',
      summary:month+channels+' sin cobro por ahora. Cualquier tarifa futura requiere tu aceptación.'};
  }
  if(free)return {...info,label:'Mes gratis activo',summary:'WhatsApp gratis hasta el '+readableDay(through(profile.ends_before))+'. Sin renovación automática.'};
  if(info.tracked)return {...info,label:row?'Plan finalizado':'Prueba finalizada',
    summary:'Conservas tus datos. Revisa las condiciones antes de volver a contratar.'};
  return info;
}

function owner(db,actor){
  requireOwner(actor);
  requireThat(db.get("SELECT 1 FROM accounts WHERE id=? AND company_id=? AND kind='OWNER' AND active=1 AND revision=?",
    actor.id,actor.company_id,actor.revision),'Tu acceso cambió. Abre tu cuenta otra vez.',403);
  requireOperating(db,actor.company_id);
}

// A single subscription per business, with separate permission for each channel.
// Free permissions and pre-existing contracts retain their original terms.
function channelTerms(actor,profile,plan,code){
  const offer=assistantOffer(code),channel=offer.web?'del chat web':'de WhatsApp';
  const metered=plan.metered||(!plan.agreement&&!plan.retained);
  const period=plan.period||calendarPrice(plan.day,1,assistantFee);
  const introduction=metered?(plan.metered?'Tu comisión promocional de $5 al mes cubre ambos canales. Activar este canal no duplica la comisión.':
    'Comisión promocional de $5 al mes por negocio, incluso sin uso. Desde el '+readableDay(plan.day)+' hasta el '+readableDay(period.through)+
    ' pagarás '+money(period.amount)+' por '+period.days+' de '+period.total+' días, más tu consumo real.') :
    'Las respuestas '+channel+' están disponibles sin cobro por ahora.';
  const notice=metered?'El día 1 se registra el mes anterior. Próximo corte el '+readableDay(period.cut)+
    '. El consumo empieza hoy, sin mínimo. El límite que elijas solo cubre el uso de IA, incluidas las pruebas, imágenes y notas de voz. '+
    rateText(plan.ratePercent??terraPercent)+' '+
    'Pausar la IA conserva la comisión. Puedes detener la renovación en Mis servicios. Los cambios de tarifa requieren tu aceptación. Sin débito bancario automático.':
    'El consumo es informativo. Cualquier tarifa futura se mostrará antes de aplicarse y requerirá tu aceptación.';
  const consent=metered?(plan.metered?'Autorizo las respuestas '+channel+' y el cobro de su consumo según mi acuerdo vigente.':
    'Acepto los términos de uso y cobro, la comisión promocional de $5 al mes con renovación mensual y el consumo adicional desde hoy. Autorizo las respuestas '+channel+'.'):
    'Acepto los términos de uso y autorizo las respuestas '+channel+' sin cobro. No autorizo cobros futuros.';
  const terms=[introduction,notice,consent,'Términos de uso en /terms#assistant-plan.'].join(' ');
  const fingerprint=createHash('sha256').update(JSON.stringify(['channel-use-v1',actor.company_id,actor.id,
    actor.revision,profile.revision,profile.sheet_revision,offer.web?null:profile.phone_id,
    code,plan.day,plan.previous,plan.agreement?.stops_before,plan.whatsapp,plan.web,terms])).digest('hex');
  return {key:uuid(),fingerprint,offer,metered,terms,consent,notice,introduction};
}

export function trialQuote(actor,profile,plan){
  requireThat(actor.kind==='OWNER'&&actor.company_id===profile.company_id&&plan.connected&&plan.available,
    'Vuelve a revisar la conexión de WhatsApp.',409);
  return channelTerms(actor,profile,plan,'AI');
}

export function assistantQuote(db,actor,code,day=localDay()){
  owner(db,actor);
  const plan=assistantPlan(db,actor.company_id,day);
  requireThat(!plan.paused&&code==='AI_WEB'&&plan.approved&&!plan.web,'Revisa de nuevo el acceso al chat web.',409);
  const profile=db.get('SELECT revision,sheet_revision FROM assistant_profiles WHERE company_id=?',actor.company_id);
  return channelTerms(actor,profile,plan,code);
}

function saveTerms(db,actor,plan,data,q){
  const id=actor.company_id,key=data.plan_key;
  requireThat(isId(key)&&data.consent==='yes','Acepta los términos de uso y las condiciones para activar las respuestas.');
  requireThat(data.fingerprint===q.fingerprint&&!db.get('SELECT 1 FROM assistant_channel_terms WHERE id=?',key)&&
    !db.get('SELECT 1 FROM assistant_agreements WHERE id=?',key)&&!db.get('SELECT 1 FROM assistant_metered_channels WHERE id=?',key),'Cambiaron las condiciones o la fecha. Vuelve a revisarlas.',409);
  pauseEnded(db,id,plan);
  if(q.metered){
    const agreement=plan.agreement?.id||key,at=now();
    if(!plan.agreement)db.run(`INSERT INTO assistant_agreements
      (id,company_id,owner_id,offer,rate_minor,accepted_at,terms,fingerprint,starts_on,next_start)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,key,id,actor.id,q.offer.code,assistantFee,at,q.terms,q.fingerprint,plan.day,plan.day);
    db.run(`INSERT INTO assistant_metered_channels(id,company_id,agreement_id,owner_id,channel,accepted_at,terms,fingerprint)
      VALUES(?,?,?,?,?,?,?,?)`,key,id,agreement,actor.id,q.offer.code,at,q.terms,q.fingerprint);
    if(!plan.agreement)recordRate(db,actor,agreement,q.terms,q.fingerprint,at);
    event(db,actor,id,'SERVICE','AI','TARIFA_IA_ACEPTADA',q.offer.code+' · '+key,'AI');
    return;
  }
  db.run(`INSERT INTO assistant_channel_terms(id,company_id,owner_id,channel,accepted_at,terms,fingerprint)
    VALUES(?,?,?,?,?,?,?)`,key,id,actor.id,q.offer.code,now(),q.terms,q.fingerprint);
  event(db,actor,id,'SERVICE','AI','USO_IA_ACEPTADO',q.offer.code+' · '+key,'AI');
}

// Called inside the same transaction as the actual line activation.
// An existing signed agreement, free month or prior access always keeps its own terms.
export function activateAssistantTrial(db,actor,profile,data,day=localDay()){
  owner(db,actor);
  const id=actor.company_id,plan=assistantPlan(db,id,day);
  requireThat(!plan.paused,'Revisa la pausa de Lúmina IA desde Mis servicios.',409);
  if(plan.whatsapp){
    requireThat(data.plan_key===undefined&&data.fingerprint===undefined,'El acceso cambió. Revisa de nuevo WhatsApp.',409);
    return;
  }
  const q=trialQuote(actor,profile,plan);
  saveTerms(db,actor,plan,data,q);
}

// Website activation never changes the WhatsApp selection or an older contract.
export function acceptAssistant(db,actor,code,data,day=localDay()){
  const q=assistantQuote(db,actor,code,day);
  saveTerms(db,actor,assistantPlan(db,actor.company_id,day),data,q);
}

export function stopAssistant(db,actor,data,day=localDay()){
  owner(db,actor);
  const id=actor.company_id;
  const row=db.get('SELECT * FROM assistant_agreements WHERE company_id=? AND id=?',id,data.plan_key||'');
  requireThat(row&&row.owner_id===actor.id&&data.confirm==='yes','Confirma que deseas detener la renovación de Lúmina IA.');
  if(row.stops_before)return;
  const metered=db.get('SELECT 1 FROM assistant_metered_channels WHERE company_id=? AND agreement_id=?',id,row.id);
  const end=day<row.starts_on?row.starts_on:metered?calendarPrice(day,1,row.rate_minor).cut:assistantCut(row.starts_on,day);
  requireThat(data.end===end,'El período cambió. Vuelve a revisar la fecha.',409);
  db.run('UPDATE assistant_agreements SET stops_before=? WHERE id=?',end,row.id);
  event(db,actor,id,'SERVICE','AI','RENOVACIÓN_IA_DETENIDA',row.id+' · '+end,'AI');
}

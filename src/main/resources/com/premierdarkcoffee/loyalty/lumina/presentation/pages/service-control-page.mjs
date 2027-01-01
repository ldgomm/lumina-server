import {serviceCatalog} from '../../businesses/services.mjs';
import {through,readableDay} from '../../memberships/rates.mjs';
import {trialDate} from '../../memberships/trial.mjs';
import {uuid} from '../../shared/domain.mjs';
import {button,consentCheck,displayAmount,esc,form,hidden,localLink} from './components.mjs';
import {icon} from './icons.mjs';

const path=code=>'/services/manage/'+code.toLowerCase();
const when=day=>`<time datetime="${esc(day)}">${esc(readableDay(day))}</time>`;
const money=amount=>esc(displayAmount(amount));
const fact=(name,value)=>`<div><dt>${esc(name)}</dt><dd>${value}</dd></div>`;

function terms({code,billing:b}){
  const facts=[];
  if(b.plan)facts.push(fact(b.shared?'Paquete':'Plan',esc(b.plan)));
  if(b.shared&&b.included?.length)facts.push(fact('Servicios del paquete',esc(['Wallet',...b.included].join(' · '))));
  if(b.period){
    facts.push(fact('Último período',when(b.period.start)+' – '+when(b.period.through)));
    facts.push(fact('Último importe',money(b.period.amount)),fact('Se factura el',when(b.period.cut)));
  }else if(b.trial&&b.end){
    facts.push(fact('Último día gratis',when(through(b.end))),fact('Al terminar la prueba',money(0)));
  }else if(b.end){
    facts.push(fact('Último día de uso',when(through(b.end))));
    if(b.promotion!=null)facts.push(fact('Comisión promocional de este período',money(b.promotion)+' más el consumo real'));
    else if(b.price!=null)facts.push(fact('Tarifa aceptada',money(b.price)+(b.months===12?' al año':' al mes')+
      (b.perBranch?' por sucursal':'')));
    if(code==='AI'&&b.paid)facts.push(fact('Se factura el',when(b.end)));
  }
  if(code==='AI'&&!b.paid&&!b.trial&&!b.legacy)facts.push(fact('Consumo de IA','Sin cobro por ahora'));
  return facts.length?'<dl>'+facts.join('')+'</dl>':'';
}

function consequences({code,billing:b}){
  const note=[];
  if(b.shared)note.push('El cambio se aplica al paquete completo. Al finalizar el período se termina la cobertura de todos los servicios incluidos.');
  if(b.end){
    note.push(b.trialPaused?'El plan de pago no se activará. La fecha de la prueba se mantiene.':
      b.trial?'Conservas el tiempo de prueba restante. Al terminar, no se activará ningún cobro.':
      (b.stop?'La renovación se detiene. ':'')+'Se conservan los cargos de este período y cualquier saldo pendiente.');
    if(code==='WALLET'&&b.perBranch&&!b.trial)note.push('El total depende de las sucursales de este período y de la fecha de inicio de cada una.');
  }else if(code!=='AI')note.push('Este espacio no tiene una renovación pendiente. Se cierra el acceso del equipo al confirmar.');
  if(code==='WALLET')note.push('Tus clientes conservan sus tarjetas, sus puntos y el historial. Al terminar el acceso, se detienen las compras y los canjes en Wallet.');
  if(code==='AI')note.push('Se detienen las respuestas de WhatsApp y del chat web. Conservas la ficha, el número vinculado y el historial. Las reservas confirmadas siguen en la agenda.');
  if(code==='WEB'||code==='MAPS')note.push(code==='WEB'?'Esta acción no elimina una página ya publicada.':'Esta acción no elimina tu perfil de Google Maps.');
  if(b.work?.length||code==='BRAND'||code==='SOCIAL')note.push('Los pedidos ya aceptados conservan sus entregas e importes. Puedes consultar su historial en Solicitudes.');
  return note.map(line=>'<li>'+esc(line)+'</li>').join('');
}

function review(actor,state){
  const {code,name,billing:b,action,until,version}=state;
  const resume=action==='resume';
  const cancel=!!b.stop;
  const confirm=resume?'Quiero volver a abrir '+name+' sin contratar un nuevo plan.':
    b.shared?'Confirmo la baja de todo el paquete, incluidos '+['Wallet',...b.included].join(', ')+'.':
    cancel&&b.trial?'Confirmo que el plan de '+name+' no se activará al terminar la prueba.':
    cancel?'Confirmo que '+name+' no se renovará al terminar este período.':
    b.end?'Quiero desactivar '+name+' al terminar '+(b.trial?'la prueba.':'este período.'):
    'Confirmo que quiero desactivar '+name+' ahora.';
  const submit=resume?'Reabrir servicio':cancel?'Confirmar cancelación':'Confirmar desactivación';
  return form(path(code),actor,hidden('key',uuid())+hidden('version',version)+hidden('action',action)+hidden('until',until)+
    consentCheck('confirm',confirm)+`<div class="sc-decision-actions">${button(submit,resume?'':'secondary')}${localLink('/services','Volver sin cambios','btn secondary')}</div>`,'sc-decision-form');
}

function otherPlans({code,billing:b}){
  const legacy=b.legacy&&code==='WALLET';
  const wallet=code==='WALLET'||b.packages?.some(p=>p.recurring);
  const link=legacy?'/plans/wallet/legacy':code!=='WALLET'&&wallet?path('WALLET'):wallet?'/plans/wallet#wallet-changes':'/plans?view=agreements';
  const intro=b.multiple?'Hay más de un período o un cambio programado. Revisa cuál terminará y qué queda vigente.':
    legacy?'Este acuerdo anterior tiene sus propias condiciones. Puedes revisar allí su fecha de finalización.':
    wallet?'Revisa en la suscripción los servicios incluidos y las próximas fechas.':'Hay otro período contratado. Revisa los acuerdos vigentes antes de continuar.';
  return '<p>'+esc(intro)+'</p>'+localLink(link,legacy?'Ver mi acuerdo':wallet?'Revisar suscripción de Wallet':'Ver acuerdos','btn');
}

export function serviceControlPage(actor,state,{saved='',error=''}={}){
  const {code,name,billing:b,action,current,paused,last}=state;
  const receipt=!!saved&&last?.id===saved&&!error&&
    (code!=='WALLET'||!b.stop&&last.period_end===b.end);
  const resume=action==='resume';
  const closed=receipt&&last.action==='pause';
  const end=current?.period_end||b.end;
  const recorded=closed||current&&!resume||code==='WALLET'&&!b.stop&&!b.needsReview&&b.end;
  let heading,detail,actionArea='',facts='';
  if(receipt&&last.action==='resume'){
    heading='Servicio reabierto';
    detail=code==='AI'?'Tu ficha está disponible. Activa por separado los canales que quieras usar.':'Puedes volver a trabajar en este espacio. No se contrató un plan.';
    actionArea=localLink(serviceCatalog[code].path,'Abrir '+name,'btn');
  }else if(recorded){
    const cutoff=closed?last.period_end:end;
    heading=paused||!cutoff?'Servicio desactivado':(last?.renewal==='stop'||code==='WALLET')?'Sin renovación':'Desactivación programada';
    detail=paused||!cutoff?'El acceso está en pausa. Conservas la configuración y el historial.':
      b.trialPaused?'Tus tarjetas siguen en pausa. La prueba termina el '+esc(trialDate(through(cutoff)))+' sin cobro.':
      'Tu último día de acceso será el '+esc(trialDate(through(cutoff)))+'. '+(b.trial?'La prueba terminará sin cobro.':'Se facturará únicamente el período contratado.');
    if(b.shared)detail+=' Este cambio cubre el paquete completo.';
    if(b.pending)detail+=' Wallet todavía debe confirmar la sincronización. Lúmina volverá a intentarlo automáticamente.';
    if(!paused)facts=terms(state);
  }else if(resume){
    heading='Reabrir el servicio';
    detail='Recupera el acceso sin renovar contratos, generar cargos ni reiniciar pruebas.'+
      (code==='AI'?' Las respuestas seguirán apagadas hasta que actives cada canal.':'');
    actionArea=review(actor,state);
  }else if(action==='pause'){
    heading=b.stop?'Cancelar al finalizar '+(b.trial?'la prueba':'el período'):b.end?'Desactivar al finalizar '+(b.trial?'la prueba':'el período'):'Desactivar '+name;
    detail=b.trialPaused?'Tus tarjetas están en pausa. Puedes reanudar la prueba hasta el '+esc(trialDate(through(b.end)))+' inclusive.':
      b.end?'Podrás usar el servicio hasta el '+esc(trialDate(through(b.end)))+' inclusive.':'El acceso se desactivará al confirmar.';
    facts=terms(state)+'<ul>'+consequences(state)+'</ul>';
    actionArea=review(actor,state);
  }else if(code==='AI'){
    heading='Revisar canales';
    detail=b.summary||'Tu ficha está disponible. Revisa qué canales quieres activar.';
    actionArea=localLink('/assistant','Abrir Lúmina IA','btn');
  }else{
    heading='Revisar mi suscripción';
    detail='';
    actionArea=otherPlans(state);
  }
  const back=localLink('/services','Mis servicios','sc-decision-back');
  const body=`<div class="sc-center sc-decision">${back}<section aria-labelledby="decision-title">
    <div class="sc-decision-head"><span class="sc-symbol">${icon(serviceCatalog[code].icon)}</span>
      <div><span>${esc(name)}</span><h2 id="decision-title">${esc(heading)}</h2></div></div>
    ${error?'<p class="notice" role="alert">'+esc(error)+'</p>':''}
    ${detail?'<p'+(receipt?' role="status"':'')+'>'+detail+'</p>':''}
    ${facts}${actionArea}
    ${!action||receipt?localLink('/services','Volver a Mis servicios','btn secondary'):''}
    ${code==='WALLET'?localLink('/plans/wallet','Ver fechas y pagos de Wallet','sc-detail'):''}
  </section></div>`;
  return {title:receipt?'Gestión de '+name:name,body,omitCourtesy:true,embeddedStatus:true};
}

export function pausedServicePage(actor,code){
  const name=serviceCatalog[code].name;
  const owner=actor.kind==='OWNER';
  return {title:name,omitCourtesy:true,body:'<section class="panel"><h2>Servicio en pausa</h2><p>'+
    (owner?'La configuración y el historial se conservan.':'El dueño puede volver a abrir este servicio desde Mis servicios.')+'</p>'+
    (owner?localLink(path(code),'Revisar '+name,'btn'):'')+localLink('/services','Mis servicios','btn secondary')+'</section>'};
}

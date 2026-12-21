import {servicePauses} from '../../businesses/service-pause-state.mjs';
import {through} from '../../memberships/rates.mjs';
import { assistantPlan } from '../../memberships/assistant-plan.mjs';
import { assistantAccess } from '../../memberships/rates.mjs';
import { serviceCatalog, serviceState } from '../../businesses/services.mjs';
import { serviceHistory } from '../../memberships/service-checkout.mjs';
import { serviceAgenda, serviceTotal } from '../../memberships/service-agenda.mjs';
import { contractsFor } from '../../memberships/billing.mjs';
import { serviceArea } from '../../memberships/catalog.mjs';
import { visibleContracts } from '../../memberships/trial.mjs';
import { rates, readableDay, money } from '../../memberships/rates.mjs';
import { describeGrants } from '../../access/team-policy.mjs';
import { localDay, socialChannels } from '../../shared/domain.mjs';
import { button, displayAmount, esc, form, hidden, localLink } from './components.mjs';
import { walletStatusView } from './subscription-status.mjs';
import { icon } from './icons.mjs';

const agreements='/plans?view=agreements';
const prices='/plans#prices';
const date=day=>`<time datetime="${esc(day)}">${esc(readableDay(day))}</time>`;
const detail=(href,label)=>localLink(href,label,'sc-detail');
const navLink=(href,mark,name)=>`<a href="${esc(href)}">${icon(mark)}<span>${esc(name)}</span>${icon('chevron')}</a>`;

// A workspace can be open without a paid order. Never use a published rate as a signed price.
export function serviceInfo(code,active,model){
  const {wallet,status,assistant,agenda,packages}=model;
  const copy=serviceCatalog[code].description;
  if(code==='AI')return {tag:assistant?.label||'',line:model.aiPlan?.summary||assistantAccess,
    more:(model.aiPlan?.tracked?detail('/plans/assistant','Ver consumo de IA'):detail('/plans#plan-assistant','Ver canales'))+
      (assistant?.approved?detail('/assistant/web','Chat web'):'')};
  if(code==='WALLET'){
    const last=status.trial?.used && status.key==='TRIAL_ACTIVE' && status.trial.lastDay;
    const during=last&&('Gratis hasta el '+readableDay(last)+'. '+(status.scheduledOn?
      (status.scheduledName||'Tu plan')+' se activa automáticamente el '+readableDay(status.scheduledOn)+'.':
      'La prueba termina sin cobro.'));
    const line=last?during:status.key==='TRIAL_AVAILABLE'?
      'Si continúas, '+money(rates.WALLET.monthly)+' al mes o '+money(rates.WALLET.yearly)+' al año por sucursal.':wallet.plan||wallet.note||copy;
    return {tag:wallet.title,line,more:active?detail('/plans/wallet','Mi suscripción'):''};
  }
  const rows=agenda.items.filter(i=>i.row.area===code&&!i.closed&&(i.period||!i.row.months&&!i.row.issued));
  const plan=rows.find(i=>i.period);
  if(plan){
    const {row,period}=plan;
    const tag=row.stops_before?'Sin renovación':row.months===12?'Anual':'Mensual';
    const line=displayAmount(row.rate_minor)+(row.months===12?' al año':' al mes')+
      (row.stops_before?' · Hasta el '+readableDay(period.through):period.days<period.total?' · '+period.days+(period.days===1?' día inicial':' días iniciales'):'');
    return {tag,line,more:detail(agreements+'#rate-'+row.id,'Ver contrato')};
  }
  if(rows.length){
    const plural=rows.length!==1;
    const request=rows[0].row;
    const units=rows.reduce((n,item)=>n+item.row.units,0);
    const amount=rows.reduce((n,item)=>n+item.row.units*item.row.rate_minor,0);
    const name=code==='SOCIAL'?units+(units===1?' video':' videos'):plural?units+' diseños':'Logos y tipografías';
    const tagged=rows.every(i=>i.row.pending||i.row.status==='DELIVERED');
    return {tag:tagged?'Entregado':plural?'Pedidos':'Pedido',line:name+' · '+displayAmount(amount),
      more:plural?detail(agreements+'#service-payments','Ver pedidos'):detail('/requests/'+request.id,'Ver solicitud')};
  }
  const deals=packages.filter(c=>c.items.some(item=>serviceArea(item.service)===code));
  if(deals.length)return {tag:'Contratado',line:deals.length===1?deals[0].name:deals.length+' acuerdos vigentes',more:detail(agreements,'Ver condiciones')};
  const rate=rates[code];
  const quote=rate.unit?money(rate.unit)+(code==='SOCIAL'?' por video':' por logos y tipografías'):
    money(rate.monthly)+' al mes o '+money(rate.yearly)+' al año';
  return {tag:active?'Espacio abierto':'',line:active?'Sin suscripción. Abrir este espacio no genera cargos.':quote,more:detail(rate.unit?'/plans?kind=once#prices':prices,active?'Ver tarifas':'Ver qué incluye')};
}

function serviceRow(actor,model,{code,service,state}){
  const active=state==='ACTIVE',setup=state==='SETUP';
  const plan=code==='WALLET'?model.wallet:null,ai=code==='AI'?model.assistant:null;
  const paused=state==='PAUSED',pause=model.pauses.get(code);
  let {tag,line,more}=serviceInfo(code,active,model);
  const manage='/services/manage/'+code.toLowerCase();
  const walletStop=!!plan&&(model.status.renewsOn||model.status.scheduledOn);
  const paid=!!(walletStop||ai&&model.aiPlan?.agreement&&!model.aiPlan.agreement.stops_before||
    model.agenda.items.some(item=>item.row.area===code&&item.period&&!item.closed&&!item.row.stops_before));
  if(paused){
    tag='En pausa';
    line=code==='AI'?'WhatsApp y el chat web están en pausa. Conservas tu ficha y las conversaciones.':'Tu configuración y el historial se conservan.';
    more=code==='AI'?detail('/plans/assistant','Ver consumo de IA'):detail(agreements,'Ver acuerdos');
  }else if(pause){
    tag=pause.renewal==='stop'?'Sin renovación':'Baja programada';
    line='Último día de acceso el '+readableDay(through(pause.starts_on))+'.';
    more+=detail(manage,'Ver baja');
  }else if(plan&&!model.status.attention&&model.status.renewalStopped&&model.status.lastDay&&!walletStop){
    tag='Sin renovación';
    line='Último día de acceso el '+readableDay(model.status.lastDay)+'.';
    more+=detail(manage,'Ver baja');
  }else if(active||paid){
    const bundled=!plan&&!ai&&!paid&&model.packages.some(c=>c.schedule_id&&!c.stop_on&&c.items.some(i=>serviceArea(i.service)===code));
    const title=bundled?'Gestionar paquete':paid?'Cancelar renovación':plan?'Ver finalización':'Desactivar';
    const label=title+(title==='Desactivar'?' ':' de ')+service.name+(bundled?' con Wallet':'');
    more+=`<a class="sc-detail sc-manage" href="${bundled?'/services/manage/wallet':manage}" aria-label="${esc(label)}">${title}</a>`;
  }
  const action=paused?localLink(manage,'Reabrir servicio','sc-action'):active?localLink(service.path,'Abrir '+service.name,'sc-action')
    :setup||plan&&model.status.key!=='TRIAL_AVAILABLE'?localLink(plan?.href||service.path,ai?(ai.approved?'Abrir Lúmina IA':ai.action||'Ver ficha'):plan?.action||'Ver servicio','sc-action')
    :form('/services/activate',actor,hidden('service',code)+button(plan?.action||(code==='AI'?'Preparar Lúmina IA':'Activar '+service.name),'sc-action'));
  return `<li class="sc-row" data-service="${code}" data-service-state="${state}"${code==='AI'?' id="lumina-ia"':''}>
    <span class="sc-symbol" aria-hidden="true">${icon(service.icon)}</span>
    <div class="sc-name"><h3>${esc(service.name)}</h3>${tag?`<span class="sc-chip">${esc(tag)}</span>`:''}</div>
    <p>${esc(line)}</p>
    <div class="sc-buttons">${action}${more||''}</div></li>`;
}

function jumpToAgenda({days,jobs}){
  if(!days.length&&!jobs.length)return '';
  const next=days[0];
  const title=next?esc(next.lines.map(l=>l.name).join(' y ')):'';
  return `<a class="sc-jump" href="#sc-agenda">${icon('calendar')}
    <span>${next?title+' · '+date(next.day):'Al entregar'}<strong>${displayAmount(serviceTotal(next?.lines||jobs))}</strong></span>
    ${icon('chevron')}</a>`;
}

function proration(lines){
  const partial=lines.filter(l=>l.period&&l.period.days<l.period.total);
  if(!partial.length)return '';
  return `<details class="sc-math"><summary>¿Cómo se calculó?</summary>
    ${partial.map(({name,period:p,rate,amount})=>`<div><b>${esc(name)}</b>
      <span>Del ${date(p.start)} al ${date(p.through)}</span>
      <span>${displayAmount(rate)} × ${p.days} de ${p.total} días = ${displayAmount(amount)}</span></div>`).join('')}
    </details>`;
}

function agendaCard({days,jobs}){
  if(!days.length&&!jobs.length)return `<section class="sc-summary sc-start">
    <span class="sc-emblem">${icon('plans')}</span><h2>Combina tus servicios</h2>
    <p>Elige Web, Google Maps, marca o videos y revisa cuánto pagarías al empezar.</p>
    ${navLink('/plans?kind=mix#prices','plans','Calcular mi combinación')}</section>`;
  const charges=days.map(({day,lines})=>`<div class="sc-due">
    <div>${date(day)}<strong>${displayAmount(serviceTotal(lines))}</strong></div>
    ${lines.map(l=>`<div><span>${esc(l.name)}</span><b>${displayAmount(l.amount)}</b></div>`).join('')}
    ${proration(lines)}</div>`).join('');
  const delivery=jobs.length?`<div class="sc-delivery"><div><span>Al entregar</span><strong>${displayAmount(serviceTotal(jobs))}</strong></div>
    <small>${jobs.length===1?esc(jobs[0].name):jobs.length+' pedidos'}</small></div>`:'';
  return `<section class="sc-summary">
    <h2>${icon('calendar')}Próximos pagos</h2>${charges}${delivery}
    ${days.length?`<a class="sc-export" href="/services/calendar.ics" download>${icon('calendar')}Guardar en el calendario</a>
      <small>Se descargan las fechas que ves aquí. Si cambian, actualiza tu calendario.</small>`:''}
    </section>`;
}

function controls(groups){
  if(groups.length<2)return '';
  const total=groups.reduce((sum,g)=>sum+g.list.length,0);
  return `<fieldset class="sc-filters"><legend class="sr-only">Filtrar servicios</legend>
    ${[{key:'all',label:'Todos',count:total},...groups].map(g=>`<label>
      <input type="radio" name="sc-view" value="${g.key}"${g.key==='all'?' checked':''}>
      <span>${g.label}<b>${g.count??g.list.length}</b></span></label>`).join('')}</fieldset>`;
}

export function ownerServiceModel(db,actor,status,assistant){
  const company=actor.company_id, today=status.today||localDay();
  const aiPlan=assistantPlan(db,company,today);
  const agenda=serviceAgenda(serviceHistory(db,{id:company}),today,aiPlan);
  const packages=visibleContracts(contractsFor(db,company,{activeOn:today}));
  return {agenda,packages,status,assistant,aiPlan,wallet:walletStatusView(status),pauses:servicePauses(db,company)};
}

export function servicesPage(db,actor,status,assistant){
  const company=actor.company_id,model=ownerServiceModel(db,actor,status,assistant);
  const {agenda}=model;
  const rows=Object.entries(serviceCatalog).map(([code,service])=>{
    let state=code==='AI'?assistant?.activation||'INACTIVE':serviceState(db,company,code);
    if(code==='WALLET'&&!status.canOpen&&state==='ACTIVE')state='SETUP';
    return {code,service,state};
  });
  const groups=[
    {key:'active',state:'ACTIVE',label:'En uso',title:'Listos para trabajar'},
    {key:'pending',state:'SETUP',label:'Por activar',title:status.attention?'Requieren atención':'Por activar'},
    {key:'paused',state:'PAUSED',label:'En pausa',title:'Servicios en pausa'},
    {key:'available',state:'INACTIVE',label:'Disponibles',title:'Servicios disponibles'}
  ].map(g=>({...g,list:rows.filter(r=>r.state===g.state)})).filter(g=>g.list.length);
  const arranged=groups.map(g=>`<section id="${g.key}-services" class="sc-group" aria-labelledby="sc-${g.key}">
    <h2 id="sc-${g.key}">${g.title}</h2>
    <ul class="sc-list">${g.list.map(row=>serviceRow(actor,model,row)).join('')}</ul></section>`).join('');
  return `<div class="sc-center"><div class="sc-grid">
    <div class="sc-main service-roster">${jumpToAgenda(agenda)}${controls(groups)}${arranged}
      <p class="sc-note">${icon('shield')}<span>Abrir un espacio de trabajo no genera cargos. Antes de contratar verás el precio y las condiciones.</span></p>
    </div>
    <aside id="sc-agenda" tabindex="-1" class="sc-side" aria-label="Contratos y pagos">
      ${agendaCard(agenda)}
      <div class="sc-resources"><nav class="sc-links" aria-label="Gestionar servicios">
        ${navLink(agreements,'receipt','Servicios contratados')}
        ${navLink('/plans/wallet','wallet','Mi suscripción de Wallet')}
        ${navLink('/billing?view=charges','check','Cargos y pagos')}
        ${navLink('/plans','plans','Paquetes y precios')}
        ${agenda.days.length||agenda.jobs.length?navLink('/plans?kind=mix#prices','content','Combinar servicios'):''}
      </nav>
      ${agenda.days.length||agenda.jobs.length?'<p class="sc-scope">Los importes de Wallet y de los paquetes se consultan por separado.</p>':''}
    </div></aside></div></div>`;
}

// The operational state and the team's granted tasks are independent of the owner's commercial data.
export function collaboratorServicesPage({rows},actor,cash){
  const cards=rows.map(row=>{
    const counter=row.path==='/cashier'&&cash;
    const grants=actor.grants.filter(g=>g.scope===row.code ||
      (row.code==='SOCIAL'&&socialChannels.includes(g.scope)) ||
      (row.code==='WALLET'&&g.scope.startsWith('WALLET_')));
    const notes=describeGrants(grants);
    if(counter){
      const tasks=[cash.purchases?'Registrar compras':'',cash.rewards?'Canjear premios y aplicar descuentos':''].filter(Boolean);
      notes.unshift([cash.branch_name,...tasks].filter(Boolean).join(' · '));
    }
    const description=row.activation==='PAUSED'?'El dueño pausó este servicio.':row.canOpen?(notes.length?notes.join(' · '):row.description):'El dueño puede completar la activación de este servicio.';
    return `<li class="sc-row" data-service="${row.code}" data-effective-state="${row.effective}" data-activation-state="${row.activation}">
      <span class="sc-symbol" aria-hidden="true">${icon(row.icon)}</span>
      <div class="sc-name"><h3>${esc(counter?'Wallet · Caja':row.name)}</h3><span class="sc-chip">${esc(row.label)}</span></div>
      <p>${esc(description)}</p>
      ${row.canOpen?`<div class="sc-buttons">${localLink(row.path,counter?'Abrir caja':'Abrir '+row.name,'sc-action')}</div>`:''}</li>`;
  });
  return `<div class="sc-center"><div class="sc-grid">
    <section class="sc-group"><h2>Áreas asignadas</h2>
      ${cards.length?`<ul class="sc-list">${cards.join('')}</ul>`:'<p class="sc-empty">Aún no tienes áreas asignadas. El dueño puede habilitarlas en Equipos y roles.</p>'}
    </section>
    <nav class="sc-links" aria-label="Accesos del equipo">
      ${navLink('/actions','search','Buscar mis tareas')}
      ${navLink('/help','help','Centro de ayuda')}
    </nav>
    </div></div>`;
}

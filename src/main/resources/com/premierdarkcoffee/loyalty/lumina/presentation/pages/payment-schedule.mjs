import { localDay } from '../../shared/domain.mjs';
import { rates, money, readableDay, through, activePeriod } from '../../memberships/rates.mjs';
import { button, form, check, hidden, localLink, displayAmount } from './components.mjs';
import { rateMark } from './selection-pages.mjs';
import { icon } from './icons.mjs';

const sum=items=>items.reduce((n,i)=>n+i.amount,0);
const dateRange=period=>readableDay(period.start)+' – '+readableDay(period.through);
function paymentDates(items,format){
  const cuts=new Map(),jobs=[];
  for(const {row,period,closed} of items){
    if(period){
      if(!cuts.has(period.cut))cuts.set(period.cut,[]);
      cuts.get(period.cut).push({name:rates[row.area].name,amount:period.amount});
    }
    if(!row.months&&!closed&&!row.issued&&!row.pending)
      jobs.push({name:row.area==='SOCIAL'?row.units+(row.units===1?' video':' videos'):'Diseño de marca',amount:row.units*row.rate_minor});
  }
  const groups=[...cuts].sort(([a],[b])=>a.localeCompare(b)).map(([day,lines])=>[readableDay(day),lines]);
  if(jobs.length)groups.push(['Al entregar',jobs]);
  if(!groups.length)return '';
  return `<div class="due-grid">${groups.map(([label,lines])=>`<div class="due-block">
    <b>${icon(label==='Al entregar'?'check':'calendar')}${label}</b>
    <strong>${format(sum(lines))}</strong>
    <ul>${lines.map(l=>`<li><span>${l.name}</span><span>${format(l.amount)}</span></li>`).join('')}</ul>
    </div>`).join('')}</div>`;
}
function contractRecord(actor,url,{row:s,closed,period}){
  const info=rates[s.area],owner=actor.kind==='OWNER';
  const term=s.months===1?'al mes':s.months?'al año':s.area==='SOCIAL'?'por video':'pago único';
  const title=s.area==='SOCIAL'?s.units+(s.units===1?' video':' videos'):info.name;
  const status=s.status==='CANCELLED'?'Cancelado':closed?'Finalizado':period?
    (s.stops_before?'Sin renovación':'Activo'):s.issued?'Cargo registrado':s.pending?'Entrega registrada':'En curso';
  const note=period?dateRange(period)+' · '+period.days+' de '+period.total+' días':
    closed?'Inicio el '+readableDay(s.starts_on):s.area==='SOCIAL'?money(s.rate_minor)+' por video':'Logos y tipografías';
  const next=period?money(period.amount)+' el '+readableDay(period.cut):
    !s.months&&!closed&&!s.issued&&!s.pending?money(s.units*s.rate_minor)+' al entregar':'';
  const cancel=owner&&period&&!s.stops_before?`<details class="due-stop"><summary>Detener renovación</summary>
    ${form('/plans/service/stop',actor,hidden('id',s.id)+hidden('end',period.cut)+
       check('confirm','Mantener '+info.name+' hasta el '+readableDay(through(period.cut))+' y pagar '+money(period.amount)+' el '+readableDay(period.cut)+'.',false,true)+
       button('Confirmar fin de renovación','secondary'),'rate-confirm')}</details>`:'';
  return `<article id="rate-${s.id}" class="due-item"><div class="mix-line">${rateMark(s.area)}
    <span class="mix-info"><b>${title}</b><small>${s.months?money(s.rate_minor)+' '+term:money(s.units*s.rate_minor)+' · pago único'}</small></span>
    <span class="due-state">${status}</span></div>
    <div class="due-notes"><p>${note}</p>${next?'<b>'+next+'</b>':''}
      ${s.pending?'<p>Cargos en proceso desde el '+readableDay(s.pending)+' · '+money(s.pending_minor)+'</p>':''}</div>
    <div class="due-actions">${localLink(url('/requests/'+s.id),'Ver solicitud')}${cancel}</div>
    </article>`;
}
export function servicePanel(actor,url,rows,{compact=false}={}) {
  if(!rows.length)return '';
  const today=localDay(),owner=actor.kind==='OWNER';
  const items=rows.map(row=>({row,closed:row.status==='CANCELLED'||Boolean(row.stops_before&&row.stops_before<=today),period:activePeriod(row,today)}));
  const calendar=paymentDates(items,compact?displayAmount:money);
  const open=items.filter(i=>!i.closed&&!(!i.row.months&&i.row.issued));
  const closed=items.filter(i=>i.closed||!i.row.months&&i.row.issued);
  const record=item=>contractRecord(actor,url,item);
  const archive=closed.length?`<details class="due-archive"${!open.length?' open':''}><summary>Historial de servicios (${closed.length})</summary>${closed.map(record).join('')}</details>`:'';
  return `<section class="rate-ui rate-history" id="service-payments">
    <header class="rate-top"><h2>Servicios contratados</h2>
    ${owner?compact?localLink('/plans?view=agreements#service-payments','Gestionar mis servicios'):localLink('/billing?view=charges','Ver cargos registrados'):''}</header>
    ${calendar?'<p class="due-hint">Próximos pagos de estos servicios. Wallet y los paquetes se consultan por separado.</p>'+calendar:''}
    ${compact?(calendar?'':'<p>Consulta el historial en Mis servicios.</p>'):open.map(record).join('')+archive}</section>`;
}

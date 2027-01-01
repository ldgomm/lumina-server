import { isId, localDay, requireThat } from '../shared/domain.mjs';
import { calendarDocument, calendarDate, calendarText } from '../shared/ical.mjs';
import { assistantOffer, rates, money, activePeriod } from './rates.mjs';

// Only signed direct orders. The Wallet and package ledgers have different billing rules.
export function serviceAgenda(rows, today=localDay(),assistant=null) {
  const cuts=new Map(), jobs=[];
  const items=rows.map(row=>{
    const closed=row.status==='CANCELLED'||Boolean(row.stops_before&&row.stops_before<=today);
    const period=activePeriod(row,today);
    if(period){
      if(!cuts.has(period.cut))cuts.set(period.cut,[]);
      cuts.get(period.cut).push({name:rates[row.area].name,amount:period.amount,period,rate:row.rate_minor});
    }else if(!row.months&&!closed&&row.status!=='DELIVERED'&&!row.issued&&!row.pending){
      const name=row.area==='SOCIAL'?row.units+(row.units===1?' video':' videos'):rates[row.area].name;
      jobs.push({name,amount:row.units*row.rate_minor});
    }
    return {row,closed,period};
  });
  // Include only an actual owner-confirmed monthly plan, never a free trial or a catalogue price.
  if(assistant?.agreement&&assistant.cut&&assistant.day===today){
    const {agreement:row,cut}=assistant;
    if(!cuts.has(cut))cuts.set(cut,[]);
    cuts.get(cut).push(assistant.metered?
      {name:'Lúmina IA · Comisión promocional sin incluir consumo',amount:assistant.period.amount}:
      {name:'Lúmina IA · '+assistantOffer(row.offer).label,amount:row.rate_minor});
  }
  const days=Array.from(cuts,([day,lines])=>({day,lines})).sort((a,b)=>a.day.localeCompare(b.day));
  return {items,days,jobs};
}

export const serviceTotal=lines=>lines.reduce((sum,line)=>sum+line.amount,0);

// Export the next actual cut per agreement, never an indefinite recurring series.
export function serviceCalendar(company,rows,today=localDay(),generatedAt=new Date(),assistant=null){
  const {days}=serviceAgenda(rows,today,assistant);
  requireThat(isId(company.id)&&days.length,'Todavía no hay pagos con fecha para guardar.',409);
  const stamp=calendarDate(generatedAt);
  const events=days.flatMap(({day,lines})=>[
    'BEGIN:VEVENT','UID:services-'+company.id+'-'+day+'@lumina','DTSTAMP:'+stamp,
    'DTSTART;VALUE=DATE:'+day.replaceAll('-',''),
    'SUMMARY:'+calendarText('Pago de '+lines.map(l=>l.name).join(' y ')+' · '+company.name),
    'DESCRIPTION:'+calendarText(lines.map(l=>l.name+' · '+money(l.amount)).join('\n')+
      '\nTotal previsto · '+money(serviceTotal(lines))+' USD. Consulta los cargos vigentes en Lúmina.'),
    'CLASS:PRIVATE','TRANSP:TRANSPARENT','END:VEVENT'
  ]);
  return calendarDocument('Servicios',events);
}

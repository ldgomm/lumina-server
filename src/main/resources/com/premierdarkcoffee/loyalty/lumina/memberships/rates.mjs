import { dateOnly, localDay, requireThat } from '../shared/domain.mjs';

// Amounts are USD cents. The signed price is copied to the agreement, never looked up again at collection time.
export const rates=Object.freeze({
  WEB:{name:'Web',icon:'web',service:'WEBSITE',monthly:2000,yearly:20000,
    intro:'Un sitio para presentar lo que haces.',features:['Página empresarial','Información de tu negocio','Enlaces de contacto']},
  MAPS:{name:'Google Maps',icon:'maps',service:'MAPS_PROFILE',monthly:500,yearly:5000,
    intro:'Que te encuentren y sepan llegar.',features:['Perfil de Empresa','Horarios y ubicación','Fotos del negocio']},
  WALLET:{name:'Wallet',icon:'wallet',service:'WALLET',monthly:500,yearly:5000,
    intro:'Premia a quienes vuelven.',features:['Apple Wallet y Google Wallet','Puntos, sellos y premios','Registro de compras en caja']},
  SOCIAL:{name:'Contenido',icon:'social',service:'VIDEO',unit:1000,intro:'El mismo precio por cada video, todo el año.'},
  BRAND:{name:'Diseño de marca',icon:'content',service:'IDENTITY',unit:5000,intro:'Una identidad visual para tu negocio.'}
});
export const nextYear=day=>String(Number(day.slice(0,4))+1)+'-01-01';
const nextFirst=day=>day.slice(5,7)==='12'?nextYear(day):day.slice(0,5)+String(Number(day.slice(5,7))+1).padStart(2,'0')+'-01';
export const daysBetween=(from,to)=>(Date.parse(to)-Date.parse(from))/86400000;
export const through=until=>new Date(Date.parse(until)-86400000).toISOString().slice(0,10);
export function calendarPrice(start,months,rate,stop=null) {
  dateOnly(start);
  requireThat([1,12].includes(months)&&Number.isSafeInteger(rate)&&rate>0,'Revisa la tarifa y el período.');
  const annual=months===12;
  const base=annual?start.slice(0,4)+'-01-01':start.slice(0,7)+'-01';
  const cut=annual?nextYear(start):nextFirst(start);
  const end=stop&&stop<cut?dateOnly(stop):cut;
  const days=daysBetween(start,end),total=daysBetween(base,cut);
  requireThat(days>0&&days<=total&&Number.isSafeInteger(rate*days*2),'El período de servicio no es válido.');
  // Round only after multiplying by the actual covered days (February and leap years included).
  return {start,end,through:through(end),cut,days,total,amount:Math.floor((2*rate*days+total)/(2*total))};
}
export const money=minor=>'$'+(minor/100).toFixed(minor%100===0?0:2);
const fmt=new Intl.DateTimeFormat('es-EC',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
export const readableDay=day=>fmt.format(new Date(day)).replaceAll('.','');
export function videoRate(quantity){return rates.SOCIAL.unit*quantity;}
export const videoPriceTerms='Cada video cuesta $10, en cualquier fecha.';

// A contract accrues from its actual start, never from the day the customer reads the statement.
export function activePeriod(row,today=localDay()) {
  if(!row.months||row.status==='CANCELLED'||row.starts_on>today||row.stops_before&&row.stops_before<=today)return null;
  const boundary=row.months===12?today.slice(0,4)+'-01-01':today.slice(0,7)+'-01';
  const start=boundary<row.starts_on?row.starts_on:boundary;
  return calendarPrice(start,row.months,row.rate_minor,row.stops_before);
}

// Monthly catalogue prices in USD cents. The bundle is a total, never an add-on to the WhatsApp rate.
export const assistantRates=Object.freeze({whatsapp:500,bundle:2500});
export const assistantPrice=`WhatsApp ${money(assistantRates.whatsapp)} al mes · Primer mes gratis · WhatsApp + chat web ${money(assistantRates.bundle)} al mes en total`;

// The public selection only guides setup. Both variants share the AI service and one approved profile.
export function assistantOffer(code) {
  if(code!=='AI' && code!=='AI_WEB') return null;
  const web=code==='AI_WEB';
  return {code,web,trial:!web,label:web?'WhatsApp + chat web':'WhatsApp',
    rate:web?assistantRates.bundle:assistantRates.whatsapp,price:money(web?assistantRates.bundle:assistantRates.whatsapp)};
}

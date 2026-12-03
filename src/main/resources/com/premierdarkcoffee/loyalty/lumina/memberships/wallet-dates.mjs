import { isId, requireThat } from '../shared/domain.mjs';
import { calendarDate, calendarDocument, calendarText } from '../shared/ical.mjs';

export function walletDates(status) {
  if(!status || ['BUSINESS_BLOCKED','RESTRICTED','UNVERIFIED','SYNCING'].includes(status.key))return [];
  const events=[];
  function add(key,day,title) {
    if(!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day<status.today)return;
    events.push({key,day,title});
  }
  if(status.trial?.used)add('trial',status.trial.lastDay,'Último día gratis de Wallet');
  else if(status.key==='ENDING')add('end',status.lastDay,'Último día del plan de Wallet');
  add('start',status.scheduledOn,'Inicio del plan confirmado');
  add('renew',status.renewsOn,'Renovación de Wallet');
  add('cut',status.chargeOn,'Corte previsto de Wallet');
  if(status.dueMinor>0)add('due',status.dueOn,'Fecha límite de pago de Wallet');
  return events.sort((left,right)=>left.day.localeCompare(right.day));
}

export function walletCalendar(status,companyName,generatedAt=new Date()) {
  const dates=walletDates(status);
  requireThat(isId(status?.companyId) && dates.length,'Todavía no hay fechas de Wallet para guardar.',409);
  const stamp=calendarDate(generatedAt);
  const events=dates.flatMap(({key,day,title})=>[
    'BEGIN:VEVENT','UID:wallet-'+status.companyId+'-'+key+'-'+day+'@lumina','DTSTAMP:'+stamp,
    'DTSTART;VALUE=DATE:'+day.replaceAll('-',''),'SUMMARY:'+calendarText(title+' · '+companyName),
    'DESCRIPTION:'+calendarText('Consulta Mi suscripción de Wallet en Lúmina para ver las fechas vigentes.'),
    'CLASS:PRIVATE','TRANSP:TRANSPARENT','END:VEVENT'
  ]);
  return calendarDocument('Wallet',events);
}

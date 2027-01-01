import { localDay } from '../../shared/domain.mjs';
import { assistantOffer, rates, money, calendarPrice, readableDay, through } from '../../memberships/rates.mjs';
import { decodePick, selectedItems, selectionLabel } from '../../memberships/service-selection.mjs';
import { button, consentCheck, esc, form, hidden, localLink, textarea } from './components.mjs';
import { icon } from './icons.mjs';

export const rateMark=area=>`<span class="rate-mark" data-mark="${area}" aria-hidden="true">${icon(rates[area].icon)}</span>`;
const frequency=months=>months===12?'año':'mes';
const total=(items,field)=>items.reduce((sum,i)=>sum+i[field],0);
function cycleComparison(){
  const cycle=(key,label)=>'<button type="button" data-compare-cycle="'+key+'" aria-pressed="false">'+
    '<span><b>'+label+'</b><small data-cycle-state></small></span>'+
    '<span><span>Primer pago</span><strong data-cycle-first></strong></span>'+
    '<small data-cycle-period></small><small data-cycle-coverage></small>'+
    '<span><span>Renovación</span><strong data-cycle-next></strong></span>'+
    '<small data-cycle-renew></small></button>';
  return '<details class="mix-compare" data-mix-compare hidden>'+
    '<summary>Comparar mensual y anual'+icon('chevron')+'</summary>'+
    '<p>El primer pago cubre solo los días de servicio. Elige la frecuencia y revisa el cálculo antes de confirmar.</p>'+
    '<div role="group" aria-label="Comparar frecuencias de pago">'+cycle('1','Mensual')+cycle('12','Anual')+'</div>'+
    '<p data-compare-year></p><p data-compare-once hidden></p></details>';
}
function bill({first=0,full=0,once=0,saving=0,months=1,day=localDay(),actions='',locked=false}){
  const period=calendarPrice(day,months,1000);
  const coverage=p=>p.days===1?'Solo el '+readableDay(p.start):'Del '+readableDay(p.start)+' al '+readableDay(p.through);
  const dates=term=>{
    const p=calendarPrice(day,term,1000);
    return [term,readableDay(p.cut),p.days+' de '+p.total+' días',readableDay(calendarPrice(p.cut,term,1000).cut),coverage(p)];
  };
  const attrs=[dates(1),dates(12)].map(([m,cut,days,next,range])=>`data-range-${m}="${range}" data-cut-${m}="${cut}" data-days-${m}="${days}" data-next-${m}="${next}"`).join(' ');
  return `<div class="mix-bill" id="budget" tabindex="-1" ${attrs}>
    <div class="mix-hero">
      <div class="mix-title">${icon('calendar')}${locked?'Resumen de pagos':'Tu presupuesto'}</div>
      <strong data-mix-amount>${money(first||once)}</strong>
      <span data-mix-due>${first?'Primer pago el '+readableDay(period.cut):once?'Al entregar el trabajo':'Elige los servicios que necesitas'}</span>
      <span class="mix-extra" data-mix-extra${first&&once?'':' hidden'}>Además, ${money(once)} al entregar</span>
    </div>
    <div class="mix-account">
      ${locked?'':'<p class="mix-items" data-mix-items hidden></p>'}
      <p data-mix-empty${first||once?' hidden':''}>Aquí verás el primer pago, las renovaciones y las entregas por separado.</p>
      <div class="mix-event" data-mix-active${first?'':' hidden'}>${icon('clock')}<div><b>Primer período</b><span data-mix-coverage>${coverage(period)}</span><span data-mix-days>${period.days} de ${period.total} días</span></div><strong data-mix-first>${money(first)}</strong></div>
      <div class="mix-event" data-mix-active${first?'':' hidden'}>${icon('calendar')}<div><b data-mix-label>${months===12?'Cada 1 de enero':'El día 1 de cada mes'}</b><span data-mix-repeat>Desde el ${dates(months)[3]}</span></div><strong data-mix-full>${money(full)}</strong></div>
      <div class="mix-event" data-mix-work${once?'':' hidden'}>${icon('check')}<div><b>Al entregar</b><span>Pago único por trabajo</span></div><strong data-mix-once>${money(once)}</strong></div>
      <p class="mix-saving" data-mix-saving${saving?'':' hidden'}>${saving?'Ahorras '+money(saving)+' por año completo.':''}</p>
      ${locked?'':cycleComparison()}
      ${actions}
    </div></div>`;
}

export function pauseInfo(area,pauses,day){
  const hold=pauses?.get(area);
  if(!hold)return null;
  const path='/services/manage/'+area.toLowerCase();
  return hold.starts_on>day
    ?{path,action:'Ver baja',state:'Baja programada',note:'Último día de acceso el '+readableDay(through(hold.starts_on))+'.'}
    :{path,action:'Ver pausa',state:'En pausa',note:'Puedes reabrir este servicio sin contratarlo.'};
}

function choice(area,selection,active,day,pauses){
  const hold=pauseInfo(area,pauses,day);
  if(hold){
    const name=rates[area].name;
    return `<div class="mix-channel" data-mix-paused="${area}">${icon(rates[area].icon)}
      <div><b>${esc(name)} · ${esc(hold.state)}</b><span>${esc(hold.note)}</span></div>
      <a href="${hold.path}">${esc(hold.action)}<span class="sr-only"> de ${esc(name)}</span></a>
    </div>`+(area==='SOCIAL'?hidden('videos','0'):'');
  }
  const item=rates[area],key=area.toLowerCase(),isVideo=area==='SOCIAL',term=Number(selection?.months||1);
  const hasPlan=active.has(area);
  const price=item.unit||(term===12?item.yearly:item.monthly);
  const label=area==='BRAND'?'Logos y tipografías':isVideo?money(price)+' por video':hasPlan?'Ya contratado':item.intro;
  const data=item.unit?`data-unit="${item.unit}"`:
    [1,12].map(m=>{
      const rate=m===1?item.monthly:item.yearly;
      return `data-price-${m}="${rate}" data-first-${m}="${calendarPrice(day,m,rate).amount}"`;
    }).join(' ');
  const title=`${rateMark(area)}<span class="mix-info"><b>${item.name}</b><small>${label}</small></span>`;
  if(isVideo){
    return `<div class="mix-choice mix-qty" data-mix="SOCIAL" ${data}>
      <label for="mix-videos">${title}</label>
      <div class="mix-counter"><button type="button" aria-label="Restar un video" data-mix-step="-1" hidden>−</button>
      <input id="mix-videos" name="videos" aria-label="Cantidad de videos" type="number" min="0" max="100" required inputmode="numeric" value="${selection?.quantity||'0'}">
      <button type="button" aria-label="Sumar un video" data-mix-step="1" hidden>+</button></div>
      <strong data-mix-videos>${money(Number(selection?.quantity||0)*price)}</strong>
    </div>`;
  }
  return `<label class="mix-choice" data-mix="${area}" ${data}>
    <input type="checkbox" name="${key}" value="yes"${hasPlan?' disabled':selection?.[key]?' checked':''}>
    ${title}<strong data-mix-price>${item.unit?money(price):money(price)+'/'+frequency(term)}</strong>
    <span class="mix-check">${icon('check')}</span>
    </label>`;
}
function estimate(pick,active,day){
  const months=Number(pick.months);
  let first=0,full=0,saving=0,once=0;
  for(const line of selectedItems(pick)){
    if(active.has(line.area))continue;
    const item=rates[line.area];
    if(item.unit){once+=item.unit*Number(line.quantity);continue;}
    const price=months===12?item.yearly:item.monthly;
    first+=calendarPrice(day,months,price).amount;
    full+=price;
    if(months===12)saving+=item.monthly*12-price;
  }
  return {first,full,once,saving,months};
}
function presets(active){
  const items=[
    ['110-0','Web + Maps',['WEB','MAPS']],
    ['101-0','Web + marca',['WEB','BRAND']],
    ['001-1','Marca + 1 video',['BRAND','SOCIAL']]
  ].filter(([, ,required])=>required.every(area=>!active.has(area)));
  if(!items.length)return '';
  return `<div class="mix-presets" data-mix-presets hidden>
    <h3>Combos rápidos</h3>
    <p>Elige un combo y ajústalo. Reemplaza tu selección actual.</p>
    <div>${items.map(([id,label])=>`<button type="button" data-mix-preset="${id}" aria-pressed="false" aria-label="${label}" aria-describedby="cost-${id}"><span>${label}</span><small id="cost-${id}"></small></button>`).join('')}</div>
    </div>`;
}
export function combination({day,publicPage,signedIn,admin,history,selection,term,radio,assistant,pauses}) {
  const pick=decodePick(selection.pick);
  const choices=pick||{months:term,quantity:'0'};
  const active=new Set(history.filter(r=>r.months&&r.status!=='CANCELLED'&&(!r.stops_before||r.stops_before>day)).map(r=>r.area));
  const excluded=pick&&selectedItems(pick).filter(item=>pauses?.has(item.area)).map(item=>rates[item.area].name);
  const taken=pick&&[...active].some(area=>!pauses?.has(area)&&pick[area.toLowerCase()]);
  for(const area of pauses?.keys()||[])active.add(area);
  const box=area=>choice(area,choices,active,day,pauses);
  const canChoose=['WEB','MAPS','BRAND','SOCIAL'].some(area=>!active.has(area));
  const owner=!publicPage&&!admin;
  const cta=admin?'':!canChoose?localLink('/services','Ver mis servicios','btn secondary'):owner?button('Revisar selección','rate-cta'):
    `<a class="rate-cta" data-mix-go href="${signedIn?'/plans?kind=mix#prices':'/register'}">${signedIn?'Revisar en mi espacio':'Continuar con mi cuenta'}</a>`;
  const open=owner?'<form class="mix-panel" method="get" action="/plans/combine" data-combination>':'<div class="mix-panel" data-combination>';
  const action=cta+`<p class="mix-safe">${admin?'Vista de precios para asesorar al negocio.':canChoose?'Podrás revisar los importes antes de confirmar.':'No quedan servicios disponibles para combinar.'}</p>
    <span class="sr-only" data-mix-live role="status" aria-live="polite"></span>`;
  const combo=assistantOffer('AI_WEB');
  const tracked=assistant?.tracked&&!admin&&!publicPage;
  const message=tracked?'Fuera de este presupuesto. '+assistant.summary:
    'Comisión promocional de $5 al mes más consumo real, fuera de este presupuesto. Usa el chat en tu sitio sin contratar el plan Web.';
  const comboHref=admin?'/admin/assistant':publicPage?(signedIn?'#service-assistant':'/register?service=AI_WEB'):'/assistant?offer=AI_WEB';
  const channelLink=tracked&&assistant.paused?localLink('/services/manage/ai','Revisar pausa'):
    tracked&&assistant.agreement?localLink('/plans/assistant','Ver consumo'):localLink(comboHref,'Ver canales');
  const separate=publicPage?'#loyalty':admin?'':'/plans/wallet';
  return `<div class="mix-wrap">${open}
    <div class="mix-select" id="selection" tabindex="-1">
      ${presets(active)}
      <div class="mix-channel">${icon('chat')}<div><b>Lúmina IA · ${esc(tracked?assistant.label:combo.label)}</b>
        <span>${esc(message)}</span></div>${channelLink}</div>
      <a href="#budget" class="mix-jump" data-mix-jump hidden><span data-mix-short></span><b>Ver presupuesto ↓</b></a>
      ${excluded?.length?'<p class="mix-saving" role="status">Fuera del presupuesto por pausa o baja programada · '+esc(excluded.join(', '))+'.</p>':''}
      ${taken?'<p class="mix-saving" role="status">Excluimos las suscripciones que ya tienes.</p>':''}
      <div class="mix-options" hidden data-mix-options>
        <button class="mix-clear" type="button" data-mix-clear hidden>Limpiar selección</button>
        <button class="mix-clear" type="button" data-mix-undo hidden>Deshacer</button>
      </div>
      <div class="mix-head"><h3>Suscripciones</h3>
       ${radio('cycle','Frecuencia de la selección',[['1','Mensual'],['12','Anual']],choices.months)}</div>
      ${box('WEB')}${box('MAPS')}
      <div class="mix-head"><h3>Pagos únicos</h3></div>
      ${box('BRAND')}${box('SOCIAL')}
      <p class="mix-wallet">${icon('wallet')}<span>Wallet se gestiona por sucursal. ${separate?localLink(separate,'Ver Wallet'):'Su prueba y sus fechas son independientes.'}</span></p>
    </div>
    ${bill({day,...estimate(choices,active,day),actions:action+localLink('#selection','↑ Ajustar selección','mix-back')})}
    ${owner?'</form>':'</div>'}</div>`;
}
export function selectionReview(actor,company,review){
  const {selection,lines,key,version}=review;
  const recurring=lines.filter(l=>l.months),jobs=lines.filter(l=>!l.months);
  const months=Number(selection.months),first=total(recurring,'amount'),full=total(recurring,'rate'),once=total(jobs,'amount');
  const saving=months===12?recurring.reduce((sum,l)=>sum+l.item.monthly*12-l.rate,0):0;
  const terms=[first?'el primer pago de '+money(first)+(once?', ':' y ')+'la renovación automática '+(months===12?'anual':'mensual')+' de '+money(full):'',
    once?money(once)+' por los trabajos de pago único':''].filter(Boolean).join(' y ');
  const back='/plans?kind=mix&pick='+selection.pick+'#prices';
  const consent=hidden('pick',selection.pick)+hidden('selection_key',key)+hidden('version',version)+
    consentCheck('consent','Acepto '+terms+' para '+company.name+'.')+button('Confirmar selección','rate-cta')+
    '<p class="mix-safe">Los cargos se registran en tu cuenta. No hay débito bancario automático.</p>';
  const actions=company.approved?consent:'<p>Tu negocio necesita verificación antes de contratar.</p>'+localLink('/account','Revisar datos','rate-cta');
  const parts=lines.map(line=>`<div class="mix-reviewed">
    <div class="mix-line">${rateMark(line.area)}<span class="mix-info"><b>${line.name}</b>
    <small>${line.period?money(line.rate)+'/'+frequency(line.months)+' · Hasta el '+readableDay(line.period.through):line.area==='SOCIAL'?money(line.rate)+' por video':'Logos y tipografías'}</small></span>
    <strong>${money(line.amount)}</strong></div>
    ${company.approved?'<details><summary>Añadir indicaciones<span class="sr-only"> para '+line.item.name+'</span></summary>'+
       textarea('brief_'+line.area,'Indicaciones para '+line.item.name+' (opcional)','maxlength="2000" rows="2"')+'</details>':''}
    </div>`).join('');
  const grid=`<div class="mix-select"><h2>${esc(company.name)}</h2>${parts}
    <p class="mix-wallet">${icon('plans')}<span>Cada servicio tendrá su propia solicitud.${first?' Puedes detener la renovación de cada suscripción en Mis servicios.':''}</span></p></div>
    ${bill({day:lines[0].day,first,full,once,saving,months,actions,locked:true})}`;
  return `<section class="rate-ui mix-review">${localLink(back,'← Editar selección')}
    ${company.approved?form('/plans/combine',actor,grid,'mix-panel'):'<div class="mix-panel">'+grid+'</div>'}</section>`;
}
export function selectionNotice(raw){
  const choice=decodePick(raw);
  if(!choice)return '';
  return `<p class="access-help">${hidden('pick',choice.pick)}<strong>${esc(selectionLabel(choice))}</strong><br>Tu selección se conserva para revisarla antes de contratar.</p>`;
}
export function resumeSelection(actor,raw){
  const choice=decodePick(raw);
  if(actor.kind!=='OWNER'||!choice)return '';
  const ready=hidden('service','LATER')+hidden('pick',choice.pick)+button('Revisar mi selección');
  return `<section class="card"><h2>Tu selección</h2><p>${esc(selectionLabel(choice))}</p>${form('/welcome',actor,ready)}</section>`;
}

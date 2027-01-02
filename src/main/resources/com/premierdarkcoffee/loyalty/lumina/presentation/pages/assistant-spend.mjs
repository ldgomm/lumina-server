import {rateText,terraPercent} from '../../memberships/assistant-pricing.mjs';
import {button,card,consentCheck,esc,form,hidden,input,localLink} from './components.mjs';
import {CENT} from '../../assistant/spend.mjs';
import {money,readableDay} from '../../memberships/rates.mjs';

const nums=new Intl.NumberFormat('es-EC');
const count=n=>nums.format(n);
const dollars=new Intl.NumberFormat('es-EC',{
  style:'currency',currency:'USD',minimumFractionDigits:2,maximumFractionDigits:10
});
export const usd=n=>dollars.format(n/(100*CENT));
export const spendStyle='<link rel="stylesheet" href="/assets/assistant-spend.css">';
const path='/assistant/usage';
const channel={web:'Chat web',whatsapp:'WhatsApp',preview:'Pruebas de ficha'};
const kind={guided_reply:'Conversación y reservas',booking_context:'Contexto de reserva',booking_intent:'Intención de reserva',whatsapp_image:'Imágenes',audio:'Audio',business_reply:'Respuestas',response:'Respuestas'};
const status={business:'IA pausada en todo el negocio',thread:'IA pausada en este chat',budget:'IA en pausa por el límite mensual'};
const quantities=r=>r.received==null?'':count(r.received)+' recibidos · '+count(r.replied)+' respuestas automáticas · ';
const lastTime=new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const controls=(actor,settings,action,title,fields='',c='all',id='')=>
  form(path,actor,hidden('channel',c)+hidden('thread',id)+hidden('revision',settings.revision)+
    hidden('action',action)+fields+button(title,action==='limit'?'':'secondary'),'spend-form');

export function threadPanel(actor,c,id,s){
  if(!s)return '';
  const warning=s.blocked?'<strong>'+status[s.blocked]+'</strong>':'';
  if(actor.kind==='COLLABORATOR')return warning;
  const owner=actor.kind==='OWNER';
  const total=quantities(s)+count(s.calls)+' llamadas de IA · '+count(s.input+s.output)+' tokens · '+usd(s.cost);
  const toggle=owner?controls(actor,s,s.paused?'resume':'pause',s.paused?'Quitar pausa de este chat':'Pausar IA en este chat','',c,id):'';
  return '<div class="spend-thread"><div>'+warning+'<small>Este mes · '+
    (owner?localLink(path,total):esc(total))+(s.seconds?' · '+count(s.seconds)+' s de audio':'')+
    (s.discarded?' · '+count(s.discarded)+' respuestas descartadas':'')+
    (s.retried?' · '+count(s.retried)+' llamadas en reintentos':'')+
    (s.pending?' · '+s.pending+' pendientes':'')+'</small></div>'+toggle+'</div>';
}

function settingsView(actor,m){
  const s=m.settings;
  if(!s)return '';
  const cap=s.limit_cents===null?null:s.limit_cents*CENT,used=m.total.cost+m.total.held;
  const view='<div class="spend-line"><strong>'+esc(status[s.blocked]||'Límite mensual')+'</strong><strong>'+
    (cap===null?'Sin límite':money(s.limit_cents))+'</strong></div>'+
    (cap===null?'':'<meter aria-label="Consumo usado y reservado" min="0" max="'+(cap||1)+'" value="'+Math.min(cap,used)+'"></meter>'+
      '<p>Disponible para IA · '+esc(usd(Math.max(0,cap-used)))+'</p>')+
    (s.blocked==='budget'?'<p role="status">El saldo está agotado o no alcanza para cubrir la siguiente respuesta completa. El límite se renueva el día 1.</p>':'');
  if(m.admin)return card('Estado del negocio',view);
  return card('Límite y pausas',view+
    '<p>WhatsApp, web y pruebas comparten el límite. Se reserva el importe máximo antes de responder. El límite se renueva el día 1. La comisión se calcula aparte.</p>'+
    '<div class="spend-actions">'+controls(actor,s,'limit','Guardar límite',
      input('amount','Límite mensual en USD','text','required inputmode="decimal" placeholder="Ej. 10,00"',
        cap===null?'':(s.limit_cents/100).toFixed(2)))+
    (cap===null?'':controls(actor,s,'unlimited','Quitar límite'))+'</div>'+
    '<div class="spend-actions">'+controls(actor,s,s.paused?'resume':'pause',s.paused?'Quitar pausa general':'Pausar IA en todo el negocio')+
    localLink('/plans/assistant','Ver condiciones')+'</div>'+
    '<small>El equipo puede responder durante la pausa. Al reanudar, la IA espera un mensaje nuevo y respeta las pausas de cada chat. Para detener la renovación, entra a Mis servicios.</small>');
}

function billingView(m){
  if(!m.business)return '';
  if(!m.billing)return '<p>La medición es informativa. Se conservan las condiciones del negocio.</p>';
  const {fee,usage,issued}=m.billing;
  const label=issued==null?'Total estimado':'Importe del corte';
  return '<div class="spend-billing"><strong>'+label+' · '+money(issued??fee.amount+usage)+'</strong>'+
    '<p>Comisión promocional de '+money(fee.amount)+' por '+fee.days+' de '+fee.total+' días + '+money(usage)+
    ' de consumo desde el alta.</p><small>Corte del '+esc(readableDay(fee.cut))+' · El consumo se redondea una vez al mes.</small></div>';
}

const usdCents=new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'});
function utcComparison(m){
  const scope=m.business?'de este negocio':'de los negocios de esta plataforma';
  const rows=m.utcDays.map(r=>{
    const day=r.day.split('-').reverse().join('/');
    const amount=m.admin?r.providerCost:r.cost;
    const cents=usdCents.format(amount/(100*CENT));
    return '<div class="spend-row"><div class="spend-line"><strong>'+esc(day)+' UTC</strong>'+
      '<b>'+esc(usd(amount))+'</b></div><small>'+count(r.calls)+' solicitudes · '+count(r.input+r.output)+
      ' tokens · A dos decimales '+esc(cents)+(r.pending?' · '+count(r.pending)+' pendientes':'')+'</small></div>';
  }).join('');
  return '<details class="spend-utc"><summary>'+(m.admin?'Comparar por día UTC con OpenAI':'Consumo de Lúmina por día UTC')+'</summary>'+
    (m.admin?'<p>Costo estimado de OpenAI para las llamadas '+scope+' registradas en Lúmina. El panel de OpenAI puede incluir otros proyectos, pruebas externas o actividad anterior al inicio de la medición.</p>':'')+
    '<p>Cada día UTC comienza a las 19:00 del día anterior en Ecuador continental. El límite y el corte mensual siguen la hora de Ecuador.</p>'+
    (rows||'<p>Sin solicitudes registradas en este mes UTC.</p>')+'</details>';
}

function pricing(actor,m){
  const {offer,total:t}=m;
  const now=m.month===m.current;
  const details=now?'<p>'+esc(rateText(m.ratePercent))+'</p>':
    (t.original?'<p>'+esc(rateText(100))+'</p>':'')+(t.currentRate?'<p>'+esc(rateText(terraPercent))+'</p>':'');
  const earlier=t.original&&(t.currentRate||now&&m.ratePercent===terraPercent)?
    '<p>'+count(t.original)+' solicitudes conservan su tarifa anterior. El total mantiene el precio vigente al autorizar cada solicitud.</p>':'';
  const change=offer?'<details class="spend-utc"><summary>Revisar nueva tarifa opcional</summary><p>'+esc(rateText(terraPercent))+'</p>'+
    '<p>Puedes conservar la tarifa actual. Si aceptas el cambio, se aplicará al consumo futuro de los canales contratados. La comisión mensual y el consumo ya registrado se conservan.</p>'+
    form(path,actor,hidden('channel','all')+hidden('action','accept-rate')+hidden('revision',m.settings.revision)+
      hidden('plan_key',offer.agreement)+hidden('fingerprint',offer.fingerprint)+consentCheck('consent',offer.consent)+
      button('Aceptar nueva tarifa'))+'</details>':'';
  return earlier+'<details><summary>Cómo se calcula el consumo</summary>'+details+
    '<p>Se cuentan las llamadas a la IA, incluidas pruebas, imágenes y análisis de contexto. Las respuestas manuales y los avisos automáticos sin IA no consumen tokens.</p></details>'+change;
}

function breakdown(title,rows,label){
  if(!rows.length)return '';
  const max=Math.max(1,...rows.map(r=>r.cost));
  return card(title,rows.map(r=>'<div class="spend-row"><div class="spend-line"><strong>'+esc(label(r))+'</strong>'+
    '<b>'+esc(usd(r.cost))+'</b></div><meter min="0" max="'+max+'" value="'+r.cost+'" aria-label="'+esc(label(r))+'"></meter>'+
    '<small>'+quantities(r)+count(r.calls)+' llamadas de IA · '+count(r.input+r.output)+' tokens'+(r.seconds?' · '+count(r.seconds)+' s de audio':'')+
    (r.pending?' · '+count(r.pending)+' pendientes':'')+'</small></div>').join(''));
}
function rowsView(m,url){
  const content=m.rows.map(r=>{
    const name=m.business?channel[r.channel]+' · '+(r.peer||r.thread.slice(0,8)):r.name;
    const href=!m.business?'/admin/assistant/usage?month='+m.month+'&business='+r.company_id:
      m.admin?null:r.channel==='web'?'/assistant/web?chat='+r.thread+'#mensajes':'/assistant/threads/'+r.thread+'#mensajes';
    const detail=m.month!==m.current?'':(r.paused?' · En pausa':r.blocked?' · Límite alcanzado':'')+
      (m.business?'':r.limit_cents===null?' · Sin límite':' · Límite '+money(r.limit_cents));
    return '<div class="spend-row"><div class="spend-line"><strong>'+(href?localLink(href,name):esc(name))+
      '</strong><b>'+esc(usd(r.cost))+'</b></div><small>'+quantities(r)+count(r.input+r.output)+' tokens · '+count(r.calls)+' llamadas de IA'+
      esc(detail)+(m.admin?' · Costo estimado de OpenAI '+esc(usd(r.providerCost)):'')+(r.held?' · Reservado '+esc(usd(r.held)):'')+'</small></div>';
  }).join('');
  return card((m.business?'Conversaciones':'Negocios')+' · '+count(m.count),(content||'<p>Aún no hay actividad para mostrar.</p>')+
    '<div class="spend-actions">'+(m.index>1?localLink(url+'&page='+(m.index-1),'Anterior'):'')+
    (m.more?localLink(url+'&page='+(m.index+1),'Siguiente'):'')+'</div>');
}
export function usagePage(actor,m){
  const {admin,business,current,month,total:t}=m;
  const root=(admin?'/admin':'')+path,base=root+'?'+(admin&&business?'business='+business.id+'&':'')+'month=';
  const move=delta=>new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(-2))-1+delta,1)).toISOString().slice(0,7);
  const name=new Intl.DateTimeFormat('es-EC',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
  const back=admin?business?root+'?month='+month:'/admin/assistant':'/assistant';
  const metric=(key,value)=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>';
  const overview='<section class="card spend-main"><span>'+esc(business?.name||'Todos los negocios')+'</span>'+
    '<h2>'+esc(usd(t.cost))+'</h2><p>Consumo de IA en '+esc(name)+' · USD, sin comisión</p>'+
    (admin?'<p>Costo estimado de OpenAI · '+esc(usd(t.providerCost))+'</p>':'')+
    '<small>Hora de Ecuador continental · Solo actividad registrada en Lúmina.</small>'+utcComparison(m)+
    '<dl class="spend-traffic">'+metric('Mensajes recibidos',count(t.received))+metric('Respuestas automáticas',count(t.replied))+
    metric('Llamadas de IA',count(t.calls))+'</dl>'+
    (t.latest?'<small>Último mensaje · '+esc(lastTime.format(t.latest*1000))+'</small>':'')+
    '<p>WhatsApp y web cuentan los mensajes de clientes por separado. Una respuesta puede necesitar varias llamadas de IA. Las respuestas descartadas por validación y los reintentos se cuentan dentro de las llamadas. El consumo también incluye pruebas de ficha. Los mensajes en pausa no generan consumo al recibirse.</p>'+
    '<dl>'+metric('Tokens',count(t.input+t.output))+metric('Entrada',count(t.input))+metric('Salida',count(t.output))+
    metric('Entrada sin caché',count(t.input-t.cached-t.written))+metric('Lectura en caché',count(t.cached))+metric('Escritura en caché',count(t.written))+metric('Audio',count(t.seconds)+' s')+
    metric('Respuestas descartadas',count(t.discarded))+metric('Llamadas en reintentos',count(t.retried))+
    metric('Llamadas pendientes',count(t.pending))+metric('Rechazadas',count(t.rejected))+'</dl>'+
    (t.pending?'<p role="status">Pendiente de confirmar · '+esc(usd(t.held))+' reservado. El importe reservado se excluye del consumo confirmado.</p>':'')+
    billingView(m)+'<small>La entrada incluye los tokens sin caché y las lecturas y escrituras en caché. Cada token se cuenta una sola vez.</small>'+
    pricing(actor,m)+'</section>';
  return {title:'Consumo y límites de IA',omitCourtesy:true,sectionAssets:spendStyle+(month===current?'<script defer src="/assets/assistant-spend.js"></script>':''),
    body:'<div class="spend" data-spend-scope="'+esc([actor.id,business?.id||'all',month,m.settings?.revision,m.ratePercent].join('/'))+'"><nav class="spend-line">'+localLink(back,admin&&business?'← Todos los negocios':'← Lúmina IA')+
    '<div class="spend-actions">'+(month>'2000-01'?localLink(base+move(-1),'← Anterior'):'')+'<strong>'+esc(name)+'</strong>'+
    (month<current?localLink(base+move(1),'Siguiente →'):localLink(base+current,'Actualizar'))+'</div></nav>'+
    '<div class="spend-grid">'+overview+settingsView(actor,m)+breakdown('Por canal',m.channel,r=>channel[r.channel])+
    breakdown('Por tarea y modelo',m.kinds,r=>(kind[r.kind]||'Respuesta')+' · '+r.model)+'</div>'+
    rowsView(m,base+month)+breakdown('Consumo diario',m.days,r=>r.day.split('-').reverse().join('/'))+'</div>'};
}

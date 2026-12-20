import { balanceCard, recentBoard, serviceTiles, workQueue } from './day-panels.mjs';
import { replyLane } from './inbox-pages.mjs';
import { attentionStrip } from './attention-strip.mjs';
import { personalShortcuts } from './task-directory.mjs';
import { taskPanel } from './task-panel.mjs';
import { attentionRows, attentionKinds, attentionDestination } from '../../production/overview.mjs';
import { can } from '../../access/accounts.mjs';
import { areas } from '../../shared/domain.mjs';
import { button, esc, form, hidden, localLink, timestamp } from './components.mjs';
import { icon } from './icons.mjs';
import { visitTime } from './visit-time.mjs';
import { ownerTransferCard } from './transfer-pages.mjs';


export function businessHome({actor,url,groups,upcoming,videoRequested,videoDelivered,cash,overview,day,walletEntry,transfers=[],pinned=[],summary,recent}) {
  const requestable=Object.keys(areas).filter(scope=>can(actor,scope,'REQUEST'));
  const accessible=Object.keys(areas).some(scope=>can(actor,scope));
  const open=summary?.open??groups.filter(g=>!['CANCELLED','DELIVERED'].includes(g.status)).reduce((n,g)=>n+g.count,0);
  const actions=attentionRows(overview);
  const modules=[...(can(actor,'WALLET')||cash?[['wallet',cash?'Wallet · Caja':'Wallet',cash?'Atender en '+cash.branch_name+'.':walletEntry?.trialEnding?'Tu prueba gratuita termina esta semana.':'Tarjetas, promociones y clientes.','/wallet']]:[]),
    ...(actor.kind!=='AGENCY'&&can(actor,'AI')?[['chat','Lúmina IA','Conversaciones de WhatsApp y tu página web.','/assistant']]:[]),
    ...(can(actor,'SOCIAL')?[['social','Contenido','Producción, entregas y resultados.','/content']]:[]),
    ...['MAPS','WEB','BRAND'].filter(scope=>can(actor,scope)).map(scope=>({MAPS:['maps','Google Maps','Ubicaciones, reseñas y proyectos.','/services/maps'],WEB:['web','Web','Proyectos y entregas de tu sitio.','/services/web'],BRAND:['content','Diseño de marca','Logo e identidad de tu negocio.','/services/brand']}[scope])),
    ...(actor.kind==='OWNER'?[['plans','Paquetes y servicios','Precios, acuerdos y cupos disponibles.','/plans']]:[])];
  const visit=day.visits[0];
  const time=visit && visitTime(visit.starts_at);
  const when=visit && (time.relative?time.relative+' · '+time.time:timestamp(visit.starts_at));
  const visitFocus=visit && {area:'studio',mark:'calendar',label:'Próxima grabación',title:visit.title,
    description:[when,visit.place].filter(Boolean).join(' · '),href:url('/requests/'+visit.id)+'#visits',action:'Ver grabación'};
  const first=actions[0];
  const counter=cash?'/cashier':actor.kind==='OWNER'&&can(actor,'WALLET')&&walletEntry?.counterAvailable?url('/wallet',{section:'sales'}):null;
  const newRequest=requestable.length?url('/requests/new',requestable.length===1?{area:requestable[0]}:{}):null;
  let focus;
  if(walletEntry?.choosePlan && (!walletEntry.hasStatus || walletEntry.statusKey==='TRIAL_ENDED')) {
    focus={area:'wallet',mark:'wallet',label:'Fin de la prueba gratuita',title:'¿Quieres continuar con Wallet?',
      description:'Elige mensual o anual para volver a usar tus tarjetas. Puedes decidir más adelante.',href:'/plans/wallet',action:'Elegir mi plan',
      dismissForm:form('/plans/wallet/choice',actor,hidden('choice','later')+button('Ahora no'),'task-dismiss')};
  } else if(visitFocus && time.relative==='Hoy') {
    focus=visitFocus;
  } else if(first) {
    const caption={deliveries:'Revisar entrega',quotes:'Revisar cotización',proposals:'Ver propuesta'}[first.kind];
    const current=day.pieces.find(piece=>piece.id===first.review_piece_id);
    focus={area:'review',mark:current&&['VIDEO','REEL','SHORT'].includes(current.service)?'social':'check',
      label:current?(day.reviewCount===1?'1 entrega por revisar':day.reviewCount+' entregas por revisar'):attentionKinds[first.kind],
      title:current?.title||first.title,
      description:{deliveries:'Abre la pieza para aprobarla o pedir un ajuste.',quotes:'Revisa el precio y las condiciones de este trabajo.',proposals:'Revisa los servicios y el precio antes de decidir.'}[first.kind],
      href:url(attentionDestination(first)),action:caption};
  } else if(visitFocus) {
    focus=visitFocus;
  } else if(counter) {
    focus={area:'wallet',mark:'wallet',label:'Wallet',title:'Atiende tu próxima venta',
      description:cash?'Registra compras y canjes en '+cash.branch_name+'.':'Identifica al cliente por su tarjeta y registra la compra o el canje.',href:counter,action:'Abrir caja'};
  } else if(newRequest) {
    focus={area:'studio',mark:'content',label:'Solicitudes',title:'¿Qué necesitas preparar?',
      description:'Cuéntale a Lúmina tu idea y sigue el trabajo desde aquí.',href:newRequest,action:'Solicitar un servicio'};
  } else if(actor.kind==='OWNER'&&!accessible){
    focus={area:'work',mark:'plans',label:'Primeros pasos',title:'¿Con qué quieres empezar?',
      description:'Explora los servicios y elige los que necesita tu negocio.',href:'/services',action:'Elegir mis servicios'};
  } else if(modules.length && accessible) {
    const [mark,title,description,path]=modules[0];
    focus={area:'work',mark,label:'Tus servicios',title,description,href:url(path),action:'Abrir '+title};
  }
  const others=focus?.area==='review'?actions.slice(1):actions;
  const pending=others.length?`<section class="card attention-card"><div class="split"><h2>Necesita tu atención</h2><span class="attention-count">${others.length}</span></div>
    <div class="attention-list">${others.slice(0,4).map(row=>`<a href="${esc(url(attentionDestination(row)))}"><span><small>${esc(attentionKinds[row.kind])}</small><strong>${esc(row.title)}</strong></span>${icon('arrow')}</a>`).join('')}</div>
    ${localLink('/attention','Ver todos los pendientes →')}</section>`:'';
  const shortcuts=[
    ...(actor.kind==='OWNER'&&!can(actor,'WALLET')&&!walletEntry?.checkPayment&&!walletEntry?.choosePlan?[['/plans/wallet','Conocer Wallet','wallet','']]:[]),
    ...(actor.kind==='OWNER'&&!can(actor,'AI')?[['/services#lumina-ia','Lúmina IA','chat','']]:[]),
    ...(counter && focus?.href!==counter?[[counter,'Abrir caja','wallet','data-wallet-counter']]:[]),
    ...(actor.kind==='OWNER' && (can(actor,'WALLET')||walletEntry?.checkPayment) && !walletEntry?.choosePlan?[['/plans/wallet','Plan de Wallet','plans','']]:[]),
    ...(newRequest && focus?.href!==newRequest?[[newRequest,'Solicitar un servicio','content','']]:[]),
    ...(actor.kind==='OWNER'?[['/team','Equipos y roles','clients','']]:[]),
  ];
  const tools=shortcuts.map(([href,title,mark,attr])=>`<a ${attr} href="${esc(href)}"${pinned.some(task=>task.href===href)?' hidden':''}>${icon(mark)}<span>${esc(title)}</span></a>`).join('');
  const shortcutsBar=`<nav class="db-tools" aria-label="Acciones frecuentes">${tools}${localLink('/actions','Elegir atajos','db-more')}</nav>`;
  const artwork=focus?`<span class="db-art" aria-hidden="true"><i></i><i></i><i>${icon(focus.mark)}</i></span>`:'';
  const update=actor.kind==='OWNER' && transfers[0];
  const payment=update?ownerTransferCard(update,{actor,total:transfers.length}):'';
  return `${walletEntry?.checkPayment&&!walletEntry?.hasStatus?'<aside class="card notice" data-wallet-reminder="home" role="status" aria-label="Pago de Wallet" hidden></aside><script defer src="/assets/wallet-subscription.js"></script>':''}
    <div class="db-board">
      ${update?.priority===0?payment:''}
      ${attentionStrip(day.attention,{home:true})}
      ${day.attention?replyLane(summary,url):''}
      <div class="daybook">
        ${focus?taskPanel({...focus,ornament:artwork}):'<section class="db-glass db-empty"><h2>Acceso pendiente</h2><p>El dueño debe asignarte una tarea en un servicio activo.</p></section>'}
        ${balanceCard(day)}
      </div>
      ${day.attention?'':replyLane(summary,url)}
      ${update?.priority===0?'':payment}
      ${shortcutsBar}
      ${personalShortcuts(pinned)}
      ${pending}
      ${serviceTiles(modules,day,url)}
      ${workQueue(day,upcoming)}
      ${accessible?`<section class="db-stats" aria-label="Resumen de actividad">${[['Solicitudes abiertas',open,url('/requests',{view:'open'})],
        ...(can(actor,'SOCIAL')?[['Videos solicitados',videoRequested],['Videos entregados',videoDelivered],['Próximas visitas',upcoming,url('/calendar',{view:'upcoming'})]]:[])]
        .map(([label,n,href])=>`<div>${href?`<a href="${esc(href)}">`:''}<strong>${n}</strong><span>${label}</span>${href?'</a>':''}</div>`).join('')}</section>`:''}
      ${accessible||recent?recentBoard(recent,day.activity,url):''}
    </div>`;
}

import { can } from '../../access/accounts.mjs';
import { workHold } from '../../businesses/operation-state.mjs';
import { caseListParams, casePath, folderToken, inboxAreas, inboxSide, inboxStates, listParams, mayReply, replyHours } from '../../production/inbox.mjs';
import { areas, localDay, portalVersion, searchText, uuid, zone } from '../../shared/domain.mjs';
import { badge, button, card, check, esc, form, hidden, input, localLink, localValue, select, textarea, timestamp } from './components.mjs';
import { icon } from './icons.mjs';
import { requestNextStep } from './work-progress.mjs';
import { paging } from './workday-pages.mjs';

const folderNames={inbox:'Bandeja',received:'Recibidas',replies:'Respuestas',sent:'Enviadas',archive:'Archivadas',trash:'Eliminadas'};
const descriptions={inbox:'Todas las conversaciones activas de tu buzón.',received:'Solicitudes y actualizaciones que recibiste.',replies:'Conversaciones con una respuesta de la otra parte como último mensaje.',sent:'Conversaciones en las que enviaste una solicitud, respuesta o actualización.',archive:'Una nueva respuesta devuelve el hilo a la bandeja.',trash:'Puedes restaurar una solicitud o quitar tu copia definitivamente. La otra parte conserva la suya.'};
const tag=row=>'<span class="inbox-service" data-area="'+esc(row.channel)+'">'+esc(inboxAreas[row.channel]||row.channel)+'</span>';
const sideName=(side,company)=>side==='AGENCY'?'Lúmina':company;

function progress(row,actor) {
  const hold=workHold(row);
  if(hold)return hold.title;
  if(row.overdue)return 'Sin respuesta · le toca a '+sideName(row.waiting_for,row.company_name);
  if(row.waiting_for===inboxSide(actor)&&!mayReply(actor,row))return 'Le toca responder al equipo';
  if(row.waiting_for)return inboxSide(actor)===row.waiting_for?'Te toca responder':'Esperando a '+sideName(row.waiting_for,row.company_name);
  return '';
}

function serviceLink(row,actor,company,url) {
  const workUrl=(path)=>actor.kind==='AGENCY'&&!company?'/agency'+path+'?company='+encodeURIComponent(row.company_id):url(path);
  if(row.kind==='ai')return {href:actor.kind==='AGENCY'?'/admin/businesses/'+row.company_id+'/assistant':'/assistant',
    caption:row.state==='PENDING'&&actor.kind==='AGENCY'?'Revisar ficha':row.state==='CHANGES'&&actor.kind==='OWNER'?'Corregir ficha':'Ver ficha'};
  if(row.kind==='order')return {href:workUrl('/plans/orders/'+row.id),caption:row.state==='QUOTED'?'Ver propuesta':'Ver contratación'};
  const next=requestNextStep(row.work||{...row,status:row.state},actor);
  return {href:workUrl('/requests/'+row.id)+next.anchor,caption:next.caption,attention:next.attention,title:next.attention||row.work?.in_review?next.title:''};
}

export function inboxNotice(summary) {
  if(!summary?.due)return '';
  const n=summary.due;
  return '<aside class="notice inbox-reminder" aria-label="Solicitudes sin respuesta"><strong>'+
    (n===1?'1 solicitud lleva':n+' solicitudes llevan')+' al menos '+replyHours+' horas sin respuesta.</strong> '+
    localLink('/requests?waiting=late','Revisar solicitudes')+'</aside>';
}

const graphemes=new Intl.Segmenter('es',{granularity:'grapheme'});

function messageExcerpt(body,query) {
  const needle=searchText(query);
  const start=searchText(body).indexOf(needle);
  if (!needle || start<0) return '';
  // Map the folded search back to graphemes in the original text, including accents and emoji.
  const parts=Array.from(graphemes.segment(body),part=>part.segment);
  let first=0, last=0, offset=0;
  for(const part of parts) {
    if(offset>=start+needle.length) break;
    offset+=searchText(part).length;
    if(offset<=start) first++;
    last++;
  }
  const left=Math.max(0,first-32),right=Math.min(parts.length,last+48);
  let before=parts.slice(left,first).join(''),after=parts.slice(last,right).join('');
  if(left && /\S/u.test(parts[left-1])) before=before.replace(/^\S+\s+/u,'');
  if(right<parts.length && /\S/u.test(parts[right])) after=after.replace(/\s+\S+$/u,'');
  return (left?'…':'')+esc(before)+'<mark>'+esc(parts.slice(first,last).join(''))+'</mark>'+esc(after)+(right<parts.length?'…':'');
}

export function inboxRows(rows,actor,company,url,filters=null) {
  const origin=caseListParams(filters),folder=filters?.folder||'inbox',today=localDay();
  return rows.map(row=>{
    const path=casePath(row.kind,row.id),where=url(path,origin),next=serviceLink(row,actor,company,url),status=progress(row,actor);
    const match=row.match_seq?`<a class="inbox-match" href="${esc(url(path,{...origin,message:row.match_seq}))}#mensaje-${row.match_seq}">
      ${icon('chat')}<span><strong>Ver mensaje</strong> <span>${messageExcerpt(row.match_body,filters.q)}</span></span></a>`:'';
    const last=row.source_mark===row.mark&&row.last_seq;
    const author=last?(row.side===inboxSide(actor)?'Tu equipo':row.sender):'';
    const excerpt=last?row.last_body:row.summary?.slice(0,155);
    const preview=filters&&!match&&excerpt?'<span class="mail-excerpt">'+(author?'<b>'+esc(author)+'</b> · ':'')+esc(excerpt)+'</span>':'';
    const work=row.work;
    const multi=work&&work.quantity>1&&!['VISIT','PLAN'].includes(work.type);
    const meter=multi?'<span class="request-delivery-count">'+work.delivered+' de '+work.quantity+' piezas entregadas</span>'+
      '<progress max="'+work.quantity+'" value="'+work.delivered+'" aria-label="Piezas entregadas de '+esc(row.title)+'"></progress>':'';
    const local=localValue(row.activity);
    const when=local.slice(0,10)===today?'Hoy · '+local.slice(11,16):timestamp(row.activity);
    const date='<time datetime="'+esc(row.activity)+'" title="'+esc(timestamp(row.activity))+'">'+esc(when)+'</time>';
    const urgent=folder!=='trash'&&next.attention;
    const replyLink=(filters||row.waiting_for===inboxSide(actor))&&mayReply(actor,row)?localLink(where+'#case-reply','Responder','inbox-reply') : '';
    const actions=urgent?'<a class="inbox-work-action work-needs-review" href="'+esc(next.href)+'">'+date+meter+'<span>'+esc(next.caption)+'</span></a>':
      (filters?'':date)+(folder==='trash'?'':localLink(next.href,next.caption,'inbox-work-action'));
    const turn=mayReply(actor,row)&&row.waiting_for===inboxSide(actor);
    return '<li class="inbox-row" id="solicitud-'+esc(row.kind)+'-'+esc(row.id)+'" tabindex="-1"'+(turn?' data-needs-reply':'')+'><div class="inbox-row-main"><div class="inbox-meta">'+tag(row)+'<span>'+esc(inboxStates[row.state])+'</span>'+(filters&&!urgent?date:'')+'</div>'+
      '<a class="request-record inbox-title" href="'+esc(where)+'">'+esc(row.title)+'</a>'+
      (actor.kind==='AGENCY'?'<span class="inbox-company">'+esc(row.company_name)+'</span>':'')+
      preview+match+(next.title?'<span>'+esc(next.title)+'</span>':'')+(urgent?'':meter)+
      (status?'<span class="inbox-turn'+(row.overdue?' overdue':'')+'">'+esc(status)+'</span>':'')+'</div>'+
      '<div class="inbox-row-actions">'+actions+replyLink+(filters?manageFolder(actor,row,url,path,origin,true):'')+'</div></li>';
  }).join('');
}

export function inboxPage({actor,company,url,filters,result,notice=''}) {
  const {rows,page,total,counts}=result;
  const {area,folder,waiting,q,view,state}=filters;
  const listUrl=opts=>url('/requests',listParams({...filters,page:0,...opts}));
  const link=(address,caption,active,count)=>'<a href="'+esc(address)+'"'+(active?' aria-current="page"':'')+'>'+esc(caption)+(count===undefined?'':' <b>'+count+'</b>')+'</a>';
  const scoped=Object.entries(inboxAreas).filter(([key])=>actor.kind!=='COLLABORATOR'||!['AI','PACKAGES'].includes(key)&&can(actor,key));
  const baseAreas=scoped.filter(([key])=>['AI','WALLET','SOCIAL'].includes(key)||key===area);
  const folders=Object.entries(folderNames).map(([key,title])=>'<a href="'+esc(listUrl({folder:key}))+'"'+(folder===key?' aria-current="page"':'')+'><span>'+title+'</span> <b>'+result.folders[key]+'</b></a>').join('');
  const tabs=[['','Todas'],...baseAreas].map(([key,title])=>link(listUrl({area:key,state:''}),title,area===key)).join('');
  const companyField=actor.kind==='AGENCY'&&company?hidden('company',company.id):'';
  const responseFilters=[['','Todas'],['mine','Me toca responder'],['theirs','Espero respuesta'],['late','Sin respuesta · '+replyHours+' h']];
  const responseLinks=responseFilters.map(([key,title])=>link(listUrl({waiting:key}),title,waiting===key,result.responses[key||'all'])).join('');
  const responseLabel=waiting?responseFilters.find(([key])=>key===waiting)?.[1]:'Por respuesta';
  const due=waiting!=='mine'&&result.responses.mine?
    '<a class="inbox-own" href="'+esc(listUrl({waiting:'mine'}))+'">Me toca responder <b>'+result.responses.mine+'</b></a>':'';
  const quick=due&&!waiting&&result.responses.mine<10;
  const replyPicker='<div class="inbox-when"'+(quick?' data-quick':'')+'><details class="inbox-response-menu">'+
    '<summary aria-label="Filtrar por respuesta · '+esc(waiting?responseLabel:'Todas')+'"><span>'+esc(quick?'Todas':responseLabel)+'</span>'+icon('chevron')+'</summary>'+
    '<nav class="inbox-response" aria-label="Filtrar por respuesta"'+(result.responses.mine?' data-mine':'')+'>'+responseLinks+'</nav>'+
    '</details>'+due+'</div>';
  const views=[['all','Todos'],['open','En curso'],['closed','Cerradas'],...(actor.kind==='AGENCY'?[['blocked','Detenidas']]:[])];
  const workStates=['NEW','REVIEW','QUOTED','APPROVED','SCHEDULED','PRODUCTION','DELIVERED','CANCELLED'];
  const states=Object.entries(inboxStates).filter(([key])=>actor.kind!=='COLLABORATOR'||workStates.includes(key)||key===state);
  const active=[
    ['q',q&&'«'+q+'»','búsqueda'],
    ['area',area&&inboxAreas[area],'servicio'],
    ['waiting',waiting&&responseFilters.find(([key])=>key===waiting)?.[1],'respuesta'],
    ['view',view!=='all'&&views.find(([key])=>key===view)?.[1],'seguimiento'],
    ['state',state&&inboxStates[state],'estado'],
  ].filter(([,label])=>label);
  const chips=active.length?'<nav class="inbox-applied" aria-label="Filtros aplicados">'+
    active.map(([key,label,category])=>'<a data-clear="'+key+'" href="'+esc(listUrl({[key]:''}))+
      '" aria-label="Quitar filtro de '+category+' '+esc(label)+'"><span>'+esc(label)+'</span><b aria-hidden="true">×</b></a>').join('')+'</nav>':'';
  const filterFields=companyField+hidden('folder',folder)+hidden('waiting',waiting)+
    '<div class="inbox-search">'+input('q','Buscar solicitudes','search','maxlength="100" enterkeyhint="search" placeholder="Buscar" '+
      'title="Busca por solicitud, negocio o mensaje"',q)+
    '<button type="submit" class="secondary" title="Buscar">'+icon('search')+'<span>Buscar</span></button></div>'+
    '<details class="inbox-more"><summary title="Más filtros">'+icon('controls')+'<span>Más filtros</span></summary><div class="inbox-fields">'+
    select('area','Servicio',[['','Todos'],...scoped],area)+
    select('view','Seguimiento',views,view)+
    select('state','Estado de la solicitud',[['','Todos los estados'],...states],state)+
    button('Aplicar filtros','secondary')+'</div></details>';
  const records=inboxRows(rows,actor,company,url,{...filters,page});
  const create=actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&Object.keys(areas).some(scope=>can(actor,scope,'REQUEST'));
  const filtered=active.length>0;
  const empty=q?'No encontramos solicitudes con estos filtros. Prueba otra palabra del título o de la conversación.':waiting==='mine'?'No tienes solicitudes por responder con estos filtros.':waiting==='theirs'?'Con estos filtros no hay respuestas pendientes de la otra parte.':waiting==='late'?'Ninguna solicitud de esta vista lleva 24 horas esperando respuesta.':filtered?'No encontramos solicitudes con estos filtros.':folder==='archive'?'Aquí aparecerán las solicitudes que archives.':folder==='trash'?'La papelera está vacía.':'Aquí aparecerán las solicitudes cuando se envíen.';
  const directory='<nav class="inbox-folders" aria-label="Carpetas">'+folders+'</nav>';
  const compact='<details class="inbox-compact"><summary>'+icon('inbox')+'<span>'+folderNames[folder]+' · '+total+'</span>'+icon('chevron')+'</summary>'+directory+'</details>';
  const byStage=(key,n)=>n+({open:' en curso',blocked:n===1?' detenida':' detenidas',closed:n===1?' cerrada':' cerradas'})[key];
  const countText=view==='all'?[byStage('open',counts.open),counts.blocked&&byStage('blocked',counts.blocked),
    byStage('closed',counts.closed)].filter(Boolean).join(' · '):byStage(view,total);
  // If the surrounding navigation would change, the browser opens a fresh document.
  // The server always checks access independently of this presentation marker.
  const context=JSON.stringify([portalVersion,actor.kind,actor.revision,actor.agencyWork,actor.businessState,
    company?.name,actor.services,(actor.grants||[]).map(g=>g.scope+'.'+g.action).sort()]);
  return {title:'Solicitudes',notice,omitCourtesy:true,walletStatusBelow:true,body:'<div class="case-inbox" data-inbox-context="'+esc(context)+'"><div class="inbox-heading">'+directory+compact+
    (create?'<a class="btn" href="'+esc(url('/requests/new'))+'" aria-label="Nueva solicitud"><span class="inbox-create">Nueva<span class="inbox-extra"> solicitud</span></span></a>':'')+'</div><section class="card inbox-list"><header class="mail-intro"><div><h2>'+folderNames[folder]+'</h2><p>'+descriptions[folder]+'</p></div><nav class="inbox-tabs" aria-label="Servicios">'+tabs+'</nav></header>'+
    '<form method="get" class="inbox-filters" action="'+esc(url('/requests').split('?')[0])+'">'+filterFields+'</form>'+
    replyPicker+
    chips+'<div class="inbox-totals"><span>'+esc(countText)+'</span>'+(filtered?localLink(url('/requests',listParams({folder})),folder==='inbox'?'Ver todas las solicitudes':'Quitar filtros'):'')+'</div>'+
    (records?'<ul class="inbox-records">'+records+'</ul>':'<p class="inbox-empty">'+empty+'</p>')+
    paging({url,path:'/requests',params:listParams(filters),page,total,size:30})+'</section></div>'};
}

function manageFolder(actor,row,url,path,origin,compact=false) {
  if(actor.kind==='COLLABORATOR'||actor.readOnlyCompany||row.business_state!=='ACTIVE')return '';
  const submit=(target,caption,extra='')=>form(url(path+'/folder',origin),actor,hidden('folder',target)+hidden('version',folderToken(row))+extra+button(caption,'secondary'));
  const moves=row.folder==='inbox'?submit('archive','Archivar'):submit('inbox',compact?'Restaurar':'Restaurar a la bandeja');
  const remove=row.folder==='trash'?'<details><summary>Eliminar definitivamente</summary>'+
    submit('removed','Eliminar de mi bandeja',check('confirm','Quitar definitivamente esta solicitud de mi bandeja. La otra parte conserva su copia.',false,true))+'</details>':
    submit('trash',compact?'Eliminar':'Mover a la papelera');
  const group='<div class="inbox-manage" aria-label="Administrar solicitud">'+moves+remove+'</div>';
  if(!compact&&row.folder==='inbox')return '<details class="inbox-file"><summary>Organizar solicitud</summary>'+group+'</details>';
  return compact&&row.folder==='inbox'?'<details class="inbox-file"><summary aria-label="Organizar '+esc(row.title)+'">Organizar</summary>'+group+'</details>':group;
}

export function replyLane(summary,url,{agency=false}={}) {
  if(!summary?.next)return '';
  const {mine,next,filters={waiting:'mine'}}=summary;
  const list=url('/requests',listParams(filters));
  const href=url(casePath(next.kind,next.id),caseListParams(filters))+'#case-reply';
  const label=agency?(mine===1?'Una solicitud espera tu respuesta':mine+' solicitudes esperan tu respuesta')
    :mine+' por responder';
  return `<section class="reply-lane" aria-label="Respuestas pendientes">
    <div><a class="reply-count" href="${esc(list)}">${icon('chat')}${esc(label)}${icon('arrow')}</a>
    <small>${next.overdue?'24 h o más · ':''}${esc(inboxAreas[next.channel]||next.channel)} · ${esc(next.company_name)}</small>
    <strong>${esc(next.title)}</strong></div>
    ${localLink(href,summary.filters?'Siguiente por responder':'Responder','btn')}</section>`;
}
const messageDay=new Intl.DateTimeFormat('es-EC',{timeZone:zone,dateStyle:'medium'});
function threadMessages(actor,row,thread) {
  const today=localDay(),yesterday=localDay(new Date(Date.now()-86400000));
  let previous='';
  return thread.rows.map(m=>{
    const local=localValue(m.sent_at),day=local.slice(0,10),time=local.slice(11,16);
    const label=day===today?'Hoy':day===yesterday?'Ayer':messageDay.format(new Date(m.sent_at));
    const heading=day===previous?'':'<li class="inbox-day" role="presentation"><time datetime="'+esc(day)+'">'+esc(label)+'</time></li>';
    previous=day;
    const party=sideName(m.side,row.company_name);
    const organization=m.actor_name.includes(party)?'':'<span>'+esc(party)+'</span>';
    const state=(m.side===inboxSide(actor)?' mine':'')+(m.seq===thread.message?' is-match':'');
    return heading+'<li class="inbox-message'+state+'" id="mensaje-'+m.seq+'" tabindex="-1"><div>'+
      '<strong>'+esc(m.actor_name)+'</strong>'+organization+'<time datetime="'+esc(m.sent_at)+'" title="'+esc(timestamp(m.sent_at))+'">'+esc(time)+'</time></div>'+
      '<p dir="auto">'+esc(m.body)+'</p></li>';
  }).join('');
}

function replyComposer(actor,row,action,draft) {
  const recipient=actor.kind==='AGENCY'?row.company_name:'Lúmina';
  return form(action,actor,hidden('key',draft.key||uuid())+hidden('reply_version',folderToken(row))+
    '<p class="inbox-recipient">'+icon('chat')+'<span>Responder a <strong>'+esc(recipient)+'</strong> · '+esc(inboxAreas[row.channel])+'</span></p>'+
    textarea('body','Tu respuesta','id="case-reply" required rows="3" maxlength="4000"',draft.body||'')+
    '<details class="inbox-preview" hidden><summary>Vista previa</summary><p dir="auto"></p></details>'+
    '<div class="inbox-send"><div>'+check('needs_reply','Espero respuesta',draft.key?draft.needs_reply==='yes':true)+
    '<small role="status" id="reply-explain">Marca esta opción para dejar una respuesta pendiente.</small></div>'+
    '<button type="submit" data-pending-label="Enviando…">Enviar respuesta</button></div>','inbox-composer');
}

export function conversationPage({actor,company,url,row,thread,continuation,canWrite,list=null,notice='',error='',draft={}}) {
  const path=casePath(row.kind,row.id),next=serviceLink(row,actor,company,url),status=progress(row,actor);
  const origin=caseListParams(list);
  const local=localValue(row.waiting_since);
  const since=local.startsWith(localDay())?'hoy a las '+local.slice(11,16):timestamp(row.waiting_since);
  const keepAnchor=list&&!(continuation&&['mine','late'].includes(list.waiting)&&row.waiting_for!==inboxSide(actor));
  const back=url('/requests',listParams(list||{folder:row.folder}))+(keepAnchor?'#solicitud-'+row.kind+'-'+row.id:'');
  const sent=continuation?'<p class="reply-sent" role="status">'+icon('check')+esc(notice)+'</p>':'';
  const follow=continuation?(replyLane(continuation,url)||
    '<p class="reply-complete">Sin más respuestas pendientes en esta vista. '+localLink(url('/requests',listParams(continuation.filters)),'Ver bandeja')+'</p>'):'';
  const messages=threadMessages(actor,row,thread);
  const latest=(thread.current?url(path,origin):'')+'#mensaje-'+row.last_seq;
  const resume=error&&canWrite&&!thread.current&&typeof draft.body==='string'&&draft.body.trim();
  const jump=thread.newer||thread.rows.length>5||resume?
    '<div class="inbox-latest">'+(thread.newer?'<span>Hay '+thread.newer+' mensajes más recientes.</span>':'')+
    (thread.rows.length?localLink(latest,'Ir al último mensaje'):'')+
    (resume?localLink('#case-reply','Retomar mi respuesta'):'')+'</div>':'';
  const pagination=[thread.older?localLink(url(path,{...origin,page:thread.current+1})+'#conversation','← Mensajes anteriores'):'',thread.current?localLink(url(path,{...origin,page:thread.current-1})+'#conversation','Más recientes →'):''].join('');
  const composer=canWrite&&!thread.current?replyComposer(actor,row,url(path+'/reply',origin),draft):'';
  return {title:row.title,omitCourtesy:true,walletStatusBelow:true,notice:continuation?'':notice,body:'<div class="case-inbox">'+localLink(back,list?'← Volver a los resultados':'← Solicitudes','inbox-back')+
    '<section class="card inbox-case"><div class="inbox-meta">'+tag(row)+badge(inboxStates[row.state])+'</div><h2>'+esc(row.company_name)+'</h2>'+
    (row.summary?'<p class="inbox-brief">'+esc(row.summary)+'</p>':'')+
    (status?'<p class="inbox-turn'+(row.overdue?' overdue':'')+'">'+esc(status)+(row.waiting_for?' · Desde '+esc(since):'')+'</p>':'')+
    '<div class="inbox-case-actions">'+(row.folder==='trash'?'<p>Esta solicitud está en tu papelera.</p>':localLink(next.href,next.caption,'btn secondary'))+
    (canWrite&&thread.rows.length?localLink(thread.current?latest:'#case-reply',thread.current?'Ver lo último y responder':'Escribir respuesta','inbox-reply'):'')+
    manageFolder(actor,row,url,path,origin)+'</div></section>'+
    '<div id="conversation">'+sent+follow+card('Conversación',((error?'<p role="alert" class="notice" id="reply-error" tabindex="-1">'+esc(error)+'</p>':'')+jump+(messages?'<ol class="inbox-messages">'+messages+'</ol>':'<p>Aún no hay mensajes entre el negocio y Lúmina.</p>')+
    (pagination?'<nav class="actions" aria-label="Mensajes">'+pagination+'</nav>':'')+composer))+'</div></div>'};
}

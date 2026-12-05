import { can } from '../../access/accounts.mjs';
import { workHold } from '../../businesses/operation-state.mjs';
import { casePath, folderToken, inboxAreas, inboxSide, inboxStates, replyHours } from '../../production/inbox.mjs';
import { areas, uuid } from '../../shared/domain.mjs';
import { badge, button, card, check, esc, form, hidden, input, localLink, select, textarea, timestamp } from './components.mjs';
import { requestNextStep } from './work-progress.mjs';
import { paging } from './workday-pages.mjs';

const folderNames={inbox:'Bandeja',archive:'Archivadas',trash:'Papelera'};
const compact=params=>Object.fromEntries(Object.entries(params).filter(([key,val])=>val!==''&&val!==0&&!(key==='folder'&&val==='inbox')&&!(key==='view'&&val==='all')));
const tag=row=>'<span class="inbox-service" data-area="'+esc(row.channel)+'">'+esc(inboxAreas[row.channel]||row.channel)+'</span>';
const sideName=(side,company)=>side==='AGENCY'?'Lúmina':company;

function progress(row,actor) {
  const hold=workHold(row);
  if(hold)return hold.title;
  if(row.overdue)return 'Sin respuesta · le toca a '+sideName(row.waiting_for,row.company_name);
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

export function inboxRows(rows,actor,company,url,folder='inbox') {
  return rows.map(row=>{
    const where=url(casePath(row.kind,row.id)),next=serviceLink(row,actor,company,url),status=progress(row,actor);
    const work=row.work;
    const multi=work&&work.quantity>1&&!['VISIT','PLAN'].includes(work.type);
    const meter=multi?'<span class="request-delivery-count">'+work.delivered+' de '+work.quantity+' piezas entregadas</span>'+
      '<progress max="'+work.quantity+'" value="'+work.delivered+'" aria-label="Piezas entregadas de '+esc(row.title)+'"></progress>':'';
    const date='<time datetime="'+esc(row.activity)+'">'+esc(timestamp(row.activity))+'</time>';
    const urgent=folder!=='trash'&&next.attention;
    const actions=urgent?'<a class="inbox-work-action work-needs-review" href="'+esc(next.href)+'">'+date+meter+'<span>'+esc(next.caption)+'</span></a>':
      date+(folder==='trash'?'':localLink(next.href,next.caption));
    return '<li class="inbox-row"><div class="inbox-row-main"><div class="inbox-meta">'+tag(row)+'<span>'+esc(inboxStates[row.state])+'</span></div>'+
      '<a class="request-record inbox-title" href="'+esc(where)+'">'+esc(row.title)+'</a>'+
      (actor.kind==='AGENCY'?'<span class="inbox-company">'+esc(row.company_name)+'</span>':'')+
      (next.title?'<span>'+esc(next.title)+'</span>':'')+(urgent?'':meter)+
      (status?'<span class="inbox-turn'+(row.overdue?' overdue':'')+'">'+esc(status)+'</span>':'')+'</div>'+
      '<div class="inbox-row-actions">'+actions+'</div></li>';
  }).join('');
}

export function inboxPage({actor,company,url,filters,result,notice=''}) {
  const {rows,page,total,counts}=result;
  const {area,folder,waiting,q,view,state}=filters;
  const listUrl=opts=>url('/requests',compact({...filters,page:0,...opts}));
  const link=(address,caption,active)=>'<a href="'+esc(address)+'"'+(active?' aria-current="page"':'')+'>'+esc(caption)+'</a>';
  const scoped=Object.entries(inboxAreas).filter(([key])=>actor.kind!=='COLLABORATOR'||!['AI','PACKAGES'].includes(key)&&can(actor,key));
  const baseAreas=scoped.filter(([key])=>['AI','WALLET','SOCIAL'].includes(key)||key===area);
  const folders=Object.entries(folderNames).map(([key,title])=>link(listUrl({folder:key}),title,folder===key)).join('');
  const tabs=[['','Todas'],...baseAreas].map(([key,title])=>link(listUrl({area:key,state:''}),title,area===key)).join('');
  const companyField=actor.kind==='AGENCY'&&company?hidden('company',company.id):'';
  const moreOpen=waiting||state||view!=='all'||(area&&!['AI','WALLET','SOCIAL'].includes(area));
  const filterFields=companyField+hidden('folder',folder)+(state?hidden('state',state):'')+
    '<div class="inbox-search">'+input('q','Buscar solicitudes','search','maxlength="100" placeholder="Solicitud o negocio"',q)+button('Buscar','secondary')+'</div>'+
    '<details class="inbox-more"'+(moreOpen?' open':'')+'><summary>Más filtros</summary><div class="inbox-fields">'+
    select('waiting','Respuesta',[['','Todas'],['mine','Me toca responder'],['late','Sin respuesta · '+replyHours+' h']],waiting)+
    select('area','Servicio',[['','Todos'],...scoped],area)+
    select('view','Seguimiento',[['all','Todos'],['open','En curso'],['closed','Cerradas'],...(actor.kind==='AGENCY'?[['blocked','Detenidas']]:[])],view)+
    button('Aplicar filtros','secondary')+'</div></details>';
  const records=inboxRows(rows,actor,company,url,folder);
  const create=actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&Object.keys(areas).some(scope=>can(actor,scope,'REQUEST'));
  const filtered=Boolean(q||area||waiting||state||view!=='all');
  const empty=filtered?'No encontramos solicitudes con estos filtros.':folder==='archive'?'Aquí aparecerán las solicitudes que archives.':folder==='trash'?'La papelera está vacía.':'Aquí aparecerán las solicitudes cuando se envíen.';
  const countText=counts.open+' en curso'+(counts.blocked?' · '+counts.blocked+' detenidas':'')+' · '+counts.closed+(counts.closed===1?' cerrada':' cerradas');
  return {title:'Solicitudes',notice,omitCourtesy:true,walletStatusBelow:true,body:'<div class="case-inbox"><div class="inbox-heading"><nav class="inbox-folders" aria-label="Carpetas">'+folders+'</nav>'+
    (create?localLink(url('/requests/new'),'Nueva solicitud','btn'):'')+'</div><section class="card inbox-list"><nav class="inbox-tabs" aria-label="Servicios">'+tabs+'</nav>'+
    '<form method="get" class="inbox-filters" action="'+esc(url('/requests').split('?')[0])+'">'+filterFields+'</form>'+
    '<div class="inbox-totals">'+esc(countText)+(filtered?' · '+localLink(url('/requests',compact({folder})),folder==='inbox'?'Ver todas las solicitudes':'Quitar filtros'):'')+'</div>'+
    (records?'<ul class="inbox-records">'+records+'</ul>':'<p class="inbox-empty">'+empty+'</p>')+
    paging({url,path:'/requests',params:compact(filters),page,total,size:30})+'</section></div>'};
}

function manageFolder(actor,row,url,path) {
  if(actor.kind==='COLLABORATOR'||actor.readOnlyCompany||row.business_state!=='ACTIVE')return '';
  const submit=(target,caption,extra='')=>form(url(path+'/folder'),actor,hidden('folder',target)+hidden('version',folderToken(row))+extra+button(caption,'secondary'));
  const moves=row.folder==='inbox'?submit('archive','Archivar'):submit('inbox','Restaurar a la bandeja');
  const remove=row.folder==='trash'?'<details><summary>Eliminar definitivamente</summary>'+
    submit('removed','Eliminar de mi bandeja',check('confirm','Quitar definitivamente esta solicitud de mi bandeja. La otra parte conserva su copia.',false,true))+'</details>':
    submit('trash','Mover a la papelera');
  return '<div class="inbox-manage" aria-label="Administrar solicitud">'+moves+remove+'</div>';
}

export function conversationPage({actor,company,url,row,thread,canWrite,notice='',error='',draft={}}) {
  const path=casePath(row.kind,row.id),next=serviceLink(row,actor,company,url),status=progress(row,actor);
  const messages=thread.rows.map(m=>'<li class="inbox-message'+(m.side===inboxSide(actor)?' mine':'')+'"><div><strong>'+esc(m.actor_name)+'</strong><span>'+
    esc(sideName(m.side,row.company_name))+'</span><time datetime="'+esc(m.sent_at)+'">'+esc(timestamp(m.sent_at))+'</time></div><p>'+esc(m.body)+'</p></li>').join('');
  const pagination=[thread.older?localLink(url(path,{page:thread.current+1}),'← Mensajes anteriores'):'',thread.current?localLink(url(path,{page:thread.current-1}),'Más recientes →'):''].join('');
  const composer=canWrite?form(url(path+'/reply'),actor,hidden('key',draft.key||uuid())+
    textarea('body','Tu respuesta','required rows="3" maxlength="4000"',draft.body||'')+
    '<div class="inbox-send">'+check('needs_reply','Espero respuesta',draft.key?draft.needs_reply==='yes':true)+button('Enviar respuesta')+'</div>','inbox-composer'):'';
  return {title:row.title,omitCourtesy:true,walletStatusBelow:true,notice,body:'<div class="case-inbox">'+localLink(url('/requests',compact({folder:row.folder})),'← Solicitudes','inbox-back')+
    '<section class="card inbox-case"><div class="inbox-meta">'+tag(row)+badge(inboxStates[row.state])+'</div><h2>'+esc(row.company_name)+'</h2>'+
    (row.summary?'<p class="inbox-brief">'+esc(row.summary)+'</p>':'')+
    (status?'<p class="inbox-turn'+(row.overdue?' overdue':'')+'">'+esc(status)+(row.waiting_for?' · Desde '+esc(timestamp(row.waiting_since)):'')+'</p>':'')+
    (row.folder==='trash'?'<p>Esta solicitud está en tu papelera.</p>':localLink(next.href,next.caption,'btn secondary'))+
    manageFolder(actor,row,url,path)+'</section>'+
    '<div id="conversation">'+card('Conversación',((error?'<p role="alert" class="notice">'+esc(error)+'</p>':'')+(messages?'<ol class="inbox-messages">'+messages+'</ol>':'<p>Aún no hay mensajes entre el negocio y Lúmina.</p>')+
    (pagination?'<nav class="actions" aria-label="Mensajes">'+pagination+'</nav>':'')+composer))+'</div></div>'};
}

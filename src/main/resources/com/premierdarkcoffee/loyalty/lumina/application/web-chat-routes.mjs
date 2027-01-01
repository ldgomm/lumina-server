import { assistantPlan,assistantQuote } from '../memberships/assistant-plan.mjs';
import { can, requireAgency } from '../access/accounts.mjs';
import { configureWeb, openWeb, webBusiness, webFilters, webInbox, webReceipt, webSite, webTurn, webWrite, widgetWhatsApp } from '../assistant/web.mjs';
import { timestamp } from '../presentation/pages/components.mjs';
import { activityVersion } from '../assistant/activity.mjs';
import {threadSpend} from '../assistant/spend-report.mjs';
import { webChatPage, webPanels, webUrl, widget } from '../presentation/pages/web-chat.mjs';
import { json, readJson, send } from '../presentation/pages/http.mjs';
import { versionedPage } from './public-assets.mjs';
import { isId, Problem, requireThat } from '../shared/domain.mjs';

export async function publicChat({db,key,platform,req,res,target,sourceAssets}) {
  const embed=target.pathname.slice('/chat/'.length);
  const tag=target.searchParams.get('whatsapp');
  const validTag=req.method==='GET'&&tag&&/^[a-zA-Z0-9_-]{43}$/.test(tag)&&target.searchParams.size===1;
  requireThat(isId(embed)&&(!target.search||validTag),'Chat no disponible.',404);
  if(req.method==='GET'){
    const model=openWeb(db,key,embed,req.headers.referer,platform,tag);
    const html=versionedPage(widget(model),sourceAssets);
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${model.origin}`);
    return send(res,200,html);
  }
  const data=await readJson(req);
  return json(res,200,await webTurn(db,key,platform,embed,data));
}

export function webChatRoutes({db,key,actor,path,method,activity,res,query,data,receiptVersion,origin,platform,render,redirect}) {
  const agency=path==='/admin/assistant/web';
  if(agency){
    requireAgency(actor);
    requireThat(method==='GET','La agencia solo puede consultar los chats.',403);
  }else requireThat(actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&can(actor,'AI'),'Abre tu propio negocio.',403);
  const company=agency?query.get('business'):actor.company_id;
  requireThat(isId(company)&&(agency||!query.has('business')),'Elige el negocio desde Lúmina IA.',403);
  const profile=webBusiness(db,company);
  const access=assistantPlan(db,company);
  const site=webSite(db,company,access);
  requireThat(actor.kind!=='COLLABORATOR'||site.enabled,'Chat web en pausa.',403);
  if(receiptVersion!==undefined){
    requireThat(query.size===1&&query.get('install')==='check','Consulta de instalación no válida.');
    requireThat(site.enabled&&receiptVersion===String(site.version),'La instalación cambió. Abre de nuevo el chat web.',409);
    const receipt=webReceipt(db,site);
    return json(res,200,{received:receipt?{id:receipt.id,at:receipt.received,date:timestamp(receipt.received*1000)}:null});
  }
  const filters=webFilters(query);
  function view(chat,error=null,setup=null){
    requireThat(!activity||!agency&&site.enabled,'Vuelve a abrir el chat web.',409);
    const inbox=db.readSnapshot(()=>{
      const view=webInbox(db,company,site,filters,chat,{check:activity?.check});
      if(view.selected)view.selected.spend=threadSpend(db,actor,company,'web',view.selected.id);
      return view;
    });
    const canReply=!agency&&can(actor,'AI','EDIT');
    let stamp;
    if(!agency&&site.enabled&&method==='GET') {
      const scope=['web',site.version,chat,canReply,filters];
      const list=[inbox.counts,inbox.rows,inbox.page];
      const detail=chat?[inbox.selected,inbox.selected.lease_until>inbox.now]:null;
      const version=activityVersion(key,actor,scope,list,detail,activity);
      if(activity?.check)return json(res,200,version.changed);
      if(activity)return json(res,200,{stamp:version.stamp,now:inbox.now,...webPanels({actor,inbox,canReply})});
      stamp=version.stamp;
    }
    const whatsapp=actor.kind==='OWNER'?widgetWhatsApp(db,key,site,platform):null;
    const plan=actor.kind==='OWNER'?access:null;
    const quote=plan&&!plan.web?assistantQuote(db,actor,'AI_WEB',plan.day):null;
    const receipt=actor.kind==='OWNER'?webReceipt(db,site):null;
    return render(webChatPage({actor,company,name:profile.name,site,setup,inbox,origin,agency,query,whatsapp,plan,quote,receipt,
      error:error?.message,draft:error&&data.action==='reply'?data.body||'':'',
      activity:stamp,canReply}),error?.status||setup?.status||200);
  }
  if(method==='POST'){
    if(['enable','pause'].includes(data.action)){
      try{configureWeb(db,actor,data,origin,platform);}
      catch(e){
        if(actor.kind!=='OWNER'||!(e instanceof Problem&&[400,409].includes(e.status)))throw e;
        // Reflect at most a hostname, never a pasted URL with auth, private paths or a query.
        const keep=data.action==='enable'&&data.version===String(site.version)&&typeof data.origin==='string'&&
          /^(?:https?:\/\/)?[a-z0-9.-]{1,250}\/?$/i.test(data.origin.trim());
        return view(null,null,{status:e.status,message:e.message,origin:keep?data.origin.trim():site.origin});
      }
      return redirect(path+'?saved=site');
    }
    if(query.has('chat'))requireThat(query.get('chat')===data.chat,'Vuelve a abrir la conversación.',409);
    try{webWrite(db,actor,data);}
    catch(e){
      if(e instanceof Problem&&[400,409].includes(e.status)&&isId(data.chat))return view(data.chat,e);
      throw e;
    }
    return redirect(webUrl({...filters,chat:data.chat,saved:'chat'})+'#mensajes');
  }
  return view(query.get('chat'));
}

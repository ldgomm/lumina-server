import { assistantPlan,assistantQuote } from '../memberships/assistant-plan.mjs';
import { can, requireAgency } from '../access/accounts.mjs';
import { configureWeb, openWeb, webBusiness, webFilters, webInbox, webSite, webTurn, webWrite, widgetWhatsApp } from '../assistant/web.mjs';
import { webChatPage, webUrl, widget } from '../presentation/pages/web-chat.mjs';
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

export function webChatRoutes({db,key,actor,path,method,query,data,origin,platform,render,redirect}) {
  const agency=path==='/admin/assistant/web';
  if(agency){
    requireAgency(actor);
    requireThat(method==='GET','La agencia solo puede consultar los chats.',403);
  }else requireThat(actor.kind==='OWNER'||actor.kind==='COLLABORATOR'&&can(actor,'AI'),'Abre tu propio negocio.',403);
  const company=agency?query.get('business'):actor.company_id;
  requireThat(isId(company)&&(agency||!query.has('business')),'Elige el negocio desde Lúmina IA.',403);
  const profile=webBusiness(db,company);
  const site=webSite(db,company);
  requireThat(actor.kind!=='COLLABORATOR'||site.enabled,'Chat web en pausa.',403);
  const filters=webFilters(query);
  function view(chat,error=null){
    const inbox=db.readSnapshot(()=>webInbox(db,company,site,filters,chat));
    const whatsapp=actor.kind==='OWNER'?widgetWhatsApp(db,key,site,platform):null;
    const plan=actor.kind==='OWNER'?assistantPlan(db,company):null;
    const quote=plan&&!plan.web&&!plan.agreement?assistantQuote(db,actor,'AI_WEB',plan.day):null;
    return render(webChatPage({actor,company,name:profile.name,site,inbox,origin,agency,query,whatsapp,plan,quote,
      error:error?.message,draft:error&&data.action==='reply'?data.body||'':'',
      canReply:!agency && can(actor,'AI','EDIT')}),error?.status||200);
  }
  if(method==='POST'){
    if(['enable','pause'].includes(data.action)){
      configureWeb(db,actor,data,origin,platform);
      return redirect(path+'?saved=site');
    }
    try{webWrite(db,actor,data);}
    catch(e){
      if(e instanceof Problem&&[400,409].includes(e.status)&&isId(data.chat))return view(data.chat,e);
      throw e;
    }
    return redirect(webUrl({...filters,chat:data.chat,saved:'chat'})+'#mensajes');
  }
  return view(query.get('chat'));
}

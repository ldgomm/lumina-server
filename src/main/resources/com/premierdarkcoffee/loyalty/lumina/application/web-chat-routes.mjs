import { can, requireAgency } from '../access/accounts.mjs';
import { configureWeb, openWeb, webBusiness, webInbox, webSite, webTurn, webWrite } from '../assistant/web.mjs';
import { webChatPage, widget } from '../presentation/pages/web-chat.mjs';
import { json, readJson, send } from '../presentation/pages/http.mjs';
import { isId, requireThat } from '../shared/domain.mjs';

export async function publicChat({db,key,platform,req,res,target}) {
  const embed=target.pathname.slice('/chat/'.length);
  requireThat(isId(embed)&&!target.search,'Chat no disponible.',404);
  if(req.method==='GET'){
    const model=openWeb(db,key,embed,req.headers.referer);
    const html=widget(model);
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${model.origin}`);
    return send(res,200,html);
  }
  const data=await readJson(req);
  return json(res,200,await webTurn(db,key,platform,embed,data));
}

export function webChatRoutes({db,actor,path,method,query,data,origin,platform,render,redirect}) {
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
  if(method==='POST'){
    if(['enable','pause'].includes(data.action)){
      configureWeb(db,actor,data,origin,platform);
      return redirect(path+'?saved=site');
    }
    webWrite(db,actor,data);
    return redirect(path+'?chat='+data.chat+'&saved=chat#mensajes');
  }
  const inbox=webInbox(db,company,query);
  return render(webChatPage({actor,company,name:profile.name,site,inbox,origin,agency,query,
    canReply:!agency && can(actor,'AI','EDIT')}));
}

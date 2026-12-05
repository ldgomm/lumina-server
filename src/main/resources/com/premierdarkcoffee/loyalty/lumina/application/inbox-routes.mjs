import { caseMessages, casePath, findCase, inboxAccess, inboxFilters, listCases, mayReply, moveCase, replyToCase } from '../production/inbox.mjs';
import { conversationPage, inboxPage } from '../presentation/pages/inbox-pages.mjs';
import { pathFor } from '../presentation/pages/components.mjs';
import { integer, isId, Problem, requireThat } from '../shared/domain.mjs';

export const caseRoute=/^\/requests\/cases\/(work|ai|order)\/([^/]+)(?:\/(reply|folder))?$/;
const notices={sent:'Respuesta enviada.',archive:'Solicitud archivada.',trash:'Solicitud movida a la papelera.',inbox:'Solicitud restaurada.',removed:'Solicitud eliminada de tu bandeja.'};

export function inboxRoutes({db,actor,company,query,method,data,match,render,redirect}) {
  requireThat(inboxAccess(actor),'Tu acceso no incluye solicitudes.',403);
  const url=pathFor(actor,company);
  const saved=query.get('saved'),notice=Object.hasOwn(notices,saved)?notices[saved]:'';
  if(!match) {
    requireThat(method==='GET','Acción no disponible.',405);
    const filters=inboxFilters(actor,query);
    const result=listCases(db,actor,company?.id,filters);
    return render(inboxPage({actor,company,url,filters,result,notice}));
  }
  const [,kind,id,action]=match;
  requireThat(isId(id),'Solicitud no encontrada.',404);
  const row=findCase(db,actor,company?.id,kind,id);
  const show=(error='',draft={},status=200)=>{
    const current=error?findCase(db,actor,company?.id,kind,id):row;
    const page=integer(query.get('page')||'0','página',{max:100000});
    return render(conversationPage({actor,company,url,row:current,thread:caseMessages(db,current,page),canWrite:mayReply(db,actor,current),notice,error,draft}),status);
  };
  if(!action){requireThat(method==='GET','Acción no disponible.',405);return show();}
  requireThat(method==='POST','Esta acción requiere un formulario.',405);
  try{
    if(action==='reply'){
      replyToCase(db,actor,company?.id,kind,id,data);
      return redirect(url(casePath(kind,id),{saved:'sent'})+'#conversation');
    }
    const folder=moveCase(db,actor,company?.id,kind,id,data);
    return redirect(url('/requests',{...(folder==='inbox'?{}:{folder:folder==='removed'?'trash':folder}),saved:folder}));
  }catch(issue){
    if(!(issue instanceof Problem)||![400,409].includes(issue.status))throw issue;
    return show(issue.message,action==='reply'?data:{},issue.status);
  }
}

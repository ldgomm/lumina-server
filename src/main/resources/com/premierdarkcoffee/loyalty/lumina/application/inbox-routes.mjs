import { caseListParams, caseMessages, casePath, findCase, inboxAccess, inboxFilters, listCases, listParams, mayReply, moveCase, replyToCase } from '../production/inbox.mjs';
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
    const result=db.readSnapshot(()=>listCases(db,actor,company?.id,filters));
    return render(inboxPage({actor,company,url,filters,result,notice}));
  }
  const [,kind,id,action]=match;
  requireThat(isId(id),'Solicitud no encontrada.',404);
  if(action) findCase(db,actor,company?.id,kind,id);
  let list=null;
  if(query.get('from')==='inbox') {
    const selection=new URLSearchParams(query);
    selection.set('page',query.get('listPage')||'0');
    list=inboxFilters(actor,selection);
  }
  const show=(error='',draft={},status=200)=>{
    const page=integer(query.get('page')||'0','página',{max:100000});
    const message=!action&&query.has('message')?integer(query.get('message'),'mensaje',{min:1,max:Number.MAX_SAFE_INTEGER}):null;
    const {row,thread,continuation}=db.readSnapshot(()=>{
      const row=findCase(db,actor,company?.id,kind,id);
      let continuation=null;
      if(!action&&saved==='sent'&&mayReply(actor,row)&&(!list||!['archive','trash'].includes(list.folder))) {
        const filters={...(list||inboxFilters(actor,new URLSearchParams())),waiting:'mine',page:0};
        const {rows,total}=listCases(db,actor,company?.id,filters);
        const current=rows.some(item=>item.id===id&&item.kind===kind);
        continuation={filters,mine:total-Number(current),next:rows.find(item=>item.id!==id||item.kind!==kind)};
      }
      return {row,thread:caseMessages(db,row,page,message),continuation};
    });
    return render(conversationPage({actor,company,url,list,row,thread,continuation,canWrite:mayReply(actor,row),notice,error,draft}),status);
  };
  if(!action){requireThat(method==='GET','Acción no disponible.',405);return show();}
  requireThat(method==='POST','Esta acción requiere un formulario.',405);
  try{
    if(action==='reply'){
      replyToCase(db,actor,company?.id,kind,id,data);
      return redirect(url(casePath(kind,id),{...caseListParams(list),saved:'sent'})+'#conversation');
    }
    const folder=moveCase(db,actor,company?.id,kind,id,data);
    const back=list?listParams(list):listParams({folder:folder==='removed'?'trash':folder});
    return redirect(url('/requests',{...back,saved:folder}));
  }catch(issue){
    if(!(issue instanceof Problem)||![400,409].includes(issue.status))throw issue;
    return show(issue.message,action==='reply'?data:{},issue.status);
  }
}

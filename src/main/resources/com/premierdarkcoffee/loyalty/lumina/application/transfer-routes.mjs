import { requireAgency, requireOwner } from '../access/accounts.mjs';
import { dateOnly, event, integer, isId, money, Problem, requireThat, text } from '../shared/domain.mjs';
import { maximumPaymentMinor } from '../billing/payment-input.mjs';
import { button, card, form, hidden, localLink } from '../presentation/pages/components.mjs';
import { reportForm, transferHistory } from '../presentation/pages/transfer-pages.mjs';

export async function transferRoutes({db,wallets,actor,company,agency,tail,method,data,query,scopes,render,redirect}) {
  if(agency)requireAgency(actor);else requireOwner(actor);
  requireThat(scopes.every(scope=>scope===company.id),'Este aviso pertenece a otra cuenta.',403);
  const base=agency?'/admin/businesses/'+company.id:'/billing',path=base+'/transfers';
  const title=agency?'Transferencias de '+company.name:'Mis transferencias';
  const request=(operation,options)=>wallets.transferRequest(actor,company,operation,options);
  const history=async(options={},status=200)=>{
    const focus=options.target || query.get('focus') || query.get('sent');
    if(focus)requireThat(isId(focus),'Aviso inválido.');
    const offset=focus?0:integer(query.get('offset')||'0','página',{max:1_000_000});
    let result={rows:[],hasMore:false};
    if(company.loyalty_tenant)result=await request('list',{offset,focus});
    return render({title,omitCourtesy:true,body:transferHistory(actor,base,result,{...options,offset,focus})},status);
  };
  if(method==='GET' && !tail)return history({sent:query.get('sent')});
  requireThat(company.loyalty_tenant,'Todavía no hay cargos en esta cuenta.',409);
  if(!agency && method==='GET' && tail==='new'){
    const quote=await request('quote',{id:query.get('invoice'),cut:query.get('cut')==='1',previous:query.get('previous')});
    const draft=quote.draft?{reference:quote.draft.reference,paidOn:quote.draft.paidOn,...(quote.walletCut?{}:{amount:(quote.draft.amountMinor/100).toFixed(2)})}:{};
    return render({title:quote.draft?'Corregir mi transferencia':'Informar una transferencia',omitCourtesy:true,body:reportForm(actor,quote,{...draft,previous:query.get('previous')})});
  }
  requireThat(method==='POST','Acción no disponible.',405);
  if(!agency && !tail){
    requireThat(isId(data.invoiceId) && isId(data.requestKey) && (!data.previous || isId(data.previous)) && ['yes','no'].includes(data.walletCut),'Vuelve a abrir el cargo.');
    const cut=data.walletCut==='yes';
    try {
      const amountMinor=money(data.amount);
      requireThat(amountMinor>0 && amountMinor<=maximumPaymentMinor,'Revisa el importe transferido.');
      const body={invoiceId:data.invoiceId,walletCut:cut,amountMinor,method:'TRANSFER',paidOn:dateOnly(data.paidOn,'la fecha de la transferencia'),reference:text(data.reference,'referencia bancaria',1,100)};
      const saved=await request('submit',{body,key:data.requestKey,previous:data.previous});
      return redirect(path+'?sent='+saved.id+'#transfer-'+saved.id);
    } catch(error) {
      if(!(error instanceof Problem) || ![400,409,422,429,502,503,504].includes(error.status))throw error;
      if(error.status>=500 || error.status===429){
        const fields=['invoiceId','walletCut','requestKey','amount','reference','paidOn','previous'].map(name=>hidden(name,data[name]||'')).join('');
        return render({title:'Comprobar el aviso',omitCourtesy:true,body:card('Falta confirmar la recepción',
          '<p role="alert">Puedes consultar tus transferencias o reenviar el mismo aviso.</p>'+localLink(path,'Ver mis transferencias','btn secondary')+
          form(path,actor,fields+button('Reenviar el mismo aviso'),'billing-form'))},error.status);
      }
      const quote=await request('quote',{id:data.invoiceId,cut,previous:data.previous});
      return render({title:'Revisa los datos de la transferencia',omitCourtesy:true,body:reportForm(actor,quote,data,error.message)},error.status);
    }
  }
  requireAgency(actor);
  const match=tail.match(/^([0-9a-f-]{36})\/(confirm|decline)$/i);
  requireThat(match && isId(match[1]),'Acción no encontrada.',404);
  const [,id,operation]=match;
  try {
    if(operation==='confirm')requireThat(data.confirm==='yes','Marca que verificaste el ingreso en tu banco.');
    const body=operation==='confirm'?{confirm:true}:{reason:text(data.reason,'motivo de la corrección',5,350)};
    const result=await request(operation,{id,body});
    const action=operation==='confirm'?'PAGO_CONFIRMADO':'CORRECCION_SOLICITADA';
    db.transaction(()=>{
      if(!db.get("SELECT seq FROM audit WHERE company_id=? AND subject='TRANSFER_REPORT' AND subject_id=? AND action=?",company.id,id,action))
        event(db,actor,company.id,'TRANSFER_REPORT',id,action);
    });
    return redirect(operation==='confirm'?base+'/payments/'+result.paymentId:path+'?focus='+id+'#transfer-'+id);
  } catch(error) {
    if(!(error instanceof Problem) || ![400,409,422,429,502,503,504].includes(error.status))throw error;
    return history({error:error.message,target:id,values:data},error.status);
  }
}

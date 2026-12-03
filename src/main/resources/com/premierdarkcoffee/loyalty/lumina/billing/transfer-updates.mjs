import { isId } from '../shared/domain.mjs';

export const newTransferUrl=(invoice,cut=false,previous)=>'/billing/transfers/new?'+new URLSearchParams({invoice,...(cut?{cut:'1'}:{}),...(previous?{previous}:{})});
export const transferUrl=(id,base='/billing')=>base+'/transfers?focus='+id+'#transfer-'+id;

// A notice covers part of the ledger until the agency verifies it. Older ledgers omit pendingMinor.
export function transferCoverage(total, pending) {
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(pending) || pending < 0 || pending > total) return null;
  return {pending, available: total - pending};
}

// Keep each update attached to the report or receipt that produced it.
export function transferUpdates(account) {
  const rows=[];
  for(const item of Array.isArray(account?.transferUpdates)?account.transferUpdates:[]) {
    if(!item || !isId(item.id) || !Number.isSafeInteger(item.amountMinor) || item.amountMinor<=0 ||
      !/^[A-Z]{3}$/.test(item.currency) || typeof item.reference!=='string' ||
      typeof item.changedAt!=='string' || !Number.isFinite(Date.parse(item.changedAt)))continue;
    let title,action,path,detail='',priority=2;
    switch(item.state) {
      case 'DECLINED':
        if(!isId(item.invoiceId) || typeof item.walletCut!=='boolean')continue;
        title='Lúmina pidió una corrección';
        detail=item.reason || '';
        action=item.laterUnlinked?'Ver revisión':'Corregir mi aviso';
        path=item.laterUnlinked?transferUrl(item.id):newTransferUrl(item.invoiceId,item.walletCut,item.id);
        priority=item.laterUnlinked?1:0;
        break;
      case 'CONFIRMED':
      case 'REVERSED':
        if(!isId(item.paymentId))continue;
        title=item.state==='REVERSED'?'Pago revertido':'Transferencia confirmada';
        detail=item.state==='REVERSED'?item.reason || 'Consulta el detalle de la reversión.':'';
        action='Ver comprobante';path='/billing/payments/'+item.paymentId;
        priority=item.state==='REVERSED'?0:2;
        break;
      case 'PENDING':
        title='Transferencia en revisión';detail='Lúmina está verificando el ingreso.';
        action='Ver mi aviso';path=transferUrl(item.id);
        break;
      default: continue;
    }
    rows.push({key:'transfers:'+item.id,kind:'transfers',title,action,path,detail,priority,state:item.state,
      amount:item.amountMinor,currency:item.currency,reference:item.reference,created_at:new Date(item.changedAt).toISOString()});
  }
  return rows.sort((a,b)=>a.priority-b.priority || b.created_at.localeCompare(a.created_at) || a.key.localeCompare(b.key));
}

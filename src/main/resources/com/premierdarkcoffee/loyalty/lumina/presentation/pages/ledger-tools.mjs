import { esc, displayAmount } from './components.mjs';
import { isBillingDate } from '../../shared/domain.mjs';
import { icon } from './icons.mjs';
import { transferCoverage } from '../../billing/transfer-updates.mjs';

// Only include alternate representations of dates already shown on each row.
export function ledgerDates(...dates){
  return 'data-dates="'+dates.filter(isBillingDate).join(' ')+'"';
}

// A filter always describes the rows on this page. Pagination is owned by the server.
export function ledgerTools(label,placeholder,options,states,paged=false) {
  if(states.length<2)return '';
  const groups=Object.entries(options).map(([key,name])=>[key,name,states.filter(s=>s===key).length]).filter(([, ,n])=>n);
  const parts=groups.length>1?[['all','Todo',states.length],...groups]:[];
  return `<div class="pay-tools" data-ledger-tools hidden>
    <label class="pay-search">${icon('search')}<input type="search" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="120" enterkeyhint="search" aria-label="${esc(label)}" aria-description="Combina varias palabras, fechas o importes de esta página" placeholder="${esc(placeholder)}"></label>
    ${parts.length?`<div class="pay-segments" role="group" aria-label="Filtrar por estado">${parts.map(([key,name,n])=>
      `<button type="button" data-filter="${key}" aria-pressed="${key==='all'}">${name} <span>${n}</span></button>`).join('')}</div>`:''}
    <div class="pay-result"><small role="status" aria-live="polite" aria-atomic="true" data-match>${paged?'Busca y filtra en esta página.':''}</small>
      <button type="button" data-clear hidden>Mostrar todo</button></div>
  </div>`;
}

export function chargeKind(row) {
  if(row.status==='VOID'||row.remainingMinor<=0)return 'closed';
  if(transferCoverage(row.remainingMinor,row.pendingMinor)?.available===0)return 'review';
  return row.status==='OVERDUE'?'late':'due';
}

// Only add a breakdown when all three portions reconcile to the original invoice.
export function chargeMeter(row,currency){
  const {amountMinor:total,paidMinor:paid,remainingMinor:left,pendingMinor:pending}=row;
  const coverage=transferCoverage(left,pending);
  if(!coverage||!left||row.status==='VOID'||(!paid&&!pending)||
    !Number.isSafeInteger(total)||!Number.isSafeInteger(paid)||paid<0||paid+left!==total)return '';
  const lines=[['ok','Pagado',paid],['wait','Transferencias en revisión',pending],['due','Por informar',coverage.available]];
  let start=0;
  const segments=lines.map(([key,,n])=>{
    const x=start;start+=n;
    return n?`<rect class="part-${key}" x="${x}" width="${n}" height="1"/>`:'';
  }).join('');
  return `<div class="pay-meter"><svg viewBox="0 0 ${total} 1" preserveAspectRatio="none" aria-hidden="true">${segments}</svg>
    <dl>${lines.filter(([, ,n])=>n).map(([key,name,n])=>`<div><dt><i class="part-${key}"></i>${name}</dt><dd>${esc(displayAmount(n,currency))}</dd></div>`).join('')}</dl>
  </div>`;
}

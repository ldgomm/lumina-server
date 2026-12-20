import { financeServices,financeViews } from '../../billing/agency-finance.mjs';
import { readableDay } from '../../memberships/rates.mjs';
import { esc } from './components.mjs';
import { icon } from './icons.mjs';

const months=['Todo el año','Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const options=(list,current)=>Object.entries(list).map(([key,label])=>`<option value="${esc(key)}"${String(current)===key?' selected':''}>${esc(label)}</option>`).join('');
export function financePage(report){
  const {year,month,currency,q,client,total,view,rows,codes,page,missing,cuts,today}=report;
  const format=new Intl.NumberFormat('es-EC',{style:'currency',currency,minimumFractionDigits:2,maximumFractionDigits:2});
  const money=amount=>esc(format.format(amount/100));
  function url(extra={},csv=false){
    const query=new URLSearchParams();
    for(const [k,v] of Object.entries({year,month,q,currency,client,view,...extra}))if(v)query.set(k,v);
    return '/finance'+(csv?'.csv':'')+'?'+esc(query.toString());
  }
  // A forecast can exist without a ledger. Only actual ledgers establish a verified zero.
  const verified=rows.filter(row=>row.hasLedger).length;
  const unknown=missing.length>0&&!verified;
  const reported=amount=>unknown?'Sin verificar':money(amount);
  const unverified=new Set(missing.map(row=>row.id));
  const peak=Math.max(...total.months,1);
  const activity=total.months.map((value,i)=>{
    const name=months[i+1],current=month===i+1;
    const hint=name+' · '+(unknown?'Sin verificar':format.format(value/100)+(missing.length?' verificados':''));
    const height=value?Math.max(4,Math.round(120*value/peak)):0;
    const bar=unknown?'':`<svg width="24" height="120" viewBox="0 0 24 120" preserveAspectRatio="none" aria-hidden="true"><rect width="24" height="120" rx="6" class="fn-track"/>
      <rect width="24" y="${120-height}" height="${height}" rx="6" class="fn-value"/></svg>`;
    return `<a href="${url({month:current?0:i+1})}#monthly-charges" aria-label="${esc(hint)}${current?' · Ver año completo':''}" title="${esc(hint)}"${current?' aria-current="true"':''}>
      ${bar}<span>${name.slice(0,3)}</span></a>`;
  }).join('');
  const comparison=!verified?'':`<details class="fn-amounts"><summary>${missing.length?'Comparar cobros verificados':'Comparar importes por mes'}</summary>
    <dl>${total.months.map((value,i)=>`<div${month===i+1?' class="selected"':''}><dt>${months[i+1]}</dt><dd>${money(value)}</dd></div>`).join('')}</dl></details>`;
  const filters=`<form action="/finance" method="get" class="fn-filters">
    ${client?`<input type="hidden" name="client" value="${client}">`:''}
    <label>Negocio<input type="search" name="q" placeholder="Buscar por nombre" maxlength="100" value="${esc(q)}"></label>
    <label>Año<input type="number" name="year" required min="2000" max="${today.slice(0,4)}" value="${year}"></label>
    <label>Período<select name="month">${options(months,month)}</select></label>
    <label>Estado de cobro<select name="view">${options(financeViews,view)}</select></label>
    ${codes.length>1||codes.length&&!codes.includes(currency)?`<label>Moneda<select name="currency">${options(Object.fromEntries([...new Set([...codes,currency])].map(id=>[id,id])),currency)}</select></label>`:''}
    <button type="submit">Aplicar</button><a href="/finance">Limpiar</a></form>`;
  const accounts=rows.slice(page*20,page*20+20).map(r=>{
    const base='/admin/businesses/'+r.id;
    return `<article class="fn-row">
      <div><a href="${url({client:r.id,view:'all',q:''})}">${esc(r.name)}</a>
        <small>${r.due?'Primer vencimiento · '+readableDay(r.due):r.hasLedger?'Sin saldo':unverified.has(r.id)?'Cobros sin verificar':'Próximo corte'}</small></div>
      <div><small>Cobrado</small><b>${r.hasLedger?money(r.paid):'—'}</b></div>
      <div><small>Por cobrar</small><b>${r.hasLedger?money(r.balance):'—'}</b></div>
      <div>${r.overdue?`<span class="fn-late">${money(r.overdue)} vencidos</span>`:''}
        ${r.pending?`<a href="${base}/transfers">${money(r.pending)} en revisión</a>`:''}</div>
      <a href="${base}?view=payments" aria-label="Historial de ${esc(r.name)}">Historial ${icon('arrow')}</a></article>`;
  }).join('');
  const serviceTotals=Object.entries(total.services).sort((a,b)=>b[1]-a[1]);
  const split=serviceTotals.map(([key,value])=>`<div class="fn-split"><span>${financeServices[key]}</span><b>${money(value)}</b>
    <progress aria-label="Proporción de ${financeServices[key]}" max="${total.paid}" value="${value}"></progress></div>`).join('');
  const margin=serviceTotals.length?`<details class="fn-calc" data-margin hidden><summary>Estimar margen por servicio</summary>
    <p>Indica los costos del período. El cálculo queda en esta pantalla y se borra al salir.</p>
    ${serviceTotals.map(([key,value])=>`<label>Costos de ${financeServices[key]} (${currency})<input data-cost="${value}" inputmode="decimal" maxlength="15" placeholder="0,00" autocomplete="off"><output></output></label>`).join('')}
    <button type="button" class="secondary" data-reset-cost>Borrar costos</button></details>`:'';
  return `<div class="fn" data-finance="${currency}">
    ${filters}
    ${client?`<div class="fn-head"><b>${esc(rows[0]?.name||missing[0]?.name||'Negocio seleccionado')}</b><a href="${url({client:'',q:'',view:'all'})}">Todos los negocios</a></div>`:''}
    ${missing.length?`<aside role="status" id="monthly-charges" tabindex="-1" class="fn-missing"><b>Informe parcial · ${missing.length} sin verificar</b><p>Faltan los cobros de ${esc(missing.slice(0,4).map(c=>c.name).join(', '))}${missing.length>4?' y otros':''}. Podrás exportar al completar la consulta.</p><a href="${url()}">Volver a consultar</a></aside>`:''}
    <div class="fn-grid">
      <section class="fn-pane fn-trend"${missing.length?'':' id="monthly-charges" tabindex="-1"'}><div class="fn-head"><span>${unknown?'Cobros':missing.length?'Cobros verificados':'Cobrado'} · ${months[month]} ${year}</span><b>${currency}</b></div>
        <strong>${reported(total.paid)}</strong>
        <p>${unknown?'Elige un mes o vuelve a consultar los cobros.':month?(missing.length?'Verificado en ':'Total de ')+year+' · '+money(total.annual):missing.length?'Solo se incluyen los cobros que se pudieron verificar.':'Pagos confirmados por mes'}</p>
        <nav class="fn-chart" aria-label="Cobros por mes de ${year}"${unknown?' data-unverified':''}>${activity}</nav>
        ${comparison}
        <div class="fn-head"><a href="${url({month:0})}#monthly-charges">Ver año completo</a>${!missing.length&&rows.length?`<a class="fn-download" href="${url({},true)}" download>Exportar CSV ${icon('arrow')}</a>`:''}</div>
      </section>
      <section class="fn-pane"><h2>Saldo por cobrar</h2><p>Saldo abierto al ${readableDay(today)}${missing.length&&!unknown?' · Parcial':''}</p>
        <strong>${reported(total.balance)}</strong>
        <div class="fn-list">
        <a href="${url({view:'overdue'})}"><span>Vencido</span><b>${reported(total.overdue)}</b></a>
        <a href="${url({view:'pending'})}"><span>En revisión</span><b>${reported(total.pending)}</b></a></div>
        <p>El saldo incluye las transferencias en revisión hasta que se confirmen.</p>
      </section>
    </div>
    <section class="fn-pane"><div class="fn-head"><h2>Negocios · ${rows.length}</h2><a href="/businesses/wallet-collections">Cobros de Wallet ${icon('arrow')}</a></div>
      ${accounts||(unknown?'<p>No hay cobros verificados para mostrar.</p>':'<p>No hay registros para estos filtros.</p>')}
      ${rows.length>20?`<div class="fn-head">${page?`<a href="${url({page:page-1})}">Anterior</a>`:''}<span>Página ${page+1} de ${Math.ceil(rows.length/20)}</span>${(page+1)*20<rows.length?`<a href="${url({page:page+1})}">Siguiente</a>`:''}</div>`:''}
    </section>
    <div class="fn-grid">
      <section class="fn-pane"><h2>${missing.length&&!unknown?'Cobros verificados por servicio':'Cobros por servicio'}</h2><p>${months[month]} ${year} · ${currency}</p>
        ${split||(unknown?'<p>Pendiente de verificación.</p>':'<p>Sin cobros confirmados en este período.</p>')}${margin}</section>
      <section class="fn-pane"><h2>Próximos cortes</h2><p>Web y Google Maps · Período en curso</p>
        ${currency==='USD'?`<strong>${money(total.forecast)}</strong>
        <p>Proyección según los días contratados. Estos importes aún no cuentan como ingresos.</p>`:'<p>Los contratos directos se proyectan en USD.</p>'}
        ${cuts.length?`<details><summary>Ver fechas y negocios (${cuts.length})</summary><div class="fn-list">${cuts.map(c=>`<a href="/admin/businesses/${c.id}"><span>${esc(c.name)}<small>${financeServices[c.area]} · ${readableDay(c.due)}</small></span><b>${money(c.amount)}</b></a>`).join('')}</div></details>`:''}
        <a class="fn-wallet" href="/businesses/wallet-outlook">Previsión de Wallet ${icon('arrow')}</a></section>
    </div>
    <p>Los cobros se agrupan por fecha de pago. Se excluyen anulaciones y reversiones. Los saldos y los próximos cortes reflejan la situación actual.</p>
  </div>`;
}

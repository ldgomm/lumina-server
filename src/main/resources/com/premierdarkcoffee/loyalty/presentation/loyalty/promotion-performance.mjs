const kinds = {STAMPS:'Sellos',POINTS:'Puntos',CASHBACK:'Saldo promocional'};
const metrics = {paid:'Ventas',repeat:'Repetición',absent:'Sin volver',claims:'Canjes',cost:'Costo promocional',value:'Valor para el cliente',margin:'Contribución'};
const number = new Intl.NumberFormat('es-EC',{maximumFractionDigits:0});
const count = n => number.format(n);
const percent = (a,b) => b ? (100*a/b).toLocaleString('es-EC',{maximumFractionDigits:1})+' %' : 'Sin compradores';
const date = s => new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(s+'T12:00Z'));
const decimal = v => v == null ? '' : (BigInt(v)<0n?'-':'')+(String(v).replace(/^-/,'').padStart(3,'0').slice(0,-2))+'.'+String(v).replace(/^-/,'').padStart(2,'0').slice(-2);
function moneyFormatter(currency) {
    const symbol = currency==='USD' ? '$' : currency+' ';
    return v => {
        if (v == null) return 'Pendiente';
        const raw = BigInt(v), abs = raw<0n ? -raw : raw;
        return (raw<0n?'−':'')+symbol+count(abs/100n)+','+String(abs%100n).padStart(2,'0');
    };
}

function csv(data,{grouped,sort}) {
    const text = value => {
        let s = String(value??'');
        if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s="'"+s;
        return '"'+s.replaceAll('"','""')+'"';
    };
    const columns = ['Desde','Hasta','Sucursal','Moneda','Tipo','Promoción','Estado','Comprobantes','Compartidos',
        'Ventas asignadas','Ventas del período previo','Compradores','Repiten otro día','Sin volver',
        'Canjes','Descuentos aplicados','Costo estimado de premios conocidos','Canjes sin costo informado',
        'Costo promocional','Valor para el cliente','Canjes sin precio informado','Margen previo (%)','Contribución estimada','Acumulado','Canjeado'];
    const branch = data.branches.find(b=>b.id===data.branchId)?.name || 'Todas';
    const records = ranking(data,grouped,sort).map(({r})=>[
        data.fromDate,data.throughDate,text(branch),data.currency,text(kinds[r.kind]),text(r.name),
        text(({ACTIVE:'Activa',PAUSED:'Pausada',REMOVED:'Eliminada'})[r.state]),r.tickets,r.shared,
        decimal(r.paidMinor),decimal(r.previousPaidMinor),r.buyers,r.repeatBuyers,r.absent,r.claims,decimal(r.discountMinor),
        decimal(r.knownCostMinor),r.missingCosts,decimal(r.incentiveMinor),decimal(r.benefitMinor),r.missingPrices,
        decimal(data.settings.marginBps),decimal(r.contributionMinor),r.kind==='CASHBACK'?decimal(r.earned):r.earned,
        r.kind==='CASHBACK'?decimal(r.spent):r.spent
    ]);
    const body = '\uFEFF'+[columns,...records].map(row=>row.join(',')).join('\r\n')+'\r\n';
    // Initiate the download in the same-origin application window for embedded WebKit reports.
    const host=window.frameElement?.ownerDocument.defaultView||window;
    const url = host.URL.createObjectURL(new host.Blob([body],{type:'text/csv;charset=utf-8'}));
    const link=host.document.createElement('a');
    link.href=url;
    link.download='lumina-'+(grouped?'tipos':'promociones')+'-'+data.fromDate+'-'+data.throughDate+'.csv';
    host.document.body.append(link);
    try {link.click();} finally {link.remove();host.setTimeout(()=>host.URL.revokeObjectURL(url),30000);}
}

function metric(row, key) {
    if (key==='repeat') return row.buyers ? BigInt(Math.round(10000*row.repeatBuyers/row.buyers)) : null;
    const value=({paid:row.paidMinor,absent:row.absent,claims:row.claims,cost:row.incentiveMinor,value:row.benefitMinor,margin:row.contributionMinor})[key];
    return value == null ? null : BigInt(value);
}

function ranking(data,grouped,sort) {
    const rows=grouped?data.byKind:data.programs;
    return rows.map(r=>({r,score:metric(r,sort)})).sort((a,b)=>{
        if(a.score===b.score)return (a.r.name||kinds[a.r.kind]).localeCompare(b.r.name||kinds[b.r.kind],'es');
        if(a.score===null)return 1;
        if(b.score===null)return -1;
        return a.score>b.score?-1:1;
    });
}

function compare(panel,data,options) {
    const {grouped,sort,esc,money}=options;
    const list=panel.querySelector('#promotionRows');
    const open=new Set([...list.querySelectorAll('.promo-line[open]')].map(el=>el.dataset.id));
    const ordered=ranking(data,grouped,sort);
    const biggest=ordered.reduce((v,{score:n})=>n===null?v:n>v?n:-n>v?-n:v,1n);
    const pair=(label,value)=>`<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
    const display=(r,score)=>sort==='repeat'?percent(r.repeatBuyers,r.buyers):['claims','absent'].includes(sort)?count(score):money(score);
    list.innerHTML=ordered.map(({r,score})=>{
        const name=grouped?kinds[r.kind]:r.name;
        const units=v=>r.kind==='CASHBACK'?money(v):count(BigInt(v))+(r.kind==='POINTS'?' puntos':' sellos');
        const label=!grouped?[kinds[r.kind],({PAUSED:'Pausada',REMOVED:'Eliminada'})[r.state]].filter(Boolean).join(' · '):'';
        const width=score===null?0:Number((score<0n?-score:score)*1000n/biggest);
        const hint=sort==='paid'||sort==='claims'?count(r.tickets)+(r.tickets===1?' comprobante':' comprobantes'):
            sort==='repeat'?count(r.repeatBuyers)+' de '+count(r.buyers)+(r.buyers===1?' comprador':' compradores'):
            sort==='absent'?'De '+count(r.previousBuyers)+(r.previousBuyers===1?' comprador previo':' compradores previos'):
            sort==='value'&&r.missingPrices?count(r.missingPrices)+' sin precio indicado':
            sort==='cost'&&r.missingCosts?count(r.missingCosts)+' sin costo indicado':count(r.claims)+(r.claims===1?' canje':' canjes');
        const amount=display(r,score);
        const delta=BigInt(r.paidMinor)-BigInt(r.previousPaidMinor);
        return `<details class="promo-line" data-id="${esc(r.id)}" ${open.has(r.id)?'open':''}>
            <summary><span class="promo-name"><b>${esc(name)}</b>${label?'<small>'+esc(label)+'</small>':''}</span>
              <span class="promo-compare ${score!==null && score<0n?'negative':''}"><progress max="1000" value="${width}" aria-hidden="true"></progress>
              <span><b>${esc(amount)}</b><small>${esc(hint)}</small></span></span></summary>
            <dl class="promo-facts">
                ${pair('Ventas asignadas',money(r.paidMinor))}${pair('Período anterior',money(r.previousPaidMinor))}
                ${pair('Cambio en ventas',(delta>0n?'+':'')+money(delta))}${pair('Comprobantes',count(r.tickets))}${pair('Compras compartidas',count(r.shared))}
                ${pair('Compradores',count(r.buyers))}${pair('Repiten otro día',count(r.repeatBuyers)+' · '+percent(r.repeatBuyers,r.buyers))}
                ${pair('Sin volver al negocio',count(r.absent)+' de '+count(r.previousBuyers))}${pair('Canjes confirmados',count(r.claims))}
                ${pair('Descuentos aplicados',money(r.discountMinor))}${pair('Costo estimado de premios',r.missingCosts?'Pendiente':money(r.knownCostMinor))}
                ${pair('Valor para el cliente',money(r.benefitMinor))}${pair('Contribución estimada',money(r.contributionMinor))}
                ${pair('Acumulado',units(r.earned))}${pair('Canjeado',units(r.spent))}
            </dl>
            ${absences(r,esc)}
            ${r.missingCosts||r.missingPrices?'<p class="small">Faltan valores de premios. Completa las estimaciones para ver los importes pendientes.</p>':''}
        </details>`;
    }).join('')||'<p class="promo-empty">Cuando registres una promoción, podrás ver aquí sus resultados.</p>';
    list.setAttribute('aria-label','Comparación por '+(grouped?'tipo':'promoción')+' · '+metrics[sort]);
}

function absences(row,esc) {
    if (!row.absent) return '';
    const label=row.absent===1?'1 cliente sin volver':count(row.absent)+' clientes sin volver';
    return `<details class="promo-absent" data-absence="${esc(row.id)}">
        <summary>${label} · Ver lista privada</summary>
        <p>Compraron con esta selección en el período anterior y no registraron otro pago en el negocio durante el período consultado. La última compra considera todas las sucursales.</p>
        <div class="promo-people" aria-live="polite"></div>
    </details>`;
}

const watchedDocuments=new WeakSet();
function protectPrivateLists(doc) {
    if(watchedDocuments.has(doc)) return;
    watchedDocuments.add(doc);
    const hide=()=>{
        for (const box of doc.querySelectorAll('details.promo-absent')) {
            box.open=false;
            box.querySelector('.promo-people')?.replaceChildren();
        }
    };
    doc.addEventListener('visibilitychange',()=>{if(doc.hidden)hide();});
    doc.defaultView?.addEventListener('pagehide',hide);
}

function bindAbsences(panel,data,{esc,active,request}) {
    for (const box of panel.querySelectorAll('details[data-absence]')) {
        if (box.ontoggle) continue;
        const content=box.querySelector('.promo-people');
        let page=0;
        const clear=()=>{page++;content.replaceChildren();};
        const parent=box.closest('.promo-line');
        if (parent) parent.ontoggle=()=>{if (!parent.open) {box.open=false;clear();}};
        const load=async offset=>{
            const current=++page;
            const visible=()=>active() && box.isConnected && box.open && current===page && (!parent || parent.open);
            if (!visible()) return;
            const params=new URLSearchParams({group:box.dataset.absence,offset:String(offset),
                fromDate:data.fromDate,throughDate:data.throughDate});
            if(data.branchId) params.set('branchId',data.branchId);
            content.innerHTML='<p role="status">Consultando clientes…</p>';
            try {
                const result=await request('/api/staff/promotion-absences?'+params);
                if(!visible()) return;
                const end=offset+result.items.length;
                const note=result.items.length?count(offset+1)+'–'+count(end)+' de '+count(result.total):
                    offset?'La lista se actualizó. Vuelve a la página anterior.':'Ya no hay clientes en este grupo.';
                content.innerHTML=`<ul>${result.items.map(person=>`<li>
                    <div><b>${esc(person.name)}</b><small>Tarjeta ···· ${esc(person.suffix)}</small></div>
                    <span>Última compra · ${esc(date(person.lastVisit))}</span>
                </li>`).join('')}</ul>
                <div class="promo-actions"><span tabindex="-1">${esc(note)}</span>
                    ${offset?'<button type="button" class="quiet" data-prev>Anterior</button>':''}
                    ${result.hasMore?'<button type="button" class="quiet" data-next>Siguiente</button>':''}
                    <button type="button" class="quiet" data-close-people>Ocultar nombres</button>
                </div>`;
                const prev=content.querySelector('[data-prev]'),next=content.querySelector('[data-next]');
                if(prev) prev.onclick=()=>load(Math.max(0,offset-20));
                if(next) next.onclick=()=>load(end);
                content.querySelector('[data-close-people]').onclick=()=>{
                    box.open=false;clear();box.querySelector('summary').focus();
                };
                if(offset) content.querySelector('[tabindex]').focus();
            } catch {
                if(!visible()) return;
                content.innerHTML='<p role="alert">No se pudo leer la lista privada.</p><button type="button" class="quiet">Reintentar</button>';
                content.querySelector('button').onclick=()=>load(offset);
            }
        };
        box.ontoggle=()=>box.open?load(0):clear();
    }
}

function hundredths(input,maximum) {
    const value=input.value.trim();
    input.setCustomValidity('');
    if (!value) return null;
    if (/^\d{1,8}(?:[.,]\d{1,2})?$/.test(value)) {
        const [whole,part='']=value.split(/[.,]/);
        const parsed=Number(whole)*100+Number(part.padEnd(2,'0'));
        if(parsed<=maximum) return parsed;
    }
    input.setCustomValidity(maximum===10000?'Escribe un porcentaje de 0 a 100 con hasta dos decimales.':
        'Escribe de 0 a 10 millones con hasta dos decimales y sin separador de miles.');
    return undefined;
}

function estimates(panel,data,{esc,money,request,active,reload}) {
    const here=sel=>panel.querySelector(sel);
    const button=here('#promotionEdit');
    const host=here('#promotionEditor');
    const period=panel.parentElement.querySelector('#reportDays');
    const {settings,summary}=data;
    const controls=[here('#promotionBranch'),here('#promotionDates'),here('#promotionReset'),here('#promotionExport'),panel.parentElement.querySelector('#openOperationsReport'),period].filter(Boolean);
    const lock=on=>{
        button.hidden=on;
        button.setAttribute('aria-expanded',String(on));
        for(const input of controls) input.disabled=on;
    };
    const program=new Map(data.programs.map(r=>[r.id,r.name]));
    const field=(title,key,value)=>`<label>${esc(title)}<input autocomplete="off" type="text" inputmode="decimal" maxlength="11"
        data-field="${key}" placeholder="Sin definir" value="${decimal(value).replace('.',',')}"></label>`;
    button.onclick=()=>{
        if(!active()||host.childElementCount) return;
        lock(true);
        host.innerHTML=`<form id="promotionCosts" autocomplete="off">
            <h4>Estimaciones del negocio</h4>
            <p>Solo tú puedes ver y editar estos importes. Se aplican a todas las sucursales y a los informes de cualquier fecha. Los saldos y las ventas se conservan.</p>
            <div class="promo-input-row">${field('Margen antes de promociones (%)','margin',settings.marginBps)}
               <p>De cada 100 en ventas antes de descuentos, ¿cuánto queda al descontar el costo habitual de lo vendido?</p></div>
            ${settings.rewards.length?`<p>Indica el costo de entregar una unidad y su precio habitual en ${esc(data.currency)}. Deja en blanco lo que desconozcas. Escribe 0 solo si el valor es cero.</p>`:''}
            <div class="promo-rewards">${settings.rewards.map(r=>`<div class="promo-input-row" data-reward="${esc(r.rewardId)}">
                <div><b>${esc(r.name)}</b><small>${esc(program.get(r.programId))} · ${count(r.quantity)} ${r.quantity===1?'entrega':'entregas'}</small></div>
                ${field('Costo por unidad','cost',r.unitCostMinor)}${field('Precio habitual','price',r.retailMinor)}
            </div>`).join('')}</div>
            <p>Los descuentos aplicados en caja ya se incluyen automáticamente. El precio habitual solo sirve para calcular el valor que recibió el cliente.</p>
            <output id="promotionPreview" aria-live="polite"></output>
            <p id="promotionError" role="alert" hidden></p>
            <div class="promo-actions"><button id="savePromotionCosts" type="submit">Guardar estimaciones</button>
                <button type="button" class="quiet" id="cancelPromotionCosts">Cancelar</button>
                <button type="button" class="quiet" id="reloadPromotionCosts" hidden>Descartar y recargar</button></div>
        </form>`;
        const form=host.firstElementChild;
        const fields=[...form.querySelectorAll('input')];
        fields.forEach((field,i)=>{field.name='estimate'+i;});
        const admin=window.LoyaltyAdministration;
        admin?.track?.(form,active);
        const done=()=>{
            admin?.clearDraft?.(form);
            host.replaceChildren();
            lock(false);
        };
        const rows=[...form.querySelectorAll('[data-reward]')];
        const submit=here('#savePromotionCosts'),cancel=here('#cancelPromotionCosts'),reset=here('#reloadPromotionCosts');
        const error=here('#promotionError'),preview=here('#promotionPreview');
        let sending=false,retry=null;
        function draft() {
            const marginBps=hundredths(fields[0],10000);
            const rewards=[];
            let cost=BigInt(summary.discountMinor),missing=false,delivered=0;
            rows.forEach((row,i)=>{
                const current=settings.rewards[i];
                const unitCostMinor=hundredths(row.querySelector('[data-field=cost]'),1000000000);
                const retailMinor=hundredths(row.querySelector('[data-field=price]'),1000000000);
                if(current.quantity) {
                    delivered+=current.quantity;
                    if(unitCostMinor==null) missing=true;
                    else cost+=BigInt(unitCostMinor)*BigInt(current.quantity);
                }
                if(current.unitCostMinor!==unitCostMinor || current.retailMinor!==retailMinor)
                    rewards.push({rewardId:current.rewardId,unitCostMinor,retailMinor});
            });
            missing ||= delivered!==summary.standalone;
            const gross=BigInt(summary.paidMinor)+BigInt(summary.discountMinor);
            const result=missing||marginBps==null ? null : (gross*BigInt(marginBps)+5000n)/10000n-cost;
            preview.textContent=fields.some(el=>!el.validity.valid)?'Revisa los importes para ver el cálculo.':
                'Para este período · Costo promocional '+money(missing?null:cost)+' · Contribución estimada '+money(result);
            return {expectedRevision:settings.revision,marginBps,rewards};
        }
        const warn=message=>{error.textContent=message;error.hidden=false;};
        form.oninput=()=>{error.hidden=true;draft();};
        draft();
        fields[0].focus();
        cancel.onclick=()=>{
            if(sending) return;
            if (admin?.track && window.loyaltyAdminLeave) window.loyaltyAdminLeave(()=>{done();button.focus();});
            else {done();button.focus();}
        };
        reset.onclick=()=>{if(!sending){done();reload();}};
        form.onsubmit=async event=>{
            event.preventDefault();
            if(sending || !active() || submit.disabled) return;
            const body=draft();
            if(!form.reportValidity()) return;
            if(body.rewards.length>250) return warn('Puedes actualizar hasta 250 premios por vez.');
            if(!body.rewards.length && body.marginBps===settings.marginBps) return warn('Aún no hay cambios para guardar.');
            const json=JSON.stringify(body);
            if(retry?.json!==json) retry={json,key:crypto.randomUUID()};
            sending=true;
            form.setAttribute('aria-busy','true');
            submit.disabled=true;cancel.disabled=true;
            for(const field of fields) field.disabled=true;
            submit.textContent='Guardando…';error.hidden=true;
            try {
                await request('/api/staff/promotion-estimates',body,'PUT',retry.key);
                if(active()){done();reload('Estimaciones guardadas.');}
            } catch(issue) {
                if(!active()) return;
                form.removeAttribute('aria-busy');
                sending=false;cancel.disabled=false;
                const conflict=issue.code==='ESTIMATES_CHANGED'||issue.status===409;
                submit.disabled=conflict;
                reset.hidden=!(conflict||issue.unconfirmed);
                for(const field of fields) field.disabled=conflict;
                submit.textContent=issue.unconfirmed?'Reintentar guardado':'Guardar estimaciones';
                warn(conflict?'Otra sesión cambió las estimaciones. Revisa tu borrador antes de descartarlo y recargar.':
                    issue.unconfirmed?'No pudimos confirmar el guardado. Reintenta con los mismos valores o recarga para comprobarlos.':issue.message);
            }
        };
    };
}

function report(data,{esc,money,grouped,sort},custom,success) {
    const r=data.summary;
    const tile=(label,amount,hint,id)=>`<div><dt>${label}</dt><dd id="${id}">${esc(amount)}</dd><small>${esc(hint)}</small></div>`;
    const dates=(start,end)=>start===end?date(end):date(start)+' – '+date(end);
    const previous=dates(data.previousFromDate,data.previousThroughDate);
    const difference=BigInt(r.paidMinor)-BigInt(r.previousPaidMinor);
    const unassigned=BigInt(data.sales.paidMinor)-BigInt(r.paidMinor);
    const countText=(n,singular,plural)=>count(n)+' '+(n===1?singular:plural);
    const summary=`<dl class="promo-overview">
        ${tile('Ventas con promoción',money(r.paidMinor),(difference>0n?'+':'')+money(difference)+' frente al período anterior','promotionPaid')}
        ${tile('Repiten otro día',percent(r.repeatBuyers,r.buyers),count(r.repeatBuyers)+' de '+countText(r.buyers,'comprador','compradores'),'promotionRepeat')}
        ${tile('Costo promocional',money(r.incentiveMinor),r.missingCosts?countText(r.missingCosts,'canje sin costo indicado','canjes sin costo indicado'):countText(r.claims,'canje confirmado','canjes confirmados'),'promotionCost')}
        ${tile('Contribución estimada',money(r.contributionMinor),data.settings.marginBps==null?'Falta indicar tu margen':r.missingCosts?'Falta el costo de premios':'Con margen previo de '+decimal(data.settings.marginBps).replace('.',',')+' %','promotionContribution')}
    </dl>`;
    return `<div class="promo-title">
        <div><span class="eyebrow">Fidelización · ${esc(data.currency)}</span><h3>Resultados de las promociones</h3>
            <p>${esc(dates(data.fromDate,data.throughDate))} · ${esc(data.timezone)}</p></div>
        <label>Sucursal<select id="promotionBranch">
            <option value="">Todas las sucursales</option>
            ${data.branches.map(b=>`<option value="${esc(b.id)}" ${b.id===data.branchId?'selected':''}>${esc(b.name)}</option>`).join('')}
        </select></label>
    </div>
    <details class="promo-dates" ${custom?'open':''}><summary>${custom?'Fechas personalizadas':'Elegir otras fechas para esta comparación'}</summary>
        <form id="promotionPeriod">
            <fieldset id="promotionDates"><label>Desde<input type="date" name="fromDate" required value="${esc(data.fromDate)}"></label>
                <label>Hasta<input type="date" name="throughDate" required value="${esc(data.throughDate)}"></label>
                <button type="submit" class="quiet">Aplicar fechas</button></fieldset>
            <button type="button" class="quiet" id="promotionReset" ${custom?'':'hidden'}>Usar período del informe</button>
        </form>
        <p class="small" id="promotionPeriodHint">Hasta 366 días completos o hasta hoy a la hora de consulta.</p>
    </details>
    ${success?`<p role="status" class="promo-success">${esc(success)}</p>`:''}
    ${summary}
    <div class="promo-actions">
        <button type="button" id="promotionEdit" class="quiet" aria-expanded="false" aria-controls="promotionEditor">${data.settings.revision?'Editar':'Definir'} costos y margen</button>
        <button type="button" id="promotionExport" class="quiet">Descargar comparación CSV</button>
    </div>
    <div id="promotionEditor"></div>
    ${absences(r,esc)}
    <div class="promo-toolbar">
        <div class="promo-toggle" role="group" aria-label="Agrupar resultados">
            <button type="button" class="quiet" data-group="program" aria-pressed="${!grouped}">Por promoción</button>
            <button type="button" class="quiet" data-group="kind" aria-pressed="${grouped}">Por tipo</button>
        </div>
        <label>Ordenar por<select id="promotionSort">${Object.entries(metrics).map(([k,label])=>`<option value="${k}" ${k===sort?'selected':''}>${label}</option>`).join('')}</select></label>
    </div>
    <div id="promotionRows" role="region" aria-live="polite"></div>
    <details class="promo-guide"><summary>¿Cómo se calculan estos resultados?</summary>
        <dl class="promo-facts">
            ${tile('Ventas totales',money(data.sales.paidMinor),countText(data.sales.tickets,'comprobante','comprobantes'),'promotionGross')}
            ${tile('Sin promoción',money(unassigned),countText(data.sales.tickets-r.tickets,'comprobante','comprobantes'),'promotionOutside')}
            ${tile('Compras compartidas',count(r.shared),'Con dos o más promociones','promotionShared')}
            ${tile('Sin volver',count(r.absent),'De '+countText(r.previousBuyers,'comprador previo','compradores previos'),'promotionAbsent')}
            ${tile('Descuentos en caja',money(r.discountMinor),'Aplicados al pagar','promotionDiscount')}
            ${tile('Valor para el cliente',money(r.benefitMinor),r.missingPrices?countText(r.missingPrices,'canje sin precio','canjes sin precio'):'Descuentos y precio de los premios','promotionValue')}
        </dl>
        <p><b>Ventas.</b> Se reparte el pago por igual entre las promociones en que se acumuló saldo o se usó un descuento. Cada centavo se asigna una sola vez. Una misma compra o persona puede figurar en varias filas. El total la cuenta una vez.</p>
        <p><b>Regresos.</b> Repetir significa pagar en al menos dos días distintos del negocio dentro del grupo elegido. «Sin volver» cuenta los clientes del período anterior (${esc(previous)}) que siguen registrados y no pagaron en ninguna sucursal durante el período actual.</p>
        <p><b>Costos.</b> Se suman los descuentos aplicados y el costo estimado de los premios entregados por separado. Las reservas pendientes quedan fuera. Los puntos, sellos y saldos se miden por separado.</p>
        <p><b>Contribución estimada.</b> Se aplica el margen previo al importe antes del descuento y luego se resta el costo promocional. Los importes actuales se usan también para fechas pasadas. El cálculo excluye gastos fijos. Las ventas asociadas por sí solas no demuestran que la promoción las causó.</p>
    </details>`;
}

export function mount(panel,{days,api,esc,valid}) {
    protectPrivateLists(panel.ownerDocument);
    const options={grouped:false,sort:'paid',esc};
    const here=sel=>panel.querySelector(sel);
    let generation=0;
    const filters=new URLSearchParams({days:String(days)});
    async function request(path,body,method='GET',key=null) {
        const controller=new AbortController();
        const timeout=setTimeout(()=>controller.abort(),15000);
        try {return await api(path,body,method,key,controller.signal);}
        finally {clearTimeout(timeout);}
    }
    async function load(success='',focus='') {
        const id=++generation;
        const active=()=>panel.isConnected && valid() && id===generation;
        if(!active()) return;
        panel.setAttribute('aria-busy','true');
        panel.innerHTML='<h3>Resultados de las promociones</h3><p role="status">Calculando ventas y canjes…</p>';
        try {
            const data=await request('/api/staff/promotion-performance?'+filters);
            if(!active()) return;
            options.money=moneyFormatter(data.currency);
            panel.innerHTML=report(data,options,filters.has('fromDate'),success);
            const update=()=>{
                compare(panel,data,options);
                bindAbsences(panel,data,{esc,active,request});
            };
            update();
            here('#promotionBranch').onchange=event=>{
                const branch=event.currentTarget.value;
                if(branch)filters.set('branchId',branch);else filters.delete('branchId');
                load('','#promotionBranch');
            };
            const dateForm=here('#promotionPeriod');
            dateForm.onsubmit=event=>{
                event.preventDefault();
                if(here('#promotionDates').disabled) return;
                const {fromDate,throughDate}=dateForm.elements;
                const span=throughDate.valueAsNumber-fromDate.valueAsNumber;
                if(!Number.isFinite(span)||span<0||span>365*86400000) {
                    const hint=here('#promotionPeriodHint');
                    hint.setAttribute('role','alert');
                    hint.textContent='Elige un rango de 1 a 366 días, en orden.';
                    return;
                }
                filters.set('fromDate',fromDate.value);filters.set('throughDate',throughDate.value);
                load('','.promo-dates summary');
            };
            const reset=()=>{
                filters.delete('fromDate');filters.delete('throughDate');
                load('','.promo-dates summary');
            };
            here('#promotionReset').onclick=reset;
            for (const button of panel.querySelectorAll('[data-group]')) button.onclick=()=>{
                for(const other of panel.querySelectorAll('[data-group]')) other.setAttribute('aria-pressed',String(button===other));
                options.grouped=button.dataset.group==='kind';
                update();
            };
            here('#promotionSort').onchange=event=>{options.sort=event.currentTarget.value;update();};
            here('#promotionExport').onclick=()=>csv(data,options);
            estimates(panel,data,{...options,request,active,reload:message=>load(message,'#promotionEdit')});
            if(focus) here(focus)?.focus();
        } catch(issue) {
            if(!active()) return;
            panel.innerHTML=`<h3>Resultados de las promociones</h3>
                <p role="alert">${esc(success)} ${esc(issue.status?issue.message:'No se pudo cargar el informe. Comprueba la conexión e inténtalo de nuevo.')}</p>
                <div class="promo-actions"><button class="quiet" type="button">Reintentar</button>
                <button type="button" class="quiet">Restablecer filtros</button></div>`;
            here('button').onclick=()=>load(success,'#promotionBranch');
            here('button:last-child').onclick=()=>{
                filters.delete('branchId');filters.delete('fromDate');filters.delete('throughDate');
                load(success,'#promotionBranch');
            };
        } finally {if(active()) panel.removeAttribute('aria-busy');}
    }
    return load();
}

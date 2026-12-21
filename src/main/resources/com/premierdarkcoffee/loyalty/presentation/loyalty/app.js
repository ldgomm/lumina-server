'use strict';
const app = document.querySelector('#app'), exit = document.querySelector('#exit');
const state = {token:'', member:null, data:null, tab:'sales', slug:location.pathname.startsWith('/join/')?location.pathname.split('/')[2]:null};
const esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const kinds={POINTS:'Puntos',CASHBACK:'Cashback',STAMPS:'Sellos'};
function walletPromotionDisplay(kind, goal, mode = 'AUTOMATIC', composition) {
    if (!kind || !Number.isSafeInteger(goal) || goal < 1) return {type:'empty', label:'Define una meta para ver el diseño'};
    if (kind === 'STAMPS' && goal <= 20 && mode !== 'BAR') {
        return {type:'stamps', label:'Libreta de sellos · ' + goal + (goal === 1 ? ' casilla' : ' casillas')};
    }
    // BAR means continuous progress. Apple and Google use the selected composition.
    const shapes={SIGNATURE:'Anillo de progreso',PRECISION:'Medidor semicircular',PATH:'Recorrido hacia la meta'};
    return {type:'bar', label:composition ? (shapes[composition] || 'Barra de progreso') : 'Progreso continuo'};
}

function compareWalletProgress(balanceA, costA, balanceB, costB) {
    const left = BigInt(Math.min(balanceA,costA)) * BigInt(costB);
    const right = BigInt(Math.min(balanceB,costB)) * BigInt(costA);
    return left === right ? 0 : left > right ? -1 : 1;
}

function walletProgressGraphic(type, available, goal, label) {
    const filled = Math.min(available,goal);
    if (type === 'stamps') {
        const marks = Array.from({length:goal}, (_,i) => '<i' + (i < filled ? ' class="marked">✓' : '>') + '</i>').join('');
        return '<div class="promo-stamp-example" role="img" aria-label="' + esc(label + ' · ' + filled + ' de ' + goal + ' sellos') + '">' + marks + '</div>';
    }
    return '<progress aria-label="' + esc(label) + '" max="' + goal + '" value="' + filled + '"></progress>';
}

function walletPromotionPreview(kind, goal, mode) {
    const model = walletPromotionDisplay(kind, goal, mode);
    const title = '<strong>' + model.label + '</strong>';
    if (model.type === 'empty') return title;
    const earned = Math.floor(goal / 2);
    const visual = walletProgressGraphic(model.type,earned,goal,'Ejemplo de avance');
    const unit = kind === 'CASHBACK' ? state.data.business.currency : kind === 'STAMPS' ? 'sellos' : 'puntos';
    const value = n => kind === 'CASHBACK' ? (n/100).toFixed(2) : n;
    return title + visual + '<small>Ejemplo · ' + value(earned) + ' de ' + value(goal) + ' ' + esc(unit) + '</small>';
}

let noticeTimer;
function avoidNotice(){
  const status=document.querySelector('#notice'),active=document.activeElement;
  if(!status||status.style.display!=='block'||!active||active===document.body)return;
  const a=active.getBoundingClientRect(),b=status.getBoundingClientRect();
  if(a.width&&a.height&&a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)
    status.toggleAttribute('data-opposite');
}
function notice(message){
  const n=document.querySelector('#notice');
  n.removeAttribute('data-opposite');
  n.textContent=message;
  n.style.display='block';
  clearTimeout(noticeTimer);
  document.addEventListener('focusin',avoidNotice);
  avoidNotice();
  noticeTimer=setTimeout(()=>{
    n.style.display='none';
    document.removeEventListener('focusin',avoidNotice);
  },6500);
}
async function api(path,body,method='POST',key=null,signal=undefined){
 const headers={};if(state.token)headers.Authorization=`Bearer ${state.token}`;
 if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;
 let response;
 try { response = await fetch(path, {signal, method: body === undefined && method === 'POST' ? 'GET' : method, headers, body: body === undefined ? undefined : JSON.stringify(body)}); }
 catch { throw Object.assign(new Error('No hay conexión con el servidor. Comprueba tu conexión y vuelve a intentarlo.'), {unconfirmed:true}); }
 let data;
 try { data = await response.json(); } catch { throw Object.assign(new Error('No se pudo leer la respuesta del servidor.'), {unconfirmed:true}); }
 if (!response.ok) { const issue = new Error(data.message || 'No se pudo completar la operación.'); issue.code = data.code; issue.status = response.status; issue.unconfirmed = response.status >= 500 || response.status === 408; throw issue; }
 return data;
}
function form(id, handler, ready) {
    const f = document.getElementById(id); if (!f) return;
    f.querySelectorAll('[data-purchase-amount]').forEach(validatePurchaseAmount);
    const submit = f.querySelector('button[type=submit],button:not([type])');
    const commit = f.dataset.counterCommit;
    let retry = null;
    function releaseRetry(){
        if (!retry) return;
        for (const [node,disabled] of retry.controls) node.disabled = disabled;
        if (submit) submit.textContent = retry.label;
        delete f.dataset.counterRetry;
        retry = null;
    }
    if (commit) f.releaseCounterRetry = releaseRetry;
    const update = () => {
        if (!submit || retry || (!ready && !f.hasAttribute('data-require-valid')) || f.getAttribute('aria-busy') === 'true') return;
        if (f.dataset.reviewExpired) { submit.disabled = true; return; }
        const valid = [...f.elements].every(n => !n.willValidate || (n.validity.valid &&
            (!n.required || (n.value.trim() && !n.selectedOptions?.[0]?.disabled))));
        submit.disabled = !valid || Boolean(ready && !ready(f));
    };
    if (ready || f.hasAttribute('data-require-valid')) {
        const edited = () => {
            if (f.dataset.reviewExpired === 'untilEdited') delete f.dataset.reviewExpired;
            update();
            if (f.dataset.reviewExpired) return;
            const error = f.querySelector(':scope > .form-feedback');
            if (error) error.hidden = true;
        };
        f.addEventListener('input', edited); f.addEventListener('change', edited); update();
    }
    f.addEventListener('submit', async e => {
        e.preventDefault();
        update();
        const button = e.submitter || submit;
        const outstanding = document.querySelector('form[data-counter-retry]');
        if (outstanding && outstanding !== f) { notice('Primero recupera el resultado de la operación pendiente.'); return; }
        if (!button || button.disabled || f.dataset.reviewExpired || f.getAttribute('aria-busy') === 'true') return;
        if (document.querySelector('form[aria-busy="true"]')) { notice('Espera a que termine la operación anterior.'); return; }
        const region = (commit && f.closest('#content')) || f.closest('.customer-counter,.lookup-panel') || f;
        const values = retry?.values || Object.fromEntries(new FormData(f));
        const controls = retry?.controls || [...region.querySelectorAll('input,select,textarea,button')].map(node => [node, node.disabled]);
        const label = retry?.label || button.textContent;
        let error = f.querySelector(':scope > .form-feedback');
        if (!error) { error = document.createElement('p'); error.className = 'form-feedback'; error.setAttribute('role', 'alert'); error.tabIndex = -1; f.append(error); }
        error.hidden = true; f.setAttribute('aria-busy', 'true');
        controls.forEach(([node]) => node.disabled = true); button.textContent = id === 'lookup' ? 'Buscando…' : 'Procesando…';
        try { await handler(values, f); releaseRetry(); }
        catch (issue) {
            if (f.isConnected) {
                if (commit && issue.unconfirmed) {
                    retry = {values,controls,label};
                    f.dataset.counterRetry = commit;
                    error.textContent = 'Todavía no recibimos el resultado. Al reintentar se enviarán los mismos datos. Si ya se registró, aparecerá el recibo.';
                } else {
                    releaseRetry();
                    error.textContent = issue.message || 'No se pudo completar la operación. Inténtalo de nuevo.';
                }
                if (issue.reviewAction) {
                    f.dataset.reviewExpired = issue.reviewAction.allowEdit ? 'untilEdited' : 'true';
                    const revise = document.createElement('button'); revise.type = 'button'; revise.className = 'quiet';
                    revise.textContent = issue.reviewAction.label;
                    revise.onclick = async () => {
                        if (revise.disabled || document.querySelector('form[aria-busy="true"]')) return;
                        revise.disabled = true;
                        try { await issue.reviewAction.run(); }
                        catch (retryIssue) { error.firstChild.textContent = retryIssue.message || 'No pudimos actualizar la tarjeta. Inténtalo otra vez.'; error.focus(); }
                        finally { revise.disabled = false; }
                    };
                    error.append(document.createElement('br'), revise);
                }
                error.hidden = false; error.focus();
            }
        } finally {
            f.removeAttribute('aria-busy');
            controls.forEach(([node, disabled]) => node.disabled = retry && node !== button && node.id !== 'changeCustomer' ? true : disabled);
            button.textContent = retry ? 'Reintentar la misma '+(commit === 'purchase' ? 'compra' : 'operación') : label;
            update(); if (f.dataset.reviewExpired) button.disabled = true;
        }
    });
}
function action(id,handler){document.getElementById(id)?.addEventListener('click',async()=>{try{await handler()}catch(e){notice(e.message)}})}
// The key is reused after network errors; edits create a new operation, explicit success clears it.
function operationKey(f,payload){const signature=JSON.stringify(payload);if(f.dataset.payload!==signature){f.dataset.payload=signature;f.dataset.key=crypto.randomUUID()}return f.dataset.key}
async function saveReviewedPurchase(source, payload) {
    try { return await api('/api/staff/purchases', payload, 'POST', operationKey(source, payload)); }
    catch (issue) {
        if (issue.code === 'EARNING_REVIEW_CHANGED') {
            issue.message = 'Las condiciones de acumulación cambiaron. Revisa el total y los premios antes de guardar.';
            issue.reviewAction = {label:'Volver a revisar la compra', run:() => source.requestSubmit()};
        }
        throw issue;
    }
}
function options(items,selected){return items.map(x=>`<option value="${esc(x.id)}" ${x.id===selected?'selected':''}>${esc(x.name)}</option>`).join('')}
function localDateTime(value){if(!value)return '';const parts=new Intl.DateTimeFormat('en-CA',{timeZone:state.data.business.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`}
function utcDateTime(local){if(!local)return null;const naive=Date.parse(local+'Z');const offsets=new Set([-36,0,36].map(h=>{const sample=naive+h*3600000;return Date.parse(localDateTime(sample)+'Z')-sample}));const candidates=[...offsets].map(o=>naive-o).filter(t=>localDateTime(t)===local);if(candidates.length!==1)throw new Error('La hora elegida no existe o se repite por un cambio de horario. Elige otra hora.');return new Date(candidates[0]).toISOString()}
function field(name,label,type='text',value='',extra=''){
    const zone=['date','time','datetime-local'].includes(type)&&state.data?.business?.timezone;
    const input=`<input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}${zone?' data-calendar-zone="'+esc(zone)+'"':''}>`;
    if(extra.includes('data-money')) return `<label for="${name}">${label}</label><div class="money-control"><button type="button" data-money-delta="-1" aria-label="Restar 1 al monto">−1</button>${input}<button type="button" data-money-delta="1" aria-label="Sumar 1 al monto">+1</button></div><small class="money-help">Los botones cambian una unidad monetaria. Puedes escribir centavos.</small>`;
    if(name==='receipt' && type==='text') return `<label for="receipt">${label}</label>${input}<div class="reference-tools" data-reference-for="receipt"><button type="button" data-generate-reference>Generar folio</button></div><small>Escribe el número de la factura o genera un folio para esta compra.</small>`;
    const reference = ['reference','code','firstBranchCode'].includes(name) && type==='text';
    return `<label for="${name}">${label}</label>${input}${reference ? `<div class="reference-tools" data-reference-for="${name}"><select aria-label="Formato del código"><option value="short">Folio legible</option><option value="uuid">Identificador UUID</option></select><button type="button" data-generate-reference>Generar código</button></div><small>${name==='reference' ? 'Usa el comprobante existente o genera una referencia interna. No es una factura tributaria. Conserva el mismo código si reintentas.' : 'El código identifica esta sucursal. Puedes escribir uno propio.'}</small>` : ''}`;
}
function purchaseDescriptionField(value = '') {
    return field('description', '¿Qué vendiste? (opcional)', 'text', value,
        'maxlength="160" placeholder="Ej. Dos almuerzos y una limonada"');
}
function purchaseAmountField(name,label,value='',extra='') {
    return field(name,label,'text',value,extra+' data-money data-purchase-amount inputmode="decimal" placeholder="0,00" required min="0.01" max="10000000"');
}
function validatePurchaseAmount(input) {
    try {
        if (input.value) purchaseMinor(input.value);
        input.setCustomValidity('');
    } catch (issue) { input.setCustomValidity(issue.message); }
}
function adjustMoney(input,delta){
    if(!input||input.disabled||input.readOnly||input.closest('form[aria-busy="true"]'))return;
    const normalized=input.hasAttribute('data-purchase-amount')?input.value.replace(',','.'):input.value;
    if(normalized && !/^\d+(\.\d{1,2})?$/.test(normalized)){input.setCustomValidity('Escribe un monto positivo con hasta dos decimales.');input.reportValidity();return;}
    const minimum=Math.round(Number(input.min||0)*100),maximum=input.max?Math.round(Number(input.max)*100):1000000000;
    const next=Math.max(minimum,Math.min(maximum,Math.round(Number(normalized||0)*100)+delta*100));
    input.value=(next/100).toFixed(2);input.setCustomValidity('');input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
}
function configureMoneyInput(input, enabled){
    input.toggleAttribute('data-money', enabled);
    const wrapper=input.closest('.money-control');
    if(enabled&&!wrapper){
        const holder=document.createElement('div');holder.className='money-control';input.before(holder);holder.append(input);
        for(const delta of [-1,1]){const b=document.createElement('button');b.type='button';b.dataset.moneyDelta=String(delta);b.textContent=delta<0?'−1':'+1';b.setAttribute('aria-label',delta<0?'Restar 1 al monto':'Sumar 1 al monto');if(delta<0)holder.prepend(b);else holder.append(b);}
        const help=document.createElement('small');help.className='money-help';help.textContent='Los botones cambian una unidad monetaria. Puedes escribir centavos.';holder.after(help);
    }else if(!enabled&&wrapper){if(wrapper.nextElementSibling?.classList.contains('money-help'))wrapper.nextElementSibling.remove();wrapper.replaceWith(input);}
    input.setCustomValidity('');
}
document.addEventListener('click',e=>{
    const step=e.target.closest('[data-money-delta]');if(step){adjustMoney(step.parentElement.querySelector('input'),Number(step.dataset.moneyDelta));return;}
    const generate=e.target.closest('[data-generate-reference]');if(!generate)return;
    const controls=generate.parentElement,f=generate.closest('form'),input=f?.elements[controls.dataset.referenceFor];
    if(!input||input.disabled||input.readOnly||f.getAttribute('aria-busy')==='true')return;
    if(input.value.trim()){notice('Conserva el código existente. Para generar otro, borra el campo de forma explícita.');return;}
    const uuid=crypto.randomUUID();input.value=controls.querySelector('select')?.value==='uuid'?uuid:((input.name==='code'||input.name==='firstBranchCode')?'SUC-':'REF-')+uuid.replaceAll('-','').slice(0,16).toUpperCase();
    input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));input.focus();
});
document.addEventListener('keydown',e=>{if(e.target.matches('input[data-money]')&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();adjustMoney(e.target,e.key==='ArrowUp'?1:-1);}});
document.addEventListener('input',e=>{if(e.target.matches('[data-purchase-amount]'))return validatePurchaseAmount(e.target);if(e.target.matches('input[data-money]'))e.target.setCustomValidity(!e.target.value||/^\d+(\.\d{1,2})?$/.test(e.target.value)?'':'Escribe un monto positivo con hasta dos decimales.');},true);
// Read-only suggestions. A result is selected explicitly; no purchase or canje is submitted here.
function attachPredictiveSearch(input, {load, choose, label, description = () => '', enabled = () => true, minimum = 2, belowForm = false}) {
    const wrap = document.createElement('div'); wrap.className = 'predictive-search'; input.before(wrap); wrap.append(input);
    const popup = document.createElement('div'); popup.className = 'predictive-results'; popup.id = input.id + '-suggestions'; popup.setAttribute('role', 'listbox'); popup.hidden = true;
    const status = document.createElement('p'); status.className = 'predictive-status'; status.id = input.id + '-search-status'; status.setAttribute('role', 'status');
    // Filter buttons must stay in reach while the list is open. Keep the
    // options outside the input's label, and the form at a stable height.
    let results=wrap;
    if (belowForm && input.form) {
        results=document.createElement('div');
        results.className='predictive-search filter-suggestions';
        popup.setAttribute('aria-label','Sugerencias');
        input.form.after(results);
        results.append(status,popup);
    } else wrap.append(popup, status);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', popup.id); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), status.id].filter(Boolean).join(' ')); input.autocomplete = 'off';
    let revision = 0, timer, controller, rows = [], active = -1, composing = false, started = '';
    const busy = () => Boolean(document.querySelector('form[aria-busy="true"]'));
    const clear = () => { revision++; clearTimeout(timer); controller?.abort(); controller = null; started = ''; rows = []; active = -1; popup.replaceChildren(); popup.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); status.textContent = ''; };
    const select = row => {
        if (busy() || !input.isConnected) return;
        clear(); Promise.resolve().then(() => choose(row)).catch(e => notice(e.message || 'No se pudo abrir el resultado.'));
    };
    const highlight = index => {
        active = index; [...popup.children].forEach((node, i) => node.setAttribute('aria-selected', String(i === index)));
        const node = popup.children[index]; if (node) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({block: 'nearest'}); }
    };
    const search = (immediate = false) => {
        if (immediate && started && started === input.value.trim()) return;
        clear(); const q = input.value.trim(); if (composing || !enabled() || q.length < minimum || busy()) return;
        const ticket = revision, token = state.token; status.textContent = 'Buscando…';
        const run = async () => {
            started = q;
            try {
                const request = new AbortController();
                controller = request;
                const data = await load(q, request.signal);
                if (controller === request) controller = null;
                if (ticket !== revision || token !== state.token || !input.isConnected || !enabled() || busy()) return;
                rows = data.slice(0, 8); popup.replaceChildren(); popup.scrollTop=0;
                rows.forEach((row, index) => {
                    const button = document.createElement('button'); button.type = 'button'; button.id = popup.id + '-' + index; button.tabIndex = -1; button.setAttribute('role', 'option'); button.setAttribute('aria-selected', 'false');
                    const title = document.createElement('strong'); title.textContent = label(row); const detail = document.createElement('small'); detail.textContent = description(row); button.append(title, detail);
                    button.addEventListener('pointerdown', e => e.preventDefault()); button.onclick = () => select(row); popup.append(button);
                });
                popup.hidden = !rows.length; input.setAttribute('aria-expanded', String(Boolean(rows.length)));
                status.textContent = rows.length ? (rows.length === 1 ? '1 coincidencia.' : rows.length + ' coincidencias.') + ' Elige una opción.' : 'Sin coincidencias. Prueba con otro nombre.';
            } catch {
                if (ticket === revision && token === state.token && input.isConnected) { started = ''; status.textContent = 'No se pudo buscar. Inténtalo otra vez.'; }
            }
        };
        if (immediate) run(); else timer = setTimeout(run, 280);
    };
    input.addEventListener('input', () => search()); input.addEventListener('compositionstart', () => { composing = true; clear(); }); input.addEventListener('compositionend', () => { composing = false; search(); });
    input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'Escape') {
            if (!popup.hidden || status.textContent) { e.preventDefault(); e.stopPropagation(); }
            clear(); return;
        }
        if (!rows.length || popup.hidden) return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const down = e.key === 'ArrowDown'; highlight(active < 0 ? (down ? 0 : rows.length - 1) : (active + (down ? 1 : -1) + rows.length) % rows.length); }
        if (e.key === 'Enter' && active >= 0) { e.preventDefault(); select(rows[active]); }
        if (e.key === 'Tab') clear();
    });
    const leaving=()=>setTimeout(()=>{
        if (!wrap.contains(document.activeElement)&&!results.contains(document.activeElement)) clear();
    },0);
    wrap.addEventListener('focusout',leaving);
    if(results!==wrap)results.addEventListener('focusout',leaving);
    input.form?.addEventListener('submit', clear);
    return {clear, searchNow: () => search(true)};
}
// A pending purchase or promotion stays in memory until saved or explicitly discarded.
(() => {
    let draft = null;
    const valid = () => draft && draft.scope.isConnected && draft.token === state.token;
    const track = e => {
        const f=e.target.closest?.('#purchase,#productPurchase,#programV7,#promotionTemplate');
        if (!f || f.getAttribute('aria-busy')==='true') return;
        draft={scope:f.closest('.customer-counter') || f,token:state.token,kind:f.id==='purchase'||f.id==='productPurchase'?'compra':'promoción'};
    };
    document.addEventListener('input',track);document.addEventListener('change',track);
    window.loyaltyOperationLeave = proceed => {
        const pending=document.querySelector('form[data-counter-retry]');
        if (!valid() && !pending) { draft=null; return proceed(); }
        if (document.querySelector('form[aria-busy="true"]')) { notice('Espera a que termine la operación.'); return; }
        if (document.querySelector('#operationDraftDialog')) return;
        const trigger=document.activeElement, dialog=document.createElement('dialog');dialog.id='operationDraftDialog';dialog.className='operation-draft-dialog';dialog.setAttribute('aria-labelledby','operationDraftTitle');
        const title=pending?'Falta confirmar si la operación se registró':'Tu '+draft.kind+' sigue en preparación.';
        const detail=pending?'Si sigues aquí puedes reintentar con los mismos datos. Si sales, comprueba el historial de la sucursal antes de registrar otra vez la operación.':'Si sales ahora, perderás los datos de este formulario. Revisar una compra no la registra.';
        dialog.innerHTML=`<h2 id="operationDraftTitle">${esc(title)}</h2><p>${esc(detail)}</p><div class="draft-dialog-actions"><button type="button" id="keepOperationDraft">Seguir aquí</button><button type="button" class="quiet" id="discardOperationDraft">${pending?'Salir de todos modos':'Salir y descartar formulario'}</button></div>`;
        document.body.append(dialog);
        dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus();});
        dialog.querySelector('#keepOperationDraft').onclick=()=>dialog.close();
        dialog.querySelector('#discardOperationDraft').onclick=()=>{draft=null;pending?.releaseCounterRetry();dialog.close();proceed();};
        dialog.showModal();dialog.querySelector('#keepOperationDraft').focus();
    };
    document.addEventListener('click',e=>{
        const target=e.target.closest?.('[data-tab],#quickCounter,#exit,#changeCustomer,#backToPromotions,#advancedPromotion,a.brand');
        if(!target||(!valid()&&!document.querySelector('form[data-counter-retry]')))return;
        e.preventDefault();e.stopImmediatePropagation();window.loyaltyOperationLeave(()=>{if(target.isConnected)target.click();});
    },true);
    window.addEventListener('beforeunload',e=>{if(valid()||document.querySelector('form[data-counter-retry]')){e.preventDefault();e.returnValue='';}});
})();

exit.onclick=async()=>{if(state.slug){try{await api('/api/me/logout',{})}catch{}}state.token='';state.member=null;state.data=null;state.tab='sales';exit.hidden=true;state.slug?customerStart():welcome()};;
function welcome(){exit.textContent="Salir";app.innerHTML=`<div class="intro"><div class="eyebrow">Fidelización para tu negocio</div><h1>Dales un motivo<br>para volver.</h1><p>Premia cada visita. Reúne puntos, sellos y recompensas en una tarjeta que funciona en todas tus sucursales.</p></div><div class="grid"><section class="panel"><h2>Entrar a mi negocio</h2><p>Usa la credencial de administración o de caja de tu negocio.</p><form id="staffLogin">${field('credential','Credencial de acceso','password','','required autocomplete="off"')}<button>Entrar</button></form></section><section class="card"><div class="eyebrow">Una tarjeta, más posibilidades</div><h2>Cada compra cuenta.</h2><p>Tus clientes se registran desde el QR del negocio y conservan su saldo al visitar otra sucursal.</p><p class="small">Los clientes pueden guardar la tarjeta en Lúmina Wallet sin contraseña. También pueden usar Apple Wallet o Google Wallet si están disponibles.</p></section></div>`;
 form('staffLogin',async d=>{state.token=d.credential.trim();try{await merchant()}catch(issue){state.token='';throw issue}})}
async function merchant() {
    const dashboard = await api('/api/staff/dashboard');
    if (!state.data || state.data.business.id !== dashboard.business.id) {
        state.tab = dashboard.role === 'OWNER' ? 'overview' : 'sales'; state.member = null;
    }
    state.data = dashboard; exit.hidden = false; renderMerchant();
}
// Present the current operational notice on every staff surface, including
// the dedicated cashier page which has no administration tools.
async function showStaffAccess(content) {
    const session=state.token;
    const valid=()=>content.isConnected && session===state.token;
    try {
        const access=await api('/api/staff/access');
        if (!valid() || access.canOperate) return;
        const alert=document.createElement('div');
        alert.className='commercial-alert';
        alert.setAttribute('role','alert');
        alert.textContent='Las nuevas operaciones están pausadas. Los datos y saldos se conservan. El dueño puede consultar Mi cuenta.';
        content.prepend(alert);
        content.querySelectorAll('form button').forEach(button=>button.disabled=true);
        if(state.tab==='sales') {
            window.stopComebackScanner?.();
            for(const control of content.querySelectorAll('#lookup input,#lookup select,#scanWallet,#confirm input,#confirm select'))control.disabled=true;
            content.addEventListener('submit',event=>{
                event.preventDefault();
                event.stopImmediatePropagation();
                notice('Las nuevas operaciones están pausadas.');
            },true);
        }
    } catch(error) { if(valid()) notice(error.message); }
}
function renderMerchant(){const d=state.data;app.innerHTML=`<div class="eyebrow">${esc(d.business.name)}</div><h1>Todo listo para recibirlos.</h1><nav><button data-tab="sales">Caja</button>${d.role==='OWNER'?'<button data-tab="programs">Promociones</button><button data-tab="rewards">Premios</button><button data-tab="branches">Sucursales y acceso</button>':''}<button data-tab="qr">QR de registro</button></nav><div id="content"></div>`;document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===state.tab);b.onclick=()=>{state.tab=b.dataset.tab;renderMerchant()}});
    // The portal mounts these panels immediately after creating the shell.
    // Avoid building a throwaway checkout form and binding its listeners.
    if (document.querySelector('meta[name="lumina-csrf"]') &&
        ['overview','design','events','customers','radar','account','reports','business'].includes(state.tab)) {
        state.member=null;
        return;
    }
    ({sales:renderSales,programs:renderPrograms,rewards:renderRewards,branches:()=>{},administration:()=>{},team:()=>{},activity:()=>{},operations:()=>{},walletHealth:()=>{},qr:renderJoinQR}[state.tab]||renderSales)();
}
function counterStep(step) {
    document.querySelectorAll('[data-counter-step]').forEach(node => {
        const current = Number(node.dataset.counterStep) === step;
        node.classList.toggle('current', current); node.classList.toggle('complete', Number(node.dataset.counterStep) < step);
        if (current) node.setAttribute('aria-current', 'step'); else node.removeAttribute('aria-current');
    });
}
// A recorded purchase and promotional earnings are separate choices.
function selectedPurchasePrograms(f) {
    return [...f.querySelectorAll('[name=program]:checked')].map(n => n.value).sort();
}
function purchasePromotionSelection(selected = []) {
    const programs = state.data.programs.filter(p => p.config.active);
    return `<fieldset class="purchase-promotions"><legend>¿Qué promociones quieres aplicar?</legend><p>Elige una, varias o ninguna. Solo acumularán las seleccionadas si cumplen sus condiciones.</p><div class="purchase-promotion-list">${programs.map(p => `<label class="purchase-promotion-option"><input type="checkbox" name="program" value="${esc(p.id)}" ${selected.includes(p.id) ? 'checked' : ''}><span><strong>${esc(p.config.name)}</strong><small>${esc(p.config.kind === 'STAMPS' ? (p.config.countUnits ? 'Sellos por unidad elegible' : 'Sellos por compra elegible') : kinds[p.config.kind])}${p.config.productGroup ? ' · ' + esc(p.config.productGroup) : ''}</small></span></label>`).join('') || '<p>No hay promociones activas. Puedes guardar la compra sin acumulación.</p>'}</div><div class="purchase-selection-footer"><p data-promotion-selection-status role="status"></p><button type="button" class="quiet" data-clear-promotion-selection>Desmarcar todas</button></div><p class="purchase-selection-help">El comprobante registra una compra en el historial y los informes. Los sellos de visita solo se suman si seleccionas su promoción; escanear la tarjeta no acumula beneficios.</p></fieldset>`;
}
function bindPurchasePromotionSelection(f) {
    const update = () => {
        const count = selectedPurchasePrograms(f).length;
        f.querySelector('[data-promotion-selection-status]').textContent = count ? `${count} promoción${count === 1 ? '' : 'es'} seleccionada${count === 1 ? '' : 's'}` : 'Ninguna seleccionada · Solo registrar compra';
        f.querySelector('[data-clear-promotion-selection]').disabled = count === 0;
    };
    f.addEventListener('change', update);
    f.querySelector('[data-clear-promotion-selection]').onclick = () => {
        if (document.querySelector('form[aria-busy="true"]')) return;
        f.querySelectorAll('[name=program]').forEach(n => n.checked = false);
        f.dispatchEvent(new Event('change', {bubbles: true}));
    };
    update();
}
function purchasePromotionReview(ids) {
    const selected = state.data.programs.filter(p => ids.includes(p.id));
    return `<div class="purchase-earning-review"><h4>${selected.length ? 'Promociones seleccionadas' : 'Solo registrar compra'}</h4>${selected.length ? `<ul>${selected.map(p => `<li>${esc(p.config.name)}</li>`).join('')}</ul><p>Se comprobarán sus productos, fechas, sucursal y demás condiciones al guardar. Las promociones sin marcar no acumulan.</p>` : '<p>Sin puntos, sellos ni cashback. Se guardará el total pagado en el historial y los informes.</p>'}</div>`;
}
function purchaseEarningReview(quote) {
    if (!Array.isArray(quote.earnings)) return '';
    const currency = quote.currency || state.data.business.currency;
    const units = (n, kind) => kind === 'CASHBACK' ? (Number(n) / 100).toFixed(2) + ' ' + currency : n + ' ' + (kind === 'STAMPS' ? (n === 1 ? 'sello' : 'sellos') : (n === 1 ? 'punto' : 'puntos'));
    const reason = row => ({EARNED:'Se añadirá al confirmar',REDEEMED_PROGRAM:'El canje no acumula en esta misma promoción',PRODUCTS_REQUIRED:'Faltan productos de la categoría elegible',OTHER_BRANCH:'Esta sucursal no está incluida',OUTSIDE_WINDOW:'Fuera de las fechas, días u horas de la promoción',MINIMUM_SPEND:'No llega al mínimo elegible de '+(row.minimumSpendMinor/100).toFixed(2)+' '+currency,BELOW_UNIT:'El importe no completa una unidad de acumulación',PAUSED:'Promoción pausada'})[row.reason] || 'Sin acumulación';
    return `<section class="earning-forecast" aria-label="Beneficios de esta compra"><div class="section-heading"><h4>Así cambiará su tarjeta</h4><span class="tag">Revisión del servidor</span></div>${quote.earnings.length ? `<div class="earning-forecast-list">${quote.earnings.map(row=>`<div class="earning-forecast-row ${row.amount>0?'will-earn':'no-earning'}"><div><strong>${esc(row.name)}</strong><small>${esc(reason(row))}</small>${row.eligiblePaidMinor>0?`<small>Importe elegible pagado: ${(row.eligiblePaidMinor/100).toFixed(2)} ${esc(currency)}</small>`:''}</div><b>${row.amount>0?'+':''}${esc(units(row.amount,row.kind))}</b></div>`).join('')}</div>` : '<p>Solo se registra la compra. No se añadirán puntos, sellos ni cashback.</p>'}<p class="small">La compra contará en el historial. Este cálculo no guarda ni canjea nada. Si cambia la tarjeta o una condición, tendrás que revisar otra vez.</p></section>`;
}
// Parse typed currency without floating-point rounding or silently accepting fractions of a cent.
function purchaseMinor(value) {
    const text = String(value).trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error('Escribe un monto con hasta dos decimales.');
    const [whole, fraction=''] = text.split('.');
    const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2,'0'));
    if (result === 0n) throw new Error('El monto debe ser mayor que cero.');
    if (result > 1000000000n) throw new Error('El monto máximo es 10000000.00.');
    return Number(result);
}
function purchaseEarnings(earned, currency) {
    return earned.filter(row => Number.isSafeInteger(row.amount) && row.amount > 0 && Object.hasOwn(kinds, row.kind))
        .map(row => ({
            name:row.name || state.data.programs.find(p => p.id === row.programId)?.config.name || kinds[row.kind],
            value:'+' + rewardUnits(row.amount,row.kind,currency) + (row.kind === 'CASHBACK' ? ' de cashback' : '')
        }));
}
function purchaseEarningsReceipt(earned, selected) {
    const rows = earned.map(row => `<li><strong>${esc(row.name)}</strong><span>${esc(row.value)}</span></li>`).join('');
    return `<div class="purchase-earning-receipt"><h3>${earned.length ? 'Promociones aplicadas' : 'Compra sin acumulación'}</h3>${earned.length ? `<ul>${rows}</ul>` : `<p>${selected.length ? 'Las promociones elegidas no generaron saldo: revisa sus condiciones. Una promoción canjeada no vuelve a acumular en esa misma compra.' : 'No seleccionaste promociones. No se añadieron puntos, sellos ni cashback.'}</p>`}<p>El comprobante figura una sola vez en el historial y los informes.</p></div>`;
}

function purchaseMoney(minor, currency) {
    return (minor / 100).toFixed(2) + ' ' + currency;
}
function purchaseItemText(item, currency) {
    return item.quantity + ' × ' + item.name + ' · ' + purchaseMoney(item.unitMinor, currency) +
        ' c/u · ' + purchaseMoney(item.quantity * item.unitMinor, currency);
}
function purchaseTimestamp(recordedAt, zone) {
    const time = Date.parse(recordedAt);
    if (!Number.isFinite(time)) return '';
    try {
        return new Intl.DateTimeFormat('es-EC', {dateStyle:'medium', timeStyle:zone?'short':'long', timeZone:zone || 'UTC'}).format(time);
    } catch {
        return new Date(time).toISOString().slice(0,16).replace('T',' ') + ' UTC';
    }
}
function purchaseReference(payload, internalId, description = payload.description) {
    const branch = state.data.branches.find(item => item.id === payload.branchId);
    const detail = description ? `<div><dt>Detalle de la venta</dt><dd>${esc(description)}</dd></div>` : '';
    const products = payload.items?.length ? `<div><dt>Productos</dt><dd><ul>${payload.items.map(item =>
        `<li>${esc(purchaseItemText(item, payload.currency))}</li>`).join('')}</ul></dd></div>` : '';
    return `<dl class="purchase-reference">${detail}${products}<div><dt>Comprobante</dt><dd>${esc(payload.receipt)}</dd></div>${branch ? `<div><dt>Sucursal</dt><dd>${esc(branch.name)}</dd></div>` : ''}</dl>${internalId ? `<details class="purchase-id"><summary>Identificador interno</summary><code>${esc(internalId)}</code></details>` : ''}${internalId && state.data.role==='OWNER' && document.querySelector('meta[name=lumina-wallet-mode]') ? `<p><a target="_top" href="/management/activity?kind=PURCHASE&amp;q=${esc(encodeURIComponent(payload.receipt))}&amp;branchId=${esc(encodeURIComponent(payload.branchId))}">Ver o corregir esta venta</a></p>` : ''}`;
}

function purchaseTotals(paid, discount, gross) {
    const amounts = [];
    if (discount > 0) amounts.push(['Subtotal', gross ?? paid + discount], ['Descuento', discount]);
    amounts.push(['Total pagado', paid]);
    return amounts;
}
function customerPurchaseText({business, receipt, when, branch, description, items, amounts, earnings, walletReward, corrected}) {
    const {currency} = business;
    const lines = ['Recibo de compra · ' + business.name, 'Comprobante: ' + receipt];
    if (when) lines.push('Fecha: ' + when);
    if (branch) lines.push('Sucursal: ' + branch);
    if (description) lines.push('Detalle: ' + description);
    for (const item of items || []) lines.push(purchaseItemText(item, currency));
    for (const [label, minor] of amounts) lines.push(label + ': ' + purchaseMoney(minor, currency));
    if (earnings.length) lines.push('', 'Acumulaste en esta compra', ...earnings.map(row => row.name + ': ' + row.value));
    const reward = receiptRewardDetails(walletReward, currency);
    if (reward) {
        lines.push('', reward.title + ': ' + walletReward.name, reward.detail);
        if (reward.condition) lines.push(reward.condition);
    }
    if (corrected) lines.push('', 'Este recibo incluye una corrección.');
    return lines.join('\n');
}

function showSavedPurchase(form, customerName, payload, result) {
    const business = state.data.business;
    const branch = state.data.branches.find(item => item.id === payload.branchId);
    // The server trims and uppercases the reference when it records the sale.
    const recorded = {...payload, receipt:payload.receipt.trim().toUpperCase(), description:result.description ?? payload.description};
    const paid = result.amountMinor ?? payload.amountMinor;
    const amounts = purchaseTotals(paid, result.discountMinor, result.grossMinor);
    const when = purchaseTimestamp(result.recordedAt, business.timezone);
    const earnings = purchaseEarnings(result.earned || [], payload.currency);
    const copy = customerPurchaseText({business, receipt:recorded.receipt, when, branch:branch?.name,
        description:recorded.description, items:payload.items, amounts, earnings, walletReward:result.walletReward});

    const totals = amounts.map(([label,minor]) => `<div><dt>${label}</dt><dd>${esc(purchaseMoney(minor,payload.currency))}</dd></div>`).join('');
    const body = `<p>${esc(customerName)}${when ? ' · '+esc(when) : ''}</p><dl class="sale-totals">${totals}</dl>` +
        purchaseReference(recorded, result.purchaseId) + purchaseEarningsReceipt(earnings, payload.programIds) +
        (result.redemptionId ? '<p>El premio quedó canjeado en el mismo comprobante. No lo entregues otra vez.</p>' : '');
    const title = result.replayed ? 'Esta compra ya estaba registrada' : payload.items?.length ? 'Compra guardada' : 'Compra registrada';
    form.showReceipt(title, body, result, payload.branchId, copy);
}
function focusCounterReview(review) {
    const heading = review.querySelector('h3');
    heading.tabIndex = -1;
    heading.focus();
}
async function lookupCounterCard(member) {
    const fresh = await api('/api/staff/members/lookup', {cardCode:member.cardCode});
    if (fresh.member?.id !== member.id) throw new Error('No pudimos confirmar la tarjeta de este cliente.');
    return fresh;
}
function protectedGoalLabel(reward, units) {
    const terms = reward.protection;
    if (!terms) return '';
    return 'Meta protegida de ' + units(reward.cost ?? reward.goal) + ' para ' + terms.uses +
        (terms.uses === '1' ? ' canje' : ' canjes') + '. Meta general de ' + units(terms.standardCost) + '.';
}
function receiptRewardDetails(reward, currency) {
    if (!reward || typeof reward.name !== 'string' || !reward.name.trim() || !Number.isSafeInteger(reward.goal) || reward.goal <= 0 ||
        typeof reward.available !== 'string' || !/^\d{1,19}$/.test(reward.available) ||
        !['POINTS','STAMPS','CASHBACK'].includes(reward.kind)) return null;
    const available = BigInt(reward.available), goal = BigInt(reward.goal), ready = available >= goal;
    const units = value => rewardUnits(value, reward.kind, currency);
    const remaining = goal - available;
    const detail = ready ? `Saldo: ${units(available)} · Canje: ${units(goal)}` :
        `${remaining === 1n && reward.kind !== 'CASHBACK' ? 'Falta' : 'Faltan'} ${units(remaining)} para canjear.`;
    const protectedGoal = protectedGoalLabel(reward, units);
    return {ready, available, detail:protectedGoal ? detail + ' · ' + protectedGoal : detail, title:ready ? 'Premio disponible al emitir el recibo' : 'Próximo premio al emitir el recibo',
        condition:ready && reward.requiresPurchase ? 'Se aplica a una compra con productos elegibles.' : ''};
}
function receiptRewardSummary(reward, currency) {
    const info = receiptRewardDetails(reward, currency);
    if (!info) return '';
    const {ready, available, title, detail, condition} = info;
    const model = walletPromotionDisplay(reward.kind, reward.goal, reward.walletProgressMode);
    return `<section class="receipt-reward${ready ? ' is-ready' : ''}" aria-labelledby="receiptRewardTitle">
        <h3 id="receiptRewardTitle">${title}</h3>
        <strong>${esc(reward.name)}</strong>
        ${walletProgressGraphic(model.type, ready ? reward.goal : Number(available), reward.goal, reward.name)}
        <p>${esc(detail)}</p>${condition ? '<p>'+esc(condition)+'</p>' : ''}</section>`;
}
function clearSalePrintLayout() {
    document.querySelectorAll('.sale-print-layout').forEach(node => node.classList.remove('sale-print-layout'));
}
function prepareSalePrintLayout(paper = document.querySelector('.sale-print-layout > .sale-print, .counter-receipt .sale-print')) {
    clearSalePrintLayout();
    for (let node = paper?.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        node.classList.add('sale-print-layout');
    }
}
window.addEventListener('beforeprint', () => prepareSalePrintLayout());
window.addEventListener('afterprint', clearSalePrintLayout);

function saleReceiptActions() {
    return '<pre class="sale-print"></pre><div class="sale-copy"><div class="sale-copy-actions"><button type="button" class="quiet" data-copy-sale>Copiar recibo</button><button type="button" class="quiet" data-print-sale>Imprimir recibo</button></div><label hidden>Recibo para copiar<textarea readonly rows="6"></textarea></label><p role="status"></p></div>';
}
function bindSaleReceipt(receipt, customerCopy, current) {
    const paper = receipt.querySelector('.sale-print');
    paper.textContent = customerCopy;
    receipt.querySelector('[data-print-sale]').addEventListener('click', () => {
        if (!current()) return;
        prepareSalePrintLayout(paper);
        if (window.parent !== window && document.querySelector('meta[name=lumina-management]')) {
            const frame = window.frameElement;
            const handled = frame && !frame.dispatchEvent(new Event('lumina-print-sale', {cancelable:true}));
            clearSalePrintLayout();
            if (!handled) receipt.querySelector('.sale-copy [role=status]').textContent = 'No se pudo abrir la impresión. Puedes copiar este recibo.';
            return;
        }
        window.print();
    });
    const copy = receipt.querySelector('[data-copy-sale]');
    copy.addEventListener('click', async () => {
        if (copy.disabled || !current()) return;
        const tools = copy.closest('.sale-copy'), feedback = tools.querySelector('[role=status]'), manual = tools.querySelector('label');
        copy.disabled = true;
        try {
            await navigator.clipboard.writeText(customerCopy);
            if (current()) { manual.hidden = true; feedback.textContent = 'Recibo copiado.'; }
        } catch {
            if (current()) {
                manual.hidden = false;
                const text = manual.querySelector('textarea');
                text.value = customerCopy; text.focus(); text.select();
                feedback.textContent = 'Usa la opción Copiar de tu dispositivo.';
            }
        } finally { copy.disabled = false; }
    });
}

function counterReceipt(title, body, reward, openCard, customerCopy) {
    const found = document.querySelector('#found'); if (!found) return;
    const member = state.member?.member, session = state.token, merchant = state.data;
    state.member = null; counterStep(3);
    const area = found.parentElement; area.querySelector('.lookup-panel').hidden = true; area.querySelector('.counter-legacy').hidden = true;
    found.innerHTML = `<section class="panel counter-receipt" tabindex="-1"><span class="receipt-check" aria-hidden="true">✓</span><div class="eyebrow">Operación registrada</div><h2>${esc(title)}</h2>${body}${receiptRewardSummary(reward, merchant.business.currency)}
        <div class="receipt-actions"><button type="button" id="nextCustomer">Atender al siguiente cliente</button>
        ${openCard && member?.cardCode ? '<button type="button" class="quiet" id="receiptCard">Ver tarjeta y premios</button>' : ''}</div>
        ${customerCopy ? saleReceiptActions() : ''}
        <p class="receipt-feedback" role="status"></p></section>`;
    const receipt = found.firstElementChild, card = receipt.querySelector('#receiptCard');
    const current = () => receipt.isConnected && state.token === session && state.data === merchant;
    if (customerCopy) bindSaleReceipt(receipt, customerCopy, current);
    card?.addEventListener('click', async () => {
        if (card.disabled) return;
        const feedback = receipt.querySelector('.receipt-feedback');
        card.disabled = true; feedback.textContent = 'Consultando el saldo actual…';
        try {
            const fresh = await lookupCounterCard(member);
            if (current()) openCard(fresh);
        } catch (issue) {
            if (current()) {
                feedback.textContent = 'La operación está registrada. ' + (issue.message || 'Vuelve a consultar la tarjeta.');
                card.disabled = false; card.focus();
            }
        }
    });
    action('nextCustomer', () => { renderSales(); document.querySelector(found.dataset.fromCamera === 'true' ? '#scanWallet' : '#value')?.focus(); });
    receipt.focus();
}
function rewardUnits(value, kind, currency) {
    const count = BigInt(value);
    if (kind === 'CASHBACK') return count / 100n + '.' + String(count % 100n).padStart(2, '0') + ' ' + currency;
    const unit = kind === 'STAMPS' ? 'sello' : kind === 'POINTS' ? 'punto' : 'unidad';
    return count + ' ' + (count === 1n ? unit : unit === 'unidad' ? 'unidades' : unit + 's');
}
function canPrepareCounterReward(reward) {
    const {role, permissions} = state.data;
    return role === 'OWNER' || (permissions?.rewards !== false && (!reward.benefit || permissions?.purchases !== false));
}
function counterRewards(member) {
    return member.rewards.filter(reward => reward.active).map(reward => {
        const balance = member.balances.find(b => b.programId === reward.programId);
        const program = state.data.programs.find(p => p.id === reward.programId)?.config;
        const kind = reward.kind || balance?.kind || program?.kind, available = balance?.available ?? 0;
        const exact = Number.isSafeInteger(available) && available >= 0 && Number.isSafeInteger(reward.cost) &&
            reward.cost > 0 && ['POINTS','STAMPS','CASHBACK'].includes(kind);
        return {reward, name:reward.programName || balance?.name || program?.name || 'Promoción', kind, mode:reward.walletProgressMode ?? program?.walletProgressMode, available, exact, ready:exact && available >= reward.cost};
    }).sort((a, b) => {
        if (a.exact !== b.exact) return Number(b.exact) - Number(a.exact);
        if (!a.exact) return 0;
        // Ties retain the server's Wallet order, including the business's preferred reward.
        return compareWalletProgress(a.available,a.reward.cost,b.available,b.reward.cost);
    });
}
function sharedRewardImpact(chosen, rewards, currency) {
    const other = rewards.filter(r => r.ready && r.reward.programId === chosen.reward.programId && r.reward.id !== chosen.reward.id);
    if (!other.length) return '';
    const rest = chosen.available - chosen.reward.cost;
    if (other.length === 1) {
        const next = other[0].reward;
        return rest >= next.cost ? 'También alcanzaría para «' + next.name + '» después del canje.' :
            '«' + next.name + '» usa este mismo saldo. Después del canje ' + (next.cost-rest===1 && chosen.kind!=='CASHBACK' ? 'faltaría ' : 'faltarían ') + rewardUnits(next.cost-rest,chosen.kind,currency) + '.';
    }
    const stillReady = other.filter(r => rest >= r.reward.cost).length;
    if (!stillReady) return 'Los otros ' + other.length + ' premios comparten este saldo y volverían a estar en progreso.';
    return 'Con el saldo restante aún alcanzaría para ' + stillReady + ' de los otros ' + other.length + ' premios, cada uno por separado.';
}

// Use only the exact current goal on this member's card. A preview is
// discarded with the confirmation when a reward or branch changes.
function redemptionPreview(member, reward, currency) {
    const rewards = counterRewards(member);
    const choice = rewards.find(item => item.reward.id === reward.id);
    if (!choice?.ready || reward.benefit) return '';
    const units = number => rewardUnits(number, choice.kind, currency);
    const line = (label, value) => '<div><dt>' + label + '</dt><dd>' + esc(units(value)) + '</dd></div>';
    const shared = sharedRewardImpact(choice, rewards, currency);
    const terms = reward.protection;
    const protectedGoal = terms && Number.isSafeInteger(Number(terms.standardCost)) && Number(terms.standardCost)>0 ?
        protectedGoalLabel(reward, units) : '';
    return '<section class="redemption-summary" aria-label="Saldo al confirmar el canje">' +
        '<strong>' + esc(choice.name) + '</strong>' +
        '<dl>' + line('Saldo actual', choice.available) + line('Costo del premio', reward.cost) +
        line('Quedaría', choice.available - reward.cost) + '</dl>' +
        (protectedGoal ? '<p>' + esc(protectedGoal) + '</p>' : '') +
        (shared ? '<p>' + esc(shared) + '</p>' : '') + '</section>';
}
function counterRewardSummary(member, business) {
    const rewards = counterRewards(member), first = rewards[0];
    if (!first?.exact) return '';
    const {reward, kind, available, ready} = first;
    const unit = value => rewardUnits(value, kind, business.currency);
    const detail = ready ? 'Canje de ' + unit(reward.cost) + ' · Saldo disponible ' + unit(available) :
        'Avance ' + unit(available) + ' de ' + unit(reward.cost);
    const action = rewards.find(r => r.ready && canPrepareCounterReward(r.reward))?.reward;
    const actionLabel = action?.benefit ? 'Aplicar a una compra' : 'Preparar canje';
    return `<section class="counter-wallet-reward${ready ? ' is-ready' : ''}" aria-labelledby="counterWalletReward">
        <div><span>${ready ? 'Disponible para canjear en Wallet' : 'Próximo premio en Wallet'}</span><h3 id="counterWalletReward">${esc(reward.name)}</h3><p>${esc(detail)}</p>
        ${reward.protection ? '<p>'+esc(protectedGoalLabel(reward, unit))+'</p>' : ''}
        ${ready && reward.benefit ? '<p>Se aplica al registrar una compra elegible.</p>' : ''}
        ${ready && !canPrepareCounterReward(reward) ? '<p>Este premio requiere a otro colaborador con permiso para entregarlo.</p>' : ''}</div>
        ${action ? `<button type="button" id="counterPriorityAction" data-reward="${esc(action.id)}" hidden>${action.id === reward.id ? actionLabel : esc('Preparar «' + action.name + '»')}</button>` : ''}</section>`;
}
function counterLookupReady(lookup) {
    const value = lookup.elements.value.value.trim();
    switch (lookup.elements.kind.value) {
        case 'name': return value.length >= 2 && value.length <= 100;
        case 'document': return /^[a-z0-9-]{5,40}$/i.test(value) || /^[A-Za-z0-9_-]{43}$/.test(value);
        case 'memberId': return Boolean(value);
        case 'cardCode': return Boolean(value) && value.length <= 128 && !/\s/.test(value);
        default: return false;
    }
}
// A customer can be opened from search, a receipt or a refreshed quote.
// Bind the fields once to that exact card instead of scanning the entire app
// after every mutation, including those in unrelated editors.
function mountCounterDetails(counter,member) {
    const money = n => (Number(n) / 100).toFixed(2) + ' ' + state.data.business.currency;
    const select = (name, label, choices, value = '') => `<label for="${name}">${label}</label><select name="${name}" id="${name}">${choices.map(([v, n]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
    function enhanceCounterRewards() {
        if (!counter || !member || counter.dataset.rewardsReady || (state.data.walletAccess?.effectiveState && state.data.walletAccess.effectiveState !== 'ACTIVE')) return;
        counter.dataset.rewardsReady = 'true';
        const amount = (value, kind) => rewardUnits(value, kind, state.data.business.currency);
        const rewards = counterRewards(member);
        if (!rewards.length) return;
        const ready = rewards.filter(r => r.ready).length;
        const section = document.createElement('section'); section.className = 'counter-rewards'; section.setAttribute('aria-labelledby', 'counterRewardsTitle');
        section.innerHTML = `<div class="counter-rewards-heading"><div><span class="eyebrow">Su próxima recompensa</span><h3 id="counterRewardsTitle">${ready ? ready + (ready === 1 ? ' opción con saldo suficiente' : ' opciones con saldo suficiente') : 'Cada visita lo acerca a un premio'}</h3></div><div class="counter-reward-filters" role="group" aria-label="Filtrar premios"><button type="button" data-reward-filter="all" aria-pressed="true">Todos (${rewards.length})</button><button type="button" data-reward-filter="ready" aria-pressed="false">Con saldo (${ready})</button></div></div><button type="button" class="quiet counter-jump" id="jumpToPurchase">Ir a la compra ↓</button><p class="small">El saldo de cada promoción se usa por separado. Sus premios son alternativas: elegir uno reduce el saldo para los demás. Caja verifica las condiciones al confirmar.</p><div class="counter-reward-grid"></div><button type="button" class="quiet" id="moreCounterRewards" hidden>Mostrar todos los premios</button><p id="counterRewardSelection" role="status" aria-live="polite"></p>`;
        counter.querySelector('.counter-operation').after(section);
        let filter = 'all', expanded = false;
        function prepare(id) {
            if (counter.querySelector('form[aria-busy="true"]')) return;
            const model = rewards.find(r => r.reward.id === id);
            if (!model?.ready || !canPrepareCounterReward(model.reward)) return;
            const reward = model.reward;
            counter.querySelector(`[data-counter-mode="${reward.benefit ? 'purchase' : 'redemption'}"]`).click();
            if (reward.benefit && counter.querySelector('#purchase')) checkout(counter.querySelector('#purchase'), member);
            const target = counter.querySelector(reward.benefit ? '#productPurchase' : '#counterChoose');
            const choice = target?.elements[reward.benefit ? 'reward' : 'rewardId'];
            if (!choice || ![...choice.options].some(o => o.value === reward.id && !o.disabled)) return;
            choice.value = reward.id; choice.dispatchEvent(new Event('change', {bubbles: true}));
            section.querySelector('#counterRewardSelection').textContent = `Seleccionado: ${reward.name}. ${reward.benefit ? 'Revisa los productos y el descuento antes de guardar.' : 'Revisa el canje y confirma con el titular.'} Aún no se ha descontado saldo.`;
            target.scrollIntoView({behavior: 'smooth', block: 'start'}); choice.focus({preventScroll: true});
        }
        const priority = counter.querySelector('#counterPriorityAction');
        if (priority) {
            priority.hidden = false; priority.onclick = () => prepare(priority.dataset.reward);
        }
        const draw = () => {
            const filtered = rewards.filter(r => filter === 'all' || r.ready), visible = expanded ? filtered : filtered.slice(0, 2);
            section.querySelector('.counter-reward-grid').innerHTML = visible.map(model => {
                const {reward: r, name, available, kind, ready, exact} = model;
                const remaining = Math.max(0, r.cost - available);
                const modelType = walletPromotionDisplay(kind,r.cost,model.mode).type;
                const impact = ready ? sharedRewardImpact(model,rewards,state.data.business.currency) : '';
                const status = !exact ? 'Consulta el saldo exacto en caja' : ready ? 'Saldo suficiente' : `Falta${remaining === 1 && kind !== 'CASHBACK' ? '' : 'n'} ${amount(remaining, kind)}`;
                return `<article class="counter-reward-card ${ready ? 'is-ready' : ''}"><p class="counter-reward-program">${esc(name)}</p><h4>${esc(r.name)}</h4><span class="counter-reward-status">${esc(status)}</span>${exact ? `${walletProgressGraphic(modelType,available,r.cost,'Progreso para ' + r.name)}<p class="counter-reward-balance">Saldo: <strong>${esc(amount(available, kind))}</strong><br>Canje: ${esc(amount(r.cost, kind))}</p>` : ''}${r.protection ? '<p class="small">'+esc(protectedGoalLabel(r,value=>amount(value,kind)))+'</p>' : ''}<p class="counter-reward-conditions">${esc(r.benefitText || (r.benefit ? 'El descuento se calcula al revisar los productos de la compra.' : 'Se entrega tras confirmar el canje en caja.'))}</p>${ready ? `<p class="small">Si eliges este premio, el saldo queda en ${esc(amount(available - r.cost, kind))}.</p>${impact ? '<p class="counter-shared-balance">' + esc(impact) + '</p>' : ''}<button type="button" ${(!canPrepareCounterReward(r))?'disabled title="Necesita un usuario autorizado para esta operación"':''} data-select-counter-reward="${esc(r.id)}">${r.benefit ? 'Aplicar en una compra' : 'Preparar canje'}</button>` : ''}</article>`;
            }).join('') || '<p class="empty-reward">Todavía no tiene saldo suficiente. En «Todos» puedes ver cuánto falta para cada premio.</p>';
            const more = section.querySelector('#moreCounterRewards'); more.hidden = filtered.length <= 2; more.textContent = expanded ? 'Mostrar menos' : `Mostrar los ${filtered.length} premios`;
            section.querySelectorAll('[data-reward-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rewardFilter === filter)));
            section.querySelectorAll('[data-select-counter-reward]').forEach(button => button.onclick = () => prepare(button.dataset.selectCounterReward));
        };
        section.querySelectorAll('[data-reward-filter]').forEach(button => button.onclick = () => {
            if (counter.querySelector('form[aria-busy="true"]')) return;
            filter = button.dataset.rewardFilter; expanded = false; draw();
        });
        section.querySelector('#jumpToPurchase').hidden=state.data.role!=='OWNER'&&state.data.permissions?.purchases===false;
        section.querySelector('#jumpToPurchase').onclick = () => {
            if (counter.querySelector('form[aria-busy="true"]')) return;
            counter.querySelector('[data-counter-mode="purchase"]').click();
            const target = counter.querySelector('#counterPurchase'); target.scrollIntoView({behavior: 'smooth', block: 'start'});
            target.querySelector('[name=receipt]')?.focus({preventScroll: true});
        };
        section.querySelector('#moreCounterRewards').onclick = () => { if (!counter.querySelector('form[aria-busy="true"]')) { expanded = !expanded; draw(); } };
        draw();
    }

    function enhancePurchase() {
        const f = counter.querySelector('#purchase'); if (!f || f.dataset.productsReady || state.data.role!=='OWNER' && state.data.permissions?.purchases===false) return;
        f.dataset.productsReady = 'true';
        const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet'; button.textContent = 'Detallar productos'; f.prepend(button);
        button.onclick = () => checkout(f, member);
        if (state.data.programs.some(p => p.config.active && (p.config.productGroup || p.config.countUnits))) checkout(f, member);
    }
    function checkout(old, member, draft) {
        const previousAmount = old.elements.amount?.value || '';
        let rows = draft?.rows || [{name: '', group: '', quantity: 1, priceInput: previousAmount}];
        const previousBranch = old.elements.branchId?.value, previousReceipt = old.elements.receipt?.value;
        old.closest('#counterPurchase')?.querySelector('#purchaseReview')?.remove();
        const panel = document.createElement('div'); old.replaceWith(panel);
        const rewards = member.rewards.filter(r => (state.data.role==='OWNER'||state.data.permissions?.rewards!==false) && r.active && r.benefit && (member.balances.find(b => b.programId === r.programId)?.available || 0) >= r.cost);
        const categories = [...new Set([...state.data.programs.map(p => p.config.productGroup),...member.rewards.map(r=>r.benefit?.group)].filter(Boolean))];
        const groupControl = (row,index) => {
            const choices=[...new Set([...(categories.length?categories:['Alimentos','Bebidas','Productos','Servicios']),'Sin categoría'])];
            const value=row.group||'Sin categoría',custom=!choices.includes(value);
            return `<label>Categoría del producto<select data-group-choice aria-controls="productGroup${index}">${choices.map(g=>`<option value="${esc(g)}" ${value===g?'selected':''}>${esc(g)}</option>`).join('')}<option value="__custom" ${custom?'selected':''}>Otra categoría…</option></select></label><label data-custom-group ${custom?'':'hidden'}>Nombre de la categoría<input id="productGroup${index}" data-group maxlength="60" value="${esc(value)}" ${custom?'required':''}></label>`;
        };
        let common = draft?.common || {branchId: previousBranch || state.data.branches[0]?.id || '', receipt: previousReceipt || '', description: old.elements.description?.value || '', reward: '', programs: selectedPurchasePrograms(old)};
        const readRows = f => [...f.querySelectorAll('[data-line]')].map(line => ({name: line.querySelector('[data-name]').value.trim(), group: line.querySelector('[data-group]').value.trim(), quantity: Number(line.querySelector('[data-quantity]').value), unitMinor: line.querySelector('[data-price]').value ? purchaseMinor(line.querySelector('[data-price]').value) : 0}));
        const gross = items => {
            const units = items.reduce((n, item) => n + item.quantity, 0);
            if (units > 500) throw new Error('El comprobante admite hasta 500 unidades. Hay ' + units + '.');
            const total = items.reduce((n, item) => n + item.quantity * item.unitMinor, 0);
            if (!Number.isSafeInteger(total) || total < 0 || total > 1000000000)
                throw new Error('El subtotal máximo por comprobante es ' + money(1000000000) + '.');
            return total;
        };
        const keep = f => { rows = [...f.querySelectorAll('[data-line]')].map(line => ({name: line.querySelector('[data-name]').value, group: line.querySelector('[data-group]').value, quantity: line.querySelector('[data-quantity]').value, priceInput: line.querySelector('[data-price]').value})); common = {branchId: f.elements.branchId.value, receipt: f.elements.receipt.value, description: f.elements.description.value, reward: f.elements.reward.value, programs: [...f.querySelectorAll('[name=program]:checked')].map(x => x.value)}; };
        async function withUpdatedDiscount(request, node, allowEdit = false) {
            try { return await request; }
            catch (issue) {
                if (node.elements.reward.value && ['CARD_CHANGED','REWARD_CHANGED','INSUFFICIENT_BALANCE','NOT_FOUND','SEPARATE_REDEMPTION'].includes(issue.code)) {
                    issue.message = 'El saldo o el premio cambió. Actualiza la tarjeta para revisar el descuento. Tus productos siguen aquí.';
                    issue.reviewAction = {label:'Actualizar saldo y descuento', allowEdit, run:() => old.refreshCustomer(node, (next, fresh) => {
                        keep(node);
                        checkout(next, fresh, {rows, common});
                    })};
                }
                throw issue;
            }
        }
        const draw = focusIndex => {
            panel.innerHTML = `<form id="productPurchase" data-require-valid><label for="checkoutBranch">Sucursal</label><select id="checkoutBranch" name="branchId" required>${options(state.data.branches, common.branchId)}</select>${purchaseDescriptionField(common.description)}${field('receipt', 'N.º de comprobante', 'text', common.receipt, 'required maxlength="100"')}${previousAmount ? '<p class="small">El monto escrito pasó al primer producto. Puedes ajustar su precio antes de confirmar.</p>' : ''}<datalist id="productGroups">${categories.map(g => `<option value="${esc(g)}">`).join('')}</datalist>${rows.map((r, i) => `<fieldset data-line><legend>Producto ${i + 1}</legend><label>Producto o servicio<input data-name required maxlength="100" value="${esc(r.name)}"></label>${groupControl(r,i)}<div class="row"><label>Cantidad<input data-quantity type="number" min="1" max="100" required value="${r.quantity}"></label>${purchaseAmountField('linePrice' + i, 'Precio por unidad', r.priceInput ?? (r.unitMinor ? r.unitMinor / 100 : ''), 'data-price')}</div>${rows.length > 1 ? `<button type="button" class="quiet" data-remove="${i}">Quitar producto</button>` : ''}</fieldset>`).join('')}<button type="button" class="quiet" id="addProduct" ${rows.length >= 30 ? 'disabled' : ''}>Añadir producto</button>${purchasePromotionSelection(common.programs)}${select('reward', 'Premio para aplicar en esta compra', [['', 'Sin canje'], ...rewards.map(r => [r.id, r.name])], common.reward)}<p id="purchaseRewardDetails" class="counter-selected-benefit" hidden></p><div id="purchaseConsent"><label class="check"><input name="verified" type="checkbox">Verifiqué al titular.</label><label class="check"><input name="confirmed" type="checkbox">El cliente pidió este premio y acepta usar el saldo de esta promoción.</label></div><div class="checkout-subtotal"><span>Subtotal</span><strong id="checkoutSubtotal" role="status" aria-atomic="true"></strong><small>El descuento se calcula al revisar la compra.</small></div><button>Revisar total y descuento</button></form><div id="receiptReview"></div>`;
            const f = panel.querySelector('form'); let revision = 0;
            bindPurchasePromotionSelection(f);
            f.querySelectorAll('[data-group-choice]').forEach(select=>select.onchange=()=>{
                const line=select.closest('[data-line]'),input=line.querySelector('[data-group]'),custom=select.value==='__custom';
                line.querySelector('[data-custom-group]').hidden=!custom;input.required=custom;
                input.value=custom?'':select.value;if(custom)input.focus();
                input.dispatchEvent(new Event('input',{bubbles:true}));
            });
            const consent = () => {
                const reward = rewards.find(r => r.id === f.elements.reward.value), enabled = Boolean(reward);
                panel.querySelector('#purchaseConsent').hidden = !enabled; f.elements.verified.required = f.elements.confirmed.required = enabled;
                const detail = panel.querySelector('#purchaseRewardDetails'); detail.hidden = !enabled;
                detail.textContent = reward?.benefitText || (enabled ? 'Revisa los productos elegibles antes de confirmar el descuento.' : '');
            };
            const output = panel.querySelector('#checkoutSubtotal');
            const subtotal = () => {
                let message, valid = true;
                try { message = money(gross(readRows(f))); }
                catch (issue) { message = issue.message; valid = false; }
                if (output.textContent !== message) output.textContent = message;
                return valid;
            };
            f.addEventListener('input', subtotal); f.addEventListener('change', subtotal); subtotal();
            consent(); f.elements.reward.onchange = () => { f.elements.verified.checked = f.elements.confirmed.checked = false; consent(); };
            f.addEventListener('input', () => { revision++; panel.querySelector('#receiptReview').replaceChildren(); });
            f.addEventListener('change', () => { revision++; panel.querySelector('#receiptReview').replaceChildren(); });
            panel.querySelector('#addProduct').onclick = () => { keep(f); rows.push({name: '', group: '', quantity: 1, unitMinor: 0}); draw(rows.length-1); };
            panel.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { keep(f); const index = Number(b.dataset.remove); rows.splice(index, 1); draw(Math.min(index, rows.length-1)); });
            form('productPurchase', async (v, node) => {
                const ticket = revision; const items = readRows(node); const reward = rewards.find(r => r.id === v.reward);
                const payload = {memberId: member.member.id, branchId: v.branchId, receipt: v.receipt, description: v.description?.trim() || undefined, currency: state.data.business.currency, amountMinor: gross(items), items, programIds: selectedPurchasePrograms(node), rewardId: reward?.id || null, expectedRevision: member.member.revision, expectedRewardVersion: reward?.version || null, identityVerified: v.verified === 'on', customerConfirmed: v.confirmed === 'on'};
                const quote = await withUpdatedDiscount(api('/api/staff/purchases/quote', payload), node, true);
                if (ticket !== revision || !node.isConnected) return;
                payload.amountMinor = quote.amountMinor;
                if (quote.earningReview) payload.expectedEarningReview = quote.earningReview;
                const review = panel.querySelector('#receiptReview');
                review.innerHTML = `<section class="panel"><h3>Confirmar compra</h3><p>Productos: ${money(quote.grossMinor)}<br>Descuento: ${money(quote.discountMinor)}<br><strong>Total pagado: ${money(quote.amountMinor)}</strong></p>${purchaseReference(payload, undefined, quote.description)}${quote.rewardName ? `<p>Premio: ${esc(quote.rewardName)}</p>` : ''}${purchasePromotionReview(payload.programIds)}${purchaseEarningReview(quote)}<p>Confirma cuando el cobro o la entrega estén realizados en caja.</p><form id="finishPurchase" data-counter-commit="purchase"><button>${payload.rewardId ? 'Guardar compra y canje' : 'Guardar compra'}</button></form></section>`;
                focusCounterReview(review);
                form('finishPurchase', async (_, confirm) => {
                    if (ticket !== revision) throw new Error('La compra cambió. Revisa el total otra vez.');
                    const result = await withUpdatedDiscount(saveReviewedPurchase(node, payload), node);
                    if (!node.isConnected || state.member !== member) return;
                    showSavedPurchase(old, member.member.name, payload, result); notice('Comprobante guardado.');
                });
            }, subtotal);
            if (focusIndex !== undefined) f.querySelectorAll('[data-name]')[focusIndex]?.focus();
        };
        draw();
        if (draft) {
            const status = document.createElement('p');
            status.className = 'counter-selected-benefit'; status.tabIndex = -1; status.setAttribute('role','status');
            status.textContent = rewards.some(r => r.id === draft.common.reward)
                ? 'Saldo actualizado. Revisa el descuento y confirma de nuevo con el cliente.'
                : 'El premio anterior ya no está disponible. Revisa el total o elige otro premio.';
            panel.prepend(status);
            panel.querySelector('[name=receipt]').dispatchEvent(new Event('input',{bubbles:true}));
            status.focus();
        }
    }
    enhancePurchase();
    enhanceCounterRewards();
}

function renderSales() {
    const d = state.data; state.member = null;
    const content = document.querySelector('#content');
    content.innerHTML = `<ol class="counter-steps" aria-label="Pasos de caja">
        <li data-counter-step="1" class="current" aria-current="step"><span>1</span>Cliente</li>
        <li data-counter-step="2"><span>2</span>Operación</li><li data-counter-step="3"><span>3</span>Recibo</li></ol>
        <section class="panel lookup-panel" aria-label="Identificar al cliente">
            <section class="counter-scan" aria-labelledby="scanTitle">
                <div class="counter-scan-title"><span class="scan-mark" aria-hidden="true"></span><h2 id="scanTitle">Tarjeta Wallet</h2></div>
                <p>Pide al cliente que muestre el QR de su tarjeta.</p>
                <button type="button" id="scanWallet" aria-controls="scannerMount" aria-expanded="false" aria-label="Escanear QR con cámara">Escanear QR</button>
                <div id="scannerMount"></div>
            </section>
            <section class="counter-manual" aria-labelledby="lookupTitle">
                <h2 id="lookupTitle">Búsqueda manual</h2>
                <form id="lookup"><div class="lookup-method"><label for="kind">Buscar por</label>
                    <select id="kind" name="kind"><option value="document">Cédula</option><option value="name">Nombre</option><option value="cardCode">Código de tarjeta</option></select></div>
                    <div class="lookup-entry"><label for="value">Cédula del cliente</label>
                    <input id="value" name="value" type="text" enterkeyhint="search" required autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="lookupHint">
                    <small id="lookupHint"></small></div>
                    <div class="lookup-actions">
                      <button id="findCustomer" disabled>Buscar cliente</button>
                      <button id="clearLookup" type="button" class="quiet" aria-label="Limpiar búsqueda" hidden>Limpiar</button>
                    </div>
                </form>
            </section>
        </section><div id="found"></div>
        <details class="panel counter-legacy"><summary>Confirmar un código de canje anterior</summary>
            <p>Usa esta opción si el cliente ya tiene un código de reserva.</p>
            <form id="confirm" data-require-valid data-counter-commit="redemption">${field('token','Código de canje anterior','text','','required maxlength="128" autocomplete="off"')}
                <label for="legacyBranch">Sucursal</label><select id="legacyBranch" name="branchId" required>${options(d.branches, d.branchId)}</select><button disabled>Confirmar entrega</button>
            </form></details>`;
    const legacy = content.querySelector('.counter-legacy');
    if (d.role !== 'OWNER' && d.permissions?.rewards === false) legacy.hidden = true;
    const lookup = content.querySelector('#lookup'), lookupInput = lookup.elements.value, lookupKind = lookup.elements.kind;
    const scanButton = content.querySelector('#scanWallet'), mount = content.querySelector('#scannerMount');
    const findButton = content.querySelector('#findCustomer');
    const clearButton=content.querySelector('#clearLookup');
    const settings = {
        document: ['Cédula del cliente', 'Escribe el documento completo.', 'numeric', 128],
        name: ['Nombre del cliente', 'Escribe al menos dos letras y elige al cliente por la terminación de su tarjeta.', 'text', 100],
        cardCode: ['Código de la tarjeta', 'Pega el código completo o usa un lector USB.', 'text', 128],
        memberId: ['Cliente seleccionado', 'Puedes cambiar el método de búsqueda.', 'text', 128]
    };
    function guide() {
        const kind=lookupKind.value,value=lookupInput.value.trim();
        const warning=value&&!counterLookupReady(lookup);
        clearButton.hidden=!lookupInput.value;
        let text=settings[kind][1];
        if(warning){
            if(kind==='name')text='Escribe al menos dos letras.';
            if(kind==='document')text=/[^a-zA-Z0-9-]/.test(value)?'Revisa el documento o elige «Código de tarjeta».':'Falta parte del documento. Revisa los datos.';
            if(kind==='cardCode')text='El código no puede contener espacios.';
        }else if(value&&kind==='name')text='Comprueba la terminación de la tarjeta antes de elegir.';
        else if(value&&kind==='document'&&value.length===43)text='Se buscará por código de tarjeta.';
        lookup.querySelector('#lookupHint').textContent=text;
    }
    function showMethod() {
        const [label,, mode, limit] = settings[lookupKind.value];
        lookup.querySelector('label[for=value]').textContent = label;
        guide();
        lookupInput.inputMode = mode; lookupInput.maxLength = limit;
        findButton.textContent = lookupKind.value === 'name' ? 'Ver coincidencias' : 'Buscar cliente';
    }
    function readCard(code, fromCamera) {
        if (!lookup.isConnected || lookup.getAttribute('aria-busy') === 'true') return;
        lookupKind.value = 'cardCode'; showMethod(); lookupInput.value = code;
        if (fromCamera) lookup.dataset.fromCamera = 'true'; else delete lookup.dataset.fromCamera;
        lookupInput.dispatchEvent(new Event('input', {bubbles:true})); lookup.requestSubmit();
    }
    const suggestions = attachPredictiveSearch(lookupInput, {
        enabled: () => lookupKind.value === 'name',
        load: async (q,signal) => (await api('/api/staff/member-suggestions?q=' + encodeURIComponent(q),undefined,'GET',null,signal)).items,
        label: row => row.name, description: row => 'Tarjeta · ' + row.cardCode.slice(-6),
        choose: row => readCard(row.cardCode, false)
    });
    showMethod();
    lookupInput.addEventListener('input', e => {
        if (e.isTrusted) delete lookup.dataset.fromCamera;
        guide();
    });
    clearButton.onclick = () => {
        if (lookup.getAttribute('aria-busy') === 'true') return;
        delete lookup.dataset.fromCamera;
        delete lookup.dataset.recovery;
        if (lookupKind.value==='memberId') {
            lookupKind.value='document';
            lookupKind.dispatchEvent(new Event('change',{bubbles:true}));
            return;
        }
        lookupInput.value='';
        lookupInput.dispatchEvent(new Event('input',{bubbles:true}));
        lookupInput.focus();
    };
    lookupKind.addEventListener('change', () => {
        suggestions.clear(); delete lookup.dataset.fromCamera; lookupInput.value = ''; showMethod(); lookupInput.focus();
    });
    lookup.addEventListener('submit', e => {
        if (!counterLookupReady(lookup) || lookup.getAttribute('aria-busy') === 'true') { e.preventDefault(); e.stopImmediatePropagation(); return; }
        window.stopComebackScanner?.(); mount.replaceChildren();
        if (lookupKind.value === 'name') {
            e.preventDefault(); e.stopImmediatePropagation(); lookupInput.focus(); suggestions.searchNow();
        }
    }, true);
    const manual = () => {
        if (!lookup.isConnected) return;
        lookupKind.value = 'document'; lookupKind.dispatchEvent(new Event('change', {bubbles:true}));
    };
    scanButton.onclick = () => {
        if (content.querySelector('form[aria-busy="true"]')) return;
        suggestions.clear(); legacy.open = false;
        window.startComebackScanner(mount, code => readCard(code, true), {trigger:scanButton, manual});
    };
    form('lookup', async (data, lookupForm) => {
        state.member = null;
        content.querySelector('#found').replaceChildren();
        const value = data.value.trim();
        const kind = data.kind === 'document' && /^[A-Za-z0-9_-]{43}$/.test(value) ? 'cardCode' : data.kind;
        const session = state.token;
        let m;
        try { m = await api('/api/staff/members/lookup', {[kind]: value}); }
        catch (issue) {
            if (issue.status === 404) throw new Error('Cliente no encontrado en este negocio. Revisa el dato o busca por nombre.');
            throw issue;
        }
        if (!content.isConnected || !lookupForm.isConnected || session !== state.token) return;
        showCustomer(m, lookupForm);
    }, counterLookupReady);
    function showCustomer(m, lookupForm, restorePurchase, selectedBranch = d.branchId) {
        state.member = m; counterStep(2); content.querySelector('.lookup-panel').hidden = true; legacy.hidden = true;
        const availableRewards = counterRewards(m).map(item => item.reward).filter(reward => !reward.benefit);
        const found = content.querySelector('#found');
        found.dataset.fromCamera = String(lookupForm.dataset.fromCamera === 'true');
        found.innerHTML = `<section class="panel customer-counter"><div class="counter-customer-heading"><div><span class="eyebrow">Cliente en caja</span><h2>${esc(m.member.name)}</h2></div><button type="button" class="quiet" id="changeCustomer">Cambiar cliente</button></div>${d.walletAccess?.effectiveState && d.walletAccess.effectiveState !== 'ACTIVE' ? '' : counterRewardSummary(m,d.business)}${m.balances.length ? `<details class="counter-wallet-balances"><summary>Ver saldos por promoción</summary><ul>${m.balances.map(b => `<li>${esc(b.name)} · ${esc(rewardUnits(b.available, b.kind, d.business.currency))}</li>`).join('')}</ul></details>` : '<p>Su primera compra empieza aquí.</p>'}${d.role === 'OWNER' ? '<div class="wallet-recovery-callout"><div><strong>Apple y Google Wallet</strong><p>¿No se actualiza o cambió de teléfono?</p></div><button type="button" id="openWalletRecovery" aria-expanded="false" aria-controls="walletRecoveryPanel">Actualizar o recuperar esta tarjeta</button></div><section id="walletRecoveryPanel" class="wallet-recovery-panel" aria-labelledby="walletRecoveryTitle" hidden><div class="counter-customer-heading"><h3 id="walletRecoveryTitle">Actualizar o recuperar esta tarjeta</h3><button type="button" class="quiet" id="closeWalletRecovery">Cerrar ayuda</button></div><p>Si aún ve su tarjeta en otro equipo, puede usar <b>Ajustes → Vincular dispositivo</b> en Lúmina Wallet.</p><p>Para recuperarla, verifica al titular y genera el QR. El cliente debe escanearlo con su teléfono, confirmar la recuperación y pulsar <b>Guardar en Lúmina Wallet</b>.</p><p>Al confirmar, la tarjeta se retira de Lúmina Wallet en los equipos anteriores. Se conservan los saldos, los movimientos y los pases de Apple Wallet y Google Wallet.</p><form id="restoreIssue" data-require-valid><label for="restoreReason">Qué necesita el cliente</label><select id="restoreReason" name="reason"><option value="CONNECTION_REPAIR">Su tarjeta no se actualiza</option><option value="DEVICE_CHANGE">Cambió o perdió el teléfono</option><option value="REMOVED_CARD">Borró la tarjeta</option></select><label class="check"><input name="identityVerified" type="checkbox" required>Verifiqué presencialmente la identidad del titular.</label><button>Generar QR de actualización o recuperación</button></form><div id="restoreResult" aria-live="polite"></div></section>' : ''}<div class="counter-modes" role="group" aria-label="Qué deseas hacer"><button type="button" data-counter-mode="purchase" aria-pressed="true">Registrar compra</button><button type="button" data-counter-mode="redemption" aria-pressed="false">Canjear un premio</button></div><div class="counter-operation"><section id="counterPurchase"><h3>Registrar compra</h3><form id="purchase" data-require-valid><label for="purchaseBranch">Sucursal</label><select id="purchaseBranch" name="branchId" required>${options(d.branches, selectedBranch)}</select>${purchaseDescriptionField()}${field('receipt', 'N.º de comprobante', 'text', '', 'required maxlength="100"')}${purchaseAmountField('amount', 'Total pagado (' + esc(d.business.currency) + ')')}${purchasePromotionSelection()}<button>Revisar compra</button></form><div id="purchaseReview"></div></section><section id="counterRedemption" hidden><h3>Canjear un premio</h3><p>El cliente presenta su tarjeta y solicita el premio. No necesita abrir la web.</p><form id="counterChoose" data-require-valid><label for="rewardId">Premio</label><select id="rewardId" name="rewardId" required>${availableRewards.map(r => `<option value="${esc(r.id)}" ${(m.balances.find(b => b.programId === r.programId)?.available || 0) < r.cost ? 'disabled' : ''}>${esc(r.name)} · ${rewardCost(r, m.balances)}</option>`).join('')}</select><label for="counterBranch">Sucursal</label><select id="counterBranch" name="branchId" required>${options(d.branches, selectedBranch)}</select><button ${availableRewards.some(r => (m.balances.find(b => b.programId === r.programId)?.available || 0) >= r.cost) ? '' : 'disabled'}>Revisar canje</button></form><div id="counterReview"></div></section></div></section>`;;
        const customerTitle = found.querySelector('.counter-customer-heading h2');
        customerTitle.tabIndex = -1; customerTitle.focus();
        const customerCard = found.querySelector('.customer-counter');
        for (const extra of customerCard.querySelectorAll('.wallet-recovery-callout,.wallet-recovery-panel')) customerCard.append(extra);
        const recoveryButton = found.querySelector('#openWalletRecovery'), recoveryPanel = found.querySelector('#walletRecoveryPanel');
        const showRecovery = show => {
            if (!recoveryPanel || content.querySelector('form[aria-busy="true"]')) return;
            recoveryPanel.hidden = !show; recoveryButton.setAttribute('aria-expanded', String(show));
            if (show) { recoveryPanel.scrollIntoView({block: 'nearest'}); found.querySelector('#restoreReason').focus(); }
            else recoveryButton.focus();
        };
        recoveryButton?.addEventListener('click', () => showRecovery(recoveryPanel.hidden));
        found.querySelector('#closeWalletRecovery')?.addEventListener('click', () => showRecovery(false));
        if (lookupForm.dataset.recovery === m.member.id) {
            delete lookupForm.dataset.recovery;
            // Wait for the read-only lookup form to release its busy guard.
            setTimeout(() => { if (found.isConnected && state.member?.member.id === m.member.id) showRecovery(true); }, 0);
        }
        action('changeCustomer', () => {
            if (content.querySelector('form[aria-busy="true"]')) { notice('Espera a que termine la operación.'); return; }
            renderSales(); document.querySelector(found.dataset.fromCamera === 'true' ? '#scanWallet' : '#value')?.focus();
        });
        found.querySelectorAll('[data-counter-mode]').forEach(button => button.onclick = () => {
            if (content.querySelector('form[aria-busy="true"]')) { notice('Espera a que termine la operación.'); return; }
            const purchase = button.dataset.counterMode === 'purchase';
            if (d.role !== 'OWNER' && (purchase ? d.permissions?.purchases === false : d.permissions?.rewards === false)) return;
            found.querySelector('#counterPurchase').hidden = !purchase; found.querySelector('#counterRedemption').hidden = purchase;
            found.querySelectorAll('[data-counter-mode]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        });
        if (!availableRewards.some(r => (m.balances.find(b => b.programId === r.programId)?.available || 0) >= r.cost)) {
            const help = document.createElement('p'); help.className = 'empty-reward'; help.textContent = 'No hay premios de entrega directa con saldo suficiente. Los descuentos en productos se revisan al registrar la compra.';
            found.querySelector('#counterChoose').before(help);
        }
        if(d.role!=='OWNER' && d.permissions){
            const allowedPurchase=d.permissions.purchases!==false,allowedReward=d.permissions.rewards!==false;
            found.querySelector('[data-counter-mode="purchase"]').hidden=!allowedPurchase;
            found.querySelector('[data-counter-mode="redemption"]').hidden=!allowedReward;
            found.querySelector('#counterPurchase').hidden=!allowedPurchase;
            found.querySelector('#counterRedemption').hidden=allowedPurchase||!allowedReward;
            found.querySelectorAll('[data-counter-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.counterMode===(allowedPurchase?'purchase':'redemption'))));
            if(!allowedPurchase||!allowedReward){const note=document.createElement('p');note.className='commercial-note';note.textContent=allowedPurchase?'Tu acceso permite registrar compras. Los premios y descuentos requieren otro usuario autorizado.':'Tu acceso permite entregar premios directos. Registrar compras o aplicar un descuento en una compra requiere otro usuario autorizado.';found.querySelector('.counter-modes').before(note);}
        }
        const purchaseForm = found.querySelector('#purchase');
        purchaseForm.showReceipt = (title, body, result, branchId, customerCopy) =>
            counterReceipt(title, body, result.walletReward, fresh => {
                showCustomer(fresh, lookupForm, undefined, branchId);
                const heading = found.querySelector('#counterWalletReward') || found.querySelector('.counter-customer-heading h2');
                heading.tabIndex = -1; heading.focus();
            }, customerCopy);
        purchaseForm.refreshCustomer = async (source, restore) => {
            if (!source.isConnected || state.member !== m) return;
            const session = state.token;
            source.setAttribute('aria-busy', 'true'); customerCard.inert = true;
            try {
                const fresh = await lookupCounterCard(m.member);
                if (!source.isConnected || session !== state.token || state.member !== m) return;
                showCustomer(fresh, lookupForm, restore);
            } finally { customerCard.inert = false; source.removeAttribute('aria-busy'); }
        };
        bindPurchasePromotionSelection(purchaseForm);
        let purchaseRevision = 0;
        const clearPurchaseReview = () => { purchaseRevision++; found.querySelector('#purchaseReview')?.replaceChildren(); };
        purchaseForm.addEventListener('input', clearPurchaseReview);
        purchaseForm.addEventListener('change', clearPurchaseReview);
        form('purchase', async (p, f) => {
            const ticket = purchaseRevision;
            const payload = {memberId: m.member.id, branchId: p.branchId, receipt: p.receipt, description: p.description?.trim() || undefined, amountMinor: purchaseMinor(p.amount), currency: d.business.currency, programIds: selectedPurchasePrograms(f)};
            const quote = await api('/api/staff/purchases/quote', payload);
            if (ticket !== purchaseRevision || !f.isConnected) return;
            if (quote.earningReview) payload.expectedEarningReview = quote.earningReview;
            const review = found.querySelector('#purchaseReview');
            review.innerHTML = `<section class="panel purchase-confirmation"><h3>Confirmar compra</h3><p>${esc(m.member.name)} · <strong>${(quote.amountMinor / 100).toFixed(2)} ${esc(d.business.currency)}</strong></p>${purchaseReference(payload, undefined, quote.description)}${purchasePromotionReview(payload.programIds)}${purchaseEarningReview(quote)}<p>Confirma cuando el cobro esté realizado en caja.</p><form id="finishSimplePurchase" data-counter-commit="purchase"><button>Guardar compra</button></form></section>`;
            focusCounterReview(review);
            form('finishSimplePurchase', async () => {
                if (ticket !== purchaseRevision || !f.isConnected) throw new Error('La compra cambió. Revisa el total otra vez.');
                const r = await saveReviewedPurchase(f, payload);
                if (!f.isConnected || state.member !== m) return;
                showSavedPurchase(purchaseForm, m.member.name, payload, r);
                notice('Compra registrada una sola vez.');
            });
        });
        let counterRevision = 0;
        const clearCounterReview = () => { counterRevision++; found.querySelector('#counterReview').replaceChildren(); };
        found.querySelector('#counterChoose').addEventListener('input', clearCounterReview);
        found.querySelector('#counterChoose').addEventListener('change', clearCounterReview);
        form('counterChoose', async p => {
            const ticket = counterRevision;
            const reward = availableRewards.find(r => r.id === p.rewardId);
            if (!reward) throw new Error('Selecciona un premio disponible.');
            const payload = {memberId: m.member.id, branchId: p.branchId, rewardId: reward.id, expectedRevision: m.member.revision, expectedRewardVersion: reward.version, identityVerified: true, customerConfirmed: true};
            const review = document.querySelector('#counterReview');
            review.innerHTML = `<hr><h3>Confirmar ${esc(reward.name)}</h3><p>${esc(m.member.name)} · ${rewardCost(reward, m.balances)} · ${esc(d.branches.find(b => b.id === p.branchId)?.name)}</p>${redemptionPreview(m,reward,d.business.currency)}<p>El saldo se descontará al confirmar. Entrega el premio solo después de ver el recibo.</p><form id="counterConfirm" data-require-valid data-counter-commit="redemption"><label class="check"><input type="checkbox" name="identityVerified" required>Verifiqué al titular de la tarjeta.</label><label class="check"><input type="checkbox" name="customerConfirmed" required>El cliente solicitó este premio y acepta el descuento.</label><button>Confirmar canje y descontar</button></form>`;
            focusCounterReview(review);
            form('counterConfirm', async (confirmation, f) => {
                if (ticket !== counterRevision || !f.isConnected) throw new Error('El premio o la sucursal cambió. Revisa el canje otra vez.');
                if (confirmation.identityVerified !== 'on' || confirmation.customerConfirmed !== 'on') throw new Error('Falta la confirmación del titular.');
                let r;
                try { r = await api('/api/staff/counter-redemptions', payload, 'POST', operationKey(found.querySelector('#counterChoose'), payload)); }
                catch (issue) {
                    if (['CARD_CHANGED','REWARD_CHANGED','INSUFFICIENT_BALANCE'].includes(issue.code)) {
                        issue.message = 'El saldo o el premio cambió. Consulta la tarjeta actualizada antes de preparar el canje.';
                        issue.reviewAction = {label:'Actualizar saldo y premios', run:() => window.loyaltyOperationLeave(() => {
                            if (!lookupForm.isConnected || state.member !== m || document.querySelector('form[aria-busy="true"]')) return;
                            content.querySelector('.lookup-panel').hidden = false; counterStep(1); lookupForm.requestSubmit();
                        })};
                    }
                    throw issue;
                }
                if (!f.isConnected || state.member !== m) return;
                purchaseForm.showReceipt(r.replayed ? 'Canje ya confirmado: no entregues otro premio' : 'Canje confirmado', `<p>${esc(r.name)} · ${esc(m.member.name)}</p><p>${r.replayed ? 'Este recibo corresponde a la entrega anterior. Comprueba si ya entregaste el premio.' : 'Ya puedes entregar el premio. El saldo se descontó una sola vez.'}</p><p class="small">Recibo único: ${esc(r.receipt)}</p>`, r, payload.branchId);
                notice(r.replayed ? 'Recibo recuperado. No repitas la entrega.' : 'Canje confirmado.');
            });
        });;
        let recoveryExpiry;
        form('restoreIssue', async (p, f) => {
            clearInterval(recoveryExpiry);
            const started = Date.now(), session = state.token;
            found.querySelector('#restoreResult').replaceChildren();
            const r = await api('/api/staff/wallet/restore', {memberId: m.member.id, reason: p.reason, identityVerified: p.identityVerified === 'on'});
            if (!f.isConnected || state.token !== session) return;
            if (Date.now() >= started + 300000) throw new Error('El enlace venció mientras se preparaba. Verifica al titular e inténtalo otra vez.');
            const target = found.querySelector('#restoreResult');
            const url = new URL(r.path, location.origin);
            if (url.origin !== location.origin || !url.pathname.startsWith('/join/')) throw new Error('Enlace de recuperación inválido.');
            target.replaceChildren();
            const link = document.createElement('a'); link.href = url.href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'Abrir recuperación de la tarjeta'; link.className = 'button'; target.append(link);
            f.elements.identityVerified.checked = false;
            const timer = document.createElement('p'); timer.className = 'recovery-expiry'; target.append(timer);
            const tick = () => {
                if (!target.isConnected || state.token !== session) { clearInterval(recoveryExpiry); target.replaceChildren(); return; }
                const seconds = Math.max(0, Math.ceil((started + 300000 - Date.now()) / 1000));
                if (!seconds) { clearInterval(recoveryExpiry); target.textContent = 'El enlace venció. Verifica al titular para generar uno nuevo de la misma tarjeta.'; return; }
                timer.textContent = `QR de un solo uso · vence en ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            }; tick(); recoveryExpiry = setInterval(tick, 1000);
            link.addEventListener('click', e => { if (Date.now() >= started + 300000 || state.token !== session) { e.preventDefault(); tick(); } });
            const hint = document.createElement('p'); hint.textContent = 'Muestra el QR solo al titular que verificaste. Debe abrirlo en su propio teléfono. Vence en cinco minutos y se usa una sola vez.'; target.append(hint);
            if (r.qrData) {
                const bytes = Uint8Array.from(atob(r.qrData), ch => ch.charCodeAt(0));
                const image = document.createElement('img'); image.className = 'qr'; image.alt = 'QR temporal para recuperar la tarjeta';
                const source = URL.createObjectURL(new Blob([bytes], {type: 'image/png'})); image.onload = () => URL.revokeObjectURL(source); image.src = source; target.prepend(image);
            }
        });
        restorePurchase?.(purchaseForm, m);
        mountCounterDetails(customerCard, m);
    }
    form('confirm', async (p, f) => {
        const payload = {token: p.token.trim(), branchId: p.branchId};
        const r = await api('/api/staff/redemptions/confirm', payload, 'POST', operationKey(f, payload));
        if (!f.isConnected) return;
        counterReceipt(r.replayed ? 'Este canje ya estaba confirmado' : 'Entrega confirmada', `<p>${esc(r.name)}</p><p>${r.replayed ? 'Comprueba si ya entregaste este premio.' : 'Ya puedes entregar el premio.'}</p><p class="small">Recibo único: ${esc(r.receipt)}</p>`);
    }, f => f.elements.token.value.trim().length >= 32);
}
function renderPrograms(edit=null){const list=state.data.programs, p=edit?.config||{};const w=p.window||{};const b=p.bonuses?.[0];document.querySelector('#content').innerHTML=`<div class="grid"><section class="panel"><h2>${edit?'Editar promoción':'Crear promoción'}</h2><form id="program">${field('name','Nombre','text',p.name||'','required maxlength="120"')}<label>Qué acumula el cliente</label><select name="kind" ${edit?'disabled':''}>${Object.entries(kinds).map(([k,v])=>`<option value="${k}" ${p.kind===k?'selected':''}>${v}</option>`).join('')}</select><div data-kind="POINTS" class="row"><div>${field('unitAmount','Por cada monto de compra ('+esc(state.data.business.currency)+')','number',(p.unitMinor||100)/100,'min="0.01" step="any" data-money required')}</div><div>${field('pointsPerUnit','Puntos que acumula','number',p.pointsPerUnit||1,'min="1" required')}</div></div><div data-kind="CASHBACK">${field('cashback','Cashback (%)','number',(p.cashbackBps||500)/100,'min="0.01" max="100" step="0.01" required')}</div><div data-kind="STAMPS">${field('stampsPerPurchase','Sellos por compra','number',p.stampsPerPurchase||1,'min="1" max="100" required')}</div>${field('minimumAmount','Compra mínima ('+esc(state.data.business.currency)+')','number',(p.minimumSpendMinor||1)/100,'min="0.01" step="any" data-money required')}<p class="small">Cashback es saldo promocional para canjear. Los sellos se cuentan por compra registrada.</p><details ${edit?'open':''}><summary>Fechas, horarios y sucursales</summary><p class="small">Zona horaria: ${esc(state.data.business.timezone)}. Todas las fechas y horas corresponden a la zona del negocio.</p>${field('startsAt','Disponible desde','datetime-local',localDateTime(w.startsAt))}${field('endsAt','Finaliza el','datetime-local',localDateTime(w.endsAt))}<div class="row"><div>${field('localStart','Desde','time',w.localStart||'')}</div><div>${field('localEnd','Hasta','time',w.localEnd||'')}</div></div>${field('weekdays','Días: lunes=1, domingo=7','text',(w.weekdays||[1,2,3,4,5,6,7]).join(','),'required')}<label>Aplicar en sucursales (sin selección: todas)</label><select name="branches" multiple>${options(state.data.branches)}</select>${field('multiplier','Multiplicador de puntos / saldo / sellos','number',b?.multiplier||1,'min="1" max="10" required')}<p class="small">El multiplicador aplica durante esta promoción. Para bonos con horarios independientes, esta primera versión dispone de la API.</p></details><label class="check"><input name="active" type="checkbox" ${p.active!==false?'checked':''}>Promoción activa</label><button>${edit?'Guardar nueva versión':'Crear promoción'}</button></form></section><section class="panel"><h2>Promociones del negocio</h2><p>Al editar una promoción, las compras anteriores conservan sus reglas y sus saldos.</p><div class="list">${list.length?list.map(x=>`<div><span class="tag">${esc(kinds[x.config.kind])} · v${x.version}</span><h3>${esc(x.config.name)}</h3><p>${x.config.active?'Activa':'Pausada'}</p><button class="quiet" data-edit="${esc(x.id)}">Editar</button></div>`).join(''):'<p class="empty">Crea tu primera promoción.</p>'}</div></section></div>`;
 const typeSelect=document.querySelector('[name=kind]');const showKind=()=>document.querySelectorAll('[data-kind]').forEach(el=>el.style.display=el.dataset.kind===typeSelect.value?'':'none');typeSelect.onchange=showKind;showKind();
 if(edit){const s=document.querySelector('[name=branches]');[...s.options].forEach(o=>o.selected=(p.branchIds||[]).includes(o.value))}
 document.querySelectorAll('[data-edit]').forEach(btn=>btn.onclick=()=>{const target=list.find(x=>x.id===btn.dataset.edit);if(target.config.bonuses.length>1||target.config.bonuses.some(b=>b.branchIds.length||JSON.stringify(b.window)!==JSON.stringify({startsAt:null,endsAt:null,weekdays:[1,2,3,4,5,6,7],localStart:null,localEnd:null}))){notice('Esta regla contiene bonos avanzados. Edítala desde la API para conservarlos.');return}renderPrograms(target)});
 form('program',async(v,f)=>{const program={name:v.name,kind:p.kind||v.kind,active:v.active==='on',unitMinor:Math.round(Number(v.unitAmount)*100),pointsPerUnit:Number(v.pointsPerUnit),cashbackBps:Math.round(Number(v.cashback)*100),stampsPerPurchase:Number(v.stampsPerPurchase),minimumSpendMinor:Math.round(Number(v.minimumAmount)*100),branchIds:[...f.elements.branches.selectedOptions].map(o=>o.value),window:{startsAt:utcDateTime(v.startsAt),endsAt:utcDateTime(v.endsAt),weekdays:v.weekdays.split(',').map(Number),localStart:v.localStart||null,localEnd:v.localEnd||null},bonuses:Number(v.multiplier)>1?[{priority:1,multiplier:Number(v.multiplier)}]:[]};await api('/api/staff/programs'+(edit?'/'+edit.id:''),edit?{expectedVersion:edit.version,program}:program,edit?'PUT':'POST');notice('Promoción guardada.');await merchant()})}
function renderRewards(edit=null){if(edit && window.LoyaltyRewardGoals){window.LoyaltyRewardGoals.open(edit,document.querySelector('[data-reward="'+edit.id+'"]'));return;}const p=edit||{};;const initialKind=state.data.programs.find(x=>x.id===(p.programId||state.data.programs[0]?.id))?.config.kind;document.querySelector('#content').innerHTML=`<div class="grid"><section class="panel"><h2>${edit?'Editar premio':'Crear premio'}</h2><p>Elige el premio y la meta de esta promoción. Cada programa conserva su propio saldo.</p><form id="reward">${field('name','Premio que entregarás','text',p.name||'','required')}<label for="rewardProgram">Promoción</label><select id="rewardProgram" name="programId" required ${edit?'disabled':''}>${options(state.data.programs.map(p=>({id:p.id,name:p.config.name})),p.programId)}</select>${field('cost',initialKind==='CASHBACK'?'Saldo necesario ('+esc(state.data.business.currency)+')':initialKind==='STAMPS'?'Sellos necesarios':'Puntos necesarios','number',p.cost?(initialKind==='CASHBACK'?p.cost/100:p.cost):9,initialKind==='CASHBACK'?'min="0.01" step="any" data-money required':'min="1" step="1" required')}<label class="check"><input name="active" type="checkbox" ${p.active!==false?'checked':''}>Disponible para canjear</label><section class="promo-wallet-model"><h3>Diseño en Wallet</h3><div id="newRewardModel" aria-live="polite"></div></section><button>Guardar premio</button></form></section><section class="panel"><h2>Premios disponibles</h2><div class="list">${state.data.rewards.map(r=>`<div><h3>${esc(r.name)}</h3><p>${r.cost} unidades · ${r.active?'Disponible':'Pausado'} · v${r.version}</p><button class="quiet" data-reward="${r.id}">Editar</button></div>`).join('')||'<p>Aún no hay premios.</p>'}</div></section></div>`;;
 const rewardProgram=document.querySelector('#rewardProgram'), rewardCost=document.querySelector('#cost');
 function showRewardModel() {
     const config = state.data.programs.find(p => p.id === rewardProgram.value)?.config;
     const raw = Number(rewardCost.value), goal = config?.kind === 'CASHBACK' ? Math.round(raw * 100) : raw;
     document.querySelector('#newRewardModel').innerHTML = walletPromotionPreview(config?.kind,goal,config?.walletProgressMode);
 }
 rewardCost.addEventListener('input',showRewardModel);
 showRewardModel();
 rewardProgram.onchange=()=>{const kind=state.data.programs.find(x=>x.id===rewardProgram.value)?.config.kind;document.querySelector('label[for=cost]').textContent=kind==='CASHBACK'?'Saldo necesario ('+state.data.business.currency+')':kind==='STAMPS'?'Sellos necesarios':'Puntos necesarios';const cost=document.querySelector('#cost');cost.min=kind==='CASHBACK'?'0.01':'1';cost.step=kind==='CASHBACK'?'any':'1';configureMoneyInput(cost,kind==='CASHBACK');showRewardModel()};
 document.querySelectorAll('[data-reward]').forEach(b=>b.onclick=()=>renderRewards(state.data.rewards.find(r=>r.id===b.dataset.reward)));
 form('reward',async v=>{const reward={programId:p.programId||v.programId,name:v.name,cost:state.data.programs.find(x=>x.id===(p.programId||v.programId))?.config.kind==='CASHBACK'?Math.round(Number(v.cost)*100):Number(v.cost),active:v.active==='on',benefit:p.benefit||null};await api('/api/staff/rewards'+(edit?'/'+edit.id:''),edit?{expectedVersion:edit.version,reward}:reward,edit?'PUT':'POST');await merchant();notice('Premio guardado.')})}
function renderBranches(){return window.LoyaltyAdministration.branches(document.querySelector('#content'),{path:'/api/staff',business:state.data.business});}

function renderJoinQR(){const slug=state.data.business.slug;document.querySelector('#content').innerHTML=`<section class="panel narrow"><h2>Invita a tus clientes</h2><p>Coloca este QR fijo en cada local. El cliente lo usa una sola vez para registrarse y añadir su tarjeta a Wallet. La misma tarjeta funciona en todas las sucursales.</p><img class="qr" alt="QR de registro" src="/api/public/${encodeURIComponent(slug)}/qr"><a class="button" href="/join/${encodeURIComponent(slug)}" target="_blank" rel="noopener">Abrir formulario</a></section>`}
function birthdayFields({staff=false,value=''}={}) {
    const prefix=staff?'customerBirth':'birth';
    const [month,day]=String(value || '').split('-');
    const options = (labels,selected) => labels.map((label,index) => {
        const number=String(index+1).padStart(2,'0');
        return '<option value="'+number+'"'+(selected===number?' selected':'')+'>'+label+'</option>';
    }).join('');
    const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    return `<div class="row birthday-pair">
        <div><label for="${prefix}Day">Día</label><select id="${prefix}Day" autocomplete="off" aria-describedby="${prefix}Hint" data-birth-day>
            <option value="">Día</option>${options(Array.from({length:31},(_,i)=>i+1),day)}
        </select></div>
        <div><label for="${prefix}Month">Mes</label><select id="${prefix}Month" autocomplete="off" aria-describedby="${prefix}Hint" data-birth-month>
            <option value="">Mes</option>${options(months,month)}
        </select></div>
    </div>
    <div class="birth-info"><small id="${prefix}Hint" role="status" data-birth-hint>Solo el día y el mes, sin año.</small>
        <button type="button" class="quiet" data-erase hidden>Borrar fecha</button></div>
    <input type="hidden" data-birthday name="${staff?'birthday':'birthMonthDay'}" value="">`;
}
function registrationOptions() {
    return `<details class="registration-optional">
        <summary><span>Cumpleaños y novedades <small>(opcional)</small><span data-choice hidden></span></span></summary>
        ${birthdayFields()}
        <label class="check"><input name="marketingConsent" type="checkbox"><span>Quiero recibir felicitaciones y novedades en mi tarjeta.</span></label>
        <p class="small">Puedes cambiar tu elección en Lúmina Wallet o pedirlo al negocio.</p>
    </details>`;
}
function bindBirthday(enroll) {
    const extra=enroll.querySelector('.registration-optional') || enroll.closest('details');
    const day=enroll.querySelector('[data-birth-day]'), month=enroll.querySelector('[data-birth-month]');
    const clear=enroll.querySelector('[data-erase]'), choice=extra.querySelector('[data-choice]');
    const hint=enroll.querySelector('[data-birth-hint]'), consent=enroll.elements.marketingConsent;
    const field=enroll.querySelector('[data-birthday]');
    function validate() {
        day.setCustomValidity('');
        month.setCustomValidity('');
        day.removeAttribute('aria-invalid');
        month.removeAttribute('aria-invalid');
        const limit=[31,29,31,30,31,30,31,31,30,31,30,31][Number(month.value)-1]||31;
        const impossible=Number(day.value)>limit;
        const empty=!day.value&&!month.value;
        const valid=day.value&&month.value&&!impossible;
        const monthName=month.selectedOptions[0]?.textContent||'';
        // The holder can choose the month first. Never replace a day silently
        // if a later month change makes it unavailable.
        for(const item of day.options)item.disabled=Number(item.value)>limit;
        clear.hidden=empty;
        field.value=valid?month.value+'-'+day.value:'';
        hint.textContent=empty?'Solo el día y el mes, sin año.':valid?Number(day.value)+' de '+monthName.toLowerCase():
            impossible?monthName+' tiene hasta '+limit+' días. Cambia el día.':month.value?'Elige el día.':'Elige el mes.';
        if(!empty&&!valid){
            const target=month.value?day:month;
            target.setCustomValidity(hint.textContent+' También puedes borrar la fecha.');
            if(impossible)target.setAttribute('aria-invalid','true');
        }
        hint.toggleAttribute('data-error',impossible);
        if(!choice)return;
        choice.textContent=[valid?hint.textContent:!empty?'Completa la fecha':'',consent.checked?'Con novedades':''].filter(Boolean).join(' · ');
        choice.hidden=!choice.textContent;
    }
    day.onchange = month.onchange = consent.onchange = validate;
    clear.onclick=()=>{
        day.value=month.value='';
        validate();
        day.focus({preventScroll:true});
    };
    enroll.addEventListener('invalid',event=>{
        if(!extra.contains(event.target))return;
        extra.open=true;
        event.target.setAttribute('aria-invalid','true');
    },true);
    validate();
}
let registrationRead=0;
function registrationLink() {
    const token=new URLSearchParams(location.hash.slice(1)).get('restore');
    if (!token) return;
    history.replaceState(null,'',location.pathname);
    if (state.token || app.querySelector('form[aria-busy=true]')) {
        notice('Termina la operación actual y vuelve a abrir el enlace de recuperación.');
        return;
    }
    app.querySelector('#incomingRecovery')?.remove();
    const enroll=app.querySelector('#enroll');
    if (enroll && (enroll.dataset.unsent || [...enroll.elements].some(item=>item.type==='checkbox'?item.checked:item.matches('input,select')&&item.value))) {
        const panel=document.createElement('dialog');
        panel.id='incomingRecovery';
        panel.setAttribute('aria-labelledby','incomingRecoveryTitle');
        panel.innerHTML=`<h2 id="incomingRecoveryTitle">¿Abrir la recuperación?</h2>
            <p>Perderás los datos de este formulario. La recuperación te pedirá confirmación antes de cambiar de dispositivo.</p>
            <button type="button" class="quiet" autofocus>Seguir con el registro</button>
            <button type="button" data-open>Ver recuperación</button>`;
        app.prepend(panel);
        panel.querySelector('button').onclick=()=>panel.close();
        panel.onclose=()=>panel.remove();
        panel.querySelector('[data-open]').onclick=()=>{panel.close();customerStart(token);};
        panel.showModal();
    } else customerStart(token);
}
async function customerStart(restoreToken) {
    const request=++registrationRead;
    app.innerHTML='<p class="narrow" role="status">Abriendo tu tarjeta…</p>';
    try {
        const d = await api(`/api/public/${encodeURIComponent(state.slug)}`);
        if (request!==registrationRead) return;
        state.business = d.business;
        state.customerPrograms = d.programs;
        // A successful registration has already committed. Never offer another join on a later read failure.
        const showCard=async()=>{
            app.innerHTML='<section class="panel narrow registration-flow"><h1>Tu registro está listo</h1><p role="status">Abriendo tu tarjeta…</p></section>';
            try { await customerCard(); }
            catch(error){app.innerHTML=`<section class="panel narrow registration-flow"><h1>Tu registro está listo</h1><p role="alert">${esc(error.message)}</p><p>Tu tarjeta ya fue creada. Reintenta para abrirla.</p><button id="retryRegisteredCard" type="button">Abrir mi tarjeta</button></section>`;document.querySelector('#retryRegisteredCard').onclick=showCard;}
        };
        if (restoreToken) {
            app.innerHTML = `<section class="panel narrow"><div class="eyebrow">${esc(d.business.name)}</div><h1>Recupera tu tarjeta</h1><p>Conservarás tus puntos, premios y movimientos en todas las sucursales.</p>
                <p id="restoreEffect">Al confirmar, esta tarjeta se retirará de Lúmina Wallet en los equipos anteriores. Tus pases de Apple Wallet o Google Wallet seguirán activos.</p>
                <p>Después pulsa <b>Guardar en Lúmina Wallet</b> en tu dispositivo.</p>
                <form id="restoreUse"><button aria-describedby="restoreEffect">Recuperar mi tarjeta</button></form>
                <p class="small">Este enlace se usa una sola vez y vence a los cinco minutos.</p>
                <details class="registration-help"><summary>¿Aún ves tu tarjeta en otro equipo?</summary>
                  <p>Para usar ambos, abre Lúmina Wallet en ese equipo y elige <b>Ajustes → Vincular dispositivo</b>. Si perdiste un teléfono, desvincúlalo en Ajustes antes de volver a guardar esta tarjeta.</p>
                  <a href="/app#settings">Abrir Ajustes de Lúmina Wallet</a></details></section>`;
            form('restoreUse', async () => {
                const r = await api(`/api/public/${encodeURIComponent(state.slug)}/restore`, {token: restoreToken});
                state.token = r.token;
                await showCard();
            });
            return;
        }
        app.innerHTML = `<section class="narrow registration-flow registration-start" aria-labelledby="registrationTitle">
            <p class="eyebrow">${esc(d.business.name)}</p>
            <h1 id="registrationTitle">Tu tarjeta de fidelidad</h1>
            <p class="registration-intro">Una tarjeta para todas las sucursales. Sin contraseña.</p>
            <ol class="registration-progress" aria-label="Tu tarjeta en dos pasos">
                <li aria-current="step"><span>1</span> Tus datos</li>
                <li><span>2</span> Guardar en Wallet</li>
            </ol>
            <section class="panel registration-panel" aria-label="Crea tu tarjeta">
                <form id="enroll">
                    ${field('name', 'Nombre y apellido', 'text', '', 'required maxlength="80" autocomplete="name" enterkeyhint="next" aria-describedby="nameError"')}
                    <small id="nameError" role="status" hidden></small>
                    ${field('document', 'Cédula o documento', 'text', '', 'required maxlength="40" autocapitalize="characters" spellcheck="false" autocomplete="off" aria-describedby="documentError" enterkeyhint="next"')}
                    <small id="documentError" role="status" hidden></small>
                    ${field('phone', 'Teléfono', 'tel', '', 'required maxlength="30" autocomplete="tel" placeholder="099 123 4567" aria-describedby="phoneHint phoneError" enterkeyhint="done"')}
                    <small id="phoneHint">Para otro país, incluye + y el código del país.</small>
                    <small id="phoneError" role="status" hidden></small>
                    <label class="check registration-consent">
                        <input name="acceptedTerms" type="checkbox" required>
                        <span>Autorizo el uso de mi nombre, cédula, teléfono y movimientos para administrar mi tarjeta y atenderme en este negocio.</span>
                    </label>
                    ${registrationOptions()}
                    <button type="submit">Crear mi tarjeta</button>
                </form>
                <details class="registration-help"><summary>Ya tengo una tarjeta</summary>
                    <p>Abre <a href="/app">Mis tarjetas en Lúmina Wallet</a>, Apple Wallet o Google Wallet. Para recuperar una tarjeta, pide al dueño del negocio que verifique tu identidad y te dé el QR de recuperación.</p>
                </details>
            </section>
        </section>`;
        const previous=window.customerWallet?.offerExisting(app.querySelector('.registration-flow'),state.slug);
        const enroll=document.querySelector('#enroll'),phoneInput=enroll.elements.phone;
        bindBirthday(enroll);
        function feedback(field,message='') {
            const error=enroll.querySelector('#'+field.id+'Error');
            field.setCustomValidity(message);
            if(message)field.setAttribute('aria-invalid','true');
            else field.removeAttribute('aria-invalid');
            error.hidden=!message;
            error.textContent=message;
        }
        function validate(field) {
            const value=field.value.trim();
            let message='';
            if(field===phoneInput){
                try {contactPhone(value);}
                catch(error){message=error.message;}
            } else if(field.name==='document'){
                if(!/^[A-Z0-9-]{5,40}$/.test(value.toUpperCase()))
                    message='Usa entre 5 y 40 letras, números o guiones, sin espacios.';
            } else if(!value) message='Escribe tu nombre.';
            feedback(field,message);
        }
        const fields=[enroll.elements.name,enroll.elements.document,phoneInput];
        for(const field of fields){
            field.addEventListener('input',()=>feedback(field));
            field.addEventListener('blur',()=>{if(field.value)validate(field);});
            field.addEventListener('invalid',()=>validate(field));
        }
        enroll.addEventListener('submit',event=>{
            fields.forEach(validate);
            const invalid=fields.find(field=>!field.validity.valid);
            if(!invalid)return;
            event.preventDefault();
            event.stopImmediatePropagation();
            invalid.reportValidity();
        });
        form('enroll', async v => {
            // A known card opens directly. Never race its lookup with a new registration.
            if (await previous || !enroll.isConnected || request!==registrationRead) return;
            const r = await api(`/api/public/${encodeURIComponent(state.slug)}/join`, {
                name: v.name, document: v.document, phone: contactPhone(v.phone), acceptedTerms: v.acceptedTerms === 'on',
                preferences: {birthday: v.birthMonthDay || null, marketingConsent: v.marketingConsent === 'on'}
            });
            state.token = r.token;
            await showCard();
        });
    } catch (e) {
        if (request!==registrationRead) return;
        app.innerHTML = `<section class="panel narrow"><h1>No pudimos abrir el registro</h1><p role="alert">${esc(e.message)}</p><button id="retryRegistration" type="button">Volver a intentar</button></section>`;
        app.querySelector('#retryRegistration').onclick=()=>customerStart(restoreToken);
    }
}
async function imageFromApi(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${state.token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});if(!r.ok)throw new Error('No se pudo generar el código QR.');return URL.createObjectURL(await r.blob())}
function rewardCost(reward, balances) {
    const programs = state.slug ? state.customerPrograms : state.data?.programs;
    const kind = balances.find(b => b.programId === reward.programId)?.kind || programs?.find(p => p.id === reward.programId)?.config.kind;
    return esc(rewardUnits(reward.cost, kind, state.slug ? state.business?.currency : state.data?.business.currency)) +
        (reward.protection ? ' · Meta protegida' : '');
}
async function customerCard() {
    const proof=state.token;
    const [d,access] = await Promise.all([api('/api/me'),api('/api/me/access')]);
    if (!proof || state.token!==proof) return;
    exit.hidden = false;
    exit.textContent = 'Terminar';
    app.innerHTML = `<section class="narrow registration-flow"><div class="eyebrow">${esc(state.business.name)}</div><h1>Tu tarjeta está lista,<br>${esc(d.member.name)}.</h1><ol class="registration-progress" aria-label="Tu tarjeta en dos pasos"><li class="complete"><span>✓</span> Tus datos</li><li aria-current="step"><span>2</span> Guardar en Wallet</li></ol><section id="walletMount" class="panel"><p>Preparando las opciones para guardar tu tarjeta…</p></section><section class="card"><h2>Una tarjeta. Todas las sucursales.</h2><p>En cada compra, abre Wallet y muestra el QR. En caja registran tu consumo y tus puntos se actualizan en la misma tarjeta.</p><p>Para un premio, presenta tu tarjeta y pídelo al cajero. El negocio verifica al titular y confirma el canje.</p><div class="balances">${d.balances.map(b => `<div class="balance"><span>${esc(b.name)}</span><strong>${b.kind === 'CASHBACK' ? (b.available / 100).toFixed(2) : b.available}</strong><small>${b.kind === 'CASHBACK' ? esc(state.business.currency) : esc(kinds[b.kind])}</small></div>`).join('')}</div></section><details class="panel"><summary>Ver identificador de esta tarjeta</summary><img id="cardQR" class="qr" alt="QR personal de la tarjeta"><p class="small">Este QR identifica tu tarjeta. La cédula no se incluye en el código. Tu negocio también puede localizarte por cédula.</p></details></section>`;
    if (access.canOperate !== true) {
        const status = document.createElement('p');
        status.className = 'panel commercial-alert';
        status.setAttribute('role','status');
        status.textContent = 'Este negocio tiene pausadas las nuevas operaciones. Tu saldo e historial se conservan.';
        app.querySelector('.registration-progress').after(status);
        app.querySelectorAll('[data-reserve]').forEach(action=>action.disabled=true);
    }
    window.customerWallet?.offerSave(app,proof,()=>state.token===proof);
    try {
        const url = await imageFromApi('/api/me/qr');
        const img = state.token===proof && document.querySelector('#cardQR');
        if (img) { img.onload = () => URL.revokeObjectURL(url); img.src = url; }
        else URL.revokeObjectURL(url);
    } catch (e) { notice(e.message); }
}
// The QR and the standalone staff page share one document. Keep staff resources
// inert on /join, including when a recovery link or a saved card is opened.
async function openWalletStaff(source) {
    app.innerHTML='<p class="narrow" role="status">Abriendo Wallet…</p>';
    try {
        await Promise.all([...source.content.children].map(item => new Promise((resolve,reject) => {
            const node = document.createElement(item.localName);
            if (item.localName === 'script') {
                node.async = false; // Fetch together, run in the template's dependency order.
                node.src = item.getAttribute('src');
            } else {
                node.rel = 'stylesheet';
                node.href = item.getAttribute('href');
            }
            node.onload = resolve;
            node.onerror = reject;
            source.before(node);
        })));
        welcome();
    } catch {
        app.innerHTML='<section class="panel narrow"><h1>No pudimos abrir Wallet</h1><p role="alert">Revisa tu conexión e inténtalo de nuevo.</p><button type="button">Volver a intentar</button></section>';
        app.querySelector('button').onclick=()=>location.reload();
    }
}
if (state.slug) {
    window.addEventListener('hashchange',registrationLink);
    if (new URLSearchParams(location.hash.slice(1)).get('restore')) registrationLink();
    else customerStart();
} else if (!document.querySelector('meta[name="lumina-csrf"]')) {
    if (document.body.classList.contains('wallet-native')) document.body.classList.add('lumina-loyalty');
    const source = document.getElementById('walletStaffAssets');
    if (source) openWalletStaff(source);
    else welcome();
}

function phoneCheck(ok,message){if(!ok)throw new Error(message);}
function contactPhone(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  phoneCheck(raw.length <= 30 && /^\+?[0-9 ()-]+$/.test(raw), 'Escribe tu teléfono, por ejemplo 099 123 4567.');
  let digits = raw.replace(/[^0-9]/g, '');
  if (/^(09\d{8}|0[2-7]\d{7})$/.test(digits)) digits = '593' + digits.slice(1);
  phoneCheck(/^[1-9]\d{7,14}$/.test(digits) && (digits.startsWith('593') ? /^593(9\d{8}|[2-7]\d{7})$/.test(digits) : raw.startsWith('+')),
    'Revisa el teléfono. Para otro país, incluye + y el código del país.');
  return '+' + digits;
}

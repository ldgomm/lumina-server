'use strict';
(() => {
    const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const emptyWindow = () => ({startsAt: null, endsAt: null, weekdays: [1, 2, 3, 4, 5, 6, 7], localStart: null, localEnd: null});
    const branchFields = (prefix, selected) => `<fieldset><legend>Sucursales</legend><p class="small">Sin marcar: todas las sucursales actuales y futuras.</p>${state.data.branches.map(b => `<label class="check"><input type="checkbox" name="${prefix}branch" value="${esc(b.id)}" ${selected.includes(b.id) ? 'checked' : ''}>${esc(b.name)}</label>`).join('')}</fieldset>`;
    const weeks = [
        ['Todos','1234567','Todos los días'], ['Lun a vie','12345','Lunes a viernes'], ['Sáb y dom','67','Sábado y domingo']
    ];
    const windowFields = (prefix, w) => `<section class="program-window" data-window="${prefix}">
        ${field(prefix+'start','Fecha y hora de inicio','datetime-local',localDateTime(w.startsAt),
            'data-original="'+esc(w.startsAt||'')+'" data-display="'+esc(localDateTime(w.startsAt))+'"')}
        ${field(prefix+'end','Fecha y hora final','datetime-local',localDateTime(w.endsAt),
            'data-original="'+esc(w.endsAt||'')+'" data-display="'+esc(localDateTime(w.endsAt))+'"')}
        <fieldset class="window-days"><legend>Días de la semana</legend>
            <div class="window-presets" role="group" aria-label="Grupos de días">
              ${weeks.map(([name,keys])=>`<button type="button" class="quiet" data-week="${keys}">${name}</button>`).join('')}
            </div>
            <div class="window-week">${days.map((name,i)=>`<label class="check"><input type="checkbox"
              name="${prefix}day" value="${i+1}" ${w.weekdays.includes(i+1)?'checked':''}><span>${name}</span></label>`).join('')}</div>
        </fieldset>
        <div class="row"><div>${field(prefix+'from','Hora de inicio diaria','time',w.localStart||'','step="1"')}</div>
          <div>${field(prefix+'until','Hora final diaria','time',w.localEnd||'','step="1"')}</div></div>
        <p class="window-summary" role="status" id="${prefix}Summary"></p>
        <p class="small">Para todo el día, deja vacías las dos horas. Si el turno cruza medianoche, marca el día de inicio.</p>
      </section>`;
    const values = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map(x => x.value);
    const readMoment = input => input.value === input.dataset.display ? (input.dataset.original || null) : utcDateTime(input.value);
    const readWindow = (form, prefix) => ({startsAt: readMoment(form.elements[prefix + 'start']), endsAt: readMoment(form.elements[prefix + 'end']), weekdays: values(form, prefix + 'day').map(Number), localStart: form.elements[prefix + 'from'].value || null, localEnd: form.elements[prefix + 'until'].value || null});
    function bindWindow(section) {
        const form=section.closest('form'), prefix=section.dataset.window;
        const [start,end,from,until]=['start','end','from','until'].map(key=>form.elements[prefix+key]);
        const choices=[...section.querySelectorAll('.window-week input')];
        const presets=[...section.querySelectorAll('[data-week]')];
        const summary=section.querySelector('.window-summary');
        for (const input of [start,end,from,until,...choices]) input.setAttribute('aria-describedby',summary.id);
        function sync() {
            const selected=choices.filter(c=>c.checked);
            const keys=selected.map(c=>c.value).join('');
            const group=weeks.find(([,ids])=>ids===keys);
            const dayText=group?group[2]:selected.map(c=>days[Number(c.value)-1]).join(', ');
            presets.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.week===keys)));
            const invalid=new Map(),moments=[];
            for(const input of [start,end]){
                try{if(input.value)moments.push(Date.parse(readMoment(input)));}
                catch{invalid.set(input,'Comprueba la hora en la zona del negocio.');}
            }
            if(moments.length===2&&moments[1]<=moments[0])
                invalid.set(end,'El final debe ser posterior al inicio.');
            if(!keys)invalid.set(choices[0],'Marca al menos un día de la semana.');
            if(Boolean(from.value)!==Boolean(until.value))
                invalid.set(from.value?until:from,from.value?'Falta la hora final.':'Falta la hora de inicio.');
            else if(from.value&&from.valueAsNumber===until.valueAsNumber)
                invalid.set(until,'Elige dos horas distintas o deja ambas vacías.');
            for(const input of [start,end,from,until,choices[0]]){
                const message=invalid.get(input)||'';
                input.setCustomValidity(message);
                if(message)input.setAttribute('aria-invalid','true');
                else input.removeAttribute('aria-invalid');
            }
            const overnight=from.valueAsNumber>until.valueAsNumber;
            const clock=value=>value.length===8&&value.endsWith(':00')?value.slice(0,5):value;
            const detail=!from.value?'Todo el día':clock(from.value)+' a '+clock(until.value)+(overnight?' del día siguiente':'');
            const text=invalid.size?invalid.values().next().value:dayText+' · '+detail;
            if(summary.textContent!==text)summary.textContent=text;
            summary.dataset.warning=String(invalid.size>0);
        }
        for(const button of presets)button.onclick=()=>{
            if(button.disabled||form.getAttribute('aria-busy')==='true')return;
            const changed=choices.filter(c=>!c.disabled&&c.checked!==button.dataset.week.includes(c.value));
            if(!changed.length)return;
            for(const input of changed)input.checked=!input.checked;
            changed[0].dispatchEvent(new Event('change',{bubbles:true}));
        };
        section.addEventListener('input',sync);
        section.addEventListener('change',sync);
        sync();
    }
    function bindPriorities(form) {
        const priorities=[...form.querySelectorAll('[name^=bonus][name$=priority]')];
        if(priorities.length<2)return;
        const hints=priorities.map(input=>{
            const hint=document.createElement('p');
            hint.className='window-warning';
            hint.id=input.id+'Warning';
            hint.setAttribute('role','status');
            input.after(hint);
            input.setAttribute('aria-describedby',hint.id);
            return hint;
        });
        function sync(){
            priorities.forEach((input,index)=>{
                const other=priorities.findIndex(p=>p!==input&&p.valueAsNumber===input.valueAsNumber);
                const message=other<0?'':'Esta prioridad ya está en el bono '+(other+1)+'. Elige otra.';
                input.setCustomValidity(message);
                if(message)input.setAttribute('aria-invalid','true');
                else input.removeAttribute('aria-invalid');
                hints[index].textContent=message;
                hints[index].hidden=!message;
            });
        }
        priorities.forEach(p=>p.addEventListener('input',sync));
        sync();
    }
    async function showProgramRemoval(programId) {
        document.querySelector('#removePromotionDialog')?.remove();
        const dialog = document.createElement('dialog'); dialog.id = 'removePromotionDialog'; dialog.className = 'promotion-removal';
        dialog.setAttribute('aria-labelledby', 'removePromotionTitle'); document.body.append(dialog);
        let busy = false, review = null, mustReview = false, deletionKey = crypto.randomUUID();
        dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
        dialog.addEventListener('close', () => dialog.remove());
        const close = () => { if (!busy) { dialog.close(); dialog.remove(); } };
        async function load() {
            review = null; mustReview = true;
            dialog.innerHTML = '<h2 id="removePromotionTitle">Eliminar promoción</h2><p role="status">Consultando clientes y saldos afectados…</p><button type="button" id="closeRemoval">Cancelar</button>';
            dialog.querySelector('#closeRemoval').onclick = close;
            try {
                const result = await api('/api/staff/programs/' + programId + '/deletion-preview');
                if (!dialog.isConnected) return;
                review = result; mustReview = false; deletionKey = crypto.randomUUID();
                const units = value => review.kind === 'CASHBACK' ? (Number(value) / 100).toFixed(2) + ' ' + review.currency : value + ' ' + (review.kind === 'STAMPS' ? 'sellos' : 'puntos');
                dialog.innerHTML = `<h2 id="removePromotionTitle">Eliminar «${esc(review.name)}»</h2><p><strong>Esta acción es definitiva y no se puede deshacer.</strong></p><dl class="removal-impact"><dt>Clientes con saldo o canjes pendientes</dt><dd>${review.customersWithBalance}</dd><dt>Saldo disponible que se perderá</dt><dd>${esc(units(review.available))}</dd><dt>Saldo reservado que se perderá</dt><dd>${esc(units(review.reserved))}</dd><dt>Canjes pendientes que se cancelarán</dt><dd>${review.pendingRedemptions}</dd><dt>Premios vinculados que se retirarán</dt><dd>${review.rewards}</dd></dl><p>Se retirará del registro y de las tarjetas de los ${review.registeredCustomers} clientes del negocio, en todas sus sucursales. Wallet puede tardar en recibir la actualización.</p><p>Las tarjetas, las otras promociones y el historial de compras y canjes se conservan. Esta promoción y sus saldos no podrán recuperarse.</p><form id="confirmPromotionRemoval"><label class="check"><input id="acknowledgeRemoval" type="checkbox" required>Entiendo que se perderán estos saldos y se cancelarán los canjes pendientes.</label><label for="removalWords">Escribe ELIMINAR para confirmar</label><input id="removalWords" autocomplete="off" spellcheck="false" required pattern="ELIMINAR"><p id="removalError" class="design-error" role="alert" hidden></p><p id="removalBusy" role="status" hidden>Eliminando la promoción…</p><div class="row"><button type="button" class="quiet" id="cancelRemoval">Conservar promoción</button><button type="submit" class="danger" id="deletePromotion" disabled>Eliminar definitivamente</button></div><button type="button" class="quiet" id="refreshRemoval" hidden>Actualizar aviso</button></form>`;
                const f = dialog.querySelector('form'), button = dialog.querySelector('#deletePromotion');
                const ack = dialog.querySelector('#acknowledgeRemoval'), words = dialog.querySelector('#removalWords');
                const refresh = dialog.querySelector('#refreshRemoval'), cancel = dialog.querySelector('#cancelRemoval');
                const update = () => { button.disabled = busy || mustReview || !ack.checked || words.value !== 'ELIMINAR'; };
                f.addEventListener('input', update); f.addEventListener('change', update); cancel.onclick = close; refresh.onclick = load;
                f.onsubmit = async e => {
                    e.preventDefault(); update(); if (button.disabled || !f.reportValidity()) return;
                    const body = {expectedVersion: review.version, expectedImpact: review.impactHash, confirmation: words.value, acknowledged: ack.checked};
                    busy = true; update(); ack.disabled = words.disabled = cancel.disabled = refresh.disabled = true;
                    const error = dialog.querySelector('#removalError'); error.hidden = true; dialog.querySelector('#removalBusy').hidden = false;
                    try {
                        await api('/api/staff/programs/' + programId, body, 'DELETE', deletionKey);
                        busy = false; close(); state.tab = 'programs'; notice('Promoción eliminada definitivamente. Las tarjetas se actualizarán.');
                        try { await merchant(); } catch { notice('Promoción eliminada. Recarga el panel para ver los cambios.'); }
                    } catch (issue) {
                        if (!dialog.isConnected) return;
                        mustReview = issue.code === 'DELETION_REVIEW_CHANGED' || issue.status === 404;
                        error.textContent = issue.message; error.hidden = false;
                        refresh.hidden = !mustReview;
                        if (mustReview) { ack.checked = false; words.value = ''; }
                    } finally {
                        busy = false;
                        if (dialog.isConnected) { ack.disabled = words.disabled = cancel.disabled = refresh.disabled = false; dialog.querySelector('#removalBusy').hidden = true; update(); }
                    }
                };
                cancel.focus();
            } catch (issue) {
                if (!dialog.isConnected) return;
                dialog.innerHTML = `<h2 id="removePromotionTitle">Eliminar promoción</h2><p class="design-error" role="alert">${esc(issue.message)}</p><button type="button" class="quiet" id="closeRemoval">Cerrar</button>`;
                dialog.querySelector('#closeRemoval').onclick = close;
            }
        }
        const pending = load(); dialog.showModal(); await pending;
    }

    function showProgramStatus(program, trigger) {
        if (state.data.role !== 'OWNER' || document.querySelector('#programStatusDialog')) return;
        const session = state.token, active = !program.config.active;
        const dialog = document.createElement('dialog'); dialog.id = 'programStatusDialog'; dialog.className = 'promotion-removal';
        dialog.setAttribute('aria-labelledby', 'programStatusTitle');
        dialog.innerHTML = `<h2 id="programStatusTitle">${active ? 'Reactivar' : 'Pausar'} «${esc(program.config.name)}»</h2><p>${active ? 'Volverá a estar disponible según sus fechas, horarios y sucursales. Cada cliente conservará el saldo que ya tenía.' : 'Se ocultará del registro y de Apple y Google Wallet. No se podrá acumular ni canjear esta promoción mientras esté pausada.'}</p><p>Los saldos y el historial se conservan. Las tarjetas recibirán el cambio cuando Wallet pueda conectarse.</p><form id="programStatusForm"><div class="row"><button type="button" class="quiet" id="cancelProgramStatus">Cancelar</button><button type="submit">${active ? 'Reactivar promoción' : 'Pausar promoción'}</button></div><button type="button" class="quiet" id="reloadProgramStatus" hidden>Recargar promociones</button></form>`;
        document.body.append(dialog);
        const busy = () => dialog.querySelector('form')?.getAttribute('aria-busy') === 'true';
        const close = () => { if (busy()) return; dialog.close(); };
        dialog.addEventListener('cancel', e => { if (busy()) e.preventDefault(); });
        dialog.addEventListener('close', () => { dialog.remove(); if (trigger?.isConnected) trigger.focus(); });
        dialog.querySelector('#cancelProgramStatus').onclick = close;
        dialog.querySelector('#reloadProgramStatus').onclick = async () => { if (busy() || state.token !== session) return; close(); try { await merchant(); } catch (e) { notice(e.message); } };
        form('programStatusForm', async (_, f) => {
            if (state.token !== session) throw new Error('La sesión cambió. Abre de nuevo la promoción.');
            try {
                await api('/api/staff/programs/' + program.id, {expectedVersion: program.version, program: {...program.config, active}}, 'PUT');
            } catch (e) { if (e.status === 409 || e.status === 404) { dialog.querySelector('#reloadProgramStatus').hidden = false; throw new Error('La promoción cambió o esta acción ya se aplicó. Recarga para revisar su estado vigente.'); } throw e; }
            if (state.token !== session) { dialog.close(); return; }
            dialog.close();
            try { await merchant(); notice(active ? 'Promoción reactivada. Sus saldos se conservan.' : 'Promoción pausada. El cambio se enviará a Apple y Google Wallet.'); }
            catch { notice('Cambio guardado. Recarga el panel para ver el estado vigente.'); }
        });
        dialog.showModal(); dialog.querySelector('#cancelProgramStatus').focus();
    }

        const goalLabel = kind => kind === 'CASHBACK' ? 'Saldo para canjear' : kind === 'STAMPS' ? 'Sellos para canjear' : 'Puntos para canjear';
    const goalValue = (cost, kind) => kind === 'CASHBACK' ? (cost / 100).toFixed(2) + ' ' + state.data.business.currency : cost + ' ' + (kind === 'STAMPS' ? 'sellos' : 'puntos');
    function rewardGoals(program) {
        const rewards = state.data.rewards.filter(r => r.programId === program.id);
        return `<section class="promotion-goals" data-reward-goals="${esc(program.id)}" aria-label="Metas y premios"><h3>Metas y premios</h3>${rewards.map(r => `<div class="promotion-goal"><div><strong>${esc(r.name)}</strong><span>${esc(goalLabel(program.config.kind))}: <b>${esc(goalValue(r.cost, program.config.kind))}</b>${r.active ? '' : ' · Premio pausado'}</span><span class="promotion-wallet-label" data-wallet-goal="${esc(r.cost)}">Wallet · ${esc(walletPromotionDisplay(program.config.kind,r.cost,program.config.walletProgressMode).label)}</span>${r.benefitText ? '<span class="small">' + esc(r.benefitText) + '</span>' : ''}</div><button type="button" class="quiet" data-edit-reward-goal="${esc(r.id)}" aria-label="Editar meta y premio: ${esc(r.name)}">Editar meta y premio</button></div>`).join('') || '<p>Esta promoción aún no tiene premios. Puedes crearlos en Premios.</p>'}</section>`;
    }
    function bindRewardGoals(root) {
        root.querySelectorAll('[data-edit-reward-goal]').forEach(button => button.onclick = () => {
            const reward = state.data.rewards.find(r => r.id === button.dataset.editRewardGoal);
            if (reward) showRewardGoal(reward, button);
        });
    }
    function refreshRewardGoals() {
        document.querySelectorAll('[data-reward-goals]').forEach(section => {
            const program = state.data.programs.find(p => p.id === section.dataset.rewardGoals);
            if (program) section.outerHTML = rewardGoals(program);
        });
        bindRewardGoals(document);
        document.querySelectorAll('[data-reward]').forEach(button => {
            const reward = state.data.rewards.find(r => r.id === button.dataset.reward);
            const program = state.data.programs.find(p => p.id === reward?.programId);
            if (!reward || !program) return;
            button.parentElement.querySelector('h3').textContent = reward.name;
            button.parentElement.querySelector('p').textContent = goalValue(reward.cost, program.config.kind) + ' · ' + (reward.active ? 'Disponible' : 'Pausado') + ' · v' + reward.version;
        });
    }
    function showRewardGoal(initial, trigger) {
        if (state.data.role !== 'OWNER' || document.querySelector('#rewardGoalDialog') || document.querySelector('form[aria-busy="true"]')) return;
        const session = state.token, tenant = state.data.business.id;
        let reward = structuredClone(initial), busy = false, needsReload = false;
        const dialog = document.createElement('dialog'); dialog.id = 'rewardGoalDialog'; dialog.className = 'reward-goal-dialog';
        dialog.setAttribute('aria-labelledby', 'rewardGoalTitle'); document.body.append(dialog);
        const sameSession = () => state.token === session && state.data?.business?.id === tenant && state.data?.role === 'OWNER';
        dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
        dialog.addEventListener('close', () => {
            dialog.remove();
            const target = trigger?.isConnected ? trigger : [...document.querySelectorAll('[data-edit-reward-goal],[data-reward]')].find(b => b.dataset.editRewardGoal === reward.id || b.dataset.reward === reward.id);
            target?.focus();
        });
        const close = () => { if (!busy) dialog.close(); };
        function render() {
            const program = state.data.programs.find(p => p.id === reward.programId);
            if (!program) { close(); return; }
            const kind = program.config.kind, cash = kind === 'CASHBACK';
            dialog.innerHTML = `<h2 id="rewardGoalTitle">Editar meta y premio</h2><p>${esc(program.config.name)}</p><form id="rewardGoalForm">${field('rewardGoalName', 'Nombre del premio', 'text', reward.name, 'required maxlength="120"')}${field('rewardGoalCost', goalLabel(kind) + (cash ? ' (' + esc(state.data.business.currency) + ')' : ''), 'number', cash ? reward.cost / 100 : reward.cost, cash ? 'required min="0.01" max="10000000" step="any" data-money aria-describedby="rewardGoalPreview"' : 'required min="1" max="1000000000" step="1" aria-describedby="rewardGoalPreview"')}<p id="rewardGoalPreview" class="reward-goal-preview" aria-live="polite"></p><p id="rewardWalletDisplay" class="promotion-wallet-label"></p>${reward.benefitText ? '<p><strong>Beneficio:</strong> ' + esc(reward.benefitText) + '</p>' : ''}<p>Los saldos y el historial se conservan. Las reservas mantienen su costo hasta vencer.</p>
                <section id="rewardGoalWarning" class="reward-goal-warning" hidden>
                    <h3>Qué cambia para tus clientes</h3>
                    <p id="rewardGoalImpact" role="status" aria-live="polite"></p>
                    <button type="button" class="quiet" id="retryGoalImpact" hidden>Volver a calcular</button>
                    <div id="goalDecision" hidden>
                        <fieldset><legend>Elige cómo aplicar la nueva meta</legend>
                            <label><input type="radio" name="goalPolicy" id="protectEarned" value="protect" checked>
                                <span><strong>Respetar los canjes ganados</strong><small id="protectedGoalHint"></small></span></label>
                            <label><input type="radio" name="goalPolicy" value="change">
                                <span><strong>Aplicar la nueva meta desde ahora</strong><small id="changedGoalHint"></small></span></label>
                        </fieldset>
                        <p class="small">Cada canje usa el saldo de la promoción. Se mantienen las protecciones anteriores.</p>
                        <label class="check"><input id="rewardGoalAcknowledged" type="checkbox">Revisé el cambio y confirmo mi elección.</label>
                    </div>
                </section><label class="check"><input id="rewardGoalActive" type="checkbox" ${reward.active ? 'checked' : ''}>Premio disponible para canjear</label>${program.config.active ? '' : '<p>La promoción está pausada: sus premios seguirán ocultos hasta reactivarla.</p>'}<p class="small">Se actualizará el progreso en Apple y Google Wallet cuando reciban la actualización.</p><p id="rewardGoalError" class="design-error" role="alert" hidden></p><p id="rewardGoalBusy" role="status" hidden>Guardando la meta…</p><div class="row"><button type="button" class="quiet" id="cancelRewardGoal">Cancelar</button><button type="submit" id="saveRewardGoal">Guardar meta y premio</button></div><button type="button" class="quiet" id="reloadRewardGoal" hidden>Recargar premio guardado</button></form>`;
            const formNode = dialog.querySelector('form'), costInput = dialog.querySelector('#rewardGoalCost'), ack = dialog.querySelector('#rewardGoalAcknowledged');
            const save = dialog.querySelector('#saveRewardGoal'), error = dialog.querySelector('#rewardGoalError');
            configureMoneyInput(costInput, cash);
            const readCost = () => {
                const raw = costInput.value;
                if (!(cash ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(raw)) return null;
                const value = cash ? Math.round(Number(raw) * 100) : Number(raw);
                return Number.isSafeInteger(value) && value >= 1 && value <= 1000000000 ? value : null;
            };
            const panel = dialog.querySelector('#rewardGoalWarning'), decision = panel.querySelector('#goalDecision');
            const protect = panel.querySelector('#protectEarned'), summary = panel.querySelector('#rewardGoalImpact');
            const retry = panel.querySelector('#retryGoalImpact'), reload = dialog.querySelector('#reloadRewardGoal');
            let review, reviewedCost, timer, request;
            const stopPreview = () => { clearTimeout(timer); request?.abort(); request = null; };
            dialog.addEventListener('close', stopPreview, {once:true});
            const preview = async cost => {
                if (!formNode.isConnected || !dialog.open || !sameSession() || cost !== readCost()) return;
                const task = new AbortController();
                request = task;
                const timeout = setTimeout(() => task.abort(), 10000);
                const valid = () => request === task && dialog.open && formNode.isConnected && sameSession() && cost === readCost();
                try {
                    const data = await api('/api/staff/rewards/' + reward.id + '/impact',
                        {expectedVersion: reward.version, cost}, 'POST', null, task.signal);
                    if (!valid()) return;
                    const {atRisk, eligibleCustomers, reserved, redemptions, impact} = data;
                    if (!impact || ![atRisk, eligibleCustomers, reserved].every(n => Number.isSafeInteger(n) && n >= 0)
                        || !/^\d+$/.test(redemptions)) throw new Error('No se pudo comprobar el efecto del cambio.');
                    const people = eligibleCustomers === 1 ? '1 cliente tiene' : eligibleCustomers + ' clientes tienen';
                    const held = reserved ? (reserved === 1 ? ' Hay 1 reserva en curso.' : ' Hay ' + reserved + ' reservas en curso.') : '';
                    summary.textContent = (eligibleCustomers ?
                        people + ' saldo para ' + redemptions + (redemptions === '1' ? ' canje' : ' canjes') + ' con la meta actual.' :
                        'No hay canjes adicionales que proteger con el saldo disponible.') + held;
                    panel.querySelector('#protectedGoalHint').textContent = 'Mantienen la meta de ' + goalValue(reward.cost, kind) +
                        ' para los canjes ya ganados. Los siguientes requieren ' + goalValue(cost, kind) + '.';
                    panel.querySelector('#changedGoalHint').textContent = atRisk ?
                        (atRisk === 1 ? '1 cliente necesitaría' : atRisk + ' clientes necesitarían') + ' acumular más para volver a canjear.' :
                        'Nadie perdería la posibilidad de canjear ahora. Podría disminuir la cantidad de canjes.';
                    review = {impact, cost};
                    decision.hidden = false;
                } catch (issue) {
                    if (!valid()) return;
                    needsReload = issue.status === 409 || issue.status === 404;
                    summary.textContent = task.signal.aborted ? 'El cálculo tardó demasiado. Inténtalo de nuevo.' : issue.message;
                    reload.hidden = !needsReload;
                    retry.hidden = needsReload;
                } finally {
                    clearTimeout(timeout);
                    if (valid()) { request = null; update(); }
                }
            };
            const schedulePreview = cost => {
                stopPreview();
                review = null; reviewedCost = cost; ack.checked = false;
                decision.hidden = true; retry.hidden = true;
                if (cost > reward.cost && !needsReload) {
                    summary.textContent = 'Calculando el efecto en los saldos actuales…';
                    timer = setTimeout(() => preview(cost), 220);
                }
            };
            retry.onclick = () => schedulePreview(readCost());
            panel.querySelectorAll('input[type="radio"]').forEach(input => input.addEventListener('change', () => {
                ack.checked = false; update();
            }));
            const update = () => {
                const cost = readCost(), increased = cost !== null && cost > reward.cost;
                costInput.setCustomValidity(cost === null ? (cash ? 'Ingresa un saldo positivo con hasta dos decimales.' : 'Ingresa una cantidad entera de al menos 1.') : '');
                dialog.querySelector('#rewardGoalPreview').textContent = cost === null ? 'Escribe la nueva meta.' : 'Meta actual: ' + goalValue(reward.cost, kind) + ' → Nueva meta: ' + goalValue(cost, kind);
                dialog.querySelector('#rewardWalletDisplay').textContent = 'Wallet · ' + walletPromotionDisplay(kind,cost,program.config.walletProgressMode).label;
                if (cost !== reviewedCost) schedulePreview(cost);
                panel.hidden = !increased; ack.required = increased;
                save.disabled = busy || needsReload || cost === null || (increased && (review?.cost !== cost || !ack.checked));
            };
            const lock = value => {
                busy = value; formNode.setAttribute('aria-busy', String(value));
                formNode.querySelectorAll('input,button').forEach(node => node.disabled = value);
                dialog.querySelector('#rewardGoalBusy').hidden = !value; update();
            };
            costInput.addEventListener('input', () => { ack.checked = false; update(); });
            formNode.addEventListener('input', update); formNode.addEventListener('change', update);
            dialog.querySelector('#cancelRewardGoal').onclick = close;
            dialog.querySelector('#reloadRewardGoal').onclick = async () => {
                if (busy || !sameSession()) return;
                lock(true); error.hidden = true;
                try {
                    const data = await api('/api/staff/dashboard');
                    if (!dialog.isConnected || !sameSession()) { dialog.close(); return; }
                    const current = data.rewards.find(r => r.id === reward.id);
                    if (!current) throw new Error('El premio ya no está disponible. Cierra esta ventana y recarga las promociones.');
                    state.data.rewards = data.rewards; state.data.programs = data.programs;
                    reward = structuredClone(current); needsReload = false; busy = false; refreshRewardGoals(); render();
                } catch (issue) { if (dialog.isConnected && sameSession()) { error.textContent = issue.message; error.hidden = false; } }
                finally { if (dialog.contains(formNode)) lock(false); }
            };
            formNode.onsubmit = async event => {
                event.preventDefault(); update();
                if (save.disabled || !formNode.reportValidity()) return;
                if (!sameSession()) { close(); return; }
                const input = {programId: reward.programId, name: dialog.querySelector('#rewardGoalName').value.trim(), cost: readCost(), active: dialog.querySelector('#rewardGoalActive').checked, benefit: reward.benefit || null};
                lock(true); error.hidden = true;
                try {
                    const change = {expectedVersion: reward.version, reward: input};
                    if (input.cost > reward.cost) change.goalDecision = {protect:protect.checked, impact:review.impact};
                    const saved = await api('/api/staff/rewards/' + reward.id, change, 'PUT');
                    if (!dialog.isConnected || !sameSession()) { dialog.close(); return; }
                    state.data.rewards = state.data.rewards.map(r => r.id === reward.id ? {...r, ...input, version: saved.version} : r);
                    refreshRewardGoals(); busy = false; dialog.close();
                    notice(change.goalDecision?.protect ? 'Meta guardada. Se respetaron los canjes ganados y se solicitó actualizar las tarjetas.' :
                        'Meta guardada. Los saldos se conservan y se solicitó actualizar las tarjetas.');
                } catch (issue) {
                    if (!dialog.isConnected || !sameSession()) { dialog.close(); return; }
                    if (issue.code === 'GOAL_IMPACT_CHANGED') {
                        error.textContent = 'Los canjes disponibles cambiaron. Vuelve a revisar el cálculo para confirmar tu elección.';
                        error.hidden = false; schedulePreview(readCost()); return;
                    }
                    needsReload = issue.status === 409 || issue.status === 404;
                    error.textContent = needsReload ? 'El premio cambió o ya no está disponible. Conservamos tu edición; recarga el premio guardado antes de volver a cambiarlo.' : issue.message;
                    error.hidden = false; dialog.querySelector('#reloadRewardGoal').hidden = !needsReload;
                } finally { if (dialog.isConnected) lock(false); }
            };
            update(); costInput.focus(); costInput.select();
        }
        render(); if (dialog.isConnected) { dialog.showModal(); dialog.querySelector('#rewardGoalCost').focus(); }
    }
    window.LoyaltyRewardGoals = {open: showRewardGoal};

    function promotionSummary(program, now = new Date()) {
        const p = program.config, w = p.window || {}, all = state.data.branches;
        const days = w.weekdays || [1,2,3,4,5,6,7];
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:state.data.business.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
        const weekday = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00Z`).getUTCDay() || 7;
        const time = `${parts.hour}:${parts.minute}:${parts.second}`, start = w.localStart?.padEnd(8,':00').slice(0,8), end = w.localEnd?.padEnd(8,':00').slice(0,8);
        const inHours = !start ? days.includes(weekday) : start < end ? days.includes(weekday) && time >= start && time < end : time >= start && days.includes(weekday) || time < end && days.includes(weekday === 1 ? 7 : weekday-1);
        const status = !p.active ? 'PAUSED' : w.endsAt && now >= new Date(w.endsAt) ? 'ENDED' : w.startsAt && now < new Date(w.startsAt) ? 'SCHEDULED' : inHours ? 'NOW' : 'OUTSIDE';
        const label = {PAUSED:'Pausada',ENDED:'Finalizada',SCHEDULED:'Programada',NOW:'En horario',OUTSIDE:'Fuera de horario'}[status];
        const money = n => (Number(n)/100).toFixed(2)+' '+state.data.business.currency;
        const rule = p.kind==='POINTS' ? `${p.pointsPerUnit} punto${p.pointsPerUnit===1?'':'s'} por cada ${money(p.unitMinor)} completos` : p.kind==='CASHBACK' ? `${p.cashbackBps/100}% del importe elegible pagado` : `${p.stampsPerPurchase} sello${p.stampsPerPurchase===1?'':'s'} por ${p.countUnits?'unidad pagada':'compra elegible'}`;
        const format = value => new Intl.DateTimeFormat('es-EC',{timeZone:state.data.business.timezone,dateStyle:'medium',timeStyle:'short'}).format(new Date(value));
        const branches = !p.branchIds?.length ? 'Todas las sucursales actuales y futuras' : p.branchIds.map(id=>all.find(b=>b.id===id)?.name || 'Sucursal seleccionada').join(', ');
        const activeRewards = state.data.rewards.filter(r=>r.programId===program.id && r.active);
        const endingSoon = p.active && w.endsAt && new Date(w.endsAt)>now && new Date(w.endsAt)-now<=7*86400000;
        return {status,label,rule,branches,activeRewards,endingSoon,conditions:[
            ['Compra mínima elegible',money(p.minimumSpendMinor || 1)],
            ['Productos',p.productGroup || 'Todos los productos'],
            ['Sucursales',branches],
            ['Días',days.length===7?'Todos los días':days.map(n=>['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'][n-1]).join(' · ')],
            ['Horario',start?start+' – '+end+(start>end?' del día siguiente':''):'Todo el día'],
            ['Vigencia',(w.startsAt?format(w.startsAt):'Desde ahora')+' → '+(w.endsAt?format(w.endsAt):'Sin fecha final')]
        ]};
    }
    window.LoyaltyPromotionSummary = promotionSummary;

    function promotionGuide() {
        return `<details class="promotion-guide">
            <summary>¿Qué premio aparece en la tarjeta?</summary>
            <p>Primero aparece un premio disponible para canjear. Si el cliente aún está acumulando, se destaca la meta con mayor porcentaje de avance. Tu preferencia en <strong>Mi tarjeta</strong> resuelve empates.</p>
            <p>Por ejemplo, con 9 de 12 sellos (75 %) y 95 de 100 puntos (95 %), la tarjeta muestra los puntos. Los 9 sellos se conservan. Al canjear el premio de puntos, los sellos pueden volver al frente.</p>
            <p><strong>En Caja</strong> puedes elegir varias promociones, una o ninguna. Cada una aplica sus propias reglas. Los premios de una misma promoción comparten el saldo de esa promoción.</p>
            <p><strong>En Lúmina, Apple Wallet y Google Wallet</strong> se destaca el mismo premio. En <strong>Mi tarjeta</strong>, personaliza <strong>Sellos</strong> y <strong>Puntos</strong> por separado. El diseño cambia según el avance de cada cliente, con el mismo QR. Las tarjetas instaladas pueden tardar en actualizarse.</p>
            <p>Con dos o más premios activos, abre <strong>Mi tarjeta → Comparar promociones</strong> para probar saldos y canjes de ejemplo.</p>
        </details>`;
    }

    function programList() {
        const root = document.querySelector('#content'), programs = state.data.programs;
        let status = window.loyaltyPromotionFilter || 'ALL', kind='ALL'; delete window.loyaltyPromotionFilter;
        const summaries = new Map(programs.map(p=>[p.id,promotionSummary(p)]));
        const counts = {ALL:programs.length,ACTIVE:programs.filter(p=>p.config.active).length,PAUSED:programs.filter(p=>!p.config.active).length,SCHEDULED:[...summaries.values()].filter(s=>s.status==='SCHEDULED').length,ENDED:[...summaries.values()].filter(s=>s.status==='ENDED').length,NO_REWARD:programs.filter(p=>p.config.active&&!summaries.get(p.id).activeRewards.length).length};
        const filters=[['ALL','Todas'],['ACTIVE','Habilitadas'],['PAUSED','Pausadas'],['SCHEDULED','Programadas'],['ENDED','Finalizadas'],['NO_REWARD','Sin premio activo']];
        root.innerHTML=`<section class="promotion-command"><div><span class="eyebrow">TU CATÁLOGO DE BENEFICIOS</span><h2>Una tarjeta, varias promociones</h2><p>Combina sellos, puntos y cashback en la misma tarjeta. Cada promoción conserva su propio saldo.</p></div><button type="button" id="newPromotion">+ Crear promoción</button></section>${promotionGuide()}<div class="promotion-controls"><div class="promotion-search"><label for="searchPromotions">Buscar promoción, premio o producto</label><input type="search" id="searchPromotions" placeholder="Nombre o sucursal" maxlength="120" autocomplete="off"></div><div><label for="promotionKindFilter">Tipo de acumulación</label><select id="promotionKindFilter"><option value="ALL">Todos los tipos</option><option value="STAMPS">Sellos</option><option value="POINTS">Puntos</option><option value="CASHBACK">Cashback</option></select></div></div><div class="promotion-status promotion-filter-row" role="group" aria-label="Estado de las promociones">${filters.map(([id,label])=>`<button type="button" data-promotion-status="${id}" aria-pressed="${status===id}">${label} <span>${counts[id]}</span></button>`).join('')}</div><p id="promotionListCount" role="status" aria-live="polite"></p><div class="promotion-cards" id="promotionCards"></div><p class="small">Disponibilidad según ${esc(state.data.business.timezone)}. Caja comprueba importes, productos y condiciones al registrar cada compra.</p>`;
        const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const draw = () => {
            const search = normalize(root.querySelector('#searchPromotions').value.trim());
            const shown = programs.filter(p=>{
                const info=summaries.get(p.id), rewards=state.data.rewards.filter(r=>r.programId===p.id);
                const match=status==='ALL'||status==='ACTIVE'&&p.config.active||status==='PAUSED'&&!p.config.active||status==='NO_REWARD'&&p.config.active&&!info.activeRewards.length||info.status===status;
                return match&&(kind==='ALL'||p.config.kind===kind)&&normalize([p.config.name,p.config.productGroup,info.branches,...rewards.map(r=>r.name)].join(' ')).includes(search);
            });
            root.querySelector('#promotionCards').innerHTML=shown.map(p=>{
                const info=summaries.get(p.id), config=p.config;
                return `<article class="panel promotion-item" data-promotion-card="${esc(p.id)}"><div class="promotion-card-top"><span class="eyebrow">${esc(kinds[config.kind])} · v${p.version}</span><span class="promotion-state status-${info.status.toLowerCase()}">${info.label}</span></div><h2>${esc(config.name)}</h2><p class="promotion-rule">${esc(info.rule)}</p>${info.endingSoon?'<p class="promotion-attention">Finaliza en los próximos 7 días. Revisa su vigencia.</p>':''}${config.active&&!info.activeRewards.length?'<div class="promotion-attention"><strong>Falta el beneficio para tu cliente.</strong><p>Puede acumular según las reglas, pero no hay un premio activo que canjear.</p><button type="button" class="text-button" data-add-reward="'+esc(p.id)+'">Crear un premio →</button></div>':''}<details class="promotion-conditions"><summary>Condiciones de acumulación</summary><dl>${info.conditions.map(([name,value])=>`<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>${config.bonuses?.length?`<p><strong>${config.bonuses.length} bono${config.bonuses.length===1?'':'s'} adicional${config.bonuses.length===1?'':'es'}</strong>. Solo aplica el de mayor prioridad que coincida.</p><ul>${config.bonuses.map(b=>`<li>Prioridad ${b.priority}: ×${b.multiplier}${b.window?.localStart?' · '+esc(b.window.localStart)+' – '+esc(b.window.localEnd):''}${b.branchIds?.length?' · Sucursales seleccionadas':''}</li>`).join('')}</ul>`:''}<p class="small">Se acumula sobre el importe elegible pagado. Canjear no acumula en esta misma promoción.</p></details>${rewardGoals(p)}<div class="promotion-card-foot"><button type="button" class="promotion-toggle" data-program-status="${esc(p.id)}">${config.active?'Pausar promoción':'Reactivar promoción'}</button><button type="button" class="quiet" data-program-edit="${esc(p.id)}">Editar promoción</button><button type="button" class="danger-quiet" data-program-delete="${esc(p.id)}" aria-label="Eliminar ${esc(config.name)}">Eliminar</button></div></article>`;
            }).join('')||`<section class="panel experience-empty promotion-empty"><strong>${programs.length?'No hay coincidencias con estos filtros.':'Crea el primer motivo para volver.'}</strong><p>${programs.length?'Busca otro término o restablece los filtros.':'El asistente te ayudará a definir la acumulación y el premio juntos.'}</p><button type="button" class="quiet" id="emptyPromotionAction">${programs.length?'Quitar filtros':'Crear mi primera promoción'}</button></section>`;
            root.querySelector('#promotionListCount').textContent=`${shown.length} de ${programs.length} promociones`;
            bindRewardGoals(root);
            root.querySelectorAll('[data-program-status]').forEach(b=>b.onclick=()=>showProgramStatus(programs.find(p=>p.id===b.dataset.programStatus),b));
            root.querySelectorAll('[data-program-edit]').forEach(b=>b.onclick=()=>renderPrograms(programs.find(p=>p.id===b.dataset.programEdit)));
            root.querySelectorAll('[data-program-delete]').forEach(b=>b.onclick=()=>showProgramRemoval(b.dataset.programDelete).catch(e=>notice(e.message)));
            root.querySelectorAll('[data-add-reward]').forEach(b=>b.onclick=()=>{state.tab='rewards';renderMerchant();const select=document.querySelector('#reward [name=programId]');if(select){select.value=b.dataset.addReward;select.dispatchEvent(new Event('change',{bubbles:true}));}document.querySelector('#reward [name=name]')?.focus();});
            root.querySelector('#emptyPromotionAction')?.addEventListener('click',()=>{if(!programs.length){renderPrograms(null,true);return;}status='ALL';kind='ALL';root.querySelector('#searchPromotions').value='';root.querySelector('#promotionKindFilter').value='ALL';sync();draw();});
        };
        const sync=()=>root.querySelectorAll('[data-promotion-status]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.promotionStatus===status)));
        root.querySelector('#searchPromotions').oninput=draw;
        root.querySelector('#promotionKindFilter').onchange=e=>{kind=e.target.value;draw();};
        root.querySelectorAll('[data-promotion-status]').forEach(b=>b.onclick=()=>{status=b.dataset.promotionStatus;sync();draw();});
        root.querySelector('#newPromotion').onclick=()=>renderPrograms(null,true);
        draw();
    }

    renderPrograms = function (edit = null, create = false) {
        if (!edit && !create) { programList(); return; }
        let current = edit ? JSON.parse(JSON.stringify(edit.config)) : {name: '', kind: 'POINTS', active: true, unitMinor: 100, pointsPerUnit: 1, cashbackBps: 500, stampsPerPurchase: 1, minimumSpendMinor: 1, branchIds: [], window: emptyWindow(), bonuses: []};
        let advancedOpen = Boolean(edit), pendingDraft = false, removed=null;
        const read = form => {
            const type = edit ? edit.config.kind : form.elements.kind.value;
            return {...current, name: form.elements.name.value, kind: type, active: form.elements.active.checked,
                walletProgressMode: type === 'STAMPS' ? form.elements.walletProgressMode.value : 'AUTOMATIC',
                unitMinor: Math.round(Number(form.elements.unitAmount.value) * 100), pointsPerUnit: Number(form.elements.pointsPerUnit.value),
                cashbackBps: Math.round(Number(form.elements.cashback.value) * 100), stampsPerPurchase: Number(form.elements.stampsPerPurchase.value),
                minimumSpendMinor: Math.round(Number(form.elements.minimumAmount.value) * 100), branchIds: values(form, 'mainBranch'),
                window: readWindow(form, 'main'), bonuses: current.bonuses.map((b, i) => ({priority: Number(form.elements['bonus' + i + 'priority'].value), multiplier: Number(form.elements['bonus' + i + 'multiplier'].value), window: readWindow(form, 'bonus' + i), branchIds: values(form, 'bonus' + i + 'branch')}))};
        };
        const render = () => {
            const content = document.querySelector('#content'), currency = esc(state.data.business.currency), p = current;
            if (!content) return;
                                                content.innerHTML = `<button type="button" class="quiet promotion-back" id="backToPromotions">← Volver a promociones</button>${edit ? rewardGoals(edit) : ''}<section class="panel promotion-editor-panel"><h2>${edit ? 'Editar promoción' : 'Crear promoción'}</h2><p>Define cuánto acumula el cliente en cada compra. Puedes editar las metas de canje en Metas y premios.</p>${edit ? '' : '<div class="row"><button type="button" class="quiet" data-preset="POINTS">Puntos por compra</button><button type="button" class="quiet" data-preset="STAMPS">Compras y premio gratis</button><button type="button" class="quiet" data-preset="CASHBACK">Cashback</button></div>'}<form id="programV7">${field('name', 'Nombre de la promoción', 'text', p.name, 'required maxlength="120"')}<label for="promotionKind">Qué acumula el cliente</label><select id="promotionKind" name="kind" ${edit ? 'disabled' : ''}>${Object.entries(kinds).map(([key, label]) => `<option value="${key}" ${p.kind === key ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>${edit ? '<p class="small">Para cambiar el tipo de acumulación, crea otra promoción. Así cada saldo conserva su unidad.</p>' : ''}<div data-promotion-kind="POINTS" class="row"><div>${field('unitAmount', 'Por cada monto de compra (' + currency + ')', 'number', p.unitMinor / 100, 'required min="0.01" step="any" data-money')}</div><div>${field('pointsPerUnit', 'Puntos que acumula', 'number', p.pointsPerUnit, 'required min="1" max="1000000"')}</div></div><div data-promotion-kind="CASHBACK">${field('cashback', 'Porcentaje de cashback promocional', 'number', p.cashbackBps / 100, 'required min="0.01" max="100" step="0.01"')}</div><div data-promotion-kind="STAMPS"><label for="programWalletMode">Avance en Wallet</label><select name="walletProgressMode" id="programWalletMode"><option value="AUTOMATIC">Libreta de sellos</option><option value="BAR" ${p.walletProgressMode === 'BAR' ? 'selected' : ''}>Progreso continuo</option></select><p class="small">Hasta 20 sellos puedes mostrar cada casilla. Para metas mayores se usa el porcentaje. Elige la composición y los colores en Mi tarjeta → Sellos.</p>${field('stampsPerPurchase', 'Sellos por compra registrada', 'number', p.stampsPerPurchase, 'required min="1" max="100"')}<p class="small">Define cuántos sellos acumula y ajusta la meta en Metas y premios. Cada comprobante único cuenta una vez.</p></div>${field('minimumAmount', 'Compra mínima (' + currency + ')', 'number', p.minimumSpendMinor / 100, 'required min="0.01" step="any" data-money')}<p class="small">El cashback es saldo promocional para canjear. Todas las sucursales comparten la tarjeta del cliente.</p><details id="promotionAdvanced" ${advancedOpen ? 'open' : ''}><summary>Fechas, horarios, sucursales y bonos</summary><p>Zona horaria: ${esc(state.data.business.timezone)}.</p>${windowFields('main', p.window)}${branchFields('main', p.branchIds).replaceAll('name="mainbranch"', 'name="mainBranch"')}<h3>Bonos adicionales</h3><p class="small">Puedes dar el doble los viernes de 18:00 a 20:00. Si coinciden bonos, solo se aplica el que tenga el número de prioridad más alto. Todos respetan el horario de la promoción.</p>${p.bonuses.map((b, i) => `<fieldset><legend>Bono ${i + 1}</legend><div class="row"><div>${field('bonus' + i + 'priority', 'Prioridad (distinta en cada bono)', 'number', b.priority, 'required')}</div><div>${field('bonus' + i + 'multiplier', 'Multiplica la acumulación por', 'number', b.multiplier, 'required min="1" max="10"')}</div></div>${windowFields('bonus' + i, b.window)}${branchFields('bonus' + i, b.branchIds)}<button type="button" class="quiet" data-remove-bonus="${i}">Quitar este bono</button></fieldset>`).join('')}<button type="button" id="addBonus" class="quiet" ${p.bonuses.length >= 30 ? 'disabled' : ''}>Añadir bono por horario o fecha</button></details><label class="check"><input name="active" type="checkbox" ${p.active ? 'checked' : ''}>Promoción activa</label><p class="small">Al pausar, dejará de aparecer en Wallet y en el registro. No permitirá acumular ni canjear hasta reactivarla; sus saldos se conservan.</p><button>${edit ? 'Guardar cambios' : 'Crear promoción'}</button></form></section>`;;;;
                        bindRewardGoals(content);
            const formNode = document.querySelector('#programV7');
            formNode.querySelectorAll('.program-window').forEach(bindWindow);
            bindPriorities(formNode);
            formNode.addEventListener('invalid',event=>{
                const details=event.target.closest('details');
                if(details)details.open=true;
            },true);
            const kind = formNode.elements.kind;;
            formNode.addEventListener('input',()=>{pendingDraft=true;});
            formNode.addEventListener('change',()=>{pendingDraft=true;});
            if(pendingDraft)formNode.dispatchEvent(new Event('change',{bubbles:true}));
            const showKind = () => content.querySelectorAll('[data-promotion-kind]').forEach(section => { const hidden = section.dataset.promotionKind !== kind.value; section.hidden = hidden; section.querySelectorAll('input,select').forEach(input => input.disabled = hidden); });
            const modelStatus = document.createElement('p'); modelStatus.className = 'promotion-wallet-label';
            kind.after(modelStatus);
            const renderKind = () => {
                showKind();
                modelStatus.hidden = kind.value === 'STAMPS';
                modelStatus.textContent = 'Diseño en Wallet · Progreso continuo';
            };
            kind.onchange = renderKind; renderKind();
            formNode.elements.walletProgressMode.onchange = () => {
                content.querySelectorAll('[data-wallet-goal]').forEach(label => {
                    const model = walletPromotionDisplay(kind.value, Number(label.dataset.walletGoal), formNode.elements.walletProgressMode.value);
                    label.textContent = 'Wallet · ' + model.label;
                });
            };
            content.querySelectorAll('[data-preset]').forEach(button => button.onclick = () => { kind.value = button.dataset.preset; if (!formNode.elements.name.value.trim()) formNode.elements.name.value = button.textContent; renderKind(); formNode.dispatchEvent(new Event('change',{bubbles:true})); });
            const add=formNode.querySelector('#addBonus');
            const redraw=(mutate,focus)=>{
                if(formNode.getAttribute('aria-busy')==='true')return;
                const incomplete=[...formNode.querySelectorAll('input')].find(input=>input.validity.badInput);
                if(incomplete){incomplete.reportValidity();return;}
                let next;
                try {next=read(formNode);}
                catch(issue){notice(issue.message);return;}
                mutate(next.bonuses);
                current=next;
                advancedOpen=true;
                pendingDraft=true;
                render();
                const target=content.querySelector(focus());
                target?.focus({preventScroll:true});
                target?.scrollIntoView({block:'center'});
            };
            add.onclick = () => redraw(bonuses=>{
                removed=null;
                bonuses.push({priority:Math.max(0,...bonuses.map(b=>b.priority))+1,multiplier:2,window:emptyWindow(),branchIds:[]});
            },()=>'#bonus'+(current.bonuses.length-1)+'priority');
            content.querySelectorAll('[data-remove-bonus]').forEach(button => {
                button.onclick=()=>redraw(bonuses=>{
                    const index=Number(button.dataset.removeBonus);
                    removed={index,bonus:bonuses.splice(index,1)[0]};
                },()=>'#restoreBonus');
            });
            if(removed){
                const undo=document.createElement('button'),index=removed.index;
                undo.type='button';
                undo.id='restoreBonus';
                undo.className='quiet';
                undo.textContent='Restaurar bono '+(index+1);
                add.before(undo);
                undo.onclick=()=>redraw(bonuses=>{
                    bonuses.splice(index,0,removed.bonus);
                    removed=null;
                },()=>'#bonus'+index+'priority');
            }
            content.querySelector('#backToPromotions').onclick = () => renderPrograms();
            form('programV7', async (_, f) => {
                const program = read(f);
                if (!program.window.weekdays.length || program.bonuses.some(b => !b.window.weekdays.length)) throw new Error('Marca al menos un día para cada horario.');
                const priorities = program.bonuses.map(b => b.priority);
                if (new Set(priorities).size !== priorities.length) throw new Error('Asigna una prioridad diferente a cada bono.');
                await api('/api/staff/programs' + (edit ? '/' + edit.id : ''), edit ? {expectedVersion: edit.version, program} : program, edit ? 'PUT' : 'POST');
                await merchant(); notice('Promoción guardada. Puedes definir su recompensa en Premios.');
            });
        };
        render();
    };;;;
})();

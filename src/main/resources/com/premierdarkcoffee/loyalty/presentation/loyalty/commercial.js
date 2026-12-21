'use strict';
(() => {
    // On-demand reports must never replace the portal's navigation or access checks.
    if(document.currentScript?.hasAttribute('data-wallet-insights'))return;
    const platform = location.pathname === '/platform';
    if (platform) document.body.classList.add('platform-mode');;
    const names = {ACTIVE:'Activo',SUSPENDED:'Suspendido',CLOSED:'Dado de baja',PAID:'Pagado',PARTIAL:'Pago parcial',OPEN:'Pendiente',OVERDUE:'Vencido',VOID:'Anulado',INFO:'Información',WARNING:'Advertencia',URGENT:'Urgente',TRANSFER:'Transferencia',CASH:'Efectivo',CARD:'Tarjeta',OTHER:'Otro'};
    const money = (n,c='USD') => new Intl.NumberFormat('es-EC',{style:'currency',currency:c}).format(Number(n || 0)/100);
    const badge = s => `<span class="commercial-badge ${esc(s)}">${esc(names[s] || s)}</span>`;
    const date = s => s ? esc(new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(s.slice(0,10)+'T12:00:00Z'))) : '—';
    const amount = (name,label,value='') => field(name,label,'number',value,'required min="0" max="10000000" step="any" data-money');;
    const select = (name,label,items,value) => `<label for="${name}">${label}</label><select id="${name}" name="${name}">${items.map(([v,n])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(n)}</option>`).join('')}</select>`;
    const minor = v => { if(!/^\d+(\.\d{1,2})?$/.test(v))throw new Error('Usa un monto con hasta dos decimales.'); return Math.round(Number(v)*100); };
    const stat = (label,value,note='') => `<div class="commercial-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong>${note?`<small>${esc(note)}</small>`:''}</div>`;
    const table = (heads,rows,empty='Todavía no hay registros.') => rows.length ? `<div class="commercial-table-wrap"><table class="commercial-table"><thead><tr>${heads.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>{let col=0;return row.replace(/<td(?=[ >])/g,()=>`<td data-label="${esc(heads[col++]||'')}"`)}).join('')}</tbody></table></div>` : `<p class="commercial-empty">${esc(empty)}</p>`;
    let selected = null, accountData = null, pane = 'account', offset = 0, requestVersion = 0;
    const endpoint = () => platform ? `/api/platform/tenants/${selected}` : '/api/staff';
    const handle = fn => async () => {try{await fn()}catch(e){notice(e.message)}};
    function dialog(title,fields,handler,label='Guardar',warning='') {
        document.querySelector('#commercialDialog')?.remove();
        const session=state.token,tenant=selected,view=pane;const valid=()=>state.token===session&&selected===tenant&&pane===view;
        const d = document.createElement('dialog'); d.id='commercialDialog';d.className='commercial-dialog';
        d.innerHTML=`<h2>${esc(title)}</h2>${warning?`<p>${esc(warning)}</p>`:''}<form id="commercialForm">${fields}<div class="row"><button type="button" class="quiet" id="closeDialog">Cancelar</button><button type="submit">${esc(label)}</button></div></form>`;
        document.body.append(d); d.showModal();
        const close=()=>{if(d.querySelector('form').getAttribute('aria-busy')!=='true')window.loyaltyAdminLeave(()=>d.close());};
        action('closeDialog',close);d.addEventListener('cancel',e=>{e.preventDefault();close();});d.addEventListener('close',()=>d.remove());
        window.LoyaltyAdministration.watchModal(d,valid);window.LoyaltyAdministration.track(d.querySelector('form'),()=>valid()&&d.isConnected);
        form('commercialForm',async(values,f)=>{if(!valid()){d.close();return;}await handler(values,f);window.LoyaltyAdministration.clearDraft(f);d.close()});
        const businessName=d.querySelector('[name=name]'),businessSlug=d.querySelector('[name=slug]');
        if(businessName&&businessSlug){let edited=false;businessSlug.addEventListener('input',()=>{edited=true});businessName.addEventListener('input',()=>{if(!edited)businessSlug.value=businessName.value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60)});}

    }
    const profilePayload = v => ({legalName: v.legalName.trim(), ruc: v.ruc.trim(), activity: v.activity.trim(), category: (v.category || '').trim(), contactName: v.contactName.trim(), email: (v.email||'').trim(), phone: v.phone.trim(), province: v.province.trim(), city: v.city.trim(), address: v.address.trim(), website: (v.website || '').trim(), socialLinks: Object.fromEntries(['instagram','facebook','tiktok','youtube','whatsapp'].map(k=>[k,(v[k]||'').trim()]).filter(([,v])=>v))});
    function profileFields(p = {}, part = 'all', categoryOptions = [], context = null) {
                const identity = `<div class="business-field-grid"><div>${field('legalName', 'Razón social', 'text', p.legalName || '', 'required maxlength="200" autocomplete="organization"')}<small>Como aparece en el registro tributario.</small></div><div>${field('ruc', 'RUC de Ecuador', 'text', p.ruc || '', 'required inputmode="numeric" pattern="[0-9]{13}" minlength="13" maxlength="13" aria-describedby="rucHelp"')}<small id="rucHelp">13 dígitos. El estado tributario no se verifica automáticamente.</small></div><div class="full-width">${field('activity', 'Actividad del negocio', 'text', p.activity || '', 'required maxlength="100" placeholder="Describe la actividad registrada del negocio"')}</div><div class="full-width business-category-field"><label for="category">Tipo de negocio</label><select id="category" name="category" ${part === 'identity' ? 'required' : ''} aria-describedby="businessCategoryHelp"><option value="">${part === 'identity' ? 'Selecciona el tipo de negocio' : context?.source === 'ACTIVITY' ? 'Sin asignar · ejemplos según actividad: ' + esc(context.name) : 'Sin categoría asignada'}</option>${[...new Set(categoryOptions.map(c => c.group))].map(group => `<optgroup label="${esc(group)}">${categoryOptions.filter(c => c.group === group).map(c => `<option value="${esc(c.id)}" ${c.id === p.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`).join('')}</select><small id="businessCategoryHelp">Define los ejemplos de promociones que verá el dueño. No cambia su actividad fiscal ni crea promociones automáticamente.</small></div></div>`;;
        const contact = `<input type="hidden" name="email" value="${esc(p.email||'')}"><div class="business-field-grid"><div>${field('contactName', 'Persona de contacto', 'text', p.contactName || '', 'required maxlength="120" autocomplete="name"')}</div><div>${field('phone', 'Teléfono de contacto', 'tel', p.phone || '', 'required maxlength="30" autocomplete="tel" placeholder="+593 99 123 4567"')}</div><div>${field('province', 'Provincia', 'text', p.province || '', 'required maxlength="80" autocomplete="address-level1"')}</div><div>${field('city', 'Ciudad', 'text', p.city || '', 'required maxlength="80" autocomplete="address-level2"')}</div><div class="full-width">${field('address', 'Dirección del negocio', 'text', p.address || '', 'required maxlength="250" autocomplete="street-address" placeholder="Calle principal, número y referencia"')}</div><div class="full-width">${field('website', 'Página web (opcional)', 'url', p.website || '', 'maxlength="250" placeholder="https://negocio.com"')}</div></div>`;
        const social = `<details class="social-fields" ${part === 'all' ? 'open' : ''}><summary>Redes sociales (opcionales)</summary><p class="small">Pega el enlace completo de cada perfil. Puedes actualizarlos cuando lo necesites.</p>${[['instagram','Instagram'],['facebook','Facebook'],['tiktok','TikTok'],['youtube','YouTube'],['whatsapp','WhatsApp']].map(([key,label])=>field(key,label,'url',p.socialLinks?.[key]||'','maxlength="250" placeholder="https://…"')).join('')}</details>`;
        return part === 'identity' ? identity : part === 'contact' ? contact + social : `<h3>Identidad del negocio</h3>${identity}<h3 class="profile-section-title">Contacto y ubicación</h3>${contact}${social}`;
    }
        async function openBusinessRegistration() {
        if (document.querySelector('#commercialDialog')) return;
        const session = state.token;;
                const d = document.createElement('dialog'); d.id = 'commercialDialog'; d.className = 'commercial-dialog business-registration';
        d.innerHTML='<h2>Nuevo negocio</h2><p role="status">Cargando tipos de negocio…</p><button type="button" id="cancelCategoryLoad">Cerrar</button>';
        document.body.append(d); d.showModal(); d.querySelector('#cancelCategoryLoad').onclick=()=>d.close(); d.addEventListener('close',()=>d.remove());
        let categoryOptions;
        try {
            const catalog=await api('/api/platform/business-categories');
            if(!d.isConnected || state.token!==session){d.close();return;}
            if(!Array.isArray(catalog.categories)||!catalog.categories.length)throw new Error('No se pudo cargar el catálogo de negocios.');
            categoryOptions=catalog.categories;
        } catch(issue) {
            if(!d.isConnected || state.token!==session){d.close();return;}
            d.innerHTML=`<h2>Nuevo negocio</h2><p role="alert">${esc(issue.message)}</p><div class="row"><button type="button" id="cancelCategoryLoad" class="quiet">Cerrar</button><button type="button" id="retryCategoryLoad">Volver a intentar</button></div>`;
            d.querySelector('#cancelCategoryLoad').onclick=()=>d.close();d.querySelector('#retryCategoryLoad').onclick=()=>{d.close();d.remove();openBusinessRegistration();};return;
        };
                d.innerHTML = `<div class="registration-heading"><div><span class="eyebrow">Nuevo negocio</span><h2>Todo listo desde el primer día.</h2></div><button type="button" class="quiet" id="closeRegistration" aria-label="Cerrar registro">Cerrar</button></div><ol class="registration-steps" aria-label="Pasos del registro"><li data-registration-step="0">1 <span>Negocio</span></li><li data-registration-step="1">2 <span>Contacto</span></li><li data-registration-step="2">3 <span>Revisión</span></li></ol><form id="businessRegistration" novalidate><fieldset data-registration-panel="0"><legend>¿Cómo se llama el negocio?</legend>${field('name', 'Nombre comercial', 'text', '', 'required maxlength="120" placeholder="El nombre que reconocerán tus clientes"')}${profileFields({}, 'identity', categoryOptions)}</fieldset><fieldset data-registration-panel="1" hidden><legend>¿Cómo podemos contactar al negocio?</legend>${profileFields({}, 'contact')}</fieldset><fieldset data-registration-panel="2" hidden><legend>Primera sucursal y revisión</legend><div class="business-field-grid"><div>${field('firstBranchName', 'Nombre de la primera sucursal', 'text', 'Principal', 'required maxlength="120"')}</div><div>${field('firstBranchCode', 'Código interno', 'text', 'PRINCIPAL', 'required maxlength="40"')}</div></div><div class="registration-summary" id="registrationSummary"></div><p class="small">La tarjeta del negocio funcionará en todas sus sucursales. Podrás añadir más locales después.</p><details><summary>Enlace, moneda y zona horaria</summary>${field('slug', 'Enlace del registro de clientes', 'text', '', 'required pattern="[a-z0-9][a-z0-9-]{2,59}" minlength="3" maxlength="60"')}<p class="small">Se genera a partir del nombre comercial. Usa letras sin tildes, números y guiones.</p>${select('currency', 'Moneda', [['USD','USD · Dólar'],['EUR','EUR · Euro'],['COP','COP · Peso colombiano'],['PEN','PEN · Sol'],['MXN','MXN · Peso mexicano']], 'USD')}${field('timezone', 'Zona horaria', 'text', 'America/Guayaquil', 'required')}</details></fieldset><div class="registration-actions"><button type="button" class="quiet" id="registrationBack" hidden>Volver</button><button type="submit" id="registrationNext">Continuar →</button></div></form>`;;
                const f=d.querySelector('form'); let step=0, slugEdited=false;;
        const busy=()=>f.getAttribute('aria-busy')==='true';
        d.querySelector('#closeRegistration').onclick=()=>{if(!busy())d.close();}; d.addEventListener('cancel',e=>{if(busy())e.preventDefault();}); d.addEventListener('close',()=>d.remove());
        f.elements.slug.addEventListener('input',()=>{slugEdited=true;});
        f.elements.name.addEventListener('input',()=>{if(!slugEdited)f.elements.slug.value=f.elements.name.value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);});
        const show=()=>{
            d.querySelectorAll('[data-registration-panel]').forEach(p=>p.hidden=Number(p.dataset.registrationPanel)!==step);
            d.querySelectorAll('[data-registration-step]').forEach(p=>{const current=Number(p.dataset.registrationStep)===step;p.classList.toggle('current',current);if(current)p.setAttribute('aria-current','step');else p.removeAttribute('aria-current');});
            d.querySelector('#registrationBack').hidden=step===0;d.querySelector('#registrationNext').textContent=step===2?'Crear negocio':'Continuar →';
                        if(step===2){const v=Object.fromEntries(new FormData(f));d.querySelector('#registrationSummary').innerHTML=`<strong>${esc(v.name)}</strong><p>${esc(v.legalName)} · RUC ${esc(v.ruc)}</p><p>Tipo de negocio: <strong>${esc(categoryOptions.find(c=>c.id===v.category)?.name)}</strong></p><p>${esc(v.contactName)}<br>${esc(v.phone)} · ${esc(v.city)}, ${esc(v.province)}</p><p>${esc(v.address)}</p>`;}
            d.querySelector(`[data-registration-panel="${step}"] input`)?.focus();d.scrollTop=0;
        };
        const validate=all=>{
            const fields=[...d.querySelectorAll(all?'fieldset input,fieldset select':`[data-registration-panel="${step}"] input,[data-registration-panel="${step}"] select`)];
            for(const input of fields){input.setCustomValidity(input.required&&!input.value.trim()?'Completa este dato para continuar.':'');if(!input.checkValidity()){step=Number(input.closest('[data-registration-panel]').dataset.registrationPanel);show();const details=input.closest('details');if(details)details.open=true;input.reportValidity();return false;}}
            return true;
        };
        f.addEventListener('submit',e=>{if(busy()){e.preventDefault();e.stopImmediatePropagation();return;}if(!validate(step===2)){e.preventDefault();e.stopImmediatePropagation();return;}if(step<2){e.preventDefault();e.stopImmediatePropagation();step++;show();}},true);
        f.addEventListener('input',e=>{if(e.target.setCustomValidity)e.target.setCustomValidity('');});
        d.querySelector('#registrationBack').onclick=()=>{if(!busy()){step--;show();}};
        form('businessRegistration',async(v)=>{
            const session=state.token;
            const result=await api('/api/platform/businesses',{name:v.name.trim(),slug:v.slug,currency:v.currency,timezone:v.timezone,firstBranch:{name:v.firstBranchName.trim(),code:v.firstBranchCode.trim()},profile:profilePayload(v)});
            if(session!==state.token||!d.isConnected)return;
            d.close();await listBusinesses().catch(()=>{if(session===state.token)app.innerHTML='<section class="panel"><h2>Negocio creado</h2><p>Vuelve a abrir la lista para consultar sus datos.</p></section>';});
            if(session!==state.token)return;
            const panel=document.createElement('section');panel.className='panel business-created';panel.innerHTML=`<span class="eyebrow">Registro completado</span><h2>${esc(v.name)} ya está creado.</h2><p>Guarda esta credencial y entrégala al dueño por un medio privado. Solo se muestra ahora.</p><div class="code">${esc(result.ownerToken)}</div><p>Registro de clientes: <a href="${esc(result.enrollmentPath)}">${esc(result.enrollmentPath)}</a></p><button type="button" id="openCreatedBusiness">Ver datos del negocio</button>`;app.prepend(panel);
            panel.querySelector('#openCreatedBusiness').onclick=handle(async()=>{selected=result.tenantId;pane='profile';offset=0;await loadAccount();});notice('Negocio y primera sucursal creados.');
        });show();
    }
    async function renderBusinessProfile(root) {
        const path=platform?`/api/platform/tenants/${selected}/profile`:'/api/staff/business-profile';
        const profileAdmin=platform||document.querySelector('meta[name="lumina-wallet-agency"]')?.content==='yes';
        const session=state.token, tab=state.tab, currentPane=pane, tenant=selected, request=String(++requestVersion);
        root.dataset.profileRequest=request; root.innerHTML='<section class="panel" role="status">Cargando datos del negocio…</section>';
        const valid=()=>root.isConnected&&state.tab===tab&&pane===currentPane&&session===state.token&&root.dataset.profileRequest===request&&(!profileAdmin||tenant===selected);
        let data;
        try { data=await api(path); } catch(issue) {
            if(!valid())return;
            root.innerHTML=`<section class="panel"><h2>No pudimos cargar la ficha</h2><p role="alert">${esc(issue.message)}</p><button type="button" id="reloadBusinessProfile">Volver a intentar</button></section>`;
            root.querySelector('#reloadBusinessProfile').onclick=()=>renderBusinessProfile(root);return;
        }
        if(!valid())return;let version=data.version, savedProfile=data.profile;
        const protectedFields=['legalName','ruc','activity','province','city','address','category'];;
        const requests=data.requests||[], pending=requests.find(r=>r.status==='PENDING');
                root.innerHTML=`<section class="panel business-profile"><div class="commercial-heading-row"><div><span class="eyebrow">Datos del negocio</span><h2>${esc(data.business.name)}</h2><p>${profileAdmin?'Revisa la información del negocio y documenta las correcciones.':'Actualiza tu contacto y tus redes. Tu identidad y ubicación se mantienen protegidas.'}</p></div><span class="profile-status">${data.profile?'Ficha completa':'Requiere completar datos'}</span></div>
            <div class="profile-lock"><strong>${profileAdmin?'Cambios con verificación':'Datos protegidos por la administración'}</strong><p>${profileAdmin?'Para cambiar razón social, RUC, categoría, actividad o ubicación, verifica la solicitud y registra el motivo.':'La razón social, el RUC, la categoría, la actividad y la ubicación solo pueden ser corregidos por el administrador.'}</p>${!profileAdmin?'<button type="button" class="quiet" id="jumpToProfileRequest">Solicitar una corrección ↓</button>':''}</div>
            ${data.profile||profileAdmin?`<form id="businessProfileForm">${profileFields(data.profile||data.registration||{}, 'all', data.categoryOptions||[], data.categoryContext)}${profileAdmin?`<div id="correctionReasonWrap" hidden>${field('correctionReason','Qué verificaste y por qué realizas el cambio','text','','minlength="10" maxlength="500" placeholder="Referencia de la solicitud y verificación realizada"')}</div>`:''}<p class="small">La ficha es privada para el dueño y el administrador. Registrar un RUC no certifica su situación tributaria.</p><button type="submit">${profileAdmin?'Guardar datos verificados':'Guardar contacto y redes'}</button><p id="profileSaved" role="status"></p></form>`:`<p>${data.registration?esc(data.registration.contactName)+' · '+esc(data.registration.phone):''}</p><p>El administrador debe completar la ficha inicial. Envía abajo los datos que necesita revisar. Tus tarjetas y operaciones siguen disponibles.</p>`}</section>
            <section class="panel profile-requests" id="profileRequests"><h2>${profileAdmin?'Solicitudes de corrección':'Comunícate con el administrador'}</h2><p>Esta solicitud queda en el panel de administración; no modifica los datos ni envía un correo.</p>${!profileAdmin&&!pending?'<form id="profileRequestForm"><label for="profileRequestDetails">Qué dato necesitas corregir</label><textarea id="profileRequestDetails" name="details" rows="4" required minlength="10" maxlength="1000" placeholder="Indica el dato actual, el dato correcto y el motivo. No incluyas contraseñas."></textarea><button>Enviar solicitud de corrección</button></form>':''}${pending&&!profileAdmin?'<p class="profile-status" role="status">Tienes una solicitud pendiente de revisión.</p>':''}<div class="request-list">${requests.map(r=>`<article class="request-card"><div class="commercial-heading-row"><strong>${({PENDING:'Pendiente',RESOLVED:'Atendida',REJECTED:'No aprobada'})[r.status]||esc(r.status)}</strong><span class="small">${date(r.createdAt)}</span></div><p class="request-text">${esc(r.details)}</p>${r.response?`<p><strong>Respuesta del administrador:</strong> ${esc(r.response)}</p>`:''}${profileAdmin&&r.status==='PENDING'?`<form id="resolveProfileRequest" data-request-id="${esc(r.id)}">${select('resolution','Resultado de la revisión',[['RESOLVED','Atendida · datos verificados'],['REJECTED','No aprobada · explicar el motivo']],'RESOLVED')}<label for="resolutionResponse">Respuesta para el dueño</label><textarea name="response" id="resolutionResponse" required minlength="10" maxlength="1000" rows="3"></textarea><label class="check"><input name="reviewed" type="checkbox" required>Revisé la solicitud. Si requiere correcciones, ya guardé los datos verificados arriba.</label><button>Guardar respuesta y cerrar solicitud</button></form>`:''}</article>`).join('')||'<p>Aún no hay solicitudes.</p>'}</div><p class="small">Se muestran las diez solicitudes más recientes.</p></section>`;;
        const f=root.querySelector('#businessProfileForm');
        if(f){
            if(!profileAdmin)protectedFields.forEach(name=>{const input=f.elements[name];if(input.tagName==='SELECT')input.disabled=true;else input.readOnly=true;input.setAttribute('aria-description','Solo el administrador puede corregir este dato.');});;
            const syncReason=()=>{if(!profileAdmin)return;const changed=!savedProfile||protectedFields.some(k=>f.elements[k].value.trim()!==(savedProfile[k]||'').trim());root.querySelector('#correctionReasonWrap').hidden=!changed;f.elements.correctionReason.required=changed;};
            f.addEventListener('input',syncReason);f.addEventListener('change',syncReason);syncReason();;
            form('businessProfileForm',async(v)=>{
                if(!valid())return;
                if(!profileAdmin)v.category=savedProfile?.category||'';
                let result;
                try{result=await api(path,{expectedVersion:version,profile:profilePayload(v),reason:v.correctionReason||''},'PUT');}
                catch(issue){
                    if(issue.code==='PROFILE_CHANGED'&&valid()&&!root.querySelector('.profile-conflict')){
                        const recovery=document.createElement('div');recovery.className='profile-conflict';recovery.innerHTML='<p>Otra persona guardó cambios. Tu edición sigue aquí. Recarga para revisar la ficha vigente antes de volver a guardar.</p><button type="button" class="quiet">Recargar ficha guardada</button>';
                        recovery.querySelector('button').onclick=()=>{if(!root.querySelector('form[aria-busy="true"]'))window.loyaltyAdminLeave(()=>renderBusinessProfile(root));};root.querySelector('.business-profile').append(recovery);
                    }throw issue;
                }
                if(!valid())return;version=result.version;savedProfile=result.profile;root.querySelector('.profile-conflict')?.remove();root.querySelector('.profile-status').textContent='Ficha completa';root.querySelector('#profileSaved').textContent='Datos guardados.';syncReason();if(profileAdmin)f.elements.correctionReason.value='';f.adminSaved?.();
            });
        }
        root.querySelector('#jumpToProfileRequest')?.addEventListener('click',()=>{root.querySelector('#profileRequests').scrollIntoView({behavior:'smooth'});root.querySelector('#profileRequestDetails')?.focus({preventScroll:true});});
        form('profileRequestForm',async(v,f)=>{if(!valid())return;const payload={details:v.details.trim()};await api('/api/staff/business-profile/requests',payload,'POST',operationKey(f,payload));if(valid())await renderBusinessProfile(root);});
        form('resolveProfileRequest',async(v,f)=>{if(!valid())return;if(v.reviewed!=='on')throw new Error('Confirma que revisaste la solicitud.');await api(`/api/platform/tenants/${data.business.id}/profile-requests/${f.dataset.requestId}`,{status:v.resolution,response:v.response.trim()},'PUT');if(valid())await renderBusinessProfile(root);});
        window.LoyaltyAdministration.profile(root,data,{path:platform?`/api/platform/tenants/${tenant}`:'/api/staff',business:data.business,valid});
    }
    function login() {

        exit.hidden=true;
        app.innerHTML=`<section class="narrow"><div class="eyebrow">Administración de plataforma</div><h1>Cada negocio,<br>bien acompañado.</h1><p>Administra membresías, pagos y permanencia. Consulta cómo crece tu comunidad.</p><section class="panel"><h2>Entrar a la plataforma</h2><form id="platformLogin">${field('platformToken','Credencial de plataforma','password','','required autocomplete="off"')}<button type="submit">Entrar</button></form><p class="commercial-note">Usa tu credencial de administración. Si administras una tienda, entra desde el acceso de negocios.</p></section><a href="/">Ir al acceso de negocios</a></section>`;
        form('platformLogin',async v=>{state.token=v.platformToken.trim();try{await platformHome()}catch(e){state.token='';throw e}});
    }
    async function platformHome() {
        ++requestVersion; selected=null; exit.hidden=false;
        app.innerHTML='<div id="platformAnalytics"></div>';
        await window.LoyaltyManagement.overview(document.querySelector('#platformAnalytics'),{
            unauthorized:()=>{state.token='';login();notice('La credencial de plataforma no es válida.');},
            manage:()=>listBusinesses(),open:async(id,nextPane)=>{selected=id;pane=nextPane;offset=0;await loadAccount();}
        });
    }
    async function listBusinesses(query='',page=0) {
        const ticket=++requestVersion;
        const data=await api(`/api/platform/tenants?q=${encodeURIComponent(query)}&offset=${page}`);
                if(ticket!==requestVersion)return;
        exit.hidden=false;selected=null;
        app.innerHTML=`<div class="commercial-head"><div><div class="eyebrow">Tu plataforma</div><h1>Tus negocios, en orden.</h1><p>Busca un negocio, revisa su cuenta o registra uno nuevo.</p></div><div class="row"><button id="platformStats" class="quiet">Estadísticas globales</button><button id="newBusiness">Añadir negocio</button><button class="quiet" id="addExistingLocation">Añadir local a un negocio</button></div></div><div class="commercial-stats">${stat('En esta página',data.items.length)}${stat('Activos',data.items.filter(x=>x.state==='ACTIVE').length)}${stat('Suspendidos',data.items.filter(x=>x.state==='SUSPENDED').length)}${stat('Clientes de esta página',data.items.reduce((a,b)=>a+b.clients,0))}</div><section class="panel"><form id="businessSearch" class="commercial-search"><div>${field('query','Buscar negocio por nombre o RUC','search',query,'maxlength="100" placeholder="Escribe para ver sugerencias…"')}</div><button type="submit">Buscar</button></form>${table(['Negocio','Estado','Clientes','Saldo emitido','Próximo cargo',''],data.items.map(b=>`<tr><td class="commercial-identity">${esc(b.name)}<small>${b.ruc ? 'RUC ' + esc(b.ruc) : 'Ficha por completar'}${b.city ? ' · ' + esc(b.city) : ''}</small>${b.pendingProfileRequests?'<span class="request-badge">Solicitud de corrección pendiente</span>':''}</td><td>${badge(b.state)}</td><td>${b.clients}</td><td>${money(b.balanceMinor,b.currency)}</td><td>${date(b.nextChargeOn)}</td><td><button class="quiet" data-business="${esc(b.id)}">Administrar</button></td></tr>`),'Añade tu primer negocio para empezar.')}<div class="commercial-pager"><button class="quiet" id="listPrev" ${page===0?'disabled':''}>Anterior</button><span>Página ${Math.floor(page/50)+1}</span><button class="quiet" id="listNext" ${data.nextOffset===null?'disabled':''}>Siguiente</button></div><p class="commercial-note">Los saldos corresponden a cargos emitidos. Los cargos programados se actualizan en segundo plano y al abrir cada cuenta. Cada negocio conserva su propia moneda.</p></section>`;
        attachPredictiveSearch(document.querySelector('#query'),{
            belowForm:true,
            load:async (q,signal)=>(await api('/api/platform/tenant-suggestions?q='+encodeURIComponent(q),undefined,'GET',null,signal)).items,
            label:row=>row.name,description:row=>[row.ruc?'RUC '+row.ruc:'Ficha por completar',row.city].filter(Boolean).join(' · '),
            choose:async row=>{selected=row.id;pane='administration';offset=0;await loadAccount();}
        });
        form('businessSearch',v=>listBusinesses(v.query,0));action('listPrev',()=>listBusinesses(query,Math.max(0,page-50)));action('listNext',()=>listBusinesses(query,data.nextOffset));
        document.querySelectorAll('[data-business]').forEach(b=>b.onclick=handle(async()=>{selected=b.dataset.business;pane='administration';offset=0;await loadAccount()}));
        action('newBusiness',openBusinessRegistration);action('platformStats',platformHome);
        action('addExistingLocation',()=>{
            if(!data.items.length){notice('Busca primero el negocio al que pertenece este local.');return;}
            dialog('Relacionar un nuevo local',`${select('tenantId','Negocio que comparte la tarjeta',data.items.map(b=>[b.id,b.name]))}${field('name','Nombre del nuevo local','text','','required maxlength="120"')}${field('code','Código del local','text','','required maxlength="40"')}<p>El local se añade como sucursal del negocio seleccionado. Los clientes conservan su tarjeta y saldo. La lista corresponde a tu búsqueda actual.</p>`,async(v,f)=>{
                const payload={name:v.name,code:v.code};await api(`/api/platform/tenants/${encodeURIComponent(v.tenantId)}/branches`,payload,'POST',operationKey(f,payload));
                selected=v.tenantId;pane='branches';await loadAccount();notice('Local añadido al mismo negocio.');
            },'Añadir local');
        });
    }
    async function renderLocations(root) {
        return window.LoyaltyAdministration.branches(root,{path:endpoint(),business:accountData.business});
    }
    async function loadAccount() {

        const ticket=++requestVersion,session=state.token,tenant=selected,currentPane=pane;const result=await api(`${endpoint()}/account?offset=${offset}`);
        if(ticket!==requestVersion||state.token!==session||selected!==tenant||pane!==currentPane)return;accountData=result;renderAccount();
    }
    function shell() {
        const d=accountData,b=d.business;
        if(platform){
            app.innerHTML=`<div class="commercial-head"><div><button class="quiet" id="backBusinesses">← Resumen global</button><h1>${esc(b.name)}</h1><p>En la plataforma desde ${date(b.joinedAt)} · ${b.tenureDays} días · ${esc(b.currency)}</p></div>${badge(d.access.effectiveState)}</div><div id="commercialRoot" class="commercial-account"></div>`;
            action('backBusinesses',platformHome);
                }
        const root=document.querySelector(platform?'#commercialRoot':'#content');if(!root)return null;
        root.innerHTML=`<nav aria-label="Administración de cuenta">${(platform?[['administration','Centro de control'],['profile','Mi negocio'],['branches','Sucursales'],['team','Equipo y accesos'],['clients','Clientes'],['activity','Actividad'],['operations','Operación y equipo'],['walletHealth','Estado de tarjetas'],['account','Mi cuenta'],['membership','Membresía'],['access','Estado del negocio'],['notices','Avisos'],['metrics','Informes']]:[['account','Estado de cuenta'],['notices','Avisos']]).map(([key,label])=>`<button data-commercial-pane="${key}" class="${pane===key?'active':''}">${label}</button>`).join('')}</nav><div id="commercialPane"></div>`;
        root.querySelectorAll('[data-commercial-pane]').forEach(b=>b.onclick=handle(async()=>{window.loyaltyAdminLeave(()=>{if(document.querySelector('form[aria-busy="true"]'))return;pane=b.dataset.commercialPane;renderAccount();})}));
        return document.querySelector('#commercialPane');
;
    }
        function renderAccount() {
        const root=shell();if(!root)return;
        if(pane==='administration'){window.LoyaltyAdministration.home(root,{path:endpoint(),business:accountData.business});}
        else if(pane==='account'){renderStatement(root);}
        else if(pane==='profile'){renderBusinessProfile(root).catch(e=>notice(e.message));}
        else if(['team','activity','clients','operations','walletHealth'].includes(pane)){const methods={team:'team',activity:'activity',clients:'customers',operations:'operations',walletHealth:'walletHealth'};window.LoyaltyManagement[methods[pane]](root,{path:endpoint(),business:accountData.business}).catch(e=>notice(e.message));}
        else if(pane==='branches'){renderLocations(root).catch(e=>notice(e.message));}
        else if(pane==='membership'){renderMembership(root);}
        else if(pane==='access'){renderAccess(root);}
        else if(pane==='notices'){renderNotices(root);}
        else if(pane==='metrics'){renderMetrics(root).catch(e=>notice(e.message));}
    }
    window.loyaltyCommercialNavigate=next=>{if(!accountData||!state.token)return;pane=next;renderAccount();document.querySelector('#commercialPane h2')?.focus();};
    function warnings(d) {
        const a=d.access,s=d.summary,m=d.membership;
        return `${a.effectiveState!=='ACTIVE'?`<div class="commercial-alert"><strong>${a.effectiveState==='CLOSED'?'Negocio dado de baja':'Operaciones suspendidas'}</strong><p>${a.overdueSuspension?'Hay cargos pendientes fuera del plazo de gracia. Al saldarlos, el acceso se recupera automáticamente.':esc(a.reason)}</p><p>Los clientes y sus saldos se conservan. Puedes seguir consultando esta cuenta.</p></div>`:''}${s.overdueMinor>0?`<div class="commercial-alert">Saldo vencido: <strong>${money(s.overdueMinor,d.business.currency)}</strong>. Revisa los cargos pendientes.</div>`:''}${s.nextDueOn && s.nextDueOn>=d.today && s.nextDueOn<=new Date(Date.parse(d.today+'T12:00:00Z')+7*864e5).toISOString().slice(0,10)?`<div class="commercial-alert info">Tienes un vencimiento próximo: <strong>${date(s.nextDueOn)}</strong>.</div>`:''}${!m?'<p class="commercial-note">Todavía no se ha configurado una membresía. No se generan cargos recurrentes.</p>':''}`;
    }
    function renderStatement(root) {
        const d=accountData,c=d.business.currency,m=d.membership;
        root.innerHTML=`${warnings(d)}<div class="commercial-stats">${stat('Saldo pendiente',money(d.summary.balanceMinor,c))}${stat('Saldo vencido',money(d.summary.overdueMinor,c))}${stat(d.summary.nextDueOn&&d.summary.nextDueOn<d.today?'Vencimiento más antiguo':'Próximo vencimiento',d.summary.nextDueOn?date(d.summary.nextDueOn):'Sin cargos')}${stat('Próximo cargo',m?.plan.recurring?date(m.nextChargeOn):'Sin programación')}</div><section class="panel"><div class="commercial-heading-row"><h2>Cargos y vencimientos</h2>${platform?'<button id="addCharge">Añadir cargo</button>':''}</div>${m?`<p>${esc(m.plan.name)} · ${money(m.branchMonthlyMinor??m.plan.feeMinor,c)} cada ${m.plan.intervalMonths} mes(es)${m.plan.walletAgreement?' · Total de las sucursales registradas':''} · Alta de membresía: ${date(m.plan.startedOn)} · ${m.plan.recurring?'Programación activa':'Programación pausada'}</p>`:''}${table(['Concepto','Vencimiento','Importe','Pendiente','Estado',...(platform?['Acciones']:[])],d.invoices.map(i=>`<tr><td>${esc(i.description)}${i.periodStart?`<small>${date(i.periodStart)} → ${date(i.periodEnd)} · v${i.planVersion}</small>`:''}<small>${esc(i.id)}</small>${i.voidReason?`<small>Motivo: ${esc(i.voidReason)}</small>`:''}</td><td>${date(i.dueOn)}</td><td>${money(i.amountMinor,c)}</td><td>${money(i.remainingMinor,c)}</td><td>${badge(i.status)}</td>${platform?`<td>${i.remainingMinor>0?`<button data-pay="${i.id}">Registrar pago</button>`:''}${i.status!=='VOID'&&i.paidMinor===0?` <button class="quiet" data-void="${i.id}">Anular</button>`:''}</td>`:''}</tr>`))}</section><section class="panel"><h2>Pagos registrados</h2>${table(['Referencia','Fecha','Medio','Importe','Estado',...(platform?['']:[])],d.payments.map(p=>`<tr><td>${esc(p.reference)}<small>Cargo: ${esc(p.invoiceId)}</small></td><td>${date(p.paidOn)}</td><td>${esc(names[p.method])}</td><td>${money(p.amountMinor,c)}</td><td>${p.reversed?'Revertido':'Aplicado'}${p.reversalReason?`<small>${esc(p.reversalReason)}</small>`:''}</td>${platform?`<td>${!p.reversed?`<button class="quiet" data-reverse="${p.id}">Revertir</button>`:''}</td>`:''}</tr>`))}</section><div class="commercial-pager"><button class="quiet" id="accountPrev" ${offset===0?'disabled':''}>Anterior</button><span>Página ${Math.floor(offset/100)+1} · ${d.summary.invoiceCount} cargos / ${d.paymentCount} pagos</span><button class="quiet" id="accountNext" ${Math.max(d.summary.invoiceCount,d.paymentCount)<=offset+100?'disabled':''}>Siguiente</button></div><p class="commercial-note">Los pagos son registros administrativos de cobros recibidos. No se debita una tarjeta ni una cuenta bancaria desde este panel. Los cargos no sustituyen una factura fiscal.</p>`;
        action('accountPrev',async()=>{offset=Math.max(0,offset-100);await loadAccount()});action('accountNext',async()=>{offset+=100;await loadAccount()});
        window.LoyaltyAdministration.account(root,{path:endpoint(),business:d.business},d);
        if(!platform)return;
        action('addCharge',()=>dialog('Añadir cargo',`${field('description','Concepto','text','','required maxlength="200"')}${amount('amount',`Importe (${c})`)}${field('dueOn','Vencimiento','date',d.today,'required')}`,async(v,f)=>{const payload={description:v.description,amountMinor:minor(v.amount),dueOn:v.dueOn};await api(`${endpoint()}/charges`,payload,'POST',operationKey(f,payload));await loadAccount()},'Crear cargo'));
        root.querySelectorAll('[data-pay]').forEach(b=>b.onclick=()=>{
            const i=d.invoices.find(i=>i.id===b.dataset.pay);
            dialog('Registrar pago recibido',`${amount('amount',`Importe (${c})`,(i.remainingMinor/100).toFixed(2))}${field('reference','Referencia única del comprobante','text','','required maxlength="100"')}${select('method','Medio de pago',Object.entries(names).filter(([v])=>['TRANSFER','CASH','CARD','OTHER'].includes(v)),'TRANSFER')}${field('paidOn','Fecha del pago','date',d.today,`required max="${d.today}"`)}`,async(v,f)=>{const payload={invoiceId:i.id,amountMinor:minor(v.amount),reference:v.reference,method:v.method,paidOn:v.paidOn};await api(`${endpoint()}/payments`,payload,'POST',operationKey(f,payload));await loadAccount()},'Registrar pago',`${i.description}. Pendiente: ${money(i.remainingMinor,c)}. Se permiten pagos parciales.`);
        });
        function correction(path,title,message){dialog(title,field('reason','Motivo','text','','required maxlength="500"'),async(v,f)=>{await api(endpoint()+path,v,'POST',operationKey(f,v));await loadAccount()},'Confirmar',message)}
        root.querySelectorAll('[data-void]').forEach(b=>b.onclick=()=>correction(`/charges/${b.dataset.void}/void`,'Anular cargo','Se conserva el cargo y el motivo en el historial. Solo se pueden anular cargos sin pagos activos.'));
        root.querySelectorAll('[data-reverse]').forEach(b=>b.onclick=()=>correction(`/payments/${b.dataset.reverse}/reverse`,'Revertir registro de pago','El saldo volverá a estar pendiente. Esta corrección no devuelve dinero a una cuenta bancaria.'));
    }
    function renderMembership(root) {
        const d=accountData,p=d.membership?.plan||{name:'',feeMinor:0,startedOn:d.today,nextChargeOn:d.today,intervalMonths:1,dueDays:7,graceDays:7,autoSuspend:false,recurring:true,anchorDay:Number(d.today.slice(-2))};
        const next=d.membership?.nextChargeOn||p.nextChargeOn;
        root.innerHTML=`<div class="commercial-split"><section class="panel"><h2>Membresía del negocio</h2><form id="membershipForm">${field('name','Nombre del plan','text',p.name,'required maxlength="100"')}${amount('fee',`Tarifa (${d.business.currency})`,(p.feeMinor/100).toFixed(2))}${select('intervalMonths','Ciclo',[[1,'Mensual'],[3,'Trimestral'],[6,'Semestral'],[12,'Anual']],p.intervalMonths)}<div class="row"><div>${field('startedOn','Alta de membresía','date',p.startedOn,`required max="${d.today}"`)}</div><div>${field('nextChargeOn','Próximo cargo','date',next,`required min="${d.today}"`)}</div></div><div class="row"><div>${field('anchorDay','Día de corte','number',p.anchorDay,'required min="1" max="31"')}</div><div>${field('dueDays','Días para pagar','number',p.dueDays,'required min="0" max="90"')}</div><div>${field('graceDays','Días de gracia','number',p.graceDays,'required min="0" max="90"')}</div></div><label class="check"><input name="recurring" type="checkbox" ${p.recurring?'checked':''}>Generar cargos recurrentes</label><label class="check"><input name="autoSuspend" type="checkbox" ${p.autoSuspend?'checked':''}>Suspender al superar el plazo de gracia</label><button type="submit">Guardar membresía</button></form></section><section class="panel"><h2>Reglas claras</h2><p>La tarifa nueva se aplica a los cargos futuros. Los cargos ya emitidos conservan su importe y versión.</p><p>El día 31 se ajusta al último día de los meses más cortos y vuelve al 31 cuando corresponde.</p><p>La suspensión automática es opcional. Se activa después del vencimiento más los días de gracia, usando la zona horaria del negocio.</p><p>Pausar los cargos no elimina deudas. Dar de baja el negocio también pausa su membresía; al reactivarlo, debes reanudarla con una fecha de cargo válida.</p><p class="commercial-definition">Vencimiento = fecha del cargo + días para pagar. La suspensión comienza al día siguiente de terminar la gracia.</p></section></div>`;
        form('membershipForm',async v=>{const plan={name:v.name,feeMinor:minor(v.fee),startedOn:v.startedOn,nextChargeOn:v.nextChargeOn,intervalMonths:Number(v.intervalMonths),dueDays:Number(v.dueDays),graceDays:Number(v.graceDays),anchorDay:Number(v.anchorDay),autoSuspend:v.autoSuspend==='on',recurring:v.recurring==='on'};await api(`${endpoint()}/membership`,{expectedVersion:d.membership?.version||0,plan},'PUT');await loadAccount();notice('Membresía guardada. Los cargos anteriores se conservan.')});
    }
    function renderAccess(root) {
        const d=accountData,a=d.access;
        root.innerHTML=`${warnings(d)}<div class="commercial-split"><section class="panel"><h2>Estado del negocio</h2><p>Estado manual: ${badge(a.state)} · Estado actual: ${badge(a.effectiveState)}</p><form id="accessForm">${select('state','Nuevo estado',[['ACTIVE','Activo'],['SUSPENDED','Suspendido'],['CLOSED','Dado de baja']],a.state)}${field('reason','Motivo del cambio','text','','required maxlength="500"')}<button type="submit">Aplicar cambio</button></form></section><section class="panel"><h2>Qué ocurre al suspender</h2><p>Se pausan compras, nuevos canjes, registros y cambios de promociones. Los saldos y el historial permanecen disponibles, y las reservas pueden cancelarse o expirar.</p><p>El dueño conserva el acceso a su cuenta y sus informes. Los demás negocios siguen operando.</p><p>Una suspensión manual requiere reactivación manual. Si se debe a mora automática, pagar todo el saldo fuera de gracia recupera el acceso.</p><p class="commercial-definition">Suspender mantiene los cargos programados. Dar de baja detiene los cargos futuros. Los cargos ya vencidos o emitidos se conservan.</p></section></div><section class="panel"><h2>Historial de estados</h2>${table(['Estado','Motivo','Fecha'],d.accessHistory.map(h=>`<tr><td>${badge(h.state)}</td><td>${esc(h.reason)}</td><td>${date(h.at)}</td></tr>`))}</section><section class="panel"><h2>Actividad administrativa reciente</h2>${table(['Acción','Fecha'],d.history.map(h=>`<tr><td>${esc(({BILLING_PLAN:'Membresía actualizada',BILLING_CHARGE:'Cargo creado',BILLING_PAYMENT:'Pago registrado',BILLING_REVERSAL:'Pago revertido',BILLING_VOID:'Cargo anulado',BUSINESS_ACTIVE:'Negocio activado',BUSINESS_SUSPENDED:'Negocio suspendido',BUSINESS_CLOSED:'Negocio dado de baja',BUSINESS_NOTICE:'Aviso publicado'})[h.action]||'Cambio administrativo')}</td><td>${esc(new Date(h.at).toLocaleString())}</td></tr>`))}</section>`;
        form('accessForm',async v=>{await api(`${endpoint()}/access`,{...v,expectedVersion:a.version},'PUT');await loadAccount();notice('Estado actualizado.')});
    }
    function renderNotices(root) {
        const d=accountData;
        root.innerHTML=`${warnings(d)}${platform?`<section class="panel"><h2>Publicar aviso para el negocio</h2><form id="noticeForm">${field('title','Título','text','','required maxlength="120"')}<label for="body">Mensaje</label><textarea id="body" name="body" rows="4" required maxlength="2000"></textarea><div class="row"><div>${select('severity','Prioridad',[['INFO','Información'],['WARNING','Advertencia'],['URGENT','Urgente']],'INFO')}</div><div>${field('expiresOn','Visible hasta (opcional)','date','',`min="${d.today}"`)}</div></div><button type="submit">Publicar aviso</button></form><p class="commercial-note">Aparecerá dentro del portal del negocio. No se envía por correo ni WhatsApp.</p></section>`:''}<section class="panel"><h2>Avisos vigentes</h2>${d.notices.map(n=>`<article class="commercial-notice">${badge(n.severity)}<h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><p class="small">${date(n.createdAt)}</p>${!platform?`<button class="quiet" data-read="${n.id}" ${n.read?'disabled':''}>${n.read?'Leído':'Marcar como leído'}</button>`:''}</article>`).join('')||'<p>No tienes avisos pendientes.</p>'}</section>`;
        if(platform)form('noticeForm',async(v,f)=>{const payload={...v,expiresOn:v.expiresOn||null};await api(`${endpoint()}/notices`,payload,'POST',operationKey(f,payload));await loadAccount();notice('Aviso publicado en el portal.')});
        root.querySelectorAll('[data-read]').forEach(b=>b.onclick=handle(async()=>{await api(`/api/staff/notices/${b.dataset.read}/read`,{});await loadAccount()}));
    }
    let reportRequest=0, reportResize=null;
    async function renderMetrics(root,days=30) {
        reportResize?.disconnect();
        const ticket=++reportRequest, session=state.token, tab=state.tab, tenant=selected, reportPath=endpoint(), business=accountData.business;
        const valid=()=>root.isConnected&&state.tab===tab&&pane==='metrics'&&ticket===reportRequest&&session===state.token&&(!platform||tenant===selected);
        root.innerHTML='<section class="panel" role="status">Preparando tus informes…</section>';
        let data;
        try{data=await api(`${reportPath}/metrics?days=${days}`);}catch(issue){if(valid()){root.innerHTML=`<section class="panel"><h2>No pudimos cargar el informe</h2><p role="alert">${esc(issue.message)}</p><button type="button" id="retryReport">Reintentar</button></section>`;root.querySelector('#retryReport').onclick=()=>renderMetrics(root,days);}return;}
        if(!valid())return;
        const c=business.currency, formatMoney=value=>new Intl.NumberFormat('es-EC',{style:'currency',currency:c,currencyDisplay:'narrowSymbol'}).format(Number(value||0)/100), n=value=>Number(value||0), percentage=(current,previous)=>previous>0?`${((current-previous)*100/previous).toFixed(1)}% frente al período anterior`:'Sin base anterior para comparar';
        const series=[], from=data.fromDate||data.from.slice(0,10), byDate=new Map(data.daily.map(x=>[x.day,x]));
        for(let i=0;i<days;i++){const day=new Date(Date.parse(from+'T00:00:00Z')+i*86400000).toISOString().slice(0,10);series.push({day,purchases:0,clients:0,salesMinor:0,...byDate.get(day)});}
        const bars=(rows,value,format)=>{const largest=Math.max(1,...rows.map(value));return rows.map(x=>`<div class="report-bar"><div><strong>${esc(x.name)}</strong><span>${esc(format(value(x)))}</span></div><div class="report-bar-track"><span style="width:${Math.min(100,Math.max(0,value(x)/largest*100))}%"></span></div></div>`).join('')||'<p class="report-empty">Todavía no hay datos para este gráfico.</p>';};
        const repeat=Math.max(0,Math.min(100,n(data.repeatRate))), firstOnly=Math.max(0,n(data.activeClients)-n(data.repeatClients));
        const withDetail=data.detailedPurchases==null?null:n(data.detailedPurchases),coverage=withDetail==null||!n(data.purchases)?null:withDetail*100/n(data.purchases);
        const busiest=[...series].filter(x=>x.purchases>0).sort((a,b)=>b.purchases-a.purchases||a.day.localeCompare(b.day))[0];
        const activeDays=series.filter(x=>x.purchases>0).length;
        const reportReading=`<section class="panel report-reading"><div class="section-heading"><div><span class="eyebrow">DEL DATO A LA DECISIÓN</span><h3>Lee tu negocio con contexto.</h3></div></div><div class="report-reading-grid"><article><span class="reading-number">${activeDays}<small> / ${days} días</small></span><h4>Con compras registradas</h4><p>${busiest?`${esc(busiest.day)} tuvo el mayor número: ${busiest.purchases} compras. Si hay empate, se muestra el primer día.`:'Aún no hay compras en este período.'}</p><p class="small">Un día en cero también puede significar que no se registró la actividad.</p></article><article><span class="reading-number">${coverage==null?'—':coverage.toFixed(0)+'%'}</span><h4>Compras con productos detallados</h4><p>${withDetail==null?'El servidor aún no incluye esta medición.':`${withDetail} de ${data.purchases} compras permiten analizar productos y categorías.`}</p><p class="small">Registra productos en caja para entender mejor qué compran. Los totales de las otras compras se conservan.</p></article><article><span class="reading-number">${firstOnly}</span><h4>Compradores con una compra en el período</h4><p>Revisa el Radar de regreso para conocer los ritmos observados antes de decidir una acción.</p><p class="small">Pueden tener compras anteriores fuera de este período. No equivale a clientes nuevos ni a abandono.</p></article></div></section>`;
        root.innerHTML=`<section class="panel report-header"><div class="commercial-heading-row"><div><span class="eyebrow">${esc(business.name)} · Informes</span><h2>Entiende cada regreso.</h2><p>${date(from)} — ${date(data.throughDate||data.through)} · ${esc(business.timezone)} · ${esc(c)}</p></div><div>${select('reportDays','Período',[[7,'Últimos 7 días'],[30,'Últimos 30 días'],[90,'Últimos 90 días'],[365,'Últimos 365 días']],days)}<button type="button" class="quiet" id="openOperationsReport">Operación y equipo →</button><button type="button" class="quiet" id="exportReport">Descargar datos diarios CSV</button></div></div><p class="small">El período actual incluye hoy hasta el momento de consulta. La comparación usa los ${days} días completos anteriores (${date(data.previousFromDate)} — ${date(data.previousThroughDate)}).</p><div class="commercial-stats report-kpis">${stat('Total pagado',formatMoney(data.salesMinor),percentage(n(data.salesMinor),n(data.previousSalesMinor)))}${stat('Compras registradas',data.purchases,percentage(n(data.purchases),n(data.previousPurchases)))}${stat('Compra media',data.purchases?formatMoney(data.salesMinor/data.purchases):'—','Total pagado ÷ compras registradas')}${stat('Premios reclamados',data.redemptions,'Canjes confirmados durante el período')}</div></section>
            ${reportReading}<section class="panel report-trend"><div class="commercial-heading-row"><div><h3>Cómo evoluciona la actividad</h3><p>Incluye los días sin compras con valor cero.</p></div>${select('reportMetric','Ver en el gráfico',[['salesMinor','Total pagado'],['purchases','Compras'],['clients','Clientes que compraron']],'salesMinor')}</div><div id="reportChart" class="report-chart"></div><label for="reportDay">Explorar un día</label><input type="range" id="reportDay" min="0" max="${days-1}" value="${days-1}" step="1"><p id="reportDayDetail" class="report-day-detail" aria-live="polite"></p></section>
            <div class="report-columns"><section class="panel"><h3>Clientes que vuelven</h3><div class="report-repeat"><svg viewBox="0 0 160 160" role="img" aria-label="${repeat.toFixed(1)} por ciento de compradores con dos o más compras"><circle cx="80" cy="80" r="60" fill="none" stroke="#e4eaf2" stroke-width="17"/><circle cx="80" cy="80" r="60" fill="none" stroke="#0b1f3a" stroke-width="17" pathLength="100" stroke-dasharray="${repeat} 100" transform="rotate(-90 80 80)"/><text x="80" y="85" text-anchor="middle">${repeat.toFixed(1)}%</text></svg><div><p><strong>${esc(data.repeatClients)}</strong> con dos o más compras</p><p><strong>${firstOnly}</strong> con una compra</p><p class="small">Entre ${esc(data.activeClients)} compradores distintos del período. Es repetición de compra, no una tasa de retención.</p></div></div></section><section class="panel"><h3>Crecimiento de la comunidad</h3>${bars([{name:'Altas del período anterior',value:n(data.previousNewClients)},{name:'Altas del período actual',value:n(data.newClients)}],x=>x.value,String)}<p>${esc(percentage(n(data.newClients),n(data.previousNewClients)))}</p><p class="small">${esc(data.totalClients)} clientes registrados en total histórico. Las altas no equivalen a compradores.</p></section></div>
            <section class="panel"><h3>Ventas por sucursal</h3>${bars(data.branches||[],x=>n(x.salesMinor),formatMoney)}<details><summary>Ver cifras por sucursal</summary>${table(['Sucursal','Compras','Compradores','Total pagado','Premios'],(data.branches||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${x.purchases}</td><td>${x.clients}</td><td>${formatMoney(x.salesMinor)}</td><td>${x.redemptions}</td></tr>`))}</details><p class="small">Hasta 50 sucursales, ordenadas por total pagado. Un cliente puede comprar en varias; no se suman sus conteos para calcular clientes únicos.</p></section>
            <div class="report-columns"><section class="panel"><h3>Qué categorías se compran más</h3>${bars(data.categories||[],x=>n(x.units),v=>v+' unidades')}<p class="small">Hasta ocho categorías. Solo compras con productos detallados; las compras registradas únicamente por total no se pueden clasificar.</p></section><section class="panel"><h3>Premios más reclamados</h3>${bars(data.topRewards||[],x=>n(x.claims),v=>v+' canjes')}<p class="small">Hasta ocho premios, con entregas confirmadas. El historial conserva los premios de promociones retiradas.</p></section></div>
            <details class="panel report-table"><summary>Consultar los datos diarios</summary>${table(['Día','Compras','Compradores','Total pagado'],series.map(x=>`<tr><td>${date(x.day)}</td><td>${x.purchases}</td><td>${x.clients}</td><td>${formatMoney(x.salesMinor)}</td></tr>`))}<p class="small">Los compradores diarios no se suman para calcular clientes únicos del período.</p></details><p class="commercial-definition">Estos informes consultan las operaciones registradas en Loyalty. No incluyen ventas fuera del sistema, no modifican saldos y no calculan utilidades ni atribuyen ventas a una campaña.</p>`;
        const plot=()=>{
            const metric=root.querySelector('#reportMetric').value,index=Number(root.querySelector('#reportDay').value),values=series.map(x=>n(x[metric])),maximum=Math.max(1,...values),width=Math.max(200,Math.floor(root.querySelector('#reportChart').clientWidth)),right=width-20,x=i=>24+(series.length===1?(right-24)/2:i/(series.length-1)*(right-24)),y=v=>205-v/maximum*170;
            const format=metric==='salesMinor'?formatMoney:v=>new Intl.NumberFormat('es-EC').format(v);
            const points=values.map((v,i)=>`${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' '),ticks=[...new Set([0,metric==='salesMinor'?maximum/2:Math.floor(maximum/2),maximum])];
            root.querySelector('#reportChart').innerHTML=`<svg viewBox="0 0 ${width} 245" role="img" aria-label="${esc(root.querySelector('#reportMetric').selectedOptions[0].textContent)} por día"><title>${esc('Actividad del '+from+' al '+series.at(-1).day)}</title><polygon points="24,205 ${points} ${right},205" fill="#e6effa"/>${ticks.map(v=>`<line x1="24" y1="${y(v)}" x2="${right}" y2="${y(v)}" stroke="#d7e1ee"/><text x="24" y="${y(v)-7}" class="chart-axis">${esc(format(v))}</text>`).join('')}<polyline points="${points}" fill="none" stroke="#0b1f3a" stroke-width="3" stroke-linejoin="round"/><line x1="${x(index)}" x2="${x(index)}" y1="30" y2="205" stroke="#64748b" stroke-dasharray="4 4"/><circle cx="${x(index)}" cy="${y(values[index])}" r="5" fill="#315da8" stroke="white" stroke-width="2"/><text x="24" y="233" class="chart-axis">${esc(series[0].day)}</text><text x="${right}" y="233" text-anchor="end" class="chart-axis">${esc(series.at(-1).day)}</text></svg>`;
            const row=series[index];root.querySelector('#reportDayDetail').textContent=`${row.day} · ${row.purchases} compras · ${row.clients} compradores · ${formatMoney(row.salesMinor)}`;
        };
        root.querySelector('#reportMetric').onchange=plot;root.querySelector('#reportDay').oninput=plot;plot();
        const observer=new ResizeObserver(()=>{if(valid())plot();else observer.disconnect();});reportResize=observer;observer.observe(root.querySelector('#reportChart'));
        root.querySelector('#openOperationsReport').onclick=()=>{reportResize?.disconnect();window.LoyaltyManagement.operations(root,{path:reportPath,business,back:()=>renderMetrics(root,days)},{days});};
        root.querySelector('#reportDays').onchange=e=>renderMetrics(root,Number(e.target.value));
        const radarButton=document.createElement('button');radarButton.type='button';radarButton.id='openReturnRadar';radarButton.textContent='Ver Radar de regreso';root.querySelector('#exportReport').after(radarButton);
        root.querySelector('#openReturnRadar').onclick=()=>{reportResize?.disconnect();window.renderReturnRadar(root,{path:reportPath+'/return-radar',valid,owner:!platform,back:()=>renderMetrics(root,days)});};;
        root.querySelector('#exportReport').onclick=()=>{
            const text='\uFEFFDía,Compras,Compradores,Total pagado,Moneda\r\n'+series.map(x=>[x.day,x.purchases,x.clients,(x.salesMinor/100).toFixed(2),c].join(',')).join('\r\n');
            const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`loyalty-informe-${from}-${series.at(-1).day}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        };
        if (!platform && state.data?.role==='OWNER' && document.querySelector('meta[name="lumina-wallet-owner"]')?.content!=='no') {
            const panel=document.createElement('section');
            panel.className='panel promotion-performance';
            panel.id='promotionPerformance';
            panel.setAttribute('aria-label','Resultados de las promociones');
            panel.innerHTML='<h3>Resultados de las promociones</h3><p role="status">Calculando ventas y canjes…</p>';
            root.querySelector('.report-header').after(panel);
            const url=document.querySelector('meta[name="lumina-management"]') ? '/loyalty-assets/promotion-performance.mjs' : '/promotion-performance.mjs';
            const loadPerformance=()=>import(url).then(({mount})=>{
                if (panel.isConnected && valid()) mount(panel,{days,api,esc,valid});
            }).catch(()=>{
                if (!panel.isConnected || !valid()) return;
                panel.innerHTML='<h3>Resultados de las promociones</h3><p role="alert">No se pudo abrir la comparación.</p><button type="button" class="quiet">Reintentar</button>';
                panel.querySelector('button').onclick=loadPerformance;
            });
            loadPerformance();
        }
        window.LoyaltyAdministration.reports(root,{path:reportPath,business},data,series);
    }
    const baseMerchant=renderMerchant;
    renderMerchant=function(){
        ++requestVersion;
        baseMerchant();const nav=app.querySelector('nav');
        if(state.data.role==='OWNER'){
            for(const [tab,label] of [['business','Mi negocio'],['account','Mi cuenta'],['reports','Informes']]){
                const b=document.createElement('button');b.textContent=label;b.dataset.tab=tab;b.classList.toggle('active',state.tab===tab);
                b.onclick=()=>{state.tab=tab;renderMerchant()};nav.append(b);
            }
            if(state.tab==='business'){renderBusinessProfile(document.querySelector('#content')).catch(e=>notice(e.message));return;}
            if(['account','reports'].includes(state.tab)){pane=state.tab==='reports'?'metrics':'account';offset=0;document.querySelector('#content').innerHTML='<p role="status">Cargando cuenta…</p>';loadAccount().catch(e=>notice(e.message));return;}
        }
        if(state.data.role==='OWNER'&&['administration','branches','team','activity','operations','walletHealth'].includes(state.tab))return;
        showStaffAccess(document.querySelector('#content'));
    };;
    const baseExit=exit.onclick;exit.onclick=async()=>{++requestVersion;document.querySelector('#commercialDialog')?.remove();selected=null;accountData=null;if(platform){state.token='';login()}else await baseExit()};
        if(platform)login();
})();

// Loyalty v023: private, explainable return radar. Reading never sends customer messages.
(() => {
    let viewSequence=0;
    window.renderReturnRadar=function(root,options) {
        const view=++viewSequence,session=state.token;
        let ticket=0,segment='FOCUS',q='',offset=0,timer;
        const valid=()=>view===viewSequence&&root.isConnected&&root.dataset.radarView===String(view)&&state.token===session&&options.valid();
        root.dataset.radarView=String(view);
        root.innerHTML=`<section class="radar-intro panel"><div><span class="eyebrow">RADAR DE REGRESO</span><h2>Convierte una señal<br>en una buena atención.</h2><p>Descubre quién tarda más de lo habitual en volver y quién tiene un premio cerca.</p></div><div class="radar-orbit" aria-hidden="true"><span></span><i></i><b>↗</b></div></section>
            <div class="radar-toolbar">${options.back?'<button type="button" class="quiet" id="radarBack">← Volver al informe</button>':''}<button type="button" class="quiet" id="radarRefresh">Actualizar datos</button><span id="radarUpdated" class="small"></span></div>
            <section class="panel"><h3>¿Por dónde empezamos?</h3><div class="radar-segments" id="radarSegments"></div><form id="radarSearch" class="radar-search"><div><label for="radarQuery">Buscar por nombre</label><input type="search" id="radarQuery" maxlength="100" autocomplete="off" placeholder="Escribe un nombre…"></div><button type="submit">Buscar</button></form><p class="small">Los grupos pueden coincidir: un cliente puede tardar en volver y tener un premio disponible.</p><div id="radarResults" aria-live="polite"></div><div class="radar-pagination"><button type="button" class="quiet" id="radarPrevious" disabled>Anterior</button><span id="radarCount"></span><button type="button" class="quiet" id="radarNext" disabled>Siguiente</button></div></section>
            <section class="panel radar-cohorts"><span class="eyebrow">DE PRIMERA COMPRA A SEGUNDA VISITA</span><h3>¿Cuántos vuelven en 30 días?</h3><p>Agrupamos a los clientes por el mes de su primera compra. Una visita es un día con compras, aunque haya varios comprobantes o sucursales.</p><div id="radarCohorts"></div><p class="small">Solo se calcula el porcentaje cuando han transcurrido los 30 días completos posteriores a la primera compra. Las visitas del mismo día no son un regreso. No demuestra que una campaña causó la compra.</p></section>
            <details class="panel radar-method"><summary>Cómo se calculan estas señales</summary><p>Tomamos hasta los últimos nueve días distintos con compras de cada cliente, dentro de los últimos 365 días, usando la hora del negocio. Con al menos cuatro días y siete días de historial, usamos la mediana de los intervalos: una ausencia excepcional pesa menos que en un promedio.</p><p>La señal aparece al pasar 1,5 veces ese intervalo habitual, redondeado hacia arriba, con un mínimo de siete días. Cuando falta historial mostramos «Ritmo por conocer». Es una señal de atención, no una predicción de abandono.</p><p>Un premio está cerca al alcanzar el 80% del saldo requerido, o faltar un sello. Se evalúa cada promoción por separado y solo las promociones activas. Tener saldo no confirma un canje; caja verifica las condiciones y el estado del negocio.</p><p>El radar consulta datos registrados en Loyalty. Abrirlo no envía mensajes, modifica saldos ni crea descuentos.</p></details>`;
        const groups=[['FOCUS','Oportunidades',null],['LATE','Tardan en volver','late'],['READY','Con premio','ready'],['NEAR','Cerca de un premio','near'],['FIRST','Primera compra pendiente','first'],['ALL','Todos','total']];
        function filters(summary={}) {
            root.querySelector('#radarSegments').innerHTML=groups.map(([id,title,count])=>`<button type="button" data-radar-segment="${id}" aria-pressed="${segment===id}"><span>${title}</span>${count&&summary[count]!=null?`<strong>${esc(summary[count])}</strong>`:''}</button>`).join('');
            root.querySelectorAll('[data-radar-segment]').forEach(b=>b.onclick=()=>{segment=b.dataset.radarSegment;offset=0;load();});
        }
        const cadence=row=>row.cadenceDays==null?'Ritmo por conocer':`Intervalo habitual: ${row.cadenceDays} día${row.cadenceDays===1?'':'s'}`;
        const action=row=>row.late&&(row.readyRewards>0||row.nearRewards>0)?'Revisa su premio antes de atenderlo. Ya tiene un motivo para volver.':row.late?'Consulta su historial para preparar una atención personal.':row.readyRewards>0?'En su próxima visita, revisa el premio y sus condiciones en caja.':row.nearRewards>0?'Muéstrale cuánto le falta para su próximo premio.':row.purchases===0?'Ayúdale a registrar su primera compra cuando te visite.':'Sigue su progreso en la ficha del cliente.';
        async function load() {
            if(!valid())return;
            clearTimeout(timer);const request=++ticket;
            const list=root.querySelector('#radarResults');list.setAttribute('aria-busy','true');
            list.innerHTML='<p role="status">Buscando oportunidades en tus datos…</p>';
            root.querySelector('#radarPrevious').disabled=true;root.querySelector('#radarNext').disabled=true;
            try {
                const data=await api(options.path+'?'+new URLSearchParams({segment,q,offset}));
                if(!valid()||request!==ticket)return;
                filters(data.summary);
                root.querySelector('#radarUpdated').textContent='Consultado: '+new Intl.DateTimeFormat('es-EC',{dateStyle:'short',timeStyle:'short',timeZone:data.timezone}).format(new Date(data.asOf));
                list.innerHTML=data.items.length?`<div class="radar-cards">${data.items.map(row=>`<article class="radar-customer"><div class="radar-customer-head"><span class="customer-avatar" aria-hidden="true">${esc(row.name.slice(0,1))}</span><div><h4>${esc(row.name)}</h4><small>Tarjeta · ${esc(row.cardSuffix)}</small></div></div><div class="radar-tags">${row.late?'<span class="radar-late">Más tiempo de lo habitual</span>':''}${row.readyRewards>0?'<span>Premio por revisar</span>':''}${row.nearRewards>0?'<span>Muy cerca de un premio</span>':''}</div><div class="radar-cadence"><strong>${row.daysSinceLastPurchase==null?'Sin compras registradas':esc(row.daysSinceLastPurchase)+' días desde su última compra'}</strong><span>${esc(cadence(row))}</span>${row.cadenceDays!=null?`<small>${esc(row.sampleDays)} días de compra analizados · atención desde ${esc(row.attentionAfterDays)} días sin volver</small>`:'<small>Necesitamos más días de compra para reconocer su ritmo.</small>'}</div><p>${action(row)}</p>${options.owner?`<button type="button" class="quiet" data-radar-customer="${esc(row.id)}">Ver ficha y premios →</button>`:''}</article>`).join('')}</div>`:'<div class="experience-empty"><strong>'+ (q?'No encontramos ese nombre.':'No hay clientes en este grupo.') +'</strong><p>'+ (segment==='FOCUS'?'Prueba «Todos» o registra nuevas compras. Las oportunidades aparecerán con la actividad real.':'Cambia el filtro o la búsqueda para seguir explorando.') +'</p></div>';
                list.querySelectorAll('[data-radar-customer]').forEach(b=>b.onclick=()=>{if(valid())window.openCustomerWorkspace(b.dataset.radarCustomer,b);});
                root.querySelector('#radarCount').textContent=data.total?`${offset+1}–${offset+data.items.length} de ${data.total}`:'0 clientes';
                root.querySelector('#radarPrevious').disabled=offset===0;root.querySelector('#radarNext').disabled=!data.hasMore;
                root.querySelector('#radarCohorts').innerHTML=`<div class="radar-cohort-grid">${data.cohorts.map(row=>`<article><div><h4>${esc(new Intl.DateTimeFormat('es-EC',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(row.month+'T12:00:00Z')))}</h4><strong>${row.rate==null?'En observación':esc(row.rate)+'%'}</strong></div><div class="radar-bar" role="img" aria-label="${esc(row.returned)} de ${esc(row.eligible)} clientes volvieron"><span style="width:${Math.min(100,Math.max(0,Number(row.rate||0)))}%"></span></div><p>${esc(row.returned)} de ${esc(row.eligible)} volvieron en otro día</p><small>${esc(row.starters-row.eligible)} clientes con período aún incompleto</small></article>`).join('')}</div>`;
            } catch(issue) {
                if(!valid()||request!==ticket)return;
                list.innerHTML=`<div role="alert"><p>${esc(issue.message)}</p><button type="button" id="radarRetry">Reintentar</button></div>`;
                root.querySelector('#radarRetry').onclick=load;
                root.querySelector('#radarCount').textContent='';
            } finally {if(valid()&&request===ticket)list.removeAttribute('aria-busy');}
        }
        filters();root.querySelector('#radarRefresh').onclick=()=>{offset=0;load();};
        root.querySelector('#radarBack')?.addEventListener('click',()=>{ticket++;delete root.dataset.radarView;options.back();});
        root.querySelector('#radarSearch').onsubmit=e=>{e.preventDefault();q=root.querySelector('#radarQuery').value.trim();offset=0;load();};
        root.querySelector('#radarQuery').oninput=e=>{q=e.target.value.trim();offset=0;clearTimeout(timer);++ticket;timer=setTimeout(load,250);};
        root.querySelector('#radarPrevious').onclick=()=>{offset=Math.max(0,offset-20);load();};root.querySelector('#radarNext').onclick=()=>{offset+=20;load();};
        load();
    };
})();
;
// v037: private team, platform overview and traceable operations. No persistent browser storage.
(() => {
    const money=(n,c='USD')=>new Intl.NumberFormat('es-EC',{style:'currency',currency:c}).format(Number(n||0)/100);
    const stamp=(s,z='America/Guayaquil')=>s?new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeStyle:'short',timeZone:z}).format(new Date(s)):'Sin fecha histórica';
    const roles={OWNER:'Dueño · todas las sucursales',CASHIER:'Caja · sucursal asignada'};
    const states={ACTIVE:'Activo',INACTIVE:'Desactivado',ARCHIVED:'Eliminado'};
    const actions={CORRECT_PURCHASE:'Venta corregida',WALLET_RETRY:'Reintento de Wallet solicitado',CREATE_STAFF:'Usuario creado',EDIT_STAFF:'Usuario actualizado',STAFF_DEACTIVATE:'Acceso desactivado',STAFF_REACTIVATE:'Acceso reactivado',STAFF_ROTATE:'Credencial renovada',STAFF_ARCHIVE:'Acceso eliminado',REVOKE_STAFF:'Credencial revocada',CREATE_PROGRAM:'Promoción creada',EDIT_PROGRAM:'Promoción editada',DELETE_PROGRAM:'Promoción eliminada',SAVE_REWARD:'Premio guardado',WALLET_DESIGN_UPDATED:'Diseño de tarjeta actualizado',LOOKUP_MEMBER:'Cliente consultado',CREATE_BRANCH:'Sucursal creada',EDIT_BRANCH:'Sucursal actualizada',BUSINESS_PROFILE_UPDATED:'Ficha del negocio actualizada',CREATE_TENANT:'Negocio creado',CUSTOMER_PREFERENCES_CONFIRMED:'Preferencias autorizadas',COUNTER_CONSUME_VERIFIED:'Premio entregado',SIMPLE_PROMOTION_CREATED:'Promoción creada con el asistente',CREATE_PROMOTION_TEMPLATE:'Promoción creada desde un ejemplo',CANCEL_FOR_PROGRAM_DELETION:'Reserva cancelada por eliminación de promoción',CUSTOMER_EVENT_CREATED:'Evento creado',CUSTOMER_EVENT_CANCELLED:'Evento cancelado',BUSINESS_PROFILE_CORRECTION_REQUESTED:'Corrección de datos solicitada',BUSINESS_PROFILE_CORRECTION_RESOLVED:'Solicitud de corrección resuelta',BILLING_PLAN:'Membresía actualizada',BILLING_CHARGE:'Cargo creado',BILLING_PAYMENT:'Pago registrado',BILLING_REVERSAL:'Pago revertido',BILLING_VOID:'Cargo anulado',BUSINESS_ACTIVE:'Negocio activado',BUSINESS_SUSPENDED:'Negocio suspendido',BUSINESS_CLOSED:'Negocio cerrado',BUSINESS_NOTICE:'Aviso publicado',ISSUE_RESTORE_CONNECTION_REPAIR:'Actualización de conexión autorizada',ISSUE_RESTORE_DEVICE_REPLACEMENT:'Recuperación de tarjeta autorizada'};
    const labels={PURCHASE:'Compra registrada',REWARD:'Premio entregado',ADMIN:'Cambio o consulta'};
    const metric=(label,value,note='')=>`<div class="commercial-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`;
    const select=(name,label,choices,current='')=>`<label>${esc(label)}<select name="${name}">${choices.map(([v,t])=>`<option value="${esc(v)}" ${String(current)===String(v)?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`;
    const pager=(offset,more,total)=>`<div class="commercial-pager"><button type="button" class="quiet" data-page="prev" ${offset===0?'disabled':''}>Anterior</button><span>${total?offset+1+'–'+Math.min(offset+50,total):'0'} de ${total}</span><button type="button" class="quiet" data-page="next" ${more?'':'disabled'}>Siguiente</button></div>`;
    function guard(root){const session=state.token,tag=String(Math.random());root.dataset.managementView=tag;return()=>root.isConnected&&state.token===session&&root.dataset.managementView===tag;}
    function error(root,e,retry){root.innerHTML=`<section class="panel"><h2>No se pudo cargar</h2><p role="alert">${esc(e.message)}</p><button type="button" data-retry>Reintentar</button></section>`;root.querySelector('[data-retry]').onclick=retry;}
    function modal(title,html,submit,label='Guardar'){
        document.querySelector('#managementDialog')?.remove();const focus=document.activeElement,d=document.createElement('dialog');d.id='managementDialog';d.className='commercial-dialog management-dialog';
        d.innerHTML=`<h2>${esc(title)}</h2><form id="managementForm">${html}<div class="management-actions"><button type="button" class="quiet" data-close>Cerrar</button>${submit?`<button type="submit">${esc(label)}</button>`:''}</div></form>`;
        document.body.append(d);d.showModal();const busy=()=>d.querySelector('form').getAttribute('aria-busy')==='true';
        const close=()=>{if(!busy()){if(submit)window.loyaltyAdminLeave(()=>d.close());else d.close();}};d.querySelector('[data-close]').onclick=close;d.addEventListener('cancel',e=>{e.preventDefault();close();});d.addEventListener('close',()=>{d.remove();if(focus?.isConnected)focus.focus();});
        if(submit)form('managementForm',async(v,f)=>{await submit(v,f,d);});return d;
    }
    function credential(result,name){
        if(!result.token){notice('El usuario ya se creó. Si perdiste la credencial, selecciónalo y pulsa Renovar credencial.');return;}
        const d=modal('Acceso de '+name,`<p>Entrégalo por un medio privado. La credencial anterior deja de funcionar cuando la renuevas.</p><label for="issuedTeamAccess">Credencial · visible solo ahora</label><textarea id="issuedTeamAccess" rows="3" readonly spellcheck="false">${esc(result.token)}</textarea><button type="button" class="quiet" data-copy>Copiar credencial</button><p data-copy-status role="status"></p><p class="small">Entrada al negocio: ${esc(location.origin)}/</p>`,null);
        const session=state.token;window.LoyaltyAdministration.watchModal(d,()=>state.token===session);
        d.querySelector('[data-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(result.token);d.querySelector('[data-copy-status]').textContent='Copiada. Guárdala en privado.';}catch(_){d.querySelector('textarea').select();d.querySelector('[data-copy-status]').textContent='Seleccionada. Usa Copiar del navegador.';}};
    }
    async function team(root,opt,input=null){
        const session=state.token,valid=guard(root);root.innerHTML='<p role="status">Cargando equipo y accesos…</p>';let data;
        try{data=await api(opt.path+'/team');}catch(e){if(valid())error(root,e,()=>team(root,opt));return;}if(!valid())return;
        const initial=input||window.LoyaltyAdministration.takeIntent('team',opt.path),settings={role:'ALL',grant:'ALL',sort:'NAME',...initial};
        let search=initial.search||'',status=initial.status||'ACTIVE',branch=initial.branch||'';
        const currentFilters=()=>({...settings,search,status,branch});
        root.innerHTML=`<section class="panel team-intro"><div><span class="eyebrow">Equipo y permisos</span><h2>Cada persona, su propio acceso.</h2><p>Identifica quién atiende, limita su sucursal y conserva el historial de sus operaciones.</p></div><div class="management-actions"><button type="button" class="quiet" id="teamPerformance">Informe del equipo</button><button type="button" class="quiet" id="refreshTeam">Actualizar lista</button><button type="button" id="addTeamUser">Añadir usuario</button></div></section><div class="commercial-stats">${metric('Activos',data.users.filter(u=>u.state==='ACTIVE').length)}${metric('Dueños activos',data.users.filter(u=>u.state==='ACTIVE'&&u.role==='OWNER').length)}${metric('Sucursales',data.branches.length)}</div><section class="panel"><div class="management-filters"><label>Buscar usuario<input type="search" id="teamSearch" maxlength="100" placeholder="Nombre o contacto"></label>${select('teamState','Estado',[['ACTIVE','Activos'],['INACTIVE','Desactivados'],['ARCHIVED','Eliminados'],['ALL','Todos']])}${select('teamBranch','Sucursal',[['','Todas'],...data.branches.map(b=>[b.id,b.name])])}</div><p class="small">Eliminar retira el acceso de forma definitiva. Las compras, premios y auditoría siguen identificando a su responsable.</p><div id="teamList"></div></section>`;
        const normal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const draw=()=>{const users=data.users.filter(u=>(status==='ALL'||u.state===status)&&(!branch||u.branchId===branch||u.role==='OWNER')&&normal(u.name+' '+u.contact).includes(normal(search))&&(settings.role==='ALL'||u.role===settings.role)&&(settings.grant==='ALL'||u.role==='OWNER'||u.permissions?.[settings.grant==='PURCHASE'?'purchases':'rewards']!==false)).sort((a,b)=>settings.sort==='NEWEST'?String(b.createdAt||'').localeCompare(String(a.createdAt||'')):settings.sort==='BRANCH'?String(a.branch||'').localeCompare(String(b.branch||''),'es')||a.name.localeCompare(b.name,'es'):a.name.localeCompare(b.name,'es'));
            root.querySelector('#teamList').innerHTML=users.map(u=>`<article class="team-user"><div class="team-avatar" aria-hidden="true">${esc(u.name.slice(0,1).toUpperCase())}</div><div class="team-identity"><h3>${esc(u.name)}${u.id===data.currentUserId?' <span class="tag">Tú</span>':''}</h3><p>${esc(roles[u.role])}${u.branch?' · '+esc(u.branch):''}</p>${u.role==='CASHIER'?`<p class="team-grants">${u.permissions?.purchases!==false?'Compras':''}${u.permissions?.purchases!==false&&u.permissions?.rewards!==false?' · ':''}${u.permissions?.rewards!==false?'Premios y descuentos':''}</p>`:''}${u.contact?`<p>${esc(u.contact)}</p>`:''}<small>${esc(states[u.state])} · ID ${esc(u.id.slice(-6))}</small></div><div class="management-actions">${u.state!=='ARCHIVED'?`<button type="button" class="quiet" data-edit="${esc(u.id)}">Editar</button>${u.id!==data.currentUserId?`${u.state==='ACTIVE'?`<button type="button" class="quiet" data-user="${esc(u.id)}" data-action="ROTATE">Renovar credencial</button><button type="button" class="quiet" data-user="${esc(u.id)}" data-action="DEACTIVATE">Desactivar</button>`:`<button type="button" class="quiet" data-user="${esc(u.id)}" data-action="REACTIVATE">Reactivar</button>`}<button type="button" class="quiet danger-text" data-user="${esc(u.id)}" data-action="ARCHIVE">Eliminar acceso</button>`:''}`:'<span class="small">Historial conservado</span>'}<button type="button" class="quiet" data-history="${esc(u.id)}">Ver actividad</button></div></article>`).join('')||'<p class="commercial-empty">No hay usuarios con estos filtros.</p>';
            root.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>editor(data.users.find(u=>u.id===b.dataset.edit)));
            root.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>change(data.users.find(u=>u.id===b.dataset.user),b.dataset.action));
            root.querySelectorAll('[data-history]').forEach(b=>b.onclick=()=>activity(root,{...opt,back:()=>team(root,opt,currentFilters())},{actorId:b.dataset.history}));
            window.LoyaltyAdministration.teamRows(root);
        };
        function editor(user){
            const requestId=crypto.randomUUID();const self=user?.id===data.currentUserId;
            const d=modal(user?'Editar usuario':'Nuevo usuario',`${field('name','Nombre y apellido','text',user?.name||'','required minlength="2" maxlength="100" autocomplete="off"')}${field('contact','Contacto interno (opcional)','text',user?.contact||'','maxlength="160"')}${select('role','Rol',Object.entries(roles),user?.role||'CASHIER')}${select('branchId','Sucursal asignada',data.branches.map(b=>[b.id,b.name]),user?.branchId||data.branches[0]?.id)}<fieldset id="staffOperationPermissions"><legend>Qué puede hacer en caja</legend><label class="check"><input name="allowPurchases" type="checkbox" ${user?.permissions?.purchases!==false?'checked':''}> Registrar compras y acumular promociones elegidas</label><label class="check"><input name="allowRewards" type="checkbox" ${user?.permissions?.rewards!==false?'checked':''}> Entregar premios y aplicar descuentos</label><p class="small">Aplicar un descuento en una compra requiere ambos permisos. Elige al menos uno; para retirar el acceso usa Desactivar.</p></fieldset><p class="small">El cajero opera solo en su sucursal. El dueño administra todo el negocio y conserva ambos permisos.</p>${user?field('reason','Motivo del cambio','text','','required minlength="5" maxlength="500"'):''}`,async(v,f,dialog)=>{
                if(!valid()){dialog.close();return;}
                const body={name:v.name.trim(),contact:v.contact.trim(),role:self?user.role:v.role,branchId:(self?user.role:v.role)==='OWNER'?null:self?user.branchId:v.branchId,permissions:(self?user.role:v.role)==='OWNER'?{purchases:true,rewards:true}:{purchases:v.allowPurchases==='on',rewards:v.allowRewards==='on'}};
                if(!body.permissions.purchases&&!body.permissions.rewards)throw new Error('Permite al menos una operación. Para retirar todo el acceso, usa Desactivar.');
                const result=await api(opt.path+(user?'/team/'+encodeURIComponent(user.id):'/credentials'),user?{...body,expectedVersion:user.version,reason:v.reason.trim()}:{...body,requestId},user?'PUT':'POST');
                if(!valid()){dialog.close();return;}window.LoyaltyAdministration.clearDraft(f);dialog.close();await team(root,opt,currentFilters());if(state.token!==session||!root.isConnected)return;if(!user)credential(result,body.name);else notice('Usuario actualizado. El historial conserva la autoría original.');
            },user?'Guardar cambios':'Crear usuario');
            const role=d.querySelector('[name=role]'),scope=d.querySelector('[name=branchId]');const update=()=>{scope.disabled=self||role.value==='OWNER';scope.required=role.value==='CASHIER';d.querySelector('#staffOperationPermissions').hidden=role.value==='OWNER';};role.disabled=self;role.onchange=update;update();window.LoyaltyAdministration.teamEditor(d,valid);
        }
        function change(user,action){
            const descriptions={ROTATE:'La credencial actual dejará de funcionar. Se mostrará una nueva una sola vez.',REACTIVATE:'Recuperará el rol y la sucursal indicados con una credencial nueva. La anterior seguirá invalidada.',DEACTIVATE:'Ya no podrá entrar ni registrar operaciones. Puedes reactivarlo después con una credencial nueva.',ARCHIVE:'Se retirará definitivamente este acceso. Se conservarán sus compras, canjes y autoría histórica; para volver tendrás que crear otro usuario.'};
            const modalNode=modal(({ROTATE:'Renovar credencial',REACTIVATE:'Reactivar usuario',DEACTIVATE:'Desactivar usuario',ARCHIVE:'Eliminar acceso'})[action],`<p><strong>${esc(user.name)}</strong> · ${esc(user.branch||'Todas las sucursales')}</p><p>${esc(descriptions[action])}</p>${field('reason','Motivo','text','','required minlength="5" maxlength="500"')}<label class="check"><input name="confirmed" type="checkbox" required> Entiendo el cambio y confirmo que corresponde a este usuario.</label>`,async(v,f,d)=>{
                if(!valid()){d.close();return;}
                const result=await api(opt.path+'/team/'+encodeURIComponent(user.id)+'/actions',{expectedVersion:user.version,action,reason:v.reason.trim(),confirmed:v.confirmed==='on'});
                if(!valid()){d.close();return;}window.LoyaltyAdministration.clearDraft(f);d.close();await team(root,opt,currentFilters());if(state.token!==session||!root.isConnected)return;if(result.token)credential(result,user.name);else notice('Acceso actualizado; historial conservado.');
            },'Confirmar cambio');
            window.LoyaltyAdministration.watchModal(modalNode,valid);window.LoyaltyAdministration.track(modalNode.querySelector('form'),()=>valid()&&modalNode.isConnected);
        }
        root.querySelector('#teamPerformance').onclick=()=>window.LoyaltyManagement.operations(root,{...opt,back:()=>team(root,opt)});
        root.querySelector('#refreshTeam').onclick=()=>team(root,opt,currentFilters());root.querySelector('#addTeamUser').onclick=()=>editor(null);root.querySelector('#teamSearch').oninput=e=>{search=e.target.value;draw();};root.querySelector('[name=teamState]').onchange=e=>{status=e.target.value;draw();};root.querySelector('[name=teamBranch]').onchange=e=>{branch=e.target.value;draw();};
        root.querySelector('#teamSearch').value=search;root.querySelector('[name=teamState]').value=status;root.querySelector('[name=teamBranch]').value=branch;
        window.LoyaltyAdministration.team(root,opt,data,settings,draw);draw();
    }
    function correctionSection(e,opt,c,z) {
        if(e.kind!=='PURCHASE')return '';
        const history=e.corrections||[];
        const details=x=>{
            const effects=(x.benefits||[]).filter(b=>b.change).map(b=>'<li>'+esc(b.name)+' · '+esc(b.kind==='CASHBACK'?money(b.before,c)+' → '+money(b.amount,c):b.before+' → '+b.amount+' '+(b.kind==='STAMPS'?'sellos':'puntos'))+'</li>').join('');
            const lines=items=>items.map(i=>esc(i.quantity)+' × '+esc(i.name)+' ('+esc(money(i.unitMinor,c))+')').join(', ');
            const products=x.previousItems&&JSON.stringify(x.previousItems)!==JSON.stringify(x.updatedItems)?'<p>Productos · '+lines(x.previousItems)+' → '+lines(x.updatedItems)+'</p>':'';
            const detail=x.previousDetail!==x.updatedDetail?'<p>Detalle · '+esc(x.previousDetail||'Sin detalle')+' → '+esc(x.updatedDetail||'Sin detalle')+'</p>':'';
            return detail+products+(effects?'<ul>'+effects+'</ul>':'');
        };
        const log=history.length?'<h4>Historial de correcciones</h4><ol>'+history.map(x=>'<li><strong>'+esc(money(x.before,c))+' → '+esc(money(x.after,c))+'</strong> · '+esc(x.actor)+' · '+esc(stamp(x.at,z))+'<p>'+esc(x.reason)+'</p>'+details(x)+'</li>').join('')+'</ol>':'';
        if(opt.path!=='/api/staff')return log;
        const items=e.items||[];
        const prices=items.length?items.map((i,n)=>'<fieldset><legend>'+esc(i.name)+'</legend><label>Cantidad<input name="qty'+n+'" type="number" min="1" max="100" step="1" required value="'+esc(i.quantity)+'"></label><label>Precio unitario ('+esc(c)+')<input name="price'+n+'" inputmode="decimal" required value="'+(i.unitMinor/100).toFixed(2)+'"></label></fieldset>').join(''):
            '<label>Importe correcto ('+esc(c)+')<input name="amount" inputmode="decimal" required value="'+(e.paidMinor/100).toFixed(2)+'"></label>';
        return log+'<details><summary>Corregir venta</summary><form data-correct-sale="'+esc(e.id)+'">'+prices+'<label>Detalle de la venta<input name="description" maxlength="160" value="'+esc(e.concept||'')+'"></label><label>Motivo de la corrección<input name="reason" required minlength="3" maxlength="250"></label><small data-correction-hint aria-live="polite">'+(items.length?'Cambia la cantidad, el precio o el detalle y escribe el motivo.':'Cambia el importe o el detalle y escribe el motivo.')+'</small><button>Revisar corrección</button><div data-correction-result role="status" aria-live="polite"></div></form></details>';
    }
    function bindCorrections(root,opt,data,c,valid,refresh) {
        for(const node of root.querySelectorAll('[data-correct-sale]')) {
            const sale=data.items.find(x=>x.id===node.dataset.correctSale), result=node.querySelector('[data-correction-result]');
            const submit=node.querySelector('button'), url=opt.path+'/activity/'+sale.id+'/correction';
            const hint=node.querySelector('[data-correction-hint]'),instruction=hint.textContent;
            let change=0, review=null, saving=false, previewing=false;
            function changedSale(){
                if(hint.textContent!==instruction)hint.textContent=instruction;
                if(!node.checkValidity()||node.elements.reason.value.trim().length<3)return null;
                const original=sale.items||[], description=node.elements.description.value.trim();
                try{
                    const items=original.map((i,n)=>({...i,quantity:Number(node.elements['qty'+n].value),unitMinor:purchaseMinor(node.elements['price'+n].value)}));
                    const amountMinor=items.length?items.reduce((total,i)=>total+i.quantity*i.unitMinor,0):purchaseMinor(node.elements.amount.value);
                    if(items.reduce((total,i)=>total+i.quantity,0)>500){hint.textContent='La venta admite hasta 500 unidades.';return null;}
                    if(amountMinor>1000000000){hint.textContent='El total supera el importe máximo de la venta.';return null;}
                    const changed=items.length?items.some((i,n)=>i.quantity!==original[n].quantity||i.unitMinor!==original[n].unitMinor):amountMinor!==sale.paidMinor;
                    if(!changed && description===(sale.concept||'').trim())return null;
                    return {version:sale.corrections?.at(-1)?.version||0,reason:node.elements.reason.value.trim(),description,items,amountMinor};
                }catch(issue){hint.textContent=issue.message;return null;}
            }
            const ready=()=>{submit.disabled=saving||previewing||!changedSale();};
            node.oninput=()=>{change++;review=null;result.replaceChildren();ready();};ready();
            node.onsubmit=async event=>{
                event.preventDefault();if(saving||previewing||!node.reportValidity())return;
                const payload=changedSale();if(!payload)return;
                const ticket=++change;result.replaceChildren();review=null;submit.disabled=true;previewing=true;
                try {
                    const preview=await api(url+'/preview',payload);
                    if(ticket!==change||!valid())return;
                    const benefits=preview.after.benefits.filter(b=>b.change).map(b=>{
                        const units=v=>b.kind==='CASHBACK'?money(v,c):v+' '+(b.kind==='STAMPS'?'sellos':'puntos');
                        return '<li>'+esc(b.name)+' · '+esc(units(b.before))+' → '+esc(units(b.amount))+'</li>';
                    });
                    result.innerHTML='<h4>Revisa el cambio</h4><p>Total pagado · '+esc(money(preview.before.paidMinor,c))+' → <strong>'+esc(money(preview.after.paidMinor,c))+'</strong></p>'+
                        (preview.before.description!==preview.after.description?'<p>Detalle · '+esc(preview.before.description||'Sin detalle')+' → '+esc(preview.after.description||'Sin detalle')+'</p>':'')+
                        (benefits.length?'<ul>'+benefits.join('')+'</ul>':'<p>Los beneficios del cliente conservan su saldo.</p>')+
                        (preview.historical?'<p>Para esta venta anterior se revisaron las promociones que registraron acumulación.</p>':'')+
                        (preview.canSave?'<button type="button">Confirmar corrección</button>':'<p>El cliente ya utilizó parte del beneficio. Esta corrección dejaría su saldo en negativo.</p>');
                    if(!preview.canSave)return;
                    review={...payload,review:preview.review};
                    const confirm=result.querySelector('button');
                    confirm.onclick=async()=>{
                        if(saving||!review||ticket!==change||!valid())return;
                        saving=true;confirm.disabled=true;ready();
                        for(const edit of node.querySelectorAll('input'))edit.readOnly=true;
                        try {
                            await api(url,review,'POST',operationKey(node,review));
                            if(valid()){await refresh();notice('Corrección guardada en el historial de la venta.');}
                        } catch(e) {
                            if(!valid())return;
                            const stale=['SALE_CHANGED','BENEFITS_USED'].includes(e.code);
                            if(stale){review=null;result.replaceChildren();}else confirm.disabled=false;
                            let msg=result.querySelector('[role=alert]');if(!msg){msg=document.createElement('p');msg.setAttribute('role','alert');result.append(msg);}msg.textContent=e.message;
                        } finally {saving=false;for(const edit of node.querySelectorAll('input'))edit.readOnly=false;ready();}
                    };
                } catch(e){if(ticket===change&&valid())result.textContent=e.message;}
                finally {previewing=false;if(valid())ready();}
            };
        }
    }
    async function activity(root,opt,filters=null){
        const valid=guard(root),f={days:30,kind:'ALL',actorId:'',branchId:'',q:'',offset:0,...(filters||window.LoyaltyAdministration.takeIntent('activity',opt.path))};root.innerHTML='<p role="status">Cargando actividad…</p>';let data;
        try{data=await api(opt.path+'/activity?'+new URLSearchParams(Object.entries(f).filter(([,v])=>v!==''&&v!=null)));}catch(e){if(valid())error(root,e,()=>activity(root,opt,f));return;}if(!valid())return;
        const c=data.business.currency,z=data.business.timezone,s=data.summary;
        const event=e=>`<details class="management-event"><summary><span class="event-kind ${esc(e.kind)}">${esc(labels[e.kind])}</span><span class="event-main"><strong>${esc(e.reward||e.customer||actions[e.action]||e.action)}</strong><span>${esc(e.actorName)}${e.branch?' · '+esc(e.branch):''}${e.kind==='PURCHASE' && e.receipt?' · Folio '+esc(e.receipt):''}</span></span> <span class="event-time">${esc(stamp(e.at,z))}${e.kind==='PURCHASE'?`<strong>${esc(money(e.paidMinor,c))}</strong>`:''}</span></summary><div class="event-details"><dl><dt>Responsable</dt><dd>${esc(e.actorName)} <small>· ${esc(e.actorId)}</small>${!e.historicalName?'<p class="small">Nombre actual del usuario; el registro anterior a esta versión no guardaba su nombre histórico.</p>':''}</dd>${e.customer?`<dt>Cliente</dt><dd>${esc(e.customer)}</dd>`:''}${e.branch?`<dt>Sucursal</dt><dd>${esc(e.branch)}</dd>`:''}<dt>Concepto</dt><dd>${esc(e.concept||e.reward||(e.kind==='PURCHASE'?'Compra registrada':actions[e.action]||e.action))}</dd>${e.program?`<dt>Promoción</dt><dd>${esc(e.program)}</dd>`:''}${e.cost!=null?`<dt>Saldo utilizado</dt><dd>${esc(e.balanceKind==='CASHBACK'?money(e.cost,c):e.cost+' '+(e.balanceKind==='STAMPS'?'sellos':'puntos'))}</dd>`:''}<dt>${e.receipt?'N.º de comprobante':'Identificador'}</dt><dd data-activity-reference>${esc(e.receipt||e.id)}</dd>${e.details?.reason?`<dt>Motivo</dt><dd>${esc(e.details.reason)}</dd>`:''}${e.details?.before?`<dt>Antes</dt><dd>${esc(e.details.before.name)} · ${esc(e.details.before.code!=null?'Código '+e.details.before.code:(roles[e.details.before.role]||e.details.before.role||'')+' · '+(e.details.before.branchId||'Todas las sucursales'))}</dd><dt>Después</dt><dd>${esc(e.details.after?.name)} · ${esc(e.details.after?.code!=null?'Código '+e.details.after.code:(roles[e.details.after?.role]||e.details.after?.role||'')+' · '+(e.details.after?.branchId||'Todas las sucursales'))}</dd>`:''}</dl>${e.details?.before?.permissions?`<p class="small">Permisos anteriores: compras ${e.details.before.permissions.purchases?'sí':'no'}, premios ${e.details.before.permissions.rewards?'sí':'no'}. Ahora: compras ${e.details.after?.permissions?.purchases?'sí':'no'}, premios ${e.details.after?.permissions?.rewards?'sí':'no'}.</p>`:''}${e.items?.length?`<h4>Productos registrados</h4><ul>${e.items.map(i=>`<li>${esc(i.quantity)} × ${esc(i.name)} · ${esc(money(i.unitMinor,c))}</li>`).join('')}</ul>`:''}${e.earnings?.length?`<h4>Acumulación aplicada</h4><ul>${e.earnings.map(i=>`<li>${esc(i.name)}: ${esc(i.kind==='CASHBACK'?money(i.amount,c):i.amount+' '+(i.kind==='STAMPS'?'sellos':'puntos'))}</li>`).join('')}</ul>`:''}${e.kind==='PURCHASE'&&!e.earnings?.length?'<p>Sin acumulación de promociones en este comprobante.</p>':''}${correctionSection(e,opt,c,z)}</div></details>`;
        root.innerHTML=`<section class="panel"><div class="commercial-heading-row"><div><span class="eyebrow">Trazabilidad</span><h2>Quién hizo qué y cuándo.</h2><p>Compras, premios y cambios en ${esc(data.business.name)}.</p></div>${opt.back?'<button type="button" class="quiet" data-back>Volver al equipo</button>':''}</div><form id="managementFilters" class="management-filters">${window.LoyaltyReportTools.range(f)}${select('kind','Operación',[['ALL','Todas'],['OPERATIONS','Operaciones de caja'],['PURCHASE','Compras'],['REWARD','Premios entregados'],['ADMIN','Cambios y consultas']],f.kind)}${select('branchId','Sucursal',[['','Todas'],...data.branches.map(b=>[b.id,b.name])],f.branchId)}${select('actorId','Responsable',[['','Todos'],['platform','Administrador de plataforma'],...data.users.map(u=>[u.id,u.name+(u.state!=='ACTIVE'?' · '+states[u.state]:'')])],f.actorId)}<label>Buscar en el historial<input name="q" type="search" placeholder="Cliente, comprobante, producto o detalle" maxlength="100" value="${esc(f.q)}"></label><button>Aplicar filtros</button></form><p class="small">${esc(stamp(data.from,z))} → ${esc(stamp(data.asOf,z))} · ${esc(z)}. Al filtrar una sucursal se muestran sus operaciones de caja.</p></section><div class="commercial-stats">${metric('Compras',s.purchases)}${metric('Total pagado',money(s.paidMinor,c))}${metric('Premios entregados',s.redemptions)}${metric('Cambios y consultas',s.changes)}</div><section class="panel"><div class="commercial-heading-row"><p>${data.total} registros con estos filtros.</p><div class="management-actions"><button type="button" class="quiet" data-refresh>Actualizar</button><button type="button" data-export-activity>Descargar historial CSV</button></div></div><p data-export-status role="status" class="small"></p>${data.items.map(event).join('')||'<p class="commercial-empty">No hay movimientos en este período con los filtros elegidos.</p>'}${data.total?pager(f.offset,data.hasMore,data.total):''}</section>`;
        window.LoyaltyReportTools.bindRange(root);form('managementFilters',v=>activity(root,opt,{...window.LoyaltyReportTools.filters(v),offset:0}));
        root.querySelector('[data-export-activity]').onclick=()=>window.LoyaltyReportTools.download(root,opt.path+'/activity.csv',{...f,offset:0,asOf:data.asOf},valid);root.querySelector('[data-refresh]').onclick=()=>activity(root,opt,{...f,offset:0,asOf:null});root.querySelector('[data-back]')?.addEventListener('click',opt.back);
        root.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>activity(root,opt,{...f,asOf:data.asOf,offset:f.offset+(b.dataset.page==='next'?50:-50)}));
        bindCorrections(root,opt,data,c,valid,()=>activity(root,opt,{...f,asOf:null}));
        window.LoyaltyAdministration.activity(root,opt,f,data,valid,next=>activity(root,opt,next));
    }
    async function customers(root,opt,filters={}){
        const valid=guard(root),f={days:30,q:'',segment:'ALL',sort:'RECENT',offset:0,...filters};root.innerHTML='<p role="status">Cargando clientes del negocio…</p>';let d;
        try{d=await api(opt.path+'/customer-activity?'+new URLSearchParams(f));}catch(e){if(valid())error(root,e,()=>customers(root,opt,f));return;}if(!valid())return;
        const c=opt.business.currency,s=d.summary;
        root.innerHTML=`<section class="panel"><span class="eyebrow">Clientes de ${esc(opt.business.name)}</span><h2>Conoce su relación con el negocio.</h2><form id="platformCustomerFilters" class="management-filters"><label>Nombre<input name="q" type="search" maxlength="100" value="${esc(f.q)}" placeholder="Buscar cliente"></label>${select('segment','Grupo',[['ALL','Todos'],['RETURNING','Han vuelto'],['READY','Con premio disponible'],['NEAR','A un sello'],['INACTIVE','Sin compras en 30 días'],['NEW','Sin primera compra']],f.segment)}${select('sort','Orden',[['RECENT','Compra más reciente'],['SPENT','Mayor gasto histórico'],['VISITS','Más compras'],['NAME','Nombre'],['NEWEST','Registro reciente']],f.sort)}${select('days','Métricas del período',[7,30,90].map(n=>[n,n+' días']),f.days)}<button>Buscar</button></form></section><div class="commercial-stats">${metric('Registrados',s.registeredCustomers,'Histórico del negocio')}${metric('Compraron',s.periodBuyers,'En el período')}${metric('Total pagado',money(s.periodSpentMinor,c),'En el período')}${metric('Premios entregados',s.periodClaimedRewards,'En el período')}</div><section class="panel"><p class="small">La lista muestra compras y gasto históricos. Los indicadores superiores corresponden al período seleccionado.</p>${d.customers.map(m=>`<article class="team-user"><div class="team-identity"><h3>${esc(m.name)}</h3><p>${esc(m.purchases)} compras · ${esc(money(m.spentMinor,c))} · ${esc(m.claimedRewards)} premios</p><small>Última compra: ${esc(stamp(m.lastPurchase,d.timezone))}</small></div><button type="button" class="quiet" data-customer="${esc(m.id)}">Ver ficha</button></article>`).join('')||'<p>No hay clientes con estos filtros.</p>'}${d.total?pager(f.offset,d.hasMore,d.total):''}</section>`;
        form('platformCustomerFilters',v=>customers(root,opt,{...v,days:Number(v.days),offset:0}));root.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>customers(root,opt,{...f,offset:f.offset+(b.dataset.page==='next'?50:-50)}));
        root.querySelectorAll('[data-customer]').forEach(b=>b.onclick=()=>customer(root,opt,b.dataset.customer,()=>customers(root,opt,f)));
    }
    async function customer(root,opt,id,back,offset=0){
        const valid=guard(root);root.innerHTML='<p role="status">Cargando ficha…</p>';let d;
        try{d=await api(opt.path+'/customer-workspace/'+encodeURIComponent(id)+'?offset='+offset);}catch(e){if(valid())error(root,e,()=>customer(root,opt,id,back,offset));return;}if(!valid())return;
        const c=opt.business.currency,s=d.summary,z=opt.business.timezone||'America/Guayaquil';
        root.innerHTML=`<section class="panel"><button type="button" class="quiet" data-back>← Clientes del negocio</button><span class="eyebrow">${esc(opt.business.name)}</span><h2>${esc(d.member.name)}</h2><p>Registrado: ${esc(stamp(d.member.joinedAt,z))}</p><p class="small">Consulta administrativa de solo lectura.</p></section><div class="commercial-stats">${metric('Compras históricas',s.purchases)}${metric('Gasto histórico',money(s.spentMinor,c))}${metric('Premios reclamados',s.claimedRewards)}${metric('Intervalo medio',s.averageDaysBetweenPurchases==null?'Sin datos':Number(s.averageDaysBetweenPurchases).toFixed(1)+' días','Entre compras registradas')}</div><section class="panel"><h3>Últimos movimientos</h3>${d.timeline.items.map(e=>`<article class="team-user"><div class="team-identity"><strong>${esc(e.kind==='PURCHASE'?(e.description || 'Compra')+' · '+money(e.paidMinor,c):e.name)}</strong><p>${esc(e.branch||'Sucursal sin registrar')} · ${esc(stamp(e.at,z))}</p>${e.receipt?`<small>Comprobante: ${esc(e.receipt)}</small>`:''}${e.details?.before?.permissions?`<p class="small">Permisos anteriores: compras ${e.details.before.permissions.purchases?'sí':'no'}, premios ${e.details.before.permissions.rewards?'sí':'no'}. Ahora: compras ${e.details.after?.permissions?.purchases?'sí':'no'}, premios ${e.details.after?.permissions?.rewards?'sí':'no'}.</p>`:''}${e.items?.length?`<ul>${e.items.map(i=>`<li>${esc(i.quantity)} × ${esc(i.name)}</li>`).join('')}</ul>`:''}</div></article>`).join('')||'<p>Sin movimientos registrados.</p>'}<div class="commercial-pager"><button type="button" class="quiet" data-prev ${offset===0?'disabled':''}>Anterior</button><span>Página ${Math.floor(offset/20)+1} · ${d.timeline.total} ${d.timeline.total===1?'movimiento':'movimientos'}</span><button type="button" class="quiet" data-next ${d.timeline.hasMore?'':'disabled'}>Siguiente</button></div></section><section class="panel"><h3>Progreso en promociones vigentes</h3><div id="adminProgress"></div></section>`;
        // Render only fields from the existing typed progress contract; never infer combined balances.
        root.querySelector('#adminProgress').innerHTML=(d.rewardProgress||[]).map(r=>{
            const available=r.available??r.balance??0, goal=r.goal??0, ready=goal>0&&available>=goal;
            const units=n=>r.kind==='CASHBACK'?money(n,c):n+' '+(r.kind==='STAMPS'?(n===1?'sello':'sellos'):(n===1?'punto':'puntos'));
            return `<p><strong>${esc(r.name||r.rewardName||'Premio')}</strong> · ${esc(ready?'Disponible para canjear':'En progreso')}<br>Saldo ${esc(units(available))} · Canje ${esc(units(goal))}</p>`;
        }).join('')||'<p>No hay promociones con progreso disponible.</p>';
        root.querySelector('[data-back]').onclick=back;root.querySelector('[data-prev]').onclick=()=>customer(root,opt,id,back,offset-20);root.querySelector('[data-next]').onclick=()=>customer(root,opt,id,back,offset+20);
    }
    async function overview(root,opt,filters={}){
        const valid=guard(root),f={days:30,q:'',offset:0,...filters};root.innerHTML='<p role="status">Calculando estadísticas de la plataforma…</p>';let d;
        try{d=await api('/api/platform/overview?'+new URLSearchParams(f));}catch(e){if(valid()){if(e.status===401&&opt.unauthorized)opt.unauthorized();else error(root,e,()=>overview(root,opt,f));}return;}if(!valid())return;
        const s=d.summary,max=Math.max(1,...d.businesses.map(b=>b.purchases));
        root.innerHTML=`<div class="commercial-head"><div><span class="eyebrow">Administración · vista global</span><h1>Todos tus negocios, a la vista.</h1><p>Actividad registrada, clientes y premios. Entra a cada negocio para profundizar.</p></div><button type="button" class="quiet" data-manage>Negocios, membresías y cobros</button></div><form id="platformOverviewFilters" class="management-filters panel">${select('days','Período',[7,30,90,365].map(n=>[n,'Últimos '+n+' días']),f.days)}<label>Buscar negocio<input name="q" type="search" maxlength="100" value="${esc(f.q)}"></label><button>Aplicar</button></form><div class="commercial-stats">${metric('Negocios',s.businesses,s.branches+' sucursales')}${metric('Inscripciones de clientes',s.clients,'Una persona puede estar en varios negocios')}${metric('Nuevas inscripciones',s.newClients,'En el período')}${metric('Compras registradas',s.purchases)}${metric('Premios entregados',s.redemptions)}</div><section class="panel"><h2>Total pagado por moneda</h2><div class="commercial-stats">${d.currencies.map(c=>metric(c.currency,money(c.paidMinor,c.currency),c.purchases+' compras')).join('')||'<p>Aún no hay negocios.</p>'}</div><p class="small">Totales de toda la plataforma; buscar un negocio filtra únicamente la lista. Cada período comienza en la medianoche local del negocio. Son ventas registradas en Loyalty, no ingresos de la plataforma.</p></section><section class="panel"><div class="commercial-heading-row"><div><h2>Actividad por negocio</h2><p>${d.total} negocios · ordenados por compras del período</p></div></div>${d.businesses.map(b=>`<article class="platform-business-stat"><div class="commercial-heading-row"><div><h3>${esc(b.name)}</h3><span class="commercial-badge ${esc(b.state)}">${esc({ACTIVE:'Activo',SUSPENDED:'Suspendido',CLOSED:'Cerrado'}[b.state]||b.state)} · estado administrativo</span></div><strong>${esc(money(b.paidMinor,b.currency))}</strong></div><div class="management-bar" role="img" aria-label="${esc(b.purchases)} compras"><progress max="${max}" value="${b.purchases}">${b.purchases}</progress><span>${b.purchases} compras</span></div><p>${b.clients} clientes registrados · ${b.buyers} compraron · ${b.rewards} premios entregados</p><div class="management-actions"><button type="button" data-open="${esc(b.id)}" data-pane="administration">Administrar</button><button type="button" class="quiet" data-open="${esc(b.id)}" data-pane="metrics">Ver estadísticas</button><button type="button" class="quiet" data-open="${esc(b.id)}" data-pane="clients">Clientes</button><button type="button" class="quiet" data-open="${esc(b.id)}" data-pane="activity">Actividad</button></div></article>`).join('')||'<p class="commercial-empty">No hay negocios con esa búsqueda.</p>'}${d.total?pager(f.offset,d.hasMore,d.total):''}</section>`;
        form('platformOverviewFilters',v=>overview(root,opt,{...v,days:Number(v.days),offset:0}));root.querySelector('[data-manage]').onclick=opt.manage;root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>opt.open(b.dataset.open,b.dataset.pane));root.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>overview(root,opt,{...f,offset:f.offset+(b.dataset.page==='next'?50:-50)}));
    }
    window.LoyaltyManagement={team,activity,customers,overview};
})();
;
// v038: operational reports and filtered exports. Read-only, scoped to the authenticated business.
(() => {
    const cleanFilters=f=>Object.fromEntries(Object.entries(f).filter(([,v])=>v!==''&&v!=null));
    const money=(n,c)=>new Intl.NumberFormat('es-EC',{style:'currency',currency:c}).format(Number(n||0)/100);
    const options=(values,value)=>values.map(([v,t])=>`<option value="${esc(v)}" ${String(v)===String(value)?'selected':''}>${esc(t)}</option>`).join('');
    const select=(name,label,values,value='')=>`<label>${esc(label)}<select name="${name}">${options(values,value)}</select></label>`;
    const range=f=>`${select('days','Período',[[7,'Últimos 7 días'],[30,'Últimos 30 días'],[90,'Últimos 90 días'],[365,'Últimos 365 días'],['CUSTOM','Elegir fechas']],f.fromDate?'CUSTOM':f.days||30)}<label data-custom-range ${f.fromDate?'':'hidden'}>Desde<input type="date" name="fromDate" value="${esc(f.fromDate||'')}"></label><label data-custom-range ${f.fromDate?'':'hidden'}>Hasta<input type="date" name="throughDate" value="${esc(f.throughDate||'')}"></label>`;
    function bindRange(root){const s=root.querySelector('[name=days]');const update=()=>{const custom=s.value==='CUSTOM';root.querySelectorAll('[data-custom-range]').forEach(l=>{l.hidden=!custom;l.querySelector('input').required=custom;});};s.onchange=update;update();}
    const filters=v=>({...v,days:v.days==='CUSTOM'?30:Number(v.days),fromDate:v.days==='CUSTOM'?v.fromDate:undefined,throughDate:v.days==='CUSTOM'?v.throughDate:undefined});
    async function download(root,path,f,valid){
        const b=root.querySelector('[data-export-activity]'),status=root.querySelector('[data-export-status]');if(b.disabled)return;b.disabled=true;status.textContent='Preparando todas las páginas de este filtro…';const session=state.token;
        try{
            const r=await fetch(path+'?'+new URLSearchParams(cleanFilters(f)),{headers:{Authorization:'Bearer '+session},cache:'no-store'});
            if(!r.ok){let msg='No se pudo preparar la descarga.';try{msg=(await r.json()).message||msg;}catch(_){}throw Error(msg);}
            if(!r.headers.get('content-type')?.includes('text/csv'))throw Error('El servidor no devolvió un CSV. Vuelve a intentarlo.');
            const blob=await r.blob();if(!valid()||state.token!==session)return;
            const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='loyalty-actividad.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='CSV preparado con todos los registros del filtro. Contiene datos de clientes; guárdalo en privado.';
        }catch(e){if(valid())status.textContent=e.message||'No hay conexión. Reintenta la descarga.';}finally{if(valid())b.disabled=false;}
    }
    window.LoyaltyReportTools={range,bindRange,filters,download};
    let operationsResize;
    async function operations(root,opt,input=null){
        input=input||window.LoyaltyAdministration.takeIntent('operations',opt.path);
        operationsResize?.disconnect();
        const f={days:30,branchId:'',actorId:'',...input},session=state.token,tag=crypto.randomUUID();root.dataset.managementView=tag;
        const valid=()=>root.isConnected&&state.token===session&&root.dataset.managementView===tag;
        root.innerHTML='<p role="status">Preparando el informe de operación…</p>';let d;
        try{d=await api(opt.path+'/operations?'+new URLSearchParams(cleanFilters(f)));}catch(e){if(valid()){root.innerHTML=`<section class="panel"><h2>No se pudo cargar el informe</h2><p role="alert">${esc(e.message)}</p><button data-retry>Reintentar</button></section>`;root.querySelector('[data-retry]').onclick=()=>operations(root,opt,f);}return;}if(!valid())return;
        const c=d.business.currency,s=d.summary,p=d.previous;
        const delta=(n,old)=>Number(old)===0?(Number(n)===0?'Sin actividad en ambos períodos':'Sin base anterior para comparar'):`${n>=old?'+':''}${((n-old)/old*100).toFixed(1)}% respecto al período anterior`;
        const kpi=(label,value,note)=>`<article class="ops-kpi"><span>${label}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></article>`;
        const date=x=>new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(x+'T12:00:00Z'));
        root.innerHTML=`<section class="panel ops-heading"><div class="commercial-heading-row"><div><span class="eyebrow">${esc(d.business.name)} · Operación y equipo</span><h2>Del movimiento<br>a la decisión.</h2><p>Conoce dónde se compra, quién atiende y cuándo vuelve la actividad.</p></div><div class="management-actions">${opt.back?'<button class="quiet" type="button" data-back>Volver</button>':''}<button class="quiet" type="button" data-open-history>Ver comprobantes</button><button type="button" data-export-activity>Descargar operaciones CSV</button></div></div><form id="operationsFilters" class="management-filters">${range(f)}${select('branchId','Sucursal',[['','Todas las sucursales'],...d.allBranches.map(b=>[b.id,b.name])],f.branchId)}${select('actorId','Responsable',[['','Todo el equipo'],...d.allUsers.map(u=>[u.id,u.name+(u.state==='ACTIVE'?'':' · acceso retirado')])],f.actorId)}<button>Aplicar filtros</button></form><p class="ops-period">${esc(date(d.fromDate))} — ${esc(date(d.throughDate))} · ${esc(d.business.timezone)} · ${esc(c)}</p><p class="small">Consulta hasta ${esc(new Intl.DateTimeFormat('es-EC',{dateStyle:'short',timeStyle:'short',timeZone:d.business.timezone}).format(new Date(d.asOf)))}. Comparación: ${esc(date(d.previousFromDate))} — ${esc(date(d.previousThroughDate))}, días completos anteriores. Hoy puede estar incompleto.</p><p data-export-status role="status" class="small"></p></section>
          <div class="ops-kpis">${kpi('Total pagado',money(s.paidMinor,c),delta(s.paidMinor,p.paidMinor))}${kpi('Compras registradas',s.purchases,delta(s.purchases,p.purchases))}${kpi('Compra media',s.purchases?money(s.paidMinor/s.purchases,c):'—','Total pagado ÷ compras')}${kpi('Premios entregados',s.redemptions,delta(s.redemptions,p.redemptions))}</div>
          <section class="panel ops-context"><div><strong>${s.buyers}</strong><span>clientes compraron</span></div><div><strong>${d.returningOnAnotherDay}</strong><span>compraron en más de un día</span></div><div><strong>${s.activeDays} / ${d.days}</strong><span>días con compras</span></div><div><strong>${money(s.discountMinor,c)}</strong><span>descuentos aplicados</span></div><p class="small">Solo actividad registrada con estos filtros. Clientes distintos del período; no sumes clientes de varios empleados o sucursales. Volver otro día no demuestra el efecto de una promoción.</p></section>
          <section class="panel"><div class="commercial-heading-row"><div><span class="eyebrow">Evolución</span><h3>Cada día cuenta.</h3><p>Los días sin registros aparecen en cero.</p></div>${select('opsMetric','Comparar',[['purchases','Compras'],['paidMinor','Total pagado'],['redemptions','Premios entregados']])}</div><div id="opsTrend" class="ops-trend"></div><label for="opsDay">Explorar un día</label><input type="range" id="opsDay" min="0" max="${Math.max(0,d.daily.length-1)}" value="${Math.max(0,d.daily.length-1)}"><p id="opsDayText" role="status"></p></section>
          <section class="panel"><div class="commercial-heading-row"><div><span class="eyebrow">Equipo y sucursales</span><h3>Actividad con nombre propio.</h3><p>Incluye usuarios desactivados y eliminados que operaron en el período.</p></div><div class="ops-switch" role="group" aria-label="Agrupar actividad"><button type="button" data-group="users" aria-pressed="true">Por persona</button><button type="button" class="quiet" data-group="branches" aria-pressed="false">Por sucursal</button></div></div><div class="management-filters"><label>Buscar en este informe<input type="search" id="opsSearch" maxlength="100" placeholder="Nombre del usuario o sucursal"></label>${select('opsSort','Ordenar',[['purchases','Más compras'],['paidMinor','Mayor total pagado'],['redemptions','Más premios'],['name','Nombre']])}</div><p class="small" id="opsListNote"></p><div id="opsPeople"></div></section>
          <section class="panel"><span class="eyebrow">Ritmo del negocio</span><h3>¿Qué días y horas tienen más compras?</h3><p>Toca una celda para ver su total. Horario local del negocio. Desliza horizontalmente para ver las 24 horas.</p><div class="ops-heat-scroll" tabindex="0" role="region" aria-label="Compras por día y hora, desplaza horizontalmente en móvil"><div id="opsHeat" class="ops-heat"></div></div><p id="opsHourText" role="status">El color compara compras registradas por franja dentro de este período.</p><p class="small">Una celda en cero significa que no hay compras registradas, no que la sucursal estuvo cerrada.</p></section>
          <section class="panel"><span class="eyebrow">Beneficios entregados</span><h3>Premios que sí se reclamaron.</h3><div class="ops-rewards">${d.rewards.map(r=>`<article><strong>${esc(r.name)}</strong><span>${r.claims} ${r.claims===1?'entrega':'entregas'}</span></article>`).join('')||'<p>Aún no hay entregas confirmadas en este período.</p>'}</div><p class="small">Hasta 20 premios por entregas confirmadas. Reservas y premios disponibles no cuentan como entregados. Los nombres corresponden a la última entrega del período.</p></section>
          <details class="panel"><summary>Cómo leer y comprobar este informe</summary><p>Las compras incluyen solo el importe pagado. Los descuentos se muestran aparte. Una compra con premio sigue siendo una compra y una entrega, sin multiplicar el importe.</p><p>Un empleado puede trabajar en varias sucursales a lo largo de su historial. La agrupación usa su ID permanente; el nombre de esta lista es el actual. En el historial verás el nombre guardado al operar cuando esté disponible.</p><p>Los filtros se aplican a todos los indicadores, gráficos y descargas. La comparación usa los mismos filtros y la misma cantidad de días anteriores. Los registros sin una sucursal o responsable histórico aparecen identificados como no registrados.</p><p>${s.detailedPurchases} de ${s.purchases} compras incluyen productos detallados. El informe no estima ventas fuera de Loyalty, utilidad, horas trabajadas ni productividad por empleado.</p></details>`;
        bindRange(root);form('operationsFilters',v=>operations(root,opt,filters(v)));
        root.querySelector('[data-back]')?.addEventListener('click',opt.back);
        const history=extra=>window.LoyaltyManagement.activity(root,{...opt,back:()=>operations(root,opt,f)},{...f,kind:'OPERATIONS',...extra,offset:0,asOf:d.asOf});
        root.querySelector('[data-open-history]').onclick=()=>history({});
        root.querySelector('[data-export-activity]').onclick=()=>download(root,opt.path+'/activity.csv',{...f,kind:'OPERATIONS',offset:0,asOf:d.asOf},valid);
        function trend(){const metric=root.querySelector('[name=opsMetric]').value,rows=d.daily,index=Number(root.querySelector('#opsDay').value),max=Math.max(1,...rows.map(r=>Number(r[metric]))),width=Math.max(220,Math.floor(root.querySelector('#opsTrend').clientWidth)),right=width-12,left=12,x=i=>left+(rows.length===1?(right-left)/2:i/(rows.length-1)*(right-left)),y=v=>176-Number(v)/max*142;
            const points=rows.map((r,i)=>`${x(i)},${y(r[metric])}`).join(' '),r=rows[index];
            root.querySelector('#opsTrend').innerHTML=`<svg viewBox="0 0 ${width} 215" role="img" aria-label="${esc(root.querySelector('[name=opsMetric]').selectedOptions[0].textContent)} por día"><title>Actividad registrada en el período</title><line x1="${left}" x2="${right}" y1="176" y2="176" stroke="#d4dfed"/><polygon points="${left},176 ${points} ${right},176" fill="#e9f1fc"/><polyline points="${points}" fill="none" stroke="#2459a6" stroke-width="3"/><line x1="${x(index)}" x2="${x(index)}" y1="20" y2="176" stroke="#647a98" stroke-dasharray="4 4"/><circle cx="${x(index)}" cy="${y(r[metric])}" r="5" fill="#0b1f3a"/><text x="${left}" y="203">${esc(d.fromDate)}</text><text x="${right}" y="203" text-anchor="end">${esc(d.throughDate)}</text><text x="${left}" y="20">${metric==='paidMinor'?esc(money(max,c)):max}</text></svg>`;
            root.querySelector('#opsDayText').textContent=`${date(r.day)} · ${r.purchases} compras · ${money(r.paidMinor,c)} pagados · ${r.redemptions} premios entregados`;
            root.querySelector('#opsDay').setAttribute('aria-valuetext',root.querySelector('#opsDayText').textContent);
        }
        root.querySelector('[name=opsMetric]').onchange=trend;root.querySelector('#opsDay').oninput=trend;trend();
        const resize=new ResizeObserver(()=>{if(valid())trend();else resize.disconnect();});operationsResize=resize;resize.observe(root.querySelector('#opsTrend'));
        let group='users';const normalized=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        function people(){const key=root.querySelector('[name=opsSort]').value,q=normalized(root.querySelector('#opsSearch').value),all=d[group],rows=all.filter(r=>normalized(r.name).includes(q)).sort((a,b)=>key==='name'?a.name.localeCompare(b.name,'es'):Number(b[key])-Number(a[key])||a.name.localeCompare(b.name,'es')),maximum=Math.max(1,...all.map(r=>Number(r.purchases)));
            root.querySelector('#opsListNote').textContent=`${rows.length} de ${group==='users'?d.userCount:d.branchCount} ${group==='users'?'responsables':'sucursales'} con actividad. Hasta 200, ordenados inicialmente por compras. Los totales superiores incluyen todos.`;
            root.querySelector('#opsPeople').innerHTML=rows.map(r=>`<article class="ops-person"><div><h4>${esc(r.name)}</h4>${group==='users'&&r.state!=='ACTIVE'?'<span class="tag">Historial · acceso retirado</span>':''}<progress max="${maximum}" value="${r.purchases}" aria-label="${r.purchases} compras"></progress><small>${r.buyers} clientes que compraron</small></div><dl><div><dt>Compras</dt><dd>${r.purchases}</dd></div><div><dt>Total pagado</dt><dd>${esc(money(r.paidMinor,c))}</dd></div><div><dt>Premios</dt><dd>${r.redemptions}</dd></div></dl>${r.id?`<button type="button" class="quiet" data-ops-history="${esc(r.id)}">Ver actividad</button>`:'<span class="small">Atribución histórica incompleta</span>'}</article>`).join('')||'<p>No hay actividad con estos filtros.</p>';
            root.querySelectorAll('[data-ops-history]').forEach(b=>b.onclick=()=>history(group==='users'?{actorId:b.dataset.opsHistory}:{branchId:b.dataset.opsHistory}));
        }
        root.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{group=b.dataset.group;root.querySelectorAll('[data-group]').forEach(x=>{x.setAttribute('aria-pressed',String(x===b));x.classList.toggle('quiet',x!==b);});people();});root.querySelector('#opsSearch').oninput=people;root.querySelector('[name=opsSort]').onchange=people;people();
        const weekdays=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'],max=Math.max(1,...d.hours.map(h=>Number(h.purchases))),hours=new Map(d.hours.map(h=>[h.weekday+'-'+h.hour,h]));
        root.querySelector('#opsHeat').innerHTML='<span></span>'+Array.from({length:24},(_,h)=>`<span class="ops-hour-label">${String(h).padStart(2,'0')}</span>`).join('')+weekdays.map((day,i)=>`<span class="ops-weekday">${day.slice(0,3)}</span>`+Array.from({length:24},(_,h)=>{const row=hours.get((i+1)+'-'+h),n=Number(row?.purchases||0),level=n?Math.max(1,Math.ceil(n/max*4)):0;return `<button type="button" class="ops-cell level-${level}" data-hour="${i+1}-${h}" aria-label="${day}, ${h}:00 a ${h}:59: ${n} compras">${n||'·'}</button>`;}).join('')).join('');
        root.querySelectorAll('[data-hour]').forEach(b=>b.onclick=()=>{const [day,hour]=b.dataset.hour.split('-').map(Number),v=hours.get(b.dataset.hour);root.querySelector('#opsHourText').textContent=`${weekdays[day-1]}, ${String(hour).padStart(2,'0')}:00–${String(hour).padStart(2,'0')}:59 · ${v?.purchases||0} compras · ${money(v?.paidMinor||0,c)} pagados. Acumulado del período.`;});
        window.LoyaltyAdministration.operations(root,opt,f,d,history,next=>operations(root,opt,next));
    }
    window.LoyaltyManagement.operations=operations;
})();
;

/* Wallet operations v039: private owner/platform view, shared by both providers. */
(() => {
    const labels={NOT_ISSUED:'Sin preparar',NOT_CONFIGURED:'Revisar configuración',NEEDS_CONNECTION:'Conectar la tarjeta',RETRYING:'En espera de reintento',PENDING:'Actualización pendiente',PROVIDER_ACCEPTED:'Solicitud procesada'};
    const platformName=p=>p==='APPLE'?'Apple Wallet':'Google Wallet';
    const help=row=>{
        if(row.state==='NOT_ISSUED')return 'Todavía no se ha preparado esta tarjeta para '+platformName(row.provider)+'. El registro no confirma que esté guardada en el teléfono.';
        if(row.state==='NOT_CONFIGURED')return 'El administrador debe revisar las credenciales y la configuración del servidor. Un reintento no corrige esa configuración.';
        if(row.state==='NEEDS_CONNECTION')return 'Apple no tiene una conexión registrada para esta tarjeta. Revisa la misma tarjeta con el cliente desde su ficha.';
        if(row.state==='RETRYING'){
            if(/_(401|403)$/.test(row.errorCode||''))return 'El proveedor rechazó el acceso. Pide al administrador revisar credenciales y permisos antes de reintentar.';
            if(/_429$/.test(row.errorCode||''))return 'El proveedor limitó las solicitudes. El servidor volverá a intentarlo; evita repetir la acción.';
            if(/_(400|404)$/.test(row.errorCode||''))return 'El proveedor rechazó los datos o no encontró el recurso. El administrador debe revisar la integración.';
            return 'El último envío falló. El servidor conserva la actualización y volverá a intentarlo automáticamente.';
        }
        if(row.state==='PENDING')return 'Hay contenido por preparar o enviar. El servidor lo procesa en segundo plano mientras esté funcionando.';
        return row.provider==='APPLE'?'Se procesó el aviso a Apple. El iPhone debe consultar el servidor para descargar el contenido; su recepción no está confirmada.':'Google aceptó la actualización del objeto. Eso no confirma que el cliente la haya guardado o visto en su teléfono.';
    };
    const emptyQuery=()=>({provider:'ALL',state:'ALL',q:'',offset:0});
    const providers=[['ALL','Ambas'],['APPLE','Apple'],['GOOGLE','Google']];
    const states=[['ALL','Todos'],['ATTENTION','Por revisar','attention'],['PENDING','Pendientes','pending'],
        ['PROVIDER_ACCEPTED','Procesadas','accepted'],['NOT_ISSUED','Sin preparar','unissued']];
    const select=(name,label,items,value)=>`<label>${label}<select name="${name}">${items.map(([id,title])=>
        `<option value="${id}" ${id===value?'selected':''}>${title}</option>`).join('')}</select></label>`;
    function reveal(root,target) {
        const el=root.querySelector(target);
        if (!el || !el.isConnected) return;
        el.focus({preventScroll:true});
        el.scrollIntoView({block:'start',behavior:'instant'});
    }
    let sequence=0;
    async function walletHealth(root,opt,f=emptyQuery(),requested=false) {
        const session=state.token,ticket=String(++sequence);root.dataset.walletRequest=ticket;
        const valid=()=>root.isConnected&&state.token===session&&root.dataset.walletRequest===ticket;
        const refresh=next=>valid()&&walletHealth(root,opt,next,true);
        const active=[f.q,providers.find(([key])=>key===f.provider&&key!=='ALL')?.[1],
            states.find(([key])=>key===f.state&&key!=='ALL')?.[1]].filter(Boolean).join(' · ');
        const clear=active?'<button type="button" class="quiet" data-wallet-clear>Limpiar filtros</button>':'';
        root.innerHTML='<section class="panel" role="status">Consultando las tarjetas y sus actualizaciones…</section>';
        let d;
        try{d=await api(opt.path+'/wallet-health?'+new URLSearchParams(f));}
        catch(e){
            if(!valid())return;
            root.innerHTML=`<section class="panel wh-failed"><h2>No pudimos consultar las tarjetas</h2>
                <p role="alert">${esc(e.message)}</p>${active?`<p>Filtros: ${esc(active)}</p>`:''}
                <button type="button" data-wallet-reload>Reintentar consulta</button>${clear}</section>`;
            root.querySelector('[data-wallet-reload]').onclick=()=>refresh(f);
            if(clear)root.querySelector('[data-wallet-clear]').onclick=()=>refresh(emptyQuery());
            if(requested)reveal(root,'[data-wallet-reload]');
            return;
        }
        if(!valid())return;
        const total=d.summary.total,owner=opt.path==='/api/staff';
        // A retry can move the last matching card off its previous page.
        if(f.offset>0 && !d.items.length && total<=f.offset)return refresh({...f,offset:0});
        // Reuse the business formatter across the entire page. Never infer a
        // business time zone from the phone, even on incomplete responses.
        let clock;
        if(d.business?.timezone){
            try{clock=new Intl.DateTimeFormat('es-EC',{dateStyle:'medium',timeStyle:'short',timeZone:d.business.timezone});}
            catch(error){if(!(error instanceof RangeError))throw error;}
        }
        const fmt=value=>!value?'Sin registro de fecha':!clock?'Hora local no disponible':
            Number.isFinite(Date.parse(value))?clock.format(new Date(value)):'Fecha no disponible';
        const range=total===d.items.length&&!f.offset?String(total):total>0?`${f.offset+1}–${f.offset+d.items.length} de ${total}`:'0';
        // Counts are calculated *after* the state filter. Keep the other states
        // available through the select instead of advertising misleading zeros.
        const metrics=f.state==='ALL'?`<p class="wh-label" id="whLabel">Filtrar por estado</p><div class="wh-summary" role="group" aria-labelledby="whLabel">
            ${states.slice(1).map(([key,title,name])=>`<button type="button" class="wh-metric ${name}" data-wallet-state="${key}">
                <span>${title}</span><strong>${d.summary[name]}</strong></button>`).join('')}
        </div>`:'<button type="button" class="quiet" data-wallet-state="ALL">Ver todos los estados</button>';
        root.innerHTML=`<div class="wallet-health">
            ${metrics}
            <div class="wh-platforms" role="group" aria-label="Configuración del negocio">${['APPLE','GOOGLE'].map(p=>
                `<div><strong>${platformName(p)}</strong> <span>${d.configuration[p.toLowerCase()]?'Configurada':'Falta configurar'}</span></div>`).join('')}</div>
            <section class="panel wh-results">
                <details class="wh-search"><summary>Buscar y filtrar</summary>
                    <form id="walletHealthFilters" class="wh-filters">
                        <label>Buscar cliente<input name="q" type="search" maxlength="100" value="${esc(f.q)}" placeholder="Nombre" autocomplete="off"></label>
                        ${select('provider','Wallet',providers,f.provider)}${select('state','Estado',states,f.state)}
                        <button type="submit">Consultar</button>
                    </form>
                </details>
                <div class="wh-result-head" tabindex="-1" role="region" aria-label="Resultados de tarjetas">
                    ${active?`<div class="wh-active"><strong>${esc(active)}</strong>${clear}</div>`:''}
                    <div class="wh-refresh"><h2 aria-live="polite">${range} ${total===1?'registro':'registros'}</h2>
                        <button type="button" class="quiet" data-wallet-reload>Actualizar</button></div>
                    <p class="small">Cada cliente puede tener un registro por proveedor. La recepción en el teléfono se comprueba con el cliente.</p>
                </div>
                <div class="wh-list">${d.items.map((r,i)=>`<article class="wh-card">
                    <div class="wh-card-head"><div><span class="wh-provider">${platformName(r.provider)}</span>
                        <h3>${esc(r.name)}</h3></div><span class="wh-state ${r.state==='PROVIDER_ACCEPTED'?'processed':r.state==='NOT_ISSUED'?'neutral':'pending'}">${labels[r.state]||'Estado desconocido'}</span></div>
                    <p>${esc(help(r))}</p>
                    ${r.lastRequestedAt?`<p class="small">Reintento solicitado: ${esc(fmt(r.lastRequestedAt))}.</p>`:''}${r.errorCode?`<details class="wh-diagnostic"><summary>Detalle para soporte</summary><p>Código: <code>${esc(r.errorCode)}</code> · ${Number(r.attempts)} intentos consecutivos con error.</p></details>`:''}
                    <div class="wh-actions">${opt.allowRetry!==false&&r.state!=='NOT_ISSUED'?`<button type="button" data-wallet-retry="${i}" ${r.canRetry?'':'disabled'}>Solicitar reintento</button>`:''}${owner&&opt.allowCustomer!==false?`<button type="button" class="quiet" data-wallet-customer="${i}">${opt.allowRetry===false?'Ficha del cliente':'Ficha y recuperación'}</button>`:''}</div>${!r.canRetry&&r.retryAfter&&Date.parse(r.retryAfter)>Date.parse(d.asOf)?'<p class="small">Ya se solicitó un reintento. Espera un minuto y vuelve a consultar.</p>':''}
                    <dl class="wh-dates"><div><dt>Contenido preparado</dt><dd>${esc(fmt(r.snapshotAt))}</dd></div><div><dt>Último envío procesado</dt><dd>${esc(fmt(r.lastAcceptedAt))}</dd></div>${r.state==='RETRYING'||r.state==='PENDING'?`<div><dt>Próximo intento programado</dt><dd>${esc(fmt(r.nextAttemptAt))}</dd></div>`:''}</dl>
                </article>`).join('')||`<div class="wh-empty"><h3>${active?'No hay tarjetas con estos filtros.':'Aún no hay tarjetas.'}</h3>
                    ${active?'<button type="button" class="quiet" data-wallet-change>Modificar búsqueda</button>':''}</div>`}</div>
                ${f.offset||d.hasMore?`<div class="commercial-pager"><button type="button" class="quiet" data-wallet-prev ${f.offset===0?'disabled':''}>Anterior</button>
                    <span>${range}</span><button type="button" class="quiet" data-wallet-next ${d.hasMore?'':'disabled'}>Siguiente</button></div>`:''}
                <p class="small">${clock?'Consulta del '+esc(fmt(d.asOf))+'. Las fechas usan la zona horaria del negocio.':'No se pudo consultar la zona horaria del negocio.'}</p>
            </section>
            <section class="panel wh-connection"><span class="eyebrow">Si la tarjeta sigue sin cambiar</span><h3>Revisa la conexión antes de repetir.</h3><ol><li>Consulta el estado y resuelve el error que indique el proveedor.</li><li>Si cambió la dirección HTTPS del servidor, el dueño debe actualizar la conexión de la misma tarjeta desde la ficha del cliente.</li><li>Comprueba el resultado abriendo la tarjeta en el teléfono. La recepción no se confirma desde este panel.</li></ol><p class="small">No elimines la tarjeta ni registres al cliente de nuevo. Este panel no comprueba la disponibilidad pública de HTTPS y no renueva túneles. Las fechas de envío anteriores a esta versión pueden aparecer sin registro.</p></section>
            <details class="panel wh-history"><summary>Últimos reintentos solicitados en este negocio</summary><p class="small">Hasta 8 solicitudes manuales, independientemente de los filtros. El historial de Actividad conserva el registro completo.</p>${d.recentRequests.map(r=>`<article><strong>${esc(r.customer)} · ${platformName(r.provider)}</strong><p>${esc(r.reason)}</p><small>${esc(r.actor||'Responsable no registrado')} · ${esc(fmt(r.at))}</small></article>`).join('')||'<p>Todavía no hay solicitudes manuales.</p>'}</details>
        </div>`;
        const formNode=root.querySelector('#walletHealthFilters');
        formNode.onsubmit=e=>{
            e.preventDefault();
            const next=Object.fromEntries(new FormData(formNode));
            refresh({...next,q:next.q.trim(),offset:0});
        };
        root.querySelectorAll('[data-wallet-state]').forEach(b=>b.onclick=()=>refresh({...f,state:b.dataset.walletState,offset:0}));
        if(clear)root.querySelector('[data-wallet-clear]').onclick=()=>refresh(emptyQuery());
        const change=root.querySelector('[data-wallet-change]');
        if(change)change.onclick=()=>{
            root.querySelector('.wh-search').open=true;
            reveal(formNode,'input[name=q]');
        };
        root.querySelector('[data-wallet-reload]').onclick=()=>refresh(f);
        const prev=root.querySelector('[data-wallet-prev]'),next=root.querySelector('[data-wallet-next]');
        if(prev)prev.onclick=()=>refresh({...f,offset:Math.max(0,Number(f.offset)-25)});
        if(next)next.onclick=()=>refresh({...f,offset:Number(f.offset)+25});
        if(requested)reveal(root,'.wh-result-head');
        root.querySelectorAll('[data-wallet-customer]').forEach(b=>b.onclick=()=>{if(valid())window.openCustomerWorkspace(d.items[Number(b.dataset.walletCustomer)].memberId,b);});
        root.querySelectorAll('[data-wallet-retry]').forEach(b=>b.onclick=()=>{
            if(!valid()||document.querySelector('#walletRetryDialog'))return;
            const row=d.items[Number(b.dataset.walletRetry)],dialog=document.createElement('dialog');dialog.id='walletRetryDialog';dialog.className='commercial-dialog';dialog.setAttribute('aria-labelledby','walletRetryTitle');
            dialog.innerHTML=`<h2 id="walletRetryTitle">Reintentar ${platformName(row.provider)}</h2><p><strong>${esc(row.name)}</strong></p><p>Se solicitará un nuevo envío de la misma tarjeta. Conserva su saldo e identidad. El servidor debe estar funcionando para procesarlo.</p><form id="walletRetryForm"><label>Motivo<input name="reason" minlength="5" maxlength="500" required value="El cliente no ve la actualización" autocomplete="off"></label><p class="small">Quedará registrado quién lo solicitó, cuándo y por qué. No confirma la recepción en el teléfono.</p><div class="row"><button type="button" class="quiet" data-close>Cancelar</button><button type="submit">Solicitar reintento</button></div></form>`;
            document.body.append(dialog);dialog.showModal();
            const observer=new MutationObserver(()=>{if(!valid()){observer.disconnect();dialog.close();dialog.remove();}});observer.observe(app,{childList:true,subtree:true});
            dialog.addEventListener('close',()=>observer.disconnect());
            const busy=()=>dialog.querySelector('form')?.getAttribute('aria-busy')==='true';
            dialog.querySelector('[data-close]').onclick=()=>{if(!busy())dialog.close();};dialog.addEventListener('cancel',e=>{if(busy())e.preventDefault();});dialog.addEventListener('close',()=>{dialog.remove();if(b.isConnected)b.focus();});
            form('walletRetryForm',async(v,formNode)=>{
                if(!valid()){dialog.close();return;}
                const payload={expectedTag:row.tag,reason:v.reason.trim()};
                await api(`${opt.path}/wallet-health/${encodeURIComponent(row.memberId)}/${row.provider}/retry`,payload,'POST',operationKey(formNode,payload));
                if(!valid()){dialog.close();return;}
                dialog.close();await refresh(f);if(state.token===session)notice('Reintento programado. Consulta el estado y comprueba la tarjeta en el teléfono.');
            });
        });
    }
    window.LoyaltyManagement.walletHealth=walletHealth;
})();
;

/* Administration workspace v040: explicit actions, private data, drafts kept in memory. */
(() => {
    if(document.currentScript?.hasAttribute('data-wallet-insights'))return;
    const A = window.LoyaltyAdministration = {};
    const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const money = (n, c = 'USD') => new Intl.NumberFormat('es-EC', { style: 'currency', currency: c }).format(Number(n || 0) / 100);
    const date = (s, z = 'America/Guayaquil') => s ? new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: s.length === 10 ? 'UTC' : z }).format(new Date(s.length === 10 ? s + 'T12:00:00Z' : s)) : 'Sin fecha';
    const icon = (key = 'grid') => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ({ grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>', business: '<path d="M3 10 5 3h14l2 7M4 10v11h16V10M9 21v-7h6v7M3 10h18"/>', people: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5"/>', receipt: '<path d="M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2ZM9 9h6M9 13h6"/>', chart: '<path d="M3 3v18h18M7 16V9m5 7V5m5 11v-4"/>', account: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>', lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>' }[key] || '') + '</svg>';
    const stat = (label, value, help) => `<article class="admin-stat"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(help)}</small></article>`;
    const choose = (name, label, choices, value = '') => `<label>${esc(label)}<select name="${name}">${choices.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    const sections = [
        ['business', 'Mi negocio', 'Identidad, contacto y redes', 'business'], ['branches', 'Sucursales', 'Locales, equipo y actividad', 'business'],
        ['team', 'Equipo y accesos', 'Personas, permisos y credenciales', 'people'], ['activity', 'Actividad', 'Responsables y comprobantes', 'receipt'],
        ['operations', 'Operación y equipo', 'Comparar sucursales y atención', 'chart'], ['account', 'Mi cuenta', 'Membresía, cargos y pagos', 'account'],
        ['reports', 'Informes', 'Evolución, clientes y beneficios', 'chart']
    ];
    A.takeIntent = (section, path) => {
        const x = A.intent;
        if (!x || x.section !== section || x.path !== path || x.token !== state.token) return {};
        A.intent = null; return x.filters || {};
    };
    A.navigate = (opt, section, filters = {}) => {
        const move = () => {
            A.intent = { section, path: opt.path, token: state.token, filters };
            if (opt.path.startsWith('/api/platform/')) window.loyaltyCommercialNavigate?.(({ business: 'profile', reports: 'metrics' })[section] || section);
            else window.loyaltyNavigate?.(section);
        };
        window.loyaltyAdminLeave(move);
    };
    function scope(root, section) { root.classList.add('admin-scope'); root.dataset.adminSection = section; }
    A.bar = (root, opt, section) => {
        scope(root, section); root.querySelector(':scope > .admin-context')?.remove();
        const bar = document.createElement('div'); bar.className = 'admin-context';
        bar.innerHTML = `<button type="button" class="text-button" data-admin-home>${icon()} Administración</button><span aria-hidden="true">/</span><strong>${esc(sections.find(x => x[0] === section)?.[1] || 'Centro de control')}</strong><span class="admin-private">${icon('lock')} Acceso privado</span>`;
        root.prepend(bar); bar.querySelector('button').onclick = () => A.navigate(opt, 'administration');
    };
    function guard(root, section) {
        const token = state.token, id = crypto.randomUUID(); root.dataset.adminRequest = id; scope(root, section);
        return () => root.isConnected && state.token === token && root.dataset.adminRequest === id;
    }
    function failure(root, e, retry) {
        root.innerHTML = `<section class="panel admin-empty"><h2>No pudimos cargar esta sección.</h2><p role="alert">${esc(e.message)}</p><button type="button" data-admin-retry>Volver a intentar</button></section>`;
        root.querySelector('[data-admin-retry]').onclick = retry;
    }
    function modal(title, html, valid, submit, label = 'Guardar cambios', ready) {
        const trigger = document.activeElement, d = document.createElement('dialog'); d.className = 'commercial-dialog admin-dialog'; d.id = 'adminDialog';
        d.innerHTML = `<span class="eyebrow">ADMINISTRACIÓN</span><h2>${esc(title)}</h2><form id="adminDialogForm">${html}<div class="admin-dialog-actions"><button type="button" class="quiet" data-close>Cancelar</button>${submit ? `<button type="submit">${esc(label)}</button>` : ''}</div></form>`;
        document.body.append(d); d.showModal();
        if(!submit)d.querySelector('[data-close]').textContent='Volver al formulario';
        const busy = () => d.querySelector('form').getAttribute('aria-busy') === 'true';
        d.querySelector('[data-close]').onclick = () => { if (!busy()) {if(submit)window.loyaltyAdminLeave(() => d.close());else d.close();} };
        d.addEventListener('cancel', e => { e.preventDefault(); if (!busy()) {if(submit)window.loyaltyAdminLeave(() => d.close());else d.close();} });
        const observer = new MutationObserver(() => { if (!valid()) d.close(); }); observer.observe(app, { childList: true, subtree: true });
        d.addEventListener('close', () => { observer.disconnect(); d.remove(); if (trigger?.isConnected) trigger.focus(); });
        if (submit) form('adminDialogForm', async (v, f) => { if (!valid()) { d.close(); return; } await submit(v, f, d); }, ready);
        return d;
    }
    A.watchModal = (d, valid) => {
        const observer = new MutationObserver(() => { if (!valid()) d.close(); }); observer.observe(app, { childList: true, subtree: true });
        d.addEventListener('close', () => observer.disconnect(), { once: true });
    };
    const drafts = new Map();
    const snapshot = f => [...f.elements].filter(e=>e.name&&e.matches('input,select,textarea')).map(e=>({name:e.name,value:e.value,checked:e.checked}));
    const values = f => JSON.stringify(snapshot(f));
    const pending = () => {for(const [f,d] of drafts)if(!f.isConnected||!d.valid()||state.token!==d.token)drafts.delete(f);return [...drafts.values()].filter(d=>d.dirty());};
    A.track = (f, valid, onChange) => {
        if (!f) return null;
        const previous=drafts.get(f);if(previous){f.removeEventListener('input',previous.update);f.removeEventListener('change',previous.update);}
        const draft={f,valid,token:state.token,baseline:values(f)};
        draft.dirty=()=>valid()&&state.token===draft.token&&f.isConnected&&values(f)!==draft.baseline;
        const update=()=>onChange?.(draft.dirty());draft.update=update;
        f.addEventListener('input',update);f.addEventListener('change',update);drafts.set(f,draft);
        const commit=()=>{draft.baseline=values(f);onChange?.(false);};
        const restore=()=>{for(const v of JSON.parse(draft.baseline)){const e=f.elements.namedItem(v.name);if(e){e.value=v.value;if(typeof v.checked==='boolean')e.checked=v.checked;}}update();};
        return {dirty:draft.dirty,update,commit,restore};
    };
    A.clearDraft = f => {const d=drafts.get(f);if(d){f.removeEventListener('input',d.update);f.removeEventListener('change',d.update);}drafts.delete(f);};
    window.loyaltyAdminLeave = proceed => {
        if (!pending().length) return proceed();
        if (document.querySelector('form[aria-busy="true"]')) { notice('Espera a que termine el guardado.'); return; }
        if (document.querySelector('#adminDraftDialog')) return;
        const d = document.createElement('dialog'); d.id = 'adminDraftDialog'; d.className = 'commercial-dialog admin-dialog'; const trigger = document.activeElement;
        const session = state.token, tracked = pending(), valid = () => state.token === session && tracked.some(x => x.f.isConnected && x.valid());
        d.innerHTML = '<h2>Tienes cambios sin guardar.</h2><p>Puedes continuar editando o salir y descartar este borrador. Los datos guardados se conservan.</p><div class="admin-dialog-actions"><button type="button" data-stay>Seguir editando</button><button type="button" class="quiet" data-discard>Salir sin guardar</button></div>';
        document.body.append(d); d.showModal(); d.querySelector('[data-stay]').focus();
        const observer = new MutationObserver(() => { if (!valid()) d.close(); }); observer.observe(app, { childList: true, subtree: true });
        d.onclose = () => { observer.disconnect(); d.remove(); if (trigger?.isConnected) trigger.focus(); };
        d.querySelector('[data-stay]').onclick = () => d.close(); d.querySelector('[data-discard]').onclick = () => { if (!valid()) { d.close(); return; } for(const f of [...drafts.keys()])A.clearDraft(f);d.close();proceed(); };
    };
    document.addEventListener('click', e => {
        if (!pending().length) return;
        const b = e.target.closest?.('[data-tab],[data-commercial-pane],#quickCounter,#exit,#backBusinesses,a.brand');
        if (!b) return; e.preventDefault(); e.stopImmediatePropagation(); window.loyaltyAdminLeave(() => { if (b.isConnected) b.click(); });
    }, true);
    window.addEventListener('beforeunload', e => { if (pending().length) { e.preventDefault(); e.returnValue = ''; } });
    A.home = async (root, opt) => {
        const valid = guard(root, 'administration'); root.innerHTML = '<section class="panel" role="status">Preparando tu centro de administración…</section>';
        let d; try { d = await api(opt.path + '/administration'); } catch (e) { if (valid()) failure(root, e, () => A.home(root, opt)); return; } if (!valid()) return;
        const a = d.account, active = a.access.effectiveState === 'ACTIVE', notices = a.notices.unread ?? a.notices.active, tasks = [];
        if (!d.profile.present) tasks.push(['business', 'Completar la ficha del negocio', 'Faltan los datos de identidad y contacto. La administración puede completarlos.', 'attention']);
        if (d.pendingProfileRequests) tasks.push(['business', 'Una corrección está pendiente', 'Consulta la solicitud y su respuesta en Mi negocio.', 'attention']);
        if (a.summary.overdueMinor > 0) tasks.push(['account', 'Revisar cargos vencidos', money(a.summary.overdueMinor, d.business.currency) + ' de saldo emitido vencido.', 'attention']);
        if (!active) tasks.push(['account', 'Revisar el estado de la cuenta', 'Las operaciones están pausadas. La cuenta y el historial siguen disponibles.', 'attention']);
        if (d.branches.withoutCashier) tasks.push(['branches', d.branches.withoutCashier + (d.branches.withoutCashier === 1 ? ' sucursal sin cajero asignado' : ' sucursales sin cajero asignado'), 'Los dueños pueden operar en ellas. Revisa si necesitas asignar personal.', 'info']);
        if (notices) tasks.push(['account', notices + (notices === 1 ? (a.notices.unread == null ? ' aviso vigente' : ' aviso por leer') : (a.notices.unread == null ? ' avisos vigentes' : ' avisos por leer')), 'Consulta los avisos de la plataforma desde Mi cuenta.', 'info']);
        root.innerHTML = `<section class="admin-hero"><div><span class="eyebrow">CENTRO DE ADMINISTRACIÓN</span><h2>Tu negocio.<br>Todo en su lugar.</h2><p>Personas, locales, cuenta e historial, conectados para decidir y actuar.</p><div class="admin-hero-meta"><span class="admin-state ${active ? 'ok' : 'attention'}">${active ? 'Operación habilitada' : 'Operación pausada'}</span><span>${esc(d.business.name)}</span></div></div><div class="admin-hero-side"><span class="eyebrow">EN LOYALTY DESDE</span><strong>${esc(date(d.business.joinedAt, d.business.timezone))}</strong><p>${esc(d.business.timezone)}<br>${esc(d.business.currency)}</p><button type="button" class="quiet" data-home-refresh>Actualizar centro</button></div></section>
        <div class="admin-stats">${stat('Sucursales', d.branches.total, 'Una misma tarjeta y saldo')}${stat('Personas con acceso', d.team.active, d.team.owners + (d.team.owners === 1 ? ' dueño activo' : ' dueños activos'))}${stat('Saldo pendiente', money(a.summary.balanceMinor, d.business.currency), 'Cargos ya emitidos')}${stat(a.summary.nextDueOn && a.summary.nextDueOn < a.today ? 'Vencimiento más antiguo' : 'Próximo vencimiento', a.summary.nextDueOn ? date(a.summary.nextDueOn) : 'Sin cargos pendientes', a.membership?.name || 'Sin membresía configurada')}</div>
        <div class="admin-home-grid"><section class="panel admin-priorities"><div class="admin-section-heading"><span class="eyebrow">PARA REVISAR</span><h3>${tasks.length ? tasks.length + (tasks.length === 1 ? ' asunto a la vista' : ' asuntos a la vista') : 'Sin pendientes de esta revisión'}</h3></div><p class="small">Señales de configuración y cuenta. No verifican conexión de tarjetas ni actividad fuera de Loyalty.</p>${tasks.map(([key,title,help,tone])=>`<button type="button" class="admin-task ${tone}" data-destination="${key}"><span class="admin-task-mark" aria-hidden="true">${tone==='attention'?'!':'i'}</span><span><strong>${esc(title)}</strong><small>${esc(help)}</small></span><span aria-hidden="true">→</span></button>`).join('') || '<p class="admin-empty-inline">La ficha está registrada y no hay incidencias entre los controles consultados. Puedes revisar tus informes y equipo.</p>'}</section><section class="panel admin-identity"><span class="eyebrow">TU ESTRUCTURA</span><h3>Una vista de lo esencial.</h3><dl><div><dt>Tipo de negocio</dt><dd>${esc(d.profile.category?.name || 'Por completar')}</dd></div><div><dt>Ciudad registrada</dt><dd>${esc(d.profile.city || 'Por completar')}</dd></div><div><dt>Accesos desactivados</dt><dd>${d.team.inactive}</dd></div><div><dt>Accesos eliminados</dt><dd>${d.team.archived} · historial conservado</dd></div><div><dt>Cargos recurrentes</dt><dd>${a.membership ? a.membership.recurring ? 'Programación activa' : 'Programación pausada' : 'Sin configurar'}</dd></div></dl><button type="button" class="quiet" data-destination="walletHealth">Revisar Apple y Google Wallet →</button></section></div>
        <section class="admin-destinations"><div class="admin-section-heading"><span class="eyebrow">ELIGE QUÉ NECESITAS HACER</span><h3>Administración, de principio a fin.</h3></div><div class="admin-destination-grid">${sections.map(([key,title,help,symbol])=>`<button type="button" class="admin-destination" data-destination="${key}"><span class="admin-destination-icon">${icon(symbol)}</span><strong>${title}</strong><span>${help}</span><span class="admin-destination-link">Abrir sección →</span></button>`).join('')}</div></section><p class="small">Consulta: ${esc(date(d.asOf, d.business.timezone))}. Este centro no genera cargos, cambia permisos ni envía mensajes.</p>`;
        root.querySelector('[data-home-refresh]').onclick = () => A.home(root, opt);
        root.querySelectorAll('[data-destination]').forEach(b => b.onclick = () => A.navigate(opt, b.dataset.destination));
    };
    function branchPricing(offer, currency, opening = {}) {
        const amount = value => Number.isSafeInteger(value) && value >= 0 ? esc(money(value, currency)) : 'Por confirmar';
        if (!offer) {
            if (opening.trialThrough) return '<section class="admin-impact" aria-label="Precio de Wallet"><h3>Tu prueba cubre esta sucursal</h3><p>Wallet cuesta ' + amount(0) + ' hasta el <strong>' + esc(date(opening.trialThrough)) + '</strong> para todos los locales de tu negocio.</p></section>';
            if (opening.fixedPlan) return '<section class="admin-impact" aria-label="Precio de Wallet"><h3>Esta sucursal está incluida</h3><p>El precio de ' + esc(opening.fixedPlan) + ' es por negocio. Esta apertura mantiene el importe del período contratado.</p></section>';
            return '<p>Crear este local conserva la suscripción que tenga tu negocio.</p>';
        }
        const line = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
        const locations = count => esc(count) + (count === 1 ? ' sucursal' : ' sucursales');
        const renewalLabel = offer.months === 12 ? 'Al renovar el plan anual' : 'Al renovar el plan mensual';
        const renewal = offer.renewalMinor == null ? '' : line(renewalLabel, amount(offer.renewalMinor) + ' · ' + locations(offer.branchesAfter));
        const period = esc(date(offer.from)) + ' al ' + esc(date(offer.through));
        const deadline = offer.due || (/^\d{4}-\d{2}-01$/.test(offer.cut) ? offer.cut.slice(0, 8) + '15' : null);
        const timing = '<p>El cargo se registra el ' + esc(date(offer.cut)) + (deadline ? '. Puedes pagar hasta el ' + esc(date(deadline)) : '') + '.</p>';
        let title, explanation, facts;
        if (offer.kind === 'AFTER_TRIAL') {
            title = 'Primer cobro de tu plan';
            explanation = 'El mes gratis termina el ' + esc(date(offer.trialThrough)) + ' para todas tus sucursales. El primer cobro de ' + esc(offer.planName) + ' cubre del ' + period + '.';
            facts = line('Apertura hoy', amount(0)) +
                line('Primer cobro con ' + locations(offer.branchesBefore), amount(offer.firstBeforeMinor)) +
                line('Primer cobro con ' + locations(offer.branchesAfter), '<strong>' + amount(offer.firstAfterMinor) + '</strong>');
        } else {
            title = 'Precio de la nueva sucursal';
            explanation = 'Tu negocio ya tiene un plan de Wallet. Este local se incluye del ' + period + '.';
            facts = line(offer.inBase ? 'Importe incluido en el período' : 'Cargo de la nueva sucursal', amount(offer.amountMinor));
            if (!offer.inBase && opening.cut === offer.cut && Number.isSafeInteger(opening.beforeMinor) && Number.isSafeInteger(opening.afterMinor)) {
                facts += line('Corte estimado de Wallet con los locales actuales', amount(opening.beforeMinor)) +
                    line('Corte estimado de Wallet al añadir esta sucursal', '<strong>' + amount(opening.afterMinor) + '</strong>');
            } else if (opening.estimatePending) facts += line('Total estimado de Wallet en este corte', 'Por confirmar');
        }
        return '<section class="admin-impact" aria-label="Precio de Wallet"><h3>' + title + '</h3><p>' + explanation +
            '</p><dl class="admin-review">' + facts + renewal + '</dl>' + timing + '</section>';
    }
    function branchCreated(saved, offer, currency, opening) {
        let impact = '';
        const trialEnd = offer?.trialThrough || opening?.trialThrough;
        if (trialEnd) impact = 'El negocio sigue en prueba hasta el ' + esc(date(trialEnd)) + '.';
        else if (opening?.fixedPlan) impact = 'Esta sucursal está incluida en ' + esc(opening.fixedPlan) + '.';
        else if (offer && Number.isSafeInteger(offer.amountMinor)) {
            const cost = esc(money(offer.amountMinor, currency));
            impact = offer.inBase ? 'El importe de ' + cost + ' ya está incluido en el período.' : 'El cargo por este local es de ' + cost + ' y se registrará el ' + esc(date(offer.cut)) + '.';
        }
        const cutLink = document.querySelector('meta[name="lumina-management"]') && /^\d{4}-\d{2}-01$/.test(offer?.cut)
            ? '<p><a target="_top" href="/billing?view=cuts&amp;month=' + esc(offer.cut.slice(0,7)) + '">Ver este corte de Wallet</a></p>' : '';
        return '<section class="panel admin-impact" data-branch-created role="status" tabindex="-1"><h3>Sucursal creada</h3><p><strong>' +
            esc(saved.name) + '</strong> · ' + esc(saved.code) + '</p>' + (impact ? '<p>' + impact + '</p>' : '') + cutLink + '</section>';
    }
    A.branches = async (root, opt, input = null, receipt = '') => {
        const f = { q: '', offset: 0, ...(input || A.takeIntent('branches', opt.path)) }, valid = guard(root, 'branches');
        root.innerHTML = '<section class="panel" role="status">Cargando sucursales y su actividad…</section>'; let d;
        try { d = await api(opt.path + '/branch-directory?' + new URLSearchParams(f)); } catch (e) {
            if (valid()) { failure(root, e, () => A.branches(root, opt, f, receipt)); if (receipt) root.insertAdjacentHTML('afterbegin', receipt); }
            return;
        }
        if (!valid()) return;
        root.innerHTML = `${receipt}<section class="panel admin-directory-heading"><div><h2>Tus sucursales</h2><p>Los clientes pueden usar la tarjeta del negocio en todos sus locales.</p></div><button type="button" id="addManagedBranch">Añadir sucursal</button></section><section class="panel"><form id="branchDirectorySearch" class="admin-search"><label>Buscar por nombre o código<input type="search" id="branchQuery" name="q" maxlength="100" value="${esc(f.q)}" placeholder="Centro, Norte, P01…"></label><button type="submit">Buscar</button><button type="button" class="quiet" data-branch-reset>Limpiar</button></form><p class="small">${d.total} sucursales con esta búsqueda. Actividad de los últimos 30 días, incluye hoy: ${esc(date(d.from,d.business.timezone))} — ${esc(date(d.asOf,d.business.timezone))}.</p></section><div class="admin-branch-grid">${d.items.map(b=>`<article class="admin-branch"><div class="admin-branch-head"><span class="admin-destination-icon">${icon('business')}</span><div><span class="eyebrow">${esc(b.code)}</span><h3>${esc(b.name)}</h3></div><button type="button" class="quiet" data-branch-edit="${esc(b.id)}">Editar</button></div><p class="admin-branch-team ${b.cashiers?'':'empty'}">${b.cashiers ? b.cashiers+(b.cashiers===1?' cajero activo asignado':' cajeros activos asignados') : 'Sin cajero asignado · los dueños pueden operar'}</p><dl class="admin-branch-metrics"><div><dt>Compras</dt><dd>${b.purchases}</dd></div><div><dt>Total pagado</dt><dd>${esc(money(b.paidMinor,d.business.currency))}</dd></div><div><dt>Premios</dt><dd>${b.rewards}</dd></div></dl><div class="admin-branch-actions"><button type="button" data-branch-team="${esc(b.id)}">Ver equipo</button><button type="button" class="quiet" data-branch-report="${esc(b.id)}">Ver operación →</button></div><small>Nombre y código actuales. Los registros mantienen la identidad de esta sucursal.</small></article>`).join('') || '<section class="panel admin-empty"><h3>No encontramos sucursales.</h3><p>Prueba otro nombre o añade el primer local del negocio.</p></section>'}</div><div class="commercial-pager"><button type="button" class="quiet" data-branch-prev ${f.offset===0?'disabled':''}>Anterior</button><span>${d.total ? f.offset+1+'–'+Math.min(f.offset+d.items.length,d.total) : '0'} de ${d.total}</span><button type="button" class="quiet" data-branch-next ${d.hasMore?'':'disabled'}>Siguiente</button></div>`;
        A.bar(root,opt,'branches');
        if (receipt) root.querySelector('[data-branch-created]').focus();
        const search = root.querySelector('[name=q]');
        const load = () => A.branches(root, opt, { q: search.value.trim(), offset: 0 });
        form('branchDirectorySearch', load); root.querySelector('[data-branch-reset]').onclick=()=>A.branches(root,opt,{q:'',offset:0});
        // Suggestions never mutate records; the full result still requires explicit selection/search.
        attachPredictiveSearch(search,{
            belowForm:true,
            load:async(q,signal)=>{
                const r=await api(opt.path+'/branch-directory?'+new URLSearchParams({q,offset:0}),undefined,'GET',null,signal);
                return valid()?r.items:[];
            },
            label:b=>b.name,description:b=>b.code,
            choose:b=>{if(valid())return A.branches(root,opt,{q:b.code,offset:0});}
        });
        root.querySelector('[data-branch-prev]').onclick=()=>A.branches(root,opt,{...f,offset:Math.max(0,f.offset-25)});
        root.querySelector('[data-branch-next]').onclick=()=>A.branches(root,opt,{...f,offset:f.offset+25});
        root.querySelectorAll('[data-branch-team]').forEach(b=>b.onclick=()=>A.navigate(opt,'team',{branch:b.dataset.branchTeam}));
        root.querySelectorAll('[data-branch-report]').forEach(b=>b.onclick=()=>A.navigate(opt,'operations',{branchId:b.dataset.branchReport,days:30}));
        const edit = b => {
            let offer = null, opening = {}, priceReady = Boolean(b);
            const currentDialog = () => valid() && dialog.isConnected;
            const inputs = field('name','Nombre visible del local','text',b?.name||'','required minlength="2" maxlength="120"') +
                field('code','Código interno del local','text',b?.code||'','required maxlength="40"');
            const details = b
                ? field('reason','Motivo de la corrección','text','','required minlength="5" maxlength="500"') +
                  '<p>La sucursal conserva sus clientes, personal e historial.</p>'
                : '<div data-branch-pricing></div><div data-branch-accept hidden><label class="check"><input type="checkbox" name="acceptBranch"> Acepto el importe indicado para mi negocio.</label></div>';
            const dialog = modal(b ? 'Editar ' + b.name : 'Añadir sucursal', inputs + details + '<div data-branch-conflict role="status"></div>', valid, async (v, formNode) => {
                const body = {name:v.name.trim(),code:v.code.trim()};
                if (offer && v.acceptBranch) body.acceptedBranchQuote = offer.hash;
                if (b) Object.assign(body,{expectedVersion:b.version,reason:v.reason.trim()});
                try {
                    const saved = await api(opt.path+'/branch-directory'+(b?'/'+encodeURIComponent(b.id):''),body,b?'PUT':'POST',operationKey(formNode,body));
                    if (!currentDialog()) return;
                    if (opt.path==='/api/staff' && state.data?.branches) {
                        const old=state.data.branches.find(x=>x.id===saved.id);
                        if(old) Object.assign(old,saved); else state.data.branches.push(saved);
                    }
                    A.clearDraft(formNode); dialog.close();
                    if (b) { await A.branches(root,opt,f); notice('Cambios de la sucursal guardados.'); }
                    else await A.branches(root,opt,{q:saved.code,offset:0},branchCreated(saved,offer,d.business.currency,opening));
                } catch(e) {
                    if (!currentDialog()) return;
                    if (!b && e.code === 'BRANCH_QUOTE_CHANGED') { await loadPrice(true); return; }
                    if (b && e.code === 'BRANCH_CHANGED') {
                        status.innerHTML='<p>La sucursal cambió mientras la editabas. Recarga su ficha para revisar la versión actual.</p><button type="button" class="quiet" data-branch-reload>Recargar lista para revisar</button>';
                        status.querySelector('button').onclick=()=>window.loyaltyAdminLeave(()=>{dialog.close();A.branches(root,opt,f);});
                    }
                    throw e;
                }
            }, b ? 'Guardar cambios' : 'Crear sucursal', () => priceReady);
            const formNode = dialog.querySelector('form'), status = dialog.querySelector('[data-branch-conflict]');
            A.track(formNode,currentDialog);
            async function loadPrice(changed) {
                const pricing = dialog.querySelector('[data-branch-pricing]');
                const consent = formNode.elements.acceptBranch, accept = dialog.querySelector('[data-branch-accept]');
                priceReady = false; offer = null;
                consent.checked = false; consent.required = false; accept.hidden = true;
                pricing.replaceChildren(); status.textContent = 'Consultando el precio de esta sucursal…';
                formNode.dispatchEvent(new Event('change',{bubbles:true}));
                try {
                    const directory = await api(opt.path + '/branch-directory?opening=1');
                    if (!currentDialog()) return;
                    if (!Object.hasOwn(directory,'branchOffer') || (directory.branchOffer !== null && !directory.branchOffer?.hash)) throw Error('Precio por confirmar.');
                    offer = directory.branchOffer;
                    opening = directory.opening || {};
                    pricing.innerHTML = branchPricing(offer,directory.business.currency,opening);
                    if (offer && opt.path.startsWith('/api/platform/')) {
                        status.textContent = 'El dueño debe revisar y confirmar este importe desde la cuenta de su negocio.';
                        return;
                    }
                    consent.required = Boolean(offer); accept.hidden = !offer; priceReady = true;
                    status.textContent = changed ? (offer ? 'El precio cambió. Revisa los nuevos importes antes de crear la sucursal.' : 'El precio cambió. Esta apertura ya no requiere aceptar un cargo adicional.') : '';
                } catch {
                    if (!currentDialog()) return;
                    status.innerHTML = '<p>Tus datos siguen aquí. Falta consultar el precio actual.</p><button type="button" class="quiet">Reintentar consulta</button>';
                    status.querySelector('button').onclick = () => loadPrice(changed);
                }
                formNode.dispatchEvent(new Event('change',{bubbles:true}));
            }
            if (!b) loadPrice(false);
        };
        root.querySelector('#addManagedBranch').onclick=()=>edit(null);root.querySelectorAll('[data-branch-edit]').forEach(b=>b.onclick=()=>edit(d.items.find(x=>x.id===b.dataset.branchEdit)));
    };
    A.profile = (root, data, opt) => {
        A.bar(root,opt,'business');for(const request of root.querySelectorAll('#profileRequestForm,#resolveProfileRequest'))A.track(request,opt.valid);const f=root.querySelector('#businessProfileForm');if(!f)return;
        const platform=opt.path.startsWith('/api/platform/')||document.querySelector('meta[name="lumina-wallet-agency"]')?.content==='yes';
        const protect=['legalName','ruc','activity','category','province','city','address'];
        if(!platform){
            const identity=document.createElement('section');identity.className='admin-protected';identity.innerHTML=`<div class="admin-section-heading">${icon('lock')}<div><h3>Identidad y ubicación</h3><p>Correcciones con revisión del administrador.</p></div></div><dl>${protect.map(k=>`<div><dt>${esc(({legalName:'Razón social',ruc:'RUC',activity:'Actividad',category:'Tipo de negocio',province:'Provincia',city:'Ciudad',address:'Dirección'})[k])}</dt><dd>${esc(k==='category'?data.categoryContext?.name||'Sin asignar':data.profile?.[k]||'Por completar')}</dd></div>`).join('')}</dl>`;
            root.querySelector('.profile-lock').after(identity);
            for(const k of protect){const e=f.elements[k];if(e){const wrap=e.closest('.business-field-grid > div');if(wrap)wrap.hidden=true;e.tabIndex=-1;}}
            f.querySelectorAll('h3').forEach(h=>{if(h.textContent==='Identidad del negocio')h.hidden=true;else if(h.textContent==='Contacto y ubicación')h.textContent='Contacto del negocio';});
            const first=f.querySelector('.business-field-grid');if(first&&[...first.children].every(e=>e.hidden))first.hidden=true;
        }
        const social=f.querySelector('.social-fields');if(social){social.open=false;social.querySelector('summary').textContent='Página y redes sociales · '+(Object.keys(data.profile?.socialLinks||{}).length)+(Object.keys(data.profile?.socialLinks||{}).length===1?' perfil':' perfiles');const website=f.elements.website?.closest('.full-width');if(website)social.insertBefore(website,social.querySelector('p')?.nextSibling||null);}
        const submit=f.querySelector('button[type=submit]');const bar=document.createElement('div');bar.className='admin-savebar';bar.innerHTML='<span data-draft-status role="status">Sin cambios pendientes</span><div><button type="button" class="quiet" data-profile-review>Revisar cambios</button><button type="button" class="quiet" data-profile-restore>Restaurar</button></div>';bar.querySelector('div').append(submit);f.append(bar);
        let saved=null; const start=()=>{saved=A.track(f,opt.valid,dirty=>{bar.querySelector('[data-draft-status]').textContent=dirty?'Cambios pendientes de guardar':'Sin cambios pendientes';bar.classList.toggle('has-changes',dirty);});};start();
        bar.querySelector('[data-profile-restore]').onclick=()=>{if(f.getAttribute('aria-busy')==='true')return;saved.restore();f.dispatchEvent(new Event('change',{bubbles:true}));};
        bar.querySelector('[data-profile-review]').onclick=()=>{
            const changes=[...f.elements].filter(e=>e.name&&!e.matches('button')&&!e.disabled&&e.name!=='correctionReason'&&String(e.value).trim()!==String(e.defaultValue??e.querySelector?.('option[selected]')?.value??'').trim());
            const html=changes.length?'<dl class="admin-review">'+changes.map(e=>{const title=f.querySelector(`label[for="${e.id}"]`)?.textContent||e.name;return `<div><dt>${esc(title)}</dt><dd>${esc(e.value||'Se dejará vacío')}</dd></div>`;}).join('')+'</dl>':'<p>No hay cambios en los campos editables.</p>';
            modal('Revisa antes de guardar',html+'<p class="small">Esta revisión no guarda los datos. Vuelve al formulario y pulsa Guardar cuando termines.</p>',opt.valid,null);
        };
        f.adminSaved=()=>{for(const e of f.elements){if(e.matches('input,textarea'))e.defaultValue=e.value;else if(e.matches('select'))[...e.options].forEach(o=>o.defaultSelected=o.selected);}saved.commit();};
        const request=root.querySelector('#profileRequestForm');if(request){const templates=document.createElement('div');templates.className='admin-quick-actions';templates.innerHTML='<span>Ayúdame a redactar:</span>'+[['RUC','Solicito corregir el RUC. Dato actual: ____. Dato correcto: ____. Motivo y respaldo: ____.'],['Ubicación','Solicito corregir la ubicación registrada. Dirección actual: ____. Dirección correcta: ____. Motivo: ____.'],['Tipo de negocio','Solicito revisar la categoría del negocio. Categoría actual: ____. Categoría solicitada: ____. Actividad que realizamos: ____.']].map(([title,text])=>`<button type="button" class="quiet" data-request-template="${esc(text)}">${title}</button>`).join('');request.prepend(templates);templates.querySelectorAll('button').forEach(b=>b.onclick=()=>{const e=request.elements.details;if(e.value.trim()){notice('Conservamos tu texto. Vacíalo antes de elegir otra ayuda.');e.focus();return;}e.value=b.dataset.requestTemplate;e.focus();e.dispatchEvent(new Event('input',{bubbles:true}));});}
    };
    A.team = (root,opt,data,settings,draw) => {
        A.bar(root,opt,'team');
        const filters=root.querySelector('.management-filters');filters.insertAdjacentHTML('beforeend',choose('teamRole','Rol',[['ALL','Todos'],['OWNER','Dueños'],['CASHIER','Caja']],settings.role)+choose('teamGrant','Permiso',[['ALL','Todos'],['PURCHASE','Puede registrar compras'],['REWARD','Puede entregar premios']],settings.grant)+choose('teamSort','Orden',[['NAME','Nombre A–Z'],['BRANCH','Sucursal'],['NEWEST','Más recientes']],settings.sort));
        for(const [name,key] of [['teamRole','role'],['teamGrant','grant'],['teamSort','sort']])filters.querySelector(`[name=${name}]`).onchange=e=>{settings[key]=e.target.value;draw();};
        const reset=document.createElement('button');reset.type='button';reset.className='quiet';reset.textContent='Limpiar filtros';reset.onclick=()=>{settings.role='ALL';settings.grant='ALL';settings.sort='NAME';for(const [name,value] of [['teamRole','ALL'],['teamGrant','ALL'],['teamSort','NAME'],['teamState','ACTIVE'],['teamBranch','']]){const e=root.querySelector(`[name=${name}]`);e.value=value;e.dispatchEvent(new Event('change'));}const e=root.querySelector('#teamSearch');e.value='';e.dispatchEvent(new Event('input'));};filters.append(reset);
    };
    A.teamRows = root => {
        root.querySelectorAll('.team-user').forEach(row=>{const buttons=[...row.querySelectorAll('[data-action]')];if(!buttons.length)return;const menu=document.createElement('details');menu.className='admin-more';menu.innerHTML='<summary>Gestionar acceso</summary><div></div>';buttons[0].before(menu);buttons.forEach(b=>menu.querySelector('div').append(b));});
    };
    A.teamEditor = (d,valid) => {
        A.watchModal(d,valid);const f=d.querySelector('form');A.track(f,()=>valid()&&d.isConnected);
        const permissions=d.querySelector('#staffOperationPermissions');if(!permissions)return;
        const presets=document.createElement('div');presets.className='admin-quick-actions';presets.innerHTML='<span>Configurar rápidamente:</span><button type="button" class="quiet" data-grants="both">Compras y premios</button><button type="button" class="quiet" data-grants="purchases">Solo compras</button><button type="button" class="quiet" data-grants="rewards">Solo premios</button>';permissions.prepend(presets);
        presets.querySelectorAll('button').forEach(b=>b.onclick=()=>{f.elements.allowPurchases.checked=b.dataset.grants!=='rewards';f.elements.allowRewards.checked=b.dataset.grants!=='purchases';f.dispatchEvent(new Event('change',{bubbles:true}));});
        const summary=document.createElement('div');summary.className='admin-access-preview';permissions.after(summary);
        const update=()=>{const owner=f.elements.role.value==='OWNER';summary.innerHTML=`<strong>Así quedará este acceso</strong><p>${esc(f.elements.name.value.trim()||'Nuevo usuario')} · ${owner?'Dueño de todo el negocio':esc(f.elements.branchId.selectedOptions[0]?.textContent||'Elige una sucursal')}</p><ul>${(owner?['Administra sucursales, equipo, promociones y cuenta','Registra compras y entrega premios']:[...(f.elements.allowPurchases.checked?['Registra compras con promociones elegidas']:[]),...(f.elements.allowRewards.checked?['Entrega premios autorizados']:[]),'Sin acceso a Administración']).map(t=>'<li>'+t+'</li>').join('')}</ul>`;};f.addEventListener('change',update);f.addEventListener('input',update);update();
    };
    A.filterChips = (root,formNode,items,reset) => {
        const box=document.createElement('div');box.className='admin-filter-chips';box.setAttribute('aria-label','Filtros aplicados');
        for(const [name,label] of items){const e=formNode.elements[name];if(!e||!e.value||['ALL','30'].includes(e.value))continue;const b=document.createElement('button');b.type='button';b.className='quiet';b.textContent=label+': '+(e.selectedOptions?.[0]?.textContent||e.value)+' ×';b.setAttribute('aria-label','Quitar filtro '+label);b.onclick=()=>{e.value=name==='kind'?'ALL':name==='days'?'30':'';formNode.requestSubmit();};box.append(b);}
        const clear=document.createElement('button');clear.type='button';clear.className='text-button';clear.textContent='Restablecer filtros';clear.onclick=reset;box.append(clear);formNode.after(box);
    };
    A.activity = (root,opt,f,d,valid,reload) => {
        A.bar(root,opt,'activity');const formNode=root.querySelector('#managementFilters');
        A.filterChips(root,formNode,[['kind','Operación'],['branchId','Sucursal'],['actorId','Responsable'],['q','Búsqueda']],()=>reload({days:30,kind:'ALL',offset:0}));
        const shortcuts=document.createElement('div');shortcuts.className='admin-shortcuts';shortcuts.setAttribute('aria-label','Tipo de actividad');shortcuts.innerHTML=[['ALL','Todo'],['PURCHASE','Compras'],['REWARD','Premios'],['ADMIN','Cambios y accesos']].map(([key,title])=>`<button type="button" class="quiet" data-activity-kind="${key}" aria-pressed="${f.kind===key}">${title}</button>`).join('');formNode.before(shortcuts);shortcuts.querySelectorAll('button').forEach(b=>b.onclick=()=>reload({...f,kind:b.dataset.activityKind,offset:0,asOf:null}));
        const query=String(f.q||'').trim().toUpperCase();
        const exact=!Number(f.offset) && !d.hasMore && query ? d.items.filter(row=>row.kind==='PURCHASE' && row.receipt?.toUpperCase()===query) : [];
        root.querySelectorAll('.management-event').forEach((event,index)=>{
            const row=d.items[index],details=event.querySelector('.event-details');
            if(exact.length===1 && row===exact[0])event.open=true;
            const number=document.createElement('button');
            number.type='button';number.className='quiet admin-copy';
            number.textContent=row.receipt?'Copiar número de comprobante':'Copiar identificador';
            number.onclick=async()=>{
                try{await navigator.clipboard.writeText(String(row.receipt||row.id));if(valid())number.textContent='Copiado';}
                catch{
                    if(!valid())return;
                    const reference=details.querySelector('[data-activity-reference]');
                    const selection=window.getSelection(),range=document.createRange();
                    range.selectNodeContents(reference);
                    selection.removeAllRanges();selection.addRange(range);
                    reference.scrollIntoView({block:'nearest'});
                    number.textContent='Usa la opción Copiar de tu dispositivo';
                }
            };
            details.append(number);
            if(opt.path!=='/api/staff' || row.kind!=='PURCHASE' || !row.receipt || !Number.isSafeInteger(row.paidMinor) || row.paidMinor<0)return;
            const receipt=customerPurchaseText({business:d.business,receipt:row.receipt,when:purchaseTimestamp(row.at,d.business.timezone),
                branch:row.branch,description:row.concept,items:row.items,amounts:purchaseTotals(row.paidMinor,row.discountMinor),
                earnings:purchaseEarnings(row.earnings||[],d.business.currency),corrected:Boolean(row.corrections?.length)});
            details.querySelector('dl').insertAdjacentHTML('afterend',saleReceiptActions());
            bindSaleReceipt(details,receipt,valid);
        });
        const batch=document.createElement('div');batch.className='admin-quick-actions';batch.innerHTML='<button type="button" class="quiet" data-expand-events>Expandir esta página</button><button type="button" class="quiet" data-collapse-events>Contraer detalles</button>';const list=root.querySelectorAll(':scope > .panel');list[list.length-1]?.prepend(batch);batch.querySelector('[data-expand-events]').onclick=()=>root.querySelectorAll('.management-event').forEach(e=>e.open=true);batch.querySelector('[data-collapse-events]').onclick=()=>root.querySelectorAll('.management-event').forEach(e=>e.open=false);
    };
    function jumpNav(root, entries) {
        const nav=document.createElement('div');nav.className='admin-jump-nav';nav.setAttribute('role','navigation');nav.setAttribute('aria-label','Explorar el informe');
        for(const [label,node] of entries){if(!node)continue;const b=document.createElement('button');b.type='button';b.className='quiet';b.textContent=label;b.onclick=()=>{node.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});const h=node.querySelector('h2,h3,summary');if(h){h.tabIndex=-1;h.focus({preventScroll:true});}};nav.append(b);node.classList.add('admin-report-section');}root.querySelector(':scope > .admin-context')?.after(nav);
    }
    A.operations = (root,opt,f,d,history,reload) => {
        A.bar(root,opt,'operations');const formNode=root.querySelector('#operationsFilters');A.filterChips(root,formNode,[['branchId','Sucursal'],['actorId','Responsable']],()=>reload({days:30}));
        jumpNav(root,[['Resumen',root.querySelector('.ops-context')],['Evolución',root.querySelector('#opsTrend')?.closest('.panel')],['Equipo y sucursales',root.querySelector('#opsPeople')?.closest('.panel')],['Días y horas',root.querySelector('#opsHeat')?.closest('.panel')],['Premios',root.querySelector('.ops-rewards')?.closest('.panel')]]);
        const b=document.createElement('button');b.type='button';b.className='quiet';b.textContent='Ver comprobantes de este día →';root.querySelector('#opsDayText').after(b);b.onclick=()=>{const day=d.daily[Number(root.querySelector('#opsDay').value)]?.day;if(day)history({fromDate:day,throughDate:day});};
    };
    A.reports = (root,opt,d,series) => {
        A.bar(root,opt,'reports');jumpNav(root,[['Resumen',root.querySelector('.report-header')],['Promociones',root.querySelector('#promotionPerformance')],['Evolución',root.querySelector('.report-trend')],['Clientes',root.querySelector('.report-repeat')?.closest('.report-columns')],['Sucursales',[...root.querySelectorAll('section')].find(s=>s.querySelector('h3')?.textContent==='Ventas por sucursal')],['Datos diarios',root.querySelector('.report-table')]]);
        const explore=document.createElement('button');explore.type='button';explore.className='quiet';explore.textContent='Ver operaciones de este día →';root.querySelector('#reportDayDetail').after(explore);explore.onclick=()=>{const day=series[Number(root.querySelector('#reportDay').value)]?.day;if(day)A.navigate(opt,'activity',{kind:'OPERATIONS',fromDate:day,throughDate:day,days:30});};
        const branchPanel=[...root.querySelectorAll('section')].find(s=>s.querySelector('h3')?.textContent==='Ventas por sucursal');if(branchPanel){const links=document.createElement('div');links.className='admin-quick-actions';(d.branches||[]).filter(b=>b.id).slice(0,8).forEach(b=>{const link=document.createElement('button');link.type='button';link.className='quiet';link.textContent='Explorar '+b.name;link.onclick=()=>A.navigate(opt,'operations',{branchId:b.id,days:Number(root.querySelector('#reportDays').value)});links.append(link);});branchPanel.append(links);}
    };
    const csvCell=v=>{let s=String(v??'');if(/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
    A.account = (root,opt,d) => {
        A.bar(root,opt,'account');const sections=[...root.querySelectorAll(':scope > section.panel')];const invoices=sections.find(s=>s.querySelector('h2')?.textContent==='Cargos y vencimientos'),payments=sections.find(s=>s.querySelector('h2')?.textContent==='Pagos registrados');if(!invoices||!payments)return;
        const plan=d.membership?.plan;const head=document.createElement('section');head.className='admin-account-card';head.innerHTML=`<div><span class="eyebrow">MEMBRESÍA DEL NEGOCIO</span><h2>${esc(plan?.name||'Sin membresía configurada')}</h2><p>${plan?money(d.membership.branchMonthlyMinor??plan.feeMinor,d.business.currency)+' cada '+plan.intervalMonths+' mes(es)'+(plan.walletAgreement?' · Total de sucursales':''):'Consulta con la administración para configurar el plan.'}</p><span>${plan?(plan.recurring?'Cargos recurrentes activos':'Cargos recurrentes pausados'):'Sin programación'}</span></div><dl><div><dt>En la plataforma desde</dt><dd>${esc(date(d.business.joinedAt))}</dd></div><div><dt>Permanencia registrada</dt><dd>${d.business.tenureDays??0} días</dd></div><div><dt>Estado actual</dt><dd>${esc(({ACTIVE:'Activo',SUSPENDED:'Suspendido',CLOSED:'Dado de baja'})[d.access.effectiveState]||d.access.effectiveState)}</dd></div></dl>`;root.querySelector(':scope > .admin-context').after(head);
        const toolbar=document.createElement('section');toolbar.className='panel admin-ledger-tools';toolbar.innerHTML=`<div class="admin-shortcuts" role="group" aria-label="Historial de cuenta"><button type="button" data-ledger="charges" aria-pressed="true">Cargos <span>${d.summary.invoiceCount}</span></button><button type="button" class="quiet" data-ledger="payments" aria-pressed="false">Pagos <span>${d.paymentCount}</span></button></div><div class="admin-search"><label>Buscar en esta página<input id="accountPageSearch" type="search" maxlength="100" placeholder="Concepto, referencia o ID"></label>${choose('accountPageState','Estado',[['ALL','Todos'],['OPEN','Pendientes'],['OVERDUE','Vencidos'],['PAID','Pagados'],['VOID','Anulados']])}<button type="button" class="quiet" data-account-export>Descargar vista CSV</button></div><p class="small" data-account-scope></p><p data-account-export-status role="status"></p>`;invoices.before(toolbar);
        let mode='charges',filtered=[];const original=new Map([[invoices,[...invoices.querySelectorAll('tbody tr')]],[payments,[...payments.querySelectorAll('tbody tr')]]]);
        const draw=()=>{invoices.hidden=mode!=='charges';payments.hidden=mode!=='payments';const panel=mode==='charges'?invoices:payments,all=mode==='charges'?d.invoices:d.payments,q=normal(toolbar.querySelector('input').value),status=toolbar.querySelector('select').value;filtered=[];original.get(panel).forEach((tr,i)=>{const x=all[i];const ok=normal(mode==='charges'?x.description+' '+x.id:x.reference+' '+x.invoiceId).includes(q)&&(status==='ALL'||(mode==='charges'?(status==='OPEN'?x.remainingMinor>0:x.status===status):(status==='PAID'?!x.reversed:status==='VOID'?x.reversed:true)));tr.hidden=!ok;if(ok)filtered.push(x);});toolbar.querySelector('[data-account-scope]').textContent=filtered.length+' de '+all.length+' '+(mode==='charges'?'cargos':'pagos')+' cargados en esta página. Los indicadores superiores incluyen toda la cuenta. Usa Siguiente para consultar registros anteriores.';};
        toolbar.querySelectorAll('[data-ledger]').forEach(b=>b.onclick=()=>{mode=b.dataset.ledger;toolbar.querySelectorAll('[data-ledger]').forEach(x=>{x.setAttribute('aria-pressed',String(x===b));x.classList.toggle('quiet',x!==b);});toolbar.querySelector('select').innerHTML=(mode==='charges'?[['ALL','Todos'],['OPEN','Pendientes'],['OVERDUE','Vencidos'],['PAID','Pagados'],['VOID','Anulados']]:[['ALL','Todos'],['PAID','Aplicados'],['VOID','Revertidos']]).map(([v,l])=>`<option value="${v}">${l}</option>`).join('');draw();});
        toolbar.querySelector('input').oninput=draw;toolbar.querySelector('select').onchange=draw;
        toolbar.querySelector('[data-account-export]').onclick=()=>{const c=d.business.currency;const rows=mode==='charges'?[['Concepto','ID','Vencimiento','Importe','Pendiente','Moneda','Estado'],...filtered.map(x=>[x.description,x.id,x.dueOn,(x.amountMinor/100).toFixed(2),(x.remainingMinor/100).toFixed(2),c,x.status])]:[['Referencia','Cargo','Fecha','Medio','Importe','Moneda','Estado'],...filtered.map(x=>[x.reference,x.invoiceId,x.paidOn,x.method,(x.amountMinor/100).toFixed(2),c,x.reversed?'Revertido':'Aplicado'])];const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='loyalty-cuenta-'+mode+'-pagina-'+(Math.floor((d.offset||0)/100)+1)+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toolbar.querySelector('[data-account-export-status]').textContent='Descargados '+filtered.length+' registros visibles de esta página. Los pagos son registros administrativos.';};draw();
    };
})();
;

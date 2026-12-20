'use strict';
// Interface only: balances, quotes and permissions remain authoritative on the server.
(() => {
    const pages = {
        administration: ['Centro de control', 'Administración en un solo lugar.', 'Pendientes, personas, locales y cuenta, con acceso directo a cada decisión.', 'grid'],
        overview: ['Resumen', 'Resumen de Wallet', 'Actividad registrada y accesos para el día a día.', 'home'],
        sales: ['Caja', 'Caja', 'Identifica al cliente para registrar su compra o canjear un premio.', 'scan'],
        radar: ['Radar de regreso', 'La próxima visita tiene una razón.', 'Ritmos de compra y oportunidades con una explicación clara.', 'spark'],
        customers: ['Mis clientes', 'Mis clientes', 'Compras, frecuencia y premios de todas tus sucursales.', 'people'],
        programs: ['Promociones', 'Promociones', 'Crea tus propias reglas y cambia cada promoción cuando lo necesites.', 'spark'],
        rewards: ['Premios', 'Premios', 'Define qué se entrega y el saldo necesario para canjearlo.', 'gift'],
        design: ['Mi tarjeta', 'Diseño de mi tarjeta', 'Personaliza el diseño y comprueba los colores antes de guardar.', 'card'],
        events: ['Eventos y cumpleaños', 'Mantén la conversación.', 'Organiza mensajes y eventos para tus clientes.', 'calendar'],
        qr: ['QR de registro', 'QR de registro', 'Un registro, una tarjeta y todas tus sucursales.', 'scan'],
        walletHealth: ['Estado de tarjetas', 'Tus tarjetas, bajo control.', 'Apple y Google: pendientes, conexión y reintentos con historial.', 'card'],
        team: ['Equipo y accesos', 'Tu equipo, bien organizado.', 'Personas, permisos y credenciales de cada sucursal.', 'people'],
        operations: ['Operación y equipo', 'Decide con datos de cada sucursal.', 'Compras, horarios y premios por responsable, con filtros y comprobantes.', 'chart'],
        activity: ['Actividad', 'Cada movimiento tiene un responsable.', 'Consulta compras, premios entregados y cambios del negocio.', 'receipt'],
        branches: ['Sucursales', 'Un negocio. Todo conectado.', 'Tus locales comparten la tarjeta; cada cajero tiene su propio acceso.', 'store'],
        business: ['Mi negocio', 'La información de tu negocio.', 'Datos fiscales, contacto y ubicación, siempre a mano.', 'store'],
        account: ['Mi cuenta', 'Tu cuenta, siempre clara.', 'Consulta membresía, cargos, pagos y avisos.', 'card'],
        reports: ['Informes', 'Entiende cómo crece tu negocio.', 'Datos de las operaciones que has registrado en Loyalty.', 'chart']
    };;
    const shapes = {
        grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
        receipt:'<path d="M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2ZM9 9h6M9 13h6"/>',
        home: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>',
        scan: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M5 12h14"/>',
        people: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5"/>',
        spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
        gift: '<path d="M3 9h18v4H3Zm2 4v8h14v-8M12 9v12"/><path d="M12 9S4 9 5 5s7 0 7 4Zm0 0s8 0 7-4-7 0-7 4Z"/>',
        card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
        calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-14 5h3"/>',
        store: '<path d="M4 10v11h16V10M2 10l3-7h14l3 7Zm7 11v-7h6v7"/>',
        chart: '<path d="M4 3v18h17M8 16v-5m5 5V7m5 9v-3"/>',
        refresh:'<path d="M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4m-2 6a8 8 0 0 0 14 4"/>',
        arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>'
    };
    const icon = name => `<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${shapes[name] || shapes.spark}</svg>`;
    function walletDesk() {
        const sectionsTag=document.querySelector('meta[name="lumina-wallet-sections"]');
        if (!sectionsTag || state.tab!=='overview') return '';
        const allowed=JSON.parse(sectionsTag.content)||[];
        const actions=[
            ['sales','scan','Abrir caja','Registrar una compra o un canje'],
            ['qr','card','Compartir mi QR','Invitar y registrar clientes'],
            ['customers','people','Buscar un cliente','Consultar su tarjeta e historial'],
        ].filter(([tab])=>allowed.includes(tab));
        if(!actions.length)return '';
        return `<nav class="wallet-desk" aria-label="Tareas de Wallet">${actions.map(([tab,mark,title,hint])=>
            `<button type="button" data-wallet-task="${tab}">${icon(mark)}<span><strong>${title}</strong><small>${hint}</small></span>${icon('arrow')}</button>`
        ).join('')}</nav>`;
    }
    const busy = () => Boolean(document.querySelector('form[aria-busy="true"]'));
    const leaveDesign = action => { const proceed=()=>window.loyaltyDesignLeave ? window.loyaltyDesignLeave(action) : action(); return window.loyaltyOperationLeave ? window.loyaltyOperationLeave(proceed) : proceed(); };
    const go = tab => {
        if (busy()) { notice('Espera a que termine la operación.'); return; }
        const move=()=>leaveDesign(() => { state.tab = tab; renderMerchant(); document.querySelector('#sectionTitle')?.focus(); });
        if ((state.data.role==='CASHIER'||window.luminaWalletInsights) && !window.loyaltyAdminLeave) return move();
        window.loyaltyAdminLeave(move);
    };
    window.loyaltyNavigate=go;
    const money = value => new Intl.NumberFormat('es-EC', {style: 'currency', currency: state.data.business.currency}).format(Number(value || 0) / 100);
    const date = value => value ? new Intl.DateTimeFormat('es-EC', {timeZone: state.data.business.timezone, dateStyle: 'medium'}).format(new Date(value)) : 'Sin compras';

    // Keep the existing handlers and permission checks; only relocate their navigation.
    const merchantView = renderMerchant;
    renderMerchant = function () {
        window.stopComebackScanner?.();
        merchantView();
        document.body.classList.add('staff-mode');
        const nav = app.querySelector('nav'), content = document.querySelector('#content');
        const current = pages[state.tab] || pages.sales;
        nav.className = 'workspace-nav'; nav.setAttribute('aria-label', 'Menú del negocio');
        if (state.data.role === 'OWNER') {
            const home = document.createElement('button'); home.dataset.tab = 'overview'; home.textContent = 'Resumen'; home.onclick = () => go('overview'); nav.prepend(home);
            const radar=document.createElement('button');radar.dataset.tab='radar';radar.textContent='Radar de regreso';radar.onclick=()=>go('radar');nav.append(radar);;
        }
        if(state.data.role==='OWNER'){for(const tab of ['administration','team','activity','operations','walletHealth']){const b=document.createElement('button');b.dataset.tab=tab;b.onclick=()=>go(tab);nav.append(b);}}
        const buttons = [...nav.querySelectorAll('button')];
        for (const button of buttons) {
            const tab = button.dataset.tab || Object.keys(pages).find(key => pages[key][0] === button.textContent);
            if (!tab || !pages[tab]) continue;
            button.dataset.tab = tab; button.type = 'button'; button.className = state.tab === tab ? 'active' : '';
            if (state.tab === tab) button.setAttribute('aria-current', 'page');
            button.innerHTML = icon(pages[tab][3]) + `<span>${pages[tab][0]}</span>`;
        }
        // Lúmina owns its header, search and navigation. Keep the same buttons
        // and listeners, but don't build a second menu just to remove it.
        const portalTabs=typeof window.luminaWalletTabs==='function'&&document.querySelector('meta[name="lumina-wallet-sections"]');
        nav.replaceChildren();
        const groups = [['Día a día', ['overview', 'sales', 'customers', 'radar']], ['Fidelización', ['programs', 'rewards', 'design', 'walletHealth', 'events', 'qr']], ['Administración', ['administration', 'business', 'branches', 'team', 'activity', 'operations', 'account', 'reports']]];
        for (const [label, keys] of groups) {
            const items = keys.map(key => buttons.find(b => b.dataset.tab === key)).filter(Boolean);
            if (!items.length) continue;
            if (portalTabs) { nav.append(...items); continue; }
            const group = document.createElement('div'); group.className = 'nav-group';
            const title = document.createElement('span'); title.className = 'nav-group-label'; title.textContent = label;
            group.append(title, ...items); nav.append(group);
        }
        const shell = document.createElement('div'); shell.className = 'workspace';
        const identity = portalTabs ? '' : `<div class="workspace-business"><span class="business-avatar">${esc(state.data.business.name.slice(0, 1).toUpperCase())}</span><div><strong>${esc(state.data.business.name)}</strong><small>${state.data.role === 'OWNER' ? 'Administración del negocio' : 'Acceso de caja'}</small></div></div><button type="button" class="quiet wallet-menu-close" hidden>Cerrar menú</button>`;
        const navigation = portalTabs ? '' : `<div class="workspace-topline"><span>${esc(state.data.business.name)} <span aria-hidden="true">/</span> ${current[0]}</span><button type="button" class="quiet menu-toggle" id="workspaceMenu" aria-controls="workspaceSidebar" aria-expanded="false">Menú</button></div><div class="workspace-search"><label for="workspaceSearch">Ir a una sección</label><input id="workspaceSearch" type="search" maxlength="80" placeholder="Busca caja, clientes, promociones…"></div>`;
        shell.innerHTML = `<aside class="workspace-sidebar" id="workspaceSidebar">${identity}<div id="navigationMount"></div></aside><section class="workspace-main">${navigation}<div class="workspace-heading"><div><h1 id="sectionTitle" tabindex="-1">${current[1]}</h1><p>${current[2]}</p></div>${state.tab !== 'sales' && !(state.tab==='overview'&&document.querySelector('meta[name="lumina-wallet-owner"]')) ? `<button type="button" id="quickCounter">${icon('scan')} Abrir caja</button>` : ''}</div>${walletDesk()}<div id="workspaceContent"></div></section>`;
        shell.querySelector('#navigationMount').replaceWith(nav); shell.querySelector('#workspaceContent').replaceWith(content); app.replaceChildren(shell);
        if (!portalTabs) {
            const permitted=buttons.filter(button=>pages[button.dataset.tab]);
            attachPredictiveSearch(shell.querySelector('#workspaceSearch'),{
                minimum:1,load:async q=>{const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return permitted.map(b=>({tab:b.dataset.tab,title:pages[b.dataset.tab][0],detail:pages[b.dataset.tab][2]})).filter(x=>normalize(x.title+' '+x.detail).includes(normalize(q)));},
                label:row=>row.title,description:row=>row.detail,choose:row=>go(row.tab)
            });
        }
        for(const button of shell.querySelectorAll('[data-wallet-task]'))button.onclick=()=>go(button.dataset.walletTask);
        if (!portalTabs) window.scrollTo(0, 0);
        document.title = current[0] + ' · ' + state.data.business.name + (document.querySelector('meta[name="lumina-csrf"]')?' · Wallet':' · Lúmina Wallet');
        if (!portalTabs) {
            const toggle = shell.querySelector('#workspaceMenu');
            const closeMenu=shell.querySelector('.wallet-menu-close');
            const menuOpen=(open,restore=true)=>{
                shell.dataset.menuOpen=String(open);toggle.setAttribute('aria-expanded',String(open));
                closeMenu.hidden=!open;
                if(open)closeMenu.focus();else if(restore)toggle.focus();
            };
            toggle.onclick=()=>menuOpen(toggle.getAttribute('aria-expanded')!=='true');
            closeMenu.onclick=()=>menuOpen(false);
            shell.addEventListener('keydown',e=>{if(e.key==='Escape'&&shell.dataset.menuOpen==='true'){e.preventDefault();menuOpen(false);}});
        }
        nav.addEventListener('click', e => {
            if (busy()) { e.preventDefault(); e.stopImmediatePropagation(); notice('Espera a que termine la operación.'); return; }
            const button = e.target.closest('button[data-tab]');
            if (button && window.loyaltyDesignLeave) { e.preventDefault(); e.stopImmediatePropagation(); leaveDesign(() => { if (button.isConnected) button.click(); }); }
        }, true);
        shell.querySelector('#quickCounter')?.addEventListener('click', () => go('sales'));
        if (state.tab === 'overview' && state.data.role === 'OWNER') overview(content);
        if(state.data.role==='OWNER'&&['administration','branches'].includes(state.tab))window.LoyaltyAdministration[state.tab==='administration'?'home':'branches'](content,{path:'/api/staff',business:state.data.business});
        if (window.luminaWalletInsights && ['radar','walletHealth'].includes(state.tab) && state.data.role === 'OWNER') {
            window.luminaWalletInsights(content,state.tab);
            return;
        }
        if (['team','activity','operations','walletHealth'].includes(state.tab) && state.data.role === 'OWNER') window.LoyaltyManagement[state.tab](content,{path:'/api/staff',business:state.data.business});
        if (state.tab === 'radar' && state.data.role === 'OWNER') window.renderReturnRadar(content,{path:'/api/staff/return-radar',valid:()=>state.tab==='radar'&&state.data?.role==='OWNER',owner:true});;
    };;

    let overviewRequest = 0, overviewDays = 1;
    const periods = [[1,'Hoy'],[7,'Últimos 7 días'],[30,'Últimos 30 días'],[90,'Últimos 90 días']];
    const amountKnown = value => Number.isSafeInteger(value) && value >= 0;
    function periodCaption({from,through,timezone}) {
        // The real service returns instants. A date without a clock is already
        // a calendar day and must not shift back one day in Ecuador.
        const format = value => {
            if (!value) return '';
            const plain = /^\d{4}-\d{2}-\d{2}$/.test(value);
            const day = new Date(value);
            if (Number.isNaN(day.getTime())) return '';
            return new Intl.DateTimeFormat('es-EC',{
                day:'numeric',month:'short',year:'numeric',
                timeZone:plain?'UTC':timezone||state.data.business.timezone
            }).format(day);
        };
        const start = format(from), end = format(through);
        if (!start||!end) return 'Período consultado';
        return start===end ? end : start+' – '+end;
    }
    function overview(root) {
        // Keep the controls mounted, even if the request is slow or fails.
        root.innerHTML=`<div class="overview-period"><div><h2>Actividad en caja</h2>
          <label for="overviewDays">Período del resumen</label>
          <select id="overviewDays" aria-controls="overviewResult">${periods.map(([n,label])=>
            `<option value="${n}" ${n===overviewDays?'selected':''}>${label}</option>`).join('')}</select></div>
          <button type="button" class="text-button" id="refreshOverview" title="Actualizar resumen" aria-controls="overviewResult"><span>Actualizar resumen</span>${icon('refresh')}</button></div>
          <p class="overview-range" role="status"></p><div id="overviewResult"></div>`;
        const panel=root.querySelector('#overviewResult'),period=root.querySelector('#overviewDays');
        const refresh=root.querySelector('#refreshOverview'),status=root.querySelector('.overview-range');
        const heading=root.querySelector('.overview-period h2');
        const token=state.token,tenant=state.data.business.id;
        let controller,checked;
        const load = (force=false) => {
            if(state.tab!=='overview'||!panel.isConnected||state.token!==token||state.data?.business.id!==tenant)return;
            controller?.abort();
            controller=new AbortController();
            const days=overviewDays;
            heading.textContent=days===1?'Hoy en caja':'Actividad en caja';
            status.textContent='Consultando el período…';
            refresh.setAttribute('aria-disabled','true');
            if(force)checked=null;
            const context={
                signal:controller.signal,
                design:checked&&performance.now()-checked.time<30000?checked.saved:undefined,
                remember:saved=>{checked={time:performance.now(),saved};},
                retry:()=>{period.focus({preventScroll:true});load(true);},
                ready:text=>{status.textContent=text;refresh.removeAttribute('aria-disabled');}
            };
            readOverview(panel,context);
        };
        refresh.onclick=()=>{if(!refresh.hasAttribute('aria-disabled'))load(true);};
        period.onchange=()=>{
            const next=Number(period.value);
            if(periods.some(([n])=>n===next)){overviewDays=next;load();}
        };
        load();
    }
    async function readOverview(root,context) {
        const ticket=++overviewRequest, token=state.token, tenant=state.data.business.id, days=overviewDays;
        const valid=()=>root.isConnected&&state.tab==='overview'&&state.token===token&&state.data?.business.id===tenant&&ticket===overviewRequest;
        root.setAttribute('aria-busy','true');
        root.innerHTML='<div class="overview-placeholder" aria-hidden="true"><span></span><span></span><span></span><span></span></div>';
        try {
            // Reuse only the design check for this open summary, never figures,
            // artwork or credentials. Manual refresh always revalidates both.
            let designSaved=context.design;
            const branding=designSaved===undefined?api('/api/staff/wallet-design')
                .then(value=>{
                    designSaved=Number.isSafeInteger(value?.version)?value.version>0:null;
                    if(valid()&&designSaved!==null)context.remember(designSaved);
                })
                .catch(()=>{designSaved=null;}):null;
            const data=await api('/api/staff/customer-activity?days='+days,undefined,'GET',null,context.signal);
            if(!valid())return;
            if(data.days!=null&&data.days!==days)throw new Error('Período distinto');
            const caption=periodCaption(data);
            const s=data.summary,programs=state.data.programs;
            const summaries=programs.map(p=>({program:p,...window.LoyaltyPromotionSummary(p)}));
            const enabled=programs.filter(p=>p.config.active), noReward=summaries.filter(s=>s.program.config.active&&!s.activeRewards.length);
            const ended=summaries.filter(s=>s.status==='ENDED'),soon=summaries.filter(s=>s.endingSoon);
            const designHelp=()=>designSaved===undefined?'Comprobando el diseño…':designSaved===null?'No se pudo comprobar. Abre Mi tarjeta.':
                designSaved?'Diseño guardado para Apple y Google':'Elige el diseño de tu tarjeta.';
            const steps=[
                [state.data.branches.length>0,'Tus sucursales','Al menos una sucursal registrada','branches'],
                [enabled.length>0,'Una promoción','Al menos una promoción habilitada','programs'],
                [enabled.some(p=>state.data.rewards.some(r=>r.programId===p.id&&r.active)),'Un premio para volver','Un premio activo en una promoción habilitada','rewards'],
                [designSaved??null,'La identidad de tu tarjeta',designHelp(),'design'],
                [s.registeredCustomers>0,'Tu primer cliente','Al menos un registro con el QR del negocio','qr']
            ];
            const complete=steps.filter(x=>x[0]===true).length;
            const tasks=[];
            if(noReward.length)tasks.push({title:noReward.length+' promoción'+(noReward.length===1?' sin premio activo':'es sin premio activo'),body:'Define qué puede canjear el cliente con el saldo acumulado.',tab:'programs',filter:'NO_REWARD',tone:'attention'});
            if(ended.length)tasks.push({title:ended.length+' promoción'+(ended.length===1?' finalizada':'es finalizadas'),body:'Revisa las fechas antes de volver a ofrecerlas en caja.',tab:'programs',filter:'ENDED',tone:'attention'});
            if(soon.length)tasks.push({title:soon.length+' promoción'+(soon.length===1?' termina pronto':'es terminan pronto'),body:'Su fecha final llega en los próximos 7 días.',tab:'programs',tone:'attention'});
            if(s.readyCustomers>0)tasks.push({title:s.readyCustomers+' cliente'+(s.readyCustomers===1?' con saldo para un premio':'s con saldo para un premio'),body:'Consulta sus beneficios y verifica las condiciones al atenderlos.',segment:'READY',tone:'opportunity'});
            if(s.newCustomers>0)tasks.push({title:s.newCustomers+' registro'+(s.newCustomers===1?' sin primera compra':'s sin primera compra'),body:'Conoce quién ya tiene tarjeta y aún no registra una compra.',segment:'NEW',tone:'opportunity'});
            if(!tasks.length)tasks.push({title:'Tu siguiente paso está en caja',body:'Registra compras y canjes para que este resumen refleje la actividad del negocio.',tab:'sales',tone:'opportunity'});
            const metric=(label,value,help,type)=>`<div class="overview-metric"><div>${icon(type)}<span>${label}</span></div><strong>${esc(value)}</strong><small>${esc(help)}</small></div>`;
            const value=(amount,currency=false)=>!amountKnown(amount)?'Sin dato':currency?money(amount):amount;
            const average=amountKnown(s.periodSpentMinor)&&amountKnown(s.periodPurchases)&&s.periodPurchases>0?
                'Promedio · '+money(Math.round(s.periodSpentMinor/s.periodPurchases)):'Comprobantes del período';
            const discounts=amountKnown(s.periodDiscountMinor)?'Descuentos · '+money(s.periodDiscountMinor):'Después de descuentos';
            root.innerHTML=`<div class="overview-metrics">
                ${metric('Compras registradas',value(s.periodPurchases),average,'store')}
                ${metric('Total pagado',value(s.periodSpentMinor,true),discounts,'chart')}
                ${metric('Clientes que compraron',value(s.periodBuyers),'Personas distintas','people')}
                ${metric('Premios reclamados',value(s.periodClaimedRewards),'Canjes confirmados','gift')}</div>
                <div class="overview-command-grid">${root.closest('.workspace-main')?.querySelector('.wallet-desk')?'':`<section class="overview-hero"><span class="eyebrow">LA PRÓXIMA VISITA</span><h2>Todo empieza<br>con un regreso.</h2><p>Identifica al cliente, elige sus promociones y revisa lo que ganará antes de guardar.</p><button type="button" data-go="sales">Atender a un cliente ${icon('arrow')}</button><div class="overview-hero-foot"><span>${s.registeredCustomers} clientes registrados</span><span>${enabled.length} promociones habilitadas</span></div></section>`}<section class="panel overview-priorities"><div class="section-heading"><div><span class="eyebrow">SIGUIENTES PASOS</span><h2>Pendientes de Wallet</h2></div></div><p class="small">El catálogo y los clientes reflejan el estado actual en cualquier período.</p>${tasks.slice(0,5).map((t,i)=>`<button type="button" class="priority-task tone-${t.tone}" data-task="${i}"><span class="task-dot" aria-hidden="true">${t.tone==='attention'?'!':'↗'}</span><span><strong>${esc(t.title)}</strong><small>${esc(t.body)}</small></span><span aria-hidden="true">→</span></button>`).join('')}</section></div>
                <details class="panel setup-checklist"${complete<steps.length?' open':''}><summary><strong>${complete===steps.length?'Wallet configurada':'Configurar mi Wallet'}</strong> <span>${complete} de ${steps.length} pasos</span></summary>
                <progress max="${steps.length}" value="${complete}" aria-label="Pasos de configuración completados"></progress><div class="setup-steps">${steps.map(([done,title,help,tab],i)=>`<button type="button" class="setup-step ${done?'is-complete':''}" data-go="${tab}"><span class="setup-number" aria-hidden="true">${done?'✓':i+1}</span><strong>${esc(title)}</strong><small>${esc(help)}</small><span class="setup-action">${done===null?'Comprobar':done?'Revisar':'Completar'} →</span></button>`).join('')}</div></details>
                <div class="overview-columns"><section class="panel"><div class="section-heading"><h2>Clientes con compras recientes</h2><button type="button" class="text-button" data-go="customers">Ver clientes ${icon('arrow')}</button></div>${data.customers.filter(c=>c.lastPurchase).slice(0,5).map(c=>`<div class="recent-customer"><span class="customer-avatar" aria-hidden="true">${esc(c.name.slice(0,1).toUpperCase())}</span><div><button type="button" class="text-button" data-profile="${esc(c.id||'')}">${esc(c.name)}</button><small>Última compra: ${esc(date(c.lastPurchase))}</small></div><div><strong>${c.purchases} compra${c.purchases===1?'':'s'}</strong><small>${esc(money(c.spentMinor))} acumulados</small></div></div>`).join('')||'<div class="experience-empty"><strong>La primera compra abre el camino.</strong><p>Invita a tus clientes con el QR de registro.</p><button type="button" class="quiet" data-go="qr">Ver QR de registro</button></div>'}<p class="small">Los datos de cada cliente abarcan todo su historial.</p></section><section class="panel overview-opportunities"><h2>Una próxima visita</h2><button type="button" class="opportunity-link" data-client-segment="NEAR"><strong>${s.nearCustomers}</strong><p>A un sello de un premio →</p></button><button type="button" class="opportunity-link" data-client-segment="INACTIVE"><strong>${s.inactiveCustomers}</strong><p>Sin volver en 30 días →</p></button><button type="button" class="quiet" data-go="radar">Entender sus ritmos de regreso</button><p class="small">Los grupos pueden coincidir. No se envían mensajes ni se crean premios al consultar.</p></section></div><p class="small overview-footnote">${esc(caption)} · ${esc(data.timezone)}. Solo operaciones registradas en Wallet.</p>`;
            root.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));
            root.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>{const t=tasks[Number(b.dataset.task)];if(t.segment){window.openCustomerSegment(t.segment);return;}if(t.filter)window.loyaltyPromotionFilter=t.filter;go(t.tab);});
            root.querySelectorAll('[data-client-segment]').forEach(b=>b.onclick=()=>window.openCustomerSegment(b.dataset.clientSegment));
            root.querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>b.dataset.profile&&window.openCustomerWorkspace(b.dataset.profile,b));
            root.removeAttribute('aria-busy');
            context.ready(caption);
            if(designSaved===undefined){
                await branding;
                if(!valid())return;
                const list=root.querySelector('.setup-checklist'),step=list?.querySelector('[data-go="design"]');
                if(!step)return;
                step.querySelector('small').textContent=designHelp();
                step.querySelector('.setup-action').textContent=(designSaved===null?'Comprobar':designSaved?'Revisar':'Completar')+' →';
                if(designSaved){
                    step.classList.add('is-complete');
                    step.querySelector('.setup-number').textContent='✓';
                    list.querySelector('progress').value=complete+1;
                    list.querySelector('summary span').textContent=(complete+1)+' de '+steps.length+' pasos';
                    if(complete+1===steps.length)list.querySelector('summary strong').textContent='Wallet configurada';
                }
            }
        } catch(issue) {
            if(!valid())return;
            root.innerHTML=`<section class="panel experience-empty"><h2>No pudimos cargar el resumen</h2><p role="alert">${[401,403].includes(issue?.status)?'Comprueba el acceso de tu cuenta.':'La actividad no está disponible ahora. Puedes volver a consultarla en unos minutos.'}</p><button type="button" id="retryOverview">Volver a intentar</button><button type="button" class="quiet" id="counterWithoutOverview">Ir a caja</button></section>`;
            root.removeAttribute('aria-busy');
            context.ready('No se pudo consultar el período.');
            root.querySelector('#retryOverview').onclick=context.retry;root.querySelector('#counterWithoutOverview').onclick=()=>go('sales');
        }
    }

    const loginView = welcome;
    welcome = function () {
        document.body.classList.remove('staff-mode'); document.title = 'Lúmina Wallet · Acceso al negocio';
        loginView();
        app.classList.add('welcome-view');
        const intro = app.querySelector('.intro'); intro.innerHTML = '<div class="eyebrow">Lúmina Wallet · Fidelización</div><h1>Que una visita<br>sea el principio.</h1><p>Un lugar para recibir a tus clientes, premiar sus compras y conocer qué los hace volver.</p>';
        app.querySelector('#credential').setAttribute('placeholder', 'Tu credencial privada');
    };
    const oldExit = exit.onclick;
    exit.onclick = async event => { if (busy()) { notice('Espera a que termine la operación antes de salir.'); return; } return leaveDesign(async () => { window.stopComebackScanner?.(); document.body.classList.remove('staff-mode'); app.classList.remove('welcome-view'); await oldExit(event); }); };
    const enter = merchant;
    merchant = async function () { await enter(); app.classList.remove('welcome-view'); };
    if (!state.slug && location.pathname !== '/platform' && !state.token && !document.querySelector('meta[name="lumina-csrf"],#walletStaffAssets')) welcome();
})();

'use strict';
(()=>{
  let watcher;
  const walletContext=document.querySelector('[data-wallet-context]');
  // This script runs before the native workspace. Keep a way out even if a
  // later script stalls. A manual reload is offered only for the initial GET.
  const waiting=document.querySelector('#app > [data-wallet-wait]');
  if(waiting){
    const retry=waiting.querySelector('[data-wallet-reload]');
    const message=waiting.querySelector('[role=status]');
    const host=waiting.parentElement;
    let delayed=false;
    function refresh(){
      if(!waiting.isConnected)return;
      const offline=navigator.onLine===false;
      if(!delayed&&!offline&&waiting.hidden)return;
      waiting.hidden=false;
      message.textContent=offline?
        'Sin conexión. Puedes volver a intentarlo cuando tengas señal.':
        delayed?'La carga está tardando más de lo habitual. Puedes esperar o volver a intentarlo.':
        'Volvió la conexión. Puedes volver a intentarlo.';
    }
    retry.href=location.pathname+location.search;
    const timer=setTimeout(()=>{delayed=true;refresh();},7000);
    const done=new MutationObserver(()=>{
      if(waiting.isConnected)return;
      done.disconnect();clearTimeout(timer);
      window.removeEventListener('online',refresh);
      window.removeEventListener('offline',refresh);
    });
    done.observe(host,{childList:true});
    window.addEventListener('online',refresh);
    window.addEventListener('offline',refresh);
    refresh();
  }
  function prepare(track){
    const holder=track.parentElement;
    const controls=[],items=Array.from(track.children);
    if(!items.length)return;
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='module-expand';
    track.id||='module-options';
    toggle.setAttribute('aria-controls',track.id);
    const setExpanded=open=>{
      toggle.setAttribute('aria-expanded',String(open));
      toggle.setAttribute('aria-label',open?'Contraer secciones':'Ver todas las secciones');
      toggle.title=toggle.getAttribute('aria-label');
      toggle.textContent=open?'Cerrar':'Secciones';
      holder.classList.toggle('is-expanded',open);
    };
    setExpanded(false);
    holder.prepend(toggle);
    let columns=1;
    const scrollByPage=dir=>{
      const slot=(track.clientWidth+4)/columns;
      const target=Math.round(track.scrollLeft/slot)+dir*columns;
      track.scrollTo({left:target*slot,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    };
    for(const [dir,label] of [[-1,'Secciones anteriores'],[1,'Más secciones']]){
      const button=document.createElement('button');
      button.type='button';
      button.className='module-scroll';
      button.setAttribute('aria-label',label);
      button.addEventListener('click',()=>scrollByPage(dir));
      if(dir<0)toggle.after(button);else holder.append(button);
      controls.push(button);
    }
    const expanded=()=>holder.classList.contains('is-expanded');
    const edges=()=>{
      const end=track.scrollWidth-track.clientWidth;
      controls[0].disabled=track.scrollLeft<2;
      controls[1].disabled=track.scrollLeft>end-2;
    };
    // Keep each page on complete items. Only the original links and Wallet buttons can navigate.
    function reveal(item){
      if(!item||expanded()||!holder.classList.contains('can-scroll'))return;
      const index=items.indexOf(item);
      if(index<0)return;
      const slot=(track.clientWidth+4)/columns;
      const first=Math.round(track.scrollLeft/slot);
      if(index<first||index>=first+columns)track.scrollLeft=slot*Math.floor(index/columns)*columns;
      edges();
    }
    function layout(){
      if(expanded())return;
      holder.classList.remove('can-scroll');
      const widths=items.map(item=>item.getBoundingClientRect().width);
      const required=widths.reduce((total,n)=>total+n,0)+4*(items.length-1);
      if(items.length>1&&required>track.clientWidth+.5){
        holder.classList.add('can-scroll');
        const widest=Math.max(...widths);
        columns=Math.max(1,Math.floor((track.clientWidth+4)/(widest+4)));
        track.style.setProperty('--tab-count',String(columns));
        reveal(track.contains(document.activeElement)?document.activeElement:track.querySelector('[aria-current=page]'));
      }
      edges();
    }
    function collapse(){
      toggle.focus({preventScroll:true});
      setExpanded(false);
      layout();
      const target=holder.classList.contains('can-scroll')?toggle:track.querySelector('[aria-current=page]');
      if(document.activeElement!==target)target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    toggle.addEventListener('click',()=>{
      if(expanded())return collapse();
      setExpanded(true);
      track.scrollLeft=0;
    });
    holder.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&expanded()){
        event.preventDefault();event.stopPropagation();collapse();
      }
    });
    track.addEventListener('scroll',edges,{passive:true});
    track.addEventListener('focusin',event=>reveal(event.target));
    track.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||event.altKey||event.metaKey||event.ctrlKey)return;
      const choices=[...track.querySelectorAll('a[href],button:not([disabled])')];
      const i=choices.indexOf(event.target.closest('button,a'));
      if(i===-1)return;
      event.preventDefault();
      const to=event.key==='Home'?0:event.key==='End'?choices.length-1:i+(event.key==='ArrowRight'?1:-1);
      choices[(to+choices.length)%choices.length].focus();
    });
    watcher?.disconnect?.();
    // The current section must be in view before the first navigation can
    // complete. A resize notification may arrive after load on a busy phone.
    layout();
    if(typeof ResizeObserver!=='undefined'){
      let width=holder.clientWidth;
      watcher=new ResizeObserver(()=>{
        if(holder.clientWidth!==width){width=holder.clientWidth;layout();}
      });
      watcher.observe(holder);
    }
  }
  // Move the authorized controls themselves, keeping Wallet's original listeners and save guards.
  window.luminaWalletTabs=(root,section)=>{
    const sidebar=root.querySelector('.workspace-sidebar'),nav=sidebar?.querySelector('.workspace-nav');
    if(!nav)return;
    const holder=document.createElement('div');
    holder.className='module-tabs';
    nav.setAttribute('aria-label','Secciones de Wallet');
    nav.classList.add('module-track');
    nav.replaceChildren(...nav.querySelectorAll('button[data-tab],a[href]'));
    holder.append(nav);
    sidebar.replaceWith(holder);
    if(walletContext){
      const heading=root.querySelector('.workspace-heading');
      if(heading)heading.after(walletContext);
      else holder.after(walletContext);
    }
    root.querySelector('.workspace-topline')?.remove();
    prepare(nav);
    // Reset scroll after mounting and sizing the real controls. Scrolling
    // during the swap would lay out a temporary menu and the whole form.
    window.scrollTo(0,0);
    if(location.pathname==='/wallet'||location.pathname==='/wallet/management'){
      const url=new URL(location.href);
      const initial=document.querySelector('meta[name=lumina-wallet-section]')?.content;
      if((url.searchParams.get('section')||initial)!==section){
        url.searchParams.set('section',section);
        history.replaceState(history.state,'',url);
      }
    }
  };
  const content=document.querySelector('.module-content .module-track');
  if(content)prepare(content);
})();

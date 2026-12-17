'use strict';
(()=>{
  let watcher;
  const walletContext=document.querySelector('[data-wallet-context]');
  function prepare(track){
    const holder=track.parentElement;
    const controls=[];
    const scrollByPage=dir=>track.scrollBy({left:dir*Math.max(120,track.clientWidth*.75),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    for(const [dir,label] of [[-1,'Secciones anteriores'],[1,'Más secciones']]){
      const button=document.createElement('button');
      button.type='button';
      button.className='module-scroll';
      button.setAttribute('aria-label',label);
      button.addEventListener('click',()=>scrollByPage(dir));
      if(dir<0)holder.prepend(button);else holder.append(button);
      controls.push(button);
    }
    const edges=()=>{
      const end=track.scrollWidth-track.clientWidth;
      controls[0].disabled=track.scrollLeft<2;
      controls[1].disabled=track.scrollLeft>end-2;
      track.classList.toggle('more-left',!controls[0].disabled);
      track.classList.toggle('more-right',!controls[1].disabled);
    };
    const layout=()=>{
      const required=[...track.children].reduce((sum,item)=>sum+item.getBoundingClientRect().width,0)
        +Math.max(0,track.children.length-1)*(parseFloat(getComputedStyle(track).columnGap)||0);
      holder.classList.toggle('can-scroll',required>holder.clientWidth-14);
      const active=track.querySelector('[aria-current=page]');
      if(active){
        const box=active.getBoundingClientRect(),area=track.getBoundingClientRect();
        if(box.right>area.right-4||box.left<area.left+4)track.scrollLeft+=box.left-area.left+(box.width-area.width)/2;
      }
      edges();
    };
    track.addEventListener('scroll',edges,{passive:true});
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
    if(typeof ResizeObserver!=='undefined'){
      watcher=new ResizeObserver(layout);
      watcher.observe(holder);
    }
    layout();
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

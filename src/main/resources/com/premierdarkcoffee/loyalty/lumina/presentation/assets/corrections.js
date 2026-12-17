(() => {
  'use strict';
  const root = document.querySelector('[data-rc-board]');
  const focus = root?.querySelector('.rc-focus');
  if (!focus) return;
  const index = root.querySelector('#rc-index');
  const rows = [...index.querySelectorAll('[data-rc-row]')];
  const arrows = [...root.querySelectorAll('[data-rc-move]')];
  const pos = focus.querySelector('[data-rc-position]');
  const list = focus.querySelector('.rc-all');
  const panels = new Map([...root.querySelectorAll('[data-rc-template]')].map(t => [t.dataset.rcTemplate, t.content]));
  let card = focus.querySelector('[data-rc-id]');
  const first = card.dataset.rcId;
  panels.set(first,card.cloneNode(true));
  let selected = rows.findIndex(row=>row.dataset.rcRow===first);
  const [start,total] = pos.textContent.split(' de ').map(Number);
  const offset = start - selected;
  const narrow = window.matchMedia('(max-width:760px)');
  const pause = () => card.querySelectorAll('video').forEach(video=>video.pause());
  function preview() {
    const frames = [...card.querySelectorAll('.rc-frame')];
    const switches = [...card.querySelectorAll('[data-rc-side]')];
    const error = card.querySelector('.rc-unavailable');
    function mount(side) {
      const frame = frames[side], template = frame.querySelector('template');
      if (template) template.replaceWith(template.content.cloneNode(true));
      const media = frame.querySelector('video,img');
      const failed = () => { if (!frame.hidden) error.hidden = false; };
      media.onerror = failed;
      if (media.tagName==='VIDEO') {
        const jump = () => {
          if(media.dataset.moment!=='' && Number.isFinite(media.duration))media.currentTime=Math.min(Number(media.dataset.moment),media.duration);
        };
        if(media.error) failed();
        else if(media.readyState) jump();
        else media.onloadedmetadata=jump;
      } else if(media.complete&&!media.naturalWidth) failed();
    }
    switches.forEach((button,i)=>{
      button.hidden=false;
      if(!frames[i].hidden)mount(i);
      button.addEventListener('click',()=>{
        pause();
        error.hidden=true;
        frames.forEach((f,j)=>{
          f.hidden=i!==j;
          switches[j].setAttribute('aria-pressed',String(i===j));
        });
        mount(i);
      });
    });
  }
  function update() {
    rows.forEach((row,i)=>{
      if (i===selected) row.setAttribute('aria-current','true');
      else row.removeAttribute('aria-current');
    });
    const current = rows[selected];
    const y = current.offsetTop;
    if(y<index.scrollTop || y+current.offsetHeight>index.scrollTop+index.clientHeight)index.scrollTop=y;
    pos.textContent=(selected+offset)+' de '+total;
    arrows.forEach(b=>{
      b.hidden=false;
      b.disabled=!rows[selected+Number(b.dataset.rcMove)];
    });
  }
  function choose(i, restore=false) {
    if(!rows[i])return;
    pause();
    if(i!==selected){
      const replacement=panels.get(rows[i].dataset.rcRow).cloneNode(true);
      card.replaceWith(replacement);
      card=focus.querySelector('[data-rc-id]');
      selected=i;
      preview();
    }
    const fromList = narrow.matches && !root.hasAttribute('data-detail');
    root.dataset.detail='';
    update();
    const url=new URL(rows[i].href);
    if(!narrow.matches)url.hash='';
    if (!restore) {
      if (fromList) history.pushState({...history.state,rcFromList:true},'',url);
      else history.replaceState(history.state,'',url);
    }
    if(narrow.matches){focus.focus({preventScroll:true});root.scrollIntoView({block:'start'});}
  }
  function plain(event) {
    return event.button===0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
  }
  rows.forEach((row,i)=>{
    row.addEventListener('click',event=>{
      if(!plain(event))return;
      event.preventDefault();
      choose(i);
    });
    row.addEventListener('keydown',event=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
      event.preventDefault();
      const next={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:rows.length-1}[event.key];
      if(rows[next]){rows[next].focus();if(!narrow.matches)choose(next);}
    });
  });
  arrows.forEach(b=>b.addEventListener('click',()=>choose(selected+Number(b.dataset.rcMove))));
  function showList() {
    pause();
    delete root.dataset.detail;
    rows[selected].focus({preventScroll:true});
    rows[selected].scrollIntoView({block:'center'});
  }
  list.addEventListener('click',event=>{
    if(!plain(event))return;
    event.preventDefault();
    if (history.state?.rcFromList) return history.back();
    history.replaceState(history.state,'',list.href);
    showList();
  });
  window.addEventListener('popstate',()=>{
    const id = new URLSearchParams(location.search).get('item');
    const i = rows.findIndex(row=>row.dataset.rcRow===id);
    if(i<0)showList();
    else choose(i,true);
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  window.addEventListener('pagehide',pause);
  preview();
  update();
})();

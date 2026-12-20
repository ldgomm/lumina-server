// Progressive enhancement. Values, validation and submission stay on the original field.
const nativeGlass=CSS.supports('appearance:base-select')&&CSS.supports('selector(::picker(select))');
const contrast=matchMedia('(forced-colors:active)');
const modal=typeof document.createElement('dialog').showModal==='function';
const clean=text=>text.replace(/\s+/g,' ').trim();
const normalize=text=>clean(text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es'));
let panel;

export function available(field) {
  return modal&&!contrast.matches&&field.isConnected&&!field.matches(':disabled,[readonly],[aria-disabled=true]')&&
    !field.closest('[inert],[hidden],.appearance-control,[data-native-picker]')&&field.getClientRects().length>0&&
    getComputedStyle(document.documentElement).getPropertyValue('--glass-pickers').trim()==='ready';
}

export function part(tag,cls,text) {
  const item=document.createElement(tag);
  item.className='gp-'+cls;
  if (text!==undefined) item.textContent=text;
  if (tag==='button') item.type='button';
  return item;
}

function fieldTitle(field) {
  const direct=field.getAttribute('aria-label');
  const linked=field.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>document.getElementById(id)?.textContent).join(' ');
  if (linked||direct) return clean(linked||direct);
  const label=field.labels?.[0]?.cloneNode(true);
  if (!label) return '';
  label.querySelectorAll('input,select,button,svg,small,[hidden],[aria-hidden=true],.gp-field').forEach(node=>node.remove());
  return clean(label.textContent);
}

export function notify(field) {
  for (const name of ['input','change']) field.dispatchEvent(new Event(name,{bubbles:true}));
}

// The visual viewport can shrink when a phone keyboard appears. Never hide the
// active row or the close button behind it. Only listen while the panel is open.
function anchor(box,field,signal) {
  const view=window.visualViewport;
  function align() {
    if (!box.open) return;
    const width=view?.width||innerWidth,height=view?.height||innerHeight;
    const x=view?.offsetLeft||0,y=view?.offsetTop||0;
    const mobile=width<=580;
    const gap=mobile?8:12;
    box.style.setProperty('--gp-w',Math.floor(width-gap*2)+'px');
    box.style.setProperty('--gp-h',Math.floor(height-gap*2)+'px');
    const rect=field.getBoundingClientRect();
    const w=box.offsetWidth,h=box.offsetHeight;
    const fit=(v,length)=>Math.max(gap,Math.min(v,length-gap));
    const above=rect.bottom+gap+h>y+height-gap&&rect.top>=y+gap*2+h;
    const left=mobile?(width-w)/2:fit(rect.left+(rect.width-w)/2-x,width-w);
    const top=mobile?height-h-gap:fit((above?rect.top-gap-h:rect.bottom+gap)-y,height-h);
    box.style.setProperty('--gp-x',Math.round(x+left)+'px');
    box.style.setProperty('--gp-y',Math.round(y+Math.max(gap,top))+'px');
  }
  window.addEventListener('resize',align,{signal});
  if (view) for (const type of ['resize','scroll']) view.addEventListener(type,align,{signal});
  if (window.ResizeObserver) {
    const observer=new ResizeObserver(align);
    observer.observe(box);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  }
  align();
}

export function show(field,kind,fallback,render) {
  // A native close event is queued for the next frame. Keyboard users can
  // legitimately reopen a control before then.
  if (panel?.open||!available(field)) return false;
  const controller=new AbortController(),{signal}=controller;
  const box=part('dialog','panel'),head=part('div','head'),title=part('h2','title',fieldTitle(field)||fallback);
  box.id='gp-dialog';
  box.dataset.kind=kind;
  title.id='gp-title';
  box.setAttribute('aria-labelledby',title.id);
  const exit=part('button','close');
  exit.setAttribute('aria-label','Cerrar sin cambiar');
  head.append(title,exit);
  box.append(head);
  const hide=()=>{
    if (box.open) box.close();
    reset();
  };
  const reset=()=>{
    if (signal.aborted) return;
    controller.abort();
    box.remove();
    if (panel===box) panel=null;
  };
  const accept=apply=>{
    if (!box.open) return;
    const valid=available(field);
    hide();
    if (valid) apply();
  };
  let outside=false;
  function backdrop(e) {
    if(e.target!==box) return false;
    const r=box.getBoundingClientRect();
    return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;
  }
  box.addEventListener('pointerdown',e=>{outside=backdrop(e);});
  box.addEventListener('click',e=>{if(outside&&backdrop(e))hide();outside=false;});
  box.addEventListener('close',reset,{once:true});
  box.addEventListener('keydown',event=>{
    if (event.key!=='Escape'||event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    hide();
  });
  exit.addEventListener('click',hide);
  field.form?.addEventListener('reset',hide,{signal});
  window.addEventListener('pagehide',hide,{signal});
  contrast.addEventListener('change',hide,{signal});
  const start=render({box,accept,hide,signal});
  field.focus({preventScroll:true});
  document.body.append(box);
  panel=box;
  try {
    box.showModal();
    anchor(box,field,signal);
    start?.();
  } catch (error) {
    hide();
    return false;
  }
  return true;
}

function choices(select) {
  return select instanceof HTMLSelectElement&&!select.multiple&&select.size<=1&&select.length>0&&
    (select.length>=8||!nativeGlass||select.hasAttribute('size'))&&available(select);
}

function options(select) {
  return show(select,'options','Selecciona una opción',({box,accept})=>{
    const initial=select.selectedIndex;
    const search=select.length>=8?part('input','search'):null;
    const list=part('div','list'),status=part('div','status');
    list.id='gp-list';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-labelledby','gp-title');
    status.setAttribute('role','status');
    if (search) {
      search.type='search';
      search.inputMode='search';
      search.autocomplete='off';
      search.spellcheck=false;
      search.placeholder='Buscar una opción';
      search.setAttribute('aria-label',search.placeholder);
      search.setAttribute('role','combobox');
      search.setAttribute('aria-autocomplete','list');
      search.setAttribute('aria-expanded','true');
      search.setAttribute('aria-controls',list.id);
      box.append(search);
    }
    list.tabIndex=0;
    const empty=part('div','empty','No encontramos esa opción. Prueba con otro nombre.');
    empty.setAttribute('aria-hidden','true');
    empty.hidden=true;
    list.append(empty);
    box.append(list,status);
    const rows=[],groups=new Map();
    for(const option of select.options) {
      if (option.closest('option[hidden],optgroup[hidden]')) continue;
      const group=option.parentElement.closest('optgroup');
      if (group&&!groups.has(group)) {
        const section=part('div','group');
        section.setAttribute('role','group');
        section.setAttribute('aria-label',group.label);
        const label=part('div','group-label',group.label);
        label.setAttribute('aria-hidden','true');
        section.append(label);
        groups.set(group,section);
        list.append(section);
      }
      const node=part('div','item',option.label);
      node.id='gp-option-'+option.index;
      node.setAttribute('role','option');
      node.setAttribute('aria-selected',String(option.selected));
      const disabled=option.matches(':disabled');
      if (disabled) node.setAttribute('aria-disabled','true');
      const row={option,node,disabled,group,label:option.label,value:option.value,
        text:normalize((group?.label||'')+' '+option.label)};
      rows.push(row);
      node.addEventListener('click',()=>pick(row));
      (groups.get(group)||list).append(node);
    }
    let current,results=[];
    function focus(row,scroll=true) {
      current?.node.classList.remove('gp-current');
      current=row;
      current?.node.classList.add('gp-current');
      for (const el of [list,search]) {
        if (!el) continue;
        if (row) el.setAttribute('aria-activedescendant',row.node.id);
        else el.removeAttribute('aria-activedescendant');
      }
      if (row&&scroll) row.node.scrollIntoView({block:'nearest',behavior:'instant'});
    }
    function filter() {
      const query=normalize(search?.value||'').split(/\s+/);
      const visible=new Set();
      let count=0;
      results=rows.filter(row=>{
        row.node.hidden=!query.every(word=>row.text.includes(word));
        if (!row.node.hidden) { visible.add(row.group); count++; }
        return !row.node.hidden&&!row.disabled;
      });
      for(const [key,group] of groups) group.hidden=!visible.has(key);
      empty.hidden=count!==0;
      status.textContent=count===0?'Sin coincidencias':count===1?'1 opción':count+' opciones';
      focus(results.find(row=>row.option.selected)||results[0]);
    }
    function pick(row) {
      if (!row||row.disabled||row.node.hidden) return;
      accept(()=>{
        const {option}=row;
        if (option.closest('select')!==select||option.matches(':disabled')||option.closest('[hidden]')||
            option.label!==row.label||option.value!==row.value||select.selectedIndex!==initial||option.selected) return;
        select.selectedIndex=option.index;
        notify(select);
      });
    }
    let typed='',stamp=0;
    box.addEventListener('keydown',event=>{
      if (event.isComposing||event.altKey||event.metaKey||![list,search].includes(event.target)) return;
      const i=results.indexOf(current),last=results.length-1;
      const key=event.key;
      if(key==='Enter'||(key===' '&&event.target===list)) {
        event.preventDefault();
        pick(current);
        return;
      }
      if (event.target===search&&!event.ctrlKey&&['Home','End'].includes(key)) return;
      const next={ArrowUp:i-1,ArrowDown:i+1,Home:0,End:last,PageUp:i-6,PageDown:i+6};
      if (Object.hasOwn(next,key)) {
        event.preventDefault();
        focus(results[Math.max(0,Math.min(next[key],last))]);
      } else if (event.target===list&&!event.ctrlKey&&key.length===1) {
        event.preventDefault();
        if (search) {
          search.focus();
          search.value+=key;
          filter();
        } else {
          const now=performance.now();
          typed=(now-stamp>650?'':typed)+normalize(key);
          stamp=now;
          const match=results.find(row=>normalize(row.label).startsWith(typed));
          if (match) focus(match);
        }
      }
    });
    search?.addEventListener('input',filter);
    const first=search&&matchMedia('(min-width:581px)').matches?search:list;
    first.autofocus=true;
    return ()=>{filter();first.focus({preventScroll:true});};
  });
}

// Delegate so new fields work in a running workspace without observing the document.
document.addEventListener('mousedown',event=>{
  if(event.button===0&&choices(event.target)) event.preventDefault();
},true);
document.addEventListener('click',event=>{
  if(!event.defaultPrevented&&choices(event.target)&&options(event.target)) event.preventDefault();
},true);
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey) return;
  if((['F4',' ','Enter'].includes(event.key)||(event.altKey&&event.key==='ArrowDown'))&&
      choices(event.target)&&options(event.target)) event.preventDefault();
},true);

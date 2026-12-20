import {available,notify,part,show} from './glass-pickers.mjs';

// Treat the submitted date as a civil day, never a midnight in the device's zone.
const pad=n=>String(n).padStart(2,'0');
const two=(year,month)=>String(year).padStart(4,'0')+'-'+pad(month+1);
const dayKey=d=>d.getUTCFullYear()>9999?'9999-12-31':d.getUTCFullYear()<1?'0001-01-01':
  two(d.getUTCFullYear(),d.getUTCMonth())+'-'+pad(d.getUTCDate());
function day(year,month,date=1) {
  const result=new Date(0);
  result.setUTCFullYear(year,month,date);
  return result;
}
function parse(value) {
  const [year,month=1,n=1]=value.split('-').map(Number);
  return day(year,month-1,n);
}
function localNow() {
  const fmt=new Intl.DateTimeFormat('es-EC',{timeZone:'America/Guayaquil',hourCycle:'h23',
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const t=Object.fromEntries(fmt.formatToParts(new Date()).map(({type,value})=>[type,value]));
  return {date:t.year+'-'+t.month+'-'+t.day,time:t.hour+':'+t.minute};
}
const months=Array.from({length:12},(_,i)=>new Intl.DateTimeFormat('es-EC',{timeZone:'UTC',month:'long'}).format(day(2000,i)));
const cap=text=>text[0].toLocaleUpperCase('es')+text.slice(1);
const weekday=new Intl.DateTimeFormat('es-EC',{weekday:'long',timeZone:'UTC'});
const fullDate=new Intl.DateTimeFormat('es-EC',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
function describe(value,monthOnly=false,long=false) {
  const d=parse(value);
  const month=months[d.getUTCMonth()],year=d.getUTCFullYear();
  if(monthOnly) return cap(month)+' '+year;
  return (long?cap(weekday.format(d))+', ':'')+d.getUTCDate()+' '+month.slice(0,3)+' '+year;
}
function action(cls,label,run) {
  const button=part('button',cls,label);
  button.addEventListener('click',run);
  return button;
}
function accepts(field,value) {
  const probe=field.cloneNode(false);
  probe.removeAttribute('form');
  probe.disabled=false;
  probe.value=value;
  return probe.value===value&&probe.validity.valid;
}

// One roving focus target for the dates, months or years. The selection stays a
// draft until Apply. A month change alone never commits a different day.
function calendar(root,{monthOnly,initial,today,min,max,allowed,pick}) {
  const unit=monthOnly?'months':'days';
  const between=(v,lo,hi)=>v<lo?lo:v>hi?hi:v;
  const lower=min||(monthOnly?'0001-01':'0001-01-01');
  const upper=max||(monthOnly?'9999-12':'9999-12-31');
  let cursor=parse(between(initial||today,lower,upper)),selection=initial,view=unit;
  const toolbar=part('div','bar'),days=part('div','week'),grid=part('div','grid');
  const back=action('prev','',()=>advance(-1)),next=action('next','',()=>advance(1));
  const heading=action('heading','',()=>{
    view=view==='years'?unit:view==='days'?'months':'years';
    paint(true);
  });
  heading.setAttribute('aria-live','polite');
  toolbar.append(back,heading,next);
  grid.setAttribute('role','group');
  days.setAttribute('aria-hidden','true');
  for (const text of ['Lu','Ma','Mi','Ju','Vi','Sá','Do']) days.append(part('span','weekday',text));
  root.append(toolbar,days,grid);

  function move(year,month,n) {
    const dest=day(year,month,Math.min(n,day(year,month+1,0).getUTCDate()));
    cursor=parse(between(dayKey(dest).slice(0,monthOnly?7:10),lower,upper));
  }
  function advance(direction,yearStep=false,focus=false) {
    const step=view==='years'?144:view==='months'||yearStep?12:1;
    move(cursor.getUTCFullYear(),cursor.getUTCMonth()+direction*step,cursor.getUTCDate());
    paint(focus);
  }
  function select(value) {
    if (view===unit) {
      if (!allowed(value)) return;
      cursor=parse(value);
      selection=value;
      pick(value);
    } else {
      const d=parse(value);
      move(d.getUTCFullYear(),view==='years'?cursor.getUTCMonth():d.getUTCMonth(),cursor.getUTCDate());
      view=view==='years'?'months':'days';
    }
    paint(true);
  }
  function paint(focus=false) {
    const y=cursor.getUTCFullYear(),m=cursor.getUTCMonth(),start=y-(y-1)%12;
    const which=view==='days'?'Mes':view==='months'?'Año':'Grupo de años';
    const first=view==='days'?two(y,m):view==='months'?String(y).padStart(4,'0'):String(start).padStart(4,'0');
    const last=view==='years'?String(Math.min(start+11,9999)).padStart(4,'0'):first;
    heading.textContent=view==='days'?cap(months[m])+' '+y:view==='months'?String(y):start+' – '+Number(last);
    heading.title=view==='days'?'Elegir mes':view==='months'?'Elegir año':'Volver';
    back.setAttribute('aria-label',which+' anterior');
    next.setAttribute('aria-label',which+' siguiente');
    back.disabled=first<=lower.slice(0,first.length);
    next.disabled=last>=upper.slice(0,last.length);
    grid.setAttribute('aria-label',heading.textContent);
    grid.dataset.view=view;
    days.hidden=view!=='days';
    const tiles=document.createDocumentFragment();
    const currentKey=dayKey(cursor);
    const tile=(key,text,title)=>{
      const cell=action('tile',text,()=>select(key));
      cell.dataset.key=key;
      cell.setAttribute('aria-label',title);
      cell.setAttribute('aria-pressed',String(selection.startsWith(key)));
      if (today.startsWith(key)) cell.setAttribute('aria-current','date');
      const valid=view===unit?allowed(key):key>=lower.slice(0,key.length)&&key<=upper.slice(0,key.length);
      cell.disabled=!valid;
      cell.tabIndex=currentKey.startsWith(key)&&valid?0:-1;
      tiles.append(cell);
    };
    if(view==='days') {
      const blanks=(day(y,m).getUTCDay()+6)%7;
      for (let i=0;i<blanks;i++) tiles.append(part('span','gap'));
      const count=day(y,m+1,0).getUTCDate();
      for (let n=1;n<=count;n++) {
        const value=day(y,m,n);
        tile(dayKey(value),String(n),fullDate.format(value));
      }
      // Avoid moving the actions when the browsed month has a sixth week.
      while (tiles.childElementCount<42) tiles.append(part('span','gap'));
    } else if(view==='months') {
      months.forEach((month,i)=>tile(two(y,i),cap(month.slice(0,3)),cap(month)+' '+y));
    } else {
      for (let i=start;i<=Number(last);i++) tile(String(i).padStart(4,'0'),String(i),String(i));
    }
    grid.replaceChildren(tiles);
    const target=grid.querySelector('[tabindex="0"]')||grid.querySelector('button:enabled');
    if (target) target.tabIndex=0;
    if (focus) (target||heading).focus({preventScroll:true});
  }
  grid.addEventListener('keydown',event=>{
    if(event.altKey||event.metaKey||event.isComposing) return;
    const key=event.key,cols=view==='days'?7:3;
    const item=event.target.closest('[data-key]');
    if (!item) return;
    if(key==='PageUp'||key==='PageDown') {
      event.preventDefault();
      advance(key==='PageUp'?-1:1,event.shiftKey,true);
      return;
    }
    const offset=Array.from(grid.children).indexOf(item)%cols;
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-cols,ArrowDown:cols,Home:-offset,End:cols-1-offset};
    if(!Object.hasOwn(delta,key)) return;
    event.preventDefault();
    const current=parse(item.dataset.key),y=current.getUTCFullYear(),m=current.getUTCMonth();
    if (view==='days') {
      const next=day(y,m,current.getUTCDate()+delta[key]);
      let keyDate=dayKey(next);
      if (keyDate>=lower&&keyDate<=upper&&!allowed(keyDate)&&delta[key]) {
        // Skip unavailable dates for stepped inputs without trapping the focus.
        const direction=Math.sign(delta[key]);
        for(let i=0;i<31&&!allowed(keyDate);i++) {
          next.setUTCDate(next.getUTCDate()+direction);
          keyDate=dayKey(next);
          if(keyDate<lower||keyDate>upper) return;
        }
        if (!allowed(keyDate)) return;
      }
      cursor=parse(between(keyDate,lower,upper));
    } else move(y,m+delta[key]*(view==='months'?1:12),1);
    paint(true);
  });
  paint();
  return {
    jump(value) {
      selection=value;
      if(value) cursor=parse(value);
      view=unit;
      paint(true);
    },
    focus() {
      (grid.querySelector('[tabindex="0"]')||heading).focus({preventScroll:true});
    }
  };
}

function openCalendar(field) {
  const type=field.type,monthOnly=type==='month',original=field.value;
  const today=localNow().date.slice(0,monthOnly?7:10);
  return show(field,'calendar',monthOnly?'Elegir mes':'Elegir fecha',({box,accept})=>{
    let value=original;
    const summary=part('div','selection'),main=part('div','calendar'),footer=part('div','foot');
    summary.setAttribute('role','status');
    box.append(summary,main,footer);
    const apply=action('apply','Aplicar',()=>{
      if (!accepts(field,value)) return;
      accept(()=>{
        if (field.type!==type||field.value!==original||value===original||!accepts(field,value)) return;
        field.value=value;
        notify(field);
      });
    });
    const allowed=key=>accepts(field,key);
    const choose=key=>{
      value=key;
      summary.textContent=key?describe(key,monthOnly,true):monthOnly?'Sin mes seleccionado':'Sin fecha seleccionada';
      apply.disabled=!allowed(value)||!original&&!value;
    };
    const calendarView=calendar(main,{initial:value,today,monthOnly,min:field.min,max:field.max,allowed,pick:choose});
    const shortcut=action('now',monthOnly?'Este mes':'Hoy',()=>{choose(today);calendarView.jump(today);});
    shortcut.disabled=!allowed(today);
    footer.append(shortcut);
    if (!field.required) footer.append(action('clear','Limpiar',()=>{choose('');calendarView.jump('');}));
    footer.append(apply);
    choose(value);
    return calendarView.focus;
  });
}

const selector='input[type=date],input[type=month]';
const displays=new WeakMap();
function refresh(root) {
  for (const input of root.querySelectorAll(selector)) displays.get(input)?.();
}
function enhance(field) {
  if (!['date','month'].includes(field.type)||field.closest('.gp-field,[data-native-picker]')||field.readOnly) return;
  const wrap=part('span','field'),face=part('span','face'),value=part('span','value');
  wrap.dataset.type=field.type;
  const glyph=part('span','glyph');
  face.setAttribute('aria-hidden','true');
  face.append(value,glyph);
  field.before(wrap);
  wrap.append(field,face);
  field.setAttribute('aria-keyshortcuts','Alt+ArrowDown F4');
  function update() {
    const key=field.value;
    face.classList.toggle('gp-blank',!key);
    value.textContent=key?describe(key,field.type==='month'):field.validity.badInput?'Completa la fecha':
      field.type==='month'?'Elegir mes':'Elegir fecha';
  }
  function open(event) {
    if (!event.defaultPrevented&&available(field)) {
      update();
      wrap.classList.add('gp-formatted');
      if(openCalendar(field)) event.preventDefault();
    }
  }
  field.addEventListener('mousedown',event=>{
    if (event.button===0&&available(field)) event.preventDefault();
  });
  field.addEventListener('click',open);
  field.addEventListener('keydown',event=>{
    if (event.ctrlKey||event.metaKey||event.isComposing) return;
    if ((event.altKey&&event.key==='ArrowDown')||event.key==='F4'||event.key===' ') open(event);
    else wrap.classList.remove('gp-formatted');
  });
  field.addEventListener('input',update);
  field.addEventListener('change',update);
  field.addEventListener('blur',update);
  displays.set(field,update);
  update();
}

if (typeof document.createElement('dialog').showModal==='function'&&CSS.supports('selector(:has(*))')&&
    getComputedStyle(document.documentElement).getPropertyValue('--date-tools').trim()==='ready') {
  document.querySelectorAll(selector).forEach(enhance);
  document.addEventListener('reset',event=>queueMicrotask(()=>refresh(event.target)));
  window.addEventListener('pageshow',()=>refresh(document));
}

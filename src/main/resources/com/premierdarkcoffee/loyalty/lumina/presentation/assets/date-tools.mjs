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
function localNow(field) {
  const timeZone=field.dataset.calendarZone||'America/Guayaquil';
  const fmt=new Intl.DateTimeFormat('es-EC',{timeZone,hourCycle:'h23',
    day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const t=Object.fromEntries(fmt.formatToParts(new Date()).map(({type,value})=>[type,value]));
  return {date:t.year+'-'+t.month+'-'+t.day,time:t.hour+':'+t.minute+(field.step==='1'?':'+t.second:'')};
}
// Short field labels never need to construct a calendar or a formatter.
const months='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const weekdays='domingo lunes martes miércoles jueves viernes sábado'.split(' ');
const cap=text=>text[0].toLocaleUpperCase('es')+text.slice(1);
let fullDate;
function describe(value,monthOnly=false,long=false) {
  const d=parse(value);
  const month=months[d.getUTCMonth()],year=d.getUTCFullYear();
  if(monthOnly) return cap(month)+' '+year;
  return (long?cap(weekdays[d.getUTCDay()])+', ':'')+d.getUTCDate()+' '+month.slice(0,3)+' '+year;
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
      fullDate??=new Intl.DateTimeFormat('es-EC',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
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

function timeEditor(root,initial,change,seconds) {
  const pair=part('div','digits'),shortcuts=part('div','quarters'),warning=part('div','time-hint');
  const keys=['Hora','Minutos'],units=['una hora','un minuto','un segundo'];
  if(seconds){keys.push('Segundos');pair.classList.add('gp-precise');}
  const parts=keys.map((title,index)=>{
    const col=part('div','digit'),label=part('label','unit',title),number=part('input','number');
    const max=index?59:23;
    label.htmlFor=number.id='gp-digit-'+index;
    number.type='text';
    number.pattern='[0-9]{1,2}';
    number.inputMode='numeric';
    number.maxLength=2;
    number.autocomplete='off';
    number.placeholder=index?'00':'--';
    number.setAttribute('role','spinbutton');
    number.setAttribute('aria-valuemin','0');
    number.setAttribute('aria-valuemax',String(max));
    const step=by=>{
      const start=number.value?Number(number.value):(by>0?-1:0);
      number.value=pad((start+by+max+1)%(max+1));
      update();
    };
    const more=action('plus','',()=>step(1)),less=action('minus','',()=>step(-1));
    more.setAttribute('aria-label','Subir '+units[index]);
    less.setAttribute('aria-label','Bajar '+units[index]);
    number.addEventListener('focus',()=>number.select());
    number.addEventListener('input',()=>{
      number.value=number.value.replace(/[^0-9]/g,'');
      update();
    });
    number.addEventListener('keydown',event=>{
      if (event.key==='ArrowUp'||event.key==='ArrowDown') {
        event.preventDefault();
        step(event.key==='ArrowUp'?1:-1);
        number.select();
      } else if(event.key==='Enter') {
        event.preventDefault();
        if (parts[index+1]) parts[index+1].focus();
        else number.blur();
      }
    });
    number.addEventListener('blur',()=>{
      if (number.value) number.value=pad(number.value);
      update();
    });
    col.append(label,more,number,less);
    return number;
  });
  const colon=part('span','colon',':');
  colon.setAttribute('aria-hidden','true');
  pair.append(parts[0].parentElement,colon,parts[1].parentElement);
  if(seconds)pair.append(colon.cloneNode(true),parts[2].parentElement);
  for (const minute of ['00','15','30','45']) {
    const button=action('quarter',':'+minute,()=>{
      parts[1].value=minute;
      if(seconds)parts[2].value='00';
      update();
    });
    button.dataset.minute=minute;
    button.setAttribute('aria-label',minute==='00'?'En punto':minute+' minutos');
    shortcuts.append(button);
  }
  warning.setAttribute('role','status');
  root.append(pair,shortcuts,warning);
  function update() {
    const [hour,minute,second='']=parts.map(el=>el.value);
    const validHour=hour!==''&&Number(hour)<24;
    const validMinute=Number(minute)<60,validSecond=Number(second)<60;
    for (const [i,input] of parts.entries()) {
      const invalid=i===0?hour!==''&&!validHour:i===1?!validMinute:!validSecond;
      input.setAttribute('aria-invalid',String(invalid));
      if (invalid||!input.value) input.removeAttribute('aria-valuenow');
      else input.setAttribute('aria-valuenow',Number(input.value));
    }
    const chosen=pad(minute||'00');
    for (const button of shortcuts.children)
      button.setAttribute('aria-pressed',String(button.dataset.minute===chosen&&Number(second)===0));
    const value=validHour&&validMinute&&validSecond?pad(hour)+':'+chosen+(seconds?':'+pad(second||'00'):''):'';
    const allowed=change(value);
    warning.textContent=hour&&!validHour?'Usa una hora de 00 a 23.':!validMinute?'Usa minutos de 00 a 59.':
      !validSecond?'Usa segundos de 00 a 59.':value&&!allowed?'Esa hora queda fuera del horario permitido.':'Formato de 24 horas · 00:00 es medianoche';
  }
  function set(text) {
    const time=text.split(':');
    parts.forEach((input,index)=>{input.value=time[index]||'';});
    update();
  }
  set(initial);
  return {set,focus:()=>parts[0].focus({preventScroll:true})};
}

function openCalendar(field) {
  const type=field.type,monthOnly=type==='month',original=field.value;
  const combined=type==='datetime-local',timed=combined||type==='time',dated=type!=='time';
  const seconds=timed&&field.step==='1';
  const today=localNow(field).date.slice(0,monthOnly?7:10);
  const fallback=monthOnly?'Elegir mes':combined?'Fecha y hora':timed?'Elegir hora':'Elegir fecha';
  return show(field,'calendar',fallback,({box,accept})=>{
    let date=dated?original.split('T')[0]:'',time=timed?original.slice(combined?11:0):'';
    let editingTime=!dated,cleared=false,calendarView,clock;
    const summary=part('div','selection'),switcher=part('div','switch'),main=part('div','calendar');
    const editor=part('div','clock'),footer=part('div','foot');
    summary.setAttribute('role','status');
    const byDate=action('by-date','Fecha',()=>display(false)),byTime=action('by-time','Hora',()=>display(true));
    if (combined) switcher.append(byDate,byTime);
    box.append(combined?switcher:summary,main,editor,footer);
    const value=()=>combined?date&&time?date+'T'+(time.length===8&&time.endsWith(':00')?time.slice(0,5):time):'':timed?time:date;
    const valid=()=>Boolean((value()||cleared&&!field.required)&&accepts(field,value()));
    const apply=action('apply','Aplicar',()=>{
      if (combined&&!cleared&&!editingTime&&date&&!time) return display(true);
      if (!valid()) return;
      accept(()=>{
        if (field.type!==type||field.value!==original||value()===original||!valid()) return;
        field.value=value();
        notify(field);
      });
    });
    function draw() {
      main.hidden=editingTime;
      editor.hidden=!editingTime;
      if (combined) {
        byDate.textContent=date?describe(date):'Elegir fecha';
        byTime.textContent=time||'Elegir hora';
        byDate.setAttribute('aria-pressed',String(!editingTime));
        byTime.setAttribute('aria-pressed',String(editingTime));
        byTime.disabled=!date;
      } else {
        summary.textContent=dated?date?describe(date,monthOnly,true):monthOnly?'Sin mes seleccionado':'Sin fecha seleccionada':
          time?'Hora elegida · '+time:'Elige una hora';
      }
      const proceed=combined&&date&&!time&&!editingTime;
      apply.textContent=proceed?'Elegir hora':'Aplicar';
      apply.disabled=!proceed&&!valid();
      shortcut.textContent=editingTime?'Ahora':monthOnly?'Este mes':'Hoy';
      shortcut.disabled=editingTime?false:!allowed(today);
    }
    function display(isTime) {
      editingTime=isTime;
      draw();
      if (!isTime) calendarView.focus();
      else if (matchMedia('(min-width:581px)').matches) clock.focus();
      else editor.querySelector('.gp-plus').focus({preventScroll:true});
    }
    const size=monthOnly?7:10;
    const min=field.min.slice(0,size),max=field.max.slice(0,size);
    const allowed=key=>combined?(!min||key>=min)&&(!max||key<=max):accepts(field,key);
    const choose=key=>{date=key;cleared=false;draw();};
    const shortcut=action('now','',()=>{
      if (editingTime) clock.set(localNow(field).time);
      else {choose(today);calendarView.jump(today);}
    });
    footer.append(shortcut);
    if (!field.required) footer.append(action('clear','Limpiar',()=>{
      date='';
      clock?.set('');
      cleared=true;
      editingTime=!dated;
      calendarView?.jump('');
      draw();
    }));
    footer.append(apply);
    if (dated) calendarView=calendar(main,{initial:date,today,monthOnly,min,max,allowed,pick:choose});
    if (timed) clock=timeEditor(editor,time,chosen=>{
      time=chosen;
      cleared=false;
      draw();
      return !chosen||!date&&combined||valid();
    },seconds);
    draw();
    return ()=>display(!dated);
  });
}

const selector='input[type=date],input[type=month],input[type=time],input[type=datetime-local]';
const displays=new WeakMap();
function refresh(root) {
  for (const input of root.querySelectorAll(selector)) displays.get(input)?.();
}
function enhance(field) {
  // A busy day can have 25 closed forms. Keep their native fields in the
  // document and enhance a move editor the first time it opens.
  if(field.closest('.ag-actions>details:not([open])'))return;
  const timed=['time','datetime-local'].includes(field.type);
  if (!['date','month'].includes(field.type)&&!timed||field.closest('.gp-field,[data-native-picker]')||field.readOnly||field.hidden) return;
  // The advanced Wallet editor accepts seconds. Leave fractional precision
  // and other unsupported step sizes to the native input.
  const precise=field.step==='1';
  if (timed&&(field.step==='any'||!precise&&Number(field.step)%60!==0||
    field.value.length>(field.type==='time'?5:16)+(precise?3:0))) return;
  const wrap=part('span','field'),face=part('span','face'),value=part('span','value');
  wrap.dataset.type=field.type;
  if(precise)wrap.dataset.seconds='true';
  const glyph=part('span','glyph');
  face.setAttribute('aria-hidden','true');
  face.append(value,glyph);
  field.before(wrap);
  wrap.append(field,face);
  field.setAttribute('aria-keyshortcuts','Alt+ArrowDown F4');
  function update() {
    const key=field.value;
    face.classList.toggle('gp-blank',!key);
    if (!key) value.textContent=field.validity.badInput?'Incompleta':
      field.type==='time'?(precise?'--:--:--':'--:--'):field.type==='month'?'Elegir mes':timed?'Elegir fecha y hora':'Elegir fecha';
    else if (field.type==='time') value.textContent=key;
    else if (timed) value.textContent=describe(key.slice(0,10))+' · '+key.slice(11);
    else value.textContent=describe(key,field.type==='month');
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

// The two sheets are same-origin, preceding, render-blocking links. Inspect
// their load status without forcing a style recalculation. If either fails,
// leave the native fields and their keyboard controls entirely untouched.
function ready(){
  try{
    return ['date','glass'].every(name=>{
      const sheet=document.querySelector('link[data-picker-style="'+name+'"]')?.sheet;
      return sheet&&!sheet.disabled&&sheet.cssRules.length>0;
    });
  }catch{return false;}
}
// Keep the original labelled number input and all native validation.
// Place the two buttons outside its label. Only quantities use a step of one.
const amountFields=':is(.ag-form,.rt-fields,#booking-settings) input[type="number"]:is([name="units"],[name="nights"],[name="capacity"])';
const adjustments=new WeakMap();
function bindAmount(field){
  if(field.closest('.ag-actions>details:not([open])'))return;
  if(adjustments.has(field)||field.readOnly||field.disabled||field.step&&field.step!=='1')return;
  const label=field.parentElement,min=Number(field.min),max=Number(field.max);
  if(!label?.matches('label')||min!==1||!Number.isSafeInteger(max)||max<=min)return;
  const group=part('div','quantity'),row=part('div','quantity-line'),spoken=part('span','announced');
  const down=part('button','decrease','−'),up=part('button','increase','+');
  const title=field.name==='units'?'personas':field.name==='nights'?'noches':'capacidad';
  const amount=field.name==='units'?'una persona':field.name==='nights'?'una noche':'la capacidad en uno';
  const noEdit=()=>field.matches(':disabled,[readonly]')||field.form?.getAttribute('aria-busy')==='true';
  const can=delta=>{
    const n=field.valueAsNumber;
    if(noEdit()||field.validity.badInput)return false;
    if(!field.value)return delta>0;
    return field.validity.valid&&(delta<0?n>min:n<max);
  };
  spoken.setAttribute('role','status');
  spoken.setAttribute('aria-atomic','true');
  label.before(group);
  group.append(row,spoken);
  row.append(label,down,up);
  if(field.name!=='capacity'){
    const range=part('small','limit','De 1 a '+max+' '+title);
    group.append(range);
  }
  field.inputMode='numeric';
  function sync(){
    down.setAttribute('aria-disabled',String(!can(-1)));
    up.setAttribute('aria-disabled',String(!can(1)));
  }
  for(const [button,delta] of [[down,-1],[up,1]]){
    button.setAttribute('aria-label',(field.name==='capacity'?(delta<0?'Reducir ':'Aumentar '):(delta<0?'Quitar ':'Añadir '))+amount);
    button.addEventListener('click',()=>{
      if(!can(delta)){sync();return;}
      if(!field.value)field.value=field.min;
      else if(delta>0)field.stepUp();else field.stepDown();
      notify(field);
      sync();
      spoken.textContent=(field.name==='capacity'?'Capacidad: ':'')+field.value+
        (field.name==='capacity'?'':field.value==='1'?(field.name==='units'?' persona':' noche'):' '+title);
    });
  }
  adjustments.set(field,sync);
  for(const name of ['input','change'])field.addEventListener(name,()=>{spoken.textContent='';sync();});
  sync();
}
function updateAmounts(root){
  for(const field of root.querySelectorAll(amountFields)){
    const update=adjustments.get(field);
    if(update)update();else bindAmount(field);
  }
}
if (typeof document.createElement('dialog').showModal==='function'&&CSS.supports('selector(:has(*))')&&
    matchMedia('screen').matches&&ready()) {
  document.addEventListener('toggle',event=>{
    const panel=event.target;
    if(!panel.matches('.ag-actions>details[open]'))return;
    panel.querySelectorAll(selector).forEach(enhance);
    updateAmounts(panel);
  },true);
  document.querySelectorAll(selector).forEach(enhance);
  updateAmounts(document);
  document.addEventListener('lumina:agenda',e=>{
    e.target.querySelectorAll(selector).forEach(enhance);
    updateAmounts(e.target);
  });
  // Wallet replaces whole forms after its authenticated reads. Observe only
  // the workspace and inspect new subtrees, never re-scan all installed cards.
  const workspace=document.getElementById('app');
  if(workspace)new MutationObserver(records=>{
    for(const record of records)for(const node of record.addedNodes){
      if(node.nodeType!==1||!node.isConnected||node.classList.contains('gp-field'))continue;
      if(node.matches(selector))enhance(node);
      else if(node.childElementCount)node.querySelectorAll(selector).forEach(enhance);
    }
  }).observe(workspace,{subtree:true,childList:true});
  // Availability groups are created on demand from the schedule template.
  const periods=document.querySelector('#booking-settings [data-periods]');
  if(periods) new MutationObserver(records=>{
    for (const record of records) for (const group of record.addedNodes) {
      group.querySelectorAll?.(selector).forEach(enhance);
    }
  }).observe(periods,{childList:true});
  const sync=root=>{refresh(root);updateAmounts(root);};
  document.addEventListener('reset',event=>requestAnimationFrame(()=>sync(event.target)));
  window.addEventListener('pageshow',()=>sync(document));
}

/* All booking days remain ordinary links without script. With a keyboard,
   enter the grid at the selected day and move a day or a week at a time. */
function bindDays(calendar){
  const links=[...calendar.querySelectorAll('a[href]')],current=calendar.querySelector('[aria-current="date"]');
  if(!current)return;
  const stop=active=>{for(const day of links)day.tabIndex=day===active?0:-1;};
  stop(current);
  calendar.addEventListener('focusin',event=>{
    const day=event.target.closest('a');
    if(day)stop(day);
  });
  calendar.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
    const index=links.indexOf(event.target.closest('a'));
    const steps={ArrowUp:-7,ArrowDown:7,ArrowLeft:-1,ArrowRight:1,Home:-index,End:links.length-1-index};
    if(index<0||!Object.hasOwn(steps,event.key))return;
    event.preventDefault();
    links[index+steps[event.key]]?.focus();
  });
}
document.querySelectorAll('[data-calendar-days]').forEach(bindDays);
document.addEventListener('lumina:agenda',e=>e.target.querySelectorAll('[data-calendar-days]').forEach(bindDays));

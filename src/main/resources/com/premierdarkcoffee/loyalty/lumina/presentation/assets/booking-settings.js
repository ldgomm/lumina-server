(()=>{
  'use strict';
  const form=document.querySelector('#booking-settings');
  if(!form)return;
  const get=selector=>form.querySelector(selector);
  const field=key=>form.elements.namedItem(key);
  const periods=get('[data-periods]'),preview=get('[data-preview]'),error=get('[data-error]');
  const groups=()=>Array.from(periods.children);
  const source=[1,2,3,4,5,6,0].map(i=>field('day'+i));
  const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
  const time=value=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
  const labels={
    party:['Reservas','Personas a la vez','Cada persona ocupa un cupo, aunque reserve junto a otras.'],
    slot:['Citas','Citas a la vez','Si atiendes a una persona por turno, escribe 1.'],
    night:['Estancias','Habitaciones o unidades','Cada reserva ocupa una unidad durante todas sus noches.']
  };
  let last=field('kind').value;
  function select(group,days){
    for(const el of group.querySelectorAll('[type=checkbox]'))el.checked=days.includes(el.value);
  }
  function add(days='',span='',after=null){
    const clone=get('#bs-period').content.firstElementChild.cloneNode(true);
    const [a='',b='']=span.split('-');
    clone.querySelector('[data-from]').value=a;
    clone.querySelector('[data-to]').value=b==='24:00'?'00:00':b;
    select(clone,days);
    if(after)after.after(clone);
    else periods.append(clone);
    return clone;
  }
  const write=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
  // Read the first possible start in the draft. This teaching example has
  // no names, no form values and never asks for or reserves actual inventory.
  const sample=get('[data-load-sample]');
  let lastRule=null;
  function explainLoad(){
    if(!sample.open||!lastRule)return;
    const {week,night,step,duration,capacity,type}=lastRule;
    const i=[1,2,3,4,5,6,0].find(day=>week[day].length);
    if(!night&&i===undefined)return;
    const [start,end]=night?[0,0]:week[i][0];
    const day=night?'':field('day'+i).parentElement.querySelector('span').textContent;
    const when=night?'Una noche · '+field('arrival').value+' a '+field('departure').value+' del día siguiente':
      day+' · '+time(start)+' a '+time(start+duration);
    write(get('[data-scene]'),when);
    const choices=sample.querySelector('.bs-choice');
    const options=[...new Set([1,Math.ceil(capacity/2),capacity])];
    function choose(taken){
      for(const button of choices.children)button.setAttribute('aria-pressed',String(Number(button.value)===taken));
      const left=capacity-taken;
      const total=left===0?'Sin cupos libres':left===1?'Queda 1 cupo libre':'Quedan '+left+' cupos libres';
      write(get('[data-balance]'),total+(night?' esa noche.':' hasta las '+time(start+duration)+'.'));
      const bar=sample.querySelector('progress');
      bar.max=capacity;bar.value=left;
      bar.setAttribute('aria-valuetext',left+' de '+capacity+' libres');
      let next;
      if(night)next='Al día siguiente se liberan las unidades para la próxima hora de ingreso.';
      else{
        const full=start+Math.ceil(duration/step)*step;
        const overlap=step<duration&&start+step+duration<=end;
        next=overlap?'A las '+time(start+step)+' se cruzan los turnos. ':'';
        next+=full+duration<=end?'A las '+time(full)+' vuelve a estar libre toda la capacidad.':
          'En esta franja no hay otro inicio con toda la capacidad libre.';
      }
      write(get('[data-next-free]'),next);
    }
    choices.replaceChildren();
    for(const taken of options){
      const button=document.createElement('button');
      button.type='button';
      button.value=String(taken);
      const label=type==='party'?(taken===1?' persona':' personas'):
        type==='night'?(taken===1?' unidad':' unidades'):taken===1?' cita':' citas';
      button.textContent=taken+label;
      button.addEventListener('click',()=>choose(taken));
      choices.append(button);
    }
    choose(options.length===3?options[1]:1);
  }
  sample.addEventListener('toggle',explainLoad);
  let weekKey;
  // This is a model of the working hours only. Actual stock also depends on
  // active reservations, blocks, minimum notice, date limits and Google sync.
  function showWeek(week,warning,night,step,duration,capacity,type){
    const box=get('[data-week]'),rows=get('[data-slots]'),hint=get('[data-rule]');
    const valid=key=>field(key).value!==''&&field(key).validity.valid;
    const ready=!warning&&valid('capacity')&&(night?valid('arrival')&&valid('departure'):valid('duration')&&valid('step'));
    // Confirmation, name and notice do not change the weekly timetable.
    const key=!ready?'':JSON.stringify(night?[type,capacity,field('arrival').value,field('departure').value]:
      [type,capacity,duration,step,week]);
    if(key===weekKey)return;
    weekKey=key;
    box.hidden=!ready;
    sample.hidden=!ready;
    lastRule=ready?{week,night,step,duration,capacity,type}:null;
    explainLoad();
    rows.replaceChildren();
    if(!ready)return;
    const unit=type==='party'?(capacity===1?'persona':'personas'):night?(capacity===1?'unidad':'unidades'):capacity===1?'cita':'citas';
    hint.textContent=capacity+' '+unit+(night?' por noche':' a la vez · '+duration+' min');
    const make=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
    for(const i of [1,2,3,4,5,6,0]){
      const line=document.createElement('li');
      line.append(make('b',field('day'+i).parentElement.querySelector('span').textContent));
      const hours=document.createElement('span');
      if(night)hours.append(make('span',field('arrival').value+' → '+field('departure').value+' del día de salida'));
      else if(!week[i].length){line.dataset.closed='';hours.append(make('span','Cerrado'));}
      else for(const [start,end] of week[i]){
        const last=start+Math.floor((end-start-duration)/step)*step;
        const slot=make('span',time(start)+' – '+time(end));
        slot.append(make('small',last===start?'Un inicio · '+time(start):'Último inicio · '+time(last)));
        hours.append(slot);
      }
      line.append(hours);
      rows.append(line);
    }
  }
  const chosen=group=>Array.from(group.querySelectorAll('.bs-days input:checked'),el=>el.value).join('');
  const guide=get('[data-guide]'),complete=get('[data-complete]');
  // All steps remain editable. These shortcuts never submit or prefill a shift.
  function nextStep(){
    const night=field('kind').value==='night';
    const missing=(step,target,action)=>({step,target,action});
    const invalid=el=>!el.value||!el.validity.valid;
    const name=field('name');
    if(name.value.trim().length<2||invalid(name))return missing(1,name,'Revisar el nombre del servicio');
    if(invalid(field('capacity')))return missing(1,field('capacity'),'Indicar la capacidad');
    if(night){
      if(invalid(field('arrival')))return missing(2,field('arrival'),'Indicar la hora de ingreso');
      if(invalid(field('departure'))||field('departure').value>field('arrival').value)
        return missing(2,field('departure'),'Revisar la hora de salida');
    }else{
      if(invalid(field('duration')))return missing(1,field('duration'),'Indicar la duración');
      const group=periods.querySelector('[data-issue]');
      if(group){
        if(!chosen(group))return missing(2,group.querySelector('.bs-days input'),'Elegir los días de atención');
        const from=group.querySelector('[data-from]'),to=group.querySelector('[data-to]');
        if(invalid(from))return missing(2,from,'Indicar la hora de inicio');
        if(invalid(to))return missing(2,to,'Indicar la hora de cierre');
        const conflict=group.querySelector('[data-conflict]');
        return missing(2,conflict||to,conflict?'Revisar los días en conflicto':'Revisar el horario');
      }
      if(invalid(field('step')))return missing(2,field('step'),'Revisar el intervalo entre turnos');
    }
    if(invalid(field('notice')))return missing(2,field('notice'),'Revisar el aviso mínimo');
    if(invalid(field('horizon')))return missing(2,field('horizon'),'Revisar la anticipación máxima');
    return missing(3,get('[data-week] summary'),'Ir a la revisión semanal');
  }
  function updateGuide(){
    const {step,action}=nextStep();
    const label=['','Servicio','Horario','Confirmación'][step];
    write(guide.querySelector('[data-step]'),label+' · '+step+' de 3');
    write(guide.querySelector('[data-action]'),action);
    if(guide.hidden)guide.hidden=false;
    const ready=step===3;
    if(!ready)write(complete,action);
    if(complete.hidden!==ready)complete.hidden=ready;
  }
  function jump(){
    const {target}=nextStep();
    const details=target.closest('details');
    if(details)details.open=true;
    target.focus({preventScroll:true});
    const center=target.closest('.bs-days,.gp-field,label')||target;
    center.scrollIntoView({block:'center',behavior:'instant'});
  }
  guide.addEventListener('click',jump);
  complete.addEventListener('click',jump);
  function refresh(){
    const type=field('kind').value,night=type==='night';
    const [name,capacity,hint]=labels[type];
    if(type!==last&&field('name').value===labels[last][0]&&!field('id').value)field('name').value=name;
    last=type;
    write(field('capacity').parentElement.querySelector('span'),capacity);
    if(field('duration').required===night)field('duration').required=!night;
    const cap=Number(field('capacity').value),step=Number(field('step').value),duration=Number(field('duration').value);
    const count=Math.min(4,cap);
    write(get('[data-interval]'),duration>=5&&step>=5?
      'Se ofrecen inicios cada '+step+' min. Cada reserva ocupa su cupo durante '+duration+' min.'+
      (step<duration?' Si dos reservas se cruzan, deben caber juntas.':''):
      'El intervalo separa las horas de inicio. La duración indica cuánto tiempo se ocupa cada cupo.');
    write(get('[data-capacity]'),type==='party'&&cap>0&&cap<=100000?
      'Con '+cap+(cap===1?' cupo':' cupos')+', una reserva para '+count+' deja '+(cap-count)+(cap-count===1?' libre':' libres')+' durante ese horario.':hint);
    form.querySelectorAll('[data-night],[data-timed]').forEach(section=>{
      const hidden=section.hasAttribute('data-night')!==night;
      if(section.hidden!==hidden)section.hidden=hidden;
      section.querySelectorAll('input').forEach(el=>{if(el.disabled!==hidden)el.disabled=hidden;});
    });
    const week=Array.from({length:7},()=>[]);
    let warning='',first='';
    const assigned=Array.from({length:7},()=>[]);
    groups().forEach((group,index)=>{
      const single=periods.childElementCount===1;
      const legend=group.querySelector('legend'),remove=group.querySelector('[data-remove]');
      if(legend.hidden!==single)legend.hidden=single;
      write(legend,'Horario '+(index+1));
      if(remove.hidden!==single)remove.hidden=single;
      const days=Array.from(chosen(group),Number);
      const shortcut=group.querySelectorAll('[data-days]');
      for(const button of shortcut){
        const pressed=String(button.dataset.days===days.join(''));
        if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
      }
      for(const item of group.querySelectorAll('[data-conflict]'))item.removeAttribute('data-conflict');
      const from=group.querySelector('[data-from]').value,until=group.querySelector('[data-to]').value;
      const guidance=group.querySelector('[data-guidance]');
      const split=group.querySelector('[data-split]'),hide=!days.length||!from||!until;
      if(split.hidden!==hide)split.hidden=hide;
      group.removeAttribute('data-issue');
      const explain=message=>{if(guidance.textContent!==message)guidance.textContent=message;};
      const issue=(msg,kind='error')=>{
        group.dataset.issue=kind;
        if(!warning)warning='Horario '+(index+1)+' · '+msg;
        explain(msg);
      };
      if(!days.length)return issue('Selecciona al menos un día.','incomplete');
      if(!from||!until)return issue('Completa la hora de inicio y la de cierre.','incomplete');
      const a=minutes(from),b=until==='00:00'?1440:minutes(until);
      if(a>=b)return issue('El cierre debe ser posterior al inicio.');
      if(duration>b-a)return issue('La reserva dura más que el horario disponible.');
      let conflict='';
      for(const day of days){
        const box=group.querySelector('.bs-days input[value="'+day+'"]');
        const other=assigned[day].find(({start,end})=>a<end&&b>start);
        if(other||week[day].length>=6){
          box.dataset.conflict='';
          const name=box.getAttribute('aria-label');
          conflict||=other?'El '+name+' se cruza con el horario '+other.n+' ('+time(other.start)+' – '+time(other.end)+').':
            'El '+name+' ya tiene seis franjas. Elige otro día.';
        }
        assigned[day].push({start:a,end:b,n:index+1});
        week[day].push([a,b]);
      }
      if(conflict)return issue(conflict);
      const starts=duration>=5&&step>=5?1+Math.floor((b-a-duration)/step):0;
      explain(starts?(starts===1?'Un inicio':starts+' inicios')+' por día · Último a las '+time(a+(starts-1)*step)+'.':
        'Indica la duración y el intervalo para revisar los inicios.');
      if(!first&&duration>=5&&step>=5&&duration<=b-a){
        const end=a+Math.floor((b-a-duration)/step)*step;
        const names=Array.from(group.querySelectorAll('input:checked'),el=>el.nextElementSibling.textContent);
        first=names.join(', ')+' · '+from+' – '+time(b)+'. '+(end===a?'Único inicio a las '+from:'Último inicio a las '+time(end))+'.';
      }
    });
    for(let i=0;i<7;i++)field('day'+i).value=week[i].sort(([a],[b])=>a-b).map(([a,b])=>time(a)+'-'+time(b)).join(', ');
    write(get('[data-add]'),week.some(day=>day.length)?'+ Horario para otros días':'+ Añadir otro horario');
    if(night)warning=field('departure').value>field('arrival').value?'La hora de salida debe ser anterior o igual a la hora de ingreso.':'';
    showWeek(week,warning,night,step,duration,cap,type);
    const linked=get('.bs-summary').dataset.line==='active';
    const mode=field('mode').value;
    const result={
      auto:'Con cupo y datos completos, Lúmina confirma en el chat y guarda la reserva.',
      review:'Se apartará el cupo y podrás aprobar la solicitud en Por confirmar.',
      manual:'Tu equipo registrará las reservas desde Agenda.',
      closed:'La agenda quedará cerrada para nuevas reservas.'
    }[mode];
    const connection=!linked&&['review','auto'].includes(mode)?
      ' Para recibir solicitudes por WhatsApp, activa las respuestas en Lúmina IA.':'';
    const example=night?'Ingreso a las '+field('arrival').value+' y salida a las '+field('departure').value+'.':
      warning?'':first+(groups().length>1?' Hay '+groups().length+' horarios configurados.':'');
    write(preview,(warning?warning+' ':example?example+' ':'')+result+connection);
    const exports=get('[data-export-rule]');
    const notice=mode==='closed'?'Las reservas que ya guardaste conservan su estado.':
      exports.dataset.google==='off'?'Sin Google Calendar vinculado, las reservas se guardan en Lúmina.':
      mode==='review'?'El cupo queda apartado. El evento se envía a Google Calendar cuando apruebas la reserva.':
      mode==='manual'?'Cuando tu equipo registra una reserva, Lúmina envía el evento a Google Calendar.':
      'Una vez confirmada la reserva, Lúmina envía el evento a Google Calendar automáticamente.';
    write(exports,notice);
    if(get('.bs-summary').hidden)get('.bs-summary').hidden=false;
    if(!warning){if(!error.hidden)error.hidden=true;}
    else if(!error.hidden)write(error,warning);
    updateGuide();
    return warning;
  }
  const saved=new Map();
  for(const item of source){
    for(const span of item.value.split(',').map(v=>v.trim()).filter(Boolean))
      saved.set(span,(saved.get(span)||'')+item.name.slice(-1));
  }
  for(const [span,days] of saved)add(days,span);
  if(!saved.size)add();
  const undo=get('[data-recover]');
  let removed=null;
  undo.addEventListener('click',()=>{
    if(!removed)return;
    const {group,index}=removed;
    periods.insertBefore(group,periods.children[index]||null);
    removed=null;
    undo.hidden=true;
    refresh();
    group.querySelector('button').focus();
  });
  get('[data-add]').addEventListener('click',()=>{
    const row=add();
    refresh();
    row.querySelector('button').focus();
  });
  periods.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const group=button.closest('fieldset');
    if(button.hasAttribute('data-days'))select(group,button.dataset.days);
    if(button.hasAttribute('data-split')&&chosen(group)){
      const row=add(chosen(group),'',group);
      refresh();
      // Only the days are copied. The owner supplies both hours of the new shift.
      requestAnimationFrame(()=>{
        row.scrollIntoView({block:'center',behavior:'instant'});
        row.querySelector('[data-days]').focus({preventScroll:true});
      });
      return;
    }
    if(button.hasAttribute('data-remove')&&periods.childElementCount>1){
      removed={group,index:groups().indexOf(group)};
      group.remove();
      undo.hidden=false;
      undo.textContent='Recuperar horario '+(removed.index+1);
      undo.focus();
    }
    refresh();
  });
  form.addEventListener('invalid',event=>{
    const details=event.target.closest('details');
    if(details)details.open=true;
  },true);
  function update(event){
    if(['name','notice','horizon'].includes(event.target.name))updateGuide();
    else refresh();
  }
  form.addEventListener('input',update);
  form.addEventListener('change',update);
  form.addEventListener('submit',event=>{
    const issue=refresh();
    if(!issue)return;
    event.preventDefault();
    error.hidden=false;
    error.textContent=issue;
    const target=field('kind').value!=='night'&&periods.querySelector('[data-issue] [data-guidance]');
    const focus=target||error;
    focus.tabIndex=-1;
    focus.focus();
    focus.scrollIntoView({block:'center',behavior:'instant'});
  });
  refresh();
  get('[data-raw]').hidden=true;
  get('[data-simple]').hidden=false;
  // A partial shift is editable before it has a valid day serialization.
  // Include its raw inputs as well as the normal submission, only in memory.
  const signature=()=>{
    const draft=Array.from(new FormData(form)).filter(([key])=>key!=='_csrf');
    const pending=field('kind').value==='night'?[]:groups().map(row=>[
      chosen(row),row.querySelector('[data-from]').value,row.querySelector('[data-to]').value
    ]).filter(values=>values.some(Boolean));
    return JSON.stringify([draft,pending]);
  };
  const original=signature();
  window.luminaDraftExit?.track(()=>form.isConnected&&form.dataset.busy!=='yes'&&signature()!==original);
})();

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
  function add(days='',span=''){
    const clone=get('#bs-period').content.firstElementChild.cloneNode(true);
    const [a='',b='']=span.split('-');
    clone.querySelector('[data-from]').value=a;
    clone.querySelector('[data-to]').value=b==='24:00'?'00:00':b;
    select(clone,days);
    periods.append(clone);
    return clone;
  }
  function refresh(){
    const type=field('kind').value,night=type==='night';
    const [name,capacity,hint]=labels[type];
    if(type!==last&&field('name').value===labels[last][0]&&!field('id').value)field('name').value=name;
    last=type;
    field('capacity').parentElement.querySelector('span').textContent=capacity;
    const cap=Number(field('capacity').value),step=Number(field('step').value),duration=Number(field('duration').value);
    const count=Math.min(4,cap);
    get('[data-capacity]').textContent=type==='party'&&cap>0&&cap<=100000?
      'Con '+cap+(cap===1?' cupo':' cupos')+', una reserva para '+count+' deja '+(cap-count)+(cap-count===1?' libre':' libres')+' durante ese horario.':hint;
    form.querySelectorAll('[data-night],[data-timed]').forEach(section=>{
      section.hidden=section.hasAttribute('data-night')!==night;
      section.querySelectorAll('input').forEach(el=>{el.disabled=section.hidden;});
    });
    const week=Array.from({length:7},()=>[]);
    let warning='',first='';
    groups().forEach((group,index)=>{
      group.querySelector('legend').hidden=periods.childElementCount===1;
      group.querySelector('legend').textContent='Horario '+(index+1);
      group.querySelector('[data-remove]').hidden=periods.childElementCount===1;
      const days=Array.from(group.querySelectorAll('input:checked'),el=>Number(el.value));
      const from=group.querySelector('[data-from]').value,until=group.querySelector('[data-to]').value;
      const issue=msg=>{if(!warning)warning='Horario '+(index+1)+' · '+msg;};
      if(!days.length)return issue('Selecciona al menos un día.');
      if(!from||!until)return issue('Completa la hora de inicio y la de cierre.');
      const a=minutes(from),b=until==='00:00'?1440:minutes(until);
      if(a>=b)return issue('El cierre debe ser posterior al inicio.');
      if(duration>b-a)return issue('La reserva dura más que el horario disponible.');
      for(const day of days){
        if(week[day].some(([x,y])=>a<y&&b>x))issue('Hay horarios superpuestos. Separa las franjas o cambia los días.');
        if(week[day].length>=6)issue('El límite es de seis franjas por día.');
        week[day].push([a,b]);
      }
      if(!first&&duration>=5&&step>=5&&duration<=b-a){
        const end=a+Math.floor((b-a-duration)/step)*step;
        const names=Array.from(group.querySelectorAll('input:checked'),el=>el.nextElementSibling.textContent);
        first=names.join(', ')+' · '+from+' – '+time(b)+'. '+(end===a?'Único inicio a las '+from:'Último inicio a las '+time(end))+'.';
      }
    });
    for(let i=0;i<7;i++)field('day'+i).value=week[i].sort(([a],[b])=>a-b).map(([a,b])=>time(a)+'-'+time(b)).join(', ');
    if(night)warning=field('departure').value>field('arrival').value?'La hora de salida debe ser anterior o igual a la hora de ingreso.':'';
    const result={
      auto:'Con cupo y datos completos, Lúmina confirma en el chat y guarda la reserva.',
      review:'Se apartará el cupo y podrás aprobar la solicitud en Por confirmar.',
      manual:'Tu equipo registrará las reservas desde Agenda.',
      closed:'La agenda quedará cerrada para nuevas reservas.'
    }[field('mode').value];
    const example=night?'Ingreso a las '+field('arrival').value+' y salida a las '+field('departure').value+'.':
      warning?'':first+(groups().length>1?' Hay '+groups().length+' horarios configurados.':'');
    preview.textContent=(example?example+' ':'')+result;
    get('.bs-summary').hidden=false;
    if(!warning)error.hidden=true;
    else if(!error.hidden)error.textContent=warning;
    return warning;
  }
  const saved=new Map();
  for(const item of source){
    for(const span of item.value.split(',').map(v=>v.trim()).filter(Boolean))
      saved.set(span,(saved.get(span)||'')+item.name.slice(-1));
  }
  for(const [span,days] of saved)add(days,span);
  if(!saved.size)add();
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
    if(button.hasAttribute('data-remove')&&periods.childElementCount>1){
      group.remove();
      get('[data-add]').focus();
    }
    refresh();
  });
  form.addEventListener('invalid',event=>{
    const details=event.target.closest('details');
    if(details)details.open=true;
  },true);
  form.addEventListener('input',refresh);
  form.addEventListener('change',refresh);
  form.addEventListener('submit',event=>{
    const issue=refresh();
    if(!issue)return;
    event.preventDefault();
    error.hidden=false;
    error.textContent=issue;
    error.tabIndex=-1;
    error.focus();
  });
  refresh();
  get('[data-raw]').hidden=true;
  get('[data-simple]').hidden=false;
})();

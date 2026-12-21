'use strict';
(()=>{
  if(!window.fetch||!window.AbortController)return;
  const short=new Intl.DateTimeFormat('es-EC',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  const describe=date=>short.format(new Date(date+'T12:00:00Z'));
  const update=(field,value)=>{
    if(!field||field.value===value)return;
    field.value=value;
    for(const type of ['input','change'])field.dispatchEvent(new Event(type,{bubbles:true}));
  };
  let index=0;
  let dispose=[];
  function bind(tools){
    if(!tools.hidden||tools.closest('.ag-actions>details:not([open])'))return;
    const form=tools.closest('form');
    const field=name=>form.elements.namedItem(name);
    const date=field('date'),time=field('time'),quantity=field('units')||field('nights');
    const toggle=tools.querySelector('button'),prompt=toggle.textContent;
    const grid=tools.querySelector('.ag-time-grid'),status=tools.querySelector('[role=status]');
    grid.id='booking-options-'+(++index);
    toggle.setAttribute('aria-controls',grid.id);
    const query=()=>{
      const q=new URLSearchParams({resource:tools.dataset.bookingTimes,rules:tools.dataset.rules,date:date.value});
      // Never serialize a booking form: contact details and CSRF belong only in the POST.
      for(const name of ['units','nights','booking','revision'])if(field(name))q.set(name,field(name).value);
      return q.toString();
    };
    let active=null,applying=false;
    function clear(message=''){
      active?.abort();
      active=null;
      toggle.setAttribute('aria-expanded','false');
      toggle.textContent=prompt;
      grid.hidden=true;grid.replaceChildren();
      status.textContent=message;
    }
    function invalidated(){
      if(!applying&&(active||!grid.hidden||status.textContent))clear();
    }
    for(const input of [date,time,quantity])if(input){
      input.addEventListener('input',invalidated);
      input.addEventListener('change',invalidated);
    }
    const drawer=tools.closest('details');
    drawer?.addEventListener('toggle',()=>{if(!drawer.open)clear();});
    form.addEventListener('reset',()=>clear());
    dispose.push(()=>clear());
    function show(result,key){
      if(result.date!==date.value)return clear();
      const choices=result.slots.length?result.slots:result.alternatives;
      if(!choices.length)return clear(result.reason||'No hay cupos disponibles para esta fecha.');
      const other=!result.slots.length;
      const caption=other?'Próximas opciones':choices.length===1?'Una opción disponible':choices.length+' opciones disponibles';
      status.textContent=(other?result.reason+' ':'')+caption+'. Elige una para completar el formulario.';
      toggle.textContent='Ocultar opciones';
      toggle.setAttribute('aria-expanded','true');
      grid.hidden=false;
      grid.classList.toggle('ag-other-days',other||!time);
      const buttons=[];
      let current;
      const grouped=!other&&time&&choices.length>12;
      let lastGroup;
      for(const item of choices){
        if(grouped){
          const hour=Number(item.time.slice(0,2));
          const group=hour<12?'Mañana':hour<18?'Tarde':'Noche';
          if(lastGroup!==group){
            const heading=document.createElement('strong');heading.textContent=group;grid.append(heading);
            lastGroup=group;
          }
        }
        const button=document.createElement('button'),label=document.createElement('strong'),detail=document.createElement('small');
        button.type='button';button.dataset.slotTime=item.time;button.dataset.slotDay=item.date;
        label.textContent=(other?describe(item.date)+' · ':'')+item.time;
        detail.textContent=(item.departure?'Salida '+item.departure+' · ':'')+item.free+(item.free===1?' libre':' libres');
        button.append(label,detail);
        const selected=item.date===date.value&&(!time||time.value===item.time);
        button.setAttribute('aria-pressed',String(selected));
        if(selected)current=button;
        button.tabIndex=-1;
        button.addEventListener('click',()=>{
          if(!button.isConnected||grid.hidden||key!==query())return;
          applying=true;
          try{update(date,item.date);update(time,item.time);}finally{applying=false;}
          clear('Elegiste '+describe(item.date)+' a las '+item.time+'. El cupo se comprueba al guardar.');
          toggle.focus();
        });
        buttons.push(button);
        grid.append(button);
      }
      (current||buttons[0]).tabIndex=0;
      grid.scrollTop=current?Math.max(0,current.offsetTop-grid.clientHeight/2):0;
    }
    // Keep long schedules to one tab stop. Follow the actual columns after rotation.
    grid.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();clear();toggle.focus();return;}
      if(event.altKey||event.ctrlKey||event.metaKey)return;
      const buttons=[...grid.querySelectorAll('button')],i=buttons.indexOf(event.target);
      if(i<0||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const moves={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:buttons.length-1};
      let target;
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        const dir=event.key==='ArrowDown'?1:-1;
        const from=buttons[i];
        let j=i;
        while(buttons[j]&&buttons[j].offsetTop===from.offsetTop)j+=dir;
        target=buttons[j]||from;
        for(;buttons[j]&&buttons[j].offsetTop===target.offsetTop;j+=dir){
          if(Math.abs(buttons[j].offsetLeft-from.offsetLeft)<Math.abs(target.offsetLeft-from.offsetLeft))target=buttons[j];
        }
      }else target=buttons[Math.min(buttons.length-1,Math.max(0,moves[event.key]))];
      event.preventDefault();
      for(const button of buttons)button.tabIndex=button===target?0:-1;
      target.focus();
    });
    toggle.addEventListener('click',async()=>{
      if(active||!grid.hidden)return clear();
      if(!date.reportValidity()||quantity&&!quantity.reportValidity())return;
      const key=query(),request=new AbortController();
      active=request;
      toggle.textContent='Cancelar consulta';
      status.textContent='Consultando cupos…';
      const timeout=setTimeout(()=>request.abort(),10000);
      const current=()=>active===request&&form.isConnected&&key===query();
      try{
        const result=await fetch('/bookings/openings?'+key,{
          signal:request.signal,credentials:'same-origin',cache:'no-store',redirect:'error'
        });
        if(!current())return;
        if([401,403,404,409,423].includes(result.status))return clear('La reserva o tu acceso cambió. Abre la Agenda para revisar los datos.');
        if(!result.ok)throw new Error();
        const options=await result.json();
        if(current())show(options,key);
      }catch{
        if(current())clear('No pudimos consultar los cupos. Revisa tu conexión y vuelve a intentarlo.');
      }finally{
        clearTimeout(timeout);
        if(active===request){
          active=null;
          if(key!==query())clear();
        }
      }
    });
    tools.hidden=false;
  }
  const clearAll=()=>dispose.forEach(fn=>fn());
  function mount(root){
    clearAll();
    dispose=[];
    root.querySelectorAll('[data-booking-times]').forEach(bind);
  }
  mount(document);
  document.addEventListener('toggle',event=>{
    if(event.target.matches('.ag-actions>details[open]'))event.target.querySelectorAll('[data-booking-times]').forEach(bind);
  },true);
  document.addEventListener('lumina:agenda',e=>mount(e.target));
  window.addEventListener('pagehide',clearAll);
})();

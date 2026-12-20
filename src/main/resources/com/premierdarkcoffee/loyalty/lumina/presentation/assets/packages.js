'use strict';
for(const catalog of document.querySelectorAll('.catalog-layout')) {
  const cards=[...catalog.querySelectorAll('[data-package]')];
  const filters=catalog.querySelector('[data-catalog-filters]');
  const status=catalog.querySelector('[data-catalog-count]');
  const clean=value=>String(value).normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es');
  const updateHidden=()=>{
    if(!status)return;
    const n=cards.filter(card=>card.hidden&&card.classList.contains('selected')).length;
    const other=n===0?'':n===1?' Hay una oferta seleccionada fuera del filtro.':
      ' Hay '+n+' ofertas seleccionadas fuera del filtro.';
    const text=(status.dataset.count||'')+other;
    if(status.textContent!==text)status.textContent=text;
  };
  let reveal=()=>{};
  if(filters && cards.length){
    filters.hidden=false;
    const query=filters.querySelector('[data-catalog-search]');
    const selects=[...filters.querySelectorAll('select')];
    const kind=filters.querySelector('[name=catalog_kind]'),area=filters.querySelector('[name=catalog_area]');
    const term=filters.querySelector('[name=catalog_term]'),empty=catalog.querySelector('[data-catalog-empty]');
    const entries=cards.map(card=>({
      card,areas:card.dataset.areas.split(' '),
      text:clean([card.dataset.name,...Array.from(card.querySelectorAll('.prewrap,.package-items li,.offer-labels'),el=>el.textContent)].join(' '))
    }));
    const filter=()=>{
      let count=0;
      const words=clean(query?.value||'').trim().split(/\s+/).filter(Boolean);
      for(const {card,areas,text} of entries){
        const visible=(!kind.value||card.dataset.kind===kind.value)&&(!area.value||areas.includes(area.value))&&
          (!term.value||card.dataset.term===term.value)&&words.every(word=>text.includes(word));
        if(card.hidden===visible)card.hidden=!visible;
        if(visible)count++;
      }
      empty.hidden=count!==0;
      const active=selects.filter(s=>s.value).length+Number(words.length>0);
      const hint=filters.querySelector('[data-active-filters]');
      if(hint)hint.textContent=active?'('+active+(active===1?' activo)':' activos)'):'';
      status.dataset.count=active
        ? count+' '+(count===1?'oferta coincide':'ofertas coinciden')+' con tus filtros.'
        : count+' '+(count===1?'oferta publicada.':'ofertas publicadas.');
      updateHidden();
    };
    const reset=()=>{
      for(const select of selects)select.value='';
      if(query)query.value='';
      filter();
    };
    // Keep any filter that still matches the requested offer.
    reveal=card=>{
      if(!card.hidden)return;
      const entry=entries.find(e=>e.card===card);
      if(kind.value!==card.dataset.kind)kind.value='';
      if(!entry.areas.includes(area.value))area.value='';
      if(term.value!==card.dataset.term)term.value='';
      if(query&&!clean(query.value).split(/\s+/).every(word=>entry.text.includes(word)))query.value='';
      filter();
    };
    filters.querySelector('[data-clear-filters]')?.addEventListener('click',reset);
    empty.querySelector('button')?.addEventListener('click',()=>{
      reset();
      filters.open=true;query?.focus();
    });
    query?.addEventListener('input',filter);
    query?.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing)event.preventDefault();
    });
    filters.addEventListener('change',filter);
    window.addEventListener('pageshow',filter);
    filter();
  }
  if(!catalog.matches('form'))continue;
  const summary=catalog.querySelector('[data-package-totals]'),lines=catalog.querySelector('[data-package-lines]'),submit=catalog.querySelector('.selection-summary button[type=submit]');
  const currency=new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'});
  const format=value=>currency.format(value/100);
  const jump=catalog.querySelector('[data-selection-jump]');
  // Constrain the shortcut to the offers. It leaves the screen with them,
  // so the contact fields and the final review button remain reachable.
  if(jump){
    const grid=catalog.querySelector('.package-grid');
    const choices=document.createElement('div');
    choices.className='catalog-choices';
    grid.before(choices);
    choices.append(grid,jump);
    jump.addEventListener('click',()=>catalog.querySelector('#your-selection').focus());
  }
  function editLine(card,field,label){
    const button=document.createElement('button');
    button.type='button';button.className='basket-edit';button.textContent=label;
    button.setAttribute('aria-label',label+' de '+card.dataset.name);
    button.onclick=()=>{
      reveal(card);
      field.focus({preventScroll:true});
      const target=card.offsetHeight<=window.innerHeight-250?card:field;
      target.scrollIntoView?.({block:'center'});
      field.select();
    };
    return button;
  }
  const errors=new Map();
  function update(){
    let invalid=false;
    const next=catalog.querySelector('[name=start_when]')?.value==='NEXT_MONTH';
    const totals={MONTHLY:0,ANNUAL:0,ONE_OFF:0},pending={MONTHLY:0,ANNUAL:0,ONE_OFF:0},known={MONTHLY:0,ANNUAL:0,ONE_OFF:0};let selected=0;lines.replaceChildren();
    for(const card of cards){
      const field=card.querySelector('[data-package-quantity]');if(!field)continue;
      const holder=field.closest('.offer-selection');
      const price=next && card.hasAttribute('data-price-next')?card.dataset.priceNext:card.dataset.price;
      const amountLabel=card.querySelector('[data-offer-amount]');
      if(amountLabel && card.hasAttribute('data-price-next'))amountLabel.textContent=price===''?'Por cotizar':format(Number(price));
      const blocked=next?holder?.dataset.next:holder?.dataset.now;
      field.disabled=Boolean(blocked);
      const note=holder?.querySelector('[data-period-note]');if(note){note.hidden=!blocked;note.textContent=blocked||'';}
      const bad=!field.disabled&&!field.validity.valid;
      const units=field.disabled||bad?0:Number(field.value||0);
      card.classList.toggle('selected',units>0);
      for(const b of card.querySelectorAll('[data-quantity-change]')){
        b.hidden=false;
        b.disabled=field.disabled||(!bad&&(Number(b.dataset.quantityChange)<0?units<=0:units>=Number(field.max||10)));
      }
      if(bad){
        invalid=true;
        const text='Elige una cantidad entera de 0 a '+field.max+'.';
        if(!errors.has(field)){
          const error=document.createElement('p');error.className='basket-error';
          error.id=card.id+'-error';error.textContent=text;
          holder.after(error);errors.set(field,error);
          field.setAttribute('aria-describedby',error.id);
        }
        field.setAttribute('aria-invalid','true');
        const issue=document.createElement('div'),caption=document.createElement('span');
        issue.className='basket-line basket-error';
        caption.textContent=card.dataset.name+'. '+text;
        issue.append(caption,editLine(card,field,'Corregir cantidad'));lines.append(issue);
      }else if(errors.has(field)){
        errors.get(field).remove();errors.delete(field);
        field.removeAttribute('aria-describedby');field.removeAttribute('aria-invalid');
      }
      if(!units)continue;selected+=units;
      const row=document.createElement('div');row.className='basket-line';
      const name=document.createElement('span');name.textContent=`${units} × ${card.dataset.name}`;
      const amount=document.createElement('strong');amount.textContent=price===''?'Por cotizar':format(Number(price)*units)+(card.dataset.term==='ANNUAL'?' / año':card.dataset.term==='MONTHLY'?' / mes':'');
      const remove=document.createElement('button');remove.type='button';remove.className='basket-remove';remove.textContent='Quitar';
      remove.setAttribute('aria-label','Quitar '+card.dataset.name);
      remove.addEventListener('click',()=>{
        const pos=Array.from(lines.children).indexOf(row);
        field.value='0';field.dispatchEvent(new Event('input',{bubbles:true}));
        const focus=(lines.children[pos]||lines.lastElementChild)?.querySelector('.basket-edit');
        (focus||catalog.querySelector('#your-selection')).focus({preventScroll:true});
      });
      const actions=document.createElement('div');
      actions.className='basket-actions';actions.append(editLine(card,field,'Editar cantidad'),remove);
      row.append(name,amount,actions);lines.append(row);
      if(price==='')pending[card.dataset.term]++;else{totals[card.dataset.term]+=Number(price)*units;known[card.dataset.term]++;}
    }
    summary.replaceChildren();const container=document.createElement('div');container.className='commercial-totals';
    for(const [term,title] of [['MONTHLY','Por mes'],['ANNUAL','Por año'],['ONE_OFF','Pago único']]){
      if(!known[term]&&!pending[term])continue;
      const block=document.createElement('div'),caption=document.createElement('span'),amount=document.createElement('strong'),note=document.createElement('small');
      caption.textContent=title;amount.textContent=pending[term]&&!known[term]?'Por cotizar':format(totals[term]);
      note.textContent=pending[term]?`${pending[term]} ${pending[term]===1?'oferta pendiente':'ofertas pendientes'} de precio. ${known[term]?'Subtotal conocido, no total final.':''}`:known[term]?'Precio de referencia de lo seleccionado.':'Sin servicios de esta modalidad.';
      block.append(caption,amount,note);container.append(block);
    }
    if(selected)summary.append(container);
    updateHidden();
    if(jump){
      jump.hidden=!selected&&!invalid;
      const count=jump.querySelector('[data-selection-count]');
      count.textContent=invalid?'Revisa la cantidad':selected+' '+(selected===1?'selección':'selecciones');
    }
    if(!selected&&!invalid){const empty=document.createElement('p');empty.textContent='Elige una o varias ofertas para comenzar.';lines.append(empty);}
    if(submit&&!catalog.dataset.busy)submit.disabled=!selected||invalid;
  }
  for(const card of cards){
    const field=card.querySelector('[data-package-quantity]');
    if(!field)continue;
    field.addEventListener('invalid',()=>reveal(card));
    const normalize=()=>{if(field.validity.valid)field.value=String(Number(field.value||0));};
    field.addEventListener('change',normalize);
    catalog.addEventListener('submit',normalize);
    for(const b of card.querySelectorAll('[data-quantity-change]'))b.addEventListener('click',event=>{
      if(field.disabled)return;
      const delta=Number(b.dataset.quantityChange),value=Number(field.value||0);
      const units=delta<0?Math.ceil(value)-1:Math.floor(value)+1;
      field.value=String(Math.max(0,Math.min(Number(field.max),units)));
      field.dispatchEvent(new Event('input',{bubbles:true}));
      if(b.disabled&&event.detail===0)field.focus({preventScroll:true});
    });
  }
  const changed=event=>{
    if(event.target.matches('[data-package-quantity],[name=start_when]'))update();
  };
  catalog.addEventListener('input',changed);
  catalog.addEventListener('change',changed);
  window.addEventListener('pageshow',update);update();
}

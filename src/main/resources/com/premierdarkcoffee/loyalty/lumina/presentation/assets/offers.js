'use strict';
(()=>{
 const root=document.querySelector('[data-offer-editor]');
 if(!root)return;
 const form=root.closest('form'),by=name=>form.elements[name];
 const all=selector=>[...root.querySelectorAll(selector)];
 const steps=all('[data-offer-step]'),items=all('[data-offer-item]');
 const groups=all('[data-offer-area]'),tabs=all('[data-offer-tab]');
 const back=root.querySelector('[data-offer-prev]'),forward=root.querySelector('[data-offer-next]');
 const error=root.querySelector('[data-offer-error]'),review=root.querySelector('[data-offer-review]');
 const panel=root.querySelector('.offer-selection-summary [data-offer-summary]');
 const number=new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'});
 const money=minor=>number.format(minor/100);
 const line=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
 const selected=()=>items.filter(e=>Number(e.value)>0);
 const otherField=root.querySelector('[data-other-price]');
 let step=0,lastSummary=null;
 function area(code){
  groups.forEach(group=>group.hidden=group.dataset.offerArea!==code);
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',String(tab.dataset.offerTab===code)));
 }

 // Mirror the server's integer cent parser, including the upper round-trip
 // value and .99 adjustment before any subtraction. Blank is not zero.
 function price(field){
  const match=field.value.match(/^(\d{1,8}|100000000)(?:[.,](\d{1,2}))?$/);
  if(!match)return null;
  const cents=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
  if(cents>10_000_000_000)return null;
  return {amount:cents%100===99?cents+1:cents,rounded:cents%100===99};
 }

 // Keep the native number field editable, even without scripts. A bound
 // keeps focus on the same button so the keyboard can reverse the change.
 function quantity(input,delta){
  const button=line('button',delta>0?'+':'−');
  button.type='button';
  button.setAttribute('aria-label',(delta>0?'Sumar ':'Restar ')+input.dataset.name);
  button.setAttribute('aria-controls',input.id);
  button.onclick=()=>{
   if(input.disabled||button.getAttribute('aria-disabled')==='true')return;
   if(input.validity.badInput){input.reportValidity();return;}
   const before=input.value;
   if(delta>0)input.stepUp();else input.stepDown();
   if(before!==input.value){
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
   }
  };
  if(delta>0)input.after(button);else input.before(button);
  return button;
 }
 const controls=items.map(input=>({input,minus:quantity(input,-1),plus:quantity(input,1)}));
 function preview(){
  const chosen=selected(),brand=Number(by('IDENTITY').value)>0,wallet=Number(by('WALLET').value)>0;
  for(const recurring of all('[name=term]:not([value=ONE_OFF])'))recurring.disabled=brand;
  if(brand)by('term').value='ONE_OFF';
  root.querySelector('[data-brand-frequency]').hidden=!brand;
  const gift=root.querySelector('[data-wallet-gift]');
  gift.hidden=!wallet||chosen.length<2;
  by('wallet_gift').disabled=gift.hidden;
  if(gift.hidden)by('wallet_gift').checked=false;
  const fixed=by('price_type').value==='FIXED',term=by('term').value;
  root.querySelector('[data-fixed-price]').hidden=!fixed;
  by('price').disabled=!fixed;
  by('price').required=fixed;
  if(otherField){
   otherField.hidden=!(wallet&&chosen.length>1&&fixed&&!by('wallet_gift').checked&&term!=='ONE_OFF');
   by('other_price').disabled=otherField.hidden;
  }
  for(const {input,plus,minus} of controls){
   const n=Number(input.value);
   minus.setAttribute('aria-disabled',String(n<=Number(input.min)));
   plus.setAttribute('aria-disabled',String(n>=Number(input.max)));
  }
  const key=JSON.stringify([items.map(i=>i.value),term,by('wallet_gift').checked,fixed,
   by('price').value,by('other_price')?.value]);
  if(key!==lastSummary){
   lastSummary=key;
   tabs.forEach(tab=>{
    const group=groups.find(g=>g.dataset.offerArea===tab.dataset.offerTab);
    const count=items.filter(input=>group.contains(input)&&input.validity.valid).reduce((sum,i)=>sum+Number(i.value),0);
    tab.querySelector('[data-area-count]').textContent=count?String(count):'';
   });
   const kind=chosen.length===1&&Number(chosen[0].value)===1?'Servicio individual':'Paquete';
   root.querySelector('[data-offer-kind]').textContent=chosen.length?kind:'Elige los servicios';
   const summary=document.createDocumentFragment();
   if(chosen.length){
    const list=document.createElement('ul');
    chosen.forEach(e=>list.append(line('li',Number(e.value)+' · '+e.dataset.name)));
    summary.append(list,line('p',term==='ANNUAL'?'Estas cantidades cada año':term==='MONTHLY'?'Estas cantidades cada mes':'Trabajo de una sola vez'));
    if(by('wallet_gift').checked)summary.append(line('p','Servicio de Wallet de cortesía, sin recargo.'));
   }else summary.append(line('p','Aún no hay servicios seleccionados.'));
   const total=price(by('price')),period=term==='ANNUAL'?' / año':term==='MONTHLY'?' / mes':' · pago único';
   summary.append(line('strong',!fixed?'Por cotizar':total?money(total.amount)+period:'Precio pendiente'));
   if(fixed&&total?.rounded)summary.append(line('p','El precio publicado se redondea al siguiente dólar.'));
   if(otherField&&!otherField.hidden&&total){
    const other=price(by('other_price'));
    if(!by('other_price').value)summary.append(line('p','Otros servicios por cotizar durante la prueba de Wallet.'));
    else if(!other||other.amount>total.amount)summary.append(line('p','Revisa el importe de los otros servicios.'));
    else{
     summary.append(line('p','Wallet '+money(total.amount-other.amount)+' · Otros servicios '+money(other.amount)));
     if(other.rounded)summary.append(line('p','El importe de los otros servicios se redondea al siguiente dólar.'));
    }
   }
   panel.replaceChildren(summary);
   const copy=panel.cloneNode(true);
   copy.removeAttribute('data-offer-summary');copy.removeAttribute('aria-live');
   review.replaceChildren(line('h3',''),copy,line('p',''));
  }
  const title=by('name').value||'Nombre pendiente',detail=by('description').value;
  if(review.firstChild.textContent!==title)review.firstChild.textContent=title;
  if(review.lastChild.textContent!==detail)review.lastChild.textContent=detail;
 }
 function show(next,focus=true){
  step=next;
  steps.forEach((el,i)=>el.hidden=i!==step);
  for(const el of all('[data-progress]')){
   if(Number(el.dataset.progress)===step)el.setAttribute('aria-current','step');
   else el.removeAttribute('aria-current');
  }
  back.hidden=step===0;
  forward.hidden=step===2;
  error.textContent='';
  if(focus){
   const heading=steps[step].querySelector('h2');
   heading.tabIndex=-1;
   heading.focus();
  }
 }
 function warn(input,message){
  error.textContent=message;
  input.setAttribute('aria-invalid','true');
  input.setCustomValidity(message);
  input.focus();
  input.reportValidity();
  return false;
 }
 function clearWarnings(){
  for(const input of all('[data-offer-item],[name=price],[name=other_price],[name=name]')){
   if(input.validity.customError){
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
   }
  }
  error.textContent='';
 }
 function valid(){
  clearWarnings();
  for(const input of steps[step].querySelectorAll('input,textarea,select')){
   if(input.disabled)continue;
   const invalid=!input.checkValidity();
   const amount=input.hasAttribute('data-offer-item');
   const badInteger=amount&&input.value!==''&&!/^\d{1,15}$/.test(input.value);
   if(!invalid&&!badInteger)continue;
   if(amount){
    area(input.closest('[data-offer-area]').dataset.offerArea);
    return warn(input,'Escribe una cantidad entera de 0 a '+input.max+' para '+input.dataset.name+'.');
   }
   input.reportValidity();
   return false;
  }
  if(step===0&&!selected().length){
   error.textContent='Añade al menos un servicio con una cantidad mayor a cero.';
   error.focus();
   return false;
  }
  if(step===1){
   if(by('name').value.trim().length<2)return warn(by('name'),'Escribe un nombre de al menos dos caracteres.');
   if(by('price_type').value==='FIXED'){
    const total=price(by('price'));
    if(!total)return warn(by('price'),'Escribe un precio en USD con hasta dos decimales.');
    if(otherField&&!otherField.hidden&&by('other_price').value!==''){
     const other=price(by('other_price'));
     if(!other)return warn(by('other_price'),'Escribe el importe en USD con hasta dos decimales.');
     if(other.amount>total.amount)return warn(by('other_price'),'El importe de los otros servicios no puede superar el precio total.');
    }
   }
  }
  return true;
 }
 tabs.forEach(b=>b.onclick=()=>area(b.dataset.offerTab));
 forward.onclick=()=>{if(valid())show(Math.min(2,step+1));};
 back.onclick=()=>show(Math.max(0,step-1));
 form.noValidate=true;
 form.addEventListener('submit',e=>{
  if(step<2){
   e.preventDefault();e.stopImmediatePropagation();
   if(valid())show(step+1);
   return;
  }
  // A field may have changed through autofill or history restoration.
  // Reveal the right step (and service) before reporting an invalid input.
  for(let i=0;i<steps.length;i++){
   show(i,false);
   if(!valid()){e.preventDefault();e.stopImmediatePropagation();return;}
  }
 },true);
 function changed(event){
  if(event.target===by('confirm_offer'))return;
  by('confirm_offer').checked=false;
  clearWarnings();
  preview();
 }
 root.addEventListener('input',changed);
 root.addEventListener('change',changed);
 window.addEventListener('pageshow',event=>{
  if(event.persisted){by('confirm_offer').checked=false;preview();}
 });
 root.querySelector('.offer-step-actions').hidden=false;
 area(root.dataset.firstArea);
 preview();
 show(0,false);
})();

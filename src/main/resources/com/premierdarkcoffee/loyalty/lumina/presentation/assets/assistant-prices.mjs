import { priceLines, words } from './price-lines.mjs';
import { available, notify, part, show } from './glass-pickers.mjs';

const editor=document.getElementById('assistant-profile');
const trigger=editor?.querySelector('[data-price-add]');

function build({box,accept}) {
  const form=part('form','price-form');
  form.method='dialog';
  form.autocomplete='off';
  const label=(title,field)=>{
    const wrap=part('label','price-label');
    wrap.append(part('span','price-heading',title),field);
    return wrap;
  };
  const title=box.querySelector('.gp-title'),heading=title.textContent;
  const list=part('div','price-options'),back=part('button','price-back','Volver sin cambiar');
  list.setAttribute('role','group');
  list.setAttribute('aria-labelledby',title.id);
  list.hidden=back.hidden=true;
  let active=null;
  function closeChoices() {
    if(!active)return;
    const prior=active;
    active=null;
    form.hidden=false;
    list.hidden=back.hidden=true;
    title.textContent=heading;
    prior.focus();
  }
  back.addEventListener('click',closeChoices);
  // Keep one dialog and return to the unfinished price on Escape or close.
  box.addEventListener('keydown',event=>{
    if(!active||event.isComposing||event.key!=='Escape')return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closeChoices();
  },true);
  box.addEventListener('cancel',event=>{
    if(active){event.preventDefault();closeChoices();}
  });
  box.addEventListener('click',event=>{
    if(!active||!event.target.closest('.gp-close'))return;
    event.stopPropagation();
    closeChoices();
  },true);
  function menu(name,caption,choices) {
    const field=part('button','price-'+name);
    function select([value,text]){
      field.value=value;
      field.textContent=text;
      field.setAttribute('aria-label',caption+' · '+text);
    }
    select(choices[0]);
    field.addEventListener('click',()=>{
      active=field;
      title.textContent=caption;
      form.hidden=true;
      list.hidden=back.hidden=false;
      list.replaceChildren(...choices.map(choice=>{
        const item=part('button','price-option',choice[1]);
        item.setAttribute('aria-pressed',String(choice[0]===field.value));
        item.addEventListener('click',()=>{
          select(choice);
          closeChoices();
          refresh();
        });
        return item;
      }));
      list.querySelector('[aria-pressed=true]').focus();
    });
    return field;
  }
  const name=part('input','price-product'),cost=part('input','price-amount');
  name.type=cost.type='text';
  name.maxLength=100;
  cost.inputMode='decimal';
  name.required=cost.required=true;
  name.enterKeyHint='next';
  name.placeholder='Producto y presentación';
  cost.placeholder='0,00';
  const currency=menu('currency','Moneda',[['$','USD'],['€','EUR'],...['COP','MXN','PEN','ARS','CLP'].map(code=>[code,code])]);
  const unit=menu('unit','Unidad',[['','Precio único'],...['unidad','persona','sesión','hora','día','noche','mes','año','kg'].map(word=>[' por '+word,'Por '+word])]);
  const variable=part('input','price-variable');
  variable.type='checkbox';
  const range=part('label','price-range');
  range.append(variable,part('span','price-heading','Mostrar «desde»'));
  const pair=part('div','price-pair');
  pair.append(label('Moneda',currency),label('Importe',cost));
  const preview=part('output','price-preview'),add=part('button','price-submit','Añadir y cerrar');
  const more=part('button','price-more','Añadir y seguir');
  add.type=more.type='submit';
  const error=(message,field)=>{
    preview.textContent=message;
    preview.dataset.error='yes';
    field.focus();
  };
  const line=()=>{
    const item=name.value.trim(),amount=cost.value.trim().replace(',','.');
    if(!item||!/^[0-9]{1,7}(?:\.[0-9]{1,2})?$/.test(amount))return '';
    const [whole,cents='']=amount.split('.');
    return item+' | '+(variable.checked?'desde ':'')+currency.value+
      (currency.value.length>1?' ':'')+Number(whole)+'.'+cents.padEnd(2,'0')+unit.value;
  };
  function refresh() {
    delete preview.dataset.error;
    preview.textContent=line()||'Se añadirá una línea al borrador.';
  }
  name.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.isComposing){event.preventDefault();cost.focus();}
  });
  form.addEventListener('input',refresh);
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const text=line();
    if(!name.value.trim())return error('Escribe un nombre.',name);
    if(!text)return error('Usa hasta siete cifras y dos decimales, sin separar los miles.',cost);
    const rows=priceLines({offering:text});
    const key=words(name.value);
    if(name.value.includes(';')||rows.items.length!==1||rows.items[0].key!==key)
      return error('Usa un nombre de producto sin instrucciones ni símbolos de precio.',name);
    const {offering,details}=editor.elements;
    const current=priceLines({offering:offering.value,details:details.value});
    if(current.items.some(item=>item.key===key)||current.conflicts.some(x=>words(x)===key))
      return error('Ese nombre ya figura en la ficha. Añade la presentación o edita la línea existente.',name);
    const next=offering.value+(offering.value&&!offering.value.endsWith('\n')?'\n':'')+text;
    if(next.length>offering.maxLength)return error('La ficha no tiene espacio. Acorta el texto de productos y vuelve a intentar.',name);
    const append=()=>{
      offering.value=next;
      notify(offering);
      offering.scrollTop=offering.scrollHeight;
      editor.querySelector('[data-prices]').open=true;
    };
    if(event.submitter!==more)return accept(append);
    if(!available(trigger))return;
    append();
    name.value=cost.value='';
    variable.checked=false;
    refresh();
    preview.textContent='Añadido al borrador. Se conservan moneda y unidad para el siguiente precio.';
    name.focus();
  });
  const actions=part('div','price-actions');
  actions.append(add,more);
  form.append(label('Nombre',name),pair,label('Unidad',unit),range,preview,actions);
  box.append(form,list,back);
  refresh();
  name.autofocus=true;
  return ()=>name.focus({preventScroll:true});
}

if(trigger){
  const update=()=>{
    trigger.hidden=false;
    trigger.hidden=!available(trigger);
  };
  update();
  matchMedia('(forced-colors:active)').addEventListener('change',update);
  trigger.addEventListener('click',()=>show(trigger,'price','Añadir precio',build));
}

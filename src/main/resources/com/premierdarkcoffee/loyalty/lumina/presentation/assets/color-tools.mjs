import {available,notify,part,show} from './glass-pickers.mjs';

function hex(raw) {
  const value=raw.trim().replace(/^#/,'').toLowerCase();
  if(/^[0-9a-f]{6}$/.test(value))return '#'+value;
  if(/^[0-9a-f]{3}$/.test(value))return '#'+[...value].map(c=>c+c).join('');
  return null;
}

function hsl(value) {
  const [red,green,blue]=[1,3,5].map(i=>parseInt(value.slice(i,i+2),16)/255);
  const hi=Math.max(red,green,blue),lo=Math.min(red,green,blue);
  const delta=hi-lo,light=(hi+lo)/2;
  const hue=delta===0?0:hi===red?((green-blue)/delta+6)%6:
    hi===green?(blue-red)/delta+2:(red-green)/delta+4;
  return [60*hue,delta===0?0:100*delta/(1-Math.abs(2*light-1)),100*light];
}
function rgb([h,s,l]) {
  const light=l/100,amplitude=s/100*Math.min(light,1-light);
  return '#'+[0,8,4].map(n=>{
    const k=(n+h/30)%12;
    const channel=light-amplitude*Math.max(-1,Math.min(k-3,9-k,1));
    return Math.round(255*channel).toString(16).padStart(2,'0');
  }).join('');
}

function picker(field) {
  const form=field.form,initial=field.value;
  return show(field,'color','Color de la tarjeta',({box,accept,hide})=>{
    let value=initial,channels=hsl(initial);
    const content=part('div','color-content'),sample=part('div','color-sample');
    const title=form.elements.namedItem('displayName')?.value.trim()||'Lúmina Wallet';
    const detail=part('span','color-detail','Mi tarjeta'),name=part('strong','color-name',title);
    const dot=part('span','color-dot'),note=part('p','color-note');
    note.setAttribute('role','status');
    sample.setAttribute('aria-hidden','true');
    sample.append(detail,name,dot);
    const tools=part('div','color-tools'),label=part('label','color-hex','HEX');
    const entry=part('input','color-value');
    entry.type='text';
    entry.autocomplete='off';
    entry.spellcheck=false;
    entry.autocapitalize='none';
    entry.enterKeyHint='done';
    entry.setAttribute('aria-label','Código de color HEX');
    entry.setAttribute('aria-describedby','gp-color-help');
    note.id='gp-color-help';
    label.append(entry);
    const native=part('input','color-native');
    native.type='color';
    native.title='Usar el selector del sistema';
    native.dataset.nativePicker='';
    native.setAttribute('aria-label',native.title);
    tools.append(label,native);
    const spectrum=part('div','color-sliders');
    const knobs=['Tono','Saturación','Luminosidad'].map((title,index)=>{
      const row=part('label','channel',title),slider=part('input','slider'),reading=part('span','reading');
      slider.type='range';
      slider.min='0';
      slider.max=index?'100':'360';
      slider.step='1';
      slider.setAttribute('aria-label',title);
      reading.setAttribute('aria-hidden','true');
      slider.addEventListener('input',()=>{
        channels[index]=Number(slider.value);
        value=rgb(channels);
        render();
      });
      row.append(slider,reading);
      spectrum.append(row);
      return {slider,reading};
    });
    const palette=part('div','swatches');
    palette.setAttribute('role','group');
    palette.setAttribute('aria-label','Colores rápidos');
    const tones=['#000000','#ffffff','#153858','#17534c','#6b3774','#c74432','#e5aa45'];
    const current=[initial,...['background','foreground','label'].map(k=>form.elements.namedItem(k)?.value)];
    const colors=[...new Set([...current,...tones].filter(c=>c&&hex(c)))].slice(0,6);
    const swatches=colors.map((color,index)=>{
      const chip=part('button','swatch');
      chip.style.setProperty('--gp-tone',color);
      chip.title=(index===0?'Restaurar color inicial ':'Usar ')+color.toUpperCase();
      chip.setAttribute('aria-label',chip.title);
      chip.addEventListener('click',()=>choose(color));
      palette.append(chip);
      return chip;
    });
    const actions=part('div','color-actions'),cancel=part('button','undo','Cancelar'),apply=part('button','apply','Aplicar color');
    actions.append(cancel,apply);
    content.append(sample,note,tools,spectrum,palette);
    box.append(content,actions);

    function choose(next,keepText=false){
      if(!next){
        entry.setAttribute('aria-invalid','true');
        note.textContent='Escribe 3 o 6 dígitos hexadecimales, por ejemplo #164D61.';
        note.dataset.warning='true';
        apply.disabled=true;
        return;
      }
      value=next;
      channels=hsl(value);
      render(keepText);
    }
    function render(keepText=false){
      if(!keepText)entry.value=value.toUpperCase();
      entry.removeAttribute('aria-invalid');
      native.value=value;
      apply.disabled=false;
      const preview=form.previewWalletColors(field,value);
      sample.style.setProperty('--gp-base',preview.background);
      sample.style.setProperty('--gp-text',preview.foreground);
      sample.style.setProperty('--gp-label',preview.label);
      dot.hidden=!preview.accent;
      if(preview.accent)dot.style.setProperty('--gp-dot',preview.accent);
      note.textContent=preview.note;
      note.dataset.warning=String(preview.warning);
      const [h,s]=channels;
      spectrum.style.setProperty('--gp-hue',String(h));
      spectrum.style.setProperty('--gp-sat',s+'%');
      knobs.forEach(({slider,reading},i)=>{
        slider.value=String(Math.round(channels[i]));
        reading.textContent=slider.value+(i?'%':'°');
        slider.setAttribute('aria-valuetext',reading.textContent);
      });
      swatches.forEach((button,i)=>button.setAttribute('aria-pressed',String(value===colors[i])));
    }
    function commit(){
      if(apply.disabled)return;
      accept(()=>{
        if(form!==field.form||field.value!==initial||initial===value)return;
        field.value=value;
        notify(field);
      });
    }
    entry.addEventListener('input',()=>choose(hex(entry.value),true));
    entry.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!event.isComposing){event.preventDefault();commit();}
    });
    native.addEventListener('input',()=>choose(hex(native.value)));
    native.addEventListener('change',()=>choose(hex(native.value)));
    cancel.addEventListener('click',hide);
    apply.addEventListener('click',commit);
    render();
    return ()=>{knobs[0].slider.focus({preventScroll:true});};
  });
}

function wantsColor(input) {
  return input instanceof HTMLInputElement&&input.type==='color'&&input.form?.id==='walletDesign'&&
    typeof input.form.previewWalletColors==='function'&&available(input)&&
    getComputedStyle(document.documentElement).getPropertyValue('--glass-colors').trim()==='ready';
}
document.addEventListener('click',event=>{
  if(!event.defaultPrevented&&wantsColor(event.target)&&picker(event.target))event.preventDefault();
},true);
document.addEventListener('keydown',event=>{
  if(!event.defaultPrevented&&!event.isComposing&&!event.repeat&&[' ','Enter'].includes(event.key)&&
    wantsColor(event.target)&&picker(event.target))event.preventDefault();
},true);

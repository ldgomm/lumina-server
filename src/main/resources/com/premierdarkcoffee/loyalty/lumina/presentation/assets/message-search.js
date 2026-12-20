// Find text inside this authorised page only. No request, URL, storage or form field.
(() => {
  let onHide;
  window.addEventListener('pagehide',()=>onHide?.());
  document.addEventListener('lumina:chat',bindSearch);
  bindSearch();
  function bindSearch(event){
    onHide=null;
    const view=document.querySelector('.ia-transcript,.web-transcript,.inbox-messages');
    if(!view)return;
    const entries=[...view.querySelectorAll('.ia-bubble > p,.inbox-message > p,li[data-from] > p')];
    const desk=view.closest('.ia-desk,.web-desk');
    const reply=desk?.querySelector('#chat-reply');
    if(desk){
      // A long message opens at its first line. Short messages stay pinned to the end.
      const last=view.lastElementChild;
      if(last&&last.offsetHeight>view.clientHeight){
        view.scrollTop+=last.getBoundingClientRect().top-view.getBoundingClientRect().top-5;
      }else view.scrollTop=view.scrollHeight;
    }
    if(entries.length<2&&(!desk||!entries.length))return;
    const part=(tag,cls,text)=>{
      const el=document.createElement(tag);
      el.className='mf-'+cls;
      if(text)el.textContent=text;
      return el;
    };
    const area=part('div','root'),toggle=part('button','toggle','Buscar en estos mensajes');
    toggle.type='button';
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-controls','mf-panel');
    const box=part('div','panel'),field=part('input','query');
    box.id='mf-panel';
    box.hidden=true;
    field.type='search';
    field.placeholder='Palabra o frase';
    field.autocomplete='off';
    field.maxLength=100;
    field.spellcheck=false;
    field.setAttribute('aria-label','Buscar en los mensajes de esta página');
    const counter=part('span','count');
    counter.setAttribute('role','status');
    counter.setAttribute('aria-atomic','true');
    const step=(kind,caption,delta)=>{
      const button=part('button',kind);
      button.type='button';
      button.setAttribute('aria-label',caption);
      button.addEventListener('click',()=>focus(index+delta));
      return button;
    };
    const earlier=step('earlier','Coincidencia anterior',-1),later=step('later','Siguiente coincidencia',1);
    box.append(field,earlier,later,counter);
    function caption(open){
      const title=open?'Cerrar búsqueda':'Buscar en estos mensajes';
      toggle.textContent=!open&&desk?'Buscar':title;
      toggle.setAttribute('aria-label',title);
    }
    caption(false);
    area.append(toggle);
    if(desk){
      const end=part('button','end','Último');
      end.type='button';
      end.setAttribute('aria-label','Ir al último mensaje');
      end.title='Ir al último mensaje';
      end.addEventListener('click',()=>{
        view.focus({preventScroll:true});
        view.scrollTop=view.scrollHeight;
        view.scrollIntoView({block:'center',behavior:'instant'});
      });
      area.append(end);
      if(reply){
        const write=part('a','write','Responder');
        write.href='#chat-reply';
        write.addEventListener('click',e=>{
          if(e.button||e.altKey||e.shiftKey||e.ctrlKey||e.metaKey)return;
          e.preventDefault();
          reply.focus({preventScroll:true});
          reply.scrollIntoView({block:'center',behavior:'instant'});
        });
        area.append(write);
      }
    }
    area.append(box);
    view.before(area);
    let index=-1,total=0,current;
    const fold=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    let rows;
    const indexText=()=>entries.map(node=>{
      const text=node.textContent,plain=fold(text);
      // Map the uncommon decomposed accents back to the author's original spelling.
      let offsets=null;
      if(plain.length!==text.length){
        offsets=[];
        let n=0;
        for(const c of text){
          const size=fold(c).length;
          for(let j=0;j<size;j++)offsets.push(n);
          n+=c.length;
        }
        offsets.push(n);
      }
      return {node,text,plain,offsets,positions:[]};
    });
    function clear() {
      if(current)current.node.textContent=current.text;
      current=null;
      index=-1;
    }
    // Even a one-letter search in a long conversation needs only one extra DOM node.
    function focus(i) {
      if(!total)return;
      clear();
      index=(i+total)%total;
      current=rows.find(row=>row.end>index);
      const {node,text,positions,offsets,end}=current;
      const at=positions[positions.length-end+index];
      const until=at+fold(field.value.trim()).length;
      const start=offsets?.[at]??at,stop=offsets?.[until]??until;
      const mark=part('mark','match',text.slice(start,stop));
      node.replaceChildren(text.slice(0,start),mark,text.slice(stop));
      counter.textContent=(index+1)+' de '+total;
      if(view.scrollHeight>view.clientHeight+1){
        view.scrollTop+=mark.getBoundingClientRect().top-view.getBoundingClientRect().top-view.clientHeight/2;
      }
      const rect=mark.getBoundingClientRect();
      const h=window.visualViewport?.height||innerHeight;
      if(rect.top<area.getBoundingClientRect().bottom+6||rect.bottom>h-92){
        mark.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      }
    }
    function find(){
      clear();
      total=0;
      const query=fold(field.value.trim());
      for(const row of rows) {
        const {positions,plain}=row;
        positions.length=0;
        if(query)for(let i=plain.indexOf(query);i>=0;i=plain.indexOf(query,i+query.length))positions.push(i);
        total+=positions.length;
        row.end=total;
      }
      earlier.disabled=later.disabled=total<2;
      counter.textContent=query?'Sin coincidencias en esta página':'Solo en esta página';
      focus(total-1);
    }
    function open(value,restore=null) {
      box.hidden=!value;
      toggle.setAttribute('aria-expanded',String(value));
      caption(value);
      field.value=restore?.query||'';
      if(value){
        rows=indexText();
        if(!restore||restore.focus)field.focus({preventScroll:true});
        if(!restore)area.scrollIntoView({block:'start',behavior:'instant'});
        find();
      }
      else{clear();rows=null;toggle.focus();}
    }
    toggle.addEventListener('click',()=>open(box.hidden));
    field.addEventListener('input',find);
    box.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();open(false);}
      if(event.key==='Enter'&&event.target===field){
        event.preventDefault();
        focus(index+(event.shiftKey?-1:1));
      }
    });
    onHide=()=>{clear();rows=null;field.value='';box.hidden=true;total=0;
      toggle.setAttribute('aria-expanded','false');caption(false);};
    if(event?.detail?.search)open(true,event.detail.search);
  }
})();

// Uses real portal HTML with fictional accounts; no customer or credential storage.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {initWorkspaceTasks} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/workspace-tasks.mjs';
import {portal,owner} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
const {JSDOM,VirtualConsole}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const cleanup=[],errors=[],t={after:f=>cleanup.push(f)};
function render(html){
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html.replace(/<script\b[^>]*src[^>]*><\/script>/g,''),{url:'https://lumina.test/login',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc});
 cleanup.push(()=>dom.window.close());dom.window.eval(readFileSync(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/lumina.js',import.meta.url),'utf8'));return dom.window;
}
try{
 const w=await portal(t),client=w.session(),login=render((await client.get('/login')).body),d=login.document;
 const field=d.querySelector('[name=password]'),button=d.querySelector('[data-password-toggle]');assert.equal(field.labels[0].textContent,'Contraseña');assert.equal(field.type,'password');assert.equal(button.hidden,false);assert.equal(button.type,'button');
 field.value='Fictional test password';button.click();assert.equal(field.type,'text');assert.equal(button.getAttribute('aria-pressed'),'true');assert.equal(field.value,'Fictional test password');
 login.dispatchEvent(new login.Event('pageshow'));assert.equal(field.type,'password');assert.equal(button.getAttribute('aria-pressed'),'false');assert.equal(d.querySelectorAll('[data-password-toggle]').length,1);
 button.click();const form=field.form,submit=form.querySelector('[type=submit]');form.addEventListener('submit',e=>e.preventDefault(),{once:true});form.dispatchEvent(new login.SubmitEvent('submit',{bubbles:true,cancelable:true,submitter:submit}));assert.equal(field.type,'password');assert.equal(submit.disabled,false);
 assert.equal(login.localStorage.length,0);assert.equal(login.sessionStorage.length,0);
 assert.equal(d.querySelector('.access-choice').getAttribute('href'),'/register');assert.equal(d.querySelectorAll('.access-choice').length,2);
 const a=await owner(w,'Acceso de prueba',1);
 const account=render((await a.client.get('/account')).body),ad=account.document;
 assert.equal(ad.querySelectorAll('[data-password-toggle]').length,3);for(const field of ad.querySelectorAll('.password-control input')){assert.equal(field.type,'password');assert.ok(field.labels.length);}
 const nav=render((await a.client.get('/home')).body),nd=nav.document,input=nd.querySelector('[data-nav-search]');let chosen=null;
 const chrome=nd.querySelector('.workspace-chrome');
 assert.equal(chrome.querySelectorAll('[data-task-entry]').length,1);
 assert.equal(chrome.querySelector('.menu-toggle').getAttribute('aria-controls'),chrome.querySelector('nav').id);
 assert.equal(chrome.querySelector('.account-link').getAttribute('href'),'/account');
 assert.equal(chrome.querySelector('.brand-context').textContent,'Acceso de prueba');
 const dock=nd.querySelector('.mobile-shortcuts');
 assert.equal(Number(dock.dataset.count),dock.querySelectorAll('a').length);
 assert.equal(dock.querySelector('a[aria-current="page"]').getAttribute('href'),'/home');
 nd.addEventListener('click',event=>{const link=event.target.closest('a');if(link){chosen=link.getAttribute('href');event.preventDefault();}});
 input.value='equipos';input.dispatchEvent(new nav.Event('input'));input.dispatchEvent(new nav.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.equal(nd.activeElement.getAttribute('href'),'/team');input.focus();input.dispatchEvent(new nav.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.equal(chosen,'/team');
 chosen=null;input.value='inexistente';input.dispatchEvent(new nav.Event('input'));input.dispatchEvent(new nav.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.equal(chosen,null);input.dispatchEvent(new nav.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(input.value,'');assert.equal(nd.activeElement,input);
 const quick=render((await a.client.get('/home')).body),qd=quick.document,events=[];
 quick.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 quick.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new quick.Event('close'));};
 quick.HTMLElement.prototype.scrollIntoView=function(){};
 quick.fetch=async(path,options)=>{
   events.push(path);
   const {headers,body}=options;
   const reply=body?await a.client.post(path,Object.fromEntries(body),{headers}):await a.client.get(path,{headers});
   return {ok:reply.status===200,json:async()=>JSON.parse(reply.body)};
 };
 const until=async predicate=>{
   for(let n=0;n<100;n++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}
   assert.fail('El buscador no alcanzó el estado esperado');
 };
 initWorkspaceTasks(quick);
 qd.body.dispatchEvent(new quick.KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true,cancelable:true}));
 await until(()=>qd.querySelector('#qt-items li'));
 const picker=qd.querySelector('#quick-tasks'),fieldQuick=picker.querySelector('input');
 assert.ok(picker.open);
 assert.equal(qd.activeElement,fieldQuick);
 fieldQuick.value='equípo';fieldQuick.dispatchEvent(new quick.Event('input'));
 assert.equal(qd.querySelectorAll('#qt-items li').length,1);
 assert.equal(qd.querySelector('#qt-items a').getAttribute('href'),'/team');
 qd.querySelector('#qt-items .qt-pin').click();
 await until(()=>qd.querySelector('.personal-links a[href="/team"]'));
 qd.querySelector('#qt-items .qt-pin').click();
 await until(()=>!qd.querySelector('.personal-links a[href="/team"]'));
 fieldQuick.dispatchEvent(new quick.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.ok(!picker.open);
 assert.equal(fieldQuick.value,'');
 assert.deepEqual(events,['/actions?view=quick','/actions/pins?view=quick','/actions/pins?view=quick']);
 assert.equal(quick.location.href,'https://lumina.test/login');
 const directory=render((await a.client.get('/actions?q=revisar')).body),doc=directory.document,query=doc.querySelector('#task-query');
 initWorkspaceTasks(directory);
 const visibleKeys=()=>[...doc.querySelectorAll('[data-task]:not([hidden])')].map(row=>row.dataset.task);
 const type=value=>{query.value=value;query.dispatchEvent(new directory.Event('input',{bubbles:true}));};
 type('revisar un vídeo');assert.deepEqual(visibleKeys(),['review']);assert.match(directory.location.search,/q=revisar/);
 const pinFields=doc.querySelector('#task-review form').elements;assert.equal(pinFields.q.value,'revisar un vídeo');
 doc.querySelector('[data-task-filter=account]').click();assert.deepEqual(visibleKeys(),[]);assert.equal(doc.querySelector('[data-task-empty]').hidden,false);
 type('');assert.ok(visibleKeys().includes('payments'));assert.equal(pinFields.group.value,'account');
 doc.querySelector('[data-task-filter=pinned]').click();assert.match(doc.querySelector('[data-task-empty] h2').textContent,/atajos/);
 doc.querySelector('[data-task-filter=""]').click();
 const shortcut=new directory.KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true,cancelable:true});
 doc.body.dispatchEvent(shortcut);assert.equal(doc.activeElement,query);assert.equal(shortcut.defaultPrevented,true);
 const editing=new directory.KeyboardEvent('keydown',{key:'k',metaKey:true,bubbles:true,cancelable:true});
 query.dispatchEvent(editing);assert.equal(editing.defaultPrevented,false);
 type('mi cuenta');assert.equal(visibleKeys()[0],'profile');assert.equal(doc.querySelector('[data-task-count]').textContent.includes('tarea'),true);
 let destination='';
 doc.addEventListener('click',event=>{const link=event.target.closest('.task-destination');if(link){event.preventDefault();destination=link.getAttribute('href');}});
 type('revisar un vídeo');query.dispatchEvent(new directory.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
 assert.equal(doc.activeElement.getAttribute('href'),'/content?view=reviews');query.focus();
 query.dispatchEvent(new directory.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));assert.equal(destination,'/content?view=reviews');
 assert.deepEqual(errors,[]);console.log('LUMINA_NAVIGATION_DOM_PASS');
}finally{for(const close of cleanup.reverse())await close();}

// Exercise real portal routes against disposable in-memory data only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {agency,owner,portal,planConsent} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {dateAt,plus} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],errors=[],directory=process.env.LUMINA_UI_EVIDENCE;
const publicSite='https://negocio.example.test',embedHost='https://widget.example.test';
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
try{
  const world=await portal({after:f=>cleanup.push(f)},undefined,{},{
    assistant:{aiReady:true,metaReady:true,answer:async()=>({answer:'Consulta al equipo.'})}
  });
  const {db,origin}=world,admin=await agency(world),{id,client}=await owner(world,'Café del Patio',600);
  for(const [user,path,data] of [
    [client,'/services/activate',{service:'AI'}],
    [client,'/assistant/profile',{revision:'1',offering:'Café americano | $2',details:'Abierto todos los días.'}],
    [admin,'/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'}]
  ])assert.equal((await user.post(path,data)).status,303,path);
  const consent=await planConsent(client,'/assistant/web');
  assert.ok(consent.fingerprint);
  assert.equal((await client.post('/assistant/web',{action:'enable',origin:publicSite,version:'0',...consent})).status,303);
  const now=Math.floor(Date.now()/1000);
  db.run(`UPDATE assistant_profiles SET connected=1,display_phone='+12025550101',phone_id='401',waba_id='201',
    sealed_token='fixture',linked_at=? WHERE company_id=?`,now,id);
  {
    const line=await planConsent(client,'/assistant');
    assert.ok(line.fingerprint);
    const revision=db.get("SELECT revision FROM assistant_profiles WHERE company_id=?",id).revision;
    assert.equal((await client.post('/assistant/replies',{mode:'on',revision:String(revision),...line})).status,303);
  }
  const thread=db.get("INSERT INTO assistant_threads(company_id,phone_id,peer,last_in,human) VALUES(?,'401','593000000099',?,1) RETURNING id",id,now).id;
  db.run("INSERT INTO assistant_pauses VALUES(?,'person',?)",thread,now);
  const incoming=(key,body)=>db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'CUSTOMER',?,?,'HELD')",thread,key,body,now);
  incoming('q-1','Necesito hablar con un asesor para el viernes.');
  const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'es-EC',timezoneId:'America/Guayaquil',serviceWorkers:'block',reducedMotion:'reduce'});
  const [name,value]=client.cookie.split('=');
  await ctx.addCookies([{url:origin,name,value}]);
  let embed='',lose=true,attempts=[],holdSend=null;
  const checks=[];
  let delayNext=false,delayed=null;
  ctx.on('page',p=>p.on('pageerror',err=>errors.push(err.message)));
  await ctx.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===publicSite)return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="es"><body>${embed}</body></html>`});
    // Use two HTTPS test origins in the browser. Only the harness proxies
    // the fictitious widget host to the in-memory loopback server.
    if(url.origin===embedHost){
      const send=request.method()==='POST';
      const headers={referer:request.headers().referer||'', 'accept-encoding':'identity'};
      if(send){
        assert.equal(request.headers().origin,embedHost);
        headers.origin=origin;
        headers['content-type']='application/json';
      }
      if(send&&request.postDataJSON().action==='send'&&holdSend){
        const gate=holdSend;
        holdSend=null;
        if(await gate(request.postDataJSON()))return route.abort('failed');
      }
      // The transport disappears before the answer is committed. Deliver
      // the original request to the isolated server after its first receipt.
      if(send&&request.postDataJSON().action==='send'&&delayNext){
        delayNext=false;
        const payload=request.postData();
        attempts.push(request.postDataJSON().message);
        delayed=async()=>{
          const result=await fetch(origin+url.pathname+url.search,{method:'POST',headers,body:payload,redirect:'manual'});
          assert.equal(result.status,200);
          await result.arrayBuffer();
        };
        return route.abort('failed');
      }
      const response=await fetch(origin+url.pathname+url.search,{method:request.method(),headers,
        body:send?request.postData():undefined,redirect:'manual'});
      if(send&&request.postDataJSON().action==='send'){
        attempts.push(request.postDataJSON().message);
        if(lose){
          lose=false;
          // The answer is stored, but the visitor loses the response.
          assert.equal(response.status,200);
          await response.arrayBuffer();
          return route.abort('failed');
        }
      }
      if(send&&request.postDataJSON().receipt){
        const check=request.postDataJSON();
        assert.deepEqual(Object.keys(check).sort(),['action','after','receipt','token']);
        assert.equal(check.action,'updates');
        checks.push(check.receipt);
        if(delayed){
          assert.equal(check.receipt,attempts.at(-1));
          assert.equal((await response.clone().json()).received,false);
          await delayed();delayed=null;
        }
      }
      const reply=Object.fromEntries(response.headers);
      delete reply['transfer-encoding'];
      return route.fulfill({status:response.status,headers:reply,body:Buffer.from(await response.arrayBuffer())});
    }
    if(url.origin!==origin){errors.push('Unexpected external request');return route.abort();}
    return route.continue();
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(9000);
  async function open(path){
    const response=await page.goto(origin+path);
    assert.equal(response.status(),200,path);
  }
  async function shot(label,tab=page){
    await tab.waitForLoadState('load');
    const overflow=await tab.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1?null:{
      viewport:innerWidth,width:document.documentElement.scrollWidth,
      nodes:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+1||
        el.clientWidth&&el.scrollWidth>el.clientWidth+1&&getComputedStyle(el).overflowX==='visible')
        .slice(0,14).map(el=>[el.tagName,String(el.className).slice(0,45),Math.round(el.getBoundingClientRect().right),el.scrollWidth])
    });
    assert.equal(overflow,null,label+' '+JSON.stringify(overflow));
    if(directory){
      await mkdir(directory,{recursive:true});
      await tab.screenshot({path:directory+'/'+label+'.png',animations:'disabled'});
    }
  }
  await open('/assistant');
  await page.getByText('Configurar reservas',{exact:true}).first().waitFor();
  const pause=page.getByRole('button',{name:'Pausar respuestas',exact:true});
  assert.ok(!await pause.isVisible());
  await page.getByText('Pausa y conexión',{exact:true}).click();
  assert.ok(await pause.isVisible());
  await page.getByText('Pausa y conexión',{exact:true}).click();
  assert.ok(await page.locator('.ai-actions a[href="#consulta"]').isVisible());
  assert.equal(await page.locator('.ai-book-types a').count(),3);
  await shot('asistente');
  const setup=page.locator('#booking-settings');
  const signed=db.get('SELECT count(*) n FROM assistant_agreements').n;
  for(const [type,title] of [['slot','Citas'],['night','Noches'],['party','Personas']]){
    await page.locator('.ai-book-types').getByText(title,{exact:true}).click();
    assert.equal(await setup.locator('[name=kind]:checked').inputValue(),type);
    assert.equal(await setup.locator('[name=capacity]').inputValue(),'');
    assert.equal(db.get('SELECT count(*) n FROM agenda_resources').n,0);
    assert.equal(db.get('SELECT count(*) n FROM assistant_agreements').n,signed);
    if(type!=='party')await open('/assistant');
  }
  await setup.locator('[name=capacity]').fill('5');
  await setup.locator('[name=duration]').fill('60');
  await setup.getByRole('button',{name:'Todos los días'}).click();
  await setup.locator('[data-from]').fill('09:00');
  await setup.locator('[data-to]').fill('12:00');
  await setup.locator('[name=mode]').selectOption('review');
  await setup.getByText('Revisar mi semana',{exact:true}).click();
  const week=setup.locator('[data-slots] li');
  assert.equal(await week.count(),7);
  assert.match(await week.first().innerText(),/Último inicio · 11:00/);
  assert.match(await setup.locator('[data-rule]').innerText(),/5 personas a la vez/);
  assert.equal(db.get('SELECT count(*) n FROM agenda_resources').n,0);
  await shot('horario');
  await setup.getByRole('button',{name:'Guardar configuración'}).click();
  await page.getByText('Ver disponibilidad guardada',{exact:true}).waitFor();
  await page.getByText('Ver disponibilidad guardada',{exact:true}).click();
  await page.locator('input[name=date]').fill(plus(dateAt(),1));
  await page.locator('input[name=units]').fill('4');
  await page.getByRole('button',{name:'Consultar cupos'}).click();
  await page.locator('.ag-openings').waitFor();
  assert.equal(await page.locator('.ag-openings a').count(),5);
  assert.ok(page.url().endsWith('#openings'));
  await page.locator('.ag-tabs summary').getByText('Disponibilidad',{exact:true}).waitFor();
  assert.equal(await page.locator('.ag-tabs [aria-current]').textContent(),'Disponibilidad');
  assert.ok(await page.locator('.ag-openings a').first().evaluate(node=>node.getBoundingClientRect().bottom<=innerHeight));
  await shot('cupos');
  await page.locator('.ag-openings a').first().click();
  await page.locator('[action="/bookings/create"]').waitFor();
  assert.equal(await page.locator('[action="/bookings/create"] [name=units]').inputValue(),'4');
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,0);
  await open('/assistant/threads');
  const shortcut=page.locator('.mobile-shortcuts [aria-current="location"]');
  assert.equal(await shortcut.getAttribute('href'),'/services');
  await page.locator('[name=q]').fill('593 00');
  await page.locator('.ia-filters').getByRole('button',{name:'Buscar'}).click();
  await page.locator('.ia-peer').click();
  await page.locator('.ia-answer').waitFor();
  assert.equal(await page.locator('link[href*="/assets/inbox.css"]').count(),0);
  await shot('whatsapp');
  assert.equal(await shortcut.getAttribute('href'),'/services');
  assert.ok(!await page.locator('.ia-list').isVisible());
  assert.match(await page.locator('[data-ia-until]').innerText(),/Tiempo para responder/);
  await page.locator('.ia-up').click();
  assert.equal(new URL(page.url()).searchParams.get('q'),'593 00');
  await page.locator('.ia-peer').click();
  const keep=async(selector,body)=>{
    const field=page.locator(selector+' textarea');
    await field.waitFor();
    await page.waitForLoadState('load');
    await field.fill('   ');
    assert.ok(!await field.evaluate(el=>el.checkValidity()));
    await field.fill(body);
    await page.getByRole('button',{name:'Devolver a la IA'}).click();
    const stay=page.getByRole('button',{name:'Seguir escribiendo'});
    assert.ok(await stay.isVisible());
    assert.ok(await stay.evaluate(el=>el===document.activeElement));
    await stay.click();
    assert.equal(await field.inputValue(),body);
    assert.ok(await field.evaluate(el=>el===document.activeElement));
  };
  await keep('.ia-answer','Respuesta pendiente');
  assert.equal(db.get('SELECT human FROM assistant_threads WHERE id=?',thread).human,1);
  incoming('q-2','¿También el jueves?');
  await page.getByRole('button',{name:'Enviar por WhatsApp'}).click();
  await page.getByText(/El chat cambió/).waitFor();
  assert.equal(await page.locator('.ia-answer textarea').inputValue(),'Respuesta pendiente');
  const recovered=page.locator('dialog.discard-sheet[open]');
  const protectedText=()=>page.evaluate(()=>{
    const leave=new Event('beforeunload',{cancelable:true});
    window.dispatchEvent(leave);
    return leave.defaultPrevented;
  });
  assert.equal(await protectedText(),true);
  await page.locator('.ia-up').click();
  await recovered.waitFor();
  assert.ok(!(await recovered.innerText()).includes('Respuesta pendiente'));
  await recovered.locator('[data-keep-editing]').click();
  assert.equal(await page.locator('.ia-answer textarea').inputValue(),'Respuesta pendiente');
  assert.equal(await protectedText(),true);
  assert.equal(db.get("SELECT count(*) n FROM assistant_messages WHERE source='TEAM'").n,0);
  await page.locator('.mf-toggle').click();
  await page.locator('.mf-query').fill('TAMBIEN');
  assert.equal(await page.locator('.mf-match').innerText(),'También');
  await shot('whatsapp-search');
  await page.locator('.ia-answer textarea').fill('');
  assert.equal(await protectedText(),false);
  await open('/assistant/web');
  const receipt=page.locator('#web-receipt');
  await receipt.getByText('Comprueba la instalación').waitFor();
  const verify=receipt.getByRole('button',{name:'Comprobar recepción'});
  const opened=await page.evaluate(()=>performance.timeOrigin);
  const checkReceipt=async()=>{
    const [response]=await Promise.all([page.waitForResponse(res=>res.url().includes('install=check')),verify.click()]);
    assert.equal(response.status(),200);
    assert.ok(!response.request().isNavigationRequest());
    assert.equal(await page.evaluate(()=>performance.timeOrigin),opened);
  };
  await checkReceipt();
  await receipt.getByText('Aún no recibimos un mensaje web').waitFor();
  await receipt.locator('summary').click();
  assert.ok(await receipt.getByText(/incluido/).isVisible());
  await receipt.locator('summary').click();
  await page.getByText('Cambiar el dominio',{exact:true}).click();
  const host=page.locator('.site-config [name=origin]'),use=page.locator('[data-use-domain]');
  await host.fill('https://demo:oculto@ejemplo.test/privado');
  assert.ok(await use.isHidden());
  assert.ok(!await host.evaluate(el=>el.checkValidity()));
  assert.ok(!/oculto|privado/.test(await page.locator('.web-check').innerText()));
  await host.fill('casa.example.test/oferta?q=privado');
  assert.equal(await use.innerText(),'Usar https://casa.example.test');
  await use.click();
  assert.equal(await host.inputValue(),'https://casa.example.test');
  assert.ok(await page.locator('#widget-code').isHidden());
  assert.ok(await receipt.isHidden());
  await page.locator('[data-reset-domain]').click();
  assert.equal(await host.inputValue(),publicSite);
  assert.ok(await page.locator('#widget-code').isVisible());
  assert.ok(!(await page.locator('#widget-code').inputValue()).includes('whatsapp='));
  assert.ok(await page.locator('#widget-whatsapp').isHidden());
  assert.equal(db.get('SELECT version FROM assistant_web_sites').version,1);
  const launch=page.locator('[data-open-preview]:visible');
  const demo=page.locator('#web-demo');
  const sample=demo.locator('.chat-sample');
  const openDemo=async (both)=>{
    await launch.click();
    await sample.waitFor();
    assert.equal(await demo.locator('#demo-name').textContent(),both?'Chat + WhatsApp':'Solo chat');
    assert.equal(await demo.locator('.jump').isVisible(),both);
    assert.equal(await demo.locator('.reserve').isVisible(),both);
    assert.ok(await demo.locator('.web-sample').evaluate(el=>el.inert));
    assert.ok(await demo.locator('[data-demo-close]').evaluate(button=>{
      const range=document.createRange();range.selectNodeContents(button);
      return range.getClientRects().length===1 && button.clientWidth>=button.scrollWidth;
    }));
    assert.equal(await demo.locator('a[href],script,form,[data-session],iframe').count(),0);
    assert.equal(await sample.locator('.starters button').count(),3);
    assert.equal(await sample.evaluate(el=>el.clientWidth),await sample.evaluate(el=>el.scrollWidth));
    await shot('preview-'+(both?'both':'chat'));
    await page.keyboard.press('Escape');
    await demo.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.activeElement.hasAttribute('data-open-preview'));
  };
  assert.equal(db.get('SELECT COUNT(*) AS n FROM assistant_web_messages').n,0);
  await openDemo(false);
  await page.getByRole('button',{name:'Chat + WhatsApp',exact:true}).click();
  await page.setViewportSize({width:320,height:568});
  await openDemo(true);
  await page.setViewportSize({width:390,height:844});
  assert.equal(db.get('SELECT COUNT(*) AS n FROM assistant_web_messages').n,0);
  assert.ok(await page.locator('#widget-code').isHidden());
  assert.ok(await page.locator('#widget-whatsapp').isVisible());
  embed=await page.locator('#widget-whatsapp').inputValue();
  assert.ok(embed.includes(origin+'/chat/')&&embed.includes('?whatsapp='));
  embed=embed.replace(origin,embedHost);
  const site=await ctx.newPage();
  site.setDefaultTimeout(9000);
  await site.goto(publicSite);
  const widget=site.frameLocator('iframe');
  await widget.getByRole('link',{name:/Abrir WhatsApp/}).waitFor();
  const startBooking=widget.getByRole('link',{name:/Reservar por WhatsApp/});
  assert.equal(await startBooking.getAttribute('href'),'https://wa.me/12025550101?text=Quiero%20reservar');
  assert.equal(await startBooking.getAttribute('rel'),'noopener noreferrer');
  assert.equal(await startBooking.getAttribute('target'),'_blank');
  assert.ok((await startBooking.boundingBox()).height>=44);
  assert.equal(db.get('SELECT count(*) n FROM agenda_bookings').n,0);
  await shot('widget',site);
  const writing=widget.getByRole('textbox',{name:'Tu mensaje'}),reading=widget.getByRole('log');
  for(const width of [280,290,320,390,460]){
    await site.setViewportSize({width:width+16,height:640});
    await site.emulateMedia({colorScheme:width<340?'dark':'light'});
    const box=await reading.evaluate(el=>{
      const submit=document.querySelector('form button').getBoundingClientRect();
      return {area:el.clientHeight,spill:document.body.scrollWidth-document.body.clientWidth,
        action:submit.right<=innerWidth&&submit.height>=44,private:document.querySelector('a[href="/privacy"]').getBoundingClientRect().bottom<=innerHeight};
    });
    assert.ok(box.area>260&&box.spill<=1&&box.action&&box.private,JSON.stringify({width,...box}));
  }
  await site.setViewportSize({width:320,height:640});
  await writing.fill('¿Tienen');
  await writing.press('Shift+Enter');
  assert.equal(await writing.inputValue(),'¿Tienen\n');
  await writing.press('End');
  assert.equal(attempts.length,0);
  await writing.fill('');
  await widget.getByRole('button',{name:'Hablar con el equipo'}).click();
  await writing.press('Enter');
  await widget.getByRole('button',{name:'Reintentar'}).click();
  await widget.locator('.visitor').waitFor();
  assert.equal(attempts.length,2);assert.equal(attempts[0],attempts[1]);
  assert.equal(db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='visitor'").n,1);
  await shot('widget-activo',site);
  await page.bringToFront();
  await checkReceipt();
  await receipt.getByText('Mensaje recibido',{exact:true}).waitFor();
  assert.equal(await receipt.locator('time').count(),1);
  await receipt.getByRole('link',{name:'Ver conversación'}).click();
  await page.locator('.web-transcript').waitFor();
  await open('/assistant/web?status=team');
  await page.locator('.web-row').click();
  await page.locator('.web-transcript').waitFor();
  await shot('web');
  assert.ok(!await page.locator('#conversaciones').isVisible());
  await page.locator('.web-back').click();
  assert.equal(new URL(page.url()).searchParams.get('status'),'team');
  await page.locator('.web-row').click();
  await keep('.web-answer','Aquí estamos para ayudarte.\n'+'Estas son las alternativas que tenemos para tu consulta. '.repeat(21));
  await page.getByRole('button',{name:'Enviar respuesta'}).click();
  await widget.getByText('Aquí estamos para ayudarte.',{exact:false}).waitFor({timeout:21000});
  const firstLine=await reading.evaluate(el=>el.querySelector('.team').getBoundingClientRect().top-el.getBoundingClientRect().top);
  assert.ok(firstLine>=0&&firstLine<22,'inicio de la respuesta larga '+firstLine);
  await reading.evaluate(el=>el.scrollTop=0);
  await page.locator('.web-answer textarea').fill('Te esperamos.');
  await page.getByRole('button',{name:'Enviar respuesta'}).click();
  const unseen=widget.getByRole('button',{name:/1 mensaje nuevo/});
  await unseen.waitFor({timeout:21000});
  assert.equal(await reading.evaluate(el=>el.scrollTop),0);
  await unseen.click();
  assert.ok(await unseen.isHidden());
  assert.ok(await reading.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<2&&el===document.activeElement));
  assert.ok((await widget.getByRole('link',{name:/Abrir WhatsApp/}).getAttribute('href')).endsWith('/12025550101'));
  assert.equal(db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='visitor'").n,1);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
  // The response is lost after storage. Recovery may read a receipt, never
  // retransmit text, clear a later draft or start an appointment.
  await site.bringToFront();
  const total=()=>db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='visitor'").n;
  const composer=widget.locator('form button');
  await ctx.setOffline(true);
  await widget.getByText(/Sin conexión/).waitFor();
  assert.ok(await composer.isDisabled());
  await writing.fill('Texto sin conexión');
  await writing.press('Enter');
  assert.equal(await writing.inputValue(),'Texto sin conexión');
  assert.equal(attempts.length,2);
  await ctx.setOffline(false);
  await widget.getByRole('button',{name:'Enviar',exact:true}).waitFor();
  assert.equal(await writing.inputValue(),'Texto sin conexión');
  assert.equal(attempts.length,2);
  lose=true;
  await writing.fill('¿Abren los sábados?');
  await writing.press('Enter');
  await widget.getByRole('button',{name:'Reintentar'}).waitFor();
  assert.equal(total(),2);
  await ctx.setOffline(true);
  await widget.getByText(/Sin conexión/).waitFor();
  await writing.fill('Borrador posterior');
  await ctx.setOffline(false);
  await widget.getByText(/Mensaje recibido/).waitFor();
  assert.equal(await writing.inputValue(),'Borrador posterior');
  assert.equal(await widget.locator('.visitor').count(),2);
  assert.equal(attempts.length,3);
  assert.deepEqual(checks,[attempts.at(-1)]);
  assert.equal(total(),2);
  lose=true;
  await writing.press('Enter');
  await widget.getByRole('button',{name:'Reintentar'}).waitFor();
  await widget.getByText(/Mensaje recibido/).waitFor({timeout:16000});
  assert.equal(await writing.inputValue(),'');
  assert.equal(await widget.locator('.visitor').count(),3);
  assert.equal(attempts.length,4);
  assert.deepEqual(checks,attempts.slice(-2));
  assert.equal(total(),3);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
  await shot('widget-recuperado',site);
  // Keep the editor available even if a response takes a long time. Only
  // a button or Enter may submit the new draft. A receipt is read-only.
  const hold=async(text,drop=false)=>{
    let release,started;
    const sent=new Promise(resolve=>{started=resolve;});
    const gate=new Promise(resolve=>{release=resolve;});
    holdSend=async request=>{
      assert.equal(request.body,text);
      assert.deepEqual(Object.keys(request).sort(),['action','after','body','message','token']);
      started(request.message);
      await gate;
      return drop;
    };
    await writing.fill(text);
    await writing.press('Enter');
    const message=await sent;
    const waiting=widget.locator('.sending-message');
    await waiting.getByText('Tú · Enviando…').waitFor();
    assert.equal(await waiting.evaluate(e=>e.childNodes[1].textContent),text);
    assert.ok(await writing.isEditable());
    assert.ok(await composer.isDisabled());
    assert.equal(await writing.inputValue(),'');
    return {release,message};
  };
  const repeat='¿Puedo pasar el viernes?';
  let turn=await hold(repeat);
  await writing.fill(repeat);
  await writing.press('Enter');
  assert.equal(await writing.inputValue(),repeat);
  assert.equal(attempts.length,4);
  assert.equal(total(),3);
  turn.release();
  await widget.locator('.visitor').nth(3).waitFor();
  assert.equal(await widget.locator('.sending-message').count(),0);
  assert.equal(await writing.inputValue(),repeat);
  assert.equal(attempts.length,5);
  assert.equal(total(),4);
  await site.setViewportSize({width:296,height:610});
  await site.emulateMedia({colorScheme:'dark'});
  const draft='Mi segunda pregunta sigue aquí';
  delayNext=true;
  const initialChecks=checks.length;
  turn=await hold('Otro día también me sirve');
  await writing.fill(draft);
  turn.release();
  const again=widget.getByRole('button',{name:'Reintentar anterior',exact:true});
  await again.waitFor();
  assert.equal(await writing.inputValue(),draft);
  assert.ok(await again.evaluate(e=>e.getBoundingClientRect().height>=44&&document.body.scrollWidth<=innerWidth+1));
  await widget.getByText(/Mensaje recibido/).waitFor({timeout:30000});
  assert.equal(checks.at(-1),turn.message);
  assert.deepEqual(checks.slice(initialChecks),[turn.message,turn.message]);
  assert.equal(delayed,null);
  assert.equal(await writing.inputValue(),draft);
  assert.equal(attempts.length,6);
  assert.equal(await widget.locator('.visitor').count(),5);
  assert.equal(total(),5);
  // This one never reached the app. Retry explicitly without overwriting
  // the second draft, even if the network returns before the next click.
  turn=await hold('¿Podría ser a las diez?',true);
  await writing.fill(draft);
  turn.release();
  await again.waitFor();
  assert.equal(total(),5);
  await again.click();
  await widget.locator('.visitor').nth(5).waitFor();
  assert.equal(await writing.inputValue(),draft);
  assert.equal(attempts.length,7);
  assert.equal(attempts.at(-1),turn.message);
  assert.equal(total(),6);
  assert.equal(await widget.locator('.sending-message').count(),0);
  assert.equal(db.get('SELECT count(*) n FROM agenda_exports').n,0);
  // The agent still has the original transcript. Preserve its reply if a
  // later visitor message, then an answer in progress, blocks submission.
  await page.bringToFront();
  const held='Mi respuesta pendiente en la web';
  const chatKey=await page.locator('.web-answer [name=chat]').inputValue();
  const answers=()=>db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='team'").n;
  const beforeAnswers=answers();
  await page.locator('.web-answer textarea').fill(held);
  await page.locator('.web-answer [type=submit]').click();
  await page.getByText(/El chat cambió/).waitFor();
  assert.equal(await page.locator('.web-answer textarea').inputValue(),held);
  assert.equal(await protectedText(),true);
  assert.equal(answers(),beforeAnswers);
  db.run("UPDATE assistant_web_threads SET lease='fixture',lease_until=? WHERE id=?",Math.floor(Date.now()/1000)+90,chatKey);
  await page.locator('.web-answer [type=submit]').click();
  const heldText=page.locator('#mensajes textarea[name=draft][readonly]');
  await heldText.waitFor();
  assert.equal(await heldText.inputValue(),held);
  assert.equal(await protectedText(),true);
  assert.equal(answers(),beforeAnswers);
  assert.equal(new URL(page.url()).searchParams.get('chat'),chatKey);
  await page.locator('.web-back').click();
  await recovered.waitFor();
  await recovered.locator('[data-keep-editing]').click();
  assert.equal(await heldText.inputValue(),held);
  await page.locator('.web-back').click();
  await recovered.waitFor();
  await recovered.locator('[data-confirm-discard]').click();
  await page.waitForURL(u=>u.pathname==='/assistant/web'&&!u.searchParams.has('chat'));
  await page.locator('.web-modes:visible').waitFor();
  db.run('UPDATE assistant_web_threads SET lease=NULL,lease_until=0 WHERE id=?',chatKey);
  for(const width of [320,1366]){
    await page.setViewportSize({width,height:860});
    await page.emulateMedia({colorScheme:width===320?'dark':'light'});
    for(const [label,path] of Object.entries({whatsapp:'/assistant/threads/'+thread,web:'/assistant/web?status=team',agenda:'/bookings?tab=availability&date='+plus(dateAt(),1),ia:'/assistant'})){
      await open(path);await shot(label+'-'+width);
    }
  }
  await page.bringToFront();
  await page.clock.install();
  db.run('UPDATE assistant_threads SET last_in=? WHERE id=?',Math.floor(Date.now()/1000)-86300,thread);
  await open('/assistant/threads/'+thread);
  await page.locator('.ia-answer textarea').fill('No borrar');
  assert.equal(await page.locator('[data-ia-until]').getAttribute('data-urgent'),'true');
  await page.clock.fastForward(110000);
  assert.ok(await page.locator('.ia-answer button').isDisabled());
  assert.equal(await page.locator('.ia-answer textarea').inputValue(),'No borrar');
  assert.equal(db.get("SELECT count(*) n FROM assistant_messages WHERE source='TEAM'").n,0);
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=ATTENTION_CHANNELS_BROWSER_PASS');
}finally{
  await browser.close();
  for(const clean of cleanup.reverse())await clean();
}

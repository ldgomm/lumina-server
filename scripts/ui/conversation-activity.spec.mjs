import assert from 'node:assert/strict';
import {planConsent} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {workspaceBrowser} from './workspace-browser.mjs';
import {readable} from './render-contrast.mjs';
import {saveResource,dateAt,midnight,plus} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';

await workspaceBrowser(async({world,business,agencyUser,actor,page,ctx,resize,theme,visit,fit})=>{
  const {id,client}=business,{db}=world;
  const service=(url,data)=>client.post(url,data).then(res=>assert.equal(res.status,303,url));
  await service('/assistant/profile',{revision:'1',offering:'Café americano | $2\nCafé con leche | $3\nCapuchino | $4',details:'Abierto todos los días.'});
  assert.equal((await agencyUser.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  const consent=await planConsent(client,'/assistant/web');
  assert.ok(consent.fingerprint);
  await service('/assistant/web',{action:'enable',origin:'https://cafe.example.test',version:'0',...consent});
  const now=Math.floor(Date.now()/1000);
  db.run("UPDATE assistant_profiles SET connected=1,display_phone='+12025550101',phone_id='401',waba_id='201',sealed_token='fixture',linked_at=? WHERE company_id=?",now,id);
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
  incoming('q-2','Busco una mesa para 4 a las 14:00, ¿hay cupo?');

  await resize(320,690);
  await visit('/help');
  const helper=page.locator('.help-filter input');
  await helper.fill('chats con reloj');
  await helper.press('Enter');
  await page.locator('.help-topic[open] a[href="/assistant/threads?status=team"]').click();
  await page.waitForURL('**/assistant/threads?status=team');
  await page.keyboard.press('Control+k');
  const palette=page.locator('#quick-tasks');
  await palette.locator('input').fill('chats con reloj');
  await palette.locator('[data-key=whatsapp-team]').waitFor();
  await page.keyboard.press('Escape');
  await visit('/assistant/threads?status=team&q=59300');
  const returns=page.getByRole('navigation',{name:'Vuelta a la IA'});
  await returns.getByRole('link',{name:'Manual 1'}).click();
  await page.waitForURL('**/threads?status=manual&q=59300#conversaciones');
  await readable(page,'.ia-return .ia-modes [aria-current]');
  assert.ok(await returns.locator('a').evaluateAll(all=>all.length===2&&all.every(a=>a.clientHeight>=42)));
  await fit();
  await page.locator('.ia-peer').click();
  await page.locator('.ia-return-explain').waitFor();
  assert.match(await page.locator('.ia-return-explain').innerText(),/El cliente pidió una persona/);
  assert.equal(await page.locator('.ia-answer').getAttribute('action'),'/assistant/thread?status=manual&q=59300#mensajes');
  await visit('/assistant/threads?status=timed&q=59300');
  await page.getByText('No hay conversaciones con esos filtros.',{exact:true}).waitFor();
  await fit();

  const webId=crypto.randomUUID();
  db.run('INSERT INTO assistant_web_threads(id,company_id,web_version,revision,expires,last_at,human) VALUES(?,?,1,0,?,?,1)',webId,id,now+3600,now);
  const visitorMsg=(key,body)=>{
   db.run("INSERT INTO assistant_web_messages(thread_id,author,body,sent,message_id) VALUES(?,'visitor',?,?,?)",webId,body,now,key);
   db.run("UPDATE assistant_web_threads SET revision=revision+1 WHERE id=?",webId);
  }
  visitorMsg('w1','Necesito hablar con una persona.');
  visitorMsg('w2','Hola, ¿puedo reservar una mesa para el viernes?');
  await visit('/services');
  assert.equal(await page.locator('.sc-jump').count(),0,'Los dos canales de IA no crean pagos.');
  // Keep the contrast check for a real amount, on a separate fictional Maps order.
  const review=await client.get('/plans/service?area=MAPS&months=1');
  assert.equal(review.status,200);
  const fields=Object.fromEntries([...review.body.matchAll(/name="(area|months|quantity|request_key|fingerprint)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  assert.ok(fields.request_key&&fields.fingerprint);
  await service('/plans/service',{...fields,consent:'yes',brief:'Perfil del negocio ficticio en Maps.'});
  await visit('/services');
  assert.doesNotMatch(await page.locator('.sc-jump').innerText(),/Lúmina IA/);
  await theme('light','glass');
  await readable(page,'.sc-jump strong');
  await theme('dark','tinted');
  // The two inboxes do not load the stylesheet for an open conversation.
  for(const path of ['/assistant/threads','/assistant/web']){
    await visit(path);
    await readable(page,'.conversation-refresh');
    assert.ok((await page.locator('.conversation-refresh').first().boundingBox()).height>=44);
  }
  const pulse=()=>page.evaluate(()=>window.dispatchEvent(new Event('online')));
  const check=async()=>{
    const done=page.waitForResponse(r=>r.request().headers()['x-lumina-activity']?.startsWith('check '));
    await pulse();
    const res=await done;
    assert.equal(res.status(),200);
    assert.equal(res.request().method(),'GET');
    const data=await res.json();
    assert.deepEqual(Object.keys(data).sort(),['chat','list']);
    return data;
  };
  let checks=0,reads=0,hold,retry=false;
  const writes=[];
  page.on('request',request=>{
    if(request.method()!=='GET')writes.push(new URL(request.url()).pathname);
  });
  await page.route('**/assistant/**',async route=>{
    const activity=route.request().headers()['x-lumina-activity']||'';
    if(activity.startsWith('check '))checks++;
    if(activity.startsWith('read ')){
      reads++;
      if(retry){retry=false;return route.abort('failed');}
      if(hold)await hold;
    }
    await route.continue();
  });
  const draft='Puedo reservarte una mesa para el viernes.';
  const list=page.locator('#conversaciones'),chat=page.locator('#mensajes');
  const news=chat.locator('.conversation-news');
  const turns=chat.locator('.ia-transcript,.web-transcript');
  // The last turn should be readable above the dock, even on a small display.
  for(const [label,send,url] of [
    ['wa',incoming,'/assistant/threads/'+thread+'#mensajes'],
    ['web',visitorMsg,'/assistant/web?status=team&chat='+webId+'#mensajes']
  ]){
    for(let i=0;i<19;i++)send('turn-'+i,'¿Tienen opciones sin azúcar para el evento de mañana? Me gustaría confirmar el horario. Consulta '+i);
    await resize(320,690);
    await visit(url);
    await page.locator('.mf-write').waitFor();
    const bounds=await page.evaluate(()=>{
      const last=document.querySelector('.ia-transcript,.web-transcript').lastElementChild.getBoundingClientRect();
      const dock=document.querySelector('.mobile-shortcuts').getBoundingClientRect();
      const header=document.querySelector('.workspace-chrome').getBoundingClientRect();
      const root=document.querySelector('#mensajes').getBoundingClientRect();
      return {start:root.top,header:header.bottom,bottom:last.bottom,limit:dock.top};
    });
    assert.ok(bounds.start>=bounds.header-1&&bounds.bottom<=bounds.limit,label+' '+JSON.stringify(bounds));
    await chat.locator('.mf-write').click();
    assert.ok(await chat.locator('#chat-reply').evaluate(el=>el===document.activeElement&&el.getBoundingClientRect().bottom<innerHeight));
    await turns.evaluate(el=>el.scrollTop=0);
    await chat.getByRole('button',{name:'Ir al último mensaje'}).click();
    assert.ok(await turns.evaluate(el=>el===document.activeElement&&el.scrollHeight-el.clientHeight-el.scrollTop<2));
    await chat.locator('.mf-toggle').click();
    await chat.locator('.mf-query').fill('azucar');
    assert.equal(await chat.locator('.mf-count').innerText(),'19 de 19');
    send('extra','También evitar azúcar en el postre.');
    await chat.locator('.conversation-refresh').click();
    await turns.getByText('También evitar',{exact:false}).waitFor();
    assert.equal(await chat.locator('.mf-query').inputValue(),'azucar');
    assert.equal(await chat.locator('.mf-count').innerText(),'20 de 20');
    await chat.locator('.mf-toggle').click();
    send('long','Mensaje largo. '+'Hay varias fechas disponibles, según el grupo que quieras reservar. '.repeat(18));
    await chat.locator('.conversation-refresh').click();
    await turns.getByText('Mensaje largo.',{exact:false}).waitFor();
    assert.ok(await turns.evaluate(el=>{
      const top=el.lastElementChild.getBoundingClientRect().top-el.getBoundingClientRect().top;
      return top>=0&&top<=10;
    }),'Inicio de un mensaje extenso · '+label);
    await fit();
  }
  assert.equal(reads,4); // Two explicit chat refreshes on each channel.
  const serviceId=saveResource(db,id,{kind:'party',mode:'review',capacity:6,name:'Terraza y mesas <ejemplo>',duration:60,step:30,
    notice:0,horizon:30,...Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'09:00-18:00']))});
  const appointment='1234567890abcdeffedcba0987654321',start=midnight(plus(dateAt(),2))+12*3600;
  db.run("INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,thread_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,2,'pending','whatsapp',?,?,?)",
    appointment,id,serviceId,'1234567890','Persona del ejemplo','Contacto privado',start,start+3600,thread,now,now);
  await resize(320,705);
  await visit('/assistant/threads/'+thread+'#mensajes');
  const reservations=chat.locator('.ia-bookings');
  await reservations.locator('summary').click();
  assert.match(await reservations.innerText(),/Por confirmar/);
  assert.doesNotMatch(await reservations.innerText(),/Contacto privado|Persona del ejemplo/);
  assert.equal(await reservations.locator('a[href^="/bookings/open/"]').count(),1);
  // The first appointment must be reachable without another swipe past the dock.
  const linkVisible=async()=>page.waitForFunction(()=>{
    const link=document.querySelector('.ia-bookings[open] a[href^="/bookings/open/"]');
    if(!link)return false;
    const r=link.getBoundingClientRect(),x=(r.left+r.right)/2;
    return [r.top+2,r.bottom-2].every(y=>link.contains(document.elementFromPoint(x,y)));
  });
  await linkVisible();
  const toggle=reservations.locator('summary');
  await toggle.press('Enter');
  assert.equal(await reservations.evaluate(el=>el.open),false);
  await toggle.evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-innerHeight+176,behavior:'instant'}));
  await toggle.press('Enter');
  await linkVisible();
  assert.ok(await toggle.evaluate(el=>document.activeElement===el));
  await theme('dark','tinted');
  await readable(page,'.ia-bookings summary');
  await fit();
  db.run("UPDATE agenda_bookings SET status='confirmed',revision=2 WHERE id=?",appointment);
  await chat.locator('.conversation-refresh').click();
  await reservations.getByText(/Google Calendar sin vincular/).waitFor();
  assert.ok(await reservations.evaluate(el=>el.open));
  assert.match(await reservations.innerText(),/Terraza y mesas <ejemplo>/);
  assert.equal(await reservations.locator('ejemplo').count(),0);
  assert.doesNotMatch(await reservations.innerText(),/Por confirmar/);
  await reservations.locator('summary').click();
  assert.equal(reads,5);
  reads=0;
  const listURL='/assistant/threads?status=team&q=59300';
  await visit(listURL);
  const q=list.locator('input[name=q]');
  await q.fill('Nuevo filtro');
  const body='¿Puedo llevar dos niños?';
  incoming('new',body);
  assert.deepEqual(await check(),{list:true,chat:false});
  assert.equal(reads,0);
  assert.doesNotMatch(await list.innerText(),/dos niños/);
  await list.getByRole('button',{name:'Actualizar lista'}).click();
  await list.getByText(body).waitFor();
  assert.equal(await q.inputValue(),'Nuevo filtro');
  assert.equal(new URL(page.url()).searchParams.get('q'),'59300');
  assert.deepEqual(await check(),{list:false,chat:false});
  for(const [channel,url,send] of [
    ['whatsapp','/assistant/threads/'+thread+'?q=59300&status=team#mensajes',incoming],
    ['web','/assistant/web?status=team&chat='+webId+'#mensajes',visitorMsg]
  ]){
    const whatsapp=channel==='whatsapp';
    await resize(320,738);
    await visit(url);
    await theme(whatsapp?'dark':'light',whatsapp?'tinted':'glass');
    await page.evaluate(()=>document.documentElement.style.fontSize='125%');
    const input=chat.locator('form textarea');
    const stamp=chat.locator(':is(.ia-answer,.web-answer) :is([name=stamp],[name=revision])');
    const before=await stamp.inputValue();
    await input.fill('Borrador iniciado');
    const untrusted='<img src="x" onerror="alert(1)"> ¿Cuántos lugares hay?';
    send('new-'+channel,untrusted);
    await input.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const inputY=(await input.boundingBox()).y;
    const priorChecks=checks;
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('online'));
    });
    await page.waitForTimeout(750);
    assert.equal(checks,priorChecks);
    await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
    await news.getByRole('button',{name:'Ver cambios'}).waitFor();
    await fit();
    assert.equal(await input.evaluate(el=>el===document.activeElement),true);
    assert.ok((await news.boundingBox()).height<=62);
    assert.ok(Math.abs((await input.boundingBox()).y-inputY)<=2);
    assert.equal(await input.inputValue(),'Borrador iniciado');
    assert.equal(await stamp.inputValue(),before);
    assert.doesNotMatch(await turns.innerText(),/lugares hay/);
    if(whatsapp){
      retry=true;
      await news.locator('button').click();
      await news.getByRole('button',{name:'Reintentar'}).waitFor();
      assert.equal(await stamp.inputValue(),before);
      assert.equal(await input.inputValue(),'Borrador iniciado');
    }
    let release;
    hold=new Promise(resolve=>{release=resolve;});
    const lastReads=reads;
    const request=page.waitForRequest(r=>r.headers()['x-lumina-activity']?.startsWith('read '));
    await news.locator('button').click();
    await request;
    await news.locator('button').click();
    await input.fill(draft);
    await input.evaluate(el=>el.setSelectionRange(4,9));
    release();hold=null;
    await turns.getByText(untrusted,{exact:true}).waitFor();
    assert.equal(reads,lastReads+1);
    assert.equal(await input.inputValue(),draft);
    assert.deepEqual(await input.evaluate(el=>[el===document.activeElement,el.selectionStart,el.selectionEnd]),[true,4,9]);
    assert.equal(await chat.locator('.field-counter span').first().textContent(),String(draft.length));
    assert.notEqual(await stamp.inputValue(),before);
    assert.equal(await turns.locator('img').count(),0);
    assert.equal(await chat.locator('.mf-root').count(),1);
    if(whatsapp)assert.match(await chat.locator('[data-ia-until]').innerText(),/Tiempo para responder/);
    await fit();
    await chat.locator('.mf-toggle').click();
    await chat.locator('.mf-query').fill('cuantos');
    assert.match(await chat.locator('.mf-count').innerText(),/1 de 1/);
    await page.keyboard.press('Escape');
    const back=chat.locator('.ia-up,.web-back');
    await back.click();
    await page.locator('.discard-sheet[open]').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await input.inputValue(),draft);
    await chat.locator('form:is(.ia-resume,.web-resume) button[type=submit]').click();
    await chat.getByRole('button',{name:'Seguir escribiendo'}).click();
    assert.equal(await input.inputValue(),draft);
    assert.equal(await page.evaluate(v=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(v)),draft),false);
    await resize(1200,800);
    send('recent-'+channel,'¿Y el sábado?');
    await list.locator('.conversation-refresh').click();
    await list.getByText('¿Y el sábado?').waitFor();
    assert.doesNotMatch(await turns.innerText(),/sábado/);
    const rev=await stamp.inputValue();
    await news.locator('button').click();
    await turns.getByText('¿Y el sábado?').waitFor();
    assert.notEqual(await stamp.inputValue(),rev);
    assert.equal(await input.inputValue(),draft);
    if(whatsapp){
      db.run('UPDATE assistant_threads SET human=0 WHERE id=?',thread);
      await chat.locator('.conversation-refresh').click();
      const unsent=chat.locator('[data-unsent]');
      await unsent.waitFor();
      assert.equal(await unsent.inputValue(),draft);
      assert.ok(await unsent.evaluate(el=>el.readOnly&&!el.form));
      await resize(320,738);
      await page.locator('.ia-up').click();
      await page.locator('.discard-sheet[open]').waitFor();
      await page.locator('[data-confirm-discard]').click();
      await page.waitForURL(u=>u.pathname==='/assistant/threads');
    }else{
      await ctx.setOffline(true);
      await chat.locator('.conversation-refresh').click();
      await news.getByText(/Sin conexión/).waitFor();
      assert.equal(await input.inputValue(),draft);
      await ctx.setOffline(false);
      await actor(agencyUser);
      await chat.locator('.conversation-refresh').click();
      await news.getByText(/acceso o la conversación/).waitFor();
      assert.equal(await input.inputValue(),draft);
      assert.ok(await chat.locator('.web-answer [type=submit]').isDisabled());
    }
  }
  assert.deepEqual(writes,[]);
  assert.equal(db.get("SELECT count(*) n FROM assistant_messages WHERE source='TEAM'").n,0);
  assert.equal(db.get("SELECT count(*) n FROM assistant_web_messages WHERE author='team'").n,0);
},{assistant:{aiReady:true,metaReady:true,answer:async()=>({answer:'Consulta al equipo.'})}});
console.log('RESULTADO=AVISOS_DE_CONVERSACION_OK');

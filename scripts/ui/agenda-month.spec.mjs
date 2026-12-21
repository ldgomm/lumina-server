import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {clock,midnight,saveResource,dateAt,plus} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';

await workspaceBrowser(async({page,world,business,visit,fit,resize,theme,browser})=>{
  const {db,origin}=world;
  const create=name=>saveResource(db,business.id,{kind:'slot',mode:'review',capacity:3,notice:0,horizon:30,
    duration:60,step:30,name,...Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'08:00-17:00']))});
  const service=create('Atención de la mañana'),other=create('Consultas personales y reuniones de seguimiento');
  const tomorrow=plus(dateAt(),1);
  const entry=(r,code,date,status,source='portal')=>{
    const start=midnight(date)+9*3600;
    db.run("INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,'',?,?,1,?,?,?,?)",
      code,business.id,r,code,'Nombre privado '+code,start,start+3600,status,source,clock(),clock());
  };
  entry(service,'LEAP','2024-02-29','confirmed');
  entry(other,'OTHER','2024-02-29','confirmed','block');
  entry(other,'OLD','2024-02-29','cancelled');
  const review='a0b1c2d3e4123456789abcdef0123456';
  entry(service,review,tomorrow,'pending');
  const network=[];
  page.on('request',r=>{if(r.method()!=='GET')network.push(new URL(r.url()).pathname);});
  const grid=page.locator('[data-calendar-days]'),days=grid.locator('a');
  const current=grid.locator('[aria-current=date]');
  const follow=async(action,query,hash)=>{
    await Promise.all([page.waitForURL(url=>url.pathname==='/bookings'&&url.hash===hash&&
        Object.entries(query).every(([k,v])=>url.searchParams.get(k)===v)),action.click()]);
    await fit();
  };
  const bounds=async()=>{
    assert.ok(await grid.evaluate(nav=>[...nav.querySelectorAll('a')].every(el=>{
      const box=el.getBoundingClientRect();
      return box.width>=24&&box.height>=44&&el.scrollWidth<=el.clientWidth+1&&box.right<=innerWidth;
    })));
    await fit();
  };
  const link=page.locator('.ag-span a').filter({hasText:'Mes'});
  const start='/bookings?tab=day&date=2024-01-31&resource='+service;
  await resize(320,700);
  await visit(start);
  await page.evaluate(()=>{window.initialAgenda=1;});
  await theme('dark','tinted');
  assert.equal(await days.count(),7);
  await follow(link,{span:'month',resource:service},'#agenda-calendar');
  assert.equal(await days.count(),31);
  assert.equal(await current.locator('b').innerText(),'31');
  assert.ok(!(await grid.innerText()).includes('Nombre privado'));
  await bounds();
  await follow(page.getByRole('link',{name:'Mes siguiente'}),{date:'2024-02-29',span:'month',resource:service},'#agenda-calendar');
  assert.equal(await days.count(),29);
  assert.equal(await current.locator('small').innerText(),'1');
  assert.match(await page.locator('#agenda-day').innerText(),/Nombre privado LEAP/);
  assert.doesNotMatch(await page.locator('#agenda-day').innerText(),/Nombre privado OTHER/);
  assert.equal(await grid.locator('a[tabindex="0"]').count(),1);
  await current.focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await grid.locator('a:focus b').innerText(),'22');
  await page.keyboard.press('Home');
  assert.equal(await grid.locator('a:focus b').innerText(),'1');
  await page.keyboard.press('ArrowRight');
  assert.equal(await grid.locator('a:focus b').innerText(),'2');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await Promise.all([page.waitForURL(url=>url.searchParams.get('date')==='2024-02-28'&&url.hash==='#agenda-day'),page.keyboard.press('Enter')]);
  assert.equal(await current.locator('b').innerText(),'28');
  assert.equal(await page.locator('.ag-item').count(),0);
  // A slower result must not replace the last selection or a typed date.
  let unblock,pending;
  const held=new Promise(resolve=>{unblock=resolve;});
  const began=new Promise(resolve=>{pending=resolve;});
  const delay=async route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('date')==='2024-02-21'&&route.request().headers()['x-lumina-agenda']==='1'){
      const reply=await route.fetch();
      pending();
      await held;
      await route.fulfill({response:reply}).catch(()=>{});
    }else await route.continue();
  };
  await page.route('**/bookings?*',delay);
  try{
    await page.locator('[data-calendar-days] a[href*="date=2024-02-21"]').click();
    await Promise.race([began,page.waitForTimeout(6000).then(()=>{throw Error('Faltó la consulta de Agenda');})]);
    await follow(days.last(),{date:'2024-02-29'},'#agenda-day');
  }finally{
    unblock();
    await page.unroute('**/bookings?*',delay);
  }
  await page.waitForTimeout(160);
  assert.equal(await current.locator('b').innerText(),'29');
  assert.equal(await page.evaluate(()=>window.initialAgenda),1);
  await page.goBack();
  await page.waitForFunction(()=>document.querySelector('.ag-day[aria-current=date] b')?.innerText==='28');
  await page.goForward();
  await page.waitForFunction(()=>document.querySelector('.ag-day[aria-current=date] b')?.innerText==='29');
  assert.equal(await page.evaluate(()=>window.initialAgenda),1);
  await page.getByRole('link',{name:'Ver calendario',exact:true}).click();
  await page.locator('.ag-calendar-filter [name=resource]').selectOption('');
  await follow(page.locator('.ag-calendar-filter button[type=submit]'),{span:'month',resource:''},'#agenda-calendar');
  assert.match(await days.last().getAttribute('aria-label'),/2 registros/);
  await follow(days.last(),{date:'2024-02-29',span:'month'},'#agenda-day');
  assert.equal(await page.locator('#agenda-day .ag-item').count(),3);
  assert.match(await page.locator('#agenda-day').innerText(),/Cancelada/);
  assert.equal(await page.locator('.ag-item[data-block] .ag-head svg').count(),1);
  assert.equal(await page.locator('.ag-item.cancelled .ag-head svg').count(),0);
  assert.ok((await page.locator('#agenda-day').boundingBox()).y>=55);
  await follow(page.locator('.ag-span a').filter({hasText:'Semana'}),{date:'2024-02-29'},'#agenda-calendar');
  assert.equal(await days.count(),7);
  assert.equal(new URL(page.url()).searchParams.has('span'),false);
  await visit('/bookings?tab=day&span=month&date='+tomorrow);
  assert.equal(await grid.locator('a[data-pending]').count(),1);
  assert.match(await current.getAttribute('aria-label'),/1 por confirmar/);
  assert.ok(await page.locator('.ag-pending-key').isVisible());
  const views=page.locator('.ag-tabs .ag-views'),changeView=views.locator('summary');
  assert.ok(await changeView.isVisible());
  assert.equal(await views.locator('.ag-badge').textContent(),'Por confirmar · 1');
  assert.equal(await views.locator('a:visible').count(),0);
  await changeView.click();
  assert.equal(await views.locator('a:visible').count(),6);
  await views.locator('a').first().focus();
  await page.keyboard.press('Escape');
  assert.ok(await changeView.evaluate(el=>document.activeElement===el&&!el.parentElement.open));
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','125%','important'));
  await bounds();
  assert.ok((await grid.boundingBox()).y<650);
  assert.match(await page.locator('.ag-tabs+.ag-detail').innerText(),/Reservas por WhatsApp inactivas/);
  await resize(1280,790);
  await views.locator('a').first().waitFor();
  assert.ok(!(await changeView.isVisible()));
  await resize(320,700);
  await changeView.waitFor();
  // Rotation must not hide the focused link.
  assert.ok(await views.locator('[aria-current]:focus').isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await changeView.evaluate(el=>document.activeElement===el&&!el.parentElement.open));
  await changeView.click();
  await follow(views.locator('[href*="tab=settings"]'),{tab:'settings'},'');
  const tools=page.locator('.ag-services'),toggle=tools.locator('summary');
  await page.evaluate(()=>document.documentElement.style.setProperty('font-size','125%','important'));
  await toggle.click();
  await fit();
  assert.ok(await tools.evaluate(el=>[...el.querySelectorAll('a')].every(a=>a.scrollWidth<=a.clientWidth+1&&a.clientHeight>=42)));
  await follow(tools.locator('[href*="'+other+'"]'),{resource:other},'');
  assert.match(await toggle.innerText(),/Consultas personales/);
  await toggle.click();
  await page.keyboard.press('Escape');
  assert.equal(await tools.locator('.ag-options a:visible').count(),0);
  await visit('/bookings?tab=day&span=month&date='+tomorrow);
  for(const [width,mode,material] of [[320,'dark','tinted'],[390,'light','glass'],[820,'dark','solid'],[1280,'light','tinted']]){
    await resize(width,800);
    await theme(mode,material);
    await bounds();
  }
  await page.emulateMedia({forcedColors:'active'});
  await bounds();
  await page.emulateMedia({forcedColors:'none'});
  await follow(page.locator('.ag-today'),{date:dateAt(),span:'month'},'#agenda-calendar');
  assert.ok(await current.evaluate(el=>el.hasAttribute('data-today')));
  await follow(page.locator('#agenda-day .ag-bar a[href*="tab=availability"]').first(),{tab:'availability'},'');
  assert.deepEqual(network,[]);
  assert.equal(db.get('SELECT count(*) n FROM agenda_log').n,0);
  // Deliberate searches keep personal data out of the address bar.
  db.run("UPDATE agenda_bookings SET code='A0B1C2D3E4',name='José Pérez de la Rosa',contact='Privado' WHERE id=? AND company_id=?",review,business.id);
  await resize(320,690);
  await visit(start);
  await page.evaluate(()=>{window.findAt=document;});
  const directory=page.locator('#agenda-find'),matches=directory.locator('.ag-matches');
  const lookup=async phrase=>{
    await directory.locator('[name=term_text]').fill(phrase);
    await directory.locator('button[type=submit]').click();
    await matches.locator('a').first().waitFor();
    assert.equal(await page.evaluate(()=>window.findAt===document),true);
    assert.equal(new URL(page.url()).search,new URL(origin+start).search);
    assert.doesNotMatch(await matches.innerText(),/Privado/);
    await fit();
  };
  await directory.locator('summary').click();
  await lookup('perez');
  assert.match(await matches.innerText(),/José Pérez/);
  assert.match(await matches.innerText(),/Por confirmar/);
  await directory.locator('[name=period]').selectOption('recent');
  assert.equal(await matches.locator('a').count(),0);
  await lookup('#a0b1c2d3e4');
  await matches.press('Escape');
  await page.waitForFunction(()=>document.querySelector('#agenda-find [name=term_text]').value==='');
  await directory.locator('summary').click();
  await lookup('A0B1C2D3E4');
  // A colleague moves this reservation while the list is still visible.
  db.run('UPDATE agenda_bookings SET start_at=start_at+86400,end_at=end_at+86400,revision=revision+1 WHERE id=?',review);
  await Promise.all([page.waitForURL(u=>u.hash==='#booking-'+review),matches.locator('a').click()]);
  assert.equal(new URL(page.url()).searchParams.get('date'),plus(tomorrow,1));
  await page.locator('#booking-'+review).waitFor();
  assert.deepEqual(network,['/bookings/find','/bookings/find','/bookings/find']);
  assert.equal(db.get('SELECT count(*) n FROM agenda_log').n,0);
  const noJs=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:730}});
  try{
    const [name,value]=business.client.cookie.split('=');
    await noJs.addCookies([{url:origin,name,value}]);
    const plain=await noJs.newPage();
    await plain.goto(origin+start+'&span=month');
    assert.equal(await plain.locator('[data-calendar-days] a').count(),31);
    await plain.getByRole('link',{name:'Mes siguiente'}).click();
    await plain.locator('[data-calendar-days] a').first().click();
    assert.equal(new URL(plain.url()).searchParams.get('date'),'2024-02-01');
    assert.equal(await plain.locator('.ag-calendar-filter input[type=date]').inputValue(),'2024-02-01');
    await plain.locator('.ag-views>summary').click();
    await plain.locator('.ag-views a[href*="tab=settings"]').click();
    await plain.locator('.ag-resources>summary').click();
    await plain.locator('.ag-resources a[href*="'+other+'"]').click();
    assert.equal(await plain.locator('#booking-settings [name=id]').inputValue(),other);
    await plain.goto(origin+start);
    await plain.locator('#agenda-find summary').click();
    await plain.locator('#agenda-find [name=term_text]').fill('perez');
    await plain.locator('.ag-find-form button').click();
    await plain.locator('.ag-matches a').waitFor();
    assert.equal(plain.url(),origin+'/bookings/find');
    assert.match(await plain.locator('.ag-matches').innerText(),/José Pérez/);
    await Promise.all([plain.waitForURL(u=>u.hash==='#booking-'+review),plain.locator('.ag-matches a').click()]);
    assert.equal(new URL(plain.url()).searchParams.get('date'),plus(tomorrow,1));

    // Leave the editors of the other 24 reservations untouched. Following a
    // deep link must still expose a native, keyboard-operable move form.
    const many=saveResource(db,business.id,{kind:'party',mode:'auto',capacity:8,notice:0,horizon:14,
      duration:60,step:30,name:'Mesas de la tarde',...Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'09:00-18:00']))});
    const busy=plus(tomorrow,3);
    let last;
    for(let i=0;i<25;i++){
      last='beda'+String(i).padStart(6,'0')+'b'.repeat(22);
      const from=midnight(busy)+9*3600+Math.floor(i/4)*1800;
      db.run("INSERT INTO agenda_bookings(id,company_id,resource_id,code,name,contact,start_at,end_at,units,status,source,created_at,updated_at) VALUES(?,?,?,?,?,'',?,?,1,'confirmed','portal',?,?)",
        last,business.id,many,last.slice(0,10).toUpperCase(),'Reserva '+i,from,from+3600,clock(),clock());
    }
    const jump='/bookings/open/'+last;
    const loaded=await page.goto(origin+jump);
    assert.equal(loaded.status(),200);
    assert.equal(new URL(page.url()).hash,'#booking-'+last);
    await fit();
    const target=page.locator('#booking-'+last);
    await target.waitFor();
    assert.equal(await page.locator('.ag-item').count(),25);
    assert.equal(await page.locator('.ag-item .gp-field,.ag-item .gp-quantity').count(),0);
    await page.waitForFunction(()=>{const b=document.querySelector('.ag-item:target')?.getBoundingClientRect();return b?.top>54&&b?.top<innerHeight-82;});
    const editor=target.locator('.ag-actions details').first();
    const open=editor.locator('summary');
    await open.focus();await page.keyboard.press('Enter');
    await editor.locator('.gp-increase').waitFor();
    assert.equal(await page.locator('.ag-item .gp-field').count(),2);
    await editor.locator('.gp-increase').click();
    assert.equal(await editor.locator('[name=units]').inputValue(),'2');
    await editor.locator('input[type=date]').press('Alt+ArrowDown');
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await open.click();await open.click();
    await editor.locator('[data-booking-times]').waitFor();
    assert.equal(await page.locator('.ag-item .gp-field').count(),2);
    assert.equal(await page.locator('.ag-item .gp-increase').count(),1);
    assert.equal(await editor.locator('[name=units]').inputValue(),'2');
    await fit();
    await plain.goto(origin+jump);
    const original=plain.locator('.ag-item:target .ag-actions details').first();
    await original.locator('summary').click();
    assert.equal(await original.locator('input[type=date]').inputValue(),busy);
    assert.ok(await original.locator('input[type=time]').isVisible());
    assert.ok(await original.locator('input[name=units]').isEditable());
    assert.deepEqual(network,['/bookings/find','/bookings/find','/bookings/find']);
    assert.equal(db.get('SELECT count(*) n FROM agenda_log').n,0);
  }finally{await noJs.close();}
});
console.log('RESULTADO=AGENDA_MENSUAL_OK');

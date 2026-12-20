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
  entry(service,'REVIEW',tomorrow,'pending');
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
  }finally{await noJs.close();}
});
console.log('RESULTADO=AGENDA_MENSUAL_OK');

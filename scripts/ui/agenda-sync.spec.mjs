// Disposable in-memory portal. Simulate only the write made by the calendar worker.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {agency,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {dateAt,plus,clock,change,saveResource} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
try{
  const world=await portal({after:f=>cleanup.push(f)});
  await agency(world);
  const {db,origin}=world,{id,client}=await owner(world,'Negocio de agenda',616);
  const ctx=await browser.newContext({viewport:{width:360,height:760},locale:'es-EC',serviceWorkers:'block'});
  const [name,value]=client.cookie.split('=');
  await ctx.addCookies([{url:origin,name,value}]);
  const resource=saveResource(db,id,{kind:'slot',mode:'auto',name:'Citas',capacity:1,notice:0,horizon:30,duration:30,step:30,
    ...Object.fromEntries(Array.from({length:7},(_,n)=>['day'+n,'09:00-16:00']))});
  db.run("INSERT INTO agenda_google(company_id,calendar,token,generation,last_sync,lease) VALUES(?,'calendar','fixture','fixture',?,?)",id,clock(),clock()+120);
  const date=plus(dateAt(),1);
  const create=time=>db.transaction(()=>change(db,id,{actor:'test'},'create',{resource,date,time,name:'Reserva del día'}));
  const first=create('10:00'),second=create('11:00');
  const page=await ctx.newPage();
  page.on('pageerror',err=>errors.push(err.message));
  const requests=[];
  let mode='success';
  await page.route('**/bookings/sync-status?*',async route=>{
    const url=new URL(route.request().url());
    assert.equal(url.origin,origin);
    requests.push(url.searchParams.get('items'));
    if(mode==='success'){
      const done=requests.length===1?first:second;
      db.run('UPDATE agenda_exports SET synced=1,dirty=0 WHERE booking_id=?',done.id);
    }else if(mode==='change'){
      db.transaction(()=>change(db,id,{actor:'test'},'move',{booking:first.id,revision:1,date,time:'12:00'}));
    }else if(mode==='offline')return route.fulfill({status:403,contentType:'application/json',body:'{}'});
    await route.continue();
  });
  const visit=async()=>{
    const res=await page.goto(origin+'/bookings?tab=next');
    assert.equal(res.status(),200);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  };
  await visit();
  const loaded=await page.evaluate(()=>performance.timeOrigin);
  await page.getByText('Google Calendar · Sincronizada',{exact:true}).nth(1).waitFor();
  assert.equal(loaded,await page.evaluate(()=>performance.timeOrigin));
  assert.deepEqual(requests,[first.id+','+second.id,second.id]);
  assert.equal(await page.locator('[data-sync-hint]').innerText(),'Google al día');
  await visit();
  assert.equal(await page.locator('script[src*="booking-sync.js"]').count(),0);
  db.run('UPDATE agenda_exports SET synced=0,dirty=1 WHERE booking_id=?',first.id);
  mode='change';
  await visit();
  await page.getByText('La reserva cambió.',{exact:false}).waitFor();
  assert.equal(await page.locator('[data-sync-note] a').innerText(),'Actualizar agenda');
  mode='offline';
  await visit();
  await page.locator('[data-sync-note]').waitFor();
  assert.match(await page.locator('[data-sync-booking]').innerText(),/Envío pendiente/);
  assert.equal(requests.length,4);
  const lookup=page.locator('#calendar-check');
  await page.locator('#booking-'+first.id+' .ag-check-link').click();
  await lookup.waitFor();
  // This fixture lost the first receipt as well. Once it arrives, that
  // older receipt still cannot validate the new hour.
  assert.equal(await lookup.locator('h3').innerText(),'Envío pendiente');
  db.run('UPDATE agenda_exports SET synced=1 WHERE booking_id=?',first.id);
  await page.reload();
  assert.equal(await lookup.locator('h3').innerText(),'Cambio pendiente');
  assert.ok(!(await lookup.innerText()).includes('Reserva del día'));
  assert.equal(await lookup.locator('input[type=search]').inputValue(),'#'+first.code);
  for(const [width,font] of [[320,125],[390,100],[1180,120]]){
    await page.setViewportSize({width,height:840});
    await page.evaluate(size=>document.documentElement.style.setProperty('font-size',size+'%','important'),font);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok(await lookup.locator('button').evaluate(el=>el.getBoundingClientRect().height>=44));
  }
  await lookup.locator('input[type=search]').fill(second.code.toLowerCase());
  await Promise.all([page.waitForNavigation(),lookup.getByRole('button').click()]);
  assert.equal(await lookup.locator('h3').innerText(),'Envío confirmado');
  await lookup.getByText('Ver en Agenda',{exact:true}).click();
  await page.locator('#booking-'+second.id+':target').waitFor();
  assert.equal(requests.length,4);
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=AGENDA_SYNC_BROWSER_PASS');
}finally{
  await browser.close();
  for(const finish of cleanup.reverse())await finish();
}

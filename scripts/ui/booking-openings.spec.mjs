import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {saveResource,dateAt,plus} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/agenda/bookings.mjs';

await workspaceBrowser(async({page,world,business,visit,fit,resize,theme})=>{
  const {db}=world,{id,client}=business;
  const config={kind:'party',mode:'review',capacity:3,notice:0,horizon:30,duration:60,step:30,name:'Mesa en el patio',
    ...Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'08:00-18:00']))};
  const r=saveResource(db,id,config),day=plus(dateAt(),1);
  const room=saveResource(db,id,{...config,name:'Habitación',kind:'night',capacity:1,arrival:'15:00',departure:'11:00'});
  const calls=[],writes=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname==='/bookings/openings')calls.push({method:request.method(),query:url.searchParams});
    if(request.method()!=='GET'&&url.pathname.startsWith('/bookings'))writes.push(url.pathname);
  });
  await resize(320,670);
  const url='/bookings?tab=new&resource='+r+'&date='+day+'&units=3';
  await visit(url);
  await theme('dark','tinted');
  const form=page.locator('form[action="/bookings/create"]');
  const field=name=>form.locator('[name="'+name+'"]');
  const trigger=root=>root.locator('[data-booking-times]>button');
  const grid=root=>root.locator('.ag-time-grid');
  const time=(root,t)=>grid(root).locator('[data-slot-time="'+t+'"]');
  const name='Cliente <ejemplo>',contact='0991234567';
  await field('name').fill(name);
  await field('contact').fill(contact);
  assert.equal(calls.length,0);
  // Changing party size must invalidate an in-flight result.
  let release;
  const gate=new Promise(resolve=>release=resolve);
  const path='**/bookings/openings?*';
  await page.route(path,async route=>{await gate;await route.continue().catch(()=>{});},{times:1});
  const waiting=page.waitForRequest(path);
  await trigger(form).click();
  await waiting;
  try{
    await field('units').fill('2');
    assert.equal(await grid(form).isVisible(),false);
  }finally{release();}
  await field('units').fill('3');
  await page.route(path,route=>route.fulfill({status:503,json:{message:'privado'}}),{times:1});
  await trigger(form).click();
  await form.getByText(/No pudimos consultar los cupos/).waitFor();
  await trigger(form).click();
  await time(form,'10:00').waitFor();
  assert.equal(calls.at(-1).query.get('units'),'3');
  assert.equal(await grid(form).locator('button[tabindex="0"]').count(),1);
  const bounds=async()=>{
    await fit();
    assert.ok(await grid(form).evaluate(el=>{
      const list=[...el.querySelectorAll('button')];
      return list[0].offsetTop===list[1].offsetTop&&list.every(b=>b.clientHeight>=44&&b.scrollWidth<=b.clientWidth+1);
    }));
  };
  await bounds();
  await grid(form).locator('button').first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.slotTime),'08:30');
  await page.keyboard.press('ArrowDown');
  assert.ok(await page.evaluate(()=>document.activeElement.dataset.slotTime>'08:30'));
  await resize(820,555);
  await bounds();
  await time(form,'10:00').click();
  assert.equal(await field('time').inputValue(),'10:00');
  assert.ok(await trigger(form).evaluate(el=>el===document.activeElement));
  assert.deepEqual(writes,[]);
  // Another guest takes the last seats after the lookup but before the POST.
  assert.equal((await client.post('/bookings/create',{date:day,time:'10:00',units:'3',name:'Otra reserva',resource:r})).status,303);
  await form.getByText('Confirmar reserva').click();
  await page.getByRole('alert').filter({hasText:/suficiente cupo/}).waitFor();
  await resize(320,700);
  await fit();
  assert.equal(await field('name').inputValue(),name);
  assert.equal(await field('contact').inputValue(),contact);
  assert.equal(await field('units').inputValue(),'3');
  assert.equal(await field('time').inputValue(),'10:00');
  assert.equal(db.get('SELECT count(*) AS n FROM agenda_bookings').n,1);
  await trigger(form).click();
  await time(form,'11:00').waitFor();
  assert.equal(await time(form,'10:00').count(),0);
  await time(form,'11:00').click();
  await form.getByText('Confirmar reserva').click();
  const saved=page.locator('.ag-item').filter({hasText:name});
  await saved.waitFor();
  await saved.getByText('Cambiar horario').click();
  const move=saved.locator('form[action="/bookings/move"]');
  await trigger(move).click();
  await time(move,'11:30').waitFor();
  assert.equal(await time(move,'10:30').count(),0);
  assert.equal(await time(move,'11:00').getAttribute('aria-pressed'),'true');
  await time(move,'11:30').click();
  assert.equal(await move.locator('[name=time]').inputValue(),'11:30');
  assert.equal(db.get('SELECT count(*) AS n FROM agenda_log').n,2);
  assert.equal((await client.post('/bookings/create',{date:plus(day,1),nights:'1',name:'Estancia',resource:room})).status,303);
  await visit('/bookings?tab=new&resource='+room+'&date='+day+'&nights=2');
  await trigger(form).click();
  const next=grid(form).locator('button').first();
  await next.waitFor();
  assert.match(await next.innerText(),/Salida/);
  await next.click();
  assert.equal(await field('date').inputValue(),plus(day,2));
  assert.equal(await field('nights').inputValue(),'2');
  await fit();
  assert.deepEqual(writes,['/bookings/create','/bookings/create']);
  assert.equal(calls.length,6);
  for(const {query,method} of calls){
    assert.equal(method,'GET');
    assert.ok([...query.keys()].every(k=>['date','resource','rules','units','nights','booking','revision'].includes(k)));
    assert.ok(!query.toString().includes(contact));
  }
  console.log('RESULTADO=AGENDA_HORARIOS_VERIFICADOS');
});

import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {readable} from './render-contrast.mjs';

await workspaceBrowser(async({page,world,business,agencyUser,resize,theme,visit,fit})=>{
  const {client,id}=business,{db}=world;
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Consultas'})).status,303);
  assert.equal((await agencyUser.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  const hours=Object.fromEntries(Array.from({length:7},(_,i)=>['day'+i,'09:00-17:00']));
  async function service(name,kind,mode){
    const res=await client.post('/bookings/resource',{name,kind,mode,capacity:4,duration:60,step:30,
      notice:0,horizon:30,arrival:'15:00',departure:'11:00',...hours});
    assert.equal(res.status,303);
    return db.get('SELECT id FROM agenda_resources WHERE company_id=? AND name=?',id,name).id;
  }
  const first=await service('Café del Patio','party','auto');
  await service('Comedor al aire libre','party','review');
  const other=await service('Habitaciones con terraza','night','review');
  const writes=[];
  page.on('request',r=>{if(r.method()!=='GET'||new URL(r.url()).origin!==world.origin)writes.push(new URL(r.url()).pathname);});
  await visit('/assistant');
  await page.getByRole('link',{name:'Simular una reserva'}).click();
  await page.waitForURL('**/assistant/booking-test');
  const options=page.locator('.rt-settings'),toggle=options.locator('summary'),slots=page.locator('.rt-times');
  await slots.waitFor();
  assert.match(await page.locator('.rt-next').innerText(),/Primero activa/);
  assert.equal(await slots.locator('[aria-current]').count(),1);
  await slots.locator('a').nth(1).click();
  await page.waitForURL(url=>url.searchParams.has('slot'));
  assert.equal(await slots.locator('a').nth(1).getAttribute('aria-current'),'true');
  await toggle.click();
  await options.locator('input[name=units]').fill('3');
  await options.getByRole('button',{name:'Actualizar ejemplo'}).click();
  await page.waitForURL(url=>url.searchParams.get('units')==='3');
  assert.match(await page.locator('.rt-turn').first().innerText(),/mesa para 3 personas/);
  assert.match(await page.locator('.rt-next').innerText(),/reserva quedaría confirmada/);
  await toggle.click();
  await options.locator('select').selectOption(other);
  await options.getByRole('button',{name:'Cambiar servicio'}).click();
  await page.waitForURL(url=>url.searchParams.get('resource')===other);
  assert.match(await page.locator('.rt-next').innerText(),/solicitud por aprobar/);
  assert.match(await page.locator('.rt-turn').last().innerText(),/CONFIRMO/);
  for(const [w,color,material] of [[320,'dark','tinted'],[390,'light','glass'],[1200,'dark','solid']]){
    await resize(w,810);await theme(color,material);
    await page.evaluate(n=>document.documentElement.style.fontSize=n===320?'125%':'100%',w);
    await fit();
    await readable(page,'.rt-times [aria-current] b');
    await readable(page,'.rt-turn p small');
    await toggle.click();await fit();
    assert.ok(await options.locator('[name=nights]').isVisible());
    for(const el of await page.locator('.rt-workspace a,.rt-times a, .rt-settings summary, .rt-settings button[type=submit]').all()){
      const rect=await el.boundingBox();
      if(rect)assert.ok(rect.height>=43.9&&rect.width>=43.9,await el.innerText());
    }
    await toggle.click();
  }
  await visit('/bookings?tab=settings&resource='+first);
  await page.getByRole('link',{name:'Simular con el horario guardado'}).click();
  await page.waitForURL(url=>url.pathname==='/assistant/booking-test'&&url.searchParams.get('resource')===first);
  assert.deepEqual(writes,[]);
  for(const table of ['agenda_bookings','agenda_drafts','agenda_exports','agenda_turns']){
    assert.equal(db.get('SELECT count(*) n FROM '+table).n,0,table);
  }
},{assistant:{aiReady:true,metaReady:true}});
console.log('RESULTADO=SIMULACION_DE_RESERVAS_OK');

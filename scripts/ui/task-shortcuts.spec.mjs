import assert from 'node:assert/strict';
import { workspaceBrowser } from './workspace-browser.mjs';

const searches=[
  ['disponibilidad','hours'],
  ['google calendar','calendar-sync'],
  ['reservas','bookings'],
  ['chat web','assistant-web'],
  ['cumpleaños','events'],
  ['combo','combos'],
  ['equipo','team'],
  ['whatsapp','assistant'],
  ['paquetes','plans'],
  ['caja','counter'],
  ['bandeja','requests'],
  ['ventas','counter'],
  ['ver pagos','payments'],
  ['configurar agenda','hours'],
  ['combos','combos'],
  ['horarios','hours'],
  ['tarjeta','design'],
  ['clientes','customers'],
];

await workspaceBrowser(async({page,visit,resize,actor,agencyUser,fit,theme,business,world})=>{
  // Deliberate navigation may prepare public files only. Merely rendering a
  // menu, moving through it or using data saver must make no requests.
  await resize(1120,850);
  await visit('/requests');
  const menu=page.locator('#workspace-nav');
  const bookings=menu.locator('a[href="/bookings"]');
  const prefetch=page.locator('head link[rel=prefetch]');
  const pageAtStart=page.url(),documents=[];
  page.on('request',r=>{if(r.isNavigationRequest())documents.push(r.url());});
  const settle=()=>page.waitForTimeout(200);
  assert.equal(await prefetch.count(),0);
  await bookings.dispatchEvent('pointerover',{pointerType:'touch'});
  await settle();
  assert.equal(await prefetch.count(),0);
  await bookings.evaluate(a=>{
    for(const name of ['pointerover','pointerout'])a.dispatchEvent(new PointerEvent(name,{pointerType:'mouse',bubbles:true}));
  });
  await settle();
  assert.equal(await prefetch.count(),0);
  await page.evaluate(()=>Object.defineProperty(navigator.connection,'saveData',{value:true,configurable:true}));
  await bookings.hover();
  await settle();
  assert.equal(await prefetch.count(),0);
  await page.evaluate(()=>delete navigator.connection.saveData);
  await page.mouse.move(1100,100);
  await menu.locator('[data-nav-search]').fill('reservas');
  await page.keyboard.press('ArrowUp');
  await prefetch.first().waitFor({state:'attached'});
  const warmed=await prefetch.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')));
  assert.ok(warmed.some(path=>path.startsWith('/assets/agenda.css?')));
  for(const path of warmed)assert.match(path,/^\/assets\/(?:agenda\.css|date-tools\.(?:css|mjs)|booking-settings\.js)\?v=[0-9a-f]{20}$/);
  await page.keyboard.press('Escape');
  await bookings.hover();
  await settle();
  assert.equal(await prefetch.count(),warmed.length);
  assert.deepEqual(documents,[]);
  assert.equal(page.url(),pageAtStart);
  await page.mouse.move(1100,100);
  await resize(320,650);
  await visit('/home');
  await theme('dark','tinted');
  const sheet=page.locator('#quick-tasks'),query=sheet.locator('input'),results=sheet.locator('#qt-items li');
  const saved=sheet.locator('.qt-saved');
  await page.keyboard.press('Control+k');
  await results.first().waitFor();
  const original=page.url();
  const requests=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/actions'))requests.push(r.url())});
  for(const [term,expected] of searches){
    await query.fill(term);
    assert.equal(await results.first().getAttribute('data-key'),expected,term);
    await fit();
  }
  assert.equal(page.url(),original);
  assert.deepEqual(requests,[]);
  await query.fill('disponibilidad');
  const pin=sheet.locator('[data-key=hours] button');
  assert.ok(await sheet.locator('.qt-explanation').first().isVisible());
  // A failed pin must not be replayed. Retry reads the actual shortcuts.
  const endpoint='**/actions/pins?view=quick';
  await page.route(endpoint,route=>route.abort(),{times:1});
  await pin.click();await sheet.locator('.qt-retry').click();
  await page.waitForFunction(()=>!document.querySelector('#quick-tasks .qt-status').textContent.includes('Buscando'));
  assert.equal(await pin.getAttribute('aria-pressed'),'false');
  assert.equal(requests.filter(url=>url.includes('/pins')).length,1);
  await pin.click();await saved.waitFor();await saved.click();
  assert.equal(await saved.getAttribute('aria-pressed'),'true');
  await query.fill('imposible');
  assert.equal(await results.count(),0);
  await sheet.locator('.qt-reset').click();
  assert.equal(await results.count(),1);
  assert.equal(await results.first().getAttribute('data-key'),'hours');
  await resize(320,350);
  assert.ok(await sheet.evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().bottom<=innerHeight));
  await query.press('Enter');
  await page.waitForURL('**/bookings?tab=settings');
  await resize(1120,850);
  await visit('/actions');
  for(const [term,expected] of searches){
    await page.locator('#task-query').fill(term);
    const first=page.locator('[data-task]:not([hidden])').first();
    assert.equal(await first.getAttribute('data-task'),expected,term);
  }
  await page.locator('[data-task-filter=pinned]').click();
  assert.ok(await page.locator('[data-task-empty]').isVisible());
  await page.locator('#task-query').fill('');
  assert.equal(await page.locator('[data-task]:not([hidden])').count(),1);
  await visit('/home');
  const nav=page.locator('[data-nav-search]');
  await nav.fill('whatsapp');
  const match=page.locator('#workspace-nav > a:visible');
  assert.equal(await match.count(),1);
  assert.equal(await match.getAttribute('href'),'/plans');
  assert.match(await page.locator('[data-nav-result]').innerText(),/planes de Lúmina IA/);
  await nav.fill('reservas');await nav.press('ArrowUp');
  assert.equal(await page.evaluate(()=>document.activeElement.pathname),'/bookings');
  await page.keyboard.press('Escape');
  assert.ok(await nav.evaluate(el=>el===document.activeElement));
  await nav.press('Escape');
  assert.equal(await nav.inputValue(),'');
  const {client,id}=business;
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Consulta'})).status,303);
  assert.equal((await agencyUser.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  world.db.run("UPDATE assistant_profiles SET phone_id='402' WHERE company_id=?",id);
  assert.equal((await client.post('/bookings/resource',{name:'Mesas',kind:'party',mode:'review',
    notice:0,horizon:60,capacity:4,duration:60,step:30,day2:'09:00-17:00'})).status,303);
  await resize(320,568);
  await visit('/help');
  const topics=page.locator('.help-topic summary');
  assert.ok(await topics.count()>=8);
  const helpSearch=page.locator('[data-guide-filter] input');
  const matched=page.locator('.help-topic:visible');
  const delivered=[];
  const observeGuide=req=>{if(req.isNavigationRequest()||req.method()!=='GET')delivered.push(new URL(req.url()).pathname);};
  page.on('request',observeGuide);
  await helpSearch.fill('por qué no aparece una hora');
  assert.equal(await matched.count(),1);
  await helpSearch.press('Enter');
  assert.equal(await matched.first().getAttribute('open'),'');
  assert.match(await matched.first().innerText(),/Consultar cupos/);
  await fit();
  await helpSearch.fill('precios ficha');
  assert.equal(await matched.count(),1);
  await helpSearch.press('ArrowDown');
  assert.ok(await matched.locator('summary').evaluate(node=>node===document.activeElement));
  await helpSearch.fill('no-hay-guia-77812');
  assert.equal(await matched.count(),0);
  assert.match(await page.locator('.help-filter').innerText(),/Sin coincidencias/);
  await helpSearch.press('Escape');
  assert.equal(await helpSearch.inputValue(),'');
  assert.equal(await matched.count(),await topics.count());
  await helpSearch.fill('reserva por nombre');
  await helpSearch.press('Enter');
  assert.deepEqual(delivered,[]);
  page.off('request',observeGuide);
  await page.locator('.help-topic[open] a[href="/bookings#agenda-find"]').click();
  await page.locator('details.ag-find[open] [name=term_text]').waitFor();
  assert.equal(await page.locator('[name=term_text]').inputValue(),'');
  await visit('/help');
  assert.equal(await helpSearch.inputValue(),'');
  for(const summary of await topics.all()){
    assert.ok((await summary.boundingBox()).height>=44);
    await summary.focus();
    await summary.press('Enter');
    await fit();
    assert.equal(await page.locator('.help-topic[open]').count(),1);
    for(const link of await page.locator('.help-topic[open] a').all()){
      assert.ok((await link.boundingBox()).height>=44);
    }
  }
  await topics.first().click();
  await page.locator('.help-topic[open] a').first().click();
  await page.waitForURL('**/assistant#whatsapp-return');
  await page.locator('#whatsapp-return').waitFor();
  await page.keyboard.press('Control+k');
  await results.first().waitFor();
  for(const [term,key] of [['cuándo vuelve la ia','assistant-return'],['probar una reserva','booking-test'],['código de la reserva','calendar-check']]){
    await query.fill(term);
    assert.equal(await results.first().getAttribute('data-key'),key,term);
    await fit();
  }
  await query.press('Enter');
  await page.waitForURL('**/bookings?tab=google#calendar-check');
  await page.locator('#calendar-check').waitFor();
  await resize(1120,850);
  await actor(agencyUser);await visit('/dashboard');
  assert.equal(await page.locator('#workspace-files').count(),0);
  await nav.fill('whatsapp');
  assert.equal(await match.count(),1);
  assert.equal(await match.getAttribute('href'),'/admin/assistant');
  await nav.press('Escape');
  await page.locator('[data-task-entry]').click();
  await results.first().waitFor();
  await query.fill('google calendar');
  assert.equal(await results.first().getAttribute('data-key'),'google-settings');
  assert.equal(await sheet.locator('[data-key=calendar-sync]').count(),0);
  assert.ok(!await saved.isVisible());
});
console.log('RESULTADO=ATAJOS_Y_TAREAS_OK');

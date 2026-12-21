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

await workspaceBrowser(async({page,visit,resize,actor,agencyUser,fit,theme})=>{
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

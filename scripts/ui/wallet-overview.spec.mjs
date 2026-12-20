// Only isolated demo accounts. Hold the design request while other panels load.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],errors=[],t={after:f=>cleanup.push(f)};
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
let release;
try{
  const native=await fakeLoyalty(t,fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url)),{customerActivity:days=>({
  days,timezone:'America/Guayaquil',from:'2026-12-01',through:'2026-12-16',customers:[],rewards:[],
  summary:{inactiveCustomers:1,nearCustomers:2,newCustomers:3,registeredCustomers:18,readyCustomers:1,
    periodBuyers:12,periodClaimedRewards:2,periodPurchases:15*days,periodSpentMinor:24800*days,periodDiscountMinor:500*days}
})});
  const w=await portal(t,native.origin,{platformToken:native.platformToken});
  const {client}=await owner(w,'Taller del Parque',650);
  const ctx=await browser.newContext({viewport:{width:360,height:780},serviceWorkers:'block',reducedMotion:'reduce',locale:'es-EC'});
  const [name,value]=client.cookie.split('=');
  await ctx.addCookies([{name,value,url:w.origin}]);
  const page=await ctx.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror',e=>errors.push(e.message));
  let reads=0;
  native.beforeRequest(({path})=>{if(path.endsWith('/account'))reads++;});
  const shared=page.waitForResponse(r=>new URL(r.url()).search==='?wallet=1');
  await page.goto(w.origin+'/requests');
  assert.equal((await shared).status(),200);
  await page.waitForFunction(()=>{
    const status=document.querySelector('[data-wallet-status]')?.dataset.walletStatus;
    return status&&status!=='DEFERRED';
  });
  assert.equal(reads,1);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/plans/wallet/status')),false);
  // Existing installations can still use the regular status endpoint independently.
  await page.route('**/notifications/summary?wallet=1',route=>route.fulfill({status:503,json:{}}),{times:1});
  const fallback=page.waitForResponse(r=>new URL(r.url()).pathname==='/plans/wallet/status');
  await page.goto(w.origin+'/team');
  assert.equal((await fallback).status(),200);
  assert.equal(reads,2);
  // A delayed or unavailable balance must not block the report or silently retry a write.
  let unblock,requests=0;
  const hold=new Promise(resolve=>{unblock=resolve;});
  await page.route('**/notifications/summary?wallet=1',async route=>{
    await hold;
    await route.fulfill({status:503,json:{}});
  },{times:1});
  await page.route('**/plans/wallet/status',route=>{
    assert.equal(route.request().method(),'GET');
    return ++requests===1?route.fulfill({status:503,json:{}}):route.continue();
  });
  await page.goto(w.origin+'/reports');
  const retry=page.locator('.wallet-status-retry'),title=page.locator('main h1');
  try{
    assert.equal(reads,2);
    assert.ok(await title.isVisible());
    assert.equal(await page.locator('[data-wallet-status]').getAttribute('data-wallet-status'),'DEFERRED');
    assert.equal(await retry.isVisible(),false);
  }finally{unblock();}
  await retry.waitFor();
  assert.match(await page.locator('.wallet-status-note').innerText(),/No pudimos consultar/);
  assert.equal(requests,1);
  assert.equal(await retry.innerText(),'Reintentar aquí');
  assert.equal(await page.locator('.wallet-status-action').innerText(),'Abrir mi suscripción');
  assert.equal(await page.locator('.wallet-status-action').getAttribute('href'),'/plans/wallet');
  await retry.focus();
  await retry.press('Enter');
  await retry.waitFor({state:'hidden'});
  assert.equal(requests,2);
  assert.equal(reads,3);
  assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('wallet-status-action')),true);
  assert.equal(new URL(page.url()).pathname,'/reports');
  await page.unroute('**/plans/wallet/status');
  const api='**/wallet-api/api/staff/';
  const pending=new Promise(resolve=>{release=resolve;});
  let attempts=0;
  await page.route(api+'wallet-design',async route=>{
    if(++attempts===1){await pending;return route.fulfill({json:{version:1}});}
    return route.fulfill({status:503,json:{message:'PRIVATE_DESIGN_ERROR'}});
  });
  const url=w.origin+'/wallet';
  let dashboards=0,releaseEditor;
  const ready=new Promise(resolve=>{releaseEditor=resolve;});
  // An artificially slow editor must not block the initial authorized dashboard request.
  await page.route('**/loyalty-assets/engagement.js',async route=>{
    await ready;
    return route.continue();
  },{times:1});
  page.on('request',request=>{
    if(new URL(request.url()).pathname==='/wallet-api/api/staff/dashboard')dashboards++;
  });
  const early=page.waitForRequest('**/wallet-api/api/staff/dashboard',{timeout:9000});
  const loaded=page.goto(url);
  try{
    const request=await early;
    assert.equal(request.method(),'GET');
    assert.ok(request.headers()['x-lumina-csrf']);
    assert.ok(request.headers()['x-lumina-company']);
    assert.equal(request.headers().authorization,undefined);
  }finally{releaseEditor();}
  await loaded;
  const metrics=page.locator('.overview-metrics'),design=page.locator('.setup-step[data-go=design]');
  await metrics.waitFor();
  assert.equal(dashboards,1);
  assert.match(await metrics.innerText(),/\b15\b/);
  assert.match(await design.innerText(),/Comprobando el diseño/);
  const details=page.locator('details.wallet-brief');
  if(await details.count()){
    assert.equal(await details.getAttribute('open'),null);
    assert.equal(await details.locator('.wallet-status-action').isVisible(),false);
    await details.locator('summary').click();
    assert.equal(await details.locator('.wallet-status-action').getAttribute('href'),'/plans/wallet');
    await details.locator('summary').click();
  }
  assert.ok(await page.locator('[data-wallet-task=customers]').evaluate(node=>node.getBoundingClientRect().bottom<=innerHeight-60));
  const field=page.locator('#overviewDays');
  await field.focus();
  const original=await field.elementHandle();
  await page.selectOption('#overviewDays','7');
  await page.getByText('No se pudo comprobar. Abre Mi tarjeta.',{exact:true}).waitFor();
  assert.match(await metrics.innerText(),/\b105\b/);
  assert.ok(await original.evaluate(node=>node===document.activeElement));
  assert.match(await metrics.innerText(),/Promedio · .*16,53/);
  assert.match(await metrics.innerText(),/Descuentos · .*35,00/);
  assert.match(await page.locator('.overview-range').innerText(),/^1 dic.*16 dic/);
  const done=page.waitForResponse(r=>r.url().endsWith('/wallet-design')&&r.status()===200);
  release();
  await done;
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.ok(!await design.evaluate(node=>node.classList.contains('is-complete')));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'overviewDays');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  let sendLate;
  const waitLate=new Promise(resolve=>{sendLate=resolve;});
  await page.route(api+'customer-activity?days=90',async route=>{
    await waitLate;
    await route.fulfill({status:500,json:{message:'LATE_ERROR'}});
  },{times:1});
  const ninety=page.waitForRequest(api+'customer-activity?days=90');
  await field.selectOption('90');
  await ninety;
  assert.equal(await page.locator('#overviewResult').getAttribute('aria-busy'),'true');
  assert.ok(!await metrics.isVisible());
  assert.ok(await original.evaluate(node=>node===document.activeElement));
  await field.selectOption('30');
  await metrics.waitFor();
  sendLate();
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.match(await metrics.innerText(),/\b450\b/);
  assert.equal(await field.inputValue(),'30');
  assert.ok(await original.evaluate(node=>node===document.activeElement));
  await page.route(api+'customer-activity*',route=>route.fulfill({status:503,json:{message:'PRIVATE_ACTIVITY_ERROR'}}));
  await page.locator('#refreshOverview').click();
  await page.locator('#retryOverview').waitFor();
  assert.equal(await field.inputValue(),'30');
  assert.ok(!await metrics.isVisible());
  assert.doesNotMatch(await page.locator('body').innerText(),/PRIVATE_/);
  await page.locator('[data-wallet-task=sales]').click();
  await page.locator('#lookup').waitFor();
  await page.route(api+'dashboard',route=>route.fulfill({status:403,json:{message:'PRIVATE_CREDENTIAL_ERROR'}}));
  await page.goto(url);
  await page.locator('.wallet-load-error [role=alert]').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/PRIVATE_/);
  assert.equal(await page.locator('.wallet-load-error .btn').getAttribute('href'),'/wallet');
  assert.deepEqual(errors,[]);
  console.log('WALLET_OVERVIEW=PASS');
}finally{
  release?.();
  await browser.close();
  for(const fn of cleanup.reverse())await fn();
}

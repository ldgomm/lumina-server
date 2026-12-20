import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({ctx,browser,world,page,business,visit,theme})=>{
  await visit('/home');
  const cdp=await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  const art=[];
  let documentId;
  // A system-theme change can still trigger a fetch on the preceding page.
  // Count every wallpaper request made by the document being tested.
  cdp.on('Network.requestWillBeSent',event=>{
    const name=new URL(event.request.url).pathname;
    if(event.type==='Document'&&name==='/requests')documentId=event.loaderId;
    if(documentId&&event.loaderId===documentId&&/^\/assets\/crystal-(night|pearl)\.webp$/.test(name))art.push(name);
  });
  for(const [mode,system,expected] of [
    ['dark','light','night'],['light','dark','pearl'],['system','dark','night'],['system','light','pearl']
  ]){
    await page.emulateMedia({colorScheme:system});
    await theme(mode,'tinted');
    await cdp.send('Network.clearBrowserCache');
    documentId=null;
    art.length=0;
    await visit('/requests');
    assert.ok(documentId);
    assert.equal(await page.locator('html').getAttribute('data-appearance'),mode);
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),mode==='system'?system:mode);
    assert.deepEqual(art,['/assets/crystal-'+expected+'.webp'],mode+'/'+system);
  }
  // The waiting screen and palette must remain visible when a later Wallet script stalls.
  await theme('dark','tinted');
  let resume,intercept=false;
  const pause=new Promise(resolve=>{resume=resolve;});
  const path=/\/assets\/loyalty-launch\.js\?/;
  await page.route(path,async route=>{intercept=true;await pause;await route.continue();});
  const loaded=page.goto(world.origin+'/wallet',{waitUntil:'load',timeout:35000});
  try {
    await page.locator('.wallet-loading').waitFor();
    await page.waitForFunction(()=>document.documentElement.dataset.appearance==='dark'&&
      performance.getEntriesByName('first-contentful-paint').length);
    assert.ok(intercept);
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd),0);
    assert.equal(await page.locator('.wallet-loading').innerText(),'Abriendo tu espacio de Wallet…');
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),'dark');
  } finally {
    resume();
    await loaded;
    await page.unroute(path);
  }
  await page.locator('#overviewDays').waitFor();
  // Layout of the glass controls is optional. A missing sheet must leave
  // the original form operable, even after a new shift is created.
  await visit('/bookings?tab=settings');
  const time=page.locator('[data-from]').first();
  assert.equal(await page.locator('#booking-settings [data-error][hidden]').getAttribute('tabindex'),null);
  assert.equal(await page.locator('[data-periods] .gp-field').count(),2);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.gp-field>.gp-face:visible').count(),0);
  await page.emulateMedia({media:'screen'});
  assert.ok(await time.isVisible());
  for(const asset of ['date-tools.css','glass-pickers.css']){
    const blocked='**/assets/'+asset+'?*';
    await page.route(blocked,route=>route.abort());
    await visit('/bookings?tab=settings');
    await page.locator('[data-add]').click();
    assert.equal(await page.locator('[data-periods] .gp-field').count(),0,asset);
    assert.equal(await page.locator('[data-from]').count(),2);
    await time.fill('08:30');
    assert.equal(await time.inputValue(),'08:30');
    await page.unroute(blocked);
  }
  const plain=await browser.newContext({javaScriptEnabled:false,colorScheme:'dark',serviceWorkers:'block'});
  try{
    const [name,value]=business.client.cookie.split('=');
    await plain.addCookies([{url:world.origin,name,value,httpOnly:true,sameSite:'Strict'}]);
    const p=await plain.newPage();
    assert.equal((await p.goto(world.origin+'/requests')).status(),200);
    assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),'dark');
    assert.ok(await p.locator('main h1').isVisible());
  }finally{await plain.close();}
});
console.log('RESULTADO=PRIMERA_VISTA_OK');

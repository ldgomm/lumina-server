import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,wallet,visit,resize,fit})=>{
  await resize(360,740);
  await visit('/home');
  const entry=page.locator('[data-task-entry]').first();
  const sheet=page.locator('#quick-tasks'),query=sheet.locator('input');
  const items=sheet.locator('#qt-items'),pins=sheet.locator('.qt-pin');
  const current=()=>items.locator('[data-selected]').getAttribute('data-key');
  const status=sheet.locator('.qt-status');
  const open=async()=>{
    await page.keyboard.press('Control+k');
    await query.waitFor();
  };
  const close=async()=>{
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    assert.ok(await entry.evaluate(el=>el===document.activeElement));
  };
  const requests=[],writes=[];
  page.on('request',r=>{
    if(!new URL(r.url()).pathname.startsWith('/actions'))return;
    if(r.method()!=='GET')writes.push(r.method());
    requests.push(r.headers()['x-lumina-tasks']||'all');
  });
  for(let i=0;i<3;i++){
    await open();await pins.first().waitFor();
    await close();
  }
  // Slow native call, immediate links to other services. Keep the current
  // keyboard choice as the remaining tasks arrive.
  let release;
  const pause=new Promise(resolve=>{release=resolve;});
  let reads=0;
  wallet.beforeRequest(async({path})=>{if(path.endsWith('/account')){reads++;await pause;}});
  requests.length=0;
  try{
    await open();
    await query.fill('reservas');
    await items.locator('[data-key=bookings]').waitFor();
    assert.match(await status.innerText(),/Consultando.*Wallet/);
    assert.equal(await pins.count(),0);
    await query.fill('');
    assert.equal(await items.locator('[data-group=wallet]').count(),0);
    assert.equal(await items.locator('[data-key=counter]').count(),0);
    await query.press('ArrowDown');
    const key=await current();
    assert.ok(key);
    await fit();
    release();
    await items.locator('[data-key=counter]').waitFor();
    assert.equal(await current(),key);
    assert.ok(await pins.count()>0);
    assert.deepEqual(requests,['all','core']);
    assert.equal(reads,1);
    await query.fill('caja');
    assert.equal(await current(),'counter');
    await close();
  }finally{release();wallet.beforeRequest(null);}
  // A failed final check must clear the partial results.
  let stop;
  const blocked=new Promise(resolve=>{stop=resolve;});
  await page.route('**/actions?view=quick',async route=>{
    if(route.request().headers()['x-lumina-tasks']==='core')return route.continue();
    await blocked;
    return route.fulfill({status:403,body:''});
  });
  try{
    await open();await items.locator('[data-key=bookings]').waitFor();
    stop();
    await sheet.locator('.qt-retry').waitFor();
    assert.equal(await items.locator('li').count(),0);
    assert.equal(await pins.count(),0);
    await close();
  }finally{stop();}
  assert.deepEqual(writes,[]);
  console.log('RESULTADO=TAREAS_POR_SERVICIO');
});

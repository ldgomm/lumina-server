import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,ctx,business,world,theme,fit,visit,resize})=>{
  await resize(320,570);
  await visit('/home');
  await theme('dark','tinted');
  const url=world.origin+'/wallet?section=sales';
  const api='**/wallet-api/api/staff/dashboard',wait=page.locator('[data-wallet-wait]');
  let reads=0,posts=0;
  page.on('request',request=>{
    if(new URL(request.url()).pathname==='/wallet-api/api/staff/dashboard'){
      reads++;
      assert.equal(request.method(),'GET');
      assert.equal(request.headers()['x-lumina-company'],business.id);
      assert.ok(request.headers()['x-lumina-csrf']);
      assert.equal(request.headers().authorization,undefined);
    }
    if(request.method()!=='GET')posts++;
  });
  let release;
  const stop=new Promise(r=>release=r);
  await page.route('**/loyalty-assets/scanner.js',async route=>{await stop;await route.continue();},{times:1});
  const early=page.waitForResponse(api,{timeout:20000});
  const pending=page.goto(url,{timeout:50000});
  try{
    assert.equal((await early).status(),200);
    assert.equal(reads,1);
    assert.equal(await wait.isVisible(),false);
    assert.equal(await page.locator('#lookup').count(),0);
    await wait.waitFor({timeout:18000});
    assert.match(await wait.innerText(),/tardando/);
    assert.equal(await wait.locator('[data-wallet-reload]').getAttribute('href'),'/wallet?section=sales');
    assert.equal(await wait.getByText('Volver a Mi negocio').getAttribute('href'),'/home');
    await fit();
    await ctx.setOffline(true);
    await wait.getByText(/Sin conexión/).waitFor();
    await ctx.setOffline(false);
    await wait.getByText(/tardando/).waitFor();
    assert.equal(reads,1);
  }finally{
    await ctx.setOffline(false);
    release();
    await pending;
  }
  // More than five seconds passed. A new read is required before opening the desk.
  await page.locator('#lookup').waitFor();
  assert.equal(reads,2);
  assert.equal(await wait.count(),0);
  assert.equal(await page.locator('.wallet-load-error').count(),0);
  await fit();
  // A denial must show a fresh login path. It must not fall back to old data or repeat.
  await page.route(api,route=>route.fulfill({status:403,json:{message:'NO MOSTRAR'}}),{times:1});
  await page.goto(url);
  const denied=page.locator('.wallet-load-error');
  await denied.waitFor();
  assert.equal(reads,3);
  assert.match(await denied.innerText(),/verificar el acceso/);
  assert.equal(await denied.getByRole('link',{name:'Abrir mi cuenta'}).getAttribute('href'),'/account');
  assert.doesNotMatch(await denied.innerText(),/NO MOSTRAR/);
  assert.equal(await page.locator('#lookup').count(),0);
  assert.equal(await wait.count(),0);
  await denied.getByRole('link',{name:'Volver a intentar'}).click();
  await page.locator('#lookup').waitFor();
  assert.equal(page.url(),url);
  assert.equal(reads,4);
  // The authenticated launcher must work even if the optional script is
  // delayed. Its eventual arrival cannot issue another dashboard request.
  let resume;
  const pause=new Promise(resolve=>resume=resolve);
  const earlyScript='**/assets/wallet-opening.js?*';
  await page.route(earlyScript,async route=>{await pause;await route.continue();},{times:1});
  const delayed=page.waitForRequest(earlyScript);
  const next=page.goto(world.origin+'/wallet',{timeout:50000});
  try{
    await delayed;
    await page.locator('#overviewDays').waitFor();
    assert.equal(reads,5);
  }finally{resume();await next;}
  assert.equal(reads,5);
  assert.equal(await page.locator('script[data-wallet-opening][data-taken]').count(),1);
  await page.route(earlyScript,route=>route.abort(),{times:1});
  await page.goto(world.origin+'/wallet?section=design');
  await page.locator('#walletDesign').waitFor();
  assert.equal(reads,6);
  assert.equal(posts,0);
});
console.log('RESULTADO=INICIO_WALLET_OK');

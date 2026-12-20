import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {workspaceBrowser} from './workspace-browser.mjs';
const render=createRequire(import.meta.url)('./wallet-artwork-fixture.cjs');

await workspaceBrowser(async({page,visit,theme,resize,fit})=>{
  page.setDefaultTimeout(35000);
  let apple=0,google=0,started,continueImage;
  const next=new Promise(r=>started=r),hold=new Promise(r=>continueImage=r);
  const writes=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(new URL(r.url()).pathname);});
  await page.route('**/wallet/art/**',async route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.has('layout')){
      apple++;
      if(apple===1)return route.fulfill({status:503,body:''});
      if(apple===2){started();await hold;}
    }else if(url.pathname.endsWith('/0/0.png')){
      google++;
      if(google===1)return route.abort();
    }
    if(await render(route,url))return;
    // HTTP recovery checks can also run without the native renderer.
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"></svg>'});
  });
  await resize(320,640);
  await visit('/wallet?section=design');
  await theme('dark','tinted');
  const retry=page.locator('#studioAppleCard .studio-art-recovery button');
  const googleRetry=page.locator('#studioGoogleCard .studio-art-recovery button');
  const field=page.locator('#walletDesign [name=displayName]');
  await retry.waitFor();
  assert.equal(google,0);
  await page.locator('#studioNext').click();
  await field.fill('');
  await field.pressSequentially('Cafetera',{delay:60});
  assert.equal(apple,1);
  assert.ok(await retry.isVisible());
  assert.equal(await page.locator('#appleStampArtwork').evaluate(img=>getComputedStyle(img).visibility),'hidden');
  await fit();
  await retry.click();
  try{
    await next;
    assert.equal(await retry.getAttribute('aria-disabled'),'true');
    await retry.evaluate(n=>n.click());
    assert.equal(apple,2);
  }finally{continueImage();}
  await retry.waitFor({state:'hidden'});
  const loaded=selector=>page.locator(selector).evaluate(async image=>{
    await image.decode();return [image.naturalWidth,image.naturalHeight];
  });
  const dimensions=await loaded('#appleStampArtwork');
  assert.ok(dimensions[0]>0&&dimensions[1]>0);
  assert.equal(await field.inputValue(),'Cafetera');
  await page.locator('[data-preview-provider=both]').click();
  await googleRetry.waitFor();
  assert.equal(google,1);
  assert.equal(await retry.isVisible(),false);
  await googleRetry.click();
  await googleRetry.waitFor({state:'hidden'});
  assert.ok((await loaded('#googleStampArtwork'))[0]>0);
  assert.equal(google,2);assert.equal(apple,2);
  await fit();
  const formats=page.locator('#studioPreviewControls summary');
  assert.match(await formats.innerText(),/Formato/);
  await formats.click();
  await page.locator('[data-apple-layout=classic]').click();
  await page.waitForFunction(()=>document.querySelector('#appleStampArtwork').src.endsWith('?layout=apple'));
  const classic=await loaded('#appleStampArtwork');
  assert.equal(apple,3);assert.equal(google,2);
  if(process.env.LOYALTY_UI_ARTWORK_ORIGIN)assert.notDeepEqual(dimensions,classic);
  assert.deepEqual(writes,[]);
  await fit();
});
console.log('RESULTADO=RECUPERAR_ILUSTRACIONES_OK');

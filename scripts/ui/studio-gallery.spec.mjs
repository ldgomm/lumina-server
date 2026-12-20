// Exercise the thumbnail scheduler under a slow renderer with no issuer or customer data.
import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,visit,theme,resize,fit})=>{
  const images=[],writes=[];
  let pending=0,peak=0,failOne=true,paused=true,release;
  const gate=new Promise(resolve=>release=resolve);
  page.setDefaultTimeout(30000);
  page.on('request',request=>{if(request.method()!=='GET')writes.push(new URL(request.url()).pathname);});
  await page.route('**/wallet/art/**',async route=>{
    const url=new URL(route.request().url());
    const thumb=!url.searchParams.has('layout');
    images.push(url);
    if(thumb){
      peak=Math.max(++pending,peak);
      try{
        if(paused)await gate;
        if(failOne){
          failOne=false;
          return await route.fulfill({status:503,body:''});
        }
      }finally{pending--;}
    }
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="516" height="406"><rect width="516" height="406" fill="#204e41"/></svg>'});
  });
  try{
    await resize(390,780);
    await visit('/wallet?section=design');
    await theme('dark','tinted');
    await page.locator('#walletDesign').waitFor();
    await page.waitForFunction(()=>document.querySelector('#appleStampArtwork').naturalWidth>0);
    // Even in a short viewport the active preview loads first. Reaching the
    // suggestions must not start the entire collection of ten at once.
    assert.ok(images.length<=3);
    await page.locator('.studio-looks').scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelectorAll('[data-thumb-state="waiting"][src]').length===2);
    assert.equal(peak,2);
    assert.equal(await page.locator('button[data-composition][hidden] img[src]').count(),0);
  }finally{paused=false;release();}
  const retry=page.locator('.studio-retry-gallery:visible');
  await retry.waitFor();
  const failed=page.locator('img[data-thumb-state="error"]');
  const once=await failed.getAttribute('src');
  assert.ok(once);
  assert.equal(images.filter(u=>u.pathname===once).length,1);
  await retry.click();
  await retry.waitFor({state:'hidden'});
  await page.waitForFunction(path=>[...document.images].some(i=>i.getAttribute('src')===path&&i.naturalWidth>0),once);
  assert.equal(images.filter(u=>u.pathname===once).length,2);
  await page.locator('#studioShowAll').click();
  await page.locator('#compositionMore').click();
  await page.locator('#galleryBrand').click();
  await page.locator('#background').evaluate(el=>el.scrollIntoView({block:'center'}));
  const final='010011';
  await page.locator('#background').evaluate(field=>{
    for(let i=0;i<12;i++){
      field.value='#0'+(10000+i);
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }
    field.dispatchEvent(new Event('change',{bubbles:true}));
  });
  // The foreground correction is immediate. There is no pending write.
  assert.equal(await page.locator('#foreground').inputValue(),'#ffffff');
  await page.waitForFunction(color=>{
    const current=document.querySelector('#appleStampArtwork');
    return current.naturalWidth>0&&current.currentSrc.includes('/'+color+'/');
  },final);
  const gallery=page.locator('button[data-composition] img');
  assert.equal(await gallery.count(),10);
  for(const image of await gallery.all()){
    await image.scrollIntoViewIfNeeded();
    const target=await image.elementHandle();
    await page.waitForFunction(el=>el.dataset.thumbState==='ready',target);
    await image.evaluate(el=>el.decode());
    assert.ok((await image.getAttribute('src')).includes('/'+final+'/'));
  }
  assert.equal(images.filter(u=>/\/0100(?:0\d|10)\//.test(u.pathname)).length,0);
  assert.equal(peak,2);
  assert.deepEqual(writes,[]);
  assert.equal(await retry.count(),0);
  await resize(320,650);
  await fit();
});
console.log('RESULTADO=GALERIA_BAJO_DEMANDA_OK');

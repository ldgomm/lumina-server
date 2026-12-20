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
  // None of these edits changes the active reward, image or composition.
  await page.locator('#restoreDesign').click();
  const approved=await page.locator('#displayName').inputValue();
  const changes=await page.evaluate(()=>{
    const text={
      displayName:'  Café del Valle  ',
      welcome:'Qué gusto verte de nuevo en nuestra cafetería de barrio ☕',
      usage:'Presenta <tu pase> con el QR hacia arriba.'
    };
    const form=document.querySelector('#walletDesign');
    const observer=new MutationObserver(()=>{});
    const headline=document.querySelector('#googlePreviewReward');
    observer.observe(headline.parentNode.parentNode,{childList:true});
    for(const [name,value] of Object.entries(text)){
      const field=form.elements[name];
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    const rowChanges=observer.takeRecords().length;
    observer.disconnect();
    return {...text,rowChanges};
  });
  assert.equal(changes.rowChanges,0);
  for(const id of ['previewName','googlePreviewName']){
    assert.equal(await page.locator('#'+id).textContent(),changes.displayName.trim());
  }
  assert.equal(await page.locator('#previewWelcome').textContent(),changes.welcome);
  assert.equal(await page.locator('#googlePreviewReward').textContent(),[...changes.welcome].slice(0,43).join('')+'…');
  assert.equal(await page.locator('#studioDetailsContent dd').first().textContent(),changes.welcome);
  assert.equal(await page.locator('#studioDetailsContent dd').last().textContent(),changes.usage);
  assert.equal(await page.locator('#studioChangeCount').textContent(),'3 cambios');
  assert.ok(await page.locator('#saveDesign').isEnabled());
  assert.match(await page.locator('#studioCurrentDesign').textContent(),/Borrador sin guardar/);
  await page.locator('#restoreDesign').click();
  assert.equal(await page.locator('#googlePreviewName').textContent(),approved);
  assert.equal(await page.locator('#studioChangeCount').textContent(),'0 cambios');
  assert.ok(await page.locator('#saveDesign').isDisabled());
  assert.match(await page.locator('#studioCurrentDesign').textContent(),/Diseño guardado/);
  assert.deepEqual(writes,[]);
  await resize(320,650);
  await fit();
});
console.log('RESULTADO=GALERIA_BAJO_DEMANDA_OK');

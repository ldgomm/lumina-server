import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async ({page,business,agencyUser,actor,visit,fit,resize,theme})=>{
  const box=page.locator('.case-inbox'),entry=box.locator('.inbox-title');
  const service=key=>box.locator('.inbox-tabs a[href*="'+key+'"]');
  const search=box.locator('.inbox-search input'),find=box.locator('.inbox-search button');
  const idle=()=>page.locator('.case-inbox:not([aria-busy])').waitFor();
  const reach=async(key,val,action)=>{
    await Promise.all([page.waitForURL(u=>u.searchParams.get(key)===val),action()]);
    await idle();
  };
  const stamp=()=>page.evaluate(()=>performance.timeOrigin);
  const header=page.locator('.workspace-topbar');
  let fragments=0;
  page.on('request',request=>{if(request.headers()['x-lumina-inbox']==='1'){
    assert.equal(request.method(),'GET');
    ++fragments;
  }});
  await visit('/requests');
  const initial=await stamp();
  await header.evaluate(el=>el.dataset.loaded='initial');
  await resize(320,740);
  await reach('area','SOCIAL',()=>service('SOCIAL').press('Enter'));
  assert.equal(await stamp(),initial);
  assert.ok(await service('SOCIAL').evaluate(a=>document.activeElement===a));
  await fit();
  await search.fill('menú');
  await reach('q','menú',()=>search.press('Enter'));
  assert.equal(await entry.count(),1);
  assert.ok(await page.locator('.inbox-totals').evaluate(el=>document.activeElement===el));
  assert.match(await page.locator('.inbox-feedback').textContent(),/1–1 de 1/);
  await reach('q',null,()=>page.goBack());
  assert.equal(await search.inputValue(),'');
  await reach('q','menú',()=>page.goForward());
  assert.equal(await search.inputValue(),'menú');
  assert.equal(await stamp(),initial);
  assert.equal(await header.getAttribute('data-loaded'),'initial');
  assert.equal(fragments,4);
  await box.locator('.inbox-compact summary').click();
  await reach('folder','archive',()=>box.locator('.inbox-compact a[href*=archive]').click());
  assert.equal(await entry.count(),0);
  await fit();
  await box.locator('.inbox-response-menu summary').click();
  await page.keyboard.press('Escape');
  assert.equal(await box.locator('.inbox-response-menu[open]').count(),0);
  await resize(1220);
  await box.locator('.inbox-response a').first().waitFor();
  await theme('dark','tinted');
  await reach('folder',null,()=>box.locator('.inbox-heading > nav a').first().click());
  await reach('q',null,()=>box.locator('[data-clear=q]').click());
  await fit();

  // A slow reply must not replace a newer filter or erase text being typed.
  async function hold(key){
    let release,received;
    const gate=new Promise(r=>{release=r;}),seen=new Promise(r=>{received=r;});
    await page.route('**/requests?*'+key+'*',async route=>{
      received();
      await gate;
      await route.continue().catch(()=>{});
    },{times:1});
    return {release,seen};
  }
  const delay=await hold('WALLET');
  await service('WALLET').click();
  await delay.seen;
  await page.locator('.lw-slow span',{hasText:'Filtrando'}).waitFor();
  await reach('area','AI',()=>service('AI').click());
  delay.release();
  await idle();
  assert.equal(await entry.count(),0);
  const typing=await hold('anterior');
  await search.fill('anterior');
  await find.click();
  await typing.seen;
  await search.fill('más reciente');
  typing.release();
  await idle();
  assert.equal(await search.inputValue(),'más reciente');
  assert.equal(new URL(page.url()).searchParams.get('area'),'AI');
  assert.equal(await stamp(),initial);
  await reach('area','SOCIAL',()=>service('SOCIAL').click());
  await box.locator('.inbox-file summary').click();
  await reach('saved','archive',()=>box.getByRole('button',{name:'Archivar',exact:true}).click());
  assert.notEqual(await stamp(),initial);
  await reach('folder','archive',()=>box.locator('.inbox-heading > nav a[href*=archive]').click());
  assert.equal(await page.locator('main > .notice[role=status]').count(),0);
  assert.equal(await entry.count(),1);
  await reach('saved','inbox',()=>box.getByRole('button',{name:'Restaurar',exact:true}).click());

  await actor(agencyUser);
  await resize(1220);
  for(const prefix of ['','/agency']){
    await visit(prefix+'/requests?company='+business.id);
    const current=await stamp();
    await reach('area','SOCIAL',()=>service('SOCIAL').click());
    assert.equal(await stamp(),current);
    assert.equal(new URL(page.url()).searchParams.get('company'),business.id);
    assert.equal(await box.locator('.inbox-file').count(),prefix?1:0);
  }
  await actor(business.client);
  await visit('/requests');
  const before=await stamp();
  await page.route('**/requests?area=SOCIAL',route=>route.fulfill({json:{html:'<p>Vista incompleta</p>'}}),{times:1});
  await reach('area','SOCIAL',()=>service('SOCIAL').click());
  assert.notEqual(await stamp(),before);
  assert.equal(await entry.count(),1);
  await actor(null);
  await Promise.all([page.waitForURL('**/login'),service('WALLET').click()]);
  assert.equal(await entry.count(),0);
});
console.log('RESULTADO=BANDEJA_EN_PAGINA');

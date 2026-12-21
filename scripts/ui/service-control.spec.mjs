import assert from 'node:assert/strict';
import {serviceReview} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({business,world,page,browser,ctx,visit,resize,theme,fit})=>{

  const overview=await business.client.get('/plans/service?area=WEB&months=1');
  assert.equal(overview.status,200);
  const offer=Object.fromEntries([...overview.body.matchAll(/name="(area|months|quantity|request_key|fingerprint)" value="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  const buy=await business.client.post('/plans/service',{...offer,consent:'yes',brief:'Catálogo de cafés y pasteles.'});
  assert.equal(buy.status,303);
  const rows=()=>world.db.get('SELECT count(*) n FROM service_pauses').n;
  const verify=async()=>{
    for(const [width,scale] of [[320,1.25],[375,1],[412,1],[768,1.25],[1280,1]]){
      await resize(width);
      await page.evaluate(n=>document.documentElement.style.fontSize=n+'%',scale*100);
      await fit();
      const clipped=await page.locator('.sc-center :is(button,a,.check)').evaluateAll(els=>els
        .filter(el=>el.offsetWidth>0&&(el.getBoundingClientRect().height<43||el.scrollWidth>el.clientWidth+2))
        .map(el=>[el.textContent.slice(0,40),el.offsetHeight,el.scrollWidth-el.clientWidth]));
      assert.deepEqual(clipped,[],String(width));
    }
  };
  await visit('/services');await verify();
  const link=page.getByRole('link',{name:'Cancelar renovación de Web',exact:true});
  await link.click();
  await page.waitForURL('**/services/manage/web');
  await theme('dark','glass');await verify();
  const check=page.locator('.sc-decision-form [name=confirm]');
  assert.equal(await check.isChecked(),false);
  await page.getByRole('button',{name:'Confirmar cancelación'}).click();
  assert.equal(rows(),0);
  await page.getByRole('link',{name:'Volver sin cambios'}).click();
  await page.waitForURL('**/services');
  assert.equal(rows(),0);
  await resize(360,740);
  await link.click();
  await check.focus();
  await page.keyboard.press('Space');
  assert.ok(await check.isChecked());
  await page.getByRole('link',{name:'Volver sin cambios'}).click();
  await page.waitForURL('**/services');
  await page.goBack();
  await page.waitForURL('**/services/manage/web');
  assert.equal(await check.isChecked(),false);
  assert.equal(rows(),0);
  await check.focus();await page.keyboard.press('Space');
  await page.getByRole('button',{name:'Confirmar cancelación'}).click();
  await page.waitForURL('**/services/manage/web?saved=*');
  assert.equal(rows(),1);
  assert.equal(await page.locator('.sc-decision-form').count(),0);
  await page.reload();await fit();assert.equal(rows(),1);
  assert.match(await page.locator('.sc-decision').innerText(),/Sin renovación/);

  // A saved mix drops unavailable components and keeps the others in their original positions.
  const hold=await serviceReview(business.client,'social');
  assert.equal((await business.client.post(hold.path,hold.data)).status,303);
  await visit('/plans?kind=mix&pick=1-111-3#prices');
  const mix=page.locator('[data-combination]');
  for(const width of [320,390,768,1280]){
    await resize(width);
    await page.evaluate(n=>document.documentElement.style.fontSize=n+'%',width===320?125:100);
    await fit();
    const links=mix.locator('[data-mix-paused] a');
    assert.equal(await links.count(),2);
    assert.ok(await links.evaluateAll(els=>els.every(e=>e.offsetHeight>=44&&e.scrollWidth<=e.clientWidth+2)));
  }
  assert.equal(await mix.locator('[data-mix-preset]').count(),0);
  assert.equal(await mix.locator('[data-mix-full]').textContent(),'$5');
  assert.equal(await mix.locator('[data-mix-once]').textContent(),'$50');
  await mix.locator('[name=cycle][value="12"]').check();
  assert.equal(await mix.locator('[data-mix-full]').textContent(),'$50');
  await mix.locator('[data-mix-clear]').click();
  assert.ok(await mix.locator('button.rate-cta').isDisabled());
  await mix.locator('[data-mix-undo]').press('Enter');
  assert.equal(await mix.locator('[data-mix-full]').textContent(),'$50');
  await mix.locator('button.rate-cta').click();
  await page.waitForURL('**/plans/combine?*');
  const pick=new URL(page.url()).searchParams;
  assert.equal(pick.get('videos'),'0');
  assert.equal(pick.get('web'),null);
  assert.equal(pick.get('brand'),'yes');
  assert.equal(pick.get('maps'),'yes');
  assert.equal(pick.get('cycle'),'12');
  await visit('/plans?kind=once#prices');
  await page.locator('[data-plan=SOCIAL] a[href="/services/manage/social"]').click();
  await page.waitForURL('**/services/manage/social');
  assert.equal(rows(),2);
  const reopen=await serviceReview(business.client,'social','resume');
  assert.equal((await business.client.post(reopen.path,reopen.data)).status,303);
  assert.equal(rows(),3);

  const session=await ctx.cookies();
  await ctx.close();
  const plain=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:780},locale:'es-EC',serviceWorkers:'block'});
  try{
    await plain.addCookies(session);
    const tab=await plain.newPage();
    await tab.goto(world.origin+'/services');
    await tab.locator('.sc-manage[href="/services/manage/brand"]').click();
    await tab.locator('.sc-decision-form label.check').click();
    await tab.getByRole('button',{name:'Confirmar desactivación'}).click();
    await tab.waitForURL('**/services/manage/brand?saved=*');
    await tab.goto(world.origin+'/plans?kind=mix&pick=1-111-3#prices');
    const chooser=tab.locator('[data-combination]');
    assert.equal(await chooser.locator('[data-mix-paused]').count(),2);
    assert.equal(await chooser.locator('[data-mix-once]').textContent(),'$30');
    await chooser.locator('button.rate-cta').click();
    await tab.waitForURL('**/plans/combine?*');
    assert.equal(new URL(tab.url()).searchParams.get('brand'),null);
    assert.equal(new URL(tab.url()).searchParams.get('videos'),'3');
    await tab.goto(world.origin+'/services');
    await tab.locator('label:has(input[value=paused])').click();
    await tab.locator('#paused-services .sc-action').click();
    await tab.locator('.sc-decision-form label.check').click();
    await tab.getByRole('button',{name:'Reabrir servicio'}).click();
    await tab.waitForURL('**/services/manage/brand?saved=*');
    assert.match(await tab.locator('.sc-decision').innerText(),/Servicio reabierto/);
    assert.equal(rows(),5);
  }finally{await plain.close();}
});
console.log('RESULTADO=BAJA_POR_SERVICIO');

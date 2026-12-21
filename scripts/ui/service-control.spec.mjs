import assert from 'node:assert/strict';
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
    await tab.getByRole('link',{name:'Volver a Mis servicios'}).click();
    await tab.locator('label:has(input[value=paused])').click();
    await tab.locator('#paused-services .sc-action').click();
    await tab.locator('.sc-decision-form label.check').click();
    await tab.getByRole('button',{name:'Reabrir servicio'}).click();
    await tab.waitForURL('**/services/manage/brand?saved=*');
    assert.match(await tab.locator('.sc-decision').innerText(),/Servicio reabierto/);
    assert.equal(rows(),3);
  }finally{await plain.close();}
});
console.log('RESULTADO=BAJA_POR_SERVICIO');

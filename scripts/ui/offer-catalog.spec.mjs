import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,visit,fit,theme,agencyUser,world,resize})=>{
  for(const data of [
    {name:'Video individual',offer_kind:'INDIVIDUAL',individual_service:'VIDEO',term:'ONE_OFF',price:'35.25'},
    {name:'Contenido mensual',offer_kind:'BUNDLE',VIDEO:'4',GRAPHIC:'2',term:'MONTHLY',price:'120'},
    {name:'Proyecto web a medida',offer_kind:'INDIVIDUAL',individual_service:'WEBSITE',term:'ONE_OFF',price:''},
    {name:'Diseño gráfico',offer_kind:'INDIVIDUAL',individual_service:'GRAPHIC',term:'ONE_OFF',price:'24.99'}
   ])assert.equal((await agencyUser.post('/plans',{wallet:'NONE',description:'Propuesta de prueba para una campaña.',...data})).status,303);
  await visit('/plans');
  const offers=page.locator('.catalog-layout'),basket=offers.locator('#your-selection');
  const video=offers.locator('[data-name="Video individual"]');
  const add=name=>offers.getByRole('button',{name:'Añadir una unidad de '+name,exact:true}).click();
  const jump=offers.locator('[data-selection-jump]');
  await add('Video individual');
  await add('Contenido mensual');
  await add('Proyecto web a medida');
  const currency=await basket.locator('[data-package-totals]').innerText();
  assert.match(currency,/Subtotal conocido/);
  for(const [width,finish,palette] of [[320,'tinted','dark'],[390,'glass','light'],[768,'solid','dark'],[1250,'glass','dark']]){
    await resize(width,760);
    await theme(palette,finish);
    await video.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await fit();
    await page.waitForFunction(()=>[...document.querySelectorAll('.catalog-layout .price-card .package-price,.catalog-layout .selection-summary .commercial-totals strong')].every(el=>{
      const expected=getComputedStyle(document.body).color;
      return getComputedStyle(el).color===expected;
    }));
    const controls=await video.locator('.quantity-control button,.quantity-control input').evaluateAll(els=>els.map(el=>[el.offsetWidth,el.offsetHeight]));
    assert.ok(controls.length===3&&controls.every(([w,h])=>w>=44&&h>=44),JSON.stringify(controls));
    if(width<=760){
      assert.ok(await jump.evaluate(el=>{
        const r=el.getBoundingClientRect(),bar=document.querySelector('.mobile-shortcuts').getBoundingClientRect();
        return r.top>60&&r.bottom<bar.top&&el.contains(document.elementFromPoint(r.x+25,r.y+20));
      }));
      await jump.click();
      await page.locator('#your-selection:focus').waitFor();
      assert.ok(await basket.evaluate(el=>{
        const top=el.getBoundingClientRect().top;
        return top>55&&top<220;
      }));
    }
  }
  const row=basket.locator('.basket-line').first();
  await row.evaluate(el=>el.dataset.same='true');
  await basket.locator('[name=phone]').fill('0991234567');
  assert.equal(await row.getAttribute('data-same'),'true');
  assert.equal(await basket.locator('[data-package-totals]').innerText(),currency);
  assert.equal(world.db.get('SELECT COUNT(*) n FROM service_agreements').n,0);
});
console.log('RESULTADO=CATALOGO_OK');

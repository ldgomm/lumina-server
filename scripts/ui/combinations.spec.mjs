import assert from 'node:assert/strict';
import { workspaceBrowser } from './workspace-browser.mjs';

// Compare a reversible estimate to the read-only review. Never accept or charge.
await workspaceBrowser(async({page,world,visit,fit,resize,theme,actor,agencyUser})=>{
  const table=()=>world.db.get('SELECT count(*) AS n FROM service_agreements').n;
  const initial=table();
  const deck=page.locator('[data-rate-deck]'),mix=deck.locator('[data-combination]');
  const preset=id=>mix.locator('[data-mix-preset="'+id+'"]');
  const amount=key=>page.locator('#budget [data-mix-'+key+']').textContent();
  const totals=()=>Promise.all(['amount','first','full','once','due','days','repeat','saving'].map(amount));
  const count=mix.locator('[name=videos]');
  await visit('/plans?kind=mix#prices');
  assert.match(await preset('110-0').innerText(),/\$25\/mes/);
  assert.match(await preset('101-0').innerText(),/\$20\/mes \+ \$50 al entregar/);
  assert.match(await preset('001-1').innerText(),/\$60 al entregar/);
  const channel=mix.locator('.mix-channel');
  assert.match(await channel.innerText(),/WhatsApp \+ chat web[\s\S]*\$25 al mes en total/);
  assert.equal(await channel.locator('a').getAttribute('href'),'/assistant?offer=AI_WEB');
  const maps=mix.locator('[data-mix=MAPS]');
  await maps.evaluate(el=>el.scrollIntoView({block:'center'}));
  const initialY=(await maps.boundingBox()).y;
  await maps.click();
  assert.ok(Math.abs((await maps.boundingBox()).y-initialY)<2,'La selección no debe mover la fila');
  await preset('110-0').click();
  await count.fill('7');
  await mix.locator('[name=cycle][value="12"]').check();
  const old=await totals();
  assert.equal(await amount('full'),'$250');
  assert.equal(await amount('once'),'$70');
  assert.equal(await preset('110-0').locator('small').textContent(),'$250/año');
  await preset('001-1').click();
  assert.equal(await amount('amount'),'$60');
  await mix.locator('[data-mix-undo]').click();
  assert.deepEqual(await totals(),old);
  assert.equal(await count.inputValue(),'7');
  await mix.locator('[data-mix-clear]').click();
  assert.ok(await mix.locator('.rate-cta').isDisabled());
  await mix.locator('[data-mix-undo]').click();
  assert.deepEqual(await totals(),old);
  assert.match(await amount('items'),/Web · Google Maps · 7 videos/);
  for(const width of [320,360,516,828,1100,1430]){
    await resize(width);
    await fit();
    assert.ok(await preset('110-0').evaluate(el=>el.offsetHeight>=44&&el.scrollWidth<=el.clientWidth+1));
  }
  await resize(320,700);
  await theme('dark','tinted');
  await mix.locator('[data-mix-jump]').click();
  await page.locator('#budget:focus').waitFor();
  await mix.locator('button.rate-cta').click();
  await page.locator('.mix-review').waitFor();
  await fit();
  assert.equal(new URL(page.url()).pathname,'/plans/combine');
  assert.equal(await page.locator('[name=consent]').isChecked(),false);
  assert.equal(await page.locator('[name=pick]').inputValue(),'12-110-7');
  assert.deepEqual(await totals(),old);
  assert.equal(table(),initial);
  await page.getByText('Editar selección',{exact:false}).click();
  await mix.locator('[data-mix-step="1"]').waitFor();
  assert.deepEqual(await totals(),old);
  // Both price counters use whole videos. Correct out-of-range quantities
  // toward the nearest limit and remove invalid public continuations.
  await count.fill('101');
  assert.equal(await count.getAttribute('aria-invalid'),'true');
  assert.ok(await mix.locator('.rate-error').isVisible());
  assert.ok(await mix.locator('button.rate-cta').isDisabled());
  await mix.locator('[data-mix-step="-1"]').click();
  assert.equal(await count.inputValue(),'100');
  assert.equal(await amount('once'),'$1000');
  await count.fill('3.5');
  await mix.locator('[data-mix-step="1"]').click();
  assert.equal(await count.inputValue(),'4');
  assert.equal(await amount('once'),'$40');
  await count.fill('007');
  await count.press('Tab');
  assert.equal(await count.inputValue(),'7');
  assert.equal(await count.getAttribute('aria-invalid'),null);
  await deck.locator('[name=rate-kind][value=once]').check();
  const single=deck.locator('#rate-count');
  await single.fill('0');
  assert.equal(await single.getAttribute('aria-invalid'),'true');
  assert.ok(await deck.locator('[data-plan=SOCIAL] button.rate-cta').isDisabled());
  await deck.locator('[data-step="1"]').click();
  assert.equal(await single.inputValue(),'1');
  await single.fill('1e2');
  await single.press('Tab');
  assert.equal(await single.inputValue(),'100');
  assert.equal(await deck.locator('output').textContent(),'$1000');
  for(const width of [320,390,680,1340]){
    await resize(width);
    await fit();
    for(const step of await deck.locator('[data-step]').all()){
      const box=await step.boundingBox();
      assert.ok(box.width>=44&&box.height>=44);
    }
  }
  await resize(320);
  await deck.locator('[name=rate-kind][value=mix]').check();
  await fit();
  await actor(agencyUser);
  await visit('/plans?kind=mix#prices');
  await preset('110-0').click();
  assert.equal(await amount('full'),'$25');
  assert.equal(await mix.locator('.rate-cta,form').count(),0);
  await actor(null);
  await visit('/');
  await deck.locator('[name=rate-kind][value=once]').check();
  await single.fill('101');
  const link=deck.locator('[data-plan=SOCIAL] a.rate-cta');
  assert.equal(await link.getAttribute('href'),null);
  await deck.locator('[data-step="-1"]').click();
  assert.equal(await link.getAttribute('href'),'/register?pick=1-000-100');
  assert.equal(table(),initial);
});
console.log('RESULTADO=COMBOS_OK');

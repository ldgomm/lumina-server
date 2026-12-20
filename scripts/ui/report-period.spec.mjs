import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async ({page,visit,actor,agencyUser,business,resize,fit})=>{
  await resize(320,710);
  const form=page.locator('[data-report-period]');
  const from=form.locator('[name=from]'),to=form.locator('[name=to]');
  const reset=form.getByRole('button',{name:'Deshacer'}),submit=form.getByRole('button',{name:'Actualizar'});
  const status=form.locator('#period-status');
  const range=async()=>[await from.inputValue(),await to.inputValue()];
  const preset=days=>form.locator('[data-days="'+days+'"]');
  await visit('/content?view=metrics');
  const initial=await range(),labels=await form.locator('.gp-value').allInnerTexts();
  const original=page.url();
  for (const n of [7,30,90,'month','last']) {
    await preset(n).click();
    assert.equal(await preset(n).getAttribute('aria-pressed'),'true');
    const [a,b]=await range();
    if (Number.isInteger(n)) assert.equal(Date.parse(b)-Date.parse(a),(n-1)*86400000);
    else {
      assert.ok(a.endsWith('-01'));
      if(n==='last') assert.equal(Date.parse(b)+86400000,Date.parse(initial[1].slice(0,8)+'01'));
    }
    assert.equal(page.url(),original);
    await fit();
  }
  assert.ok(await reset.evaluate(el=>el.offsetHeight<=48));
  await to.fill('2000-01-01');
  assert.match(await status.innerText(),/anterior/);
  assert.equal(await to.getAttribute('aria-invalid'),'true');
  await submit.click();
  assert.equal(page.url(),original);
  await reset.click();
  await reset.waitFor({state:'hidden'});
  assert.deepEqual(await range(),initial);
  assert.deepEqual(await form.locator('.gp-value').allInnerTexts(),labels);
  assert.ok(await to.evaluate(el=>el.validity.valid));
  assert.match(await status.innerText(),/Período mostrado/);
  await preset(7).click();
  const expected=await range();
  await Promise.all([page.waitForNavigation(),submit.click()]);
  assert.equal(new URL(page.url()).searchParams.get('view'),'metrics');
  assert.deepEqual(await range(),expected);
  assert.equal(await preset(7).getAttribute('aria-pressed'),'true');
  assert.ok(await reset.isHidden());
  await fit();
  await resize(1180);
  await actor(agencyUser);
  await visit('/content?view=metrics&company='+business.id);
  await preset(90).click();
  await Promise.all([page.waitForNavigation(),submit.click()]);
  assert.equal(new URL(page.url()).searchParams.get('company'),business.id);
  assert.equal(await preset(90).getAttribute('aria-pressed'),'true');
  await fit();
});
console.log('RESULTADO=PERIODO_DE_ANALISIS');

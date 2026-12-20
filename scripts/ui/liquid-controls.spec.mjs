import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async ({page,actor,visit,fit,resize,theme})=>{
  await resize(320,730);
  const custom=await page.evaluate(()=>CSS.supports('appearance:base-select')&&CSS.supports('selector(::picker(select))'));
  const inspect=async selector=>{
    const el=page.locator(selector).first();
    await el.waitFor();
    const {font,height,appearance,display}=await el.evaluate(node=>{
      const s=getComputedStyle(node);
      return {font:parseFloat(s.fontSize),height:node.offsetHeight,appearance:s.appearance,display:s.display};
    });
    assert.ok(font>=16&&height>=44,selector+' '+font+'px / '+height+'px');
    if (custom&&await el.evaluate(x=>x.tagName==='SELECT')) {
      assert.equal(appearance,'base-select');
      assert.match(display,/flex/);
    }
    await fit();
    return el;
  };
  await visit('/notifications');
  const filter=await inspect('.al-search select');
  if (custom) {
    for (const [color,material] of [['light','glass'],['dark','tinted'],['dark','solid']]) {
      await theme(color,material);
      await filter.click();
      assert.equal(await filter.evaluate(x=>x.matches(':open')),true);
      const styles=await filter.evaluate(x=>{
        const panel=getComputedStyle(x,'::picker(select)');
        return [panel.backdropFilter,document.documentElement.dataset.material,x.options[0].offsetHeight];
      });
      assert.equal(styles[1],material);
      assert.equal(styles[0]==='none',material==='solid');
      assert.ok(styles[2]>=44);
      await page.keyboard.press('Escape');
      assert.equal(await filter.evaluate(x=>x.matches(':open')),false);
    }
  }
  await resize(1200);
  assert.equal(await filter.isVisible(),false);
  await resize(320);
  await theme('light');
  await visit('/bookings?tab=settings');
  await inspect('select[name=mode]');
  await inspect('[data-from]');
  await inspect('[data-to]');
  assert.ok(await page.locator('button.bs-plain:visible').first().evaluate(x=>x.offsetHeight>=44));
  await visit('/wallet');
  await inspect('#overviewDays');
  await visit('/wallet?section=sales');
  await inspect('#kind');
  await inspect('#value');
  await actor(null);
  await visit('/register');
  await inspect('select[name=category]');
  await page.emulateMedia({forcedColors:'active'});
  assert.notEqual(await page.locator('select[name=category]').evaluate(x=>getComputedStyle(x).appearance),'base-select');
  await fit();
});
console.log('RESULTADO=CONTROLES_LIQUID_GLASS');

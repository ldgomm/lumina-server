import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {readable} from './render-contrast.mjs';
import {colleague,documentFor} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

await workspaceBrowser(async({page,visit,actor,business,world,resize,fit,theme})=>{
  const writes=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(new URL(r.url()).pathname);});
  const zoom=value=>page.evaluate(n=>document.documentElement.style.fontSize=n+'%',value);
  const round=async radio=>{
    const box=await radio.boundingBox();
    assert.ok(box.height>=20&&Math.abs(box.height-box.width)<1,JSON.stringify(box));
    assert.equal(await radio.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
    assert.equal(await radio.evaluate(el=>getComputedStyle(el,'::after').content),'""');
  };
  await resize(320,695);
  await visit('/welcome');
  assert.equal(await page.locator('.welcome-option :checked').inputValue(),'LATER');
  for(const [plan,mode,material] of [['AI','dark','tinted'],['AI_WEB','light','glass']]){
    await theme(mode,material);
    await visit('/welcome?service='+plan);
    await zoom(125);
    const radio=page.locator('.welcome-option input:checked');
    assert.equal(await radio.inputValue(),'AI');
    assert.equal(await page.locator('input[name=offer]').inputValue(),plan);
    const text=await page.locator('.welcome-option:has(:checked)').innerText();
    assert.match(text,plan==='AI'?/WhatsApp.*\$5 al mes.*Primer mes gratis/s:/WhatsApp.*web.*\$25 al mes/is);
    if(plan==='AI_WEB')assert.doesNotMatch(text,/mes gratis/i);
    await round(radio);
    for(const sel of ['.welcome-heading h2','.welcome-options legend','.welcome-option:has(:checked) strong',
      '.welcome-option:has(:checked) small','.welcome-option:not(:has(:checked)) small','.welcome-note']){
      await readable(page,sel);
    }
    await fit();
    await radio.press('ArrowDown');
    assert.notEqual(await page.locator('.welcome-option :checked').inputValue(),'AI');
    await radio.press('ArrowUp');
    assert.equal(await radio.inputValue(),'AI');
  }
  await visit('/wallet?section=programs');
  await theme('dark','tinted');
  const search=page.locator('#searchPromotions'),filter=page.locator('#promotionKindFilter');
  await search.waitFor();
  assert.notEqual(await search.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  assert.ok(Math.abs((await search.boundingBox()).width-(await filter.boundingBox()).width)<2);
  await fit();
  await visit('/requests/new?area=SOCIAL');
  const format=page.locator('.format-choice input:checked');
  await round(format);
  await format.press('ArrowDown');
  assert.equal(await format.inputValue(),'PHOTO');
  await round(format);
  await page.emulateMedia({forcedColors:'active'});
  assert.notEqual(await format.evaluate(el=>getComputedStyle(el).appearance),'none');
  await page.emulateMedia({forcedColors:'none'});
  await format.press('ArrowUp');
  const colleagueView=await colleague(world,business.client,{name:'Asistente de contenido',document:documentFor('welcome-controls'),'SOCIAL.VIEW':'yes'});
  await actor(colleagueView.session);
  await visit('/welcome');
  await page.locator('.welcome-access').waitFor();
  assert.equal(await page.locator('[name=service]').count(),0);
  await readable(page,'.welcome-heading h2');
  await readable(page,'.welcome-note');
  await readable(page,'.welcome-access strong');
  await actor(null);
  for(const path of ['/register','/login']){
    await visit(path);
    await zoom(125);
    const box=page.locator('.password-control').first(),peek=box.locator('button'),input=box.locator('input');
    await peek.waitFor();
    assert.equal(await box.locator('button').count(),1);
    const before=await peek.boundingBox();
    assert.ok(before.height>=44,JSON.stringify(before));
    assert.equal(await input.getAttribute('type'),'password');
    await peek.click();
    assert.equal(await input.getAttribute('type'),'text');
    const after=await peek.boundingBox();
    assert.ok(Math.abs(before.x-after.x)<1&&Math.abs(before.width-after.width)<1,JSON.stringify({before,after}));
    assert.notEqual(await input.evaluate(el=>getComputedStyle(el).boxShadow),'none');
    await peek.click();
    assert.equal(await input.getAttribute('type'),'password');
    await fit();
  }
  assert.deepEqual(writes,[]);
});
console.log('RESULTADO=BIENVENIDA_CONTROLES_OK');

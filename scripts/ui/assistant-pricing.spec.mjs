// The line and the two plans live only in an in-memory portal in this test.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {agency,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
try{
  const world=await portal({after:f=>cleanup.push(f)},undefined,{},{assistant:{aiReady:true,metaReady:true}});
  const {db,origin}=world,admin=await agency(world),{id,client}=await owner(world,'Estudio del Sol',613);
  const ctx=await browser.newContext({viewport:{width:360,height:780},locale:'es-EC',timezoneId:'America/Guayaquil',serviceWorkers:'block',reducedMotion:'reduce'});
  const [name,value]=client.cookie.split('=');
  await ctx.addCookies([{url:origin,name,value}]);
  const page=await ctx.newPage();
  page.setDefaultTimeout(12500);
  page.on('pageerror',err=>errors.push(err.message));
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url());
  const visit=async path=>{
    const res=await page.goto(origin+path);
    assert.equal(res.status(),200,path);
    await fit();
  };
  const submit=async button=>{
    const [res]=await Promise.all([page.waitForNavigation(),button.click()]);
    assert.equal(res.status(),200,page.url());
    await fit();
  };
  const checkDates=async count=>{
    const rows=await page.locator('.ai-terms dl div').evaluateAll(els=>els.map(el=>{
      const {top,bottom,width}=el.getBoundingClientRect();
      return {top,bottom,width};
    }));
    assert.equal(rows.length,count);
    assert.ok(rows.every((r,i)=>r.width>180&&(!i||r.top>=rows[i-1].bottom)),JSON.stringify(rows));
    assert.equal(await page.locator('[name="consent"]').isChecked(),false);
  };
  await visit('/plans');
  const card=page.locator('#plan-assistant');
  assert.ok(await card.isVisible());
  assert.match(await card.innerText(),/Primer mes gratis[\s\S]+\$5[\s\S]+\$25/i);
  const initial=await page.evaluate(()=>performance.timeOrigin);
  await page.locator('[name="rate-term"][value="12"]').check();
  assert.equal(await card.isVisible(),false);
  await page.locator('.rate-month-only a').click();
  assert.equal(await page.evaluate(()=>performance.timeOrigin),initial);
  assert.ok(await card.isVisible());
  assert.ok(await page.locator('[name="rate-term"][value="1"]').isChecked());
  assert.equal(await page.evaluate(()=>document.activeElement.id),'plan-assistant');
  await submit(card.locator('a.rate-cta'));
  await submit(page.getByRole('button',{name:'Preparar mi ficha',exact:true}));
  await page.locator('textarea[name="offering"]').fill('Café | $2');
  await submit(page.getByRole('button',{name:'Enviar a Admin',exact:true}));
  const profile=db.get('SELECT revision,review_state FROM assistant_profiles WHERE company_id=?',id);
  assert.equal(profile.review_state,'PENDING');
  assert.equal((await admin.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:profile.revision})).status,303);
  db.run("UPDATE assistant_profiles SET connected=1,display_phone='+12025550101',phone_id='401',waba_id='201',sealed_token='fixture' WHERE company_id=?",id);
  await visit('/assistant');
  const count=table=>db.get('SELECT count(*) n FROM '+table).n;
  assert.equal(count('assistant_trials'),0);
  const start=page.locator('form[action="/assistant/replies"]');
  assert.match(await start.innerText(),/Primer mes gratis.*Hoy pagas \$0/i);
  assert.match(await start.innerText(),/se activa automáticamente el plan de \$5 al mes/);
  assert.match(await start.innerText(),/Puedes cancelar la continuidad sin cargo/);
  assert.match(await start.innerText(),/Acepto los términos de uso y cobro/);
  assert.equal(await start.locator('a[href="/terms#assistant-plan"]').count(),1);
  for(const width of [320,375,820,1280]){
    await page.setViewportSize({width,height:800});
    await checkDates(3);
    await fit();
  }
  const dates=await start.locator('time').evaluateAll(group=>group.map(n=>n.dateTime));
  await page.setViewportSize({width:375,height:810});
  await start.locator('button').click();
  assert.equal(count('assistant_trials')+count('assistant_agreements')+count('assistant_charges'),0);
  assert.equal(await start.locator('[name=consent]').evaluate(el=>el.required&&!el.checked),true);
  await start.locator('[name=consent]').check();
  await submit(start.locator('button'));
  assert.equal(count('assistant_trials'),1);
  assert.equal(count('assistant_agreements'),1);
  assert.equal(count('assistant_charges'),0);
  const plan=db.get('SELECT * FROM assistant_agreements');
  assert.equal(plan.rate_minor,500);
  assert.equal(plan.starts_on,dates[1]);
  assert.equal(plan.starts_on,db.get('SELECT ends_before FROM assistant_trials').ends_before);
  assert.match(plan.terms,/términos de uso y cobro/);
  await visit('/plans/assistant');
  const terms=page.locator('.ai-membership');
  assert.match(await terms.innerText(),/activa automáticamente/);
  assert.equal(await terms.locator('form[action="/plans/assistant"]').count(),0);
  await page.getByText('Cancelar continuidad',{exact:true}).click();
  const cancel=page.locator('form[action="/plans/assistant/stop"]');
  assert.equal(await cancel.locator('[name=confirm]').isChecked(),false);
  await cancel.locator('[name=confirm]').check();
  await submit(cancel.locator('button'));
  assert.equal(count('assistant_charges'),0);
  assert.equal(db.get('SELECT count(*) n FROM assistant_agreements WHERE stops_before IS NULL').n,0);
  assert.match(await terms.innerText(),/Mes gratis activo/);
  // After an explicit cancellation, a new agreement still requires its own consent.
  for(const width of [320,375,820,1280]){
    await page.setViewportSize({width,height:800});
    await checkDates(3);
    await fit();
  }
  await page.setViewportSize({width:375,height:810});
  await page.locator('form[action="/plans/assistant"] button').click();
  assert.equal(count('assistant_agreements'),1);
  assert.equal(db.get('SELECT count(*) n FROM assistant_agreements WHERE stops_before IS NULL').n,0);
  await page.locator('[name="consent"]').check();
  await submit(page.locator('form[action="/plans/assistant"] button'));
  assert.equal(db.get('SELECT rate_minor FROM assistant_agreements WHERE stops_before IS NULL').rate_minor,500);
  await page.getByText('Cancelar continuidad',{exact:true}).click();
  const stop=page.locator('form[action="/plans/assistant/stop"]');
  await stop.locator('[name="confirm"]').check();
  await submit(stop.locator('button'));
  assert.equal(db.get('SELECT count(*) AS ended FROM assistant_agreements WHERE starts_on=stops_before').ended,2);
  await visit('/plans?kind=mix');
  await submit(page.locator('a[href="/assistant?offer=AI_WEB"]:visible').first());
  await checkDates(2);
  assert.match(await page.locator('.web-price').innerText(),/\$25/);
  assert.match(await page.locator('.ai-transition').innerText(),/termina hoy tu prueba/);
  await page.locator('[name="origin"]').fill('http://cafe.example.test/carta?personal=1');
  assert.ok(!await page.locator('[name="consent"]').isChecked());
  assert.equal(await page.locator('[data-use-domain]').innerText(),'Usar https://cafe.example.test');
  await page.locator('[data-use-domain]').click();
  assert.equal(await page.locator('[name="origin"]').inputValue(),'https://cafe.example.test');
  assert.ok(!await page.locator('[name="consent"]').isChecked());
  assert.equal(count('assistant_web_sites'),0);
  await page.locator('[name="consent"]').check();
  await submit(page.locator('form.site-config button[type="submit"]'));
  assert.equal(db.get('SELECT rate_minor FROM assistant_agreements WHERE stops_before IS NULL').rate_minor,2500);
  assert.equal(count('assistant_charges'),0);
  assert.ok(await page.locator('#widget-code').isVisible());
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=ASSISTANT_PRICING_BROWSER_PASS');
}finally{
  await browser.close();
  for(const finish of cleanup.reverse())await finish();
}

// In-memory business and reports only. This test never contacts WhatsApp or Google.
import {readable} from './render-contrast.mjs';
import {localDay} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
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
  const initialChecks=async form=>{
    assert.equal(await form.locator('a[href="/terms#assistant-plan"]').count(),1);
    assert.equal(await form.locator('[name=consent]').evaluate(el=>el.required&&!el.checked),true);
    assert.match(await form.innerText(),/No autorizo cobros futuros/);
    assert.doesNotMatch(await form.innerText(),/\$|USD|Primer cargo|plan de pago/);
    for(const width of [320,375,820,1280]){
      await page.setViewportSize({width,height:800});
      assert.equal(await form.locator('[name="consent"]').isChecked(),false);
      await fit();
    }
    await page.setViewportSize({width:375,height:810});
  };
  await visit('/plans');
  const card=page.locator('#plan-assistant');
  assert.ok(await card.isVisible());
  assert.match(await card.innerText(),/Sin cobro por ahora[\s\S]*WhatsApp \+ chat web[\s\S]*Primer mes gratis/i);
  assert.doesNotMatch(await card.innerText(),/\$|USD/);
  assert.match(await card.textContent(),/sin contratar el plan Web/);
  const initial=await page.evaluate(()=>performance.timeOrigin);
  await page.locator('[name="rate-term"][value="12"]').check();
  assert.equal(await page.evaluate(()=>performance.timeOrigin),initial);
  assert.ok(await card.isVisible());
  await page.locator('[name="rate-kind"][value="once"]').check();
  assert.ok(!await card.isVisible());
  await page.evaluate(()=>{location.hash='plan-assistant';});
  await card.waitFor();
  assert.ok(await page.locator('[name="rate-term"][value="12"]').isChecked());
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
  assert.match(await start.innerText(),/Primer mes gratis.*Al terminar, no se activa ningún cobro/i);
  await initialChecks(start);
  await start.locator('button').click();
  assert.equal(count('assistant_trials')+count('assistant_agreements')+count('assistant_charges'),0);
  await start.locator('[name=consent]').check();
  await submit(start.locator('button'));
  assert.equal(count('assistant_trials'),1);
  assert.equal(count('assistant_channel_terms'),1);
  assert.equal(count('assistant_agreements')+count('assistant_charges'),0);
  const first=db.get('SELECT * FROM assistant_trials');
  await submit(page.locator('.ai-top a[href="/plans/assistant"]'));
  const terms=page.locator('.ai-membership');
  assert.match(await terms.innerText(),/Todavía no se han registrado respuestas/);
  assert.equal(await terms.locator('.ai-trend').count(),0);
  assert.equal(await page.locator('script[src^="/assets/assistant-usage.js"]').count(),0);
  assert.equal(await terms.locator('form[action^="/plans/assistant"]').count(),0);
  await visit('/plans?kind=mix');
  const combo=page.locator('.mix-channel:visible');
  assert.doesNotMatch(await combo.innerText(),/\$|USD/);
  assert.equal(await combo.locator('a').getAttribute('href'),'/assistant?offer=AI_WEB');
  await submit(combo.getByRole('link',{name:'Ver canales',exact:true}));
  await initialChecks(page.locator('form.site-config'));
  await page.locator('[name="origin"]').fill('http://cafe.example.test/carta?personal=1');
  assert.ok(!await page.locator('[name="consent"]').isChecked());
  assert.equal(await page.locator('[data-use-domain]').innerText(),'Usar https://cafe.example.test');
  await page.locator('[data-use-domain]').click();
  assert.equal(await page.locator('[name="origin"]').inputValue(),'https://cafe.example.test');
  assert.ok(!await page.locator('[name="consent"]').isChecked());
  assert.equal(count('assistant_web_sites'),0);
  await page.locator('[name="consent"]').check();
  await submit(page.locator('form.site-config button[type="submit"]'));
  assert.equal(count('assistant_channel_terms'),2);
  assert.equal(count('assistant_agreements')+count('assistant_charges'),0);
  assert.deepEqual(db.get('SELECT * FROM assistant_trials'),first);
  assert.ok(await page.locator('#widget-code').isVisible());
  const day=localDay();
  for(const [days,n] of [[0,3],[6,9],[7,5],[29,2],[30,99]]){
    const date=new Date(Date.parse(day)-days*86400000).toISOString().slice(0,10);
    db.run('INSERT INTO assistant_web_usage VALUES(?,?,?)',id,date,n);
  }
  await visit('/plans/assistant');
  const active=page.locator('.ai-period:visible');
  assert.equal(await active.count(),1);
  assert.match(await active.innerText(),/19\s+respuestas de IA/);
  assert.doesNotMatch(await terms.innerText(),/\$|USD|Primer cargo/);
  const radio=page.getByRole('radio',{name:'30 días'});
  const graph=active.locator('.ai-trend');
  const slider=graph.getByRole('slider');
  assert.equal(await graph.locator('g[data-date]').count(),30);
  assert.equal(await slider.inputValue(),'23');
  assert.match(await slider.getAttribute('aria-valuetext'),/chat web 9/);
  await slider.press('Home');
  assert.match(await graph.locator('.usage-readout').innerText(),/2 respuestas/);
  await graph.getByRole('button',{name:'Día siguiente'}).click();
  assert.match(await graph.locator('.usage-readout').innerText(),/Sin registros/);
  assert.equal(await graph.locator('g[data-selected]').count(),1);
  await slider.press('End');
  assert.equal(await graph.getByRole('button',{name:'Día siguiente'}).getAttribute('aria-disabled'),'true');
  assert.match(await slider.getAttribute('aria-valuetext'),/WhatsApp 0, chat web 3/);
  await radio.press('ArrowLeft');
  assert.equal(await graph.locator('g[data-date]').count(),7);
  assert.equal(await slider.inputValue(),'0');
  assert.match(await active.innerText(),/12\s+respuestas de IA/);
  await page.getByRole('radio',{name:'Hoy'}).check();
  assert.match(await active.innerText(),/3\s+respuestas de IA/);
  await radio.check();
  await active.locator('summary').click();
  assert.equal(await active.locator('tbody tr').count(),4);
  await page.getByText('Cómo se cuentan las respuestas',{exact:true}).click();
  for(const [width,mode,finish] of [[320,'light','glass'],[390,'dark','tinted'],[800,'light','solid'],[1280,'dark','glass']]){
    await page.setViewportSize({width,height:820});
    await page.evaluate(([mode,finish])=>{
      for(const [key,value] of [['lumina.appearance',mode],['lumina.finish',finish]]){
        localStorage.setItem(key,value);
        window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));
      }
    },[mode,finish]);
    await fit();
    await readable(page,'#usage-30 .ai-range');
    await readable(page,'#usage-30 .usage-readout strong');
    await readable(page,'#usage-30 figcaption small');
    assert.ok((await slider.boundingBox()).height>=44);
    await readable(page,'#usage-30 .ai-count dt');
    await readable(page,'.ai-conditions p');
    await readable(page,'.ai-conditions a.rate-cta');
  }
  const plain=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:660}});
  try{
    await plain.addCookies([{url:origin,name,value}]);
    const other=await plain.newPage();
    await other.goto(origin+'/plans/assistant');
    await other.locator('[name=usage][value="7"]').check();
    assert.match(await other.locator('.ai-period:visible').innerText(),/12\s+respuestas de IA/);
    assert.ok(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }finally{await plain.close();}
  assert.equal(count('assistant_agreements')+count('assistant_charges'),0);
  // Keep controls for a business that signed a monthly plan before this release.
  const key=crypto.randomUUID();
  db.run("INSERT INTO assistant_agreements(id,company_id,owner_id,offer,rate_minor,accepted_at,terms,fingerprint,starts_on,next_start) VALUES(?,?,?,'AI',500,?,'Acuerdo anterior','legacy',?,?)",
    key,id,first.owner_id,new Date().toISOString(),first.ends_before,first.ends_before);
  await visit('/plans/assistant');
  await submit(page.getByText('Cancelar continuidad',{exact:true}));
  const cancel=page.locator('form[action="/services/manage/ai"]');
  assert.equal(await cancel.locator('[name=until]').inputValue(),first.ends_before);
  assert.match(await page.locator('.sc-decision').innerText(),/Al terminar la prueba/);
  assert.equal(await cancel.locator('[name=confirm]').isChecked(),false);
  await cancel.locator('[name=confirm]').check();
  await submit(cancel.locator('button'));
  assert.equal(count('assistant_charges'),0);
  assert.equal(db.get('SELECT count(*) n FROM assistant_agreements WHERE stops_before IS NULL').n,0);
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=ASSISTANT_PRICING_BROWSER_PASS');
}finally{
  await browser.close();
  for(const finish of cleanup.reverse())await finish();
}

// Registration and staff have one Ktor document. Intercept all requests and use fictitious data.
import {createRequire} from 'node:module';
import walletPage from './wallet-page-fixture.cjs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright');
const base='https://wallet.example.test';
const staff=['commercial.css','commercial.js','promotion-editor.js','jsqr.js','scanner.js','engagement.js','experience.js'];
const browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM}:{})});
const faults=[],calls=[],registrations=[];
let networkError=true,existing=false,block='';
try {
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'es-EC',colorScheme:'dark',reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>faults.push(e.message));
  page.on('console',m=>{if(/content security policy/i.test(m.text())&&m.type()==='error')faults.push(m.text().slice(0,80));});
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    const path=url.pathname;
    calls.push(path);
    if(url.origin!==base){faults.push('Otro origen');return route.abort();}
    if(path===block)return route.abort();
    if(path==='/api/public/aurora'&&req.method()==='GET'){
      if(networkError){networkError=false;return route.abort();}
      return route.fulfill({json:{business:{name:'Café Aurora',currency:'USD'},programs:[]}});
    }
    if(path==='/api/pocket'&&req.method()==='GET'){
      return route.fulfill({json:existing?{connected:true,cards:[{id:'123',slug:'aurora'}]}:{connected:false}});
    }
    if(path==='/api/public/aurora/join'&&req.method()==='POST'){
      registrations.push(req.postDataJSON());
      return route.fulfill({status:422,json:{message:'Revisa tus datos de prueba.'}});
    }
    return walletPage(route,name=>{faults.push(name);return route.abort();});
  });
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Desbordamiento del registro');
  await page.goto(base+'/join/aurora');
  await page.locator('#retryRegistration').click();
  const f=page.locator('#enroll');
  await f.waitFor();
  await fit();
  assert.equal(calls.filter(path=>path==='/api/public/aurora').length,2);
  const terms=f.locator('[name=acceptedTerms]'),news=f.locator('[name=marketingConsent]');
  assert.equal(await terms.isChecked(),false);
  assert.equal(await news.isChecked(),false);
  await f.locator('#name').fill('Ada Ejemplo');
  await f.locator('#document').fill('DEMO10001');
  await f.locator('#phone').fill('099 123 4567');
  const send=f.getByRole('button',{name:'Crear mi tarjeta'});
  await send.click();
  assert.deepEqual(registrations,[]);
  await terms.check();
  await send.click();
  await f.locator('[role=alert]:visible').waitFor();
  assert.deepEqual(registrations,[{name:'Ada Ejemplo',document:'DEMO10001',phone:'+593991234567',acceptedTerms:true,
    preferences:{birthday:null,marketingConsent:false}}]);
  const extra=f.locator('details.registration-optional');
  await extra.locator('summary').click();
  const day=extra.locator('#birthDay'),month=extra.locator('#birthMonth');
  await day.selectOption('31');
  await month.selectOption('02');
  await extra.locator('summary').click();
  await send.click();
  assert.equal(registrations.length,1);
  assert.ok(await extra.evaluate(el=>el.open));
  await day.selectOption('29');
  assert.ok(await f.evaluate(el=>el.checkValidity()));
  await news.check();
  await page.setViewportSize({width:320,height:610});
  await fit();
  await send.click();
  await page.waitForFunction(()=>document.querySelector('#enroll [role=alert]')?.hidden===false);
  assert.deepEqual(registrations[1].preferences,{birthday:'02-29',marketingConsent:true});
  await page.goto(base+'/join/aurora#restore=simulado');
  await page.locator('#incomingRecovery .quiet').click();
  assert.equal(await f.locator('#name').inputValue(),'Ada Ejemplo');
  assert.equal(new URL(page.url()).hash,'');
  networkError=true;
  await page.goto(base+'/join/aurora#restore=simulado');
  await page.locator('#incomingRecovery [data-open]').click();
  await page.locator('#retryRegistration').waitFor();
  assert.equal(new URL(page.url()).hash,'');
  await page.locator('#retryRegistration').click();
  await page.locator('#restoreUse').waitFor();
  assert.equal(new URL(page.url()).hash,'');
  assert.equal(await f.count(),0);
  await fit();
  existing=true;
  await page.reload();
  await page.locator('a.existing-card[href="/app#card/123"]').waitFor();
  assert.equal(await f.count(),0);
  await fit();
  assert.equal(registrations.length,2);
  assert.ok(calls.includes('/wallet-ui.js')&&calls.includes('/app/join.js'));
  for(const name of staff)assert.ok(!calls.includes('/'+name),'Se descargó '+name+' desde el registro');
  block='/scanner.js';
  await page.goto(base+'/');
  await page.locator('#app [role=alert]').waitFor();
  assert.equal(await page.locator('#staffLogin').count(),0);
  block='';
  calls.length=0;
  await page.locator('#app button').click();
  await page.locator('#staffLogin').waitFor();
  assert.equal(await page.locator('#credential').getAttribute('placeholder'),'Tu credencial privada');
  for(const name of staff)assert.equal(calls.filter(path=>path==='/'+name).length,1,name);
  assert.equal(await page.evaluate(()=>typeof window.loyaltyNavigate),'function');
  assert.deepEqual(faults,[]);
  console.log('RESULTADO=REGISTRO_QR_Y_ACCESO_OK');
}finally{await browser.close();}

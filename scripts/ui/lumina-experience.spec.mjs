// UI checks use disposable SQLite, fictional accounts/prices and a fake Wallet.
// Nothing here reads the business's real database, configuration or credentials.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { agency, owner, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const cleanups=[],t={after:f=>cleanups.push(f)};
const out=process.env.LUMINA_UI_EVIDENCE;
let browser;
try {
 const loyalty=await fakeLoyalty(t,fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url))),w=await portal(t,loyalty.origin,{platformToken:loyalty.platformToken}),admin=await agency(w),a=await owner(w,'Negocio de prueba visual','1');
 for(const data of [
  {name:'Video individual',offer_kind:'INDIVIDUAL',individual_service:'VIDEO',term:'ONE_OFF',price:'35.25'},
  {name:'Contenido mensual',offer_kind:'BUNDLE',VIDEO:'4',GRAPHIC:'2',term:'MONTHLY',price:'120'},
  {name:'Proyecto web a medida',offer_kind:'INDIVIDUAL',individual_service:'WEBSITE',term:'ONE_OFF',price:''}
 ])assert.equal((await admin.post('/plans',{wallet:'NONE',description:'Datos ficticios exclusivamente para verificar la interfaz.',...data})).status,303);
 browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 const context=await browser.newContext({reducedMotion:'reduce'});
 await context.addCookies([{name:'lumina_session',value:a.client.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
 await context.route('**/*',route=>new URL(route.request().url()).origin===w.origin?route.continue():route.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
 const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow');
 if(out)await mkdir(out,{recursive:true});
 for(const width of [320,390,761,1024,1440]) {
  await page.setViewportSize({width,height:1000});
  await page.goto(w.origin + '/');
  const offer = page.getByRole('region', {name: /Tu historia, \$10 por video/});
  for (const [colorScheme, asset] of [['light','crystal-pearl.webp'], ['dark','crystal-night.webp']]) {
   await page.emulateMedia({colorScheme});
   await page.waitForFunction(expected => getComputedStyle(document.querySelector('.offer-inner')).backgroundImage.includes(expected), asset);
   assert.ok(await offer.isVisible());
   const deck=page.locator('#prices');
   await deck.locator('[name=rate-term][value="12"]').check();
   assert.equal(await deck.locator('[data-cycle="12"] [data-plan="WEB"] .rate-fig strong').textContent(),'$200');
   assert.equal(await deck.locator('[data-cycle="1"]').isVisible(),false);
   await deck.getByRole('radio',{name:'Pagos únicos'}).check();
   await deck.getByRole('button',{name:'Añadir un video'}).click();
   assert.equal(await deck.locator('output').textContent(),'$20');
   await deck.getByRole('button',{name:'Quitar un video'}).click();
   await fit();
   await deck.getByRole('radio',{name:'Suscripciones'}).check();
   await deck.getByRole('radio',{name:'Mensual'}).check();
   assert.equal(await deck.locator('[data-cycle="1"] [data-plan="MAPS"] .rate-fig strong').textContent(),'$5');
   await deck.getByRole('radio',{name:'Combinar'}).check();
   const mix=deck.locator('[data-combination]');
   await mix.getByRole('button',{name:'Web + marca'}).click();
   assert.equal(await mix.locator('[data-mix-go]').getAttribute('href'),'/plans?kind=mix&pick=1-101-0#prices');
   assert.equal(await mix.locator('[data-mix-extra]').textContent(),'Además, $50 al entregar');
   await mix.getByRole('button',{name:'Marca + 1 video'}).click();
   assert.equal(await mix.locator('[data-mix-once]').textContent(),'$60');
   assert.equal(await mix.locator('[data-mix-extra]').isVisible(),false);
   await mix.getByRole('button',{name:'Web + Maps'}).click();
   assert.equal(await mix.locator('[data-mix-full]').textContent(),'$25');
   assert.equal(await mix.locator('[name=videos]').inputValue(),'0');
   await fit();
   await mix.getByRole('button',{name:'Limpiar selección'}).click();
   await mix.locator('[data-mix="WEB"]').click();
   await mix.locator('[data-mix="MAPS"]').click();
   assert.equal(await mix.locator('[data-mix-full]').textContent(),'$25');
   await mix.getByRole('radio',{name:'Anual'}).check();
   assert.equal(await mix.locator('[data-mix-full]').textContent(),'$250');
   assert.match(await mix.locator('[data-mix-saving]').textContent(),/\$50/);
   await mix.getByRole('button',{name:'Sumar un video'}).click();
   assert.equal(await mix.locator('[data-mix-once]').textContent(),'$10');
   assert.equal(await mix.locator('[data-mix-go]').getAttribute('href'),'/plans?kind=mix&pick=12-110-1#prices');
   await fit();
   await mix.getByRole('button',{name:'Limpiar selección'}).click();
   assert.equal(await mix.locator('[data-mix-go]').getAttribute('href'),null);
   await deck.getByRole('radio',{name:'Suscripciones'}).check();
   await deck.getByRole('radio',{name:'Mensual'}).check();
   await fit();
  }
  const question = page.locator('.faq-list summary').first();
  await question.focus();
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('.faq-list details').first().evaluate(details => details.open));
  assert.equal(await page.locator('.public-header').evaluate(el => getComputedStyle(el).position), 'relative');
  await page.goto(w.origin + '/home');
  const sidebar = page.locator('.site-header');
  const trigger = sidebar.getByRole('button', {name: 'Apariencia'});
  const bounds = await trigger.boundingBox();
  const brand = await sidebar.locator('.brand').boundingBox();
  const header = width > 760 ? await sidebar.boundingBox() : {x: 0, width};
  assert.ok(bounds.width >= 44 && bounds.height >= 44);
  assert.ok(bounds.x >= brand.x + brand.width - 1 && bounds.x + bounds.width <= header.x + header.width + 1);
  await trigger.click();
  const picker = page.getByRole('dialog', {name: 'Apariencia'});
  await picker.locator('label:has(input[value="tinted"])').click();
  assert.equal(await page.locator('html').getAttribute('data-material'),'tinted');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('html').getAttribute('data-material'),'solid');
  await picker.locator('label:has(input[value="glass"])').click();
  assert.equal(await page.locator('html').getAttribute('data-material'),'glass');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement?.matches('.site-header .display-trigger'));
  for(const path of ['/home','/content?view=requests','/requests/new','/plans','/requests']) {
   await page.goto(w.origin+path);await fit();
   if(out&&[390,1440].includes(width))await page.screenshot({path:resolve(out,`${path.split('?')[0].replaceAll('/','_')}-${width}.png`),fullPage:true});
  }
  if(width>760){
   await page.goto(w.origin+'/home');const principal=await page.locator('.site-header').boundingBox(),row=await page.locator('#workspace-nav>a').first().boundingBox();
   await page.goto(w.origin+'/content');const module=await page.locator('.site-header').boundingBox(),moduleRow=await page.locator('#workspace-nav>a').first().boundingBox();
   assert.equal(module.width,principal.width,'Identical sidebar width');assert.equal(moduleRow.height,row.height,'Identical navigation row height');assert.ok(Math.abs(moduleRow.width-row.width)<=1,'Identical navigation insets');
   await page.goto(w.origin+'/wallet/management?section=programs');await page.locator('.module-tabs [data-tab=programs]').waitFor();const wallet=await page.locator('.site-header').boundingBox(),walletRow=await page.locator('#workspace-nav>a').first().boundingBox();assert.equal(wallet.width,principal.width,'Wallet sidebar width');assert.equal(walletRow.height,row.height,'Wallet navigation row height');assert.ok(Math.abs(walletRow.width-row.width)<=1,'Wallet navigation insets');await fit();
  }
  await page.goto(w.origin+'/content?view=requests');
  assert.ok(await page.locator('.workspace-chrome').evaluate(bar=>{
    return [...bar.querySelectorAll('.site-header .brand,.workspace-topbar > *')].every(el=>{
      const container=matchMedia('(max-width:760px)').matches?bar:el.closest('.site-header,.workspace-topbar');
      const r=container.getBoundingClientRect(),b=el.getBoundingClientRect();
      return !b.width || (b.left>=r.left-1 && b.right<=r.right+1 && b.top>=r.top-1 && b.bottom<=r.bottom+1);
    });
  }),'Content controls must stay inside the navigation bar');
  if(width<760){await page.getByRole('button',{name:'Abrir navegación'}).click();assert.equal(await page.locator('#workspace-nav').isVisible(),true);await page.getByRole('button',{name:'Cerrar navegación',exact:true}).first().focus();await page.keyboard.press('Escape');assert.equal(await page.locator('#workspace-nav').isVisible(),false);}
  await page.getByLabel('Diseño para redes',{exact:false}).check();assert.equal(await page.locator('[data-price-service=VIDEO]').isVisible(),false);assert.equal(await page.locator('[data-price-service=GRAPHIC]').isVisible(),true);
  await page.goto(w.origin+'/plans');
  await page.getByRole('button',{name:'Añadir una unidad de Video individual',exact:true}).click();await page.getByRole('button',{name:'Añadir una unidad de Contenido mensual',exact:true}).click();
  await page.locator('[data-catalog-filters] summary').click();await page.getByLabel('Tipo de oferta').selectOption('individual');assert.equal(await page.locator('[data-name="Contenido mensual"]').isVisible(),false);assert.match(await page.locator('[data-package-lines]').innerText(),/Contenido mensual/);
  await page.getByRole('button',{name:'Añadir una unidad de Proyecto web a medida',exact:true}).click();assert.match(await page.locator('[data-package-totals]').innerText(),/Subtotal conocido/);await fit();
 }
 await page.goto(w.origin+'/requests/new?area=SOCIAL');await page.locator('.request-options summary').click();await page.getByLabel('Tipo de solicitud').selectOption('VISIT');assert.equal(await page.locator('[data-visit]').isVisible(),true);assert.equal(await page.locator('[name=quantity]').isEnabled(),false);
 assert.equal(await page.getByLabel('Teléfono de contacto',{exact:true}).inputValue(),'+593991234567');await page.getByLabel('Teléfono de contacto',{exact:true}).fill('0987654321');
 await page.getByLabel('¿Qué quieres lograr?').fill('Grabación ficticia');await page.getByRole('button',{name:'Enviar solicitud',exact:true}).click();await page.waitForURL(/\/requests\/[a-f0-9-]+$/);assert.match(await page.locator('h1').innerText(),/Grabación ficticia/);
 for(const width of [320,390,761,1024,1440]){
  await page.setViewportSize({width,height:900});
  await page.goto(w.origin+'/account');await fit();
  const me=page.locator('.me-hub');
  await me.locator('[name=me-palette][value=dark]').check();
  await me.locator('[name=me-finish][value=tinted]').check();
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
  assert.equal(await page.locator('html').getAttribute('data-material'),'tinted');
  const contact=me.locator('details:has(form[action="/account/contact"])');
  await contact.locator('summary').click();
  const phone=contact.locator('input[name=phone]'),original=await phone.inputValue();
  await phone.fill('099');await phone.blur();
  assert.equal(await phone.getAttribute('aria-invalid'),'true');
  await contact.locator('[data-me-cancel]').click();
  assert.equal(await phone.inputValue(),original);
  assert.equal(await phone.getAttribute('aria-invalid'),null);
  assert.equal(await contact.locator('.identity-feedback').textContent(),'');
  await me.locator('details:has([name=current]) summary').click();
  await me.locator('[name=current]').fill('Prueba');await fit();
  await me.locator('form[action="/account/password"] [data-me-cancel]').click();
  assert.equal(await me.locator('[name=current]').inputValue(),'');
  await me.locator('[name=me-palette][value=system]').check();
  await me.locator('[name=me-finish][value=glass]').check();
  await me.locator('a.me-balance').click();await page.waitForURL('**/billing');await fit();
 }
 assert.deepEqual(errors,[]);
 if(out)await writeFile(resolve(out,'result.json'),JSON.stringify({status:'PASS',widths:[320,390,761,1024,1440],data:'fictional'},null,2));
 console.log('RESULTADO=LUMINA_BROWSER_UI_PASS');
} catch(error) {
 if(out){await mkdir(out,{recursive:true});await writeFile(resolve(out,'error.txt'),String(error.stack||error));}
 console.log('RESULTADO=LUMINA_BROWSER_UI_FAILED');process.exitCode=1;
} finally {if(browser)await browser.close();for(const close of cleanups.reverse())await close();}

// Disposable accounts and provider fixture: never operates a production business.
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {priorWalletTrial,agency,portal,password,documentFor} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import {localDay} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';
import {upcomingCut} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/cut-outlook.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],t={after:fn=>cleanup.push(fn)},output=process.env.LUMINA_UI_EVIDENCE;
let browser;
async function checkTermsAppearance(page,booked=false) {
 for(const mode of ['light','dark'])for(const material of ['glass','tinted','solid']) {
   await page.evaluate(([mode,material])=>{
     for(const [key,value] of [['lumina.appearance',mode],['lumina.finish',material]]){
       localStorage.setItem(key,value);window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));
     }
   },[mode,material]);
   await page.waitForFunction(([color,material])=>{
     const el=document.documentElement;
     return el.dataset.material===material&&getComputedStyle(el).colorScheme===color;
   },[mode,material],{timeout:3600});
   await page.waitForTimeout(150);
   const samples=await page.evaluate(booked=>{
     const luminance=channels=>channels.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
       .reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0);
     const paint=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
     const rgb=s=>{
       paint.clearRect(0,0,1,1);paint.fillStyle=s;paint.fillRect(0,0,1,1);
       const [r,g,b,a]=paint.getImageData(0,0,1,1).data;
       return [r,g,b,a/255];
     };
     const selectors=booked
       ? ['h3','strong','dt','dd time','p:not(.billing-plan-price)','p.muted'].map(key=>'.first-wallet-charge '+key)
       : ['.wallet-next p','.wallet-review-bill .wallet-price','.wallet-review-bill dt','.wallet-review-bill dd','.wallet-renewal','.wallet-confirm .check span','.wallet-confirm a'];
     return selectors.map(selector=>{
       const node=document.querySelector(selector);
       const panel=node.closest('.wallet-next,.wallet-review-bill,.wallet-acceptance,.first-wallet-charge');
       const bg=rgb(getComputedStyle(panel).backgroundColor),fg=rgb(getComputedStyle(node).color);
       const alpha=bg[3]??1;
       const contrast=base=>{
         const a=luminance(fg),b=luminance(bg.map(v=>alpha*v+(1-alpha)*base));
         return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
       };
       return [selector,Math.min(contrast(0),contrast(255))];
     });
   },booked);
   for(const [selector,ratio] of samples){
     assert.ok(ratio>=4.5,mode+' '+material+' '+selector+' '+ratio.toFixed(2));
   }
 }
}
try {
 mock.timers.enable({apis:['Date'],now:new Date('2027-01-01T04:59:00Z')});
 const native=await fakeLoyalty(t,fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url)),{
  // The trial ended without a paid plan. An empty cut and an unreachable ledger are different states.
  outlook:(tenant,requested)=>{
   const cut=requested||upcomingCut(localDay());
   const sync=w.db.get('SELECT c.revision FROM wallet_calendar_sync c JOIN companies b ON b.id=c.company_id WHERE b.loyalty_tenant=?',tenant);
   return {cut,due:cut.slice(0,8)+'15',revision:sync?.revision??0,lines:[]};
  }
 });
 const w=await portal(t,native.origin,{platformToken:native.platformToken}),admin=await agency(w);
 assert.equal((await admin.post('/plans',{catalog_version:'SIMPLE',name:'Wallet de mi negocio',description:'Fidelización y soporte.',term:'MONTHLY',price_type:'FIXED',price:'13.75',WALLET:'1',confirm_offer:'yes'})).status,303);
 assert.equal((await admin.post('/plans',{catalog_version:'SIMPLE',name:'Wallet con Contenido',description:'Tarjetas y videos para redes.',term:'MONTHLY',price_type:'FIXED',price:'30',VIDEO:'2',WALLET:'1',wallet_gift:'yes',confirm_offer:'yes'})).status,303);
 assert.equal((await admin.post('/plans',{catalog_version:'SIMPLE',name:'Wallet anual',term:'ANNUAL',price_type:'FIXED',price:'50',WALLET:'1',confirm_offer:'yes'})).status,303);
 browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 if(output)await mkdir(output,{recursive:true});
 const errors=[];
 for(const javaScriptEnabled of [true,false]) {
  mock.timers.setTime(Date.parse('2027-01-01T04:59:00Z'));
  const session=w.session(),document=documentFor('browser-'+javaScriptEnabled);
  assert.equal((await session.post('/register',{company:'Comercio de prueba',name:'Responsable',document,ruc:document+'001',phone:'0991234567',password,consent:'yes',category:'CAFE'})).status,303);
  await session.get('/welcome');await session.post('/welcome',{service:'LATER'});await session.get('/services');
  const {company_id:tenant}=w.db.get('SELECT company_id FROM accounts WHERE document=?',document);
  const otherPlans=w.db.all('SELECT id,company_id,starts_on,ends_before FROM wallet_schedules WHERE company_id<>? ORDER BY id',tenant);
  if(!javaScriptEnabled)assert.ok(otherPlans.length>0);
  const context=await browser.newContext({javaScriptEnabled,reducedMotion:'reduce'});
  await context.addCookies([{name:'lumina_session',value:session.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
  await context.route('**/*',route=>new URL(route.request().url()).origin===w.origin?route.continue():route.abort());
  await context.addInitScript(()=>{
    window.welcomeFlashes=[];
    const observer=new MutationObserver(records=>{
      for (const record of records)for(const node of record.addedNodes){
        if(node.nodeType!==1)continue;
        for(const title of node.matches('h1')?[node]:node.querySelectorAll('h1')){
          if(/(Que una visita|Dales un motivo)/i.test(title.textContent))window.welcomeFlashes.push(title.textContent);
        }
      }
    });
    observer.observe(document,{childList:true,subtree:true});
  });
  await context.route('**/wallet-api/api/staff/dashboard*',async route=>{
    await new Promise(done=>setTimeout(done,280));await route.continue();
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const fit=async()=>{
    const overflowing=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 ? [] :
      Array.from(document.querySelectorAll('main *')).filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className+' '+e.textContent.trim().slice(0,45)+' '+e.parentElement.className+' '+Math.round(e.getBoundingClientRect().right)).slice(0,12));
    assert.deepEqual(overflowing,[],`Overflow at ${page.viewportSize().width} on ${page.url()}: ${overflowing.join(', ')}`);
  };
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:1000});await page.goto(w.origin+'/plans/wallet');await fit();
   assert.equal(await page.locator('form[action="/plans/wallet/choice"]').count(),0);
   const picks=page.locator('.wallet-hero a[href^="#oferta-"]');
   assert.equal(await picks.count(),2);
   for(const [i,kind] of ['mensual','anual'].entries()){
     const option=picks.nth(i);
     assert.match(await option.innerText(),new RegExp(kind,'i'));
     await option.click();
     const id=await option.getAttribute('href');
     assert.equal(await page.evaluate(()=>location.hash),id);
     const target=page.locator(id);
     assert.equal(await target.locator('h3').innerText(),'Wallet '+kind);
     assert.ok(await target.evaluate(n=>n.getBoundingClientRect().top>=0&&n.getBoundingClientRect().top<innerHeight));
   }
   for(const kind of ['mensual','anual'])assert.equal(await page.getByRole('button',{name:'Revisar plan '+kind,exact:true}).count(),1);
   assert.match(await page.locator('main').innerText(),/tu primer mes de Wallet es gratis/i);
   assert.ok(await page.getByRole('button',{name:'Revisar para después de mi prueba',exact:true}).count()>0);
   if(output&&javaScriptEnabled)await page.screenshot({path:resolve(output,'trial-'+width+'.png'),fullPage:true});
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(w.origin+'/plans');await fit();
  const direct=page.getByRole('button',{name:'Revisar Wallet de mi negocio',exact:true});
  await direct.click();
  const review=page.getByRole('heading',{name:'Confirma tu plan de Wallet',exact:true});
  await review.waitFor();const draftUrl=page.url();
  assert.match(await page.locator('main').innerText(),/Al confirmar hoy pagas\s*\$\s*0,00/);
  assert.match(await page.locator('main').innerText(),/1 de febrero de 2027/);
  const consent=page.getByRole('checkbox',{name:/Acepto los términos de uso y cobro de Wallet\. Autorizo la activación automática el 1 de febrero de 2027 por \$\s*13,75 al mes y la renovación mensual\./});
  assert.equal(await consent.isChecked(),false);
  assert.ok(await consent.evaluate(el=>el.required&&!el.checkValidity()));
  if(javaScriptEnabled)await checkTermsAppearance(page);
  assert.equal(await page.locator('.wallet-confirm a').getAttribute('href'),'/terms#wallet-plan');
  await page.getByRole('button',{name:'Confirmar para después de mi prueba',exact:true}).click();
  assert.equal(page.url(),draftUrl);
  assert.equal(await consent.isChecked(),false);
  assert.equal(w.db.get('SELECT COUNT(*) AS n FROM wallet_schedules WHERE company_id=?',tenant).n,0);
  assert.deepEqual(w.db.all('SELECT id,company_id,starts_on,ends_before FROM wallet_schedules WHERE company_id<>? ORDER BY id',tenant),otherPlans);
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});await fit();}
  await page.setViewportSize({width:390,height:844});
  await page.goBack();
  const resume=page.getByRole('link',{name:'Continuar mi selección de Wallet de mi negocio',exact:true});
  await direct.or(resume).first().click();await review.waitFor();assert.equal(page.url(),draftUrl);
  await page.goto(w.origin+'/plans');
  await page.getByRole('link',{name:'Continuar mi selección de Wallet de mi negocio',exact:true}).click();
  await review.waitFor();assert.equal(page.url(),draftUrl);
  await page.getByRole('button',{name:'Descartar esta selección',exact:true}).click();
  priorWalletTrial(w.db,tenant);
  await page.goto(w.origin+'/plans/wallet');
  await page.getByRole('button',{name:'Reanudar mi prueba gratuita'}).click();await page.waitForURL(w.origin+'/wallet');
  mock.timers.setTime(Date.parse('2027-02-01T05:01:00Z'));
  assert.equal((await session.post('/login',{document,password})).status,303);
  await context.addCookies([{name:'lumina_session',value:session.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
  await page.goto(w.origin+'/home');assert.match(await page.locator('main').innerText(),/¿Quieres continuar con Wallet/);
  await page.goto(w.origin+'/plans/wallet');await page.getByRole('button',{name:'Ahora no'}).click();
  assert.doesNotMatch(await page.locator('main').innerText(),/¿Quieres continuar con Wallet/);
  for(const width of [320,390,1024,1440]) {
   await page.setViewportSize({width,height:1000});
   for(const path of ['/plans','/plans/wallet','/wallet','/services']) {
    const response=await page.goto(w.origin+path);assert.equal(response.status(),200);await fit();
    if(output && path==='/plans/wallet' && javaScriptEnabled && [390,1440].includes(width))await page.screenshot({path:resolve(output,'plans-'+width+'.png'),fullPage:true});
    assert.doesNotMatch(await page.locator('body').innerText(),/identificación del proveedor|Por confirmar/);
    if(path==='/plans/wallet'){
     assert.match(await page.locator('.wallet-next').innerText(),/Sin períodos de pago confirmados para este corte/);
     const tabs=page.locator('.wallet-tabs a');
     assert.equal(await tabs.count(),2);
     assert.ok(await tabs.evaluateAll((links,width)=>links.every(link=>{
      const rect=link.getBoundingClientRect();
      return rect.left>=0&&rect.right<=width+1&&rect.height>=44&&link.scrollWidth<=link.clientWidth+1;
     }),width),'Los dos tipos de plan deben poder leerse y tocarse completos');
    }
   }
  }
  await page.goto(w.origin+'/wallet');assert.equal(new URL(page.url()).pathname,'/plans/wallet');
  assert.equal(await page.getByRole('button',{name:'Elegir plan mensual'}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'Elegir plan anual'}).isVisible(),true);
  await page.getByRole('link',{name:'Wallet con otros servicios'}).click();
  assert.equal(await page.getByRole('heading',{name:'Wallet con Contenido'}).isVisible(),true);
  await page.getByRole('link',{name:'Solo Wallet',exact:true}).click();
  await page.getByText('Otras ofertas de Wallet',{exact:true}).click();
  await page.getByRole('article').filter({has:page.getByRole('heading',{name:'Wallet de mi negocio',exact:true})}).getByRole('button',{name:'Elegir este plan'}).click();
  await page.getByRole('button',{name:'Aceptar y activar Wallet',exact:true}).waitFor();
  assert.match(await page.locator('body').innerText(),/13,75/);
  assert.doesNotMatch(await page.locator('body').innerText(),/Lúmina revisará tu selección/);
  const confirmation=page.getByRole('checkbox',{name:/Acepto los términos de uso y cobro de Wallet\. Autorizo la activación hoy por \$\s*13,75 al mes y la renovación mensual\./});
  assert.equal(await confirmation.isChecked(),false);
  for(const width of [390,1440]) {
   await page.setViewportSize({width,height:1000});await fit();
   if(output)await page.screenshot({path:resolve(output,`wallet-review-${javaScriptEnabled}-${width}.png`),fullPage:true});
  }
  await confirmation.check();await page.getByRole('button',{name:'Aceptar y activar Wallet',exact:true}).click();
  await page.getByRole('heading',{name:'Suscripción confirmada',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Aceptar y activar Wallet',exact:true}).count(),0);
  await page.getByRole('link',{name:'Abrir Wallet',exact:true}).click();await page.waitForURL(w.origin+'/wallet');
  assert.equal(await page.getByRole('link',{name:'Volver a Lúmina',exact:true}).count(),0);
  assert.equal(await page.locator('main#wallet-workspace #app').count(),1);
  const company=w.db.get('SELECT company_id FROM accounts WHERE document=?',document);
  assert.equal(w.db.get("SELECT status FROM company_services WHERE company_id=? AND service='WALLET'",company.company_id).status,'ACTIVE');
  assert.equal(w.db.get('SELECT count(*) n FROM contracts WHERE company_id=?',company.company_id).n,1);
  await page.goto(w.origin+'/plans/wallet');assert.match(await page.locator('body').innerText(),/Wallet está incluida en tu plan/);
  await page.getByRole('link',{name:'Abrir Wallet',exact:true}).click();await page.waitForURL(w.origin+'/wallet');
  if(javaScriptEnabled){
    await page.locator('body.staff-mode, #content').first().waitFor();
    assert.deepEqual(await page.evaluate(()=>window.welcomeFlashes),[]);
  }
  await page.goto(w.origin+'/plans?view=catalog');
  const existing=page.locator('[data-package]').filter({has:page.getByRole('heading',{name:'Wallet de mi negocio',exact:true})});
  assert.equal(await existing.locator('[data-package-quantity]').count(),0);
  await page.goto(w.origin+'/plans/wallet');
  assert.equal(await page.locator('#planes-wallet').getAttribute('open'),null);
  await page.getByText('Comparar y cambiar de plan',{exact:true}).click();
  const annual=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Wallet anual',exact:true})});
  await annual.getByRole('button',{name:'Cambiar a anual'}).click();
  await page.getByRole('checkbox',{name:/Acepto los términos de uso y cobro de Wallet\. Autorizo la activación automática el .* por \$\s*50,00 al año y la renovación anual\./}).check();
  await page.getByRole('button',{name:'Confirmar para el próximo período'}).click();
  await page.getByRole('heading',{name:'Tu cambio está programado'}).waitFor();
  await page.getByRole('link',{name:'Ver mi suscripción',exact:true}).click();await page.waitForURL(w.origin+'/plans/wallet');
  await page.getByText('Comparar y cambiar de plan',{exact:true}).click();
  assert.match(await annual.innerText(),/Cambio programado/);
  assert.equal(await annual.getByRole('button').count(),0);
  if(javaScriptEnabled){
    const trial=w.session(),newOwner=documentFor('browser-after-trial');
    assert.equal((await trial.post('/register',{company:'Tienda del centro',name:'Responsable',document:newOwner,ruc:newOwner+'001',phone:'0991234567',password,consent:'yes',category:'CAFE'})).status,303);
    await trial.get('/welcome');await trial.post('/welcome',{service:'LATER'});await trial.get('/services');
    await context.addCookies([{name:'lumina_session',value:trial.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
    await page.setViewportSize({width:390,height:844});
    await page.goto(w.origin+'/plans/wallet');
    await page.getByRole('button',{name:'Revisar plan mensual',exact:true}).click();
    const signup=page.locator('.wallet-confirm input[name="confirm"]');
    await signup.check();
    const termsPage=page.url();
    await page.goto(w.origin+'/services');await page.goBack();
    await page.waitForURL(termsPage);
    assert.equal(await signup.isChecked(),false);
    assert.equal(await signup.getAttribute('autocomplete'),'off');
    await signup.check();
    await page.getByRole('button',{name:'Confirmar para después de mi prueba'}).click();
    await page.getByRole('heading',{name:'Tu cambio está programado',exact:true}).waitFor();
    const trialCompany=w.db.get('SELECT company_id FROM accounts WHERE document=?',newOwner).company_id;
    const scheduled=w.db.all('SELECT starts_on,consent_on FROM wallet_schedules WHERE company_id=?',trialCompany);
    assert.deepEqual(scheduled.map(row=>[row.starts_on,row.consent_on]),[['2027-03-02','2027-02-01']]);
    await page.goto(w.origin+'/plans/wallet');
    assert.equal(await page.getByRole('heading',{name:'Tu plan está confirmado'}).count(),1);
    assert.match(await page.locator('.first-wallet-charge').innerText(),/1 sucursal × \$\s*5,00 por mes/);
    await checkTermsAppearance(page,true);
    for(const width of [320,390,1440]){await page.setViewportSize({width,height:844});await fit();}
    await page.setViewportSize({width:320,height:590});
    await page.goto(w.origin+'/services');
    const card=page.locator('.sc-row[data-service="WALLET"]');
    assert.match(await card.innerText(),/Wallet mensual se activa automáticamente el 2 mar 2027/);
    await card.getByRole('link',{name:'Cancelar renovación de Wallet'}).click();
    const consent=page.locator('.sc-decision-form input[name=confirm]');
    assert.equal(await consent.isChecked(),false);await consent.check();
    await page.getByRole('button',{name:'Confirmar cancelación'}).click();
    await page.waitForURL('**/services/manage/wallet?saved=*');
    assert.match(await page.locator('.sc-decision p[role=status]').innerText(),/La prueba terminará sin cobro/);
    assert.equal(w.db.get('SELECT COUNT(*) n FROM contracts WHERE company_id=? AND cancelled_at IS NULL',trialCompany).n,0);
    await page.getByRole('link',{name:'Volver a Mis servicios'}).click();
    assert.match(await card.innerText(),/La prueba termina sin cobro/);
    assert.equal(await card.getByRole('link',{name:'Cancelar renovación de Wallet'}).count(),0);
    await fit();
  }
  await context.close();
 }
 assert.deepEqual(errors,[]);
 if(output)await writeFile(resolve(output,'result.json'),JSON.stringify({status:'PASS',fictional:true,widths:[320,390,1024,1440],javascript:[true,false],ownerSelfActivation:true,deviceTest:'PENDING'},null,2));
 console.log('RESULTADO=WALLET_CHECKOUT_BROWSER_PASS');
} catch(error) {
 if(output){await mkdir(output,{recursive:true});await writeFile(resolve(output,'error.txt'),String(error.stack||error));}
 console.log('RESULTADO=WALLET_CHECKOUT_BROWSER_FAILED');process.exitCode=1;
} finally {if(browser)await browser.close();for(const close of cleanup.reverse())await close();}

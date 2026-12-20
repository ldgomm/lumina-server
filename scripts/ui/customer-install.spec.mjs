// Run exclusively on a disposable desktop. The public smoke test stays signed out.
// A local run may also receive a throwaway join path and a loopback origin.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
assert.equal(process.env.LUMINA_DISPOSABLE_DESKTOP,'yes','Se requiere un escritorio de prueba desechable.');
const {chromium}=createRequire(import.meta.url)('playwright');
const live=process.env.LUMINA_PUBLIC_INSTALL_CHECK==='yes';
const origin=live?'https://wallet.premierdarkcoffee.com':process.env.WALLET_TEST_ORIGIN;
const path=process.env.WALLET_TEST_JOIN;
if(!live){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d{4,5}$/);
  assert.match(path,/^\/join\/[a-z0-9-]+$/);
  assert.equal(process.env.LUMINA_DISPOSABLE_WALLET,'yes');
}
const ctx=await chromium.launchPersistentContext('',{headless:false,executablePath:process.env.LOYALTY_UI_CHROMIUM,
  viewport:null,locale:'es-EC',args:['--disable-sync','--disable-background-networking']});
ctx.setDefaultTimeout(12000);
const app={manifestId:origin+'/app'};
let cdp,added=false;
try{
  const page=await ctx.newPage();
  const response=await page.goto(origin+'/app/install');
  assert.equal(response.status(),200);
  await page.waitForFunction(()=>Boolean(navigator.serviceWorker?.controller));
  await page.locator('details[open]').waitFor();
  cdp=await ctx.newCDPSession(page);
  const manifest=await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors,[]);
  const data=JSON.parse(manifest.data);
  assert.equal(data.id,'/app');
  assert.equal(data.name,'Lúmina Wallet');
  assert.equal(data.start_url,'/app');
  assert.equal(data.display,'standalone');
  const reasons=await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(reasons.installabilityErrors,[]);
  if(!live){
    await page.goto(origin+path);
    const form=page.locator('#enroll');
    await form.locator('[name=name]').fill('Cliente de ejemplo');
    await form.locator('[name=document]').fill('DEMO10001');
    await form.locator('[name=phone]').fill('099 123 4567');
    await form.locator('[name=acceptedTerms]').check();
    const registration=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/public/'+path.split('/').at(-1)+'/join');
    await form.locator('button[type=submit]').click();
    assert.equal((await registration).ok(),true);
    await page.locator('[data-save]').click();
    await page.locator('.detail .face').waitFor();
    await page.goto(origin+'/app/install');
  }
  await cdp.send('PWA.install',app);
  added=true;
  await cdp.send('PWA.changeAppUserSettings',{...app,displayMode:'standalone'});
  console.log('WALLET INSTALL OK',live?'HTTPS':'LOCAL');
  const launch=async()=>{
    const pending=ctx.waitForEvent('page');
    await cdp.send('PWA.launch',app);
    const screen=await pending;
    await screen.waitForURL(origin+'/app');
    await screen.waitForFunction(()=>matchMedia('(display-mode: standalone)').matches);
    await screen.locator('#nav [aria-current=page]').waitFor();
    assert.equal(await screen.locator('[data-install-link]:visible').count(),0);
    return screen;
  };
  if(!live){
    const first=await launch();
    await first.locator('.card-box [data-qr]').click();
    await first.waitForFunction(()=>document.querySelector('.qr-frame img')?.naturalWidth>=200);
    await first.close();
    const second=await launch();
    assert.equal(await second.locator('.card-box').count(),1);
    await second.close();
    await ctx.clearCookies();
    console.log('SAVED CARD + QR + REOPEN OK');
  }
  const blank=await launch();
  await blank.locator('.intro').waitFor();
  assert.equal(await blank.locator('.card-box').count(),0);
  assert.equal(await blank.locator('[data-qr]').count(),0);
  await blank.locator('.intro [data-go=add]').click();
  await blank.locator('#business-link').waitFor();
  assert.equal(blank.url(),origin+'/app/add');
  await blank.close();
  await cdp.send('PWA.uninstall',app);
  added=false;
  console.log('SIGNED OUT + STANDALONE + UNINSTALL OK');
}finally{
  if(added)await cdp.send('PWA.uninstall',app).catch(()=>{});
  await ctx.close();
}

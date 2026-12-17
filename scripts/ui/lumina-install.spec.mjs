// Use only inside an ephemeral desktop. The browser creates and removes an OS application.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {agency,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
assert.equal(process.env.LUMINA_DISPOSABLE_DESKTOP,'yes','Se necesita un escritorio de prueba desechable.');
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],t={after:f=>cleanup.push(f)};
let ctx,cdp,app,added=false;
try{
  const w=await portal(t);
  await agency(w);
  const business=await owner(w,'Café de ejemplo','test-standalone');
  ctx=await chromium.launchPersistentContext('',{headless:false,executablePath:process.env.LOYALTY_UI_CHROMIUM,
    viewport:null,locale:'es-EC',args:['--disable-sync','--disable-background-networking']});
  ctx.setDefaultTimeout(12000);
  await ctx.addCookies([{name:'lumina_session',value:business.client.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
  const page=await ctx.newPage();
  await page.goto(w.origin+'/install');
  await page.waitForFunction(()=>navigator.serviceWorker?.controller!==null);
  cdp=await ctx.newCDPSession(page);
  const manifest=await cdp.send('Page.getAppManifest');
  assert.deepEqual(manifest.errors,[]);
  const m=JSON.parse(manifest.data);
  assert.equal(m.display,'standalone');
  const reasons=await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(reasons.installabilityErrors,[]);
  console.log('MANIFEST + INSTALLABILITY OK');
  app={manifestId:new URL(m.id,w.origin).href};
  const result=await cdp.send('PWA.install',app);
  added=true;
  console.log('INSTALLED',JSON.stringify(result));
  // The protocol's install command retains Chromium's default opening preference.
  // Exercise the explicit app-window choice, which belongs to the user.
  await cdp.send('PWA.changeAppUserSettings',{...app,displayMode:'standalone'});
  const launch=async path=>{
    const existing=new Set(ctx.pages());
    const {targetId}=await cdp.send('PWA.launch',app);
    // Chromium may return a tab target which owns a separate page target.
    let screen;
    for(let i=0;i<100&&!screen;i++){
      screen=ctx.pages().find(p=>!existing.has(p)&&!p.isClosed());
      if(!screen)await page.waitForTimeout(100);
    }
    assert.ok(screen,'La aplicación debe abrir una ventana propia');
    await screen.waitForURL(w.origin+path);
    const {targetInfo}=await cdp.send('Target.getTargetInfo',{targetId});
    assert.equal(targetInfo.url,w.origin+path);
    await screen.waitForLoadState('load');
    console.log('MODE',await screen.evaluate(()=>['standalone','minimal-ui','browser','window-controls-overlay'].filter(m=>matchMedia('(display-mode: '+m+')').matches)));
    await screen.waitForFunction(()=>matchMedia('(display-mode: standalone)').matches,null,{timeout:3600});
    console.log('STANDALONE',path);
    return screen;
  };
  const main=await launch('/home');
  await main.locator('#workspace-nav').waitFor({state:'attached'});
  await main.goto(w.origin+'/install',{referer:w.origin+'/account'});
  await main.getByText('Lúmina ya está instalada en este dispositivo.').waitFor();
  assert.equal(await main.locator('[data-install]').isVisible(),false);
  await main.close();
  await ctx.clearCookies();
  const login=await launch('/login');
  assert.doesNotMatch(await login.locator('body').innerText(),/Café de ejemplo/);
  await login.close();
  await cdp.send('PWA.uninstall',app);
  added=false;
  console.log('UNINSTALLED + PWA_CYCLE_OK');
}finally{
  if(added)await cdp.send('PWA.uninstall',app).catch(()=>{});
  await ctx?.close();
  for(const fn of cleanup.toReversed())await fn();
}

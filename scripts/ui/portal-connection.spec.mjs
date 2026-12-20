import assert from 'node:assert/strict';
import {channel} from 'node:diagnostics_channel';
import {createRequire} from 'node:module';
import {examplePortal} from './example-portal.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],seen=[],probes=[],errors=[];
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
try{
  const {world,business}=await examplePortal(cleanup);
  const host=new URL(world.origin).host;
  const requests=channel('http.server.request.start');
  // Observe the actual HTTP server, including worker-initiated requests.
  const track=({request:r})=>{
    if(r.headers.host!==host)return;
    seen.push([r.method,r.url,r.headers['service-worker-navigation-preload']]);
    if(r.url==='/manifest.webmanifest'&&r.headers['sec-fetch-dest']==='empty'){
      probes.push([r.method,Boolean(r.headers.cookie),Boolean(r.headers.referer)]);
    }
  };
  requests.subscribe(track);
  cleanup.push(()=>requests.unsubscribe(track));
  const count=(method,path)=>seen.filter(([m,p])=>m===method&&path===p).length;
  const ctx=await browser.newContext({locale:'es-EC',viewport:{width:320,height:548},colorScheme:'light'});
  const [name,value]=business.client.cookie.split('=');
  await ctx.addCookies([{url:world.origin,name,value,httpOnly:true,sameSite:'Strict'}]);
  const page=await ctx.newPage();
  page.setDefaultTimeout(18000);
  page.on('pageerror',e=>errors.push(e.message));
  const go=async path=>assert.equal((await page.goto(world.origin+path)).status(),200,path);
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const cached=async()=>page.evaluate(async()=>{
    const keys=await caches.keys();
    return Promise.all(keys.map(async key=>(await (await caches.open(key)).keys()).map(r=>r.url).sort()));
  });
  const publicOnly=['/assets/lumina-192.png','/assets/offline.css','/assets/offline.js','/offline'].map(path=>world.origin+path);
  await go('/home');
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.evaluate(()=>{
    localStorage.setItem('lumina.appearance','dark');
    localStorage.setItem('lumina.finish','tinted');
  });
  const preload=await page.evaluate(async()=>{
    const {navigationPreload}=await navigator.serviceWorker.ready;
    return navigationPreload?await navigationPreload.getState():null;
  });
  if(preload)assert.equal(preload.enabled,true);
  await go('/management/activity');
  const embedded='/management/view?section=activity';
  assert.equal(count('GET','/management/activity'),1);
  assert.equal(count('GET',embedded),1);
  if(preload)assert.equal(seen.find(([,url])=>url==='/management/activity')[2],preload.headerValue);
  assert.deepEqual(await cached(),[publicOnly]);
  await go('/account');
  await ctx.setOffline(true);
  // A failed POST is never answered with the cached GET or replayed after reconnect.
  assert.equal(await page.evaluate(async()=>{
    const form=document.querySelector('form[action="/logout"]');
    if(!form)return 'missing';
    try{
      const result=await fetch(form.action,{method:'POST',body:new URLSearchParams(new FormData(form))});
      return result.status;
    }catch{return 'down';}
  }),'down');
  const privatePath='/requests?area=SOCIAL&q=tostado';
  await go(privatePath);
  const heading=page.getByRole('heading',{name:'Sin conexión'});
  await heading.waitFor();
  assert.doesNotMatch(await page.content(),/Café del Patio|tostado|lumina-csrf|<form/);
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
  assert.equal(await page.locator('html').getAttribute('data-material'),'tinted');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),'dark');
  assert.ok(await page.locator('img').evaluate(n=>n.complete&&n.naturalWidth===192));
  const retry=page.getByRole('link',{name:'Volver a intentar'});
  await page.keyboard.press('Tab');
  assert.ok(await retry.evaluate(n=>n===document.activeElement&&n.clientHeight>=44));
  await fit();
  await page.emulateMedia({forcedColors:'active'});
  await page.waitForFunction(()=>document.documentElement.dataset.material==='solid');
  await page.emulateMedia({forcedColors:'none'});
  await page.waitForFunction(()=>document.documentElement.dataset.material==='tinted');
  await page.setViewportSize({width:667,height:320});
  await fit();
  await ctx.setOffline(false);
  await page.getByRole('heading',{name:'Señal recuperada'}).waitFor();
  assert.deepEqual(probes,[['GET',false,false]]);
  assert.equal(count('GET',privatePath),0);
  assert.equal(count('POST','/logout'),0);
  await retry.click();
  await page.locator('#workspace-nav').waitFor({state:'attached'});
  assert.equal(page.url(),world.origin+privatePath);
  assert.equal(count('GET',privatePath),1);
  assert.equal(count('POST','/logout'),0);
  await go('/account');
  await page.locator('form[action="/logout"]').evaluate(form=>form.requestSubmit());
  await page.waitForURL(world.origin+'/');
  assert.equal(count('POST','/logout'),1);
  await go('/home');
  assert.equal(page.url(),world.origin+'/login');
  assert.equal(count('GET','/login'),1);
  assert.ok(!seen.some(([method,,hint])=>method!=='GET'&&hint));
  assert.doesNotMatch(await page.content(),/Café del Patio|tostado|lumina-csrf/);
  assert.deepEqual(await cached(),[publicOnly]);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  for(const fn of cleanup.reverse())await fn();
}
console.log('RESULTADO=RECONEXION_PORTAL_OK');

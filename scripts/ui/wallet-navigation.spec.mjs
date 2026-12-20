// Browser-only exercise. Intercept all requests, including the Wallet API.
// Use no credentials, provider passes or data from a device.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/',import.meta.url);
const dir=process.env.LUMINA_UI_EVIDENCE;
const origin='https://wallet.example.test';
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
const errors=[];
function example(business,name,balance,goal,active=true,favorite=false){
  const reward={kind:'POINTS',name,remaining:String(BigInt(balance)<BigInt(goal)?BigInt(goal)-BigInt(balance):0n),
    program:'Puntos',programId:randomUUID(),balance:String(balance),goal:String(goal)};
  return {id:randomUUID(),business,slug:'ejemplo',theme:{name:business,background:'#275580',symbol:'★'},
    snapshot:randomUUID(),news:0,announcements:[],ready:Number(active&&reward.remaining==='0'),
    favorite,active,highlight:reward,rewards:[reward],otherBalances:[],programs:[],welcome:'¡Hola!'};
}
try{
  const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',locale:'es-EC',reducedMotion:'reduce'});
  const page=await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror',err=>errors.push(err.message));
  const ready=example('Jardín','Un té',200,200,true,true);
  const close=example('Café Azul','Tostada',9007199254740992n,9007199254740993n);
  const far=example('Café Norte','Un pan',9007199254740991n,9007199254740992n);
  const paused=example('Librería','Libreta',8,8,false);
  let cards=[ready,paused,far,close],waitForDetail=false,releaseList=null,detailCount=0;
  const all=cards.slice();
  await ctx.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'){
      errors.push('Unexpected request');return route.abort();
    }
    if(url.pathname==='/api/pocket'){
      if(waitForDetail){
        waitForDetail=false;
        await new Promise(resolve=>{releaseList=resolve;});
      }
      return route.fulfill({json:{connected:true,cards}});
    }
    if(url.pathname.startsWith('/api/pocket/cards/')){
      const card=all.find(c=>c.id===url.pathname.split('/').at(-1));
      detailCount++;
      if(releaseList){releaseList();releaseList=null;}
      return route.fulfill({json:card});
    }
    const asset=url.pathname==='/app'?'app.html':url.pathname.split('/').at(-1);
    const folder=url.pathname.startsWith('/assets/')?'lumina/presentation/assets/':'presentation/customer-wallet/';
    if(!/^[a-zA-Z0-9.-]+\.(html|js|css|png|webmanifest)$/.test(asset))return route.abort();
    return route.fulfill({path:fileURLToPath(new URL(folder+asset,root))});
  });
  const capture=async name=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(dir){await mkdir(dir,{recursive:true});await page.screenshot({path:dir+'/'+name+'.png'});}
  };
  await page.goto(origin+'/app');
  await page.locator('.cards').waitFor();
  await capture('tarjetas');
  await page.locator('[data-tarjetas=favorite]').click();
  assert.equal(await page.locator('.card-box:visible').count(),1);
  await page.locator('[data-tarjetas=ready]').click();
  assert.match(await page.locator('.card-box:visible').innerText(),/Jardín/);
  await page.locator('#search').fill('jardin');
  await page.locator('[data-action=refresh]').click();
  await page.locator('#main:not([aria-busy]) .cards').waitFor();
  assert.equal(await page.locator('#search').inputValue(),'jardin');
  await page.locator('#search').fill('flor');
  await page.locator('.none').waitFor();
  await page.locator('[data-action=clear-filters]').click();
  assert.equal(await page.locator('.card-box:visible').count(),4);
  await page.locator('#nav [data-go=benefits]').click();
  await page.locator('[data-beneficios=ready]').waitFor();
  assert.deepEqual(await page.locator('.reward h2').allTextContents(),['Un té','Tostada','Un pan','Libreta']);
  await page.locator('[data-beneficios=paused]').click();
  assert.equal(await page.locator('.reward:visible h2').innerText(),'Libreta');
  await page.locator('[data-beneficios=pending]').click();
  await page.locator('#search').fill('cafe');
  assert.equal(await page.locator('.reward:visible').count(),2);
  await page.setViewportSize({width:320,height:650});
  await page.emulateMedia({colorScheme:'dark'});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.ok(await page.locator('#nav').evaluate(nav=>{
    const rect=nav.getBoundingClientRect();
    return rect.top>=0 && rect.bottom<=innerHeight && nav.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }));
  await capture('premios');
  const target=page.locator('.shop-link[data-theme-card="'+far.id+'"]');
  await target.focus();
  const y=await page.evaluate(()=>scrollY);
  waitForDetail=true;
  await target.press('Enter');
  await page.locator('.detail').waitFor();
  assert.equal(detailCount,1);
  assert.equal(await page.locator('.detail h1').innerText(),far.business);
  await page.getByRole('link',{name:'Mis beneficios',exact:true}).click();
  await page.locator('#search').waitFor();
  assert.equal(await page.locator('#search').inputValue(),'cafe');
  assert.equal(await page.locator('[data-beneficios=pending]').getAttribute('aria-pressed'),'true');
  assert.ok(await target.evaluate(el=>el===document.activeElement));
  assert.ok(Math.abs((await page.evaluate(()=>scrollY))-y)<3);
  assert.doesNotMatch(page.url(),/cafe/);
  cards=cards.filter(c=>c.id!==far.id);
  await target.click();
  await page.locator('.cards').waitFor();
  assert.equal(await page.locator('.card-box').count(),3);
  assert.doesNotMatch(await page.locator('#main').innerText(),/Café Norte|Un pan/);
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=WALLET_NAVIGATION_PASS');
}finally{await browser.close();}

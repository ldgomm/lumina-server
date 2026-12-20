// The actual Wallet scripts run here with isolated portal accounts and a fictional ledger.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {agency,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.LUMINA_UI_ENGINE||'chromium',output=process.env.LUMINA_UI_EVIDENCE;
const cleanup=[],t={after:f=>cleanup.push(f)};
const sections=['overview','sales','customers','radar','programs','rewards','design','walletHealth','events','qr'];
const views=['overview','requests','production','reviews','corrections','deliveries','publications','metrics','calendar'];
let browser;
try{
  if(output)await mkdir(output,{recursive:true});
  const web=fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url));
  const loyalty=await fakeLoyalty(t,web,{
    radar:{asOf:'2026-12-16T15:00:00Z',timezone:'America/Guayaquil',summary:{late:0,ready:0,near:0,first:0},
      items:[],cohorts:[],total:0,hasMore:false},
    events:[],birthdays:{version:1,settings:{enabled:true,mode:'FIXED',title:'¡Feliz cumpleaños!',
      message:'Celebra este día con tu café favorito.',templates:[]},suggestions:[]},
    design:{displayName:'Café del Río',background:'#173a42',foreground:'#ffffff',label:'#d5ece4',featuredProgramId:null,
      stampSymbol:'★',artworkStyle:'GRADIENT',composition:'PANORAMA',welcome:'Bienvenido',usage:'Presenta tu código en caja.',
      birthdayMessage:'¡Feliz cumpleaños!',logoPng:null},
    customerActivity:days=>({
    days,timezone:'America/Guayaquil',from:'2026-12-01',through:'2026-12-16',customers:[],rewards:[],
    summary:{inactiveCustomers:1,nearCustomers:2,newCustomers:3,registeredCustomers:18,readyCustomers:1,
      periodBuyers:12,periodClaimedRewards:2,periodPurchases:15,periodSpentMinor:24800}
  })});
  const w=await portal(t,loyalty.origin,{platformToken:loyalty.platformToken}),admin=await agency(w);
  const business=await owner(w,'Café del Río','rios',{name:'Camila Torres'});
  assert.equal((await admin.post('/agency/businesses/verify?company='+business.id)).status,303);
  browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({
    headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM}:{})}));
  for(const width of [1440,390,320,820]){
    const ctx=await browser.newContext({viewport:{width,height:width===1440?1040:850},locale:'es-EC',
      ...(width<=390?{isMobile:true,hasTouch:true}:{}),colorScheme:[1440,390].includes(width)?'dark':'light',reducedMotion:'reduce'});
    await ctx.addCookies([{name:'lumina_session',value:business.client.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
    const page=await ctx.newPage(),errors=[];
    page.setDefaultTimeout(8500);
    page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message.slice(0,160),e.stack?.split('\n').slice(0,3).join(' ').slice(0,224));});
    page.on('response',response=>{
      const path=new URL(response.url()).pathname;
      if(path.startsWith('/wallet-api/')&&response.status()>=400)errors.push(path+' '+response.status());
    });
    page.on('popup',()=>errors.push('Nueva ventana'));
    const shot=async name=>{
      if(output&&engine==='chromium')await page.screenshot({caret:'initial',path:resolve(output,name+'-'+width+'.png')});
    };
    const route=name=>page.locator((width<=760?'.mobile-shortcuts':'#workspace-nav')+' a[href="/'+name+'"]').first();
    const check=async(name,tab)=>{
      const ready={radar:'#radarCount:not(:empty)',design:'.wallet-design-panel',events:'#birthdayForm'};
      if(name==='wallet'&&ready[tab])await page.locator(ready[tab]).waitFor();
      await page.waitForTimeout(250);
      await shot(name+'-'+tab);
      assert.equal(ctx.pages().length,1);
      assert.deepEqual(errors,[]);
      assert.equal(await page.locator('.content-sidebar,.workspace-sidebar,#workspaceMenu').count(),0);
      assert.doesNotMatch(await page.locator('body').innerText(),/Volver a Lúmina|NOT_FOUND|Cannot read properties/);
      assert.equal(await page.locator('#workspace-nav a[aria-current=page]').getAttribute('href'),'/'+name);
      assert.equal(await page.locator('.module-track [aria-current=page]').count(),1);
      assert.equal(await page.locator('[id=content]').count(),1);
      const metrics=await page.evaluate(()=>{
        const get=q=>document.querySelector(q).getBoundingClientRect();
        const track=get('.module-track'),active=get('.module-track [aria-current=page]'),side=get('.site-header');
        const bell=document.querySelector('[data-alert-bell]'),b=bell.getBoundingClientRect();
        return {scroll:document.documentElement.scrollWidth,inner:innerWidth,side:side.width,
          active:active.left>=track.left-2&&active.right<=track.right+2,track:track.width,top:track.top,
          hit:bell.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};
      });
      console.log(name,tab,width,JSON.stringify(metrics));
      assert.ok(metrics.scroll<=width+1);
      assert.ok(metrics.active&&metrics.hit);
      if(name==='content'&&['production','reviews','deliveries'].includes(tab)){
        const lanes=page.locator('.rs-lanes a');
        assert.equal(await lanes.count(),3);
        assert.equal(await page.locator('.rs-lanes a[aria-current=page][href*="view='+tab+'"]').count(),1);
        assert.ok(await lanes.evaluateAll((links,width)=>links.every(link=>{
          const rect=link.getBoundingClientRect();
          return rect.left>=0&&rect.right<=width+1&&rect.height>=44&&link.scrollWidth<=link.clientWidth+1;
        }),width),'Las tres etapas deben poder leerse y tocarse sin deslizar la pantalla');
      }
      assert.ok(await route(name).isVisible());
    };
    try{
      await page.goto(w.origin+'/home');
      const sidebar=await page.locator('.site-header').boundingBox();
      await route('wallet').click();
      await page.locator('.module-track [data-tab=overview]').waitFor();
      assert.deepEqual(await page.locator('.module-track [data-tab]').evaluateAll(a=>a.map(t=>t.dataset.tab)),sections);
      await check('wallet','overview');
      if(width>760)assert.equal((await page.locator('.site-header').boundingBox()).width,sidebar.width);
      await page.locator('.module-track [data-tab=overview]').focus();await page.keyboard.press('End');
      assert.equal(await page.evaluate(()=>document.activeElement.dataset.tab),'qr');
      await page.keyboard.press('Enter');
      await page.locator('.join-station').waitFor();
      await check('wallet','qr');
      assert.equal(new URL(page.url()).searchParams.get('section'),'qr');
      await page.reload();
      await page.locator('.join-station').waitFor();
      await page.locator('.module-track [data-tab=programs]').click();
      await page.locator('[data-tab=programs][aria-current=page]').waitFor();
      await check('wallet','programs');
      for(const key of sections.filter(key=>!['overview','sales','qr','programs'].includes(key))){
        await page.locator('.module-track [data-tab="'+key+'"]').click();
        await page.locator('.module-track [data-tab="'+key+'"][aria-current=page]').waitFor();
        await check('wallet',key);
      }
      await route('content').click();
      await page.locator('.module-track a').first().waitFor();
      assert.deepEqual(await page.locator('.module-track a').evaluateAll(a=>a.map(t=>new URL(t.href).searchParams.get('view'))),views);
      if(width>760)assert.equal((await page.locator('.site-header').boundingBox()).width,sidebar.width);
      await check('content','overview');
      if(width<=390){
        await page.getByLabel('Más secciones').click();
        await page.waitForFunction(()=>document.querySelector('.module-track').scrollLeft>0);
      }
      await page.locator('.module-track a[href*="view=corrections"]').click();
      await check('content','corrections');
      await page.locator('.module-track a[href*="view=calendar"]').click();
      await check('content','calendar');
      for(const key of views.filter(key=>!['overview','corrections','calendar'].includes(key))){
        await page.locator('.module-track a[href*="view='+key+'"]').click();
        await page.locator('.module-track a[href*="view='+key+'"][aria-current=page]').waitFor();
        await check('content',key);
      }
      await route('wallet').click();
      await page.locator('.module-track [data-tab=sales]').click();
      await page.locator('#lookup').waitFor();
      await check('wallet','sales');
      await route('home').click();await page.waitForURL(w.origin+'/home');
      assert.deepEqual(errors,[]);
    }catch(error){
      await shot('fallo');
      console.log('FALLO',engine,width,new URL(page.url()).pathname,(await page.locator('body').innerText()).slice(0,130));
      throw error;
    }finally{await ctx.close();}
  }
  console.log('TABS_OK',engine);
}finally{await browser?.close();for(const fn of cleanup.toReversed())await fn();}

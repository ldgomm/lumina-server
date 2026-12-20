// Run with Playwright in an isolated browser context and an in-memory portal.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {agency,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.LUMINA_UI_ENGINE||'chromium';
const output=process.env.LUMINA_UI_EVIDENCE;
const cleanup=[],t={after:fn=>cleanup.push(fn)};
let browser;
try{
  if(output)await mkdir(output,{recursive:true});
  const world=await portal(t),admin=await agency(world);
  const business=await owner(world,'Café del Río','rios',{name:'Camila Torres'});
  const scoped=path=>'/agency'+path+'?company='+business.id;
  const post=async(user,path,values={})=>{
    const res=await user.post(path,values);
    assert.equal(res.status,303,path+' '+res.status);
    return res.location;
  };
  await post(admin,scoped('/businesses/verify'));
  const job=title=>post(business.client,'/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'1',
    title,brief:'Mostrar la preparación artesanal de cada bebida.',phone:'0991234567'});
  const work=await job('Un recorrido por el tostador');
  const id=work.split('/').at(-1);
  await post(admin,scoped(work+'/state'),{status:'APPROVED'});
  await post(admin,scoped(work+'/pieces'),{title:'Del grano a la taza'});
  const p=world.db.get('SELECT * FROM pieces WHERE request_id=?',id),path=work+'/pieces/'+p.id;
  await post(admin,scoped(path+'/edit'),{status:'REVIEW',revision:p.revision});
  await post(admin,scoped(path+'/comment'),{request_key:randomUUID(),comment:'Ajustamos la luz del plano final. ¿Qué te parece el nuevo cierre?'});
  await post(business.client,path+'/comment',{request_key:randomUUID(),comment:'Me gustaría ver más de la preparación del café.'});
  const conversation=await job('Menú de temporada');
  const thread='/requests/cases/work/'+conversation.split('/').at(-1);
  await post(admin,thread+'/reply',{key:randomUUID(),body:'Ya tenemos una propuesta para la nueva carta.',needs_reply:'yes'});
  await job('Fotos para la nueva carta');
  world.db.run("INSERT INTO visits(id,company_id,request_id,starts_at,place,notes,status,created_at) VALUES(?,?,?,?,?,?,'SCHEDULED',?)",
    randomUUID(),business.id,id,new Date(Date.now()+86400000).toISOString(),'Sucursal del centro','',new Date().toISOString());
  browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({
    headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM}:{})}));
  async function screen(width,theme,user){
    const options={viewport:{width,height:width===1440?1100:890},locale:'es-EC',colorScheme:theme,reducedMotion:'reduce',
      ...(width<=400?{isMobile:true,hasTouch:true,deviceScaleFactor:1,
        userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}:{})};
    // Chrome refuses to install apps in incognito. An empty userDataDir creates a temporary profile.
    const ctx=engine==='chromium'&&width===1440?await chromium.launchPersistentContext('',{...options,headless:true,
      ...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM}:{})}):await browser.newContext(options);
    await ctx.addCookies([{name:'lumina_session',value:user.cookie.split('=')[1],url:world.origin,httpOnly:true,sameSite:'Strict'}]);
    const page=await ctx.newPage();
    page.setDefaultTimeout(8500);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message.slice(0,180)));
    page.on('console',msg=>{if(msg.type()==='error'&&!msg.text().includes('Failed to load resource'))errors.push(msg.text().slice(0,180));});
    async function check(name){
      await page.waitForTimeout(260);
      // Playwright's WebKit capture injects a stylesheet that conflicts with the portal's CSP.
      if(output&&engine==='chromium')await page.screenshot({caret:'initial',path:resolve(output,name+'-'+width+(user===admin?'-agencia':'')+'.png')});
      const state=await page.evaluate(()=>{
        const bell=document.querySelector('[data-alert-bell]'),r=bell?.getBoundingClientRect();
        const visible=!bell||r.width>=34&&r.right<=innerWidth+1&&r.left>=-1&&bell.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        const header=bell?.closest('.workspace-chrome,.content-header');
        const height=header?.getBoundingClientRect().height;
        return {width:innerWidth,scroll:document.documentElement.scrollWidth,visible,height};
      });
      console.log(engine,name,width,JSON.stringify(state));
      assert.ok(state.scroll<=width+1,name+' overflow '+JSON.stringify(state));
      assert.ok(state.visible,name+' bell covered');
      if(width<=420&&state.height)assert.ok(state.height<=76,name+' controls wrapped');
      assert.deepEqual(errors,[]);
    }
    try{
      await page.goto(world.origin+'/install');
      await check('instalar');
      if(width<=400)assert.equal(await page.locator('details[open]').getAttribute('data-platform'),'ios');
      if(width===1440&&engine==='chromium'){
        await page.waitForFunction(()=>Boolean(navigator.serviceWorker?.controller));
        const cdp=await ctx.newCDPSession(page);
        const manifest=await cdp.send('Page.getAppManifest');
        assert.deepEqual(manifest.errors,[]);
        assert.equal(JSON.parse(manifest.data).start_url,'/home');
        const reasons=await cdp.send('Page.getInstallabilityErrors');
        assert.deepEqual(reasons.installabilityErrors,[]);
        console.log('INSTALLABILITY OK');
      }
      await page.goto(world.origin+'/home');
      await page.locator('[data-alert-count]:visible').waitFor();
      await check('inicio');
      await page.locator('[data-alert-bell]').click();
      await page.locator('.al-item').first().waitFor();
      await check('avisos');
      if(user===business.client){
        if(width>1000)await page.locator('.al-kinds a[href*="kind=messages"]').click();
        else await page.getByLabel('Tipo de aviso').selectOption('messages');
        await page.locator('.al-search input[type=search]').fill('menu');
        await page.locator('.al-search button').click();
        await page.locator('.al-item h2').waitFor();
        assert.equal(new URL(page.url()).searchParams.get('kind'),'messages');
        assert.equal(await page.locator('.al-item').count(),1);
        await page.locator('.al-actions a').click();
        await page.waitForURL(/message=\d+#mensaje-\d+/);
        assert.ok(await page.locator('[id^=mensaje-]').first().isVisible());
        await page.goto(world.origin+'/content');
        await check('contenido');
        await page.goto(world.origin+'/account');
        await check('cuenta');
        if(width===1440){
          await page.goto(world.origin+'/notifications');
          await page.locator('.al-actions button').first().click();
          await page.waitForLoadState('domcontentloaded');
          await page.locator('.al-item[data-status=seen] .al-actions button').first().click();
          await page.waitForLoadState('domcontentloaded');
          if(engine==='chromium'){
            const cached=await page.evaluate(async()=>{
              const names=await caches.keys();
              const requests=await (await caches.open(names.find(s=>s.startsWith('lumina-offline-')))).keys();
              return requests.map(r=>new URL(r.url).pathname).sort();
            });
            assert.deepEqual(cached,['/assets/lumina-192.png','/assets/offline.css','/assets/offline.js','/offline']);
            await ctx.setOffline(true);
            await page.goto(world.origin+'/account');
            await page.getByRole('heading',{name:'Sin conexión'}).waitFor();
            assert.doesNotMatch(await page.content(),/Camila|Café del Río|lumina-csrf/);
            await check('sin-conexion');
            await ctx.setOffline(false);
            await page.getByText('Volver a intentar').click();
            await page.locator('.me-hub').waitFor();
            console.log('OFFLINE + RECONNECT OK');
          }
        }
      }else{
        await page.goto(world.origin+'/finance');
        await check('finanzas');
        await page.goto(world.origin+'/agency/content');
        await check('agencia-contenido');
      }
    }finally{await ctx.close();}
  }
  for(const [width,theme,user] of [[1440,'light',business.client],[390,'dark',business.client],[320,'light',business.client],[820,'dark',admin],[390,'light',admin]]){
    await screen(width,theme,user);
  }
  if(engine==='chromium'){
    // Simulate the platform UI without prompting a person or issuing a system notification.
    const isolated=await browser.newContext();
    await isolated.addCookies([{name:'lumina_session',value:business.client.cookie.split('=')[1],url:world.origin,httpOnly:true,sameSite:'Strict'}]);
    await isolated.addInitScript(()=>{
      window.deviceCalls={prompts:0,alerts:[]};
      Object.defineProperty(window,'Notification',{value:{permission:'default',async requestPermission(){
        window.deviceCalls.prompts++;return this.permission='granted';
      }}});
      ServiceWorkerRegistration.prototype.showNotification=async(title,options)=>window.deviceCalls.alerts.push({title,...options});
    });
    const testPage=await isolated.newPage();
    testPage.setDefaultTimeout(8000);
    await testPage.goto(world.origin+'/notifications');
    await testPage.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    const control=testPage.locator('[data-device-alerts]');
    await control.waitFor();
    assert.deepEqual(await testPage.evaluate(()=>window.deviceCalls),{prompts:0,alerts:[]});
    await control.click();
    await testPage.locator('[data-device-alerts][aria-pressed=true]').waitFor();
    const update=async()=>{
      await post(admin,thread+'/reply',{key:randomUUID(),body:'Otra respuesta de la agencia'});
      const pending=testPage.waitForResponse(r=>r.url().endsWith('/notifications/summary'));
      await testPage.evaluate(()=>window.dispatchEvent(new Event('online')));
      await pending;
    };
    await update();
    await testPage.locator('[data-refresh-alerts]').waitFor();
    await testPage.waitForFunction(()=>window.deviceCalls.alerts.length===1);
    await control.click();
    await testPage.locator('[data-device-alerts][aria-pressed=false]').waitFor();
    await update();
    const device=await testPage.evaluate(()=>window.deviceCalls);
    assert.equal(device.prompts,1);assert.equal(device.alerts.length,1);
    assert.doesNotMatch(JSON.stringify(device.alerts),/Camila|Café del Río|respuesta|Menú|monto/);
    await isolated.close();
    console.log('SIMULATED DEVICE ALERTS OK');
  }
  const guides=[
    ['ios',390,'iPhone; CPU iPhone OS 18_6 like Mac OS X','Version/18.6 Mobile/15E148 Safari/604.1','Agregar a la pantalla de inicio'],
    ['android',360,'Linux; Android 16; Pixel 9','Chrome/143.0.0.0 Mobile Safari/537.36','Instalar aplicación'],
    ['mac',1366,'Macintosh; Intel Mac OS X 10_15_7','Version/26.0 Safari/605.1.15','Agregar al Dock'],
    ['desktop',1280,'Windows NT 10.0; Win64; x64','Chrome/143.0.0.0 Safari/537.36','Instalar página como aplicación'],
    ['edge',1280,'Windows NT 10.0; Win64; x64','Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0','Más herramientas'],
  ];
  for(const [name,width,platform,agent,marker] of guides){
    // Exercise the guide shown to each platform independently of OS installation.
    const context=await browser.newContext({viewport:{width,height:width<=390?890:940},locale:'es-EC',
      userAgent:`Mozilla/5.0 (${platform}) AppleWebKit/605.1.15 (KHTML, like Gecko) ${agent}`,
      ...(width<=390?{isMobile:true,hasTouch:true}:{}),colorScheme:name==='ios'?'dark':'light'});
    try{
      const guide=await context.newPage();
      await guide.goto(world.origin+'/install');
      const section=guide.locator('[data-platform][open]');
      assert.equal(await section.count(),1);
      assert.equal(await section.getAttribute('data-platform'),name);
      const instructions=await section.innerText();
      assert.ok(instructions.includes(marker));
      if(name==='ios')for(const text of ['Menú de página','Compartir','Ver más','Añadir a pantalla de inicio','Abrir como app web']){
        assert.ok(instructions.includes(text),text);
      }
      if(name==='android')assert.ok(instructions.includes('agregar el icono'));
      assert.equal(await guide.locator('details').first().getAttribute('data-platform'),name);
      assert.ok(await guide.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      const apple=guide.locator('link[rel=apple-touch-icon]');
      assert.equal(await apple.getAttribute('sizes'),'180x180');
      if(output&&engine==='chromium')await guide.screenshot({caret:'initial',path:resolve(output,'guia-'+name+'.png')});
      const help=guide.locator('[data-install-how]');
      if(name==='ios'&&width<=390){
        await section.locator('summary').click();
        await help.click();
        await guide.waitForFunction(()=>document.activeElement?.id==='install-steps'&&
          document.querySelector('#install-steps [data-platform=ios]').open&&
          document.querySelector('#install-steps').getBoundingClientRect().top<150);
        if(output&&engine==='chromium')await guide.screenshot({caret:'initial',path:resolve(output,'pasos-'+name+'.png')});
      }
      if(width>=1200)assert.equal(await help.isVisible(),false);
      if(name==='android'){
        // Verify the optional installation button without changing the host device.
        await guide.evaluate(()=>{
          const fake=new Event('beforeinstallprompt',{cancelable:true});
          window.invocations=0;
          fake.prompt=async()=>{window.invocations++;};
          fake.userChoice=Promise.resolve({outcome:'dismissed'});
          window.dispatchEvent(fake);
        });
        assert.equal(await help.isVisible(),false);
        await guide.locator('[data-install]').click();
        await guide.getByText('Puedes instalarla más adelante.').waitFor();
        assert.equal(await guide.evaluate(()=>window.invocations),1);
        assert.equal(await help.isVisible(),true);
        assert.equal(await guide.locator('[data-install]').isVisible(),false);
        assert.ok(instructions.includes('Crear acceso directo'));
        await guide.evaluate(()=>{
          const event=new Event('beforeinstallprompt',{cancelable:true});
          event.prompt=async()=>window.dispatchEvent(new Event('appinstalled'));
          event.userChoice=Promise.resolve({outcome:'accepted'});
          window.dispatchEvent(event);
        });
        await guide.locator('[data-install]:visible').first().click();
        await guide.getByText(/Instalación solicitada/).waitFor();
        assert.equal(await help.isVisible(),true);
        assert.doesNotMatch(await guide.locator('[data-install-state]').first().innerText(),/está instalada/);
        await guide.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true})));
        assert.equal(await guide.locator('[data-install]:visible').count(),1);
      }
      if(name==='ios'){
        await guide.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
        await guide.goto(world.origin+'/install');
        await guide.waitForURL(world.origin+'/login',{timeout:5500});
      }
      console.log('GUIDE OK',engine,name);
    }finally{await context.close();}
  }
  const noScript=await browser.newContext({javaScriptEnabled:false});
  await noScript.addCookies([{name:'lumina_session',value:admin.cookie.split('=')[1],url:world.origin,httpOnly:true,sameSite:'Strict'}]);
  const plain=await noScript.newPage();
  await plain.goto(world.origin+'/notifications');
  await plain.getByText('Marcar página como vista').click();
  await plain.locator('.al-tabs a[href*="state=seen"]').click();
  assert.ok(await plain.locator('.al-item[data-status=seen]').count()>0);
  await noScript.close();
  console.log('LUMINA_5_UI_PASS',engine);
}finally{
  await browser?.close();
  for(const fn of cleanup.toReversed())await fn();
}

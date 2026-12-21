// Run only with an empty, disposable local Ktor/PostgreSQL instance. No production credentials.
import assert from 'node:assert/strict';
import {createECDH,randomBytes,randomUUID} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {priorWalletTrial,agency,documentFor,password,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const {WALLET_TEST_ORIGIN:origin,WALLET_TEST_TOKEN:platform,LUMINA_UI_EVIDENCE:output,
  LUMINA_UI_ENGINE:engine='chromium',LUMINA_DISPOSABLE_WALLET:disposable}=process.env;
assert.equal(disposable,'yes');
assert.match(origin,/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/);
assert.equal(new URL(origin).origin,origin);
const backend=process.env.WALLET_TEST_BACKEND||origin;
assert.match(backend,/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/);
assert.equal(new URL(backend).origin,backend);
assert.match(platform,/^[a-f0-9]{64}$/);
assert.ok(['chromium','webkit'].includes(engine));
if(output)await mkdir(output,{recursive:true});
const chromiumOptions={headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM}:{})};
const pocketHeaders={'X-Lumina-Wallet':'1'};
const testDate=new Intl.DateTimeFormat('en-US',{timeZone:'America/Guayaquil',day:'2-digit',month:'2-digit'}).format(new Date());
const [month,day]=testDate.split('/');
const issues=[];
let browser;
async function call(path,token,body,method='POST'){
  assert.ok(path.startsWith('/api/'));
  const response=await fetch(backend+path,{method,headers:{
    'Authorization':'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':randomUUID(),Origin:origin
  },body:JSON.stringify(body),redirect:'error'});
  const obj=await response.json();
  if(!response.ok)throw new Error(`${method} ${path} ${response.status} ${obj.code||''} ${obj.message||''}`);
  return obj;
}
async function business(name,color,program,kind,goal,reward,accent){
  const slug='cafe-'+randomUUID().slice(0,10);
  const {ownerToken}=await call('/api/platform/tenants',platform,{name,slug});
  const staff=(resource,payload,method)=>call('/api/staff/'+resource,ownerToken,payload,method);
  const {id:branchId}=await staff('branches',{name:'Centro',code:'01'});
  const {id:programId}=await staff('programs',{name:program,kind,cashbackBps:500});
  const prize=await staff('rewards',{programId,name:reward,cost:goal});
  const design={background:color,foreground:'#ffffff',label:'#e6f4ff',displayName:name,
    welcome:'Gracias por ser parte de '+name+'.',stampSymbol:'★',artworkStyle:accent?'AURORA':'GRADIENT',
    ...(accent?{artworkAccent:accent}:{})};
  await staff('wallet-design',{expectedVersion:0,design},'PUT');
  return {name,slug,staff,branchId,programId,reward,prize,design,memberId:null};
}
const purchase=(shop,amountMinor=720)=>shop.staff('purchases',{
  memberId:shop.memberId,branchId:shop.branchId,amountMinor,receipt:randomUUID(),currency:'USD'
});
const event=shop=>shop.staff('customer-events',{title:'Una tarde para compartir',
  body:'Este viernes te esperamos en la sucursal Centro. Trae a un amigo y pide la especialidad del día.',
  startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+86400000*7).toISOString()});
async function fresh(width,height=852){
  const context=await browser.newContext({viewport:{width,height},locale:'es-EC',colorScheme:'light',
    ...(width<500?{isMobile:true,hasTouch:true}:{}),timezoneId:'America/Guayaquil'});
  const page=await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror',e=>issues.push('Error de página · '+e.message.slice(0,120)));
  page.on('console',m=>{
    if(m.type()==='error'&&/Content Security Policy|violates|Uncaught/i.test(m.text()))issues.push(m.text().slice(0,100));
  });
  page.on('popup',p=>{issues.push('Ventana inesperada');p.close();});
  return page;
}
async function shot(page,name,fullPage=false){
  // Playwright injects an inline stylesheet during WebKit captures. Keep CSP enforced.
  if(!output||engine==='webkit')return;
  assert.equal(await page.locator('.passcode:visible,[data-code] strong:visible').count(),0);
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming()?.iterations!==Infinity)
      .map(a=>a.finished.catch(()=>{})));
  });
  await page.screenshot({path:resolve(output,name+'.png'),fullPage});
}
async function fit(page,name){
  const {width,layout}=await page.evaluate(()=>({width:innerWidth,layout:document.documentElement.scrollWidth}));
  assert.ok(layout<=width+1,`${name} scroll horizontal ${layout} > ${width}`);
}
async function show(page,name){
  await page.locator('#nav [data-go="'+name+'"]').click();
  await page.locator('#nav [data-go="'+name+'"][aria-current]').waitFor();
  await page.locator('main:not([aria-busy])').waitFor();
  await fit(page,name);
}
async function register(page,shop,fromLink=true){
  if(fromLink)await page.goto(origin+'/join/'+shop.slug);
  const form=page.locator('#enroll');
  await form.locator('input[name=name]').fill('Camila Torres');
  await form.locator('input[name=document]').fill('DEMO10001');
  await form.locator('input[name=phone]').fill('099 123 4567');
  assert.equal(await form.locator('[name=marketingConsent]').isChecked(),false);
  await form.locator('[name=acceptedTerms]').check();
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/public/'+shop.slug+'/join');
  await form.locator('button[type=submit]').click();
  const reply=await response;
  assert.equal(reply.ok(),true,'Registro de tarjeta');
  shop.memberId=(await reply.json()).memberId;
  assert.ok(shop.memberId);
  await page.locator('[data-save]').waitFor();
  await fit(page,'Nueva tarjeta');
}
async function save(page,shop){
  await page.locator('[data-save]').click();
  await page.locator('.detail .face').waitFor();
  assert.equal(await page.locator('.detail h1').innerText(),shop.name);
  assert.ok((await page.locator('.reward h3').allInnerTexts()).includes(shop.reward));
}
async function link(page,code){
  await page.locator('#main [data-action=code]').first().click();
  await page.locator('#connect input').fill(code);
  await page.locator('#connect button').click();
}
async function pocket(page,path=''){
  const r=await page.context().request.get(origin+'/api/pocket'+path,{headers:pocketHeaders});
  assert.ok(r.ok(),'Lectura con la sesión de la Wallet');
  return r.json();
}
async function desktopAndMobile(page,step,selector){
  for(const [width,height] of [[1440,970],[820,1050],[320,700],[390,850]]){
    await page.setViewportSize({width,height});
    await page.locator(selector).first().waitFor();
    await fit(page,step);
    await shot(page,step+'-'+width);
  }
}
// Replace both permission and transport before the app loads. No system prompt and
// no subscription with a real notification provider, even on a configured desktop.
async function simulateNotices(page){
  const browserKey=createECDH('prime256v1').generateKeys().toString('base64url');
  const details={endpoint:'https://web.push.apple.com/'+randomUUID(),keys:{
    p256dh:browserKey,auth:randomBytes(16).toString('base64url')}};
  await page.addInitScript(sub=>{
    window.permissionRequests=0;
    window.signups=0;
    let active,permission='default';
    const notification={get permission(){return permission;},async requestPermission(){
      window.permissionRequests++;
      return permission='granted';
    }};
    const manager={
      async getSubscription(){
        if(permission!=='granted')throw new Error('No se debe consultar antes de tener permiso.');
        return active||null;
      },
      async subscribe(options){
        if(!options.userVisibleOnly||options.applicationServerKey.length!==65||permission!=='granted')throw new Error('Suscripción no válida');
        window.signups++;
        active={endpoint:sub.endpoint,toJSON:()=>sub,async unsubscribe(){active=null;return true;}};
        return active;
      }
    };
    Object.defineProperty(window,'Notification',{value:notification,configurable:true});
    Object.defineProperty(window,'PushManager',{value:class PushManager{},configurable:true});
    Object.defineProperty(ServiceWorkerRegistration.prototype,'pushManager',{get(){return manager;},configurable:true});
    Object.defineProperty(ServiceWorkerRegistration.prototype,'showNotification',{value:async()=>{},configurable:true});
  },details);
}
async function privateWorkerCheck(page,merchant){
  if(engine!=='chromium')return;
  const worker=page.context().serviceWorkers().find(item=>new URL(item.url()).origin===new URL(page.url()).origin);
  assert.ok(worker);
  const sample='2'.repeat(64);
  const result=await worker.evaluate(async({sample})=>{
    const shown=[],opened=[],callbacks=[];
    const push=data=>{
      const event=new ExtendableEvent('push');
      Object.defineProperties(event,{data:{value:{json:()=>data}},waitUntil:{value:task=>callbacks.push(task)}});
      self.dispatchEvent(event);
    };
    const click=ref=>{
      const event=new ExtendableEvent('notificationclick');
      const notification={data:{ref},close(){}};
      Object.defineProperties(event,{notification:{value:notification},waitUntil:{value:task=>callbacks.push(task)}});
      self.dispatchEvent(event);
    };
    try{
      Object.defineProperty(self.registration,'showNotification',{configurable:true,value:async(title,options)=>shown.push({title,...options})});
      Object.defineProperty(self.clients,'matchAll',{configurable:true,value:async()=>[]});
      Object.defineProperty(self.clients,'openWindow',{configurable:true,value:async dest=>opened.push(dest)});
      push({ref:sample,title:'Privado',body:'Cliente reservado',url:'https://example.test'});
      push({ref:'https://example.test',body:'Dato privado'});
      click(sample);
      click('https://example.test');
      await Promise.all(callbacks);
      return {shown,opened};
    }finally{
      delete self.registration.showNotification;delete self.clients.matchAll;delete self.clients.openWindow;
    }
  },{sample});
  assert.equal(result.shown.length,2);
  const root=new URL(page.url()).origin;
  assert.doesNotMatch(JSON.stringify(result.shown),/privado|reservado|example\.test|Caf[eé] del R[ií]o/i);
  assert.deepEqual(result.opened,merchant?[root+'/notifications/open?ref='+sample,root+'/notifications']:
    [root+'/app#news',root+'/app#news']);
  console.log('Avisos genéricos y destino del sistema verificados sin activar notificaciones reales.');
}
async function background(page,hidden){
  await page.evaluate(value=>{
    if(value)Object.defineProperty(document,'hidden',{value:true,configurable:true});
    else delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  if(!hidden)await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-concealed'));
}
async function testNotices(page,merchant){
  const endpoint=merchant?'/notifications/device':'/api/pocket/alerts';
  await page.waitForFunction(()=>!!navigator.serviceWorker?.controller);
  if(!merchant)await page.locator('#notify summary').click();
  const form=page.locator('form.browser-alerts');
  await form.waitFor();
  await privateWorkerCheck(page,merchant);
  assert.equal(await page.evaluate(()=>window.permissionRequests),0);
  const messages=form.locator('[name=messages]'),prizes=form.locator('[name=rewards]');
  assert.equal(await messages.isChecked(),merchant);
  assert.equal(await prizes.isChecked(),true);
  assert.equal(await form.locator('[name=quiet]').isChecked(),true);
  await messages.uncheck();await prizes.uncheck();
  const submit=form.locator('[type=submit]');
  await submit.click();
  await form.getByText('Elige al menos un tipo de aviso.').waitFor();
  assert.equal(await page.evaluate(()=>window.permissionRequests),0);
  await prizes.check();
  const update=async button=>{
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST'),button.click()]);
    assert.equal(response.status(),200,endpoint);
    assert.doesNotMatch(await response.text(),/endpoint|keys|p256dh|apple\.com/);
    await form.locator('[type=submit]:enabled').waitFor();
  };
  await update(submit);
  await form.getByText(/Avisos guardados/).waitFor();
  await messages.check();
  await update(submit);
  assert.equal(await page.evaluate(()=>window.permissionRequests),1);
  assert.equal(await page.evaluate(()=>window.signups),1);
  await fit(page,'Avisos activos');
  await shot(page,merchant?'avisos-negocio':'avisos-cliente',true);
  if(!merchant){
    await show(page,'home');await show(page,'news');
    await page.locator('#notify summary').click();
    await form.getByText(/Avisos activos en este dispositivo/).waitFor();
    assert.equal(await messages.isChecked(),true);
    assert.equal((await pocket(page,'/alerts')).enabled,true);
  }
  await update(form.locator('[data-stop]'));
  await form.getByText(/Avisos desactivados/).waitFor();
  assert.equal(await form.locator('[data-stop]').isVisible(),false);
  if(!merchant)assert.equal((await pocket(page,'/alerts')).enabled,false);
  console.log('Avisos opcionales, elecciones y baja verificados en '+(merchant?'el negocio':'la Wallet')+' con transporte local simulado.');
}
async function verifyGuides(){
  const guides=[
    ['ios',390,'iPhone; CPU iPhone OS 18_6 like Mac OS X','Version/18.6 Mobile/15E148 Safari/604.1','Agregar a la pantalla de inicio'],
    ['android',360,'Linux; Android 16; Pixel 9','Chrome/143.0.0.0 Mobile Safari/537.36','Instalar aplicación'],
    ['mac',1366,'Macintosh; Intel Mac OS X 10_15_7','Version/26.0 Safari/605.1.15','Agregar al Dock'],
    ['desktop',1280,'Windows NT 10.0; Win64; x64','Chrome/143.0.0.0 Safari/537.36','Instalar página como aplicación'],
    ['edge',1280,'Windows NT 10.0; Win64; x64','Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0','Instalar este sitio'],
    ['ios',320,'iPhone; CPU iPhone OS 18_6 like Mac OS X','Mobile/15E148 Instagram','Agregar a la pantalla de inicio'],
    ['ios',820,'Macintosh; Intel Mac OS X 10_15_7','Version/26.0 Mobile/15E148 Safari/604.1','Abrir como app web']
  ];
  for(const [name,width,platform,agent,marker] of guides){
    const context=await browser.newContext({viewport:{width,height:width<=390?852:940},locale:'es-EC',
      userAgent:`Mozilla/5.0 (${platform}) AppleWebKit/605.1.15 (KHTML, like Gecko) ${agent}`,
      ...(width<=820?{isMobile:true,hasTouch:true}:{}),colorScheme:name==='ios'?'dark':'light'});
    try{
      const page=await context.newPage();page.setDefaultTimeout(6500);
      await page.goto(origin+'/app/install');
      const section=page.locator('[data-platform][open]');
      await section.waitFor();
      assert.equal(await section.count(),1);
      assert.equal(await section.getAttribute('data-platform'),name);
      const instructions=await section.innerText();
      assert.ok(instructions.includes(marker));
      if(name==='ios')for(const text of ['Menú de página','Compartir','Ver más','Añadir a pantalla de inicio','Abrir como app web']){
        assert.ok(instructions.includes(text),text);
      }
      if(name==='android')assert.ok(instructions.includes('agregar el icono'));
      assert.equal(await page.locator('details').first().getAttribute('data-platform'),name);
      await fit(page,'Guía '+name);
      assert.equal(await page.locator('link[rel=apple-touch-icon]').getAttribute('sizes'),'180x180');
      if(width===320)await page.getByText(/Abre el enlace en Safari/).waitFor();
      await shot(page,'guia-'+name+'-'+width);
      const help=page.locator('[data-install-how]');
      if(name==='ios'&&width<=390){
        await section.locator('summary').click();
        await help.click();
        await page.waitForFunction(()=>document.activeElement?.id==='install-steps'&&
          document.querySelector('#install-steps [data-platform=ios]').open&&
          document.querySelector('#install-steps').getBoundingClientRect().top<150);
        await shot(page,'pasos-'+name+'-'+width);
      }
      if(width>=1200)assert.equal(await help.isVisible(),false);
      if(name==='android'){
        await page.evaluate(()=>{
          const event=new Event('beforeinstallprompt',{cancelable:true});
          window.invocations=0;
          event.prompt=async()=>{window.invocations++;};
          event.userChoice=Promise.resolve({outcome:'dismissed'});
          window.dispatchEvent(event);
        });
        assert.equal(await help.isVisible(),false);
        await page.locator('[data-install-button]:visible').first().click();
        await page.getByText(/Puedes volver a instalarla/).waitFor();
        assert.equal(await page.evaluate(()=>window.invocations),1);
        assert.equal(await help.isVisible(),true);
        assert.equal(await page.locator('[data-install-button]:visible').count(),0);
        assert.ok(instructions.includes('Crear acceso directo'));
        await page.evaluate(()=>{
          const event=new Event('beforeinstallprompt',{cancelable:true});
          event.prompt=async()=>window.dispatchEvent(new Event('appinstalled'));
          event.userChoice=Promise.resolve({outcome:'accepted'});
          window.dispatchEvent(event);
        });
        await page.locator('[data-install-button]:visible').first().click();
        await page.getByText(/Instalación solicitada/).waitFor();
        assert.equal(await help.isVisible(),true);
        assert.doesNotMatch(await page.locator('[data-install-state]').first().innerText(),/está instalada/);
        await page.evaluate(()=>window.dispatchEvent(new Event('beforeinstallprompt',{cancelable:true})));
        assert.equal(await page.locator('[data-install-button]:visible').count(),1);
      }
      if(width===390){
        await page.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
        await page.goto(origin+'/app/install');
        await page.locator('.intro').waitFor();
        assert.equal(page.url(),origin+'/app');
        assert.equal(await page.locator('[data-install-link]:visible').count(),0);
      }
    }finally{await context.close();}
  }
  console.log('Guías de iPhone, iPad, Android, Safari en Mac, Chrome, Edge y navegador integrado correctas.');
}
// Exercise the owner's editor through the actual portal bridge. The customer has
// already saved the card, and the design simulation must not make any purchases.
async function verifyOwnerPromotions(desk,guest){
  const [before]=(await pocket(guest)).cards;
  await desk.locator('.module-track [data-tab=programs]').click();
  const guide=desk.locator('.promotion-guide');
  await guide.locator('summary').click();
  await fit(desk,'Guía de promociones');
  assert.match(await guide.innerText(),/Apple Wallet y Google Wallet/);
  const setups=[
    ['POINTS','Club de puntos','Postre de la casa',{pointCost:'100'}],
    ['STAMPS','Visitas','Bebida de cortesía',{group:'Bebidas',nth:'13'}],
    ['CASHBACK','Saldo del club','Bono de cinco dólares',{cashback:'5',cashbackCost:'5'}],
    ['DISCOUNT','Meriendas','Descuento para llevar',{group:'Postres',nth:'6',percent:'25'}]
  ];
  for(const [method,name,reward,values] of setups){
    await desk.locator('#newPromotion').click();
    await desk.locator('[data-promotion-method='+method+']').click();
    const next=desk.locator('#promotionNext');
    await next.click();
    for(const [key,value] of Object.entries({promoName:name,rewardName:reward,...values}))
      await desk.locator('#promotionTemplate [name='+key+']').fill(value);
    await next.click();
    await desk.locator('#promotionReview').waitFor();
    await fit(desk,'Revisión de '+method);
    await next.click();
    await desk.locator('#newPromotion').waitFor();
  }
  await guest.locator('[data-action=reload-card]').click();
  await guest.locator('.reward').filter({hasText:'Bono de cinco dólares'}).waitFor();
  const [after]=(await pocket(guest)).cards;
  assert.equal(after.id,before.id);
  const rewardOf=name=>after.rewards.find(r=>r.name===name);
  for(const [method,name,reward] of setups){
    const entry=rewardOf(reward);
    assert.equal(entry.kind,method==='DISCOUNT'?'STAMPS':method);
    assert.equal(entry.program,name);
    assert.equal(entry.balance,'0');
  }
  assert.equal(rewardOf(setups[1][2]).goal,'12');
  assert.equal(rewardOf(setups[2][2]).goal,'500');
  assert.equal(rewardOf(setups[3][2]).goal,'5');
  await desk.locator('.module-track [data-tab=design]').click();
  const panel=desk.locator('#studioComparison');
  await panel.locator('summary').click();
  await desk.locator('[data-preview-provider=both]').click();
  const input=i=>panel.locator('[data-program="'+rewardOf(setups[i][2]).programId+'"]');
  const checkLeader=async(i,suffix)=>{
    assert.ok((await panel.locator('.is-leading [data-comparison-result]').textContent()).endsWith(setups[i][2]));
    for(const name of ['appleStampArtwork','googleStampArtwork']){
      const image=desk.locator('#'+name);
      await image.evaluate(el=>el.decode());
      assert.ok(new URL(await image.evaluate(el=>el.src)).pathname.endsWith(suffix));
    }
  };
  await input(1).fill('9');await checkLeader(1,'/9/12.png');
  await input(0).fill('95');await checkLeader(0,'/95/100.png');
  for(const [width,colorScheme] of [[320,'dark'],[1440,'light']]){
    await desk.setViewportSize({width,height:900});
    await desk.emulateMedia({colorScheme});
    await fit(desk,'Comparación '+colorScheme);
    await panel.scrollIntoViewIfNeeded();
    await desk.waitForFunction(scheme=>matchMedia('(prefers-color-scheme: '+scheme+')').matches&&
      getComputedStyle(document.documentElement).colorScheme===scheme,colorScheme);
    await panel.evaluate(el=>Promise.allSettled(el.getAnimations({subtree:true})
      .filter(a=>a.playState==='running'&&Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished)));
    const contrast=await panel.evaluate(el=>{
      const luminance=color=>color.match(/\d+/g).slice(0,3).reduce((sum,v,i)=>{
        const c=Number(v)/255;
        return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      },0);
      return [...el.querySelectorAll('label,label small,input,[data-comparison-result]')].map(node=>{
        const fg=luminance(getComputedStyle(node).color);
        const bg=luminance(getComputedStyle(node.matches('input')?node:node.closest('.comparison-choice')).backgroundColor);
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      });
    });
    assert.ok(contrast.length>0&&contrast.every(value=>value>=4.5),colorScheme+' '+contrast);
    if(output&&engine==='chromium'){
      await desk.locator('#notice').waitFor({state:'hidden'});
      const height=Math.max(900,Math.ceil((await panel.boundingBox()).height+220));
      await desk.setViewportSize({width,height});
      await panel.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await panel.screenshot({path:resolve(output,'comparador-'+colorScheme+'.png'),animations:'disabled'});
    }
  }
  await input(2).fill('5,50');await checkLeader(2,'/100/100.png');
  await panel.locator('[data-comparison-redeem]').click();
  await checkLeader(0,'/95/100.png');
  assert.equal(await input(2).inputValue(),'0.50');
  assert.equal((await pocket(guest)).cards[0].snapshot,after.snapshot);
  assert.equal(desk.context().pages().length,1);
  console.log('Cuatro tipos de promoción creados desde el portal. Tarjeta original, ambas vistas previas y canje simulado verificados.');
}
async function verifyOwnerGoal(desk,guest,memberId){
  const [original]=(await pocket(guest)).cards;
  const gift=original.rewards.find(r=>r.name==='Postre de la casa');
  const purchase=()=>desk.evaluate(async({memberId,programId,key})=>{
    const branchId=state.data.branches[0].id;
    return api('/api/staff/purchases',{memberId,branchId,amountMinor:10000,currency:'USD',
      receipt:key,programIds:[programId]},'POST',key);
  },{memberId,programId:gift.programId,key:randomUUID()});
  await purchase();
  await desk.locator('.module-track [data-tab=programs]').click();
  await desk.locator('[data-edit-reward-goal="'+gift.id+'"]').click();
  await desk.locator('#rewardGoalCost').fill('150');
  const confirm=desk.locator('#rewardGoalAcknowledged');
  await confirm.waitFor();
  assert.match(await desk.locator('#changedGoalHint').innerText(),/1 cliente necesitaría/);
  assert.ok(await desk.locator('#protectEarned').isChecked());
  for(const [width,colorScheme] of [[320,'dark'],[1440,'light']]){
    await desk.setViewportSize({width,height:920});await desk.emulateMedia({colorScheme});
    await fit(desk,'Proteger canjes '+colorScheme);
    await desk.locator('#rewardGoalWarning').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    assert.ok(await desk.locator('#rewardGoalDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot(desk,'revision-meta-'+colorScheme);
  }
  // A second purchase changes the number of full rewards while the original review is open.
  await confirm.check();await purchase();
  await desk.locator('#saveRewardGoal').click();
  await desk.locator('#rewardGoalError').waitFor();
  await confirm.waitFor();assert.equal(await confirm.isChecked(),false);
  assert.match(await desk.locator('#rewardGoalImpact').innerText(),/1 cliente.*2 canjes/);
  await confirm.check();await desk.locator('#saveRewardGoal').click();
  await desk.locator('#rewardGoalDialog').waitFor({state:'detached'});
  await guest.locator('[data-action=reload-card]').click();
  await guest.locator('.protected-goal').filter({hasText:'100 puntos para 2 canjes'}).waitFor();
  const [saved]=(await pocket(guest)).cards;
  assert.equal(original.id,saved.id);
  assert.equal(saved.highlight.goal,'100');assert.equal(saved.highlight.protection.standardCost,150);
  assert.equal(saved.highlight.balance,'200');
  console.log('Consulta y cambio de meta desde el portal, revisión vencida, confirmación y conservación de dos canjes en la tarjeta.');
}
async function verifyPromotionPerformance(desk,w) {
  const {branchId,rewardId}=await desk.evaluate(async key=>{
    const {member}=await api('/api/staff/members/lookup',{document:'DEMO10001'});
    const branchId=state.data.branches[0].id;
    const reward=state.data.rewards.find(r=>r.name==='Postre de la casa');
    await api('/api/staff/counter-redemptions',{memberId:member.id,branchId,rewardId:reward.id,
      expectedRevision:member.revision,expectedRewardVersion:reward.version,
      identityVerified:true,customerConfirmed:true},'POST',key);
    return {branchId,rewardId:reward.id};
  },randomUUID());
  await desk.setViewportSize({width:1440,height:1024});
  await desk.goto(w.origin+'/management/reports');
  const frame=desk.frameLocator('[data-management-frame]');
  const panel=frame.locator('#promotionPerformance');
  const read=async(selector)=>panel.locator(selector).textContent();
  const edit=panel.locator('#promotionEdit');
  await edit.waitFor();
  assert.equal(await read('#promotionPaid'),'$200,00');
  assert.equal(await read('#promotionCost'),'Pendiente');
  assert.equal(await read('#promotionContribution'),'Pendiente');
  await edit.click();
  const margin=panel.locator('[data-field=margin]');
  const reward=panel.locator('[data-reward="'+rewardId+'"]');
  await margin.fill('101');
  assert.ok(await margin.evaluate(el=>!el.validity.valid));
  await margin.fill('40');
  await reward.locator('[data-field=cost]').fill('2,345');
  assert.ok(await reward.locator('[data-field=cost]').evaluate(el=>!el.validity.valid));
  await reward.locator('[data-field=cost]').fill('2,35');
  await reward.locator('[data-field=price]').fill('5.50');
  assert.match(await read('#promotionPreview'),/Contribución estimada \$77,65/);
  const capture=async(name,width,colorScheme,target=panel)=>{
    await desk.setViewportSize({width,height:1030});await desk.emulateMedia({colorScheme});
    await fit(desk,name);
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Sin desplazamiento en '+name);
    await target.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await shot(desk,name);
  };
  await capture('costos-premios',1440,'light',panel.locator('#promotionCosts'));
  await capture('costos-premios-movil',320,'dark',panel.locator('#promotionCosts'));
  assert.ok(await panel.locator('#promotionExport').isDisabled());
  await panel.locator('#cancelPromotionCosts').click();
  await frame.locator('#adminDraftDialog [data-stay]').click();
  assert.equal(await margin.inputValue(),'40');
  assert.equal(await reward.locator('[data-field=cost]').inputValue(),'2,35');
  // Simulate a lost reply after the server successfully commits the original PUT.
  await panel.evaluate(()=>{
    const send=window.fetch;
    const attempts=[];
    window.finishEstimateTest=()=>{window.fetch=send;delete window.finishEstimateTest;return attempts;};
    window.fetch=async(input,init)=>{
      const result=await send(input,init);
      if(input==='/api/staff/promotion-estimates' && init?.method==='PUT'){
        attempts.push({key:new Headers(init.headers).get('Idempotency-Key'),status:result.status});
        if(attempts.length===1&&result.ok){
          await result.arrayBuffer();
          throw new TypeError('Respuesta perdida en la prueba');
        }
      }
      return result;
    };
  });
  await panel.locator('#savePromotionCosts').click();
  await panel.locator('#promotionError').waitFor();
  assert.match(await read('#promotionError'),/confirmar/);
  assert.equal(await margin.inputValue(),'40');
  await panel.locator('#savePromotionCosts').click();
  await panel.locator('.promo-success').waitFor();
  const saves=await panel.evaluate(()=>window.finishEstimateTest());
  assert.deepEqual(saves.map(s=>s.status),[200,200]);
  assert.ok(saves[0].key&&saves[0].key===saves[1].key);
  assert.equal(await read('#promotionCost'),'$2,35');
  assert.equal(await read('#promotionContribution'),'$77,65');
  assert.equal(await read('#promotionValue'),'$5,50');
  const line=panel.locator('.promo-line').filter({hasText:'Club de puntos'});
  await line.locator('summary').click();
  assert.match(await line.innerText(),/100 puntos/);
  await capture('informe-promociones',1440,'light');
  await capture('informe-promociones-movil',320,'dark');
  await panel.locator('[data-group=kind]').click();
  assert.equal(await panel.locator('.promo-line').count(),3);
  await panel.locator('#promotionSort').selectOption('margin');
  assert.match(await panel.locator('.promo-line').first().innerText(),/Puntos.*\$77,65/s);
  await capture('informe-tipos',1440,'dark');
  await capture('informe-tipos-movil',390,'light');
  const [file]=await Promise.all([desk.waitForEvent('download'),panel.locator('#promotionExport').click()]);
  try {
    const text=await readFile(await file.path(),'utf8');
    assert.match(text,/Puntos.*200\.00.*2\.35.*5\.50.*77\.65/);
    assert.doesNotMatch(text,/DEMO10001|Camila Torres/);
    assert.equal(text.trim().split('\r\n').length,4);
  } finally {await file.delete();}
  await panel.locator('#promotionBranch').selectOption(branchId);
  await edit.waitFor();
  assert.equal(await panel.locator('#promotionBranch').inputValue(),branchId);
  assert.equal(await read('#promotionContribution'),'$77,65');
  await panel.locator('.promo-dates summary').click();
  const today=await panel.locator('[name=throughDate]').inputValue();
  await panel.locator('[name=fromDate]').fill(today);
  await panel.locator('#promotionDates button').click();
  await panel.locator('#promotionReset').waitFor();
  assert.equal(await panel.locator('[name=fromDate]').inputValue(),today);
  await frame.locator('#reportDays').selectOption('7');
  await edit.waitFor();
  assert.equal(await panel.locator('#promotionBranch').inputValue(),'');
  assert.equal(await read('#promotionContribution'),'$77,65');
  await desk.reload();await edit.waitFor();
  assert.equal(await read('#promotionCost'),'$2,35');
  // Another authorized view changes the settings while an owner's draft is open.
  await edit.click();await margin.fill('23,50');
  const savedRevision=await panel.evaluate(async(el,key)=>{
    const report=await api('/api/staff/promotion-performance?days=30');
    const next=await api('/api/staff/promotion-estimates',
      {expectedRevision:report.settings.revision,marginBps:3750,rewards:[]},'PUT',key);
    return next.revision;
  },randomUUID());
  assert.equal(savedRevision,2);
  await panel.locator('#savePromotionCosts').click();
  await panel.locator('#reloadPromotionCosts').waitFor();
  assert.match(await read('#promotionError'),/Otra sesión/);
  assert.equal(await margin.inputValue(),'23,50');
  assert.ok(await panel.locator('#savePromotionCosts').isDisabled());
  await panel.locator('#reloadPromotionCosts').click();await edit.waitFor();
  assert.equal(await read('#promotionContribution'),'$72,65');
  assert.equal(await read('#promotionValue'),'$5,50');
  assert.equal(desk.context().pages().length,1);
  // A single receipt earns points, stamps and cashback. Two others apply to one program each.
  await desk.goto(w.origin+'/wallet');
  await desk.locator('.module-track [data-tab=sales]').click();
  await desk.locator('#lookup').waitFor();
  await desk.evaluate(async({branchId,keys})=>{
    const {member}=await api('/api/staff/members/lookup',{document:'DEMO10001'});
    const [points,stamps,cash]=['Club de puntos','Visitas','Saldo del club']
      .map(name=>state.data.programs.find(p=>p.config.name===name).id);
    const buy=(amountMinor,programIds,key)=>api('/api/staff/purchases',{memberId:member.id,branchId,
      amountMinor,receipt:key,currency:'USD',items:[{name:'Café',group:'Bebidas',quantity:1,unitMinor:amountMinor}],
      programIds},'POST',key);
    await buy(12000,[points,stamps,cash],keys[0]);
    await buy(8000,[stamps],keys[1]);
    await buy(4500,[cash],keys[2]);
  },{branchId,keys:[randomUUID(),randomUUID(),randomUUID()]});
  await desk.goto(w.origin+'/management/reports');await edit.waitFor();
  assert.equal(await read('#promotionPaid'),'$445,00');
  assert.equal(await read('#promotionGross'),'$445,00');
  assert.equal(await read('#promotionShared'),'1');
  assert.equal(await read('#promotionContribution'),'$164,53');
  assert.equal(await read('#promotionRepeat'),'0 %');
  const distribution=async()=>panel.locator('.promo-line summary .promo-compare b').allTextContents();
  assert.deepEqual((await distribution()).slice(0,3),['$240,00','$120,00','$85,00']);
  await capture('informe-mixto',1440,'light');
  await panel.locator('[data-group=kind]').click();
  assert.deepEqual(await distribution(),['$240,00','$120,00','$85,00']);
  await capture('informe-mixto-movil',390,'dark');
  await panel.locator('#promotionSort').selectOption('value');
  assert.deepEqual(await distribution(),['$5,50','$0,00','$0,00']);
  await panel.locator('#promotionSort').selectOption('absent');
  assert.deepEqual(await distribution(),['0','0','0']);
  console.log('Una venta con puntos, sellos y saldo se reparte sin duplicar montos.');
  console.log('Informes del dueño, canje protegido, costos, margen, filtros, CSV, respuesta perdida y conflicto entre sesiones verificados.');
}

async function verifyPoster(){
  const cleanup=[];
  const desk=await fresh(1440,1024);
  const guest=await fresh(390);
  try{
    const w=await portal({after:f=>cleanup.push(f)},backend,{platformToken:platform});
    const admin=await agency(w),client=w.session(),document=documentFor('cocoa');
    assert.equal((await client.post('/register',{company:'Casa del Cacao',name:'Camila Torres',document,ruc:document+'001',phone:'0991234567',password,consent:'yes'})).status,303);
    await client.get('/welcome');
    assert.equal((await client.post('/welcome',{service:'LATER'})).status,303);
    await client.get('/plans/wallet');
    const business={client,id:w.db.get('SELECT id FROM companies').id};
    assert.equal((await admin.post('/agency/businesses/verify?company='+business.id)).status,303);
    priorWalletTrial(w.db,business.id);
    assert.equal((await business.client.post('/plans/wallet/choice',{choice:'start'})).status,303);
    await desk.context().addCookies([{name:'lumina_session',value:business.client.cookie.split('=')[1],url:w.origin,httpOnly:true,sameSite:'Strict'}]);
    await simulateNotices(desk);
    await desk.emulateMedia({colorScheme:'dark'});
    await desk.goto(w.origin+'/notifications');
    await testNotices(desk,true);
    // Use local doubles only. The public invite never opens an OS share sheet in tests.
    await desk.addInitScript(()=>{
      window.invites=[];window.copied=[];
      Object.defineProperties(navigator,{
        canShare:{configurable:true,value:data=>data.url.startsWith('http://127.0.0.1:')},
        share:{configurable:true,value:async data=>{
          if(window.shareResult)throw new DOMException('Simulación',window.shareResult);
          window.invites.push(data);
        }},
        clipboard:{configurable:true,value:{writeText:async text=>{
          if(window.denyClipboard)throw new Error('Permiso denegado');
          window.copied.push(text);
        }}}
      });
    });
    await desk.goto(w.origin+'/wallet');
    await desk.waitForLoadState('networkidle');
    await shot(desk,'panel',true);
    await desk.locator('.module-track [data-tab=qr]').click();
    await desk.locator('[data-download-join]:enabled').waitFor();
    const link=new URL(await desk.locator('#joinAddress').inputValue());
    assert.equal(link.origin,origin);
    assert.match(link.pathname,/^\/join\/[a-z0-9-]+$/);
    assert.equal(link.search+link.hash,'');
    const sign=desk.locator('.join-sign');
    const colors=await sign.evaluate(el=>[getComputedStyle(el).backgroundImage,getComputedStyle(el.querySelector('strong')).color]);
    assert.match(colors[0],/gradient/);assert.equal(colors[1],'rgb(255, 255, 255)');
    await shot(desk,'cartel-negocio',true);
    await desk.setViewportSize({width:320,height:710});
    await fit(desk,'Cartel');
    await shot(desk,'cartel-movil',true);
    const guide=origin+'/app/install';
    await desk.locator('[data-share-join]').click();
    await desk.locator('[data-copy-join]').click();
    await desk.locator('.join-help summary').click();
    assert.equal(await desk.locator('#walletGuide').inputValue(),guide);
    await desk.locator('[data-share-guide]').click();
    await desk.locator('[data-copy-guide]').click();
    await fit(desk,'Guía e invitación');
    await shot(desk,'guia-del-negocio',true);
    const invites=await desk.evaluate(()=>window.invites);
    assert.deepEqual(invites.map(r=>r.url),[link.href,guide]);
    assert.ok(invites[0].text.includes('Casa del Cacao'));
    assert.doesNotMatch(JSON.stringify(invites),/restore=|\?company=|[a-f0-9]{43,}/);
    await desk.evaluate(()=>{window.shareResult='AbortError';});
    await desk.locator('[data-share-guide]').click();
    assert.equal(await desk.locator('[data-guide-status]').innerText(),'');
    await desk.evaluate(()=>{window.shareResult='NotAllowedError';window.denyClipboard=true;});
    await desk.locator('[data-share-join]').click();
    assert.match(await desk.locator('[data-join-status]').innerText(),/copiar el enlace/);
    await desk.locator('[data-copy-join]').click();
    assert.match(await desk.locator('[data-join-status]').innerText(),/seleccionado/);
    assert.deepEqual(await desk.evaluate(()=>window.copied),[link.href,guide]);
    assert.deepEqual(await desk.evaluate(()=>window.invites),invites);
    await desk.evaluate(()=>{Object.defineProperty(navigator,'canShare',{value:()=>false});});
    await desk.locator('.module-track [data-tab=qr]').click();
    await desk.locator('[data-download-join]:enabled').waitFor();
    assert.equal(await desk.locator('[data-share-join]:visible').count(),0);
    assert.ok(await desk.locator('[data-copy-join]').isVisible());
    const [poster]=await Promise.all([desk.waitForEvent('download'),desk.locator('[data-download-join]').click()]);
    const buffer=await readFile(await poster.path());
    assert.equal(buffer.readUInt32BE(16),1200);
    if(output)await poster.saveAs(resolve(output,'cartel.png'));
    await poster.delete();
    await desk.emulateMedia({media:'print'});
    assert.equal(await desk.locator('.join-controls').isVisible(),false);
    assert.ok(await sign.isVisible());
    await guest.goto(origin+'/app/add');
    await guest.locator('#photo').setInputFiles({name:'tarjeta.png',mimeType:'image/png',buffer});
    await guest.locator('#enroll').waitFor();
    assert.equal(guest.url(),link.href);
    assert.equal(await guest.locator('.registration-flow>.eyebrow').textContent(),'Casa del Cacao');
    console.log('Invitación de registro, guía de instalación y cartel verificados sin compartir datos reales.');
    const shop={name:'Casa del Cacao',slug:link.pathname.split('/').at(-1)};
    await register(guest,shop,false);
    await guest.locator('[data-save]').click();
    await guest.locator('.detail .face').waitFor();
    assert.equal((await pocket(guest)).cards.length,1);
    await desk.emulateMedia({media:'screen',colorScheme:'light'});
    await desk.setViewportSize({width:390,height:844});
    await verifyOwnerPromotions(desk,guest);
    await verifyOwnerGoal(desk,guest,shop.memberId);
    await desk.setViewportSize({width:390,height:844});
    await desk.locator('.module-track [data-tab=sales]').click();
    await desk.locator('#kind').selectOption('document');
    await desk.locator('#value').fill('DEMO10001');
    await desk.locator('#lookup button[type=submit],#lookup button:not([type])').first().click();
    await desk.locator('#counterWalletReward').waitFor();
    assert.match(await desk.locator('.counter-wallet-reward').innerText(),/Meta protegida de 100 puntos para 2 canjes/);
    await desk.locator('#openWalletRecovery').click();
    const issue=desk.locator('#restoreIssue');
    await issue.locator('select').selectOption('DEVICE_CHANGE');
    assert.ok(await issue.locator('button').isDisabled());
    await issue.locator('[name=identityVerified]').check();
    await issue.locator('button').click();
    const image=desk.locator('#restoreResult img');
    await image.waitFor();
    await image.evaluate(el=>el.decode());
    assert.equal(await desk.locator('[data-share-join],[data-share-guide]').count(),0);
    assert.equal(desk.context().pages().length,1);
    // Exercise the exact image issued through the owner's delegated session.
    // Keep the single-use QR in memory and never include it in the evidence.
    const recovery=await image.evaluate(el=>{
      const canvas=document.createElement('canvas');
      canvas.width=el.naturalWidth;canvas.height=el.naturalHeight;
      canvas.getContext('2d').drawImage(el,0,0);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const replacement=await fresh(390);
    try{
      await replacement.goto(origin+'/app/add');
      await replacement.locator('#photo').setInputFiles({name:'recuperar.png',mimeType:'image/png',buffer:Buffer.from(recovery,'base64')});
      await replacement.locator('#restoreUse').waitFor();
      assert.equal(replacement.url(),link.href);
      assert.equal((await pocket(guest)).cards.length,1);
      await replacement.locator('#restoreUse button').click();
      await replacement.locator('[data-save]').click();
      await replacement.locator('.detail .face').waitFor();
      assert.equal(await replacement.locator('.detail h1').innerText(),shop.name);
      assert.equal((await pocket(replacement)).cards.length,1);
      assert.equal((await pocket(guest)).cards.length,0);
      await guest.reload();await guest.locator('.intro').waitFor();
      assert.equal(await guest.locator('[data-qr]').count(),0);
    }finally{await replacement.context().close();}
    console.log('Recuperación desde Caja con el QR emitido por el dueño y comprobación de ambos dispositivos.');
    await verifyPromotionPerformance(desk,w);
  }finally{
    await desk.context().close();await guest.context().close();
    for(const f of cleanup.reverse())await f();
  }
}
// When the keyboard shrinks the layout viewport, keep a partial code, its
// warning and both controls available. This also covers returning from Settings.
async function verifyCodeEntry(page){
  const viewport=await page.locator('meta[name=viewport]').getAttribute('content');
  assert.ok(viewport.split(',').map(part=>part.trim()).includes('interactive-widget=resizes-content'));
  const start=page.viewportSize();
  const open=page.locator('.intro [data-action=code]');
  await open.click();
  const input=page.locator('#connect input');
  const submit=page.locator('#connect button');
  const close=page.locator('#sheet [data-action=close]');
  await input.fill('QA77');
  assert.equal(await input.getAttribute('aria-describedby'),'code-hint');
  for(const [width,height] of [[390,460],[320,323],[640,278],[850,174],[850,124],[640,120],[540,124],[390,850],[390,405]]){
    await page.setViewportSize({width,height});
    await fit(page,'Ingresar código');
    assert.equal(await input.inputValue(),'QA77');
    for(const control of [page.locator('#code-hint'),input,submit,close]){
      // The center alone can be visible while a keyboard covers the bottom.
      const visible=await control.evaluate(el=>{
        const {left,top,right,bottom,width}=el.getBoundingClientRect();
        return left>=0&&top>=0&&right<=innerWidth&&bottom<=innerHeight&&
          [top+2,bottom-2].every(y=>el.contains(document.elementFromPoint(left+width/2,y)));
      });
      assert.ok(visible,'Control de vinculación parcialmente oculto a '+width+' × '+height+' · '+control);
    }
  }
  await submit.click();
  await page.getByText('Comprueba los 12 caracteres del código.').waitFor();
  assert.equal(await input.inputValue(),'QA77');
  await close.click();
  await open.click();
  assert.equal(await input.inputValue(),'');
  await close.click();
  await page.setViewportSize(start);
  console.log('Teclado, giro de pantalla y reingreso de código verificados.');
}
async function installCheck(page){
  assert.equal(await page.locator('link[rel="manifest"]').getAttribute('href'),'/app/manifest.webmanifest');
  const manifest=await (await page.context().request.get(origin+'/app/manifest.webmanifest')).json();
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.id,'/app');assert.equal(manifest.start_url,'/app');
  assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'&&icon.sizes==='512x512'));
  if(engine==='chromium'){
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Page.enable');
    const app=await cdp.send('Page.getAppManifest');
    assert.deepEqual(app.errors.filter(err=>err.critical),[]);
    const problems=(await cdp.send('Page.getInstallabilityErrors')).installabilityErrors;
    assert.deepEqual(problems.filter(error=>!['in-incognito','incognito'].includes(error.errorId)),[]);
    await cdp.detach();
  }
  await page.waitForFunction(()=>!!navigator.serviceWorker?.controller);
  await page.locator('[data-go=install]').first().click();
  await page.locator('.install-steps').waitFor();
  assert.equal(await page.locator('.install-steps details[open]').count(),1);
  await shot(page,'instalar');
  await show(page,'home');
}
// Keep one card open while the merchant adds rules, sells, redeems, and edits the display.
async function verifyMixedPromotions(){
  const shop=await business('Café del Parque','#144946','Visitas','STAMPS',12,'Café de la casa','#12bca2');
  const staff=shop.staff,stamps=shop.programId;
  const page=await fresh(390);
  try{
    await register(page,shop);await save(page,shop);
    const [original]=(await pocket(page)).cards;
    const face=page.locator('.detail .face'),marks=face.locator('.stamps span');
    const update=async action=>{
      await action();
      const changed=page.waitForResponse(r=>r.url()===origin+'/api/pocket/cards/'+original.id);
      await page.evaluate(()=>window.dispatchEvent(new Event('online')));
      assert.ok((await changed).ok());await page.locator('main:not([aria-busy])').waitFor();
    };
    const checkout=async action=>{
      await page.locator('aside [data-qr]').click();
      await page.locator('#sheet .qr-frame img').waitFor();
      const previous=await face.innerText();
      await action();
      assert.equal(await face.innerText(),previous);
      const changed=page.waitForResponse(r=>r.url()===origin+'/api/pocket/cards/'+original.id);
      await page.locator('#sheet [data-action=close]').click();
      assert.ok((await changed).ok());await page.locator('main:not([aria-busy])').waitFor();
    };
    const buy=(amountMinor,programIds)=>staff('purchases',{memberId:shop.memberId,branchId:shop.branchId,
      currency:'USD',receipt:randomUUID(),amountMinor,programIds});
    const edit=(expectedVersion,extras)=>staff('programs/'+stamps,{expectedVersion,
      program:{name:'Visitas',kind:'STAMPS',...extras}},'PUT');
    const model=async(expected,filled=0)=>{
      assert.equal(await marks.count(),expected);
      assert.equal(await face.locator('progress').count(),expected?0:1);
      assert.equal(await face.locator('.stamps .lit').count(),filled);
      if(!expected)return;
      const layout=await marks.evaluateAll(items=>items.map(el=>{
        const {left,right,top,width,height}=el.getBoundingClientRect();
        const parent=el.closest('.face').getBoundingClientRect();
        return {top:Math.round(top),fits:left>=parent.left&&right<=parent.right&&width>=15&&Math.abs(width-height)<2};
      }));
      assert.ok(layout.every(item=>item.fits),JSON.stringify(layout));
      assert.equal(new Set(layout.map(item=>item.top)).size,expected>10?2:1);
    };
    await model(12);
    await page.locator('.rule summary').click();
    await update(()=>edit(1,{stampsPerPurchase:9}));
    assert.match(await page.locator('.rule[open]').innerText(),/9 sellos/);
    const points=await staff('promotion-setups',{program:{name:'Puntos',kind:'POINTS'},rewardName:'Postre de temporada',rewardCost:100});
    const cash=await staff('promotion-setups',{program:{name:'Saldo',kind:'CASHBACK',cashbackBps:500},rewardName:'Bono de $5',rewardCost:500});
    await checkout(()=>buy(5000,[stamps,points.programId,cash.programId]));
    await model(12,9);
    assert.equal(await page.locator('.reward').count(),3);
    assert.match(await face.innerText(),/9 de 12 sellos/);
    await shot(page,'mixta-sellos');
    await checkout(()=>buy(4500,[points.programId]));
    await model(0);assert.match(await face.innerText(),/95 de 100 puntos/);
    await shot(page,'mixta-puntos');
    await checkout(()=>buy(6000,[cash.programId]));
    await model(0);assert.match(await face.innerText(),/Bono de \$5/);
    await shot(page,'mixta-saldo');
    const detail=()=>pocket(page,'/cards/'+original.id);
    const state=await detail();
    await checkout(()=>staff('counter-redemptions',{memberId:shop.memberId,branchId:shop.branchId,
      rewardId:cash.rewardId,expectedRevision:Number(state.revision),expectedRewardVersion:1,
      identityVerified:true,customerConfirmed:true}));
    await model(0);assert.match(await face.innerText(),/95 de 100 puntos/);
    assert.equal((await detail()).rewards.find(r=>r.id===cash.rewardId).balance,'50');
    await shot(page,'mixta-canje');
    await update(()=>staff('programs/'+points.programId,{expectedVersion:1,
      program:{name:'Puntos',kind:'POINTS',active:false}},'PUT'));
    await model(12,9);assert.equal(await page.locator('.reward').count(),2);
    let version=1,oldCost=12;
    const setGoal=async(cost,protect=false)=>{
      const path='rewards/'+shop.prize.id;
      const change={expectedVersion:version,reward:{programId:stamps,name:shop.reward,cost}};
      if(cost>oldCost){
        const review=await staff(path+'/impact',{expectedVersion:version,cost});
        if(protect){assert.equal(review.atRisk,1);assert.equal(review.redemptions,'1');}
        change.goalDecision={impact:review.impact,protect};
      }
      await update(()=>staff(path,change,'PUT'));version++;oldCost=cost;
    };
    for(const cost of [10,11,20,21,12]){
      await setGoal(cost);
      for(const width of [320,390,820,1440]){
        await page.setViewportSize({width,height:870});
        await fit(page,'Metas de sellos');
        await model(cost<=20?cost:0,cost<=20?9:0);
        if(cost===20&&width===320)await shot(page,'mixta-20');
      }
    }
    await update(()=>edit(2,{walletProgressMode:'BAR'}));await model(0);
    await update(()=>edit(3,{walletProgressMode:'AUTOMATIC'}));await model(12,9);
    await update(()=>staff('rewards',{programId:stamps,name:'Premio con saldo compartido',cost:15}));
    assert.equal(await page.locator('.shared-balance').count(),2);
    await update(()=>staff('programs/'+points.programId,{expectedVersion:2,
      program:{name:'Puntos',kind:'POINTS',active:true}},'PUT'));
    assert.match(await face.innerText(),/95 de 100 puntos/);
    await show(page,'benefits');
    assert.equal(await page.locator('.reward').count(),4);
    assert.equal(await page.locator('.shared-balance').count(),2);
    await show(page,'home');
    assert.equal(await page.locator('.card-box').count(),1);
    assert.match(await page.locator('.face').innerText(),/95 de 100 puntos/);
    assert.equal((await pocket(page)).cards[0].id,original.id);
    await page.locator('.card-box .face').click();await face.waitFor();
    await page.setViewportSize({width:390,height:860});
    await setGoal(8);await setGoal(14,true);
    await model(8,8);
    const protectedReward=page.locator('.reward').filter({hasText:shop.reward});
    assert.match(await protectedReward.innerText(),/Meta protegida de 8 sellos para 1 canje.*14 sellos/);
    const current=await detail();
    assert.equal(current.rewards.find(r=>r.id===shop.prize.id).goal,'8');
    await fit(page,'Meta protegida');
    await protectedReward.locator('.try-choice').click();
    const compareSheet=page.locator('#sheet.comparison-sheet[open]');
    await compareSheet.waitFor();
    assert.match(await compareSheet.innerText(),/Te quedaría 1 sello/);
    assert.match(await compareSheet.innerText(),/Faltarían 14 sellos/);
    assert.equal(await compareSheet.locator('.compare-list>*').count(),2);
    await fit(page,'Simulación de saldo protegido');
    await shot(page,'comparar-premios');
    await compareSheet.locator('[data-qr-choice]').click();
    await page.locator('#sheet.qr-sheet .qr-frame img').waitFor();
    assert.equal(await page.locator('.qr-note strong').innerText(),shop.reward);
    await page.keyboard.press('Escape');
    assert.equal((await detail()).revision,current.revision);
    assert.match(await face.innerText(),/Meta protegida/);
    await shot(page,'meta-protegida-frente');
    await protectedReward.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await shot(page,'meta-protegida');
    await face.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await checkout(()=>staff('counter-redemptions',{memberId:shop.memberId,branchId:shop.branchId,
      rewardId:shop.prize.id,expectedRevision:Number(current.revision),expectedRewardVersion:version,
      identityVerified:true,customerConfirmed:true}));
    const used=(await detail()).rewards.find(r=>r.id===shop.prize.id);
    assert.equal(used.balance,'1');assert.equal(used.goal,'14');assert.equal(used.protection,undefined);
    await model(0);assert.match(await face.innerText(),/95 de 100 puntos/);
    assert.equal((await pocket(page)).cards[0].id,original.id);
    console.log('Una tarjeta con tres promociones, regla protegida, canje, pausa, reactivación y cambios de diseño verificados.');
  }finally{await page.context().close();}
}
try{
  const cafe=await business('Café del Río','#125248','Círculo de café','STAMPS',6,'Capuchino de cortesía','#12bca2');
  await cafe.staff('rewards',{programId:cafe.programId,name:'Tostada de la casa',cost:3});
  const field=await business('Jardín Menta','#293269','Club Menta','POINTS',50,'Ramo de temporada','#8796fe');
  const bakery=await business('Miga & Miel','#713f32','Saldo para tu compra','CASHBACK',500,'Descuento de $5');
  browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch(chromiumOptions));
  await verifyGuides();
  await verifyPoster();
  await verifyMixedPromotions();
  const page=await fresh(390);
  await simulateNotices(page);
  await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{value:{
    async getUserMedia(){throw new DOMException('Permiso denegado','NotAllowedError');}
  }}));
  await page.goto(origin+'/app');
  await desktopAndMobile(page,'inicio','.intro');
  // The introductory card and both actions must stay separate on a small
  // screen, including when an installed client opens with no session.
  for(const mode of ['dark','light']){
    await page.emulateMedia({colorScheme:mode});
    await page.evaluate(()=>window.scrollTo(0,146));
    await page.waitForFunction(()=>window.scrollY>0);
    await shot(page,'bienvenida-desplazada-'+mode);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForFunction(()=>window.scrollY===0);
    const intro=page.locator('.intro');
    const art=intro.locator('svg.art[aria-hidden=true]');
    const area=await art.boundingBox();
    const controls=await intro.locator('.inline').boundingBox();
    assert.ok(area?.height>110&&area.width>140&&area.width<390);
    assert.ok(controls&&controls.y+controls.height<=area.y);
    assert.equal(await intro.locator('[data-go=add]:visible').count(),1);
    assert.equal(await intro.locator('[data-action=code]:visible').count(),1);
    await shot(page,'bienvenida-'+mode);
  }
  await verifyCodeEntry(page);
  await installCheck(page);
  await page.locator('.intro [data-go=add]').click();
  await page.locator('[data-action=scan]').click();
  await page.getByText(/No se pudo abrir la cámara/).waitFor();
  await page.locator('#sheet [data-action=close]').click();
  await page.locator('#photo').setInputFiles({name:'datos.txt',mimeType:'text/plain',buffer:Buffer.from('sin imagen')});
  await page.getByText(/Elige una imagen de hasta/).waitFor();
  await page.locator('#business-link input').fill('https://example.com/join/'+cafe.slug);
  await page.locator('#business-link button').click();
  assert.match(await page.locator('#business-link [data-message]').innerText(),/Usa el QR/);
  assert.equal(page.url(),origin+'/app/add');
  await shot(page,'agregar');
  const qr=await (await page.context().request.get(origin+'/api/public/'+cafe.slug+'/qr')).body();
  await page.locator('#photo').setInputFiles({name:'qr.png',mimeType:'image/png',buffer:qr});
  await page.locator('#enroll').waitFor();
  await shot(page,'registro');
  await register(page,cafe,false);
  await shot(page,'guardar');
  await save(page,cafe);
  for(let i=0;i<4;i++)await purchase(cafe);
  await event(cafe);
  const first=(await pocket(page)).cards[0];
  assert.equal(first.ready,1);assert.equal(first.news,0);
  assert.equal(first.announcements.length,0);
  assert.equal(first.rewards.length,2);
  assert.equal(first.highlight.name,'Tostada de la casa');
  await page.reload();
  await page.locator('.reward').first().waitFor();
  assert.equal(await page.locator('.reward .positive').count(),1);
  await page.locator('.sections a').last().click();
  await page.locator('#preferences').waitFor();
  assert.equal(await page.locator('[name=consent]').isChecked(),false);
  await page.locator('[name=consent]').check();
  await page.locator('[name=day]').fill('31');await page.locator('[name=month]').selectOption('02');
  await page.locator('#preferences button[type=submit]').click();
  await page.locator('#preferences [data-message]').getByText(/inválid/).waitFor();
  await page.locator('[name=day]').fill(day);await page.locator('[name=month]').selectOption(month);
  await page.locator('#preferences button[type=submit]').click();
  await page.getByText('Preferencias guardadas.').waitFor();
  assert.equal(await page.locator('#main [role=alert]').count(),0);
  assert.equal(await page.locator('[name=consent]').isChecked(),true);
  const updatedBirthday=await pocket(page,'/cards/'+first.id);
  assert.equal(updatedBirthday.preferences.birthday,month+'-'+day);
  assert.equal(updatedBirthday.preferences.marketingConsent,true);
  assert.equal(updatedBirthday.announcements.filter(item=>item.id?.startsWith('birthday-')).length,1);
  await shot(page,'preferencias',true);
  await show(page,'news');
  await page.getByText('Una tarde para compartir').waitFor();
  await testNotices(page,false);
  await page.locator('#notify summary').click();
  await shot(page,'avisos');
  console.log('Registro por imagen, saldo, premios y avisos autorizados verificados.');
  await register(page,field);
  await save(page,field);await purchase(field,3200);
  const other=await fresh(390);
  await register(other,bakery);
  await other.locator('.client-save summary').click();
  await other.locator('[data-transfer]').click();
  const handoff=other.locator('[data-code] strong');
  await handoff.waitFor();
  const code=await handoff.textContent();
  assert.equal(code.length,14);
  await page.locator('#actions .add').click();
  await link(page,code);
  await page.locator('.detail .face').waitFor();
  assert.equal(await page.locator('.detail h1').innerText(),bakery.name);
  await purchase(bakery,4560);
  await show(page,'home');
  assert.equal(await page.locator('.card-box').count(),3);
  await desktopAndMobile(page,'tarjetas','.cards');
  await page.emulateMedia({colorScheme:'dark'});
  await shot(page,'tarjetas-noche');
  await page.emulateMedia({colorScheme:'light'});
  await show(page,'benefits');
  await desktopAndMobile(page,'beneficios','.filters');
  await page.locator('[data-beneficios=ready]').click();
  assert.equal(await page.locator('.reward:visible').count(),1);
  await page.locator('[data-beneficios=pending]').click();
  assert.equal(await page.locator('.reward:visible').count(),3);
  await page.locator('#search').fill('jardin');
  assert.equal(await page.locator('.reward:visible').count(),1);
  await page.locator('#search').fill('');
  await show(page,'home');
  await page.locator('.card-box').last().locator('.face').click();
  await page.locator('[data-action=favorite][aria-pressed=false]').click();
  await page.locator('[data-action=favorite][aria-pressed=true]').waitFor();
  await show(page,'home');
  assert.equal(await page.locator('.card-box').first().locator('.brand-name').innerText(),cafe.name);
  assert.equal(await page.locator('.card-box').first().locator('.starred').count(),1);
  await shot(page,'favoritas');
  await page.locator('.card-box').first().locator('.face').click();
  await page.locator('[data-action=favorite][aria-pressed=true]').click();
  await page.locator('[data-action=favorite][aria-pressed=false]').waitFor();
  await show(page,'home');
  await page.locator('.card-box').last().locator('[data-qr]').click();
  await page.locator('.qr-frame img').waitFor();
  assert.ok(await page.locator('.qr-frame img').evaluate(image=>image.naturalWidth>=200));
  await shot(page,'qr-caja');
  await background(page,true);
  assert.equal(await page.locator('.qr-frame img').count(),0);
  assert.equal(await page.locator('main').isVisible(),false);
  await background(page,false);
  await page.locator('.card-box').last().locator('[data-qr]').click();
  await page.locator('.qr-frame img').waitFor();
  await page.locator('#sheet [data-action=close]').click();
  assert.equal(await page.locator('.qr-frame img').count(),0);
  await page.locator('.card-box').last().locator('.face').click();
  await desktopAndMobile(page,'detalle','.detail .face');
  await page.locator('.sections a').nth(1).click();
  await page.locator('.history-item').first().waitFor();
  assert.equal(await page.locator('.history-item').count(),4);
  await shot(page,'movimientos',true);
  await page.locator('[data-movimientos=REWARD]').click();
  await page.getByText(/Todavía no tienes movimientos/).waitFor();
  await page.locator('[data-movimientos=PURCHASE]').click();
  await page.locator('.history-item').first().waitFor();
  assert.equal(await page.locator('.history-item').count(),4);
  console.log('Tres comercios, traspaso de una tarjeta, filtros, QR y actividad verificados.');
  const state=await pocket(page,'/cards/'+first.id);
  await cafe.staff('counter-redemptions',{memberId:cafe.memberId,branchId:cafe.branchId,
    rewardId:first.highlight.id,expectedRevision:Number(state.revision),expectedRewardVersion:1,
    identityVerified:true,customerConfirmed:true});
  await page.reload();
  await page.locator('.history-item').first().waitFor();
  assert.equal(await page.locator('.history-item').count(),5);
  await page.locator('[data-movimientos=REWARD]').click();
  await page.locator('.history-item').first().waitFor();
  assert.equal(await page.locator('.history-item').count(),1);
  assert.match(await page.locator('.history-item').innerText(),/Tostada de la casa/);
  assert.match(await page.locator('.history-item').innerText(),/−3 sellos/);
  await shot(page,'canje');
  const after=await pocket(page,'/cards/'+first.id);
  assert.equal(after.ready,0);
  assert.equal(after.programs[0].balance,'1');
  await page.locator('.sections a').last().click();
  await page.locator('[name=consent]').uncheck();
  await page.locator('[name=day]').fill('');await page.locator('[name=month]').selectOption('');
  await page.locator('#preferences button[type=submit]').click();
  await page.getByText('Preferencias guardadas.').waitFor();
  assert.equal((await pocket(page,'/cards/'+first.id)).announcements.length,0);
  await show(page,'settings');
  await page.locator('#palette').selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
  await page.locator('#palette').selectOption('system');
  await page.locator('[data-action=pair]').click();
  await page.locator('#confirm').click();
  await page.locator('.passcode').waitFor();
  const pairing=await page.locator('.passcode').textContent();
  await page.locator('#sheet [data-action=close]').first().click();
  await other.goto(origin+'/app');
  await link(other,pairing);
  await other.locator('.cards').waitFor();
  assert.equal(await other.locator('.card-box').count(),3);
  const replay=await fresh(320,768);
  await replay.goto(origin+'/app');
  await link(replay,pairing);
  await replay.locator('#connect [data-message]').getByText(/se usó/).waitFor();
  assert.equal((await pocket(replay)).connected,false);
  await page.reload();
  await page.locator('.device').first().waitFor();
  assert.equal(await page.locator('.device').count(),2);
  await shot(page,'dispositivos');
  await page.getByRole('button',{name:'Desvincular',exact:true}).click();
  await page.locator('#confirm').click();
  await page.getByText('Dispositivo desvinculado.').waitFor();
  assert.equal(await page.locator('.device').count(),1);
  assert.equal((await pocket(other)).connected,false);
  await other.locator('[data-qr]').first().click();
  await other.locator('.intro').waitFor();
  assert.equal(await other.locator('.qr-frame img').count(),0);
  await replay.context().close();
  assert.equal((await page.context().cookies()).filter(cookie=>cookie.name==='lumina-wallet-local'&&cookie.httpOnly&&cookie.sameSite==='Strict').length,1);
  assert.equal((await page.evaluate(()=>document.cookie)).includes('lumina-wallet'),false);
  const keys=await page.evaluate(()=>[...Object.keys(localStorage),...Object.keys(sessionStorage)]);
  assert.deepEqual(keys.filter(k=>!['lumina.appearance','lumina.finish','lumina.customer-notices'].includes(k)),[]);
  const cached=await page.evaluate(async()=>{const items=[];
    for(const name of await caches.keys())for(const request of await (await caches.open(name)).keys())items.push(new URL(request.url).pathname);
    return items.sort();
  });
  assert.deepEqual(cached,['/app/icon-192.png','/app/offline','/app/offline.css','/app/offline.js']);
  if(engine==='chromium'){
    await page.context().setOffline(true);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.getByText('Sin conexión',{exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('img').naturalWidth===192);
    assert.equal((await page.content()).includes(cafe.name),false);
    await shot(page,'sin-conexion');
    await page.context().setOffline(false);
    // The installed app resumes its public navigation when the connection returns.
    await page.locator('.device').first().waitFor();
  }
  console.log('Canje en caja, retiro de consentimiento, vinculación y revocación verificados. Solo cuatro recursos públicos en caché.');
  await page.goto(origin+'/join/'+cafe.slug);
  await page.getByText('Abrir mi tarjeta guardada').waitFor();
  assert.equal(await page.locator('#enroll').count(),0);
  await page.getByText('Abrir mi tarjeta guardada').click();
  await page.locator('.detail .face').waitFor();
  const recovery=await cafe.staff('wallet/restore',{memberId:cafe.memberId,identityVerified:true,reason:'DEVICE_CHANGE'});
  await other.goto(origin+'/app/add');
  await other.locator('#business-link input').fill(origin+recovery.path);
  await other.locator('#business-link button').click();
  await other.locator('#restoreUse').waitFor();
  assert.equal(new URL(other.url()).hash,'');
  await other.getByRole('button',{name:'Recuperar mi tarjeta'}).waitFor();
  assert.equal(await other.locator('#restoreUse button').getAttribute('aria-describedby'),'restoreEffect');
  assert.match(await other.locator('#restoreEffect').innerText(),/equipos anteriores/);
  assert.equal((await pocket(page)).cards.length,3);
  await fit(other,'Antes de recuperar');
  await shot(other,'recuperar-cliente',true);
  await other.locator('#restoreUse button').click();
  await other.locator('[data-save]').waitFor();
  await save(other,cafe);
  assert.equal((await pocket(other)).cards[0].highlight.balance,'1');
  assert.equal((await pocket(page)).cards.length,2);
  await page.reload();await page.locator('.cards').waitFor();
  assert.equal(await page.locator('.card-box').count(),2);
  await other.locator('.sections a').last().click();
  await other.locator('[data-action=forget]').click();
  await other.locator('#confirm').click();
  await other.locator('.intro').waitFor();
  assert.equal((await pocket(other)).cards.length,0);
  await show(other,'news');
  await other.locator('#notify summary').waitFor();
  await show(other,'settings');
  await other.getByRole('button',{name:'Cerrar sesión'}).click();
  await other.locator('#confirm').click();
  await other.getByText('Sesión cerrada.').waitFor();
  assert.equal((await pocket(other)).connected,false);
  await other.context().close();
  const mirror=await page.context().newPage();
  mirror.setDefaultTimeout(7500);
  // This second tab has the real, unrequested browser permission state.
  // Merely reading news must never prompt or depend on getSubscription().
  await mirror.goto(origin+'/app#news');
  await mirror.locator('#notify summary').waitFor();
  await mirror.locator('#notify summary').click();
  await mirror.waitForFunction(()=>Boolean(document.querySelector('#notify-state')?.textContent||
    document.querySelector('#device-notices form [data-status]')?.textContent));
  await show(mirror,'home');
  await mirror.locator('.card-box [data-qr]').first().click();
  await mirror.locator('.qr-frame img').waitFor();
  await show(page,'settings');
  await page.getByRole('button',{name:'Cerrar sesión'}).click();
  await page.locator('#confirm').click();
  await page.getByText('Sesión cerrada.').waitFor();
  await mirror.bringToFront();
  await mirror.locator('.intro').waitFor();
  assert.equal(await mirror.locator('.qr-frame img,.card-box').count(),0);
  assert.equal((await pocket(mirror)).connected,false);
  await mirror.close();
  console.log('Recuperación de una tarjeta, saldo preservado, retiro y cierre de sesión verificados.');
  assert.deepEqual(issues,[]);
}finally{
  await browser?.close();
}

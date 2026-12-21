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
  const reward={id:randomUUID(),kind:'POINTS',name,remaining:String(BigInt(balance)<BigInt(goal)?BigInt(goal)-BigInt(balance):0n),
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
  let saving=false,preferenceList=false,interrupted=0;
  const all=cards.slice();
  await ctx.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'){
      errors.push('Unexpected request');return route.abort();
    }
    if(url.pathname==='/api/pocket/devices')return route.fulfill({json:{devices:[{
      id:randomUUID(),kind:'Navegador de prueba',current:true,added:'2026-12-05T11:30:00Z',expires:'2027-03-05T11:30:00Z'
    }]}});
    if(url.pathname==='/api/pocket'){
      if(saving){
        await new Promise(resolve=>setTimeout(resolve,250));
        preferenceList=true;
      }
      if(waitForDetail){
        waitForDetail=false;
        await new Promise(resolve=>{releaseList=resolve;});
      }
      return route.fulfill({json:{connected:true,cards}});
    }
    if(url.pathname.startsWith('/api/pocket/cards/')){
      const card=all.find(c=>c.id===url.pathname.split('/').at(-1));
      detailCount++;
      if(saving){
        if(!preferenceList)errors.push('El detalle compitió con el registro de la felicitación.');
        if(!interrupted++){
          return route.fulfill({status:503,json:{code:'DATABASE_BUSY'}});
        }
        saving=false;
      }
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
  await page.setViewportSize({width:320,height:650});
  // The choice stays in the open sheet. No reward ID or operation goes
  // into the QR request. Supply a placeholder PNG in this browser fixture.
  const qrReads=[],qrSheet=page.locator('#sheet.qr-sheet');
  const qrUrl=origin+'/api/pocket/cards/'+ready.id+'/qr';
  await page.route(qrUrl,route=>{
    const request=route.request();
    qrReads.push([request.method(),request.url(),request.postData()]);
    if(qrReads.length===1)return route.fulfill({status:503,json:{message:'Sin red'}});
    return route.fulfill({contentType:'image/png',path:fileURLToPath(new URL('presentation/customer-wallet/icon-192.png',root))});
  });
  const prizeQr=page.locator('.reward [data-qr-choice]');
  assert.equal(await prizeQr.count(),1);
  assert.equal(await prizeQr.getAttribute('aria-label'),'Mostrar QR de Jardín para Un té');
  await prizeQr.click();
  const tryQr=qrSheet.getByRole('button',{name:'Volver a intentar'});
  await tryQr.waitFor();assert.equal(qrReads.length,1);
  assert.equal(await qrSheet.locator('.qr-frame img').count(),0);
  await tryQr.click();
  await qrSheet.locator('.qr-frame img').waitFor();
  assert.deepEqual(qrReads,[['GET',qrUrl,null],['GET',qrUrl,null]]);
  assert.equal(await qrSheet.locator('.qr-note strong').innerText(),'Un té');
  assert.match(await qrSheet.innerText(),/solo identifica tu tarjeta/);
  assert.match(await qrSheet.locator('[role=timer]').innerText(),/^Se oculta en [0-3]:[0-5][0-9]$/);
  for(const [width,height] of [[320,568],[740,350],[390,844]]){
    await page.setViewportSize({width,height});
    assert.ok(await qrSheet.evaluate(sheet=>{
      const image=sheet.querySelector('img').getBoundingClientRect(),frame=sheet.querySelector('.qr-frame').getBoundingClientRect();
      return Math.abs(image.width-image.height)<2&&image.width>=145&&image.left>=frame.left&&image.bottom<frame.bottom&&
        image.top>0&&image.bottom<=innerHeight&&sheet.scrollWidth<=sheet.clientWidth+1;
    }),width+' QR sin recortes');
  }
  await page.keyboard.press('Escape');
  await qrSheet.waitFor({state:'hidden'});
  assert.equal(await page.locator('.qr-frame img').count(),0);
  assert.equal(await page.locator('[data-qr-choice]').count(),1);
  assert.doesNotMatch(page.url(),new RegExp(ready.highlight.id));
  assert.ok(!await page.evaluate(id=>JSON.stringify([localStorage,sessionStorage]).includes(id),ready.highlight.id));
  await page.setViewportSize({width:320,height:650});
  // The count on a tab is its complete result within the search, including
  // paused businesses. The empty tab offers the same query across all tabs.
  const badge=key=>page.locator('[data-beneficios="'+key+'"] .quantity').innerText();
  assert.equal(await badge('all'),'4');
  assert.equal(await badge('ready'),'1');
  assert.equal(await badge('pending'),'2');
  assert.equal(await badge('paused'),'1');
  await page.locator('#search').fill('cafe');
  await page.locator('[data-beneficios=ready]').click();
  assert.equal(await badge('ready'),'0');
  assert.equal(await badge('all'),'2');
  assert.equal(await badge('paused'),'0');
  assert.ok(await page.locator('[data-action=clear-group]').evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.bottom<=document.querySelector('#nav').getBoundingClientRect().top;
  }));
  await page.locator('[data-action=clear-group]').click();
  assert.equal(await page.locator('#search').inputValue(),'cafe');
  assert.equal(await page.locator('.reward:visible').count(),2);
  await page.locator('[data-action=clear-filters]').click();
  assert.equal(await badge('paused'),'1');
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
  // Display changes stay on this origin. A stronger system setting wins
  // temporarily without replacing the customer's preference.
  await page.locator('#nav [data-go=settings]').click();
  await page.locator('#palette').selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'light');
  assert.deepEqual(await page.locator('meta[name=theme-color]').evaluateAll(nodes=>nodes.map(el=>el.content)),['#f1f5fb','#f1f5fb']);
  await page.locator('#finishes [value=tinted]').check();
  await page.reload();
  await page.locator('#finishes [value=tinted]:checked').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-material'),'tinted');
  await page.emulateMedia({forcedColors:'active'});
  await page.locator('html[data-material=solid] #finishes:disabled').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('lumina.finish')),'tinted');
  await page.emulateMedia({forcedColors:'none'});
  await page.locator('html[data-material=tinted] #finishes:enabled').waitFor();
  await page.locator('#finishes [value=solid]').check();
  assert.equal(await page.locator('#nav').evaluate(nav=>getComputedStyle(nav).backdropFilter),'none');
  await page.locator('#finishes [value=glass]').check();
  await capture('apariencia');
  // Exercise the portable sheet even on engines with native base-select.
  await page.addInitScript(()=>{
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>args[0]==='appearance: base-select'?false:supports(...args);
  });
  await page.reload();
  await page.locator('#palette').press('Space');
  await page.locator('#sheet.picker-sheet[open]').waitFor();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#palette').inputValue(),'light');
  await page.locator('#palette').click();
  await page.locator('[data-option="2"]').click();
  assert.equal(await page.locator('#palette').inputValue(),'dark');
  assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
  assert.ok(await page.locator('#palette').evaluate(el=>el===document.activeElement));
  // Birthday editing must never opt the holder into messages or post on a tap.
  Object.assign(ready,{providers:{apple:false,google:false},holder:'Ana',usage:'Acumula puntos.',
    preferences:{marketingConsent:false,birthday:null},revision:'12',timezone:'America/Guayaquil'});
  const writes=[];
  await page.route(origin+'/api/pocket/cards/'+ready.id+'/preferences',async route=>{
    const request=route.request();
    if(request.method()!=='POST')return route.abort();
    const body=request.postDataJSON();
    writes.push(body);
    saving=true;
    ready.preferences={birthday:body.birthday,marketingConsent:body.marketingConsent};
    ready.revision='13';ready.snapshot=randomUUID();
    await route.fulfill({json:{ok:true}});
  });
  await page.locator('#nav [data-go=home]').click();
  await page.locator('.face').first().click();
  await page.locator('.sections a').last().click();
  const birthday=page.locator('[data-action=birthday]'),day=page.locator('[name=day]'),month=page.locator('[name=month]');
  const form=page.locator('#preferences'),save=form.locator('[type=submit]');
  await birthday.click();
  await page.locator('.months button').nth(1).click();
  assert.equal(await page.locator('.days button').count(),29);
  await page.keyboard.press('End');await page.keyboard.press('Enter');
  assert.equal(await day.inputValue(),'29');
  assert.equal(await month.inputValue(),'02');
  assert.equal(await form.locator('[name=consent]').isChecked(),false);
  await birthday.click();
  await page.locator('[data-back-month]').click();
  await page.locator('.months button').nth(3).click();
  assert.equal(await page.locator('.days button').count(),30);
  await page.keyboard.press('Escape');
  assert.equal(await month.inputValue(),'02');
  await day.fill('31');await save.click();
  assert.equal(await day.getAttribute('aria-invalid'),'true');
  assert.match(await form.locator('[data-message]').textContent(),/1 al 29/);
  await month.selectOption('04');await save.click();
  assert.match(await form.locator('[data-message]').textContent(),/1 al 30/);
  await form.locator('[data-reset]').click();
  assert.equal(await day.inputValue(),'');
  assert.equal(await form.getAttribute('data-dirty'),null);
  await day.fill('7');await save.click();
  assert.equal(await month.getAttribute('aria-invalid'),'true');
  await month.selectOption('09');
  await page.locator('#nav [data-go=benefits]').click();
  await page.locator('#sheet #confirm').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await day.inputValue(),'7');
  assert.deepEqual(writes,[]);
  await save.click();await page.getByText('Preferencias guardadas.').waitFor();
  assert.equal(interrupted,2);
  assert.equal(await day.inputValue(),'07');
  assert.deepEqual(writes,[{birthday:'09-07',marketingConsent:false,revision:'12'}]);
  await birthday.click();await page.locator('[data-erase]').click();
  assert.equal(await day.inputValue(),'');
  assert.equal(await month.inputValue(),'');
  await form.locator('[data-reset]').click();
  assert.equal(await form.getAttribute('data-dirty'),null);
  assert.equal(await day.inputValue(),'07');
  assert.equal(writes.length,1);
  await capture('cumpleanos');
  const purchase={kind:'PURCHASE',at:'2026-12-20T05:50:00Z',branch:'Plaza Mayor',paid:'2000',saved:'399',
    earned:[{kind:'POINTS',amount:'110',program:'Puntos de regalo'}]};
  const redemption={kind:'REWARD',at:'2026-12-20T05:20:00Z',branch:'Plaza Mayor',name:'Un té',cost:'150',unit:'POINTS',earned:[]};
  const older={...purchase,at:'2026-12-20T04:45:00Z'};
  const cursor='0'.repeat(84),calls=[];
  const sampleHistory=async route=>{
    const request=route.request();
    if(request.method()!=='GET')return route.abort();
    const params=new URL(request.url()).searchParams,kind=params.get('kind'),before=params.get('before');
    calls.push([kind,before]);
    if(before&&calls.length===2)return route.fulfill({status:503,json:{message:'Conexión interrumpida.'}});
    const items=kind==='REWARD'?[redemption]:kind==='PURCHASE'?[purchase,older]:before?[redemption,older]:[purchase];
    return route.fulfill({json:{items,next:kind==='ALL'&&!before?cursor:null}});
  };
  await page.route(origin+'/api/pocket/cards/'+ready.id+'/activity?*',sampleHistory);
  // An already open card can start the requested history while the new
  // device list is pending. Nothing from that history may be drawn yet.
  async function holdMembership(){
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    await page.route(origin+'/api/pocket',async route=>{
      const permitted=await gate;
      await route.fulfill({json:{connected:true,cards:permitted}});
    },{times:1});
    const response=page.waitForResponse(r=>r.url().includes('/activity?kind=ALL'));
    await page.locator('.sections a').nth(1).click();
    await (await response).finished();
    await page.getByText('Buscando tus movimientos…').waitFor();
    assert.equal(await page.locator('.history-item,#events').count(),0);
    assert.doesNotMatch(await page.locator('main').innerText(),/Plaza Mayor/);
    return release;
  }
  const allowHistory=await holdMembership();
  allowHistory(cards);
  const events=page.locator('.history-item'),more=page.locator('[data-action=more]');
  await events.first().waitFor();
  assert.match(await events.first().innerText(),/Descuento · \$3,99/);
  await more.click();
  await page.getByText('Conexión interrumpida.').waitFor();
  assert.equal(await events.count(),1);
  await more.press('Enter');
  await events.nth(2).waitFor();
  assert.equal(await page.locator('.history-day').count(),2);
  assert.ok(await events.nth(1).evaluate(el=>document.activeElement===el));
  assert.deepEqual(calls.slice(0,3),[['ALL',null],['ALL',cursor],['ALL',cursor]]);
  assert.deepEqual(await page.locator('.history-item time').allTextContents(),['00:50','00:20','23:45']);
  await page.click('[data-movimientos=REWARD]');
  await events.first().waitFor();
  ready.timezone='Pacific/Galapagos';ready.snapshot=randomUUID();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.locator('.history-zone').filter({hasText:'Galápagos'}).waitFor();
  await events.first().waitFor();
  assert.equal(await events.count(),1);
  assert.equal(await page.locator('[data-movimientos=REWARD]').getAttribute('aria-pressed'),'true');
  assert.equal(await events.locator('time').innerText(),'23:20');
  assert.match(await page.locator('.history-day').innerText(),/19 de diciembre/);
  await capture('movimientos');
  // A result arriving after a filter change cannot replace the new list.
  let letFinish;
  const late=new Promise(resolve=>{letFinish=resolve;});
  await page.route(origin+'/api/pocket/cards/'+ready.id+'/activity?kind=PURCHASE',async route=>{
    await late;
    await route.fulfill({json:{items:[purchase]}}).catch(()=>{});
  },{times:1});
  const started=page.waitForRequest(r=>r.url().endsWith('/activity?kind=PURCHASE'));
  await page.locator('[data-movimientos=PURCHASE]').click();await started;
  await page.locator('[data-movimientos=REWARD]').click();
  await events.first().waitFor();letFinish();
  assert.match(await events.first().innerText(),/Un té/);
  await page.locator('.sections a').first().click();
  await page.locator('.benefits-heading').waitFor();
  // If a purchase changes the card before the collection arrives, do
  // not display the earlier history using data from the refreshed card.
  const earlyBranch='Operación anterior a la actualización';
  await page.route(origin+'/api/pocket/cards/'+ready.id+'/activity?kind=ALL',route=>
    route.fulfill({json:{items:[{...purchase,branch:earlyBranch}]}}),{times:1});
  const recent=await holdMembership();
  ready.snapshot=randomUUID();
  recent(cards);
  await events.first().waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(),/Operación anterior a la actualización/);
  assert.match(await events.first().innerText(),/Plaza Mayor/);
  await page.locator('.sections a').first().click();
  await page.locator('.benefits-heading').waitFor();
  // If the live collection no longer includes the card, the faster
  // history must never become readable, including for a single frame.
  await page.evaluate(()=>{
    window.historyVisible=false;
    const root=document.querySelector('main');
    const watch=new MutationObserver(entries=>{
      for(const e of entries)for(const node of e.addedNodes)
        if(node.matches?.('.history-item')||node.querySelector?.('.history-item'))window.historyVisible=true;
    });
    watch.observe(root,{childList:true,subtree:true});
  });
  const withdrawHistory=await holdMembership();
  cards=cards.filter(card=>card.id!==ready.id);
  withdrawHistory(cards);
  await page.locator('.cards').waitFor();
  assert.equal(await events.count(),0);
  assert.equal(await page.evaluate(()=>window.historyVisible),false);
  assert.doesNotMatch(await page.locator('main').innerText(),/Jardín|Plaza Mayor/);
  // Each preview uses the original balance. No redemption request is allowed,
  // even when the goal is protected or the balance exceeds Number precision.
  const sharedCard=example('La Ribera','Té para dos',9007199254740993n,9007199254740992n);
  const featured=sharedCard.highlight;
  featured.protection={standardCost:'9007199254740995',uses:'1'};
  sharedCard.rewards.push(
    {...featured,id:randomUUID(),name:'Galleta',goal:'1',protection:null},
    {...featured,id:randomUUID(),name:'Merienda',goal:'9007199254740995',remaining:'2',protection:null},
    {...featured,id:randomUUID(),name:'Otra promoción',programId:randomUUID(),protection:null}
  );
  sharedCard.ready=3;
  const cashCard=example('Café Central','Rebaja de la casa',929n,825n);
  Object.assign(cashCard.highlight,{program:'Rebajas',kind:'CASHBACK'});
  cashCard.rewards.push({...cashCard.highlight,id:randomUUID(),name:'Descuento',goal:'105'});
  cashCard.ready=2;
  cards=[sharedCard,cashCard];all.push(...cards);
  await page.locator('#nav [data-go=benefits]').click();
  const testOption=page.locator('.try-choice[data-try-choice="'+featured.id+'"]');
  await testOption.waitFor();
  assert.equal(await page.locator('.try-choice').count(),4);
  const checksBefore=detailCount;
  await testOption.click();
  const simulator=page.locator('#sheet.comparison-sheet[open]');
  await simulator.waitFor();
  assert.match(await simulator.innerText(),/Te quedaría 1 punto/);
  assert.match(await simulator.innerText(),/Meta protegida/);
  assert.doesNotMatch(await simulator.innerText(),/Otra promoción|Rebajas/);
  assert.equal(await simulator.locator('.compare-list button').count(),2);
  assert.equal(await simulator.locator('.after-choice.enough').count(),1);
  await simulator.locator('button[data-try="1"]').press('Enter');
  assert.equal(await simulator.locator('[aria-pressed=true]').count(),1);
  assert.equal(await simulator.locator('button[data-try="0"] .after-choice').innerText(),'Aún te alcanza');
  assert.equal(await simulator.locator('.compare-list>div .after-choice').innerText(),'Faltarían 3 puntos');
  await simulator.locator('button[data-try="0"]').press('Space');
  assert.match(await simulator.innerText(),/Te quedaría 1 punto/);
  assert.ok(await simulator.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.keyboard.press('Escape');
  assert.ok(await testOption.evaluate(el=>el===document.activeElement));
  // Continue from the simulation to the selected prize. Only the
  // original card URL goes to the server, never a redemption or reward ID.
  const handoff=[],cardQR=origin+'/api/pocket/cards/'+sharedCard.id+'/qr';
  await page.route(cardQR,route=>{
    const req=route.request();
    handoff.push([req.method(),req.url(),req.postData()]);
    return route.fulfill({contentType:'image/png',path:fileURLToPath(new URL('presentation/customer-wallet/icon-192.png',root))});
  });
  await testOption.click();
  const onward=simulator.locator('button[data-qr]');
  assert.equal(await onward.getAttribute('aria-label'),'Mostrar QR de La Ribera para Té para dos');
  await simulator.locator('button[data-try="1"]').press('Space');
  assert.equal(await onward.getAttribute('aria-label'),'Mostrar QR de La Ribera para Galleta');
  assert.deepEqual(handoff,[]);
  await onward.press('Enter');
  await qrSheet.locator('.qr-frame img').waitFor();
  assert.equal(await qrSheet.locator('.qr-note strong').innerText(),'Galleta');
  assert.deepEqual(handoff,[['GET',cardQR,null]]);
  await page.keyboard.press('Escape');
  await qrSheet.waitFor({state:'hidden'});
  assert.ok(await testOption.evaluate(el=>el===document.activeElement));
  await page.locator('.try-choice[data-try-choice="'+cashCard.highlight.id+'"]').click();
  await simulator.waitFor();
  assert.match(await simulator.innerText(),/Te quedarían \$1,04/);
  assert.match(await simulator.innerText(),/Faltarían \$0,01/);
  assert.equal(detailCount,checksBefore);
  cards=[sharedCard];
  await page.evaluate(()=>dispatchEvent(new Event('online')));
  await simulator.waitFor({state:'detached'});
  assert.doesNotMatch(await page.locator('main').innerText(),/Café Central|Rebaja de la casa/);
  await page.locator('#nav [data-go=home]').click();
  await page.locator('.cards').waitFor();
  // Many benefits of varying heights, including repeated businesses. The
  // return link must land on the original entry even with deferred layout.
  const long=Array.from({length:36},(_,i)=>{
    const card=example('Café del Parque '+i,'Tostada '+i,10,20);
    card.highlight.conditions='Válido de lunes a viernes. '.repeat(1+i%5);
    card.rewards.push({...card.highlight,id:randomUUID(),name:'Sandwich '+i,goal:'25',remaining:'15'});
    return card;
  });
  all.push(...long);
  cards=long;
  await page.locator('#nav [data-go=benefits]').click();
  await page.locator('#search').fill('  parque   tostada CAFE ');
  assert.match(await page.locator('.shared-balance').first().textContent(),/Saldo compartido.+«Puntos»/);
  assert.equal(await page.locator('.reward:not([hidden])').count(),36);
  assert.match(await page.locator('.search-results').innerText(),/36 resultados de 72/);
  await page.locator('#search').fill('parque');
  const anchor=page.locator('.shop-link[data-entry="reward-'+long[25].rewards[1].id+'"]');
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
  const top=()=>anchor.evaluate(link=>link.getBoundingClientRect().top);
  await anchor.evaluate(link=>link.scrollIntoView({block:'center'}));await frame();
  await anchor.focus();await frame();
  const original=await top();
  await anchor.press('Enter');
  await page.locator('.detail').waitFor();
  const moved=long[25];
  Object.assign(moved.rewards[1],{goal:'15',remaining:'5'});
  moved.rewards.reverse();moved.highlight=moved.rewards[0];moved.snapshot=randomUUID();
  await page.getByRole('link',{name:'Mis beneficios',exact:true}).click();
  await page.locator('#search').waitFor();await frame();
  assert.equal(await page.locator('#search').inputValue(),'parque');
  assert.ok(await anchor.evaluate(link=>document.activeElement===link));
  const after=await top();
  assert.ok(Math.abs(original-after)<5,'Posición al volver '+original+' → '+after);
  assert.ok(after>60&&after<550,'El enlace debe quedar visible');
  await capture('lista-larga');
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=WALLET_NAVIGATION_PASS');
}finally{await browser.close();}

// Browser workflow check: actual editor, genuine local artwork, fictional records and intercepted API.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const walletPage = require('./wallet-page-fixture.cjs');
const evidence=process.env.LOYALTY_UI_EVIDENCE;
const initial={composition:'PANORAMA',displayName:'Café de ejemplo',background:'#0b1f3a',foreground:'#ffffff',label:'#b8d8ff',featuredProgramId:'p',stampSymbol:'☕',artworkStyle:'GRADIENT',welcome:'Bienvenido',usage:'Presenta tu QR en caja.',birthdayMessage:'Feliz cumpleaños',logoPng:null};
const staff={role:'OWNER',business:{id:'fiction',name:'Café de ejemplo',currency:'USD',timezone:'America/Guayaquil'},branches:[],programs:[{id:'p',config:{name:'Puntos por compra',kind:'POINTS',active:true}},{id:'cash',config:{name:'Cashback',kind:'CASHBACK',active:true}}],rewards:[{id:'r',programId:'p',active:true,cost:100,name:'Café de cortesía',benefitText:'Una bebida pequeña'},{id:'c',programId:'cash',active:true,cost:500,name:'Beneficio de 5 USD'}]};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
 const errors=[],calls=[];let design={...initial},version=8,failSave=false;
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1080},reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());assert.equal(u.origin,'https://loyalty.test');
  if(u.pathname.startsWith('/wallet/art/')){assert.ok(await require('./wallet-artwork-fixture.cjs')(route,u));return;}
  if (u.pathname === '/api/staff/access' && route.request().method() === 'GET') return route.fulfill({json:{canOperate:true}});
  if(u.pathname.startsWith('/api/')){assert.equal(u.pathname,'/api/staff/wallet-design');calls.push({method:req.method(),payload:req.postDataJSON()});if(req.method()==='PUT'){if(failSave)return route.fulfill({status:409,json:{message:'Otra persona guardó cambios. Conserva tu borrador y vuelve a cargar.'}});design={...req.postDataJSON().design};version++;}return route.fulfill({json:{version,design}});}
  return walletPage(route);
 });
 const fit=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'horizontal overflow');
 const shot=async name=>{if(!evidence)return;fs.mkdirSync(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,name+'.png')});};
 const cardFit=async id=>{assert.equal(await page.locator(id).evaluate(e=>e.scrollWidth<=e.clientWidth+1),true,'card overflow '+id);};
 for(const width of [1440,1024,390,320]){
  design={...initial};await page.setViewportSize({width,height:1080});await page.goto('https://loyalty.test/');await page.evaluate(d=>{state.data=d;state.token='fiction';state.tab='design';exit.hidden=false;renderMerchant();},staff);await page.locator('#walletDesign').waitFor();
  assert.equal(await page.locator('.studio-step-panel:visible').count(),1);assert.equal(await page.locator('#studioPreviewControls').evaluate(e=>e.open),false);assert.equal(await page.locator('#saveDesign').isEnabled(),false);
  await fit();await page.locator('#appleStampArtwork').evaluate(i=>i.decode());await page.locator('.wallet-design-panel').scrollIntoViewIfNeeded();await shot(width+'-guided-editor');
  await page.locator('#studioNext').click();await page.locator('#displayName').fill('Mi café de barrio');await page.locator('#studioNext').click();assert.equal(await page.locator('#studioFeaturedName').textContent(),'Café de cortesía');assert.match(await page.locator('#studioFeaturedRule').textContent(),/100 puntos para canjear · Puntos por compra/);
  await page.locator('#studioNext').click();assert.equal(await page.locator('#designPreview').isVisible(),true);assert.equal(await page.locator('#googleDesignPreview').isVisible(),true);await fit();await cardFit('#designPreview');await cardFit('#googleDesignPreview');
  await page.locator('#googleStampArtwork').evaluate(i=>i.decode());await page.locator('#studioPreview').evaluate(e=>e.scrollIntoView({block:'start'}));await shot(width+'-wallet-comparison');
  const apple=await page.locator('#studioAppleCard').boundingBox(),google=await page.locator('#studioGoogleCard').boundingBox();if(width>760){assert.ok(Math.abs(apple.y-google.y)<3);assert.ok(google.x>apple.x+apple.width);}else{assert.ok(google.y>apple.y+apple.height);}
  await page.locator('#studioPreviewControls summary').click();await page.locator('#walletSampleProgress').fill('37');await page.locator('#walletSampleProgress').dispatchEvent('change');assert.equal(await page.locator('#appleJourneyValue').textContent(),'37 de 100 puntos');assert.equal(await page.locator('#googleJourneyValue').textContent(),'37 de 100 puntos');assert.equal(await page.locator('#studioSimulationStatus').textContent(),'37 de 100 puntos');
  assert.equal(calls.filter(c=>c.method==='PUT').length,0);
  await page.locator('#studioBackToEditing').click();assert.equal(await page.locator('#studioStep2Title').evaluate(e=>e===document.activeElement),true);assert.equal(await page.locator('#googleDesignPreview').isVisible(),false);
  // Invalid content in a hidden step must be revealed by the actual submit button.
  await page.locator('#usage').fill('');await page.locator('[data-studio-step="0"]').click();await page.locator('#saveDesign').click();assert.equal(await page.locator('#studioStep2').isVisible(),true);assert.equal(await page.locator('#usage').evaluate(e=>e===document.activeElement),true);assert.equal(calls.filter(c=>c.method==='PUT').length,0);await page.locator('#usage').fill('Presenta tu tarjeta en caja.');
  await page.locator('[data-studio-step="1"]').click();await page.locator('#foreground').fill('#0b1f3a');await page.locator('[data-studio-step="0"]').click();await page.locator('#designFixColors').click();assert.equal(await page.locator('#fixContrast').evaluate(e=>e===document.activeElement),true);await page.locator('#fixContrast').click();assert.equal(await page.locator('#saveDesign').isEnabled(),true);
  // Exit dialog: focus trap, Escape, and discard never send the design.
  await page.locator('#exit').click();assert.equal(await page.locator('#studioLeaveDialog').isVisible(),true);assert.equal(await page.locator('#studioKeepEditing').evaluate(e=>e===document.activeElement),true);await page.keyboard.press('Shift+Tab');assert.equal(await page.locator('#studioDiscardAndLeave').evaluate(e=>e===document.activeElement),true);await fit();await shot(width+'-draft-protection');await page.keyboard.press('Escape');assert.equal(await page.locator('#studioLeaveDialog').isVisible(),false);assert.equal(await page.locator('#displayName').inputValue(),'Mi café de barrio');
  await page.locator('#exit').click();await page.locator('#studioDiscardAndLeave').click();await page.waitForFunction(()=>state.token==='');assert.equal(await page.locator('#walletDesign').count(),0);assert.equal(calls.filter(c=>c.method==='PUT').length,0);
 }
 // Server conflict keeps the draft and busy controls recover; explicit retry retains version.
 await page.setViewportSize({width:1440,height:1080});design={...initial};await page.goto('https://loyalty.test/');await page.evaluate(d=>{state.data=d;state.token='fiction';state.tab='design';exit.hidden=false;renderMerchant();},staff);await page.locator('#walletDesign').waitFor();await page.locator('[data-studio-step="1"]').click();await page.locator('#displayName').fill('Una marca nueva');failSave=true;await page.locator('#saveDesign').click();await page.locator('#designSaveError').waitFor();assert.equal(await page.locator('#displayName').inputValue(),'Una marca nueva');assert.equal(await page.locator('#saveDesign').isEnabled(),true);failSave=false;await page.locator('#saveDesign').click();await page.waitForFunction(()=>document.querySelector('#designChangeStatus')?.textContent==='Diseño guardado');
 assert.equal(calls.filter(c=>c.method==='PUT').length,2);assert.equal(calls.filter(c=>c.method==='PUT')[0].payload.expectedVersion,8);assert.deepEqual(calls.filter(c=>c.method==='PUT')[0].payload,calls.filter(c=>c.method==='PUT')[1].payload);assert.equal(design.displayName,'Una marca nueva');assert.equal(await page.locator('#studioStep1').isVisible(),true);assert.equal(await page.locator('#saveDesign').isEnabled(),false);assert.deepEqual(errors,[]);console.log('WALLET_STUDIO_FLOW_VISUAL_PASS: guided steps, paired providers, hidden validation, four widths, focus trap, cancelled exit, discard, 409 and explicit retry.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

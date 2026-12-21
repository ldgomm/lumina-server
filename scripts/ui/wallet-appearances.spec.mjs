// Run against the isolated example portal. All balances and writes belong to this test.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {workspaceBrowser} from './workspace-browser.mjs';

const render=createRequire(import.meta.url)('./wallet-artwork-fixture.cjs');
const evidence=process.env.LOYALTY_UI_EVIDENCE;
const programs=[
  {id:'visits',config:{name:'Cafés de la casa',kind:'STAMPS',active:true}},
  {id:'points',config:{name:'Club de puntos',kind:'POINTS',active:true}}
];
const rewards=[
  {id:'coffee',programId:'visits',name:'Café de la casa',cost:8,active:true},
  {id:'cake',programId:'points',name:'Postre del día',cost:100,active:true}
];

await workspaceBrowser(async({page,resize,visit,theme,fit})=>{
  page.setDefaultTimeout(30000);
  const writes=[];
  let design,version=1,decline=true,withPrograms=true;
  await page.route('**/wallet/art/**',async route=>{
    if (await render(route,new URL(route.request().url()))) return;
    return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>'});
  });
  await page.route('**/api/staff/dashboard**',async route=>{
    const response=await route.fetch(), data=await response.json();
    return route.fulfill({response,json:withPrograms ? {...data,programs,rewards} : data});
  });
  await page.route('**/api/staff/wallet-design',async route=>{
    const request=route.request();
    if(request.method()==='GET') {
      if (!design) design=(await (await route.fetch()).json()).design;
    } else {
      assert.equal(request.method(),'PUT');
      const payload=request.postDataJSON();
      writes.push(payload);
      assert.equal(payload.expectedVersion,version);
      if(decline) return route.fulfill({status:409,json:{message:'El diseño cambió.'}});
      const accepted=await route.fetch();
      assert.equal(accepted.status(),200);
      design=payload.design;
      version++;
    }
    return route.fulfill({json:{design,version}});
  });
  const q=s=>page.locator(s);
  const click=s=>q(s).click();
  const scope=id=>click('[data-design-scope="'+id+'"]');
  const input=(id,value)=>q('#'+id).evaluate((field,value)=>{
    field.value=value;
    field.dispatchEvent(new Event('change',{bubbles:true}));
  },value);
  async function open(){
    await visit('/wallet?section=design');
    await q('#walletDesign').waitFor();
  }
  async function shot(name,selector){
    if(!evidence) return;
    await mkdir(evidence,{recursive:true});
    await q(selector).screenshot({path:evidence+'/'+name+'.png'});
  }
  async function front(path){
    for (const id of ['appleStampArtwork','googleStampArtwork']) {
      const element=q('#'+id);
      assert.equal(new URL(await element.evaluate(i=>i.src)).pathname,'/wallet/art/v32/'+path+'.png');
      if(await element.isVisible()) await element.evaluate(i=>i.decode());
    }
  }
  const stamp='TICKET/SOLID/2/481934/ffc269/';
  const point='PRECISION/AURORA/1/d6f4ff/auto/';
  await open();
  await scope('stampDesign');
  await scope('pointDesign');
  await scope('general');
  assert.ok(await q('#saveDesign').isDisabled());
  await scope('stampDesign');
  await click('#compositionMore');
  await click('[data-composition="TICKET"]');
  await click('[data-studio-step="1"]');
  await input('stampSymbol','♥');
  await input('background','#481934');
  await input('artworkStyle','SOLID');
  await q('#autoArtworkAccent').uncheck();
  await input('artworkAccent','#ffc269');
  await front(stamp+'7/8');
  await scope('pointDesign');
  await click('[data-studio-step="0"]');
  await click('[data-composition="PRECISION"]');
  await click('[data-studio-step="1"]');
  await input('background','#d6f4ff');
  await input('stampSymbol','★');
  await input('artworkStyle','AURORA');
  assert.equal(await q('#foreground').inputValue(),'#000000');
  await front(point+'99/100');
  await scope('stampDesign');
  assert.equal(await q('#background').inputValue(),'#481934');
  assert.equal(await q('#artworkAccent').inputValue(),'#ffc269');
  await input('foreground','#481934');
  await scope('pointDesign');
  assert.ok(await q('#saveDesign').isDisabled());
  await click('#designFixColors');
  assert.equal(await q('[data-design-scope][aria-pressed=true]').getAttribute('data-design-scope'),'stampDesign');
  await click('#fixContrast');
  await scope('general');
  assert.equal(await q('#background').inputValue(),'#173a42');
  await input('featuredProgramId','visits');
  assert.equal(writes.length,0);
  await click('#saveDesign');
  await q('#designSaveError').waitFor();
  assert.equal(writes.length,1);
  decline=false;
  await click('#saveDesign');
  await page.waitForFunction(()=>document.querySelector('#designChangeStatus').textContent==='Diseño guardado');
  assert.deepEqual(writes[0],writes[1]);
  assert.equal(design.pointDesign.background,'#d6f4ff');
  assert.equal(design.stampDesign.composition,'TICKET');
  assert.equal(design.composition,'PANORAMA');
  assert.equal(design.displayName,'Café del Patio');
  assert.deepEqual(Object.keys(design.stampDesign).sort(),['artworkAccent','artworkStyle','background','composition','foreground','label','stampSymbol']);
  await resize(1340,1000);
  await open();
  await scope('stampDesign');
  await front(stamp+'7/8');
  await shot('editor','.studio-variants');
  await click('[data-preview-provider="both"]');
  await click('#scopeCompare');
  const change=(program,value)=>q('#studioComparison [data-program="'+program+'"]').fill(String(value));
  await click('[data-comparison-example="STAMPS"]');
  await front(stamp+'6/8');
  await click('[data-comparison-example="POINTS"]');
  await front(point+'80/100');
  await change('visits',7);
  await change('points',40);
  await front(stamp+'7/8');
  await fit();
  await shot('stamps','.studio-wallet-pair');
  await change('points',90);
  await front(point+'90/100');
  assert.equal(await q('#designPreview').evaluate(el=>el.style.backgroundColor),'rgb(214, 244, 255)');
  assert.equal(await q('#googleDesignPreview').evaluate(el=>el.style.backgroundColor),'rgb(23, 58, 66)');
  await shot('points','.studio-wallet-pair');
  await change('points',100);
  await click('[data-comparison-redeem]');
  await front(stamp+'7/8');
  await click('[data-comparison-undo]');
  await front(point+'100/100');
  await change('visits',8);
  await front(stamp+'8/8');
  await change('visits',4);
  await change('points',50);
  await front(stamp+'4/8');
  assert.ok(await q('#saveDesign').isDisabled());
  assert.equal(writes.length,2);
  await click('#studioBackToEditing');
  for (const [width,mode] of [[768,'light'],[390,'dark'],[320,'light']]){
    await resize(width,750);
    await theme(mode,width===390?'tinted':'glass');
    await scope('pointDesign');
    await fit();
    assert.ok(await q('[data-design-scope]').evaluateAll(items=>items.every(el=>
      el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().height>=44)));
    await shot('editor-'+width,'.studio-variants');
    await scope('stampDesign');
    await fit();
    await front(stamp+'7/8');
  }
  await click('#scopeDefault');
  await front('STAMPBOOK/GRADIENT/1/173a42/auto/7/8');
  await scope('pointDesign');
  await front(point+'99/100');
  await click('#restoreDesign');
  assert.ok(await q('#saveDesign').isDisabled());
  await scope('stampDesign');
  await front(stamp+'7/8');
  await click('#scopeDefault');
  await click('#saveDesign');
  await page.waitForFunction(()=>document.querySelector('#designChangeStatus').textContent==='Diseño guardado');
  assert.equal(design.stampDesign,null);
  assert.deepEqual(design.pointDesign,writes[0].design.pointDesign);
  withPrograms=false;
  await open();
  await scope('pointDesign');
  assert.match(await q('#scopePreviewHint').textContent(),/Ejemplo sin promoción/);
  assert.ok(await q('#scopeCompare').isHidden());
  assert.ok(await q('#saveDesign').isDisabled());
  assert.equal(writes.length,3);
});
console.log('WALLET_APPEARANCES_BROWSER_PASS');

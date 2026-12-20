import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {colleague,documentFor} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

const radar={asOf:'2026-12-16T15:00:00Z',timezone:'America/Guayaquil',summary:{late:0,ready:0,near:0,first:0},
  items:[],cohorts:[],total:0,hasMore:false};

await workspaceBrowser(async({page,world,business,visit,resize,actor,fit})=>{
  await resize(320,630);
  const script='/loyalty-assets/commercial.js';
  const access='/wallet-api/api/staff/access';
  const calls=[];
  const count=path=>calls.filter(row=>row.path===path).length;
  page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(path===script||path.startsWith('/wallet-api/'))calls.push({path,method:request.method()});
  });
  const openFilters=async()=>{
    await page.locator('.wh-search>summary').click();
    await page.locator('#walletHealthFilters').waitFor();
  };
  const tab=key=>page.locator('.module-track [data-tab="'+key+'"]');
  for(const [key,field] of [['sales','#lookup'],['overview','#overviewDays']]){
    await visit('/wallet?section='+key);
    await page.locator(field).first().waitFor();
    assert.equal(count(script),0);
  }
  assert.equal(count(access),2);
  // A blocked report must never take navigation or the cashier with it.
  await page.route('**'+script,route=>route.abort(),{times:1});
  await tab('radar').click();
  const retry=page.locator('[data-retry-insights]');
  await retry.waitFor();
  assert.equal(count(script),1);
  assert.equal(count(access),3);
  await fit();
  // Two fast changes of section share the same download. Only the last
  // connected panel should start a read.
  let unlock;
  const paused=new Promise(done=>{unlock=done;});
  await page.route('**'+script,async route=>{await paused;await route.continue();},{times:1});
  const waiting=page.waitForRequest('**'+script);
  await retry.focus();
  await page.keyboard.press('Enter');
  await waiting;
  try {
    await tab('walletHealth').click();
    await page.locator('#content [role="status"]').filter({hasText:'Abriendo el informe'}).waitFor();
    assert.equal(count(script),2);
  }finally{unlock();}
  await openFilters();
  assert.equal(count('/wallet-api/api/staff/return-radar'),0);
  assert.equal(count('/wallet-api/api/staff/wallet-health'),1);
  assert.equal(count(access),3);
  assert.equal(await page.locator('[data-wallet-customer]').count(),1);
  assert.equal(await page.locator('[data-wallet-retry]').count(),1);
  await fit();
  await tab('radar').click();
  await page.locator('#radarCount:not(:empty)').waitFor();
  assert.equal(count('/wallet-api/api/staff/return-radar'),1);
  assert.equal(count(access),4);
  assert.equal(await page.evaluate(()=>typeof window.LoyaltyAdministration),'undefined');
  await fit();
  await page.route('**'+access,route=>route.fulfill({json:{canOperate:false}}),{times:1});
  await tab('sales').click();
  await page.locator('#content .commercial-alert').waitFor();
  assert.equal(await page.locator('#scanWallet').isDisabled(),true);
  assert.equal(await page.locator('#lookup #value').isDisabled(),true);
  assert.equal(count(access),5);
  assert.equal(count(script),2);
  const colleagueView=await colleague(world,business.client,{name:'Equipo de informes',document:documentFor('reports'),
    'WALLET.VIEW':'yes','WALLET_REPORTS.VIEW':'yes'});
  await actor(colleagueView.session);
  await visit('/wallet?section=walletHealth');
  await openFilters();
  assert.equal(count(script),3);
  assert.equal(await page.locator('[data-wallet-customer],[data-wallet-retry],.module-track [data-tab=radar]').count(),0);
  await page.locator('[data-wallet-reload]').click();
  await openFilters();
  assert.equal(count('/wallet-api/api/staff/wallet-health'),3);
  assert.ok(calls.every(row=>row.method==='GET'));
  await fit();
  console.log('Wallet · Informes a demanda, reintento, cambios rápidos, pausa de Caja y permisos de consulta');
},{radar});

import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {readable} from './render-contrast.mjs';

await workspaceBrowser(async({page,resize,theme,visit,fit})=>{
  const calls=[],writes=[],snapshot='2026-04-06T19:31:00Z';
  let size=26,fail=false,timezone='Pacific/Galapagos';
  page.on('request',r=>{if(r.method()!=='GET')writes.push(new URL(r.url()).pathname);});
  await page.route('**/wallet-api/api/staff/wallet-health?*',async route=>{
    const params=Object.fromEntries(new URL(route.request().url()).searchParams);
    calls.push(params);
    if(fail)return route.fulfill({status:503,json:{code:'UNAVAILABLE',message:'Consulta interrumpida.'}});
    const rows=Array.from({length:size},(_,n)=>({
      name:n?'Miembro '+n:'Café de la plaza',provider:n%2?'GOOGLE':'APPLE',
      state:n?'PENDING':'RETRYING',canRetry:false,attempts:n?0:1,
      snapshotAt:snapshot,errorCode:n?null:'APPLE_PUSH_503',memberId:'member-'+n
    })).filter(r=>(params.provider==='ALL'||params.provider===r.provider)&&
      (params.state==='ALL'||params.state===(r.state==='RETRYING'?'ATTENTION':r.state))&&
      r.name.includes(params.q));
    const offset=Number(params.offset),total=rows.length,attention=rows.filter(r=>r.state==='RETRYING').length;
    return route.fulfill({json:{offset,asOf:snapshot,recentRequests:[],configuration:{apple:true,google:false},
      business:{timezone},summary:{total,attention,pending:total-attention,accepted:0,unissued:0},
      items:rows.slice(offset,offset+25),hasMore:offset+25<total}});
  });
  const click=s=>page.locator(s).click();
  const waitResults=async()=>{
    await page.locator('.wh-result-head:focus').waitFor();
    const head=await page.locator('.wh-result-head').boundingBox();
    assert.ok(head.y>=55&&head.y<290,JSON.stringify(head));
    await fit();
  };
  await resize(320,695);
  await visit('/wallet?section=walletHealth');
  await theme('dark','tinted');
  await page.locator('.wh-summary').waitFor();
  const top=await page.locator('.wh-card').first().boundingBox();
  assert.ok(top.y<975,JSON.stringify(top));
  assert.equal(await page.locator('.wh-card').count(),25);
  assert.match(await page.locator('.wh-result-head h2').innerText(),/1–25 de 26/);
  assert.match(await page.locator('.wh-dates dd').first().innerText(),/\b(?:13:31|1:31\s*p\.?\s*m\.?)/i);
  assert.match(await page.locator('.wh-platforms').innerText(),/Falta configurar/);
  assert.equal(await page.locator('.wh-summary button').count(),4);
  for(const tile of await page.locator('.wh-summary button').all()){
    assert.ok((await tile.boundingBox()).height>=44);
  }
  for(const sel of ['.wh-metric>span','.wh-metric strong','.wh-platforms span','.wh-search summary','.wh-diagnostic summary']){
    await readable(page,sel);
  }
  await click('[data-wallet-next]');
  await waitResults();
  assert.equal(calls.at(-1).offset,'25');
  assert.equal(await page.locator('.wh-card').count(),1);
  assert.match(await page.locator('.wh-card').innerText(),/Miembro 25/);
  size=2;
  const count=calls.length;
  await click('.wh-refresh [data-wallet-reload]');
  await waitResults();
  assert.deepEqual(calls.slice(count).map(x=>x.offset),['25','0']);
  assert.equal(await page.locator('.wh-card').count(),2);
  assert.equal(await page.locator('[data-wallet-next]').count(),0);
  await click('[data-wallet-state=ATTENTION]');
  await waitResults();
  assert.equal(calls.at(-1).state,'ATTENTION');
  assert.equal(await page.locator('.wh-summary').count(),0);
  assert.match(await page.locator('.wh-active').innerText(),/Por revisar/);
  assert.deepEqual(await page.locator('.wh-card h3').allInnerTexts(),['Café de la plaza']);
  await click('[data-wallet-state=ALL]');
  await waitResults();
  await click('.wh-search summary');
  const search=page.locator('#walletHealthFilters [name=q]');
  await search.fill('   Café  ');
  const provider=page.locator('#walletHealthFilters [name=provider]');
  if(await page.evaluate(()=>CSS.supports('appearance:base-select')&&CSS.supports('selector(::picker(select))'))){
    assert.equal(await provider.evaluate(el=>getComputedStyle(el).appearance),'base-select');
    await provider.selectOption('APPLE');
  }else{
    await provider.press('Alt+ArrowDown');
    await page.locator('dialog.gp-panel[open]').getByRole('option',{name:'Apple',exact:true}).click();
  }
  fail=true;
  await click('#walletHealthFilters [type=submit]');
  await page.locator('.wh-failed [data-wallet-reload]:focus').waitFor();
  assert.match(await page.locator('.wh-failed').innerText(),/Café · Apple/);
  assert.equal(await page.locator('.wh-card').count(),0);
  const failed=calls.at(-1);
  assert.deepEqual(failed,{provider:'APPLE',state:'ALL',q:'Café',offset:'0'});
  fail=false;
  await click('.wh-failed [data-wallet-reload]');
  await waitResults();
  assert.deepEqual(calls.at(-1),failed);
  assert.equal(await page.locator('.wh-card').count(),1);
  await click('[data-wallet-state=PENDING]');
  await waitResults();
  assert.deepEqual(calls.at(-1),{...failed,state:'PENDING'});
  await click('[data-wallet-change]');
  assert.equal(await search.inputValue(),'Café');
  assert.equal(await search.evaluate(el=>el===document.activeElement),true);
  const term='<img src="/private" onerror="alert(1)">';
  await search.fill(term);
  await search.press('Enter');
  await waitResults();
  assert.ok((await page.locator('.wh-active strong').textContent()).includes(term));
  assert.equal(await page.locator('.wh-active img').count(),0);
  timezone=null;
  await click('.wh-active [data-wallet-clear]');
  await waitResults();
  assert.deepEqual(calls.at(-1),{provider:'ALL',state:'ALL',q:'',offset:'0'});
  assert.match(await page.locator('.wh-results').innerText(),/No se pudo consultar la zona horaria/);
  assert.match(await page.locator('.wh-dates dd').first().innerText(),/Hora local no disponible/);
  timezone='Invalid/Unknown';
  await resize(1260,815);
  await click('.wh-refresh [data-wallet-reload]');
  await waitResults();
  assert.match(await page.locator('.wh-results').innerText(),/No se pudo consultar la zona horaria/);
  assert.deepEqual(writes,[]);
});
console.log('RESULTADO=CONSULTA_TARJETAS_OK');

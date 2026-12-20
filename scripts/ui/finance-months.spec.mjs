// Exercise the portal against a disposable, read-only billing provider.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {agency,close,listen,owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],errors=[],writes=[],platformToken=randomUUID();
const fixture={after:f=>cleanup.push(f)};
const tenant=randomUUID(),other=randomUUID();
let available=true;
const native=createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method!=='GET'||url.pathname!=='/api/platform/agency-finance'||req.headers.authorization!=='Bearer '+platformToken){
    res.writeHead(503);res.end('{}');return;
  }
  const rows=available&&url.searchParams.getAll('tenant').includes(tenant)?
    [{tenant,currency:'USD',balance:2300,overdue:800,pending:400,due:'2025-11-01',payments:[
      {wallet:true,invoice:null,month:2,amount:2500},{wallet:false,invoice:randomUUID(),month:10,amount:301}]}]:[];
  res.end(JSON.stringify({year:Number(url.searchParams.get('year')),rows}));
});
let browser;
try{
  const base=await listen(native);
  const world=await portal(fixture,base,{platformToken});
  const admin=await agency(world),business=await owner(world,'Café Nácar','f01');
  const link=(id,ref)=>world.db.run('UPDATE companies SET loyalty_tenant=? WHERE id=?',ref,id);
  link(business.id,tenant);
  browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
  const context=await browser.newContext({locale:'es-EC',timezoneId:'America/Guayaquil',serviceWorkers:'block',reducedMotion:'reduce'});
  const [name,value]=admin.cookie.split('=');
  await context.addCookies([{url:world.origin,name,value}]);
  const page=await context.newPage();
  page.setDefaultTimeout(14000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(r.method()!=='GET')writes.push(r.method());});
  const path='/finance?year=2025&q=cafe&currency=USD&view=all';
  const months=page.locator('.fn-chart a'),amounts=page.locator('.fn-amounts');
  const visit=async part=>{
    const resp=await page.goto(world.origin+part);
    assert.equal(resp.status(),200);
    assert.equal(await months.count(),12);
  };
  const measure=async (width,scale)=>{
    await page.setViewportSize({width,height:800});
    await page.evaluate(scale=>document.documentElement.style.setProperty('font-size',scale+'%','important'),scale);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    const broken=await months.evaluateAll(nodes=>nodes.filter(a=>{
      const {width,height}=a.getBoundingClientRect(),span=a.querySelector('span');
      return width<44||height<44||span.scrollWidth>span.clientWidth+1||span.textContent.length!==3;
    }).map(a=>a.getAttribute('aria-label')));
    assert.deepEqual(broken,[],width+' '+broken.join(', '));
  };
  await visit(path);
  for(const [width,zoom] of [[320,125],[390,100],[820,115],[1210,100],[1560,110]])await measure(width,zoom);
  await measure(320,125);
  assert.match(await months.nth(1).getAttribute('aria-label'),/Febrero · [^]*25[,.]00/);
  assert.match(await months.nth(0).getAttribute('aria-label'),/Enero · [^]*0[,.]00/);
  await Promise.all([page.waitForURL(url=>url.searchParams.get('month')==='2'),months.nth(1).click()]);
  const current=new URL(page.url());
  assert.equal(current.hash,'#monthly-charges');
  const position=await page.locator('#monthly-charges').boundingBox();
  assert.ok(position.y>=52&&position.y<=165,'Inicio del informe '+position.y);
  const plot=await page.locator('.fn-chart').boundingBox();
  const bottom=await page.evaluate(()=>{
    const dock=document.querySelector('.mobile-shortcuts')?.getBoundingClientRect();
    return dock?.height?Math.min(innerHeight,dock.y):innerHeight;
  });
  assert.ok(plot.y+plot.height<=bottom);
  for(const [k,v] of new URL(path,world.origin).searchParams)assert.equal(current.searchParams.get(k),v);
  assert.equal(await months.nth(1).getAttribute('aria-current'),'true');
  await amounts.locator('summary').click();
  assert.equal(await amounts.locator('dd').count(),12);
  assert.match(await amounts.locator('.selected dd').innerText(),/25[,.]00/);
  assert.match(await amounts.locator('dd').nth(9).innerText(),/3[,.]01/);
  await measure(320,125);
  await Promise.all([page.waitForURL(url=>!url.searchParams.has('month')),months.nth(1).click()]);
  const second=await owner(world,'Café Dos','f02');
  link(second.id,other);
  await visit(path);
  assert.match(await page.locator('.fn-missing').innerText(),/Informe parcial/);
  assert.equal(await page.locator('#monthly-charges').count(),1);
  assert.equal(await page.locator('#monthly-charges').getAttribute('role'),'status');
  assert.match(await page.locator('.fn-trend>strong').innerText(),/28[,.]01/);
  assert.equal(await page.locator('.fn-download').count(),0);
  available=false;
  await visit(path+'&month=3');
  await measure(320,125);
  assert.equal(await page.locator('.fn-chart .fn-value,.fn-download,.fn-amounts').count(),0);
  assert.equal(await page.locator('.fn-trend>strong').innerText(),'Sin verificar');
  assert.ok(await months.evaluateAll(links=>links.every(a=>a.getAttribute('aria-label').includes('Sin verificar'))));
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();
  for(const end of cleanup.reverse())await end();
  await close(native);
}
console.log('RESULTADO=COBROS_POR_MES_OK');

// All traffic and all credentials in this suite stay inside this disposable loopback server.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFileSync,mkdirSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const {chromium,webkit}=require('playwright');
const root=resolve(__dirname,'../../src/main/resources/com/premierdarkcoffee/loyalty');
const wallet=resolve(root,'presentation/customer-wallet');
const files=new Map([['/app','app.html'],['/app/install','app.html'],['/app/add','app.html'],['/app/offline','offline.html'],
  ['/wallet-sw.js','wallet-sw.js'],...['offline.js','offline.css','wallet.js','wallet.css','install.js','icon-192.png','icon-180.png',
    'icon-512.png','manifest.webmanifest'].map(name=>['/app/'+name,name]),
    ...['css','js'].map(ext=>['/assets/browser-alerts.'+ext,'../../lumina/presentation/assets/browser-alerts.'+ext])]);
const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
const state={};
function configure(changes={}){
  Object.assign(state,{nav:'ok',script:'ok',reads:0,writes:0,opens:0,lookups:0,privateLookups:0,joins:0,postFail:false,renewal:null,mode:'ok'},changes);
}
const until='2027-03-09T14:00:00Z';
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  res.setHeader('Cache-Control','no-store');
  function json(body,status=200){
    res.writeHead(status,{'Content-Type':'application/json'});
    res.end(JSON.stringify(body));
  }
  if(path==='/app'){
    // Chromium can forward a navigation through the worker with mode same-origin.
    // Only the public check explicitly asks for HTML without other formats.
    if(req.headers.accept==='text/html'){
      state.lookups++;
      if(req.headers.cookie||req.headers.referer||req.url!=='/app'||req.method!=='GET')state.privateLookups++;
    }else state.opens++;
    if(state.nav==='timeout')return;
    if(state.nav==='unavailable')return json({},503);
  }
  if(path==='/join/ejemplo'){state.joins++;return req.socket.destroy();}
  if(path==='/app/wallet.js'&&state.script==='fail')return json({},503);
  if(path==='/api/pocket'){
    const n=++state.reads;
    if(state.mode==='once'&&n===1)return json({},503);
    if(state.mode==='timeout'&&n===1)return;
    if(state.mode==='denied')return json({message:'Acceso denegado'},403);
    if(state.mode==='limit'){res.setHeader('Retry-After','4');return json({},503);}
    if(state.mode==='down')return json({},502);
    return json({connected:true,cards:[],renewal:state.renewal});
  }
  if(path==='/api/pocket/devices')return json({devices:[{kind:'Este equipo',id:'demo',added:'2026-11-09T14:00:00Z',
    current:true,expires:state.renewal?.until||'2027-09-01T14:00:00Z'}]});
  if(path==='/api/pocket/connect'){
    state.writes++;
    let buf='';for await(const chunk of req)buf+=chunk;
    if(!JSON.parse(buf).renew||req.method!=='POST')return json({},400);
    if(state.postFail)return json({message:'Comprueba tu acceso'},503);
    state.renewal=null;
    return json({connected:true,renewed:true});
  }
  if(!files.has(path))return json({},404);
  const file=resolve(wallet,files.get(path));
  res.writeHead(200,{'Content-Type':types[extname(file)]});
  res.end(readFileSync(file));
});
async function run(name,origin){
  const browser=await ({chromium,webkit}[name]).launch();
  const page=await browser.newPage({locale:'es-EC',viewport:{width:320,height:719}});
  const failures=[];
  page.on('pageerror',e=>failures.push(e.message));
  page.setDefaultTimeout(16000);
  const main=page.locator('main .intro');
  const offline=page.getByRole('heading',{name:'Sin conexión',exact:true});
  const open=()=>page.goto(origin+'/app',{waitUntil:'domcontentloaded'});
  const done=()=>page.locator('main:not([aria-busy]) .intro').waitFor();
  async function capture(scene){
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),scene);
    if(process.env.LUMINA_UI_EVIDENCE){
      mkdirSync(process.env.LUMINA_UI_EVIDENCE,{recursive:true});
      await page.screenshot({path:resolve(process.env.LUMINA_UI_EVIDENCE,name+'-'+scene+'.png')});
    }
  }
  try{
    configure({mode:'once',renewal:{until,other:false}});
    await open();await done();
    assert.equal(state.reads,2);
    await page.locator('.access-notice [data-action=pair]').waitFor();
    await capture('only-device');
    state.renewal.other=true;
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.locator('.access-notice [data-action=renew]').click();
    await page.locator('#connect input').fill('2345 6789 ABCE');
    await capture('renew');
    state.postFail=true;
    await page.locator('#connect button').click();
    await page.getByText('Comprueba tu acceso').waitFor();
    await page.waitForTimeout(750);
    assert.equal(state.writes,1,'una renovación solo se envía una vez');
    state.postFail=false;
    await page.locator('#connect button').click();
    await page.locator('.device').waitFor();
    assert.equal(state.writes,2);
    assert.equal(await page.locator('.access-notice').count(),0);
    console.log(name,'aviso de acceso único, renovación explícita y envío único');
    for(const mode of ['limit','denied']){
      configure({mode});await open();
      await page.locator('.empty[role=alert]').waitFor();
      await page.waitForTimeout(720);
      assert.equal(state.reads,1,mode);
      state.mode='ok';
      await page.getByRole('button',{name:'Volver a intentar'}).click();await done();
    }
    configure({mode:'timeout'});
    await open();
    await page.locator('#wallet-delay').waitFor();
    await capture('slow-response');
    await done();
    assert.equal(state.reads,2,'se recupera de una conexión colgada');
    configure({mode:'down'});await open();
    await page.locator('.empty[role=alert]').waitFor();
    assert.equal(state.reads,2);
    state.mode='ok';
    await done();
    assert.equal(state.reads,3,'regresa tras un corte sin evento online');
    configure({mode:'once'});
    const failure=page.waitForResponse(r=>r.url()===origin+'/api/pocket'&&r.status()===503);
    await open();await failure;
    await page.evaluate(()=>{location.hash='install';});
    await page.locator('#install-steps').waitFor({state:'attached'});
    await page.waitForTimeout(600);
    assert.equal(state.reads,1,'se cancela el reintento de una vista abandonada');
    console.log(name,'consultas lentas y fallidas, cancelación y errores sin reenvío');
    configure({script:'fail'});
    await open();
    await page.locator('#wallet-delay').waitFor();
    state.script='ok';
    await page.locator('#wallet-delay button').click();
    await main.waitFor();
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.context().addCookies([{name:'visit',value:'dummy',url:origin}]);
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
      try{localStorage.setItem('lumina.appearance','dark');localStorage.setItem('lumina.finish','solid');}catch{}
    });
    for(const nav of ['unavailable','timeout']){
      configure({nav});
      const started=Date.now();
      await open();await offline.waitFor();
      assert.ok(Date.now()-started<14500,'la navegación no queda en blanco');
      assert.equal(await page.evaluate(()=>navigator.onLine),false);
      assert.equal(await page.locator('html').getAttribute('data-material'),'solid');
      assert.equal(await page.locator('html').getAttribute('data-appearance'),'dark');
      await capture('offline-'+nav);
      state.nav='ok';
      await done();
      assert.equal(new URL(page.url()).pathname,'/app');
      assert.equal(state.reads,1);
      assert.ok(state.lookups>=1&&state.lookups<=3);
      assert.ok(state.opens>=2);
      assert.equal(state.privateLookups,0);
    }
    configure();
    await page.goto(origin+'/join/ejemplo?recovery=test');
    await offline.waitFor();
    const tries=state.joins;
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(2600);
    assert.equal(state.joins,tries,'no se sigue un enlace de registro automáticamente');
    assert.equal(state.reads+state.opens+state.lookups,0);
    const cached=await page.evaluate(async()=>{const names=await caches.keys(),paths=[];
      for(const n of names)for(const req of await (await caches.open(n)).keys())paths.push(new URL(req.url).pathname);
      return paths.sort();
    });
    assert.deepEqual(cached,['/app/icon-192.png','/app/offline','/app/offline.css','/app/offline.js']);
    // If the OS evicts the offline screen, never replace an HTTP status
    // with an empty success or repeat the user's navigation.
    await page.evaluate(async()=>{
      for(const name of await caches.keys())await (await caches.open(name)).delete('/app/offline');
    });
    configure({nav:'unavailable'});
    assert.equal((await open()).status(),503);
    assert.equal(state.opens,1);
    assert.equal(state.reads+state.lookups,0);
    configure();await open();await done();
    assert.equal(state.opens,1);
    assert.equal(state.reads,1);
    assert.deepEqual(failures,[]);
    console.log(name,'navegación acotada, recuperación automática, registro manual y cuatro archivos públicos');
  }finally{await browser.close();}
}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{await run(process.env.LUMINA_UI_ENGINE||'chromium','http://127.0.0.1:'+server.address().port);}
  finally{server.closeAllConnections();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

// An isolated portal, a simulated media stream and the real, authenticated decoder.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {owner,portal} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
const cleanup=[],errors=[],t={after:f=>cleanup.push(f)};
try{
  const native=await fakeLoyalty(t,fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url)));
  const w=await portal(t,native.origin,{platformToken:native.platformToken});
  const {client}=await owner(w,'Pan del Parque',636);
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
  const [name,value]=client.cookie.split('=');
  await ctx.addCookies([{name,value,url:w.origin}]);
  const page=await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  let loads=0;
  await page.route('**/loyalty-assets/jsqr.js',route=>++loads===1?route.abort('failed'):route.continue());
  assert.equal((await page.goto(w.origin+'/wallet')).status(),200);
  await page.waitForFunction(()=>typeof window.startComebackScanner==='function');
  assert.equal(loads,0);
  await page.evaluate(()=>{
    const mount=document.createElement('div');
    mount.id='reader-test';
    const start=document.createElement('button');
    start.textContent='Abrir lector de prueba';
    start.onclick=()=>window.startComebackScanner(mount,()=>{throw Error('El cuadro blanco no contiene un QR.');},{
      trigger:start,manual:()=>{start.dataset.manual='yes';}
    });
    document.body.append(start,mount);
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=128;
    const paint=canvas.getContext('2d');
    paint.fillStyle='white';
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async options=>{
      if(options.audio!==false)throw Error('No se necesita audio.');
      const feed=canvas.captureStream(5);
      paint.fillRect(0,0,128,128);
      window.cameraTrack=feed.getVideoTracks()[0];
      return feed;
    }}});
  });
  const start=page.getByRole('button',{name:'Abrir lector de prueba'}),mount=page.locator('#reader-test');
  await start.click();
  await mount.getByRole('alert').waitFor();
  assert.match(await mount.innerText(),/No se pudo cargar el lector QR/);
  assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended');
  await mount.getByRole('button',{name:'Buscar por cédula'}).click();
  assert.equal(await start.getAttribute('data-manual'),'yes');
  for(let i=0;i<2;i++){
    await start.click();
    await mount.getByText(/Centra el QR/).waitFor();
    assert.equal(loads,2);
    assert.equal(await page.evaluate(()=>typeof window.jsQR),'function');
    assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'live');
    await mount.getByRole('button',{name:'Cerrar cámara'}).click();
    assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended');
    assert.equal(await start.getAttribute('aria-expanded'),'false');
  }
  assert.equal((await page.goto(w.origin+'/wallet?section=sales')).status(),200);
  const scan=page.locator('#scanWallet');
  await scan.waitFor();
  assert.equal(await scan.getAttribute('aria-label'),'Escanear QR con cámara');
  // The scan button must be fully tappable before a customer is chosen,
  // even with the trial notice and mobile navigation both visible.
  for(const [width,height,font] of [[320,540,1.25],[320,540,1],[320,568,1.25],[320,568,1],[320,590,1],[320,610,1],[320,660,1],[320,640,1.25],[320,700,1.25],[320,800,1.25],[320,844,1.25],[360,740,1.25],[375,667,1],[375,812,1.25],[390,780,1],[390,800,1.25],[390,844,1],[414,896,1]]){
    await page.setViewportSize({width,height});
    const visible=await scan.evaluate(async(button,scale)=>{
      const root=document.documentElement;
      if(scale===1)root.style.removeProperty('font-size');else root.style.setProperty('font-size',scale*100+'%','important');
      scrollTo({top:0,behavior:'instant'});
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const rect=button.getBoundingClientRect(),dock=document.querySelector('.mobile-shortcuts:has(a)');
      const foot=dock?.getBoundingClientRect();
      const gap=(foot?.height?foot.top:innerHeight)-rect.bottom;
      const touch=[.14,.5,.86].every(v=>button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height*v)));
      const method=document.querySelector('#kind'),box=method.getBoundingClientRect();
      const access=(foot?.height?foot.top:innerHeight)-box.bottom;
      const pick=[.14,.5,.86].every(v=>method.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height*v)));
      const mark=button.parentElement.querySelector('.scan-mark').getBoundingClientRect();
      const icon=button.contains(document.elementFromPoint(mark.x+mark.width/2,mark.y+mark.height/2));
      return {gap,touch,height:rect.height,overflow:root.scrollWidth-innerWidth,access,pick,icon,pickerHeight:box.height};
    },font);
    assert.ok(visible.gap>=6&&visible.touch&&visible.height>=44&&visible.overflow<=1,
      JSON.stringify({width,height,font,visible}));
    assert.ok(visible.icon&&visible.access>=6&&visible.pick&&visible.pickerHeight>=44,
      JSON.stringify({width,height,font,visible}));
    assert.equal(await page.locator('.counter-steps li').count(),3);
    assert.ok(await page.locator('#lookup').isVisible());
    assert.ok(await page.getByRole('heading',{name:'Caja',exact:true}).count());
  }
  await page.setViewportSize({width:320,height:590});
  await scan.focus();await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'kind');
  for(const [kind,title] of [['cardCode','Código de la tarjeta'],['name','Nombre del cliente'],['document','Cédula del cliente']]){
    await page.locator('#kind').selectOption(kind);
    assert.equal(await page.locator('label[for=value]').innerText(),title);
    assert.ok(await page.locator('#kind').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  assert.equal(loads,2);
  assert.ok(await page.locator('#value').isEnabled());
  assert.equal(await page.evaluate(()=>typeof window.jsQR),'undefined');
  await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=128;
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async options=>{
      if(options.audio!==false)throw Error('No se necesita audio.');
      const feed=canvas.captureStream(5);
      const paint=canvas.getContext('2d');paint.fillStyle='white';paint.fillRect(0,0,128,128);
      window.cameraTrack=feed.getVideoTracks()[0];
      return feed;
    }}});
  });
  for(const height of [665,540]){
    await page.setViewportSize({width:320,height});
    await page.evaluate(()=>new Promise(resolve=>{
      scrollTo({top:0,behavior:'instant'});
      requestAnimationFrame(()=>requestAnimationFrame(resolve));
    }));
    const button=await scan.boundingBox();
    assert.ok(button&&button.y>=0&&button.y+button.height<=height);
    await page.touchscreen.tap(button.x+button.width/2,button.y+button.height*(height===540 ? .86 : .14));
    await page.locator('#scannerMount').getByText(/Centra el QR/).waitFor();
    assert.equal(loads,3);
    assert.equal(await page.evaluate(()=>typeof window.jsQR),'function');
    await page.waitForFunction(()=>{
      const close=document.querySelector('#scannerMount .scan-close');
      const rect=close.getBoundingClientRect();
      const top=document.querySelector('.counter-camera-frame').getBoundingClientRect().top;
      return document.activeElement===close&&top>=0&&rect.bottom<=innerHeight&&
        close.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
    });
    if(height===665){
      await page.setViewportSize({width:667,height:340});
      await page.waitForFunction(()=>{
        const close=document.querySelector('.scan-close'),box=close.getBoundingClientRect();
        const camera=document.querySelector('#scannerMount video').getBoundingClientRect();
        return camera.top>57&&camera.right<box.left&&close.contains(document.elementFromPoint(box.x+20,box.y+20));
      });
    }
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>window.cameraTrack.readyState),'ended');
    assert.equal(await scan.evaluate(b=>b===document.activeElement),true);
    assert.equal(await scan.getAttribute('aria-expanded'),'false');
  }
  assert.deepEqual(errors,[]);
  console.log('WALLET_SCANNER=PASS');
}finally{
  await browser.close();
  for(const fn of cleanup.reverse())await fn();
}

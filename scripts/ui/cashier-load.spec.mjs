import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {colleague,documentFor,teamRevision} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

await workspaceBrowser(async ({world,wallet,business,actor,page,visit,theme,resize,fit})=>{
  const member=await colleague(world,business.client,{
    name:'Caja de prueba',document:documentFor('cashier-load'),
  });
  const tenant=world.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',business.id).loyalty_tenant;
  const branch=wallet.branches.get(tenant)[0].id;
  const grant=await business.client.post('/team/'+member.id+'/cashier/save',{
    revision:teamRevision(world,member.id),branch,purchases:'yes',rewards:'yes',
  });
  assert.equal(grant.status,303);
  await actor(member.session);
  const files=[],requests=[];
  page.on('request',r=>{
    const path=new URL(r.url()).pathname;
    if(/^\/(?:cashier|loyalty)-assets\/.+\.js$/.test(path))files.push(path);
    if(path.startsWith('/api/staff/'))requests.push([r.method(),path]);
  });
  await resize(320,660);
  await visit('/cashier');
  await theme('dark','tinted');
  await page.locator('#lookup').waitFor();
  await page.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('/api/staff/access')));
  assert.deepEqual(files.sort(),['/cashier-assets/app.js','/cashier-assets/experience.js','/cashier-assets/scanner.js']);
  assert.deepEqual(requests,[['GET','/api/staff/dashboard'],['GET','/api/staff/access']]);
  assert.equal(await page.evaluate(()=>typeof window.jsQR),'undefined');
  assert.equal(await page.locator('[data-tab]:not([data-tab=sales])').count(),0);
  assert.ok(await page.locator('#value').isEnabled());
  assert.equal(await page.locator('.cash-operations strong').innerText(),wallet.branches.get(tenant)[0].name);
  assert.match(await page.locator('.cash-operations').innerText(),/Registrar compras · Canjear premios/);
  assert.equal(await page.locator('#workspaceSearch,#workspaceMenu,.workspace-sidebar').count(),0);
  await fit();
  await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=96;
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async constraints=>{
      if(constraints.audio!==false)throw Error('Se solicitó audio');
      const stream=canvas.captureStream(5);
      const paint=canvas.getContext('2d');paint.fillStyle='white';paint.fillRect(0,0,96,96);
      window.testTrack=stream.getVideoTracks()[0];
      return stream;
    }}});
  });
  const scan=page.locator('#scanWallet');
  const qr='**/cashier-assets/jsqr.js';
  await page.route(qr,route=>route.abort(),{times:1});
  await scan.click();
  await page.locator('#scannerMount [role=alert]').waitFor();
  assert.equal(await page.evaluate(()=>window.testTrack.readyState),'ended');
  await page.locator('#scannerMount').getByRole('button',{name:'Buscar por cédula'}).click();
  assert.ok(await page.locator('#value').isEnabled());
  await scan.click();
  await page.locator('#scannerMount').getByText(/Centra el QR/).waitFor();
  assert.equal(await page.evaluate(()=>typeof window.jsQR),'function');
  assert.equal(files.filter(path=>path==='/cashier-assets/jsqr.js').length,2);
  assert.ok(files.every(path=>path.startsWith('/cashier-assets/')));
  await page.locator('#scannerMount .scan-close').click();
  assert.equal(await page.evaluate(()=>window.testTrack.readyState),'ended');
  assert.equal(requests.filter(([method])=>method!=='GET').length,0);
  // A paused operation is still announced without the management tools.
  await page.route('**/api/staff/access',route=>route.fulfill({json:{canOperate:false}}),{times:1});
  await visit('/cashier');
  const paused=page.locator('.commercial-alert');
  await paused.waitFor();
  assert.match(await paused.innerText(),/operaciones están pausadas/);
  for(const control of ['#scanWallet','#value','#kind','#confirm button']){
    assert.ok(await page.locator(control).first().isDisabled(),control);
  }
  await fit();
});
console.log('RESULTADO=CAJA_LIGERA_OK');

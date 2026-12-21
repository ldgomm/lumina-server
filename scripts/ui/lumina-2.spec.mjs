import { mock } from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {createFileStore} from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/content/file-store.mjs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {agency,owner,portal,colleague,documentFor,teamRevision} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import {fakeLoyalty} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const cleanup=[],t={after:fn=>cleanup.push(fn)},output=process.env.LUMINA_UI_EVIDENCE;
const mockPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9sAAAAASUVORK5CYII=','base64');
let browser;
try {
  mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-05T15:00:00Z')});
  const native=await fakeLoyalty(t,fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/',import.meta.url)));
  const dir=await mkdtemp(resolve(tmpdir(),'lumina-studio-'));
  cleanup.push(()=>rm(dir,{recursive:true,force:true}));
  const world=await portal(t,native.origin,{platformToken:native.platformToken},{fileStore:createFileStore(resolve(dir,'uploads'))});
  const admin=await agency(world), business=await owner(world,'Café del Patio','studio-demo');
  const staff=await colleague(world,business.client,{name:'Caja de prueba',document:documentFor('caja-v2')});
  const scoped=path=>'/agency'+path+'?company='+business.id;
  const post=async(actor,path,values={})=>{
    const r=await actor.post(path,values);assert.equal(r.status,303,path+' '+r.status);return r.location;
  };
  await post(admin,scoped('/businesses/verify'));
  const tenant=world.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',business.id).loyalty_tenant;
  await post(business.client,'/team/'+staff.id+'/cashier/save',{revision:teamRevision(world,staff.id),branch:native.branches.get(tenant)[0].id,purchases:'yes',rewards:'yes'});
  const request=await post(business.client,'/requests',{type:'CONTENT',channel:'SOCIAL',service:'VIDEO',quantity:'1',title:'La preparación del espresso',brief:'Mostrar la preparación del café.',phone:'0991234567'});
  await post(admin,scoped(request+'/state'),{status:'APPROVED'});
  await post(admin,scoped(request+'/pieces'),{title:'Del grano a la taza'});
  const piece=world.db.get('SELECT id,revision FROM pieces WHERE request_id=?',request.split('/').at(-1));
  const version=()=>String(world.db.get('SELECT revision FROM pieces WHERE id=?',piece.id).revision);
  const upload=new FormData();
  for(const [key,value] of Object.entries({_csrf:admin.csrf,revision:version(),label:'Fotograma del espresso',asset:'',request_key:randomUUID()}))upload.append(key,value);
  upload.append('file',new Blob([mockPng],{type:'image/png'}),'fotograma.png');
  const uploaded=await fetch(world.origin+scoped(request+'/pieces/'+piece.id+'/upload'),{method:'POST',headers:{Cookie:admin.cookie,Origin:world.origin},body:upload,redirect:'manual'});
  assert.equal(uploaded.status,303);
  await post(admin,scoped(request+'/pieces/'+piece.id+'/edit'),{status:'REVIEW',revision:version()});
  browser=await chromium.launch({headless:true,...(process.env.LOYALTY_UI_CHROMIUM?{executablePath:process.env.LOYALTY_UI_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage']}:{})});
  if(output)await mkdir(output,{recursive:true});
  const errors=[];
  const contextFor=async(session,options={})=>{
    const context=await browser.newContext({reducedMotion:'reduce',...options});
    await context.route('**/*',route=>new URL(route.request().url()).origin===world.origin?route.continue():route.abort());
    if(session)await context.addCookies([{name:'lumina_session',value:session.cookie.split('=')[1],url:world.origin,httpOnly:true,sameSite:'Strict'}]);
    const page=await context.newPage();page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(e.message));
    return {context,page};
  };
  const go=async(page,path)=>{assert.equal((await page.goto(world.origin+path)).status(),200,path);};
  const showNotices=async page=>{
    const summary=page.locator('.journey-info:not([open]) > summary');
    if(await summary.count())await summary.click();
  };
  const fits=async page=>{
    const dimensions=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
    if(dimensions[0]>dimensions[1]+1){
      const elements=await page.locator('body *').evaluateAll(nodes=>nodes.filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>[e.tagName,e.getAttribute('class'),e.textContent.trim().slice(0,32),Math.round(e.getBoundingClientRect().right)]));
      const wide=await page.locator('body *').evaluateAll(nodes=>nodes.filter(e=>e.scrollWidth>e.clientWidth+2 && e.clientWidth>0).map(e=>[e.tagName,e.className,e.clientWidth,e.scrollWidth,e.textContent.trim().slice(0,32)]).slice(0,24));
      assert.fail(page.url()+' '+dimensions.join(' > ')+' '+JSON.stringify({elements,wide}));
    }
  };
  const snap=async(page,name,width)=>{
    if(output&&[390,1440].includes(width))await page.screenshot({path:resolve(output,name+'-'+width+'.png'),animations:'disabled'});
  };
  const widths=[320,390,768,1024,1440];
  const guest=await contextFor(null);
  for(const width of widths){
    await guest.page.setViewportSize({width,height:width<500?844:900});
    await go(guest.page,'/');
    const heroFile=await guest.page.locator('.hero-photo img').evaluate(async img=>{
      await img.decode();
      return new URL(img.currentSrc).pathname;
    });
    assert.equal(heroFile,width<=650?'/assets/portada-small.webp':'/assets/portada.webp');
    await fits(guest.page);await snap(guest.page,'inicio',width);
    const question=guest.page.locator('#questions details').first();
    await question.locator('summary').click();assert.ok(await question.evaluate(el=>el.open));
    await guest.page.getByRole('button',{name:'Simular una visita'}).click();
    assert.match(await guest.page.locator('[data-visit-status]').textContent(),/Premio disponible/);
    await guest.page.locator('.hero a[href="/register"]').click();
    assert.equal(new URL(guest.page.url()).pathname,'/register');
    await go(guest.page,'/login');await fits(guest.page);
  }
  // Release each browser context after its last assertion. The owner and
  // the agency still overlap while reviewing and responding to corrections.
  await guest.context.close();
  const {page,context}=await contextFor(business.client);
  let metricsAvailable=true;
  await context.route('**/wallet-api/api/staff/customer-activity*',route=>metricsAvailable?
    route.fulfill({json:{summary:{periodPurchases:0,periodSpentMinor:0,periodBuyers:0,periodClaimedRewards:0,registeredCustomers:0,nearCustomers:0,readyCustomers:0,inactiveCustomers:0,newCustomers:0},customers:[],from:'2026-11-01',through:'2026-11-20',timezone:'America/Guayaquil'}}):
    route.fulfill({status:503,json:{message:'Actividad temporalmente no disponible'}}));
  await context.route('**/api/public/*/qr*',route=>route.fulfill({contentType:'image/png',body:mockPng}));
  for(const width of widths){
    await page.setViewportSize({width,height:width<500?844:900});
    for(const [path,name] of [['/home','negocio'],['/content','contenido'],['/services','servicios'],['/services/web','web'],['/services/maps','maps'],['/services/brand','marca'],['/wallet','wallet']]){
      await go(page,path);
      if(path==='/wallet'){await page.locator('.wallet-desk').waitFor();await page.locator('.overview-metrics').waitFor();}
      await fits(page);if(['negocio','contenido','wallet'].includes(name))await snap(page,name,width);
      if(path==='/home' || path==='/content') {
        await showNotices(page);
        const notice=page.getByRole('complementary',{name:'Precio de videos'});
        const details=notice.locator('#courtesy-description'),toggle=notice.getByRole('button');
        const action=notice.getByRole('link',{name:'Solicitar videos'});
        const expanded=await notice.boundingBox();
        await toggle.click();
        await details.waitFor({state:'hidden'});
        await notice.locator('button[aria-expanded="false"]:not([aria-disabled])').waitFor();
        assert.equal(await notice.getByRole('heading').count(),0);
        assert.match(await notice.innerText(),/Videos a \$10/);
        const strip=await notice.boundingBox(),button=await toggle.boundingBox(),link=await action.boundingBox();
        assert.ok(strip.height<=60 && strip.height<=expanded.height*0.65, 'Aviso compacto en '+path+' a '+width+' px');
        assert.ok(Math.abs(button.y-link.y)<2 && button.x+button.width<=link.x, 'Controles en una sola fila');
        assert.ok(button.height>=44 && link.height>=44);
        await fits(page);
        await page.reload();
        await showNotices(page);
        assert.equal(await details.isVisible(),false);
        await toggle.focus();
        await page.keyboard.press('Enter');
        await notice.locator('button[aria-expanded="true"]:not([aria-disabled])').waitFor();
        assert.equal(await details.isVisible(),true);
        assert.equal(await toggle.evaluate(el=>el===document.activeElement),true);
      }
    }
  }
  const agencySession=await contextFor(admin);
  await go(agencySession.page,'/services/maps');
  assert.equal(await agencySession.page.locator('.task-action').getAttribute('href'),'/businesses');
  await go(agencySession.page,'/dashboard');await fits(agencySession.page);
  await go(agencySession.page,request+'?company='+business.id);
  assert.equal(await agencySession.page.getByRole('button',{name:'Aprobar entrega'}).count(),0);
  await go(page,'/content?view=reviews');
  assert.equal(await page.locator('.piece-media img').count(),0);
  await page.locator('[data-piece-preview] summary').click();
  await page.locator('.piece-media img').evaluate(image=>image.decode());
  assert.equal(await page.locator('.piece-media img').getAttribute('alt'),'Fotograma del espresso');
  await page.locator('.rs-go').click();
  const studio=page.getByRole('dialog',{name:'Fotograma del espresso'});
  await studio.waitFor();
  await studio.locator('.rs-stage img').evaluate(image=>image.decode());
  assert.equal(await studio.locator('.rs-compare').isVisible(),false);
  await studio.getByRole('button',{name:'Ampliar imagen'}).click();
  assert.equal(await studio.locator('.rs-stage').getAttribute('data-zoom'),'1.5');
  await studio.getByRole('button',{name:'Comentar versión'}).click();
  const draft=studio.locator('textarea[name="comment"]');
  await draft.fill('Probar otro encuadre');
  assert.equal(await studio.locator('input[name="seconds"]').inputValue(),'');
  await page.keyboard.press('Escape');
  await page.locator('#piece-'+piece.id+' [data-rs-open]:focus').waitFor();
  assert.equal(await page.locator('#piece-'+piece.id+' textarea[name="comment"]').inputValue(),'Probar otro encuadre');
  assert.equal(await page.locator('.rs-stage img').count(),0);
  await page.locator('#piece-'+piece.id+' textarea[name="comment"]').fill('');
  // Request a change and verify it with a real upload and the unmodified production form.
  const photo=world.db.get('SELECT id,asset_id FROM content_files WHERE piece_id=?',piece.id);
  const piecePath=request+'/pieces/'+piece.id;
  await post(business.client,piecePath+'/comment',{request_key:randomUUID(),file:photo.id,correction:'yes',comment:'Ajustar la iluminación del café.'});
  const editor=agencySession.page;
  await editor.setViewportSize({width:390,height:844});
  await go(editor,'/agency/content?view=corrections&q=iluminacion');
  await fits(editor);
  await editor.locator('.rc-row').click();
  await editor.locator('.rc-primary').waitFor();
  await editor.goBack();
  await editor.locator('.rc-row').waitFor();
  await editor.goForward();
  await editor.locator('.rc-primary').click();
  await editor.getByRole('button',{name:'Subir versión',exact:true}).click();
  const replacement=editor.locator('[data-file-upload]');
  assert.equal(await replacement.locator('[name=asset]').inputValue(),photo.asset_id);
  await replacement.locator('input[type=file]').setInputFiles({name:'nueva.png',mimeType:'image/png',buffer:mockPng});
  await replacement.getByRole('button',{name:'Subir archivo'}).click();
  const choice=editor.locator('.rs-resolver .correction-form');
  await choice.waitFor();
  assert.equal(await editor.locator('.rs-stage img').count(),2);
  const next=world.db.get('SELECT id FROM content_files WHERE asset_id=? AND version=2',photo.asset_id);
  assert.equal(await choice.locator('select').inputValue(),next.id);
  assert.equal(world.db.get('SELECT resolved_file FROM piece_corrections').resolved_file,null);
  await choice.getByRole('button',{name:'Marcar como resuelta'}).click();
  await editor.locator('.rs-studio[open] .rs-done').waitFor();
  assert.equal(world.db.get('SELECT resolved_file FROM piece_corrections').resolved_file,next.id);
  assert.equal(world.db.get('SELECT status FROM pieces WHERE id=?',piece.id).status,'REVIEW');
  await editor.locator('.rs-inbox').click();
  await editor.locator('.rc-inspector [data-state=done]').waitFor();
  assert.equal(await editor.locator('.rc-controls input[type=search]').inputValue(),'iluminacion');
  assert.equal(new URL(editor.url()).searchParams.has('company'),false);
  await fits(editor);
  await agencySession.context.close();
  await go(page,'/home');await page.locator('.task-action').click();
  assert.equal(new URL(page.url()).hash,'#piece-'+piece.id);
  await go(page,'/content');await page.locator('.task-action').click();
  await page.getByRole('button',{name:'Aprobar entrega',exact:true}).click();
  await page.waitForLoadState('networkidle');
  assert.equal(world.db.get('SELECT status FROM pieces WHERE id=?',piece.id).status,'APPROVED');
  await go(page,'/content');assert.doesNotMatch(await page.locator('.task-panel').innerText(),/en revisión/);
  await go(page,'/wallet');await page.getByRole('button',{name:/Compartir mi QR/}).click();
  await page.locator('#joinAddress').waitFor();
  assert.equal(await page.locator('.join-station [target="_blank"]').count(),0);
  assert.match(await page.locator('.join-sign').innerText(),/Guardar en Lúmina Wallet/);
  const [poster]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Descargar cartel'}).click()]);
  assert.match(poster.suggestedFilename(),/^Lumina-Wallet-[a-z0-9-]+\.png$/);
  const file=await (await import('node:fs/promises')).readFile(await poster.path());
  assert.equal(file.readUInt32BE(16),1200);assert.equal(file.readUInt32BE(20),1560);
  await poster.delete();
  const join=new URL(await page.locator('#joinAddress').inputValue());assert.equal(join.origin,native.origin);
  assert.equal(join.pathname,'/join/'+native.businesses.get(tenant).slug);assert.equal(join.search,'');
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});});
  await page.getByRole('button',{name:'Copiar enlace'}).click();assert.equal(await page.locator('#joinAddress').evaluate(i=>i.value.slice(i.selectionStart,i.selectionEnd)),join.href);
  await page.evaluate(()=>{window.print=()=>{window.printDialogRequested=true;};});
  await page.getByRole('button',{name:'Imprimir QR'}).click();assert.ok(await page.evaluate(()=>window.printDialogRequested));
  await page.emulateMedia({media:'print'});assert.ok(await page.locator('.join-sign').isVisible());assert.equal(await page.locator('.join-controls').isVisible(),false);await page.emulateMedia({media:'screen'});
  metricsAvailable=false;await go(page,'/wallet');await page.locator('#retryOverview').waitFor();
  await page.locator('[data-wallet-task="sales"]').click();await page.locator('#lookup').waitFor();
  await context.close();
  const cashier=await contextFor(staff.session);
  await cashier.page.setViewportSize({width:390,height:844});await go(cashier.page,'/wallet');
  assert.equal(new URL(cashier.page.url()).pathname,'/cashier');await cashier.page.locator('#lookup').waitFor();await fits(cashier.page);
  await cashier.page.locator('#kind').selectOption('document');await cashier.page.locator('#value').fill('1700000001');await cashier.page.locator('#lookup button[type=submit],#lookup button:not([type])').first().click();
  const purchase=cashier.page.locator('#purchase');
  await purchase.locator('[name=receipt]').fill('VENTA-DE-PRUEBA');await purchase.locator('[name=amount]').fill('3.50');await purchase.locator('button[type=submit],button:not([type])').first().click();
  await cashier.page.locator('#finishSimplePurchase button').click();await cashier.page.locator('.counter-receipt').waitFor();
  assert.match(await cashier.page.locator('.counter-receipt').innerText(),/Compra registrada/);
  assert.equal(native.calls.filter(c=>c.path==='/api/staff/purchases').length,1);
  await cashier.context.close();
  const off=await contextFor(business.client,{javaScriptEnabled:false});
  await off.page.setViewportSize({width:320,height:750});
  await go(off.page,'/content?view=corrections&filter=done');
  await off.page.locator('.rc-row').click();
  await off.page.locator('.rc-primary').click();
  await off.page.locator('li[data-rs-comment=done]').waitFor();
  await off.page.locator('.rs-queue-link').click();
  await off.page.locator('.rc-inspector [data-state=done]').waitFor();
  await off.page.waitForLoadState('load');
  assert.equal(new URL(off.page.url()).searchParams.get('filter'),'done');
  await fits(off.page);
  for(const path of ['/','/home','/content','/services/brand']){await go(off.page,path);await fits(off.page);}
  await go(off.page,'/home');
  await showNotices(off.page);
  const gift=off.page.getByRole('complementary',{name:'Precio de videos'});
  // The native form redirects back to the same URL. Wait for the new document
  // before looking for its collapsed details, even on a slow connection.
  const [saved]=await Promise.all([
    off.page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===world.origin+'/courtesy/display'),
    off.page.waitForEvent('load'),
    gift.getByRole('button',{name:/Minimizar/}).click()
  ]);
  assert.equal(saved.status(),303);
  assert.equal(off.page.url(),world.origin+'/home');
  assert.equal(await off.page.locator('.courtesy-notice').getAttribute('data-compact'),'true');
  await showNotices(off.page);
  await gift.getByRole('button',{name:/Videos a \$10/}).waitFor();
  await go(off.page,'/content');
  await showNotices(off.page);
  assert.equal(await gift.getByRole('heading').count(),0);
  await Promise.all([
    off.page.waitForURL(url=>url.pathname==='/plans'&&url.searchParams.get('kind')==='once'),
    gift.getByRole('link',{name:'Solicitar videos'}).click()
  ]);
  assert.equal(new URL(off.page.url()).pathname,'/plans');
  assert.equal(new URL(off.page.url()).searchParams.get('kind'),'once');
  assert.ok(await off.page.locator('#prices [data-plan="SOCIAL"]').isVisible());
  assert.deepEqual(errors,[]);
  console.log('RESULTADO=LUMINA_2_BROWSER_PASS');
} finally {
  if(browser)await browser.close();
  for(const close of cleanup.reverse())await close();
}

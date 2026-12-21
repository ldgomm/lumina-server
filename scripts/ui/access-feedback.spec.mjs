import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,world,actor,browser,business,visit,resize,theme,fit})=>{
  const posts=[],photos=[];
  page.on('request',r=>{if(new URL(r.url()).pathname==='/assets/studio-small.webp')photos.push(r.url());});
  page.on('request',request=>{if(request.method()!=='GET')posts.push(new URL(request.url()).pathname);});
  const form=page.locator('form.access-form');
  const company=form.locator('[name=company]'),doc=form.locator('[name=document]');
  const meter=input=>input.locator('xpath=following-sibling::small[1]');
  const y=async element=>Math.round(await element.evaluate(element=>element.getBoundingClientRect().top+scrollY));
  await actor(null);
  for(const width of [320,390,1024]){
    await resize(width,720);
    if(width===1024){
      // The preceding mobile document is still open when the viewport grows.
      await page.waitForFunction(()=>document.querySelector('.access-photo img')?.naturalWidth>0);
      assert.equal(photos.length,1);
    }
    await visit('/register?service=AI');
    await theme(width===320?'dark':'light',width===390?'solid':'tinted');
    assert.ok(await page.evaluate(()=>{
      const scripts=Array.from(document.scripts).filter(el=>el.src);
      return new URL(scripts[0].src).pathname==='/assets/appearance.js';
    }));
    if(width<=760)assert.deepEqual(photos,[],'Sin foto decorativa en una pantalla pequeña');
    else {
      await page.waitForFunction(()=>document.querySelector('.access-photo img')?.naturalWidth>0);
      assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource')
        .filter(r=>new URL(r.name).pathname==='/assets/studio-small.webp').length),1);
    }
    const offer=await form.locator('.access-help').innerText();
    assert.match(offer,/WhatsApp.*Sin cobro por ahora.*Primer mes gratis/s);
    const hint=form.locator('#password-hint'),password=form.locator('[name=password]');
    assert.ok(await y(hint)>=await y(password)+(await password.boundingBox()).height+4);
    assert.match(await page.locator('.access-story').textContent(),/activas las respuestas por primera vez/);
    const start=await y(company),next=await y(doc);
    assert.ok(start<520,'Llega al primer campo sin desplazar la página');
    assert.ok(await meter(company).isHidden());
    if(width===1024){
      assert.ok(Math.abs(await y(form.locator('[name=name]'))-next)<=1);
      assert.ok(Math.abs(await y(form.locator('[name=category]'))-start)<=1);
    }
    await company.focus();
    assert.ok(await meter(company).isVisible());
    assert.equal(await y(company),start);
    await company.fill('Cafetería');
    assert.equal(await meter(company).locator('span').first().textContent(),'9');
    assert.equal(await y(doc),next);
    assert.equal(await form.getByRole('textbox',{name:'Nombre del negocio',exact:true}).count(),1);
    await doc.fill('12345');
    assert.ok(await meter(company).isHidden());
    assert.ok(await meter(doc).isVisible());
    await doc.blur();
    assert.ok(await meter(doc).isHidden());
    assert.equal(await doc.getAttribute('aria-invalid'),'true');
    assert.match(await form.locator('.identity-feedback[data-error]').last().innerText(),/10 dígitos/);
    await company.fill('C'.repeat(91));
    await company.blur();
    assert.ok(await meter(company).isVisible());
    assert.equal(await company.evaluate(input=>{
      input.focus();input.setSelectionRange(91,91);
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain','A'.repeat(10));
      return input.dispatchEvent(new ClipboardEvent('paste',{clipboardData,cancelable:true,bubbles:true}));
    }),false);
    assert.equal(await company.inputValue(),'C'.repeat(91));
    const note=meter(company).locator('[role=alert]');
    assert.ok(await note.isVisible());
    assert.match(await note.innerText(),/por 1 carácter/);
    await fit();
    await company.fill('Nuevo');
    assert.equal(await note.count(),0);
  }
  await resize(320,650);
  await visit('/register?service=AI_WEB');
  const story=await page.locator('.access-story').textContent();
  assert.match(story,/misma ficha aprobada/);
  assert.doesNotMatch(story,/gratis|wallet/i);
  await visit('/login?service=AI_WEB');
  await page.evaluate(()=>document.documentElement.style.fontSize='125%');
  await page.emulateMedia({forcedColors:'active'});
  await fit();
  assert.match(await form.locator('.access-help').innerText(),/WhatsApp.*chat web.*Sin cobro por ahora/s);
  const help=page.locator('.access-help details');
  const question=help.locator('summary');
  assert.ok((await question.boundingBox()).height>=44);
  await question.focus();
  await page.keyboard.press('Enter');
  assert.equal(await help.locator('li:visible').count(),3);
  assert.match(await help.innerText(),/10 dígitos.*13 dígitos.*correo.*Activar mi acceso/s);
  await fit();
  await question.click();
  assert.ok(!await help.evaluate(e=>e.open));
  await doc.fill('1791234567001');
  assert.equal(await meter(doc).evaluate(el=>el.classList.contains('near-limit')),false);
  await doc.blur();
  assert.ok(await meter(doc).isHidden());
  await page.emulateMedia({forcedColors:'none'});
  await actor(business.client);
  await visit('/bookings?tab=settings');
  const input=page.locator('#booking-settings [name=name]');
  const start=await y(input);
  await input.focus();
  assert.ok(await meter(input).isVisible());
  assert.equal(await y(input),start);
  await fit();
  const basic=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:650}});
  try{
    const p=await basic.newPage();
    assert.equal((await p.goto(world.origin+'/register?service=AI')).status(),200);
    assert.equal(await p.locator('form[action="/register"] input[name=company]').getAttribute('maxlength'),'100');
    assert.ok(await p.getByRole('button',{name:'Crear mi cuenta'}).isVisible());
    assert.equal((await p.goto(world.origin+'/login')).status(),200);
    await p.locator('.access-help summary').click();
    assert.equal(await p.locator('.access-help li:visible').count(),3);
  }finally{await basic.close();}
  assert.deepEqual(posts,[]);
  console.log('RESULTADO=ACCESO_Y_LIMITES');
});

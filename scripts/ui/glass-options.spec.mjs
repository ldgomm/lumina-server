import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async ({browser,page,actor,visit,resize,fit,theme,world,business})=>{
  await actor(null);
  await resize(320,640);
  await visit('/register');
  const cat=page.locator('select[name=category]'),panel=page.locator('dialog.gp-panel[open]');
  const search=panel.getByRole('combobox'),list=panel.getByRole('listbox');
  const exit=panel.getByRole('button',{name:'Cerrar sin cambiar'});
  await cat.evaluate(el=>{
    el.dataset.changes='';
    for (const name of ['input','change']) el.addEventListener(name,()=>el.dataset.changes+=name+' ');
  });
  await cat.click();
  await list.waitFor();
  assert.equal(await panel.getByRole('heading').innerText(),'Tipo de negocio');
  assert.equal(await list.getByRole('option').count(),await cat.evaluate(el=>el.length));
  assert.equal(await list.evaluate(el=>el===document.activeElement),true);
  const top=(await search.boundingBox()).y;
  await search.fill('Nombre inexistente');
  assert.equal(await panel.getByRole('status').innerText(),'Sin coincidencias');
  assert.equal((await search.boundingBox()).y,top);
  await search.press('Enter');
  assert.ok(await panel.isVisible());
  await search.fill('BEBIDAS cafeteria');
  assert.equal(await list.getByRole('option').count(),1);
  assert.equal(await list.getByRole('option').innerText(),'Cafetería');
  await search.press('Escape');
  assert.equal(await cat.inputValue(),'');
  assert.equal(await cat.evaluate(el=>el===document.activeElement),true);
  assert.equal(await cat.evaluate(el=>el.validity.valueMissing),true);
  await cat.press('Alt+ArrowDown');
  await search.fill('cafe');
  await search.press('Enter');
  assert.equal(await cat.inputValue(),'CAFE');
  assert.equal(await cat.getAttribute('data-changes'),'input change ');
  await cat.press('Space');
  await list.getByRole('option',{selected:true}).click();
  assert.equal(await cat.getAttribute('data-changes'),'input change ');
  await resize(1100,700);
  await theme('dark','tinted');
  await cat.click();
  await search.waitFor();
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  await search.press('ArrowDown');
  await page.mouse.click(4,4);
  assert.equal(await cat.inputValue(),'CAFE');
  await cat.press('F4');
  await search.fill('belleza');
  await search.press('ArrowDown');
  await search.press('Enter');
  assert.notEqual(await cat.inputValue(),'CAFE');
  assert.equal(await cat.getAttribute('data-changes'),'input change input change ');
  await cat.evaluate(el=>{
    el.replaceChildren(...['Primera','Mismo valor','Desactivada','<img alt=ejemplo>','Última'].map(name=>new Option(name,'1')));
    el.options[2].disabled=true;
    el.size=1;
  });
  await cat.click();
  assert.equal(await list.getByRole('img').count(),0);
  await list.press('ArrowDown');
  await list.press('Enter');
  assert.equal(await cat.evaluate(el=>el.selectedIndex),1);
  await cat.click();
  await list.press('ArrowDown');
  await list.press('Enter');
  assert.equal(await cat.evaluate(el=>el.selectedIndex),3);
  await cat.click();
  await cat.evaluate(el=>el.options[4].disabled=true);
  await list.getByRole('option',{name:'Última'}).click();
  assert.equal(await cat.evaluate(el=>el.selectedIndex),3);
  await cat.click();
  await cat.evaluate(el=>el.disabled=true);
  await list.getByRole('option',{name:'Primera'}).click();
  assert.equal(await cat.evaluate(el=>el.selectedIndex),3);
  await cat.evaluate(el=>el.disabled=false);
  await cat.click();
  await exit.click();
  await fit();

  // Keep native controls when scripts are unavailable.
  const plain=await browser.newPage({javaScriptEnabled:false,viewport:{width:360,height:760}});
  await plain.goto(world.origin+'/register');
  await plain.locator('select[name=category]').selectOption('CAFE');
  assert.equal(await plain.locator('select[name=category]').inputValue(),'CAFE');
  await plain.close();

  // Exercise touch and the fallback for clients without customizable select popups.
  await actor(business.client);
  await page.addInitScript(()=>{
    const supports=CSS.supports.bind(CSS);
    CSS.supports=(...args)=>String(args[0]).includes('base-select')?false:supports(...args);
  });
  await resize(360,600);
  await visit('/bookings?tab=settings');
  const short=page.locator('select[name=mode]');
  await short.click();
  assert.equal(await list.getByRole('option').count(),4);
  assert.equal(await search.count(),0);
  const old=await short.inputValue();
  await list.press('End');
  await list.press('Escape');
  assert.equal(await short.inputValue(),old);
  const mobile=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:360,height:750}});
  await mobile.goto(world.origin+'/register');
  await mobile.locator('select[name=category]').tap();
  await mobile.locator('.gp-search').fill('cafe');
  await mobile.locator('.gp-item:visible').tap();
  assert.equal(await mobile.locator('select[name=category]').inputValue(),'CAFE');
  await mobile.close();

  // The first invitation and the directory share the business and grants.
  await visit('/team');
  await page.locator('.team-start a[href="/team/new"]').waitFor();
  assert.equal(await page.locator('.team-stats').count(),0);
  const {documentFor}=await import('../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs');
  const invite=await business.client.post('/team',{phone:'0999999999',name:'Valentina Suárez',
    document:documentFor('team-glass-person'),'WEB.VIEW':'yes'});
  assert.equal(invite.status,201);
  await visit('/team');
  await page.locator('select[name=state]').click();
  await list.getByRole('option',{name:'Por activar'}).click();
  await page.locator('.team-filters button[type=submit]').click();
  assert.equal(await page.locator('[data-team-view=PENDING][aria-current] strong').innerText(),'1');
  for(const [width,zoom] of [[320,100],[320,125],[390,125],[768,100],[1280,100]]){
    await resize(width,800);
    await page.evaluate(z=>document.documentElement.style.fontSize=z+'%',zoom);
    await fit();
    assert.ok(await page.locator('.team-stats a').evaluateAll(items=>items.length>=4&&
      items.every(a=>a.offsetHeight>=44&&a.scrollWidth<=a.clientWidth+1)));
    assert.ok(await page.locator('.team-people .table-wrap').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await page.locator('.team-manage').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  }
  await page.locator('[data-team-view=ACTIVE]').click();
  assert.ok(await page.getByText('No hay personas con estos filtros.').isVisible());
  await page.locator('[data-team-view=ALL]').click();
  assert.ok(await page.getByText('Valentina Suárez').isVisible());
});
console.log('RESULTADO=BUSCADOR_DE_OPCIONES');

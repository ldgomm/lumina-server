import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,visit,actor,business,agencyUser,resize,theme,fit,world,browser})=>{
  await actor(agencyUser);
  const writes=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(new URL(r.url()).pathname);});
  await visit('/businesses');
  const follow=page.locator('.directory-follow');
  const tabs=page.locator('.directory-overview');
  const actions=page.locator('.business-directory-actions a');
  for(const [width,size,mode] of [[320,125,'tinted'],[390,100,'glass'],[760,120,'solid'],[768,125,'tinted'],[1025,125,'glass'],[1380,100,'solid']]){
    await resize(width,792);
    await theme(mode==='glass'?'light':'dark',mode);
    await page.evaluate(s=>document.documentElement.style.setProperty('font-size',s+'%','important'),size);
    await page.waitForFunction(w=>document.querySelector('.directory-follow').open===(w>=1025),width);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await fit();
    assert.equal(await actions.count(),4);
    const defects=await page.locator('.directory-overview a,.business-directory-row a,.directory-follow>summary,.directory-follow a,.directory-filter button,.directory-options>summary').evaluateAll(list=>list.flatMap(node=>{
      const box=node.getBoundingClientRect();
      if(!box.width&&!box.height)return [];
      const clipped=node.scrollWidth>node.clientWidth+1||[...node.querySelectorAll('span,strong')].some(label=>{
        const r=label.getBoundingClientRect();
        return r.right>box.right+1||r.left<box.left-1||r.bottom>box.bottom+1;
      });
      return box.height<43.9||box.width<43.9||clipped?[[node.innerText,box.height,box.width,clipped]]:[];
    }));
    assert.deepEqual(defects,[],width+' '+JSON.stringify(defects));
    if(width===320||width===768)assert.equal(await tabs.locator('a').evaluateAll(list=>new Set(list.map(a=>a.offsetTop)).size),2);
  }
  await resize(320,690);
  const menu=follow.locator('summary');
  await menu.waitFor();
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await follow.locator('a:focus').getAttribute('href'),'/businesses/wallet-collections');
  await page.keyboard.press('Escape');
  assert.ok(await menu.evaluate(el=>document.activeElement===el&&!el.parentElement.open));
  await page.getByLabel('Buscar negocio o contacto').fill('cafe');
  await page.locator('.directory-options>summary').click();
  await page.locator('select[name=verification]').selectOption('VERIFIED');
  await page.locator('select[name=sort]').selectOption('NAME');
  await page.locator('.directory-filter button[type=submit]').click();
  await page.waitForURL(url=>url.hash==='#directory-matches');
  await page.locator('.business-directory-row').waitFor();
  assert.equal(await actions.nth(2).getAttribute('href'),'/admin/businesses/'+business.id+'/team');
  await tabs.getByText('Detenidos').click();
  await page.getByText('No hay coincidencias',{exact:true}).waitFor();
  const params=new URL(page.url()).searchParams;
  for(const [k,v] of Object.entries({q:'cafe',verification:'VERIFIED',sort:'NAME',state:'STOPPED',page:'0'}))assert.equal(params.get(k),v);
  await tabs.getByText('En operación').click();
  await page.locator('.business-directory-row').waitFor();
  assert.equal(await tabs.locator('[aria-current]').count(),1);
  assert.match(await tabs.locator('[aria-current]').innerText(),/En operación/);
  assert.deepEqual(writes,[]);
  const native=await browser.newContext({javaScriptEnabled:false,viewport:{width:320,height:690}});
  try{
    const [name,value]=agencyUser.cookie.split('=');
    await native.addCookies([{url:world.origin,name,value,httpOnly:true,sameSite:'Strict'}]);
    const p=await native.newPage();
    await p.goto(world.origin+'/businesses');
    await p.locator('.directory-follow>summary').click();
    assert.equal(await p.locator('.directory-follow a:visible').count(),4);
    await p.getByLabel('Buscar negocio o contacto').fill('cafe');
    await p.locator('.directory-filter button[type=submit]').click();
    await p.locator('.business-directory-row').waitFor();
    assert.equal(new URL(p.url()).searchParams.get('q'),'cafe');
  }finally{await native.close();}
});
console.log('RESULTADO=DIRECTORIO_MOVIL_OK');

import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,agencyUser,business,visit,fit,resize,theme})=>{
  const {client,id}=business;
  assert.equal((await client.post('/assistant/profile',{revision:'1',offering:'Café | $2',details:'Café del barrio.'})).status,303);
  assert.equal((await agencyUser.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  const writes=[];
  page.on('request',r=>{if(r.method()!=='GET')writes.push(new URL(r.url()).pathname);});
  const check=async (url,selectors)=>{
    await visit(url);
    if(url==='/assistant'){
      const guide=page.locator('.ai-guide');
      assert.match(await guide.innerText(),/Ficha aprobada/);
      assert.equal(await guide.locator('nav').isVisible(),false);
      await guide.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await guide.locator('nav a').count(),4);
      assert.equal(await guide.locator('nav a').first().getAttribute('href'),'#whatsapp-line');
    }
    for(const selector of selectors)await page.locator(selector).first().waitFor();
    for(const [w,scale,a,b] of [[320,125,'dark','tinted'],[390,100,'light','glass'],[768,100,'light','tinted'],[820,110,'dark','solid'],[1310,100,'light','tinted']]){
      await resize(w,780);
      await theme(a,b);
      await page.evaluate(s=>document.documentElement.style.setProperty('font-size',s+'%','important'),scale);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await fit();
      for(const selector of selectors){
        const issues=await page.locator(selector).evaluateAll(nodes=>nodes.flatMap(el=>{
          const rect=el.getBoundingClientRect();
          if(!rect.width&&!rect.height)return [];
          const clipped=el.scrollWidth>el.clientWidth+1||[...el.querySelectorAll('span,strong')].some(child=>{
            const r=child.getBoundingClientRect();
            return r.width>2&&(r.right>rect.right+1||child.scrollWidth>child.clientWidth+1);
          });
          return clipped||rect.width<43.9||rect.height<43.9?
            [[el.textContent.slice(0,36),rect.width,rect.height,clipped]]:[];
        }));
        assert.deepEqual(issues,[],url+' '+w+' '+selector+' '+JSON.stringify(issues));
      }
    }
  };
  await check('/services',['.sc-links a','.sc-buttons .sc-detail']);
  await check('/assistant',['.ai-guide summary','.ai-guide nav a','.ai-top [data-queue]','.ai-destinations a','.ai-book-types a','.ai-edit-link','.ai-sync a']);
  await check('/assistant?edit=1',['.ai-workspace>.ai-back']);
  await check('/wallet?section=design',['.studio-steps button']);
  await resize(320,720);
  await page.locator('[data-studio-step="2"]').click();
  assert.ok(await page.locator('#studioStep2').isVisible());
  assert.deepEqual(writes,[]);
});
console.log('RESULTADO=ACCIONES_TACTILES_OK');

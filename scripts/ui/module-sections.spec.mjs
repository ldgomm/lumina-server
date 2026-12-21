import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,resize,theme,fit,visit})=>{
  const tabs=page.locator('.module-tabs'),toggle=tabs.locator('.module-expand');
  await page.addInitScript(()=>{
    if(location.pathname!=='/content')return;
    addEventListener('DOMContentLoaded',()=>{
      const track=document.querySelector('.module-track');
      const active=track?.querySelector('[aria-current=page]');
      if(!active)return;
      const bounds=track.getBoundingClientRect(),selection=active.getBoundingClientRect();
      window.initialTabInView=selection.left>=bounds.left-1&&selection.right<=bounds.right+1;
    },{once:true});
  });
  const nav=tabs.locator('.module-track');
  const frame=async()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  async function whole({active=false,last=false,expanded=false}={}){
    await frame();
    await fit();
    const info=await nav.evaluate(track=>{
      const box=track.getBoundingClientRect();
      const rows=Array.from(track.children,el=>{
        const r=el.getBoundingClientRect();
        const visible=r.right>box.left+1&&r.left<box.right-1;
        return {
          name:el.innerText.trim(),here:el.getAttribute('aria-current')==='page',visible,
          full:visible&&r.left>=box.left-1&&r.right<=box.right+1&&r.height>=44&&el.scrollWidth<=el.clientWidth+1
        };
      });
      return rows;
    });
    const visible=info.filter(x=>x.visible);
    assert.ok(visible.length&&visible.every(x=>x.full),JSON.stringify(visible));
    if(active)assert.ok(visible.some(row=>row.here),page.viewportSize().width+' '+page.url()+' '+JSON.stringify(visible));
    if(last)assert.ok(info.at(-1).full);
    if(expanded)assert.equal(visible.length,info.length);
  }
  for(const path of ['/content?view=corrections','/wallet?section=design']){
    await resize(320);await visit(path);await theme('dark','tinted');
    await toggle.waitFor();
    if(path.startsWith('/content'))assert.equal(await page.evaluate(()=>window.initialTabInView),true);
    const url=page.url();
    for(const width of [320,390,580,761,820,1024,1280,1536,390]){
      await resize(width);await whole({active:true});
      if(!await toggle.isVisible())continue;
      if(width<870){
        const badge=await toggle.evaluate(button=>{
          const r=button.getBoundingClientRect();
          return {text:getComputedStyle(button,'::after').content.replace(/"/g,''),
            box:r.height>=44&&r.width>=44&&button.scrollWidth<=button.clientWidth+1};
        });
        assert.deepEqual(badge,{text:'Todas',box:true});
      }
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      await whole({expanded:true});
      await page.keyboard.press('Tab');
      assert.ok(await nav.evaluate(el=>el.contains(document.activeElement)));
      await page.keyboard.press('End');
      await page.keyboard.press('Escape');
      await whole({active:true});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      assert.ok(await toggle.evaluate(el=>el===document.activeElement));
      assert.equal(page.url(),url);
    }
    await nav.locator('[aria-current=page]').focus();
    await page.keyboard.press('End');await whole({last:true});
    await page.keyboard.press('Home');await whole();
    await tabs.getByRole('button',{name:'Más secciones'}).click();
    await page.waitForFunction(()=>document.querySelector('.module-track').scrollLeft>0);
    await whole();
    await toggle.click();await whole({expanded:true});
    if(path.startsWith('/wallet')){
      await nav.locator('[data-tab="sales"]').click();
      await nav.locator('[data-tab="sales"][aria-current=page]').waitFor();
      await page.locator('.counter-steps').waitFor();await whole({active:true});
    }else{
      await nav.locator('a[href*="view=calendar"]').click();
      await nav.locator('[aria-current=page][href*="view=calendar"]').waitFor();
      assert.equal(await page.evaluate(()=>window.initialTabInView),true);
      await whole({active:true,last:true});
    }
  }
});
console.log('RESULTADO=SECCIONES_VISIBLES_OK');

import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,actor,business,agencyUser,visit,theme,resize,fit,ctx})=>{
  const nav=page.locator('.mobile-shortcuts');
  async function check(width,path) {
    await resize(width,721);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const checks=await nav.evaluate(dock=>{
      const lens=getComputedStyle(dock,'::before'),active=dock.querySelector('a[aria-current]');
      const current=active.getBoundingClientRect(),area=dock.getBoundingClientRect();
      const delta=new DOMMatrix(lens.transform).m41;
      const marks=Array.from(dock.children,el=>{
        const box=el.getBoundingClientRect();
        const range=document.createRange();range.selectNodeContents(el.querySelector('span'));
        const label=range.getBoundingClientRect();
        return [box.width,box.height,label.left-box.left,box.right-label.right,label.bottom<=box.bottom+.5&&Math.abs(box.top-current.top)<2&&range.getClientRects().length===1];
      });
      return {marks,offset:Math.abs(area.left+dock.clientLeft+parseFloat(lens.left)+delta-current.left),
        width:Math.abs(parseFloat(lens.width)-current.width),center:Math.abs(area.left+(area.width-innerWidth)/2)};
    });
    const message=path+' '+width+' '+JSON.stringify(checks);
    assert.equal(checks.marks.length,5);
    for(const [w,h,left,right,inside] of checks.marks){
      assert.ok(w>=43.99&&h>=44&&inside,message);
      assert.ok(left>=2&&right>=2,message);
    }
    assert.ok(checks.offset<=1.5&&checks.width<=1&&checks.center<=1,message);
    await fit();
  }
  for(const [session,path] of [[agencyUser,'/dashboard'],[business.client,'/content'],[business.client,'/wallet?section=sales']]){
    await actor(session);await visit(path);await theme('dark','tinted');
    await nav.locator('a[aria-current]').waitFor();
    for(const w of [320,360,390,430,720,320])await check(w,path);
    for(const scale of [120,125]){
      await page.evaluate(s=>document.documentElement.style.fontSize=s+'%',scale);
      for(const width of [320,360,390])await check(width,path+' texto al '+scale+'%');
    }
  }
  await resize(320,690);
  await actor(agencyUser);
  await visit('/dashboard');
  for(const target of ['/businesses','/requests','/production','/agency-calendar','/dashboard']){
    await nav.locator('a[href="'+target+'"]').click();
    await page.waitForURL(url=>url.pathname===target);
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute('href'),target);
    await check(320,target);
  }
  const company=business.id;
  await visit('/requests?company='+company);
  assert.equal(await nav.count(),0);
  await visit('/admin/businesses/'+company);
  assert.equal(await nav.locator('[aria-current="location"]').getAttribute('href'),'/businesses');
  await actor(business.client);
  for(const [target,tab] of [['/requests/new','/requests'],['/plans/combine?pick=1-100-0','/services']]){
    await visit(target);
    assert.equal(await nav.locator('[aria-current="location"]').getAttribute('href'),tab);
    await check(320,target);
  }
  await visit('/wallet');
  const steps=page.locator('.setup-checklist .setup-step');
  await steps.first().waitFor();
  for(const size of [100,120,160]){
    await page.evaluate(n=>document.documentElement.style.fontSize=n+'%',size);
    await fit();
    assert.equal(await steps.evaluateAll(list=>list.every(el=>{
      const box=el.getBoundingClientRect();
      return [...el.children].every(child=>{
        const r=child.getBoundingClientRect();
        return r.left>=box.left&&r.right<=box.right&&r.bottom<=box.bottom;
      });
    })),true);
  }
  await visit('/home');
  await theme('light','glass');
  await check(320,'inicio');
  // Keep the active lens in place until the next page really opens. Delayed
  // navigations identify their destination without blocking another action.
  const target=nav.locator('a[href="/requests"]');
  let release,visits=0;
  const hold=new Promise(r=>{release=r;});
  await page.route('**/requests',async route=>{visits++;await hold;await route.continue();},{times:1});
  const bar=page.locator('.lw-loading');
  try{
    // Observe the old document from within it. Playwright's next locator
    // would wait for navigation to finish before inspecting the indicator.
    const state=await page.evaluate(async()=>{
      const dock=document.querySelector('.mobile-shortcuts'),link=dock.querySelector('a[href="/requests"]');
      link.click();
      await new Promise(r=>setTimeout(r,1100));
      const label=document.querySelector('.lw-loading.lw-slow span');
      if(!label)return {missing:true};
      const b=label.getBoundingClientRect();
      return {active:dock.querySelector('a[aria-current]').getAttribute('href'),label:label.innerText,
        pending:link.hasAttribute('data-opening'),fits:b.width>100&&b.left>=0&&b.right<=innerWidth&&b.top>0&&
          b.bottom<=dock.getBoundingClientRect().top&&document.documentElement.scrollWidth<=innerWidth+1,
        events:getComputedStyle(label).pointerEvents,motion:getComputedStyle(label.parentNode,'::after').animationName};
    });
    assert.deepEqual(state,{active:'/home',label:'Abriendo Solicitudes…',pending:true,fits:true,events:'none',motion:'none'});
  }finally{release();}
  await page.waitForURL('**/requests');
  assert.equal(visits,1);
  assert.equal(await bar.isVisible(),false);
  await visit('/home');
  await target.evaluate(a=>{
    // A late handler can still keep the user on the draft.
    window.addEventListener('click',e=>e.preventDefault(),{once:true});
    a.click();
  });
  await page.waitForTimeout(260);
  assert.equal(await bar.isVisible(),false);
  assert.equal(await target.getAttribute('data-opening'),null);
  const cdp=await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const center=async link=>{
    const box=await nav.locator('a[href="'+link+'"]').boundingBox();
    return {x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)};
  };
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const start=await center('/home'),end=await center('/content');
  await send('touchStart',start);await send('touchMove',end);
  await nav.locator('a[href="/content"][data-over]').waitFor({timeout:2500});
  await send('touchCancel');
  await page.waitForFunction(()=>!document.querySelector('.mobile-shortcuts [data-over]'));
  assert.equal(new URL(page.url()).pathname,'/home');
  await send('touchStart',start);await send('touchMove',end);await send('touchEnd');
  await page.waitForURL('**/content');
  assert.equal(await nav.locator('[aria-current]').getAttribute('href'),'/content');
});
console.log('RESULTADO=ACCESOS_MOVILES_OK');

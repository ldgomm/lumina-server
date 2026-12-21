import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,visit,theme,resize,fit})=>{
  const names=['Ana Pérez','Ana Pérez','Ana del Río','Ana Franco Guerrero','Ana María Nieto','Ana Morales','Ana Cerón','Ana Sánchez'];
  const rows=names.map((name,i)=>({name,cardCode:'EXAMPLE-NOT-DISPLAY-'+String(561337+i)}));
  const requests=[];
  page.on('request',req=>{
    if(req.url().includes('/api/staff/')&&req.method()!=='GET')requests.push(req.method());
  });
  let answer;
  const hold=new Promise(resolve=>{answer=resolve;});
  await page.route('**/api/staff/member-suggestions*',async route=>{
    if(new URL(route.request().url()).searchParams.get('q')==='lenta')await hold;
    return route.fulfill({json:{items:rows}});
  });
  await visit('/wallet?section=sales');
  const field=page.locator('#value'),choices=page.locator('#value-suggestions');
  const first=choices.getByRole('option').first(),clear=page.getByRole('button',{name:'Limpiar búsqueda'});
  for(const width of [320,390]){
    await resize(width,640);
    const next=await page.evaluate(()=>{
      document.activeElement?.blur();
      notice('Ya puedes registrar otra compra.');
      const box=document.querySelector('#notice'),dock=document.querySelector('.mobile-shortcuts');
      const r=box.getBoundingClientRect(),nav=dock.getBoundingClientRect();
      return {visible:r.height>0&&r.top>0,free:nav.width>0&&nav.top-r.bottom>=8,events:getComputedStyle(box).pointerEvents};
    });
    assert.deepEqual(next,{visible:true,free:true,events:'none'});
  }
  await resize(390,844);
  await field.fill('123');
  assert.match(await page.locator('#lookupHint').innerText(),/Falta parte/);
  assert.ok(await page.locator('#findCustomer').isDisabled());
  await clear.click();
  assert.equal(await field.inputValue(),'');
  assert.ok(await field.evaluate(el=>el===document.activeElement));
  await page.selectOption('#kind','name');
  await field.fill('ana');
  await first.waitFor();
  assert.equal(await choices.getByRole('option').count(),8);
  assert.ok(!(await choices.innerText()).includes('EXAMPLE'));
  assert.match(await first.innerText(),/561337/);
  assert.match(await choices.getByRole('option').nth(1).innerText(),/561338/);
  for(const [width,color,finish] of [[390,'light','glass'],[320,'dark','tinted'],[1160,'dark','solid']]){
    await resize(width);
    await theme(color,finish);
    await fit();
    assert.ok(await first.evaluate(el=>el.offsetHeight>=44));
    const colors=await first.evaluate(el=>{
      const ctx=document.createElement('canvas').getContext('2d');
      const values=[getComputedStyle(el.querySelector('strong')).color,getComputedStyle(el.parentElement).backgroundColor];
      return values.map(value=>{
        ctx.clearRect(0,0,1,1);
        ctx.fillStyle=value;
        ctx.fillRect(0,0,1,1);
        return [...ctx.getImageData(0,0,1,1).data].slice(0,3);
      });
    });
    const light=rgb=>rgb.map(n=>n/255).reduce((total,x,i)=>
      total+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4),.05);
    const ratio=light(colors[0])/light(colors[1]);
    assert.ok(Math.max(ratio,1/ratio)>=4.5,colors.join(' / '));
  }
  await field.press('ArrowUp');
  assert.match(await choices.locator('[aria-selected=true]').innerText(),/561344/);
  await field.press('Escape');
  assert.ok(!await choices.isVisible());
  const pending=page.waitForRequest('**/api/staff/member-suggestions?q=lenta');
  await field.fill('lenta');
  await pending;
  await clear.click();
  answer();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.ok(!await choices.isVisible());
  assert.equal(await field.getAttribute('aria-expanded'),'false');
  assert.equal(await field.inputValue(),'');
  assert.deepEqual(requests,[]);
  await page.route('**/api/staff/members/lookup',route=>route.fulfill({json:{
    member:{id:'fixture',name:'Ana Pérez',cardCode:'DEMO-WALLET',revision:3},
    balances:[{name:'Un café más cerca',programId:'visits',kind:'STAMPS',available:9},
      {name:'Descuento',programId:'money',kind:'CASHBACK',available:605}],
    rewards:[
      {id:'tea',programId:'visits',active:true,name:'Té',version:2,cost:8,protection:{uses:'1',standardCost:14}},
      {id:'cookie',programId:'visits',active:true,name:'Galleta <prueba>',version:2,cost:3},
      {id:'cash',programId:'money',active:true,name:'Descuento',version:1,cost:605}
    ]
  }}));
  await page.selectOption('#kind','cardCode');
  await field.fill('DEMO-WALLET');
  await page.locator('#findCustomer').click();
  await page.locator('[data-counter-mode=redemption]').click();
  const review=page.locator('#counterReview .redemption-summary');
  const present=async id=>{
    await page.selectOption('#rewardId',id);
    assert.equal(await page.locator('#counterConfirm').count(),0);
    await page.locator('#counterChoose button').click();
    await review.waitFor();
    assert.equal(await page.locator('#counterConfirm :checked').count(),0);
  };
  await present('tea');
  assert.deepEqual(await review.locator('dd').allTextContents(),['9 sellos','8 sellos','1 sello']);
  assert.match(await review.innerText(),/Meta protegida de 8 sellos/);
  assert.match(await review.innerText(),/Galleta <prueba>.*faltarían 2 sellos/);
  for(const [width,color,finish] of [[320,'dark','tinted'],[390,'light','glass'],[1280,'light','solid']]){
    await resize(width);
    await theme(color,finish);
    await fit();
    assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await page.locator('#counterConfirm [name=identityVerified]').check();
  await present('cash');
  assert.deepEqual(await review.locator('dd').allTextContents(),['6.05 USD','6.05 USD','0.00 USD']);
  assert.doesNotMatch(await review.innerText(),/sello|Galleta|protegida/);
  assert.deepEqual(requests,['POST']);
});
console.log('RESULTADO=WALLET_COUNTER_BROWSER_PASS');

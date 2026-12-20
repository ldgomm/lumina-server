import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

await workspaceBrowser(async({page,visit,theme,fit,resize})=>{
  const actions=[];
  page.on('request',r=>{
    if(r.method()!=='GET'&&r.url().includes('/api/staff/'))actions.push(r.method());
  });
  await page.route('**/api/staff/customer-events*',route=>route.fulfill({json:{events:[]}}));
  await page.route('**/api/staff/birthday-settings*',route=>route.fulfill({json:{
    settings:{enabled:false,mode:'FIXED',title:'Cumpleaños',message:'¡Felicidades!',templates:[]},version:0,suggestions:[]
  }}));
  await page.clock.setFixedTime(new Date('2026-12-20T05:11:49Z'));
  await visit('/wallet?section=events');
  await page.locator('[data-message-tab=events]').click();
  const field=page.locator('#startsAt'),panel=page.locator('dialog.gp-panel[open]');
  const apply=panel.locator('.gp-apply'),now=panel.locator('.gp-now');
  assert.equal(await field.getAttribute('data-calendar-zone'),'America/Guayaquil');
  await field.click();await now.click();await apply.click();await now.click();await apply.click();
  assert.equal(await field.inputValue(),'2026-12-20T00:11');
  const end=page.locator('#endsAt');
  await end.evaluate(el=>el.dataset.calendarZone='Pacific/Galapagos');
  await end.press('F4');await now.click();await apply.click();await now.click();await apply.click();
  assert.equal(await end.inputValue(),'2026-12-19T23:11');
  assert.equal(await page.locator('.gp-field .gp-field').count(),0);

  await visit('/wallet?section=programs');
  await page.locator('#newPromotion').click();
  await page.locator('.promotion-advanced-link summary').click();
  await page.locator('#advancedPromotion').click();
  await page.getByText('Fechas, horarios, sucursales y bonos',{exact:true}).click();
  await resize(320,700);
  await theme('dark','tinted');
  const from=page.locator('#mainfrom'),second=panel.getByRole('spinbutton',{name:'Segundos'});
  await from.click();
  await panel.getByRole('spinbutton',{name:'Hora'}).fill('21');
  await panel.getByRole('spinbutton',{name:'Minutos'}).fill('45');
  await second.fill('60');
  assert.ok(await apply.isDisabled());
  await second.fill('55');
  await fit();await apply.click();
  assert.equal(await from.inputValue(),'21:45:55');
  const readable=await from.evaluate(input=>{
    const face=input.nextElementSibling,number=face.querySelector('.gp-value');
    return face.scrollWidth<=face.clientWidth+1&&number.textContent===input.value;
  });
  assert.ok(readable);
  await from.press('Alt+ArrowDown');
  assert.equal(await second.inputValue(),'55');
  await panel.getByRole('button',{name:'Subir un segundo'}).click();
  assert.equal(await second.inputValue(),'56');
  await page.keyboard.press('Escape');
  assert.equal(await from.inputValue(),'21:45:55');
  await from.click();
  await panel.getByRole('button',{name:'30 minutos'}).click();
  assert.equal(await second.inputValue(),'00');
  await apply.click();
  assert.equal(await from.inputValue(),'21:30:00');
  await from.click();await panel.locator('.gp-clear').click();await apply.click();
  assert.equal(await from.inputValue(),'');
  assert.deepEqual(actions,[]);
});
console.log('RESULTADO=WALLET_TIME_BROWSER_PASS');

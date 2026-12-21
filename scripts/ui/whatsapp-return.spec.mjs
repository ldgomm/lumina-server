import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {planConsent} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

await workspaceBrowser(async ({world,agencyUser,business,page,visit,theme,fit,resize})=>{
  const {id,client}=business,{db}=world;
  const sendAi=async(url,fields)=>{let r=await client.post(url,fields);assert.equal(r.status,303,url+" "+r.status);};
  await sendAi('/assistant/profile',{revision:'1',offering:'Café americano | $2',details:'Horario de prueba'});
  assert.equal((await agencyUser.post('/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'})).status,303);
  const phone=async()=>{
    db.run("UPDATE assistant_profiles SET connected=1,phone_id='401',waba_id='201',display_phone='+12025550101',sealed_token='fixture' WHERE company_id=?",id);
    await sendAi('/assistant/replies',{mode:'on',revision:String(db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',id).revision),...await planConsent(client,'/assistant')});
  };
  await phone();
  await sendAi('/assistant/team-timer',{version:'0',minutes:'5'});
  const panel=page.locator('#whatsapp-return');
  const team=panel.locator('[name=team_minutes]'),unresolved=panel.locator('[name=minutes]');
  const changed=panel.locator('[data-return-change]'),values=()=>panel.locator('.ai-example p:visible strong').allTextContents();
  const original=db.get('SELECT enabled_since FROM assistant_profiles WHERE company_id=?',id).enabled_since;
  const reading=()=>db.get('SELECT minutes FROM assistant_team_settings WHERE company_id=?',id).minutes;
  await visit('/assistant');
  const jump=page.locator('.ai-timer-link');
  assert.match(await jump.innerText(),/5 min/);
  assert.match(await jump.innerText(),/15 min/);
  await jump.click();
  assert.ok(page.url().endsWith('#whatsapp-return'));
  assert.deepEqual(await values(),['10:05','10:15']);
  for(const [width,size,color,finish] of [[320,125,'dark','tinted'],[390,100,'light','glass'],[1024,125,'dark','glass'],[1366,100,'light','solid']]){
    await resize(width,830);
    await theme(color,finish);
    await page.evaluate(n=>document.documentElement.style.setProperty('font-size',n+'%','important'),size);
    await fit();
    assert.ok(await panel.locator('select,button:visible,summary').evaluateAll(els=>els.every(el=>el.getBoundingClientRect().height>=44)));
    await team.click();
    await page.locator('.gp-panel[open],#whatsapp-return [name=team_minutes]:open').waitFor();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    assert.equal(await team.inputValue(),'0');
    assert.deepEqual(await values(),['Manual','10:15']);
    await unresolved.selectOption('120');
    assert.deepEqual(await values(),['Manual','12:00']);
    assert.ok(await changed.isVisible());
    assert.equal(reading(),5);
    const reset=panel.getByRole('button',{name:'Deshacer cambios'});
    await fit();
    await reset.click();
    await reset.waitFor({state:'hidden'});
    assert.deepEqual(await values(),['10:05','10:15']);
    assert.equal(await changed.isVisible(),false);
  }
  await team.selectOption('10');
  await unresolved.selectOption('60');
  await Promise.all([page.waitForURL('**/assistant?saved=return&page=0#whatsapp-return'),
    panel.getByRole('button',{name:'Guardar preferencias'}).click()]);
  assert.deepEqual(await values(),['10:10','11:00']);
  assert.equal(reading(),10);
  assert.equal(db.get('SELECT minutes FROM assistant_options WHERE company_id=?',id).minutes,60);
  assert.equal(db.get('SELECT enabled_since FROM assistant_profiles WHERE company_id=?',id).enabled_since,original);
  await sendAi('/assistant/attention',{minutes:'30',tables_mode:'off',version:'1'});
  await team.selectOption('0');
  const [conflict]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'),
    panel.getByRole('button',{name:'Guardar preferencias'}).click()]);
  assert.equal(conflict.status(),409);
  await panel.getByRole('alert').waitFor();
  assert.deepEqual(await values(),['10:10','10:30']);
  assert.equal(reading(),10);
  await sendAi('/assistant/replies',{mode:'off',revision:String(db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',id).revision)});
  await visit('/assistant');
  await panel.locator('.ai-return-off').waitFor();
  await page.route('**/assets/assistant-return.js*',route=>route.abort());
  await visit('/assistant');
  await team.selectOption('0');
  await Promise.all([page.waitForNavigation(),panel.getByRole('button',{name:'Guardar preferencias'}).click()]);
  assert.equal(reading(),0);
  assert.equal(db.get('SELECT enabled_since FROM assistant_profiles WHERE company_id=?',id).enabled_since,null);
  assert.equal(db.get('SELECT tables_mode FROM assistant_options WHERE company_id=?',id).tables_mode,'off');
  assert.deepEqual(await values(),['Manual','10:30']);
},{assistant:{aiReady:true,metaReady:true,answer:async()=>({answer:'Consulta al equipo.'})}});
console.log('RESULTADO=REGRESO_WHATSAPP');

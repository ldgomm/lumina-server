import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {planConsent} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

// No real line, contacts or clock changes. Use the normal periodic worker and two open views.
await workspaceBrowser(async ({world,business,agencyUser,page,ctx,visit,fit})=>{
  const {db}=world,{client,id}=business;
  const post=async (actor,path,fields)=>assert.equal((await actor.post(path,fields)).status,303);
  await post(client,'/assistant/profile',{revision:'1',offering:'Café | $2',details:'Horario de prueba'});
  await post(agencyUser,'/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'});
  db.run("UPDATE assistant_profiles SET connected=1,phone_id='401',waba_id='201',display_phone='+12025550101',sealed_token='fixture' WHERE company_id=?",id);
  const revision=()=>String(db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',id).revision);
  await post(client,'/assistant/replies',{mode:'on',revision:revision(),...await planConsent(client,'/assistant')});
  await post(client,'/assistant/return',{team_version:'0',version:'0',team_minutes:'15',minutes:'5',revision:revision()});
  const now=Math.floor(Date.now()/1000),at=now-292;
  db.run('UPDATE assistant_profiles SET enabled_since=? WHERE company_id=?',now-3600,id);
  function hold(peer,reason){
    const t=db.get("INSERT INTO assistant_threads(company_id,phone_id,peer,human,last_in) VALUES(?,'401',?,1,?) RETURNING id",id,peer,at).id;
    db.run("INSERT INTO assistant_pauses VALUES(?,?,?)",t,reason,at);
    db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'MEDIA','Mensaje de tipo audio',?,'HELD')",t,peer,at);
    return t;
  }
  const chat=hold('593000000099','media');
  hold('593000000098','person');
  const home=await ctx.newPage();
  await home.goto(world.origin+'/assistant');
  const panel=home.locator('#atencion-personal');
  assert.equal(await panel.locator('[data-ia-due]').count(),1);
  await home.selectOption('#whatsapp-return [name=minutes]','60');
  await visit('/assistant/threads/'+chat+'?status=timed');
  await page.locator('#chat-reply').fill('Borrador sin enviar');
  assert.equal(await page.locator('.ia-peer').count(),1);
  await page.locator('#mensajes').getByText('Atiende la IA',{exact:true}).waitFor({timeout:27000});
  await panel.locator('[data-ia-due]').waitFor({state:'detached',timeout:14000});
  assert.equal(await panel.locator('.ai-inbox li').count(),1);
  assert.equal(await home.inputValue('#whatsapp-return [name=minutes]'),'60');
  assert.equal(await page.locator('[data-unsent]').inputValue(),'Borrador sin enviar');
  assert.equal(await page.locator('#mensajes form[method=post],.ia-peer').count(),0);
  assert.equal(db.get('SELECT count(*) n FROM assistant_messages').n,2);
  assert.equal(db.get('SELECT sum(human) n FROM assistant_threads').n,1);
  assert.equal(db.get('SELECT resumed_at FROM assistant_threads WHERE id=?',chat).resumed_at,at+300);
  await fit();
  await home.close();
},{assistant:{aiReady:true,metaReady:true}});
console.log('RESULTADO=REGRESO_WHATSAPP_EN_VIVO');

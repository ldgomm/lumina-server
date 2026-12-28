import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';
import {planConsent} from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';

// A delayed acknowledgement from a fake phone keeps the composer usable.
const sent=[];
let acknowledge;
const assistant={
  metaReady:true,aiReady:true,
  exchange:async()=>({phoneId:'401',display:'+12025550101',token:'fixture'}),
  phoneState:async()=>({platform_type:'CLOUD_API',status:'CONNECTED'}),
  subscribe:async()=>{},
  async send(msg){
    sent.push(msg.body);
    if(sent.length===1)await new Promise(resolve=>{acknowledge=resolve;});
    return 'fake-'+sent.length;
  },
};
await workspaceBrowser(async ({world,business,agencyUser,page,visit,fit,resize,theme})=>{
  const {client,id}=business,{db}=world;
  const post=async (actor,path,fields)=>assert.equal((await actor.post(path,fields)).status,303,path);
  await post(client,'/assistant/profile',{revision:'1',offering:'Café | $2',details:'Horario de prueba'});
  await post(agencyUser,'/admin/businesses/'+id+'/assistant',{decision:'approve',revision:'2'});
  const revision=()=>String(db.get('SELECT revision FROM assistant_profiles WHERE company_id=?',id).revision);
  await post(client,'/assistant/link',{revision:revision(),waba:'201',phone_id:'401',code:'fake'});
  await post(client,'/assistant/complete',{revision:revision()});
  await post(client,'/assistant/replies',{mode:'on',revision:revision(),...await planConsent(client,'/assistant')});
  await post(client,'/assistant/return',{team_version:'0',version:'0',team_minutes:'5',minutes:'5',revision:revision()});
  const now=Math.floor(Date.now()/1000);
  const thread=db.get("INSERT INTO assistant_threads(company_id,phone_id,peer,human,last_in) VALUES(?,'401','EC.12345678',1,?) RETURNING id",id,now).id;
  db.run("INSERT INTO assistant_pauses VALUES(?,'person',?)",thread,now);
  const incoming=key=>db.run("INSERT INTO assistant_messages(thread_id,external_id,source,body,received,state) VALUES(?,?,'CUSTOMER',?,?,'HELD')",thread,key,'Pregunta '+key,now);
  incoming('uno');
  await visit('/assistant/threads/'+thread+'?status=manual#mensajes');
  const chat=page.locator('#mensajes'),box=chat.locator('#chat-reply'),button=chat.locator('.ia-answer button[type=submit]');
  const navigations=[];
  page.on('framenavigated',frame=>navigations.push(frame.url()));
  assert.match(await chat.locator('.ia-return-explain').innerText(),/5 min/);
  assert.match(await chat.locator('.ia-reply-limit').innerText(),/24 h/);
  try{
    await box.fill('Hola');
    await button.click();
    await chat.locator('[data-ia-sending]').waitFor();
    await box.fill('¿Cómo estás?');
    assert.ok(await button.isDisabled());
    assert.ok(await box.isEditable());
    await fit();
  }finally{acknowledge?.();}
  await chat.locator('.ia-answer button:enabled').waitFor();
  assert.equal(await box.inputValue(),'¿Cómo estás?');
  assert.equal(await box.evaluate(el=>document.activeElement===el),true);
  assert.equal(await chat.locator('[data-ia-due]').count(),1);
  await button.click();
  await chat.getByText('¿Cómo estás?',{exact:true}).waitFor();
  await chat.locator('.ia-answer button:enabled').waitFor();
  assert.equal(await box.inputValue(),'');
  await resize(1080);await theme('dark');
  await box.fill('Te ayudo con la mesa.');
  incoming('dos');
  await button.click();
  await chat.getByText(/El chat cambió/).waitFor();
  assert.equal(await box.inputValue(),'Te ayudo con la mesa.');
  assert.deepEqual(sent,['Hola','¿Cómo estás?']);
  await button.click();
  await chat.getByText('Te ayudo con la mesa.',{exact:true}).waitFor();
  await chat.locator('.ia-answer button:enabled').waitFor();
  assert.deepEqual(sent,['Hola','¿Cómo estás?','Te ayudo con la mesa.']);
  assert.equal(await box.inputValue(),'');
  // Lose the HTTP response *after* the server accepted it. No automatic
  // resubmission and an explicit retry must reuse the same idempotency key.
  await page.route('**/assistant/thread?*',async route=>{
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await route.abort('failed');
  },{times:1});
  await box.fill('Nos vemos mañana.');
  await button.click();
  await chat.getByText(/No se pudo confirmar el envío/).waitFor();
  assert.equal(await box.inputValue(),'Nos vemos mañana.');
  await button.click();
  await chat.getByText('Nos vemos mañana.',{exact:true}).waitFor();
  assert.deepEqual(sent,['Hola','¿Cómo estás?','Te ayudo con la mesa.','Nos vemos mañana.']);
  assert.equal(navigations.length,0);
  await fit();
},{assistant});
console.log('RESULTADO=WHATSAPP_ENVIOS_CONSECUTIVOS');

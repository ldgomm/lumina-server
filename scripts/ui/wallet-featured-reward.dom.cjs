// Fictional data only. All requests are intercepted; no purchases or provider calls.
const {JSDOM,VirtualConsole}=require(process.env.LOYALTY_TEST_JSDOM || 'jsdom');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const web=path.resolve(__dirname,'../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty');
const initial={composition:'PANORAMA',frontFocus:'PROGRESS',displayName:'Café de ejemplo',background:'#0b1f3a',foreground:'#ffffff',label:'#b8d8ff',featuredProgramId:null,featuredRewardId:null,stampSymbol:'☕',artworkStyle:'GRADIENT',artworkAccent:null,welcome:'Bienvenido',usage:'Presenta tu QR.',birthdayMessage:'Feliz cumpleaños',logoPng:null};
const staff={role:'OWNER',business:{id:'fiction',name:'Café de ejemplo',currency:'USD'},branches:[],programs:[['s','STAMPS'],['p','POINTS'],['c','CASHBACK'],['empty','STAMPS']].map(([id,kind])=>({id,config:{name:'Promoción '+id,kind,active:true}})),rewards:[['a','s',5,'Un café'],['b','s',12,'Café para dos'],['paused','s',3,'Pausado'],['p1','p',100,'Premio de puntos'],['p2','p',200,'Premio mayor'],['c1','c',500,'Bono'],['c2','c',1025,'Bono mayor']].map(([id,programId,cost,name])=>({id,programId,cost,name,active:id!=='paused'}))};
(async()=>{
 const errors=[],calls=[],checks=[];let design={...initial},version=4,fail=false,delay=false,finish;
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(fs.readFileSync(path.join(web,'index.html'),'utf8').replace(/<script[^>]*src[^>]*><\/script>/g,''),{url:'https://loyalty.test/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc}),w=dom.window;
 try{
 w.HTMLElement.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};
 w.fetch=async(url,init)=>{assert.equal(url,'/api/staff/wallet-design');const payload=init.body?JSON.parse(init.body):null;calls.push({method:init.method,payload});if(init.method==='PUT'){if(delay)await new Promise(r=>finish=r);if(fail)return{ok:false,status:409,json:async()=>({message:'Otra persona guardó cambios.'})};design={...payload.design};version++;}return{ok:true,json:async()=>({design,version})};};
 for(const name of ['app.js','promotion-editor.js','engagement.js','experience.js']){const s=w.document.createElement('script');s.textContent=fs.readFileSync(path.join(web,name),'utf8');w.document.head.append(s);}
 const q=s=>w.document.querySelector(s),click=s=>q(s).click();
 const input=(id,value)=>{const e=q('#'+id);e.value=value;e.dispatchEvent(new w.Event('input',{bubbles:true}));};
 const settle=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}throw Error('Timed out '+errors.join(';'));};
 const submit=()=>q('#walletDesign').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const both=value=>{for(const id of ['appleJourneyValue','googleJourneyValue'])assert.equal(q('#'+id).textContent,value);};
 const options=()=>Array.from(q('#featuredRewardId').options,o=>o.value);
 w.eval('state.token="fiction";state.tab="design"');w.eval('state').data=JSON.parse(JSON.stringify(staff));await w.eval('renderMerchant()');await settle(()=>q('#featuredRewardId'));
 click('[data-studio-step="2"]');assert.deepEqual(options(),['','a','b']);assert.ok(q('#saveDesign').disabled);assert.equal(q('#studioRewardMode').textContent,'Automático');both('4 de 5 sellos');
 input('featuredRewardId','b');assert.equal(q('#featuredProgramId').value,'s');assert.equal(q('#studioRewardMode').textContent,'Preferido en empates');both('11 de 12 sellos');assert.match(q('#studioFeaturedRule').textContent,/12 sellos/);assert.equal(q('#studioFeaturedName').textContent,'Café para dos');
 assert.match(q('#studioChangeList').textContent,/Premio preferido/);assert.match(q('#studioChangeList').textContent,/Café para dos/);
 click('[data-wallet-example=surplus]');click('#simulateWalletRedemption');both('18 sellos disponibles');
 click('[data-front-focus=REWARD]');click('[data-preview-provider=both]');click('[data-composition=PRECISION]');both('18 sellos disponibles');assert.equal(q('#featuredRewardId').value,'b');
 click('#useAutomaticReward');assert.equal(q('#featuredRewardId').value,'');both('4 de 5 sellos');assert.ok(q('#restoreWalletSimulation').hidden);assert.equal(w.document.activeElement.id,'featuredRewardId');
 checks.push('Only active rewards from the selected program; explicit choice pins automatic program; both Wallets, illustration and simulation share its goal; automatic is reversible and keyboard focused');
 input('featuredProgramId','p');assert.deepEqual(options(),['','p1','p2']);input('featuredRewardId','p2');both('199 de 200 puntos');click('[data-wallet-example=surplus]');click('#simulateWalletRedemption');both('300 puntos disponibles');
 input('featuredProgramId','c');assert.equal(q('#featuredRewardId').value,'');assert.ok(q('#restoreWalletSimulation').hidden);input('featuredRewardId','c2');both('10.24 de 10.25 USD');click('[data-wallet-example=new]');both('0.00 de 10.25 USD');
 input('featuredProgramId','empty');assert.deepEqual(options(),['']);assert.ok(q('#featuredRewardId').disabled);assert.ok(q('#studioCanje').hidden);
 click('#restoreDesign');assert.equal(q('#featuredProgramId').value,'');assert.equal(q('#featuredRewardId').value,'');assert.ok(q('#saveDesign').disabled);
 input('featuredRewardId','b');fail=true;submit();await settle(()=>!q('#designSaveError').hidden);assert.equal(q('#featuredRewardId').value,'b');
 fail=false;delay=true;submit();await settle(()=>finish);assert.ok(q('#featuredRewardId').disabled);assert.ok(q('#useAutomaticReward').disabled);submit();assert.equal(calls.filter(c=>c.method==='PUT').length,2);finish();await settle(()=>!q('#designFields').disabled);
 const saved=calls.filter(c=>c.method==='PUT').at(-1).payload;assert.equal(saved.expectedVersion,4);assert.equal(saved.design.featuredRewardId,'b');assert.equal(saved.design.featuredProgramId,'s');assert.equal(saved.design.birthdayMessage,initial.birthdayMessage);
 for(const key of ['selectedReward','chosenReward','example','simulatedCanje','samplePercent','previewProvider'])assert.equal(Object.hasOwn(saved.design,key),false);
 input('featuredProgramId','p');input('featuredRewardId','p2');click('#restoreDesign');assert.equal(q('#featuredProgramId').value,'s');assert.equal(q('#featuredRewardId').value,'b');both('11 de 12 sellos');assert.ok(q('#saveDesign').disabled);
 checks.push('Program changes reset target and simulation; points and cents use their own costs; save preserves version and birthday, conflict keeps choice, restoring rebuilds the original program options');
 // Reload with a paused choice: preserve the preference, show an active fallback, and allow explicit reset.
 w.eval('state').data.rewards.find(r=>r.id==='b').active=false;
 await w.eval('renderMerchant()');await settle(()=>q('#featuredRewardId')?.value==='b');both('4 de 5 sellos');assert.equal(q('#studioRewardMode').textContent,'Respaldo automático');assert.match(q('#studioRewardSelectionHint').textContent,/no está disponible/);assert.ok(q('#saveDesign').disabled);
 click('#useAutomaticReward');assert.deepEqual(options(),['','a']);assert.ok(!q('#saveDesign').disabled);
 // Names remain text in native select, review, summary and both previews.
 const evil='<img src=x onerror="window.bad=true">';w.eval('state').data.rewards.find(r=>r.id==='a').name=evil;
 input('featuredRewardId','a');assert.equal(q('#studioFeaturedName').textContent,evil);assert.equal(q('#studioFeaturedName img'),null);assert.equal(w.bad,undefined);
 assert.equal(w.localStorage.length,0);assert.deepEqual(errors,[]);
 checks.push('Inactive choice never appears as an active prize; its preference survives unrelated edits; names are escaped, previews issue no operations, no local storage');
 const data=w.eval('state').data;
 data.programs.unshift(data.programs.pop()); // An active program without prizes comes first.
 assert.equal(data.programs[0].id,'empty');
 data.business.timezone='America/Guayaquil';
 data.programs.push({id:'visits',config:{name:'Diez visitas',kind:'STAMPS',active:true}},
                    {id:'manualbar',config:{name:'Barra elegida',kind:'STAMPS',walletProgressMode:'BAR',active:true}});
 data.rewards.push({id:'v',programId:'visits',name:'Desayuno',cost:10,active:true},
                   {id:'m',programId:'manualbar',name:'Merienda',cost:7,active:true},
                   {id:'large',programId:'s',name:'Premio de 25',cost:25,active:true});
 data.programs.forEach(p=>Object.assign(p.config,{window:{weekdays:[1,2,3,4,5,6,7]},branchIds:[],bonuses:[],unitMinor:100,pointsPerUnit:1,stampsPerPurchase:1,cashbackBps:500,minimumSpendMinor:1}));
 design={...initial}; await w.eval('renderMerchant()'); await settle(()=>q('#sampleProgramId'));
 both('4 de 5 sellos');assert.deepEqual(options(),['','a','large']);
 const compare=id=>{q('#sampleProgramId').value=id;q('#sampleProgramId').dispatchEvent(new w.Event('change',{bubbles:true}));};
 const art=(layout,tail)=>{for(const id of ['appleStampArtwork','googleStampArtwork']){
    const url=new URL(q('#'+id).src);assert.ok(url.pathname.includes('/'+layout+'/'),url.pathname);assert.ok(url.pathname.endsWith(tail),url.pathname);
 }};
 const before=calls.length;
 compare('s');art('STAMPBOOK','/4/5.png'); compare('visits');art('STAMPBOOK','/9/10.png');
 compare('manualbar');art('PANORAMA','/85/100.png');compare('c');art('PANORAMA','/100.png');
 assert.ok(q('#saveDesign').disabled);assert.equal(calls.length,before);
 checks.push('Independent stamp and bar promotions share one card; Apple and Google previews follow the selected example without saving it');

 const panel=q('#studioComparison');
 const toggleComparison=value=>{panel.open=value;panel.dispatchEvent(new w.Event('toggle'));};
 const balanceField=program=>panel.querySelector('[data-program="'+program+'"]');
 const setBalance=(program,value)=>{const field=balanceField(program);field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));};
 const message=()=>panel.querySelector('[data-comparison-message]').textContent;
 const result=program=>q('#'+balanceField(program).getAttribute('aria-describedby')).textContent;
 const leading=()=>Array.from(panel.querySelectorAll('.is-leading input'),field=>field.dataset.program);
 assert.ok(!panel.hidden);toggleComparison(true);
 assert.equal(balanceField('empty'),null);assert.equal(panel.querySelectorAll('input').length,5);
 // These two valid proportions are indistinguishable with floating-point division.
 const compareProgress=w.eval('compareWalletProgress'),goal=1_000_000_000;
 assert.equal((goal-1)/goal,(goal-2)/(goal-1));
 assert.equal(compareProgress(goal-1,goal,goal-2,goal-1),-1);
 assert.equal(compareProgress(goal-2,goal-1,goal-1,goal),1);
 assert.equal(q('#studioSampleProgram').hidden,true);assert.ok(!q('.studio-wallet-pair').hidden);
 setBalance('visits','9');setBalance('p','20');
 both('9 de 10 sellos');art('STAMPBOOK','/9/10.png');
 assert.deepEqual(leading(),['visits']);assert.equal(result('visits'),'Al frente · 90% · Desayuno');
 assert.equal(result('p'),'20% · Premio de puntos');
 setBalance('p','95');both('95 de 100 puntos');art('PANORAMA','/95/100.png');
 assert.deepEqual(leading(),['p']);assert.equal(result('p'),'Al frente · 95% · Premio de puntos');
 for(const [composition,shape] of [['SIGNATURE','Anillo de progreso'],['PRECISION','Medidor semicircular'],
   ['PATH','Recorrido hacia la meta'],...['EDITORIAL','STAMPBOOK','TICKET','MOSAIC','RIBBON','ATELIER','PANORAMA'].map(id=>[id,'Barra de progreso'])]){
    click('[data-composition="'+composition+'"]');
    assert.ok(message().includes(shape.toLocaleLowerCase('es')),message());
    assert.ok(q('#studioCurrentDesign').textContent.includes(shape));
    both('95 de 100 puntos');art(composition,'/95/100.png');
 }
 setBalance('c','7,25');art('PANORAMA','/100/100.png');
 assert.deepEqual(leading(),['c']);assert.equal(result('c'),'Al frente · Disponible · Bono');
 assert.match(message(),/Un premio tiene saldo suficiente.*«Bono»/);
 assert.match(q('#previewRewardDetail').textContent,/7\.25 USD/);
 click('[data-comparison-redeem]');assert.equal(balanceField('c').value,'2.25');assert.equal(balanceField('visits').value,'9');assert.equal(balanceField('p').value,'95');
 both('95 de 100 puntos');assert.match(message(),/Canje simulado de «Bono».*«Premio de puntos»/);
 click('[data-comparison-undo]');assert.equal(balanceField('c').value,'7,25');assert.match(message(),/«Bono»/);
 for(const [program,bad] of [['c','1.001'],['visits','1,5'],['p','9007199254740992']]){
    const saved=balanceField(program).value;setBalance(program,bad);
    assert.equal(balanceField(program).getAttribute('aria-invalid'),'true');assert.ok(q('.studio-wallet-pair').hidden);
    assert.ok(q('#studioDetailsPreview').hidden);assert.ok(panel.querySelector('[data-comparison-redeem]').disabled);
    assert.deepEqual(leading(),[]);assert.equal(result('c'),'');
    setBalance(program,saved);assert.ok(!q('.studio-wallet-pair').hidden);
 }
 setBalance('c','0');setBalance('p','100');setBalance('visits','10');
 assert.match(message(),/Hay 2 premios con saldo suficiente.*«Premio de puntos»/);
 input('featuredProgramId','visits');input('featuredRewardId','v');
 assert.match(message(),/Hay 2 premios con saldo suficiente.*«Desayuno»/);art('STAMPBOOK','/10/10.png');
 assert.deepEqual(leading(),['visits']);assert.match(message(),/preferencia decide el empate/);
 setBalance('visits','0');setBalance('p','210');input('featuredProgramId','p');input('featuredRewardId','p2');
 assert.match(message(),/Hay 2 premios con saldo suficiente.*«Premio mayor»/);
 click('[data-comparison-redeem]');assert.equal(balanceField('p').value,'10');both('10 de 100 puntos');
 assert.equal(panel.querySelector('[data-comparison-redeem]').hidden,true);
 click('[data-comparison-undo]');assert.equal(balanceField('p').value,'210');
 click('#restoreDesign');assert.ok(q('#saveDesign').disabled);
 setBalance('p','0');setBalance('s','3');assert.ok(message().includes(evil));assert.equal(panel.querySelector('img'),null);assert.equal(w.bad,undefined);
 toggleComparison(false);compare('visits');both('9 de 10 sellos');assert.equal(calls.length,before);
 assert.ok(q('#saveDesign').disabled);assert.equal(w.localStorage.length,0);
 checks.push('Fictional balances compare exact progress, ties, ready rewards and stamp/bar artwork on both platforms; redeem and undo spend just one program balance; invalid amounts and unsafe names are handled without requests');

 w.eval('state.tab="programs";renderPrograms()');
 assert.match(q('.promotion-guide').textContent,/9 de 12 sellos.*95 de 100 puntos/);
 assert.match(q('.promotion-guide').textContent,/Apple Wallet y Google Wallet/);
 assert.match(q('[data-reward-goals="s"]').textContent,/Libreta de sellos · 5 casillas/);
 assert.match(q('[data-reward-goals="s"]').textContent,/Premio de 25.*Progreso continuo/);
 assert.match(q('[data-reward-goals="manualbar"]').textContent,/Progreso continuo/);
 assert.match(q('[data-reward-goals="visits"]').textContent,/10 casillas/);
 click('#newPromotion');const advance=()=>q('#promotionTemplate').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 advance();input('promoName','Cafés');input('group','Bebidas');input('rewardName','Un café');
 input('nth','8');assert.equal(q('#promotionModeChoice').hidden,false);assert.equal(q('#promotionModel').querySelectorAll('i').length,7);
 input('walletProgressMode','BAR');assert.ok(q('#promotionModel progress'));advance();
 assert.match(q('#promotionReview').textContent,/Progreso continuo/);
 const writes=[];w.fetch=async(url,init)=>{writes.push({url,payload:JSON.parse(init.body)});return{ok:true,status:200,json:async()=>({})};};
 w.eval('merchant=async()=>{}');advance();await settle(()=>writes.length===1);
 assert.equal(writes[0].url,'/api/staff/promotion-templates');assert.equal(writes[0].payload.walletProgressMode,'BAR');assert.equal(writes[0].payload.nth,8);
 w.eval('renderPrograms(null,true)');advance();input('nth','22');
 assert.ok(q('#promotionModeChoice').hidden);assert.ok(q('#promotionModel progress'));assert.match(q('#promotionModel').textContent,/21 sellos/);
 click('#promotionBack');click('[data-promotion-method="POINTS"]');advance();input('pointCost','57');
 assert.ok(q('#promotionModeChoice').hidden);assert.ok(q('#promotionModel progress'));assert.equal(q('#promotionModel').querySelectorAll('i').length,0);
 assert.match(q('#promotionModel').textContent,/28 de 57 puntos/);
 w.eval('renderPrograms(state.data.programs.find(p=>p.id==="visits"))');
 const choice=q('#programWalletMode');choice.value='BAR';choice.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.match(q('[data-wallet-goal="10"]').textContent,/Progreso continuo/);
 w.eval('renderRewards()');
 const rewardProgram=q('#rewardProgram');
 rewardProgram.value='visits';rewardProgram.dispatchEvent(new w.Event('change',{bubbles:true}));input('cost','10');assert.equal(q('#newRewardModel .promo-stamp-example').children.length,10);
 rewardProgram.value='p';rewardProgram.dispatchEvent(new w.Event('change',{bubbles:true}));input('cost','57');assert.ok(q('#newRewardModel progress'));
 assert.deepEqual(errors,[]);checks.push('Wizard previews the true paid-unit goal and persists its chosen model, lists each prize, and uses continuous progress for 21 stamps and 57 points');
 console.log(JSON.stringify({status:'WALLET_FEATURED_REWARD_DOM_PASS',checks},null,2));
 }finally{w.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

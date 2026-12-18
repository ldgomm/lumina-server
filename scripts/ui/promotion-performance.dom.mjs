// Synthetic report. The owner must request names separately from totals and CSV.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {mount} from '../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/promotion-performance.mjs';
const {JSDOM}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const dom=new JSDOM('<main><select id="reportDays"></select><section></section></main>',{url:'https://example.test'});
const {window}=dom;
const {document}=window;
globalThis.window=window;
const panel=document.querySelector('section');
const get=s=>panel.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base={id:'abc',name:'=Prueba, "Café" <i>',kind:'POINTS',state:'PAUSED',buyers:2,repeatBuyers:1,tickets:3,
    shared:1,claims:1,standalone:1,absent:21,previousBuyers:22,earned:'901',spent:'100',
    paidMinor:'900719925474099312',previousPaidMinor:'44',discountMinor:'50',knownCostMinor:'145',
    missingCosts:0,missingPrices:0,incentiveMinor:'195',benefitMinor:'475',contributionMinor:'-150'};
const report={currency:'USD',timezone:'America/Guayaquil',branchId:'first',
    branches:[{id:'first',name:' @Origen'}],summary:{...base,id:'ALL'},programs:[base],
    byKind:[{...base,id:base.kind,name:null,state:null}],
    fromDate:'2026-12-01',throughDate:'2026-12-07',previousFromDate:'2026-11-24',previousThroughDate:'2026-11-30',
    settings:{revision:2,marginBps:1,rewards:[{rewardId:'reward',programId:'abc',quantity:1,
        name:'Premio <b>',unitCostMinor:145,retailMinor:425}]},sales:{tickets:3,paidMinor:base.paidMinor}};
let active=true,waiting=null,csv='',hold=false,fail=false;
const lookups=[];
const api=async(path,body,method,key,signal)=>{
    assert.equal(method,'GET');assert.equal(body,undefined);assert.ok(signal instanceof AbortSignal);
    const url=new URL(path,window.location.href);
    if(url.pathname==='/api/staff/promotion-performance') {
        if (fail) throw new Error('desconectado');
        return report;
    }
    assert.equal(url.pathname,'/api/staff/promotion-absences');
    const query=Object.fromEntries(url.searchParams);
    lookups.push(query);
    if(hold)await new Promise(resolve=>{waiting=resolve;});
    const offset=Number(query.offset);
    return {total:21,offset,hasMore:!offset,items:Array.from({length:offset?1:20},(_,i)=>({
        name:'Cliente <b>'+String(offset+i+1),suffix:'A<01',lastVisit:'2026-11-27'
    }))};
};
const show=()=>mount(panel,{days:7,api,esc,valid:()=>active});
const tick=async fn=>{
    for(let i=0;i<150;i++){
        if(fn())return;
        await delay(4);
    }
    assert.fail('No apareció el estado esperado de la comparación.');
};
const download=()=>{
    window.Blob=class {constructor(parts){csv=parts.join('');}};
    window.URL.createObjectURL=()=> 'blob:https://example.test/temporary';
    window.URL.revokeObjectURL=()=>{};
    let file;
    document.addEventListener('click',e=>{
        if (!e.target.hasAttribute('download'))return;
        e.preventDefault();file=e.target.download;
    },{once:false});
    get('#promotionExport').click();
    assert.equal(file,'lumina-promociones-2026-12-01-2026-12-07.csv');
};
try {
    await show();
    assert.equal(lookups.length,0);
    assert.equal(get('.promo-name b').textContent,base.name);
    assert.equal(get('.promo-name i'),null);
    assert.match(get('.promo-line').textContent,/Pausada/);
    assert.match(get('#promotionContribution').textContent,/−\$1,50/);
    assert.equal(get('#promotionPaid').textContent.replace(/\D/g,''),base.paidMinor);
    const all=get('details[data-absence=ALL]');
    all.open=true;
    await tick(()=>all.querySelector('[data-next]'));
    assert.deepEqual(lookups[0],{group:'ALL',offset:'0',fromDate:report.fromDate,throughDate:report.throughDate,branchId:'first'});
    assert.equal(all.querySelectorAll('li').length,20);
    assert.equal(all.querySelector('li b').textContent,'Cliente <b>1');
    assert.equal(all.querySelector('li b b'),null);
    download();
    assert.ok(csv.includes('9007199254740993.12')&&csv.includes('-1.50'));
    assert.ok(csv.includes('"\u0027=Prueba, ""Café"" <i>"')&&csv.includes('"\u0027 @Origen"'));
    assert.doesNotMatch(csv,/Cliente <b>|A<01|2026-11-27/);
    all.querySelector('[data-next]').click();
    await tick(()=>all.querySelector('li b')?.textContent==='Cliente <b>21');
    assert.equal(lookups.at(-1).offset,'20');
    all.querySelector('[data-close-people]').click();
    assert.equal(all.open,false);
    assert.equal(all.querySelector('li'),null);
    const line=get('.promo-line');
    line.open=true;
    const detail=line.querySelector('[data-absence]');
    detail.open=true;
    await tick(()=>detail.querySelector('li'));
    assert.equal(lookups.at(-1).group,'abc');
    line.open=false;
    await tick(()=>!detail.querySelector('li'));
    get('[data-group=kind]').click();
    get('.promo-line').open=true;
    get('[data-absence=POINTS]').open=true;
    await tick(()=>get('[data-absence=POINTS] li'));
    assert.equal(lookups.at(-1).group,'POINTS');
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(get('[data-absence=POINTS]').open,false);
    assert.equal(get('.promo-people li'),null);
    Object.defineProperty(document,'hidden',{value:false,configurable:true});
    get('[data-group=program]').click();
    assert.ok(!get('.promo-people li'));
    hold=true;all.open=true;
    await tick(()=>waiting);
    window.dispatchEvent(new window.Event('pagehide'));
    assert.equal(all.open,false);
    waiting();await delay(15);
    assert.equal(get('.promo-people li'),null);
    waiting=null;all.open=true;
    await tick(()=>waiting);
    active=false;waiting();await delay(15);
    assert.equal(get('.promo-people li'),null);
    active=true;fail=true;
    await show();
    assert.ok(get('[role=alert]'));assert.ok(!get('#promotionPaid'));
    fail=false;get('button').click();
    await tick(()=>get('#promotionPaid'));
    assert.equal(get('#promotionCost').textContent,'$1,95');
    console.log('PROMOTION_PERFORMANCE_DOM_PASS');
} finally {window.close();delete globalThis.window;}

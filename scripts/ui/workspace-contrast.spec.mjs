import assert from 'node:assert/strict';
import {workspaceBrowser} from './workspace-browser.mjs';

// Sample the rendered background under the text. The CSS surface alone misses gradients and transparent layers.
async function contrast(page,selector){
  const item=page.locator(selector).first();
  await item.waitFor();
  await item.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const ink=await item.evaluate(el=>{
    const first=[...el.childNodes].find(n=>n.nodeType===Node.TEXT_NODE && n.textContent.trim());
    const range=document.createRange();
    range.selectNodeContents(first||el);
    const line=Array.from(range.getClientRects()).find(r=>r.width>1);
    const color=getComputedStyle(el).color,saved=el.getAttribute('style');
    el.style.setProperty('-webkit-text-fill-color','transparent','important');
    el.style.setProperty('text-shadow','none','important');
    return {color,saved,x:Math.round(line.x+line.width/2),y:Math.round(line.y+line.height/2)};
  });
  let bg;
  try{
    assert.equal(await item.evaluate(el=>getComputedStyle(el).webkitTextFillColor),'rgba(0, 0, 0, 0)');
    bg=await page.screenshot({clip:{x:ink.x,y:ink.y,width:1,height:1},scale:'css',animations:'disabled'});
  }finally{
    await item.evaluate((el,saved)=>saved===null?el.removeAttribute('style'):el.setAttribute('style',saved),ink.saved);
  }
  const result=await page.evaluate(async({image,color})=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const c=canvas.getContext('2d',{willReadFrequently:true});
    const input=new Blob([Uint8Array.from(atob(image),ch=>ch.charCodeAt(0))],{type:'image/png'});
    const bitmap=await createImageBitmap(input);
    c.drawImage(bitmap,0,0);bitmap.close();
    const read=()=>[...c.getImageData(0,0,1,1).data].slice(0,3);
    const background=read();c.fillStyle=color;c.fillRect(0,0,1,1);
    const foreground=read();
    const lum=rgb=>.05+rgb.reduce((total,u,i)=>{
      const x=u/255;
      return total+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    },0);
    const ratio=lum(background)/lum(foreground);
    return {ratio:Math.max(ratio,1/ratio),foreground,background};
  },{color:ink.color,image:bg.toString('base64')});
  return result;
}

await workspaceBrowser(async({page,actor,business,agencyUser,visit,theme,fit})=>{
  const samples=[
    ['/home','.task-panel .task-action'],
    ['/wallet','.setup-step .setup-action'],
    ['/wallet?section=design','.studio-preview-controls>summary span','#studioSimulationStatus'],
    ['/wallet?section=sales','.counter-steps li:nth-child(2)>span','.counter-steps li.current>span'],
    ['/content','.work-record .request-record-meta'],
    ['/plans','.rate-assistant .rate-inside p','.rate-assistant .rate-cta'],
    ['/dashboard','.inbox-row-actions .inbox-work-action','.inbox-row-actions .inbox-reply'],
  ];
  await visit('/home');
  for(const [mode,material] of [['dark','tinted'],['light','glass']]){
    await theme(mode,material);
    for(const [path,...selectors] of samples){
      await actor(path==='/dashboard'?agencyUser:business.client);
      await visit(path);
      for(const selector of selectors){
        const sample=await contrast(page,selector);
        assert.ok(sample.ratio>=4.5,mode+' '+selector+' '+JSON.stringify(sample));
      }
      await fit();
    }
  }
});
console.log('RESULTADO=CONTRASTE_INTERFAZ_OK');

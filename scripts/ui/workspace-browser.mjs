import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {examplePortal} from './example-portal.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');

export async function workspaceBrowser(run,options={}) {
  const cleanup=[],errors=[];
  const browser=await chromium.launch({headless:true,executablePath:process.env.LOYALTY_UI_CHROMIUM});
  try {
    const fixture=await examplePortal(cleanup,options);
    const {world,business}=fixture;
    const ctx=await browser.newContext({
      viewport:{width:390,height:844},locale:'es-EC',timezoneId:'America/Guayaquil',
      serviceWorkers:'block',colorScheme:'light',reducedMotion:'reduce'
    });
    const actor=async client=>{
      await ctx.clearCookies();
      if (client) {
        const [name,value]=client.cookie.split('=');
        await ctx.addCookies([{url:world.origin,name,value,httpOnly:true,sameSite:'Strict'}]);
      }
    };
    await actor(business.client);
    const page=await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',err=>errors.push(err.message));
    const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url());
    const visit=async path=>{
      const res=await page.goto(world.origin+path);
      assert.equal(res.status(),200,path);
      assert.equal(new URL(page.url()).pathname,new URL(path,world.origin).pathname,path);
      if (path.startsWith('/wallet')) await page.locator('.workspace').first().waitFor();
      await fit();
    };
    const resize=async (width,height=800)=>page.setViewportSize({width,height});
    const theme=async (color,finish='glass')=>page.evaluate(([color,finish])=>{
      for (const [key,value] of [['lumina.appearance',color],['lumina.finish',finish]]) {
        localStorage.setItem(key,value);
        window.dispatchEvent(new StorageEvent('storage',{key,newValue:value}));
      }
    },[color,finish]);
    await run({...fixture,browser,ctx,page,actor,fit,visit,resize,theme});
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    for (const end of cleanup.reverse()) await end();
  }
}

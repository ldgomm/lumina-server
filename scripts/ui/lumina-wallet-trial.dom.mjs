import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { agency, documentFor, password, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import { lastTrialDay, trialDate, trialEnd } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/trial.mjs';
import { localDay } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/shared/domain.mjs';

const {JSDOM}=createRequire(import.meta.url)(process.env.LOYALTY_TEST_JSDOM||'jsdom');
const cleanups=[];
const t={after:fn=>cleanups.push(fn)};
try {
  const native=await fakeLoyalty(t);
  const world=await portal(t,native.origin,{platformToken:native.platformToken});
  const admin=await agency(world);
  const client=world.session();
  async function screen(path,viewer=client) {
    const page=await viewer.get(path);
    assert.equal(page.status,200,path);
    const dom=new JSDOM(page.body,{url:world.origin+path});
    cleanups.push(()=>dom.window.close());
    return dom.window.document;
  }
  const home=await screen('/');
  const entry=home.querySelector('.hero a[href="#loyalty"]');
  assert.match(entry.textContent,/Primer mes gratis/);
  const wallet=home.querySelector(entry.hash).closest('article');
  assert.match(wallet.querySelector('h3').textContent,/primer mes de Wallet es gratis/);
  const registerLink=wallet.querySelector('a');
  const registration=await screen(registerLink.pathname+registerLink.search);
  const preference=registration.querySelector('form input[name=service]').value;
  assert.equal(preference,'WALLET');
  const document=documentFor('trial-dom');
  const signup=await client.post('/register',{company:'Café de prueba',name:'Persona de prueba',category:'CAFE',document,ruc:document+'001',
    phone:'0991234567',password,consent:'yes',service:preference});
  assert.equal(signup.status,303);
  const welcome=await screen(signup.location);
  assert.equal(welcome.querySelector('input[name=service]:checked').value,'WALLET');
  await client.post('/welcome',{service:'LATER'});
  const journey=await screen('/home');
  const banner=journey.querySelector('section[aria-label="Prueba de Wallet"]');
  assert.match(banner.querySelector('h2').textContent,/primer mes de Wallet es gratis/);
  const december=journey.querySelector('.courtesy-notice');
  if(december)assert.ok(banner.compareDocumentPosition(december)&4);
  const checkout=await screen(banner.querySelector('a').pathname);
  const lastDay=trialDate(lastTrialDay(trialEnd(localDay())));
  const facts=checkout.querySelector('.wallet-facts');
  assert.ok(facts.textContent.includes(lastDay));
  const form=checkout.querySelector('form[action="/plans/wallet/choice"]');
  assert.equal(form.querySelector('[name=choice]').value,'start');
  assert.equal((await client.post(form.getAttribute('action'),{choice:'start',confirm:'yes'})).status,303);
  const workspace=await screen('/wallet?section=sales');
  assert.ok(workspace.querySelector('.wallet-plan-link').textContent.includes(lastDay));
  assert.equal(workspace.querySelector('.wallet-plan-link').pathname,'/plans/wallet');
  for(const path of ['/plans','/plans?view=agreements','/plans?view=orders']) {
    for(const viewer of [client,admin]){
      const page=await screen(path,viewer);
      assert.equal(page.querySelector('[href*="black-friday"],[src*="black-friday"],[src*="wallet-season"]'),null);
    }
  }
  console.log('LUMINA_WALLET_TRIAL_DOM_PASS');
} finally {
  for(const cleanup of cleanups.reverse())await cleanup();
}

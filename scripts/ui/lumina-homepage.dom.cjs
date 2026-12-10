// Interaction checks use the production markup with a local document and no network.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require(process.env.LOYALTY_TEST_JSDOM || 'jsdom');
const presentation = resolve(__dirname, '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation');
const script = readFileSync(resolve(presentation, 'assets/homepage.js'), 'utf8');

function checkAppearance(markup) {
  const source = readFileSync(resolve(presentation, 'assets/appearance.js'), 'utf8');
  const dom = new JSDOM(markup, {url: 'https://lumina.test/', runScripts: 'outside-only'});
  const { window } = dom;
  const { document } = window;
  const query = new window.EventTarget();
  query.matches = false;
  const pointer = new window.EventTarget();
  pointer.matches = true;
  const solid = new window.EventTarget();
  solid.matches = false;
  window.matchMedia = text => text.includes('pointer:') ? pointer : text.includes('reduced-transparency') ? solid : query;
  let paint;
  window.requestAnimationFrame = cb => { paint = cb; return 1; };
  window.cancelAnimationFrame = () => { paint = null; };
  const control = document.querySelector('.appearance-control select');
  const palette = document.querySelector('[data-dark-palette]');
  const choose = value => {
    control.value = value;
    control.dispatchEvent(new window.Event('change', {bubbles: true}));
  };
  assert.equal(control.parentElement.hidden, true);
  assert.equal(palette.media, '(prefers-color-scheme: dark)');
  window.localStorage.setItem('lumina.appearance', 'dark');
  window.eval(source);
  const header = document.querySelector('.public-header');
  header.getBoundingClientRect = () => ({left:20, width:200});
  const move = () => header.dispatchEvent(new window.MouseEvent('pointermove', {clientX:170}));
  move();
  assert.equal(typeof paint, 'function');
  paint();
  assert.equal(header.style.getPropertyValue('--glass-x'), '75.0%');
  solid.matches = true;
  solid.dispatchEvent(new window.Event('change'));
  assert.equal(header.style.getPropertyValue('--glass-x'), '');
  paint = null;
  move();
  assert.equal(paint, null);
  solid.matches = false;
  solid.dispatchEvent(new window.Event('change'));
  move();
  header.dispatchEvent(new window.Event('pointerleave'));
  assert.equal(paint, null);
  assert.equal(control.parentElement.hidden, false);
  assert.equal(control.value, 'dark');
  assert.equal(palette.media, 'all');
  choose('light');
  query.matches = true;
  query.dispatchEvent(new window.Event('change'));
  assert.equal(palette.media, 'not all');
  assert.equal(window.localStorage.getItem('lumina.appearance'), 'light');
  choose('system');
  assert.equal(window.localStorage.length, 0);
  assert.equal(palette.media, '(prefers-color-scheme: dark)');
  assert.equal(document.querySelector('meta[name="theme-color"]').content, '#0c1423');
  window.localStorage.setItem('lumina.appearance', 'unknown');
  window.dispatchEvent(new window.StorageEvent('storage', {key: 'lumina.appearance'}));
  assert.equal(control.value, 'system');
  window.localStorage.setItem('lumina.appearance', 'light');
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', {persisted: true}));
  assert.equal(control.value, 'light');
  Object.defineProperty(window, 'localStorage', {get() { throw new Error('Storage disabled'); }});
  choose('dark');
  assert.equal(palette.media, 'all');
  window.close();
}

async function run() {
  const { homepage } = await import(pathToFileURL(resolve(presentation, 'pages/homepage.mjs')));
  checkAppearance(homepage());
  const dom = new JSDOM(homepage(), { url: 'https://lumina.test/', runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  const menu = document.querySelector('details.mobile-menu');
  const summary = menu.querySelector('summary');
  const services = menu.querySelector('a[href="#services"]');
  const demo = document.querySelector('[data-visit-demo]');
  const status = document.querySelector('[data-visit-status]');
  assert.equal(demo.hidden, true);
  assert.equal(status.textContent, '4 de 5 sellos');
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.equal(document.querySelector('.hero a[href="/register"]').textContent.includes('Pedir videos de diciembre') || document.querySelector('.hero a[href="/register"]').textContent.includes('Crear mi cuenta'), true);
  for (const element of document.querySelectorAll('[aria-labelledby]')) {
    for (const id of element.getAttribute('aria-labelledby').split(/\s+/)) assert.ok(document.getElementById(id), id);
  }
  window.eval(script);
  assert.equal(demo.hidden, false);
  menu.open = true;
  services.click();
  assert.equal(menu.open, false);
  menu.open = true;
  services.focus();
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(menu.open, false);
  assert.equal(document.activeElement, summary);
  menu.open = true;
  summary.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.equal(menu.open, true);
  document.querySelector('h1').click();
  assert.equal(menu.open, false);

  demo.focus();
  demo.click();
  assert.match(status.textContent, /Premio disponible.*5 de 5 sellos/);
  assert.equal(document.activeElement, demo);
  assert.equal(demo.textContent.trim(), 'Volver a probar');
  demo.click();
  assert.equal(status.textContent, '4 de 5 sellos');
  assert.equal(demo.textContent.trim(), 'Simular una visita');
  assert.equal(window.localStorage.length, 0);
  assert.equal(window.sessionStorage.length, 0);
  window.close();

  const plain = new JSDOM('<body><a href="/login">Ingresar</a></body>', { runScripts: 'outside-only' });
  assert.doesNotThrow(() => plain.window.eval(script));
  plain.window.close();
  console.log('LUMINA_HOMEPAGE_DOM_PASS');
}

run().catch(error => { console.error(error); process.exitCode = 1; });

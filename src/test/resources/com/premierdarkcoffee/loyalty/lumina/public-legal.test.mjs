import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agency, portal } from './helpers.mjs';

const paths = new Map([
  ['/privacy', 'Política de privacidad'], ['/terms', 'Términos de servicio'], ['/deletion', 'Eliminación de datos'],
]);
const origin = 'https://lumina.premierdarkcoffee.com';

function checkLinks(markup) {
  const nav = markup.match(/<nav class="legal-links"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(nav, 'The footer includes a named legal navigation');
  for (const path of paths.keys()) assert.ok(nav[1].includes('href="'+path+'"'), path);
}

test('each legal URL returns its own Spanish document to a visitor and a crawler', async t => {
  const w = await portal(t);
  for (const [path, title] of paths) {
    for (const url of [path, path+'/', path+'?fbclid=sample']) {
      const r = await w.session().get(url, {headers: {'User-Agent': 'facebookexternalhit/1.1'}});
      assert.equal(r.status, 200);
      assert.equal(r.location, null);
      assert.equal(r.headers.get('set-cookie'), null);
      assert.match(r.headers.get('content-type'), /^text\/html/);
      assert.ok(r.body.includes('<h1>'+title+'</h1>'));
      assert.ok(r.body.includes('rel="canonical" href="'+origin+path+'"'));
      assert.ok(r.body.includes('data-legal-document="'+path.slice(1)+'"'));
      assert.ok(r.body.includes('href="'+path+'" aria-current="page"'));
      assert.ok(r.body.includes('data-dark-palette'));
      assert.doesNotMatch(r.body, /id="login-form"|name="_csrf"|name="password"/);
      checkLinks(r.body);
    }
  }
});

test('legal routes accept HEAD and reject writes while account routes stay protected', async t => {
  const w = await portal(t);
  for (const path of paths.keys()) {
    const head = await fetch(w.origin+path,{method:'HEAD',redirect:'manual'});
    assert.equal(head.status,200);
    assert.match(head.headers.get('content-type'),/^text\/html/);
    assert.equal(await head.text(),'');
    for (const method of ['POST','DELETE']) {
      const r = await fetch(w.origin+path,{method,redirect:'manual'});
      assert.equal(r.status,405);
      assert.equal(r.headers.get('allow'),'GET, HEAD');
      await r.text();
    }
  }
  assert.equal((await w.session().get('/account/provider')).location,'/login');
});

test('deletion instructions provide a real contact without a profile and only designated provider fields with one', async t => {
  const w=await portal(t), client=w.session();
  const first=await client.get('/deletion');
  assert.match(first.body,/https:\/\/www\.instagram\.com\/luminadigital360\//);
  assert.doesNotMatch(first.body,/mailto:/);
  assert.match(first.body,/verificar que te pertenece/);
  w.db.run('INSERT INTO agency_legal(id,legal_name,ruc,address,email,phone,privacy_url,revision,updated_at) VALUES(1,?,?,?,?,?,?,1,?)',
    'Taller & Estudio','1790000000001','Dirección de facturación privada','derechos+datos@example.test',
    '+593991234567','https://example.test/old-notice',new Date().toISOString());
  for (const path of paths.keys()) {
    const page = await client.get(path);
    assert.match(page.body,/Taller &amp; Estudio/);
    assert.match(page.body,/href="mailto:derechos%2Bdatos@example\.test"/);
    assert.doesNotMatch(page.body,/1790000000001|facturación privada|\+593991234567|old-notice/);
  }
  w.db.run('UPDATE agency_legal SET email=? WHERE id=1','privacidad@example.test');
  assert.match((await client.get('/deletion')).body,/mailto:privacidad@example\.test/);
});

test('public entry points and the signed-in portal lead to the same public documents', async t => {
  const w=await portal(t), client=w.session();
  for (const path of ['/','/register','/login','/activate']) checkLinks((await client.get(path)).body);
  const admin=await agency(w);
  checkLinks((await admin.get('/dashboard')).body);
  for (const path of paths.keys()) {
    assert.equal((await admin.get(path)).body, (await client.get(path)).body);
  }
});

test('the public documents cover the connected apps and distinguish disconnecting from requesting erasure', async t => {
  const w=await portal(t), c=w.session();
  const privacy=(await c.get('/privacy')).body, terms=(await c.get('/terms')).body, deletion=(await c.get('/deletion')).body;
  for (const name of ['Lúmina Digital','Meta','OpenAI','Apple Wallet','Google Wallet']) assert.ok(privacy.includes(name),name);
  assert.match(privacy,/href="\/deletion"/);
  assert.match(terms,/condiciones de renovación o cancelación/);
  assert.match(deletion,/Desvincular número/);
  assert.match(deletion,/Para eliminar conversaciones ya registradas/);
});

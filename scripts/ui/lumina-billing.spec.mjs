// Disposable fictional businesses and native responses; never uses real accounts or payments.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { agency, owner, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const cleanup = [], t = { after: fn => cleanup.push(fn) }, output = process.env.LUMINA_UI_EVIDENCE;
const invoiceId = randomUUID(), paymentId = randomUUID(), secondId = randomUUID(), branchInvoiceId=randomUUID();
let browser;
try {
  const payment = { id: paymentId, invoiceId, amountMinor: 499, paidOn: '2026-11-13', method: 'TRANSFER', reference: 'TRANSFERENCIA-001', invoiceDescription: 'Contenido mensual · noviembre', reversed: false };
  const invoice = { id: invoiceId, description: payment.invoiceDescription, amountMinor: 5000, paidMinor: 499, remainingMinor: 4501, dueOn: '2026-11-30', status: 'PARTIAL' };
  const walletBilling={balanceMinor:661,overdueMinor:500,nextCut:{invoiceId:secondId,invoiceCount:1,remainingMinor:500,dueOn:'2026-11-01'}};
  let native;
  const account = (id, offset = 0) => ({
    business: { id, name: native.businesses.get(id)?.name }, today: '2026-11-14', offset,
    summary: { balanceMinor: 5162, overdueMinor: 500, nextDueOn: '2026-11-01', invoiceCount: 3 },
    walletBilling,
    invoices: [invoice, { ...invoice, id: secondId, description: 'Wallet de octubre', amountMinor: 500, paidMinor: 0, remainingMinor: 500, dueOn: '2026-11-01', status: 'OVERDUE',walletDue:true },
      { ...invoice,id:branchInvoiceId,description:'Alta de sucursal',amountMinor:161,paidMinor:0,remainingMinor:161,dueOn:'2026-12-15',status:'OPEN',walletDue:true }],
    payments: [payment,{...payment,id:branchInvoiceId,reference:'REVISIÓN-PA-802',paidOn:'2026-10-05',
      amountMinor: 800, reversed:true,invoiceDescription:'Primera sucursal'}], paymentCount: 2,
    membership: { branchMonthlyMinor: 998, nextChargeOn: '2027-01-01', plan: { name: 'Wallet mensual', feeMinor: 499, intervalMonths: 1, recurring: true, walletAgreement: { ownerName: 'Responsable de prueba' } } },
  });
  const receipt = id => ({ business: account(id).business, today: '2026-11-14', payment, invoice });
  native = await fakeLoyalty(t, null, {
    transfers:({tenant,method})=>{
      assert.equal(method,'GET');
      const common={invoiceId,walletCut:false,description:payment.invoiceDescription,dueOn:invoice.dueOn,
        currency:'USD',paidOn:payment.paidOn,method:'TRANSFER'};
      return {body:{tenant,hasMore:false,rows:[
        {...common,id:paymentId,amountMinor:499,reference:'RECIBO-001',state:'CONFIRMED',paymentId},
        {...common,id:secondId,amountMinor:900,reference:'SEÑAL-092',state:'PENDING'}
      ]}};
    },
    collections: tenants=>tenants.map(tenant=>({tenant,currency:'USD',today:'2026-11-14',walletBilling})),
    account: (company, url) => account(company.id, Number(url.searchParams.get('offset') || 0)),
    receipt: company => ({ body: receipt(company.id) }),
    administration: async call => {
      const [, , , , id, action] = call.path.split('/');
      if (call.method === 'GET') return { body: action === 'access' ? { state: 'ACTIVE', version: 1 } : action === 'payments' ? receipt(id) : account(id) };
      return { status: 503, body: { message: 'Prueba de interrupción: vuelve a comprobar este envío.' } };
    },
  });
  const world = await portal(t, native.origin, { platformToken: native.platformToken });
  const admin = await agency(world), company = await owner(world, 'Estudio Aurora · Café y pan artesanal', 1);
  const base = '/admin/businesses/' + company.id;
  browser = await chromium.launch({ headless: true, ...(process.env.LOYALTY_UI_CHROMIUM ? { executablePath: process.env.LOYALTY_UI_CHROMIUM, args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {}) });
  if (output) await mkdir(output, { recursive: true });
  const errors = [], contexts = [];
  for (const [role, session] of [['agency', admin], ['owner', company.client]]) {
    const context = await browser.newContext({ reducedMotion: 'reduce' }); contexts.push(context);
    await context.addCookies([{ name: 'lumina_session', value: session.cookie.split('=')[1], url: world.origin, httpOnly: true, sameSite: 'Strict' }]);
    await context.route('**/*', route => new URL(route.request().url()).origin === world.origin ? route.continue() : route.abort());
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
    const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${role}: overflow at ${page.url()}`);
    const accountPath = role === 'agency' ? base : '/billing';
    for (const width of [320, 390, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [name, path] of [...(role === 'agency' ? [['directory', '/businesses'],['collections','/businesses/wallet-collections']] : []), ['overview', accountPath], ['invoices', accountPath + '?view=charges'], ['payments', accountPath + '?view=payments'], ['receipt', accountPath + '/payments/' + paymentId]]) {
        const response = await page.goto(world.origin + path); assert.equal(response.status(), 200); await fit();
        if (output && [390, 1440].includes(width)) await page.screenshot({ path: resolve(output, `${role}-${name}-${width}.png`), fullPage: true });
        if(name==='invoices' && width===320){
          const find=page.getByRole('searchbox',{name:'Buscar en los cargos'});
          const entries=page.locator('[data-ledger] [data-entry]:visible');
          const originalUrl=page.url();
          for(const q of ['45.01 noviembre','45,01 30/11/2026','2026-11-30 parcial']){
            await find.fill(q);
            assert.equal(await entries.count(),1,q);
            assert.match(await entries.first().innerText(),/Contenido mensual/);
          }
          await find.fill('efectivo');
          assert.equal(await entries.count(),0);
          await find.press('Escape');
          assert.equal(await entries.count(),3);
          await page.locator('[data-filter]').filter({hasText:'Vencido'}).click();
          await find.fill('45.01');
          assert.equal(await entries.count(),0);
          assert.match(await page.locator('[data-match]').innerText(),/Prueba con/);
          await page.locator('[data-filter=all]').click();
          assert.equal(await entries.count(),1);
          assert.equal(page.url(),originalUrl);
          await page.locator('[data-ledger] [data-clear]').click();
          assert.equal(await entries.count(),3);
          await fit();
        }
        if(name==='payments'){
          const find=page.getByRole('searchbox',{name:'Buscar en los pagos'});
          await find.fill('revisIon-pa-802 8.00');
          const only=page.locator('[data-ledger] [data-entry]:visible');
          assert.equal(await only.count(),1);
          assert.equal(await only.getAttribute('data-entry'),'reversed');
          assert.equal(await page.locator('[data-filter=paid] span').innerText(),'0');
          assert.equal(await only.locator('[data-ledger-action]').evaluate(el=>{
            const rect=el.getBoundingClientRect();
            return rect.width>0&&rect.left>=0&&rect.right<=innerWidth;
          }),true);
          assert.equal(page.url(),world.origin+path,'La búsqueda de pagos no modifica la URL.');
          assert.equal(await page.evaluate(()=>[localStorage,sessionStorage].some(store=>JSON.stringify(store).includes('pa-802'))),false);
          await fit();
          await find.press('Escape');
          assert.equal(await page.locator('[data-entry=paid]').getAttribute('href'),accountPath+'/payments/'+paymentId);
        }
        if (role === 'owner') assert.equal(await page.locator('form[action*="/admin/"]').count(), 0);
      }
      if(width===320){
        const transfers=await page.goto(world.origin+accountPath+'/transfers');
        assert.equal(transfers.status(),200);
        const find=page.getByRole('searchbox',{name:'Buscar en las transferencias'});
        await find.fill('senal 13/11/2026 9.00');
        const visible=page.locator('.transfer-item:visible');
        assert.equal(await visible.count(),1);
        assert.equal(await visible.getAttribute('data-entry'),'PENDING');
        if(role==='agency'){
          assert.ok(await visible.locator('[name=confirm]').isVisible());
          assert.equal(await visible.locator('[name=confirm]').isChecked(),false);
          await find.fill('verifiqué');
          assert.equal(await visible.count(),0);
        }else assert.equal(await visible.locator('.transfer-review').count(),0);
        await find.press('Escape');assert.equal(await visible.count(),2);
        await fit();
      }
      if (role === 'agency') {
        await page.goto(world.origin + base + '?view=charges');
        await page.locator('.billing-action').first().locator('summary').click();
        await fit();
        assert.equal(await page.getByLabel('Importe recibido (USD)').first().inputValue(), '45.01');
        if (output && width === 390) await page.screenshot({ path: resolve(output, 'agency-payment-form-390.png'), fullPage: true });
        await page.locator('.control-state-editor summary').first().click();
        await page.locator('[name=state][value=CLOSED]').check();
        assert.equal(await page.locator('[name=state]:checked').count(), 1);
        assert.match(await page.locator('[data-state-effect=CLOSED]').innerText(), /próximos cargos/);
        await fit();
      }
    }
    if (role === 'agency') {
      await page.goto(world.origin + '/businesses');
      await page.getByLabel('Buscar negocio o contacto').fill('aurora'); await page.getByRole('button', { name: 'Buscar', exact: true }).click();
      // The old list can contain this same business. Wait for the filtered
      // document and its responsive navigation before choosing the action.
      await page.waitForURL(url=>url.pathname==='/businesses'&&url.searchParams.get('q')==='aurora'&&url.hash==='#directory-matches',{waitUntil:'load'});
      assert.equal(await page.locator('.business-directory-row').count(), 1);
      const businessRow = page.locator('.business-directory-row');
      assert.equal(await businessRow.getByRole('link', { name: 'Equipo y permisos', exact: true }).getAttribute('href'), base + '/team');
      assert.equal(await businessRow.getByRole('link', { name: 'Cobros de Wallet', exact: true }).getAttribute('href'), base + '?view=wallet');
      const group=page.locator('.directory-follow');
      const wide=page.viewportSize().width>=1025;
      assert.equal(await group.evaluate(el=>el.open),wide);
      assert.equal(await group.locator('summary').isVisible(),!wide);
      if(!wide)await group.locator('summary').click();
      await page.getByRole('link',{name:'Cobros pendientes de Wallet',exact:true}).click();
      await page.getByRole('link',{name:/^Vencidos 1$/}).click();
      assert.match(await page.locator('.collection-rows').innerText(),/6,61 pendientes/);
      await page.getByRole('link',{name:'Revisar cobro'}).click();
      const settle=page.locator('.billing-charge').filter({hasText:'Registrar pago de'});
      await settle.locator('summary').click();
      assert.equal(await settle.getByLabel('Pago completo de Wallet (USD)').inputValue(),'5.00');
      assert.equal(await settle.locator('[name=confirm]').isChecked(),false);
      await page.goto(world.origin + base + '?view=charges');
      const form = page.locator('.billing-action').first().locator('form');
      await page.locator('.billing-action').first().locator('summary').click();
      const requestKey = await form.locator('[name=requestKey]').inputValue();
      await form.getByLabel('Referencia o comprobante').fill('BORRADOR-CONSERVADO');
      const find=page.getByRole('searchbox',{name:'Buscar en los cargos'});
      await find.fill('BORRADOR-CONSERVADO');
      assert.equal(await form.isVisible(),false);
      await find.press('Escape');
      assert.equal(await form.getByLabel('Referencia o comprobante').inputValue(),'BORRADOR-CONSERVADO');
      await form.getByLabel('Verifiqué que el pago fue recibido.').check();
      await form.getByRole('button', { name: 'Guardar pago', exact: true }).click();
      await page.getByRole('heading', { name: 'Revisa el pago enviado' }).waitFor();
      const retry = page.locator('form').filter({ has: page.getByRole('button', { name: 'Comprobar y guardar pago' }) });
      assert.equal(await retry.locator('[name=requestKey]').inputValue(), requestKey);
      assert.equal(await retry.getByLabel('Referencia o comprobante').inputValue(), 'BORRADOR-CONSERVADO');
      assert.equal(await retry.locator('[name=confirm]').isChecked(), false);
    }
    await page.goto(world.origin + accountPath + '/payments/' + paymentId);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.site-header').isVisible(), false);
    assert.equal(await page.locator('.payment-receipt').isVisible(), true);
    if (output) await page.screenshot({ path: resolve(output, `${role}-receipt-print.png`), fullPage: true });
    await page.emulateMedia({ media: 'screen' });
    const downloaded = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Descargar comprobante' }).click();
    const download = await downloaded;
    assert.equal(download.suggestedFilename(), 'comprobante-' + paymentId + '.txt');
    assert.equal(await download.failure(), null);
  }
  // Native controls remain usable with scripts disabled.
  const nojs = await browser.newContext({ javaScriptEnabled: false });
  await nojs.addCookies([{ name: 'lumina_session', value: admin.cookie.split('=')[1], url: world.origin, httpOnly: true, sameSite: 'Strict' }]);
  const page = await nojs.newPage(); await page.goto(world.origin + base + '?view=charges');
  await page.locator('.control-state-editor summary').first().click(); assert.equal(await page.locator('[data-state-effect]:visible').count(), 3);
  await page.locator('.billing-action').first().locator('summary').click(); assert.equal(await page.getByLabel('Importe recibido (USD)').first().isVisible(), true);
  assert.deepEqual(errors, []);
  if (output) await writeFile(resolve(output, 'result.json'), JSON.stringify({ status: 'PASS', widths: [320, 390, 1024, 1440], roles: ['agency', 'owner'], data: 'fictional', print: true, noJavaScript: true, retainedPaymentDraft: true }, null, 2));
  console.log('RESULTADO=LUMINA_BILLING_BROWSER_PASS');
} catch (error) {
  if (output) { await mkdir(output, { recursive: true }); await writeFile(resolve(output, 'error.txt'), String(error.stack || error)); }
  console.error(error.message?.slice(0,600),error.stack?.split('\n').find(x=>x.includes('billing.spec')));
  console.log('RESULTADO=LUMINA_BILLING_BROWSER_FAILED'); process.exitCode = 1;
} finally { if (browser) await browser.close(); for (const close of cleanup.reverse()) await close(); }

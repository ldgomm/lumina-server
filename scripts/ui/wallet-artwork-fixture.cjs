// Optional local Java renderer for intercepted UI tests; never call a live issuer or customer API.
// Playwright routing skips the browser cache. Limit parallel work on the one
// temporary renderer, retaining the per-request deadline and validating every PNG.
const waiting = [];
let available = 2;
async function renderPng(url) {
    if (available > 0) available--;
    else await new Promise(resolve => waiting.push(resolve));
    try {
        const response = await fetch(url, {redirect:'error',signal:AbortSignal.timeout(10000)});
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png'))
            throw Error('Missing real artwork: ' + url.pathname + ' (' + response.status + ')');
        return Buffer.from(await response.arrayBuffer());
    } finally {
        if (waiting.length) waiting.shift()();
        else available++;
    }
}

module.exports = async function renderFixture(route, url) {
    const origin = process.env.LOYALTY_UI_ARTWORK_ORIGIN;
    if (!origin) return false;
    const base = new URL(origin);
    if (base.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(base.hostname) || base.username || base.password)
        throw Error('The artwork fixture must be a local HTTP renderer.');
    if (!/^\/wallet\/art\/v\d+\//.test(url.pathname)) throw Error('Not an artwork URL.');
    const body = await renderPng(new URL(url.pathname + url.search, base));
    await route.fulfill({body, contentType:'image/png'});
    return true;
};

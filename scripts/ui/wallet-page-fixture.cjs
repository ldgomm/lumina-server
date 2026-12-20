'use strict';
// Serve only the packaged public Wallet files. Tests intercept their own API calls separately.
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const resources = path.resolve(__dirname, '../../src/main/resources/com/premierdarkcoffee/loyalty');
const files = new Map();
function publish(prefix, directory, names) {
    for (const name of names) files.set(prefix + name, path.join(resources, directory, name));
}
publish('/', 'presentation/loyalty', [
    'index.html', 'platform.html', 'app.js', 'style.css', 'wallet-ui.js', 'commercial.css', 'commercial.js',
    'promotion-editor.js', 'promotion-performance.mjs', 'jsqr.js', 'scanner.js', 'engagement.js', 'experience.js'
]);
publish('/app/', 'presentation/customer-wallet', ['icon-180.png','icon-192.png','join.js','join.css','manifest.webmanifest']);
publish('/assets/', 'lumina/presentation/assets', ['appearance.js','appearance.css','appearance-dark.css','workspace-surfaces.css']);
const types = {js:'application/javascript', mjs:'application/javascript', css:'text/css', html:'text/html',
    png:'image/png', webmanifest:'application/manifest+json'};
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

module.exports = async function walletPage(route, unknown) {
    const request = route.request();
    const {pathname} = new URL(request.url());
    const name = pathname === '/' || /^\/join\/[\w-]+$/.test(pathname) ? '/index.html'
        : pathname === '/platform' ? '/platform.html' : pathname;
    const file = files.get(name);
    if (!file || request.method() !== 'GET') {
        if (unknown) return unknown(pathname);
        return route.fulfill({status:404});
    }
    let body = await readFile(file);
    // Same addition as commercialWeb in CommercialRoutes.kt. The shared index already owns its assets.
    if (name === '/platform.html' && !body.includes('/experience.js'))
        body = body.toString().replace('</head>', '<script src="/experience.js" defer></script></head>');
    return route.fulfill({body, contentType:types[path.extname(file).slice(1)],
        headers:{'content-security-policy':csp,'cache-control':'no-store'}});
};

module.exports.emptyPerformance = function emptyPerformance(business,branches,metrics){
    const {fromDate,throughDate,previousFromDate,previousThroughDate,purchases,salesMinor}=metrics;
    return {currency:business.currency,timezone:business.timezone,branches,branchId:null,programs:[],byKind:[],
        fromDate,throughDate,previousFromDate,previousThroughDate,settings:{revision:0,marginBps:null,rewards:[]},
        sales:{tickets:purchases,paidMinor:String(salesMinor)},
        summary:{id:'ALL',buyers:0,repeatBuyers:0,tickets:0,shared:0,claims:0,standalone:0,absent:0,previousBuyers:0,
            paidMinor:'0',previousPaidMinor:'0',discountMinor:'0',knownCostMinor:'0',missingCosts:0,missingPrices:0,
            incentiveMinor:'0',benefitMinor:'0',contributionMinor:null}};
};

import { fileURLToPath } from 'node:url';
import { agency, owner, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import { upcomingCut } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/memberships/cut-outlook.mjs';
import { assistantProviders } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/providers.mjs';

// The preview and browser suites use the same fictional business and isolated stores.
export async function examplePortal(cleanup,{assistant=assistantProviders({}),radar}={}) {
  const fixture = {after: callback => cleanup.push(callback)};
  const assets = fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/presentation/loyalty/', import.meta.url));
  function customerActivity(days) {
    const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0,10);
    return {
      from: date(1-days), through: date(0), timezone: 'America/Guayaquil', customers: [],
      summary: {periodPurchases:0, periodSpentMinor:0, periodBuyers:0, periodClaimedRewards:0, registeredCustomers:0, nearCustomers:0, readyCustomers:0, inactiveCustomers:0, newCustomers:0},
    };
  }
  const design = {
    displayName:'Café del Patio', background:'#173a42', foreground:'#ffffff', label:'#d5ece4',
    featuredProgramId:null, stampSymbol:'★', artworkStyle:'GRADIENT', composition:'PANORAMA',
    welcome:'Bienvenido', usage:'Presenta tu código en caja.', birthdayMessage:'Feliz cumpleaños', logoPng:null,
  };
  const account = business => ({
    business, today:new Date().toISOString().slice(0,10), branchCount:2, membership:null,
    invoices:[], payments:[], paymentCount:0, offset:0, summary:{balanceMinor:0,overdueMinor:0,invoiceCount:0}
  });
  const enrollmentPreview = fileURLToPath(new URL('../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/presentation/assets/', import.meta.url));
  const outlook = (_id,cut) => ({cut:cut||upcomingCut(),branches:2,revision:0,lines:[],bills:[]});
  const wallet = await fakeLoyalty(fixture, assets, {customerActivity, design, account, enrollmentPreview, outlook, radar});
  const world = await portal(fixture, wallet.origin, {platformToken: wallet.platformToken}, {assistant});
  const agencyUser = await agency(world);
  const business = await owner(world, 'Café del Patio', 'preview');
  await agencyUser.post('/agency/businesses/verify?company=' + business.id);
  await business.client.post('/requests', {type:'CONTENT', channel:'SOCIAL', service:'VIDEO', quantity:'1', title:'Fotos y video del menú', brief:'Mostrar la preparación del café.', phone:'0991234567'});
  await business.client.post('/services/activate', {service:'AI'});
  return {world, wallet, business, agencyUser};
}

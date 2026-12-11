import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { agency, documentFor, owner, password, portal } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { fakeLoyalty } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/loyalty-fixture.mjs';
import { assistantProviders } from '../../src/main/resources/com/premierdarkcoffee/loyalty/lumina/assistant/providers.mjs';

const cleanup = [];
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
const wallet = await fakeLoyalty(fixture, assets, {customerActivity, design, account, enrollmentPreview});
const world = await portal(fixture, wallet.origin, {platformToken: wallet.platformToken}, {assistant: assistantProviders({})});
const agencyUser = await agency(world);
const business = await owner(world, 'Café del Patio', 'preview');
await agencyUser.post('/agency/businesses/verify?company=' + business.id);
await business.client.post('/requests', {type:'CONTENT', channel:'SOCIAL', service:'VIDEO', quantity:'1', title:'Fotos y video del menú', brief:'Mostrar la preparación del café.', phone:'0991234567'});
await business.client.post('/services/activate', {service:'AI'});

console.log('Vista local de Lúmina con datos de ejemplo');
console.log(world.origin);
console.log('En Ingresar, usa una de estas cuentas de ejemplo.');
console.log('Negocio · Cédula ' + documentFor('negociopreview@example.test'));
console.log('Agencia · Cédula 1748225842');
console.log('Contraseña de ambas cuentas de ejemplo · ' + password);
const tenant=world.db.get('SELECT loyalty_tenant FROM companies WHERE id=?',business.id).loyalty_tenant;
const enrollment=wallet.businesses.get(tenant);
if (enrollment) console.log('Registro por QR de ejemplo (sin guardar datos): '+wallet.origin+'/join/'+enrollment.slug);
console.log('Cierra la vista con Control+C.');
if (process.platform === 'darwin' && process.stdout.isTTY) {
  const open = spawn('open', [world.origin], {detached:true, stdio:'ignore'});
  open.on('error', () => {});
  open.unref();
}
let stopping = false;
async function finish() {
  if (stopping) return;
  stopping = true;
  for (const close of cleanup.reverse()) await close();
}
process.once('SIGINT', finish);
process.once('SIGTERM', finish);

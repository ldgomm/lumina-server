import { spawn } from 'node:child_process';
import { documentFor, password } from '../../src/test/resources/com/premierdarkcoffee/loyalty/lumina/helpers.mjs';
import { examplePortal } from './example-portal.mjs';

const cleanup = [];
const {world, wallet, business} = await examplePortal(cleanup);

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

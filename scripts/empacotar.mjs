// Monta o Glass para Windows como programa: app-windows/Glass/Glass.exe (roda sem Node instalado).
// Faz o que o @electron/packager faria: runtime do Electron (já conferido por SHA-256) + app em resources/app.
import { cpSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

const aqui = (p) => new URL(`../${p}`, import.meta.url);
const destino = aqui('app-windows/Glass/');
if (!existsSync(aqui('dist/index.html'))) throw new Error('Rode "npm run build" antes de empacotar.');
if (!existsSync(aqui('node_modules/electron/dist/electron.exe'))) throw new Error('Electron ausente: rode "node scripts/instalar-electron.mjs".');

rmSync(destino, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); // antivírus/encerramento travam o .exe por instantes
cpSync(aqui('node_modules/electron/dist/'), destino, { recursive: true });
rmSync(new URL('resources/default_app.asar', destino), { force: true }); // app de exemplo do Electron
renameSync(new URL('electron.exe', destino), new URL('Glass.exe', destino));

const app = new URL('resources/app/', destino);
const pkg = JSON.parse(readFileSync(aqui('package.json'), 'utf8'));
for (const p of ['dist', 'desktop', 'scripts/pareamento.js', 'scripts/controle.js', 'scripts/mirror-signal.js', 'node_modules/@vitejs/plugin-basic-ssl']) {
  cpSync(aqui(p), new URL(p, app), { recursive: true });
}
// certificado que o celular já aceitou: o programa o reaproveita (sem novo aviso de "conexão não particular")
if (existsSync(aqui('node_modules/.vite/basic-ssl/_cert.pem'))) {
  cpSync(aqui('node_modules/.vite/basic-ssl/_cert.pem'), new URL('certificado-inicial/_cert.pem', app));
}
writeFileSync(new URL('package.json', app), JSON.stringify({
  name: 'glass', productName: 'Glass', version: pkg.version, type: 'module', main: 'desktop/main.js',
}, null, 2));
console.log(`Pronto: ${new URL('Glass.exe', destino).pathname.slice(1)}`);

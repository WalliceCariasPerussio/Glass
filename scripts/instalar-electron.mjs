// Instala o binário do Electron sem o instalador oficial (que exige Node 22; aqui temos Node 18).
// Faz o mesmo que node_modules/electron/install.js: baixa da release oficial, confere o SHA-256 e extrai.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const raiz = new URL('../node_modules/electron/', import.meta.url);
const { version } = JSON.parse(readFileSync(new URL('package.json', raiz), 'utf8'));
const dist = new URL('dist/', raiz);
if (existsSync(new URL('electron.exe', dist)) && existsSync(new URL('path.txt', raiz))) process.exit(0);

const arquivo = `electron-v${version}-win32-x64.zip`;
const base = `https://github.com/electron/electron/releases/download/v${version}/`;
const baixar = async (url) => {
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  return Buffer.from(await r.arrayBuffer());
};
console.log(`Baixando ${arquivo}…`);
const [zip, somas] = await Promise.all([baixar(base + arquivo), baixar(`${base}SHASUMS256.txt`)]);
const esperado = somas.toString().split('\n').find((l) => l.trim().endsWith(arquivo))?.split(' ')[0];
const obtido = createHash('sha256').update(zip).digest('hex');
if (!esperado || esperado !== obtido) throw new Error(`SHA-256 não confere (${obtido} ≠ ${esperado})`);
const tmp = join(tmpdir(), arquivo);
writeFileSync(tmp, zip);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Expand-Archive', '-LiteralPath', tmp, '-DestinationPath', dist.pathname.slice(1)]);
writeFileSync(new URL('path.txt', raiz), 'electron.exe');
rmSync(tmp);
console.log(`Electron ${version} instalado (SHA-256 conferido).`);

// Gera o motor do app Glass OS (glass-os/): o app web num HTML só (JS e CSS embutidos, miniaturas inline)
// + os arquivos grandes que o app entrega ao motor pela ponte (wasm/modelo das mãos e panoramas dos mundos).
// Uso: npm run motor   (depois: cd glass-os && npx expo start)
import { build } from 'vite';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const saida = join(raiz, 'node_modules/.motor');
await build({
  root: raiz, configFile: false, publicDir: false, logLevel: 'warn',
  build: {
    outDir: saida, emptyOutDir: true, assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false,
    rollupOptions: { input: join(raiz, 'index.html'), output: { inlineDynamicImports: true } },
  },
});

let html = readFileSync(join(saida, 'index.html'), 'utf8');
const arq = (src) => readFileSync(join(saida, src.replace(/^\//, '')), 'utf8');
html = html
  .replace(/<link rel="manifest"[^>]*>\s*/, '') // o app não é um site instalável
  .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_, src) => `<script type="module">${arq(src).replace(/<\/script/gi, '<\\/script')}</script>`)
  .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/, (_, href) => `<style>${arq(href)}</style>`);
if (/src="\/assets|href="\/assets/.test(html)) throw new Error('sobrou arquivo externo no motor');

const app = join(raiz, 'glass-os');
mkdirSync(join(app, 'motor'), { recursive: true });
writeFileSync(join(app, 'motor/motor.js'), `// gerado por scripts/motor.mjs — não edite\nexport default ${JSON.stringify(html)};\n`);

// arquivos grandes: os mesmos nomes que src/arquivos.js pede
const dest = join(app, 'assets/motor');
rmSync(dest, { recursive: true, force: true });
mkdirSync(join(dest, 'mundos'), { recursive: true });
const mapa = {};
const copiar = (de, para, nome) => { cpSync(join(raiz, de), join(dest, para)); mapa[nome] = para; };
copiar('public/mediapipe/vision_wasm_internal.js', 'vision_wasm_internal.js.txt', 'mediapipe/vision_wasm_internal.js');
copiar('public/mediapipe/vision_wasm_internal.wasm', 'vision_wasm_internal.wasm', 'mediapipe/vision_wasm_internal.wasm');
copiar('public/models/hand_landmarker.task', 'hand_landmarker.task', 'models/hand_landmarker.task');
for (const f of readdirSync(join(raiz, 'public/mundos'))) copiar(`public/mundos/${f}`, `mundos/${f}`, `mundos/${f}`);
writeFileSync(join(app, 'motor/arquivos.js'), `// gerado por scripts/motor.mjs — não edite\nexport default {\n${
  Object.entries(mapa).map(([n, p]) => `  ${JSON.stringify(n)}: require(${JSON.stringify(`../assets/motor/${p}`)}),`).join('\n')}\n};\n`);
console.log(`motor: ${(html.length / 1024).toFixed(0)} KB · ${Object.keys(mapa).length} arquivos em glass-os/assets/motor`);

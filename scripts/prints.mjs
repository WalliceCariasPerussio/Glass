// Prints de comparação do visual (npm run prints): os três cenários de prints-glass/ (início, mundos, mesa) em 1440×810,
// salvos em prints-glass/depois/ (os originais na raiz de prints-glass/ não são tocados).
// Uso: node scripts/prints.mjs [pasta-de-saída] [--extras]  (--extras: também celular em pé, painel Apps e headset)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const saida = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? join(raiz, 'prints-glass/depois');
const extras = process.argv.includes('--extras');
const PORTA = 8446, URL_BASE = `https://localhost:${PORTA}/`;
const G = (g) => (g * Math.PI) / 180;
const CENAS = [
  { nome: 'inicio', mundo: 'alps_field', janelas: [{ app: 'sistema', yaw: G(21), pitch: G(-5) }, { app: 'relogio', yaw: G(-21), pitch: G(-5) }] },
  { nome: 'mundos', mundo: 'shanghai_bund', janelas: [{ app: 'mundos', yaw: 0, pitch: G(-5) }] },
  { nome: 'mesa', mundo: 'the_sky_is_on_fire', janelas: [{ app: 'relogio', yaw: G(21), pitch: G(-2) }, { app: 'calc', yaw: G(-20), pitch: G(0), w: 0.42 }] },
];

const sh = (cmd) => spawn(cmd, { cwd: raiz, shell: true, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, erro) => sh('npx vite build --logLevel warn').on('exit', (c) => (c ? erro(new Error('build falhou')) : ok())));
const servidor = sh(`npx vite preview --port ${PORTA} --strictPort`);
await new Promise((ok) => servidor.stdout.on('data', (d) => /localhost/.test(d) && ok()));
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
mkdirSync(saida, { recursive: true });

async function abrir({ largura = 1440, altura = 810, mobile = false, mundo, janelas }) {
  const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, ignoreHTTPSErrors: true, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 3 : 1 });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-12-13T13:40:00')); // mesmo horário dos prints originais
  await page.route(/\/(mediapipe|models)\//, (r) => r.abort()); // sem câmera nem IA: só a interface
  await page.addInitScript((s) => { if (!sessionStorage.getItem('pronto')) { localStorage.setItem('glass.os', JSON.stringify(s)); sessionStorage.setItem('pronto', '1'); } }, { v: 1, mundo, janelas });
  await page.goto(URL_BASE);
  await page.evaluate(() => { document.querySelector('#start').hidden = true; });
  await page.waitForFunction(() => glass.scene3d.mundo.visible, null, { timeout: 30_000 });
  await page.waitForTimeout(1500); // abertura das janelas e miniaturas
  return { ctx, page };
}

for (const c of CENAS) {
  const { ctx, page } = await abrir(c);
  await page.screenshot({ path: join(saida, `${c.nome}.jpg`), type: 'jpeg', quality: 90 });
  await ctx.close();
  console.log(`✔ ${c.nome}.jpg`);
}
if (extras) { // conferência: celular em pé com o painel Apps aberto e o modo headset
  const { ctx, page } = await abrir({ largura: 390, altura: 844, mobile: true, ...CENAS[0] });
  await page.screenshot({ path: join(saida, 'extra-celular.jpg'), type: 'jpeg', quality: 85 });
  await page.click('#apps-btn');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(saida, 'extra-celular-apps.jpg'), type: 'jpeg', quality: 85 });
  await page.click('#apps-btn');
  await page.click('#menu-btn');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(saida, 'extra-celular-mais.jpg'), type: 'jpeg', quality: 85 });
  await ctx.close();
  const h = await abrir({ largura: 844, altura: 390, mobile: true, ...CENAS[0] });
  await h.page.evaluate(() => glass.actions.stereo());
  await h.page.waitForTimeout(1200);
  await h.page.screenshot({ path: join(saida, 'extra-headset.jpg'), type: 'jpeg', quality: 85 });
  await h.ctx.close();
  console.log('✔ extras');
}
await browser.close();
// no Windows o kill do shell deixa o vite vivo (segura a porta): derruba a árvore inteira
if (process.platform === 'win32') spawn(`taskkill /pid ${servidor.pid} /T /F`, { shell: true, stdio: 'ignore' }).on('exit', () => process.exit(0));
else { servidor.kill(); process.exit(0); }

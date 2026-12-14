import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { OneEuro, coverMap, createGestureEngine } from '../src/gestures.js';
import { createSignal, createScreenSignal } from '../scripts/mirror-signal.js';
import { createPareamento } from '../scripts/pareamento.js';
import { headsetLayout } from '../src/headset.js';
import { readFileSync } from 'node:fs';

const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
// Mão sintética: indicador (8) em (nx, ny); d = distância polegar-indicador em metros (base: pulso→MCP = 9 cm)
function hand(nx, ny, d, label = 'Right', score = 0.95) {
  const lm = Array.from({ length: 21 }, () => P(nx, ny));
  lm[0] = P(nx, ny + 0.1);
  const w = Array.from({ length: 21 }, () => P());
  w[5] = P(0, -0.09); w[8] = P(d, 0);
  return { lm, w, h: [{ categoryName: label, score }] };
}
const frame = (...hs) => ({ landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w), handedness: hs.map((h) => h.h) });
const map = (x, y) => ({ x: x * 1000, y: y * 1000 });
const OPEN = 0.08, PINCH = 0.01, HALF = 0.035; // razões ≈ 0.89, 0.11, 0.39
const DT = 33;

function runner() {
  const eng = createGestureEngine();
  let t = 0;
  const step = (...hs) => eng.update(frame(...hs), (t += DT), map);
  return { eng, step };
}
const types = (ev) => ev.filter((e) => e.type !== 'move').map((e) => e.type);

test('One Euro reduz tremor com a mão parada', () => {
  const f = new OneEuro();
  let maxDev = 0;
  for (let i = 0; i < 60; i++) {
    const y = f.filter(100 + (i % 2 ? 3 : -3), i / 30);
    if (i > 20) maxDev = Math.max(maxDev, Math.abs(y - 100));
  }
  assert.ok(maxDev < 1.5, `desvio ${maxDev}`);
});

test('coverMap: centro do vídeo cai no centro da tela; espelhamento inverte x', () => {
  const m = coverMap(1280, 720, 390, 844, false);
  assert.deepEqual(m(0.5, 0.5), { x: 195, y: 422 });
  const mm = coverMap(1280, 720, 390, 844, true);
  assert.ok(Math.abs(mm(0.6, 0.5).x - (390 - m(0.6, 0.5).x)) < 1e-9);
});

test('clique exige pinça em 2 quadros e solta com histerese', () => {
  const { eng, step } = runner();
  for (let i = 0; i < 5; i++) step(hand(0.5, 0.5, OPEN));
  assert.deepEqual(types(step(hand(0.5, 0.5, PINCH))), []);       // 1 quadro: ainda não
  assert.deepEqual(types(step(hand(0.5, 0.5, PINCH))), ['down']); // 2 quadros: pressiona
  assert.equal(eng.slots[0].pressed, true);
  for (let i = 0; i < 5; i++) assert.deepEqual(types(step(hand(0.5, 0.5, HALF))), []); // meio aberto: segue pressionado
  assert.deepEqual(types(step(hand(0.5, 0.5, OPEN))), []);
  assert.deepEqual(types(step(hand(0.5, 0.5, OPEN))), ['up']);
});

test('cooldown impede clique duplo acidental', () => {
  const { step } = runner();
  for (let i = 0; i < 5; i++) step(hand(0.5, 0.5, OPEN));
  step(hand(0.5, 0.5, PINCH)); step(hand(0.5, 0.5, PINCH));
  step(hand(0.5, 0.5, OPEN)); assert.deepEqual(types(step(hand(0.5, 0.5, OPEN))), ['up']);
  const ev = [...step(hand(0.5, 0.5, PINCH)), ...step(hand(0.5, 0.5, PINCH))]; // 66 ms depois
  assert.deepEqual(types(ev), []);
});

test('mão em movimento rápido não clica', () => {
  const { step } = runner();
  for (let i = 0; i < 5; i++) step(hand(0.1, 0.5, OPEN));
  const ev = [];
  for (let i = 1; i <= 8; i++) ev.push(...step(hand(0.1 + i * 0.1, 0.5, PINCH))); // ~3000 px/s
  assert.deepEqual(types(ev), []);
});

test('posição do clique usa o cursor de antes do indicador se mover na pinça', () => {
  const { step } = runner();
  for (let i = 0; i < 8; i++) step(hand(0.5, 0.5, OPEN));
  step(hand(0.515, 0.5, PINCH));
  const down = step(hand(0.515, 0.5, PINCH)).find((e) => e.type === 'down');
  assert.ok(down && down.x < 503, `x=${down?.x}`);
});

test('perda de rastreamento durante pinça cancela após tolerância', () => {
  const { step } = runner();
  for (let i = 0; i < 5; i++) step(hand(0.5, 0.5, OPEN));
  step(hand(0.5, 0.5, PINCH)); step(hand(0.5, 0.5, PINCH));
  const ev = [];
  for (let i = 0; i < 6; i++) ev.push(...step());
  assert.deepEqual(types(ev), []); // tolera falhas curtas
  assert.deepEqual(types(step()), ['cancel']);
});

test('identidade das duas mãos se mantém quando o MediaPipe troca a ordem', () => {
  const { eng, step } = runner();
  step(hand(0.2, 0.5, OPEN, 'Left'), hand(0.8, 0.5, OPEN, 'Right'));
  step(hand(0.8, 0.5, OPEN, 'Right'), hand(0.2, 0.5, OPEN, 'Left')); // ordem invertida
  assert.equal(eng.slots[0].label, 'Esq');
  assert.equal(eng.slots[1].label, 'Dir');
  assert.ok(eng.slots[0].x < 300 && eng.slots[1].x > 700);
});

// Requisição HTTP simulada direto no middleware de sinalização (body string = corpo cru)
const caller = (mw) => (method, url, ip, body, headers = {}) => new Promise((resolve) => {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from(body ? [raw] : []), { method, url, headers, socket: { remoteAddress: ip } });
  const res = { setHeader() {}, end(d) { resolve({ code: this.statusCode, data: JSON.parse(d) }); } };
  mw(req, res, () => resolve({ code: 'next' }));
});
const PHONE = '192.0.2.40', PC = '127.0.0.1', TUNNEL = { 'x-forwarded-for': '203.0.113.9' };

test('espelho: só o próprio PC lê a câmera; dados inválidos são recusados', async () => {
  const call = caller(createSignal());
  assert.equal((await call('POST', '/signal/offer', PHONE, { id: 'a1', sdp: 'v=0' })).code, 200);
  assert.equal((await call('GET', '/signal/offer', PHONE)).code, 403); // outro aparelho da rede não assiste
  assert.deepEqual((await call('GET', '/signal/offer', PC)).data, { id: 'a1', sdp: 'v=0' });
  assert.equal((await call('GET', '/signal/offer', PC, null, TUNNEL)).code, 403); // via túnel = internet
  assert.equal((await call('POST', '/signal/answer', PHONE, { id: 'a1', sdp: 'x' })).code, 403);
  assert.equal((await call('POST', '/signal/answer', PC, { id: 'a1', sdp: 'v=0 resp' })).code, 200);
  assert.deepEqual((await call('GET', '/signal/answer?id=a1', PHONE)).data, { id: 'a1', sdp: 'v=0 resp' });
  assert.equal((await call('GET', '/signal/answer?id=outro', PHONE)).data, null);
  assert.equal((await call('POST', '/signal/offer', PHONE, { id: 5 })).code, 400);
  assert.equal((await call('GET', '/qualquer', PHONE)).code, 'next');
});

test('tela do PC: só o próprio PC publica; só quem tem o código busca e responde', async () => {
  const par = createPareamento();
  const tela = createScreenSignal(par);
  const call = caller(tela);
  const offer = { id: 't1', sdp: 'v=0' };
  const code = par.codigo; // código único de pareamento (scripts/pareamento.js)
  assert.match(code, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(tela.compartilhando(), false);
  assert.equal((await call('POST', '/tela/offer', PHONE, offer)).code, 403); // outro aparelho não publica tela
  assert.equal((await call('POST', '/tela/offer', PC, offer, TUNNEL)).code, 403);
  assert.equal((await call('POST', '/tela/offer', PC, { id: 5, sdp: 'v=0' })).code, 400);
  assert.equal((await call('POST', '/tela/offer', PC, { id: 'x'.repeat(64), sdp: 'v=0' })).code, 400);
  assert.equal((await call('POST', '/tela/offer', PC, '{nao é json')).code, 400);
  assert.equal((await call('POST', '/tela/offer', PC, offer)).code, 200);
  assert.equal(tela.compartilhando(), true);

  assert.equal((await call('GET', '/tela/offer', PHONE)).code, 403); // sem código
  assert.equal((await call('GET', '/tela/offer?code=AAAAAAAA', PHONE)).code, 403);
  assert.equal((await call('GET', `/tela/offer?code=${code.toLowerCase()}`, PHONE)).code, 403);
  assert.deepEqual(tela.pedindo(), []); // código errado não faz o PC ligar a captura
  assert.deepEqual((await call('GET', `/tela/offer?code=${code}`, PHONE)).data, offer);
  assert.deepEqual(tela.pedindo(), ['tela']); // celular pareado pediu: a página do PC compartilha sozinha
  await call('GET', `/tela/offer?code=${code}&fontes=${encodeURIComponent('window:12:0,tela,../x,screen:0:0')}`, PHONE);
  assert.deepEqual(tela.pedindo(), ['window:12:0', 'tela', 'screen:0:0']); // janelas soltas; lixo é descartado

  assert.equal((await call('POST', '/tela/answer', PHONE, { id: 't1', sdp: 'r' })).code, 403);
  assert.equal((await call('POST', '/tela/answer', PHONE, { id: 't1', sdp: 'r', code: 'AAAAAAAA' })).code, 403);
  assert.equal((await call('POST', '/tela/answer', PHONE, { id: 't1', sdp: 7, code })).code, 400);
  assert.equal((await call('POST', '/tela/answer', PHONE, 'x'.repeat(300_000))).code, 400); // corpo grande demais
  assert.equal((await call('GET', '/tela/answer?id=t1', PC)).data, null);
  assert.equal((await call('POST', '/tela/answer', PHONE, { id: 't1', sdp: 'r', code })).code, 200);
  assert.equal((await call('GET', '/tela/answer?id=t1', PHONE)).code, 403); // resposta só para o PC
  assert.deepEqual((await call('GET', '/tela/answer?id=t1', PC)).data, { id: 't1', sdp: 'r' });

  assert.equal((await call('DELETE', '/tela/offer', PHONE)).code, 403);
  assert.equal((await call('DELETE', '/tela/offer', PC)).code, 200); // PC parou de compartilhar
  assert.equal((await call('GET', `/tela/offer?code=${code}`, PHONE)).data, null);
  assert.equal(tela.compartilhando(), false);
  par.trocar(); // "Gerar novo código" no PC: código antigo deixa de valer
  assert.equal((await call('GET', `/tela/offer?code=${code}`, PHONE)).code, 403);
  assert.equal((await call('GET', '/signal/offer', PC)).code, 'next'); // canal separado do espelho
});

test('headset: janelas dos olhos em mm na tela e frustum casam com a óptica impressa', () => {
  const optica = JSON.parse(readFileSync(new URL('../hardware/optica.json', import.meta.url)));
  const dpr = 3, pxmm = 460 / 25.4 / dpr, W = 852; // iPhone 15 Pro em paisagem
  const { olhos: [e, d], marca } = headsetLayout(optica, W, dpr, 0.064);
  const mm = (px) => px / pxmm;
  assert.ok(Math.abs(mm(e.x + e.w / 2 - W / 2) + 32) < 1e-9 && Math.abs(mm(d.x + d.w / 2 - W / 2) - 32) < 1e-9); // eixos a ±32 mm
  assert.ok(Math.abs(mm(e.w) - 58.4) < 1e-9 && Math.abs(mm(e.h) - 47.72) < 1e-9);
  assert.ok(Math.abs(mm(e.y + e.h / 2) - (29.9 - optica.borda_tela_mm)) < 1e-9); // centro acima da borda apoiada
  assert.ok(mm(e.x + e.w) < -2.7 + W / 2 / pxmm && mm(d.x) > W / 2 / pxmm + 2.7); // janelas não se sobrepõem
  assert.ok(Math.abs(mm(marca.x - W / 2) - 64) < 1e-9);
  assert.deepEqual(e.frustum.slice(0, 2).map((v) => +v.toFixed(5)), [-0.0292, 0.0292]); // IPD = eixos: simétrico
  const [e60] = headsetLayout(optica, W, dpr, 0.060).olhos; // olhos mais juntos que as lentes:
  assert.ok(e60.frustum[0] < -0.0292 && e60.posicao === -0.03); // olho esquerdo à direita do eixo vê o eixo deslocado à esquerda
  // física (QA física): o eixo da lente aparece na direção da imagem virtual, a dist_imagem: tan = -s / D, sem erro de vergência
  for (const ipd of [0.058, 0.060, 0.070]) {
    const [o] = headsetLayout(optica, W, dpr, ipd).olhos, [l, r, , , n] = o.frustum;
    // olho esquerdo em -ipd/2, eixo da lente em -eixos/2: o eixo aparece no ângulo s/D, com s = (ipd - eixos)/2
    const s = (ipd * 1000 - optica.eixos_mm) / 2 / 1000, D = optica.dist_imagem_mm / 1000;
    assert.ok(Math.abs(Math.atan((l + r) / 2 / n) - Math.atan(s / D)) < 1e-9, `IPD ${ipd}`);
  }
});

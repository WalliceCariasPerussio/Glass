// QA espacial — motor de gestos (src/gestures.js) sem navegador: perda da mão durante a pinça e cliques acidentais.
// Só importa o código do produto; não altera nada. Rodar: node --test qa-espacial/gestos.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGestureEngine } from '../src/gestures.js';

const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
// Mão sintética: indicador em (nx, ny); d = distância polegar–indicador em metros (pulso→base do indicador = 9 cm)
function mao(nx, ny, d) {
  const lm = Array.from({ length: 21 }, () => P(nx, ny));
  lm[0] = P(nx, ny + 0.1);
  const w = Array.from({ length: 21 }, () => P());
  w[5] = P(0, -0.09); w[8] = P(d, 0);
  return { lm, w, h: [{ categoryName: 'Right', score: 0.95 }] };
}
const ABERTA = 0.08, PINCA = 0.01; // razões ≈ 0,89 e 0,11 (limiar de clique 0,30; soltar acima de 0,45)
const razao = (r) => r * 0.09; // distância que produz a razão r

function motor() {
  const eng = createGestureEngine();
  let t = 0;
  const quadro = (...ms) => eng.update({ landmarks: ms.map((m) => m.lm), worldLandmarks: ms.map((m) => m.w), handedness: ms.map((m) => m.h) },
    (t += 33), (x, y) => ({ x: x * 1000, y: y * 1000 }));
  const repetir = (n, ...ms) => Array.from({ length: n }, () => quadro(...ms)).flat();
  return { eng, quadro, repetir };
}
const tipos = (ev) => ev.filter((e) => e.type !== 'move').map((e) => e.type);

test('mão que volta ainda em pinça depois do cancelamento não gera novo clique sem antes abrir', () => {
  const { repetir } = motor();
  repetir(5, mao(0.3, 0.5, ABERTA));
  assert.deepEqual(tipos(repetir(2, mao(0.3, 0.5, PINCA))), ['down']);
  assert.deepEqual(tipos(repetir(8)), ['cancel']); // mão sumiu: arraste cancelado (correto)
  // a mão reaparece em outro ponto com os dedos ainda fechados e depois abre: o usuário nunca fez uma pinça nova
  const ev = [...repetir(4, mao(0.7, 0.5, PINCA)), ...repetir(3, mao(0.7, 0.5, ABERTA))];
  assert.deepEqual(tipos(ev), [], 'pinça "herdada" virou down/up = clique acidental onde a mão reapareceu');
});

test('mão que entra na imagem já em pinça não clica', () => {
  const { repetir } = motor();
  const ev = [...repetir(4, mao(0.5, 0.5, PINCA)), ...repetir(3, mao(0.5, 0.5, ABERTA))];
  assert.deepEqual(tipos(ev), [], 'mão entrando no quadro com os dedos juntos gerou clique');
});

test('falha curta de rastreamento (até 6 quadros) no meio do arraste não solta nem cancela', () => {
  const { repetir } = motor();
  repetir(5, mao(0.3, 0.5, ABERTA));
  const ev = [
    ...repetir(2, mao(0.3, 0.5, PINCA)), ...repetir(3, mao(0.35, 0.5, PINCA)),
    ...repetir(6), // ~200 ms sem mão
    ...repetir(3, mao(0.4, 0.5, PINCA)), ...repetir(2, mao(0.4, 0.5, ABERTA)),
  ];
  assert.deepEqual(tipos(ev), ['down', 'up']);
  assert.ok(ev.filter((e) => e.type === 'move').at(-1).x > 380, 'arraste continuou depois da falha');
});

test('pinça trêmula na fronteira dos limiares gera um único clique', () => {
  const { repetir, quadro } = motor();
  repetir(5, mao(0.5, 0.5, ABERTA));
  const ev = [];
  for (let i = 0; i < 6; i++) ev.push(...quadro(mao(0.5, 0.5, razao(i % 2 ? 0.27 : 0.33)))); // ruído no limiar de fechar
  ev.push(...repetir(3, mao(0.5, 0.5, PINCA)));
  for (let i = 0; i < 6; i++) ev.push(...quadro(mao(0.5, 0.5, razao(i % 2 ? 0.42 : 0.48)))); // ruído no limiar de soltar
  ev.push(...repetir(3, mao(0.5, 0.5, ABERTA)));
  assert.deepEqual(tipos(ev), ['down', 'up']);
});

test('depois de um cancelamento, abrir a mão e pinçar de novo funciona (nada fica travado)', () => {
  const { repetir } = motor();
  repetir(5, mao(0.5, 0.5, ABERTA));
  repetir(2, mao(0.5, 0.5, PINCA));
  assert.deepEqual(tipos(repetir(8)), ['cancel']);
  const ev = [...repetir(5, mao(0.5, 0.5, ABERTA)), ...repetir(2, mao(0.5, 0.5, PINCA)), ...repetir(2, mao(0.5, 0.5, ABERTA))];
  assert.deepEqual(tipos(ev), ['down', 'up']);
});

test('perder a outra mão não cancela o arraste da mão que está em pinça', () => {
  const { repetir } = motor();
  repetir(5, mao(0.2, 0.5, ABERTA), mao(0.8, 0.5, ABERTA));
  const ev = [...repetir(2, mao(0.2, 0.5, PINCA), mao(0.8, 0.5, ABERTA)), ...repetir(10, mao(0.25, 0.5, PINCA))];
  assert.deepEqual(tipos(ev), ['down']);
  assert.ok(ev.filter((e) => e.type === 'move').every((e) => e.id === 1001 && e.x < 300));
});

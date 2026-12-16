import test from 'node:test';
import assert from 'node:assert/strict';
import { OS, trazerFrente, rumoLivre, larguraPadrao, larguraCinema, meiaAng, angulos, difAng } from '../src/os.js';
import { calcular } from '../src/apps.js';
import optica from '../hardware/optica.json' with { type: 'json' };

const G = (g) => (g * Math.PI) / 180;
const graus = (r) => (r * 180) / Math.PI;

test('Glass OS: centro inicial 5° abaixo dos olhos (Android XR) e janela adaptada ao campo de visão real', () => {
  assert.equal(Math.round(graus(OS.PITCH_INICIAL)), -5);
  // headset caseiro: FOV horizontal vem da óptica impressa (viewport 58,4 mm a ~88 mm): ~37°
  const fovH = 2 * Math.atan(optica.viewport_mm[0] / 2 / optica.near_mm), fovV = 2 * Math.atan(optica.viewport_mm[1] / 2 / optica.near_mm);
  const w = larguraPadrao({ h: fovH, v: fovV }, 9 / 16);
  assert.ok(graus(2 * Math.atan(w / 2)) < graus(fovH) * 0.65, 'a janela cabe com folga no FOV do headset');
  assert.ok(w > 0.3, 'e não fica minúscula');
  assert.ok(larguraPadrao({ h: G(100), v: G(100) }) < 2 * Math.tan(G(20.1)), 'em telas largas o limite é 40°');
  assert.ok(larguraPadrao({ h: G(100), v: G(100) }, 9 / 16, 1, true) > 2 * Math.tan(G(24.9)), 'no headset, 50° para ler no VR Box');
  const alta = larguraPadrao({ h: G(85), v: G(60) }, 4 / 3); // calculadora (em pé) com o celular deitado
  assert.ok(graus(2 * Math.atan((alta * 4) / 3 / 2)) <= 24.01, 'janela alta também cabe na vertical, acima do dock');
  const c = larguraCinema({ h: fovH, v: G(30) }, 9 / 16);
  assert.ok(graus(2 * Math.atan(c / 2)) <= graus(fovH) * 0.921 && graus(2 * Math.atan((c * 9) / 16 / 2)) <= 30 - 12 + 0.01, 'cinema cabe no FOV com folga para a barra');
  assert.ok(c > w * 1.3, 'e é bem maior que a janela normal');
});

test('Glass OS: segunda janela abre ao lado, sem sobrepor', () => {
  const a = { yaw: 0, pitch: OS.PITCH_INICIAL, w: 0.4, dist: 1 };
  const y = rumoLivre([a], 0, OS.PITCH_INICIAL, meiaAng(a));
  assert.ok(y < 0, 'à direita (rumo negativo)');
  assert.ok(Math.abs(difAng(y, a.yaw)) >= 2 * meiaAng(a) + OS.GAP - 1e-9);
  const b = { ...a, yaw: y };
  const y3 = rumoLivre([a, b], 0, OS.PITCH_INICIAL, meiaAng(a));
  assert.ok(y3 < y, 'a terceira vai depois da segunda');
});

test('Glass OS: "trazer tudo à frente" mantém as posições relativas', () => {
  const js = [{ yaw: G(170), pitch: G(10), w: 0.4, dist: 1 }, { yaw: G(-160), pitch: G(-20), w: 0.5, dist: 1 }];
  const n = trazerFrente(js, G(30));
  assert.ok(Math.abs(graus(difAng(n[1].yaw, n[0].yaw)) - graus(difAng(js[1].yaw, js[0].yaw))) < 1e-6, 'mesma distância angular');
  assert.ok(Math.abs(graus(n[1].pitch - n[0].pitch) + 30) < 1e-6);
  const meio = Math.atan2(Math.sin(n[0].yaw) + Math.sin(n[1].yaw), Math.cos(n[0].yaw) + Math.cos(n[1].yaw));
  assert.ok(Math.abs(graus(difAng(meio, G(30)))) < 1e-6, 'o centro do conjunto vai para onde a cabeça aponta');
  assert.ok(Math.abs(graus((n[0].pitch + n[1].pitch) / 2 - OS.PITCH_INICIAL)) < 1e-6);
  assert.deepEqual(n.map((j) => j.w), [0.4, 0.5]);
});

test('Glass OS: rumo/inclinação de uma direção', () => {
  const a = angulos({ x: -Math.sin(G(30)), y: 0, z: -Math.cos(G(30)) });
  assert.ok(Math.abs(graus(a.yaw) - 30) < 1e-9 && Math.abs(a.pitch) < 1e-9);
});

test('Calculadora: contas encadeadas, vírgula, apagar e divisão por zero', () => {
  const e = { tela: '0', acc: null, op: null, novo: true };
  for (const t of ['1', '2', '+', '3', '×', '2', '=']) calcular(e, t);
  assert.equal(e.tela, '30'); // (12 + 3) × 2, como uma calculadora comum
  for (const t of ['C', '0', ',', '5', '+', '0', ',', '2', '5', '=']) calcular(e, t);
  assert.equal(e.tela, '0,75');
  for (const t of ['C', '9', '9', '⌫', '÷', '0', '=']) calcular(e, t);
  assert.equal(e.tela, 'Erro');
});

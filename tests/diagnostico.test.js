import test from 'node:test';
import assert from 'node:assert/strict';
import { estatisticas, percentil, origem, guardarRelatorio, geometriaPadrao, estatisticasMaos, textoMaos, DIAG } from '../src/diagnostico.js';
import optica from '../hardware/optica.json' with { type: 'json' };

test('fluidez: FPS, p50/p95/p99 e engasgos a partir dos tempos de quadro', () => {
  const ms = [...Array(95).fill(16.7), ...Array(4).fill(33.4), 100];
  const e = estatisticas(ms);
  assert.equal(e.quadros, 100);
  assert.ok(Math.abs(e.fps - 1000 / (ms.reduce((a, b) => a + b) / 100)) < 1e-9);
  assert.equal(e.p50, 16.7);
  assert.equal(e.p95, 16.7);   // 95º de 100: ainda um quadro normal
  assert.equal(e.p99, 33.4);
  assert.equal(e.pior, 100);
  assert.equal(e.travadas, 5); // > 1,5× a mediana: perdeu ao menos um refresh
  assert.equal(estatisticas([]), null);
  assert.equal(estatisticas([NaN, -1, 0]), null);
  assert.equal(percentil([1, 2, 3, 4], 100), 4);
});

test('origem: automação, eventos sintéticos e GPU por software contam como simulado; o resto, medido', () => {
  assert.equal(origem({ webdriver: true }).tipo, 'simulado');
  assert.equal(origem({ sintetico: true }).tipo, 'simulado');
  assert.equal(origem({ gpu: 'Google SwiftShader' }).tipo, 'simulado');
  assert.deepEqual(origem({ gpu: 'Apple GPU' }), { tipo: 'medido', motivo: 'neste aparelho' });
});

test('relatórios locais: mais novo primeiro, no máximo 10', () => {
  let l = [];
  for (let i = 0; i < 13; i++) l = guardarRelatorio(l, { i });
  assert.equal(l.length, DIAG.MAX_RELATORIOS);
  assert.deepEqual(l.slice(0, 2), [{ i: 12 }, { i: 11 }]);
});

test('padrão: régua de 64 mm e centros dos olhos na escala da tela (460 ppi) e no layout do headset', () => {
  const dpr = 3, geo = geometriaPadrao({ largura: 852, altura: 393, dpr, ipd: 0.064 }); // iPhone 15 Pro deitado
  const pxmm = optica.ppi / 25.4 / dpr;
  assert.ok(Math.abs((geo.regua.x1 - geo.regua.x0) / pxmm - 64) < 1e-9, 'régua com 64 mm de verdade');
  assert.ok(Math.abs((geo.olhos[1].cx - geo.olhos[0].cx) / pxmm - optica.eixos_mm) < 1e-9, 'centros na distância dos eixos das lentes');
  assert.ok(geo.olhos.every((o) => o.y >= 0 && o.y + o.h <= 393 && o.x >= 0 && o.x + o.w <= 852), 'janelas dos olhos dentro da tela');
});

test('mãos: Hz, câmera, quadros pulados, inferência p50/p95, presença e perdas por minuto (só contagens, sem imagem)', () => {
  const a = { dets: 100, apresentados: 200, pulados: 10, comMao: 50, perdas: 1, travas: 0 };
  const b = { dets: 220, apresentados: 380, pulados: 70, comMao: 140, perdas: 3, travas: 2 };
  const e = estatisticasMaos(a, b, [30, 32, 35, 40, 41, 90], 6);
  assert.equal(e.hz, 20);
  assert.equal(e.camera, 30);
  assert.ok(Math.abs(e.pulados - 60 / 180) < 1e-9);
  assert.equal(e.inferP50, 35);
  assert.equal(e.inferP95, 90);
  assert.equal(e.presenca, 0.75);
  assert.equal(e.perdasMin, 20);
  assert.equal(e.travas, 2);
  assert.match(textoMaos(e), /20\.0 Hz · inferência p50 35 ms · p95 90 ms · câmera 30 qps \(33% pulados\)/);
  // sem contagem de quadros da câmera (navegador sem requestVideoFrameCallback) e sem inferências
  const v = estatisticasMaos({}, { dets: 0 }, [], 6);
  assert.equal(v.camera, null);
  assert.equal(v.inferP50, null);
  assert.match(textoMaos(v), /sem inferência/);
});

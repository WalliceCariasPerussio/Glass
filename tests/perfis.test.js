// Perfis ópticos: o HoloKit continua igual ao CAD; o VR Box usa os números do Cardboard v1 e cabe na tela do iPhone 15 Pro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import optica from '../hardware/optica.json' with { type: 'json' };
import { PERFIS, ppiDaTela } from '../src/perfis.js';
import { headsetLayout, fatorDistorcao, desfazerDistorcao } from '../src/headset.js';

const W = 852, H = 393, DPR = 3; // iPhone 15 Pro deitado (2556 × 1179 px, 460 ppi)

test('perfil HoloKit preservado: os mesmos números do CAD (hardware/optica.json), com a marca do entalhe', () => {
  for (const [k, v] of Object.entries(optica)) assert.deepEqual(PERFIS.holokit[k], v, k);
  assert.equal(PERFIS.holokit.reflexoes, 2);
  assert.ok(headsetLayout(PERFIS.holokit, W, DPR, 0.064).marca);
});

test('perfil VR direto (VR Box): lentes do Cardboard v1 (60 mm, eixo 32 mm acima da borda) e campo até 50° ou a tela', () => {
  const p = PERFIS['vr-direto'], pxmm = p.ppi / 25.4 / DPR, mm = (px) => px / pxmm;
  assert.equal(p.reflexoes, 0);
  assert.equal(p.tipo, 'vr-direto');
  const { olhos: [e, d], marca } = headsetLayout(p, W, DPR, 0.060, H);
  assert.ok(Math.abs(marca.x - W / 2) < 1e-9, 'linha de alinhamento no meio da tela');
  assert.ok(Math.abs(mm(d.cx - e.cx) - 60) < 1e-9, 'eixos das lentes a 60 mm (inter_lens_distance)');
  assert.ok(Math.abs(mm(e.cy) - 32) < 1e-9, 'eixo a 35 − 3 mm da borda de baixo (tray_to_lens − borda)');
  for (const o of [e, d]) assert.ok(o.x >= -1e-9 && o.x + o.w <= W + 1e-6 && o.y >= -1e-9 && o.y + o.h <= H + 1e-6, `janela fora da tela: ${JSON.stringify(o)}`);
  assert.ok(Math.abs(e.x + e.w - W / 2) < 1e-9 && Math.abs(d.x - W / 2) < 1e-9, 'cada olho vai até o meio da tela, sem invadir o outro');
  assert.ok(Math.abs(e.y) < 1e-9 && Math.abs(e.y + e.h - H) < 1e-9, 'de cima a baixo da tela (o iPhone tem só 65 mm de altura)');
  // para fora: até onde a lente mostra 50° (a tela ainda tem sobra), como o Cardboard mas com campo maior que os 40° dele
  const [l, , , , n] = e.frustum, fora = -l / n;
  assert.ok(Math.abs(Math.atan(fora * fatorDistorcao(fora * fora, p.distorcao)) - (50 * Math.PI) / 180) < 1e-9);
  assert.ok(e.x > 0, 'para fora a janela para antes da borda da tela');
  const semAltura = headsetLayout(p, W, DPR, 0.060).olhos[0]; // sem a altura da tela: para cima só até os 50°
  assert.ok(semAltura.h > e.h);
});

test('VR direto: o IPD leva o eixo das lentes junto (VR Box); no HoloKit as lentes ficam onde a peça manda', () => {
  const p = PERFIS['vr-direto'], pxmm = p.ppi / 25.4 / DPR, centro = (o) => (o.cx - W / 2) / pxmm;
  for (const ipd of [0.054, 0.060, 0.070]) {
    const { olhos: [e, d] } = headsetLayout(p, W, DPR, ipd, H);
    assert.ok(Math.abs(centro(d) - centro(e) - ipd * 1000) < 1e-9, `centros a ${ipd * 1000} mm`);
    assert.ok(Math.abs(e.frustum[1] / e.frustum[4] - ((ipd * 1000) / 2) / p.near_mm) < 1e-9, 'para dentro até o meio da tela');
    assert.ok(e.x + e.w <= d.x + 1e-9, `imagens sobrepostas com IPD ${ipd}`);
  }
  const { olhos: [e, d] } = headsetLayout(PERFIS.holokit, W, DPR, 0.058);
  assert.ok(Math.abs(centro(d) - centro(e) - PERFIS.holokit.eixos_mm) < 1e-9);
  assert.ok(Math.abs(e.cx - (e.x + e.w / 2)) < 1e-9, 'HoloKit: janela centrada na lente, como antes');
});

test('densidade pela resolução física: deitado ou em pé, com dpr quebrado do Android; aparelho desconhecido fica sem', () => {
  assert.equal(ppiDaTela(W * DPR, H * DPR), 460);
  assert.equal(ppiDaTela(1080, 2408), 403); // Galaxy A23
  assert.equal(ppiDaTela(384 * 2.8125, 857 * 2.8125), 403); // A23 no WebView, medido: 1080 × 2410,3 (dpr 450/160)
  assert.equal(ppiDaTela(857 * 2.8125, 384 * 2.8125), 403); // deitado
  assert.equal(ppiDaTela(2560, 1440), undefined);
});

test('distorção: o inverso desfaz o fator da lente (grade do teste de alinhamento)', () => {
  assert.equal(fatorDistorcao(0, [0.3, 0.1]), 1);
  for (const k of [[0.3, 0.1], [0.44, 0.16], [-0.1, 0]]) {
    for (const r of [0, 0.2, 0.5, 0.8]) {
      const rv = r * fatorDistorcao(r * r, k);
      assert.ok(Math.abs(desfazerDistorcao(rv, k) - r) < 1e-9, `k ${k} r ${r}`);
    }
  }
});

// Perfis ópticos: o HoloKit continua igual ao CAD; o visor VR direto não tem reflexão e cabe na tela do iPhone 15 Pro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import optica from '../hardware/optica.json' with { type: 'json' };
import { PERFIS } from '../src/perfis.js';
import manual from '../hardware/vr-provisorio/manual/optica_vr_direto.json' with { type: 'json' };
import { headsetLayout, fatorDistorcao, desfazerDistorcao } from '../src/headset.js';

const W = 852, H = 393, DPR = 3; // iPhone 15 Pro deitado (2556 × 1179 px, 460 ppi)

test('perfil HoloKit preservado: os mesmos números do CAD (hardware/optica.json), com a marca do entalhe', () => {
  for (const [k, v] of Object.entries(optica)) assert.deepEqual(PERFIS.holokit[k], v, k);
  assert.equal(PERFIS.holokit.reflexoes, 2);
  assert.ok(headsetLayout(PERFIS.holokit, W, DPR, 0.064).marca);
});

test('perfil VR direto: sem reflexão, imagem a 1 m, cada olho na sua metade e dentro da tela', () => {
  const p = PERFIS['vr-direto'], pxmm = p.ppi / 25.4 / DPR;
  assert.equal(p.reflexoes, 0);
  assert.equal(p.tipo, 'vr-direto');
  // lente fina: tela a U da lente dá imagem virtual a dist_imagem do olho (U arredondado a 0,01 mm: ±3 mm na imagem)
  const v = (p.tela_lente_mm * p.focal_mm) / (p.focal_mm - p.tela_lente_mm);
  assert.ok(Math.abs(v + p.lente_olho_mm - p.dist_imagem_mm) < 5, `imagem a ${v + p.lente_olho_mm} mm`);
  const { olhos: [e, d], marca } = headsetLayout(p, W, DPR, 0.064);
  assert.equal(marca, null);
  assert.ok(e.x + e.w / 2 < W / 2 && d.x + d.w / 2 > W / 2, 'olho esquerdo na metade esquerda (sem espelhar)');
  assert.ok(Math.abs((d.x - e.x) / pxmm - p.eixos_mm) < 1e-9);
  for (const o of [e, d]) assert.ok(o.x >= 0 && o.x + o.w <= W + 1e-6 && o.y >= 0 && o.y + o.h <= H + 1e-6, `janela fora da tela: ${JSON.stringify(o)}`);
  const [l, r] = e.frustum;
  assert.ok(Math.abs(l + r) < 1e-12, 'IPD = eixos: frustum simétrico');
  const fov = (2 * Math.atan(p.viewport_mm[0] / 2 / p.near_mm) * 180) / Math.PI;
  assert.ok(fov > 60 && fov < 100, `FOV ${fov}`);
});

test('perfil VR direto = números do CAD do visor de mão (o app e a peça impressa não se separam)', () => {
  for (const [k, v] of Object.entries(manual)) assert.deepEqual(PERFIS['vr-direto'][k], v, k);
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

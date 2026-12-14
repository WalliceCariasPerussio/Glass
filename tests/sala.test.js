// Referência do cômodo (src/sala.js) com marcadores sintéticos: projeção exata, imagem rasterizada para o detector
// real (js-aruco2 + POSIT, os mesmos do motor) e ruído de ±0,5 px nos cantos. Resultado SINTÉTICO: não substitui
// a medida no iPhone (lente, foco, luz, tremor da cabeça).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { SALA, medir, criarSala, rumoMarcador, quatCabeca } from '../src/sala.js';

const require = createRequire(import.meta.url);
const { AR } = require('js-aruco2');
const { POS } = require('js-aruco2/src/posit1.js');
const G = MathUtils.degToRad, graus = MathUtils.radToDeg;
const W = 640, H = 360, F = 500, LADO = SALA.LADO_MM / 1000, h = LADO / 2;
const CANTOS = [[-h, h], [h, h], [h, -h], [-h, -h]]; // ordem do js-aruco2: topo-esq., topo-dir., baixo-dir., baixo-esq.

// folha na parede: centro em S e virada para +z girada de rumo (rad) em torno de Y
const folha = (x, y, z, rumo = 0) => ({ c: new Vector3(x, y, z), q: new Quaternion().setFromEuler(new Euler(0, rumo, 0)) });
// cabeça: posição em S e rotação (rumo, inclinação); delta = quanto o S desta sessão está girado em relação ao "real"
function cantosVistos(f, cab, ruido = 0, rnd = Math.random) {
  const qi = cab.q.clone().invert();
  return CANTOS.map(([lx, ly]) => {
    const p = new Vector3(lx, ly, 0).applyQuaternion(f.q).add(f.c).sub(cab.p).applyQuaternion(qi);
    const c = { x: W / 2 + (F * p.x) / -p.z + (rnd() - 0.5) * 2 * ruido, y: H / 2 - (F * p.y) / -p.z + (rnd() - 0.5) * 2 * ruido };
    assert.ok(p.z < 0 && c.x > 0 && c.x < W && c.y > 0 && c.y < H, 'o teste só usa folhas dentro da imagem');
    return c;
  });
}
const cabeca = (x, y, z, yaw = 0, pitch = 0) => ({ p: new Vector3(x, y, z), q: quatCabeca(yaw, pitch) });
const posit = (cs) => new POS.Posit(LADO * 1000, F).pose(cs.map((p) => ({ x: p.x - W / 2, y: H / 2 - p.y }))).bestRotation;
// observação completa como o motor faz; qS = rotação da cabeça no S da sessão (real girado de delta)
const obs = (sala, t, f, cab, { ruido = 0, delta = 0, rnd } = {}) => {
  const cs = cantosVistos(f, cab, ruido, rnd), qS = quatCabeca(delta).multiply(cab.q);
  return sala.observar({ t, med: medir(cs, W, H, F, LADO), rot: posit(cs), qS });
};
// onde uma janela parada no cômodo (ponto real) aparece para a cabeça, em (rumo, inclinação, dist) da cena
function verdade(ponto, cab, delta = 0, yawRef = 0) {
  const v = ponto.clone().sub(cab.p).applyQuaternion(quatCabeca(delta + yawRef));
  const d = v.length(), n = v.clone().normalize();
  return { yaw: Math.atan2(-n.x, -n.z), pitch: Math.asin(n.y), dist: d };
}
const erroAng = (a, b) => graus(Math.acos(MathUtils.clamp(
  Math.cos(a.pitch) * Math.cos(b.pitch) * Math.cos(a.yaw - b.yaw) + Math.sin(a.pitch) * Math.sin(b.pitch), -1, 1)));
// gerador determinístico (os testes não variam de uma rodada para outra)
const semente = (s) => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };

test('medir: centro pelas diagonais e distância pelo maior lado (frente e de lado)', () => {
  for (const [f, cab] of [[folha(0.3, 0.1, -2), cabeca(0, 0, 0)], [folha(-0.2, 0, -1.5, G(35)), cabeca(0, 0, 0, G(-10))]]) {
    const m = medir(cantosVistos(f, cab), W, H, F, LADO), real = f.c.clone().sub(cab.p).applyQuaternion(cab.q.clone().invert());
    const p = new Vector3(...m.p);
    assert.ok(graus(p.angleTo(real)) < 0.5, `direção ${graus(p.angleTo(real)).toFixed(2)}°`);
    assert.ok(Math.abs(p.length() / real.length() - 1) < 0.04, `distância ${p.length().toFixed(3)} × ${real.length().toFixed(3)}`);
  }
});

test('detector real (js-aruco2) numa imagem sintética: acha o ID 100 de frente e a 35°, distância e rumo coerentes', () => {
  const det = new AR.Detector({ maxHammingDistance: 2 });
  const code = new AR.Dictionary('ARUCO_MIP_36h12').codeList[SALA.ID], cel = LADO / 8;
  function raster(f, cab) { // raio de cada pixel até o plano da folha (exato, com margem branca de 2 módulos)
    const data = new Uint8ClampedArray(W * H * 4), n = new Vector3(0, 0, 1).applyQuaternion(f.q), qi = f.q.clone().invert(), d = new Vector3(), P = new Vector3();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      d.set((x + 0.5 - W / 2) / F, -(y + 0.5 - H / 2) / F, -1).applyQuaternion(cab.q);
      const t = f.c.clone().sub(cab.p).dot(n) / d.dot(n);
      P.copy(d).multiplyScalar(t).add(cab.p).sub(f.c).applyQuaternion(qi);
      const u = (P.x + h) / cel, v = (h - P.y) / cel;
      let val = 110;
      if (t > 0 && u >= -2 && u < 10 && v >= -2 && v < 10) {
        val = 235;
        if (u >= 0 && u < 8 && v >= 0 && v < 8) { const i = Math.floor(u), j = Math.floor(v); if (i === 0 || j === 0 || i === 7 || j === 7 || code[(j - 1) * 6 + i - 1] === '0') val = 30; }
      }
      const o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = val; data[o + 3] = 255;
    }
    return { width: W, height: H, data };
  }
  for (const [f, rumoReal] of [[folha(0.1, 0, -1.2), 0], [folha(-0.1, 0.05, -1.2, G(35)), G(35)]]) {
    const cab = cabeca(0, 0, 0);
    const m = det.detect(raster(f, cab)).find((x) => x.id === SALA.ID);
    assert.ok(m, 'achou o marcador');
    const med = medir(m.corners, W, H, F, LADO);
    assert.ok(Math.abs(med.dist / f.c.length() - 1) < 0.08, `distância ${med.dist.toFixed(3)} × ${f.c.length().toFixed(3)}`);
    const r = rumoMarcador(posit(m.corners), cab.q, null, med); // folha em pé: gravidade + perspectiva
    assert.ok(Math.abs(graus(r.psi - rumoReal)) < 5, `rumo ${graus(r.psi).toFixed(1)}° × ${graus(rumoReal)}°`);
  }
});

test('estados: procura, presa só após vários quadros, folha fora de vista e reencontro na mesma sessão', () => {
  const ev = [], sala = criarSala({ sessao: 'a', aoMudar: (k, v) => k === 'estado' && ev.push(v) });
  const f = folha(0, 0, -1.5), cab = cabeca(0, 0, 0);
  assert.equal(sala.estado, 'desligada');
  assert.equal(obs(sala, 0, f, cab), 'desligada', 'desligada não mede');
  sala.ligar(true);
  let t = 0;
  for (let i = 1; i < SALA.AQUECER_RUMO; i++) assert.equal(obs(sala, (t += 100), f, cab), 'procurando', 'um quadro só não basta');
  assert.equal(obs(sala, (t += 100), f, cab), 'presa');
  assert.ok(sala.ref && sala.ref.sessao === 'a');
  assert.equal(sala.observar({ t: (t += 400), med: null }), 'presa', 'piscar não perde');
  assert.equal(sala.observar({ t: (t += 500), med: null }), 'perdida', `${SALA.PERDER_MS} ms sem ver: fora de vista`);
  for (let i = 1; i < SALA.AQUECER; i++) obs(sala, (t += 100), f, cab);
  assert.equal(obs(sala, (t += 100), f, cab), 'presa', 'mesma sessão: reencontra em poucos quadros');
  assert.deepEqual(ev, ['procurando', 'presa', 'perdida', 'presa']);
  sala.ligar(false);
  assert.equal(sala.estado, 'desligada');
});

test('janela presa ao cômodo: andar 1 m para o lado e 0,8 m à frente, girando 40°, a janela fica no mesmo lugar do cômodo', () => {
  const sala = criarSala({ sessao: 'a' });
  sala.ligar(true);
  const f = folha(0.4, 0.2, -2.2), cab0 = cabeca(0, 0, 0);
  let t = 0;
  while (sala.estado !== 'presa') obs(sala, (t += 100), f, cab0);
  const janela = { yaw: G(20), pitch: G(-5), dist: 1 }; // aberta à frente, um pouco à esquerda
  const ancora = sala.daCena(janela);
  const pontoReal = new Vector3(-Math.sin(janela.yaw) * Math.cos(janela.pitch), Math.sin(janela.pitch), -Math.cos(janela.yaw) * Math.cos(janela.pitch));
  assert.ok(erroAng(sala.paraCena(ancora), janela) < 0.01, 'parada: a âncora devolve a mesma posição');
  const cab1 = cabeca(1, 0, -0.8, G(40), G(-5));
  for (let i = 0; i < 30; i++) obs(sala, (t += 100), f, cab1);
  const p = sala.paraCena(ancora), v = verdade(pontoReal, cab1);
  assert.ok(erroAng(p, v) < 1.5, `direção ${erroAng(p, v).toFixed(2)}°`);
  assert.ok(Math.abs(p.dist - v.dist) < 0.05, `distância ${p.dist.toFixed(3)} × ${v.dist.toFixed(3)}`);
  // recentralizar (yawRef) gira a cena inteira: a janela continua no mesmo lugar do cômodo
  sala.yawRef = G(-40);
  const p2 = sala.paraCena(ancora), v2 = verdade(pontoReal, cab1, 0, G(-40));
  assert.ok(erroAng(p2, v2) < 1.5);
});

test('ruído de ±0,5 px nos cantos e giro rápido: a janela presa não treme além de ~1°; medidas no giro são ignoradas', () => {
  const rnd = semente(7), sala = criarSala({ sessao: 'a' });
  sala.ligar(true);
  const f = folha(0, 0.1, -1.8), cab = cabeca(0.2, 0, 0, G(5));
  let t = 0;
  while (sala.estado !== 'presa') obs(sala, (t += 100), f, cab, { ruido: 0.5, rnd });
  const ancora = sala.daCena({ yaw: G(-15), pitch: 0, dist: 1 }), base = sala.paraCena(ancora);
  let pior = 0;
  for (let i = 0; i < 60; i++) { obs(sala, (t += 100), f, cab, { ruido: 0.5, rnd }); pior = Math.max(pior, erroAng(sala.paraCena(ancora), base)); }
  assert.ok(pior < 1, `pior desvio ${pior.toFixed(2)}°`);
  const antes = sala.folha;
  const cs = cantosVistos(folha(0.5, 0.1, -1.8), cab);
  sala.observar({ t: (t += 100), med: medir(cs, W, H, F, LADO), qS: cab.q, giro: G(90) });
  assert.ok(sala.folha.distanceTo(antes) < 1e-9, 'girando rápido: a posição não muda');
  assert.equal(sala.estado, 'presa', 'mas a folha conta como vista');
});

test('voltar ao cômodo em outra sessão (sensores com rumo diferente): o rumo vem da folha e a janela volta ao lugar', (t0) => {
  const rnd = semente(3), f = folha(-0.3, 0.1, -2, G(10));
  const s1 = criarSala({ sessao: 'a' });
  s1.ligar(true);
  let t = 0;
  const cab0 = cabeca(0, 0, 0, G(5));
  while (s1.estado !== 'presa') obs(s1, (t += 100), f, cab0, { ruido: 0.5, rnd });
  const janela = { yaw: G(-25), pitch: G(-5), dist: 1.1 }, ancora = s1.daCena(janela);
  const pontoReal = new Vector3(-Math.sin(janela.yaw) * Math.cos(janela.pitch), Math.sin(janela.pitch), -Math.cos(janela.yaw) * Math.cos(janela.pitch)).multiplyScalar(1.1);
  // dia seguinte: o app reabre (S girado 73°), a pessoa entra no cômodo por outro lugar
  const s2 = criarSala({ sessao: 'b', ref: s1.ref }), delta = G(73), cab1 = cabeca(0.6, 0, 0.4, G(15));
  s2.ligar(true);
  assert.equal(s2.estado, 'procurando');
  let n = 0;
  while (s2.estado !== 'presa' && n++ < 50) obs(s2, (t += 100), f, cab1, { ruido: 0.5, delta, rnd });
  assert.equal(s2.estado, 'presa');
  assert.equal(s2.ref.sessao, 'b', 'o rumo do cômodo foi medido de novo nesta sessão');
  for (let i = 0; i < 20; i++) obs(s2, (t += 100), f, cab1, { ruido: 0.5, delta, rnd });
  const p = s2.paraCena(ancora), v = verdade(pontoReal, cab1, delta);
  const e = erroAng(p, v);
  assert.ok(e < 4, `erro ${e.toFixed(1)}° (rumo pela gravidade + perspectiva, mediana de ${SALA.AQUECER_RUMO} quadros)`);
  t0.diagnostic(`erro sintético ao voltar em outra sessão: ${e.toFixed(1)}°`);
});

test('leitura estranha isolada (outro quadrado, reflexo) não puxa a folha; três seguidas sim', () => {
  const sala = criarSala({ sessao: 'a' });
  sala.ligar(true);
  const f = folha(0, 0, -1.5), cab = cabeca(0, 0, 0);
  let t = 0;
  while (sala.estado !== 'presa') obs(sala, (t += 100), f, cab);
  const antes = sala.folha, longe = folha(0.8, 0, -1.5);
  obs(sala, (t += 100), longe, cab);
  assert.ok(sala.folha.distanceTo(antes) < 1e-9);
  obs(sala, (t += 100), longe, cab); obs(sala, (t += 100), longe, cab);
  assert.ok(sala.folha.distanceTo(antes) > 0.1, 'a folha mudou de lugar de verdade');
});

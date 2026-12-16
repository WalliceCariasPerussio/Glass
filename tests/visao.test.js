// Modelo óptico e exame da página Visão (src/visao/optica.js e exame.js), sem navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { psf, wiener, nitidez, nucleos, LCA_D, pxPorDioptria, lambdaDe, zernikeDeDioptrias } from '../src/visao/optica.js';
import { estimador, entender, entenderHora, eixoDaHora } from '../src/visao/exame.js';

const soma = (w) => w.reduce((a, b) => a + b, 0);
const conv = (img, n, k) => { // correlação 2D com borda presa (como o shader)
  const r = (k.n - 1) / 2, out = new Float64Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let s = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const yy = Math.min(n - 1, Math.max(0, y + j)), xx = Math.min(n - 1, Math.max(0, x + i));
      s += k.w[(j + r) * k.n + i + r] * img[yy * n + xx];
    }
    out[y * n + x] = s;
  }
  return out;
};
const segundoMomento = (p, ux, uy) => { // variância da PSF ao longo da direção (ux, uy)
  const R = (p.n - 1) / 2; let v = 0;
  for (let y = 0; y < p.n; y++) for (let x = 0; x < p.n; x++) v += p.w[y * p.n + x] * ((x - R) * ux + (y - R) * uy) ** 2;
  return v;
};

test('PSF: sem aberração é um delta; com desfoque soma 1 e é simétrica em relação ao centro', () => {
  const d = psf({ s: 0 });
  assert.equal(d.n, 3); assert.equal(d.w[4], 1);
  const p = psf({ s: 2.5, c: 1, eixo: 30 });
  assert.ok(Math.abs(soma(p.w) - 1) < 1e-12);
  for (let i = 0; i < p.w.length; i++) assert.ok(Math.abs(p.w[i] - p.w[p.w.length - 1 - i]) < 1e-9);
  // disco geométrico de raio s: variância por eixo = s²/4 (sem o peso de Stiles–Crawford, que encolhe um pouco)
  const v = segundoMomento(psf({ s: 3 }, { pupilaMm: 0.01 }), 1, 0);
  assert.ok(Math.abs(v - 9 / 4) < 0.2, `variância ${v}`);
});

test('PSF: astigmatismo alonga o borrão ao longo do eixo', () => {
  for (const eixo of [0, 30, 90, 135]) {
    const p = psf({ s: 2, c: 2, eixo }), a = (eixo * Math.PI) / 180;
    const ao = segundoMomento(p, Math.cos(a), Math.sin(a)), perp = segundoMomento(p, -Math.sin(a), Math.cos(a));
    assert.ok(ao > 3 * perp, `eixo ${eixo}: ${ao} vs ${perp}`); // raios 3 e 1 → variâncias 9:1 (menos a borda)
  }
});

test('Wiener desfaz boa parte do borrão de uma borda; nitidez convencional não usa a PSF', () => {
  const n = 32, img = new Float64Array(n * n).map((_, i) => ((i % n) < n / 2 ? 0.2 : 0.8));
  const p = psf({ s: 1.5 }), borrada = conv(img, n, p);
  const k = wiener(p, 0.01, 7), corrigida = conv(conv(img, n, k), n, p); // o olho borra a imagem pré-corrigida
  const erro = (a) => a.reduce((s, v, i) => s + (v - img[i]) ** 2, 0);
  assert.ok(Math.abs(soma(k.w) - 1) < 1e-9);
  assert.ok(erro(corrigida) < 0.5 * erro(borrada), `${erro(corrigida)} vs ${erro(borrada)}`);
  const u = nitidez(1, 1);
  assert.ok(Math.abs(soma(u.w) - 1) < 1e-9 && u.w[(u.n * u.n - 1) / 2] > 1);
});

test('canais RGB: aberração cromática de Thibos e núcleos por canal', () => {
  assert.ok(Math.abs(LCA_D[0] + 0.314) < 0.01 && LCA_D[1] === 0 && Math.abs(LCA_D[2] - 0.771) < 0.01);
  assert.ok(Math.abs(pxPorDioptria(4, 12) - 1.375) < 0.01); // 1 D com pupila de 4 mm ≈ 1,4 px a 12 px/grau
  const r = nucleos({ modo: 'wiener', s: 1.5, c: 0, eixo: 0, lca: 1, forca: 0.6 }, { pxPorGrau: 12 });
  const canal = (ch) => Array.from({ length: r.n * r.n }, (_, i) => r.rgb[i * 3 + ch]);
  assert.ok(Math.abs(soma(canal(0)) - 1) < 1e-6 && Math.abs(soma(canal(2)) - 1) < 1e-6);
  assert.notDeepEqual(canal(0), canal(2)); // azul mais borrado que o vermelho → núcleos diferentes
  assert.ok(r.n <= 9 && r.negativos > 0);
  assert.ok(nucleos({ modo: 'otimizado', s: 6, c: 4, lca: 1 }, { pxPorGrau: 12 }).n <= 15); // cabe nos 225 uniforms
  const o = nucleos({ modo: 'original', s: 3 });
  assert.equal(o.n, 1); assert.deepEqual([...o.rgb], [1, 1, 1]);
  assert.ok(lambdaDe(0) > lambdaDe(1));
  const z = zernikeDeDioptrias({ M: -2, J0: 0, J45: 0 }, 6); // −2 D, pupila 6 mm → c20 ≈ +2,6 µm
  assert.ok(Math.abs(z.c20 - 2.598) < 0.01);
});

test('exame: a estimativa bayesiana chega perto do valor que o "paciente" prefere, mesmo com um erro', () => {
  for (const alvo of [0.5, 2.25, 4]) {
    const e = estimador({ min: 0, max: 6, passo: 0.25, jnd: 0.6, tol: 0.35, maxTentativas: 10, inicio: [0, 2] });
    let k = 0;
    while (!e.terminou()) {
      const [a, b] = e.proximo();
      let r = Math.abs(a - alvo) < Math.abs(b - alvo) ? 'A' : Math.abs(a - alvo) > Math.abs(b - alvo) ? 'B' : '=';
      if (k++ === 1) r = r === 'A' ? 'B' : 'A'; // um engano
      e.responder([a, b], r);
    }
    assert.ok(Math.abs(e.estimativa() - alvo) <= 0.75, `alvo ${alvo}: ${e.estimativa()}`);
  }
  // eixo é circular: 170° e 10° estão a 20° de distância
  const ex = estimador({ min: 0, max: 175, passo: 5, periodo: 180, jnd: 15, tol: 10, maxTentativas: 8, inicio: [160, 0] });
  const d = (a, b) => Math.min(Math.abs(a - b), 180 - Math.abs(a - b));
  while (!ex.terminou()) { const [a, b] = ex.proximo(); ex.responder([a, b], d(a, 5) < d(b, 5) ? 'A' : 'B'); }
  assert.ok(d(ex.estimativa(), 5) <= 15, `eixo ${ex.estimativa()}`);
});

test('exame: entende as respostas faladas', () => {
  assert.equal(entender('melhor'), 'B');
  assert.equal(entender('um pouco melhor'), 'B');
  assert.equal(entender('Piorou'), 'A');
  assert.equal(entender('o primeiro'), 'A');
  assert.equal(entender('a segunda'), 'B');
  assert.equal(entender('nem melhor nem pior'), '=');
  assert.equal(entender('tá igual'), '=');
  assert.equal(entender('repete'), 'repetir');
  assert.equal(entender('pronto'), 'ok');
  assert.equal(entender('banana'), null);
  assert.equal(entenderHora('três'), 3);
  assert.equal(entenderHora('as 12'), 12);
  assert.equal(entenderHora('todas iguais'), 0);
  assert.equal(entenderHora('nenhuma'), 0);
  assert.equal(entenderHora('dez horas'), 10);
  assert.equal(eixoDaHora(3), 0); assert.equal(eixoDaHora(12), 90); assert.equal(eixoDaHora(1), 60); assert.equal(eixoDaHora(5), 120);
});

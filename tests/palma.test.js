// Menu de apps pela palma: mãos sintéticas (worldLandmarks em metros) a 30 Hz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALMA, palmaParaCamera, dedosAbertos, criarGestoPalma } from '../src/palma.js';

// Mão em pé com os dedos para cima. Base: esquerda com a palma para a câmera (o polegar fica à esquerda na imagem).
// A direita de palma, ou a esquerda de dorso, é o espelho em x. giro: graus em torno do eixo vertical (palma virando de lado).
function maoW({ lado = 'Esq', palma = true, aberta = true, pinca = false, giro = 0 } = {}) {
  const P = (x, y, z = 0) => ({ x, y, z });
  const w = Array(21);
  w[0] = P(0, 0.08);
  [[5, -0.03], [9, -0.01], [13, 0.01], [17, 0.03]].forEach(([i, x]) => {
    w[i] = P(x, 0);
    w[i + 1] = P(x, -0.04);
    w[i + 2] = aberta ? P(x, -0.065) : P(x, -0.03, -0.02);
    w[i + 3] = aberta ? P(x, -0.085) : P(x, -0.01, -0.03);
  });
  [[1, -0.03, 0.06], [2, -0.05, 0.04], [3, -0.065, 0.02], [4, -0.075, 0]].forEach(([i, x, y]) => { w[i] = P(x, y); });
  if (pinca) w[4] = P(w[8].x + 0.005, w[8].y);
  const espelho = (lado === 'Esq') !== palma, c = Math.cos(giro * Math.PI / 180), s = Math.sin(giro * Math.PI / 180);
  return w.map((p) => { const x = espelho ? -p.x : p.x; return P(x * c + p.z * s, p.y, -x * s + p.z * c); });
}
const slot = (id, o = {}) => ({ id, visible: true, lost: 0, label: o.lado ?? 'Esq', world: maoW(o), pressed: !!o.pinca, armed: !o.pinca && !o.semArmar });

test('palma para a câmera: lado da mão, palma × dorso e mão de lado', () => {
  assert.ok(palmaParaCamera(maoW(), 'Esq') > 0.99);
  assert.ok(palmaParaCamera(maoW({ palma: false }), 'Esq') < -0.99);
  assert.ok(palmaParaCamera(maoW({ lado: 'Dir' }), 'Dir') > 0.99);
  assert.ok(palmaParaCamera(maoW({ lado: 'Dir', palma: false }), 'Dir') < -0.99); // apontando: dorso para o rosto
  assert.ok(palmaParaCamera(maoW({ giro: 30 }), 'Esq') > PALMA.FACE);
  assert.ok(palmaParaCamera(maoW({ giro: 70 }), 'Esq') < PALMA.FACE);
  // mãos dos testes antigos (todos os pontos no mesmo lugar) e rótulo desconhecido: nunca
  assert.equal(palmaParaCamera(Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })), 'Esq'), 0);
  assert.equal(palmaParaCamera(maoW(), '?'), 0);
});

test('dedos abertos × punho', () => {
  assert.equal(dedosAbertos(maoW()), true);
  assert.equal(dedosAbertos(maoW({ aberta: false })), false);
  assert.equal(dedosAbertos(null), false);
});

// roda quadros de 33 ms; f(t) → { slots, eventos?, bloqueio? }
function rodar(g, ate, f, t0 = 0) {
  const out = [];
  for (let t = t0; t <= t0 + ate; t += 33) out.push({ t, ...g.passo({ t, eventos: [], ...f(t) }) });
  return out;
}

test('palma esquerda aberta por ~0,5 s deixa o botão pronto; antes disso só enche o anel', () => {
  const g = criarGestoPalma(), r = rodar(g, 700, () => ({ slots: [slot(1001)] }));
  const pronto = r.find((x) => x.estado === 'pronto');
  assert.ok(pronto.t >= PALMA.SEGURAR_MS && pronto.t < PALMA.SEGURAR_MS + 40, `pronto em ${pronto.t} ms`);
  const antes = r.filter((x) => x.t < PALMA.SEGURAR_MS);
  assert.ok(antes.every((x) => x.estado === 'carregando' && x.progresso < 1));
  assert.ok(antes.at(-1).progresso > 0.9);
});

test('sem acionamento acidental: relance, dorso, mão direita, punho e mão de lado', () => {
  const casos = {
    relance: (t) => ({ slots: t < 300 ? [slot(1001)] : [slot(1001, { palma: false })] }),
    dorsoEsq: () => ({ slots: [slot(1001, { palma: false })] }),
    direitaApontando: () => ({ slots: [slot(1001, { lado: 'Dir', palma: false })] }),
    direitaPalma: () => ({ slots: [slot(1001, { lado: 'Dir' })] }),
    punho: () => ({ slots: [slot(1001, { aberta: false })] }),
    deLado: () => ({ slots: [slot(1001, { giro: 70 })] }),
  };
  for (const [nome, f] of Object.entries(casos)) {
    const r = rodar(criarGestoPalma(), 3000, f);
    assert.ok(r.every((x) => x.estado !== 'pronto' && !x.acionar), nome);
  }
});

test('tremor do rastreamento (um quadro perdido a cada 10) não impede nem atrasa muito', () => {
  let i = 0;
  const r = rodar(criarGestoPalma(), 900, () => ({ slots: [slot(1001, { palma: i++ % 10 !== 9 })] }));
  assert.ok(r.find((x) => x.estado === 'pronto').t < PALMA.SEGURAR_MS + 70);
});

test('pinça com a mão da palma: uma ação, consome a pinça até soltar, repetir exige mostrar a palma de novo', () => {
  const g = criarGestoPalma();
  rodar(g, 600, () => ({ slots: [slot(1001)] }));
  assert.equal(g.estado, 'pronto');
  // pinça (down) e segura: aciona uma vez; os eventos dessa mão ficam com a palma
  let r = g.passo({ t: 640, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  assert.equal(r.acionar, true);
  assert.ok(r.consumidos.has(1001));
  r = g.passo({ t: 673, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'move', id: 1001 }] });
  assert.equal(r.acionar, false);
  assert.ok(r.consumidos.has(1001));
  r = g.passo({ t: 706, slots: [slot(1001)], eventos: [{ type: 'up', id: 1001 }] });
  assert.ok(r.consumidos.has(1001)); // o próprio "soltar" também não vai para mais nada
  // pinça de novo logo em seguida, sem esperar a palma: não aciona e não é consumida
  r = g.passo({ t: 900, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  assert.equal(r.acionar, false);
  assert.equal(r.consumidos.has(1001), false);
  g.passo({ t: 933, slots: [slot(1001)], eventos: [{ type: 'up', id: 1001 }] });
  // palma de novo por 0,5 s e pinça: aciona (é o "repetir fecha")
  rodar(g, 600, () => ({ slots: [slot(1001)] }), 966);
  r = g.passo({ t: 1600, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  assert.equal(r.acionar, true);
});

test('pinça antes de o botão ficar pronto não aciona, não é consumida e zera o anel', () => {
  const g = criarGestoPalma();
  rodar(g, 300, () => ({ slots: [slot(1001)] }));
  const r = g.passo({ t: 333, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  assert.equal(r.acionar, false);
  assert.equal(r.consumidos.size, 0);
  assert.equal(r.estado, 'oculto');
});

test('quadros sem detecção (pontos velhos) não enchem o anel; mão que volta sem abrir não arma', () => {
  let g = criarGestoPalma();
  rodar(g, 200, () => ({ slots: [slot(1001)] }));
  let r = rodar(g, 400, () => ({ slots: [{ ...slot(1001), lost: 3 }] }), 233);
  assert.ok(r.every((x) => x.estado !== 'pronto'));
  assert.equal(r.at(-1).estado, 'oculto');
  g = criarGestoPalma();
  r = rodar(g, 1000, () => ({ slots: [slot(1001, { semArmar: true })] }));
  assert.ok(r.every((x) => x.estado === 'oculto'));
});

test('perder o rastreamento ou outra interação cancelam o botão', () => {
  let g = criarGestoPalma();
  rodar(g, 600, () => ({ slots: [slot(1001)] }));
  let r = g.passo({ t: 633, slots: [{ ...slot(1001), visible: false }] });
  assert.equal(r.estado, 'oculto');
  r = g.passo({ t: 666, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  assert.equal(r.acionar, false); // voltou já em pinça: nada

  // a outra mão arrastando (bloqueio): não começa e, se pronto, some
  g = criarGestoPalma();
  assert.ok(rodar(g, 1000, () => ({ slots: [slot(1001)], bloqueio: true })).every((x) => x.estado === 'oculto'));
  rodar(g, 600, () => ({ slots: [slot(1001)] }), 1033);
  assert.equal(g.estado, 'pronto');
  r = g.passo({ t: 1700, slots: [slot(1001)], bloqueio: true });
  assert.equal(r.estado, 'oculto');

  // mão perdida durante a pinça consumida: o cancelamento também é da palma e libera a mão
  g = criarGestoPalma();
  rodar(g, 600, () => ({ slots: [slot(1001)] }));
  g.passo({ t: 640, slots: [slot(1001, { pinca: true })], eventos: [{ type: 'down', id: 1001 }] });
  r = g.passo({ t: 900, slots: [{ ...slot(1001), visible: false }], eventos: [{ type: 'cancel', id: 1001 }] });
  assert.ok(r.consumidos.has(1001));
  assert.equal(g.consumindo, null);
});

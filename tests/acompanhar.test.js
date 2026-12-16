// Acompanhar (src/acompanhar.js): solver puro quadro a quadro, como os.js usa. Cabeça girando em 30 e 120 qps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SEGUIR, paraCabeca, daCabeca, regiaoVisivel, extensao, lugarPadrao, passoSeguir } from '../src/acompanhar.js';
import { headsetLayout } from '../src/headset.js';
import { PERFIS } from '../src/perfis.js';

const G = (g) => (g * Math.PI) / 180, graus = (r) => (r * 180) / Math.PI;
const TAM = { w: 0.42, h: 0.42 * 9 / 16, dist: 0.95 };
const CAMPOS = {
  'celular em pé': { l: G(-15), r: G(15), b: G(-22), t: G(27) },
  'celular deitado': { l: G(-42), r: G(42), b: G(-27), t: G(27) },
  'headset HoloKit': regiaoVisivel({ olhos: headsetLayout(PERFIS.holokit, 2556 / 3, 3, 0.064).olhos, dist: 1 }),
};
// janela inteira (com a barra) dentro da vista, com a margem
function dentro(p, s, reg, tol = 1e-6) {
  const e = extensao(TAM, s), M = SEGUIR.MARGEM - tol;
  return p.x - e.ex >= reg.l + M && p.x + e.ex <= reg.r - M && p.y - e.bot >= reg.b + M && p.y + e.top <= reg.t - M;
}
// simula: a cabeça segue a lista de rumos (graus, um por quadro); devolve a janela na cabeça quadro a quadro
function rodar(reg, rumos, { qps = 60, apontada = () => false, seg: seg0 } = {}) {
  const seg = seg0 ?? { ...lugarPadrao(reg, TAM), indo: false };
  let mundo = daCabeca(seg, { yaw: G(rumos[0]), pitch: 0 });
  const vistas = [];
  rumos.forEach((g, i) => {
    const cab = { yaw: G(g), pitch: 0 };
    const r = passoSeguir(seg, paraCabeca(mundo, cab), { reg, tam: TAM, dt: 1 / qps, apontada: apontada(i) });
    seg.indo = r.indo;
    mundo = daCabeca(r, cab);
    vistas.push({ ...r, mundo });
  });
  return { seg, vistas };
}

test('mundo ↔ cabeça: ida e volta exata, inclusive olhando para cima/baixo e passando por ±180°', () => {
  for (const cab of [{ yaw: G(179), pitch: G(-30) }, { yaw: G(-179), pitch: G(40) }, { yaw: 0, pitch: 0 }]) {
    for (const r of [{ x: G(12), y: G(-6) }, { x: G(-20), y: G(10) }]) {
      const v = paraCabeca(daCabeca(r, cab), cab);
      assert.ok(Math.abs(v.x - r.x) < 1e-9 && Math.abs(v.y - r.y) < 1e-9);
    }
  }
});

test('região visível = interseção dos dois olhos (menor que o campo de um olho só)', () => {
  const lay = headsetLayout(PERFIS.holokit, 2556 / 3, 3, 0.064), reg = regiaoVisivel({ olhos: lay.olhos, dist: 1 });
  const [l, r, , , n] = lay.olhos[0].frustum;
  assert.ok(reg.r - reg.l < Math.atan(r / n) - Math.atan(l / n), 'mais estreita que um olho');
  assert.ok(reg.l < 0 && reg.r > 0 && reg.b < 0 && reg.t > 0, 'contém o centro');
});

test('ao ligar: fora do centro (onde fica a mira), inteira na vista e com folga para microgiros, em todos os campos', () => {
  for (const [nome, reg] of Object.entries(CAMPOS)) {
    const p = lugarPadrao(reg, TAM), e = extensao(TAM, p.s);
    assert.ok(dentro(p, p.s, reg), `${nome}: dentro`);
    const livre = Math.max(Math.abs(p.x) - e.ex, -p.y - e.top);
    assert.ok(livre >= SEGUIR.CENTRO - 1e-9, `${nome}: centro livre (${graus(livre).toFixed(1)}°)`);
    assert.ok(p.s > 0.2, `${nome}: não some (escala ${p.s.toFixed(2)})`);
  }
  // janela pequena que já cabe: tamanho inteiro, sem encolher
  assert.equal(lugarPadrao(CAMPOS['celular deitado'], { w: 0.15, h: 0.1, dist: 0.95 }).s, 1);
});

test('microgiros (tremor de ±2° a 120 qps) não mexem a janela no mundo', () => {
  for (const [nome, reg] of Object.entries(CAMPOS)) {
    const rumos = Array.from({ length: 240 }, (_, i) => 2 * Math.sin(i / 7) + 0.5 * Math.sin(i * 1.3));
    const { vistas } = rodar(reg, rumos, { qps: 120 });
    const yaw0 = vistas[0].mundo.yaw;
    assert.ok(vistas.every((v) => Math.abs(v.mundo.yaw - yaw0) < 1e-9), `${nome}: parada no mundo`);
  }
});

test('giro brusco (400°/s a 30 qps) e passagem por ±180°: a janela inteira nunca sai da vista e volta ao lugar', () => {
  for (const [nome, reg] of Object.entries(CAMPOS)) {
    const rumos = [...Array(10).fill(150), ...Array.from({ length: 12 }, (_, i) => 150 + (i + 1) * (400 / 30)), ...Array(60).fill(150 + 160)];
    const { vistas, seg } = rodar(reg, rumos, { qps: 30 });
    vistas.forEach((v, i) => assert.ok(dentro(v, v.s, reg), `${nome}: quadro ${i} dentro`));
    // passa de 179° para −179°: o rumo no mundo nunca salta (sem dar a volta)
    for (let i = 1; i < vistas.length; i++) {
      const d = Math.abs(Math.atan2(Math.sin(vistas[i].mundo.yaw - vistas[i - 1].mundo.yaw), Math.cos(vistas[i].mundo.yaw - vistas[i - 1].mundo.yaw)));
      assert.ok(d < G(15), `${nome}: salto de ${graus(d).toFixed(1)}° no quadro ${i}`);
    }
    const fim = vistas.at(-1);
    assert.ok(Math.hypot(fim.x - seg.x, fim.y - seg.y) < G(0.5), `${nome}: voltou ao lugar escolhido`);
  }
});

test('virar a cabeça para olhar a janela não a faz fugir; apontada, ela espera', () => {
  const reg = CAMPOS['celular deitado'];
  const seg = { ...lugarPadrao(reg, TAM), indo: false };
  // vira até a borda de dentro dela (+1°) em 0,5 s: ela continua parada no mundo
  const ate = graus(seg.x - extensao(TAM, seg.s).ex) + 1;
  const rumos = Array.from({ length: 31 }, (_, i) => (-ate * i) / 30); // rumo negativo = para a direita
  const { vistas } = rodar(reg, rumos, { seg: { ...seg } });
  assert.ok(vistas.every((v) => Math.abs(v.mundo.yaw - vistas[0].mundo.yaw) < 1e-9), 'parada enquanto você vira para ela');
  // apontada (mira sobre ela) e fora do lugar: espera; deixou de apontar: volta
  const fora = { ...seg, indo: false }, longe = { x: seg.x - G(10), y: seg.y };
  assert.equal(passoSeguir(fora, longe, { reg, tam: TAM, dt: 1 / 60, apontada: true }).indo, false);
  assert.equal(passoSeguir(fora, longe, { reg, tam: TAM, dt: 1 / 60, apontada: false }).indo, true);
  // já andando e a mira entra nela: para na hora (não foge de quem quer ler ou clicar), sem sair do limite da vista
  const andando = passoSeguir({ ...seg, indo: true }, longe, { reg, tam: TAM, dt: 1 / 60, apontada: true });
  assert.equal(andando.indo, false);
  assert.ok(Math.abs(andando.x - longe.x) < 1e-9 && Math.abs(andando.y - longe.y) < 1e-9, 'fica onde estava');
});

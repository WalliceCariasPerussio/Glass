// Mira por permanência: trajetórias simuladas da cabeça (60 Hz) sobre uma fileira de controles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarPermanencia, ajustarMs, PERM } from '../src/permanencia.js';

const G = Math.PI / 180;
const dirDe = (yaw, pitch = 0) => [-Math.sin(yaw * G) * Math.cos(pitch * G), Math.sin(pitch * G), -Math.cos(yaw * G) * Math.cos(pitch * G)];
// A e B: botões vizinhos; L: controle sensível (ex.: Limpar, mouse do PC) — nunca por permanência
const CONTROLES = [{ chave: 'A', de: -3, ate: 3, elegivel: true }, { chave: 'B', de: 3, ate: 9, elegivel: true }, { chave: 'L', de: 9, ate: 15, elegivel: false }];
function simular(trajeto, { ate = 3000, ms } = {}) {
  const perm = criarPermanencia(ms ? { MS: ms } : {}), disparos = [];
  for (let i = 0, t = 0; t <= ate; t = (++i * 1000) / 60) {
    const { yaw, pitch = 0, bloqueio = null } = trajeto(t);
    const c = CONTROLES.find((k) => yaw >= k.de && yaw < k.ate);
    const r = perm.passo({ t, chave: c?.chave ?? null, elegivel: !!c?.elegivel, dir: dirDe(yaw, pitch), bloqueio });
    if (r.disparar) disparos.push([r.disparar, Math.round(t)]);
  }
  return disparos;
}
const ruido = (t) => Math.sin(t * 0.37) * Math.sin(t * 0.011); // determinístico, entre -1 e 1

test('parado num controle: aciona uma vez em ~900 ms e não repete enquanto continuar olhando', () => {
  const d = simular(() => ({ yaw: 0 }));
  assert.equal(d.length, 1);
  assert.equal(d[0][0], 'A');
  assert.ok(d[0][1] >= 900 && d[0][1] <= 917, `acionou em ${d[0][1]} ms`);
});

test('tremor de cabeça (±0,8° a 8 Hz + ruído) não atrapalha', () => {
  const d = simular((t) => ({ yaw: 0.8 * Math.sin(2 * Math.PI * 8 * t / 1000) + 0.3 * ruido(t), pitch: 0.5 * ruido(t + 99) }));
  assert.deepEqual(d.map((x) => x[0]), ['A']);
  assert.ok(d[0][1] < 950);
});

test('tremor na borda entre dois botões: aciona só o primeiro, uma vez', () => {
  const d = simular((t) => ({ yaw: 2.85 + 0.4 * Math.sin(2 * Math.PI * 6 * t / 1000) }));
  assert.equal(d.length, 1);
});

test('sair antes do tempo cancela; o tempo recomeça do zero ao voltar', () => {
  assert.deepEqual(simular((t) => ({ yaw: t < 600 ? 0 : 20 })), []);
  const d = simular((t) => ({ yaw: t < 600 ? 0 : t < 900 ? 20 : 0 }));
  assert.equal(d.length, 1);
  assert.ok(d[0][1] >= 1800, `contou o tempo de antes: ${d[0][1]} ms`);
});

test('saída brusca maior que a tolerância cancela mesmo durante a carência', () => {
  const d = simular((t) => ({ yaw: t > 500 && t < 550 ? -6 : 0 }));
  assert.ok(d[0][1] >= 1450, `não cancelou: ${d[0][1]} ms`);
});

test('sair e voltar rearma: aciona de novo só depois de um novo tempo completo', () => {
  const d = simular((t) => ({ yaw: t < 1200 || t > 1600 ? 0 : 20 }), { ate: 3000 });
  assert.equal(d.length, 2);
  assert.ok(d[1][1] >= 1600 + 900);
});

test('mudar de botão de propósito: o vizinho aciona depois do seu tempo', () => {
  const d = simular((t) => ({ yaw: t < 1000 ? 0 : 6 }));
  assert.deepEqual(d.map((x) => x[0]), ['A', 'B']);
  assert.ok(d[1][1] >= 1000 + 200 + 900 - 20);
});

test('controle sensível nunca aciona por permanência', () => {
  assert.deepEqual(simular(() => ({ yaw: 12 }), { ate: 5000 }), []);
});

test('sensor perdido cancela; ao voltar recomeça do zero', () => {
  const d = simular((t) => ({ yaw: 0, bloqueio: t > 500 && t < 800 ? 'sem-sensor' : null }));
  assert.equal(d.length, 1);
  assert.ok(d[0][1] >= 1700);
});

test('pinça ou toque em curso: não aciona nem depois, no mesmo controle (sem clique duplo)', () => {
  const d = simular((t) => ({ yaw: t > 2000 && t < 2400 ? 20 : 0, bloqueio: t > 300 && t < 600 ? 'ocupado' : null }), { ate: 3500 });
  assert.equal(d.length, 1, 'acionou de novo o que a pinça já clicou');
  assert.ok(d[0][1] >= 2400 + 900, 'só depois de sair e voltar');
});

test('pausada não aciona', () => {
  assert.deepEqual(simular(() => ({ yaw: 0, bloqueio: 'pausada' })), []);
});

test('tempo ajustável (400 ms a 3 s, passos de 100 ms)', () => {
  const d = simular(() => ({ yaw: 0 }), { ms: 1500 });
  assert.ok(d[0][1] >= 1500 && d[0][1] <= 1517);
  assert.equal(ajustarMs(900, 1), 1000);
  assert.equal(ajustarMs(PERM.MIN_MS, -1), PERM.MIN_MS);
  assert.equal(ajustarMs(PERM.MAX_MS, 3), PERM.MAX_MS);
});

test('clique por toque/pinça no mesmo instante da contagem: a permanência não aciona de novo', () => {
  const perm = criarPermanencia(), disparos = [];
  for (let i = 0, t = 0; t <= 3000; t = (++i * 1000) / 60) {
    if (Math.abs(t - 400) < 9) perm.marcarAcionado('A', t); // o toque clicou A no meio da contagem (entre dois quadros)
    const r = perm.passo({ t, chave: 'A', elegivel: true, dir: dirDe(0) });
    if (r.disparar) disparos.push(t);
  }
  assert.deepEqual(disparos, []);
});

test('mão perdida (dedo apontando) e de volta no mesmo botão: rearma e aciona de novo depois do tempo todo', () => {
  const d = simular((t) => ({ yaw: 0, bloqueio: t > 1200 && t < 1500 ? 'sem-mao' : null }));
  assert.equal(d.length, 2);
  assert.ok(d[1][1] >= 1500 + 900);
});

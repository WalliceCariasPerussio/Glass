// Confirmação em duas etapas: olhar e ler não acionam; só ir de propósito ao Confirmar e estabilizar aciona, uma vez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarDuasEtapas, DUAS } from '../src/permanencia.js';

// trajeto(t) → { chave, sobreConfirmar, bloqueio }; 60 Hz
function simular(trajeto, ate) {
  const d = criarDuasEtapas(), disparos = [], mostrou = new Set();
  for (let i = 0, t = 0; t <= ate; t = (++i * 1000) / 60) {
    const p = trajeto(t);
    const r = d.passo({ t, chave: p.chave ?? null, elegivel: p.elegivel ?? true, sobreConfirmar: !!p.sobre, bloqueio: p.bloqueio ?? null });
    if (r.pendente) mostrou.add(r.pendente);
    if (r.disparar) disparos.push([r.disparar, Math.round(t)]);
  }
  return { disparos, mostrou };
}

test('leitura prolongada (35 s olhando o mesmo botão, com tremor): nunca aciona; o Confirmar aparece uma vez e some', () => {
  let aparicoes = 0, antes = null;
  const d = criarDuasEtapas();
  for (let i = 0, t = 0; t <= 35_000; t = (++i * 1000) / 60) {
    const r = d.passo({ t, chave: Math.sin(t / 40) > 0.97 ? null : 'A', elegivel: true }); // tremor tira a mira do botão às vezes
    assert.equal(r.disparar, null);
    if (r.pendente && !antes) aparicoes++;
    antes = r.pendente;
  }
  assert.equal(aparicoes, 1);
});

test('varredura entre botões (menos que o tempo de foco em cada): nada aparece, nada aciona', () => {
  const botoes = ['A', 'B', 'C', 'D', 'E'];
  const { disparos, mostrou } = simular((t) => ({ chave: botoes[Math.floor(t / 400) % 5] }), 20_000);
  assert.deepEqual(disparos, []);
  assert.equal(mostrou.size, 0);
});

test('foco + ir ao Confirmar e estabilizar: uma ação por confirmação', () => {
  // foca A (0,7 s), viaja 300 ms por cima de B, fica no Confirmar 0,6 s, depois continua lá 3 s
  const { disparos } = simular((t) => (t < 700 ? { chave: 'A' } : t < 1000 ? { chave: 'B' } : { sobre: true }), 4600);
  assert.deepEqual(disparos.map((x) => x[0]), ['A']);
  assert.ok(disparos[0][1] >= 1000 + DUAS.ESTAVEL_MS - 20);
});

test('tremor no Confirmar (sai e volta rápido) não aciona antes de estabilizar', () => {
  const { disparos } = simular((t) => (t < 700 ? { chave: 'A' } : { sobre: Math.floor(t / 200) % 2 === 0 }), 2400);
  assert.deepEqual(disparos, []);
});

test('expira sem confirmar; perder o sensor ou a mão cancela; não aciona sensível', () => {
  assert.deepEqual(simular((t) => (t < 700 ? { chave: 'A' } : { chave: 'A' }), 7000).disparos, []); // expirou e não volta
  assert.deepEqual(simular((t) => (t < 700 ? { chave: 'A' } : t < 900 ? { bloqueio: 'sem-sensor' } : { sobre: true }), 3000).disparos, []);
  assert.deepEqual(simular((t) => (t < 700 ? { chave: 'A' } : t < 900 ? { bloqueio: 'sem-mao' } : { sobre: true }), 3000).disparos, []);
  assert.deepEqual(simular((t) => (t < 2000 ? { chave: 'L', elegivel: false } : { sobre: true }), 4000).disparos, []);
});

test('demorar no caminho (mais que 1,5 s longe do alvo) cancela', () => {
  const { disparos } = simular((t) => (t < 700 ? { chave: 'A' } : t < 2400 ? { chave: null } : { sobre: true }), 4000);
  assert.deepEqual(disparos, []);
});

test('depois de expirar, sair e voltar ao botão oferece o Confirmar de novo', () => {
  const { disparos } = simular((t) => (t < 6000 ? { chave: 'A' } : t < 6400 ? { chave: null } : t < 7200 ? { chave: 'A' } : { sobre: true }), 8200);
  assert.deepEqual(disparos.map((x) => x[0]), ['A']);
});

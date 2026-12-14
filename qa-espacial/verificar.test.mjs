// Autoteste do verificar.mjs: leitura dos resultados e filtro do --watch (sem rodar nada).
import test from 'node:test';
import assert from 'node:assert/strict';
import { resumoNode, resumoPlaywright, ignorado } from './verificar.mjs';

test('resumoNode lê TAP do node --test: ok, falhas e pulados de nível 0', () => {
  const tap = ['# Subtest: a', 'ok 1 - a', '# Subtest: b', '    not ok 1 - sub', 'not ok 2 - b falhou\r', 'ok 3 - c # SKIP sem iPhone', '# pass 2', '# fail 1'].join('\n');
  assert.deepEqual(resumoNode(tap), { ok: 2, falhas: ['b falhou'], pulados: ['c # SKIP sem iPhone'] });
});

test('resumoPlaywright: projeto no nome, 1ª linha do erro sem cor, pulados com motivo e erros globais', () => {
  const j = {
    suites: [{ suites: [{ specs: [{ title: 'x', tests: [
      { projectName: 'iphone', status: 'unexpected', annotations: [], results: [{ error: { message: '\x1b[31mError: quebrou\x1b[39m\nstack' } }] },
      { projectName: 'desktop', status: 'skipped', annotations: [{ type: 'skip', description: 'só iphone' }], results: [{}] },
      { projectName: 'web', status: 'expected', annotations: [], results: [{}] },
    ] }] }] }],
    errors: [{ message: 'Error: Timed out waiting for webServer\n...' }],
  };
  assert.deepEqual(resumoPlaywright(j), {
    ok: 1, falhas: ['[iphone] x — Error: quebrou', 'Error: Timed out waiting for webServer'], pulados: ['[desktop] x — só iphone'],
  });
});

test('--watch ignora builds e artefatos (sem laço) e reage ao código', () => {
  for (const a of ['node_modules\\three\\x.js', 'dist\\index.html', 'test-results\\a\\b.png', 'qa-espacial\\.dist\\assets\\m.js',
    'qa-espacial\\.resultados\\playwright.json', 'vite.config.js.timestamp-1734000000000-abc123.mjs', '.git\\index', 'app-windows\\Glass\\x', 'src\\main.js~']) {
    assert.equal(ignorado(a), true, a);
  }
  for (const a of ['src\\main.js', 'index.html', 'tests\\unit.test.js', 'qa-espacial\\espacial.spec.js', 'scripts/controle.js']) {
    assert.equal(ignorado(a), false, a);
  }
});

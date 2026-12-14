// Calibração da pinça: só aceita um limiar pessoal medido, com zero falsos cliques da mão aberta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calibrarPinca } from '../src/calibracao.js';
import { CFG } from '../src/gestures.js';

const serie = (n, base, amp, fase = 0) => Array.from({ length: n }, (_, i) => base + amp * Math.sin(i * 0.7 + fase) * Math.sin(i * 0.13));

test('pinça confortável mais aberta que o padrão: limiar pessoal acima dela, sem falso clique da mão aberta', () => {
  const abertos = serie(90, 0.85, 0.15), fechados = serie(60, 0.36, 0.04); // a pessoa não fecha até 0,30 (padrão)
  const r = calibrarPinca(abertos, fechados);
  assert.equal(r.ok, true, r.motivo);
  assert.ok(r.pressRatio > 0.4 && r.pressRatio < 0.55, `pressRatio ${r.pressRatio}`);
  assert.ok(r.pressRatio > CFG.pressRatio, 'só é mais folgado que o padrão porque foi medido');
  assert.ok(r.pressRatio + r.releaseGap < r.abertoMin, 'solta antes de a mão abrir de todo');
  assert.equal(r.falsos, 0);
});

test('mão aberta que às vezes quase fecha: recusa o limiar que geraria falsos cliques', () => {
  const abertos = [...serie(80, 0.8, 0.1), 0.40, 0.39, 0.41, ...serie(20, 0.8, 0.1)]; // um "quase fecha" de 3 quadros
  const fechados = serie(40, 0.3, 0.03);
  const r = calibrarPinca(abertos, fechados);
  assert.equal(r.ok, false);
  assert.ok(r.falsos >= 1);
  assert.match(r.motivo, /falso/);
});

test('aberta e fechada parecidas ou poucos quadros: mantém o ajuste atual', () => {
  assert.equal(calibrarPinca(serie(60, 0.5, 0.05), serie(40, 0.45, 0.05)).ok, false);
  assert.match(calibrarPinca(serie(5, 0.8, 0.1), serie(40, 0.3, 0.02)).motivo, /poucos quadros/);
});

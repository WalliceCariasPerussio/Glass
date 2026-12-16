import test from 'node:test';
import assert from 'node:assert/strict';
import { lerQR, pedacos } from '../ponte.mjs';

test('QR do PC vira endereço do app (porta 8442) + código; outros QR são ignorados', () => {
  assert.deepEqual(lerQR('https://192.0.2.28:8443/?p=ABCD2345'), { base: 'http://192.0.2.28:8442', codigo: 'ABCD2345' });
  assert.deepEqual(lerQR(' https://meu-pc.local:8443/?p=ABCDEFGH \n'), { base: 'http://meu-pc.local:8442', codigo: 'ABCDEFGH' });
  for (const lixo of ['https://10.0.0.1:8443/?p=abc', 'https://x/?p=ABCDEF0O', 'exp://10.0.0.1:8081', 'javascript:alert(1)', '', null,
    'https://10.0.0.1:8443/?p=ABCDEFGH&x=1', 'https://a/b"c:8443/?p=ABCDEFGH']) assert.equal(lerQR(lixo), null, String(lixo));
});

test('arquivo em pedaços: base64 válido em cada um, último marcado, junta igual ao original', () => {
  const dados = Buffer.alloc(1_300_000, 7).map((_, i) => i % 251);
  const b64 = dados.toString('base64');
  const p = pedacos(b64);
  assert.equal(p.length, Math.ceil(b64.length / (512 * 1024)));
  assert.deepEqual(p.map((x) => x.fim), [...Array(p.length - 1).fill(false), true]);
  assert.ok(p.every((x) => x.parte.length % 4 === 0 || x.fim));
  assert.deepEqual(Buffer.concat(p.map((x) => Buffer.from(x.parte, 'base64'))), dados);
  assert.deepEqual(pedacos(''), [{ parte: '', fim: true }]); // arquivo vazio ainda termina
});

test('plugin do controle do VR Box: entra uma vez no MainActivity.kt, com imports e os desvios de evento', async () => {
  const { injetar } = (await import('../plugins/controle-vr.js')).default;
  const base = 'package x\n\nimport android.os.Build\nimport android.os.Bundle\n\nclass MainActivity : ReactActivity() {\n  fun a() {}\n}\n';
  const k = injetar(base);
  assert.equal(injetar(k), k, 'idempotente: prebuild de novo não duplica');
  for (const s of ['import android.view.KeyEvent', 'override fun dispatchKeyEvent', 'override fun dispatchTouchEvent', 'override fun dispatchGenericMotionEvent', '"controleVR"']) assert.ok(k.includes(s), s);
  assert.equal(k.match(/import android\.os\.Build/g).length, 1, 'import repetido');
  assert.ok(k.trimEnd().endsWith('}') && k.indexOf('fun a()') < k.indexOf('dispatchKeyEvent'), 'métodos dentro da classe');
  assert.throws(() => injetar('class X {}'), /Bundle/);
});

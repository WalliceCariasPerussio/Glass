import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createControle, comando } from '../scripts/controle.js';
import { createPareamento, rotasPC } from '../scripts/pareamento.js';

const PC = '127.0.0.1', CELULAR = '192.0.2.40', TUNEL = { 'x-forwarded-for': '203.0.113.9' };
function servidor() {
  const linhas = [];
  let parado = 0;
  const par = createPareamento();
  const controle = createControle({ pareamento: par, mouse: () => ({ enviar: (l) => linhas.push(l), parar: () => parado++ }) });
  const tela = { compartilhando: () => false, pedindo: () => [] };
  const listarJanelas = async () => [{ id: 'window:7:0', nome: 'Orca', mini: 'data:,' }];
  const rotas = rotasPC(par, { controle, tela, listarJanelas });
  const call = (method, url, ip, body, headers = {}) => new Promise((resolve) => {
    const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
      method, url, socket: { remoteAddress: ip }, headers: { host: 'localhost:8443', ...headers },
    });
    const res = { setHeader() {}, end(d) { resolve({ code: this.statusCode, data: JSON.parse(d) }); } };
    controle(req, res, () => rotas(req, res, () => resolve({ code: 'next' })));
  });
  return { par, call, linhas, parados: () => parado };
}

test('controle: o código do QR é a permissão; sem ele nada mexe no mouse', async () => {
  const { par, call, linhas } = servidor();
  const lote = (codigo, eventos) => call('POST', '/controle/eventos', CELULAR, { codigo, eventos });
  assert.equal((await lote('AAAAAAAA', [{ t: 'd' }])).code, 403);
  assert.equal((await call('GET', '/controle/estado', PC)).data.ativo, false); // código errado não liga nada
  assert.equal((await call('POST', '/controle/ativar', PC)).code, 404); // o PC não precisa mais ligar
  assert.equal((await lote(par.codigo, [{ t: 'm', x: 0.5, y: 1.7 }, { t: 'd' }, { t: 'u' }, { t: 'w', d: -3 }])).code, 200);
  assert.deepEqual(linhas, ['m 0.5000 1.0000', 'd', 'u', 'w -3']); // coordenada fora da tela é limitada
  assert.equal((await call('GET', '/controle/estado', CELULAR)).code, 403);
  assert.equal((await call('GET', '/controle/estado', PC)).data.ativo, true);
  assert.equal((await call('GET', '/pc/estado', PC)).data.controle, true); // a página do PC avisa
});

test('controle: lote inválido não move nada; "Desconectar o celular" solta os botões', async () => {
  const { par, call, linhas, parados } = servidor();
  const lote = (eventos, codigo = par.codigo) => call('POST', '/controle/eventos', CELULAR, { codigo, eventos });
  assert.equal((await lote([{ t: 'm', x: 0.2, y: 0.2 }, { t: 'rm -rf' }])).code, 400);
  assert.equal((await lote(Array(31).fill({ t: 'u' }))).code, 400);
  assert.equal((await lote([{ t: 'm', x: 'a', y: 0 }])).code, 400);
  assert.equal(linhas.length, 0); // lote inválido não executa nem parte dele
  assert.equal((await call('GET', '/controle/estado', PC)).data.ativo, false);
  await lote([{ t: 'd' }]);
  const antigo = par.codigo;
  await call('POST', '/pc/novo-codigo', PC);
  assert.deepEqual(linhas, ['d', 'u', 'ru']);
  assert.equal(parados(), 1);
  assert.equal((await lote([{ t: 'd' }], antigo)).code, 403);
});

test('pareamento: página /pc só no PC; ping do celular; 10 erros e "novo código" invalidam o antigo', async () => {
  const { par, call } = servidor();
  assert.equal((await call('GET', '/pc/estado', CELULAR)).code, 403);
  assert.equal((await call('GET', '/pc/estado', PC, null, TUNEL)).code, 403);
  const est = (await call('GET', '/pc/estado', PC)).data;
  assert.equal(est.codigo, par.codigo);
  assert.ok(est.urls.every((u) => u.endsWith(`:8443/?p=${par.codigo}`)));
  assert.equal(est.visto, null);
  assert.deepEqual((await call('GET', `/pc/ping?p=${par.codigo}`, CELULAR)).data, { tela: false, render: false });
  assert.ok((await call('GET', '/pc/estado', PC)).data.visto); // "celular conectado"
  assert.equal((await call('GET', '/pc/janelas?p=ERRADO00', CELULAR)).code, 403);
  assert.deepEqual((await call('GET', `/pc/janelas?p=${par.codigo}`, CELULAR)).data, [{ id: 'window:7:0', nome: 'Orca', mini: 'data:,' }]);

  const antigo = par.codigo;
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/pc/ping?p=ERRADO00', CELULAR)).code, 403);
  assert.notEqual(par.codigo, antigo); // quem tentava adivinhar recomeça do zero
  assert.equal((await call('GET', `/pc/ping?p=${antigo}`, CELULAR)).code, 403);

  await call('POST', '/controle/eventos', CELULAR, { codigo: par.codigo, eventos: [{ t: 'u' }] });
  const atual = par.codigo;
  assert.equal((await call('POST', '/pc/novo-codigo', CELULAR)).code, 403);
  assert.notEqual((await call('POST', '/pc/novo-codigo', PC)).data.codigo, atual);
  assert.equal((await call('GET', `/pc/ping?p=${atual}`, CELULAR)).code, 403);
  assert.equal((await call('GET', '/controle/estado', PC)).data.ativo, false); // novo código também desliga o mouse
});

test('pareamento: com arquivo, o código sobrevive ao reinício do PC (escaneia uma vez só)', async () => {
  const { mkdtempSync, readFileSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const arquivo = join(mkdtempSync(join(tmpdir(), 'glass-')), 'codigo-pc.txt');
  const a = createPareamento({ arquivo });
  assert.equal(createPareamento({ arquivo }).codigo, a.codigo);
  a.trocar();
  assert.equal(readFileSync(arquivo, 'utf8'), a.codigo);
  writeFileSync(arquivo, '../lixo');
  assert.match(createPareamento({ arquivo }).codigo, /^[A-Z2-9]{8}$/); // arquivo estragado: código novo
});

test('controle: comandos aceitos', () => {
  assert.equal(comando({ t: 'w', d: 99 }), 'w 10');
  assert.equal(comando({ t: 'm', x: -1, y: 0.25 }), 'm 0.0000 0.2500');
  assert.equal(comando({ t: 'm', x: Infinity, y: 0 }), null);
  assert.equal(comando({ t: 'x' }), null);
  // janela solta (mira no headset): o PC acha a janela pelo HWND do id do desktopCapturer; lixo vira tela inteira
  assert.equal(comando({ t: 'm', x: 0.5, y: 0.25, j: 'window:131754:0' }), 'mj 131754 0.5000 0.2500');
  assert.equal(comando({ t: 'm', x: 0.5, y: 0.25, j: 'window:1;calc:0' }), 'm 0.5000 0.2500');
  assert.equal(comando({ t: 'm', x: 0.5, y: 0.25, j: 'tela' }), 'm 0.5000 0.2500');
});

test('servidor do app Windows: serve o build e nunca arquivos fora da pasta dist', async () => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, resolve } = await import('node:path');
  const { arquivoDoBuild } = await import('../desktop/servidor.js');
  const base = mkdtempSync(join(tmpdir(), 'glass-'));
  const dist = resolve(base, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), 'app');
  writeFileSync(join(dist, 'pc.html'), 'pc');
  writeFileSync(join(dist, 'assets', 'a.js'), 'js');
  writeFileSync(join(base, 'segredo.txt'), 'não');
  assert.equal(String((await arquivoDoBuild(dist, '/')).corpo), 'app');
  assert.equal(String((await arquivoDoBuild(dist, '/pc')).corpo), 'pc'); // /pc abre pc.html
  assert.equal((await arquivoDoBuild(dist, '/assets/a.js')).tipo, 'text/javascript; charset=utf-8');
  for (const u of ['/../segredo.txt', '/%2e%2e/segredo.txt', '/assets/..%2f..%2fsegredo.txt', '/..\segredo.txt', '/nada.js']) {
    assert.equal(await arquivoDoBuild(dist, u), null, u);
  }
});

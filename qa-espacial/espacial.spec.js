// QA espacial — app real no navegador com mãos sintéticas injetadas em glass.processHands (mesmo caminho do MediaPipe):
// mão → motor de gestos → PointerEvents → janelas/botões; e, no modo mouse, → /controle/eventos.
// O PC nunca é controlado: /pc/ping e /controle/eventos são interceptados pelo teste (e o servidor usa GLASS_MOUSE_FALSO).
import { test, expect } from '@playwright/test';

const QUADRO_MS = 33; // ~30 Hz, tempo real (o motor recebe performance.now(), como na câmera)

async function abrir(page, { pc = false, online = true } = {}) {
  const rede = { online, falharSoltar: false, eventos: [] };
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/(mediapipe|models)\//, (r) => r.abort()); // IA desligada: as mãos vêm do teste (mais rápido)
  if (pc) {
    await page.route('**/pc/ping**', (r) => (rede.online ? r.fulfill({ json: { tela: false, render: false } }) : r.abort('connectionrefused')));
    await page.route('**/controle/eventos', (r) => {
      if (!rede.online) return r.abort('connectionrefused');
      const { eventos } = r.request().postDataJSON();
      if (rede.falharSoltar && eventos.some((e) => e.t === 'u')) { rede.falharSoltar = false; return r.abort('connectionreset'); }
      rede.eventos.push(...eventos);
      return r.fulfill({ json: { ok: true } });
    });
  }
  await page.goto(pc ? '/?p=QATESTE2' : '/');
  await page.waitForFunction(() => window.glass);
  await page.evaluate((ms) => {
    document.querySelector('#start').hidden = true;
    const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
    const mao = ([sx, sy, pinca]) => {
      const nx = sx / innerWidth, ny = sy / innerHeight;
      const lm = Array.from({ length: 21 }, () => P(nx, ny));
      lm[0] = P(nx, ny + 0.1);
      const w = Array.from({ length: 21 }, () => P());
      w[5] = P(0, -0.09); w[8] = P(pinca ? 0.01 : 0.08, 0);
      return { lm, w };
    };
    window.play = async (quadros) => {
      for (const maos of quadros) {
        const hs = maos.map(mao);
        glass.processHands({
          landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w),
          handedness: hs.map(() => [{ categoryName: 'Right', score: 0.95 }]),
        }, performance.now());
        await new Promise((ok) => setTimeout(ok, ms));
      }
    };
  }, QUADRO_MS);
  return { rede, erros };
}

const play = (page, quadros) => page.evaluate((q) => window.play(q), quadros);
const hold = (maos, n) => Array(n).fill(maos);
const sumir = (n = 10) => hold([], n); // mão sai da imagem / rastreamento perdido
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const mover = (a, b, n = 15, pinca = true) => Array.from({ length: n }, (_, i) => [[...lerp(a, b, (i + 1) / n), pinca]]);
const pincar = ([x, y]) => [...hold([[x, y, false]], 8), ...hold([[x, y, true]], 3)];
const clicar = (p) => [...pincar(p), ...hold([[...p, false]], 3), ...sumir(8)];
const arrastar = (a, b) => [...pincar(a), ...mover(a, b), ...hold([[...b, true]], 5), ...hold([[...b, false]], 3), ...sumir(8)];
const centro = async (loc) => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const abrirJanela = (page, id) => page.evaluate((i) => { document.getElementById(i).hidden = false; }, id);

// Barra de título alcançável = parte visível na tela com o próprio elemento por cima (não coberta por barra/dock).
const barraAlcancavel = (page, id) => page.evaluate((i) => {
  const bar = document.querySelector(`#${i} .panel-bar`);
  if (document.getElementById(i).hidden) return false;
  const r = bar.getBoundingClientRect();
  const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, innerWidth), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, innerHeight);
  if (x1 - x0 < 44 || y1 - y0 < 24) return false;
  return document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2)?.closest('.panel-bar') === bar;
}, id);

// Tenta os caminhos de recuperação que a interface oferece hoje: fechar/reabrir pelo menu e "Recentralizar".
async function recuperar(page, id) {
  if (await barraAlcancavel(page, id)) return 'já alcançável (limitada na borda)';
  await page.click('#menu-btn');
  await page.click(`#menu [data-panel="${id}"]`);
  await page.click(`#menu [data-panel="${id}"]`);
  await page.click('#menu-btn');
  if (await barraAlcancavel(page, id)) return 'fechar e reabrir pelo menu';
  await page.click('#menu-btn');
  await page.click('#menu [data-act="reset"]');
  await page.click('#menu-btn');
  if (await barraAlcancavel(page, id)) return 'Recentralizar';
  return 'nenhum';
}

// estado do botão esquerdo do mouse do PC depois dos eventos que chegaram ao servidor (d = aperta, u = solta)
const botaoPreso = (eventos) => eventos.reduce((preso, e) => (e.t === 'd' ? true : e.t === 'u' ? false : preso), false);

test.describe('janelas e gestos', () => {
  test('perder a mão no meio do arraste não entrega o item (cancelar ≠ soltar)', async ({ page }) => {
    const { erros } = await abrir(page);
    await abrirJanela(page, 'p-lab');
    const token = page.locator('#token'), zona = page.locator('#dropzone');
    const a = await centro(token), b = await centro(zona);
    await play(page, [...pincar(a), ...mover(a, b), ...hold([[...b, true]], 5)]);
    await expect(zona).toHaveClass(/over/); // o arraste chegou à zona
    await play(page, sumir(10)); // e aí a mão some, ainda em pinça
    await expect(page.locator('#last-event')).toContainText('cancelada');
    await expect(zona, 'item foi entregue mesmo com a ação cancelada').not.toContainText('Recebido');
    expect(erros).toEqual([]);
  });

  test('perder a mão durante a pinça sobre um botão não clica', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-lab');
    const alvo = page.locator('[data-target]').first();
    await play(page, [...pincar(await centro(alvo)), ...sumir(10)]);
    await expect(page.locator('#last-event')).toContainText('cancelada');
    await expect(alvo.locator('small')).toHaveText('0');
  });

  test('mão que volta ainda em pinça não clica onde reaparece', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-lab');
    const [a, b] = [page.locator('[data-target]').nth(0), page.locator('[data-target]').nth(2)];
    const pb = await centro(b);
    await play(page, [...pincar(await centro(a)), ...sumir(10), ...hold([[...pb, true]], 4), ...hold([[...pb, false]], 3), ...sumir(8)]);
    await expect(b.locator('small'), 'pinça herdada virou clique no botão C').toHaveText('0');
  });

  test('perder a mão arrastando a janela não trava: a próxima pinça arrasta de novo', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-clock');
    const janela = page.locator('#p-clock'), barra = page.locator('#p-clock .panel-bar span');
    const x0 = (await janela.boundingBox()).x;
    const p = await centro(barra);
    await play(page, [...pincar(p), ...mover(p, [p[0] + 40, p[1]], 8), ...sumir(10)]);
    const x1 = (await janela.boundingBox()).x;
    expect(x1 - x0).toBeGreaterThan(25);
    const q = await centro(barra);
    await play(page, arrastar(q, [q[0] + 50, q[1] + 30]));
    expect((await janela.boundingBox()).x - x1).toBeGreaterThan(30);
  });

  test('redimensionar com duas mãos não clica no botão sob a segunda mão', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-lab');
    const janela = page.locator('#p-lab'), alvo = page.locator('[data-target]').first();
    const w0 = (await janela.boundingBox()).width;
    const a = await centro(page.locator('#p-lab .panel-bar span')), b = await centro(alvo), c = [b[0] + 40, b[1] + 20];
    await play(page, [
      ...hold([[...a, false], [...b, false]], 8), ...hold([[...a, true], [...b, true]], 3),
      ...Array.from({ length: 12 }, (_, i) => [[...a, true], [...lerp(b, c, (i + 1) / 12), true]]),
      ...hold([[...a, true], [...c, true]], 5), ...hold([[...a, false], [...c, false]], 3), ...sumir(8),
    ]);
    expect(Math.abs((await janela.boundingBox()).width - w0)).toBeGreaterThan(5); // houve redimensionamento
    await expect(alvo.locator('small'), 'o gesto de redimensionar clicou no botão A').toHaveText('0');
  });

  test('janela arrastada para fora da tela pode ser recuperada', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-clock');
    const p = await centro(page.locator('#p-clock .panel-bar span'));
    // com object-fit: cover a imagem da câmera é mais larga que a tela (no iPhone em retrato, ~550 px de cada lado):
    // o cursor da mão pode ir além da borda e levar a janela junto
    await play(page, arrastar(p, [-260, p[1]]));
    const caminho = await recuperar(page, 'p-clock');
    test.info().annotations.push({ type: 'recuperação', description: caminho });
    expect(caminho, 'janela perdida fora da tela sem caminho de volta').not.toBe('nenhum');
  });

  test('janela ampliada com duas mãos mantém a barra alcançável (ou volta pelo menu)', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page, 'p-status');
    const r = await page.locator('#p-status .panel-bar').boundingBox();
    const y = r.y + r.height / 2, a = [r.x + 30, y], b = [r.x + 150, y], c = [700, y]; // esticar pela barra; c pode passar da borda
    await play(page, [
      ...hold([[...a, false], [...b, false]], 8), ...hold([[...a, true], [...b, true]], 3),
      ...Array.from({ length: 15 }, (_, i) => [[...a, true], [...lerp(b, c, (i + 1) / 15), true]]),
      ...hold([[...a, true], [...c, true]], 5), ...hold([[...a, false], [...c, false]], 3), ...sumir(8),
    ]);
    expect((await page.locator('#p-status').boundingBox()).width).toBeGreaterThan(r.width * 1.5);
    const caminho = await recuperar(page, 'p-status');
    test.info().annotations.push({ type: 'recuperação', description: caminho });
    expect(caminho, 'barra (e o ✕) fora da tela: janela não move nem fecha por gesto e o menu não a traz de volta').not.toBe('nenhum');
  });

  test('linha de status não cobre a barra de título das janelas (celular sem PC)', async ({ page }) => {
    await abrir(page);
    await page.click('#dock [data-act="controle"]'); // sem PC pareado: a linha de status explica como conectar
    await expect(page.locator('#status-line')).toBeVisible();
    const cobertas = [];
    for (const id of ['p-clock', 'p-status', 'p-caps', 'p-lab']) {
      await abrirJanela(page, id);
      if (!(await barraAlcancavel(page, id))) cobertas.push(id);
      await page.evaluate((i) => { document.getElementById(i).hidden = true; }, id);
    }
    expect(cobertas, 'pinça na barra destas janelas cai na #status-line: não dá para arrastar nem fechar pelo ✕').toEqual([]);
  });

  test('modo headset: pinça sem cursor visível não aciona a barra do headset', async ({ page }) => {
    await abrir(page);
    await page.click('#dock [data-act="stereo"]');
    await expect(page.locator('body')).toHaveClass(/stereo/);
    // no headset o esqueleto e os cursores ficam ocultos (body.stereo #overlay), mas a pinça continua clicando no DOM
    await play(page, clicar(await centro(page.locator('#stereo-bar [data-act="stereo"]'))));
    await expect(page.locator('body'), 'pinça invisível clicou em "Sair" e saiu do headset').toHaveClass(/stereo/);
  });
});

test.describe('modo mouse do PC e reconexão do Windows', () => {
  test.skip(({ isMobile }) => !isMobile, 'lógica igual nos dois projetos: roda só no iphone');

  async function controlando(page, opts) {
    const r = await abrir(page, { pc: true, ...opts });
    if (r.rede.online) await expect(page.locator('#c-pc')).toHaveText('PC ✓', { timeout: 5_000 });
    await page.click('#dock [data-act="controle"]');
    if (r.rede.online) await expect(page.locator('body')).toHaveClass(/controlling/);
    return r;
  }

  test('sem ligar o mouse, a página nunca fica marcada como "controlando o PC"', async ({ page }) => {
    await abrir(page);
    const marcas = await page.evaluate(async () => {
      const v = [];
      for (let i = 0; i < 18; i++) { v.push(document.body.classList.contains('controlling')); await new Promise((ok) => setTimeout(ok, 250)); }
      return v;
    });
    expect(marcas.some(Boolean), 'body.controlling liga e desliga sozinho a cada consulta ao PC (2 s)').toBe(false);
  });

  test('perder a mão durante a pinça solta o botão do mouse do PC', async ({ page }) => {
    const { rede } = await controlando(page);
    await play(page, [...pincar([200, 400]), ...sumir(10)]);
    await expect.poll(() => rede.eventos.some((e) => e.t === 'd')).toBe(true);
    await expect.poll(() => botaoPreso(rede.eventos)).toBe(false);
  });

  test('câmera congelada durante a pinça (sem quadros) solta o botão do PC em até 1,5 s', async ({ page }) => {
    const { rede } = await controlando(page);
    await play(page, pincar([200, 400])); // e nenhum quadro depois: câmera pausada (Central de Controle, troca de app, calor)
    await expect.poll(() => rede.eventos.some((e) => e.t === 'd')).toBe(true);
    await expect.poll(() => botaoPreso(rede.eventos), { timeout: 1_500, message: 'botão do mouse do PC ficou preso' }).toBe(false);
  });

  test('falha de rede ao enviar o "soltar" não deixa o botão do PC preso', async ({ page }) => {
    const { rede } = await controlando(page);
    rede.falharSoltar = true; // Wi-Fi perde só o pacote do "soltar"
    await play(page, [...pincar([200, 400]), ...hold([[200, 400, false]], 25)]); // mão segue visível e se movendo
    await expect.poll(() => rede.eventos.some((e) => e.t === 'd')).toBe(true);
    await expect.poll(() => botaoPreso(rede.eventos), { timeout: 3_000, message: '"soltar" perdido não foi reenviado' }).toBe(false);
  });

  test('desligar o mouse pelo celular no meio da pinça solta o botão do PC', async ({ page }) => {
    const { rede } = await controlando(page);
    await play(page, pincar([200, 400]));
    await expect.poll(() => rede.eventos.some((e) => e.t === 'd')).toBe(true);
    await page.click('#dock [data-act="controle"]');
    await expect(page.locator('body')).not.toHaveClass(/controlling/);
    await expect.poll(() => botaoPreso(rede.eventos)).toBe(false);
  });

  test('Windows reinicia: celular avisa "Procurando o PC…" e retoma sozinho com o mesmo código', async ({ page }) => {
    const { rede } = await controlando(page);
    rede.online = false;
    await expect(page.locator('#status-line')).toContainText('Procurando o PC', { timeout: 6_000 });
    await expect(page.locator('body')).not.toHaveClass(/controlling/);
    rede.online = true;
    await expect(page.locator('#status-line')).toContainText('Controlando o PC', { timeout: 6_000 });
    const n = rede.eventos.length;
    await play(page, hold([[220, 420, false]], 10));
    await expect.poll(() => rede.eventos.length).toBeGreaterThan(n);
  });

  test('PC reconecta no meio de um arraste de janela: a janela não fica presa à mão', async ({ page }) => {
    const { rede } = await abrir(page, { pc: true, online: false }); // Windows ainda fora
    await abrirJanela(page, 'p-clock');
    await abrirJanela(page, 'p-lab');
    const relogio = page.locator('#p-clock');
    const p0 = await centro(page.locator('#p-clock .panel-bar span')), y0 = (await relogio.boundingBox()).y;
    await play(page, arrastar(p0, [p0[0], p0[1] + 170])); // tira o Relógio de baixo da linha de status (teste próprio acima)
    expect((await relogio.boundingBox()).y - y0).toBeGreaterThan(100);
    await page.click('#dock [data-act="controle"]'); // mouse pedido com o PC fora: a mão ainda mexe nas janelas do celular
    await expect(page.locator('#status-line')).toContainText('Procurando o PC', { timeout: 6_000 });
    const p = await centro(page.locator('#p-clock .panel-bar span')), q = [p[0] + 25, p[1]], x0 = (await relogio.boundingBox()).x;
    await play(page, [...pincar(p), ...mover(p, q, 5)]);
    expect((await relogio.boundingBox()).x - x0, 'o arraste do Relógio não começou').toBeGreaterThan(10);
    rede.online = true; // Windows volta enquanto a pinça continua
    await play(page, hold([[...q, true]], 90));
    await expect(page.locator('body')).toHaveClass(/controlling/);
    await play(page, [...hold([[...q, false]], 3), ...sumir(8)]);
    rede.online = false; // cai de novo: a mão volta a mexer nas janelas do celular
    await expect(page.locator('body')).not.toHaveClass(/controlling/, { timeout: 6_000 });
    const antes = await relogio.boundingBox();
    const l = await centro(page.locator('#p-lab .panel-bar span'));
    await play(page, arrastar(l, [l[0] + 30, l[1] - 40]));
    expect(await relogio.boundingBox(), 'arrastar o Laboratório também moveu o Relógio (ponteiro preso)').toEqual(antes);
  });
});

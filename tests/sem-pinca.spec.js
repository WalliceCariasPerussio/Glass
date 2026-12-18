// Usar o Glass sem pinça (o gesto que falhava no iPhone): apontar com o indicador e esperar o anel, mover janelas sem
// sustentar a pinça e, para quem prefere a pinça, trava contra cliques repetidos e calibração medida.
// Mãos sintéticas no mesmo caminho do MediaPipe (glass.processHands), a 30 Hz no relógio da página.
import { test, expect } from '@playwright/test';

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'lógica igual em todos os projetos: roda no desktop');

async function abrir(page) {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/(mediapipe|models)\//, (r) => r.abort()); // as mãos vêm do teste
  await page.clock.install(); // anda sozinho até a primeira mão (ver play)
  await page.goto('/');
  await page.waitForFunction(() => window.glass);
  await page.evaluate(() => {
    document.querySelector('#start').hidden = true;
    const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
    // mão: [x, y, razão da pinça] (razão < 0,30 = pinça no ajuste padrão; ~0,89 = aberta)
    const mao = ([sx, sy, r]) => {
      const nx = sx / innerWidth, ny = sy / innerHeight, lm = Array.from({ length: 21 }, () => P(nx, ny));
      lm[0] = P(nx, ny + 0.1);
      const w = Array.from({ length: 21 }, () => P());
      w[5] = P(0, -0.09); w[8] = P(r * 0.09, 0);
      return { lm, w };
    };
    window.quadro = (maos) => {
      const hs = maos.map(mao);
      glass.processHands({ landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w), handedness: hs.map(() => [{ categoryName: 'Right', score: 0.95 }]) }, performance.now());
    };
  });
  return erros;
}
// O tempo da página anda só quando o teste manda (a cena desenha nesse intervalo), por mais ocupada que esteja a
// máquina: checar o estado entre as chamadas não vira "câmera congelada" (o vigia daria a mão por perdida), nem tempo
// com o dedo parado, nem sensor perdido.
// Pausar salta 1 s: acontece antes da primeira mão (senão o salto contaria como dedo parado).
const pausada = new WeakSet();
async function pausar(page) {
  if (pausada.has(page)) return;
  pausada.add(page);
  for (;;) { // com a máquina ocupada a hora lida pode já ter passado quando o pedido chega: lê de novo
    try { return await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000); } catch (e) { if (!/to the past/.test(e.message)) throw e; }
  }
}
async function esperar(page, ms) { await pausar(page); await page.clock.runFor(ms); }
// câmera sintética: cada quadro avança 33 ms exatos
async function play(page, quadros) {
  await pausar(page);
  for (const maos of quadros) {
    await page.evaluate((m) => window.quadro(m), maos);
    await page.clock.runFor(33);
  }
}
// anda o tempo da página em passos de 100 ms até fn() valer `valor` (no máximo `ms` de página)
async function ate(page, fn, valor, ms = 5000) {
  for (let t = 0; t < ms && (await page.evaluate(fn)) !== valor; t += 100) await esperar(page, 100);
  expect(await page.evaluate(fn)).toBe(valor);
}
const ABERTA = 0.89;
// parado em p por n quadros com tremor do dedo de ±amp px (determinístico)
const parado = ([x, y], n, amp = 0, r = ABERTA) => Array.from({ length: n }, (_, i) => [[x + amp * Math.sin(i * 1.7), y + amp * Math.cos(i * 2.3), r]]);
const mover = (a, b, n = 15, r = ABERTA) => Array.from({ length: n }, (_, i) => [[a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n, r]]);
const sumir = (n = 10) => Array(n).fill([]);
const centro = async (loc) => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
const contagem = (page, i) => page.locator('[data-target] small').nth(i).textContent();

test('sem pinça, o indicador só destaca: apontar não aciona; Espaço e Confirmar acionam uma vez', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => { glass.setClique('apontar'); document.getElementById('p-lab').hidden = false; });
  const a = await centro(page.locator('[data-target]').first());
  await play(page, parado(a, 90, 4)); // 3 s apontando para A com tremor
  expect(await contagem(page, 0)).toBe('0');
  await expect(page.locator('#confirmar')).toBeVisible();
  await page.evaluate(([x, y]) => { // mão parada sobre A enquanto confirma
    const nx = x / innerWidth, ny = y / innerHeight, lm = Array.from({ length: 21 }, () => ({ x: nx, y: ny, z: 0 })); lm[0] = { x: nx, y: ny + 0.1, z: 0 };
    const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })); w[5] = { x: 0, y: -0.09, z: 0 }; w[8] = { x: 0.08, y: 0, z: 0 };
    window.__mao = setInterval(() => glass.processHands({ landmarks: [lm], worldLandmarks: [w], handedness: [[{ categoryName: 'Right', score: 0.95 }]] }, performance.now()), 33);
  }, a);
  await esperar(page, 300);
  await page.keyboard.press('Space');
  expect(await contagem(page, 0)).toBe('1');
  await page.click('#confirmar');
  expect(await contagem(page, 0)).toBe('2');
  await page.evaluate(() => clearInterval(window.__mao));
  expect(erros).toEqual([]);
});

test('permanência com o indicador (acessibilidade, escolha explícita): clique único com tremor, perda da mão cancela, pinça não clica', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => { glass.setClique('apontar'); glass.setMira({ confirmacao: 'permanencia' }); document.getElementById('p-lab').hidden = false; });
  const [a, b, c] = await Promise.all([0, 1, 2].map((i) => centro(page.locator('[data-target]').nth(i))));

  // 1. dedo parado sobre A com tremor de ±4 px: aciona uma vez em ~0,9 s; continuar ali (2,8 s ao todo) não repete
  await play(page, parado(a, 85, 4));
  expect(await contagem(page, 0)).toBe('1');

  // 2. mão some no meio da contagem: cancela; ao voltar o tempo recomeça do zero
  await play(page, [...mover(a, b, 8), ...parado(b, 15), ...sumir(10), ...parado(b, 18)]);
  expect(await contagem(page, 1)).toBe('0');
  await play(page, parado(b, 30)); // a contagem continua de onde parou: completa os 0,9 s e aciona uma vez
  expect(await contagem(page, 1)).toBe('1');

  // 3. no modo apontar a pinça não clica (só o anel aciona)
  await play(page, [...mover(b, c, 8), ...parado(c, 3), ...parado(c, 6, 0, 0.1), ...parado(c, 3), ...sumir(10)]);
  expect(await contagem(page, 2)).toBe('0');
  expect(erros).toEqual([]);
});

test('mover janela sem pinça (Espaço): seleciona a barra, move e fixa com a tecla, sem fixar sozinha', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => glass.setClique('apontar'));
  await expect.poll(() => page.evaluate(() => glass.os.janelas.length)).toBe(2);
  await esperar(page, 500);
  const p0 = await page.evaluate(() => glass.scene3d.projetar(glass.os.janelas[0].p.barraHit)), y0 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  const segurar = (p) => page.evaluate(([x, y]) => {
    clearInterval(window.__mao);
    const nx = x / innerWidth, ny = y / innerHeight, lm = Array.from({ length: 21 }, () => ({ x: nx, y: ny, z: 0 })); lm[0] = { x: nx, y: ny + 0.1, z: 0 };
    const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })); w[5] = { x: 0, y: -0.09, z: 0 }; w[8] = { x: 0.08, y: 0, z: 0 };
    window.__mao = setInterval(() => glass.processHands({ landmarks: [lm], worldLandmarks: [w], handedness: [[{ categoryName: 'Right', score: 0.95 }]] }, performance.now()), 33);
  }, p);
  await segurar(p0);
  await esperar(page, 400);
  await page.keyboard.press('Space'); // seleciona a barra: modo mover
  await expect.poll(() => page.evaluate(() => glass.os.movendo?.app)).toBeTruthy();
  for (let i = 1; i <= 10; i++) { await segurar([p0[0] + 16 * i, p0[1]]); await esperar(page, 40); }
  await esperar(page, 2500); // parado: no padrão (tecla/botão) não fixa sozinho
  expect(await page.evaluate(() => glass.os.movendo)).not.toBeNull();
  await page.keyboard.press('Enter'); // fixa
  expect(await page.evaluate(() => glass.os.movendo)).toBeNull();
  expect(await page.evaluate(() => glass.os.janelas[0].alvo.yaw)).toBeLessThan(y0 - 0.05);
  await page.evaluate(() => clearInterval(window.__mao));
  expect(erros).toEqual([]);
});

test('controle do VR Box (só clica, não segura) no headset: toque no canto muda o tamanho pela mira, toque fixa; R2 devolve', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => {
    const G = Math.PI / 180;
    window.olhar = (yaw, pitch) => { // cabeça para (rumo, inclinação) em graus
      const sy = Math.sin((yaw * G) / 2), cy = Math.cos((yaw * G) / 2), sx = Math.sin((pitch * G) / 2), cx = Math.cos((pitch * G) / 2);
      glass.scene3d.setHead({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx });
    };
    window.rumo = (obj) => { const v = obj.getWorldPosition(obj.position.clone()), n = v.length(); return [Math.atan2(-v.x, -v.z) / G, Math.asin(v.y / n) / G]; };
    glass.os.info.mira.sensorT = performance.now() + 1e9; // sensores de movimento sempre vivos (sem depender de timer sob carga)
    glass.setPerfil('vr-direto');
    glass.actions.stereo();
    [...glass.os.janelas].forEach(glass.os.fechar);
    glass.os.abrir('notas', { yaw: 0, pitch: 0, w: 0.5, dist: 1 });
    window.olhar(0, 0);
  });
  await page.waitForFunction(() => glass.os.info.headset && glass.os.janelas[0]?.grupo.visible);
  const largura = () => page.evaluate(() => glass.os.janelas[0].alvo.w), w0 = await largura();
  const toque = () => page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
  const pegarCanto = async () => { // mira na alça do canto de baixo à direita (um pouco para fora do conteúdo) e toca
    // A malha ainda cresce após abrir ou fixar o tamanho. Meça o canto só no fim da animação.
    await page.waitForFunction(() => {
      const j = glass.os.janelas[0];
      return Math.abs(j.v.w - j.alvo.w) < 0.001 && Math.abs(j.grupo.scale.x - j.s) < 0.001;
    });
    const [y, x] = await page.evaluate(() => window.rumo(glass.os.janelas[0].p.cantoDHit));
    await page.evaluate(([y, x]) => window.olhar(y - 1, x - 1), [y, x]);
    await expect.poll(() => page.evaluate(() => glass.os.olharSobre?.parte)).toBe('cantoD');
    await toque();
    await expect.poll(() => page.evaluate(() => glass.os.movendo?.tamanho)).toBe(true);
    await page.evaluate(([y, x]) => window.olhar(y - 7, x - 5), [y, x]); // olha para fora do centro da janela
  };
  await pegarCanto();
  await expect.poll(largura).toBeGreaterThan(w0 * 1.1);
  await toque(); // fixa
  expect(await page.evaluate(() => glass.os.movendo)).toBeNull();
  const w1 = await largura();
  expect(w1).toBeGreaterThan(w0 * 1.1);
  await pegarCanto();
  await expect.poll(largura).toBeGreaterThan(w1 * 1.05);
  await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' })); // R2: cancela
  expect(await page.evaluate(() => glass.os.movendo)).toBeNull();
  expect(await largura()).toBeCloseTo(w1, 5); // o tamanho de antes
  expect(erros).toEqual([]);
});

test('mover janela sem pinça (permanência): selecionar a barra, mover e parar fixa; perda da mão e Cancelar devolvem', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => { glass.setClique('apontar'); glass.setMira({ confirmacao: 'permanencia' }); });
  await expect.poll(() => page.evaluate(() => glass.os.janelas.length)).toBe(2);
  await page.waitForTimeout(500);
  const barra = () => page.evaluate(() => glass.scene3d.projetar(glass.os.janelas[0].p.barraHit));
  const alvo = () => page.evaluate(() => ({ ...glass.os.janelas[0].alvo }));
  const movendo = () => page.evaluate(() => glass.os.movendo);

  // 1. aponta para a barra e espera: entra no modo mover (a janela segue o dedo); parar fixa
  const p0 = await barra(), antes = await alvo();
  await play(page, parado(p0, 36, 3));
  expect(await movendo()).toMatchObject({ app: antes && expect.any(String) });
  await expect(page.locator('#mover')).toBeVisible();
  const p1 = [p0[0] + 160, p0[1] - 60];
  await play(page, [...mover(p0, p1, 15), ...parado(p1, 40, 3)]);
  expect(await movendo()).toBeNull();
  const fixada = await alvo();
  expect(fixada.yaw).toBeLessThan(antes.yaw - 0.05); // foi para a direita
  await expect(page.locator('#toast')).toContainText('fixada');
  await expect(page.locator('#mover')).toBeHidden();

  // 2. de novo, mas a mão some no meio: a janela volta para onde estava
  await play(page, sumir(10));
  const q0 = await barra();
  await play(page, parado(q0, 36, 3));
  expect(await movendo()).not.toBeNull();
  await play(page, [...mover(q0, [q0[0] - 200, q0[1]], 12), ...sumir(12)]);
  expect(await movendo()).toBeNull();
  const depoisPerda = await alvo();
  expect(Math.abs(depoisPerda.yaw - fixada.yaw)).toBeLessThan(1e-6);
  await expect(page.locator('#toast')).toContainText('cancelado');

  // 3. de novo, e o dedo vai até o Cancelar da tela e espera: cancela (a janela não segue o dedo fora da cena)
  await play(page, sumir(10));
  const r0 = await barra();
  await play(page, parado(r0, 36, 3));
  expect(await movendo()).not.toBeNull();
  const cancelar = await centro(page.locator('#mover-cancelar'));
  await play(page, [...mover(r0, cancelar, 12), ...parado(cancelar, 40, 3)]);
  expect(await movendo()).toBeNull();
  expect(Math.abs((await alvo()).yaw - fixada.yaw)).toBeLessThan(1e-6);
  expect(erros).toEqual([]);
});

test('pinça: trava contra cliques repetidos e calibração pessoal medida (sem afrouxar o padrão)', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => { document.getElementById('p-lab').hidden = false; });
  const a = await centro(page.locator('[data-target]').first());
  const pinca = (p, r = 0.1) => [...parado(p, 6), ...parado(p, 4, 0, r), ...parado(p, 3)];

  // 1. pinça trêmula: abre e fecha de novo em ~200 ms no mesmo botão → um clique só; depois de 0,5 s, clica de novo
  await play(page, [...pinca(a), ...parado(a, 1, 0, 0.1), ...parado(a, 3)]);
  expect(await contagem(page, 0)).toBe('1');
  await play(page, [...parado(a, 15), ...pinca(a)]);
  expect(await contagem(page, 0)).toBe('2');

  // 2. pinça confortável de 0,38 não clica no ajuste padrão (0,30)
  await play(page, pinca(a, 0.38));
  expect(await contagem(page, 0)).toBe('2');
  expect(await page.evaluate(() => glass.engine.cfg.pressRatio)).toBe(0.3);

  // 3. calibração: mão aberta mexendo (1 s) e pinça confortável (1 s) → limiar pessoal, 0 falsos cliques
  const cal = page.evaluate(() => glass.calibrarPinca({ abertaS: 1, pincaS: 1 }));
  const longe = [a[0] - 300, a[1] + 200]; // longe dos botões durante a calibração
  await play(page, [...Array.from({ length: 50 }, (_, i) => [[longe[0] + 20 * Math.sin(i / 3), longe[1], 0.85 + 0.08 * Math.sin(i * 0.9)]]),
    ...Array.from({ length: 45 }, (_, i) => [[longe[0], longe[1], 0.38 + 0.02 * Math.sin(i)]])]);
  await esperar(page, 100); // a coleta termina em 3,2 s (0,6 + 1 + 0,6 + 1); os quadros, em 3,1 s
  const r = await cal;
  expect(r).toMatchObject({ ok: true, falsos: 0 });
  expect(r.pressRatio).toBeGreaterThan(0.4);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('glass.pinca'))).pressRatio).toBe(r.pressRatio);
  await play(page, [...sumir(10), ...pinca(a, 0.38)]);
  expect(await contagem(page, 0)).toBe('3'); // agora a pinça confortável clica

  // 4. pinça padrão de volta pelo menu
  await page.click('#menu-btn');
  await page.click('#menu [data-act="pincaPadrao"]');
  expect(await page.evaluate(() => glass.engine.cfg.pressRatio)).toBe(0.3);
  expect(erros).toEqual([]);
});

test('mover pela mira da cabeça (permanência): segue a cabeça e fixa ao parar', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => {
    glass.ligarSensores();
    glass.setMira({ ligada: true, confirmacao: 'permanencia' });
    window.__alpha = 0;
    setInterval(() => dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: window.__alpha + (Math.random() - 0.5) * 0.4, beta: 90, gamma: 0 })), 50);
  });
  await expect(page.locator('#c-dof')).toHaveText('3DoF');
  // põe a barra da primeira janela no centro da vista (onde está a mira)
  await page.evaluate(() => {
    const j = glass.os.janelas[0], h = j.alvo.w * j.aspecto;
    Object.assign(j.alvo, { yaw: glass.os.yawCabeca, pitch: Math.atan2(h / 2 + 0.028, j.alvo.dist) });
  });
  await ate(page, () => glass.os.movendo?.id, 'olhar');
  const y0 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  await page.evaluate(() => { window.__alpha = 15; }); // vira a cabeça 15° para a esquerda: a janela vai junto
  await ate(page, () => glass.os.movendo, null); // parou: fixou
  const y1 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  expect(y1 - y0).toBeGreaterThan(0.2);
  expect(erros).toEqual([]);
});

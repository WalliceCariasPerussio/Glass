// Usar o Glass sem pinça (o gesto que falhava no iPhone): apontar com o indicador e esperar o anel, mover janelas sem
// sustentar a pinça e, para quem prefere a pinça, trava contra cliques repetidos e calibração medida.
// Mãos sintéticas no mesmo caminho do MediaPipe (glass.processHands), a ~30 Hz em tempo real.
import { test, expect } from '@playwright/test';

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'lógica igual em todos os projetos: roda no desktop');

async function abrir(page) {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await page.route(/\/(mediapipe|models)\//, (r) => r.abort()); // as mãos vêm do teste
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
    // ritmo real de ~30 Hz (o vigia da câmera não age no meio), mas relógio de 33 ms exatos por quadro: com a máquina
    // carregada o setTimeout estica e o tempo da permanência não pode depender disso
    window.play = async (quadros) => {
      let t = Math.max(window.__t ?? 0, performance.now());
      for (const maos of quadros) {
        const hs = maos.map(mao);
        glass.processHands({ landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w), handedness: hs.map(() => [{ categoryName: 'Right', score: 0.95 }]) }, (window.__t = t += 33));
        await new Promise((ok) => setTimeout(ok, 33));
      }
    };
  });
  return erros;
}
const play = (page, q) => page.evaluate((x) => window.play(x), q);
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
  await page.waitForTimeout(300);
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
  // (uma chamada só: entre chamadas a página pode ficar >300 ms sem quadros, e aí a mão conta como perdida)
  await play(page, parado(a, 85, 4));
  expect(await contagem(page, 0)).toBe('1');

  // 2. mão some no meio da contagem: cancela; ao voltar o tempo recomeça do zero
  await play(page, [...mover(a, b, 8), ...parado(b, 15), ...sumir(10), ...parado(b, 18)]);
  expect(await contagem(page, 1)).toBe('0');
  await play(page, parado(b, 30)); // ~1 s: aciona com ou sem a pausa entre as chamadas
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
  await page.waitForTimeout(500);
  const p0 = await page.evaluate(() => glass.scene3d.projetar(glass.os.janelas[0].p.barraHit)), y0 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  const segurar = (p) => page.evaluate(([x, y]) => {
    clearInterval(window.__mao);
    const nx = x / innerWidth, ny = y / innerHeight, lm = Array.from({ length: 21 }, () => ({ x: nx, y: ny, z: 0 })); lm[0] = { x: nx, y: ny + 0.1, z: 0 };
    const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })); w[5] = { x: 0, y: -0.09, z: 0 }; w[8] = { x: 0.08, y: 0, z: 0 };
    window.__mao = setInterval(() => glass.processHands({ landmarks: [lm], worldLandmarks: [w], handedness: [[{ categoryName: 'Right', score: 0.95 }]] }, performance.now()), 33);
  }, p);
  await segurar(p0);
  await page.waitForTimeout(400);
  await page.keyboard.press('Space'); // seleciona a barra: modo mover
  await expect.poll(() => page.evaluate(() => glass.os.movendo?.app)).toBeTruthy();
  for (let i = 1; i <= 10; i++) { await segurar([p0[0] + 16 * i, p0[1]]); await page.waitForTimeout(40); }
  await page.waitForTimeout(2500); // parado: no padrão (tecla/botão) não fixa sozinho
  expect(await page.evaluate(() => glass.os.movendo)).not.toBeNull();
  await page.keyboard.press('Enter'); // fixa
  expect(await page.evaluate(() => glass.os.movendo)).toBeNull();
  expect(await page.evaluate(() => glass.os.janelas[0].alvo.yaw)).toBeLessThan(y0 - 0.05);
  await page.evaluate(() => clearInterval(window.__mao));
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
  await expect.poll(() => page.evaluate(() => glass.os.movendo?.id), { timeout: 5_000 }).toBe('olhar');
  const y0 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  await page.evaluate(() => { window.__alpha = 15; }); // vira a cabeça 15° para a esquerda: a janela vai junto
  await expect.poll(() => page.evaluate(() => glass.os.movendo), { timeout: 5_000 }).toBeNull(); // parou: fixou
  const y1 = await page.evaluate(() => glass.os.janelas[0].alvo.yaw);
  expect(y1 - y0).toBeGreaterThan(0.2);
  expect(erros).toEqual([]);
});

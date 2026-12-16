import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const img = (f) => `data:image/jpeg;base64,${readFileSync(new URL(`./fixtures/${f}`, import.meta.url)).toString('base64')}`;

// Câmera falsa: getUserMedia devolve um canvas com uma foto real de mãos (mesmo caminho da câmera real).
async function fakeCamera(page, file) {
  await page.addInitScript((src) => {
    // WebKit do Playwright no Windows não tem API de câmera; o Safari do iPhone tem.
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} });
    navigator.mediaDevices.getUserMedia = async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const ctx = c.getContext('2d');
      const im = new Image();
      im.src = src;
      await im.decode();
      const draw = () => {
        const s = Math.min(1280 / im.width, 720 / im.height);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1280, 720);
        ctx.drawImage(im, (1280 - im.width * s) / 2, (720 - im.height * s) / 2, im.width * s, im.height * s);
      };
      draw();
      setInterval(draw, 33);
      return c.captureStream(30);
    };
  }, img(file));
}

function trackErrors(page) {
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  // o wasm do MediaPipe escreve logs "INFO: ..." no stderr, que vira console.error
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('INFO:')) errs.push(m.text()); });
  return errs;
}

// Gestos sintéticos injetados no pipeline real (glass.processHands): mão → motor de gestos → PointerEvents → UI.
async function setupHands(page) {
  await page.goto('/');
  await page.evaluate(() => {
    document.querySelector('#start').hidden = true;
    ['p-lab', 'p-clock'].forEach((id) => { document.getElementById(id).hidden = false; });
    let t = 1000;
    const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
    const hand = ([sx, sy, pinch]) => {
      const nx = sx / innerWidth, ny = sy / innerHeight;
      const lm = Array.from({ length: 21 }, () => P(nx, ny));
      lm[0] = P(nx, ny + 0.1);
      const w = Array.from({ length: 21 }, () => P());
      w[5] = P(0, -0.09); w[8] = P(pinch ? 0.01 : 0.08, 0);
      return { lm, w };
    };
    window.play = (frames) => frames.forEach((hands) => {
      const hs = hands.map(hand);
      glass.processHands({
        landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w),
        handedness: hs.map(() => [{ categoryName: 'Right', score: 0.95 }]),
      }, (t += 33));
    });
  });
}
const hold = (hands, n) => Array(n).fill(hands);
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const click = ([x, y]) => [...hold([[x, y, false]], 8), ...hold([[x, y, true]], 3), ...hold([[x, y, false]], 3), ...hold([], 8)];
const drag = (a, b) => [
  ...hold([[...a, false]], 8), ...hold([[...a, true]], 3),
  ...Array.from({ length: 15 }, (_, i) => [[...lerp(a, b, (i + 1) / 15), true]]),
  ...hold([[...b, true]], 10), ...hold([[...b, false]], 3), ...hold([], 8),
];
// mão 1 fixa em a; mão 2 vai de b até c (afastando) — redimensionar com duas mãos
const twoHand = (a, b, c) => [
  ...hold([[...a, false], [...b, false]], 8), ...hold([[...a, true], [...b, true]], 3),
  ...Array.from({ length: 15 }, (_, i) => [[...a, true], [...lerp(b, c, (i + 1) / 15), true]]),
  ...hold([[...a, true], [...c, true]], 10), ...hold([[...a, false], [...c, false]], 3), ...hold([], 8),
];
const center = async (loc) => { const r = await loc.boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };

// @chromium: o WebKit do Playwright no Windows não tem MediaStream/captureStream
test('detecta as duas mãos com o MediaPipe real e desenha o esqueleto', { tag: '@chromium' }, async ({ page, browserName }, info) => {
  const errs = trackErrors(page);
  await fakeCamera(page, 'right_hands.jpg');
  await page.goto('/');
  await expect(page.locator('#start-status')).toContainText('Pronto', { timeout: 45_000 });
  await page.click('#start-btn');
  await expect(page.locator('#start')).toBeHidden();
  await page.waitForFunction(() => glass.engine.slots.filter((s) => s.visible).length === 2, null, { timeout: 30_000 });
  expect(await page.evaluate(() => glass.engine.slots.map((s) => s.landmarks.length))).toEqual([21, 21]);
  const painted = await page.evaluate(() => {
    const c = document.querySelector('#overlay');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) n += d[i] > 0;
    return n;
  });
  expect(painted).toBeGreaterThan(500);
  // sob carga a inferência demora: espera o rastreamento rodar em vez de um tempo fixo
  await expect.poll(() => page.evaluate(() => glass.perf.trk), { timeout: 15_000 }).toBeGreaterThan(0);
  console.log(`[${info.project.name}] backend=${await page.evaluate(() => glass.state.delegate)} status:`,
    await page.locator('#status').innerText());
  await page.screenshot({ path: info.outputPath('deteccao.png') });
  expect(errs).toEqual([]);
});

// Roda em todos os motores, inclusive WebKit (sem câmera no Windows): MediaPipe direto sobre a foto.
test('MediaPipe carrega e encontra 21 pontos nas duas mãos da foto', async ({ page }, info) => {
  const errs = trackErrors(page);
  await fakeCamera(page, 'right_hands.jpg'); // garante navigator.mediaDevices para o app carregar o modelo
  await page.goto('/');
  await expect(page.locator('#start-status')).toContainText('Pronto', { timeout: 60_000 });
  const r = await page.evaluate(async (src) => {
    const im = new Image(); im.src = src; await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height });
    c.getContext('2d').drawImage(im, 0, 0);
    const t0 = performance.now();
    const res = glass.landmarker.detectForVideo(c, t0 + 1);
    return { delegate: glass.state.delegate, ms: performance.now() - t0, n: res.landmarks.length, pts: res.landmarks.map((l) => l.length), world: res.worldLandmarks.length };
  }, img('right_hands.jpg'));
  console.log(`[${info.project.name}] ${JSON.stringify(r)}`);
  expect(r.n).toBe(2);
  expect(r.pts).toEqual([21, 21]);
  expect(r.world).toBe(2);
  expect(errs).toEqual([]);
});

test('VR Box: indicadores arrastam e ampliam sem recentralizar ou deixar pinças presas', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await setupHands(page);
  await page.evaluate(() => {
    const { os, actions } = glass;
    glass.setPerfil('vr-direto');
    actions.miraMaos();
    actions.stereo();
    [...os.janelas].forEach(os.fechar);
    os.abrir('notas', { yaw: 0, pitch: 0, w: 0.5, dist: 1 });
  });
  await page.waitForFunction(() => glass.os.janelas[0].grupo.visible && glass.os.info.headset);
  const barra = await page.evaluate(() => {
    const j = glass.os.janelas[0], p = j.p.barraHit;
    const v = p.getWorldPosition(p.position.clone());
    const f = innerHeight / (2 * Math.tan(Math.PI / 6));
    return [innerWidth / 2 - f * v.x / v.z, innerHeight / 2 + f * v.y / v.z];
  });
  const play = (frames) => page.evaluate((f) => window.play(f), frames);
  await play(drag(barra, [barra[0] + 22, barra[1]]));
  const estado = () => page.evaluate(() => glass.os.estado()[0]);
  const antes = await estado();
  expect(Math.abs(antes.yaw)).toBeGreaterThan(1);
  await play([...hold([[410, 195, false], [466, 195, false]], 10),
    ...hold([[410, 195, true], [466, 195, true]], 36),
    ...hold([[410, 195, true], [505, 195, true]], 15)]);
  const depois = await estado();
  expect(depois.w).toBeGreaterThan(antes.w * 1.3);
  expect(depois.yaw).toBe(antes.yaw);
  await play(hold([], 12));
  expect(await page.evaluate(() => glass.engine.slots.some(s => glass.os.capturado(s.id)))).toBe(false);
});

test('pinça clica, arrasta e solta, e duas mãos redimensionam janela e cubo', async ({ page }, info) => {
  const errs = trackErrors(page);
  await setupHands(page);
  const play = (frames) => page.evaluate((f) => window.play(f), frames);

  // clique em alvo
  await play(click(await center(page.locator('[data-target]').first())));
  await expect(page.locator('[data-target]').first().locator('small')).toHaveText('1');

  // arrastar e soltar
  await play(drag(await center(page.locator('#token')), await center(page.locator('#dropzone'))));
  await expect(page.locator('#dropzone')).toContainText('Recebido ✓ 1');

  // menu pelo gesto
  await play(click(await center(page.locator('#menu-btn'))));
  await expect(page.locator('#menu')).toBeVisible();
  await play(click(await center(page.locator('#menu [data-act="skeleton"]'))));
  await expect(page.locator('#menu [data-act="skeleton"]')).toHaveAttribute('aria-pressed', 'false');
  await play(click(await center(page.locator('#menu-btn'))));
  await expect(page.locator('#menu')).toBeHidden();

  // mover janela pela barra de título
  const bar = page.locator('#p-clock .panel-bar span');
  const [bx, by] = await center(bar);
  await play(drag([bx, by], [bx + 60, by + 40]));
  expect(await page.locator('#p-clock').getAttribute('style')).toContain('translate(');

  // redimensionar janela com duas mãos
  const clock = page.locator('#p-clock');
  const before = (await clock.boundingBox()).width;
  const [cx, cy] = await center(clock);
  await play(twoHand(await center(bar), [cx, cy + 20], [cx + 120, cy + 60]));
  expect((await clock.boundingBox()).width).toBeGreaterThan(before * 1.15);

  // cubo 3D: mão 1 no cubo, mão 2 afasta → escala aumenta
  await page.evaluate(() => { glass.scene3d.setVisible(true); glass.scene3d.setSpin(false); document.querySelectorAll('.panel').forEach((p) => { p.hidden = true; }); });
  const vw = page.viewportSize();
  const cubeY = vw.width < vw.height ? 0.03 : -0.04; // mesma posição inicial de scene.js
  const cube = [vw.width / 2, vw.height / 2 - (cubeY / (0.6 * Math.tan(Math.PI / 6))) * (vw.height / 2)];
  await play(twoHand(cube, [cube[0] + 40, cube[1]], [cube[0] + 160, cube[1]]));
  expect(await page.evaluate(() => glass.scene3d.scale)).toBeGreaterThan(1.5);

  await page.screenshot({ path: info.outputPath('gestos.png') });
  expect(errs).toEqual([]);
});

test('modo estéreo experimental liga e desliga', async ({ page }, info) => {
  await page.goto('/');
  await page.evaluate(() => { document.querySelector('#start').hidden = true; });
  await page.click('#dock [data-act="stereo"]');
  await expect(page.locator('body')).toHaveClass(/stereo/);
  await page.screenshot({ path: info.outputPath('estereo.png') });
  await page.click('#stereo-bar [data-ipd="1"]');
  await expect(page.locator('#ipd')).toHaveText('65 mm');
  await page.click('#stereo-bar [data-act="stereo"]');
  await expect(page.locator('body')).not.toHaveClass(/stereo/);
  await page.reload(); // o ajuste de onde as imagens se juntam fica salvo no aparelho
  await expect(page.locator('#ipd')).toHaveText('65 mm');
});

test('Glass OS sem PC: início, duas janelas, mover, redimensionar, cinema, à frente, centralizar e reabrir', async ({ page }, info) => {
  const errs = trackErrors(page);
  await page.goto('/');
  // o sistema não depende da câmera: toque/mouse são o ponteiro alternativo (sensores ligados como no "Começar")
  await page.evaluate(() => { document.querySelector('#start').hidden = true; glass.ligarSensores(); });
  const { width: W, height: H } = page.viewportSize();
  const estado = () => page.evaluate(() => glass.os.estado());
  const assentar = () => page.waitForTimeout(500); // animação suave das janelas
  // px na tela de uma parte de uma janela (local: coordenadas da peça)
  const ponto = (app, parte, local) => page.evaluate(([a, p, l]) => {
    const j = glass.os.janelas.find((x) => x.appId === a);
    return glass.scene3d.projetar(j.p[p], l);
  }, [app, parte, local]);
  // dock único da tela: no celular em pé os apps ficam no painel do botão Apps
  const pelaDock = async (id) => {
    if (await page.locator('#apps-btn').isVisible()) await page.click('#apps-btn');
    await page.click(`#dock [data-app="${id}"]`);
  };
  const botao = (app, rotulo) => page.evaluate(([a, r]) => {
    const j = glass.os.janelas.find((x) => x.appId === a), b = j.ui.botoes.find((x) => x.rotulo === r);
    const { width: W, height: H } = j.canvas;
    return glass.scene3d.projetar(j.p.conteudo, [(b.x + b.w / 2) / W - 0.5, 0.5 - (b.y + b.h / 2) / H, 0]);
  }, [app, rotulo]);
  const arrastar = async ([x, y], dx, dy) => {
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
    await page.mouse.up();
  };

  // 1. início sem PC: Relógio e Sistema lado a lado, centro 5° abaixo dos olhos; sem sensores ele diz 0DoF
  await expect.poll(() => estado().then((e) => e.map((j) => j.app))).toEqual(['relogio', 'sistema']);
  const [rel, sis] = await estado();
  expect(rel.pitch).toBe(-5);
  expect(sis.yaw).toBeLessThan(rel.yaw - 15); // à direita, sem sobrepor
  await expect(page.locator('#c-dof')).toHaveText('0DoF');
  await assentar();
  expect(await page.evaluate(() => glass.os.dock.visible)).toBe(false); // fora do headset o dock é só o da tela

  // 2. abrir outro app pelo dock e usar o conteúdo por toque/clique
  await pelaDock('calc');
  await expect.poll(() => estado().then((e) => e.length)).toBe(3);
  await assentar();
  for (const t of ['7', '+', '8', '=']) await page.mouse.click(...await botao('calc', t));
  expect(await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'calc').est.tela)).toBe('15');

  // 3. destaque de alvo: ponteiro sobre a barra acende a barra e a moldura
  const barra = await ponto('calc', 'barraHit', [0, 0, 0]);
  await page.mouse.move(...barra);
  await expect.poll(() => page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'calc').p.barra.material.opacity)).toBeGreaterThan(0.9);

  // 4. mover pela barra (sem clicar no conteúdo) e redimensionar pelo canto
  const antes = (await estado()).find((j) => j.app === 'calc');
  await arrastar(barra, W * 0.12, -H * 0.07);
  await assentar();
  const movida = (await estado()).find((j) => j.app === 'calc');
  expect(movida.yaw).toBeLessThan(antes.yaw - 2);
  expect(movida.pitch).toBeGreaterThan(antes.pitch + 1);
  expect(await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'calc').est.tela)).toBe('15');
  await arrastar(await ponto('calc', 'cantoDHit', [0.25, -0.25, 0]), W * 0.08, W * 0.08);
  await assentar();
  const maior = (await estado()).find((j) => j.app === 'calc');
  expect(maior.w).toBeGreaterThan(movida.w * 1.15);

  // 5. modo cinema: só ela, grande e à frente; sair volta exatamente ao layout anterior
  const layout = await estado();
  await page.mouse.click(...await ponto('calc', 'cinemaHit', [0, 0, 0]));
  await expect.poll(() => page.evaluate(() => glass.os.cinema)).toBe(true);
  await assentar();
  const cine = await estado();
  expect(cine.filter((j) => j.visivel).map((j) => j.app)).toEqual(['calc']);
  expect(cine.find((j) => j.app === 'calc').w).toBeGreaterThan(maior.w);
  await page.mouse.click(...await ponto('calc', 'cinemaHit', [0, 0, 0]));
  await expect.poll(() => page.evaluate(() => glass.os.cinema)).toBe(false);
  expect(await estado()).toEqual(layout);

  // 6. cabeça gira 90° (3DoF): "À frente" traz tudo para onde olho, mantendo as posições relativas
  // evento genérico com os campos da orientação (o WebKit do Playwright no Windows não cria DeviceOrientationEvent)
  const sensor = (alpha) => page.evaluate((a) => dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: a, beta: 90, gamma: 0 })), alpha);
  await sensor(0); await sensor(90);
  await expect(page.locator('#c-dof')).toHaveText('3DoF');
  const yawCabeca = () => page.evaluate(() => (glass.os.yawCabeca * 180) / Math.PI);
  await expect.poll(async () => Math.abs(await yawCabeca())).toBeGreaterThan(60); // atualiza no próximo quadro
  const cabeca = await yawCabeca();
  await page.click('#menu-btn'); // controles secundários sob demanda
  await page.click('#menu [data-act="frente"]');
  await expect(page.locator('#menu')).toBeHidden();
  await assentar();
  const frente = await estado();
  const media = (e) => (Math.atan2(...e.reduce(([s, c], j) => [s + Math.sin((j.yaw * Math.PI) / 180), c + Math.cos((j.yaw * Math.PI) / 180)], [0, 0])) * 180) / Math.PI;
  expect(Math.abs(media(frente) - cabeca)).toBeLessThan(2);
  expect(Math.abs((frente[0].yaw - frente[2].yaw) - (layout[0].yaw - layout[2].yaw))).toBeLessThan(0.2);

  // 7. centralizar: a direção de agora vira a frente e o layout vem junto
  await page.evaluate(() => glass.actions.reset());
  await sensor(90);
  await expect.poll(async () => Math.abs(await yawCabeca())).toBeLessThan(1);
  await assentar();
  expect(Math.abs(media(await estado()))).toBeLessThan(2);

  // 8. mundo pelo app Mundos e reabrir: layout e mundo voltam iguais
  await pelaDock('mundos');
  await expect.poll(() => estado().then((e) => e.some((j) => j.app === 'mundos'))).toBe(true);
  await assentar();
  const celula = await page.evaluate(() => {
    const j = glass.os.janelas.find((x) => x.appId === 'mundos'), b = j.ui.botoes[1], { width: W, height: H } = j.canvas;
    return glass.scene3d.projetar(j.p.conteudo, [(b.x + b.w / 2) / W - 0.5, 0.5 - (b.y + b.h / 2) / H, 0]);
  });
  await page.mouse.click(...celula);
  await page.waitForFunction(() => glass.scene3d.mundo.visible, null, { timeout: 15_000 });
  await assentar();
  await page.screenshot({ path: info.outputPath('glass-os.png') });
  const final = await estado();
  await page.evaluate(() => glass.os.salvarAgora());
  await page.reload();
  await expect.poll(() => estado(), { timeout: 10_000 }).toEqual(final);
  await page.waitForFunction(() => glass.scene3d.mundo.visible && glass.state.mundo === 'rogland_clear_night', null, { timeout: 15_000 });
  expect(errs.filter((e) => !/getUserMedia|câmera/i.test(e))).toEqual([]);
});

test('layout cabe na tela sem rolagem horizontal', async ({ page }, info) => {
  await page.goto('/');
  await page.screenshot({ path: info.outputPath('inicio.png') });
  await page.evaluate(() => { document.querySelector('#start').hidden = true; });
  const overflow = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('.panel:not([hidden]), #topbar, #dock, #menu:not([hidden])')) {
      const r = el.getBoundingClientRect();
      if (r.left < 0 || r.right > innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1) bad.push(el.id);
    }
    return bad;
  });
  expect(overflow).toEqual([]);
  await page.screenshot({ path: info.outputPath('hud.png') });
});

// @desktop: a sinalização tem um canal só (1 celular -> 1 PC): em paralelo, os projetos cruzariam as conexões
test('espelho: o PC recebe a câmera e as mãos transmitidas pelo celular', { tag: '@desktop' }, async ({ page, context }, info) => {
  const errs = trackErrors(page);
  await fakeCamera(page, 'right_hands.jpg');
  await page.goto('/');
  await expect(page.locator('#start-status')).toContainText('Pronto', { timeout: 45_000 });
  await page.click('#start-btn');
  await page.click('#menu-btn');
  await page.click('#menu [data-act="cast"]');
  await expect(page.locator('#menu [data-act="cast"]')).toHaveAttribute('aria-pressed', 'true');

  const pcPage = await context.newPage();
  const pcErrs = trackErrors(pcPage);
  await pcPage.goto('/espelho.html');
  await expect(pcPage.locator('#conn')).toHaveText('conectado', { timeout: 30_000 });
  await pcPage.waitForFunction(() => document.querySelector('#v').videoWidth > 0, null, { timeout: 30_000 });
  await expect(pcPage.locator('#metrics')).toContainText('Rastreamento', { timeout: 10_000 });
  // esqueleto das duas mãos desenhado sobre o vídeo recebido
  await pcPage.waitForFunction(() => {
    const c = document.querySelector('#c');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) n += d[i] > 0;
    return n > 2000;
  }, null, { timeout: 15_000 });
  expect(await pcPage.locator('#metrics dd').nth(6).innerText()).toBe('2'); // Mãos
  await pcPage.screenshot({ path: info.outputPath('espelho.png') });

  // desligar no celular encerra a transmissão
  await page.click('#menu [data-act="cast"]');
  await expect(pcPage.locator('#conn')).not.toHaveText('conectado', { timeout: 15_000 });
  expect([...errs, ...pcErrs]).toEqual([]);
});

// @desktop: estado do servidor é único (1 PC -> 1 celular): roda num projeto só
test('PC: o QR dá permissão geral; mouse e tela ligam e desligam só pelo celular', { tag: '@desktop' }, async ({ page, context }, info) => {
  const pcErrs = [];
  // página do PC com getDisplayMedia falso: canvas com "texto" mudando, mesmo caminho da captura real (sem clique)
  const abrirPC = async () => {
    const p = await context.newPage();
    p.on('pageerror', (e) => pcErrs.push(e.message));
    await p.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
        const ctx = c.getContext('2d');
        const draw = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1280, 720); ctx.fillStyle = '#000'; ctx.font = '40px sans-serif'; ctx.fillText(`Tela do PC ${Date.now()}`, 40, 360); };
        draw(); setInterval(draw, 33);
        return c.captureStream(30);
      };
    });
    await p.goto('/pc.html');
    return p;
  };
  let pc = await abrirPC();
  await expect(pc.locator('#code')).toHaveText(/^[A-Z2-9]{8}$/, { timeout: 10_000 });
  await expect(pc.locator('#qr svg')).toBeVisible();
  const codigo = await pc.locator('#code').textContent(); // fica no bloco recolhido 'Não consegue escanear?'
  expect(await pc.locator('#url').textContent()).toContain(`/?p=${codigo}`);

  // 1. celular abre pelo QR: fica pareado (sem digitar nada) e o PC vê que conectou
  const errs = trackErrors(page);
  await fakeCamera(page, 'right_hands.jpg');
  await page.goto(`/?p=${codigo}`);
  await expect(page.locator('#start-pc')).toHaveText('✓ Conectado ao PC', { timeout: 10_000 });
  await expect(pc.locator('#cel')).toContainText('● Celular conectado', { timeout: 5_000 });
  await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 45_000 });
  await page.click('#start-btn');
  await expect(page.locator('#status-line')).toBeHidden(); // nada pedido ainda: tela limpa

  // 2. mouse: o celular liga e desliga sozinho; o PC só avisa
  await page.click('#dock [data-act="controle"]');
  await expect(page.locator('#status-line')).toContainText('Controlando o PC', { timeout: 5_000 });
  await expect(page.locator('body')).toHaveClass(/controlling/);
  await expect.poll(async () => (await (await pc.request.get('/controle/estado')).json()).comandos, { timeout: 30_000 }).toBeGreaterThan(5);
  await expect(pc.locator('#mouse-info')).toContainText('controlando o mouse', { timeout: 5_000 });
  await page.click('#dock [data-act="controle"]');
  await expect(page.locator('body')).not.toHaveClass(/controlling/);
  await expect(pc.locator('#mouse-info')).toBeEmpty({ timeout: 10_000 });

  // 3. tela: o celular pede e o PC compartilha sozinho; a janela mostra "Aguardando o PC…" até chegar imagem
  expect((await (await pc.request.get(`/pc/janelas?p=${codigo}`)).json())).toBeNull(); // lista de janelas: só no Glass para Windows
  await page.click('#dock [data-act="tela"]');
  await expect(pc.locator('#conn')).toHaveText('🖥 O celular está vendo esta tela', { timeout: 20_000 });
  await page.waitForFunction(() => glass.scene3d.screen.visible, null, { timeout: 20_000 });
  await expect(page.locator('#status-line')).toBeHidden();
  const painel = await page.evaluate(() => {
    const s = glass.scene3d.screen, v = document.querySelector('.video-pc');
    return { ratio: s.scale.y / s.scale.x, w: v.videoWidth, h: v.videoHeight };
  });
  expect(painel.ratio).toBeCloseTo(painel.h / painel.w, 2);
  await page.screenshot({ path: info.outputPath('celular-tela-do-pc.png') });
  await pc.screenshot({ path: info.outputPath('pagina-pc.png') });

  // perda de conexão: o PC fecha (reinício, Wi-Fi) → a janela volta a "Aguardando o PC…"; o PC volta → o vídeo volta sozinho
  await pc.close();
  await page.waitForFunction(() => !glass.scene3d.screen.visible && glass.os.janelas.some((j) => j.fonte === 'tela'), null, { timeout: 15_000 });
  pc = await abrirPC();
  await page.waitForFunction(() => glass.scene3d.screen.visible, null, { timeout: 30_000 });

  await page.click('#dock [data-act="tela"]'); // celular desliga: painel some e o PC para de capturar sozinho
  expect(await page.evaluate(() => glass.scene3d.screen.visible)).toBe(false);
  await expect(pc).not.toHaveTitle(/TELA/, { timeout: 15_000 });

  // 4. "Desconectar o celular" no PC: o código antigo perde a permissão e o celular diz como reconectar
  await pc.click('#novo');
  await expect(page.locator('#toast')).toContainText('Escaneie de novo o QR', { timeout: 10_000 });
  expect([...errs, ...pcErrs].filter((e) => !/403/.test(e))).toEqual([]);
});

// @desktop: canal único de render: roda num projeto só
test('headset pela placa de vídeo do PC: celular recebe o quadro pronto e volta a desenhar sozinho sem o PC', { tag: '@desktop' }, async ({ page, context }, info) => {
  const render = await context.newPage(); // papel da janela oculta do Glass para Windows
  const renderErrs = trackErrors(render);
  await render.goto('/render.html');
  await expect.poll(async () => (await (await render.request.get('/pc/estado')).json()).render, { timeout: 15_000 }).toBe(true);
  const { codigo } = await (await render.request.get('/pc/estado')).json();

  const errs = trackErrors(page);
  await fakeCamera(page, 'right_hands.jpg');
  await page.goto(`/?p=${codigo}`);
  await expect(page.locator('#start-pc')).toHaveText('✓ Conectado ao PC', { timeout: 10_000 });
  await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 45_000 });
  await page.click('#start-btn');
  await page.evaluate(() => { glass.state.gpuPC = true; }); // experimental: desligado por padrão (o Glass OS desenha no celular)
  await page.click('#dock [data-act="stereo"]');

  // o PC passa a desenhar: quadros chegam e cobrem a cena; o PC recebe o estado do celular
  await expect(page.locator('#remoto')).toHaveClass(/vivo/, { timeout: 20_000 });
  await expect(page.locator('#modo-render')).toHaveText('⚡ placa de vídeo do PC');
  const e = await render.evaluate(() => window.glassRender.ultimoEstado);
  expect(e).toMatchObject({ stereo: true, view: { w: 1280, h: 800 } });
  expect(await render.evaluate(() => window.glassRender.quadros)).toBeGreaterThan(10);
  const v = await page.evaluate(() => [document.querySelector('#remoto').videoWidth, document.querySelector('#remoto').videoHeight]);
  expect(v).toEqual([1280, 800]); // quadro na resolução da tela do celular (dpr 1 neste teste)

  // cabeça gira (sensores do celular): a pose chega ao PC
  await page.evaluate(() => {
    for (const alpha of [0, 30]) dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha, beta: 90, gamma: 0 }));
  });
  await expect.poll(() => render.evaluate(() => Math.abs(window.glassRender.ultimoEstado.cabeca[1])), { timeout: 5_000 }).toBeGreaterThan(0.2);
  // o número carimbado pelo PC sobrevive ao H.264: o celular sabe com que pose cada quadro foi desenhado
  await expect.poll(() => page.evaluate(() => window.glassRemoto.seqLido), { timeout: 5_000 }).not.toBeNull();
  // giro rápido de 30°: antes do quadro novo chegar, a reprojeção já gira a imagem para a pose de agora.
  // Maior correção em cada quadro por 1,5 s: sob carga o quadro novo pode chegar já no 2º quadro, ou o vídeo parar um pouco.
  const graus = await page.evaluate(() => new Promise((ok) => {
    window.glassRemoto.grausCorrigidos = 0; // só vale o que for calculado depois do giro
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 60, beta: 90, gamma: 0 }));
    const fim = performance.now() + 1500;
    let max = 0;
    const f = () => { max = Math.max(max, window.glassRemoto.grausCorrigidos); max > 10 || performance.now() > fim ? ok(max) : requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }));
  expect(graus).toBeGreaterThan(10);
  await page.screenshot({ path: info.outputPath('headset-pela-gpu.png') });
  // Acompanhar na tela do PC: a pose em que o celular a desenha (lugar na vista e escala) vai junto com o estado
  await page.evaluate(() => { const j = glass.os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' }); glass.os.alternarSeguir(j); });
  await expect.poll(() => render.evaluate(() => window.glassRender.ultimoEstado.tela?.pose?.s ?? 0), { timeout: 5_000 }).toBeGreaterThan(0.1);
  expect(await render.evaluate(() => window.glassRender.ultimoEstado.tela.v)).toBe(true);

  // PC some: o celular volta a desenhar sozinho em menos de 1 s
  await render.close();
  await expect(page.locator('#remoto')).not.toHaveClass(/vivo/, { timeout: 3_000 });
  await expect(page.locator('#modo-render')).toHaveText('desenho no celular');
  expect([...errs, ...renderErrs]).toEqual([]);
});

// @desktop: lógica igual em todos os projetos
test('headset: pinça com as duas mãos por 1 s recentraliza a cabeça', { tag: '@desktop' }, async ({ page }, info) => {
  await setupHands(page);
  await page.click('#dock [data-act="stereo"]');
  const giro = () => page.evaluate(() => Math.abs(glass.scene3d.getEstado().cabeca[1])); // componente de rumo (yaw)
  const sensor = (alpha) => page.evaluate((a) => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })), alpha);
  await sensor(0);
  await sensor(40);
  expect(await giro()).toBeGreaterThan(0.25); // ~40° para o lado
  // mãos abertas e depois ~1,2 s de pinça dupla (pinça só vale depois de ver a mão aberta)
  await page.evaluate(() => window.play([...Array(6).fill([[300, 400, false], [900, 400, false]]), ...Array(36).fill([[300, 400, true], [900, 400, true]])]));
  await sensor(40);
  expect(await giro()).toBeLessThan(0.05); // a direção de agora virou a "frente"
});

test('headset: "Voltar" (botão B do controle do VR Box) centraliza e não sai do Glass', { tag: '@desktop' }, async ({ page }) => {
  await setupHands(page);
  const url = page.url();
  await page.click('#dock [data-act="stereo"]');
  const giro = () => page.evaluate(() => Math.abs(glass.scene3d.getEstado().cabeca[1]));
  const sensor = (alpha) => page.evaluate((a) => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })), alpha);
  await sensor(0);
  await sensor(40);
  expect(await giro()).toBeGreaterThan(0.25);
  await page.keyboard.press('Escape'); // pedido de fechar: o mesmo caminho do Voltar do Android
  await expect.poll(async () => { await sensor(40); return giro(); }).toBeLessThan(0.05);
  for (const alpha of [80, 120]) { // Voltar seguido, sem tocar na tela: continua centralizando, sem sair
    await sensor(alpha);
    expect(await giro()).toBeGreaterThan(0.25);
    await page.keyboard.press('Escape');
    await expect.poll(async () => { await sensor(alpha); return giro(); }).toBeLessThan(0.05);
  }
  await expect(page.locator('body')).toHaveClass(/stereo/);
  expect(page.url()).toBe(url);
});

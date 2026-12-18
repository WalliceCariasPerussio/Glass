// Menu de apps pela palma no headset (VR Box): mãos sintéticas com os 21 pontos no pipeline real (glass.processHands),
// cabeça posta pela orientação da cena. Roda em todos os projetos, inclusive WebKit.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { palmaParaCamera, dedosAbertos, PALMA as CFG } from '../src/palma.js';

// Modelo real sobre fotos: o rótulo da mão e o lado da palma têm de bater com o que o gesto assume (senão a mão
// direita apontando, de dorso para o rosto, abriria o menu). right_hands.jpg: duas direitas de dorso;
// pointing_up.jpg: direita de palma (punho com o indicador). Espelhadas, viram esquerdas com o mesmo lado.
test('modelo real: mão esquerda/direita e palma/dorso nas fotos (e espelhadas)', async ({ page }) => {
  const img = (f) => `data:image/jpeg;base64,${readFileSync(new URL(`./fixtures/${f}`, import.meta.url)).toString('base64')}`;
  await page.addInitScript(() => {
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} });
    navigator.mediaDevices.getUserMedia = async () => Object.assign(document.createElement('canvas'), { width: 64, height: 64 }).captureStream(1);
  });
  await page.goto('/');
  await expect(page.locator('#start-status')).toContainText('Pronto', { timeout: 60_000 });
  const detectar = (src, espelhar) => page.evaluate(async ([s, e]) => {
    const im = new Image(); im.src = s; await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), x = c.getContext('2d');
    if (e) { x.translate(im.width, 0); x.scale(-1, 1); }
    x.drawImage(im, 0, 0);
    let r;
    // modo vídeo: o modelo segue a mão do quadro anterior; alguns quadros da mesma foto para ele achar a nova
    for (let i = 0; i < 4; i++) r = glass.landmarker.detectForVideo(c, performance.now() + 1);
    return r.worldLandmarks.map((w, i) => ({ w, rotulo: r.handedness[i][0].categoryName === 'Left' ? 'Esq' : 'Dir' }));
  }, [src, espelhar]);
  const casos = [['right_hands.jpg', false, 'Dir', -1], ['right_hands.jpg', true, 'Esq', -1], ['pointing_up.jpg', false, 'Dir', 1], ['pointing_up.jpg', true, 'Esq', 1]];
  for (const [f, esp, rotulo, lado] of casos) {
    const maos = await detectar(img(f), esp);
    expect(maos.length, f).toBeGreaterThan(0);
    for (const m of maos) {
      const c = palmaParaCamera(m.w, m.rotulo);
      console.log(`${f}${esp ? ' espelhada' : ''}: ${m.rotulo} · palma→câmera ${c.toFixed(2)} · dedos abertos ${dedosAbertos(m.w)}`);
      expect(m.rotulo, f).toBe(rotulo);
      expect(c * lado, `${f} ${esp}`).toBeGreaterThan(CFG.FACE); // dorso bem negativo, palma bem positiva
      if (f === 'pointing_up.jpg') expect(dedosAbertos(m.w)).toBe(false); // punho: não é palma aberta
    }
  }
});

async function preparar(page) {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/');
  await page.evaluate(() => {
    document.querySelector('#start').hidden = true;
    let t = 1000;
    const G = Math.PI / 180;
    // mesma mão dos testes de unidade (tests/palma.test.js), desenhada em (sx, sy) px na tela
    window.mao = ({ sx = 600, sy = 220, lado = 'Esq', palma = true, aberta = true, pinca = false }) => {
      const P = (x, y, z = 0) => ({ x, y, z });
      const w = Array(21);
      w[0] = P(0, 0.08);
      [[5, -0.03], [9, -0.01], [13, 0.01], [17, 0.03]].forEach(([i, x]) => {
        w[i] = P(x, 0); w[i + 1] = P(x, -0.04);
        w[i + 2] = aberta ? P(x, -0.065) : P(x, -0.03, -0.02);
        w[i + 3] = aberta ? P(x, -0.085) : P(x, -0.01, -0.03);
      });
      [[1, -0.03, 0.06], [2, -0.05, 0.04], [3, -0.065, 0.02], [4, -0.075, 0]].forEach(([i, x, y]) => { w[i] = P(x, y); });
      if (pinca) w[4] = P(w[8].x + 0.005, w[8].y);
      const esp = (lado === 'Esq') !== palma, wf = w.map((p) => P(esp ? -p.x : p.x, p.y, p.z));
      const lm = wf.map((p) => P((sx + p.x * 900) / innerWidth, (sy + p.y * 900) / innerHeight, p.z));
      return { lm, w: wf, h: [{ categoryName: lado === 'Esq' ? 'Left' : 'Right', score: 0.95 }] };
    };
    // marcas: quadros depois dos quais se tira uma foto do botão da palma (checar no meio sem parar a câmera: entre
    // chamadas não chegam quadros e, passados 300 ms, o vigia da câmera dá a mão por perdida). O relógio dos quadros
    // nunca fica atrás do relógio real, que é o que o vigia usa nos quadros vazios dele.
    window.tocar = (quadros, marcas = []) => quadros.flatMap((maos, i) => {
      const hs = maos.map(window.mao);
      glass.processHands({ landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w), handedness: hs.map((h) => h.h) }, (t = Math.max(t + 33, performance.now())));
      return marcas.includes(i) ? [glass.os.palma] : [];
    });
    // cabeça olhando para (yaw, pitch) em graus (o mesmo Euler 'YXZ' da cena)
    window.olhar = (yaw, pitch) => {
      const sy = Math.sin(yaw * G / 2), cy = Math.cos(yaw * G / 2), sx = Math.sin(pitch * G / 2), cx = Math.cos(pitch * G / 2);
      glass.scene3d.setHead({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx });
    };
    // direção (graus) do centro de um objeto 3D
    window.rumo = (obj) => {
      const v = obj.getWorldPosition(obj.position.clone()), n = v.length();
      return [Math.atan2(-v.x, -v.z) / G, Math.asin(v.y / n) / G];
    };
    const { os, actions } = glass;
    actions.stereo();
    [...os.janelas].forEach(os.fechar);
    // Calculadora atrás do centro do menu: o "9" fica exatamente na direção (0°, −8°)
    os.abrir('calc', { yaw: 0.0604, pitch: -8 * G - 0.0302, w: 0.5, dist: 1 });
    window.olhar(0, -8);
  });
  await page.waitForFunction(() => glass.os.info.headset && glass.os.janelas[0]?.grupo.visible);
}
const q = (n, maos) => Array(n).fill(maos);
const PALMA = { lado: 'Esq', palma: true };
const PINCA = { ...PALMA, pinca: true };
const DIREITA = { sx: 300, lado: 'Dir', palma: false }; // apontando: dorso para o rosto
const alvo = (page) => page.evaluate(() => glass.os.alvoPonteiro('olhar').chave);
const calc = (page) => page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'calc').est.tela);

test('palma esquerda abre o menu de apps; o clique não atravessa; escolher um app recolhe; repetir fecha', async ({ page }) => {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  await preparar(page);
  const tocar = (f, marcas) => page.evaluate(([x, m]) => window.tocar(x, m), [f, marcas]);
  // o "9" da Calculadora está sob a mira antes do menu
  await expect.poll(() => alvo(page)).toMatch(/^j\d+\|\d+$/);

  // palma: o botão aparece junto à palma (só a cena desenhada mostra). Um quadro a cada consulta: a mão segue na imagem
  await expect.poll(async () => { await tocar(q(1, [PALMA])); return page.evaluate(() => glass.os.palma?.visivel); }, { intervals: [50] }).toBe(true);
  await tocar(q(10, [])); // a mão sai: o anel recomeça do zero
  // palma por ~0,3 s (foto no 10º quadro): o anel enche, mas ainda não está pronto; ~0,6 s (18º): pronto. Pinça com a
  // mesma mão: abre o menu e a pinça não clica no que a mira aponta (a Calculadora). Uma chamada só: a mão não sai
  const [p, p18] = await tocar([...q(18, [PALMA]), ...q(4, [PINCA]), ...q(3, [PALMA]), ...q(10, [])], [9, 17]);
  expect(p.pronto).toBe(false);
  expect(p.progresso).toBeGreaterThan(0.4);
  expect(p18.pronto).toBe(true);
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(true);
  expect(await calc(page)).toBe('0');
  expect(await page.evaluate(() => glass.os.palma)).toBe(null); // sumiu com a mão

  // menu aberto: a mira cai no fundo do menu (não no "9" atrás dele); pinçar ali não faz nada
  await expect.poll(() => alvo(page)).toBe(null);
  await tocar([...q(3, [DIREITA]), ...q(4, [{ ...DIREITA, pinca: true }]), ...q(4, [DIREITA]), ...q(10, [])]);
  expect(await calc(page)).toBe('0');
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(true);

  // o dock continua acessível com o menu aberto
  // A bandeja desce suavemente para dar espaço à calculadora. Meça o rumo já estabilizado.
  await page.evaluate(async () => {
    const d = glass.os.dock;
    let inicio = performance.now(), pitch = d.rotation.x;
    while (performance.now() - inicio < 150) {
      await new Promise(requestAnimationFrame);
      if (Math.abs(d.rotation.x - pitch) > 0.002) {
        pitch = d.rotation.x;
        inicio = performance.now();
      }
    }
  });
  const dock = await page.evaluate(() => window.rumo(glass.os.dock.children.find((m) => m.userData.item === 'relogio')));
  await page.evaluate(([y, x]) => window.olhar(y, x), dock);
  await expect.poll(() => alvo(page)).toBe('dock|relogio');

  // escolher Notas no menu (mira + pinça da direita): abre e o menu recolhe
  const notas = await page.evaluate(() => window.rumo(glass.os.menu.children.find((m) => m.userData.item === 'notas')));
  await page.evaluate(([y, x]) => window.olhar(y, x), notas);
  await expect.poll(() => alvo(page)).toBe('menu|notas');
  await tocar([...q(3, [DIREITA]), ...q(4, [{ ...DIREITA, pinca: true }]), ...q(4, [DIREITA]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.janelas.map((j) => j.appId))).toContain('notas');
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(false);

  // repetir o gesto abre; repetir de novo fecha
  for (const aberto of [true, false]) {
    await tocar([...q(18, [PALMA]), ...q(4, [PINCA]), ...q(3, [PALMA]), ...q(10, [])]);
    expect(await page.evaluate(() => glass.os.menuAberto)).toBe(aberto);
  }
  expect(erros).toEqual([]);
});

test('palma: nada de acionamento acidental, sem centralizar junto, cancela ao perder a mão e pode ser desligada', async ({ page }) => {
  await preparar(page);
  const tocar = (f) => page.evaluate((x) => window.tocar(x), f);
  const yawCalc = async () => page.evaluate(() => glass.os.estado().find((j) => j.app === 'calc').yaw);
  const yaw0 = await yawCalc();

  // dorso da esquerda, direita apontando e punho por 2 s: nenhum botão
  for (const m of [{ lado: 'Esq', palma: false }, DIREITA, { ...PALMA, aberta: false }]) {
    await tocar([...q(60, [m]), ...q(10, [])]);
    expect(await page.evaluate(() => glass.os.palma)).toBe(null);
  }
  // relance de 0,3 s e pinça: não abre
  await tocar([...q(9, [PALMA]), ...q(4, [PINCA]), ...q(3, [PALMA]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(false);

  // perder o rastreamento com o botão pronto: some; voltar já em pinça não abre
  await tocar([...q(18, [PALMA]), ...q(12, [])]);
  expect(await page.evaluate(() => glass.os.palma)).toBe(null);
  await tocar([...q(4, [PINCA]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(false);

  // botão pronto, pinça da palma e logo a outra mão também por 1,2 s: abre o menu e não recentraliza (a pinça é da palma)
  await tocar([...q(18, [PALMA, DIREITA]), ...q(2, [PINCA, DIREITA]), ...q(36, [PINCA, { ...DIREITA, pinca: true }]), ...q(4, [PALMA, DIREITA]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(true);
  expect(await yawCalc()).toBe(yaw0);
  // as duas pinças juntas continuam sendo o centralizar (~1 s), mesmo com o botão da palma pronto: o menu não abre
  // (centralizar zera a referência dos sensores e traz tudo para o rumo 0: a Calculadora sai de 3,5° para 0°)
  await page.evaluate(() => glass.os.fecharMenu());
  await tocar([...q(18, [PALMA, DIREITA]), ...q(36, [PINCA, { ...DIREITA, pinca: true }]), ...q(4, [PALMA, DIREITA]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(false);
  expect(yaw0).toBeGreaterThan(3);
  expect(Math.abs(await yawCalc())).toBeLessThan(0.5);

  // outra mão arrastando (pinça segurando): a palma não começa
  await tocar([...q(4, [DIREITA]), ...q(30, [PALMA, { ...DIREITA, pinca: true }]), ...q(10, [])]);
  expect(await page.evaluate(() => glass.os.palma)).toBe(null);

  // desligado no Mais: a palma não mostra nada
  await page.evaluate(() => glass.actions.palma());
  await tocar([...q(18, [PALMA]), ...q(4, [PINCA]), ...q(3, [PALMA])]);
  expect(await page.evaluate(() => [glass.os.palma, glass.os.menuAberto])).toEqual([null, false]);
  await page.evaluate(() => glass.actions.palma());
});

test('modo indicadores: a pinça da palma não segura nada e o indicador da outra mão escolhe no menu', async ({ page }) => {
  await preparar(page);
  const tocar = (f) => page.evaluate((x) => window.tocar(x), f);
  await page.evaluate(() => { const a = glass.actions; a.stereo(); a.miraMaos(); a.stereo(); window.olhar(0, 0); });
  await page.waitForFunction(() => glass.os.info.headset && glass.state.miraMaos && Math.abs(glass.os.yawCabeca) < 1e-3);
  // palma pronta e pinça segurada: abre o menu e essa mão não captura nada (nem arraste nem zoom)
  await tocar([...q(18, [PALMA]), ...q(15, [PINCA])]);
  expect(await page.evaluate(() => [glass.os.menuAberto, glass.engine.slots.some((s) => glass.os.capturado(s.id))])).toEqual([true, false]);
  await tocar([...q(3, [PALMA]), ...q(10, [])]);
  // espera a abertura do menu (cresce de 92%) e a câmera da cena na cabeça nova antes de projetar
  await page.waitForFunction(() => glass.os.menu.scale.x === 1 && Math.abs(glass.scene3d.raioTela(innerWidth / 2, innerHeight / 2).direction.y) < 1e-3);
  // indicador direito sobre o Relógio do menu (projeção da câmera da cena, 60° na vertical) e pinça
  const [x, y] = await page.evaluate(() => {
    const m = glass.os.menu.children.find((c) => c.userData.item === 'relogio'), v = m.getWorldPosition(m.position.clone());
    const f = innerHeight / (2 * Math.tan(Math.PI / 6));
    return [innerWidth / 2 - f * v.x / v.z, innerHeight / 2 + f * v.y / v.z];
  });
  const dedo = { ...DIREITA, sx: x + 27, sy: y + 76.5 }; // a ponta do indicador da mão sintética fica 27 px à esquerda e 76,5 px acima
  await tocar([...q(12, [dedo]), ...q(4, [{ ...dedo, pinca: true }]), ...q(4, [dedo]), ...q(10, [])]);
  expect(await page.evaluate(() => [glass.os.janelas.some((j) => j.appId === 'relogio'), glass.os.menuAberto])).toEqual([true, false]);
});

// Fixa × Acompanhar por janela (qualquer janela) e referência do cômodo, no app real (Chromium, iPhone emulado e WebKit).
// Cabeça pelos sensores simulados (deviceorientation); câmera simulada com a folha de referência (ID 100) desenhada.
// SIMULAÇÃO: não substitui o iPhone no VR Box (tremor real, lente, luz, latência da câmera).
import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AR } = require('js-aruco2');
const CODIGO = new AR.Dictionary('ARUCO_MIP_36h12').codeList[100]; // bits da folha (1 = branco)

const estado = (page) => page.evaluate(() => glass.os.estado());
const est = async (page, app) => (await estado(page)).find((j) => j.app === app);
// a mesma leitura duas vezes seguidas: zera a velocidade (sem a previsão de 30 ms de um giro que o teste não fez)
const sensor = (page, alpha, beta = 90) => page.evaluate(([a, b]) => { for (let i = 0; i < 2; i++) dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: a, beta: b, gamma: 0 })); }, [alpha, beta]);
const quadros = (page, n = 2) => page.evaluate((k) => new Promise((ok) => { const f = () => (--k ? requestAnimationFrame(f) : ok()); requestAnimationFrame(f); }), n);
const ponto = (page, app, parte) => page.evaluate(([a, p]) => glass.scene3d.projetar(glass.os.janelas.find((j) => j.appId === a).p[p]), [app, parte]);
const naVista = (page, app) => page.evaluate((a) => glass.os.naVista(glass.os.janelas.find((j) => j.appId === a)), app);
// a janela inteira (com a barra de baixo) dentro do que os olhos veem; folga = graus livres no pior lado
const folga = (page, app) => page.evaluate((a) => {
  const j = glass.os.janelas.find((x) => x.appId === a), r = glass.os.info.vista, v = glass.os.naVista(j), R = 180 / Math.PI;
  const w = j.v.w * j.s, h = w * j.aspecto, d = j.v.dist;
  const ex = Math.atan(w / 2 / d) * R, top = Math.atan(h / 2 / d) * R, bot = Math.atan((h / 2 + 0.048 * j.s) / d) * R;
  return Math.min(v.x - ex - r.l * R, r.r * R - v.x - ex, v.y - bot - r.b * R, r.t * R - v.y - top);
}, app);
// o centro da vista (mira) livre: a borda de dentro da janela (ao lado ou em cima, se estiver embaixo) a ≥ 2,5° do meio
const centroLivre = (page, app) => page.evaluate((a) => {
  const j = glass.os.janelas.find((x) => x.appId === a), v = glass.os.naVista(j), R = 180 / Math.PI, w = j.v.w * j.s;
  return Math.max(Math.abs(v.x) - Math.atan(w / 2 / j.v.dist) * R, -v.y - Math.atan((w * j.aspecto) / 2 / j.v.dist) * R);
}, app);
const tocar = async (page, isMobile, [x, y]) => (isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
async function abrir(page) {
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/INFO:|getUserMedia|câmera|Failed to load|ERR_/.test(m.text())) erros.push(m.text()); });
  await page.goto('/');
  await page.evaluate(() => { document.querySelector('#start').hidden = true; glass.ligarSensores(); });
  await expect.poll(async () => { await sensor(page, 0); return page.locator('#c-dof').textContent(); }).toBe('3DoF');
  await expect.poll(() => estado(page).then((e) => e.map((j) => j.app))).toEqual(['relogio', 'sistema']);
  await page.waitForTimeout(600);
  return erros;
}
const perto = (a, b, tol) => expect(Math.abs(a - b), `${a} ≈ ${b}`).toBeLessThan(tol);
// espera a janela que acompanha chegar ao lugar (com vários testes em paralelo os quadros ficam lentos).
// Quadros antes de olhar: sem eles, sob carga, a janela ainda parada no rumo antigo parecia "assentada".
async function assentar(page, app, ms = 400) {
  await quadros(page, 3);
  await page.waitForTimeout(ms);
  await expect.poll(() => page.evaluate((a) => {
    const j = glass.os.janelas.find((x) => x.appId === a);
    return !j.seguir || (!j.seguir.indo && Math.abs(j.s - (j.seguir.sv ?? j.seguir.s)) < 0.005);
  }, app), { timeout: 15_000 }).toBe(true);
}

test('uma janela acompanha e a outra fica fixa; depois inverte; giro brusco, ±180° e reabrir', async ({ page, isMobile }) => {
  const erros = await abrir(page);
  const A0 = await est(page, 'relogio'), B0 = await est(page, 'sistema');
  expect([A0.modo, B0.modo]).toEqual(['fixa', 'fixa']); // fixas por padrão

  // toque (ou clique) no botão de acompanhar da janela A
  await tocar(page, isMobile, await ponto(page, 'relogio', 'seguirHit'));
  await expect.poll(() => est(page, 'relogio').then((j) => j.modo)).toBe('acompanhar');
  await expect(page.locator('#toast')).toContainText('acompanhando');
  await assentar(page, 'relogio');
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5); // inteira à vista, com margem
  expect(await centroLivre(page, 'relogio')).toBeGreaterThan(2.5); // não tapa o centro
  const lugar = await naVista(page, 'relogio');
  expect((await est(page, 'relogio')).w).toBeCloseTo(A0.w, 3); // o tamanho guardado não muda

  // gira 40°: B fica no mundo, A vem junto e volta ao mesmo lugar da vista
  await sensor(page, 40);
  await assentar(page, 'relogio');
  perto((await est(page, 'sistema')).yaw, B0.yaw, 0.2);
  const v40 = await naVista(page, 'relogio');
  perto(v40.x, lugar.x, 1); perto(v40.y, lugar.y, 1);

  // microgiro de 3°: nada se mexe no mundo (zona morta, sem tremer)
  const yA = (await est(page, 'relogio')).yaw;
  await sensor(page, 43);
  await quadros(page, 3);
  await page.waitForTimeout(600);
  perto((await est(page, 'relogio')).yaw, yA, 0.05);

  // giro brusco de 120° de um quadro para o outro: a janela inteira continua à vista já no quadro seguinte
  await sensor(page, 163);
  await quadros(page, 2);
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);
  // passar por ±180° (170° → −170°): sem dar a volta inteira (rumo no mundo sempre perto da cabeça), sempre à vista
  await sensor(page, 170);
  await assentar(page, 'relogio');
  const antes = await naVista(page, 'relogio');
  await sensor(page, 190);
  for (let i = 0; i < 8; i++) {
    await quadros(page, 1);
    expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);
    const d = await page.evaluate(() => { const j = glass.os.janelas.find((x) => x.appId === 'relogio'), d = j.v.yaw - glass.os.yawCabeca; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180 / Math.PI; });
    expect(d).toBeLessThan(60);
  }
  await assentar(page, 'relogio');
  const depois = await naVista(page, 'relogio');
  perto(depois.x, antes.x, 1); perto(depois.y, antes.y, 1);

  // inverter: A volta a fixa (exatamente para onde estava), B passa a acompanhar
  await sensor(page, 0);
  await assentar(page, 'relogio');
  await tocar(page, isMobile, await ponto(page, 'relogio', 'seguirHit'));
  await expect.poll(() => est(page, 'relogio').then((j) => j.modo)).toBe('fixa');
  await expect(page.locator('#toast')).toContainText('fixa');
  await page.waitForTimeout(800);
  const A1 = await est(page, 'relogio');
  perto(A1.yaw, A0.yaw, 0.1); perto(A1.pitch, A0.pitch, 0.1);
  await sensor(page, B0.yaw); // olha para B (o botão dela fica à vista)
  await quadros(page, 3); // a câmera já virou: o toque é projetado com ela
  await page.waitForTimeout(800);
  await tocar(page, isMobile, await ponto(page, 'sistema', 'seguirHit'));
  await expect.poll(() => est(page, 'sistema').then((j) => j.modo)).toBe('acompanhar');
  await sensor(page, -50);
  await assentar(page, 'sistema');
  perto((await est(page, 'relogio')).yaw, A0.yaw, 0.1); // A agora fica no mundo
  expect(await folga(page, 'sistema')).toBeGreaterThan(1.5); // B veio junto
  expect(await centroLivre(page, 'sistema')).toBeGreaterThan(2.5);

  // a escolha fica guardada: reabrir mantém os modos; desligar B devolve a posição original dele
  await page.evaluate(() => glass.os.salvarAgora());
  await page.reload();
  await page.evaluate(() => { document.querySelector('#start').hidden = true; glass.ligarSensores(); });
  await expect.poll(async () => { await sensor(page, 0); return page.locator('#c-dof').textContent(); }).toBe('3DoF');
  await expect.poll(() => estado(page).then((e) => e.map((j) => j.modo))).toEqual(['fixa', 'acompanhar']);
  await assentar(page, 'sistema');
  expect(await folga(page, 'sistema')).toBeGreaterThan(1.5);
  await page.evaluate(() => glass.os.alternarSeguir(glass.os.janelas.find((j) => j.appId === 'sistema')));
  await page.waitForTimeout(800);
  const B1 = await est(page, 'sistema');
  perto(B1.yaw, B0.yaw, 0.1); perto(B1.pitch, B0.pitch, 0.1);
  expect(erros).toEqual([]);
});

test('acompanhando: arrastar muda o lugar na vista, cantos ampliam, cinema, recentralizar, headset e menu da palma', async ({ page }) => {
  const erros = await abrir(page);
  await page.evaluate(() => glass.os.alternarSeguir(glass.os.janelas.find((j) => j.appId === 'relogio')));
  await assentar(page, 'relogio');
  const v0 = await naVista(page, 'relogio');
  // arrastar a barra em direção ao centro (toque/mouse; ao lado: na horizontal; embaixo: para cima): o lugar muda e fica
  const [bx, by] = await ponto(page, 'relogio', 'barraHit'), vp = page.viewportSize();
  const dx = Math.abs(v0.x) > 1 ? -Math.sign(v0.x) * vp.width * 0.12 : 0, dy = Math.abs(v0.x) > 1 ? 0 : -vp.height * 0.08;
  await page.mouse.move(bx, by); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(bx + (dx * i) / 10, by + (dy * i) / 10);
  await page.mouse.up();
  await assentar(page, 'relogio');
  const v1 = await naVista(page, 'relogio');
  expect(Math.hypot(v1.x, v1.y)).toBeLessThan(Math.hypot(v0.x, v0.y) - 2);
  await sensor(page, 30);
  await assentar(page, 'relogio');
  const v2 = await naVista(page, 'relogio');
  perto(v2.x, v1.x, 1); perto(v2.y, v1.y, 1); // o lugar novo vale depois de girar
  await sensor(page, 0);
  await assentar(page, 'relogio');

  // canto: amplia (o tamanho guardado cresce; o desenho continua inteiro na vista). A que acompanha fica à frente das
  // fixas: o canto dela ganha mesmo quando encosta numa fixa.
  const w0 = (await est(page, 'relogio')).w;
  const [cx, cy] = await page.evaluate(() => { const j = glass.os.janelas.find((x) => x.appId === 'relogio'); return glass.scene3d.projetar(j.p.cantoEHit, [-0.25, -0.25, 0]); });
  await page.mouse.move(cx, cy);
  expect((await page.evaluate(() => glass.os.alvoPonteiro(1))).chave).toMatch(/\|cantoE$/);
  const idRel = await page.evaluate(() => glass.os.janelas.find((x) => x.appId === 'relogio').id);
  expect((await page.evaluate(() => glass.os.alvoPonteiro(1))).chave).toBe(`${idRel}|cantoE`);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(cx - 5 * i, cy + 5 * i);
  await page.mouse.up();
  await assentar(page, 'relogio');
  expect((await est(page, 'relogio')).w).toBeGreaterThan(w0 * 1.03);
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);

  // cinema numa janela que acompanha: só ela, grande; sair volta a acompanhar
  await page.evaluate(() => glass.os.alternarCinema(glass.os.janelas.find((j) => j.appId === 'relogio')));
  await page.waitForTimeout(600);
  expect((await estado(page)).filter((j) => j.visivel).map((j) => j.app)).toEqual(['relogio']);
  await page.evaluate(() => glass.os.sairCinema());
  await assentar(page, 'relogio');
  expect((await est(page, 'relogio')).modo).toBe('acompanhar');
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);

  // recentralizar: as fixas vêm para a frente; a que acompanha fica no lugar dela na vista
  await sensor(page, 70);
  await assentar(page, 'relogio');
  const vAntes = await naVista(page, 'relogio');
  await page.evaluate(() => glass.actions.reset());
  await sensor(page, 70);
  await assentar(page, 'relogio');
  perto((await est(page, 'sistema')).yaw, 0, 3); // a fixa veio para a frente nova (yaw 0)
  const vDepois = await naVista(page, 'relogio');
  perto(vDepois.x, vAntes.x, 1); perto(vDepois.y, vAntes.y, 1);

  // headset: o campo é a interseção dos dois olhos (menor); a janela inteira continua dentro, com margem
  await page.click('#dock [data-act="stereo"]');
  await assentar(page, 'relogio', 800);
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);
  expect(await page.evaluate(() => { const r = glass.os.info.vista; return (r.r - r.l) * 180 / Math.PI; })).toBeLessThan(60);
  // menu da palma: abre à frente, escolher um app fecha o menu e abre o app onde se olha; a que acompanha não atrapalha
  await page.evaluate(() => glass.os.alternarMenu());
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(true);
  await page.evaluate(() => glass.os.acionarAlvo({ clique: { item: 'calc', parte: 'menu' } }));
  expect(await page.evaluate(() => glass.os.menuAberto)).toBe(false);
  await page.waitForTimeout(800);
  const calc = await est(page, 'calc'), cab = await page.evaluate(() => (glass.os.yawCabeca * 180) / Math.PI);
  perto(calc.yaw, cab, 1.5);
  expect(calc.modo).toBe('fixa');
  expect(await folga(page, 'relogio')).toBeGreaterThan(1.5);
  // aviso no headset (a tela do celular não está à vista): alternar mostra o aviso 3D
  await page.evaluate(() => glass.os.alternarSeguir(glass.os.janelas.find((j) => j.appId === 'calc')));
  await quadros(page, 2);
  expect(await page.evaluate(() => glass.os.raiz.children.some((m) => m.visible && m.renderOrder === 999 && m.material?.map?.image?.width === 1024))).toBe(true);
  await page.click('#stereo-bar [data-act="stereo"]');

  // render remoto: o PC desenha a tela do PC na pose que o celular manda (mesmo código da cena do render.html)
  const pose = await page.evaluate(() => {
    const j = glass.os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' });
    const p = { ...glass.os.pose(j), yaw: 0.3, pitch: -0.1, s: 0.6 };
    glass.scene3d.setEstado({ ...glass.scene3d.getEstado(), tela: { v: true, pose: p } });
    return p;
  });
  const tela = await page.evaluate(() => { const j = glass.os.janelas.find((x) => x.fonte === 'tela'); return { yaw: j.v.yaw, pitch: j.v.pitch, s: j.s }; });
  perto(tela.yaw, pose.yaw, 1e-6); perto(tela.pitch, pose.pitch, 1e-6); perto(tela.s, 0.6, 1e-6);
  expect(erros).toEqual([]);
});

test('pinça (mão sintética) no botão alterna Fixa/Acompanhar', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'mesmo caminho da mão em todos os projetos');
  const erros = await abrir(page);
  await page.evaluate(() => {
    let t = 1000;
    const P = (x = 0, y = 0, z = 0) => ({ x, y, z });
    window.pincar = ([sx, sy]) => {
      const f = (p) => { const nx = sx / innerWidth, ny = sy / innerHeight, lm = Array.from({ length: 21 }, () => P(nx, ny)); lm[0] = P(nx, ny + 0.1); const w = Array.from({ length: 21 }, () => P()); w[5] = P(0, -0.09); w[8] = P(p ? 0.01 : 0.08, 0); return { lm, w }; };
      for (const p of [...Array(8).fill(false), ...Array(3).fill(true), ...Array(3).fill(false)]) {
        const h = f(p);
        glass.processHands({ landmarks: [h.lm], worldLandmarks: [h.w], handedness: [[{ categoryName: 'Right', score: 0.95 }]] }, (t += 33));
      }
      glass.processHands({ landmarks: [], worldLandmarks: [], handedness: [] }, (t += 33));
    };
  });
  await page.evaluate((p) => window.pincar(p), await ponto(page, 'relogio', 'seguirHit'));
  await expect.poll(() => est(page, 'relogio').then((j) => j.modo)).toBe('acompanhar');
  await page.waitForTimeout(1500);
  await page.evaluate((p) => window.pincar(p), await ponto(page, 'relogio', 'seguirHit'));
  await expect.poll(() => est(page, 'relogio').then((j) => j.modo)).toBe('fixa');
  expect(erros).toEqual([]);
});

// folha de referência desenhada num canvas: lado em px (no quadro de 1280×720), centro e se aparece
const DESENHAR_FOLHA = (codigo) => {
  window.__folha = { lado: 120, x: 640, y: 360, visivel: true };
  window.__desenharFolha = (ctx) => {
    const f = window.__folha, c = f.lado / 8;
    ctx.fillStyle = '#777'; ctx.fillRect(0, 0, 1280, 720);
    if (!f.visivel) return;
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(f.x - f.lado / 2 - 2.5 * c, f.y - f.lado / 2 - 2.5 * c, f.lado + 5 * c, f.lado + 5 * c);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const preto = i === 0 || j === 0 || i === 7 || j === 7 || codigo[(j - 1) * 6 + i - 1] === '0';
      ctx.fillStyle = preto ? '#111' : '#f4f4f4';
      ctx.fillRect(Math.round(f.x - f.lado / 2 + i * c), Math.round(f.y - f.lado / 2 + j * c), Math.ceil(c), Math.ceil(c));
    }
  };
};
const distJanela = (page, app) => page.evaluate((a) => glass.os.janelas.find((j) => j.appId === a).alvo.dist, app);

test('referência do cômodo: procura, presa, chegar perto move as telas, fora de vista e reencontro', async ({ page, browserName }) => {
  await page.addInitScript(DESENHAR_FOLHA, CODIGO);
  // Chromium: câmera simulada de verdade (o vídeo das mãos). WebKit do Playwright no Windows não tem câmera: o mesmo
  // detector recebe o canvas direto (glass.observarSala).
  const comCamera = browserName === 'chromium';
  if (comCamera) {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }), ctx = c.getContext('2d');
        window.__desenharFolha(ctx); setInterval(() => window.__desenharFolha(ctx), 33);
        return c.captureStream(30);
      };
    });
  }
  const erros = await abrir(page);
  const passo = comCamera ? () => page.waitForTimeout(150)
    : async () => {
      await page.evaluate(() => { const c = window.__cv ??= Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }); window.__desenharFolha(c.getContext('2d')); glass.observarSala(performance.now(), c, true); });
      await page.waitForTimeout(60);
    };
  const ate = async (texto, max = 60) => { for (let i = 0; i < max && (await page.locator('#c-sala').textContent()) !== texto; i++) await passo(); await expect(page.locator('#c-sala')).toHaveText(texto); };
  if (comCamera) {
    await page.evaluate(() => { document.querySelector('#start').hidden = false; });
    await page.click('#start-btn');
    await expect(page.locator('#start')).toBeHidden({ timeout: 30_000 });
  }
  // liga pelo Mais
  await page.click('#menu-btn');
  await page.click('#menu [data-act="sala"]');
  await expect(page.locator('#menu [data-act="sala"]')).toHaveText('Referência do cômodo: ligada');
  await page.click('#menu-btn');
  await expect(page.locator('#c-sala')).toHaveText('Cômodo …');
  await ate('Cômodo ✓');
  await expect(page.locator('#toast')).toContainText('Folha de referência encontrada');
  expect(await page.evaluate(() => glass.os.janelas.every((j) => Array.isArray(j.sala)))).toBe(true);
  const d0 = await distJanela(page, 'relogio'), dFolha0 = await page.evaluate(() => glass.sala.distancia);
  expect(dFolha0).toBeGreaterThan(0.8); expect(dFolha0).toBeLessThan(1.5);

  // chegar mais perto (a folha aparece 25% maior): as telas presas ficam mais perto também
  await page.evaluate(() => { window.__folha.lado = 150; });
  for (let i = 0; i < 25; i++) await passo();
  const dFolha1 = await page.evaluate(() => glass.sala.distancia), d1 = await distJanela(page, 'relogio');
  perto(dFolha1, dFolha0 / 1.25, 0.05);
  perto(d1, d0 - (dFolha0 - dFolha1), 0.08);

  // folha fora de vista: estado claro, telas paradas (só giro)
  await page.evaluate(() => { window.__folha.visivel = false; });
  await ate('Cômodo: só giro');
  await expect(page.locator('#toast')).toContainText('Folha fora de vista');
  const dParado = await distJanela(page, 'relogio');
  for (let i = 0; i < 6; i++) await passo();
  perto(await distJanela(page, 'relogio'), dParado, 1e-6);

  // volta ao lugar de antes (folha do tamanho do início): reencontra e as telas voltam
  await page.evaluate(() => { Object.assign(window.__folha, { visivel: true, lado: 120 }); });
  await ate('Cômodo ✓');
  for (let i = 0; i < 20; i++) await passo();
  perto(await distJanela(page, 'relogio'), d0, 0.06);

  // a folha para imprimir (public/referencia/folha-a4.svg) é a mesma que o detector procura
  const achou = await page.evaluate(async () => {
    const im = new Image(); im.src = '/referencia/folha-a4.svg'; await im.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }), x = c.getContext('2d');
    x.fillStyle = '#888'; x.fillRect(0, 0, 1280, 720); x.drawImage(im, 390, 5, 500, 707);
    return glass.observarSala(performance.now(), c, true)?.med.dist ?? 0;
  });
  expect(achou).toBeGreaterThan(0.1);

  // desligar: chip some, telas continuam onde estão
  await page.evaluate(() => glass.actions.sala());
  await expect(page.locator('#c-sala')).toBeHidden();
  expect(erros).toEqual([]);
});

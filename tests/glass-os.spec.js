// App Glass OS (glass-os/, Expo): o motor embutido (glass-os/motor/motor.js, gerado por `npm run motor`) roda como
// no WebView do app — página http://localhost, ponte nativa simulada (window.ReactNativeWebView) e NENHUMA rede:
// a internet está bloqueada e o "PC" só existe quando o teste o simula em http://10.9.8.7:8442.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const PC = 'http://10.9.8.7:8442';
const motor = () => {
  const m = readFileSync(new URL('../glass-os/motor/motor.js', import.meta.url), 'utf8');
  return JSON.parse(m.slice(m.indexOf('export default ') + 15, m.lastIndexOf(';')));
};
const img = (f) => `data:image/jpeg;base64,${readFileSync(new URL(`./fixtures/${f}`, import.meta.url)).toString('base64')}`;

// abre o motor como o app abre; pc.online liga/desliga o PC simulado; ponte.msgs = mensagens que o motor mandou ao app
async function abrirApp(page, { camera = false } = {}) {
  const html = motor();
  const pc = { online: false, codigo: 'QATESTE2', janelas: [{ id: 'window:42:0', nome: 'Orca', mini: 'data:,' }] };
  const ponte = { msgs: [] };
  await page.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (u.href === 'http://localhost/') return r.fulfill({ body: html, contentType: 'text/html' });
    if (u.origin === PC && pc.online) {
      const cors = { 'access-control-allow-origin': 'http://localhost' };
      if (u.searchParams.get('p') && u.searchParams.get('p') !== pc.codigo) return r.fulfill({ status: 403, json: {}, headers: cors });
      if (u.pathname === '/pc/ping') return r.fulfill({ json: { tela: false, render: false }, headers: cors });
      if (u.pathname === '/pc/janelas') return r.fulfill({ json: pc.janelas, headers: cors });
      if (u.pathname === '/tela/offer') return r.fulfill({ json: null, headers: cors });
    }
    return r.abort('internetdisconnected'); // sem internet; PC desligado = conexão recusada
  });
  await page.exposeFunction('__ponte', async (s) => {
    const m = JSON.parse(s);
    ponte.msgs.push(m.tipo === 'arquivo' ? `arquivo:${m.nome}` : m.tipo);
    if (m.tipo !== 'arquivo') return;
    const b64 = readFileSync(new URL(`../public/${m.nome}`, import.meta.url)).toString('base64'), P = 512 * 1024;
    for (let i = 0; i < b64.length; i += P) await page.evaluate(([id, p, f]) => glassNativo.parte(id, p, f), [m.id, b64.slice(i, i + P), i + P >= b64.length]);
  });
  await page.addInitScript(() => { window.ReactNativeWebView = { postMessage: (s) => window.__ponte(s) }; });
  if (camera) {
    await page.addInitScript((src) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }), ctx = c.getContext('2d'), im = new Image();
        im.src = src; await im.decode();
        const draw = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1280, 720); ctx.drawImage(im, 0, 0, 1280, 720); };
        draw(); setInterval(draw, 33);
        return c.captureStream(30);
      };
    }, img('right_hands.jpg'));
  }
  const erros = [];
  page.on('pageerror', (e) => erros.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION|Failed to (load|fetch)|INFO:/.test(m.text())) erros.push(m.text()); });
  await page.goto('http://localhost/');
  await page.waitForFunction(() => window.glass);
  return { pc, ponte, erros };
}
// sem câmera: o início é tirado e os sensores ligados como no "Começar" (toque é o ponteiro alternativo)
const semCamera = (page) => page.evaluate(() => { document.querySelector('#start').hidden = true; glass.ligarSensores(); });
const estado = (page) => page.evaluate(() => glass.os.estado());
const sensor = (page, alpha) => page.evaluate((a) => dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: a, beta: 90, gamma: 0 })), alpha);
const yawCabeca = (page) => page.evaluate(() => (glass.os.yawCabeca * 180) / Math.PI);
const mediaYaw = (e) => (Math.atan2(...e.reduce(([s, c], j) => [s + Math.sin((j.yaw * Math.PI) / 180), c + Math.cos((j.yaw * Math.PI) / 180)], [0, 0])) * 180) / Math.PI;

test.describe('app Glass OS (motor do Expo, simulado)', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'motor e ponte são os mesmos em todos os projetos: roda no desktop');

  test('abre sem internet e sem PC (mãos, janelas e mundo vêm do celular) e reabre igual, do cache', async ({ page }, info) => {
    const { ponte, erros } = await abrirApp(page, { camera: true });
    await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 60_000 }); // modelo das mãos veio pela ponte
    await page.click('#start-btn');
    await expect.poll(() => estado(page).then((e) => e.map((j) => j.app))).toEqual(['relogio', 'sistema']);
    await page.evaluate(() => { glass.os.abrir('mundos'); glass.os.abrir('notas'); });
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'mundos')?.ui.botoes.length >= 7);
    await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'mundos').ui.botoes[6].acao()); // Montanhas
    await page.waitForFunction(() => glass.scene3d.mundo.visible, null, { timeout: 20_000 });
    expect(ponte.msgs).toEqual(expect.arrayContaining(['arquivo:models/hand_landmarker.task', 'arquivo:mediapipe/vision_wasm_internal.wasm', 'arquivo:mundos/alps_field.jpg']));
    await page.screenshot({ path: info.outputPath('app-offline.png') });

    const antes = await estado(page);
    await page.evaluate(() => glass.os.salvarAgora());
    ponte.msgs.length = 0;
    await page.reload();
    await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 60_000 });
    await expect.poll(() => estado(page)).toEqual(antes);
    await page.waitForFunction(() => glass.scene3d.mundo.visible && glass.state.mundo === 'alps_field', null, { timeout: 20_000 });
    expect(ponte.msgs.filter((m) => m.startsWith('arquivo:'))).toEqual([]); // tudo do cache do aparelho
    expect(erros).toEqual([]);
  });

  test('layout salvo: mover e ampliar por toque, cinema e reabrir voltam iguais', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await semCamera(page);
    await expect.poll(() => estado(page).then((e) => e.length)).toBe(2);
    await page.waitForTimeout(500);
    const ponto = (parte, local = [0, 0, 0]) => page.evaluate(([p, l]) => glass.scene3d.projetar(glass.os.janelas[0].p[p], l), [parte, local]);
    const arrastar = async ([x, y], dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8); await page.mouse.up(); };
    const inicio = await estado(page);
    await arrastar(await ponto('barraHit'), -120, -40);
    await page.waitForTimeout(500);
    await arrastar(await ponto('cantoDHit', [0.25, -0.25, 0]), 60, 60);
    await page.waitForTimeout(500);
    const meu = await estado(page);
    expect(meu[0].yaw).toBeGreaterThan(inicio[0].yaw + 2);
    expect(meu[0].w).toBeGreaterThan(inicio[0].w * 1.1);
    await page.evaluate(() => { glass.os.alternarCinema(glass.os.janelas[1]); glass.os.salvarAgora(); }); // salva no meio do cinema
    await page.reload();
    await semCamera(page);
    await expect.poll(() => estado(page)).toEqual(meu); // reabre com o layout de antes do cinema
    expect(erros).toEqual([]);
  });

  test('PC opcional: pareia pelo QR (ponte), cai e volta sozinho com o mesmo código', async ({ page }) => {
    const { pc, ponte, erros } = await abrirApp(page);
    await semCamera(page);
    await expect(page.locator('#c-pc')).toHaveText('PC'); // sem PC: tudo funciona, nada pedido
    // app PC → "Escanear QR do PC" pede o leitor nativo; o app devolve o pareamento lido do QR
    await page.evaluate(() => { glass.os.abrir('pc'); });
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'pc')?.ui.botoes.some((b) => /Escanear/.test(b.rotulo)));
    await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'pc').ui.botoes.find((b) => /Escanear/.test(b.rotulo)).acao());
    expect(ponte.msgs).toContain('escanear');
    pc.online = true;
    await page.evaluate(([base, codigo]) => glassNativo.evento({ tipo: 'parear', base, codigo }), [PC, pc.codigo]);
    await expect(page.locator('#c-pc')).toHaveText('PC ✓', { timeout: 6_000 });
    await expect.poll(() => page.evaluate(() => glass.os.info.pc.janelas?.map((j) => j.nome))).toEqual(['Orca']);
    await page.evaluate(() => glass.os.abrir('pcfonte', { fonte: 'window:42:0', nome: 'Orca' }));
    await expect(page.locator('#status-line')).toContainText('Pedindo ao PC: Orca');

    // perda de conexão: o PC some (Wi-Fi, reinício)
    pc.online = false;
    await expect(page.locator('#c-pc')).toHaveText('PC …', { timeout: 6_000 });
    await expect(page.locator('#status-line')).toContainText('Procurando o PC');
    expect(await page.evaluate(() => glass.os.janelas.some((j) => j.fonte === 'window:42:0'))).toBe(true); // a janela fica, esperando

    // PC volta: reconecta sozinho, com o mesmo código e sem escanear de novo
    const leitoresAntes = ponte.msgs.filter((m) => m === 'escanear').length;
    pc.online = true;
    await expect(page.locator('#c-pc')).toHaveText('PC ✓', { timeout: 6_000 });
    await expect(page.locator('#status-line')).toContainText('Pedindo ao PC: Orca');
    expect(ponte.msgs.filter((m) => m === 'escanear').length).toBe(leitoresAntes);

    // código trocado no PC ("Desconectar o celular"): o app esquece e diz como reconectar
    pc.codigo = 'NOVOCOD2';
    await expect(page.locator('#toast')).toContainText('Escaneie de novo o QR', { timeout: 6_000 });
    await expect(page.locator('#c-pc')).toHaveText('PC');
    expect(erros).toEqual([]);
  });

  test('recentralizar: giro de 90° (3DoF), pinça dupla por 1 s e o layout vem para a frente; headset trava na horizontal', async ({ page }) => {
    const { ponte, erros } = await abrirApp(page);
    await semCamera(page);
    await expect.poll(() => estado(page).then((e) => e.length)).toBe(2);
    await sensor(page, 0); await sensor(page, 90);
    await expect(page.locator('#c-dof')).toHaveText('3DoF');
    await expect.poll(async () => Math.abs(await yawCabeca(page))).toBeGreaterThan(60);
    // entrar no headset: o app recebe o pedido de travar na horizontal
    await page.click('#dock [data-act="stereo"]');
    await expect.poll(() => ponte.msgs.includes('paisagem')).toBe(true);
    // no headset o dock é o 3D (a tela não está à mão): aparece e vem atrás da cabeça
    await expect.poll(() => page.evaluate(() => glass.os.dock.visible)).toBe(true);
    await expect.poll(() => page.evaluate(() => { const d = glass.os.dock.rotation.y - glass.os.yawCabeca; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); }), { timeout: 30_000 }).toBeLessThan(0.05);
    // mãos sintéticas: abertas, depois pinça dupla ~1,2 s (o mesmo caminho do MediaPipe)
    await page.evaluate(async () => {
      const P = (x = 0, y = 0) => ({ x, y, z: 0 });
      const mao = (nx, p) => { const lm = Array.from({ length: 21 }, () => P(nx, 0.5)); lm[0] = P(nx, 0.6); const w = Array.from({ length: 21 }, () => P()); w[5] = P(0, -0.09); w[8] = P(p ? 0.01 : 0.08, 0); return { lm, w }; };
      for (const p of [...Array(6).fill(false), ...Array(40).fill(true), ...Array(4).fill(false)]) {
        const hs = [mao(0.3, p), mao(0.7, p)];
        glass.processHands({ landmarks: hs.map((h) => h.lm), worldLandmarks: hs.map((h) => h.w), handedness: hs.map(() => [{ categoryName: 'Right', score: 0.95 }]) }, performance.now());
        await new Promise((ok) => setTimeout(ok, 33));
      }
    });
    await sensor(page, 90); // a próxima leitura já usa a frente nova
    await expect.poll(async () => Math.abs(await yawCabeca(page))).toBeLessThan(1);
    await page.waitForTimeout(500);
    expect(Math.abs(mediaYaw(await estado(page)))).toBeLessThan(2); // layout veio junto para a frente
    await page.click('#stereo-bar [data-act="stereo"]');
    expect(erros).toEqual([]);
  });

  // celular na mão com os sensores (20 Hz, tremor ±0,3°); __sensor.alpha gira a cabeça; on = false: sensor parado
  const ligarSensores = (page) => page.evaluate(() => {
    window.__sensor = { on: true, alpha: 0 };
    setInterval(() => window.__sensor.on && dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: window.__sensor.alpha + (Math.random() - 0.5) * 0.6, beta: 90 + (Math.random() - 0.5) * 0.6, gamma: 0 })), 50);
  });
  // em vez de girar a cabeça até o botão, põe o botão no centro da vista (onde fica a mira)
  const centrar = async (page, app, rotulo) => {
    await page.evaluate((a) => { glass.os.abrir(a); }, app);
    await page.waitForFunction(([a, r]) => glass.os.janelas.find((j) => j.appId === a)?.ui.botoes.some((b) => b.rotulo === r), [app, rotulo]);
    await page.evaluate(([a, r]) => {
      const j = glass.os.janelas.find((x) => x.appId === a), b = j.ui.botoes.find((x) => x.rotulo === r);
      const ox = ((b.x + b.w / 2) / j.canvas.width - 0.5) * j.alvo.w, oy = (0.5 - (b.y + b.h / 2) / j.canvas.height) * j.alvo.w * j.aspecto;
      Object.assign(j.alvo, { yaw: glass.os.yawCabeca + Math.atan2(ox, j.alvo.dist), pitch: -Math.atan2(oy, j.alvo.dist) });
    }, [app, rotulo]);
  };
  const tela = (page) => page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'calc')?.est.tela);

  test('mira só destaca por padrão (sem câmera e config antiga): 31 s lendo e varrendo não acionam; Espaço/Enter e Confirmar acionam uma vez', async ({ page }) => {
    // configuração antiga de quando a mira acionava sozinha: tem de virar só destaque
    await page.addInitScript(() => { if (!localStorage.getItem('glass.mira')) localStorage.setItem('glass.permanencia', JSON.stringify({ ligada: true, ms: 900 })); });
    const { erros } = await abrirApp(page);
    expect(await page.evaluate(() => glass.os.info.mira)).toMatchObject({ ligada: true, confirmacao: 'botao' });
    await page.click('#start-sem-camera'); // entrar sem câmera também só destaca
    await expect(page.locator('#start')).toBeHidden();
    await ligarSensores(page);
    await expect(page.locator('#c-dof')).toHaveText('3DoF');

    // 1. leitura prolongada: 31 s com a mira parada sobre o 7 (com tremor) — nada acontece
    await centrar(page, 'calc', '7');
    await page.waitForTimeout(31_000);
    expect(await tela(page)).toBe('0');
    // 2. varredura entre botões, devagar (1 s em cada): nada acontece
    for (const r of ['8', '9', '4', '5', '6']) { await centrar(page, 'calc', r); await page.waitForTimeout(1000); }
    expect(await tela(page)).toBe('0');

    // 3. confirmação explícita: Espaço aciona o destacado uma vez; tecla segurada (repetição) não repete; Enter idem
    await centrar(page, 'calc', '7');
    await page.waitForTimeout(600);
    await page.keyboard.press('Space');
    expect(await tela(page)).toBe('7');
    await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', repeat: true })));
    expect(await tela(page)).toBe('7');
    await page.keyboard.press('Enter');
    expect(await tela(page)).toBe('77');
    // 4. botão grande Confirmar (celular na mão): um toque, uma ação
    await expect(page.locator('#confirmar')).toBeVisible();
    await page.click('#confirmar');
    expect(await tela(page)).toBe('777');
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('glass.mira')) ?? 'null')).toMatchObject({ confirmacao: 'botao' });
    expect(erros).toEqual([]);
  });

  test('duas etapas (opcional): foco mostra Confirmar ao lado; ler não aciona e expira; ir ao Confirmar e estabilizar aciona uma vez; sensível nunca', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.click('#start-sem-camera');
    await page.evaluate(() => glass.setMira({ confirmacao: 'duas-etapas' }));
    await ligarSensores(page);
    await expect(page.locator('#c-dof')).toHaveText('3DoF');
    const pendente = () => page.evaluate(() => glass.os.pendente);

    // 1. focar o 5: o Confirmar aparece ao lado (fora da janela); continuar lendo: expira sem acionar
    await centrar(page, 'calc', '5');
    await expect.poll(pendente, { timeout: 3_000 }).not.toBeNull();
    expect(await page.evaluate(() => glass.os.confirmar3d.visible)).toBe(true);
    await expect.poll(pendente, { timeout: 8_000 }).toBeNull();
    await page.waitForTimeout(2000);
    expect(await tela(page)).toBe('0');

    // 2. focar o 6 e virar a cabeça até o Confirmar, parando nele: aciona uma vez (e continuar ali não repete)
    await centrar(page, 'calc', '6');
    await expect.poll(pendente, { timeout: 3_000 }).not.toBeNull();
    const yawC = await page.evaluate(() => { const p = glass.os.confirmar3d.position; return (Math.atan2(-p.x, -p.z) * 180) / Math.PI; });
    await page.evaluate((y) => { window.__sensor.alpha = y; }, yawC);
    await expect.poll(() => tela(page), { timeout: 4_000 }).toBe('6');
    await page.waitForTimeout(2000);
    expect(await tela(page)).toBe('6');

    // 3. controle sensível (Notas → Limpar): o Confirmar nem aparece
    await page.evaluate(() => { window.__sensor.alpha = 0; });
    await page.waitForTimeout(300);
    await centrar(page, 'notas', 'Limpar');
    await page.waitForTimeout(2500);
    expect(await pendente()).toBeNull();
    expect(erros).toEqual([]);
  });

  test('permanência (acessibilidade, escolha explícita): aciona uma vez, sensor perdido para, sem clique duplo, sensível não', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.click('#start-sem-camera');
    await ligarSensores(page);
    await expect(page.locator('#c-dof')).toHaveText('3DoF');
    // escolha explícita pelo menu: tecla/botão → duas etapas → permanência
    await page.click('#menu-btn');
    await page.click('#menu [data-act="confirmacao"]');
    await page.click('#menu [data-act="confirmacao"]');
    await expect(page.locator('#menu [data-act="confirmacao"]')).toHaveText('Confirmar: permanência');
    await page.click('#menu-btn');

    await centrar(page, 'calc', '7');
    await expect.poll(() => tela(page), { timeout: 5_000 }).toBe('7');
    await page.waitForTimeout(1500);
    expect(await tela(page)).toBe('7');
    await page.evaluate(() => { window.__sensor.on = false; });
    await centrar(page, 'calc', '8');
    await expect.poll(() => page.evaluate(() => glass.os.info.mira.estado), { timeout: 3_000 }).toBe('sem-sensor');
    await page.waitForTimeout(1500);
    expect(await tela(page)).toBe('7');
    await page.evaluate(() => { window.__sensor.on = true; });
    await expect.poll(() => tela(page), { timeout: 5_000 }).toBe('78');
    await centrar(page, 'calc', '9');
    await page.waitForTimeout(500);
    const { width: W, height: H } = page.viewportSize();
    await page.mouse.click(W / 2, H / 2); // toque no mesmo botão durante a contagem
    await page.waitForTimeout(2000);
    expect(await tela(page)).toBe('789');
    await centrar(page, 'notas', 'Limpar');
    const notas = () => page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'notas').est.texto);
    const texto = await notas();
    await page.waitForTimeout(2200);
    expect(await notas()).toBe(texto);
    // desligar a mira olhando para "Mira da cabeça" no Sistema
    await centrar(page, 'sistema', 'Mira da cabeça: ligada');
    await expect.poll(() => page.evaluate(() => glass.os.info.mira.ligada), { timeout: 5_000 }).toBe(false);
    expect(await page.evaluate(() => glass.os.mira.visible)).toBe(false);
    expect(erros).toEqual([]);
  });

  test('visor VR direto (2 lentes, sem reflexões): perfil, headset, teste de alinhamento com grade, ajuste da distorção e volta ao HoloKit', async ({ page }, info) => {
    const { erros } = await abrirApp(page);
    await semCamera(page);
    await page.click('#menu-btn');
    await page.click('#menu [data-act="perfil"]');
    await expect(page.locator('#menu [data-act="perfil"]')).toContainText('VR direto');
    await page.click('#menu-btn');
    await page.click('#dock [data-act="stereo"]');
    const perfil = () => page.evaluate(() => ({ tipo: glass.scene3d.perfil.tipo, reflexoes: glass.scene3d.perfil.reflexoes, k: glass.scene3d.perfil.distorcao, fovH: (glass.os.info.fovH * 180) / Math.PI }));
    await expect.poll(() => perfil().then((x) => x.tipo)).toBe('vr-direto');
    const p = await perfil();
    expect(p.reflexoes).toBe(0);
    expect(p.fovH).toBeGreaterThan(60); // campo de visão das lentes de 45 mm (bem maior que os ~37° do HoloKit)
    // teste de alinhamento: padrão no perfil ativo (centros nos eixos das lentes, grade corrigida)
    await page.evaluate(() => { glass.os.abrir('diagnostico'); });
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'diagnostico')?.ui.botoes.some((b) => b.rotulo === 'Alinhamento'));
    await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'diagnostico').ui.botoes.find((b) => b.rotulo === 'Alinhamento').acao());
    await expect(page.locator('#padrao')).toBeVisible();
    const geo = await page.evaluate(() => glass.diag.geometria);
    expect(geo.tipo).toBe('vr-direto');
    expect((geo.olhos[1].cx - geo.olhos[0].cx) / geo.pxmm).toBeCloseTo(64, 6);
    // ↑ (teclado ou controle Bluetooth) ajusta k1 da distorção; a cena passa a ser desenhada com a correção
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    await expect.poll(() => perfil().then((x) => x.k[0])).toBeCloseTo(0.04, 6);
    await page.screenshot({ path: info.outputPath('alinhamento-vr-direto.png') });
    await page.evaluate(() => glass.diag.padrao(false));
    await page.waitForTimeout(500); // alguns quadros com o passe de distorção
    await page.screenshot({ path: info.outputPath('headset-vr-direto.png') });
    // reabrir: perfil e ajuste ficam no aparelho
    await page.reload();
    await semCamera(page);
    expect(await page.evaluate(() => [glass.state.perfil, glass.scene3d.perfil.distorcao[0]])).toEqual(['vr-direto', 0.04]);
    // volta ao HoloKit: geometria do CAD e a marca do entalhe
    await page.evaluate(() => glass.setPerfil('holokit'));
    expect(await page.evaluate(() => [glass.scene3d.perfil.tipo, glass.scene3d.perfil.near_mm, glass.scene3d.perfil.distorcao])).toEqual(['holokit', 88.41, [0, 0]]);
    expect(erros).toEqual([]);
  });

  test('mãos no aparelho (🩺 Mãos): Hz, inferência p50/p95, quadros pulados, perdas e comparação A/B, sem imagens', async ({ page }) => {
    await page.addInitScript(() => { // espião: nenhuma imagem da câmera pode ser lida por canvas
      window.__videoLido = 0;
      const d = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (img, ...r) { if (img instanceof HTMLVideoElement) window.__videoLido++; return d.call(this, img, ...r); };
    });
    const { erros } = await abrirApp(page, { camera: true });
    await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 60_000 });
    await page.click('#start-btn');
    await expect(page.locator('#c-maos')).toHaveText(/mão/, { timeout: 20_000 }); // retorno da detecção no topo
    const r = await page.evaluate(() => glass.diag.rodarMaos({ segundos: 1.5, configs: [{ delegate: glass.state.delegate, maos: 2 }, { delegate: glass.state.delegate, maos: 1 }] }));
    expect(r.cancelado).toBeFalsy();
    expect(r.medido).toEqual([]); // automação: tudo simulado
    const [a, b] = r.numeros;
    expect(a.maos).toBe(2); expect(b.maos).toBe(1);
    for (const n of r.numeros) {
      expect(n.hz).toBeGreaterThan(1);
      expect(n.inferP95).toBeGreaterThanOrEqual(n.inferP50);
      expect(n.presenca).toBeGreaterThan(0.5); // a foto tem mãos
    }
    expect(r.simulado.map((i) => i.nome)).toEqual(expect.arrayContaining([expect.stringMatching(/^Mãos · .* · 2 mãos \(atual\)$/), expect.stringMatching(/1 mão$/), 'Câmera']));
    expect(await page.evaluate(() => glass.state.maos)).toBe(2); // volta à configuração de antes
    expect(JSON.stringify(r)).not.toMatch(/data:image|base64/);
    expect(await page.evaluate(() => window.__videoLido)).toBe(0);
    expect(erros).toEqual([]);
  });

  test('autodiagnóstico sem PC: padrão e régua 64 mm, fluidez com p95, sensores, relatório local, cancelamento e nenhuma imagem lida', async ({ page }, info) => {
    // espião: qualquer quadro de <video> desenhado num canvas 2D seria leitura de imagem da câmera
    await page.addInitScript(() => {
      window.__videoLido = 0;
      const d = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (src, ...r) { if (src instanceof HTMLVideoElement) window.__videoLido++; return d.call(this, src, ...r); };
    });
    const { erros } = await abrirApp(page, { camera: true });
    await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 60_000 });
    await page.click('#start-btn');
    await page.evaluate(() => glass.os.abrir('diagnostico'));
    // aperta um botão do app assim que ele estiver desenhado (o app redesenha no quadro seguinte a cada mudança)
    const botao = async (rotulo) => {
      const achar = (r) => glass.os.janelas.find((j) => j.appId === 'diagnostico')?.ui.botoes.find((b) => b.rotulo.includes(r));
      await page.waitForFunction(achar, rotulo);
      await page.evaluate((r) => glass.os.janelas.find((j) => j.appId === 'diagnostico').ui.botoes.find((b) => b.rotulo.includes(r)).acao(), rotulo);
    };
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'diagnostico')?.ui.botoes.length >= 2);

    // 1. padrão estéreo + régua: 64 mm na escala da tela; a resposta do usuário fica no relatório
    await botao('Alinhamento');
    await expect(page.locator('#padrao')).toBeVisible();
    const geo = await page.evaluate(() => glass.diag.geometria);
    expect((geo.regua.x1 - geo.regua.x0) / geo.pxmm).toBeCloseTo(64, 6);
    await page.screenshot({ path: info.outputPath('padrao-64mm.png') });
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'diagnostico').ui.botoes.some((b) => b.rotulo === 'Sim'));
    await botao('Sim');
    await botao('Ocultar');
    await expect(page.locator('#padrao')).toBeHidden();

    // 2. rodar (tempo curto no teste) com o giroscópio "mexendo" por eventos sintéticos: tudo marcado como SIMULADO
    const sensores = setInterval(() => page.evaluate(() => dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: Math.random() * 10, beta: 90, gamma: 0 }))).catch(() => {}), 16);
    const r = await page.evaluate(() => glass.diag.rodar({ fluidezS: 2, sensoresS: 0.5 }));
    clearInterval(sensores);
    expect(r.cancelado).toBeFalsy();
    expect(r.medido).toEqual([]); // em automação nada conta como medido
    const nomes = r.simulado.map((i) => i.nome);
    expect(nomes).toEqual(expect.arrayContaining(['Fluidez (cena real)', 'Tempo de quadro', 'Orientação (giroscópio)', 'Câmera', 'GPU']));
    expect(r.simulado.find((i) => i.nome === 'Tempo de quadro').valor).toMatch(/p95 \d+\.\d ms/);
    expect(r.simulado.find((i) => i.nome === 'Orientação (giroscópio)').valor).toMatch(/\d+ Hz/);
    expect(r.numeros.quadros).toBeGreaterThan(5);
    expect(r).toMatchObject({ imagens: 'nenhuma gravada', regua: 'confere (conferida pelo usuário)', cena: { janelas: 3 } });
    expect(r.temperatura).toMatch(/não medida/);
    expect(JSON.stringify(r)).not.toMatch(/data:image|base64/);

    // 3. cancelar no meio: para na hora e o relatório fica marcado, sem números
    await botao('Rodar');
    await page.waitForFunction(() => glass.diag.estado.rodando);
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'diagnostico').ui.botoes.some((b) => b.rotulo.includes('Cancelar')));
    await botao('Cancelar');
    await page.waitForFunction(() => !glass.diag.estado.rodando, null, { timeout: 2_000 });
    expect(await page.evaluate(() => glass.diag.estado.ultimo)).toMatchObject({ cancelado: true, medido: [], simulado: [] });
    expect(await page.evaluate(() => window.__videoLido)).toBe(0);

    // 4. relatório local: sobrevive a reabrir o app (só neste aparelho)
    await page.reload();
    const salvos = await page.evaluate(() => glass.diag.relatorios());
    expect(salvos.map((x) => !!x.cancelado)).toEqual([true, false]);
    expect(erros).toEqual([]);
  });
});

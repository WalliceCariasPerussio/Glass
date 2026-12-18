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

// Realidade no VR Box: o quadro da câmera traseira a 10 m tem a largura do campo da câmera do aparelho
async function realidadeNoVrBox(page, largura) {
  const { erros } = await abrirApp(page);
  await semCamera(page);
  await page.evaluate(() => { // câmera falsa: um canvas no lugar da traseira; escolher a Realidade no visor liga a câmera
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
    c.getContext('2d').fillRect(0, 0, 64, 36);
    navigator.mediaDevices.getUserMedia = async () => c.captureStream(10);
    glass.setPerfil('vr-direto');
    if (glass.state.stereo) glass.actions.stereo(); // o app Android já abre no headset, antes da câmera falsa
    glass.actions.stereo();
  });
  await expect.poll(() => page.evaluate(() => glass.scene3d.realidade.visible)).toBe(true);
  await page.waitForTimeout(300); // alguns quadros com o vídeo como textura
  expect(await page.evaluate(() => glass.scene3d.realidade.scale.x)).toBeCloseTo(largura, 0);
  await page.evaluate(() => glass.actions.stereo());
  await expect.poll(() => page.evaluate(() => glass.scene3d.realidade.visible)).toBe(false);
  expect(erros).toEqual([]);
}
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
    // Não interromper a inicialização do WASM das mãos com a recarga do layout.
    await expect(page.locator('#start-status')).toHaveText('Pronto.', { timeout: 60_000 });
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
    // no headset o dock é o 3D (a tela não está à mão): olhando em frente fica escondido (não cobre as janelas);
    // olhando para baixo aparece e vem atrás da cabeça
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => glass.os.dock.visible)).toBe(false);
    await page.evaluate(() => glass.scene3d.setHead({ x: Math.sin(-Math.PI / 12), y: 0, z: 0, w: Math.cos(-Math.PI / 12) })); // 30° para baixo
    await expect.poll(() => page.evaluate(() => glass.os.dock.visible)).toBe(true);
    // As duas janelas iniciais ficam sobre o dock. A bandeja não deve cobrir as barras.
    await expect.poll(() => page.evaluate(() => {
      const d = glass.os.dock, topo = d.rotation.x + Math.atan((0.034 * d.scale.x) / 0.85);
      return Math.min(...glass.os.janelas.map((j) => j.v.pitch - Math.atan((j.v.w * j.aspecto / 2 + 0.05) / j.v.dist))) - topo;
    })).toBeGreaterThan(0);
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

  test('visor VR direto (VR Box, números do Cardboard v1): perfil, headset, teste de alinhamento com grade, ajuste da distorção e volta ao HoloKit', async ({ page }, info) => {
    const { erros } = await abrirApp(page);
    await semCamera(page);
    await page.click('#menu-btn');
    await page.click('#menu [data-act="perfil"]');
    await expect(page.locator('#menu [data-act="perfil"]')).toContainText('VR Box');
    await page.click('#menu-btn');
    await page.click('#dock [data-act="stereo"]');
    const perfil = () => page.evaluate(() => ({ tipo: glass.scene3d.perfil.tipo, reflexoes: glass.scene3d.perfil.reflexoes, k: glass.scene3d.perfil.distorcao, fovH: (glass.os.info.fovH * 180) / Math.PI }));
    await expect.poll(() => perfil().then((x) => x.tipo)).toBe('vr-direto');
    const p = await perfil();
    expect(p.reflexoes).toBe(0);
    expect(p.fovH).toBeGreaterThan(45); // maior que os ~37° do HoloKit; aqui a tela simulada (71 mm a 460 ppi) corta para fora
    // teste de alinhamento: padrão no perfil ativo (centros nos eixos das lentes, grade corrigida)
    await page.evaluate(() => { glass.os.abrir('diagnostico'); });
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'diagnostico')?.ui.botoes.some((b) => b.rotulo === 'Alinhamento'));
    await page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'diagnostico').ui.botoes.find((b) => b.rotulo === 'Alinhamento').acao());
    await expect(page.locator('#padrao')).toBeVisible();
    const geo = await page.evaluate(() => glass.diag.geometria);
    expect(geo.tipo).toBe('vr-direto');
    expect((geo.olhos[1].cx - geo.olhos[0].cx) / geo.pxmm).toBeCloseTo(60, 6); // lentes do Cardboard v1
    // ↑ (teclado ou controle Bluetooth) ajusta k1 da distorção; a cena passa a ser desenhada com a correção
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
    await expect.poll(() => perfil().then((x) => x.k[0])).toBeCloseTo(0.48, 6); // 0,441 do Cardboard + 2 × 0,02
    await page.screenshot({ path: info.outputPath('alinhamento-vr-direto.png') });
    await page.evaluate(() => glass.diag.padrao(false));
    await page.waitForTimeout(500); // alguns quadros com o passe de distorção
    await page.screenshot({ path: info.outputPath('headset-vr-direto.png') });
    // controle do VR Box no app Android (o nativo manda o evento): R1/A confirma, R2/B volta (desfaz; sem nada, centraliza)
    expect(await page.evaluate(() => {
      const tipos = [], olhar = glass.os.olhar, confirmar = glass.os.confirmar;
      glass.os.olhar = (t) => tipos.push(t);
      glass.os.confirmar = (id) => tipos.push(`confirmar:${id}`);
      // toque curto (o controle aperta e solta em ~3 ms): vira clique como Espaço/Enter (na barra: começa a mover)
      glassNativo.evento({ tipo: 'controle', botao: 'aperta' });
      glassNativo.evento({ tipo: 'controle', botao: 'solta' });
      Object.assign(glass.os, { olhar, confirmar });
      glass.os.alternarMenu();
      const comMenu = glass.os.menuAberto;
      glassNativo.evento({ tipo: 'controle', botao: 'voltar' }); // fecha o menu
      const semMenu = glass.os.menuAberto;
      glassNativo.evento({ tipo: 'controle', botao: 'voltar' }); // nada por cima: só avisa (o toque que fechou não conta)
      return [tipos, comMenu, semMenu, glass.state.stereo];
    })).toEqual([['down', 'cancel', 'confirmar:olhar'], true, false, true]);
    // IPD pelo app Sistema (no headset a barra de cima só responde a toque)
    await page.evaluate(() => glass.os.abrir('sistema')); // já aberto: só traz para a frente
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'sistema')?.ui.botoes.some((b) => b.rotulo === 'IPD +'));
    expect(await page.evaluate(() => {
      const antes = glass.state.ipd;
      glass.os.janelas.find((j) => j.appId === 'sistema').ui.botoes.find((b) => b.rotulo === 'IPD +').acao();
      return glass.state.ipd - antes;
    })).toBe(1);
    // segurando o R1 (se o controle mandar o segurar): aperta, arrasta com a cabeça e larga onde soltar
    expect(await page.evaluate(async () => {
      const tipos = [], olhar = glass.os.olhar;
      glass.os.olhar = (t) => tipos.push(t);
      glassNativo.evento({ tipo: 'controle', botao: 'aperta' });
      await new Promise((r) => setTimeout(r, 300));
      glassNativo.evento({ tipo: 'controle', botao: 'solta' });
      glass.os.olhar = olhar;
      return tipos;
    })).toEqual(['down', 'up']);
    await page.click('#stereo-bar [data-act="stereo"]');
    await expect(page.locator('body')).not.toHaveClass(/stereo/);
    // reabrir: perfil e ajuste ficam no aparelho
    await page.reload();
    await semCamera(page);
    expect(await page.evaluate(() => [glass.state.perfil, glass.scene3d.perfil.distorcao[0]])).toEqual(['vr-direto', 0.48]);
    // volta ao HoloKit: geometria do CAD e a marca do entalhe
    await page.evaluate(() => glass.setPerfil('holokit'));
    expect(await page.evaluate(() => [glass.scene3d.perfil.tipo, glass.scene3d.perfil.near_mm, glass.scene3d.perfil.distorcao])).toEqual(['holokit', 88.41, [0, 0]]);
    expect(erros).toEqual([]);
  });

  test('Tela do PC no headset: a mira é o mouse do PC e o R1 clica onde se olha', async ({ page }) => {
    const { pc, erros } = await abrirApp(page);
    await semCamera(page);
    pc.online = true;
    await page.evaluate(([base, codigo]) => glassNativo.evento({ tipo: 'parear', base, codigo }), [PC, pc.codigo]);
    await expect(page.locator('#c-pc')).toHaveText('PC ✓', { timeout: 6_000 });
    await page.evaluate(async () => {
      window.eventosPC = []; // o que iria para o mouse do Windows
      const f = window.fetch;
      window.fetch = (u, o) => (String(u).includes('/controle/eventos')
        ? (window.eventosPC.push(...JSON.parse(o.body).eventos), Promise.resolve(new Response('{}'))) : f(u, o));
      window.avisos = []; // o que aparece na pílula 3D
      const aviso = glass.os.aviso;
      glass.os.aviso = (m, ms) => { window.avisos.push(m); return aviso(m, ms); };
      glass.actions.stereo();
      const c = Object.assign(document.createElement('canvas'), { width: 160, height: 90 });
      c.getContext('2d').fillRect(0, 0, 160, 90);
      const v = Object.assign(document.createElement('video'), { muted: true, srcObject: c.captureStream(10) });
      await v.play();
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.setVideo(glass.os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC', yaw: 0, pitch: 0, w: 0.8, dist: 1 }), v);
    });
    await expect.poll(() => page.evaluate(() => window.eventosPC.filter((e) => e.t === 'm').length)).toBeGreaterThan(0);
    const m = await page.evaluate(() => window.eventosPC.findLast((e) => e.t === 'm'));
    expect(m.x).toBeCloseTo(0.5, 1); // olhando para o meio da janela = meio da tela do PC
    expect(m.y).toBeCloseTo(0.5, 1);
    expect(m.j).toBeUndefined(); // tela inteira
    // ajuda no lugar: a mira parada na janela do PC mostra o que o controle faz ali
    await expect.poll(() => page.evaluate(() => window.avisos.some((a) => a.includes('R1 clica no Windows'))), { timeout: 5_000 }).toBe(true);
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao }))); // R1
    await expect.poll(() => page.evaluate(() => window.eventosPC.map((e) => e.t).join(''))).toMatch(/du$/);
    // direcional do controle: rola a janela do PC sob a mira (dentes da rodinha)
    await page.evaluate(() => ['rolar+1', 'rolar+1', 'rolar-1'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    await expect.poll(() => page.evaluate(() => window.eventosPC.filter((e) => e.t === 'w').map((e) => e.d))).toEqual([1, 1, -1]);
    // janela solta do Windows: vai junto qual é (o PC acha onde ela está e a traz para a frente antes do clique)
    await page.evaluate(() => { const j = glass.os.janelas[0]; glass.os.setVideo(Object.assign(glass.os.abrir('pcfonte', { fonte: 'window:42:0', nome: 'Orca', yaw: 0, pitch: 0, w: 0.8, dist: 1 })), j.video); glass.os.fechar(j); });
    await expect.poll(() => page.evaluate(() => window.eventosPC.findLast((e) => e.t === 'm').j)).toBe('window:42:0');
    // lupa (direcional para os lados): 2× centrada onde se olha; o ponto do Windows sob a mira segue o zoom; R2 sai
    await page.evaluate(() => ['zoom+1', 'zoom+1'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    expect(await page.evaluate(() => glass.os.janelas.find((j) => j.fonte === 'window:42:0').lupa?.z)).toBe(2);
    // A abertura ajusta a largura ao visor. Espere o fim do ajuste antes de medir o arco.
    await page.waitForFunction(() => {
      const j = glass.os.janelas.find((x) => x.fonte === 'window:42:0');
      return Math.abs(j.v.w - j.alvo.w) < 0.001 && Math.abs(j.grupo.scale.x - j.s) < 0.001;
    });
    await page.evaluate(() => { // 15% à direita do meio da janela: dentro do miolo, onde a lupa não anda
      const j = glass.os.janelas.find((x) => x.fonte === 'window:42:0'), a = -0.15 * j.v.w * j.s / j.v.dist / 2;
      glass.scene3d.setHead({ x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) });
    });
    await expect.poll(() => page.evaluate(() => window.eventosPC.findLast((e) => e.t === 'm').x), { timeout: 5_000 }).toBeCloseTo(0.575, 1); // 0,5 + 0,15/2
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    expect(await page.evaluate(() => glass.os.comLupa)).toBe(false);
    // arrastar no Windows por dois toques (app PC → Arrastar, só no headset): 1º R1 aperta, a mira arrasta, 2º R1 solta
    await page.evaluate(() => glass.os.abrir('pc'));
    await page.waitForFunction(() => glass.os.janelas.find((j) => j.appId === 'pc')?.ui.botoes.some((b) => b.rotulo === 'Arrastar'));
    await page.evaluate(() => {
      const j = glass.os.janelas.find((x) => x.appId === 'pc');
      j.ui.botoes.find((b) => b.rotulo === 'Arrastar').acao();
      glass.os.fechar(j); // a mira volta para a janela do Windows
      window.eventosPC.length = 0;
    });
    const botoesPC = () => page.evaluate(() => window.eventosPC.map((e) => e.t).filter((t) => t !== 'm').join(''));
    await expect.poll(() => page.evaluate(() => glass.os.olharSobre?.j?.fonte)).toBe('window:42:0'); // a mira pousa de novo no Windows
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    await expect.poll(botoesPC).toBe('d'); // segurando
    // A lupa cobre o lembrete por um instante. O mouse continua segurado até o próximo R1.
    await page.evaluate(() => {
      const aviso = glass.os.raiz.getObjectByName('aviso');
      const ctx = aviso.material.map.image.getContext('2d');
      const escrever = ctx.fillText.bind(ctx);
      window.avisosDesenhados = [];
      ctx.fillText = (s, ...args) => { window.avisosDesenhados.push(s); escrever(s, ...args); };
      glassNativo.evento({ tipo: 'controle', botao: 'zoom+1' });
    });
    await expect.poll(() => page.evaluate(() => window.avisosDesenhados.join(' '))).toMatch(/Lupa.*Arrastando no Windows/);
    expect(await botoesPC()).toBe('d');
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    await expect.poll(botoesPC).toBe('du');
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    // app PC no headset: cartões grandes (miniatura e nome legíveis no VR Box), 4 por página
    await page.evaluate(() => glass.os.abrir('pc'));
    await expect.poll(() => page.evaluate(() => glass.os.janelas.find((j) => j.appId === 'pc')?.ui.botoes.filter((b) => b.h === 226).length)).toBe(2); // Tela inteira + Orca
    expect(erros).toEqual([]);
  });

  // a 10 m, com o campo da câmera traseira do iPhone (principal, 68°): nem ampliada nem pequena
  test('Realidade no VR Box: a câmera traseira aparece dentro dos olhos e some fora do headset', ({ page }) => realidadeNoVrBox(page, 13.5));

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

// Centro do item do dock ou de uma peça da primeira janela (nome da malha).
async function mirarAlvo(page, item) {
  await page.evaluate((id) => {
    const dock = glass.os.dock;
    const alvo = dock.children.find((x) => x.userData.item === id) ?? glass.os.janelas[0].p[id];
    const v = alvo.getWorldPosition(dock.position.clone());
    const yaw = Math.atan2(-v.x, -v.z), pitch = Math.asin(v.y / v.length());
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sx = Math.sin(pitch / 2), cx = Math.cos(pitch / 2);
    glass.scene3d.setHead({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx });
  }, item);
  await expect.poll(() => page.evaluate(() => glass.os.olharSobre?.item ?? glass.os.olharSobre?.parte)).toBe(item.replace(/Hit$/, ''));
}

test.describe('app Glass OS no Android (VR Box + controle)', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A235M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36' });
  // o Chrome do A23 abre a ultra-angular (104,5°)
  test('Realidade no VR Box do Android: quadro do tamanho da ultra-angular', async ({ page, browserName, isMobile }) => {
    test.skip(browserName !== 'chromium' || isMobile, 'motor e ponte são os mesmos em todos os projetos: roda no desktop');
    await realidadeNoVrBox(page, 25.8);
  });
  test('Janelas recupera uma janela do PC encoberta usando R1 e R2', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      const pos = { yaw: 0, pitch: 0, w: 0.6, dist: 1 };
      for (let i = 0; i < 5; i++) {
        glass.os.abrir('pcfonte', { ...pos, nome: 'Documento ' + i, fonte: 'window:' + i + ':0' });
      }
      window.oculta = glass.os.abrir('pcfonte', { ...pos, nome: 'Editor', fonte: 'window:42:0' });
      window.sistema = glass.os.abrir('sistema', { ...pos, dist: 0.95 });
    });
    const apertar = async (nome) => {
      await page.waitForFunction((s) => window.sistema.ui.botoes.some(b => b.rotulo === s), nome);
      // Projetar o centro do botão na superfície cilíndrica e mirar com a cabeça.
      await page.evaluate((s) => {
        const j = window.sistema, b = j.ui.botoes.find(b => b.rotulo === s);
        const r = j.v.dist / j.s, a = ((b.x + b.w / 2) / j.canvas.width - 0.5) * j.v.w / r;
        const y = (0.5 - (b.y + b.h / 2) / j.canvas.height) * j.v.w * j.aspecto;
        const v = j.grupo.localToWorld(j.grupo.position.clone().set(r * Math.sin(a), y, r * (1 - Math.cos(a))));
        const yaw = Math.atan2(-v.x, -v.z) / 2, pitch = Math.asin(v.y / v.length()) / 2;
        glass.scene3d.setHead({ x: Math.cos(yaw) * Math.sin(pitch), y: Math.sin(yaw) * Math.cos(pitch),
          z: -Math.sin(yaw) * Math.sin(pitch), w: Math.cos(yaw) * Math.cos(pitch) });
      }, nome);
      await page.waitForFunction((s) => {
        const h = glass.os.olharSobre;
        if (h?.j?.appId !== 'sistema' || !h.uv) return false;
        const x = h.uv.x * h.j.canvas.width, y = (1 - h.uv.y) * h.j.canvas.height;
        return h.j.ui.botoes.some(b => b.rotulo === s && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      }, nome);
      await page.evaluate(() => ['aperta', 'solta'].forEach(botao => glassNativo.evento({ tipo: 'controle', botao })));
    };
    await apertar('Janelas');
    const primeiraPagina = () => page.waitForFunction(() => window.sistema.ui.botoes.some(b => b.rotulo === 'Documento 0'));
    await primeiraPagina();
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    await apertar('Janelas');
    await primeiraPagina();
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'rolar-1' }));
    await apertar('Editor');
    await page.evaluate(() => glass.scene3d.setHead({ x: 0, y: 0, z: 0, w: 1 }));
    await page.waitForFunction(() => glass.os.olharSobre?.j === window.oculta);
    expect(await page.evaluate(() => glass.os.janelas.length)).toBe(7);
    expect(await page.evaluate(() => glass.os.podeVoltarApp)).toBe(false);
    expect(erros).toEqual([]);
  });
  test('o direcional revela o fim de uma nota longa sem alterar o texto salvo', async ({ page }) => {
    const { erros } = await abrirApp(page);
    const texto = Array.from({ length: 15 }, (_, i) => `Linha ${i + 1}`).join('\n');
    await page.evaluate((nota) => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      localStorage.setItem('glass.notas', JSON.stringify(nota));
      const j = glass.os.abrir('notas', { yaw: 0, pitch: 0, w: 0.4, dist: 1 });
      // Ler o que foi desenhado, inclusive quando a página muda sem trocar a janela.
      const ctx = j.canvas.getContext('2d');
      const limpar = ctx.clearRect.bind(ctx), escrever = ctx.fillText.bind(ctx);
      window.desenhos = [];
      ctx.clearRect = (...args) => { window.desenhos = []; limpar(...args); };
      ctx.fillText = (s, ...args) => { window.desenhos.push(s); escrever(s, ...args); };
    }, texto);
    await page.waitForFunction(() => glass.os.olharSobre?.j?.appId === 'notas' && window.desenhos.includes('Linha 1'));
    expect(await page.evaluate(() => window.desenhos)).not.toContain('Linha 15');
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'rolar-1' }));
    await expect.poll(() => page.evaluate(() => window.desenhos)).toContain('Linha 15');
    expect(await page.evaluate(() => window.desenhos)).not.toContain('Linha 1');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('glass.notas')))).toBe(texto);
    expect(erros).toEqual([]);
  });
  test('direcional percorre as páginas do painel PC sem abrir uma transmissão', async ({ page }) => {
    const { pc, erros } = await abrirApp(page);
    pc.janelas = Array.from({ length: 8 }, (_, i) => ({ id: `window:${40 + i}:0`, nome: `Janela ${i}` }));
    pc.online = true;
    await page.evaluate(([base, codigo]) => {
      glassNativo.evento({ tipo: 'parear', base, codigo });
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('pc', { yaw: 0, pitch: 0, w: 0.45, dist: 1 });
    }, [PC, pc.codigo]);
    await page.waitForFunction(() => glass.os.info.pc.janelas?.length === 8 && glass.os.olharSobre?.j?.appId === 'pc');
    expect(await page.evaluate(() => {
      let t = performance.now();
      performance.now = () => t;
      const mudar = (botao, intervalo = 400) => {
        t += intervalo;
        glassNativo.evento({ tipo: 'controle', botao });
        return glass.os.janelas[0].est.pagina;
      };
      try {
        // Segurar o direcional envia vários eventos para uma única troca de página.
        return [mudar('rolar-1'), mudar('rolar-1', 50), mudar('rolar-1'), mudar('rolar-1'),
          mudar('rolar+1'), mudar('rolar+1'), mudar('rolar+1')];
      } finally { delete performance.now; }
    })).toEqual([1, 1, 2, 2, 1, 0, 0]);
    expect(await page.evaluate(() => glass.os.janelas.map((j) => j.appId))).toEqual(['pc']);
    expect(erros).toEqual([]);
  });
  test('R2 reabre a janela fechada pelo × no mesmo lugar e tamanho, uma vez', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    const antes = await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('calc', { yaw: 0.08, pitch: 0.05, w: 0.3, dist: 1 });
      return glass.os.estado();
    });
    await page.waitForFunction(() => glass.os.janelas[0].grupo.scale.x > 0.999);
    await mirarAlvo(page, 'fecharHit');
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    expect(await page.evaluate(() => [glass.os.janelas.length, glass.os.podeReabrir])).toEqual([0, true]);
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    expect(await page.evaluate(() => glass.os.estado())).toEqual(antes);
    expect(await page.evaluate(() => glass.os.podeReabrir)).toBe(false);
    expect(erros).toEqual([]);
  });
  test('dock indica apps abertos e o direcional ajusta e salva a largura da janela local', async ({ page }) => {
    const { erros } = await abrirApp(page);
    const pontos = () => page.evaluate(() => glass.os.dock.children
      .filter((m) => m.userData.app && m.visible).map((m) => m.userData.app).sort());
    await expect.poll(pontos).toEqual(['relogio', 'sistema']);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('notas', { yaw: 0, pitch: 0, w: 0.2, dist: 1 });
    });
    await expect.poll(pontos).toEqual(['notas']);
    await expect.poll(() => page.evaluate(() => glass.os.olharSobre?.j?.appId)).toBe('notas');
    const botao = (botao) => page.evaluate((botao) => {
      glassNativo.evento({ tipo: 'controle', botao });
      return glass.os.janelas[0].alvo.w;
    }, botao);
    expect(await botao('zoom+1')).toBeCloseTo(0.23);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('glass.os'))?.janelas.find((j) => j.app === 'notas')?.w ?? 0)).toBeCloseTo(0.23);
    expect(await botao('zoom-1')).toBeCloseTo(0.2);
    await page.waitForFunction(() => Math.abs(glass.os.janelas[0].v.w - 0.2) < 0.001);
    await mirarAlvo(page, 'barraHit');
    const semSensor = await page.evaluate(() => {
      const mensagens = [];
      const mostrar = glass.os.aviso;
      glass.os.aviso = (texto, ms) => { mensagens.push(texto); return mostrar(texto, ms); };
      try {
        glass.os.info.mira.sensorT = performance.now() - 1000;
        for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
        return { movendo: !!glass.os.movendo, mensagens };
      } finally { glass.os.aviso = mostrar; }
    });
    expect(semSensor.movendo).toBe(false);
    expect(semSensor.mensagens).toEqual([expect.stringMatching(/sem sensor de movimento/i)]);
    expect(await page.evaluate(() => {
      // setHead simula a orientação, mas o modo mover também exige uma leitura recente.
      glass.os.info.mira.sensorT = performance.now();
      for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
      const movendo = glass.os.movendo?.app;
      // Durante o movimento, outra janela sob a mira não deve receber o ajuste.
      const outra = glass.os.abrir('calc', { yaw: 1, pitch: 0, w: 0.18, dist: 1 });
      glass.os.tamanhoPasso(outra, 1);
      const larguras = glass.os.janelas.map((j) => +j.alvo.w.toFixed(3));
      glass.os.fechar(outra);
      glassNativo.evento({ tipo: 'controle', botao: 'voltar' });
      return [movendo, larguras, glass.os.janelas[0].alvo.w];
    })).toEqual(['notas', [0.23, 0.18], expect.closeTo(0.2)]);
    expect(await page.evaluate(() => glass.os.movendo)).toBeFalsy();
    await page.evaluate(() => glass.os.fechar(glass.os.janelas[0]));
    await expect.poll(pontos).toEqual([]);
    expect(erros).toEqual([]);
  });
  for (const largura of [0.8, 0.25]) test(`ao mover para baixo, a barra da janela de ${largura} m continua ao alcance da mira`, async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.evaluate((w) => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('notas', { yaw: 0, pitch: 0, w, dist: 1 });
      glass.os.info.mira.sensorT = performance.now() + 10000;
    }, largura);
    await page.waitForFunction(() => glass.os.janelas[0].grupo.scale.x > 0.999);
    await mirarAlvo(page, 'barraHit');
    await page.evaluate(() => {
      for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
      const a = -89 * Math.PI / 360;
      glass.scene3d.setHead({ x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    });
    await page.waitForFunction(() => {
      const j = glass.os.janelas[0];
      return j.alvo.pitch < -0.5 && Math.abs(j.v.pitch - j.alvo.pitch) < 0.001;
    }, null, { timeout: 5000 });
    const borda = () => page.evaluate(() => {
      const m = glass.os.janelas[0].p.barraHit;
      const v = m.localToWorld(m.position.clone().set(0, -0.5, 0));
      return Math.atan2(v.y, -v.z) * 180 / Math.PI;
    });
    expect(await borda()).toBeGreaterThanOrEqual(-80.2);
    if (largura === 0.25) {
      await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'zoom+1' }));
      expect(await page.evaluate(() => glass.os.janelas[0].alvo.w)).toBeGreaterThan(largura);
      await page.waitForFunction(() => {
        const j = glass.os.janelas[0];
        return Math.abs(j.v.w - j.alvo.w) < 0.001 && Math.abs(j.v.pitch - j.alvo.pitch) < 0.001;
      });
      expect(await borda()).toBeGreaterThanOrEqual(-80.2);
    }
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    expect(await page.evaluate(() => glass.os.janelas[0].alvo.pitch)).toBeCloseTo(0);
    expect(await page.evaluate(() => glass.os.janelas[0].alvo.w)).toBeCloseTo(largura);
    expect(erros).toEqual([]);
  });
  test('a mira e o desenho concordam quando só as duas janelas mais próximas empatam', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      for (const [i, app] of ['relogio', 'notas', 'calc'].entries()) {
        glass.os.abrir(app, { yaw: 0, pitch: 0, w: 0.3, dist: 0.84 + i * 0.0007 });
      }
    });
    await page.waitForFunction(() => glass.os.janelas.every((j) => j.grupo.scale.x > 0.999));
    await expect.poll(() => page.evaluate(() => {
      const topo = [...glass.os.janelas].sort((a, b) => b.grupo.renderOrder - a.grupo.renderOrder)[0];
      return [topo.appId, glass.os.olharSobre?.j?.appId];
    })).toEqual(['notas', 'notas']);
    expect(erros).toEqual([]);
  });
  test('na pilha de seis janelas, a mira acerta o app trazido à frente', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      for (const app of ['relogio', 'calc', 'notas', 'mundos', 'pc', 'sistema']) glass.os.abrir(app);
    });
    const verificarTopo = async (app) => {
      await page.waitForFunction(() => glass.os.janelas.length === 6 && glass.os.janelas.every((j) => Math.abs(j.v.dist - j.alvo.dist) < 0.0001));
      await expect.poll(() => page.evaluate(() => {
        const topo = [...glass.os.janelas].sort((a, b) => b.grupo.renderOrder - a.grupo.renderOrder)[0];
        return [topo.appId, glass.os.olharSobre?.j?.appId];
      })).toEqual([app, app]);
    };
    for (const app of ['sistema', 'relogio', 'pc', 'notas']) {
      await page.evaluate((id) => glass.os.abrir(id), app);
      await verificarTopo(app);
    }
    await page.evaluate(() => glass.os.salvarAgora());
    await page.reload();
    await page.waitForFunction(() => window.glass?.os.info.headset);
    await verificarTopo('notas');
    expect(erros).toEqual([]);
  });
  test('duplo R2 com janelas opostas traz uma à vista sem desfazer a disposição', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    const [primeira, segunda] = await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('notas', { yaw: 0, pitch: 0, w: 0.3, dist: 1 });
      glass.os.abrir('calc', { yaw: Math.PI, pitch: 0, w: 0.3, dist: 1 });
      const centralizar = () => {
        for (let i = 0; i < 2; i++) glassNativo.evento({ tipo: 'controle', botao: 'voltar' });
        return glass.os.janelas.map(({ alvo }) => Math.atan2(Math.sin(alvo.yaw), Math.cos(alvo.yaw)));
      };
      return [centralizar(), centralizar()];
    });
    expect(Math.min(...primeira.map(Math.abs))).toBeLessThan(0.1);
    expect(Math.cos(primeira[0] - primeira[1])).toBeCloseTo(-1, 5);
    expect(Math.cos(segunda[0] - primeira[0])).toBeCloseTo(1, 5);
    expect(erros).toEqual([]);
  });
  test('uma janela baixa atrás da cabeça não força o dock a ficar lá embaixo', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      glass.os.abrir('notas', { yaw: 0, pitch: -0.35, w: 0.4, dist: 1 });
      const a = -Math.PI / 9;
      glass.scene3d.setHead({ x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    });
    const altura = () => page.evaluate(() => glass.os.dock.rotation.x * 180 / Math.PI);
    await expect.poll(altura).toBeLessThan(-32);
    await page.evaluate(() => {
      const a = -Math.PI / 9;
      glass.scene3d.setHead({ x: 0, y: Math.cos(a), z: -Math.sin(a), w: 0 });
    });
    await expect.poll(() => page.evaluate(() => glass.os.dock.position.z)).toBeGreaterThan(0.4);
    await expect.poll(altura).toBeGreaterThan(-24);
    expect(erros).toEqual([]);
  });
  test('o dock continua acessível com uma janela grande na altura mínima da bandeja', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      const pitch = -40 * Math.PI / 180;
      glass.os.abrir('notas', { yaw: 0, pitch, w: 0.8, dist: 1 });
      glass.scene3d.setHead({ x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) });
    });
    await page.waitForFunction(() => glass.os.dock.rotation.x < -0.69, null, { timeout: 5000 });
    await mirarAlvo(page, 'pc');
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    await expect.poll(() => page.evaluate(() => [glass.os.dock.visible, glass.os.olharSobre?.j?.appId])).toEqual([false, 'notas']);
    await page.evaluate(() => glass.scene3d.setHead({ x: 0, y: 0, z: 0, w: 1 }));
    await page.waitForFunction(() => !glass.os.olharSobre);
    await mirarAlvo(page, 'pc');
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    await expect.poll(() => page.evaluate(() => glass.os.janelas.map((j) => j.appId))).toContain('pc');
    expect(erros).toEqual([]);
  });
  test('R1 entre os ícones orienta a mirar um app sem abrir nada', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await page.evaluate(() => {
      for (const j of [...glass.os.janelas]) glass.os.fechar(j);
      const a = -Math.PI / 9;
      glass.scene3d.setHead({ x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    });
    await page.waitForFunction(() => glass.os.dock.visible && Math.abs(glass.os.dock.rotation.x + 22 * Math.PI / 180) < 0.001);
    await page.evaluate(() => {
      const dock = glass.os.dock;
      const [a, b] = dock.children.filter((m) => ['calc', 'notas'].includes(m.userData.item));
      const v = dock.localToWorld(a.position.clone().lerp(b.position, 0.5));
      const yaw = Math.atan2(-v.x, -v.z) / 2, pitch = Math.asin(v.y / v.length()) / 2;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
      glass.scene3d.setHead({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx });
    });
    await page.waitForFunction(() => glass.os.miraNaBandeja && !glass.os.olharSobre, null, { timeout: 5000 });
    expect(await page.evaluate(() => {
      const original = glass.os.aviso;
      let texto;
      glass.os.aviso = (s) => { texto = s; };
      try {
        for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
        return [texto, glass.os.janelas.length];
      } finally { glass.os.aviso = original; }
    })).toEqual([expect.stringMatching(/mire um ícone/i), 0]);
    expect(erros).toEqual([]);
  });
  test('no cinema, as dicas explicam o tamanho fixo e como voltar às janelas', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    await page.evaluate(() => {
      window.dicasCinema = [];
      const mostrar = glass.os.aviso;
      glass.os.aviso = (texto, ms) => { window.dicasCinema.push(texto); return mostrar(texto, ms); };
      glass.os.alternarCinema(glass.os.janelas[0]);
    });
    await page.waitForFunction(() => glass.os.cinema && glass.os.olharSobre?.parte === 'conteudo');
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'zoom+1' }));
    expect(await page.evaluate(() => window.dicasCinema.at(-1))).toMatch(/tamanho.*fixo/i);
    await page.evaluate(() => {
      const a = -40 * Math.PI / 180;
      glass.scene3d.setHead({ x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    });
    await page.waitForFunction(() => !glass.os.olharSobre && !glass.os.dock.visible);
    await page.evaluate(() => {
      for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
    });
    expect(await page.evaluate(() => window.dicasCinema.at(-1))).toMatch(/R2.*volta/i);
    await page.evaluate(() => glassNativo.evento({ tipo: 'controle', botao: 'voltar' }));
    expect(await page.evaluate(() => glass.os.cinema)).toBe(false);
    expect(erros).toEqual([]);
  });
  test('olhando abaixo do dock, a ajuda do R1 fica perto da mira e aparece só duas vezes', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    await page.evaluate(() => {
      const a = -40 * Math.PI / 180;
      glass.scene3d.setHead({ x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) });
    });
    await page.waitForFunction(() => glass.os.dock.visible && !glass.os.olharSobre);
    expect(await page.evaluate(() => {
      const mensagens = [];
      const mostrar = glass.os.aviso;
      glass.os.aviso = (texto, ms) => { mensagens.push(texto); return mostrar(texto, ms); };
      try {
        for (let i = 0; i < 3; i++) {
          for (const botao of ['aperta', 'solta']) glassNativo.evento({ tipo: 'controle', botao });
        }
      } finally { glass.os.aviso = mostrar; }
      return mensagens.filter((s) => s.includes('Nada na mira')).length;
    })).toBe(2);
    await expect.poll(() => page.evaluate(() => {
      const aviso = glass.os.raiz.getObjectByName('aviso');
      const a = -80 * Math.PI / 180;
      const olhar = aviso.position.clone().set(0, Math.sin(a), -Math.cos(a));
      return aviso.visible ? aviso.position.angleTo(olhar) * 180 / Math.PI : 180;
    })).toBeLessThan(12);
    expect(erros).toEqual([]);
  });
  test('o foco do dock acompanha a mira sem abrir apps nem deixar o item anterior ampliado', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect.poll(() => page.evaluate(() => glass.os.info.headset)).toBe(true);
    const janelas = () => page.evaluate(() => glass.os.janelas.map((j) => j.appId));
    const iniciais = await janelas();
    await page.evaluate(() => {
      window.dicasDock = [];
      const mostrar = glass.os.aviso;
      glass.os.aviso = (texto, ms) => { window.dicasDock.push(texto); return mostrar(texto, ms); };
    });
    const ampliados = () => page.evaluate(() => glass.os.dock.children
      .filter((m) => m.userData.item && m.visible && m.userData.s > 1.1)
      .map((m) => m.userData.item));
    const foco = (item) => page.evaluate((id) => glass.os.dock.children
      .filter((m) => m.visible && m.userData.parte === 'dock')
      .every((m) => !id || m.userData.item === id ? m.material.opacity > 0.95 : m.material.opacity < 0.55), item);
    for (const item of ['#realidade', '#frente', '#mira']) {
      await mirarAlvo(page, item);
      await expect.poll(ampliados).toEqual([item]);
      await expect.poll(() => foco(item)).toBe(true);
      const acao = { '#realidade': /voltar ao mundo/i, '#frente': /janelas para a frente/i, '#mira': /pausar a mira/i };
      await expect.poll(() => page.evaluate(() => window.dicasDock.at(-1) ?? '')).toMatch(acao[item]);
    }
    await page.evaluate(() => glass.scene3d.setHead({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }));
    await expect.poll(ampliados).toEqual([]);
    await expect.poll(() => foco(null)).toBe(true);
    expect(await janelas()).toEqual(iniciais);
    expect(erros).toEqual([]);
  });
  test('sair e entrar no headset interrompe o duplo R2', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect(page.locator('body')).toHaveClass(/stereo/);
    expect(await page.evaluate(() => {
      const original = glass.os.trazerFrente;
      let n = 0;
      const voltar = () => glassNativo.evento({ tipo: 'controle', botao: 'voltar' });
      performance.now = () => 2000;
      try {
        voltar();
        document.querySelector('#stereo-bar [data-act="stereo"]').click();
        const saiu = !glass.state.stereo;
        document.querySelector('#dock [data-act="stereo"]').click();
        glass.os.trazerFrente = () => { n++; };
        voltar();
        const primeiro = n;
        voltar();
        return [saiu, glass.state.stereo, primeiro, n];
      } finally {
        glass.os.trazerFrente = original;
        delete performance.now;
      }
    })).toEqual([true, true, 0, 1]);
    expect(erros).toEqual([]);
  });
  test('sem vídeo do PC, o headset desenha localmente desde o primeiro quadro', async ({ page }) => {
    const { erros } = await abrirApp(page);
    await expect(page.locator('body')).toHaveClass(/stereo/);
    expect(await page.evaluate(async () => {
      const relogio = Object.getOwnPropertyDescriptor(performance, 'now');
      Object.defineProperty(performance, 'now', { configurable: true, value: () => 100 });
      try {
        await new Promise(requestAnimationFrame);
        return document.querySelector('#remoto').classList.contains('vivo');
      } finally {
        if (relogio) Object.defineProperty(performance, 'now', relogio);
        else delete performance.now;
      }
    })).toBe(false);
    expect(erros).toEqual([]);
  });
  test('o headset é o padrão: abre direto nele, com o perfil do VR Box, sem a tela inicial; Sair volta à tela única', async ({ page }) => {
    const { ponte, erros } = await abrirApp(page);
    await expect(page.locator('body')).toHaveClass(/stereo/);
    await expect(page.locator('#start')).toBeHidden();
    await expect.poll(() => page.evaluate(() => [glass.state.perfil, glass.state.stereo, glass.os.info.headset])).toEqual(['vr-direto', true, true]);
    expect(ponte.msgs).toContain('paisagem'); // trava na horizontal (o nativo usa isso para saber que está no headset)
    // dock: o item Realidade alterna câmera ⇄ mundo com um toque do controle (mira da cabeça sobre ele)
    await mirarAlvo(page, '#realidade');
    // Minimizar entre apertar e soltar não deve ativar o item sob a mira.
    await page.evaluate(() => {
      window.simularPausa = () => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        try { document.dispatchEvent(new Event('visibilitychange')); }
        finally { delete document.hidden; }
        document.dispatchEvent(new Event('visibilitychange'));
      };
      glassNativo.evento({ tipo: 'controle', botao: 'aperta' });
      window.simularPausa();
      glassNativo.evento({ tipo: 'controle', botao: 'solta' });
    });
    expect(await page.evaluate(() => glass.state.mundo)).toBeFalsy();
    await page.evaluate(() => ['aperta', 'solta'].forEach((botao) => glassNativo.evento({ tipo: 'controle', botao })));
    await expect.poll(() => page.evaluate(() => glass.state.mundo)).toBeTruthy(); // começou na Realidade: foi para um mundo
    // R2 sem nada para desfazer: um toque só avisa; dois seguidos (menos de 700 ms, nada entre eles) centralizam
    await page.evaluate(() => glass.scene3d.setHead({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 })); // olha o céu: o R1 abaixo não clica em nada
    await expect.poll(() => page.evaluate(() => glass.os.olharSobre)).toBeNull();
    expect(await page.evaluate(() => {
      let n = 0, t = 100; // relógio simulado, começando como app recém-aberto (abaixo do prazo)
      const f = glass.os.trazerFrente, contagens = [];
      const botoes = (...bs) => bs.forEach((botao) => glassNativo.evento({ tipo: 'controle', botao }));
      const R2 = () => botoes('voltar');
      glass.os.trazerFrente = (...a) => { n++; return f(...a); };
      performance.now = () => t; // propriedade própria por cima de Performance.prototype.now; o finally a apaga
      try {
        R2(); contagens.push(n); // 1º R2 do app só avisa: não vira duplo contra um "toque" no instante 0
        t += 50; glass.os.alternarMenu(); R2(); // fecha o menu
        t += 50; R2(); contagens.push(n); // logo depois: o toque que desfez não conta para o duplo
        t += 699; R2(); contagens.push(n); // 699 ms depois, sem nada por cima: centraliza
        t += 100; R2(); t += 700; R2(); contagens.push(n); // 700 ms já é tarde: só avisa (e vira o novo 1º)
        t += 50; botoes('aperta', 'solta'); t += 50; R2(); contagens.push(n); // R1 entre os dois desarma o 1º
        t += 50; botoes('rolar+1'); t += 50; R2(); contagens.push(n); // direcional também
        t += 50; botoes('zoom-1'); t += 50; R2(); contagens.push(n);
        t += 100; R2(); contagens.push(n); // e dois R2 seguidos voltam a centralizar
        t += 50; R2(); window.simularPausa(); t += 50; R2(); contagens.push(n);
      } finally { delete performance.now; glass.os.trazerFrente = f; }
      return [...contagens, Object.hasOwn(performance, 'now')];
    })).toEqual([0, 0, 1, 1, 1, 1, 1, 2, 2, false]);
    await page.click('#stereo-bar [data-act="stereo"]');
    await expect(page.locator('body')).not.toHaveClass(/stereo/);
    expect(erros).toEqual([]);
  });
});

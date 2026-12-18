import test from 'node:test';
import assert from 'node:assert/strict';
import { OS, trazerFrente, deltaFrente, rumoLivre, larguraPadrao, larguraCinema, meiaAng, angulos, difAng, curvar, dicaR1, tipoDica, larguraPasso, lugarArrastado, fundoControles, pisoPitch, larguraProporcional, reabrivel, createOS } from '../src/os.js';
import { PlaneGeometry, Scene, Quaternion, Euler, Vector3, Ray } from 'three';
import { calcular, APPS, quebrarLinhas, reticenciasMeio, alvoTiro } from '../src/apps.js';
import optica from '../hardware/optica.json' with { type: 'json' };
import { SEGUIR } from '../src/acompanhar.js';
import { PERM } from '../src/permanencia.js';

const G = (g) => (g * Math.PI) / 180;
const graus = (r) => (r * 180) / Math.PI;

test('Glass OS: centro inicial 5° abaixo dos olhos (Android XR) e janela adaptada ao campo de visão real', () => {
  assert.equal(Math.round(graus(OS.PITCH_INICIAL)), -5);
  // headset caseiro: FOV horizontal vem da óptica impressa (viewport 58,4 mm a ~88 mm): ~37°
  const fovH = 2 * Math.atan(optica.viewport_mm[0] / 2 / optica.near_mm), fovV = 2 * Math.atan(optica.viewport_mm[1] / 2 / optica.near_mm);
  const w = larguraPadrao({ h: fovH, v: fovV }, 9 / 16);
  assert.ok(graus(2 * Math.atan(w / 2)) < graus(fovH) * 0.65, 'a janela cabe com folga no FOV do headset');
  assert.ok(w > 0.3, 'e não fica minúscula');
  assert.ok(larguraPadrao({ h: G(100), v: G(100) }) < 2 * Math.tan(G(20.1)), 'em telas largas o limite é 40°');
  assert.ok(larguraPadrao({ h: G(100), v: G(100) }, 9 / 16, 1, true) > 2 * Math.tan(G(24.9)), 'no headset, 50° para ler no VR Box');
  const alta = larguraPadrao({ h: G(85), v: G(60) }, 4 / 3); // calculadora (em pé) com o celular deitado
  assert.ok(graus(2 * Math.atan((alta * 4) / 3 / 2)) <= 24.01, 'janela alta também cabe na vertical, acima do dock');
  const c = larguraCinema({ h: fovH, v: G(30) }, 9 / 16);
  assert.ok(graus(c) <= graus(fovH) * 0.921 + 1e-9 && graus(2 * Math.atan((c * 9) / 16 / 2)) <= 30 - 12 + 0.01, 'cinema cabe no FOV com folga para a barra');
  assert.ok(c > w * 1.3, 'e é bem maior que a janela normal');
});

test('Glass OS: segunda janela abre ao lado, sem sobrepor', () => {
  const a = { yaw: 0, pitch: OS.PITCH_INICIAL, w: 0.4, dist: 1 };
  const y = rumoLivre([a], 0, OS.PITCH_INICIAL, meiaAng(a));
  assert.ok(y < 0, 'à direita (rumo negativo)');
  assert.ok(Math.abs(difAng(y, a.yaw)) >= 2 * meiaAng(a) + OS.GAP - 1e-9);
  const b = { ...a, yaw: y };
  const y3 = rumoLivre([a, b], 0, OS.PITCH_INICIAL, meiaAng(a));
  assert.ok(y3 < y, 'a terceira vai depois da segunda');
});

test('Glass OS: "trazer tudo à frente" mantém as posições relativas', () => {
  const js = [{ yaw: G(170), pitch: G(10), w: 0.4, dist: 1 }, { yaw: G(-160), pitch: G(-20), w: 0.5, dist: 1 }];
  const n = trazerFrente(js, G(30));
  assert.ok(Math.abs(graus(difAng(n[1].yaw, n[0].yaw)) - graus(difAng(js[1].yaw, js[0].yaw))) < 1e-6, 'mesma distância angular');
  assert.ok(Math.abs(graus(n[1].pitch - n[0].pitch) + 30) < 1e-6);
  const meio = Math.atan2(Math.sin(n[0].yaw) + Math.sin(n[1].yaw), Math.cos(n[0].yaw) + Math.cos(n[1].yaw));
  assert.ok(Math.abs(graus(difAng(meio, G(30)))) < 1e-6, 'o centro do conjunto vai para onde a cabeça aponta');
  assert.ok(Math.abs(graus((n[0].pitch + n[1].pitch) / 2 - OS.PITCH_INICIAL)) < 1e-6);
  assert.deepEqual(n.map((j) => j.w), [0.4, 0.5]);
});

test('Glass OS: À frente com janelas em volta (par oposto, simétricas) traz a mais perto da vista, sem vazio; repetir não mexe', () => {
  const J = (y, p = -5, w = 0.86) => ({ yaw: G(y), pitch: G(p), w, dist: 1 }); // ~50° de largura, como no headset
  const igual = (a, b) => Math.abs(difAng(a, b)) < 1e-9;
  // [janelas, para onde se olha, a que deve vir para a frente]. Antes: o par oposto ia a ±90° (nada à vista) e meio
  // grau a mais ou a menos (179,5° × 180,5°) virava o resultado em 180°
  for (const [js, yaw, perto] of [[[J(0), J(180)], G(10), 0], [[J(0), J(179.5)], G(170), 1], [[J(0), J(180.5)], G(170), 1],
    [[J(0), J(120), J(240)], G(-100), 2], [[J(0), J(150)], 0, 0],
    // quatro em cruz, largas (o vão nunca passa de 20°): só a soma ~0 denuncia o centro ao acaso
    [[J(0, -5, 1), J(90, -5, 1), J(180, -5, 1), J(270, -5, 1)], G(10), 0]]) {
    const n = trazerFrente(js, yaw);
    assert.ok(igual(n[perto].yaw, yaw), `${js.map((j) => graus(j.yaw))}: a janela mais perto de onde se olha vem para a frente`);
    for (let i = 1; i < js.length; i++) assert.ok(igual(n[i].yaw - n[0].yaw, js[i].yaw - js[0].yaw), 'mesmas posições entre elas');
    assert.ok(Math.abs(deltaFrente(n, yaw).dy) < 1e-9, 'a 2ª chamada não mexe');
  }
  // o centro do conjunto continua valendo quando cai numa janela ou no vão normal entre elas (layout lado a lado, panorama)
  for (const js of [[J(0), J(53)], [J(0), J(50), J(100), J(150), J(200)], [J(0), J(55), J(180)]]) {
    const centro = Math.atan2(js.reduce((a, j) => a + Math.sin(j.yaw), 0), js.reduce((a, j) => a + Math.cos(j.yaw), 0));
    assert.ok(igual(deltaFrente(js, G(30)).dy, G(30) - centro));
  }
  // trava de ±70°: antes cada chamada mexia de novo (36,7° → 28,9° → 26,3° → 25,4°); agora chega na 1ª e fica
  const n1 = trazerFrente([J(0, 60), J(55, 65), J(-55, -70)], 0), n2 = trazerFrente(n1, 0);
  assert.ok(Math.abs(graus(n1.reduce((a, j) => a + j.pitch, 0) / 3) + 5) < 1e-6, 'média a −5°');
  assert.ok(Math.abs(graus(n1[1].pitch - n1[0].pitch) - 5) < 1e-6, 'as que não travam mantêm a distância');
  assert.deepEqual(n2.map((j) => graus(j.pitch).toFixed(6)), n1.map((j) => graus(j.pitch).toFixed(6)));
});

test('Glass OS: rumo/inclinação de uma direção', () => {
  const a = angulos({ x: -Math.sin(G(30)), y: 0, z: -Math.cos(G(30)) });
  assert.ok(Math.abs(graus(a.yaw) - 30) < 1e-9 && Math.abs(a.pitch) < 1e-9);
});

test('Calculadora: contas encadeadas, vírgula, apagar e divisão por zero', () => {
  const e = { tela: '0', acc: null, op: null, novo: true };
  for (const t of ['1', '2', '+', '3', '×', '2', '=']) calcular(e, t);
  assert.equal(e.tela, '30'); // (12 + 3) × 2, como uma calculadora comum
  for (const t of ['C', '0', ',', '5', '+', '0', ',', '2', '5', '=']) calcular(e, t);
  assert.equal(e.tela, '0,75');
  for (const t of ['C', '9', '9', '⌫', '÷', '0', '=']) calcular(e, t);
  assert.equal(e.tela, 'Erro');
});

test('Glass OS: alvos da moldura grandes para a mira da cabeça e o Acompanhar deixa a linha de baixo à vista', () => {
  assert.ok(OS.ALVO >= 2 * Math.tan((3 * Math.PI) / 360) * OS.DIST, 'alvo com pelo menos 3° a 1 m');
  assert.ok(Math.abs(SEGUIR.BAIXO - (OS.BARRA_Y + OS.ALVO / 2)) < 1e-9);
});

test('Glass OS: janela curva em volta da cabeça: todo ponto à mesma distância, arco com a largura da janela', () => {
  const geo = new PlaneGeometry(1, 1, 32, 1), w = 1.2, h = 0.7, R = 1;
  curvar(geo, w, R);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * w, z = pos.getZ(i); // escala (w, h, 1) da malha; a cabeça fica em (0, 0, R); float32: ~1e-7
    assert.ok(Math.abs(Math.hypot(x, z - R) - R) < 1e-6, 'no cilindro de raio R');
    assert.ok(Math.abs(Math.atan2(x, R - z) * R - (uv.getX(i) - 0.5) * w) < 1e-6, 'o conteúdo segue o arco');
    assert.ok(Math.abs(pos.getY(i) - (uv.getY(i) - 0.5)) < 1e-6);
    const b = geo.boundingSphere, d = Math.hypot(pos.getX(i) - b.center.x, pos.getY(i) - b.center.y, z - b.center.z);
    assert.ok(d <= b.radius + 1e-6, 'esfera refeita depois de curvar: a mira acerta as pontas');
  }
});

test('Glass OS: a dica do R1 diz a ação e o app sob a mira (dock por estado, moldura com o nome, conteúdo local sem dica)', () => {
  const j = { app: APPS.relogio, seguir: null };
  assert.equal(dicaR1({ parte: 'fechar', j }), 'R1: fechar Relógio');
  assert.equal(dicaR1({ parte: 'barra', j: { ...j, nome: 'Bloco de notas' } }), 'R1: mover Bloco de notas · ←→ tamanho', 'janela do PC: nome da janela do Windows');
  assert.equal(dicaR1({ parte: 'cantoD', j }), 'R1: mudar o tamanho de Relógio');
  assert.match(dicaR1({ parte: 'seguir', j: { ...j, seguir: {} } }), /para de acompanhar/);
  assert.equal(dicaR1({ parte: 'cinema', j }, { cinema: true }), 'R1: sair da tela grande');
  assert.equal(dicaR1({ parte: 'barra', j }, { cinema: true }), 'R1: mover Relógio (sai da tela grande)', 'no cinema o ←→ não muda o tamanho');
  assert.equal(dicaR1({ parte: 'dock', item: 'notas' }), 'R1: abrir Notas');
  assert.equal(dicaR1({ parte: 'dock', item: 'notas' }, { aberto: (id) => id === 'notas' }), 'R1: trazer Notas');
  assert.equal(dicaR1({ parte: 'dock', item: '#realidade' }, { mundo: true }), 'R1: ver a sala pela câmera');
  assert.equal(dicaR1({ parte: 'dock', item: '#realidade' }), 'R1: voltar ao mundo');
  assert.equal(dicaR1({ parte: 'dock', item: '#mira' }, { pausada: true }), 'R1: retomar a mira');
  assert.equal(dicaR1({ parte: 'conteudo', j }), null, 'os botões do app já se mostram');
  assert.match(dicaR1({ parte: 'conteudo', j: { ...j, video: {} } }), /R1 clica no Windows/);
  for (const h of [null, { parte: 'menu', item: 'notas' }, { parte: 'confirmar', item: '#confirmar' }]) assert.equal(dicaR1(h), null);
  assert.ok(OS.DOCK_APAGADO > 0.3 && OS.DOCK_APAGADO < 0.7, 'fora do foco ainda legível, mas claramente atrás');
});

test('Glass OS: direcional para os lados muda o tamanho em passos, sem passar do campo de visão nem do mínimo', () => {
  const max = larguraCinema({ h: G(80), v: G(60) }, 9 / 16);
  assert.ok(Math.abs(larguraPasso(larguraPasso(0.8, 1, max), -1, max) - 0.8) < 1e-9, 'um passo e volta: mesmo tamanho');
  assert.ok(larguraPasso(0.8, 1, max) > 0.8 && larguraPasso(0.8, -1, max) < 0.8);
  let w = 0.8;
  for (let i = 0; i < 30; i++) w = larguraPasso(w, 1, max);
  assert.equal(w, max, 'para no que cabe na vista');
  for (let i = 0; i < 60; i++) w = larguraPasso(w, -1, max);
  assert.equal(w, 0.12, 'e no mínimo dos cantos');
  assert.equal(larguraPasso(2.5, 1, max), 2.5, 'maior que a vista (pelos cantos): não cresce nem encolhe sozinha');
  assert.ok(larguraPasso(2.5, -1, max) < 2.5, 'mas diminui');
});

test('Glass OS: arrastar e redimensionar (pinça, R1, mira) usam a mesma conta e os mesmos limites', () => {
  const v0 = { yaw: G(170), pitch: 0 };
  const l = lugarArrastado(v0, { yaw: G(170), pitch: 0 }, { yaw: G(-170), pitch: G(10) });
  assert.ok(Math.abs(graus(difAng(l.yaw, v0.yaw)) - 20) < 1e-9, 'passa de 180° sem dar a volta pelo outro lado');
  assert.ok(Math.abs(graus(l.pitch) - 10) < 1e-9);
  assert.equal(lugarArrastado(v0, { yaw: 0, pitch: 0 }, { yaw: 0, pitch: G(89) }).pitch, OS.PITCH_MAX, 'não passa de 70° para cima');
  assert.equal(lugarArrastado(v0, { yaw: 0, pitch: 0 }, { yaw: 0, pitch: G(-89) }).pitch, -OS.PITCH_MAX);
  // descendo: a borda de baixo da barra para a −80° (passando do nadir ela fica atrás da cabeça)
  const Q = { aspecto: 1 }, a0 = { yaw: 0, pitch: 0 };
  const desce = (v, dp, agora = v) => lugarArrastado(v, a0, { yaw: 0, pitch: dp }, pisoPitch(Q, v, agora));
  const borda = (v, p) => graus(p - fundoControles(Q, v));
  const notas = { yaw: 0, pitch: G(-5), w: 0.86, dist: 1 };
  assert.ok(Math.abs(borda(notas, desce(notas, G(-89)).pitch) + 80) < 1e-9, 'Notas: barra a −80° (antes ia a −96°)');
  const peq = { yaw: 0, pitch: 0, w: OS.W_MIN, dist: 1 };
  assert.equal(lugarArrastado(peq, a0, { yaw: 0, pitch: G(-89) }, pisoPitch({ aspecto: 9 / 16 }, peq, peq)).pitch, -OS.PITCH_MAX, 'pequena: vale o limite do centro (−70°)');
  const grande = { yaw: 0, pitch: G(-5), w: OS.W_MAX, dist: 1 };
  assert.ok(Math.abs(borda(grande, desce(grande, G(-60)).pitch) + 80) < 1e-9, `muito grande (2,5 m): o centro para em ${(graus(fundoControles(Q, grande)) - 80).toFixed(1)}°`);
  // já mais baixa que o limite (layout antigo): pegar não pula; sobe normal e não desce mais que o começo
  const baixa = { ...grande, pitch: G(-40) };
  assert.ok(Math.abs(desce(baixa, 0).pitch - baixa.pitch) < 1e-12);
  assert.ok(Math.abs(desce(baixa, G(-10)).pitch - baixa.pitch) < 1e-12);
  assert.ok(Math.abs(graus(desce(baixa, G(10)).pitch) + 30) < 1e-9);
  assert.equal(desce(notas, G(89)).pitch, OS.PITCH_MAX, 'para cima continua 70°');
  // o piso usa a largura de agora: cresceu no meio do gesto (←→), o centro sobe e a borda fica em −80°
  const maior = { ...notas, w: 0.86 * 1.15 };
  assert.ok(Math.abs(borda(maior, desce(notas, G(-89), maior).pitch) + 80) < 1e-9);
  assert.equal(larguraProporcional(0.8, 2, 2), 0.8, 'sem mexer, mesmo tamanho');
  assert.ok(Math.abs(larguraProporcional(0.8, 2, 3) - 1.2) < 1e-12);
  assert.equal(larguraProporcional(0.8, 1, 100), OS.W_MAX);
  assert.equal(larguraProporcional(0.8, 100, 1), OS.W_MIN);
});

test('Glass OS: o R2 reabre a janela fechada pelo × só dentro do prazo e se ela não voltou por outro caminho', () => {
  const f = { app: 'notas', fonte: undefined, t: 1000, yaw: 0.3 };
  assert.equal(reabrivel(f, 1000 + OS.REABRIR_MS - 1, []), true);
  assert.equal(reabrivel(f, 1000 + OS.REABRIR_MS, []), false, 'passou o prazo: o R2 volta a centralizar');
  assert.equal(reabrivel(f, 1500, [{ appId: 'notas' }]), false, 'reaberta pelo dock: não duplica');
  assert.equal(reabrivel(f, 1500, [{ appId: 'pcfonte', fonte: 'tela' }]), true);
  assert.equal(reabrivel({ app: 'pcfonte', fonte: 'tela', t: 0 }, 10, [{ appId: 'pcfonte', fonte: 'window:1:0' }]), true, 'outra janela do PC não conta');
  assert.equal(reabrivel(null, 0, []), false);
});

// O Glass OS inteiro no Node: canvas 2D e armazenamento falsos (o desenho não importa aqui, só o estado)
function osDeTeste() {
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (t) => ({ width: String(t).length * 10 }) : () => ctx), set: (o, k, v) => { o[k] = v; return true; } });
  const mem = new Map();
  for (const [k, value] of Object.entries({
    Path2D: class {},
    document: { createElement: () => ({ width: 1, height: 1, getContext: () => ctx, style: {} }) },
    localStorage: { getItem: (x) => mem.get(x) ?? null, setItem: (x, v) => mem.set(x, String(v)), removeItem: (x) => mem.delete(x) },
  })) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const acoes = []; // nomes das ações; acoes.arg: argumento da última (ex.: o salvar do Editar das Notas)
  const os = createOS(new Scene(), { aoAcao: (n, a) => { acoes.push(n); acoes.arg = a; } });
  os.info.headset = true;
  os.atualizar(new Quaternion());
  return { os, acoes, ctx };
}
const fecharNoX = (os, j) => os.acionarAlvo({ clique: { j, parte: 'fechar' } });

test('Glass OS: × no cinema e R2 reabre no lugar e tamanho de antes do cinema, não na tela grande', () => {
  const { os } = osDeTeste();
  const j = os.abrir('relogio', { yaw: G(30), pitch: G(-5), w: 0.5 });
  os.alternarCinema(j);
  assert.ok(os.cinema && j.alvo.w > 0.5);
  fecharNoX(os, j);
  assert.equal(os.podeReabrir, true);
  const r = os.reabrir();
  assert.ok(Math.abs(r.alvo.w - 0.5) < 1e-9 && Math.abs(r.alvo.yaw - G(30)) < 1e-9, JSON.stringify(r.alvo));
  assert.equal(os.podeReabrir, false, 'uma vez só');
});

test('Glass OS: a janela fechada pelo × e aberta de novo por outro caminho não volta depois de um fechamento automático', () => {
  const { os } = osDeTeste();
  const t1 = os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' });
  fecharNoX(os, t1);
  const t2 = os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' }); // o PC mandou a tela de novo (setScreen) ou o botão Tela
  os.fechar(t2); // fechamento automático (setScreen(null), botão Tela): não é um × sem querer
  assert.equal(os.podeReabrir, false);
  assert.equal(os.reabrir(), null);
});

test('Glass OS: reabrir pelo R2 devolve o estado do app (conta da calculadora, notas) e a janela do PC pede o vídeo de novo', () => {
  const { os, acoes } = osDeTeste();
  const c = os.abrir('calc');
  Object.assign(c.est, { tela: '42', acc: 6, op: '×', novo: false });
  fecharNoX(os, c);
  assert.deepEqual(os.reabrir().est, { tela: '42', acc: 6, op: '×', novo: false });
  const n = os.abrir('notas');
  n.est.texto = 'lista de compras';
  fecharNoX(os, n);
  assert.equal(os.reabrir().est.texto, 'lista de compras');
  const p = os.abrir('pcfonte', { fonte: 'window:7:0', nome: 'Bloco de notas' });
  fecharNoX(os, p);
  acoes.length = 0;
  const r = os.reabrir();
  assert.deepEqual([r.appId, r.fonte, r.nome, r.video], ['pcfonte', 'window:7:0', 'Bloco de notas', null]);
  assert.ok(acoes.includes('janelas'), 'o main.js liga o vídeo por aplicarPC, o mesmo caminho do abrirFonte');
});

test('Glass OS: direcional vertical na lista do app PC troca a página (um toque = uma página) e para nas pontas', () => {
  const { os } = osDeTeste(); // headset: 4 cartões por página
  const pc = os.abrir('pc');
  os.info.pc = { pareado: true, ok: true, janelas: Array.from({ length: 9 }, (_, i) => ({ id: `window:${i}:0`, nome: `J${i}` })), mouse: false };
  os.atualizar(new Quaternion()); // desenha: Tela inteira + 9 janelas = 3 páginas
  assert.equal(pc.est.paginas, 3);
  assert.equal(os.rolar(pc, 1, 1000), false, '↑ na primeira página: nada');
  assert.equal(os.rolar(pc, -1, 2000), true, '↓: próxima página (como a rodinha)');
  assert.equal(pc.est.pagina, 1);
  assert.equal(pc.sujo, true, 'redesenha');
  assert.equal(os.rolar(pc, -1, 2000 + OS.TOQUE_MS - 1), null, 'segurando o direcional: o mesmo toque não pula outra página');
  assert.equal(os.rolar(pc, -1, 2000 + 2 * OS.TOQUE_MS - 2), null, 'nem enquanto os passos continuam chegando');
  assert.equal(pc.est.pagina, 1);
  assert.equal(os.rolar(pc, -1, 5000), true);
  assert.equal(os.rolar(pc, -1, 6000), false, 'última página: para');
  assert.equal(pc.est.pagina, 2);
  assert.equal(os.rolar(pc, 1, 7000), true, '↑ volta');
  assert.equal(pc.est.pagina, 1);
  os.info.pc = { ...os.info.pc, janelas: [{ id: 'window:1:0', nome: 'J1' }] }; // a lista encolheu: cabe numa página
  assert.equal(os.rolar(pc, 1, 8000), false);
  assert.equal(pc.est.pagina, 0, 'página que sobrou da lista maior volta à única');
  os.info.headset = false; // tela única: 6 por página
  os.info.pc = { ...os.info.pc, janelas: Array.from({ length: 9 }, (_, i) => ({ id: `window:${i}:0`, nome: `J${i}` })) };
  assert.equal(os.rolar(pc, -1, 9000), true);
  assert.equal(os.rolar(pc, -1, 10000), false, '10 itens / 6 = 2 páginas');
  const r = os.abrir('relogio');
  assert.equal(os.rolar(r, -1, 11000), false, 'app sem lista: nada (bipe de nada)');
  const t = os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' });
  t.video = {};
  assert.equal(os.rolar(t, -1, 12000), false, 'janela de vídeo do PC: quem rola é o Windows (main.js rolarPC), não o app');
});

test('Glass OS: dica da lista do app PC só quando há mais de uma página', () => {
  const j = { app: APPS.pc, appId: 'pc', est: { paginas: 3 } };
  assert.match(dicaR1({ parte: 'conteudo', j }), /↑↓/);
  assert.equal(dicaR1({ parte: 'conteudo', j: { ...j, est: { paginas: 1 } } }), null);
});

// relógio falso: as animações do Glass OS andam pelo tempo entre quadros (performance.now)
function comRelogio(fn, t0 = 1000) {
  let t = t0;
  Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true });
  try { return fn((ms) => { t += ms; }); } finally { delete performance.now; }
}
const cabeca = (yaw, pitch) => new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'));
// ponto do mundo como a cabeça o vê: [para a esquerda (rad), para cima (rad)]
const naVista = (q, p) => { const v = p.clone().applyQuaternion(q.clone().invert()); return [Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z))]; };

test('Glass OS: olhando o dock, o aviso fica abaixo dele mesmo com o dock de lado (inclinado); fora dele, a −7° da vista', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77); // VR Box: o dock cresce ~1,7×
  const aviso = os.raiz.getObjectByName('aviso');
  const quadros = (q, n = 20) => { for (let i = 0; i < n; i++) { andar(50); os.atualizar(q); } };
  quadros(cabeca(0, 0));
  os.aviso('R1: trazer as janelas para a frente', 60_000);
  quadros(cabeca(0, 0), 2);
  assert.ok(Math.abs(graus(naVista(cabeca(0, 0), aviso.position)[1]) + 7) < 0.01, 'fora do dock: presa à vista, a −7°');
  for (const id of ['#mira', '#frente', 'relogio', 'pc']) { // pontas do dock (de lado na vista, inclinado) e o meio
    let q;
    for (let i = 0; i < 6; i++) { // mira no centro do item (ele e os vizinhos mudam de lugar enquanto ele cresce)
      const m = os.dock.children.find((x) => x.userData.item === id), a = angulos(m.getWorldPosition(new Vector3()).normalize());
      q = cabeca(a.yaw, a.pitch);
      quadros(q, 5);
    }
    assert.equal(os.olharSobre?.item, id);
    os.raiz.updateMatrixWorld(true);
    const topo = [-0.496, 0.496].map((x) => naVista(q, aviso.localToWorld(new Vector3(x, 96 / 400, 0)))); // pílula de 1 linha
    const naLinha = (x) => topo[0][1] + ((x - topo[0][0]) / (topo[1][0] - topo[0][0])) * (topo[1][1] - topo[0][1]);
    let folga = Infinity;
    for (const m of os.dock.children.filter((x) => x.userData.parte === 'dock' && x.visible && x.userData.item !== '#cancelar')) {
      for (const x of [-0.5, 0, 0.5]) { // fundo do quadro do item (abaixo do nome)
        const [px, py] = naVista(q, m.localToWorld(new Vector3(x, -0.5, 0)));
        if ((px - topo[0][0]) * (px - topo[1][0]) <= 0) folga = Math.min(folga, py - naLinha(px));
      }
    }
    assert.ok(folga > G(1), `${id}: aviso ${graus(folga).toFixed(2)}° abaixo do dock`);
    const [, yc] = naVista(q, aviso.position);
    assert.ok(yc > -os.info.fovV / 2 + G(3), `${id}: o aviso continua à vista (${graus(yc).toFixed(1)}°)`);
  }
  const aMenos7 = (q) => Math.abs(graus(naVista(q, aviso.position)[1]) + 7) < 0.01;
  const naoNoDock = () => aviso.quaternion.angleTo(os.dock.quaternion) > 1e-3;
  // dock ainda aberto, mas a mira longe dele: bem abaixo, ou além da ponta (sem o dock vir atrás): perto da mira, a −7°
  for (const q of [cabeca(os.dock.rotation.y, G(-80)), cabeca(os.dock.rotation.y + G(34.5), os.dock.rotation.x)]) {
    quadros(q, 30);
    assert.equal(os.dock.visible, true);
    assert.ok(aMenos7(q) && naoNoDock(), JSON.stringify(naVista(q, aviso.position).map(graus)));
  }
  // mira no vão entre dois itens (nenhum em foco): o aviso continua abaixo do dock, sem pular para −7° e voltar
  const [i1, i2] = os.dock.children.filter((x) => x.userData.item === 'calc' || x.userData.item === 'notas');
  const meio = angulos(os.dock.localToWorld(new Vector3((i1.position.x + i2.position.x) / 2, 0, 0)).normalize());
  quadros(cabeca(meio.yaw, meio.pitch), 30);
  assert.equal(os.olharSobre, null);
  assert.ok(!naoNoDock(), 'no plano do dock');
  quadros(cabeca(0, 0), 30); // voltou a olhar as janelas: aviso a −7° de novo
  assert.ok(aMenos7(cabeca(0, 0)));
}));

test('Glass OS: o item do dock sob a mira cresce sem encostar no vizinho e sem abrir buraco que perca o foco', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77);
  const itens = os.dock.children.filter((x) => x.userData.parte === 'dock' && x.userData.item !== '#cancelar');
  const quadros = (q, n = 20) => { for (let i = 0; i < n; i++) { andar(50); os.atualizar(q); } };
  quadros(cabeca(0, 0));
  for (let i = 0; i < 6; i++) {
    const a = angulos(itens[4].getWorldPosition(new Vector3()).normalize());
    quadros(cabeca(a.yaw, a.pitch), 5);
  }
  const F = itens[4].userData;
  assert.ok(F.s > 1.45, 'cresceu');
  for (const N of [itens[3], itens[5]]) {
    const d = Math.abs(N.position.x - itens[4].position.x), sN = N.userData.s;
    const circulo = d - (58 / 160) * 0.046 * (F.s + sN), nome = d - (158 / 160 / 2) * 0.046 * (F.s + sN);
    assert.ok(circulo > 0.019, `ícones com folga (${circulo.toFixed(4)} m; antes 0,0143)`);
    assert.ok(nome > 0, 'nomes sem encostar');
    const buraco = (d - (0.046 / 2) * (F.s + sN)) * os.dock.scale.x / 0.85;
    assert.ok(buraco < G(0.6), `vão entre os alvos ${graus(buraco).toFixed(2)}° < tolerância da mira`);
  }
  const pontos = os.dock.children.filter((x) => x.userData.app);
  for (const p of pontos) assert.equal(p.position.x, itens[p.userData.i].position.x, 'o ponto de app aberto vai junto');
}));

test('Notas: nota longa em páginas de 11 linhas (direcional e ‹ ›), curta sem controles; editar e limpar ajustam a página', () => {
  const { os, acoes, ctx } = osDeTeste();
  const texto = Array.from({ length: 15 }, (_, i) => `Linha ${i + 1}`).join('\n');
  localStorage.setItem('glass.notas', JSON.stringify(texto));
  const n = os.abrir('notas');
  let escrito = [];
  ctx.fillText = (s) => escrito.push(s);
  const desenhar = () => { escrito = []; n.sujo = true; os.atualizar(new Quaternion()); return escrito; };
  const botao = (rotulo) => n.ui.botoes.find((b) => b.rotulo === rotulo);
  const tocar = (rotulo) => { const b = botao(rotulo); assert.ok(b, `botão ${rotulo}`); n.ui.tocar(b.x + b.w / 2, b.y + b.h / 2); };
  let d = desenhar();
  assert.ok(d.includes('Linha 1') && d.includes('Linha 11') && !d.includes('Linha 12'), 'primeira página: 11 linhas');
  assert.ok(d.includes('1/2') && botao('‹') && botao('›'), 'indicador e botões acessíveis pela mira');
  assert.ok(botao('Editar') && botao('Limpar'), 'Editar e Limpar continuam');
  assert.equal(os.rolar(n, 1, 1000), false, '↑ na primeira página: nada');
  assert.equal(os.rolar(n, -1, 2000), true, '↓: próxima');
  d = desenhar();
  assert.ok(d.includes('Linha 12') && d.includes('Linha 15') && !d.includes('Linha 1') && d.includes('2/2'), 'o fim da nota aparece');
  assert.equal(os.rolar(n, -1, 3000), false, 'última página');
  assert.equal(JSON.parse(localStorage.getItem('glass.notas')), texto, 'virar a página não mexe no texto salvo');
  assert.match(dicaR1({ parte: 'conteudo', j: n }), /↑↓/);
  tocar('‹');
  assert.ok(desenhar().includes('Linha 1'), '‹ volta (toque, R1 ou pinça)');
  tocar('›');
  assert.equal(n.est.pagina, 1);
  // editar para uma nota curta estando na 2ª página: volta à única página e os controles somem
  tocar('Editar');
  assert.equal(acoes.at(-1), 'editarNota');
  acoes.arg.salvar('Lista curta');
  d = desenhar();
  assert.ok(d.includes('Lista curta') && n.est.pagina === 0, 'página ajustada depois de editar');
  assert.ok(!botao('‹') && !botao('›') && !d.some((s) => /^\d+\/\d+$/.test(s)), 'nota curta: sem controles de página');
  assert.equal(os.rolar(n, -1, 4000), false);
  assert.equal(dicaR1({ parte: 'conteudo', j: n }), null, 'nem dica');
  // nota longa de novo, na última página, e Limpar: primeira página, sem controles
  acoes.arg.salvar(`${'palavra '.repeat(200)}fim`); // uma linha comprida quebra em várias: 1601 caracteres, ~56 por linha
  desenhar();
  assert.ok(n.est.paginas >= 3, `quebra por largura também pagina (${n.est.paginas})`);
  while (os.rolar(n, -1, 5000 + n.est.pagina * 1000)) desenhar();
  assert.ok(desenhar().some((s) => s.endsWith(' fim')), 'a última palavra aparece na última página');
  tocar('Limpar');
  desenhar();
  assert.deepEqual([n.est.texto, n.est.pagina, n.est.paginas, !!botao('‹')], ['', 0, 1, false]);
});

test('Notas: palavra maior que a linha (URL) é partida por largura sem perder caracteres nem quebrar emoji ou acento', () => {
  const medir = (t) => t.length * 10, L = 300; // 30 unidades UTF-16 por linha
  const semEspaco = (s) => s.replace(/[ \n]/g, '');
  const url = `https://exemplo.com.br/caminho/${'a1b2c3'.repeat(25)}?q=glass&x=1`;
  for (const texto of [url, `Veja ${url} agora`, `${'ação👨‍👩‍👧🇧🇷é👍🏽'.repeat(12)} fim`, 'curta', '', `linha\n\n${url}`]) {
    const ls = quebrarLinhas(medir, texto, L);
    assert.equal(semEspaco(ls.join('')), semEspaco(texto), 'nenhum caractere some');
    for (const l of ls) {
      assert.ok(medir(l) <= L, `cabe: ${l}`);
      assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(l), 'sem metade de emoji');
      assert.ok(!/^(‍|\p{M}|[\u{1F3FB}-\u{1F3FF}])|‍$/u.test(l), `sem separar acento, tom de pele ou família: ${l}`);
      assert.equal((l.match(/[\u{1F1E6}-\u{1F1FF}]/gu) ?? []).length % 2, 0, 'bandeira inteira');
    }
  }
  assert.deepEqual(quebrarLinhas(medir, `Veja ${url} agora`, L)[0], 'Veja', 'a URL começa na linha seguinte, como no navegador');
  assert.deepEqual(quebrarLinhas(medir, '  dois  espaços', L), ['  dois  espaços'], 'espaços do texto ficam');
  assert.deepEqual(quebrarLinhas(medir, 'a\n\nb', L), ['a', '', 'b'], 'linha em branco fica');
});

test('Notas: virar a página não mede a nota de novo (a quebra fica guardada até o texto mudar)', () => {
  const { os, ctx } = osDeTeste();
  localStorage.setItem('glass.notas', JSON.stringify(`${'palavra '.repeat(400)}fim`));
  const n = os.abrir('notas');
  let medidas = 0;
  ctx.measureText = (t) => { medidas++; return { width: String(t).length * 10 }; };
  const desenhar = () => { medidas = 0; n.sujo = true; os.atualizar(new Quaternion()); return medidas; };
  assert.ok(desenhar() > 300, 'primeiro desenho quebra a nota');
  assert.equal(os.rolar(n, -1, 1000), true);
  assert.ok(desenhar() < 10, 'página seguinte: só os rótulos dos botões');
  n.est.texto += ' mais';
  assert.ok(desenhar() > 300, 'texto mudou: quebra de novo');
});

test('Diagnóstico: o relatório real (~18 linhas) aparece inteiro em páginas, sem passar de y 700 nem da largura', () => {
  const { os, ctx } = osDeTeste();
  const item = (nome, valor) => ({ nome, valor });
  const relatorio = (quando) => ({
    quando, regua: 'não conferida', simulado: [], medido: [
      item('Orientação (giroscópio)', '60 Hz'), item('Pedido de permissão dos sensores (iOS)', 'não'), item('Rastreamento', '3DoF (só rotação, sem posição)'),
      item('Câmera', 'disponível, desligada'), item('Mãos (MediaPipe)', 'paradas (câmera desligada)'), item('Contexto seguro', 'sim'),
      item('WebRTC (janelas do PC)', 'sim'), item('Cache do aparelho (offline)', 'sim'), item('Tela sempre acesa', 'sim'), item('App nativo (Expo)', 'sim'),
      item('Fluidez (cena real)', '42.3 qps em 10 s · 423 quadros'), item('Tempo de quadro', 'p50 22.1 ms · p95 31.0 ms · p99 40.2 ms · pior 61 ms'),
      item('Engasgos (quadro perdeu o refresh)', '12 de 423'), item('GPU', 'ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2) com um nome bem comprido de driver'),
    ],
  });
  os.info.diag = { rodando: false, etapa: '', progresso: 0, padrao: false, ultimo: relatorio('2026-12-16T10:00:00Z') };
  const d = os.abrir('diagnostico');
  let escrito = [];
  ctx.fillText = (s, x, y) => escrito.push({ s, x, y });
  const desenhar = () => { escrito = []; d.sujo = true; os.atualizar(new Quaternion()); return escrito.filter((l) => l.y >= 312); };
  const paginas = [];
  for (let k = 0; k < 5; k++) { paginas.push(desenhar()); if (!os.rolar(d, -1, 1000 * (k + 1))) break; }
  assert.equal(d.est.paginas, 2, '1ª página: ~12 linhas; o resto na 2ª');
  const tudo = paginas.flat(), texto = tudo.map((l) => l.s).join('\n');
  for (const i of relatorio('').medido) assert.ok(texto.includes(i.nome), `${i.nome} aparece`);
  for (const v of ['pior 61 ms', 'Régua 64 mm', 'driver']) assert.ok(texto.includes(v), `${v} aparece (antes passava de y 700 e sumia)`);
  for (const l of tudo) {
    assert.ok(l.y < 700, `"${l.s}" acima de y 700`);
    assert.ok(l.x + String(l.s).length * 10 <= 740, `"${l.s}" cabe na largura`); // medida falsa do osDeTeste: 10 px por caractere
  }
  assert.ok(d.ui.botoes.some((b) => b.rotulo === '‹') && escrito.some((l) => l.s === '2/2'), 'indicador e ‹ ›');
  os.info.diag = { ...os.info.diag, ultimo: relatorio('2026-12-16T11:00:00Z') }; // rodou de novo: volta à 1ª página
  desenhar();
  assert.equal(d.est.pagina, 0);
  os.info.diag = { ...os.info.diag, ultimo: null };
  desenhar();
  assert.deepEqual([d.est.paginas, d.ui.botoes.some((b) => b.rotulo === '‹'), os.rolar(d, -1, 9000)], [1, false, false], 'sem relatório: sem páginas');
});

test('Mover pela mira sem sensor: recusa com o motivo (sem entrar e sair no quadro seguinte); com sensor move; perder no meio devolve', () => comRelogio((andar) => {
  const { os, acoes } = osDeTeste();
  const j = os.abrir('relogio', { yaw: 0, pitch: 0, w: 0.5, dist: 1 }), antes = { ...j.alvo };
  const vivo = () => { os.info.mira.sensorT = performance.now(); }; // uma leitura do giroscópio agora
  const quadros = (q, n = 5, sensor = true) => { for (let i = 0; i < n; i++) { andar(50); if (sensor) vivo(); os.atualizar(q); } };
  const mirar = (parte, x = 0) => { // mira numa peça da janela (x: deslocamento no quadro da peça)
    os.raiz.updateMatrixWorld(true);
    const a = angulos(j.p[parte].localToWorld(new Vector3(x, 0, 0)).normalize());
    return cabeca(a.yaw, a.pitch);
  };
  quadros(cabeca(0, 0), 20); // a janela termina de abrir
  const qBarra = mirar('barraHit'), qCanto = mirar('cantoDHit', 0.3); // o canto fica atrás do conteúdo: a parte de fora
  // 1. sensor parado há mais de 600 ms: R1 na barra e no canto recusam, sem começar
  quadros(qBarra, 1, false); andar(PERM.SENSOR_MS + 1); quadros(qBarra, 1, false);
  assert.equal(os.olharSobre?.parte, 'barra');
  for (const [q, parte, tamanho] of [[qBarra, 'barra', false], [qCanto, 'cantoD', true]]) {
    quadros(q, 1, false);
    assert.equal(os.olharSobre?.parte, parte);
    acoes.length = 0;
    assert.equal(os.confirmar('olhar'), null, 'recusado (não é "nada destacado")');
    assert.equal(os.movendo, null);
    assert.deepEqual([[...acoes], acoes.arg], [['mover'], { recusado: 'sem-sensor', tamanho }]);
    quadros(q, 3, false);
    assert.equal(os.movendo, null, 'nem entra no quadro seguinte');
  }
  // 2. mouse ou toque (outro ponteiro) não dependem do sensor
  os.ponteiro(7, { origin: new Vector3(), direction: new Vector3(0, 0, -1) }, 'move');
  assert.notEqual(os.acionarAlvo({ clique: { j, parte: 'mover', id: 7 } }), false);
  assert.equal(os.movendo?.id, 7);
  os.cancelarMover();
  // 3. sensor vivo: move junto com a cabeça
  quadros(qBarra, 2);
  assert.equal(os.confirmar('olhar'), true);
  assert.equal(os.movendo?.id, 'olhar');
  quadros(cabeca(G(15), 0).multiply(qBarra), 10);
  assert.ok(Math.abs(j.alvo.yaw - antes.yaw) > G(10), 'seguiu a mira');
  // 4. o sensor para no meio: volta ao lugar de antes e diz que foi o sensor
  acoes.length = 0;
  quadros(qBarra, 1, false); andar(PERM.SENSOR_MS + 1); quadros(qBarra, 1, false);
  assert.equal(os.movendo, null);
  assert.deepEqual(acoes.arg, { ativo: false, confirmado: false, tamanho: false, motivo: 'sem-sensor' });
  assert.ok(Math.abs(j.alvo.yaw - antes.yaw) < 1e-9 && Math.abs(j.alvo.pitch - antes.pitch) < 1e-9);
  // 5. mudando o tamanho, idem: a largura de antes volta
  quadros(qCanto, 2);
  assert.equal(os.confirmar('olhar'), true);
  assert.equal(os.movendo?.tamanho, true);
  quadros(cabeca(G(-8), 0).multiply(qCanto), 10);
  assert.ok(Math.abs(j.alvo.w - antes.w) > 0.05, `mudou a largura (${j.alvo.w.toFixed(3)})`);
  quadros(qCanto, 1, false); andar(PERM.SENSOR_MS + 1); quadros(qCanto, 1, false);
  assert.deepEqual([os.movendo, acoes.arg.motivo, acoes.arg.tamanho], [null, 'sem-sensor', true]);
  assert.ok(Math.abs(j.alvo.w - antes.w) < 1e-9, 'largura de antes');
  // 6. R2 (cancelar) com sensor vivo: fim sem motivo de sensor
  quadros(qBarra, 2);
  os.confirmar('olhar');
  os.cancelarMover();
  assert.deepEqual(acoes.arg, { ativo: false, confirmado: false, tamanho: false, motivo: undefined });
}));

test('Mover pela mira: sem nenhuma leitura do sensor (sensorT 0), nem nos primeiros 600 ms da página vale como sensor vivo', () => comRelogio((andar) => {
  const { os, acoes } = osDeTeste(); // a página acabou de abrir: performance.now() = 100 ms
  os.info.mira.confirmacao = 'permanencia';
  const j = os.abrir('relogio', { yaw: 0, pitch: 0, w: 0.5, dist: 1 });
  for (let i = 0; i < 3; i++) { andar(50); os.atualizar(new Quaternion()); }
  os.raiz.updateMatrixWorld(true);
  const a = angulos(j.p.barraHit.getWorldPosition(new Vector3()).normalize()), q = cabeca(a.yaw, a.pitch);
  andar(50); os.atualizar(q);
  assert.ok(performance.now() < PERM.SENSOR_MS && os.info.mira.sensorT === 0);
  assert.equal(os.olharSobre?.parte, 'barra');
  assert.equal(os.info.mira.estado, 'sem-sensor', 'a permanência já sabe que não há sensor (o passoMover usa a mesma regra)');
  assert.equal(os.confirmar('olhar'), null);
  assert.deepEqual([os.movendo, acoes.arg], [null, { recusado: 'sem-sensor', tamanho: false }]);
  os.info.mira.sensorT = performance.now(); // primeira leitura: agora vale
  assert.equal(os.confirmar('olhar'), true);
  assert.equal(os.movendo?.id, 'olhar');
  andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q);
  assert.equal(os.movendo?.id, 'olhar', 'e o quadro seguinte continua movendo');
}, 100));

test('Dicas: o vídeo do PC e a lista do app PC contam separado; sem lista (PC despareado, Diagnóstico rodando) não há página', () => {
  const pcApp = { j: { appId: 'pc', app: APPS.pc }, parte: 'conteudo' };
  assert.notEqual(tipoDica({ j: { appId: 'pcfonte', video: {} }, parte: 'conteudo' }), tipoDica(pcApp), 'cada uma com as suas 3 vezes');
  assert.deepEqual([tipoDica(null), tipoDica({ parte: 'dock', item: 'notas' }), tipoDica({ j: {}, parte: 'cantoE' }), tipoDica({ j: {}, parte: 'barra' })], [null, 'notas', 'canto', 'barra']);
  const { os } = osDeTeste();
  const redesenhar = (j) => { j.sujo = true; os.atualizar(new Quaternion()); };
  const pc = os.abrir('pc');
  os.info.pc = { pareado: true, ok: true, janelas: Array.from({ length: 9 }, (_, i) => ({ id: `window:${i}:0`, nome: `J${i}` })), mouse: false };
  redesenhar(pc);
  assert.equal(pc.est.paginas, 3);
  os.info.pc = { ...os.info.pc, pareado: false, ok: false }; // desconectou o celular no PC: a lista antiga ainda está em info
  redesenhar(pc);
  assert.deepEqual([pc.est.paginas, dicaR1({ parte: 'conteudo', j: pc }), os.rolar(pc, -1, 1000)], [1, null, false], 'nem dica nem página escondida');
  assert.equal(pc.est.pagina, 0);
  const medido = Array.from({ length: 16 }, (_, i) => ({ nome: `Item ${i}`, valor: 'ok' }));
  os.info.diag = { rodando: false, etapa: '', progresso: 0, padrao: false, ultimo: { quando: '2026-12-16T10:00:00Z', regua: 'não conferida', medido, simulado: [] } };
  const d = os.abrir('diagnostico');
  redesenhar(d);
  assert.equal(d.est.paginas, 2);
  os.info.diag = { ...os.info.diag, rodando: true, etapa: 'sensores' };
  redesenhar(d);
  assert.deepEqual([d.est.paginas, dicaR1({ parte: 'conteudo', j: d }), os.rolar(d, -1, 2000)], [1, null, false], 'rodando: sem páginas');
  os.info.diag = null;
  redesenhar(d);
  assert.equal(d.est.paginas, 1);
});

test('Dock: só as janelas sobre ele (no rumo) o empurram para baixo; uma janela baixa atrás não dobra o pescoço à frente', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77);
  for (const j of [...os.janelas]) os.fechar(j);
  const barra = (j) => j.v.pitch - Math.atan((j.v.w * j.aspecto / 2 + OS.BARRA_Y + OS.ALVO / 2) / j.v.dist); // fundo da linha de baixo
  const topo = () => os.dock.rotation.x + Math.atan((0.034 * os.dock.scale.x) / OS.DOCK_DIST);
  const quadros = (q, n = 80) => { for (let i = 0; i < n; i++) { andar(100); os.atualizar(q); } };
  const frente = os.abrir('relogio', { yaw: 0, pitch: G(-5), w: 0.5, dist: 1 });
  const atras = os.abrir('pc', { yaw: Math.PI, pitch: G(-15), w: 0.5, dist: 1 }); // baixa, mas acima do limite de −40° do dock
  quadros(cabeca(0, G(-30)));
  assert.ok(topo() <= barra(frente) - G(2) + 1e-3, 'abaixo da janela da frente');
  assert.ok(os.dock.rotation.x > G(-30), `não desce pela janela de trás (${graus(os.dock.rotation.x).toFixed(1)}°)`);
  quadros(cabeca(Math.PI, G(-30))); // virou para trás: o dock vem junto e fica abaixo da janela de lá
  assert.ok(Math.abs(difAng(os.dock.rotation.y, Math.PI)) < G(1));
  assert.ok(topo() <= barra(atras) - G(2) + 1e-3, `abaixo da janela de trás (${graus(topo()).toFixed(1)}° × ${graus(barra(atras)).toFixed(1)}°)`);
  const lado = os.abrir('notas', { yaw: G(40), pitch: G(-12), w: 0.5, dist: 1 }); // de lado, mas o arco cruza o do dock
  quadros(cabeca(G(10), G(-30)));
  assert.ok(Math.abs(difAng(os.dock.rotation.y, G(10))) < G(1));
  assert.ok(topo() <= Math.min(barra(frente), barra(lado)) - G(2) + 1e-3, 'a janela de lado sobre o dock também conta');
}));

test('Aviso fixo (arrastando no Windows, movendo): um aviso temporário passa por cima e ele volta; limpar some com ele', () => comRelogio((andar) => {
  const { os, ctx } = osDeTeste();
  const av = os.raiz.getObjectByName('aviso');
  let escrito = [];
  ctx.fillText = (s) => escrito.push(s);
  const quadro = (ms = 50) => { andar(ms); os.atualizar(new Quaternion()); };
  os.avisoFixo('Arrastando no Windows · R1 solta');
  quadro();
  assert.ok(av.visible && escrito.includes('Arrastando no Windows · R1 solta'));
  escrito = [];
  os.aviso('Lupa 2× · olhe a borda para andar · R2 sai', 1500); // ←→ no meio do arraste
  quadro();
  assert.ok(av.visible && escrito.some((s) => s.startsWith('Lupa 2×')), 'o temporário aparece');
  escrito = [];
  quadro(1600);
  assert.ok(av.visible && escrito.includes('Arrastando no Windows · R1 solta'), 'e o fixo volta quando ele acaba');
  assert.equal(av.material.opacity, 1);
  quadro(60_000);
  assert.ok(av.visible, 'o fixo não vence sozinho');
  os.avisoFixo(null);
  os.aviso('Solto no Windows.', 1200);
  quadro();
  quadro(1300);
  assert.equal(av.visible, false, 'soltou: nada fica na vista');
  os.info.headset = false;
  os.avisoFixo('Movendo: a janela segue a mira · R1 fixa · R2 cancela');
  quadro();
  assert.equal(av.visible, false, 'fora do headset a pílula 3D não aparece');
}));

test('Dock: R1 no vão entre ícones sabe que está no dock; mira numa janela fecha o dock (aviso livre), menos movendo', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77);
  for (const j of [...os.janelas]) os.fechar(j);
  const vivo = () => { os.info.mira.sensorT = performance.now(); };
  const quadros = (q, n = 30) => { for (let i = 0; i < n; i++) { andar(50); vivo(); os.atualizar(q); } };
  const rel = os.abrir('relogio', { yaw: 0, pitch: G(-5), w: 0.5, dist: 1 });
  const praDock = cabeca(0, G(-35));
  quadros(praDock, 80);
  assert.equal(os.dock.visible, true);
  // vão entre dois ícones (nenhum em foco): não é "nada na mira", é o dock
  const [i1, i2] = os.dock.children.filter((x) => x.userData.item === 'calc' || x.userData.item === 'notas');
  const meio = angulos(os.dock.localToWorld(new Vector3((i1.position.x + i2.position.x) / 2, 0, 0)).normalize());
  quadros(cabeca(meio.yaw, meio.pitch));
  assert.deepEqual([os.olharSobre, os.miraNaBandeja], [null, true]);
  const ic = angulos(i1.getWorldPosition(new Vector3()).normalize());
  quadros(cabeca(ic.yaw, ic.pitch));
  assert.deepEqual([os.olharSobre?.item, os.miraNaBandeja], ['calc', true]);
  quadros(cabeca(0, G(60)));
  assert.equal(os.miraNaBandeja, false, 'olhando o céu');
  // subiu do dock para a barra da janela (dentro da folga de 6° em que o dock ficava aberto): o dock fecha
  quadros(praDock, 30);
  const topoDock = os.dock.rotation.x + Math.atan((0.034 * os.dock.scale.x) / OS.DOCK_DIST);
  os.raiz.updateMatrixWorld(true);
  const b = angulos(rel.p.barraHit.getWorldPosition(new Vector3()).normalize()), qBarra = cabeca(b.yaw, b.pitch);
  assert.ok(b.pitch - topoDock < G(6), 'a barra fica dentro da folga em que o dock continuava aberto');
  quadros(qBarra, 3);
  assert.deepEqual([os.olharSobre?.parte, os.dock.visible], ['barra', false]);
  os.aviso('R1: mover Relógio · ←→ tamanho', 3000);
  quadros(qBarra, 2);
  assert.ok(Math.abs(graus(naVista(qBarra, os.raiz.getObjectByName('aviso').position)[1]) + 7) < 0.01, 'aviso a −7° sobre o vazio');
  quadros(praDock, 5);
  assert.equal(os.dock.visible, true, 'desceu de novo: o dock volta');
  // movendo, o Cancelar fica no dock: a mira na janela movida não o fecha
  quadros(qBarra, 3);
  assert.equal(os.confirmar('olhar'), true);
  assert.equal(os.movendo?.id, 'olhar');
  quadros(cabeca(0, G(-60)), 20);
  assert.ok(os.olharSobre?.j === rel && os.dock.visible, 'janela na mira e o dock aberto');
  os.cancelarMover();
}));

test('Dock: janela grande e baixa atrás dele (limite de −40°) não o tranca; R2 fecha o dock e libera o que está atrás', () => comRelogio((andar) => {
  const { os, acoes } = osDeTeste();
  os.info.fovH = G(77);
  for (const j of [...os.janelas]) os.fechar(j);
  const quadros = (q, n = 30) => { for (let i = 0; i < n; i++) { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); } };
  const item = (id) => os.dock.children.find((x) => x.userData.item === id);
  const mirar = (m) => { for (let i = 0; i < 6; i++) { const a = angulos(m.getWorldPosition(new Vector3()).normalize()); quadros(cabeca(a.yaw, a.pitch), 5); } };
  const topo = () => os.dock.rotation.x + Math.atan((0.034 * os.dock.scale.x) / OS.DOCK_DIST);
  const notas = os.abrir('notas', { yaw: 0, pitch: G(-40), w: 0.8, dist: 1 }); // o cenário do Playwright
  quadros(cabeca(0, G(-40)), 80);
  assert.ok(os.dock.rotation.x < -0.69, 'no limite de −40°, na frente das Notas');
  mirar(item('pc'));
  assert.deepEqual([os.olharSobre?.item, os.dock.visible, os.dockCobre], ['pc', true, true], 'antes: o conteúdo das Notas e o dock fechado');
  assert.equal(acoes.filter((n) => n === 'dockCobre').length, 1, 'main.js diz "R2 fecha o dock" uma vez por abertura');
  // vão entre dois ícones: a bandeja barra a mira (o R1 não clica nas Notas escondidas atrás) e o main.js orienta.
  // Antes, o céu: os ícones voltam ao tamanho e ao lugar de repouso (o do PC ampliado empurrava os vizinhos)
  quadros(cabeca(0, G(60)));
  const [i1, i2] = [item('calc'), item('notas')];
  const meio = angulos(os.dock.localToWorld(new Vector3((i1.userData.x0 + i2.userData.x0) / 2, 0, 0)).normalize());
  quadros(cabeca(meio.yaw, meio.pitch));
  assert.deepEqual([os.olharSobre, os.miraNaBandeja], [null, true], 'nada sob a mira: o R1 não clica nas Notas nem no Windows atrás');
  // conteúdo acima do dock: a janela ganha e o dock fecha; de volta à altura dele, ele abre
  quadros(cabeca(0, topo() + G(3)));
  assert.deepEqual([os.olharSobre?.j === notas, os.olharSobre?.parte, os.dock.visible], [true, 'conteudo', false]);
  quadros(cabeca(0, topo() - G(1)));
  assert.equal(os.dock.visible, true);
  // R2 (main.js: os.fecharDock): o conteúdo atrás do dock fica na mira; um 2º R2 já não acha o dock
  os.fecharDock();
  assert.equal(os.dockCobre, false, 'R2 repetido antes do quadro passa para o próximo passo do Voltar');
  mirar(item('pc'));
  assert.deepEqual([os.dock.visible, os.olharSobre?.j === notas, os.olharSobre?.parte, os.dockCobre], [false, true, 'conteudo', false]);
  // lendo: subir um pouco (ainda na janela) e voltar não reabre; olhar bem acima (6°) e voltar, sim
  quadros(cabeca(0, topo() + G(3)));
  quadros(cabeca(0, G(-40)));
  assert.equal(os.dock.visible, false, 'subiu 3° e voltou: segue fechado');
  quadros(cabeca(0, topo() + G(7)));
  quadros(cabeca(0, G(-40)));
  assert.equal(os.dock.visible, true, 'olhou acima e voltou: o dock abre de novo');
  // fechado pelo R2 e virou para o lado, longe das Notas: o dock vem junto e abre (lá não cobre nada)
  os.fecharDock();
  quadros(cabeca(G(70), G(-40)), 80);
  assert.deepEqual([os.dock.visible, os.dockCobre], [true, false]);
  // caso normal (janela acima do dock): fora do limite, nada muda para o R2
  os.fechar(notas);
  os.abrir('relogio', { yaw: 0, pitch: G(-5), w: 0.5, dist: 1 });
  quadros(cabeca(0, G(-35)), 80);
  assert.deepEqual([os.dock.visible, os.dockCobre], [true, false]);
}));

test('Mover, arrastar e mudar o tamanho: a barra não passa de −80° com a largura de agora; R2 desfaz; abrir não mexe', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77); os.info.fovV = G(90); // o ←→ para no tamanho do cinema (fovV 45° padrão: 0,59 m, antes do piso)
  for (const j of [...os.janelas]) os.fechar(j);
  const quadros = (q, n = 30) => { for (let i = 0; i < n; i++) { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); } };
  const borda = (j) => graus(j.alvo.pitch - fundoControles(j, j.alvo));
  const mirar = (m, local = new Vector3()) => { os.raiz.updateMatrixWorld(true); const a = angulos(m.localToWorld(local.clone()).normalize()); quadros(cabeca(a.yaw, a.pitch), 10); };
  const descer = () => { for (let p = -10; p >= -89; p -= 4) quadros(cabeca(0, G(p)), 2); quadros(cabeca(0, G(-89)), 5); };
  // o caso do motor: Notas de 0,25 m a 0°, R1 na barra, olhar a −89°, zoom+1 (antes −81,016°); o R2 devolve 0,25 m e 0°
  const notas = os.abrir('notas', { yaw: 0, pitch: 0, w: 0.25, dist: 1 });
  quadros(cabeca(0, 0));
  mirar(notas.p.barraHit);
  assert.equal(os.olharSobre?.parte, 'barra');
  assert.equal(os.confirmar('olhar'), true);
  descer();
  assert.ok(Math.abs(borda(notas) + 80) < 1e-6, `mover: borda a ${borda(notas)}°`);
  assert.equal(os.tamanhoPasso(null, 1), true);
  quadros(cabeca(0, G(-89)), 3);
  assert.ok(Math.abs(borda(notas) + 80) < 1e-6, `zoom+1 no meio do mover: ${borda(notas)}°`);
  os.cancelarMover();
  assert.deepEqual([notas.alvo.w, notas.alvo.pitch], [0.25, 0]);
  // R1 segurado (pinça, mouse): a mesma barra pelo arrastar
  quadros(cabeca(0, 0));
  mirar(notas.p.barraHit);
  os.olhar('down');
  descer();
  os.olhar('up');
  assert.ok(Math.abs(borda(notas) + 80) < 1e-6, `arrastar: borda a ${borda(notas)}°`);
  // tamanho pela mira (R1 no canto): uma janela baixa cresce, sobe só o necessário e volta ao diminuir; o R2 devolve
  Object.assign(notas.alvo, { yaw: 0, pitch: G(-50), w: 0.5 });
  quadros(cabeca(G(10), G(-50)));
  assert.ok(os.acionarAlvo({ clique: { j: notas, parte: 'tamanho', canto: 'cantoD', id: 'olhar' } }) !== false);
  quadros(cabeca(G(40), G(-50)), 10);
  assert.ok(notas.alvo.w > 1.5 && notas.alvo.pitch > G(-50) && Math.abs(borda(notas) + 80) < 1e-6, `cresceu ${notas.alvo.w.toFixed(2)} m: subiu e a borda ficou a ${borda(notas)}°`);
  quadros(cabeca(G(10), G(-50)), 10);
  assert.ok(Math.abs(notas.alvo.w - 0.5) < 1e-6 && Math.abs(notas.alvo.pitch - G(-50)) < 1e-9, 'diminuiu: volta para onde estava');
  quadros(cabeca(G(40), G(-50)), 10);
  os.cancelarMover();
  assert.deepEqual([notas.alvo.w, notas.alvo.pitch], [0.5, G(-50)]);
  // canto pelo arrastar (pinça, R1 segurado): mesma regra
  quadros(cabeca(0, G(-50)));
  mirar(notas.p.cantoDHit, new Vector3(0.3, 0, 0));
  assert.equal(os.olharSobre?.parte, 'cantoD');
  os.olhar('down');
  quadros(cabeca(G(70), G(-60)), 10);
  os.olhar('up');
  assert.ok(notas.alvo.w > 1 && Math.abs(borda(notas) + 80) < 1e-6, `canto: ${notas.alvo.w.toFixed(2)} m, borda a ${borda(notas)}°`);
  // pinça dupla (as duas mãos na mesma janela, afastando)
  Object.assign(notas.alvo, { yaw: 0, pitch: G(-50), w: 0.5 });
  quadros(cabeca(0, G(-50)));
  const raio = (yaw, pitch) => new Ray(new Vector3(), new Vector3(0, 0, -1).applyEuler(new Euler(G(pitch), G(yaw), 0, 'YXZ')));
  const maos = (da, ev = []) => os.apontarMaos([{ id: 'a', visible: true, pressed: true, x: -da, y: -50 }, { id: 'b', visible: true, pressed: true, x: da, y: -50 }], ev, raio);
  maos(4, [{ type: 'down', id: 'a', x: -4, y: -50 }, { type: 'down', id: 'b', x: 4, y: -50 }]);
  maos(4); maos(16);
  assert.ok(notas.alvo.w > 1.5 && Math.abs(borda(notas) + 80) < 1e-6, `pinça dupla: ${notas.alvo.w.toFixed(2)} m, borda a ${borda(notas)}°`);
  maos(4);
  assert.ok(Math.abs(notas.alvo.pitch - G(-50)) < 1e-9, 'fechou as mãos: volta para onde estava');
  os.apontarMaos([{ id: 'a', visible: false }, { id: 'b', visible: false }], [], raio);
  // ←→ parado sobre uma janela baixa: só sobe quando a borda passaria de −80°
  Object.assign(notas.alvo, { yaw: 0, pitch: G(-60), w: 0.5 });
  assert.equal(os.tamanhoPasso(notas, 1), true);
  assert.equal(notas.alvo.pitch, G(-60), 'sem passar do piso, não se mexe');
  for (let i = 0; i < 20 && borda(notas) > -79; i++) assert.ok(os.tamanhoPasso(notas, 1));
  os.tamanhoPasso(notas, 1);
  assert.ok(Math.abs(borda(notas) + 80) < 1e-6 && notas.alvo.pitch > G(-60));
  // layout antigo bem baixo: abrir não mexe; diminuir não mexe; crescer não desce a borda
  os.fechar(notas);
  const velha = os.abrir('notas', { yaw: 0, pitch: G(-70), w: 0.86, dist: 1 });
  quadros(cabeca(0, 0));
  assert.equal(velha.alvo.pitch, G(-70));
  os.tamanhoPasso(velha, -1);
  assert.equal(velha.alvo.pitch, G(-70));
  const b0 = borda(velha);
  os.tamanhoPasso(velha, 1);
  assert.ok(Math.abs(borda(velha) - b0) < 1e-6, 'cresceu para cima, a borda não desceu');
}));

test('Presa ao cômodo: subir pelo tamanho (canto, ←→, pinça dupla) reancora; sem subir, a âncora não muda', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(77); os.info.fovV = G(90); // o ←→ chega ao piso a −50° antes do tamanho do cinema
  for (const j of [...os.janelas]) os.fechar(j);
  // cômodo de mentira: a âncora é o próprio lugar (a folha parada), e a cada quadro a janela volta para ela
  os.sala = { estado: 'presa', daCena: (a) => [a.yaw, a.pitch, a.dist], paraCena: (s) => ({ yaw: s[0], pitch: s[1], dist: s[2] }) };
  const quadros = (q, n = 10) => { for (let i = 0; i < n; i++) { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); } };
  const borda = (j) => graus(j.alvo.pitch - fundoControles(j, j.alvo));
  const notas = os.abrir('notas', { yaw: 0, pitch: G(-50), w: 0.5, dist: 1 });
  // (20 quadros: a janela desenhada chega ao lugar antes de mirar o canto)
  const baixa = () => { Object.assign(notas.alvo, { pitch: G(-50), w: 0.5 }); notas.sala = [0, G(-50), 1]; quadros(cabeca(0, G(-50)), 20); };
  const ancorada = () => assert.deepEqual(notas.sala, [0, notas.alvo.pitch, 1], 'a âncora guardou a altura de agora');
  // ←→ parado: só ancora de novo quando subiu
  baixa();
  os.tamanhoPasso(notas, 1);
  assert.deepEqual(notas.sala, [0, G(-50), 1], 'cresceu sem passar do piso: a âncora fica');
  for (let i = 0; i < 20 && notas.alvo.pitch === G(-50); i++) assert.ok(os.tamanhoPasso(notas, 1));
  quadros(cabeca(0, G(-50)));
  assert.ok(notas.alvo.pitch > G(-50) && borda(notas) > -80 - 1e-6, `←→: segue de pé depois dos quadros (borda ${borda(notas)}°)`);
  ancorada();
  // canto pelo arrastar
  baixa();
  os.raiz.updateMatrixWorld(true);
  const c = angulos(notas.p.cantoDHit.localToWorld(new Vector3(0.3, 0, 0)).normalize());
  quadros(cabeca(c.yaw, c.pitch));
  os.olhar('down');
  quadros(cabeca(G(75), G(-62)));
  os.olhar('up');
  quadros(cabeca(0, G(-50)));
  assert.ok(notas.alvo.pitch > G(-50) && Math.abs(borda(notas) + 80) < 1e-6, `canto: a âncora guardou a subida (borda ${borda(notas)}°)`);
  ancorada();
  // pinça dupla: no meio do gesto a âncora não puxa de volta, e no fim guarda
  baixa();
  const raio = (yaw, pitch) => new Ray(new Vector3(), new Vector3(0, 0, -1).applyEuler(new Euler(G(pitch), G(yaw), 0, 'YXZ')));
  const maos = (da, ev = []) => os.apontarMaos([{ id: 'a', visible: true, pressed: true, x: -da, y: -50 }, { id: 'b', visible: true, pressed: true, x: da, y: -50 }], ev, raio);
  maos(4, [{ type: 'down', id: 'a', x: -4, y: -50 }, { type: 'down', id: 'b', x: 4, y: -50 }]);
  maos(4); maos(16);
  // as mãos chegam em menos quadros por segundo que a tela: entre um quadro de mão e outro, a âncora não puxa de volta
  quadros(cabeca(0, G(-50)), 3);
  assert.ok(Math.abs(borda(notas) + 80) < 1e-6, `pinça dupla no meio: borda ${borda(notas)}°`);
  os.apontarMaos([{ id: 'a', visible: true, pressed: false, x: -16, y: -50 }, { id: 'b', visible: true, pressed: false, x: 16, y: -50 }], [], raio);
  quadros(cabeca(0, G(-50)));
  assert.ok(notas.alvo.pitch > G(-50) && Math.abs(borda(notas) + 80) < 1e-6, `pinça dupla no fim: borda ${borda(notas)}°`);
  ancorada();
}));

test('Pilha de janelas: o app chamado pelo dock fica por cima (raio e desenho) até 0,84 m, inclusive depois de recarregar; Acompanhar por cima das fixas', () => comRelogio((andar) => {
  const mem = new Map(); // o mesmo armazenamento para "recarregar"
  const novo = () => {
    const { os } = osDeTeste();
    globalThis.localStorage = { getItem: (x) => mem.get(x) ?? null, setItem: (x, v) => mem.set(x, String(v)), removeItem: (x) => mem.delete(x) };
    os.info.fovH = G(77);
    return os;
  };
  let os = novo();
  const quadros = (q = cabeca(0, G(-5)), n = 40) => { for (let i = 0; i < n; i++) { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); } };
  const topo = () => [...os.janelas].sort((a, b) => b.grupo.renderOrder - a.grupo.renderOrder)[0].appId;
  const ids = ['relogio', 'calc', 'notas', 'pcfonte', 'pc', 'sistema'];
  const chamar = (id) => (id === 'pcfonte' ? os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela' }) : os.abrir(id));
  for (const j of [...os.janelas]) os.fechar(j);
  ids.forEach(chamar); // no mesmo rumo: a 5ª e a 6ª chegam ao limite
  quadros();
  // antes: sistema e PC empatavam a 0,84 m pela contagem e o raio ficava com o PC
  for (const id of ['sistema', 'relogio', 'pc', 'notas']) {
    chamar(id); quadros();
    assert.deepEqual([os.olharSobre?.j?.appId, topo()], [id, id], `chamou ${id}`);
  }
  assert.ok(os.janelas.every((j) => j.alvo.dist >= OS.DIST - 0.16 - 1e-9), 'não vem sem limite para perto da cabeça');
  // a 3ª chamada da mesma não chega mais perto
  const d = os.janelas.find((j) => j.appId === 'notas').alvo.dist;
  chamar('notas'); chamar('notas');
  assert.equal(os.janelas.find((j) => j.appId === 'notas').alvo.dist, d);
  // só uma na frente, mas já mais perto (0,88 m): pela contagem a chamada ia a 0,96 m, atrás dela
  for (const j of [...os.janelas]) os.fechar(j);
  os.abrir('relogio', { yaw: 0, pitch: G(-5), w: 0.86, dist: 0.88 });
  os.abrir('calc', { yaw: Math.PI, pitch: G(-5), w: 0.4, dist: 1 });
  quadros();
  chamar('calc'); quadros();
  assert.deepEqual([os.olharSobre?.j?.appId, topo()], ['calc', 'calc'], 'à frente da mais próxima');
  for (const j of [...os.janelas]) os.fechar(j);
  ids.forEach(chamar); for (const id of ['sistema', 'relogio', 'pc', 'notas']) chamar(id);
  quadros();
  // recarregar: a ordem de chamada vem do layout salvo
  os.salvarAgora();
  os = novo();
  for (const j of [...os.janelas]) os.fechar(j);
  os.restaurar();
  quadros();
  assert.equal(os.janelas.length, 6);
  assert.deepEqual([os.olharSobre?.j?.appId, topo()], ['notas', 'notas'], 'depois de recarregar');
  // Acompanhar: a calculadora acompanha e as fixas chamadas depois (mais perto) não a cobrem; chamar ela não a tira de cima
  for (const j of [...os.janelas]) os.fechar(j);
  const calc = os.abrir('calc'); os.abrir('notas'); os.abrir('relogio');
  quadros(cabeca(0, 0));
  os.alternarSeguir(calc);
  quadros(cabeca(0, 0));
  os.abrir('sistema'); os.abrir('pc');
  quadros(cabeca(0, 0));
  assert.ok(calc.alvo.dist < Math.min(...os.janelas.filter((j) => !j.seguir).map((j) => j.alvo.dist)), `acompanhando a ${calc.alvo.dist.toFixed(2)} m, por cima das fixas`);
  os.raiz.updateMatrixWorld(true);
  const c = angulos(calc.p.conteudo.getWorldPosition(new Vector3()).normalize());
  andar(50); os.atualizar(cabeca(c.yaw, c.pitch)); // um quadro só: o raio sai antes de ela andar com a cabeça
  assert.equal(os.olharSobre?.j, calc, 'o centro dela é ela, não a fixa da frente');
  os.abrir('calc');
  assert.ok(calc.seguir, 'chamar pelo dock não desliga o Acompanhar');
}));

test('Pilha de janelas: ordem total (grupos de 1 mm a partir da mais próxima, recência) igual no desenho e na mira, qualquer ordem de abertura', () => comRelogio((andar) => {
  const perm = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  // 0,8400 / 0,8407 / 0,8414 m: com tolerância de 1 mm, A~B e B~C mas não A~C (não transitivo); o desenho dependia da ordem
  // de abertura e a mira escolhia outra. Grupo a partir da mais próxima até +1 mm: {0,8400; 0,8407} e {0,8414}; no grupo,
  // a recência. [dist, frente, yaw]: crescente, decrescente, camadas distantes (a mais perto ganha) e uma janela em outro
  // lugar (yaw 90°) a 0,8395 que não pode puxar o grupo para si e separar as duas sobrepostas
  for (const [W, esperado] of [
    [{ relogio: [0.8400, 1], notas: [0.8407, 2], calc: [0.8414, 3] }, 'notas'],
    [{ relogio: [0.8400, 3], notas: [0.8407, 2], calc: [0.8414, 1] }, 'relogio'],
    [{ relogio: [0.8800, 3], calc: [0.8400, 1], notas: [0.9200, 2] }, 'calc'],
    [{ relogio: [0.8400, 1], notas: [0.8407, 2], sistema: [0.8395, 3, 90] }, 'notas'],
  ]) {
    for (const ordem of perm(Object.keys(W))) {
      const { os } = osDeTeste();
      os.info.fovH = G(77);
      for (const j of [...os.janelas]) os.fechar(j);
      for (const id of ordem) { const j = os.abrir(id, { yaw: G(W[id][2] ?? 0), pitch: 0, w: 0.4, dist: W[id][0], frente: W[id][1] }); j.v = { ...j.alvo }; }
      for (let i = 0; i < 3; i++) { andar(50); os.atualizar(cabeca(0, 0)); }
      const topo = [...os.janelas].filter((j) => !j.alvo.yaw).sort((a, b) => b.grupo.renderOrder - a.grupo.renderOrder)[0].appId;
      assert.deepEqual([topo, os.olharSobre?.j?.appId], [esperado, esperado], `abertura ${ordem}`);
    }
  }
}));

test('Sistema → Janelas: lista as outras com nome e estado, em páginas; R1 traz por cima sem duplicar nem pedir ao PC; R2 volta', () => comRelogio((andar) => {
  const { os, acoes, ctx } = osDeTeste();
  os.info.fovH = G(77);
  for (const j of [...os.janelas]) os.fechar(j);
  const quadros = (n = 3) => { for (let i = 0; i < n; i++) { andar(50); os.atualizar(cabeca(0, 0)); } };
  const sis = os.abrir('sistema', { yaw: 0, pitch: 0, w: 0.6, dist: 1 });
  const rel = os.abrir('relogio', { yaw: G(60), pitch: 0, w: 0.4, dist: 1 });
  const calc = os.abrir('calc', { yaw: G(-60), pitch: 0, w: 0.3, dist: 1 });
  os.abrir('notas', { yaw: G(120), pitch: 0, w: 0.4, dist: 1 });
  os.abrir('pc', { yaw: G(180), pitch: 0, w: 0.4, dist: 1 });
  // janelas do Windows atrás de outra (encobertas): mesmo rumo e mais longe que a do relógio
  const bloco = os.abrir('pcfonte', { fonte: 'window:1:0', nome: 'Bloco de notas', yaw: G(60), pitch: 0, w: 0.5, dist: 1.2 });
  os.abrir('pcfonte', { fonte: 'window:2:0', nome: 'Explorador', yaw: G(60), pitch: 0, w: 0.5, dist: 1.3 });
  os.alternarSeguir(calc);
  quadros();
  const botao = (r) => sis.ui.botoes.find((b) => b.rotulo === r);
  // o botão cabe no cabeçalho, sem encostar em outro
  const bj = botao('Janelas');
  assert.ok(bj && sis.ui.botoes.every((b) => b === bj || b.x >= bj.x + bj.w || b.x + b.w <= bj.x || b.y >= bj.y + bj.h || b.y + b.h <= bj.y));
  bj.acao(); quadros();
  const nomes = () => sis.ui.botoes.map((b) => b.rotulo).filter((r) => !['Voltar', '‹', '›'].includes(r));
  assert.deepEqual(nomes(), ['Relógio', 'Calculadora', 'Notas', 'PC', 'Bloco de notas'], 'as outras (não o próprio Sistema), 5 por página');
  assert.equal(dicaR1({ parte: 'conteudo', j: sis }), '↑↓ no direcional: outra página');
  assert.equal(os.rolar(sis, -1, 5000), true);
  quadros();
  assert.deepEqual(nomes(), ['Explorador']);
  os.rolar(sis, 1, 6000); quadros();
  // a janela do PC encoberta vem por cima: a mesma, no rumo da cabeça, sem janela nova nem vídeo/captura
  const n = os.janelas.length, antes = acoes.length;
  botao('Bloco de notas').acao(); quadros();
  assert.equal(os.janelas.length, n);
  assert.deepEqual(acoes.slice(antes), [], 'nada pedido ao main.js (PC, captura, janela nova)');
  assert.equal(bloco.video, null);
  assert.ok(bloco.frente > Math.max(...os.janelas.filter((j) => j !== bloco).map((j) => j.frente)) && Math.abs(difAng(bloco.alvo.yaw, 0)) < 1e-9);
  // o Sistema volta ao painel: a lista não fica aberta atrás da janela trazida gastando o próximo R2 sem nada à vista
  assert.deepEqual([sis.est.janelas, os.podeVoltarApp, !!botao('Janelas')], [false, false, true]);
  // a que acompanha continua acompanhando
  botao('Janelas').acao(); quadros();
  botao('Calculadora').acao(); quadros();
  assert.ok(calc.seguir && calc.frente > bloco.frente);
  // estado na 2ª linha: acompanha × fixa × janela do PC sem imagem; título longo com … no meio, o nome inteiro no alvo
  const longo = 'Relatório de atendimento de dezembro — Documento 1';
  os.abrir('pcfonte', { fonte: 'window:3:0', nome: longo, yaw: G(90), pitch: 0, w: 0.5, dist: 1 });
  const escrito = [];
  ctx.fillText = (t) => escrito.push(t);
  ctx.measureText = (t) => ({ width: String(t).length * 16 }); // ~fonte de 30 px
  botao('Janelas').acao(); quadros(1);
  for (const e of ['Acompanha a vista', 'Fixa', 'Fixa · sem imagem']) assert.ok(escrito.includes(e), e);
  escrito.length = 0;
  os.rolar(sis, -1, 9000); quadros(1); // o título longo está na 2ª página; neste quadro só o Sistema se redesenha
  assert.ok(!escrito.includes('Aguardando o PC…'), 'só o desenho do Sistema');
  assert.ok(!escrito.includes(longo) && escrito.some((t) => t.startsWith('Relatório') && t.includes('…') && t.endsWith('Documento 1')), JSON.stringify(escrito));
  assert.ok(botao(longo), 'o alvo leva o nome inteiro');
  // R2: volta à tela do Sistema (e não sobra nada para voltar)
  assert.equal(os.podeVoltarApp, true);
  assert.equal(os.voltarApp(), true); quadros();
  assert.deepEqual([os.podeVoltarApp, !!botao('Janelas'), sis.est.paginas], [false, true, 1]);
  assert.equal(rel.seguir, null);
}));

test('Reticências no meio: cabe na largura medida, guarda começo e fim (o sufixo que diferencia), sem partir emoji nem acento', () => {
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }), gs = (t) => Array.from(seg.segment(t), (x) => x.segment);
  const medir = (t) => gs(t).length * 10; // largura por grafema: um emoji de família conta como um
  const a = reticenciasMeio(medir, 'Relatório de atendimento de dezembro — Documento 1', 300);
  const b = reticenciasMeio(medir, 'Relatório de atendimento de dezembro — Documento 2', 300);
  assert.ok(medir(a) <= 300 && a.startsWith('Relatório') && a.endsWith('Documento 1') && a.includes('…'), a);
  assert.notEqual(a, b, 'janelas parecidas continuam distintas');
  assert.equal(reticenciasMeio(medir, 'Editor', 300), 'Editor', 'curto: igual');
  const emoji = '👨‍👩‍👧 Família 🇧🇷 viagem de férias à praia ✈️ fotos 🏖️';
  for (const larg of [60, 120, 200]) {
    const r = reticenciasMeio(medir, emoji, larg), [ini, fim] = r.split('…');
    assert.ok(medir(r) <= larg, `${r} cabe em ${larg}`);
    // começo e fim são grafemas inteiros do original (nenhum emoji ou acento partido)
    const g = gs(emoji), gi = gs(ini), gf = gs(fim);
    assert.deepEqual(g.slice(0, gi.length).join('').trimEnd(), ini);
    assert.deepEqual(g.slice(g.length - gf.length).join('').trimStart(), fim);
  }
});

// cabeça apontando para o pixel (px, py) do conteúdo da janela (o mesmo arco do curvar)
const mirarPixel = (os, j, px, py) => {
  os.raiz.updateMatrixWorld(true);
  const R = j.v.dist, w = j.v.w, a = ((px / j.canvas.width) - 0.5) * w / R;
  const d = angulos(j.p.conteudo.localToWorld(new Vector3((R * Math.sin(a)) / w, 0.5 - py / j.canvas.height, R * (1 - Math.cos(a)))).normalize());
  return cabeca(d.yaw, d.pitch);
};

test('Lista que muda sob a mira (página, linha fechada): confirmação pendente, permanência e pinça não acionam a linha que entrou no lugar', () => {
  for (const caso of ['permanência + página', 'duas etapas + página', 'duas etapas + janela listada fechada', 'pinça + página']) comRelogio((andar) => {
    const { os } = osDeTeste();
    os.info.fovH = G(77);
    for (const j of [...os.janelas]) os.fechar(j);
    const sis = os.abrir('sistema', { yaw: 0, pitch: 0, w: 0.9, dist: 1 });
    const outras = ['Doc A', 'Doc B', 'Doc C', 'Doc D', 'Doc E', 'Doc F', 'Doc G'].map((nome, i) => os.abrir('pcfonte', { fonte: `window:${i}:0`, nome, yaw: G(90 + 20 * i), pitch: 0, w: 0.4, dist: 1 }));
    const quadro = (q) => { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); };
    quadro(cabeca(0, 0)); quadro(cabeca(0, 0));
    sis.ui.botoes.find((b) => b.rotulo === 'Janelas').acao(); quadro(cabeca(0, 0));
    const linha = sis.ui.botoes.find((b) => b.rotulo === 'Doc B'); // 2ª linha da 1ª página
    const q = mirarPixel(os, sis, linha.x + 300, linha.y + 40);
    for (let i = 0; i < 4; i++) quadro(q);
    // antes: a Doc G (2ª linha da 2ª página) ou a Doc C (que subiu no lugar da Doc B) vinha por cima
    const f0 = new Map(outras.map((j) => [j, j.frente]));
    const trazidas = () => outras.filter((j) => os.janelas.includes(j) && j.frente !== f0.get(j)).map((j) => j.nome);
    if (caso.startsWith('permanência')) {
      Object.assign(os.info.mira, { confirmacao: 'permanencia', ms: 1000 });
      for (let i = 0; i < 16; i++) quadro(q); // ~80% do tempo na Doc B
      os.rolar(sis, -1, performance.now()); quadro(q); // ↓ no direcional: a mira fica no mesmo lugar, agora a Doc G
      for (let i = 0; i < 10; i++) quadro(q);
      assert.deepEqual(trazidas(), [], `${caso}: a contagem da Doc B não passa para a Doc G`);
      for (let i = 0; i < 40; i++) quadro(q);
      assert.deepEqual(trazidas(), ['Doc G'], `${caso}: uma permanência inteira na Doc G é escolha`);
    } else if (caso.startsWith('duas')) {
      Object.assign(os.info.mira, { confirmacao: 'duas-etapas', ms: 1000 });
      for (let i = 0; i < 20; i++) quadro(q);
      assert.ok(os.pendente, `${caso}: Confirmar à mostra para a Doc B`);
      if (caso.endsWith('página')) os.rolar(sis, -1, performance.now()); else os.fechar(outras[1]);
      quadro(q);
      os.acionarAlvo({ clique: { item: '#confirmar' } }); // R1 (ou a permanência) no Confirmar 3D
      assert.deepEqual(trazidas(), [], `${caso}: o Confirmar da Doc B não traz outra`);
    } else {
      os.olhar('down'); // pinça ou R1 segurado aperta a Doc B
      os.rolar(sis, -1, performance.now()); quadro(q);
      os.olhar('up'); // solta no mesmo lugar, agora a Doc G
      assert.deepEqual(trazidas(), [], `${caso}: soltar não aciona a linha que trocou`);
    }
  });
});

test('Tiro ao alvo: olhar parado não atira, R1 na mira acerta, errar não conta, alvo nunca sai da área e o recorde fica guardado', () => comRelogio((andar) => {
  for (let k = 0; k < 50; k++) for (let t = 0; t < 31000; t += 97) { // inteiro na área de jogo, abaixo do placar
    const a = alvoTiro(k * 7.3, k, t);
    if (a) assert.ok(a.x - a.r >= -1e-9 && a.x + a.r <= 768 + 1e-9 && a.y - a.r >= 110 - 1e-9 && a.y + a.r <= 640 + 1e-9, JSON.stringify({ k, t, a }));
  }
  const { os } = osDeTeste();
  os.info.fovH = G(77);
  for (const j of [...os.janelas]) os.fechar(j);
  const j = os.abrir('tiro', { yaw: 0, pitch: 0, w: 0.9, dist: 1 });
  const quadro = (q) => { andar(33); os.info.mira.sensorT = performance.now(); os.atualizar(q); };
  const noAlvo = () => { const b = j.ui.botoes.find((x) => x.id === 'alvo0'); return b && mirarPixel(os, j, b.x + b.w / 2, b.y + b.h / 2); };
  quadro(cabeca(0, 0)); quadro(cabeca(0, 0));
  j.ui.botoes.find((b) => b.rotulo === 'Começar').acao();
  andar(400); quadro(cabeca(0, 0));
  assert.ok(j.ui.botoes.find((b) => b.id === 'alvo0'), 'o 1º alvo nasce logo');
  Object.assign(os.info.mira, { confirmacao: 'permanencia', ms: 600 });
  for (let i = 0; i < 30; i++) quadro(noAlvo() ?? cabeca(0, 0)); // 1 s seguindo o alvo com a cabeça
  assert.equal(j.est.acertos.length, 0, 'olhar parado não atira');
  quadro(noAlvo());
  assert.equal(os.confirmar('olhar'), true, 'R1 com a mira no alvo');
  quadro(noAlvo() ?? cabeca(0, 0));
  assert.deepEqual(j.est.acertos, [0]);
  assert.ok(!j.ui.botoes.some((b) => b.id === 'alvo0'), 'o alvo acertado some');
  quadro(mirarPixel(os, j, 384, 80)); // no placar: nada para acertar
  assert.equal(os.confirmar('olhar'), false, 'errou: bipe de nada');
  assert.equal(j.est.acertos.length, 1);
  andar(30000); quadro(cabeca(0, 0));
  assert.deepEqual(j.est.fim, { acertos: 1, novo: true });
  assert.equal(localStorage.getItem('glass.tiro.recorde'), '1');
  assert.ok(j.ui.botoes.some((b) => b.rotulo === 'Jogar de novo'));
}));

test('Dock no limite de −40° na altura da barra de uma janela grande (a Tela do PC medida no A23): a mira pega barra, ×, ⛶, ◎ e cantos sem o dock abrir; abaixo da barra ele abre', () => comRelogio((andar) => {
  const { os } = osDeTeste();
  os.info.fovH = G(88.6);
  for (const j of [...os.janelas]) os.fechar(j);
  const quadros = (q, n = 30) => { for (let i = 0; i < n; i++) { andar(50); os.info.mira.sensorT = performance.now(); os.atualizar(q); } };
  const j = os.abrir('relogio', { yaw: 0, pitch: G(-8.1), w: 1.932, dist: 0.96 }); // 16:9, como a Tela inteira no A23
  quadros(cabeca(0, 0), 80);
  const b = graus(j.v.pitch - fundoControles(j));
  assert.ok(Math.abs(graus(os.dock.rotation.x) + 40) < 0.1 && b < -38, `dock no limite e a barra na altura dele (${b.toFixed(1)}°)`);
  for (const parte of ['barra', 'fechar', 'cinema', 'seguir', 'cantoE', 'cantoD']) {
    quadros(cabeca(0, 0), 10); // vem de cima, descendo pelo conteúdo até o controle
    os.raiz.updateMatrixWorld(true);
    const a = angulos(j.p[parte].getWorldPosition(new Vector3()).normalize());
    for (let p = graus(a.pitch) + 12; p > graus(a.pitch); p -= 2) quadros(cabeca(a.yaw, G(p)), 2);
    quadros(cabeca(a.yaw, a.pitch), 10);
    assert.deepEqual([os.dock.visible, os.olharSobre?.j === j, os.olharSobre?.parte], [false, true, parte], parte);
  }
  quadros(cabeca(0, 0), 10);
  os.raiz.updateMatrixWorld(true);
  const barra = angulos(j.p.barra.getWorldPosition(new Vector3()).normalize());
  for (let p = graus(barra.pitch) + 12; p > graus(barra.pitch); p -= 2) quadros(cabeca(0, G(p)), 2);
  quadros(cabeca(0, barra.pitch), 10);
  assert.equal(os.confirmar('olhar'), true, 'R1 na barra');
  assert.ok(os.movendo, 'a janela vai com a mira');
  os.cancelarMover();
  quadros(cabeca(0, G(b - 3)), 10);
  assert.equal(os.dock.visible, true, 'abaixo da barra o dock abre');
}));

// Visão: protótipo de pré-correção digital da visão para VR Box (WebGL2 via three.js). Página: visao.html.
// Cada olho é uma metade da tela, com o seu perfil. Caminho de cada olho:
//   conteúdo (texto, padrões, foto, vídeo ou 3D) → compor (IPD, deslocamento, distorção da lente) → tela do olho em luz
//   linear → pré-correção (Wiener num passo, ou otimização com restrição [0,1] em várias iterações) → cache → tela.
// A pré-correção vem por último porque trabalha em pixels exatos da tela: nada é reamostrado depois dela.
import * as THREE from 'three';
import { ppiDaTela } from '../perfis.js';
import { nucleos, lambdaDe, pxPorDioptria } from './optica.js';
import { estimador, entender, entenderHora, eixoDaHora, ETAPAS } from './exame.js';
import { criarVoz } from './voz.js';
import * as quadros from './conteudo.js';
import { criarCena3D } from './cena3d.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#tela');

// ---------- configuração e perfis salvos ----------
const OLHO = { modo: 'auto', s: 0, c: 0, eixo: 0, lca: 0, forca: 0.6, contraste: 0.8, nitidez: 1 };
const ORIGINAL = { ...OLHO, modo: 'original' };
const lerJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const PADRAO = {
  ipd: Math.min(74, Math.max(54, Number(lerJSON('glass.ipd')) || 63)), // o mesmo IPD do Glass
  // shortcut: distorção do VR Box chutada (k do Glass se o usuário já mediu no 🩺 Alinhamento); ajustar nos Padrões
  k: lerJSON('glass.perfil')?.ajusteDist?.['vr-direto'] ?? [0.2, 0.1],
  // 10 iterações: 89–100% do ganho no texto (simulação, docs/visao/comparacao.md)
  focal: 45, pupila: 4, raio: 30, iteracoes: 10, porQuadro: 3, desloc: [[0, 0], [0, 0]], olhos: [OLHO, OLHO],
};
const copia = (x) => JSON.parse(JSON.stringify(x));
const completar = (c = {}) => ({ ...copia(PADRAO), ...copia(c), olhos: [0, 1].map((i) => ({ ...OLHO, ...c.olhos?.[i] })) });
const loja = lerJSON('glass.visao') ?? {};
let cfg = completar(loja.atual);
const perfis = loja.perfis ?? {};
const guardar = () => { try { localStorage.setItem('glass.visao', JSON.stringify({ atual: cfg, perfis })); } catch { /* aba privada */ } };

// ---------- WebGL ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.autoClear = false;
const FLOAT = renderer.extensions.has('EXT_color_buffer_float'); // resíduo com sinal e luz linear sem degraus
const TIPO = FLOAT ? THREE.HalfFloatType : THREE.UnsignedByteType;
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
const camQuad = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = 'void main() { gl_Position = vec4(position.xy, 0., 1.); }';
const SRGB = `
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 srgb(vec3 c) { c = clamp(c, 0., 1.); return mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - 0.055, step(0.0031308, c)); }`;
const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });

// conteúdo → olho: tangente do ângulo visto = (pixel − centro)/fpx; a lente aumenta as bordas, então mostra-se em t o
// que deveria estar em t·(1 + k1·t² + k2·t⁴) (pré-distorção em barril)
const compor = material(`${SRGB}
uniform sampler2D fonte; uniform bool srgbIn, oculto; uniform vec2 centro, k; uniform float fpx; uniform vec4 janela;
out highp vec4 cor;
void main() {
  vec2 t = (gl_FragCoord.xy - centro) / fpx;
  float r2 = dot(t, t);
  vec2 uv = (t * (1. + k.x * r2 + k.y * r2 * r2) - janela.xy) / janela.zw;
  vec3 c = vec3(0.);
  if (!oculto && all(greaterThanEqual(uv, vec2(0.))) && all(lessThanEqual(uv, vec2(1.)))) {
    c = texture(fonte, uv).rgb;
    if (srgbIn) c = linear(c);
  }
  cor = vec4(c, 1.);
}`, { fonte: { value: null }, srgbIn: { value: true }, oculto: { value: false }, centro: { value: [0, 0] }, k: { value: [0, 0] }, fpx: { value: 1 }, janela: { value: [0, 0, 1, 1] } });

// Pré-correção. etapa 0: convolução direta (Wiener, nitidez, original) com contraste a em volta de 0,5;
// 1: resíduo P∗d − t'; 2: passo do gradiente projetado d ← clamp(d − μ(P∗resíduo + λ(d − t'))); 3: d = t';
// 4: luz linear → sRGB; 5: cópia. t' = 0,5 + a(t − 0,5) deixa margem para o pré-borrão caber em [0,1].
// A PSF é simétrica em relação ao centro (P·(−ρ) = −P·ρ), então correlação = convolução e Pᵀ = P.
const proc = material(`${SRGB}
uniform sampler2D fonte, alvo, atual;
uniform vec3 w[225]; // pesos RGB do núcleo (uniform: 1,6× mais rápido que textura no Adreno 610)
uniform int R, etapa; uniform vec2 origem, centro; uniform vec4 lim; uniform float raio2, a, mu, lambda;
out highp vec4 cor;
vec3 alvoEsc(ivec2 p) { return 0.5 + a * (texelFetch(alvo, p, 0).rgb - 0.5); }
vec3 conv(ivec2 p) {
  vec3 s = vec3(0.);
  int n = 2 * R + 1;
  for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++)
    s += w[(y + R) * n + x + R] * texelFetch(fonte, clamp(p + ivec2(x, y), ivec2(lim.xy), ivec2(lim.zw)), 0).rgb;
  return s;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy - origem);
  vec2 d = gl_FragCoord.xy - origem - centro;
  bool dentro = dot(d, d) < raio2; // fora da área útil da lente não gasta GPU (mas leva o mesmo contraste, sem anel)
  vec3 v;
  if (etapa == 0) v = clamp(0.5 + a * ((dentro ? conv(p) : texelFetch(fonte, p, 0).rgb) - 0.5), 0., 1.);
  else if (etapa == 1) v = dentro ? conv(p) - alvoEsc(p) : vec3(0.);
  else if (etapa == 2) { vec3 x = texelFetch(atual, p, 0).rgb; v = dentro ? clamp(x - mu * (conv(p) + lambda * (x - alvoEsc(p))), 0., 1.) : x; }
  else if (etapa == 3) v = alvoEsc(p);
  else if (etapa == 4) v = srgb(texelFetch(fonte, p, 0).rgb);
  else v = texelFetch(fonte, p, 0).rgb;
  cor = vec4(v, 1.);
}`, Object.fromEntries(['fonte', 'alvo', 'atual', 'w', 'R', 'etapa', 'origem', 'centro', 'lim', 'raio2', 'a', 'mu', 'lambda'].map((k) => [k, { value: null }])));

// ---------- geometria: cada olho é meia tela; o centro da imagem fica no eixo da lente (IPD) ----------
const L = { W: 2, H: 1, olhos: [], fpx: 1, ppd: 1, pxmm: 1 };
let versao = 1; // sobe quando o conteúdo parado ou a geometria mudam (invalida a composição e o cache)
const motores = [0, 1].map(() => ({ cache: new Map(), livres: [], trab: null, feitas: 0, cur: 0, composta: 0 }));
const descartar = (rt) => rt?.dispose();
function medir() {
  const ppi = ppiDaTela(screen.width * devicePixelRatio, screen.height * devicePixelRatio);
  // aparelho sem densidade medida (PC, outro celular): ~400 ppi, encolhido até os dois olhos caberem na prévia
  L.pxmm = ppi ? ppi / 25.4 : Math.min(400 / 25.4, L.W / (2 * cfg.ipd)); L.fpx = L.pxmm * cfg.focal; L.ppd = (L.fpx * Math.PI) / 180;
  const meio = Math.floor(L.W / 2);
  L.olhos = [0, 1].map((i) => {
    const x = i ? meio : 0, w = i ? L.W - meio : meio;
    const cx = L.W / 2 + (i ? 1 : -1) * (cfg.ipd / 2) * L.pxmm + cfg.desloc[i][0] * L.pxmm - x, cy = L.H / 2 + cfg.desloc[i][1] * L.pxmm;
    const tmax = Math.max(...[[0, 0], [w, 0], [0, L.H], [w, L.H]].map(([px, py]) => Math.hypot(px - cx, py - cy))) / L.fpx;
    const T = Math.min(1.2, tmax * (1 + cfg.k[0] * tmax ** 2 + cfg.k[1] * tmax ** 4)); // meio-campo do 3D (tangente)
    return { x, w, h: L.H, centro: [cx, cy], T };
  });
  motores.forEach((M, i) => {
    const o = L.olhos[i], rt = (tipo, extra) => new THREE.WebGLRenderTarget(o.w, o.h, { type: tipo, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, ...extra });
    [M.tela, M.res, ...(M.d ?? []), ...M.livres, ...[...M.cache.values()].map((e) => e.rt)].forEach(descartar);
    M.tela = rt(TIPO); M.res = rt(TIPO); M.d = [rt(TIPO), rt(TIPO)]; M.novoRT = () => rt(THREE.UnsignedByteType);
    M.cache.clear(); M.livres = []; M.trab = null;
    const lado = Math.min(1536, Math.round(2 * o.T * L.fpx * 0.8));
    descartar(M.olho3d);
    M.olho3d = new THREE.WebGLRenderTarget(lado, lado, { type: TIPO, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    M.cam = new THREE.PerspectiveCamera((2 * Math.atan(o.T) * 180) / Math.PI, 1, 0.05, 50);
  });
  versao++;
  desenharConteudo();
  posicionarHud();
}
new ResizeObserver(([e]) => {
  const s = e.devicePixelContentBoxSize?.[0]; // pixels físicos exatos: a pré-correção não pode ser reescalada
  L.W = s ? s.inlineSize : Math.round(e.contentRect.width * devicePixelRatio);
  L.H = s ? s.blockSize : Math.round(e.contentRect.height * devicePixelRatio);
  renderer.setSize(L.W, L.H, false);
  medir(); pedir();
}).observe(canvas);

// ---------- conteúdo ----------
const A = 0.5; // meia altura do quadro 2D em tangente (±26,6°)
let conteudo = 'texto', estimulo = null; // estimulo: o quadro do exame ({ tipo, destaque }) por cima do conteúdo
const tela2D = document.createElement('canvas');
const tex2D = new THREE.CanvasTexture(tela2D);
const video = Object.assign(document.createElement('video'), { loop: true, playsInline: true, crossOrigin: 'anonymous' });
const texVideo = new THREE.VideoTexture(video);
for (const t of [tex2D, texVideo]) { t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; }
let fotoImg = null, janela2D = [-A, -A, 2 * A, 2 * A];
const cena3d = criarCena3D();
const tipoAtual = () => estimulo?.tipo ?? conteudo;
const dinamico = () => tipoAtual() === '3d' || (tipoAtual() === 'video' && !video.paused && video.readyState >= 2);

function desenharConteudo() {
  const tipo = tipoAtual(), lado = Math.max(64, Math.round(2 * A * L.fpx));
  let asp = 1;
  if (tipo === 'video') asp = video.videoWidth / video.videoHeight || 16 / 9;
  else if (tipo !== '3d') {
    asp = tipo === 'foto' && fotoImg ? Math.min(1.6, fotoImg.width / fotoImg.height) : 1;
    tela2D.width = Math.round(lado * asp); tela2D.height = lado;
    const ctx = tela2D.getContext('2d');
    if (tipo === 'foto') fotoImg ? quadros.foto(ctx, tela2D.width, lado, fotoImg) : quadros.texto(ctx, tela2D.width, lado, L.ppd);
    else if (tipo === 'relogio') quadros.relogio(ctx, lado, lado, L.ppd, estimulo?.destaque);
    else quadros[tipo === 'padroes' ? 'padroes' : 'texto'](ctx, lado, lado, L.ppd);
    tex2D.needsUpdate = true;
  }
  janela2D = [-A * asp, -A, 2 * A * asp, 2 * A];
  versao++; pedir();
}
function escolherConteudo(c) {
  conteudo = c;
  if (c !== 'video') video.pause();
  if (c === 'foto' && !fotoImg) { // foto padrão: um dos panoramas CC0 do Glass (recorte central)
    const img = new Image();
    img.onload = () => { fotoImg = img; desenharConteudo(); };
    img.src = '/mundos/shanghai_bund.jpg';
  }
  document.querySelectorAll('#conteudos button').forEach((b) => b.classList.toggle('ativo', b.dataset.c === c));
  desenharConteudo();
}

// ---------- motor de pré-correção ----------
const nucCache = new Map();
function nucleo(p) {
  const chave = JSON.stringify([p.modo, p.s, p.c, p.eixo, p.lca, p.forca, p.nitidez, cfg.pupila, L.ppd.toFixed(2)]);
  let k = nucCache.get(chave);
  if (!k) {
    const r = nucleos(p, { pupilaMm: cfg.pupila, pxPorGrau: L.ppd });
    k = { w: r.rgb, R: (r.n - 1) / 2, negativos: r.negativos };
    if (nucCache.size > 64) nucCache.delete(nucCache.keys().next().value);
    nucCache.set(chave, k);
  }
  return k;
}
function efetivo(o) {
  let modo = o.modo === 'auto' ? (dinamico() ? 'wiener' : 'otimizado') : o.modo;
  if (modo === 'otimizado' && !FLOAT) modo = 'wiener';
  return { ...o, modo };
}
const chaveDe = (p) => JSON.stringify([p.modo, p.s, p.c, p.eixo, p.lca, p.forca, p.contraste, p.nitidez, cfg.pupila, cfg.raio, cfg.iteracoes, dinamico() ? 'din' : versao]);

let original = false, exibicao = null; // exibicao: o que o exame mostra em cada olho (null = olho no escuro)
const exibir = (i) => (exibicao ? exibicao[i] : original ? ORIGINAL : cfg.olhos[i]);
const preparos = []; // { olho, params, ok }: o exame pede as duas opções prontas antes de mostrar

function passar(i, rt, etapa, u) {
  const o = L.olhos[i], U = proc.uniforms;
  Object.assign(U.origem, { value: rt ? [0, 0] : [o.x, 0] });
  U.centro.value = o.centro; U.lim.value = [0, 0, o.w - 1, o.h - 1];
  U.raio2.value = (cfg.raio * L.pxmm) ** 2; U.etapa.value = etapa;
  for (const [k, v] of Object.entries(u)) U[k].value = v?.isWebGLRenderTarget ? v.texture : v;
  if (rt) renderer.setRenderTarget(rt);
  else { renderer.setRenderTarget(null); renderer.setViewport(o.x, 0, o.w, o.h); renderer.setScissor(o.x, 0, o.w, o.h); renderer.setScissorTest(true); }
  quad.material = proc;
  renderer.render(quad, camQuad);
}

function comporOlho(i) {
  const M = motores[i], o = L.olhos[i], U = compor.uniforms, tipo = tipoAtual();
  if (tipo === '3d') {
    M.cam.position.set(((i ? 1 : -1) * cfg.ipd) / 2000, 0, 0);
    renderer.setRenderTarget(M.olho3d); renderer.setScissorTest(false); renderer.clear();
    renderer.render(cena3d.cena, M.cam);
  }
  U.fonte.value = tipo === '3d' ? M.olho3d.texture : tipo === 'video' ? texVideo : tex2D;
  U.srgbIn.value = tipo !== '3d'; // o 3D já sai em luz linear do three
  U.oculto.value = false; U.centro.value = o.centro; U.k.value = cfg.k; U.fpx.value = L.fpx;
  U.janela.value = tipo === '3d' ? [-o.T, -o.T, 2 * o.T, 2 * o.T] : janela2D;
  renderer.setRenderTarget(M.tela); renderer.setScissorTest(false);
  quad.material = compor;
  renderer.render(quad, camQuad);
}

// um quadro de trabalho do olho i (só um resultado por quadro); devolve true se ainda falta algo
function trabalharOlho(i, din) {
  const M = motores[i];
  const alvos = [exibir(i), ...preparos.filter((p) => p.olho === i).map((p) => p.params)].filter(Boolean).map(efetivo);
  const p = alvos.find((x) => din || !M.cache.get(chaveDe(x))?.completo);
  if (!p) return false;
  if (M.composta !== versao || din) { comporOlho(i); M.composta = versao; }
  const chave = chaveDe(p), k = nucleo(p);
  let ent = M.cache.get(chave);
  if (!ent) {
    if (M.cache.size >= 6) { // descarta o menos usado que ninguém está pedindo
      const pedidas = new Set(alvos.map(chaveDe));
      const [velha] = [...M.cache].filter(([c]) => !pedidas.has(c)).sort((x, y) => x[1].usado - y[1].usado);
      if (velha) { M.livres.push(velha[1].rt); M.cache.delete(velha[0]); }
    }
    ent = { rt: M.livres.pop() ?? M.novoRT(), completo: false, inicio: performance.now(), usado: performance.now() };
    M.cache.set(chave, ent);
  }
  if (M.trab !== chave) { M.trab = chave; M.feitas = 0; }
  if (p.modo === 'otimizado') {
    const lambda = lambdaDe(p.forca), base = { alvo: M.tela, w: k.w, R: k.R, a: p.contraste };
    if (M.feitas === 0) passar(i, M.d[M.cur], 3, base);
    const n = din ? cfg.porQuadro : Math.min(cfg.porQuadro, cfg.iteracoes - M.feitas);
    for (let j = 0; j < n; j++) {
      passar(i, M.res, 1, { ...base, fonte: M.d[M.cur] });
      passar(i, M.d[1 - M.cur], 2, { ...base, fonte: M.res, atual: M.d[M.cur], mu: 1.9 / (1 + lambda), lambda });
      M.cur ^= 1;
    }
    M.feitas += Math.max(n, din ? 0 : 1);
  } else {
    passar(i, M.d[M.cur], 0, { fonte: M.tela, w: k.w, R: k.R, a: p.modo === 'wiener' ? p.contraste : 1 });
    M.feitas = cfg.iteracoes;
  }
  passar(i, ent.rt, 4, { fonte: M.d[M.cur] });
  if (M.feitas >= cfg.iteracoes && !ent.completo) { ent.completo = true; metricas.msPronto = Math.round(performance.now() - ent.inicio); }
  return true;
}

const metricas = { qps: 0, msQuadro: 0, msPronto: 0, quadros: 0 };
let pedido = 0, contagem = 0, inicioContagem = performance.now();
const ultimaExibida = [null, null];
function pedir() { pedido ||= requestAnimationFrame(quadro); }
function quadro(t) {
  pedido = 0;
  if (!L.olhos.length) return; // antes da primeira medida da tela
  const din = dinamico(), t0 = performance.now();
  if (tipoAtual() === '3d') cena3d.animar(t);
  let falta = false;
  for (const i of [0, 1]) falta = trabalharOlho(i, din) || falta;
  renderer.setRenderTarget(null); renderer.setScissorTest(false); renderer.setViewport(0, 0, L.W, L.H);
  renderer.setClearColor(0x000000); renderer.clear();
  for (const i of [0, 1]) {
    const p = exibir(i), ent = p && (motores[i].cache.get(chaveDe(efetivo(p))) ?? ultimaExibida[i]);
    if (!p || !ent) continue;
    ent.usado = t0; ultimaExibida[i] = ent;
    passar(i, null, 5, { fonte: ent.rt });
  }
  for (const pr of [...preparos]) {
    if (motores[pr.olho].cache.get(chaveDe(efetivo(pr.params)))?.completo) { preparos.splice(preparos.indexOf(pr), 1); pr.ok(); }
  }
  // O Chrome do A23 não tem timer de GPU (EXT_disjoint_timer_query); sincronizar com readPixels drena vários quadros da
  // fila e exagera. Então: quadros por segundo e intervalo médio quando há movimento; tempo até ficar pronto quando parado.
  metricas.quadros++; contagem++;
  if (t0 - inicioContagem > 1000) {
    metricas.qps = Math.round((contagem * 1000) / (t0 - inicioContagem));
    metricas.msQuadro = Math.round((t0 - inicioContagem) / contagem);
    contagem = 0; inicioContagem = t0; atualizarTextos();
  }
  metricas.ocioso = !falta && !din && !preparos.length;
  if (!metricas.ocioso) pedir();
  else atualizarTextos();
}

// ---------- interface ----------
const hud = [$('#hud0'), $('#hud1')];
function posicionarHud() {
  L.olhos.forEach((o, i) => { hud[i].style.left = `${(o.x + o.centro[0]) / devicePixelRatio}px`; });
}
const nomesModo = { otimizado: 'otimizado', wiener: 'Wiener', nitidez: 'nitidez comum', original: 'original' };
let textoExame = null;
function atualizarTextos() {
  const din = dinamico();
  [0, 1].forEach((i) => {
    const p = exibir(i);
    hud[i].textContent = textoExame?.[i] ?? (p ? `${original ? 'ORIGINAL' : `PROCESSADO · ${nomesModo[efetivo(p).modo]}`}${din ? ` · ${metricas.qps} qps` : ''}` : '');
  });
  $('#metricas').textContent = `${din ? `${metricas.qps} qps · ${metricas.msQuadro} ms por quadro` : `imagem parada: pronta em ${metricas.msPronto} ms (${cfg.iteracoes} iterações)`}${FLOAT ? '' : ' · sem float: otimizado indisponível'}`;
}

const CAMPOS = [ // [chave, rótulo, opções | [min, max, passo], do olho?]
  ['modo', 'Algoritmo', ['auto', 'otimizado', 'wiener', 'nitidez', 'original'], true],
  ['s', 'Desfoque (px de raio)', [0, 6, 0.25], true], ['c', 'Astigmatismo (px)', [0, 4, 0.25], true], // s + c/2 > 6 é limitado
  ['eixo', 'Eixo do astigmatismo (°)', [0, 175, 5], true], ['lca', 'Cor por canal (−1, 0, +1)', [-1, 1, 1], true],
  ['forca', 'Força da correção', [0, 1, 0.05], true], ['contraste', 'Contraste (menos = mais margem)', [0.4, 1, 0.05], true],
  ['nitidez', 'Nitidez comum (só no modo nitidez)', [0, 3, 0.1], true],
  ['dx', 'Imagem: horizontal (mm)', [-8, 8, 0.25], true], ['dy', 'Imagem: vertical (mm)', [-8, 8, 0.25], true],
  ['ipd', 'Distância entre olhos, IPD (mm)', [54, 74, 0.5]], ['k1', 'Distorção da lente k1', [0, 0.8, 0.01]], ['k2', 'Distorção da lente k2', [0, 0.8, 0.01]],
  ['focal', 'Focal da lente (mm)', [30, 60, 1]], ['pupila', 'Pupila (mm)', [2, 7, 0.5]], ['raio', 'Raio processado (mm)', [10, 45, 1]],
  ['iteracoes', 'Iterações (imagem parada)', [1, 100, 1]], ['porQuadro', 'Iterações por quadro', [1, 10, 1]],
];
const GEOMETRIA = new Set(['dx', 'dy', 'ipd', 'k1', 'k2', 'focal']);
let olhoSel = 0;
const ler = (k) => ({ dx: cfg.desloc[olhoSel][0], dy: cfg.desloc[olhoSel][1], k1: cfg.k[0], k2: cfg.k[1] }[k] ?? (k in OLHO ? cfg.olhos[olhoSel][k] : cfg[k]));
function gravar(k, v) {
  if (k === 'dx' || k === 'dy') cfg.desloc[olhoSel][k === 'dx' ? 0 : 1] = v;
  else if (k === 'k1' || k === 'k2') cfg.k[k === 'k1' ? 0 : 1] = v;
  else if (k in OLHO) cfg.olhos[olhoSel][k] = v;
  else cfg[k] = v;
  guardar();
  if (GEOMETRIA.has(k)) medir(); else versao += k === 'raio' || k === 'pupila' ? 1 : 0;
  pedir();
}
function montarCampos() {
  $('#campos').replaceChildren(...CAMPOS.map(([k, rotulo, op, doOlho]) => {
    const l = document.createElement('label'), val = document.createElement('output');
    l.textContent = `${rotulo}${doOlho ? ` · ${olhoSel ? 'direito' : 'esquerdo'}` : ''} `;
    let e;
    if (typeof op[0] === 'string') {
      e = document.createElement('select');
      e.append(...op.map((x) => new Option(x, x)));
      e.value = ler(k);
      e.onchange = () => gravar(k, e.value);
    } else {
      e = Object.assign(document.createElement('input'), { type: 'range', min: op[0], max: op[1], step: op[2], value: ler(k) });
      val.textContent = ler(k);
      e.oninput = () => { val.textContent = e.value; gravar(k, Number(e.value)); };
    }
    e.name = k;
    l.append(val, e);
    return l;
  }));
  document.querySelectorAll('#olhoSel button').forEach((b) => b.classList.toggle('ativo', Number(b.dataset.o) === olhoSel));
}
function listarPerfis() {
  $('#perfis').replaceChildren(new Option('(perfis salvos)', ''), ...Object.keys(perfis).map((n) => new Option(n, n)));
}
const passo = (t) => { $('#passo').textContent = t; };

async function entrarVR() {
  document.body.classList.add('vr');
  try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); } catch { /* desktop ou sem permissão: segue na janela */ }
  try { await navigator.wakeLock?.request('screen'); } catch { /* sem trava de tela */ }
  pedir();
}
function sairVR() {
  document.body.classList.remove('vr');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (exame) exame.cancelar();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) sairVR(); });

$('#vr').onclick = () => { passo('Toque na tela (ou A no controle) para alternar original e processado. Voltar (B) sai.'); entrarVR(); };
$('#exame').onclick = () => rodarExame();
$('#conteudos').onclick = (e) => {
  const c = e.target.dataset?.c;
  if (!c) return;
  if (c === 'foto' || c === 'video') { const f = $('#arquivo'); f.accept = c === 'foto' ? 'image/*' : 'video/*'; f.dataset.c = c; f.click(); }
  escolherConteudo(c);
};
$('#arquivo').onchange = (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  if (e.target.dataset.c === 'foto') {
    const img = new Image();
    img.onload = () => { fotoImg = img; escolherConteudo('foto'); };
    img.src = url;
  } else {
    video.src = url;
    video.onloadeddata = () => { desenharConteudo(); escolherConteudo('video'); };
    video.play().catch(() => { video.muted = true; video.play(); });
    video.onplay = video.onpause = () => { versao++; pedir(); };
  }
};
$('#olhoSel').onclick = (e) => { if (e.target.dataset.o) { olhoSel = Number(e.target.dataset.o); montarCampos(); } };
$('#salvar').onclick = () => {
  const nome = $('#nome').value.trim() || `Perfil ${Object.keys(perfis).length + 1}`;
  perfis[nome] = copia(cfg); guardar(); listarPerfis(); $('#perfis').value = nome;
  passo(`Perfil "${nome}" salvo neste celular.`);
};
$('#carregar').onclick = () => { const n = $('#perfis').value; if (perfis[n]) { cfg = completar(perfis[n]); guardar(); montarCampos(); medir(); passo(`Usando o perfil "${n}".`); } };
$('#apagar').onclick = () => { const n = $('#perfis').value; if (perfis[n]) { delete perfis[n]; guardar(); listarPerfis(); passo(`Perfil "${n}" apagado.`); } };

function alternar() { original = !original; atualizarTextos(); pedir(); }
canvas.addEventListener('click', () => { if (exame) exame.clique(); else alternar(); });
addEventListener('keydown', (e) => {
  if (exame) return exame.tecla(e);
  if (e.key === ' ') { e.preventDefault(); alternar(); }
  if (e.key === 'Escape') sairVR();
});
addEventListener('pointermove', (e) => exame?.mover(e));

// ---------- exame ----------
const voz = criarVoz();
let exame = null;
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const preparar = (i, params) => new Promise((ok) => { preparos.push({ olho: i, params, ok }); pedir(); });
const pxD = () => pxPorDioptria(cfg.pupila, L.ppd);

async function rodarExame() {
  if (exame) return;
  let esperando = null, hora = 0, escolha = null, movX = 0, movY = 0;
  const cancelado = Symbol('cancelado');
  exame = {
    responder(r) { if (esperando?.hora && r === '=') r = 0; // "iguais" no relógio = nenhuma linha diferente
      if (r != null && esperando && (esperando.tipos.includes(r) || r === 'parar')) { const e = esperando; esperando = null; e.ok(r); } },
    cancelar() { exame.responder('parar'); },
    clique() { exame.responder(esperando?.hora ? hora : escolha ?? (esperando?.tipos.includes('repetir') ? 'repetir' : 'ok')); },
    tecla(e) {
      const r = { ArrowRight: 'B', ArrowLeft: 'A', ArrowUp: '=', ArrowDown: '=', r: 'repetir', R: 'repetir', Enter: 'ok', ' ': 'ok', Escape: 'parar' }[e.key];
      if (esperando?.hora && /^[0-9]$/.test(e.key)) return exame.responder(Number(e.key));
      if (r) { e.preventDefault(); exame.responder(r); }
    },
    // controle do VR Box no modo mouse: o direcional mexe o ponteiro; A (clique) confirma
    mover(e) {
      if (!esperando) return;
      movX += e.movementX; movY += e.movementY;
      if (esperando.hora && Math.abs(movX) > 60) { hora = (((hora + Math.sign(movX) - 1) % 12) + 12) % 12 + 1; movX = 0; estimulo = { tipo: 'relogio', destaque: hora }; desenharConteudo(); }
      else if (!esperando.hora && Math.abs(movX) > 40) { escolha = movX > 0 ? 'B' : 'A'; movX = movY = 0; dizer(escolha === 'B' ? '→ melhor (A confirma)' : '← pior (A confirma)'); }
      else if (!esperando.hora && Math.abs(movY) > 40) { escolha = '='; movX = movY = 0; dizer('igual (A confirma)'); }
    },
  };
  const aguardar = (tipos, comHora = false) => new Promise((ok) => { escolha = null; hora = 0; movX = movY = 0; esperando = { tipos, ok, hora: comHora }; });
  exame.pergunta = () => (esperando ? (esperando.hora ? 'hora' : esperando.tipos.includes('A') ? 'comparar' : 'ok') : null);
  const dizer = (t) => { textoExame = [t, t]; atualizarTextos(); };
  const falar = async (t) => { dizer(t); await voz.falar(t); };
  const checar = (r) => { if (r === 'parar') throw cancelado; return r; };
  let falas = 0;
  async function comparar(i, pA, pB, frase) {
    dizer('preparando…'); exame.par = [pA, pB];
    await preparar(i, efetivo(pA));
    for (;;) {
      exibicao = i ? [null, pA] : [pA, null]; dizer('1'); pedir();
      await Promise.all([voz.falar(frase?.[0] ?? 'Assim…'), preparar(i, efetivo(pB)), esperar(800)]); // a 2 fica pronta enquanto fala
      exibicao = i ? [null, pB] : [pB, null]; dizer('2'); pedir();
      const r = aguardar(['A', 'B', '=', 'repetir']);
      await voz.falar(frase?.[1] ?? (falas++ < 3 ? 'ou assim? Melhor ou pior?' : 'ou assim?'));
      if (checar(await r) !== 'repetir') return r;
    }
  }
  voz.escutar((alts) => {
    for (const a of alts) {
      const r = esperando?.hora ? entenderHora(a) ?? entender(a) : entender(a);
      if (r != null && esperando) return exame.responder(r);
    }
    dizer(`não entendi: "${alts[0]}"`);
  });
  const novos = copia(cfg.olhos);
  try {
    await entrarVR();
    estimulo = { tipo: 'texto' }; desenharConteudo();
    exibicao = [ORIGINAL, ORIGINAL];
    const comoResponder = voz.ouvidoOk ? 'Responda falando.' : 'Sem microfone: use o controle. Direita é melhor, esquerda é pior, para cima é igual, A confirma.';
    await falar(`Exame de nitidez. Ele não mede o seu grau e não substitui o oftalmologista. ${comoResponder} Gire o foco do VR Box até o olho que enxerga melhor ficar o mais nítido possível. Depois diga pronto.`);
    checar(await aguardar(['ok']));
    for (const i of [0, 1]) {
      const o = { ...OLHO }, ests = {};
      novos[i] = o;
      let astig = false;
      exibicao = i ? [null, ORIGINAL] : [ORIGINAL, null];
      await falar(`Agora o olho ${i ? 'direito' : 'esquerdo'}. O outro fica no escuro. Vou mostrar duas versões: diga melhor ou pior, igual, ou repete.`);
      for (const et of ETAPAS) {
        if (et.id === 'relogio') {
          estimulo = { tipo: 'relogio' }; desenharConteudo();
          await preparar(i, efetivo(o)); exibicao = i ? [null, o] : [o, null];
          const r = aguardar([0, ...Array.from({ length: 12 }, (_, h) => h + 1)], true);
          await falar('Olhe o relógio. Se alguma linha parece mais escura ou mais nítida que as outras, diga a hora dela. Se todas parecem iguais, diga iguais.');
          const h = checar(await r);
          astig = h > 0;
          if (astig) o.eixo = eixoDaHora(h);
          estimulo = { tipo: 'texto' }; desenharConteudo();
          continue;
        }
        if (et.astig && !astig) continue;
        if (et.id === 'final') {
          const r = await comparar(i, { ...o, modo: 'original' }, o, ['Por último. Sem correção…', 'ou com correção? Melhor ou pior?']);
          if (r === 'A') { o.modo = 'original'; await falar('Neste olho a correção não ajudou. Deixei desligada.'); }
          continue;
        }
        const e = (ests[et.id] ??= estimador({ ...et.est, ...(et.param === 'eixo' && { inicio: [o.eixo, (o.eixo + 20) % 180] }) }));
        if (et.mais) e.limite += et.mais;
        while (!e.terminou()) {
          const par = e.proximo();
          e.responder(par, await comparar(i, { ...o, [et.param]: par[0] }, { ...o, [et.param]: par[1] }));
        }
        o[et.param] = e.estimativa();
      }
    }
    cfg.olhos = novos;
    const nome = `Exame ${new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
    perfis[nome] = copia(cfg); guardar(); listarPerfis(); montarCampos();
    const resumo = novos.map((o, i) => `${i ? 'direito' : 'esquerdo'}: ${o.modo === 'original' ? 'sem correção' : `borrão ${o.s} px (≈ ${(o.s / pxD()).toFixed(1)} D no modelo)${o.c ? `, astigmatismo ${o.c} px a ${o.eixo}°` : ''}`}`).join('; ');
    passo(`Perfil "${nome}" salvo. ${resumo}. Valores do modelo, não são receita.`);
    exibicao = null;
    await falar('Pronto. Perfil salvo. Toque na tela ou aperte A para comparar com o original.');
  } catch (err) {
    if (err !== cancelado) throw err;
    passo('Exame interrompido. Nada foi salvo.');
  } finally {
    voz.parar(); exame = null; exibicao = null; estimulo = null; textoExame = null;
    preparos.splice(0).forEach((p) => p.ok());
    desenharConteudo();
  }
}

// ---------- início ----------
montarCampos(); listarPerfis(); escolherConteudo('texto');
passo('Próximo passo: toque em "Fazer o exame de nitidez" e coloque o celular no VR Box.');
window.visao = { // testes e depuração pelo adb
  get cfg() { return cfg; }, metricas, L, FLOAT,
  responder: (t) => exame?.responder(typeof t === 'number' ? t : entender(t) ?? entenderHora(t)),
  get exame() { return !!exame; }, get pergunta() { return exame?.pergunta?.() ?? null; }, get par() { return exame?.par; }, get texto() { return textoExame?.[0] ?? null; },
  escolherConteudo, alternar, pedir,
};

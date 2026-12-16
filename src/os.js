// Glass OS: janelas espaciais em volta de você (inspirado no Vision Pro e no Quest; centro inicial do Android XR).
// Cada janela fica numa esfera ao redor da cabeça (rumo, inclinação, distância), sempre de frente para você.
// Moldura separada do conteúdo: barra de baixo = mover (pinça e arrastar), cantos de baixo = redimensionar,
// × = fechar, ⛶ = modo cinema, ◎ = Fixa/Acompanhar (por janela, ver src/acompanhar.js). O conteúdo só recebe cliques.
// Fixa (padrão) = parada no mundo: só o giro da cabeça (3DoF); presa ao cômodo de verdade só com a folha de referência
// à vista (src/sala.js). Acompanhar = fica na vista, num canto, sem tapar o centro. O alvo sob o ponteiro fica destacado.
// Visual do visionOS: vidro fosco (o mundo atrás, borrado e escurecido), cantos redondos, borda de luz e sombra suave.
// Ponteiros: toque/mouse/mão (raio da câmera pelo ponto da tela) ou olhar (centro da visão, no headset) + pinça.
import {
  Group, Mesh, PlaneGeometry, RingGeometry, MeshBasicMaterial, ShaderMaterial, CanvasTexture, VideoTexture, SRGBColorSpace,
  LinearMipmapLinearFilter, LinearFilter, RepeatWrapping, Raycaster, Ray, Vector2, Vector3, Vector4, Euler, MathUtils,
} from 'three';
import { APPS, FONTE, criarUI } from './apps.js';
import { CORES, desenharIcone } from './icones.js';
import { PERM, criarPermanencia, criarDuasEtapas } from './permanencia.js';
import { SEGUIR, paraCabeca, daCabeca, passoSeguir, lugarPadrao, limitar, extensao, escalaQueCabe } from './acompanhar.js';

const G = MathUtils.degToRad;
export const OS = {
  DIST: 1.0,              // 1 m = distância da imagem virtual do headset (foco e convergência batem)
  PITCH_INICIAL: G(-5),   // Android XR: centro do conteúdo ~5° abaixo da linha dos olhos
  DOCK_PITCH: G(-22), DOCK_DIST: 0.85, // abaixo das janelas e acima da barra do celular
  DOCK_SEGUE: G(35),      // o dock vem atrás do rumo da cabeça quando ela se afasta mais que isto (sempre recuperável)
  GAP: G(3), CINEMA: 0.92, // cinema: 92% do campo de visão real
  PERTO: 0.05,            // m: acompanhando, a janela fica um pouco à frente das fixas (por cima delas e recebe o toque)
  LAYOUT_INICIAL: ['relogio', 'sistema'],
};

// ---------- geometria pura (testada em tests/os.test.js) ----------
export const angulos = (d) => ({ yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(MathUtils.clamp(d.y, -1, 1)) });
export const difAng = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const meiaAng = (j) => Math.atan(j.w / 2 / j.dist);
// largura padrão: ~60% do campo de visão real, no máximo 40° × 24° na tela do celular (a barra fica acima do dock da
// página). No headset 50° × 34°: grande para ler no VR Box (~12 px por grau); lá o dock 3D se ajusta abaixo das janelas.
export const larguraPadrao = (fov, aspecto = 9 / 16, dist = OS.DIST, headset = false) => Math.min(
  2 * dist * Math.tan(Math.min(0.6 * fov.h, G(headset ? 50 : 40)) / 2),
  (2 * dist * Math.tan(Math.min(0.6 * fov.v, G(headset ? 34 : 24)) / 2)) / aspecto,
);
// cinema: na linha dos olhos, a maior largura que cabe em 92% do campo de visão horizontal e na vertical
// com 6° de folga em cima e embaixo (a barra com ⛶ para sair continua à vista)
export const larguraCinema = (fov, aspecto, dist = OS.DIST) =>
  Math.min(2 * dist * Math.tan((OS.CINEMA * fov.h) / 2), (2 * dist * Math.tan((fov.v - G(12)) / 2)) / aspecto);

// "Trazer tudo à frente": gira o conjunto para onde a cabeça aponta, mantendo as posições relativas
export function deltaFrente(js, yaw, pitch = OS.PITCH_INICIAL) {
  if (!js.length) return { dy: 0, dp: 0 };
  const my = Math.atan2(js.reduce((a, j) => a + Math.sin(j.yaw), 0), js.reduce((a, j) => a + Math.cos(j.yaw), 0));
  return { dy: difAng(yaw, my), dp: pitch - js.reduce((a, j) => a + j.pitch, 0) / js.length };
}
const girar = (j, { dy, dp }) => ({ ...j, yaw: j.yaw + dy, pitch: MathUtils.clamp(j.pitch + dp, G(-70), G(70)) });
export function trazerFrente(js, yaw, pitch = OS.PITCH_INICIAL) {
  const d = deltaFrente(js, yaw, pitch);
  return js.map((j) => girar(j, d));
}

// rumo para uma janela nova: onde a cabeça aponta; se já houver janela ali, à direita dela (sem sobrepor)
export function rumoLivre(js, yaw, pitch, meia) {
  let y = yaw;
  for (let i = 0; i < 12; i++) {
    const c = js.find((j) => Math.abs(difAng(j.yaw, y)) < meiaAng(j) + meia + OS.GAP && Math.abs(j.pitch - pitch) < G(25));
    if (!c) break;
    y = c.yaw - (meiaAng(c) + meia + OS.GAP);
  }
  return y;
}

// ---------- sistema ----------
const PLANO = new PlaneGeometry(1, 1);
const mat = (cor, opacity) => new MeshBasicMaterial({ color: cor, transparent: true, opacity, depthWrite: false, toneMapped: false });
function textura(canvas, srgb = true) {
  const t = new CanvasTexture(canvas);
  if (srgb) t.colorSpace = SRGBColorSpace; // sem: valores sRGB crus, para o shader do vidro (que escreve sem converter)
  return t;
}
const tela = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); return [c, c.getContext('2d')]; };
// botão redondo de vidro da moldura (fechar, cinema)
function botaoTex(icone, fundo = 'rgba(38,40,46,.82)') {
  const [c, x] = tela(128, 128);
  x.fillStyle = fundo; x.beginPath(); x.arc(64, 64, 60, 0, Math.PI * 2); x.fill();
  x.lineWidth = 3; x.strokeStyle = 'rgba(255,255,255,.28)'; x.stroke();
  desenharIcone(x, icone, 64, 64, 60);
  return textura(c);
}
function pilulaTex() {
  const [c, x] = tela(128, 32);
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(2, 2, 124, 28, 14); x.fill();
  return textura(c);
}
// ícone do dock do headset: bolinha colorida do app (ou de vidro) com o traço branco e o nome embaixo
function iconeDock(it) {
  const [c, x] = tela(160, 192);
  const [c1, c2] = CORES[it.id] ?? ['rgba(80,84,94,.9)', 'rgba(44,46,52,.9)'];
  const g = x.createLinearGradient(0, 8, 0, 124); g.addColorStop(0, c1); g.addColorStop(1, c2);
  x.fillStyle = g; x.beginPath(); x.arc(80, 66, 58, 0, Math.PI * 2); x.fill();
  x.lineWidth = 2.5; x.strokeStyle = 'rgba(255,255,255,.35)'; x.stroke();
  desenharIcone(x, it.icone, 80, 66, 60);
  x.font = `600 31px ${FONTE}`; x.textAlign = 'center'; x.fillStyle = '#fff'; // sem shadowBlur: caro no canvas da GPU
  x.fillText(it.nome, 80, 170, 158);
  return textura(c);
}
const RAIO = 0.045, SOMBRA = 0.03; // raio dos cantos (fração do lado menor) e margem da sombra (m)
const raio = (w, h) => RAIO * Math.min(w, h);

// Vidro fosco: amostra uma cópia pequena e borrada do panorama na direção olho→janela (como o vidro do visionOS
// mostra o que está atrás). Funciona igual nos dois olhos (cameraPosition de cada um). Sem mundo: vidro escuro translúcido.
const fundoVidro = { value: null }, temFundo = { value: 0 };
const VIDRO_VERT = `varying vec2 vUv; varying vec3 vPos;
void main() { vUv = uv; vec4 m = modelMatrix * vec4(position, 1.0); vPos = m.xyz; gl_Position = projectionMatrix * viewMatrix * m; }`;
const VIDRO_FRAG = `uniform sampler2D fundo, conteudo; uniform float temFundo, temConteudo, raio, margem, brilho, opacidade; uniform vec2 tam;
uniform vec4 recorte; // lupa das janelas do PC: parte do conteúdo mostrada (início xy, tamanho zw; inteiro = 0,0,1,1)
varying vec2 vUv; varying vec3 vPos;
void main() {
  vec2 p = (vUv - 0.5) * tam, q = abs(p) - (tam * 0.5 - margem - raio);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - raio; // distância à borda do vidro (m), < 0 dentro
  vec3 dir = normalize(vPos - cameraPosition);
  vec3 bg = texture2D(fundo, vec2(atan(dir.z, dir.x) / 6.2831853, 1.0 - acos(clamp(dir.y, -1.0, 1.0)) / 3.1415927)).rgb;
  float alto = clamp(p.y / max(tam.y - 2.0 * margem, 1e-3) + 0.5, 0.0, 1.0);
  // escurecido o bastante para texto branco legível sobre neve e sobre noite
  vec3 cor = mix(vec3(0.11, 0.12, 0.14), bg * 0.45, 0.5 * temFundo) + 0.03 + 0.04 * alto;
  cor += (1.0 - smoothstep(0.0, 0.0035, -d)) * (0.08 + 0.22 * alto + 0.4 * brilho); // borda de luz (mais forte em cima)
  // conteúdo da janela (canvas do app ou vídeo do PC) no mesmo plano: uma camada a menos para a GPU desenhar e misturar
  vec4 c = texture2D(conteudo, recorte.xy + (p / (tam - 2.0 * margem) + 0.5) * recorte.zw) * temConteudo;
  cor = mix(cor, c.rgb, c.a);
  float dentro = 1.0 - smoothstep(-fwidth(d), fwidth(d), d);
  vec4 vidro = vec4(cor, max(mix(0.8, 1.0, temFundo), c.a));
  vec4 sombra = vec4(0.0, 0.0, 0.0, 0.24 * pow(1.0 - clamp(d / margem, 0.0, 1.0), 2.0));
  gl_FragColor = mix(sombra, vidro, dentro) * vec4(1.0, 1.0, 1.0, opacidade);
  // as contas acima são em sRGB (como as texturas cruas): volta a linear e deixa o three converter para a saída.
  // Na tela dá o mesmo de antes; numa textura (visor direto com correção de distorção) fica certo, sem desbotar.
  gl_FragColor.rgb = mix(gl_FragColor.rgb / 12.92, pow((gl_FragColor.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, gl_FragColor.rgb));
  #include <colorspace_fragment>
}`;
function vidroMat() {
  return new ShaderMaterial({
    uniforms: {
      fundo: fundoVidro, temFundo, conteudo: { value: null }, temConteudo: { value: 0 },
      tam: { value: new Vector2(1, 1) }, raio: { value: 0.03 }, margem: { value: SOMBRA }, brilho: { value: 0 }, opacidade: { value: 1 },
      recorte: { value: new Vector4(0, 0, 1, 1) },
    },
    vertexShader: VIDRO_VERT, fragmentShader: VIDRO_FRAG, transparent: true, depthWrite: false,
  });
}
function ajustarVidro(m, w, h, r = raio(w, h)) {
  m.scale.set(w + 2 * SOMBRA, h + 2 * SOMBRA, 1);
  m.material.uniforms.tam.value.set(w + 2 * SOMBRA, h + 2 * SOMBRA);
  m.material.uniforms.raio.value = r;
}
// cópia pequena do panorama = borrão barato: reduz em etapas de 4× (média dos pixels, sem serrilhado)
function desfocar(img) {
  let src = img, w = img.width;
  while (w > 128) {
    w = Math.max(128, Math.round(w / 4));
    const [c, x] = tela(w, w / 2);
    x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, w / 2);
    src = c;
  }
  const t = new CanvasTexture(src);
  Object.assign(t, { wrapS: RepeatWrapping, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
  return t;
}
const TEX = {};

// aoAcao(nome, arg): pedidos dos apps e do sistema ao resto do Glass (mundo, PC, notas, headset...)
export function createOS(cena, { aoAcao = () => {}, chave = 'glass.os' } = {}) {
  const raiz = new Group();
  cena.add(raiz);
  const janelas = [];
  const info = {
    dof: '0DoF', fps: 0, trk: 0, fovH: G(60), fovV: G(45), headset: false, mundo: null, nativo: false,
    pc: { pareado: false, ok: false, janelas: undefined, mouse: false },
    // Mira e confirmação são coisas separadas. A mira (cabeça; ou o dedo na tela única) só DESTACA. Acionar depende de
    // confirmacao: 'botao' (padrão: Espaço/Enter, botão Confirmar, toque ou pinça), 'duas-etapas' (opcional, sem
    // acessório) ou 'permanencia' (acessibilidade, escolha explícita). ligada = mira da cabeça também na tela única.
    // sensorT = última leitura de orientação; mao = id do dedo que aponta (tela única), maoAtiva quando ele manda.
    mira: { ligada: false, pausada: false, ms: PERM.MS, confirmacao: 'botao', sensorT: 0, progresso: 0, estado: 'livre', mao: null, maoAtiva: false },
    maos: null, // [{ visivel, pinca }, ...] quando a câmera está ligada: aparece sob a mira
  };
  const perm = criarPermanencia(), duas = criarDuasEtapas();
  let pendenteAlvo = null; // controle que espera o Confirmar (duas etapas)
  const osApps = { acao: (n, a) => aoAcao(n, a), info, sujo: () => janelas.forEach((j) => { j.sujo = true; }) };
  const ray = new Raycaster(), eTmp = new Euler(), vTmp = new Vector3(), fTmp = new Vector3();
  TEX.fechar ??= botaoTex('fechar'); TEX.cinema ??= botaoTex('cinema'); TEX.pilula ??= pilulaTex();
  TEX.fixa ??= botaoTex('fixa'); TEX.seguir ??= botaoTex('seguir', 'rgba(64,140,255,.95)'); // Fixa / Acompanhar (aceso)
  const hovers = new Map(), capturas = new Map();
  const raios = new Map(); // última direção de cada ponteiro (id → { d, t }): mover sem pinça segue o ponteiro
  let movendo = null, ultimoCliqueMao = { k: null, t: -1e9 };
  const TRAVA_MS = 450; // trava contra cliques repetidos da mão (pinça trêmula) no mesmo controle
  let cinema = null, yawCabeca = 0, dockYaw = 0, dockAlvo = 0, dockPitch = OS.DOCK_PITCH, dockAberto = false, bordaDesde = 0, seq = 0, salvarT = null, tAnterior = performance.now();
  const cab = { yaw: 0, pitch: 0 }; // rumo e inclinação da cabeça no último quadro (Acompanhar)
  // o que os dois olhos veem (ângulos na cabeça): scene.js preenche info.vista; sem ela, o campo da câmera
  const regiao = () => info.vista ?? { l: -info.fovH / 2, r: info.fovH / 2, b: -info.fovV / 2, t: info.fovV / 2 };
  const tamanho = (j, a = j.alvo) => ({ w: a.w, h: a.w * j.aspecto, dist: a.dist });
  // desenho sob demanda: atualizar() devolve se algo visível mudou; mudanças estruturais marcam aqui
  let marcado = true, assinatura = '';
  const marcar = () => { marcado = true; };

  // ----- janela -----
  const videoApp = (nome) => ({
    nome, video: true, tam: [1280, 720], iniciar: () => ({}),
    desenhar(ui) {
      ui.limpar();
      ui.texto(nome, 640, 320, { tam: 56, alinhar: 'center', peso: 600, max: 1200 });
      ui.texto('Aguardando o PC…', 640, 400, { tam: 40, alinhar: 'center', cor: 'rgba(255,255,255,.62)' });
    },
  });

  function criarJanela(appId, def, alvo, extra) {
    const [cw, ch] = def.tam;
    const canvas = Object.assign(document.createElement('canvas'), { width: cw, height: ch });
    const j = {
      id: `j${++seq}`, appId, app: def, est: def.iniciar?.() ?? {}, ...extra, alvo, v: { ...alvo },
      canvas, ui: criarUI(canvas.getContext('2d'), cw, ch), tex: textura(canvas, false), aspecto: ch / cw,
      sujo: true, chave: '', video: null, grupo: new Group(), t0: performance.now(), brilho: 0,
      seguir: null, // Acompanhar: { x, y, s, indo, fixa } (lugar na vista, escala visual, posição fixa de antes)
      sala: null,   // presa ao cômodo: [x, y, z] em relação à folha de referência (src/sala.js)
      s: 1,         // escala visual (Acompanhar encolhe só o desenho quando não cabe; o tamanho guardado não muda)
    };
    const parte = (m, nome) => { m.userData = { j, parte: nome }; return m; };
    const icone = (t) => new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
    const p = j.p = {
      vidro: new Mesh(PLANO, vidroMat()),
      // só para a mira, o toque e os testes (posição e escala): quem desenha o conteúdo é o vidro
      conteudo: parte(new Mesh(PLANO, new MeshBasicMaterial({ visible: false })), 'conteudo'),
      barra: new Mesh(PLANO, Object.assign(icone(TEX.pilula), { opacity: 0.45 })),
      barraHit: parte(new Mesh(PLANO, mat(0, 0)), 'barra'),
      fechar: new Mesh(PLANO, icone(TEX.fechar)),
      fecharHit: parte(new Mesh(PLANO, mat(0, 0)), 'fechar'),
      cinema: new Mesh(PLANO, icone(TEX.cinema)),
      cinemaHit: parte(new Mesh(PLANO, mat(0, 0)), 'cinema'),
      seguir: new Mesh(PLANO, icone(TEX.fixa)),
      seguirHit: parte(new Mesh(PLANO, mat(0, 0)), 'seguir'),
      cantoE: new Mesh(new RingGeometry(0.016, 0.022, 16, 1, Math.PI, Math.PI / 2), mat(0xffffff, 0)),
      cantoEHit: parte(new Mesh(PLANO, mat(0, 0)), 'cantoE'),
      cantoD: new Mesh(new RingGeometry(0.016, 0.022, 16, 1, Math.PI * 1.5, Math.PI / 2), mat(0xffffff, 0)),
      cantoDHit: parte(new Mesh(PLANO, mat(0, 0)), 'cantoD'),
    };
    Object.assign(p.vidro.material.uniforms, { conteudo: { value: j.tex }, temConteudo: { value: 1 } });
    for (const k of ['cantoEHit', 'cantoDHit']) p[k].position.z = -0.003; // atrás do conteúdo: o conteúdo ganha
    for (const [k, m] of Object.entries(p)) m.renderOrder = k === 'vidro' ? 0 : k === 'conteudo' ? 1 : 2; // vidro, conteúdo, moldura
    j.grupo.add(...Object.values(p));
    j.hits = [p.conteudo, p.barraHit, p.fecharHit, p.cinemaHit, p.seguirHit, p.cantoEHit, p.cantoDHit];
    raiz.add(j.grupo);
    return j;
  }

  function montar(j) {
    const { yaw, pitch, w, dist } = j.v, h = w * j.aspecto, p = j.p;
    eTmp.set(pitch, yaw, 0, 'YXZ');
    j.grupo.position.set(0, 0, -dist).applyEuler(eTmp);
    j.grupo.rotation.copy(eTmp);
    p.conteudo.scale.set(w, h, 1);
    ajustarVidro(p.vidro, w, h);
    const yb = -h / 2 - 0.028, bw = Math.min(0.14, w * 0.4);
    for (const [m, x, s] of [[p.barra, 0, [bw, 0.011]], [p.barraHit, 0, [bw * 1.4, 0.04]],
      [p.fechar, -bw / 2 - 0.032, [0.028, 0.028]], [p.fecharHit, -bw / 2 - 0.032, [0.04, 0.04]],
      [p.cinema, bw / 2 + 0.032, [0.028, 0.028]], [p.cinemaHit, bw / 2 + 0.032, [0.04, 0.04]],
      [p.seguir, bw / 2 + 0.074, [0.028, 0.028]], [p.seguirHit, bw / 2 + 0.074, [0.04, 0.04]]]) {
      m.position.set(x, yb, m.position.z); m.scale.set(s[0], s[1], 1);
    }
    for (const [v, hit, sx] of [[p.cantoE, p.cantoEHit, -1], [p.cantoD, p.cantoDHit, 1]]) {
      v.position.set((sx * w) / 2, -h / 2, 0); hit.position.set((sx * w) / 2, -h / 2, hit.position.z); hit.scale.set(0.07, 0.07, 1);
    }
  }

  // Como no Vision Pro: o app aberto aparece onde você olha, um pouco à frente das janelas que já estão ali.
  // aoLado (layout inicial): lado a lado, sem sobrepor.
  function naFrente(largura, outras) {
    const meia = Math.atan(largura / 2 / OS.DIST);
    const k = outras.filter((a) => Math.abs(difAng(a.yaw, yawCabeca)) < meiaAng(a) + meia && Math.abs(a.pitch - OS.PITCH_INICIAL) < G(25)).length;
    return { yaw: yawCabeca, pitch: OS.PITCH_INICIAL, dist: OS.DIST - 0.04 * Math.min(k, 4) };
  }
  const fixas = () => janelas.filter((j) => !j.seguir);
  function abrir(appId, { yaw, pitch, w, dist, fonte, nome, aoLado = false, seguir, sala } = {}) {
    if (cinema) sairCinema();
    const ja = janelas.find((j) => j.appId === appId && j.fonte === fonte);
    if (ja && yaw == null) { // já aberto: vem para onde você olha (acompanhando, já está à vista)
      if (ja.seguir) return ja;
      Object.assign(ja.alvo, naFrente(ja.alvo.w, fixas().filter((j) => j !== ja).map((j) => j.alvo)));
      ancorar(ja);
      salvar();
      return ja;
    }
    const def = appId === 'pcfonte' ? videoApp(nome ?? fonte) : APPS[appId];
    if (!def) return null;
    const largura = w ?? larguraPadrao({ h: info.fovH, v: info.fovV }, def.tam[1] / def.tam[0], OS.DIST, info.headset);
    const outras = fixas().map((j) => j.alvo); // as que acompanham estão na vista, não no mundo
    const pos = yaw != null ? { yaw, pitch: pitch ?? OS.PITCH_INICIAL, dist: dist ?? OS.DIST }
      : aoLado ? { yaw: rumoLivre(outras, yawCabeca, OS.PITCH_INICIAL, Math.atan(largura / 2 / OS.DIST)), pitch: OS.PITCH_INICIAL, dist: OS.DIST }
        : naFrente(largura, outras);
    const j = criarJanela(appId, def, { ...pos, w: largura }, { fonte, nome });
    const num = (...xs) => xs.every(Number.isFinite); // layout salvo vem do aparelho: só números válidos
    if (seguir && num(seguir.x, seguir.y, seguir.s)) {
      j.seguir = { x: seguir.x, y: seguir.y, s: MathUtils.clamp(seguir.s, 0.2, 1), indo: true, fixa: { yaw: pos.yaw, pitch: pos.pitch, dist: pos.dist } };
      j.alvo.dist = Math.max(0.5, pos.dist - OS.PERTO);
    }
    if (Array.isArray(sala) && sala.length === 3 && num(...sala)) j.sala = sala;
    else ancorar(j);
    janelas.push(j);
    montar(j);
    marcar();
    def.abrir?.(j.est, osApps);
    salvar();
    aoAcao('janelas');
    return j;
  }

  function fechar(j) {
    if (cinema) sairCinema();
    const i = janelas.indexOf(j);
    if (i < 0) return;
    janelas.splice(i, 1);
    raiz.remove(j.grupo);
    marcar();
    j.tex.dispose(); j.vtex?.dispose();
    j.p.vidro.material.dispose();
    for (const [k, h] of hovers) if (h?.j === j) hovers.delete(k);
    for (const [k, c] of capturas) if (c.j === j) capturas.delete(k);
    salvar();
    aoAcao('janelas');
  }

  function setVideo(j, video) {
    j.vtex?.dispose();
    j.vtex = video ? Object.assign(new VideoTexture(video), {
      generateMipmaps: true, minFilter: LinearMipmapLinearFilter, // texto sem cintilar
    }) : null;
    j.p.vidro.material.uniforms.conteudo.value = j.vtex ?? j.tex; // cantos redondos vêm do vidro
    j.video = video;
    if (!video) { j.lupa = null; recortar(j); }
    marcar();
    j.encaixar = !!video; // no 1º quadro: a proporção real do vídeo pode pedir uma largura menor (cabe na altura)
  }

  // ----- lupa das janelas do PC: no VR Box (~12 px por grau) o texto do Windows fica pequeno demais -----
  const NIVEIS_LUPA = [1, 1.5, 2, 3];
  // ponto do conteúdo (0–1, origem embaixo à esquerda, como a textura) sob um alvo, contando a lupa
  const conteudoUV = (h) => { const l = h.j.lupa; return l ? { x: l.cx + (h.uv.x - 0.5) / l.z, y: l.cy + (h.uv.y - 0.5) / l.z } : { x: h.uv.x, y: h.uv.y }; };
  function recortar(j) {
    const l = j.lupa, r = j.p.vidro.material.uniforms.recorte.value;
    if (!l) return void r.set(0, 0, 1, 1);
    const m = 0.5 / l.z;
    l.cx = MathUtils.clamp(l.cx, m, 1 - m); l.cy = MathUtils.clamp(l.cy, m, 1 - m);
    r.set(l.cx - m, l.cy - m, 1 / l.z, 1 / l.z);
  }
  // passo +1 aproxima, −1 afasta; entra centrada onde a mira está. Devolve o aumento (null fora de janela de vídeo)
  function lupa(j, passo) {
    if (!j?.video) return null;
    const z0 = j.lupa?.z ?? 1, z = NIVEIS_LUPA[MathUtils.clamp(NIVEIS_LUPA.indexOf(z0) + passo, 0, NIVEIS_LUPA.length - 1)];
    if (z === z0) return z;
    const h = hovers.get('olhar'), c = h?.j === j && h.parte === 'conteudo' ? conteudoUV(h) : { x: j.lupa?.cx ?? 0.5, y: j.lupa?.cy ?? 0.5 };
    j.lupa = z > 1 ? { z, cx: c.x, cy: c.y } : null;
    recortar(j); marcar();
    return z;
  }

  // ----- modo cinema: uma janela grande à frente, as outras somem; sair volta ao layout anterior -----
  function alternarCinema(j) {
    if (cinema) return sairCinema();
    cinema = { id: j.id, antes: janelas.map((x) => [x, { ...x.alvo }]) };
    for (const x of janelas) x.grupo.visible = x === j;
    j.alvo = { yaw: yawCabeca, pitch: 0, dist: OS.DIST, w: larguraCinema({ h: info.fovH, v: info.fovV }, j.aspecto) };
    marcar();
    aoAcao('cinema', true);
  }
  function sairCinema() {
    for (const [x, alvo] of cinema.antes) if (janelas.includes(x)) { x.alvo = alvo; x.grupo.visible = true; }
    cinema = null;
    marcar();
    aoAcao('cinema', false);
    salvar();
  }

  // ----- Fixa / Acompanhar (por janela) -----
  // Ligar: a janela vai para o lado da vista (sem tapar o centro, onde fica a mira) e passa a ir junto com a cabeça.
  // Desligar: volta exatamente para onde estava fixa (e, com a folha de referência, para o mesmo lugar do cômodo).
  function alternarSeguir(j) {
    if (cinema) sairCinema();
    if (!janelas.includes(j)) return;
    if (j.seguir) {
      Object.assign(j.alvo, j.seguir.fixa);
      j.seguir = null;
    } else {
      const cur = paraCabeca(j.alvo, cab);
      j.seguir = { indo: true, fixa: { yaw: j.alvo.yaw, pitch: j.alvo.pitch, dist: j.alvo.dist } };
      j.alvo.dist = Math.max(0.5, j.alvo.dist - OS.PERTO);
      Object.assign(j.seguir, lugarPadrao(regiao(), tamanho(j), cur));
    }
    marcar(); salvar();
    aoAcao('seguir', { ligado: !!j.seguir, nome: j.nome ?? j.app.nome });
  }
  // presa ao cômodo (folha de referência à vista ou com a última posição dela): guarda onde a janela está em relação à
  // folha. Sem a folha (desligada ou ainda não vista), a janela mexida perde o lugar antigo e ganha um quando ela aparecer.
  function ancorar(j) {
    if (j.seguir || !api.sala) return;
    j.sala = api.sala.daCena(j.alvo);
  }

  // ----- dock do headset: apps locais + "trazer à frente"; segue o rumo da cabeça com folga -----
  // Só no headset (lá a tela do celular não está à mão). Fora dele o dock é o da tela (#dock), com os mesmos apps.
  const dock = new Group();
  raiz.add(dock);
  const itensDock = [...Object.entries(APPS).map(([id, a]) => ({ id, icone: a.icone, nome: a.nome })),
    { id: '#realidade', icone: 'camera', nome: 'Realidade' }, // alterna a câmera (Realidade) e o último mundo
    { id: '#frente', icone: 'frente', nome: 'À frente' }, { id: '#mira', icone: 'mira', nome: 'Mira' }]; // Mira: pausa/retoma sem mãos
  const bandeja = new Mesh(PLANO, vidroMat()); // base de vidro que agrupa os ícones
  ajustarVidro(bandeja, itensDock.length * 0.056 + 0.012, 0.068, 0.03);
  bandeja.position.set(0, -0.002, -0.004);
  dock.add(bandeja);
  const itemCancelar = { id: '#cancelar', icone: 'fechar', nome: 'Cancelar' };
  const dockHits = itensDock.map((it, i) => {
    // textura criada só quando o dock aparece (headset): fora dele não custa nada na abertura
    const m = new Mesh(PLANO, new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    m.scale.set(0.046, 0.055, 1);
    m.position.x = (i - (itensDock.length - 1) / 2) * 0.056; // 8 itens cabem em ~30° (FOV do celular em pé)
    m.userData = { item: it.id, parte: 'dock', s: 1, w: 0.046, h: 0.055 };
    m.renderOrder = 1;
    dock.add(m);
    return m;
  });
  // Confirmar (duas etapas): alvo pequeno ao lado do controle focado, fora do conteúdo; some sozinho
  const confirmar3d = new Mesh(PLANO, new MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
  Object.assign(confirmar3d, { visible: false, renderOrder: 998 });
  confirmar3d.userData = { item: '#confirmar', parte: 'confirmar' };
  confirmar3d.scale.set(0.05, 0.06, 1);
  raiz.add(confirmar3d);
  const vPos = new Vector3();
  function mostrarConfirmar(a, h) {
    confirmar3d.material.map ??= iconeDock({ id: '#confirmar', icone: 'ok', nome: 'Confirmar' });
    if (h.parte === 'menu') { // app do menu: à direita do menu, na linha do app
      const m = menuHits.find((x) => x.userData.item === h.item);
      menu.localToWorld(vPos.set(larguraMenu / 2 + 0.05, m.position.y, 0.01));
    } else if (h.item) { // item do dock: acima dele
      const m = dockHits.find((x) => x.userData.item === h.item);
      dock.localToWorld(vPos.set(m.position.x, 0.08, 0.01));
    } else { // janela: do lado de fora, na altura do ponto focado; do lado de dentro da vista
      const j = h.j, w = j.v.w, alt = w * j.aspecto, naBarra = ['barra', 'fechar', 'cinema', 'seguir'].includes(h.parte); // linha de baixo
      const y = naBarra ? -alt / 2 - 0.028 : MathUtils.clamp((h.uv.y - 0.5) * alt, -alt / 2, alt / 2);
      const lado = difAng(j.v.yaw, yawCabeca) < -G(20) ? -1 : 1;
      j.grupo.localToWorld(vPos.set(lado * (w / 2 + 0.08), y, 0.01));
    }
    confirmar3d.position.copy(vPos);
    confirmar3d.lookAt(0, 0, 0);
    confirmar3d.visible = true;
    pendenteAlvo = a;
    marcar();
  }
  const esconderConfirmar = () => { if (confirmar3d.visible) marcar(); confirmar3d.visible = false; pendenteAlvo = null; };

  // Cancelar o movimento sem pinça no headset: aparece acima do dock só enquanto uma janela está sendo movida
  const cancelar3d = new Mesh(PLANO, new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  Object.assign(cancelar3d, { visible: false, renderOrder: 1 });
  cancelar3d.scale.set(0.046, 0.055, 1);
  cancelar3d.position.set(0, 0.07, 0);
  cancelar3d.userData = { item: '#cancelar', parte: 'dock', s: 1, w: 0.046, h: 0.055 };
  dock.add(cancelar3d);
  dockHits.push(cancelar3d);

  // Menu de apps (aberto pela palma no headset): grade à frente, um pouco abaixo dos olhos e acima do dock, mais perto
  // que as janelas (o raio acerta o menu antes delas). O fundo de vidro também segura o clique: nada passa para trás.
  const MENU = { DIST: 0.7, PITCH: G(-8), COLS: 4, PASSO: 0.072, LINHA: 0.088 };
  const menu = new Group();
  menu.visible = false;
  raiz.add(menu);
  const appsMenu = Object.entries(APPS).map(([id, a]) => ({ id, icone: a.icone, nome: a.nome }));
  const linhasMenu = Math.ceil(appsMenu.length / MENU.COLS);
  const larguraMenu = MENU.COLS * MENU.PASSO + 0.02;
  const fundoMenu = new Mesh(PLANO, vidroMat());
  ajustarVidro(fundoMenu, larguraMenu, linhasMenu * MENU.LINHA + 0.02, 0.03);
  fundoMenu.userData = { item: '#fundo', parte: 'menu' };
  menu.add(fundoMenu);
  const menuHits = appsMenu.map((it, i) => {
    const m = new Mesh(PLANO, new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
    const lin = Math.floor(i / MENU.COLS), naLinha = Math.min(MENU.COLS, appsMenu.length - lin * MENU.COLS);
    m.position.set((i % MENU.COLS - (naLinha - 1) / 2) * MENU.PASSO, ((linhasMenu - 1) / 2 - lin) * MENU.LINHA, 0.004);
    m.userData = { item: it.id, parte: 'menu', s: 1, w: 0.06, h: 0.072 }; // ~5° de largura a 0,7 m
    m.renderOrder = 1;
    menu.add(m);
    return m;
  });
  let menuT0 = 0;
  function abrirMenu() {
    eTmp.set(MENU.PITCH, yawCabeca, 0, 'YXZ'); // à frente de onde você olha, na altura confortável (não segue a cabeça)
    menu.position.set(0, 0, -MENU.DIST).applyEuler(eTmp);
    menu.rotation.copy(eTmp);
    menuHits.forEach((m, i) => { if (!m.material.map) { m.material.map = iconeDock(appsMenu[i]); m.material.needsUpdate = true; } });
    menu.visible = true;
    menuT0 = performance.now();
    marcar();
  }
  const fecharMenu = () => { if (menu.visible) { menu.visible = false; marcar(); } };
  // largura angular do dock em tamanho 1; ele cresce até ocupar 80% do campo do visor (VR Box, 80°: ~2×, nomes
  // legíveis a ~12 px/grau). No HoloKit (~37°) já ocupa quase tudo e fica como está.
  const larguraDock = 2 * Math.atan((itensDock.length * 0.056 + 0.012) / 2 / OS.DOCK_DIST);
  function posicionarDock() {
    eTmp.set(dockPitch, dockYaw, 0, 'YXZ');
    dock.position.set(0, 0, -OS.DOCK_DIST).applyEuler(eTmp);
    dock.rotation.copy(eTmp);
    dock.scale.setScalar(MathUtils.clamp((0.8 * info.fovH) / larguraDock, 1, 2.2));
  }

  // mira do olhar (só no headset): um anel no centro da visão, encosta no que está sendo olhado
  const mira = new Mesh(new RingGeometry(0.006, 0.0095, 32), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false }));
  mira.renderOrder = 999;
  raiz.add(mira);
  const cursores = new Map();
  let dupla = null;
  function limparMaos() {
    for (const [id, cursor] of cursores) {
      if (capturas.has(id)) ponteiro(id, null, 'cancel');
      cursor.visible = false;
      api.soltarPonteiro(id);
    }
    dupla = null;
    Object.assign(info.mira, { maoAtiva: false, mao: null });
  }

  // Os dois raios saem da câmera. Sua separação angular mede a abertura do gesto
  // independentemente da distância da janela e da rotação da cabeça.
  function apontarMaos(slots, eventos, raioTela) {
    for (const s of slots) {
      let cursor = cursores.get(s.id);
      if (!cursor) {
        cursor = new Mesh(mira.geometry, mira.material.clone());
        cursor.renderOrder = 999;
        cursores.set(s.id, cursor);
        raiz.add(cursor);
      }
      cursor.visible = s.visible;
      if (!s.visible) {
        if (capturas.has(s.id)) ponteiro(s.id, null, 'cancel');
        api.soltarPonteiro(s.id);
        continue;
      }
      const raio = raioTela(s.x, s.y);
      if (dupla) raios.set(s.id, { d: raio.direction.clone(), t: performance.now() });
      else ponteiro(s.id, raio, 'move');
      const h = capturas.get(s.id) ?? hovers.get(s.id);
      const d = Math.min(h?.dist ?? 1.2, 1.2) - 0.01;
      cursor.position.copy(raio.direction).multiplyScalar(d);
      cursor.lookAt(0, 0, 0);
      cursor.scale.setScalar(d * (s.pressed ? 0.8 : h ? 1.5 : 1.1));
      cursor.material.color.setHex(s.pressed ? 0x69ff9d : s.id === slots[0].id ? 0x58e3ff : 0xffbd62);
    }
    for (const e of eventos) {
      if (e.type !== 'move' && !dupla) ponteiro(e.id, raioTela(e.x, e.y), e.type);
    }
    const [a, b] = slots;
    const ca = capturas.get(a.id), cb = capturas.get(b.id);
    if (dupla && (!ca || !cb || !a.pressed || !b.pressed)) {
      // O fim de uma pinça encerra as duas capturas sem clicar no conteúdo.
      for (const s of slots) ponteiro(s.id, null, 'cancel');
      dupla = null;
    } else if (ca?.j && ca.j === cb?.j && a.pressed && b.pressed) {
      const ang = raios.get(a.id).d.angleTo(raios.get(b.id).d);
      if (!dupla && ang > G(3)) dupla = { ang, w: ca.j.alvo.w };
      if (dupla) ca.j.alvo.w = MathUtils.clamp(dupla.w * ang / dupla.ang, 0.12, 2.5);
    }
  }
  // anel de progresso da permanência (enche no sentido horário) e as duas mãos (vista/pinça) logo abaixo da mira
  const SEG = 48;
  const anel = new Mesh(new RingGeometry(0.0135, 0.0175, SEG, 1, Math.PI / 2, Math.PI * 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, side: 2, toneMapped: false }));
  anel.scale.x = -1;
  const pontoMao = (x) => { const m = new Mesh(new RingGeometry(0, 0.0032, 16), new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, toneMapped: false })); m.position.set(x, -0.025, 0); return m; };
  const indMaos = [pontoMao(-0.006), pontoMao(0.006)];
  for (const m of [anel, ...indMaos]) { m.renderOrder = 999; mira.add(m); }
  let pulso = -1e9;
  const raioOlhar = new Ray(new Vector3(), new Vector3(0, 0, -1));
  // botão da palma: junto à palma esquerda, no plano dos pontos da mão (~0,6 m); o anel enche até ficar pronto (verde).
  // Não é alvo de ponteiro: só a pinça da própria mão o aciona (main.js, src/palma.js).
  TEX.palma ??= botaoTex('apps');
  const botaoPalma = new Mesh(PLANO, new MeshBasicMaterial({ map: TEX.palma, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  const anelPalma = new Mesh(new RingGeometry(0.56, 0.66, SEG, 1, Math.PI / 2, Math.PI * 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, side: 2, toneMapped: false }));
  anelPalma.scale.x = -1;
  botaoPalma.add(anelPalma);
  botaoPalma.renderOrder = anelPalma.renderOrder = 999;
  botaoPalma.visible = false;
  raiz.add(botaoPalma);
  let palma = null; // { dir, progresso, pronto } enquanto a palma está à vista
  // aviso curto no headset (lá a tela do celular não está à vista): uma pílula de texto abaixo do centro, presa à vista
  // Letra de ~1,2° de altura (o VR Box tem ~12 px por grau e o usuário usa óculos); até duas linhas.
  const [cAviso, xAviso] = tela(1024, 200), texAviso = textura(cAviso);
  const aviso3d = new Mesh(PLANO, new MeshBasicMaterial({ map: texAviso, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  Object.assign(aviso3d, { visible: false, renderOrder: 999 });
  aviso3d.scale.set(0.56, 0.56 * (200 / 1024), 1);
  raiz.add(aviso3d);
  let avisoAte = 0;
  function aviso(texto, ms = 3500) {
    xAviso.clearRect(0, 0, 1024, 200);
    xAviso.font = `600 52px ${FONTE}`;
    const linhas = [''];
    for (const p of String(texto).split(' ')) { // quebra em palavras; o que passar da 2ª linha é comprimido nela
      const l = linhas.length - 1, t = linhas[l] ? `${linhas[l]} ${p}` : p;
      if (xAviso.measureText(t).width > 960 && linhas[l] && linhas.length < 2) linhas.push(p); else linhas[l] = t;
    }
    const h = linhas.length * 66 + 30, y0 = (200 - h) / 2;
    xAviso.fillStyle = 'rgba(24,26,31,.9)'; xAviso.beginPath(); xAviso.roundRect(4, y0, 1016, h, 36); xAviso.fill();
    xAviso.lineWidth = 3; xAviso.strokeStyle = 'rgba(255,255,255,.25)'; xAviso.stroke();
    xAviso.fillStyle = '#fff'; xAviso.textAlign = 'center'; xAviso.textBaseline = 'middle';
    linhas.forEach((l, i) => xAviso.fillText(l, 512, y0 + 15 + 33 + i * 66, 980));
    texAviso.needsUpdate = true;
    avisoAte = performance.now() + ms;
    marcar();
  }

  // ----- ponteiros -----
  function alvo(raio) {
    raiz.updateMatrixWorld(true);
    ray.ray.copy(raio);
    const objs = janelas.flatMap((j) => (j.grupo.visible ? j.hits : []));
    if (dock.visible) objs.push(...dockHits.filter((m) => m.visible));
    if (menu.visible) objs.push(fundoMenu, ...menuHits);
    if (confirmar3d.visible) objs.push(confirmar3d);
    const h = ray.intersectObjects(objs, false)[0];
    return h ? { ...h.object.userData, uv: h.uv, dist: h.distance, ponto: ray.ray.direction.clone() } : null;
  }
  // Mira da cabeça: um tremor ao apertar o botão não troca o alvo. Se a mira escorrega para o vazio (ou para uma parte da
  // mesma janela sem botão) a menos de 0,6° de onde acertou o alvo por último, ele fica. Outro alvo na mira ganha na hora
  // (menu que abriu na frente, botão vizinho); no vídeo das janelas do PC não vale: lá a mira é o mouse do Windows.
  const semBotao = (h, h0) => !h || (h.j === h0.j && h.parte === 'conteudo' && !h.j.video && botaoEmXY(h.j, pixel(h)) < 0);
  function alvoEstavel(id, raio) {
    const h = alvo(raio), h0 = hovers.get(id);
    if (id !== 'olhar' || !h0?.ponto || (h0.parte === 'conteudo' && (h0.j.video || botaoEmXY(h0.j, pixel(h0)) < 0))) return h;
    return semBotao(h, h0) && raio.direction.angleTo(h0.ponto) < G(0.6) ? h0 : h;
  }
  const pixel = (h) => [h.uv.x * h.j.canvas.width, (1 - h.uv.y) * h.j.canvas.height];
  const dirCentro = (a) => vTmp.set(0, 0, -1).applyEuler(eTmp.set(a.pitch, a.yaw, 0, 'YXZ')).clone();

  // tipo: 'move' | 'down' | 'up' | 'cancel'. Devolve true se o sistema usou o ponteiro (não passa para o resto).
  function ponteiro(id, raio, tipo) {
    const c = capturas.get(id);
    if (tipo !== 'up' && tipo !== 'cancel') raios.set(id, { d: raio.direction.clone(), t: performance.now() });
    if (tipo === 'down' && movendo) { terminarMover(alvo(raio)?.item !== '#cancelar'); return true; } // toque/pinça: fixa (ou cancela no Cancelar)
    if (tipo === 'move') {
      if (c) { arrastar(c, raio); return true; }
      const h = alvoEstavel(id, raio);
      hovers.set(id, h);
      return !!h;
    }
    if (tipo === 'down') {
      const h = alvoEstavel(id, raio);
      hovers.set(id, h);
      if (!h) return false;
      const cap = { ...h, a0: angulos(raio.direction), id };
      if (h.j) {
        cap.v0 = { ...h.j.alvo };
        // acompanhando: arrastar a barra muda o lugar dela NA VISTA (pelo ponteiro em relação à cabeça; com a mira da
        // cabeça, pelo próprio giro). Começa de onde ela está agora: nada pula.
        if (h.j.seguir && h.parte === 'barra') Object.assign(cap, { rel0: paraCabeca(h.j.alvo, cab), ptr0: paraCabeca(angulos(raio.direction), cab), cab0: { ...cab } });
        if (h.parte.startsWith('canto')) cap.ang0 = Math.max(raio.direction.angleTo(dirCentro(h.j.alvo)), 1e-3);
        if (h.parte === 'conteudo') cap.xy = pixel(h);
      }
      capturas.set(id, cap);
      return true;
    }
    if (!c) return false;
    capturas.delete(id);
    if (c.rel && c.j?.seguir && Math.hypot(c.rel.x - c.rel0.x, c.rel.y - c.rel0.y) > G(1)) fixarLugar(c.j, c.rel); // só se mexeu
    if (tipo === 'up') {
      const h = alvo(raio);
      if (h && h.j === c.j && h.parte === c.parte && h.item === c.item) { // só se soltar no mesmo alvo
        const eMao = typeof id === 'number' ? id >= 1000 : id === 'olhar', k = chaveDe(c), agora = performance.now();
        const repetido = eMao && k === ultimoCliqueMao.k && agora - ultimoCliqueMao.t < TRAVA_MS;
        if (eMao && !repetido) ultimoCliqueMao = { k, t: agora };
        if (!repetido) clicar(c);
      }
    }
    if (c.j) { if (c.parte === 'barra') ancorar(c.j); salvar(); }
    return true;
  }

  // novo lugar na vista de uma janela que acompanha (dentro da vista, com a margem)
  function fixarLugar(j, rel) {
    const s = Math.min(j.seguir.s, escalaQueCabe(tamanho(j), regiao().l, regiao().r, regiao().b, regiao().t));
    // folga: microgiros não encostam no limite; indo: termina de chegar lá mesmo se o arraste foi mais rápido que os quadros
    Object.assign(j.seguir, limitar(rel, extensao(tamanho(j), s), regiao(), SEGUIR.ZONA), { indo: true });
  }
  // lugar na vista durante o arraste: início + quanto o ponteiro andou na vista (+ o giro, com a mira da cabeça)
  function relArraste(m, dir) {
    const p = paraCabeca(angulos(dir), cab), olhar = m.id === 'olhar';
    return {
      x: m.rel0.x + (p.x - m.ptr0.x) + (olhar ? -difAng(cab.yaw, m.cab0.yaw) : 0),
      y: m.rel0.y + (p.y - m.ptr0.y) + (olhar ? cab.pitch - m.cab0.pitch : 0),
    };
  }

  function arrastar(c, raio) {
    const j = c.j;
    if (!j || !janelas.includes(j)) return;
    if (c.rel0) { c.rel = relArraste(c, raio.direction); return; }
    if (c.parte === 'barra') {
      const a = angulos(raio.direction);
      j.alvo.yaw = c.v0.yaw + difAng(a.yaw, c.a0.yaw);
      j.alvo.pitch = MathUtils.clamp(c.v0.pitch + (a.pitch - c.a0.pitch), G(-70), G(70));
    } else if (c.parte.startsWith('canto')) {
      const ang = raio.direction.angleTo(dirCentro(j.alvo));
      j.alvo.w = MathUtils.clamp(c.v0.w * (Math.tan(ang) / Math.tan(c.ang0)), 0.12, 2.5);
    }
  }

  // ----- mover sem pinça: selecionar a barra (permanência), mover com o ponteiro, parar para fixar; cancelar volta -----
  // tamanho: em vez do lugar, a largura segue o ponteiro (mais longe do centro da janela = maior), como pelos cantos
  function iniciarMover(j, id, tamanho = false) {
    const r = id === 'olhar' ? { d: raioOlhar.direction } : raios.get(id);
    if (!r || !janelas.includes(j)) return;
    if (cinema) sairCinema();
    const agora = performance.now();
    movendo = { j, id, tamanho, v0: { ...j.alvo }, a0: angulos(r.d), ancora: { t: agora, d: r.d.clone() }, moveu: false, progresso: 0 };
    if (tamanho) movendo.ang0 = Math.max(r.d.angleTo(dirCentro(j.alvo)), 1e-3);
    if (j.seguir) Object.assign(movendo, { rel0: paraCabeca(j.alvo, cab), ptr0: paraCabeca(angulos(r.d), cab), cab0: { ...cab } });
    marcar();
    aoAcao('mover', { ativo: true, tamanho });
  }
  function terminarMover(confirmar) {
    if (!movendo) return;
    const { j, v0, tamanho } = movendo;
    if (!confirmar && janelas.includes(j)) j.alvo.w = v0.w; // cancelado: o tamanho de antes também
    if (j.seguir) { if (confirmar && movendo.rel && janelas.includes(j)) fixarLugar(j, movendo.rel); } // cancelar: o lugar de antes
    else if (!confirmar && janelas.includes(j)) Object.assign(j.alvo, { yaw: v0.yaw, pitch: v0.pitch });
    else ancorar(j);
    movendo = null;
    pulso = performance.now();
    salvar(); marcar();
    aoAcao('mover', { ativo: false, confirmado: confirmar, tamanho });
  }
  function passoMover(agora, sensorOk) {
    const m = movendo, r = m.id === 'olhar' ? (mira.visible && sensorOk ? { d: raioOlhar.direction, t: agora } : null) : raios.get(m.id);
    if (!r || !janelas.includes(m.j)) return terminarMover(false); // perdeu a mão ou o sensor: volta para onde estava
    // ponteiro fora da cena (sobre o Cancelar da tela) ou sobre o Cancelar do dock: a janela espera parada
    if (agora - r.t > 150 || hovers.get(m.id)?.item === '#cancelar') { m.ancora = { t: agora, d: r.d.clone() }; m.progresso = 0; return; }
    const a = angulos(r.d);
    if (m.tamanho) m.j.alvo.w = MathUtils.clamp(m.v0.w * (Math.tan(r.d.angleTo(dirCentro(m.j.alvo))) / Math.tan(m.ang0)), 0.12, 2.5);
    else if (m.rel0) m.rel = relArraste(m, r.d);
    else {
      m.j.alvo.yaw = m.v0.yaw + difAng(a.yaw, m.a0.yaw);
      m.j.alvo.pitch = MathUtils.clamp(m.v0.pitch + (a.pitch - m.a0.pitch), G(-70), G(70));
    }
    if (r.d.angleTo(m.ancora.d) > PERM.TOL) m.ancora = { t: agora, d: r.d.clone() }; // ainda mexendo
    if (Math.abs(difAng(a.yaw, m.a0.yaw)) + Math.abs(a.pitch - m.a0.pitch) > G(2)) m.moveu = true;
    const parado = agora - m.ancora.t;
    // fixar ao parar só nos modos sem acessório (duas etapas, permanência); no padrão fixa com Espaço/Enter, Confirmar ou toque
    const auto = info.mira.confirmacao !== 'botao';
    m.progresso = auto && m.moveu ? Math.min(1, parado / info.mira.ms) : 0;
    if (auto && m.moveu && parado >= info.mira.ms) terminarMover(true);
    else if (auto && !m.moveu && parado > 3000) terminarMover(false); // começou sozinho e não moveu: desiste (com botão, só R1/R2 terminam)
  }

  function clicar(c) {
    const k = chaveDe(c), t = performance.now();
    perm.marcarAcionado(k, t); duas.bloquear(k, t); // pinça, toque, tecla e confirmação nunca acionam o mesmo controle duas vezes
    if (c.item === '#confirmar') return confirmarPendente();
    if (c.item === '#cancelar') return terminarMover(false);
    if (c.parte === 'mover' || c.parte === 'tamanho') return iniciarMover(c.j, c.id, c.parte === 'tamanho');
    if (c.item === '#mira') return aoAcao('mira');
    if (c.item === '#fundo') return; // fundo do menu: segura o clique
    if (c.parte === 'menu') { fecharMenu(); return abrir(c.item); } // escolher um app recolhe o menu
    if (c.item === '#realidade') return aoAcao('realidade');
    if (c.item) return c.item === '#frente' ? api.trazerFrente() : abrir(c.item);
    if (c.parte === 'fechar') return fechar(c.j);
    if (c.parte === 'cinema') return alternarCinema(c.j);
    if (c.parte === 'seguir') return alternarSeguir(c.j);
    if (c.parte === 'conteudo' && !c.j.video && c.j.ui.tocar(...c.xy)) c.j.sujo = true;
  }

  // ----- permanência: o que está sob a mira e se pode ser acionado assim -----
  const botaoEmXY = (j, xy) => j.ui.botoes.findIndex((b) => xy[0] >= b.x && xy[0] <= b.x + b.w && xy[1] >= b.y && xy[1] <= b.y + b.h);
  const chaveDe = (c) => (c.item ? `${c.parte === 'menu' ? 'menu' : 'dock'}|${c.item}` : c.parte === 'conteudo' ? `${c.j.id}|${botaoEmXY(c.j, c.xy)}` : `${c.j.id}|${{ mover: 'barra', tamanho: c.canto }[c.parte] ?? c.parte}`);
  // Só controles do próprio Glass: botões dos apps (menos os marcados sensíveis), itens do dock e o cinema.
  // Mover, redimensionar, fechar e o vídeo das janelas do PC ficam só com pinça ou toque (nada vai ao Windows sozinho).
  function alvoPermanencia(h, id = 'olhar') {
    const a = alvoBruto(h, id);
    if (movendo && a.chave !== 'dock|#cancelar') a.elegivel = false; // movendo: só o Cancelar (ou parar para fixar)
    return a;
  }
  function alvoBruto(h, id) {
    if (!h) return { chave: null };
    if (h.item === '#confirmar' || h.item === '#fundo') return { chave: null };
    if (h.item) return { chave: chaveDe(h), elegivel: true, clique: { item: h.item, parte: h.parte } };
    const j = h.j;
    if (h.parte === 'cinema') return { chave: `${j.id}|cinema`, elegivel: true, clique: { j, parte: 'cinema' } };
    if (h.parte === 'seguir') return { chave: `${j.id}|seguir`, elegivel: true, clique: { j, parte: 'seguir' } };
    if (h.parte === 'barra') return { chave: `${j.id}|barra`, elegivel: true, clique: { j, parte: 'mover', id } }; // mover sem pinça
    // canto: o tamanho sem pinça, só por confirmação explícita (toque, tecla, controle), nunca parado sobre ele
    if (h.parte.startsWith('canto')) return { chave: `${j.id}|${h.parte}`, elegivel: false, clique: { j, parte: 'tamanho', canto: h.parte, id } };
    if (h.parte === 'fechar') return { chave: `${j.id}|fechar`, elegivel: false, clique: { j, parte: 'fechar' } }; // só por confirmação explícita
    if (h.parte !== 'conteudo' || j.video) return { chave: `${j.id}|${h.parte}`, elegivel: false };
    const xy = pixel(h), i = botaoEmXY(j, xy);
    if (i < 0) return { chave: null };
    return { chave: `${j.id}|${i}`, elegivel: !j.ui.botoes[i].sensivel, clique: { j, parte: 'conteudo', xy } };
  }

  // ----- confirmação explícita (Espaço/Enter, botão Confirmar da tela, controle Bluetooth): age no que está destacado -----
  // Explícita = vale também para ações sensíveis do Glass e para fechar; nunca para o vídeo das janelas do PC (Windows).
  const pontAtivo = () => (info.mira.maoAtiva ? info.mira.mao : mira.visible ? 'olhar' : null);
  function confirmarPendente() {
    const a = pendenteAlvo;
    esconderConfirmar(); duas.cancelar();
    if (a?.clique) { clicar(a.clique); pulso = performance.now(); return true; }
    return false;
  }
  function confirmar(id = pontAtivo()) {
    if (id == null) return false;
    const h = hovers.get(id);
    if (movendo) { terminarMover(h?.item !== '#cancelar'); return true; }
    if (h?.item === '#confirmar') return confirmarPendente();
    const a = alvoBruto(h, id);
    if (!a.clique) return false;
    clicar(a.clique);
    pulso = performance.now();
    return true;
  }

  // ----- quadro a quadro: dock, animação suave, destaques, redesenho dos apps -----
  function atualizar(cabeca) {
    const f = fTmp.set(0, 0, -1).applyQuaternion(cabeca), a = angulos(f);
    yawCabeca = a.yaw; cab.yaw = a.yaw; cab.pitch = a.pitch;
    // suavização por tempo (igual em 30 ou 120 quadros/s): k(τ) = fração do caminho percorrida neste quadro
    const agora = performance.now(), dt = Math.min(0.1, (agora - tAnterior) / 1000);
    tAnterior = agora;
    const k = (tau) => 1 - Math.exp(-dt / tau), kj = k(0.06);
    if (Math.abs(difAng(yawCabeca, dockAlvo)) > OS.DOCK_SEGUE) dockAlvo = yawCabeca;
    let mudou = marcado;
    marcado = false;
    const dockAnda = Math.abs(difAng(dockAlvo, dockYaw)) > 1e-4;
    dockYaw += difAng(dockAlvo, dockYaw) * k(0.3);
    // No headset o dock fica abaixo da barra (mover, fechar…) da janela fixa mais baixa, nunca na frente do que se pega
    // para arrastar, e só aparece quando a mira chega nele (some um pouco acima: sem piscar na borda).
    const meiaDock = Math.atan((0.034 * dock.scale.x) / OS.DOCK_DIST);
    let topoDock = OS.DOCK_PITCH + meiaDock;
    for (const j of janelas) {
      if (!j.seguir && j.grupo.visible) topoDock = Math.min(topoDock, j.v.pitch - Math.atan((j.v.w * j.aspecto / 2 + 0.05) / j.v.dist) - G(2));
    }
    dockPitch += (Math.max(G(-40), topoDock - meiaDock) - dockPitch) * k(0.3); // nunca baixo demais para o pescoço
    posicionarDock();

    // a mira (só destaca) aparece no headset e, se ligada, também na tela única (celular na mão, com os sensores)
    const pm = info.mira, sensorOk = agora - pm.sensorT <= PERM.SENSOR_MS;
    mira.visible = (info.headset || pm.ligada) && !pm.maoAtiva;
    if (!mira.visible) hovers.delete('olhar');
    // lupa: olhar perto da borda da janela desloca a vista para lá (até meia vista por segundo); o miolo fica parado
    const hl = mira.visible ? hovers.get('olhar') : null;
    const naBorda = hl?.parte === 'conteudo' && hl.j.lupa && Math.max(Math.abs(hl.uv.x - 0.5), Math.abs(hl.uv.y - 0.5)) > 0.25;
    if (!naBorda) bordaDesde = agora;
    else if (agora - bordaDesde > 300) { // 0,3 s na borda: ler perto dela não desloca nada sem querer
      const l = hl.j.lupa, vel = (o) => (Math.sign(o) * Math.max(0, Math.abs(o) - 0.25)) / 0.25 * (0.5 / l.z);
      l.cx += vel(hl.uv.x - 0.5) * dt; l.cy += vel(hl.uv.y - 0.5) * dt;
      recortar(hl.j); mudou = true;
    }
    // fora do headset o dock é o da tela
    if (cab.pitch < dockPitch + meiaDock + G(2)) dockAberto = true; else if (cab.pitch > dockPitch + meiaDock + G(6)) dockAberto = false;
    dock.visible = info.headset && !cinema && dockAberto;
    if (dock.visible && !dockHits[0].material.map) dockHits.forEach((m, i) => { m.material.map = iconeDock(itensDock[i] ?? itemCancelar); m.material.needsUpdate = true; });
    cancelar3d.visible = !!movendo;
    if (mira.visible) {
      raioOlhar.direction.copy(f);
      ponteiro('olhar', raioOlhar, 'move');
      const ho = hovers.get('olhar'), d = Math.min(ho?.dist ?? 1.2, 1.2) - 0.01;
      mira.position.copy(f).multiplyScalar(d);
      mira.rotation.set(a.pitch, a.yaw, 0, 'YXZ');
    }
    // confirmação sem pinça para o ponteiro que manda agora (o dedo na tela única, senão a mira)
    const pid = pontAtivo(), h = pid != null ? hovers.get(pid) : null;
    let r = { progresso: 0, estado: pid == null ? 'livre' : 'destacando' };
    if (pid != null && pm.confirmacao !== 'botao') {
      const alvoP = alvoPermanencia(h, pid), sobre = h?.item === '#confirmar';
      const bloqueio = capturas.size ? 'ocupado' : pid === 'olhar' && !sensorOk ? 'sem-sensor'
        : pm.pausada && alvoP.chave !== 'dock|#mira' ? 'pausada' : null;
      if (movendo || (pm.confirmacao === 'permanencia' && pid === 'olhar')) { // o dedo em permanência é tratado no main.js
        perm.ms = pm.ms;
        r = perm.passo({ t: agora, chave: alvoP.chave, elegivel: alvoP.elegivel, dir: [f.x, f.y, f.z], bloqueio });
        if (r.disparar) { clicar(alvoP.clique); pulso = agora; }
      } else if (pm.confirmacao === 'duas-etapas') {
        const rr = duas.passo({ t: agora, chave: sobre ? null : alvoP.chave, elegivel: alvoP.elegivel, sobreConfirmar: sobre, bloqueio });
        if (rr.pendente && rr.pendente !== pendenteAlvo?.chave && !sobre && alvoP.chave === rr.pendente) mostrarConfirmar(alvoP, h);
        else if (!rr.pendente && !rr.disparar) esconderConfirmar();
        if (rr.disparar) { const alvoOk = pendenteAlvo; esconderConfirmar(); if (alvoOk) clicar(alvoOk.clique); pulso = agora; }
        r = { progresso: rr.progresso, estado: rr.estado };
      }
    } else esconderConfirmar();
    if (movendo?.id === pid) r = { ...r, progresso: movendo.progresso }; // movendo: o anel é o "fixar"
    if (r.progresso !== pm.progresso || r.estado !== pm.estado || agora - pulso < 250) mudou = true;
    pm.progresso = r.progresso; pm.estado = r.estado;
    if (mira.visible) {
      const ho = hovers.get('olhar'), d = Math.min(ho?.dist ?? 1.2, 1.2) - 0.01;
      const prog = pid === 'olhar' ? r.progresso : 0;
      anel.geometry.setDrawRange(0, 6 * Math.round(prog * SEG));
      anel.visible = prog > 0;
      // destaque suave: sobre um alvo a mira cresce um pouco; na pinça, encolhe; ao acionar, um pulso curto
      const p = Math.max(0, 1 - (agora - pulso) / 250);
      mira.scale.setScalar(d * (capturas.has('olhar') ? 0.8 : ho ? 1.3 : 1) * (1 + 0.5 * p));
      const parada = pm.confirmacao !== 'botao' && (r.estado === 'pausada' || r.estado === 'sem-sensor');
      mira.material.opacity = parada ? 0.3 : ho ? 0.95 : 0.7;
      // mãos: vazio = não vista, branco = vista, azul e maior = pinça
      indMaos.forEach((m, i) => {
        const s = info.maos?.[i];
        m.visible = !!info.maos;
        m.material.color.set(s?.pinca ? 0x4f9cff : 0xffffff);
        m.material.opacity = s?.visivel ? 1 : 0.25;
        m.scale.setScalar(s?.pinca ? 1.5 : 1);
      });
    }

    if (movendo) { passoMover(agora, sensorOk); mudou = true; }
    // presas ao cômodo: com a folha à vista, a posição vem da folha (a cabeça andou); sem ela, ficam onde estavam (3DoF)
    const segurando = (j) => movendo?.j === j || [...capturas.values()].some((c) => c.j === j && c.parte !== 'conteudo');
    if (api.sala?.estado === 'presa' && !cinema) {
      for (const j of janelas) {
        if (j.seguir || !j.sala || segurando(j)) continue;
        const p = api.sala.paraCena(j.sala);
        if (p) Object.assign(j.alvo, p);
      }
    }
    // Acompanhar: zona morta, suavização por tempo e limite rígido (a janela inteira, com a barra, sempre à vista)
    if (!cinema) {
      const reg = regiao(), hAtivo = pid != null ? hovers.get(pid) : null;
      for (const j of janelas) {
        if (!j.seguir) continue;
        const c = [...capturas.values()].find((x) => x.j === j && x.parte !== 'conteudo'), tam = tamanho(j);
        if (c && !c.rel0) continue; // redimensionando pelos cantos: parada no mundo enquanto segura
        let p;
        if (c || movendo?.j === j) { // arrastando a barra: o lugar na vista acompanha o ponteiro
          const rel = (c ?? movendo).rel ?? (c ?? movendo).rel0, sg = Math.min(j.seguir.s, escalaQueCabe(tam, reg.l, reg.r, reg.b, reg.t));
          p = limitar(rel, extensao(tam, sg), reg); j.seguir.sv = sg;
        } else {
          if (hAtivo?.j === j) j.apontadaT = agora; // apontada até 0,4 s depois de sair: na borda não alterna seguir/parar
          const r = passoSeguir(j.seguir, paraCabeca(j.alvo, cab), { reg, tam, dt, apontada: agora - (j.apontadaT ?? -1e9) < 400 });
          j.seguir.indo = r.indo; j.seguir.sv = r.s; p = r;
          if (r.indo) mudou = true;
        }
        Object.assign(j.alvo, daCabeca(p, cab));
        j.v.yaw = j.alvo.yaw; j.v.pitch = j.alvo.pitch; // já suavizado acima (e o limite rígido não pode atrasar)
      }
    }
    const sob = [...hovers.values()].filter(Boolean), presos = [...capturas.values()];
    const assin = [...sob, ...presos].map((h) => `${h.j?.id}:${h.parte}:${h.item}`).join();
    if (assin !== assinatura || (dock.visible && dockAnda)) { assinatura = assin; mudou = true; }
    // ordem de desenho entre janelas: a mais distante primeiro (o vidro translúcido não escreve profundidade)
    [...janelas].sort((x, y) => y.v.dist - x.v.dist).forEach((j, i) => { j.grupo.renderOrder = i - 100; });
    for (const j of janelas) {
      const v = j.v, t = j.alvo;
      if (j.video || Math.abs(difAng(t.yaw, v.yaw)) + Math.abs(t.pitch - v.pitch) + Math.abs(t.w - v.w) + Math.abs(t.dist - v.dist) > 1e-5) mudou = true;
      v.yaw += difAng(t.yaw, v.yaw) * kj; v.pitch += (t.pitch - v.pitch) * kj;
      v.w += (t.w - v.w) * kj; v.dist += (t.dist - v.dist) * kj;
      if (j.video?.videoWidth) {
        j.aspecto = j.video.videoHeight / j.video.videoWidth;
        if (j.encaixar) {
          j.encaixar = false; j.alvo.w = Math.min(j.alvo.w, larguraPadrao({ h: info.fovH, v: info.fovV }, j.aspecto, OS.DIST, info.headset));
        }
      }
      montar(j);
      // abertura: cresce de 92% e aparece em ~0,22 s
      const ab = Math.min(1, (agora - j.t0) / 220), ease = 1 - (1 - ab) ** 3;
      if (ab < 1) mudou = true;
      const sAlvo = j.seguir && !cinema ? j.seguir.sv ?? j.seguir.s : j.sRemota ?? 1;
      if (Math.abs(sAlvo - j.s) > 1e-4) { j.s += (sAlvo - j.s) * kj; mudou = true; }
      j.grupo.scale.setScalar((0.92 + 0.08 * ease) * j.s);
      const texSeguir = j.seguir ? TEX.seguir : TEX.fixa;
      if (j.p.seguir.material.map !== texSeguir) { j.p.seguir.material.map = texSeguir; mudou = true; }
      const naJanela = sob.some((h) => h.j === j), preso = presos.find((c) => c.j === j) ?? (movendo?.j === j ? { parte: 'barra' } : null);
      const em = (parte) => sob.some((h) => h.j === j && h.parte === parte) || preso?.parte === parte;
      const brilhoAlvo = preso ? 1 : naJanela ? 0.45 : 0;
      if (Math.abs(brilhoAlvo - j.brilho) > 0.002) mudou = true;
      j.brilho += (brilhoAlvo - j.brilho) * k(0.08); // borda de luz acende ao apontar
      const u = j.p.vidro.material.uniforms;
      u.brilho.value = j.brilho; u.opacidade.value = ease;
      j.p.barra.material.opacity = (em('barra') ? 0.95 : 0.45) * ease;
      j.p.barra.scale.y *= em('barra') ? 1.5 : 1;
      for (const c of ['cantoE', 'cantoD']) j.p[c].material.opacity = em(c) ? 1 : naJanela ? 0.35 : 0;
      for (const c of ['fechar', 'cinema', 'seguir']) {
        j.p[c].material.opacity = ease;
        j.p[c].scale.multiplyScalar(preso?.parte === c ? 0.9 : em(c) ? 1.2 : 1); // pinça afunda, apontar cresce
      }
      // redesenha só quando muda o que aparece: estado do app, botão sob o ponteiro ou botão apertado
      const hc = sob.find((h) => h.j === j && h.parte === 'conteudo'), pc = preso?.parte === 'conteudo' ? preso.xy : null;
      const hover = hc && !j.video ? pixel(hc) : null;
      const botaoEm = (pt) => (pt ? j.ui.botoes.findIndex((b) => pt[0] >= b.x && pt[0] <= b.x + b.w && pt[1] >= b.y && pt[1] <= b.y + b.h) : -1);
      const chave = `${j.app.chave?.(j.est, osApps) ?? ''}|${botaoEm(hover)}|${botaoEm(pc)}`;
      if (!j.video && (j.sujo || chave !== j.chave)) {
        j.ui.hover = hover; j.ui.press = pc;
        j.app.desenhar(j.ui, j.est, osApps);
        j.tex.needsUpdate = true;
        j.sujo = false; j.chave = chave;
        mudou = true;
      }
    }
    // menu de apps: só no headset; abre crescendo de 92% em ~0,22 s (como as janelas)
    if (menu.visible && !info.headset) fecharMenu();
    if (menu.visible) {
      const ab = Math.min(1, (agora - menuT0) / 220), ease = 1 - (1 - ab) ** 3;
      if (ab < 1) mudou = true;
      menu.scale.setScalar(0.92 + 0.08 * ease);
      fundoMenu.material.uniforms.opacidade.value = ease;
      for (const m of menuHits) m.material.opacity = ease;
    }
    for (const m of [...dockHits, ...menuHits]) {
      const u = m.userData, igual = (x) => x.item === u.item && x.parte === u.parte;
      // item do dock sob a mira cresce mais e vem à frente dos vizinhos: é o que se lê, no centro nítido da lente
      const alvoS = presos.some(igual) ? 0.9 : sob.some(igual) ? (u.parte === 'dock' ? 1.5 : 1.15) : 1;
      if (m.parent.visible && Math.abs(alvoS - u.s) > 1e-3) mudou = true;
      u.s += (alvoS - u.s) * k(0.05);
      m.scale.set(u.w * u.s, u.h * u.s, 1);
      if (u.parte === 'dock') m.position.z = Math.max(0, u.s - 1) * 0.03;
    }
    aviso3d.visible = info.headset && agora < avisoAte;
    if (aviso3d.visible) {
      const d = daCabeca({ x: 0, y: G(-7) }, cab); // perto do centro nítido da lente, sem cobrir a mira
      aviso3d.position.set(0, 0, -0.9).applyEuler(eTmp.set(d.pitch, d.yaw, 0, 'YXZ'));
      aviso3d.rotation.copy(eTmp);
      aviso3d.material.opacity = Math.min(1, (avisoAte - agora) / 400);
      mudou = true;
    } else if (avisoAte && agora - avisoAte < 100) mudou = true; // o último quadro sem ele
    botaoPalma.visible = !!palma && info.headset;
    if (botaoPalma.visible) {
      botaoPalma.position.copy(palma.dir).multiplyScalar(0.6);
      botaoPalma.lookAt(0, 0, 0);
      botaoPalma.scale.setScalar(palma.pronto ? 0.05 : 0.044); // ~4,5° a 0,6 m; cresce um pouco quando pronto
      botaoPalma.material.opacity = palma.pronto ? 1 : 0.45 + 0.45 * palma.progresso;
      anelPalma.geometry.setDrawRange(0, 6 * Math.round(palma.progresso * SEG));
      anelPalma.material.color.setHex(palma.pronto ? 0x6fe39a : 0xffffff);
    }
    return mudou;
  }

  // ----- layout salvo neste aparelho -----
  function serializar() {
    const lista = cinema ? cinema.antes.filter(([x]) => janelas.includes(x)) : janelas.map((x) => [x, x.alvo]);
    // acompanhando: guarda a posição fixa de antes (volta para ela ao desligar) e o lugar na vista
    return {
      v: 1, mundo: info.mundo,
      janelas: lista.map(([x, a]) => ({
        app: x.appId, ...(x.seguir ? x.seguir.fixa : { yaw: a.yaw, pitch: a.pitch, dist: a.dist }), w: a.w, fonte: x.fonte, nome: x.nome,
        ...(x.seguir && { seguir: { x: x.seguir.x, y: x.seguir.y, s: x.seguir.s } }), ...(x.sala && { sala: x.sala }),
      })),
    };
  }
  function salvar() {
    clearTimeout(salvarT);
    salvarT = setTimeout(() => { try { localStorage.setItem(chave, JSON.stringify(serializar())); } catch { /* sem armazenamento */ } }, 150);
  }

  const api = {
    raiz, janelas, info, dock, mira, abrir, fechar, setVideo, ponteiro, atualizar, apontarMaos, limparMaos,
    // panorama do mundo atual (imagem) ou null: o vidro das janelas mostra uma cópia borrada dele
    setFundo(img) {
      fundoVidro.value?.dispose();
      fundoVidro.value = img ? desfocar(img) : null;
      temFundo.value = img ? 1 : 0;
      marcar();
    },
    get cinema() { return !!cinema; },
    get yawCabeca() { return yawCabeca; },
    capturado: (id) => capturas.has(id),
    get ocupado() { return capturas.size > 0 || !!movendo; }, // algum ponteiro segurando (arraste, zoom) ou movendo
    // menu de apps (palma): abre à frente ou fecha; escolher um app também fecha
    menu, alternarMenu: () => (menu.visible ? fecharMenu() : abrirMenu()), fecharMenu,
    get menuAberto() { return menu.visible; },
    lupa, conteudoUV,
    get comLupa() { return janelas.some((j) => j.lupa); },
    sairLupa() { for (const j of janelas) if (j.lupa) { j.lupa = null; recortar(j); } marcar(); },
    get olharSobre() { return (mira.visible && hovers.get('olhar')) || null; }, // { j, parte, uv } sob a mira da cabeça
    // botão junto à palma: { dir (Vector3), progresso, pronto } ou null
    setPalma(p) {
      if (!p && !palma) return;
      palma = p && { ...p, dir: p.dir.clone() };
      marcar();
    },
    get palma() { return palma && { progresso: palma.progresso, pronto: palma.pronto, visivel: botaoPalma.visible }; },
    semHover: (id) => hovers.delete(id),
    alternarCinema, sairCinema: () => cinema && sairCinema(),
    olhar: (tipo) => ponteiro('olhar', raioOlhar, tipo),
    // yaw: rumo alvo (padrão: para onde a cabeça aponta agora). As que acompanham continuam na vista; a posição fixa
    // delas (para onde voltam) gira junto com as outras.
    trazerFrente(yaw = yawCabeca) {
      if (cinema) sairCinema();
      const fx = fixas(), seg = janelas.filter((j) => j.seguir);
      const d = deltaFrente(fx.length ? fx.map((j) => j.alvo) : seg.map((j) => j.seguir.fixa), yaw);
      for (const j of fx) { j.alvo = girar(j.alvo, d); ancorar(j); }
      for (const j of seg) j.seguir.fixa = girar(j.seguir.fixa, d);
      dockAlvo = yaw;
      salvar();
    },
    alternarSeguir, aviso,
    // referência do cômodo (main.js): { estado, paraCena(ancora), daCena(alvo) } ou null
    sala: null,
    ancorarTodas() { janelas.forEach((j) => { if (!j.sala) ancorar(j); }); salvar(); }, // as que já têm lugar no cômodo voltam a ele
    esquecerComodo() { janelas.forEach((j) => { j.sala = null; }); salvar(); },
    // renderizador do PC: pose da janela como o celular a desenha (inclui Acompanhar e a escala visual)
    pose: (j) => ({ yaw: j.v.yaw, pitch: j.v.pitch, w: j.v.w, dist: j.v.dist, s: j.s }),
    posicionar(j, p) {
      if (![p?.yaw, p?.pitch, p?.w, p?.dist, p?.s].every(Number.isFinite)) return;
      j.alvo = { yaw: p.yaw, pitch: p.pitch, w: p.w, dist: p.dist }; j.v = { ...j.alvo }; j.sRemota = p.s; j.s = p.s;
      marcar();
    },
    trazerDock() { dockAlvo = yawCabeca; },
    marcar, // algo visível mudou fora do OS (ex.: estado das mãos): desenha no próximo quadro
    // apontar e esperar (indicador na tela única): o que está sob o ponteiro id e acioná-lo
    alvoPonteiro: (id) => alvoPermanencia(hovers.get(id), id),
    acionarAlvo: (a) => a?.clique && clicar(a.clique),
    soltarPonteiro(id) { hovers.delete(id); raios.delete(id); }, // a mão sumiu
    cancelarMover: () => terminarMover(false),
    confirmar, // Espaço/Enter ou botão Confirmar: aciona o que o ponteiro ativo destaca
    get confirmar3d() { return confirmar3d; },
    get pendente() { return pendenteAlvo?.chave ?? null; },
    get movendo() { return movendo && { app: movendo.j.appId, id: movendo.id, progresso: movendo.progresso, tamanho: movendo.tamanho }; },
    layoutInicial() {
      [...janelas].forEach(fechar);
      for (const id of OS.LAYOUT_INICIAL) abrir(id, { aoLado: true });
    },
    restaurar() {
      let s = null;
      try { s = JSON.parse(localStorage.getItem(chave)); } catch { /* corrompido: começa do zero */ }
      if (!Array.isArray(s?.janelas)) { api.layoutInicial(); return null; }
      for (const x of s.janelas) if (APPS[x.app] || x.app === 'pcfonte') abrir(x.app, x);
      return s;
    },
    salvarAgora: () => { clearTimeout(salvarT); try { localStorage.setItem(chave, JSON.stringify(serializar())); } catch { /* idem */ } },
    // inspeção/testes: graus, arredondado
    estado: () => janelas.map((j) => ({ app: j.appId, fonte: j.fonte, yaw: +MathUtils.radToDeg(j.alvo.yaw).toFixed(1), pitch: +MathUtils.radToDeg(j.alvo.pitch).toFixed(1), w: +j.alvo.w.toFixed(3), visivel: j.grupo.visible, modo: j.seguir ? 'acompanhar' : 'fixa' })),
    // lugar de uma janela na vista (graus; x + = direita) e a escala visual: inspeção/testes
    naVista: (j) => { const r = paraCabeca(j.v, cab); return { x: +MathUtils.radToDeg(r.x).toFixed(2), y: +MathUtils.radToDeg(r.y).toFixed(2), s: +j.s.toFixed(3) }; },
    sujo: osApps.sujo,
  };
  return api;
}

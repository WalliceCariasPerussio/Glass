// Cena 3D (Three.js): cubo manipulável por gestos + estéreo para o HoloKit caseiro (hardware/).
// Unidades em metros. ATENÇÃO: não há rastreamento espacial do mundo — a câmera 3D é fixa à tela.
import {
  WebGLRenderer, Scene, PerspectiveCamera, AmbientLight, DirectionalLight, Group, Mesh, Color,
  BoxGeometry, MeshStandardMaterial, LineSegments, EdgesGeometry, LineBasicMaterial, Vector2, Vector3,
  Quaternion, Euler, Raycaster, Points, BufferGeometry, BufferAttribute, PointsMaterial, MathUtils,
  PlaneGeometry, MeshBasicMaterial, VideoTexture, SRGBColorSpace, SphereGeometry, TextureLoader,
  ShaderMaterial, OrthographicCamera, Vector4, Matrix3, Matrix4, WebGLRenderTarget,
} from 'three';
import { createOS, OS } from './os.js';
import { regiaoVisivel } from './acompanhar.js';
import { manipulate } from './manip.js';
import { headsetLayout, fatorDistorcao } from './headset.js';
import { perfil as perfilDe } from './perfis.js'; // HoloKit (CAD) ou visor VR direto

// posição dos blocos do número do quadro (px CSS a partir do canto superior esquerdo); main.js lê no celular
export const SEQ = { x: 4, y: 4, lado: 8 };

// remoto: true no renderizador do PC (render.js) — desenha o que o celular mandar (setEstado), sem animar sozinho.
// aoAcao: pedidos do Glass OS (os.js) ao resto do app.
export function createScene(canvas, { remoto = false, aoAcao } = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.01, 50);
  const eyes = [new PerspectiveCamera(), new PerspectiveCamera()]; // esquerdo, direito
  const cabeca = new Quaternion(); // orientação da cabeça no headset (sensores do celular): telas ficam paradas no espaço
  let ipd = 0.064;
  scene.add(new AmbientLight(0xffffff, 0.7));
  const light = new DirectionalLight(0x9ff6ff, 2.2);
  light.position.set(1, 2, 1);
  scene.add(light);

  const box = new Mesh(new BoxGeometry(0.15, 0.15, 0.15), new MeshStandardMaterial({
    color: 0x0b6b80, emissive: 0x06303a, metalness: 0.2, roughness: 0.35, transparent: true, opacity: 0.6,
  }));
  const cube = new Group();
  cube.add(box, new LineSegments(new EdgesGeometry(box.geometry), new LineBasicMaterial({ color: 0x5ff3ff })));
  cube.visible = false; // o início é o Glass OS; o cubo de demonstração fica em ⚙ Mais
  scene.add(cube);

  // em retrato o cubo sobe um pouco para não ficar sob o painel do laboratório
  const home = () => new Vector3(0, camera.aspect < 1 ? 0.03 : -0.04, -0.6);
  const target = { pos: new Vector3(), q: new Quaternion(), s: 1 };
  let spin = true, grabbed = false;

  // Mãos como pontos 3D (usado no estéreo): x/y da imagem projetados num plano a 0,6 m + profundidade relativa.
  const handGeo = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(42 * 3), 3));
  const hands = new Points(handGeo, new PointsMaterial({ color: 0xffffff, size: 0.008 }));
  hands.visible = false;
  hands.frustumCulled = false;
  scene.add(hands);

  // Mundo (modo VR): panorama 360° numa esfera grande. Sem mundo o fundo é transparente (realidade/AR).
  // Panorama é o formato certo para 3DoF: sem posição da cabeça, geometria 3D não daria paralaxe nenhuma.
  const geoMundo = new SphereGeometry(30, 64, 32);
  geoMundo.scale(-1, 1, 1); // vista de dentro, sem espelhar o panorama
  const mundo = new Mesh(geoMundo, new MeshBasicMaterial({ toneMapped: false, depthWrite: false }));
  mundo.renderOrder = -1;
  mundo.visible = false;
  scene.add(mundo);
  let mundoPedido = 0;

  // Realidade no visor fechado (VR Box): a câmera traseira num quadro preso à cabeça, longe, atrás das janelas. Uma
  // câmera só e 3DoF: os dois olhos veem a mesma imagem, sem profundidade.
  // Campo horizontal da câmera que o Chrome abre para facingMode 'environment': no A23 é a ultra-angular (dumpsys
  // media.camera: lente 1,3 mm, sensor 3,36 mm → 104,5°; a principal teria 66°). Com o campo certo nada fica pequeno.
  // shortcut: valor só do A23; noutro celular medir (dumpsys) e pôr por aparelho, como o ppi em perfis.js
  const REAL = { dist: 10, hfov: 2 * Math.atan(3.3576 / 2 / 1.3) };
  const realidade = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ toneMapped: false, depthWrite: false }));
  realidade.renderOrder = -1;
  realidade.visible = false;
  realidade.frustumCulled = false;
  scene.add(realidade);

  // Glass OS: janelas espaciais, dock e mira (os.js). Recebe os ponteiros antes do cubo.
  const os = createOS(scene, { aoAcao });

  // view: tamanho da tela do celular (no PC vem do celular; no celular é a própria janela)
  const size = { w: 1, h: 1, dpr: 1 };
  const margens = { cima: 0, baixo: 0 }; // px da tela única cobertos por controles da página (barra de cima, dock)
  let view = null, forcar = true, ultimoDesenho = 0;
  let otica = perfilDe('holokit'); // perfil óptico ativo (src/perfis.js)
  const qDesenhada = new Quaternion();
  const resize = () => {
    const v = view ?? { w: innerWidth, h: innerHeight, dpr: Math.min(devicePixelRatio, 2) }; // celular: 2x poupa bateria
    if (size.w === v.w && size.h === v.h && size.dpr === v.dpr && renderer.getPixelRatio() === v.dpr) return;
    Object.assign(size, v);
    renderer.setPixelRatio(v.dpr);
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    forcar = true;
  };
  resize();
  addEventListener('resize', resize);
  target.pos.copy(home());
  cube.position.copy(target.pos);

  const halfH = (z) => Math.abs(z) * Math.tan(MathUtils.degToRad(camera.fov / 2));
  const pxToWorld = (z) => (2 * halfH(z)) / size.h;

  // Ponteiros (mão, toque ou mouse) com o celular na mão: o cubo (mais perto) ganha; senão vão para o Glass OS.
  // No headset o ponteiro é o olhar: tocar a tela = pinça no que a mira aponta (toque alternativo).
  const ray = new Raycaster(), ndc = new Vector2(), qTmp = new Quaternion(), eTmp = new Euler(), vMov = new Vector3();
  const raioTela = (x, y) => {
    ndc.set((x / size.w) * 2 - 1, -(y / size.h) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    return ray.ray;
  };
  let b, grabCubo = false;
  const toquesOlhar = new Set();
  manipulate(canvas, {
    accept: (e, n) => {
      if (stereoOn) { toquesOlhar.add(e.pointerId); os.olhar('down'); return false; }
      if (n > 0) return grabCubo;
      const r = raioTela(e.clientX, e.clientY);
      grabCubo = cube.visible && !!ray.intersectObject(box)[0];
      if (!grabCubo) os.ponteiro(e.pointerId, r, 'down');
      return grabCubo;
    },
    onStart: () => {
      b = { pos: target.pos.clone(), q: target.q.clone(), s: target.s };
      grabbed = true;
    },
    onChange: ({ dx, dy, scale, n }) => {
      if (n === 1) return void target.q.copy(b.q).premultiply(qTmp.setFromEuler(eTmp.set(dy * 0.012, dx * 0.012, 0)));
      const k = pxToWorld(b.pos.length());
      target.pos.copy(b.pos).add(vMov.set(dx * k, -dy * k, 0).applyQuaternion(camera.quaternion)); // no plano da tela
      target.s = MathUtils.clamp(b.s * scale, 0.3, 4);
    },
    onEnd: () => { grabbed = false; grabCubo = false; },
  });
  for (const tipo of ['move', 'up', 'cancel']) {
    addEventListener(`pointer${tipo}`, (e) => {
      if (toquesOlhar.has(e.pointerId)) { if (tipo !== 'move') { toquesOlhar.delete(e.pointerId); os.olhar(tipo); } return; }
      if (stereoOn || (tipo === 'move' && e.target !== canvas && !os.capturado(e.pointerId))) return;
      os.ponteiro(e.pointerId, raioTela(e.clientX, e.clientY), tipo);
    });
  }

  let stereoOn = false;
  const spinQ = new Quaternion().setFromEuler(new Euler(0.002, 0.006, 0));
  function render() {
    if (spin && !grabbed && !remoto) target.q.premultiply(spinQ);
    // suavização da manipulação (interpolação a cada quadro)
    cube.position.lerp(target.pos, 0.35);
    cube.quaternion.slerp(target.q, 0.35);
    cube.scale.setScalar(MathUtils.lerp(cube.scale.x, target.s, 0.35));
    // 3DoF: a câmera (celular na mão) e os olhos (headset) giram com a cabeça; os pontos das mãos vão junto
    camera.quaternion.copy(cabeca);
    hands.quaternion.copy(cabeca);
    if (realidade.visible) {
      const v = realidade.material.map.image, w = 2 * REAL.dist * Math.tan(REAL.hfov / 2);
      realidade.scale.set(w, (w * (v.videoHeight || 9)) / (v.videoWidth || 16), 1);
      realidade.position.set(0, 0, -REAL.dist).applyQuaternion(cabeca);
      realidade.quaternion.copy(cabeca);
    }
    // campo de visão real para o Glass OS dimensionar as janelas: óptica do headset ou câmera da tela
    const lay = stereoOn ? headsetLayout(otica, size.w, view?.dpr ?? devicePixelRatio, ipd, size.h) : null;
    if (lay) {
      const [l, r, t, bb, n] = lay.olhos[0].frustum, k = otica.distorcao ?? [0, 0], max = MathUtils.degToRad(otica.fov_max_graus ?? 90);
      // tangente na tela → ângulo visto pela lente, até o campo máximo do visor (VR Box: ~89° na horizontal)
      const visto = (x) => Math.sign(x) * Math.min(max, Math.atan(Math.abs(x) * fatorDistorcao(x * x, k)));
      os.info.fovH = visto(r / n) - visto(l / n); os.info.fovV = visto(t / n) - visto(bb / n);
    } else {
      os.info.fovV = MathUtils.degToRad(camera.fov);
      os.info.fovH = 2 * Math.atan(Math.tan(os.info.fovV / 2) * camera.aspect);
    }
    // o que os dois olhos veem ao mesmo tempo (Acompanhar mantém a janela inteira aí dentro); na tela única, sem a
    // faixa coberta pela barra de cima e pelo dock
    const vista = regiaoVisivel(lay ? { olhos: lay.olhos, dist: OS.DIST } : { fovH: os.info.fovH, fovV: os.info.fovV });
    if (!lay) {
      const tv = Math.tan(os.info.fovV / 2);
      vista.t = Math.atan(tv * (1 - (2 * margens.cima) / size.h)); vista.b = -Math.atan(tv * (1 - (2 * margens.baixo) / size.h));
    }
    os.info.vista = vista;
    os.info.headset = stereoOn;
    const mudou = os.atualizar(cabeca);
    // Desenho sob demanda: cena parada (cabeça, janelas, hover, mundo) não é redesenhada. Poupa GPU e bateria do celular
    // e deixa a página livre para as mãos. No headset, no PC (remoto) e com o cubo à vista desenha sempre.
    // Rede de segurança: pelo menos 2 vezes por segundo, caso alguma mudança não tenha sido avisada.
    const agora = performance.now();
    if (!remoto && !stereoOn && !cube.visible && !forcar && !mudou && qDesenhada.equals(cabeca) && agora - ultimoDesenho < 500) return;
    forcar = false; ultimoDesenho = agora; qDesenhada.copy(cabeca);
    if (!stereoOn) return renderer.render(scene, camera);
    renderStereo(lay);
  }

  // Estéreo físico (como o SDK HoloKit, MIT): janela de cada olho em mm na tela, a partir da borda inferior,
  // que no headset apoia no berço. Exige tela cheia (app pela Tela de Início) para a borda da página = borda da tela.
  const marca = new Color(0xffffff), transparente = new Color(0x000000);
  function renderStereo({ olhos, marca: m }) {
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    const k = otica.distorcao ?? [0, 0], distorce = !!(k[0] || k[1]);
    olhos.forEach(({ x, y, w, h, posicao, frustum: [l, r, t, b, n] }, i) => {
      const cam = eyes[i];
      if (distorce) return olhoDistorcido(i, { x, y, w, h, posicao, frustum: [l, r, t, b, n] }, k);
      cam.projectionMatrix.makePerspective(l, r, t, b, n, 50);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      cam.position.set(posicao, 0, 0).applyQuaternion(cabeca);
      cam.quaternion.copy(cabeca);
      cam.updateMatrixWorld();
      renderer.setScissor(x, y, w, h);
      renderer.setViewport(x, y, w, h);
      renderer.render(scene, cam);
    });
    desenharMarca(m);
  }
  // Visor direto: a lente simples estica as bordas (almofada). Cada olho é desenhado numa textura com um campo um pouco
  // maior e levado à tela com a distorção inversa (barril), centrada no eixo da lente (o centro da janela do olho).
  // sem MSAA: no Adreno 610 (A23) a resolução do MSAA em textura custa caro e o texto das janelas já vem de texturas
  const alvosOlho = [0, 1].map(() => new WebGLRenderTarget(1, 1));
  const matDist = new ShaderMaterial({
    uniforms: { tex: { value: null }, dst: { value: new Vector4() }, src: { value: new Vector4() }, k: { value: new Vector2() }, centro: { value: new Vector2() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tex; uniform vec4 dst; uniform vec4 src; uniform vec2 k; uniform vec2 centro; varying vec2 vUv;
      void main() {
        vec2 p = vec2(mix(dst.x, dst.y, vUv.x), mix(dst.w, dst.z, vUv.y)) - centro; // tangentes, a partir do eixo da lente
        float r2 = dot(p, p);
        vec2 q = centro + p * (1.0 + k.x * r2 + k.y * r2 * r2); // o ângulo que a lente mostra neste ponto da tela
        vec2 uv = vec2((q.x - src.x) / (src.y - src.x), (q.y - src.w) / (src.z - src.w));
        gl_FragColor = any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0, 0.0, 0.0, 1.0) : texture2D(tex, uv);
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false,
  });
  const cenaDist = new Scene(), camDist = new OrthographicCamera();
  cenaDist.add(new Mesh(new PlaneGeometry(1, 1), matDist));
  function olhoDistorcido(i, { x, y, w, h, posicao, frustum: [l, r, t, b, n] }, k) {
    // eixo da lente = eixo do olho (visor direto: eixos = IPD), tangente 0; a janela pode não ser centrada nele (vai até
    // a borda da tela). A textura cobre o que a lente mostra em cada borda, até o campo máximo do visor.
    const tMax = otica.fov_max_graus ? Math.tan(MathUtils.degToRad(otica.fov_max_graus)) : Infinity;
    const ex = Math.max(-l, r) / n, ey = Math.max(t, -b) / n; // o canto mais longe de cada lado puxa a borda
    const visto = (e, o) => Math.min(tMax, e * fatorDistorcao(e * e + o * o, k));
    const L = -visto(-l / n, ey) * n, R = visto(r / n, ey) * n, T = visto(t / n, ex) * n, B = -visto(-b / n, ex) * n;
    const cam = eyes[i], dpr = renderer.getPixelRatio(), rt = alvosOlho[i];
    // mesma densidade da tela no centro da lente (lá a distorção é 1)
    const lw = Math.min(4096, Math.round((w * dpr * (R - L)) / (r - l))), lh = Math.min(4096, Math.round((h * dpr * (T - B)) / (t - b)));
    if (rt.width !== lw || rt.height !== lh) rt.setSize(lw, lh);
    cam.projectionMatrix.makePerspective(L, R, T, B, n, 50);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.position.set(posicao, 0, 0).applyQuaternion(cabeca);
    cam.quaternion.copy(cabeca);
    cam.updateMatrixWorld();
    renderer.setScissorTest(false);
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.setClearColor(transparente, 0);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
    const u = matDist.uniforms;
    u.tex.value = rt.texture; u.k.value.set(k[0], k[1]); u.centro.value.set(0, 0);
    u.dst.value.set(l / n, r / n, t / n, b / n); u.src.value.set(L / n, R / n, T / n, B / n);
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, w, h);
    renderer.setViewport(x, y, w, h);
    renderer.render(cenaDist, camDist);
  }

  // marca de alinhamento: case com o entalhe da aba do berço (perfil sem marca: nada)
  function desenharMarca(m) {
    if (!m) return;
    renderer.setScissorTest(true);
    retangulo(m.x - 1, 0, 2, m.h, marca);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.w, size.h);
  }
  const preto = new Color(0x000000);
  function retangulo(x, y, w, h, cor) {
    renderer.setScissor(x, y, w, h);
    renderer.setClearColor(cor, 1);
    renderer.clear();
    renderer.setClearColor(transparente, 0);
  }

  // Número do quadro (0–255) em 8 blocos preto/branco no canto superior esquerdo, fora das janelas dos olhos:
  // sobrevive à compressão H.264 e diz ao celular com que pose da cabeça o PC desenhou este quadro.
  function marcarSeq(seq) {
    renderer.setScissorTest(true);
    for (let i = 0; i < 8; i++) retangulo(SEQ.x + i * SEQ.lado, size.h - SEQ.y - SEQ.lado, SEQ.lado, SEQ.lado, (seq >> i) & 1 ? marca : preto);
    renderer.setScissorTest(false);
  }

  // Reprojeção (como o timewarp do ALVR/Virtual Desktop): gira o quadro que o PC desenhou com a pose antiga
  // para a pose atual da cabeça, olho a olho. Esconde a latência do Wi-Fi ao virar a cabeça (só rotação).
  const reproj = new ShaderMaterial({
    uniforms: { tex: { value: null }, rect: { value: new Vector4() }, fr: { value: new Vector4() }, near: { value: 0.08 }, delta: { value: new Matrix3() } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tex; uniform vec4 rect; uniform vec4 fr; uniform float near; uniform mat3 delta; varying vec2 vUv;
      void main() {
        vec3 d = delta * vec3(mix(fr.x, fr.y, vUv.x), mix(fr.w, fr.z, vUv.y), -near); // raio de agora -> câmera do PC
        vec2 q = vec2((-near * d.x / d.z - fr.x) / (fr.y - fr.x), (-near * d.y / d.z - fr.w) / (fr.z - fr.w));
        bool fora = d.z > -1e-4 || any(lessThan(q, vec2(0.0))) || any(greaterThan(q, vec2(1.0)));
        gl_FragColor = fora ? vec4(0.0, 0.0, 0.0, 1.0) : texture2D(tex, rect.xy + q * rect.zw);
      }`,
    depthTest: false, depthWrite: false,
  });
  const telao = new Scene();
  telao.add(new Mesh(new PlaneGeometry(1, 1), reproj));
  const camTelao = new OrthographicCamera();
  let texRemoto = null;
  const m4 = new Matrix4();
  function renderRemoto(video, delta) {
    if (texRemoto?.image !== video) { texRemoto?.dispose(); texRemoto = new VideoTexture(video); }
    const { olhos, marca: m } = headsetLayout(otica, size.w, devicePixelRatio, ipd, size.h);
    reproj.uniforms.tex.value = texRemoto;
    reproj.uniforms.delta.value.setFromMatrix4(m4.makeRotationFromQuaternion(delta));
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    for (const { x, y, w, h, frustum: [l, r, t, b, n] } of olhos) {
      reproj.uniforms.rect.value.set(x / size.w, y / size.h, w / size.w, h / size.h);
      reproj.uniforms.fr.value.set(l, r, t, b);
      reproj.uniforms.near.value = n;
      renderer.setScissor(x, y, w, h);
      renderer.setViewport(x, y, w, h);
      renderer.render(telao, camTelao);
    }
    desenharMarca(m);
  }

  function setHands(pts) {
    const arr = handGeo.attributes.position.array;
    arr.fill(0);
    pts.forEach((p, i) => p?.forEach((l, j) => {
      const D = 0.6 * (1 + l.z), hh = halfH(D);
      const o = (i * 21 + j) * 3;
      arr[o] = ((l.x / size.w) * 2 - 1) * hh * camera.aspect;
      arr[o + 1] = -((l.y / size.h) * 2 - 1) * hh;
      arr[o + 2] = -D;
    }));
    handGeo.attributes.position.needsUpdate = true;
  }

  return {
    render, setHands, renderRemoto, marcarSeq,
    setStereo(on) { stereoOn = on; hands.visible = on; forcar = true; },
    setIPD(m) { ipd = m; forcar = true; },
    setMargens({ cima = 0, baixo = 0 }) { margens.cima = Math.max(0, cima); margens.baixo = Math.max(0, baixo); },
    // perfil óptico (id de src/perfis.js) e ajuste da distorção [k1, k2] medido no teste de alinhamento
    setPerfil(id, distorcao) { otica = { ...perfilDe(id), ...(distorcao && { distorcao }) }; forcar = true; },
    get perfil() { return otica; },
    forcarDesenho() { forcar = true; }, // autodiagnóstico: mede a cena desenhada a cada quadro
    setHead(q) { cabeca.copy(q); },
    // estado para o renderizador do PC (o celular é a fonte da verdade; o PC só desenha)
    getEstado: () => ({
      view: { w: size.w, h: size.h, dpr: devicePixelRatio }, stereo: stereoOn, ipd, cabeca: cabeca.toArray(), perfil: otica.tipo, distorcao: otica.distorcao, ppi: otica.ppi,
      cubo: { v: cube.visible, p: cube.position.toArray(), q: cube.quaternion.toArray(), s: cube.scale.x },
    }),
    setEstado(e) {
      view = e.view; resize();
      stereoOn = e.stereo; ipd = e.ipd; cabeca.fromArray(e.cabeca);
      if (e.perfil) otica = { ...perfilDe(e.perfil), distorcao: e.distorcao ?? perfilDe(e.perfil).distorcao, ...(e.ppi && { ppi: e.ppi }) }; // o PC desenha com a óptica e a tela do celular
      cube.visible = e.cubo.v;
      // tela do PC onde o celular a desenha (fixa, acompanhando ou presa ao cômodo: quem decide é o celular)
      const jt = e.tela?.pose && os.janelas.find((x) => x.fonte === 'tela');
      if (jt) os.posicionar(jt, e.tela.pose);
      target.pos.fromArray(e.cubo.p); target.q.fromArray(e.cubo.q); target.s = e.cubo.s;
      cube.position.copy(target.pos); cube.quaternion.copy(target.q); cube.scale.setScalar(target.s);
      forcar = true;
    },
    setVisible(v) { cube.visible = v; forcar = true; },
    get visible() { return cube.visible; },
    setSpin(v) { spin = v; },
    get spin() { return spin; },
    get scale() { return target.s; },
    reset() { target.pos.copy(home()); target.q.identity(); target.s = 1; os.trazerDock(); },
    os, raioTela,
    // ponto (coordenadas locais de obj) → px da tela; usado pelos testes para mirar em janelas e botões 3D
    projetar(obj, local = [0, 0, 0]) {
      obj.updateWorldMatrix(true, false);
      camera.updateMatrixWorld();
      const v = obj.localToWorld(new Vector3(...local)).project(camera);
      return [((v.x + 1) / 2) * size.w, ((1 - v.y) / 2) * size.h];
    },
    // tela inteira do PC como janela do Glass OS (render.js no PC usa isto); video null fecha
    setScreen(video) {
      const j = os.janelas.find((x) => x.fonte === 'tela');
      if (!video) return void (j && os.fechar(j));
      os.setVideo(j ?? os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' }), video);
    },
    get screen() { return os.janelas.find((x) => x.fonte === 'tela' && x.video)?.p.conteudo ?? { visible: false }; },
    // panorama 360° (url, blob: ou null = sem mundo); o último pedido vence
    async setMundo(url) {
      const n = ++mundoPedido;
      if (!url) { mundo.visible = false; os.setFundo(null); forcar = true; return; }
      const t = await new TextureLoader().loadAsync(url);
      if (n !== mundoPedido) return t.dispose();
      t.colorSpace = SRGBColorSpace;
      mundo.material.map?.dispose();
      mundo.material.map = t;
      mundo.material.needsUpdate = true;
      mundo.visible = true;
      os.setFundo(t.image); // vidro fosco das janelas
      forcar = true;
    },
    // vídeo da câmera como Realidade no headset fechado; null esconde
    setRealidade(video) {
      const m = realidade.material;
      if ((m.map?.image ?? null) !== video) {
        m.map?.dispose();
        m.map = video && Object.assign(new VideoTexture(video), { colorSpace: SRGBColorSpace });
        m.needsUpdate = true;
      }
      realidade.visible = !!video;
      forcar = true;
    },
    get realidade() { return realidade; },
    escurecerMundo(on) { mundo.material.color.setScalar(on ? 0.25 : 1); forcar = true; }, // modo cinema
    get mundo() { return mundo; },
  };
}

// Orquestrador: câmera → MediaPipe → motor de gestos → eventos de ponteiro no DOM → overlay/3D/UI + Glass OS.
import { nativo, enviarNativo, urlArquivo } from './arquivos.js'; // primeiro: no app, liga a ponte e o endereço do PC
import { bus, emit } from './bus.js';
import { startCamera, createLandmarker } from './vision.js';
import { createGestureEngine, coverMap } from './gestures.js';
import { dispatchHandEvents, updateHover, cancelarCapturas } from './pointer.js';
import { createOverlay } from './overlay.js';
import { createScene, SEQ } from './scene.js';
import { setCast } from './cast.js';
import { criarRecebedor } from './telapc.js';
import { APPS, MUNDOS } from './apps.js';
import { dicaR1, tipoDica } from './os.js';
import { CORES, iconeSVG } from './icones.js';
import { createDiagnostico } from './diagnostico.js';
import { ajustarMs, criarPermanencia } from './permanencia.js';
import { criarGestoPalma } from './palma.js';
import { CALIB, calibrarPinca } from './calibracao.js';
import { PERFIS, perfil as perfilDe } from './perfis.js';
import { SALA, criarSala } from './sala.js';
import { criarMarcador } from './marcador.js';
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { setControle, miraPC, botaoPC, rolarPC } from './controlepc.js';
import { initPanels, setPanel, startClock, toast, avisoHeadset, initLab, updateLab, renderStatus, renderCaps } from './ui.js';

const $ = (s) => document.querySelector(s);
const video = $('#video');
// shortcut: no WebKit (Safari/iPhone) o delegate GPU do MediaPipe detectou só 1 de 2 mãos nos testes (CPU detectou 2);
// por isso CPU é o padrão lá. Revalidar no iPhone real pelo menu "Backend" e trocar o padrão se a GPU acertar.
const DEFAULT_DELEGATE = /AppleWebKit/.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent) ? 'CPU' : 'GPU';
// gpuPC: headset desenhado pela placa de vídeo do PC (experimental; o Glass OS desenha no celular e não depende do PC)
// clique: 'pinca' (polegar + indicador clica) ou 'apontar' (sem pinça: o indicador só aponta e destaca; confirma-se com
// Espaço/Enter, o botão Confirmar, um toque ou, se escolhido, duas etapas/permanência)
// perfil: óptica do headset (src/perfis.js): 'holokit' ou 'vr-direto' (visor de visão direta, sem reflexões)
// App no Android = celular no VR Box com o controle: lá o headset é o padrão (perfil VR Box e abre direto no headset)
const android = /Android/i.test(navigator.userAgent), appAndroid = nativo && android;
const state = { facing: 'environment', mirror: false, skeleton: true, delegate: DEFAULT_DELEGATE, maos: 2, clique: 'pinca', perfil: appAndroid ? 'vr-direto' : 'holokit', stereo: false, optical: true, ipd: 64, cam: {}, gpuPC: false, dof: '0DoF', mundo: null, controle: false };
const engine = createGestureEngine();
const overlay = createOverlay($('#overlay'));
const scene3d = createScene($('#scene'), { aoAcao: (n, a) => acaoOS(n, a) });
const os = scene3d.os;
state.miraMaos = false;
try { state.miraMaos = localStorage.getItem('glass.miraMaos') === '1'; } catch { /* sem armazenamento */ }
// HoloKit: IPD do olho. Visor direto (VR Box): distância entre as lentes, onde as imagens se juntam; começa no do perfil
// (60 mm do Cardboard) e fica salvo à parte, então um ajuste feito com a geometria antiga não vale mais.
const chaveIPD = () => (perfilDe(state.perfil).reflexoes === 0 ? 'glass.ipd.vr' : 'glass.ipd');
function carregarIPD() {
  const padrao = perfilDe(state.perfil).reflexoes === 0 ? perfilDe(state.perfil).eixos_mm : 64;
  try { state.ipd = Math.min(74, Math.max(54, Number(localStorage.getItem(chaveIPD())) || padrao)); } catch { state.ipd = padrao; }
  ajustarIPD(0, false);
}
// IPD −/+ pela barra do headset (toque) ou pelo app Sistema (mira + controle, já com o celular no visor)
function ajustarIPD(d, salvar = true) {
  state.ipd = Math.min(74, Math.max(54, state.ipd + d)); // faixa do SDK HoloKit (MIT)
  scene3d.setIPD(state.ipd / 1000);
  $('#ipd').textContent = `${state.ipd} mm`;
  os.info.ipd = state.ipd;
  if (salvar) try { localStorage.setItem(chaveIPD(), String(state.ipd)); } catch { /* sem armazenamento */ }
}
os.info.nativo = nativo;
avisoHeadset.mostrar = (msg, ms) => state.stereo && (os.aviso(msg, ms), true); // toda mensagem, no headset, em 3D
// contadores para o 🩺 Mãos (nada de imagem): apresentados/pulados = quadros da câmera; comMao; perdas = mão seguida que sumiu
const perf = { frames: 0, dets: 0, infer: 0, lat: null, fps: 0, trk: 0, since: performance.now(), travas: 0, detsTotal: 0, apresentados: 0, pulados: 0, comMao: 0, perdas: 0, inferencias: [] };
let landmarker = null;

// ---------- referência do cômodo (src/sala.js): folha com o marcador ID 100 vista pela câmera das mãos ----------
// Opcional (Mais → Cômodo). Vendo a folha, as telas fixas ficam presas ao cômodo (posição pela folha, giro pelos
// sensores); sem vê-la, só o giro (3DoF). Não é rastreamento do mundo: entre uma vista e outra a posição fica parada.
const salaCfg = { ligada: false, ladoMM: SALA.LADO_MM, focal: SALA.FOCAL, ref: null };
try {
  const g = JSON.parse(localStorage.getItem('glass.sala')) ?? {}, ok = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
  salaCfg.ligada = g.ligada === true;
  if (ok(g.ladoMM, 20, 3000)) salaCfg.ladoMM = g.ladoMM;
  if (ok(g.focal, 0.2, 3)) salaCfg.focal = g.focal;
  if (g.ref && Number.isFinite(g.ref.psi) && ['n', 'y'].includes(g.ref.eixo) && typeof g.ref.sessao === 'string') salaCfg.ref = g.ref;
} catch { /* padrão: desligada */ }
const guardarSala = () => { try { localStorage.setItem('glass.sala', JSON.stringify(salaCfg)); } catch { /* sem armazenamento */ } };
const SALA_TXT = {
  procurando: ['Cômodo …', 'Procurando a folha de referência (olhe para ela; para voltar ao lugar numa sessão nova, a ~1 m)'],
  presa: ['Cômodo ✓', 'Vendo a folha: telas fixas presas ao cômodo'],
  perdida: ['Cômodo: só giro', 'Folha fora de vista: posição parada, só o giro da cabeça (3DoF)'],
};
let salaPerdidaEm = 0, avisouPerda = false;
const sala = criarSala({
  sessao: Math.random().toString(36).slice(2), ref: salaCfg.ref,
  aoMudar(k, novo, antes) {
    if (k === 'ref') { salaCfg.ref = novo; guardarSala(); return; }
    mostrarSala();
    const avisar = (m) => toast(m, state.stereo ? 4000 : 5000);
    if (novo === 'presa') {
      os.ancorarTodas(); // janelas ainda sem lugar no cômodo ficam onde estão agora
      if (antes === 'procurando') avisar('Folha de referência encontrada: as telas fixas ficam presas ao cômodo.');
      else if (performance.now() - salaPerdidaEm > 3000) avisar('Cômodo reencontrado: telas de volta ao lugar.');
    } else if (novo === 'perdida') {
      salaPerdidaEm = performance.now();
      if (!avisouPerda) { avisouPerda = true; avisar('Folha fora de vista: as telas só acompanham o giro até vê-la de novo.'); }
    } else if (novo === 'procurando') avisar('Procurando a folha de referência: olhe para ela.');
  },
});
os.sala = sala;
const marcador = criarMarcador();
function mostrarSala() {
  const e = sala.estado, [txt, dica] = SALA_TXT[e] ?? ['', ''], c = $('#c-sala');
  c.hidden = e === 'desligada';
  c.textContent = txt; c.title = dica;
  c.classList.toggle('ok', e === 'presa');
  $('#sala-headset').textContent = e === 'desligada' ? '' : ` · ${txt}`;
  os.info.sala = { estado: e, dist: sala.distancia };
  os.sujo();
}
let ultimaSala = 0;
// um quadro da câmera para a referência (no máximo ~8 por segundo; fonte: o vídeo das mãos ou um canvas nos testes)
function observarSala(t, fonte = video, forcar = false) {
  if (sala.estado === 'desligada' || (!forcar && t - ultimaSala < 120)) return null;
  ultimaSala = t;
  let r = null;
  try { r = marcador.analisar(fonte, { focal: salaCfg.focal, ladoM: salaCfg.ladoMM / 1000 }); } catch (e) { console.warn('referência:', e); }
  sala.observar({ t, med: r?.med ?? null, rot: r?.rot ?? null, qS: qSensorCru, giro: giro.length() });
  return r;
}

// ---------- pipeline: um resultado de mãos (MediaPipe ou outra fonte) → toda a aplicação ----------
let ultimoQuadro = 0, intervaloQuadros = 33, destinoMao = 'dom';
// vigia = true: quadro vazio gerado pelo vigia abaixo (não conta como quadro da câmera)
function processHands(res, t, vigia = false) {
  if (!vigia) {
    const agora = performance.now();
    if (ultimoQuadro) intervaloQuadros += 0.1 * (Math.min(agora - ultimoQuadro, 2000) - intervaloQuadros);
    ultimoQuadro = agora;
  }
  const map = coverMap(video.videoWidth || innerWidth, video.videoHeight || innerHeight, innerWidth, innerHeight, state.mirror);
  const antes = engine.slots.map((s) => s.visible);
  const todos = engine.update(res, t, map);
  engine.slots.forEach((s, i) => { if (antes[i] && !s.visible) perf.perdas++; });
  // menu de apps pela palma (headset): não começa durante arraste, zoom, mover janela ou mouse do PC.
  // A pinça da mão da palma é só dela: não chega ao Glass, ao PC nem à transmissão.
  const pal = gestoPalma.passo({
    t, slots: engine.slots, eventos: todos,
    bloqueio: !(state.stereo && state.palma) || os.ocupado || controlando() || engine.slots.some((s) => s.pressed && s.id !== gestoPalma.mao),
  });
  if (pal.acionar) os.alternarMenu();
  const events = pal.consumidos.size ? todos.filter((e) => !pal.consumidos.has(e.id)) : todos;
  const sp = pal.estado !== 'oculto' && engine.slots.find((s) => s.id === pal.mao);
  if (sp) { // botão no centro da palma (pulso e bases dos dedos)
    const c = [0, 5, 9, 13, 17].map((i) => map(sp.landmarks[i].x, sp.landmarks[i].y));
    const dir = scene3d.raioTela(c.reduce((a, p) => a + p.x, 0) / 5, c.reduce((a, p) => a + p.y, 0) / 5).direction;
    os.setPalma({ dir, progresso: pal.progresso, pronto: pal.estado === 'pronto' });
  } else os.setPalma(null);
  if (!vigia && engine.slots.some((s) => s.visible)) perf.comMao++;
  mostrarMaos();
  // a mão passou a mandar em outra coisa: o que ela segurava no DOM é cancelado (nada fica preso a ela)
  const destino = state.stereo ? (state.miraMaos && state.clique === 'pinca' ? 'dedos' : 'olhar') : controlando() ? 'pc' : 'dom';
  if (destino !== destinoMao) {
    if (destinoMao === 'dom') cancelarCapturas();
    if (destinoMao === 'olhar' && maoOlhar !== null) { os.olhar('cancel'); maoOlhar = null; }
    destinoMao = destino;
  }
  const apontar = state.clique === 'apontar';
  // no headset a pinça age no que a mira (olhar) aponta; sem pinça, a pinça não clica
  if (destino === 'dedos') os.apontarMaos(engine.slots, events, scene3d.raioTela);
  else if (state.stereo) { if (!apontar) olharPorPinca(events); }
  else if (!controlando()) { // controlando o PC, a mão não clica na interface do celular (nem por permanência)
    if (!apontar) dispatchHandEvents(events);
    updateHover(engine.slots);
    for (const s of engine.slots) { // destaque nas janelas do Glass OS sob a mão, antes da pinça
      if (!s.visible) os.soltarPonteiro(s.id); // mão sumiu: cancela o que ela estava movendo
      else if (!s.pressed && document.elementFromPoint(s.x, s.y)?.id === 'scene') os.ponteiro(s.id, scene3d.raioTela(s.x, s.y), 'move');
      else if (!os.capturado(s.id)) os.semHover(s.id);
    }
    apontarDedo(t);
  }
  // tela única: o dedo que aparece passa a ser o ponteiro (destaca; Espaço/Confirmar agem nele); a mira da cabeça sai
  const dedo = destino === 'dom' || destino === 'dedos' ? engine.slots.find((s) => s.visible) : null;
  Object.assign(os.info.mira, { maoAtiva: !!dedo, mao: dedo?.id ?? null });
  const pts = engine.slots.map((s) => (s.visible ? s.landmarks.map((l) => ({ ...map(l.x, l.y), z: l.z })) : null));
  overlay.draw(engine.slots, pts, state.skeleton, engine.cfg, apontar || anelMao.progresso ? anelMao : null);
  scene3d.setHands(pts);
  updateLab(engine);
  for (const e of events) if (e.type !== 'move') emit('gesture', e);
  emit('hands', {
    t, slots: engine.slots, screen: pts,
    view: { vw: video.videoWidth || innerWidth, vh: video.videoHeight || innerHeight, W: innerWidth, H: innerHeight, mirror: state.mirror },
  });
}

// ---------- o indicador como ponteiro (tela única) ----------
// Por padrão só destaca. Acionar: Espaço/Enter, botão Confirmar, toque, pinça (se ligada) ou, por escolha explícita,
// duas etapas (controles 3D do Glass; ver os.js) ou permanência (acessibilidade: indicador parado até o anel completar,
// botões da tela e 3D). Os marcados data-sensivel (ou sensíveis nos apps) nunca acionam sozinhos.
const permMao = criarPermanencia();
const gestoPalma = criarGestoPalma();
state.palma = true; // menu de apps pela palma (headset); desligável no Mais
try { state.palma = localStorage.getItem('glass.palma') !== '0'; } catch { /* padrão: ligado */ }
const idsDom = new WeakMap();
let seqDom = 0, anelMao = { id: null, progresso: 0 };
const chaveDom = (el) => { if (!idsDom.has(el)) idsDom.set(el, `dom${++seqDom}`); return idsDom.get(el); };
function alvoDedo(s) {
  const el = document.elementFromPoint(s.x, s.y);
  if (el?.id === 'scene') return { cena: true };
  const b = el?.closest('button');
  return b && !b.disabled && b.id !== 'confirmar' ? { botao: b } : {};
}
function apontarDedo(t) {
  const s = engine.slots.find((x) => x.visible), pm = os.info.mira;
  permMao.ms = pm.ms;
  if (!s) { permMao.passo({ t, chave: null, dir: [0, 0, -1], bloqueio: 'sem-mao' }); anelMao = { id: null, progresso: 0 }; return; }
  const m = os.movendo;
  if (pm.confirmacao !== 'permanencia') { // só destaca; o anel mostra as duas etapas (no Confirmar) ou o fixar ao mover
    anelMao = { id: s.id, progresso: m?.id === s.id ? m.progresso : pm.mao === s.id ? pm.progresso : 0 };
    return;
  }
  const d = scene3d.raioTela(s.x, s.y).direction, sob = alvoDedo(s);
  let alvo = { chave: null }, acionar = null;
  if (sob.cena) { alvo = os.alvoPonteiro(s.id); acionar = () => os.acionarAlvo(os.alvoPonteiro(s.id)); }
  else if (sob.botao) {
    const b = sob.botao, cancelar = b.id === 'mover-cancelar';
    alvo = { chave: chaveDom(b), elegivel: cancelar || (!m && !b.closest('[data-sensivel]')) };
    acionar = () => b.click();
  }
  const r = permMao.passo({ t, chave: alvo.chave, elegivel: alvo.elegivel, dir: [d.x, d.y, d.z] });
  if (r.disparar && acionar) acionar();
  anelMao = { id: s.id, progresso: m?.id === s.id ? m.progresso : r.progresso }; // movendo: o anel é o "fixar"
}

// ---------- confirmar sem pinça: Espaço/Enter (teclado ou controle Bluetooth) e o botão grande da tela ----------
// Uma ação por aperto (tecla segurada não repete). Age no que o ponteiro ativo destaca: o dedo, senão a mira.
function confirmarAgora() {
  const s = engine.slots.find((x) => x.visible);
  if (os.info.mira.maoAtiva && s) {
    const sob = alvoDedo(s);
    if (sob.botao) {
      if (os.movendo && sob.botao.id !== 'mover-cancelar') return os.confirmar(s.id); // movendo: fixa
      sob.botao.click(); return true;
    }
    return os.confirmar(s.id);
  }
  return os.confirmar();
}
addEventListener('keydown', (e) => {
  if (e.repeat || !['Space', 'Enter', 'NumpadEnter'].includes(e.code) || e.target.closest?.('input, textarea, [contenteditable]')) return;
  if (!os.info.mira.maoAtiva && !os.mira.visible && !os.movendo) return; // sem ponteiro: deixa a tecla para a página
  e.preventDefault();
  if (confirmarAgora() === false) toast('Nada destacado para confirmar.', 1500); // null: recusado, e o motivo já apareceu
});
$('#confirmar').addEventListener('click', () => { if (confirmarAgora() === false) toast('Aponte para um botão e toque em Confirmar.', 2500); });
setInterval(() => { // o botão Confirmar aparece na tela única para quem usa sem pinça (mira da cabeça ou pinça desligada)
  const semPinca = state.clique === 'apontar' || os.mira.visible || !!os.movendo;
  const ver = !state.stereo && !controlando() && semPinca && (os.mira.visible || os.info.mira.maoAtiva || !!os.movendo);
  if ($('#confirmar').hidden === ver) $('#confirmar').hidden = !ver;
}, 200);
function setClique(modo) {
  if (state.stereo && state.miraMaos) os.limparMaos();
  state.clique = modo;
  cancelarCapturas();
  try { localStorage.setItem('glass.clique', modo); } catch { /* sem armazenamento */ }
  syncMenu();
}
try { if (localStorage.getItem('glass.clique') === 'apontar') state.clique = 'apontar'; } catch { /* padrão: pinça */ }

// ---------- pinça: calibração simples e pessoal (o padrão global não muda sem medir falsos cliques) ----------
try { Object.assign(engine.cfg, JSON.parse(localStorage.getItem('glass.pinca')) ?? {}); } catch { /* padrão */ }
async function calibrarPincaFluxo({ abertaS = CALIB.ABERTA_S, pincaS = CALIB.PINCA_S } = {}) {
  if (state.stereo) return toast('Para calibrar, saia do headset: a calibração usa a tela do celular.', 6000);
  const coletar = async (msg, seg) => {
    const v = [], ouvir = ({ detail: d }) => { const s = d.slots.find((x) => x.visible); if (s) v.push(s.ratio); };
    toast(msg, seg * 1000 + 500);
    await new Promise((ok) => setTimeout(ok, 600)); // tempo de mudar a mão
    bus.addEventListener('hands', ouvir);
    await new Promise((ok) => setTimeout(ok, seg * 1000));
    bus.removeEventListener('hands', ouvir);
    return v;
  };
  const abertos = await coletar(`Calibrar pinça (1/2): mão ABERTA na frente da câmera, mexendo normalmente (${abertaS} s).`, abertaS);
  const fechados = await coletar(`Calibrar pinça (2/2): faça a pinça CONFORTÁVEL e segure (${pincaS} s).`, pincaS);
  const r = calibrarPinca(abertos, fechados, { pressFrames: engine.cfg.pressFrames });
  if (r.ok) {
    Object.assign(engine.cfg, { pressRatio: r.pressRatio, releaseGap: r.releaseGap });
    try { localStorage.setItem('glass.pinca', JSON.stringify({ pressRatio: r.pressRatio, releaseGap: r.releaseGap })); } catch { /* sem armazenamento */ }
    $('#sens').textContent = r.pressRatio.toFixed(2);
    toast(`Pinça calibrada: fecha abaixo de ${r.pressRatio.toFixed(2)} e solta acima de ${(r.pressRatio + r.releaseGap).toFixed(2)} · 0 falsos cliques com a mão aberta.`, 7000);
  } else toast(`Calibração não aplicada: ${r.motivo}.`, 7000);
  syncMenu();
  return r;
}

// Vigia: se a câmera congela no meio de uma pinça (Central de Controle, troca de app, calor), sem quadros o motor
// nunca cancelaria e o botão do mouse do PC ficaria preso. Sem quadros por 300 ms (ou 4× o intervalo normal, em
// aparelhos lentos), quadros vazios levam ao cancelamento.
// Se o próprio vigia atrasou, quem travou foi a página (GPU ocupada, coleta de lixo), não a câmera: o quadro que estava
// na fila chega logo depois; só conta como câmera parada na próxima volta (100 ms), se ele não vier.
let ultimaVolta = performance.now();
setInterval(() => {
  const agora = performance.now(), paginaTravou = agora - ultimaVolta > 250;
  ultimaVolta = agora;
  if (paginaTravou) perf.travas++;
  if (paginaTravou || agora - ultimoQuadro < Math.max(300, 4 * intervaloQuadros)) return;
  for (let i = 0; i <= engine.cfg.lostFrames && engine.slots.some((s) => s.visible); i++) {
    processHands({ landmarks: [], worldLandmarks: [], handedness: [] }, performance.now(), true);
  }
}, 100);

let loopGen = 0, ultimoApresentado = 0;
function trackLoop() {
  ultimoApresentado = 0;
  const gen = ++loopGen;
  let lastT = -1;
  const step = (_now, meta) => {
    if (gen !== loopGen) return;
    // No VR Box com Android quem clica é o controle: as mãos ficam pausadas no headset (no A23 a leitura delas na GPU derrubava o
    // desenho de 60 para 8–25 qps). A câmera segue para a Realidade; a mira pelas mãos, se escolhida, as mantém.
    const maosPausadas = android && state.stereo && state.perfil === 'vr-direto' && !state.miraMaos; // no iPhone o clique é a pinça
    if (landmarker && video.readyState >= 2 && !maosPausadas) {
      const t0 = performance.now();
      let res;
      try { res = landmarker.detectForVideo(video, t0); } catch (err) { return detectFailed(err); }
      const t1 = performance.now();
      perf.dets++; perf.detsTotal++; // dets zera a cada 0,5 s (Hz do status); detsTotal só cresce (🩺 Mãos)
      perf.inferencias.push(t1 - t0);
      if (perf.inferencias.length > 600) perf.inferencias.splice(0, 300);
      // quadros que a câmera entregou enquanto a inferência anterior rodava (requestVideoFrameCallback conta)
      if (meta?.presentedFrames) {
        if (ultimoApresentado) { const n = meta.presentedFrames - ultimoApresentado; perf.apresentados += n; perf.pulados += Math.max(0, n - 1); }
        ultimoApresentado = meta.presentedFrames;
      }
      perf.infer = perf.infer ? perf.infer * 0.9 + (t1 - t0) * 0.1 : t1 - t0;
      if (meta?.captureTime) perf.lat = perf.lat ? perf.lat * 0.9 + (t1 - meta.captureTime) * 0.1 : t1 - meta.captureTime;
      processHands(res, t1);
    }
    if (video.readyState >= 2) observarSala(performance.now());
    next();
  };
  // requestVideoFrameCallback: processa cada quadro novo da câmera uma única vez, assim que chega
  const next = () => (video.requestVideoFrameCallback
    ? video.requestVideoFrameCallback(step)
    : requestAnimationFrame(() => (video.currentTime !== lastT ? ((lastT = video.currentTime), step()) : next())));
  next();
}

async function detectFailed(err) {
  console.error(err);
  if (state.delegate === 'CPU') return toast(`Falha no rastreamento: ${err.message}`, 8000);
  toast('GPU falhou no rastreamento; mudando para CPU…');
  await loadModel('CPU');
  trackLoop();
}

async function loadModel(delegate, maos = state.maos) {
  const old = landmarker;
  landmarker = null;
  old?.close();
  try {
    landmarker = await createLandmarker(delegate, maos);
    Object.assign(state, { delegate, maos });
  } catch (err) {
    if (delegate !== 'GPU') throw err;
    console.warn('GPU indisponível, usando CPU', err);
    return loadModel('CPU', maos);
  } finally { syncMenu(); }
}

// retorno da detecção: chip no topo (tela) e pontinhos sob a mira (headset): mão vista e pinça
let maosMostradas = '';
function mostrarMaos() {
  if (!video.srcObject) return;
  const s = engine.slots, n = s.filter((x) => x.visible).length, pinca = s.some((x) => x.pressed);
  const chave = `${n}${pinca}`;
  if (chave === maosMostradas) return;
  maosMostradas = chave;
  const c = $('#c-maos');
  c.hidden = false;
  c.textContent = pinca ? 'Pinça' : n ? (n > 1 ? '2 mãos' : '1 mão') : 'Sem mão';
  c.classList.toggle('ok', n > 0); c.classList.toggle('pinca', pinca);
  os.info.maos = s.map((x) => ({ visivel: x.visible, pinca: x.pressed }));
  os.marcar();
}

async function setCamera(facing) {
  const s = await startCamera(video, facing);
  Object.assign(state, { facing, mirror: s.mirror, cam: s });
  video.classList.toggle('mirror', s.mirror);
  syncMenu();
  trackLoop();
  if (state.cast) setCast(true, video.srcObject, castInfo); // nova câmera → nova transmissão
}
const castInfo = () => ({ delegate: state.delegate, cam: camLabel() });

// ---------- menu e ações ----------
function fullscreen() {
  const d = document, el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) return (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req && (d.fullscreenEnabled || d.webkitFullscreenEnabled)) return req.call(el);
  toast(navigator.standalone
    ? 'Já está em tela cheia (aberto pela Tela de Início).'
    : 'O Safari do iPhone não permite tela cheia em páginas: toque em Compartilhar → "Adicionar à Tela de Início" e abra pelo ícone.', 7000);
}

let aperto = null; // R1/A do controle apertado no headset: { t, pc, consumido } (botaoControle)
// Retorno sonoro do controle (dentro do visor não se vê o celular): agudo = feito, grave = nada para clicar, descendo = voltar
let audio = null;
function bip(tipo) {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const [f1, f2, dur] = { ok: [880, 1320, 0.07], nada: [220, 180, 0.12], voltar: [660, 440, 0.09] }[tipo];
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.frequency.setValueAtTime(f1, t); o.frequency.linearRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + dur);
  } catch { /* sem áudio: segue sem som */ }
}
// Barra do headset (IPD, Centralizar, Sair): só responde a toque, então dentro do VR Box ela só atrapalha a borda de cima
// da imagem. Apaga 5 s depois de entrar no headset; qualquer toque na tela acende de novo (continua clicável).
let barraT = 0;
function acenderBarra() {
  document.body.classList.add('barra-acesa');
  clearTimeout(barraT);
  barraT = setTimeout(() => document.body.classList.remove('barra-acesa'), 5000);
}
addEventListener('pointerdown', (e) => { if (state.stereo && e.pointerType === 'touch') acenderBarra(); }, true);
function setStereo(on) {
  if (state.miraMaos) os.limparMaos();
  ambasDesde = 0;
  state.stereo = on;
  document.body.classList.toggle('stereo', on);
  document.body.classList.toggle('optical', state.optical);
  scene3d.setStereo(on);
  ligarSensores();
  referencia = null; // a frente passa a ser para onde você olha ao trocar de modo
  enviarNativo({ tipo: 'paisagem', on }); // no app: trava na horizontal durante o headset
  if (on) acenderBarra();
  else cancelarPendentes(); // saiu do headset: o R1, o 2º R2 e a pinça na mira não chegam mais
  atualizarRealidade();
  aplicarPC();
  $('#menu').hidden = true;
  vigiarVoltar(on);
  // a calibração mede a partir da borda física da tela: só vale em tela cheia (app aberto pela Tela de Início)
  const cheia = navigator.standalone || matchMedia('(display-mode: fullscreen)').matches || document.fullscreenElement;
  if (on) toast(cheia
    ? state.perfil === 'vr-direto'
      ? 'Headset: linha branca no meio do visor. Apps: olhe para baixo. Duas imagens? IPD no app Sistema.'
      : 'Modo headset: celular na horizontal, encaixe e alinhe a linha branca com o entalhe da aba.'
    : 'Modo headset precisa de tela cheia: abra o Glass pelo ícone da Tela de Início (Compartilhar → Adicionar à Tela de Início).', 7000);
}

// ---------- PC: pareamento único (QR da página /pc.html abre o app com ?p=<código>; fica guardado) ----------
const guardado = {
  get: () => { try { return localStorage.getItem('glass.pc'); } catch { return null; } },
  set: (v) => { try { if (v) localStorage.setItem('glass.pc', v); else localStorage.removeItem('glass.pc'); } catch { /* aba privada */ } },
};
let codigoPC = new URLSearchParams(location.search).get('p') ?? guardado.get();
if (new URLSearchParams(location.search).get('p')) { guardado.set(codigoPC); history.replaceState(null, '', location.pathname); }
const pc = { ok: false, tela: false, render: false }; // o que o PC oferece agora (consultado a cada 2 s)
// o QR do PC é a permissão: daqui em diante só o celular decide controlar o mouse e trazer janelas
const controlando = () => !!(state.controle && pc.ok && codigoPC);
const URL_PC = nativo ? 'pelo app 🖥 PC do início' : 'em https://localhost:8443/pc.html';
const MSG_CODIGO = `O código do PC mudou. Escaneie de novo o QR ${URL_PC}.`;
// no app, sem PC pareado, os botões do PC já abrem o leitor de QR (antes só mandavam procurar o app 🖥 PC)
const escanearSemPC = () => !codigoPC && nativo && (enviarNativo({ tipo: 'escanear' }), true);

function esquecerPC(msg) {
  codigoPC = null;
  guardado.set(null);
  Object.assign(pc, { ok: false, tela: false, render: false });
  aplicarPC();
  if (msg) toast(msg, 8000);
}

async function pingPC() {
  const c = codigoPC;
  if (c) {
    const r = await fetch(`/pc/ping?p=${encodeURIComponent(c)}`, { cache: 'no-store' }).catch(() => null);
    if (c !== codigoPC) { /* QR novo durante a consulta: a resposta é do código velho */ }
    else if (r?.status === 403) esquecerPC(MSG_CODIGO);
    else if (r?.ok) Object.assign(pc, await r.json(), { ok: true });
    else pc.ok = false;
  }
  aplicarPC();
  setTimeout(pingPC, 2000);
}

// Janelas do PC (tela inteira ou janelas soltas do Windows) são janelas 'pcfonte' do Glass OS. Uma conexão só:
// a cada consulta o celular diz quais quer; o PC manda um vídeo por janela e, pelo canal, {mids: {mid: fonte}}.
const fontesPC = () => os.janelas.filter((j) => j.appId === 'pcfonte').map((j) => j.fonte);
const janelaTela = () => os.janelas.find((j) => j.appId === 'pcfonte' && j.fonte === 'tela');
const tracksPC = new Map(), videosPC = new Map();
let midsPC = {}, telaConectada = null;
const recebedorPC = criarRecebedor('/tela/', {
  fontes: fontesPC,
  aoTrack: (e) => { tracksPC.set(e.transceiver.mid, e.track); ligarVideosPC(); },
  aoCanal: (c) => {
    c.onmessage = (m) => { try { midsPC = JSON.parse(m.data).mids ?? {}; } catch { midsPC = {}; } ligarVideosPC(); };
    c.onclose = pcCaiu;
  },
  aoCair: pcCaiu,
});
// PC caiu (fechou, reiniciou, Wi-Fi): as janelas voltam a "Aguardando o PC…" e voltam sozinhas com a próxima oferta
function pcCaiu() {
  for (const j of os.janelas) if (j.appId === 'pcfonte' && j.video) os.setVideo(j, null);
  midsPC = {}; tracksPC.clear();
  aplicarPC();
}
function ligarVideosPC() {
  for (const [mid, fonte] of Object.entries(midsPC)) {
    const t = tracksPC.get(mid), j = os.janelas.find((x) => x.appId === 'pcfonte' && x.fonte === fonte);
    if (!t || !j || t.readyState === 'ended') continue;
    let v = videosPC.get(fonte);
    if (!v) {
      v = Object.assign(document.createElement('video'), { muted: true, autoplay: true, className: 'video-pc' });
      v.setAttribute('playsinline', '');
      document.body.append(v);
      videosPC.set(fonte, v);
    }
    if (v.srcObject?.getVideoTracks()[0] === t) continue;
    v.srcObject = new MediaStream([t]);
    v.play().catch(() => {});
    // a janela só troca o "Aguardando o PC…" pelo vídeo quando chega o primeiro quadro (nada de painel preto)
    v.onloadeddata = () => {
      const jj = os.janelas.find((x) => x.appId === 'pcfonte' && x.fonte === fonte);
      if (jj) os.setVideo(jj, v);
      aplicarPC();
    };
  }
  for (const [fonte, v] of videosPC) if (!fontesPC().includes(fonte)) { v.srcObject = null; v.remove(); videosPC.delete(fonte); }
}

// Liga/desliga o que o celular e o PC permitem juntos e diz ao usuário o próximo passo.
function aplicarPC() {
  setControle(controlando(), codigoPC, () => esquecerPC(MSG_CODIGO));
  // só reconecta/recria quando o desejado muda (este código roda a cada 2 s)
  const alvoTela = (fontesPC().length && codigoPC) || null;
  if (alvoTela !== telaConectada) { telaConectada = alvoTela; recebedorPC(alvoTela, null, () => esquecerPC(MSG_CODIGO)); }
  ligarVideosPC();
  const alvoRemoto = (state.stereo && state.gpuPC && pc.render && codigoPC) || null;
  if (alvoRemoto !== remotoConectado) {
    remotoConectado = alvoRemoto;
    if (!alvoRemoto) canalRemoto = null;
    setRemoto(alvoRemoto, remotoVideo, () => esquecerPC(MSG_CODIGO));
  }
  document.body.classList.toggle('controlling', controlando());
  $('#c-pc').textContent = codigoPC ? (pc.ok ? 'PC ✓' : 'PC …') : 'PC';
  $('#c-pc').classList.toggle('ok', !!codigoPC && pc.ok);
  $('#start-pc').textContent = codigoPC ? (pc.ok ? '✓ Conectado ao PC' : 'Procurando o PC…') : '';
  os.info.pc = { ...os.info.pc, pareado: !!codigoPC, ok: pc.ok, mouse: controlando() };

  const conectar = nativo ? 'Para usar com o PC: abra o app 🖥 PC no início e escaneie o QR do Glass no computador.'
    : 'Para usar com o PC: no computador abra https://localhost:8443/pc.html e escaneie o QR com a câmera do iPhone.';
  const linhas = [];
  let cls = '';
  const semVideo = os.janelas.filter((j) => j.appId === 'pcfonte' && !j.video);
  if (state.controle || semVideo.length) {
    if (!codigoPC) { linhas.push(conectar); cls = 'acao'; }
    else if (!pc.ok) { linhas.push('Procurando o PC… o Glass está aberto no computador?'); cls = 'acao'; }
    else {
      if (state.controle) { linhas.push('🖱 Controlando o PC · indicador move · pinça clica · outra mão: clique direito / rolar'); cls = 'ativo'; }
      if (semVideo.length) linhas.push(`🖥 Pedindo ao PC: ${semVideo.map((j) => j.nome).join(', ')}…`);
    }
  }
  $('#status-line').textContent = linhas.join('\n');
  $('#status-line').className = cls;
  $('#status-line').hidden = !linhas.length;
  syncMenu();
}

// ---------- headset desenhado na placa de vídeo do PC (Glass para Windows) ----------
// O celular manda pose + estado; o PC devolve o quadro estéreo pronto. Sem quadros novos, o celular desenha sozinho.
const remotoVideo = $('#remoto');
let canalRemoto = null, remotoConectado = null, ultimoQuadroRemoto = -Infinity, remotoVivo = false; // 0 daria "vivo" nos primeiros 500 ms
const setRemoto = criarRecebedor('/render/', { aoCanal: (c) => { canalRemoto = c; }, avisos: false, baixaLatencia: true });
const marcarQuadro = () => { ultimoQuadroRemoto = performance.now(); remotoVideo.requestVideoFrameCallback(marcarQuadro); };
if ('requestVideoFrameCallback' in remotoVideo) remotoVideo.requestVideoFrameCallback(marcarQuadro);

// histórico das poses enviadas, pelo número (0–255) que o PC carimba no quadro desenhado com cada uma
let seq = 0, ultimoSeqLido = null;
const poses = new Map(), qAgora = new Quaternion(), qDelta = new Quaternion();
const leitor = Object.assign(document.createElement('canvas'), { width: 8, height: 1 }).getContext('2d', { willReadFrequently: true });
function seqDoQuadro() {
  // px do vídeo por px CSS (o PC desenha na resolução da tela do celular)
  const kx = remotoVideo.videoWidth / innerWidth, ky = remotoVideo.videoHeight / innerHeight;
  leitor.drawImage(remotoVideo, SEQ.x * kx, (SEQ.y + SEQ.lado / 2) * ky, 8 * SEQ.lado * kx, 1, 0, 0, 8, 1);
  const px = leitor.getImageData(0, 0, 8, 1).data;
  let n = 0;
  for (let i = 0; i < 8; i++) if (px[i * 4] > 127) n |= 1 << i;
  return n;
}
window.glassRemoto = { seqLido: null, grausCorrigidos: 0 }; // inspeção/testes

function headsetPeloPC() {
  remotoVivo = state.stereo && performance.now() - ultimoQuadroRemoto < 500;
  remotoVideo.classList.toggle('vivo', remotoVivo);
  if (remotoVivo) {
    // quadro com o número ilegível (ruído do H.264): usa a pose do último número lido (no máximo ~1 quadro mais velha)
    const n = seqDoQuadro();
    if (poses.has(n)) ultimoSeqLido = n;
    const pose = poses.get(n) ?? poses.get(ultimoSeqLido);
    window.glassRemoto.seqLido = poses.has(n) ? n : null;
    // delta = rotação entre a pose com que o PC desenhou e a pose de agora (sem pose conhecida: sem correção)
    qDelta.copy(pose ?? qAgora).invert().multiply(qAgora);
    window.glassRemoto.grausCorrigidos = MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(qDelta.w))));
    scene3d.renderRemoto(remotoVideo, qDelta);
  }
  const modo = remotoVivo ? '⚡ placa de vídeo do PC' : 'desenho no celular';
  if ($('#modo-render').textContent !== modo) $('#modo-render').textContent = modo;
  if (state.stereo && canalRemoto?.readyState === 'open') {
    const e = scene3d.getEstado();
    seq = (seq + 1) & 255;
    poses.set(seq, new Quaternion().fromArray(e.cabeca));
    const jt = janelaTela(); // pose de quem desenha no celular (fixa, acompanhando ou presa ao cômodo)
    canalRemoto.send(JSON.stringify({ ...e, seq, tela: { v: !!jt, pose: jt ? os.pose(jt) : null } }));
  }
}

// orientação da cabeça pelos sensores do celular: no headset as telas ficam paradas quando a cabeça gira (3DoF)
const Z = new Vector3(0, 0, 1), Y = new Vector3(0, 1, 0), DE_PE = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const qSensor = new Quaternion(), qTmp = new Quaternion(), eTmp = new Euler();
const GIRO_MAX = MathUtils.degToRad(720); // rad/s: perto do máximo de um giro de cabeça; acima disso é falha do sensor
const PREVER_S = 0.03; // fóruns/Meta: prever ~30–40 ms corrige a maior parte do atraso; mais que isso vira ruído
const qAnterior = new Quaternion(), giro = new Vector3(), vTmp = new Vector3();
const qSensorCru = new Quaternion(); // sem a previsão: a pose da câmera quando o quadro foi visto (referência do cômodo)
let tAnterior = 0;
// ângulo da tela; há motores que informam angle 90 com tipo retrato (no retrato é 0 ou 180). Sem a API: window.orientation
function anguloTela() {
  const o = screen.orientation;
  if (!o) return window.orientation ?? 0;
  if (o.type?.startsWith('portrait') && o.angle % 180 !== 0) return o.type === 'portrait-secondary' ? 180 : 0;
  return o.angle;
}
let referencia = null; // "frente": o rumo em que a cabeça estava ao entrar no modo (ou ao recentralizar)
function orientacao(e) {
  if (e.alpha == null) return;
  os.info.mira.sensorT = performance.now(); // sem leitura, a mira para (e as confirmações automáticas também)
  if (state.dof !== '3DoF') { state.dof = os.info.dof = '3DoF'; mostrarDof(); } // só orientação: 3DoF, sem posição
  const r = MathUtils.degToRad;
  qSensor.setFromEuler(eTmp.set(r(e.beta), r(e.alpha), -r(e.gamma), 'YXZ')).multiply(DE_PE)
    .multiply(qTmp.setFromAxisAngle(Z, -r(anguloTela())));
  qSensorCru.copy(qSensor);
  if (!referencia) novaFrente(); // só o rumo: horizonte continua nivelado
  // velocidade angular (no referencial da cabeça) pela diferença entre leituras, suavizada
  const t = performance.now() / 1000, dt = t - tAnterior;
  if (tAnterior && dt > 0.005 && dt < 0.1) {
    qTmp.copy(qAnterior).invert().multiply(qSensor);
    if (qTmp.w < 0) qTmp.set(-qTmp.x, -qTmp.y, -qTmp.z, -qTmp.w);
    const ang = 2 * Math.acos(Math.min(1, qTmp.w)), s = Math.sqrt(1 - qTmp.w * qTmp.w);
    vTmp.set(qTmp.x, qTmp.y, qTmp.z).multiplyScalar(s > 1e-6 ? ang / s / dt : 0).clampLength(0, GIRO_MAX);
    giro.lerp(vTmp, 0.5);
  } else giro.set(0, 0, 0); // leituras velhas ou repetidas: não há velocidade confiável para prever
  qAnterior.copy(qSensor); tAnterior = t;
  const ang = giro.length() * PREVER_S;
  if (ang > 1e-5) qSensor.multiply(qTmp.setFromAxisAngle(vTmp.copy(giro).normalize(), ang));
  qAgora.copy(referencia).multiply(qSensor);
  scene3d.setHead(qAgora);
}
// No headset o menu não está à mão e o rumo dos sensores desvia com o tempo:
// pinça com as duas mãos por ~1 s recentraliza ("frente" = para onde a cabeça aponta agora).
let ambasDesde = 0;
bus.addEventListener('hands', ({ detail: d }) => {
  const ambas = state.stereo && destinoMao !== 'dedos' && gestoPalma.consumindo == null && d.slots.every((s) => s.visible && s.pressed);
  if (!ambas) { ambasDesde = 0; return; }
  if (!ambasDesde) ambasDesde = d.t;
  else if (d.t - ambasDesde > 800) { centralizar(); ambasDesde = Infinity; } // uma vez por gesto
});
// a direção de agora (sensores) vira a frente da cena; a referência do cômodo sabe deste giro (yawRef)
function novaFrente() {
  const th = -eTmp.setFromQuaternion(qSensorCru, 'YXZ').y;
  referencia = new Quaternion().setFromAxisAngle(Y, th);
  sala.yawRef = th;
}
// centralizar (como no Quest): a direção de agora vira a frente e o layout inteiro vem para ela, com o dock embaixo.
// Com sensores, a frente nova vale já (as âncoras no cômodo são recalculadas com ela); sem leitura ainda, na próxima.
function centralizar() {
  if (os.info.mira.sensorT) novaFrente(); else referencia = null;
  os.trazerFrente(0);
}
// "Voltar" no headset (botão B do controle do VR Box no Chrome, ou o do Android; Esc no PC) chama voltar() em vez de sair do Glass.
// CloseWatcher e não histórico: o Chrome só deixa o histórico segurar um Voltar por toque na tela, e um vigia por vez
// pode ser recriado sem toque. Sem CloseWatcher (iPhone) não há botão Voltar para segurar.
let vigiaVoltar = null;
function vigiarVoltar(on) {
  vigiaVoltar?.destroy();
  vigiaVoltar = null;
  if (!on || !window.CloseWatcher) return;
  vigiaVoltar = new CloseWatcher();
  vigiaVoltar.onclose = () => { vigiaVoltar = null; voltar(); vigiarVoltar(state.stereo); };
}

// No headset: a primeira mão em pinça clica/segura no que a mira aponta; a segunda cancela (é o gesto de centralizar)
let maoOlhar = null;
function olharPorPinca(events) {
  for (const e of events) {
    if (e.type === 'down') {
      if (maoOlhar === null) { maoOlhar = e.id; os.olhar('down'); } else if (maoOlhar !== -1) { os.olhar('cancel'); maoOlhar = -1; }
    } else if (e.type !== 'move') {
      if (e.id === maoOlhar) os.olhar(e.type);
      if (!engine.slots.some((x) => x.pressed && x.id !== e.id && x.id !== gestoPalma.consumindo)) maoOlhar = null;
    }
  }
}

// Sensores ligados desde o início: com o celular na mão o mundo e as janelas também ficam parados (3DoF)
let sensoresLigados = false;
function ligarSensores() {
  if (sensoresLigados) return;
  sensoresLigados = true;
  // iOS exige a permissão pedida dentro do toque do usuário (por isso é chamada no início do clique, antes de await)
  let pedido;
  try { pedido = DeviceOrientationEvent.requestPermission?.(); } catch { /* fora de um toque */ }
  Promise.resolve(pedido).catch(() => { /* recusado: visão fixa (0DoF) */ })
    .finally(() => addEventListener('deviceorientation', orientacao));
}
function mostrarDof() {
  const t = state.dof === '3DoF' ? '3DoF' : '0DoF';
  $('#c-dof').textContent = t;
  $('#c-dof').title = t === '3DoF' ? 'Só rotação da cabeça (sem posição)' : 'Sem sensores de orientação: visão fixa';
  $('#dof-headset').textContent = t;
}

// ---------- mundos (panoramas 360°) ----------
// "Realidade" no visor fechado (VR Box): a câmera traseira dentro dos olhos (no HoloKit o mundo real aparece pelo vidro).
// Escolher a Realidade liga a câmera se ela estiver desligada.
async function atualizarRealidade() {
  const quer = state.stereo && perfilDe(state.perfil).reflexoes === 0 && !state.mundo;
  if (quer && (!video.srcObject || state.facing !== 'environment')) {
    try { await setCamera('environment'); } catch { toast('Sem câmera, a Realidade fica escura. Permita a câmera para o Glass.', 6000); }
  }
  const agora = state.stereo && perfilDe(state.perfil).reflexoes === 0 && !state.mundo; // pode ter mudado na espera
  scene3d.setRealidade(agora && video.srcObject ? video : null);
}
let ultimoMundo = null; // para o item Realidade do dock voltar ao mundo de antes
async function setMundo(id) {
  state.mundo = os.info.mundo = MUNDOS.some((m) => m.id === id) ? id : null;
  if (state.mundo) ultimoMundo = state.mundo;
  os.salvarAgora();
  atualizarRealidade();
  document.body.classList.toggle('mundo', !!state.mundo); // com mundo a câmera some (realidade virtual)
  try { await scene3d.setMundo(state.mundo && await urlArquivo(`/mundos/${state.mundo}.jpg`, 'image/jpeg')); } catch (e) { toast(`Não deu para abrir o mundo: ${e.message}`, 6000); }
}

// ---------- pedidos dos apps do Glass OS ----------
async function listarPC() {
  if (!codigoPC) return;
  const r = await fetch(`/pc/janelas?p=${encodeURIComponent(codigoPC)}`, { cache: 'no-store' }).catch(() => null);
  os.info.pc = { ...os.info.pc, janelas: r?.ok ? await r.json() : null };
}
let editando = null;
let dicasDockCobre = 0; // dock aberto sobre uma janela: as duas primeiras vezes explicam o R2
function acaoOS(nome, arg) {
  ({
    mundo: () => setMundo(arg),
    realidade: () => { // dock: câmera ⇄ último mundo
      const id = state.mundo ? null : ultimoMundo ?? MUNDOS[0].id;
      setMundo(id);
      toast(id ? `Mundo: ${MUNDOS.find((m) => m.id === id).nome}` : 'Realidade: a câmera de trás', 2000);
    },
    listarPC,
    escanearPC: () => enviarNativo({ tipo: 'escanear' }),
    mouse: () => actions.controle(),
    arrastarPC: () => {
      state.arrastarPC = !state.arrastarPC;
      if (!state.arrastarPC) soltarPC();
      os.info.pc = { ...os.info.pc, arrastar: state.arrastarPC };
      toast(state.arrastarPC ? 'Arrastar ligado: R1 aperta no Windows, a mira arrasta, R1 de novo solta' : 'Arrastar desligado: R1 volta a só clicar', 3500);
    },
    abrirFonte: () => { os.abrir('pcfonte', { fonte: arg.id, nome: arg.nome }); aplicarPC(); },
    editarNota: () => {
      if (state.stereo) return toast('Para digitar, saia do modo headset e use o teclado do celular.', 6000);
      editando = arg;
      $('#editor-texto').value = arg.texto;
      $('#editor').hidden = false;
      $('#editor-texto').focus();
    },
    centralizar,
    // o dock abriu na frente de uma janela baixa demais para ele (limite de −40°): diz como liberar a janela, 2 vezes
    dockCobre: () => { if (dicasDockCobre++ < 2) toast('Dock na frente da janela · R2 fecha o dock', 3000); },
    trazerFrente: () => os.trazerFrente(),
    layoutInicial: () => os.layoutInicial(),
    headset: () => setStereo(!state.stereo),
    cinema: () => { scene3d.escurecerMundo(arg); document.body.classList.toggle('cinema', arg); },
    diagnostico: () => { const r = { rodar: () => diag.rodar(), maos: () => diag.rodarMaos(), cancelar: diag.cancelar, padrao: () => diag.padrao(), regua: () => diag.regua(arg.valor) }[arg.acao]?.(); os.sujo(); return r; },
    // Mira: 'alternar' (Sistema) liga/desliga a mira da cabeça na tela única; o item Mira do dock do headset pausa/retoma
    // as confirmações automáticas (duas etapas ou permanência)
    mira: () => setMira(arg === 'alternar' ? { ligada: !miraCfg().ligada, pausada: false } : { pausada: !miraCfg().pausada }),
    miraTempo: () => setMira({ ms: ajustarMs(miraCfg().ms, arg) }),
    confirmacao: () => actions.confirmacao(),
    distorcao: () => ajustarDistorcao(arg * 0.02), // teste de alinhamento do visor direto (🩺)
    mover: () => { // mover (ou mudar o tamanho) sem pinça: aviso com Cancelar na tela (no headset, o Cancelar fica acima do dock)
      const acao = arg.tamanho ? 'mudar o tamanho' : 'mover a janela';
      if (arg.recusado) return toast(`Sem sensor de movimento: não dá para ${acao} pela mira agora.`, 3000); // nem começa
      $('#mover').hidden = !arg.ativo || state.stereo;
      $('#mover span').textContent = arg.tamanho ? 'Mudando o tamanho: afaste ou aproxime do centro da janela' : 'Movendo a janela: pare para fixar';
      // headset: o lembrete fica até fixar ou cancelar, mesmo com outros avisos no meio (os.avisoFixo)
      if (arg.ativo && state.stereo) os.avisoFixo(`${arg.tamanho ? 'Mudando o tamanho: olhe para fora ou para o centro' : 'Movendo: a janela segue a mira'} · R1 fixa · R2 cancela`);
      if (!arg.ativo) os.avisoFixo(null);
      if (!arg.ativo) toast(arg.confirmado ? (arg.tamanho ? 'Tamanho fixado.' : 'Janela fixada aqui.') : `${arg.motivo === 'sem-sensor' ? 'Sensor de movimento perdido: ' : ''}${arg.tamanho ? 'Tamanho' : 'Movimento'} cancelado: a janela voltou.`, arg.motivo ? 3000 : 2000);
    },
    ipd: () => ajustarIPD(arg),
    janelas: () => aplicarPC(),
    fechou: () => { if (state.stereo) toast(`${arg.nome} fechada · R2 reabre`, 3000); }, // o Voltar do headset desfaz
    seguir: () => { // Fixa ↔ Acompanhar (por janela)
      const msg = arg.ligado ? `${arg.nome}: acompanhando · fica ao lado da vista; arraste a barra para mudar o lugar`
        : `${arg.nome}: fixa · voltou para onde estava`;
      toast(msg, 4000);
    },
  })[nome]?.();
}
$('#editor').addEventListener('click', (e) => {
  const b = e.target.closest('[data-editor]');
  if (!b) return;
  if (b.dataset.editor === 'salvar') editando?.salvar($('#editor-texto').value);
  $('#editor').hidden = true;
  editando = null;
});
// controle do VR Box no app Android (glass-os/plugins/controle-vr.js): R1/A aperta e solta no headset, R2/B volta; C/D são
// o volume do próprio Android
const PRAZO_VOLTAR = 700; // ms entre os dois R2 que centralizam; o aviso fica na tela esse mesmo tempo
// no cinema o dock some e o tamanho é fixo: como voltar (com a lupa do PC ligada, o 1º R2 sai dela; ver voltar())
const r2Cinema = () => (os.comLupa ? 'R2 sai da lupa, outro R2 volta às janelas e ao dock' : 'R2 volta às janelas e ao dock');
// -Infinity = sem 1º toque (com 0, um R2 nos primeiros 700 ms do app virava duplo falso)
let ultimoVoltar = -Infinity, segurandoPC = false; // arrastar no Windows por dois toques: o botão do mouse do PC está apertado
let r1NoVazio = 0; // R1 sem nada na mira: as duas primeiras vezes explicam
function soltarPC() { if (segurandoPC) { botaoPC('u'); segurandoPC = false; os.avisoFixo(null); toast('Solto no Windows.', 1200); } }
// O soltar não chega mais (app minimizado ou fora do headset): solta o mouse do PC uma vez só e descarta o 1º R2 e o
// R1/pinça segurando a mira, sem clicar (cancel, não up). sempre: solta mesmo sem R1 (a pinça do Mouse por gestos)
function cancelarPendentes(sempre = false) {
  if (segurandoPC) soltarPC(); else if (sempre || aperto?.pc) botaoPC('u');
  ultimoVoltar = -Infinity; aperto = null; maoOlhar = null;
  os.olhar('cancel');
  os.limparMaos(); cancelarCapturas(); // pinça dos dedos nas janelas e no DOM: mesma causa, o soltar se perdeu
}
function botaoControle(b) {
  if (b !== 'voltar') ultimoVoltar = -Infinity; // R1 ou direcional entre dois R2 desarma o 1º: centralizar só com R2 seguidos
  if (b === 'voltar') { // sem nada para desfazer, centralizar pede dois toques: um a mais não reorganiza tudo sem querer
    const agora = performance.now(), duplo = agora - ultimoVoltar < PRAZO_VOLTAR, algo = algoParaVoltar();
    ultimoVoltar = algo || duplo ? -Infinity : agora; // o toque que desfez algo não conta como o 1º do duplo
    if (!algo && !duplo) { bip('nada'); return toast('R2 de novo para centralizar as janelas', PRAZO_VOLTAR); }
    bip('voltar');
    return voltar();
  }
  if (b.startsWith('rolar')) { // direcional: rola a janela do PC sob a mira; numa janela local o app decide (lista do PC: página)
    const n = Number(b.slice(5)), j = state.stereo && !os.movendo && os.olharSobre?.j;
    if (pontoPC()) rolarPC(n);
    else if (j) { const r = os.rolar(j, n); if (r != null) bip(r ? 'ok' : 'nada'); }
    return;
  }
  if (b.startsWith('zoom')) { // direcional para os lados: lupa na janela do PC sob a mira; nas outras (ou movendo), o tamanho
    // movendo, pontoPC() é null: a janela movida ganha da lupa; o tamanhoPasso usa ela mesmo com a mira em outra
    if (state.stereo && !pontoPC() && (os.movendo || os.olharSobre?.j)) {
      const ok = os.tamanhoPasso(os.olharSobre?.j, Number(b.slice(4)));
      if (!ok && os.cinema) toast(`Na tela grande o tamanho é fixo · ${r2Cinema()}`, 1500);
      return bip(ok ? 'ok' : 'nada');
    }
    const z = pontoPC() && os.lupa(os.olharSobre.j, Number(b.slice(4)));
    if (z) toast(z > 1 ? `Lupa ${String(z).replace('.', ',')}× · olhe a borda para andar · R2 sai` : 'Lupa desligada', 1500);
    return;
  }
  if (b === 'aperta' && state.stereo) {
    if (segurandoPC) { const q = pontoPC(); if (q) miraPC(...q); soltarPC(); bip('ok'); return; } // 2º toque: solta onde a mira está
    const p = pontoPC();
    if (p && state.arrastarPC) { // 1º toque: aperta e segura; a mira arrasta até o próximo toque
      miraPC(...p); botaoPC('d'); segurandoPC = true; bip('ok');
      return os.avisoFixo('Arrastando no Windows · R1 solta'); // fica até soltar, mesmo com outros avisos no meio
    }
    if (p) { miraPC(...p); botaoPC('d'); aperto = { pc: true }; bip('ok'); return; } // janela do PC: aperta o mouse do PC ali
    aperto = { t: performance.now(), consumido: !!os.movendo };
    if (aperto.consumido) bip('ok'); // fixa a janela que estava movendo
    os.olhar('down'); // movendo uma janela: ela fica aqui; senão aperta o que a mira aponta (segurando, arrasta)
  } else if (b === 'solta' && aperto) {
    const a = aperto;
    aperto = null;
    if (a.pc) return botaoPC('u'); // sempre solta: o botão do mouse do PC nunca fica preso
    if (a.consumido) return;
    if (performance.now() - a.t >= 250) { bip('ok'); return os.olhar('up'); } // segurou: arrastou e larga aqui
    // toque curto (o controle do VR Box aperta e solta em ~3 ms, sem segurar): clique como Espaço/Enter, em que a
    // barra da janela começa a mover junto com a mira e o próximo toque a larga
    os.olhar('cancel');
    const c = os.confirmar('olhar');
    if (c) return bip('ok');
    bip('nada');
    if (c === null) return; // recusado (mover sem sensor): o aviso já diz por quê
    if (!os.olharSobre && os.cinema) return toast(`Tela grande: ${r2Cinema()}`, 2500); // o dock não abre no cinema
    // no vão entre dois ícones do dock: já está no lugar certo, só não acertou um ícone
    if (!os.olharSobre && os.miraNaBandeja) return toast('Entre dois apps do dock: mire um ícone e aperte R1', 2000);
    // perdido no visor (nada mesmo na mira): diz onde estão as coisas, só nas primeiras vezes
    if (!os.olharSobre && r1NoVazio++ < 2) toast('Nada na mira · apps: olhe para baixo · R2 duas vezes centraliza as janelas', 3500);
  }
}
// ponto (0–1) sob a mira da cabeça numa janela do PC (Tela inteira ou janela solta), no headset, com o PC
// conectado: [x, y, fonte]; null fora delas
function pontoPC() {
  const h = state.stereo && pc.ok && codigoPC && !os.movendo && os.olharSobre; // movendo/mudando o tamanho: o R1 fixa, não clica no Windows
  if (!(h && h.parte === 'conteudo' && h.j.appId === 'pcfonte' && h.j.video)) return null;
  const c = os.conteudoUV(h); // com a lupa, o ponto do Windows sob a mira é outro
  return [c.x, 1 - c.y, h.j.fonte];
}
let ultimoPontoPC = null;
function seguirMiraPC() { // a cada quadro: o mouse do PC vai aonde se olha (só quando muda)
  const p = pontoPC(), u = ultimoPontoPC;
  if (!p) ultimoPontoPC = null;
  // compara com o último ENVIADO: um giro lento da cabeça (abaixo do limiar por quadro) também acaba movendo o mouse
  else if (!u || u[2] !== p[2] || Math.hypot(p[0] - u[0], p[1] - u[1]) > 0.002) { miraPC(...p); ultimoPontoPC = p; }
}
// Voltar (R2/B do controle, Voltar do Android no headset, Esc no PC): desfaz o que está por cima; sem nada, centraliza.
// Não fecha janelas: um toque sem querer não perde nada.
const algoParaVoltar = () => !!(segurandoPC || os.movendo || os.menuAberto || os.dockCobre || os.cinema || os.comLupa || !$('#menu').hidden || $('#dock').classList.contains('apps-abertos') || os.podeVoltarApp || os.podeReabrir);
function voltar() {
  if (segurandoPC) soltarPC(); // o Windows não tem desfazer arraste: R2 solta onde está
  else if (os.movendo) os.cancelarMover();
  else if (os.menuAberto) os.fecharMenu();
  else if (os.dockCobre) { os.fecharDock(); toast('Dock fechado · para abrir de novo, olhe acima dele e volte', 2500); } // a janela atrás fica livre
  else if (os.comLupa) os.sairLupa(); // antes do cinema: a lupa promete "R2 sai"
  else if (os.cinema) os.sairCinema();
  else if (!$('#menu').hidden || $('#dock').classList.contains('apps-abertos')) popover(null);
  else if (os.podeVoltarApp) os.voltarApp(); // Sistema → Janelas: volta à tela do Sistema
  else if (os.podeReabrir) { const j = os.reabrir(); if (j) toast(`${j.nome ?? j.app.nome}: reaberta no mesmo lugar`, 2000); }
  else centralizar();
}
// o app (glass-os/) avisa por aqui: QR do PC escaneado
window.glassNativo.evento = (m) => {
  if (m.tipo === 'controle') return botaoControle(m.botao);
  // o leitor de QR do app usa a câmera: ao voltar, religa a do motor se ela parou
  if (video.srcObject && video.srcObject.getVideoTracks()[0]?.readyState !== 'live') setCamera(state.facing).catch(() => {});
  if (m.tipo !== 'parear' || !/^[A-Z2-9]{8}$/.test(m.codigo)) return;
  try { localStorage.setItem('glass.pcbase', m.base); } catch { /* sem armazenamento */ }
  codigoPC = m.codigo;
  guardado.set(m.codigo);
  toast('Conectando ao PC…');
  aplicarPC();
  listarPC();
};

const actions = {
  controle: () => { if (escanearSemPC()) return; state.controle = !state.controle; aplicarPC(); },
  parear: () => {
    const c = $('#codigo-pc').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 8) return toast(`O código tem 8 letras/números: veja em ${URL_PC}`, 6000);
    codigoPC = c;
    guardado.set(c);
    $('#menu').hidden = true;
    toast('Conectando ao PC…');
    aplicarPC();
  },
  skeleton: () => { state.skeleton = !state.skeleton; },
  camera: () => setCamera(state.facing === 'environment' ? 'user' : 'environment'),
  delegate: () => loadModel(state.delegate === 'GPU' ? 'CPU' : 'GPU'),
  cube: () => scene3d.setVisible(!scene3d.visible),
  spin: () => scene3d.setSpin(!scene3d.spin),
  reset: () => { scene3d.reset(); centralizar(); },
  fullscreen,
  stereo: () => setStereo(!state.stereo),
  optical: () => { state.optical = !state.optical; document.body.classList.toggle('optical', state.optical); },
  cast: () => {
    if (!video.srcObject) return toast('Inicie a câmera primeiro.');
    state.cast = !state.cast;
    setCast(state.cast, video.srcObject, castInfo);
    if (state.cast) toast('Transmitindo para o PC. No computador abra: https://localhost:8443/espelho.html', 8000);
  },
  tela: () => { if (escanearSemPC()) return; const j = janelaTela(); if (j) os.fechar(j); else os.abrir('pcfonte', { fonte: 'tela', nome: 'Tela do PC' }); },
  frente: () => { os.trazerFrente(); popover(null); },
  gpuPC: () => { state.gpuPC = !state.gpuPC; aplicarPC(); },
  mira: () => setMira({ ligada: !miraCfg().ligada, pausada: false }),
  // como confirmar sem pinça: tecla/botão (padrão) → duas etapas (opcional) → permanência (acessibilidade) → …
  confirmacao: () => {
    const prox = { botao: 'duas-etapas', 'duas-etapas': 'permanencia', permanencia: 'botao' }[miraCfg().confirmacao] ?? 'botao';
    setMira({ confirmacao: prox, pausada: false });
    toast({
      botao: 'Confirmar: só com Espaço/Enter, o botão Confirmar ou um toque. A mira só destaca.',
      'duas-etapas': 'Duas etapas: foque um botão; leve a mira até o Confirmar que aparece ao lado e segure.',
      permanencia: `Permanência (acessibilidade): parar ${(miraCfg().ms / 1000).toFixed(1).replace('.', ',')} s sobre um botão aciona.`,
    }[prox], 6000);
  },
  permTempo: () => setMira({ ms: miraCfg().ms >= 1500 ? 600 : ajustarMs(miraCfg().ms, 3) }), // 0,6 → 0,9 → 1,2 → 1,5 s
  maos: () => loadModel(state.delegate, state.maos === 2 ? 1 : 2),
  perfil: () => setPerfil(state.perfil === 'holokit' ? 'vr-direto' : 'holokit'),
  clique: () => setClique(state.clique === 'pinca' ? 'apontar' : 'pinca'),
  miraMaos: () => {
    if (state.stereo) return toast('Saia do headset para trocar a mira.');
    state.miraMaos = !state.miraMaos;
    try { localStorage.setItem('glass.miraMaos', state.miraMaos ? '1' : '0'); } catch { /* sem armazenamento */ }
    syncMenu();
  },
  palma: () => {
    state.palma = !state.palma;
    try { localStorage.setItem('glass.palma', state.palma ? '1' : '0'); } catch { /* sem armazenamento */ }
    if (!state.palma) { os.setPalma(null); os.fecharMenu(); }
  },
  calibrarPinca: () => { popover(null); return calibrarPincaFluxo(); },
  // referência do cômodo (folha impressa ou numa tela): liga/desliga, calibra a distância e esquece o lugar
  sala: () => {
    salaCfg.ligada = !salaCfg.ligada;
    guardarSala();
    sala.ligar(salaCfg.ligada);
    if (salaCfg.ligada && !video.srcObject) toast('Para ver a folha o Glass precisa da câmera: toque em Começar com a câmera.', 6000);
    mostrarSala();
  },
  salaCalibrar: () => {
    if (!video.srcObject) return toast('Ligue a câmera primeiro.');
    const f = marcador.calibrar(video, { ladoM: salaCfg.ladoMM / 1000, dist: 1 });
    if (!f) return toast('Não vi a folha. Fique com a câmera a 1 m dela (meça), de frente, com boa luz.', 6000);
    salaCfg.focal = f; guardarSala();
    toast('Distância calibrada: a folha está a 1,00 m agora.', 5000);
  },
  salaEsquecer: () => {
    salaCfg.ref = null; guardarSala();
    os.esquecerComodo(); sala.esquecer();
    toast('Posições no cômodo esquecidas: na próxima vez que vir a folha, as telas ficam presas onde estiverem.', 6000);
  },
  pincaPadrao: () => {
    Object.assign(engine.cfg, { pressRatio: CFG_PADRAO.pressRatio, releaseGap: CFG_PADRAO.releaseGap });
    try { localStorage.removeItem('glass.pinca'); } catch { /* sem armazenamento */ }
    $('#sens').textContent = engine.cfg.pressRatio.toFixed(2);
    toast('Pinça de volta ao ajuste padrão.');
  },
};
const CFG_PADRAO = { pressRatio: 0.3, releaseGap: 0.15 }; // o mesmo de gestures.js (CFG)

// ---------- perfil óptico do headset (HoloKit ou visor VR direto) e ajuste da distorção, guardados no aparelho ----------
let ajusteDist = {}; // id do perfil → [k1, k2] medido pelo usuário no teste de alinhamento (substitui o do perfil)
function setPerfil(id, { salvar = true } = {}) {
  state.perfil = PERFIS[id] ? id : 'holokit';
  scene3d.setPerfil(state.perfil, ajusteDist[state.perfil]);
  carregarIPD();
  os.info.perfil = { tipo: state.perfil, distorcao: scene3d.perfil.distorcao, nome: scene3d.perfil.nome };
  os.sujo();
  if (state.perfil === 'vr-direto') { state.optical = true; document.body.classList.add('optical'); } // VR: fundo preto, sem câmera
  document.body.classList.toggle('vr-box', state.perfil === 'vr-direto'); // barra do headset só na faixa fora das lentes
  atualizarRealidade();
  if (salvar) try { localStorage.setItem('glass.perfil', JSON.stringify({ id: state.perfil, ajusteDist })); } catch { /* sem armazenamento */ }
  if (diag.estado.padrao) diag.padrao(true); // o padrão de alinhamento acompanha o perfil
  syncMenu();
}
function ajustarDistorcao(dk1) {
  const k = [...(scene3d.perfil.distorcao ?? [0, 0])];
  k[0] = Math.round((k[0] + dk1) * 100) / 100;
  ajusteDist[state.perfil] = k;
  setPerfil(state.perfil);
}
addEventListener('keydown', (e) => { // teste de alinhamento: ↑/↓ distorção (visor direto), ←/→ IPD; teclado ou controle Bluetooth
  if (!diag.estado.padrao || e.target.closest?.('input, textarea')) return;
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown') { if (state.perfil === 'vr-direto') { e.preventDefault(); ajustarDistorcao(e.code === 'ArrowUp' ? 0.02 : -0.02); } }
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); document.querySelector(`[data-ipd="${e.code === 'ArrowRight' ? 1 : -1}"]`)?.click(); diag.padrao(true); }
});

// ---------- mira (só destaca) e confirmação, guardadas no aparelho ----------
const miraCfg = () => os.info.mira;
const CONFIRMACOES = ['botao', 'duas-etapas', 'permanencia'];
function setMira(m) {
  const p = Object.assign(miraCfg(), m);
  if (p.ligada) ligarSensores(); // a mira anda com os sensores (no iOS a permissão é pedida aqui, dentro do toque)
  try { localStorage.setItem('glass.mira', JSON.stringify({ ligada: p.ligada, ms: p.ms, confirmacao: p.confirmacao })); } catch { /* sem armazenamento */ }
  os.sujo(); os.marcar();
  syncMenu();
}
try {
  const novo = JSON.parse(localStorage.getItem('glass.mira'));
  // configuração antiga ('glass.permanencia', de quando a mira acionava sozinha): vira só destaque. Permanência agora
  // só por escolha explícita
  const velho = !novo && JSON.parse(localStorage.getItem('glass.permanencia'));
  const c = novo ?? (velho ? { ligada: !!velho.ligada, ms: velho.ms } : {});
  Object.assign(miraCfg(), {
    ...(typeof c.ligada === 'boolean' && { ligada: c.ligada }),
    ...(Number.isFinite(c.ms) && { ms: ajustarMs(c.ms, 0) }),
    confirmacao: CONFIRMACOES.includes(c.confirmacao) ? c.confirmacao : 'botao',
  });
} catch { /* padrão: mira desligada na tela única, confirmar com tecla/botão */ }

function syncMenu() {
  const btns = (act) => document.querySelectorAll(`[data-act="${act}"]`);
  const press = (act, v) => btns(act).forEach((b) => b.setAttribute('aria-pressed', v));
  const label = (act, t) => btns(act).forEach((b) => { b.textContent = t; });
  press('skeleton', state.skeleton);
  press('cube', scene3d.visible);
  press('spin', scene3d.spin);
  press('cast', !!state.cast);
  press('tela', !!janelaTela());
  press('gpuPC', state.gpuPC);
  press('controle', !!state.controle);
  press('stereo', !!state.stereo);
  press('mira', miraCfg().ligada);
  label('confirmacao', { botao: 'Confirmar: tecla ou botão', 'duas-etapas': 'Confirmar: duas etapas', permanencia: 'Confirmar: permanência' }[miraCfg().confirmacao]);
  label('permTempo', `Tempo da permanência: ${(miraCfg().ms / 1000).toFixed(1).replace('.', ',')} s`);
  label('maos', `Mãos rastreadas: ${state.maos}`);
  label('perfil', `Óptica: ${perfilDe(state.perfil).nome}`);
  label('clique', state.clique === 'pinca' ? 'Pinça: clica' : 'Pinça: desligada (só aponta)');
  press('clique', state.clique === 'apontar');
  label('miraMaos', state.miraMaos ? 'Mira no headset: indicadores' : 'Mira no headset: cabeça');
  press('miraMaos', state.miraMaos);
  label('palma', `Menu na palma: ${state.palma ? 'ligado' : 'desligado'}`);
  label('sala', `Referência do cômodo: ${salaCfg.ligada ? 'ligada' : 'desligada'}`);
  press('sala', salaCfg.ligada);
  press('palma', state.palma);
  label('camera', `Câmera: ${state.facing === 'environment' ? 'traseira' : 'frontal'}`);
  label('delegate', `Backend: ${state.delegate}`);
  label('optical', `Fundo: ${state.optical ? 'preto (óptico)' : 'câmera'}`);
}

for (const b of document.querySelectorAll('[data-act]')) {
  b.addEventListener('click', async () => {
    try { await actions[b.dataset.act](); } catch (err) { toast(err.message, 6000); }
    syncMenu();
  });
}
$('#c-pc').addEventListener('click', () => { if (!escanearSemPC()) os.abrir('pc'); });
for (const b of document.querySelectorAll('[data-panel]')) {
  b.addEventListener('click', () => setPanel(b.dataset.panel, $(`#${b.dataset.panel}`).hidden));
}
for (const b of document.querySelectorAll('[data-ipd]')) b.addEventListener('click', () => ajustarIPD(Number(b.dataset.ipd)));
// dock único (fora do headset): os mesmos apps do dock 3D, os modos e o Mais. Um painel sob demanda por vez.
function popover(qual) { // 'menu' | 'apps' | null
  $('#menu').hidden = qual !== 'menu';
  $('#dock').classList.toggle('apps-abertos', qual === 'apps');
  $('#menu-btn').setAttribute('aria-expanded', qual === 'menu');
  $('#apps-btn').setAttribute('aria-expanded', qual === 'apps');
}
for (const el of document.querySelectorAll('[data-icone]')) el.innerHTML = iconeSVG(el.dataset.icone);
for (const [id, a] of Object.entries(APPS)) {
  const b = Object.assign(document.createElement('button'), { innerHTML: `<i>${iconeSVG(a.icone)}</i><span>${a.nome}</span>` });
  b.dataset.app = id;
  const [c1, c2] = CORES[id] ?? [];
  if (c1) b.style.cssText = `--c1:${c1};--c2:${c2}`;
  b.addEventListener('click', () => { os.abrir(id); popover(null); }); // abre onde você olha (ou traz para a frente)
  $('#dock-apps').append(b);
}
$('#menu-btn').addEventListener('click', () => popover($('#menu').hidden ? 'menu' : null));
$('#apps-btn').addEventListener('click', () => popover($('#dock').classList.contains('apps-abertos') ? null : 'apps'));

// ---------- métricas ----------
// Ajuda no lugar (headset): parar a mira ~1,2 s sobre algo mostra o que o R1 faz ali (dicaR1 em os.js). Até 3 vezes por
// tipo de alvo; no dock, por item (cada um faz uma coisa)
const dica = { alvo: null, desde: 0, dada: false, vezes: {} };
function dicaDaMira(agora) {
  const h = state.stereo && !os.movendo && !segurandoPC ? os.olharSobre : null;
  const tipo = tipoDica(h);
  const k = tipo && `${h.j?.id}|${tipo}`;
  if (k !== dica.alvo) Object.assign(dica, { alvo: k, desde: agora, dada: false });
  if (!k || dica.dada || agora - dica.desde < 1200 || (dica.vezes[tipo] ?? 0) >= 3) return;
  const txt = dicaR1(h, { arrastarPC: state.arrastarPC, mundo: !!state.mundo, pausada: miraCfg().pausada, cinema: os.cinema,
    aberto: (id) => os.janelas.some((j) => j.appId === id) });
  dica.dada = true;
  if (!txt) return;
  dica.vezes[tipo] = (dica.vezes[tipo] ?? 0) + 1;
  toast(txt, 2500);
}
function renderLoop(t) {
  diag.quadro(t); // autodiagnóstico: mede o tempo entre os quadros reais da cena
  if (diag.estado.rodando) scene3d.forcarDesenho(); // a medição de fluidez desenha a cena inteira a cada quadro
  headsetPeloPC();
  if (!remotoVivo) scene3d.render(); // com o quadro do PC chegando, poupa a GPU e a bateria do celular
  seguirMiraPC();
  dicaDaMira(t);
  perf.frames++;
  requestAnimationFrame(renderLoop);
}

// faixas da tela única cobertas pela barra de cima e pelo dock: Acompanhar não põe a barra de uma janela embaixo delas
function margensTela() {
  const cima = $('#topbar').getBoundingClientRect(), dock = $('#dock').getBoundingClientRect();
  scene3d.setMargens({ cima: cima.height ? cima.bottom : 0, baixo: dock.height ? innerHeight - dock.top : 0 });
}
addEventListener('resize', margensTela);
setInterval(margensTela, 1000);
margensTela();

const camLabel = () => `${{ environment: 'traseira', user: 'frontal' }[state.cam.facingMode] ?? 'webcam'}${state.mirror ? ' (espelhada)' : ''}`;
setInterval(() => {
  const now = performance.now(), dt = (now - perf.since) / 1000;
  perf.fps = perf.frames / dt; perf.trk = perf.dets / dt;
  perf.frames = perf.dets = 0; perf.since = now;
  Object.assign(os.info, { fps: perf.fps, trk: perf.trk, dof: state.dof });
  const vis = engine.slots.filter((s) => s.visible);
  const conf = vis.length ? vis.reduce((a, s) => a + s.score, 0) / vis.length : null;
  renderStatus([
    ['Câmera', camLabel()],
    ['Resolução', `${video.videoWidth}×${video.videoHeight} @ ${Math.round(state.cam.frameRate || 0) || '?'} fps`],
    ['Backend da IA', state.delegate],
    ['Render', `${perf.fps.toFixed(0)} fps`],
    ['Rastreamento', `${perf.trk.toFixed(0)} Hz`],
    ['Inferência', `${perf.infer.toFixed(1)} ms`],
    ['Captura → resultado', perf.lat ? `${perf.lat.toFixed(0)} ms` : 'n/d neste navegador'],
    ['Mãos', `${vis.length}`],
    ['Confiança', vis.map((s) => `${s.label} ${Math.round(s.score * 100)}%`).join(' · ') || '--'],
    ['Tremor do cursor', vis.map((s) => `${s.jitter.toFixed(1)} px`).join(' · ') || '--'],
  ]);
  emit('status', {
    fps: perf.fps, trk: perf.trk, infer: perf.infer, lat: perf.lat, conf, hands: vis.length,
    delegate: state.delegate, cam: camLabel(), res: `${video.videoWidth}×${video.videoHeight}`, jitter: vis.map((s) => s.jitter),
  });
}, 500);

// ---------- inicialização ----------
try { const g = JSON.parse(localStorage.getItem('glass.perfil')); ajusteDist = g?.ajusteDist ?? {}; if (g?.id) state.perfil = g.id; } catch { /* padrão: HoloKit */ }
const status = (t) => { $('#start-status').textContent = t; };
initPanels();
initLab(engine);
startClock();
renderCaps();
syncMenu();
['p-clock', 'p-lab', 'p-status', 'p-caps'].forEach((id) => setPanel(id, false)); // tela limpa; janelas em ⚙ Mais
requestAnimationFrame(renderLoop);

// autodiagnóstico local (app 🩺): o estado aparece no app pelo os.info
const diag = createDiagnostico({
  perf, engine, state, video, os, nativo, otica: () => scene3d.perfil,
  maos: { // 🩺 Mãos: troca de backend e nº de mãos para comparar no aparelho (sem imagens)
    atual: () => ({ delegate: state.delegate, maos: state.maos }),
    configurar: async ({ delegate, maos }) => { if (delegate !== state.delegate || maos !== state.maos || !landmarker) await loadModel(delegate, maos); },
    contadores: () => ({ dets: perf.detsTotal, apresentados: perf.apresentados, pulados: perf.pulados, comMao: perf.comMao, perdas: perf.perdas, travas: perf.travas }),
    inferencias: () => perf.inferencias.splice(0),
  },
});
setPerfil(state.perfil, { salvar: false }); // óptica guardada (HoloKit por padrão)
os.info.diag = diag.estado;

pingPC();
// layout salvo neste aparelho (janelas, posições e mundo); na primeira vez, o início padrão
const salvo = os.restaurar();
if (salvo?.mundo) setMundo(salvo.mundo);
mostrarDof();
sala.ligar(salaCfg.ligada); // com a referência ligada, procura a folha assim que a câmera começar
mostrarSala();
$('#sala-lado').value = salaCfg.ladoMM;
$('#sala-lado').addEventListener('change', (e) => {
  const v = Number(e.target.value);
  if (!(v >= 20 && v <= 3000)) { e.target.value = salaCfg.ladoMM; return toast('Lado entre 20 e 3000 mm (régua no quadrado preto).'); }
  salaCfg.ladoMM = v; guardarSala();
});

if (!isSecureContext) {
  status('A câmera exige HTTPS. Abra pelo endereço https:// mostrado no terminal.');
} else if (!navigator.mediaDevices?.getUserMedia) {
  status('Este navegador não oferece acesso à câmera (getUserMedia).');
} else {
  loadModel(DEFAULT_DELEGATE).then(() => status('Pronto.'), (e) => status(`Erro ao carregar o modelo: ${e.message}`));
}

// Usando só gestos ninguém toca na tela: sem isto o iPhone bloqueia sozinho.
const keepAwake = () => navigator.wakeLock?.request('screen').catch(() => {});

$('#start-btn').addEventListener('click', async () => {
  ligarSensores(); // ainda dentro do toque: o iOS só pergunta assim
  try {
    await setCamera(state.facing);
    $('#start').hidden = true;
    keepAwake();
  } catch (e) {
    status(e.name === 'NotAllowedError'
      ? 'Permissão da câmera negada. No iPhone: Ajustes → Safari → Câmera → Permitir, e recarregue.'
      : e.name === 'NotFoundError' ? 'Nenhuma câmera encontrada.' : `Erro na câmera: ${e.message}`);
  }
});

$('#mover-cancelar').addEventListener('click', () => os.cancelarMover());
// Começar sem pinça: o indicador aponta (destaca) na tela; a mira da cabeça no headset; confirma com o botão ou a tecla
$('#start-apontar').addEventListener('click', () => {
  setClique('apontar');
  setMira({ ligada: true, pausada: false });
  $('#start-btn').click();
  toast('Sem pinça: aponte com o indicador e confirme no botão Confirmar (ou Espaço/Enter). Olhar e apontar não acionam nada.', 7000);
});
// Sem câmera (recusada, ausente ou por escolha): o Glass funciona com toque e com a mira por permanência
$('#start-sem-camera').addEventListener('click', () => {
  setMira({ ligada: true, pausada: false }); // pede os sensores ainda dentro do toque; a mira só destaca
  $('#start').hidden = true;
  keepAwake();
  toast('Sem câmera: a mira (centro da vista) destaca; confirme com o botão Confirmar, Espaço/Enter ou um toque. Olhar não aciona nada.', 7000);
});

// iOS pausa a câmera ao sair do app; retoma ao voltar.
document.addEventListener('visibilitychange', () => {
  // app minimizado: solta o botão do mouse do PC (arraste por dois toques, clique ou pinça), senão fica apertado no Windows
  if (document.hidden) return cancelarPendentes(true);
  if (!video.srcObject) return;
  video.play().catch(() => {});
  keepAwake(); // o wake lock é liberado quando a página fica oculta
});

// App no Android: abre direto no headset, sem a tela inicial (lá câmera e sensores não pedem toque; a câmera liga sozinha
// se a Realidade pedir). "Sair do headset" volta à tela única até reabrir o app.
if (appAndroid) {
  $('#start').hidden = true;
  ligarSensores();
  keepAwake();
  setStereo(true);
}

// Ponto de integração (JARVIS, app nativo, testes): window.glass.processHands aceita qualquer fonte de mãos.
window.glass = { bus, engine, state, scene3d, os, diag, processHands, perf, actions, ligarSensores, calibrarPinca: calibrarPincaFluxo, setClique, setMira, setPerfil, sala, salaCfg, observarSala, get landmarker() { return landmarker; } };

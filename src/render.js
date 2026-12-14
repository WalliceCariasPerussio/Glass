// Renderizador do PC (janela oculta do Glass para Windows, render.html): a placa de vídeo desenha a cena do
// headset na resolução nativa do celular, com a pose e o estado que o celular manda, e transmite o quadro pronto.
// O celular continua sendo a fonte da verdade (gestos, cubo, cabeça); se este PC sumir, ele volta a desenhar sozinho.
import { createScene } from './scene.js';
import { iceDone } from './cast.js';
import { nomeGPU } from './gpu.js';

const canvas = document.querySelector('#c');
const desktop = document.querySelector('#desktop');
const cena = createScene(canvas, { remoto: true });
let pc = null, conectado = false, captura = null;
window.glassRender = { ultimoEstado: null, quadros: 0 }; // inspeção/testes

async function monitor(ligar) {
  if (ligar === !!captura || captura === 'pedindo') return;
  if (!ligar) {
    captura.getTracks().forEach((t) => t.stop());
    captura = null;
    return cena.setScreen(null);
  }
  captura = 'pedindo';
  try {
    // no Glass para Windows a tela principal vem direto (sem janela de escolha); textura sem compressão
    captura = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false });
    desktop.srcObject = captura;
    await desktop.play();
    cena.setScreen(desktop);
  } catch (e) { console.warn('captura da tela:', e); captura = null; }
}

function aplicar(e) {
  window.glassRender.ultimoEstado = e;
  cena.setEstado(e);
  monitor(!!e.tela?.v);
}

async function publicar() {
  pc?.close();
  const me = (pc = new RTCPeerConnection());
  const tentar = (ms) => setTimeout(() => { if (pc === me) publicar().catch(() => tentar(3000)); }, ms);
  me.onconnectionstatechange = () => {
    if (pc !== me) return;
    conectado = me.connectionState === 'connected';
    if (['failed', 'closed'].includes(me.connectionState)) tentar(1000);
  };
  const stream = canvas.captureStream(60);
  const [track] = stream.getVideoTracks();
  track.contentHint = 'detail'; // nitidez (texto da tela do PC) acima de fluidez
  const sender = me.addTrack(track, stream);
  // H.264 primeiro: no Windows o Chromium codifica H.264 no hardware da placa (NVENC) e o iPhone decodifica no
  // dele; VP8 (padrão) seria codificado na CPU e não passa de ~15 quadros/s nesta resolução.
  const codecs = RTCRtpSender.getCapabilities('video')?.codecs ?? [];
  me.getTransceivers()[0].setCodecPreferences?.([...codecs.filter((c) => c.mimeType === 'video/H264'), ...codecs.filter((c) => c.mimeType !== 'video/H264')]);
  const canal = me.createDataChannel('estado', { ordered: false, maxRetransmits: 0 });
  canal.onmessage = (m) => aplicar(JSON.parse(m.data));
  canal.onclose = () => { conectado = false; monitor(false); tentar(500); }; // celular saiu: oferta nova
  await me.setLocalDescription(await me.createOffer());
  await iceDone(me);
  const id = Math.random().toString(36).slice(2);
  const r = await fetch('/render/offer', { method: 'POST', body: JSON.stringify({ id, sdp: me.localDescription.sdp }) });
  if (!r.ok) throw new Error(`sinalização HTTP ${r.status}`);
  while (pc === me) {
    const a = await fetch(`/render/answer?id=${id}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => null);
    if (a) {
      await me.setRemoteDescription({ type: 'answer', sdp: a.sdp });
      const p = sender.getParameters();
      p.degradationPreference = 'maintain-resolution';
      // rede local aguenta: quadro estéreo de ~2556×1179 precisa de banda para texto nítido
      if (p.encodings?.[0]) Object.assign(p.encodings[0], { maxBitrate: 25_000_000, maxFramerate: 60 });
      return sender.setParameters(p).catch((e) => console.warn('setParameters:', e));
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
}

// janela oculta: setInterval não é pausado (backgroundThrottling: false); só desenha com celular conectado
setInterval(() => {
  if (!conectado || !window.glassRender.ultimoEstado) return;
  cena.render();
  cena.marcarSeq(window.glassRender.ultimoEstado.seq ?? 0); // o celular sabe com que pose este quadro foi feito
  window.glassRender.quadros++;
}, 1000 / 60);
publicar().catch((e) => console.error('renderizador:', e));

// nome da placa de vídeo que está desenhando (aparece na página do PC)
fetch('/render/info', { method: 'POST', body: JSON.stringify({ gpu: nomeGPU() || 'desconhecida' }) }).catch(() => {});

// diagnóstico (aparece no terminal do Glass para Windows): codec, codificador (hardware ou software) e quadros/s
setInterval(async () => {
  if (!conectado) return;
  const rep = await pc.getStats();
  const codecs = {};
  rep.forEach((x) => { if (x.type === 'codec') codecs[x.id] = x.mimeType; });
  rep.forEach((x) => {
    if (x.type !== 'outbound-rtp' || x.kind !== 'video') return;
    window.glassRender.stats = { codec: codecs[x.codecId], codificador: x.encoderImplementation, qps: x.framesPerSecond, limite: x.qualityLimitationReason, tamanho: `${x.frameWidth}x${x.frameHeight}` };
    console.info(`[render] ${JSON.stringify(window.glassRender.stats)}`);
  });
}, 5000);

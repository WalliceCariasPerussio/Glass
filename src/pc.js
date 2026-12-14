// Página do PC: só o QR. Escaneado uma vez, o celular decide tudo sozinho: o mouse liga quando ele manda
// gestos e a tela inteira ou janelas soltas são compartilhadas quando ele pede. Só funciona aberta no próprio PC (as rotas /pc recusam outros aparelhos).
import { renderSVG } from 'uqr';
import { iceDone } from './cast.js';

const $ = (s) => document.querySelector(s);
let urls = [], qrDe = '', pc = null;

// ---------- conectar o celular ----------
function mostrarQR() {
  const u = urls[$('#ip').selectedIndex] ?? urls[0] ?? '';
  if (u === qrDe) return;
  qrDe = u;
  $('#qr').innerHTML = u ? renderSVG(u) : '';
  $('#url').textContent = u;
}
$('#ip').addEventListener('change', mostrarQR);
$('#novo').addEventListener('click', () => fetch('/pc/novo-codigo', { method: 'POST' }).then(atualizar));

async function atualizar() {
  const r = await fetch('/pc/estado', { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    $('#cel').textContent = r?.status === 403 ? 'Abra esta página no próprio PC: https://localhost:8443/pc.html' : 'Servidor do Glass fora do ar: abra o Glass.';
    return;
  }
  const s = await r.json();
  if (s.urls.join() !== urls.join()) {
    urls = s.urls;
    $('#ip').replaceChildren(...urls.map((u) => new Option(new URL(u).hostname)));
    $('#ip').hidden = urls.length < 2;
  }
  $('#code').textContent = s.codigo;
  mostrarQR();
  const conectado = s.visto && Date.now() - s.visto < 6000;
  $('#cel').textContent = conectado ? '● Celular conectado: ele escolhe o que usar' : '○ Celular ainda não conectado';
  $('#cel').className = conectado ? 'ok' : 'dim';
  $('#mouse-info').textContent = s.controle ? '🖱 O celular está controlando o mouse (para parar: Desconectar o celular)' : '';
  $('#gpu').textContent = s.render
    ? `⚡ ${s.gpu ?? 'Placa de vídeo'} pronta: o modo 👓 Headset é desenhado por este PC.`
    : 'Modo 👓 Headset desenhado pelo celular (abra o Glass para Windows para usar a placa de vídeo).';
  // as janelas pedidas pelo celular ligam sozinhas e desligam quando ele para de pedir
  sincronizar(s.fontes);
  document.title = `${s.controle ? '● MOUSE · ' : ''}${capturas.size ? '● TELA · ' : ''}Glass no PC`;
}
setInterval(atualizar, 1000);
atualizar();

// ---------- janelas do PC (WebRTC; o celular recebe em main.js) ----------
// O celular diz o que quer ver ('tela' = tela inteira, ou o id de uma janela do Windows). Cada uma é capturada
// sozinha e vai como um vídeo próprio na mesma conexão; pelo canal o celular recebe {mids: {mid: fonte}}.
const conn = (t, ok) => { $('#conn').textContent = t; $('#conn').className = ok ? 'ok' : 'dim'; };
const capturas = new Map(); // fonte → MediaStream
const falhou = new Set();   // fontes que não deu para capturar (janela fechada; tela sem clique no navegador)
let querAgora = [], sincronizando = false;

function capturar(fonte) {
  if (fonte === 'tela') return navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30, width: { max: 1920 }, height: { max: 1080 } }, audio: false });
  // janela solta do Windows (só no Glass para Windows: o Electron aceita o id de desktopCapturer); funciona atrás de outras
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: fonte, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 } } });
}

async function sincronizar(fontes) {
  querAgora = fontes;
  if (sincronizando) return;
  sincronizando = true;
  try {
    for (const f of [...falhou]) if (!fontes.includes(f)) falhou.delete(f);
    let mudou = false;
    for (const [f, s] of capturas) if (!fontes.includes(f)) { s.getTracks().forEach((t) => t.stop()); capturas.delete(f); mudou = true; }
    for (const f of fontes) {
      if (capturas.has(f) || falhou.has(f)) continue;
      try {
        const s = await capturar(f);
        const [t] = s.getVideoTracks();
        t.contentHint = 'text';
        t.addEventListener('ended', () => { capturas.delete(f); falhou.add(f); if (f === 'tela') $('#share').hidden = false; sincronizar(querAgora); });
        capturas.set(f, s);
        mudou = true;
      } catch {
        falhou.add(f);
        if (f === 'tela') { $('#share').hidden = false; conn('O celular pediu esta tela: clique no botão para permitir.'); }
      }
    }
    if (!fontes.includes('tela')) $('#share').hidden = true;
    if (mudou) capturas.size ? await conectar() : parar();
  } finally { sincronizando = false; }
  if (querAgora.join() !== fontes.join()) sincronizar(querAgora);
}

async function conectar() {
  pc?.close();
  const me = (pc = new RTCPeerConnection());
  // nova oferta quando o celular sai, recarrega ou a conexão cai
  const tentar = (ms) => setTimeout(() => { if (capturas.size && pc === me) conectar().catch(() => tentar(3000)); }, ms);
  me.onconnectionstatechange = () => {
    if (pc !== me) return;
    const n = capturas.size, nomes = n === 1 ? 'esta tela' : `${n} janelas deste PC`;
    conn({ connected: `🖥 O celular está vendo ${nomes}`, failed: 'Falhou: o celular está na mesma rede Wi-Fi?' }[me.connectionState] ?? 'Conectando…', me.connectionState === 'connected');
    if (me.connectionState === 'failed') tentar(1000);
  };
  const fontes = [...capturas.keys()];
  const senders = fontes.map((f) => { const s = capturas.get(f); return me.addTrack(s.getVideoTracks()[0], s); });
  const canal = me.createDataChannel('tela');
  canal.onclose = () => tentar(1000); // fecha na hora quando o celular sai
  await me.setLocalDescription(await me.createOffer());
  const mids = Object.fromEntries(me.getTransceivers().map((t, i) => [t.mid, fontes[i]]));
  canal.onopen = () => canal.send(JSON.stringify({ mids }));
  await iceDone(me);
  const id = Math.random().toString(36).slice(2);
  const r = await fetch('/tela/offer', { method: 'POST', body: JSON.stringify({ id, sdp: me.localDescription.sdp }) });
  if (!r.ok) throw new Error(`sinalização HTTP ${r.status}`);
  conn('Conectando…');
  while (capturas.size && pc === me) {
    const a = await fetch(`/tela/answer?id=${id}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => null);
    if (a) {
      await me.setRemoteDescription({ type: 'answer', sdp: a.sdp });
      // nitidez do texto vale mais que fluidez: sob pouca banda cai o fps, não a resolução
      for (const sender of senders) {
        const p = sender.getParameters();
        p.degradationPreference = 'maintain-resolution';
        if (p.encodings?.[0]) p.encodings[0].maxBitrate = 8_000_000; // padrão do Chrome (~2,5 Mbps) borra texto ao rolar
        await sender.setParameters(p).catch((e) => console.warn('setParameters:', e));
      }
      return;
    }
    await new Promise((res) => setTimeout(res, 1000));
  }
}

function parar() {
  pc?.close(); pc = null;
  fetch('/tela/offer', { method: 'DELETE' }).catch(() => {});
  conn('');
}

// num navegador comum a tela inteira pode exigir um clique (no Glass para Windows vem direto)
$('#share').addEventListener('click', () => { falhou.delete('tela'); sincronizar(querAgora); });

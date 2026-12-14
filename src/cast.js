// Espelhar no PC: câmera via WebRTC + mãos, métricas, gestos e erros via DataChannel → /espelho.html.
// Só liga por ação explícita no menu. Rede local, sem STUN/servidor externo.
import { bus } from './bus.js';

let pc = null, ch = null, on = false, stream = null, info = () => ({});

const send = (m) => { if (ch?.readyState === 'open') ch.send(JSON.stringify(m)); };
export const iceDone = (p) => new Promise((r) => {
  if (p.iceGatheringState === 'complete') return r();
  p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') r(); });
  setTimeout(r, 2000);
});

async function connect() {
  pc?.close();
  const me = (pc = new RTCPeerConnection());
  // reconecta quando a página do PC é recarregada/fechada ou a conexão cai
  const retry = () => setTimeout(() => { if (on && pc === me) connect().catch(retryLater); }, 1000);
  const retryLater = () => setTimeout(() => { if (on && pc === me) connect().catch(retryLater); }, 3000);
  me.onconnectionstatechange = () => { if (['failed', 'closed'].includes(me.connectionState)) retry(); };
  stream.getVideoTracks().forEach((t) => me.addTrack(t, stream));
  ch = me.createDataChannel('glass', { ordered: false, maxRetransmits: 0 });
  ch.onopen = () => send({ t: 'i', ua: navigator.userAgent, W: innerWidth, H: innerHeight, dpr: devicePixelRatio, ...info() });
  ch.onclose = retry;
  await me.setLocalDescription(await me.createOffer());
  await iceDone(me);
  const id = Math.random().toString(36).slice(2);
  await fetch('/signal/offer', { method: 'POST', body: JSON.stringify({ id, sdp: me.localDescription.sdp }) });
  while (on && pc === me) {
    const a = await fetch(`/signal/answer?id=${id}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (a) return me.setRemoteDescription({ type: 'answer', sdp: a.sdp });
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export function setCast(enable, mediaStream, getInfo) {
  on = enable; stream = mediaStream; info = getInfo;
  document.body.classList.toggle('casting', on);
  if (!on) { pc?.close(); pc = ch = null; return; }
  connect().catch((e) => console.error('Espelho:', e));
}

const r4 = (v) => Math.round(v * 1e4) / 1e4;
bus.addEventListener('hands', ({ detail: d }) => {
  if (ch?.readyState !== 'open') return;
  const { vw, vh, W, H, mirror } = d.view;
  const k = Math.max(W / vw, H / vh), ox = (W - vw * k) / 2, oy = (H - vh * k) / 2;
  send({
    t: 'h', mirror,
    // área do vídeo que aparece na tela do celular (ele recorta para preencher a tela)
    crop: [r4(-ox / (vw * k)), r4(-oy / (vh * k)), r4((W - ox) / (vw * k)), r4((H - oy) / (vh * k))],
    hands: d.slots.map((s) => (s.visible ? {
      p: s.landmarks.flatMap((l) => [r4(l.x), r4(l.y)]),
      c: [r4(((mirror ? W - s.x : s.x) - ox) / (vw * k)), r4((s.y - oy) / (vh * k))],
      pr: s.pressed, l: s.label, s: Math.round(s.score * 100),
    } : null)),
  });
});
bus.addEventListener('status', ({ detail }) => send({ t: 's', ...detail }));
bus.addEventListener('gesture', ({ detail }) => send({ t: 'g', ...detail }));
addEventListener('error', (e) => send({ t: 'e', m: e.message }));
addEventListener('unhandledrejection', (e) => send({ t: 'e', m: String(e.reason?.message ?? e.reason) }));

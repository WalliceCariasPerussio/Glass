// Página do PC: recebe câmera + dados do celular (ver cast.js) e desenha o que o rastreamento está vendo.
import { HAND_CONNECTIONS } from './vision.js';

const $ = (s) => document.querySelector(s);
const video = $('#v'), canvas = $('#c'), ctx = canvas.getContext('2d');
const COLORS = ['#5ff3ff', '#ffb547'];
let pc = null, current = null;

const status = (t, cls = '') => { $('#conn').textContent = t; $('#conn').className = cls; };
const iceDone = (p) => new Promise((r) => {
  if (p.iceGatheringState === 'complete') return r();
  p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') r(); });
  setTimeout(r, 2000);
});
const STATES = { new: 'conectando…', connecting: 'conectando…', connected: 'conectado', disconnected: 'sinal perdido', failed: 'falhou: celular e PC estão na mesma rede?', closed: 'encerrado' };

async function answer(offer) {
  pc?.close();
  const me = (pc = new RTCPeerConnection());
  me.ontrack = (e) => { video.srcObject = e.streams[0] ?? new MediaStream([e.track]); };
  me.ondatachannel = (e) => {
    e.channel.onmessage = (m) => onMessage(JSON.parse(m.data));
    // o canal fecha na hora quando o celular desliga; o estado da conexão só muda após ~30 s
    e.channel.onclose = () => { if (pc === me) { status(STATES.closed); $('#wait').hidden = false; } };
  };
  me.onconnectionstatechange = () => {
    status(STATES[me.connectionState], me.connectionState === 'connected' ? 'ok' : '');
    $('#wait').hidden = me.connectionState === 'connected';
  };
  await me.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
  await me.setLocalDescription(await me.createAnswer());
  await iceDone(me);
  await fetch('/signal/answer', { method: 'POST', body: JSON.stringify({ id: offer.id, sdp: me.localDescription.sdp }) });
}

async function poll() {
  try {
    const r = await fetch('/signal/offer', { cache: 'no-store' });
    if (r.status === 403) return status('Abra esta página no próprio PC: https://localhost:8443/espelho.html', 'bad');
    const offer = await r.json();
    if (offer && offer.id !== current) { current = offer.id; await answer(offer); }
  } catch (e) { status(`erro: ${e.message}`, 'bad'); }
  setTimeout(poll, 1000);
}

video.addEventListener('loadedmetadata', () => { $('#view').style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`; });

function draw(h) {
  const W = canvas.clientWidth, H = canvas.clientHeight, d = devicePixelRatio;
  if (canvas.width !== Math.round(W * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, W, H);
  video.classList.toggle('mirror', h.mirror);
  const X = (x) => (h.mirror ? 1 - x : x) * W, Y = (y) => y * H;
  const [x0, y0, x1, y1] = h.crop;
  ctx.setLineDash([8, 6]); ctx.strokeStyle = '#ffb547'; ctx.lineWidth = 2;
  ctx.strokeRect(Math.min(X(x0), X(x1)), Y(y0), Math.abs(X(x1) - X(x0)), Y(y1) - Y(y0));
  ctx.setLineDash([]);
  h.hands.forEach((hand, i) => {
    if (!hand) return;
    const p = (j) => [X(hand.p[j * 2]), Y(hand.p[j * 2 + 1])];
    ctx.strokeStyle = COLORS[i]; ctx.lineWidth = 2;
    ctx.beginPath();
    for (const { start, end } of HAND_CONNECTIONS) { ctx.moveTo(...p(start)); ctx.lineTo(...p(end)); }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (let j = 0; j < 21; j++) { ctx.beginPath(); ctx.arc(...p(j), 2.5, 0, 7); ctx.fill(); }
    const [cx, cy] = [X(hand.c[0]), Y(hand.c[1])];
    ctx.strokeStyle = ctx.fillStyle = COLORS[i]; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, 14, 0, 7); ctx.stroke();
    if (hand.pr) { ctx.beginPath(); ctx.arc(cx, cy, 9, 0, 7); ctx.fill(); }
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.fillText(`${hand.l} ${hand.s}%`, cx + 18, cy - 10);
  });
}

const n = (v, digits = 0) => (v == null ? 'n/d' : Number(v).toFixed(digits));
const time = () => new Date().toLocaleTimeString('pt-BR');
const push = (list, text) => {
  const li = document.createElement('li');
  li.textContent = text;
  list.prepend(li);
  while (list.children.length > 30) list.lastChild.remove();
};
const WORDS = { down: 'pinça ↓', up: 'soltou ↑', cancel: 'cancelado (perdeu a mão)' };

function onMessage(m) {
  if (m.t === 'h') return draw(m);
  if (m.t === 'i') {
    $('#dev').textContent = `${m.W}×${m.H} @${m.dpr}x · ${m.ua}`;
    return;
  }
  if (m.t === 's') {
    const rows = [
      ['Câmera', `${m.cam} · ${m.res}`], ['Backend IA', m.delegate], ['Render', `${n(m.fps)} fps`],
      ['Rastreamento', `${n(m.trk)} Hz`], ['Inferência', `${n(m.infer, 1)} ms`],
      ['Captura → resultado', m.lat ? `${n(m.lat)} ms` : 'n/d'], ['Mãos', m.hands],
      ['Confiança', m.conf == null ? '—' : `${Math.round(m.conf * 100)}%`],
      ['Tremor do cursor', m.jitter?.length ? m.jitter.map((j) => `${n(j, 1)} px`).join(' · ') : '—'],
    ];
    $('#metrics').innerHTML = '';
    for (const [k, v] of rows) $('#metrics').append(Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v }));
    return;
  }
  if (m.t === 'g') return push($('#log'), `${time()} Mão ${m.id - 1000}: ${WORDS[m.type] ?? m.type}`);
  if (m.t === 'e') push($('#errs'), `${time()} ${m.m}`);
}

poll();

// Recebe vídeo do PC (só recebe) num <video>: a tela compartilhada em /pc.html ('/tela/') ou o headset
// desenhado na placa de vídeo pelo Glass para Windows ('/render/'). Só conecta com o código de pareamento.
// Rede local, sem STUN/servidor externo.
import { iceDone } from './cast.js';
import { toast } from './ui.js';

// aoCanal(canal): canal de dados que o PC abriu (o render recebe por ele a pose e o estado da cena)
// baixaLatencia: buffer do receptor no mínimo (Safari 27+/Chrome 124+); a reprojeção esconde os solavancos
// aoTrack(evento) + fontes(): várias janelas do PC numa conexão (o celular diz quais quer a cada consulta)
// aoCair(): a conexão com o PC caiu (o vídeo parou de chegar); uma oferta nova reconecta sozinha
export function criarRecebedor(prefixo, { aoCanal, avisos = true, baixaLatencia = false, aoTrack, fontes, aoCair } = {}) {
  let pc = null, gen = 0;

  async function answer(offer, code, video) {
    pc?.close();
    const me = (pc = new RTCPeerConnection());
    me.ontrack = (e) => {
      if (aoTrack) return aoTrack(e);
      video.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      video.play().catch(() => {});
    };
    me.ondatachannel = (e) => aoCanal?.(e.channel);
    me.onconnectionstatechange = () => {
      if (pc === me && ['disconnected', 'failed'].includes(me.connectionState)) aoCair?.();
      if (pc !== me || !avisos) return;
      if (me.connectionState === 'connected') toast('Tela do PC conectada.');
      if (me.connectionState === 'failed') toast('Tela do PC caiu; aguardando o PC transmitir de novo…', 6000);
    };
    await me.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
    if (baixaLatencia) {
      for (const r of me.getReceivers()) {
        if ('jitterBufferTarget' in r) r.jitterBufferTarget = 0;
        if ('playoutDelayHint' in r) r.playoutDelayHint = 0; // só Chrome
      }
    }
    await me.setLocalDescription(await me.createAnswer());
    await iceDone(me);
    await fetch(`${prefixo}answer`, { method: 'POST', body: JSON.stringify({ id: offer.id, sdp: me.localDescription.sdp, code }) });
  }

  // code vazio desliga. onDenied: código errado ou vencido (novo código gerado no PC).
  return function conectar(code, video, onDenied) {
    const g = ++gen;
    pc?.close(); pc = null;
    if (!code) { if (video) video.srcObject = null; return; }
    let current = null;
    // reconexão: quando a conexão cai, o PC publica uma oferta nova e o próximo ciclo responde a ela
    const poll = async () => {
      if (g !== gen) return;
      try {
        const quais = fontes ? `&fontes=${encodeURIComponent(fontes().join(','))}` : '';
        const r = await fetch(`${prefixo}offer?code=${encodeURIComponent(code)}${quais}`, { cache: 'no-store' });
        if (g !== gen) return;
        if (r.status === 403) return onDenied();
        const offer = await r.json();
        if (offer && offer.id !== current) { current = offer.id; await answer(offer, code, video); }
      } catch (e) { console.warn(prefixo, e); }
      setTimeout(poll, 1000);
    };
    poll();
  };
}


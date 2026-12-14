// Sinalização WebRTC mínima por HTTP (nenhum servidor externo), com dois canais independentes:
// - espelho (/signal/): o celular publica a oferta; só o próprio PC (loopback) lê a oferta e responde.
// - tela do PC (/tela/): só o próprio PC publica a tela; só quem tem o código de pareamento (pareamento.js) busca e responde.

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const FONTE = /^(tela|window:\d+:\d+|screen:\d+:\d+)$/; // tela inteira ou id de janela/tela do Windows (Electron)
const valid = (o) => o && typeof o.id === 'string' && o.id.length < 64 && typeof o.sdp === 'string';
// Túnel (ngrok, cloudflared) chega pelo loopback, mas traz X-Forwarded-For: é a internet, não o PC.
const fromPC = (req) => LOOPBACK.has(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
const readJson = (req) => new Promise((resolve, reject) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 200_000) reject(new Error('corpo grande demais')); });
  req.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
  req.on('error', reject);
});
const reply = (res, code, data = null) => {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
};

export function createSignal() {
  let offer = null, answer = null;
  return async (req, res, next) => {
    const url = new URL(req.url, 'https://local');
    if (!url.pathname.startsWith('/signal/')) return next();
    const send = (code, data) => reply(res, code, data);
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'POST /signal/offer') { // celular
        const o = await readJson(req);
        if (!valid(o)) return send(400);
        offer = { id: o.id, sdp: o.sdp }; answer = null;
        return send(200);
      }
      if (route === 'GET /signal/answer') return send(200, answer?.id === url.searchParams.get('id') ? answer : null);
      if (!fromPC(req)) return send(403, { error: 'Somente o próprio PC pode assistir' });
      if (route === 'GET /signal/offer') return send(200, offer); // página espelho no PC
      if (route === 'POST /signal/answer') {
        const a = await readJson(req);
        if (!valid(a)) return send(400);
        answer = { id: a.id, sdp: a.sdp };
        return send(200);
      }
      send(404);
    } catch { send(400); }
  };
}

// prefixo '/tela/' (tela do PC) ou '/render/' (headset desenhado na placa de vídeo do PC)
export function createScreenSignal(par, prefixo = '/tela/') {
  let offer = null, answer = null, info = null, pedido = 0, pedidas = [];
  const mw = async (req, res, next) => {
    const url = new URL(req.url, 'https://local');
    if (!url.pathname.startsWith(prefixo)) return next();
    const send = (status, data) => reply(res, status, data);
    const route = `${req.method} ${url.pathname.replace(prefixo, '/tela/')}`; // rotas iguais nos dois canais
    const denied = () => send(403, { error: 'Código de pareamento inválido' });
    try {
      if (route === 'GET /tela/offer') { // celular (pergunta a cada 1 s enquanto quer a tela)
        if (!par.confere(url.searchParams.get('code'))) return denied();
        pedido = Date.now();
        pedidas = (url.searchParams.get('fontes') ?? 'tela').split(',').filter((f) => FONTE.test(f)).slice(0, 6);
        return send(200, offer);
      }
      if (route === 'POST /tela/answer') {
        const a = await readJson(req);
        if (!valid(a)) return send(400);
        if (!par.confere(a.code)) return denied();
        answer = { id: a.id, sdp: a.sdp };
        return send(200);
      }
      if (!fromPC(req)) return send(403, { error: 'Somente o próprio PC pode compartilhar a tela' });
      if (route === 'POST /tela/offer') {
        const o = await readJson(req);
        if (!valid(o)) return send(400);
        offer = { id: o.id, sdp: o.sdp }; answer = null;
        return send(200);
      }
      if (route === 'DELETE /tela/offer') { offer = answer = null; return send(200); }
      if (route === 'POST /tela/info') { // render.js conta qual placa de vídeo está desenhando
        const i = await readJson(req);
        info = typeof i?.gpu === 'string' ? { gpu: i.gpu.slice(0, 120) } : null;
        return send(200);
      }
      if (route === 'GET /tela/answer') return send(200, answer?.id === url.searchParams.get('id') ? answer : null);
      send(404);
    } catch { send(400); }
  };
  // o PC só publica oferta enquanto compartilha; pedindo(): o que o celular quer ver agora (o PC captura sozinho)
  return Object.assign(mw, { compartilhando: () => !!offer, pedindo: () => (Date.now() - pedido < 5000 ? pedidas : []), info: () => info });
}

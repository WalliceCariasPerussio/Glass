// Arquivos grandes (wasm e modelo das mãos, panoramas dos mundos) e a ponte com o app Glass OS (Expo, glass-os/).
// No navegador vêm do servidor do Glass. Dentro do app vêm do próprio celular pela ponte do WebView (sem internet
// e sem PC) e ficam no Cache Storage: da segunda vez em diante abrem na hora.
export const nativo = !!window.ReactNativeWebView;
export const enviarNativo = (msg) => window.ReactNativeWebView?.postMessage(JSON.stringify(msg));

// Endereço do PC no app (http://IP:8442, guardado ao escanear o QR); no navegador as rotas são do próprio servidor.
export const pcBase = () => { try { return localStorage.getItem('glass.pcbase') ?? ''; } catch { return ''; } };
if (nativo) {
  const f = window.fetch.bind(window);
  window.fetch = (u, o) => (typeof u === 'string' && /^\/(pc|tela|controle|render|signal)\//.test(u) && pcBase() ? f(pcBase() + u, o) : f(u, o));
}

const pendentes = new Map();
let seq = 0;
// o app chama estas funções com injectJavaScript
window.glassNativo = {
  parte(id, b64, fim) {
    const p = pendentes.get(id);
    if (!p) return;
    p.partes.push(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    if (fim) { pendentes.delete(id); p.ok(new Blob(p.partes, { type: p.tipo })); }
  },
  erro(id, msg) { pendentes.get(id)?.falha(new Error(msg)); pendentes.delete(id); },
  evento: null, // main.js: { tipo: 'parear', base, codigo } etc.
};

async function doCelular(nome, tipo) {
  const chave = `${location.origin}/arquivos/${nome}`;
  const cache = await globalThis.caches?.open('glass-arquivos').catch(() => null);
  const ja = await cache?.match(chave);
  if (ja) return ja.blob();
  const blob = await new Promise((ok, falha) => {
    const id = ++seq;
    pendentes.set(id, { partes: [], ok, falha, tipo });
    enviarNativo({ tipo: 'arquivo', id, nome });
  });
  await cache?.put(chave, new Response(blob, { headers: { 'content-type': tipo } })).catch(() => {});
  return blob;
}

// URL que <script>, fetch e TextureLoader aceitam: caminho do servidor (navegador) ou blob: (app)
export async function urlArquivo(caminho, tipo) {
  return nativo ? URL.createObjectURL(await doCelular(caminho.replace(/^\//, ''), tipo)) : caminho;
}

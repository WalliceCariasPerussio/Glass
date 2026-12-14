// Servidor HTTPS do Glass para Windows (sem Vite em tempo de execução): arquivos do build (dist/) + rotas do Glass.
import https from 'node:https';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { getCertificate } from '@vitejs/plugin-basic-ssl';
import { glassMiddlewares } from '../scripts/pareamento.js';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm', '.task': 'application/octet-stream',
};

// Arquivo do build pedido pela URL; null se não existir ou se tentar sair da pasta dist (../).
export async function arquivoDoBuild(dist, url) {
  let caminho = decodeURIComponent(new URL(url, 'https://local').pathname);
  if (caminho.endsWith('/')) caminho += 'index.html';
  const alvo = resolve(dist, `.${caminho}`);
  if (alvo !== dist && !alvo.startsWith(dist + sep)) return null;
  for (const c of [alvo, `${alvo}.html`]) { // /pc abre pc.html
    try { return { corpo: await readFile(c), tipo: TIPOS[extname(c)] ?? 'application/octet-stream' }; } catch { /* tenta o próximo */ }
  }
  return null;
}

// O app Glass OS (Expo) roda numa página http://localhost dentro do celular: ele chama o PC por HTTP na rede local
// (o WebView do iOS recusa certificado autoassinado). Mesmas rotas e mesmo código de pareamento; o vídeo
// WebRTC é sempre criptografado. Só essa origem recebe CORS.
const ORIGEM_APP = 'http://localhost';
export async function iniciarServidor({ dist, porta, portaApp, pastaCertificado, arquivoCodigo, listarJanelas }) {
  const pem = await getCertificate(pastaCertificado); // autoassinado, o mesmo tipo do modo de desenvolvimento
  const rotas = glassMiddlewares({ arquivoCodigo, listarJanelas });
  const raiz = resolve(dist);
  const estatico = async (req, res) => {
    const a = req.method === 'GET' || req.method === 'HEAD' ? await arquivoDoBuild(raiz, req.url) : null;
    res.statusCode = a ? 200 : 404;
    res.setHeader('content-type', a?.tipo ?? 'text/plain; charset=utf-8');
    res.end(a ? (req.method === 'HEAD' ? undefined : a.corpo) : 'não encontrado');
  };
  const atender = (req, res) => {
    if (req.headers.origin === ORIGEM_APP) {
      res.setHeader('access-control-allow-origin', ORIGEM_APP);
      res.setHeader('access-control-allow-headers', 'content-type');
      res.setHeader('access-control-allow-methods', 'GET, POST, DELETE');
      if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    }
    let i = 0;
    const next = () => (i < rotas.length ? rotas[i++](req, res, next) : estatico(req, res).catch(() => { res.statusCode = 400; res.end(); }));
    next();
  };
  const servidor = https.createServer({ key: pem, cert: pem }, atender);
  await new Promise((ok, falha) => servidor.once('error', falha).listen(porta, '::', ok)); // IPv4 e IPv6, rede local
  if (portaApp) {
    const app = http.createServer(atender);
    await new Promise((ok, falha) => app.once('error', falha).listen(portaApp, '::', ok));
    servidor.on('close', () => app.close());
  }
  return servidor;
}

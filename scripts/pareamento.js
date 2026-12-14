// Pareamento único celular ↔ PC: o código do QR de /pc é a permissão geral (tela, mouse, headset). O celular o
// guarda depois de escanear uma vez; com `arquivo` (Glass para Windows) ele sobrevive a reinícios do PC.
// 10 códigos errados trocam o código: quem tenta adivinhar recomeça do zero (31^8 ≈ 10^12 combinações).
import { randomInt, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createSignal, createScreenSignal } from './mirror-signal.js';
import { createControle } from './controle.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
// Túnel (ngrok, cloudflared) chega pelo loopback, mas traz X-Forwarded-For: é a internet, não o PC.
export const doPC = (req) => LOOPBACK.has(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O/1/I/L: fácil de ler e digitar
const novoCodigo = () => Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
const ipsLocais = () => Object.values(networkInterfaces()).flat()
  .filter((i) => i && (i.family === 'IPv4' || i.family === 4) && !i.internal && !i.address.startsWith('169.254'))
  .map((i) => i.address);

export function createPareamento({ arquivo } = {}) {
  let lido = '';
  try { lido = arquivo ? readFileSync(arquivo, 'utf8').trim() : ''; } catch { /* primeira vez */ }
  let codigo = new RegExp(`^[${ALFABETO}]{8}$`).test(lido) ? lido : novoCodigo(), erros = 0, visto = null;
  const salvar = () => { try { if (arquivo) writeFileSync(arquivo, codigo); } catch (e) { console.warn('código do PC:', e.message); } };
  salvar();
  return {
    get codigo() { return codigo; },
    get visto() { return visto; },
    confere(c) {
      const a = Buffer.from(String(c ?? '')), b = Buffer.from(codigo);
      const ok = a.length === b.length && timingSafeEqual(a, b);
      if (ok) visto = Date.now();
      else if (++erros >= 10) { codigo = novoCodigo(); erros = 0; salvar(); }
      return ok;
    },
    trocar() { codigo = novoCodigo(); erros = 0; visto = null; salvar(); },
  };
}

const reply = (res, code, data = null) => {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
};

// Rotas da página /pc (só o próprio PC) e o "ping" do celular (precisa do código).
// listarJanelas: janelas abertas no Windows (só no Glass para Windows; sem ela a lista é null)
export function rotasPC(par, { controle, tela, render = { compartilhando: () => false }, listarJanelas }) {
  return (req, res, next) => {
    const url = new URL(req.url, 'https://local');
    if (!url.pathname.startsWith('/pc/')) return next();
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /pc/ping') {
      if (!par.confere(url.searchParams.get('p'))) return reply(res, 403, { erro: 'Código do PC inválido' });
      return reply(res, 200, { tela: tela.compartilhando(), render: render.compartilhando() });
    }
    if (route === 'GET /pc/janelas') { // celular: escolher janelas do Windows para trazer ao Glass OS
      if (!par.confere(url.searchParams.get('p'))) return reply(res, 403, { erro: 'Código do PC inválido' });
      return Promise.resolve(listarJanelas?.() ?? null).then((l) => reply(res, 200, l), () => reply(res, 500, null));
    }
    if (!doPC(req)) return reply(res, 403, { erro: 'Somente no próprio PC' });
    if (route === 'GET /pc/estado') {
      const porta = (req.headers.host || '').split(':').pop() || '8443';
      return reply(res, 200, {
        codigo: par.codigo, visto: par.visto, controle: controle.usando(),
        tela: tela.compartilhando(), fontes: tela.pedindo(), render: render.compartilhando(),
        gpu: render.info?.()?.gpu ?? null,
        urls: ipsLocais().map((ip) => `https://${ip}:${porta}/?p=${par.codigo}`),
      });
    }
    if (route === 'POST /pc/novo-codigo') { par.trocar(); controle.parar(); return reply(res, 200, { codigo: par.codigo }); }
    reply(res, 404);
  };
}

// Rotas do Glass (estilo connect: (req, res, next)): espelho, tela do PC, render na GPU, controle e página /pc.
// arquivoCodigo: onde guardar o código de pareamento (sem ele, um código novo a cada início)
export function glassMiddlewares({ arquivoCodigo, listarJanelas } = {}) {
  const par = createPareamento({ arquivo: arquivoCodigo });
  const controle = createControle({ pareamento: par });
  const tela = createScreenSignal(par);
  const render = createScreenSignal(par, '/render/'); // Glass para Windows desenha o headset na GPU (render.html)
  return [createSignal(), tela, render, controle, rotasPC(par, { controle, tela, render, listarJanelas })];
}

// No Vite (npm run dev / npm start); o Glass para Windows usa desktop/servidor.js com as mesmas rotas.
export function glassServidor() {
  const mws = glassMiddlewares();
  const use = (s) => mws.forEach((mw) => s.middlewares.use(mw));
  return { name: 'glass-servidor', configureServer: use, configurePreviewServer: use };
}

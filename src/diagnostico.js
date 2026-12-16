// Autodiagnóstico no próprio celular, sem PC (opcional; app 🩺 Diagnóstico do Glass OS):
// - padrão estéreo de alinhamento (centro de cada olho, círculos de 5 e 10 mm) + régua de 64 mm para conferir a escala
//   com uma régua de verdade (a calibração do headset depende da densidade da tela: optica.json);
// - teste de fluidez com a cena real (o próprio laço de desenho do app) por tempo limitado: FPS, tempo de quadro p95/p99;
// - sensores disponíveis e frequência medida; relatório guardado só no aparelho; pode ser cancelado a qualquer momento.
// Nunca lê pixels da câmera nem grava imagens. Não estima temperatura (o app não tem acesso a ela; FPS não a indica).
import { headsetLayout, desfazerDistorcao } from './headset.js';
import { PERFIS } from './perfis.js';
import { nomeGPU } from './gpu.js';

export const DIAG = { FLUIDEZ_S: 10, SENSORES_S: 2, MAOS_S: 6, MAX_RELATORIOS: 10, CHAVE: 'glass.diagnosticos', REGUA_MM: 64 };

// ---------- puro (testado em tests/diagnostico.test.js) ----------
export const percentil = (ordenados, p) => ordenados[Math.min(ordenados.length - 1, Math.max(0, Math.ceil((p / 100) * ordenados.length) - 1))];
// tempos de quadro (ms) → FPS médio, p50/p95/p99, pior e engasgos (> 1,5× a mediana = perdeu ao menos um refresh da tela)
export function estatisticas(ms) {
  const v = ms.filter((x) => Number.isFinite(x) && x > 0);
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b), soma = v.reduce((a, b) => a + b, 0), p50 = percentil(o, 50);
  return {
    quadros: v.length, fps: (1000 * v.length) / soma, p50, p95: percentil(o, 95), p99: percentil(o, 99), pior: o.at(-1),
    travadas: v.filter((x) => x > 1.5 * p50).length,
  };
}
// De onde veio o número: medido neste aparelho, ou simulado (automação, GPU por software, eventos sintéticos)
export function origem({ webdriver = false, gpu = '', sintetico = false } = {}) {
  if (webdriver) return { tipo: 'simulado', motivo: 'navegador em automação (teste)' };
  if (sintetico) return { tipo: 'simulado', motivo: 'eventos gerados por programa, não pelo sensor' };
  if (/swiftshader|llvmpipe|software/i.test(gpu)) return { tipo: 'simulado', motivo: 'GPU por software (emulação)' };
  return { tipo: 'medido', motivo: 'neste aparelho' };
}
// Mãos: contadores do main.js (perf) no começo e no fim da janela de medida → números do rastreamento.
// Nada de imagem: só tempos e contagens. Hz = resultados do MediaPipe por segundo; pulados = quadros da câmera que
// chegaram enquanto a inferência anterior ainda rodava; perdas = mão que estava sendo seguida e sumiu.
export function estatisticasMaos(a, b, inferMs, segundos) {
  const d = (k) => (b[k] ?? 0) - (a[k] ?? 0), o = [...inferMs].filter((x) => x > 0).sort((x, y) => x - y);
  const det = d('dets'), cam = d('apresentados');
  return {
    hz: det / segundos, camera: cam ? cam / segundos : null, pulados: cam ? Math.max(0, d('pulados')) / cam : null,
    inferP50: o.length ? percentil(o, 50) : null, inferP95: o.length ? percentil(o, 95) : null,
    presenca: det ? d('comMao') / det : 0, perdasMin: (d('perdas') * 60) / segundos, travas: d('travas'),
  };
}
export const textoMaos = (e) => [
  `${e.hz.toFixed(1)} Hz`,
  e.inferP50 != null ? `inferência p50 ${e.inferP50.toFixed(0)} ms · p95 ${e.inferP95.toFixed(0)} ms` : 'sem inferência',
  e.camera != null ? `câmera ${e.camera.toFixed(0)} qps (${Math.round(e.pulados * 100)}% pulados)` : 'câmera: sem contagem de quadros',
  `mão vista em ${Math.round(e.presenca * 100)}% · ${e.perdasMin.toFixed(1)} perdas/min · ${e.travas} travas da página`,
].join(' · ');

// relatórios locais: os mais novos primeiro, no máximo DIAG.MAX_RELATORIOS
export const guardarRelatorio = (lista, r) => [r, ...lista].slice(0, DIAG.MAX_RELATORIOS);

// ---------- padrão estéreo e régua (canvas 2D por cima de tudo, sem toque) ----------
// geometria em px CSS a partir do canto superior esquerdo; devolvida para conferência (e testes)
// optica: perfil ativo (src/perfis.js); o padrão sai onde cada olho vê, no perfil que estiver em uso
export function geometriaPadrao({ largura, altura, dpr, ipd, optica = PERFIS.holokit }) {
  const pxmm = optica.ppi / 25.4 / dpr;
  const { olhos } = headsetLayout(optica, largura, dpr, ipd, altura);
  return {
    pxmm, tipo: optica.tipo, nome: optica.nome, distorcao: optica.distorcao ?? [0, 0], nearPx: optica.near_mm * pxmm,
    olhos: olhos.map((o) => ({ x: o.x, y: altura - o.y - o.h, w: o.w, h: o.h, cx: o.cx, cy: altura - o.cy })), // eixo da lente
    regua: { x0: largura / 2 - (DIAG.REGUA_MM / 2) * pxmm, x1: largura / 2 + (DIAG.REGUA_MM / 2) * pxmm, y: 28 },
  };
}
export function desenharPadrao(canvas, geo) {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#000'; c.fillRect(0, 0, innerWidth, innerHeight);
  c.strokeStyle = '#fff'; c.fillStyle = '#fff'; c.lineWidth = 1; c.font = '600 11px system-ui, sans-serif'; c.textAlign = 'center';
  const linha = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
  for (const [i, o] of geo.olhos.entries()) { // cada olho: moldura, cruz e círculos de 5 e 10 mm (devem se fundir em um só)
    c.strokeStyle = 'rgba(79,156,255,.85)'; c.strokeRect(o.x, o.y, o.w, o.h);
    if (geo.tipo === 'vr-direto') gradeCorrigida(c, o, geo); // linhas que, pela lente, devem parecer retas
    c.strokeStyle = '#fff'; linha(o.cx - 12 * geo.pxmm, o.cy, o.cx + 12 * geo.pxmm, o.cy); linha(o.cx, o.cy - 12 * geo.pxmm, o.cx, o.cy + 12 * geo.pxmm);
    for (const r of [5, 10]) { c.beginPath(); c.arc(o.cx, o.cy, r * geo.pxmm, 0, 2 * Math.PI); c.stroke(); }
    c.fillText(i ? 'DIREITO' : 'ESQUERDO', o.cx, o.y + 14);
  }
  // distância entre os centros dos olhos (eixos das lentes)
  const [e, d] = geo.olhos;
  c.strokeStyle = 'rgba(255,181,71,.9)'; linha(e.cx, e.cy + 14 * geo.pxmm, d.cx, d.cy + 14 * geo.pxmm);
  c.fillStyle = '#ffb547'; c.fillText(`${(Math.abs(d.cx - e.cx) / geo.pxmm).toFixed(0)} mm entre os centros`, (e.cx + d.cx) / 2, e.cy + 14 * geo.pxmm - 4);
  // régua de 64 mm (marca a cada mm, número a cada 10 mm): confira com uma régua de verdade encostada na tela
  const { x0, x1, y } = geo.regua;
  c.strokeStyle = '#fff'; c.fillStyle = '#fff'; linha(x0, y, x1, y);
  for (let mm = 0; mm <= DIAG.REGUA_MM; mm++) {
    const x = x0 + mm * geo.pxmm, longa = mm % 10 === 0 || mm === DIAG.REGUA_MM;
    linha(x, y, x, y + (longa ? 10 : mm % 5 === 0 ? 7 : 4));
    if (longa) c.fillText(String(mm), x, y + 21);
  }
  c.fillText('64 mm: confira com uma régua de verdade', innerWidth / 2, y + 36);
  c.fillText(`${geo.nome}${geo.tipo === 'vr-direto' ? ` · distorção k1 ${geo.distorcao[0].toFixed(2)} (↑/↓) · IPD (←/→)` : ''}`, innerWidth / 2, y + 52);
}

// Grade a cada 0,1 de tangente (≈ 6°) em volta do eixo da lente, já com a distorção inversa do perfil: se k1/k2 estiverem
// certos, pela lente as linhas parecem retas e igualmente espaçadas; curvas para fora ou para dentro = ajustar k1.
function gradeCorrigida(c, o, geo) {
  const k = geo.distorcao, n = geo.nearPx, tela = (tx, ty) => {
    const rv = Math.hypot(tx, ty), f = rv ? desfazerDistorcao(rv, k) / rv : 1;
    return [o.cx + tx * f * n, o.cy - ty * f * n];
  };
  c.save();
  c.beginPath(); c.rect(o.x, o.y, o.w, o.h); c.clip();
  c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1;
  const lim = Math.max(o.w, o.h) / n;
  for (let g = -Math.ceil(lim * 10); g <= Math.ceil(lim * 10); g++) {
    for (const vertical of [true, false]) {
      c.beginPath();
      for (let j = 0; j <= 40; j++) {
        const u = -lim + (2 * lim * j) / 40, [x, y] = vertical ? tela(g / 10, u) : tela(u, g / 10);
        if (j) c.lineTo(x, y); else c.moveTo(x, y);
      }
      c.stroke();
    }
  }
  c.restore();
}

// ---------- execução (laço real do app; nada de imagem) ----------
// ctx: { perf, engine, state, video, os, nativo } do main.js
export function createDiagnostico(ctx) {
  const lista = () => { try { return JSON.parse(localStorage.getItem(DIAG.CHAVE)) ?? []; } catch { return []; } };
  const salvar = (l) => { try { localStorage.setItem(DIAG.CHAVE, JSON.stringify(l)); } catch { /* sem armazenamento */ } };
  const estado = { rodando: false, etapa: '', progresso: 0, padrao: false, ultimo: lista()[0] ?? null, regua: null };
  const canvas = document.querySelector('#padrao');
  let tempos = null, ultimoT = 0, cancelar = null, geo = null;

  // chamado pelo laço de desenho do app (o mesmo que desenha a cena): mede o tempo entre quadros reais
  function quadro(t) {
    if (tempos) { if (ultimoT) tempos.push(t - ultimoT); ultimoT = t; }
  }
  const esperar = (ms, passo) => new Promise((ok, falha) => {
    const t0 = performance.now();
    const id = setInterval(() => {
      const k = (performance.now() - t0) / ms;
      passo?.(Math.min(1, k));
      if (k >= 1) { clearInterval(id); ok(); }
    }, 100);
    cancelar = () => { clearInterval(id); falha(new Error('cancelado')); };
  });

  async function sensores(s) {
    let n = 0, confiaveis = 0;
    const ouvir = (e) => { if (e.alpha != null) { n++; if (e.isTrusted) confiaveis++; } };
    addEventListener('deviceorientation', ouvir);
    try { await esperar(s * 1000, (k) => { estado.progresso = k * 0.2; }); } finally { removeEventListener('deviceorientation', ouvir); }
    const trilha = ctx.video?.srcObject?.getVideoTracks?.()[0];
    const cfg = trilha?.getSettings?.() ?? {}; // só os ajustes da câmera; nenhum quadro é lido
    return {
      hz: n / s, sinteticos: n - confiaveis,
      itens: [
        ['Orientação (giroscópio)', 'DeviceOrientationEvent' in window ? (n ? `${(n / s).toFixed(0)} Hz` : 'sem leituras') : 'ausente', n && confiaveis < n],
        ['Pedido de permissão dos sensores (iOS)', typeof DeviceOrientationEvent?.requestPermission === 'function' ? 'sim' : 'não'],
        ['Rastreamento', ctx.state.dof === '3DoF' ? '3DoF (só rotação, sem posição)' : '0DoF (sem sensores)'],
        ['Câmera', trilha ? `${cfg.width ?? '?'}×${cfg.height ?? '?'} @ ${Math.round(cfg.frameRate ?? 0) || '?'} qps (${trilha.readyState})` : (navigator.mediaDevices?.getUserMedia ? 'disponível, desligada' : 'ausente')],
        ['Mãos (MediaPipe)', ctx.perf.trk ? `${ctx.perf.trk.toFixed(0)} Hz` : 'paradas (câmera desligada)'],
        ['Contexto seguro', isSecureContext ? 'sim' : 'não'],
        ['WebRTC (janelas do PC)', 'RTCPeerConnection' in window ? 'sim' : 'não'],
        ['Cache do aparelho (offline)', 'caches' in window ? 'sim' : 'não'],
        ['Tela sempre acesa', 'wakeLock' in navigator || ctx.nativo ? 'sim' : 'não'],
        ['App nativo (Expo)', ctx.nativo ? 'sim' : 'não (navegador)'],
      ],
    };
  }

  async function rodar({ fluidezS = DIAG.FLUIDEZ_S, sensoresS = DIAG.SENSORES_S } = {}) {
    if (estado.rodando) return estado.ultimo;
    Object.assign(estado, { rodando: true, etapa: 'sensores', progresso: 0 });
    const gpu = nomeGPU(), auto = !!navigator.webdriver;
    const relatorio = {
      quando: new Date().toISOString(), aparelho: { tela: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`, gpu, ua: navigator.userAgent.slice(0, 160) },
      cena: { janelas: ctx.os.janelas.length, mundo: ctx.state.mundo, headset: ctx.state.stereo, maos: !!ctx.perf.trk },
      medido: [], simulado: [], imagens: 'nenhuma gravada', temperatura: 'não medida (o app não tem acesso; FPS não indica temperatura)',
      regua: estado.regua ?? 'não conferida',
    };
    const anotar = (nome, valor, o) => relatorio[o.tipo === 'medido' ? 'medido' : 'simulado'].push({ nome, valor, ...(o.tipo === 'simulado' && { motivo: o.motivo }) });
    try {
      const s = await sensores(sensoresS);
      for (const [nome, valor, sint] of s.itens) anotar(nome, valor, origem({ webdriver: auto, sintetico: !!sint }));
      Object.assign(estado, { etapa: 'fluidez', progresso: 0.2 });
      tempos = []; ultimoT = 0;
      await esperar(fluidezS * 1000, (k) => { estado.progresso = 0.2 + 0.8 * k; });
      const e = estatisticas(tempos);
      const o = origem({ webdriver: auto, gpu });
      if (e) {
        anotar('Fluidez (cena real)', `${e.fps.toFixed(1)} qps em ${fluidezS} s · ${e.quadros} quadros`, o);
        anotar('Tempo de quadro', `p50 ${e.p50.toFixed(1)} ms · p95 ${e.p95.toFixed(1)} ms · p99 ${e.p99.toFixed(1)} ms · pior ${e.pior.toFixed(0)} ms`, o);
        anotar('Engasgos (quadro perdeu o refresh)', `${e.travadas} de ${e.quadros}`, o);
      } else anotar('Fluidez (cena real)', 'nenhum quadro desenhado (aba em segundo plano?)', o);
      anotar('GPU', gpu || 'desconhecida', o);
      relatorio.numeros = e; // para conferência
    } catch (err) {
      relatorio.cancelado = true;
      relatorio.medido = []; relatorio.simulado = [];
      if (err.message !== 'cancelado') relatorio.erro = err.message;
    } finally {
      tempos = null; cancelar = null;
      Object.assign(estado, { rodando: false, etapa: '', progresso: 0, ultimo: relatorio });
      salvar(guardarRelatorio(lista(), relatorio));
      ctx.os.sujo();
    }
    return relatorio;
  }

  // Mãos (comparação A/B no aparelho): mede a configuração atual e, se der, o outro backend e 1 mão só.
  // Mostra onde está o gargalo antes de mexer em filtros. ctx.maos: { atual(), configurar(cfg), contadores() }
  async function rodarMaos({ segundos = DIAG.MAOS_S, configs } = {}) {
    if (estado.rodando) return estado.ultimo;
    const auto = !!navigator.webdriver, gpu = nomeGPU(), m = ctx.maos;
    const relatorio = {
      tipo: 'maos', quando: new Date().toISOString(), aparelho: { tela: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`, gpu, ua: navigator.userAgent.slice(0, 160) },
      medido: [], simulado: [], imagens: 'nenhuma gravada', temperatura: 'não medida (o app não tem acesso; FPS não indica temperatura)', regua: estado.regua ?? 'não conferida',
    };
    const anotar = (nome, valor, o) => relatorio[o.tipo === 'medido' ? 'medido' : 'simulado'].push({ nome, valor, ...(o.tipo === 'simulado' && { motivo: o.motivo }) });
    const trilha = ctx.video?.srcObject?.getVideoTracks?.()[0];
    if (!trilha || trilha.readyState !== 'live' || !m) {
      anotar('Mãos', 'câmera desligada: comece com a câmera para medir', origem({ webdriver: auto }));
      Object.assign(estado, { ultimo: relatorio }); salvar(guardarRelatorio(lista(), relatorio)); ctx.os.sujo();
      return relatorio;
    }
    const original = m.atual();
    const lista_ = configs ?? [original, { ...original, delegate: original.delegate === 'GPU' ? 'CPU' : 'GPU' }, { ...original, maos: 1 }];
    Object.assign(estado, { rodando: true, etapa: 'maos', progresso: 0 });
    relatorio.numeros = [];
    try {
      for (const [i, cfg] of lista_.entries()) {
        estado.etapa = `maos:${cfg.delegate} ${cfg.maos}`;
        await m.configurar(cfg);
        await esperar(1000, (k) => { estado.progresso = (i + 0.2 * k) / lista_.length; }); // aquece o modelo
        const a = m.contadores(), amostras = [];
        const coletar = setInterval(() => amostras.push(...m.inferencias()), 250);
        try { await esperar(segundos * 1000, (k) => { estado.progresso = (i + 0.2 + 0.8 * k) / lista_.length; }); } finally { clearInterval(coletar); }
        amostras.push(...m.inferencias());
        const e = estatisticasMaos(a, m.contadores(), amostras, segundos);
        relatorio.numeros.push({ ...cfg, ...e });
        anotar(`Mãos · ${cfg.delegate} · ${cfg.maos} mão${cfg.maos > 1 ? 's' : ''}${i === 0 ? ' (atual)' : ''}`, textoMaos(e), origem({ webdriver: auto, gpu: cfg.delegate === 'GPU' ? gpu : '' }));
      }
      const cam = trilha.getSettings();
      anotar('Câmera', `${cam.width ?? '?'}×${cam.height ?? '?'} @ ${Math.round(cam.frameRate ?? 0) || '?'} qps`, origem({ webdriver: auto }));
    } catch (err) {
      relatorio.cancelado = true; relatorio.medido = []; relatorio.simulado = [];
      if (err.message !== 'cancelado') relatorio.erro = err.message;
    } finally {
      cancelar = null;
      await m.configurar(original).catch(() => {});
      Object.assign(estado, { rodando: false, etapa: '', progresso: 0, ultimo: relatorio });
      salvar(guardarRelatorio(lista(), relatorio));
      ctx.os.sujo();
    }
    return relatorio;
  }

  function padrao(on = !estado.padrao) {
    estado.padrao = on;
    canvas.hidden = !on;
    if (on) { geo = geometriaPadrao({ largura: innerWidth, altura: innerHeight, dpr: devicePixelRatio || 1, ipd: ctx.state.ipd / 1000, optica: ctx.otica?.() }); desenharPadrao(canvas, geo); }
    ctx.os.sujo();
    return geo;
  }
  addEventListener('resize', () => { if (estado.padrao) padrao(true); });

  return {
    estado, rodar, rodarMaos, padrao, quadro, relatorios: lista,
    cancelar: () => cancelar?.(),
    // resposta do usuário depois de encostar uma régua na tela (medição dele, não do app)
    regua(confere) {
      estado.regua = confere ? 'confere (conferida pelo usuário)' : `não confere: densidade da tela diferente de ${ctx.otica?.()?.ppi ?? PERFIS.holokit.ppi} ppi`;
      const l = lista();
      if (l[0]) { l[0].regua = estado.regua; salvar(l); estado.ultimo = l[0]; }
      ctx.os.sujo();
    },
    get geometria() { return geo; },
  };
}

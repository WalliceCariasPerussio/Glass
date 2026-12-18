import { desenharIcone } from './icones.js';

// Apps locais do Glass OS: cada um desenha num canvas que vira a textura da janela (funciona igual no headset,
// com o celular na mão e no PC). Os botões são retângulos guardados a cada desenho: o toque e o destaque usam os mesmos.
// Tudo offline: nada aqui precisa de internet nem do PC (exceto o app "PC", que é justamente a ponte para ele).

// Mundos (panoramas 360° CC0 do Poly Haven; arquivos em public/mundos, miniaturas em src/mundos)
export const MUNDOS = [
  { id: 'rogland_clear_night', nome: 'Via Láctea' },
  { id: 'shanghai_bund', nome: 'Cidade à noite' },
  { id: 'fireplace', nome: 'Lareira' },
  { id: 'the_sky_is_on_fire', nome: 'Pôr do sol' },
  { id: 'spiaggia_di_mondello', nome: 'Praia' },
  { id: 'alps_field', nome: 'Montanhas' },
];
const MINIATURAS = {
  rogland_clear_night: new URL('./mundos/rogland_clear_night.jpg', import.meta.url).href,
  shanghai_bund: new URL('./mundos/shanghai_bund.jpg', import.meta.url).href,
  fireplace: new URL('./mundos/fireplace.jpg', import.meta.url).href,
  the_sky_is_on_fire: new URL('./mundos/the_sky_is_on_fire.jpg', import.meta.url).href,
  spiaggia_di_mondello: new URL('./mundos/spiaggia_di_mondello.jpg', import.meta.url).href,
  alps_field: new URL('./mundos/alps_field.jpg', import.meta.url).href,
};

// visual do visionOS: texto branco sobre vidro escuro (os.js desenha o vidro fosco atrás), um só tom de destaque
const COR = { texto: '#ffffff', fraco: 'rgba(255,255,255,.62)', acento: '#4f9cff', verde: '#5fe08a', vermelho: '#ff6b7a', ambar: '#ffc15c', escuro: '#16181d' };
export const FONTE = '-apple-system, "SF Pro Display", "SF Pro Text", system-ui, "Segoe UI Variable Display", "Segoe UI", Roboto, sans-serif';
const imagens = new Map();
// imagem carregada uma vez; quando chega, redesenha quem pediu
function imagem(src, aoCarregar) {
  let i = imagens.get(src);
  if (!i) { i = new Image(); i.src = src; imagens.set(src, i); }
  if (!i.complete) i.addEventListener('load', aoCarregar, { once: true });
  return i.complete && i.naturalWidth ? i : null;
}

// Calculadora sem eval: acumulador + operação pendente (função pura, testada em tests/os.test.js)
export function calcular(e, tecla) {
  const n = (s) => Number(s.replace(',', '.'));
  const fmt = (v) => (Number.isFinite(v) ? String(+v.toPrecision(12)).replace('.', ',') : 'Erro');
  const aplicar = () => {
    if (e.op == null || e.acc == null) return n(e.tela);
    const a = e.acc, b = n(e.tela);
    return { '+': a + b, '−': a - b, '×': a * b, '÷': a / b }[e.op];
  };
  if (/^[0-9]$/.test(tecla)) {
    e.tela = e.novo || e.tela === '0' ? tecla : (e.tela + tecla).slice(0, 14);
    e.novo = false;
  } else if (tecla === ',') {
    if (e.novo) { e.tela = '0,'; e.novo = false; } else if (!e.tela.includes(',')) e.tela += ',';
  } else if ('+−×÷'.includes(tecla)) {
    if (!e.novo) e.acc = aplicar(); else e.acc ??= n(e.tela);
    e.tela = fmt(e.acc); e.op = tecla; e.novo = true;
  } else if (tecla === '=') {
    e.tela = fmt(aplicar()); e.acc = null; e.op = null; e.novo = true;
  } else if (tecla === 'C') {
    Object.assign(e, { tela: '0', acc: null, op: null, novo: true });
  } else if (tecla === '⌫') {
    e.tela = e.novo || e.tela.length < 2 ? '0' : e.tela.slice(0, -1);
  }
  return e;
}

const guardado = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* aba privada */ } };

// ui: ajudante de desenho imediato. botao() desenha e registra o retângulo; o destaque segue o ponteiro (hover)
// e o botão sob a pinça afunda um pouco (press), como no visionOS. O fundo fica transparente: o vidro é do os.js.
export function criarUI(ctx, W, H) {
  const dentro = (pt, x, y, w, h) => pt && pt[0] >= x && pt[0] <= x + w && pt[1] >= y && pt[1] <= y + h;
  const ui = {
    ctx, W, H, hover: null, press: null, botoes: [],
    limpar() {
      ui.botoes = [];
      ctx.clearRect(0, 0, W, H);
    },
    texto(t, x, y, { tam = 30, cor = COR.texto, peso = 500, alinhar = 'left', base = 'alphabetic', max } = {}) {
      ctx.font = `${peso} ${tam}px ${FONTE}`;
      ctx.fillStyle = cor; ctx.textAlign = alinhar; ctx.textBaseline = base;
      ctx.fillText(t, x, y, max);
    },
    icone: (id, x, y, t, cor) => desenharIcone(ctx, id, x, y, t, cor),
    // estilo: 'capsula' (padrão) | 'cartao' (seleção = anel branco, para miniaturas) | 'acento' (ação principal)
    // sensivel: não aciona pela mira por permanência (apaga dados, mexe no PC/Windows ou registra uma resposta)
    botao(x, y, w, h, rotulo, acao, { ativo = false, tam = 30, cor, icone, estilo = 'capsula', raio, sensivel = false, id } = {}) {
      const sob = dentro(ui.hover, x, y, w, h), apertado = dentro(ui.press, x, y, w, h);
      const r = raio ?? (estilo === 'cartao' ? 26 : Math.min(h / 2, 30));
      const k = apertado ? 0.035 : 0, bx = x + w * k, by = y + h * k, bw = w * (1 - 2 * k), bh = h * (1 - 2 * k);
      const cheio = ativo && estilo !== 'cartao';
      ctx.fillStyle = cheio ? '#fff' : estilo === 'acento' ? (sob ? '#6aafff' : COR.acento)
        : `rgba(255,255,255,${apertado ? 0.3 : sob ? 0.22 : ativo ? 0.2 : 0.11})`;
      ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, r); ctx.fill();
      if (sob || (ativo && estilo === 'cartao')) { // destaque suave: borda de luz
        ctx.lineWidth = ativo && estilo === 'cartao' ? 4 : 2; ctx.strokeStyle = `rgba(255,255,255,${ativo ? 0.95 : 0.4})`; ctx.stroke();
      }
      const corT = cheio ? COR.escuro : cor ?? COR.texto;
      if (rotulo) {
        ctx.font = `600 ${tam}px ${FONTE}`;
        const tw = Math.min(ctx.measureText(rotulo).width, w - 24), ti = icone ? tam * 1.05 : 0, gap = icone ? tam * 0.4 : 0;
        const x0 = x + w / 2 - (tw + ti + gap) / 2;
        if (icone) ui.icone(icone, x0 + ti / 2, y + h / 2, ti, corT);
        ui.texto(rotulo, x0 + ti + gap + tw / 2, y + h / 2 + 1, { tam, cor: corT, peso: 600, alinhar: 'center', base: 'middle', max: w - 24 - ti - gap });
      } else if (icone) ui.icone(icone, x + w / 2, y + h / 2, tam * 1.2, corT);
      ui.botoes.push({ x, y, w, h, acao, rotulo, sensivel, id }); // id: o que o botão aciona, quando muda com a página
    },
    tocar(x, y) {
      const b = ui.botoes.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      b?.acao();
      return !!b;
    },
    // imagem com cantos arredondados (miniaturas)
    imagem(img, x, y, w, h, r = 18) {
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip();
      if (img) ctx.drawImage(img, x, y, w, h); else { ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h); }
      ctx.restore();
    },
  };
  return ui;
}

const doisDig = (n) => String(n).padStart(2, '0');
// lista do app PC (Tela inteira + janelas do Windows): no headset (~12 px por grau no VR Box) 4 cartões maiores por
// página, com miniatura grande e o nome embaixo em até 2 linhas; fora dele 6
const porPaginaPC = (os) => (os.info.headset ? 4 : 6);
const paginasPC = (os) => Math.max(1, Math.ceil((1 + (os.info.pc.janelas?.length ?? 0)) / porPaginaPC(os)));
// e.pagina + d (+1 próxima, −1 anterior) dentro de [0, total − 1]; false = já estava na ponta (bipe de nada no controle)
function virarPagina(e, d, total) {
  const atual = Math.min(e.pagina, total - 1), p = Math.max(0, Math.min(total - 1, atual + d));
  e.pagina = p;
  return p !== atual;
}
// ‹ 2/3 › no alto, à direita do título (Notas, Diagnóstico), só com mais de uma página: alvos de 76×62 px (~6° no headset)
// e o número em 30 px. A seta da ponta fica apagada, sem sumir (o lugar dos botões não muda)
function paginador(ui, e, total, x) {
  if (total < 2) return;
  ui.botao(x, 12, 76, 62, '‹', () => virarPagina(e, -1, total), { tam: 36, cor: e.pagina > 0 ? COR.texto : COR.fraco });
  ui.texto(`${e.pagina + 1}/${total}`, x + 112, 56, { tam: 30, peso: 600, alinhar: 'center' });
  ui.botao(x + 148, 12, 76, 62, '›', () => virarPagina(e, 1, total), { tam: 36, cor: e.pagina < total - 1 ? COR.texto : COR.fraco });
}
const LINHAS_NOTA = 11; // linhas por página nas Notas (o resto da nota vai para as páginas seguintes)
// grafemas: emoji (com tom de pele, família, bandeira) e letra com acento combinado ficam inteiros ao partir uma palavra
const segmentador = globalThis.Intl?.Segmenter && new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const grafemas = (s) => (segmentador ? Array.from(segmentador.segment(s), (g) => g.segment) : Array.from(s));
// Linhas que cabem em `largura` (medir: texto → px na fonte do desenho). Quebra nas quebras de linha e nos espaços (o
// espaço da quebra some, como em qualquer editor); palavra maior que a linha (URL, código) é partida onde passa da largura.
// Nenhum outro caractere se perde e o texto guardado não muda.
// texto maior que a largura: "…" no meio, guardando o começo e o fim (onde janelas parecidas diferem: "Documento 1",
// "Documento 2"), por grafema (sem partir emoji nem acento) e pela largura medida. O maxWidth do canvas espremia a letra
export function reticenciasMeio(medir, texto, largura) {
  if (medir(texto) <= largura) return texto;
  const g = grafemas(texto);
  const corte = (k) => `${g.slice(0, Math.ceil(k / 2)).join('').trimEnd()}…${g.slice(g.length - Math.floor(k / 2)).join('').trimStart()}`;
  let lo = 0, hi = g.length - 1; // quantos grafemas cabem junto com o "…"
  while (lo < hi) { const m = Math.ceil((lo + hi) / 2); if (medir(corte(m)) <= largura) lo = m; else hi = m - 1; }
  return corte(lo);
}
export function quebrarLinhas(medir, texto, largura) {
  const linhas = [];
  for (const par of texto.split('\n')) {
    let l = null; // null = linha ainda vazia (um espaço no começo da linha é do texto e fica)
    for (const p of par.split(' ')) {
      const t = l === null ? p : `${l} ${p}`;
      if (medir(t) <= largura) { l = t; continue; }
      if (l !== null) linhas.push(l); // não coube: a palavra começa a linha seguinte
      l = p;
      if (medir(p) <= largura) continue;
      l = '';
      for (const g of grafemas(p)) if (l && medir(l + g) > largura) { linhas.push(l); l = g; } else l += g;
    }
    linhas.push(l ?? '');
  }
  return linhas;
}

// os: { acao(nome, arg), info, sujo() } — o sistema (os.js) entrega isto aos apps
export const APPS = {
  relogio: {
    nome: 'Relógio', icone: 'relogio', tam: [768, 432],
    iniciar: () => ({ crono: 0, desde: 0 }),
    // redesenha quando o texto muda (segundo do relógio ou décimo do cronômetro)
    chave: (e) => `${new Date().toLocaleTimeString('pt-BR')}|${Math.floor(tempo(e) / 100)}`,
    desenhar(ui, e) {
      const d = new Date();
      ui.limpar();
      ui.texto(d.toLocaleTimeString('pt-BR'), ui.W / 2, 158, { tam: 132, alinhar: 'center', peso: 300 });
      ui.texto(d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }), ui.W / 2, 212, { tam: 30, alinhar: 'center', cor: COR.fraco });
      const t = tempo(e), s = Math.floor(t / 1000);
      ui.texto(`${doisDig(Math.floor(s / 60))}:${doisDig(s % 60)},${Math.floor((t % 1000) / 100)}`, ui.W / 2, 300, { tam: 52, alinhar: 'center', peso: 400 });
      ui.botao(164, 338, 210, 68, e.desde ? 'Pausar' : 'Iniciar', () => {
        if (e.desde) { e.crono += Date.now() - e.desde; e.desde = 0; } else e.desde = Date.now();
      }, { ativo: !!e.desde, icone: e.desde ? 'pausa' : 'play', tam: 28 });
      ui.botao(394, 338, 210, 68, 'Zerar', () => { e.crono = 0; e.desde = e.desde ? Date.now() : 0; }, { tam: 28 });
    },
  },

  calc: {
    nome: 'Calculadora', icone: 'calc', tam: [480, 640],
    iniciar: () => ({ tela: '0', acc: null, op: null, novo: true }),
    desenhar(ui, e) {
      ui.limpar();
      ui.texto(e.op ? `${String(e.acc).replace('.', ',')} ${e.op}` : '', ui.W - 34, 54, { tam: 26, alinhar: 'right', cor: COR.fraco });
      ui.texto(e.tela, ui.W - 34, 122, { tam: 72, alinhar: 'right', peso: 300, max: ui.W - 60 });
      const teclas = ['C', '⌫', '÷', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0', '', ',', ''];
      teclas.forEach((t, i) => {
        if (!t) return;
        const col = i % 4, lin = Math.floor(i / 4), w = t === '0' ? 213 : 100, h = 86;
        const op = '+−×÷='.includes(t);
        ui.botao(22 + col * 113, 152 + lin * 96, w, h, t, () => calcular(e, t), { tam: 38, estilo: op ? 'acento' : 'capsula' });
      });
    },
  },

  notas: {
    nome: 'Notas', icone: 'notas', tam: [640, 640],
    iniciar: () => ({ texto: guardado('glass.notas', 'Toque em Editar para escrever.\nAs notas ficam salvas neste celular.'), pagina: 0 }),
    rolar: (e, passo) => virarPagina(e, -passo, e.paginas ?? 1), // direcional vertical: ↓ página seguinte, ↑ anterior
    desenhar(ui, e, os) {
      ui.limpar();
      ui.texto('Notas', 36, 66, { tam: 38, peso: 600 });
      ui.ctx.font = `400 28px ${FONTE}`;
      // quebra guardada até o texto mudar: virar a página ou mover a mira entre os botões não mede a nota de novo
      if (e.quebra?.texto !== e.texto) e.quebra = { texto: e.texto, linhas: quebrarLinhas((t) => ui.ctx.measureText(t).width, e.texto, ui.W - 72) };
      const linhas = e.quebra.linhas;
      // paginas: o direcional (rolar) e a dica do R1 usam. Depois de editar, a página que sobrou fica na última que existe
      const total = e.paginas = Math.max(1, Math.ceil(linhas.length / LINHAS_NOTA));
      e.pagina = Math.min(e.pagina, total - 1);
      linhas.slice(e.pagina * LINHAS_NOTA, (e.pagina + 1) * LINHAS_NOTA).forEach((l, i) => ui.texto(l, 36, 122 + i * 38, { tam: 28, peso: 400 }));
      paginador(ui, e, total, 380); // nota curta não tem estes controles
      ui.botao(36, 548, 274, 64, 'Editar', () => os.acao('editarNota', { texto: e.texto, salvar: (t) => { e.texto = t; guardar('glass.notas', t); os.sujo(); } }), { icone: 'editar', tam: 28 });
      ui.botao(330, 548, 274, 64, 'Limpar', () => { e.texto = ''; e.pagina = 0; guardar('glass.notas', ''); }, { tam: 28, sensivel: true });
    },
  },

  mundos: {
    nome: 'Mundos', icone: 'mundos', tam: [768, 560],
    iniciar: () => ({}),
    chave: (e, os) => String(os.info.mundo),
    desenhar(ui, e, os) {
      ui.limpar();
      ui.texto('Mundos', 28, 58, { tam: 38, peso: 600 });
      ui.texto('O lugar em volta das janelas', 28, 92, { tam: 24, cor: COR.fraco });
      const itens = [{ id: null, nome: 'Realidade' }, ...MUNDOS];
      itens.forEach((m, i) => { // um botão por mundo, nesta ordem (os testes contam com ela)
        const x = 28 + (i % 4) * 180, y = 112 + Math.floor(i / 4) * 222, w = 172, h = 210;
        ui.botao(x, y, w, h, '', () => os.acao('mundo', m.id), { ativo: os.info.mundo === m.id, estilo: 'cartao' });
        const img = m.id && imagem(MINIATURAS[m.id], os.sujo);
        ui.imagem(img, x + 10, y + 10, w - 20, 124, 18);
        if (!img) ui.icone('headset', x + w / 2, y + 72, 56, 'rgba(255,255,255,.85)');
        ui.texto(m.nome, x + w / 2, y + 178, { tam: 24, alinhar: 'center', peso: os.info.mundo === m.id ? 700 : 500, max: w - 16 });
      });
    },
  },

  pc: {
    nome: 'PC', icone: 'pc', tam: [768, 640],
    iniciar: () => ({ pagina: 0 }),
    abrir: (e, os) => os.acao('listarPC'),
    chave: (e, os) => JSON.stringify([os.info.pc, os.info.headset]),
    // direcional vertical (controle do VR Box) com a mira na lista: ↓ próxima página, ↑ anterior (como a rodinha).
    // false = já está na ponta (ou cabe numa página, ou sem PC pareado: lá não há lista)
    rolar: (e, passo, os) => os.info.pc.pareado && virarPagina(e, -passo, paginasPC(os)),
    desenhar(ui, e, os) {
      ui.limpar();
      const pc = os.info.pc;
      e.paginas = 1; // sem lista (não pareado): a dica do R1 não fala de páginas
      if (!pc.pareado) {
        ui.texto('Seu PC', 32, 70, { tam: 38, peso: 600 });
        ui.texto('Opcional: traga apps do Windows para cá.', 32, 124, { tam: 28 });
        ui.texto('No PC, abra o Glass e escaneie o QR.', 32, 166, { tam: 26, cor: COR.fraco });
        if (os.info.nativo) ui.botao(32, 210, 380, 76, 'Escanear QR do PC', () => os.acao('escanearPC'), { icone: 'camera', estilo: 'acento', tam: 28, sensivel: true });
        return;
      }
      ui.ctx.fillStyle = pc.ok ? COR.verde : COR.fraco;
      ui.ctx.beginPath(); ui.ctx.arc(42, 44, 8, 0, Math.PI * 2); ui.ctx.fill();
      ui.texto(pc.ok ? 'PC conectado' : 'Procurando o PC…', 60, 54, { tam: 28, peso: 600, cor: pc.ok ? COR.texto : COR.fraco });
      ui.botao(440, 14, 140, 60, '', () => os.acao('listarPC'), { icone: 'atualizar', tam: 30 });
      // no headset as mãos ficam pausadas (o mouse por gestos não serve): lá o botão liga o arrastar por dois toques do R1
      if (os.info.headset) ui.botao(596, 14, 150, 60, 'Arrastar', () => os.acao('arrastarPC'), { ativo: pc.arrastar, icone: 'mouse', tam: 26, sensivel: true });
      else ui.botao(596, 14, 150, 60, 'Mouse', () => os.acao('mouse'), { ativo: pc.mouse, icone: 'mouse', tam: 26, sensivel: true });
      const itens = [{ id: 'tela', nome: 'Tela inteira' }, ...(pc.janelas ?? [])];
      const grande = os.info.headset, porPagina = porPaginaPC(os), total = e.paginas = paginasPC(os); // paginas: a dica do R1 (os.js)
      e.pagina = Math.min(e.pagina, total - 1);
      itens.slice(e.pagina * porPagina, (e.pagina + 1) * porPagina).forEach((j, i) => {
        const x = 28 + (i % 2) * 362, y = 92 + Math.floor(i / 2) * (grande ? 238 : 160), w = 348, h = grande ? 226 : 148;
        ui.botao(x, y, w, h, '', () => os.acao('abrirFonte', { id: j.id, nome: j.nome }), { estilo: 'cartao', sensivel: true, id: j.id }); // começa a captura no Windows
        const img = j.mini && imagem(j.mini, os.sujo);
        if (grande) {
          if (img) ui.imagem(img, x + 14, y + 12, w - 28, 120, 14);
          else ui.icone(j.id === 'tela' ? 'tela' : 'layout', x + w / 2, y + 72, 70, 'rgba(255,255,255,.85)');
          ui.ctx.font = `600 30px ${FONTE}`;
          const palavras = j.nome.split(' '), l1 = [], cabe = ui.ctx.measureText(j.nome).width <= w - 28;
          while (!cabe && palavras.length > 1 && ui.ctx.measureText([...l1, palavras[0]].join(' ')).width <= w - 28) l1.push(palavras.shift());
          const linhas = cabe || !l1.length ? [j.nome] : [l1.join(' '), palavras.join(' ')];
          linhas.forEach((l, k) => ui.texto(l, x + w / 2, y + 168 + k * 36, { tam: 30, peso: 600, alinhar: 'center', max: w - 28 }));
          return;
        }
        if (img) ui.imagem(img, x + 10, y + 10, 160, 100, 14);
        else ui.icone(j.id === 'tela' ? 'tela' : 'layout', x + 90, y + 66, 54, 'rgba(255,255,255,.85)');
        ui.texto(j.nome, x + 184, y + 72, { tam: 24, max: w - 196 });
      });
      if (pc.janelas === null) ui.texto('Lista de janelas: só com o Glass para Windows.', 32, 604, { tam: 24, cor: COR.fraco });
      if (total > 1) {
        ui.botao(28, 572, 160, 56, '‹', () => virarPagina(e, -1, total), { tam: 36, cor: e.pagina > 0 ? COR.texto : COR.fraco }); // mesmo estilo do paginador
        ui.texto(`${e.pagina + 1}/${total}${grande ? ' · direcional ↑↓' : ''}`, 384, 612, { tam: 30, peso: 600, alinhar: 'center' });
        ui.botao(580, 572, 160, 56, '›', () => virarPagina(e, 1, total), { tam: 36, cor: e.pagina < total - 1 ? COR.texto : COR.fraco });
      }
    },
  },

  // início: ações grandes e um estado em palavras; os números técnicos só em "Detalhes"
  sistema: {
    nome: 'Sistema', icone: 'sistema', tam: [768, 620],
    iniciar: () => ({ detalhes: false, janelas: false, pagina: 0 }),
    rolar: (e, passo) => !!e.janelas && virarPagina(e, -passo, e.paginas ?? 1), // direcional vertical: página da lista
    voltar: (e, fazer) => { const sub = !!e.janelas; if (fazer) e.janelas = false; return sub; }, // R2 sai da lista
    chave: (e, os) => { const p = os.info.mira; return JSON.stringify([os.info.dof, os.info.headset, os.info.ipd, p.ligada, p.pausada, p.ms, p.confirmacao, p.estado === 'sem-sensor', os.info.sala?.estado, e.detalhes && [Math.round(os.info.fps), Math.round(os.info.trk), os.info.fovH, Math.round((os.info.sala?.dist ?? 0) * 10)], e.janelas && [e.pagina, os.janelas(e)]]); },
    desenhar(ui, e, os) {
      ui.limpar();
      e.paginas = 1; // fora da lista não há páginas (a dica do R1 e o direcional não falam delas)
      if (e.janelas) return listaJanelas(ui, e, os);
      const i = os.info, G = (r) => Math.round((r * 180) / Math.PI);
      ui.texto('Sistema', 32, 66, { tam: 38, peso: 600 });
      ui.botao(556, 22, 180, 64, 'Janelas', () => { e.janelas = true; e.pagina = 0; }, { icone: 'apps', tam: 26 });
      // com a referência do cômodo ligada, a linha diz se as telas estão presas ao cômodo (vendo a folha) ou só no giro
      const sala = i.sala?.estado === 'desligada' ? null : i.sala?.estado, SALA = { presa: 'Presas ao cômodo · vendo a folha de referência', perdida: 'Folha fora de vista · só o giro (3DoF), posição parada', procurando: 'Procurando a folha de referência (olhe para ela)' };
      ui.ctx.fillStyle = sala ? (sala === 'presa' ? COR.verde : COR.ambar) : i.dof === '3DoF' ? COR.verde : COR.ambar;
      ui.ctx.beginPath(); ui.ctx.arc(40, 106, 7, 0, Math.PI * 2); ui.ctx.fill();
      ui.texto(SALA[sala] ?? (i.dof === '3DoF' ? 'Acompanha a cabeça · 3DoF (só rotação)' : 'Visão fixa · sem sensores de movimento (0DoF)'), 58, 115, { tam: 26, cor: COR.fraco, max: 680 });
      ui.botao(32, 150, 342, 84, 'Centralizar', () => os.acao('centralizar'), { icone: 'centralizar', tam: 28 });
      ui.botao(394, 150, 342, 84, 'Trazer à frente', () => os.acao('trazerFrente'), { icone: 'frente', tam: 28 });
      ui.botao(32, 250, 342, 84, 'Layout inicial', () => os.acao('layoutInicial'), { icone: 'layout', tam: 28, sensivel: true });
      ui.botao(394, 250, 342, 84, i.headset ? 'Sair do headset' : 'Modo headset', () => os.acao('headset'), { icone: 'headset', tam: 28, ativo: i.headset });
      // mira (só destaca) e como confirmar sem pinça: são escolhas separadas. Trocar a confirmação é sensível
      // (não muda pela mira em modo automático: só com toque, tecla, pinça ou no menu Mais)
      const p = i.mira, NOMES = { botao: 'Confirmar: tecla/botão', 'duas-etapas': 'Confirmar: 2 etapas', permanencia: 'Confirmar: permanência' };
      ui.botao(32, 350, 342, 84, p.ligada ? 'Mira da cabeça: ligada' : 'Mira da cabeça', () => os.acao('mira', 'alternar'), { icone: 'mira', tam: 26, ativo: p.ligada });
      ui.botao(394, 350, 342, 84, NOMES[p.confirmacao], () => os.acao('confirmacao'), { icone: 'ok', tam: 24, sensivel: true });
      const nota = p.confirmacao === 'permanencia' ? `Permanência: parar ${(p.ms / 1000).toFixed(1).replace('.', ',')} s sobre um botão aciona (acessibilidade).`
        : p.confirmacao === 'duas-etapas' ? 'Foque um botão e leve a mira até o Confirmar que aparece ao lado.'
          : 'A mira só destaca: confirme com Espaço/Enter, o botão Confirmar ou um toque.';
      if (e.detalhes) {
        ui.texto(`Campo de visão ${G(i.fovH)}° × ${G(i.fovV)}° (${i.headset ? 'óptica do headset' : 'tela do celular'})`, 32, 482, { tam: 24, cor: COR.fraco });
        ui.texto(`Desenho ${Math.round(i.fps)} qps · mãos ${Math.round(i.trk)} Hz${i.sala?.dist ? ` · folha a ${i.sala.dist.toFixed(2).replace('.', ',')} m` : ''}`, 32, 516, { tam: 24, cor: COR.fraco });
      } else ui.texto(nota, 32, 498, { tam: 24, cor: COR.fraco, max: 704 });
      ui.botao(32, 544, 220, 56, e.detalhes ? 'Menos' : 'Detalhes', () => { e.detalhes = !e.detalhes; }, { tam: 24 });
      // IPD (onde as duas imagens viram uma): ajustável já com o celular no visor, pela mira e o controle
      ui.botao(394, 544, 110, 56, 'IPD −', () => os.acao('ipd', -1), { tam: 24 });
      ui.texto(`${i.ipd ?? '—'} mm`, 565, 582, { tam: 24, alinhar: 'center' });
      ui.botao(626, 544, 110, 56, 'IPD +', () => os.acao('ipd', 1), { tam: 24 });
    },
  },
};

function tempo(e) { return e.crono + (e.desde ? Date.now() - e.desde : 0); }

// Sistema → Janelas: as outras janelas abertas (também as do PC encobertas), 5 por página. R1 numa traz ela por cima
// (os.trazer: a mesma janela, sem abrir outra) e o Sistema volta ao painel: a lista não fica aberta atrás da janela
// trazida, gastando o próximo R2 sem nada à vista. Nada destrutivo aqui (fechar continua no × de cada janela)
const JANELAS_POR_PAGINA = 5;
function listaJanelas(ui, e, os) {
  ui.texto('Janelas', 32, 66, { tam: 38, peso: 600 });
  ui.botao(556, 22, 180, 64, 'Voltar', () => { e.janelas = false; }, { tam: 26 });
  const js = os.janelas(e), total = e.paginas = Math.max(1, Math.ceil(js.length / JANELAS_POR_PAGINA));
  e.pagina = Math.min(e.pagina, total - 1);
  paginador(ui, e, total, 300);
  if (!js.length) return ui.texto('Nenhuma outra janela aberta. Os apps ficam no dock: olhe para baixo.', 32, 160, { tam: 26, cor: COR.fraco, max: 704 });
  js.slice(e.pagina * JANELAS_POR_PAGINA, (e.pagina + 1) * JANELAS_POR_PAGINA).forEach((x, k) => {
    const y = 104 + k * 92;
    ui.botao(32, y, 704, 80, '', () => { e.janelas = false; os.trazer(x.id); }, { estilo: 'cartao', id: x.id });
    ui.botoes.at(-1).rotulo = x.nome; // o nome inteiro no alvo (testes, leitura); desenhado abaixo, cortado se preciso
    ui.icone(x.icone, 78, y + 40, 40, COR.texto);
    // duas linhas: o título com a largura toda do cartão, o estado embaixo
    for (const [t, tam, peso, cor, yl] of [[x.nome, 30, 600, COR.texto, y + 37], [x.estado, 22, 500, COR.fraco, y + 67]]) {
      ui.ctx.font = `${peso} ${tam}px ${FONTE}`;
      ui.texto(reticenciasMeio((s) => ui.ctx.measureText(s).width, t, 584), 120, yl, { tam, peso, cor });
    }
  });
  ui.texto(`R1 traz para a frente, por cima das outras · R2 volta${total > 1 ? ' · ↑↓ outra página' : ''}`, 32, 600, { tam: 22, cor: COR.fraco, max: 704 });
}

// Autodiagnóstico (src/diagnostico.js): roda no próprio celular, sem PC; o estado vem em os.info.diag
APPS.diagnostico = {
  nome: 'Diagnóstico', icone: 'diagnostico', tam: [768, 720],
  iniciar: () => ({ pagina: 0 }),
  rolar: (e, passo) => virarPagina(e, -passo, e.paginas ?? 1), // direcional vertical: página do relatório
  chave: (e, os) => { const d = os.info.diag; return d ? `${d.rodando}|${d.etapa}|${Math.round(d.progresso * 50)}|${d.padrao}|${d.regua}|${d.ultimo?.quando}|${d.ultimo?.regua}|${JSON.stringify(os.info.perfil)}` : ''; },
  desenhar(ui, e, os) {
    ui.limpar();
    const d = os.info.diag;
    e.paginas = 1; // rodando ou sem relatório: sem páginas (a dica do R1 e o direcional não falam delas)
    if (!d) return;
    ui.texto('Diagnóstico', 28, 60, { tam: 38, peso: 600 });
    ui.texto('Sem PC. Nenhuma imagem é gravada; temperatura não é medida.', 28, 96, { tam: 22, cor: COR.fraco, max: 712 });
    if (d.rodando) {
      ui.texto(d.etapa === 'sensores' ? 'Lendo os sensores…' : d.etapa.startsWith('maos') ? `Medindo as mãos (${d.etapa.slice(5)})… mostre as mãos à câmera` : 'Medindo a fluidez da cena real…', 28, 150, { tam: 28, max: 712 });
      ui.ctx.fillStyle = 'rgba(255,255,255,.14)'; ui.ctx.beginPath(); ui.ctx.roundRect(28, 172, 712, 14, 7); ui.ctx.fill();
      ui.ctx.fillStyle = COR.acento; ui.ctx.beginPath(); ui.ctx.roundRect(28, 172, Math.max(14, 712 * d.progresso), 14, 7); ui.ctx.fill();
      ui.botao(28, 214, 340, 72, 'Cancelar', () => os.acao('diagnostico', { acao: 'cancelar' }), { icone: 'fechar', cor: COR.vermelho });
      return;
    }
    ui.botao(28, 122, 228, 72, 'Rodar (12 s)', () => os.acao('diagnostico', { acao: 'rodar' }), { icone: 'play', estilo: 'acento', tam: 26 });
    ui.botao(270, 122, 228, 72, 'Mãos (25 s)', () => os.acao('diagnostico', { acao: 'maos' }), { icone: 'maos', tam: 26 });
    ui.botao(512, 122, 228, 72, d.padrao ? 'Ocultar padrão' : 'Alinhamento', () => os.acao('diagnostico', { acao: 'padrao' }), { ativo: d.padrao, icone: 'layout', tam: 26 });
    const direto = d.padrao && os.info.perfil?.tipo === 'vr-direto';
    if (direto) { // visor direto: a grade do padrão deve parecer reta pela lente; ajuste k1 até ficar (↑/↓ no teclado)
      ui.texto(`Distorção k1 ${(os.info.perfil.distorcao?.[0] ?? 0).toFixed(2).replace('.', ',')}`, 28, 318, { tam: 26 });
      ui.botao(300, 284, 210, 56, '− k1', () => os.acao('distorcao', -1), { tam: 26 });
      ui.botao(530, 284, 210, 56, '+ k1', () => os.acao('distorcao', 1), { tam: 26 });
    }
    if (d.padrao) {
      ui.texto('A régua mediu 64 mm?', 28, 244, { tam: 26 });
      ui.botao(300, 210, 210, 56, 'Sim', () => os.acao('diagnostico', { acao: 'regua', valor: true }), { tam: 26, sensivel: true });
      ui.botao(530, 210, 210, 56, 'Não', () => os.acao('diagnostico', { acao: 'regua', valor: false }), { tam: 26, sensivel: true });
    }
    const r = d.ultimo;
    if (!r) { ui.texto('Ainda sem relatório.', 28, 320, { tam: 26, cor: COR.fraco }); return; }
    // O relatório real tem ~18 linhas e só ~12 cabem: em páginas (direcional ou ‹ ›, como as Notas), letra de 26 px para o
    // VR Box. Antes o que passava de y 700 sumia (tempo de quadro, engasgos, GPU e régua: o fim). Relatório novo: 1ª página
    ui.ctx.font = `500 26px ${FONTE}`;
    if (e.rel !== r) Object.assign(e, { rel: r, pagina: 0, linhas: linhasRelatorio(r, (t) => ui.ctx.measureText(t).width) });
    const y0 = direto ? 372 : 312, PASSO = 34, porPagina = Math.ceil((700 - y0) / PASSO);
    const total = e.paginas = Math.max(1, Math.ceil(e.linhas.length / porPagina));
    e.pagina = Math.min(e.pagina, total - 1);
    e.linhas.slice(e.pagina * porPagina, (e.pagina + 1) * porPagina).forEach((l, i) => ui.texto(l.t, l.x, y0 + i * PASSO, { tam: 26, max: 740 - l.x, ...l.o }));
    paginador(ui, e, total, 516);
  },
};

// Tiro ao alvo: mire (cabeça, mão ou dedo) e atire com R1, pinça ou toque. Os alvos são sensíveis: olhar parado não
// atira. Partida de 30 s; o alvo k nasce em 0,3 + 0,7k s e, com o tempo, fica menor, mais rápido e dura menos.
const TIRO = { DURACAO: 30000, INTERVALO: 700, TOPO: 110 };
const TOTAL_TIRO = Math.ceil((TIRO.DURACAO - 300) / TIRO.INTERVALO);
const lerp = (a, b, p) => a + (b - a) * p;
const sorte = (s, k, n) => { const x = Math.sin(s + k * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
const quicar = (v, lo, hi) => { const L = hi - lo, m = (((v - lo) % (2 * L)) + 2 * L) % (2 * L); return lo + (m <= L ? m : 2 * L - m); };
// o alvo k no instante t (ms da partida), sempre inteiro dentro da área de jogo; null antes de nascer ou depois de ir embora
export function alvoTiro(semente, k, t, W = 768, H = 640) {
  const t0 = 300 + k * TIRO.INTERVALO, p = t0 / TIRO.DURACAO, vida = lerp(2300, 1300, p), dt = t - t0;
  if (k >= TOTAL_TIRO || dt < 0 || dt > vida) return null;
  const r = lerp(60, 34, p), v = lerp(50, 150, p) / 1000, a = sorte(semente, k, 0) * 2 * Math.PI;
  const x = quicar(r + sorte(semente, k, 1) * (W - 2 * r) + Math.cos(a) * v * dt, r, W - r);
  const y = quicar(TIRO.TOPO + r + sorte(semente, k, 2) * (H - TIRO.TOPO - 2 * r) + Math.sin(a) * v * dt, TIRO.TOPO + r, H - r);
  return { x, y, r, resta: vida - dt };
}
// ms da partida em andamento, ou null; no fim fecha a partida e guarda o recorde
function tempoTiro(e) {
  if (!e.inicio) return null;
  const t = performance.now() - e.inicio;
  if (t < TIRO.DURACAO) return t;
  const n = e.acertos.length, novo = n > e.recorde;
  if (novo) guardar('glass.tiro.recorde', (e.recorde = n));
  Object.assign(e, { inicio: 0, fim: { acertos: n, novo } });
  return null;
}
APPS.tiro = {
  nome: 'Tiro', icone: 'alvo', tam: [768, 640],
  iniciar: () => ({ inicio: 0, acertos: [], estouros: [], fim: null, semente: 0, recorde: guardado('glass.tiro.recorde', 0) }),
  // jogando, redesenha a ~30 Hz (os alvos andam); parado, só quando muda o placar
  chave: (e) => { const t = tempoTiro(e); return t == null ? `fim|${e.fim?.acertos}` : `${Math.floor(t / 33)}|${e.acertos.length}`; },
  desenhar(ui, e) {
    ui.limpar();
    const t = tempoTiro(e), c = ui.ctx, agora = performance.now(), meio = ui.W / 2;
    ui.texto('Tiro ao alvo', 28, 58, { tam: 38, peso: 600 });
    if (t == null) {
      const f = e.fim;
      if (f) ui.texto(`${f.acertos} acerto${f.acertos === 1 ? '' : 's'}`, meio, 230, { tam: 84, peso: 300, alinhar: 'center' });
      else ui.texto('Mire no alvo e aperte R1 (ou toque nele)', meio, 220, { tam: 32, alinhar: 'center', max: 712 });
      ui.texto(f?.novo ? 'Novo recorde!' : `Recorde: ${e.recorde}`, meio, 292, { tam: 32, peso: 600, alinhar: 'center', cor: f?.novo ? COR.verde : COR.texto });
      ui.texto('30 segundos · olhar parado não atira', meio, 340, { tam: 26, alinhar: 'center', cor: COR.fraco });
      ui.botao(224, 420, 320, 92, f ? 'Jogar de novo' : 'Começar', () => Object.assign(e, { inicio: performance.now(), acertos: [], estouros: [], fim: null, semente: Math.random() * 1000 }), { icone: 'play', estilo: 'acento', tam: 32 });
      return;
    }
    const s = Math.ceil((TIRO.DURACAO - t) / 1000);
    ui.texto(`Acertos ${e.acertos.length}`, 470, 58, { tam: 30, peso: 600 });
    ui.texto(`${s} s`, 740, 58, { tam: 30, peso: 600, alinhar: 'right', cor: s <= 5 ? COR.vermelho : COR.texto });
    const k1 = Math.floor((t - 300) / TIRO.INTERVALO);
    for (let k = Math.max(0, k1 - 4); k <= k1; k++) { // vida máxima 2,3 s: no máximo 4 alvos para trás
      const a = !e.acertos.includes(k) && alvoTiro(e.semente, k, t, ui.W, ui.H);
      if (!a) continue;
      ui.botao(a.x - a.r, a.y - a.r, 2 * a.r, 2 * a.r, '', () => {
        if (!e.acertos.includes(k)) { e.acertos.push(k); e.estouros.push({ x: a.x, y: a.y, t: performance.now() }); }
      }, { raio: a.r, sensivel: true, id: `alvo${k}` }); // id: outro alvo no mesmo lugar não herda o clique
      c.save(); c.globalAlpha = Math.min(1, a.resta / 400); // some aos poucos antes de ir embora
      for (const [f, cor] of [[1, '#e5484d'], [0.72, '#fff'], [0.44, '#e5484d'], [0.16, '#fff']]) { c.beginPath(); c.arc(a.x, a.y, a.r * f, 0, 2 * Math.PI); c.fillStyle = cor; c.fill(); }
      if (ui.hover && Math.hypot(ui.hover[0] - a.x, ui.hover[1] - a.y) <= a.r) { c.lineWidth = 5; c.strokeStyle = '#fff'; c.beginPath(); c.arc(a.x, a.y, a.r + 7, 0, 2 * Math.PI); c.stroke(); }
      c.restore();
    }
    e.estouros = e.estouros.filter((b) => agora - b.t < 350);
    for (const b of e.estouros) { // acerto: anel verde que abre e some
      const p = (agora - b.t) / 350;
      c.save(); c.globalAlpha = 1 - p; c.lineWidth = 6; c.strokeStyle = COR.verde; c.beginPath(); c.arc(b.x, b.y, 24 + 56 * p, 0, 2 * Math.PI); c.stroke(); c.restore();
    }
  },
};
// Linhas do relatório ({ t, x, o: estilo }) na largura da janela: cada item quebra primeiro nos " · " (um número por
// linha, como antes) e, se ainda não couber (nome de GPU comprido), por palavra; a continuação vem recuada
function linhasRelatorio(r, medir, largura = 712) {
  const ls = [], add = (t, o = {}, x = 28) => ls.push({ t, x, o });
  const item = (i) => `${i.nome}: ${i.valor}`.split(' · ')
    .reduce((g, p) => { const u = g.at(-1); if (u != null && medir(`${u} · ${p}`) <= largura - 24) g[g.length - 1] = `${u} · ${p}`; else g.push(p); return g; }, [])
    .flatMap((g) => quebrarLinhas(medir, g, largura - 24))
    .forEach((l, k) => add(l, {}, k ? 52 : 28));
  add(`Último: ${new Date(r.quando).toLocaleString('pt-BR')}${r.cancelado ? ' · CANCELADO' : ''}`, { cor: COR.fraco });
  if (r.medido.length) { add('MEDIDO neste aparelho', { peso: 700, cor: COR.verde }); r.medido.forEach(item); }
  if (r.simulado.length) { add('SIMULADO (não vale como medição)', { peso: 700, cor: COR.ambar }); r.simulado.forEach(item); }
  add(`Régua 64 mm: ${r.regua}`, { cor: COR.fraco });
  return ls;
}

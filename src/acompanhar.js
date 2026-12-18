// Modo "Acompanhar" por janela (qualquer janela: apps, tela e janelas do PC). Referência de comportamento: Follow e
// RadialView do MRTK3 (sem Unity): zona morta para microgiros, suavização por tempo e limite rígido para a janela
// inteira nunca sair da vista. Tudo em ângulos no referencial da cabeça (sem a rolagem): x + = direita, y + = cima.
// Puro (testado em tests/acompanhar.test.js); os.js aplica a cada quadro.
import { MathUtils } from 'three';

const G = MathUtils.degToRad;
export const SEGUIR = {
  ZONA: G(6),       // zona morta: girar menos que isto não mexe a janela (nada de tremer com a cabeça)
  CHEGOU: G(0.3),   // perto o bastante do lugar dela: para de andar (histerese com a ZONA)
  TAU: 0.2,         // s: suavização por tempo (igual a 30 ou 120 quadros/s)
  MARGEM: G(2),     // folga até a borda do que os dois olhos veem
  CENTRO: G(3),     // por padrão a janela fica fora do centro (onde está a mira)
  BAIXO: 0.066,     // m abaixo da janela (OS.BARRA_Y + OS.ALVO / 2 em os.js): barra, fechar, cinema e acompanhar ficam à vista
  ESCALA_MIN: 0.2,
};

// direção (rumo, inclinação) → vetor; mesma convenção de angulos() em os.js
const dir = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const clamp = MathUtils.clamp;

// mundo → cabeça: a = { yaw, pitch } da janela; cab = { yaw, pitch } da cabeça
export function paraCabeca(a, cab) {
  const [x, y, z] = dir(a.yaw, a.pitch), cy = Math.cos(cab.yaw), sy = Math.sin(cab.yaw), cp = Math.cos(cab.pitch), sp = Math.sin(cab.pitch);
  const x1 = x * cy - z * sy, z1 = x * sy + z * cy; // gira −rumo em Y
  const y2 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp; // gira −inclinação em X
  return { x: Math.atan2(x1, -z2), y: Math.asin(clamp(y2, -1, 1)) };
}
// cabeça → mundo
export function daCabeca(r, cab) {
  const [x, y, z] = dir(-r.x, r.y), cy = Math.cos(cab.yaw), sy = Math.sin(cab.yaw), cp = Math.cos(cab.pitch), sp = Math.sin(cab.pitch);
  const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
  const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
  return { yaw: Math.atan2(-x2, -z2), pitch: Math.asin(clamp(y1, -1, 1)) };
}

// O que os dois olhos veem ao mesmo tempo (ângulos a partir do centro da cabeça), para uma janela a dist metros.
// olhos: [{ frustum: [l, r, t, b, n], posicao }] (scene.js); sem estéreo: campo da câmera { fovH, fovV }.
export function regiaoVisivel({ olhos, fovH, fovV, dist = 1 }) {
  if (!olhos) return { l: -fovH / 2, r: fovH / 2, b: -fovV / 2, t: fovV / 2 };
  const reg = { l: -Infinity, r: Infinity, b: -Infinity, t: Infinity };
  for (const { frustum: [l, r, t, b, n], posicao = 0 } of olhos) {
    reg.l = Math.max(reg.l, Math.atan(l / n + posicao / dist)); reg.r = Math.min(reg.r, Math.atan(r / n + posicao / dist));
    reg.b = Math.max(reg.b, Math.atan(b / n)); reg.t = Math.min(reg.t, Math.atan(t / n));
  }
  return reg;
}

// meias-larguras angulares da janela com escala visual s: lados (a janela é curva: arco), em cima, embaixo (com a barra)
export const extensao = ({ w, h, dist }, s = 1) => ({
  ex: (s * w) / 2 / dist, top: Math.atan((s * h) / 2 / dist), bot: Math.atan((s * (h / 2 + SEGUIR.BAIXO)) / dist),
});
// maior escala (≤ 1) que cabe na faixa [x0, x1] × [y0, y1] com a margem
export function escalaQueCabe({ w, h, dist }, x0, x1, y0, y1) {
  const M = SEGUIR.MARGEM, lw = Math.max(0, x1 - x0 - 2 * M), lh = Math.max(0, y1 - y0 - 2 * M);
  return clamp(Math.min(1, (dist * lw) / w, (2 * dist * Math.tan(lh / 2)) / (h + SEGUIR.BAIXO)), SEGUIR.ESCALA_MIN, 1);
}

// janela inteira (com a barra) dentro da região, com margem. Não cabe: fica no meio.
// folga: tenta deixar mais este espaço até a borda (se não couber com ela, só a margem)
export function limitar(p, e, reg, folga = 0) {
  const eixo = (v, a, b, m0, m1, meio) => {
    for (const f of folga ? [folga, 0] : [0]) {
      const v0 = a + SEGUIR.MARGEM + f + m0, v1 = b - SEGUIR.MARGEM - f - m1;
      if (v0 <= v1) return clamp(v, v0, v1);
    }
    return meio;
  };
  return { x: eixo(p.x, reg.l, reg.r, e.ex, e.ex, (reg.l + reg.r) / 2), y: eixo(p.y, reg.b, reg.t, e.bot, e.top, (reg.b + reg.t) / 2 + (e.bot - e.top) / 2) };
}

// Ao ligar: lugar fora do centro, no meio da altura ao lado (no lado em que a janela já está; direita se estiver no
// meio) ou embaixo do centro, o que deixar a janela maior (celular em pé, ~30° de largura: embaixo). O tamanho
// guardado não muda; se não couber, a janela aparece menor (escala visual s). Sobra uma zona morta até as bordas:
// microgiros não encostam no limite rígido, nada treme.
export function lugarPadrao(reg, tam, atual = { x: 0 }) {
  const lado = atual.x < -G(1) ? -1 : 1, C = SEGUIR.CENTRO, Z = SEGUIR.ZONA, V = SEGUIR.ZONA / 2;
  const opcoes = [
    // ao lado: [centro + C, borda − Z] × altura toda
    { x0: lado > 0 ? C : reg.l + Z, x1: lado > 0 ? reg.r - Z : -C, y0: reg.b + V, y1: reg.t - V },
    // embaixo: largura toda (com a zona dos dois lados) × [embaixo, centro − C]
    { x0: reg.l + Z, x1: reg.r - Z, y0: reg.b + V, y1: -C, embaixo: true },
  ].map((o) => ({ ...o, s: escalaQueCabe(tam, o.x0, o.x1, o.y0, o.y1) }));
  const o = opcoes[1].s > opcoes[0].s * 1.15 ? opcoes[1] : opcoes[0], e = extensao(tam, o.s);
  const y = o.embaixo ? o.y1 - SEGUIR.MARGEM - e.top : (o.y0 + o.y1) / 2 + (e.bot - e.top) / 2;
  return { ...limitar({ x: (o.x0 + o.x1) / 2, y }, e, reg), s: o.s };
}

// Um quadro. seg = { x, y, s, indo } (lugar preferido na vista); cur = onde a janela está agora (na cabeça).
// apontada: o ponteiro ativo está sobre ela (dá para olhar/ler sem que ela fuja).
// Devolve { x, y, indo, e } com o novo lugar (já dentro da vista) e as meias-larguras usadas.
export function passoSeguir(seg, cur, { reg, tam, dt, apontada = false }) {
  const s = Math.min(seg.s, escalaQueCabe(tam, reg.l, reg.r, reg.b, reg.t)), e = extensao(tam, s);
  const alvo = limitar(seg, e, reg), ex = alvo.x - cur.x, ey = alvo.y - cur.y;
  // na direção da janela a zona morta vai até a borda dela: virar a cabeça para olhá-la não a faz fugir
  const zona = (erro, pref, meia) => (Math.sign(erro) === Math.sign(pref) && Math.abs(pref) > SEGUIR.CENTRO ? Math.max(SEGUIR.ZONA, Math.abs(pref) - meia + G(1)) : SEGUIR.ZONA);
  let indo = seg.indo && !apontada; // a mira entrou nela: para na hora, mesmo no meio do caminho (dá para ler e clicar)
  if (!indo && !apontada && (Math.abs(ex) > zona(ex, alvo.x, e.ex) || Math.abs(ey) > zona(ey, alvo.y, alvo.y > 0 ? e.bot : e.top))) indo = true;
  let p = cur;
  if (indo) {
    const k = 1 - Math.exp(-dt / SEGUIR.TAU);
    p = { x: cur.x + ex * k, y: cur.y + ey * k };
    if (Math.hypot(alvo.x - p.x, alvo.y - p.y) < SEGUIR.CHEGOU) indo = false;
  }
  return { ...limitar(p, e, reg), indo, s, e }; // limite rígido: nem giro brusco tira a janela da vista
}

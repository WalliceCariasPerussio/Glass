// Motor de gestos: lógica pura (sem DOM), testável em Node.
// Entrada: resultado do MediaPipe Hand Landmarker. Saída: estado por mão + eventos down/move/up/cancel.

// Filtro One Euro (Casiez et al., 2012): suaviza parado, responde rápido em movimento.
export class OneEuro {
  constructor(minCutoff = 1.2, beta = 0.012, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() { this.x = null; this.dx = 0; }
  filter(v, t) {
    if (this.x === null) { this.x = v; this.t = t; return v; }
    const dt = Math.max(t - this.t, 1e-3);
    const a = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.t = t;
    this.dx += a(this.dCutoff) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

export const CFG = {
  pressRatio: 0.3,      // pinça fecha: dist(polegar, indicador) / dist(pulso, base do indicador) < isto
  releaseGap: 0.15,     // histerese: só solta acima de pressRatio + releaseGap
  pressFrames: 2,       // quadros consecutivos para confirmar a pinça
  releaseFrames: 2,     // quadros consecutivos para confirmar a soltura (evita "soltar" no meio do arraste)
  lostFrames: 6,        // tolerância a falhas de rastreamento antes de cancelar
  maxPressSpeed: 1500,  // px/s: ignora pinça com a mão em movimento rápido
  minScore: 0.6,        // confiança mínima da detecção para aceitar clique
  cooldownMs: 200,      // intervalo mínimo entre cliques da mesma mão
  lookbackMs: 100,      // clique usa a posição de ~100 ms atrás (antes de o indicador "cair" na pinça)
};

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
// Usa worldLandmarks (metros): independe da distância da mão à câmera.
export const pinchRatio = (w) => d3(w[4], w[8]) / (d3(w[0], w[5]) || 1);

// Mapeia coordenadas normalizadas do vídeo para a tela, considerando object-fit: cover e espelhamento.
export function coverMap(vw, vh, W, H, mirror) {
  const s = Math.max(W / vw, H / vh), ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  return (nx, ny) => {
    const x = ox + nx * vw * s;
    return { x: mirror ? W - x : x, y: oy + ny * vh * s };
  };
}

const newSlot = (id) => ({
  id, visible: false, lost: 99, pressed: false, armed: false, closeN: 0, openN: 0, lastUp: -1e9,
  fx: new OneEuro(), fy: new OneEuro(), hist: [], off: { x: 0, y: 0 },
  x: 0, y: 0, ratio: 1, score: 0, label: '', speed: 0, jitter: 0, landmarks: null, world: null, wrist: null,
});

// Mantém a identidade de cada mão entre quadros pela posição do pulso (o MediaPipe não garante ordem).
function assign(dets, slots) {
  const c = (d, s) => (s.visible ? Math.hypot(d.wrist.x - s.wrist.x, d.wrist.y - s.wrist.y) : 1e5);
  if (dets.length >= 2) return c(dets[0], slots[0]) + c(dets[1], slots[1]) <= c(dets[0], slots[1]) + c(dets[1], slots[0]) ? [0, 1] : [1, 0];
  if (dets.length === 1) return [c(dets[0], slots[0]) <= c(dets[0], slots[1]) ? 0 : 1];
  return [];
}

function track(s, d, t, map, ev, cfg) {
  Object.assign(s, { visible: true, lost: 0, landmarks: d.lm, world: d.w, wrist: d.wrist });
  s.label = d.h?.categoryName === 'Left' ? 'Esq' : d.h?.categoryName === 'Right' ? 'Dir' : '?';
  s.score = d.h?.score ?? 0;
  const raw = map(d.lm[8].x, d.lm[8].y);
  const fx = s.fx.filter(raw.x, t / 1000), fy = s.fy.filter(raw.y, t / 1000);
  // velocidade do cursor bruto (a derivada do One Euro reage devagar demais para barrar cliques em movimento)
  const v = s.raw ? Math.hypot(raw.x - s.raw.x, raw.y - s.raw.y) / (Math.max(t - s.raw.t, 1) / 1000) : 0;
  s.speed = 0.5 * s.speed + 0.5 * v;
  s.raw = { x: raw.x, y: raw.y, t };
  s.jitter += 0.1 * (Math.hypot(raw.x - fx, raw.y - fy) - s.jitter);
  s.hist.push({ t, x: fx, y: fy });
  while (t - s.hist[0].t > 400) s.hist.shift();
  s.ratio = d.w ? pinchRatio(d.w) : 1;

  if (!s.pressed) {
    s.off.x *= 0.7; s.off.y *= 0.7; // devolve suavemente o deslocamento usado durante a pinça
    s.x = fx + s.off.x; s.y = fy + s.off.y;
    // só arma depois de ver a mão aberta: mão que entra (ou volta) já em pinça não clica
    if (s.ratio > cfg.pressRatio + cfg.releaseGap) s.armed = true;
    s.closeN = s.ratio < cfg.pressRatio ? s.closeN + 1 : 0;
    if (s.armed && s.closeN >= cfg.pressFrames && s.score >= cfg.minScore && s.speed < cfg.maxPressSpeed && t - s.lastUp > cfg.cooldownMs) {
      const p = s.hist.find((h) => h.t >= t - cfg.lookbackMs);
      s.off = { x: p.x - fx, y: p.y - fy };
      s.x = p.x; s.y = p.y; s.pressed = true; s.armed = false; s.openN = 0;
      ev.push({ type: 'down', id: s.id, x: s.x, y: s.y });
    }
    return;
  }
  s.x = fx + s.off.x; s.y = fy + s.off.y;
  ev.push({ type: 'move', id: s.id, x: s.x, y: s.y });
  s.openN = s.ratio > cfg.pressRatio + cfg.releaseGap ? s.openN + 1 : 0;
  if (s.openN >= cfg.releaseFrames) {
    s.pressed = false; s.armed = true; s.lastUp = t; s.closeN = 0; // soltou = mão aberta: pode pinçar de novo
    ev.push({ type: 'up', id: s.id, x: s.x, y: s.y });
  }
}

function lose(s, ev, cfg) {
  s.lost++;
  if (!s.visible || s.lost <= cfg.lostFrames) return;
  s.visible = false;
  if (s.pressed) { s.pressed = false; ev.push({ type: 'cancel', id: s.id, x: s.x, y: s.y }); }
  s.fx.reset(); s.fy.reset(); s.hist.length = 0; s.closeN = 0; s.armed = false; s.off = { x: 0, y: 0 }; s.raw = null; s.speed = 0;
}

export function createGestureEngine(cfg = { ...CFG }) {
  const slots = [newSlot(1001), newSlot(1002)];
  // t em ms (monotônico); map = coverMap(...)
  function update(res, t, map) {
    const ev = [];
    const dets = res.landmarks.slice(0, 2).map((lm, i) => ({
      lm, w: res.worldLandmarks?.[i], h: res.handedness?.[i]?.[0], wrist: map(lm[0].x, lm[0].y),
    }));
    const order = assign(dets, slots);
    dets.forEach((d, i) => track(slots[order[i]], d, t, map, ev, cfg));
    slots.forEach((s, i) => { if (!order.includes(i)) lose(s, ev, cfg); });
    return ev;
  }
  return { slots, update, cfg };
}

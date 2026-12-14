// Camada 2D: esqueleto das mãos (21 pontos) e cursores com indicador de progresso da pinça.
import { HAND_CONNECTIONS } from './vision.js';

const COLORS = ['#ffffff', '#ffc15c'];

export function createOverlay(canvas) {
  const ctx = canvas.getContext('2d');
  const resize = () => {
    const d = Math.min(devicePixelRatio, 2);
    canvas.width = innerWidth * d; canvas.height = innerHeight * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  resize();
  addEventListener('resize', resize);

  // anel: { id, progresso } no modo apontar e esperar (no lugar do arco da pinça)
  function draw(slots, pts, skeleton, cfg, anel = null) {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    slots.forEach((s, i) => {
      if (!s.visible) return;
      const c = COLORS[i];
      if (skeleton && pts[i]) {
        ctx.strokeStyle = c; ctx.globalAlpha = 0.75; ctx.lineWidth = 2;
        ctx.beginPath();
        for (const { start, end } of HAND_CONNECTIONS) {
          ctx.moveTo(pts[i][start].x, pts[i][start].y);
          ctx.lineTo(pts[i][end].x, pts[i][end].y);
        }
        ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.globalAlpha = 0.9;
        for (const p of pts[i]) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, 7); ctx.fill(); }
      }
      // cursor: arco = quão perto está da pinça (ou, no modo apontar, quanto falta para acionar); preenchido = pressionado
      const prog = anel ? (anel.id === s.id ? anel.progresso : 0) : Math.min(1, Math.max(0, (cfg.pressRatio + cfg.releaseGap - s.ratio) / cfg.releaseGap));
      ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = c;
      ctx.beginPath(); ctx.arc(s.x, s.y, 16, 0, 7); ctx.globalAlpha = 0.35; ctx.stroke();
      ctx.globalAlpha = 1; ctx.lineWidth = 3;
      if (anel) { ctx.lineWidth = 5; ctx.strokeStyle = '#4f9cff'; }
      ctx.beginPath(); ctx.arc(s.x, s.y, anel ? 20 : 16, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = c;
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.pressed ? 9 : 3, 0, 7); ctx.fill();
      ctx.font = '600 11px ui-monospace, Menlo, monospace';
      ctx.fillText(s.label, s.x + 20, s.y - 12);
    });
    ctx.globalAlpha = 1;
  }
  return { draw };
}

// Quadros de teste desenhados em canvas, no tamanho em que cada pixel do canvas cai num pixel da tela no centro da
// lente (ppd = pixels por grau). Tamanhos em graus para valerem em qualquer celular/lente.

const FONTE = 'system-ui, Roboto, Arial, sans-serif';
const altura = (graus, ppd) => Math.max(4, Math.round((graus * ppd) / 0.72)); // altura de maiúscula ≈ 0,72 do corpo

// Textos de vários tamanhos + linhas horizontais, verticais e diagonais (também é o estímulo do exame)
export function texto(ctx, w, h, ppd) {
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#000'; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
  const linhas = [[2, 'VISÃO NÍTIDA'], [1.5, 'O rato roeu a roupa'], [1, 'do rei de Roma 0123456789'], [0.75, 'Pré-correção óptica no VR Box'],
    [0.5, 'Texto pequeno para leitura fina. Ajuste o foco.'], [0.35, 'Letras mínimas: no limite dos pixels da tela, 12 px/grau']];
  // bloco inteiro centrado: o centro da lente é o único lugar nítido (curvatura de campo do VR Box)
  const lado = Math.round(3 * ppd), total = linhas.reduce((s, [g]) => s + Math.round(altura(g, ppd) * 1.25), 0) + lado + 8;
  let y = Math.max(0, Math.round((h - total) / 2));
  for (const [g, t] of linhas) {
    const px = altura(g, ppd);
    ctx.font = `600 ${px}px ${FONTE}`;
    ctx.fillText(t, w / 2, y, w * 0.94);
    y += Math.round(px * 1.25);
  }
  // linhas finas: horizontais, verticais, 45° e 135°, com 1 e 2 px de espessura
  const x0 = w / 2 - 2.25 * lado;
  [0, 90, 45, 135].forEach((ang, k) => {
    const cx = x0 + k * 1.5 * lado + lado / 2, cy = y + lado / 2 + 4;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate((-ang * Math.PI) / 180);
    for (let i = -3; i <= 3; i++) ctx.fillRect(-lado / 2, i * 5 - (i % 2 ? 1 : 0.5), lado, i % 2 ? 2 : 1);
    ctx.restore();
  });
}

// Grades de resolução (1–6 ciclos/grau) em 4 orientações + estrela de Siemens
export function padroes(ctx, w, h, ppd) {
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, w, h);
  const cpd = [1, 2, 3, 4, 6], lado = Math.floor(Math.min(w / (cpd.length + 0.5), h / 5.5)), m = lado * 0.08;
  [0, 90, 45, 135].forEach((ang, lin) => cpd.forEach((f, col) => {
    const x = (w - cpd.length * lado) / 2 + col * lado, y = lado * 0.25 + lin * lado, periodo = ppd / f, s = lado - 2 * m;
    const img = ctx.createImageData(Math.round(s), Math.round(s)), c = Math.cos((ang * Math.PI) / 180), sn = Math.sin((ang * Math.PI) / 180);
    for (let j = 0; j < img.height; j++) for (let i = 0; i < img.width; i++) {
      const v = Math.sin((2 * Math.PI * (i * c - j * sn)) / periodo) >= 0 ? 255 : 0, k = (j * img.width + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, Math.round(x + m), Math.round(y + m));
  }));
  const r = lado * 0.5, cx = w / 2, cy = lado * 0.25 + 4 * lado + r * 1.05;
  ctx.fillStyle = '#000';
  for (let k = 0; k < 36; k += 2) {
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, (k * Math.PI) / 18, ((k + 1) * Math.PI) / 18); ctx.fill();
  }
  ctx.font = `600 ${altura(0.6, ppd)}px ${FONTE}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  cpd.forEach((f, col) => ctx.fillText(`${f}`, (w - cpd.length * lado) / 2 + col * lado + m, lado * 0.12));
}

// Relógio do astigmatismo: raios a cada 30° com 3 linhas cada; `destaque` (1–12) marca a hora escolhida pelo controle
export function relogio(ctx, w, h, ppd, destaque = 0) {
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.42;
  ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${altura(1.3, ppd)}px ${FONTE}`;
  for (let hora = 1; hora <= 12; hora++) {
    const a = (hora * Math.PI) / 6;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
    for (const dx of [-5, 0, 5]) ctx.fillRect(dx - 1, -r * 0.82, 2, r * 0.62);
    ctx.restore();
    ctx.fillStyle = hora === destaque ? '#c00' : '#000';
    ctx.fillText(String(hora), cx + Math.sin(a) * r * 0.95, cy - Math.cos(a) * r * 0.95);
    ctx.fillStyle = '#000';
  }
}

// Foto (arquivo ou padrão) recortada para preencher o quadro
export function foto(ctx, w, h, img) {
  const s = Math.max(w / img.width, h / img.height);
  ctx.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
}

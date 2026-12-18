// Ícones do Glass: um só traço (grade 24×24, linhas de 1,8 com pontas redondas), iguais em todo lugar:
// SVG no dock da tela e Path2D nas texturas do espaço (dock do headset, botões das janelas). Sem emoji:
// o emoji muda de aparelho para aparelho e não combina entre si.
export const ICONES = {
  relogio: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17Z M12 7.5V12l3 2',
  calc: 'M7 3.5h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z M8.5 7.5h7 M8.5 11.5h.01 M12 11.5h.01 M15.5 11.5h.01 M8.5 14.5h.01 M12 14.5h.01 M15.5 14.5h.01 M8.5 17.5h.01 M12 17.5h.01 M15.5 17.5h.01',
  notas: 'M7 3.5h6.5l4.5 4.5v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z M13.5 3.5V8H18 M8.5 12.5h7 M8.5 16h5',
  mundos: 'M3 18.5l5.5-8 4 5.5 2.5-3.5 6 6Z M16.5 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4Z',
  pc: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z M3 19.5h18',
  sistema: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4 M4 12h5 M13 12h7 M11 10v4',
  diagnostico: 'M3 12.5h4l2-5 4 10 2.5-5H21',
  frente: 'M12 15V4.5 M8 8.5l4-4 4 4 M5 19.5h14',
  mouse: 'M12 3.5a6 6 0 0 1 6 6v5a6 6 0 0 1-12 0v-5a6 6 0 0 1 6-6Z M12 7v3',
  tela: 'M3.5 5h17v11h-17Z M8.5 20h7 M12 16v4 M12 13V8.5 M9.5 11l2.5-2.5 2.5 2.5',
  headset: 'M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a3 3 0 0 1-3 3h-2.5L12 14l-2.5 3H6a3 3 0 0 1-3-3Z',
  mais: 'M6 12h.01 M12 12h.01 M18 12h.01',
  apps: 'M6 6h.01 M12 6h.01 M18 6h.01 M6 12h.01 M12 12h.01 M18 12h.01 M6 18h.01 M12 18h.01 M18 18h.01',
  fechar: 'M7 7l10 10 M17 7L7 17',
  cinema: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  centralizar: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17Z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z',
  layout: 'M4 5h7v6H4Z M13 5h7v6h-7Z M4 13h16v6H4Z',
  editar: 'M5 19l1-4L16 5l3 3L9 18Z M14 7l3 3',
  camera: 'M4 7.5h3l2-2.5h6l2 2.5h3v11H4Z M12 10a3 3 0 1 0 0 6a3 3 0 1 0 0-6Z',
  atualizar: 'M19 12a7 7 0 1 1-2.05-4.95 M19 4.5v4h-4',
  play: 'M8 5.5v13l10-6.5Z',
  mira: 'M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12Z M12 2.5v3 M12 18.5v3 M2.5 12h3 M18.5 12h3',
  maos: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11 M11 10V4a1.5 1.5 0 0 1 3 0v6 M14 10V5.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5-2.7L3.8 14a1.5 1.5 0 0 1 2.4-1.8L8 14',
  pausa: 'M8.5 5.5v13 M15.5 5.5v13',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  fixa: 'M9 3.5h6 M10 3.5v5.5l-3 4h10l-3-4V3.5 M12 13v7.5', // percevejo: parada no lugar
  seguir: 'M4 8.5V4h4.5 M20 8.5V4h-4.5 M4 15.5V20h4.5 M20 15.5V20h-4.5 M12.5 12.5h5v4h-5Z', // janela no canto da vista
  alvo: 'M12 4a8 8 0 1 0 8 8 M12 8a4 4 0 1 0 4 4 M12 12l7-7 M16 5h3v3', // alvo com o dardo cravado no centro
};

// cores das bolinhas dos apps (gradiente de cima para baixo): tons sóbrios, um por app
export const CORES = {
  relogio: ['#f6a35f', '#d9652f'], calc: ['#8a93a3', '#525a69'], notas: ['#f5cf55', '#d99b2b'],
  mundos: ['#5cc8a8', '#2a8a7e'], pc: ['#6aa6ff', '#3566d6'], sistema: ['#a2aabb', '#646d82'],
  diagnostico: ['#ff8193', '#d8475d'], tiro: ['#b28dff', '#7a4fd6'], '#mira': ['#7fd4ff', '#3d8fd1'], '#confirmar': ['#6fe39a', '#2c9e62'],
};

export const iconeSVG = (id, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONES[id] ?? ''}"/></svg>`;

const caminhos = new Map();
// desenha o ícone num canvas 2D: centro (x, y), lado t (px), cor do traço
export function desenharIcone(ctx, id, x, y, t, cor = '#fff') {
  if (!caminhos.has(id)) caminhos.set(id, new Path2D(ICONES[id] ?? ''));
  ctx.save();
  ctx.translate(x - t / 2, y - t / 2); ctx.scale(t / 24, t / 24);
  ctx.strokeStyle = cor; ctx.lineWidth = id === 'mais' || id === 'apps' ? 3 : 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.stroke(caminhos.get(id));
  ctx.restore();
}

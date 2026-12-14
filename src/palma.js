// Menu de apps pela palma (headset, sem controles): palma ESQUERDA aberta voltada para o rosto por ~0,5 s mostra um
// botão junto à palma; pinçar com essa mão abre (ou fecha) o menu de apps. Lógica pura, testada em tests/palma.test.js.
// No headset a câmera traseira olha para onde você olha: palma para o rosto = palma para a câmera.
export const PALMA = {
  SEGURAR_MS: 500, // palma à vista até o botão ficar pronto (o anel enche nesse tempo)
  PERDA_MS: 250,   // tolerância a um tremor do rastreamento (ou a palma girando de leve) antes de cancelar
  FACE: 0.5,       // cosseno mínimo entre a normal da palma e o eixo da câmera (~60°)
  DEDO: 1.1,       // dedo esticado: pulso→ponta maior que isto × pulso→articulação do meio
};

const sub = (a, b) => [a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)];
const dist = (a, b) => Math.hypot(...sub(a, b));

// > 0: palma para a câmera; < 0: dorso. w = worldLandmarks (eixos da imagem: x direita, y para baixo).
// O MediaPipe dá a mão da pessoa ('Esq'/'Dir') na imagem sem espelho; a normal (pulso→indicador × pulso→mínimo)
// sai da palma na esquerda e do dorso na direita.
export function palmaParaCamera(w, label) {
  if (!w || (label !== 'Esq' && label !== 'Dir')) return 0;
  const a = sub(w[5], w[0]), b = sub(w[17], w[0]);
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = Math.hypot(...n);
  return len > 1e-9 ? ((label === 'Esq' ? 1 : -1) * n[2]) / len : 0;
}
// os quatro dedos esticados (o polegar conta pela pinça aberta, no motor de gestos)
export const dedosAbertos = (w, k = PALMA.DEDO) => !!w && [[6, 8], [10, 12], [14, 16], [18, 20]].every(([m, p]) => dist(w[0], w[p]) > k * dist(w[0], w[m]));

// passo({ t, slots, eventos, bloqueio }) a cada quadro. slots/eventos: do motor de gestos.
// bloqueio: outra interação em curso (arraste, zoom com as duas mãos, mover janela, mouse do PC) ou recurso desligado.
// Devolve { estado: 'oculto'|'carregando'|'pronto', progresso, mao, acionar, consumidos }: acionar = abrir/fechar o
// menu (uma vez por gesto); consumidos = mãos cuja pinça é da palma (não vai para mais nada até soltar ou sumir).
export function criarGestoPalma(cfg = PALMA) {
  let estado = 'oculto', mao = null, desde = 0, visto = 0, consumindo = null;
  const ocultar = () => { estado = 'oculto'; mao = null; };
  return {
    get estado() { return estado; },
    get mao() { return mao; },
    get consumindo() { return consumindo; },
    passo({ t, slots, eventos = [], bloqueio = false }) {
      if (bloqueio) ocultar();
      let acionar = false;
      const consumidos = new Set(consumindo == null ? [] : [consumindo]);
      for (const e of eventos) {
        if (e.id === consumindo && (e.type === 'up' || e.type === 'cancel')) consumindo = null;
        else if (e.type === 'down' && estado === 'pronto' && e.id === mao) {
          acionar = true; consumindo = e.id; consumidos.add(e.id); ocultar(); // para repetir: abrir a mão e mostrar a palma de novo
        }
      }
      const s = slots.find((x) => x.visible && x.label === 'Esq');
      // só quadros com detecção nova (sem detecção o motor ainda segura a mão alguns quadros com os pontos velhos)
      const voltada = !!s && !s.lost && palmaParaCamera(s.world, s.label) > cfg.FACE;
      if (estado !== 'oculto' && s?.id !== mao) ocultar(); // a mão saiu do rastreamento: cancela na hora
      if (estado === 'pronto') { // pronto: só precisa continuar voltada (a pinça fecha os dedos)
        if (voltada) visto = t;
        else if (t - visto > cfg.PERDA_MS) ocultar(); // virou
      } else if (!bloqueio && !acionar) {
        // armed (motor de gestos): viu o polegar longe do indicador e não está em pinça; mão que volta já em pinça não conta
        if (voltada && s.armed && s.id !== consumindo && dedosAbertos(s.world)) {
          if (estado === 'oculto') { estado = 'carregando'; mao = s.id; desde = t; }
          visto = t;
          if (t - desde >= cfg.SEGURAR_MS) estado = 'pronto';
        } else if (estado === 'carregando' && (s.pressed || t - visto > cfg.PERDA_MS)) ocultar(); // pinça antes da hora: era outra coisa
      }
      const progresso = estado === 'pronto' ? 1 : estado === 'carregando' ? Math.min(1, (visto - desde) / cfg.SEGURAR_MS) : 0;
      return { estado, progresso, mao, acionar, consumidos };
    },
  };
}

// Calibração simples da pinça (opcional, pessoal, guardada no aparelho). Não mexe no padrão global.
// Mede a razão da pinça (gestures.js: pinchRatio) em duas fases: mão aberta mexendo naturalmente e pinça confortável
// segurada. Só aceita um limiar novo se nenhum quadro da mão aberta viraria clique com ele (falsos cliques = 0).
import { percentil } from './diagnostico.js';

export const CALIB = { ABERTA_S: 3, PINCA_S: 2, MIN_ABERTOS: 20, MIN_FECHADOS: 10, FOLGA_MIN: 0.12, PRESS_MIN: 0.15, PRESS_MAX: 0.6 };

// ratios por quadro → { ok, pressRatio, releaseGap, falsos, motivo }. pressFrames: quadros seguidos que fazem um clique.
export function calibrarPinca(abertos, fechados, { pressFrames = 2 } = {}) {
  const o = [...abertos].sort((a, b) => a - b), f = [...fechados].sort((a, b) => a - b);
  if (o.length < CALIB.MIN_ABERTOS || f.length < CALIB.MIN_FECHADOS) return { ok: false, motivo: 'poucos quadros com a mão vista: tente com mais luz e a mão inteira na câmera' };
  const abertoMin = percentil(o, 5), fechadoMax = percentil(f, 90), folga = abertoMin - fechadoMax;
  if (folga < CALIB.FOLGA_MIN) return { ok: false, folga, motivo: 'mão aberta e pinça ficaram parecidas demais: mantive o ajuste atual' };
  // fecha um pouco acima da pinça confortável; solta antes de a mão abrir de todo
  const pressRatio = Math.min(CALIB.PRESS_MAX, Math.max(CALIB.PRESS_MIN, fechadoMax + 0.25 * folga));
  const releaseGap = 0.35 * folga;
  // falsos cliques: trechos da fase aberta com pressFrames quadros seguidos abaixo do limiar novo
  let falsos = 0, seguidos = 0;
  for (const r of abertos) { seguidos = r < pressRatio ? seguidos + 1 : 0; if (seguidos === pressFrames) falsos++; }
  const res = { pressRatio: +pressRatio.toFixed(3), releaseGap: +releaseGap.toFixed(3), falsos, folga: +folga.toFixed(3), abertoMin, fechadoMax };
  return falsos ? { ok: false, ...res, motivo: `${falsos} falso(s) clique(s) com a mão aberta: mantive o ajuste atual` } : { ok: true, ...res };
}

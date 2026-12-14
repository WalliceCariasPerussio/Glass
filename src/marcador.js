// Detector da folha de referência do cômodo: o mesmo vídeo da câmera das mãos (nada de abrir outra câmera),
// reduzido a 640 px no lado maior, com o js-aruco2 (MIT, já usado em public/controles). Roda poucas vezes por
// segundo no próprio motor, só com a referência ligada. Devolve cantos (px), tamanho e a rotação do POSIT.
import aruco from 'js-aruco2';
import posit from 'js-aruco2/src/posit1.js';
import { SALA, medir } from './sala.js';

const LADO_MAX = 640;
export function criarMarcador() {
  const det = new aruco.AR.Detector({ maxHammingDistance: 2 }); // dicionário ARUCO_MIP_36h12 (o padrão)
  const c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
  // fonte: <video> ou <canvas>; focal: fração do lado maior (SALA.FOCAL ou calibrada); ladoM: lado do quadrado preto (m)
  // o quadro cru da câmera não vem espelhado (o espelho da câmera frontal é só no desenho da tela)
  function analisar(fonte, { focal = SALA.FOCAL, ladoM = SALA.LADO_MM / 1000 } = {}) {
    const fw = fonte.videoWidth ?? fonte.width, fh = fonte.videoHeight ?? fonte.height;
    if (!fw || !fh) return null;
    const k = Math.min(1, LADO_MAX / Math.max(fw, fh)), W = Math.round(fw * k), H = Math.round(fh * k);
    if (c.width !== W || c.height !== H) Object.assign(c, { width: W, height: H });
    ctx.drawImage(fonte, 0, 0, W, H);
    const m = det.detect(ctx.getImageData(0, 0, W, H)).find((x) => x.id === SALA.ID);
    if (!m) return null;
    const f = focal * Math.max(W, H);
    let rot = null;
    try { rot = new posit.POS.Posit(ladoM * 1000, f).pose(m.corners.map((p) => ({ x: p.x - W / 2, y: H / 2 - p.y }))).bestRotation; } catch { /* sem orientação: só posição */ }
    return { cantos: m.corners, W, H, rot, med: medir(m.corners, W, H, f, ladoM) };
  }
  // focal que faz a folha medir dist metros agora (calibração "a 1 m")
  function calibrar(fonte, { ladoM = SALA.LADO_MM / 1000, dist = 1 } = {}) {
    const r = analisar(fonte, { ladoM });
    return r ? (r.med.ladoPx * dist) / ladoM / Math.max(r.W, r.H) : null;
  }
  return { analisar, calibrar };
}

// folha para imprimir ou mostrar numa tela: SVG do marcador (com margem branca de 2 módulos)
export function svgMarcador(id = SALA.ID) {
  return new aruco.AR.Dictionary('ARUCO_MIP_36h12').generateSVG(id);
}

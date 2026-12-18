// Perfis ópticos do headset: o que fica entre a tela e o olho muda a janela de cada olho, o campo de visão e a distorção.
// - holokit: HoloKit caseiro (tela → espelho → lente Fresnel → vidro combinador → olho). Duas reflexões que se anulam,
//   então a imagem não é espelhada. Geometria vem do CAD (hardware/optica.json, gerado por holokit_caseiro.py).
// - vr-direto: visor de visão direta (tela → lente → olho), sem reflexão nenhuma e sem ver o mundo real (VR).
import holokit from '../hardware/optica.json' with { type: 'json' };

// VR Box: os números do Cardboard v1, o visor padrão do Cardboard SDK (lens_distortion.cc). Com eles o Hello Cardboard
// juntou as imagens e acertou o centro no VR Box do usuário (15/12/2026). Lentes a 60 mm, tela a 42 mm da lente, eixo
// 35 mm acima da bandeja menos 3 mm de borda, distorção 0,441/0,156. O Cardboard v1 para em 40° para cada lado, mas a
// lente do VR Box mostra mais (o usuário via cantos pretos, 16/12): 50°, ou até a borda da tela.
// (O visor de mão impresso, hardware/vr-provisorio/manual, não foi feito; o CAD dele continua gerando o próprio JSON.)

export const PERFIS = {
  holokit: { ...holokit, tipo: 'holokit', reflexoes: 2, distorcao: [0, 0], nome: 'HoloKit (espelho e vidro)' },
  'vr-direto': {
    tipo: 'vr-direto', reflexoes: 0, nome: 'VR Box (Cardboard v1)', ppi: 460, eixos_mm: 60, near_mm: 42, dist_imagem_mm: 1000,
    fov_max_graus: 50, eixo_base_mm: 35, borda_tela_mm: 3, distorcao: [0.441, 0.156],
    marca_mm: 0, // linha no meio da tela, como a do Cardboard: casa com o meio do visor
  },
};
// A densidade é do celular, não do visor: os perfis vêm com a do iPhone 15 Pro (460). Nenhuma API web dá os ppi reais,
// então a resolução física identifica o aparelho (no PC o celular manda a dele junto do estado).
// shortcut: só celulares já medidos (Galaxy A23: xDpi 403 pelo adb); outro aparelho cai nos 460, conferir na régua do 🩺.
const PPI = [[1080, 2408, 403], [1179, 2556, 460]];

// Campo no lado maior do vídeo da câmera que getUserMedia abre para facingMode 'environment' (nenhuma API web o dá).
// O Chrome do Galaxy A23 abre a ultra-angular (dumpsys media.camera: lente 1,3 mm, sensor 3,36 mm → 104,5°); o WebKit do
// iPhone abre a principal desde o iOS 16.4 (~67° na de 26 mm, ~72° na de 24 mm do 15 Pro).
// shortcut: todo Android = A23 e o resto 68°; outro Android medir (dumpsys) e pôr por aparelho, como os ppi
export const CAMPO_CAMERA = /Android/i.test(globalThis.navigator?.userAgent ?? '') ? 2 * Math.atan(3.3576 / 2 / 1.3) : (68 * Math.PI) / 180;
export const ppiDaTela = (w, h) => {
  const [a, b] = [w, h].sort((x, y) => x - y);
  // px CSS inteiros × dpr quebrado (A23: 857 × 2,8125 = 2410) erram uns px
  return PPI.find(([pa, pb]) => Math.abs(a - pa) < 5 && Math.abs(b - pb) < 5)?.[2];
};
const ppiDaqui = globalThis.screen && ppiDaTela(screen.width * devicePixelRatio, screen.height * devicePixelRatio);
export const perfil = (id) => {
  const p = PERFIS[id] ?? PERFIS.holokit;
  return ppiDaqui ? { ...p, ppi: ppiDaqui } : p;
};

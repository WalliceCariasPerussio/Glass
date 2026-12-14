// Perfis ópticos do headset: o que fica entre a tela e o olho muda a janela de cada olho, o campo de visão e a distorção.
// - holokit: HoloKit caseiro (tela → espelho → lente Fresnel → vidro combinador → olho). Duas reflexões que se anulam,
//   então a imagem não é espelhada. Geometria vem do CAD (hardware/optica.json, gerado por holokit_caseiro.py).
// - vr-direto: visor de visão direta (tela → lente → olho), sem reflexão nenhuma e sem ver o mundo real (VR).
import holokit from '../hardware/optica.json' with { type: 'json' };

// Visor de mão (plano B, hardware/vr-provisorio/manual/visor_vr_manual.py): o CAD gera este JSON com os mesmos números
// da peça impressa (tela a 43 mm da lente, centros a 64 mm, eixo a 35,3 mm da borda apoiada). Lente do anúncio: Ø 37 mm,
// 45 mm nominal, convexa para o celular; focal e espessura PROVISÓRIAS até medir (rode o CAD de novo com os valores).
import manual from '../hardware/vr-provisorio/manual/optica_vr_direto.json' with { type: 'json' };

export const PERFIS = {
  holokit: { ...holokit, tipo: 'holokit', reflexoes: 2, distorcao: [0, 0], nome: 'HoloKit (espelho e vidro)' },
  'vr-direto': { ...manual, nome: `VR direto (visor de mão)${manual.provisorio ? ' · provisório' : ''}` },
};
export const perfil = (id) => PERFIS[id] ?? PERFIS.holokit;

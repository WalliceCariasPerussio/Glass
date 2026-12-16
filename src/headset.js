// Geometria do estéreo do headset (pura, testável; perfis em src/perfis.js): onde fica a janela de cada olho na tela
// (px CSS, origem no canto inferior esquerdo, como o WebGL) e o frustum de cada olho (metros, no plano near).
// `optica` vem de hardware/optica.json, gerado junto com a peça impressa.
// alturaCss: só para o visor com campo máximo (a janela do olho vai até a borda de cima da tela).
// Cada olho também diz onde fica o eixo da lente (cx, cy): no visor de campo máximo a janela não é centrada nele.
export function headsetLayout(optica, larguraCss, dpr, ipd, alturaCss) {
  const pxmm = optica.ppi / 25.4 / dpr;
  // Visão direta (VR Box, Cardboard): as lentes de cada caixa ficam num lugar diferente, então quem ajusta o IPD até as
  // duas imagens virarem uma está achando a distância das lentes; o centro de cada imagem vai junto. No HoloKit a peça
  // impressa fixa as lentes e o IPD só desloca o frustum.
  const eixos = optica.reflexoes === 0 ? ipd * 1000 : optica.eixos_mm;
  const base = optica.eixo_base_mm - optica.borda_tela_mm; // eixo da lente acima da borda de baixo da tela (mm)
  // quanto cada olho vai a partir do eixo da lente (mm): [para fora, para dentro, para baixo, para cima]
  let ext;
  if (optica.fov_max_graus) { // VR Box: até onde a lente mostra fov_max_graus, sem passar da tela nem do meio dela
    const m = desfazerDistorcao(Math.tan((optica.fov_max_graus * Math.PI) / 180), optica.distorcao) * optica.near_mm;
    ext = [Math.min(m, (larguraCss / pxmm - eixos) / 2), Math.min(m, eixos / 2), Math.min(m, base), Math.min(m, (alturaCss ?? Infinity) / pxmm - base)];
  } else { // janela fixa centrada na lente (HoloKit); olhos juntos: imagens sem se sobrepor
    const vw = Math.min(optica.viewport_mm[0], eixos) / 2, vh = optica.viewport_mm[1] / 2;
    ext = [vw, vw, vh, vh];
  }
  // IPD diferente do eixo das lentes: frustum assimétrico. O olho fica s = (ipd - eixos)/2 fora do eixo e a imagem
  // virtual está a dist_imagem (1 m), não no plano near: o centro da imagem é visto a s/dist, que no near vale s·near/dist.
  const desloc = ((ipd * 1000 - eixos) / 2000) * (optica.near_mm / optica.dist_imagem_mm);
  const olhos = [-1, 1].map((lado) => {
    const [fora, dentro, baixo, cima] = ext, esq = lado < 0 ? fora : dentro, dir = lado < 0 ? dentro : fora;
    const cx = larguraCss / 2 + lado * (eixos / 2) * pxmm, cy = base * pxmm;
    return {
      x: cx - esq * pxmm, y: cy - baixo * pxmm, w: (esq + dir) * pxmm, h: (baixo + cima) * pxmm, cx, cy,
      posicao: (lado * ipd) / 2,
      frustum: [-esq / 1000 - lado * desloc, dir / 1000 - lado * desloc, cima / 1000, -baixo / 1000, optica.near_mm / 1000],
    };
  });
  // marca de alinhamento (linha que casa com o entalhe do berço): só no perfil que tem uma
  return { olhos, marca: optica.marca_mm == null ? null : { x: larguraCss / 2 + optica.marca_mm * pxmm, h: 12 * pxmm } };
}

// Distorção radial da lente (visor direto): um ponto da tela a r (tangente do ângulo, a partir do eixo da lente) é visto
// a r·(1 + k1·r² + k2·r⁴). Para a imagem parecer reta, o app mostra em r o que deveria estar em fator(r)·r.
export const fatorDistorcao = (r2, [k1 = 0, k2 = 0] = []) => 1 + k1 * r2 + k2 * r2 * r2;
// inverso (Newton): de onde na tela (r) sai o ângulo visto rv — para desenhar a grade de alinhamento já corrigida
export function desfazerDistorcao(rv, k) {
  let r = rv;
  for (let i = 0; i < 8; i++) {
    const f = r * fatorDistorcao(r * r, k) - rv, d = 1 + 3 * (k?.[0] ?? 0) * r * r + 5 * (k?.[1] ?? 0) * r ** 4;
    r -= f / d;
  }
  return r;
}

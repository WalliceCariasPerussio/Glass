// Geometria do estéreo do headset (pura, testável; perfis em src/perfis.js): onde fica a janela de cada olho na tela
// (px CSS, origem no canto inferior esquerdo, como o WebGL) e o frustum de cada olho (metros, no plano near).
// `optica` vem de hardware/optica.json, gerado junto com a peça impressa.
export function headsetLayout(optica, larguraCss, dpr, ipd) {
  const pxmm = optica.ppi / 25.4 / dpr;
  const [vw, vh] = optica.viewport_mm;
  const w = vw * pxmm, h = vh * pxmm;
  const y = (optica.eixo_base_mm - optica.borda_tela_mm - vh / 2) * pxmm;
  // IPD diferente do eixo das lentes: frustum assimétrico. O olho fica s = (ipd - eixos)/2 fora do eixo e a imagem
  // virtual está a dist_imagem (1 m), não no plano near: o centro da imagem é visto a s/dist, que no near vale s·near/dist.
  const desloc = ((ipd * 1000 - optica.eixos_mm) / 2000) * (optica.near_mm / optica.dist_imagem_mm);
  const olhos = [-1, 1].map((lado) => ({
    x: larguraCss / 2 + lado * (optica.eixos_mm / 2) * pxmm - w / 2, y, w, h,
    posicao: (lado * ipd) / 2,
    frustum: [-vw / 2000 - lado * desloc, vw / 2000 - lado * desloc, vh / 2000, -vh / 2000, optica.near_mm / 1000],
  }));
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

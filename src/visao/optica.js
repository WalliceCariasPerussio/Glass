// Modelo óptico da pré-correção (puro, sem DOM). Testes: tests/visao.test.js. O mesmo modelo, em Python, está em
// scripts/visao-comparar.py (comparação dos algoritmos no PC).
//
// Escala: no VR Box com o A23 cada pixel cobre ~0,08° (≈ 12 px/grau). Nessa escala o borrão do desfoque é geométrico:
// o disco de Airy (1,22·λ/pupila ≈ 0,01° com 4 mm) é 8× menor que um pixel. Então a PSF é o desenho dos raios que saem
// da pupila: a frente de onda tem os termos de Zernike de 2ª ordem (desfoque c20, astigmatismo c22 e c2-2) e o raio que
// passa no ponto ρ da pupila chega à retina desviado de ∇W(ρ), que é linear em ρ: P·ρ, com P a matriz de potência
// [[M + J0, J45], [J45, M − J0]] (vetor de potência de Thibos). Aqui M, J0 e J45 vêm em px de raio de borrão na tela,
// não em dioptrias: o exame acha o borrão que parece certo, não mede o grau.

export const PUPILA_MM = 4;
export const RAIO_MAX = 7; // maior núcleo: 15×15 (os 225 pesos vão em uniforms do shader)

// Aberração cromática longitudinal (olho cromático de Thibos et al., 1992): erro refrativo em D para λ em nm.
export const rxCromatico = (nm) => 1.68524 - 633.46 / (nm - 214.102);
// shortcut: comprimento de onda dominante de um LCD comum; trocar pelo espectro medido da tela do A23 se houver
export const PRIMARIAS_NM = [610, 545, 450];
// quanto cada canal fica mais "míope" que o verde, em D: R −0,31, G 0, B +0,77
export const LCA_D = PRIMARIAS_NM.map((nm) => rxCromatico(PRIMARIAS_NM[1]) - rxCromatico(nm));
// raio do borrão (px) por dioptria: o raio da pupila (m) vezes D dá o ângulo (rad)
export const pxPorDioptria = (pupilaMm, pxPorGrau) => (pupilaMm / 2000) * (180 / Math.PI) * pxPorGrau;

// s = desfoque (equivalente esférico), c = cilindro, eixo em graus (anti-horário a partir da horizontal, y para cima
// como no WebGL). Ao longo do eixo o borrão tem raio s + c/2; na perpendicular, s − c/2.
export function matrizPotencia(s, c, eixo) {
  const a = (2 * eixo * Math.PI) / 180;
  return [s + (c / 2) * Math.cos(a), (c / 2) * Math.sin(a), s - (c / 2) * Math.cos(a)]; // [a, b(=c), d]
}

// PSF geométrica n×n (soma 1, centro no meio): pupila amostrada em grade, cada raio cai em P·ρ e é espalhado
// bilinearmente nos 4 pixels vizinhos. Peso de Stiles–Crawford 10^(−0,05·r²) (r em mm na pupila).
export function psf({ s = 0, c = 0, eixo = 0 }, { pupilaMm = PUPILA_MM, amostras = 48 } = {}) {
  const [a, b, d] = matrizPotencia(s, c, eixo);
  const R = Math.ceil(Math.abs(s) + Math.abs(c) / 2) + 1, n = 2 * R + 1, w = new Float64Array(n * n);
  for (let i = 0; i < amostras; i++) for (let j = 0; j < amostras; j++) {
    const x = ((i + 0.5) / amostras) * 2 - 1, y = ((j + 0.5) / amostras) * 2 - 1, r2 = x * x + y * y;
    if (r2 > 1) continue;
    const peso = 10 ** (-0.05 * r2 * (pupilaMm / 2) ** 2);
    const u = a * x + b * y + R, v = b * x + d * y + R;
    const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0, k = v0 * n + u0;
    w[k] += peso * (1 - fu) * (1 - fv); w[k + 1] += peso * fu * (1 - fv);
    w[k + n] += peso * (1 - fu) * fv; w[k + n + 1] += peso * fu * fv;
  }
  return normalizar({ n, w });
}

function normalizar(k) {
  const soma = k.w.reduce((x, y) => x + y, 0);
  for (let i = 0; i < k.w.length; i++) k.w[i] /= soma;
  return k;
}

// Inverso regularizado (Wiener/Tikhonov) já no tamanho que o shader usa: o melhor núcleo k de (2r+1)² para
// min ‖P∗k − δ‖² + λ‖k‖². Equações normais: (autocorrelação de P + λI)·k = P invertida; Cholesky (225 incógnitas, ~2 ms).
// Calcular por FFT e recortar depois deixava o rabo do inverso de fora e, com λ baixo, piorava a imagem.
export function wiener(p, lambda, r) {
  const n = 2 * r + 1, N = n * n, R = (p.n - 1) / 2;
  const P = (x, y) => (Math.abs(x) <= R && Math.abs(y) <= R ? p.w[(y + R) * p.n + x + R] : 0);
  const auto = new Map(), A = new Float64Array(N * N), k = new Float64Array(N);
  const ac = (dx, dy) => {
    const ch = dx * 1000 + dy;
    if (!auto.has(ch)) { let v = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) v += P(x, y) * P(x + dx, y + dy); auto.set(ch, v); }
    return auto.get(ch);
  };
  for (let i = 0; i < N; i++) {
    const xi = (i % n) - r, yi = Math.floor(i / n) - r;
    k[i] = P(-xi, -yi);
    for (let j = 0; j <= i; j++) A[i * N + j] = ac(xi - (j % n) + r, yi - Math.floor(j / n) + r) + (i === j ? lambda : 0);
  }
  for (let j = 0; j < N; j++) { // Cholesky no triângulo de baixo
    let d = A[j * N + j];
    for (let q = 0; q < j; q++) d -= A[j * N + q] ** 2;
    A[j * N + j] = d = Math.sqrt(d);
    for (let i = j + 1; i < N; i++) {
      let t = A[i * N + j];
      for (let q = 0; q < j; q++) t -= A[i * N + q] * A[j * N + q];
      A[i * N + j] = t / d;
    }
  }
  for (let i = 0; i < N; i++) { let t = k[i]; for (let q = 0; q < i; q++) t -= A[i * N + q] * k[q]; k[i] = t / A[i * N + i]; }
  for (let i = N - 1; i >= 0; i--) { let t = k[i]; for (let q = i + 1; q < N; q++) t -= A[q * N + i] * k[q]; k[i] = t / A[i * N + i]; }
  k[(N - 1) / 2] += 1 - k.reduce((x, y) => x + y, 0); // ganho 1 no fundo liso (somar no centro não explode como dividir)
  return { n, w: k };
}

// Nitidez convencional (máscara de desfoque), a linha de base que NÃO é correção óptica: δ + q·(δ − gaussiana σ).
export function nitidez(q, sigma) {
  const r = Math.min(RAIO_MAX, Math.ceil(2.5 * sigma)), n = 2 * r + 1, w = new Float64Array(n * n);
  let soma = 0;
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) soma += w[(y + r) * n + x + r] = Math.exp(-(x * x + y * y) / (2 * sigma * sigma));
  for (let i = 0; i < w.length; i++) w[i] = (-q * w[i]) / soma;
  w[r * n + r] += 1 + q;
  return { n, w };
}

// Regularização a partir da "força" (0 = suave, 1 = agressiva): λ de 0,32 a 0,03. Na comparação do PC
// (docs/visao/comparacao.md) o Wiener só ajudou com λ ≳ 0,1 (com 0,006 fez halos e recortes) e a otimização com
// restrição quase não mudou com λ: nela quem decide é o contraste.
export const lambdaDe = (forca) => 10 ** (-0.5 - forca);

// Núcleos do olho, um por canal (R, G, B), num só n×n. modo: original | nitidez | wiener | otimizado (PSF para a
// otimização com restrição de faixa, que roda no shader). lca: −1, 0 ou 1 (sinal da aberração cromática aplicada).
export function nucleos(o, { pupilaMm = PUPILA_MM, pxPorGrau = 12 } = {}) {
  const k = pxPorDioptria(pupilaMm, pxPorGrau);
  // s + c/2 ≤ 6 px garante PSF de até 15×15 (225 pesos cabem nos uniforms do shader); além disso a correção já não ajuda
  const sCanal = (dd) => Math.max(-6, Math.min(6 - Math.abs(o.c) / 2, o.s + (o.lca ?? 0) * dd * k));
  const psfs = () => LCA_D.map((dd) => psf({ s: sCanal(dd), c: Math.min(Math.abs(o.c), 4), eixo: o.eixo }, { pupilaMm }));
  let canais;
  if (o.modo === 'wiener') {
    // 9×9 no máximo: no Adreno 610 cada amostra custa ~0,5 ms por olho; o núcleo finito ótimo quase não perde com isso
    const ps = psfs(), r = Math.min(4, Math.ceil(1.5 * Math.max(...ps.map((p) => (p.n - 3) / 2))) + 1);
    canais = ps.map((p) => wiener(p, lambdaDe(o.forca), r));
  } else if (o.modo === 'nitidez') canais = [0, 1, 2].map(() => nitidez(o.nitidez, Math.max(0.7, 0.6 * Math.abs(o.s) + 0.3 * o.c)));
  else if (o.modo === 'otimizado') canais = psfs();
  else canais = [0, 1, 2].map(() => ({ n: 1, w: [1] }));
  return juntar(canais);
}

// três núcleos (tamanhos diferentes) num RGB n×n; `negativos` = maior soma dos pesos negativos (quanto pode estourar)
function juntar(canais) {
  const n = Math.max(...canais.map((k) => k.n)), r = (n - 1) / 2, rgb = new Float32Array(n * n * 3);
  let negativos = 0;
  canais.forEach((k, ch) => {
    const o = r - (k.n - 1) / 2;
    let neg = 0;
    for (let y = 0; y < k.n; y++) for (let x = 0; x < k.n; x++) {
      const v = k.w[y * k.n + x];
      rgb[((y + o) * n + x + o) * 3 + ch] = v;
      if (v < 0) neg -= v;
    }
    negativos = Math.max(negativos, neg);
  });
  return { n, rgb, negativos };
}

// Pontos de Zernike ↔ parâmetros (para o relatório; coeficientes em µm, pupila em mm, potência em D):
// M = −4√3·c20/r², J0 = −2√6·c22/r², J45 = −2√6·c2-2/r² (r = raio da pupila em mm).
export const zernikeDeDioptrias = ({ M, J0, J45 }, pupilaMm) => {
  const r2 = (pupilaMm / 2) ** 2;
  return { c20: (-M * r2) / (4 * Math.sqrt(3)), c22: (-J0 * r2) / (2 * Math.sqrt(6)), c2m2: (-J45 * r2) / (2 * Math.sqrt(6)) };
};

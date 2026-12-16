"""Comparação dos algoritmos de pré-correção no PC. Rodar: python scripts/visao-comparar.py (~1 min, só numpy/scipy/Pillow).

Mesmo modelo de src/visao/optica.js (se mudar lá, mude aqui): PSF geométrica pela matriz de potência (Zernike de 2ª
ordem) com peso de Stiles–Crawford, LCA de Thibos (primárias 610/545/450 nm), Wiener em grade 64 recortado em
RAIO_MAX=7, nitidez convencional e lambdaDe. Tudo em luz linear; a retina simulada é P∗d canal a canal.
Saída: docs/visao/comparacao.md e docs/visao/comparacao.png.
"""
import math
import time
import unicodedata
from pathlib import Path

import numpy as np
from scipy import fft
from scipy.ndimage import gaussian_filter
from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / 'docs' / 'visao'
PUPILA_MM, RAIO_MAX, PX_POR_GRAU, LADO, BORDA = 4.0, 7, 12.1, 256, 16

# ---------- modelo (porta de src/visao/optica.js) ----------
rx = lambda nm: 1.68524 - 633.46 / (nm - 214.102)  # olho cromático de Thibos et al. 1992, D
PRIMARIAS = [610, 545, 450]
LCA_D = [rx(PRIMARIAS[1]) - rx(nm) for nm in PRIMARIAS]
px_por_dioptria = lambda pupila, ppg: (pupila / 2000) * (180 / math.pi) * ppg
lambda_de = lambda forca: 10 ** (-0.5 - forca)  # mesmo mapeamento do optica.js (λ de 0,32 a 0,03)


def matriz(s, c, eixo):
    a = 2 * math.radians(eixo)
    return s + c / 2 * math.cos(a), c / 2 * math.sin(a), s - c / 2 * math.cos(a)


def psf(s, c=0.0, eixo=0.0, pupila=PUPILA_MM, amostras=48):
    a, b, d = matriz(s, c, eixo)
    R = math.ceil(abs(s) + abs(c) / 2) + 1
    n = 2 * R + 1
    w = np.zeros((n, n))
    g = ((np.arange(amostras) + 0.5) / amostras) * 2 - 1
    x, y = np.meshgrid(g, g, indexing='ij')
    m = x * x + y * y <= 1
    x, y = x[m], y[m]
    peso = 10 ** (-0.05 * (x * x + y * y) * (pupila / 2) ** 2)
    u, v = a * x + b * y + R, b * x + d * y + R
    u0, v0 = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = u - u0, v - v0
    for dv, du, k in ((0, 0, (1 - fu) * (1 - fv)), (0, 1, fu * (1 - fv)), (1, 0, (1 - fu) * fv), (1, 1, fu * fv)):
        np.add.at(w, (v0 + dv, u0 + du), peso * k)
    return w / w.sum()


def wiener(p, lam, r):
    """Mesmo núcleo do JS: o melhor k de (2r+1)² para min ‖P∗k − δ‖² + λ‖k‖² (equações normais), ganho 1 no centro."""
    n, R = 2 * r + 1, (p.shape[0] - 1) // 2
    big = np.zeros((2 * (R + n) + 1,) * 2)
    c0 = R + n
    big[c0 - R:c0 + R + 1, c0 - R:c0 + R + 1] = p
    # autocorrelação de P em todos os deslocamentos possíveis entre dois taps do núcleo
    F = np.fft.fft2(big)
    ac = np.real(np.fft.ifft2(F * np.conj(F)))
    ys, xs = np.divmod(np.arange(n * n), n)
    dy, dx = ys[:, None] - ys[None, :], xs[:, None] - xs[None, :]
    A = ac[dy % big.shape[0], dx % big.shape[1]] + lam * np.eye(n * n)
    b = big[c0 - (ys - r), c0 - (xs - r)]
    k = np.linalg.solve(A, b)
    k[(n * n - 1) // 2] += 1 - k.sum()
    return k.reshape(n, n)


def nitidez(q, sigma):
    r = min(RAIO_MAX, math.ceil(2.5 * sigma))
    g = np.arange(-r, r + 1)
    G = np.exp(-(g[:, None] ** 2 + g[None, :] ** 2) / (2 * sigma * sigma))
    w = -q * G / G.sum()
    w[r, r] += 1 + q
    return w


def psfs_rgb(s, c, eixo, lca=1):
    k = px_por_dioptria(PUPILA_MM, PX_POR_GRAU)
    return [psf(s + lca * dd * k, c, eixo) for dd in LCA_D]


def raio_wiener(ps):  # mesmo tamanho de nucleos() no JS: até 9×9 (custo no Adreno 610)
    return min(4, math.ceil(1.5 * max((p.shape[0] - 3) / 2 for p in ps)) + 1)


# ---------- convolução circular por FFT (imagem já com borda espelhada) ----------
def otf(nucleos, forma):
    O = []
    for k in nucleos:
        big = np.zeros(forma)
        r = (k.shape[0] - 1) // 2
        big[np.ix_((np.arange(k.shape[0]) - r) % forma[0], (np.arange(k.shape[1]) - r) % forma[1])] = k
        O.append(fft.rfft2(big))
    return np.stack(O)


def conv(img, O):
    return fft.irfft2(fft.rfft2(img, workers=-1) * O, s=img.shape[-2:], workers=-1)


# ---------- algoritmos: recebem o alvo t (3,H,W) linear, devolvem (exibido, fração recortada) ----------
def recortado(x):  # folga de 1e-3: a FFT deixa ruído de 1e-16 em volta de 0 e 1
    return float(np.mean((x < -1e-3) | (x > 1 + 1e-3)))


def alg_nitidez(t, ctx):
    d = conv(t, otf([nitidez(1.0, ctx['sigma_nitidez'])] * 3, t.shape[-2:]))
    return np.clip(d, 0, 1), recortado(d)


def alg_wiener(a, forca=0.6):
    def f(t, ctx):
        tp, ps = 0.5 + a * (t - 0.5), ctx['ps']
        d = conv(tp, otf([wiener(p, lambda_de(forca), raio_wiener(ps)) for p in ps], t.shape[-2:]))
        return np.clip(d, 0, 1), recortado(d)
    return f


def alg_pgd(it, a=0.8, forca=0.6):
    def f(t, ctx):
        lam = lambda_de(forca)
        mu, P, tp = 1.9 / (1 + lam), ctx['P'], 0.5 + a * (t - 0.5)
        d = tp.copy()
        for _ in range(it):
            res = conv(d, P) - tp
            d = np.clip(d - mu * (conv(res, P) + lam * (d - tp)), 0, 1)
        e = 1e-6  # caixa ativa onde o alvo não estava no limite
        return d, float(np.mean(((d <= e) & (tp > e)) | ((d >= 1 - e) & (tp < 1 - e))))
    return f


# Porta do otimizador do ChromaCorrect (Güzel, Beyazian, Chakravarthula, Akşit 2023; github.com/complight/ChromaCorrect,
# licença MIT, © 2023 Computational Light Laboratory): Adam (lr 0,01) sobre clamp(x, 0, 1), perda MSE entre min-max(P∗d)
# e min-max(alvo). Diferença: PSF por primária RGB (nosso modelo) em vez do núcleo 4D primária→LMS deles; gradiente
# analítico no lugar do autograd do PyTorch.
def alg_chroma(it=300, lr=0.01):
    def f(t, ctx):
        P, x = ctx['P'], t.copy()
        m, v, b1, b2 = np.zeros_like(x), np.zeros_like(x), 0.9, 0.999
        nt = (t - t.min()) / (t.max() - t.min())
        for k in range(1, it + 1):
            y = conv(np.clip(x, 0, 1), P)
            lo, hi = y.min(), y.max()
            D = hi - lo
            n = (y - lo) / D
            gn = 2 * (n - nt) / n.size
            s1, s2 = gn.sum(), (gn * n).sum()
            gy = gn / D
            gy.flat[np.argmin(y)] += (s2 - s1) / D
            gy.flat[np.argmax(y)] -= s2 / D
            g = conv(gy, P) * ((x >= 0) & (x <= 1))
            m = b1 * m + (1 - b1) * g
            v = b2 * v + (1 - b2) * g * g
            x -= lr * (m / (1 - b1 ** k)) / (np.sqrt(v / (1 - b2 ** k)) + 1e-8)
        d = np.clip(x, 0, 1)
        return d, float(np.mean((d <= 1e-6) | (d >= 1 - 1e-6)) - np.mean((t <= 1e-6) | (t >= 1 - 1e-6)))
    return f


PADRAO = [
    ('original', lambda t, ctx: (t, 0.0)),
    ('nitidez convencional q=1', alg_nitidez),
    ('Wiener + recorte (a=1)', alg_wiener(1.0)),
    ('Wiener, contraste 0,8', alg_wiener(0.8)),
    ('Wiener, contraste 0,6', alg_wiener(0.6)),
    ('PGD-10 (a=0,8)', alg_pgd(10)),
    ('PGD-30 (a=0,8)', alg_pgd(30)),
    ('PGD-300 (referência)', alg_pgd(300)),
    ('estilo ChromaCorrect (Adam-300)', alg_chroma()),
]
VARREDURA = [
    ('Wiener força 0 (λ=0,32), contraste 0,8', alg_wiener(0.8, forca=0)),
    ('Wiener força 0,3 (λ=0,16), contraste 0,8', alg_wiener(0.8, forca=0.3)),
    ('Wiener força 1 (λ=0,03), contraste 0,8', alg_wiener(0.8, forca=1)),
    ('PGD-30 força 0,3', alg_pgd(30, forca=0.3)),
    ('PGD-30 força 0,9', alg_pgd(30, forca=0.9)),
    ('PGD-30 contraste 1,0', alg_pgd(30, a=1.0)),
    ('PGD-30 contraste 0,6', alg_pgd(30, a=0.6)),
]
CONDICOES = [('s=1', 1, 0, 0), ('s=2', 2, 0, 0), ('s=3', 3, 0, 0), ('s=4,5', 4.5, 0, 0), ('astig s=2 c=2 eixo 30°', 2, 2, 30)]


# ---------- cor e métricas ----------
def lin(x):
    return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - 0.055)


lum = lambda im: 0.2126 * im[0] + 0.7152 * im[1] + 0.0722 * im[2]


def ssim(a, b):
    g = lambda x: gaussian_filter(x, 1.5)
    ma, mb = g(a), g(b)
    va, vb, cab = g(a * a) - ma * ma, g(b * b) - mb * mb, g(a * b) - ma * mb
    c1, c2 = 0.01 ** 2, 0.03 ** 2
    return float(np.mean(((2 * ma * mb + c1) * (2 * cab + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2))))


def metricas(ret, t):
    yr, yt = lum(ret), lum(t)
    A = np.stack([yr.ravel(), np.ones(yr.size)], 1)
    alfa, beta = np.linalg.lstsq(A, yt.ravel(), rcond=None)[0]
    return {
        'ssim': ssim(srgb(yr), srgb(yt)),
        'afim': ssim(srgb(alfa * yr + beta), srgb(yt)),
        'contraste': float(yr.std() / yt.std()),
    }


# ---------- imagens de teste (sRGB 0..1, 3×256×256) ----------
def quadro_texto():
    im = Image.new('L', (LADO, LADO), 255)
    dr = ImageDraw.Draw(im)
    y = 4
    for tam, txt in ((30, 'VISAO 3'), (22, 'Nitidez agora'), (16, 'O rato roeu a roupa'), (12, 'de Roma; texto com 12 px'),
                     (10, 'letras pequenas de 10 px aqui'), (8, 'oito pixels: ainda da para ler?'), (7, 'sete pixels, a menor linha')):
        dr.text((4, y), txt, fill=0, font=ImageFont.load_default(tam))
        y += int(tam * 1.35) + 4
    return np.repeat(np.asarray(im, float)[None] / 255, 3, 0)


def padrao_linhas():
    im = Image.new('L', (LADO, LADO), 255)
    dr = ImageDraw.Draw(im)
    h = LADO // 2
    for i in range(0, h, 6):
        dr.rectangle((4, i + 2, h - 4, i + 3), fill=0)  # horizontais
        dr.rectangle((h + i + 2, 4, h + i + 3, h - 4), fill=0)  # verticais
    for i in range(-h, h, 8):
        dr.line((i, h, i + h, LADO), fill=0, width=2)  # diagonais
    cx = cy = h + h // 2
    for k in range(18):  # estrela de Siemens, 36 raios
        a0, a1 = k * math.pi / 9, k * math.pi / 9 + math.pi / 18
        dr.polygon([(cx, cy), (cx + 60 * math.cos(a0), cy + 60 * math.sin(a0)), (cx + 60 * math.cos(a1), cy + 60 * math.sin(a1))], fill=0)
    return np.repeat(np.asarray(im, float)[None] / 255, 3, 0)


def foto():
    im = Image.open(RAIZ / 'public/mundos/shanghai_bund.jpg').convert('RGB').resize((1024, 512), Image.LANCZOS)
    return np.asarray(im.crop((384, 128, 384 + LADO, 128 + LADO)), float).transpose(2, 0, 1) / 255


# ---------- verificação do gerador de PSF do ChromaCorrect (portado em numpy, sem rodar o código deles) ----------
def ee80(p, grau_por_px):
    yy, xx = np.indices(p.shape)
    cy, cx = (p * yy).sum(), (p * xx).sum()
    r = np.hypot(yy - cy, xx - cx).ravel()
    o = np.argsort(r)
    return float(r[o][np.searchsorted(np.cumsum(p.ravel()[o]), 0.8)] * grau_por_px)


def psf_fourier(N, graus, pupila, D, lam_nm, normalizar_na_pupila):
    c4 = D * pupila ** 2 / (16 * math.sqrt(3))  # µm, set_sphero_cylindrical_coefficients
    pr = math.ceil(1e6 * graus * pupila * (math.pi / 180) / lam_nm / 2)  # calculate_pupil_samples / 2
    gm = np.linspace(-1, 1, 2 * pr)
    Ym, Xm = np.meshgrid(gm, gm, indexing='ij')
    mask = np.zeros((N, N))
    mask[N // 2 - pr + 1:N // 2 + pr + 1, N // 2 - pr + 1:N // 2 + pr + 1] = np.hypot(Xm, Ym) <= 1
    if normalizar_na_pupila:  # ρ = 1 na borda da pupila (o certo)
        rho = np.zeros((N, N))
        rho[N // 2 - pr + 1:N // 2 + pr + 1, N // 2 - pr + 1:N // 2 + pr + 1] = np.hypot(Xm, Ym)
    else:  # como generate_zernike_polar: linspace(-1, 1, N) na grade inteira
        g = np.linspace(-1, 1, N)
        Y, X = np.meshgrid(g, g, indexing='ij')
        rho = np.hypot(X, Y)
    Z = math.sqrt(3) * (2 * rho ** 2 - 1)
    gpf = mask * np.exp(1j * 2 * np.pi * 1e3 / lam_nm * c4 * Z)
    p = np.abs(np.fft.ifftshift(np.fft.fft2(np.fft.fftshift(gpf)))) ** 2
    return p / p.sum(), pr


def checar_chromacorrect():
    D, pupila, lam = -2.0, 6.0, 555
    deles, pr = psf_fourier(256, 0.45, pupila, D, lam, False)
    certo, _ = psf_fourier(1024, 1.5, pupila, D, lam, True)  # campo maior: o disco de −2 D (0,69°) não cabe em 0,45°
    geo = math.sqrt(0.8) * abs(D) * (pupila / 2000) * 180 / math.pi  # disco uniforme: EE80 = √0,8·R
    fator = (pr / 127.5) ** 2  # ρ da grade inteira na borda da pupila, ao quadrado
    return {
        'deles': ee80(deles, 0.45 / 256), 'certo': ee80(certo, 1.5 / 1024), 'geo': geo,
        'fator': fator, 'D_efetivo': D * fator, 'geo_efetivo': math.sqrt(0.8) * abs(D * fator) * (pupila / 2000) * 180 / math.pi,
    }


# ---------- execução ----------
def rodar():
    imagens = {'texto': quadro_texto(), 'linhas': padrao_linhas(), 'foto': foto()}
    res, mostra = {}, {}
    for nome_c, s, c, eixo in CONDICOES:
        ps = psfs_rgb(s, c, eixo)
        for nome_i, img in imagens.items():
            t = lin(np.pad(img, ((0, 0), (BORDA, BORDA), (BORDA, BORDA)), mode='symmetric'))
            forma = t.shape[-2:]
            ctx = {'P': otf(ps, forma), 'ps': ps,
                   'sigma_nitidez': max(0.7, 0.6 * abs(s) + 0.3 * c)}
            corte = (slice(None), slice(BORDA, -BORDA), slice(BORDA, -BORDA))
            for nome_a, alg in PADRAO + VARREDURA:
                t0 = time.perf_counter()
                d, rec = alg(t, ctx)
                ms = (time.perf_counter() - t0) * 1000
                ret = conv(d, ctx['P'])
                m = metricas(ret[corte], t[corte])
                res[(nome_c, nome_i, nome_a)] = {**m, 'rec': rec * 100, 'ms': ms}
                if nome_i == 'texto' and nome_c in ('s=2', 's=3') and any(nome_a == n for n, _ in PADRAO):
                    mostra[(nome_c, nome_a)] = (srgb(d[corte]), srgb(ret[corte]))
    return res, mostra


def montagem(mostra):
    T, ROT = 192, 230
    nomes = [n for n, _ in PADRAO]
    im = Image.new('RGB', (ROT + 4 * T + 3 * 4, 28 + len(nomes) * (T + 4)), 'white')
    dr = ImageDraw.Draw(im)
    f = ImageFont.load_default(14)
    for j, cab in enumerate(['s=2 exibido', 's=2 retina simulada', 's=3 exibido', 's=3 retina simulada']):
        dr.text((ROT + j * (T + 4) + 4, 6), cab, fill='black', font=f)
    for i, n in enumerate(nomes):
        y = 28 + i * (T + 4)
        dr.text((4, y + T // 2 - 8), unicodedata.normalize('NFKD', n).encode('ascii', 'ignore').decode(), fill='black', font=f)  # fonte padrão sem acentos
        for j, (cond, k) in enumerate((('s=2', 0), ('s=2', 1), ('s=3', 0), ('s=3', 1))):
            a = (mostra[(cond, n)][k][:, :T, :T].transpose(1, 2, 0) * 255).round().astype(np.uint8)
            im.paste(Image.fromarray(a), (ROT + j * (T + 4), y))
    im.save(SAIDA / 'comparacao.png', optimize=True)


def relatorio(res, chk, segundos):
    imgs = ['texto', 'linhas', 'foto']
    L = ['# Comparação dos algoritmos de pré-correção', '',
         f'Gerado por `python scripts/visao-comparar.py` em {segundos:.0f} s. Retina SIMULADA com o modelo de '
         '`src/visao/optica.js` (PSF geométrica por canal, LCA ligada, pupila 4 mm, 12,1 px/grau, luz linear). '
         'Nada aqui foi medido num olho ou numa câmera.', '',
         '- **SSIM**: retina simulada contra o alvo, luminância sRGB, sem normalizar (perda de contraste conta como erro).',
         '- **SSIM afim**: igual, depois do melhor ajuste linear de brilho/contraste. Mede só estrutura (nitidez das bordas).',
         '- **contraste**: desvio-padrão da luminância na retina ÷ no alvo (1 = contraste inteiro).',
         '- **recorte %**: valores que o algoritmo quis pôr fora de [0, 1] (Wiener, nitidez) ou que ficaram presos no limite '
         'da caixa onde o alvo não estava (PGD); no estilo ChromaCorrect, pixels no limite a mais que no alvo.',
         '- **ms**: tempo no Ryzen 7 9800X3D com numpy (CPU), imagem 288×288; não é o tempo do celular.', '']
    for nome_c, *_ in CONDICOES:
        L += [f'## {nome_c}', '', '| algoritmo | SSIM texto / linhas / foto | SSIM afim texto / linhas / foto | contraste | recorte % | ms |',
              '|---|---|---|---|---|---|']
        orig = {i: res[(nome_c, i, 'original')]['afim'] for i in imgs}
        for nome_a, _ in PADRAO + VARREDURA:
            r = [res[(nome_c, i, nome_a)] for i in imgs]
            L.append(f"| {nome_a} | {' / '.join(f'{x['ssim']:.3f}' for x in r)} | {' / '.join(f'{x['afim']:.3f}' for x in r)} | "
                     f"{np.mean([x['contraste'] for x in r]):.2f} | {np.mean([x['rec'] for x in r]):.1f} | {np.mean([x['ms'] for x in r]):.0f} |")
        L.append('')
        ref = {i: max(res[(nome_c, i, 'PGD-300 (referência)')]['afim'], res[(nome_c, i, 'estilo ChromaCorrect (Adam-300)')]['afim']) for i in imgs}
        for n in ('PGD-10 (a=0,8)', 'PGD-30 (a=0,8)', 'Wiener, contraste 0,8'):
            fr = [(res[(nome_c, i, n)]['afim'] - orig[i]) / max(ref[i] - orig[i], 1e-9) for i in imgs]
            L.append(f'- {n} alcança {", ".join(f"{100 * x:.0f}%" for x in fr)} (texto, linhas, foto) do ganho de SSIM afim da melhor referência.')
        L.append('')
    L += ['## Verificação: gerador de PSF do ChromaCorrect', '',
          'Portei em numpy `optical_aberration_generator` + `zernike_polynomial_generator` (−2 D, pupila 6 mm, 555 nm, '
          'imagem 256 px, campo 0,45°) e medi o raio de 80% da energia (EE80) em volta do centroide:', '',
          f"- PSF como no código deles: EE80 = {chk['deles']:.3f}°",
          f"- mesma óptica de Fourier com o Zernike normalizado na pupila (campo 1,5°, 1024 px): EE80 = {chk['certo']:.3f}°",
          f"- esperado pela óptica geométrica para −2 D: EE80 = {chk['geo']:.3f}°",
          f"- esperado para o desfoque encolhido pelo fator (ρ da grade na borda da pupila)² = {chk['fator']:.3f}, ou seja "
          f"{chk['D_efetivo']:.2f} D: EE80 geométrico = {chk['geo_efetivo']:.3f}° (a difração soma um pouco)", '']
    return L + conclusao(res, chk)


def conclusao(res, chk):
    g = lambda c, i, a, k='afim': res[(c, i, a)][k]
    imgs, P30, P10, W, W0 = ('texto', 'linhas', 'foto'), 'PGD-30 (a=0,8)', 'PGD-10 (a=0,8)', 'Wiener, contraste 0,8', 'Wiener força 0 (λ=0,32), contraste 0,8'
    CC, NIT, O = 'estilo ChromaCorrect (Adam-300)', 'nitidez convencional q=1', 'original'
    WF = 'Wiener força 1 (λ=0,03), contraste 0,8'

    def fracao(a, c, i):
        ref = max(g(c, i, 'PGD-300 (referência)'), g(c, i, CC))
        return 100 * (g(c, i, a) - g(c, i, O)) / max(ref - g(c, i, O), 1e-9)
    tl = [fracao(P30, c, i) for c in ('s=1', 's=2', 's=3') for i in ('texto', 'linhas')]
    tl10 = [fracao(P10, c, i) for c in ('s=1', 's=2', 's=3') for i in ('texto', 'linhas')]
    forca = max(abs(g(c, i, 'PGD-30 força 0,3') - g(c, i, 'PGD-30 força 0,9')) for c, *_ in CONDICOES for i in imgs)
    w0_ok = all(g(c, i, W) > g(c, i, O) + 0.005 for c in ('s=1', 's=2') for i in ('texto', 'linhas'))
    cont = lambda a, c='s=2': np.mean([g(c, i, a, 'contraste') for i in imgs])
    rec = lambda a, c='s=2': np.mean([res[(c, i, a)]['rec'] for i in imgs])
    L = ['## Conclusão (simulação)', '',
         f"1. **Conteúdo parado (texto, padrões, foto): PGD com restrição de caixa**, contraste 0,8, força 0,6, 30 iterações. "
         f"No s=2 o SSIM afim do texto vai de {g('s=2', 'texto', O):.3f} para {g('s=2', 'texto', P30):.3f}, o das linhas de "
         f"{g('s=2', 'linhas', O):.3f} para {g('s=2', 'linhas', P30):.3f} e o da foto de {g('s=2', 'foto', O):.3f} para "
         f"{g('s=2', 'foto', P30):.3f}. Para s ≤ 3, o PGD-30 alcança {min(tl):.0f}–{max(tl):.0f}% do ganho da melhor referência "
         f"(PGD-300 ou estilo ChromaCorrect) no texto e nas linhas; o PGD-10, {min(tl10):.0f}–{max(tl10):.0f}%. Na foto fica mais "
         f"longe ({fracao(P30, 's=2', 'foto'):.0f}% no s=2): fotos pedem mais iterações.",
         f"2. **A força quase não muda o PGD** (SSIM afim varia no máximo {forca:.3f} entre força 0,3 e 0,9): o λ já é pequeno. "
         f"**O contraste é o botão que importa**: 1,0 guarda contraste (retina com {cont('PGD-30 contraste 1,0'):.2f} do alvo no s=2) "
         f"e ganha pouca estrutura; 0,6 ganha mais estrutura (texto {g('s=2', 'texto', 'PGD-30 contraste 0,6'):.3f}, linhas "
         f"{g('s=2', 'linhas', 'PGD-30 contraste 0,6'):.3f}) com a retina em {cont('PGD-30 contraste 0,6'):.2f}. É ele que o exame deve calibrar.",
         f"3. **Wiener (uma passada só, serve para vídeo e 3D)**, s=2, SSIM afim texto / linhas / foto: força 0 (λ=0,32) "
         f"{g('s=2', 'texto', W0):.3f} / {g('s=2', 'linhas', W0):.3f} / {g('s=2', 'foto', W0):.3f}; força 0,6 (λ=0,08, padrão) "
         f"{g('s=2', 'texto', W):.3f} / {g('s=2', 'linhas', W):.3f} / {g('s=2', 'foto', W):.3f}; força 1 (λ=0,03) "
         f"{g('s=2', 'texto', WF):.3f} / {g('s=2', 'linhas', WF):.3f} / {g('s=2', 'foto', WF):.3f}; sem nada "
         f"{g('s=2', 'texto', O):.3f} / {g('s=2', 'linhas', O):.3f} / {g('s=2', 'foto', O):.3f}. Força alta faz halos coloridos "
         f"(núcleo diferente por canal) e recorta {rec(WF):.0f}% dos valores. O núcleo é o melhor de 9×9 resolvido direto (equações "
         f"normais); a primeira versão, por FFT e recorte, piorava a imagem (texto 0,776) porque cortava o rabo do inverso. "
         + ("**Vídeo e 3D: Wiener (força 0,6), uma passada por quadro.**" if w0_ok else
            "**Vídeo e 3D: não usar Wiener.** Usar o PGD com poucas iterações por quadro, partindo do quadro anterior."),
         f"4. **Estilo ChromaCorrect** guarda mais contraste (retina {cont(CC):.2f} contra {cont(P30):.2f} do PGD-30 no s=2) e vai bem na "
         f"foto ({g('s=2', 'foto', CC):.3f}), mas no texto e nas linhas ganha menos estrutura ({g('s=2', 'texto', CC):.3f} / "
         f"{g('s=2', 'linhas', CC):.3f} contra {g('s=2', 'texto', P30):.3f} / {g('s=2', 'linhas', P30):.3f}). São 300 passos de Adam com "
         f"FFT da imagem inteira ({np.mean([res[('s=2', i, CC)]['ms'] for i in imgs]):.0f} ms aqui para 288²): dá para pré-calcular no PC, "
         "não para rodar por quadro no A23.",
         f"5. **Nitidez convencional não é correção**: SSIM afim igual ao original no texto e nas linhas (s=2: "
         f"{g('s=2', 'texto', NIT):.3f} / {g('s=2', 'linhas', NIT):.3f} contra {g('s=2', 'texto', O):.3f} / {g('s=2', 'linhas', O):.3f}). "
         f"Ela deixa a imagem exibida com cara de mais nítida, mas não desfaz a PSF, e recorta {rec(NIT):.0f}% dos valores. Ganha "
         f"só um pouco na foto ({g('s=2', 'foto', NIT):.3f} contra {g('s=2', 'foto', O):.3f}).",
         f"6. **Limite físico**: com s=4,5 as linhas finas vão de {g('s=4,5', 'linhas', O):.3f} para no máximo "
         f"{max(g('s=4,5', 'linhas', a) for a, _ in PADRAO + VARREDURA):.3f} de SSIM afim, ou seja, continuam ilegíveis. Os ganhos são "
         f"reais, pequenos e sempre custam contraste (no s=2 a retina fica com {cont(P30):.2f} do contraste do alvo com o PGD-30, "
         f"contra {cont(O):.2f} sem correção).",
         f"7. **Gerador de PSF do ChromaCorrect: problema verificado numericamente.** O Zernike é normalizado na grade inteira "
         f"(linspace(−1, 1, tamanho da imagem)), não na pupila; por isso −2 D vira uma PSF de EE80 {chk['deles']:.3f}°, quando o "
         f"esperado é {chk['geo']:.3f}°, e o valor bate com o de um desfoque encolhido a {chk['D_efetivo']:.2f} D "
         f"({chk['geo_efetivo']:.3f}°). Normalizando na pupila, a mesma óptica de Fourier dá {chk['certo']:.3f}°, o que também "
         "confirma a PSF geométrica de `optica.js`. O app usa a PSF geométrica; do ChromaCorrect aproveitei a formulação da "
         "otimização (perda após normalização min-max, Adam sobre a imagem recortada em [0, 1]).", '']
    return L


if __name__ == '__main__':
    t0 = time.perf_counter()
    SAIDA.mkdir(parents=True, exist_ok=True)
    assert abs(psf(0).sum() - 1) < 1e-12 and psf(0)[1, 1] == 1  # sem aberração = delta
    assert abs(LCA_D[2] - 0.771) < 0.01 and abs(LCA_D[0] + 0.314) < 0.01
    res, mostra = rodar()
    chk = checar_chromacorrect()
    montagem(mostra)
    linhas = relatorio(res, chk, time.perf_counter() - t0)
    (SAIDA / 'comparacao.md').write_text('\n'.join(linhas), encoding='utf-8')
    print(SAIDA / 'comparacao.md')

"""Pré-corrige uma textura com o perfil do exame da página Visão: uma imagem por olho, calculada no PC.

Uso: python scripts/visao-quadro.py perfil.json entrada.png pasta_saida [texels_por_px]

perfil.json é o localStorage 'glass.visao' do celular (usa o "atual"). A otimização é a mesma do app (gradiente
projetado com restrição [0,1], alvo com contraste reduzido em volta de 0,5, luz linear), mas com 100 iterações e FFT
da imagem inteira, que o celular não aguenta por quadro. Feito para o quadro de teste do Hello Cardboard: a textura
é mostrada parada no mundo, então pré-corrigir uma vez basta e o celular continua a 60 qps.

texels_por_px: quantos pixels da textura cabem num pixel da tela no centro da vista. Hello Cardboard com o perfil
Cardboard v1 (lente a 42 mm) no A23 (403 ppi): 11,63 px de tela por grau; o quadro tem 35,7 texels por grau → 3,07.
O borrão medido no exame está em pixels da tela (é físico: a mesma lente e a mesma tela), então vira texels × 3,07.
"""
import importlib.util
import json
import math
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import fft

AQUI = pathlib.Path(__file__).parent
_spec = importlib.util.spec_from_file_location('modelo', AQUI / 'visao-comparar.py')  # o mesmo modelo do optica.js
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)


def psfs_olho(o, k, pupila, ppd):
    """PSF por canal em texels, já em coordenadas de imagem (linha 0 em cima, por isso o flipud)."""
    lca = M.px_por_dioptria(pupila, ppd)
    return [np.flipud(M.psf((o['s'] + o.get('lca', 0) * dd * lca) * k, o['c'] * k, o['eixo'], pupila)) for dd in M.LCA_D]


def precorrigir(t, psfs, a, lam, iteracoes=100):
    R = max(p.shape[0] for p in psfs) // 2
    pad = 3 * R
    tp = np.pad(t, ((pad, pad), (pad, pad), (0, 0)), mode='edge')
    alvo = 0.5 + a * (tp - 0.5)
    forma = tp.shape[:2]
    H = []
    for p in psfs:  # PSF centrada na origem (circular); é simétrica, então correlação = convolução
        z = np.zeros(forma)
        r = p.shape[0] // 2
        z[:p.shape[0], :p.shape[1]] = p
        H.append(fft.rfft2(np.roll(z, (-r, -r), axis=(0, 1))))
    H = np.stack(H, -1)
    A2, HT = np.abs(H) ** 2, np.conj(H) * fft.rfft2(alvo, axes=(0, 1), workers=-1)
    d, mu = alvo.copy(), 1.9 / (1 + lam)
    for _ in range(iteracoes):  # d ← clamp(d − μ(Pᵀ(P∗d − t') + λ(d − t')))
        g = fft.irfft2(A2 * fft.rfft2(d, axes=(0, 1), workers=-1) - HT, s=forma, axes=(0, 1), workers=-1)
        d = np.clip(d - mu * (g + lam * (d - alvo)), 0, 1)
    return d[pad:-pad, pad:-pad]


def rotular(img, texto):
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 30)
    d.text((img.width - 24, img.height - 18), texto, font=f, fill=(255, 210, 90), anchor='rd')
    return img


if __name__ == '__main__':
    perfil, entrada, saida = json.loads(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')), sys.argv[2], pathlib.Path(sys.argv[3])
    k = float(sys.argv[4]) if len(sys.argv) > 4 else 3.07
    cfg = perfil.get('atual', perfil)
    ppd = 403 / 25.4 * cfg.get('focal', 45) * math.pi / 180  # mesmo px/grau do app no A23
    pupila = cfg.get('pupila', 4)
    original = Image.open(entrada).convert('RGB')
    t = M.lin(np.asarray(original, dtype=np.float64) / 255)
    saida.mkdir(parents=True, exist_ok=True)
    rotular(original.copy(), 'ORIGINAL').save(saida / 'Quadro.png')
    for nome, o in zip(('esq', 'dir'), cfg['olhos']):
        if o.get('modo') == 'original':  # o exame achou que a correção não ajudava neste olho
            d = t
        else:
            d = precorrigir(t, psfs_olho(o, k, pupila, ppd), o.get('contraste', 0.8), M.lambda_de(o.get('forca', 0.6)))
        img = Image.fromarray(np.round(M.srgb(d) * 255).astype(np.uint8))
        rotular(img, f'CORRIGIDO · olho {"esquerdo" if nome == "esq" else "direito"}').save(saida / f'Quadro_{nome}.png')
        print(nome, o, '->', saida / f'Quadro_{nome}.png')

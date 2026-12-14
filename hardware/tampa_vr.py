"""Tampa do modo VR do HoloKit caseiro: bloqueia a luz do mundo na frente e embaixo do combinador.
Com ela, o mundo virtual (app Mundos) aparece cheio, como num Quest; sem ela, volta a ser realidade aumentada.

Encaixe sem ferramenta: abas laterais por fora das paredes, a placa de baixo por baixo delas e um lábio curto por cima,
só à frente da tampa do espelho (que sai acima da parede): encaixa deslizando de frente para trás, verificado abaixo. Não cobre a câmera do iPhone (fica acima do berço, atrás desta peça).
Imprime deitada na placa frontal, sem suportes (tudo é extrusão a partir da placa).

Uso: python tampa_vr.py  → tampa_vr.stl (posição de impressão) e verificações automáticas.
"""
from itertools import product
from pathlib import Path

import manifold3d as m
import numpy as np
import trimesh

import holokit_caseiro as h  # mesma geometria do headset (mesmo sistema: x direita, y cima, z frente; mm)

FOLGA = 0.3        # entre a tampa e o headset (PETG; se ficar frouxa, um elástico resolve)
ESP = 2.0          # espessura da placa e das abas
Z_FRENTE = 74.4    # face de trás da placa: à frente da borda das paredes e do suporte das lentes (vai até z=74)
Z_ABAS = 55.0      # até onde as abas e lábios vão para trás
Z_FUNDO = 40.0     # placa de baixo começa aqui (o nariz fica atrás disto)
Y_BAIXO, Y_TOPO = -24.0, 106.0  # bordas de baixo e de cima das paredes (perfil em holokit_caseiro.metade)
Z_LABIO = h.Z_TELA - 0.8 + FOLGA + 0.05  # a tampa do espelho termina em Z_TELA - 0,8; atrás disso o lábio bateria nela ao deslizar

z1 = Z_FRENTE + ESP
xa0, xa1 = h.XL + FOLGA, h.XL + FOLGA + ESP  # abas laterais (por fora das paredes)
# como em holokit_caseiro: o manifold usa os eixos (z, y, x) do headset
caixa = lambda x0, x1, y0, y1, z0, z1_: m.Manifold.cube((z1_ - z0, y1 - y0, x1 - x0)).translate((z0, y0, x0))


def lados(f):
    """Peça do lado direito (x > 0) + o espelho dela no lado esquerdo."""
    return f + f.mirror((0, 0, 1))


# placa frontal: inteira até a altura da borda das paredes; no centro sobe até logo abaixo do berço
placa = caixa(-xa1, xa1, Y_BAIXO - FOLGA - ESP, 19.0, Z_FRENTE, z1)
placa += caixa(-(h.MEIA_LARG - FOLGA), h.MEIA_LARG - FOLGA, 18.0, h.Y_APOIO - 4 - FOLGA, Z_FRENTE, z1)
# placa de baixo (luz de baixo do combinador) e abas com lábios por baixo e por cima das paredes
fundo = caixa(-xa1, xa1, Y_BAIXO - FOLGA - ESP, Y_BAIXO - FOLGA, Z_FUNDO, z1)
aba = caixa(xa0, xa1, Y_BAIXO - FOLGA - ESP, Y_TOPO + FOLGA + ESP, Z_ABAS, z1)
labio_cima = caixa(h.MEIA_LARG + 0.2, xa1, Y_TOPO + FOLGA, Y_TOPO + FOLGA + ESP, Z_LABIO, z1)


def inchado(k):
    """Headset engordado k mm: cópias deslocadas nos 26 sentidos do cubo (só nos eixos, as quinas ficariam sem folga)."""
    return m.Manifold.batch_boolean([h.inteiro.translate(d) for d in product((-k, 0, k), repeat=3)], m.OpType.Add)


tampa = placa + fundo + lados(aba + labio_cima) - inchado(FOLGA)

# ---------- verificações ----------
vol = lambda s: s.volume()
ponto = lambda x, y, z: caixa(x - 0.4, x + 0.4, y - 0.4, y + 0.4, z - 0.4, z + 0.4)
assert tampa.status() == m.Error.NoError and len(tampa.decompose()) == 1, 'tampa inválida ou em partes'
_c = vol(tampa ^ inchado(FOLGA * 0.8))
assert _c < 1e-6, f'tampa encosta no headset (sem folga): {_c} mm3'
# entra deslizando de frente para trás: em nenhum ponto do curso (desde toda à frente das paredes) bate no headset
for d in np.arange(0, 86 - Z_ABAS + 1, 0.25):
    _c = vol(tampa.translate((d, 0, 0)) ^ h.inteiro)
    assert _c == 0, f'tampa não entra deslizando: bate a {d} mm do fim ({_c:.2f} mm3)'
# presa: lábio por cima e placa de baixo por baixo de cada parede, abas por fora (não cai nem levanta)
for sx in (1, -1):
    assert vol(tampa ^ ponto(sx * (h.MEIA_LARG + 1.5), Y_TOPO + FOLGA + 1, 74)) > 0, 'falta o lábio de cima'
    assert vol(tampa ^ ponto(sx * (h.MEIA_LARG + 1.5), Y_BAIXO - FOLGA - 1, 60)) > 0, 'falta o apoio de baixo'
# a luz do mundo que atravessaria o combinador até os olhos bate na tampa (raios dentro e um pouco além do FOV)
for sx in (1, -1):
    for gh in (-22, 0, 22):
        for gv in (-28, -15, 0, 15):
            d = np.array([np.tan(np.radians(gh)), np.tan(np.radians(gv)), 1.0])
            olho = np.array([sx * h.EIXOS / 2, 0.0, 0.0])
            bloqueado = any(vol(tampa ^ ponto(*(olho + d * z))) > 0 for z in np.linspace(40, 76, 73))
            assert bloqueado, f'luz passa: olho {sx:+d}, {gh}° x {gv}°'
# câmeras do iPhone: atrás do celular, acima do encosto baixo do berço; a frente delas precisa estar livre
cam = caixa(-h.CEL_COMP / 2, h.CEL_COMP / 2, h.Y_APOIO + 18, h.Y_APOIO + h.CEL_ALT, h.Z_TELA + h.CEL_ESP, h.Z_TELA + h.CEL_ESP + 80)
assert vol(tampa ^ cam) == 0, 'tampa na frente da câmera do celular'
assert vol(tampa ^ caixa(-72, 72, -30, 30, -5, h.ZONA_OCULOS_Z)) == 0, 'tampa na zona dos óculos'

# posição de impressão: placa frontal na mesa (o z do headset vira a altura, invertido; z da mesa = 0)
impressao = tampa.rotate((0, 90, 0)).translate((0, 0, z1))
malha = impressao.to_mesh()
mesh = trimesh.Trimesh(vertices=np.asarray(malha.vert_properties)[:, :3], faces=np.asarray(malha.tri_verts))
assert mesh.is_watertight and mesh.bounds[0][2] > -1e-6, 'malha aberta ou abaixo da mesa'
mesh.export(Path(__file__).parent / 'tampa_vr.stl')
print(f'tampa_vr: {mesh.extents.round(1)} mm, {mesh.volume / 1000:.1f} cm3, folga {FOLGA} mm')

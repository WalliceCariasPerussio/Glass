"""Suporte de mesa para testar o Glass AR com as duas mãos livres.

O celular fica de pé (retrato ou PAISAGEM, recomendado), tela para você, inclinado para trás.
A câmera traseira olha levemente para baixo, para as mãos atrás do celular: mesmo ponto de vista do headset.
Gera suporte_celular.stl já deitado de lado (perfil na mesa), para imprimir sem suportes.

Uso: python suporte_celular.py   (ajuste FOLGA se a capa for mais grossa)
"""
from math import cos, radians, sin
from pathlib import Path

import manifold3d as m
import numpy as np
import trimesh

LARGURA = 80          # mm; em paisagem o celular sobra dos dois lados (módulo de câmeras fica livre)
INCLINACAO = 15       # graus para trás a partir da vertical
FOLGA = 14            # fenda: espessura máxima do celular + capa
ALTURA_APOIO = 25     # encosto medido ao longo do celular: abaixo do módulo de câmeras em paisagem
ALTURA_ABA = 10       # aba frontal (cobre só a borda da tela)
PROF_BASE = 85        # profundidade da base (antitombamento)
ESP = 5               # espessura da base e das paredes
RAIO = 1.2            # arredondamento das quinas

sq = lambda w, h, x=0, y=0: m.CrossSection.square((w, h)).translate((x, y))

# Berço no referencial do celular: x = espessura (para trás), y = ao longo do celular (para cima)
berco = sq(FOLGA + 2 * ESP, ALTURA_APOIO + ESP, -ESP, -ESP)
berco -= sq(FOLGA, 200)                                # fenda do celular
berco -= sq(ESP + 1, 200, -ESP - 1, ALTURA_ABA)        # aba frontal mais baixa que o encosto

# Perfil: y = profundidade (frente = 0), z = altura. Inclina para trás e assenta sobre a base.
t = radians(INCLINACAO)
x0, z0, _, _ = berco.rotate(-INCLINACAO).bounds()
desl = (-x0, ESP - 0.5 - z0)  # 0,5 mm de sobreposição com a base para a união
no_perfil = lambda px, py: (px * cos(t) + py * sin(t) + desl[0], -px * sin(t) + py * cos(t) + desl[1])
berco = berco.rotate(-INCLINACAO).translate(desl)

# Cunha entre o fundo inclinado do berço e a base
(fx, fz), (tx, tz) = no_perfil(-ESP, -ESP), no_perfil(FOLGA + ESP, -ESP)
cunha = m.CrossSection.hull_points([(fx, fz), (tx, tz), (fx, ESP - 0.5), (tx, ESP - 0.5)])

perfil = sq(PROF_BASE, ESP) + berco + cunha
perfil = perfil.offset(RAIO, m.JoinType.Round).offset(-2 * RAIO, m.JoinType.Round).offset(RAIO, m.JoinType.Round)
perfil = perfil.simplify(0.05)  # remove vértices quase coincidentes deixados pelos offsets (quebrariam o STL)

solido = m.Manifold.extrude(perfil, LARGURA)  # perfil no plano XY extrudado em Z = orientação de impressão
malha = solido.to_mesh()
mesh = trimesh.Trimesh(vertices=np.asarray(malha.vert_properties)[:, :3], faces=np.asarray(malha.tri_verts))

# Autoverificação: sólido fechado, fenda livre ao longo do celular e medidas esperadas
assert mesh.is_watertight, 'malha não é fechada'
for ao_longo in (0.5, ALTURA_ABA / 2, ALTURA_APOIO - 1):
    px, pz = no_perfil(FOLGA / 2, ao_longo)
    assert (perfil ^ sq(0.4, 0.4, px - 0.2, pz - 0.2)).area() == 0, f'fenda obstruída a {ao_longo} mm'
lx, ly, lz = mesh.extents
assert abs(lz - LARGURA) < 0.01 and lx <= PROF_BASE + 0.01, mesh.extents

saida = Path(__file__).with_name('suporte_celular.stl')
mesh.export(saida)
print(f'{saida.name}: perfil {lx:.1f} x {ly:.1f} mm, largura {lz:.1f} mm, volume {mesh.volume / 1000:.1f} cm3')

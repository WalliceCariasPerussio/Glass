"""Visor VR provisório de mão (tipo Cardboard) para o perfil "VR direto" do app — plano B, CAD simples.

Caminho da luz: tela do iPhone 15 Pro (sem capa, deitado) -> lente (Ø 37 mm, focal 45 mm nominal, convexa para o celular,
plana para o olho) -> olho. Sem espelhos: a imagem não é refletida. Segura-se com as mãos; EVA preto de 5 mm no rosto.

Gera (nesta pasta):
  visor_vr_manual.stl     -> peça única, já na posição de impressão (rosto na mesa, sem suportes)
  aneis_lente.stl         -> 4 anéis de 1 mm: aproximam a lente da tela se a focal medida der menos de 45 mm
  optica_vr_direto.json   -> parâmetros ópticos desta peça (o app hoje usa o VR Box/Cardboard v1 no perfil VR direto)
Uso: python visor_vr_manual.py   (meça a focal e a espessura da lente ao receber; ajuste FOCAL/LENTE_ESP e rode de novo)

Coordenadas (mm): x = direita, y = cima, z = do rosto para o celular. z = 0 é a face plana onde o EVA é colado.
"""
import json
from pathlib import Path

import manifold3d as m
import numpy as np
import trimesh

AQUI = Path(__file__).parent

# ---------- óptica (ajuste ao receber as lentes) ----------
FOCAL = 45.0          # nominal do anúncio; meça (MONTAGEM.md da HoloKit, seção 2)
LENTE_D = 37.0        # diâmetro da lente
LENTE_UTIL = 35.0     # abertura livre (a borda fica presa no encaixe)
LENTE_ESP = 7.0       # espessura no centro ESTIMADA (o anúncio não diz): meça com paquímetro
DIST_IMAGEM = 1000.0  # olho -> imagem virtual
OLHO = 18.0           # olho -> lente (com o EVA de 5 mm encostado no rosto)
EIXOS = 64.0          # distância entre os centros das lentes (fixa)
VIEWPORT = (62.0, 62.0)  # área da tela vista por cada olho (septo no meio)

# ---------- mecânica ----------
CEL = (146.6, 70.6, 8.25)        # iPhone 15 Pro sem capa (deitado: comprimento x altura x espessura)
TELA = (141.1, 65.1)             # área ativa (2556 x 1179 px a 460 ppi), centrada no aparelho
BORDA_TELA = (CEL[1] - TELA[1]) / 2  # 2,75 mm: borda física -> área ativa (o app usa 2,76 do HoloKit)
FOLGA = 0.4
PAREDE = 2.0
PLACA = 4.0                      # placa das lentes (rosto)
LABIO = 1.2                      # lábio que segura a face plana da lente
SEPTO = 2.0

# ---------- derivados ----------
v = DIST_IMAGEM - OLHO
U = v * FOCAL / (v + FOCAL)                      # tela -> vértice convexo da lente (plano principal do lado do celular)
Z_VERTICE = LABIO + LENTE_ESP                    # a face plana apoia no lábio; o vértice convexo fica LENTE_ESP adiante
Z_TELA = Z_VERTICE + U
Z_VERSO = Z_TELA + CEL[2]                         # verso do celular
Z_FUNDO = Z_VERSO + 4.1                          # lábio atrás do celular: 0,3 de folga + rampa de 45° (sem suporte)
NEAR = (U * FOCAL + OLHO * (FOCAL - U)) / FOCAL  # tan(ângulo) = deslocamento na tela / NEAR
JANELA = (TELA[0] / 2 + 0.45, TELA[1] / 2 + 0.45)  # túnel: a área ativa inteira à vista, o vidro fora dela apoia no degrau
BERCO_X = CEL[0] / 2 + FOLGA                     # meia largura do berço (batentes nas pontas centram o celular)
PISO = -CEL[1] / 2                               # o celular apoia aqui: centro da tela na altura do eixo das lentes
EXT = (BERCO_X + 3.5, PISO - 3.0, JANELA[1] + PAREDE)  # meia largura (pontas grossas p/ os pinos), fundo (piso de 3 mm), topo
LABIO_X = 25.0   # lábio de trás só no meio: as câmeras (para baixo, numa ponta) ficam a mais de 31 mm do centro
CAMERA_X = CEL[0] / 2 - 5.5 - 36.0               # início do platô das câmeras do 15 Pro a partir do centro (deitado)

caixa = lambda x0, x1, y0, y1, z0, z1: m.Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))
cil = lambda x, y, r, z0, z1: m.Manifold.cylinder(z1 - z0, r, r, 128).translate((x, y, z0))
vol = lambda s: s.volume()

corpo = caixa(-EXT[0], EXT[0], EXT[1], EXT[2], 0, Z_FUNDO)
corpo -= caixa(-JANELA[0], JANELA[0], -JANELA[1], JANELA[1], PLACA, Z_TELA)            # túnel de luz
corpo -= caixa(-BERCO_X, BERCO_X, PISO, EXT[2] + 1, Z_TELA, Z_FUNDO + 1)               # berço: aberto em cima e atrás
corpo -= caixa(-(BERCO_X - 14), BERCO_X - 14, PISO - 1, PISO + 0.1, Z_TELA, Z_FUNDO + 1)  # alívio: só as pontas tocam (botões livres)
for sx in (-1, 1):  # lentes: lábio de Ø útil do lado do rosto, encaixe de Ø 37,4 do lado do celular
    corpo -= cil(sx * EIXOS / 2, 0, LENTE_UTIL / 2, -1, LABIO)
    corpo -= cil(sx * EIXOS / 2, 0, (LENTE_D + FOLGA) / 2, LABIO, PLACA + 0.01)
NARIZ_Y, NARIZ_Z = EXT[1] + 24, 20.0  # topo e fundo do recorte do nariz
nariz = m.CrossSection([[(-17, EXT[1] - 1), (17, EXT[1] - 1), (10, NARIZ_Y), (-10, NARIZ_Y)]]).extrude(NARIZ_Z + 1).translate((0, 0, -1))
# septo: cada olho só vê sua metade. Acima do nariz ele começa em rampa de 45° (imprime de rosto na mesa, sem suporte)
corpo += caixa(-SEPTO / 2, SEPTO / 2, NARIZ_Y, JANELA[1], PLACA - 0.01, Z_TELA - 1)
e = SEPTO / 2 - 0.05  # rampa um pouco mais fina que o septo: faces coincidentes deixavam a malha aberta
corpo += m.Manifold.batch_hull([caixa(-e, e, NARIZ_Y, NARIZ_Y + 0.5, NARIZ_Z + 0.3, Z_TELA - 1.05),  # 0,3 acima do teto do nariz
                                caixa(-e, e, -JANELA[1] - 0.5, -JANELA[1] + 0.01, NARIZ_Z + 0.3 + (NARIZ_Y + JANELA[1]), Z_TELA - 1.05)])
corpo -= nariz
# o celular entra por cima: apoia no piso, as pontas o centram, o lábio de baixo segura o verso e um elástico entre os
# dois pinos (atrás das pontas) segura a parte de cima — câmeras para baixo, longe do elástico
corpo += m.Manifold.batch_hull([caixa(-LABIO_X, LABIO_X, EXT[1], PISO, Z_VERSO + 0.3, Z_FUNDO),  # rampa de 45° por baixo
                                 caixa(-LABIO_X, LABIO_X, EXT[1], PISO + 3.0, Z_FUNDO - 0.8, Z_FUNDO)])
for sx in (-1, 1):
    pino = cil(sx * (BERCO_X + 1.75), EXT[2] - 5, 1.6, Z_FUNDO - 0.01, Z_FUNDO + 5) + m.Manifold.cylinder(1.2, 1.6, 2.8, 64).translate((sx * (BERCO_X + 1.75), EXT[2] - 5, Z_FUNDO + 5))  # cabeça cônica (45°)
    corpo += pino

anel = cil(0, 0, LENTE_D / 2 - 0.2, 0, 1.0) - cil(0, 0, LENTE_UTIL / 2 + 0.2, -1, 2)
aneis = m.Manifold.batch_boolean([anel.translate((dx, dy, 0)) for dx in (-20, 20) for dy in (-20, 20)], m.OpType.Add)

# ---------- validações ----------
assert corpo.status() == m.Error.NoError and len(corpo.decompose()) == 1, 'peça inválida ou em partes'
assert U < FOCAL - 1, 'tela além do foco: sem imagem virtual'
cel = caixa(-CEL[0] / 2, CEL[0] / 2, PISO, PISO + CEL[1], Z_TELA, Z_TELA + CEL[2])
assert vol(corpo ^ cel) < 1e-6, 'celular não cabe no berço'  # encostar no piso e no degrau é o apoio (volume 0)
assert vol(corpo ^ cel.translate((0, -0.2, 0))) > 0, 'celular não apoia no piso (altura do eixo indefinida)'
assert vol(corpo ^ caixa(-58, 58, PISO - 0.2, PISO, Z_TELA, Z_TELA + CEL[2])) < 1e-6, 'piso encosta no meio do celular (botões laterais ficam a 23–72 mm da ponta)'
assert vol(corpo ^ cel.translate((0, 0, -0.2))) > 0, 'a tela não encosta no degrau do túnel'
assert vol(corpo ^ cel.translate((0, 0, 0.5))) > 0, 'nada segura o verso do celular (lábio de baixo)'
assert LABIO_X < CAMERA_X - 5, 'lábio de trás em cima das câmeras'
assert JANELA[0] >= TELA[0] / 2 and JANELA[1] >= TELA[1] / 2 and JANELA[0] < CEL[0] / 2 - 1 and JANELA[1] < CEL[1] / 2 - 1, 'degrau cobre a tela ou não segura o vidro'
for sx in (-1, 1):
    lente = cil(sx * EIXOS / 2, 0, LENTE_D / 2, LABIO + 0.01, PLACA)
    assert vol(corpo ^ lente) < 1e-6, 'lente não cabe no encaixe'
    assert vol(corpo ^ cil(sx * EIXOS / 2, 0, LENTE_D / 2, LABIO - 0.3, LABIO)) > 0, 'lábio não segura a lente'
    # luz: tudo o que cada olho vê (abertura da lente -> área do olho na tela) passa livre; o septo só encosta na borda
    abertura = cil(sx * EIXOS / 2, 0, LENTE_UTIL / 2 - 0.3, LABIO, LABIO + 0.01)
    area = caixa(sx * EIXOS / 2 - VIEWPORT[0] / 2 + 0.3, sx * EIXOS / 2 + VIEWPORT[0] / 2 - 0.3, -VIEWPORT[1] / 2 + 0.3, VIEWPORT[1] / 2 - 0.3, Z_TELA - 0.01, Z_TELA)
    cone = m.Manifold.batch_hull([abertura, area])
    assert vol(corpo ^ cone) < 1e-6, f'algo bloqueia a vista do olho {sx:+d}: {vol(corpo ^ cone):.2f} mm3'
    assert vol(cone ^ caixa(-SEPTO / 2, SEPTO / 2, -50, 50, 0, Z_TELA)) == 0, 'um olho vê a metade do outro'
assert vol(nariz ^ m.Manifold.batch_boolean([cil(sx * EIXOS / 2, 0, LENTE_D / 2 + 5, -1, PLACA + 1) for sx in (-1, 1)], m.OpType.Add)) == 0, 'nariz corta o encaixe da lente'
assert EXT[2] - (0 + LENTE_D / 2) >= 12, 'pouca face acima das lentes para o EVA'

# ---------- arquivos ----------
def stl(s, nome):
    mm = s.to_mesh()
    t = trimesh.Trimesh(vertices=np.asarray(mm.vert_properties)[:, :3], faces=np.asarray(mm.tri_verts), process=False)  # sem juntar vértices: o manifold já é fechado
    assert t.is_watertight and t.bounds[0][2] > -1e-6, f'{nome}: malha aberta ou abaixo da mesa'
    assert (t.extents <= 250).all(), f'{nome}: não cabe na mesa da A1'
    t.export(AQUI / nome)
    return t

t = stl(corpo, 'visor_vr_manual.stl')
stl(aneis, 'aneis_lente.stl')
optica = {  # mesmo formato de hardware/optica.json (HoloKit) + campos do visor direto
    'tipo': 'vr-direto', 'reflexoes': 0, 'focal_mm': FOCAL, 'dist_imagem_mm': DIST_IMAGEM, 'tela_lente_mm': round(U, 2),
    'lente_olho_mm': OLHO, 'near_mm': round(NEAR, 2), 'viewport_mm': list(VIEWPORT), 'eixos_mm': EIXOS,
    'eixo_base_mm': round(-PISO, 2), 'borda_tela_mm': round(BORDA_TELA, 2), 'marca_mm': None, 'ppi': 460,
    'distorcao': [0, 0], 'diametro_mm': LENTE_UTIL, 'lado_convexo': 'celular', 'lente_espessura_mm': LENTE_ESP, 'provisorio': True,
}
(AQUI / 'optica_vr_direto.json').write_text(json.dumps(optica, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(f'visor: {t.extents.round(1)} mm, {t.volume / 1000:.0f} cm3 | tela->lente {U:.2f} mm (imagem a {DIST_IMAGEM / 1000:.1f} m) '
      f'| FOV {2 * np.degrees(np.arctan(VIEWPORT[0] / 2 / NEAR)):.0f}° por olho | eixo a {-PISO:.1f} mm da borda apoiada')

"""HoloKit X caseiro: headset de AR óptico com iPhone (15/16 Pro e outros de 460 ppi).

Caminho da luz (periscópio, como o HoloKit X): tela do celular (em pé, paisagem, virada para você)
-> espelho a 45° -> lente Fresnel (uma por olho) -> combinador semitransparente a 45° -> olho.
Duas reflexões: a imagem NÃO sai espelhada. O mundo real passa pelo combinador.

Óculos: há uma zona livre de peças rígidas à frente dos olhos (z < 18 mm); a posição dos olhos é
definida pelo apoio da testa, então o mesmo headset serve com e sem óculos.

Gera (nesta pasta):
  holokit_caseiro_direita.stl / _esquerda.stl -> as duas metades, coladas no centro (pinos de filamento 1,75)
  optica.json                 -> parâmetros usados pelo app (src/scene.js) para o estéreo casar com a óptica
Uso: python holokit_caseiro.py   (MEÇA a distância focal da sua Fresnel e ajuste FOCAL antes de imprimir)

Sistema de coordenadas (mm): origem no ponto médio entre os olhos; x = direita, y = cima, z = frente.
Medidas ópticas de base: SDK HoloKit (MIT) — viewport 58,4 x 47,72 mm, eixos 64 mm, apoio->centro 29,9 mm.
"""
import json
from math import sqrt
from pathlib import Path

import manifold3d as m
import numpy as np
import trimesh

# ---------- óptica (ajuste aqui) ----------
FOCAL = 90.0          # Fresnel PMMA 100x100 mm, focal 90 mm (uma por olho; ver COMPRAS.md). Confira ao receber.
DIST_IMAGEM = 1000.0  # olho -> imagem virtual (onde o conteúdo fica nítido)
D_COMB = 46.0         # olho -> centro do combinador (HoloKit X: 39; +7 para caber óculos)
C_LENTE = 26.0        # lente -> combinador (vertical)
A_TELA = 27.15        # tela -> espelho (horizontal, HoloKit X)
EIXO_BASE = 29.9      # apoio do celular -> centro do viewport (HoloKit X AxisToBottom)
VP_W, VP_H = 58.4, 47.72  # viewport de cada olho na tela (HoloKit X)
EIXOS = 64.0          # distância entre os centros das lentes
MARCA = 64.0          # marca de alinhamento: a linha desenhada na tela casa com o entalhe da aba

# ---------- mecânica ----------
CEL_COMP, CEL_ALT, CEL_ESP = 149.6, 71.5, 8.25  # maior entre 15 Pro (146,6) e 16 Pro (149,6)
MEIA_LARG = 76.0      # meia largura interna (cabe o celular de 149,6 mm com folga)
PAREDE = 3.0
ESP_LAMINA = 4.4      # vão dos trilhos do combinador: vidro de teleprompter de 4 mm (acrílico 2 mm: calce com fita)
ZONA_OCULOS_Z = 18.0  # nenhuma peça rígida atrás deste plano na frente dos olhos
X_BATENTE_LENTE = 72.0  # cartão da lente empurrado para fora até aqui: borda externa a 40 mm do centro óptico (32)
D_NERVURA = 10.0        # nervura da tampa: borda traseira do espelho a esta distância (mm, ao longo da tampa) da borda traseira
SUBIR_BATENTE = 3.0     # QA física: no batente antigo o vidro ficava 2,8 mm curto em cima (feixe até 60,2 mm ao longo do plano)

# ---------- derivados ----------
E = D_COMB + C_LENTE                     # lente -> olho (caminho dobrado)
v = DIST_IMAGEM - E
U = v * FOCAL / (v + FOCAL)              # tela -> lente (lente fina, imagem virtual em DIST_IMAGEM)
B = U - A_TELA                           # espelho -> lente
Y_LENTE = C_LENTE
Y_ESP, Z_ESP = Y_LENTE + B, D_COMB       # centro do espelho = altura do centro do viewport
Z_TELA = D_COMB + A_TELA
Y_APOIO = Y_ESP - EIXO_BASE              # onde a borda do celular apoia
K_ESP = Y_ESP - Z_ESP                    # plano do espelho: y = z + K_ESP
K_COMB = -D_COMB                         # plano do combinador: y = z + K_COMB (centro na altura dos olhos)
NEAR = (U * FOCAL + E * (FOCAL - U)) / FOCAL  # distância equivalente: tan(meio FOV) = (VP_W/2) / NEAR
XL = MEIA_LARG + PAREDE                  # face externa da parede lateral

def poly(pts):
    """Polígono em qualquer sentido (o manifold trata contorno horário como furo)."""
    area2 = sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
    return m.CrossSection([pts if area2 > 0 else pts[::-1]])



rect = lambda z0, z1, y0, y1: poly([(z0, y0), (z1, y0), (z1, y1), (z0, y1)])
ext = lambda cs, x0, x1: m.Manifold.extrude(cs, x1 - x0).translate((0, 0, x0))  # perfil (z, y) ao longo de x


def faixa(k, desloc0, desloc1, z0, z1):
    """Faixa entre os planos y = z + k + desloc0*√2 e y = z + k + desloc1*√2 (deslocamentos na normal), z0..z1."""
    a, b = k + desloc0 * sqrt(2), k + desloc1 * sqrt(2)
    return poly([(z0, z0 + a), (z1, z1 + a), (z1, z1 + b), (z0, z0 + b)])


def metade():
    """Metade direita (x de 0 a XL). A esquerda é o espelho desta."""
    parede = poly([(14, 38), (14, 72), (50, 106), (86, 106), (86, 40), (72, 18), (70, -24), (24, -24), (16, 20)])
    parede -= rect(22, 26, 8, 38)                                   # fenda da faixa elástica
    corpo = ext(parede, MEIA_LARG, XL)

    # tampa sobre o espelho (o espelho cola por baixo; a face colada é a refletora nos espelhos comuns)
    tampa = faixa(K_ESP, 0, 3, 14, Z_TELA - 0.8)
    corpo += ext(tampa, 0, XL)
    # nervura de referência: a borda traseira do espelho encosta nela (o feixe começa 13,7 mm depois da borda da tampa)
    zn = 14 + D_NERVURA / sqrt(2)
    corpo += ext(faixa(K_ESP, -1.2, 0.5, zn - 1.5 / sqrt(2), zn), 0, MEIA_LARG)
    corpo += ext(rect(14, 20, 44, 72), 0, XL)                       # apoio da testa (cole EVA aqui)

    # berço do celular: apoio + aba frontal (com entalhe da marca) + encosto baixo (câmeras livres)
    berco = rect(70.4, 85.4, Y_APOIO - 4, Y_APOIO) + rect(70.4, Z_TELA - 0.55, Y_APOIO, Y_APOIO + 4)
    berco += rect(Z_TELA + CEL_ESP + 0.6, 85.4, Y_APOIO, Y_APOIO + 18)
    corpo += ext(berco, 0, XL)
    # encosto central mais alto (QA física: só com 18 mm o celular inclinava até 3,7° para trás): trapézio que estreita
    # para cima (imprime sem suporte) e fica longe das câmeras, que estão numa ponta (|x| > 35)
    z0e, z1e = Z_TELA + CEL_ESP + 0.6, 85.4
    # perfil no plano (x, y), extrudado em z e girado para os eixos (z, y, x) do manifold
    # (base enterrada no encosto baixo; faces da frente e de trás recuadas 0,5/0,2 mm: nenhuma face coplanar com o encosto)
    trap = m.Manifold.extrude(poly([(0, Y_APOIO + 10), (30, Y_APOIO + 10), (30, Y_APOIO + 20), (10, Y_APOIO + 40), (0, Y_APOIO + 40)]), z1e - z0e - 0.7)
    corpo += trap.rotate((0, -90, 0)).mirror((1, 0, 0)).translate((z0e + 0.5, 0, 0))
    corpo -= ext(rect(70, Z_TELA, Y_APOIO + 2, Y_APOIO + 5), MARCA - 0.6, MARCA + 0.6)  # entalhe
    corpo += ext(rect(70.4, Z_TELA - 0.55, Y_APOIO, Y_APOIO + 45), 66, XL)  # postes nas pontas da tela

    # suporte das lentes: placa com janela; os cartões entram pela face central antes de colar as metades
    placa = ext(rect(19, 74, Y_LENTE - 3, Y_LENTE - 1), 0, XL)
    # janela da luz: o feixe usa z 24,7..67,3 (QA física); o resto vira apoio para o cartão (≈3 mm atrás, ≈2 mm na frente)
    placa -= ext(rect(24, 68, Y_LENTE - 4, Y_LENTE), 3, 70)
    # batente externo do cartão: sem ele o cartão corria até 4 mm (até 2,4° de erro de convergência)
    placa += ext(rect(21, 70.4, Y_LENTE - 1.01, Y_LENTE + 1.7), X_BATENTE_LENTE, MEIA_LARG)
    # passagem do vidro do combinador por baixo da placa (só abaixo do apoio frontal do cartão, que começa em z 68)
    placa -= ext(faixa(K_COMB, -2.3, 2.3, 60, 67.6), 0, XL)
    placa += ext(rect(19, 24, Y_LENTE + 1.7, Y_LENTE + 3.7), 3, XL)  # lábio traseiro sobre os cartões
    corpo += placa
    # paredes da cavidade: firmam a impressão (sem colunas finas soltas) e barram luz externa
    corpo += ext(rect(19, 21, Y_LENTE - 3, 50), 0, XL)                # traseira, fora da zona dos óculos
    corpo += ext(rect(70.4, Z_TELA - 0.55, Y_LENTE - 3, Y_APOIO), 0, XL)  # frontal, até o berço
    # sem divisória central impressa: ficaria no ar (a metade imprime deitada na parede lateral)

    # trilhos do combinador (entra por baixo, desliza até o batente)
    g = ESP_LAMINA / 2
    trilhos = faixa(K_COMB, g, g + 2.5, 27, 67) + faixa(K_COMB, -g - 2.5, -g, 27, 67)
    zb = 65 + SUBIR_BATENTE / sqrt(2)
    trilhos += faixa(K_COMB, -g - 2.5, g + 2.5, zb, zb + 3)            # batente no alto
    corpo += ext(trilhos, MEIA_LARG - 3, MEIA_LARG + 0.5)

    # furos para pinos (pedaços de filamento 1,75 mm) na face de colagem x = 0
    for z, y in ((78, Y_APOIO - 2), (16, 60), (Z_TELA + CEL_ESP + 2.3, Y_APOIO + 10)):
        corpo -= m.Manifold.cylinder(8, 1.0, 1.0, 16).translate((z, y, -0.01))
    return corpo


direita = metade()
esquerda = direita.mirror((0, 0, 1))
inteiro = direita + esquerda

# ---------- autoverificação ----------
assert direita.status() == m.Error.NoError and direita.volume() > 50_000, 'construção inválida ou vazia'
vol = lambda s: s.volume()
caixa = lambda x0, x1, y0, y1, z0, z1: m.Manifold.cube((z1 - z0, y1 - y0, x1 - x0)).translate((z0, y0, x0))
for nome, x, y, z in [
    ('tela -> espelho', 32, Y_ESP, (Z_TELA + Z_ESP) / 2),
    ('espelho -> lente', 32, (Y_ESP + Y_LENTE) / 2, Z_ESP),
    ('lente -> combinador', 32, Y_LENTE / 2, Z_ESP + 0.5),
    ('combinador -> olho', 32, 0, D_COMB / 2),
    ('mundo pelo combinador', 32, 0, 80),
    ('borda do viewport', VP_W + 2.5, Y_APOIO + EIXO_BASE + VP_H / 2 - 1, Z_TELA - 2),
    ('feixe frontal sobre a lente', 32, Y_LENTE + 5, Z_ESP + VP_H / 2 - 1),
    ('feixe traseiro sobre a lente', 32, Y_LENTE + 5, Z_ESP - VP_H / 2 + 1),
]:
    for sx in (1, -1):
        assert vol(inteiro ^ caixa(sx * x - 0.5, sx * x + 0.5, y - 0.5, y + 0.5, z - 0.5, z + 0.5)) == 0, f'luz bloqueada: {nome}'
assert vol(inteiro ^ caixa(-72, 72, -30, 30, -5, ZONA_OCULOS_Z)) == 0, 'peça rígida na zona dos óculos'
assert vol(inteiro ^ caixa(-CEL_COMP / 2, CEL_COMP / 2, Y_APOIO + 0.05, Y_APOIO + CEL_ALT,
                           Z_TELA + 0.05, Z_TELA + CEL_ESP)) == 0, 'celular não cabe no berço'
assert Y_APOIO + EIXO_BASE - VP_H / 2 > Y_APOIO + 4, 'aba cobre o viewport'
assert vol(inteiro ^ caixa(3, X_BATENTE_LENTE, Y_LENTE - 0.95, Y_LENTE + 1.6, 21.05, 70.35)) == 0, 'cartão da lente (69 x 49 mm) não cabe'
assert vol(inteiro ^ caixa(X_BATENTE_LENTE - 0.5, X_BATENTE_LENTE, Y_LENTE - 0.95, Y_LENTE + 1.6, 21.05, 70.35)) == 0
assert vol(inteiro ^ caixa(X_BATENTE_LENTE, X_BATENTE_LENTE + 0.5, Y_LENTE - 0.5, Y_LENTE + 1.2, 30, 60)) > 0, 'falta o batente do cartão'
# combinador 150 x 55 x 4 parado no batente: cabe nos trilhos sem bater em nada (encostado no batente)
zb_vidro = 65 + SUBIR_BATENTE / sqrt(2) - 0.05
vidro = ext(faixa(K_COMB, -2, 2, zb_vidro - 55 / sqrt(2), zb_vidro), -75, 75)
assert vol(inteiro ^ vidro) < 0.01, f'vidro do combinador bate na peça: {vol(inteiro ^ vidro):.2f} mm3'
# espelho de 70 mm (+0,5 de corte), 2 mm + fita de 0,1, encostado na nervura (borda 0,1 antes dela; QA física):
# a quina de baixo da frente fica longe da tela (que encosta na aba em Z_TELA - 0,55) e ele ainda cobre o feixe (13,7 a 78,8)
assert 14 + (D_NERVURA - 0.1 + 70.5 + 2.1) / sqrt(2) < Z_TELA - 0.55 - 0.2, 'espelho na nervura toca a tela do celular'
assert D_NERVURA - 0.1 < 13.7 and D_NERVURA - 0.1 + 69.5 > 78.8, 'espelho de 70 mm na nervura não cobre o feixe'
assert len(direita.decompose()) == 1, 'metade tem partes soltas'

aqui = Path(__file__).parent
impressao = direita.mirror((0, 0, 1)).translate((0, 0, XL))  # parede lateral na mesa de impressão
for nome, peca in (('direita', impressao), ('esquerda', impressao.mirror((1, 0, 0)))):
    malha = peca.to_mesh()
    mesh = trimesh.Trimesh(vertices=np.asarray(malha.vert_properties)[:, :3], faces=np.asarray(malha.tri_verts))
    assert mesh.is_watertight, f'malha {nome} não é fechada'
    mesh.export(aqui / f'holokit_caseiro_{nome}.stl')

optica = {
    'focal_mm': FOCAL, 'dist_imagem_mm': DIST_IMAGEM, 'tela_lente_mm': round(U, 2), 'lente_olho_mm': E,
    'near_mm': round(NEAR, 2), 'viewport_mm': [VP_W, VP_H], 'eixos_mm': EIXOS, 'eixo_base_mm': EIXO_BASE,
    'borda_tela_mm': 2.76,  # iPhone 15 Pro (SDK HoloKit: ScreenBottomBorder); 16 Pro = 2,44
    'marca_mm': MARCA, 'ppi': 460,
    'olho_em_relacao_tela_mm': [0, round(-(Y_APOIO + 2.6), 2), round(-Z_TELA, 2)],
}
(aqui / 'optica.json').write_text(json.dumps(optica, indent=2), encoding='utf-8')
fov = 2 * np.degrees(np.arctan(VP_W / 2 / NEAR))
print(f'metade: {mesh.extents.round(1)} mm, {mesh.volume / 1000:.0f} cm3 | tela->lente {U:.1f} mm | '
      f'FOV horizontal {fov:.0f}° | celular apoia {Y_APOIO:.1f} mm acima dos olhos')

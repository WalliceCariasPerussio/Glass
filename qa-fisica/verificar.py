#!/usr/bin/env python3
"""QA física virtual do Glass: verificação offline e somente leitura das peças impressas e da óptica.

Uso:   python qa-fisica/verificar.py
Saída: resumo no terminal e qa-fisica/resultado.json. Sai com código 1 se houver FALHA.

O que NÃO faz: não roda os scripts de CAD (eles reescrevem STL e optica.json), não fatia, não fala com a impressora.
Lê: hardware/*.stl, hardware/*.3mf (com o G-code embutido), optica.json, as constantes de holokit_caseiro.py,
src/headset.js (importado pelo node, só leitura) e os bundles dist/ do app.
Coordenadas do CAD (mm): origem entre os olhos, x = direita, y = cima, z = frente.
Óptica: lente fina paraxial, o mesmo modelo do CAD. Os limites estão em qa-fisica/RELATORIO.md.
"""
import ast
import hashlib
import json
import math
import re
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

import manifold3d as m
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
HW = RAIZ / 'hardware'
R2 = math.sqrt(2)
GRAU = 180 / math.pi
checks, medidas = [], {}


def reg(area, nome, status, detalhe, **dados):
    """status: OK | ALERTA (risco real, não impede imprimir) | FALHA (arquivo errado ou incoerente) | INFO."""
    checks.append({'area': area, 'nome': nome, 'status': status, 'detalhe': detalhe, **dados})
    print(f'[{status}] {area} | {nome}: {detalhe}')


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()[:16]


# ---------------------------------------------------------------- malhas

def ler_stl(p):
    b = p.read_bytes()
    n = struct.unpack_from('<I', b, 80)[0]
    if 84 + 50 * n != len(b):
        raise ValueError(f'{p.name}: STL não é binário ou está truncado')
    t = np.frombuffer(b, np.dtype([('n', '<f4', 3), ('v', '<f4', (3, 3)), ('a', '<u2')]), n, 84)['v']
    V, F = np.unique(t.reshape(-1, 3), axis=0, return_inverse=True)  # solda vértices idênticos (float32 exato)
    return V.astype(float), F.reshape(-1, 3)


def solido(V, F):
    # cópia própria: o nanobind recusa arrays somente leitura (ex.: os do próprio to_mesh())
    return m.Manifold(m.Mesh(vert_properties=np.array(V, np.float32, order='C'), tri_verts=np.array(F, np.uint32, order='C')))


def analisar_malha(V, F):
    """Fechada, orientada, componentes, gênero, volume e caixa; o manifold3d entra só como segunda opinião."""
    n = len(V)
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]).astype(np.int64)
    cod = e[:, 0] * n + e[:, 1]
    uni = np.unique(cod)
    t = V[F]
    area = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) / 2
    ncomp = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)), directed=False)[0]
    chi = n - len(uni) // 2 + len(F)
    s = solido(V, F)
    return {
        'triangulos': len(F), 'vertices': n,
        'fechada': bool(np.isin(e[:, 1] * n + e[:, 0], uni).all()),   # toda aresta tem a vizinha oposta
        'orientacao_consistente': len(uni) == len(cod),               # nenhuma aresta dirigida repetida
        'degenerados': int((area < 1e-9).sum()),
        'componentes': int(ncomp), 'genero': (2 * ncomp - chi) / 2,
        'volume_cm3': round(float(np.einsum('ij,ij->i', t[:, 0], np.cross(t[:, 1], t[:, 2])).sum() / 6000), 3),
        'area_cm2': round(float(area.sum() / 100), 2),
        'caixa_mm': np.round(V.max(0) - V.min(0), 3).tolist(), 'min_mm': np.round(V.min(0), 3).tolist(),
        'manifold3d': str(s.status()).split('.')[-1], 'volume_manifold_cm3': round(s.volume() / 1000, 3),
    }


def mesa_e_pontes(V, F):
    """No sentido de impressão: área apoiada na mesa e faces viradas para baixo no ar (pontes, sem suporte)."""
    t = V[F]
    nrm = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    ar = np.linalg.norm(nrm, axis=1) / 2
    baixo = nrm[:, 2] / np.maximum(2 * ar, 1e-12) < -0.99
    zmin = t[:, :, 2].min(1)
    pontes = []
    for z in np.unique(np.round(zmin[baixo & (zmin > 0.3)], 2)):
        s = baixo & (np.abs(zmin - z) < 0.01)
        ext = np.ptp(t[s].reshape(-1, 3)[:, :2], axis=0)
        pontes.append({'z_mm': float(z), 'area_mm2': round(float(ar[s].sum()), 1), 'extensao_mm': np.round(ext, 1).tolist()})
    return round(float(ar[baixo & (t[:, :, 2].max(1) < 1e-3)].sum() / 100), 1), pontes


def malha_valida(a):
    return (a['fechada'] and a['orientacao_consistente'] and not a['degenerados'] and a['componentes'] == 1
            and a['volume_cm3'] > 0 and a['manifold3d'] == 'NoError')


_cubo = m.Manifold.cube((10, 10, 10)).to_mesh()  # autoteste do analisador
_a = analisar_malha(np.asarray(_cubo.vert_properties)[:, :3].astype(float), np.asarray(_cubo.tri_verts))
assert malha_valida(_a) and _a['genero'] == 0 and abs(_a['volume_cm3'] - 1) < 1e-9, _a

# ---------------------------------------------------------------- 3MF e G-code

NS = {'c': 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02',
      'p': 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06'}


def matriz(txt):
    v = [float(x) for x in txt.split()] if txt else [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
    return np.array(v[:9]).reshape(3, 3), np.array(v[9:])  # 3MF: p' = p @ A + t


def ler_3mf(p):
    """Peças da placa já posicionadas na mesa (item de build ∘ componente) e os arquivos Metadata/."""
    z = zipfile.ZipFile(p)

    def malha(o):
        me = o.find('c:mesh', NS)
        V = np.array([[float(v.get(k)) for k in 'xyz'] for v in me.iterfind('c:vertices/c:vertex', NS)])
        F = np.array([[int(t.get(k)) for k in ('v1', 'v2', 'v3')] for t in me.iterfind('c:triangles/c:triangle', NS)])
        return V, F

    objetos = lambda arq: {o.get('id'): o for o in ET.fromstring(z.read(arq)).iterfind('.//c:object', NS)}
    raiz = ET.fromstring(z.read('3D/3dmodel.model'))
    principais = objetos('3D/3dmodel.model')
    nomes = {}
    if 'Metadata/model_settings.config' in z.namelist():
        for o in ET.fromstring(z.read('Metadata/model_settings.config')).iterfind('object'):
            n = o.find("metadata[@key='name']")
            nomes[o.get('id')] = n.get('value') if n is not None else o.get('id')
    pecas = []
    for item in raiz.iterfind('c:build/c:item', NS):
        Ai, ti = matriz(item.get('transform'))
        o = principais[item.get('objectid')]
        partes = [(malha(o), np.eye(3), np.zeros(3))] if o.find('c:mesh', NS) is not None else []
        for comp in o.iterfind('c:components/c:component', NS):
            arq = comp.get(f"{{{NS['p']}}}path", '/3D/3dmodel.model').lstrip('/')
            partes.append((malha(objetos(arq)[comp.get('objectid')]), *matriz(comp.get('transform'))))
        Vs, Fs, k = [], [], 0
        for (V, F), Ac, tc in partes:
            Vs.append((V @ Ac + tc) @ Ai + ti)
            Fs.append(F + k)
            k += len(V)
        pecas.append({'nome': nomes.get(item.get('objectid'), item.get('objectid')), 'V': np.vstack(Vs),
                      'F': np.vstack(Fs), 'imprimivel': item.get('printable', '1') == '1'})
    return pecas, {n: z.read(n) for n in z.namelist() if n.startswith('Metadata/')}


def ler_gcode(txt):
    """Cabeçalho do Bambu Studio + extremos das extrusões do modelo (exclui o G-code fixo da máquina)."""
    cab = dict(re.findall(r'^; (total filament weight \[g\]|total filament length \[mm\]|max_z_height|'
                          r'filament_density|filament_diameter|total layer number)\s*:\s*(.+)$', txt[:6000], re.M))
    t = re.search(r'total estimated time: ([^;\n]+)', txt[:6000])
    cab['total estimated time'] = t.group(1).strip() if t else None
    pos, rel, feat, lo, hi = [0.0, 0.0, 0.0], False, None, [math.inf] * 3, [-math.inf] * 3
    for linha in txt.splitlines():
        if linha.startswith('; FEATURE:'):
            feat = linha[10:].strip()
            continue
        cmd = linha.split(';', 1)[0].split()
        if not cmd:
            continue
        if cmd[0] in ('G90', 'G91'):
            rel = cmd[0] == 'G91'
        elif cmd[0] in ('G0', 'G1', 'G2', 'G3'):  # shortcut: arcos G2/G3 contam só o ponto final
            e = 0.0
            for w in cmd[1:]:
                try:
                    val = float(w[1:])
                except ValueError:
                    continue
                i = 'XYZ'.find(w[0])
                if i >= 0:
                    pos[i] = pos[i] + val if rel else val
                elif w[0] == 'E':
                    e = val
            if e > 0 and feat not in (None, 'Custom'):
                lo = [min(a, b) for a, b in zip(lo, pos)]
                hi = [max(a, b) for a, b in zip(hi, pos)]
    return cab, lo, hi


def segundos(txt):
    h, mi, s = (int(x) if x else 0 for x in re.match(r'(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?', txt.strip()).groups())
    return h * 3600 + mi * 60 + s


def verificar_3mf(nome3mf, stls, densidade_ref=None):
    """Mesa do perfil, peças = STL atuais, G-code íntegro, massa e tempo do fatiamento."""
    area = f'3MF {nome3mf}'
    p = HW / nome3mf
    pecas, meta = ler_3mf(p)
    cfg = json.loads(meta['Metadata/project_settings.config'])
    pts = np.array([[float(v) for v in s.split('x')] for s in cfg['printable_area']])
    mesa_lo, mesa_hi, altura = pts.min(0), pts.max(0), float(cfg['printable_height'])
    perfil = {k: cfg.get(k) for k in ('printer_model', 'printer_settings_id', 'print_settings_id', 'filament_settings_id',
                                      'filament_type', 'curr_bed_type', 'nozzle_diameter', 'layer_height', 'wall_loops',
                                      'sparse_infill_density', 'enable_support', 'bed_exclude_area')}
    medidas[area] = {'sha256_16': sha(p), 'perfil': perfil, 'mesa_mm': [*mesa_lo, *mesa_hi, altura], 'pecas': {}}
    build = HW / 'build' / f'{p.stem}_output' / p.name
    if build.exists():
        za, zb_ = zipfile.ZipFile(p), zipfile.ZipFile(build)
        difs = sorted(n for n in set(za.namelist()) | set(zb_.namelist())
                      if n not in za.namelist() or n not in zb_.namelist() or za.read(n) != zb_.read(n))
        so_meta = all(n.endswith('.config') for n in difs)   # nomes/estatísticas da placa; modelo e G-code iguais
        reg(area, 'cópia em build/', 'OK' if so_meta else 'ALERTA',
            'idêntica à saída do fatiador' if not difs else f'modelo e G-code iguais; só difere em {difs}' if so_meta
            else f'difere de build/ em {difs}; qual é a vigente?')
    cli = HW / 'build' / f'{p.stem}.bambu-cli.json'
    if cli.exists():
        pre = json.loads(cli.read_text(encoding='utf-8'))['presets']
        ok = (pre['machine'] == cfg['printer_settings_id'] and pre['process'] == cfg['print_settings_id']
              and [f['preset'] for f in pre['filaments']] == cfg['filament_settings_id'])
        reg(area, 'perfil do projeto = perfil do 3MF', 'OK' if ok else 'FALHA',
            f"{cfg['printer_settings_id']} / {cfg['print_settings_id']} / {cfg['filament_settings_id']}")
    stl_malhas = {s.name: ler_stl(s) for s in stls}
    stl_metricas = {k: analisar_malha(*v) for k, v in stl_malhas.items()}
    solidos = []
    for pc in pecas:
        a = analisar_malha(pc['V'], pc['F'])
        lo, hi = pc['V'].min(0), pc['V'].max(0)
        dentro = bool((lo[:2] >= mesa_lo - 1e-6).all() and (hi[:2] <= mesa_hi + 1e-6).all() and hi[2] <= altura)
        medidas[area]['pecas'][pc['nome']] = {'malha': a, 'mesa_min_mm': np.round(lo, 2).tolist(),
                                             'mesa_max_mm': np.round(hi, 2).tolist()}
        reg(area, f"{pc['nome']}: malha", 'OK' if malha_valida(a) else 'FALHA',
            f"fechada={a['fechada']} orientada={a['orientacao_consistente']} componentes={a['componentes']} "
            f"gênero={a['genero']:.0f} volume={a['volume_cm3']} cm3")
        reg(area, f"{pc['nome']}: dentro da mesa", 'OK' if dentro and abs(lo[2]) < 1e-3 and pc['imprimivel'] else 'FALHA',
            f"x {lo[0]:.1f}..{hi[0]:.1f}, y {lo[1]:.1f}..{hi[1]:.1f}, z {lo[2]:.2f}..{hi[2]:.1f} mm "
            f"(mesa {mesa_lo[0]:.0f}..{mesa_hi[0]:.0f} x {mesa_lo[1]:.0f}..{mesa_hi[1]:.0f}, altura {altura:.0f}); "
            f"folga mínima à borda {min(*(lo[:2] - mesa_lo), *(mesa_hi - hi[:2])):.1f} mm")
        st = stl_metricas.get(pc['nome'])
        if st:
            # mesma forma, mesmo com outra triangulação: diferença simétrica com as caixas alinhadas (a placa só translada)
            Vs, Fs = stl_malhas[pc['nome']]
            B = solido(Vs - Vs.min(0), Fs)
            dif = math.inf
            for k in range(4):   # o fatiador pode girar a peça em torno de z
                cs, sn = round(math.cos(k * math.pi / 2)), round(math.sin(k * math.pi / 2))
                Vr = pc['V'] @ np.array([[cs, sn, 0], [-sn, cs, 0], [0, 0, 1]])
                A = solido(Vr - Vr.min(0), pc['F'])
                dif = min(dif, (A - B).volume() + (B - A).volume())
            igual = dif < 0.01 and np.allclose(sorted(st['caixa_mm']), sorted(a['caixa_mm']), atol=0.01)
            reg(area, f"{pc['nome']}: mesma geometria do STL atual", 'OK' if igual else 'FALHA',
                f"diferença simétrica {dif:.4f} mm3; triângulos {a['triangulos']}/{st['triangulos']}, volume "
                f"{a['volume_cm3']}/{st['volume_cm3']} cm3")
        solidos.append(solido(pc['V'], pc['F']))
    if len(solidos) > 1:
        gap = min(a.min_gap(b, 50) for i, a in enumerate(solidos) for b in solidos[i + 1:])
        reg(area, 'distância entre peças na placa', 'OK' if gap >= 1 else 'ALERTA', f'{gap:.2f} mm')
    # G-code embutido: íntegro, dentro da mesa, massa e tempo
    gc = meta.get('Metadata/plate_1.gcode')
    md5 = meta.get('Metadata/plate_1.gcode.md5', b'').decode().strip().lower()
    reg(area, 'G-code embutido íntegro (md5)', 'OK' if gc and hashlib.md5(gc).hexdigest() == md5 else 'FALHA',
        f'md5 {md5[:12]}…')
    gb = HW / 'build' / f'{p.stem}_output' / 'plate_1.gcode'
    if gb.exists() and gc:
        reg(area, 'G-code = build/plate_1.gcode', 'OK' if gb.read_bytes() == gc else 'ALERTA', gb.relative_to(RAIZ).as_posix())
    cab, lo, hi = ler_gcode(gc.decode('utf-8', 'replace'))
    dentro = all(lo[i] >= mesa_lo[i] - 1e-6 and hi[i] <= mesa_hi[i] + 1e-6 for i in (0, 1)) and hi[2] <= altura
    reg(area, 'extrusões do modelo dentro da mesa', 'OK' if dentro else 'FALHA',
        f'x {lo[0]:.1f}..{hi[0]:.1f}, y {lo[1]:.1f}..{hi[1]:.1f}, z até {hi[2]:.2f} mm')
    info = ET.fromstring(meta['Metadata/slice_info.config'])
    peso = float(cab['total filament weight [g]'])
    comp = float(cab['total filament length [mm]'])
    dens, diam = float(cab['filament_density']), float(cab['filament_diameter'])
    peso_calc = comp * math.pi * (diam / 2) ** 2 * dens / 1000
    vol_pecas = sum(medidas[area]['pecas'][k]['malha']['volume_cm3'] for k in medidas[area]['pecas'])
    pred = float(info.find(".//metadata[@key='prediction']").get('value'))
    peso_info = float(info.find(".//metadata[@key='weight']").get('value'))
    medidas[area]['fatiamento'] = {
        'massa_g': peso, 'comprimento_m': comp / 1000, 'densidade': dens, 'tempo': cab['total estimated time'],
        'tempo_s': pred, 'camadas': cab.get('total layer number'), 'volume_solido_cm3': vol_pecas,
        'massa_se_macico_g': round(vol_pecas * dens, 1), 'fracao_preenchida': round(peso / (vol_pecas * dens), 3)}
    coerente = abs(peso - peso_calc) < 0.5 and abs(peso - peso_info) < 0.01 and 0.2 < peso / (vol_pecas * dens) <= 1
    reg(area, 'massa do fatiamento', 'OK' if coerente else 'FALHA',
        f'{peso:.1f} g ({comp / 1000:.1f} m de filamento; recalculado {peso_calc:.1f} g); peças maciças pesariam '
        f'{vol_pecas * dens:.0f} g → {100 * peso / (vol_pecas * dens):.0f}% preenchido; tempo {cab["total estimated time"]}')
    return medidas[area]['fatiamento']


# ---------------------------------------------------------------- CAD e medições no conjunto montado

def constantes(p):
    """Só as atribuições aritméticas do topo do script de CAD; o CAD em si não roda (ele reescreve arquivos)."""
    ns = {'sqrt': math.sqrt, 'radians': math.radians}
    for no in ast.parse(p.read_text(encoding='utf-8')).body:
        if not isinstance(no, ast.Assign):
            continue
        if any(not (isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id in ns)
               for n in ast.walk(no.value) if isinstance(n, (ast.Call, ast.Lambda))):
            continue
        try:
            exec(compile(ast.Module([no], []), p.name, 'exec'), ns)
        except NameError:
            pass  # depende de geometria que não avaliamos
    return ns


def caixa(x0, x1, y0, y1, z0, z1):
    return m.Manifold.cube((x1 - x0, y1 - y0, z1 - z0)).translate((x0, y0, z0))


N45 = np.array([0, 1, -1]) / R2  # normal dos planos a 45° (y = z + k), aponta para o lado y - z maior
U45 = np.array([0, 1, 1]) / R2   # direção ao longo do plano, para cima e para a frente


def placa45(x0, x1, mu0, mu1, nu0, nu1):
    """Chapa inclinada a 45°: mu ao longo do plano, nu na normal (nu = (y - z)/√2)."""
    return m.Manifold.hull_points(np.array([[x, 0, 0] + mu * U45 + nu * N45
                                            for x in (x0, x1) for mu in (mu0, mu1) for nu in (nu0, nu1)]))


def cilindro_x(r, x0, x1, y, z):
    return m.Manifold.cylinder(x1 - x0, r, r, 64).rotate((0, 90, 0)).translate((x0, y, z))


def fronteira(livre_em, a, b, tol=0.005):
    """livre_em(a) é verdadeiro e livre_em(b) falso: devolve o último valor livre (busca binária)."""
    assert livre_em(a) and not livre_em(b), (a, b)
    while abs(b - a) > tol:
        meio = (a + b) / 2
        a, b = (meio, b) if livre_em(meio) else (a, meio)
    return a


# ---------------------------------------------------------------- óptica paraxial (lente fina, como o CAD)

def tan_olho(s, e, U, E, F):
    """Tangente do ângulo em que o olho vê o ponto s da tela (mm do eixo da lente) com o olho a e mm do eixo.
    Traça o raio tela -> lente -> olho e resolve a inclinação que chega à pupila. Dá s/NEAR - e/D."""
    a = (e - s * (1 - E / F)) / (U + E - E * U / F)
    return -(a - (s + a * U) / F)


def dist_imagem(U, E, F):
    return math.inf if U >= F else U * F / (F - U) + E


def near(U, E, F):
    return U + E - E * U / F


def placa_inclinada(t, n, theta=math.pi / 4):
    """Lâmina de espessura t a theta: encurtamento aparente sagital/tangencial e desvio lateral (mm)."""
    tl = math.asin(math.sin(theta) / n)
    L = t / math.cos(tl)
    return (L * (math.cos(theta - tl) - 1 / n), L * (math.cos(theta - tl) - math.cos(theta) ** 2 / (n * math.cos(tl) ** 2)),
            t * math.sin(theta - tl) / math.cos(tl))


def raios(c, x_olho, lado, pupila=2.0):
    """Raios olho -> combinador -> lente -> espelho -> tela: traçados desdobrados e dobrados de volta ao espaço real.
    Desdobrado: o olho olha para +z; lente em w = E, tela em w = E + U (planos refletores ideais do CAD)."""
    E, U, F, K1, K2 = c['E'], c['U'], c['FOCAL'], c['K_COMB'], c['K_ESP']
    N = near(U, E, F)
    ax = lado * c['EIXOS'] / 2
    R1 = lambda p: np.array([p[0], p[2] + K1, p[1] - K1])  # reflexão no combinador (y = z + K1)
    R2_ = lambda p: np.array([p[0], p[2] + K2, p[1] - K2])  # reflexão no espelho (y = z + K2)
    pup = [(0.0, 0.0)] + [(pupila * math.cos(t), pupila * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 8, endpoint=False)]
    campo = [(sx, sv) for sx in np.linspace(-c['VP_W'] / 2, c['VP_W'] / 2, 5) for sv in np.linspace(-c['VP_H'] / 2, c['VP_H'] / 2, 5)]
    saida = []
    for px, pv in pup:
        for sx, sv in campo:
            def eixo(p, s):  # inclinação olho->lente, altura na lente e inclinação lente->tela
                a = (s - p * (1 - U / F)) / N
                hl = p + a * E
                return a, hl, a - hl / F
            ex = x_olho + px - ax
            axx, hlx, apx = eixo(ex, sx)
            av, hlv, apv = eixo(pv, sv)

            def q(w):
                return np.array([ax + (ex + axx * w if w <= E else hlx + apx * (w - E)),
                                 pv + av * w if w <= E else hlv + apv * (w - E), w])
            w1 = (K1 - pv) / (av - 1)                                # cruza o combinador
            w2 = (2 * K1 - K2 - hlv + apv * E) / (apv - 1)           # cruza o espelho (imagem dele no desdobrado)
            assert 0 < w1 < E < w2 < E + U, (w1, w2)
            seg = [(q(0), q(w1)), (R1(q(w1)), R1(q(E))), (R1(q(E)), R1(q(w2))), (R2_(R1(q(w2))), R2_(R1(q(E + U))))]
            assert abs(seg[3][1][2] - c['Z_TELA']) < 1e-9 and abs(seg[3][1][1] - (c['Y_ESP'] + sv)) < 1e-9
            saida.append({'pupila': (px, pv), 'campo': (sx, sv), 'seg': seg})
    return saida


def tubo(a, b, r=0.05, corte=0.3):
    """Raio engrossado (0,1 mm), encurtado 0,3 mm nas pontas, onde encostam espelho, lente e tela."""
    d = (b - a) / np.linalg.norm(b - a)
    a, b = a + d * corte, b - d * corte
    cantos = np.array([[i, j, k] for i in (-r, r) for j in (-r, r) for k in (-r, r)])
    return m.Manifold.hull_points(np.vstack([a + cantos, b + cantos]))


def headset_js(optica, largura, dpr, ipds):
    """Roda o src/headset.js de verdade (node, só leitura) e devolve o layout de cada IPD."""
    js = (f"import {{ headsetLayout }} from {json.dumps((RAIZ / 'src' / 'headset.js').as_uri())};\n"
          "import { readFileSync } from 'node:fs';\n"
          "const { optica, largura, dpr, ipds } = JSON.parse(readFileSync(0, 'utf8'));\n"
          "console.log(JSON.stringify(ipds.map((ipd) => headsetLayout(optica, largura, dpr, ipd))));")
    r = subprocess.run(['node', '--input-type=module', '-e', js], input=json.dumps(
        {'optica': optica, 'largura': largura, 'dpr': dpr, 'ipds': ipds}), capture_output=True, text=True, timeout=60, cwd=RAIZ)
    if r.returncode:
        raise RuntimeError(r.stderr.strip()[:400])
    return json.loads(r.stdout)


def optica_no_bundle(arq):
    """Valores de optica.json que o Vite embutiu no bundle (o app empacotado não relê o JSON)."""
    t = arq.read_text(encoding='utf-8', errors='replace')
    mo = re.search(r'\{[^{}]*near_mm:[^{}]*\}', t)
    if not mo:
        return None
    out = {}
    for k, tok in re.findall(r'(\w+):(\[[^\]]*\]|[^,}]+)', mo.group(0)):
        try:
            out[k] = json.loads(tok)
        except ValueError:
            defs = list(re.finditer(r'(?<![\w$])' + re.escape(tok) + r'=(\[[^\]]*\]|-?[\d.]+(?:e-?\d+)?)', t[:mo.start()]))
            out[k] = json.loads(defs[-1].group(1)) if defs else None
    return out


# ================================================================ execução

def principal():
    entradas = sorted([*HW.glob('*.stl'), *HW.glob('*.3mf'), HW / 'optica.json', HW / 'holokit_caseiro.py',
                       HW / 'suporte_celular.py', HW / 'tampa_vr.py', RAIZ / 'src' / 'headset.js'])
    medidas['entradas_sha256_16'] = {p.relative_to(RAIZ).as_posix(): sha(p) for p in entradas if p.exists()}

    # ---------- 1. malhas STL
    for p in sorted(HW.glob('*.stl')):
        a = analisar_malha(*ler_stl(p))
        medidas.setdefault('stl', {})[p.name] = a
        reg('STL', p.name, 'OK' if malha_valida(a) else 'FALHA',
            f"{a['triangulos']} triângulos, fechada={a['fechada']}, orientada={a['orientacao_consistente']}, "
            f"componentes={a['componentes']}, gênero={a['genero']:.0f}, degenerados={a['degenerados']}, "
            f"caixa {' x '.join(f'{v:.1f}' for v in a['caixa_mm'])} mm, {a['volume_cm3']} cm3, manifold3d={a['manifold3d']}")
        apoio, pontes = mesa_e_pontes(*ler_stl(p))
        a['mesa_cm2'], a['pontes'] = apoio, pontes
        maior = max(pontes, key=lambda b: b['area_mm2'], default=None)
        reg('Impressão', p.name, 'INFO', f'{apoio} cm2 apoiados na mesa; {len(pontes)} níveis com face no ar (pontes, sem suporte)'
            + (f"; maior em z={maior['z_mm']} mm, {maior['extensao_mm'][0]} x {maior['extensao_mm'][1]} mm" if maior else ''))

    # ---------- 2. 3MF, mesa do perfil, G-code e massa
    hk = verificar_3mf('holokit_caseiro.3mf', [HW / 'holokit_caseiro_direita.stl', HW / 'holokit_caseiro_esquerda.stl'])
    verificar_3mf('suporte_celular.3mf', [HW / 'suporte_celular.stl'])
    vr = verificar_3mf('tampa_vr.3mf', [HW / 'tampa_vr.stl'])
    doc = (HW / 'MONTAGEM.md').read_text(encoding='utf-8')
    for nome, fat in (('headset', hk), ('tampa VR', vr)):
        hm = {divmod(int(fat['tempo_s'] / 60), 60), divmod(round(fat['tempo_s'] / 60), 60)}  # o doc pode truncar ou arredondar
        citado = f"{round(fat['massa_g'])} g" in doc and any(f'{h} h {mi} min' in doc for h, mi in hm)
        reg('Docs', f'MONTAGEM.md cita massa e tempo do fatiamento atual ({nome})', 'OK' if citado else 'ALERTA',
            f"fatiamento: {fat['massa_g']:.0f} g, {fat['tempo']}")

    # ---------- 3. CAD: constantes, optica.json e STL coerentes entre si
    c = constantes(HW / 'holokit_caseiro.py')
    optica = json.loads((HW / 'optica.json').read_text(encoding='utf-8'))
    esperado = {'focal_mm': c['FOCAL'], 'dist_imagem_mm': c['DIST_IMAGEM'], 'tela_lente_mm': round(c['U'], 2),
                'lente_olho_mm': c['E'], 'near_mm': round(c['NEAR'], 2), 'viewport_mm': [c['VP_W'], c['VP_H']],
                'eixos_mm': c['EIXOS'], 'eixo_base_mm': c['EIXO_BASE'], 'marca_mm': c['MARCA'],
                'olho_em_relacao_tela_mm': [0, round(-(c['Y_APOIO'] + 2.6), 2), round(-c['Z_TELA'], 2)]}
    dif = {k: (optica.get(k), v) for k, v in esperado.items() if optica.get(k) != v}
    reg('Óptica', 'optica.json = constantes atuais do CAD', 'FALHA' if dif else 'OK',
        f'divergências: {dif}' if dif else f"focal {c['FOCAL']} mm, tela→lente {c['U']:.2f}, lente→olho {c['E']}, near {c['NEAR']:.2f}")
    medidas['cad'] = {k: round(v, 4) for k, v in c.items() if isinstance(v, (int, float)) and k.isupper()}
    usos = [p.name for p in (RAIZ / 'src').rglob('*.js') if 'olho_em_relacao_tela' in p.read_text(encoding='utf-8')]
    reg('Óptica', 'olho_em_relacao_tela_mm', 'INFO', f"campo não é lido por src/ ({usos or 'nenhum uso'})")

    XL = c['XL']
    Vd, Fd = ler_stl(HW / 'holokit_caseiro_direita.stl')
    Ve, Fe = ler_stl(HW / 'holokit_caseiro_esquerda.stl')
    ymin = 27 + c['K_COMB'] - (c['ESP_LAMINA'] / 2 + 2.5) * R2          # pé do trilho do combinador
    ymax = c['Z_TELA'] - 0.8 + c['K_ESP'] + 3 * R2                      # topo da tampa do espelho (depende da focal)
    exp_lo, exp_hi = np.array([14, ymin, 0]), np.array([86, ymax, XL])
    ok = np.allclose(Vd.min(0), exp_lo, atol=0.01) and np.allclose(Vd.max(0), exp_hi, atol=0.01)
    reg('Dimensões', 'STL direita = CAD atual (incl. altura que depende da focal)', 'OK' if ok else 'FALHA',
        f'min {np.round(Vd.min(0), 2).tolist()} max {np.round(Vd.max(0), 2).tolist()} (esperado {np.round(exp_lo, 2).tolist()} '
        f'{np.round(exp_hi, 2).tolist()})')
    # STL de impressão -> referencial do CAD (determinante +1 nos dois: não inverte a malha)
    dire = solido(np.c_[XL - Vd[:, 2], Vd[:, 1], Vd[:, 0]], Fd)
    esq = solido(np.c_[Ve[:, 2] - XL, Ve[:, 1], -Ve[:, 0]], Fe)
    assim = (dire.mirror((1, 0, 0)) - esq).volume() + (esq - dire.mirror((1, 0, 0))).volume()
    reg('Dimensões', 'metade esquerda = espelho da direita', 'OK' if assim < 1e-3 else 'FALHA', f'diferença {assim:.4f} mm3')
    conj = dire + esq
    sobre = (dire ^ esq).volume()
    reg('Encaixes', 'metades só se tocam na face de colagem', 'OK' if sobre < 1e-3 and dire.min_gap(esq, 1) < 1e-3 else 'FALHA',
        f'sobreposição {sobre:.4f} mm3')
    Vc = np.c_[XL - Vd[:, 2], Vd[:, 1], Vd[:, 0]]
    tri = Vc[Fd]
    face = np.all(np.abs(tri[:, :, 0]) < 1e-4, axis=1)
    area_cola = np.linalg.norm(np.cross(tri[face, 1] - tri[face, 0], tri[face, 2] - tri[face, 0]), axis=1).sum() / 2
    reg('Encaixes', 'área de colagem entre as metades', 'INFO', f'{area_cola / 100:.1f} cm2 (face x = 0, já sem os 3 furos)')

    livre = lambda forma: (conj ^ forma).volume() < 1e-4
    Y_AP, Z_T, YL = c['Y_APOIO'], c['Z_TELA'], c['Y_LENTE']
    # controles: um raio que atravessa a placa da lente fora da janela tem de ser pego; um no ar livre, não
    assert not livre(tubo(np.array([32.0, YL - 6, 72.0]), np.array([32.0, YL + 4, 72.0]))), 'teste de bloqueio cego'
    assert livre(tubo(np.array([32.0, 0.0, 1.0]), np.array([32.0, 0.0, 17.0]))), 'teste de bloqueio vê fantasma'
    med = medidas.setdefault('encaixes_mm', {})

    # celular: fenda do berço, comprimento livre, altura do apoio e do encosto (câmeras)
    zf = fronteira(lambda z: livre(caixa(-60, 60, Y_AP + 0.5, Y_AP + 3.5, z, Z_T + 1)), Z_T + 0.9, 60)
    zb = fronteira(lambda z: livre(caixa(-60, 60, Y_AP + 0.5, Y_AP + 3.5, Z_T + 1, z)), Z_T + 1.1, 100)
    xh = fronteira(lambda x: livre(caixa(-x, x, Y_AP + 0.05, Y_AP + c['CEL_ALT'], Z_T + 0.05, Z_T + c['CEL_ESP'])), 60, 90)
    ya = fronteira(lambda y: livre(caixa(-60, 60, y, Y_AP + 10, Z_T + 1, Z_T + 7)), Y_AP + 9, Y_AP - 10)
    # encosto: baixo nas pontas (câmeras, |x| > 35) e mais alto no centro; a face do centro pode estar recuada
    ye = fronteira(lambda y: livre(caixa(35, 60, y, Y_AP + 60, zb - 0.5, zb + 3)), Y_AP + 40, Y_AP + 1)
    yc = fronteira(lambda y: livre(caixa(-5, 5, y, Y_AP + 60, zb - 0.5, zb + 3)), Y_AP + 55, Y_AP + 1)
    zt = fronteira(lambda z: livre(caixa(-5, 5, yc - 6, yc - 1, Z_T + 1, z)), Z_T + 1.1, 100)
    med['celular'] = {'fenda_z': [round(zf, 2), round(zb, 2)], 'fenda_espessura': round(zb - zf, 2),
                      'comprimento_livre': round(2 * xh, 2), 'apoio_y': round(ya, 2), 'encosto_acima_do_apoio': round(ye - ya, 2),
                      'encosto_centro_acima_do_apoio': round(yc - ya, 2), 'encosto_centro_z': round(zt, 3)}
    reg('Encaixes', 'berço do celular', 'OK' if zb - zf > c['CEL_ESP'] and 2 * xh > c['CEL_COMP'] else 'FALHA',
        f"fenda {zb - zf:.2f} mm para {c['CEL_ESP']} mm (folga {zb - zf - c['CEL_ESP']:.2f}); comprimento {2 * xh:.1f} mm: "
        f"16 Pro 149,6 (folga {2 * xh - 149.6:.1f}), 15 Pro 146,6 (folga {2 * xh - 146.6:.1f}); apoio em y={ya:.2f} "
        f"(CAD {Y_AP:.2f}); encosto {ye - ya:.1f} mm acima do apoio nas pontas e {yc - ya:.1f} mm no centro "
        f"(face do centro em z={zt:.2f}, {zt - zb:.2f} mm atrás da do encosto baixo)")
    sem_capa = 'tire a capa' in doc.lower()
    reg('Encaixes', 'celular com capa', 'OK' if sem_capa else 'ALERTA',
        f'a fenda tem {zb - zf:.2f} mm: capa de 1 mm por lado já não entra; '
        + ('MONTAGEM.md manda tirar a capa' if sem_capa else 'MONTAGEM.md não manda tirar a capa'))
    reg('Encaixes', 'tela tremendo no berço', 'INFO',
        f"o celular pode correr ±{(zb - zf - c['CEL_ESP']) / 2:.2f} mm em z e ±{xh - 146.6 / 2:.1f} mm em x (15 Pro); "
        'efeito na imagem na seção de sensibilidade')
    if 'duas posições de paisagem' in doc:
        reg('Docs', 'dica de polarização: girar entre as duas paisagens', 'ALERTA',
            'girar 180° no plano da tela não muda a direção da polarização linear da OLED: as duas paisagens refletem igual no '
            f'combinador. E o encosto sobe {ye - ya:.0f} mm atrás do celular com {zb - zf - c["CEL_ESP"]:.2f} mm de folga: o ressalto '
            'das câmeras (alguns mm) só cabe virado para cima, então só uma paisagem encaixa (inferido; módulo não medido)')
    if 'empacotar' not in doc and 'npm run build' not in doc:
        reg('Docs', 'regerar optica.json não chega ao app', 'ALERTA',
            'a óptica é embutida no build (dist/ servido ao celular e app-windows/); MONTAGEM.md passo 2 diz só que o app usa '
            'optica.json, sem mandar rodar npm run empacotar depois de mudar FOCAL')
    apoio_ok = abs(ya - Y_AP) < 0.02
    reg('Óptica', 'apoio do celular no STL = eixo_base do optica.json', 'OK' if apoio_ok else 'FALHA',
        f"centro do viewport {c['Y_ESP'] - ya:.2f} mm acima do apoio medido (optica.json {optica['eixo_base_mm']})")

    # entalhe da marca de alinhamento (o render desenha a linha em marca_mm)
    xm = optica['marca_mm']
    entalhe = livre(caixa(xm - 0.4, xm + 0.4, Y_AP + 2.2, Y_AP + 3.8, 70.6, Z_T - 0.6))
    vizinho = not livre(caixa(xm - 3.4, xm - 2.6, Y_AP + 2.2, Y_AP + 3.8, 70.6, Z_T - 0.6))
    reg('Óptica', 'entalhe da aba na posição da marca do render', 'OK' if entalhe and vizinho else 'FALHA',
        f'entalhe aberto em x = ±{xm} mm e aba fechada ao lado')

    # cartão da lente: vão vertical, comprimento livre, curso lateral
    yp = fronteira(lambda y: livre(caixa(5, 60, y, YL + 1.5, 21.2, 21.8)), YL + 1.4, YL - 5)
    yt = fronteira(lambda y: livre(caixa(5, 60, YL, y, 21.2, 23.8)), YL + 0.1, YL + 5)
    zl = fronteira(lambda z: livre(caixa(5, 60, YL - 0.95, YL + 1.6, z, 46)), 45, 10)
    zh = fronteira(lambda z: livre(caixa(5, 60, YL - 0.95, YL + 1.6, 46, z)), 47, 90)
    xc = fronteira(lambda x: livre(caixa(3, x, YL - 0.95, YL + 1.6, zl + 0.05, zh - 0.05)), 72, XL)
    xc0 = fronteira(lambda x: livre(caixa(x, 30, YL - 0.95, YL + 1.6, zl + 0.05, zh - 0.05)), 29, -XL)
    centro_min, centro_max = xc0 + 69 + 29, xc - 40   # cartão: borda interna a 29 mm e externa a 40 mm do centro óptico
    med['cartao_lente'] = {'piso_y': round(yp, 2), 'teto_y': round(yt, 2), 'vao_y': round(yt - yp, 2),
                           'z_livre': [round(zl, 2), round(zh, 2)], 'canal_x': [round(xc0, 2), round(xc, 2)],
                           'centro_optico_x_possivel': [round(centro_min, 2), round(centro_max, 2)]}
    reg('Encaixes', 'cartão da lente 69 x 49 mm', 'OK' if zh - zl > 49 and yt - yp > 2 else 'FALHA',
        f'49 mm em {zh - zl:.2f} mm (folga {zh - zl - 49:.2f}, apertado para corte a estilete; centro óptico em z '
        f'{zl + 24.5:.1f}..{zh - 24.5:.1f}, nominal {c["D_COMB"]:.0f}); vão de {yt - yp:.2f} mm para a espessura da lente (não informada)')
    deg_mm = (1 / c['NEAR'] - 1 / dist_imagem(c['U'], c['E'], c['FOCAL'])) * GRAU
    pior = max(c['EIXOS'] / 2 - centro_min, centro_max - c['EIXOS'] / 2)
    no_batente = abs(centro_max - c['EIXOS'] / 2) < 0.05
    reg('Encaixes', 'trava lateral do cartão da lente', 'ALERTA',
        (f'batente externo em x = ±{xc:.2f}: empurrado para fora, o centro óptico fica em {centro_max:.2f} mm (nominal '
         f"{c['EIXOS'] / 2:.0f}). Nada o mantém lá: " if no_batente else
         f'o canal dos cartões vai de x={xc0:.1f} a {xc:.1f} mm e nada prende o cartão em x: ')
        + f"o cartão corre até {centro_max - centro_min:.1f} mm para dentro (centro em {centro_min:.1f}) no vão de "
        f'{yt - yp:.2f} mm. Cada mm desloca a imagem daquele olho {deg_mm:.2f}°: até {pior * deg_mm:.1f}° de erro de convergência'
        + ('; uma gota de cola ou fita no cartão já encostado resolve' if no_batente else ''))

    # combinador: vão dos trilhos, batente, largura
    nu0 = c['K_COMB'] / R2
    mu = lambda z: (2 * z + c['K_COMB']) / R2   # mu do ponto do plano do combinador na profundidade z
    na = fronteira(lambda n: livre(placa45(73.3, 75.7, mu(30), mu(60), n, nu0)), nu0 - 0.1, nu0 - 10)
    nb = fronteira(lambda n: livre(placa45(73.3, 75.7, mu(30), mu(60), nu0, n)), nu0 + 0.1, nu0 + 10)
    mt = fronteira(lambda t: livre(placa45(-75, 75, t - 55, t, nu0 - 2, nu0 + 2)), mu(40), mu(80))
    xw = fronteira(lambda x: livre(placa45(-x, x, mu(40), mu(50), nu0 - 2, nu0 + 2)), 70, 80)
    baixo = (mt - 55) * U45 + (nu0 + 2) * N45
    med['combinador'] = {'vao_normal': round(nb - na, 3), 'centro_vao_desvio': round((na + nb) / 2 - nu0, 3),
                         'batente_mu': round(mt, 2), 'centro_vidro_desvio_ao_longo': round(mt - 27.5 - mu(c['D_COMB']), 2),
                         'largura_livre': round(2 * xw, 2), 'borda_inferior_yz': [round(baixo[1], 1), round(baixo[2], 1)]}
    reg('Encaixes', 'combinador 150 x 55 x 4 mm', 'OK' if nb - na > 4 and 2 * xw > 150 else 'FALHA',
        f'vão dos trilhos {nb - na:.2f} mm para 4 mm (acrílico de 2 mm: calçar); largura livre {2 * xw:.1f} mm '
        f'(1 mm por lado, 2 mm de trilho); no batente o centro do vidro fica {mt - 27.5 - mu(c["D_COMB"]):+.2f} mm do '
        f'centro óptico, borda de baixo {-baixo[1]:.1f} mm abaixo dos olhos e {baixo[2]:.1f} mm à frente')

    # pinos de filamento 1,75 (posições do laço de furos em metade(), holokit_caseiro.py)
    furos = []
    for z, y in ((78, Y_AP - 2), (16, 60), (Z_T + c['CEL_ESP'] + 2.3, Y_AP + 10)):
        if not livre(cilindro_x(0.5, -7.9, 7.9, y, z)):
            reg('Encaixes', f'furo de pino em z={z:.1f} y={y:.1f}', 'FALHA', 'não encontrado no STL')
            continue
        r = fronteira(lambda r: livre(cilindro_x(r, -7.9, 7.9, y, z)), 0.5, 1.6)
        prof = fronteira(lambda L: livre(cilindro_x(0.5, 0.05, L, y, z)), 1, 30)
        furos.append((2 * r, prof))
    dmin = min(f[0] for f in furos)
    med['pinos'] = {'diametro_livre': round(dmin, 3), 'profundidade_por_metade': round(min(f[1] for f in furos), 2)}
    reg('Encaixes', 'furos dos pinos (filamento 1,75 ± 0,05)', 'OK' if len(furos) == 3 else 'FALHA',
        f'{len(furos)} furos alinhados nas duas metades, Ø livre {dmin:.3f} mm (folga {dmin - 1.80:.2f} a {dmin - 1.70:.2f} mm '
        f'no diâmetro; furo impresso costuma fechar 0,1–0,2 mm), {furos[0][1] if furos else 0:.1f} mm por metade: pino ≤ '
        f'{2 * min(f[1] for f in furos):.0f} mm')

    # zona dos óculos
    zo = fronteira(lambda z: livre(caixa(-72, 72, -30, 30, -5, z)), c['ZONA_OCULOS_Z'], 60)
    reg('Encaixes', 'zona livre para óculos', 'OK' if zo >= c['ZONA_OCULOS_Z'] else 'FALHA',
        f"nada rígido até z = {zo:.1f} mm à frente dos olhos em |x| < 72, |y| < 30 (CAD exige {c['ZONA_OCULOS_Z']})")

    # ---------- 3b. distância tela–lente: desdobrada, U = z_tela + K_espelho - y_lente (independe da altura do raio)
    U, E, F = c['U'], c['E'], c['FOCAL']
    img = lambda du: dist_imagem(U + du, E, F) / 1000
    nuK = c['K_ESP'] / R2
    Ks = [fronteira(lambda n: livre(placa45(5, 60, mz - 1, mz + 1, nuK - 3, n)), nuK - 0.5, nuK + 3) * R2
          for mz in ((2 * z + c['K_ESP']) / R2 for z in (30, 46, 65))]
    zfi = fronteira(lambda z: livre(caixa(5, 60, 30, 45, 60, z)), 61, 80)            # face interna da parede da frente
    zpo = fronteira(lambda z: livre(caixa(67, 72, Y_AP + 20, Y_AP + 40, z, Z_T + 1)), Z_T + 0.9, 60)  # postes das pontas
    jan = [fronteira(lambda z: livre(caixa(20, 40, YL - 2.5, YL - 1.5, z, 46)), 45, 10),
           fronteira(lambda z: livre(caixa(20, 40, YL - 2.5, YL - 1.5, 46, z)), 47, 90),
           fronteira(lambda x: livre(caixa(x, 30, YL - 2.5, YL - 1.5, 40, 50)), 29, -10),
           fronteira(lambda x: livre(caixa(30, x, YL - 2.5, YL - 1.5, 40, 50)), 31, 90)]

    def cabe(th, L=146.6, A=70.6, liv=livre):
        """Faixa de z da quina tela/base em que o celular inclinado th graus (+ = topo para trás) cabe apoiado."""
        cel = m.Manifold.cube((L, A, c['CEL_ESP'])).translate((-L / 2, 0, 0)).rotate((th, 0, 0))
        cel = cel.translate((0, Y_AP + 0.01 - cel.bounding_box()[1], 0))
        ok = [s for s in np.arange(zf - 0.5, zb - c['CEL_ESP'] + 0.5, 0.01) if liv(cel.translate((0, 0, s)))]
        return (ok[0], ok[-1]) if ok else None
    alturas = {'base': c['EIXO_BASE'] - c['VP_H'] / 2, 'centro': c['EIXO_BASE'], 'topo': c['EIXO_BASE'] + c['VP_H'] / 2}

    def inclinacao(liv=livre):
        tt = fronteira(lambda t: cabe(t, liv=liv) is not None, 0, 10, 0.02)
        tf = fronteira(lambda t: cabe(-t, liv=liv) is not None, 0, 10, 0.02)
        return tt, tf, {k: [cabe(th, liv=liv)[0] + h * math.tan(math.radians(th)) - Z_T for th in (-tf, tt)]
                        for k, h in alturas.items()}
    th_tras, th_frente, inclinado = inclinacao()
    # tira de EVA da MONTAGEM no encosto central (rígida: limite sem compressão)
    e_eva = 1.5
    eva = caixa(-10, 10, ye + 0.5, yc - 0.5, zt - e_eva, zt)   # só a parte acima do encosto baixo, onde a face é zt
    assert livre(eva) and not livre(eva.translate((0, 0, 0.1))), 'EVA fora da face do encosto central'
    folga_eva = zt - e_eva - (zf + c['CEL_ESP'])
    eva_tras, eva_frente, eva_incl = inclinacao(lambda f: ((conj + eva) ^ f).volume() < 1e-4)
    ds, dt, _ = placa_inclinada(4.0, 1.49)
    t_l, n_l = 2.0, 1.49   # lente PMMA de 2 mm suposta; Fresnel ≈ plano-convexa: plano principal t/n dentro, a partir da face lisa
    orc = {  # contribuição para U (mm): (mín, máx); o CAD supõe 0 em todas
        'celular solto na fenda, em pé': (zf - Z_T, zb - c['CEL_ESP'] - Z_T),
        'celular inclinado: centro da imagem': tuple(inclinado['centro']),
        'celular inclinado: topo da imagem': tuple(sorted(inclinado['topo'])),
        'lente 2 mm: ranhuras para cima / para baixo': (1 - t_l, 1 - t_l * (1 - 1 / n_l)),
        'cartão erguido até o lábio traseiro': (-(yt - yp - t_l), 0.0),
        'fita sob o espelho 0,1 a 1 mm': (-R2, -0.1 * R2),
        'espelho acrílico 2 mm, face de trás (tangencial / sagital)': (-dt, -ds),
        'espelho de 1ª superfície 1 a 2 mm (dica da MONTAGEM)': (-2 * R2, -R2),
        'OLED sob o vidro da tela (estimativa 0,6–0,9 mm, n 1,5)': (0.4, 0.6),
        'escala da impressão ±0,3% (estimativa)': (-0.003 * U, 0.003 * U)}
    tipico = zf - Z_T + 1 - t_l * (1 - 1 / n_l) - 0.1 * R2 + 0.5   # celular na aba, ranhuras para baixo, fita fina, OLED
    L1 = {r: zfi - r + Ks[1] - yp for r in (0.1, 0.3, 0.5)}         # piso da lente -> tampa, orelha r mm da parede
    medidas['distancia_tela_lente'] = {
        'U_cad_mm': round(U, 3), 'imagem_m_U_menos_1_0_mais_1': [round(img(d), 3) for d in (-1, 0, 1)],
        'dioptrias_por_mm': round(1000 / dist_imagem(U - 0.5, E, F) - 1000 / dist_imagem(U + 0.5, E, F), 3),
        'superficies_mm': {'espelho_K_em_z30_46_65': [round(k, 3) for k in Ks], 'espelho_K_cad': round(c['K_ESP'], 3),
                           'assento_lente_y': round(yp, 3), 'labio_traseiro_y': round(yt, 3), 'tela_aba_z': round(zf, 3),
                           'tela_postes_z': round(zpo, 3), 'encosto_z': round(zb, 3), 'encosto_altura': round(ye - ya, 2),
                           'encosto_centro_z': round(zt, 3), 'encosto_centro_altura': round(yc - ya, 2),
                           'parede_frontal_interna_z': round(zfi, 3), 'janela_da_placa_z_x': [round(v, 3) for v in jan]},
        'apoios_do_cartao_mm': {'tras': [round(jan[0] - (zh - 49), 2), round(jan[0] - zl, 2)],
                                'frente': [round(max(0, zl + 49 - jan[1]), 2), round(zh - jan[1], 2)],
                                'lado_externo': round(xc - jan[3], 2), 'lado_interno': round(jan[2] - (xc - 69), 2)},
        'inclinacao_celular_graus': {'para_tras': round(th_tras, 2), 'para_frente': round(th_frente, 2)},
        'inclinacao_dU_mm': {k: [round(v, 2) for v in vs] for k, vs in inclinado.items()},
        'eva_1_5_rigido': {'folga_ate_o_celular_na_aba': round(folga_eva, 2), 'graus': [round(eva_tras, 2), round(eva_frente, 2)],
                           'dU_mm': {k: [round(v, 2) for v in vs] for k, vs in eva_incl.items()}},
        'orcamento_dU_mm': {k: [round(a, 2), round(b, 2), round(img(a), 2), round(img(b), 2)] for k, (a, b) in orc.items()},
        'montagem_recomendada': {'dU_mm': [round(tipico - dt, 2), round(tipico - ds, 2)], 'imagem_m': [round(img(tipico - dt), 2), round(img(tipico - ds), 2)]},
        'conferencia_paquimetro_mm': {'L1_piso_a_tampa_rente_parede_orelha_0.1_0.3_0.5': [round(v, 2) for v in L1.values()],
                                      'espessura_da_aba': round(zf - zfi, 2), 'fenda_do_celular': round(zb - zf, 2),
                                      'altura_total': round(np.ptp(Vd[:, 1]), 2), 'profundidade_total': round(np.ptp(Vd[:, 0]), 2)}}
    reg('Tela–lente', 'superfícies que fixam U (desdobrado: z_tela + K_espelho - y_lente)',
        'OK' if max(abs(k - c['K_ESP']) for k in Ks) < 0.02 and abs(yp - (YL - 1)) < 0.02 and abs(zpo - zf) < 0.02 else 'FALHA',
        f"face de baixo da tampa K={Ks[1]:.3f} em 3 pontos (CAD {c['K_ESP']:.3f}); assento da lente y={yp:.2f} com lábio em "
        f"{yt:.2f}; tela entre a aba/postes z={zf:.2f} e o encosto z={zb:.2f} (CAD usa o meio, {Z_T:.2f}). Nada mais entra em U. "
        f"±1 mm em U: imagem {img(-1):.3f}–{img(1):.3f} m ({medidas['distancia_tela_lente']['dioptrias_por_mm']:.2f} D por mm)")
    pior_incl = max(abs(v) for v in inclinado['topo'])
    eva_ok = max(eva_tras, eva_frente) <= 0.5
    reg('Tela–lente', 'celular inclina no berço', 'ALERTA' if pior_incl > 1 and not (eva_ok and 'EVA' in doc) else 'OK',
        f'encosto de {yc - ya:.0f} mm no centro e {ye - ya:.0f} mm nas pontas: sem EVA o celular inclina até {th_tras:.1f}° para '
        f'trás (cabeça baixa) e {th_frente:.1f}° para a frente (postes). Para trás, o centro da imagem fica '
        f'{inclinado["centro"][1]:+.2f} mm em U ({img(inclinado["centro"][1]):.2f} m) e o topo {inclinado["topo"][1]:+.2f} mm '
        f'({img(inclinado["topo"][1]):.2f} m); antes do encosto central eram 3,7° e +2,9 mm. Com a tira de EVA: ver abaixo')
    reg('Tela–lente', f'EVA de {e_eva} mm no encosto central (MONTAGEM)', 'OK' if eva_ok else 'ALERTA',
        f'a face do encosto central está em z={zt:.2f}, {zt - zb:.2f} mm atrás do encosto baixo: a tira de {e_eva} mm fica '
        f'{folga_eva:+.2f} mm do celular encostado na aba ({"não aperta" if folga_eva > 0 else "aperta"}). Tratada como rígida, deixa '
        f'{eva_tras:.2f}° para trás e {eva_frente:.2f}° para a frente (topo da imagem {min(eva_incl["topo"]):+.2f} a '
        f'{max(eva_incl["topo"]):+.2f} mm em U). EVA de 2 mm apertaria {2 - e_eva - folga_eva:.2f} mm')
    a = medidas['distancia_tela_lente']['apoios_do_cartao_mm']
    reg('Tela–lente', 'assento do cartão da lente', 'ALERTA' if a['frente'][0] == 0 else 'OK',
        f"o cartão apoia em abas de {a['tras'][0]:.1f}–{a['tras'][1]:.1f} mm atrás, {a['frente'][0]:.1f}–{a['frente'][1]:.1f} mm na "
        f"frente, {a['lado_externo']:.1f} mm no lado externo e {a['lado_interno']:.1f} mm no interno (encostado no batente)"
        + (': empurrado para trás, perde o apoio da frente e pode balançar na diagonal' if a['frente'][0] == 0 else ''))
    conf = medidas['distancia_tela_lente']['conferencia_paquimetro_mm']
    br = lambda v, n: f'{v:.{n}f}'.replace('.', ',')
    tabela = {'altura': br(conf['altura_total'], 1), 'fenda': br(conf['fenda_do_celular'], 2), 'aba': br(conf['espessura_da_aba'], 2),
              'L1': f"{br(L1[0.5], 1)} a {br(L1[0.1], 1)}", 'L1+aba': br(L1[0.3] + conf['espessura_da_aba'], 1)}
    falta = [k for k, s in tabela.items() if s not in doc]
    reg('Docs', 'MONTAGEM.md: tabela do paquímetro = peça atual', 'ALERTA' if falta else 'OK',
        f'esperado {tabela}' + (f'; não encontrados no texto: {falta}' if falta else ''))
    reg('Tela–lente', 'montagem recomendada (celular na aba, lente 2 mm com ranhuras para baixo, acrílico 2 mm, fita 0,1 mm)',
        'INFO', f'U muda {tipico - dt:+.1f} a {tipico - ds:+.1f} mm: imagem a {img(tipico - dt):.2f}–{img(tipico - ds):.2f} m. '
        'Os desvios de montagem superam o ±1 mm; a impressão contribui ±0,25 mm')

    # ---------- 4. caminho da luz: feixe completo (pupila Ø4 mm x viewport inteiro) contra o STL montado
    U, E, F = c['U'], c['E'], c['FOCAL']
    pegada = {'espelho_mu': [math.inf, -math.inf], 'espelho_x': [math.inf, -math.inf], 'lente_x': [math.inf, -math.inf],
              'lente_z': [math.inf, -math.inf], 'comb_mu': [math.inf, -math.inf], 'comb_x': [math.inf, -math.inf]}
    estende = lambda k, v: pegada[k].__setitem__(slice(None), [min(pegada[k][0], v), max(pegada[k][1], v)])
    nomes_seg = ('olho→combinador', 'combinador→lente', 'lente→espelho', 'espelho→tela')
    fora_vidro, pontos_feixe = {}, []
    for ipd in (58, 64, 70):
        bloqueados = []
        total = fora = 0
        for lado in (1, -1):
            for r in raios(c, lado * ipd / 2, lado):
                total += 1
                for i, (a, b) in enumerate(r['seg']):
                    if not livre(tubo(a, b)):
                        bloqueados.append({'olho': 'direito' if lado > 0 else 'esquerdo', 'segmento': nomes_seg[i],
                                           'campo_mm': np.round(r['campo'], 2).tolist(), 'pupila_mm': np.round(r['pupila'], 2).tolist()})
                        break
                pontos_feixe += [p for s in r['seg'] for p in s]
                comb, lente, esp = r['seg'][0][1], r['seg'][1][1], r['seg'][2][1]
                fora += not (mt - 55 < comb @ U45 < mt)   # passa fora do vidro de 55 mm parado no batente
                if lado == 1:  # pegadas do olho direito, todos os IPDs (o esquerdo é o espelho)
                    estende('comb_mu', comb @ U45), estende('comb_x', comb[0])
                    estende('lente_x', lente[0]), estende('lente_z', lente[2])
                    estende('espelho_mu', esp @ U45), estende('espelho_x', esp[0])
        fora_vidro[ipd] = round(fora / total, 3)
        medidas.setdefault('feixe_bloqueado', {})[ipd] = bloqueados
        reg('Luz', f'feixe livre pela peça impressa, IPD {ipd} mm', 'OK' if not bloqueados else 'ALERTA',
            f'{total - len(bloqueados)}/{total} raios passam (2 olhos x pupila Ø4 mm em 9 pontos x viewport em grade 5x5)'
            + (f'; primeiro bloqueio: {bloqueados[0]}' if bloqueados else ''))
    medidas['pegadas_mm'] = {k: [round(v[0], 2), round(v[1], 2)] for k, v in pegada.items()}
    medidas['raios_fora_do_vidro'] = fora_vidro
    # lente: pegada dentro do cartão em qualquer posição que ele assuma no canal
    lx = [v - c['EIXOS'] / 2 for v in pegada['lente_x']]
    folga_lente = min(lx[0] + 29, 40 - lx[1], pegada['lente_z'][0] - (zh - 49), zl + 49 - pegada['lente_z'][1])
    reg('Luz', 'pegada na lente cabe no cartão', 'OK' if folga_lente > 0 else 'ALERTA',
        f'raios usam x {lx[0]:+.1f}..{lx[1]:+.1f} mm do centro óptico (cartão -29..+40) e z {pegada["lente_z"][0]:.1f}..'
        f'{pegada["lente_z"][1]:.1f} (cartão cobre com certeza {zh - 49:.1f}..{zl + 49:.1f}); folga mínima {folga_lente:.1f} mm')
    # espelho: pegada ao longo da tampa (borda traseira da tampa em z = 14)
    mu_tampa0 = (2 * 14 + c['K_ESP']) / R2
    mu_tampa1 = (2 * (Z_T - 0.8) + c['K_ESP']) / R2
    e0, e1 = pegada['espelho_mu'][0] - mu_tampa0, pegada['espelho_mu'][1] - mu_tampa0
    janela = (e1 - 70, e0)
    med['espelho'] = {'pegada_ao_longo_da_tampa': [round(e0, 1), round(e1, 1)], 'tampa_comprimento': round(mu_tampa1 - mu_tampa0, 1),
                      'borda_traseira_do_espelho_70mm_entre': [round(janela[0], 1), round(janela[1], 1)],
                      'pegada_x': [round(v, 1) for v in pegada['espelho_x']]}
    ex0, ex1 = pegada['espelho_x']
    # nervura: o espelho (2 mm + fita 0,1), encostado no centro, desliza para trás até bater nela
    tau = 0.1
    espelho = lambda m0, L=70: placa45(0.05, 73, m0, m0 + L, nuK - tau - 2, nuK - tau)
    d_rib = fronteira(lambda m0: livre(espelho(m0)), mu_tampa0 + janela[1], mu_tampa0) - mu_tampa0
    m_rib = mu_tampa0 + d_rib
    med['espelho'] |= {'borda_traseira_na_nervura': round(d_rib, 2)}
    reg('Luz', 'posição do espelho de 73 x 70 mm na tampa', 'OK' if janela[0] <= d_rib <= janela[1] and ex0 >= 0 else 'ALERTA',
        f'o feixe (IPD 58–70) ocupa {e1 - e0:.1f} mm ao longo da tampa ({e0:.1f} a {e1:.1f} mm da borda traseira, tampa de '
        f'{mu_tampa1 - mu_tampa0:.1f} mm) e x {ex0:.1f}..{ex1:.1f}: a borda traseira tem de ficar entre {janela[0]:.1f} e '
        f'{janela[1]:.1f} mm; encostado na nervura (fita de {tau} mm) fica em {d_rib:.2f} mm, e encostado no centro (x 0..73)')
    # o celular não está no STL: caixa do 16 Pro com a tela encostada na aba
    cel = lambda z: caixa(-c['CEL_COMP'] / 2, c['CEL_COMP'] / 2, Y_AP, Y_AP + c['CEL_ALT'], z, z + c['CEL_ESP'])
    z_quina = fronteira(lambda z: (espelho(m_rib) ^ cel(z)).volume() < 1e-6, Z_T + 2, Z_T - 3)
    L_max = 70 - (z_quina - zf) * R2          # mover a quina ao longo da tampa muda z de 1/√2 por mm
    y_quina = (m_rib + 70 + nuK - tau - 2) / R2
    med['espelho'] |= {'quina_frente_baixo_z': round(z_quina, 3), 'quina_y': round(y_quina, 2), 'tela_z': round(zf, 3),
                       'comprimento_max_ao_longo': round(L_max, 2), 'comprimento_min_para_o_feixe': round(e1 - d_rib, 2)}
    reg('Encaixes', 'espelho na nervura x tela do celular', 'ALERTA' if z_quina > zf + 0.01 else 'OK',
        f'a quina de baixo da frente do espelho (y={y_quina:.1f}, topo do viewport em '
        f"{c['Y_ESP'] + c['VP_H'] / 2:.1f}) fica em z={z_quina:.2f}, {z_quina - zf:+.2f} mm do plano da tela encostada na aba "
        f'(z={zf:.2f}): ' + (f'o celular raspa no espelho ao entrar e fica afastado no topo. Espelho de 73 x {math.floor(L_max)} '
                             f'mm (máx. {L_max:.1f}; o feixe precisa de {e1 - d_rib:.1f}) ou D_NERVURA ≤ '
                             f"{c['D_NERVURA'] - (z_quina - zf) * R2:.2f} (hoje {c['D_NERVURA']}) resolve" if z_quina > zf + 0.01 else 'sem contato'))
    vidro = (mt - 55, mt)
    topo = math.atan((mt + nu0) / (mt - nu0)) * GRAU       # raio central da pupila que bate na borda de cima do vidro
    cobre = vidro[0] < pegada['comb_mu'][0] and pegada['comb_mu'][1] < vidro[1]
    reg('Luz', 'pegada no combinador cabe no vidro', 'OK' if cobre else 'ALERTA',
        f'feixe {pegada["comb_mu"][0]:.1f}..{pegada["comb_mu"][1]:.1f} mm ao longo do plano, vidro parado no batente '
        f'{vidro[0]:.1f}..{vidro[1]:.1f}: o batente deixa {pegada["comb_mu"][0] - vidro[0]:.0f} mm sobrando embaixo e falta '
        f'{max(0, pegada["comb_mu"][1] - vidro[1]):.1f} mm em cima. O centro da pupila vê até {topo:.1f}° para cima (imagem vai a '
        f'{math.atan(c["VP_H"] / 2 / c["NEAR"]) * GRAU:.1f}°): só a borda de cima da pupila perde luz no topo da imagem '
        f'({100 * fora_vidro[64]:.1f}% dos raios amostrados, IPD 64)')

    # ---------- 4b. tampa do modo VR contra o headset montado
    t = constantes(HW / 'tampa_vr.py')
    Vt, Ft = ler_stl(HW / 'tampa_vr.stl')
    tp = solido(np.c_[Vt[:, 0], Vt[:, 1], t['z1'] - Vt[:, 2]], Ft[:, ::-1])   # mesa -> headset (z = z1 - altura; det -1)
    assert tp.status() == m.Error.NoError and abs(tp.volume() / 1000 - medidas['stl']['tampa_vr.stl']['volume_cm3']) < 0.01
    labio = caixa(-90, 90, t['Y_TOPO'], t['Y_TOPO'] + 5, t['Z_ABAS'] - 1, t['z1'] + 1)
    gap_resto, gap_labio = (tp - labio).min_gap(conj, 2), (tp ^ labio).min_gap(conj, 2)
    bate = lambda d, peca=tp: (conj ^ peca.translate(d)).volume()
    presa = {nome: bate(d) > 0.01 for nome, d in (('+x', (0.5, 0, 0)), ('-x', (-0.5, 0, 0)), ('cima', (0, 0.5, 0)),
                                                   ('baixo', (0, -0.5, 0)), ('trás', (0, 0, -0.5)))}
    passos = np.arange(0.25, 30.01, 0.25)                 # tirar = deslizar para a frente (+z); a tampa tem paredes de 2 mm
    choque = [(s, bate((0, 0, s))) for s in passos]
    choque = [(s, v) for s, v in choque if v > 0.01]
    sem_labio = all(bate((0, 0, s), tp - labio) < 0.01 for s in passos)
    x_labio = fronteira(lambda x: (tp ^ caixa(60, x, t['Y_TOPO'] + 0.8, t['Y_TOPO'] + 1.8, 58, 62)).volume() < 1e-6, 61, 85)
    topo_tampa = c['Z_TELA'] - 0.8 + c['K_ESP'] + 3 * R2
    medidas['tampa_vr'] = {'folga_mm': round(gap_resto, 3), 'folga_labio_mm': round(gap_labio, 3), 'presa_em': presa,
                           'deslizar_choque_mm': [round(choque[0][0], 2), round(choque[-1][0], 2)] if choque else None,
                           'choque_max_mm3': round(max(v for _, v in choque), 1) if choque else 0,
                           'labio_x_interno': round(x_labio, 2), 'tampa_espelho_x_externo': XL, 'tampa_espelho_topo_y': round(topo_tampa, 2)}
    reg('Tampa VR', 'encaixe no headset', 'OK' if (tp ^ conj).volume() < 1e-4 and gap_resto >= t['FOLGA'] - 0.05 else 'ALERTA',
        f'sem interferência; folga {gap_resto:.2f} mm fora do lábio de cima ({gap_labio:.2f} mm nele: ver abaixo)')
    reg('Tampa VR', 'presa no headset', 'OK' if all(presa.values()) else 'ALERTA',
        f"0,5 mm de deslocamento já bate em: {', '.join(k for k, v in presa.items() if v) or 'nada'}")
    reg('Tampa VR', 'entra deslizando de frente (MONTAGEM.md)', 'ALERTA' if choque else 'OK',
        (f'não entra: o lábio de cima (x ±{x_labio:.1f} a ±{XL + t["FOLGA"] + t["ESP"]:.1f}) passa sobre a parede e a '
         f'tampa do espelho sobe até y={topo_tampa:.1f}, {topo_tampa - t["Y_TOPO"] - t["FOLGA"]:.1f} mm acima dele, em x até ±{XL:.0f}. '
         f'Deslizando, bate de {choque[0][0]:.2f} a {choque[-1][0]:.2f} mm (até {max(v for _, v in choque):.0f} mm3); '
         f'cada aba teria de abrir {XL - x_labio + t["FOLGA"]:.1f} mm. '
         + ('Sem o lábio de cima, o resto desliza livre. ' if sem_labio else 'Outras partes também batem. ')
         + f'Montado, o lábio encosta (folga {gap_labio:.2f} mm) na quina da tampa do espelho em x ±{XL:.0f}: o tampa_vr.py '
         'afasta somando cópias movidas 0,3 mm nos eixos, o que não afasta quinas, e o assert aceita 0,01 mm3 de contato') if choque
        else 'trajeto livre de 30 mm para a frente')
    # luz do mundo: raios dos olhos (IPD 58/64/70) dentro do FOV + margem; o celular entra como caixa (está sempre lá)
    bloq_vr = conj + tp + cel(zf)
    bloq_ar = conj + cel(zf)
    escapa_vr, escapa_ar, n_raios = [], 0, 0
    for ipd in (58, 64, 70):
        for lado in (1, -1):
            olho = np.array([lado * ipd / 2, 0.0, 0.0])
            for gh in range(-24, 25, 4):
                for gv in range(-28, 17, 4):
                    d = np.array([math.tan(math.radians(gh)), math.tan(math.radians(gv)), 1.0])
                    raio = tubo(olho, olho + 300 * d / np.linalg.norm(d))
                    n_raios += 1
                    escapa_ar += (bloq_ar ^ raio).volume() < 1e-6
                    if (bloq_vr ^ raio).volume() < 1e-6:
                        escapa_vr.append((ipd, lado, gh, gv))
    assert escapa_ar > n_raios / 2, 'teste de luz cego: sem a tampa quase nada deveria passar bloqueado'
    medidas['tampa_vr'] |= {'raios_do_mundo': n_raios, 'passam_sem_tampa': escapa_ar, 'passam_com_tampa': escapa_vr}
    reg('Tampa VR', 'bloqueia a luz do mundo', 'OK' if not escapa_vr else 'ALERTA',
        f'{n_raios} raios dos olhos (IPD 58/64/70, {-24}..24° x {-28}..16°, de 4 em 4°): sem a tampa {escapa_ar} saem para o mundo; '
        f'com ela, {len(escapa_vr)}' + (f' (ex.: {escapa_vr[:3]})' if escapa_vr else ''))
    bb = tp.bounding_box()
    feixe = m.Manifold.hull_points(np.array(pontos_feixe))
    livre_tp = (tp ^ feixe).volume() < 1e-6 and bb[2] > c['ZONA_OCULOS_Z'] and bb[5] < zf + c['CEL_ESP']
    reg('Tampa VR', 'não toca no feixe, nos óculos nem nas câmeras', 'OK' if livre_tp else 'ALERTA',
        f'a tampa ocupa z {bb[2]:.1f}..{bb[5]:.1f}: fora do envelope convexo dos {len(pontos_feixe) // 8} raios da tela, além da zona dos óculos '
        f"(z < {c['ZONA_OCULOS_Z']:.0f}) e atrás das costas do celular (z {zf + c['CEL_ESP']:.1f}), onde estão as câmeras")

    # ---------- 5. óptica: sensibilidade à focal e às distâncias
    N0, D0 = near(U, E, F), dist_imagem(U, E, F)
    sens = medidas.setdefault('sensibilidade', {})
    linhas = []
    for f in (80, 82, 84, 86, 88, 90, 92, 95, 100):
        D, Nf = dist_imagem(U, E, f), near(U, E, f)
        linhas.append({'focal_mm': f, 'imagem_m': None if math.isinf(D) else round(D / 1000, 2),
                       'dioptrias': 0 if math.isinf(D) else round(1000 / D, 2), 'near_mm': round(Nf, 2),
                       'erro_escala_render_%': round(100 * (optica['near_mm'] / Nf - 1), 1),
                       'fov_h_graus': round(2 * math.atan(c['VP_W'] / 2 / Nf) * GRAU, 1)})
    sens['focal'] = linhas
    d84, d100 = dist_imagem(U, E, 84), dist_imagem(U, E, 100)
    reg('Óptica', 'focal fora de 90 mm (peça já impressa)', 'INFO',
        f'84 mm: imagem a {d84 / 1000:.1f} m, escala {100 * (optica["near_mm"] / near(U, E, 84) - 1):+.1f}%; 100 mm: '
        f'{d100 / 1000:.2f} m, {100 * (optica["near_mm"] / near(U, E, 100) - 1):+.1f}%; abaixo de {U:.1f} mm não há imagem. '
        'Confere com MONTAGEM.md (3,5 m / 0,5 m / 82 mm). O render usa near fixo: medir a focal, regerar optica.json e o app')
    # incerteza da focal: o método da MONTAGEM (lâmpada -> folha) mede a distância v = f·d/(d - f) até a folha
    P = lambda du=0.0, f=F: 1000 / dist_imagem(U + du, E, f)            # dioptrias no olho
    d_por_mm_f = P(f=F + 0.5) - P(f=F - 0.5)    # focal maior -> imagem mais perto -> mais dioptrias
    U_de = lambda f: (c['DIST_IMAGEM'] - E) * f / (c['DIST_IMAGEM'] - E + f)  # U que o CAD gera para a focal digitada
    vies = {f'lampada_{d / 1000:g}_m': F ** 2 / (d - F) for d in (2000, 3000, 5000, 10000)}
    vies['face_lisa_com_ranhuras_para_a_lampada'] = -t_l / n_l            # plano principal na face das ranhuras
    regerado = {k: round(dist_imagem(U_de(F + b), E, F) / 1000, 2) for k, b in vies.items()}  # CAD regerado com a focal errada
    n_pmma = {'azul_486': 1.4976, 'verde_d_588': 1.4917, 'vermelho_656': 1.4892}  # PMMA típico (Abbe ≈ 58)
    cor = {k: round(dist_imagem(U, E, F * (n_pmma['verde_d_588'] - 1) / (n - 1)) / 1000, 3) for k, n in n_pmma.items()}
    resid = 0.8                                                           # leitura ±0,5 + foco ±0,3 (abertura 100 mm)
    faixa = [img(du) for du in (tipico - dt, tipico - ds)]
    faixa_f = [dist_imagem(U + du, E, F + s * resid) / 1000 for du in (tipico - dt, tipico - ds) for s in (-1, 1)]
    sens['focal_incerteza'] = {
        'dioptrias_por_mm_de_focal': round(d_por_mm_f, 3), 'escala_render_%_por_mm_de_focal': round(100 * E * U / F ** 2 / N0, 2),
        'vies_da_medida_mm': {k: round(v, 2) for k, v in vies.items()}, 'imagem_m_se_regerar_com_o_vies': regerado,
        'imagem_m_por_cor_focal_90_em_588nm': cor, 'residuo_mm_com_cuidado': resid,
        'imagem_m_montagem_recomendada': [round(min(faixa), 2), round(max(faixa), 2)],
        'imagem_m_montagem_recomendada_com_residuo': [round(min(faixa_f), 2), round(max(faixa_f), 2)]}
    cita = [s for s in ('10 m', 'ranhuras para a folha', 'ranhuras viradas para a folha') if s in doc]
    reg('Óptica', 'incerteza da focal medida', 'ALERTA' if not cita else 'OK',
        f'cada mm de focal muda a imagem {d_por_mm_f:.2f} D (U: 0,13 D/mm) e a escala do render '
        f'{100 * E * U / F ** 2 / N0:.2f}%. O passo 2 da MONTAGEM mede v = f·d/(d − f), não f: lâmpada a 3 m dá '
        f"+{vies['lampada_3_m']:.1f} mm (a 10 m, +{vies['lampada_10_m']:.1f}); regerando com esse valor a imagem vai a "
        f"{regerado['lampada_3_m']:.2f} m. Medir até a face lisa com as ranhuras para a lâmpada tira {t_l / n_l:.1f} mm "
        f"({regerado['face_lisa_com_ranhuras_para_a_lampada']:.2f} m). Com lâmpada ≥ 10 m (ou f = v·d/(v + d)), ranhuras para a "
        f'folha e ±{resid} mm de leitura, a montagem recomendada fica em {min(faixa_f):.2f}–{max(faixa_f):.2f} m. '
        f"Azul–vermelho do PMMA: {cor['azul_486']:.2f}–{cor['vermelho_656']:.2f} m (só {P(f=F * 0.4917 / 0.4892) - P(f=F * 0.4917 / 0.4976):.2f} D)")
    ds, dt, lat = placa_inclinada(4.0, 1.49)        # espelho de acrílico 2 mm com face de trás refletora: ida e volta
    casos = {'celular encostado na aba (-0,55)': (-0.55, 0), 'celular encostado atrás (+0,6)': (0.6, 0),
             'espelho acrílico 2 mm, sagital': (-ds, 0), 'espelho acrílico 2 mm, tangencial': (-dt, 0),
             'fita de 0,5 mm sob o espelho': (-0.5 * R2, 0), 'vidro 4 mm refletindo na face de cima': (0, -2 * R2),
             'olho 10 mm mais longe': (0, 10), 'olho 10 mm mais perto': (0, -10)}
    sens['distancias'] = {k: {'dU': round(du, 2), 'dE': round(de, 2),
                              'imagem_m': round(dist_imagem(U + du, E + de, F) / 1000, 3),
                              'erro_escala_%': round(100 * (N0 / near(U + du, E + de, F) - 1), 2)} for k, (du, de) in casos.items()}
    sens['graus_por_mm'] = {'lente_vs_tela': round(deg_mm, 3), 'tela_vs_lente': round(GRAU / N0, 3),
                            'olho_vs_conjunto': round(GRAU / D0, 3)}
    reg('Óptica', 'espelho de acrílico (refletor na face de trás)', 'INFO' if 'face de trás' in doc else 'ALERTA',
        f'o CAD supõe reflexão no plano da tampa sem espessura; com 2 mm de PMMA a tela parece {ds:.1f}–{dt:.1f} mm mais perto '
        f'(imagem a {dist_imagem(U - ds, E, F) / 1000:.2f}–{dist_imagem(U - dt, E, F) / 1000:.2f} m em vez de {D0 / 1000:.1f} m) '
        f'e o eixo desce {lat:.2f} mm na tela (+{R2:.2f} mm por mm de fita): imagem {lat * GRAU / N0:.2f}° acima nos dois olhos. '
        f'Diferença de fita entre os lados vira desalinhamento vertical ({R2 * GRAU / N0:.2f}°/mm)')
    reg('Óptica', 'sensibilidade lateral', 'INFO',
        f'lente deslocada da tela: {deg_mm:.2f}°/mm (só aquele olho); tela inteira deslocada: {GRAU / N0:.2f}°/mm (os dois '
        f'olhos juntos); olho deslocado: {GRAU / D0:.3f}°/mm. Escala quase não depende de U e E (near varia '
        f'{(F - U) / F:.3f} mm por mm de E e {E * U / F ** 2:.2f} mm por mm de focal)')

    # ---------- 6. render: headset.js real contra o traçado paraxial
    try:
        ipds = [0.058, 0.060, 0.062, 0.064, 0.066, 0.068, 0.070]
        W, dpr = 852, 3  # iPhone 15 Pro em paisagem: 2556 px / 3
        lay = headset_js(optica, W, dpr, ipds)
        pxmm = optica['ppi'] / 25.4 / dpr
        o0, o1 = lay[3]['olhos']
        geo_ok = (abs(o0['w'] / pxmm - c['VP_W']) < 1e-6 and abs(o0['h'] / pxmm - c['VP_H']) < 1e-6
                  and abs((o1['x'] + o1['w'] / 2 - W / 2) / pxmm - c['EIXOS'] / 2) < 1e-6
                  and abs((o0['x'] + o0['w'] / 2 - W / 2) / pxmm + c['EIXOS'] / 2) < 1e-6
                  and abs((o0['y'] + o0['h'] / 2) / pxmm + optica['borda_tela_mm'] - (c['Y_ESP'] - ya)) < 0.01
                  and abs((lay[3]['marca']['x'] - W / 2) / pxmm - c['MARCA']) < 1e-6
                  and abs(o0['frustum'][4] * 1000 - c['NEAR']) < 0.01)
        tela_mm = (W * dpr / optica['ppi'] * 25.4, 1179 / optica['ppi'] * 25.4)
        cabe_tela = c['EIXOS'] / 2 + c['VP_W'] / 2 < tela_mm[0] / 2 and (o0['y'] + o0['h']) / pxmm < tela_mm[1]
        reg('Render', 'janelas, marca e near do headset.js = peça', 'OK' if geo_ok and cabe_tela else 'FALHA',
            f"viewports {c['VP_W']} x {c['VP_H']} mm em ±{c['EIXOS'] / 2:.0f} mm, centro {c['Y_ESP'] - ya:.2f} mm acima do "
            f"apoio, marca em {c['MARCA']} mm, near {o0['frustum'][4] * 1000:.2f} mm; tela útil {tela_mm[0]:.1f} x {tela_mm[1]:.1f} mm")
        tab = []
        for ipd, L in zip(ipds, lay):
            erros = []
            for lado, o in zip((-1, 1), L['olhos']):
                l, r, n = o['frustum'][0], o['frustum'][1], o['frustum'][4]
                e = o['posicao'] * 1000 - lado * c['EIXOS'] / 2
                desloc = (ipd * 1000 - optica['eixos_mm']) / 2
                err = [math.atan(((l + r) / 2 + s / 1000) / n) * GRAU - math.atan(tan_olho(s, e, U, E, F)) * GRAU
                       for s in (-c['VP_W'] / 2, 0, c['VP_W'] / 2)]
                corr = [math.atan((s - lado * desloc * optica['near_mm'] / optica['dist_imagem_mm']) / optica['near_mm']) * GRAU
                        - math.atan(tan_olho(s, e, U, E, F)) * GRAU for s in (-c['VP_W'] / 2, 0, c['VP_W'] / 2)]
                erros.append((max(err, key=abs), max(corr, key=abs), err[1]))
            tab.append({'ipd_mm': ipd * 1000, 'erro_esq_graus': round(erros[0][0], 3), 'erro_dir_graus': round(erros[1][0], 3),
                        'erro_vergencia_graus (+ = divergente)': round(erros[1][2] - erros[0][2], 3),
                        'com_correcao_graus': round(max(abs(erros[0][1]), abs(erros[1][1])), 4)})
        medidas['render_vs_fisica'] = tab
        pior = max(tab, key=lambda t: abs(t['erro_vergencia_graus (+ = divergente)']))
        erro_ipd = abs(pior['erro_vergencia_graus (+ = divergente)'])
        reg('Render', 'frustum assimétrico quando IPD ≠ 64 mm', 'ALERTA' if erro_ipd > 0.5 else 'OK',
            (f"src/headset.js desloca o frustum pelo desvio do olho inteiro, mas a imagem está a {optica['dist_imagem_mm'] / 1000:.0f} m "
             f"e não no plano near: erro de {abs(tab[1]['erro_vergencia_graus (+ = divergente)']) / 4:.2f}° de vergência por mm de IPD "
             f"(IPD 60: {tab[1]['erro_vergencia_graus (+ = divergente)']:+.2f}°, IPD 70: {tab[-1]['erro_vergencia_graus (+ = divergente)']:+.2f}°). "
             f"Com desloc * near_mm / dist_imagem_mm o erro cai para {max(t['com_correcao_graus'] for t in tab):.3f}°") if erro_ipd > 0.5
            else f'IPD 58–70 contra o traçado paraxial: pior erro de vergência {erro_ipd:.4f}° (antes 0,59° por mm de IPD)')
    except (OSError, RuntimeError, ValueError) as erro:
        reg('Render', 'headset.js via node', 'ALERTA', f'não verificado: {erro}')
    for arq in [*RAIZ.glob('dist/assets/scene-*.js'), *RAIZ.glob('app-windows/Glass/resources/app/dist/assets/scene-*.js')]:
        b = optica_no_bundle(arq)
        nome = arq.relative_to(RAIZ).as_posix()
        if b is None:
            reg('Render', nome, 'INFO', 'óptica não encontrada no bundle')
            continue
        dif = {k: (v, optica.get(k)) for k, v in b.items() if v != optica.get(k)}
        reg('Render', f'óptica embutida em {nome}', 'FALHA' if dif else 'OK',
            f'difere do optica.json: {dif}' if dif else 'igual ao optica.json (o app só muda com novo build/empacotamento)')

    # ---------- 7. massa do conjunto (estimativa)
    massa = {'peça impressa (fatiamento)': hk['massa_g'], 'combinador vidro 150x55x4 (2,5 g/cm3)': 150 * 55 * 4 / 1000 * 2.5,
             '2 espelhos acrílico 73x70x2 (1,19)': 2 * 73 * 70 * 2 / 1000 * 1.19,
             '2 lentes PMMA 69x49x2 (espessura suposta)': 2 * 69 * 49 * 2 / 1000 * 1.19,
             'faixa + EVA (suposto)': 30, 'iPhone 15 Pro (ficha técnica)': 187}
    medidas['massa_conjunto_g'] = {k: round(v, 1) for k, v in massa.items()} | {'total': round(sum(massa.values()))}
    citado = re.search(r'cerca de (\d+) g com o celular', doc)
    reg('Massa', 'headset montado com celular', 'INFO', f'≈ {sum(massa.values()):.0f} g (16 Pro: +12 g; tampa VR: +{vr["massa_g"]:.0f} g); '
        f'MONTAGEM.md diz {citado.group(0) if citado else "nada"}')

    # ---------- 8. suporte de mesa (constantes do CAD; a fenda é verificada pelo próprio script de CAD)
    s = constantes(HW / 'suporte_celular.py')
    a = medidas['stl']['suporte_celular.stl']
    ok = abs(a['caixa_mm'][2] - s['LARGURA']) < 0.01 and a['caixa_mm'][0] <= s['PROF_BASE'] + 0.01
    reg('Dimensões', 'suporte_celular.stl = CAD', 'OK' if ok else 'FALHA',
        f"largura {a['caixa_mm'][2]:.1f} (CAD {s['LARGURA']}), base {a['caixa_mm'][0]:.1f} ≤ {s['PROF_BASE']}; fenda {s['FOLGA']} mm "
        f"(celular + capa), {s['INCLINACAO']}° para trás")

    resultado = {'gerado_por': 'qa-fisica/verificar.py', 'checks': checks, 'medidas': medidas,
                 'resumo': {st: sum(ch['status'] == st for ch in checks) for st in ('OK', 'ALERTA', 'FALHA', 'INFO')}}
    (AQUI / 'resultado.json').write_text(json.dumps(resultado, indent=1, ensure_ascii=False, default=float), encoding='utf-8')
    print('\nresumo:', resultado['resumo'], '-> qa-fisica/resultado.json')
    return 1 if resultado['resumo']['FALHA'] else 0


if __name__ == '__main__':
    sys.exit(principal())

// Referência do cômodo: uma folha com um marcador ArUco (ID exclusivo, impressa ou mostrada numa tela) presa num
// lugar fixo. Quando a câmera traseira a vê, o Glass sabe onde a cabeça está em relação à folha e as telas fixas
// ficam presas ao cômodo (aproximação; não é o rastreamento do ARKit). Sem vê-la, volta ao 3DoF: só o giro.
// Posição: centro e tamanho aparente do marcador (estável). Orientação: a dos sensores; a do marcador (POSIT, ruidosa)
// só serve para reencontrar o rumo do cômodo numa sessão nova, pela mediana de vários quadros.
// Puro (testado em tests/sala.test.js). Coordenadas da câmera = da cabeça (three.js: x direita, y cima, −z frente).
// Referencial S: o dos sensores (contínuo durante a sessão). W (cena) = giro em Y de yawRef (recentralizar) × S.
import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import { CAMPO_CAMERA } from './perfis.js';

const G = MathUtils.degToRad;
export const SALA = {
  ID: 100,               // ID do marcador da folha (ARUCO_MIP_36h12); os controles usam 0–9
  LADO_MM: 140,          // lado do quadrado preto na folha A4 (margem branca de 2 módulos dos lados)
  FOCAL: 0.5 / Math.tan(CAMPO_CAMERA / 2), // focal em frações do lado maior do vídeo; "Calibrar a 1 m" mede
  AQUECER: 3,            // quadros seguidos com o marcador para confiar (sessão em que o rumo já é conhecido)
  AQUECER_RUMO: 8,       // numa sessão nova: mais quadros, para a mediana do rumo do marcador
  PERDER_MS: 800,        // sem ver por isto: folha fora de vista
  GIRO_MAX: G(30),       // rad/s: girando mais rápido que isto a medida é ignorada (atraso da câmera × sensores)
  TAU: 0.25,             // s: suavização da posição da folha
  SALTO: 0.6,            // m: medida isolada mais longe que isto do filtro é descartada (erro de leitura)
  DIST_MIN: 0.35, DIST_MAX: 8, // m: limites da distância de uma janela presa
};

// Medida de um marcador detectado: cantos (px, ordem do js-aruco2), tamanho da imagem, focal (px) e lado (m).
// Devolve a posição do centro na câmera (m) a partir do centro (diagonais) e do tamanho aparente.
export function medir(cantos, W, H, focal, lado) {
  const [a, b, c, d] = cantos;
  // interseção das diagonais a–c e b–d (centro em perspectiva)
  const den = (a.x - c.x) * (b.y - d.y) - (a.y - c.y) * (b.x - d.x);
  const t = den ? ((a.x - b.x) * (b.y - d.y) - (a.y - b.y) * (b.x - d.x)) / den : 0.5;
  const u = a.x + t * (c.x - a.x), v = a.y + t * (c.y - a.y);
  // lados opostos em média (perspectiva) e o maior par (o outro encurta quando a folha está de lado)
  const L = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), ladoPx = Math.max((L(a, b) + L(c, d)) / 2, (L(b, c) + L(d, a)) / 2);
  const z = (focal * lado) / ladoPx;
  return { p: [((u - W / 2) / focal) * z, (-(v - H / 2) / focal) * z, -z], ladoPx, dist: Math.hypot((u - W / 2) / focal, (v - H / 2) / focal, 1) * z, cantos, W, H, focal, lado };
}

// Rumo do marcador no referencial S. Folha deitada (eixo 'y'): o topo impresso, pelo POSIT (preciso nesse caso).
// Folha em pé na parede ou na tela (eixo 'n'): a gravidade dos sensores fixa tudo menos o rumo, que sai de uma busca
// 1-D pelo menor erro de reprojeção dos 4 cantos. De frente, o POSIT sozinho confunde +θ com −θ (erro de 6–19° nos
// testes com ±0,5 px); com a gravidade a perspectiva decide o lado. eixo null: escolhe pelo POSIT.
export function rumoMarcador(rot, qS, eixo = null, { cantos, W, H, focal, lado } = {}) {
  const col = (i) => new Vector3(rot[0][i], rot[1][i], -rot[2][i]).applyQuaternion(qS);
  const n = col(2).negate(), y = col(1); // normal para a câmera; topo do marcador
  const e = eixo ?? (Math.abs(n.y) < 0.7 ? 'n' : 'y');
  if (e === 'n' && cantos) return { psi: rumoParede(cantos, W, H, focal, lado, qS, Math.atan2(n.x, n.z)), eixo: e };
  const a = e === 'n' ? n : y;
  if (Math.hypot(a.x, a.z) < 0.3) return null; // quase vertical: rumo indefinido
  return { psi: Math.atan2(a.x, a.z), eixo: e };
}

// folha em pé (topo nivelado): rumo psi da normal em S que melhor explica os cantos vistos (busca em graus e parábola)
export function rumoParede(cantos, W, H, focal, lado, qS, psi0 = 0) {
  const qi = qS.clone().invert(), h = lado / 2, med = medir(cantos, W, H, focal, lado);
  const centro = new Vector3(...med.p).normalize().applyQuaternion(qS); // direção do centro em S (precisa)
  const loc = [[-h, h], [h, h], [h, -h], [-h, -h]], p = new Vector3();
  const erro = (psi) => {
    const cs = Math.cos(psi), sn = Math.sin(psi);
    const proj = (dist) => loc.map(([lx, ly]) => { // canto em S → câmera → px
      p.set(lx * cs, ly, -lx * sn).addScaledVector(centro, dist).applyQuaternion(qi);
      return [W / 2 + (focal * p.x) / -p.z, H / 2 - (focal * p.y) / -p.z];
    });
    // distância que acerta o tamanho (perímetro) e o erro dos 8 números nessa distância
    const per = (q) => q.reduce((s, a, i) => s + Math.hypot(a[0] - q[(i + 1) % 4][0], a[1] - q[(i + 1) % 4][1]), 0);
    const pm = per(cantos.map((c) => [c.x, c.y])), d = med.dist * (per(proj(med.dist)) / pm);
    return proj(d).reduce((s, [x, y], i) => s + (x - cantos[i].x) ** 2 + (y - cantos[i].y) ** 2, 0);
  };
  // de frente para a câmera é psi = rumo de quem olha de volta; busca ±75° em volta disso (e do palpite do POSIT)
  const olha = Math.atan2(-centro.x, -centro.z);
  let melhor = psi0, eMin = Infinity;
  for (let g = -75; g <= 75; g += 1.5) { const psi = olha + G(g), e = erro(psi); if (e < eMin) { eMin = e; melhor = psi; } }
  const passo = G(1.5), a = erro(melhor - passo), b = eMin, c = erro(melhor + passo), den = a - 2 * b + c;
  return melhor + (den > 1e-12 ? ((a - c) / (2 * den)) * passo : 0);
}

const rotY = (v, t) => new Vector3(v.x * Math.cos(t) + v.z * Math.sin(t), v.y, -v.x * Math.sin(t) + v.z * Math.cos(t));
const mediana = (xs) => { const s = [...xs].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
const medianaAng = (xs) => { const c = Math.atan2(xs.reduce((s, x) => s + Math.sin(x), 0), xs.reduce((s, x) => s + Math.cos(x), 0)); return c + mediana(xs.map((x) => Math.atan2(Math.sin(x - c), Math.cos(x - c)))); };
const vetor = ({ yaw, pitch, dist }) => new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist);

// Estado: 'desligada' | 'procurando' (ainda não viu nesta sessão) | 'presa' (vendo agora) | 'perdida' (fora de vista).
// ref = { psi, eixo, sessao }: rumo do cômodo no S da sessão em que foi medido (guardado no aparelho).
export function criarSala({ sessao, ref = null, aoMudar = () => {} } = {}) {
  let estado = 'desligada', M = null, tVisto = -1e9, tFiltro = 0, seguidos = 0, aquecendo = [], rumos = [], saltos = 0, vistaNaSessao = false;
  const s = {
    yawRef: 0, ref, sessao,
    get estado() { return estado; },
    get folha() { return M && M.clone(); }, // centro da folha em S (m)
    get distancia() { return M ? M.length() : null; },
    ligar(on) {
      if (on === (estado !== 'desligada')) return;
      mudar(on ? (vistaNaSessao && M ? 'perdida' : 'procurando') : 'desligada');
      seguidos = 0; aquecendo = []; rumos = [];
    },
    // a folha mudou de lugar: esquece o rumo e a posição (as âncoras das janelas são apagadas por quem chama)
    esquecer() {
      s.ref = null; M = null; vistaNaSessao = false; seguidos = 0; aquecendo = []; rumos = [];
      if (estado !== 'desligada') mudar('procurando');
    },
    // um quadro analisado: med = medir(...) ou null (não viu); rot = rotação do POSIT (ou null); qS = cabeça em S
    observar({ t, med, rot = null, qS, giro = 0 }) {
      if (estado === 'desligada') return estado;
      if (!med) {
        seguidos = 0; aquecendo = []; rumos = [];
        if (estado === 'presa' && t - tVisto > SALA.PERDER_MS) mudar('perdida');
        return estado;
      }
      tVisto = t;
      if (giro > SALA.GIRO_MAX) return estado; // viu, mas girando rápido: não mede (nem perde)
      const m = new Vector3(...med.p).applyQuaternion(qS);
      if (rot) { const r = rumoMarcador(rot, qS, s.ref?.eixo ?? null, med); if (r) rumos.push(r); }
      if (estado === 'presa') {
        if (m.distanceTo(M) > SALA.SALTO && ++saltos < 3) return estado; // leitura estranha isolada
        saltos = 0;
        const k = 1 - Math.exp(-Math.min(0.5, (t - tFiltro) / 1000) / SALA.TAU);
        M.lerp(m, k); tFiltro = t;
        return estado;
      }
      seguidos++; aquecendo.push(m);
      const precisaRumo = s.ref?.sessao !== sessao; // sessão nova (ou primeira vez): o rumo do cômodo vem do marcador
      if (seguidos < (precisaRumo ? SALA.AQUECER_RUMO : SALA.AQUECER)) return estado;
      if (precisaRumo && s.ref && rumos.length < SALA.AQUECER_RUMO) return estado; // âncoras antigas: sem rumo, não reencontra
      M = new Vector3(mediana(aquecendo.map((x) => x.x)), mediana(aquecendo.map((x) => x.y)), mediana(aquecendo.map((x) => x.z)));
      tFiltro = t; saltos = 0;
      if (precisaRumo) definirRef();
      vistaNaSessao = true;
      mudar('presa');
      return estado;
    },
    // âncora (posição da janela em relação à folha, no rumo do cômodo) ↔ posição na cena (rumo, inclinação, distância)
    daCena(a) {
      if (!M || !s.ref || estado === 'desligada') return null;
      const pS = rotY(vetor(a), -s.yawRef);
      const r = rotY(pS.sub(M), -s.ref.psi);
      return [r.x, r.y, r.z].map((x) => Math.round(x * 1e4) / 1e4);
    },
    paraCena(ancora) {
      if (!M || !s.ref || estado !== 'presa') return null;
      const pW = rotY(rotY(new Vector3(...ancora), s.ref.psi).add(M), s.yawRef);
      const dist = MathUtils.clamp(pW.length(), SALA.DIST_MIN, SALA.DIST_MAX), d = pW.normalize();
      return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(MathUtils.clamp(d.y, -1, 1)), dist };
    },
  };
  function definirRef() {
    const eixo = rumos[0]?.eixo ?? 'n', xs = rumos.filter((r) => r.eixo === eixo).map((r) => r.psi);
    s.ref = { psi: xs.length ? medianaAng(xs) : 0, eixo, sessao };
    aoMudar('ref', s.ref);
  }
  function mudar(novo) {
    const antes = estado;
    estado = novo;
    aoMudar('estado', novo, antes);
  }
  return s;
}

// cabeça (rotação) para a observação: o Quaternion dos sensores sem a previsão; utilitário para os testes
export const quatCabeca = (yaw, pitch = 0) => new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'));

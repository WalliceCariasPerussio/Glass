// Interface: janelas flutuantes, relógio, laboratório de gestos, painel de capacidades e avisos.
import { manipulate } from './manip.js';
import { bus } from './bus.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let z = 10;

export function setPanel(id, open) {
  const p = document.getElementById(id);
  if (open && p.hidden) p.voltar?.(); // reabrir traz a janela de volta à posição e ao tamanho padrão
  p.hidden = !open;
  document.querySelector(`[data-panel="${id}"]`)?.setAttribute('aria-pressed', open);
}

// Janelas: arrastar pela barra de título (1 mão), redimensionar com 2 mãos/dedos em qualquer ponto.
export function initPanels() {
  for (const p of document.querySelectorAll('.panel')) {
    const st = { x: 0, y: 0, s: 1 };
    let b;
    p.addEventListener('pointerdown', () => { p.style.zIndex = ++z; });
    p.querySelector('.close').addEventListener('click', () => setPanel(p.id, false));
    const aplicar = () => { p.style.transform = st.x || st.y || st.s !== 1 ? `translate(${st.x}px, ${st.y}px) scale(${st.s})` : ''; };
    p.voltar = () => { Object.assign(st, { x: 0, y: 0, s: 1 }); aplicar(); };
    manipulate(p, {
      accept: (e, n) => n > 0 || (e.target.closest('.panel-bar') && !e.target.closest('button')),
      onStart: () => { b = { ...st }; },
      onChange: ({ dx, dy, scale }) => {
        st.s = clamp(b.s * scale, 0.5, 2.5);
        // a barra de título (com o ✕) fica sempre alcançável: abaixo do topo, acima do dock e com folga nas laterais
        const W = p.offsetWidth, H = p.offsetHeight, cx = p.offsetLeft + W / 2, cy = p.offsetTop + H / 2;
        const topo = (y) => cy + y - (H * st.s) / 2, esq = (x) => cx + x - (W * st.s) / 2;
        st.x = clamp(b.x + dx, 60 - (W * st.s) - esq(0), innerWidth - 60 - esq(0));
        st.y = clamp(b.y + dy, 44 - topo(0), innerHeight - 140 - topo(0));
        aplicar();
      },
    });
  }
}

export function startClock() {
  const t = $('[data-clock]'), short = $('[data-clock-short]'), date = $('[data-date]');
  const tick = () => {
    const d = new Date();
    t.textContent = d.toLocaleTimeString('pt-BR');
    short.textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    date.textContent = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
  };
  tick();
  setInterval(tick, 500);
}

let toastTimer;
// no headset a tela 2D não se lê (fica cortada entre os dois olhos): main.js põe aqui o aviso 3D do Glass OS
export const avisoHeadset = { mostrar: null };
export function toast(msg, ms = 3500) {
  if (avisoHeadset.mostrar?.(msg, ms)) return;
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const flash = (el) => { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 180); };

export function initLab(engine) {
  for (const btn of document.querySelectorAll('[data-target]')) {
    let n = 0;
    btn.addEventListener('click', () => { btn.querySelector('small').textContent = ++n; flash(btn); });
  }
  for (const btn of document.querySelectorAll('[data-sens]')) {
    btn.addEventListener('click', () => {
      engine.cfg.pressRatio = clamp(Math.round((engine.cfg.pressRatio + 0.02 * btn.dataset.sens) * 100) / 100, 0.12, 0.6);
      $('#sens').textContent = engine.cfg.pressRatio.toFixed(2);
    });
  }

  // Arrastar e soltar
  const token = $('#token'), zone = $('#dropzone');
  let drops = 0, k = 1;
  const inside = () => {
    const a = token.getBoundingClientRect(), r = zone.getBoundingClientRect();
    const cx = a.x + a.width / 2, cy = a.y + a.height / 2;
    return cx > r.left && cx < r.right && cy > r.top && cy < r.bottom;
  };
  manipulate(token, {
    accept: (e, n) => n === 0,
    onStart: () => {
      k = token.offsetWidth / token.getBoundingClientRect().width; // compensa a escala da janela
      token.classList.add('dragging'); token.classList.remove('home');
    },
    onChange: ({ dx, dy }) => {
      token.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
      zone.classList.toggle('over', inside());
    },
    onEnd: (e) => {
      const ok = inside() && e.type !== 'pointercancel'; // ação cancelada (mão perdida) não entrega
      zone.classList.remove('over');
      if (ok) { zone.classList.add('ok'); zone.textContent = `Recebido ✓ ${++drops}`; }
      token.classList.remove('dragging'); token.classList.add('home'); token.style.transform = '';
    },
  });

  const last = $('#last-event');
  const words = { down: 'pinça ↓', up: 'soltou ↑', cancel: 'perdeu a mão: ação cancelada' };
  bus.addEventListener('gesture', ({ detail: e }) => {
    last.textContent = `Mão ${e.id - 1000}: ${words[e.type]} (${e.x | 0}, ${e.y | 0})`;
  });
}

const reads = () => document.querySelectorAll('.hand-read');
export function updateLab(engine) {
  const c = engine.cfg;
  reads().forEach((r, i) => {
    const s = engine.slots[i];
    const info = s.visible
      ? `${s.label} · ${Math.round(s.score * 100)}% · ${s.pressed ? 'PINÇA' : s.ratio < c.pressRatio + c.releaseGap ? 'quase' : 'aberta'}`
      : 'sem mão';
    if (r.dataset.info !== info) { r.dataset.info = info; r.querySelector('[data-k="info"]').textContent = info; }
    r.classList.toggle('pressed', s.pressed);
    // barra = fechamento da pinça; marcador âmbar = limiar de clique
    r.querySelector('i').style.width = `${s.visible ? clamp(1 - s.ratio, 0, 1) * 100 : 0}%`;
    r.querySelector('s').style.left = `${(1 - c.pressRatio) * 100}%`;
  });
}

export function renderStatus(rows) {
  $('#status').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

// Painel honesto: distingue o que funciona de verdade do que não existe no navegador.
export async function renderCaps() {
  const sup = async (m) => { try { return !!(await navigator.xr?.isSessionSupported(m)); } catch { return false; } };
  const [ar, vr] = await Promise.all([sup('immersive-ar'), sup('immersive-vr')]);
  const layers = [
    ['Sobreposição 2D (HUD)', 'on', 'Ativa', 'Janelas e cursores desenhados sobre a câmera. Presos à tela, não ao ambiente.'],
    ['Rastreamento de mãos', 'on', 'Ativo', '21 pontos por mão na imagem + profundidade relativa estimada. Sem posição métrica no ambiente.'],
    ['Objetos 3D', 'partial', 'Parcial', 'Cubo renderizado em 3D, mas a câmera virtual é fixa: ao mover o celular ele não fica parado no ambiente.'],
    ['AR espacial 6DoF', ar ? 'partial' : 'off', ar ? 'Não usado' : 'Indisponível',
      ar ? 'Este navegador suporta WebXR immersive-ar; o protótipo ainda não usa.' : 'Exige WebXR immersive-ar (ausente no Safari do iPhone) ou app nativo com ARKit.'],
    ['LiDAR / profundidade', 'off', 'Indisponível', 'Não exposto a páginas web. Requer app nativo (ARKit sceneDepth).'],
  ];
  const caps = [
    ['HTTPS (contexto seguro)', isSecureContext],
    ['Câmera (getUserMedia)', !!navigator.mediaDevices?.getUserMedia],
    ['WebGL2', !!document.createElement('canvas').getContext('webgl2')],
    ['WebXR immersive-ar', ar],
    ['WebXR immersive-vr', vr],
    ['Sensores de orientação', 'DeviceOrientationEvent' in window],
    ['Fullscreen API', !!(document.fullscreenEnabled || document.webkitFullscreenEnabled)],
    ['requestVideoFrameCallback', 'requestVideoFrameCallback' in HTMLVideoElement.prototype],
  ];
  $('#caps').innerHTML =
    layers.map(([t, cls, badge, p]) => `<div class="layer"><div><b>${t}</b><p>${p}</p></div><span class="badge ${cls}">${badge}</span></div>`).join('') +
    `<ul class="caps-list">${caps.map(([k, v]) => `<li><span>${k}</span><b style="color:var(--${v ? 'green' : 'red'})">${v ? 'SIM' : 'NÃO'}</b></li>`).join('')}</ul>`;
}

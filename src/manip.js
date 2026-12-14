// Manipulação por 1 ou 2 ponteiros (mão, toque ou mouse): 1 ponteiro arrasta, 2 ponteiros escalam.
// onStart é chamado sempre que o número de ponteiros muda (reancora, sem saltos).
// Não usa setPointerCapture: ponteiros sintéticos das mãos não podem ser capturados pelo navegador.
export function manipulate(el, { accept = () => true, onStart, onChange, onEnd }) {
  const pts = new Map();
  let base = null;
  const snap = () => {
    const [a, b] = [...pts.values()];
    return b
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, n: 2 }
      : { x: a.x, y: a.y, d: 1, n: 1 };
  };
  const rebase = () => { base = snap(); onStart?.(base.n); };

  el.addEventListener('pointerdown', (e) => {
    if (pts.size >= 2 || pts.has(e.pointerId) || !accept(e, pts.size)) return;
    e.preventDefault();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    rebase();
  });
  addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = snap();
    onChange({ dx: s.x - base.x, dy: s.y - base.y, scale: s.d / base.d, n: s.n });
  });
  const end = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size) rebase(); else onEnd?.(e);
  };
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
}

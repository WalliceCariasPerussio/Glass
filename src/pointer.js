// Ponte mão → DOM: converte eventos do motor de gestos em PointerEvents reais.
// Assim toda a interface trata mão, mouse e toque com o mesmo código (pointerdown/move/up + click).
const captured = new Map(); // pointerId → elemento que recebeu o pointerdown (captura manual)
const hovered = new Map();
// botão sob a pinça afunda enquanto ela dura (o :active do CSS não vale para eventos sintéticos)
const apertar = (el, on) => el.closest?.('button')?.classList.toggle('hand-press', on);
// trava contra cliques repetidos: pinça trêmula que abre e fecha de novo no mesmo botão em menos de 450 ms não clica 2 vezes
const TRAVA_MS = 450;
let ultimoClique = { el: null, t: -1e9 };

// devolve false se alguém consumiu o evento (preventDefault), como manipulate ao começar um arraste
const fire = (type, el, e) => el.dispatchEvent(new PointerEvent(type, {
  bubbles: true, cancelable: true, composed: true, clientX: e.x, clientY: e.y,
  pointerId: e.id, pointerType: 'touch', isPrimary: e.id === 1001, button: 0,
  buttons: type === 'pointerdown' || type === 'pointermove' ? 1 : 0,
}));

export function dispatchHandEvents(events) {
  for (const e of events) {
    if (e.type === 'down') {
      const el = document.elementFromPoint(e.x, e.y);
      if (el) { captured.set(e.id, { el, arrastou: !fire('pointerdown', el, e) }); apertar(el, true); }
      continue;
    }
    const c = captured.get(e.id);
    if (!c) continue;
    const { el } = c;
    if (e.type === 'move') { fire('pointermove', el, e); continue; }
    captured.delete(e.id);
    apertar(el, false);
    fire(e.type === 'up' ? 'pointerup' : 'pointercancel', el, e);
    const at = e.type === 'up' && !c.arrastou && document.elementFromPoint(e.x, e.y);
    // clique só se soltar sobre o mesmo alvo em que a pinça começou (e se a pinça não virou arraste/redimensionar)
    if (at && (el.contains(at) || at.contains(el))) {
      const alvo = el.closest?.('button') ?? el, agora = performance.now();
      if (alvo === ultimoClique.el && agora - ultimoClique.t < TRAVA_MS) continue;
      ultimoClique = { el: alvo, t: agora };
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: e.x, clientY: e.y }));
    }
  }
}

// A mão passou a mandar em outra coisa (mouse do PC, olhar no headset): cancela o que ela segurava no DOM.
export function cancelarCapturas() {
  for (const [id, { el }] of captured) { apertar(el, false); fire('pointercancel', el, { id, x: 0, y: 0 }); }
  captured.clear();
}

// Destaca o alvo sob cada cursor antes da pinça: o usuário vê o que vai clicar.
export function updateHover(slots) {
  for (const s of slots) {
    const el = s.visible && !s.pressed
      ? document.elementFromPoint(s.x, s.y)?.closest('button, .panel-bar, .token') ?? null
      : null;
    const prev = hovered.get(s.id);
    if (prev === el) continue;
    prev?.classList.remove('hand-hover');
    el?.classList.add('hand-hover');
    hovered.set(s.id, el);
  }
}

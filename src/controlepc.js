// Controle do PC por gestos (lado do celular). scripts/controle.js move o mouse no Windows.
// Mão do cursor: indicador move, pinça clica/arrasta. Outra mão: pinça rápida = clique direito,
// pinça e arrastar na vertical = rolagem (como arrastar a página no touch).
import { bus } from './bus.js';

const MARGEM = 0.15;      // centro da imagem = tela inteira do PC: alcança as bordas sem a mão sair do quadro
const PASSO_ROLAGEM = 40; // px de movimento da outra mão por "dente" da rodinha
let ativo = false, codigo = null, aoFalhar = null, fila = [], enviando = false, cursorId = null, outra = null;

let falhas = 0;
async function enviar() {
  if (enviando || !fila.length) return;
  enviando = true;
  const eventos = fila.splice(0, 30);
  let ok = false;
  try {
    const r = await fetch('/controle/eventos', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codigo, eventos }),
    });
    if (r.status === 403 && ativo) { ativo = false; fila = []; aoFalhar?.(); } // código do PC mudou
    ok = r.ok || r.status === 403;
  } catch { /* falha de rede */ }
  enviando = false;
  if (ok) { falhas = 0; return enviar(); }
  // lote perdido: apertar/soltar voltam para a frente da fila (o botão do mouse do PC nunca fica preso);
  // movimentos velhos não importam. Tenta de novo com espera crescente (até ~1 min).
  const botoes = eventos.filter((e) => e.t !== 'm');
  if (botoes.length && ++falhas <= 40) fila.unshift(...botoes);
  setTimeout(enviar, Math.min(2000, 150 * falhas));
}

// movimentos seguidos viram um só (só o último importa); cliques mantêm a ordem
const por = (e) => { if (e.t === 'm' && fila.at(-1)?.t === 'm') fila[fila.length - 1] = e; else fila.push(e); enviar(); };

// Headset: a mira da cabeça sobre uma janela do PC é o mouse (x, y de 0 a 1 nela; fonte 'tela' ou 'window:HWND:0',
// que o PC traz para a frente antes do clique) e o R1 do controle aperta e solta ali. Não depende do modo Mouse por gestos:
// o QR escaneado já é a permissão, e clicar exige apertar o botão.
export function miraPC(x, y, fonte) {
  if (codigo) por({ t: 'm', x, y, ...(fonte !== 'tela' && { j: fonte }) });
}
export const botaoPC = (t) => codigo && por({ t }); // 'd' aperta, 'u' solta (segurando = arrastar no Windows)
export const rolarPC = (d) => codigo && por({ t: 'w', d }); // dentes da rodinha (+ sobe), onde o mouse está

// chamada a cada consulta ao PC: só age quando algo muda
export function setControle(on, cod, falhou) {
  aoFalhar = falhou;
  if (on === ativo && cod === codigo) return;
  if (!on && ativo) { fila = [{ t: 'u' }, { t: 'ru' }]; enviar(); } // nunca deixa botão do mouse preso
  ativo = on; codigo = cod; outra = null;
}

bus.addEventListener('hands', ({ detail: d }) => {
  if (!ativo) return;
  const s = d.slots.find((x) => x.visible);
  if (!s) return;
  cursorId = s.id;
  const n = (v, max) => Math.min(1, Math.max(0, (v / max - MARGEM) / (1 - 2 * MARGEM)));
  por({ t: 'm', x: n(s.x, d.view.W), y: n(s.y, d.view.H) });
  const o = outra && d.slots.find((x) => x.id === outra.id);
  if (o?.pressed) {
    const passos = Math.trunc((o.y - outra.y) / PASSO_ROLAGEM);
    if (passos) { outra.y += passos * PASSO_ROLAGEM; outra.rolou = true; por({ t: 'w', d: passos }); }
  }
});

bus.addEventListener('gesture', ({ detail: e }) => {
  if (!ativo) return;
  if (e.id === cursorId) return por({ t: e.type === 'down' ? 'd' : 'u' }); // up e cancel soltam
  if (e.type === 'down') outra = { id: e.id, y: e.y, rolou: false };
  else if (outra?.id === e.id) {
    if (e.type === 'up' && !outra.rolou) { por({ t: 'rd' }); por({ t: 'ru' }); }
    outra = null;
  }
});

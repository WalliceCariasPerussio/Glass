// Mira por permanência (modo sem mãos): parar a mira da cabeça sobre um controle do Glass por um tempo aciona uma vez.
// Lógica pura (sem DOM nem three), testada com trajetórias simuladas em tests/permanencia.test.js.
// Regras: tolera tremor (desvio pequeno ou saída breve do alvo), cancela ao sair de verdade, aciona uma vez e só rearma
// depois de sair do controle, para enquanto estiver pausada, sem sensor ou com pinça/toque em curso (sem duplicar cliques).
export const PERM = {
  MS: 900,                        // tempo parado para acionar (ajustável pelo usuário)
  MIN_MS: 400, MAX_MS: 3000, PASSO_MS: 100,
  TOL: (2.5 * Math.PI) / 180,     // tremor: até 2,5° do ponto onde começou ainda conta como parado
  GRACA_MS: 200,                  // fora do alvo por menos que isto (e dentro da tolerância) não cancela
  SENSOR_MS: 600,                 // sem leitura de orientação há mais que isto: sensor perdido
};

const angulo = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
export const ajustarMs = (ms, passos) => Math.min(PERM.MAX_MS, Math.max(PERM.MIN_MS, Math.round((ms + passos * PERM.PASSO_MS) / PERM.PASSO_MS) * PERM.PASSO_MS));

// passo() a cada quadro: t (ms), chave do controle sob a mira (ou null), elegivel (pode ser acionado assim),
// dir [x, y, z] da mira (unitária), bloqueio: null | 'pausada' | 'sem-sensor' | 'sem-mao' | 'ocupado' (pinça ou toque).
// Devolve { progresso 0..1, disparar: chave acionada neste quadro ou null, estado }.
export function criarPermanencia(cfg = {}) {
  const c = { ...PERM, ...cfg };
  let alvo = null, acionado = null;
  return {
    get ms() { return c.MS; },
    set ms(v) { c.MS = v; },
    passo({ t, chave = null, elegivel = false, dir, bloqueio = null }) {
      // o controle já acionado só rearma depois de a mira sair dele de verdade (mais que a carência)
      if (acionado) { if (chave === acionado.chave) acionado.visto = t; else if (t - acionado.visto > c.GRACA_MS) acionado = null; }
      if (bloqueio) {
        alvo = null;
        if (bloqueio === 'ocupado' && chave) acionado = { chave, visto: t }; // a pinça ou o toque já agem aqui
        if (bloqueio === 'sem-mao') acionado = null; // a mão sumiu: ao voltar, conta como ponteiro novo
        return { progresso: 0, disparar: null, estado: bloqueio };
      }
      if (alvo) {
        if (chave === alvo.chave) alvo.visto = t;
        else if (t - alvo.visto > c.GRACA_MS || angulo(dir, alvo.dir) > c.TOL) alvo = null; // saiu: cancela
      }
      // nada começa enquanto a mira ainda estiver no controle recém-acionado (tremor na borda não aciona o vizinho)
      if (!alvo && !acionado && chave && elegivel) alvo = { chave, t0: t, visto: t, dir: [...dir] };
      if (!alvo) return { progresso: 0, disparar: null, estado: acionado && chave === acionado.chave ? 'acionado' : 'livre' };
      const progresso = Math.min(1, (t - alvo.t0) / c.MS);
      if (progresso >= 1 && chave === alvo.chave) { // só aciona com a mira sobre o controle, não durante a carência
        acionado = { chave, visto: t };
        alvo = null;
        return { progresso: 1, disparar: chave, estado: 'acionado' };
      }
      return { progresso, disparar: null, estado: 'contando' };
    },
    // clique por pinça, toque ou mouse neste controle: a permanência não aciona de novo até a mira sair dele
    marcarAcionado(chave, t) { if (chave) { acionado = { chave, visto: t }; alvo = null; } },
  };
}

// ---------- confirmação em duas etapas (opcional, para quem não tem pinça nem acessório) ----------
// 1) o ponteiro fica num controle por FOCO_MS → aparece um alvo "Confirmar" ao lado, fora do conteúdo;
// 2) só aciona se o ponteiro for até ele de propósito e ficar estável ESTAVEL_MS. Olhar e ler nunca aciona:
// o alvo some sozinho (EXPIRA_MS) e não reaparece no mesmo controle até o ponteiro sair dele.
// Cancela ao perder o ponteiro (mão ou sensor), ao demorar no caminho (VIAGEM_MS) ou ao focar outro controle.
export const DUAS = { FOCO_MS: 600, ESTAVEL_MS: 500, VIAGEM_MS: 1500, EXPIRA_MS: 5000, GRACA_MS: 200 };

// passo(): t, chave do controle sob o ponteiro (sem contar o Confirmar), elegivel, sobreConfirmar, bloqueio.
// Devolve { pendente: chave com o Confirmar à mostra | null, progresso no Confirmar 0..1, disparar, estado }.
export function criarDuasEtapas(cfg = {}) {
  const c = { ...DUAS, ...cfg };
  let foco = null, pendente = null, bloqueado = null;
  const saida = (estado, extra = {}) => ({ pendente: pendente?.chave ?? null, progresso: 0, disparar: null, estado, ...extra });
  return {
    passo({ t, chave = null, elegivel = false, sobreConfirmar = false, bloqueio = null }) {
      if (bloqueio) { foco = null; pendente = null; if (bloqueio === 'sem-mao') bloqueado = null; return saida(bloqueio); }
      // controle que expirou ou acionou: só volta a oferecer o Confirmar depois de o ponteiro sair dele
      if (bloqueado) { if (chave === bloqueado.chave) bloqueado.visto = t; else if (t - bloqueado.visto > c.GRACA_MS) bloqueado = null; }
      if (pendente) {
        if (t - pendente.desde > c.EXPIRA_MS) { bloqueado = { chave: pendente.chave, visto: t }; pendente = null; foco = null; return saida('expirou'); }
        if (sobreConfirmar) {
          pendente.sobre ??= t;
          const progresso = Math.min(1, (t - pendente.sobre) / c.ESTAVEL_MS);
          if (progresso < 1) return saida('confirmando', { progresso });
          const k = pendente.chave;
          bloqueado = { chave: k, visto: t }; pendente = null; foco = null;
          return saida('acionado', { disparar: k, progresso: 1 });
        }
        pendente.sobre = null;
        if (chave === pendente.chave) pendente.visto = t;
        else if (t - pendente.visto > c.VIAGEM_MS) pendente = null; // largou o alvo e não foi ao Confirmar
      }
      // foco tolera tremor: sair do controle por menos que a carência não zera o tempo
      if (chave && elegivel && chave !== bloqueado?.chave && chave !== pendente?.chave) {
        if (foco?.chave === chave) foco.visto = t;
        else if (!foco || t - foco.visto > c.GRACA_MS) foco = { chave, t0: t, visto: t };
        if (foco.chave === chave && t - foco.t0 >= c.FOCO_MS) { pendente = { chave, desde: t, visto: t, sobre: null }; foco = null; } // focou outro: troca
      } else if (foco && t - foco.visto > c.GRACA_MS) foco = null;
      return saida(pendente ? 'aguardando' : foco ? 'focando' : 'livre');
    },
    cancelar() { foco = null; pendente = null; },
    // clique por outro meio (tecla, toque, pinça) neste controle: não oferece o Confirmar nele até o ponteiro sair
    bloquear(chave, t) { if (chave) { bloqueado = { chave, visto: t }; foco = null; if (pendente?.chave === chave) pendente = null; } },
    get pendente() { return pendente?.chave ?? null; },
  };
}

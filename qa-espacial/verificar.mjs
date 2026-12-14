// Verificação automática do Glass: `npm test` do projeto + testes de qa-espacial (unidade e navegador), com resumo
// de falhas e pulados. Uso (na raiz): node qa-espacial/verificar.mjs [--watch]
// Sem --watch: sai com código 1 se algo falhar. Com --watch: repete ao salvar (debounce, nunca duas rodadas juntas).
import { spawn } from 'node:child_process';
import { watch, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const SAIDA = 'qa-espacial/.resultados';
const ETAPAS = [
  { nome: 'npm test (projeto)', cmd: 'npm test' },
  { nome: 'qa-espacial: unidade', cmd: 'node --test --test-reporter=tap qa-espacial/gestos.test.mjs qa-espacial/verificar.test.mjs' },
  { nome: 'qa-espacial: navegador', cmd: 'npx playwright test -c qa-espacial', json: `${SAIDA}/playwright.json` },
];

const semCor = (s = '') => s.replace(/\x1b\[[0-9;]*m/g, '');

// Saída TAP do node --test (padrão quando a saída não é um terminal). Só testes de nível 0 (subtestes vêm indentados).
export function resumoNode(texto) {
  const nomes = (re) => [...texto.matchAll(re)].map((m) => m[1].trim());
  return {
    ok: Number(texto.match(/^# pass (\d+)/m)?.[1] ?? 0),
    falhas: nomes(/^not ok \d+ - (.+?)\r?$/gm),
    pulados: nomes(/^ok \d+ - (.+? # SKIP.*?)\r?$/gm),
  };
}

// Relatório JSON do Playwright: um item por teste e projeto; erros globais (ex.: servidor não subiu) contam como falha.
export function resumoPlaywright(j) {
  const r = { ok: 0, falhas: [], pulados: [] };
  const andar = (s) => {
    for (const sp of s.specs ?? []) {
      for (const t of sp.tests) {
        const nome = `[${t.projectName}] ${sp.title}`;
        const erro = semCor(t.results.at(-1)?.error?.message).split('\n').find(Boolean);
        if (t.status === 'expected' || t.status === 'flaky') r.ok++;
        else if (t.status === 'skipped') r.pulados.push(`${nome} — ${t.annotations.find((a) => a.type === 'skip')?.description ?? 'pulado'}`);
        else r.falhas.push(erro ? `${nome} — ${erro}` : nome);
      }
    }
    (s.suites ?? []).forEach(andar);
  };
  (j.suites ?? []).forEach(andar);
  for (const e of j.errors ?? []) r.falhas.push(semCor(e.message).split('\n').find(Boolean) ?? 'erro global');
  return r;
}

// Caminhos que não disparam nova rodada: dependências, builds e artefatos de teste (inclusive os desta própria rodada).
const IGNORAR = new Set(['node_modules', 'dist', 'test-results', 'playwright-report', 'app-windows']);
export function ignorado(arquivo) {
  const p = arquivo.replaceAll('\\', '/');
  const topo = p.split('/')[0];
  return topo.startsWith('.') || IGNORAR.has(topo) || p.startsWith('qa-espacial/.')
    || /(^|\/)test-results(\/|$)/.test(p)
    || /\.timestamp-[\w-]+\.mjs$/.test(p) // arquivo temporário que o vite cria ao lado do vite.config.js a cada build
    || /(~|\.swp|\.tmp)$/.test(p);
}

function rodar(cmd) {
  return new Promise((ok) => {
    const p = spawn(cmd, { cwd: RAIZ, shell: true, env: { ...process.env, FORCE_COLOR: '0' } });
    let saida = '';
    const eco = (b) => { saida += b; process.stdout.write(b); };
    p.stdout.on('data', eco);
    p.stderr.on('data', eco);
    p.on('close', (codigo) => ok({ codigo, saida }));
  });
}

export async function verificar() {
  const inicio = Date.now(), linhas = [];
  let falhas = 0, pulados = 0;
  for (const e of ETAPAS) {
    console.log(`\n▶ ${e.nome}: ${e.cmd}`);
    if (e.json) rmSync(`${RAIZ}/${e.json}`, { force: true }); // nunca resumir um relatório velho
    const { codigo, saida } = await rodar(e.cmd);
    let r;
    try { r = e.json ? resumoPlaywright(JSON.parse(readFileSync(`${RAIZ}/${e.json}`, 'utf8'))) : resumoNode(saida); } catch { r = { ok: 0, falhas: [], pulados: [] }; }
    if (codigo !== 0 && !r.falhas.length) r.falhas.push(`terminou com código ${codigo} sem detalhar a falha (veja a saída acima)`);
    falhas += r.falhas.length; pulados += r.pulados.length;
    const partes = [`${r.ok} ok`, r.falhas.length && `${r.falhas.length} falha(s)`, r.pulados.length && `${r.pulados.length} pulado(s)`].filter(Boolean);
    linhas.push(`${r.falhas.length ? '✖' : '✔'} ${e.nome} — ${partes.join(', ')}`,
      ...r.falhas.map((f) => `    ✖ ${f}`), ...r.pulados.map((f) => `    ﹣ ${f}`));
  }
  const fim = `${falhas ? 'FALHOU' : 'PASSOU'} · ${falhas} falha(s) · ${pulados} pulado(s) · ${Math.round((Date.now() - inicio) / 1000)} s`;
  const texto = [`\n════ Resumo da verificação (${new Date().toLocaleString('pt-BR')}) ════`, ...linhas, `RESULTADO: ${fim}`].join('\n');
  console.log(texto);
  mkdirSync(`${RAIZ}/${SAIDA}`, { recursive: true });
  writeFileSync(`${RAIZ}/${SAIDA}/resumo.txt`, `${texto.trim()}\n`); // para quem lê pelo Orca sem rodar nada
  return falhas === 0;
}

function vigiar() {
  let rodando = false, pendente = false, timer = null;
  const ciclo = async () => {
    if (rodando) { pendente = true; return; } // nunca duas rodadas ao mesmo tempo: repete uma vez no fim
    rodando = true;
    do { pendente = false; await verificar(); } while (pendente);
    rodando = false;
    console.log('\n👀 Aguardando alterações… (Ctrl+C para sair)');
  };
  watch(RAIZ, { recursive: true }, (_tipo, arquivo) => {
    if (!arquivo || ignorado(arquivo)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { console.log(`\n↻ alterado: ${arquivo}`); ciclo(); }, 600);
  });
  ciclo();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--watch')) vigiar();
  else process.exitCode = (await verificar()) ? 0 : 1;
}

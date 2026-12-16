// Verificação completa de cada entrega (npm run verificar): tudo o que dá para testar sem o aparelho, em sequência.
// Separa o que foi SIMULADO aqui do que só o HARDWARE (iPhone, headset, Glass.exe com celular) confirma.
// Código de saída 1 se algo simulado falhar. Resumo também em .verificacao/resumo.txt.
// Opções: --rapido (pula navegador e bundle Expo)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const rapido = process.argv.includes('--rapido');
const node22 = join(raiz, '.ferramentas/node22');
const t0 = Date.now();
const etapas = [];
const sem = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '\n');

function rodar(nome, cmd, { cwd = raiz, env = {}, ler = contarNodeTest, timeout = 30 * 60_000 } = {}) {
  process.stdout.write(`… ${nome}\n`);
  const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8', timeout, env: { ...process.env, ...env }, maxBuffer: 64 << 20 });
  const saida = sem(`${r.stdout ?? ''}\n${r.stderr ?? ''}`);
  const e = { nome, ok: r.status === 0, ...ler(saida, r.status) };
  mkdirSync(join(raiz, '.verificacao'), { recursive: true });
  writeFileSync(join(raiz, '.verificacao', `${nome.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.txt`), saida); // saída completa
  if (r.error) Object.assign(e, { ok: false, detalhe: [String(r.error.message)] });
  etapas.push(e);
  process.stdout.write(`${e.ok ? '✔' : '✖'} ${nome}${e.resumo ? ` — ${e.resumo}` : ''}\n`);
  for (const d of (e.detalhe ?? []).slice(0, 12)) process.stdout.write(`    ${d}\n`);
  return e;
}

function contarNodeTest(s) {
  const n = (k) => Number(s.match(new RegExp(`^# ${k} (\\d+)`, 'm'))?.[1] ?? 0);
  return { resumo: `${n('pass')} ok${n('fail') ? `, ${n('fail')} falha(s)` : ''}`, detalhe: [...s.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => `✖ ${m[1]}`) };
}
function contarPlaywright(s, status) {
  const n = (k) => Number(s.match(new RegExp(`(\\d+) ${k}`))?.[1] ?? 0);
  const falhas = [...s.matchAll(/^\s+\d+\) (\[[^\]]+\] › [^\n]+?)\s*$/gm)].map((m) => `✖ ${m[1].replace(/ › [^›]+\.js:\d+:\d+/, '')}`);
  // worker derrubado porque um processo de rede do WebKit ficou preso no Windows (ver playwright.config.js): não é
  // falha de teste; só não reprova se foi o único erro fora dos testes e nenhum teste falhou
  const presos = s.match(/process did not exit within \d+ms after stop/g)?.length ?? 0;
  const foraDosTestes = Number(s.match(/(\d+) errors? (?:was|were) not a part of any test/)?.[1] ?? 0);
  const soPreso = status !== 0 && presos > 0 && presos === foraDosTestes && !n('failed') && n('passed') > 0;
  return {
    ...(soPreso && { ok: true }),
    resumo: `${n('passed')} ok${n('failed') ? `, ${n('failed')} falha(s)` : ''}${n('flaky') ? `, ${n('flaky')} instável(is)` : ''}, ${n('skipped')} pulado(s)${presos ? `, ${presos} worker(s) do WebKit preso(s)` : ''}`,
    detalhe: [...new Set(falhas), ...(presos ? ['⚠ processo de rede do WebKit preso no Windows (some ao reiniciar o PC); worker encerrado à força'] : [])],
  };
}
function verBundle() {
  const dir = join(raiz, 'glass-os/node_modules/.verificacao-bundle');
  const meta = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8'));
  const ios = meta.fileMetadata?.ios ?? {};
  const bundle = join(dir, ios.bundle ?? '');
  const tamanho = existsSync(bundle) ? statSync(bundle).size : 0;
  const exts = (ios.assets ?? []).map((a) => a.ext);
  const faltando = ['wasm', 'task', 'txt'].filter((x) => !exts.includes(x));
  const mundos = exts.filter((x) => x === 'jpg').length;
  const ok = tamanho > 1e6 && /\.hbc$/.test(ios.bundle ?? '') && !faltando.length && mundos >= 6;
  return { ok, resumo: `bundle Hermes ${(tamanho / 1e6).toFixed(1)} MB, ${ios.assets?.length ?? 0} arquivos (${mundos} mundos)`, detalhe: ok ? [] : [`faltando: ${faltando.join(', ') || '-'}; mundos ${mundos}; bundle ${ios.bundle}`] };
}

// ---------- SIMULAÇÃO ----------
rodar('unidade do projeto (npm test)', 'npm test');
rodar('ponte do app Glass OS (glass-os/tests)', 'node --test glass-os/tests/ponte.test.mjs'); // arquivo, não pasta: o Node 22 não aceita pasta
rodar('geometria do headset (hardware/holokit_caseiro.py)', 'python hardware/holokit_caseiro.py', { ler: (s, st) => ({ resumo: st === 0 ? 'checagens de luz, óculos e encaixe ok' : 'falhou', detalhe: st === 0 ? [] : s.trim().split('\n').slice(-3) }) });
rodar('geometria da tampa VR (hardware/tampa_vr.py)', 'python tampa_vr.py', { cwd: join(raiz, 'hardware'), ler: (s, st) => ({ resumo: st === 0 ? 'luz bloqueada, folga e câmera ok' : 'falhou', detalhe: st === 0 ? [] : s.trim().split('\n').slice(-3) }) });
rodar('geometria do visor VR de mão (hardware/vr-provisorio/manual)', 'python visor_vr_manual.py', { cwd: join(raiz, 'hardware/vr-provisorio/manual'), ler: (s, st) => ({ resumo: st === 0 ? s.trim().split('\n').at(-1) : 'falhou', detalhe: st === 0 ? [] : s.trim().split('\n').slice(-3) }) });
// QA física (preparado pelo Claude QA física): STL/3MF/G-code/óptica e headset.js contra traçado de raios (só leitura)
if (existsSync(join(raiz, 'qa-fisica/verificar.py'))) {
  rodar('QA física (qa-fisica/verificar.py)', 'python qa-fisica/verificar.py', {
    ler: (s, st) => ({
      resumo: st === 0 ? (s.match(/resumo: (\{[^}]*\})/)?.[1] ?? 'ok') : 'o script parou com erro',
      detalhe: [...s.matchAll(/^\[(ALERTA|FALHA)\] (.{0,150})/gm)].map((m) => `${m[1]}: ${m[2]}`).concat(st === 0 ? [] : s.trim().split('\n').slice(-2)),
    }),
  });
}
rodar('motor do app (npm run motor)', 'node scripts/motor.mjs', { ler: (s) => ({ resumo: s.match(/motor: .*/)?.[0] ?? '' }) });
if (!rapido) {
  if (existsSync(join(node22, 'node.exe'))) {
    const PATH = `${node22};${process.env.PATH}`;
    rmSync(join(raiz, 'glass-os/node_modules/.verificacao-bundle'), { recursive: true, force: true });
    const exp = rodar('bundle do app para iOS (expo export)', 'npx expo export --platform ios --output-dir node_modules/.verificacao-bundle', { cwd: join(raiz, 'glass-os'), env: { PATH }, ler: (s, st) => ({ resumo: st === 0 ? 'empacotou' : 'falhou', detalhe: st === 0 ? [] : s.trim().split('\n').slice(-5) }) });
    if (exp.ok) { const b = verBundle(); Object.assign(exp, b, { nome: 'bundle do app para iOS (expo export)' }); process.stdout.write(`${b.ok ? '✔' : '✖'}   ${b.resumo}\n`); }
    rodar('configuração do app (expo-doctor)', 'npx --yes expo-doctor', { cwd: join(raiz, 'glass-os'), env: { PATH }, ler: (s) => ({ resumo: s.match(/\d+\/\d+ checks passed[^\n]*/)?.[0] ?? '', detalhe: [...s.matchAll(/^✖ (.*)$/gm)].map((m) => m[1]) }) });
  } else etapas.push({ nome: 'bundle do app para iOS', ok: false, resumo: 'Node 22 portátil ausente (.ferramentas/node22)' });
  // 1 nova tentativa: o que só passa na 2ª aparece como "instável" no resumo (não some)
  rodar('navegador: projeto e app (Playwright)', 'npx playwright test --reporter=line --retries=1 --global-timeout=1500000', { ler: contarPlaywright });
  // QA espacial (preparado pelo Claude QA): build e porta próprios, mãos sintéticas e PC simulado
  if (existsSync(join(raiz, 'qa-espacial/verificar.mjs'))) {
    rodar('QA espacial (qa-espacial/verificar.mjs)', 'node qa-espacial/verificar.mjs', { ler: (s) => ({ resumo: s.match(/RESULTADO: [^\n]*/)?.[0] ?? '', detalhe: [...s.matchAll(/^\s+✖ (.*)$/gm)].map((m) => `✖ ${m[1]}`) }) });
  } else etapas.push({ nome: 'QA espacial', ok: false, resumo: 'qa-espacial/verificar.mjs não encontrado' });
}

// ---------- HARDWARE: só o aparelho confirma (não é executado aqui) ----------
const HARDWARE = [
  'iPhone 15 Pro no Expo Go: câmera dentro do app (WKWebView em http://localhost), permissão dos sensores, Cache Storage',
  'no iPhone, app 🩺 Diagnóstico → Rodar: FPS e tempo de quadro p95 da cena real e sensores MEDIDOS no aparelho (relatório local)',
  'no iPhone, 🩺 Diagnóstico → Padrão e régua 64 mm: conferir com uma régua de verdade (escala da tela) e, no headset, os dois centros se fundindo',
  'aquecimento: só observando o aparelho (o app não lê temperatura e não a deduz do FPS)',
  'headset: mira do olhar alinhada com a óptica, dock a 22° confortável, tamanho das janelas no FOV real (~37°)',
  'mira no iPhone (tela única e headset): só destaca ao ler; Espaço/Enter de um controle/teclado Bluetooth chega ao WebView do Expo Go; botão Confirmar à mão; duas etapas com o tremor real da cabeça; permissão dos sensores',
  'menu na palma no visor real: a câmera traseira vê a palma esquerda virada para o rosto (rótulo da mão e lado da palma conferidos no modelo só com fotos); botão junto à palma e menu confortáveis no estéreo; nenhum disparo ao apontar, digitar ou descansar as mãos',
  'no iPhone, 🩺 Diagnóstico → Mãos (25 s) com as mãos à vista: Hz, inferência p95 e perdas MEDIDOS; comparar CPU × GPU × 1 mão antes de mexer em filtros',
  'visor VR direto (lentes de 45 mm): Alinhamento no 🩺 com o celular no visor — centros fundidos, grade reta (ajustar k1), régua de 64 mm; parâmetros finais do hardware no lugar dos provisórios',
  'tampa VR impressa: entra deslizando de frente, o lábio curto segura, folga de 0,3 mm e bloqueio de luz real',
  'Glass.exe + iPhone na mesma rede: janelas do Windows (duas ao mesmo tempo), latência e nitidez; queda e volta do Wi-Fi',
  'mouse do PC por gestos no aparelho: nenhum clique acidental e botão nunca preso (simulado aqui; confirmar no Windows real)',
  'abrir sem o PC desde o primeiro toque: exige eas update (login Expo do dono) ou app próprio',
  'Acompanhar (◎) no iPhone e no VR Box, sentado: tremor real da cabeça sem a janela tremer, giro rápido sem sumir, mira livre, toque e pinça no botão; voltar à posição fixa; reabrir o app',
  'referência do cômodo no iPhone: folha impressa (conferir 140 mm), distância lida × trena (Calibrar a 1 m), aproximar 30–50 cm com o celular na mão, fora de vista → só giro, reencontro; reabrir o app a ~1 m (erro em graus/cm). Não medido no aparelho',
  'render pelo PC com Acompanhar na Tela do PC: exige reempacotar o Glass.exe (npm run empacotar com o Glass fechado)',
];

const simulado = etapas;
const falhou = simulado.filter((e) => !e.ok);
const linhas = [
  `════ Verificação ${new Date().toLocaleString('pt-BR')} · ${Math.round((Date.now() - t0) / 1000)} s ════`,
  '', 'SIMULAÇÃO (executado nesta máquina, sem aparelho):',
  ...simulado.flatMap((e) => [`  ${e.ok ? '✔' : '✖'} ${e.nome}${e.resumo ? ` — ${e.resumo}` : ''}`, ...(e.detalhe ?? []).slice(0, 20).map((d) => `      ${d}`)]),
  '', 'HARDWARE (não executado: precisa do iPhone/headset/Windows real):',
  ...HARDWARE.map((h) => `  ﹣ ${h}`),
  '', `RESULTADO DA SIMULAÇÃO: ${falhou.length ? `FALHOU (${falhou.length} etapa(s))` : 'TUDO OK'}${rapido ? ' · modo rápido (sem navegador nem bundle)' : ''}`,
];
mkdirSync(join(raiz, '.verificacao'), { recursive: true });
writeFileSync(join(raiz, '.verificacao/resumo.txt'), `${linhas.join('\n')}\n`);
process.stdout.write(`\n${linhas.join('\n')}\n`);
process.exit(falhou.length ? 1 : 0);

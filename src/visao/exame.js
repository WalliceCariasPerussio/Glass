// Exame de nitidez por comparação, como no consultório: "assim… ou assim? Melhor ou pior?" (puro, testável).
// Cada parâmetro tem uma estimativa bayesiana numa grade de valores: a cada resposta, a chance de cada valor ser o
// melhor é multiplicada pela chance daquela resposta se ele fosse o melhor (a opção mais perto dele parece melhor,
// com margem para engano e "igual" quando as duas ficam à mesma distância). A próxima comparação é a estimativa atual
// contra um passo do tamanho da incerteza, para o lado mais provável. Uma resposta errada não derruba a busca, como
// derrubaria uma escada simples.

export function estimador({ min, max, passo, periodo = 0, jnd, tol, maxTentativas = 6, inicio }) {
  const xs = [];
  for (let x = min; x <= max + 1e-9; x += passo) xs.push(+x.toFixed(6));
  let p = xs.map(() => 1 / xs.length), n = 0;
  const difs = (x, a) => (periodo ? ((((x - a + periodo / 2) % periodo) + periodo) % periodo) - periodo / 2 : x - a);
  const dist = (a, b) => Math.abs(difs(a, b));
  const ajustar = (x) => xs.reduce((m, v) => (dist(v, x) < dist(m, x) ? v : m), xs[0]);
  const media = () => {
    if (!periodo) return xs.reduce((s, x, i) => s + x * p[i], 0);
    const ang = (x) => (2 * Math.PI * x) / periodo;
    const sx = xs.reduce((s, x, i) => s + Math.cos(ang(x)) * p[i], 0), sy = xs.reduce((s, x, i) => s + Math.sin(ang(x)) * p[i], 0);
    return (((Math.atan2(sy, sx) * periodo) / (2 * Math.PI)) + periodo) % periodo;
  };
  const desvio = () => { const m = media(); return Math.sqrt(xs.reduce((s, x, i) => s + dist(x, m) ** 2 * p[i], 0)); };
  return {
    limite: maxTentativas,
    get n() { return n; },
    estimativa: () => ajustar(media()),
    desvio,
    proximo() {
      if (n === 0 && inicio) return inicio.map(ajustar);
      const a = ajustar(media()), h = Math.max(2 * desvio(), jnd);
      let acima = 0;
      xs.forEach((x, i) => { acima += Math.sign(difs(x, a)) * p[i]; });
      const lado = acima >= 0 ? 1 : -1, b = ajustar(a + lado * h);
      return [a, b !== a ? b : ajustar(a - lado * h)];
    },
    // r: 'A' (a primeira era melhor), 'B' (a segunda), '=' (iguais)
    responder([a, b], r) {
      n++;
      p = p.map((pi, i) => {
        const d = (dist(a, xs[i]) - dist(b, xs[i])) / jnd, igual = 0.5 * Math.exp(-d * d);
        const pB = 0.05 + 0.9 / (1 + Math.exp(-2 * d));
        return pi * (r === '=' ? igual : (1 - igual) * (r === 'B' ? pB : 1 - pB));
      });
      const soma = p.reduce((s, x) => s + x, 0);
      p = p.map((x) => x / soma);
    },
    terminou() { return n >= this.limite || (n >= 2 && desvio() < tol); },
  };
}

// Roteiro de cada olho. `param` é o campo do perfil do olho que a etapa ajusta (px de raio de borrão, graus, 0–1).
export const ETAPAS = [
  { id: 'desfoque', param: 's', est: { min: 0, max: 6, passo: 0.25, jnd: 0.6, tol: 0.35, maxTentativas: 7, inicio: [0, 2] } },
  { id: 'relogio' },
  { id: 'cilindro', param: 'c', astig: true, est: { min: 0, max: 4, passo: 0.25, jnd: 0.6, tol: 0.4, maxTentativas: 5, inicio: [0, 1.5] } },
  { id: 'eixo', param: 'eixo', astig: true, est: { min: 0, max: 175, passo: 5, periodo: 180, jnd: 15, tol: 10, maxTentativas: 5 } },
  { id: 'cor', param: 'lca', est: { min: -1, max: 1, passo: 1, jnd: 1, tol: 0.3, maxTentativas: 2, inicio: [0, 1] } },
  // sem etapa de força: na comparação do PC ela quase não muda a otimização (o exame usa a otimização)
  { id: 'contraste', param: 'contraste', est: { min: 0.5, max: 1, passo: 0.05, jnd: 0.15, tol: 0.08, maxTentativas: 4, inicio: [0.8, 0.65] } },
  { id: 'desfoque', param: 's', mais: 3 }, // refino com tudo o mais já ajustado (continua a mesma estimativa)
  { id: 'final' }, // sem correção × com correção: se não ajudou, o olho fica sem
];

const sem = (t) => ` ${t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()} `;

// Frase falada → 'A' | 'B' | '=' | 'repetir' | 'parar' | 'ok' | null. "Melhor" fala da segunda (a nova).
export function entender(frase) {
  const t = sem(frase);
  if (/repet|de novo|outra vez|mostra|volta/.test(t)) return 'repetir';
  if (/igua|tanto faz|nao sei|mesma coisa|nem melhor|nem pior|nao mud|sei la/.test(t)) return '=';
  if (/parar|para o exame|cancel|chega|sair/.test(t)) return 'parar';
  if (/melhor|segund| dois | 2 |depois/.test(t)) return 'B';
  if (/pior|primeir| uma? | 1 |antes|anterior/.test(t)) return 'A';
  if (/comec|pront|vamos|bora| sim | ok |pode/.test(t)) return 'ok';
  return null;
}

const HORAS = { uma: 1, um: 1, duas: 2, dois: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, 'meio dia': 12 };
// "três", "as 3", "nenhuma", "todas iguais" → 1–12, 0 (sem diferença) ou null (não entendi)
export function entenderHora(frase) {
  const t = sem(frase);
  if (/igua|nenhum|todas|tanto faz/.test(t)) return 0;
  const n = t.match(/\b(1[0-2]|[1-9])\b/)?.[1] ?? Object.entries(HORAS).find(([k]) => t.includes(` ${k} `))?.[1];
  return n ? +n : null;
}
// Relógio: 12 em cima, sentido horário. As linhas da hora h têm orientação 90° − 30°·h (anti-horário da horizontal).
// As linhas mais nítidas são paralelas ao eixo maior do borrão, então essa orientação é o eixo do cilindro.
export const eixoDaHora = (h) => (((90 - 30 * h) % 180) + 180) % 180;

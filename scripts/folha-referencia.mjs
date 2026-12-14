// Gera a folha de referência do cômodo (public/referencia/folha-a4.svg): marcador ArUco ID 100 (ARUCO_MIP_36h12,
// o mesmo que src/sala.js procura) com quadrado preto de 140 mm e margem branca de 2 módulos, numa folha A4.
// Uso: node scripts/folha-referencia.mjs  → abrir o SVG no navegador e imprimir em tamanho real (100%, sem ajustar).
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { AR } = require('js-aruco2');
const ID = 100, LADO = 140, cel = LADO / 8, x0 = (210 - LADO) / 2, y0 = 40;
const bits = new AR.Dictionary('ARUCO_MIP_36h12').codeList[ID];
let quad = `<rect x="${x0}" y="${y0}" width="${LADO}" height="${LADO}" fill="#000"/>`;
for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
  if (bits[j * 6 + i] === '1') quad += `<rect x="${x0 + (i + 1) * cel}" y="${y0 + (j + 1) * cel}" width="${cel}" height="${cel}" fill="#fff"/>`;
}
const texto = (y, t, tam = 4.2, peso = 400) => `<text x="105" y="${y}" font-size="${tam}" font-weight="${peso}" text-anchor="middle" font-family="Arial, sans-serif">${t}</text>`;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">
<rect width="210" height="297" fill="#fff"/>
${texto(22, 'Glass · referência do cômodo (ID 100)', 6, 700)}
${quad}
<path d="M80 200h50 M80 197v6 M130 197v6" stroke="#000" stroke-width="0.5" fill="none"/>
${texto(209, 'Régua: 50 mm. Confira com uma régua de verdade antes de usar.')}
${texto(222, 'Imprima em tamanho real (100%), papel fosco. O quadrado preto deve medir 140 mm.')}
${texto(231, 'Prenda reta, em pé numa parede (topo nivelado) ou deitada numa mesa, num lugar que não muda.')}
${texto(240, 'Deixe a margem branca em volta. Luz boa, sem reflexo.')}
${texto(252, 'No Glass: Mais → Cômodo → Referência do cômodo: ligada. Olhe para a folha.')}
${texto(261, 'Se medir diferente de 140 mm, digite o lado real em Mais → Cômodo.')}
</svg>
`;
writeFileSync(new URL('../public/referencia/folha-a4.svg', import.meta.url), svg);
console.log('public/referencia/folha-a4.svg');

// Lógica pura do shell do app (sem React Native), testada em glass-os/tests/ponte.test.mjs.

// QR da página do PC: https://IP:8443/?p=CODIGO → o app fala com o PC por http://IP:8442 (mesmo código)
const QR_PC = /^https?:\/\/([0-9a-zA-Z.\-[\]:]+?)(?::\d+)?\/\?p=([A-Z2-9]{8})$/;
export function lerQR(texto) {
  const m = QR_PC.exec(String(texto ?? '').trim());
  return m && { base: `http://${m[1]}:8442`, codigo: m[2] };
}

// arquivo em base64 → pedaços para injectJavaScript (múltiplo de 4: cada pedaço decodifica sozinho)
export const PEDACO = 512 * 1024;
export function pedacos(b64, tam = PEDACO) {
  const r = [];
  for (let i = 0; i < b64.length; i += tam) r.push({ parte: b64.slice(i, i + tam), fim: i + tam >= b64.length });
  return r.length ? r : [{ parte: '', fim: true }];
}

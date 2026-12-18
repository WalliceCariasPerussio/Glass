import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { qrcode } from 'vite-plugin-qrcode'; // imprime QR code do endereço da rede no terminal
import { glassServidor } from './scripts/pareamento.js'; // espelho, tela do PC, controle do mouse e página /pc

// HTTPS autoassinado: obrigatório para a câmera (getUserMedia) funcionar no iPhone pela rede local.
const net = { host: true, port: 8443, strictPort: true };
const page = (f) => fileURLToPath(new URL(f, import.meta.url));

export default defineConfig({
  plugins: [basicSsl(), qrcode(), glassServidor()],
  server: net,
  // Na suíte, cancelar o download de WASM ao trocar de página pode derrubar o
  // servidor HTTP/2 do Node 18 (ERR_HTTP2_INVALID_STREAM). Com proxy vazio,
  // o Vite usa HTTPS com HTTP/1.1 sem encaminhar nenhuma requisição.
  preview: process.env.GLASS_TESTE_HTTP1 === '1' ? { ...net, proxy: {} } : net,
  build: {
    chunkSizeWarningLimit: 1000, // Three.js + MediaPipe num único bundle é esperado
    rollupOptions: { input: { main: page('./index.html'), espelho: page('./espelho.html'), pc: page('./pc.html'), render: page('./render.html'), visao: page('./visao.html') } },
  },
});

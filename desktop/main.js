// Glass para Windows: sobe o servidor do Glass (HTTPS na rede local), mostra a página do PC, fica na bandeja
// e mantém uma janela oculta que desenha na placa de vídeo o modo headset do celular (render.html).
import { app, BrowserWindow, Tray, Menu, session, desktopCapturer, nativeImage, dialog } from 'electron';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { iniciarServidor } from './servidor.js';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const PORTA = 8443, PORTA_APP = 8442, BASE = `https://localhost:${PORTA}`; // 8442: app Glass OS (HTTP na rede local)
const icone = nativeImage.createFromPath(fileURLToPath(new URL('icone.png', import.meta.url)));
let janela = null, render = null, tray = null, servidor = null, saindo = false;

if (!app.requestSingleInstanceLock()) app.quit(); // um Glass só (a porta 8443 é única)

// certificado autoassinado do próprio servidor do Glass: aceito só para localhost
app.on('certificate-error', (e, _wc, url, _erro, _cert, aceitar) => {
  if (new URL(url).hostname === 'localhost') { e.preventDefault(); aceitar(true); } else aceitar(false);
});
app.on('second-instance', () => mostrar());
app.on('window-all-closed', () => { /* continua na bandeja */ });
app.on('before-quit', () => { saindo = true; servidor?.close(); });

const mostrar = () => { janela?.show(); janela?.focus(); };
// no modo de desenvolvimento o "programa" é o electron.exe + esta pasta
const inicioComWindows = (ligar) => ({ openAtLogin: ligar, path: process.execPath, args: app.isPackaged ? [] : [raiz] });

// Certificado HTTPS: o mesmo que o celular já aceitou (no programa empacotado vem uma cópia na 1ª execução).
function pastaCertificado() {
  if (!app.isPackaged) return join(raiz, 'node_modules/.vite/basic-ssl');
  const pasta = join(app.getPath('userData'), 'certificado'), inicial = join(raiz, 'certificado-inicial', '_cert.pem');
  if (!existsSync(join(pasta, '_cert.pem')) && existsSync(inicial)) {
    mkdirSync(pasta, { recursive: true });
    copyFileSync(inicial, join(pasta, '_cert.pem'));
  }
  return pasta;
}

app.whenReady().then(async () => {
  try {
    servidor = await iniciarServidor({
      dist: join(raiz, 'dist'), porta: PORTA, portaApp: PORTA_APP,
      // janelas abertas no Windows, para o celular escolher quais trazer (miniatura pequena em JPEG)
      listarJanelas: async () => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 240, height: 150 } }))
        .filter((f) => f.name && !/Glass no PC$/.test(f.name))
        .slice(0, 40)
        .map((f) => ({ id: f.id, nome: f.name.slice(0, 80), mini: `data:image/jpeg;base64,${f.thumbnail.toJPEG(60).toString('base64')}` })),
      // no projeto, o mesmo certificado do modo de desenvolvimento (o celular já o aceitou)
      pastaCertificado: pastaCertificado(),
      arquivoCodigo: join(app.getPath('userData'), 'codigo-pc.txt'), // escaneou uma vez, vale depois de reiniciar
    });
  } catch (e) {
    dialog.showErrorBox('Glass', `Não deu para iniciar o servidor na porta ${PORTA}.\nFeche outro Glass (ou o iniciar.bat) e tente de novo.\n\n${e.message}`);
    return app.quit();
  }

  // a página do PC (quando o celular pede a tela) e o renderizador recebem a tela principal direto, sem clique
  session.defaultSession.setDisplayMediaRequestHandler((_req, responder) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => responder({ video: s[0] })).catch(() => responder({}));
  });

  const seguro = { contextIsolation: true, sandbox: true, nodeIntegration: false };
  janela = new BrowserWindow({
    width: 960, height: 880, title: 'Glass', icon: icone, backgroundColor: '#02080b', autoHideMenuBar: true,
    // na bandeja a página continua atendendo o celular (sem isto o Chromium a consulta só 1x por minuto)
    webPreferences: { ...seguro, backgroundThrottling: false },
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(BASE)) e.preventDefault(); }); // só páginas do Glass
  janela.on('close', (e) => { if (!saindo) { e.preventDefault(); janela.hide(); } }); // fechar = esconder na bandeja
  janela.loadURL(`${BASE}/pc.html`);

  // renderizador na placa de vídeo: oculto e sem pausa de segundo plano (senão o desenho para)
  render = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { ...seguro, backgroundThrottling: false } });
  render.loadURL(`${BASE}/render.html`);
  render.webContents.on('render-process-gone', () => setTimeout(() => render.loadURL(`${BASE}/render.html`), 1000));
  render.webContents.on('console-message', (e) => { if (/^\[render\]|erro|Error/.test(e.message)) console.log(e.message); });

  tray = new Tray(icone.resize({ width: 16, height: 16 }));
  tray.setToolTip('Glass');
  tray.on('click', mostrar);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o Glass', click: mostrar },
    {
      label: 'Iniciar com o Windows', type: 'checkbox', checked: app.getLoginItemSettings(inicioComWindows(true)).openAtLogin,
      click: (item) => app.setLoginItemSettings(inicioComWindows(item.checked)),
    },
    { type: 'separator' },
    { label: 'Sair do Glass', click: () => app.quit() },
  ]));
});

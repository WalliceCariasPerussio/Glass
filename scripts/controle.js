// Controle do PC por gestos: o celular envia cursor/cliques; este servidor move o mouse do Windows.
// Segurança: o código de pareamento (QR do PC, pareamento.js) é a permissão: com ele o celular liga e desliga
// o controle quando quiser; sem ele, nada. "Desconectar o celular" no PC troca o código; 15 min sem uso desliga.
import { spawn } from 'node:child_process';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const OCIOSO_MS = 15 * 60 * 1000;

// Mouse via PowerShell + user32 (sem dependências nativas). Comandos por linha no stdin.
// shortcut: só o monitor principal (SM_CXSCREEN/SM_CYSCREEN); multi-monitor exigiria SM_CXVIRTUALSCREEN.
const PS = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class M {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, int d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int l, t, r, b; }
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int n);
}
"@
[void][M]::SetProcessDPIAware()
$w = [M]::GetSystemMetrics(0); $h = [M]::GetSystemMetrics(1); $janela = [IntPtr]::Zero
while ($null -ne ($l = [Console]::In.ReadLine())) {
  $p = $l.Split(' ')
  switch ($p[0]) {
    'm' { $janela = [IntPtr]::Zero; [void][M]::SetCursorPos([int]([double]$p[1] * ($w - 1)), [int]([double]$p[2] * ($h - 1))) }
    'mj' { # ponto (0-1) dentro de uma janela solta: a parte visível dela na tela (DWMWA_EXTENDED_FRAME_BOUNDS)
      $janela = [IntPtr][long]$p[1]; $r = New-Object M+R
      if ([M]::IsWindow($janela) -and [M]::DwmGetWindowAttribute($janela, 9, [ref]$r, 16) -eq 0) {
        [void][M]::SetCursorPos([int]($r.l + [double]$p[2] * ($r.r - $r.l - 1)), [int]($r.t + [double]$p[3] * ($r.b - $r.t - 1)))
      } else { $janela = [IntPtr]::Zero }
    }
    'd' { # clique numa janela solta: ela vem para a frente antes (o Alt libera o SetForegroundWindow), para nunca
          # clicar no que estiver por cima dela
      if ($janela -ne [IntPtr]::Zero) { [M]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void][M]::SetForegroundWindow($janela); [M]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }
      [M]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero) }
    'u' { [M]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero) }
    'rd' { [M]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero) }
    'ru' { [M]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero) }
    'w' { [M]::mouse_event(0x0800, 0, 0, [int]$p[1] * 120, [UIntPtr]::Zero) }
  }
}`;

export function mouseWindows() {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { stdio: ['pipe', 'ignore', 'inherit'] });
  return { enviar: (linha) => p.stdin.writable && p.stdin.write(`${linha}\n`), parar: () => p.kill(), processo: p };
}

// Valida um evento vindo da rede e devolve a linha de comando do mouse (ou null se inválido).
export function comando(e) {
  if (!e || typeof e.t !== 'string') return null;
  if (e.t === 'm') {
    if (typeof e.x !== 'number' || typeof e.y !== 'number' || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return null;
    const c = (v) => Math.min(1, Math.max(0, v)).toFixed(4);
    const hwnd = /^window:(\d{1,12}):\d+$/.exec(e.j ?? '')?.[1]; // janela solta (id do desktopCapturer = HWND)
    return hwnd ? `mj ${hwnd} ${c(e.x)} ${c(e.y)}` : `m ${c(e.x)} ${c(e.y)}`;
  }
  if (['d', 'u', 'rd', 'ru'].includes(e.t)) return e.t;
  if (e.t === 'w' && Number.isInteger(e.d)) return `w ${Math.max(-10, Math.min(10, e.d))}`;
  return null;
}

// Mouse de mentira para os testes de navegador (não mexe no mouse real): GLASS_MOUSE_FALSO=1
export const mouseFalso = () => ({ enviar: () => { mouseFalso.comandos++; }, parar: () => {} });
mouseFalso.comandos = 0;

// pareamento: o mesmo código da Tela do PC (scripts/pareamento.js), guardado no celular.
export function createControle({ pareamento, mouse = process.env.GLASS_MOUSE_FALSO ? mouseFalso : mouseWindows } = {}) {
  let ativo = null; // { mouse, ultimo, timer }
  const parar = () => {
    if (!ativo) return;
    clearTimeout(ativo.timer);
    ativo.mouse.enviar('u'); ativo.mouse.enviar('ru'); // nunca deixa botão do mouse preso
    ativo.mouse.parar();
    ativo = null;
  };
  const ocioso = () => { clearTimeout(ativo.timer); ativo.timer = setTimeout(parar, OCIOSO_MS); ativo.timer.unref?.(); };

  const lerJson = (req) => new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (b) => { s += b; if (s.length > 20_000) reject(new Error('corpo grande demais')); });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });

  const mw = async (req, res, next) => {
    const url = new URL(req.url, 'https://local');
    if (!url.pathname.startsWith('/controle/')) return next();
    const send = (code, data = null) => {
      res.statusCode = code;
      res.setHeader('content-type', 'application/json');
      res.setHeader('cache-control', 'no-store');
      res.end(JSON.stringify(data));
    };
    const route = `${req.method} ${url.pathname}`;
    const doPC = LOOPBACK.has(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
    try {
      if (route === 'POST /controle/eventos') { // celular
        const b = await lerJson(req);
        if (!pareamento.confere(b.codigo)) return send(403, { erro: 'Código do PC inválido' });
        if (!Array.isArray(b.eventos) || b.eventos.length > 30) return send(400);
        const linhas = b.eventos.map(comando);
        if (linhas.includes(null)) return send(400);
        if (!ativo) {
          const m = mouse();
          ativo = { mouse: m, ultimo: null, timer: null };
          m.processo?.on('exit', () => { if (ativo?.mouse === m) ativo = null; });
        }
        linhas.forEach((l) => ativo.mouse.enviar(l));
        ativo.ultimo = Date.now();
        ocioso();
        return send(200, { ok: true });
      }
      if (!doPC) return send(403, { erro: 'Somente no próprio PC' });
      if (route === 'GET /controle/estado') {
        return send(200, { ativo: !!ativo, ultimo: ativo?.ultimo ?? null, ...(mouse === mouseFalso && { comandos: mouseFalso.comandos }) });
      }
      send(404);
    } catch { send(400); }
  };
  // usando: o celular mandou movimentos há pouco (aviso na página do PC)
  return Object.assign(mw, { parar, usando: () => !!ativo && Date.now() - ativo.ultimo < 5000 });
}

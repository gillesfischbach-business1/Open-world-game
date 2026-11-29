// Lëtz Adventures – Windows-Programm (Electron). Das Spiel ist dasselbe wie im Browser (Ordner game/ = Vite-Build),
// aber mit wählbarer Grafik-Schnittstelle:
//   DirectX 11  – WebGL über ANGLE/Direct3D 11 (Standard unter Windows, am verträglichsten)
//   OpenGL      – WebGL über ANGLE/OpenGL (Treiber des Grafikkarten-Herstellers)
//   Vulkan      – WebGL über ANGLE/Vulkan
//   DirectX 12  – WebGPU (unter Windows läuft WebGPU auf Direct3D 12)
// Auswahl im Menü „Grafik“; wird gespeichert und beim Neustart angewandt (die Schnittstelle lässt sich nur beim Start setzen).
'use strict';
const { app, BrowserWindow, Menu, protocol, net, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const RENDERERS = {
  d3d11: { label: 'DirectX 11 (empfohlen)', angle: 'd3d11', webgpu: false },
  gl: { label: 'OpenGL', angle: 'gl', webgpu: false },
  vulkan: { label: 'Vulkan', angle: 'vulkan', webgpu: false },
  d3d12: { label: 'DirectX 12 (WebGPU)', angle: 'd3d11', webgpu: true },
};
const QUALITY = { auto: 'Automatisch', low: 'Niedrig', mid: 'Mittel', high: 'Hoch', ultra: 'Ultra' };
const settingsFile = () => path.join(app.getPath('userData'), 'einstellungen.json');
function loadSettings() {
  const def = { renderer: process.platform === 'win32' ? 'd3d11' : 'gl', quality: 'auto', fullscreen: false };
  try { return { ...def, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return def; }
}
function saveSettings(s) { try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); } catch { /* egal */ } }

// Kommandozeile: --renderer=gl|d3d11|vulkan|d3d12  --quality=…  --smoke (Selbsttest: laden, Grafik melden, beenden)
const arg = (k) => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1];
const smoke = process.argv.includes('--smoke');
const settings = loadSettings();
if (arg('renderer') && RENDERERS[arg('renderer')]) settings.renderer = arg('renderer');
if (arg('quality') && QUALITY[arg('quality')]) settings.quality = arg('quality');
const R = RENDERERS[settings.renderer] || RENDERERS.d3d11;

// Grafik-Schalter müssen vor app.ready gesetzt werden
app.commandLine.appendSwitch('use-angle', R.angle);
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('disable-background-timer-throttling');
if (R.webgpu) app.commandLine.appendSwitch('enable-unsafe-webgpu');

// Spieldateien über ein eigenes Schema ausliefern (fetch, WebAssembly und Worker funktionieren wie im Web)
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
const GAME = path.join(__dirname, 'game');

function gameURL() {
  const q = new URLSearchParams();
  q.set(R.webgpu ? 'webgpu' : 'webgl', '');
  if (settings.quality !== 'auto') q.set('q', settings.quality);
  q.set('desktop', settings.renderer);
  return 'app://spiel/index.html?' + q.toString().replace(/=(&|$)/g, '$1');
}

function buildMenu(win) {
  const pick = (key, val) => { settings[key] = val; saveSettings(settings); };
  const restart = async () => {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Jetzt neu starten', 'Später'], defaultId: 0, message: 'Die Grafik-Schnittstelle wird beim nächsten Start verwendet.', detail: 'Jetzt neu starten?' });
    if (r.response === 0) { app.relaunch(); app.exit(0); }
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Spiel', submenu: [
      { label: 'Neu laden', accelerator: 'F5', click: () => win.reload() },
      { label: 'Vollbild', accelerator: 'F11', click: () => { win.setFullScreen(!win.isFullScreen()); pick('fullscreen', win.isFullScreen()); } },
      { label: 'Leistungsanzeige', accelerator: 'F3', click: () => win.webContents.executeJavaScript("document.querySelector('.dbg')?.classList.toggle('on')") },
      { type: 'separator' },
      { label: 'Beenden', accelerator: 'Alt+F4', role: 'quit' },
    ] },
    { label: 'Grafik', submenu: Object.entries(RENDERERS).map(([k, r]) => ({ label: r.label, type: 'radio', checked: settings.renderer === k, click: () => { pick('renderer', k); restart(); } })) },
    { label: 'Qualität', submenu: Object.entries(QUALITY).map(([k, l]) => ({ label: l, type: 'radio', checked: settings.quality === k, click: () => { pick('quality', k); win.loadURL(gameURL()); } })) },
    { label: 'Hilfe', submenu: [
      { label: 'Grafikkarte und Treiber anzeigen', click: () => { const w = new BrowserWindow({ width: 900, height: 700, title: 'GPU-Informationen' }); w.loadURL('chrome://gpu'); } },
      { label: 'Projektseite', click: () => shell.openExternal('https://github.com/gillesfischbach-business1/open-world-game') },
    ] },
  ]));
}

app.whenReady().then(async () => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url); const f = path.normalize(path.join(GAME, decodeURIComponent(u.pathname)));
    if (!f.startsWith(GAME)) return new Response('verboten', { status: 403 });
    return net.fetch(pathToFileURL(f).toString());
  });
  const win = new BrowserWindow({
    width: 1600, height: 900, show: !smoke, backgroundColor: '#0e1116', fullscreen: settings.fullscreen && !smoke,
    title: `Lëtz Adventures – ${R.label}`, autoHideMenuBar: false, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  buildMenu(win);
  win.webContents.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  await win.loadURL(gameURL());

  if (smoke) { // Selbsttest für die automatische Prüfung (GitHub Actions auf echtem Windows)
    const t0 = Date.now(); let res = { ok: false };
    while (Date.now() - t0 < 180000) {
      res = await win.webContents.executeJavaScript(`(() => { const L = window.__letz; if (!L) return { ok: false, text: document.getElementById('ldtxt')?.textContent || '' };
        const gl = document.createElement('canvas').getContext('webgl2'), e = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return { ok: true, backend: L.backend, tier: L.perf.report().tier, gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?', fps: Math.round(L.engine.getFps()) }; })()`).catch(e => ({ ok: false, text: String(e) }));
      if (res.ok) break; await new Promise(r => setTimeout(r, 2000));
    }
    console.log('SMOKE ' + JSON.stringify({ renderer: settings.renderer, ...res, s: Math.round((Date.now() - t0) / 1000) }));
    app.exit(res.ok ? 0 : 1);
  }
});
app.on('window-all-closed', () => app.quit());

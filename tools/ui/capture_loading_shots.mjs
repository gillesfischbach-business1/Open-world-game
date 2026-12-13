// Rohbilder für den Ladebildschirm: lädt das gebaute Spiel (dist/) in Playwright und fotografiert die Szenen aus
// tools/ui/loading_shots.json (ohne HUD). Je Szene zwei Bilder: <name>.png und <name>_himmel.png (Himmel magenta = Maske).
// Wird von tools/ui/make_loading_art.py --capture aufgerufen.
// Aufruf: node tools/ui/capture_loading_shots.mjs --out <ordner> [--nur name1,name2]
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DIST = path.join(ROOT, 'dist');
const arg = (k, d) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d);
const OUT = path.resolve(arg('--out', path.join(ROOT, 'test-out/loading_raw')));
const NUR = arg('--nur', '') ? arg('--nur', '').split(',') : null;
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error('dist/ fehlt – zuerst npm run build'); process.exit(2); }
const SHOTS = JSON.parse(fs.readFileSync(path.join(HERE, 'loading_shots.json'), 'utf8')).filter(s => !NUR || NUR.includes(s.name));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

try {
  for (const s of SHOTS) { // jede Szene in einer frischen Seite: keine Reste (fliegende Autos, Fahndung) aus der vorigen
    const ctx = await browser.newContext({ viewport: { width: s.w ?? 1440, height: s.ht ?? 1080 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('Seitenfehler: ' + e.message));
    await page.addInitScript(() => localStorage.setItem('letz-adventures-v1', '{}')); // ohne Einführungsfenster
    await page.goto(`${BASE}?webgl&q=high&h=${s.h ?? 13}`);
    await page.waitForFunction(() => window.__letz, null, { timeout: 300000, polling: 1000 });
    await page.addStyleTag({ content: '#hud, .intro, #loading, .lux-place, .bubble { display: none !important; }' });
    await page.addScriptTag({ path: path.join(HERE, 'loading_scenes.js') });
    if (s.kind === 'jagd') { // Polizei-Figur vorab laden (kommt sonst erst nach echter Zeit)
      await page.evaluate(() => window.__letz.cops.load());
      await page.waitForFunction(() => window.__letz.cops.ready, null, { timeout: 90000, polling: 500 }).catch(() => console.log('Polizei-Figur nicht geladen'));
    }
    await page.evaluate(s => window.__ls[s.kind](s), s);
    if (s.kind === 'view') { // Fassadenfotos der echten Gebäude in der Nähe nachladen lassen (laden in echter Zeit)
      let ok = 0;
      for (let i = 0; i < 60 && ok < 3; i++) { ok = (await page.evaluate(() => { window.__ls.step(2); return window.__letz.lod2.idle; })) ? ok + 1 : 0; await page.waitForTimeout(500); }
      await page.evaluate(() => window.__ls.step(2));
    }
    // Software-Grafik unter Last kann langsam sein: großzügige Zeit, ein zweiter Versuch
    const snap = async file => { for (let k = 0; ; k++) { try { return await page.screenshot({ path: file, timeout: 400000 }); } catch (e) { if (k) throw e; console.log('Bildschirmfoto wiederholen …'); } } };
    await snap(path.join(OUT, s.name + '.png'));
    await page.evaluate(() => window.__ls.skyOff());
    await snap(path.join(OUT, s.name + '_himmel.png'));
    console.log('Bild:', path.join(OUT, s.name + '.png'));
    await ctx.close();
  }
} finally { await browser.close(); server.close(); }

// Mess-Werkzeug „Spiel von oben ↔ Orthofoto“ (Team Vermessung).
// 1) rendert das gebaute Spiel (dist/) per Playwright in Draufsicht: orthografische Kamera, Norden oben, 1 Pixel = MPP Meter,
//    ohne Nebel, Schatten, Nachbearbeitung, Menschen, Autos und Blëtz – je Messbereich ein Bild
// 2) ruft tools/lux/vergleich.py auf: Orthofoto (ACT, CC0) gleicher Ausschnitt, Überlagerung, Versatz-Messung, Tabelle
// Aufruf:  npm run build && node tools/lux/vergleich.mjs [--out ordner] [--mpp 0.25] [--modus boden|alles] [--bereich name] [--q high]
// Zwischenspeicher fürs Orthofoto: Umgebungsvariable LUX_CACHE (sonst tools/lux/.cache)
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const DIST = path.resolve(arg('--dist', path.join(ROOT, 'dist')));
const OUT = path.resolve(arg('--out', path.join(ROOT, 'test-out/vergleich')));
const MPP = Number(arg('--mpp', '0.25')), MODE = arg('--modus', 'boden'), ONLY = arg('--bereich', ''), Q = arg('--q', 'high');
fs.mkdirSync(OUT, { recursive: true });

/** Messbereiche im Spielrahmen (x = Osten, z = Süden), je 240 m × 240 m */
export const BEREICHE = {
  start_bahnhof: [-20, 10], rockhal: [110, -60], belval_plaza: [-60, -190], hochoefen: [150, -240], universite: [170, -480], wohnviertel: [-200, -610],
};
const SIZE = Number(arg('--groesse', '240'));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
const server = http.createServer((req, res) => {
  const f = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const PX = Math.round(SIZE / MPP);
try {
  const ctx = await browser.newContext({ viewport: { width: PX, height: PX }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('Seitenfehler:', e.message));
  await page.goto(BASE + `?webgl&q=${Q}&h=12&noao`);
  await page.waitForFunction(() => window.__letz, null, { timeout: 300000, polling: 1000 });
  await page.evaluate(() => document.querySelector('.intro button')?.click());
  // Draufsicht vorbereiten
  await page.evaluate(({ MODE }) => {
    const L = window.__letz, s = L.scene, Cam = L.player.camera.constructor; // FreeCamera-Klasse über die Spielerkamera (kein Import nötig)
    L.perf.frame = () => {}; L.engine.setHardwareScalingLevel(1); // feste volle Auflösung (keine automatische Absenkung)
    const cam = new Cam('draufsicht', L.player.camera.position.clone(), s);
    cam.mode = 1; cam.minZ = 1; cam.maxZ = 2000; cam.upVector.set(0, 0, -1); // Norden (−z) oben
    s.activeCamera = cam; s.fogMode = 0; s.shadowsEnabled = false;
    L.env.hour = 12; L.env.setHour(12);
    for (const p of L.people.list) p.root.setEnabled(false);
    for (const d of L.people.dogs?.list ?? []) { d.root.setEnabled(false); d.leash?.setEnabled(false); }
    for (const c of [...L.traffic.cars, ...L.traffic.police]) c.root.setEnabled(false);
    L.player.bletz?.setEnabled?.(false);
    const ground = /^(gelaende|strassen|gehwege|markierung|ueberwege|bordstein|boden_|schienen|bruecken|orthofoto)/;
    for (const m of s.meshes) {
      // Sichtweiten-Stufen aus: aus der Höhe soll alles sichtbar sein
      for (const l of [...(m.getLODLevels?.() ?? [])]) m.removeLODLevel(l.mesh);
      if (MODE === 'boden' && !ground.test(m.name)) m.setEnabled(false);
      if (/^(parkautos_|lack|glas|rad|anbauteile|scheinwerfer|ruecklicht)/.test(m.name)) m.setEnabled(false);
    }
    window.__top = cam;
  }, { MODE });
  const shots = [];
  for (const [name, [cx, cz]] of Object.entries(BEREICHE)) {
    if (ONLY && ONLY !== name) continue;
    const h = SIZE / 2;
    await page.evaluate(({ cx, cz, h }) => {
      const cam = window.__top, L = window.__letz;
      // Blëtz (und damit Spielschleife) an die Stelle setzen, Kamera senkrecht darüber
      L.player.ctrl.setPosition(new cam.position.constructor(cx, 400, cz));
      cam.position.set(cx, 600, cz); cam.setTarget(new cam.position.constructor(cx, 0, cz));
      cam.orthoLeft = -h; cam.orthoRight = h; cam.orthoTop = h; cam.orthoBottom = -h;
    }, { cx, cz, h });
    // einige Bilder abwarten (Software-Grafik)
    await page.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n >= 6) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }));
    const file = path.join(OUT, `spiel_${name}.png`);
    await page.locator('#game').screenshot({ path: file, timeout: 300000 });
    shots.push({ name, x0: cx - h, z0: cz - h, x1: cx + h, z1: cz + h, file });
    console.log('gerendert', name);
  }
  fs.writeFileSync(path.join(OUT, 'bereiche.json'), JSON.stringify({ mpp: MPP, modus: MODE, bereiche: shots }, null, 1));
  await ctx.close();
} finally { await browser.close(); server.close(); }
const py = spawnSync('python3', ['-I', path.join(ROOT, 'tools/lux/vergleich.py'), path.join(OUT, 'bereiche.json')], { stdio: 'inherit' });
process.exit(py.status ?? 1);

// S20-FE-Simulator: Wie schnell läuft „Lëtz Adventures“ auf dem Galaxy S20 FE des Nutzers?
//
// Ohne Grafikkarte kann man keine echten Bildraten messen. Der Simulator misst stattdessen genau,
// WAS das Handy pro Bild tun müsste, und rechnet es mit einem am echten Gerät geeichten Kostenmodell
// in Millisekunden um:
//   1. Spiel im Browser als S20 FE starten (Bildschirm, Pixeldichte, Touch, Grafikchip-Name, Speicher) –
//      der Leistungs-Manager wählt also dieselbe Stufe und Auflösung wie auf dem echten Handy.
//   2. Virtuelle Zeit: jedes Bild zählt für das Spiel als 1/60 s (kein Herunterregeln wegen Software-Grafik).
//   3. An festen Orten (die Route des echten Leistungstests ?bench + Diagnose-Platz) pro Bild erfassen:
//      Zeichenaufrufe, Eckpunkte, Render-Durchgänge mit Pixelzahl, Software-Grafik-Zeit je Zeichenaufruf
//      (Maß für Pixel-Shader × Abdeckung × Überzeichnung) und die Rechenzeit des Prozessors (JavaScript).
//   4. Kostenmodell (tools/devicetest/s20fe/modell.mjs, Eichwerte in kalibrierung.json) → geschätzte
//      Bildzeit auf dem Adreno 650 / Snapdragon 865, Engpass, teuerste Bestandteile.
//
// Aufruf:  npm run build && node tools/devicetest/s20fe.mjs [--dist dist] [--out test-out/s20fe]
//          [--orte route|diag|alle] [--query "h=13"] [--name aktuell] [--schnell]
// Ergebnis: <out>/<name>.json (Rohdaten) und <out>/<name>.md (Bericht), Bildschirmfotos je Ort.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { S20FE } from './s20fe/profil.mjs';
import { schaetze, bericht, KAT } from './s20fe/modell.mjs';
import { profilAuswerten } from './s20fe/profil_js.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const DIST = path.resolve(arg('--dist', path.join(ROOT, 'dist')));
const OUT = path.resolve(arg('--out', path.join(ROOT, 'test-out/s20fe')));
const NAME = arg('--name', 'aktuell');
const ORTE = arg('--orte', 'alle');
const QUERY = arg('--query', '');
const SCHNELL = process.argv.includes('--schnell');
const PROFIL = process.argv.includes('--profil'); // Prozessorzeit je Spiel-System (braucht Build mit --sourcemap)
fs.mkdirSync(OUT, { recursive: true });
// --neu-bewerten <datei.json>: alte Messung mit den aktuellen Eichwerten neu schätzen (ohne Browser)
if (process.argv.includes('--neu-bewerten')) {
  const roh = JSON.parse(fs.readFileSync(arg('--neu-bewerten'), 'utf8'));
  for (const e of roh.ergebnisse) e.schaetzung = schaetze(e);
  const md = bericht(roh);
  fs.writeFileSync(path.join(OUT, `${roh.name}.md`), md); console.log(md); process.exit(0);
}
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`${DIST}/index.html fehlt – zuerst npm run build`); process.exit(2); }

// ---------- Orte: Route des echten Leistungstests (src/core/bench.ts) + Diagnose-Platz (src/core/diag.ts) ----------
const ROUTE = [
  { name: 'Bahnhof (Start, Menschen nah)', from: [4, 3, 26], to: [-10, 3, -20], look: [0, 1.5, -40] },
  { name: 'Belval Plaza (viele Menschen)', from: [-10, 3, -40], to: [-30, 4, -110], look: [-25, 1.5, -95] },
  { name: 'Überflug Rockhal/Hochöfen (Weitsicht)', from: [-20, 30, -110], to: [140, 45, -190], look: [120, 10, -150] },
  { name: 'Straße mit Verkehr (tief)', from: [100, 2.5, -40], to: [40, 2.5, 60], look: [20, 1.5, 100] },
];
const lerp = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
const orte = [];
if (ORTE !== 'diag') for (const [i, L] of ROUTE.entries()) for (const f of SCHNELL ? [0.5] : [0.15, 0.5, 0.85])
  orte.push({ abschnitt: L.name, idx: i, name: `${L.name} @${Math.round(f * 100)} %`, cam: lerp(L.from, L.to, f), look: L.look, spieler: 'unter' });
if (ORTE !== 'route') orte.push({ abschnitt: 'Diagnose-Platz', idx: 9, name: 'Diagnose-Platz (fest)', cam: [4, 3, 26], look: [0, 1.2, -40], spieler: 'kamera' });

// ---------- Webserver ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.env': 'application/octet-stream', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const f = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const URL0 = `http://127.0.0.1:${server.address().port}/index.html?${QUERY}`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const log = (...a) => console.log('[S20 FE]', ...a);
try {
  const ctx = await browser.newContext({ viewport: S20FE.viewport, screen: S20FE.screen, deviceScaleFactor: S20FE.deviceScaleFactor, isMobile: true, hasTouch: true, userAgent: S20FE.userAgent });
  await ctx.addInitScript(`window.__SIM_PROFIL = ${JSON.stringify(S20FE)};`);
  await ctx.addInitScript({ path: path.join(HERE, 's20fe/sonde.js') });
  // --gelernt low:1.2 → so tun, als hätte das Handy diese Stufe/Auflösung schon gelernt (wie bei den echten Messläufen)
  const GEL = arg('--gelernt', ''); if (GEL) { const [tier, sc] = GEL.split(':'); await ctx.addInitScript(`try { localStorage.setItem('letz-perf-v1', JSON.stringify({ gpu: ${JSON.stringify(S20FE.gpu)}, tier: '${tier}', fps: 59, scale: ${Number(sc) || 0} })); } catch {}`); }
  const page = await ctx.newPage(); const fehler = [];
  page.on('pageerror', e => fehler.push(e.message.slice(0, 200)));
  const t0 = Date.now();
  await page.goto(URL0);
  await page.waitForFunction(() => window.__letz && window.__letz.scene && window.__letz.scene.meshes.length > 50, null, { timeout: 600000, polling: 1000 });
  const ladeS = (Date.now() - t0) / 1000;
  // Begrüßung schließen, Babylon-Haken setzen, ein paar Bilder einschwingen lassen
  await page.evaluate(() => { document.querySelector('.intro button')?.click(); window.__sim.hookBabylon(window.__letz.scene); });
  const bilder = n => page.evaluate(n => new Promise(r => { let k = 0; const f = () => ++k >= n ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  await bilder(30);
  const stufe = await page.evaluate(() => { const r = window.__letz.perf.report(); const e = window.__letz.engine; return { tier: r.tier, scale: r.scale, maxScale: r.maxScale, reasons: r.reasons, render: [e.getRenderWidth(), e.getRenderHeight()], backend: window.__letz.backend, steps: r.steps }; });
  log(`geladen in ${ladeS.toFixed(0)} s – Stufe ${stufe.tier}, Auflösung ${stufe.render.join('×')} (${stufe.scale}), ${stufe.backend}`);

  const ergebnisse = [];
  for (const o of orte) {
    // Kamera und Spielfigur setzen (Kamera wird nach der Spiel-Logik in jedem Bild überschrieben)
    await page.evaluate(o => {
      const L = window.__letz, s = L.scene, V = L.player.position.constructor, R = s.activeCamera.getForwardRay().constructor;
      const boden = (x, z) => { const h = s.pickWithRay(new R(new V(x, 900, z), new V(0, -1, 0), 2000), m => m.name === 'gelaende') || s.pickWithRay(new R(new V(x, 900, z), new V(0, -1, 0), 2000), m => m.isPickable && m.isEnabled()); return h && h.hit ? h.pickedPoint.y : 0; };
      const cam = new V(o.cam[0], o.cam[1] + boden(o.cam[0], o.cam[2]), o.cam[2]), look = new V(o.look[0], o.look[1] + boden(o.look[0], o.look[2]), o.look[2]);
      const sp = o.spieler === 'kamera' ? new V(cam.x, boden(cam.x, cam.z) + 1, cam.z) : new V(cam.x, boden(cam.x, cam.z) + 1.5, cam.z);
      L.player.ctrl.setPosition(sp);
      if (!window.__simCamHook) { window.__simCamHook = true; s.onBeforeRenderObservable.add(() => { const c = window.__simCam; if (c) { s.activeCamera.position.copyFrom(c.p); s.activeCamera.setTarget(c.t); } }); }
      window.__simCam = { p: cam, t: look };
    }, o);
    await bilder(SCHNELL ? 25 : 45); // Nachladen (Menschen, Autos, Gras um die Figur)
    // a) Prozessorzeit: Bilder ohne Synchronisierung
    const cpu = await page.evaluate(async () => { for (let i = 0; i < 13; i++) await new Promise(r => requestAnimationFrame(r)); return window.__sim.frames.slice(-12).filter(f => f.draws > 0).map(f => f.jsMs); });
    // a2) Prozessorzeit je Spiel-System (Stichproben-Profil über 40 Bilder)
    let profil = null;
    if (PROFIL && /Plaza.*50|Diagnose|Bahnhof.*50|Verkehr.*50/.test(o.name)) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
      await bilder(40);
      const { profile } = await cdp.send('Profiler.stop'); await cdp.detach();
      profil = await profilAuswerten(profile, 40, DIST);
    }
    // b) Grafikarbeit: 2 Bilder mit Zeitmessung je Zeichenaufruf
    await page.evaluate(() => { window.__sim.timeDraws = true; });
    await bilder(2);
    await page.evaluate(() => { window.__sim.timeDraws = false; });
    const daten = await page.evaluate(() => {
      const S = window.__sim, fr = S.frames.slice(-4).filter(f => f.timed);
      const e = window.__letz.engine, r = window.__letz.perf.report();
      return { frames: fr.map(f => ({ syncMs: f.syncMs, draws: f.draws, verts: f.verts, inst: f.inst, clears: f.clears, fbSwitch: f.fbSwitch, passes: f.passes, list: f.list })),
        render: [e.getRenderWidth(), e.getRenderHeight()], scale: r.scale, steps: r.steps, texMB: S.texBytes / 1048576, bufMB: S.bufBytes / 1048576,
        aktiveMeshes: window.__letz.scene.getActiveMeshes().length };
    });
    await page.screenshot({ path: path.join(OUT, `${NAME}_${o.idx}_${ergebnisse.length}.png`), timeout: 180000 }).catch(() => {});
    const e = { ort: o.name, abschnitt: o.abschnitt, cpuJsMs: cpu, profil, ...daten };
    e.schaetzung = schaetze(e);
    ergebnisse.push(e);
    log(`${o.name}: ${daten.frames[0]?.draws ?? '?'} Zeichenaufrufe, ${((daten.frames[0]?.verts ?? 0) / 1e6).toFixed(2)} Mio. Eckpunkte → ~${e.schaetzung.bildMs.toFixed(1)} ms (${e.schaetzung.fps} FPS, Engpass ${e.schaetzung.engpass})`);
  }
  const programme = await page.evaluate(() => [...window.__sim.programs.values()].map(p => ({ id: p.id, fsLen: p.fs.length, vsLen: p.vs.length, tex: (p.fs.match(/\btexture\w*\s*\(/g) || []).length })));
  const roh = { name: NAME, datum: new Date().toISOString(), dist: DIST, query: QUERY, ladeS, stufe, fehler, programme, ergebnisse };
  fs.writeFileSync(path.join(OUT, `${NAME}.json`), JSON.stringify(roh));
  const md = bericht(roh);
  fs.writeFileSync(path.join(OUT, `${NAME}.md`), md);
  console.log('\n' + md);
  void KAT;
} finally { await browser.close(); server.close(); }

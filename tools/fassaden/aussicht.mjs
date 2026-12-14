// Feste Aussichtspunkte auf Straßenhöhe für Fassaden-Vergleiche (vorher/nachher).
// Stellt Blëtz an echte LOD2-Fassaden (Abstand und Blickwinkel fest), wartet auf die nahen Fassadenfotos und
// macht je Punkt ein Bildschirmfoto – Desktop (q=high bzw. --q) und Handy-Emulation (Galaxy S20 FE, q=mid).
// Aufruf: npm run build && node tools/fassaden/aussicht.mjs --out <Ordner> [--nur desktop|handy] [--q high] [--extra "&nofdet"]
// Ausgabe: <Ordner>/<punkt>-<geraet>.png und messung.json (Zeichenaufrufe, Eckpunkte im Bild je Punkt).
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const arg = (k, d) => process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1] : d;
const OUT = path.resolve(arg('--out', path.join(ROOT, 'test-out/aussicht')));
const NUR = arg('--nur', ''), Q = arg('--q', 'high'), EXTRA = arg('--extra', ''), PUNKTE = arg('--punkte', '');
fs.mkdirSync(OUT, { recursive: true });

/**
 * Aussichtspunkte: `near` = ungefährer Ort (Spielkoordinaten, x Ost, z Süd); das Werkzeug sucht dort die nächste
 * LOD2-Wand, stellt Blëtz `dist` Meter davor und dreht den Blick um `turn` Grad entlang der Wand (Streiflicht-Sicht).
 */
const PUNKTE_ALLE = [
  { name: 'bahnhof', near: [10, -22], dist: 9, turn: 35 },     // Vorplatz Bahnhof Belval-Université / Place de l'Étoile → Plaza-Rückseite
  { name: 'swing', near: [-330, -278], dist: 8, turn: 40 },    // Avenue du Swing, Wohnblöcke
  { name: 'uni', near: [227.5, -511.4], dist: 10, turn: 25 },  // Maison du Savoir (Universität)
  { name: 'plaza', near: [62, -130], dist: 9, turn: 30 },     // Belval Plaza (Einkaufszentrum), Ostseite
].filter(p => !PUNKTE || PUNKTE.split(',').includes(p.name));

// nächste Wand je Punkt aus den LOD2-Grundrissen
const idx = JSON.parse(fs.readFileSync(path.join(DIST, 'data/lod2/index.json'), 'utf8'));
for (const p of PUNKTE_ALLE) {
  let best = null;
  for (const t of idx.tiles) for (const [, , ring] of t.b) {
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[(2 * i + 2) % ring.length], bz = ring[(2 * i + 3) % ring.length];
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz; if (L2 < 64) continue; // Wand mind. 8 m lang
      const s = Math.max(0.15, Math.min(0.85, ((p.near[0] - ax) * vx + (p.near[1] - az) * vz) / L2));
      const qx = ax + vx * s, qz = az + vz * s, d = Math.hypot(qx - p.near[0], qz - p.near[1]);
      if (!best || d < best.d) best = { d, qx, qz, vx, vz, L: Math.sqrt(L2) };
    }
  }
  // Außenseite: Richtung vom Wandpunkt zum Suchpunkt (bzw. senkrecht dazu)
  let nx = -best.vz / best.L, nz = best.vx / best.L;
  if ((p.near[0] - best.qx) * nx + (p.near[1] - best.qz) * nz < 0) { nx = -nx; nz = -nz; }
  const px = best.qx + nx * p.dist, pz = best.qz + nz * p.dist;
  const a = p.turn * Math.PI / 180, tx = best.vx / best.L, tz = best.vz / best.L;
  const fx = -nx * Math.cos(a) + tx * Math.sin(a), fz = -nz * Math.cos(a) + tz * Math.sin(a); // Blickrichtung
  p.pos = [+px.toFixed(2), +pz.toFixed(2)]; p.yaw = Math.atan2(-fx, -fz);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ktx2': 'image/ktx2' };
const server = http.createServer((req, res) => {
  const f = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const GERAETE = {
  desktop: { q: Q, ctx: { viewport: { width: 1280, height: 720 } } },
  handy: { q: 'mid', ctx: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' } },
};
const messung = {};
for (const [g, G] of Object.entries(GERAETE)) {
  if (NUR && NUR !== g) continue;
  const ctx = await browser.newContext(G.ctx), page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/GL Driver|GPU stall|WebGL-|swiftshader/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
  await page.goto(`${BASE}?webgl&q=${G.q}&h=11${EXTRA}`);
  await page.waitForFunction(() => window.__letz, null, { timeout: 300000, polling: 1000 });
  await page.evaluate(() => document.querySelector('.intro button')?.click());
  const frames = n => page.waitForFunction(n => { const s = window.__letz.scene; window.__f0 ??= s.getRenderId(); if (s.getRenderId() - window.__f0 < n) return false; window.__f0 = undefined; return true; }, n, { timeout: 600000, polling: 300 });
  await frames(3);
  for (const p of PUNKTE_ALLE) {
    await page.evaluate(p => { const L = window.__letz, P = L.player; P.ctrl.setPosition(new P.position.constructor(p.pos[0], L.lux.height(p.pos[0], p.pos[1]) + 1.2, p.pos[1]));
      P.yaw = p.yaw + Math.PI; P.camYaw = p.yaw; P.camPitch = 0.12; L.env.hour = 11; L.lod2.update(0, p.pos[0], p.pos[1], true); }, p);
    await frames(4);
    await page.waitForFunction(() => window.__letz.lod2.idle, null, { timeout: 300000, polling: 500 });
    await page.evaluate(p => { const P = window.__letz.player; P.camYaw = p.yaw; P.camPitch = 0.12; }, p);
    await frames(8);
    await page.waitForFunction(() => window.__letz.lod2.idle && window.__letz.scene.isReady(), null, { timeout: 300000, polling: 500 });
    await frames(4);
    messung[`${p.name}-${g}`] = await page.evaluate(async () => { const L = window.__letz, s = L.scene, e = s.getEngine();
      // Zeichenaufrufe genau eines Bildes: Zähler zurücksetzen, ein Bild abwarten
      e._drawCalls?.fetchNewFrame(); await new Promise(r => s.onAfterRenderObservable.addOnce(() => r()));
      const draw = e._drawCalls?.current ?? null, act = s.getActiveMeshes(), list = act.data.slice(0, act.length);
      return { draw, aktiveMeshes: act.length, eckpunkte: list.reduce((a, m) => a + m.getTotalVertices() * Math.max(1, m.thinInstanceCount || 0), 0),
        indices: s.getActiveIndices(), nah: L.lod2.nearCount, tier: L.perf.report().tier }; });
    await page.screenshot({ path: path.join(OUT, `${p.name}-${g}.png`), timeout: 180000 });
    console.log(p.name, g, JSON.stringify(messung[`${p.name}-${g}`]));
  }
  if (errors.length) console.log('Fehler', g, errors.slice(0, 3));
  messung[`fehler-${g}`] = errors.length;
  await ctx.close();
}
fs.writeFileSync(path.join(OUT, 'messung.json'), JSON.stringify({ punkte: PUNKTE_ALLE, messung }, null, 1));
await browser.close(); server.close();

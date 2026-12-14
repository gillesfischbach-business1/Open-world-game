// Automatischer Gesamttest für Lëtz Adventures (Playwright, läuft ohne Grafikkarte mit SwiftShader).
// Startet einen eigenen kleinen Webserver für dist/, lädt das Spiel in mehreren Lagen und prüft:
//   Laden ohne Fehler · Welt vollständig · Thin-Instance-Viertel richtig verteilt · Eckpunkt-Budget Handy ·
//   Steuerung bewegt Blëtz · Verkehr fährt · Ampeln schalten · Nachtlicht · Ton (Touch-Freischaltung, Klänge) · Spielgefühl & Kampf · Bildschirmfotos
// Aufruf: npm run build && node tools/tests/e2e.mjs [--out test-out]
// Ergebnis: Tabelle in der Konsole, test-out/bericht.json, Bildschirmfotos; Exit-Code 1 bei Fehlern.
// Bildraten sind ohne Grafikkarte bedeutungslos und werden nicht geprüft.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.resolve(process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : path.join(ROOT, 'test-out'));
fs.mkdirSync(OUT, { recursive: true });
if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error('dist/ fehlt – zuerst npm run build'); process.exit(2); }

// ---------- kleiner Webserver ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  const f = path.normalize(path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/index.html`;

// ---------- Prüfrahmen ----------
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail: String(detail) }); console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' – ' + detail : ''}`); };
const IGNORE = /GL Driver Message|GPU stall|WebGL-|swiftshader|Automatic fallback to software/i;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

const notes = [];
async function shot(page, file) { // Bildschirmfoto ist Beleg, keine Prüfung: langsame Software-Grafik darf es nicht scheitern lassen
  try { await page.screenshot({ path: path.join(OUT, file), timeout: 120000 }); }
  catch (e) { notes.push(`Bildschirmfoto ${file} übersprungen (${e.message.split('\n')[0].slice(0, 80)})`); console.log('ℹ️ ' + notes.at(-1)); }
}
/** jeder Abschnitt für sich: ein Abbruch verhindert die übrigen Abschnitte nicht */
async function section(name, fn) { if (process.env.NUR && !process.env.NUR.split(',').includes(name)) return; /* NUR=Ton → nur diesen Abschnitt */ try { await fn(); } catch (e) { check(`${name}: ohne Abbruch`, false, e.message.split('\n')[0]); } }
async function open(query, ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, ...ctxOpts });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('Seitenfehler: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 200)); });
  const t0 = Date.now();
  await page.goto(BASE + '?' + query);
  await page.waitForFunction(() => window.__letz, null, { timeout: 240000, polling: 1000 });
  return { ctx, page, errors, loadS: (Date.now() - t0) / 1000 };
}

try {
  await section('Desktop', async () => {
  // ===== 1) Desktop, Stufe high: Laden und Welt =====
  const A = await open('webgl&q=high&h=13');
  check('Spiel lädt (Desktop, Stufe high)', true, `${A.loadS.toFixed(1)} s`);
  await A.page.evaluate(() => document.querySelector('.intro button')?.click());
  await A.page.waitForTimeout(3000);
  check('keine Fehler in der Konsole', A.errors.length === 0, A.errors.slice(0, 3).join(' | '));

  const world = await A.page.evaluate(() => {
    const s = window.__letz.scene, names = s.meshes.map(m => m.name);
    const count = re => names.filter(n => re.test(n)).length;
    const inst = re => s.meshes.filter(m => re.test(m.name)).reduce((a, m) => a + (m.thinInstanceCount || 0), 0);
    return {
      gelaende: count(/^gelaende$/), strassen: count(/^strassen$/), gehwege: count(/^gehwege$/), plaetze: count(/^boden_plaza$/), cafe: count(/^cafe_/), tueren: count(/^(haustueren|tuerrahmen)$/), ueberwege: count(/^ueberwege$/),
      waende: count(/^waende_/), fenster: count(/^fenster$/), hochofenRost: count(/^hochofen_rost$/), cowper: count(/^hochofen_cowper$/),
      bahnhof: count(/^bahnhofsdach$/), ampeln: count(/^ampel_licht\d$/), rahmen: inst(/^fensterrahmen@/), baeume: inst(/^baum@/), laternen: inst(/^street_lamp_mast@/),
      menschen: window.__letz.people.list.length, autos: window.__letz.traffic.cars.length,
      autoLack: s.meshes.filter(m => m.name === 'lack' && m.isEnabled()).length, autoRaeder: s.transformNodes.filter(t => /^wheel-front-left/.test(t.name)).length,
    };
  });
  // rahmen: Fensterrahmen gibt es nur an prozeduralen Gebäuden – seit den echten LOD2-Gebäuden (Block „LOD2“ unten) sind das nur noch
  // die ~190 Gebäude ohne LOD2-Modell (vorher alle 944, Grenze 10000)
  const need = { gelaende: 1, strassen: 1, gehwege: 1, plaetze: 1, cafe: 6, tueren: 2, ueberwege: 1, waende: 5, fenster: 1, hochofenRost: 2, cowper: 2, bahnhof: 1, ampeln: 3, rahmen: 2000, baeume: 300, laternen: 300, menschen: 10, autos: 5, autoLack: 5, autoRaeder: 5 };
  for (const [k, min] of Object.entries(need)) check(`Welt: ${k}`, world[k] >= min, `${world[k]} (mind. ${min})`);

  // ===== Block LOD2 (Team Welt): echte 3D-Gebäude der ACT (tools/lux/import_lod2.py, src/world/lod2.ts) =====
  const lod = await A.page.evaluate(async () => {
    const L = window.__letz, G = L.lod2, w = L.world, T = w.terrain;
    const h = (x, z) => { const fx = (x - T.x0) / T.step, fz = (z - T.z0) / T.step, i = Math.max(0, Math.min(T.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(T.nz - 2, Math.floor(fz))), u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), H = T.h, n = T.nx;
      return (H[j * n + i] * (1 - u) + H[j * n + i + 1] * u) * (1 - v) + (H[(j + 1) * n + i] * (1 - u) + H[(j + 1) * n + i + 1] * u) * v + (T.ofs || 0); };
    // Lage: Grundriss-Ecken der LOD2-Gebäude gegen die nächste OSM-Gebäudekante (world.json)
    const segs = []; for (const b of w.B) { const f = b[3]; if (!f || (b[4] && b[4].mh)) continue; for (let i = 0; i < f.length; i += 2) segs.push([f[i], f[i + 1], f[(i + 2) % f.length], f[(i + 3) % f.length]]); }
    const grid = new Map(), key = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
    for (const sg of segs) { const k = key((sg[0] + sg[2]) / 2, (sg[1] + sg[3]) / 2); (grid.get(k) ?? grid.set(k, []).get(k)).push(sg); }
    const dists = []; let floating = 0, sunk = 0;
    for (const fp of G.footprints) {
      let lo = Infinity;
      for (let i = 0; i < fp.ring.length; i += 2) {
        const x = fp.ring[i], z = fp.ring[i + 1]; lo = Math.min(lo, h(x, z)); let best = 9;
        for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) for (const [ax, az, bx, bz] of grid.get((Math.floor(x / 20) + a) + ',' + (Math.floor(z / 20) + c)) ?? []) {
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z)); }
        if (best < 3) dists.push(best);
      }
      if (fp.base > lo + 0.01) floating++; if (fp.base < lo - 0.5) sunk++;
    }
    dists.sort((a, b) => a - b);
    // Kollision: Strahl (Havok) von außen auf ein hohes LOD2-Gebäude
    const V = L.player.position.constructor, pe = L.scene.getPhysicsEngine(); let hitName = '';
    const fp = G.footprints.find(f => f.h > 15 && f.ring.length >= 8);
    if (fp && pe.raycast) { let cx = 0, cz = 0; const n = fp.ring.length / 2; for (let i = 0; i < fp.ring.length; i += 2) { cx += fp.ring[i] / n; cz += fp.ring[i + 1] / n; }
      const r = pe.raycast(new V(cx + 80, fp.base + 6, cz), new V(cx, fp.base + 6, cz)); hitName = r.hasHit ? (r.body?.transformNode?.name ?? '?') : 'kein Treffer'; }
    // nahe Fotos laden (Belval Plaza)
    for (let k = 0; k < 30 && !G.nearCount; k++) { G.update(0, -20, -113, true); await new Promise(r => setTimeout(r, 500)); }
    const covered = w.B.filter(b => G.covered.has(b[0])).length;
    return { n: G.buildings, meshes: G.meshes.length, physik: G.meshes.filter(m => m.physicsBody).length, covered, median: dists[dists.length >> 1] ?? 99, unter1: dists.filter(d => d < 1).length / Math.max(1, dists.length), punkte: dists.length, floating, sunk, hitName, near: G.nearCount,
      verdeckt: w.B.filter(b => G.covered.has(b[0])).map(b => b[1]).filter(nm => /^Haut fourneau|Park & Ride|Belval-Université$/.test(nm)) };
  });
  check('LOD2: echte 3D-Gebäude geladen', lod.n >= 900 && lod.meshes >= 50, `${lod.n} Gebäude in ${lod.meshes} Meshes (Kachel × Atlas-Seite)`);
  check('LOD2: ersetzt OSM-Klötze', lod.covered >= 600, `${lod.covered} prozedurale Gebäude ersetzt`);
  check('LOD2: Hochöfen, Parkhaus, Bahnhofsdach bleiben eigene Modelle', lod.verdeckt.length === 0, lod.verdeckt.join(', ') || 'keins ersetzt');
  check('LOD2: Lage passt zu OSM (Median < 0,8 m, ≥ 65 % unter 1 m)', lod.median < 0.8 && lod.unter1 >= 0.65, `${lod.punkte} Grundriss-Ecken: Median ${lod.median.toFixed(2)} m, ${(lod.unter1 * 100).toFixed(0)} % unter 1 m`);
  check('LOD2: kein Gebäude schwebt oder versinkt', lod.floating === 0 && lod.sunk === 0, `schwebend ${lod.floating}, > 0,5 m versunken ${lod.sunk}`);
  check('LOD2: Kollision (Havok-Mesh, Strahl trifft Fassade)', lod.physik === lod.meshes && /^lod2_/.test(lod.hitName), `${lod.physik}/${lod.meshes} mit Physik, Strahl trifft ${lod.hitName}`);
  check('LOD2: nahe Fassadenfotos werden nachgeladen', lod.near > 0, `${lod.near} Seiten mit nahen Fotos`);
  // ===== Ende Block LOD2 =====

  // Thin-Instances: jedes Viertel darf nur eigene, nahe Positionen zeichnen (Fehler vom 28.11.: geteilte Geometrie)
  const spread = await A.page.evaluate(() => {
    let worst = 0, name = '';
    for (const m of window.__letz.scene.meshes) {
      if (!m.name.includes('@') || !m.thinInstanceCount) continue;
      const W = m.thinInstanceGetWorldMatrices(), p0 = W[0].getTranslation();
      for (const w of W) { const t = w.getTranslation(), d = Math.hypot(t.x - p0.x, t.z - p0.z); if (d > worst) { worst = d; name = m.name; } } // waagerecht (Höhe zählt nicht)
    }
    return { worst: Math.round(worst), name };
  });
  check('Thin-Instance-Viertel räumlich zusammen', spread.worst <= Math.ceil(64 * Math.SQRT2) + 1, `größte waagerechte Streuung ${spread.worst} m, erlaubt ≤ 92 m (Diagonale eines 64-m-Viertels) – ${spread.name}`);
  const geoShared = await A.page.evaluate(() => {
    const seen = new Map(); let shared = 0;
    for (const m of window.__letz.scene.meshes) { if (!m.name.includes('@') || !m.geometry) continue; if (seen.has(m.geometry)) shared++; seen.set(m.geometry, m.name); }
    return shared;
  });
  check('Viertel teilen keine Geometrie', geoShared === 0, `${geoShared} geteilt`);

  // ===== Vermessung (Team Vermessung): Lage gegen amtliche Messpunkte (LUREF, EPSG:2169) =====
  // Referenzen aus ACT-Daten (CC0): Laternenmast und Straßenbaum (unter den ersten 250 der Liste, also auf jeder Stufe gezeichnet) aus LiDAR 2024, Fahrbahnmitte aus Orthofoto 2025 + LiDAR-MNT
  // (Busspur am Bahnhof). Umrechnung LUREF → Spiel: Affin-Näherung von tools/lux/luref.py (Restfehler ≤ 0,23 m).
  // Schlägt fehl, wenn sich der Spielrahmen (SHIFT/Ursprung) oder die Platzierung von Laternen/Bäumen/Straßen verschiebt.
  const verm = await A.page.evaluate(() => {
    const toGame = (E, N) => { const e = E - 64000, n = N - 63000; return [0.9981130953 * e - 0.0029108104 * n + 81.9804134, -0.0029188937 * e - 1.0008849218 * n - 218.1033327]; };
    const REF = [['laterne', 63911.89, 62729.17, /^street_lamp_mast@/], ['baum', 64119.34, 62825.76, /^baum@/], ['fahrbahnmitte', 63942.24, 62732.2, null]];
    const s = window.__letz.scene, w = window.__letz.world;
    return REF.map(([name, E, N, re]) => {
      const [x, z] = toGame(E, N); let best = 1e9;
      if (re) { for (const m of s.meshes) { if (!re.test(m.name) || !m.thinInstanceCount) continue; for (const M of m.thinInstanceGetWorldMatrices()) { const t = M.getTranslation(); best = Math.min(best, Math.hypot(t.x - x, t.z - z)); } } }
      else for (const r of w.roads) for (let i = 0; i + 5 < r.p.length; i += 3) { const ax = r.p[i], az = r.p[i + 1], dx = r.p[i + 3] - ax, dz = r.p[i + 4] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z)); }
      return { name, d: +best.toFixed(2) };
    });
  });
  for (const v of verm) check(`Vermessung: ${v.name} am echten Ort (< 1,5 m)`, v.d < 1.5, `Abstand ${v.d} m zum amtlichen Messpunkt`);

  // Verkehr fährt
  const carMove = await A.page.evaluate(async () => {
    // nur wache Autos (Dichte nach Tageszeit: schlafende stehen versteckt); nach Bildern warten, nicht nach Sekunden
    const cs = window.__letz.traffic.cars.filter(c => c.kind === 'traffic' && !c.dormant && c.root.isEnabled()).slice(0, 10), a = cs.map(c => c.pos.clone());
    await new Promise(r => { let n = 0; const end = Date.now() + 60000; const f = () => (++n >= 30 || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
    return { n: cs.length, d: Math.max(0, ...cs.map((c, i) => c.pos.subtract(a[i]).length())) };
  });
  check('Verkehr: Autos fahren', carMove.d > 0.2, `weitestes von ${carMove.n} wachen Autos ${carMove.d.toFixed(2)} m in 30 Bildern`);
  // Fahrzeugvielfalt: 15 zivile Bauformen + Sonderfahrzeuge, auf der Straße gemischt
  const fleet = await A.page.evaluate(() => { const T = window.__letz.traffic; return { vorlagen: T.tpl.size, aufStrasse: new Set(T.cars.map(c => c.model)).size }; });
  check('Autos: mindestens 15 zivile Modelle + Sonderfahrzeuge', fleet.vorlagen >= 20, `${fleet.vorlagen} Vorlagen`);
  check('Autos: gemischter Verkehr', fleet.aufStrasse >= 6, `${fleet.aufStrasse} verschiedene Modelle unterwegs`);

  // Ampeln schalten (Zeit vorspulen)
  const sig = await A.page.evaluate(() => {
    const S = window.__letz.signals, mats = [0, 1, 2].map(k => window.__letz.scene.getMaterialByName('ampel_licht' + k));
    const lit = () => mats.map(m => +(m.emissiveColor.r + m.emissiveColor.g).toFixed(2));
    // 30 s in 1-s-Schritten vorspulen (ein voller Umlauf): unabhängig davon, in welcher Phase die Ampel gerade steht
    const a = lit(); let b = a; for (let i = 0; i < 30 && JSON.stringify(b) === JSON.stringify(a); i++) { S.update(1); b = lit(); } return { a, b };
  });
  check('Ampeln schalten um', JSON.stringify(sig.a) !== JSON.stringify(sig.b), `${JSON.stringify(sig.a)} → ${JSON.stringify(sig.b)}`);
  await shot(A.page, 'tag_desktop.png');
  await A.ctx.close();

  });
  await section('Steuerung', async () => {
  // ===== 2) Steuerung (Stufe low: Software-Grafik schafft dort mehrere Bilder pro Sekunde) =====
  const C = await open('webgl&q=low');
  await C.page.evaluate(() => document.querySelector('.intro button')?.click()); await C.page.waitForTimeout(2000);
  const c0 = await C.page.evaluate(() => { const p = window.__letz.player.position; return [p.x, p.z]; });
  // Nach Bildern statt Sekunden warten: das Spiel rechnet höchstens 1/20 s pro Bild, langsame Rechner (CI ~3 Bilder/s) brauchen also länger
  await C.page.keyboard.down('KeyW');
  const t0 = Date.now();
  await C.page.evaluate(() => new Promise(r => { let n = 0; const end = Date.now() + 45000; const f = () => (++n >= 60 || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }));
  const secs = (Date.now() - t0) / 1000;
  const mv = await C.page.evaluate(() => window.__letz.engine.getFps());
  await C.page.keyboard.up('KeyW');
  const c1 = await C.page.evaluate(() => { const p = window.__letz.player.position; return [p.x, p.z]; });
  const moved = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]);
  check('Steuerung: W bewegt Blëtz', moved > 1, `${moved.toFixed(1)} m in 60 Bildern / ${secs.toFixed(0)} s (bei ${mv.toFixed(1)} Bildern/s Software-Grafik)`);
  // Menschlichkeit: Passanten schauen Blëtz an und weichen rasenden Autos aus (auf dem Gehweg, höchstens ±1,1 m seitlich)
  const npc = await C.page.evaluate(async () => {
    const L = window.__letz, ppl = L.people, P = L.player, V = P.position.constructor, wait = ms => new Promise(r => setTimeout(r, ms));
    const frame = () => new Promise(r => requestAnimationFrame(() => r())); // je Schritt ein Bild: unabhängig von der Bildrate
    const dist = x => Math.hypot(x.pos.x - P.position.x, x.pos.z - P.position.z);
    const near = () => ppl.list.filter(x => x.root.isEnabled() && !x.frozen && x.state === 'walk').sort((a, b) => dist(a) - dist(b));
    const q = near()[0]; if (!q) return { fehler: 'kein Mensch in der Nähe' };
    q.state = 'idle'; q.t = 60; q.idleClip = 'idle'; let look = 0;
    for (const side of [1, -1]) {
      const at = q.pos.add(new V(Math.cos(q.yaw), 0, -Math.sin(q.yaw)).scale(2.4 * side)).add(new V(Math.sin(q.yaw), 0, Math.cos(q.yaw)).scale(1.2));
      P.ctrl.setPosition(new V(at.x, at.y + 1.2, at.z)); await wait(2000); look = q.look; if (Math.abs(look) > 0.3) break;
    }
    const bones = ppl.lookBones.get(q)?.length ?? 0;
    q.t = 0;
    // Passant w gezielt festlegen: gehend, ohne Nebenbeschäftigung, auf der Laufspur, höchstens 40 m entfernt
    const w = ppl.list.filter(x => x !== q && x.root.isEnabled() && x.role !== 'sitter' && dist(x) < 40).sort((a, b) => dist(a) - dist(b))[0];
    const c = L.traffic.cars.find(x => x.kind === 'traffic');
    if (!w || !c) return { look, bones, skip: !w ? 'kein Passant unter 40 m' : 'kein Verkehrsauto' };
    ppl.unpair?.(w); if (w.seat) { w.seat.taken = false; w.seat = null; }
    w.state = 'walk'; w.t = 60; w.off = w.offWant = 0; w.react = 0; w.avoid = 0; w.chatCd = 999; w.seatCd = 999; w.winCd = 999; w.tilt = 0;
    ppl.place(w, 1); w.setVisible(true);
    // Testauto merken und am Ende wiederherstellen
    const saved = { kind: c.kind, pos: c.pos.clone(), yaw: c.yaw, speed: c.speed };
    const yaw = w.yaw + Math.PI, start = w.pos.add(new V(Math.sin(w.yaw), 0, Math.cos(w.yaw)).scale(9)), p0 = w.pos.clone(), st = new Set(); let maxOff = 0;
    try {
      for (let i = 0; i < 60; i++) {
        if (i < 40) { c.kind = 'parked'; c.pos.copyFrom(start.add(new V(Math.sin(yaw), 0, Math.cos(yaw)).scale(i * 0.35))); c.yaw = yaw; c.speed = 12; c.sync(0); }
        else c.speed = 0;
        await frame(); st.add(w.state); maxOff = Math.max(maxOff, Math.abs(w.off));
      }
    } finally { c.kind = saved.kind; c.pos.copyFrom(saved.pos); c.yaw = saved.yaw; c.speed = saved.speed; c.sync(0); }
    const restored = c.kind === saved.kind && c.pos.subtract(saved.pos).length() < 0.01;
    w.chatCd = w.seatCd = w.winCd = 0;
    return { look, bones, dodge: st.has('dodge'), moved: Math.hypot(w.pos.x - p0.x, w.pos.z - p0.z), maxOff, restored, wDist: dist(w) };
  });
  check('Menschen: drehen den Kopf zu Blëtz', Math.abs(npc.look ?? 0) > 0.3 && npc.bones > 0, npc.fehler ?? `Blickwinkel ${(npc.look ?? 0).toFixed(2)} rad, ${npc.bones} Knochen für den Blick`);
  if (npc.skip || npc.fehler) { notes.push(`Ausweich-Tests übersprungen: ${npc.skip ?? npc.fehler}`); console.log('ℹ️ ' + notes.at(-1)); }
  else {
    check('Menschen: weichen vor Auto aus', npc.dodge && npc.moved > 1, `ausgewichen ${npc.dodge ? 'ja' : 'nein'}, ${npc.moved.toFixed(1)} m bewegt`);
    check('Menschen: Ausweichen bleibt auf dem Gehweg (|off| ≤ 1,2 m)', npc.maxOff <= 1.2, `größter Versatz ${npc.maxOff.toFixed(2)} m`);
    check('Testauto wiederhergestellt', npc.restored, npc.restored ? 'Art, Ort, Richtung, Tempo wie vorher' : 'abweichend');
  }
  // Café „Kojot Kachkéis“: durch die Tür hineinlaufen, Speisekarte mit E öffnen und bestellen
  await C.page.evaluate(async () => {
    const L = window.__letz, P = L.player, V = P.position.constructor, d = L.cafeDoor;
    P.ctrl.setPosition(new V(d.x - Math.sin(d.yaw) * 2.5, L.cafe.menuSpot.y + 1, d.z - Math.cos(d.yaw) * 2.5)); // Höhe vom Café, nicht vom vorigen Ort await new Promise(r => setTimeout(r, 1500));
    P.camYaw = d.yaw + Math.PI; // W läuft in Blickrichtung = senkrecht durch die Türmitte
  });
  await C.page.keyboard.down('KeyW'); await C.page.waitForFunction(() => { const L = window.__letz, p = L.player.position; const d = L.cafeDoor; return L.cafe.inside(p.x, p.z) && (p.x - d.x) * Math.sin(d.yaw) + (p.z - d.z) * Math.cos(d.yaw) > 4; }, null, { timeout: 30000, polling: 250 }).catch(() => {});
  await C.page.keyboard.up('KeyW');
  const inCafe = await C.page.evaluate(() => { const L = window.__letz, p = L.player.position; return { inside: L.cafe.inside(p.x, p.z), dist: Math.hypot(p.x - L.cafe.menuSpot.x, p.z - L.cafe.menuSpot.z) }; });
  check('Café: begehbar (durch die Tür hinein)', inCafe.inside, `${inCafe.inside ? 'drinnen' : 'draußen'}, ${inCafe.dist.toFixed(1)} m bis zur Speisekarte`);
  await C.page.evaluate(() => { const L = window.__letz, P = L.player, m = L.cafe.menuSpot; P.ctrl.setPosition(new P.position.constructor(m.x, P.position.y, m.z)); });
  // Auf Bilder warten statt auf Sekunden (CI rendert nur ~2–3 Bilder/s); E bis zu 5× drücken, bis die Karte offen ist
  const cafeFrames = n => C.page.evaluate(n => new Promise(r => { let k = 0; const end = Date.now() + 60000; const f = () => (++k >= n || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  await cafeFrames(10);
  for (let i = 0; i < 5; i++) {
    await C.page.keyboard.press('KeyE'); await cafeFrames(10);
    if (await C.page.evaluate(() => /Menüskaart/.test(document.querySelector('.talk.on')?.textContent ?? ''))) break;
  }
  const menu = await C.page.evaluate(() => { const t = document.querySelector('.talk.on'); const n = t ? t.querySelectorAll('.ch button').length : 0; t?.querySelector('.ch button')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return { open: !!t && /Menüskaart/.test(t.textContent), n }; });
  const ordered = await C.page.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /Appetit/.test(t.textContent)), null, { timeout: 60000, polling: 100 }).then(() => true, () => false);
  check('Café: Speisekarte mit E, Bestellung', menu.open && menu.n >= 6 && ordered, `Karte ${menu.open ? 'offen' : 'zu'}, ${menu.n} Knöpfe, Bestellung ${ordered ? 'bestätigt' : 'fehlt'}`);
  check('Steuerung: keine Fehler', C.errors.length === 0, C.errors.slice(0, 2).join(' | '));
  await C.ctx.close();

  });
  // ===== Team LUXEMBURG: Kennzeichen, Straßenbild, Ortsschild, Autoradio =====
  await section('Luxemburg', async () => {
  const X = await open('webgl&q=mid&h=13');
  await X.page.evaluate(() => document.querySelector('.intro button')?.click());
  // auf Bilder warten, nicht auf Sekunden
  const frames = (n, cond = '') => X.page.waitForFunction(([n, c]) => { const s = window.__letz.scene; window.__f0 ??= s.getRenderId(); if (s.getRenderId() - window.__f0 < n) return false; if (c && !(0, eval)(c)) return false; window.__f0 = undefined; return true; }, [n, cond], { timeout: 420000, polling: 200 }); // großzügig: SwiftShader unter Last
  await frames(5);
  const lx = await X.page.evaluate(() => {
    const L = window.__letz, s = L.scene, k = s.getMeshByName('kennzeichen_verkehr'), f = s.getMeshByName('lux_fahnen');
    const hidden = L.traffic.all.filter(c => c.root.getChildMeshes().some(m => m.name.startsWith('kennzeichen') && !m.isVisible)).length;
    return { c: L.lux?.count ?? {}, plates: L.plates.count, parked: L.parkedPlates, k: !!k, hidden, full: L.lux?.atlas.full, flagReady: !!f && f.material.isReady(f) && f.material.albedoTexture === L.lux.atlas.tex };
  });
  check('Luxemburg: Kennzeichen an fahrenden Autos', lx.k && lx.plates > 0 && lx.hidden > 0, `${lx.plates} Schilder, ${lx.hidden} Vorlagen-Schilder ersetzt`);
  check('Luxemburg: Kennzeichen an geparkten Autos', lx.parked > 0, `${lx.parked} Schilder`);
  check('Luxemburg: Straßennamen- und Verkehrsschilder', lx.c.strassenschilder >= 20 && lx.c.verkehrszeichen >= 20, `${lx.c.strassenschilder} Straßennamen, ${lx.c.verkehrszeichen} Verkehrszeichen`);
  check('Luxemburg: Haltestellen mit echten Namen', lx.c.haltestellen >= 15, `${lx.c.haltestellen} Haltestellen, ${lx.c.haeuschen} Wartehäuschen`);
  check('Luxemburg: Fahnen sichtbar, Atlas reicht', lx.c.fahnen >= 6 && lx.flagReady && !lx.full, `${lx.c.fahnen} Fahnen, Material ${lx.flagReady ? 'bereit' : 'NICHT bereit'}`);
  // Ortsschild: zu den Hochöfen springen
  await X.page.evaluate(() => { const L = window.__letz, P = L.player; P.ctrl.setPosition(new P.position.constructor(136, L.lux.height(136, -184) + 1.5, -184)); });
  await frames(3, "/Héichiewen/.test(window.__letz.places.lastText)").catch(() => {});
  const ort = await X.page.evaluate(() => ({ t: window.__letz.places.lastText, on: !!window.__letz.places.banner }));
  check('Luxemburg: Ortsschild bei den Hochöfen', /Héichiewen/.test(ort.t), `${ort.on ? 'sichtbar' : 'schon ausgeblendet (7 s Echtzeit)'}: ${ort.t.replace(/\s+/g, ' ').slice(0, 60)}`);
  await shot(X.page, 'luxemburg-ort.png');
  // Autoradio: neben ein angehaltenes Auto stellen, E drücken
  const ok = await X.page.evaluate(() => {
    const L = window.__letz, P = L.player, c = L.traffic.cars.find(c => c.root.isEnabled() && c.kind !== 'police'); if (!c) return false;
    c.speed = 0; c.kind = 'parked'; P.ctrl.setPosition(new P.position.constructor(c.pos.x + c.fwd.z * 2.2, c.pos.y + 1.5, c.pos.z - c.fwd.x * 2.2)); return true;
  });
  if (ok) { await frames(8); await X.page.keyboard.press('KeyE'); await frames(20, '!!window.__letz.radio.last').catch(() => {}); }
  const rad = await X.page.evaluate(() => ({ car: !!window.__letz.car, id: window.__letz.radio.last?.id ?? '', t: document.querySelector('.lux-radio.on')?.textContent ?? '' }));
  check('Luxemburg: Autoradio beim Einsteigen', rad.car && /Radio Belval/.test(rad.t), `${rad.car ? 'im Auto' : 'nicht eingestiegen'}, ${rad.t.slice(0, 50)}`);
  check('Luxemburg: keine Fehler', X.errors.length === 0, X.errors.slice(0, 2).join(' | '));
  await X.ctx.close();
  });
  await section('Nacht', async () => {
  // ===== 3) Nacht =====
  const N = await open('webgl&q=mid&h=22');
  await N.page.waitForTimeout(2000);
  const night = await N.page.evaluate(() => {
    const s = window.__letz.scene, g = s.getMaterialByName('asphalt') || s.getMeshByName('strassen').material, glass = s.getMaterialByName('glas');
    return { dunkel: +window.__letz.env.hour.toFixed(1), boden: +(g.emissiveColor?.r ?? 0).toFixed(2), fenster: +(glass?.emissiveColor?.r ?? 0).toFixed(2), env: +s.environmentIntensity.toFixed(2) };
  });
  check('Nacht: Laternenlicht auf der Straße', night.boden > 0.5, `Leuchtstärke ${night.boden}`);
  check('Nacht: Fenster leuchten', night.fenster > 0.5, `Leuchtstärke ${night.fenster}`);
  check('Nacht: Himmelslicht gedimmt', night.env < 0.3, `Umgebungslicht ${night.env}`);
  await shot(N.page, 'nacht.png');
  check('Nacht: keine Fehler', N.errors.length === 0, N.errors.slice(0, 2).join(' | '));
  await N.ctx.close();

  });
  await section('Handy', async () => {
  // ===== 4) Handy (Galaxy-S20-FE-ähnlich): Stufe, Eckpunkt-Budget, Touch-Bedienung =====
  const M = await open('webgl', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await M.page.evaluate(() => document.querySelector('.intro button')?.click());
  await M.page.waitForTimeout(3000);
  const mob = await M.page.evaluate(() => {
    const L = window.__letz, s = L.scene, act = s.getActiveMeshes(), list = act.data.slice(0, act.length);
    const verts = list.reduce((a, m) => a + m.getTotalVertices() * Math.max(1, m.thinInstanceCount || 0), 0);
    return { backend: L.backend, tier: L.perf.report().tier, verts, buttons: document.querySelectorAll('.btns button').length, joy: !!document.querySelector('.joy') };
  });
  check('Handy: WebGL2 statt WebGPU', mob.backend === 'WebGL2', mob.backend);
  check('Handy: Stufe nicht high/ultra', mob.tier === 'low' || mob.tier === 'mid', mob.tier);
  check('Handy: Eckpunkte im Bild < 1,5 Mio.', mob.verts < 1.5e6, `${(mob.verts / 1e6).toFixed(2)} Mio.`);
  check('Handy: Touch-Steuerung vorhanden', mob.buttons >= 4 && mob.joy, `${mob.buttons} Knöpfe, Steuerknüppel ${mob.joy}`);
  check('Handy: keine Fehler', M.errors.length === 0, M.errors.slice(0, 2).join(' | '));
  await shot(M.page, 'handy.png');
  await M.ctx.close();
  });
  // ===== 5) TON (Team Audio): Freischaltung per Touch, echte Klänge, Selbsttest ohne Lautsprecher =====
  // Eigener Browser mit der strengen Autoplay-Regel echter Handys (Ton erst nach Nutzer-Aktivierung); danach sofort schließen.
  await section('Ton', async () => {
  const total = fs.readdirSync(path.join(DIST, 'audio')).filter(f => f.endsWith('.mp3')).reduce((a, f) => a + fs.statSync(path.join(DIST, 'audio', f)).size, 0);
  check('Ton: Klangdateien < 8 MB', total > 0 && total < 8e6, `${(total / 1e6).toFixed(2)} MB`);
  const strict = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] });
  try {
    const ctx = await strict.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/130.0 Mobile Safari/537.36' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push('Seitenfehler: ' + e.message));
    page.on('console', m => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 200)); });
    await page.goto(BASE + '?webgl'); await page.waitForFunction(() => window.__letz, null, { timeout: 240000, polling: 1000 });
    const st = () => page.evaluate(() => window.__letz.sfx.stats());
    const before = await st();
    check('Ton: vor der ersten Berührung kein laufender Ton', before.state !== 'running', before.state);
    // Tippen auf den Spielknopf SPRANG: der Knopf ruft preventDefault auf touchstart auf (kein click) – touchend/pointerup müssen reichen
    const tapBtn = async sel => { const b = await page.$(sel); const bb = await b.boundingBox(); await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); };
    await tapBtn('.btns button.main');
    const on = await page.waitForFunction(() => window.__letz.sfx.audio.state === 'running', null, { timeout: 10000, polling: 100 }).then(() => true).catch(() => false);
    check('Ton: nach Tippen (Touch) läuft der AudioContext', on, (await st()).state);
    // wie nach Tab-Wechsel/Anruf: Kontext angehalten → nächste Berührung setzt fort
    await page.evaluate(() => window.__letz.sfx.audio.ctx.suspend());
    await page.evaluate(() => document.querySelector('.intro button')?.click()); await page.waitForTimeout(300);
    await tapBtn('.btns button.main');
    const again = await page.waitForFunction(() => window.__letz.sfx.audio.state === 'running', null, { timeout: 10000, polling: 100 }).then(() => true).catch(() => false);
    check('Ton: nach Unterbrechung setzt die nächste Berührung fort', again, (await st()).state);
    await page.waitForFunction(() => window.__letz.sfx.stats().loaded >= 20, null, { timeout: 60000, polling: 500 }).catch(() => {});
    // ZAP-Knopf: Blitz-Klang muss erklingen
    await page.evaluate(() => { const L = window.__letz; L.sfx.audio.played.length = 0; });
    await tapBtn('.btns button'); // erster Knopf = ZAP
    await page.waitForTimeout(800);
    const z = await st();
    check('Ton: ZAP spielt Blitz-Klang', z.played.includes('blitz_zap'), z.played.join(', ') || 'nichts gespielt');
    // Laufen: Schritte nach Untergrund (nach Bildern warten, nicht nach Sekunden)
    await page.keyboard.down('KeyW');
    await page.evaluate(() => new Promise(r => { let n = 0; const end = Date.now() + 45000; const f = () => (++n >= 60 || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }));
    await page.keyboard.up('KeyW');
    const w = await st();
    check('Ton: Schritte beim Laufen', w.steps.steps > 0, `${w.steps.steps} Schritte, Untergrund ${w.surface}`);
    const mx = await page.evaluate(async () => { const s = window.__letz.sfx.stats(); return { voices: s.voices, max: s.max }; });
    check('Ton: Handy höchstens 12 gleichzeitige Klänge', mx.max === 12 && mx.voices <= 12, `${mx.voices} von ${mx.max}`);
    // Selbsttest: OfflineAudioContext rendert Blitz/Donner und den Motor bei 2 und 22 m/s
    const t = await page.evaluate(() => window.__letz.sfx.selfTest('klein'));
    check('Ton: Pegel bei Blitz + Donner > -40 dBFS (Stille < -90)', t.blitz.db > -40 && t.stille.db < -90, `Blitz ${t.blitz.db} dB, Stille ${t.stille.db} dB`);
    check('Ton: Motor reagiert auf Tempo (Drehzahl, Grundton steigt)', t.motorSchnell.rpm > t.motorLangsam.rpm * 1.5 && t.motorSchnell.grund > t.motorLangsam.grund * 1.4 && t.motorSchnell.db > -45,
      `2 m/s: ${t.motorLangsam.rpm}/min, ${t.motorLangsam.grund} Hz, ${t.motorLangsam.db} dB · 22 m/s: ${t.motorSchnell.rpm}/min Gang ${t.motorSchnell.gear}, ${t.motorSchnell.grund} Hz, ${t.motorSchnell.db} dB`);
    check('Ton: keine Fehler', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  } finally { await strict.close(); }
  });

  // ===== 5) Spielgefühl & Kampf (Team Spielgefühl, AAA-BELVAL-01): Handy-Ansicht, Stufe low =====
  // Bilder werden von Hand gerechnet (Spielschleife angehalten, feste Bildzeit): unabhängig von der Rechnergeschwindigkeit.
  await section('Spielgefühl', async () => {
  const G = await open('webgl&q=low', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
  await G.page.evaluate(() => document.querySelector('.intro button')?.click());
  await G.page.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n >= 10) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }));
  const step = (n, dt = 1 / 30) => G.page.evaluate(({ n, dt }) => { const L = window.__letz; L.engine.stopRenderLoop(); L.engine.getDeltaTime = () => dt * 1000; for (let i = 0; i < n; i++) L.scene.render(); }, { n, dt });
  const run = () => G.page.evaluate(() => { const L = window.__letz; delete L.engine.getDeltaTime; L.engine.runRenderLoop(() => L.scene.render()); });
  await step(30);
  // Sprung: gehalten, bei 60 und 20 Bildern/s gleich hoch
  const jump = {};
  for (const fps of [60, 20]) {
    await step(fps, 1 / fps); await G.page.keyboard.down('Space'); await step(Math.round(1.3 * fps), 1 / fps); await G.page.keyboard.up('Space'); await step(fps, 1 / fps);
    jump[fps] = await G.page.evaluate(() => window.__letz.player.stats.lastJumpHeight);
  }
  check('Sprung: Höhe ≥ 2,2 m (Knopf gehalten)', jump[60] >= 2.2, `${jump[60].toFixed(2)} m bei 60 Bildern/s`);
  check('Sprung: gleich hoch bei 20 Bildern/s', Math.abs(jump[20] - jump[60]) < 0.25, `${jump[20].toFixed(2)} m bei 20 Bildern/s`);
  await G.page.keyboard.press('Space'); await step(40);
  const tap = await G.page.evaluate(() => window.__letz.player.stats.lastJumpHeight);
  check('Sprung: angetippt niedriger (variable Höhe)', tap > 0.5 && tap < jump[60] - 0.8, `${tap.toFixed(2)} m`);
  // Doppelsprung (+ Bodenschlag bei der Landung)
  await G.page.keyboard.down('Space'); await step(12); await G.page.keyboard.up('Space'); await step(2); await G.page.keyboard.down('Space'); await step(14); await G.page.keyboard.up('Space'); await step(50);
  const dbl = await G.page.evaluate(() => { const P = window.__letz.player; return { d: P.stats.doubles, h: P.stats.lastJumpHeight, slams: P.stats.slams }; });
  check('Doppelsprung mit Blitz-Stoß', dbl.d >= 1 && dbl.h > jump[60] + 1, `${dbl.d}×, Gesamthöhe ${dbl.h.toFixed(2)} m, Bodenschläge ${dbl.slams}`);
  // Donnerblitz: Mensch 5 m vor Blëtz wird umgeworfen und weggeschleudert
  const person = await G.page.evaluate(() => {
    const L = window.__letz, P = L.player, V = P.position.constructor;
    const q = L.people.list.filter(x => x.root.isEnabled() && x.state === 'walk').sort((a, b) => a.pos.subtract(P.position).length() - b.pos.subtract(P.position).length())[0];
    if (!q) return { fehler: 'kein Mensch sichtbar' };
    const dir = new V(Math.sin(q.yaw), 0, Math.cos(q.yaw)), at = q.pos.subtract(dir.scale(5));
    P.ctrl.setPosition(new V(at.x, q.pos.y + 1.0, at.z)); P.yaw = q.yaw; P.camYaw = q.yaw + Math.PI; P.camPitch = 0.22;
    q.state = 'idle'; q.t = 60; window.__Q = { q, p0: q.pos.clone() }; return {};
  });
  await step(10);
  await G.page.evaluate(() => { const L = window.__letz; L.combat.energy = 100; window.__Q.p0 = window.__Q.q.pos.clone(); L.combat.fire(1); });
  await step(2); await shot(G.page, 'blitz_handy.png');
  await step(30);
  const hitP = await G.page.evaluate(() => { const { q, p0 } = window.__Q; return { state: q.state, moved: Math.hypot(q.pos.x - p0.x, q.pos.z - p0.z) }; });
  if (person.fehler) { notes.push('Blitz-Test Mensch übersprungen: ' + person.fehler); console.log('ℹ️ ' + notes.at(-1)); }
  else check('Donnerblitz wirft Menschen um und schleudert sie weg', (hitP.state === 'down' || hitP.state === 'up') && hitP.moved > 1.5, `Zustand ${hitP.state}, ${hitP.moved.toFixed(1)} m weggeschleudert`);
  // Auto: anheben/wegschleudern, nach mehreren Treffern Explosion
  const car = await G.page.evaluate(async () => {
    const L = window.__letz, P = L.player, c = L.traffic.cars.find(x => x.kind === 'traffic'); if (!c) return null;
    const place = () => { c.pos.copyFrom(P.position.add(P.forward.scale(4))); c.pos.y = P.position.y - 0.85; c.root.position.copyFrom(c.pos); c.root.setEnabled(true); };
    c.kind = 'parked'; c.speed = 0; place(); c.sync(0);
    // Menschen in der Nähe beiseite (der Blitz soll das Auto treffen)
    for (const q of L.people.list) if (q.pos.subtract(P.position).length() < 12) q.setVisible(false);
    window.__C = { c, place, p0: c.pos.clone() }; return { model: c.model };
  });
  if (!car) { notes.push('Auto-Test übersprungen: kein Verkehrsauto'); console.log('ℹ️ ' + notes.at(-1)); }
  else {
    await G.page.evaluate(() => { const L = window.__letz; L.combat.energy = 100; L.combat.fire(0); });
    let maxUp = 0, moved = 0;
    for (let i = 0; i < 20; i++) { await step(1); const r = await G.page.evaluate(() => { const { c, p0 } = window.__C; return [c.pos.y - p0.y, c.pos.subtract(p0).length()]; }); maxUp = Math.max(maxUp, r[0]); moved = Math.max(moved, r[1]); }
    check('Donnerblitz schleudert ein Auto', maxUp > 0.5 && moved > 1, `${maxUp.toFixed(1)} m hoch, ${moved.toFixed(1)} m bewegt`);
    for (let k = 0; k < 5; k++) {
      if (await G.page.evaluate(() => window.__letz.combat.stats.explosions > 0)) break;
      await step(45); await G.page.evaluate(() => { const L = window.__letz; window.__C.place(); L.combat.energy = 100; L.combat.fire(0); }); await step(2);
    }
    const ex = await G.page.evaluate(() => ({ n: window.__letz.combat.stats.explosions, burn: window.__letz.zap.stats.burning }));
    check('Auto explodiert nach mehreren Treffern (Feuer/Rauch)', ex.n >= 1 && ex.burn >= 1, `${ex.n} Explosion(en), ${ex.burn} Brandstelle(n)`);
    await step(6); await shot(G.page, 'explosion_handy.png');
  }
  // Eckpunkte mit allen Effekten im Bild
  const vx = await G.page.evaluate(() => { const s = window.__letz.scene, a = s.getActiveMeshes(), l = a.data.slice(0, a.length); return l.reduce((n, m) => n + m.getTotalVertices() * Math.max(1, m.thinInstanceCount || 0), 0); });
  check('Spielgefühl: Eckpunkte Handy mit Effekten < 1,5 Mio.', vx < 1.5e6, `${(vx / 1e6).toFixed(2)} Mio.`);
  // K.o. und Aufwachen am Startpunkt, Fahndung zurück
  await G.page.evaluate(() => { const L = window.__letz; L.crime(2); L.combat.hurt(999); });
  const ko = await G.page.evaluate(() => window.__letz.combat.ko && window.__letz.player.ko);
  await step(150);
  const wake = await G.page.evaluate(() => { const L = window.__letz, p = L.player.position; return { ko: L.combat.ko, hp: L.combat.hp, wanted: L.wanted, d: Math.hypot(p.x - 4, p.z - 16) }; });
  check('K.o. bei 0 Lebensenergie, Aufwachen am Startpunkt', ko && !wake.ko && wake.hp >= 100 && wake.wanted < 1 && wake.d < 3, `K.o. ${ko}, danach Leben ${Math.round(wake.hp)}, Fahndung ${wake.wanted.toFixed(1)}, ${wake.d.toFixed(1)} m vom Startpunkt`);
  // Polizei zu Fuß bei hoher Fahndung (Figur wird nachgeladen: echte Zeit laufen lassen)
  await run();
  await G.page.evaluate(() => { const L = window.__letz; L.crime(4); L.traffic.setWanted(4, L.player.position); });
  await G.page.evaluate(() => new Promise(r => setTimeout(r, 300)));
  await G.page.evaluate(() => { const L = window.__letz, P = L.player, c = L.traffic.police[0]; if (c) { c.pos.copyFrom(P.position.add(P.forward.scale(14))); c.pos.y = P.position.y - 0.85; c.speed = 0; } });
  // Streifenwagen fahren über die Straßen heran (~25 s Spielzeit); langsame Rechner (CI ~2,6 Bilder/s) brauchen dafür Minuten
  await G.page.waitForFunction(() => window.__letz.cops.list.length > 0, null, { timeout: 300000, polling: 1000 }).catch(() => {});
  const cops = await G.page.evaluate(() => window.__letz.cops.stats);
  check('Polizei steigt bei hoher Fahndung aus (zu Fuß)', cops.spawned >= 1, `${cops.spawned} Polizisten ausgestiegen`);
  // Hinweis im Auto: am E-Knopf statt mittig über dem Kennzeichen
  await G.page.evaluate(() => { const L = window.__letz, P = L.player; L.crime(-99); const c = L.traffic.cars.find(c => (c.kind === 'traffic' || c.kind === 'parked') && !c.dormant && c.root.isEnabled()); c.kind = 'parked'; c.speed = 0; P.ctrl.setPosition(c.pos.add(new P.position.constructor(2.5, 1.2, 0))); });
  await G.page.evaluate(() => new Promise(r => setTimeout(r, 600)));
  await G.page.evaluate(() => { const b = document.querySelector('.btns button.act'); b.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true })); b.dispatchEvent(new TouchEvent('touchend', { bubbles: true })); });
  await G.page.waitForFunction(() => !!window.__letz.car && document.querySelector('.btns button.act')?.classList.contains('hint'), null, { timeout: 30000, polling: 250 }).catch(() => {});
  const hint = await G.page.evaluate(() => ({ car: !!window.__letz.car, btn: document.querySelector('.btns button.act')?.classList.contains('hint'), prompt: getComputedStyle(document.querySelector('.prompt')).display }));
  check('Handy: Aussteigen-Hinweis am E-Knopf (nicht über dem Kennzeichen)', hint.car && hint.btn && hint.prompt === 'none', `im Auto ${hint.car}, Knopf ${hint.btn ? 'leuchtet' : 'aus'}, Mitte ${hint.prompt}`);
  await shot(G.page, 'auto_hinweis_handy.png');
  check('Spielgefühl: keine Fehler', G.errors.length === 0, G.errors.slice(0, 2).join(' | '));
  await G.ctx.close();
  });

  // ===== OPTIK (Team Optik): Wetterwechsel und Stufen-Schalter der Effekte =====
  await section('Optik', async () => {
  const O = await open('webgl&q=mid&h=13');
  await O.page.evaluate(() => document.querySelector('.intro button')?.click());
  const frames = (pg, n) => pg.evaluate(n => new Promise(r => { let k = 0; const end = Date.now() + 60000; const f = () => (++k >= n || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  await frames(O.page, 5);
  const base = await O.page.evaluate(() => { const L = window.__letz, s = L.scene;
    return { himmel: !!s.getMeshByName('himmel'), weather: L.env.weather, kinds: typeof L.env.setWeather, gras: s.getMeshByName('grasbueschel')?.thinInstanceCount ?? -1,
      wind: !!s.getMaterialByName('laub')?.pluginManager?.getPlugin('Wind'), surf: !!s.getMaterialByName('asphalt')?.pluginManager?.getPlugin('Oberflaeche'),
      kontakt: s.getMeshByName('kontaktschatten')?.thinInstanceCount ?? -1 }; });
  check('Optik: eigener Himmel mit Wolken', base.himmel, base.himmel ? 'Himmels-Shader aktiv' : 'fehlt');
  // Gras nur auf echtem Grün (Luftbild-Maske): Start auf Pflaster = kein Gras; auf der nächsten Wiese = Gras
  const lawn = await O.page.evaluate(async () => { const L = window.__letz, G = L.look.grass, P = L.player; await G.ready;
    const atStart = G.grassAt(P.position.x, P.position.z), w = G.lawnNear(P.position.x, P.position.z); if (!w) return { atStart, w };
    P.ctrl.setPosition(new P.position.constructor(w.x, L.lux.height(w.x, w.z) + 1.5, w.z)); return { atStart, w }; });
  await frames(O.page, 8);
  base.gras = await O.page.evaluate(() => window.__letz.scene.getMeshByName('grasbueschel')?.thinInstanceCount ?? -1);
  check('Optik: kein Gras auf dem gepflasterten Startplatz (Luftbild-Maske)', lawn.atStart === false, `Start ${lawn.atStart ? 'Rasen' : 'Pflaster'}, Wiese bei ${lawn.w ? lawn.w.x.toFixed(0) + ',' + lawn.w.z.toFixed(0) : '–'}`);
  check('Optik (mid): Gras (auf Wiese), Wind, Oberflächen, Kontaktschatten an', base.gras > 0 && base.wind && base.surf && base.kontakt > 0, `Grasbüschel ${base.gras}, Wind ${base.wind}, Oberflächen ${base.surf}, Kontaktschatten ${base.kontakt}`);
  // Wetterwechsel: Meldung an Zuhörer, Regen fällt, Straßen werden nass – und wieder trocken/klar
  const rain = await O.page.evaluate(async () => { const L = window.__letz, seen = [];
    L.env.onWeather.add(e => seen.push(e.kind)); L.env.setWeather('rain', 0);
    await new Promise(r => { let k = 0; const f = () => ++k >= 20 ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
    const ps = L.scene.particleSystems.find(p => p.name === 'regen');
    return { seen, kind: L.env.weather, rain: +L.env.rain.toFixed(2), wet: +L.env.wet.toFixed(2), drops: ps ? ps.getActiveCount() : -1 }; });
  check('Wetter: Regen setzt ein (Meldung, Tropfen, nasse Straßen)', rain.seen.includes('rain') && rain.kind === 'rain' && rain.rain > 0.5 && rain.wet > 0.5 && rain.drops > 0,
    `Meldungen ${JSON.stringify(rain.seen)}, Regen ${rain.rain}, Nässe ${rain.wet}, Tropfen ${rain.drops}`);
  await shot(O.page, 'regen.png');
  const dry = await O.page.evaluate(async () => { const L = window.__letz; L.env.setWeather('clear', 0);
    await new Promise(r => { let k = 0; const f = () => ++k >= 10 ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
    return { kind: L.env.weather, rain: +L.env.rain.toFixed(2), wet: +L.env.wet.toFixed(2) }; });
  check('Wetter: zurück auf sonnig', dry.kind === 'clear' && dry.rain < 0.05 && dry.wet < 0.05, `Lage ${dry.kind}, Regen ${dry.rain}, Nässe ${dry.wet}`);
  // ----- Team FASSADEN (umgebungs-kuenstler): Nah-Details der echten LOD2-Fassaden (src/world/fassaden_detail.ts) -----
  const fd = await O.page.evaluate(() => { const L = window.__letz, s = L.scene, ms = L.lod2.meshes, act = new Set(s.getActiveMeshes().data.slice(0, s.getActiveMeshes().length));
    const sicht = ms.filter(x => act.has(x));
    return { seiten: ms.length, mitDetail: L.fdet?.pages ?? 0, plugin: ms.filter(x => x.material?.pluginManager?.getPlugin('FassadenDetail')).length,
      attribut: ms.every(x => x.isVerticesDataPresent('fdetA') && x.isVerticesDataPresent('fdetB')), sichtbar: sicht.length, bereit: sicht.filter(x => x.material.isReady(x)).length,
      atlas: L.fdet?.tex?.name?.replace(/^.*assets\/tex\//, '') ?? '', scharf: !!L.fdet?.opt.sharpen }; });
  check('Fassaden: Nah-Details an allen LOD2-Seiten, Shader bereit', fd.seiten > 0 && fd.mitDetail === fd.seiten && fd.plugin === fd.seiten && fd.attribut && fd.sichtbar > 0 && fd.bereit === fd.sichtbar,
    `${fd.mitDetail}/${fd.seiten} Seiten, sichtbar ${fd.sichtbar}, bereit ${fd.bereit}, Atlas ${fd.atlas}`);
  check('Fassaden (mid): ohne Schärfen (nur eine Zusatz-Abfrage)', !fd.scharf, `Schärfen ${fd.scharf}`);
  check('Optik: keine Fehler', O.errors.length === 0, O.errors.slice(0, 2).join(' | '));
  await O.ctx.close();
  // Stufe low: teure Effekte aus (kein Gras, kein Wind, keine Pfützen), Kontaktschatten bleiben
  const Lo = await open('webgl&q=low&h=13');
  await Lo.page.evaluate(() => document.querySelector('.intro button')?.click()); await frames(Lo.page, 5);
  const low = await Lo.page.evaluate(() => { const s = window.__letz.scene, sp = s.getMaterialByName('asphalt')?.pluginManager?.getPlugin('Oberflaeche');
    return { gras: !!s.getMeshByName('grasbueschel'), wind: !!s.getMaterialByName('laub')?.pluginManager?.getPlugin('Wind'), pfuetzen: !!sp?.usePuddles, kontakt: !!s.getMeshByName('kontaktschatten'), schatten: !!window.__letz.env.shadows }; });
  check('Optik (low): Gras, Wind, Pfützen, Schatten aus – Kontaktschatten an', !low.gras && !low.wind && !low.pfuetzen && !low.schatten && low.kontakt, JSON.stringify(low));
  // Team FASSADEN: auf low die kleine Atlas-Fassung (512 px) und kein Schärfen
  const fdl = await Lo.page.evaluate(() => { const L = window.__letz; return { seiten: L.lod2.meshes.length, mitDetail: L.fdet?.pages ?? 0, atlas: L.fdet?.tex?.name ?? '', scharf: !!L.fdet?.opt.sharpen }; });
  check('Fassaden (low): Nah-Details mit kleinem Atlas, ohne Schärfen', fdl.mitDetail === fdl.seiten && fdl.seiten > 0 && /\/lo\/fassade_detail/.test(fdl.atlas) && !fdl.scharf, `${fdl.mitDetail}/${fdl.seiten} Seiten, ${fdl.atlas.replace(/^.*assets\/tex\//, '')}`);
  check('Optik low: keine Fehler', Lo.errors.length === 0, Lo.errors.slice(0, 2).join(' | '));
  await Lo.ctx.close();
  });
  // ===================== Team VERKEHR & FAHRZEUGE (Verkehrsregeln, Busse, Parkhäuser, Fahrphysik) =====================
  // Alles ohne Wanduhr: Verkehr über traffic.simulate (feste Schritte, ohne Bild), Physik über feste 1/60-s-Schritte,
  // Laufen und Bildschirmfotos über eine feste Zahl gezeichneter Bilder.
  await section('Verkehr', async () => {
  const V = await open('webgl&q=high&h=13');
  await V.page.evaluate(() => document.querySelector('.intro button')?.click());
  const frames = n => V.page.evaluate(n => new Promise(r => { let k = 0; const end = Date.now() + 120000; const f = () => (++k >= n || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  await frames(10);
  const home = await V.page.evaluate(() => { const p = window.__letz.player.position; return [p.x, p.y, p.z]; });
  // Rot: Auto 55 m vor einem Ampelknoten, eigene Gruppe auf Rot → hält vor der Haltelinie; bei Grün fährt es weiter
  const red = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, N = L.net, S = L.signals; let pick = null;
    for (const p of N.paths) { if (!p.drive || p.foot || p.nd || p.garage || p.len < 70) continue;
      for (const e of [1, 0]) { const nd = p.node[e], dir = e === 1 ? 1 : -1; if (!nd || !nd.signal || nd.ends.length < 3) continue; const end = nd.ends.find(x => x.p === p && x.e === e);
        if (!end || end.group < 0 || (p.oneway && dir === -1)) continue; pick = { p, dir, end, nd }; break; } if (pick) break; }
    if (!pick) return { fehler: 'kein Ampelknoten' };
    const c = T.cars.find(x => x.kind === 'traffic' && !x.bus && !x.dormant && !x.body);
    for (const o of T.cars) if (o !== c && o.path === pick.p) o.lost = true; // freie Bahn
    c.path = pick.p; c.dir = pick.dir; c.s = pick.dir === 1 ? pick.p.len - 55 : 55; T.reset(c); c.lane = 0; c.off = N.laneOffset(c.path, c.dir, 0); c.speed = 11; T.place(c); T.plan(c);
    const g = pick.end.group; S.t = g === 0 ? 15.5 : 0.5; S.update(0); // Rot mit ≥ 15 s Rest
    T.simulate(12, c.pos.clone(), 0.05);
    const st = S.state(g), rem = T.remaining(c), v = c.speed, before = c.path === pick.p && !c.man;
    S.t = g === 0 ? 31.9 : 15.9; T.simulate(20, c.pos.clone(), 0.05); // Grün
    return { st, rem, v, before, weiter: c.path !== pick.p || !!c.man, at: [pick.nd.x, pick.nd.y, pick.nd.z] };
  });
  check('Verkehr: hält bei Rot vor der Haltelinie', !red.fehler && red.st === 'r' && red.before && red.v < 0.3 && red.rem > -0.5 && red.rem < 12, red.fehler ?? `Ampel ${red.st}, ${red.v.toFixed(2)} m/s, ${red.rem.toFixed(1)} m vor dem Knoten`);
  check('Verkehr: fährt bei Grün weiter', !red.fehler && red.weiter, red.fehler ?? (red.weiter ? 'über den Knoten' : 'steht noch'));
  // Langzeitlauf: 10 Spielminuten ohne Bild; danach Rechtsverkehr auf Zweirichtungsstraßen geometrisch prüfen
  const run = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, N = L.net, sim = T.simulate(600, L.player.position.clone(), 0.1);
    // Stichprobe: geparkte Autos zählen nicht mit – reicht sie nicht, nach je 60 Spielsekunden erneut zählen (höchstens 4-mal)
    let bad = 0, n = 0; for (let k = 0; k < 4 && n < 5; k++) { if (k) T.simulate(60, L.player.position.clone(), 0.1);
      for (const c of T.cars) { if (c.kind !== 'traffic' || c.dormant || c.man || c.park || c.body || c.path.oneway || c.lcT > 0 || c.path.nd) continue;
      const q = N.sample(c.path, c.s, c.dir, 0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), side = (c.pos.x - q.x) * (-q.dz) + (c.pos.z - q.z) * q.dx; n++; if (side < 0.3) bad++; } }
    return { sim, bad, n, park: { ...T.parking.stats } };
  });
  check('Verkehr: rechte Fahrbahnseite', run.n >= 5 && run.bad === 0 && run.sim.laneErr === 0, `${run.bad} von ${run.n} Autos links der Mitte, im Lauf ${(run.sim.laneErr * 100).toFixed(1)} %`);
  check('Parken: KI-Autos parken ein und fahren wieder aus (10 Spielminuten)', run.park.ins >= 1 && run.park.outs >= 1, `${run.park.ins}× eingeparkt, ${run.park.outs}× ausgeparkt`);
  check('Verkehr: keine Verklemmung in 10 Spielminuten', run.sim.stuck === 0 && run.sim.jamRa === 0 && run.sim.maxWait < 90, `längstes Warten ${run.sim.maxWait.toFixed(0)} s, ${run.sim.stuck} Autos > 90 s, Kreisverkehr-Stau ${run.sim.jamRa}, Ø ${run.sim.meanSpeed.toFixed(1)} m/s ${run.sim.stuckList.slice(0, 2).join(' | ')}`);
  // Bus: auf echter Linie 70 m vor der Haltestelle (nächste zum Spieler) → hält, Türen auf, Haltestellenname
  const busAt = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, P = L.player.position; if (!T.buses.length) return null;
    // Haltestelle nahe beim Spieler, an der sich der Bus auf eine Fahrbahn setzen lässt
    // nur Haltestellen, vor denen die Linie auf 80 m einer befahrbaren Straße folgt (nicht durch den Busbahnhof)
    const N = L.net, onRoad = (l, u) => { const i = l.cum.findIndex(v => v >= u); if (i < 0) return false; const q = N.nearestDrive(l.pts[2 * i], NaN, l.pts[2 * i + 1], 7); return !!q && !q.p.nd && !q.p.garage; };
    const all = []; for (let i = 0; i < T.lines.length; i++) for (const s of T.lines[i].stops) if (s.u > 150 && s.u < T.lines[i].len - 100 && [-80, -60, -40, -20, 0].every(du => onRoad(T.lines[i], s.u + du))) all.push({ li: i, u: s.u, x: s.x, z: s.z, d: Math.hypot(s.x - P.x, s.z - P.z) });
    all.sort((a, b) => a.d - b.d); const b = T.buses[0], best = all.slice(0, 25).filter(s => T.placeBus(b, s.li, s.u - 70)).slice(0, 8);
    if (best.length) L.player.ctrl.setPosition(new P.constructor(best[0].x + 12, L.player.position.y + 30, best[0].z + 12)); // Spieler in die Nähe (sonst setzt der Verkehr den Bus woanders ein)
    return best;
  });
  await frames(8);
  const bus = await V.page.evaluate(best => {
    const L = window.__letz, T = L.traffic, b = T.buses[0]; if (!b || !best?.length) return { fehler: 'kein Bus / keine Haltestelle' };
    // nacheinander an bis zu 8 nahe Haltestellen setzen (manche Linien führen durch Busbahnhöfe ohne passende Fahrbahn)
    let t = 0, tries = 0, li = -1; for (const s of best) { tries++; li = s.li; T.placeBus(b, s.li, s.u - 70); for (t = 0; t < 90 && !(b.bus.dwell > 0); t += 0.1) T.simulate(0.1, b.pos.clone(), 0.1); if (b.bus.dwell > 0) break; }
    const atStop = b.bus.atStop; for (let k = 0; k < 10; k++) T.simulate(0.1, b.pos.clone(), 0.1);
    const f = b.fwd, V3 = b.pos.constructor, at = new V3(b.pos.x - f.z * 9 + f.x * 4, b.pos.y + 1.5, b.pos.z + f.x * 9 + f.z * 4); // rechts neben dem Bus
    L.player.ctrl.setPosition(at); L.player.camYaw = Math.atan2(b.pos.x - at.x, b.pos.z - at.z) + Math.PI; L.player.camPitch = 0.15;
    return { line: T.lines[li].ref, t, tries, atStop, doors: b.bus.doors };
  }, busAt);
  check('Bus: hält an der Haltestelle (Türen auf)', !bus.fehler && !!bus.atStop && bus.doors > 0.5, bus.fehler ?? `Linie ${bus.line}, „${bus.atStop}“ nach ${bus.t.toFixed(0)} s (Versuch ${bus.tries}), Türen ${bus.doors.toFixed(2)}`);
  if (!bus.fehler) {
    await frames(20);
    const dn = await V.page.evaluate(() => { const T = window.__letz.traffic, d = T.doorNodes.get(T.buses[0]); return d ? Math.max(...d.map(t => Math.abs(t.n.position.z - t.z))) : -1; });
    check('Bus: Türflügel sichtbar geöffnet', dn > 0.3, `Flügel ${dn.toFixed(2)} m verschoben`);
    await shot(V.page, 'verkehr_bus_haltestelle.png');
  }
  // Busse am Busbahnhof „Gare routière“ (Linienstück ohne Fahrweg, Linienende): kommen voran statt zu kreisen.
  // Je Linie 3 Spielminuten in festen Schritten (ohne Wanduhr); gemessen: Fortschritt entlang der Linie und Umläufe um die Haltestelle.
  const gare = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, b = T.buses[0]; if (!b) return { fehler: 'kein Bus' };
    const out = [];
    for (let li = 0; li < T.lines.length; li++) {
      const l = T.lines[li], st = l.stops.find(s => /Gare routi/.test(s.n)); if (!st) continue;
      if (!T.placeBus(b, li, Math.max(20, st.u - 150))) { out.push({ ref: l.ref, fehler: 'nicht einsetzbar' }); continue; }
      const S = b.bus, u0 = S.u; let wind = 0, prev = null, maxWind = 0, uMax = u0, t = 0;
      for (; t < 180; t += 0.5) {
        T.simulate(0.5, b.pos.clone(), 0.1);
        if (b.bus !== S) break; // neu eingesetzt (Netzlücke abseits): bis hierhin werten
        if (S.line === l) uMax = Math.max(uMax, S.u);
        const dx = b.pos.x - st.x, dz = b.pos.z - st.z;
        if (dx * dx + dz * dz < 150 * 150) { const a = Math.atan2(dx, dz); if (prev !== null) { let d = a - prev; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; wind += d; maxWind = Math.max(maxWind, Math.abs(wind)); } prev = a; } else { prev = null; wind = 0; }
      }
      out.push({ ref: l.ref, stop: st.n.replace(/,.*$/, ''), u0: Math.round(u0), u1: Math.round(uMax), sameLine: true, changed: S.turns > 0, lines: S.line.ref, t, kreise: maxWind / (2 * Math.PI) });
    }
    return { out };
  });
  if (gare.fehler) check('Bus: kein Kreisen am Busbahnhof', false, gare.fehler);
  else {
    const ok = r => !r.fehler && r.kreise < 2 && (r.changed || (r.sameLine && r.u1 - r.u0 >= 250));
    check('Bus: kein Kreisen am Busbahnhof (Gare routière), Linie kommt voran', gare.out.length >= 4 && gare.out.every(ok),
      gare.out.map(r => r.fehler ? `${r.ref}: ${r.fehler}` : `${r.ref} ${r.changed ? 'Linienende→' + r.lines : `+${r.u1 - r.u0} m`} ${r.kreise.toFixed(1)} Kreise${ok(r) ? '' : ' ✗'}`).join(', '));
  }
  // Parkhäuser: KI-Auto fährt die Rampe hinauf auf Ebene ≥ 1
  const ramp = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, N = L.net;
    return L.garages.map(G => {
      const hel = G.paths.filter(p => p.y[p.y.length - 1] - p.y[0] > 2 && p.y[0] >= G.base - 0.5).sort((a, b) => a.y[0] - b.y[0])[0]; if (!hel) return { g: G.name, lv: -1 };
      const c = T.cars.find(x => x.kind === 'traffic' && !x.bus && !x.dormant && !x.body && !x.man);
      c.path = hel; c.dir = 1; c.s = 0.5; T.reset(c); c.lane = 0; c.off = N.laneOffset(hel, 1, 0); c.speed = 3; T.place(c); T.plan(c);
      let lv = G.levelAt(c.pos.y + 0.3); for (let t = 0; t < 60 && !c.lost; t += 0.1) { T.simulate(0.1, c.pos.clone(), 0.1); lv = Math.max(lv, G.levelAt(c.pos.y + 0.3)); }
      return { g: G.name, lv, levels: G.levels };
    });
  });
  check('Parkhaus: Auto fährt die Rampe hoch (Ebene ≥ 1)', ramp.length >= 2 && ramp.every(r => r.lv >= 1), ramp.map(r => `${r.g}: Ebene ${r.lv} von ${r.levels}`).join(', '));
  // Fahrphysik: Beschleunigen, Bremsen, Handbremse, Aufprall, Überschlag (feste Schritte, unabhängig von der Bildrate)
  const ph = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, N = L.net, smp = () => ({ x: 0, y: 0, z: 0, dx: 0, dz: 0 }), dt = 1 / 60;
    const road = N.paths.filter(p => p.drive && !p.foot && !p.nd && !p.garage && p.len > 160).find(p => { const a = N.sample(p, 5, 1, 0, smp()), b = N.sample(p, 150, 1, 0, smp()); return Math.abs(Math.atan2(a.dx, a.dz) - Math.atan2(b.dx, b.dz)) < 0.05 && Math.abs(a.y - b.y) < 3; });
    if (!road) return { fehler: 'keine gerade Straße' };
    const wide = N.paths.filter(p => p.drive && !p.foot && !p.nd && !p.garage && p.len > 120 && p.hw >= 6.5).find(p => { const a = N.sample(p, 5, 1, 0, smp()), b = N.sample(p, 100, 1, 0, smp()); return Math.abs(Math.atan2(a.dx, a.dz) - Math.atan2(b.dx, b.dz)) < 0.05 && Math.abs(a.y - b.y) < 2; }) ?? road;
    const put = (m, p = road, off = N.laneOffset(p, 1, 0)) => { const c = T.make(m); c.kind = 'player'; c.path = p; c.dir = 1; c.s = 8; c.off = off; c.speed = 0; T.place(c); T.ensureBody(c); return c; };
    const r = {};
    for (const m of ['kleinwagen', 'gross-suv', 'truck']) {
      const c = put(m), p0 = c.pos.clone(); let t = 0;
      for (; t < 4; t += dt) T.driveFree(c, { throttle: 1, steer: 0 }, dt, 60);
      const v4 = c.speed, p1 = c.pos.clone(); let tb = 0; for (; tb < 10 && c.speed > 0.3; tb += dt) T.driveFree(c, { throttle: -1, steer: 0 }, dt, 60);
      const bd = c.pos.subtract(p1).length();
      c.root.dispose();
      // Handbremse: neu am linken Rand einer breiten Straße, auf 36 km/h, dann voll rechts einlenken (ebene Fahrbahn, kein Bordstein)
      const h = put(m, wide, -(wide.hw - 1.6)); for (t = 0; t < 8 && h.speed < 10; t += dt) T.driveFree(h, { throttle: 1, steer: 0 }, dt, 60);
      const c2 = h;
      let slip = 0, up = 1; for (t = 0; t < 0.9; t += dt) { T.driveFree(c2, { throttle: 0.3, steer: 1, handbrake: true }, dt, 60); const v = c2.body.v, f = c2.fwd, sp = Math.hypot(v.x, v.z); if (sp > 2) slip = Math.max(slip, Math.acos(Math.min(1, Math.abs(v.x * f.x + v.z * f.z) / sp))); up = Math.min(up, c2.body.upright); }
      r[m] = { v4, dec: v4 * v4 / (2 * Math.max(bd, 0.1)), slip, up, d0: p1.subtract(p0).length() }; c2.root.dispose();
    }
    const c = put('kompakt'), o = T.cars.find(x => x.kind === 'traffic' && !x.bus && !x.dormant && !x.body);
    o.path = road; o.dir = 1; o.s = 40; T.reset(o); o.off = c.off; o.speed = 0; o.stalled = 30; T.place(o); T.plan(o);
    const o0 = o.pos.clone(); for (let t = 0; t < 8 && !o.body; t += dt) T.driveFree(c, { throttle: 1, steer: 0 }, dt, 60);
    for (let t = 0; t < 2; t += dt) { T.driveFree(c, { throttle: 0, steer: 0 }, dt, 60); if (o.body) T.restBody(o, dt); }
    r.crash = { hit: !!o.body, moved: o.pos.subtract(o0).length() }; c.root.dispose();
    T.impulse(o, new o.pos.constructor(o.mass * 7, o.mass * 7, 0), o.pos.add(new o.pos.constructor(0, 0.9, 0)));
    let minUp = 1; for (let t = 0; t < 5; t += dt) { T.restBody(o, dt); minUp = Math.min(minUp, o.body?.upright ?? 1); }
    r.roll = minUp; o.lost = true;
    return r;
  });
  if (ph.fehler) check('Fahrphysik: Teststrecke', false, ph.fehler);
  else {
    const k = ph.kleinwagen, s = ph['gross-suv'], l = ph.truck, f1 = x => x.toFixed(1);
    check('Fahrphysik: beschleunigt (Kleinwagen 4 s Vollgas)', k.v4 > 8 && k.v4 < 25, `${f1(k.v4 * 3.6)} km/h`);
    check('Fahrphysik: Gewicht spürbar (Lkw langsamer als Kleinwagen)', l.v4 < k.v4 * 0.85, `Lkw ${f1(l.v4 * 3.6)} km/h, Kleinwagen ${f1(k.v4 * 3.6)} km/h`);
    check('Fahrphysik: Bremsen 5–11 m/s²', [k, s, l].every(x => x.dec > 5 && x.dec < 11), [k, s, l].map(x => f1(x.dec)).join(' / ') + ' m/s²');
    check('Fahrphysik: Handbremse bringt das Heck', k.slip > 0.3, `Schwimmwinkel bis ${f1(k.slip * 57.3)}°`);
    check('Fahrphysik: kein Überschlag beim Handbremsen-Wenden', [k, s, l].every(x => x.up > 0.5), [k, s, l].map(x => x.up.toFixed(2)).join(' / '));
    check('Fahrphysik: Aufprall schiebt das andere Auto', ph.crash.hit && ph.crash.moved > 1, `${f1(ph.crash.moved)} m verschoben`);
    check('Fahrphysik: Überschlag nach starkem Stoß möglich', ph.roll < 0.3, `Aufrichtung min. ${ph.roll.toFixed(2)}`);
  }
  // Parkhaus begehbar: Blëtz läuft durch einen Fußgänger-Zugang auf Ebene 0 hinein
  const gi = await V.page.evaluate(() => {
    const L = window.__letz, G = L.garages[0], r = G.ring, gp = G.gaps.filter(q => (q[3] === 0 || q[3] === -1) && q[2] < 1.5)[0]; if (!gp) return { fehler: 'kein Zugang' };
    let bi = 0, bd = 1e9; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], dx = r[j] - ax, dz = r[j + 1] - az, L2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((gp[0] - ax) * dx + (gp[1] - az) * dz) / L2)), d = Math.hypot(ax + dx * t - gp[0], az + dz * t - gp[1]); if (d < bd) { bd = d; bi = i; } }
    const j = (bi + 2) % r.length, ex = r[j] - r[bi], ez = r[j + 1] - r[bi + 1], el = Math.hypot(ex, ez); let nx = -ez / el, nz = ex / el;
    if (G.inside(gp[0] + nx * 3, gp[1] + nz * 3)) { nx = -nx; nz = -nz; } // n zeigt nach außen
    const P = L.player, V3 = P.position.constructor; P.ctrl.setPosition(new V3(gp[0] + nx * 5, G.base + 1.5, gp[1] + nz * 5)); P.camYaw = Math.atan2(-nx, -nz) + Math.PI; P.camPitch = 0.2;
    return { gp, nx, nz };
  });
  if (gi.fehler) check('Parkhaus: begehbar', false, gi.fehler);
  else {
    // laufen, bis drinnen (höchstens 6 × 70 Bilder): langsame Rechner machen große Zeitschritte
    const insideNow = () => V.page.evaluate(() => { const L = window.__letz, G = L.garages[0], p = L.player.position; return { inside: G.inside(p.x, p.z), lv: G.levelAt(p.y - 0.5) }; });
    await frames(15); await V.page.keyboard.down('KeyW');
    for (let k = 0; k < 6; k++) { await frames(70); const q = await insideNow(); if (q.inside && q.lv === 0) { await frames(20); break; } }
    await V.page.keyboard.up('KeyW'); await frames(5);
    const ins = await insideNow();
    check('Parkhaus: Blëtz läuft hinein (Ebene 0)', ins.inside && ins.lv === 0, `${ins.inside ? 'drinnen' : 'draußen'}, Ebene ${ins.lv}`);
    await shot(V.page, 'verkehr_parkhaus_innen.png');
  }
  // Bildschirmfotos: Parkhaus von außen, Kreuzung mit Verkehr
  await V.page.evaluate(() => { const L = window.__letz, G = L.garages[0], P = L.player, V3 = P.position.constructor, t = G.towers[0];
    const x = t.cx + 55, z = t.cz + 35; P.ctrl.setPosition(new V3(x, G.base + 2, z)); P.camYaw = Math.atan2(t.cx - x, t.cz - z) + Math.PI; P.camPitch = 0.1; });
  await frames(40); await shot(V.page, 'verkehr_parkhaus_aussen.png');
  if (!red.fehler) { await V.page.evaluate(at => { const P = window.__letz.player, V3 = P.position.constructor; P.ctrl.setPosition(new V3(at[0] + 20, at[1] + 2, at[2] + 20)); P.camYaw = Math.atan2(-20, -20) + Math.PI; P.camPitch = 0.35; }, red.at);
    await frames(60); await shot(V.page, 'verkehr_kreuzung.png'); }
  // Polizei bei Fahndung: Streifenwagen fahren über die Straßen heran (früher: Luftlinie, blieben ~200 m entfernt an Häusern hängen).
  // Feste Schritte von 1/30 s (Bilder der Simulation, keine Wanduhr), höchstens 90 Spielsekunden.
  // höchstens n gezeichnete Bilder warten (requestAnimationFrame), früher fertig, sobald die Bedingung gilt
  const frames2 = (n, cond) => V.page.evaluate(([n, c]) => new Promise(r => { let k = 0; const end = Date.now() + 600000; const f = () => (++k >= n || (0, eval)(c) || Date.now() > end) ? r(k) : requestAnimationFrame(f); requestAnimationFrame(f); }), [n, cond]);
  await V.page.evaluate(home => { const L = window.__letz, P = L.player, V3 = P.position.constructor; P.ctrl.setPosition(new V3(home[0], home[1], home[2])); L.crime(4); }, home);
  await frames2(300, 'window.__letz.cops.ready'); // Polizei-Figur vorab geladen (Laden braucht echte Zeit)
  const cop = await V.page.evaluate(home => {
    const L = window.__letz, T = L.traffic, P = L.player, V3 = P.position.constructor; P.ctrl.setPosition(new V3(home[0], home[1], home[2]));
    const at = new V3(home[0], home[1], home[2]); T.setWanted(0, at); T.setWanted(4, at);
    const start = T.police.map(c => Math.round(Vector3Dist(c.pos, at))); let k = 0, best = 1e9;
    function Vector3Dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
    for (; k < 30 * 90; k++) {
      if (k % 15 === 0) T.setWanted(4, at);
      T.update(1 / 30, at, null, 0, null, []);
      best = Math.min(...T.police.filter(c => !c.wreck).map(c => Vector3Dist(c.pos, at)), 1e9); if (best < 30 && k > 30) break;
    }
    return { start, best, t: k / 30, searches: T.pnav.stats.searches, fails: T.pnav.stats.fails, n: T.police.length };
  }, home);
  check('Polizei: Streifenwagen fährt über Straßen bis nahe an Blëtz', cop.best <= 40, `nächster Wagen ${cop.best.toFixed(0)} m nach ${cop.t.toFixed(0)} Spiel-s (Start ${cop.start.join('/')} m, ${cop.n} Wagen, ${cop.searches} Routensuchen, ${cop.fails} erfolglos)`);
  // Polizisten steigen aus (nach Bildern warten)
  await frames2(400, 'window.__letz.cops.stats.spawned > 0');
  const exit = await V.page.evaluate(() => { const L = window.__letz, p = L.player.position; return { spawned: L.cops.stats.spawned, d: Math.min(...L.traffic.police.map(c => Math.hypot(c.pos.x - p.x, c.pos.z - p.z))) }; });
  check('Polizei: Beamte steigen beim herangefahrenen Wagen aus', exit.spawned >= 1, `${exit.spawned} ausgestiegen, Wagen ${exit.d.toFixed(0)} m entfernt`);
  await V.page.evaluate(() => { const L = window.__letz, P = L.player, c = L.traffic.police.slice().sort((a, b) => Math.hypot(a.pos.x - P.position.x, a.pos.z - P.position.z) - Math.hypot(b.pos.x - P.position.x, b.pos.z - P.position.z))[0];
    if (c) { P.camYaw = Math.atan2(c.pos.x - P.position.x, c.pos.z - P.position.z) + Math.PI; P.camPitch = 0.25; } });
  await frames(20); await shot(V.page, 'verkehr_polizei_heran.png');
  await V.page.evaluate(() => { const L = window.__letz; L.crime(-99); L.traffic.setWanted(0, L.player.position); });
  // Parken sichtbar: Auto 11 m vor einer freien Bucht → biegt ein, steht (Motor/Licht aus), fährt rückwärts wieder aus. Nach Bildern warten.
  const pk = await V.page.evaluate(home => {
    const L = window.__letz, T = L.traffic, N = L.net, PK = T.parking, P = L.player, V3 = P.position.constructor;
    const sp = PK.spots.filter(s => !s.car && !s.p.garage && s.s > 14 && s.s < s.p.len - 4).sort((a, b) => Math.hypot(a.x - home[0], a.z - home[2]) - Math.hypot(b.x - home[0], b.z - home[2]))[0];
    if (!sp) return { fehler: 'keine freie Bucht' };
    const c = T.cars.find(x => x.kind === 'traffic' && !x.bus && !x.dormant && !x.body && !x.park); if (!c) return { fehler: 'kein Auto' };
    c.path = sp.p; c.dir = 1; c.s = sp.s - 11; T.reset(c); c.lane = 0; c.off = N.laneOffset(c.path, 1, 0); c.speed = 2.5; T.place(c); T.plan(c); c.wantPark = true;
    const q = N.sample(sp.p, sp.s, 1, 0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), ex = sp.x - q.x, ez = sp.z - q.z, el = Math.hypot(ex, ez) || 1;
    const cam = new V3(q.x - ez / el * 10 - ex / el * 8, sp.y + 2, q.z + ex / el * 10 - ez / el * 8); P.ctrl.setPosition(cam); P.camYaw = Math.atan2(sp.x - cam.x, sp.z - cam.z) + Math.PI; P.camPitch = 0.3;
    window.__pk = c; PK.force = true; return { ins0: PK.stats.ins, outs0: PK.stats.outs };
  }, home);
  if (pk.fehler) check('Parken: Auto biegt in eine freie Bucht ein', false, pk.fehler);
  else {
    await frames2(400, "window.__pk.kind === 'parked'");
    const a = await V.page.evaluate(() => { const c = window.__pk, sp = c.park?.spot; return { parked: c.kind === 'parked', d: sp ? Math.hypot(c.pos.x - sp.x, c.pos.z - sp.z) : -1, lights: c.braking || !!c.blink, ins: window.__letz.traffic.parking.stats.ins }; });
    check('Parken: Auto biegt in eine freie Bucht ein (Motor/Licht aus)', a.parked && a.d >= 0 && a.d < 0.6 && !a.lights && a.ins > pk.ins0, `${a.parked ? 'steht' : 'fährt noch'}, ${a.d.toFixed(2)} m von der Buchtmitte, Leuchten ${a.lights ? 'an' : 'aus'}`);
    await shot(V.page, 'verkehr_parken.png');
    // Ausparken wartet zu Recht, solange ein fahrendes Auto näher als 14 m ist. Damit der Test nicht vom Zufallsverkehr
    // abhängt (auf langsamen Testrechnern blieb die Gasse belegt): fahrende Autos an der Bucht vorher schlafen legen.
    const frei = await V.page.evaluate(() => { const c = window.__pk, sp = c.park?.spot, T = window.__letz.traffic; if (c.park) c.park.t = 0; let n = 0;
      if (sp) for (const o of T.cars) if (o !== c && !o.dormant && !o.body && o.kind !== 'parked' && Math.hypot(o.pos.x - sp.x, o.pos.z - sp.z) < 20) { o.dormant = true; o.root.setEnabled(false); n++; }
      return n; });
    await frames2(600, "window.__pk.kind === 'traffic' && !window.__pk.park");
    const b = await V.page.evaluate(() => { const c = window.__pk, T = window.__letz.traffic; T.parking.force = false; return { back: c.kind === 'traffic' && !c.park, outs: T.parking.stats.outs, phase: c.park?.phase ?? '-' }; });
    check('Parken: geparktes Auto fährt wieder aus', b.back && b.outs > pk.outs0, (b.back ? 'wieder im Verkehr' : `steht noch (Phase ${b.phase})`) + `, ${frei} Autos an der Bucht weggenommen`);
  }
  check('Verkehr: keine Fehler', V.errors.length === 0, V.errors.slice(0, 2).join(' | '));
  await V.ctx.close();
  });
  // ===================== Ende Team VERKEHR & FAHRZEUGE =====================

  // ===== BLËTZ (Figuren): Modell geladen, Eckpunkt-/Zeichenaufruf-Budget, Skelett bewegt sich, Bildschirmfotos hinten/seitlich/vorne =====
  await section('Bletz', async () => {
  const frames = (pg, n) => pg.evaluate(n => new Promise(r => { let k = 0; const end = Date.now() + 60000; const f = () => (++k >= n || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  // Kamera um Blëtz stellen (nach der Spielkamera-Rechnung, vor dem Zeichnen); null = zurück zur Spielkamera
  const view = (pg, v) => pg.evaluate(v => { const L = window.__letz, s = L.scene;
    if (window.__bv) { s.onBeforeRenderObservable.remove(window.__bv); window.__bv = null; }
    if (!v) return;
    window.__bv = s.onBeforeRenderObservable.add(() => { const r = L.player.root, c = L.player.camera, yaw = L.player.yaw ?? 0;
      const fx = Math.sin(yaw + v.a), fz = Math.cos(yaw + v.a);
      c.position.set(r.position.x + fx * v.d, r.position.y + v.h, r.position.z + fz * v.d); c.setTarget(r.position.add(new r.position.constructor(0, v.t, 0))); });
  }, v);
  const page_mark = pg => pg.evaluate(() => { const L = window.__letz, b = L.player.bletz, body = L.scene.getMeshByName('bletz_koerper');
    let rest = 0, charged = 0;
    for (let i = 0; i < 30; i++) { b.animate(1 / 60, 0, true, {}); rest = Math.max(rest, b.markGlow()); }
    for (let i = 0; i < 30; i++) { b.animate(1 / 60, 0, true, { charge: 1 }); charged = Math.max(charged, b.markGlow()); }
    b.animate(1 / 60, 0, true, {});
    return { tex: body?.material?.emissiveTexture?.name ?? null, uv: !!body?.isVerticesDataPresent('uv'), parts: b.meshes.length, rest, charged }; });
  for (const dev of ['Desktop', 'Handy']) {
    const B = dev === 'Desktop' ? await open('webgl&q=high&h=13')
      : await open('webgl', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-G781B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
    await B.page.evaluate(() => document.querySelector('.intro button')?.click());
    await frames(B.page, 5);
    const info = await B.page.evaluate(() => { const L = window.__letz, b = L.player.bletz, s = L.scene;
      const body = s.getMeshByName('bletz_koerper');
      return { verts: b.stats.vertices, buildMs: Math.round(b.stats.buildMs), meshes: b.meshes.length, names: b.meshes.map(m => m.name),
        bones: body?.skeleton?.bones.length ?? 0, infl: body?.numBoneInfluencers ?? 0, lights: s.lights.filter(l => l.name === 'birnenlicht').length, tier: L.perf.report().tier }; });
    check(`Blëtz (${dev}): Modell geladen (Haut mit Skelett, Locken, Augen)`, info.bones >= 20 && info.infl === 4 && ['bletz_koerper', 'bletz_locken', 'bletz_augen'].every(n => info.names.includes(n)),
      `${info.bones} Knochen, ${info.infl} Einflüsse je Eckpunkt, Teile ${info.names.join(', ')}, Bauzeit ${info.buildMs} ms`);
    check(`Blëtz (${dev}): Eckpunkte < 25 000, Zeichenaufrufe ≤ 8`, info.verts < 25000 && info.meshes <= 8, `${info.verts} Eckpunkte, ${info.meshes} Netze`);
    if (dev === 'Handy') check('Blëtz (Handy): kein Punktlicht', info.lights === 0, `Stufe ${info.tier}, ${info.lights} Punktlichter`);
    // Skelett bewegt sich: beim Laufen schwingen die Beine, der Körper bleibt eine zusammenhängende Haut
    const anim = await B.page.evaluate(() => { const b = window.__letz.player.bletz;
      const before = b.pose(); for (let i = 0; i < 20; i++) b.animate(1 / 60, 6, true, {});
      const after = b.pose(); return { swing: Math.max(...after.map((a, i) => Math.abs(a - before[i]))) }; });
    check(`Blëtz (${dev}): Beine bewegen sich beim Laufen`, anim.swing > 0.1, `Schwung ${anim.swing.toFixed(2)} rad`);
    // Blitz-Zeichnung gehört zum Fell (Textur über Körper-UV, kein eigenes Netz) und pulsiert beim Laden des Donnerblitzes
    const mark = await page_mark(B.page);
    check(`Blëtz (${dev}): Blitz-Zeichnung im Fell (kein Extra-Netz), pulsiert beim Laden`,
      mark.tex && mark.uv && mark.parts <= 4 && mark.charged > mark.rest * 1.8,
      `Textur ${mark.tex}, UV ${mark.uv}, ${mark.parts} Teile, Leuchten ruhig ${mark.rest.toFixed(2)} / Laden bis ${mark.charged.toFixed(2)}`);
    check(`Blëtz (${dev}): keine Fehler`, B.errors.length === 0, B.errors.slice(0, 2).join(' | '));
    const tag = dev === 'Desktop' ? 'desktop' : 'handy';
    await frames(B.page, 3); await shot(B.page, `bletz_spiel_${tag}.png`);
    for (const [name, v] of [['hinten', { a: Math.PI, d: 2.6, h: 1.4, t: 0.75 }], ['seite', { a: Math.PI / 2, d: 2.8, h: 1.1, t: 0.7 }], ['vorne', { a: 0.25, d: 2.4, h: 1.15, t: 0.85 }]]) {
      await view(B.page, v); await frames(B.page, 3); await shot(B.page, `bletz_${name}_${tag}.png`);
    }
    await view(B.page, null); await B.ctx.close();
  }
  });

  // ===================== Team LADEBILDSCHIRM (UX) =====================
  // Collage aus gemalten Belval-Bildern: sofort aus dem HTML sichtbar, Bilder geladen, Layout Handy hoch + PC quer,
  // keine Bewegung bei prefers-reduced-motion, echter Fortschritt, verschwindet nach dem Laden.
  await section('Ladebildschirm', async () => {
  const JS = /\/assets\/index-[^/]*\.js$/; // Spiel-Skript sperren → Ladebildschirm bleibt stehen (nur HTML/CSS wird geprüft)
  const layout = () => { const r = e => { const b = document.querySelector(e)?.getBoundingClientRect(); return b && { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const imgs = [...document.querySelectorAll('#loading img')];
    return { vw: innerWidth, vh: innerHeight, title: r('.ld-logo'), tip: r('.ld-tip'), prog: r('.ld-prog'), kick: r('.ld-kick'),
      first: imgs.slice(0, 3).map(i => i.complete && i.naturalWidth > 0), all: imgs.map(i => i.complete && i.naturalWidth > 0), n: imgs.length,
      font: document.fonts.check('40px Anton'), tipsOn: document.querySelectorAll('#ldtips li.on').length, vis: getComputedStyle(document.querySelector('.lc.k1')).opacity,
      anim: getComputedStyle(document.querySelector('.lc.k1 img')).animationName };
  };
  const inside = (b, v) => b && b.l >= -1 && b.t >= -1 && b.r <= v.vw + 1 && b.b <= v.vh + 1;
  const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  for (const [dev, opts] of [['Handy', { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true }], ['Desktop', { viewport: { width: 1280, height: 720 } }],
    ['Handy quer', { viewport: { width: 915, height: 412 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route(JS, r => r.abort());
    await page.goto(BASE);
    await page.waitForFunction(() => [...document.querySelectorAll('#loading img')].every(i => i.complete) && document.fonts.status === 'loaded', null, { timeout: 60000, polling: 250 }).catch(() => {});
    const v = await page.evaluate(layout);
    check(`Ladebildschirm (${dev}): erste Collage sofort sichtbar, Bilder geladen`, v.vis === '1' && v.first.every(Boolean) && v.all.every(Boolean), `${v.all.filter(Boolean).length}/${v.n} Bilder, Deckkraft ${v.vis}`);
    check(`Ladebildschirm (${dev}): Titel, Tipp und Ladebalken im Bild, ohne Überlappung`, [v.title, v.tip, v.prog, v.kick].every(b => inside(b, v)) && !overlap(v.title, v.tip) && !overlap(v.tip, v.prog) && !overlap(v.title, v.prog),
      `Titel ${Math.round(v.title?.w)}×${Math.round(v.title?.h)} bei ${Math.round(v.title?.l)},${Math.round(v.title?.t)}; Tipp bis ${Math.round(v.tip?.b)}; Balken ${Math.round(v.prog?.t)}–${Math.round(v.prog?.b)} (Fenster ${v.vw}×${v.vh})`);
    check(`Ladebildschirm (${dev}): Titelschrift geladen, genau ein Tipp sichtbar, Zoom läuft`, v.font && v.tipsOn === 1 && v.anim === 'kb', `Schrift ${v.font}, Tipps ${v.tipsOn}, Animation ${v.anim}`);
    await shot(page, `ladebildschirm_${dev === 'Handy' ? 'handy' : dev === 'Desktop' ? 'desktop' : 'handy_quer'}.png`);
    if (dev === 'Desktop') { // zweite Collage (nach 8 s) – zeigt den Wechsel
      await page.waitForTimeout(9000); await shot(page, 'ladebildschirm_desktop_2.png');
    }
    check(`Ladebildschirm (${dev}): keine Fehler`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }
  // Barrierefreiheit: weniger Bewegung → kein Zoomen
  { const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' }), page = await ctx.newPage();
    await page.route(JS, r => r.abort()); await page.goto(BASE);
    const a = await page.evaluate(() => ({ img: getComputedStyle(document.querySelector('.lc.k1 img')).animationName, grain: getComputedStyle(document.querySelector('.ld-grain')).animationName }));
    check('Ladebildschirm: prefers-reduced-motion → kein Zoomen, kein Kornflimmern', a.img === 'none' && a.grain === 'none', `Bild ${a.img}, Korn ${a.grain}`);
    await ctx.close(); }
  // echtes Laden: Prozentanzeige folgt dem Fortschritt, Bildschirm verschwindet danach
  { const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } }), page = await ctx.newPage();
    await page.addInitScript(() => { window.__ldMax = 0; document.addEventListener('DOMContentLoaded', () => { const p = document.getElementById('ldpct');
      new MutationObserver(() => { window.__ldMax = Math.max(window.__ldMax, parseInt(p.textContent) || 0); }).observe(p, { childList: true, characterData: true, subtree: true }); }); });
    await page.goto(BASE + '?webgl&q=low');
    await page.waitForFunction(() => window.__letz, null, { timeout: 240000, polling: 1000 });
    const gone = await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 30000, polling: 250 }).then(() => true).catch(() => false);
    const max = await page.evaluate(() => window.__ldMax);
    check('Ladebildschirm: Fortschritt bis 100 %, danach entfernt', gone && max === 100, `höchster Wert ${max} %, entfernt ${gone}`);
    await ctx.close(); }
  });
  // ===================== Ende Team LADEBILDSCHIRM =====================
} finally {
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(OUT, 'bericht.json'), JSON.stringify({ datum: new Date().toISOString(), hinweise: notes, bestanden: results.length - failed.length, fehlgeschlagen: failed.length, ergebnisse: results }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} bestanden${failed.length ? ' – FEHLER: ' + failed.map(f => f.name).join(', ') : ''}`);
  process.exit(failed.length ? 1 : 0);
}

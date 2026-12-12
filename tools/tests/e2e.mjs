// Automatischer Gesamttest für Lëtz Adventures (Playwright, läuft ohne Grafikkarte mit SwiftShader).
// Startet einen eigenen kleinen Webserver für dist/, lädt das Spiel in mehreren Lagen und prüft:
//   Laden ohne Fehler · Welt vollständig · Thin-Instance-Viertel richtig verteilt · Eckpunkt-Budget Handy ·
//   Steuerung bewegt Blëtz · Verkehr fährt · Ampeln schalten · Nachtlicht · Bildschirmfotos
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
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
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
async function section(name, fn) { try { await fn(); } catch (e) { check(`${name}: ohne Abbruch`, false, e.message.split('\n')[0]); } }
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
  const need = { gelaende: 1, strassen: 1, gehwege: 1, plaetze: 1, cafe: 6, tueren: 2, ueberwege: 1, waende: 5, fenster: 1, hochofenRost: 2, cowper: 2, bahnhof: 1, ampeln: 3, rahmen: 10000, baeume: 300, laternen: 300, menschen: 10, autos: 5, autoLack: 5, autoRaeder: 5 };
  for (const [k, min] of Object.entries(need)) check(`Welt: ${k}`, world[k] >= min, `${world[k]} (mind. ${min})`);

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

  // Verkehr fährt
  const carMove = await A.page.evaluate(async () => {
    const cs = window.__letz.traffic.cars.filter(c => c.kind === 'traffic').slice(0, 10), a = cs.map(c => c.pos.clone());
    await new Promise(r => setTimeout(r, 4000)); return Math.max(...cs.map((c, i) => c.pos.subtract(a[i]).length()));
  });
  check('Verkehr: Autos fahren', carMove > 0.2, `weitestes Auto ${carMove.toFixed(2)} m in 4 s`);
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
  await C.page.waitForTimeout(800); await C.page.keyboard.press('KeyE'); await C.page.waitForTimeout(800);
  const menu = await C.page.evaluate(() => { const t = document.querySelector('.talk.on'); const n = t ? t.querySelectorAll('.ch button').length : 0; t?.querySelector('.ch button')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return { open: !!t && /Speisekaart/.test(t.textContent), n }; });
  await C.page.waitForTimeout(500);
  const ordered = await C.page.evaluate(() => [...document.querySelectorAll('.toast')].some(t => /Appetit/.test(t.textContent)));
  check('Café: Speisekarte mit E, Bestellung', menu.open && menu.n >= 6 && ordered, `Karte ${menu.open ? 'offen' : 'zu'}, ${menu.n} Knöpfe, Bestellung ${ordered ? 'bestätigt' : 'fehlt'}`);
  check('Steuerung: keine Fehler', C.errors.length === 0, C.errors.slice(0, 2).join(' | '));
  await C.ctx.close();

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
  // ===================== Team VERKEHR & FAHRZEUGE (Verkehrsregeln, Busse, Parkhäuser, Fahrphysik) =====================
  // Alles ohne Wanduhr: Verkehr über traffic.simulate (feste Schritte, ohne Bild), Physik über feste 1/60-s-Schritte,
  // Laufen und Bildschirmfotos über eine feste Zahl gezeichneter Bilder.
  await section('Verkehr', async () => {
  const V = await open('webgl&q=high&h=13');
  await V.page.evaluate(() => document.querySelector('.intro button')?.click());
  const frames = n => V.page.evaluate(n => new Promise(r => { let k = 0; const end = Date.now() + 120000; const f = () => (++k >= n || Date.now() > end) ? r() : requestAnimationFrame(f); requestAnimationFrame(f); }), n);
  await frames(10);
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
    let bad = 0, n = 0; for (const c of T.cars) { if (c.kind !== 'traffic' || c.dormant || c.man || c.body || c.path.oneway || c.lcT > 0 || c.path.nd) continue;
      const q = N.sample(c.path, c.s, c.dir, 0, { x: 0, y: 0, z: 0, dx: 0, dz: 0 }), side = (c.pos.x - q.x) * (-q.dz) + (c.pos.z - q.z) * q.dx; n++; if (side < 0.3) bad++; }
    return { sim, bad, n };
  });
  check('Verkehr: rechte Fahrbahnseite', run.n >= 5 && run.bad === 0 && run.sim.laneErr === 0, `${run.bad} von ${run.n} Autos links der Mitte, im Lauf ${(run.sim.laneErr * 100).toFixed(1)} %`);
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
  // Parkhäuser: KI-Auto fährt die Rampe hinauf auf Ebene ≥ 1
  const ramp = await V.page.evaluate(() => {
    const L = window.__letz, T = L.traffic, N = L.net;
    return L.garages.map(G => {
      const hel = G.paths.filter(p => p.y[p.y.length - 1] - p.y[0] > 2).sort((a, b) => a.y[0] - b.y[0])[0]; if (!hel) return { g: G.name, lv: -1 };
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
    await frames(15); await V.page.keyboard.down('KeyW'); await frames(150); await V.page.keyboard.up('KeyW'); await frames(5);
    const ins = await V.page.evaluate(() => { const L = window.__letz, G = L.garages[0], p = L.player.position; return { inside: G.inside(p.x, p.z), lv: G.levelAt(p.y - 0.5) }; });
    check('Parkhaus: Blëtz läuft hinein (Ebene 0)', ins.inside && ins.lv === 0, `${ins.inside ? 'drinnen' : 'draußen'}, Ebene ${ins.lv}`);
    await shot(V.page, 'verkehr_parkhaus_innen.png');
  }
  // Bildschirmfotos: Parkhaus von außen, Kreuzung mit Verkehr
  await V.page.evaluate(() => { const L = window.__letz, G = L.garages[0], P = L.player, V3 = P.position.constructor, t = G.towers[0];
    const x = t.cx + 55, z = t.cz + 35; P.ctrl.setPosition(new V3(x, G.base + 2, z)); P.camYaw = Math.atan2(t.cx - x, t.cz - z) + Math.PI; P.camPitch = 0.1; });
  await frames(40); await shot(V.page, 'verkehr_parkhaus_aussen.png');
  if (!red.fehler) { await V.page.evaluate(at => { const P = window.__letz.player, V3 = P.position.constructor; P.ctrl.setPosition(new V3(at[0] + 20, at[1] + 2, at[2] + 20)); P.camYaw = Math.atan2(-20, -20) + Math.PI; P.camPitch = 0.35; }, red.at);
    await frames(60); await shot(V.page, 'verkehr_kreuzung.png'); }
  check('Verkehr: keine Fehler', V.errors.length === 0, V.errors.slice(0, 2).join(' | '));
  await V.ctx.close();
  });
  // ===================== Ende Team VERKEHR & FAHRZEUGE =====================
} finally {
  await browser.close(); server.close();
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(OUT, 'bericht.json'), JSON.stringify({ datum: new Date().toISOString(), hinweise: notes, bestanden: results.length - failed.length, fehlgeschlagen: failed.length, ergebnisse: results }, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} bestanden${failed.length ? ' – FEHLER: ' + failed.map(f => f.name).join(', ') : ''}`);
  process.exit(failed.length ? 1 : 0);
}

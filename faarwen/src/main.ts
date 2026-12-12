/**
 * Faarwen – Die Farben von Qasrbourg
 * Open-World-Anime-Spiel über Farbpsychologie im Alltag. Startpunkt: baut alles auf und führt die Spielschleife.
 */
import { Camera } from '@babylonjs/core/Cameras/camera';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3, Vector4, Matrix } from '@babylonjs/core/Maths/math.vector';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { DefaultRenderingPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline';
import { Look, setTimeOfDay, makeMaterialTexture } from './render/toon';
import { PulseRing, Fireworks } from './render/fx';
import { buildWorld } from './world/build';
import { DISTRICTS, districtAt, groundAt, heightAt } from './world/layout';
import { reserve } from './world/collide';
import { Crowd } from './actors/character';
import { Npcs } from './actors/npcs';
import { Player } from './actors/player';
import { Vehicles, type Car } from './actors/vehicles';
import { Input, type Action } from './core/input';
import { Sound } from './core/sound';
import { PRESETS, Resolution, TIER_ORDER, chooseTier, detect, savedTier, saveTier, type Tier } from './core/perf';
import { Remote } from './core/remote';
import { COLORS, COLOR_ORDER, type ColorId } from './game/colors';
import { P, type PoiId } from './game/pois';
import { QUESTS, NPCS, questById, type Quest, type Step } from './game/quests';
import { ITEMS, SHOPS, addItem, has, load, resetSave, store, type Save } from './game/state';
import { Pickups, type Pickup } from './game/pickups';
import { Hud, type MapMark } from './ui/hud';

const q = new URLSearchParams(location.search);
const STREAM = q.has('stream');
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const setLoad = (p: number, t: string) => { const b = document.getElementById('loadbar'); if (b) b.style.width = p + '%'; const x = document.getElementById('loadtxt'); if (x) x.textContent = t; };

async function main() {
  const canvas = document.getElementById('c') as HTMLCanvasElement;
  const dev = detect();
  let tier: Tier = (q.get('q') as Tier) || (STREAM ? 'ultra' : null) || savedTier() || chooseTier(dev);
  if (!PRESETS[tier]) tier = 'mid';
  const pre = PRESETS[tier];
  console.log(`[Faarwen] Stufe ${tier} · ${dev.gpu} · ${dev.mobile ? 'Handy' : 'PC'}`);
  const engine = new Engine(canvas, pre.msaa > 1, { preserveDrawingBuffer: STREAM, stencil: true, powerPreference: 'high-performance', antialias: pre.msaa > 1 }, false);
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.1, 0.08, 0.25, 1); scene.skipPointerMovePicking = true; scene.skipFrustumClipping = false;
  const save = load();
  if (q.has('bunt')) { save.restored = [...COLOR_ORDER]; save.unlocked = [...COLOR_ORDER]; } // Testansicht: alles bunt

  setLoad(15, 'Licht und Farben …'); await frame();
  const look = new Look(scene); look.fogDen = pre.fog; look.clouds = pre.clouds ? 1 : 0;
  look.tex = makeMaterialTexture(scene, pre.tex, pre.aniso);
  const satCur: Record<string, number> = {};
  const satTarget = (id: string) => id === 'weiss' ? 0.45 + 0.65 * save.restored.length / 6 : save.restored.includes(id as ColorId) ? 1.12 : 0.3;
  for (const d of DISTRICTS) satCur[d.id] = satTarget(d.id);
  look.dist = DISTRICTS.map(d => new Vector4(d.x, d.z, d.r, satCur[d.id]));
  const sky = CreateSphere('himmel', { diameter: 1600, segments: 12, sideOrientation: Mesh.BACKSIDE }, scene);
  sky.material = look.skyMat(); sky.infiniteDistance = true; sky.alwaysSelectAsActiveMesh = true; sky.isPickable = false;
  // Himmel zuletzt zeichnen: nur dort, wo keine Welt ist (spart den teuren Wolken-Shader auf verdeckten Pixeln)
  sky.renderingGroupId = 1; scene.setRenderingAutoClearDepthStencil(1, false, false, false);

  setLoad(30, 'Qasrbourg wird gebaut …'); await frame();
  for (const qq of QUESTS) for (const st of qq.steps) if (st.k === 'collect') for (const [x, z] of st.spots) reserve(x, z, 3);
  const world = buildWorld(scene, look, tier === 'low');
  world.solarRoof.setEnabled(!!save.quests['orange-b']?.done); world.festival.setEnabled(save.festival);

  setLoad(60, 'Menschen ziehen ein …'); await frame();
  const crowd = new Crowd(scene, look, 90, pre.outline);
  const npcs = new Npcs(crowd, pre.people);
  const start = save.pos ?? [P.start.x, P.start.z];
  const player = new Player(scene, look, crowd, start[0], start[1]);
  player.hasGlider = save.owned.includes('schierm'); player.c.yaw = 0; player.yaw = 0;
  const vehicles = new Vehicles(scene, look, pre.traffic);
  const outfitHex = () => save.outfit === 'weiss' ? '#f2f2f6' : COLORS[save.outfit].hex;
  const myCar = vehicles.addParked(P.playerCar.x, P.playerCar.z, Math.PI / 2, outfitHex(), true);
  for (const [x, z, yaw, col] of [[-170, -150, 0.3, '#5aa06a'], [-40, 200, 1.2, '#e0b030'], [190, 140, 2.1, '#3a6ad0'], [-190, 110, 0.7, '#e8e8ee'], [30, -120, 1.6, '#c03040']] as [number, number, number, string][]) vehicles.addParked(x, z, yaw, col);
  player.setOutfit(outfitHex());

  setLoad(80, 'Farbtropfen werden verteilt …'); await frame();
  const picked = new Set(save.picked), revealed = new Set(save.revealed);
  const pickups = new Pickups(scene, look, picked);
  const ring = new PulseRing(scene);
  const sound = new Sound();
  const fireworks = new Fireworks(scene, look, () => sound.firework());
  const input = new Input(canvas);
  const hud = new Hud(input.touch);
  // Rückmeldung: kurzes Vibrieren (nur Handy), Kamera-Wackeln, Bildwinkel-Stoß
  const buzz = (ms: number) => { if (input.touch) try { navigator.vibrate?.(ms); } catch { /* nicht unterstützt */ } };
  let shake = 0, fovKick = 0, baseFov = 0.95;
  scene.activeCamera = player.cam;
  player.cam.maxZ = 2200;

  // Nachbearbeitung: Leuchten (Bloom), Kantenglättung, Farbe
  let pipeline: DefaultRenderingPipeline | null = null;
  if (pre.bloom) {
    pipeline = new DefaultRenderingPipeline('pp', tier === 'high' || tier === 'ultra', scene, [player.cam]);
    pipeline.bloomEnabled = true; pipeline.bloomThreshold = 0.97; pipeline.bloomWeight = 0.32; pipeline.bloomKernel = tier === 'mid' ? 32 : 64; pipeline.bloomScale = 0.5;
    pipeline.fxaaEnabled = pre.fxaa; pipeline.imageProcessingEnabled = false;   // Farbabstimmung macht der Toon-Shader selbst
    pipeline.samples = pre.msaa;
  }
  const res = new Resolution(pre, pre.target, s => engine.setHardwareScalingLevel(1 / s));
  // Hochformat: waagrechtes Sichtfeld festhalten, sonst sieht man am Handy nur einen schmalen Streifen
  const fitFov = () => { const portrait = innerHeight > innerWidth * 1.05; player.cam.fovMode = portrait ? Camera.FOVMODE_HORIZONTAL_FIXED : Camera.FOVMODE_VERTICAL_FIXED; baseFov = portrait ? 1.15 : 0.95; player.cam.fov = baseFov; };
  fitFov();
  addEventListener('resize', () => { engine.resize(); res.fit(); fitFov(); });

  // ---------------- Spiellogik ----------------
  let lastPulse = { color: '' as string, x: 0, z: 0, t: -99 };
  let job: { to: PoiId; reward: number; deadline: number } | null = null;
  let festivalT = 0, busy = false, clock = 0;

  const qs = (id: string) => save.quests[id];
  const stepOf = (qq: Quest): Step | null => { const st = qs(qq.id); return st && !st.done ? qq.steps[st.step] : null; };
  const available = (qq: Quest) => !qs(qq.id) && (qq.needs ?? []).every(n => qs(n)?.done);
  const npcPos = (id: string) => { const n = npcs.get(id); return n ? { x: n.c.x, z: n.c.z } : null; };
  const dist2 = (a: { x: number; z: number }) => Math.hypot(a.x - player.c.x, a.z - player.c.z);

  function onStepEnter(qq: Quest) {
    const st = qs(qq.id), s = stepOf(qq); if (!s) return;
    if (s.k === 'collect') { pickups.spawnQuest(qq.id, s.tag, s.spots, s.hidden, picked, revealed); st.t = st.t ?? 0; }
    if (s.k === 'goto' && s.time) st.t = clock + s.time; else if (s.k !== 'collect') st.t = 0;
    checkInstant(qq);
  }
  // Nach dem Laden: Sammel-Teile wieder auslegen, Zeitlimits neu starten.
  function resumeQuests() {
    for (const qq of QUESTS) {
      const st = qs(qq.id), s = stepOf(qq); if (!s) continue;
      if (s.k === 'collect') pickups.spawnQuest(qq.id, s.tag, s.spots, s.hidden, picked, revealed);
      if (s.k === 'goto' && s.time) st.t = clock + s.time;
    }
  }
  function checkInstant(qq: Quest) {
    const s = stepOf(qq); if (!s) return;
    if (s.k === 'buy' && has(save, s.item, s.n ?? 1)) advance(qq);
  }
  function startQuest(qq: Quest) {
    save.quests[qq.id] = { step: 0, done: false }; save.tracked = qq.id;
    hud.toast(`Neuer Auftrag: ${qq.title}`, qq.color === 'weiss' ? '#ffffff' : COLORS[qq.color].hex); sound.click();
    onStepEnter(qq);
  }
  function advance(qq: Quest) {
    const st = qs(qq.id); st.step++; st.t = 0;
    if (st.step >= qq.steps.length) return complete(qq);
    sound.click(); onStepEnter(qq); store(save);
  }
  function complete(qq: Quest) {
    const st = qs(qq.id); st.done = true; pickups.clearQuest(qq.id); buzz(60);
    save.lux += qq.reward.lux; if (qq.reward.item) addItem(save, qq.reward.item);
    const col = qq.color === 'weiss' ? '#ffffff' : COLORS[qq.color].hex;
    sound.success();
    if (qq.reward.restore) {
      const c = qq.reward.restore; if (!save.restored.includes(c)) save.restored.push(c);
      if (!save.unlocked.includes(c)) save.unlocked.push(c); save.energy[c] = 100;
      hud.drawBase(save.restored); flash(COLORS[c].hex);
    }
    // eine Karte statt gestapelter Meldungen: Titel, Abschluss, Belohnung, Lehrsatz – zum Wegtippen
    const rc = qq.reward.restore ? COLORS[qq.reward.restore] : null;
    hud.reward(rc ? `${rc.name} ist zurück!` : 'Auftrag erledigt', qq.title, qq.outro, `+${qq.reward.lux} Lux${qq.reward.item ? ' · ' + ITEMS[qq.reward.item].icon + ' ' + ITEMS[qq.reward.item].name : ''}${rc ? ' · neues Instrument in der Musik' : ''}`, qq.lesson, rc ? rc.hex : col);
    if (qq.id === 'orange-b') world.solarRoof.setEnabled(true);
    if (qq.id === 'blau-b') save.clean = 1;
    if (qq.id === 'finale') { save.festival = true; world.festival.setEnabled(true); festivalT = 60; fireworks.active = true; }
    save.tracked = QUESTS.find(x => x.main && available(x))?.id ?? null;
    store(save);
  }
  function flash(col: string) { const f = document.createElement('div'); f.className = 'flash'; f.style.background = `radial-gradient(circle, ${col}aa, transparent 70%)`; document.body.appendChild(f); setTimeout(() => f.remove(), 800); }

  async function talk(npcId: string) {
    const def = NPCS.find(n => n.id === npcId); const nm = npcs.get(npcId)!;
    if (nm.shop) return openShop(nm.shop);
    if (!def) return;
    busy = true; input.blocked = true;
    try {
      // 1) aktiver Gesprächs-Schritt mit dieser Figur?
      let qq = QUESTS.find(x => { const s = stepOf(x); return s?.k === 'talk' && s.npc === npcId; });
      // 2) sonst: neuer Auftrag von dieser Figur
      if (!qq) { const nq = QUESTS.find(x => x.giver === npcId && available(x)); if (nq) { startQuest(nq); qq = nq; } }
      const col = qq ? (qq.color === 'weiss' ? '#ffffff' : COLORS[qq.color].hex) : '#ffffff';
      const s = qq ? stepOf(qq) : null;
      if (!qq || !s || s.k !== 'talk') { nm.c.wave = 1.5; await hud.dialog(def.name, def.role, [pickOne(def.idle)], [], col); return; }
      const need = s.need;
      const pulseOk = need?.pulse && lastPulse.color === need.pulse && clock - lastPulse.t < 30 && Math.hypot(lastPulse.x - nm.c.x, lastPulse.z - nm.c.z) < 20;
      const outfitOk = need?.outfit && save.outfit === need.outfit;
      if (need && !pulseOk && !outfitOk) { await hud.dialog(def.name, def.role, [s.fail ?? '…'], [], col); return; }
      if (s.take && !has(save, s.take)) { await hud.dialog(def.name, def.role, [s.fail ?? `Hast du ${ITEMS[s.take].name} dabei?`], [], col); return; }
      if (outfitOk && !pulseOk) hud.toast(`Deine ${COLORS[need!.outfit!].name}e Kleidung wirkt: ${COLORS[need!.outfit!].gift}`, COLORS[need!.outfit!].hex);
      nm.c.wave = 1.5;
      await hud.dialog(def.name, def.role, s.say, [], col);
      if (s.take) addItem(save, s.take, -1);
      if (s.give) { addItem(save, s.give); hud.toast(`Erhalten: ${ITEMS[s.give].icon} ${ITEMS[s.give].name}`, '#ffd93b'); }
      advance(qq);
    } finally { busy = false; input.blocked = false; }
  }
  const pickOne = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

  function price(item: string, shop?: string) {
    const d = ITEMS[item]; let p = d.price;
    if (shop === 'campusCafe' && save.outfit === 'gelb') p = Math.round(p * 0.7);
    if (shop === 'baeckerei' && save.outfit === 'orange') p = Math.round(p * 0.8);
    if ((shop === 'imbiss' || shop === 'schirm') && save.outfit === 'rot') p = Math.round(p * 1.15);
    if ((shop === 'imbiss' || shop === 'schirm') && save.outfit === 'blau') p = Math.round(p * 0.9);
    return p;
  }
  function openShop(id: string) {
    input.blocked = true;
    hud.shop(id, save, it => price(it, id), it => {
      const d = ITEMS[it], p = price(it, id);
      if (save.lux < p) return `Zu wenig Lux (${p} nötig). Erledige Aufträge oder Lieferungen!`;
      save.lux -= p; sound.coin();
      if (d.kind === 'kleidung') { save.owned.push(it); wear(d.color!); store(save); return `${d.name} gekauft und angezogen!`; }
      if (it === 'schierm') { save.owned.push(it); player.hasGlider = true; store(save); return 'Faarfschierm gekauft! Springen gedrückt halten, um zu gleiten.'; }
      addItem(save, it); for (const qq of QUESTS) checkInstant(qq); store(save);
      return `${d.icon} ${d.name} gekauft.`;
    });
  }
  function wear(c: ColorId | 'weiss') {
    save.outfit = c; player.setOutfit(outfitHex()); const h = outfitHex(); const n = parseInt(h.slice(1), 16); myCar.paint = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
    if (c !== 'weiss') hud.toast(`${COLORS[c].name}: ${COLORS[c].outfit}`, COLORS[c].hex, 4500);
    store(save);
  }
  function eat(id: string) {
    if (!has(save, id)) return; addItem(save, id, -1); const e = ITEMS[id].energy ?? 10;
    for (const c of save.unlocked) save.energy[c] = Math.min(100, save.energy[c] + e);
    player.stamina = 1; hud.toast(`${ITEMS[id].icon} Lecker! +${e} Farbenergie`, '#4fd67a'); sound.pickup(); hud.setWheel(save);
  }
  function pulse() {
    const c = save.sel;
    if (!save.unlocked.includes(c)) { hud.toast(`Du hast noch keinen ${COLORS[c].name}-Tropfen gesammelt.`, COLORS[c].hex); return; }
    if (save.energy[c] < 25) { hud.toast(`Zu wenig ${COLORS[c].name}-Energie. Sammle Tropfen oder iss etwas.`, COLORS[c].hex); return; }
    save.energy[c] -= 25; hud.setWheel(save);
    const { x, z, y } = player.c; ring.fire(x, y + 0.2, z, COLORS[c].rgb); sound.pulse(220 * (1 + COLOR_ORDER.indexOf(c) * 0.12)); flash(COLORS[c].hex);
    lastPulse = { color: c, x, z, t: clock }; buzz(25); shake = Math.max(shake, 0.15); fovKick = 0.1;
    const n = pickups.reveal(c, x, z, 32, revealed); if (n) hud.toast(`${n} versteckte Dinge sichtbar geworden!`, COLORS[c].hex);
    if (c === 'rot') { player.boost = 1.45; player.boostT = 8; hud.toast('Mut-Welle: schneller für 8 Sekunden!', COLORS.rot.hex); }
    // Passanten reagieren
    for (const w of npcs.walkers) if (w.c.visible && Math.hypot(w.c.x - x, w.c.z - z) < 18) { w.c.wave = 1.2; if (Math.random() < 0.35) hud.bubble(pulseLine(c), () => [w.c.x, w.c.y + 2.2, w.c.z]); }
    for (const qq of QUESTS) {
      const s = stepOf(qq); if (s?.k !== 'pulse') continue;
      if ((s.color === c || qq.id === 'finale') && Math.hypot(P[s.at].x - x, P[s.at].z - z) < s.r) { if (s.say) hud.toast(s.say, COLORS[c].hex, 5500); advance(qq); }
    }
  }
  const pulseLine = (c: ColorId) => pickOne({ rot: ['Ich trau mich was!', 'Los geht’s!'], orange: ['Mir ist gerade so warm ums Herz.', 'Kommt, setzt euch zu uns!'], gelb: ['Ah, jetzt verstehe ich!', 'Alles ganz klar.'], gruen: ['Riecht nach Frühling!', 'Die Blumen!'], blau: ['Tief durchatmen …', 'Alles wird gut.'], lila: ['Hast du das auch gesehen?', 'Wie ein Traum …'] }[c]);

  function onPickup(p: Pickup): boolean {
    if (p.kind === 'muenze') { save.lux += 5; picked.add(p.id); save.picked.push(p.id); sound.coin(); buzz(8); return true; }
    if (p.kind === 'tropfen') {
      const c = p.color!; save.energy[c] = Math.min(100, save.energy[c] + 35);
      if (!save.unlocked.includes(c)) { save.unlocked.push(c); save.sel = c; hud.banner(COLORS[c].name, `${COLORS[c].gift} – ${COLORS[c].pulse}`, COLORS[c].hex); }
      else hud.toast(`${COLORS[c].name}-Tropfen: +35 Energie`, COLORS[c].hex);
      picked.add(p.id); save.picked.push(p.id); sound.pickup(); buzz(20); hud.setWheel(save);
      if (p.tag === 'start-tropfen') { const qq = questById('prolog'); if (stepOf(qq)?.k === 'collect') advance(qq); }
      return true;
    }
    // Auftragsgegenstand
    const qq = QUESTS.find(x => p.id.startsWith(x.id + '-')); const s = qq ? stepOf(qq) : null;
    if (!qq || s?.k !== 'collect' || s.tag !== p.tag) return false;
    if (p.tag === 'pflanzstelle') { if (!has(save, 'setzling')) { if (clock - lastHint > 3) { hud.toast('Du brauchst einen Setzling (Saatgutladen).', '#4fd67a'); lastHint = clock; } return false; } addItem(save, 'setzling', -1); hud.toast('🌱 Baum gepflanzt!', '#4fd67a'); }
    else hud.toast(`${ITEMS[p.tag]?.icon ?? '✓'} ${ITEMS[p.tag]?.name ?? p.tag} eingesammelt`, '#ffd93b');
    picked.add(p.id); save.picked.push(p.id); sound.pickup(); buzz(15);
    const st = qs(qq.id); st.t = (st.t ?? 0) + 1;
    if (st.t >= s.n) advance(qq);
    return true;
  }
  let lastHint = 0;

  function startJob() {
    if (job) { hud.toast('Du hast schon eine Lieferung.', '#3fa4ff'); return; }
    const opts: PoiId[] = ['baeckerei', 'campusCafe', 'saatgut', 'schirm', 'atelier', 'imbiss', 'solar', 'depot', 'mill', 'palace'];
    const to = pickOne(opts.filter(o => Math.hypot(P[o].x - player.c.x, P[o].z - player.c.z) > 120));
    const d = Math.hypot(P[to].x - player.c.x, P[to].z - player.c.z);
    job = { to, reward: Math.round(15 + d / 9), deadline: clock + d / 8 + 25 };
    hud.toast(`Lieferung: Paket zu ${shopName(to)} – ${job.reward} Lux. Nimm am besten das Auto!`, '#3fa4ff', 5000); sound.click();
  }
  const shopName = (id: PoiId) => SHOPS.find(s => s.id === id)?.name ?? ({ depot: 'Depot', mill: 'Mühle', palace: 'Palast' } as Record<string, string>)[id] ?? id;

  // ---------------- Eingaben ----------------
  const act = (a: Action | string) => {
    sound.unlock();
    if (photoOn) return;
    if (hud.dialogOpen) { if (a === 'interact' || a === 'jump') hud.dlgNext?.(); return; }
    if (hud.panelOpen) { if (a === 'menu' || a === 'interact' || a === 'map' || a === 'quests') { hud.closePanel(); } return; }
    if (busy) return;
    switch (a) {
      case 'interact': { const t = target(); t?.go(); break; }
      case 'pulse': pulse(); break;
      case 'jump': input.jumpHeld = true; setTimeout(() => { if (!input.keys.has('Space')) input.jumpHeld = false; }, player.hasGlider ? 1400 : 180); break;
      case 'car': {
        if (player.car) { player.exitCar(); break; }
        const c = vehicles.nearest(player.c.x, player.c.z, 4.5, true); if (c) { player.enterCar(c); hud.toast('Fahren: W/S oder Joystick · F zum Aussteigen', '#ffffff'); }
        break;
      }
      case 'photo': openPhoto(); break;
      case 'menu': openMenu('auftraege'); break;
      case 'map': openMenu('karte'); break;
      case 'quests': openMenu('auftraege'); break;
      case 'next': { const i = COLOR_ORDER.indexOf(save.sel); save.sel = COLOR_ORDER[(i + 1) % 6]; hud.setWheel(save); break; }
      default: if (/^c[1-6]$/.test(a)) { save.sel = COLOR_ORDER[+a[1] - 1]; hud.setWheel(save); }
    }
  };
  input.on(act); hud.onAction = act; hud.onSelect = c => { save.sel = c; hud.setWheel(save); sound.unlock(); };
  // Vollbild + Querformat sperren (Handy); still ignorieren, wo der Browser es nicht erlaubt
  function goFull() {
    const d = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    (d.requestFullscreen?.() ?? Promise.resolve(d.webkitRequestFullscreen?.())).then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {});
  }
  // ---------------- Fotomodus: Oberfläche aus, Filter je gesammelter Farbe, Bild speichern ----------------
  let photoOn = false;
  function openPhoto() {
    if (busy || player.car) { if (player.car) hud.toast('Für Fotos bitte aussteigen.'); return; }
    photoOn = true; input.blocked = true; sound.click();
    const base = look.grade.clone();
    const filters: { name: string; col: string; g: [number, number, number]; t: [string, number] }[] = [
      { name: 'Natürlich', col: '#ffffff', g: [base.x, base.y, base.z], t: ['#ffffff', 0] },
      { name: 'Schwarz-Weiß', col: '#9aa0a8', g: [1.18, 0, 0.9], t: ['#ffffff', 0] },
      { name: 'Erinnerung', col: '#ffd9a0', g: [0.95, 0.7, 1.1], t: ['#ffd39a', 0.35] },
      ...[...new Set(save.unlocked)].map(c => ({ name: COLORS[c].name, col: COLORS[c].hex, g: [1.08, 1.25, 0.8] as [number, number, number], t: [COLORS[c].hex, 0.22] as [string, number] })),
    ];
    hud.photo(filters, {
      filter: i => { const f = filters[i]; look.grade.set(f.g[0], f.g[1], f.g[2], 0); const n = parseInt(f.t[0].slice(1), 16); look.tint.set((n >> 16 & 255) / 160, (n >> 8 & 255) / 160, (n & 255) / 160, f.t[1]); sound.click(); },
      shoot: () => {
        sound.click(); buzz(30);
        scene.onAfterRenderObservable.addOnce(() => engine.getRenderingCanvas()!.toBlob(b => {
          if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b);
          a.download = `faarwen-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
          hud.toast('📷 Foto gespeichert', '#ffffff', 1800);
        }, 'image/png'));
      },
      close: () => { photoOn = false; input.blocked = false; look.grade.copyFrom(base); look.tint.w = 0; },
    });
  }
  function openMenu(tab: string) {
    input.blocked = true;
    hud.menu(tab, save, {
      wear, eat, track: id => { save.tracked = id; },
      setting: k => {
        if (k === 'sound') { sound.on = !sound.on; hud.toast(sound.on ? 'Ton an' : 'Ton aus'); }
        if (k === 'sens') { const v = input.sens < 0.8 ? 1 : input.sens < 1.2 ? 1.5 : 0.6; input.sens = v; localStorage.setItem('faarwen-sens', String(v)); hud.toast(`Empfindlichkeit: ${v < 0.8 ? 'niedrig' : v < 1.2 ? 'mittel' : 'hoch'}`); }
        if (k === 'inv') { input.invertY = !input.invertY; localStorage.setItem('faarwen-inv', input.invertY ? '1' : '0'); hud.toast(input.invertY ? 'Blick umgekehrt' : 'Blick normal'); }
        if (k === 'full') goFull();
        if (k === 'tier') { const order = TIER_ORDER; const n = order[(order.indexOf(tier) + 1) % order.length]; saveTier(n); hud.toast(`Grafikstufe ${n} – lädt neu …`); setTimeout(() => location.reload(), 800); }
        if (k === 'time') save.time = (save.time + 0.125) % 1;
        if (k === 'reset') { if (confirm('Spielstand wirklich löschen?')) { resetSave(); location.reload(); } }
      },
      info: `Grafikstufe: ${tier} · Grafikchip: ${dev.gpu} · Auflösung ${res.scale.toFixed(2)}× · ${Math.round(engine.getFps())} FPS`,
    });
  }

  /** Was passiert bei E? (nächste Figur, Auto, Lieferbrett, Passant) */
  function target(): { label: string; go: () => void } | null {
    if (player.car) return { label: 'Aussteigen', go: () => act('car') };
    let best: { d: number; label: string; go: () => void } | null = null;
    for (const n of npcs.named) {
      const d = dist2(n.c); if (d > 3.4 || (best && d > best.d)) continue;
      const nq = QUESTS.find(x => x.giver === n.id && available(x)), aq = QUESTS.find(x => { const s = stepOf(x); return s?.k === 'talk' && s.npc === n.id; });
      best = { d, label: n.shop ? `${n.name} (Laden)` : `${n.name}${aq || nq ? ' ❗' : ''}`, go: () => { talk(n.id); } };
    }
    if (best) return best;
    if (Math.hypot(P.jobBoard.x - player.c.x, P.jobBoard.z - player.c.z) < 3.5) return { label: 'Lieferaufträge', go: startJob };
    const c = vehicles.nearest(player.c.x, player.c.z, 4.5); if (c && (c.parked || c.mine)) return { label: c.mine ? 'In dein Auto einsteigen' : 'Einsteigen', go: () => act('car') };
    const w = npcs.nearestWalker(player.c.x, player.c.z, 2.6);
    if (w) return { label: 'Ansprechen', go: () => { w.pause = 3; w.c.wave = 1; hud.bubble(npcs.chatter(w.c, save.restored), () => [w.c.x, w.c.y + 2.2, w.c.z]); } };
    return null;
  }

  /** aktuelles Ziel für Anzeige und Karte */
  function goal(): { title: string; hint: string; x: number; z: number; col: string } | null {
    if (job) return { title: 'Lieferung', hint: `Paket zu ${shopName(job.to)} (${job.reward} Lux)`, x: P[job.to].x, z: P[job.to].z, col: '#3fa4ff' };
    const qq = save.tracked ? questById(save.tracked) : null; const s = qq ? stepOf(qq) : null;
    if (qq && s) {
      const col = qq.color === 'weiss' ? '#ffffff' : COLORS[qq.color].hex;
      let pos: { x: number; z: number } | null = null;
      if (s.k === 'talk') pos = npcPos(s.npc);
      else if (s.k === 'collect') { const n = pickups.nearest(player.c.x, player.c.z, p => p.id.startsWith(qq.id + '-')) ?? pickups.list.filter(p => p.id.startsWith(qq.id + '-')).map(p => ({ p, d: 0 }))[0]; pos = n ? n.p : { x: s.spots[0][0], z: s.spots[0][1] }; }
      else if (s.k === 'pulse' || s.k === 'goto') pos = P[s.at];
      else if (s.k === 'buy') pos = P[s.shop];
      const st = qs(qq.id), extra = s.k === 'collect' ? ` (${st.t ?? 0}/${s.n})` : s.k === 'buy' && (s.n ?? 1) > 1 ? ` (${save.inv[s.item] ?? 0}/${s.n})` : '';
      return pos ? { title: qq.title, hint: s.hint + extra, x: pos.x, z: pos.z, col } : null;
    }
    const nq = QUESTS.find(x => x.main && available(x)) ?? QUESTS.find(x => available(x));
    if (nq) { const p = npcPos(nq.giver)!; return { title: 'Neuer Auftrag', hint: `${nq.title}: ${nq.intro}`, x: p.x, z: p.z, col: nq.color === 'weiss' ? '#ffffff' : COLORS[nq.color].hex }; }
    return null;
  }

  // ---------------- Start ----------------
  setLoad(95, 'Fast fertig …'); await scene.whenReadyAsync(); setLoad(100, 'Bereit!');
  hud.setWheel(save); hud.drawBase(save.restored);
  const loadEl = document.getElementById('load')!;
  const begin = () => { loadEl.classList.add('gone'); loadEl.remove(); sound.unlock(); if (input.touch && !STREAM && !q.has('auto')) goFull(); if (!save.intro) { save.intro = true; store(save); hud.toast(input.touch ? 'Sprich mit Ama am Brunnen – tippe den rosa Knopf' : 'Sprich mit Ama am Brunnen (E)', '#ffffff', 5000); } };
  if (STREAM || q.has('auto')) begin();
  else {
    loadEl.innerHTML = `<div class="logo"><span style="color:#ff4d5e">F</span><span style="color:#ff9a3c">a</span><span style="color:#ffd93b">a</span><span style="color:#4fd67a">r</span><span style="color:#3fa4ff">w</span><span style="color:#b06bff">e</span><span style="color:#ff6bd5">n</span></div>
      <div class="sub">Die Farben von Qasrbourg</div>
      <p>Eine Stadt zwischen Luxemburger Altstadt und orientalischem Basar verliert ihre Farben. Der <b>Graue Schleier</b> kommt, wenn Menschen nur noch Krisen sehen – Teuerung, Hitze, Hochwasser, Krieg, Lügen im Netz.</p>
      <p>Du bist <b>Noor</b>. Mit dem Prisma sammelst du Farben und schenkst sie weiter. Hilf den Menschen – und die Stadt wird wieder bunt.</p>
      <button id="go">${save.quests.prolog ? 'Weiterspielen' : 'Los geht’s'}</button><div class="small">${input.touch ? 'Links: laufen · rechts wischen: umsehen' : 'WASD · Maus ziehen · E · Q · F'} · Stufe ${tier}</div>`;
    document.getElementById('go')!.addEventListener('click', begin);
  }
  const remote = STREAM ? new Remote(scene, engine, input, canvas) : null; void remote;

  // ---------------- Schleife ----------------
  const proj = Matrix.Identity(); let hudT = 0, mapT = 0, saveT = 0;
  const project = (p: [number, number, number]) => {
    const v = Vector3.Project(new Vector3(...p), proj, scene.getTransformMatrix(), player.cam.viewport.toGlobal(engine.getRenderWidth(), engine.getRenderHeight()));
    const k = 1 / engine.getHardwareScalingLevel(); return { x: v.x / k, y: v.y / k, vis: v.z > 0 && v.z < 1 };
  };
  const tmpCam = new Vector3();
  (window as unknown as Record<string, unknown>).__faarwen = { player, save, vehicles, npcs, pickups, act, talk, hud, scene, engine, tier, quests: QUESTS, myCar, P };

  // Bildraten-Obergrenze: 120-Hz-Handys rufen doppelt so oft auf – jedes zu frühe Bild wird übersprungen
  hud.onClose = () => { input.blocked = false; };
  hud.onJump = d => { sound.unlock(); input.jumpHeld = d; };
  player.onLand = v => { buzz(v > 10 ? 30 : 12); if (v > 10) shake = Math.max(shake, 0.12); };
  vehicles.onBump = v => { sound.bump(v); buzz(Math.min(80, 20 + v * 3)); shake = Math.max(shake, Math.min(0.5, v / 40)); };
  resumeQuests();
  let frameNo = 0;
  // ?diag: Messanzeige für echte Geräte (Bildrate, Bildzeit, Zeichenaufrufe, Dreiecke, Auflösung)
  if (q.has('diag')) {
    const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:50%;top:4px;transform:translateX(-50%);z-index:20;background:#000a;color:#7f7;font:12px monospace;padding:3px 8px;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.appendChild(d); let worst = 0, last = performance.now();
    scene.onAfterRenderObservable.add(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; });
    setInterval(() => {
      let tris = 0; const am = scene.getActiveMeshes(); for (let i = 0; i < am.length; i++) { const m = am.data[i]; tris += m.getTotalIndices() / 3 * Math.max(1, (m as Mesh).thinInstanceCount || 1); }
      d.textContent = `${tier} · ${engine.getFps().toFixed(0)} FPS · max ${worst.toFixed(0)} ms · ${am.length} Netze · ${(tris / 1000).toFixed(0)}k Dreiecke · ${res.scale.toFixed(2)}× · ${engine.getRenderWidth()}×${engine.getRenderHeight()}`; worst = 0;
    }, 1000);
  }
  const minFrame = pre.fps && !STREAM ? 1000 / pre.fps - 2 : 0; let lastT = performance.now();
  engine.runRenderLoop(() => {
    const now = performance.now();
    if (minFrame && now - lastT < minFrame) return;
    const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now; clock += dt;
    res.tick(dt);
    // Tageszeit (1 Spieltag = 16 Minuten)
    save.time = (save.time + dt / 960) % 1; setTimeOfDay(look, save.time); look.time = clock;
    look.clean = save.clean; look.hi = 1;
    // Farbe der Viertel nähert sich langsam dem Ziel (sichtbare Rückkehr)
    DISTRICTS.forEach((d, i) => { const t = satTarget(d.id); satCur[d.id] += Math.sign(t - satCur[d.id]) * Math.min(Math.abs(t - satCur[d.id]), dt * 0.35); look.dist[i].w = satCur[d.id]; });
    if (!busy) player.update(dt, input, vehicles, clock);
    else player.update(dt, { ...input, move: () => ({ x: 0, y: 0, sprint: false }), look: input.look, zoom: 0, jumpHeld: false } as unknown as Input, vehicles, clock);
    // Wackeln und Bildwinkel-Stoß nach der Kamera-Nachführung anwenden
    if (shake > 0) { shake = Math.max(0, shake - dt); const k = shake * 0.6; player.cam.position.x += Math.sin(clock * 71) * k; player.cam.position.y += Math.sin(clock * 53 + 1) * k; }
    if (fovKick > 0.001 || player.cam.fov !== baseFov) { fovKick *= Math.max(0, 1 - dt * 5); player.cam.fov = baseFov + fovKick + (player.car ? Math.min(0.12, Math.abs(player.car.speed) / 200) : 0); }
    tmpCam.copyFrom(player.cam.position); look.apply(tmpCam);
    const px = player.c.x, pz = player.c.z;
    // Energie lädt sich langsam auf, in bunten Vierteln schneller
    for (const c of save.unlocked) save.energy[c] = Math.min(100, save.energy[c] + dt * (save.restored.includes(c) ? 1.6 : 0.35));
    npcs.update(dt, px, pz, save.outfit, (c, t) => hud.bubble(t, () => [c.x, c.y + 2.2, c.z]), pre.people);
    crowd.update(dt, clock, px, pz, pre.view * 0.5);
    vehicles.update(dt, px, pz, pre.view * 0.7, [player.c, ...npcs.walkers.filter(w => w.c.visible).map(w => w.c)], player.car as Car | null);
    pickups.collect(px, player.c.y, pz, player.car ? 3.2 : 1.7, onPickup);
    // Ziele erreichen (goto)
    for (const qq of QUESTS) {
      const s = stepOf(qq); if (s?.k !== 'goto') continue; const st = qs(qq.id);
      if (s.time && st.t && clock > st.t) { st.t = clock + s.time; hud.toast('Zu spät! Die Zeit läuft noch einmal von vorn.', '#ff3d6b'); }
      if (Math.hypot(P[s.at].x - px, P[s.at].z - pz) < s.r) {
        if (s.car && !player.car) { if (clock - lastHint > 4) { hud.toast('Dafür brauchst du das Auto (F).', '#ffffff'); lastHint = clock; } continue; }
        if (s.take && !has(save, s.take)) continue;
        if (s.take) addItem(save, s.take, -1);
        if (s.give) { addItem(save, s.give); hud.toast(`Erhalten: ${ITEMS[s.give].icon} ${ITEMS[s.give].name}`, '#ffd93b'); }
        if (s.say) hud.toast(s.say, qq.color === 'weiss' ? '#fff' : COLORS[qq.color].hex, 5000);
        advance(qq);
      }
    }
    if (job) {
      if (clock > job.deadline) { hud.toast('Lieferung zu spät – das Paket geht zurück.', '#ff3d6b'); job = null; }
      else if (Math.hypot(P[job.to].x - px, P[job.to].z - pz) < 8) { save.lux += job.reward; save.jobs++; hud.toast(`Geliefert! +${job.reward} Lux`, '#ffd93b'); sound.coin(); job = null; store(save); }
    }
    // Markierungen über Figuren
    const marks: { x: number; y: number; z: number; col: string }[] = []; const mapMarks: MapMark[] = [];
    for (const n of npcs.named) {
      if (n.shop) { mapMarks.push({ x: n.c.x, z: n.c.z, col: '#ffffff' }); continue; }
      const aq = QUESTS.find(x => { const s = stepOf(x); return s?.k === 'talk' && s.npc === n.id; }), nq = QUESTS.find(x => x.giver === n.id && available(x));
      if (aq || nq) { const col = (aq ?? nq)!.color === 'weiss' ? '#ffffff' : COLORS[(aq ?? nq)!.color as ColorId].hex; marks.push({ x: n.c.x, y: n.c.y + 2.6, z: n.c.z, col }); mapMarks.push({ x: n.c.x, z: n.c.z, col, big: !!aq }); }
    }
    const g = goal(); if (g) { mapMarks.push({ x: g.x, z: g.z, col: g.col, big: true }); if (!marks.some(m => Math.hypot(m.x - g.x, m.z - g.z) < 2)) marks.push({ x: g.x, y: groundAt(g.x, g.z) + 3.2, z: g.z, col: g.col }); }
    pickups.update(clock, px, pz, pre.view * 0.6, marks);
    // Feine Details nur in der Nähe zeichnen (alle 8 Bilder prüfen reicht)
    if ((frameNo++ & 7) === 0) { const cp = player.cam.position, near = pre.detail; for (const m of world.detail) { const c = m.getBoundingInfo().boundingSphere.centerWorld; m.isVisible = Math.hypot(c.x - cp.x, c.z - cp.z) < near + 45; } }
    ring.update(dt);
    world.prism.rotation.y = clock * 0.6; world.prism.position.y = heightAt(P.hub.x, P.hub.z) + 9 + Math.sin(clock) * 0.3;
    for (const f of world.animate) f(clock, dt);
    if (festivalT > 0) { festivalT -= dt; if (festivalT <= 0) fireworks.active = false; }
    if (save.festival && (save.time > 0.8 || save.time < 0.18)) fireworks.active = true; else if (festivalT <= 0) fireworks.active = false;
    fireworks.update(dt, P.hub.x, heightAt(P.hub.x, P.hub.z), P.hub.z);
    // Oberfläche (nicht jedes Bild)
    hudT += dt; mapT += dt; saveT += dt;
    if (hudT > 0.2) {
      hudT = 0; const d = districtAt(px, pz), bunt = d.id === 'weiss' ? save.restored.length >= 3 : save.restored.includes(d.id as ColorId);
      hud.setTop(save, save.time, d.name, d.id === 'weiss' ? '#ffffff' : COLORS[d.id as ColorId].hex, bunt);
      const t = busy || hud.panelOpen ? null : target(); hud.setAction(t?.label ?? null);
      if (g) { const dx = g.x - px, dz = g.z - pz; const ang = Math.atan2(dx, dz) - player.yaw; hud.setTracker(g.title, g.hint, Math.hypot(dx, dz), ang - Math.PI / 2, g.col); } else hud.setTracker(null, '', null, null, '#fff');
      const gt = QUESTS.map(x => { const s = stepOf(x); return s?.k === 'goto' && s.time ? qs(x.id).t! - clock : null; }).find(x => x !== null) ?? (job ? job.deadline - clock : null);
      hud.setTimer(gt ?? null);
      sound.district = d.id; sound.colorful = bunt ? 1 : 0; sound.layers = save.restored;
      if (Math.random() < 0.1) hud.setWheel(save);
    }
    if (mapT > 0.25) { mapT = 0; hud.updateMap(px, pz, player.car ? player.car.yaw : player.c.yaw, mapMarks, player.yaw); }
    if (saveT > 6) { saveT = 0; save.pos = player.car ? null : [Math.round(px * 10) / 10, Math.round(pz * 10) / 10]; save.picked = [...picked]; save.revealed = [...revealed]; store(save); }
    hud.updateBubbles(project);
    sound.tick(); sound.engine(player.car ? player.car.speed : null);
    scene.render();
  });
}

main().catch(e => { console.error(e); const t = document.getElementById('loadtxt'); if (t) t.textContent = 'Fehler beim Start: ' + (e?.message ?? e); });

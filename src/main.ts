import { Scene, Vector3, HavokPlugin, WebRequest, PBRMaterial, type StandardMaterial, type AbstractMesh, type BaseTexture, type Mesh } from '@babylonjs/core';
import HavokPhysics from '@babylonjs/havok';
import havokWasm from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import { createEngine } from './core/engine';
import { PerfManager } from './core/perf';
import { Bench } from './core/bench';
import { Diag, diagPending, cityMeshes } from './core/diag';
import { Remote } from './core/remote';
import { BakedAO } from './world/bake';
import { buildTrees } from './world/trees';
import { NightLights } from './world/night';
import { Signals } from './world/signals';
import { planGarages, stripGarageAreas, buildGarages } from './world/parkhaus';
import { Input } from './core/input';
import { loadWorld, makeHeight } from './world/data';
import { Materials } from './world/materials';
import { buildTerrain } from './world/terrain';
import { buildRoads, buildBuildings } from './world/city';
import { buildGround } from './world/ground';
import { Lod2 } from './world/lod2';
import { schattenStellvertreter } from './world/shadowproxy';
import { FassadenDetail, fassadenDetailOptions } from './world/fassaden_detail';
import { buildCafe, CAFE_DOOR } from './world/cafe';
import { buildProps, lampSpots, seats } from './world/props';
import { Environment } from './world/environment';
import { Look } from './fx/look';
import { Network } from './world/network';
import { Player } from './player/player';
import { People, type Person } from './npc/people';
import { parkingSpots, Traffic, type Car, type ParkSpot } from './vehicles/traffic';
import { Dialogue, loadDialog, type Line } from './game/dialogue';
import { Missions } from './game/missions';
import { Zap } from './fx/zap';
import { Sound } from './fx/sound';
import { GameAudio } from './fx/audio';
import { Hud } from './ui/hud';
// Luxemburg-Details (Team LUXEMBURG): Straßenbild, Kennzeichen, Orte, Autoradio
import { buildLuxembourg, type LuxWorld } from './world/luxembourg';
import { luxAtlas } from './world/luxatlas';
import { Plates, varyParkedPlates } from './vehicles/plates';
import { Places } from './game/places';
import { Radio } from './game/radio';
import { Bubbles } from './ui/bubbles';
import { Combat } from './game/combat'; // Spielgefühl & Kampf
import { CopsOnFoot } from './npc/copsfoot';
import { ZAP, COPS } from './game/tuning';

const $ = (id: string) => document.getElementById(id)!;
const T0 = performance.now();
const setLoad = (f: number, t?: string) => { ($('ldbar') as HTMLElement).style.width = Math.round(f * 100) + '%'; if (t) { $('ldtxt').textContent = t; console.info(`[Laden] ${((performance.now() - T0) / 1000).toFixed(1)} s · ${t}`); } };
const tick = () => new Promise(r => setTimeout(r, 0));

async function main() {
  // Auf Seiten, die keine Binärdateien ausliefern (claude.ai-Messseite), legt die Seite die Dateien als Blobs bereit
  const W = window as unknown as { __bootBinaries?: Promise<void>; __BLOB_MAP?: Record<string, string> };
  if (W.__bootBinaries) { setLoad(0.01, 'Dateien auspaken…'); await W.__bootBinaries; }
  if (W.__BLOB_MAP) { const map = W.__BLOB_MAP; WebRequest.CustomRequestModifiers.push((_r, url) => map[url.replace(/^\.\//, '').split('?')[0]] ?? url); }
  const canvas = $('game') as HTMLCanvasElement;
  // Gerät erkennen und Startstufe wählen (Grafikchip, Speicher, Kerne, Handy/PC; oder auf diesem Gerät gelernt)
  const perf = new PerfManager(), P = perf.preset, quality = perf.tier;
  setLoad(0.02, 'Grafik starten…');
  const { engine, backend } = await createEngine(canvas, P.msaa > 1);
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true; // Kartendaten: x = Osten, z = Süden, y = oben
  // Das Spiel wählt nichts per Zeiger aus: keine Strahltests bei jeder Finger-/Mausbewegung (auf Handys sehr teuer)
  scene.skipPointerMovePicking = true; scene.skipPointerDownPicking = true; scene.skipPointerUpPicking = true;
  setLoad(0.06, 'Physik lueden…');
  const hk = await HavokPhysics({ locateFile: () => havokWasm });
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, hk));

  setLoad(0.1, 'Kaart vu Belval…');
  const [world, dialog] = await Promise.all([loadWorld(f => setLoad(0.1 + f * 0.25)), loadDialog()]);
  const height = makeHeight(world), mats = new Materials(scene, quality === 'low', P.look);
  // Verkehr: befahrbare Parkhäuser ersetzen die Klötze an ihren OSM-Grundrissen (world/parkhaus.ts)
  const garagePlans = planGarages(world, height); stripGarageAreas(world);
  setLoad(0.38, 'Terrain'); await tick();
  // Boden-Farbe aus dem offiziellen Luftbild (ACT, CC0); ?noortho = alte Gras-Textur
  const ortho = new URLSearchParams(location.search).has('noortho') ? null : perf.device.mobile || quality === 'low' ? 'm' as const : 'h' as const;
  const terrain = buildTerrain(world, scene, mats, ortho);
  setLoad(0.44, 'Stroossen'); await tick();
  const detail = quality === 'ultra' ? 3 : quality === 'low' ? 0 : perf.device.mobile ? 1 : 2;
  const roads = buildRoads(world, scene, mats, height, detail);
  const grd = buildGround(world, scene, mats, height, detail, !!ortho); // Parkplätze, Plätze, Wege, Gleise, Wasser, Zäune
  setLoad(0.5, 'Gebaier'); await tick();
  const signals = new Signals(scene, world, height);
  // echte 3D-Gebäude (ACT Luxemburg, LOD2 mit Fotos); prozedurale Gebäude nur noch, wo LOD2 fehlt. ?nolod2 = alte Ansicht
  // Nah-Details der Fassaden (Körnung/Relief je Fassadenart, sauberes Erdgeschoss, Glas-Glanz); ?nofdet = ohne
  const fdet = new URLSearchParams(location.search).has('nofdet') ? undefined : new FassadenDetail(scene, fassadenDetailOptions(quality, perf.device.mobile));
  const lod2 = new Lod2(scene, quality === 'ultra' ? { near: 'h', radius: 700, anisotropy: 16, detail: fdet } : quality === 'high' ? { near: 'h', radius: 450, anisotropy: 8, detail: fdet }
    : quality === 'low' ? { near: 'm', radius: 170, parallel: 1, anisotropy: 2, detail: fdet } : perf.device.mobile ? { near: 'm', radius: 260, detail: fdet } : { near: 'h', radius: 320, anisotropy: 8, detail: fdet });
  const hasLod2 = !new URLSearchParams(location.search).has('nolod2') && await lod2.load(height).catch(e => { console.warn('LOD2-Gebäude', e); return false; });
  const buildings = buildBuildings(world, scene, mats, height, detail, [CAFE_DOOR], hasLod2 ? lod2.covered : undefined);
  buildings.push(...lod2.meshes);
  const garages = buildGarages(scene, mats, garagePlans, height, { mobile: perf.device.mobile || quality === 'low' });
  // begehbares Café (Kojot Kachkéis) hinter der Türöffnung
  const cafe = buildCafe(scene, { ...CAFE_DOOR, y: height(CAFE_DOOR.x, CAFE_DOOR.z) }, detail);
  seats.push(...cafe.seats);
  // vorausberechnete Umgebungsverdeckung (tools/bake/bake_ao.py) – fehlt die Datei, läuft das Spiel ohne
  let ao: BakedAO | null = null;
  if (!new URLSearchParams(location.search).has('noao')) try {
    ao = await BakedAO.load(scene);
    ao.applyGround([terrain, ...roads.filter(m => m.name !== 'markierung'), ...grd.ground]);
    ao.applyWalls(buildings.filter(m => m.name.startsWith('waende_')), height);
  } catch (e) { console.warn('Schattenkarte', e); }
  const solidSet = new Set<AbstractMesh>([...buildings, ...grd.solid, ...cafe.meshes, ...garages.solid]);
  const solid = (m: AbstractMesh) => solidSet.has(m);
  const groundSet = new Set<AbstractMesh>([terrain, ...roads, ...grd.ground, ...garages.ground]);
  // Strahltests laufen über die Physik (core/ray.ts) – Meshes müssen dafür nicht auswählbar sein
  const ground = (m: AbstractMesh) => groundSet.has(m);

  const input = new Input(canvas, $('hud'));
  const start = new Vector3(4, height(4, 16) + 1.5, 16);
  const player = new Player(scene, start, solid);
  const env = new Environment(scene, player.camera, P);
  setLoad(0.56, 'Stroosseluuchten a Bänken'); await tick();
  const hq = quality === 'high' || quality === 'ultra';
  const props = await buildProps(world, scene, height, perf.device.mobile || quality === 'low');
  // Luxemburger Straßenbild (eine Atlas-Textur für Schilder, Haltestellen, Fahnen, Plakate und Kennzeichen)
  luxAtlas(scene, perf.device.mobile || quality === 'low');
  const lux: LuxWorld | null = await buildLuxembourg(world, scene, height, perf.device.mobile || quality === 'low').catch(e => { console.warn('Luxemburg', e); return null; });
  // Bäume: Sichtweite und Anzahl nach Gerät (nah = volle Krone, fern = vereinfacht)
  const treeOpt = quality === 'ultra' ? { near: 120, far: 900, max: 3000 } : quality === 'high' ? { near: 60, far: 450, max: 1600 }
    : quality === 'low' ? { near: 22, far: 140, max: 350 } : perf.device.mobile ? { near: 28, far: 180, max: 700 } : { near: 45, far: 300, max: 1200 };
  const trees = await buildTrees(world, scene, height, treeOpt).catch(e => { console.warn('Bäume', e); return [] as AbstractMesh[]; });
  setLoad(0.62, 'Blëtz'); await tick();
  const heroMeshes = await player.load(P.heroLight);

  const net = new Network(world, height, garagePlans.flatMap(g => g.paths)), dlg = new Dialogue(dialog), bubbles = new Bubbles($('hud'), scene, engine);
  const nPeople = P.people, nCars = P.cars, nSeated = P.seated;
  const people = new People(scene, net, dlg, bubbles, nPeople, nSeated);
  net.applySignals(signals.sites); net.applyGiveWay([...(world.osm.pts.give_way || []), ...(world.osm.pts.stop || [])]); for (const [x, z] of world.osm.pts.crossing || []) net.addMark(x, z, 'crossing');
  const traffic = new Traffic(scene, net, nCars, ground, solid);
  traffic.signals = signals; traffic.busCount = quality === 'ultra' ? 4 : quality === 'high' ? 3 : quality === 'low' ? 1 : 2;
  setLoad(0.66, 'Leit an Autoen'); await tick();
  let lp = 0, lc = 0; const lprog = () => setLoad(0.66 + (lp + lc) * 0.14);
  await Promise.all([people.load(f => { lp = f; lprog(); }), traffic.load(f => { lc = f; lprog(); })]);
  // geparkte Autos auf den echten Parkplätzen (fest, verschmolzen: wenige Zeichenaufrufe)
  const nPark = quality === 'ultra' ? 200 : quality === 'high' ? 120 : quality === 'low' ? 20 : perf.device.mobile ? 30 : 60;
  const nGarage = quality === 'ultra' ? 160 : quality === 'high' ? 90 : quality === 'low' ? 14 : perf.device.mobile ? 24 : 50;
  const garageSpots = garagePlans.flatMap(g => g.stalls.filter(s => s.taken).map(s => [s.x, s.y + 0.045, s.z, s.yaw] as [number, number, number, number])).map(s => [s, Math.hypot(s[0] - start.x, s[2] - start.z) + s[1] * 3] as const).sort((a, b) => a[1] - b[1]).slice(0, nGarage).map(s => s[0]);
  const freeLot: ParkSpot[] = [], lotSpots = parkingSpots(world, height, nPark, [start.x, start.z], freeLot);
  const parked = traffic.parkStatic([...lotSpots, ...garageSpots]);
  traffic.initParking([...freeLot, ...garagePlans.flatMap(g => g.stalls.map(s => [s.x, s.y + 0.045, s.z, s.yaw] as ParkSpot))], [...lotSpots, ...garageSpots]); // KI-Autos parken in freien Buchten
  for (const m of parked.boxes) solidSet.add(m);
  const parkedPlates = varyParkedPlates(scene, parked.meshes), plates = new Plates(scene, traffic); // Luxemburger Kennzeichen
  setLoad(0.82, 'Leit placéieren'); people.spawn(start.x, start.z); setLoad(0.84, 'Autoe placéieren'); traffic.spawn(start.x, start.z); setLoad(0.86, 'Schied');
  // weitere Figuren im Hintergrund nachladen (mehr Vielfalt, ohne den Start zu bremsen)
  const restLoaded = new Promise<void>(res => setTimeout(() => people.loadRest(() => (car ? car.pos : player.position), Math.round(nPeople * 0.5)).catch(e => console.warn('Figuren', e)).finally(() => res()), 1500));
  // Handy: Autos und Kleinzeug werfen keine Schatten in die Schattenkarte (dafür gibt es Kontaktschatten, src/fx/look.ts).
  // S20-FE-Simulator: Autos waren 380 von 616 Zeichenaufrufen der Schattenkarte, geparkte Autos allein 2,5 Mio. Eckpunkte.
  const mobCast = perf.device.mobile;
  // LOD2-Gebäude: Schatten über wenige zusammengefasste Stellvertreter statt 103 Fotoseiten je Schattenstufe (src/world/shadowproxy.ts)
  const lod2Set = new Set<unknown>(lod2.meshes);
  const lod2Cast = env.shadows && lod2.meshes.length ? schattenStellvertreter(lod2.meshes, scene) : [];
  env.addCasters([...buildings.filter(b => !lod2Set.has(b)), ...lod2Cast, ...garages.meshes.filter(m => /beton|stahl/.test(m.name)), ...heroMeshes,
    ...(mobCast ? [] : [...parked.meshes, ...(hq ? props : props.filter(p => !/^(shrub|street_lamp)/.test(p.name))), ...traffic.cars.flatMap(c => c.meshes)])]);
  if (hq) { env.addCasters(people.casters()); env.addCasters(trees); }
  for (const m of [terrain, ...roads, ...buildings, ...grd.ground, ...grd.solid, ...cafe.meshes]) m.receiveShadows = true;
  // Feste Welt: Begrenzungen nicht jedes Bild neu berechnen
  for (const m of [terrain, ...roads, ...buildings, ...grd.ground, ...grd.solid, ...cafe.meshes, ...props, ...trees, ...garages.meshes]) { m.freezeWorldMatrix(); m.doNotSyncBoundingInfo = true; }

  // Leistungs-Manager an die Stellschrauben anschließen (regelt danach laufend selbst nach)
  perf.attach({
    scale: r => engine.setHardwareScalingLevel(1 / r),
    shadows: on => env.setShadows(on), ssao: on => env.setSSAO(on), bloom: on => env.setBloom(on),
    peopleView: m => { people.viewDist = m; }, animView: m => { people.animDist = m; }, maxPeople: n => { people.maxActive = n; },
    trafficView: m => { traffic.viewDist = m; },
    farClip: m => { player.camera.maxZ = m; env.setFar(m); },
  });
  people.viewDist = P.peopleView; people.animDist = P.animView; traffic.viewDist = P.trafficView; player.camera.maxZ = P.farClip;
  const look = new Look(scene, env, P, { player, traffic, people, parked: parked.boxes, world, lamps: lampSpots }); // Optik: Wind, Kontaktschatten, Hochöfen-Licht, Blëtz-Fell

  const hud = new Hud($('hud'), backend, quality, net, perf), zap = new Zap(scene, { tier: quality, lights: P.heroLight }), sound = new Sound(), missions = new Missions(scene);
  // Ton: echte Aufnahmen, Mischpult, 3D (src/fx/audio) – Freischaltung bei erster Berührung/Taste
  const sfx = new GameAudio(scene, { rail: world.rail, areas: world.osm.areas, cafe: { inside: cafe.inside, door: { x: CAFE_DOOR.x, y: height(CAFE_DOOR.x, CAFE_DOOR.z), z: CAFE_DOOR.z } }, height }, perf.device.mobile || quality === 'low');
  // Gewitter: Donner kommt mit Verzögerung nach dem Blitz (Schall ist langsamer als Licht)
  env.onThunder.add(e => setTimeout(() => sfx.audio.play(e.strength > 0.8 ? 'donner_nah' : 'donner_fern', null, { vol: Math.min(1, 0.35 + e.strength) }), e.delay * 1000));
  // Punktlichter (Blitz, Blaulicht) kosten jedes Pixel, auch ausgeschaltet – auf schwächeren Geräten ganz weglassen
  if (!P.heroLight) for (const n of ['blitzlicht', 'blaulicht']) scene.getLightByName(n)?.dispose();
  const say = (l: Line, big = false) => hud.toast(l, big);
  missions.onDone = (t, r) => { sfx.audio.play('erfolg'); say([`✔ ${t[0]}`, r[0] + ' · ' + r[1]], true); };
  missions.onInfo = l => say(l, true);

  // ---------------- Spielzustand ----------------
  let car: Car | null = null, wanted = 0, unseen = 0, bustT = 0, talkWith: Person | null = null, talkCool = 0, wantClock = 0;
  const heat = () => Math.min(5, Math.floor(wanted));
  // Ortsschild beim Betreten, Ortssätze in Gesprächen; Autoradio im Auto
  const places = new Places(scene, $('hud'), () => (car ? car.pos : player.position)); places.onChange = q => { dlg.place = q?.key ?? null; };
  const radio = new Radio(scene, $('hud'), () => ({ inCar: !!car, hour: env.hour, heat: heat(), place: places.current?.key ?? null }));
  const crime = (n: number, why?: Line) => { const before = heat(); wanted = Math.min(5.99, wanted + n); unseen = 0; if (heat() > before && why) say(why); };

  people.onKnock = (p) => { sfx.people.knock(p.pos, people.list.filter(q => q.state === 'flee' && Vector3.DistanceSquared(q.pos, p.pos) < 400).length); };
  // Spielgefühl & Kampf: Donnerblitz, Lebensenergie, Polizei zu Fuß (game/combat.ts, npc/copsfoot.ts)
  const cops = new CopsOnFoot(scene, people, traffic, height, zap);
  const combat = new Combat(player, people, traffic, cops, zap, sound, height, solid, {
    crime: (n, why) => crime(n, why), say: (l, big) => say(l, big), car: () => car, zapped: () => { missions.stats.zaps++; },
    ko: () => { if (car) exitCar(); wanted = 0; unseen = 0; bustT = 0; player.revive(start.clone()); combat.revive(); hud.ko(false);
      say(['Erwächt um Startpunkt – d\'Police huet dech lassgelooss.', 'Am Startpunkt aufgewacht – die Fahndung ist vorbei.'], true); },
  });
  zap.onFlash = (a, c) => hud.flash(a, c); combat.onHurt = a => hud.hurt(a);
  cops.onTaser = from => combat.tased(from); cops.onNet = () => { player.netted = COPS.netTime; };
  traffic.onCrash = (v) => { if (car && v > 6) { sfx.vehicles.crash(v, car.pos); missions.stats.crashes++; } };
  traffic.onHitPerson = (pos, v) => {
    const p = people.list.find(q => q.pos === pos); if (!p || p.state === 'down') return;
    people.knock(p, car ? car.pos : pos); sfx.vehicles.crash(Math.min(v, 9), pos); crime(1, ['Dat huet een gesinn! D\'Police gëtt geruff.', 'Das hat jemand gesehen! Polizei wird gerufen.']);
  };

  const closeTalk = () => { hud.closeTalk(); if (talkWith?.state === 'talk') talkWith.state = talkWith.seat ? 'sit' : 'walk'; talkWith = null; talkCool = 0.8; };
  const openTalk = (p: Person) => {
    talkWith = p; p.state = 'talk'; p.mood = 0; p.bark = 30;
    if (!p.met) missions.stats.talks++;
    let l = p.shocked ? dlg.afterShock(p.who) : p.met ? dlg.again(p.who) : dlg.intro(p.who); p.met++;
    const pers = dlg.d.pers[p.who.pers], head = `${p.who.name} · ${pers.lb} (${pers.de})`;
    const choices = (['news', 'lore', 'tip', 'you', 'bye'] as const).map(k => [k, dlg.d.choices[k]] as [string, Line]);
    const show = () => hud.openTalk(head, l, choices, k => {
      if (talkWith !== p) return;
      if (k === 'bye') { bubbles.say(p, dlg.line('bye', p.who, env.hour), () => p.head(), 3); closeTalk(); return; }
      p.mood = k === 'you' || k === 'news' ? 1 : 0; l = dlg.answer(k as 'news', p.who);
      if (p.met > 3 && Math.random() < 0.3) l = dlg.friend(p.who);
      show();
    });
    show();
  };
  // Speisekarte im Café: bestellen füllt Blëtz' Energie wieder auf
  const openMenu = (page = 0) => {
    const per = 6, items = cafe.menu.slice(page * per, page * per + per), last = (page + 1) * per >= cafe.menu.length;
    const choices: Array<[string, Line]> = items.map((m, i) => [String(page * per + i), [`${m[0]} · ${m[2]}`, m[1]]]);
    choices.push(last ? ['p0', ['Zréck', 'Zurück']] : [`p${page + 1}`, ['Méi …', 'Mehr …']]);
    hud.openTalk('Kojot Kachkéis · Menüskaart', ['Moien! Wat däerf et sinn?', 'Hallo! Was darf es sein?'], choices, k => {
      if (k === 'bye') { closeTalk(); return; }
      if (k[0] === 'p') { openMenu(Number(k.slice(1))); return; }
      const m = cafe.menu[Number(k)]; closeTalk(); combat.energy = 100; sfx.audio.play('erfolg', null, { vol: 0.6 });
      say([`${m[0]} – gudden Appetit!`, `${m[1]} – guten Appetit! Blëtz ist wieder voll geladen.`], true);
    });
  };
  const enterCar = (c: Car) => {
    const wasTraffic = c.kind === 'traffic', wasPolice = c.kind === 'police';
    c.kind = 'player'; car = c; player.setDriving(true); missions.stats.steals++; sfx.vehicles.door(true, c.pos); traffic.controls.setDriving(true);
    if (wasPolice) crime(2, ['Du hues e Policeauto geklaut!', 'Du hast ein Polizeiauto geklaut!']);
    else if (wasTraffic) crime(1, ['Auto geklaut! De Chauffeur rifft d\'Police.', 'Auto geklaut! Der Fahrer ruft die Polizei.']);
    else say(['Asteigen – lass fueren!', 'Einsteigen – los geht\'s!']);
  };
  const exitCar = () => {
    if (!car) return; const c = car, f = c.fwd, right = new Vector3(-f.z, 0, f.x);
    c.kind = traffic.police.includes(c) ? 'police' : 'parked'; c.speed = 0; car = null; sfx.vehicles.door(false, c.pos); traffic.controls.setDriving(false);
    player.setDriving(false, c.pos.add(right.scale(-2.4)).add(new Vector3(0, 1.4, 0)));
  };
  // ---------------- Einführung ----------------
  const host = (window as unknown as { __BENCH_HOST?: string }).__BENCH_HOST;
  const diagMode = new URLSearchParams(location.search).has('diag') || host === 'diag' || diagPending();
  const benchMode = !diagMode && (new URLSearchParams(location.search).has('bench') || !!host);
  if (!benchMode && !diagMode && !localStorage.getItem('letz-adventures-v1')) {
    const d = document.createElement('div'); d.className = 'intro';
    d.innerHTML = `<div class="card"><h2>Blëtz zu Belval</h2>
      <p>Du bass de Blëtz – e klenge Léiw voller Elektrizitéit. Iwwer Nuecht bass du zu Belval opgedaucht, tëscht Héichiewen, Uni a Rockhal.<i>Du bist Blëtz – ein kleiner Löwe voller Elektrizität. Über Nacht bist du in Belval aufgetaucht, zwischen Hochöfen, Uni und Rockhal.</i></p>
      <p>Léier d'Leit kennen, entdeck d'Stad, huel der en Auto – mee pass op: d'Police kuckt no.<i>Lerne die Leute kennen, entdecke die Stadt, nimm dir ein Auto – aber Vorsicht: die Polizei schaut hin.</i></p>
      <p class="keys">Handy: lénks zéien = lafen · riets zéien = kucken · ZAP · E · SPRANG<br>PC: WASD · Maus · Q = Blëtz (halen = oplueden) · E = schwätzen / asteigen · Espace (2× = Duebelsprong) · Shift = lafen</p>
      <button>Lass geet et!</button></div>`;
    document.body.append(d); d.querySelector('button')!.addEventListener('click', () => { d.remove(); missions.save(); });
  }

  // erst alle Grafikprogramme (Shader) fertig übersetzen – sonst ruckelt es in den ersten Sekunden
  setLoad(0.97, 'Grafik virbereeden'); await Promise.race([scene.whenReadyAsync().catch(() => {}), new Promise(r => setTimeout(r, 8000))]); // höchstens 8 s warten – nie hängen bleiben
  setLoad(1, 'Fäerdeg');
  $('loading').classList.add('out'); setTimeout(() => $('loading').remove(), 900);
  const hParam = Number(new URLSearchParams(location.search).get('h')); if (hParam >= 0 && hParam < 24 && new URLSearchParams(location.search).has('h')) env.hour = hParam; // ?h=21 → Startzeit
  env.setHour(env.hour);
  const night = ao ? new NightLights(scene, [terrain, ...roads.filter(m => m.name !== 'markierung')], scene.getMeshByName('fenster') as Mesh | null, lampSpots, ao.meta) : null;
  night?.update(env.hour); let nightT = 0; lod2.setDaylight(1 - NightLights.darkness(env.hour));
  // Autolichter: tagsüber nur Tagfahrlicht-Schimmer, nachts voll (Kunst-Abnahme H2)
  const carLights = (['scheinwerfer', 'ruecklicht'] as const).map((n, i) => { const m = scene.getMaterialByName(n) as StandardMaterial | null; return m ? { m, c0: m.emissiveColor.clone(), day: i ? 0.25 : 0.15 } : null; }).filter(x => !!x);
  const setCarLights = () => { const dk = NightLights.darkness(env.hour); traffic.darkness = dk; for (const l of carLights) l!.m.emissiveColor = l!.c0.scale(l!.day + (1 - l!.day) * dk); };
  setCarLights();
  const bench = benchMode ? new Bench(scene, perf, backend, (performance.now() - T0) / 1000, p => player.ctrl.setPosition(p), player.camera, height) : null;
  if (bench) { env.hour = 15; $('hud').style.opacity = '0.35'; bench.hold = true; restLoaded.then(() => setTimeout(() => { bench.hold = false; }, 2000)); } // Messung erst, wenn alles geladen ist
  // Diagnose: einzelne Teile abschaltbar
  const hide = { people: false, traffic: false };
  let city: AbstractMesh[] | null = null;
  const diag = diagMode ? new Diag(scene, perf, backend, {
    scale: r => engine.setHardwareScalingLevel(1 / r),
    post: on => env.setPost(on), shadows: on => env.setShadows(on),
    extraLights: on => { for (const l of scene.lights) if (l.name !== 'sonne' && l.name !== 'himmelslicht') l.setEnabled(on); },
    people: on => { hide.people = !on; if (!on) { for (const p of people.list) p.root.setEnabled(false); for (const d of people.dogs.list) { d.root.setEnabled(false); d.leash.setEnabled(false); } } },
    traffic: on => { hide.traffic = !on; for (const c of [...traffic.cars, ...traffic.police]) c.root.setEnabled(on); },
    simpleMats: (() => {
      const saved = new Map<PBRMaterial, BaseTexture | null>();
      return (on: boolean) => { for (const x of scene.materials) if (x instanceof PBRMaterial) { if (on) { saved.set(x, x.bumpTexture); x.bumpTexture = null; x.maxSimultaneousLights = 1; } else if (saved.has(x)) { x.bumpTexture = saved.get(x)!; x.maxSimultaneousLights = 4; } } };
    })(),
    city: on => { city ??= cityMeshes(scene, m => (heroMeshes as AbstractMesh[]).includes(m)); for (const x of city) x.setEnabled(on); },
  }, player.camera, height) : null;
  if (diag) { env.hour = 15; $('hud').style.opacity = '0.35'; player.bletz.setEnabled(false); } // Blëtz stünde sonst direkt vor der Kamera

  // ---------------- Spielschleife ----------------
  scene.onAfterPhysicsObservable.add(() => {
    const dt = combat.scaleDt(Math.min(engine.getDeltaTime() / 1000, 1 / 20)); if (dt <= 0) return; // Treffer-Stopp verlangsamt kurz
    perf.frame(engine.getDeltaTime() / 1000);
    input.update();
    env.setHour((env.hour + dt / 120) % 24); // 1 Spielstunde = 2 Minuten
    nightT += dt; if (nightT > 0.5) { nightT = 0; night?.update(env.hour); setCarLights(); lod2.setDaylight(1 - NightLights.darkness(env.hour)); }
    signals.update(dt); traffic.hour = env.hour;
    talkCool -= dt;

    // Aktionen
    if (input.pressed('act')) {
      if (hud.talking) closeTalk();
      else if (car) { if (Math.abs(car.speed) < 5) exitCar(); else say(['Brems fir d\'éischt!', 'Erst bremsen!']); }
      else if (talkCool <= 0) {
        const pos = player.position, p = people.nearest(pos, 3.2), c = traffic.nearest(pos, 4.5);
        if (Vector3.Distance(pos, cafe.menuSpot) < 1.8) openMenu();
        else if (p && (!c || Vector3.Distance(p.pos, pos) < Vector3.Distance(c.pos, pos))) openTalk(p); else if (c) enterCar(c);
      }
    }
    combat.update(dt, input, hud.talking); hud.ko(combat.ko);
    if (talkWith && talkWith.state !== 'talk') closeTalk();

    // Bewegung
    const drive = car ? { throttle: input.move.y, steer: input.move.x } : null;
    if (bench) bench.frame(engine.getDeltaTime() / 1000);
    else if (diag) { const q = diag.frame(engine.getDeltaTime() / 1000); player.ctrl.setPosition(new Vector3(q.x, height(q.x, q.z) + 1.5, q.z)); }
    else if (!car) player.update(dt, input);
    const pos = car ? car.pos : player.position;
    const near = people.list.filter(p => p.root.isEnabled() && Vector3.DistanceSquared(p.pos, pos) < 3600).map(p => p.pos);
    const ndCar = hide.traffic ? 999 : traffic.update(dt, pos, car, car ? car.speed : player.speed, drive, near);
    const nd = Math.min(ndCar, cops.nearest(pos));
    if (car) player.followCar(dt, car.pos, car.yaw, car.speed, input);
    if (!hide.people) people.update(dt, pos, env.hour, heat(), hide.traffic ? [] : traffic.all);
    cops.update(dt, pos, heat(), !car, player.netted > 0);
    lod2.update(dt, pos.x, pos.z);
    zap.update(dt); bubbles.update();

    // Fahndung
    wantClock -= dt; if (wantClock <= 0) { wantClock = 0.5; traffic.setWanted(heat(), pos); }
    if (heat() > 0) {
      if (nd < 80) unseen = 0; else unseen += dt;
      if (unseen > 12) { unseen = 0; wanted = Math.max(0, Math.floor(wanted) - 1); if (heat() === 0) { missions.stats.escapes++; say(['Entkomm! D\'Police huet dech verluer.', 'Entkommen! Die Polizei hat dich verloren.'], true); } }
      const sp = Math.abs(car ? car.speed : player.speed);
      if (nd < 7 && sp < 2.5) { bustT += dt; if (bustT > 2.5) { bustT = 0; wanted = 0; if (car) exitCar(); say(['Erwëscht! D\'Police léisst dech mat enger Warnung goen.', 'Erwischt! Die Polizei lässt dich mit einer Verwarnung gehen.'], true); } }
      else bustT = Math.max(0, bustT - dt);
    } else wanted = Math.max(0, wanted - dt * 0.03);

    // Hinweis
    let prompt = '';
    if (!hud.talking) {
      if (car) prompt = Math.abs(car.speed) < 5 ? 'E · Erausklammen' : '';
      else { const p = people.nearest(pos, 3.2), c = traffic.nearest(pos, 4.5); if (Vector3.Distance(pos, cafe.menuSpot) < 1.8) prompt = 'E · Kaart liesen'; else if (p) prompt = `E · Mat ${p.who.name} schwätzen`; else if (c) prompt = c.kind === 'police' ? 'E · Policeauto huelen' : 'E · Asteigen'; }
    }
    hud.setPrompt(input.hint(prompt) ? '' : prompt); // Handy: Hinweis am E-Knopf
    hud.vitals(dt, combat.hp, combat.energy, combat.charge, combat.cost(Math.max(0, combat.charge)), ZAP.cost);
    const mv = missions.update({ stats: missions.stats, pos, inCar: !!car, heat: heat() }, height);
    hud.update(dt, { hour: env.hour, fps: engine.getFps(), pos, yaw: player.camYaw, heat: heat(), charge: combat.energy, speed: car ? car.speed : null, mission: mv, police: traffic.police.filter(c => c.kind === 'police').map(c => c.pos) });
    // Wetter → Ton: Regenrauschen und Wind folgen der Wetterlage
    sfx.amb.weather.rain = env.rain; sfx.amb.weather.wind = env.weather === 'storm' ? 1 : env.weather === 'rain' ? 0.6 : env.weather === 'cloudy' ? 0.3 : 0;
    // Ton: Zuhörer = Kamera, Blëtz, Fahrzeuge, Umgebung, Passanten
    sfx.frame(dt, { camera: player.camera, car, throttle: input.move.y, steer: input.move.x, cars: hide.traffic ? [] : traffic.all, heat: heat(), hour: env.hour,
      hero: { pos: player.position, speed: player.speed, vy: player.ctrl.getVelocity().y, sprint: input.sprint, driving: !!car, charge: combat.energy },
      walkers: near.length ? people.list.filter(q => q.state === 'walk' && q.root.isEnabled()).map(q => ({ id: q, pos: q.pos, speed: q.speed })) : [] });
    input.endFrame();
  });
  engine.runRenderLoop(() => scene.render());
  // Cloud-Betrieb: Bild als Video an den Server, Eingaben vom Spieler zurück
  if (new URLSearchParams(location.search).has('stream')) { perf.target = 30; new Remote(scene, engine, input, canvas); }
  addEventListener('resize', () => { engine.resize(); perf.resize(); });
  (window as unknown as { __letz: unknown }).__letz = { scene, player, sfx, env, look, engine, backend, world, people, traffic, missions, perf, signals, night, cafe, net, garages: garagePlans, cafeDoor: CAFE_DOOR, lod2, fdet, get car() { return car; }, crime, combat, cops, zap, get wanted() { return wanted; },
    lux, plates, parkedPlates, places, radio, dlg,
    /** Werkzeug: Himmel als vorgefilterte .env-Datei (tools/sky/make_env.js) */
    makeEnv: async () => { const { EnvironmentTextureTools } = await import('@babylonjs/core'); const buf = await EnvironmentTextureTools.CreateEnvTextureAsync(scene.environmentTexture as never); let s2 = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) s2 += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s2); } };
}
main().catch(e => { console.error(e); $('ldtxt').textContent = 'Fehler: ' + (e?.message || e); });

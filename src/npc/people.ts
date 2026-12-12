import { Quaternion, Vector3, Matrix, MeshBuilder, PBRMaterial, Color3, type AnimationGroup, type Scene, type TransformNode, type AbstractMesh, type Mesh, type Node } from '@babylonjs/core';
import { Dogs } from './dogs';
import type { Network, Path, Sample } from '../world/network';
import type { Dialogue, Line, Who } from '../game/dialogue';
import type { Bubbles } from '../ui/bubbles';
import { rng } from '../world/data';
import { seats, type Seat } from '../world/props';
import { Rays } from '../core/ray';
import { HumanLibrary, AVATARS, CLIP_SPEED, type Clip, type AvatarDef, type Human } from './humans';

export type State = 'walk' | 'idle' | 'phone' | 'coffee' | 'paper' | 'talk' | 'flee' | 'down' | 'up' | 'chat' | 'sit' | 'dodge' | 'film' | 'fan' | 'toSeat' | 'fromSeat';
/** Fahrzeug, auf das Menschen reagieren (Verkehr, Polizei, Blëtz am Steuer) */
export interface Mover { pos: Vector3; speed: number; yaw: number; kind?: string; }
type Role = 'walker' | 'commuter' | 'jogger' | 'kid' | 'sitter';
/** Tagesablauf: wie sich ein Mensch gerade bewegt (wird aus der Uhrzeit abgeleitet) */
type Mode = 'normal' | 'commute' | 'stroll' | 'lunch';
type Phase = 'night' | 'morning' | 'noon' | 'evening' | 'day';
/** Zeugen-Anruf nach einem Blitz: wer, wo, wann (Spielzeit in s) */
export interface WitnessCall { who: Person; x: number; z: number; time: number; }

/** Blickrichtung der Rocketbox-Modelle relativ zu +z (im Spiel geprüft) */
const FACING = 0;
/** Gehweg: seitliches Ausweichen höchstens so weit von der Laufspur (Gehweg reicht von hw bis hw + 2,4; Laufspur bei hw + 1,2) */
const OFF_MAX = 1.1;
/** Ausweichsprung: Dauer (s) und Tempo (m/s) */
const DODGE_T = 0.6, DODGE_V = 3;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Ein Mensch in Belval: läuft, joggt, sitzt im Café, plaudert, schaut aufs Handy, reagiert auf Blëtz. */
export class Person {
  state: State = 'walk'; t = 0; speed = 1.3; yaw = 0; pos = new Vector3(); met = 0; shocked = 0; bark = 0; mood = 0;
  partner: Person | null = null; fleeFrom = new Vector3(); seat: Seat | null = null; tilt = 0;
  /** weggeschleudert (Donnerblitz, Explosion): Fluggeschwindigkeit, Bodenhöhe, Drehung (rad/s) */ fly: Vector3 | null = null; flyY = 0; flySpin = 0; flown = 0;
  /** Kopfdrehung (Bogenmaß, relativ zum Körper), Blickziel, seitliches Ausweichen (m) */ look = 0; lookAt: Vector3 | null = null; off = 0; offWant = 0; react = 0; joined = false; private cur: Clip | '' = ''; gait: Clip = 'walk'; idleClip: Clip = 'idle'; prop: Mesh | null = null; hasDog = false;
  /** feste Zufallszahl 0..1 (Tagesablauf), ursprüngliche Gangart/Tempo/Rolle (werden nach Flucht und Tagesablauf wiederhergestellt) */
  u = 0; baseGait: Clip = 'walk'; baseSpeed = 1.3; baseRole = ''; mode: Mode = 'normal';
  /** nachts zu Hause (ausgeblendet); beim Aufwachen neu verteilen */ home = false; wake = false;
  /** Abklingzeiten (s): Polizei-Stopp, Gespräch, Sitzplatz, Schaufenster, Umkehren beim Meiden */ policeCd = 0; chatCd = 0; seatCd = 0; winCd = 0; avoidCd = 0;
  /** Zeuge: meidet Blëtz noch so viele Sekunden; telefoniert gerade */ avoid = 0; calling = false;
  /** verbleibende Sitzzeit (Infinity = Dauersitzer), Ziel beim Hin-/Weggehen vom Sitzplatz, laufendes Gespräch */ sitT = Infinity; goal = new Vector3(); chatId = 0;
  /** Ausweichrichtung: Anteil entlang des Weges (a) und seitlich (l), dazu als Weltrichtung */ dgA = 0; dgL = 0; dgX = 0; dgZ = 1;
  constructor(public who: Who, public female: boolean, public role: Role, public h: Human,
    public path: Path, public s: number, public dir: 1 | -1, public side: number) {}
  get root(): TransformNode { return this.h.root; }
  get meshes(): AbstractMesh[] { return this.h.meshes; }
  play(n: Clip, loop = true, speed = 1) {
    const g: AnimationGroup | undefined = this.h.anims[n] ?? this.h.anims.idle; if (!g) return;
    if (this.cur !== n) {
      const old = this.cur ? this.h.anims[this.cur] : undefined;
      g.start(loop, speed); g.setWeightForAllAnimatables(1); if (this.frozen) g.pause();
      if (old && old !== g) old.stop();
      this.cur = n;
    } else g.speedRatio = speed;
  }
  head() { return this.pos.add(new Vector3(0, this.seat && this.state === 'sit' ? 1.45 : this.h.def.kind === 'child' ? 1.6 : 2.0, 0)); }
  frozen = false;
  /** weit weg: Animation anhalten (spart Rechenzeit), in der Nähe weiterlaufen lassen */
  setFrozen(f: boolean) { if (f === this.frozen) return; this.frozen = f; const g = this.cur ? this.h.anims[this.cur] : undefined; if (g) { if (f) g.pause(); else g.play(true); } }
  setVisible(v: boolean) { if (this.root.isEnabled() !== v) { this.root.setEnabled(v); if (!v) { for (const a of Object.values(this.h.anims)) a?.stop(); this.cur = ''; } } }
  /** alles Vorübergehende zurücksetzen (beim Umsetzen an einen anderen Ort). Gesprächspartner vorher mit People.unpair lösen. */
  reset() {
    if (this.seat) { this.seat.taken = false; this.seat = null; }
    this.prop?.setEnabled(false);
    this.state = 'walk'; this.t = 0; this.off = this.offWant = 0; this.partner = null; this.joined = false; this.lookAt = null;
    this.react = 0; this.tilt = 0; this.fly = null; this.flown = 0; this.look = 0; this.calling = false; this.avoid = 0; this.sitT = Infinity; this.chatId = 0;
    this.gait = this.baseGait; this.speed = this.baseSpeed;
  }
}

export class People {
  list: Person[] = []; lib: HumanLibrary; dogs: Dogs; private cupMat: PBRMaterial; private paperMat: PBRMaterial; private r = rng(77); private smp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private tmp: Sample = { x: 0, y: 0, z: 0, dx: 0, dz: 1 };
  private chatClock = 0; barkClock = 0;
  /** vom Leistungs-Manager gesteuert */ viewDist = 140; animDist = 90; maxActive = 999;
  onKnock?: (p: Person) => void;
  /** Zeuge ruft nach einem Blitz die Polizei (zusätzlich zu pendingCalls) */ onCall?: (c: WitnessCall) => void;
  /** Spielzeit (s), Zeitpunkt des letzten Blitzes/Unfalls, letzte Uhrzeit, aktueller Tagesabschnitt */
  private time = 0; private lastBlitz = -1e9; private hour = 12; private phase: Phase | '' = ''; private phaseN = 0;
  private calls: WitnessCall[] = [];
  /** Gesprächszeilen, nach Spielzeit getaktet (kein setTimeout) */
  private talkQ: Array<{ at: number; who: Person; id: number; line: Line; secs: number }> = []; private chatSeq = 0;
  /** Raster für die Ausweichprüfung (2-m-Zellen) */ private grid = new Map<number, Person[]>();
  private rays: Rays;
  /** Zähler für Messungen und Tests */
  stats = { dodges: 0, policeStops: 0, windowLooks: 0, seatVisits: 0, calls: 0, chats: 0 };
  constructor(scene: Scene, private net: Network, private dlg: Dialogue, private bubbles: Bubbles, private count: number, private seatCount: number) {
    this.lib = new HumanLibrary(scene); this.dogs = new Dogs(scene); this.rays = new Rays(scene);
    this.cupMat = new PBRMaterial('becher', scene); this.cupMat.albedoColor = new Color3(0.93, 0.9, 0.84); this.cupMat.metallic = 0; this.cupMat.roughness = 0.5;
    this.paperMat = new PBRMaterial('zeitung', scene); this.paperMat.albedoColor = new Color3(0.86, 0.85, 0.8); this.paperMat.metallic = 0; this.paperMat.roughness = 0.9; this.paperMat.backFaceCulling = false;
    // Kopf zum Blickziel drehen: vor der Animation alte Drehung zurücksetzen, danach die Drehung aufsetzen
    scene.onBeforeAnimationsObservable.add(() => { for (const [n, q] of this.lookSaved) n.rotationQuaternion?.copyFrom(q); this.lookSaved.clear(); });
    scene.onAfterAnimationsObservable.add(() => this.applyLooks());
  }
  private lookSaved = new Map<TransformNode, Quaternion>(); private lookBones = new Map<Person, TransformNode[]>();
  private mA = new Matrix(); private mB = new Matrix(); private mR = new Matrix(); private mT = new Matrix(); private qT = new Quaternion(); private vT = new Vector3();
  /** Rumpf (20 %), Hals (30 %) und Kopf (50 %) in Weltkoordinaten um die Hochachse drehen – wirkt wie echtes Hinschauen */
  private applyLooks() {
    for (const p of this.list) {
      if (Math.abs(p.look) < 0.02 || p.frozen || !p.root.isEnabled() || p.tilt > 0.05) continue;
      let bones = this.lookBones.get(p);
      if (!bones) { bones = [/^Bip_Spine2$/, /^Bip_Neck$/, /^Bip_Head$/].map(re => this.bone(p, re)).filter((b): b is TransformNode => !!b && !!b.rotationQuaternion); this.lookBones.set(p, bones); }
      if (bones.length < 2) continue;
      // Weltmatrizen der Kette frisch berechnen (Wurzel → Kopf)
      const chain: TransformNode[] = []; for (let n: Node | null = bones[bones.length - 1]; n; n = n.parent) chain.push(n as TransformNode);
      for (let i = chain.length - 1; i >= 0; i--) chain[i].computeWorldMatrix(true);
      const share = bones.length === 3 ? [0.2, 0.3, 0.5] : [0.4, 0.6];
      bones.forEach((b, i) => {
        const par = b.parent as TransformNode | null; if (!par) return;
        if (!this.lookSaved.has(b)) this.lookSaved.set(b, b.rotationQuaternion!.clone());
        const W = b.computeWorldMatrix(true); W.getTranslationToRef(this.vT);
        // W' = W · T(-p) · Ry · T(p);  lokal = W' · P⁻¹
        Matrix.TranslationToRef(-this.vT.x, -this.vT.y, -this.vT.z, this.mA); Matrix.RotationYToRef(p.look * share[i], this.mR);
        this.mA.multiplyToRef(this.mR, this.mB); Matrix.TranslationToRef(this.vT.x, this.vT.y, this.vT.z, this.mA); this.mB.multiplyToRef(this.mA, this.mR);
        W.multiplyToRef(this.mR, this.mA); par.getWorldMatrix().invertToRef(this.mT); this.mA.multiplyToRef(this.mT, this.mB);
        this.mB.decompose(undefined, this.qT, undefined); b.rotationQuaternion!.copyFrom(this.qT); b.computeWorldMatrix(true);
        for (const c of b.getChildTransformNodes(true)) c.computeWorldMatrix(true);
      });
    }
  }
  /** erst eine kleine, gemischte Auswahl laden (schneller Start), den Rest später mit loadRest() */
  async load(onProgress?: (f: number) => void) {
    const first = ['Business_Male_02', 'Business_Female_02', 'Male_Adult_01', 'Female_Adult_01', 'Female_Adult_05', 'Sports_Female_02', 'Male_Child_01'];
    await Promise.all([this.lib.load(AVATARS.filter(d => first.includes(d.name)), onProgress), this.dogs.load().catch(e => console.warn('Hunde', e))]);
  }
  /** restliche Figuren im Hintergrund nachladen und zusätzliche Menschen in die Welt setzen */
  async loadRest(where: () => Vector3, extra: number) {
    await this.lib.load(AVATARS, undefined, true);
    for (const p of this.list) this.lib.upgrade(p.h); // Kaffee- und Zeitungs-Clips nachrüsten
    const c = this.count; this.count = extra; const p = where(); this.spawnWalkers(p.x, p.z, 60, 150); this.count = c;
  }

  private pickDef(role: Role): AvatarDef {
    const of = (f: (d: AvatarDef) => boolean) => { let l = AVATARS.filter(d => f(d) && this.lib.has(d.name)); if (!l.length) l = AVATARS.filter(d => this.lib.has(d.name) && d.kind !== 'child'); return l[Math.floor(this.r() * l.length)]; };
    if (role === 'jogger') return of(d => d.kind === 'sport');
    if (role === 'kid') return of(d => d.kind === 'child');
    if (role === 'commuter') return of(d => d.kind === 'business');
    return of(d => d.kind === 'adult' || (role === 'sitter' && d.kind === 'business'));
  }
  private make(role: Role, at: [Path, number]): Person | null {
    const def = this.pickDef(role), h = this.lib.spawn(def); if (!h) return null;
    const who: Who = { name: role === 'kid' ? this.dlg.d.names.kid[Math.floor(this.r() * this.dlg.d.names.kid.length)] : this.dlg.name(def.female, this.r()), pers: this.dlg.persOf(this.r()),
      role: role === 'kid' ? 'kid' : role === 'jogger' ? 'jogger' : role === 'commuter' ? (this.r() < 0.5 ? 'commuter' : 'worker') : this.dlg.roleOf(this.r()) };
    const p = new Person(who, def.female, role, h, at[0], at[1], this.r() < 0.5 ? 1 : -1, this.sideFor(at[0]));
    p.gait = role === 'jogger' ? 'jog' : role === 'kid' ? (this.r() < 0.6 ? 'jog' : 'walk') : role === 'commuter' ? 'walkFast' : this.r() < 0.3 ? 'stroll' : 'walk';
    p.speed = (CLIP_SPEED[p.gait] ?? 1.3) * (0.92 + this.r() * 0.16); if (role === 'kid' && p.gait === 'jog') p.speed = 2.4;
    p.t = -this.r() * 10; p.u = this.r(); p.winCd = 10 + this.r() * 50; p.seatCd = 5 + this.r() * 20;
    this.keepBase(p);
    return p;
  }
  /** aktuelle Gangart, Tempo und Rolle als Grundzustand merken */
  private keepBase(p: Person) { p.baseGait = p.gait; p.baseSpeed = p.speed; p.baseRole = p.who.role; }

  /** Menschen rund um (x, z) verteilen: Fußgänger, Pendler, Jogger, Kinder und Leute auf Bänken und im Café */
  spawn(x: number, z: number) {
    this.spawnWalkers(x, z, 4, 150);
    this.spawnSitters(x, z);
  }
  private spawnWalkers(x: number, z: number, r0: number, r1: number) {
    for (let i = 0; i < this.count; i++) {
      const at = this.net.pick(x, z, r0, r1, this.r, p => p.walk); if (!at) continue;
      const u = this.r(), role: Role = u < 0.18 ? 'commuter' : u < 0.28 ? 'jogger' : u < 0.4 ? 'kid' : 'walker';
      const p = this.make(role, at); if (!p) continue; this.place(p, 1); this.sync(p); this.list.push(p);
      // Gassigeher: jeder 7. Spaziergänger hat einen Hund und schlendert
      if (role === 'walker' && this.r() < 0.15) { p.hasDog = true; p.gait = 'stroll'; p.speed = CLIP_SPEED.stroll! * 0.95; p.who.role = 'family'; this.keepBase(p); this.dogs.attach(p, this.dogs.list.length); }
    }
  }
  private spawnSitters(x: number, z: number) {
    for (let i = 0; i < this.seatCount; i++) {
      const at = this.net.pick(x, z, 4, 150, this.r, p => p.walk); if (!at) break;
      const p = this.make('sitter', at); if (!p) continue; this.list.push(p);
      if (!this.sitDown(p, x, z)) { p.role = 'walker'; this.place(p, 1); } this.sync(p);
    }
  }
  /** freien Sitzplatz in der Nähe nehmen (Abstand r0..170 m), sofort hinsetzen */
  private sitDown(p: Person, x: number, z: number, r0 = 0, secs = Infinity) {
    const free = seats.filter(s => { if (s.taken) return false; const d = Math.hypot(s.x - x, s.z - z); return d < 170 && d >= r0; });
    if (!free.length) return false;
    const s = free[Math.floor(this.r() * free.length)];
    if (p.seat) p.seat.taken = false; s.taken = true; p.seat = s; p.state = 'sit'; p.pos.set(s.x, s.y, s.z); p.yaw = s.yaw + FACING; p.sitT = secs;
    // eigener Weg in der Nähe des Platzes: beim Aufstehen kurz hinlaufen statt an einen fernen Weg zu springen
    const at = this.net.pick(s.x, s.z, 0, 15, this.r, q => q.walk); if (at) { p.path = at[0]; p.s = at[1]; p.side = this.sideFor(at[0]); p.off = p.offWant = 0; }
    return true;
  }
  /** sitzt wirklich auf dem Platz (nicht erst auf dem Weg dorthin) */
  private seated(p: Person) { return !!p.seat && Math.abs(p.pos.x - p.seat.x) < 0.3 && Math.abs(p.pos.z - p.seat.z) < 0.3; }

  private sideFor(q: Path) { return q.foot ? (this.r() - 0.5) * 0.8 : (q.hw + 1.2) * (this.r() < 0.5 ? 1 : -1); }
  private place(p: Person, dt: number, face = true) {
    const q = this.net.sample(p.path, p.s, p.dir, (p.side + p.off) * p.dir, this.smp);
    p.pos.set(q.x, q.y + 0.1, q.z); if (face) this.turn(p, Math.atan2(q.dx, q.dz), dt);
  }
  private turn(p: Person, want: number, dt: number) {
    let d = want - p.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; p.yaw += d * Math.min(1, dt * 5);
  }
  private advance(p: Person, v: number, dt: number) {
    p.s += p.dir * v * dt;
    if (p.s < 0 || p.s > p.path.len) {
      const [q, dir, s] = this.net.next(p.path, p.dir, this.r(), x => x.walk, false);
      p.path = q; p.dir = dir; p.s = s; p.side = q.foot ? (this.r() - 0.5) * 0.8 : (Math.sign(p.side) || 1) * (q.hw + 1.2);
    }
    this.place(p, dt);
  }
  /** geradeaus zu einem Punkt gehen (Sitzplatz hin und zurück); true = angekommen */
  private walkTo(p: Person, x: number, z: number, dt: number) {
    const dx = x - p.pos.x, dz = z - p.pos.z, L = Math.hypot(dx, dz), v = Math.min(p.baseSpeed, 1.35) * 0.85;
    if (L < Math.max(0.12, v * dt)) { p.pos.x = x; p.pos.z = z; return true; }
    p.pos.x += dx / L * v * dt; p.pos.z += dz / L * v * dt; this.turn(p, Math.atan2(dx, dz), dt * 1.5);
    p.play('walk', true, v / CLIP_SPEED.walk!); return false;
  }
  private sync(p: Person) {
    p.root.position.copyFrom(p.pos);
    // umfallen: um die Querachse kippen (nach hinten), Wurzel liegt an den Füßen
    p.root.rotationQuaternion = Quaternion.FromEulerAngles(0, p.yaw, 0).multiply(Quaternion.FromEulerAngles(-p.tilt * Math.PI / 2, 0, 0));
    if (p.tilt > 0) p.root.position.y += p.tilt * 0.12;
  }
  /** Gangart nach Tagesablauf setzen bzw. den gemerkten Grundzustand wiederherstellen */
  private applyGait(p: Person) {
    if (p.mode === 'commute') { p.gait = 'walkFast'; p.speed = CLIP_SPEED.walkFast! * (0.95 + p.u * 0.1); }
    else if (p.mode === 'stroll') { p.gait = 'stroll'; p.speed = CLIP_SPEED.stroll! * (0.95 + p.u * 0.1); }
    else { p.gait = p.baseGait; p.speed = p.baseSpeed; }
    p.who.role = p.mode === 'commute' ? 'commuter' : p.baseRole;
  }
  /** Gespräch verlassen. Wer dazugekommen ist (joined), löst nur den eigenen Zeiger – das ursprüngliche Paar bleibt. */
  private unpair(p: Person, endPartner = false) {
    const q = p.partner;
    if (q && !p.joined && q.partner === p) { q.partner = null; if (endPartner && q.state === 'chat') { q.state = 'walk'; q.t = 4; } }
    for (const o of this.list) if (o.joined && o.partner === p) o.partner = null;
    p.partner = null; p.joined = false;
  }

  /** nächster ansprechbarer Mensch (waagrechter Abstand) */
  nearest(pos: Vector3, max: number): Person | null {
    let best: Person | null = null, bd = max;
    for (const p of this.list) { if (!p.root.isEnabled() || p.state === 'down' || p.state === 'up') continue; const d = Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z); if (d < bd && Math.abs(pos.y - p.pos.y) < 3) { bd = d; best = p; } }
    return best;
  }

  /** Blitz: trifft den Menschen vor Blëtz (oder ganz nah), andere laufen weg, 1–2 Zeugen rufen die Polizei */
  zap(from: Vector3, fwd: Vector3): Person | null {
    this.lastBlitz = this.time;
    let best: Person | null = null, score = 1e9;
    for (const p of this.list) {
      if (!p.root.isEnabled() || p.state === 'down' || p.state === 'up') continue;
      const d = p.pos.subtract(from); d.y = 0; const L = d.length(); if (L > 10) continue;
      const cos = L > 0.01 ? Vector3.Dot(d.scale(1 / L), fwd) : 1; if (cos < 0.35 && L > 2.5) continue;
      const sc = L * (2 - cos); if (sc < score) { score = sc; best = p; }
    }
    if (best) { this.knock(best, from); this.witnesses(best, from); }
    return best;
  }
  /** Zeugen (3–25 m, keine Kinder, nicht sitzend): telefonieren 4 s mit der Polizei und meiden Blëtz 60 s lang */
  private witnesses(victim: Person, from: Vector3) {
    const cand = this.list.filter(q => q !== victim && q.root.isEnabled() && !q.home && q.role !== 'kid' && !q.calling &&
      q.state !== 'down' && q.state !== 'up' && q.state !== 'sit' && q.state !== 'talk')
      .map(q => [q, Math.hypot(q.pos.x - from.x, q.pos.z - from.z)] as const).filter(([, d]) => d >= 3 && d <= 25).sort((a, b) => a[1] - b[1]);
    for (const [q] of cand.slice(0, 2)) {
      this.unpair(q); if (q.seat) { q.seat.taken = false; q.seat = null; } q.prop?.setEnabled(false);
      q.state = 'phone'; q.t = 4; q.calling = true; q.avoid = 60; q.lookAt = from.clone(); q.react = 4; q.bark = 15;
      this.bubbles.say(q, this.dlg.line('call', q.who, this.hour), () => q.head(), 4);
      const c: WitnessCall = { who: q, x: from.x, z: from.z, time: this.time };
      this.calls.push(c); if (this.calls.length > 16) this.calls.shift();
      this.stats.calls++; this.onCall?.(c);
    }
  }
  /** Zeugen-Anrufe seit dem letzten Abruf (die Liste wird dabei geleert, höchstens 16 Einträge) */
  pendingCalls(): WitnessCall[] { const c = this.calls; this.calls = []; return c; }

  /** Becher (rechte Hand) oder Zeitung (zwischen beiden Händen) an die Hände der Figur setzen */
  private bone(p: Person, re: RegExp) { for (const [k, n] of p.h.nodes) if (re.test(k)) return n as TransformNode; return null; }
  private holdProp(p: Person) {
    const coffee = p.state === 'coffee';
    if (!p.prop || p.prop.name !== (coffee ? 'becher' : 'zeitung')) {
      p.prop?.dispose();
      p.prop = coffee ? MeshBuilder.CreateCylinder('becher', { diameterTop: 0.085, diameterBottom: 0.065, height: 0.11, tessellation: 12 }, this.cupMat.getScene())
        : MeshBuilder.CreateBox('zeitung', { width: 0.06, height: 0.3, depth: 0.22 }, this.cupMat.getScene()); // gefaltete Zeitung
      p.prop.material = coffee ? this.cupMat : this.paperMat; p.prop.isPickable = false;
    }
    p.prop.setEnabled(true);
    const rh = this.bone(p, /^Bip_R_Hand$/), rf = this.bone(p, /^Bip_R_Finger2$/), lh = this.bone(p, /^Bip_L_Hand$/), head = this.bone(p, /^Bip_Head$/);
    if (!rh || !lh || !head) return;
    if (coffee) { const a = rh.getAbsolutePosition(), b = rf ? rf.getAbsolutePosition() : a; p.prop.position.copyFrom(Vector3.Lerp(a, b, 0.6)); p.prop.rotationQuaternion = null; p.prop.rotation.set(0, 0, 0); }
    else { const a = rh.getAbsolutePosition(), b = rf ? rf.getAbsolutePosition() : a; p.prop.position.copyFrom(Vector3.Lerp(a, b, 0.8)); p.prop.rotationQuaternion = null; p.prop.rotation.set(0, p.yaw, 0); }
  }
  /** umgestoßen (Blitz oder Auto): zählt als Vorfall – 30 s lang kein Jubel und kein Lob */
  knock(p: Person, from: Vector3) {
    this.lastBlitz = this.time;
    if (p.prop) p.prop.setEnabled(false);
    this.unpair(p, true);
    if (p.seat) { p.seat.taken = false; p.seat = null; }
    p.state = 'down'; p.t = 4 + this.r() * 2; p.shocked++; p.calling = false; p.play('idle', true, 0.3);
    this.bubbles.say(p, this.dlg.line(p.shocked > 1 ? 'reshock' : 'shock', p.who, 12), () => p.head(), 3.5);
    this.scare(from, 22, p); this.onKnock?.(p);
  }
  /**
   * Donnerblitz/Explosion (Team Spielgefühl): umwerfen und comichaft wegschleudern (kein Blut). power 0..1,6;
   * witnesses = Zeugen rufen die Polizei. Flugweite wird vor Wänden gekürzt.
   */
  blast(p: Person, from: Vector3, power: number, push = 7, lift = 6, witnesses = true) {
    this.knock(p, from); if (witnesses) this.witnesses(p, from);
    const d = p.pos.subtract(from); d.y = 0; if (d.lengthSquared() < 1e-4) d.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)); d.normalize();
    let vh = push * (0.6 + power * 0.6); const vy = lift * (0.6 + power * 0.5), tFly = 2 * vy / 20;
    const hit = this.rays.cast(p.pos.add(new Vector3(0, 1, 0)), d, vh * tFly + 0.6);
    if (hit) vh = Math.max(0, (hit.distance - 0.6) / tFly);
    p.fly = new Vector3(d.x * vh, vy, d.z * vh); p.flyY = p.pos.y; p.flySpin = (this.r() - 0.5) * 14; p.flown = 0;
    p.yaw = Math.atan2(-d.x, -d.z); p.t = Math.max(p.t, 4.5); p.tilt = 0.3;
  }
  scare(from: Vector3, radius: number, except?: Person) {
    for (const q of this.list) {
      if (q === except || q.state === 'down' || q.state === 'up' || !q.root.isEnabled() || Vector3.Distance(q.pos, from) > radius) continue;
      this.unpair(q);
      if (q.seat) { q.seat.taken = false; q.seat = null; }
      if (q.prop) q.prop.setEnabled(false);
      q.fleeFrom.copyFrom(from); q.calling = false;
      // wie in modernen Stadtspielen: einige Schaulustige in sicherem Abstand zücken das Handy und filmen
      if (Vector3.Distance(q.pos, from) > 9 && q.role !== 'kid' && this.r() < 0.35) {
        q.state = 'film'; q.t = 4 + this.r() * 4; q.lookAt = from.clone();
        if (this.barkClock <= 0 && this.r() < 0.6) { this.bubbles.say(q, this.dlg.line('film', q.who, 12), () => q.head(), 2.8); this.barkClock = 1.5; }
        continue;
      }
      // Flucht: Gangart und Tempo bleiben gespeichert (gait/speed werden nicht überschrieben), nur Lauf-Animation und Fluchttempo
      q.state = 'flee'; q.t = 5 + this.r() * 3;
      const ahead = this.net.sample(q.path, q.s + q.dir * 3, q.dir, q.side * q.dir, { x: 0, y: 0, z: 0, dx: 0, dz: 0 });
      if (Math.hypot(ahead.x - from.x, ahead.z - from.z) < Vector3.Distance(q.pos, from)) q.dir = (q.dir === 1 ? -1 : 1);
    }
  }

  /** Gleich ansprechbar? (nicht gerade gestoßen, nicht im Gespräch mit Blëtz) */
  private calm(p: Person) { return p.state === 'walk' || p.state === 'idle' || p.state === 'phone' || p.state === 'coffee' || p.state === 'paper' || p.state === 'sit' || p.state === 'chat'; }
  /** darf vor einem Auto ausweichen? (nicht liegend, aufstehend, flüchtend, sitzend, im Gespräch mit Blëtz oder auf dem Weg zum Sitzplatz) */
  private canDodge(p: Person) { return !(p.state === 'sit' || p.state === 'down' || p.state === 'up' || p.state === 'flee' || p.state === 'talk' || p.state === 'toSeat' || p.state === 'fromSeat'); }
  private shout(p: Person, cat: string, hour: number, secs = 2.6) {
    if (p.bark > 0 || this.barkClock > 0) return; this.bubbles.say(p, this.dlg.line(cat, p.who, hour), () => p.head(), secs); p.bark = 12; this.barkClock = 1.6;
  }
  /**
   * Ausweichen vor einem Auto (Fahrtrichtung fx/fz): zur Ausweichrichtung drehen und 0,6 s mit 3 m/s loslaufen.
   * Seitlich höchstens ±1,1 m (bleibt auf dem Gehweg); ist die Seite voll oder kommt das Auto quer, entlang des Weges aus der Fahrlinie zurück.
   */
  private startDodge(p: Person, c: Mover, fx: number, fz: number) {
    this.unpair(p); if (p.prop) p.prop.setEnabled(false); p.calling = false;
    const q = this.net.sample(p.path, p.s, p.dir, (p.side + p.off) * p.dir, this.tmp);
    const Tx = q.dx, Tz = q.dz, Lx = -q.dz * p.dir, Lz = q.dx * p.dir; // Laufrichtung, Richtung für +off
    const rx = p.pos.x - c.pos.x, rz = p.pos.z - c.pos.z, ra = rx * fx + rz * fz, px = rx - fx * ra, pz = rz - fz * ra; // Abstand zur Fahrlinie
    let a = 0, l = 0;
    if (Math.abs(Tx * fx + Tz * fz) < 0.5) {
      // Querverkehr: seitlich rücken hieße entlang der Fahrlinie – also aus der Linie zurückspringen
      const away = Tx * px + Tz * pz; a = Math.abs(away) > 0.05 ? Math.sign(away) : -1;
    } else {
      let sg = Math.sign(Lx * px + Lz * pz); if (!sg) sg = p.off <= 0 ? 1 : -1;
      const room = OFF_MAX - sg * p.off, back = Math.sign(Tx * rx + Tz * rz) || -1;
      if (room >= 0.6) { l = sg; a = 0.35 * back; }
      else { a = back; l = sg * Math.max(0, room) / (DODGE_V * DODGE_T); } // Seite voll: nach hinten (vom Auto weg) ausweichen
    }
    const L = Math.hypot(a, l) || 1; p.dgA = a / L; p.dgL = l / L;
    p.dgX = Tx * p.dgA + Lx * p.dgL; p.dgZ = Tz * p.dgA + Lz * p.dgL;
    p.state = 'dodge'; p.t = DODGE_T; p.react = 2.2; p.lookAt = c.pos.clone(); this.stats.dodges++;
  }
  /** Reaktion auf schnelle oder nahe Fahrzeuge: zur Seite springen, erschrecken, Polizei anschauen */
  private reactToCars(p: Person, movers: Mover[], hour: number, heat: number, dt: number) {
    for (const c of movers) {
      const dx = p.pos.x - c.pos.x, dz = p.pos.z - c.pos.z, d = Math.hypot(dx, dz); if (d > 22) continue;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), v = Math.abs(c.speed), sg = Math.sign(c.speed) || 1;
      const along = (dx * fx + dz * fz) * sg, lateral = Math.abs(dx * fz - dz * fx);
      // kommt direkt auf mich zu (Gehweg, Platz): ausweichen und schimpfen
      if (v > 4 && along > 0 && along < 3 + v * 0.7 && lateral < 2.0 && this.canDodge(p)) {
        if (p.state !== 'dodge') this.startDodge(p, c, fx * sg, fz * sg);
        return;
      }
      // fährt knapp und schnell vorbei: zusammenzucken, hinterherschauen, schimpfen
      if (v > 9 && d < 4.5 && p.react <= 0 && this.calm(p)) {
        p.react = 3; p.lookAt = c.pos.clone();
        if (p.state !== 'sit' && p.state !== 'chat') { p.state = 'idle'; p.t = 1.6; p.idleClip = 'shake'; }
        if (this.r() < 0.6) this.shout(p, 'car', hour);
        return;
      }
      // Polizei mit Blaulicht: stehen bleiben und schauen (Wahrscheinlichkeit je Sekunde, nicht je Bild; je Person höchstens alle 20 s)
      if (c.kind === 'police' && heat >= 2 && d < 20 && p.react <= 0 && p.state === 'walk' && p.policeCd <= 0 && this.r() < dt * 0.25) {
        p.react = 6; p.policeCd = 20; p.lookAt = c.pos.clone(); p.state = 'idle'; p.t = 2.5 + this.r() * 2; p.idleClip = 'look'; this.stats.policeStops++;
        if (this.r() < 0.4) this.shout(p, 'police', hour);
      }
    }
  }

  /** Tagesabschnitt aus der Uhrzeit */
  private phaseOf(h: number): Phase { return h >= 23 || h < 5 ? 'night' : h >= 7 && h < 9 ? 'morning' : h >= 11.5 && h < 14 ? 'noon' : h >= 18 ? 'evening' : 'day'; }
  /** Tagesablauf anwenden: Pendler am Morgen, Mittagspause auf Bänken, abends Schlendern, nachts nur 30 % unterwegs */
  private applyPhase(ph: Phase) {
    this.phase = ph; this.phaseN = this.list.length;
    const N = this.list.length;
    const adults = this.list.filter(p => (p.role === 'walker' || p.role === 'commuter') && !p.hasDog);
    for (const p of this.list) p.mode = 'normal';
    if (ph === 'morning') { // etwa 35 % aller Menschen sind Pendler: erst die Geschäftsleute, dann Spaziergänger
      const n = Math.round(N * 0.35);
      adults.sort((a, b) => (a.role === 'commuter' ? 0 : 1) + a.u - ((b.role === 'commuter' ? 0 : 1) + b.u)).slice(0, n).forEach(p => { p.mode = 'commute'; });
    } else if (ph === 'noon') { // so viele Mittagspausen wie Dauersitzer → doppelt so viele Sitzende
      const n = Math.max(1, this.list.filter(p => p.role === 'sitter').length);
      adults.filter(p => p.role === 'walker').sort((a, b) => a.u - b.u).slice(0, n).forEach(p => { p.mode = 'lunch'; });
    } else if (ph === 'evening') {
      for (const p of adults) if (p.role === 'walker' && p.u < 0.6) p.mode = 'stroll';
    }
    // nachts: 30 % unterwegs (Kinder zuerst zu Hause), die übrigen werden ausgeblendet, sobald sie außer Sicht sind
    const out = new Set(ph === 'night' ? [...this.list].sort((a, b) => (a.role === 'kid' ? 1 : 0) + a.u - ((b.role === 'kid' ? 1 : 0) + b.u)).slice(0, Math.ceil(N * 0.3)) : this.list);
    for (const p of this.list) { const home = !out.has(p); if (p.home && !home) p.wake = true; p.home = home; this.applyGait(p); }
  }
  /** an einen neuen Ort in der Nähe von Blëtz versetzen (alle vorübergehenden Zustände zurückgesetzt) */
  private relocate(p: Person, player: Vector3) {
    this.unpair(p); p.reset(); this.applyGait(p);
    if (p.role === 'sitter' && this.sitDown(p, player.x, player.z, 90)) return;
    if (p.mode === 'lunch' && this.sitDown(p, player.x, player.z, Math.max(90, this.viewDist + 2), 60 + this.r() * 90)) { this.stats.seatVisits++; return; }
    const at = this.net.pick(player.x, player.z, 90, 180, this.r, q => q.walk);
    if (at) { p.path = at[0]; p.s = at[1]; p.side = this.sideFor(at[0]); }
    this.place(p, 1);
  }
  /** freien Sitzplatz in Reichweite suchen (für Spaziergänger und Mittagspause); los geht es nur ohne Wand dazwischen */
  private freeSeatNear(p: Person, R: number, reach = false): Seat | null {
    let best: Seat | null = null, bd = R;
    for (const s of seats) { if (s.taken) continue; const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z); if (d < bd && Math.abs(s.y - p.pos.y) < 1.5) { bd = d; best = s; } }
    if (best && reach && bd > 1) {
      const from = new Vector3(p.pos.x, p.pos.y + 0.9, p.pos.z), dir = new Vector3(best.x - p.pos.x, 0, best.z - p.pos.z).normalize();
      if (this.rays.cast(from, dir, bd - 0.8)) return null; // Hindernis (Haus, Mauer) auf dem direkten Weg
    }
    return best;
  }
  /** Ausweichprüfung im Raster: Nachbarn in den 3×3 umliegenden 2-m-Zellen */
  private cellKey(x: number, z: number) { return (Math.floor(x / 2) + 50000) * 100000 + Math.floor(z / 2) + 50000; }

  update(dt: number, player: Vector3, hour: number, heat: number, cars: Mover[] = []) {
    this.chatClock -= dt; this.barkClock -= dt; this.time += dt; this.hour = hour;
    const ph = this.phaseOf(hour); if (ph !== this.phase || this.list.length !== this.phaseN) this.applyPhase(ph);
    // Jubel und Lob nur ohne Fahndung und frühestens 30 s nach dem letzten Blitz oder Unfall
    const calmTown = heat === 0 && this.time - this.lastBlitz >= 30, recent = this.time - this.lastBlitz < 30;
    const movers = cars.filter(c => Math.abs(c.speed) > 3 && Math.abs(c.pos.x - player.x) < 70 && Math.abs(c.pos.z - player.z) < 70);
    const nearby = this.list.filter(p => p.root.isEnabled() && Math.abs(p.pos.x - player.x) < 40 && Math.abs(p.pos.z - player.z) < 40);
    this.grid.clear();
    for (const o of nearby) { if (o.state === 'sit') continue; const k = this.cellKey(o.pos.x, o.pos.z); const a = this.grid.get(k); if (a) a.push(o); else this.grid.set(k, [o]); }
    for (let idx = 0; idx < this.list.length; idx++) {
      const p = this.list[idx];
      let d = Vector3.Distance(p.pos, player);
      // nachts zu Hause: ausblenden, sobald mehr als 30 m entfernt (nie direkt vor Blëtz verschwinden)
      if (p.home) {
        if (!p.root.isEnabled() || d > 30) { if (p.root.isEnabled()) { this.unpair(p); if (p.seat) { p.seat.taken = false; p.seat = null; } p.prop?.setEnabled(false); p.setVisible(false); } continue; }
        if (p.state === 'sit' && p.sitT > 20) p.sitT = 3 + this.r() * 15; // in der Nähe: bald aufstehen und nach Hause gehen
      } else if (p.wake) { p.wake = false; if (!p.root.isEnabled()) { this.relocate(p, player); d = Vector3.Distance(p.pos, player); } }
      // weit weg: in die Nähe von Blëtz versetzen (Sitzende auf einen freien Platz)
      if (d > 230) { this.relocate(p, player); d = Vector3.Distance(p.pos, player); }
      const vis = d < this.viewDist && idx < this.maxActive; p.setVisible(vis);
      p.t -= dt; p.bark -= dt; p.react -= dt; p.policeCd -= dt; p.chatCd -= dt; p.seatCd -= dt; p.winCd -= dt; p.avoid -= dt; p.avoidCd -= dt;
      // Mittagspause außer Sicht: direkt auf einen freien Platz setzen, der selbst außer Sicht liegt (niemand taucht sichtbar auf)
      if (!vis) {
        if (p.mode === 'lunch' && p.state === 'walk' && !p.seat && p.seatCd <= 0) { p.seatCd = 3; if (this.sitDown(p, player.x, player.z, this.viewDist + 2, 60 + this.r() * 90)) { this.stats.seatVisits++; this.sync(p); } }
        continue;
      }
      p.setFrozen(d > this.animDist);
      if (d < 40 && movers.length) this.reactToCars(p, movers, hour, heat, dt);
      if (p.state !== 'chat' && (p.joined || p.chatId)) { if (p.partner || p.joined) this.unpair(p); p.chatId = 0; }
      if (p.state !== 'down' && p.state !== 'up') p.tilt = 0; // nie schräg weiterlaufen
      // Ausweich-Versatz langsam zurück auf die normale Laufspur, nie über den Gehweg hinaus
      if (p.state !== 'dodge') p.offWant *= Math.max(0, 1 - dt * 0.35);
      p.offWant = clamp(p.offWant, -OFF_MAX, OFF_MAX);
      p.off = clamp(p.off + (p.offWant - p.off) * Math.min(1, dt * 1.5), -OFF_MAX, OFF_MAX);
      // Blickziel: Gesprächspartner, Ereignis, sonst Blëtz in der Nähe (wie man jemandem nachschaut)
      let tgt: Vector3 | null = null, lw = 1;
      if ((p.state === 'chat' || p.state === 'talk') && p.partner) tgt = p.partner.head();
      else if (p.lookAt && (p.react > 0 || p.state === 'film' || p.state === 'dodge')) tgt = p.lookAt;
      else if (d < 9 && p.state !== 'flee' && p.state !== 'down' && p.state !== 'up') { tgt = player; lw = p.state === 'phone' ? 0.45 : p.avoid > 0 ? 0.6 : 1; }
      let want = 0;
      if (tgt) { want = Math.atan2(tgt.x - p.pos.x, tgt.z - p.pos.z) - p.yaw; while (want > Math.PI) want -= 2 * Math.PI; while (want < -Math.PI) want += 2 * Math.PI; want = Math.abs(want) > 2.0 ? 0 : Math.max(-1.25, Math.min(1.25, want)) * lw; }
      p.look += (want - p.look) * Math.min(1, dt * 4);
      if (p.react <= 0 && p.state !== 'film' && p.state !== 'dodge') p.lookAt = null;
      const gaitRatio = (v: number) => v / (CLIP_SPEED[p.gait] ?? 1.3);
      switch (p.state) {
        case 'walk': {
          // Platz machen: entgegenkommende Fußgänger und Blëtz rechts umgehen (statt durcheinander durchzulaufen)
          const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
          let block: Vector3 | null = null, slow = 1;
          if (d < 2.2 && (player.x - p.pos.x) * fx + (player.z - p.pos.z) * fz > 0.2) block = player;
          else {
            const cx = Math.floor(p.pos.x / 2), cz = Math.floor(p.pos.z / 2);
            scan: for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
              const cell = this.grid.get((cx + gx + 50000) * 100000 + cz + gz + 50000); if (!cell) continue;
              for (const o of cell) {
                if (o === p) continue; const ox = o.pos.x - p.pos.x, oz = o.pos.z - p.pos.z; if (Math.abs(ox) > 1.8 || Math.abs(oz) > 1.8) continue;
                const ahead = ox * fx + oz * fz, lat = Math.abs(ox * fz - oz * fx); if (ahead > 0.2 && ahead < 1.7 && lat < 0.65) { block = o.pos; if (o.state !== 'walk' || Math.cos(o.yaw - p.yaw) > 0.5) slow = 0.55; break scan; }
              }
            }
          }
          if (block && Math.abs(p.offWant - p.off) < 0.3 && Math.abs(p.offWant) < 1.0) {
            p.offWant = clamp(p.off + this.rightSign(p) * 0.75, -OFF_MAX, OFF_MAX);
            if (block === player && this.r() < 0.25) this.shout(p, 'pardon', hour, 2);
          }
          // Zeuge: Blëtz meiden – kommt er entgegen, umdrehen
          if ((p.avoid > 0 || p.home) && d < 12 && p.avoidCd <= 0 && (player.x - p.pos.x) * fx + (player.z - p.pos.z) * fz > 0) { p.dir = p.dir === 1 ? -1 : 1; p.avoidCd = 5; }
          const hurry = p.avoid > 0 && d < 8 && p.speed < 1.9; // Zeuge: schneller weg, wenn Blëtz nahe kommt
          if (hurry) { this.advance(p, 1.9, dt); p.play('walkFast', true, 1.9 / CLIP_SPEED.walkFast!); }
          else { this.advance(p, p.speed * slow, dt); p.play(p.gait, true, gaitRatio(p.speed * slow)); }
          // Kinder entdecken Blëtz: stehen bleiben, jubeln, zeigen (nur wenn alles ruhig ist)
          if (p.role === 'kid' && calmTown && d < 10 && d > 2 && !p.shocked && p.react <= 0 && this.r() < dt * 0.6) {
            p.state = 'fan'; p.t = 3; p.react = 20; this.shout(p, 'kidsee', hour); break;
          }
          // Ziele statt Endloslaufen: auf eine freie Bank in der Nähe setzen (Mittagspause: öfter, länger, weiter)
          if (p.seatCd <= 0 && !p.hasDog && p.avoid <= 0 && !p.home && (p.role === 'walker' || p.role === 'sitter' || p.mode === 'lunch') && p.mode !== 'commute') {
            const lunch = p.mode === 'lunch' || p.role === 'sitter'; p.seatCd = 1.5;
            const s = this.freeSeatNear(p, p.mode === 'lunch' ? 40 : lunch ? 20 : 12, true);
            if (s && this.r() < (lunch ? 0.9 : 0.25)) {
              s.taken = true; p.seat = s; p.state = 'toSeat'; p.sitT = p.role === 'sitter' ? Infinity : lunch ? 60 + this.r() * 90 : 20 + this.r() * 40; this.stats.seatVisits++; break;
            }
          }
          // Schaufenster: ab und zu 4 s stehen bleiben und hineinschauen (nur wenn wirklich eine Wand neben dem Gehweg steht)
          if (p.winCd <= 0 && (p.role === 'walker' || p.mode === 'lunch') && p.mode !== 'commute' && !p.path.foot && p.avoid <= 0) {
            p.winCd = 25 + this.r() * 50;
            if (this.r() < 0.5) {
              const q = this.net.sample(p.path, p.s, p.dir, (p.side + p.off) * p.dir, this.tmp), sg = Math.sign(p.side + p.off) || 1;
              const ox = -q.dz * p.dir * sg, oz = q.dx * p.dir * sg; // nach außen (weg von der Straße)
              const hit = this.rays.cast(new Vector3(p.pos.x, p.pos.y + 1.4, p.pos.z), new Vector3(ox, 0, oz), 4.5);
              if (hit) { p.state = 'idle'; p.t = 4; p.idleClip = 'look'; p.lookAt = hit.point; p.react = 4; this.stats.windowLooks++; break; }
            }
          }
          if (p.t > 0 && this.r() < dt * 0.05) {
            const commute = p.role === 'commuter' || p.mode === 'commute';
            if (commute && this.r() < 0.6) { p.state = 'phone'; p.t = 4 + this.r() * 6; }
            else if (p.mode === 'commute' && p.h.anims.drink && this.r() < 0.7) { p.state = 'coffee'; p.t = 3 + this.r() * 3; } // Pendler mit Kaffeebecher
            else if (p.role === 'walker' && !p.hasDog && p.h.anims.drink && this.r() < 0.3) { p.state = this.r() < 0.55 ? 'coffee' : 'paper'; p.t = 6 + this.r() * 8; }
            else if (p.role !== 'jogger') { p.state = 'idle'; p.t = 2 + this.r() * 4; p.idleClip = this.r() < 0.5 ? 'look' : 'idle'; } // kein Jubeln ins Leere
          }
          if (d < 4.5 && p.bark <= 0 && this.barkClock <= 0) {
            const cat = heat >= 1 || p.shocked || p.avoid > 0 || recent ? 'wary' : calmTown && this.r() < 0.4 ? 'cute' : calmTown && this.r() < 0.5 ? 'hero' : p.met ? 'amb' : 'greet';
            this.bubbles.say(p, this.dlg.line(cat, p.who, hour), () => p.head()); p.bark = 25; this.barkClock = 2.5;
            if (cat === 'greet' || cat === 'cute') { p.state = 'idle'; p.t = 2.4; p.idleClip = 'idle'; p.play('wave', false); }
          }
          break;
        }
        case 'dodge': {
          // zur Ausweichrichtung drehen und vorwärts loslaufen (Laufen passt zu 3 m/s), seitlich höchstens ±1,1 m
          const step = DODGE_V * dt;
          p.s = clamp(p.s + p.dir * p.dgA * step, 0, p.path.len); p.off = p.offWant = clamp(p.off + p.dgL * step, -OFF_MAX, OFF_MAX);
          this.place(p, dt, false); this.turn(p, Math.atan2(p.dgX, p.dgZ), dt * 3); p.play('jog', true, DODGE_V / CLIP_SPEED.jog!);
          if (p.t <= 0) { p.state = 'idle'; p.t = 1.8; p.idleClip = 'shake'; this.shout(p, 'car', hour, 3); }
          break;
        }
        case 'film':
          // Handy hoch, zum Geschehen drehen
          p.play('phone'); if (p.lookAt) this.turn(p, Math.atan2(p.lookAt.x - p.pos.x, p.lookAt.z - p.pos.z), dt * 0.6);
          if (p.t <= 0) { p.state = 'walk'; p.t = 5; p.lookAt = null; }
          break;
        case 'fan':
          p.play('cheer'); this.turn(p, Math.atan2(player.x - p.pos.x, player.z - p.pos.z), dt);
          if (p.t <= 0 || d > 14 || !calmTown) { p.state = 'walk'; p.t = 4; }
          break;
        case 'idle':
          if (!p.h.anims.wave?.isPlaying) p.play(p.idleClip);
          if (p.lookAt && p.react > 0) { this.place(p, dt, false); this.turn(p, Math.atan2(p.lookAt.x - p.pos.x, p.lookAt.z - p.pos.z), dt * 1.5); } else this.place(p, dt); if (p.t <= 0) { p.state = 'walk'; p.t = 3; }
          break;
        case 'phone':
          // Zeuge telefoniert mit der Polizei und schaut dabei zum Ort des Blitzes
          p.play('phone'); if (p.calling && p.lookAt) this.turn(p, Math.atan2(p.lookAt.x - p.pos.x, p.lookAt.z - p.pos.z), dt);
          if (p.t <= 0) { p.state = 'walk'; p.t = 5; p.calling = false; }
          break;
        case 'coffee': case 'paper':
          p.play(p.state === 'coffee' ? 'drink' : 'paper'); this.holdProp(p);
          if (p.t <= 0) { p.state = 'walk'; p.t = 6; if (p.prop) p.prop.setEnabled(false); }
          break;
        case 'talk': {
          const sits = this.seated(p);
          p.play(sits ? (p.seat!.kind === 'cafe' ? 'sitTable' : 'sitBench') : p.mood !== 0 ? 'talk' : 'idle'); if (!sits) this.turn(p, Math.atan2(player.x - p.pos.x, player.z - p.pos.z), dt);
          if (d > 6) { p.state = p.seat ? 'sit' : 'walk'; p.t = 3; }
          break;
        }
        case 'chat':
          p.play(p.t % 4 < 2.4 ? 'talk' : 'idle');
          if (p.partner) this.turn(p, Math.atan2(p.partner.pos.x - p.pos.x, p.partner.pos.z - p.pos.z), dt);
          if (p.t <= 0) { p.state = 'walk'; p.t = 4; this.unpair(p); p.chatId = 0; p.chatCd = Math.max(p.chatCd, 60); }
          break;
        case 'toSeat':
          if (!p.seat) { p.state = 'fromSeat'; break; }
          if (this.walkTo(p, p.seat.x, p.seat.z, dt)) { p.pos.y = p.seat.y; p.yaw = p.seat.yaw + FACING; p.state = 'sit'; }
          break;
        case 'fromSeat': {
          const q = this.net.sample(p.path, p.s, p.dir, (p.side + p.off) * p.dir, this.tmp);
          const far = Math.hypot(q.x - p.pos.x, q.z - p.pos.z); // weit weg vom eigenen Weg (außer Blickweite oder > 15 m): direkt zurück statt durch Häuser
          if ((far > 6 && d > 60) || far > 15) { this.place(p, 1); p.state = 'walk'; p.t = 3; break; }
          p.pos.y = q.y + 0.1; if (this.walkTo(p, q.x, q.z, dt)) { p.state = 'walk'; p.t = 3; }
          break;
        }
        case 'sit':
          if (p.seat && !this.seated(p)) { p.state = 'toSeat'; break; } // z. B. nach einem Gespräch auf dem Weg zur Bank
          p.play(p.seat?.kind === 'cafe' ? 'sitTable' : 'sitBench');
          if (d < 4 && p.bark <= 0 && this.barkClock <= 0) { this.bubbles.say(p, this.dlg.line(heat >= 1 || recent ? 'wary' : calmTown && this.r() < 0.5 ? 'cute' : 'amb', p.who, hour), () => p.head()); p.bark = 30; this.barkClock = 2.5; }
          // Pause vorbei (Dauersitzer: nie)
          p.sitT -= dt;
          if (p.sitT <= 0) { if (p.seat) p.seat.taken = false; p.seat = null; p.sitT = Infinity; p.state = 'fromSeat'; p.seatCd = 60 + this.r() * 60; }
          break;
        case 'flee':
          this.advance(p, 4.6, dt); p.play('run', true, 1);
          if (p.t <= 0) { p.state = 'walk'; p.t = 4; this.applyGait(p); } // ursprüngliche Gangart, Tempo und Animationstempo
          break;
        case 'down':
          if (p.fly) { // Flug: Durchschnittsgeschwindigkeit je Schritt (gleiche Bahn bei 20 und 60 Bildern/s)
            const v0 = p.fly.y; p.fly.y -= 20 * dt; p.pos.addInPlaceFromFloats(p.fly.x * dt, (v0 + p.fly.y) / 2 * dt, p.fly.z * dt);
            p.flown += Math.hypot(p.fly.x, p.fly.z) * dt; p.yaw += p.flySpin * dt; p.tilt = Math.min(1, p.tilt + dt * 5); p.t = Math.max(p.t, 2);
            if (p.pos.y <= p.flyY && p.fly.y < 0) { p.pos.y = p.flyY; if (p.fly.y < -5) { p.fly.y *= -0.3; p.fly.x *= 0.45; p.fly.z *= 0.45; p.flySpin *= 0.3; } else p.fly = null; }
          } else p.tilt = Math.min(1, p.tilt + dt * 3.5);
          if (p.t <= 0) { p.state = 'up'; p.t = 3; }
          break;
        case 'up':
          p.tilt = Math.max(0, p.tilt - dt * 2); p.play('shake'); p.mood = -1;
          if (p.t <= 0) {
            p.tilt = 0; p.t = 4; p.state = 'walk';
            if (p.flown > 0.5) { // weggeschleudert: nächsten Weg suchen und hinlaufen (kein Sprung zurück)
              const at = this.net.pick(p.pos.x, p.pos.z, 0, 14, this.r, q => q.walk);
              if (at) { p.path = at[0]; p.s = at[1]; p.side = this.sideFor(at[0]); p.off = p.offWant = 0; }
              p.flown = 0; p.state = 'fromSeat';
            }
          }
          break;
      }
      if (p.prop && p.state !== 'coffee' && p.state !== 'paper' && p.prop.isEnabled()) p.prop.setEnabled(false);
      this.sync(p);
    }
    this.dogs.update(dt);
    // Gesprächszeilen nach Spielzeit (nur solange dasselbe Gespräch noch läuft)
    for (let i = this.talkQ.length - 1; i >= 0; i--) {
      const q = this.talkQ[i]; if (q.at > this.time) continue; this.talkQ.splice(i, 1);
      if (q.who.state === 'chat' && q.who.chatId === q.id) this.bubbles.say(q.who, q.line, () => q.who.head(), q.secs);
    }
    // zwei Fußgänger treffen sich und plaudern (abends öfter, auch in Gruppen)
    if (this.chatClock <= 0) {
      this.chatClock = 1;
      const eve = this.phase === 'evening', pChat = eve ? 0.15 : 0.06, pJoin = eve ? 0.6 : 0.25, len = eve ? 1.5 : 1, meet = eve ? 3.2 : 2.6;
      const near = this.list.filter(p => p.root.isEnabled() && p.state === 'walk' && p.role !== 'jogger' && !p.hasDog && p.chatCd <= 0 && p.avoid <= 0 && !p.home && p.mode !== 'commute' && Vector3.Distance(p.pos, player) < 60);
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
        const a = near[i], b = near[j]; if (a.state !== 'walk' || b.state !== 'walk' || Vector3.Distance(a.pos, b.pos) > meet || this.r() > pChat) continue;
        a.state = b.state = 'chat'; a.t = b.t = (7 + this.r() * 3) * len; a.partner = b; b.partner = a; a.joined = b.joined = false;
        a.chatCd = b.chatCd = a.t + 60; const id = ++this.chatSeq; a.chatId = b.chatId = id; this.stats.chats++;
        this.dlg.convo().forEach((l, k) => this.talkQ.push({ at: this.time + k * 2.3, who: k % 2 ? b : a, id, line: l, secs: 2.6 }));
      }
      // Dritte gesellen sich dazu (kleine Gruppen statt nur Paare, höchstens drei)
      for (const c of near) {
        if (c.state !== 'walk' || this.r() > pJoin) continue;
        const g = this.list.find(o => o.state === 'chat' && o.partner && !o.joined && !o.partner.joined && o.t > 4 && Vector3.Distance(o.pos, c.pos) < meet + 0.4);
        if (!g) continue;
        c.state = 'chat'; c.t = g.t; c.partner = g; c.joined = true; g.joined = true; c.chatId = g.chatId; c.chatCd = c.t + 60;
        this.talkQ.push({ at: this.time + 0.6, who: c, id: c.chatId, line: this.dlg.line('join', c.who, hour), secs: 2.4 });
      }
    }
  }
  /** Vorzeichen von off, das p (in Blickrichtung) nach rechts versetzt */
  private rightSign(p: Person) {
    const a = this.net.sample(p.path, p.s, p.dir, (p.side + p.off + 0.5) * p.dir, { x: 0, y: 0, z: 0, dx: 0, dz: 0 });
    const b = this.net.sample(p.path, p.s, p.dir, (p.side + p.off - 0.5) * p.dir, { x: 0, y: 0, z: 0, dx: 0, dz: 0 });
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw); return (a.x - b.x) * rx + (a.z - b.z) * rz >= 0 ? 1 : -1;
  }
  casters() { return [...this.list.flatMap(p => p.meshes), ...this.dogs.list.flatMap(d => d.meshes)]; }
}

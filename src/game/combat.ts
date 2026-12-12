import { Vector3, Quaternion, PBRMaterial, Color3, type AbstractMesh, type Material } from '@babylonjs/core';
import type { Player } from '../player/player';
import type { People, Person } from '../npc/people';
import type { Traffic, Car } from '../vehicles/traffic';
import type { CopsOnFoot, Cop } from '../npc/copsfoot';
import type { Zap } from '../fx/zap';
import type { Sound } from '../fx/sound';
import { audio } from '../fx/audio/system';
import type { Input } from '../core/input';
import type { Line } from './dialogue';
import { ZAP, HEALTH, MOVE } from './tuning';
import { Rays } from '../core/ray';

type Target = { kind: 'person'; p: Person; pos: Vector3 } | { kind: 'cop'; c: Cop; pos: Vector3 } | { kind: 'car'; c: Car; pos: Vector3 };
interface Flight { car: Car; vel: Vector3; ang: Vector3; rot: Quaternion; settle: number; rest: Quaternion | null; }
interface Wreck { car: Car; mats: Map<AbstractMesh, Material | null>; rot: Quaternion; }

/** Anbindung an das Spiel (main.ts): Fahndung, Meldungen, Zähler */
export interface CombatHooks {
  crime(n: number, why?: Line): void; say(l: Line, big?: boolean): void;
  zapped?(): void; ko?(): void; car(): Car | null;
}

/**
 * Donnerblitz und Treffer (Team Spielgefühl, Story AAA-BELVAL-01). Werte: game/tuning.ts.
 * - Q/ZAP antippen = Blitz, halten = aufladen (stärker, Himmelsblitz, mehr Kettenziele); kostet Energie.
 * - Ziele: Menschen (umwerfen, wegschleudern), Polizisten zu Fuß, Autos (anheben, drehen, wegschleudern; Lebenspunkte →
 *   brennt → explodiert, Wrack dunkel). Kettenblitz springt auf weitere Ziele.
 * - Im Auto: Blitz-Stoß nach vorne.
 * - Blëtz hat Lebensenergie: Autos, Explosionen, Elektroschocker; bei 0 K.o. (main.ts lässt ihn am Startpunkt aufwachen).
 * - Treffer-Stopp (Hitstop): scaleDt() verlangsamt das Spiel für Sekundenbruchteile.
 */
export class Combat {
  energy = 100; hp: number = HEALTH.max; charge = -1; private chargeT = 0; private crackT = 0; private hurtT = 99; private hitCd = 0;
  private hitstop = 0; private koT = 0; private flights: Flight[] = []; private wrecks: Wreck[] = []; private carHp = new WeakMap<Car, number>();
  private wreckMat: PBRMaterial; private rays: Rays;
  /** Oberfläche: Treffer an Blëtz (rote Ränder), Bildschirmblitz */ onHurt?: (a: number) => void;
  stats = { fired: 0, peopleHit: 0, carsHit: 0, carsLaunched: 0, explosions: 0, chain: 0, kos: 0, playerHits: 0, slams: 0 };
  constructor(private player: Player, private people: People, private traffic: Traffic, private cops: CopsOnFoot, private zap: Zap, private sound: Sound,
    private ground: (x: number, z: number) => number, private solid: (m: AbstractMesh) => boolean, private hooks: CombatHooks) {
    this.rays = new Rays(player.camera.getScene());
    this.wreckMat = new PBRMaterial('wrack', player.camera.getScene()); this.wreckMat.albedoColor = new Color3(0.06, 0.055, 0.05); this.wreckMat.roughness = 0.95; this.wreckMat.metallic = 0.2;
    player.events.jump = (dbl, pos) => {
      if (!dbl) { this.zap.dust(pos.add(new Vector3(0, -0.85, 0)), 6); return; }
      // Doppelsprung: Blitz-Stoß nach unten, kleiner Ring
      const feet = pos.add(new Vector3(0, -0.8, 0));
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + Math.random(); this.zap.fire(feet, feet.add(new Vector3(Math.cos(a) * 1.6, -0.9, Math.sin(a) * 1.6)), { width: 0.45, life: 0.18, branches: 0, jitter: 0.2, segments: 5 }); }
      this.zap.ring(new Vector3(pos.x, this.ground(pos.x, pos.z), pos.z), 2.6, 0.35); this.zap.sparks(feet, 18);
      audio.play('blitz_zap', this.player.position, { vol: 0.7 }); audio.play('sprung', this.player.position); // Doppelsprung
    };
    player.events.land = (impact, pos) => { this.zap.dust(pos.add(new Vector3(0, -0.85, 0)), Math.min(30, 6 + impact * 1.2)); /* Landeklang: BletzAudio (Fallgeschwindigkeit) */ };
    player.events.slam = (pos, power) => this.slam(pos, power);
  }

  /** Spielzeit-Faktor (Treffer-Stopp): raw = echte Bildzeit */
  scaleDt(raw: number) { if (this.hitstop > 0) { this.hitstop -= raw; return raw * 0.06; } return raw; }
  get ko() { return this.koT > 0; }

  // ---------- Steuerung ----------
  update(dt: number, input: Input, busy: boolean) {
    this.energy = Math.min(100, this.energy + dt * ZAP.regen); this.hitCd -= dt; this.hurtT += dt;
    if (this.hurtT > HEALTH.regenDelay && this.koT <= 0) this.hp = Math.min(HEALTH.max, this.hp + dt * HEALTH.regen);
    const car = this.hooks.car();
    if (this.koT > 0) { this.koT -= dt; this.charge = -1; this.player.charging = 0; if (this.koT <= 0) this.hooks.ko?.(); }
    else if (car) { this.charge = -1; this.player.charging = 0; if (!busy && input.pressed('zap')) this.carBlast(car); }
    else if (!busy && this.player.stun <= 0) { // im Netz darf er blitzen (befreit sich)
      if (input.pressed('zap') && this.charge < 0) {
        if (this.energy < ZAP.cost) this.hooks.say(['Keng Energie méi – waart e bëssen.', 'Keine Energie mehr – warte kurz.']);
        else { this.charge = 0; this.chargeT = 0; }
      }
      if (this.charge >= 0) {
        this.chargeT += dt;
        // Ladung nur so weit, wie die Energie reicht
        const maxLvl = Math.max(0, Math.min(1, (this.energy - ZAP.cost) / ZAP.costCharged));
        this.charge = Math.min(maxLvl, Math.max(0, (this.chargeT - 0.12) / ZAP.chargeTime));
        this.player.charging = this.charge;
        this.crackT -= dt;
        if (this.charge > 0.05 && this.crackT <= 0) { this.crackT = 0.11 - this.charge * 0.06; this.zap.crackle(this.player.position.add(new Vector3(0, -0.6, 0)), this.charge); if (Math.random() < 0.12) audio.play('knistern', this.player.position, { vol: 0.25 + this.charge * 0.6, rate: 0.9 + this.charge * 0.4 }); }
        if (!input.held('zap')) { const lvl = this.charge; this.charge = -1; this.player.charging = 0; this.fire(lvl); }
      }
    } else { this.charge = -1; this.player.charging = 0; }
    this.updateFlights(dt);
    this.checkPlayerHits(car);
    // Wracks: gedrehte Lage halten (Verkehr setzt sonst nur die Blickrichtung); recycelte Autos wiederherstellen
    for (const w of this.wrecks) if (!w.car.root.isDisposed() && !this.flights.some(f => f.car === w.car)) w.car.root.rotationQuaternion = w.rot.clone();
    for (const w of this.wrecks.filter(w => w.car.root.isDisposed() || w.car.kind === 'traffic' || w.car.kind === 'player')) this.unwreck(w);
  }

  /** Energiekosten eines Blitzes mit Ladung lvl (0..1) */
  cost(lvl: number) { return ZAP.cost + ZAP.costCharged * lvl; }

  // ---------- Ziele ----------
  private candidates(exclude: Set<unknown>) {
    const out: Target[] = [];
    for (const p of this.people.list) if (p.root.isEnabled() && p.state !== 'down' && p.state !== 'up' && !exclude.has(p)) out.push({ kind: 'person', p, pos: p.pos.add(new Vector3(0, 1, 0)) });
    for (const c of this.cops.targets()) if (!exclude.has(c)) out.push({ kind: 'cop', c, pos: c.pos.add(new Vector3(0, 1, 0)) });
    const mine = this.hooks.car();
    for (const c of this.traffic.all) if (c !== mine && c.kind !== 'player' && c.root.isEnabled() && !exclude.has(c)) out.push({ kind: 'car', c, pos: c.pos.add(new Vector3(0, 1.1, 0)) });
    return out;
  }
  private best(from: Vector3, fwd: Vector3, range: number, cone: number, exclude: Set<unknown>) {
    let best: Target | null = null, score = 1e9;
    for (const t of this.candidates(exclude)) {
      const d = t.pos.subtract(from); d.y = 0; const L = d.length(); if (L > range || Math.abs(t.pos.y - from.y) > 6) continue;
      const cos = L > 0.01 ? Vector3.Dot(d.scale(1 / L), fwd) : 1; if (cos < cone && L > 2.5) continue;
      const sc = L * (2.2 - cos) * (t.kind === 'car' ? 1.15 : 1); if (sc < score) { score = sc; best = t; }
    }
    return best;
  }
  private key(t: Target) { return t.kind === 'person' ? t.p : t.c; }

  // ---------- Donnerblitz ----------
  /** Blitz abfeuern, Ladung lvl 0..1 (auch für Tests: __letz.combat.fire(1)) */
  fire(lvl = 0) {
    const P = this.player, cost = this.cost(lvl); if (this.energy < ZAP.cost) return null;
    this.energy = Math.max(0, this.energy - cost); this.stats.fired++;
    if (P.netted > 0) { P.netted = 0; this.zap.sparks(P.position, 30); this.hooks.say(['Den Netz ass verbrannt!', 'Das Netz ist verbrannt!']); } // Blitz befreit aus dem Fangnetz
    audio.play('blitz_zap', P.position, { vol: 0.8 + lvl * 0.2 }); if (lvl > 0.5) { audio.play('donner_nah', P.position); audio.play('bruellen', P.position, { vol: 0.8 }); audio.duck(0.6); } P.bletz.flash();
    const from = P.position.add(new Vector3(0, 0.15, 0)).add(P.forward.scale(0.4)), fwd = P.forward;
    const hit = new Set<unknown>(), first = this.best(from, fwd, ZAP.range + (ZAP.rangeCharged - ZAP.range) * lvl, 0.45, hit);
    const power = 0.45 + lvl;
    P.fx.shake(0.22 + lvl * 0.4); P.fx.punch(fwd.scale(-0.25 - lvl * 0.3)); P.fx.fov(0.05 + lvl * 0.08);
    this.hitstop = lvl > 0.5 ? ZAP.hitstopCharged : ZAP.hitstop;
    if (!first) {
      // ins Leere: Einschlag 9 m vorne am Boden, Schockwelle wirft Nahestehende um
      const g = this.missPoint(from, fwd, 9);
      if (lvl >= ZAP.skyAt) this.zap.sky(g, lvl); this.zap.fire(from, g.add(new Vector3(0, 0.2, 0)), { width: 0.9 + lvl * 0.8, branches: 3 + Math.round(lvl * 3) });
      this.impact(g, power, from); this.zap.onFlash?.(0.2 + lvl * 0.3, '#cfe0ff');
      return null;
    }
    hit.add(this.key(first));
    if (lvl >= ZAP.skyAt) this.zap.sky(first.pos, lvl);
    this.zap.fire(from, first.pos, { width: 0.85 + lvl * 0.7, branches: 3 + Math.round(lvl * 3) });
    this.zap.onFlash?.(0.22 + lvl * 0.3, '#cfe0ff');
    this.apply(first, power, from, true);
    // Kettenblitz
    let prev = first; const n = Math.round(ZAP.chainNormal + (ZAP.chainCharged - ZAP.chainNormal) * lvl);
    for (let k = 0; k < n; k++) {
      let next: Target | null = null, nd: number = ZAP.chainRange;
      for (const t of this.candidates(hit)) { const d = Vector3.Distance(t.pos, prev.pos); if (d < nd) { nd = d; next = t; } }
      if (!next) break;
      hit.add(this.key(next)); this.stats.chain++;
      this.zap.fire(prev.pos, next.pos, { width: 0.7 + lvl * 0.5, branches: 1, life: 0.3 + k * 0.04 });
      this.apply(next, power * 0.75, prev.pos, false); prev = next;
      audio.play('treffer_zisch', next.pos, { vol: 0.7 });
    }
    return first;
  }
  /** Wirkung auf ein Ziel */
  private apply(t: Target, power: number, from: Vector3, primary: boolean) {
    const ground = new Vector3(t.pos.x, this.ground(t.pos.x, t.pos.z), t.pos.z);
    this.zap.ring(ground, ZAP.shockRadius * (0.8 + power * 0.6)); this.zap.sparks(t.pos, primary ? 45 : 25);
    if (t.kind === 'person') {
      this.people.blast(t.p, from, power, ZAP.personPush, ZAP.personLift, primary); this.stats.peopleHit++;
      this.hooks.zapped?.(); this.hooks.crime(primary ? 0.6 : 0.3, ['Een huet d\'Police geruff!', 'Jemand hat die Polizei gerufen!']);
    } else if (t.kind === 'cop') {
      this.cops.hit(t.c, from, power); this.hooks.crime(1.2, ['Du hues e Polizist geschockt!', 'Du hast einen Polizisten geschockt!']);
    } else {
      this.stats.carsHit++;
      this.launch(t.c, from, power);
      this.damage(t.c, ZAP.carDamage + (ZAP.carDamageCharged - ZAP.carDamage) * Math.max(0, Math.min(1, power - 0.45)));
      if (t.c.kind === 'police') this.hooks.crime(1.5, ['Du hues d\'Police geschockt!', 'Du hast die Polizei geschockt!']);
      else this.hooks.crime(0.4);
    }
  }
  /** Schockwelle ohne direktes Ziel: Menschen/Polizisten im Radius umwerfen, Autos anschubsen */
  private impact(p: Vector3, power: number, from: Vector3) {
    const R = ZAP.shockRadius * (0.8 + power * 0.6);
    this.zap.ring(p, R); this.zap.sparks(p.add(new Vector3(0, 0.3, 0)), 40); this.zap.dust(p, 14);
    this.area(p, R, power * 0.7, false);
    if (from) this.zap.dust(p, 6);
  }
  /** alles im Radius r um p treffen (Bodenschlag, Explosion, Schockwelle) */
  private area(p: Vector3, r: number, power: number, cars: boolean) {
    let n = 0;
    for (const q of this.people.list) if (q.root.isEnabled() && q.state !== 'down' && q.state !== 'up' && Vector3.Distance(q.pos, p) < r) { this.people.blast(q, p, power, ZAP.personPush, ZAP.personLift, n === 0); n++; this.stats.peopleHit++; }
    for (const c of this.cops.targets()) if (Vector3.Distance(c.pos, p) < r) { this.cops.hit(c, p, power); n++; }
    if (cars) for (const c of this.traffic.all) if (c !== this.hooks.car() && c.kind !== 'player' && Vector3.Distance(c.pos, p) < r * 0.8) this.launch(c, p, power * 0.5);
    if (n) this.hooks.crime(0.3);
    return n;
  }
  /** Bodenschlag nach harter Landung */
  private slam(pos: Vector3, power: number) {
    const g = new Vector3(pos.x, this.ground(pos.x, pos.z), pos.z);
    this.stats.slams++;
    this.zap.ring(g, MOVE.slamRadius * power, 0.5); this.zap.ring(g, MOVE.slamRadius * power * 0.55, 0.32); this.zap.dust(g, 34); this.zap.sparks(g.add(new Vector3(0, 0.3, 0)), 40);
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.random(); this.zap.fire(g.add(new Vector3(0, 0.3, 0)), g.add(new Vector3(Math.cos(a) * 3.5 * power, 0.2, Math.sin(a) * 3.5 * power)), { width: 0.55, life: 0.22, branches: 1, jitter: 0.12 }); }
    this.zap.onFlash?.(0.25, '#cfe0ff'); this.hitstop = 0.06;
    audio.play('donner_nah', g, { vol: 0.8 }); audio.play('aufprall_schwer', g); audio.duck(0.5);
    this.area(g, MOVE.slamRadius * power, 0.55 * power, true);
  }
  /** Blitz-Stoß aus dem Auto nach vorne */
  private carBlast(car: Car) {
    if (this.energy < ZAP.carCost) { this.hooks.say(['Keng Energie méi – waart e bëssen.', 'Keine Energie mehr – warte kurz.']); return; }
    this.energy -= ZAP.carCost; this.stats.fired++; audio.play('blitz_zap', this.player.position);
    const f = car.fwd, from = car.pos.add(f.scale(car.halfLen + 0.3)).add(new Vector3(0, 1.0, 0));
    const t = this.best(from, f, ZAP.carRange, 0.75, new Set([car]));
    this.player.fx.shake(0.3); this.hitstop = ZAP.hitstop; this.zap.onFlash?.(0.25, '#cfe0ff');
    if (t) { this.zap.fire(from, t.pos, { width: 1.2, branches: 4 }); this.apply(t, 0.9, from, true); }
    else { const g = this.missPoint(from, f, 14); this.zap.fire(from, g.add(new Vector3(0, 0.3, 0)), { width: 1.1, branches: 4 }); this.impact(g, 0.8, from); }
  }

  /** Einschlagpunkt ohne Ziel: dist m voraus am Boden – oder an der Wand davor */
  private missPoint(from: Vector3, f: Vector3, dist: number) {
    const hit = this.rays.cast(from, f, dist, this.solid);
    if (hit) return new Vector3(hit.point.x - f.x * 0.3, this.ground(hit.point.x, hit.point.z), hit.point.z - f.z * 0.3);
    const gx = from.x + f.x * dist, gz = from.z + f.z * dist; return new Vector3(gx, this.ground(gx, gz), gz);
  }

  // ---------- Autos ----------
  private launch(c: Car, from: Vector3, power: number) {
    if (c.root.isDisposed()) return;
    const d = c.pos.subtract(from); d.y = 0; if (d.lengthSquared() < 1e-4) d.copyFrom(c.fwd); d.normalize();
    const heavy = Math.min(1.6, Math.max(0.8, c.halfLen / 2.2)), k = power / heavy;
    let f = this.flights.find(x => x.car === c);
    if (!f) { f = { car: c, vel: new Vector3(), ang: new Vector3(), rot: c.root.rotationQuaternion?.clone() ?? Quaternion.FromEulerAngles(0, c.yaw, 0), settle: 0, rest: null }; this.flights.push(f); }
    f.vel.addInPlace(new Vector3(d.x * ZAP.carPush * (0.5 + k), ZAP.carLift * (0.75 + k * 0.55), d.z * ZAP.carPush * (0.5 + k))); // auch ein einfacher Blitz hebt sichtbar an (~1,7 m) f.rest = null; f.settle = 0;
    f.ang.addInPlace(new Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5), (Math.random() - 0.5) * 2).scale(ZAP.carSpin * k));
    c.speed = 0; c.stalled = Math.max(c.stalled, 6);
    if (c.kind === 'traffic') c.kind = 'parked'; // Verkehr gibt das Auto frei (fährt nicht mehr den Weg entlang)
    this.stats.carsLaunched++;
  }
  private damage(c: Car, n: number) {
    const hp = (this.carHp.get(c) ?? 100) - n; this.carHp.set(c, hp);
    if (hp <= 0 && !this.wrecks.some(w => w.car === c)) this.explode(c);
    else if (hp < 50 && hp + n >= 50) this.zap.burn(() => c.root.isDisposed() || c.kind === 'traffic' ? null : c.pos.add(new Vector3(0, 1.1, 0)), 10, false); // raucht
  }
  /** Auto explodiert: Feuerball, Wrack dunkel, brennt; Umgebung wird weggeschleudert */
  explode(c: Car) {
    this.stats.explosions++;
    const p = c.pos.clone(); this.zap.explosion(p, 1); audio.play('explosion', p); audio.play('glas', p, { vol: 0.6 }); audio.duck(0.8);
    const mats = new Map<AbstractMesh, Material | null>(); for (const m of c.meshes) if (!m.isDisposed()) { mats.set(m, m.material); if (!/glas|glass|scheibe/i.test(m.material?.name ?? '')) m.material = this.wreckMat; }
    this.wrecks.push({ car: c, mats, rot: c.root.rotationQuaternion?.clone() ?? Quaternion.Identity() });
    if (c.kind === 'traffic') c.kind = 'parked'; c.stalled = 1e9; c.speed = 0;
    this.zap.burn(() => c.root.isDisposed() || c.kind === 'traffic' ? null : c.pos.add(new Vector3(0, 0.9, 0)), 16);
    { const f = this.flights.find(x => x.car === c); if (f) { f.vel.y = Math.max(f.vel.y, 9); f.vel.x *= 0.5; f.vel.z *= 0.5; f.ang.x += (Math.random() - 0.5) * 6; } else this.launch(c, p.add(new Vector3(0, -3, 0)), 0.9); } // Explosion: hoch in die Luft, nicht weit weg
    this.hitstop = 0.1; this.player.fx.shake(Math.max(0.15, 0.8 - Vector3.Distance(p, this.player.position) * 0.03));
    this.hooks.crime(1, ['En Auto ass an d\'Luucht gaangen!', 'Ein Auto ist in die Luft geflogen!']);
    // Umgebung
    this.area(p, HEALTH.explosionRadius, 0.9, false);
    for (const o of this.traffic.all) if (o !== c && o.kind !== 'player' && Vector3.Distance(o.pos, p) < 6) { this.launch(o, p, 0.6); this.damage(o, 35); }
    const pc = this.hooks.car(), me = pc ? pc.pos : this.player.position, dm = Vector3.Distance(me, p);
    if (dm < HEALTH.explosionRadius) {
      const k = 1 - dm / HEALTH.explosionRadius; this.hurt(HEALTH.explosion * k + 5, p);
      if (!pc) { const d = me.subtract(p); d.y = 0; d.normalize(); this.player.knock(new Vector3(d.x * 9 * k, 6 * k + 2, d.z * 9 * k), 1.2); }
    }
  }
  private unwreck(w: Wreck) {
    if (!w.car.root.isDisposed()) for (const [m, mat] of w.mats) if (!m.isDisposed()) m.material = mat;
    this.wrecks.splice(this.wrecks.indexOf(w), 1); this.carHp.delete(w.car);
  }
  private updateFlights(dt: number) {
    for (const f of this.flights) {
      const c = f.car; if (c.root.isDisposed()) { f.settle = 99; continue; }
      const gy = this.ground(c.pos.x, c.pos.z);
      if (f.rest) { // nach der Landung: in Ruhelage drehen
        f.settle += dt; Quaternion.SlerpToRef(f.rot, f.rest, Math.min(1, dt * 8), f.rot);
        c.pos.y += (gy - c.pos.y) * Math.min(1, dt * 10);
        if (f.settle > 0.5) { f.rot.copyFrom(f.rest); f.settle = 99; }
      } else {
        const v0 = f.vel.y; f.vel.y -= 20 * dt;
        const step = new Vector3(f.vel.x * dt, (v0 + f.vel.y) / 2 * dt, f.vel.z * dt);
        // Wand: zurückprallen
        const hor = new Vector3(step.x, 0, step.z), L = hor.length();
        if (L > 1e-4) { const hit = this.rays.cast(c.pos.add(new Vector3(0, 0.9, 0)), hor.scale(1 / L), L + c.halfW, this.solid); if (hit) { f.vel.x *= -0.3; f.vel.z *= -0.3; step.x = 0; step.z = 0; audio.play('aufprall_leicht', c.pos); this.zap.sparks(hit.point, 10); } }
        c.pos.addInPlace(step);
        const w = f.ang.scale(dt); f.rot = Quaternion.FromEulerAngles(w.x, w.y, w.z).multiply(f.rot); f.ang.scaleInPlace(Math.exp(-dt * 0.4));
        // Menschen im Weg werden mitgerissen
        if (Math.hypot(f.vel.x, f.vel.z) > 3) for (const q of this.people.list) if (q.root.isEnabled() && q.state !== 'down' && q.state !== 'up' && Vector3.Distance(q.pos, c.pos) < c.halfW + 1) this.people.blast(q, c.pos, 0.4, ZAP.personPush, ZAP.personLift, false);
        if (c.pos.y <= gy && f.vel.y < 0) {
          c.pos.y = gy;
          if (f.vel.y < -4) { audio.play(-f.vel.y > 9 ? 'aufprall_schwer' : 'aufprall_leicht', c.pos); this.zap.dust(c.pos, 18); this.zap.sparks(c.pos.add(new Vector3(0, 0.2, 0)), 12); f.vel.set(f.vel.x * 0.5, -f.vel.y * 0.3, f.vel.z * 0.5); f.ang.scaleInPlace(0.5);  }
          else {
            // Ruhelage: auf den Rädern oder auf dem Dach (je nachdem, wie es liegt), Blickrichtung behalten
            f.rest = this.restPose(f.rot); f.vel.setAll(0); f.ang.setAll(0);
          }
        }
      }
      c.root.position.copyFrom(c.pos); c.root.rotationQuaternion = f.rot.clone();
      const e = f.rot.toEulerAngles(); if (f.rest) c.yaw = e.y;
      const wr = this.wrecks.find(x => x.car === c); if (wr) wr.rot.copyFrom(f.rot);
    }
    for (const f of this.flights.filter(f => f.settle >= 99)) {
      const c = f.car; this.flights.splice(this.flights.indexOf(f), 1);
      if (c.root.isDisposed()) continue;
      const wrecked = this.wrecks.some(w => w.car === c);
      const upright = this.isUpright(f.rot);
      if (!wrecked && upright) { c.root.rotationQuaternion = Quaternion.FromEulerAngles(0, c.yaw, 0); c.stalled = Math.min(c.stalled, 3); }
      else if (!wrecked) { this.wrecks.push({ car: c, mats: new Map(), rot: f.rot.clone() }); c.stalled = 1e9; } // auf dem Dach: bleibt liegen
    }
  }
  private isUpright(q: Quaternion) { const v = new Vector3(); Vector3.Up().rotateByQuaternionToRef(q, v); return v.y > 0; }
  private restPose(q: Quaternion) {
    const fw = new Vector3(); Vector3.Forward().rotateByQuaternionToRef(q, fw);
    const yaw = Math.atan2(fw.x, fw.z) || 0;
    return this.isUpright(q) ? Quaternion.FromEulerAngles(0, yaw, 0) : Quaternion.FromEulerAngles(0, yaw, Math.PI);
  }

  // ---------- Blëtz wird getroffen ----------
  /** Schaden an Blëtz (von Position from) */
  hurt(n: number, from?: Vector3) {
    if (this.koT > 0) return;
    void from;
    this.hp = Math.max(0, this.hp - n); this.hurtT = 0; this.stats.playerHits++; this.onHurt?.(Math.min(1, n / 30));
    audio.play('treffer_zisch', this.player.position, { vol: 0.6 }); audio.play('knurren', this.player.position, { vol: 0.7 });
    if (this.hp <= 0) {
      this.koT = HEALTH.ko; this.stats.kos++; this.player.ko = true; this.player.stun = HEALTH.ko;
      this.hooks.say(['K.O.!', 'K.o.!'], true); audio.play('umfallen', this.player.position); audio.play('knurren', this.player.position, { rate: 0.8 });
    }
  }
  /** nach dem K.o.: volle Lebensenergie */
  revive() { this.hp = HEALTH.max; this.koT = 0; this.energy = Math.max(this.energy, 40); this.player.ko = false; }
  /** Elektroschocker eines Polizisten */
  tased(from: Vector3) {
    if (this.hitCd > 0 || this.koT > 0) return; this.hitCd = 1.6; // kurz geschützt: zwei Polizisten betäuben nicht im Dauertakt
    this.hurt(HEALTH.taser, from); const d = this.player.position.subtract(from); d.y = 0; d.normalize(); this.player.knock(d.scale(2).add(new Vector3(0, 2, 0)), 0.6); }
  private checkPlayerHits(myCar: Car | null) {
    if (myCar || this.hitCd > 0 || this.koT > 0) return;
    const p = this.player.position;
    for (const c of this.traffic.all) {
      if (c.kind === 'player') continue;
      const fl = this.flights.find(f => f.car === c), v = fl ? fl.vel.length() : Math.abs(c.speed); if (v < 5) continue;
      const dx = p.x - c.pos.x, dz = p.z - c.pos.z, f = c.fwd;
      if (Math.abs(p.y - 0.8 - c.pos.y) > 2 || Math.abs(dx * f.x + dz * f.z) > c.halfLen + 0.4 || Math.abs(dx * f.z - dz * f.x) > c.halfW + 0.4) continue;
      // erwischt: wegschleudern, Schaden nach Tempo
      const dir = fl ? new Vector3(fl.vel.x, 0, fl.vel.z) : f.scale(Math.sign(c.speed) || 1); dir.normalize();
      const side = new Vector3(dx, 0, dz); if (side.lengthSquared() > 1e-4) side.normalize();
      this.player.knock(dir.scale(v * 0.7).add(side.scale(3)).add(new Vector3(0, 4 + v * 0.15, 0)), 1.2);
      this.hurt(Math.min(60, v * HEALTH.carHit), c.pos); this.hitCd = 1.2;
      this.zap.dust(p.add(new Vector3(0, -0.8, 0)), 12);
      break;
    }
  }
}

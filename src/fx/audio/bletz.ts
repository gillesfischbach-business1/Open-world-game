/**
 * Klänge von Blëtz und den Menschen: Schritte je Untergrund (Strahl nach unten + OSM-Flächen), Sprung/Landung aus der
 * senkrechten Geschwindigkeit, Brüllen beim Sprint-Start, Knistern beim Aufladen, Blitz/Donner, Reaktionen der Passanten.
 * Liest nur öffentliche Werte der Spielfigur – keine Änderungen an player.ts nötig.
 */
import { PhysicsRaycastResult, Vector3, type Scene, type TransformNode } from '@babylonjs/core';
import { STEP, type Surface } from './names';
import { audio, type AudioSystem, type LoopProxy } from './system';
import type { Vec } from './mixer';

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
type Flat = number[];
const pip = (x: number, z: number, f: Flat) => { let c = false; for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) { const xi = f[i], zi = f[i + 1], xj = f[j], zj = f[j + 1]; if (((zi > z) !== (zj > z)) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };

/** Untergrund unter einem Punkt: Physik-Strahl (Straße/Gehweg/Platz = Asphalt) + OSM-Flächen auf dem Gelände */
export class SurfaceProbe {
  private res = new PhysicsRaycastResult(); private to = new Vector3();
  private areas: Array<{ s: Surface; f: Flat; b: [number, number, number, number] }> = [];
  constructor(private scene: Scene, areas: Record<string, Flat[]>, private indoor?: (x: number, z: number) => boolean) {
    const kind: Record<string, Surface> = { grass: 'gras', meadow: 'gras', park: 'gras', scrub: 'gras', wood: 'gras', garden: 'gras', pitch: 'gras', playground: 'kies',
      construction: 'kies', farmyard: 'kies', railway: 'kies', rock: 'kies' };
    for (const [k, list] of Object.entries(areas)) { const s = kind[k]; if (!s) continue; for (const f of list) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < f.length; i += 2) { x0 = Math.min(x0, f[i]); x1 = Math.max(x1, f[i]); z0 = Math.min(z0, f[i + 1]); z1 = Math.max(z1, f[i + 1]); } this.areas.push({ s, f, b: [x0, z0, x1, z1] }); } }
  }
  at(p: Vec): Surface {
    if (this.indoor?.(p.x, p.z)) return 'innen';
    const pe = this.scene.getPhysicsEngine(); let name = '';
    if (pe) {
      const from = new Vector3(p.x, p.y + 0.3, p.z); this.to.set(p.x, p.y - 2.5, p.z); this.res.reset(from, this.to);
      (pe as unknown as { raycastToRef(a: Vector3, b: Vector3, r: PhysicsRaycastResult): void }).raycastToRef(from, this.to, this.res);
      if (this.res.hasHit) name = (this.res.body?.transformNode as TransformNode | undefined)?.name ?? '';
    }
    if (name && name !== 'gelaende') return /schiene|gravel|sand|mud/.test(name) ? 'kies' : 'asphalt'; // Straßen, Gehwege, Plätze, Brücken, Dächer
    for (const a of this.areas) if (p.x >= a.b[0] && p.x <= a.b[2] && p.z >= a.b[1] && p.z <= a.b[3] && pip(p.x, p.z, a.f)) return a.s;
    return name === 'gelaende' ? 'gras' : 'asphalt';
  }
}

export interface HeroFrame { pos: Vec; speed: number; vy: number; sprint: boolean; driving: boolean; charge: number }

export class BletzAudio {
  private dist = 0; private last: Vec | null = null; private vy = 0; private air = 0; private roarCd = 0; private sprintWas = false;
  private crackle: LoopProxy; private chargeWas = 100; surface: Surface = 'asphalt';
  /** Zähler (Tests/Fehlersuche) */ counts = { steps: 0, jumps: 0, lands: 0, roars: 0 };
  constructor(private probe: SurfaceProbe | null, private sys: AudioSystem = audio) { this.crackle = sys.loop('knistern', { pos: { x: 0, y: 0, z: 0 }, ref: 4 }); }

  update(dt: number, f: HeroFrame) {
    const s = this.sys; this.roarCd -= dt;
    if (f.driving) { this.crackle.set(0); this.last = null; this.sprintWas = false; return; }
    const p = f.pos, feet = { x: p.x, y: p.y - 0.8, z: p.z };
    // Sprung / Landung aus der senkrechten Geschwindigkeit
    if (f.vy > 3.5 && this.vy < 1.5 && this.air <= 0) { s.play('sprung', feet, { vol: 0.8 }); this.counts.jumps++; this.air = 0.15; }
    if (f.vy < -1) this.air = Math.max(this.air, 0.15); else this.air -= dt;
    if (this.vy < -4.5 && f.vy > -1.0) { const hard = clamp((-this.vy - 4) / 8); s.play('landung', feet, { vol: 0.45 + hard * 0.7, rate: 1 - hard * 0.12 }); this.step(feet, 0.7, true); this.counts.lands++; this.dist = 0; }
    this.vy = f.vy;
    // Schritte: nach zurückgelegter Strecke (Pfoten: weicher, tiefer als Schuhe)
    if (this.last && Math.abs(f.vy) < 2) {
      this.dist += Math.hypot(p.x - this.last.x, p.z - this.last.z);
      const stride = 0.95 + Math.abs(f.speed) * 0.13;
      if (this.dist > stride && Math.abs(f.speed) > 0.6) { this.dist = 0; this.step(feet, clamp(0.35 + Math.abs(f.speed) / 9), false); }
    }
    this.last = { x: p.x, y: p.y, z: p.z }; // Babylon-Vector3 nicht spreizen (Getter, _x)
    // Sprint-Start: Löwe brüllt (nicht jedes Mal)
    if (f.sprint && !this.sprintWas && Math.abs(f.speed) > 2 && this.roarCd <= 0 && Math.random() < 0.6) this.roar(p, 0.7);
    this.sprintWas = f.sprint;
    // Knistern beim Aufladen (Energie unter 100 und steigend) – lauter, je leerer
    const charging = f.charge < 99.5 && f.charge >= this.chargeWas; this.chargeWas = f.charge;
    this.crackle.setPos(p); this.crackle.set(charging ? 0.25 + 0.6 * (1 - f.charge / 100) : 0, 1 + (1 - f.charge / 100) * 0.15, 0.15);
  }
  /** ein Schritt (auch für andere Figuren nutzbar) */
  step(pos: Vec, vol: number, heavy: boolean) {
    const surf = this.probe ? this.probe.at({ x: pos.x, y: pos.y + 0.8, z: pos.z }) : 'asphalt'; this.surface = surf;
    this.sys.play(STEP[surf], pos, { vol, rate: heavy ? 0.8 : 0.88 }); this.counts.steps++;
  }
  roar(pos: Vec, vol = 1) { if (this.roarCd > 0) return; this.sys.play('bruellen', pos, { vol }); this.roarCd = 7; this.counts.roars++; }
  /** ZAP: Blitz von from, Treffer bei hit (oder null) */
  zap(from: Vec, hit: Vec | null) {
    const s = this.sys; s.play('blitz_zap', from);
    if (hit) { s.play('treffer_zisch', hit, { delay: 0.04 }); s.play('donner_nah', hit, { vol: 0.45, delay: 0.06 }); }
    if (Math.random() < 0.35) this.roar(from, 0.8);
  }
  /** großer Donnerblitz am Ort pos: Brüllen, Knall (nah) bzw. Grollen (fern) mit Schall-Laufzeit, Ducking */
  donnerblitz(pos: Vec, roar = true) {
    const s = this.sys, L = s.listenerPos, d = Math.hypot(pos.x - L.x, pos.y - L.y, pos.z - L.z), delay = d / 343;
    if (roar) this.roar(pos, 1);
    if (d < 160) s.play('donner_nah', pos, { delay, vol: 1 });
    if (d > 60) s.play('donner_fern', pos, { delay: delay + 0.05, vol: clamp((d - 60) / 150, 0.3, 1) });
    s.play('blitz_zap', pos, { vol: 0.9 });
    s.duck(0.55, 1.8);
  }
}

/** Reaktionen der Menschen (Ausruf, Umfallen, Menge erschrickt) und Schritte von Passanten in der Nähe */
export class PeopleAudio {
  private crowdCd = 0; private stepT = new Map<object, number>();
  constructor(private sys: AudioSystem = audio) {}
  /** Person wird umgeworfen (Blitz, Auto) */
  knock(pos: Vec, nearby: number) {
    const s = this.sys, head = { x: pos.x, y: pos.y + 1.5, z: pos.z };
    s.play(Math.random() < 0.3 ? 'schrei' : 'ausruf', head);
    s.play('umfallen', pos, { delay: 0.35 + Math.random() * 0.2 });
    if (nearby >= 3 && this.crowdCd <= 0) { s.play('menge_schreck', head, { delay: 0.25 }); this.crowdCd = 8; }
  }
  /** jedes Bild: gehende Passanten in der Nähe machen leise Schritte (höchstens 2, Handy 1) */
  update(dt: number, walkers: Array<{ id: object; pos: Vec; speed: number }>, listener: Vec) {
    this.crowdCd -= dt;
    const n = this.sys.mobile ? 1 : 2;
    const near = walkers.map(w => [w, Math.hypot(w.pos.x - listener.x, w.pos.z - listener.z)] as const).filter(w => w[1] < 12 && w[0].speed > 0.5).sort((a, b) => a[1] - b[1]).slice(0, n);
    for (const [w] of near) {
      const t = (this.stepT.get(w.id) ?? Math.random() * 0.5) - dt;
      if (t <= 0) { this.sys.play(STEP.asphalt, w.pos, { vol: 0.35, rate: 1.05 }); this.stepT.set(w.id, 0.75 / Math.max(0.8, w.speed)); } else this.stepT.set(w.id, t);
    }
    if (this.stepT.size > 50) this.stepT.clear();
  }
}

/**
 * Sammelobjekte: Farbtropfen (6 je Farbe), Münzen, Auftragsgegenstände.
 * Alle Objekte einer Art teilen ein Netz (Thin-Instances). Sie schweben, drehen sich und leuchten.
 */
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { Geo, hex } from '../render/geo';
import type { Look } from '../render/toon';
import { COLORS, COLOR_ORDER, type ColorId } from './colors';
import { DISTRICTS, groundAt, heightAt, isWater, rng, roadDist, riverX, RIVER_W, WORLD } from '../world/layout';
import { occupied } from '../world/collide';

export interface Pickup { id: string; kind: 'tropfen' | 'muenze' | 'auftrag'; tag: string; color?: ColorId; x: number; y: number; z: number; hidden?: ColorId; active: boolean }

function dropGeo() { const g = new Geo(); g.sphere(0, 0, 0, 0.32, [1, 1, 1, 1], 8, 6); g.cyl(0, 0.1, 0, 0.26, 0.45, 8, [1, 1, 1, 1], 0.0); return g; }
function coinGeo() { const g = new Geo(); g.at(0, 0, 0, 0); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, b = (i + 1) / 10 * Math.PI * 2; g.quad([Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.04], [Math.cos(b) * 0.3, Math.sin(b) * 0.3, -0.04], [Math.cos(b) * 0.3, Math.sin(b) * 0.3, 0.04], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.04], [1, 1, 1, 1]); g.poly([[0, 0, 0.04], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.04], [Math.cos(b) * 0.3, Math.sin(b) * 0.3, 0.04]], [1, 1, 1, 1]); g.poly([[0, 0, -0.04], [Math.cos(b) * 0.3, Math.sin(b) * 0.3, -0.04], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, -0.04]], [1, 1, 1, 1]); } return g; }
function itemGeo() { const g = new Geo(); g.box(0, -0.3, 0, 0.6, 0.6, 0.6, [1, 1, 1, 1]); g.box(0, -0.02, 0, 0.64, 0.08, 0.64, hex('#ffffff', 0)); return g; }
function beamGeo() { const g = new Geo(); g.cyl(0, 0, 0, 0.08, 1, 6, [1, 1, 1, 1], 0.08, false); return g; }
function diamondGeo() { const g = new Geo(); for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2, b = (i + 1) / 4 * Math.PI * 2; const p = (t: number): [number, number, number] => [Math.cos(t) * 0.25, 0, Math.sin(t) * 0.25]; g.poly([[0, 0.45, 0], p(a), p(b)].reverse() as [number, number, number][], [1, 1, 1, 1]); g.poly([[0, -0.45, 0], p(b), p(a)].reverse() as [number, number, number][], [1, 1, 1, 1]); } return g; }

/** Auftragsgegenstände nie ins Wasser oder in Hindernisse legen: ans Ufer bzw. zur nächsten freien Stelle schieben */
function safeSpot(x: number, z: number): [number, number] {
  if (isWater(x, z)) { const rx = riverX(z), side = x < rx ? -1 : 1; x = rx + side * (RIVER_W / 2 + 4); }
  if (!occupied(x, z, 1) && !isWater(x, z)) return [x, z];
  for (let r = 1.5; r < 12; r += 1.5) for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
    if (!occupied(nx, nz, 1) && !isWater(nx, nz)) return [nx, nz];
  }
  return [x, z];
}

class Inst {
  mesh: Mesh; m: Float32Array; c: Float32Array; n = 0; private t = new Matrix(); private r = new Matrix();
  constructor(g: Geo, name: string, scene: Scene, mat: import('@babylonjs/core/Materials/shaderMaterial').ShaderMaterial, cap: number) {
    this.mesh = g.build(name, scene); this.mesh.material = mat; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.isPickable = false;
    this.m = new Float32Array(cap * 16); this.c = new Float32Array(cap * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.m, 16, false); this.mesh.thinInstanceSetBuffer('iColor', this.c, 4, false); this.mesh.thinInstanceCount = 0;
  }
  begin() { this.n = 0; }
  add(x: number, y: number, z: number, yaw: number, s: number, col: [number, number, number], sy = s, glow = -1) {
    if ((this.n + 1) * 16 > this.m.length) return;
    Matrix.ScalingToRef(s, sy, s, this.t); Matrix.RotationYToRef(yaw, this.r); this.t.multiplyToRef(this.r, this.t); this.t.setTranslationFromFloats(x, y, z);
    this.t.copyToArray(this.m, this.n * 16); this.c.set([col[0], col[1], col[2], glow], this.n * 4); this.n++;
  }
  end() { this.mesh.thinInstanceCount = this.n; if (this.n) { this.mesh.thinInstanceBufferUpdated('matrix'); this.mesh.thinInstanceBufferUpdated('iColor'); } }
}

const TAG_COL: Record<string, string> = { zutat: '#d98a3a', wasser: '#5ac8ff', fake: '#ff3355', muell: '#9aa0a8', oud: '#b06bff', pflanzstelle: '#4fd67a', 'start-tropfen': '#3fa4ff' };

export class Pickups {
  list: Pickup[] = []; private drops: Inst; private coins: Inst; private items: Inst; private beams: Inst; marks: Inst;
  constructor(scene: Scene, look: Look, picked: Set<string>) {
    const mat = look.toon('sammeln', true);
    this.drops = new Inst(dropGeo(), 'tropfen', scene, mat, 64); this.coins = new Inst(coinGeo(), 'muenzen', scene, mat, 128);
    this.items = new Inst(itemGeo(), 'gegenstaende', scene, mat, 32); this.beams = new Inst(beamGeo(), 'strahlen', scene, mat, 64); this.marks = new Inst(diamondGeo(), 'marker', scene, mat, 32);
    // Farbtropfen: 6 je Farbe im passenden Bezirk, Münzen überall
    const r = rng(99);
    for (const c of COLOR_ORDER) {
      const d = DISTRICTS.find(x => x.id === c)!; let n = 0, tries = 0;
      while (n < 6 && tries++ < 500) {
        const a = r() * Math.PI * 2, rr = 15 + r() * d.r * 0.8, x = d.x + Math.cos(a) * rr, z = d.z + Math.sin(a) * rr;
        if (Math.abs(x) > WORLD - 10 || Math.abs(z) > WORLD - 10 || isWater(x, z) || occupied(x, z, 1.5)) continue;
        const id = `t-${c}-${n}`; n++;
        if (!picked.has(id)) this.list.push({ id, kind: 'tropfen', tag: 'tropfen', color: c, x, y: heightAt(x, z) + 1.1, z, active: true });
      }
    }
    let k = 0, tries = 0;
    while (k < 90 && tries++ < 3000) {
      const x = (r() * 2 - 1) * (WORLD - 15), z = (r() * 2 - 1) * (WORLD - 15);
      if (isWater(x, z) || occupied(x, z, 1) || roadDist(x, z).d > 14) continue;
      const id = `m-${k}`; k++;
      if (!picked.has(id)) this.list.push({ id, kind: 'muenze', tag: 'muenze', x, y: groundAt(x, z) + 0.8, z, active: true });
    }
  }
  /** Auftragsgegenstände für einen aktiven Schritt erzeugen */
  spawnQuest(qid: string, tag: string, spots: [number, number][], hidden: ColorId | undefined, picked: Set<string>, revealed: Set<string>) {
    spots.forEach(([x0, z0], i) => {
      const [x, z] = safeSpot(x0, z0), id = `${qid}-${tag}-${i}`;
      if (picked.has(id) || this.list.some(p => p.id === id)) return;
      this.list.push({ id, kind: tag === 'start-tropfen' ? 'tropfen' : 'auftrag', tag, color: tag === 'start-tropfen' ? 'blau' : undefined, x, y: groundAt(x, z) + 0.9, z, hidden: revealed.has(id) ? undefined : hidden, active: true });
    });
  }
  clearQuest(qid: string) { this.list = this.list.filter(p => !p.id.startsWith(qid + '-')); }
  /** Versteckte Gegenstände in Reichweite eines Farbpulses sichtbar machen */
  reveal(color: ColorId, x: number, z: number, r: number, revealed: Set<string>) {
    let n = 0; for (const p of this.list) if (p.hidden === color && Math.hypot(p.x - x, p.z - z) < r) { p.hidden = undefined; revealed.add(p.id); n++; }
    return n;
  }
  nearest(x: number, z: number, filter: (p: Pickup) => boolean) {
    let best: Pickup | null = null, bd = Infinity;
    for (const p of this.list) if (p.active && !p.hidden && filter(p)) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
    return best ? { p: best, d: bd } : null;
  }
  /** Was in Reichweite ist, wird eingesammelt */
  collect(x: number, y: number, z: number, r: number, onGet: (p: Pickup) => boolean) {
    for (const p of this.list) if (p.active && !p.hidden && Math.hypot(p.x - x, p.z - z) < r && Math.abs(p.y - y - 0.8) < 3) { if (onGet(p)) p.active = false; }
    this.list = this.list.filter(p => p.active);
  }
  update(time: number, camX: number, camZ: number, view: number, markers: { x: number; y: number; z: number; col: string }[]) {
    this.drops.begin(); this.coins.begin(); this.items.begin(); this.beams.begin(); this.marks.begin();
    for (const p of this.list) {
      if (p.hidden || Math.hypot(p.x - camX, p.z - camZ) > view) continue;
      const bob = Math.sin(time * 2.5 + p.x) * 0.15;
      if (p.kind === 'tropfen') { const c = COLORS[p.color!].rgb; this.drops.add(p.x, p.y + bob, p.z, time * 1.5, 1, c, 1.25); this.beams.add(p.x, p.y - 1, p.z, 0, 1, c, 14); }
      else if (p.kind === 'muenze') this.coins.add(p.x, p.y + bob, p.z, time * 3 + p.x, 1, [1, 0.82, 0.25], 1, 0);
      else { const h = hex(TAG_COL[p.tag] ?? '#ffffff'); const c: [number, number, number] = [h[0], h[1], h[2]]; if (p.tag === 'pflanzstelle') { this.beams.add(p.x, p.y - 1, p.z, 0, 2, c, 6); this.drops.add(p.x, p.y - 0.6, p.z, 0, 0.7, c, 0.5); } else { this.items.add(p.x, p.y + bob, p.z, time, 1, c); this.beams.add(p.x, p.y - 1, p.z, 0, 1.5, c, 10); } }
    }
    for (const m of markers) { const h = hex(m.col); this.marks.add(m.x, m.y + Math.sin(time * 3) * 0.12, m.z, time * 2, 1, [h[0], h[1], h[2]]); }
    this.drops.end(); this.coins.end(); this.items.end(); this.beams.end(); this.marks.end();
  }
}

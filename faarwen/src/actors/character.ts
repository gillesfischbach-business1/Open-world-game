/**
 * Anime-Figuren aus wenigen geteilten Teilen (Kopf, Haare, Körper, Arme, Hände, Beine).
 * Jedes Teil ist EIN Netz mit Thin-Instances → alle Figuren zusammen kosten nur ~10 Zeichenaufrufe,
 * egal ob 10 oder 60 Menschen unterwegs sind. Die Augen zeichnet der Shader direkt auf den Kopf.
 * Bewegung (Gehen, Laufen, Winken, Stehen) wird pro Bild berechnet – ohne Animationsdateien.
 */
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import { Geo, hex, type RGBA } from '../render/geo';
import type { Look } from '../render/toon';

export type HairStyle = 'kurz' | 'lang' | 'tuch' | 'zopf' | 'noor' | 'glatze';
export interface Look3 { skin: string; hair: string; top: string; pants: string; style: HairStyle; scale?: number; eye?: number }
export interface Char {
  x: number; y: number; z: number; yaw: number; speed: number; phase: number; wave: number; visible: boolean;
  look: Look3; scale: number; id: number; sit?: number;
}

const PARTS = ['kopf', 'kurz', 'lang', 'tuch', 'zopf', 'noor', 'koerper', 'arm', 'hand', 'bein', 'rock'] as const;
type Part = typeof PARTS[number];
const T: RGBA = [1, 1, 1, 1]; // vollständig einfärben

function partGeo(p: Part): Geo {
  const g = new Geo();
  switch (p) {
    case 'kopf': g.sphere(0, 0, 0, 0.3, T, 12, 9); break;
    case 'kurz': // kurze, zackige Anime-Haare
      g.sphere(0, 0.06, -0.03, 0.32, T, 10, 6, 0.95);
      for (let i = 0; i < 7; i++) { const a = -0.9 + i * 0.3; g.poly([[Math.sin(a) * 0.3, 0.2, Math.cos(a) * 0.28], [Math.sin(a + 0.25) * 0.31, 0.12, Math.cos(a + 0.25) * 0.3], [Math.sin(a + 0.12) * 0.34, -0.06, Math.cos(a + 0.12) * 0.3]], T); }
      break;
    case 'lang':
      g.sphere(0, 0.06, -0.03, 0.325, T, 10, 6, 0.95); g.at(0, 0, -0.1); g.cyl(0, -0.6, 0, 0.15, 0.62, 8, T, 0.29, false); g.at(0, 0, 0);
      for (let i = 0; i < 5; i++) { const x = -0.22 + i * 0.11; g.poly([[x - 0.06, 0.22, 0.26], [x + 0.06, 0.22, 0.26], [x, 0.0, 0.31]], T); }
      break;
    case 'zopf':
      g.sphere(0, 0.06, -0.03, 0.32, T, 10, 6, 0.95); g.sphere(0, 0.12, -0.36, 0.14, T, 7, 5); g.cyl(0, -0.45, -0.38, 0.07, 0.55, 6, T, 0.1);
      for (let i = 0; i < 5; i++) { const x = -0.2 + i * 0.1; g.poly([[x - 0.06, 0.22, 0.26], [x + 0.06, 0.22, 0.26], [x, 0.03, 0.31]], T); }
      break;
    case 'tuch': // Kopftuch, Gesicht frei
      g.sphere(0, 0.04, -0.05, 0.345, T, 10, 7, 1.02); g.cyl(0, -0.55, -0.02, 0.36, 0.42, 10, T, 0.3, false);
      break;
    case 'noor': // Hauptfigur: lange Haare mit Prisma-Spange
      g.sphere(0, 0.06, -0.03, 0.33, T, 10, 6, 0.95); g.at(0, 0, -0.12); g.cyl(0, -0.85, 0, 0.12, 0.9, 8, T, 0.3, false); g.at(0, 0, 0);
      for (let i = 0; i < 6; i++) { const x = -0.25 + i * 0.1; g.poly([[x - 0.06, 0.24, 0.26], [x + 0.06, 0.24, 0.26], [x + 0.02, -0.02, 0.31]], T); }
      g.poly([[0.3, 0.14, 0.05], [0.36, 0.26, 0.0], [0.4, 0.1, -0.04]], hex('#ff6bd5', 0)); g.poly([[0.3, 0.14, 0.05], [0.4, 0.1, -0.04], [0.33, 0.02, 0.06]], hex('#6bdcff', 0));
      break;
    case 'koerper': g.cyl(0, 0, 0, 0.2, 0.58, 8, T, 0.25); g.cyl(0, 0.5, 0, 0.25, 0.1, 8, T, 0.1); g.cyl(0, 0.55, 0, 0.07, 0.12, 6, hex('#f1c9a5', 0)); break;
    case 'arm': g.cyl(0, -0.5, 0, 0.06, 0.52, 6, T, 0.075); break;
    case 'hand': g.sphere(0, -0.55, 0, 0.075, T, 6, 4); break;
    case 'bein': g.cyl(0, -0.66, 0, 0.075, 0.68, 6, T, 0.095); g.box(0, -0.75, 0.05, 0.15, 0.12, 0.28, hex('#2a2a32', 0)); break;
    case 'rock': g.cyl(0, -0.45, 0, 0.36, 0.5, 9, T, 0.21); break;
  }
  return g;
}

const BLOB_VS = `precision highp float;
attribute vec3 position;
#include<instancesDeclaration>
uniform mat4 viewProjection; varying vec2 vP;
void main(){
#include<instancesVertex>
  vP = position.xz; gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
}`;
const BLOB_FS = `precision highp float; varying vec2 vP; void main(){ float r = dot(vP, vP); gl_FragColor = vec4(0.05, 0.04, 0.12, 0.32 * clamp(1.0 - r, 0.0, 1.0)); }`;
Effect.ShadersStore.blobVertexShader = BLOB_VS; Effect.ShadersStore.blobFragmentShader = BLOB_FS;

export function blobMaterial(scene: Scene) {
  const m = new ShaderMaterial('schatten', scene, { vertex: 'blob', fragment: 'blob' }, { attributes: ['position'], uniforms: ['world', 'viewProjection'], needAlphaBlending: true });
  m.disableDepthWrite = true; m.backFaceCulling = false; return m;
}
export function discMesh(scene: Scene): Mesh {
  const g = new Geo(); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, b = (i + 1) / 12 * Math.PI * 2; g.poly([[0, 0, 0], [Math.cos(b), 0, Math.sin(b)], [Math.cos(a), 0, Math.sin(a)]], [0, 0, 0, 0]); }
  return g.build('scheibe', scene);
}

export class Crowd {
  chars: Char[] = []; private meshes = new Map<Part, Mesh>(); private mats = new Map<Part, Float32Array>(); private cols = new Map<Part, Float32Array>(); private counts = new Map<Part, number>();
  private blob: Mesh; private blobM: Float32Array;
  private tmpA = new Matrix(); private tmpB = new Matrix(); private root = new Matrix(); private out = new Matrix();
  constructor(scene: Scene, look: Look, private cap = 80, outline = true) {
    const mat = look.toon('figuren', true);
    for (const p of PARTS) {
      const m = partGeo(p).build('teil-' + p, scene); m.material = mat; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
      const n = p === 'arm' || p === 'hand' || p === 'bein' ? cap * 2 : cap;
      const ma = new Float32Array(n * 16), co = new Float32Array(n * 4);
      m.thinInstanceSetBuffer('matrix', ma, 16, false); m.thinInstanceSetBuffer('iColor', co, 4, false); m.thinInstanceCount = 0;
      if (outline) { m.renderOutline = true; m.outlineWidth = 0.012; m.outlineColor = new Color3(0.12, 0.08, 0.16); }
      this.meshes.set(p, m); this.mats.set(p, ma); this.cols.set(p, co);
    }
    this.blob = discMesh(scene); this.blob.material = blobMaterial(scene); this.blob.alwaysSelectAsActiveMesh = true; this.blob.isPickable = false;
    this.blobM = new Float32Array(cap * 16); this.blob.thinInstanceSetBuffer('matrix', this.blobM, 16, false); this.blob.thinInstanceCount = 0;
  }
  add(look: Look3, x = 0, y = 0, z = 0): Char {
    const c: Char = { x, y, z, yaw: 0, speed: 0, phase: Math.random() * 10, wave: 0, visible: true, look, scale: look.scale ?? 1, id: this.chars.length };
    this.chars.push(c); return c;
  }

  private put(p: Part, local: Matrix, col: string | RGBA, face = 0) {
    const n = this.counts.get(p)!, ma = this.mats.get(p)!, co = this.cols.get(p)!;
    if ((n + 1) * 16 > ma.length) return;
    local.multiplyToArray(this.root, ma, n * 16);
    const c = typeof col === 'string' ? hex(col) : col;
    co[n * 4] = c[0]; co[n * 4 + 1] = c[1]; co[n * 4 + 2] = c[2]; co[n * 4 + 3] = face;
    this.counts.set(p, n + 1);
  }
  private seg(px: number, py: number, pz: number, rx: number, rz = 0) {
    Matrix.RotationYawPitchRollToRef(0, rx, rz, this.tmpA); this.tmpA.setTranslationFromFloats(px, py, pz); return this.tmpA;
  }

  /** pro Bild: alle sichtbaren Figuren in die Puffer schreiben */
  update(dt: number, time: number, camX: number, camZ: number, maxDist: number) {
    for (const p of PARTS) this.counts.set(p, 0);
    let nb = 0;
    for (const c of this.chars) {
      if (!c.visible || Math.hypot(c.x - camX, c.z - camZ) > maxDist) continue;
      const run = Math.min(1, c.speed / 5), walk = Math.min(1, c.speed / 1.6);
      c.phase += dt * (c.speed > 0.1 ? 2.2 + c.speed * 1.5 : 0);
      const sw = Math.sin(c.phase) * (0.55 * walk + 0.35 * run), bob = c.speed > 0.1 ? Math.abs(Math.cos(c.phase)) * 0.05 : Math.sin(time * 2 + c.id) * 0.008;
      const sc = c.scale;
      Matrix.ScalingToRef(sc, sc, sc, this.tmpB); Matrix.RotationYToRef(c.yaw, this.tmpA); this.tmpB.multiplyToRef(this.tmpA, this.root);
      this.root.setTranslationFromFloats(c.x, c.y + bob * sc, c.z);
      const L = c.look, sit = c.sit ?? 0;
      const lean = run * 0.18;
      if (sit) { this.put('bein', this.seg(-0.11, 0.5, 0, -1.45), L.pants); this.put('bein', this.seg(0.11, 0.5, 0, -1.45), L.pants); }
      else { this.put('bein', this.seg(-0.11, 0.75, 0, sw), L.pants); this.put('bein', this.seg(0.11, 0.75, 0, -sw), L.pants); }
      const hipY = sit ? 0.5 : 0.75;
      this.put('koerper', this.seg(0, hipY, 0, lean), L.top);
      if (L.style === 'tuch' || L.style === 'zopf') this.put('rock', this.seg(0, hipY + 0.05, 0, 0), L.pants);
      const shY = hipY + 0.5;
      const waveA = c.wave > 0 ? -2.6 + Math.sin(time * 10) * 0.3 : -sw * 0.9;
      this.put('arm', this.seg(-0.27, shY, 0, sw * 0.9 + lean, 0.12), L.top); this.put('hand', this.tmpA, L.skin);
      this.put('arm', this.seg(0.27, shY, 0, waveA + lean, c.wave > 0 ? -0.4 : -0.12), L.top); this.put('hand', this.tmpA, L.skin);
      const head = this.seg(0, shY + 0.36, lean * 0.3, Math.sin(time * 0.7 + c.id) * 0.04, Math.sin(time * 0.5 + c.id * 2) * 0.05);
      this.put('kopf', head, L.skin, 1 + (c.id % 7) * 0.13);
      if (L.style !== 'glatze') this.put(L.style, head, L.hair);
      if (c.wave > 0) c.wave -= dt;
      // Schatten
      if (nb < this.cap) { Matrix.ScalingToRef(0.55 * sc, 1, 0.55 * sc, this.out); this.out.setTranslationFromFloats(c.x, c.y + 0.04, c.z); this.out.copyToArray(this.blobM, nb * 16); nb++; }
    }
    for (const p of PARTS) { const m = this.meshes.get(p)!, n = this.counts.get(p)!; m.thinInstanceCount = n; if (n) { m.thinInstanceBufferUpdated('matrix'); m.thinInstanceBufferUpdated('iColor'); } }
    this.blob.thinInstanceCount = nb; if (nb) this.blob.thinInstanceBufferUpdated('matrix');
  }
  setOutline(on: boolean) { for (const m of this.meshes.values()) m.renderOutline = on; }
}

// Zufällige, vielfältige Menschen
const SKINS = ['#f6d7bf', '#eec3a0', '#d9a37c', '#b9805a', '#8e5b3e', '#6a412c', '#f1cfb4'];
const HAIRS = ['#1a1418', '#3a2418', '#6a3a1e', '#c98a4a', '#e8c66a', '#9a9aa8', '#2a2440', '#a0402a'];
const TOPS = ['#e8e4dc', '#5a6a8a', '#8a5a4a', '#3a3a44', '#b0a090', '#6a7a5a', '#c0b8d0', '#d06a5a', '#4a8aa0', '#e0b050', '#7a5aa0'];
const PANTS = ['#2a3448', '#3a3a3a', '#6a5a4a', '#4a5a7a', '#8a7a6a', '#2a2a2a'];
export function randomLook(r: () => number): Look3 {
  const pk = <T,>(a: T[]) => a[Math.floor(r() * a.length) % a.length];
  const style = pk(['kurz', 'kurz', 'lang', 'tuch', 'zopf', 'glatze', 'kurz', 'lang'] as HairStyle[]);
  return { skin: pk(SKINS), hair: style === 'tuch' ? pk(['#3a5a8a', '#8a2a4a', '#2a6a5a', '#e8dcc8', '#5a3a6a']) : pk(HAIRS), top: pk(TOPS), pants: pk(PANTS), style, scale: 0.92 + r() * 0.16 };
}

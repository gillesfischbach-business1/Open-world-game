/** Effekte: Farbpuls-Welle (leuchtender Ring) und Feuerwerk beim Fest. */
import { Effect } from '@babylonjs/core/Materials/effect';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Constants } from '@babylonjs/core/Engines/constants';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { Geo } from './geo';
import type { Look } from './toon';

Effect.ShadersStore.glowVertexShader = `precision highp float; attribute vec3 position; attribute vec4 color; uniform mat4 worldViewProjection; varying float vA;
void main(){ vA = color.a; gl_Position = worldViewProjection * vec4(position, 1.0); }`;
Effect.ShadersStore.glowFragmentShader = `precision highp float; varying float vA; uniform vec3 uCol; uniform float uAlpha;
void main(){ gl_FragColor = vec4(uCol * (0.6 + vA), uAlpha * (0.3 + 0.7 * vA)); }`;

export class PulseRing {
  private mesh: Mesh; private mat: ShaderMaterial; private t = 9; private dome: Mesh;
  constructor(scene: Scene) {
    const g = new Geo();
    for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2, b = (i + 1) / 48 * Math.PI * 2; g.quad([Math.cos(a), 0, Math.sin(a)], [Math.cos(b), 0, Math.sin(b)], [Math.cos(b) * 0.82, 0.4, Math.sin(b) * 0.82], [Math.cos(a) * 0.82, 0.4, Math.sin(a) * 0.82], [1, 1, 1, 1]); g.quad([Math.cos(a) * 0.82, 0.4, Math.sin(a) * 0.82], [Math.cos(b) * 0.82, 0.4, Math.sin(b) * 0.82], [Math.cos(b) * 0.6, 0, Math.sin(b) * 0.6], [Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6], [1, 1, 1, 0]); }
    this.mesh = g.build('puls', scene);
    const dg = new Geo(); dg.dome(0, 0, 0, 1, [1, 1, 1, 0], 24, 8); this.dome = dg.build('pulskuppel', scene);
    this.mat = new ShaderMaterial('glow', scene, { vertex: 'glow', fragment: 'glow' }, { attributes: ['position', 'color'], uniforms: ['worldViewProjection', 'uCol', 'uAlpha'], needAlphaBlending: true });
    this.mat.backFaceCulling = false; this.mat.disableDepthWrite = true; this.mat.alphaMode = Constants.ALPHA_ADD;
    this.mesh.material = this.mat; this.dome.material = this.mat; this.mesh.setEnabled(false); this.dome.setEnabled(false); this.mesh.isPickable = this.dome.isPickable = false;
  }
  fire(x: number, y: number, z: number, rgb: [number, number, number]) { this.t = 0; this.mesh.position.set(x, y, z); this.dome.position.set(x, y, z); this.mat.setColor3('uCol', new Color3(...rgb)); this.mesh.setEnabled(true); this.dome.setEnabled(true); }
  update(dt: number, radius = 22) {
    if (this.t > 1.4) return; this.t += dt;
    const k = Math.min(1, this.t / 1.2), r = 1 + (radius - 1) * (1 - Math.pow(1 - k, 3));
    this.mesh.scaling.set(r, 1 + k * 2, r); this.dome.scaling.set(r * 0.98, r * 0.35, r * 0.98);
    this.mat.setFloat('uAlpha', (1 - k) * 0.9);
    if (this.t > 1.4) { this.mesh.setEnabled(false); this.dome.setEnabled(false); }
  }
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; col: [number, number, number] }
export class Fireworks {
  private mesh: Mesh; private m: Float32Array; private c: Float32Array; private sparks: Spark[] = []; private tm = new Matrix(); active = false; private timer = 0;
  constructor(scene: Scene, look: Look, private onBoom: () => void) {
    const g = new Geo(); g.sphere(0, 0, 0, 0.25, [1, 1, 1, 1], 5, 3);
    this.mesh = g.build('funken', scene); this.mesh.material = look.toon('funken', true); this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.isPickable = false;
    this.m = new Float32Array(600 * 16); this.c = new Float32Array(600 * 4);
    this.mesh.thinInstanceSetBuffer('matrix', this.m, 16, false); this.mesh.thinInstanceSetBuffer('iColor', this.c, 4, false); this.mesh.thinInstanceCount = 0;
  }
  burst(x: number, y: number, z: number) {
    const cols: [number, number, number][] = [[1, 0.3, 0.37], [1, 0.6, 0.24], [1, 0.85, 0.23], [0.31, 0.84, 0.48], [0.25, 0.64, 1], [0.69, 0.42, 1]];
    const col = cols[Math.floor(Math.random() * 6)];
    for (let i = 0; i < 70 && this.sparks.length < 600; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u), v = 12 + Math.random() * 4;
      this.sparks.push({ x, y, z, vx: Math.cos(a) * s * v, vy: u * v, vz: Math.sin(a) * s * v, life: 1.6 + Math.random() * 0.6, col: Math.random() < 0.8 ? col : [1, 1, 1] });
    }
    this.onBoom();
  }
  update(dt: number, cx: number, cy: number, cz: number) {
    if (this.active) { this.timer -= dt; if (this.timer <= 0) { this.timer = 0.5 + Math.random() * 0.9; this.burst(cx + (Math.random() - 0.5) * 60, cy + 35 + Math.random() * 20, cz + (Math.random() - 0.5) * 60); } }
    let n = 0;
    for (const s of this.sparks) {
      s.life -= dt; s.vy -= 6 * dt; s.vx *= 1 - dt * 1.2; s.vy *= 1 - dt * 1.2; s.vz *= 1 - dt * 1.2; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      const sc = Math.max(0, Math.min(1, s.life)) * 1.4;
      Matrix.ScalingToRef(sc, sc, sc, this.tm); this.tm.setTranslationFromFloats(s.x, s.y, s.z); this.tm.copyToArray(this.m, n * 16); this.c.set([...s.col, -1], n * 4); n++;
    }
    this.sparks = this.sparks.filter(s => s.life > 0);
    this.mesh.thinInstanceCount = n; if (n) { this.mesh.thinInstanceBufferUpdated('matrix'); this.mesh.thinInstanceBufferUpdated('iColor'); }
  }
}

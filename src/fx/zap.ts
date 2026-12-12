import {
  Mesh, VertexData, StandardMaterial, Color3, Color4, PointLight, Vector3, DynamicTexture, ParticleSystem, MeshBuilder, Constants,
  type Scene, type Camera,
} from '@babylonjs/core';

/** Effekt-Stufe: low/mid = Handy (wenig Partikel, keine Punktlichter), high/ultra = PC */
export interface FxOptions { tier: 'low' | 'mid' | 'high' | 'ultra'; lights: boolean; }
export interface BoltOptions {
  /** Breite des Glühens (m); Kern ≈ 22 % davon */ width?: number; life?: number; branches?: number; jitter?: number;
  /** Farbe des Glühens */ color?: Color3; segments?: number;
}

interface Bolt { a: Vector3; b: Vector3; o: Required<Omit<BoltOptions, 'color'>> & { color: Color3 }; t: number; life: number; flick: number; meshes: Mesh[]; }
interface Ring { m: Mesh; t: number; life: number; r: number; }
interface Ball { m: Mesh; t: number; life: number; size: number; }
interface Burn { fire: ParticleSystem; smoke: ParticleSystem; at: () => Vector3 | null; t: number; }

/**
 * Donnerblitz-Effekte (Team Spielgefühl): gut sichtbar auch auf dem Handy ohne Leuchteffekt (Bloom).
 * - Blitz = kamerazugewandte Bänder (kein Haarröhrchen): breites, weiches Glühen + heller Kern, gezackt, mit Ästen,
 *   flackert (Form wird 2–3× neu gewürfelt). Additiv gemischt: hell auf jedem Hintergrund.
 * - Himmelsblitz, Schockwellen-Ring am Boden, Funken, Staub, Feuerball, Feuer/Rauch auf Wracks, Taser-Draht.
 * Partikelmengen nach Stufe (Handy sparsam); Punktlicht nur, wenn `lights` (ab Stufe high).
 * Bildschirm-Aufhellen meldet `onFlash` an die Oberfläche (HTML-Ebene, kostet auf dem Grafikchip nichts).
 */
export class Zap {
  private glowMat: StandardMaterial; private coreMat: StandardMaterial; private ringMat: StandardMaterial; private ballMat: StandardMaterial;
  private light: PointLight | null = null; private bolts: Bolt[] = []; private rings: Ring[] = []; private balls: Ball[] = []; private burns: Burn[] = [];
  private dot: DynamicTexture; private puff: DynamicTexture;
  private sparkPool: ParticleSystem[] = []; private dustPool: ParticleSystem[] = []; private smokePool: ParticleSystem[] = []; private sp = 0; private dp = 0; private kp = 0;
  /** Partikel-Faktor (low 0,35 · mid 0,6 · high 1) */ readonly k: number;
  onFlash?: (amount: number, color: string) => void;
  /** Zähler für Tests */ stats = { bolts: 0, rings: 0, explosions: 0, burning: 0 };

  constructor(private scene: Scene, private opts: FxOptions = { tier: 'high', lights: true }) {
    this.k = opts.tier === 'low' ? 0.35 : opts.tier === 'mid' ? 0.6 : 1;
    // Querverlauf des Bandes: außen durchsichtig, Mitte voll (u = 0..1)
    const band = new DynamicTexture('blitz_band', { width: 64, height: 4 }, scene, false);
    { const c = band.getContext(), g = c.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.3, 'rgba(255,255,255,0.35)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 4); band.update(); band.hasAlpha = true; band.wrapU = band.wrapV = 0; }
    const add = (name: string, col: Color3, tex: DynamicTexture) => {
      const m = new StandardMaterial(name, scene); m.disableLighting = true; m.emissiveColor = col; m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black();
      m.opacityTexture = tex; m.alphaMode = Constants.ALPHA_ADD; m.disableDepthWrite = true; m.backFaceCulling = false; m.fogEnabled = false; return m;
    };
    this.glowMat = add('blitz_gluehen', new Color3(0.45, 0.72, 1.0), band);
    const coreTex = new DynamicTexture('blitz_kernband', { width: 64, height: 4 }, scene, false);
    { const c = coreTex.getContext(), g = c.createLinearGradient(0, 0, 64, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.2, 'rgba(255,255,255,0.9)'); g.addColorStop(0.8, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 64, 4); coreTex.update(); coreTex.hasAlpha = true; }
    this.coreMat = add('blitz_kern', new Color3(1, 1, 1), coreTex);
    // Schockwellen-Ring: heller Rand, innen leer
    const ring = new DynamicTexture('blitz_ring', { width: 128, height: 128 }, scene, false);
    { const c = ring.getContext(), g = c.createRadialGradient(64, 64, 20, 64, 64, 63);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.62, 'rgba(255,255,255,0.08)'); g.addColorStop(0.86, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128); ring.update(); ring.hasAlpha = true; }
    this.ringMat = add('blitz_ring', new Color3(0.55, 0.8, 1), ring); this.ringMat.zOffset = -4;
    // weicher Punkt (Funken, Feuerball) und Rauchwolke
    this.dot = new DynamicTexture('funke', { width: 64, height: 64 }, scene, false);
    { const c = this.dot.getContext(), g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); this.dot.update(); this.dot.hasAlpha = true; }
    this.puff = new DynamicTexture('rauch', { width: 64, height: 64 }, scene, false);
    { const c = this.puff.getContext(); for (let i = 0; i < 7; i++) { const x = 20 + (i * 37) % 26, y = 20 + (i * 53) % 26, g = c.createRadialGradient(x, y, 0, x, y, 20); g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); } this.puff.update(); this.puff.hasAlpha = true; }
    this.ballMat = add('feuerball', new Color3(1, 0.55, 0.15), this.dot);
    if (opts.lights) { this.light = new PointLight('blitzlicht', new Vector3(), scene); this.light.diffuse = new Color3(0.6, 0.8, 1); this.light.intensity = 0; this.light.range = 22; }
    for (let i = 0; i < 3; i++) { this.sparkPool.push(this.sparkSystem()); this.dustPool.push(this.dustSystem()); this.smokePool.push(this.smokeSystem(Math.round(60 * this.k), true)); }
  }

  // ---------- Partikelsysteme (wiederverwendet; nur Ausbrüche über manualEmitCount) ----------
  private base(name: string, cap: number, tex: DynamicTexture) {
    const ps = new ParticleSystem(name, Math.max(8, cap), this.scene); ps.particleTexture = tex; ps.emitter = new Vector3(0, -999, 0);
    ps.manualEmitCount = 0; ps.updateSpeed = 1 / 60; ps.isLocal = false; ps.start(); return ps;
  }
  private sparkSystem() {
    const ps = this.base('funken', Math.round(160 * this.k), this.dot);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD; ps.color1 = new Color4(1, 1, 1, 1); ps.color2 = new Color4(0.55, 0.8, 1, 1); ps.colorDead = new Color4(0.2, 0.4, 1, 0);
    ps.minSize = 0.07; ps.maxSize = 0.2; ps.minLifeTime = 0.25; ps.maxLifeTime = 0.6; ps.minEmitPower = 4; ps.maxEmitPower = 11;
    ps.direction1 = new Vector3(-1, 0.4, -1); ps.direction2 = new Vector3(1, 1.6, 1); ps.gravity = new Vector3(0, -14, 0);
    ps.minEmitBox = new Vector3(-0.15, 0, -0.15); ps.maxEmitBox = new Vector3(0.15, 0.3, 0.15); return ps;
  }
  private dustSystem() {
    const ps = this.base('staub', Math.round(70 * this.k), this.puff);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD; ps.color1 = new Color4(0.78, 0.72, 0.62, 0.7); ps.color2 = new Color4(0.6, 0.56, 0.5, 0.6); ps.colorDead = new Color4(0.6, 0.56, 0.5, 0);
    ps.minSize = 0.4; ps.maxSize = 1.0; ps.minLifeTime = 0.4; ps.maxLifeTime = 0.9; ps.minEmitPower = 2; ps.maxEmitPower = 5;
    ps.direction1 = new Vector3(-1, 0.05, -1); ps.direction2 = new Vector3(1, 0.4, 1); ps.gravity = new Vector3(0, 1.5, 0);
    ps.minEmitBox = new Vector3(-0.3, 0, -0.3); ps.maxEmitBox = new Vector3(0.3, 0.1, 0.3); return ps;
  }
  private smokeSystem(cap: number, burst = false) {
    const ps = this.base('rauch', cap, this.puff);
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD; ps.color1 = new Color4(0.16, 0.15, 0.15, 0.75); ps.color2 = new Color4(0.3, 0.29, 0.28, 0.6); ps.colorDead = new Color4(0.35, 0.35, 0.35, 0);
    ps.minSize = burst ? 1.2 : 0.8; ps.maxSize = burst ? 3 : 2.2; ps.minLifeTime = burst ? 0.9 : 1.4; ps.maxLifeTime = burst ? 2 : 3; ps.minEmitPower = burst ? 2 : 0.6; ps.maxEmitPower = burst ? 6 : 1.4;
    ps.direction1 = new Vector3(-0.5, 1, -0.5); ps.direction2 = new Vector3(0.5, 2, 0.5); ps.gravity = new Vector3(0, 1.2, 0);
    ps.minAngularSpeed = -0.8; ps.maxAngularSpeed = 0.8; ps.minEmitBox = new Vector3(-0.6, 0, -0.6); ps.maxEmitBox = new Vector3(0.6, 0.4, 0.6);
    if (!burst) { ps.manualEmitCount = -1; ps.emitRate = cap / 2.4; } return ps;
  }
  private fireSystem(cap: number) {
    const ps = this.base('feuer', cap, this.dot);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD; ps.color1 = new Color4(1, 0.75, 0.25, 1); ps.color2 = new Color4(1, 0.4, 0.08, 1); ps.colorDead = new Color4(0.5, 0.05, 0, 0);
    ps.minSize = 0.5; ps.maxSize = 1.3; ps.minLifeTime = 0.3; ps.maxLifeTime = 0.75; ps.minEmitPower = 0.5; ps.maxEmitPower = 1.6;
    ps.direction1 = new Vector3(-0.3, 1.5, -0.3); ps.direction2 = new Vector3(0.3, 3, 0.3); ps.gravity = new Vector3(0, 2, 0);
    ps.minEmitBox = new Vector3(-0.9, 0, -0.9); ps.maxEmitBox = new Vector3(0.9, 0.4, 0.9); ps.manualEmitCount = -1; ps.emitRate = cap / 0.55; return ps;
  }

  // ---------- Blitz-Bänder ----------
  /** gezackte Linie a→b (Mittelpunkt-Verschiebung), Ausschlag ~ jitter × Länge */
  private zig(a: Vector3, b: Vector3, n: number, jitter: number) {
    const L = Vector3.Distance(a, b), pts: Vector3[] = [], amp = Math.min(2.2, L * jitter);
    const d = b.subtract(a).normalize(), s1 = Vector3.Cross(d, Math.abs(d.y) > 0.9 ? Vector3.Right() : Vector3.Up()).normalize(), s2 = Vector3.Cross(d, s1);
    for (let i = 0; i <= n; i++) {
      const f = i / n, env = i === 0 || i === n ? 0 : Math.sin(f * Math.PI) * 0.7 + 0.3;
      pts.push(Vector3.Lerp(a, b, f).addInPlace(s1.scale((Math.random() - 0.5) * 2 * amp * env)).addInPlace(s2.scale((Math.random() - 0.5) * 2 * amp * env)));
    }
    return pts;
  }
  /** Band entlang pts (kamerazugewandt) in die Puffer schreiben */
  private ribbon(pts: Vector3[], w0: number, w1: number, cam: Vector3, P: number[], U: number[], I: number[]) {
    const base = P.length / 3, n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], t = pts[Math.min(n - 1, i + 1)].subtract(pts[Math.max(0, i - 1)]).normalize();
      // Breite: am Anfang schmal (direkt vor der Kamera sonst eine flache Scheibe), in der Mitte voll, zum Ziel hin w1
      const f = i / (n - 1), w = (f < 0.25 ? w0 * (0.25 + 3 * f) : w0 + (w1 - w0) * (f - 0.25) / 0.75) / 2;
      const side = Vector3.Cross(t, cam.subtract(p)).normalize();
      P.push(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      U.push(0, i / (n - 1), 1, i / (n - 1));
      if (i) { const k = base + 2 * i; I.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
  }
  private build(bolt: Bolt) {
    for (const m of bolt.meshes) m.dispose(); bolt.meshes = [];
    const cam = (this.scene.activeCamera as Camera | null)?.globalPosition ?? Vector3.Zero(), o = bolt.o;
    const lines: Array<{ pts: Vector3[]; w: number }> = [];
    const main = this.zig(bolt.a, bolt.b, o.segments, o.jitter); lines.push({ pts: main, w: 1 });
    for (let k = 0; k < o.branches; k++) {
      const i = 1 + Math.floor(Math.random() * (main.length - 3)), from = main[i], dir = main[i + 1].subtract(main[i - 1]).normalize();
      const len = Vector3.Distance(bolt.a, bolt.b) * (0.18 + Math.random() * 0.25);
      const rnd = new Vector3(Math.random() - 0.5, Math.random() - 0.6, Math.random() - 0.5).scale(1.4);
      lines.push({ pts: this.zig(from, from.add(dir.add(rnd).normalize().scale(len)), 5, o.jitter * 1.3), w: 0.5 });
    }
    for (const [mat, scale] of [[this.glowMat, 1], [this.coreMat, 0.32]] as const) {
      const P: number[] = [], U: number[] = [], I: number[] = [];
      for (const l of lines) this.ribbon(l.pts, o.width * scale * l.w, o.width * scale * l.w * (l.w < 1 ? 0.15 : 0.7), cam, P, U, I);
      const m = new Mesh(mat === this.coreMat ? 'blitz_kern' : 'blitz_gluehen', this.scene), vd = new VertexData();
      vd.positions = P; vd.uvs = U; vd.indices = I; vd.applyToMesh(m); m.material = mat; m.isPickable = false; m.alwaysSelectAsActiveMesh = true;
      bolt.meshes.push(m);
    }
  }
  /** Blitz von a nach b */
  fire(a: Vector3, b: Vector3, opt: BoltOptions = {}) {
    const o = { width: opt.width ?? 0.9, life: opt.life ?? 0.32, branches: opt.branches ?? 3, jitter: opt.jitter ?? 0.09, color: opt.color ?? new Color3(0.35, 0.6, 1), segments: opt.segments ?? Math.max(6, Math.min(16, Math.round(Vector3.Distance(a, b) / 0.9))) };
    const bolt: Bolt = { a: a.clone(), b: b.clone(), o, t: o.life, life: o.life, flick: 0.06, meshes: [] };
    this.build(bolt); this.bolts.push(bolt); this.stats.bolts++;
    if (this.light) { this.light.position.copyFrom(b); this.light.intensity = 8; }
    return bolt;
  }
  /** Blitz aus dem Himmel auf p (Wolke ~45 m darüber, leicht seitlich) */
  sky(p: Vector3, power = 1) {
    const top = p.add(new Vector3((Math.random() - 0.5) * 14, 45, (Math.random() - 0.5) * 14));
    this.fire(top, p, { width: 1.6 + power * 1.2, life: 0.42, branches: 5, jitter: 0.06, segments: 18 });
    this.onFlash?.(0.45 + power * 0.35, '#dbe8ff');
  }
  /** Taser-Draht (dünn, gelblich, kurz) */
  taser(a: Vector3, b: Vector3) { this.fire(a, b, { width: 0.28, life: 0.22, branches: 0, jitter: 0.05, segments: 7 }); }
  /** kleine Bögen rund um p (Aufladen), Stärke 0..1 */
  crackle(p: Vector3, level: number) {
    const a = p.add(new Vector3((Math.random() - 0.5) * 0.8, Math.random() * 0.9, (Math.random() - 0.5) * 0.8));
    const b = a.add(new Vector3((Math.random() - 0.5), (Math.random() - 0.3), (Math.random() - 0.5)).normalize().scale(0.5 + level * 0.9));
    this.fire(a, b, { width: 0.25 + level * 0.35, life: 0.12, branches: 0, jitter: 0.25, segments: 5 });
  }

  // ---------- Ring, Funken, Staub, Explosion, Feuer ----------
  /** Schockwelle am Boden: wächst auf Radius r */
  ring(p: Vector3, r = 4, life = 0.45) {
    const m = MeshBuilder.CreateGround('schockwelle', { width: 2, height: 2 }, this.scene);
    m.position.set(p.x, p.y + 0.12, p.z); m.material = this.ringMat; m.isPickable = false; m.scaling.setAll(0.1);
    this.rings.push({ m, t: life, life, r }); this.stats.rings++;
  }
  private emit(pool: ParticleSystem[], idx: number, p: Vector3, n: number) {
    const ps = pool[idx % pool.length]; (ps.emitter as Vector3).copyFrom(p); ps.manualEmitCount = Math.max(1, Math.round(n * this.k)); return ps;
  }
  sparks(p: Vector3, n = 40) { this.emit(this.sparkPool, this.sp++, p, n); }
  dust(p: Vector3, n = 20) { this.emit(this.dustPool, this.dp++, p, n); }
  /** Explosion: Feuerball, Funken, Rauch, Ring, Lichtblitz */
  explosion(p: Vector3, power = 1) {
    this.stats.explosions++;
    const m = MeshBuilder.CreatePlane('feuerball', { size: 1 }, this.scene); m.billboardMode = Mesh.BILLBOARDMODE_ALL; m.material = this.ballMat; m.isPickable = false;
    m.position.copyFrom(p).addInPlaceFromFloats(0, 1.2, 0); this.balls.push({ m, t: 0.6, life: 0.6, size: 7 * power });
    const m2 = m.clone('feuerball'); m2.position.addInPlaceFromFloats(0, 1.2, 0); this.balls.push({ m: m2, t: 0.45, life: 0.45, size: 4.5 * power });
    this.sparks(p.add(new Vector3(0, 0.8, 0)), 90); this.emit(this.smokePool, this.kp++, p.add(new Vector3(0, 1, 0)), 40);
    this.ring(p, 9 * power, 0.55); this.onFlash?.(0.7, '#ffcf8a');
    if (this.light) { this.light.position.copyFrom(p).addInPlaceFromFloats(0, 2, 0); this.light.intensity = 14; this.light.diffuse.set(1, 0.6, 0.25); }
  }
  /** Feuer + Rauch an einer (mitwandernden) Stelle für secs Sekunden; at() = null → aus */
  burn(at: () => Vector3 | null, secs = 14, fire = true) {
    const max = this.opts.tier === 'low' ? 2 : this.opts.tier === 'mid' ? 3 : 6;
    while (this.burns.length >= max) this.stopBurn(this.burns.shift()!);
    const f = this.fireSystem(Math.round((fire ? 60 : 1) * this.k)), s = this.smokeSystem(Math.round(50 * this.k));
    if (!fire) f.emitRate = 0;
    this.burns.push({ fire: f, smoke: s, at, t: secs }); this.stats.burning = this.burns.length;
  }
  private stopBurn(b: Burn) { b.fire.stop(); b.smoke.stop(); setTimeout(() => { b.fire.dispose(); b.smoke.dispose(); }, 3500); }

  update(dt: number) {
    for (const b of this.bolts) {
      b.t -= dt; b.flick -= dt;
      if (b.flick <= 0 && b.t > b.life * 0.3) { b.flick = 0.07; this.build(b); }
      const f = Math.max(0, b.t / b.life), v = f > 0.6 ? 1 : f / 0.6 * (Math.random() < 0.25 ? 0.35 : 1);
      for (const m of b.meshes) m.visibility = v;
    }
    for (const b of this.bolts) if (b.t <= 0) for (const m of b.meshes) m.dispose();
    this.bolts = this.bolts.filter(b => b.t > 0);
    for (const r of this.rings) { r.t -= dt; const f = 1 - Math.max(0, r.t / r.life), e = 1 - (1 - f) * (1 - f); r.m.scaling.setAll(Math.max(0.1, r.r * e)); r.m.visibility = Math.max(0, 1 - f) * 1.2; }
    for (const r of this.rings) if (r.t <= 0) r.m.dispose();
    this.rings = this.rings.filter(r => r.t > 0);
    for (const b of this.balls) { b.t -= dt; const f = 1 - Math.max(0, b.t / b.life); b.m.scaling.setAll(b.size * (0.35 + 0.65 * Math.sqrt(f))); b.m.visibility = Math.max(0, 1 - f * f); }
    for (const b of this.balls) if (b.t <= 0) b.m.dispose();
    this.balls = this.balls.filter(b => b.t > 0);
    for (const b of this.burns) { b.t -= dt; const p = b.at(); if (!p || b.t <= 0) { b.t = 0; continue; } (b.fire.emitter as Vector3).copyFrom(p); (b.smoke.emitter as Vector3).copyFrom(p).addInPlaceFromFloats(0, 0.8, 0); }
    for (const b of this.burns) if (b.t <= 0) this.stopBurn(b);
    this.burns = this.burns.filter(b => b.t > 0); this.stats.burning = this.burns.length;
    if (this.light) { this.light.intensity = Math.max(0, this.light.intensity - dt * 40); if (this.light.intensity <= 0) this.light.diffuse.set(0.6, 0.8, 1); }
  }
}

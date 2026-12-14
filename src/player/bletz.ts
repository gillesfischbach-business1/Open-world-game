import {
  Mesh, VertexData, VertexBuffer, PBRMaterial, StandardMaterial, Color3, Vector3, TransformNode, PointLight, Skeleton, Bone, Matrix,
  MeshBuilder, DynamicTexture, Texture, RawTexture, Constants, type Scene,
} from '@babylonjs/core';
import { bletzForm, BONES, B, LEG_BONES, TAIL_BONES, EYES, markTexture, MARK, type MeshData } from './bletz_modell';

/**
 * Blëtz – junger Blitz-Löwe. Körper als eine weiche, zusammenhängende Fläche mit Fellfarben und Knochen
 * (bletz_modell.ts), leuchtende Blitz-Locken in Mähne und Schwanzquaste, große ausdrucksstarke Augen.
 * Eigene Bewegung: gehen (Kreuzgang), rennen (Galopp mit Rückenbiegung), springen, atmen, blinzeln,
 * Mähne knistert, Stauchung/Streckung, Umfallen (Augen zu), Aufladen (Duckhaltung, Leuchten, Funken).
 * Maße in Metern, Füße auf y = 0, Blick nach +z. Zeichenaufrufe: Körper, Leuchten, Augen, Funken (4).
 */
export class Bletz {
  root: TransformNode; meshes: Mesh[] = [];
  private nodes: TransformNode[] = [];
  private body: TransformNode; private head: TransformNode; private legs: TransformNode[][] = []; private tail: TransformNode[] = [];
  private eyes: Mesh; private glowMat: PBRMaterial; private furMat: PBRMaterial; private sparks: Mesh; private sparkMat: StandardMaterial;
  private light: PointLight | null = null;
  private phase = 0; private t = 0; private flashT = 0; private air = 0; private blinkT = 2.5; private sparkT = 0;
  /** Stauchung/Streckung (Landung, Absprung) als gedämpfte Feder, Umfallen, Aufladen */ private sq = 0; private sqV = 0; private fall = 0; private spin = 0;
  /** Messwerte für Tests: Eckpunkte gesamt, Bauzeit der Form in ms */ readonly stats: { vertices: number; buildMs: number };

  constructor(private scene: Scene, withLight: boolean) {
    const form = bletzForm();
    this.root = new TransformNode('bletz', scene);
    // Knochen als Knoten (für Anhänge wie Augen) und als Skelett (für die weiche Haut)
    const skel = new Skeleton('bletz_skelett', 'bletz_skelett', scene), bones: Bone[] = [];
    BONES.forEach(d => {
      const par = d.parent >= 0 ? BONES[d.parent].pos : [0, 0, 0];
      const n = new TransformNode('bletz_' + d.name, scene); n.parent = d.parent >= 0 ? this.nodes[d.parent] : this.root;
      n.position.set(d.pos[0] - par[0], d.pos[1] - par[1], d.pos[2] - par[2]); n.rotation.setAll(0); this.nodes.push(n);
      const b = new Bone(d.name, skel, d.parent >= 0 ? bones[d.parent] : null, Matrix.Translation(n.position.x, n.position.y, n.position.z));
      b.linkTransformNode(n); bones.push(b);
    });
    this.body = this.nodes[B.rumpf]; this.head = this.nodes[B.kopf];
    this.legs = LEG_BONES.map(ids => ids.map(i => this.nodes[i])); this.tail = TAIL_BONES.map(i => this.nodes[i]);

    // Fell: Farbe je Eckpunkt, Samtglanz (Sheen) an den Rändern wie bei Fell, matte Oberfläche
    const fur = new PBRMaterial('bletz_fell', scene);
    fur.albedoColor = new Color3(1, 1, 1); fur.roughness = 0.88; fur.metallic = 0; fur.metallicF0Factor = 0.35; fur.environmentIntensity = 0.95;
    fur.sheen.isEnabled = true; fur.sheen.color = new Color3(1, 0.84, 0.55); fur.sheen.intensity = 0.9; fur.sheen.roughness = 0.4;
    // Blitz-Zeichnung gehört zum Fell: Leucht-Textur über die Rumpf-Abwicklung (kein eigenes Netz, kein Zeichenaufruf mehr)
    // plus schmale dunkle Kontur als Fell-Multiplikator (gleiche UV) – zusammen 2 kleine Texturabfragen je Pixel
    const md = markTexture(), tex = (data: Uint8Array, name: string) => {
      const t = RawTexture.CreateRGBATexture(data, MARK.size, MARK.size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
      t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.name = name; return t; };
    fur.emissiveTexture = tex(md.glow, 'bletz_zeichnung'); fur.albedoTexture = tex(md.line, 'bletz_zeichnung_kontur');
    fur.emissiveColor = new Color3(0.75, 0.75, 0.75); this.furMat = fur;
    this.skinned('bletz_koerper', form.body, skel, fur);

    // Leucht-Locken: Grundfarbe je Eckpunkt, Leuchten wächst zur Spitze hin (Verlaufs-Textur über uv.y)
    this.glowMat = new PBRMaterial('bletz_leuchten', scene);
    this.glowMat.albedoColor = new Color3(1, 1, 1); this.glowMat.roughness = 0.45; this.glowMat.metallic = 0;
    this.glowMat.emissiveTexture = this.gradient(); this.glowMat.emissiveColor = new Color3(1, 1, 1); this.glowMat.emissiveIntensity = 1.6;
    this.glowMat.sheen.isEnabled = true; this.glowMat.sheen.color = new Color3(1, 0.9, 0.5); this.glowMat.sheen.intensity = 0.6;
    this.skinned('bletz_locken', form.glow, skel, this.glowMat);

    // Augen: zwei Augäpfel mit gemalter Iris (elektrisch blau), glänzend; Blinzeln über die Höhe
    this.eyes = this.makeEyes(); this.meshes.push(this.eyes);
    // Funken zwischen den Locken (knistern, beim Aufladen mehr)
    this.sparkMat = new StandardMaterial('bletz_funken', scene); this.sparkMat.disableLighting = true; this.sparkMat.emissiveColor = new Color3(0.75, 0.95, 1); this.sparkMat.backFaceCulling = false;
    this.sparks = new Mesh('bletz_funken', scene); this.sparks.parent = this.head; this.sparks.material = this.sparkMat;
    this.sparkGeo(true); this.meshes.push(this.sparks);

    if (withLight) {
      this.light = new PointLight('birnenlicht', Vector3.Zero(), scene); this.light.parent = this.tail[this.tail.length - 1];
      this.light.diffuse = new Color3(1, 0.85, 0.45); this.light.range = 5; this.light.intensity = 0.8;
    }
    for (const m of this.meshes) { m.isPickable = false; m.receiveShadows = true; }
    this.sparks.receiveShadows = false;
    this.stats = { vertices: this.meshes.reduce((a, m) => a + m.getTotalVertices(), 0), buildMs: form.ms };
  }

  private skinned(name: string, d: MeshData, skel: Skeleton, mat: PBRMaterial) {
    const m = new Mesh(name, this.scene); const vd = new VertexData();
    vd.positions = d.positions; vd.normals = d.normals; vd.colors = d.colors; vd.indices = d.indices; if (d.uvs) vd.uvs = d.uvs;
    vd.matricesIndices = d.mi; vd.matricesWeights = d.mw; vd.applyToMesh(m, false);
    m.parent = this.root; m.skeleton = skel; m.numBoneInfluencers = 4; m.material = mat; m.hasVertexAlpha = false;
    m.alwaysSelectAsActiveMesh = true; // Haut bewegt sich über die Ruhe-Hülle hinaus (Salto, Umfallen)
    this.meshes.push(m); return m;
  }

  /** Verlauf für das Leuchten: Wurzel dunkel → Glut → gelb → fast weiß an der Spitze */
  private gradient() {
    const N = 32, data = new Uint8Array(N * 4 * 4);
    const stops: [number, number, number, number][] = [[0, 0, 0, 0], [0.4, 0.25, 0.05, 0.0], [0.65, 0.9, 0.38, 0.02], [0.88, 1, 0.7, 0.12], [1, 1, 0.9, 0.45]];
    for (let y = 0; y < N; y++) {
      const t = y / (N - 1); let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
      const [t0, r0, g0, b0] = stops[i], [t1, r1, g1, b1] = stops[i + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      for (let x = 0; x < 4; x++) { const o = (y * 4 + x) * 4; data[o] = 255 * (r0 + (r1 - r0) * u); data[o + 1] = 255 * (g0 + (g1 - g0) * u); data[o + 2] = 255 * (b0 + (b1 - b0) * u); data[o + 3] = 255; }
    }
    const tex = RawTexture.CreateRGBATexture(data, 4, N, this.scene, false, false, Texture.BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
    tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE; tex.name = 'bletz_leuchtverlauf';
    return tex;
  }

  private makeEyes() {
    const tex = new DynamicTexture('bletz_augen', { width: 128, height: 128 }, this.scene, true);
    const g = tex.getContext() as CanvasRenderingContext2D, c = 64;
    g.fillStyle = '#f6f3ec'; g.fillRect(0, 0, 128, 128);
    // Lidrand: dunkler Ring außen (wirkt wie Wimpernlinie, gibt dem Blick Kontur)
    const rim = g.createRadialGradient(c, c, 50, c, c, 64); rim.addColorStop(0, 'rgba(60,30,15,0)'); rim.addColorStop(0.45, 'rgba(60,30,15,0.85)'); rim.addColorStop(1, 'rgba(40,20,10,1)');
    g.fillStyle = rim; g.fillRect(0, 0, 128, 128);
    const ir = 45, iris = g.createRadialGradient(c, c + 2, 8, c, c, ir);
    iris.addColorStop(0, '#fff2a0'); iris.addColorStop(0.3, '#7fe6ff'); iris.addColorStop(0.7, '#1aa6e8'); iris.addColorStop(1, '#0a3f7a');
    g.fillStyle = iris; g.beginPath(); g.arc(c, c, ir, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#06284d'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#071322'; g.beginPath(); g.ellipse(c, c, 17, 21, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(c - 14, c - 16, 10, 9, -0.4, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(c + 13, c + 13, 4, 0, Math.PI * 2); g.fill();
    tex.update(); tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const mat = new PBRMaterial('bletz_augen', this.scene);
    mat.albedoTexture = tex; mat.roughness = 0.12; mat.metallic = 0; mat.emissiveTexture = tex; mat.emissiveColor = new Color3(0.28, 0.28, 0.28);
    mat.clearCoat.isEnabled = true; mat.clearCoat.intensity = 0.8; mat.clearCoat.roughness = 0.05;
    const parts: Mesh[] = [];
    const hp = BONES[B.kopf].pos;
    EYES.pos.forEach((p, i) => {
      const s = MeshBuilder.CreateSphere('auge', { diameter: EYES.r * 2, segments: 16 }, this.scene);
      // planare Projektion nach vorne (+z): Iris sitzt vorn, leicht nach außen gedreht
      const pos = s.getVerticesData(VertexBuffer.PositionKind)!, uv: number[] = [];
      for (let k = 0; k < pos.length; k += 3) uv.push(0.5 + pos[k] / (EYES.r * 2) * 1.05, 0.5 + pos[k + 1] / (EYES.r * 2) * 1.05);
      s.setVerticesData(VertexBuffer.UVKind, uv);
      s.rotation.y = (i ? -1 : 1) * 0.16; s.position.set(p[0] - hp[0], p[1] - hp[1], p[2] - hp[2]); s.bakeCurrentTransformIntoVertices();
      parts.push(s);
    });
    const eyes = Mesh.MergeMeshes(parts, true)!; eyes.name = 'bletz_augen';
    eyes.material = mat; eyes.parent = this.head;
    // Drehpunkt zum Blinzeln: Augenhöhe
    const ey = EYES.pos[0][1] - hp[1]; eyes.setPivotPoint(new Vector3(0, ey, 0));
    return eyes;
  }

  /** Funken-Netz: drei Zickzack-Bögen zwischen den Locken (zufällig neu bei jedem Knistern) */
  private sparkGeo(first = false) {
    const pos: number[] = [], ind: number[] = [], R = () => Math.random();
    for (let a = 0; a < 3; a++) {
      const ang = R() * Math.PI * 2, r = 0.27 + R() * 0.08, z0 = -0.04 - R() * 0.12;
      let x = Math.cos(ang) * r, y = 0.04 + Math.sin(ang) * r, z = z0; const dA = (R() < 0.5 ? 1 : -1) * (0.5 + R() * 0.5);
      for (let s = 0; s <= 6; s++) {
        const an = ang + dA * s / 6, rr = r + (R() - 0.5) * 0.06;
        x = Math.cos(an) * rr; y = 0.04 + Math.sin(an) * rr; z = z0 + (R() - 0.5) * 0.06;
        const w = 0.011 * (1 - Math.abs(s - 3) / 4.5);
        const b = pos.length / 3; pos.push(x - w, y, z, x + w, y, z, x, y + w, z, x, y - w, z);
        if (s > 0) ind.push(b - 4, b, b - 3, b - 3, b, b + 1, b - 2, b + 2, b - 1, b - 1, b + 2, b + 3);
      }
    }
    if (first) { const vd = new VertexData(); vd.positions = pos; vd.indices = ind; vd.applyToMesh(this.sparks, true); }
    else this.sparks.updateVerticesData(VertexBuffer.PositionKind, pos);
  }

  /** Blitz-Aufladung sichtbar machen (z. B. beim ZAP) */
  flash() { this.flashT = 0.6; }
  /** Landung: Stärke 0..1 → Stauchung */
  land(k: number) { this.sqV -= 3 + k * 9; }
  /** Absprung: Streckung; Doppelsprung = Salto */
  jump(double = false) { this.sqV += 4; if (double) { this.spin = Math.PI * 2; this.flashT = 0.5; } }

  /** Bewegung pro Bild: speed in m/s, grounded = steht auf dem Boden; extra: Fallgeschwindigkeit, umgeworfen, Aufladung, im Netz */
  animate(dt: number, speed: number, grounded: boolean, extra: { vy?: number; down?: number; charge?: number; netted?: boolean } = {}) {
    this.t += dt; this.flashT = Math.max(0, this.flashT - dt);
    // Feder für Stauchung (dt-unabhängig in kleinen Schritten)
    for (let h = dt; h > 0; h -= 1 / 120) { const s = Math.min(h, 1 / 120); this.sqV += (-this.sq * 260 - this.sqV * 16) * s; this.sq += this.sqV * s; }
    const st = Math.max(-0.4, Math.min(0.35, this.sq + (grounded ? 0 : Math.max(-0.12, Math.min(0.12, (extra.vy ?? 0) * 0.012)))));
    this.body.scaling.set(1 - st * 0.5, 1 + st, 1 - st * 0.5);
    this.fall += ((extra.down ?? 0) - this.fall) * (1 - Math.exp(-dt * 9));
    if (this.spin > 0) this.spin = Math.max(0, this.spin - dt * 14);
    const ch = extra.charge ?? 0, net = extra.netted ? 1 : 0;
    this.air += ((grounded ? 0 : 1) - this.air) * Math.min(1, dt * 10);
    const move = Math.min(1, speed / 1.5), run = Math.max(0, Math.min(1, (speed - 4.5) / 3)), air = this.air;
    this.phase += dt * (speed * (2.4 - run * 0.5) + 0.001);
    const amp = (0.45 + run * 0.4) * move * (1 - air);
    // Gangarten: Kreuzgang (hinten links, vorne links, hinten rechts, vorne rechts) → Galopp (Paare vorne/hinten)
    const walkOff = [0.25, 0.75, 0, 0.5], runOff = [0, 0.12, 0.55, 0.67];
    this.legs.forEach((leg, i) => {
      const ph = this.phase + Math.PI * 2 * (walkOff[i] + (runOff[i] - walkOff[i]) * run), s = Math.sin(ph), lift = Math.max(0, -Math.cos(ph));
      const front = i < 2;
      // im Sprung: Vorderbeine nach vorn, Hinterbeine nach hinten gestreckt; umgefallen: Beine schlaff
      const tuck = air * (front ? -0.75 : 0.85);
      leg[0].rotation.x = s * amp + tuck + this.fall * (front ? -0.4 : 0.4) + net * Math.sin(this.t * 17 + i) * 0.3;
      leg[1].rotation.x = (front ? 1 : 1.1) * lift * amp * 1.5 + air * (front ? 0.9 : 0.5) - ch * (front ? 0 : 0.5);
      leg[2].rotation.x = -lift * amp * 0.9 - air * 0.6 + (front ? 0 : ch * 0.5);
      leg[0].rotation.z = this.fall * (i % 2 ? -0.3 : 0.3) * (front ? 1 : 0.6);
    });
    // Körper wippt, beim Rennen nach vorn geneigt und mit Rückenbiegung; im Stand atmet er
    const breathe = Math.sin(this.t * 2.2) * (1 - move);
    this.body.position.y = Math.abs(Math.cos(this.phase)) * (0.035 + run * 0.03) * move * (1 - air) - ch * 0.08;
    this.body.rotation.x = run * 0.08 - air * 0.12 + Math.sin(this.phase * 2) * 0.025 * move * (1 - run) - this.spin + ch * 0.1 + Math.sin(this.t * 40) * 0.015 * ch;
    this.body.rotation.z = this.fall * 1.45; this.body.position.x = this.fall * 0.35;
    // Salto um die Körpermitte (0,6 m über den Pfoten) statt um die Füße
    if (this.spin > 0) { const th = -this.spin; this.body.position.y += 0.6 - 0.6 * Math.cos(th); this.body.position.z = -0.6 * Math.sin(th); } else this.body.position.z = 0;
    const gal = Math.sin(this.phase + 1.2) * run * (1 - air);
    this.nodes[B.brust].rotation.x = gal * 0.12 - breathe * 0.01;
    this.nodes[B.brust].scaling.set(1 + breathe * 0.012, 1 + breathe * 0.015, 1);
    this.nodes[B.becken].rotation.x = -gal * 0.06;
    this.nodes[B.hals].rotation.x = -run * 0.12 - gal * 0.08 + air * 0.1 + ch * 0.12;
    this.head.rotation.x = -run * 0.06 + Math.sin(this.phase * 2) * 0.04 * move * (1 - run) + Math.sin(this.t * 0.7) * 0.04 * (1 - move) - ch * 0.15;
    this.head.rotation.y = Math.sin(this.t * 0.45) * 0.3 * (1 - move) * (1 - ch);
    this.head.rotation.z = Math.sin(this.t * 0.31) * 0.06 * (1 - move) + net * Math.sin(this.t * 13) * 0.15;
    // Schwanz: Welle von der Wurzel zur Spitze, beim Rennen gestreckt, im Sprung hoch
    for (let i = 0; i < this.tail.length - 1; i++) {
      const w = this.t * (2.2 + run * 3) - i * 0.7 + this.phase * 0.3;
      this.tail[i].rotation.y = Math.sin(w) * (0.12 + 0.06 * i) * (1 - run * 0.5);
      this.tail[i].rotation.x = Math.sin(w * 0.7 + 1) * 0.06 + (run * 0.12 - air * 0.15 + ch * 0.1) * (i < 2 ? 1 : 0.5) + this.fall * 0.2;
    }
    // Augen: Blinzeln alle paar Sekunden; umgefallen = zu; aufladen = zusammengekniffen
    this.blinkT -= dt; if (this.blinkT < -0.14) this.blinkT = 2 + Math.random() * 3.5;
    const blink = this.blinkT < 0 ? Math.abs(this.blinkT + 0.07) / 0.07 : 1;
    this.eyes.scaling.y = Math.max(0.08, Math.min(blink, 1 - ch * 0.35, 1 - this.fall * 0.92));
    // Leuchten: knistert (flackert), Blitz-Aufblitzen, Aufladung
    const crackle = 1.5 + 0.3 * Math.sin(this.t * 13) * Math.sin(this.t * 7.3) + (Math.random() < 0.04 ? 0.5 : 0) + this.flashT * 2.5 + ch * (1.5 + Math.random() * 1.5);
    this.glowMat.emissiveIntensity = crackle;
    // Fell-Zeichnung: ruhiges Atmen, beim Laden des Donnerblitzes schnelles starkes Pulsieren, Aufblitzen beim Schuss;
    // nachts etwas heller (halber Faktor, den look.ts für die Locken setzt)
    const night = 1 + (this.glowMat.emissiveColor.r - 1) * 0.5, pulse = 0.5 + 0.5 * Math.sin(this.t * (6 + ch * 10));
    const mk = (0.75 + 0.1 * Math.sin(this.t * 2.2) + ch * (0.6 + 1.6 * pulse) + this.flashT * 3) * night;
    this.furMat.emissiveColor.set(mk, mk, mk);
    // Funken: kurz sichtbar, beim Aufladen/Blitzen ständig
    this.sparkT -= dt;
    if (this.sparkT <= 0) {
      const on = Math.random() < 0.25 + ch * 0.7 + this.flashT;
      this.sparks.setEnabled(on); if (on) this.sparkGeo();
      this.sparkT = on ? 0.05 + Math.random() * 0.05 : 0.15 + Math.random() * 0.5;
    }
    const sp = 1 + ch * 2 + this.flashT * 3; this.sparkMat.emissiveColor.set(0.6 * sp, 0.85 * sp, sp);
    if (this.light) this.light.intensity = 0.6 + this.flashT * 4 + ch * 3;
  }
  /** Leuchtstärke der Fell-Zeichnung (für Tests) */
  markGlow() { return this.furMat.emissiveColor.r; }
  /** Haltung für Tests: Schulter-/Hüftwinkel der vier Beine (rad) */
  pose() { return this.legs.map(l => l[0].rotation.x); }
  setEnabled(v: boolean) { this.root.setEnabled(v); if (this.light) this.light.setEnabled(v); }
}

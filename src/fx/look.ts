import {
  MaterialPluginBase, ShaderLanguage, Mesh, MeshBuilder, StandardMaterial, FresnelParameters, Constants, DynamicTexture, Texture, Color3, Matrix, Quaternion, Vector3, PBRMaterial,
  type Material, type MaterialDefines, type UniformBuffer, type Scene, type AbstractMesh,
} from '@babylonjs/core';
import type { Preset } from '../core/perf';
import type { Environment } from '../world/environment';
import { WindPlugin } from './surface';
import { Grass } from './grass';
import { makeHeight, type WorldData } from '../world/data';

/**
 * Optik-Feinschliff, der auf fertig gebaute Teile anderer Bereiche wirkt (nur über Materialnamen, ohne deren Dateien zu ändern):
 * - Wind in den Baumkronen (ab Stufe mid)
 * - Kontaktschatten unter Autos, Menschen und Blëtz (eine Zeichnung für alle, auch auf Handys)
 * - Hochöfen nachts von unten angestrahlt (Wahrzeichen von Belval)
 * - Blëtz: Fell mit Samtglanz, Mähne und Blitzzeichen glühen (Leuchteffekt)
 */
export interface LookDeps {
  player: { position: Vector3; root?: { position: Vector3 }; bletz?: { root: { isEnabled(): boolean } } };
  traffic: { all: Array<{ pos: Vector3; yaw: number; root: { isEnabled(): boolean }; halfLen?: number }> };
  people: { list: Array<{ pos: Vector3; root: { isEnabled(): boolean } }> };
  /** feste Kollisionskörper der geparkten Autos (Lage + Drehung) */
  parked?: AbstractMesh[];
  /** Kartendaten (für die Gras-Maske) */
  world?: WorldData;
  /** Mittelpunkte der Laternen-Lichtkreise am Boden */
  lamps?: Array<[number, number]>;
}

export class Look {
  private blob: Mesh | null = null; private buf = new Float32Array(16 * 256); private fixed: Float32Array | null = null; private nFixed = 0;
  private flood: FloodPlugin[] = []; private t = 0; grass: Grass | null = null;
  constructor(private scene: Scene, private env: Environment, private P: Preset, private deps: LookDeps) {
    if (P.look.wind) this.wind();
    if (P.look.contact) this.contact();
    if (P.look.grass > 0 && deps.world && scene.activeCamera) this.grass = new Grass(scene, scene.activeCamera, deps.world, P.look.grass);
    this.furnaces();
    if (P.bloom && deps.lamps?.length && deps.world) this.cones(deps.lamps, deps.world);
    this.bletz();
    scene.onBeforeRenderObservable.add(() => this.update());
  }

  private wind() {
    const leaf = this.scene.getMaterialByName('laub'), bark = this.scene.getMaterialByName('rinde');
    if (leaf) new WindPlugin(leaf, 1, 2.2);
    if (bark) new WindPlugin(bark, 0.55, 2.6);
    // Blätter lassen Licht durch (Gegenlicht leuchtet grün) – nur auf starken Geräten
    if (this.P.look.shadowBoost && leaf instanceof PBRMaterial) { leaf.subSurface.isTranslucencyEnabled = true; leaf.subSurface.translucencyIntensity = 0.55; leaf.subSurface.tintColor = new Color3(0.55, 0.8, 0.25); }
  }

  // ---------------- Kontaktschatten ----------------
  private contact() {
    const S = 64, tex = new DynamicTexture('kontaktschatten', { width: S, height: S }, this.scene, true);
    const g = tex.getContext() as CanvasRenderingContext2D, gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.clearRect(0, 0, S, S); g.fillStyle = gr; g.fillRect(0, 0, S, S); tex.update(); tex.hasAlpha = true; tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const m = new StandardMaterial('kontaktschatten', this.scene);
    m.diffuseTexture = tex; m.opacityTexture = tex; m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black(); m.emissiveColor = Color3.Black();
    m.disableLighting = true; m.zOffset = -4; m.backFaceCulling = false; m.disableDepthWrite = true; m.fogEnabled = true;
    const q = MeshBuilder.CreateGround('kontaktschatten', { width: 1, height: 1 }, this.scene);
    q.material = m; q.isPickable = false; q.alwaysSelectAsActiveMesh = true; q.doNotSyncBoundingInfo = true; q.receiveShadows = false;
    this.blob = q; q.thinInstanceSetBuffer('matrix', this.buf, 16, false); q.thinInstanceCount = 0;
    // geparkte Autos: einmal ausrechnen
    const pk = this.deps.parked ?? [];
    this.fixed = new Float32Array(pk.length * 16); const M = new Matrix(), sc = new Vector3(), tr = new Vector3(), qq = new Quaternion();
    for (const b of pk) {
      b.computeWorldMatrix(true); const bb = b.getBoundingInfo().boundingBox, ext = bb.extendSize;
      const rot = b.rotationQuaternion ?? Quaternion.FromEulerAngles(b.rotation.x, b.rotation.y, b.rotation.z);
      sc.set(ext.x * 2 * b.scaling.x + 0.7, 1, ext.z * 2 * b.scaling.z + 0.9); tr.set(b.position.x, b.position.y - 0.62, b.position.z); qq.copyFrom(rot);
      Matrix.ComposeToRef(sc, qq, tr, M); M.copyToArray(this.fixed, this.nFixed++ * 16);
    }
  }
  private updateContact() {
    const q = this.blob; if (!q) return;
    const cam = this.scene.activeCamera?.globalPosition ?? Vector3.Zero(), R2 = 90 * 90;
    let n = 0; const B = this.buf, M = new Matrix(), sc = new Vector3(), tr = new Vector3(), qq = new Quaternion();
    const put = (x: number, y: number, z: number, yaw: number, w: number, l: number) => {
      if (n >= 256) return; if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > R2) return;
      Quaternion.FromEulerAnglesToRef(0, yaw, 0, qq); sc.set(w, 1, l); tr.set(x, y + 0.03, z); Matrix.ComposeToRef(sc, qq, tr, M); M.copyToArray(B, n++ * 16);
    };
    for (const c of this.deps.traffic.all) if (c.root.isEnabled()) put(c.pos.x, c.pos.y, c.pos.z, c.yaw, 2.5, (c.halfLen ?? 2.2) * 2 + 0.9);
    for (const p of this.deps.people.list) if (p.root.isEnabled()) put(p.pos.x, p.pos.y, p.pos.z, 0, 0.95, 0.95);
    const pl = this.deps.player; if (pl.root && pl.bletz?.root.isEnabled()) put(pl.root.position.x, pl.root.position.y, pl.root.position.z, 0, 1.15, 1.5);
    // geparkte nur in der Nähe (Liste ist fest)
    if (this.fixed) for (let i = 0; i < this.nFixed && n < 256; i++) { const x = this.fixed[i * 16 + 12], z = this.fixed[i * 16 + 14]; if ((x - cam.x) ** 2 + (z - cam.z) ** 2 < R2) B.set(this.fixed.subarray(i * 16, i * 16 + 16), n++ * 16); }
    q.thinInstanceCount = n; q.isVisible = n > 0; if (n) q.thinInstanceBufferUpdated('matrix');
  }

  // ---------------- Lichtkegel der Straßenlaternen (nachts, ab Stufe mid) ----------------
  private cone: Mesh | null = null; private coneMat: StandardMaterial | null = null; private lamps: Array<[number, number, number]> = []; private coneT = 0;
  private coneBuf = new Float32Array(16 * 64);
  private cones(spots: Array<[number, number]>, w: WorldData) {
    const h = makeHeight(w); this.lamps = spots.map(([x, z]) => [x, h(x, z), z]);
    const tex = new DynamicTexture('lichtkegel', { width: 4, height: 64 }, this.scene, false);
    const g = tex.getContext() as CanvasRenderingContext2D, gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 64); tex.update(); tex.hasAlpha = true; tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const m = this.coneMat = new StandardMaterial('lichtkegel', this.scene);
    m.disableLighting = true; m.emissiveColor = new Color3(1, 0.78, 0.5); m.diffuseColor = Color3.Black(); m.specularColor = Color3.Black();
    m.opacityTexture = tex; m.alphaMode = Constants.ALPHA_ADD; m.alpha = 0; m.disableDepthWrite = true; m.backFaceCulling = false; m.fogEnabled = true;
    m.opacityFresnelParameters = new FresnelParameters({ leftColor: Color3.Black(), rightColor: Color3.White(), power: 1.6, bias: 0 });
    const c = this.cone = MeshBuilder.CreateCylinder('lichtkegel', { height: 8.4, diameterTop: 0.45, diameterBottom: 8, tessellation: 18, cap: Mesh.NO_CAP }, this.scene);
    c.bakeTransformIntoVertices(Matrix.Translation(0, 4.2, 0));
    c.material = m; c.isPickable = false; c.alwaysSelectAsActiveMesh = true; c.doNotSyncBoundingInfo = true;
    c.thinInstanceSetBuffer('matrix', this.coneBuf, 16, false); c.thinInstanceCount = 0; c.isVisible = false;
  }
  private updateCones(dt: number) {
    const c = this.cone, m = this.coneMat; if (!c || !m) return;
    const dk = this.env.darkness; m.alpha = Math.max(0, dk - 0.25) * 0.16;
    if (dk < 0.3) { c.isVisible = false; return; }
    this.coneT -= dt; if (this.coneT > 0) return; this.coneT = 0.4;
    const cam = this.scene.activeCamera?.globalPosition ?? Vector3.Zero();
    const near = this.lamps.map(l => [l, (l[0] - cam.x) ** 2 + (l[2] - cam.z) ** 2] as const).filter(x => x[1] < 140 * 140).sort((a, b) => a[1] - b[1]).slice(0, 64);
    near.forEach(([l], i) => { Matrix.TranslationToRef(l[0], l[1], l[2], this.tmpM); this.tmpM.copyToArray(this.coneBuf, i * 16); });
    c.thinInstanceCount = near.length; c.isVisible = near.length > 0; if (near.length) c.thinInstanceBufferUpdated('matrix');
  }
  private tmpM = new Matrix();

  // ---------------- Hochöfen nachts angestrahlt ----------------
  private furnaces() {
    const names = /^(rost_hochofen|stahl_dunkel|silber_cowper)$/;
    const mats = this.scene.materials.filter(m => names.test(m.name) && m instanceof PBRMaterial) as PBRMaterial[];
    if (!mats.length) return;
    let base = 1e9;
    for (const me of this.scene.meshes) if (me.material && mats.includes(me.material as PBRMaterial)) { me.computeWorldMatrix(true); base = Math.min(base, me.getBoundingInfo().boundingBox.minimumWorld.y); }
    if (base > 1e8) base = 0;
    for (const m of mats) { const f = new FloodPlugin(m); f.baseY = base; if (m.name === 'silber_cowper') f.gain = 0.6; this.flood.push(f); }
  }

  // ---------------- Blëtz ----------------
  private bletz() {
    const get = (n: string) => this.scene.getMaterialByName(n) as PBRMaterial | StandardMaterial | null;
    for (const n of ['fell', 'fell_hell', 'pfote']) {
      const m = get(n); if (!(m instanceof PBRMaterial)) continue;
      // Samtglanz wie Fell (Sheen), Fell schluckt Licht → höhere Rauheit, etwas Unterflächen-Wärme
      m.sheen.isEnabled = true; m.sheen.color = n === 'fell' ? new Color3(1, 0.78, 0.45) : new Color3(1, 0.92, 0.75); m.sheen.intensity = 0.55; m.sheen.roughness = 0.45;
      m.roughness = 0.85; m.environmentIntensity = 0.8;
    }
    const mane = get('maehne'); if (mane instanceof PBRMaterial) { mane.sheen.isEnabled = true; mane.sheen.color = new Color3(1, 0.9, 0.4); mane.sheen.intensity = 0.8; mane.roughness = 0.5; }
  }

  private update() {
    const dt = this.scene.getEngine().getDeltaTime() / 1000; this.t += dt;
    this.updateContact(); this.updateCones(dt);
    const dk = this.env.darkness;
    for (const f of this.flood) f.strength = dk;
    // Mähne: elektrisches Glühen pulsiert (nachts etwas stärker → Leuchteffekt)
    const mane = this.scene.getMaterialByName('maehne') as PBRMaterial | null;
    if (mane) { const k = 0.85 + 0.25 * Math.sin(this.t * 7) * Math.sin(this.t * 2.3) + dk * 0.6; mane.emissiveColor.set(1 * k, 0.55 * k, 0.05 * k); }
  }
}

/**
 * Anstrahlung von unten (Flutlicht am Fuß): Licht wird mit der Materialfarbe multipliziert, nimmt mit der Höhe ab,
 * Farbe wandert von Warmweiß/Orange (unten) zu Rotviolett (oben) – wie die abendliche Beleuchtung der Hochöfen.
 */
export class FloodPlugin extends MaterialPluginBase {
  strength = 0; baseY = 0; gain = 1;
  constructor(material: Material) { super(material, 'Flutlicht', 230, { FLOOD: false }); this.doNotSerialize = true; this._enable(true); }
  getClassName() { return 'FloodPlugin'; }
  isCompatible(lang: ShaderLanguage) { return lang === ShaderLanguage.GLSL || lang === ShaderLanguage.WGSL; }
  prepareDefines(d: MaterialDefines) { d.FLOOD = true; }
  getUniforms() { return { ubo: [{ name: 'floodP', size: 4, type: 'vec4' }] }; }
  bindForSubMesh(ubo: UniformBuffer) { ubo.updateFloat4('floodP', this.strength * this.gain, this.baseY, 55, 0); }
  getCustomCode(shaderType: string, lang?: ShaderLanguage): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    if (lang === ShaderLanguage.WGSL) return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#if defined(FLOOD) && !defined(UNLIT)
if (uniforms.floodP.x > 0.001) {
  let fh = max(0.0, fragmentInputs.vPositionW.y - uniforms.floodP.y) / uniforms.floodP.z;
  let fc = mix(vec3f(1.0, 0.62, 0.32), vec3f(0.85, 0.25, 0.55), clamp(fh * 0.9, 0.0, 1.0));
  let fs = 0.35 + 0.65 * sin(fragmentInputs.vPositionW.x * 0.35 + fragmentInputs.vPositionW.z * 0.21) * 0.5 + 0.325;
  finalEmissive += fc * baseColor * uniforms.floodP.x * 9.0 * exp(-fh * 1.6) * fs;
}
#endif
`,
    };
    return {
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#if defined(FLOOD) && !defined(UNLIT)
if (floodP.x > 0.001) {
  float fh = max(0.0, vPositionW.y - floodP.y) / floodP.z;
  vec3 fc = mix(vec3(1.0, 0.62, 0.32), vec3(0.85, 0.25, 0.55), clamp(fh * 0.9, 0.0, 1.0));
  float fs = 0.35 + 0.65 * sin(vPositionW.x * 0.35 + vPositionW.z * 0.21) * 0.5 + 0.325;
  finalEmissive += fc * baseColor * floodP.x * 9.0 * exp(-fh * 1.6) * fs;
}
#endif
`,
    };
  }
}

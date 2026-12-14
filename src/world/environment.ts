import {
  HDRCubeTexture, CubeTexture, SSRRenderingPipeline, Constants, DirectionalLight, HemisphericLight, Vector3, Color3, Color4, CascadedShadowGenerator,
  DefaultRenderingPipeline, SSAO2RenderingPipeline, ImageProcessingConfiguration, Scene, PBRMaterial, Observable, type Camera, type AbstractMesh,
} from '@babylonjs/core';
import type { Preset } from '../core/perf';
import { Sky, type SkyState } from '../fx/sky';
import { Weather, type WeatherKind } from '../fx/weather';
import { FX } from '../fx/surface';

// ---------------- Sonnenstand für Belval (49,5° N, 6° O), Ende Mai, Sommerzeit ----------------
const LAT = 49.5 * Math.PI / 180, DEC = 18 * Math.PI / 180, NOON = 13.6; // Sonnenhöchststand 13:36 Uhr (MESZ)
/** Richtung zur Sonne (x = Osten, y = oben, z = Süden) für eine Uhrzeit */
export function sunVector(hour: number, out = new Vector3()) {
  const H = (hour - NOON) * 15 * Math.PI / 180, cd = Math.cos(DEC), sd = Math.sin(DEC);
  const east = -cd * Math.sin(H), north = sd * Math.cos(LAT) - cd * Math.cos(H) * Math.sin(LAT), up = sd * Math.sin(LAT) + cd * Math.cos(H) * Math.cos(LAT);
  return out.set(east, up, -north);
}
/** Dunkelheit 0 (Tag) … 1 (Nacht): Licht an, wenn die Sonne unter ~6° steht; ganz dunkel ab −4° */
export function darknessAt(hour: number) { const s = sunVector(hour).y; return Math.max(0, Math.min(1, 1 - (s + 0.07) / 0.17)); }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixC = (a: Color3, b: Color3, t: number) => new Color3(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));
const sat = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (a: number, b: number, x: number) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Licht & Stimmung:
 * - Sonne nach echtem Sonnenstand über Belval, Farbe von Mittagsweiß bis Abendrot, kaskadierte Schatten (Stufen mid+)
 * - eigener Himmel mit Wolken (fx/sky.ts), dazu passendes Umgebungslicht (HDR-Panorama, CC0 Poly Haven, je nach Tageszeit/Wetter getönt)
 * - Wetter (fx/weather.ts): sonnig, bewölkt, Regen, Gewitter – mit nassen Straßen, Pfützen, Tropfen
 * - Dunst in der Farbe des Horizonts (Luftperspektive), ACES-Filmkurve, Belichtung nach Helligkeit, dezentes Leuchten
 * Schnittstelle für andere Teams: `weather` (Lage), `rain`, `wet`, `onWeather`, `onThunder`, `setWeather(kind)`.
 */
export class Environment {
  sun: DirectionalLight; hemi: HemisphericLight; shadows: CascadedShadowGenerator | null = null; pipeline: DefaultRenderingPipeline; ssao: SSAO2RenderingPipeline | null = null;
  sky: Sky; wx: Weather; hour = 10.5; darkness = 0;
  /** Wetterwechsel (für Ton, Menschen usw.) */
  get onWeather(): Observable<{ kind: WeatherKind; prev: WeatherKind }> { return this.wx.onChange; }
  /** Blitz: delay = Sekunden bis der Donner zu hören ist */
  get onThunder(): Observable<{ delay: number; strength: number }> { return this.wx.onThunder; }
  get weather(): WeatherKind { return this.wx.kind; }
  get rain() { return this.wx.rain; }
  get wet() { return this.wx.wet; }
  /** Wetter von Hand setzen (fade in Sekunden; 0 = sofort) */
  setWeather(kind: WeatherKind, fade = 20) { this.wx.set(kind, fade); }

  private acc = 0; private farK = 1; private fogBase = 0.0012; private sunDir = new Vector3(); private lastTint = -1; private lastHour = -1; private exposureBase = 1.12;
  private reflBase = new WeakMap<PBRMaterial, Color3>(); private envBase = 0.85;
  constructor(private scene: Scene, private camera: Camera, P: Preset) {
    const quality = P.shadows >= 2048 ? 'high' : P.shadows > 0 ? 'mid' : 'low', ultra = P.shadows >= 4096;
    // Umgebungslicht: vorgefilterter Himmel (.env, tools/sky/make_env.js) auf Handys, HDR auf PCs; ?noenv = Original-HDR
    const env = !new URLSearchParams(location.search).has('noenv');
    const hdrQ = new URLSearchParams(location.search).get('hdr'); if (hdrQ === '1k' || hdrQ === '2k') P = { ...P, hdr: hdrQ };
    const hdr = env && P.hdr === '1k' ? CubeTexture.CreateFromPrefilteredData('./assets/hdri/sky_1k.env', scene)
      : new HDRCubeTexture(P.hdr === '1k' ? './assets/hdri/sky_1k.hdr' : './assets/hdri/sky_2k.hdr', scene, P.hdr === '1k' ? 128 : 256, false, true, false, true);
    scene.environmentTexture = hdr; scene.environmentIntensity = this.envBase;
    // eigener Himmel statt Panorama-Kugel: Sonne, Wolken und Abendrot passen zum Licht
    this.sky = new Sky(scene, camera, P.look.clouds);
    scene.clearColor = new Color4(0.55, 0.65, 0.8, 1);
    this.hemi = new HemisphericLight('himmelslicht', new Vector3(0, 1, 0), scene); this.hemi.intensity = 0.3; this.hemi.groundColor = new Color3(0.32, 0.31, 0.28); this.hemi.specular = Color3.Black();
    this.sun = new DirectionalLight('sonne', new Vector3(-0.5, -0.8, 0.35).normalize(), scene);
    this.sun.intensity = 4; this.sun.diffuse = new Color3(1, 0.95, 0.88);
    if (P.shadows > 0) {
      const csm = new CascadedShadowGenerator(P.shadows, this.sun);
      csm.numCascades = quality === 'high' ? 4 : 2; csm.lambda = 0.88; csm.shadowMaxZ = ultra ? 400 : quality === 'high' ? 240 : 110;
      csm.autoCalcDepthBounds = false; csm.stabilizeCascades = true; csm.cascadeBlendPercentage = 0.08;
      if (P.look.shadowBoost && ultra) { csm.useContactHardeningShadow = true; csm.contactHardeningLightSizeUVRatio = 0.04; csm.filteringQuality = CascadedShadowGenerator.QUALITY_HIGH; }
      else { csm.usePercentageCloserFiltering = true; csm.filteringQuality = ultra || quality === 'high' ? CascadedShadowGenerator.QUALITY_HIGH : CascadedShadowGenerator.QUALITY_MEDIUM; }
      csm.bias = 0.0035; csm.normalBias = 0.018; csm.depthClamp = true;
      this.shadows = csm;
    }
    // Dunst (Luftperspektive) – Farbe folgt dem Horizont, Dichte dem Wetter
    this.setFar(P.farClip); scene.fogMode = Scene.FOGMODE_EXP2; scene.fogDensity = this.fogBase; scene.fogColor = new Color3(0.72, 0.78, 0.86);
    // Nachbearbeitung: Filmkurve, leichte Farbabstimmung (weiches, leicht kühles Luxemburger Licht), dezentes Leuchten
    const p = this.pipeline = new DefaultRenderingPipeline('bild', true, scene, [camera]);
    p.samples = P.msaa; p.fxaaEnabled = P.msaa === 1;
    p.bloomEnabled = P.bloom; p.bloomThreshold = 0.9; p.bloomWeight = 0.22; // Leuchten: zwei Weichzeichner-Durchgänge waren auf dem Handy die teuersten Nachbearbeitungs-Schritte (S20-FE-Simulator) –
    // unter 'high' kleinerer Kern und kleineres Zwischenbild, sieht bei 0,22 Stärke gleich aus
    p.bloomKernel = quality === 'high' ? 64 : 32; p.bloomScale = quality === 'high' ? 0.5 : 0.35;
    p.imageProcessingEnabled = true;
    const ip = p.imageProcessing; ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1; ip.contrast = 1.08; ip.vignetteEnabled = true; ip.vignetteWeight = 0.9; ip.vignetteColor = new Color4(0, 0, 0, 0);
    ip.colorCurvesEnabled = true; const cc = ip.colorCurves!;
    cc.globalSaturation = 6; cc.highlightsHue = 40; cc.highlightsDensity = 6; cc.shadowsHue = 215; cc.shadowsDensity = 14; cc.shadowsSaturation = 10; cc.midtonesHue = 200; cc.midtonesDensity = 2;
    p.sharpenEnabled = quality === 'high'; if (p.sharpenEnabled) { p.sharpen.edgeAmount = 0.18; p.sharpen.colorAmount = 1; }
    if (P.ssao) this.setSSAO(true);
    if (P.ssr) { // Spiegelungen (Glasfassaden, Autos, Pfützen)
      const ssr = new SSRRenderingPipeline('spiegel', scene, [camera], false, Constants.TEXTURETYPE_UNSIGNED_BYTE);
      ssr.thickness = 0.4; ssr.selfCollisionNumSkip = 2; ssr.enableAutomaticThicknessComputation = false; ssr.blurDispersionStrength = 0.03;
      ssr.roughnessFactor = 0.15; ssr.enableSmoothReflections = true; ssr.step = 2; ssr.maxSteps = 120; ssr.maxDistance = 400; ssr.strength = 1; ssr.reflectionSpecularFalloffExponent = 2;
    }
    // Wetter und Himmel laufen jedes Bild mit
    this.wx = new Weather(scene, camera, P.look.rain);
    let lastT = performance.now();
    scene.onBeforeRenderObservable.add(() => {
      const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
      const step = this.lastHour < 0 ? 0 : ((this.hour - this.lastHour + 24) % 24); this.lastHour = this.hour;
      FX.time += dt; this.wx.update(dt, step < 1 ? step : 0);
      // Licht/Himmel ~20× pro Sekunde reicht (spart Rechenzeit auf Handys); bei Blitzen jedes Bild
      this.acc += dt; if (this.acc >= 0.05 || this.wx.flash > 0) { this.apply(this.acc); this.acc = 0; }
    });
    this.setHour(this.hour);
  }
  /** Schatten an/aus (zur Laufzeit) */
  setShadows(on: boolean) { this.scene.shadowsEnabled = on && !!this.shadows; }
  /** Umgebungsverdeckung an/aus (wird bei Bedarf erzeugt bzw. entfernt) */
  setSSAO(on: boolean) {
    if (on && !this.ssao) { const s = this.ssao = new SSAO2RenderingPipeline('ao', this.scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [this.camera], true); s.radius = 0.9; s.totalStrength = 1.1; s.base = 0.1; s.samples = 16; s.maxZ = 90; s.minZAspect = 0.5; s.expensiveBlur = true; s.bilateralSamples = 12; }
    else if (!on && this.ssao) { this.ssao.dispose(); this.ssao = null; }
  }
  setBloom(on: boolean) { this.pipeline.bloomEnabled = on; }
  /** gesamte Nachbearbeitung (Farbkorrektur, Kantenglättung, Leuchten) an/aus */
  setPost(on: boolean) {
    const m = this.scene.postProcessRenderPipelineManager;
    if (on) m.attachCamerasToRenderPipeline('bild', this.camera); else m.detachCamerasFromRenderPipeline('bild', this.camera);
  }
  addCasters(meshes: AbstractMesh[]) { if (this.shadows) for (const m of meshes) this.shadows.addShadowCaster(m, true); }
  /** Tageszeit setzen (Stunde 0–24); Licht, Himmel und Dunst folgen sofort */
  setHour(h: number) { this.hour = h; this.darkness = darknessAt(h); this.apply(0); }

  /** alle Lichtwerte aus Tageszeit und Wetter */
  private apply(dt: number) {
    const w = this.wx, s = sunVector(this.hour, this.sunDir), el = s.y, cov = w.cover, rain = w.rain, dk = darknessAt(this.hour);
    this.darkness = dk;
    // Sonne: Farbe nach Höhe (tief = orange), Stärke nach Höhe und Wolken
    const low = 1 - smooth(0.02, 0.5, el), day = smooth(-0.02, 0.12, el); // ab ~30° Sonnenhöhe wärmer (Abendlicht)
    const sunCol = mixC(new Color3(1, 0.96, 0.9), new Color3(1, 0.58, 0.3), low);
    const sunVis = (1 - Math.pow(cov, 2.2) * 0.88) * (1 - rain * 0.5);
    this.sun.direction.set(-s.x, -Math.max(0.05, el), -s.z); this.sun.direction.normalize();
    this.sun.diffuse = sunCol; this.sun.intensity = 4.6 * day * sunVis;
    // Himmelsfarben: Tag (klar, leicht kühl), Abendrot, Nacht, Bewölkung
    const nightK = smooth(0.0, 1, dk);
    let zen = mixC(new Color3(0.12, 0.28, 0.72), new Color3(0.13, 0.2, 0.42), low);
    let hor = mixC(new Color3(0.5, 0.66, 0.92), new Color3(1.05, 0.62, 0.38), low * day + low * 0.3 * (1 - day));
    const grey = lerp(0.72, 0.36, rain) * lerp(1, 0.75, low);
    zen = mixC(zen, new Color3(grey * 0.92, grey * 0.96, grey * 1.04), smooth(0.4, 0.95, cov));
    hor = mixC(hor, new Color3(grey * 1.02, grey * 1.04, grey * 1.08), smooth(0.45, 0.95, cov));
    zen = mixC(zen, new Color3(0.004, 0.007, 0.016), nightK); hor = mixC(hor, new Color3(0.035, 0.032, 0.035), nightK); // Stadtschein am Horizont
    const sky = mixC(zen, hor, 0.5);
    // Wolken: beleuchtet / Schattenseite
    const cLit = mixC(mixC(new Color3(1.25, 1.22, 1.18), new Color3(1.3, 0.78, 0.5), low), new Color3(grey * 1.05, grey * 1.07, grey * 1.1), smooth(0.6, 1, cov));
    const cSh = mixC(new Color3(0.55, 0.6, 0.7), new Color3(grey * 0.62, grey * 0.65, grey * 0.7), smooth(0.5, 1, cov));
    const cn = 1 - nightK * 0.97;
    // Dunst: Farbe = Horizont, Dichte nach Wetter
    const fog = mixC(hor, new Color3(0.78, 0.82, 0.88).scale(lerp(1, 0.6, rain) * (1 - nightK * 0.95)), 0.35); // etwas heller/grauer als der Himmel: Dunst
    this.scene.fogColor.copyFrom(fog);
    this.scene.fogDensity = this.fogBase * (1 + cov * 0.8 + rain * 2.2) * (this.farK);
    const st: SkyState = {
      sunDir: s, zenith: zen, horizon: hor, sunCol: sunCol.scale(1.6 * day), fog, cloudLit: cLit.scale(cn * (0.25 + 0.75 * day)), cloudShade: cSh.scale(cn * (0.3 + 0.7 * day)),
      cover: cov, cloudDark: rain * 0.6, night: nightK, flash: w.flash, haze: lerp(14, 4, cov), disc: 22,
    };
    this.sky.set(st, dt);
    // Umgebungslicht: Himmel-Panorama, getönt nach Tageszeit/Wetter; Himmelslicht (Hemi) als weiche Aufhellung
    const amb = lerp(1, 0.06, nightK) * lerp(1, 0.8, rain);
    this.scene.environmentIntensity = this.envBase * amb;
    this.hemi.intensity = (0.32 + cov * 0.35) * amb + nightK * 0.13 + w.flash * 2.5; // Blitz hellt alles kurz auf // nachts etwas Mondlicht
    this.hemi.diffuse = mixC(mixC(sky, new Color3(1, 1, 1), 0.4), new Color3(0.45, 0.55, 0.85), nightK);
    this.hemi.groundColor = mixC(new Color3(0.3, 0.29, 0.26), new Color3(0.06, 0.05, 0.05), nightK);
    // Spiegelungen der Umgebung tönen (Abendrot, grauer Regenhimmel, Nacht) – nur bei merklicher Änderung
    const tint = mixC(mixC(new Color3(1, 1, 1), new Color3(1.05, 0.78, 0.62), low * day), new Color3(0.78, 0.8, 0.84), smooth(0.5, 1, cov));
    const key = Math.round(tint.r * 50) * 10000 + Math.round(tint.g * 50) * 100 + Math.round(tint.b * 50);
    if (key !== this.lastTint) { this.lastTint = key; this.tintReflections(tint); }
    // Belichtung: wie eine Kamera mit Automatik – nachts und bei Regen etwas heller belichten
    this.pipeline.imageProcessing.exposure = this.exposureBase * lerp(1, 1.8, nightK) * lerp(1, 1.15, cov * day) * lerp(1, 1.1, low * day);
    this.pipeline.imageProcessing.colorCurves!.globalSaturation = lerp(6, -12, rain) - nightK * 10;
  }
  /** Sichtweite (Weitsicht-Stufe) – Dunst dichter bei kurzer Sicht */
  setFar(m: number) { this.farK = Math.max(1, 3500 / m); }
  private tintReflections(t: Color3) {
    for (const m of this.scene.materials) {
      if (!(m instanceof PBRMaterial)) continue;
      let b = this.reflBase.get(m); if (!b) { b = m.reflectionColor.clone(); this.reflBase.set(m, b); }
      m.reflectionColor.set(b.r * t.r, b.g * t.g, b.b * t.b);
    }
  }
}

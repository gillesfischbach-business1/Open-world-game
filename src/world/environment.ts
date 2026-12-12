import {
  HDRCubeTexture, CubeTexture, SSRRenderingPipeline, Constants, DirectionalLight, HemisphericLight, Vector3, Color3, Color4, CascadedShadowGenerator,
  DefaultRenderingPipeline, SSAO2RenderingPipeline, ImageProcessingConfiguration, Scene, type Camera, type AbstractMesh,
} from '@babylonjs/core';
import type { Preset } from '../core/perf';
import { NightLights } from './night';

/**
 * Licht & Stimmung: echter Himmel (HDR-Panorama, CC0 Poly Haven) als Umgebungslicht und Spiegelung,
 * Sonne mit kaskadierten Schatten, Nachbearbeitung (Leuchten, Kantenglättung, Umgebungsverdeckung, Farbstimmung).
 */
export class Environment {
  sun: DirectionalLight; shadows: CascadedShadowGenerator | null = null; pipeline: DefaultRenderingPipeline; ssao: SSAO2RenderingPipeline | null = null;
  hour = 10.5;
  constructor(private scene: Scene, private camera: Camera, P: Preset) {
    const quality = P.shadows >= 2048 ? 'high' : P.shadows > 0 ? 'mid' : 'low', ultra = P.shadows >= 4096;
    // vorgefilterter Himmel (.env, tools/sky/make_env.js): ~6× kleiner als .hdr und ohne Umrechnung beim Start; ?noenv = Original-HDR
    const env = !new URLSearchParams(location.search).has('noenv');
    const hdrQ = new URLSearchParams(location.search).get('hdr'); if (hdrQ === '1k' || hdrQ === '2k') P = { ...P, hdr: hdrQ }; // Werkzeug: Himmelsgröße erzwingen
    // nur die kleine Fassung (Handys) als .env – die große .env-Fassung wurde nie fertig (Start hing), PCs laden das HDR
    const hdr = env && P.hdr === '1k' ? CubeTexture.CreateFromPrefilteredData('./assets/hdri/sky_1k.env', scene)
      : new HDRCubeTexture(P.hdr === '1k' ? './assets/hdri/sky_1k.hdr' : './assets/hdri/sky_2k.hdr', scene, P.hdr === '1k' ? 128 : 256, false, true, false, true);
    scene.environmentTexture = hdr; scene.environmentIntensity = 0.9;
    const sky = scene.createDefaultSkybox(hdr, true, 6000, 0, false); if (sky) sky.infiniteDistance = true;
    scene.clearColor = new Color4(0.6, 0.7, 0.85, 1);
    const hemi = new HemisphericLight('himmelslicht', new Vector3(0, 1, 0), scene); hemi.intensity = 0.85; hemi.groundColor = new Color3(0.35, 0.33, 0.3); // Kunst-Abnahme: Schattenseiten nicht zu dunkel
    this.sun = new DirectionalLight('sonne', new Vector3(-0.5, -0.8, 0.35).normalize(), scene);
    this.sun.intensity = 3.2; this.sun.diffuse = new Color3(1, 0.95, 0.86);
    if (P.shadows > 0) {
      const csm = new CascadedShadowGenerator(P.shadows, this.sun);
      csm.numCascades = quality === 'high' ? 4 : 2; csm.lambda = 0.85; csm.shadowMaxZ = ultra ? 400 : quality === 'high' ? 260 : 110;
      csm.autoCalcDepthBounds = false; csm.stabilizeCascades = true; csm.usePercentageCloserFiltering = true; csm.filteringQuality = ultra ? CascadedShadowGenerator.QUALITY_HIGH : CascadedShadowGenerator.QUALITY_MEDIUM;
      csm.bias = 0.004; csm.normalBias = 0.02;
      this.shadows = csm;
    }
    // Atmosphäre: leichter Dunst in der Ferne
    scene.fogMode = Scene.FOGMODE_EXP2; scene.fogDensity = 0.0016; scene.fogColor = new Color3(0.72, 0.78, 0.86);
    // Nachbearbeitung
    const p = this.pipeline = new DefaultRenderingPipeline('bild', true, scene, [camera]);
    p.samples = P.msaa; p.fxaaEnabled = P.msaa === 1;
    p.bloomEnabled = P.bloom; p.bloomThreshold = 0.85; p.bloomWeight = 0.35; p.bloomKernel = 48; p.bloomScale = 0.5;
    p.imageProcessingEnabled = true;
    const ip = p.imageProcessing; ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 1.05; ip.contrast = 1.12; ip.vignetteEnabled = true; ip.vignetteWeight = 1.4; ip.vignetteColor = new Color4(0, 0, 0, 0);
    ip.colorCurvesEnabled = true; ip.colorCurves!.globalSaturation = 12; ip.colorCurves!.highlightsHue = 35; ip.colorCurves!.highlightsDensity = 12; ip.colorCurves!.shadowsHue = 215; ip.colorCurves!.shadowsDensity = 10;
    p.sharpenEnabled = quality === 'high'; if (p.sharpenEnabled) p.sharpen.edgeAmount = 0.25;
    if (P.ssao) this.setSSAO(true);
    if (P.ssr) { // Spiegelungen (Glasfassaden, Autos, Pfützen-Optik)
      const ssr = new SSRRenderingPipeline('spiegel', scene, [camera], false, Constants.TEXTURETYPE_UNSIGNED_BYTE);
      ssr.thickness = 0.4; ssr.selfCollisionNumSkip = 2; ssr.enableAutomaticThicknessComputation = false; ssr.blurDispersionStrength = 0.03;
      ssr.roughnessFactor = 0.15; ssr.enableSmoothReflections = true; ssr.step = 2; ssr.maxSteps = 120; ssr.maxDistance = 400; ssr.strength = 1; ssr.reflectionSpecularFalloffExponent = 2;
    }
  }
  /** Schatten an/aus (zur Laufzeit) */
  setShadows(on: boolean) { this.scene.shadowsEnabled = on && !!this.shadows; }
  /** Umgebungsverdeckung an/aus (wird bei Bedarf erzeugt bzw. entfernt) */
  setSSAO(on: boolean) {
    if (on && !this.ssao) { const s = this.ssao = new SSAO2RenderingPipeline('ao', this.scene, { ssaoRatio: 0.5, blurRatio: 0.5 }, [this.camera], true); s.radius = 0.55; s.totalStrength = 0.9; s.samples = 16; s.maxZ = 80; s.expensiveBlur = true; /* kleiner Radius: kein Schleier um Autos/Figuren */ }
    else if (!on && this.ssao) { this.ssao.dispose(); this.ssao = null; }
  }
  setBloom(on: boolean) { this.pipeline.bloomEnabled = on; }
  /** gesamte Nachbearbeitung (Farbkorrektur, Kantenglättung, Leuchten) an/aus */
  setPost(on: boolean) {
    const m = this.scene.postProcessRenderPipelineManager;
    if (on) m.attachCamerasToRenderPipeline('bild', this.camera); else m.detachCamerasFromRenderPipeline('bild', this.camera);
  }
  addCasters(meshes: AbstractMesh[]) { if (this.shadows) for (const m of meshes) this.shadows.addShadowCaster(m, true); }
  /** Sonne nach Tageszeit (Stunde 0–24) */
  setHour(h: number) {
    this.hour = h; const day = (h - 6.3) / 13.6, ang = day * Math.PI, el = Math.sin(ang) * 0.9;
    const dir = new Vector3(Math.cos(ang) * 0.8, -Math.max(0.08, el), 0.45).normalize();
    this.sun.direction = dir; this.sun.intensity = 3.4 * Math.max(0, Math.min(1, el * 2.5));
    const warm = 1 - Math.min(1, el * 2); this.sun.diffuse = new Color3(1, 0.95 - warm * 0.25, 0.86 - warm * 0.4);
    this.scene.environmentIntensity = (0.45 + 0.65 * Math.max(0, Math.min(1, el * 3))) * (1 - NightLights.darkness(h) * 0.8); // nachts kaum Himmelslicht
  }
}

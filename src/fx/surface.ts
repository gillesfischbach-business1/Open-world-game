import { MaterialPluginBase, ShaderLanguage, type Material, type MaterialDefines, type UniformBuffer } from '@babylonjs/core';

/**
 * Gemeinsamer Zustand für alle Oberflächen-Effekte (wird von Wetter und Tageszeit gesetzt, von den Shadern gelesen).
 * Ein Objekt für alle Materialien: Wetterwechsel kostet keine Shader-Neuübersetzung, nur Zahlen.
 */
export const FX = {
  wet: 0,        // Nässe 0 … 1 (dunkler, glänzender)
  puddle: 0,     // Pfützen 0 … 1 (stehendes Wasser in Senken)
  rain: 0,       // Regenstärke 0 … 1 (Ringe in Pfützen)
  time: 0,       // Sekunden (Wind, Ringe)
  wind: 1,       // Windstärke 0 … 2
};

/** Art der Oberfläche: 0 = hart (Asphalt, Pflaster, Beton), 1 = Rasen/Erde, 2 = Wand (senkrecht) */
export type SurfaceKind = 0 | 1 | 2;

// ---------------- Rauschen (prozedural, keine Textur nötig) ----------------
const NOISE_GLSL = `
float sfxHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float sfxNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfxHash(i), sfxHash(i + vec2(1.0, 0.0)), u.x), mix(sfxHash(i + vec2(0.0, 1.0)), sfxHash(i + vec2(1.0, 1.0)), u.x), u.y); }
float sfxFbm(vec2 p) { return sfxNoise(p) * 0.55 + sfxNoise(p * 2.13 + 7.1) * 0.3 + sfxNoise(p * 4.71 + 3.3) * 0.15; }
`;
const NOISE_WGSL = `
fn sfxHash(q: vec2f) -> f32 { var p = fract(q * vec2f(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
fn sfxNoise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sfxHash(i), sfxHash(i + vec2f(1.0, 0.0)), u.x), mix(sfxHash(i + vec2f(0.0, 1.0)), sfxHash(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn sfxFbm(p: vec2f) -> f32 { return sfxNoise(p) * 0.55 + sfxNoise(p * 2.13 + 7.1) * 0.3 + sfxNoise(p * 4.71 + 3.3) * 0.15; }
`;

/**
 * Oberflächen-Erweiterung für PBR-Materialien (läuft mit WebGL2 und WebGPU):
 * - Makro-Variation: großflächige Helligkeits-/Farbschwankung in Weltkoordinaten → keine sichtbaren Textur-Kacheln
 * - Nässe: dunklere Farbe, glattere Oberfläche (Spiegelung des Himmels)
 * - Pfützen (nur harte, waagrechte Flächen, ab Stufe mid): glatter Wasserfilm mit Regenringen
 */
export class SurfacePlugin extends MaterialPluginBase {
  /** Stärke der Makro-Variation (0 … 0.4) und Maßstab in 1/m */
  macro = 0.16; macroScale = 0.035; hue = 0.5; porosity = 1;
  constructor(material: Material, private kind: SurfaceKind, private useMacro: boolean, private usePuddles: boolean) {
    super(material, 'Oberflaeche', 210, { SFX: false, SFX_MACRO: false, SFX_PUDDLE: false, SFX_GRASS: false, SFX_WALL: false });
    this.doNotSerialize = true; // Kopien (material.clone) bekommen die Erweiterung nicht mit
    this._enable(true);
  }
  getClassName() { return 'SurfacePlugin'; }
  isCompatible(lang: ShaderLanguage) { return lang === ShaderLanguage.GLSL || lang === ShaderLanguage.WGSL; }
  prepareDefines(d: MaterialDefines) {
    d.SFX = true; d.SFX_MACRO = this.useMacro; d.SFX_PUDDLE = this.usePuddles && this.kind === 0;
    d.SFX_GRASS = this.kind === 1; d.SFX_WALL = this.kind === 2;
  }
  getUniforms() { return { ubo: [{ name: 'sfxA', size: 4, type: 'vec4' }, { name: 'sfxB', size: 4, type: 'vec4' }] }; }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4('sfxA', FX.wet * this.porosity, FX.puddle, FX.time, this.macro);
    ubo.updateFloat4('sfxB', FX.rain, this.macroScale, this.hue, 0);
  }
  getCustomCode(shaderType: string, lang?: ShaderLanguage): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    const W = lang === ShaderLanguage.WGSL;
    if (W) return {
      CUSTOM_FRAGMENT_DEFINITIONS: NOISE_WGSL,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
#ifdef SFX
let sfxP = fragmentInputs.vPositionW.xz;
#ifdef SFX_MACRO
let sfxM = sfxFbm(sfxP * uniforms.sfxB.y);
surfaceAlbedo *= mix(1.0 - uniforms.sfxA.w, 1.0 + uniforms.sfxA.w * 0.7, sfxM);
#ifdef SFX_GRASS
surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * vec3f(1.18, 1.02, 0.62), smoothstep(0.42, 0.85, sfxNoise(sfxP * 0.05 + 3.0)) * uniforms.sfxB.z);
#endif
#endif
var sfxWet = uniforms.sfxA.x;
#ifdef SFX_WALL
sfxWet *= 0.55 + 0.45 * sfxNoise(vec2f(fragmentInputs.vPositionW.x + fragmentInputs.vPositionW.z, fragmentInputs.vPositionW.y * 0.15) * 1.7);
#endif
var sfxPud = 0.0;
#ifdef SFX_PUDDLE
let sfxUp = smoothstep(0.92, 0.98, normalize(fragmentInputs.vNormalW).y);
let sfxPn = 1.0 - sfxFbm(sfxP * 0.21 + 11.0);
sfxPud = smoothstep(0.66 - uniforms.sfxA.y * 0.2, 0.7 - uniforms.sfxA.y * 0.2, sfxPn) * sfxUp * uniforms.sfxA.y;
if (sfxPud > 0.01 && uniforms.sfxB.x > 0.01) {
  let sfxC = floor(sfxP * 1.6); let sfxF = fract(sfxP * 1.6) - 0.5;
  let sfxT = fract(uniforms.sfxA.z * 0.9 + sfxHash(sfxC) * 7.0);
  let sfxR = length(sfxF + (vec2f(sfxHash(sfxC + 3.1), sfxHash(sfxC + 5.7)) - 0.5) * 0.5);
  let sfxRing = sin(clamp((sfxR - sfxT * 0.45) * 40.0, -3.14159, 3.14159)) * (1.0 - sfxT) * step(abs(sfxR - sfxT * 0.45), 0.08);
  normalW = normalize(normalW + vec3f(sfxF.x, 0.0, sfxF.y) * sfxRing * 0.6 * uniforms.sfxB.x);
}
#endif
#ifdef SFX_GRASS
surfaceAlbedo *= mix(1.0, 0.72, sfxWet);
#else
surfaceAlbedo *= mix(1.0, 0.6, sfxWet);
#endif
surfaceAlbedo *= mix(1.0, 0.7, sfxPud);
#ifdef NORMAL
normalW = normalize(mix(normalW, normalize(fragmentInputs.vNormalW), sfxPud * 0.9));
#endif
#endif
`,
      '!var roughness: f32=reflectivityOut\\.roughness;': `$0
#ifdef SFX
#ifdef SFX_GRASS
roughness = mix(roughness, roughness * 0.75, sfxWet);
#else
roughness = mix(roughness, roughness * 0.35, sfxWet);
#endif
roughness = mix(roughness, 0.04, sfxPud); microSurface = 1.0 - roughness;
#endif
`,
    };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: NOISE_GLSL,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
#ifdef SFX
vec2 sfxP = vPositionW.xz;
#ifdef SFX_MACRO
float sfxM = sfxFbm(sfxP * sfxB.y);
surfaceAlbedo *= mix(1.0 - sfxA.w, 1.0 + sfxA.w * 0.7, sfxM);
#ifdef SFX_GRASS
surfaceAlbedo = mix(surfaceAlbedo, surfaceAlbedo * vec3(1.18, 1.02, 0.62), smoothstep(0.42, 0.85, sfxNoise(sfxP * 0.05 + 3.0)) * sfxB.z);
#endif
#endif
float sfxWet = sfxA.x;
#ifdef SFX_WALL
sfxWet *= 0.55 + 0.45 * sfxNoise(vec2(vPositionW.x + vPositionW.z, vPositionW.y * 0.15) * 1.7);
#endif
float sfxPud = 0.0;
#ifdef SFX_PUDDLE
float sfxUp = smoothstep(0.92, 0.98, normalize(vNormalW).y);
float sfxPn = 1.0 - sfxFbm(sfxP * 0.21 + 11.0);
sfxPud = smoothstep(0.66 - sfxA.y * 0.2, 0.7 - sfxA.y * 0.2, sfxPn) * sfxUp * sfxA.y;
if (sfxPud > 0.01 && sfxB.x > 0.01) {
  vec2 sfxC = floor(sfxP * 1.6); vec2 sfxF = fract(sfxP * 1.6) - 0.5;
  float sfxT = fract(sfxA.z * 0.9 + sfxHash(sfxC) * 7.0);
  float sfxR = length(sfxF + (vec2(sfxHash(sfxC + 3.1), sfxHash(sfxC + 5.7)) - 0.5) * 0.5);
  float sfxRing = sin(clamp((sfxR - sfxT * 0.45) * 40.0, -3.14159, 3.14159)) * (1.0 - sfxT) * step(abs(sfxR - sfxT * 0.45), 0.08);
  normalW = normalize(normalW + vec3(sfxF.x, 0.0, sfxF.y) * sfxRing * 0.6 * sfxB.x);
}
#endif
#ifdef SFX_GRASS
surfaceAlbedo *= mix(1.0, 0.72, sfxWet);
#else
surfaceAlbedo *= mix(1.0, 0.6, sfxWet);
#endif
surfaceAlbedo *= mix(1.0, 0.7, sfxPud);
#ifdef NORMAL
normalW = normalize(mix(normalW, normalize(vNormalW), sfxPud * 0.9));
#endif
#endif
`,
      '!float roughness=reflectivityOut\\.roughness;': `$0
#ifdef SFX
#ifdef SFX_GRASS
roughness = mix(roughness, roughness * 0.75, sfxWet);
#else
roughness = mix(roughness, roughness * 0.35, sfxWet);
#endif
roughness = mix(roughness, 0.04, sfxPud); microSurface = 1.0 - roughness;
#endif
`,
    };
  }
}

/**
 * Wind für Bäume und Gras: Kronen schwanken langsam, Blätter zittern (nur Eckpunkt-Shader, keine Physik).
 * Ausschlag wächst mit der Höhe über dem Stammfuß (lokale y-Koordinate).
 */
export class WindPlugin extends MaterialPluginBase {
  constructor(material: Material, private amp = 1, private from = 1.2) {
    super(material, 'Wind', 220, { WIND: false });
    this.doNotSerialize = true; // Kopien (material.clone) bekommen die Erweiterung nicht mit
    this._enable(true);
  }
  getClassName() { return 'WindPlugin'; }
  isCompatible(lang: ShaderLanguage) { return lang === ShaderLanguage.GLSL || lang === ShaderLanguage.WGSL; }
  prepareDefines(d: MaterialDefines) { d.WIND = true; }
  getUniforms() { return { ubo: [{ name: 'windP', size: 4, type: 'vec4' }] }; }
  bindForSubMesh(ubo: UniformBuffer) { ubo.updateFloat4('windP', FX.time, FX.wind * this.amp, this.from, 0); }
  getCustomCode(shaderType: string, lang?: ShaderLanguage): Record<string, string> | null {
    if (shaderType !== 'vertex') return null;
    if (lang === ShaderLanguage.WGSL) return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef WIND
{
  let wBase = finalWorld[3].xyz;
  let wH = max(0.0, positionUpdated.y - uniforms.windP.z);
  let wPh = dot(wBase.xz, vec2f(0.21, 0.17));
  let wT = uniforms.windP.x;
  let wSway = sin(wT * 0.9 + wPh) * 0.6 + sin(wT * 1.7 + wPh * 1.3) * 0.3;
  let wFlut = sin(wT * 6.0 + dot(worldPos.xyz, vec3f(1.7, 1.1, 1.3))) * 0.08;
  let wA = uniforms.windP.y * wH * 0.022;
  worldPos = vec4f(worldPos.x + (wSway * 0.9 + wFlut) * wA, worldPos.y + wFlut * wA * 0.5, worldPos.z + (wSway * 0.45 + wFlut) * wA, worldPos.w);
}
#endif
`,
    };
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef WIND
{
  vec3 wBase = finalWorld[3].xyz;
  float wH = max(0.0, positionUpdated.y - windP.z);
  float wPh = dot(wBase.xz, vec2(0.21, 0.17));
  float wT = windP.x;
  float wSway = sin(wT * 0.9 + wPh) * 0.6 + sin(wT * 1.7 + wPh * 1.3) * 0.3;
  float wFlut = sin(wT * 6.0 + dot(worldPos.xyz, vec3(1.7, 1.1, 1.3))) * 0.08;
  float wA = windP.y * wH * 0.022;
  worldPos.xyz += vec3((wSway * 0.9 + wFlut) * wA, wFlut * wA * 0.5, (wSway * 0.45 + wFlut) * wA);
}
#endif
`,
    };
  }
}

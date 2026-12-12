/**
 * Anime-Shader (Cel-Shading) für die ganze Welt.
 *  - drei harte Lichtstufen statt weichem Verlauf, warmes Randlicht (wie in Anime-Filmen)
 *  - Himmels-/Bodenfarbe als Umgebungslicht, Nebel in Horizontfarbe
 *  - Grauer Schleier: Sättigung je Bezirk (sanft überblendet) → Welt wird bunt, wenn man hilft
 *  - Nachtleuchten (Fenster, Laternen) über den Alpha-Kanal der Eckpunktfarbe
 *  - Figuren (Thin-Instances): Einfärbung pro Instanz + Anime-Augen direkt im Shader gezeichnet
 * Läuft unter WebGL2 und WebGL1, braucht keine Texturen (winziger Download).
 */
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Constants } from '@babylonjs/core/Engines/constants';
import { makeMaterialPixels, makeCloudPixels, MAT_COUNT } from './textures';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';

/** Erzeugt die Material-Texturen (WebGL2). size 256 (Handy) oder 512 (stark). */
export function makeMaterialTexture(scene: Scene, size: number, aniso: number): BaseTexture | null {
  const eng = scene.getEngine();
  if (eng.version < 2) return null;
  const t = new RawTexture2DArray(makeMaterialPixels(size), size, size, MAT_COUNT, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE; t.anisotropicFilteringLevel = aniso;
  return t;
}

const VS = /* glsl */`
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec4 color; attribute vec2 uv; attribute vec2 uv2;
varying vec2 vUV; varying float vM; varying float vM2;
#ifdef INST
attribute vec4 iColor;
#endif
#include<instancesDeclaration>
uniform mat4 viewProjection; uniform float uTime; uniform float uSway; uniform vec4 uDist[7];
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL; varying float vS;
// Grauer Schleier: Sättigung je Bezirk, weich überblendet (pro Eckpunkt – spart Pixel-Arbeit auf dem Handy)
float districtSat(vec3 p){
  float ws = 0.0, s = 0.0;
  for (int i = 0; i < 7; i++) { vec2 d = p.xz - uDist[i].xy; float q = dot(d, d) / (uDist[i].z * uDist[i].z); float w = 1.0 / (q * q * q + 0.002); ws += w; s += w * uDist[i].w; }
  return s / ws;
}

#ifdef INST
varying vec4 vI;
#endif
void main(){
  #include<instancesVertex>
  vec4 wp = finalWorld * vec4(position, 1.0);
#ifndef INST
  // Wind: Blätter (grüne, hohe Teile) wiegen sich leicht
  float leaf = step(0.5, color.g - max(color.r, color.b)) * step(2.5, position.y);
  wp.x += leaf * uSway * sin(uTime * 1.7 + wp.z * 0.3) * 0.12;
#endif
  vW = wp.xyz; vN = normalize(mat3(finalWorld) * normal); vC = color; vL = position; vUV = uv; vM = uv2.x; vM2 = uv2.y; vS = districtSat(wp.xyz);
#ifdef INST
  vI = iColor;
#endif
  gl_Position = viewProjection * wp;
}`;

const FS = /* glsl */`
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL; varying vec2 vUV; varying float vM; varying float vM2; varying float vS;
#ifdef TEX
precision highp sampler2DArray;
uniform sampler2DArray uTex;
#endif
#ifdef INST
varying vec4 vI;
#endif
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGround;
uniform vec3 uFog; uniform float uFogDen; uniform vec3 uCam; uniform float uNight; uniform float uTime;
uniform float uHi; uniform vec3 uShade;
uniform vec4 uGrade; uniform vec2 uRes; uniform vec4 uTint;
// Farbabstimmung (statt Nachbearbeitung): Kontrast, Sättigung, sanfte Vignette
vec3 grade(vec3 c){
  c = (c - 0.5) * uGrade.x + 0.5;
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uGrade.y);
  vec2 sp = gl_FragCoord.xy / uRes - 0.5;
  c = mix(c, c * uTint.rgb, uTint.a);   // Fotofilter (sonst aus)
  return c * (1.0 - uGrade.z * dot(sp, sp));
}
void main(){
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
  vec3 base = vC.rgb; float glow = 0.0;
#ifdef INST
  base = mix(vC.rgb, vI.rgb, vC.a);
  glow = vI.a < -0.5 ? 1.0 : 0.0;   // leuchtende Objekte (Farbtropfen, Funken)
  if (vI.a > 0.5 && vL.z > 0.0) {             // Gesicht: Kopf hat Radius 0.3, Gesicht zeigt nach +z
    vec2 p = vL.xy / 0.3;
    float blink = step(0.985, fract(uTime * 0.23 + vI.a * 7.13));
    for (int k = 0; k < 2; k++) {
      vec2 e = (p - vec2(k == 0 ? -0.36 : 0.36, -0.02)) / vec2(0.17, mix(0.25, 0.03, blink));
      float r = dot(e, e);
      if (r < 1.0) {
        vec3 iris = mix(vec3(0.07, 0.05, 0.12), vec3(0.25, 0.55, 0.75), smoothstep(0.1, -0.9, e.y));
        base = r > 0.78 ? vec3(0.05, 0.04, 0.08) : iris;
        if (length(e - vec2(-0.3, 0.45)) < 0.32 || length(e - vec2(0.25, -0.35)) < 0.14) base = vec3(1.0);
      }
    }
    vec2 m = (p - vec2(0.0, -0.42)) / vec2(0.09, 0.025); if (dot(m, m) < 1.0) base = vec3(0.55, 0.2, 0.22);
    vec2 b1 = (vec2(abs(p.x), p.y) - vec2(0.52, -0.28)) / vec2(0.13, 0.06); if (dot(b1, b1) < 1.0) base = mix(base, vec3(1.0, 0.45, 0.5), 0.45);
  }
#elif defined(TERRAIN)
  glow = 0.0;
#else
  glow = vC.a;
#endif
#ifdef TEX
#ifdef TERRAIN
  // Gelände: Gras überall, dazu Ufer-Erde (vM), Fels an Hängen (vM2, senkrecht projiziert), Platten am Hauptplatz (vC.a)
  vec3 tg = texture(uTex, vec3(vUV / 6.0, 9.0)).rgb;
  if (vM > 0.01) tg = mix(tg, texture(uTex, vec3(vUV / 4.0, 10.0)).rgb, vM);
  if (vM2 > 0.01) tg = mix(tg, texture(uTex, vec3(vec2(vW.x + vW.z, vW.y) / 3.2, 2.0)).rgb, vM2);
  if (vC.a > 0.01) tg = mix(tg, texture(uTex, vec3(vUV / 2.4, 8.0)).rgb, vC.a);
  base *= tg * 2.0;
#else
  if (vM > 0.5) base *= texture(uTex, vec3(vUV, floor(vM + 0.5))).rgb * 2.0;   // gemaltes Material
#endif
#endif
  // Anime-Licht: zwei harte Stufen, Schatten farbig (kühles Violett am Tag, Rosa am Abend) statt grau,
  // Helligkeit bleibt unter 1 → nur Leuchtendes (Laternen, Fenster nachts, Farbtropfen) strahlt im Bloom.
  float ndl = dot(n, uSun);
  float lit = smoothstep(-0.03, 0.04, ndl) * 0.8 + smoothstep(0.42, 0.48, ndl) * 0.2;
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 col = base * (mix(uShade, uSunCol, lit) * 0.86 + amb * 0.16);
  vec3 v = normalize(uCam - vW);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 4.0) * (0.35 + 0.65 * lit);
  col += rim * uHi * mix(uSky, uSunCol, 0.6) * 0.22;
  col += base * glow * (0.2 + uNight * 2.4);
  // Grauer Schleier (vS < 1 entsättigt, > 1 leuchtet bunter)
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l) * vec3(0.93, 0.95, 1.0), col, vS);
  // Luftperspektive: Nahbereich klar, ab ~45 m gehen Dinge weich in die Horizontfarbe über
  float d = length(uCam - vW);
  float f = 1.0 - exp2(-max(d - 45.0, 0.0) * uFogDen * 1.7);
  col = mix(col, uFog, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(grade(col), 1.0);
}`;

const WATER_FS = /* glsl */`
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL; varying vec2 vUV; varying float vM; varying float vM2;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uFog; uniform float uFogDen; uniform vec3 uCam; uniform float uTime; uniform float uNight;
uniform float uClean; varying float vS;
uniform vec4 uGrade; uniform vec2 uRes; uniform vec4 uTint;
// Farbabstimmung (statt Nachbearbeitung): Kontrast, Sättigung, sanfte Vignette
vec3 grade(vec3 c){
  c = (c - 0.5) * uGrade.x + 0.5;
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uGrade.y);
  vec2 sp = gl_FragCoord.xy / uRes - 0.5;
  c = mix(c, c * uTint.rgb, uTint.a);   // Fotofilter (sonst aus)
  return c * (1.0 - uGrade.z * dot(sp, sp));
}

void main(){
  vec2 p = vW.xz;
  float w1 = sin(p.x * 0.9 + uTime * 1.3 + sin(p.y * 0.4)) * sin(p.y * 0.7 - uTime * 1.9);
  float stripe = smoothstep(0.82, 0.9, w1);
  vec3 deep = mix(vec3(0.33, 0.36, 0.30), vec3(0.08, 0.42, 0.62), uClean);
  vec3 shallow = mix(vec3(0.5, 0.52, 0.45), vec3(0.3, 0.8, 0.85), uClean);
  vec3 col = mix(deep, shallow, 0.5 + 0.5 * sin(p.x * 0.2 + p.y * 0.05));
  vec3 v = normalize(uCam - vW);
  float fres = pow(1.0 - max(v.y, 0.0), 3.0);
  col = mix(col, uSky * 1.1, fres * 0.6);
  vec3 h = normalize(uSun + v); col += uSunCol * pow(max(h.y, 0.0), 120.0) * 1.5;
  col += vec3(1.0) * stripe * 0.35 * (0.4 + 0.6 * uSunCol.r);
  col += vec3(1.0, 0.8, 0.5) * uNight * 0.08 * stripe;
  float l = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(vec3(l), col, vS);
  float d = length(uCam - vW); col = mix(col, uFog, clamp(1.0 - exp2(-max(d - 45.0, 0.0) * uFogDen * 1.7), 0.0, 1.0));
  gl_FragColor = vec4(grade(col), 0.9);
}`;

const SKY_VS = /* glsl */`
precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vD;
void main(){ vD = position; gl_Position = worldViewProjection * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
const SKY_FS = /* glsl */`
precision highp float; varying vec3 vD;
uniform vec3 uTop; uniform vec3 uFog; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uTime; uniform float uNight; uniform float uClouds; uniform sampler2D uCloud;
uniform vec4 uGrade; uniform vec2 uRes; uniform vec4 uTint;
// Farbabstimmung (statt Nachbearbeitung): Kontrast, Sättigung, sanfte Vignette
vec3 grade(vec3 c){
  c = (c - 0.5) * uGrade.x + 0.5;
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uGrade.y);
  vec2 sp = gl_FragCoord.xy / uRes - 0.5;
  c = mix(c, c * uTint.rgb, uTint.a);   // Fotofilter (sonst aus)
  return c * (1.0 - uGrade.z * dot(sp, sp));
}

float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vD); float y = max(d.y, 0.0);
  vec3 col = mix(uFog, uTop, pow(y, 0.55));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.25);
  if (uClouds > 0.5 && d.y > 0.01) {
    // gemalte Cumulus-Wolken: Dichte + heller Oberrand aus der Wolkenkarte, langsam ziehend
    vec2 cp = d.xz / (d.y + 0.12) * 0.32 + vec2(uTime * 0.0016, uTime * 0.0006);
    vec2 cl = texture2D(uCloud, cp).rg;
    float a = cl.r * smoothstep(0.01, 0.16, d.y);
    vec3 lit = mix(vec3(1.0, 0.99, 0.97), uSunCol * 1.05 + 0.12, 0.38);
    vec3 shd = mix(uFog, uTop, 0.35) * 0.95 + 0.06;
    vec3 cc = mix(shd, lit, smoothstep(0.42, 0.62, cl.g)) * (1.0 - uNight * 0.78);
    col = mix(col, cc, a * 0.95);
  }
  // Sterne nachts
  float st = step(0.9965, h(floor(d.xz / (d.y + 0.3) * 160.0))) * uNight * smoothstep(0.05, 0.3, d.y);
  col += vec3(st);
  gl_FragColor = vec4(grade(col), 1.0);
}`;

Effect.ShadersStore.toonVertexShader = VS;
Effect.ShadersStore.toonFragmentShader = FS;
Effect.ShadersStore.waterFragmentShader = WATER_FS;
Effect.ShadersStore.skyVertexShader = SKY_VS;
Effect.ShadersStore.skyFragmentShader = SKY_FS;

const BASE_ATTR = ['position', 'normal', 'color', 'uv', 'uv2'];
export const COMMON_U = ['world', 'viewProjection', 'uTime', 'uSway', 'uSun', 'uSunCol', 'uSky', 'uGround', 'uFog', 'uFogDen', 'uCam', 'uNight', 'uDist', 'uHi', 'uClean', 'uShade', 'uGrade', 'uRes', 'uTint'];

/** Gemeinsame Werte (Licht, Nebel, Bezirke) für alle Materialien */
export class Look {
  sun = new Vector3(0.4, 0.8, 0.3).normalize(); sunCol = new Color3(1, 0.95, 0.85); sky = new Color3(0.55, 0.7, 0.95); ground = new Color3(0.35, 0.3, 0.28);
  fog = new Color3(0.75, 0.85, 0.95); shadeCol = new Color3(0.5, 0.5, 0.65);
  /** Kontrast, Sättigung, Vignette */
  grade = new Vector4(1.06, 1.08, 0.5, 0); tint = new Vector4(1, 1, 1, 0); private res = new Vector2(1, 1); top = new Color3(0.25, 0.5, 0.95); fogDen = 0.0024; night = 0; time = 0; hi = 1; clean = 0.2; clouds = 1;
  dist: Vector4[] = []; private mats: ShaderMaterial[] = []; sky_?: ShaderMaterial;
  /** Material-Texturen (Texture2DArray) – nur unter WebGL2 */
  tex: BaseTexture | null = null;
  constructor(private scene: Scene) {}

  toon(name: string, inst = false, extra: string[] = []) {
    const defines = [...(inst ? ['#define INST'] : []), ...(this.tex ? ['#define TEX'] : []), ...extra.map(d => '#define ' + d)];
    const m = new ShaderMaterial(name, this.scene, { vertex: 'toon', fragment: 'toon' }, {
      attributes: [...BASE_ATTR, ...(inst ? ['iColor'] : [])], uniforms: COMMON_U, samplers: this.tex ? ['uTex'] : [], defines,
    });
    if (this.tex) m.setTexture('uTex', this.tex);
    m.backFaceCulling = true; this.mats.push(m); return m;
  }
  /** fremdes Material (z. B. Figuren) anmelden: bekommt pro Bild dieselben Licht-/Nebel-Uniforms */
  register(m: ShaderMaterial) { this.mats.push(m); if (this.tex && m.options.samplers.includes('uTex')) m.setTexture('uTex', this.tex); return m; }
  water() {
    const m = new ShaderMaterial('wasser', this.scene, { vertex: 'toon', fragment: 'water' }, { attributes: BASE_ATTR, uniforms: COMMON_U, needAlphaBlending: true });
    m.backFaceCulling = false; this.mats.push(m); return m;
  }
  skyMat() {
    const m = new ShaderMaterial('himmel', this.scene, { vertex: 'sky', fragment: 'sky' }, { attributes: ['position'], uniforms: ['worldViewProjection', 'uTop', 'uFog', 'uSun', 'uSunCol', 'uTime', 'uNight', 'uClouds', 'uGrade', 'uRes', 'uTint'], samplers: ['uCloud'] });
    const ct = new RawTexture(makeCloudPixels(512), 512, 512, Constants.TEXTUREFORMAT_RGBA, this.scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    ct.wrapU = ct.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE; m.setTexture('uCloud', ct);
    m.backFaceCulling = false; m.disableDepthWrite = true; this.sky_ = m; return m;
  }

  /** einmal pro Bild */
  private flat = new Float32Array(28);
  apply(cam: Vector3) {
    const flat = this.flat; this.dist.forEach((d, i) => { flat[i * 4] = d.x; flat[i * 4 + 1] = d.y; flat[i * 4 + 2] = d.z; flat[i * 4 + 3] = d.w; });
    const eng = this.scene.getEngine(); this.res.set(eng.getRenderWidth(), eng.getRenderHeight());
    for (const m of this.mats) {
      m.setFloat('uTime', this.time); m.setFloat('uSway', 1); m.setVector3('uSun', this.sun); m.setColor3('uSunCol', this.sunCol);
      m.setColor3('uSky', this.sky); m.setColor3('uGround', this.ground); m.setColor3('uFog', this.fog); m.setFloat('uFogDen', this.fogDen);
      m.setVector3('uCam', cam); m.setFloat('uNight', this.night); m.setFloat('uHi', this.hi); m.setFloat('uClean', this.clean); m.setColor3('uShade', this.shadeCol); m.setArray4('uDist', flat as unknown as number[]); m.setVector4('uGrade', this.grade); m.setVector2('uRes', this.res); m.setVector4('uTint', this.tint);
    }
    const s = this.sky_;
    if (s) { s.setColor3('uTop', this.top); s.setColor3('uFog', this.fog); s.setVector3('uSun', this.sun); s.setColor3('uSunCol', this.sunCol); s.setFloat('uTime', this.time); s.setFloat('uNight', this.night); s.setFloat('uClouds', this.clouds); s.setVector4('uGrade', this.grade); s.setVector2('uRes', this.res); s.setVector4('uTint', this.tint); }
  }
}

// ---------------- Tageszeit ----------------
type Key = { t: number; top: string; fog: string; sun: string; sky: string; ground: string; shade: string };
const KEYS: Key[] = [
  { t: 0.00, top: '#0b1030', fog: '#1d2450', sun: '#3a4a90', sky: '#2a3570', ground: '#14142a', shade: '#2a2e58' }, // Mitternacht
  { t: 0.22, top: '#2a3a80', fog: '#e88aa0', sun: '#ff9a6a', sky: '#8a7ab0', ground: '#4a3a50', shade: '#6a4a78' }, // Morgenrot
  { t: 0.30, top: '#4a8ae8', fog: '#ffd6b8', sun: '#ffe2b0', sky: '#9ab8e8', ground: '#5a5048', shade: '#7a7aa8' },
  { t: 0.45, top: '#2f7ff0', fog: '#bfe2ff', sun: '#fff6e6', sky: '#9cc6ff', ground: '#6a6250', shade: '#8e90c4' }, // Mittag
  { t: 0.68, top: '#3a6ad8', fog: '#f4cfb0', sun: '#ffd8aa', sky: '#a8b4e0', ground: '#6a5048', shade: '#9283b0' },
  { t: 0.76, top: '#3a3080', fog: '#e8907e', sun: '#ff8a58', sky: '#b878a8', ground: '#4a3442', shade: '#6a5290' }, // Abendrot (Anime-Sonnenuntergang)
  { t: 0.84, top: '#14184a', fog: '#4a3a7a', sun: '#6070c0', sky: '#3a3a80', ground: '#1e1a34', shade: '#2e2e5a' },
  { t: 1.00, top: '#0b1030', fog: '#1d2450', sun: '#3a4a90', sky: '#2a3570', ground: '#14142a', shade: '#2a2e58' },
];
const c3 = (h: string) => Color3.FromHexString(h);
type KC = { top: Color3; fog: Color3; sun: Color3; sky: Color3; ground: Color3; shade: Color3 };
const KC: KC[] = KEYS.map(k => ({ top: c3(k.top), fog: c3(k.fog), sun: c3(k.sun), sky: c3(k.sky), ground: c3(k.ground), shade: c3(k.shade) }));
/** Ohne Speicher-Neuanlage pro Bild: schreibt direkt in die Farben von Look */
export function setTimeOfDay(look: Look, t: number) {
  t = ((t % 1) + 1) % 1;
  let i = 0; while (KEYS[i + 1].t < t) i++;
  const a = KC[i], b = KC[i + 1], f = (t - KEYS[i].t) / (KEYS[i + 1].t - KEYS[i].t);
  Color3.LerpToRef(a.top, b.top, f, look.top); Color3.LerpToRef(a.fog, b.fog, f, look.fog); Color3.LerpToRef(a.sun, b.sun, f, look.sunCol);
  Color3.LerpToRef(a.sky, b.sky, f, look.sky); Color3.LerpToRef(a.ground, b.ground, f, look.ground); Color3.LerpToRef(a.shade, b.shade, f, look.shadeCol);
  const ang = (t - 0.25) * Math.PI * 2, el = Math.sin(ang);
  // nachts scheint der Mond aus der Gegenrichtung
  if (el > -0.05) look.sun.set(Math.cos(ang) * 0.8, Math.max(el, 0.08), 0.45); else look.sun.set(-Math.cos(ang) * 0.6, Math.max(-el, 0.25), -0.4);
  look.sun.normalize();
  look.night = Math.max(0, Math.min(1, (0.08 - el) / 0.3));
  if (el <= -0.05) look.sunCol.scaleInPlace(0.55);
}

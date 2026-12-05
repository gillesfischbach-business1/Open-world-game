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
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';

const VS = /* glsl */`
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec4 color;
#ifdef INST
attribute vec4 iColor;
#endif
#include<instancesDeclaration>
uniform mat4 viewProjection; uniform float uTime; uniform float uSway;
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL;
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
  vW = wp.xyz; vN = normalize(mat3(finalWorld) * normal); vC = color; vL = position;
#ifdef INST
  vI = iColor;
#endif
  gl_Position = viewProjection * wp;
}`;

const FS = /* glsl */`
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL;
#ifdef INST
varying vec4 vI;
#endif
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGround;
uniform vec3 uFog; uniform float uFogDen; uniform vec3 uCam; uniform float uNight; uniform float uTime;
uniform vec4 uDist[7]; uniform float uHi;
float districtSat(vec3 p){
  float ws = 0.0, s = 0.0;
  for (int i = 0; i < 7; i++) { vec2 d = p.xz - uDist[i].xy; float q = dot(d, d) / (uDist[i].z * uDist[i].z); float w = 1.0 / (q * q * q + 0.002); ws += w; s += w * uDist[i].w; }
  return s / ws;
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
#else
  glow = vC.a;
#endif
  float ndl = dot(n, uSun);
  float lit = smoothstep(-0.02, 0.06, ndl) * 0.62 + smoothstep(0.42, 0.5, ndl) * 0.38;   // harte Anime-Stufen
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 col = base * (amb * 0.55 + uSunCol * lit * 0.72);
  vec3 v = normalize(uCam - vW);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  col += rim * uHi * mix(uSky, uSunCol, 0.6) * 0.45;
  col += base * glow * (0.25 + uNight * 2.2);
  // Grauer Schleier
  float s = districtSat(vW);
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l) * vec3(0.93, 0.95, 1.0), col, s);
  col = mix(col, col * col * 1.6, 0.18 * s);                                                 // etwas mehr Leuchtkraft in bunten Bezirken
  float d = length(uCam - vW);
  float f = 1.0 - exp(-pow(d * uFogDen, 1.6));
  col = mix(col, uFog, clamp(f, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_FS = /* glsl */`
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec4 vC; varying vec3 vL;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uFog; uniform float uFogDen; uniform vec3 uCam; uniform float uTime; uniform float uNight;
uniform vec4 uDist[7]; uniform float uClean;
float districtSat(vec3 p){ float ws = 0.0, s = 0.0; for (int i = 0; i < 7; i++) { vec2 d = p.xz - uDist[i].xy; float q = dot(d, d) / (uDist[i].z * uDist[i].z); float w = 1.0 / (q * q * q + 0.002); ws += w; s += w * uDist[i].w; } return s / ws; }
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
  float s = districtSat(vW); float l = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(vec3(l), col, s);
  float d = length(uCam - vW); col = mix(col, uFog, clamp(1.0 - exp(-pow(d * uFogDen, 1.6)), 0.0, 1.0));
  gl_FragColor = vec4(col, 0.9);
}`;

const SKY_VS = /* glsl */`
precision highp float; attribute vec3 position; uniform mat4 worldViewProjection; varying vec3 vD;
void main(){ vD = position; gl_Position = worldViewProjection * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
const SKY_FS = /* glsl */`
precision highp float; varying vec3 vD;
uniform vec3 uTop; uniform vec3 uFog; uniform vec3 uSun; uniform vec3 uSunCol; uniform float uTime; uniform float uNight; uniform float uClouds;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 d = normalize(vD); float y = max(d.y, 0.0);
  vec3 col = mix(uFog, uTop, pow(y, 0.55));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 3.0 + pow(sd, 12.0) * 0.25);
  if (uClouds > 0.5 && d.y > 0.02) {
    vec2 cp = d.xz / (d.y + 0.15) * 2.2 + vec2(uTime * 0.01, 0.0);
    float c = n(cp) * 0.6 + n(cp * 2.3) * 0.3 + n(cp * 5.1) * 0.1;
    float cl = smoothstep(0.55, 0.6, c) * smoothstep(0.02, 0.25, d.y);
    vec3 cc = mix(vec3(1.0, 0.98, 0.96), uSunCol * 1.1 + 0.25, 0.35) * (1.0 - uNight * 0.75);
    float edge = smoothstep(0.6, 0.7, c);
    col = mix(col, mix(cc * 0.86, cc, edge), cl * 0.92);
  }
  // Sterne nachts
  float st = step(0.9965, h(floor(d.xz / (d.y + 0.3) * 160.0))) * uNight * smoothstep(0.05, 0.3, d.y);
  col += vec3(st);
  gl_FragColor = vec4(col, 1.0);
}`;

Effect.ShadersStore.toonVertexShader = VS;
Effect.ShadersStore.toonFragmentShader = FS;
Effect.ShadersStore.waterFragmentShader = WATER_FS;
Effect.ShadersStore.skyVertexShader = SKY_VS;
Effect.ShadersStore.skyFragmentShader = SKY_FS;

const COMMON_U = ['world', 'viewProjection', 'uTime', 'uSway', 'uSun', 'uSunCol', 'uSky', 'uGround', 'uFog', 'uFogDen', 'uCam', 'uNight', 'uDist', 'uHi', 'uClean'];

/** Gemeinsame Werte (Licht, Nebel, Bezirke) für alle Materialien */
export class Look {
  sun = new Vector3(0.4, 0.8, 0.3).normalize(); sunCol = new Color3(1, 0.95, 0.85); sky = new Color3(0.55, 0.7, 0.95); ground = new Color3(0.35, 0.3, 0.28);
  fog = new Color3(0.75, 0.85, 0.95); top = new Color3(0.25, 0.5, 0.95); fogDen = 0.0024; night = 0; time = 0; hi = 1; clean = 0.2; clouds = 1;
  dist: Vector4[] = []; private mats: ShaderMaterial[] = []; sky_?: ShaderMaterial;
  constructor(private scene: Scene) {}

  toon(name: string, inst = false) {
    const m = new ShaderMaterial(name, this.scene, { vertex: 'toon', fragment: 'toon' }, {
      attributes: inst ? ['position', 'normal', 'color', 'iColor'] : ['position', 'normal', 'color'], uniforms: COMMON_U, defines: inst ? ['#define INST'] : [],
    });
    m.backFaceCulling = true; this.mats.push(m); return m;
  }
  water() {
    const m = new ShaderMaterial('wasser', this.scene, { vertex: 'toon', fragment: 'water' }, { attributes: ['position', 'normal', 'color'], uniforms: COMMON_U, needAlphaBlending: true });
    m.backFaceCulling = false; this.mats.push(m); return m;
  }
  skyMat() {
    const m = new ShaderMaterial('himmel', this.scene, { vertex: 'sky', fragment: 'sky' }, { attributes: ['position'], uniforms: ['worldViewProjection', 'uTop', 'uFog', 'uSun', 'uSunCol', 'uTime', 'uNight', 'uClouds'] });
    m.backFaceCulling = false; m.disableDepthWrite = true; this.sky_ = m; return m;
  }

  /** einmal pro Bild */
  apply(cam: Vector3) {
    const flat: number[] = []; for (const d of this.dist) flat.push(d.x, d.y, d.z, d.w);
    for (const m of this.mats) {
      m.setFloat('uTime', this.time); m.setFloat('uSway', 1); m.setVector3('uSun', this.sun); m.setColor3('uSunCol', this.sunCol);
      m.setColor3('uSky', this.sky); m.setColor3('uGround', this.ground); m.setColor3('uFog', this.fog); m.setFloat('uFogDen', this.fogDen);
      m.setVector3('uCam', cam); m.setFloat('uNight', this.night); m.setFloat('uHi', this.hi); m.setFloat('uClean', this.clean); m.setArray4('uDist', flat);
    }
    const s = this.sky_;
    if (s) { s.setColor3('uTop', this.top); s.setColor3('uFog', this.fog); s.setVector3('uSun', this.sun); s.setColor3('uSunCol', this.sunCol); s.setFloat('uTime', this.time); s.setFloat('uNight', this.night); s.setFloat('uClouds', this.clouds); }
  }
}

// ---------------- Tageszeit ----------------
type Key = { t: number; top: string; fog: string; sun: string; sky: string; ground: string };
const KEYS: Key[] = [
  { t: 0.00, top: '#0b1030', fog: '#1d2450', sun: '#3a4a90', sky: '#2a3570', ground: '#14142a' }, // Mitternacht
  { t: 0.22, top: '#2a3a80', fog: '#e88aa0', sun: '#ff9a6a', sky: '#8a7ab0', ground: '#4a3a50' }, // Morgenrot
  { t: 0.30, top: '#4a8ae8', fog: '#ffd6b8', sun: '#ffe2b0', sky: '#9ab8e8', ground: '#5a5048' },
  { t: 0.45, top: '#2f7ff0', fog: '#bfe2ff', sun: '#fff6e6', sky: '#9cc6ff', ground: '#6a6250' }, // Mittag
  { t: 0.68, top: '#3a6ad8', fog: '#ffc39a', sun: '#ffd2a0', sky: '#a8b4e0', ground: '#6a5048' },
  { t: 0.76, top: '#3a2a78', fog: '#ff7a6a', sun: '#ff7040', sky: '#c070a0', ground: '#503040' }, // Abendrot (Anime-Sonnenuntergang)
  { t: 0.84, top: '#14184a', fog: '#4a3a7a', sun: '#6070c0', sky: '#3a3a80', ground: '#1e1a34' },
  { t: 1.00, top: '#0b1030', fog: '#1d2450', sun: '#3a4a90', sky: '#2a3570', ground: '#14142a' },
];
const c3 = (h: string) => Color3.FromHexString(h);
export function setTimeOfDay(look: Look, t: number) {
  t = ((t % 1) + 1) % 1;
  let i = 0; while (KEYS[i + 1].t < t) i++;
  const a = KEYS[i], b = KEYS[i + 1], f = (t - a.t) / (b.t - a.t);
  const L = (x: string, y: string) => Color3.Lerp(c3(x), c3(y), f);
  look.top = L(a.top, b.top); look.fog = L(a.fog, b.fog); look.sunCol = L(a.sun, b.sun); look.sky = L(a.sky, b.sky); look.ground = L(a.ground, b.ground);
  const ang = (t - 0.25) * Math.PI * 2, el = Math.sin(ang);
  // nachts scheint der Mond aus der Gegenrichtung
  const dir = el > -0.05 ? new Vector3(Math.cos(ang) * 0.8, Math.max(el, 0.08), 0.45) : new Vector3(-Math.cos(ang) * 0.6, Math.max(-el, 0.25), -0.4);
  look.sun = dir.normalize();
  look.night = Math.max(0, Math.min(1, (0.08 - el) / 0.3));
  if (el <= -0.05) look.sunCol = look.sunCol.scale(0.55);
}

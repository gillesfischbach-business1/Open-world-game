import { MeshBuilder, ShaderMaterial, ShaderLanguage, ShaderStore, Constants, Vector3, Color3, Vector4, type Scene, type Mesh, type Camera } from '@babylonjs/core';

/**
 * Himmel aus einem eigenen Shader (WebGL2 und WebGPU): Farbverlauf nach Sonnenstand (Morgen, Mittag, Abendrot, Nacht),
 * Sonnenscheibe mit Hof, ziehende Wolken (Rauschen, Bedeckung nach Wetter), Sterne in der Nacht, Blitz-Aufhellung.
 * Der Horizont geht in die Dunstfarbe über – so verschmilzt die Ferne mit dem Himmel (Luftperspektive).
 * Kosten: nur Himmelspixel; Wolken-Feinheit je Stufe (CLOUD_OCT 1 … 4).
 */
const VS_GLSL = `precision highp float;
attribute vec3 position;
uniform mat4 viewProjection;
uniform vec3 camPos;
varying vec3 vDir;
void main(void) {
  vDir = position;
  vec4 p = viewProjection * vec4(position + camPos, 1.0);
  gl_Position = vec4(p.xy, p.w * 0.99995, p.w);
}`;
const FS_GLSL = `precision highp float;
varying vec3 vDir;
uniform vec3 sunDir; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunCol; uniform vec3 fogCol;
uniform vec4 cl;   // x Bedeckung, y Wolkendunkel, z Zeit, w Nacht
uniform vec4 misc; // x Sterne, y Blitz, z Dunst am Horizont, w Sonnenscheibe
uniform vec3 cloudLit; uniform vec3 cloudShade;
float h1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), u.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), u.x), u.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0, w = 0.0;
  for (int i = 0; i < CLOUD_OCT; i++) { s += n2(p) * a; w += a; p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
  return s / w; }
void main(void) {
  vec3 d = normalize(vDir);
  float h = d.y, mu = dot(d, sunDir), up = clamp(h, 0.0, 1.0);
  vec3 col = mix(horizon, zenith, pow(up, 0.42));
  float cov = cl.x;
  // Sonnenhof (Mie-Streuung) – bei Bedeckung schwächer
  col += sunCol * (pow(max(mu, 0.0), 5.0) * 0.22 + pow(max(mu, 0.0), 48.0) * 0.55) * (1.0 - cov * 0.75);
  col += sunCol * smoothstep(0.99965, 0.9998, mu) * misc.w * (1.0 - smoothstep(0.55, 0.9, cov));
  // Sterne (nur bei klarer Nacht)
  if (cl.w > 0.01 && h > 0.0) {
    vec2 sp = d.xz / (h + 0.35) * 220.0;
    float st = pow(h1(floor(sp)), 60.0) * smoothstep(0.0, 0.25, h);
    col += vec3(0.8, 0.85, 1.0) * st * cl.w * misc.x * (1.0 - cov);
  }
  // Wolken auf einer gedachten Ebene über der Stadt
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.08) * 0.55 + vec2(cl.z * 0.006, cl.z * 0.0025);
    float n = fbm(uv);
    float dens = smoothstep(1.0 - cov - 0.12, 1.0 - cov + 0.38, n);
    float n2v = fbm(uv + sunDir.xz * 0.06);
    float shade = clamp(0.55 + (n - n2v) * 3.0 - dens * 0.25, 0.0, 1.0);
    vec3 cc = mix(cloudShade, cloudLit, shade);
    cc += sunCol * pow(max(mu, 0.0), 10.0) * (1.0 - dens) * 0.6 * (1.0 - cov);
    dens *= smoothstep(0.0, 0.14, h) * (0.92 + 0.08 * cov);
    col = mix(col, cc * (1.0 - cl.y * 0.5), dens);
  }
  // Dunst am Horizont (gleiche Farbe wie der Nebel der Welt), darunter ganz Dunst
  float haze = exp(-max(h, 0.0) * misc.z);
  col = mix(col, fogCol, clamp(haze * 0.85 + (h < 0.0 ? 1.0 : 0.0), 0.0, 1.0));
  col += vec3(0.75, 0.8, 1.0) * misc.y * (0.6 + 0.4 * up);
  gl_FragColor = vec4(col, 1.0);
}`;
const VS_WGSL = `attribute position: vec3f;
uniform viewProjection: mat4x4f;
uniform camPos: vec3f;
varying vDir: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.vDir = vertexInputs.position;
  let p = uniforms.viewProjection * vec4f(vertexInputs.position + uniforms.camPos, 1.0);
  vertexOutputs.position = vec4f(p.x, p.y, p.w * 0.99995, p.w);
}`;
const FS_WGSL = `varying vDir: vec3f;
uniform sunDir: vec3f; uniform zenith: vec3f; uniform horizon: vec3f; uniform sunCol: vec3f; uniform fogCol: vec3f;
uniform cl: vec4f; uniform misc: vec4f; uniform cloudLit: vec3f; uniform cloudShade: vec3f;
fn h1(q: vec2f) -> f32 { var p = fract(q * vec2f(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
fn n2(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2f(1.0, 0.0)), u.x), mix(h1(i + vec2f(0.0, 1.0)), h1(i + vec2f(1.0, 1.0)), u.x), u.y); }
fn fbm(q: vec2f) -> f32 { var p = q; var a = 0.5; var s = 0.0; var w = 0.0;
  for (var i = 0; i < CLOUD_OCT; i++) { s += n2(p) * a; w += a; p = p * 2.03 + vec2f(13.1, 7.7); a *= 0.5; }
  return s / w; }
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let d = normalize(fragmentInputs.vDir);
  let h = d.y; let mu = dot(d, uniforms.sunDir); let up = clamp(h, 0.0, 1.0);
  var col = mix(uniforms.horizon, uniforms.zenith, pow(up, 0.42));
  let cov = uniforms.cl.x;
  col += uniforms.sunCol * (pow(max(mu, 0.0), 5.0) * 0.22 + pow(max(mu, 0.0), 48.0) * 0.55) * (1.0 - cov * 0.75);
  col += uniforms.sunCol * smoothstep(0.99965, 0.9998, mu) * uniforms.misc.w * (1.0 - smoothstep(0.55, 0.9, cov));
  if (uniforms.cl.w > 0.01 && h > 0.0) {
    let sp = d.xz / (h + 0.35) * 220.0;
    let st = pow(h1(floor(sp)), 60.0) * smoothstep(0.0, 0.25, h);
    col += vec3f(0.8, 0.85, 1.0) * st * uniforms.cl.w * uniforms.misc.x * (1.0 - cov);
  }
  if (h > 0.0) {
    let uv = d.xz / (h + 0.08) * 0.55 + vec2f(uniforms.cl.z * 0.006, uniforms.cl.z * 0.0025);
    let n = fbm(uv);
    var dens = smoothstep(1.0 - cov - 0.12, 1.0 - cov + 0.38, n);
    let n2v = fbm(uv + uniforms.sunDir.xz * 0.06);
    let shade = clamp(0.55 + (n - n2v) * 3.0 - dens * 0.25, 0.0, 1.0);
    var cc = mix(uniforms.cloudShade, uniforms.cloudLit, shade);
    cc += uniforms.sunCol * pow(max(mu, 0.0), 10.0) * (1.0 - dens) * 0.6 * (1.0 - cov);
    dens *= smoothstep(0.0, 0.14, h) * (0.92 + 0.08 * cov);
    col = mix(col, cc * (1.0 - uniforms.cl.y * 0.5), dens);
  }
  let haze = exp(-max(h, 0.0) * uniforms.misc.z);
  var below = 0.0; if (h < 0.0) { below = 1.0; }
  col = mix(col, uniforms.fogCol, clamp(haze * 0.85 + below, 0.0, 1.0));
  col += vec3f(0.75, 0.8, 1.0) * uniforms.misc.y * (0.6 + 0.4 * up);
  fragmentOutputs.color = vec4f(col, 1.0);
}`;

/** Farben und Zustand, die der Himmel pro Bild bekommt (alles linear, HDR) */
export interface SkyState {
  sunDir: Vector3; zenith: Color3; horizon: Color3; sunCol: Color3; fog: Color3; cloudLit: Color3; cloudShade: Color3;
  cover: number; cloudDark: number; night: number; flash: number; haze: number; disc: number;
}

export class Sky {
  mesh: Mesh; mat: ShaderMaterial; private t = 0;
  constructor(scene: Scene, private camera: Camera, octaves: number) {
    const wgsl = scene.getEngine().isWebGPU;
    const key = 'letzHimmel' + octaves;
    const def = `#define CLOUD_OCT ${octaves}\n`;
    const store = wgsl ? ShaderStore.ShadersStoreWGSL : ShaderStore.ShadersStore;
    store[key + 'VertexShader'] = wgsl ? VS_WGSL : VS_GLSL;
    store[key + 'FragmentShader'] = wgsl ? FS_WGSL.replace(/CLOUD_OCT/g, String(octaves)) : def + FS_GLSL;
    this.mat = new ShaderMaterial('himmel', scene, key, {
      attributes: ['position'],
      uniforms: ['viewProjection', 'camPos', 'sunDir', 'zenith', 'horizon', 'sunCol', 'fogCol', 'cl', 'misc', 'cloudLit', 'cloudShade'],
      shaderLanguage: wgsl ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
    });
    this.mat.backFaceCulling = false; this.mat.disableDepthWrite = true; this.mat.depthFunction = Constants.LEQUAL; this.mat.fogEnabled = false;
    this.mesh = MeshBuilder.CreateSphere('himmel', { diameter: 200, segments: 12, sideOrientation: 2 }, scene);
    this.mesh.material = this.mat; this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true; this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.applyFog = false; this.mesh.infiniteDistance = false;
  }
  /** Himmel auf den aktuellen Zustand stellen (einmal pro Bild) */
  set(s: SkyState, dt: number) {
    this.t += dt; const m = this.mat; m.setVector3('camPos', this.camera.globalPosition);
    m.setVector3('sunDir', s.sunDir); m.setColor3('zenith', s.zenith); m.setColor3('horizon', s.horizon); m.setColor3('sunCol', s.sunCol);
    m.setColor3('fogCol', s.fog); m.setColor3('cloudLit', s.cloudLit); m.setColor3('cloudShade', s.cloudShade);
    m.setVector4('cl', new Vector4(s.cover, s.cloudDark, this.t, s.night)); m.setVector4('misc', new Vector4(1, s.flash, s.haze, s.disc));
  }
}


/**
 * Figuren-Shader im Anime-Stil (eigenes Material, unabhängig von toon.ts).
 *
 *  - Skelett im Vertex-Shader: Jeder Eckpunkt kennt seinen Knochen (uv.x) und wie stark er ihm folgt (uv.y).
 *    Gehen, Laufen, Atmen, Winken, Sitzen, Haare und Rock federn – alles wird aus vier Zahlen pro Figur
 *    berechnet (Phase, Gehen, Laufen, Winken). Dadurch ist eine ganze Menschenmenge EIN Zeichenaufruf.
 *  - Kleidungsvarianten (Jacke, Rock, Kleid …) stecken alle im selben Netz; was eine Figur nicht trägt,
 *    wird im Vertex-Shader weggeklappt (kostet fast nichts).
 *  - Farben pro Figur kommen gepackt (je Farbe eine Zahl) über Thin-Instance-Puffer.
 *  - Licht: 3 klar abgesetzte Cel-Stufen, eine Lichtrichtung (Sonne), warmer Hautschatten, kühler Stoffschatten.
 *  - Gesicht: Augen, Brauen, Nase, Mund, Wangenrot werden direkt in den Pixel-Shader gezeichnet (keine Textur).
 *  - Outline: „Inverted Hull“ – dieselben Netze noch einmal, nach außen geschoben, nur Rückseiten,
 *    mit konstanter Linienbreite in Bildpunkten (Erweiterung im Clip-Space).
 */
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { COMMON_U, type Look } from './toon';

// ---------------------------------------------------------------------------------------------
// Knochen (müssen zu den Konstanten im Shader passen)
export const B = { becken: 0, brust: 1, kopf: 2, oaL: 3, uaL: 4, oaR: 5, uaR: 6, osL: 7, usL: 8, osR: 9, usR: 10, rock: 11, haar: 12 } as const;
// Farbquellen (Slots) pro Eckpunkt
export const S = { haut: 0, haar: 1, oben: 2, unten: 3, akzent: 4, fest: 5, arm: 6, oberschenkel: 7, unterschenkel: 8, schuh: 9, rumpf: 10, rock: 12, tuch: 13, kopfFern: 14 } as const;
/** need-Werte für Frisur-abhängige Teile der Fern-Figur: STIL + Index (siehe STYLES in character.ts); 30 = lang oder Noor */
export const STIL = 20;
// Kleidungs-Bits (Maske pro Figur); „need“ am Eckpunkt: k = sichtbar wenn Bit k-1 gesetzt
export const BIT = { langarm: 0, jacke: 1, rock: 2, langrock: 3, kleid: 4, kurz: 5, strumpf: 6, schal: 7 } as const;

const VS = /* glsl */`
precision highp float;
attribute vec3 position; attribute vec3 normal; attribute vec4 color; attribute vec2 uv; attribute vec2 uv2;
attribute vec4 iCol; attribute vec4 iCol2; attribute vec4 iAnim; attribute vec4 iAnim2;
#include<instancesDeclaration>
uniform mat4 viewProjection; uniform float uTime; uniform vec3 uSun; uniform vec2 uRes; uniform float uLine; uniform vec4 uDist[7];
varying vec3 vN; varying vec3 vW; varying vec3 vBase; varying vec3 vF; varying vec4 vK; varying vec3 vHair; varying vec3 vEye; varying float vBl; varying float vS;
// Grauer Schleier (wie toon.ts), hier nur einmal am Standort der Figur
float districtSat(vec3 p){
  float ws = 0.0, s = 0.0;
  for (int i = 0; i < 7; i++) { vec2 d = p.xz - uDist[i].xy; float q = dot(d, d) / (uDist[i].z * uDist[i].z); float w = 1.0 / (q * q * q + 0.002); ws += w; s += w * uDist[i].w; }
  return s / ws;
}

const vec3 HC = vec3(0.0, 1.565, 0.0);     // Kopfmitte
const vec3 NECK = vec3(0.0, 1.45, -0.01);  // Kopf-Drehpunkt
const vec3 WAIST = vec3(0.0, 1.03, 0.0);
const vec3 HIP = vec3(0.0, 0.93, 0.0);

vec3 unpackC(float v){ float r = floor(v / 65536.0 + 1e-4); float g = floor((v - r * 65536.0) / 256.0 + 1e-4); float b = v - r * 65536.0 - g * 256.0; return vec3(r, g, b) / 255.0; }
float bit(float m, float k){ return mod(floor((m + 0.5) / exp2(k)), 2.0); }
mat3 rX(float a){ float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c); }   // + = nach vorn
mat3 rZ(float a){ float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }    // + = nach +x
mat3 rY(float a){ float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
void J(inout vec3 P, inout vec3 N, vec3 piv, mat3 R, float w){ vec3 q = R * (P - piv) + piv; P = mix(P, q, w); N = mix(N, R * N, w); }

void main(){
  #include<instancesVertex>
  float bone = uv.x, w = uv.y, slot = uv2.x, need = uv2.y;
  float m = iCol2.z;
  // Kleidungsvariante nicht getragen → Eckpunkt aus dem Bild klappen
  float vis = 1.0;
  float style = iCol2.w;
  if (need > 29.5) vis = abs(style - 1.0) < 0.5 || abs(style - 4.0) < 0.5 ? 1.0 : 0.0;
  else if (need > 19.5) vis = abs(style - (need - 20.0)) < 0.5 ? 1.0 : 0.0;
  else if (need > 0.5) vis = bit(m, need - 1.0); else if (need < -0.5) vis = 1.0 - bit(m, -need - 1.0);
  if (vis < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // ---------- Farben ----------
  vec3 skin = unpackC(iCol.x), hair = unpackC(iCol.y), top = unpackC(iCol.z), bot = unpackC(iCol.w), acc = unpackC(iCol2.x);
  float longS = max(bit(m, 0.0), bit(m, 1.0)), jacket = bit(m, 1.0), dress = bit(m, 4.0), shorts = bit(m, 5.0), tights = bit(m, 6.0);
  float skirt = max(max(bit(m, 2.0), bit(m, 3.0)), dress);
  vec3 legw = mix(skin, mix(vec3(0.09, 0.08, 0.11), bot * 0.6, 0.35), tights);
  vec3 sc = skin;
  if (slot < 0.5) sc = skin;
  else if (slot < 1.5) sc = hair;
  else if (slot < 2.5) sc = top;
  else if (slot < 3.5) sc = bot;
  else if (slot < 4.5) sc = acc;
  else if (slot < 5.5) sc = vec3(1.0);
  else if (slot < 6.5) sc = mix(skin, top, longS);
  else if (slot < 7.5) sc = mix(bot, legw, skirt);
  else if (slot < 8.5) sc = mix(bot, legw, max(skirt, shorts));
  else if (slot < 9.5) sc = mix(vec3(0.17, 0.14, 0.13), acc * 0.75, step(0.62, fract(iAnim2.y * 3.7)));
  else if (slot < 10.5) sc = mix(top, acc, jacket * (1.0 - dress));
  else if (slot < 12.5) sc = mix(bot, top, dress);
  else sc = hair;
  // Fern-Figur: Frisur direkt auf den Kopf „gemalt“ (Haaransatz je Frisur)
  float hairPaint = 0.0;
  if (slot > 13.5) {
    vec3 d = position - vec3(0.0, 1.565, 0.0);
    float hu = abs(atan(d.x, d.z)), hv = acos(clamp(d.y / max(length(d), 1e-4), -1.0, 1.0)), k = (1.0 - cos(hu)) * 0.5;
    vec3 hl = style < 0.5 ? vec3(0.95, 1.45, 2.15) : style < 1.5 ? vec3(1.15, 1.9, 2.5) : style < 3.5 ? vec3(1.1, 1.5, 2.2) : style < 4.5 ? vec3(1.15, 1.9, 2.5) : vec3(1.2, 2.2, 2.4);
    float line = k < 0.5 ? mix(hl.x, hl.y, k * 2.0) : mix(hl.y, hl.z, k * 2.0 - 1.0);
    hairPaint = step(hv, line);
    if (style > 1.5 && style < 2.5) hairPaint = 1.0 - step(hu, 0.95) * step(0.62, hv) * step(hv, 2.6);
    if (style > 5.5) hairPaint = step(1.3, hu) * step(1.35, hv) * step(hv, 2.1);
    sc = mix(skin, hair, hairPaint);
  }
  vBase = color.rgb * sc;
  vHair = hair; vEye = unpackC(iCol2.y);

  // ---------- Animation ----------
  float ph = iAnim.x, wk = iAnim.y, rn = iAnim.z, wave = iAnim.w;
  float sit = iAnim2.x, seed = iAnim2.y, kid = clamp(iAnim2.z, 0.0, 1.0), build = iAnim2.w;
  float t = uTime + seed * 17.0;
  float s = sin(ph), c = cos(ph);
  float mv = clamp(wk + rn, 0.0, 1.0), idle = 1.0 - mv;
  float br = sin(t * 1.6);
  // Beine
  float amp = 0.42 * wk + 0.55 * rn;
  float legL = s * amp, legR = -s * amp;
  float kAmp = 0.7 * wk + 1.25 * rn;
  float kL = -(kAmp * pow(max(0.0, cos(ph + 0.6)), 2.0) + 0.05 * mv);
  float kR = -(kAmp * pow(max(0.0, cos(ph + 3.7416)), 2.0) + 0.05 * mv);
  legL = mix(legL, 1.45, sit); legR = mix(legR, 1.45, sit); kL = mix(kL, -1.5, sit); kR = mix(kR, -1.5, sit);
  // Arme (gegengleich zu den Beinen)
  float aAmp = 0.3 * wk + 0.55 * rn;
  float armL = -s * aAmp, armR = s * aAmp;
  float eL = 0.16 + 0.1 * wk + 1.0 * rn + max(0.0, armL) * 0.5 * wk + idle * 0.03 * br;
  float eR = 0.16 + 0.1 * wk + 1.0 * rn + max(0.0, armR) * 0.5 * wk + idle * 0.03 * br;
  float rollL = -(0.085 + 0.06 * rn + idle * 0.012 * br), rollR = 0.085 + 0.06 * rn + idle * 0.012 * br;
  armL = mix(armL, 0.45, sit); armR = mix(armR, 0.45, sit); eL = mix(eL, 0.9, sit); eR = mix(eR, 0.9, sit);
  float ww = wave * (1.0 - sit);
  // Winken: Oberarm seitlich hoch, Unterarm senkrecht, pendelt aus dem Ellbogen
  armR = mix(armR, 0.25, ww); rollR = mix(rollR, 1.7, ww); eR = mix(eR, 0.2, ww);
  float wz = ww * (1.25 + sin(uTime * 9.0) * 0.38);
  // Rumpf
  float pelYaw = s * 0.09 * mv, pelRoll = c * 0.03 * wk + idle * sin(t * 0.43) * 0.025;
  float chYaw = -s * 0.14 * mv, chPitch = 0.03 * wk + 0.2 * rn - idle * br * 0.012, chRoll = -pelRoll * 0.8;
  float hdPitch = -chPitch * 0.6 + idle * sin(t * 0.37) * 0.05 - 0.02, hdYaw = -chYaw * 0.6 + idle * sin(t * 0.23) * 0.22, hdRoll = idle * sin(t * 0.31) * 0.04 + ww * 0.1;
  float bob = (0.028 * wk + 0.055 * rn) * (abs(c) - 0.6) - 0.43 * sit + idle * br * 0.003;

  vec3 P = position, N = normal;
  vF = P - HC;
  // Körperbau: build 0 = schmale Schultern / breitere Hüfte, 1 = breite Schultern
  float sw = mix(0.93, 1.08, build), hw = mix(1.06, 0.95, build);
  if (bone < 1.5 || (bone > 10.5 && bone < 11.5)) P.x *= mix(hw, sw, smoothstep(1.02, 1.3, P.y)) * (1.0 - 0.05 * (1.0 - build) * exp(-pow((P.y - 1.06) / 0.07, 2.0)));
  float side = 1.0;
  if (bone > 2.5 && bone < 10.5) side = (bone < 4.5 || (bone > 6.5 && bone < 8.5)) ? -1.0 : 1.0;
  float dxs = side * 0.175 * (sw - 1.0), dxh = side * 0.088 * (hw - 1.0);
  if (bone > 2.5 && bone < 6.5) P.x += dxs;
  if (bone > 6.5 && bone < 10.5) P.x += dxh;
  // Kinder: größerer Kopf
  float hs = mix(1.0, 1.3, kid);
  bool headB = bone > 1.5 && bone < 2.5 || bone > 11.5;
  if (headB) P = NECK + (P - NECK) * mix(1.0, hs, bone > 11.5 ? 1.0 : w);
#ifndef OUTLINE
  // Gesicht: Normale nach vorn biegen → keine Schattenkante quer über die Wange
  if (bone > 1.5 && bone < 2.5 && (slot < 0.5 || slot > 13.5) && vF.y > -0.16 && vF.z > 0.0 && abs(vF.x) < 0.1) {
    float fr = smoothstep(0.0, 0.75, N.z);
    N = normalize(mix(N, normalize(vec3(N.x * 0.3, N.y * 0.35 + 0.06, 1.0)), 0.8 * fr));
  }
  // Haare/Tuch: Normale weich von der Kopfachse aus (Haarmasse wirkt als Ganzes)
  if (slot > 0.5 && slot < 1.5 || slot > 12.5) {
    vec3 ax = vec3(0.0, min(P.y, HC.y + 0.02), 0.0);
    N = normalize(mix(N, normalize(P - ax), 0.6));
  }
#endif
  // Knochenkette
  vec3 SH = vec3(side * 0.175 + dxs, 1.375, 0.0), EL = vec3(side * 0.195 + dxs, 1.105, 0.0);
  vec3 HJ = vec3(side * 0.088 + dxh, 0.9, 0.0), KN = vec3(side * 0.09 + dxh, 0.48, 0.0);
  mat3 RC = rY(chYaw) * rZ(chRoll) * rX(chPitch);
  if (bone > 2.5 && bone < 6.5) {               // Arme
    bool L = bone < 4.5; bool fore = bone > 3.5 && bone < 4.5 || bone > 5.5;
    if (fore) { J(P, N, EL, L ? rX(eL) : rZ(wz) * rX(eR), w); }
    J(P, N, SH, rZ(L ? rollL : rollR) * rX(L ? armL : armR), fore ? 1.0 : w);
    J(P, N, WAIST, RC, 1.0);
  } else if (bone > 6.5 && bone < 10.5) {       // Beine
    bool L = bone < 8.5; bool low = bone > 7.5 && bone < 8.5 || bone > 9.5;
    if (low) J(P, N, KN, rX(L ? kL : kR), w);
    J(P, N, HJ, rX(L ? legL : legR), low ? 1.0 : w);
  } else if (bone > 0.5 && bone < 2.5 || bone > 11.5) {   // Brust, Kopf, Haare
    if (bone > 11.5) {                          // weiche Haare federn nach
      float hb = (0.05 * wk + 0.12 * rn) * sin(ph * 2.0 - 1.0) + idle * sin(t * 1.3) * 0.03;
      J(P, N, vec3(0.0, 1.66 * 1.0, -0.06), rX(-0.1 * wk - 0.32 * rn + hb) * rZ(sin(ph) * 0.06 * mv + idle * sin(t * 0.9) * 0.025), w);
    }
    if (bone > 1.5) J(P, N, NECK, rY(hdYaw) * rZ(hdRoll) * rX(hdPitch), bone > 11.5 ? 1.0 : w);
    J(P, N, WAIST, RC, bone > 1.5 ? 1.0 : w);
  } else if (bone > 10.5) {                     // Rock folgt den Beinen
    float fz = smoothstep(-0.06, 0.06, P.z);
    float a = mix(min(legL, legR), max(legL, legR), fz) * 0.75 + (0.03 * wk + 0.05 * rn) * sin(ph * 2.0) - 0.06 * rn;
    a = mix(a, 1.0, sit);
    J(P, N, vec3(0.0, 0.92, 0.0), rX(a), w);
  }
  J(P, N, HIP, rY(pelYaw) * rZ(pelRoll), 1.0);
  P.y += bob;

  vec4 wp = finalWorld * vec4(P, 1.0);
  vec3 nw = normalize(mat3(finalWorld) * N);
  vW = wp.xyz; vN = nw; vS = districtSat(finalWorld[3].xyz);
  // Glanzpunkte der Augen auf der Seite, von der das Licht kommt
  vec3 rightW = normalize(mat3(finalWorld) * vec3(1.0, 0.0, 0.0));
  float faceOn = bone > 1.5 && bone < 2.5 && (slot < 0.5 || slot > 13.5) ? 1.0 - hairPaint : 0.0;
  float bangs = abs(style - 2.0) < 0.5 || style > 5.5 ? 0.0 : 1.0;
  vK = vec4(faceOn, slot > 13.5 ? (hairPaint > 0.5 ? 1.5 : 0.0) : slot, bangs, dot(uSun, rightW) >= 0.0 ? 1.0 : -1.0);
  if (!headB) vF = vec3(0.0, -1.0, -1.0);
  float k = fract(uTime * 0.23 + seed * 7.0);
  vBl = 1.0 - smoothstep(0.004, 0.02, abs(k - 0.985));
#ifdef OUTLINE
  vec4 cp = viewProjection * wp;
  vec2 dn = (viewProjection * vec4(nw, 0.0)).xy * uRes;
  float l = length(dn); dn = l > 1e-6 ? dn / l : vec2(0.0);
  float px = uLine * clamp(7.0 / max(cp.w, 0.1), 0.38, 1.0) * (slot > 0.5 && slot < 1.5 ? 0.85 : 1.0);
  cp.xy += dn * px * 2.0 / uRes * cp.w;
  gl_Position = cp;
#else
  gl_Position = viewProjection * wp;
#endif
}`;

const FS = /* glsl */`
#extension GL_OES_standard_derivatives : enable
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec3 vBase; varying vec3 vF; varying vec4 vK; varying vec3 vHair; varying vec3 vEye; varying float vBl; varying float vS;
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGround; uniform vec3 uShade;
uniform vec3 uFog; uniform float uFogDen; uniform vec3 uCam; uniform float uNight; uniform float uTime; uniform float uHi;
uniform vec4 uGrade; uniform vec2 uRes; uniform vec4 uTint;
// Farbabstimmung wie toon.ts: Kontrast, Sättigung, sanfte Vignette
vec3 grade(vec3 c){
  c = (c - 0.5) * uGrade.x + 0.5;
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uGrade.y);
  vec2 sp = gl_FragCoord.xy / uRes - 0.5;
  c = mix(c, c * uTint.rgb, uTint.a);   // Fotofilter (sonst aus)
  return c * (1.0 - uGrade.z * dot(sp, sp));
}
float fill(float d, float aa){ return clamp(0.5 - d / aa, 0.0, 1.0); }
vec3 finish(vec3 col){
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l) * vec3(0.93, 0.95, 1.0), col, vS);
  float d = length(uCam - vW);
  float f = 1.0 - exp2(-max(d - 45.0, 0.0) * uFogDen * 1.7);
  return grade(mix(col, uFog, clamp(f, 0.0, 1.0)));
}
void main(){
  vec3 base = vBase;
#ifdef OUTLINE
  // farbige Linien: dunkle Version der Fläche darunter (wie getuschte Konturen)
  vec3 lc = base * 0.3 + vec3(0.025, 0.015, 0.035);
  float day = clamp(dot(uSunCol * 0.7 + uShade * 0.3, vec3(0.333)), 0.3, 1.0);
  gl_FragColor = vec4(finish(lc * day), 1.0);
#else
  vec3 n = normalize(vN);
  float slot = vK.y;
  float shadowF = 0.0;       // erzwungener Schatten (Haarschatten auf der Stirn)
  float eyeM = 0.0; vec3 eyeC = vec3(0.0); float glint = 0.0;
  if (vK.x > 0.5 && vF.z > 0.0) {
    vec2 q = vF.xy / 0.112;
    float aa = max(length(fwidth(q)), 0.004) * 0.9;
    float side = q.x < 0.0 ? -1.0 : 1.0;
    // Wangenrot (weich)
    vec2 bq = (q - vec2(side * 0.55, -0.5)) / vec2(0.2, 0.09);
    base = mix(base, base * vec3(1.0, 0.74, 0.76) + vec3(0.05, 0.0, 0.01), 0.5 * smoothstep(1.0, 0.2, length(bq)));
    // Nase: kleiner Schattenstrich auf der lichtabgewandten Seite
    vec2 nq = (q - vec2(-vK.w * 0.035, -0.4)) / vec2(0.02, 0.05);
    base = mix(base, base * vec3(0.8, 0.66, 0.64), fill(length(nq) - 1.0, aa / 0.03) * 0.85);
    // Mund: kleiner, leicht lächelnder Strich
    float mx = q.x / 0.13;
    float md = max(abs(q.y - (-0.7 + 0.05 * mx * mx)) - 0.022 * (1.0 - 0.55 * mx * mx), abs(mx) - 1.0);
    base = mix(base, vec3(0.45, 0.17, 0.19), fill(md, aa));
    // Brauen
    float bx = (q.x - side * 0.42) * side / 0.24;
    float bd = max(abs(q.y - (0.43 + 0.07 * (1.0 - bx * bx) - 0.02 * bx)) - 0.032 * (1.0 - 0.45 * clamp(bx, 0.0, 1.0)), abs(bx) - 1.0);
    base = mix(base, vHair * 0.45 + vec3(0.02), fill(bd, aa));
    // Haarschatten unter dem Pony
    if (vK.z > 0.5) shadowF = fill(0.36 + 0.045 * sin(q.x * 17.0) - q.y, aa * 2.0);
    // Augen (Koordinaten: u nach außen, v nach oben)
    float u = (q.x - side * 0.4) * side / 0.2, v = (q.y + 0.13) / 0.26;
    float ae = aa / 0.2;
    float yt0 = 0.92 - 0.42 * (u + 0.1) * (u + 0.1), yb = -0.9 + 0.3 * u * u;
    float yt = mix(yt0, yb + 0.05, vBl);
    float inside = fill(max(v - yt, yb - v), ae);
    vec3 white = mix(vec3(0.99, 0.98, 0.97), vec3(0.78, 0.81, 0.93), fill(yt - 0.24 - v, ae));   // Lidschatten oben im Weiß
    vec2 ic = vec2(-0.06, -0.1), ir = vec2(0.66, 0.94);
    vec2 e = vec2(u, v);
    float di = length((e - ic) / ir);
    float ty = (v - ic.y) / ir.y;
    vec3 ec = vEye;
    vec3 iris = mix(ec, ec * 0.36, fill(0.18 - ty, ae / ir.y));                                       // 3 Stufen: dunkel oben
    float dl = length((e - ic - vec2(0.0, -0.45)) / vec2(0.46, 0.34));
    iris = mix(iris, ec * 1.3 + vec3(0.13), fill(dl - 1.0, ae / 0.4));                               // hell unten
    float dp = length((e - ic - vec2(0.0, 0.05)) / vec2(0.25, 0.4));
    iris = mix(iris, ec * 0.14, fill(dp - 1.0, ae / 0.3));                                           // Pupille
    iris = mix(iris, ec * 0.25, fill(0.86 - di, ae / 0.7));                                          // Irisrand
    vec3 eye = mix(white, iris, fill(di - 1.0, ae / 0.7));
    float hl = vK.w * side;
    float g1 = fill(length((e - ic - vec2(hl * 0.24, 0.36)) / vec2(0.19, 0.16)) - 1.0, ae / 0.18);
    float g2 = fill(length((e - ic - vec2(-hl * 0.2, -0.42)) / vec2(0.085, 0.075)) - 1.0, ae / 0.08);
    glint = max(g1, g2 * 0.9) * inside * (1.0 - vBl);
    eyeM = inside; eyeC = eye;
    // Oberlid: kräftiger Strich, außen dicker, mit Schwung am äußeren Augenwinkel
    float th = 0.2 + 0.12 * clamp(u, 0.0, 1.0);
    float lid = max(max(yt - 0.02 - v, v - (yt + th)), max(-1.0 - u, u - 1.08));
    float ytE = 0.92 - 0.42 * 1.1 * 1.1;
    float fu = (u - 0.95) / 0.4;
    float flick = max(abs(v - (mix(ytE, yb + 0.05, vBl) + th * 0.6 + fu * 0.18)) - th * 0.55 * (1.0 - fu), max(-fu, fu - 1.0));
    float lidM = max(fill(lid, ae), fill(flick, ae));
    vec3 lidC = mix(vec3(0.12, 0.07, 0.09), vHair * 0.22, 0.35);
    // Unterlid: feiner, kurzer Strich außen
    float lo = max(abs(v - yb) - 0.04, max(0.05 - u, u - 0.95));
    float loM = fill(lo, ae) * 0.75 * (1.0 - vBl);
    eyeC = mix(eyeC, lidC, lidM); eyeM = max(eyeM, lidM);
    eyeC = mix(eyeC, vec3(0.5, 0.28, 0.27), loM * (1.0 - lidM)); eyeM = max(eyeM, loM);
  }
  // ---------- Cel-Licht wie die Welt (toon.ts): farbiger Schatten uShade → Sonne, 3 Stufen ----------
  float ndl = dot(n, uSun);
  bool skinS = slot < 0.5;
  float e0 = skinS ? 0.07 : 0.035;                         // Haut: etwas weichere Kante
  float t1 = smoothstep(-0.03, e0, ndl) * (1.0 - shadowF * 0.9);
  float t2 = smoothstep(0.42, 0.48, ndl) * t1;
  float lit = t1 * 0.8 + t2 * 0.2;
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 shade = skinS ? mix(uShade, uSunCol * vec3(0.92, 0.62, 0.6), 0.55) : uShade;   // warmer Hautschatten (Anime: rosa-orange)
  vec3 col = base * (mix(shade, uSunCol, lit) * 0.86 + amb * 0.16);
  vec3 V = normalize(uCam - vW);
  // Augen: weniger vom Schatten betroffen, damit sie immer lesbar bleiben
  if (eyeM > 0.0) {
    vec3 le = eyeC * (mix(uShade, uSunCol, 0.45 + 0.55 * t1) * 0.86 + amb * 0.16);
    col = mix(col, le, eyeM);
    col = mix(col, vec3(1.0) * (0.75 + 0.25 * (1.0 - uNight)), glint);
  }
  // Haare: „Angel Ring“ – heller, gezackter Glanzring
  if (slot > 0.5 && slot < 1.5 && vF.z > -0.9) {
    float ang = atan(vF.x, vF.z);
    float ry = 0.112 + 0.014 * abs(fract(ang * 2.6) - 0.5) - 0.01 * (1.0 - clamp(vF.z / 0.15, -1.0, 1.0));
    float aa = max(fwidth(vF.y), 1e-4) * 1.2;
    float band = fill(abs(vF.y - ry) - 0.016 * (0.35 + 0.65 * abs(sin(ang * 9.0))), aa);
    band *= smoothstep(0.0, 0.3, dot(n, V)) * step(0.06, length(vF.xz));
    vec3 ringC = mix(base * 1.6, vec3(0.85, 0.9, 1.0), 0.3) * (uSunCol * 0.9 + amb * 0.25);
    col = mix(col, ringC, band * 0.9 * (0.45 + 0.55 * t1));
  }
  // Randlicht auf der Sonnenseite (Anime-Kante)
  float rim = smoothstep(0.66, 0.72, 1.0 - max(dot(n, V), 0.0)) * smoothstep(-0.1, 0.25, ndl);
  col += rim * uHi * mix(uSky, uSunCol, 0.6) * 0.22 * (0.35 + 0.65 * lit);
  gl_FragColor = vec4(finish(col), 1.0);
#endif
}`;

Effect.ShadersStore.charaVertexShader = VS;
Effect.ShadersStore.charaFragmentShader = FS;

const ATTR = ['position', 'normal', 'color', 'uv', 'uv2', 'iCol', 'iCol2', 'iAnim', 'iAnim2'];
const UNI = [...COMMON_U, 'uLine'];

/** Figuren-Material (Fläche) */
export function charaMaterial(scene: Scene, look: Look): ShaderMaterial {
  const m = new ShaderMaterial('figur', scene, { vertex: 'chara', fragment: 'chara' }, { attributes: ATTR, uniforms: UNI });
  m.backFaceCulling = true; return look.register(m);
}
/** Outline-Material: nur Rückseiten, nach außen geschoben (Inverted Hull) */
export function charaOutlineMaterial(scene: Scene, look: Look): ShaderMaterial {
  const m = new ShaderMaterial('figur-linie', scene, { vertex: 'chara', fragment: 'chara' }, { attributes: ATTR, uniforms: UNI, defines: ['#define OUTLINE'] });
  m.backFaceCulling = true; m.cullBackFaces = false; return look.register(m);
}

// ---------------------------------------------------------------------------------------------
// Geometrie-Baukasten für Figuren: Gitterflächen mit glatten Normalen und Knochen-Angaben.
export type V3 = [number, number, number];
export interface VA { bone: number; w: number; slot: number; need?: number; col?: V3 }

export class CharGeo {
  pos: number[] = []; nrm: number[] = []; col: number[] = []; uv: number[] = []; uv2: number[] = []; idx: number[] = [];
  get count() { return this.pos.length / 3; }
  get tris() { return this.idx.length / 3; }

  /**
   * Gitterfläche: rows × cols Punkte (cols in u geschlossen, wenn wrap).
   * f(r, c) liefert Punkt + Eigenschaften; inner(r, c) einen Punkt „innen“ (zur Ausrichtung der Dreiecke);
   * skip(r, c) lässt ein Viereck weg (z. B. Gesichtsöffnung im Kopftuch).
   */
  grid(rows: number, cols: number, wrap: boolean, f: (r: number, c: number) => { p: V3; a: VA }, inner: (r: number, c: number) => V3, skip?: (r: number, c: number) => boolean) {
    const base = this.count, P: V3[] = [], I: V3[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const { p, a } = f(r, c); P.push(p); I.push(inner(r, c));
      const k = a.col ?? [1, 1, 1];
      this.pos.push(p[0], p[1], p[2]); this.col.push(k[0], k[1], k[2], 1); this.uv.push(a.bone, a.w); this.uv2.push(a.slot, a.need ?? 0);
    }
    const tri: number[] = [];
    const cc = wrap ? cols : cols - 1;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cc; c++) {
      if (skip?.(r, c)) continue;
      const a = r * cols + c, b = r * cols + (c + 1) % cols, d = (r + 1) * cols + (c + 1) % cols, e = (r + 1) * cols + c;
      tri.push(a, b, d, a, d, e);
    }
    // Ausrichtung: Mehrheit der Dreiecke soll nach außen zeigen
    let vote = 0;
    const fn = (i: number): V3 => {
      const A = P[tri[i]], Bp = P[tri[i + 1]], C = P[tri[i + 2]];
      const ux = Bp[0] - A[0], uy = Bp[1] - A[1], uz = Bp[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
      return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    };
    for (let i = 0; i < tri.length; i += 3) {
      const n = fn(i), A = P[tri[i]], In = I[tri[i]];
      vote += Math.sign(n[0] * (A[0] - In[0]) + n[1] * (A[1] - In[1]) + n[2] * (A[2] - In[2]));
    }
    if (vote < 0) for (let i = 0; i < tri.length; i += 3) { const t = tri[i + 1]; tri[i + 1] = tri[i + 2]; tri[i + 2] = t; }
    // glatte Normalen: Flächennormalen an gleichen Positionen sammeln (verschweißt Nähte)
    const key = (p: V3) => `${Math.round(p[0] * 2e4)},${Math.round(p[1] * 2e4)},${Math.round(p[2] * 2e4)}`;
    const acc = new Map<string, V3>();
    for (let i = 0; i < tri.length; i += 3) {
      const n = fn(i);
      for (let j = 0; j < 3; j++) { const k = key(P[tri[i + j]]); const s = acc.get(k); if (s) { s[0] += n[0]; s[1] += n[1]; s[2] += n[2]; } else acc.set(k, [n[0], n[1], n[2]]); }
    }
    for (let i = 0; i < P.length; i++) {
      const s = acc.get(key(P[i])) ?? [0, 1, 0]; let l = Math.hypot(s[0], s[1], s[2]);
      if (l < 1e-12) { const d: V3 = [P[i][0] - I[i][0], P[i][1] - I[i][1], P[i][2] - I[i][2]]; l = Math.hypot(...d) || 1; this.nrm.push(d[0] / l, d[1] / l, d[2] / l); }
      else this.nrm.push(s[0] / l, s[1] / l, s[2] / l);
    }
    // Babylon: Vorderseite im Uhrzeigersinn → Reihenfolge umdrehen (wie geo.ts)
    for (let i = 0; i < tri.length; i += 3) this.idx.push(base + tri[i], base + tri[i + 2], base + tri[i + 1]);
    return this;
  }

  build(name: string, scene: Scene): Mesh {
    const m = new Mesh(name, scene), vd = new VertexData();
    vd.positions = this.pos; vd.normals = this.nrm; vd.colors = this.col; vd.indices = this.idx; vd.uvs = this.uv; vd.uvs2 = this.uv2;
    vd.applyToMesh(m, false);
    return m;
  }
}

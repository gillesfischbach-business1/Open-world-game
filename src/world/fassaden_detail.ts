import { MaterialPluginBase, ShaderLanguage, Texture, type Material, type MaterialDefines, type Mesh, type PBRMaterial, type Scene, type UniformBuffer, type AbstractMesh } from '@babylonjs/core';

/**
 * Nah-Details für die echten LOD2-Fassaden (world/lod2.ts) – damit die Häuser auf Straßenhöhe nicht mehr matschig wirken.
 *
 * Die Fassadenfotos stammen aus Schrägluftbildern: 7–14 Pixel je Meter, und die unteren Geschosse sind oft verdorben
 * (Baumkronen, Schatten und Straße auf die Wand projiziert). Ein Material-Zusatz für die LOD2-Materialien macht daraus:
 *  1. Fassadenart je Gebäude (Putz, Beton/Platten, Ziegel/Klinker, Glas/Metall – tools/fassaden/fassadenarten.py):
 *     EINE zusätzliche Texturabfrage in einem 2×2-Detail-Atlas (Helligkeits-Körnung + Normale, kachelnd in Metern),
 *     nahe der Kamera eingeblendet → scharfe Oberfläche mit Lichtrelief. Wandrichtung und Höhe über Grund liegen je
 *     Eckpunkt vor (eigenes Attribut), damit die Kachelung auf jeder Wand in echten Metern läuft.
 *  2. Erdgeschoss-Zone: Grün im Foto (projizierte Bäume) und stark abweichende Pixel in den unteren Metern werden durch
 *     die saubere Wandfarbe des Gebäudes ersetzt, mit dunklem Sockel und einer ruhigen Fensterreihe (nur Rechnung).
 *  3. Glas: dunkle Fotopixel (Fenster) und Glasfassaden werden glatt → leichter Himmels-Glanz, ohne Zusatzlicht.
 *  4. Nur Stufe high/ultra: Schärfen des Fotos (unscharfe Maske über eine zweite, gröbere Abfrage desselben Fotos).
 * Keine zusätzlichen Zeichenaufrufe, keine neuen Lichter, keine Render-Durchgänge. Abschalten: ?nofdet
 */

/** Einstellungen je Grafikstufe */
export interface FassadenDetailOptions {
  /** kleine Atlas-Fassung (512 px) für Handys / Stufe low */
  lo: boolean;
  /** Details zwischen near und far (m) ausblenden */
  near: number; far: number;
  /** Foto schärfen (zweite Texturabfrage) – nur high/ultra */
  sharpen: boolean;
  anisotropy: number;
}

/** Daten einer LOD2-Atlas-Seite, die lod2.ts beim Bauen übergibt */
export interface Lod2PageInfo {
  /** Weltpositionen und (ungefähre) Normalen je Eckpunkt */
  pos: Float32Array; nor: Float32Array;
  /** Läufe [Gebäude-Index, erster Eckpunkt, Anzahl] */
  runs: Uint32Array;
  /** Gebäude-IDs und Bodenhöhe je Gebäude-Index der Kachel */
  ids: string[]; bases: number[];
}

/** Einstellungen je Stufe: low/mid (Handy) nur die eine Atlas-Abfrage und kurze Reichweite; Schärfen erst ab high */
export function fassadenDetailOptions(tier: 'low' | 'mid' | 'high' | 'ultra', mobile: boolean): FassadenDetailOptions {
  if (tier === 'ultra') return { lo: false, near: 40, far: 120, sharpen: true, anisotropy: 16 };
  if (tier === 'high') return { lo: false, near: 30, far: 90, sharpen: true, anisotropy: 8 };
  if (tier === 'mid') return mobile ? { lo: true, near: 15, far: 45, sharpen: false, anisotropy: 4 } : { lo: false, near: 20, far: 60, sharpen: false, anisotropy: 8 };
  return { lo: true, near: 12, far: 35, sharpen: false, anisotropy: 2 };
}

// Atlas-Aufbau (tools/fassaden/detail_atlas.py): 1024 px, Felder 512 px, davon 32 px Rand und 448 px Kachel
const PAD = 32 / 1024, TILE = 448 / 1024;

export class FassadenDetail {
  /** Art (+4 = ohne Erdgeschoss-Fenster) und saubere Wandfarbe (linear) je Gebäude-ID */
  private arten = new Map<string, [number, number, number, number]>();
  tex: Texture | null = null;
  ready: Promise<void>;
  /** wie viele Seiten den Zusatz tragen (Prüfungen) */
  pages = 0;
  constructor(private scene: Scene, readonly opt: FassadenDetailOptions, base = './data/lod2/') {
    this.ready = this.load(base);
  }

  private async load(base: string) {
    const lin = (c: number) => Math.pow(c / 255, 2.2);
    const [json] = await Promise.all([
      fetch(base + 'fassaden.json').then(r => r.ok ? r.json() : null).catch(() => null) as Promise<{ b: Record<string, number[]> } | null>,
      new Promise<void>(res => {
        // invertY = false: Bildzeile 0 oben (so rechnet der Shader die Felder)
        const t = new Texture(`./assets/tex/${this.opt.lo ? 'lo/' : ''}fassade_detail.webp`, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE,
          () => res(), () => { console.warn('Fassaden-Detail-Atlas fehlt'); this.tex = null; res(); });
        t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; t.anisotropicFilteringLevel = this.opt.anisotropy; this.tex = t;
        setTimeout(res, 15000);
      }),
    ]);
    if (json) for (const [id, v] of Object.entries(json.b)) this.arten.set(id, [v[0], lin(v[1]), lin(v[2]), lin(v[3])]);
  }

  /** Eckpunkt-Daten (Wand-Koordinate, Höhe über Grund, Art; Wandfarbe) an die Seite hängen und den Shader-Zusatz anbringen */
  attach(mesh: Mesh, mat: PBRMaterial, p: Lod2PageInfo) {
    if (!this.tex) return;
    const nv = p.pos.length / 3, a = new Float32Array(nv * 3), c = new Float32Array(nv * 3);
    for (let r = 0; r < p.runs.length; r += 3) {
      const b = p.runs[r], s0 = p.runs[r + 1], n = p.runs[r + 2], base = p.bases[b];
      const art = this.arten.get(p.ids[b]);
      for (let v = s0; v < s0 + n; v++) {
        const x = p.pos[v * 3], y = p.pos[v * 3 + 1], z = p.pos[v * 3 + 2], nx = p.nor[v * 3], nz = p.nor[v * 3 + 2], h = Math.hypot(nx, nz) || 1;
        a[v * 3] = (x * -nz + z * nx) / h;           // Meter entlang der Wand (Richtung (−nz, nx) wie im Shader)
        a[v * 3 + 1] = y - base;                     // Meter über Grund
        a[v * 3 + 2] = art ? art[0] : 1;
        c[v * 3] = art ? art[1] : -1; c[v * 3 + 1] = art ? art[2] : 0; c[v * 3 + 2] = art ? art[3] : 0; // −1: Foto behalten
      }
    }
    mesh.setVerticesData('fdetA', a, false, 3);
    mesh.setVerticesData('fdetB', c, false, 3);
    new FassadenPlugin(mat, this);
    this.pages++;
  }
}

/** Shader-Zusatz (WebGL2 und WebGPU) */
class FassadenPlugin extends MaterialPluginBase {
  constructor(material: Material, private fd: FassadenDetail) {
    super(material, 'FassadenDetail', 205, { FDET: false, FDET_SHARP: false });
    this.doNotSerialize = true;
    this._enable(true);
  }
  getClassName() { return 'FassadenPlugin'; }
  isCompatible(lang: ShaderLanguage) { return lang === ShaderLanguage.GLSL || lang === ShaderLanguage.WGSL; }
  isReadyForSubMesh() { return !this.fd.tex || this.fd.tex.isReady(); }
  prepareDefines(d: MaterialDefines, _s: Scene, mesh: AbstractMesh) {
    d.FDET = !!this.fd.tex && mesh.isVerticesDataPresent('fdetA'); d.FDET_SHARP = d.FDET && this.fd.opt.sharpen;
  }
  getAttributes(attributes: string[], _s: Scene, mesh: AbstractMesh) { if (mesh.isVerticesDataPresent('fdetA')) attributes.push('fdetA', 'fdetB'); }
  getSamplers(samplers: string[]) { samplers.push('fdetSampler'); }
  getUniforms() { return { ubo: [{ name: 'fdetP', size: 4, type: 'vec4' }] }; }
  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat4('fdetP', this.fd.opt.near, this.fd.opt.far, PAD, TILE);
    if (this.fd.tex) ubo.setTexture('fdetSampler', this.fd.tex);
  }
  getCustomCode(shaderType: string, lang?: ShaderLanguage): Record<string, string> | null {
    const W = lang === ShaderLanguage.WGSL;
    if (shaderType === 'vertex') return W ? {
      CUSTOM_VERTEX_DEFINITIONS: '#ifdef FDET\nattribute fdetA: vec3f;\nattribute fdetB: vec3f;\nvarying vFdetA: vec3f;\nvarying vFdetB: vec3f;\n#endif\n',
      CUSTOM_VERTEX_MAIN_END: '#ifdef FDET\nvertexOutputs.vFdetA = vertexInputs.fdetA; vertexOutputs.vFdetB = vertexInputs.fdetB;\n#endif\n',
    } : {
      CUSTOM_VERTEX_DEFINITIONS: '#ifdef FDET\nattribute vec3 fdetA;\nattribute vec3 fdetB;\nvarying vec3 vFdetA;\nvarying vec3 vFdetB;\n#endif\n',
      CUSTOM_VERTEX_MAIN_END: '#ifdef FDET\nvFdetA = fdetA; vFdetB = fdetB;\n#endif\n',
    };
    if (shaderType !== 'fragment') return null;
    return W ? {
      CUSTOM_FRAGMENT_DEFINITIONS: '#ifdef FDET\nvarying vFdetA: vec3f;\nvarying vFdetB: vec3f;\nvar fdetSamplerSampler: sampler;\nvar fdetSampler: texture_2d<f32>;\n#endif\n',
      CUSTOM_FRAGMENT_UPDATE_ALPHA: frag(true),
      '!var roughness: f32=reflectivityOut\\.roughness;': '$0\n' + rough(true),
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: '#ifdef FDET\nfinalEmissive = uniforms.vEmissiveColor * surfaceAlbedo * uniforms.vLightingIntensity.y;\n#endif\n',
    } : {
      CUSTOM_FRAGMENT_DEFINITIONS: '#ifdef FDET\nvarying vec3 vFdetA;\nvarying vec3 vFdetB;\nuniform sampler2D fdetSampler;\n#endif\n',
      CUSTOM_FRAGMENT_UPDATE_ALPHA: frag(false),
      '!float roughness=reflectivityOut\\.roughness;': '$0\n' + rough(false),
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: '#ifdef FDET\nfinalEmissive = vEmissiveColor * surfaceAlbedo * vLightingIntensity.y;\n#endif\n',
    };
  }
}

/**
 * Fragment-Code. Die Formeln sind für beide Sprachen gleich; nur Typen, Ein-/Ausgaben und Funktionsnamen werden
 * ersetzt (kleiner Übersetzer statt zwei handgeschriebener Fassungen).
 * Atlas-Felder (Bild oben links = 0): 0 Putz, 1 Beton/Platten, 2 Ziegel/Klinker, 3 Glas/Metall.
 */
function frag(W: boolean) {
  const src = `
#ifdef FDET
vec3 fdA = IN(vFdetA); vec3 fdC = IN(vFdetB);
vec3 fdN = normalize(IN(vNormalW)); vec3 fdP = IN(vPositionW);
float fdWall = 1.0 - step(0.6, abs(fdN.y));
float fdT = floor(fdA.z + 0.5);
float fdNoWin = step(3.5, fdT); fdT = fdT - 4.0 * fdNoWin;
vec4 fdK = SEL4(fdT);
// Kachelgröße in Metern je Art (Breite, Höhe)
vec2 fdPer = vec2(dot(fdK, vec4(3.0, 3.0, 1.1, 1.35)), dot(fdK, vec4(3.0, 3.0, 1.1, 3.6)));
vec2 fdM = mix(fdP.xz, fdA.xy, fdWall);
vec2 fdU = fdM / fdPer;
vec2 fdCell = vec2(fdT - 2.0 * floor(fdT * 0.5), floor(fdT * 0.5)) * 0.5;
float fdDist = length(EYE.xyz - fdP);
float fdFade = 1.0 - smoothstep(UNI(fdetP).x, UNI(fdetP).y, fdDist);
vec2 fdSc = vec2(UNI(fdetP).w, -UNI(fdetP).w);
vec2 fdDx = DFDX(fdU) * fdSc; vec2 fdDy = DFDY(fdU) * fdSc;
vec2 fdUV = fdCell + vec2(UNI(fdetP).z) + vec2(fract(fdU.x), 1.0 - fract(fdU.y)) * UNI(fdetP).w;
vec3 fdD = vec3(0.5);
if (fdFade > 0.002) { fdD = GRAD(fdUV, fdDx, fdDy); }
// --- Erdgeschoss: verdorbene Foto-Stellen durch die saubere Wandfarbe ersetzen ---
vec3 fdPh = surfaceAlbedo;
float fdH = fdA.y;
float fdHave = step(0.0, fdC.r);
// Baumkronen im Foto: grün bis oliv (G ≥ R, B deutlich kleiner) – nur wenn die Wand selbst nicht so aussieht
float fdVegP = smoothstep(-0.06, 0.04, (fdPh.g - 0.92 * fdPh.r) / (fdPh.g + 0.02)) * smoothstep(0.18, 0.4, (fdPh.g - fdPh.b) / (fdPh.g + 0.02));
float fdVegC = smoothstep(-0.06, 0.04, (fdC.g - 0.92 * fdC.r) / (fdC.g + 0.02)) * smoothstep(0.18, 0.4, (fdC.g - fdC.b) / (fdC.g + 0.02));
float fdVeg = fdVegP * (1.0 - fdVegC) * fdWall;
float fdLow = fdWall * (1.0 - smoothstep(3.2, 7.0, fdH));
float fdDev = clamp(length(fdPh - fdC) / (dot(fdC, vec3(0.333)) + 0.04) * 0.9, 0.0, 1.0);
float fdRep = max(fdVeg, fdLow * (0.35 + 0.65 * fdDev)) * fdHave;
// ruhige Fensterreihe im Erdgeschoss (alle 3 m ein 1,6 m breites Fenster von 0,6 bis 2,8 m) und dunkler Sockel
float fdAx = max(fwidth(fdA.x), 0.002); float fdAy = max(fwidth(fdH), 0.002);
float fdFx = abs(fract(fdA.x / 3.0) - 0.5) * 3.0;
float fdWx = 1.0 - smoothstep(0.8 - fdAx, 0.8 + fdAx, fdFx);
float fdWy = smoothstep(0.6 - fdAy, 0.6 + fdAy, fdH) * (1.0 - smoothstep(2.8 - fdAy, 2.8 + fdAy, fdH));
float fdWin = fdWx * fdWy * (1.0 - fdNoWin);
float fdFrame = (1.0 - smoothstep(0.03 - fdAx, 0.03 + fdAx, abs(fdFx - 0.78))) * fdWy + (1.0 - smoothstep(0.04 - fdAx, 0.04 + fdAx, fdFx)) * fdWin;
float fdTr = (1.0 - smoothstep(0.025 - fdAy, 0.025 + fdAy, abs(fdH - 2.25))) * fdWin;   // Kämpfer (Querprofil)
vec3 fdBase = mix(fdC, vec3(0.045, 0.055, 0.065) * (0.8 + 0.25 * smoothstep(0.6, 2.8, fdH)), fdWin);
fdBase = mix(fdBase, vec3(0.16, 0.165, 0.17), clamp(fdFrame + fdTr, 0.0, 1.0) * (1.0 - fdNoWin));
fdBase = fdBase * (1.0 - 0.45 * (1.0 - smoothstep(0.32 - fdAy, 0.32 + fdAy, fdH)));
surfaceAlbedo = mix(fdPh, max(fdBase, vec3(0.0)), fdRep);
// --- Glas: dunkle Fotopixel (Fenster), Glasfassaden, Erdgeschoss-Fenster ---
float fdLum = dot(surfaceAlbedo, vec3(0.3, 0.59, 0.11));
float fdGlass = max(max((1.0 - smoothstep(0.02, 0.06, fdLum)) * fdWall, fdWin * fdRep), fdK.w * 0.6 * fdWall);
// --- Körnung und Relief der Fassadenart ---
float fdAmp = dot(fdK, vec4(0.9, 1.0, 1.0, 0.8)) * fdFade * (1.0 - 0.5 * fdGlass);
float fdMul = max(0.0, 1.0 + (fdD.r - 0.5) * 2.0 * fdAmp);
#ifdef FDET_SHARP
vec3 fdBl = BIAS().rgb;
float fdL0 = dot(ALBTEX.rgb, vec3(0.333));
float fdSh = clamp(1.0 + 0.8 * (fdL0 - dot(fdBl, vec3(0.333))) / max(fdL0, 0.05), 0.6, 1.5);
fdMul = fdMul * mix(1.0, fdSh, fdFade * (1.0 - fdRep));
#endif
surfaceAlbedo = surfaceAlbedo * fdMul;
vec3 fdTan = mix(vec3(1.0, 0.0, 0.0), normalize(vec3(-fdN.z, 0.0, fdN.x) + vec3(0.0001, 0.0, 0.0)), fdWall);
vec3 fdBit = mix(vec3(0.0, 0.0, 1.0), vec3(0.0, 1.0, 0.0), fdWall);
vec2 fdNt = (fdD.gb - vec2(0.5)) * 2.0 * fdFade * dot(fdK, vec4(0.8, 1.0, 1.2, 1.0)) * (1.0 - 0.7 * fdWin * fdRep);
normalW = normalize(normalW + fdTan * fdNt.x + fdBit * fdNt.y);
#endif
`;
  if (!W) return src
    .replace(/IN\((\w+)\)/g, '$1').replace(/UNI\((\w+)\)/g, '$1').replace(/EYE/g, 'vEyePosition')
    .replace(/SEL4\(fdT\)/g, 'vec4(equal(vec4(fdT), vec4(0.0, 1.0, 2.0, 3.0)))')
    .replace(/DFDX/g, 'dFdx').replace(/DFDY/g, 'dFdy')
    .replace(/^(.*)GRAD\(([^)]*)\)(.*)$/m, '#ifdef WEBGL2\n$1textureGrad(fdetSampler, $2).rgb$3\n#else\n$1texture2D(fdetSampler, fdUV).rgb$3\n#endif')
    .replace(/BIAS\(\)/g, 'texture2D(albedoSampler, vAlbedoUV + uvOffset, 2.0)').replace(/ALBTEX/g, 'albedoTexture');
  // WGSL: Deklarationen „typ name =“ → „var name: typ =“, Typen und Funktionen umbenennen
  return src
    .replace(/IN\((\w+)\)/g, 'fragmentInputs.$1').replace(/UNI\((\w+)\)/g, 'uniforms.$1').replace(/EYE/g, 'scene.vEyePosition')
    .replace(/SEL4\(fdT\)/g, 'select(vec4f(0.0), vec4f(1.0), vec4f(fdT) == vec4f(0.0, 1.0, 2.0, 3.0))')
    .replace(/DFDX/g, 'dpdx').replace(/DFDY/g, 'dpdy')
    .replace(/GRAD\(([^)]*)\)/g, 'textureSampleGrad(fdetSampler, fdetSamplerSampler, $1).rgb')
    .replace(/BIAS\(\)/g, 'textureSampleBias(albedoSampler, albedoSamplerSampler, fragmentInputs.vAlbedoUV + uvOffset, 2.0)').replace(/ALBTEX/g, 'albedoTexture')
    .replace(/^(\s*)(?:float|vec2|vec3|vec4) (fd\w+) =/gm, '$1var $2 =')
    .replace(/; (?:float|vec2|vec3|vec4) (fd\w+) =/g, '; var $1 =')
    .replace(/\bvec([234])\(/g, 'vec$1f(');
}

function rough(W: boolean) {
  return `#ifdef FDET
roughness = mix(roughness, dot(fdK, vec4(0.88, 0.82, 0.86, 0.45)), fdWall);
roughness = mix(roughness, 0.1, fdGlass * 0.75);
microSurface = 1.0 - roughness;
#endif
`.replace(/\bvec4\(/g, W ? 'vec4f(' : 'vec4(');
}

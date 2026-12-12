/**
 * Leistungsstufen (übernommen und vereinfacht aus Lëtz Adventures):
 * Gerät erkennen → Stufe wählen → während des Spiels Auflösung nachregeln.
 * Was das Spiel schwer macht, ist hier fast nur die Pixelmenge (Füllrate) – Geometrie ist sparsam.
 */
export type Tier = 'low' | 'mid' | 's20' | 'high' | 'ultra';
/**
 * maxMP: Pixelbudget (Megapixel) · minScale: kleinste Auflösung (× CSS-Pixel) · bloom: Leuchten (Nachbearbeitung)
 * msaa: Kantenglättung direkt auf der Leinwand (auf Handy-Grafikchips fast kostenlos) · tex: Texturgröße je Material
 * fps: Bildraten-Obergrenze (120-Hz-Handys: 60 reicht, schont Akku und Wärme) · target: Ziel für die Auflösungsregelung
 */
export interface Preset { maxMP: number; minScale: number; bloom: boolean; fxaa: boolean; outline: boolean; people: number; traffic: number; view: number; fog: number; clouds: boolean; msaa: number; tex: number; aniso: number; fps: number; target: number; grass: boolean; detail: number }
export const PRESETS: Record<Tier, Preset> = {
  low: { maxMP: 0.42, minScale: 0.6, bloom: false, fxaa: false, outline: false, people: 10, traffic: 5, view: 180, fog: 0.0042, clouds: false, msaa: 1, tex: 256, aniso: 2, fps: 60, target: 30, grass: false, detail: 70 },
  mid: { maxMP: 0.7, minScale: 0.8, bloom: false, fxaa: false, outline: true, people: 18, traffic: 8, view: 260, fog: 0.0032, clouds: true, msaa: 4, tex: 256, aniso: 4, fps: 60, target: 40, grass: false, detail: 100 },
  // Samsung Galaxy S20 FE (Mali-G77 / Adreno 650) und vergleichbare Handys: 0,85 MP, MSAA statt Nachbearbeitung, feste 60 fps
  s20: { maxMP: 0.85, minScale: 1.0, bloom: false, fxaa: false, outline: true, people: 24, traffic: 10, view: 300, fog: 0.0028, clouds: true, msaa: 4, tex: 256, aniso: 4, fps: 60, target: 55, grass: true, detail: 120 },
  high: { maxMP: 2.2, minScale: 0.8, bloom: true, fxaa: false, outline: true, people: 34, traffic: 14, view: 420, fog: 0.0021, clouds: true, msaa: 4, tex: 512, aniso: 8, fps: 0, target: 50, grass: true, detail: 200 },
  ultra: { maxMP: 3.7, minScale: 1.0, bloom: true, fxaa: false, outline: true, people: 46, traffic: 18, view: 600, fog: 0.0016, clouds: true, msaa: 4, tex: 512, aniso: 8, fps: 0, target: 50, grass: true, detail: 320 },
};
export const TIER_ORDER: Tier[] = ['low', 'mid', 's20', 'high'];

export function detect() {
  let gpu = 'unbekannt';
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) { const e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  } catch { /* egal */ }
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const mobile = nav.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (touch && /Macintosh/.test(navigator.userAgent)));
  return { gpu, mobile, mem: nav.deviceMemory ?? null, cores: navigator.hardwareConcurrency || 4, webgpu: 'gpu' in navigator, model: /SM-G78[01]/i.test(navigator.userAgent) };
}
export function chooseTier(d: ReturnType<typeof detect>): Tier {
  const g = d.gpu.toLowerCase();
  // starke Handy-Grafikchips (S20 FE: Mali-G77 bzw. Adreno 650; ähnlich: Mali-G76/G78, Adreno 64x–7xx, Xclipse, Apple)
  const strongPhone = d.model || /mali-g7[6-9]\b|mali-g7[1-9]\d|adreno[^0-9]*(6[4-9]\d|7\d\d|8\d\d)|xclipse|immortalis|apple/.test(g);
  if (d.mobile && strongPhone && !(d.mem !== null && d.mem <= 3)) return 's20';
  let s = /swiftshader|llvmpipe|software|mali-[2-4]\d\d|mali-t|adreno[^0-9]*[2-5]\d\d\b|powervr|sgx|intel.*hd graphics ?[2-5]\d\d|videocore/.test(g) ? 0
    : /nvidia|geforce|rtx|radeon (rx|pro)|apple m\d|adreno[^0-9]*(7[3-9]\d|8\d\d)|immortalis|mali-g7[1-9]\d|xclipse/.test(g) ? 2 : /apple/.test(g) ? (d.webgpu ? 2 : 1) : 1;
  if (d.mem !== null && d.mem <= 2) s = 0;
  if (d.mobile) s = Math.min(s, 1);
  return (['low', 'mid', 'high'] as Tier[])[s];
}
const KEY = 'faarwen-tier-v2';
export function savedTier(): Tier | null { try { return localStorage.getItem(KEY) as Tier | null; } catch { return null; } }
export function saveTier(t: Tier) { try { localStorage.setItem(KEY, t); } catch { /* egal */ } }

/**
 * Regelt die Auflösung nach der Bildrate – in wenigen festen Stufen und höchstens alle 5 s
 * (jeder Wechsel legt neue Render-Puffer an, häufiges Hin und Her würde selbst ruckeln).
 * Gezählt werden wirklich gezeichnete Bilder (bei 120-Hz-Bildschirmen wird jedes zweite übersprungen).
 */
export class Resolution {
  scale = 1; private acc = 0; private frames = 0; private quiet = 0; fps = 60; private steps: number[] = [];
  constructor(private preset: Preset, private target: number, private apply: (s: number) => void) { this.fit(); }
  /** höchste Skalierung, die das Pixelbudget einhält */
  maxScale() { const css = innerWidth * innerHeight, dpr = Math.min(devicePixelRatio || 1, 3); return Math.max(Math.min(this.preset.minScale, dpr), Math.min(dpr, Math.sqrt(this.preset.maxMP * 1e6 / css))); }
  fit() {
    const max = this.maxScale(), min = Math.min(this.preset.minScale, max);
    this.steps = [min, (min + max) / 2, max].filter((v, i, a) => i === 0 || v - a[i - 1] > 0.05);
    this.scale = this.steps[this.steps.length - 1]; this.apply(this.scale); this.quiet = 3;
  }
  /** pro gezeichnetem Bild aufrufen */
  tick(dt: number) {
    this.acc += dt; this.frames++;
    if (this.acc < 1) return;
    this.fps = this.frames / this.acc; this.acc = 0; this.frames = 0;
    if (this.quiet > 0) { this.quiet--; return; }
    const i = this.steps.indexOf(this.scale);
    if (this.fps < this.target - 5 && i > 0) { this.scale = this.steps[i - 1]; this.apply(this.scale); this.quiet = 5; }
    else if (this.fps > this.target + 8 && i < this.steps.length - 1) { this.scale = this.steps[i + 1]; this.apply(this.scale); this.quiet = 8; }
  }
}

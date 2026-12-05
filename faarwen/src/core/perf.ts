/**
 * Leistungsstufen (übernommen und vereinfacht aus Lëtz Adventures):
 * Gerät erkennen → Stufe wählen → während des Spiels Auflösung nachregeln.
 * Was das Spiel schwer macht, ist hier fast nur die Pixelmenge (Füllrate) – Geometrie ist sparsam.
 */
export type Tier = 'low' | 'mid' | 'high' | 'ultra';
export interface Preset { maxMP: number; minScale: number; bloom: boolean; fxaa: boolean; outline: boolean; people: number; traffic: number; view: number; fog: number; clouds: boolean; msaa: number }
export const PRESETS: Record<Tier, Preset> = {
  low: { maxMP: 0.42, minScale: 0.4, bloom: false, fxaa: false, outline: false, people: 10, traffic: 5, view: 170, fog: 0.0042, clouds: false, msaa: 1 },
  mid: { maxMP: 0.9, minScale: 0.5, bloom: true, fxaa: true, outline: true, people: 20, traffic: 9, view: 260, fog: 0.0030, clouds: true, msaa: 1 },
  high: { maxMP: 2.2, minScale: 0.6, bloom: true, fxaa: true, outline: true, people: 34, traffic: 14, view: 420, fog: 0.0021, clouds: true, msaa: 4 },
  ultra: { maxMP: 3.7, minScale: 0.75, bloom: true, fxaa: true, outline: true, people: 46, traffic: 18, view: 600, fog: 0.0016, clouds: true, msaa: 4 },
};

export function detect() {
  let gpu = 'unbekannt';
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    if (gl) { const e = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  } catch { /* egal */ }
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const mobile = nav.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (touch && /Macintosh/.test(navigator.userAgent)));
  return { gpu, mobile, mem: nav.deviceMemory ?? null, cores: navigator.hardwareConcurrency || 4, webgpu: 'gpu' in navigator };
}
export function chooseTier(d: ReturnType<typeof detect>): Tier {
  const g = d.gpu.toLowerCase();
  let s = /swiftshader|llvmpipe|software|mali-[2-4]\d\d|mali-t|adreno[^0-9]*[2-5]\d\d\b|powervr|sgx|intel.*hd graphics ?[2-5]\d\d|videocore/.test(g) ? 0
    : /nvidia|geforce|rtx|radeon (rx|pro)|apple m\d|adreno[^0-9]*(7[3-9]\d|8\d\d)|immortalis|mali-g7[1-9]\d|xclipse/.test(g) ? 2 : /apple/.test(g) ? (d.webgpu ? 2 : 1) : 1;
  if (d.mem !== null && d.mem <= 2) s = 0;
  if (d.mobile) s = Math.min(s, 1);
  return (['low', 'mid', 'high'] as Tier[])[s];
}
const KEY = 'faarwen-tier';
export function savedTier(): Tier | null { try { return localStorage.getItem(KEY) as Tier | null; } catch { return null; } }
export function saveTier(t: Tier) { try { localStorage.setItem(KEY, t); } catch { /* egal */ } }

/** Regelt die Auflösung nach der gemessenen Bildrate (Ziel 30+ auf Handys, 50+ am PC) */
export class Resolution {
  scale: number; private acc = 0; private frames = 0; fps = 60;
  constructor(private preset: Preset, private target: number, private apply: (s: number) => void) { this.scale = 1; this.fit(); }
  /** höchste Skalierung, die das Pixelbudget einhält */
  maxScale() { const css = innerWidth * innerHeight, dpr = Math.min(devicePixelRatio || 1, 3); return Math.max(this.preset.minScale, Math.min(dpr, Math.sqrt(this.preset.maxMP * 1e6 / css))); }
  fit() { this.scale = Math.min(this.scale === 1 ? this.maxScale() : this.scale, this.maxScale()); this.apply(this.scale); }
  tick(dt: number) {
    this.acc += dt; this.frames++;
    if (this.acc < 2) return;
    this.fps = this.frames / this.acc; this.acc = 0; this.frames = 0;
    const max = this.maxScale();
    if (this.fps < this.target - 4 && this.scale > this.preset.minScale) { this.scale = Math.max(this.preset.minScale, this.scale * 0.88); this.apply(this.scale); }
    else if (this.fps > this.target + 12 && this.scale < max) { this.scale = Math.min(max, this.scale * 1.06); this.apply(this.scale); }
  }
}

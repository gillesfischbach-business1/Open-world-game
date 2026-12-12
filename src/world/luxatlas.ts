import { DynamicTexture, PBRMaterial, Color3, Texture, type Scene } from '@babylonjs/core';

/**
 * EINE gemeinsame Atlas-Textur für alles Luxemburgische: Kennzeichen, Straßenschilder, Verkehrszeichen,
 * Haltestellen, Fahnen, Plakate und einfarbige Flächen (Masten, Rahmen). Zur Laufzeit auf einem Canvas gezeichnet –
 * nichts zum Herunterladen. Ein Material für alle Teile → wenige Zeichenaufrufe.
 * Handy: 1024 × 1024 (alles auf 70 % verkleinert), sonst 2048 × 1024.
 */
export interface Rect { x: number; y: number; w: number; h: number; u0: number; v0: number; u1: number; v1: number; }
type Ctx = CanvasRenderingContext2D;

/** Kennzeichen: 520 × 110 mm (seit 2023), schwarz auf gelb, Euro-Feld mit „L“ */
export const PLATE_COLS = 4, PLATE_ROWS = 16, PLATES = PLATE_COLS * PLATE_ROWS;
const FONT = '"Arial Narrow", "Roboto Condensed", "DejaVu Sans Condensed", "Liberation Sans Narrow", Arial, sans-serif';

export class LuxAtlas {
  tex: DynamicTexture; mat: PBRMaterial; W: number; H: number; s: number;
  private ctx: Ctx; private cx = 0; private cy = 0; private rowH = 0; private sw = new Map<string, Rect>(); private named = new Map<string, Rect>();
  /** Zellen der Kennzeichen (Nr. 0 = Vorlage im Automodell) */ plates: Rect[] = [];
  full = false;
  constructor(scene: Scene, lite: boolean) {
    this.W = lite ? 1024 : 2048; this.H = 1024; this.s = lite ? 0.7 : 1;
    this.tex = new DynamicTexture('lux_atlas', { width: this.W, height: this.H }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    this.tex.anisotropicFilteringLevel = 8; this.tex.wrapU = this.tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.ctx = this.tex.getContext() as unknown as Ctx;
    this.ctx.fillStyle = '#808080'; this.ctx.fillRect(0, 0, this.W, this.H);
    const m = new PBRMaterial('lux_atlas', scene); m.albedoTexture = this.tex; m.albedoColor = Color3.White(); m.metallic = 0; m.roughness = 0.55;
    this.mat = m;
    this.drawPlates();
  }
  /** freie Fläche reservieren (Regalverfahren, 2 px Rand gegen Ausbluten der Mip-Stufen) */
  alloc(w: number, h: number): Rect {
    w = Math.ceil(w * this.s); h = Math.ceil(h * this.s);
    const P = 2;
    if (this.cx + w + P > this.W) { this.cx = 0; this.cy += this.rowH + P; this.rowH = 0; }
    if (this.cy + h + P > this.H) { this.full = true; console.warn('Lux-Atlas voll'); return this.swatch('#7a7d80'); }
    const r = this.rect(this.cx + P, this.cy + P, w, h);
    this.cx += w + P; this.rowH = Math.max(this.rowH, h + P);
    return r;
  }
  private rect(x: number, y: number, w: number, h: number): Rect {
    // Canvas-y nach unten, Textur-v nach oben (invertY)
    return { x, y, w, h, u0: x / this.W, u1: (x + w) / this.W, v0: 1 - (y + h) / this.H, v1: 1 - y / this.H };
  }
  /** einfarbige Fläche (Mitte eines 8×8-Feldes) */
  swatch(color: string): Rect {
    let r = this.sw.get(color); if (r) return r;
    const s0 = this.s; this.s = 1; const a = this.alloc(8, 8); this.s = s0;
    this.ctx.fillStyle = color; this.ctx.fillRect(a.x - 1, a.y - 1, a.w + 2, a.h + 2);
    r = this.rect(a.x + 3.5, a.y + 3.5, 1, 1); this.sw.set(color, r); return r;
  }
  /** einmal gezeichnete Grafik unter einem Namen wiederverwenden */
  draw(name: string, w: number, h: number, paint: (c: Ctx, w: number, h: number) => void): Rect {
    let r = this.named.get(name); if (r) return r;
    r = this.alloc(w, h);
    if (r.w > 1) { const c = this.ctx; c.save(); c.translate(r.x, r.y); c.beginPath(); c.rect(0, 0, r.w, r.h); c.clip(); paint(c, r.w, r.h); c.restore(); }
    this.named.set(name, r); return r;
  }
  commit() { this.tex.update(true); }

  // ———————————————— Kennzeichen ————————————————
  private drawPlates() {
    const pw = 128, ph = 27, r = rng(1997), L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
    for (let i = 0; i < PLATES; i++) {
      // Format seit 2003: zwei Buchstaben + vier Ziffern („AB 1234“); Nr. 0 = Blëtz' Wunschkennzeichen
      const txt = i === 0 ? 'BL 1997' : L[Math.floor(r() * L.length)] + L[Math.floor(r() * L.length)] + ' ' + String(Math.floor(r() * 10000)).padStart(4, '0');
      this.plates.push(this.draw('plate' + i, pw, ph, (c, w, h) => plate(c, w, h, txt)));
    }
  }
}

function plate(c: Ctx, w: number, h: number, txt: string) {
  c.fillStyle = '#1a1a1a'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#f6cf1d'; roundRect(c, 1, 1, w - 2, h - 2, h * 0.12); c.fill();
  // Euro-Feld: blau, 12 Sterne im Kreis, „L“
  const bw = h * 0.42;
  c.fillStyle = '#0a3a9a'; roundRect(c, 1.5, 1.5, bw, h - 3, h * 0.1); c.fill();
  c.fillStyle = '#ffd617'; const ccx = 1.5 + bw / 2, ccy = h * 0.33, rr = h * 0.17;
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; c.fillRect(ccx + Math.cos(a) * rr - 0.6, ccy + Math.sin(a) * rr - 0.6, 1.3, 1.3); }
  c.fillStyle = '#fff'; c.font = `700 ${Math.round(h * 0.38)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText('L', ccx, h * 0.9);
  // Schrift: schwarz, schmal
  c.fillStyle = '#111'; fitText(c, txt, bw + (w - bw) / 2 + 1, h * 0.53, w - bw - 8, h * 0.74, 700);
}

// ———————————————— Zeichen-Helfer (auch für luxembourg.ts) ————————————————
export function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/** Text mittig in Breite maxW einpassen (Schrift wird schmaler gezogen statt abgeschnitten) */
export function fitText(c: Ctx, t: string, x: number, y: number, maxW: number, size: number, weight = 700, family = FONT) {
  c.font = `${weight} ${Math.round(size)}px ${family}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const m = c.measureText(t).width;
  if (m > maxW) { c.save(); c.translate(x, y); c.scale(maxW / m, 1); c.fillText(t, 0, 0); c.restore(); } else c.fillText(t, x, y);
}
export { FONT };
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

let atlas: LuxAtlas | null = null; let atlasScene: Scene | null = null;
/** gemeinsamer Atlas der Szene (lite = Handy/schwache Geräte; nur beim ersten Aufruf wirksam) */
export function luxAtlas(scene: Scene, lite = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)): LuxAtlas {
  if (!atlas || atlasScene !== scene) { atlas = new LuxAtlas(scene, lite); atlasScene = scene; atlas.commit(); }
  return atlas;
}

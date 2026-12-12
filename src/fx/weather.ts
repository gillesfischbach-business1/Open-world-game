import { ParticleSystem, DynamicTexture, Texture, Vector3, Color4, Observable, BoxParticleEmitter, type Scene, type Camera } from '@babylonjs/core';
import { FX } from './surface';

/** Wetterlage: sonnig, bewölkt, Regen (Gewitter = Regen mit Blitzen) */
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm';
export const WEATHER_KINDS: WeatherKind[] = ['clear', 'cloudy', 'rain', 'storm'];
const TARGET: Record<WeatherKind, { cover: number; rain: number; wind: number }> = {
  clear: { cover: 0.28, rain: 0, wind: 0.7 },
  cloudy: { cover: 0.78, rain: 0, wind: 1.1 },
  rain: { cover: 0.97, rain: 0.75, wind: 1.4 },
  storm: { cover: 1, rain: 1, wind: 2 },
};
// Luxemburg: oft wechselhaft – Wahrscheinlichkeit der nächsten Wetterlage
const NEXT: Array<[WeatherKind, number]> = [['clear', 0.36], ['cloudy', 0.36], ['rain', 0.2], ['storm', 0.08]];

/**
 * Wetter mit weichen Übergängen. Schnittstelle (auch für Team Audio):
 * - `kind` aktuelle Lage, `rain` Regenstärke 0 … 1 (geglättet), `wet` Nässe der Straßen 0 … 1, `cover` Bewölkung
 * - `onChange` meldet jeden Wechsel { kind, prev }, `onThunder` jeden Blitz { delay: Sekunden bis zum Donner, strength }
 * - `set(kind, fadeSeconds)` stellt das Wetter von Hand (schaltet den Zufallswechsel ab, `auto = true` wieder an)
 * Regen: Tropfen-Partikel um die Kamera (Anzahl je Stufe), Straßen werden nass, Pfützen bilden sich langsam.
 */
export class Weather {
  kind: WeatherKind = 'clear'; auto = true;
  cover = TARGET.clear.cover; rain = 0; wet = 0; puddle = 0; wind = TARGET.clear.wind; flash = 0;
  readonly onChange = new Observable<{ kind: WeatherKind; prev: WeatherKind }>();
  readonly onThunder = new Observable<{ delay: number; strength: number }>();
  private fade = 30; private nextIn = 0; private rainPS: ParticleSystem | null = null; private flashT = -1; private boltT = 8;
  private emitter = new Vector3();
  constructor(private scene: Scene, private camera: Camera, private maxDrops: number) {
    const q = new URLSearchParams(location.search).get('wetter');
    if (q && (WEATHER_KINDS as string[]).includes(q)) { this.set(q as WeatherKind, 0); }
    this.nextIn = 0.6 + Math.random() * 0.8; // erster Wechsel nach 0,6–1,4 Spielstunden
    // Messungen (?bench, ?diag) und automatische Tests: gleichbleibendes Wetter, damit Ergebnisse vergleichbar sind
    const u = new URLSearchParams(location.search); if (u.has('bench') || u.has('diag') || (navigator.webdriver && !u.has('stream'))) this.auto = false; // Cloud-Betrieb (?stream) wechselt normal
  }
  /** Wetter von Hand setzen; fade = Übergangszeit in Sekunden (0 = sofort) */
  set(kind: WeatherKind, fade = 20, keepAuto = false) {
    if (!keepAuto) this.auto = false;
    const prev = this.kind; this.kind = kind; this.fade = Math.max(0.001, fade);
    if (fade <= 0) { const t = TARGET[kind]; this.cover = t.cover; this.rain = t.rain; this.wind = t.wind; this.wet = t.rain > 0 ? 1 : 0; this.puddle = t.rain > 0 ? 1 : 0; }
    if (prev !== kind) this.onChange.notifyObservers({ kind, prev });
  }
  private ensureRain() {
    if (this.rainPS || this.maxDrops <= 0) return;
    // Tropfen-Textur: dünner, oben ausblendender Strich
    const tex = new DynamicTexture('regentropfen', { width: 8, height: 64 }, this.scene, false);
    const g = tex.getContext() as CanvasRenderingContext2D, gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0.9)');
    g.clearRect(0, 0, 8, 64); g.fillStyle = gr; g.fillRect(2, 0, 4, 64); tex.update(); tex.hasAlpha = true; tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const ps = this.rainPS = new ParticleSystem('regen', this.maxDrops, this.scene);
    ps.particleTexture = tex; ps.emitter = this.emitter;
    const box = new BoxParticleEmitter(); box.minEmitBox = new Vector3(-16, 9, -16); box.maxEmitBox = new Vector3(16, 14, 16);
    box.direction1 = new Vector3(0.6, -10, 0.2); box.direction2 = new Vector3(0.9, -10, 0.4); ps.particleEmitterType = box;
    ps.minEmitPower = 1; ps.maxEmitPower = 1.25; ps.minLifeTime = 1.15; ps.maxLifeTime = 1.45; ps.updateSpeed = 1 / 60;
    ps.minSize = 1; ps.maxSize = 1; ps.minScaleX = 0.008; ps.maxScaleX = 0.014; ps.minScaleY = 0.35; ps.maxScaleY = 0.6;
    ps.billboardMode = ParticleSystem.BILLBOARDMODE_STRETCHED; ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.color1 = new Color4(0.75, 0.8, 0.88, 0.3); ps.color2 = new Color4(0.65, 0.7, 0.8, 0.2); ps.colorDead = new Color4(0.7, 0.75, 0.85, 0.25);
    ps.emitRate = 0; ps.isLocal = false; ps.renderingGroupId = 0;
    ps.start();
  }
  /** einmal pro Bild: dt in Sekunden, hour = Spielzeit (für die zufälligen Wechsel) */
  update(dt: number, hourStep: number) {
    if (this.auto) {
      this.nextIn -= hourStep;
      if (this.nextIn <= 0) {
        let r = Math.random(), next: WeatherKind = 'clear';
        for (const [k, p] of NEXT) { if (r < p) { next = k; break; } r -= p; }
        this.nextIn = 1.2 + Math.random() * 2.5; // 1,2–3,7 Spielstunden (≈ 2½–7½ Minuten)
        this.set(next, 45, true);
      }
    }
    const t = TARGET[this.kind], k = Math.min(1, dt / this.fade * 3);
    this.cover += (t.cover - this.cover) * k; this.wind += (t.wind - this.wind) * k;
    // Regen setzt erst ein, wenn es zugezogen ist; hört vor dem Aufklaren auf
    const rainWant = this.cover > 0.85 ? t.rain : 0; this.rain += (rainWant - this.rain) * Math.min(1, dt / Math.max(2, this.fade * 0.5) * 3);
    // Straßen werden in ~40 s nass, trocknen in ~3 min; Pfützen langsamer
    if (this.rain > 0.05) { this.wet = Math.min(1, this.wet + dt * this.rain / 40); this.puddle = Math.min(1, this.puddle + dt * this.rain / 90); }
    else { this.wet = Math.max(0, this.wet - dt / 180); this.puddle = Math.max(0, this.puddle - dt / 300); }
    // Tropfen um die Kamera
    if (this.rain > 0.02) this.ensureRain();
    if (this.rainPS) {
      const c = this.camera.globalPosition; this.emitter.set(c.x + this.wind * 1.5, c.y, c.z);
      this.rainPS.emitRate = this.maxDrops / 1.3 * Math.min(1, this.rain);
      const b = this.rainPS.particleEmitterType as BoxParticleEmitter; b.direction1.set(this.wind * 0.6, -10, this.wind * 0.2); b.direction2.set(this.wind * 0.9, -10, this.wind * 0.4);
    }
    // Gewitter: Blitze mit Donner-Meldung (Ton macht Team Audio)
    this.flash = 0;
    if (this.kind === 'storm' && this.rain > 0.5) {
      this.boltT -= dt;
      if (this.boltT <= 0) { this.boltT = 6 + Math.random() * 14; this.flashT = 0; const dist = 0.4 + Math.random() * 3; this.onThunder.notifyObservers({ delay: dist * 2.9, strength: 1 / (0.6 + dist) }); }
    }
    if (this.flashT >= 0) { this.flashT += dt; const f = this.flashT; this.flash = f < 0.08 ? 1 : f < 0.16 ? 0.25 : f < 0.24 ? 0.8 : Math.max(0, 0.8 - (f - 0.24) * 4); if (f > 0.5) this.flashT = -1; }
    FX.wet = this.wet; FX.puddle = this.puddle; FX.rain = this.rain; FX.wind = this.wind;
  }
}

/**
 * Klang ohne Dateien (WebAudio): Effekte und eine ruhige, selbst komponierende Musik.
 * Jedes Viertel hat seine Tonleiter – der Souk klingt nach Hijaz (orientalisch), die Cité warm in Dur,
 * der Grund nachdenklich dorisch. Graue Viertel spielen leiser und mit weniger Tönen.
 */
const SCALES: Record<string, number[]> = {
  rot: [0, 1, 4, 5, 7, 8, 10],          // Hijaz
  orange: [0, 2, 4, 5, 7, 9, 11],       // Dur
  gelb: [0, 2, 4, 7, 9],                // Dur-Pentatonik
  gruen: [0, 2, 4, 6, 7, 9, 11],        // Lydisch
  blau: [0, 2, 3, 5, 7, 9, 10],         // Dorisch
  lila: [0, 1, 3, 5, 7, 8, 10],         // Phrygisch
  weiss: [0, 2, 4, 7, 9],
};
export class Sound {
  ctx: AudioContext | null = null; private master!: GainNode; private musicG!: GainNode; on = true; private next = 0; private step = 0;
  district = 'weiss'; colorful = 0;
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext(); this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination);
      this.musicG = this.ctx.createGain(); this.musicG.gain.value = 0.18; this.musicG.connect(this.master);
      const verb = this.ctx.createDelay(); verb.delayTime.value = 0.32; const fb = this.ctx.createGain(); fb.gain.value = 0.35;
      this.musicG.connect(verb); verb.connect(fb); fb.connect(verb); verb.connect(this.master);
    } catch { this.ctx = null; }
  }
  private tone(f: number, t: number, dur: number, vol: number, type: OscillatorType = 'sine', dest?: AudioNode) {
    if (!this.ctx || !this.on) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest ?? this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  pickup() { if (!this.ctx) return; const t = this.ctx.currentTime; [880, 1320, 1760].forEach((f, i) => this.tone(f, t + i * 0.06, 0.35, 0.12, 'triangle')); }
  coin() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(1400, t, 0.12, 0.08, 'square'); this.tone(2100, t + 0.06, 0.2, 0.06, 'square'); }
  pulse(base: number) { if (!this.ctx) return; const t = this.ctx.currentTime; for (let i = 0; i < 6; i++) this.tone(base * Math.pow(1.5, i % 3) * (1 + (i >> 1) * 0.5), t + i * 0.05, 1.2, 0.07, 'sine'); }
  bump(v: number) { if (!this.ctx) return; const t = this.ctx.currentTime, k = Math.min(1, v / 20); this.tone(70 + k * 30, t, 0.25, 0.12 + k * 0.12, 'sawtooth'); this.tone(180, t, 0.08, 0.05 * k, 'square'); }
  click() { if (!this.ctx) return; this.tone(660, this.ctx.currentTime, 0.08, 0.05, 'triangle'); }
  success() { if (!this.ctx) return; const t = this.ctx.currentTime; [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, t + i * 0.11, 1.1, 0.1, 'triangle')); }
  firework() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(120 + Math.random() * 80, t, 0.5, 0.15, 'sawtooth'); for (let i = 0; i < 5; i++) this.tone(1500 + Math.random() * 2500, t + 0.05 + i * 0.03, 0.4, 0.03, 'sine'); }

  /** generative Musik: alle paar hundert Millisekunden ein Ton aus der Tonleiter des Viertels */
  tick() {
    if (!this.ctx || !this.on) return;
    const now = this.ctx.currentTime; if (now < this.next) return;
    const sc = SCALES[this.district] ?? SCALES.weiss, root = 220 * Math.pow(2, ({ rot: 2, orange: 7, gelb: 4, gruen: 5, blau: 0, lila: 3, weiss: 0 } as Record<string, number>)[this.district] / 12);
    const beat = 0.42, notes = this.colorful > 0.5 ? 1 : 0.55;
    if (Math.random() < notes) {
      const deg = sc[Math.floor(Math.random() * sc.length)], oct = Math.random() < 0.3 ? 2 : 1;
      this.tone(root * Math.pow(2, deg / 12) * oct, now + 0.02, 1.6, 0.11, this.district === 'rot' || this.district === 'lila' ? 'triangle' : 'sine', this.musicG);
    }
    if (this.step % 8 === 0) { this.tone(root / 2, now + 0.02, 3.2, 0.08, 'sine', this.musicG); this.tone(root / 2 * Math.pow(2, sc[2 % sc.length] / 12), now + 0.02, 3.2, 0.05, 'sine', this.musicG); }
    this.step++; this.next = now + beat * (Math.random() < 0.2 ? 2 : 1);
  }
}

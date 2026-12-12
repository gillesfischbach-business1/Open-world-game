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

  /** wiederhergestellte Farben: jede bringt ein eigenes Instrument in die Musik */
  layers: string[] = [];
  private noise: AudioBuffer | null = null;
  private drum(t: number, vol: number, low: number) {
    if (!this.ctx || !this.on) return;
    if (!this.noise) { const n = this.ctx.sampleRate * 0.3, b = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); this.noise = b; }
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = low ? 180 : 1400; f.Q.value = low ? 1.2 : 2.5; g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.musicG); src.start(t); src.stop(t + 0.3);
    if (low) this.tone(90, t, 0.25, vol * 0.9, 'sine', this.musicG);
  }
  private flute(f: number, t: number, dur: number, vol: number) {
    if (!this.ctx || !this.on) return;
    const o = this.ctx.createOscillator(), lfo = this.ctx.createOscillator(), lg = this.ctx.createGain(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; lfo.frequency.value = 5.2; lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.musicG); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }

  /** generative Musik im festen Takt: Grundmelodie aus der Tonleiter des Viertels + je Farbe eine Schicht */
  tick() {
    if (!this.ctx || !this.on) return;
    const now = this.ctx.currentTime; if (now < this.next) return;
    const sc = SCALES[this.district] ?? SCALES.weiss, root = 220 * Math.pow(2, ({ rot: 2, orange: 7, gelb: 4, gruen: 5, blau: 0, lila: 3, weiss: 0 } as Record<string, number>)[this.district] / 12);
    const beat = 0.42, t = now + 0.02, st = this.step % 16, L = this.layers, note = (deg: number, oct = 1) => root * Math.pow(2, sc[((deg % sc.length) + sc.length) % sc.length] / 12) * oct;
    // Grundmelodie (immer): ruhig, mit Pausen; graue Viertel spielen sparsamer
    if (st % 2 === 0 && Math.random() < (this.colorful > 0.5 ? 0.85 : 0.5)) this.tone(note(Math.floor(Math.random() * sc.length), Math.random() < 0.3 ? 2 : 1), t, 1.6, 0.1, this.district === 'rot' || this.district === 'lila' ? 'triangle' : 'sine', this.musicG);
    if (st % 8 === 0) { this.tone(root / 2, t, 3.2, 0.08, 'sine', this.musicG); this.tone(note(2) / 2, t, 3.2, 0.05, 'sine', this.musicG); }
    // Rot: Rahmentrommel (Darbuka-Muster)
    if (L.includes('rot')) { if (st % 8 === 0 || st % 8 === 3 || st % 8 === 6) this.drum(t, 0.22, 1); else if (st % 2 === 1 && Math.random() < 0.5) this.drum(t, 0.07, 0); }
    // Orange: warme Flächenakkorde
    if (L.includes('orange') && st === 0) for (const d of [0, 2, 4]) { this.tone(note(d) * 0.998, t, 6.5, 0.035, 'sine', this.musicG); this.tone(note(d) * 1.003, t, 6.5, 0.03, 'triangle', this.musicG); }
    // Gelb: gezupftes Arpeggio
    if (L.includes('gelb') && st % 2 === 1) this.tone(note([0, 2, 4, 2][(st >> 1) % 4], 2), t, 0.45, 0.05, 'triangle', this.musicG);
    // Grün: Flötenmelodie
    if (L.includes('gruen') && (st === 4 || st === 6 || st === 12) && Math.random() < 0.8) this.flute(note(Math.floor(Math.random() * 5) + 2, 2), t, beat * 2.2, 0.06);
    // Blau: tiefer Bass
    if (L.includes('blau') && (st === 0 || st === 8 || st === 11)) this.tone(root / 4 * (st === 11 ? Math.pow(2, sc[4 % sc.length] / 12) : 1), t, 1.2, 0.12, 'sine', this.musicG);
    // Lila: schimmernde Glocke
    if (L.includes('lila') && st % 4 === 2 && Math.random() < 0.45) { const f = note(Math.floor(Math.random() * sc.length), 4); this.tone(f, t, 2.4, 0.025, 'sine', this.musicG); this.tone(f * 2.76, t, 1.2, 0.008, 'sine', this.musicG); }
    this.step++; this.next = now + beat;
  }

  // ---------------- Motor ----------------
  private eng: { o: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  /** Motorton: steigt mit dem Tempo; speed = null schaltet ab */
  engine(speed: number | null) {
    if (!this.ctx) return;
    if (speed === null || !this.on) { if (this.eng) { this.eng.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); } return; }
    if (!this.eng) {
      const o = this.ctx.createOscillator(), o2 = this.ctx.createOscillator(), g = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
      o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0;
      o.connect(f); o2.connect(f); f.connect(g); g.connect(this.master); o.start(); o2.start(); this.eng = { o, o2, g, f };
    }
    const v = Math.abs(speed), t = this.ctx.currentTime, gear = v < 9 ? v / 9 : v < 17 ? (v - 9) / 8 : (v - 17) / 9;
    const hz = 38 + gear * 55 + v * 1.2;
    this.eng.o.frequency.setTargetAtTime(hz, t, 0.08); this.eng.o2.frequency.setTargetAtTime(hz * 0.5, t, 0.08);
    this.eng.f.frequency.setTargetAtTime(300 + v * 30, t, 0.1); this.eng.g.gain.setTargetAtTime(0.035 + Math.min(0.05, v / 500), t, 0.1);
  }
}

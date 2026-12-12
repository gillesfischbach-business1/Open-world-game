/**
 * Mischpult (Web Audio), unabhängig vom Kontext: läuft auf dem echten AudioContext und für Selbsttests auf einem
 * OfflineAudioContext. Busse → Ducking → Summe → Begrenzer → Ausgang. Stimmen-Begrenzung mit Prioritäten,
 * Zufalls-Variation, 3D-Raumklang (PannerNode, Entfernung + Richtung).
 */
import { SOUNDS, type Bus, type SoundName, type SoundDef } from './names';
import { MANIFEST } from './manifest.gen';

export interface Vec { x: number; y: number; z: number }
export interface PlayOpts {
  /** Ort im Spiel (Meter); ohne = direkt im Ohr (2D) */ pos?: Vec;
  /** Lautstärke-Faktor (zusätzlich zu names.ts) */ vol?: number;
  /** Tonhöhen-Faktor (1 = normal), zusätzlich zur Zufalls-Variation */ rate?: number;
  /** feste Variante (sonst zufällig, nie zweimal dieselbe hintereinander) */ variant?: number;
  /** Verzögerung in s (z. B. Schall-Laufzeit beim Donner) */ delay?: number;
  /** Abstand, ab dem es leiser wird (überschreibt names.ts) */ ref?: number;
}
export const BUSES: Bus[] = ['effekte', 'umgebung', 'fahrzeuge', 'stimmen', 'musik', 'ui'];
/** Mischung laut Vision: Stimmen > Effekte > Musik > Atmosphäre */
const BUS_VOL: Record<Bus, number> = { effekte: 0.9, umgebung: 0.55, fahrzeuge: 0.75, stimmen: 1, musik: 0.6, ui: 0.7 };
/** Busse, die bei großen Ereignissen (Explosion, Donner) kurz leiser werden */
const DUCKED: Bus[] = ['umgebung', 'fahrzeuge', 'musik'];

const def = (n: SoundName): SoundDef => SOUNDS[n] as SoundDef;
const semis = (s: number) => Math.pow(2, s / 12);
/** Lautstärke nach Entfernung wie PannerNode „inverse“ (rolloff 1) – zum Schätzen und Aussortieren */
export const distGain = (d: number, ref: number) => (d <= ref ? 1 : ref / d);

interface Voice { name: SoundName; prio: number; est: number; t0: number; src: AudioBufferSourceNode; g: GainNode; done: boolean }

export class Mixer {
  readonly master: GainNode; readonly bus = {} as Record<Bus, GainNode>; private duckG = {} as Record<Bus, GainNode>;
  private voices: Voice[] = []; readonly loops = new Set<Loop>();
  /** höchstens so viele gleichzeitige Klänge (Einzelklänge + laufende Schleifen) – Budget: Handy 12, PC 32 */
  maxVoices = 32;
  listenerPos: Vec = { x: 0, y: 0, z: 0 };
  private lastVar = new Map<string, number>();
  private reverb: { send: GainNode; conv: ConvolverNode | null; wet: number } | null = null;
  constructor(readonly ctx: BaseAudioContext, readonly buffers: Map<string, AudioBuffer>, readonly panning: PanningModelType = 'equalpower') {
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    // sanfter Begrenzer: nichts übersteuert, auch wenn viel gleichzeitig passiert
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25;
    this.master.connect(lim).connect(ctx.destination);
    for (const b of BUSES) { const g = ctx.createGain(), d = ctx.createGain(); g.gain.value = BUS_VOL[b]; g.connect(d).connect(this.master); this.bus[b] = g; this.duckG[b] = d; }
  }
  get now() { return this.ctx.currentTime; }
  /** Anzahl laufender Klänge (Einzelklänge + Schleifen mit Quelle) */
  count() { this.reap(); let n = this.voices.length; for (const l of this.loops) if (l.active) n++; return n; }
  private reap() { if (this.voices.some(v => v.done)) this.voices = this.voices.filter(v => !v.done); }

  /** Einzelklang abspielen. null = nicht geladen, zu weit weg oder Stimmen-Budget voll (und wichtiger als dieser) */
  play(name: SoundName, o: PlayOpts = {}): { stop(): void } | null {
    const d = def(name), m = MANIFEST[name], buf = this.buffers.get(name); if (!d || !m || !buf) return null;
    const ref = o.ref ?? d.ref ?? 1, dist = o.pos ? this.dist(o.pos) : 0;
    if (o.pos && d.max && dist > d.max) return null;
    const vol = d.vol * (o.vol ?? 1) * Math.pow(10, ((Math.random() * 2 - 1) * (d.vary ?? 0)) / 20);
    const est = vol * (o.pos ? distGain(dist, ref) : 1); if (est < 0.004) return null;
    // Budget: schwächsten/unwichtigsten Klang verdrängen oder selbst verzichten
    this.reap();
    if (this.count() >= this.maxVoices) {
      const score = (v: { prio: number; est: number }) => v.prio + Math.min(1, v.est) * 3;
      let worst: Voice | null = null; for (const v of this.voices) if (!worst || score(v) < score(worst)) worst = v;
      if (!worst || score(worst) >= score({ prio: d.prio, est })) return null;
      this.kill(worst);
    }
    // Variante: zufällig, aber nie dieselbe zweimal hintereinander
    let vi = o.variant ?? Math.floor(Math.random() * m.v.length);
    if (o.variant === undefined && m.v.length > 1 && vi === this.lastVar.get(name)) vi = (vi + 1) % m.v.length;
    vi = Math.min(m.v.length - 1, Math.max(0, vi)); this.lastVar.set(name, vi);
    const [off, dur] = m.v[vi];
    const c = this.ctx, src = c.createBufferSource(), g = c.createGain(); src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * semis((Math.random() * 2 - 1) * (d.pitch ?? 0));
    g.gain.value = vol; src.connect(g);
    if (o.pos) g.connect(this.panner(o.pos, ref)).connect(this.bus[d.bus]); else g.connect(this.bus[d.bus]);
    const t = this.now + Math.max(0, o.delay ?? 0);
    src.start(t, off, dur); src.stop(t + dur / src.playbackRate.value + 0.05);
    const v: Voice = { name, prio: d.prio, est, t0: t, src, g, done: false };
    src.onended = () => { v.done = true; try { g.disconnect(); } catch { /* schon getrennt */ } };
    this.voices.push(v);
    return { stop: () => this.kill(v) };
  }
  private kill(v: Voice) {
    if (v.done) return; v.done = true; const t = this.now;
    try { v.g.gain.setTargetAtTime(0, t, 0.015); v.src.stop(t + 0.08); } catch { /* bereits beendet */ }
  }
  /** Schleife anlegen (läuft erst, wenn Lautstärke > 0 und Puffer geladen) */
  loop(name: SoundName, o: { pos?: Vec; filter?: boolean; ref?: number } = {}) { const l = new Loop(this, name, o); this.loops.add(l); return l; }

  panner(p: Vec, ref: number) {
    const pn = this.ctx.createPanner(); pn.panningModel = this.panning; pn.distanceModel = 'inverse';
    pn.refDistance = ref; pn.maxDistance = 10000; pn.rolloffFactor = 1;
    setPos(pn, p, this.now); return pn;
  }
  dist(p: Vec) { const l = this.listenerPos; return Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z); }
  /** Zuhörer = Kamera: Ort und Blickrichtung (Weltkoordinaten: x Osten, y oben, z Süden – rechtshändig wie Web Audio) */
  setListener(p: Vec, fwd: Vec) {
    this.listenerPos = { x: p.x, y: p.y, z: p.z };
    const L = this.ctx.listener, t = this.now;
    if (L.positionX) {
      L.positionX.setTargetAtTime(p.x, t, 0.02); L.positionY.setTargetAtTime(p.y, t, 0.02); L.positionZ.setTargetAtTime(p.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
  }
  /** große Ereignisse: Atmosphäre, Fahrzeuge, Musik kurz leiser (depth 0..1, Dauer s) */
  duck(depth = 0.5, sec = 1.5) {
    const t = this.now;
    for (const b of DUCKED) { const g = this.duckG[b].gain; g.cancelScheduledValues(t); g.setTargetAtTime(1 - depth, t, 0.03); g.setTargetAtTime(1, t + sec, sec * 0.4); }
  }
  setBusVolume(b: Bus, v: number) { this.bus[b].gain.setTargetAtTime(v * BUS_VOL[b], this.now, 0.05); }
  /** Hall (Innenräume, Parkhaus): 0 = aus (kein Rechenaufwand), 1 = viel */
  setReverb(wet: number) {
    wet = Math.max(0, Math.min(1, wet));
    if (!this.reverb) {
      if (wet <= 0) return;
      const send = this.ctx.createGain(); send.gain.value = 0;
      for (const b of ['effekte', 'stimmen', 'fahrzeuge'] as Bus[]) this.bus[b].connect(send);
      this.reverb = { send, conv: null, wet: 0 };
    }
    const r = this.reverb;
    if (wet > 0 && !r.conv) { r.conv = this.ctx.createConvolver(); r.conv.buffer = impulse(this.ctx, 1.6); r.send.connect(r.conv).connect(this.master); }
    r.send.gain.setTargetAtTime(wet * 0.45, this.now, 0.3); r.wet = wet;
    if (wet <= 0 && r.conv) { const conv = r.conv; r.conv = null; setTimeout(() => { if (!this.reverb?.conv) { try { r.send.disconnect(conv); conv.disconnect(); } catch { /* */ } } }, 2500); }
  }
  /** einmal pro Bild: Schleifen nachführen, Budget für Schleifen durchsetzen */
  tick() {
    this.reap();
    // Schleifen nach Wichtigkeit × hörbarer Lautstärke ordnen; was nicht ins Budget passt, schweigt (2 Plätze für Einzelklänge frei)
    const want = [...this.loops].filter(l => l.wants()).sort((a, b) => b.score() - a.score());
    const room = Math.max(1, this.maxVoices - Math.min(this.voices.length, 2) - 2);
    want.forEach((l, i) => { l.suppressed = i >= room; });
    for (const l of this.loops) l.update();
  }
}

/** Schleife (Motor, Atmosphäre, Sirene, Knistern): Lautstärke, Tonhöhe, Ort und Filter laufend änderbar */
export class Loop {
  vol = 0; rate = 1; pos?: Vec; cutoff = 20000; suppressed = false; dead = false;
  private src: AudioBufferSourceNode | null = null; private g: GainNode | null = null; private f: BiquadFilterNode | null = null; private p: PannerNode | null = null;
  private quiet = 0; private ref: number;
  constructor(private m: Mixer, readonly name: SoundName, private o: { pos?: Vec; filter?: boolean; ref?: number }) { this.pos = o.pos; this.ref = o.ref ?? def(name).ref ?? 1; }
  get active() { return !!this.src; }
  /** Lautstärke (0..1, mal names.ts), Tonhöhe, Ramp-Zeit */
  set(vol: number, rate?: number, ramp = 0.06) {
    this.vol = Math.max(0, vol); if (rate !== undefined) this.rate = Math.max(0.25, Math.min(4, rate));
    if (this.src && this.g) { const t = this.m.now; this.g.gain.setTargetAtTime(this.suppressed ? 0 : this.vol * def(this.name).vol, t, ramp); this.src.playbackRate.setTargetAtTime(this.rate, t, ramp); }
  }
  setPos(p: Vec) { this.pos = p; if (this.p) setPos(this.p, p, this.m.now); }
  setCutoff(hz: number) { this.cutoff = hz; if (this.f) this.f.frequency.setTargetAtTime(hz, this.m.now, 0.05); }
  wants() { return !this.dead && this.vol > 0.002 && this.m.buffers.has(this.name) && (!this.pos || this.m.dist(this.pos) < (def(this.name).max ?? 1e9)); }
  score() { return def(this.name).prio + Math.min(1, this.vol * def(this.name).vol * (this.pos ? distGain(this.m.dist(this.pos), this.ref) : 1)) * 3; }
  update() {
    const on = this.wants() && !this.suppressed;
    if (on && !this.src) this.start();
    if (this.src && this.g) {
      this.g.gain.setTargetAtTime(on ? this.vol * def(this.name).vol : 0, this.m.now, 0.06);
      this.quiet = on ? 0 : this.quiet + 1;
      if (this.quiet > 30) this.halt(); // ~0,5 s still: Quelle freigeben (spart Rechenzeit und Stimmen)
    }
  }
  private start() {
    const c = this.m.ctx, mf = MANIFEST[this.name], buf = this.m.buffers.get(this.name)!;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const [a, b] = mf.loop ?? [0, buf.duration]; src.loopStart = a; src.loopEnd = b; src.playbackRate.value = this.rate;
    const g = c.createGain(); g.gain.value = 0; let node: AudioNode = src;
    if (this.o.filter) { this.f = c.createBiquadFilter(); this.f.type = 'lowpass'; this.f.frequency.value = this.cutoff; this.f.Q.value = 0.5; node = node.connect(this.f); }
    node = node.connect(g);
    if (this.pos) { this.p = this.m.panner(this.pos, this.ref); node = node.connect(this.p); }
    node.connect(this.m.bus[def(this.name).bus]);
    src.start(this.m.now, a + Math.random() * (b - a)); // zufälliger Einstieg: gleiche Schleifen laufen nie im Gleichtakt
    this.src = src; this.g = g;
  }
  private halt() {
    try { this.src?.stop(); this.src?.disconnect(); this.g?.disconnect(); this.f?.disconnect(); this.p?.disconnect(); } catch { /* */ }
    this.src = this.g = null; this.f = null; this.p = null; this.quiet = 0;
  }
  /** endgültig beenden (sanft ausblenden) */
  stop() {
    this.dead = true; this.m.loops.delete(this);
    if (this.g && this.src) { const s = this.src, g = this.g; g.gain.setTargetAtTime(0, this.m.now, 0.08); setTimeout(() => { try { s.stop(); s.disconnect(); g.disconnect(); } catch { /* */ } }, 400); this.src = null; this.g = null; }
  }
}

function setPos(pn: PannerNode, p: Vec, t: number) {
  if (pn.positionX) { pn.positionX.setTargetAtTime(p.x, t, 0.02); pn.positionY.setTargetAtTime(p.y, t, 0.02); pn.positionZ.setTargetAtTime(p.z, t, 0.02); }
  else pn.setPosition(p.x, p.y, p.z);
}
/** künstliche Raumantwort (abklingendes Rauschen) für den Hall – keine Datei nötig */
function impulse(c: BaseAudioContext, sec: number) {
  const n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2) * (i < c.sampleRate * 0.012 ? i / (c.sampleRate * 0.012) : 1); }
  return b;
}

/**
 * Ton-System des Spiels: AudioContext, Freischaltung auf Handys, Laden der Klänge, Mischpult.
 *
 * Freischaltung: Browser erlauben Ton erst nach einer echten Nutzer-Aktivierung. Auf Android (Chrome, Samsung Internet)
 * zählen dafür touchend / pointerup / click / keydown – NICHT touchstart oder pointerdown bei Fingern. Darum lauschen wir
 * auf alle diese Ereignisse (in der Capture-Phase, damit preventDefault der Spielknöpfe nicht stört) und rufen bei JEDER
 * Aktivierung resume() auf, bis der Kontext wirklich „running“ ist – auch nach Tab-Wechsel, Anruf oder Sperrbildschirm.
 */
import { Mixer, type PlayOpts, type Vec, type Loop } from './mixer';
import { SOUNDS, SOUND_NAMES, type Bus, type SoundName } from './names';
import { MANIFEST } from './manifest.gen';

type Ctor = typeof AudioContext;
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown', 'mouseup', 'pointerdown', 'touchstart'] as const;

export class AudioSystem {
  ctx: AudioContext | null = null; mix: Mixer | null = null;
  readonly buffers = new Map<string, AudioBuffer>();
  private bytes = new Map<string, Promise<ArrayBuffer | null>>(); private decoding = new Map<string, Promise<void>>();
  private pendingLoops: Array<{ l: LoopProxy }> = [];
  mobile = false; private primed = false; private hidden = false;
  /** Zähler für Tests/Diagnose */ unlockTries = 0; resumes = 0; readonly played: string[] = [];
  private listener: { p: Vec; f: Vec } | null = null;

  /** Einmal beim Start: Freischaltung anmelden, wichtige Klänge schon herunterladen (dekodiert wird nach der Freischaltung) */
  init(opts: { mobile: boolean }) {
    this.mobile = opts.mobile;
    for (const e of GESTURES) addEventListener(e, this.unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      this.hidden = document.hidden;
      if (!this.ctx) return;
      if (this.hidden) this.ctx.suspend().catch(() => {}); // Hintergrund: Ton aus, spart Akku
      else this.tryResume();
    });
    addEventListener('pageshow', () => this.tryResume()); addEventListener('focus', () => this.tryResume());
    for (const n of SOUND_NAMES) if (SOUNDS[n].load === 0) this.fetchBytes(n);
    setTimeout(() => { for (const n of SOUND_NAMES) if (SOUNDS[n].load === 1 && !(this.mobile && /stadt_dicht|bruellen_gross/.test(n))) this.fetchBytes(n); }, 4000);
  }
  get state(): AudioContextState | 'none' { return this.ctx?.state ?? 'none'; }
  get running() { return this.ctx?.state === 'running'; }

  /** bei jeder Nutzer-Aktivierung: Kontext anlegen bzw. fortsetzen, bis er läuft */
  private unlock = () => {
    if (this.hidden) return;
    if (this.ctx?.state === 'running' && this.primed) return;
    this.unlockTries++;
    if (!this.ctx) this.create();
    const c = this.ctx; if (!c) return;
    if (c.state !== 'running') this.tryResume();
    if (!this.primed) { // iOS/Safari: in der Geste einen stillen Puffer abspielen, sonst bleibt es stumm
      try { const s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start(0); this.primed = true; } catch { /* */ }
    }
  };
  private tryResume() {
    const c = this.ctx; if (!c || this.hidden || c.state === 'running' || c.state === 'closed') return;
    c.resume().then(() => { this.resumes++; }).catch(() => { /* nächste Geste versucht es wieder */ });
  }
  private create() {
    const W = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    const C = W.AudioContext ?? W.webkitAudioContext; if (!C) return;
    try { this.ctx = new C({ latencyHint: 'interactive', ...(this.mobile ? { sampleRate: 32000 } : {}) }); }
    catch { try { this.ctx = new C(); } catch { return; } }
    this.mix = new Mixer(this.ctx, this.buffers, this.mobile ? 'equalpower' : 'HRTF');
    this.mix.maxVoices = this.mobile ? 12 : 32;
    if (this.listener) this.mix.setListener(this.listener.p, this.listener.f);
    // „interrupted“ (iOS: Anruf, Siri) oder unerwartet angehalten → bei nächster Gelegenheit fortsetzen
    this.ctx.onstatechange = () => { if (this.ctx && this.ctx.state !== 'running' && !this.hidden) this.tryResume(); };
    for (const p of this.pendingLoops) p.l.bind(this.mix);
    this.pendingLoops = [];
    // Laden: wichtige zuerst, Rest danach
    for (const n of SOUND_NAMES) if (SOUNDS[n].load === 0) this.ensure(n);
    setTimeout(() => { for (const n of SOUND_NAMES) if (SOUNDS[n].load === 1 && !(this.mobile && /stadt_dicht|bruellen_gross/.test(n))) this.ensure(n); }, 1500);
  }

  private url(f: string) {
    const map = (window as unknown as { __BLOB_MAP?: Record<string, string> }).__BLOB_MAP, p = 'audio/' + f;
    return map?.[p] ?? './' + p;
  }
  private fetchBytes(n: SoundName) {
    let b = this.bytes.get(n);
    if (!b) { b = fetch(this.url(MANIFEST[n].f)).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null); this.bytes.set(n, b); }
    return b;
  }
  /** Klang laden und dekodieren (einmalig); bei load: 2 passiert das beim ersten Abspielen */
  ensure(n: SoundName): Promise<void> {
    if (this.buffers.has(n)) return Promise.resolve();
    let d = this.decoding.get(n);
    if (!d && this.ctx) {
      const c = this.ctx;
      d = this.fetchBytes(n).then(async ab => {
        if (!ab) return;
        const buf = await new Promise<AudioBuffer>((res, rej) => { const p = c.decodeAudioData(ab.slice(0), res, rej); if (p && typeof p.catch === 'function') p.catch(rej); });
        this.buffers.set(n, buf);
      }).catch(e => { console.warn('Klang', n, e); });
      this.decoding.set(n, d);
    }
    return d ?? Promise.resolve();
  }

  // ------------------------------------------------ Schnittstelle für alle Teams ------------------------------------------------
  /** Einzelklang: audio.play('donner_nah', pos) bzw. audio.play('klick') */
  play(name: SoundName, pos?: Vec | null, o: Omit<PlayOpts, 'pos'> = {}) {
    if (!this.mix || !this.running) return null;
    if (!this.buffers.has(name)) { this.ensure(name); return null; }
    const v = this.mix.play(name, { ...o, pos: pos ?? undefined });
    if (v) { this.played.push(name); if (this.played.length > 40) this.played.shift(); }
    return v;
  }
  /** Schleife anlegen; gibt sofort einen Griff zurück (läuft, sobald Ton frei und Klang geladen) */
  loop(name: SoundName, o: { pos?: Vec; filter?: boolean; ref?: number } = {}): LoopProxy {
    const l = new LoopProxy(name, o, n => this.ensure(n));
    if (this.mix) l.bind(this.mix); else this.pendingLoops.push({ l });
    return l;
  }
  /** Zuhörer (Kamera) setzen – einmal pro Bild */
  setListener(p: Vec, fwd: Vec) { this.listener = { p, f: fwd }; this.mix?.setListener(p, fwd); }
  duck(depth = 0.5, sec = 1.5) { this.mix?.duck(depth, sec); }
  setBusVolume(b: Bus, v: number) { this.mix?.setBusVolume(b, v); }
  setReverb(wet: number) { this.mix?.setReverb(wet); }
  /** einmal pro Bild */
  tick() { if (this.mix && this.running) this.mix.tick(); }
  /** Zustand für Tests und ?debug */
  stats() { return { state: this.state, voices: this.mix?.count() ?? 0, max: this.mix?.maxVoices ?? 0, loaded: this.buffers.size, total: SOUND_NAMES.length, unlockTries: this.unlockTries, resumes: this.resumes, played: this.played.slice(-12) }; }
  get listenerPos() { return this.mix?.listenerPos ?? this.listener?.p ?? { x: 0, y: 0, z: 0 }; }
}

/** Griff auf eine Schleife, der schon vor der Freischaltung benutzt werden kann */
export class LoopProxy {
  private l: Loop | null = null; private vol = 0; private rate = 1; private pos?: Vec; private cutoff?: number; private requested = false;
  constructor(readonly name: SoundName, private o: { pos?: Vec; filter?: boolean; ref?: number }, private load: (n: SoundName) => void) { this.pos = o.pos; }
  bind(m: Mixer) { this.l = m.loop(this.name, { ...this.o, pos: this.pos }); this.l.set(this.vol, this.rate); if (this.cutoff) this.l.setCutoff(this.cutoff); }
  set(vol: number, rate?: number, ramp?: number) {
    this.vol = vol; if (rate !== undefined) this.rate = rate;
    if (vol > 0 && !this.requested && this.l) { this.requested = true; this.load(this.name); }
    this.l?.set(vol, rate, ramp);
  }
  setPos(p: Vec) { this.pos = p; this.l?.setPos(p); }
  setCutoff(hz: number) { this.cutoff = hz; this.l?.setCutoff(hz); }
  get active() { return this.l?.active ?? false; }
  get volume() { return this.vol; }
  stop() { this.l?.stop(); this.l = null; }
}

/** das eine Ton-System des Spiels (legt erst bei der ersten Nutzer-Aktivierung einen AudioContext an) */
export const audio = new AudioSystem();

/**
 * ALT – nur noch Weiterleitung auf das neue Ton-System (src/fx/audio), damit ältere Aufrufe weiter funktionieren.
 * Neuer Code: `import { audio } from './audio'` und Namen aus src/fx/audio/names.ts.
 */
import { audio } from './audio/system';

/** @deprecated Ersatz: audio.play(…) / GameAudio */
export class Sound {
  get ctx() { return audio.ctx; }
  zap() { audio.play('blitz_zap'); }
  thump(strength = 1) { audio.play(strength > 1.5 ? 'aufprall_schwer' : 'aufprall_leicht', null, { vol: Math.min(1, 0.4 + strength * 0.3) }); }
  chime() { audio.play('erfolg'); }
  /** Motor und Sirene laufen jetzt über GameAudio.frame (Fahrzeuge in 3D) */
  motor(_speed: number | null) { /* von VehicleAudio übernommen */ }
  sirene(_level: number) { /* von VehicleAudio übernommen */ }
}

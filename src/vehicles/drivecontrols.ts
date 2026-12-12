/**
 * Zusatz-Eingaben beim Fahren, ohne core/input.ts zu ändern:
 *  – Handbremse: Leertaste (PC) bzw. großer Knopf „SPRANG“ (Handy, wird beim Fahren zu „HANDBREMS“) gedrückt halten
 *  – Fahrhilfe: auf Touch-Geräten an (Lenkung weicher, Gierraten-Regelung stärker)
 */
export class DriveControls {
  handbrake = false; readonly assist: number; private keys = false; private touch = false; private label = '';
  constructor() {
    this.assist = ('ontouchstart' in window || navigator.maxTouchPoints > 0) ? 1 : 0.25;
    addEventListener('keydown', e => { if (e.code === 'Space') this.keys = true; this.sync(); });
    addEventListener('keyup', e => { if (e.code === 'Space') this.keys = false; this.sync(); });
    addEventListener('blur', () => { this.keys = false; this.touch = false; this.sync(); });
    // Touch-Knopf: erst nach dem Aufbau der Oberfläche vorhanden → per Ereignis-Delegation am Dokument
    addEventListener('touchstart', e => { if (this.isMain(e.target)) { this.touch = true; this.sync(); } }, { passive: true });
    const up = (e: TouchEvent) => { if (this.isMain(e.target) || !e.touches.length) { this.touch = false; this.sync(); } };
    addEventListener('touchend', up, { passive: true }); addEventListener('touchcancel', up, { passive: true });
  }
  private isMain(t: EventTarget | null) { return t instanceof HTMLElement && !!t.closest('.btns button.main'); }
  private sync() { this.handbrake = this.keys || this.touch; }
  /** Knopf-Beschriftung beim Ein-/Aussteigen umschalten */
  setDriving(on: boolean) {
    const b = document.querySelector('.btns button.main') as HTMLButtonElement | null; if (!b) return;
    if (on) { if (!this.label) this.label = b.textContent || ''; b.textContent = 'HANDBREMS'; } else if (this.label) { b.textContent = this.label; this.label = ''; }
  }
}

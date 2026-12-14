import type { Scene } from '@babylonjs/core';
import type { Line } from './dialogue';

/**
 * Autoradio „Radio Belval 100,komma Blëtz“ (erfundener Sender): im Auto laufen Moderation, Verkehrsmeldungen mit
 * echten Straßen rund um Belval, Wetter, Musiktitel und Werbung als Untertitel (Lëtzebuergesch + Deutsch).
 * Kein Ton – Team AUDIO kann später Stimmen zu den Schlüsseln (id) ergänzen.
 */
export interface RadioState { inCar: boolean; hour: number; heat: number; place: string | null; }
type Item = { id: string; l: Line } | ((s: RadioState) => { id: string; l: Line } | null);

const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const STAU: Line[] = [
  ['Stau op der A4 tëscht Esch an der Stad – wéi all Moien. An all Owend. An dertëscht.', 'Stau auf der A4 zwischen Esch und der Hauptstadt – wie jeden Morgen. Und jeden Abend. Und dazwischen.'],
  ['Um Rond-Point Raemerich geet et nëmmen am Schrëtt virun.', 'Am Kreisverkehr Raemerich geht es nur im Schritttempo voran.'],
  ['De Tunnel Micheville ass fräi – genéisst et, dat hält net laang.', 'Der Tunnel Micheville ist frei – genießt es, das hält nicht lange.'],
  ['Op der Porte de France stinn d\'Grenzgänger aus Frankräich Parechoc u Parechoc.', 'Auf der Porte de France stehen die Grenzgänger aus Frankreich Stoßstange an Stoßstange.'],
  ['Um Boulevard Charles de Gaulle ass eng Spuer gespaart. Firwat? Keen weess et.', 'Auf dem Boulevard Charles de Gaulle ist eine Spur gesperrt. Warum? Keiner weiß es.'],
  ['Op der Rue de Belval fiert e Bus ganz lues – hien huet et net presséiert, hie kascht jo näischt.', 'Auf der Rue de Belval fährt ein Bus ganz langsam – er hat es nicht eilig, er kostet ja nichts.'],
];
const ITEMS: Item[] = [
  { id: 'r_ident', l: ['Radio Belval, 100,komma Blëtz – de Sender mat Spannung!', 'Radio Belval, 100,komma Blitz – der Sender mit Spannung!'] },
  s => ({ id: 'r_zeit', l: [`Et ass ${hh(s.hour)}. ${s.hour < 11 ? 'Gudde Moien' : s.hour < 18 ? 'Gudde Mëtteg' : 'Gudden Owend'}, Minett!`, `Es ist ${hh(s.hour)}. ${s.hour < 11 ? 'Guten Morgen' : s.hour < 18 ? 'Guten Tag' : 'Guten Abend'}, Minett!`] }),
  s => { const k = Math.floor(s.hour * 7) % STAU.length; return { id: 'r_stau' + k, l: [`Verkéiersinfo: ${STAU[k][0]}`, `Verkehrsinfo: ${STAU[k][1]}`] }; },
  s => s.heat > 0 ? { id: 'r_police', l: ['Opgepasst: d\'Police sicht e klenge Léiw an engem Auto, deen him net gehéiert. Wann Dir him begéint: wénkt frëndlech!', 'Achtung: Die Polizei sucht einen kleinen Löwen in einem Auto, das ihm nicht gehört. Wenn Sie ihm begegnen: freundlich winken!'] } : null,
  { id: 'r_wieder', l: ['D\'Wieder: muer Reen, iwwermuer Reen, an um Weekend … och Reen. Prabbeli net vergiessen!', 'Das Wetter: morgen Regen, übermorgen Regen, und am Wochenende … auch Regen. Regenschirm nicht vergessen!'] },
  { id: 'r_song1', l: ['Elo um Plang: „De Léiw vum Minett“ vun de Rout Äerd Rockers.', 'Jetzt im Programm: „Der Löwe vom Minett“ von den Rote-Erde-Rockern.'] },
  { id: 'r_song2', l: ['Ee vun eisen Nolauschterer wënscht sech: „Kachkéis um Mound“. Gutt Wiel!', 'Ein Hörer wünscht sich: „Kochkäse auf dem Mond“. Gute Wahl!'] },
  { id: 'r_werbung1', l: ['Gromperekichelcher vun der Plaza – sou knaschteg, Dir héiert se bis an d\'Rockhal!', 'Kartoffelpuffer von der Plaza – so knusprig, man hört sie bis in die Rockhal!'] },
  { id: 'r_werbung2', l: ['Wunneng ze verlounen: 12 m², Vue op de Kran, nëmmen 2.600 Euro de Mount. Eng Affär!', 'Wohnung zu vermieten: 12 m², Blick auf den Kran, nur 2.600 Euro im Monat. Schnäppchen!'] },
  { id: 'r_tram', l: ['Nei vum Tram op Belval: d\'Pläng gi weider geplangt. Mir halen Iech um Lafenden.', 'Neues von der Tram nach Belval: Die Pläne werden weiter geplant. Wir halten Sie auf dem Laufenden.'] },
  { id: 'r_sprooch', l: ['Moien, bonjour, olá, hello a gudde Moien un all eis Nolauschterer – och déi, déi nëmmen d\'Musek verstinn.', 'Hallo, bonjour, olá, hello und guten Morgen an alle Hörer – auch die, die nur die Musik verstehen.'] },
  { id: 'r_fouer', l: ['Wien dëst Joer op d\'Fouer geet: Bréng Hunger mat – a vill Mënz fir d\'Autoscooteren.', 'Wer dieses Jahr auf die Schueberfouer geht: Hunger mitbringen – und viel Kleingeld für den Autoscooter.'] },
  s => s.place === 'furnace' ? { id: 'r_ofen', l: ['Dir fuert grad laanscht d\'Héichiewen? Kuckt erop – ronn 80 Meter Industriegeschicht!', 'Sie fahren gerade an den Hochöfen vorbei? Schauen Sie hoch – rund 80 Meter Industriegeschichte!'] } : null,
  s => s.place === 'rockhal' ? { id: 'r_rockhal', l: ['Bei der Rockhal? Haut den Owend gëtt et laut. Ouerestoppe sinn eng gutt Iddi.', 'An der Rockhal? Heute Abend wird es laut. Ohrstöpsel sind eine gute Idee.'] } : null,
  s => s.hour >= 22 || s.hour < 5 ? { id: 'r_nuecht', l: ['Fir all d\'Nuechtfuerer: fuert virsiichteg heem – an net an d\'Rockhal-Mauer.', 'Für alle Nachtfahrer: Fahrt vorsichtig nach Hause – und nicht in die Rockhal-Mauer.'] } : null,
];

export class Radio {
  private el: HTMLElement; private t = 0; private i = 0; private was = false; private hideT = 0;
  /** zuletzt gezeigte Zeile (Test, Team AUDIO) */ last: { id: string; l: Line } | null = null;
  constructor(scene: Scene, root: HTMLElement, private state: () => RadioState) {
    if (!document.getElementById('lux-radio-css')) {
      const st = document.createElement('style'); st.id = 'lux-radio-css';
      st.textContent = `.lux-radio{position:absolute;left:50%;bottom:calc(26% + 46px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);width:min(80vw,430px);background:rgba(14,17,22,.78);border-radius:8px;padding:6px 11px;font-size:13px;line-height:1.3;text-align:center;opacity:0;transition:opacity .5s;pointer-events:none}
.lux-radio.on{opacity:1} .lux-radio .st{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#43e0ff;margin-bottom:2px} .lux-radio i{display:block;font-style:normal;opacity:.65;font-size:.88em}`;
      document.head.append(st);
    }
    this.el = document.createElement('div'); this.el.className = 'lux-radio'; root.append(this.el);
    scene.onBeforeRenderObservable.add(() => this.tick(Math.min(0.1, scene.getEngine().getDeltaTime() / 1000)));
  }
  private next(s: RadioState) {
    for (let k = 0; k < ITEMS.length; k++) {
      const it = ITEMS[this.i++ % ITEMS.length], r = typeof it === 'function' ? it(s) : it;
      if (r) return r;
    }
    return null;
  }
  private show(r: { id: string; l: Line }) {
    const e = (x: string) => x.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    this.el.innerHTML = `<div class="st">♪ Radio Belval · 100,komma Blëtz</div>${e(r.l[0])}<i>${e(r.l[1])}</i>`;
    this.el.classList.add('on'); this.last = r; this.hideT = 6.5;
  }
  private tick(dt: number) {
    const s = this.state();
    if (!s.inCar) { if (this.was) { this.was = false; this.el.classList.remove('on'); } return; }
    if (!this.was) { this.was = true; this.t = 0; this.show(ITEMS[0] as { id: string; l: Line }); this.i = 1; return; } // Einsteigen: Senderkennung
    this.t += dt; if (this.hideT > 0 && (this.hideT -= dt) <= 0) this.el.classList.remove('on');
    if (this.t > 9) { this.t = 0; const r = this.next(s); if (r) this.show(r); }
  }
}

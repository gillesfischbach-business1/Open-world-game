import type { Scene, Vector3 } from '@babylonjs/core';
import type { Line } from './dialogue';

/**
 * Orte in Belval: beim Betreten ein Ortsschild (Luxemburger Art: weiß, schwarzer Rand, französischer Name + Lëtzebuergesch)
 * mit „Dir sidd elo …“ und einer kurzen, echten Info. Die aktuelle Stelle bekommen auch die Gespräche (Filter „l:“).
 * Fakten geprüft (Stand 12/2026): Hochofen B als letzter Hochofen Luxemburgs 1997 stillgelegt (Monat je nach Quelle Juli/August,
 * daher ohne Monat), Höhe A rund 80 m, B etwas höher (lb.wikipedia: 82 / 90 m), A und B seit 2000 im Inventaire supplémentaire
 * (Denkmalschutz, Fonds Belval), C 1996 nach China verkauft; Rockhal eröffnet 23.9.2005, großer Saal 6.500 Stehplätze;
 * Uni Luxemburg gegründet 2003, seit 2015 in Belval; Learning Centre in der Möllerei 2018; Massenoire bis Ende der 1970er
 * Stopfmasse, heute Ausstellung; öffentlicher Verkehr seit 29.2.2020 gratis (1. Klasse Zug ausgenommen, mobiliteit.lu).
 */
export interface Place {
  key: string; x0: number; z0: number; x1: number; z1: number;
  /** Schild: Hauptname (amtlich), Lëtzebuergesch darunter */ sign: [string, string];
  /** „Dir sidd elo …“ (LB, DE) */ here: Line;
  facts: Line[];
}
export const PLACES: Place[] = [
  { key: 'massenoire', x0: 128, z0: -158, x1: 180, z1: -96, sign: ['Massenoire', 'D\'Massenoire'],
    here: ['Dir sidd elo bei der Massenoire', 'Sie sind jetzt an der Massenoire'],
    facts: [['Hei gouf bis Enn vun de 70er-Joren déi „schwaarz Mass“ gemaach – domat gouf d\'Lach vum Héichuewen zougestoppt, wann d\'Eisen erausgelaf war.', 'Hier wurde bis Ende der 70er-Jahre die „schwarze Masse“ hergestellt – damit wurde das Stichloch des Hochofens nach dem Abstich verschlossen.'],
      ['Haut ass an der Massenoire eng Ausstellung iwwer d\'Héichiewen an de Stol.', 'Heute zeigt die Massenoire eine Ausstellung über die Hochöfen und den Stahl.']] },
  { key: 'furnace', x0: 72, z0: -240, x1: 200, z1: -128, sign: ['Hauts Fourneaux', 'Héichiewen'],
    here: ['Dir sidd elo bei den Héichiewen', 'Sie sind jetzt bei den Hochöfen'],
    facts: [['Den Héichuewe B war de leschten am ganze Land: 1997 ass hei fir d\'lescht Eisen erausgelaf.', 'Hochofen B war der letzte im ganzen Land: 1997 floss hier zum letzten Mal Eisen heraus.'],
      ['Den Héichuewen A ass ronn 80 Meter héich – de B nach e bësse méi.', 'Hochofen A ist rund 80 Meter hoch – Hochofen B noch ein Stück höher.'],
      ['Zanter 2000 stinn d\'Héichiewen A a B ënner Denkmalschutz – de C gouf a China verkaaft.', 'Seit 2000 stehen die Hochöfen A und B unter Denkmalschutz – Hochofen C wurde nach China verkauft.']] },
  { key: 'uni', x0: 70, z0: -360, x1: 155, z1: -185, sign: ['Luxembourg Learning Centre', 'Al Möllerei'],
    here: ['Dir sidd elo an der aler Möllerei', 'Sie sind jetzt in der alten Möllerei'],
    facts: [['An der Möllerei gouf fréier d\'Äerz fir den Héichuewe gemëscht. Zanter 2018 ass hei d\'Bibliothéik vun der Uni.', 'In der Möllerei wurde früher das Erz für den Hochofen gemischt. Seit 2018 ist hier die Bibliothek der Uni.']] },
  { key: 'station', x0: -60, z0: -55, x1: 66, z1: 48, sign: ['Gare Belval-Université', 'Gare Belval'],
    here: ['Dir sidd elo op der Gare Belval-Université', 'Sie sind jetzt am Bahnhof Belval-Université'],
    facts: [['Zanter dem 29. Februar 2020 ass den ëffentlechen Transport zu Lëtzebuerg gratis – Bus, Tram an Zuch (2. Klass).', 'Seit dem 29. Februar 2020 ist der öffentliche Verkehr in Luxemburg kostenlos – Bus, Tram und Zug (2. Klasse).'],
      ['Vun hei fiert den Zuch op Esch an an d\'Stad. Jiddereen huet et ëmmer ganz, ganz presséiert.', 'Von hier fährt der Zug nach Esch und in die Hauptstadt. Alle haben es immer ganz, ganz eilig.']] },
  { key: 'rockhal', x0: 30, z0: -92, x1: 188, z1: 30, sign: ['Rockhal', 'Rockhal'],
    here: ['Dir sidd elo bei der Rockhal', 'Sie sind jetzt bei der Rockhal'],
    facts: [['D\'Rockhal huet 2005 opgemaach – an de grousse Sall passe 6.500 Leit.', 'Die Rockhal hat 2005 eröffnet – in den großen Saal passen 6.500 Leute.'],
      ['D\'Stroossen hei ronderëm heeschen Avenue du Rock\'n\'Roll, Boulevard du Jazz an Avenue du Blues. Kee Witz.', 'Die Straßen hier heißen Avenue du Rock\'n\'Roll, Boulevard du Jazz und Avenue du Blues. Kein Witz.']] },
  { key: 'plaza', x0: -132, z0: -190, x1: 75, z1: -26, sign: ['Belval Plaza', 'Belval Plaza'],
    here: ['Dir sidd elo op der Belval Plaza', 'Sie sind jetzt an der Belval Plaza'],
    facts: [['Shopping, Kino a Restauranten – an alles nëmmen e puer Schrëtt vun der Gare.', 'Shopping, Kino und Restaurants – und alles nur ein paar Schritte vom Bahnhof.']] },
  { key: 'uni', x0: 20, z0: -585, x1: 312, z1: -420, sign: ['Cité des Sciences', 'Uni Lëtzebuerg'],
    here: ['Dir sidd elo op der Uni', 'Sie sind jetzt an der Uni'],
    facts: [['D\'Uni Lëtzebuerg gouf 2003 gegrënnt a sëtzt zanter 2015 hei an der Maison du Savoir.', 'Die Uni Luxemburg wurde 2003 gegründet und sitzt seit 2015 hier in der Maison du Savoir.'],
      ['Op der Uni schwätzt een Englesch, Franséisch, Däitsch a Lëtzebuergesch – dacks an engem Saz.', 'An der Uni spricht man Englisch, Französisch, Deutsch und Luxemburgisch – oft in einem Satz.']] },
  { key: 'pr', x0: -180, z0: -35, x1: -15, z1: 80, sign: ['P+R Belval-Université', 'Park & Ride'],
    here: ['Dir sidd elo um Park & Ride', 'Sie sind jetzt am Park & Ride'],
    facts: [['Moies parken hei vill Grenzgänger aus Frankräich – a huelen den Zuch, well d\'A4 erëm voll ass.', 'Morgens parken hier viele Grenzgänger aus Frankreich – und nehmen den Zug, weil die A4 wieder voll ist.']] },
  { key: 'park', x0: -780, z0: -880, x1: -540, z1: -650, sign: ['Parc Belval', 'Park Belval'],
    here: ['Dir sidd elo am Park Belval', 'Sie sind jetzt im Park Belval'],
    facts: [['Vill Natur tëscht Stroossen an Héichiewen: hei jogge Leit, maache Picknick a loosse Drone fléien.', 'Viel Natur zwischen Straßen und Hochöfen: Hier joggen Leute, machen Picknick und lassen Drohnen fliegen.']] },
];

/** Ortserkennung mit Ortsschild-Einblendung (eigenes kleines HTML-Element im HUD) */
export class Places {
  current: Place | null = null; private acc = 0; private seen = new Map<string, number>(); private el: HTMLElement; private hideAt = 0;
  /** Text der letzten Einblendung (Test, Team AUDIO) */ lastText = '';
  onChange?: (p: Place | null) => void;
  constructor(scene: Scene, root: HTMLElement, private pos: () => Vector3) {
    if (!document.getElementById('lux-places-css')) {
      const st = document.createElement('style'); st.id = 'lux-places-css';
      st.textContent = `.lux-ort{position:absolute;left:50%;top:22%;transform:translate(-50%,-8px);width:min(84vw,420px);text-align:center;opacity:0;transition:opacity .6s,transform .6s;pointer-events:none}
.lux-ort.on{opacity:1;transform:translate(-50%,0)}
.lux-ort .schild{display:inline-block;background:#fbfbf7;color:#111;border:3px solid #111;outline:2px solid #fbfbf7;border-radius:5px;padding:4px 16px 5px;box-shadow:0 3px 12px rgba(0,0,0,.45);font:800 22px/1.05 system-ui,sans-serif;letter-spacing:.01em}
.lux-ort .schild small{display:block;font:600 13px system-ui,sans-serif;opacity:.75;margin-top:2px}
.lux-ort .txt{margin-top:7px;background:rgba(14,17,22,.78);border-radius:8px;padding:7px 11px;font-size:14px;line-height:1.3;text-shadow:none}
.lux-ort .txt b{display:block;color:var(--accent,#ffcf3a)} .lux-ort .txt i{display:block;font-style:normal;opacity:.7;font-size:.88em}
.lux-ort .txt .f{margin-top:5px;font-size:.92em}`;
      document.head.append(st);
    }
    this.el = document.createElement('div'); this.el.className = 'lux-ort'; root.append(this.el);
    scene.onBeforeRenderObservable.add(() => this.tick(scene.getEngine().getDeltaTime() / 1000));
  }
  /** Ort an einer Stelle (kleinste passende Fläche zuerst – Reihenfolge in PLACES) */
  at(x: number, z: number): Place | null { return PLACES.find(p => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) ?? null; }
  private tick(dt: number) {
    this.acc += dt; if (this.hideAt && performance.now() > this.hideAt) { this.hideAt = 0; this.el.classList.remove('on'); document.body.classList.remove('ort-an'); } // echte Sekunden: ein langes Ruckel-Bild blendet nicht sofort aus
    if (this.acc < 0.3) return; this.acc = 0;
    const p = this.pos(), q = this.at(p.x, p.z);
    // Austritt erst, wenn man 12 m aus der Fläche heraus ist (kein Flackern am Rand)
    if (q === this.current || (!q && this.current && p.x > this.current.x0 - 12 && p.x < this.current.x1 + 12 && p.z > this.current.z0 - 12 && p.z < this.current.z1 + 12)) return;
    this.current = q; this.onChange?.(q);
    if (q) this.show(q);
  }
  show(q: Place) {
    const n = this.seen.get(q.sign[0]) ?? 0; this.seen.set(q.sign[0], n + 1);
    const f = q.facts[n % q.facts.length];
    const e = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    this.el.innerHTML = `<div class="schild">${e(q.sign[0])}${q.sign[1] !== q.sign[0] ? `<small>${e(q.sign[1])}</small>` : ''}</div>` +
      `<div class="txt"><b>${e(q.here[0])}</b><i>${e(q.here[1])}</i><div class="f">${e(f[0])}<i>${e(f[1])}</i></div></div>`;
    this.el.classList.add('on'); document.body.classList.add('ort-an'); // Missionsfeld tritt zurück, sonst überdeckt das Schild es (Handy)
    this.hideAt = performance.now() + 7000; this.lastText = this.el.textContent ?? '';
  }
  /** gerade sichtbarer Text */
  get banner() { return this.el.classList.contains('on') ? this.el.textContent ?? '' : ''; }
}

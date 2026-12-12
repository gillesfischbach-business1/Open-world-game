import { MeshBuilder, StandardMaterial, Color3, Vector3, type Scene, type Mesh } from '@babylonjs/core';
import type { Line } from './dialogue';

/** Zähler, die das Spiel laufend erhöht – Missionen vergleichen sie mit dem Stand beim Start. */
export interface Stats { talks: number; zaps: number; steals: number; escapes: number; crashes: number; }
export interface Ctx { stats: Stats; pos: Vector3; inCar: boolean; heat: number; }
interface Place { name: string; x: number; z: number; r: number; }
interface Mission {
  id: string; title: Line; text: Line;
  /** aktuelles Ziel auf der Karte (oder keins) */
  target?: (m: Run) => Place | null;
  /** Fortschritt als kurzer Text, z. B. "2/3" */
  progress?: (c: Ctx, m: Run) => string;
  done: (c: Ctx, m: Run) => boolean;
  reward: Line;
}
interface Run { base: Stats; flag: Record<string, boolean>; /** Startzeit (s) für Aufträge mit Zeitlimit */ t: Record<string, number>; }
/** Sekunden seit Seitenstart */
const now = () => performance.now() / 1000;

const P = {
  rockhal: { name: 'Rockhal', x: 103.8, z: -34, r: 28 },
  plaza: { name: 'Belval Plaza', x: -22.6, z: -88.5, r: 22 },
  ofen: { name: 'Hauts Fourneaux', x: 139.5, z: -186.3, r: 26 },
  massenoire: { name: 'Massenoire', x: 149.5, z: -125.2, r: 22 },
  savoir: { name: 'Maison du Savoir', x: 227.5, z: -511.4, r: 30 },
  // Luxemburg-Aufträge (Team LUXEMBURG): echte Orte und Haltestellen (OpenStreetMap)
  fritten: { name: 'Belval Plaza', x: -22.6, z: -88.5, r: 18 },
  moellerei: { name: 'Möllerei', x: 69.4, z: -224.5, r: 24 },
  gare: { name: 'Gare Belval-Université', x: 8.1, z: 0.6, r: 30 },
  bomi: { name: 'Gare Belval-Université', x: 8.1, z: 0.6, r: 22 },
  bréifkëscht: { name: 'Bréifkëscht', x: -54.1, z: -179.3, r: 6 },
  hsFrance: { name: 'Arrêt Porte de France', x: -66.9, z: -386.8, r: 14 },
  hsRock: { name: 'Arrêt Avenue du Rock\'n\'Roll', x: 101.4, z: -116.7, r: 14 },
  hsSciences: { name: 'Arrêt Porte des Sciences', x: 81.0, z: -492.0, r: 14 },
};
/** Info-Text unterwegs (z. B. Führung, Zeitlimit) – main.ts zeigt ihn als Hinweis */
let info: ((l: Line) => void) | undefined;
/** Etappen nacheinander abhaken; liefert das aktuelle Ziel */
const steps = (c: Ctx | null, m: Run, list: Array<[string, Place, Line?]>) => {
  for (const [k, p, l] of list) { if (m.flag[k]) continue; if (c && near(c, p)) { m.flag[k] = true; if (l) info?.(l); continue; } return p; }
  return null;
};
/** Auftrag mit Abholen und Zeitlimit: Ziel, Fortschritt, erledigt */
const timed = (key: string, from: Place, to: Place, secs: number, car: boolean, got: Line, late: Line) => ({
  target: (m: Run) => (m.flag[key] ? to : from),
  progress: (_c: Ctx, m: Run) => (m.flag[key] ? `⏱ ${Math.max(0, Math.ceil(secs - (now() - m.t[key])))} s` : ''),
  done: (c: Ctx, m: Run) => {
    if (!m.flag[key]) { if (near(c, from) && (!car || c.inCar)) { m.flag[key] = true; m.t[key] = now(); info?.(got); } return false; }
    if (now() - m.t[key] > secs) { m.flag[key] = false; info?.(late); return false; }
    return near(c, to) && (!car || c.inCar);
  },
});
const near = (c: Ctx, p: Place) => Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < p.r;
const diff = (c: Ctx, m: Run, k: keyof Stats) => c.stats[k] - m.base[k];

const LIST: Mission[] = [
  { id: 'moien', title: ['Moien Belval', 'Hallo Belval'], text: ['Schwätz mat 3 Leit (E).', 'Sprich mit 3 Leuten (E).'],
    progress: (c, m) => `${Math.min(3, diff(c, m, 'talks'))}/3`, done: (c, m) => diff(c, m, 'talks') >= 3, reward: ['D\'Leit kennen dech elo!', 'Die Leute kennen dich jetzt!'] },
  { id: 'plaza', title: ['Shopping-Tour', 'Einkaufsbummel'], text: ['Géi bei d\'Belval Plaza.', 'Geh zur Belval Plaza.'],
    target: () => P.plaza, done: c => near(c, P.plaza), reward: ['Plaza fonnt!', 'Plaza gefunden!'] },
  { id: 'blëtz', title: ['Blëtz-Training', 'Blitz-Training'], text: ['Schock 3 Leit (ZAP / Q).', 'Schocke 3 Leute (ZAP / Q).'],
    progress: (c, m) => `${Math.min(3, diff(c, m, 'zaps'))}/3`, done: (c, m) => diff(c, m, 'zaps') >= 3, reward: ['Wat eng Energie!', 'Was für eine Energie!'] },
  { id: 'rockhal', title: ['Eng kleng Tour', 'Spritztour'], text: ['Huel der en Auto (E) a fuer bei d\'Rockhal.', 'Nimm dir ein Auto (E) und fahr zur Rockhal.'],
    target: () => P.rockhal, done: c => c.inCar && near(c, P.rockhal), reward: ['Mat Stil ukomm!', 'Mit Stil angekommen!'] },
  { id: 'flucht', title: ['Op der Flucht', 'Auf der Flucht'], text: ['Gëff gesicht (2 ★) an entkomm der Police.', 'Werde gesucht (2 ★) und entkomme der Polizei.'],
    progress: (c, m) => m.flag.wanted ? (c.heat > 0 ? 'Entkomm!' : '') : `${c.heat}/2 ★`,
    done: (c, m) => { if (c.heat >= 2) m.flag.wanted = true; return !!m.flag.wanted && c.heat === 0; }, reward: ['Entkomm! Keen huet dech gesinn.', 'Entkommen! Keiner hat dich gesehen.'] },
  { id: 'ofen', title: ['Um Héichuewen', 'Am Hochofen'], text: ['Besich d\'Hauts Fourneaux.', 'Besuche die Hochöfen.'],
    target: () => P.ofen, done: c => near(c, P.ofen), reward: ['Hei gouf fréier Stol gemaach.', 'Hier wurde früher Stahl gemacht.'] },
  { id: 'tour', title: ['Belval-Tour', 'Belval-Tour'], text: ['Massenoire an d\'Maison du Savoir besichen.', 'Besuche Massenoire und die Maison du Savoir.'],
    target: m => (!m.flag.massenoire ? P.massenoire : !m.flag.savoir ? P.savoir : null),
    progress: (_c, m) => `${+!!m.flag.massenoire + +!!m.flag.savoir}/2`,
    done: (c, m) => { if (near(c, P.massenoire)) m.flag.massenoire = true; if (near(c, P.savoir)) m.flag.savoir = true; return !!(m.flag.massenoire && m.flag.savoir); }, reward: ['Elo kenns du Belval an- an auswenneg!', 'Du kennst Belval jetzt in- und auswendig!'] },
  // —— Luxemburg-Aufträge ——
  { id: 'gromper', title: ['Gromperekichelcher-Express', 'Kartoffelpuffer-Express'],
    text: ['Hol Gromperekichelcher op der Plaza a bréng se an d\'Rockhal, ier de Concert ufänkt!', 'Hol Kartoffelpuffer an der Plaza und bring sie zur Rockhal, bevor das Konzert anfängt!'],
    ...timed('tut', P.fritten, P.rockhal, 75, false, ['Waarm a knaschteg – elo séier bei d\'Rockhal!', 'Heiß und knusprig – jetzt schnell zur Rockhal!'], ['Ze spéit – de Concert huet ugefaangen. Nach eng Kéier vun der Plaza!', 'Zu spät – das Konzert hat angefangen. Nochmal von der Plaza!']),
    reward: ['D\'Band seet Merci: „Déi beschte Gromperekichelcher vum Minett!“', 'Die Band sagt danke: „Die besten Kartoffelpuffer im Minett!“'] },
  { id: 'feierung', title: ['Héichuewen-Féierung', 'Hochofen-Führung'],
    text: ['Féierung duerch d\'Industriegeschicht: Möllerei, Héichiewen, Massenoire.', 'Führung durch die Industriegeschichte: Möllerei, Hochöfen, Massenoire.'],
    target: m => steps(null, m, [['a', P.moellerei], ['b', P.ofen], ['c', P.massenoire]]),
    progress: (_c, m) => `${+!!m.flag.a + +!!m.flag.b + +!!m.flag.c}/3`,
    done: (c, m) => !steps(c, m, [
      ['a', P.moellerei, ['Möllerei: hei gouf d\'Äerz aus dem Minett gemëscht, ier et an den Héichuewen koum.', 'Möllerei: Hier wurde das Erz aus dem Minett gemischt, bevor es in den Hochofen kam.']],
      ['b', P.ofen, ['Héichiewen: am August 1997 gouf hei de leschte Lëtzebuerger Héichuewen ausgeblosen.', 'Hochöfen: Im August 1997 wurde hier der letzte luxemburgische Hochofen stillgelegt.']],
      ['c', P.massenoire, ['Massenoire: mat der „schwaarzer Mass“ gouf d\'Lach vum Uewen zougestoppt.', 'Massenoire: Mit der „schwarzen Masse“ wurde das Stichloch des Ofens verschlossen.']]]),
    reward: ['Merci fir d\'Nolauschteren – du bass elo en Expert vum Minett!', 'Danke fürs Zuhören – du bist jetzt ein Minett-Experte!'] },
  { id: 'arret', title: ['Arrêt-Tour', 'Haltestellen-Tour'],
    text: ['De Bus ass fort! Besich zu Fouss oder mam Auto d\'Arrêten Porte de France, Avenue du Rock\'n\'Roll a Porte des Sciences.', 'Der Bus ist weg! Besuche zu Fuß oder mit dem Auto die Haltestellen Porte de France, Avenue du Rock\'n\'Roll und Porte des Sciences.'],
    target: m => steps(null, m, [['a', P.hsFrance], ['b', P.hsRock], ['c', P.hsSciences]]),
    progress: (_c, m) => `${+!!m.flag.a + +!!m.flag.b + +!!m.flag.c}/3`,
    done: (c, m) => !steps(c, m, [['a', P.hsFrance, ['Arrêt Porte de France – keen Bus. Weider!', 'Haltestelle Porte de France – kein Bus. Weiter!']], ['b', P.hsRock, ['Avenue du Rock\'n\'Roll – de Bus ass grad fort. Natierlech.', 'Avenue du Rock\'n\'Roll – der Bus ist gerade weg. Natürlich.']], ['c', P.hsSciences]]),
    reward: ['Du bass méi séier wéi de Bus – a gratis war et och!', 'Du bist schneller als der Bus – und kostenlos war es auch!'] },
  { id: 'zuch', title: ['Op den Zuch!', 'Zum Zug!'],
    text: ['E Student muss op den Zuch: fuer mam Auto bei d\'Maison du Savoir, da séier op d\'Gare Belval-Université.', 'Ein Student muss zum Zug: Fahr mit dem Auto zur Maison du Savoir, dann schnell zum Bahnhof Belval-Université.'],
    ...timed('student', P.savoir, P.gare, 110, true, ['De Student klëmmt eran: „Merci! Mäin Zuch fiert an zwou Minutten!“', 'Der Student steigt ein: „Danke! Mein Zug fährt in zwei Minuten!“'], ['Den Zuch ass fort … De Student waart op dee nächsten. Nach eng Kéier!', 'Der Zug ist weg … Der Student wartet auf den nächsten. Nochmal!']),
    reward: ['„Merci, Blëtz! Ech schécken der eng Postkaart aus der Stad.“', '„Danke, Blëtz! Ich schicke dir eine Postkarte aus der Hauptstadt.“'] },
  { id: 'breif', title: ['E Bréif fir d\'Bomi', 'Ein Brief für Oma'],
    text: ['D\'Bomi waart op der Gare mat engem Bréif. Bréng en an déi giel Bréifkëscht bei der Plaza!', 'Oma wartet am Bahnhof mit einem Brief. Bring ihn zum gelben Briefkasten an der Plaza!'],
    ...timed('breif', P.bomi, P.bréifkëscht, 70, false, ['D\'Bomi: „Merci, Léiwchen! D\'Post geet geschwënn eidel gemaach!“', 'Oma: „Danke, Löwchen! Der Briefkasten wird bald geleert!“'], ['Ze spéit – d\'Bréifkëscht gouf scho geleert. Zréck bei d\'Bomi!', 'Zu spät – der Briefkasten wurde schon geleert. Zurück zu Oma!']),
    reward: ['De Bréif ass ënnerwee. D\'Bomi ass houfreg op dech!', 'Der Brief ist unterwegs. Oma ist stolz auf dich!'] },
];

const KEY = 'letz-adventures-v1';

/** Missionsreihe mit Ziel-Leuchtsäule; Fortschritt bleibt im Browser gespeichert. */
export class Missions {
  idx = 0; stats: Stats = { talks: 0, zaps: 0, steals: 0, escapes: 0, crashes: 0 }; private run: Run; private beam: Mesh;
  onDone?: (title: Line, reward: Line) => void;
  /** Hinweise unterwegs (Führung, Zeitlimit) */ set onInfo(f: ((l: Line) => void) | undefined) { info = f; }
  constructor(scene: Scene) {
    try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) { this.idx = Math.min(LIST.length, s.idx || 0); Object.assign(this.stats, s.stats || {}); } } catch { /* neu */ }
    this.run = { base: { ...this.stats }, flag: {}, t: {} };
    this.beam = MeshBuilder.CreateCylinder('zielsaeule', { height: 90, diameter: 4, tessellation: 24, cap: 0 }, scene);
    const m = new StandardMaterial('ziel', scene); m.disableLighting = true; m.emissiveColor = new Color3(1, 0.78, 0.2); m.alpha = 0.28; m.backFaceCulling = false;
    this.beam.material = m; this.beam.isPickable = false; this.beam.setEnabled(false);
  }
  get current() { return LIST[this.idx] ?? null; }
  get total() { return LIST.length; }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ idx: this.idx, stats: this.stats })); } catch { /* egal */ } }
  reset() { this.idx = 0; this.run = { base: { ...this.stats }, flag: {}, t: {} }; this.save(); }
  /** liefert Anzeige-Infos für das HUD */
  update(c: Ctx, height: (x: number, z: number) => number): { title: Line; text: Line; progress: string; target: Place | null; n: number } | null {
    const m = this.current; if (!m) { this.beam.setEnabled(false); return null; }
    if (m.done(c, this.run)) {
      this.onDone?.(m.title, m.reward); this.idx++; this.run = { base: { ...this.stats }, flag: {}, t: {} }; this.save();
      return this.update(c, height);
    }
    const t = m.target?.(this.run) ?? null;
    if (t) { this.beam.setEnabled(true); this.beam.position.set(t.x, height(t.x, t.z) + 45, t.z); } else this.beam.setEnabled(false);
    return { title: m.title, text: m.text, progress: m.progress?.(c, this.run) ?? '', target: t, n: this.idx + 1 };
  }
}

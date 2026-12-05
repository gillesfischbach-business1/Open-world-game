/** Spielstand – wird im Browser gespeichert (localStorage), kein Konto nötig. */
import { COLOR_ORDER, COLORS, type ColorId } from './colors';

export interface ItemDef { id: string; name: string; icon: string; price: number; kind: 'essen' | 'auftrag' | 'kleidung' | 'werkzeug'; desc: string; energy?: number; color?: ColorId }
export const ITEMS: Record<string, ItemDef> = {
  gromperekichelcher: { id: 'gromperekichelcher', name: 'Gromperekichelcher', icon: '🥔', price: 6, kind: 'essen', energy: 25, desc: 'Knusprige Kartoffelpuffer vom Markt. Luxemburger Klassiker.' },
  falafel: { id: 'falafel', name: 'Falafel', icon: '🧆', price: 6, kind: 'essen', energy: 25, desc: 'Aus Kichererbsen, mit Sesamsoße. Gibt Kraft für drei Farbpulse.' },
  minztee: { id: 'minztee', name: 'Minztee', icon: '🍵', price: 3, kind: 'essen', energy: 12, desc: 'Frische Minze, viel Zucker, noch mehr Gastfreundschaft.' },
  baklava: { id: 'baklava', name: 'Baklava', icon: '🍯', price: 5, kind: 'essen', energy: 18, desc: 'Blätterteig, Nüsse, Honig. Kleines Glück im Alltag.' },
  quetschentaart: { id: 'quetschentaart', name: 'Quetschentaart', icon: '🥧', price: 8, kind: 'essen', energy: 22, desc: 'Zwetschgenkuchen wie bei Bomi. Riecht nach Spätsommer.' },
  kaffi: { id: 'kaffi', name: 'Kaffi', icon: '☕', price: 3, kind: 'essen', energy: 12, desc: 'Ein Kaffee zum Mitnehmen – im Campus-Café mit gelber Kleidung billiger.' },
  bouneschlupp: { id: 'bouneschlupp', name: 'Bouneschlupp', icon: '🍲', price: 7, kind: 'essen', energy: 30, desc: 'Bohnensuppe aus Omas Rezeptbuch. Wärmt bis in die Zehen.' },
  honig: { id: 'honig', name: 'Stadthonig', icon: '🍯', price: 0, kind: 'essen', energy: 40, desc: 'Von Pols Bienen. Schmeckt nach allen Blüten der Gärten.' },
  schierm: { id: 'schierm', name: 'Faarfschierm', icon: '🌂', price: 150, kind: 'werkzeug', desc: 'Ein bunter Gleitschirm. Im Sprung LEERTASTE/Springen halten, um zu gleiten.' },
  solarkit: { id: 'solarkit', name: 'Solar-Bausatz', icon: '🔆', price: 120, kind: 'auftrag', desc: 'Sonnenkollektoren fürs Dach. Schwer – nur mit dem Auto zu transportieren.' },
  setzling: { id: 'setzling', name: 'Setzling', icon: '🌱', price: 4, kind: 'auftrag', desc: 'Ein junger Baum. Wird einmal Schatten spenden.' },
  gemuesekiste: { id: 'gemuesekiste', name: 'Gemüsekiste', icon: '🥕', price: 0, kind: 'auftrag', desc: 'Überschuss aus dem Gemeinschaftsgarten.' },
  brief: { id: 'brief', name: 'Brief von Ben', icon: '✉️', price: 0, kind: 'auftrag', desc: 'Handgeschrieben. Mit Herz am Rand.' },
  messkoffer: { id: 'messkoffer', name: 'Messkoffer', icon: '🧪', price: 0, kind: 'auftrag', desc: 'Gerät zur Wasser-Messung. Schwer und empfindlich.' },
  sandsaecke: { id: 'sandsaecke', name: 'Sandsäcke', icon: '🧱', price: 0, kind: 'auftrag', desc: 'Gegen das Hochwasser. Im Kofferraum.' },
  oud: { id: 'oud', name: 'Elias’ Oud', icon: '🪕', price: 0, kind: 'auftrag', desc: 'Eine Laute mit Perlmutt-Einlagen. Sie hat einen weiten Weg hinter sich.' },
  zutat: { id: 'zutat', name: 'Zutat', icon: '🧺', price: 0, kind: 'auftrag', desc: 'Linsen, Kichererbsen, Gromperen – für die Gemeinschaftsküche.' },
  wasser: { id: 'wasser', name: 'Wasserkanne', icon: '💧', price: 0, kind: 'auftrag', desc: 'Frisches Wasser für die ausgetrockneten Beete.' },
  muell: { id: 'muell', name: 'Plastikmüll', icon: '🗑️', price: 0, kind: 'auftrag', desc: 'Aus dem Fluss gefischt. Gehört in den Wertstoffhof.' },
  fake: { id: 'fake', name: 'Falschmeldung', icon: '📄', price: 0, kind: 'auftrag', desc: 'Ein Zettel mit einer erfundenen Panik-Nachricht.' },
};
for (const c of COLOR_ORDER) ITEMS['kleid-' + c] = { id: 'kleid-' + c, name: 'Kleidung in ' + COLORS[c].name, icon: '👘', price: 40, kind: 'kleidung', color: c, desc: COLORS[c].outfit };

export interface Shop { id: string; name: string; lux: string; npcLook: { top: string }; items: string[]; greeting: string }
export const SHOPS: Shop[] = [
  { id: 'boutique', name: 'Boutique „Faarf“', lux: 'Butték Faarf', npcLook: { top: '#ff6fb5' }, items: ['kleid-rot', 'kleid-orange', 'kleid-gelb'], greeting: 'Moien! Farben sind wie Stimmungen zum Anziehen. Was möchtest du heute ausstrahlen?' },
  { id: 'atelier', name: 'Atelier Mof', lux: 'Atelier Mof', npcLook: { top: '#b06bff' }, items: ['kleid-gruen', 'kleid-blau', 'kleid-lila'], greeting: 'Salam und moien. Kühle Farben, tiefe Wirkung – Blau beruhigt, Lila öffnet Türen zu alten Geschichten.' },
  { id: 'imbiss', name: 'Imbiss „Zwee Welten“', lux: 'Zwee Welten', npcLook: { top: '#ff9a3c' }, items: ['gromperekichelcher', 'falafel', 'minztee', 'baklava'], greeting: 'Kartoffelpuffer oder Falafel? Warum nicht beides!' },
  { id: 'schirm', name: 'Omars Schirmladen', lux: 'Omar seng Schiirmen', npcLook: { top: '#3fa4ff' }, items: ['schierm', 'minztee'], greeting: 'Von der Altstadtmauer ins Tal schweben? Mit einem Faarfschierm kein Problem.' },
  { id: 'baeckerei', name: 'Bäckerei Jos', lux: 'Bäckerei Jos', npcLook: { top: '#f5c542' }, items: ['quetschentaart', 'bouneschlupp', 'kaffi'], greeting: 'Moien! Frische Quetschentaart, wie früher.' },
  { id: 'campusCafe', name: 'Campus-Café', lux: 'Campus-Café', npcLook: { top: '#ffd93b' }, items: ['kaffi', 'falafel', 'baklava'], greeting: 'Hi! Mit gelber Kleidung gibt’s 30 % Rabatt – Studienaktion „Klarer Kopf“.' },
  { id: 'solar', name: 'Sonnenwerk', lux: 'Sonnewierk', npcLook: { top: '#1f3d75' }, items: ['solarkit'], greeting: 'Seit die Kollektoren so billig geworden sind, kann sich fast jeder Haushalt Strom vom Dach leisten.' },
  { id: 'saatgut', name: 'Saatgut & Setzlinge', lux: 'Som a Planzen', npcLook: { top: '#4fd67a' }, items: ['setzling', 'minztee'], greeting: 'Wer einen Baum pflanzt, glaubt an morgen.' },
];

export interface QuestState { step: number; done: boolean; t?: number }
export interface Save {
  v: 1; lux: number; outfit: ColorId | 'weiss'; energy: Record<ColorId, number>; unlocked: ColorId[]; restored: ColorId[];
  inv: Record<string, number>; owned: string[]; quests: Record<string, QuestState>; picked: string[]; revealed: string[];
  time: number; pos: [number, number] | null; sel: ColorId; jobs: number; festival: boolean; tracked: string | null; seenLore: ColorId[]; intro: boolean; clean: number;
}
const KEY = 'faarwen-save-v1';
export function newSave(): Save {
  return { v: 1, lux: 30, outfit: 'weiss', energy: { rot: 0, orange: 0, gelb: 0, gruen: 0, blau: 0, lila: 0 }, unlocked: [], restored: [], inv: {}, owned: [], quests: {}, picked: [], revealed: [],
    time: 0.36, pos: null, sel: 'blau', jobs: 0, festival: false, tracked: null, seenLore: [], intro: false, clean: 0.25 };
}
export function load(): Save {
  if (new URLSearchParams(location.search).has('neu')) return newSave();
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s?.v === 1) return { ...newSave(), ...s }; } catch { /* kaputt → neu */ }
  return newSave();
}
export function store(s: Save) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* privat-Modus */ } }
export function resetSave() { try { localStorage.removeItem(KEY); } catch { /* egal */ } }
export const has = (s: Save, item: string, n = 1) => (s.inv[item] ?? 0) >= n;
export function addItem(s: Save, item: string, n = 1) { s.inv[item] = Math.max(0, (s.inv[item] ?? 0) + n); if (!s.inv[item]) delete s.inv[item]; }

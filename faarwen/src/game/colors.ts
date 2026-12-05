/**
 * Farbpsychologie – das Herz des Spiels.
 * Jede Farbe hat eine helle und eine schwierige Seite. Genau wie im Alltag:
 * Rot gibt Mut, kann aber Streit anheizen; Blau beruhigt, kann aber auch traurig machen.
 *
 * Im Spiel wirken Farben auf drei Arten:
 *  1. Kleidung: Was Noor trägt, verändert, wie Menschen reagieren (Gesprächsoptionen, Preise, Vertrauen).
 *  2. Farbpuls: Gesammelte Farbenergie wird als Welle ausgesendet und löst etwas in der Welt aus.
 *  3. Bezirke: Jeder Bezirk hat eine Grundfarbe. Der „Graue Schleier“ (Gleichgültigkeit, Dauer-Scrollen,
 *     Angst) hat sie verblassen lassen. Wer hilft, bringt die Farbe zurück – und man sieht es sofort.
 */
export type ColorId = 'rot' | 'orange' | 'gelb' | 'gruen' | 'blau' | 'lila';

export interface ColorInfo {
  id: ColorId; name: string; lux: string; hex: string; rgb: [number, number, number];
  gift: string;     // helle Seite
  shadow: string;   // schwierige Seite
  pulse: string;    // was der Farbpuls bewirkt
  outfit: string;   // Wirkung als Kleidung
  theme: string;    // Thema der modernen Welt im Bezirk
}

export const COLORS: Record<ColorId, ColorInfo> = {
  rot: {
    id: 'rot', name: 'Rot', lux: 'Rout', hex: '#ff4d5e', rgb: [1, 0.30, 0.37],
    gift: 'Mut, Energie, Leidenschaft', shadow: 'Wut, Streit, Druck',
    pulse: 'Mut-Welle: kurz schneller laufen und fahren, Ängstliche trauen sich etwas.',
    outfit: 'Man wird bemerkt. Händler verhandeln härter, Streit eskaliert schneller.',
    theme: 'Teuerung und Streit am Markt – aber auch Gemeinschaftsküche und Leidenschaft fürs Handwerk.',
  },
  orange: {
    id: 'orange', name: 'Orange', lux: 'Orange', hex: '#ff9a3c', rgb: [1, 0.6, 0.24],
    gift: 'Wärme, Geselligkeit, Zuversicht', shadow: 'Aufdringlichkeit, Leichtsinn',
    pulse: 'Wärme-Welle: Einsame Menschen öffnen sich, Nachbarn kommen zusammen.',
    outfit: 'Nachbarn grüßen, laden ein und schenken manchmal etwas.',
    theme: 'Wohnungsnot, Einsamkeit und hohe Energiepreise – und Nachbarschaftshilfe und Solardächer.',
  },
  gelb: {
    id: 'gelb', name: 'Gelb', lux: 'Giel', hex: '#ffd93b', rgb: [1, 0.85, 0.23],
    gift: 'Klarheit, Neugier, Optimismus', shadow: 'Nervosität, Reizüberflutung',
    pulse: 'Klarheits-Welle: Versteckte Dinge und Falschmeldungen leuchten auf.',
    outfit: 'Studierende und Kinder reden offener. Im Campus-Café gibt es Rabatt.',
    theme: 'Falschmeldungen, KI-Angst und Bildschirmstress – und Forschung, Sonnenstrom und Gratis-Bus.',
  },
  gruen: {
    id: 'gruen', name: 'Grün', lux: 'Gréng', hex: '#4fd67a', rgb: [0.31, 0.84, 0.48],
    gift: 'Wachstum, Hoffnung, Erholung', shadow: 'Neid, Stillstand',
    pulse: 'Wachstums-Welle: Pflanzen blühen auf, Setzlinge wachsen an.',
    outfit: 'Gärtnerinnen und Tiere vertrauen dir. Die Natur zeigt dir Wege.',
    theme: 'Hitzewellen, Dürre und Artensterben – und Stadtgärten, Bienen und neue Bäume.',
  },
  blau: {
    id: 'blau', name: 'Blau', lux: 'Blo', hex: '#3fa4ff', rgb: [0.25, 0.64, 1],
    gift: 'Ruhe, Vertrauen, Tiefe', shadow: 'Traurigkeit, Rückzug',
    pulse: 'Ruhe-Welle: Aufgebrachte Menschen beruhigen sich, Wasser wird klar.',
    outfit: 'Menschen vertrauen dir eher. Streitgespräche kannst du schlichten.',
    theme: 'Hochwasser und Angst vor dem Morgen – und sauberes Wasser, Helfer und Gelassenheit.',
  },
  lila: {
    id: 'lila', name: 'Lila', lux: 'Mof', hex: '#b06bff', rgb: [0.69, 0.42, 1],
    gift: 'Fantasie, Kunst, Würde', shadow: 'Entrückung, Abgehobenheit',
    pulse: 'Erinnerungs-Welle: Spuren der Vergangenheit werden sichtbar.',
    outfit: 'Künstler und Älteste erzählen dir Geschichten, die sonst niemand hört.',
    theme: 'Krieg, Flucht und Spaltung – und Kunst, Kultur, Begegnung und neue Heimat.',
  },
};
export const COLOR_ORDER: ColorId[] = ['rot', 'orange', 'gelb', 'gruen', 'blau', 'lila'];
export const colorCss = (c: ColorId) => COLORS[c].hex;

/**
 * Aufträge. Jeder Bezirk hat einen Hauptauftrag (bringt die Farbe zurück) und einen Nebenauftrag.
 * Themen: echte Krisen unserer Zeit – und das, was Menschen dagegen tun. Nie belehrend, immer im Alltag.
 *
 * Schritt-Arten:
 *  talk    – mit Figur sprechen (optional: braucht Kleidung/Farbpuls, nimmt/gibt Gegenstand)
 *  collect – Dinge in der Welt einsammeln (erscheinen erst, wenn der Schritt aktiv ist)
 *  pulse   – an einem Ort einen Farbpuls aussenden
 *  goto    – an einen Ort kommen (optional: mit Auto, mit Zeitlimit)
 *  buy     – Gegenstand besorgen (Laden)
 */
import type { ColorId } from './colors';
import type { PoiId } from './pois';

export type Step =
  | { k: 'talk'; npc: NpcId; say: string[]; need?: { outfit?: ColorId; pulse?: ColorId }; fail?: string; take?: string; give?: string; hint: string }
  | { k: 'collect'; tag: string; n: number; spots: [number, number][]; hidden?: ColorId; hint: string }
  | { k: 'pulse'; color: ColorId; at: PoiId; r: number; hint: string; say?: string }
  | { k: 'goto'; at: PoiId; r: number; car?: boolean; time?: number; give?: string; take?: string; hint: string; say?: string }
  | { k: 'buy'; item: string; shop: PoiId; hint: string; n?: number };

export interface Quest { id: string; title: string; color: ColorId | 'weiss'; main: boolean; giver: NpcId; intro: string; steps: Step[]; reward: { lux: number; item?: string; restore?: ColorId }; outro: string; lesson: string; needs?: string[] }

export type NpcId = 'ama' | 'samira' | 'weber' | 'karim' | 'leonie' | 'haddad' | 'ben' | 'kaya' | 'lina' | 'fatima' | 'pol' | 'nadia' | 'marc' | 'elias' | 'schmit' | 'nasser';
export interface NpcDef { id: NpcId; name: string; at: PoiId; role: string; look: { skin: string; hair: string; top: string; pants: string; style: 'kurz' | 'lang' | 'tuch' | 'zopf' | 'glatze'; scale?: number }; idle: string[] }

export const NPCS: NpcDef[] = [
  { id: 'ama', name: 'Ama', at: 'ama', role: 'Hüterin des Prismas', look: { skin: '#8e5b3e', hair: '#f4f0ff', top: '#ffffff', pants: '#d8d0f0', style: 'lang' }, idle: ['Das Prisma bricht das Licht in alle Farben. Die Stadt auch – wenn man sie lässt.', 'Grau ist keine Farbe. Grau ist das, was übrig bleibt, wenn man aufgibt.'] },
  { id: 'samira', name: 'Samira', at: 'samira', role: 'Gewürzhändlerin', look: { skin: '#d9a37c', hair: '#8a2a4a', top: '#c0392b', pants: '#4a2a2a', style: 'tuch' }, idle: ['Kreuzkümmel, Zimt, Safran – und ein Lächeln gratis.', 'Früher hat man hier gefeilscht und gelacht. Heute nur noch gefeilscht.'] },
  { id: 'weber', name: 'Herr Weber', at: 'weber', role: 'Rentner', look: { skin: '#f1cfb4', hair: '#d8d8e0', top: '#6a5a4a', pants: '#3a3a3a', style: 'kurz', scale: 0.97 }, idle: ['Moien. Ech kucken nëmmen.', 'Mein Enkel sagt, ich soll weniger Nachrichten schauen. Vielleicht hat er recht.'] },
  { id: 'karim', name: 'Karim', at: 'karim', role: 'Koch der Gemeinschaftsküche', look: { skin: '#b9805a', hair: '#1a1418', top: '#f4f4f4', pants: '#2a2a2a', style: 'kurz', scale: 1.05 }, idle: ['Wer zusammen isst, streitet weniger. Das ist Wissenschaft. Oder Erfahrung.'] },
  { id: 'leonie', name: 'Bomi Léonie', at: 'leonie', role: 'Rentnerin, wohnt allein', look: { skin: '#f6d7bf', hair: '#e8e8f0', top: '#a0607a', pants: '#4a3a4a', style: 'zopf', scale: 0.9 }, idle: ['Ech hunn alles, wat ech brauch.', 'Am Fenster sieht man die Leute vorbeigehen. Das ist auch eine Art Gesellschaft.'] },
  { id: 'haddad', name: 'Familie Haddad', at: 'haddad', role: 'Familie, vor drei Jahren hergezogen', look: { skin: '#c48c62', hair: '#1a1418', top: '#4a8aa0', pants: '#2a3448', style: 'kurz' }, idle: ['Die Kinder lernen schneller Luxemburgisch als ich. „Moien“ kann ich aber schon perfekt!'] },
  { id: 'ben', name: 'Ben', at: 'ben', role: 'Student, Bomi Léonies Enkel', look: { skin: '#f6d7bf', hair: '#6a3a1e', top: '#e0b050', pants: '#4a5a7a', style: 'kurz' }, idle: ['Klausurphase. Mein Handy sagt, ich habe 6 Stunden Bildschirmzeit. Gestern.'] },
  { id: 'kaya', name: 'Prof. Ayşe Kaya', at: 'kaya', role: 'Forscherin für Medienbildung', look: { skin: '#d9a37c', hair: '#2a2440', top: '#ffd93b', pants: '#3a3a44', style: 'lang' }, idle: ['Erst prüfen, dann teilen. Drei Sekunden Nachdenken retten Tage voller Angst.'] },
  { id: 'lina', name: 'Lina', at: 'lina', role: 'Studentin der Umweltwissenschaft', look: { skin: '#eec3a0', hair: '#c98a4a', top: '#4fd67a', pants: '#2a3448', style: 'zopf' }, idle: ['Bus und Tram sind hier gratis! Trotzdem kein Ort für einen 20-Kilo-Messkoffer.'] },
  { id: 'fatima', name: 'Fatima', at: 'fatima', role: 'Gärtnerin', look: { skin: '#b9805a', hair: '#2a6a5a', top: '#5a8a3a', pants: '#5a4a3a', style: 'tuch' }, idle: ['Ein Garten ist eine Frage der Geduld. Und des Wassers.'] },
  { id: 'pol', name: 'Pol', at: 'pol', role: 'Imker', look: { skin: '#f1cfb4', hair: '#c98a4a', top: '#e8dcc8', pants: '#6a5a4a', style: 'glatze', scale: 1.04 }, idle: ['Ohne Bienen keine Äpfel. Ohne Äpfel keine Äppeltaart. Da hört der Spaß auf!'] },
  { id: 'nadia', name: 'Nadia', at: 'nadia', role: 'Freiwillige Feuerwehr', look: { skin: '#d9a37c', hair: '#1a1418', top: '#d34a2a', pants: '#2a2a3a', style: 'zopf' }, idle: ['2021 stand das Wasser bis zum ersten Stock. Wir haben daraus gelernt.'] },
  { id: 'marc', name: 'Marc', at: 'marc', role: 'Angler', look: { skin: '#eec3a0', hair: '#3a2418', top: '#3a6a5a', pants: '#4a4a3a', style: 'kurz' }, idle: ['Die Forellen kommen zurück. Langsam. Wie alles Gute.'] },
  { id: 'elias', name: 'Elias', at: 'elias', role: 'Musiker', look: { skin: '#c48c62', hair: '#1a1418', top: '#7a5aa0', pants: '#2a2a3a', style: 'kurz' }, idle: ['Musik ist das Einzige, was man über jede Grenze tragen kann. Wenn man sein Instrument nicht verliert.'] },
  { id: 'schmit', name: 'Frau Schmit', at: 'schmit', role: 'Nachbarin', look: { skin: '#f6d7bf', hair: '#c98a4a', top: '#d06a5a', pants: '#3a3a44', style: 'lang' }, idle: ['Ich habe meine Meinung. Und die steht.'] },
  { id: 'nasser', name: 'Herr Nasser', at: 'nasser', role: 'Nachbar', look: { skin: '#b9805a', hair: '#9a9aa8', top: '#5a6a8a', pants: '#2a2a2a', style: 'kurz' }, idle: ['Fünfzehn Jahre Tür an Tür. Und dann ein einziger Kommentar im Internet.'] },
];

const S = (x: number, z: number): [number, number] => [x, z];

export const QUESTS: Quest[] = [
  // ---------------- Prolog ----------------
  { id: 'prolog', title: 'Der Graue Schleier', color: 'weiss', main: true, giver: 'ama',
    intro: 'Ama, die Hüterin des Prismas, wartet am Brunnen.',
    steps: [
      { k: 'talk', npc: 'ama', hint: 'Sprich mit Ama am Prisma-Brunnen', say: [
        'Moien, Noor. Schön, dass du zurück bist. Sieh dich um – merkst du es?',
        'Die Stadt verliert ihre Farben. Wir nennen es den Grauen Schleier. Er kommt, wenn Menschen nur noch Schlechtes sehen, sich zurückziehen, aufhören einander zu helfen.',
        'Teuerung, Hitze, Hochwasser, Krieg in der Ferne, Lügen im Netz … das ist alles echt. Aber es ist nicht ALLES.',
        'Jede Farbe trägt ein Gefühl in sich. Mit diesem Prisma kannst du Farbtropfen sammeln und ihre Kraft als Puls aussenden.',
        'Hilf den Menschen in den sechs Vierteln. Wenn ein Viertel wieder Hoffnung hat, kehrt seine Farbe zurück. Fang mit dem blauen Tropfen hinter mir an.'] },
      { k: 'collect', tag: 'start-tropfen', n: 1, spots: [S(152, 22)], hint: 'Hol den blauen Farbtropfen hinter dem Brunnen' },
      { k: 'talk', npc: 'ama', hint: 'Zurück zu Ama', say: [
        'Spürst du die Ruhe? Blau beruhigt, schafft Vertrauen. Aber zu viel davon macht traurig – jede Farbe hat zwei Seiten.',
        'Wähle eine Farbe im Farbrad und drücke PULS (Q). Kleidung wirkt übrigens auch: Was du trägst, verändert, wie Menschen dir begegnen.',
        'Im Souk im Süden streiten sie über Preise. Fang dort an – und vergiss nicht, dein kleines Auto steht da drüben. Taste F zum Einsteigen.'] },
    ], reward: { lux: 20 }, outro: 'Der Graue Schleier ist kein Feind, den man besiegt. Man heilt ihn – Mensch für Mensch.', lesson: 'Krisen sind echt – aber nie die ganze Wirklichkeit.' },

  // ---------------- ROT: Souk ----------------
  { id: 'rot-a', title: 'Preise, die wehtun', color: 'rot', main: true, giver: 'samira', needs: ['prolog'],
    intro: 'Im Souk streiten Samira und Herr Weber lautstark.',
    steps: [
      { k: 'talk', npc: 'samira', hint: 'Sprich mit Samira im Souk', say: [
        'Siehst du das? Herr Weber schreit mich an, weil die Linsen teurer sind! Als ob ich daran schuld wäre!',
        'Ich zahle selbst doppelt so viel für den Transport, für Strom, für alles. Aber wem soll ich das sagen?',
        'Bitte – red du mit ihm. Mir hört er nicht mehr zu.'] },
      { k: 'talk', npc: 'weber', hint: 'Beruhige Herrn Weber (blaue Kleidung oder blauer Puls)', need: { pulse: 'blau', outfit: 'blau' },
        fail: 'WAS? Noch eine, die mir erklären will, dass alles normal ist? Lass mich in Ruhe! (Er ist zu aufgebracht. Ein blauer Puls oder blaue Kleidung könnten helfen.)',
        say: ['… Entschuldigung. Ich bin nicht wütend auf sie. Ich habe Angst.', 'Meine Rente reicht hinten und vorne nicht mehr. Und im Fernsehen sagen sie jeden Abend, es wird noch schlimmer.', 'Weißt du, was mir helfen würde? Nicht billigere Linsen. Dass mir mal jemand zuhört.'] },
      { k: 'talk', npc: 'fatima', hint: 'Frag Fatima in den Gärten nach Gemüse für den Markt', give: 'gemuesekiste', say: [
        'Der Souk braucht Gemüse? Unser Gemeinschaftsgarten hat mehr, als wir essen können!', 'Nimm diese Kiste. Samira kann sie zu einem fairen Preis verkaufen – und wir teilen, was übrig bleibt.'] },
      { k: 'talk', npc: 'samira', take: 'gemuesekiste', hint: 'Bring die Gemüsekiste zu Samira', fail: 'Hast du schon mit Fatima gesprochen?', say: [
        'Frisches Gemüse aus der Stadt – ohne lange Transportwege! Das kann ich viel günstiger anbieten.',
        'Herr Weber, kommen Sie, Sie bekommen den ersten Korb. Und einen Tee. Wir haben uns zehn Jahre lang gut verstanden, das lassen wir uns nicht kaputtmachen.',
        'Rot ist nicht nur Wut, weißt du. Rot ist auch Leidenschaft. Und die ist zurück!'] },
    ], reward: { lux: 60, restore: 'rot' }, outro: 'Rot kehrt in den Souk zurück: Markisen leuchten, Gewürze duften.', lesson: 'Hinter Wut steckt oft Angst. Zuhören entschärft mehr als Recht haben.' },

  { id: 'rot-b', title: 'Die Gemeinschaftsküche', color: 'rot', main: false, giver: 'karim', needs: ['prolog'],
    intro: 'Karim kocht jeden Freitag für alle, die Hunger haben – egal woher.',
    steps: [
      { k: 'talk', npc: 'karim', hint: 'Sprich mit Karim', say: ['Heute kommen doppelt so viele wie letzten Monat. Studierende, Rentner, Familien. Die Preise …', 'Mir fehlen Zutaten. Die Händler haben Kisten für mich bereitgestellt, aber ich komme hier nicht weg. Holst du sie?'] },
      { k: 'collect', tag: 'zutat', n: 3, spots: [S(186, -205), S(244, -132), S(172, -238)], hint: 'Sammle 3 Zutatenkisten im Souk' },
      { k: 'talk', npc: 'karim', hint: 'Bring die Zutaten zu Karim', say: ['Perfekt! Linsen, Kichererbsen, Gromperen. Daraus wird eine Suppe, die Luxemburg und Damaskus gleichzeitig schmeckt.', 'Weißt du, was das Schönste ist? Die Leute kommen wegen des Essens. Und bleiben wegen der Gespräche.'] },
    ], reward: { lux: 80, item: 'bouneschlupp' }, outro: 'Die Gemeinschaftsküche ist voll – und laut, im besten Sinne.', lesson: 'Gemeinsam essen ist eine der ältesten Arten, Frieden zu stiften.' },

  // ---------------- ORANGE: Cité ----------------
  { id: 'orange-a', title: 'Bomi ass eleng', color: 'orange', main: true, giver: 'leonie', needs: ['prolog'],
    intro: 'In der Cité Oranger sitzt eine alte Dame jeden Tag allein am Fenster.',
    steps: [
      { k: 'talk', npc: 'leonie', hint: 'Besuche Bomi Léonie (orange Wärme hilft)', need: { pulse: 'orange', outfit: 'orange' },
        fail: 'Ech brauch näischt, merci. (Sie schließt das Fenster halb. Vielleicht braucht es etwas Wärme – Orange.)',
        say: ['Oh … na, komm ruhig näher. Entschuldige, ich bin nicht mehr gewohnt, dass jemand stehen bleibt.', 'Seit mein Jules gestorben ist, sind die Tage lang. Er hat mir jeden Sonntag Quetschentaart von Jos mitgebracht.'] },
      { k: 'buy', item: 'quetschentaart', shop: 'baeckerei', hint: 'Kauf eine Quetschentaart in der Bäckerei Jos' },
      { k: 'talk', npc: 'leonie', take: 'quetschentaart', hint: 'Bring die Quetschentaart zu Bomi Léonie', say: ['Du hast … Quetschentaart mitgebracht. Genau die von Jos.', 'Weißt du, mein Enkel Ben studiert auf dem Campus. Er schreibt nie. Ich will ihn nicht stören, er hat so viel zu tun …'] },
      { k: 'talk', npc: 'ben', give: 'brief', hint: 'Finde Ben auf dem Campus', say: ['Oma? Oh nein. Ich wollte mich melden. Seit Wochen. Dann kam die nächste Prüfung, das nächste Video, die nächste Nachricht …', 'Warte. Ich schreibe ihr jetzt. Mit der Hand – das mag sie. Bringst du ihn ihr? Und sag ihr, ich komme am Sonntag. Mit Quetschentaart.'] },
      { k: 'talk', npc: 'leonie', take: 'brief', hint: 'Bring Bens Brief zu Bomi Léonie', say: ['(Sie liest lange.) … Er kommt am Sonntag.', 'Weißt du was, Noor? Ich mach das Fenster jetzt ganz auf. Vielleicht bleibt ja noch jemand stehen.'] },
    ], reward: { lux: 70, restore: 'orange' }, outro: 'Orange kehrt in die Cité zurück: Nachbarn sitzen wieder vor den Häusern.', lesson: 'Einsamkeit ist leise. Ein kleiner Besuch ist oft lauter als jede Nachricht.' },

  { id: 'orange-b', title: 'Kalter Winter', color: 'orange', main: false, giver: 'haddad', needs: ['prolog'],
    intro: 'Familie Haddad friert, weil die Heizkosten explodiert sind.',
    steps: [
      { k: 'talk', npc: 'haddad', hint: 'Sprich mit Familie Haddad', say: ['Die Stromrechnung ist dreimal so hoch wie im ersten Jahr. Wir heizen nur noch ein Zimmer.', 'Der Nachbar hat Sonnenkollektoren aufs Dach gebaut. Sagt, es rechnet sich in ein paar Jahren. Aber wir haben kein Auto, um so etwas zu holen …'] },
      { k: 'buy', item: 'solarkit', shop: 'solar', hint: 'Kauf einen Solar-Bausatz im Sonnenwerk (Campus)' },
      { k: 'goto', at: 'haddad', r: 9, car: true, take: 'solarkit', hint: 'Bring den Solar-Bausatz mit dem Auto zu den Haddads', say: 'Ihr ladet die schweren Kollektoren gemeinsam ab.' },
      { k: 'talk', npc: 'haddad', hint: 'Sprich mit Familie Haddad', say: ['Shukran! Merci! Villmools merci! Die Nachbarn helfen beim Aufbau – heute Abend ist es schon fertig.', 'Wer hätte gedacht: Sonnenstrom ist heute billiger als jeder andere. Das ist mal eine gute Nachricht!'] },
    ], reward: { lux: 150 }, outro: 'Auf dem Dach der Haddads glänzen neue Sonnenkollektoren.', lesson: 'Sonnenstrom ist in zehn Jahren um ein Vielfaches billiger geworden – echter Fortschritt.' },

  // ---------------- GELB: Campus ----------------
  { id: 'gelb-a', title: 'Der Kettenbrief', color: 'gelb', main: true, giver: 'kaya', needs: ['prolog'],
    intro: 'Auf dem Campus geht eine Panik-Nachricht um.',
    steps: [
      { k: 'talk', npc: 'kaya', hint: 'Sprich mit Prof. Kaya auf dem Campus', say: ['„ACHTUNG! Das Leitungswasser ist vergiftet! Teilt das mit allen!“ – so geht es seit heute Morgen durch alle Gruppen.', 'Die Leute kaufen Wasser in Flaschen, ältere Menschen haben Angst. Dabei gibt es keine einzige Quelle dafür.', 'Jemand hat sogar Zettel aufgehängt. Mit gelbem Licht – Klarheit – sieht man, was nicht stimmt. Findest du sie?'] },
      { k: 'collect', tag: 'fake', n: 3, hidden: 'gelb', spots: [S(-70, 205), S(-22, 262), S(-98, 228)], hint: 'Finde 3 Falschmeldungen auf dem Campus (gelber Puls macht sie sichtbar)' },
      { k: 'pulse', color: 'gelb', at: 'botScreen', r: 12, hint: 'Finde die Quelle beim Hochofen und sende einen gelben Puls', say: 'Der Bildschirm flackert: ein automatisches Konto, das tausend Kopien derselben Nachricht verschickt. Ein Bot.' },
      { k: 'talk', npc: 'kaya', hint: 'Berichte Prof. Kaya', say: ['Ein Bot! Kein Mensch, keine Quelle, nur Wut-Maschine. Ich schreibe sofort einen Faktencheck für die Gruppen.', 'Weißt du, die meisten Menschen teilen so etwas nicht aus Bosheit. Sondern aus Sorge. Darum hilft auch nicht Spott, sondern Klarheit.', 'Wer zweifelt, fragt: Wer sagt das? Woher weiß er das? Wer hat einen Vorteil davon?'] },
    ], reward: { lux: 70, restore: 'gelb' }, outro: 'Gelb kehrt auf den Campus zurück: Die Sonne spiegelt sich in tausend Kollektoren.', lesson: 'Erst prüfen, dann teilen. Wer, woher, wem nützt es?' },

  { id: 'gelb-b', title: 'Messung am Fluss', color: 'gelb', main: false, giver: 'lina', needs: ['prolog'],
    intro: 'Lina will messen, ob der Fluss sauberer geworden ist.',
    steps: [
      { k: 'talk', npc: 'lina', give: 'messkoffer', hint: 'Sprich mit Lina', say: ['Ich messe seit drei Jahren die Wasserqualität. Die Werte werden besser – echte Daten, kein Bauchgefühl!', 'Nadia von der Feuerwehr wartet am Fluss auf den Messkoffer. Er muss in 2 Minuten dort sein, sonst verfälscht die Wärme die Proben. Fährst du?'] },
      { k: 'goto', at: 'nadia', r: 10, car: true, time: 120, take: 'messkoffer', hint: 'Fahr den Messkoffer zu Nadia am Fluss – schnell!', say: 'Nadia nimmt den Koffer und taucht die Sonde ins Wasser.' },
      { k: 'talk', npc: 'nadia', hint: 'Sprich mit Nadia', say: ['Sauerstoff gut, Nitrat runter, sogar Eintagsfliegen-Larven! Vor zwanzig Jahren war hier fast nichts mehr.', 'Klärwerke, weniger Dünger, Leute, die sich gekümmert haben. Fortschritt ist oft langweilig – und genau deshalb hört man so wenig davon.'] },
    ], reward: { lux: 60 }, outro: 'Linas Messreihe wird in der Uni-Zeitung veröffentlicht.', lesson: 'Gute Nachrichten sind oft langsam und still. Daten machen sie sichtbar.' },

  // ---------------- GRÜN: Gärten ----------------
  { id: 'gruen-a', title: 'Hitzewelle', color: 'gruen', main: true, giver: 'fatima', needs: ['prolog'],
    intro: 'Die Gärten vertrocknen in der dritten Hitzewelle des Sommers.',
    steps: [
      { k: 'talk', npc: 'fatima', hint: 'Sprich mit Fatima in den Gärten', say: ['Achtunddreißig Grad im Juni. Die Beete sind Staub. Die Leute sagen, es hat keinen Sinn mehr.', 'Aber ein Garten in der Stadt kühlt die Straßen um mehrere Grad. Wir dürfen jetzt nicht aufgeben!', 'Die Brunnen geben noch Wasser. Bring mir drei Kannen.'] },
      { k: 'collect', tag: 'wasser', n: 3, spots: [S(-226, 104), S(-178, 168), S(-250, 132)], hint: 'Fülle 3 Wasserkannen an den Brunnen' },
      { k: 'pulse', color: 'gruen', at: 'gardenCenter', r: 22, hint: 'Gieß die Beete beim Pavillon und sende einen grünen Puls', say: 'Das Wasser versickert, und mit dem grünen Puls richten sich die Pflanzen auf. Ein Schmetterling. Dann noch einer.' },
      { k: 'talk', npc: 'fatima', hint: 'Sprich mit Fatima', say: ['Sieh nur! Hoffnung ist kein Gefühl, Noor. Hoffnung ist eine Tätigkeit.', 'Wir pflanzen jetzt Sorten, die Hitze vertragen. Und sammeln Regenwasser. Anpassen heißt nicht aufgeben.'] },
    ], reward: { lux: 60, restore: 'gruen' }, outro: 'Grün kehrt in die Gärten zurück: Blüten, Bienen, Schatten.', lesson: 'Hoffnung ist keine Stimmung, sondern eine Tätigkeit.' },

  { id: 'gruen-b', title: 'Baumpaten', color: 'gruen', main: false, giver: 'pol', needs: ['prolog'],
    intro: 'Imker Pol braucht mehr Bäume für seine Bienen.',
    steps: [
      { k: 'talk', npc: 'pol', hint: 'Sprich mit Pol', say: ['Meine Bienen fliegen immer weiter, um Blüten zu finden. Linden, Kastanien, Obstbäume – davon brauchen wir mehr.', 'Ich habe Pflanzstellen markiert. Kauf Setzlinge im Saatgutladen und pflanz sie. Fünf Stück wären ein Anfang.'] },
      { k: 'buy', item: 'setzling', n: 5, shop: 'saatgut', hint: 'Kauf 5 Setzlinge im Saatgutladen' },
      { k: 'collect', tag: 'pflanzstelle', n: 5, spots: [S(-262, 96), S(-150, 150), S(-282, 170), S(-140, 80), S(-238, 212)], hint: 'Pflanze an den 5 markierten Stellen (je 1 Setzling)' },
      { k: 'talk', npc: 'pol', hint: 'Sprich mit Pol', say: ['Fünf neue Bäume! In zehn Jahren summt es hier wie im Paradies.', 'Hier, ein Glas Stadthonig. Schmeckt nach Linde und ein bisschen nach Zukunft.'] },
    ], reward: { lux: 80, item: 'honig' }, outro: 'Fünf junge Bäume wachsen in den Gärten.', lesson: 'Wer einen Baum pflanzt, glaubt an morgen.' },

  // ---------------- BLAU: Grund ----------------
  { id: 'blau-a', title: 'Wenn der Fluss steigt', color: 'blau', main: true, giver: 'nadia', needs: ['prolog'],
    intro: 'Starkregen ist angesagt. Die Leute im Grund erinnern sich an 2021.',
    steps: [
      { k: 'talk', npc: 'nadia', hint: 'Sprich mit Nadia am Fluss', say: ['Unwetterwarnung. Viele Leute hier haben 2021 alles verloren. Seitdem kriegen sie bei jedem Regen Panik.', 'Diesmal sind wir vorbereitet: Im Depot im Süden liegen Sandsäcke. Mit dem Auto bist du am schnellsten.'] },
      { k: 'goto', at: 'depot', r: 9, car: true, give: 'sandsaecke', hint: 'Fahr zum Depot im Süden und lade Sandsäcke', say: 'Helfende laden Sandsäcke in deinen Kofferraum. Schnell!' },
      { k: 'goto', at: 'nadia', r: 10, car: true, time: 90, take: 'sandsaecke', hint: 'Bring die Sandsäcke in 90 Sekunden zu Nadia', say: 'Freiwillige bilden eine Kette und bauen einen Damm aus Sandsäcken.' },
      { k: 'pulse', color: 'blau', at: 'nadia', r: 14, hint: 'Beruhige die Menschen am Ufer mit einem blauen Puls', say: 'Das Wasser steigt – und bleibt einen halben Meter unter dem Damm. Die Leute atmen auf.' },
      { k: 'talk', npc: 'nadia', hint: 'Sprich mit Nadia', say: ['Geschafft. Wasser ist wie Angst: Man kann es nicht wegwünschen. Aber man kann Dämme bauen. Gemeinsam.', 'Frühwarnung, Rückhaltebecken, Nachbarn mit Schaufeln. Wir sind heute viel besser vorbereitet als damals.'] },
    ], reward: { lux: 70, restore: 'blau' }, outro: 'Blau kehrt in den Grund zurück: Der Fluss glitzert, ruhig und klar.', lesson: 'Angst lähmt, Vorbereitung beruhigt.' },

  { id: 'blau-b', title: 'Plastik im Fluss', color: 'blau', main: false, giver: 'marc', needs: ['prolog'],
    intro: 'Angler Marc ärgert sich über Plastik im Fluss.',
    steps: [
      { k: 'talk', npc: 'marc', hint: 'Sprich mit Marc am Ufer', say: ['Die Forellen kommen zurück – aber nach dem Hochwasser hängt überall Plastik im Schilf.', 'Sammelst du mit? Jedes Teil, das wir rausholen, landet nicht im Meer.'] },
      { k: 'collect', tag: 'muell', n: 6, spots: [S(-30, -10), S(-4, 70), S(-36, -120), S(14, 130), S(-30, -190), S(10, 180)], hint: 'Sammle 6 Plastikteile am Flussufer' },
      { k: 'talk', npc: 'marc', hint: 'Sprich mit Marc', say: ['Super! Das sieht man sofort – das Wasser ist klarer.', 'Weißt du, warum ich angle? Nicht wegen der Fische. Wegen der Ruhe. Blau eben.'] },
    ], reward: { lux: 70 }, outro: 'Der Fluss ist sichtbar klarer.', lesson: 'Kleine Hände, großer Fluss – es summiert sich.' },

  // ---------------- LILA: Qasr ----------------
  { id: 'lila-a', title: 'Das verlorene Lied', color: 'lila', main: true, giver: 'elias', needs: ['prolog'],
    intro: 'Ein Musiker hat auf der Flucht alles verloren – außer seiner Musik. Fast.',
    steps: [
      { k: 'talk', npc: 'elias', hint: 'Sprich mit Elias in der Altstadt', say: ['Ich habe meine Stadt verlassen, als die Bomben kamen. Ich habe nur zwei Dinge mitgenommen: meine Tochter und meine Oud.', 'Bei der Ankunft wurde das Gepäck sortiert. Die Oud kam ins Fundbüro in den alten Kasematten unter der Altstadt. Seitdem suche ich.', 'Man sagt, die Kasematten bewahren Erinnerungen. Mit Lila – der Farbe der Fantasie – sieht man sie vielleicht.'] },
      { k: 'pulse', color: 'lila', at: 'casemates', r: 14, hint: 'Sende an den Kasematten (unter der Altstadtmauer, Talseite) einen lila Puls', say: 'Schemen erscheinen: Menschen, die hier vor 80 Jahren Schutz suchten. Und zwischen ihnen glänzt etwas.' },
      { k: 'collect', tag: 'oud', n: 1, spots: [S(52, 154)], hint: 'Hol die Oud aus den Kasematten' },
      { k: 'talk', npc: 'elias', take: 'oud', hint: 'Bring Elias seine Oud', say: ['(Er hält sie lange, ohne zu sprechen.)', 'Diese Kasematten haben schon einmal Menschen beschützt, die vor einem Krieg geflohen sind. Jetzt beschützen sie meine Musik.', 'Heute Abend spiele ich auf dem Platz. Ein Lied aus meiner Stadt – und eines, das ich hier gelernt habe: „Mir wëlle bleiwe wat mir sinn.“'] },
    ], reward: { lux: 70, restore: 'lila' }, outro: 'Lila kehrt in die Altstadt zurück: Kuppeln schimmern, Musik klingt durch die Gassen.', lesson: 'Heimat ist kein Ort allein. Heimat ist, wo man gehört wird.' },

  { id: 'lila-b', title: 'Zwei Nachbarn', color: 'lila', main: false, giver: 'schmit', needs: ['prolog'],
    intro: 'Frau Schmit und Herr Nasser reden seit einem Streit im Internet nicht mehr.',
    steps: [
      { k: 'talk', npc: 'schmit', hint: 'Sprich mit Frau Schmit (Blau schafft Vertrauen)', need: { outfit: 'blau', pulse: 'blau' }, fail: 'Ich will nicht darüber reden. (Sie ist gereizt. Blaue Kleidung oder ein blauer Puls könnten Vertrauen schaffen.)',
        say: ['Herr Nasser hat unter meinen Beitrag geschrieben, ich hätte keine Ahnung. Vor allen Leuten!', 'Dabei hat er mir jahrelang die Blumen gegossen, wenn ich im Urlaub war … Ach. Er redet ja eh nicht mehr mit mir.'] },
      { k: 'talk', npc: 'nasser', hint: 'Sprich mit Herrn Nasser', need: { outfit: 'blau', pulse: 'blau' }, fail: 'Wenn sie dich schickt, kannst du gleich wieder gehen. (Auch er braucht Ruhe – Blau.)',
        say: ['Sie hat zuerst geschrieben, Leute wie ich würden das Land kaputtmachen. Was soll ich darauf sagen?', '… Sie hat das wirklich über ihre Blumen gesagt? Ich vermisse unsere Gespräche über den Zaun. Im Internet war sie eine Fremde. Am Zaun war sie meine Nachbarin.'] },
      { k: 'goto', at: 'cafeTable', r: 6, hint: 'Geh zum Café in der Altstadt, wo beide warten', say: 'Frau Schmit und Herr Nasser sitzen sich gegenüber. Erst schweigen sie. Dann lachen sie über etwas mit Tomaten.' },
    ], reward: { lux: 90 }, outro: 'Zwei Nachbarn teilen sich wieder Kaffee – und Tomatenpflanzen.', lesson: 'Online werden Menschen zu Meinungen. Offline wieder zu Nachbarn.' },

  // ---------------- Finale ----------------
  { id: 'finale', title: 'Das Fest der Farben', color: 'weiss', main: true, giver: 'ama', needs: ['rot-a', 'orange-a', 'gelb-a', 'gruen-a', 'blau-a', 'lila-a'],
    intro: 'Alle sechs Farben sind zurück. Ama ruft zum Fest.',
    steps: [
      { k: 'talk', npc: 'ama', hint: 'Sprich mit Ama auf dem Platz der Farben', say: [
        'Noor. Sieh dich um. Die Stadt leuchtet wieder.',
        'Die Krisen sind nicht verschwunden. Preise, Hitze, Hochwasser, Kriege, Lügen – das alles gibt es noch.',
        'Aber die Menschen haben sich wieder gesehen. Und wer gesehen wird, verliert nicht so leicht seine Farbe.',
        'Heute Abend feiern wir. Elias spielt, Karim kocht, Bomi Léonie hat Ben mitgebracht. Sende einen Puls am Prisma – mit allem, was du gelernt hast.'] },
      { k: 'pulse', color: 'lila', at: 'hub', r: 16, hint: 'Sende am Prisma einen Puls (beliebige Farbe)', say: 'Das Prisma fängt deinen Puls auf und wirft ihn tausendfach zurück. Feuerwerk in allen Farben.' },
    ], reward: { lux: 200 }, outro: 'Das Fest der Farben. Qasrbourg leuchtet.', lesson: 'Die Welt ist nicht nur grau. Sie ist so bunt, wie wir einander begegnen.' },
];
export const questById = (id: string) => QUESTS.find(q => q.id === id)!;

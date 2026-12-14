# Quellen und Lizenzen

| Inhalt | Quelle | Lizenz |
|---|---|---|
| Kartendaten Belval (Straßen, Gebäude, Flächen) | © OpenStreetMap-Mitwirkende | ODbL 1.0 |
| Echte 3D-Gebäude mit Fassaden- und Dachfotos (LOD 2.2, CityGML; aufbereitet mit tools/lux/import_lod2.py) | Administration du cadastre et de la topographie (ACT), Luxembourg – Bâtiments 3D 2023 („Base de données nationale des bâtiments 3D 2023“, [data.public.lu](https://data.public.lu/fr/datasets/base-de-donnees-nationale-des-batiments-3d-2023/)) | CC0 |
| Fassaden-Nahdetails: Detail-Atlas public/assets/tex/fassade_detail.webp (+ lo/) aus „painted_plaster_wall“ und „red_brick_03“ (Poly Haven) sowie „Concrete034“ (ambientCG), Glas-Raster selbst erzeugt (tools/fassaden/detail_atlas.py); Fassadenart und Wandfarbe je Gebäude aus den LOD2-Fassadenfotos (tools/fassaden/fassadenarten.py → public/data/lod2/fassaden.json) | [Poly Haven](https://polyhaven.com), [ambientCG](https://ambientcg.com), ACT Luxembourg (Bâtiments 3D 2023) | CC0 |
| Luftbild als Bodenfarbe und Lage-Referenz (tools/lux/import_ortho.py, WMS wms.geoportail.lu, Ebene ortho_2025) | Administration du cadastre et de la topographie (ACT), Luxembourg – Orthophoto officielle, édition été 2025 ([data.public.lu](https://data.public.lu/fr/datasets/orthophoto-officielle-du-grand-duche-de-luxembourg-edition-ete-2025/)) | CC0 |
| Haltestellen-Namen, Briefkästen, Ladesäulen (public/data/lux.json, erzeugt mit tools/osm/lux_extract.py) | © OpenStreetMap-Mitwirkende | ODbL 1.0 |
| Straßenschilder, Verkehrszeichen, Kennzeichen, Fahnen, Plakate (Team LUXEMBURG) – im Code gezeichnet, keine Fremdgrafik; Plakate erfunden, keine echten Marken | eigene Arbeit | – |
| Ortsfakten (Hochöfen, Massenoire, Rockhal, Uni, Gratis-ÖPNV) – nachgeschlagen, nur als Fakten verwendet; Schreibweise Lëtzebuergesch geprüft mit dem LOD | [lod.lu](https://lod.lu), Fond Belval, Rockhal, Uni Luxemburg | Fakten (nicht geschützt) |
| Orthophoto officielle 2025 (édition été) – Referenz für die Lage (Mess-Werkzeug tools/lux/vergleich.mjs), nicht im Spiel enthalten | ACT Luxembourg, [data.public.lu](https://data.public.lu/fr/datasets/orthophoto-officielle-du-grand-duche-de-luxembourg-edition-ete-2025/) / WMS geoportail.lu | CC0 |
| Gelände (Höhen) aus LiDAR 2024 MNT 50 cm; Brückenhöhen aus LiDAR 2024 MNS (tools/lux/gelaende.py, strassen.py) | ACT Luxembourg, [data.public.lu „Lidar 2024 – Relevé 3D“](https://data.public.lu/fr/datasets/lidar-2024-releve-3d-du-territoire-luxembourgeois/) | CC0 |
| Baumstandorte, -höhen, Kronenbreiten (public/data/trees.json, tools/lux/baeume.py) | ACT Luxembourg, [data.public.lu „LiDAR 2024 – Arbres“](https://data.public.lu/fr/datasets/lidar-2024-arbres/) | CC0 |
| Laternenstandorte aus der LiDAR-Punktwolke 2024 (public/data/masten.json, tools/lux/masten.py) | ACT Luxembourg, data.public.lu „Lidar 2024 – Relevé 3D“ | CC0 |
| Fahrbahnbreiten gemessen an Orthofoto 2025 + LiDAR-MNT 2024 (tools/lux/strassen.py) | ACT Luxembourg | CC0 |
| Texturen (Putz, Fassade, Ziegel, Rost, Dachziegel, Kies, Erde, Wellblech, Hausputz) | [Poly Haven](https://polyhaven.com) | CC0 |
| Buslinien und Haltestellen (public/data/bus.json, tools/osm/bus_routes.py), Parkhaus-Umrisse und -Rampen | © OpenStreetMap-Mitwirkende | ODbL 1.0 |
| Himmels-Panorama „kloofendal_48d_partly_cloudy_puresky“ | [Poly Haven](https://polyhaven.com) | CC0 |
| Texturen Asphalt (Asphalt025A), Gehweg-Betonstein (PavingStones108), Sichtbeton (Concrete034), Rasen (Grass004) | [ambientCG](https://ambientcg.com) | CC0 |
| Farbabstimmung der Böden nach dem offiziellen Orthofoto 2025 (nur Vorlage, nicht im Spiel enthalten) | [geoportail.lu / data.public.lu](https://data.public.lu) | CC0 |
| Himmel als vorgefilterte .env-Fassung (Handys) – aus demselben Panorama (tools/sky/make_env.js) | Poly Haven | CC0 |
| Modelle: Bank, Strauch, Pflanzkübel | [Poly Haven](https://polyhaven.com) | CC0 |
| Baum-Texturen (Blätter, Rinde) aus „Tree Small 02“ – zu Blätter-Wolken umgebaut (tools/trees/make_leaf_card.py) | [Poly Haven](https://polyhaven.com/a/tree_small_02) | CC0 |
| Straßenfotos von Belval als **Vorlage** (nicht im Spiel enthalten): Fassadenfarben, Fensterbänder, Laternen, Überwege | [Panoramax](https://panoramax.xyz) über [claude-streetview](https://github.com/Rehasher/claude-streetview) | CC-BY-SA 4.0 (Fotos) |
| Fotos der Hochöfen und Gebäude als **Vorlage** (nicht im Spiel enthalten), u. a. „Belval, Héichuewen A“ von GilPe | [Wikimedia Commons](https://commons.wikimedia.org) | CC BY-SA 4.0 / CC0 (Fotos) |
| Straßenfotos (Bahnhof, Rockhal, Hochöfen, Plätze, Maison du Savoir) als **Vorlage** (nicht im Spiel enthalten) | [Mapillary](https://www.mapillary.com) | CC-BY-SA 4.0 (Fotos) |
| Luxemburgische Stimmen | denZLS/luxembourgish-male/female-vits-tts (Zenter fir d'Lëtzebuerger Sprooch, LOD-Daten) | CC BY-NC 4.0 |
| Schrift „Anton“ (Titel Ladebildschirm, src/ui/fonts/anton-latin.woff2) – Copyright 2020 The Anton Project Authors, Lizenztext src/ui/fonts/OFL-Anton.txt | [Google Fonts](https://fonts.google.com/specimen/Anton) | SIL OFL 1.1 |
| Schrift „Oswald“ (Tipps/Ladeanzeige, src/ui/fonts/oswald-latin.woff2) – Copyright 2016 The Oswald Project Authors, Lizenztext src/ui/fonts/OFL-Oswald.txt | [Google Fonts](https://fonts.google.com/specimen/Oswald) | SIL OFL 1.1 |
| Ladebildschirm-Illustrationen (src/ui/loading/*.webp) – Bildschirmfotos aus dem eigenen Spiel, gemalt umgerechnet mit tools/ui/make_loading_art.py; keine fremden Bilder, Logos oder Schriften | eigene Arbeit | – |
| Engine | Babylon.js | Apache 2.0 |
| Physik | Havok für Babylon.js | MIT |

## Figuren und Fahrzeuge
- Fahrzeuge: eigene Modelle aus Code (src/vehicles/carmodels.ts) – die früheren Kenney-Spielzeugautos (CC0) werden nicht mehr verwendet
- **Blëtz** – eigenes Modell, vollständig im Code erzeugt (src/player/bletz_modell.ts: weiche Körperform aus Distanzfeldern + Surface Nets, Skelett, Flammen-Locken; src/player/bletz.ts: Material, Augen, Bewegung) – keine Fremdgrafik, kein Download. Verfahren nach frei beschriebenen Techniken (Surface Nets; Distanzfeld-Formeln „Round Cone“/„Ellipsoid“ und weiches Minimum nach I. Quilez, als Formeln nachprogrammiert)
- **Realistische Menschen und Bewegungen:** Microsoft Rocketbox Avatar Library (22 Figuren, Motion-Capture-Animationen) – MIT-Lizenz, © Microsoft, https://github.com/microsoft/Microsoft-Rocketbox (umgewandelt nach glTF, verkleinert)

## Studio-Werkzeuge (nur für die Entwicklung, nicht im Spiel)
Der Agenten-Aufbau und die Arbeitsabläufe in `.claude/` sind teilweise aus diesen Projekten übernommen und ins Deutsche
übertragen bzw. auf Babylon.js angepasst:

| Inhalt | Quelle | Lizenz |
|---|---|---|
| Studio-Ebenen, Abteilungen und Abläufe (Gate-Prüfung, Fehler-Triage, Spieltest-Bericht, Leistungsprofil, Schnelltest, Asset-Abnahme, Veröffentlichung) | [Claude Code Game Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) – © 2026 Donchitos | MIT |
| Skills systematisches Debuggen, Test zuerst, Verifikation vor Abschluss, parallele Agenten/Worktrees, Code-Review anfordern/empfangen, Branch abschließen | [superpowers](https://github.com/obra/superpowers) – © 2025 Jesse Vincent | MIT |

## Klänge (public/audio) – alle CC0 1.0 (gemeinfrei), Quelle Freesound
Echte Aufnahmen, zugeschnitten/normalisiert/kodiert mit `tools/audio/build_audio.py` (MP3 mono). Die Lizenz jeder Quelle wird
beim Bauen auf der Freesound-Seite geprüft (nur „Creative Commons 0“). Namensnennung ist bei CC0 nicht nötig, wir nennen sie trotzdem.

| Datei | Quelle (Freesound) | Lizenz |
|---|---|---|
| `public/audio/schritt_asphalt.mp3` | „footsteps shoes walk road asphalt hard.flac“ von kyles – https://freesound.org/s/637556/ | CC0 1.0 |
| `public/audio/schritt_gras.mp3` | „Hiking Boot Footsteps on Grass“ von Fission9 – https://freesound.org/s/521587/ | CC0 1.0 |
| `public/audio/schritt_kies.mp3` | „Footsteps Dirt Gravel“ von PotatokingXII – https://freesound.org/s/352870/ | CC0 1.0 |
| `public/audio/schritt_innen.mp3` | „Footsteps indoors wood floor.wav“ von jedg – https://freesound.org/s/505832/ | CC0 1.0 |
| `public/audio/sprung.mp3` | „Whoosh“ von qubodup – https://freesound.org/s/60013/ | CC0 1.0 |
| `public/audio/sprung.mp3` | „quick woosh“ von florianreichelt – https://freesound.org/s/683101/ | CC0 1.0 |
| `public/audio/landung.mp3` | „Body fall_02.wav“ von deleted_user_2104797 – https://freesound.org/s/346694/ | CC0 1.0 |
| `public/audio/landung.mp3` | „BODY FALL - V HVY - DIRT“ von leonelmail – https://freesound.org/s/504626/ | CC0 1.0 |
| `public/audio/bruellen.mp3` | „LION ROAR“ von Podcapocalipsis – https://freesound.org/s/559600/ | CC0 1.0 |
| `public/audio/bruellen_gross.mp3` | „Lion loud.mp3“ von Bidone – https://freesound.org/s/69570/ | CC0 1.0 |
| `public/audio/knurren.mp3` | „lion_growls.wav“ von stratcat322 – https://freesound.org/s/270383/ | CC0 1.0 |
| `public/audio/knurren.mp3` | „Angry tiger.wav“ von schots – https://freesound.org/s/439280/ | CC0 1.0 |
| `public/audio/knistern.mp3` | „Electricity crackling“ von ihitokage – https://freesound.org/s/187363/ | CC0 1.0 |
| `public/audio/blitz_zap.mp3` | „ELECTRIC_ZAP_001.wav“ von JoelAudio – https://freesound.org/s/136542/ | CC0 1.0 |
| `public/audio/blitz_zap.mp3` | „Electrical Shock (Zap).wav“ von BigKahuna360 – https://freesound.org/s/160421/ | CC0 1.0 |
| `public/audio/donner_nah.mp3` | „thunder crack.wav“ von cognito perceptu – https://freesound.org/s/347853/ | CC0 1.0 |
| `public/audio/donner_nah.mp3` | „Thunderclap“ von Fission9 – https://freesound.org/s/534023/ | CC0 1.0 |
| `public/audio/donner_nah.mp3` | „200817 Thunder, pretty close crack 4pm.flac“ von TRP – https://freesound.org/s/567945/ | CC0 1.0 |
| `public/audio/donner_fern.mp3` | „thunder.rumble.ogg“ von xUMR – https://freesound.org/s/486557/ | CC0 1.0 |
| `public/audio/donner_fern.mp3` | „Distant Thunder 4“ von Fission9 – https://freesound.org/s/581125/ | CC0 1.0 |
| `public/audio/treffer_zisch.mp3` | „Spark“ von elliott.klein – https://freesound.org/s/189630/ | CC0 1.0 |
| `public/audio/treffer_zisch.mp3` | „Electric zap.wav“ von michael_grinnell – https://freesound.org/s/512471/ | CC0 1.0 |
| `public/audio/treffer_zisch.mp3` | „Electricity Sound“ von NachtmahrTV – https://freesound.org/s/556717/ | CC0 1.0 |
| `public/audio/motor_klein_leer.mp3` | „Vehicle_Car_Peugeot_308_Idle_Exterior_Loop_Mono_02.wav“ von Nox_Sound – https://freesound.org/s/522225/ | CC0 1.0 |
| `public/audio/motor_klein_fahrt.mp3` | „Car driving ambience“ von priesjensen – https://freesound.org/s/495795/ | CC0 1.0 |
| `public/audio/motor_diesel_leer.mp3` | „engine idle van diesel exhaust CBC microwave truck side4 nearby.flac“ von kyles – https://freesound.org/s/453995/ | CC0 1.0 |
| `public/audio/motor_diesel_fahrt.mp3` | „Cold start of old diesel car“ von Mullumbimby – https://freesound.org/s/622829/ | CC0 1.0 |
| `public/audio/motor_sport_leer.mp3` | „Lambo idle and rev.mp3“ von cheesepuff – https://freesound.org/s/112075/ | CC0 1.0 |
| `public/audio/motor_sport_fahrt.mp3` | „Lambo idle and rev.mp3“ von cheesepuff – https://freesound.org/s/112075/ | CC0 1.0 |
| `public/audio/motor_bus.mp3` | „Bus Motor/Engine Sound Loop“ von qubodup – https://freesound.org/s/54909/ | CC0 1.0 |
| `public/audio/motor_lkw.mp3` | „Diesel Truck Idling Front.wav“ von ibirdfilm – https://freesound.org/s/128160/ | CC0 1.0 |
| `public/audio/motor_elektro.mp3` | „Electric Scooter Loop.WAV“ von pkri – https://freesound.org/s/587511/ | CC0 1.0 |
| `public/audio/hupe.mp3` | „car horn.wav“ von keweldog – https://freesound.org/s/182474/ | CC0 1.0 |
| `public/audio/hupe.mp3` | „Car Honking“ von MicktheMicGuy – https://freesound.org/s/434878/ | CC0 1.0 |
| `public/audio/reifen.mp3` | „Chrysler LHS tire squeal 04 (04-25-2009).wav“ von audible-edge – https://freesound.org/s/71739/ | CC0 1.0 |
| `public/audio/reifen_kurz.mp3` | „Tires Squeaking.aif“ von RutgerMuller – https://freesound.org/s/104026/ | CC0 1.0 |
| `public/audio/aufprall_leicht.mp3` | „Clank Car Crash Collision“ von qubodup – https://freesound.org/s/151624/ | CC0 1.0 |
| `public/audio/aufprall_leicht.mp3` | „Fast Collision“ von qubodup – https://freesound.org/s/332056/ | CC0 1.0 |
| `public/audio/aufprall_schwer.mp3` | „Car Crash“ von squareal – https://freesound.org/s/237375/ | CC0 1.0 |
| `public/audio/aufprall_schwer.mp3` | „Car Crash (with Glass)“ von magnuswaker – https://freesound.org/s/592388/ | CC0 1.0 |
| `public/audio/glas.mp3` | „Glass Break“ von avrahamy – https://freesound.org/s/141563/ | CC0 1.0 |
| `public/audio/explosion.mp3` | „Explosion_01.wav“ von tommccann – https://freesound.org/s/235968/ | CC0 1.0 |
| `public/audio/explosion.mp3` | „BOOMING PUNCHY EXPLOSION - close, big SCHOEPS MK41.wav“ von misosound – https://freesound.org/s/251759/ | CC0 1.0 |
| `public/audio/tuer_auf.mp3` | „opening_Car_door.wav“ von rnl – https://freesound.org/s/335102/ | CC0 1.0 |
| `public/audio/tuer_auf.mp3` | „Car Door Handle.wav“ von RutgerMuller – https://freesound.org/s/50697/ | CC0 1.0 |
| `public/audio/tuer_zu.mp3` | „car door close.wav“ von monotraum – https://freesound.org/s/208695/ | CC0 1.0 |
| `public/audio/sirene.mp3` | „Martinshorn (Siren) 2“ von TitanKaempfer – https://freesound.org/s/811916/ | CC0 1.0 |
| `public/audio/sirene_vorbei.mp3` | „German Police Car“ von Breviceps – https://freesound.org/s/581381/ | CC0 1.0 |
| `public/audio/druckluft.mp3` | „air_brakes_loud_fade_out.wav“ von rabbydaw – https://freesound.org/s/504865/ | CC0 1.0 |
| `public/audio/druckluft.mp3` | „air brake sound effect“ von okpato123 – https://freesound.org/s/801435/ | CC0 1.0 |
| `public/audio/blinker.mp3` | „Turn signal“ von artemditkovsky – https://freesound.org/s/860718/ | CC0 1.0 |
| `public/audio/stadt_ruhig.mp3` | „citystreet3.wav“ von moxobna – https://freesound.org/s/36734/ | CC0 1.0 |
| `public/audio/stadt_dicht.mp3` | „Paris_traffic.wav“ von lupalenzuela – https://freesound.org/s/512142/ | CC0 1.0 |
| `public/audio/voegel.mp3` | „bird chirps5.wav“ von keweldog – https://freesound.org/s/184870/ | CC0 1.0 |
| `public/audio/grillen.mp3` | „crickets“ von FreethinkerAnon – https://freesound.org/s/129678/ | CC0 1.0 |
| `public/audio/wind.mp3` | „wind.ogg“ von sleepCircle – https://freesound.org/s/22331/ | CC0 1.0 |
| `public/audio/stimmen_platz.mp3` | „Busy Room Ambience / People talking in background #2“ von Breviceps – https://freesound.org/s/465699/ | CC0 1.0 |
| `public/audio/cafe_innen.mp3` | „People talking at cafe ambience“ von priesjensen – https://freesound.org/s/482990/ | CC0 1.0 |
| `public/audio/regen.mp3` | „Light Rain“ von soundrecorder7 – https://freesound.org/s/167034/ | CC0 1.0 |
| `public/audio/zug_vorbei.mp3` | „Commuter train passing.mp3“ von PirateScottie – https://freesound.org/s/608267/ | CC0 1.0 |
| `public/audio/zug_bremsen.mp3` | „Braking Train.WAV“ von jonsept – https://freesound.org/s/449912/ | CC0 1.0 |
| `public/audio/ausruf.mp3` | „Gasp.wav“ von Dvideoguy – https://freesound.org/s/207779/ | CC0 1.0 |
| `public/audio/ausruf.mp3` | „Gasp.“ von bacruz666 – https://freesound.org/s/341908/ | CC0 1.0 |
| `public/audio/ausruf.mp3` | „Vocal Man Hit 'Ohhh'.aif“ von RutgerMuller – https://freesound.org/s/50924/ | CC0 1.0 |
| `public/audio/schrei.mp3` | „Girl_Scream_Short.wav“ von tcrocker68 – https://freesound.org/s/235590/ | CC0 1.0 |
| `public/audio/menge_schreck.mp3` | „Crowd shock.wav“ von deleted_user_2104797 – https://freesound.org/s/324898/ | CC0 1.0 |
| `public/audio/umfallen.mp3` | „Body fall_02.wav“ von deleted_user_2104797 – https://freesound.org/s/346694/ | CC0 1.0 |
| `public/audio/umfallen.mp3` | „BODY FALL - V HVY - DIRT“ von leonelmail – https://freesound.org/s/504626/ | CC0 1.0 |
| `public/audio/klick.mp3` | „menu click“ von Leszek_Szary – https://freesound.org/s/146721/ | CC0 1.0 |
| `public/audio/klick.mp3` | „Videogame Menu BUTTON CLICK“ von Christopherderp – https://freesound.org/s/342200/ | CC0 1.0 |
| `public/audio/erfolg.mp3` | „Success Jingle“ von Kastenfrosch – https://freesound.org/s/521949/ | CC0 1.0 |
| `public/audio/fahndung.mp3` | „aircraftalarm.wav“ von guitarguy1985 – https://freesound.org/s/57806/ | CC0 1.0 |

#!/usr/bin/env python3
"""
Klänge für Lëtz Adventures bauen: echte Aufnahmen (nur CC0, Freesound) zuschneiden, normalisieren, als MP3 kodieren.

Aufruf:  python3 tools/audio/build_audio.py [--cache DIR]
  - lädt fehlende Quellen (Vorschau-MP3 von Freesound, ohne Anmeldung) in den Zwischenspeicher (Standard: ~/.cache/letz-audio)
  - prüft je Quelle auf der Freesound-Seite, dass die Lizenz „Creative Commons 0“ ist (sonst Abbruch)
  - schreibt public/audio/<name>.mp3, src/fx/audio/manifest.gen.ts (Abschnitte, Schleifenpunkte) und
    tools/audio/credits.md (Quelle/Autor/Lizenz je Datei, für CREDITS.md)

Benötigt: ffmpeg (libmp3lame), Python 3 mit numpy.
Format: MP3 mono (läuft in Chrome, Samsung Internet, Firefox, Safari). Effekte 44,1 kHz/64 kbit/s,
Schleifen und Atmosphären 32 kHz/48 kbit/s.

Varianten eines Namens liegen hintereinander in EINER Datei (0,3 s Stille dazwischen), das Spiel kennt die Abschnitte aus
dem Manifest. Schleifen sind nahtlos überblendet und an beiden Enden mit Inhalt aus der Schleife selbst aufgefüllt
(PAD) – so stimmt die Naht auch dann, wenn ein Decoder den Anfang um einige Millisekunden verschiebt.
"""
import html, json, os, re, subprocess, sys, urllib.request, urllib.parse, argparse
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'audio')
UA = {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) letz-audio-build'}
GAP, PAD = 0.3, 0.12

# ---------------------------------------------------------------------------------------------------------------
# Quellen: Freesound-ID → (Autor, Titel)   – Lizenz wird beim Laden geprüft
# Klänge: name → dict(v=[Varianten], loop=bool, sr, br, rms=Ziel-dBFS, hp/lp=Filter)
#   Variante: (id, start, dauer)  oder  ('steps', id, anzahl, von, bis, länge)  (Schritte automatisch ausschneiden)
# ---------------------------------------------------------------------------------------------------------------
FX = dict(sr=44100, br='64k')
LOOP = dict(sr=32000, br='48k', loop=True)
SOUNDS = {
    # ---- Blëtz ----
    'schritt_asphalt': dict(v=[('steps', 637556, 6, 1.2, 9.0, 0.28)], rms=-16, hp=90, **FX),
    'schritt_gras':    dict(v=[('steps', 521587, 6, 0.0, 4.4, 0.34)], rms=-18, hp=90, **FX),
    'schritt_kies':    dict(v=[('steps', 352870, 6, 4.0, 19.0, 0.34)], rms=-17, hp=90, **FX),
    'schritt_innen':   dict(v=[('steps', 505832, 6, 1.2, 10.0, 0.24)], rms=-17, hp=90, **FX),
    'sprung':          dict(v=[(60013, 0.0, 0.42), (683101, 0.12, 0.9)], rms=-16, **FX),
    'landung':         dict(v=[(504626, 0.05, 1.25), (346694, 0.4, 0.9)], rms=-13, **FX),
    'bruellen':        dict(v=[(559600, 0.30, 2.7), (559600, 4.95, 2.7), (559600, 8.45, 2.5), (559600, 11.35, 2.65)], rms=-12, hp=50, **FX),
    'bruellen_gross':  dict(v=[(69570, 11.85, 5.9)], rms=-12, hp=50, **FX),
    'knurren':         dict(v=[(270383, 0.40, 1.8), (270383, 3.35, 1.2), (439280, 0.10, 2.6)], rms=-14, hp=50, **FX),
    'knistern':        dict(v=[(187363, 0.5, 6.0)], rms=-20, hp=400, **LOOP),
    'blitz_zap':       dict(v=[(160421, 0.0, 3.0), (136542, 0.0, 0.75)], rms=-13, **FX),
    'donner_nah':      dict(v=[(347853, 0.6, 5.5), (567945, 1.5, 6.0), (534023, 0.5, 6.0)], rms=-12, **FX),
    'donner_fern':     dict(v=[(581125, 3.4, 7.5), (486557, 1.8, 10.0)], rms=-15, **FX),
    'treffer_zisch':   dict(v=[(512471, 0.0, 0.22), (189630, 0.0, 0.22), (556717, 0.1, 1.0)], rms=-15, **FX),
    # ---- Fahrzeuge (Schleifen: _leer = Leerlauf ≈ 850/min, _fahrt = unter Last ≈ 1800/min) ----
    'motor_klein_leer':  dict(v=[(522225, 5.0, 4.0)], rms=-18, hp=30, **LOOP),
    'motor_klein_fahrt': dict(v=[(495795, 2.0, 5.0)], rms=-18, hp=30, **LOOP),
    'motor_diesel_leer': dict(v=[(453995, 10.0, 4.0)], rms=-18, hp=30, **LOOP),
    'motor_diesel_fahrt': dict(v=[(622829, 7.0, 4.5)], rms=-18, hp=30, **LOOP),
    'motor_sport_leer':  dict(v=[(112075, 12.5, 3.5)], rms=-18, hp=30, **LOOP),
    'motor_sport_fahrt': dict(v=[(112075, 18.0, 5.0)], rms=-18, hp=30, **LOOP),
    'motor_bus':         dict(v=[(54909, 0.0, 6.0)], rms=-18, hp=30, **LOOP),
    'motor_lkw':         dict(v=[(128160, 5.0, 5.0)], rms=-18, hp=30, **LOOP),
    'motor_elektro':     dict(v=[(587511, 2.0, 5.0)], rms=-20, hp=120, **LOOP),
    'hupe':            dict(v=[(182474, 0.50, 1.2), (434878, 0.0, 0.5), (434878, 0.0, 0.92)], rms=-14, **FX),
    'reifen':          dict(v=[(71739, 3.0, 6.0)], rms=-16, **LOOP),
    'reifen_kurz':     dict(v=[(104026, 0.0, 1.5)], rms=-15, **FX),
    'aufprall_leicht': dict(v=[(151624, 0.0, 0.45), (332056, 0.0, 0.3)], rms=-13, **FX),
    'aufprall_schwer': dict(v=[(237375, 0.0, 3.3), (592388, 0.0, 2.2)], rms=-12, **FX),
    'glas':            dict(v=[(141563, 0.15, 1.6)], rms=-14, **FX),
    'explosion':       dict(v=[(235968, 0.3, 5.6), (251759, 0.0, 2.8)], rms=-11, **FX),
    'tuer_auf':        dict(v=[(50697, 0.0, 0.75), (335102, 0.0, 1.1)], rms=-16, **FX),
    'tuer_zu':         dict(v=[(208695, 0.1, 0.4)], rms=-14, **FX),
    'sirene':          dict(v=[('siren', 811916, 1.0)], rms=-16, **LOOP),
    'sirene_vorbei':   dict(v=[(581381, 0.0, 6.2)], rms=-14, **FX),
    'druckluft':       dict(v=[(801435, 0.9, 1.4), (504865, 0.0, 3.0)], rms=-15, **FX),
    'blinker':         dict(v=[(860718, 0.20, 0.14), (860718, 0.55, 0.14)], rms=-20, hp=300, **FX),
    # ---- Umgebung Belval ----
    'stadt_ruhig':     dict(v=[(36734, 60.0, 16.0)], rms=-22, **LOOP),
    'stadt_dicht':     dict(v=[(512142, 10.0, 16.0)], rms=-20, **LOOP),
    'voegel':          dict(v=[(184870, 0.5, 16.0)], rms=-24, hp=900, **LOOP),
    'grillen':         dict(v=[(129678, 0.5, 12.0)], rms=-24, hp=1500, **LOOP),
    'wind':            dict(v=[(22331, 4.0, 16.0)], rms=-22, **LOOP),
    'stimmen_platz':   dict(v=[(465699, 0.0, 14.0)], rms=-21, hp=120, **LOOP),
    'cafe_innen':      dict(v=[(482990, 20.0, 16.0)], rms=-21, hp=80, **LOOP),
    'regen':           dict(v=[(167034, 1.0, 12.0)], rms=-22, **LOOP),
    'zug_vorbei':      dict(v=[(608267, 0.8, 13.5)], rms=-14, sr=32000, br='56k'),
    'zug_bremsen':     dict(v=[(449912, 22.0, 22.0)], rms=-16, sr=32000, br='56k'),
    # ---- Menschen ----
    'ausruf':          dict(v=[(341908, 0.30, 0.5), (207779, 0.0, 1.3), (50924, 0.0, 0.4)], rms=-15, **FX),
    'schrei':          dict(v=[(235590, 0.2, 2.1)], rms=-16, **FX),
    'menge_schreck':   dict(v=[(324898, 0.7, 2.6)], rms=-16, **FX),
    'umfallen':        dict(v=[(346694, 0.4, 0.9), (504626, 0.05, 1.25)], rms=-14, **FX),
    # ---- Oberfläche ----
    'klick':           dict(v=[(342200, 0.0, 0.12), (146721, 0.0, 0.1)], rms=-18, **FX),
    'erfolg':          dict(v=[(521949, 0.0, 2.9)], rms=-15, **FX),
    'fahndung':        dict(v=[(57806, 0.1, 0.95)], rms=-17, **FX),
}

# ---------------------------------------------------------------------------------------------------------------
def fetch(i, cache, meta):
    """Quelle laden (falls fehlt) und CC0-Lizenz auf der Freesound-Seite prüfen"""
    p = os.path.join(cache, f'{i}.mp3'); key = str(i)
    if key in meta and os.path.exists(p): return p
    r = urllib.request.urlopen(urllib.request.Request(f'https://freesound.org/s/{i}/', headers=UA), timeout=60)
    s = r.read().decode('utf-8', 'replace')
    lic = re.search(r'license text" href="https?://(creativecommons\.org/[^"]+)"', s)
    if not lic or lic.group(1) != 'creativecommons.org/publicdomain/zero/1.0/':
        sys.exit(f'Freesound {i}: Lizenz nicht CC0 ({lic.group(1) if lic else "?"}) – Abbruch')
    mp3 = re.search(r'data-mp3="([^"]+)"', s).group(1).replace('-lq.', '-hq.')
    user = urllib.parse.unquote(re.search(r'/people/([^/]+)/sounds/', r.geturl()).group(1))
    title = re.search(r'data-title="([^"]+)"', s).group(1)
    open(p, 'wb').write(urllib.request.urlopen(urllib.request.Request(mp3, headers=UA), timeout=120).read())
    meta[key] = dict(user=user, title=title, url=f'https://freesound.org/s/{i}/', license='CC0 1.0')
    return p

def load(path, sr, spec=None):
    """dekodieren (mono, Abtastrate sr), Hoch-/Tiefpass aus spec (hp/lp in Hz) gleich mit ffmpeg"""
    af = [f'highpass=f={spec["hp"]}:poles=2,highpass=f={spec["hp"]}:poles=2'] if spec and spec.get('hp') else []
    af += [f'lowpass=f={spec["lp"]}:poles=2'] if spec and spec.get('lp') else []
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path, '-ac', '1', '-ar', str(sr)] + (['-af', ','.join(af)] if af else []) + ['-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def fade(x, sr, fi=0.004, fo=0.02):
    n1, n2 = min(len(x), int(sr * fi)), min(len(x), int(sr * fo))
    if n1: x[:n1] *= np.linspace(0, 1, n1)
    if n2: x[-n2:] *= np.linspace(1, 0, n2) ** 2
    return x

def rms_db(x, sr, win=0.4):
    """Pegel des lautesten Abschnitts (win Sekunden) – für Einzelklänge; Schleifen: ganzer Verlauf"""
    n = max(1, int(sr * win))
    if len(x) <= n: return 10 * np.log10(np.mean(x ** 2) + 1e-12)
    c = np.cumsum(np.concatenate([[0], x ** 2])); m = (c[n:] - c[:-n]) / n
    return 10 * np.log10(m.max() + 1e-12)

def level(x, sr, target, loop):
    cur = 10 * np.log10(np.mean(x ** 2) + 1e-12) if loop else rms_db(x, sr)
    g = 10 ** ((target - cur) / 20); pk = np.abs(x).max() * g
    if pk > 0.89: g *= 0.89 / pk  # Spitze ≤ -1 dBFS, keine Übersteuerung
    return x * g

def make_loop(x, sr, L):
    """x enthält L + Überblendung; Ergebnis: periodisch mit Länge L (gleichleistungs-Überblendung)"""
    n, X = int(sr * L), len(x) - int(sr * L)
    y = x[:n].copy(); t = np.linspace(0, np.pi / 2, X)
    y[:X] = x[:X] * np.sin(t) + x[n:n + X] * np.cos(t)
    return y

def find_steps(x, sr, n, a, b, length):
    """die n deutlichsten Einzelschritte zwischen a und b Sekunden (Beginn 15 ms vor dem Anstieg)"""
    hop = int(sr * 0.005); seg = x[int(a * sr):int(b * sr)]
    e = np.array([np.sqrt(np.mean(seg[i:i + hop] ** 2)) for i in range(0, len(seg) - hop, hop)])
    ed = 20 * np.log10(e + 1e-9); cand = []
    floor = np.percentile(ed, 30)
    i = 4
    while i < len(ed) - 4:
        if ed[i] - np.min(ed[i - 4:i]) > 9 and ed[i] > floor + 12:
            j = i + np.argmax(ed[i:i + 16]); cand.append((ed[j], i)); i += int(0.25 / 0.005)
        else: i += 1
    cand.sort(reverse=True); pick = sorted(c[1] for c in cand[:n])
    out = []
    for i in pick:
        s0 = int(a * sr) + i * hop - int(0.015 * sr); s0 = max(0, s0); out.append(fade(x[s0:s0 + int(length * sr)].copy(), sr, 0.003, length * 0.6))
    return out

def siren_cycle(x, sr):
    """Periode des Zweiklangs (Grundton-Wechsel) per Autokorrelation der Tonhöhen-Hüllkurve"""
    win = int(sr * 0.02); f = []
    for i in range(0, len(x) - win * 4, win):
        S = np.abs(np.fft.rfft(x[i:i + win * 4] * np.hanning(win * 4))); fr = np.fft.rfftfreq(win * 4, 1 / sr)
        m = (fr > 380) & (fr < 700); f.append(fr[m][np.argmax(S[m])])
    f = np.array(f) - np.mean(f); ac = np.correlate(f, f, 'full')[len(f) - 1:]
    lo = int(0.8 / 0.02); P = (lo + np.argmax(ac[lo:int(3.0 / 0.02)])) * 0.02
    return P

def encode(y, sr, br, path):
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(sr), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', br, path],
                   input=pcm, check=True)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--cache', default=os.path.expanduser('~/.cache/letz-audio')); ap.add_argument('--only')
    A = ap.parse_args(); os.makedirs(A.cache, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    mpath = os.path.join(A.cache, 'meta.json'); meta = json.load(open(mpath)) if os.path.exists(mpath) else {}
    manifest, used = {}, {}
    old = os.path.join(ROOT, 'src', 'fx', 'audio', 'manifest.gen.ts')
    if A.only and os.path.exists(old):
        manifest = json.loads(re.search(r'= (\{.*\});', open(old).read(), re.S).group(1))
    for name, spec in SOUNDS.items():
        if A.only and name not in A.only.split(','): continue
        sr, loop = spec['sr'], spec.get('loop', False); parts = []
        for v in spec['v']:
            if v[0] == 'steps':
                _, i, n, a, b, ln = v; x = load(fetch(i, A.cache, meta), sr, spec); used.setdefault(i, []).append(name)
                parts += find_steps(x, sr, n, a, b, ln)
            elif v[0] == 'siren':
                _, i, st = v; x = load(fetch(i, A.cache, meta), sr, spec); used.setdefault(i, []).append(name)
                P = siren_cycle(x[int(st * sr):int((st + 8) * sr)], sr); L = 2 * P; X = 0.25
                parts.append(x[int(st * sr):int((st + L + X) * sr)].copy()); spec['_L'] = L
            else:
                i, st, d = v; x = load(fetch(i, A.cache, meta), sr, spec); used.setdefault(i, []).append(name)
                X = min(0.4, d * 0.15) if loop else 0
                seg = x[int(st * sr):int((st + d + X) * sr)].copy()
                if not loop: seg = fade(seg, sr, 0.004, min(0.25, d * 0.3))
                parts.append(seg)
        if loop:
            p = parts[0]; L = spec.get('_L') or spec['v'][0][2]; X = 0.25 if spec.get('_L') else min(0.4, L * 0.15)
            if spec.get('_L'): L = spec['_L']
            y = make_loop(p, sr, L); y = level(y, sr, spec['rms'], True)
            np_ = int(PAD * sr); y = np.concatenate([y[-np_:], y, y[:np_]])
            n = len(y) / sr; manifest[name] = dict(f=f'{name}.mp3', v=[[0, round(n, 4)]], loop=[PAD, round(PAD + L, 5)])
        else:
            # gemeinsame Lautheit: jede Variante für sich auf Zielpegel
            parts = [level(p, sr, spec['rms'], False) for p in parts]; segs, t, chunks = [], 0.0, []
            for p in parts:
                chunks.append(np.zeros(int(GAP * sr))); t += GAP
                segs.append([round(t - 0.01, 4), round(len(p) / sr + 0.02, 4)]); chunks.append(p); t += len(p) / sr
            chunks.append(np.zeros(int(GAP * sr))); y = np.concatenate(chunks)
            manifest[name] = dict(f=f'{name}.mp3', v=segs)
        encode(y, sr, spec['br'], os.path.join(OUT, f'{name}.mp3'))
        manifest[name]['src'] = sorted({str(v[1] if isinstance(v[0], str) else v[0]) for v in spec['v']})
        print(f'{name:20} {len(manifest[name]["v"])} Var. {os.path.getsize(os.path.join(OUT, name + ".mp3")) // 1024:5} KB')
        json.dump(meta, open(mpath, 'w'), indent=1, ensure_ascii=False)
    with open(old, 'w') as f:
        f.write('// automatisch erzeugt von tools/audio/build_audio.py – nicht von Hand ändern\n'
                '// f = Datei unter public/audio, v = Varianten [Beginn s, Dauer s], loop = Schleife [Beginn s, Ende s], src = Freesound-IDs\n'
                'export const MANIFEST: Record<string, { f: string; v: number[][]; loop?: number[]; src: string[] }> = '
                + json.dumps(manifest, ensure_ascii=False, separators=(',', ':')) + ';\n')
    # Nachweis je Datei
    rows = []
    for name in SOUNDS:
        if name not in manifest: continue
        for i in manifest[name]['src']:
            m = meta[i]; rows.append(f'| `public/audio/{name}.mp3` | „{html.unescape(m["title"])}“ von {html.unescape(m["user"])} – {m["url"]} | CC0 1.0 |')
    open(os.path.join(ROOT, 'tools', 'audio', 'credits.md'), 'w').write('| Datei | Quelle (Freesound) | Lizenz |\n|---|---|---|\n' + '\n'.join(rows) + '\n')
    tot = sum(os.path.getsize(os.path.join(OUT, n)) for n in os.listdir(OUT) if n.endswith('.mp3'))
    print(f'gesamt {tot / 1e6:.2f} MB in {len(manifest)} Dateien')

if __name__ == '__main__': main()

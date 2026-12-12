#!/usr/bin/env python3
"""Prüft den Studio-Aufbau (.claude/agents, .claude/skills, .claude/docs): Frontmatter, Namen, Tools,
Leitungs-Beziehungen, Pods und Verweise auf Agenten/Skills/Pfade.  Aufruf: python3 .claude/scripts/pruefe_studio.py ."""
import re, sys, pathlib
try:
    import yaml
except ImportError:
    yaml = None

ROOT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
AG, SK = ROOT / ".claude/agents", ROOT / ".claude/skills"
fehler, hinweise = [], []
ERLAUBT_TOOLS = {"Read", "Glob", "Grep", "Write", "Edit", "Bash", "Agent", "WebSearch", "WebFetch"}


def frontmatter(p):
    t = p.read_text(encoding="utf-8")
    if not t.startswith("---\n"):
        fehler.append(f"{p}: kein Frontmatter"); return {}, t
    end = t.find("\n---\n", 4)
    if end < 0:
        fehler.append(f"{p}: Frontmatter nicht geschlossen"); return {}, t
    if yaml:  # echte YAML-Prüfung, wenn PyYAML vorhanden (z. B. ': ' in ungequoteter Beschreibung)
        try:
            yaml.safe_load(t[4:end])
        except Exception as e:
            fehler.append(f"{p}: Frontmatter ist kein gültiges YAML ({str(e).splitlines()[0]})")
    fm = {}
    for line in t[4:end].splitlines():
        m = re.match(r"^([a-z-]+):\s*(.*)$", line)
        if not m:
            fehler.append(f"{p}: Frontmatter-Zeile unlesbar: {line!r}"); continue
        v = m.group(2)
        if v.startswith('"'):
            if not (v.endswith('"') and len(v) >= 2) or '"' in v[1:-1]:
                fehler.append(f"{p}: Anführungszeichen in '{m.group(1)}' kaputt")
            v = v[1:-1]
        fm[m.group(1)] = v
    return fm, t[end + 5:]


agents = {}
for p in sorted(AG.glob("*.md")):
    if p.name == "README.md":
        continue
    fm, body = frontmatter(p)
    for k in ("name", "description", "tools"):
        if not fm.get(k):
            fehler.append(f"{p.name}: Feld '{k}' fehlt")
    if fm.get("name") != p.stem:
        fehler.append(f"{p.name}: name '{fm.get('name')}' passt nicht zum Dateinamen")
    tools = {t.strip() for t in fm.get("tools", "").split(",")}
    if tools - ERLAUBT_TOOLS:
        fehler.append(f"{p.name}: unbekannte Tools {tools - ERLAUBT_TOOLS}")
    agents[p.stem] = dict(fm=fm, body=body, tools=tools)

skills = {}
for d in sorted(SK.iterdir()):
    sp = d / "SKILL.md"
    if not sp.exists():
        fehler.append(f"Skill {d.name}: SKILL.md fehlt"); continue
    fm, body = frontmatter(sp)
    if fm.get("name") != d.name:
        fehler.append(f"Skill {d.name}: name '{fm.get('name')}' passt nicht zum Ordner")
    if not fm.get("description"):
        fehler.append(f"Skill {d.name}: description fehlt")
    if d.name != "device-performance" and "MIT" not in body[:800]:
        fehler.append(f"Skill {d.name}: Herkunft/Lizenz (MIT) fehlt am Anfang")
    skills[d.name] = body

# Leitungen: wer andere führt, braucht das Agent-Tool; Spezialisten haben es nicht
for n, a in agents.items():
    m = re.search(r"\*\*Führt:\*\* (.*)", a["body"])
    fuehrt = re.findall(r"`([a-z-]+)`", m.group(1)) if m else []
    if fuehrt and "Agent" not in a["tools"]:
        fehler.append(f"{n}: führt andere, aber ohne Agent-Tool")
    if not fuehrt and "Agent" in a["tools"] and "Ebene 3" in a["body"]:
        hinweise.append(f"{n}: Spezialist mit Agent-Tool")
    for f in fuehrt:
        if f not in agents:
            fehler.append(f"{n}: führt unbekannten Agenten {f}")
        elif f"berichtet an **{n}**" not in agents[f]["body"]:
            fehler.append(f"{n} führt {f}, aber {f} berichtet nicht an {n}")
    m = re.search(r"berichtet an \*\*([^*]+)\*\*", a["body"])
    if m and m.group(1) in agents:
        fm2 = re.search(r"\*\*Führt:\*\* (.*)", agents[m.group(1)]["body"])
        if not fm2 or f"`{n}`" not in fm2.group(1):
            fehler.append(f"{n} berichtet an {m.group(1)}, steht dort aber nicht unter 'Führt'")

# Verweise in allen Dokumenten prüfen
docs = list(AG.glob("*.md")) + list(SK.glob("*/SKILL.md")) + list((ROOT / ".claude/docs").glob("*.md")) + \
    list((ROOT / ".claude/produktion").glob("*.md")) + [ROOT / "CLAUDE.md", ROOT / "CREDITS.md"]
PFAD = re.compile(r"(?<![\w/.-])((?:src|server|tools|desktop|unreal|public|\.github|\.claude)/[\w./ÄÖÜäöüß-]*|(?:README|CREDITS|CLAUDE)\.md|package\.json|vite\.config\.ts|tsconfig\.json|index\.html)")
VORLAGE = re.compile(r"[<>*]|…|JJJJ")
for p in docs:
    t = p.read_text(encoding="utf-8")
    for m in PFAD.finditer(t):
        pfad = m.group(1).rstrip(".,;:)")
        rest = t[m.end():m.end() + 1]
        if rest in "<*" or VORLAGE.search(pfad):
            continue  # Vorlage wie gate-<datum>.md oder Glob
        if not (ROOT / pfad).exists():
            fehler.append(f"{p.relative_to(ROOT)}: Pfad existiert nicht: {pfad}")
    for name in set(re.findall(r"`([a-z]+(?:-[a-z]+)+)`", t)):
        if (name.endswith(("-leitung", "-direktion", "-programmierer", "-kuenstler", "-designer", "-ingenieur", "-tester", "-analyst"))
                or name in ("asset-pipeline", "welt-bauer", "tech-artist", "test-automatisierer", "dialog-und-stimmen", "autor-luxemburgisch")):
            if name not in agents:
                fehler.append(f"{p.relative_to(ROOT)}: unbekannter Agent `{name}`")
    ohne_herkunft = "\n".join(l for l in t.splitlines() if not l.startswith(">"))
    for name in re.findall(r"Skills? `([a-z-]+)`", ohne_herkunft):
        if name not in skills:
            fehler.append(f"{p.relative_to(ROOT)}: unbekannter Skill `{name}`")
    for name in re.findall(r"\*\*Skills:\*\* (.*)", t):
        for s in re.findall(r"`([a-z-]+)`", name):
            if s not in skills:
                fehler.append(f"{p.relative_to(ROOT)}: unbekannter Skill `{s}`")

# README: jeder Agent im Organigramm, Pods stimmen mit Agentendateien überein
readme = (AG / "README.md").read_text(encoding="utf-8")
for n in agents:
    if not re.search(rf"(?<![\w-]){re.escape(n)}(?![\w-])", readme.split("## Pods")[0]):
        fehler.append(f"README: {n} fehlt im Organigramm")
for zeile in re.findall(r"^\| \*\*([^*]+)\*\*.*?\| (★ .*?) \|$", readme, re.M):
    pod, besetzung = zeile
    for n in re.findall(r"[a-z]+(?:-[a-z]+)+", besetzung):
        if n not in agents:
            fehler.append(f"README Pod {pod}: unbekannter Agent {n}")
        elif pod.split(" (")[0] not in agents[n]["body"] and "alle Pods" not in agents[n]["body"]:
            fehler.append(f"Pod '{pod}' nennt {n}, aber {n}.md nennt den Pod nicht")
m = re.search(r"^(\d+) Agenten", readme, re.M)
if not m or int(m.group(1)) != len(agents):
    fehler.append(f"README nennt {m.group(1) if m else '?'} Agenten, vorhanden sind {len(agents)}")

print(f"{len(agents)} Agenten, {len(skills)} Skills geprüft")
for h in hinweise:
    print("Hinweis:", h)
for f in fehler:
    print("FEHLER:", f)
print("OK" if not fehler else f"{len(fehler)} Fehler")
sys.exit(1 if fehler else 0)

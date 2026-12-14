"""LOD2-Kacheln lesen (gleiches Format wie src/world/lod2.ts): je Seite Eckpunkte, UVs, Dreiecke, Gebäude-Läufe."""
import json, os, struct
import numpy as np


def lade_index(ordner):
    with open(os.path.join(ordner, 'index.json'), encoding='utf8') as f:
        return json.load(f)


def seiten(ordner, idx, t):
    """liefert je Atlas-Seite (Seitennummer, pos[n,3] relativ zur Gebäudebasis, uv[n,2], ind[m,3], runs[k,3])"""
    with open(os.path.join(ordner, f"t{t['i']}_{t['j']}.bin"), 'rb') as f:
        buf = f.read()
    assert buf[:4] == b'LOD2'
    o = 4; np_ = struct.unpack_from('<I', buf, o)[0]; o += 4; Q = idx['qpos']
    for p in range(np_):
        nv, ni, nr = struct.unpack_from('<III', buf, o); o += 12
        runs = np.frombuffer(buf, np.uint32, nr * 3, o).reshape(-1, 3); o += nr * 12
        q = np.frombuffer(buf, np.int16, nv * 3, o).reshape(-1, 3).astype(np.float64) * Q; o += nv * 6
        uq = np.frombuffer(buf, np.uint16, nv * 2, o).reshape(-1, 2) / 65535.0; o += nv * 4; o = (o + 3) & ~3
        big = nv > 65535
        ind = np.frombuffer(buf, np.uint32 if big else np.uint16, ni, o).reshape(-1, 3).astype(np.int64); o += ni * (4 if big else 2); o = (o + 3) & ~3
        pos = q.copy(); pos[:, 0] += t['cx']; pos[:, 2] += t['cz']
        yield p, pos, uq, ind, runs

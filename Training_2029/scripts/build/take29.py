"""Reconstruct film cameras from the distributed rig and authoritative timeline."""
import hashlib, json, subprocess, sys
from pathlib import Path
import numpy as np
import shots

ROOT = Path(__file__).resolve().parents[2]
BUILD = ROOT / 'scripts/build'
LIVE = ROOT / 'static/assets/live'
LEVELS = list(shots.SHOTS)

def digest(files):
    h = hashlib.sha256()
    for p in sorted(files):
        h.update(p.name.encode())
        h.update(p.read_bytes())
    return h.hexdigest()[:16]

def prepare(work, level):
    for folder in ('take', 'people', 'film'):
        (work / folder).mkdir(parents=True, exist_ok=True)
    key = digest([*ROOT.glob('static/js/**/*.js'), LIVE/'rigs.json', BUILD/'propdump.mjs'])
    stamp = work/'take'/f'{level}.stamp'
    if not stamp.exists() or stamp.read_text() != key:
        for actor, rig in json.loads((LIVE/'rigs.json').read_text()).items():
            (work/'people'/f'{actor}_rig.json').write_text(json.dumps(rig))
        subprocess.run(['node', BUILD/'propdump.mjs', work/'people', work/'take', level, '24'], check=True)
        stamp.write_text(key)
    return plan(work, level)

def plan(work, level):
    scene = shots.Level(work, level)
    rows = scene.frames()
    shots.tags(work, level, scene, rows)
    track = json.loads((work/'film'/f'{level}.json').read_text())
    old = json.loads((ROOT.parent/'Training_2028/static/film'/f'{level}.json').read_text())
    assert track['cuts'] == old['cuts'] and len(rows) == len(old['tags'])
    cameras = [[*o, *g, float(fov), shots.EV[name]] for _, name, o, g, fov in rows]
    (work/'film'/f'{level}.cameras').write_text(json.dumps(cameras))
    return scene, rows

if __name__ == '__main__':
    for name in sys.argv[2:] or LEVELS:
        prepare(Path(sys.argv[1]).resolve(), name)

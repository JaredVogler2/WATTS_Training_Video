"""Camera plan of the films: tripod positions round the hall, and which one watches what, when.

    python shots.py /opt/work preview level-1 [first last]   quick stills, one per shot
    python shots.py /opt/work plan                           → plates/plan.json, film/level-1.cams, tag tracks; finished plates that still cover their shots stay
    python shots.py /opt/work cams                           the last two again after a change of motion, for the same plates

Every camera stands still and pans, tilts and zooms, so the empty hall behind it can be path traced once.
A target is a fixed point, two points to drift between, a person to follow, two people to hold in the picture together, or a place and the person working there.
"""
import sys, json, os, subprocess, numpy as np
from scipy.ndimage import gaussian_filter1d
W, H, FPS, PRE = 1728, 972, 24, 6
CAM = dict(
    wide=(-8.4, 3.5, 15.9), nose=(-26.6, 2.3, 13.2), aisle=(-15.4, 1.52, 11.7), walk=(-17.3, 1.55, 12.6), kiosk=(-20.35, 1.66, 11.15), kioskf=(-23.25, 1.68, 10.75), over=(-14.95, 3.95, 3.75), side=(-13.55, 3.3, 3.45), sidel=(-15.75, 3.16, 3.55), crib=(-24.5, 1.66, 9.7), cribf=(-25.5, 1.62, 8.0), bench=(-15.2, 1.60, 8.9), benchw=(-15.2, 1.60, 8.9), benchf=(-19.5, 1.7, 5.75),
    standw=(-9.3, 1.55, 9.9), stand=(-11.35, 2.75, 7.5), rail=(-16.9, 2.95, 6.9), low=(-12.3, 1.15, 6.9), face=(-17.35, 3.12, 3.35), faceb=(-12.15, 3.10, 3.25), desk=(-8.75, 1.86, 12.0), deskf=(-5.35, 1.64, 12.65),
    start=(-12.6, 1.75, 15.9), front=(-24.7, 1.72, 7.3), leave=(-29.4, 1.8, 14.85))
# Stops of extra exposure for the shadier corners, held for the whole shot as a camera operator would.
EV = dict(cribf=.85, crib=.5, desk=.6, deskf=.65, bench=.7, benchf=.55, benchw=.6, aisle=.65, walk=.48, kiosk=.6, kioskf=.6, wide=.42, stand=.75, standw=.75, side=.75, sidel=.75, face=.75, faceb=.75, rail=.65, low=.6, over=.65, nose=.35, start=.6, front=.55, leave=.45)   # stops, shot by shot
# Lens opening in metres: what is nearer or farther than the person at work goes soft, most in the close shots.
LENS = dict(wide=.010, nose=.010, aisle=.013, walk=.012, standw=.014, stand=.016, rail=.018, low=.014, desk=.018, deskf=.018, kiosk=.018, kioskf=.020, crib=.018, cribf=.020, bench=.018, benchw=.016, benchf=.020, over=.018, side=.020, sidel=.020, face=.020, faceb=.020, start=.012, front=.014, leave=.012)
WORK = (-14.6, 2.84, 2.75)
F = lambda who, dy=-.35, dx=0: ('follow', who, dy, dx)
P = lambda a, b, u0=.5, u1=.5, dy=-.35: ('pair', a, b, u0, u1, dy)
N = lambda p, who='red', u=.5, dy=-.3: ('near', p, who, u, dy)
SHOTS = {
 'level-1': [
  (0, 6.2, 'wide', [(-19.5, 1.9, 7.6), (-19.0, 2.1, 6.6)], 39, 36), (6.2, 15.5, 'kioskf', [(-21.98, 1.47, 9.42)], 34, 31), (15.5, 26.2, 'kiosk', [(-22.15, 1.42, 9.45)], 38, 35), (26.2, 36, 'crib', F('red', -.3), 40, 38), (36, 47.42, 'cribf', N((-27.2, 1.38, 7.4), u=.6, dy=-.2), 42, 41), (47.42, 55, 'benchw', F('red'), 38, 36), (55, 65, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (65, 74.9, 'benchf', [(-17.6, 1.17, 6.5)], 38, 35),
  (74.9, 79, 'benchw', F('red'), 36, 37), (79, 88, 'standw', F('red'), 34, 32), (88, 98, 'stand', [(-14.9, 2.42, 2.9)], 34, 31), (98, 107.5, 'side', [(-14.8, 2.86, 2.8), (-14.68, 2.86, 2.8)], 34, 31), (107.5, 118.8, 'face', [(-15.0, 2.94, 2.95)], 34, 31), (118.8, 128, 'side', [(-14.85, 2.86, 2.8), (-14.8, 2.86, 2.8)], 33, 30), (128, 139, 'rail', [(-14.95, 2.6, 2.9), (-14.8, 2.6, 2.9)], 27, 25), (139, 150.5, 'faceb', [(-14.7, 2.92, 2.9)], 34, 30),
  (150.5, 161.5, 'walk', F('red'), 42, 38), (161.5, 170.3, 'kiosk', [(-22.15, 1.42, 9.45), (-21.9, 1.42, 9.3)], 36, 35), (170.3, 187.5, 'aisle', P('red', 'qa', .15, .5, -.5), 39.5, 39.5), (187.5, 196.5, 'standw', P('red', 'qa', .5, .64), 34, 30.5), (196.5, 205.5, 'stand', [(-14.2, 2.45, 2.95)], 33, 31), (205.5, 214.4, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (214.4, 219, 'stand', [(-14.5, 2.45, 2.95)], 34.5, 33),
  (219, 226, 'side', [(-14.85, 2.86, 2.8), (-14.75, 2.86, 2.8)], 33, 30), (226, 234, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (234, 239.6, 'sidel', [(-14.6, 2.86, 2.8), (-14.54, 2.86, 2.8)], 34, 31.6), (239.6, 243.4, 'stand', [(-14.35, 2.45, 2.95)], 34, 33), (243.4, 255, 'deskf', [(-6.8, 1.38, 10.45)], 34, 31), (255, 270, 'wide', [(-16.4, 2.5, 3.8), (-14.6, 2.3, 4.6)], 30, 33), (270, 286, 'low', [(-14.3, 2.35, 3.0), (-14.1, 2.4, 3.0)], 36, 32), (286, 299.4, 'nose', [(-17.5, 2.9, 4.0), (-16.5, 2.8, 4.0)], 42, 39),
  (299.4, 312.5, 'front', F('red'), 33, 42), (312.5, 318.9, 'kioskf', [(-21.98, 1.47, 9.42)], 34, 32), (318.9, 333.6, 'walk', F('red', -.35, .08), 39, 38), (333.6, 342.5, 'standw', P('red', 'qa', .5, .64), 34, 30.5), (342.5, 351.5, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (351.5, 360.5, 'rail', [(-14.3, 2.55, 2.95), (-14.2, 2.55, 2.95)], 30, 28), (360.5, 371.5, 'walk', F('red'), 42, 40), (371.5, 387.5, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (387.5, 391.5, 'benchw', F('red'), 36, 38), (391.5, 400, 'kiosk', N((-22.15, 1.42, 9.45), u=.45), 38, 36), (400, 409.1, 'wide', [(-19.4, 2.0, 7.4), (-18.7, 2.2, 6.2)], 32, 37)],
 'level-2': [
  (0, 6.2, 'nose', [(-18.2, 2.2, 8.6), (-19.8, 2.0, 7.6)], 44, 42), (6.2, 16.5, 'kioskf', [(-21.98, 1.47, 9.42)], 34, 31), (16.5, 26.2, 'kiosk', [(-22.15, 1.42, 9.45)], 37, 34), (26.2, 34, 'crib', F('red', -.3), 40, 38), (34, 41.42, 'cribf', N((-27.2, 1.38, 7.4), u=.6, dy=-.2), 42, 41), (41.42, 49, 'benchw', F('red'), 38, 36), (49, 58, 'benchf', [(-17.6, 1.17, 6.5)], 38, 35), (58, 66, 'aisle', P('red', 'orange', .42, .4), 39.4, 39.4),
  (66, 71.2, 'front', P('red', 'orange'), 40, 38), (71.2, 75, 'standw', P('red', 'orange', .3, .3), 34, 33), (75, 87.2, 'stand', [(-14.7, 2.45, 2.9)], 34, 31), (87.2, 96, 'over', [(-14.52, 2.92, 2.75), (-14.47, 2.92, 2.75)], 37, 34), (96, 106, 'faceb', [(-14.75, 2.95, 2.9)], 36, 33), (106, 115, 'side', [(-14.55, 2.98, 2.8)], 37, 34), (115, 123.5, 'rail', [(-14.6, 2.6, 2.9), (-14.5, 2.6, 2.9)], 30, 28), (123.5, 134.5, 'walk', F('red'), 42, 38), (134.5, 143.4, 'kiosk', [(-22.15, 1.42, 9.45), (-21.9, 1.42, 9.3)], 36, 35), (143.4, 157.5, 'aisle', P('red', 'qa', .15, .45, -.5), 39.5, 38.5),
  (157.5, 169.5, 'standw', P('red', 'qa', .5, .74), 35, 30.5), (169.5, 177.4, 'stand', [(-14.2, 2.45, 2.95)], 33, 31), (177.4, 185.4, 'face', [(-14.9, 2.98, 2.95)], 34, 31), (185.4, 188.4, 'stand', [(-14.4, 2.45, 2.95)], 34.3, 33.5), (188.4, 199.5, 'walk', F('red'), 41, 38), (199.5, 208.5, 'kioskf', [(-21.98, 1.47, 9.42)], 34, 32), (208.5, 217.6, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 34), (217.6, 235.6, 'benchw', F('red', -.42), 36, 36), (235.6, 241.1, 'leave', F('red', .05, .6), 38, 38)],
 'level-3': [
  (0, 6.2, 'start', [(-19.4, 1.6, 9.9), (-20.4, 1.7, 9.4)], 42, 38), (6.2, 12, 'kiosk', [(-22.15, 1.42, 9.45)], 38, 36), (12, 21.5, 'kioskf', [(-21.98, 1.47, 9.42)], 34, 31), (21.5, 26.2, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 35), (26.2, 35, 'crib', F('red', -.3), 40, 38), (35, 46, 'cribf', N((-27.2, 1.38, 7.7), u=.6), 42, 40), (46, 57, 'crib', F('red', -.2), 37, 37), (57, 64, 'benchw', F('red'), 38, 36), (64, 73, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (73, 80.9, 'benchf', [(-17.6, 1.17, 6.5)], 38, 35),
  (80.9, 85, 'benchw', F('red'), 36, 37), (85, 93, 'standw', F('red'), 34, 32), (93, 103, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (103, 111.9, 'side', [(-14.68, 2.86, 2.8), (-14.6, 2.86, 2.8)], 34, 31), (111.9, 125, 'stand', [(-14.8, 2.42, 2.9)], 34, 31), (125, 134.9, 'sidel', [(-14.7, 2.86, 2.8), (-14.6, 2.86, 2.8)], 33, 31), (134.9, 137.4, 'stand', [(-14.6, 2.45, 2.95)], 34, 34), (137.4, 147.5, 'walk', F('red'), 41, 38), (147.5, 156.3, 'kiosk', [(-22.15, 1.42, 9.45), (-21.9, 1.42, 9.3)], 36, 35), (156.3, 165, 'front', F('red'), 44, 36),
  (165, 179.5, 'standw', P('red', 'qa', .5, .66), 35, 30.5), (179.5, 187, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (187, 195.6, 'low', [(-13.9, 2.72, 2.95)], 38, 35), (195.6, 205, 'side', [(-14.72, 2.88, 2.8), (-14.66, 2.88, 2.8)], 34, 30), (205, 218.7, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (218.7, 225.2, 'sidel', [(-14.68, 2.88, 2.8), (-14.6, 2.88, 2.8)], 33, 30), (225.2, 230, 'stand', [(-14.42, 2.44, 2.95)], 34, 33), (230, 234.8, 'face', [(-14.95, 2.98, 2.95)], 34, 32),
  (234.8, 243, 'standw', P('red', 'qa', .8, .5), 30.5, 34), (243, 248, 'benchw', F('red'), 40, 37), (248, 261.5, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (261.5, 265.5, 'benchw', F('red'), 36, 38), (265.5, 274, 'kiosk', N((-22.15, 1.42, 9.45), u=.45), 38, 36), (274, 283.1, 'start', [(-20.6, 1.75, 9.1), (-20.0, 1.9, 8.7)], 32, 37)]}
ease = lambda x: x * x * (3 - 2 * x); unit = lambda a: a / np.linalg.norm(a, axis=-1, keepdims=True)
def row(L, shot, i, f0, f1):
    """The frames f0 … f1 of one shot. A pair is held between two people, a share u of the way from the first to the second, with the first in focus; near keeps to a place but gives way towards a person by the share u."""
    a, b, cam, tgt, v0, v1 = shot; x = (np.arange(f0, f1) - f0) / max(1, f1 - f0 - 1); e = (.5 * x + .5 * ease(x))[:, None]; o = np.array(CAM[cam]); k = np.arange(f0, f1) + PRE * FPS
    if tgt[0] == 'follow': g = L.soft[tgt[1]][k] + [tgt[3], tgt[2], 0]
    elif tgt[0] == 'pair': p, q = (L.soft[w][k] + [0, tgt[5], 0] - o for w in tgt[1:3]); d = np.linalg.norm(p, axis=1, keepdims=True); g = o + unit(unit(p) * (1 - tgt[3] - (tgt[4] - tgt[3]) * e) + unit(q) * (tgt[3] + (tgt[4] - tgt[3]) * e)) * d
    elif tgt[0] == 'near': g = np.array(tgt[1]) * (1 - tgt[3]) + (L.soft[tgt[2]][k] + [0, tgt[4], 0]) * tgt[3]
    else: g = np.array(tgt[0]) + (np.array(tgt[-1]) - np.array(tgt[0])) * e
    return [(i, cam, o, g[j], v0 + (v1 - v0) * e[j, 0]) for j in range(f1 - f0)]
class Level:
    def __init__(s, work, level):
        s.W, s.level = work, level; s.D = json.load(open(f'{work}/take/{level}_props.json')); s.A = s.D['actors']; s.head = np.fromfile(f'{work}/take/{level}_head.f32', 'f4').reshape(-1, len(s.A), 3).astype('f8'); s.wp = s.D['workpiece']; s.shots = SHOTS[level]; s.soft = {a: np.stack([gaussian_filter1d(s.head[:, i, k], FPS * (.9 if k != 1 else .7)) for k in range(3)], 1) for i, a in enumerate(s.A)}
    def frames(s):
        """One row per film frame: shot, camera point, target, vertical field of view."""
        dur = round(s.shots[-1][1]); n = round(dur * FPS); R = []
        for i, (a, b, cam, tgt, v0, v1) in enumerate(s.shots): R += row(s, (a, b, cam, tgt, v0, v1), i, round(a * FPS), min(n, round(b * FPS)))
        assert len(R) == n, (len(R), n); return R
def plan(work, levels):
    """One plate per tripod that covers every frame shot from it, plus a patch round the job for each other workpiece. A finished plate that still covers its frames stays."""
    f = f'{work}/plates/plan.json'; old = {q['name']: q for q in json.load(open(f))} if os.path.exists(f) else {}; G = {}; V = {}; Ls = {l: Level(work, l) for l in levels}; Rs = {l: L.frames() for l, L in Ls.items()}; asp = W / H; P = []; Q = []
    for l, R in Rs.items():
        for j, r in enumerate(R): G.setdefault(r[1], []).append(r); V.setdefault(r[1], set()).add(part(Ls[l], j))
    for name, rs in sorted(G.items()):
        o = np.array(CAM[name]); T = np.array([r[3] for r in rs]); th = np.tan(np.radians([r[4] for r in rs]) / 2); f = unit(T - o); d = H / (2 * th.min()); fr = unit(np.cross(f, [0, 1.0, 0])); fu = np.cross(fr, f); C = np.concatenate([f + fr * (sx * th * asp)[:, None] + fu * (sy * th)[:, None] for sx in (-1, -.6, -.3, 0, .3, .6, 1) for sy in (-1, 0, 1)]); C = unit(C); az = np.unwrap(np.arctan2(C[:, 0], -C[:, 2])); az = az - 2 * np.pi * np.round((az - np.median(az)) / 2 / np.pi); el = np.arcsin(C[:, 1]); lon, lat, l0, a0 = (az.max() - az.min()) / 2 * 1.01, (el.max() - el.min()) / 2 * 1.03, (el.max() + el.min()) / 2, (az.max() + az.min()) / 2
        if lon < np.radians(41):
            m = unit((f.min(0) + f.max(0)) / 2)
            for _ in range(8): r_ = unit(np.cross(m, [0, 1, 0])); u_ = np.cross(r_, m); z = C @ m; X, Y = C @ r_ / z, C @ u_ / z; m = unit(m + r_ * (X.max() + X.min()) / 2 + u_ * (Y.max() + Y.min()) / 2)
            tx, ty = np.abs(X).max() * 1.012, np.abs(Y).max() * 1.02; w, h = 2 * tx * d, 2 * ty * d; vf = float(np.degrees(2 * np.arctan(ty))); lon = lat = l0 = 0.0
        else: m = np.array([np.sin(a0), 0, -np.cos(a0)]); w, h, vf = 2 * lon * d, 2 * lat * d, 0.0
        k = min(1, (7.5e6 / (w * h)) ** .5); w, h = int(round(w * k / 8) * 8), int(round(h * k / 8) * 8); q = dict(name=name, pos=o.tolist(), tgt=(o + m * 5).tolist(), vfov=vf, lon=float(lon), lat=float(lat), lat0=float(l0), W=w, H=h, wp='strap6', patch=None); p = old.get(name); keep = p and os.path.exists(f'{work}/plates/{name}.bin') and covers(p, o, C) and density(p) > .85 * min(density(q), d)
        if keep: q = p; w, h, vf, lon, lat, l0 = (q[v] for v in ('W', 'H', 'vfov', 'lon', 'lat', 'lat0')); m = unit(np.array(q['tgt']) - o)
        P.append(q); print('stays ' if keep else 'to do ', name, w, h, 'pano' if lon else 'flat', 'sharp %.2f' % (density(q) / d), sorted(V[name]))
        for wp in sorted(V[name] - {'strap6'}):
            c = np.array([[x, y, z] for x in (-15.55, -13.65) for y in (2.42, 3.48) for z in (2.2, 2.95)]) - o; r_ = unit(np.cross(m, [0, 1, 0])); u_ = np.cross(r_, m)
            c = c[c @ m > .3] if not lon else c        # corners beside or behind a close camera say nothing about where the job is in its picture
            if len(c) < 4: continue
            if lon: cu = unit(c); x = np.arctan2(cu @ r_, cu @ m) / lon; y = (np.arcsin(cu[:, 1]) - l0) / lat
            else: x, y = c @ r_ / (c @ m) / (np.tan(np.radians(vf) / 2) * w / h), c @ u_ / (c @ m) / np.tan(np.radians(vf) / 2)
            x0, x1, y0, y1 = max(0, x.min() * .5 + .5), min(1, x.max() * .5 + .5), max(0, .5 - y.max() * .5), min(1, .5 - y.min() * .5)
            if x1 > x0 and y1 > y0: Q.append({**q, 'name': name + '-' + wp, 'wp': wp, 'patch': [int(x0 * w), int(y0 * h), int(np.ceil(x1 * w)), int(np.ceil(y1 * h))]}); print('   ', Q[-1]['name'], Q[-1]['patch'])
    os.makedirs(f'{work}/plates', exist_ok=True); json.dump(P + Q, open(f'{work}/plates/plan.json', 'w')); paths(work, Ls, Rs)
def density(q): return q['W'] / 2 / q['lon'] if q['lon'] else q['H'] / 2 / np.tan(np.radians(q['vfov']) / 2)      # pixels of the plate per radian
def covers(q, o, C):
    """Does plate q, traced from the point o, hold every direction C? A pixel or two over the edge does not show."""
    if np.abs(np.array(q['pos']) - o).max() > 1e-6: return False
    m = unit(np.array(q['tgt']) - q['pos']); r = unit(np.cross(m, [0, 1, 0])); u = np.cross(r, m); z = C @ m
    if q['lon']: x, y = np.arctan2(C @ r, z) / q['lon'], (np.arcsin(C[:, 1]) - q['lat0']) / q['lat']
    else: t = np.tan(np.radians(q['vfov']) / 2); x, y = C @ r / z / (t * q['W'] / q['H']), C @ u / z / t
    return np.abs(x).max() < 1.003 and np.abs(y).max() < 1.003 and (q['lon'] > 0 or z.min() > 0)
def paths(work, Ls, Rs):
    """The camera of each frame and the plate behind it, for the plates already planned."""
    have = {q['name'] for q in json.load(open(f'{work}/plates/plan.json')) if q['patch']}
    for l, R in Rs.items():
        prev = -1; out = []
        for j, r in enumerate(R): n = r[1] + '-' + part(Ls[l], j); out.append(f"{n if n in have else r[1]} " + ' '.join(f'{q:.5f}' for q in (*r[2], *r[3])) + f' {r[4]:.4f} {LENS[r[1]]} {np.linalg.norm(r[3] - r[2]):.4f} {int(r[0] != prev)} {EV.get(r[1], .55)}'); prev = r[0]
        open(f'{work}/film/{l}.cams', 'w').write('\n'.join(out) + '\n'); tags(work, l, Ls[l], R)
def part(L, j):
    """The job as the background of frame j shows it. What rests belongs there: traced once, in the same calm light as the skin around it. An access panel is in it from two millimetres before
    its place (f), a screw from the first cut after it is in (the number of screws). The film renderer then leaves them out: the first number of a row in the take says how solid a thing is.
    The panel is seen to come to rest, so it fades away over the background for a second, a hair in front of it."""
    if not hasattr(L, 'part'):
        k = [q['key'] for q in L.D['slots']]; L.part = [L.wp] * round(L.shots[-1][1] * FPS)
        if 'panel' in k:
            A = np.memmap(f'{L.W}/take/{L.level}_props.f32', 'f4', 'r+').reshape(-1, len(k), 16)[PRE * FPS:]; at = lambda q, d: int(np.flatnonzero(abs(A[:, k.index(q), 1:13] - A[-1, k.index(q), 1:13]).max(1) > d)[-1]) + 1
            P = A[:, k.index('panel')]; home, rest = at('panel', .002), at('panel', .0004); t = (np.arange(FPS) + .5) / FPS; P[rest:, 1:] = P[-1, 1:]; P[rest:, 0] = 0; P[rest:rest + FPS, 0] = 1 - t * t * (3 - 2 * t); P[rest:rest + FPS, 4:13:4] += .0003 * P[-1, 3:12:4]; S = [(at(q, .0004), k.index(q)) for q in k if q.startswith('screw')]
            for f0, f1 in [(round(a * FPS), round(b * FPS)) for a, b, *_ in L.shots]:
                In = [i for s, i in S if s <= f0]; A[f0:, In, 0] = 0; L.part[max(f0, home):f1] = [f"{L.wp}f{len(In) or ''}"] * (f1 - max(f0, home))
    return L.part[j]
def tags(work, level, L, R):
    """Where each name tag hangs in each frame, in thousandths of the picture. The player draws them over the film."""
    rows = []; cuts = [[j, r[1]] for j, r in enumerate(R) if not j or r[0] != R[j - 1][0]]
    for j, r in enumerate(R):
        f = unit(r[3] - r[2]); x = unit(np.cross(f, [0, 1.0, 0])); y = np.cross(x, f); th = np.tan(np.radians(r[4]) / 2); d = L.head[j + PRE * FPS] + [0, .17, 0] - r[2]; z = d @ f; ok = z > .05   # the crown, and from there a fixed step up the picture
        z = np.maximum(z, .05); px, py = d @ x / (z * th * W / H), d @ y / (z * th)
        rows.append([int(v) for a, b, k in zip(px, py, ok) for v in ((round(500 * (1 + a)), round(500 * (1 - b)) - 16) if k and abs(a) < 3 and abs(b) < 3 else (-500, -500))])
    json.dump(dict(fps=FPS, actors=L.A, cuts=cuts, tags=rows), open(f'{work}/film/{level}.json', 'w'), separators=(',', ':'))
def main():
    if sys.argv[2] == 'plan': return plan(sys.argv[1], sys.argv[3:] or list(SHOTS))
    if sys.argv[2] == 'cams': Ls = {l: Level(sys.argv[1], l) for l in sys.argv[3:] or list(SHOTS)}; return paths(sys.argv[1], Ls, {l: L.frames() for l, L in Ls.items()})
    work, cmd, level = sys.argv[1:4]; L = Level(work, level); R = L.frames()
    if cmd == 'preview':
        lo, hi = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (0, 999); os.makedirs(f'{work}/out/pv', exist_ok=True); rows = []; K = []
        for i, sh in enumerate(L.shots):
            if lo <= i < hi: f = [j for j, r in enumerate(R) if r[0] == i]; j = f[int(len(f) * .6)]; K.append(j)
        lines = ['- ' + ' '.join(f'{q:.4f}' for q in (*r[2], *r[3])) + f' {r[4]:.3f} {LENS[r[1]]} {np.linalg.norm(r[3] - r[2]):.4f} 1 {EV.get(r[1], .55)}' for r in R]; open(f'{work}/out/pv/{level}.cams', 'w').write('\n'.join(lines)); from PIL import Image, ImageDraw; w, h = 640, 360; ims = []
        subprocess.run([f'{work}/film/film', work, level, f'cams={work}/out/pv/{level}.cams', 'frames=' + ','.join(map(str, K)), f'w={w}', f'h={h}', 'spp=3', f'out={work}/out/pv/p'], stderr=subprocess.DEVNULL)
        for j in K: im = Image.open(f'{work}/out/pv/p{j:05d}.ppm'); ImageDraw.Draw(im).text((8, 6), f'{R[j][0]} {R[j][1]} t={j / FPS:.1f}', fill=(255, 40, 40)); ims.append(im)
        c = 3; S = Image.new('RGB', (w * c, h * -(-len(ims) // c))); [S.paste(m, (w * (i % c), h * (i // c))) for i, m in enumerate(ims)]; S.save(f'{work}/out/pv/{level}_{lo}.jpg', quality=92); return
if __name__ == '__main__': main()

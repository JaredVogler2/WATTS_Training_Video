"""Camera plan of the films: tripod positions round the hall, and which one watches what, when.

    python shots.py /opt/work preview level-1 [first last]   quick stills, one per shot
    python shots.py /opt/work plan level-1                   → film/level-1.cams, plates.json, tag tracks

Every camera stands still and pans, tilts and zooms, so the empty hall behind it can be path traced once.
A target is a fixed point, a pair of points to drift between, or a person to follow.
"""
import sys, json, os, subprocess, numpy as np
from scipy.ndimage import gaussian_filter1d
W, H, FPS, PRE = 1920, 1080, 24, 6
CAM = dict(
    wide=(-8.4, 3.5, 15.9), nose=(-26.6, 2.3, 13.2), aisle=(-13.3, 1.5, 12.35), walk=(-17.3, 1.55, 12.6), closeb=(-15.72, 3.12, 3.78), kiosk=(-20.35, 1.92, 11.15), kioskf=(-23.75, 1.66, 8.05), crib=(-24.5, 1.78, 9.7), cribf=(-25.5, 1.62, 8.0), bench=(-15.2, 1.85, 8.9), benchf=(-19.5, 1.7, 5.75),
    standw=(-9.3, 1.55, 9.9), stand=(-11.35, 2.75, 7.5), close=(-13.92, 3.12, 3.72), face=(-17.35, 3.12, 3.35), faceb=(-12.15, 3.10, 3.25), desk=(-8.75, 1.86, 12.0), deskf=(-4.75, 1.62, 12.05))
WORK = (-14.6, 2.84, 2.75)
F = lambda who, dy=-.35, dx=0: ('follow', who, dy, dx)
SHOTS = {
 'level-1': [
  (0, 8.5, 'wide', [(-17.6, 2.35, 4.5), (-18.2, 2.2, 5.2)], 37, 35), (8.5, 17, 'kiosk', [(-22.15, 1.42, 9.45)], 38, 34), (17, 25, 'kioskf', [(-22.0, 1.50, 9.4)], 34, 31), (25, 36, 'crib', F('red', -.3), 40, 38), (36, 47, 'cribf', [(-27.2, 1.32, 7.4)], 40, 36), (47, 55, 'bench', F('red', -.35), 38, 36), (55, 65, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (65, 76, 'benchf', [(-17.6, 1.18, 6.5)], 38, 35),
  (76, 88, 'standw', F('red', -.35), 34, 32), (88, 98, 'stand', [(-14.9, 2.42, 2.9)], 34, 31), (98, 107.5, 'close', [(-14.95, 2.84, 2.75), (-14.75, 2.84, 2.75)], 30, 27), (107.5, 117.5, 'face', [(-15.0, 2.94, 2.95)], 34, 31), (117.5, 128, 'close', [(-14.95, 2.84, 2.75)], 28, 26), (128, 139, 'stand', [(-14.9, 2.42, 2.9)], 31, 34), (139, 150.5, 'faceb', [(-14.7, 2.92, 2.9)], 34, 30),
  (150.5, 161.5, 'walk', F('red', -.35), 42, 38), (161.5, 169, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 33), (169, 178.5, 'desk', [(-6.65, 1.34, 10.4)], 34, 31), (178.5, 187, 'aisle', F('qa', -.35), 40, 38), (187, 196.5, 'standw', F('qa', -.35), 33, 33), (196.5, 207, 'stand', [(-14.2, 2.45, 2.95)], 33, 30), (207, 216.5, 'face', [(-14.95, 2.98, 2.95)], 34, 31),
  (216.5, 226, 'close', [(-14.95, 2.84, 2.75), (-14.7, 2.84, 2.75)], 30, 27), (226, 234, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (234, 242, 'closeb', [(-14.35, 2.84, 2.75), (-14.2, 2.84, 2.75)], 30, 28), (242, 255, 'deskf', [(-6.75, 1.40, 10.4)], 34, 31), (255, 270, 'wide', [(-16.4, 2.5, 3.8), (-14.6, 2.3, 4.6)], 30, 33), (270, 286, 'stand', [(-14.0, 2.45, 3.0)], 33, 30), (286, 301.5, 'nose', [(-17.5, 2.9, 4.0), (-16.5, 2.8, 4.0)], 42, 39),
  (301.5, 312.5, 'walk', F('red', -.35), 42, 38), (312.5, 320.5, 'kioskf', [(-22.0, 1.50, 9.4)], 34, 32), (320.5, 331, 'aisle', F('qa', -.35), 40, 38), (331, 342.5, 'standw', F('qa', -.35), 33, 33), (342.5, 351.5, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (351.5, 360.5, 'stand', [(-14.2, 2.45, 2.95)], 30, 33), (360.5, 371.5, 'walk', F('red', -.35), 42, 40), (371.5, 387.5, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (387.5, 391.5, 'bench', F('red', -.35), 36, 38), (391.5, 400, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 34), (400, 409.1, 'wide', [(-18.0, 2.2, 5.0), (-16.6, 2.6, 4.0)], 34, 38)],
 'level-2': [
  (0, 8.5, 'nose', [(-19.0, 2.4, 5.5), (-20.0, 2.0, 6.6)], 44, 41), (8.5, 17, 'kioskf', [(-22.0, 1.50, 9.4)], 34, 31), (17, 25, 'kiosk', [(-22.15, 1.42, 9.45)], 37, 33), (25, 34, 'crib', F('red', -.3), 40, 38), (34, 41.5, 'cribf', [(-27.2, 1.32, 7.4)], 40, 37), (41.5, 49, 'bench', F('red', -.35), 38, 36), (49, 58, 'benchf', [(-17.6, 1.18, 6.5)], 38, 35), (58, 66, 'bench', F('orange', -.45), 40, 40),
  (66, 75, 'standw', F('orange', -.35), 36, 34), (75, 86, 'stand', [(-14.7, 2.45, 2.9)], 34, 31), (86, 96, 'close', [(-14.6, 2.92, 2.75), (-14.45, 2.94, 2.75)], 36, 33), (96, 106, 'faceb', [(-14.75, 2.95, 2.9)], 36, 33), (106, 115, 'face', [(-14.7, 2.95, 2.95)], 35, 33), (115, 123.5, 'stand', [(-14.6, 2.45, 2.9)], 31, 34), (123.5, 134.5, 'walk', F('red', -.35), 42, 38), (134.5, 143, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 33), (143, 151, 'desk', [(-6.65, 1.34, 10.4)], 34, 31),
  (151, 160, 'aisle', F('qa', -.35), 40, 38), (160, 169.5, 'standw', F('qa', -.35), 33, 33), (169.5, 178.5, 'stand', [(-14.2, 2.45, 2.95)], 33, 30), (178.5, 187.5, 'face', [(-14.9, 2.98, 2.95)], 34, 31), (187.5, 199.5, 'walk', F('red', -.35), 42, 38), (199.5, 208.5, 'kioskf', [(-22.0, 1.50, 9.4)], 34, 32), (208.5, 217.5, 'deskf', [(-6.75, 1.40, 10.4)], 34, 31), (217.5, 233.5, 'bench', F('red', -.42), 36, 33), (233.5, 241.1, 'wide', [(-18.0, 2.2, 5.0), (-16.6, 2.6, 4.0)], 34, 38)],
 'level-3': [
  (0, 8.5, 'aisle', [(-18.5, 2.3, 5.8), (-19.6, 2.0, 7.0)], 42, 39), (8.5, 17, 'kiosk', [(-22.15, 1.42, 9.45)], 38, 34), (17, 25, 'kioskf', [(-22.0, 1.50, 9.4)], 34, 31), (25, 35, 'crib', F('red', -.3), 40, 38), (35, 46, 'cribf', [(-27.2, 1.32, 7.4)], 40, 37), (46, 57, 'crib', F('red', -.3), 38, 38), (57, 64, 'bench', F('red', -.35), 38, 36), (64, 73, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (73, 82, 'benchf', [(-17.6, 1.18, 6.5)], 38, 35),
  (82, 93, 'standw', F('red', -.35), 34, 32), (93, 103, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (103, 113, 'close', [(-14.7, 2.84, 2.75), (-14.5, 2.84, 2.75)], 30, 27), (113, 125, 'stand', [(-14.8, 2.42, 2.9)], 34, 31), (125, 136.5, 'close', [(-14.8, 2.84, 2.75), (-14.6, 2.84, 2.75)], 28, 27), (136.5, 147.5, 'walk', F('red', -.35), 42, 38), (147.5, 155.5, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 33), (155.5, 162, 'desk', [(-6.65, 1.34, 10.4)], 34, 32),
  (162, 170, 'aisle', F('qa', -.35), 40, 38), (170, 179.5, 'standw', F('qa', -.35), 33, 33), (179.5, 187, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (187, 195, 'stand', [(-14.2, 2.45, 2.95)], 33, 31), (195, 207, 'close', [(-14.7, 2.84, 2.75), (-14.6, 2.84, 2.75)], 29, 26), (207, 217, 'faceb', [(-14.7, 2.92, 2.9)], 34, 31), (217, 228, 'close', [(-14.6, 2.84, 2.75)], 29, 26), (228, 236.5, 'face', [(-14.95, 2.98, 2.95)], 34, 31), (236.5, 247.5, 'standw', F('qa', -.35), 34, 34), (247.5, 261.5, 'bench', [(-17.5, 1.18, 6.35)], 34, 31), (261.5, 265.5, 'bench', F('red', -.35), 36, 38), (265.5, 274, 'kiosk', [(-22.15, 1.42, 9.45)], 36, 34), (274, 283.1, 'wide', [(-18.0, 2.2, 5.0), (-16.6, 2.6, 4.0)], 34, 38)]}
ease = lambda x: x * x * (3 - 2 * x); unit = lambda a: a / np.linalg.norm(a, axis=-1, keepdims=True)
class Level:
    def __init__(s, work, level):
        s.W, s.level = work, level; s.D = json.load(open(f'{work}/take/{level}_props.json')); s.A = s.D['actors']; s.head = np.fromfile(f'{work}/take/{level}_head.f32', 'f4').reshape(-1, len(s.A), 3).astype('f8'); s.wp = s.D['workpiece']; s.shots = SHOTS[level]; s.soft = {a: np.stack([gaussian_filter1d(s.head[:, i, k], FPS * (.9 if k != 1 else .7)) for k in range(3)], 1) for i, a in enumerate(s.A)}
    def frames(s):
        """One row per film frame: shot, camera point, target, vertical field of view."""
        dur = round(s.shots[-1][1]); n = round(dur * FPS); R = []
        for i, (a, b, cam, tgt, v0, v1) in enumerate(s.shots):
            f0, f1 = round(a * FPS), min(n, round(b * FPS)); x = (np.arange(f0, f1) - f0) / max(1, f1 - f0 - 1); e = .5 * x + .5 * ease(x); o = np.array(CAM[cam])
            if tgt[0] == 'follow': g = s.soft[tgt[1]][np.arange(f0, f1) + PRE * FPS] + [tgt[3], tgt[2], 0]
            else: p = np.array(tgt[0]), np.array(tgt[-1]); g = p[0] + (p[1] - p[0]) * e[:, None]
            R += [(i, cam, o, g[j], v0 + (v1 - v0) * e[j]) for j in range(f1 - f0)]
        assert len(R) == n, (len(R), n); return R
STAND = ('walk', 'closeb', 'stand', 'standw', 'close', 'face', 'faceb', 'wide', 'nose', 'aisle', 'bench', 'benchf')
def main():
    work, cmd, level = sys.argv[1:4]; L = Level(work, level); R = L.frames()
    if cmd == 'preview':
        lo, hi = (int(sys.argv[4]), int(sys.argv[5])) if len(sys.argv) > 5 else (0, 999); os.makedirs(f'{work}/out/pv', exist_ok=True); rows = []; K = []
        for i, sh in enumerate(L.shots):
            if lo <= i < hi: f = [j for j, r in enumerate(R) if r[0] == i]; j = f[int(len(f) * .6)]; K.append(j)
        lines = ['- ' + ' '.join(f'{q:.4f}' for q in (*r[2], *r[3])) + f' {r[4]:.3f} 0 5 1' for r in R]; open(f'{work}/out/pv/{level}.cams', 'w').write('\n'.join(lines)); from PIL import Image, ImageDraw; w, h = 640, 360; ims = []
        subprocess.run([f'{work}/film/film', work, level, f'cams={work}/out/pv/{level}.cams', 'frames=' + ','.join(map(str, K)), f'w={w}', f'h={h}', 'spp=3', 'ev=.6', f'out={work}/out/pv/p'], stderr=subprocess.DEVNULL)
        for j in K: im = Image.open(f'{work}/out/pv/p{j:05d}.ppm'); ImageDraw.Draw(im).text((8, 6), f'{R[j][0]} {R[j][1]} t={j / FPS:.1f}', fill=(255, 40, 40)); ims.append(im)
        c = 3; S = Image.new('RGB', (w * c, h * -(-len(ims) // c))); [S.paste(m, (w * (i % c), h * (i // c))) for i, m in enumerate(ims)]; S.save(f'{work}/out/pv/{level}_{lo}.jpg', quality=92); return
if __name__ == '__main__': main()

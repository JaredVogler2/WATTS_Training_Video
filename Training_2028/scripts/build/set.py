"""Build the final-assembly hall and the 787 around the study's work cell.

    python set.py /opt/work/set          → set.npz + tex/*.png

Every dimension people touch (stand, stairs, bench, shelves, kiosk, panel rack) comes from
core/layout.js and is repeated here in the constants below.
"""
import sys, os, json, numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from kit import *
import stock
OUT = sys.argv[1]; K = Kit(); rng = np.random.default_rng(787)
R, YC, X0, X1 = 2.9, 3.9, -25.1, 36.9
P0, P1, PZ0, PZ1, PH = -17.6, -11.8, 2.0, 4.1, 1.5
S0, S1, SZ0, SZ1, NR = -19.8, -17.6, 3.15, 4.05, 8
HX0, HX1, HZ0, HZ1, HY = -62.0, 74.0, -46.0, 93.0, 22.0
SEC = [[0, -1.28, 0, 0], [.1, -1.27, .36, .36], [.5, -1.15, .80, .77], [1, -1.03, 1.12, 1.05], [1.5, -.90, 1.41, 1.31], [2, -.75, 1.67, 1.52], [2.5, -.60, 1.91, 1.70], [3, -.48, 2.11, 1.87], [3.5, -.40, 2.27, 2.02], [4, -.32, 2.41, 2.16], [5, -.22, 2.61, 2.40], [6, -.14, 2.74, 2.59], [7, -.07, 2.83, 2.75], [8, -.02, 2.88, 2.86], [9, 0, R, R], [46.5, 0, R, R], [48, .03, 2.86, 2.81], [51, .24, 2.48, 2.35], [55, .64, 1.88, 1.70], [59, 1.04, 1.07, .94], [62, 1.41, .28, .24]]
SQ = np.sqrt([s[0] for s in SEC]); SV = np.array([s[1:] for s in SEC])
def section(x):
    s = np.sqrt(np.clip(np.minimum(x, X1) - X0, 0, None)); i = int(np.clip(np.searchsorted(SQ, s, 'right') - 1, 0, len(SQ) - 2)); span = SQ[i + 1] - SQ[i]; t = (s - SQ[i]) / span; out = []
    for k in range(3):
        sl = lambda j: (SV[j + 1, k] - SV[j, k]) / (SQ[j + 1] - SQ[j])
        def tan(j):
            if j == 0: return 0 if k == 1 - 0 and False else (0 if k == 0 else sl(0))
            if j == len(SQ) - 1: return sl(j - 1)
            p, q = sl(j - 1), sl(j); return 2 * p * q / (p + q) if p * q > 0 else 0
        out.append(SV[i, k] + (SV[i + 1, k] - SV[i, k]) * t * t * (3 - 2 * t) + span * t * (1 - t) * ((1 - t) * tan(i) - t * tan(i + 1)))
    return YC + out[0], out[1], out[2]      # centre height, vertical radius, half breadth
def hull(x, th, off=0.0):
    """Point on the skin. th: angle from the crown, positive toward +z (left side)."""
    yc, r, w = section(x); return np.array([x, yc + (r + off) * np.cos(th), (w + off) * np.sin(th)])
def th_at(x, y): yc, r, w = section(x); return np.arccos(np.clip((y - yc) / r, -1, 1))
def skin_n(x, th): e = 1e-3; a = hull(x + e, th) - hull(x - e, th); b = hull(x, th + e) - hull(x, th - e); n = unit(np.cross(a, b)); return n if n @ np.array([0, np.cos(th), np.sin(th)]) > 0 else -n
ARC = lambda th: th * R   # metres around the barrel from the crown

SIGN = json.load(open(f'{OUT}/signs.json')) if os.path.exists(f'{OUT}/signs.json') else {}
def sign(name, c, x, y, w, h, back='gray_dark', t=0.012):
    u0, v0, u1, v1 = SIGN.get(name, (0, 0, .1, .1)); x, y = unit(np.array(x, float)), unit(np.array(y, float)); n = np.cross(x, y)
    if back: K.box(back, np.array(c, float) - n * (t / 2 + 0.001), (w + 0.012, h + 0.012, t), 0.002, basis(x, y, n))
    K.plate('signs', c, x, y, w, h, ((u0, v0), (u1, v1)), 0.0005)
def screen(name, c, x, y, w, h): u0, v0, u1, v1 = SIGN.get(name, (0, 0, .1, .1)); K.plate('screens', c, x, y, w, h, ((u0, v0), (u1, v1)), 0.0005)

from keys import layout
def keyboard(c, T=None):
    """Full-size keyboard seen by someone facing -x, tilted by T: caps at 19.05 mm with printed legends."""
    T = np.eye(3) if T is None else T; c = np.asarray(c, float); U = .01905; u0, v0, u1, v1 = SIGN.get('keys', (0, 0, .1, .1)); at = lambda x, y, z: c + T @ np.array([x, y, z])
    K.box('plastic_black', at(0, -.0105, 0), (.142, .016, .448), .005, T); legends, W, H = layout()
    for t, a, b, w, h in legends:
        x, z = (b + h / 2 - H / 2) * U, (W / 2 - a - w / 2) * U; K.box('plastic_black', at(x, .0005, z), (h * U - .0016, .008, w * U - .0016), .0021, T, tint=.8)
        g = .0022; y = 1 - (b + h) / H, 1 - b / H; du, dv = g / U / W * (u1 - u0), g / U / H * (v1 - v0); K.plate('signs', at(x, .0046, z), T @ np.array([0, 0, -1.0]), T @ np.array([-1.0, 0, 0]), w * U - .0016 - 2 * g, h * U - .0016 - 2 * g, ((u0 + a / W * (u1 - u0) + du, v0 + y[0] * (v1 - v0) + dv), (u0 + (a + w) / W * (u1 - u0) - du, v0 + y[1] * (v1 - v0) - dv)))

def mouse(c, T=None):
    """Computer mouse on the point c, pointing to +x: arched shell, split buttons, wheel."""
    T = np.eye(3) if T is None else T; c = np.asarray(c, float); u, v = np.linspace(-1, 1, 25), np.linspace(-1, 1, 17); w = lambda q: .030 * np.sqrt(np.maximum(0, 1 - np.abs(q) ** 3.4)) * (1 - .07 * np.exp(-(q * 2.2) ** 2)); top = lambda q: .037 * np.maximum(0, 1 - np.abs(q + .18) ** 3) ** .5 * (1 - .16 * q)
    P = np.array([[c + T @ np.array([.053 * np.sign(a) * abs(a) ** .8, .0035 + max(0, top(a)) * (1 - abs(b) ** 2.6) ** .6 if abs(b) < 1 else .0035, w(a) * np.sign(b) * abs(b) ** .8]) for b in v] for a in u]); K.grid('plastic_black', P, tint=.75)
    K.grid('rubber', np.array([[c + T @ np.array([.053 * np.sign(a) * abs(a) ** .8, .0036 - .003 * k, w(a) * np.sign(b) * 1.0]) for k in (0, 1)] for b in (1,) for a in u])); K.grid('rubber', np.array([[c + T @ np.array([.053 * np.sign(a) * abs(a) ** .8, .0036 - .003 * k, -w(a)]) for k in (0, 1)] for a in u]))
    K.lathe('grip', [(.0005, -.0035), (.009, -.0035), (.0098, -.002), (.0098, .002), (.009, .0035), (.0005, .0035)], c + T @ np.array([.028, .0268, 0]), T @ np.array([0, 0, 1.]), 26)

# ═══════════════════════════════════════════════ hall
def hall():
    K.zone = 'floor'; nx, nz = 69, 71; xs, zs = np.linspace(HX0, HX1, nx), np.linspace(HZ0, HZ1, nz); P = np.stack(np.meshgrid(xs, [0.0], zs, indexing='ij'), -1)[:, 0]; K.grid('floor', P, np.stack(np.meshgrid(xs, zs, indexing='ij'), -1))
    K.zone = 'paint'; y = 0.0012
    def strip(m, x0, z0, x1, z1, w=0.1, h=y): a, b = np.array([x0, h, z0]), np.array([x1, h, z1]); d = unit(b - a); s = np.array([-d[2], 0, d[0]]) * w / 2; L = np.linalg.norm(b - a); n = max(1, int(L / 2)); q = np.stack([np.stack([a + d * L * i / n - s, a + d * L * i / n + s]) for i in range(n + 1)]); K.grid(m, q, np.stack([np.stack([[L * i / n, 0], [L * i / n, w]]) for i in range(n + 1)]))
    # Work cell outline, broken where people walk in; aisle; aircraft keep-clear box.
    for a in ((-22, 1.0, -22, 4.2), (-22, 6.2, -22, 8.4), (-22, 8.4, -20.2, 8.4), (-18.4, 8.4, -12.2, 8.4), (-10.6, 1.0, -10.6, 8.4)): strip('line_yellow', *a)
    q = np.array([[[x, 0.0009, z] for z in (12.35, 14.85)] for x in np.linspace(HX0 + 4, HX1 - 4, 60)]); K.grid('line_green', q, q[..., [0, 2]])
    for z in (12.3, 14.9): strip('line_white', HX0 + 4, z, HX1 - 4, z, 0.1, 0.0016)
    for z in (-6.2, 6.3): strip('line_red', 3.5, z, 33, z, 0.08)
    strip('line_red', -28.6, -6.2, 3.5, -6.2, .08); strip('line_yellow', -28.6, -6.2, -28.6, 3.6)
    for z in (17.2, 29): strip('line_yellow', -50, z, 60, z)
    for x in range(-50, 61, 10): strip('line_yellow', x, 17.2, x, 29)
    for k in range(8): x = -9.9 + k * 0.42; strip('line_yellow', x, 11.1, x - 0.35, 11.75, .1) if k < 0 else None
    # Utility trench: chequer-plate covers with lifting holes.
    K.zone = 'trench'
    for i, x in enumerate(np.arange(-34, 40, 1.2)): K.box('trench', (x + .6, 0.002, 9.95 + 1.0), (1.192, 0.006, .52), .0015, tint=.86 + .2 * rng.random()); [K.lathe('rubber', [(0.0005, .0004), (.012, .0004), (.012, 0)], (x + .6 + d, 0.0052, 10.95), seg=10) for d in (-.45, .45)]
    # Columns with impact guards, wind braces and equipment.
    K.zone = 'structure'
    for z in (-31.0, 31.0, 92.0):
        for x in np.arange(-56, 73, 12):
            K.ibeam('column', (x, 0, z), (x, HY, z), .7, .42, .03, .018, up=(1, 0, 0)); K.box('column', (x, .02, z), (.95, .04, .75), .004); [K.bolt('steel', (x + a, .04, z + b), (0, 1, 0), .02, .03) for a in (-.4, .4) for b in (-.3, .3)]
            for k in range(8): K.box('line_yellow' if k % 2 else 'rubber', (x, .15 + k * .15, z), (.86, .15, .58), .012)
            K.box('gray', (x + .43, 2.2, z), (.18, .9, .5), .006) if (int(x) // 12) % 2 else [K.box('gray_dark', (x, 2.75 + e, z + (.2085 if z < 0 else -.2085)), (.7, .03, .004), .001) for e in (-.1, .1)] and sign('exit', (x, 2.75, z + (.2235 if z < 0 else -.2235)), (1 if z < 0 else -1, 0, 0), (0, 1, 0), .6, .3)
            K.pipe('red_paint', [(x + .25, 0, z - .28), (x + .25, HY - 1, z - .28)], .055, 8) if (int(x) // 12) % 3 == 0 else K.pipe('galv', [(x - .22, .8, z - .28), (x - .22, HY - 1, z - .28)], .03, 6)
    # Crane runways, end stops, two bridge cranes.
    for z in (-30.2, 30.2, 31.8, 91.2): K.ibeam('crane_red', (HX0 + 1, 17.6, z), (HX1 - 1, 17.6, z), 1.1, .42, .03, .016); K.box('steel_dark', ((HX0 + HX1) / 2, 18.188, z), (HX1 - HX0 - 2, .08, .09), 0)
    def bridge(x, za, zb):
        for dx in (-.9, .9):
            K.box('crane_yellow', (x + dx, 19.0, (za + zb) / 2), (.5, 1.5, zb - za - .6), .01)
            for z in np.arange(za + 2, zb - 1, 2.0): K.box('crane_yellow', (x + dx + .255 * np.sign(dx), 19.0, z), (.012, 1.36, .06), 0)
        for z, r in ((za + .12, za), (zb - .12, zb)): K.box('crane_yellow', (x, 18.6, z), (4.6, .6, .5), .01); [K.lathe('steel_dark', [(.0005, -.07), (.24, -.07), (.24, .07), (.0005, .07)], (x + d, 18.466, r), (0, 0, 1), 18) for d in (-1.8, 1.8)]
        zt = za + (zb - za) * .62; K.box('crane_yellow', (x, 20.0, zt), (2.8, .5, 2.2), .02); K.lathe('gray_dark', [(.0005, -.8), (.34, -.8), (.34, .8), (.0005, .8)], (x, 20.5, zt), (1, 0, 0), 20); K.box('gray', (x + .7, 20.545, zt - .7), (.7, .6, .5), .02)
        for d in (-.12, .12): K.pipe('steel_dark', [(x + d, 20.3, zt), (x + d * .6, 13.4, zt)], .014, 5)
        K.box('crane_yellow', (x, 13.1, zt), (.5, .7, .34), .06); K.pipe('steel_dark', [(x, 12.8, zt), (x, 12.55, zt), (x + .1, 12.35, zt), (x + .02, 12.2, zt), (x - .13, 12.3, zt)], .035, 8, bend=.08)
        K.pipe('gray', [(x - 1.188, 19.72, za + 1), (x - 1.188, 19.72, zb - 1)], .03, 6); sign('crane', (x + 1.165, 19.0, (za + zb) / 2 + 3), (0, 0, -1), (0, 1, 0), 3.4, .85, None)
        sign('crane', (x - 1.165, 19.0, (za + zb) / 2 + 3), (0, 0, 1), (0, 1, 0), 3.4, .85, None)
    bridge(-38, -30.2, 30.2); bridge(9, -30.2, 30.2); bridge(-12, 31.8, 91.2)
    # Roof trusses, purlins, decking, skylight bands and rows of high-bay lights.
    K.zone = 'roof'; top = HY + 3.2
    for x in np.arange(-56, 73, 12):
        for za, zb in ((HZ0, -31), (-31, 31), (31, HZ1)):
            n = max(2, int(round((zb - za) / 5.2))); zs = np.linspace(za, zb, n + 1)
            for yy in (HY, top): K.rtube('truss', (x, yy, za), (x, yy, zb), .26, .26, .02)
            for i in range(n): K.rtube('truss', (x, HY, zs[i]), (x, top, (zs[i] + zs[i + 1]) / 2), .13, .13, 0.01, up=(1, 0, 0)); K.rtube('truss', (x, top, (zs[i] + zs[i + 1]) / 2), (x, HY, zs[i + 1]), .13, .13, .01, up=(1, 0, 0)); K.box('truss', (x, HY + .02, zs[i]), (.3, .34, .5), 0)
    for z in np.arange(HZ0 + 1.5, HZ1, 5.2): K.ibeam('truss', (HX0, top + .22, z), (HX1, top + .22, z), .24, .1, .01, .008)
    for z in (-18, 0, 5.2, 12.4, 18, 44, 62, 80): K.rtube('truss', (HX0, HY, z), (HX1, HY, z), .1, .1, .01)
    K.plate('roof', ((HX0 + HX1) / 2, top + .36, (HZ0 + HZ1) / 2), (1, 0, 0), (0, 0, 1), HX1 - HX0, HZ1 - HZ0, ((0, 0), (HX1 - HX0, HZ1 - HZ0)))
    for z in (-24.4, 0.6, 25.8, 40, 62.5, 84): K.pipe('galv', [(HX0 + 2, HY + 1.6, z), (HX1 - 2, HY + 1.6, z)], .42, 14); [K.box('galv', (x, HY + 1.05, z), (.7, .35, .7), .01) for x in np.arange(-50, 70, 9)]; [K.pipe('galv', [(x + d, HY + 1.6, z), (x + d, top, z)], .012, 5) for x in np.arange(-56, 73, 12) for d in (-.1, .1)]
    for z in (-12.2, 12.6, 51, 75): K.pipe('red_paint', [(HX0 + 2, HY + .5, z), (HX1 - 2, HY + .5, z)], .07, 8); [K.pipe('galv', [(x, HY + .5, z), (x, top, z)], .012, 5) for x in np.arange(-56, 73, 12)]
    K.zone = 'lights'
    for z in np.concatenate([np.arange(-42.5, -31, 5.2), np.arange(-28.6, 30, 5.2), np.arange(34, 92, 5.2)]): K.box('galv', ((HX0 + HX1) / 2, HY + .11, z), (HX1 - HX0, .041, .041), 0)
    for ix, x in enumerate(np.arange(HX0 + 3, HX1 - 1, 5.0)):
        for iz, z in enumerate(np.concatenate([np.arange(-42.5, -31, 5.2), np.arange(-28.6, 30, 5.2), np.arange(34, 92, 5.2)])):
            # Only the bay being worked in is fully lit; the rest of the hall runs on a quarter of its lamps.
            on = (-37 < x < 4 and -4 < z < 19) or (ix % 2 == 0 and iz % 2 == 0)
            K.box('lamp_body', (x, HY - .62, z), (1.32, .09, .46), .012); K.plate('light' if on else 'white_paint', (x, HY - .667, z), (1, 0, 0), (0, 0, 1), 1.22, .38, ((0, 0), (1.22, .38)), .001); [K.pipe('galv', [(x + d, HY - .58, z), (x + d, HY + .1, z)], .006, 4, caps=False) for d in (-.5, .5)]
    # End walls: rolling hangar doors with a translucent band, corrugated cladding above.
    K.zone = 'walls'
    for x, s in ((HX0, 1), (HX1, -1)):
        for i, z in enumerate(np.arange(HZ0 + 5.8, HZ1 - 4, 11.6)):
            dx = .28 * (i % 2); c = (x + s * (.25 + dx), 8.6, z); K.box('door_leaf', c, (.22, 17.0, 11.7), .01)
            for yy in (.3, 4.3, 8.4, 12.5, 16.9): K.box('gray', (x + s * (.42 + dx), yy, z), (.12, .22, 11.7), .006)
            for zz in (-5.7, -1.95, 1.95, 5.7): K.box('gray', (x + s * (.42 + dx), 8.6, z + zz), (.132, 17, .2), .006)
            for zz in (-3.8, 0, 3.8): K.plate('skylight', (x + s * (.365 + dx), 14.7, z + zz), (0, 0, -s), (0, 1, 0), 3.3, 3.6, ((0, 0), (3.3, 3.6)), .002)
        K.plate('wall', (x + s * .1, 21.4, (HZ0 + HZ1) / 2), (0, 0, -s), (0, 1, 0), HZ1 - HZ0, 8.6, ((0, 0), (HZ1 - HZ0, 8.6)))
        for y in (17.4, 21.0): K.ibeam('gray', (x + s * .5, y, HZ0), (x + s * .5, y, HZ1), .5, .3, .02, .012)
    for z, s in ((HZ0, 1), (HZ1, -1)):
        K.plate('wall', ((HX0 + HX1) / 2, 15.2, z), (s, 0, 0), (0, 1, 0), HX1 - HX0, 21, ((0, 0), (HX1 - HX0, 21))); K.plate('wall_lower', ((HX0 + HX1) / 2, 2.35, z + s * .02), (s, 0, 0), (0, 1, 0), HX1 - HX0, 4.7, ((0, 0), (HX1 - HX0, 4.7))); K.box('gray', ((HX0 + HX1) / 2, 4.75, z + s * .06), (HX1 - HX0, .16, .12), .01)
        for x in np.arange(HX0 + 6, HX1 - 4, 9): K.plate('skylight', (x, 19.4, z + s * .03), (s, 0, 0), (0, 1, 0), 6.4, 2.2, ((0, 0), (6.4, 2.2)))
    offices(); flag()
def offices():
    """Four glazed floors of engineering offices along the back of the bay."""
    K.zone = 'offices'; z1, z0 = -36.0, -45.5
    for x0, x1 in ((-50, -2), (10, 58)):
        for f in range(4):
            y = f * 3.7; K.box('office_white', ((x0 + x1) / 2, y + 3.55, (z0 + z1) / 2 + .2), (x1 - x0 + .6, .5, z1 - z0 + .4), .01); K.plate('light_office', ((x0 + x1) / 2, y + 3.28, (z0 + z1) / 2), (1, 0, 0), (0, 0, 1), x1 - x0 - 1, 1.1, ((0, 0), (1, 1)))
            K.plate('light_office', ((x0 + x1) / 2, y + 3.28, z1 - 1.6), (1, 0, 0), (0, 0, 1), x1 - x0 - 1, .5, ((0, 0), (1, 1))); K.plate('office_white', ((x0 + x1) / 2, y + 1.75, z0 + .3), (1, 0, 0), (0, 1, 0), x1 - x0, 3.3, ((0, 0), (x1 - x0, 3.3))); K.plate('wall_lower', ((x0 + x1) / 2, y + .03, (z0 + z1) / 2), (0, 0, 1), (1, 0, 0), z1 - z0, x1 - x0, ((0, 0), (9, 48)))
            for i, x in enumerate(np.arange(x0, x1 + .01, 2.0)): K.box('office_dark', (x, y + 1.72, z1), (.07, 3.2, .14), .004)
            K.box('office_dark', ((x0 + x1) / 2, y + 1.1, z1), (x1 - x0, .06, .12), .003)
            for i, x in enumerate(np.arange(x0 + 1, x1, 2.0)):
                r = rng.random()
                if r < .3: K.box('plastic_white', (x, y + 3.0 - r * 3.2, z1 - .14), (1.86, r * 6.4, .02), 0, tint=.9)   # blinds
                if rng.random() < .5: zd = z1 - 1.6 - rng.random() * 3; K.box('office_dark', (x, y + .75, zd), (1.5, .05, .7), .004); [K.box('office_dark', (x + e, y + .38, zd), (.04, .72, .6), .003) for e in (-.7, .7)]; K.box('plastic_black', (x, y + 1.15, zd - .1), (.55, .34, .03), .004); K.box('plastic_black', (x, y + .9, zd - .12), (.06, .3, .03), .003)
                if rng.random() < .3: K.box(['gray', 'wood', 'plastic_blue'][i % 3], (x + .3, y + .93, z0 + 1), (.9, 1.8, .4), .01)
        # Glass is drawn as one dim pane per bay.
        for y in (6.9, 10.6): [K.box('office_white', (x, y + .0, z1 + .32), (.05, .06, .3), 0) for x in np.arange(x0, x1, 2)] if False else None
        sign('hall_sign', ((x0 + x1) / 2, 15.65, z1 + .2), (1, 0, 0), (0, 1, 0), 14, 1.4, 'office_dark', .1)
    for x in np.arange(-48, 58, 8): K.box(['steel_navy', 'gray', 'steel_blue'][int(x) % 3], (x, 1.0, -34.6), (3.2, 2.0, .7), .01); [K.box('plastic_' + ['blue', 'yellow', 'red', 'gray'][int(rng.integers(4))], (x + d, 2.12, -34.6), (.5, .24, .5), .02) for d in (-1.1, -.4, .5, 1.1)]
def flag():
    n = 40; x = np.linspace(0, 1, n); q = np.array([[[-20 + 13.5 * u, 16.6 - 7.1 * v + .06 * np.sin(9 * u + v), -30.2 + .16 * np.sin(u * 14 + v * 2) * v + .8] for v in np.linspace(0, 1, 14)] for u in x]); K.zone = 'flag'
    K.grid('flag', q, np.array([[[u, 1 - v] for v in np.linspace(0, 1, 14)] for u in x]), double=True); K.pipe('steel_dark', [(-20.3, 16.65, -29.4), (-6.2, 16.65, -29.4)], .04, 8); [K.pipe('steel_dark', [(x, 16.66, -29.4), (x, 17.1, -30.05)], .008, 6) for x in (-20, -15.6, -11, -6.5)]

# ═══════════════════════════════════════════════ aircraft
DOORS = [X0 + d for d in (6.30, 18.25, 37.80, 49.05)]; WX0, WX1, WY0, WY1 = -20.2, -9.6, 1.25, 5.45
def aircraft():
    K.zone = 'aircraft'; tw = lambda y: np.arccos((y - YC) / R); ta, tb = tw(WY1), tw(WY0)
    def patch(mat, xs, ts, uv): K.grid(mat, np.array([[hull(x, t) for t in ts] for x in xs]), uv)
    xs = np.concatenate([X0 + 9 * (np.linspace(0, 1, 90) ** 1.75), np.linspace(X0 + 9, X1, 130)[1:]]); xs = np.unique(np.concatenate([xs, [WX0, WX1]])); U = lambda x, t: ((x - X0) / (X1 - X0), (t + np.pi) / (2 * np.pi))
    for a, b, ts in ((X0, WX0, np.linspace(-np.pi, np.pi, 145)), (WX1, X1, np.linspace(-np.pi, np.pi, 145)), (WX0, WX1, np.linspace(-np.pi, ta, 92)), (WX0, WX1, np.linspace(tb, np.pi, 20))):
        q = xs[(xs >= a - 1e-6) & (xs <= b + 1e-6)]; patch('skin', q, ts, np.array([[U(x, t) for t in ts] for x in q]))
    q = np.linspace(WX0, WX1, 60); ts = np.linspace(ta, tb, 50); patch('skin_work', q, ts, np.array([[((x - WX0) / (WX1 - WX0), 1 - (t - ta) / (tb - ta)) for t in ts] for x in q]))
    # Cabin windows: bright rim, dark reveal, amber protective film.
    y = YC + .72; wins = [x for x in np.arange(X0 + 8.28, X0 + 48.1, .61) if not any(abs(x - d) < .9 for d in DOORS)]
    def rr(w, h, r, n=7):
        p = []
        for cx, cy, a0 in ((1, 1, 0), (-1, 1, .5), (-1, -1, 1), (1, -1, 1.5)): a = (a0 + np.linspace(0, .5, n)) * np.pi; p += [(cx * (w / 2 - r) + r * np.cos(k), cy * (h / 2 - r) + r * np.sin(k)) for k in a]
        p = np.array(p + p[:1]); return np.concatenate([a + (b - a) * np.linspace(0, 1, max(1, int(np.hypot(*(b - a)) / .025)), endpoint=False)[:, None] for a, b in zip(p[:-1], p[1:])])   # straight sides follow the curved skin too
    A, Bq, Cq, D = rr(.345, .525, .155), rr(.317, .497, .143), rr(.296, .476, .135), rr(.278, .458, .127)
    for x in wins:
        for s in (1, -1):
            t = th_at(x, y) * s; n = skin_n(x, t); c = hull(x, t); fx = unit(hull(x + .01, t) - hull(x - .01, t)); up = np.cross(n, fx); up = up if up[1] > 0 else -up
            lay = lambda q, o: np.array([hull(x + a, th_at(x + a, y + b * .995) * s) + n * o for a, b in q]); m = len(A)
            K.grid('window_rim', np.stack([np.vstack([lay(A, .0004), lay(A[:1], .0004)]), np.vstack([lay(Bq, .0065), lay(Bq[:1], .0065)]), np.vstack([lay(Cq, .0060), lay(Cq[:1], .0060)])])); K.grid('gasket', np.stack([np.vstack([lay(q_, o_), lay(q_[:1], o_)]) for q_, o_ in ((Cq, .0060), ((Cq + D) / 2, .0064), (D, .0014))]))
            rng.random(12)   # drawn and dropped: keeps every crate and tint after this where it was
            hw, hh, rc = .139, .229, .127; vs = np.sin(np.linspace(-np.pi / 2, np.pi / 2, 21)) * hh; half = lambda v: hw - rc + np.sqrt(max(0, rc ** 2 - max(0, abs(v) - (hh - rc)) ** 2)); film = [[(u * half(v), v) for u in np.linspace(-1, 1, 13)] for v in vs]; K.grid('film_amber', np.stack([lay(r_, .0012) for r_ in film]), np.array(film) + [x * 3.1 % 1, s * .3], tint=.72 + .42 * rng.random(), flip=s < 0)
    # Doors: outline, handle well and placards come from a texture on a raised plug.
    for x in DOORS:
        for s in (1, -1):
            q = np.array([[hull(x + a, th_at(x + a, YC + .52 + b) * s, .004) for b in np.linspace(-1.005, 1.005, 24)] for a in np.linspace(-.56, .56, 10)]); u = np.stack(np.meshgrid(np.linspace(0, 1, 10) if s > 0 else np.linspace(1, 0, 10), np.linspace(0, 1, 24), indexing='ij'), -1); K.grid('door', q, u)
            K.box('steel', hull(x + .22 * s, th_at(x, YC + .45) * s, .012), (.15, .035, .016), .006)
    cockpit(); old = json.load(open(f'{OUT}/old/aircraft.json')); mat = {'wing body fairing': 'wing', 'vertical fin': 'fin', 'raked wing': 'wing', 'horizontal stabilizer': 'wing', 'intake lip': 'lip', 'fan case': 'fan_liner', 'swept fan blades': 'fan_blade', 'spinner': 'fan_spinner', 'fan cowl chevrons': 'nacelle', 'bypass duct': 'fan', 'core chevrons': 'lip', 'exhaust cone': 'fan', 'engine pylon': 'wing', 'wing jack': 'steel_blue'}
    for o in old:
        if o['name'] in mat:
            V = np.array(o['P']).reshape(-1, 3); m = mat[o['name']]; V = refine(V) if o['name'] in ('wing body fairing', 'raked wing', 'horizontal stabilizer', 'engine pylon', 'vertical fin', 'swept fan blades') else V; uv = np.stack([(V[:, 0] - 22.8) / 15.0, (V[:, 1] - 4.6) / 11.0], 1) if m == 'fin' else boxuv(V, np.repeat(unit(np.cross(V[1::3] - V[::3], V[2::3] - V[::3])), 3, 0)); K.soup(m, V, uv, 42)
    # Control-surface gaps, flap-track fairings and access panels break up the wings.
    for s in (1, -1):
        for z, x in ((5.4, 8.9), (8.0, 9.0), (13.2, 10.4)): K.pipe('wing', [(x - 3.4, .22 + .182 * z + 2.35 - .62, s * z), (x - 1.8, .22 + .182 * z + 2.35 - .86, s * z), (x + .4, .22 + .182 * z + 2.35 - .62, s * z), (x + 1.9, .22 + .182 * z + 2.35 - .22, s * z)], .2, 12, bend=1.2)
    # Drag-free details: antennas, pitot probes, static ports, tie-down straps under the belly.
    for x, s in ((-23.05, 1), (-23.05, -1), (-22.7, 1), (-22.7, -1)): t = th_at(x, YC - .1) * s; p = hull(x, t); n = skin_n(x, t); K.pipe('steel', [p, p + n * .09, p + n * .1 + np.array([-.14, 0, 0])], .011, 8, bend=.04); K.lathe('steel', [(.0005, .004), (.05, .003), (.055, 0)], p, n, 16)
    for x, h in ((-9, .32), (-1, .24), (13, .3)): K.extrude('nacelle', [(-.01, 0), (.01, 0), (.004, h), (-.004, h)], (x, YC + R - .01, 0), (x + .34, YC + R - .01, 0))
    joint = lambda x, w, m, o: K.grid(m, np.array([[hull(x + a, t, o) for t in np.linspace(-np.pi, np.pi, 121)] for a in (0, w)])); joint(X0 + 1.18, .012, 'gasket', .001)
def cockpit():
    def station(y, z):
        lo, hi = X0, X0 + 4
        for _ in range(18):
            x = (lo + hi) / 2; yc, r, w = section(x)
            if ((y - yc) / r) ** 2 + (z / w) ** 2 > 1: lo = x
            else: hi = x
        return (lo + hi) / 2
    L = lambda a, b, u: a + (b - a) * u
    def surf(u, v, s, aft, o):
        sill = .45 - .085 * min(1, 1.65 * u) + .165 * max(0, (u - .62) / .38) if aft else .40 + .05 * u ** 3; brow = 1.02 - .045 * u ** 3 if aft else 1.02 + .015 * np.sin(np.pi * u); y = YC + L(sill, brow, v)
        if not aft: z = L(.051, .94 - v * .04, u); x = station(y, z)
        else: post = station(YC + L(.45, 1.02, v), .94 - v * .04) + .107; x = L(post, X0 + 3.39 - .3 * v, u); yc, r, w = section(x); z = w * np.sqrt(max(0, 1 - ((y - yc) / r) ** 2))
        return np.array([x - o, y + o, s * (z + o * z * .54)])
    for s in (-1, 1):
        for aft in (False, True):
            def pane(b, o):
                q = []
                for i in np.linspace(0, 1, 17):
                    row = []
                    for j in np.linspace(0, 1, 21):
                        u, v = -.5 * np.cos(j * np.pi), -.5 * np.cos(i * np.pi); rx, ry = (.102 if aft else .080), .135; a = max(0, 1 - (.5 - abs(u)) / rx); c = max(0, 1 - (.5 - abs(v)) / ry); d = 1 - 1 / max(1, np.hypot(a, c)); u -= np.sign(u) * rx * a * d; v -= np.sign(v) * ry * c * d; row.append(surf(.5 + u * (1 - 2 * b), .5 + v * (1 - 3 * b), s, aft, o))
                    q.append(row)
                return np.array(q)
            out = lambda q: (np.cross(np.gradient(q, axis=1), np.gradient(q, axis=0)) * [-1, .6, s]).sum() < 0
            for b, o, m in ((0, .005, 'window_rim'), (.011, .007, 'gasket'), (.027, .010, 'cockpit_glass')): q = pane(b, o); K.grid(m, q, flip=out(q))
        q = np.array([[surf(.021 + s * .011 * (2 * v - 1), .89 * u - .055, s, False, .025) for v in (0, 1)] for u in np.linspace(0, 1, 11)]); K.grid('gasket', q, double=True)
def barrel(x0, L, z, deg=0):
    """A forward fuselage section waiting on its transport cradle: frames, stringers, floor grid."""
    K.zone = 'barrel'; K.push(rotY(deg), (x0, 0, z)); a = np.linspace(-np.pi, np.pi, 97); yc = 3.75
    ring = lambda x, r: np.stack([np.full(97, x), yc + r * np.cos(a), r * np.sin(a)], 1)
    K.grid('wing', np.stack([ring(x, R) for x in np.linspace(0, L, 8)]), np.array([[[x, t * R] for t in a] for x in np.linspace(0, L, 8)])); q = np.stack([ring(x, R - .012) for x in np.linspace(0, L, 8)]); K.grid('cfrp', q, np.array([[[x, t * R] for t in a] for x in np.linspace(0, L, 8)]), flip=(np.cross(np.gradient(q, axis=1), np.gradient(q, axis=0)) * (q - [0, yc, 0]) * [0, 1, 1]).sum() > 0)
    for x in (0, L): K.grid('primer', np.stack([ring(x, R), ring(x, R - .03)]), flip=x == 0, double=True)
    for x in np.arange(.25, L, .61):
        for r0, r1, w in ((R - .13, R - .05, .004),): K.grid('primer', np.stack([ring(x, r0), ring(x, r1)]), double=True); K.grid('primer', np.stack([ring(x, r0), ring(x + .05, r0)]), double=True)
    for t in np.linspace(-np.pi, np.pi, 72, endpoint=False): p = np.array([0, yc + (R - .03) * np.cos(t), (R - .03) * np.sin(t)]); K.extrude('cfrp', [(-.02, 0), (.02, 0), (.012, .035), (-.012, .035)], p, p + [L, 0, 0], up=(0, -np.cos(t), -np.sin(t)), caps=False)
    for x in np.arange(.25, L, .61): K.box('primer', (x, yc - .55, 0), (.05, .16, 2 * np.sqrt(R * R - .4) - .1), .002)
    for zz in np.arange(-2, 2.1, .5): K.box('alu', (L / 2, yc - .45, zz), (L - .2, .06, .05), .002)
    for x in (1.2, L - 1.2):
        q = np.stack([np.stack([[xx, yc + (R + o) * np.cos(t), (R + o) * np.sin(t)] for t in np.linspace(np.pi - .9, np.pi + .9, 25)]) for xx, o in ((x - .3, .002), (x - .3, .14), (x + .3, .14), (x + .3, .002))]); K.grid('orange', q, double=True)
        for zz in (-1.5, 1.5): K.box('orange', (x, .75, zz), (.3, .8, .3), .01)
        K.box('orange', (x, .28, 0), (.4, .18, 4.2), .01); [K.caster((x + d, 0, zz), .1, .06) for d in (-.12, .12) for zz in (-1.9, 1.9)]
    for zz in (-1.5, 1.5): K.box('orange', (L / 2, .28, zz), (L - 1, .16, .16), .01)
    K.pop()

# ═══════════════════════════════════════════════ stands, docks, cradles
def clear_skin(p, q, h, gap=.11):
    """Move the end p of a rail toward q until nothing between deck and top rail comes nearer the fuselage than gap."""
    if not X0 + 1 < p[0] < X1 - 1 or abs(p[2]) >= abs(q[2]) - .2: return p
    yc, r, w = section(p[0]); u = (np.linspace(p[1], p[1] + h + .03, 30) - yc) / (r + gap); z = ((w + gap) * np.sqrt(np.maximum(0, 1 - u * u))).max(); return np.array([p[0], p[1], np.sign(p[2]) * min(max(abs(p[2]), z), abs(q[2]) - .15)])
def rail(mat, P, h=1.07, mid=.55, toe=True, post=1.45, r=.0215):
    """Guard rail along a polyline of deck-edge points: bent top rail, mid rail, posts, toe board."""
    P = [np.asarray(p, float) for p in P]; P[0], P[-1] = clear_skin(P[0], P[1], h), clear_skin(P[-1], P[-2], h); up = np.array([0, 1.0, 0]); K.pipe(mat, [P[0]] + [p + up * h for p in P] + [P[-1]], r, 14, bend=.075); corner = False
    for a, b in zip(P[:-1], P[1:]):
        L = np.linalg.norm(b - a); n = max(1, int(round(L / post))); d = (b - a) / L; K.pipe(mat, [a + up * mid, b + up * mid], r * .85, 10)
        for i in range(n + 1):
            p = a + d * L * i / n
            if i == 0 and corner: q = p + (d - was) * .031 * .707; K.pipe(mat, [q, q + up * (h - .01)], r * .95, 12); K.lathe(mat, [(r * .95, -.03), (r * 1.12, -.026), (r * 1.2, -.012), (r * 1.05, .002)], q + up * h, seg=14)      # corner post, welded under the middle of the bend
            if 0 < i < n: K.pipe(mat, [p, p + up * (h - .01)], r * .95, 12)
            K.lathe('galv', [(r * 1.02, -.018), (r * 1.5, -.018), (r * 1.5, .018), (r * 1.02, .018)], p + up * mid, d, 14) if 0 < i < n else None
            if i == n and b is not P[-1]: continue
            K.box('galv', p + up * .006, (.09, .012, .075), .002); [K.bolt('steel', p + up * .012 + np.array(o), (0, 1, 0), .0065, .006) for o in ((.032, 0, .02), (-.032, 0, -.02))]
        if toe: s = np.array([-d[2], 0, d[0]]); K.box(mat, (a + b) / 2 + up * .06, (L - .05, .1, .006), .001, basis(d, up, np.cross(d, up)))
        corner = True; was = d
def floor_box(x, z, w=.36):
    """Where lines meet the services under the floor: a low cast box with a chequer lid and couplings on one side."""
    K.box('steel_dark', (x, .045, z), (w, .09, .2), .008); K.box('galv', (x, .0925, z), (w - .03, .006, .17), .002); [K.bolt('steel', (x + a * (w / 2 - .035), .095, z + b * .065), (0, 1, 0), .006, .005) for a in (-1, 1) for b in (-1, 1)]; K.box('line_yellow', (x, .0962, z), (w - .1, .0008, .03), 0)
def coupling(p, d, m='steel', r=.0105):
    """Quick coupling: knurled sleeve between two collars."""
    K.lathe(m, [(r * .6, -.034), (r * .86, -.032), (r * .86, -.012), (r * 1.12, -.01), (r * 1.12, .012), (r * .95, .014), (r * .95, .024), (r * .6, .03)], p, unit(np.asarray(d, float)), 16)
def deck(x0, x1, z0, z1, h, edge='orange', bays=5):
    w = (x1 - x0) / bays
    for i in range(bays): K.box('grating', (x0 + (i + .5) * w, h - .016, (z0 + z1) / 2), (w - .006, .032, z1 - z0 - .05), .002)
    for z, s in ((z0, 1), (z1, -1)): K.channel(edge, (x0, h - .075, z), (x1, h - .075, z), .148, .06, .006, side=s if s > 0 else -1)
    for x in (x0, x1): K.box(edge, (x, h - .075, (z0 + z1) / 2), (.012, .148, z1 - z0), .002)
    for i in range(1, bays): K.rtube(edge, (x0 + i * w, h - .075, z0 + .06), (x0 + i * w, h - .075, z1 - .06), .05, .08, .005)
def stand():
    K.zone = 'stand'; c = 'orange'; deck(P0, P1, PZ0, PZ1, PH, c, 5); zs = (PZ0 + .1, PZ1 - .1); xs = (P0 + .1, (P0 + P1) / 2, P1 - .1)
    # Rubber bumper along the skin side.
    K.pipe('rubber', [(P0, PH - .035, PZ0 - .022), (P1, PH - .035, PZ0 - .022)], .024, 10)
    for x in xs:
        for z in zs: K.rtube(c, (x, .19, z), (x, PH - .15, z), .08, .08, .008, up=(1, 0, 0)); K.caster((x, 0, z), .07, .045, yaw=.4 * (x + z)); K.box(c, (x, PH - .19, z), (.13, .08, .13), .006); K.pipe('galv', [(x + .075, .02, z + .02), (x + .075, .42, z + .02)], .014, 8); K.lathe('rubber', [(.0005, 0), (.045, 0), (.045, .014), (.014, .03)], (x + .075, .0, z + .02), seg=16); K.box('galv', (x + .06, .33, z + .02), (.06, .05, .05), .004)
    for z in zs:
        for a, b in ((xs[0], xs[1]), (xs[1], xs[2])): K.rtube(c, (a + .05, .34, z), (b - .05, .34, z), .05, .05); K.rtube(c, (a + .05, .4, z), (b - .05, PH - .2, z), .04, .04, .004)
    for x in xs: K.rtube(c, (x, .34, zs[0]), (x, .34, zs[1]), .05, .05)
    m = 'yellow'; e = .045; rail(m, [(P0 + 1e-3 + .01, PH, PZ1 - e), (P1 - e, PH, PZ1 - e), (P1 - e, PH, PZ0 + .06)], post=1.42); rail(m, [(P0 + .03, PH, PZ0 + .06), (P0 + .03, PH, SZ0 - .06)], toe=True)
    # Stairs: open treads with yellow nosings, plate stringers, bent handrails.
    run = (S1 - S0) / NR
    for k in range(1, NR + 1): y = k / NR * PH; x = S0 + (k - 1) * run; K.box('grating', (x + run / 2 + .004, y - .016, (SZ0 + SZ1) / 2), (run + .018, .032, SZ1 - SZ0 + .012), .002); K.box('yellow', (x + .012, y - .014, (SZ0 + SZ1) / 2), (.034, .034, SZ1 - SZ0 + .012), .003)
    sl = np.arctan2(PH, S1 - S0); L = np.hypot(PH, S1 - S0)
    for z, s in ((SZ0 - .012, -1), (SZ1 + .012, 1)):
        K.box(c, ((S0 + S1) / 2 - .02, PH / 2 - .06, z), (L + .02, .2, .012), .002, rotZ(sl)); K.box(c, ((S0 + S1) / 2 - .02 + .1 * np.sin(sl), PH / 2 - .06 - .1 * np.cos(sl), z + s * .02), (L, .01, .045), .001, rotZ(sl)); d = np.array([S1 - S0, PH, 0]) / L; h0 = np.array([S0 + .05, 0.02, z + s * .02])
        K.pipe(m, [h0, h0 + [0, .93, 0], np.array([S1 - .02, PH + .98, z + s * .02]), np.array([S1 - .02, PH, z + s * .02])], .0215, 12, bend=.12); K.pipe(m, [h0 + [0, .48, 0], (S1 - .02, PH + .53, z + s * .02)], .018, 10); q = h0 + d * L / 2; K.pipe(m, [q, q + [0, .93, 0]], .02, 10)
    sign('stand14', (-14.6, PH - .076, PZ1 + .012), (1, 0, 0), (0, 1, 0), 1.1, .2, 'gray_dark', .01); sign('load', (-12.4, PH - .076, PZ1 + .0018), (1, 0, 0), (0, 1, 0), .5, .125, None); sign('watch_step', (S0 + .4, .3, SZ1 + .02), (1, 0, 0), (0, 1, 0), .01, .01, None)
    K.box('floor_mat', (-14.6, PH + .006, 3.18), (2.6, .012, .82), .005)
    # Service panel on the end post: air, power, light; cables tied down the leg.
    x = P1 - .1; K.box('gray', (x + .07, PH + .62, PZ1 - .3), (.09, .36, .26), .006); K.box('plastic_red', (x + .12, PH + .7, PZ1 - .3), (.02, .04, .04), .008); [K.lathe('plastic_black', [(.0005, .028), (.026, .028), (.028, 0)], (x + .115, PH + .56, PZ1 - .37 + i * .07), (1, 0, 0), 12) for i in range(3)]
    K.pipe('cable_yellow', [(x + .08, PH + .44, PZ1 - .32), (x + .1, PH - .05, PZ1 - .12), (x + .09, .3, PZ1 - .02), (x + .4, .02, PZ1 + .5), (x + 1.4, .012, 6.4), (-9.6, .012, 9.2), (-9.47, .012, 10.45), (-9.47, .055, 10.79)], .009, 8, bend=.5); K.pipe('cable_blue', [(x + .08, PH + .44, PZ1 - .26), (x + .12, PH - .1, PZ1 - .08), (x + .13, .3, PZ1), (x + .55, .016, PZ1 + .6), (x + 1.7, .014, 6.6), (-9.2, .014, 9.1), (-9.33, .014, 10.45), (-9.33, .055, 10.79)], .011, 8, bend=.5)
    floor_box(-9.4, 10.88); [coupling((q, .055, 10.765), (0, 0, 1), 'steel', .015) for q in (-9.47, -9.33)]
    # Air for the drill: from the service panel down the post and along the deck to the coupling where the drill's own hose begins.
    K.pipe('air_hose', [(x + .06, PH + .45, PZ1 - .39), (x + .05, PH + .3, PZ1 - .41), (x - .04, PH + .1, PZ1 - .5), (x - .12, PH + .0085, PZ1 - .72), (-12.42, PH + .0085, 2.72), (-12.9, PH + .0085, 2.36), (-13.38, PH + .0095, 2.2)], .007, 10, bend=.28); coupling((x + .06, PH + .43, PZ1 - .39), (0, 1, 0), 'steel', .013); coupling((-13.395, PH + .0115, 2.2), (1, 0, -.06), 'steel', .0115)
def dock(x0, x1, z0, z1, levels, c='steel_blue', r='yellow', inner=1, stair=None, bays=None):
    """Multi-level access dock. inner: which z side faces the skin (no rail there)."""
    bays = bays or max(2, int(round((x1 - x0) / 2.2))); xs = np.linspace(x0 + .08, x1 - .08, max(2, int(round((x1 - x0) / 2.6)) + 1)); top = levels[-1]
    for x in xs:
        for z in (z0 + .08, z1 - .08): K.rtube(c, (x, .05, z), (x, top - .02, z), .12, .12, .01, up=(1, 0, 0)); K.box(c, (x, .02, z), (.3, .04, .3), .004); [K.bolt('steel', (x + a, .04, z + b), (0, 1, 0), .012, .014) for a in (-.1, .1) for b in (-.1, .1)]
    for h in levels:
        deck(x0, x1, z0, z1, h, c, bays); zo, zi = (z1, z0) if inner < 0 else (z0, z1); zo -= np.sign(zo - zi) * .05; rail(r, [(x0 + .05, h, zi), (x0 + .05, h, zo), (x1 - .05, h, zo), (x1 - .05, h, zi)], post=1.6)
    for a, b in zip(xs[:-1], xs[1:]):
        for lo, hi in zip([0.15] + list(levels[:-1]), levels): z = z0 + .08 if inner > 0 else z1 - .08; K.rtube(c, (a, lo + .1, z), (b, hi - .2, z), .05, .05, .004)
    lo = 0
    for i, h in enumerate(levels):   # ship ladders between levels
        n = int((h - lo) / .22); xx = x0 + .7 + (i % 2) * (x1 - x0 - 1.4); zz = (z0 + z1) / 2; w = .3
        if stair is not None: xx = stair
        for d in (-w, w): K.rtube(r, (xx + d, lo, zz + .5), (xx + d, h + .9, zz - .1), .05, .025, .004, up=(1, 0, 0))
        for k in range(1, n + 1): u = k / n; K.box('grating', (xx, lo + (h - lo) * u, zz + .5 - .4 * u), (2 * w + .014, .025, .115), .002)
        lo = h
def docks():
    K.zone = 'docks'; dock(-9.5, -5.3, 2.55, 4.7, [2.3], inner=-1); dock(-21.5, -4.5, -5.3, -2.95, [2.3, 4.6], inner=1); dock(19.5, 33.5, 2.9, 6.2, [2.6, 5.4, 8.6], inner=-1); dock(19.5, 33.5, -6.2, -2.9, [2.6, 5.4, 8.6], inner=1); dock(24.5, 35.5, .9, 3.2, [11.4], inner=-1, bays=5); dock(3.6, 11.5, 12.6 + 3.6, 19.5, [2.2], inner=-1)
    # Work platforms under the wing.
    for x, z, h in ((-3.5, 6.4, 1.2), (12.6, 9.0, 2.0), (12.9, -9, 2.0), (-2.6, -6.8, 1.2)):
        K.push(np.eye(3), (x, 0, z)); deck(-1.1, 1.1, -.7, .7, h, 'orange', 2); [K.rtube('orange', (a, h - .1, -.695), (a, h - .1, .695), .06, .1, .005) for a in (-1, 1)]; [K.rtube('orange', (a, .122, b), (a, h - .1, b), .07, .07, .006, up=(1, 0, 0)) for a in (-1, 1) for b in (-.6, .6)]; [K.caster((a, 0, b), .06) for a in (-1, 1) for b in (-.6, .6)]; rail('yellow', [(-1.05, h, -.65), (-1.05, h, .65), (1.05, h, .65), (1.05, h, -.65)], post=1.2); K.rtube('orange', (-1, .3, -.6), (1, .3, -.6), .05, .05); K.rtube('orange', (-1, .3, .6), (1, .3, .6), .05, .05); K.pop()
def cradle(x):
    K.zone = 'cradles'; c = 'yellow'; yc, r, w = section(x); K.push(t=(x, 0, 0))
    for z in (-1.47, 1.47):
        sy = yc - (r + .055) * np.sqrt(1 - (z / w) ** 2); s = np.sign(z); K.box(c, (0, .09, z), (1.3, .14, 1.2), .012); K.box(c, (0, .36, z), (.42, .42, .36), .012); K.lathe('chrome', [(.082, .5), (.082, sy - .1)], (0, 0, z), seg=24); K.lathe(c, [(.135, .3), (.135, .72), (.11, .75), (.11, .78), (.082, .78)], (0, 0, z), seg=24); K.box('steel_dark', (0, sy - .07, z), (.5, .1, .36), .012); K.box(c, (0, sy - .2, z), (.34, .16, .3), .01)
        for d in (-1, 1): K.rtube(c, (d * .52, .14, z + s * .4), (d * .12, .66, z), .06, .06, .006); [K.lathe('steel', [(.0005, .035), (.02, .035), (.03, .03), (.03, 0)], (d * .55, .16, z + e), seg=6) for e in (-.48, .48)]
        K.lathe('gray', [(.0005, 0), (.05, 0), (.05, .01), (.012, .01), (.012, .06), (.0005, .06)], (.209, .44, z), (1, 0, 0), 18); K.pipe('rubber', [(.2, .3, z + .1), (.5, .2, z + .2), (.62, .16, 0)], .012, 8, bend=.1); K.box('gray', (-.27, .42, z), (.12, .2, .22), .006); K.lathe('white_paint', [(.0005, .012), (.04, .012), (.045, 0)], (-.33, .46, z), (-1, 0, 0), 20)
    K.box(c, (0, .1, 0), (.42, .14, 2.2), .01); a = np.linspace(np.pi - .72, np.pi + .72, 33)
    f = lambda xx, o: np.array([[xx, (q := section(x + xx))[0] + (q[1] + o) * np.cos(t), (q[2] + o) * np.sin(t)] for t in a]); q = np.stack([f(-.48, .012), f(-.5, .02), f(-.5, .125), f(.5, .125), f(.5, .02), f(.48, .012)]); K.grid(c, q, double=True); K.grid('pad', np.stack([f(-.47, .006), f(.47, .006)]), double=True); K.grid('pad', np.stack([f(-.475, .004), f(-.475, .03)]), double=True); K.grid('pad', np.stack([f(.475, .004), f(.475, .03)]), double=True); K.pop()

# ═══════════════════════════════════════════════ work-cell fixtures
def kiosk():
    K.zone = 'kiosk'; x, z = -22.45, 9.4; g, d = 'powder_gray', 'plastic_black'; K.box('gray_dark', (x, .012, z), (.6, .024, .74), .006); K.box(g, (x - .06, .7, z), (.16, 1.36, .3), .014); K.box('gray_dark', (x + .0215, .7, z), (.004, 1.2, .2), .001)
    for a in (-.24, .24):
        for b in (-.31, .31): K.bolt('steel', (x + a, .024, z + b), (0, 1, 0), .012, .01)
    K.box(g, (x - .15, .62, z), (.12, .5, .42), .012); [K.box('gray_dark', (x - .15, .45 + .03 * i, z + .212), (.08, .008, .002), 0) for i in range(8)]; K.box(d, (x - .15, .62, z - .212), (.09, .3, .003), .001)
    # Articulated tray with keyboard, mouse and pad.
    T = rotZ(.12); K.box('gray_dark', (-22.08, 1.006, z), (.34, .012, .66), .004, T); K.box('steel_dark', (x + .1, .97, z), (.28, .04, .07), .008); keyboard((-22.1, 1.028, 9.42), T)
    K.box('rubber', (-22.08, 1.0145, 9.08), (.2, .003, .17), .001, T); mouse((-22.08, 1.016, 9.08), T @ rotY(np.pi + .12))
    # Monitor: thin bezel, stand arm, vents. The live screen is drawn by the app.
    K.box(d, (x + .024, 1.45, z), (.034, .386, .612), .008); K.box(d, (x - .01, 1.45, z), (.045, .26, .4), .018); K.box('gray_dark', (x - .045, 1.4, z), (.05, .12, .12), .008); K.box('led_green', (x + .042, 1.268, z - .25), (.002, .004, .014), 0); [K.box('rubber', (x - .033, 1.53, z + (i - 5) * .03), (.002, .05, .008), 0) for i in range(11)]
    K.box(d, (-22.235, 1.2, 8.96), (.03, .125, .08), .01); K.box('plastic_gray', (-22.218, 1.185, 8.96), (.004, .06, .056), .002); K.box('led_green', (-22.218, 1.243, 8.96), (.004, .006, .03), .001); K.box('steel_dark', (-22.253, 1.2, 8.96), (.007, .09, .06), .001)
    # Reader bracket: flange bolted to the column, bent tube under the monitor, reader screwed to its end plate, cable tied along it.
    K.box('steel_dark', (x - .06, 1.2, z - .1525), (.075, .1, .005), .001); [K.bolt('steel', (x - .06 + a, 1.2 + b, z - .155), (0, 0, -1), .006, .005) for a in (-.026, .026) for b in (-.036, .036)]
    K.pipe('gray_dark', [(x - .06, 1.2, z - .153), (x - .06, 1.2, 8.96), (-22.254, 1.2, 8.96)], .0135, 14, bend=.06)
    K.pipe('rubber', [(-22.252, 1.172, 8.96), (-22.268, 1.158, 8.96), (-22.3, 1.1825, 8.962), (-22.4, 1.1825, 8.962), (x - .062, 1.1825, 9.02), (x - .06, 1.1825, 9.16), (x - .058, 1.15, 9.2405), (x - .058, .9, 9.2455), (x - .1, .86, 9.2455)], .0035, 8, bend=.03); [K.pipe('plastic_black', [(q[0] + e[0], 1.2, q[1] + e[1]), (q[0] - e[0], 1.2, q[1] - e[1])], .0185, 14) for q, e in (((-22.36, 8.96), (.003, 0)), ((x - .06, 9.1), (0, .003)))]
    K.rtube('gray_dark', (x - .06, 1.38, z), (x - .06, 2.2, z), .04, .04, .004, up=(1, 0, 0)); sign('kiosk', (x - .015, 2.05, z), (0, 0, -1), (0, 1, 0), .92, .25, 'gray_dark', .02)
    K.pipe('gray_dark', [(x - .06, 2.19, z), (x - .06, 2.32, z)], .01, 8); K.lathe('gray_dark', [(.0005, .012), (.032, .012), (.033, .008), (.033, -.004), (.012, -.012), (.0005, -.012)], (x - .06, 2.312, z), seg=18); K.lathe('led_green', [(.0005, .1), (.026, .098), (.03, .07), (.03, 0)], (x - .06, 2.32, z), seg=18); K.lathe('led_amber', [(.03, .05), (.03, 0)], (x - .06, 2.265, z), seg=18) if False else None
    K.pipe('rubber', [(x - .15, .37, z + .1), (x - .3, .1, z + .1), (x - .5, .012, z + .3), (x - 1.0, .012, 10.6), (x - 1.0, .055, 10.8)], .008, 8, bend=.12); floor_box(x - 1.0, 10.89, .26); coupling((x - 1.0, .055, 10.78), (0, 0, 1), 'plastic_black', .013)
    K.box('floor_mat', (-21.72, .008, 9.4), (.8, .016, 1.1), .007)
def crib():
    K.zone = 'crib'; c = 'steel_navy'; x0, x1, z0, z1 = -27.95, -27.45, 5.9, 9.3; zs = (z0, z0 + (z1 - z0 - 1.0) / 2, z1 - 1.0)
    for z in zs + (z1,):
        for x in (x0 - .02, x1 - (.02 if z == z1 else 0)):
            K.rtube(c, (x, 0, z), (x, 2.27, z), .045, .045, .003, up=(1, 0, 0)); K.box('steel_dark', (x, .004, z), (.09, .008, .09), .002)
            for y in np.arange(.15, 2.2, .1): K.box('rubber', (x + (.0232 if x > x0 else -.0232), y, z), (.0008, .022, .009), 0)
        K.rtube(c, (x0, .35, z), (x1, .8, z), .03, .012, .001) if z != z1 else None
    for y in (.45, .95, 1.45, 1.95):
        K.box('galv', ((x0 + x1) / 2, y - .003, z0 + 1.2), (x1 - x0, .006, 2.38), .001); K.box(c, (x1 + .004, y - .03, z0 + 1.2), (.016, .055, 2.4), .003); K.box(c, (x0, y - .03, z0 + 1.2), (.016, .055, 2.4), .003); [K.box('galv', ((x0 + x1) / 2, y - .02, z0 + d), (x1 - x0, .025, .03), .001) for d in (.4, .8, 1.6, 2.0)]
        for i, d in enumerate((.3, .98 if y == 1.45 else .92, 1.5, 2.05 if y == 1.45 else 2.1)): sign({(1.45, 1): 'label8', (1.45, 3): 'label9'}.get((y, i), f'label{(i * 3 + int(y * 7)) % 8}'), (x1 + .0135, y - .03, z0 + d), (0, 0, -1), (0, 1, 0), .11, .04, None)
    K.box('gray', (x0 - .035, 1.11, (z0 + z1) / 2), (.012, 2.22, z1 - z0), .002)
    # Pull-out tote shelf on gas struts (a tote rests at 0.95 m).
    K.box('galv', (x1 + .215, .941, 7.6), (.455, .018, .54), .003); [K.box(c, (x1 + .215, .925, 7.6 + d), (.455, .05, .012), .002) for d in (-.265, .265)]; [K.pipe('steel', [(x1, .66, 7.6 + d), (x1 + .37, .905, 7.6 + d)], .011, 10) for d in (-.25, .25)]
    # Shadow board: foam-lined panel with outlines, pegs for the wrench and bit case.
    K.box(c, (x1 + .006, 1.45, 8.8), (.02, 1.12, 1.02), .004); sign('shadow', (x1 + .02, 1.45, 8.8), (0, 0, -1), (0, 1, 0), .98, 1.08, None)
    for z, y in ((8.86, 1.61), (8.8, 1.59), (8.51, 1.211), (8.59, 1.211)): K.pipe('chrome', [(x1 + .018, y, z), (x1 + .08, y, z), (x1 + .08, y + .02, z)], .0045, 8, bend=.012); K.lathe('steel', [(.0005, .004), (.012, .004), (.012, 0)], (x1 + .019, y, z), (1, 0, 0), 12)
    # Tools that always live on the board.
    first = len(K.parts)
    def spanner(z, y, L, a): R_ = rotX(a); q = np.array([x1 + .0248, y, z]); K.box('chrome', q, (.007, L, .017), .003, R_); K.lathe('chrome', [(.009, -.004), (.016, -.004), (.017, 0), (.016, .004), (.009, .004), (.009, -.004)], q + R_ @ np.array([0, L / 2 + .012, 0]), (1, 0, 0), 20); K.lathe('chrome', [(.007, -.004), (.017, -.004), (.018, 0), (.017, .004), (.007, .004)], q + R_ @ np.array([0, -L / 2 - .012, 0]), (1, 0, 0), 16)
    for i in range(6): spanner(9.22 - i * .048, 1.76 + i * .012, .20 - .018 * i, .06)
    for i in range(5): z = 9.2 - i * .052; K.lathe(['plastic_red', 'plastic_yellow', 'plastic_blue', 'plastic_black', 'plastic_red'][i], [(.0005, .1), (.012, .098), (.015, .08), (.012, .05), (.015, .02), (.012, 0), (.006, 0)], (x1 + .0355, 1.36, z), seg=12); K.pipe('chrome', [(x1 + .0355, 1.36, z), (x1 + .0355, 1.22, z)], .003, 6)
    X = x1 + .021; pin = lambda z, y, r=.0035: K.lathe('steel', [(.0005, .022), (r, .022), (r, 0)], (X, y, z), (1, 0, 0), 10)
    q = np.array([X + .012, 1.88, 8.5]); K.lathe('chrome', [(.0005, .004), (.030, .004), (.032, .002), (.032, -.003), (.0005, -.003)], q, (1, 0, 0), 32); K.pipe('chrome', [q + [0, -.03, 0], q + [0, -.150, 0]], .0028, 8); K.pipe('chrome', [q + [0, -.08, 0], q + [0, -.150, 0]], .0038, 8); K.lathe('plastic_red', [(.0005, 0), (.007, 0), (.0085, -.012), (.007, -.03), (.0085, -.05), (.0075, -.062), (.0005, -.064)], q + [0, -.145, 0], seg=14)
    y = 1.085; K.box('steel', (X + .006, y, 8.9), (.0035, .016, .235), .0006); K.extrude('steel', [(0, .008), (.012, .024), (.017, .024), (.017, -.040), (.012, -.043), (0, -.008)], (X + .004, y, 9.0), (X + .0078, y, 9.0)); K.box('gray_dark', (X + .008, y + .001, 8.955), (.011, .032, .062), .004); K.box('rubber', (X + .0137, y + .004, 8.955), (.001, .013, .034), .0003); K.extrude('steel', [(0, .008), (-.010, .024), (-.013, .024), (-.013, -.040), (-.009, -.043), (.004, -.008)], (X + .004, y, 8.985), (X + .0078, y, 8.985)); pin(8.985, y + .021); pin(8.83, y - .011)
    q = np.array([X + .019, 1.085, 9.14]); K.box('plastic_yellow', q, (.034, .072, .070), .012); K.box('rubber', q + [0, -.022, 0], (.0355, .030, .0715), .012); K.lathe('gray_dark', [(.0005, .002), (.022, .002), (.024, 0)], q + [.017, .004, 0], (1, 0, 0), 26); K.box('steel', q + [0, -.034, -.038], (.016, .010, .004), .001); [pin(9.14 + d, 1.045) for d in (-.02, .02)]
    q = np.array([X + .007, 1.115, 8.55]); [K.box('steel', q + rotX(a) @ np.array([0, -.052, 0]) + [i * .0007 - .003, 0, 0], (.0005, .088, .0125), .0002, rotX(a)) for i, a in enumerate(np.linspace(-.55, .55, 9))]; K.box('plastic_blue', q + [.005, .012, 0], (.004, .062, .020), .0018); K.box('plastic_blue', q + [-.005, .012, 0], (.004, .062, .020), .0018); K.lathe('steel', [(.0005, .009), (.006, .009), (.006, 0)], q + [0, -.010, 0], (1, 0, 0), 14); pin(8.55, 1.148)
    # What hangs here gives the board its painted outlines (tex.py).
    T = [v[t][..., [2, 1]] for z, m, v, n, t, uv, c in K.parts[first:]]
    for f, R_, o in (('wrench', np.eye(3), (-27.4, 1.62, 8.8)), ('bitcase', np.array([[0., 1, 0], [0, 0, -1], [-1, 0, 0]]), (-27.4, 1.278, 8.55))):   # as they hang when the study starts
        Z = np.load(f'{OUT}/props.npz') if os.path.exists(f'{OUT}/props.npz') else {'names': []}
        for i, (z, m) in enumerate(Z['names']): T += [(Z[f'{i}_v'][Z[f'{i}_t']] @ R_.T + o)[..., [2, 1]]] if z == f else []
    np.save(f'{OUT}/board.npy', np.concatenate(T).astype('f4'))
    # Drawer cabinet under the board; its worktop is at 0.75 m.
    xc, zc = (x0 + x1) / 2, 8.8; K.box('steel_blue', (xc, .39, zc), (.48, .66, .96), .008); K.box('rubber', (xc, .738, zc), (.5, .024, .98), .006); K.box('gray_dark', (xc, .03, zc), (.42, .06, .9), .004)
    for y, h in ((.13, .15), (.29, .15), (.43, .11), (.55, .1), (.655, .085)): K.box('steel_blue', (xc + .243, y + .005, zc), (.012, h - .012, .9), .004, tint=1.12); K.box('alu', (xc + .256, y + h / 2 - .02, zc), (.018, .016, .84), .005); sign(f'label{int(y * 20) % 8}', (xc + .2505, y - h * .12, zc + .33), (0, 0, -1), (0, 1, 0), .09, .03, None)
    # Open-front picking bins.
    cols = ['plastic_yellow', 'plastic_blue', 'plastic_gray', 'plastic_red']; k = 0
    for y in (.45, 1.95):
        for z in np.arange(z0 + .24, z1 - 1.15, .36):
            m = cols[(k * 3 + int(y)) % 4]; k += 1; w, dd, h = .30, .42, .17; c0 = np.array([(x0 + x1) / 2 + .02, y, z]); K.box(m, c0 + [0, .004, 0], (dd, .006, w), .002); K.box(m, c0 + [-dd / 2, h / 2, 0], (.006, h, w), .002)
            for s in (-1, 1): p = [(-dd / 2, 0), (dd / 2, 0), (dd / 2, .07), (dd / 2 - .12, h), (-dd / 2, h)]; K.push(t=c0 + [0, 0, s * w / 2 - .003]); K.extrude(m, p, (0, 0, -.003), (0, 0, .003)); K.pop(); K.box(m, c0 + [-.06, h, s * (w / 2 + .002)], (dd - .12, .01, .014), .003)
            K.box(m, c0 + [dd / 2, .036, 0], (.006, .07, w), .002); K.box(m, c0 + [dd / 2 + .006, .07, 0], (.018, .008, w), .003); sign(f'label{k % 8}', c0 + [dd / 2 + .004, .034, 0], (0, 0, -1), (0, 1, 0), .1, .036, None)
            heap = []
            for _ in range(70):      # loose hardware, each piece resting on the tray or on the pieces below it
                q = np.array([rng.uniform(-.17, .17), 0, rng.uniform(-.12, .12)]); q[1] = max([.0155] + [o[1] + np.sqrt(max(0, .019 ** 2 - (o[0] - q[0]) ** 2 - (o[2] - q[2]) ** 2)) for o in heap if np.hypot(o[0] - q[0], o[2] - q[2]) < .019]); heap.append(q); ax = rng.normal(size=3) * [1, .35, 1]; ax /= np.linalg.norm(ax); K.lathe(['steel', 'galv', 'primer'][k % 3], [(.0005, .02), (.008, .018), (.008, 0), (.0005, 0)], c0 + q - ax * .01, ax, 6)
    # Stored kit on the shelves the study leaves free: hard cases, cartons, tape rolls.
    def case_(m, x, y, z, d, h, w, lb=0, tint=1.0):
        K.box(m, (x, y + h * .29, z), (d, h * .58, w), .012, tint=tint); K.box(m, (x, y + h * .79, z), (d, h * .4, w), .012, tint=tint); K.box('rubber', (x, y + h * .587, z), (d - .008, .006, w - .008), .001); f = x + d / 2
        for e in (-.3, .3): K.box('steel', (f + .003, y + h * .59, z + e * w), (.008, min(.04, h * .4), .026), .002); K.box('steel_dark', (f + .008, y + h * .64, z + e * w), (.004, .012, .02), .001)
        K.pipe('plastic_black', [(f - .002, y + h * .42, z - .055), (f + .024, y + h * .42, z - .055), (f + .024, y + h * .42, z + .055), (f - .002, y + h * .42, z + .055)], .007, 8, bend=.014); sign(f'label{lb}', (f + .0012, y + h * .8, z), (0, 0, -1), (0, 1, 0), min(.09, w * .4), min(.032, h * .3), None)
    def carton(x, y, z, d, h, w, lb=0, m='card'): K.box(m, (x, y + h / 2, z), (d, h, w), .004); K.box('paper', (x, y + h + .0002, z), (d - .004, .0008, .045), 0) if m == 'card' else None; sign(f'label{lb}', (x + d / 2 + .0012, y + h * .55, z - w * .12), (0, 0, -1), (0, 1, 0), min(.1, w * .6), .036, None)
    case_('plastic_black', -27.71, 1.45, 6.1, .38, .1, .3, 1); case_('plastic_black', -27.715, 1.5505, 6.105, .38, .1, .3, 4); case_('plastic_gray', -27.7, 1.45, 6.47, .4, .22, .34, 2); carton(-27.7, 1.45, 7.29, .3, .13, .19, 5); carton(-27.71, 1.5808, 7.295, .28, .11, .18, 6)
    for i, m in enumerate(('paper', 'plastic_blue', 'paper', 'plastic_yellow')): K.lathe(m, [(.039, 0), (.057, 0), (.057, .024), (.039, .024), (.039, 0)], (-27.62 + .004 * (i % 2), 1.4502 + i * .0242, 7.545 + .003 * i), seg=26)
    carton(-27.74, 1.45, 7.6, .24, .16, .17, 7); case_('plastic_blue', -27.7, 1.45, 8.2, .36, .26, .1, 3)
    case_('tool_red', -27.7, .95, 6.16, .4, .17, .4, 0); case_('plastic_black', -27.7, 1.1205, 6.17, .36, .11, .34, 6); carton(-27.72, .95, 6.55, .3, .24, .26, 3); carton(-27.79, .95, 7.45, .26, .2, .3, 1); carton(-27.79, .95, 7.79, .26, .26, .3, 2, 'plastic_white'); case_('plastic_gray', -27.71, .95, 8.12, .38, .3, .22, 5)
    for z, s in ((z0 - .4, -1), (z1 + .4, 1)):     # wire-mesh side screens
        K.push(t=(x0 + .8, 0, z)); [K.rtube('galv', (a, 0, 0), (a, 2.42, 0), .04, .04, .003, up=(1, 0, 0)) for a in (-1, 1)]; [K.rtube('galv', (-1, y, 0), (1, y, 0), .04, .04, .003) for y in (.1, 1.25, 2.4)]
        for a in np.arange(-.95, .96, .05): K.pipe('galv', [(a, .1, .002), (a, 2.4, .002)], .0016, 4, caps=False)
        for y in np.arange(.15, 2.38, .05): K.pipe('galv', [(-1, y, -.002), (1, y, -.002)], .0016, 4, caps=False)
        K.pop()
    sign('crib', (x1 + .03, 2.45, 7.6), (0, 0, -1), (0, 1, 0), 1.6, .36, c, .03); [K.rtube(c, (x1, 2.2, z), (x1, 2.3, z), .03, .03, .002, up=(1, 0, 0)) for z in (7.0, 8.2)]
def bench():
    """Mobile tool cart; the padded top is the study's bench height."""
    K.zone = 'bench'; x, z, w, d, h = -17.6, 6.8, 1.6, .7, .92; c = 'bench_red'; K.box(c, (x, .5145, z), (w - .1, .729, d - .06), .01); K.box('gray_dark', (x, h - .0275, z), (w - .02, .033, d), .01); K.box('rubber', (x, h - .006, z), (w - .06, .012, d - .05), .004)
    for s in (-1, 1):      # lips keep tools from rolling off
        K.box('gray_dark', (x, h + .004, z + s * (d / 2 - .009)), (w - .02, .032, .016), .004)
    [K.box('gray_dark', (x + s * (w / 2 - .018), h + .004, z), (.016, .032, d), .004) for s in (-1, 1)]
    for s, zz in ((1, z + d / 2 - .03), (-1, z - d / 2 + .03)):
        for i, cx in enumerate((x - .37, x + .37)):
            ys = [(.23, .15), (.4, .15), (.545, .11), (.665, .1), (.775, .09)]
            for y, hh in ys: K.box(c, (cx, y, zz + s * .003), (.7, hh - .01, .012), .004, tint=1.08); K.box('alu', (cx, y + hh / 2 - .017, zz + s * .016), (.66, .018, .02), .006)
    [K.caster((x + a * (w / 2 - .14), 0, z + b * (d / 2 - .1)), .062, .04, yaw=.3 * a) for a in (-1, 1) for b in (-1, 1)]; xe = x + (w - .1) / 2
    for s in (-1, 1): K.box('gray_dark', (xe + .003, .75, z + s * .235), (.006, .075, .05), .001); K.box('gray_dark', (xe + .036, .756, z + s * .235), (.066, .034, .022), .005); K.lathe('gray_dark', [(.0005, -.013), (.019, -.013), (.021, -.01), (.021, .01), (.019, .013), (.0005, .013)], (xe + .07, .76, z + s * .235), (0, 0, 1), 20); [K.bolt('steel', (xe + .006, .75 + e, z + s * .235), (1, 0, 0), .0045, .004) for e in (-.028, .028)]
    K.pipe('chrome', [(xe + .07, .76, z - .29), (xe + .07, .76, z + .29)], .0135, 18, caps=False); [K.lathe('plastic_black', [(.0145, -.02), (.0155, -.018), (.0155, .008), (.013, .012), (.0005, .013)], (xe + .07, .76, z + s * .285), (0, 0, s), 18) for s in (-1, 1)]; K.box('gray_dark', (x, .145, z), (w - .16, .02, d - .1), .004); sign('cart7', (x - .55, .3, z + d / 2 - .016), (1, 0, 0), (0, 1, 0), .01, .01, None)
def panel_rack():
    K.zone = 'rack'; x, z = -14.6, 7.55; c = 'green_paint'; [K.rtube(c, (x + s * .6, .13, z - .33), (x + s * .6, .13, z + .33), .05, .05, .005) for s in (-1, 1)]; [K.rtube(c, (x - .6, .13, z + b), (x + .6, .13, z + b), .05, .05, .005) for b in (-.3, .3)]; [K.caster((x + a * .55, 0, z + b * .28), .0525) for a in (-1, 1) for b in (-1, 1)]
    for a in (-.55, .55): K.rtube(c, (x + a, .13, z + .27), (x + a, 1.07, z + .1), .04, .04, .004, up=(1, 0, 0)); K.box('pad', (x + a, .6, z + .155), (.045, .8, .02), .006, rotX(-np.arctan(.17 / .94))); K.box(c, (x + a, .16, z - .14), (.05, .05, .14), .005); K.box('pad', (x + a, .19, z - .14), (.052, .014, .12), .005)
    K.rtube(c, (x - .55, 1.05, z + .105), (x + .55, 1.05, z + .105), .035, .035); K.rtube(c, (x - .55, .6, z + .19), (x + .55, .6, z + .19), .03, .03); sign('rack', (x, .13, z - .3265), (-1, 0, 0), (0, 1, 0), .4, .045, None)
def qa_desk():
    K.zone = 'qa'; x, z = -6.3, 10.4; K.box('white_paint', (x - .07, 1.005, z), (.84, .03, 1.44), .006); K.box('gray_dark', (x - .07, .9885, z), (.8, .003, 1.4), .001)
    for s in (-1, 1): K.rtube('gray_dark', (x + .05, .044, z + s * .62), (x + .05, .99, z + s * .62), .07, .05, .006, up=(1, 0, 0)); K.box('gray_dark', (x + .05, .03, z + s * .62), (.62, .035, .06), .008); K.box('gray_dark', (x + .05, .965, z + s * .62), (.56, .03, .05), .004); [K.lathe('rubber', [(.0005, 0), (.02, 0), (.02, .014)], (x + .05 + d, 0, z + s * .62), seg=12) for d in (-.27, .27)]
    K.box('gray_dark', (x + .2, .75, z), (.02, .4, 1.2), .004); d = 'plastic_black'; keyboard((-6.68, 1.038, z), rotY(np.pi))
    K.box('rubber', (-6.64, 1.0215, z + .37), (.2, .003, .19), .001); mouse((-6.63, 1.023, z + .36), rotY(-.1)); K.box(d, (-6.342, 1.42, z), (.034, .37, .6), .008); K.box(d, (-6.31, 1.42, z), (.04, .24, .38), .016); K.box('gray_dark', (-6.27, 1.2, z), (.04, .36, .06), .008); K.box('gray_dark', (-6.29, 1.026, z), (.2, .012, .26), .005)
    K.box('gray_dark', (x + .33, .006, z), (.24, .012, .3), .003); K.rtube('gray_dark', (x + .33, .01, z), (x + .33, 2.70, z), .045, .045, .004, up=(1, 0, 0)); sign('quality', (x + .295, 2.54, z), (0, 0, 1), (0, 1, 0), 1.4, .34, 'gray_dark', .02)
    for i, (m, hh) in enumerate((('plastic_blue', .31), ('plastic_white', .3), ('plastic_blue', .31), ('plastic_red', .29), ('plastic_gray', .31))):      # ring binders: boards, spine, the paper between them
        c, y0, lean = z + .36 + i * .058, 1.0205, (0, .004, -.003, .005, 0)[i]; T = rotY(lean * 9); at = lambda a, b, d: np.array([x + .16, y0, c]) + T @ np.array([a, b, d])
        for e in (-1, 1): K.box(m, at(0, hh / 2, e * .0235), (.26, hh, .0032), .0012, T)
        K.box(m, at(-.1284, hh / 2, 0), (.0032, hh, .05), .0014, T); K.box('paper', at(.006, .012 + .1485, -.002), (.214, .297, .034 - .004 * (i % 3)), .0015, T, tint=.93)
        for k in range(3): K.box('paper', at(.112 + .004 * k, .012 + .11 + .06 * k, -.012 + .011 * k), (.022, .04, .0008), .0002, T, tint=(.8, .95, .7)[k])
        K.lathe('steel', [(.0135, -.001), (.0135, .0022), (.0105, .0022), (.0105, -.001)], at(-.13, .055, 0), T @ np.array([-1., 0, 0]), 24); K.lathe('rubber', [(.0005, .0004), (.0106, .0004)], at(-.13, .055, 0), T @ np.array([-1., 0, 0]), 20); sign(f'label{i}', at(-.1302, hh * .62, 0), T @ np.array([0, 1., 0]), T @ np.array([0, 0, -1.]), .1, .034, None)
    K.box('plastic_gray', (x + .12, 1.09, z - .5), (.34, .14, .3), .012); K.box('paper', (x - .02, 1.165, z - .5), (.2, .006, .21), .001); K.box('paper', (x - .16, 1.024, z - .42), (.297, .006, .21), .001, rotY(.12)); K.lathe('plastic_blue', [(.0005, .004), (.030, .004), (.031, 0), (.036, .001), (.0395, .012), (.041, .092), (.0405, .095), (.0385, .095), (.0375, .09), (.036, .012), (.03, .008), (.0005, .008)], (x - .2, 1.02, z + .58), seg=40); K.lathe('rubber', [(.0005, .078), (.0374, .078)], (x - .2, 1.02, z + .58), seg=30)
    K.pipe('plastic_blue', [(x - .2 + .038 * np.cos(.5), 1.02 + .078, z + .58 + .038 * np.sin(.5)), (x - .2 + .068 * np.cos(.5), 1.02 + .076, z + .58 + .068 * np.sin(.5)), (x - .2 + .066 * np.cos(.5), 1.02 + .032, z + .58 + .066 * np.sin(.5)), (x - .2 + .037 * np.cos(.5), 1.02 + .022, z + .58 + .037 * np.sin(.5))], .0046, 10, bend=.014)
    K.lathe('gray_dark', [(.0005, 0), (.036, 0), (.037, .1), (.0345, .1), (.034, .004), (.0005, .004)], (x - .035, 1.02, z + .375), seg=28)
    for k, (m, a, b) in enumerate((('plastic_blue', .13, .3), ('plastic_red', -.1, 1.9), ('plastic_black', .16, 3.4), ('plastic_yellow', -.12, 4.6))): e = np.array([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)]); f = np.array([x - .035, 1.026, z + .375]) - e * [1, 0, 1] * .03; K.pipe(m, [f, f + e * .142], .0038, 8)
    for k in range(3): K.box('paper', (x - .17 - .01 * k, 1.0272 + .0011 * k, z - .43 + .012 * k), (.297, .001, .21), .0002, rotY(.12 - .09 * k), tint=.97)
    K.box('plastic_black', (x + .12, 1.09, z - .652), (.2, .05, .004), .001); K.box('floor_mat', (-7.05, .008, 10.4), (.8, .016, 1.3), .007)
    # Magnifier lamp and gauge blocks.
    K.lathe('gray_dark', [(.0005, .022), (.055, .02), (.06, 0)], (x + .22, 1.02, z - .66), seg=28); K.pipe('gray_dark', [(x + .22, 1.03, z - .66), (x + .27, 1.36, z - .70)], .007, 10); K.pipe('gray_dark', [(x + .27, 1.36, z - .70), (x + .02, 1.50, z - .68)], .007, 10); K.lathe('steel', [(.0005, .014), (.012, .014), (.012, -.014), (.0005, -.014)], (x + .27, 1.36, z - .70), (0, 0, 1), 16)
    K.lathe('gray_dark', [(.0005, .075), (.016, .075), (.022, .06), (.026, .03), (.058, -.03), (.060, -.036), (.056, -.036), (.024, .024), (.0005, .03)], (x + .0, 1.47, z - .68), (.35, 1, 0), 32)      # its shade

# ═══════════════════════════════════════════════ line-side equipment
def cart(x, z, yaw, c='steel_blue', shelves=(.25, .62, 1.0), w=1.3, d=.65, load=True, h=1.12):
    K.push(rotY(yaw), (x, 0, z)); [K.rtube(c, (a * (w / 2 - .025), .122, b * (d / 2 - .025)), (a * (w / 2 - .025), h, b * (d / 2 - .025)), .04, .04, .004, up=(1, 0, 0)) for a in (-1, 1) for b in (-1, 1)]; [K.caster((a * (w / 2 - .05), 0, b * (d / 2 - .05)), .06) for a in (-1, 1) for b in (-1, 1)]
    for y in shelves:
        K.box('galv', (0, y, 0), (w - .02, .012, d - .02), .002); K.box(c, (0, y - .01, d / 2 - .01), (w, .045, .012), .002); K.box(c, (0, y - .01, -d / 2 + .01), (w, .045, .012), .002)
        if load:
            xx = -w / 2 + .1
            while xx < w / 2 - .25:
                k = rng.random(); a = .18 + .22 * rng.random(); hh = .08 + .2 * rng.random(); m = ['plastic_blue', 'plastic_gray', 'plastic_yellow', 'card', 'plastic_red', 'plastic_black', 'primer'][int(k * 7)]; a = min(a, w / 2 - .06 - xx)
                if y + hh < h + .12 or y == shelves[-1]: K.box(m, (xx + a / 2, y + .006 + hh / 2, rng.uniform(-.04, .04)), (a, hh, .3 + .2 * rng.random()), .012, rotY(rng.normal() * .05)); sign(f'label{int(k * 80) % 8}', (xx + a / 2, y + .006 + hh * .5, .29), (1, 0, 0), (0, 1, 0), .09, .035, None) if False else None
                xx += a + .03 + .08 * rng.random()
    K.pipe('chrome', [(-w / 2 + .02, h - .12, -d / 2 + .03), (-w / 2 - .12, h - .06, -d / 2 + .06), (-w / 2 - .12, h - .06, d / 2 - .06), (-w / 2 + .02, h - .12, d / 2 - .03)], .014, 10, bend=.05); K.pop()
def workcell(x, z, yaw):
    """Bench with monitor, task light, bins, stool — the computer cells that line the assembly bay."""
    K.push(rotY(yaw), (x, 0, z)); K.box('wood', (0, .93, 0), (2.4, .04, .8), .006); [K.rtube('gray', (a, 0, b), (a, .915, b), .06, .06, .006, up=(1, 0, 0)) for a in (-1.12, 1.12) for b in (-.32, .32)]; [K.rtube('gray', (a, .9, -.36), (a, 2.25, -.36), .06, .06, .006, up=(1, 0, 0)) for a in (-1.12, 1.12)]; K.rtube('gray', (-1.12, 2.2, -.36), (1.12, 2.2, -.36), .06, .06); K.box('gray', (0, 1.5, -.35), (2.2, .9, .012), .002); K.box('lamp_body', (0, 2.12, .1), (1.6, .05, .16), .008); K.plate('light_office', (0, 2.094, .1), (1, 0, 0), (0, 0, 1), 1.5, .1, ((0, 0), (1, 1)), .001); [K.rtube('gray', (a, 2.2, -.36), (a, 2.16, .1), .03, .03) for a in (-.7, .7)]
    K.box('plastic_black', (-.6, 1.42, -.22), (.62, .37, .03), .006); screen(f'scr{int(abs(x * 7)) % 4}', (-.6, 1.42, -.204), (1, 0, 0), (0, 1, 0), .59, .34); K.box('gray_dark', (-.6, 1.17, -.255), (.05, .44, .03), .004); K.box('gray_dark', (-.6, 1.36, -.241), (.12, .12, .016), .003); K.box('gray_dark', (-.6, .956, -.2), (.24, .012, .2), .004); K.box('plastic_black', (-.6, .96, .08), (.44, .018, .14), .004); K.box('plastic_black', (-.27, .965, .1), (.06, .026, .1), .012)
    for i in range(6): K.box(['plastic_blue', 'plastic_yellow', 'plastic_red'][i % 3], (.15 + (i % 3) * .3, 1.28 + (i // 3) * .24, -.26), (.26, .15, .16), .012)
    K.box('gray_dark', (.75, .016, .02), (.52, .032, .58), .003); K.box('red_paint', (.75, .45, .02), (.6, .84, .66), .008); [K.box('alu', (.75, .2 + i * .16, .36), (.5, .018, .02), .005) for i in range(5)]; K.box('foam', (.4, .965, .1), (.5, .03, .34), .006)
    K.pipe('chrome', [(-.35, .06, .75), (-.35, .62, .75)], .022, 12); K.lathe('plastic_black', [(.0005, .06), (.17, .06), (.19, .04), (.18, .0), (.0005, 0)], (-.35, .62, .75), seg=28); [K.pipe('gray_dark', [(-.35, .1, .75), (-.35 + .26 * np.cos(a), .05, .75 + .26 * np.sin(a))], .014, 8) for a in np.arange(5) * 2 * np.pi / 5]; [K.caster((-.35 + .26 * np.cos(a), 0, .75 + .26 * np.sin(a)), .024, .02, a) for a in np.arange(5) * 2 * np.pi / 5]; K.pop()
def equipment():
    K.zone = 'line'
    for x, z, y, c in ((-30.5, 11.2, 0.1, 'steel_blue'), (-9.4, 16.4, 0, 'gray'), (3.4, 10.4, 1.5, 'steel_blue')): cart(x, z, y, c)
    for x, z, y in ((-30, 18.8, np.pi), (-24.5, 18.8, np.pi), (-17.8, 18.8, np.pi), (-6, 18.8, np.pi), (-36.5, 18.8, np.pi), (17, 18.8, np.pi), (24, 18.8, np.pi), (31, 18.8, np.pi)): workcell(x, z, y)
    for x, z, y in ((-44, 24.8, np.pi), (-33, 24.8, np.pi), (-22, 24.8, np.pi), (-11, 24.8, np.pi), (2, 24.8, np.pi), (13, 24.8, np.pi), (24, 24.8, np.pi), (35, 24.8, np.pi)): stock.shelving(K, sign, x, z, y)
    for x, z, y in ((-31.4, 3.4, np.pi / 2), (-34.4, 10.6, np.pi / 2)): stock.shelving(K, sign, x, z, y, 2, 4.35)
    # Extinguisher point, waste drums, FOD bins, cones, signage.
    for x, z in ((-23.35, 11.35), (-8.3, 5.9), (20, 15.4)): K.lathe('red_paint', [(.0005, .02), (.07, .02), (.078, .05), (.078, .46), (.06, .53), (.022, .56), (.022, .6), (.0005, .6)], (x, 0, z), seg=22); K.box('steel_dark', (x, .62, z), (.03, .05, .03), .004); K.box('plastic_black', (x + .04, .65, z), (.13, .014, .022), .004); K.pipe('rubber', [(x + .02, .6, z), (x + .1, .5, z), (x + .09, .2, z)], .01, 8, bend=.06); K.box('red_paint', (x, .01, z), (.2, .02, .2), .004)
    for i, (x, z) in enumerate(((-9.3, 5.95), (-9.3, 6.52), (-31.8, 14.0), (-31.8, 14.6), (6, 15.5))): K.lathe(['plastic_blue', 'plastic_yellow'][i % 2], [(.0005, 0), (.2, 0), (.23, .62), (.245, .63), (.245, .66), (.225, .66), (.21, .6)], (x, 0, z), seg=28); sign('fod' if i % 2 == 0 else 'waste', (x, .36, z + .222), (1, 0, 0), (0, 1, 0), .2, .2, None)
    for x, z in ((-23.4, 4.3), (-28.9, 3.7), (-10.4, 9.2), (-3.4, 12.0)): K.lathe('orange', [(.145, .03), (.13, .035), (.03, .68), (.022, .7), (.0005, .7)], (x, 0, z), seg=22); K.box('orange', (x, .015, z), (.36, .03, .36), .01); K.lathe('white_paint', [(.0966, .26), (.0811, .36)], (x, 0, z), seg=22); K.lathe('white_paint', [(.0703, .43), (.061, .49)], (x, 0, z), seg=22)
    for x in (-19.6, -13.2): K.push(t=(x, 0, 12.0)); K.box('gray_dark', (0, .02, 0), (.5, .04, .4), .01); K.rtube('gray_dark', (0, .04, 0), (0, 1.75, 0), .04, .04, .004, up=(1, 0, 0)); sign('safety' if x < -15 else 'standards', (0, 1.35, .03), (1, 0, 0), (0, 1, 0), .62, .84, 'gray', .02); sign('safety' if x < -15 else 'standards', (0, 1.35, -.03), (-1, 0, 0), (0, 1, 0), .62, .84, 'gray', .02); K.pop()
    # Hanging bay signs along the aisle, tool balancers and hose reels above the stand.
    K.zone = 'overhead'
    for i, x in enumerate((-34, -14.6, 6, 28)): [K.pipe('steel_dark', [(x + d, 7.7, 12.4), (x + d, HY, 12.4)], .006, 4) for d in (-1.3, 1.3)]; sign(f'pos{i}', (x, 7.2, 12.42), (1, 0, 0), (0, 1, 0), 3.2, 1.0, 'office_dark', .05); sign(f'pos{i}', (x, 7.2, 12.367), (-1, 0, 0), (0, 1, 0), 3.2, 1.0, None)
    # A monorail over the stand carries light, air and balancers.
    for z in (5.2,): K.ibeam('crane_green', (-22, 7.55, z), (-4.5, 7.55, z), .2, .1, .01, .007); [K.rtube('crane_green', (x, 7.65, z), (x, HY, z), .06, .06, .006, up=(1, 0, 0)) for x in (-21, -13, -5.5)]
    for x in (-18.4, -16.4, -14.4, -12.4, -10.4): K.box('lamp_body', (x, 7.15, 4.7), (1.3, .08, .3), .01, rotX(-.45)); q = rotX(-.45); K.plate('light', np.array([x, 7.15, 4.7]) + q @ np.array([0, -.042, 0]), (1, 0, 0), q @ np.array([0, 0, 1.0]), 1.2, .22, ((0, 0), (1, 1)), .0); K.rtube('crane_green', (x, 7.46, 5.2), (x, 7.2, 4.74), .03, .03)
    for x in (-15.9, -13.1): K.lathe('steel_blue', [(.0005, -.07), (.17, -.07), (.17, -.05), (.12, -.05), (.12, .05), (.17, .05), (.17, .07), (.0005, .07)], (x, 7.22, 5.2), (0, 0, 1), 26); K.box('steel_blue', (x, 7.4, 5.2), (.06, .16, .1), .006)
    # Wall equipment on the columns nearest the cell.
    K.zone = 'line'
    for x, z in ((-29.4, 16.4), (12, 15.8)): K.box('gray', (x, .95, z), (.8, 1.9, .5), .01); K.box('gray', (x, .95, z - .253), (.74, 1.8, .008), .003, tint=1.06); K.box('plastic_black', (x + .3, 1.0, z - .264), (.03, .14, .02), .006); sign('danger', (x - .1, 1.45, z - .26), (-1, 0, 0), (0, 1, 0), .22, .15, None); K.lathe('led_green', [(.0005, .01), (.012, .01), (.012, 0)], (x + .2, 1.72, z - .258), (0, 0, -1), 12)
    # Wing jacks and stairs get company: nose jack, tow bar, ground power cart, step ladder.
    K.push(rotY(.4), (-28.2, 0, -3.4)); K.box('yellow', (0, .62, 0), (1.8, .62, .9), .03); K.box('gray_dark', (0, .3, 0), (1.72, .06, .82), .006); K.box('gray_dark', (0, .945, 0), (1.74, .035, .84), .01); K.box('yellow', (.55, 1.0, 0), (.6, .09, .8), .02)      # ground power cart
    for a in (-.6, .6):
        K.pipe('steel_dark', [(a, .18, -.4), (a, .18, .4)], .018, 10); K.box('steel_dark', (a, .235, 0), (.2, .08, .5), .008)
        for s in (-1, 1): K.lathe('rubber', [(.105, -.045), (.165, -.048), (.18, -.03), (.18, .03), (.165, .048), (.105, .045)], (a, .18, s * .42), (0, 0, 1), 36); K.lathe('gray', [(.0005, .03), (.03, .03), (.034, .012), (.07, .008), (.105, .03), (.112, .046), (.112, -.046), (.0005, -.046)], (a, .18, s * .42), (0, 0, s), 30); [K.bolt('steel', (a + .05 * np.cos(t), .18 + .05 * np.sin(t), s * .43), (0, 0, s), .006, .007) for t in np.arange(5) * 2 * np.pi / 5]
    for s in (-1, 1): K.box('rubber', (-.35, .62, s * .4505), (.78, .36, .004), .001); [K.box('yellow', (-.35, .47 + i * .05, s * .456), (.76, .03, .012), .003, rotX(s * .6)) for i in range(7)]; K.box('gray_dark', (.5, .66, s * .4515), (.4, .3, .006), .002); [K.lathe('plastic_black', [(.0005, .02), (.034, .02), (.038, 0)], (.4 + .2 * i, .62, s * .454), (0, 0, s), 20) for i in range(2)]; sign('danger', (.5, .76, s * .4552), (s, 0, 0), (0, 1, 0), .12, .082, None)
    K.pipe('yellow', [(.86, .3, .16), (1.35, .16, .02), (1.9, .06, 0)], .02, 10, bend=.1); K.pipe('yellow', [(.86, .3, -.16), (1.35, .16, -.02), (1.9, .06, 0)], .02, 10, bend=.1); a = np.linspace(0, 2 * np.pi, 25)[:-1]; K.pipe('steel_dark', np.stack([1.95 + .05 * np.cos(a), .03 + .02 * np.cos(a) * -1, .05 * np.sin(a)], 1), .012, 8, closed=True)
    [K.pipe('plastic_black', np.stack([-.45 + (.2 + .012 * k) * np.cos(a), 1.0 + .02 * k + .01 * np.sin(2 * a), (.2 + .01 * k) * np.sin(a)], 1), .017, 9, closed=True) for k in range(4)]; K.pop()
    K.push(rotY(-.25), (-8.7, 0, 7.3)); w = .28      # step ladder: rails, treads, rear frame hinged under the top step, spreaders
    for s in (-1, 1):
        f = lambda u: np.array([s * w * (1 - .28 * u), 1.88 * u, .42 - .34 * u]); g = lambda u: np.array([s * w * (1 - .28 * u) * .93, 1.88 * u, -.46 + .40 * u]); K.rtube('plastic_yellow', f(0) + [0, .02, 0], f(1), .026, .07, .004, up=(1, 0, 0)); K.rtube('plastic_yellow', g(0) + [0, .02, 0], g(1), .024, .045, .003, up=(1, 0, 0)); K.box('steel', (s * w * .70, 1.84, .03), (.006, .1, .17), .002); [K.box('rubber', q(0) + [0, .015, 0], (.04, .03, .085), .006) for q in (f, g)]; p, q = f(.5), g(.5); K.rtube('steel', p + [-s * .016, 0, 0], (p + q) / 2 + [-s * .016, -.02, 0], .004, .02, .001); K.rtube('steel', q + [-s * .016, 0, 0], (p + q) / 2 + [-s * .016, -.02, 0], .004, .02, .001)
    for i in range(1, 7): u = i / 6.6; K.box('alu', (0, 1.88 * u, .42 - .34 * u), (2 * w * (1 - .28 * u) - .02, .024, .085), .003); K.rtube('alu', (-w * (1 - .28 * u) * .93, 1.88 * u, -.46 + .40 * u), (w * (1 - .28 * u) * .93, 1.88 * u, -.46 + .40 * u), .02, .02, .003) if i % 2 else None
    K.box('plastic_yellow', (0, 1.9, .03), (.46, .05, .25), .012); K.pop()


if __name__ == '__main__':
    hall(); aircraft(); stand(); docks(); [cradle(x) for x in (-19.1, -7.5, 19)]; barrel(-52, 7.3, -1.5, 0); kiosk(); crib(); bench(); panel_rack(); qa_desk(); equipment(); stock.dress(K, sign)
    out = {}; zones = {}
    for z, m, v, n, t, uv, c in K.parts: zones.setdefault((z, m), []).append((v, n, t, uv, c))
    names = []; tri = 0; by = {}
    for i, ((z, m), L) in enumerate(sorted(zones.items())):
        o = np.cumsum([0] + [len(q[0]) for q in L]); names.append((z, m)); out[f'{i}_v'] = np.concatenate([q[0] for q in L]).astype('f4'); out[f'{i}_n'] = np.concatenate([q[1] for q in L]).astype('f4'); out[f'{i}_t'] = np.concatenate([q[2] + a for q, a in zip(L, o)]).astype('i4'); out[f'{i}_uv'] = np.concatenate([q[3] for q in L]).astype('f4'); out[f'{i}_c'] = np.concatenate([q[4] for q in L]).astype('f4'); k = len(out[f'{i}_t']); tri += k; by[z] = by.get(z, 0) + k
    np.savez(f'{OUT}/set.npz', names=np.array(names), **out); print('tris', tri, {k: v for k, v in sorted(by.items(), key=lambda q: -q[1])})

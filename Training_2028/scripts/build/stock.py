"""What a working hall is full of: stock on pallets, kit carts, wrapped cabin units, covers, ducts and cords.

Everything stands outside the study's work cell; nothing here is ever touched by the crew.
"""
import numpy as np
from kit import *
rng = np.random.default_rng(41)
U = rng.uniform
pick = lambda *a: a[int(rng.integers(len(a)))]
DOWN = (1, 0, 0), (0, 1, 0)      # label facing +z in the group's own frame

def carton(K, sign, c, s, yaw=0.0, lb=None):
    """Shipping carton: taped along the top and over the front edge, one label."""
    c, s = np.array(c, float), np.array(s, float); T = rotY(yaw); k = U(.80, 1.12); K.box('card', c, s, .005, T, tint=k); at = lambda a, b, d: c + T @ np.array([a, b, d]) * s / 2; w = .05
    K.box('tape', at(0, 1, 0) + [0, .0004, 0], (w, .0008, s[2] - .008), 0, T); K.box('tape', at(0, 1, 1) + T @ np.array([0, -.035, .0004]), (w, .07, .0008), 0, T)
    if lb is not None: sign(f'label{lb % 8}', at(U(-.4, .4), U(-.2, .2), 1) + T @ np.array([0, 0, .0012]), T @ np.array([1., 0, 0]), (0, 1, 0), min(.15, s[0] * .5), min(.055, s[1] * .4), None)
def pallet(K, c, w=1.15, d=.95):
    x, y, z = c; k = U(.75, 1.1)
    for a in np.linspace(-1, 1, 7): K.box('wood', (x + a * (w / 2 - .05), y + .121, z), (.092, .018, d), .002, tint=k * U(.86, 1.12))
    for b in (-1, 0, 1): K.box('wood', (x, y + .065, z + b * (d / 2 - .03)), (w, .09, .045), .002, tint=k * .9)
    for a in (-1, 0, 1): K.box('wood', (x + a * (w / 2 - .05), y + .01, z), (.092, .018, d), .002, tint=k * U(.8, 1.0))
    return y + .131
def tote(K, m, c, w=.6, h=.28, d=.4, yaw=0.0):
    T = rotY(yaw); c = np.array(c, float); K.box(m, c + [0, h * .47, 0], (w - .03, h * .94, d - .03), .012, T); K.box(m, c + [0, h - .02, 0], (w, .04, d), .008, T, tint=1.1); K.box(m, c + [0, h * .5, 0], (w - .012, .012, d - .012), .003, T); K.box('rubber', c + T @ np.array([0, h * .72, d / 2 - .0128]), (.11, .03, .004), .001, T)
def load(K, sign, x, y, z, room, w=1.12, d=.92):
    """One pallet with something on it, no taller than the room above."""
    y = pallet(K, (x, y, z), w, d); room -= .16; kind = rng.random()
    if kind < .42:      # cartons, the top layer not always complete
        a, h, b = pick((.38, .27, .46), (.56, .34, .46), (.38, .40, .305), (.28, .22, .305)); nx, nz, ny = int(w / a), int((d + .02) / b), max(1, min(int(room * U(.55, 1) / h), 5))
        for j in range(ny):
            for i in range(nx):
                for k in range(nz):
                    if j == ny - 1 and rng.random() < .4: continue
                    if k < nz - 1 and j < ny - 1 and 0 < i < nx - 1: continue       # never seen
                    carton(K, sign, (x + (i - (nx - 1) / 2) * (a + .006) + U(-.005, .005), y + (j + .5) * h + .001 * j, z + (k - (nz - 1) / 2) * (b + .005) + U(-.006, .006)), (a, h - .002, b), U(-.02, .02), int(rng.integers(8)) if k == nz - 1 and rng.random() < .7 else None)
    elif kind < .62:    # shrink-wrapped
        h = min(room, U(.7, 1.25)); K.box(pick('wrap', 'wrap_card'), (x, y + h / 2, z), (w - .06, h, d - .06), .035, tint=U(.86, 1.05)); sign(f'label{int(rng.integers(8))}', (x + U(-.2, .2), y + h * .6, z + d / 2 - .027), *DOWN, .21, .075, None)
        for a in (-.25, .25): K.box('strapping', (x + a, y + h / 2, z), (.014, h + .006, d - .052), .001)
    elif kind < .76:    # plywood crate with battens
        h = min(room, U(.5, 1.0)); W, D = w - .05, d - .05; K.box('crate', (x, y + h / 2, z), (W, h, D), .002, tint=U(.85, 1.1)); s = .07
        for e in (-1, 1):
            K.box('wood', (x, y + (h / 2 - s / 2) * e + h / 2, z + D / 2 + .009), (W, s, .018), .002); K.box('wood', (x + e * (W / 2 - s / 2), y + h / 2, z + D / 2 + .009), (s, h - 2 * s, .018), .002); K.box('wood', (x + e * (W / 2 + .009), y + h / 2, z), (.018, h, s), .002)
        K.box('wood', (x, y + h / 2, z + D / 2 + .009), (np.hypot(W - 2 * s, h - 2 * s), s, .017), .002, rotZ(np.arctan2(h - 2 * s, W - 2 * s))); sign(f'label{int(rng.integers(8))}', (x + W * .22, y + h * .72, z + D / 2 + .0195), *DOWN, .16, .06, None)
    elif kind < .95:    # stacked totes
        m = pick('plastic_blue', 'plastic_gray', 'plastic_gray', 'plastic_navy'); n = max(1, min(int(room / .285), int(rng.integers(2, 5))))
        for i in (-1, 1):
            for k in (-1, 1): [tote(K, m, (x + i * .29, y + j * .272, z + k * .215), .56, .28, .41, U(-.012, .012)) for j in range(n - int(rng.random() < .35))]

def shelving(K, sign, x, z, yaw, n=3, h=4.2, c='steel_blue'):
    """Pallet racking: uprights with bracing, step beams with clips, wire decks, pallets with stock."""
    K.push(rotY(yaw), (x, 0, z)); w = 2.7; L = (.15, 1.5, 2.8, 4.0)
    for i in range(n + 1):
        for b in (-.5, .5): K.rtube(c, (i * w, 0, b), (i * w, h, b), .09, .07, .008, up=(1, 0, 0)); K.box(c, (i * w, .004, b), (.15, .008, .13), .002); [K.bolt('steel', (i * w + a, .008, b + .045 * np.sign(b)), (0, 1, 0), .008, .01) for a in (-.055, .055)]
        for k, y in enumerate(np.arange(.3, h - .7, .9)): K.rtube(c, (i * w, y + .7 * (k % 2), -.5), (i * w, y + .7 * (1 - k % 2), .5), .035, .03, .002)
        K.box('line_yellow', (i * w, .23, .575), (.13, .42, .045), .012); K.box('line_yellow', (i * w, .02, .575), (.16, .04, .09), .004)
    for l, y in enumerate(L):
        for b in (-.5, .5):
            K.box('orange', (n * w / 2, y, b), (n * w - .09, .11, .05), .004)
            for i in range(n + 1): [K.box('orange', (i * w + e * .052, y - .01, b + .03 * np.sign(b)), (.012, .17, .05), .002) for e in (-1, 1) if 0 <= i * w + e * .1 <= n * w]
        for i in range(n):
            K.box('galv', (i * w + w / 2, y + .058, 0), (w - .12, .008, .98), 0); room = (L[l + 1] - .055 if l < 3 else 5.2) - y - .066
            if rng.random() < .5: sign(f'label{int(rng.integers(8))}', (i * w + w / 2 + U(-.6, .6), y, .5262), *DOWN, .16, .06, None)
            for q in (-1, 1):
                if rng.random() < .84: load(K, sign, i * w + w / 2 + q * .64 + U(-.03, .03), y + .062, U(-.02, .03), min(room - .12, 1.5))
    K.pop()

def frame(K, c, w, d, h, shelves, r=.055):
    for a in (-1, 1):
        for b in (-1, 1): K.rtube(c, (a * (w / 2 - .02), .122, b * (d / 2 - .02)), (a * (w / 2 - .02), h, b * (d / 2 - .02)), .04, .04, .004, up=(1, 0, 0)); K.caster((a * (w / 2 - .04), 0, b * (d / 2 - .04)), r, .035, yaw=U(-1, 1))
    for y in shelves: K.box('galv', (0, y, 0), (w - .03, .01, d - .03), .002); [K.box(c, (0, y - .006, b * (d / 2 - .008)), (w - .05, .045, .012), .002) for b in (-1, 1)]; [K.box(c, (a * (w / 2 - .008), y - .006, 0), (.012, .045, d - .05), .002) for a in (-1, 1)]
def pushbar(K, c, w, d, h):
    x = -w / 2; K.pipe(c, [(x + .012, h - .2, -d / 2 + .06), (x - .1, h - .13, -d / 2 + .06), (x - .1, h - .13, d / 2 - .06), (x + .012, h - .2, d / 2 - .06)], .013, 10, bend=.05)
def openbin(K, m, c, w=.2, h=.12, d=.3):
    c = np.array(c, float); K.box(m, c + [0, .003, 0], (w, .005, d), .001); K.box(m, c + [0, h / 2, -d / 2], (w, h, .005), .001); K.box(m, c + [0, h * .24, d / 2], (w, h * .48, .005), .001)
    for s in (-1, 1): K.push(t=c + [s * w / 2, 0, 0]); K.extrude(m, [(-d / 2, 0), (d / 2, 0), (d / 2, h * .48), (d * .14, h), (-d / 2, h)], (-.0025 * s, 0, 0), (.0025 * s, 0, 0)); K.pop()
def kitcart(K, sign, x, z, yaw, kind, c='steel_blue'):
    K.push(rotY(yaw), (x, 0, z))
    if kind == 'ducts':         # composite air ducts with their ends capped
        w, d = 1.7, .8; frame(K, c, w, d, 1.35, (.3, .85)); pushbar(K, 'chrome', w, d, 1.35); [K.rtube(c, (-w / 2 + .02, 1.33, b), (w / 2 - .02, 1.33, b), .04, .04) for b in (-d / 2 + .02, d / 2 - .02)]
        for y in (.305, .855):
            zz = -.24
            for _ in range(3):
                r = U(.055, .095); a = U(-.05, .12); P = np.array([[-.72, y + r + .004, zz], [a, y + r + .004, zz], [a + .3, y + r + U(.02, .1), zz + U(-.04, .04)], [.74, y + r + U(.02, .1), zz]]); K.pipe('duct', P, r, 20, bend=.2, tint=U(.85, 1.05)); zz += .23
                for p, q in ((P[0], P[1]), (P[-1], P[-2])): n = (p - q) / np.linalg.norm(p - q); K.lathe('cover_red', [(r + .004, -.05), (r + .004, .006), (.0005, .009)], p, n, 20)
                K.lathe('strapping', [(r + .0015, -.012), (r + .003, -.012), (r + .003, .012), (r + .0015, .012)], P[0] + [.45, 0, 0], (1, 0, 0), 20)
    elif kind == 'panels':      # interior sidewall panels on edge
        w, d = 1.6, .9; frame(K, c, w, d, .42, (.4,)); pushbar(K, 'chrome', w, d, 1.2); n = 9
        for a in (-1, 1): K.rtube(c, (a * (w / 2 - .02), .4, -d / 2 + .05), (a * (w / 2 - .02), 1.25, -d / 2 + .05), .04, .04, up=(1, 0, 0))
        [K.rtube(c, (-w / 2 + .02, y, -d / 2 + .05), (w / 2 - .02, y, -d / 2 + .05), .035, .035) for y in (.8, 1.24)]
        for i in range(n):
            if i in (3, 7): continue
            u = np.linspace(0, 1, 9); zz = -.3 + i * .075; q = np.array([[[xx, .425 + 1.12 * v, zz - .10 * v + .09 * np.sin(v * np.pi)] for v in u] for xx in (-.62, .62)]); K.grid('interior', q, double=True, tint=U(.9, 1.05)); K.pipe('foam', q[0], .006, 6); K.pipe('foam', q[1], .006, 6); K.pipe('foam', [q[0, -1], q[1, -1]], .006, 6)
        K.box('foam', (0, .425, 0), (1.45, .04, .8), .005)
    elif kind == 'bins':        # louvred panel with picking bins, both sides
        w, d = 1.25, .7; frame(K, c, w, d, .2, (.18,)); pushbar(K, 'chrome', w, d, 1.2); K.box('gray', (0, .92, 0), (1.15, 1.45, .014), .003); [K.rtube(c, (a * .59, .2, 0), (a * .59, 1.66, 0), .04, .04, up=(1, 0, 0)) for a in (-1, 1)]
        for s in (0, np.pi):
            K.push(rotY(s))
            for j in range(6):
                m = pick('plastic_blue', 'plastic_red', 'plastic_yellow', 'plastic_gray'); [(openbin(K, m, (-.44 + i * .22, .27 + j * .225, .168)), K.box(pick('steel', 'primer', 'galv'), (-.44 + i * .22, .31 + j * .225, .15), (.18, .05, .24), .01)) for i in range(5) if rng.random() < .9]
            K.pop()
    elif kind == 'harness':     # wire bundles coiled on a peg board
        w, d = 1.8, .8; frame(K, c, w, d, .2, (.18,)); K.box('crate', (0, 1.0, 0), (1.7, 1.5, .018), .003); [K.rtube(c, (a * .87, .2, 0), (a * .87, 1.78, 0), .045, .045, up=(1, 0, 0)) for a in (-1, 1)]; K.rtube(c, (-.87, 1.77, 0), (.87, 1.77, 0), .045, .045)
        for s in (0, np.pi):
            K.push(rotY(s))
            for i in range(4):
                for j in range(2):
                    q = np.array([-.62 + i * .42, 1.56 - j * .7, .03]); K.pipe('steel', [q - [0, 0, .02], q + [0, 0, .09], q + [0, .03, .1]], .006, 8, bend=.02); m = pick('plastic_white', 'plastic_white', 'plastic_black', 'cable_blue', 'cable_yellow')
                    for k in range(4): a = np.linspace(0, 2 * np.pi, 25)[:-1]; r1, r2 = U(.125, .15), U(.2, .26); K.pipe(m, np.stack([q[0] + r1 * np.sin(a), q[1] - r2 + r2 * np.cos(a), q[2] + .012 + .016 * k + .006 * np.sin(3 * a)], 1), .009, 7, closed=True)
                    K.pipe(m, [(q[0] + .09, q[1] - .4, .05), (q[0] + .12, q[1] - .52, .05)], .009, 7); K.box('plastic_black', (q[0] + .12, q[1] - .54, .05), (.03, .05, .02), .004)
            K.pop()
    elif kind == 'blankets':    # insulation blankets in a wire cage
        w, d = 1.5, .95; frame(K, c, w, d, 1.5, (.2, .82)); pushbar(K, 'chrome', w, d, 1.3)
        for y in (.205, .825):
            for i in range(3):
                for j in range(int(rng.integers(2, 5))): K.box('blanket', (-.47 + i * .47 + U(-.02, .02), y + .06 + j * .118, U(-.03, .03)), (.45, .125, .8 + U(-.06, .03)), .05, rotY(U(-.04, .04)), tint=U(.85, 1.08))
        for a in np.linspace(-.7, .7, 15): K.pipe('galv', [(a, .2, -d / 2 + .02), (a, 1.48, -d / 2 + .02)], .0022, 4, caps=False)
        for y in np.linspace(.3, 1.45, 12): K.pipe('galv', [(-.72, y, -d / 2 + .018), (.72, y, -d / 2 + .018)], .0022, 4, caps=False)
    elif kind == 'covered':     # a trolley under a dust sheet
        w, d = 1.6, .95; frame(K, c, w, d, .2, (.18,)); n, m = 96, 9; a = np.linspace(0, 2 * np.pi, n + 1); H = U(1.1, 1.45); ph = U(0, 6); sq = lambda e: np.stack([np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e], 1); b = sq(.32); P = []
        for i, v in enumerate(np.concatenate([[0, .35, .72, .9, .97, 1.0], 1 + np.linspace(.12, 1, m)])):
            top = min(v, 1); dn = max(0, v - 1); f = .024 * dn * (np.sin(a * 9 + ph) + .6 * np.sin(a * 17 + 2 * ph) + .5 * np.sin(a * 5)); y = H - .05 * max(0, top - .85) / .15 - dn * (H - .22) + .02 * np.sin(b[:, 0] * top * 4 + ph) * (1 - dn) * top + .015 * dn * np.sin(a * 4)
            P.append(np.stack([b[:, 0] * (w / 2 * top + .03 * dn + f), y * np.ones(n + 1), b[:, 1] * (d / 2 * top + .03 * dn + f)], 1))
        K.grid(pick('cover_white', 'cover_blue'), np.array(P), double=True)
    K.pop()

def monument(K, sign, x, z, yaw, h=2.1, w=1.15, d=.95):
    """A galley or lavatory unit on its dolly, still in protective film."""
    K.push(rotY(yaw), (x, 0, z)); K.box('steel_navy', (0, .19, 0), (w + .12, .09, d + .12), .008); [K.caster((a * (w / 2), 0, b * (d / 2)), .06, .04, yaw=U(-1, 1)) for a in (-1, 1) for b in (-1, 1)]; K.box('wrap', (0, .24 + h / 2, 0), (w, h, d), .045, tint=U(.92, 1.06))
    for y in (.3, .62): K.box('strapping', (0, .24 + h * y, 0), (w + .004, .016, d + .004), .002)
    K.box('cover_red', (U(-.2, .2), .24 + h * .72, d / 2 + .003), (.11, .24, .003), .001); sign(f'label{int(rng.integers(8))}', (U(-.2, .2), .24 + h * .5, d / 2 + .0035), *DOWN, .22, .08, None); [K.box('foam', (a * (w / 2 - .03), .24 + h * y, b * (d / 2 - .03)), (.09, .3, .09), .01) for a in (-1, 1) for b in (-1, 1) for y in (.12, .88)]
    K.pop()
def seats(K, x, z, yaw, n=5):
    """Triple seats in clear covers, strapped to a flat dolly."""
    K.push(rotY(yaw), (x, 0, z)); L = n * .84; K.box('steel_blue', (L / 2 - .3, .2, 0), (L + .3, .07, 1.7), .006); [K.caster((a, 0, b), .065, .045) for a in (-.3, L / 2 - .3, L - .3) for b in (-.7, .7)]
    for i in range(n):
        q = i * .84; T = rotZ(-.13); K.box('seat', (q, .68, 0), (.46, .13, 1.5), .05); K.box('gray_dark', (q + .02, .43, 0), (.42, .3, 1.2), .02); K.box('seat_shell', (q - .22, 1.0, 0), (.02, .62, 1.52), .008, T)
        for b in (-.51, 0, .51): K.box('seat', (q - .19, 1.02, b), (.1, .7, .46), .045, T); K.box('cover_white', (q - .2 + .045, 1.3, b), (.07, .15, .34), .03, T)
        for b in (-.76, -.255, .255, .76): K.box('plastic_gray', (q + .02, .86, b), (.38, .05, .055), .018)
    K.pop()
def airfoil(K, x, z, yaw, L=5.4, c0=1.5, c1=1.0):
    """A primed control surface resting on padded trestles, leading edge down."""
    K.push(rotY(yaw), (x, 0, z)); t = np.linspace(0, 1, 15); th = .6 * (.2969 * np.sqrt(t) - .126 * t - .3516 * t ** 2 + .2843 * t ** 3 - .1036 * t ** 4); sec = np.concatenate([np.stack([t[::-1], th[::-1]], 1), np.stack([t[1:], -th[1:]], 1)]); Q = lambda u: (lambda c: np.stack([np.full(len(sec), -L / 2 + L * u), .5 + sec[:, 0] * c, sec[:, 1] * c], 1))(c0 + (c1 - c0) * u)
    P = np.stack([Q(u) for u in np.linspace(0, 1, 9)]); out = (np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0)) * (P - P.mean(1, keepdims=True))).sum() < 0; K.grid('primer', P, flip=out)
    for u in (0, 1): q = Q(u); m = q.mean(0); K.grid('primer', np.stack([q, np.broadcast_to(m, q.shape)]), double=True)
    for a in (-L * .33, L * .33): K.box('orange', (a, .3, 0), (.1, .1, .9), .006); [K.rtube('orange', (a, .06, b), (a, .3, b * .6), .06, .06, up=(1, 0, 0)) for b in (-.42, .42)]; K.box('orange', (a, .04, 0), (.1, .06, 1.1), .006); K.box('pad', (a, .43, 0), (.16, .18, .5), .03); [K.rtube('orange', (a, .3, s * .3), (a, 1.25, s * .3), .05, .05, up=(1, 0, 0)) for s in (-1, 1)]; [K.box('pad', (a, 1.1, s * .24), (.1, .25, .08), .02) for s in (-1, 1)]
    K.pop()
def radome(K, x, z, yaw):
    K.push(rotY(yaw), (x, 0, z)); s = np.linspace(0, 1, 18); K.lathe('wing', [(max(.0005, 1.18 * np.sin(a * np.pi / 2) ** .8), 1.32 * np.cos(a * np.pi / 2) ** .95) for a in s] + [(1.15, -.01), (1.12, 0), (.9, .3)], (0, .62, 0), seg=64); K.lathe('orange', [(1.24, -.05), (1.24, .05), (1.1, .05), (1.1, -.05), (1.24, -.05)], (0, .56, 0), seg=48)
    for a in np.arange(4) * np.pi / 2 + .78: q = np.array([np.cos(a), 0, np.sin(a)]) * 1.12; K.rtube('orange', q + [0, .13, 0], q + [0, .54, 0], .07, .07, up=(1, 0, 0)); K.caster(q, .06, .04)
    K.box('orange', (0, .16, 0), (2.2, .06, .08), .005, rotY(.78)); K.box('orange', (0, .16, 0), (2.2, .06, .08), .005, rotY(-.78)); K.pop()
def engine(K, x, z, yaw, R=1.5, L=3.9):
    """A power plant waiting on its transport stand, inlet and exhaust covered."""
    K.push(rotY(yaw), (x, 0, z)); y = 2.05; K.lathe('nacelle', [(R * .86, -L / 2), (R * .97, -L / 2 + .15), (R, -L / 2 + .5), (R, -.2), (R * .97, L * .25), (R * .84, L / 2)], (0, y, 0), (1, 0, 0), 72); K.lathe('cover_red', [(.0005, -L / 2 - .03), (R * .5, -L / 2 - .045), (R * .87, -L / 2 - .02), (R * .9, -L / 2 + .03)], (0, y, 0), (1, 0, 0), 64); K.lathe('cover_red', [(R * .86, L / 2 - .05), (R * .8, L / 2 + .05), (.0005, L / 2 + .3)], (0, y, 0), (1, 0, 0), 64)
    for a in (-L / 2 + .5, -.2, L * .25): K.lathe('gasket', [(R * (1.0005 if a < 0 else .9705), a), (R * (1.0005 if a < 0 else .9705), a + .008)], (0, y, 0), (1, 0, 0), 72)
    for a in (-1.1, 1.0):
        for s in (-1, 1): K.rtube('steel_blue', (a, .3, s * 1.1), (a, 1.35, s * 1.25), .14, .14, up=(1, 0, 0)); K.rtube('steel_blue', (a, .3, s * .2), (a, 1.2, s * 1.2), .08, .08, up=(1, 0, 0)); K.box('pad', (a, 1.38, s * 1.23), (.26, .14, .2), .02, rotX(-s * .62))
        K.box('steel_blue', (a, .3, 0), (.18, .16, 2.6), .01)
    [K.box('steel_blue', (0, .3, s * 1.1), (3.6, .16, .16), .01) for s in (-1, 1)]; [K.caster((a, 0, b), .11, .07) for a in (-1.7, 1.7) for b in (-1.1, 1.1)]; K.pipe('yellow', [(-1.8, .3, 0), (-2.9, .16, 0), (-3.1, .16, 0)], .035, 10); K.box('steel_blue', (-1.8, .3, 0), (.14, .16, 2.3), .01); K.pop()
def cord(K, m, P, r=.007): K.pipe(m, [(x, r, z) for x, z in P], r, 7, bend=.6)

def dress(K, sign):
    K.zone = 'stock'
    # West end, behind the kiosk and the crib: units waiting for this aircraft.
    for i in range(4): monument(K, sign, -36.6 - i * 1.62 + U(-.08, .08), -9.4 + U(-.1, .1), U(-.04, .04), pick(2.1, 2.1, 1.9))
    for i in range(3): monument(K, sign, -47.2 + i * 1.7, -14.2 + U(-.1, .1), .1 + U(-.05, .05), 2.0, 1.3, 1.0)
    seats(K, -44.5, 5.2, .04, 6); seats(K, -51.5, 9.3, .02, 5); airfoil(K, -36.8, -14.6, .12); airfoil(K, -37.6, -17.4, .10, 6.2, 1.7, 1.1); radome(K, -33.4, -3.0, .3); engine(K, -45, -21.5, .16)
    for x, z, y, k, c in ((-35.4, 2.3, .08, 'blankets', 'steel_blue'), (-37.7, 2.6, -.05, 'ducts', 'orange'), (-40.2, 2.2, .12, 'covered', 'steel_blue'), (-34.8, -7.0, 1.6, 'panels', 'steel_navy'), (-31.4, -7.7, .05, 'harness', 'steel_blue'), (-31.8, -10.3, .02, 'bins', 'gray')): kitcart(K, sign, x, z, y, k, c)
    # Along the right-hand side, seen under the fuselage and past the bench.
    for x, z, y, k, c in ((-23.6, -8.4, .06, 'ducts', 'steel_blue'), (-21.0, -8.6, -.04, 'covered', 'steel_navy'), (-18.2, -8.5, 0, 'panels', 'orange'), (-15.4, -8.7, .05, 'bins', 'steel_blue'), (-12.6, -8.5, -.03, 'blankets', 'gray'), (-9.8, -8.6, .04, 'harness', 'steel_navy'), (-7.0, -8.8, .1, 'ducts', 'orange'), (-26.4, -12.4, .3, 'covered', 'steel_blue')): kitcart(K, sign, x, z, y, k, c)
    for i in range(3): monument(K, sign, -19.4 + i * 1.66, -13.2 + U(-.1, .1), U(-.05, .05))
    engine(K, 6.4, -15.6, -.08); airfoil(K, -8.2, -13.8, -.05, 5.2)
    # Between the aisle and the computer cells.
    for x, z, y, k, c in ((-40.5, 16.3, .04, 'bins', 'steel_blue'), (-34.0, 16.1, -.05, 'harness', 'gray'), (-27.4, 16.4, .03, 'panels', 'steel_navy'), (-16.8, 16.25, .02, 'blankets', 'steel_blue'), (-14.2, 16.4, -.03, 'ducts', 'steel_navy'), (-5.2, 16.3, .05, 'bins', 'orange'), (15.6, 16.2, 0, 'harness', 'steel_blue'), (18.6, 16.4, .06, 'covered', 'gray'), (22.0, 16.2, -.04, 'ducts', 'steel_blue'), (27.5, 16.3, .05, 'panels', 'steel_navy')): kitcart(K, sign, x, z, y, k, c)
    # Aft of the QA desk, under and beside the wing.
    for x, z, y, k, c in ((1.6, 6.9, 1.55, 'covered', 'steel_blue'), (6.6, 8.2, .1, 'harness', 'steel_navy'), (9.3, 8.0, -.06, 'ducts', 'orange'), (15.8, 11.4, 0, 'blankets', 'steel_blue'), (18.2, 11.2, .08, 'panels', 'gray'), (21.2, 11.3, -.05, 'bins', 'steel_blue')): kitcart(K, sign, x, z, y, k, c)
    for i in range(2): monument(K, sign, 24.4 + i * 1.7, 10.6, U(-.04, .04))
    # Ground-air duct up to the belly, power cords, and what people leave on the docks.
    q = [(-1.5, .5, 8.1), (-1.5, .17, 7.0), (-1.3, .17, 5.2), (-1.7, .17, 2.2), (-1.8, .4, .5), (-1.85, 1.0, .12)]; K.pipe('duct_yellow', q, .165, 26, bend=.9); [K.lathe('gray_dark', [(.17, -.03), (.178, -.03), (.178, .03), (.17, .03)], p, d, 26) for p, d in ((q[-1], (0, 1, 0)), ((-1.5, .47, 8.05), (0, -.6, -.8)))]
    K.push(t=(-1.5, 0, 9.0)); K.box('yellow', (0, .72, 0), (1.1, .98, 1.7), .03); K.box('gray_dark', (0, .19, 0), (1.0, .08, 1.6), .01); [K.box('gray_dark', (-.556, .55 + i * .075, .1), (.012, .028, 1.1), .003, rotZ(.5)) for i in range(7)]; [K.box('gray_dark', (.556, .55 + i * .075, .1), (.012, .028, 1.1), .003, rotZ(-.5)) for i in range(7)]; K.box('plastic_black', (0, 1.0, .856), (.5, .22, .012), .004); [K.lathe('plastic_red' if i == 1 else 'plastic_gray', [(.0005, .014), (.018, .014), (.02, 0)], (-.12 + i * .12, 1.02, .862), (0, 0, 1), 16) for i in range(3)]; [K.caster((a, 0, b), .075, .05) for a in (-.42, .42) for b in (-.65, .65)]; K.lathe('gray_dark', [(.175, 0), (.175, .1), (.17, .1)], (0, .52, -.85), (0, -.3, -1), 26); K.pop()
    cord(K, 'cable_yellow', [(-31.2, 12.0), (-31.0, 9.0), (-29.2, 5.0), (-29.0, 1.0), (-26.8, -2.6)]); cord(K, 'cable_blue', [(-25.5, -7.0), (-25.0, -3.5), (-22.8, -2.2)], .008); cord(K, 'cable_yellow', [(-1.1, 9.9), (.6, 11.2), (-1.4, 14.0), (-1.2, 16.0)]); cord(K, 'plastic_black', [(-1.9, 9.9), (-2.8, 11.4), (-2.2, 14.6), (-2.6, 18.2)], .009)
    def deckstuff(x0, x1, z, y, n):
        for x in np.linspace(x0, x1, n):
            k = rng.random(); K.push(rotY(U(-.2, .2)), (x, y, z + U(-.15, .15)))
            if k < .3: K.box(pick('tool_red', 'plastic_black', 'plastic_yellow'), (0, .13, 0), (.52, .25, .26), .02); K.pipe('plastic_black', [(-.1, .25, 0), (-.1, .3, 0), (.1, .3, 0), (.1, .25, 0)], .01, 8, bend=.03)
            elif k < .6: carton(K, sign, (0, .16, 0), (.46, .32, .36), 0, int(rng.integers(8)))
            elif k < .8: tote(K, 'plastic_blue', (0, 0, 0), .58, .28, .4)
            else: K.lathe('plastic_white', [(.0005, 0), (.13, 0), (.15, .32), (.156, .33), (.156, .345), (.146, .345), (.14, .3), (.0005, .06)], seg=26)
            K.pop()
    deckstuff(-20.6, -5.6, -4.6, 2.3, 6); deckstuff(-19.5, -7, -4.7, 4.6, 5); deckstuff(-8.7, -6.2, 4.25, 2.3, 3); deckstuff(20.5, 32.5, 5.4, 2.6, 5); deckstuff(20.5, 32.5, 5.5, 5.4, 4); deckstuff(4.3, 10.8, 18.6, 2.2, 4)

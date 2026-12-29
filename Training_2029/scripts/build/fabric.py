"""Bake clothing and skin textures.

    python fabric.py <who> people cloth out [shirt|trousers|vest|skin ...]
Each garment gets <who>_<g>_c.webp (colour, alpha = reflective tape) and <who>_<g>_n.webp
(tangent-space normal in RG, cavity in B). Heights are modelled in metres at true scale, so
seam rolls, stitches, pocket edges and creases catch light the way sewn cloth does.
"""
import sys, os, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as ndi
sys.path.insert(0, os.path.dirname(__file__)); from raster import raster, sample
who, people, cloth, out = sys.argv[1:5]; todo = sys.argv[5:] or ['shirt', 'trousers', 'vest', 'skin']; os.makedirs(out, exist_ok=True)
Z = np.load(f'{people}/{who}.npz'); H = dict(zip([str(b) for b in Z['bones']], Z['heads'])); hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], 'f4')
ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(h, w, cx, cy, seed, oct=3):
    r = np.random.default_rng(seed); o_ = np.zeros((h, w), 'f4'); a = 1.0; tot = 0
    for o in range(oct):
        gx, gy = max(cx / 2 ** o, 1.6), max(cy / 2 ** o, 1.6); g = r.normal(size=(int(h / gy) + 4, int(w / gx) + 4)).astype('f4'); o_ += a * cv2.resize(g, (int(g.shape[1] * gx), int(g.shape[0] * gy)), interpolation=cv2.INTER_CUBIC)[:h, :w]; tot += a * a; a *= .5
    return (o_ / float(np.sqrt(tot) * .75)).astype('f4')
def ridged(n, k=.35): return (1 - np.sqrt(n * n + k * k) + k)
def warp(n, a, s, seed):
    h, w = n.shape; y, x = np.mgrid[0:h, 0:w].astype('f4'); n = n.astype('f4'); return cv2.remap(n, (x + noise(h, w, s, s, seed, 2) * a).astype('f4'), (y + noise(h, w, s, s, seed + 1, 2) * a).astype('f4'), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
def normal_map(h, px, m=None):
    gy, gx = np.gradient(h, px); n = np.stack([-gx, gy, np.ones_like(h)], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True)      # v runs up in UV space
def grow(a, mask):
    i = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True); return a[i[0], i[1]]
def save(name, col, nrm, cav, mask, alpha=None):
    col, nrm, cav = grow(col, mask), grow(nrm, mask), grow(cav, mask); c = np.clip(col, 0, 255).astype('u1'); al = np.zeros(mask.shape, 'u1') if alpha is None else (np.clip(grow(alpha, mask), 0, 1) * 255).astype('u1')
    Image.fromarray(np.dstack([c, 255 - al])).save(f'{out}/{name}_c.webp', quality=88, method=4, alpha_quality=90, exact=True) if alpha is not None else Image.fromarray(c).save(f'{out}/{name}_c.webp', quality=88, method=4); Image.fromarray(np.dstack([(nrm[..., :2] * .5 + .5) * 255, np.clip(cav, 0, 1) * 255]).astype('u1')).save(f'{out}/{name}_n.webp', quality=92, method=4); print(name, os.path.getsize(f'{out}/{name}_c.webp') // 1024, os.path.getsize(f'{out}/{name}_n.webp') // 1024, 'KB', flush=True)

class Garment:
    def __init__(s, g, N=2048):
        s.g, s.slope = g, None
        G = np.load(f'{cloth}/{who}_{g}.npz'); s.N, s.size, s.px = N, float(G['size']), float(G['size']) / N; s.kind = str(G['kind']); uv, T, src = G['uv'].astype('f8'), G['rt'], G['src']; tid, b, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), T, N, N); s.mask = tid >= 0; f = lambda a: sample(tid, b, T, a[src].astype('f8')); s.P = f(G['v']); s.F = {k[2:]: f(G[k]) for k in G.files if k.startswith('F_')}; s.lab = np.where(s.mask, G['rlab'][T[np.maximum(tid, 0)][..., 0]], -1); s.h = np.zeros((N, N), 'f4'); s.shade = np.ones((N, N), 'f4'); s.cav = np.ones((N, N), 'f4'); s.thread = np.zeros((N, N), 'f4')
        m = np.pad(s.mask, 1); d, idx = ndi.distance_transform_edt(m, return_indices=True); s.edge = d[1:-1, 1:-1] * s.px; arc = np.zeros(m.shape, 'f4')
        for c in cv2.findContours(255 - m.astype('u1') * 255, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
            c = c[:, 0]; arc[c[:, 1], c[:, 0]] = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))] * s.px
        # Panels are cut along mesh edges, which zig-zag by a few millimetres. Sewing follows the smoothed outline.
        q = np.pad(ndi.gaussian_filter(m.astype('f4'), .011 / s.px) > .5, 8); din, ix = ndi.distance_transform_edt(q, return_indices=True); dout = ndi.distance_transform_edt(~q); c_ = slice(9, -9); s.line = ((din - dout) * s.px)[c_, c_].astype('f4'); a2 = np.zeros(q.shape, 'f4')
        for c in cv2.findContours(255 - q.astype('u1') * 255, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
            c = c[:, 0]; a2[c[:, 1], c[:, 0]] = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))] * s.px
        s.run = ndi.gaussian_filter(a2[ix[0], ix[1]], 1.)[c_, c_]
        s.arc = arc[idx[0], idx[1]][1:-1, 1:-1]; s.no = lambda cx, cy, seed, o=3: noise(N, N, cx / s.px, cy / s.px, seed, o)
    def stitch(s, d, along, where=1.0, pitch=.0032, w=.00042):
        dash = np.clip((np.abs(((along / pitch) % 1) - .5) - .12) * -8 + 2.4, 0, 1); line = np.exp(-(d / w) ** 2) * where; groove = np.exp(-(d / (w * 2.6)) ** 2) * where; s.h += (line * dash * .00034 - groove * .00030).astype('f4'); s.thread = np.maximum(s.thread, line * dash); s.cav *= 1 - .34 * groove * (1 - .6 * dash)
    def seam(s, where, two=True, roll=.0007):
        """A felled seam inside the panel's smoothed outline: ridge, crease, twin needle lines and pucker."""
        e, r = s.line - .0052, s.run; k = where * ss(s.line, .0025, .0045); s.h += (roll * (1 - ss(e, .008, .0105)) * where - .0006 * np.exp(-(e / .0011) ** 2) * k).astype('f4'); s.cav *= 1 - .30 * np.exp(-(e / .0014) ** 2) * k; s.stitch(e - .0018, r, k)
        if two: s.stitch(e - .0072, r + .0015, k)
        n = s.no(.05, .05, 77, 2); s.h += (np.sin(r / .0105 * 2 * np.pi * (1 + .12 * n) + 3 * n) * .00034 * np.exp(-np.maximum(e, 0) / .013) * k * (.6 + .5 * n)).astype('f4')
    def edge_box(s, x, y, cx, cy, hx, hy, r, m, t=.0009, double=True, wear=.05):
        """A patch sewn on top (pocket, flap): x, y are bind-space metres."""
        qx, qy = np.abs(x - cx) - hx + r, np.abs(y - cy) - hy + r; d = np.minimum(np.maximum(qx, qy), 0) + np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - r; inside = ss(-d, -.0004, .0009) * m; s.h += inside * t; s.cav *= 1 - .55 * np.exp(-((d - .0006) / .0012) ** 2) * m; along = np.where(qx > qy, y, x); s.stitch(d + .0018, along, m)
        if double: s.stitch(d + .0072, along, m)
        s.shade *= 1 + wear * np.exp(-((d + .0004) / .0012) ** 2) * m; return d
    def folds(s, amp=1.0, calm=None):
        """The wrinkles wrinkle.py found by buckling this garment as it is cut. calm: where they fade to occasional groups."""
        p = f'{os.path.dirname(os.path.abspath(cloth))}/wrinkle/{who}_{s.g}.npz'
        if not os.path.exists(p): return
        W = np.load(p)['s'].astype('f4'); k = s.N / W.shape[0]; W = W if k == 1 else cv2.resize(W, (s.N, s.N), interpolation=cv2.INTER_AREA); h = W[..., 2]; wide = ndi.gaussian_filter(h, .016 / s.px)
        # Where cloth was pinched against itself the relief is not a wrinkle. The hall's light is so even that true slopes hardly show: they are steepened.
        ok = ndi.gaussian_filter((1 - ss(np.abs(wide), .0011, .0024)) * (1 - ndi.maximum_filter(ss(-h, .0026, .0034), int(.012 / s.px))), .006 / s.px); amp = amp if calm is None else amp * (1 - calm * (1 - .85 * ss(s.no(.075, .045, 77, 2), .15, 1.25)));  # buckling alone is too even, like fingerprints
        q = W[..., :2] * (1.75 * amp * ok)[..., None]; s.slope = q / np.sqrt(1 + (q ** 2).sum(-1, keepdims=True) / .95 ** 2); v = np.clip((ndi.gaussian_filter(h, .009 / s.px) - h) / .0018, -1, 1) * amp * ok; s.cav *= 1 - .14 * np.clip(v, 0, 1); s.shade *= 1 - .03 * v
    def creases(s, w, seed, amp=1.0):
        """Set-in wrinkles, longer across the grain (around the limb) than along it."""
        a = warp(s.no(.085, .030, seed, 3), 26, 130, seed + 3); b = warp(s.no(.05, .016, seed + 5, 2), 16, 80, seed + 8); r = ridged(a, .30) * .55 + ridged(b, .34) * .14; r -= r[s.mask].mean(); r = r * (.12 + .88 * ss(s.edge, .001, .022)); s.h += (r * .0014 * w * amp).astype('f4'); s.shade *= 1 + .025 * np.clip(r, -1, 1) * w * amp; s.cav *= np.clip(1 + .22 * np.clip(r, -1, .3) * w * amp, .5, 1); return r
    def done(s, name, base, thread, alpha=None, extra=None, mott=.016):
        N = s.N; col = np.ones((N, N, 3), 'f4') * base; col *= (s.shade * (1 + mott * s.no(.16, .16, 41, 2)))[..., None]
        if extra is not None: col = extra(col)
        t = s.thread[..., None]; col = col * (1 - .8 * t) + np.asarray(thread, 'f4') * .8 * t; col *= (.72 + .28 * s.cav)[..., None]; h = ndi.gaussian_filter(grow(s.h, s.mask), .7); n = normal_map(h, s.px)
        if s.slope is not None: n = n / n[..., 2:]; n[..., :2] += s.slope; n /= np.linalg.norm(n, axis=-1, keepdims=True)
        save(f'{who}_{name}', col, n, s.cav, s.mask, alpha)

def shirt():
    s = Garment('shirt'); F, x, y, z = s.F, *np.moveaxis(s.P, -1, 0); side = F['side']; front = (s.lab == 0) * 1.0; body = (s.lab < 2) * 1.0; arm = 1 - body; st = F['station']; hem, neck = F['hem'], F['neck']; cuff = st[s.mask].max(); free = np.maximum(ss(-hem, -.012, -.004) * body, np.maximum(ss(-neck, -.012, -.004), ss(st, cuff - .012, cuff - .004) * arm)); s.seam((1 - free) * (s.lab != 0))
    elbow = np.exp(-((np.abs(x) - abs(H['lowerarm01.L'][0])) / .075) ** 2) * arm; pit = np.exp(-(F['armhole'] / .07) ** 2) * .8; waist = np.exp(-((hem - .05) / .07) ** 2) * body; w = np.clip(.26 + .85 * elbow + .7 * pit + .55 * waist + .5 * ss(st, cuff - .16, cuff - .05) * arm, 0, 1.25) * (1 if s.kind != 'tee' else .72) * (.62 if who == 'qa' else 1); s.creases(np.where(arm > 0, w * .3, w), 11, .12)     # a pressed shirt: its folds are those of the moment, from the simulation
    if s.kind == 'tee': s.stitch(hem - .021, x, body); s.stitch(hem - .0245, x, body); s.stitch(cuff - st - .021, s.arc, arm); s.stitch(cuff - st - .0245, s.arc, arm); s.h += (.0006 * (1 - ss(hem, .020, .022)) * body + .0006 * ss(st, cuff - .022, cuff - .020) * arm).astype('f4'); s.stitch(neck - .0205, x, body)
    top = H['neck01'][1]; sm = .5 * (s.no(.07, .05, 61) + s.no(.02, .02, 62)); end = (cuff - st) * .26     # metres to the end of the sleeve
    if s.kind != 'tee':
        band = .062 if s.kind == 'work' else .024; on = ss(-end, -band - .0008, -band + .0008) * arm; s.h += (.0011 * on).astype('f4'); s.cav *= 1 - .5 * np.exp(-((end - band - .0012) / .0014) ** 2) * arm; s.stitch(end - band + .0022, s.arc, arm); s.stitch(end - .0025, s.arc, arm)
        if s.kind == 'work': s.stitch(end - band + .0085, s.arc, arm)
    if s.kind == 'polo' or who == 'qa':
        pl = front * ss(y, top - .19, top - .185); s.stitch(np.abs(x) - .0135, y, pl); s.h += (.0009 * ss(-np.abs(x), -.0165, -.0155) * pl).astype('f4'); s.cav *= 1 - .4 * np.exp(-((np.abs(x) - .0165) / .0011) ** 2) * pl; s.stitch(y - (top - .183), x, front * (np.abs(x) < .0165))
    elif s.kind != 'tee':
        # The button strip is a folded band: it lies over the other side and ends in an edge that throws a line of shadow.
        s.stitch(np.abs(x) - .0145, y, front); s.h += (.0016 * ss(-np.abs(x), -.0187, -.0174) * front).astype('f4'); s.cav *= 1 - .62 * np.exp(-((x - .0192) / .0013) ** 2) * front - .34 * np.exp(-((x + .0192) / .0013) ** 2) * front
        yp = top - .258     # chest pockets: the seam of the flap sits a hand's width under the collarbone
        for sx in (-1, 1):
            cx = sx * .092; s.edge_box(x, y, cx, yp - .038, .057, .069, .014, front, .0011); dip = .010 * np.clip(1 - np.abs(x - cx) / .060, 0, 1) * ss(yp + .026 - y, -.012, .014); d = s.edge_box(x, y + dip, cx, yp + .026, .061, .0225, .004, front, .0017)     # the flap comes to a blunt point
            s.cav *= 1 - .40 * np.exp(-np.maximum(d, 0) / .0035) * (d > 0) * (y + dip < yp + .006) * (np.abs(x - cx) < .063) * front; s.h += (.0013 * np.exp(-((x - cx) ** 2 + (y - yp - .004) ** 2) / .0052 ** 2) * front).astype('f4')
        yoke = top - .085; back = (s.lab == 1) * 1.0; s.stitch(y - yoke, x, back); s.stitch(y - yoke + .006, x, back); s.h += (.0007 * ss(y, yoke - .0006, yoke + .0006) * back).astype('f4')
    base = dict(red='#84282a', orange='#b9582a', qa='#2a4f85')[who]
    def dirt(col):
        k = ndi.gaussian_filter(np.clip(sm - .45, 0, 1).astype('f4'), 6) * (.035 if who == 'red' else .025); fade = .5 + .5 * np.clip(s.no(.2, .2, 63), -1, 1); col = col * (1 + .02 * fade[..., None]); return col * (1 - k[..., None]) + np.array([70, 62, 56], 'f4') * k[..., None]
    s.done('shirt', hexc(base), hexc(dict(red='#b2423a', orange='#e07a36', qa='#3a66a6')[who]), extra=dirt)

def trousers():
    s = Garment('trousers'); F, x, y, z = s.F, *np.moveaxis(s.P, -1, 0); hem, wd, side, outer, ce = F['hem'], F['waist'], F['side'], F['outer'], F['center']; front = (side > 0) * 1.0; back = 1 - front; free = np.maximum(ss(-hem, -.012, -.004), ss(-wd, -.012, -.004)); s.seam((1 - free) * back)
    kn = H['lowerleg01.L'][1]; hip = H['upperleg01.L'][1]; knee = np.exp(-((y - kn) / .085) ** 2); crot = np.exp(-((y - (hip - .05)) / .08) ** 2) * np.exp(-(np.abs(ce) / .13) ** 2); brk = np.exp(-(hem / .13) ** 2)
    r = s.creases(np.clip(.22 + .8 * knee * (.6 + .5 * back) + .75 * crot + .8 * brk, 0, 1.3), 23, .22)     # no more than that: the folds at knee and hip come from the simulation
    for q in (.0205, .0175 + .0065): s.stitch(hem - q, s.arc if False else x + z, 1.0)
    s.h += (.0011 * (1 - ss(hem, .0225, .0255))).astype('f4'); s.h += (.0014 * (1 - ss(wd, .037, .0385))).astype('f4'); s.cav *= 1 - .45 * np.exp(-((wd - .0385) / .0013) ** 2); s.stitch(wd - .036, x + z, 1.0); s.stitch(wd - .0025, x + z, 1.0)
    # Fly, slant pockets in front, patch pockets behind, tool pocket low on the thigh.
    fx = ce - .017; fl = front * ss(-wd, -.19, -.18) * ss(wd, .038, .04); s.stitch(np.abs(ce - .034 * np.sqrt(np.clip(1 - np.clip((wd - .13) / .055, 0, 1) ** 2, 0, 1))), y, fl * (ce > 0)); ax = np.abs(x); x0 = np.abs(H['upperleg01.L'][0]) + .012
    d = (ax - x0) * .80 - (y - (y[s.mask].max() - .045)) * -.60; d2 = (ax - (x0 + .004)) * .86 + (wd - .04) * -.40; pk = front * ss(wd, .038, .04) * ss(-wd, -.195, -.185); s.h += (.0011 * ss(d2, .0006, -.0006) * pk * (ax > .03)).astype('f4'); s.stitch(d2 + .0022, y, pk); s.stitch(d2 + .0080, y, pk); s.cav *= 1 - .6 * np.exp(-((d2 - .0008) / .0014) ** 2) * pk; s.shade *= 1 + .16 * np.exp(-((d2 + .0004) / .0013) ** 2) * pk
    for sx in (-1, 1): s.edge_box(x, wd, sx * .083, .155, .066, .070, .01, back, wear=.14); s.edge_box(x, wd, sx * .083, .093, .068, .020, .004, back, .0012, wear=.14)
    yo = .058 + .16 * np.abs(ce) * 0 + .02 * np.exp(-(ce / .05) ** 2); s.stitch(wd - yo, x, back); s.stitch(wd - yo - .006, x, back)
    if who != 'qa':
        yt = hip - .215; xo = outer; mm = (xo > 0) * 1.0; s.edge_box(side * (1 + .0 * y), y, .0, yt, .072, .085, .008, mm, .0012, wear=.12); s.edge_box(side, y, .0, yt + .088, .075, .024, .004, mm, .0014, wear=.12)
    worn = np.clip(knee * front * .75 + np.exp(-((y - (hip - .13)) / .11) ** 2) * front * .55 + np.exp(-(hem / .02) ** 2) * .5, 0, 1); s.shade *= 1 + worn * (.20 + .10 * r); sm = .5 * (s.no(.06, .08, 81) + s.no(.02, .025, 82))
    def dirt(col):
        k = ndi.gaussian_filter(np.clip(sm - .35, 0, 1).astype('f4'), 9) * (.10 if who != 'qa' else .04) * np.clip(front * .8 + .25, 0, 1); dust = np.exp(-(hem / .09) ** 2) * .08; col = col * (1 - k[..., None]) + np.array([112, 108, 100], 'f4') * k[..., None]; return col * (1 - dust[..., None]) + np.array([138, 132, 122], 'f4') * dust[..., None]
    s.done('trousers', hexc(dict(red='#232c42', orange='#6a5b45', qa='#33363d')[who]), hexc(dict(red='#46506a', orange='#8d7a5c', qa='#51555e')[who]), extra=dirt, mott=.03)

def vest():
    s = Garment('vest'); F, x, y, z = s.F, *np.moveaxis(s.P, -1, 0); front = (s.lab == 0) * 1.0; back = 1 - front; e, hem = F['edge'], F['hem']; s.seam(ss(e, .010, .016)); s.creases(.55 * np.ones_like(x), 31, .5); s.folds()
    bind = 1 - ss(e, .0105, .0118); s.h += (.0012 * bind).astype('f4'); s.stitch(e - .0095, s.arc, 1.0); s.cav *= 1 - .4 * np.exp(-((e - .0117) / .0012) ** 2)
    base = np.ones((s.N, s.N, 3), 'f4') * hexc('#c3dc22'); tape = np.zeros((s.N, s.N), 'f4'); org = np.zeros_like(tape); y1 = hem; T = [(.085, None), (.215, None)]
    def band(d, m): org[:] = np.maximum(org, ss(-np.abs(d), -.0375, -.0368) * m); tape[:] = np.maximum(tape, ss(-np.abs(d), -.0258, -.0252) * m); s.h[:] += (.0005 * ss(-np.abs(d), -.0375, -.0365) * m).astype('f4'); s.stitch(np.abs(d) - .0350, x + z, m); s.stitch(np.abs(d) - .0232, x + z, m)
    for c, _ in T: band(hem - c, ss(e, .011, .0118))
    sh = np.abs(x) - (.105 - .10 * np.clip(y - H['clavicle.L'][1] + .1, 0, .2) * .3); band(sh, ss(e, .011, .0118) * ss(hem, .2516, .2524))
    # Zip down the front, clear ID pocket, printed letters.
    fz = front * ss(-np.abs(x), -.0118, -.0112); s.h += (.0007 * fz + .0009 * np.exp(-(x / .0021) ** 2) * front * (.6 + .4 * np.sign(np.sin(y / .0017 * np.pi)))).astype('f4'); s.stitch(np.abs(x) - .0095, y, front)
    im = Image.new('L', (2000, 1000), 0); ImageDraw.Draw(im).text((1000, 500), 'QUALITY', font=ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-Bold.otf', 420), fill=255, anchor='mm'); txt = np.asarray(im, 'f4') / 255
    def stamp(xc, yc, w, m, flip=1): u = ((x - xc) * flip / w + .5) * 2000; v = (.5 - (y - yc) / (w / 2)) * 1000; return cv2.remap(txt, u.astype('f4'), v.astype('f4'), cv2.INTER_LINEAR) * m
    yb = (H['spine02'][1] if 'spine02' in H else H['neck01'][1] - .2); yt = H['neck01'][1] - .150; ink = np.maximum(stamp(0, yt, .136, back, -1), stamp(.040, yb - .012, .040, front)); ink *= 1 - org
    patch = back * ss(-np.abs(x), -.0630, -.0626) * ss(-np.abs(y - yt), -.0215, -.0211); s.h += (.0003 * patch).astype('f4'); s.stitch(np.maximum(np.abs(x) - .0610, np.abs(y - yt) - .0195), x + y, back * (np.abs(x) < .066) * (np.abs(y - yt) < .024))     # a sewn label between the shoulder blades
    s.edge_box(x, hem, -.075, .150, .045, .028, .004, front * (1 - tape), .0006, False)
    def paint(col):
        k = org[..., None]; col = col * (1 - k) + hexc('#d9480f') * k; k = tape[..., None]; g = (1 + .012 * s.no(.004, .004, 5, 1))[..., None]; col = col * (1 - k) + hexc('#aab0b3') * g * k; k = (bind + fz * .0)[..., None]; col = col * (1 - k) + hexc('#23272b') * k; k = patch[..., None]; col = col * (1 - k) + hexc('#dfe2df') * k; k = fz[..., None] * .9; col = col * (1 - k) + hexc('#2b2f33') * k; k = ink[..., None] * .93; return col * (1 - k) + hexc('#1b2328') * k
    s.slope = s.slope * (1 - .5 * tape[..., None]) if s.slope is not None else None; s.done('vest', base, hexc('#d3e35a'), alpha=tape, extra=paint, mott=.025)

def skin():
    N = 4096; D = os.path.join(os.path.expanduser(os.environ.get('MPFB_DATA', '~/.config/blender/5.2/extensions/.user/user_default/mpfb/data')), ''); src = dict(red='middleage_caucasian_male/middleage_lightskinned_male_diffuse.png', orange='mindfront_skin_male_african_middleage/skin_male_african_middleage.png', qa='onlytheghosts_middle_aged_eurasian_female/middleage_eurasian_female_diffuse.png')[who]; im = np.asarray(Image.open(f'{D}/skins/{src}').convert('RGB'), 'f4'); im = cv2.resize(im, (N, N), interpolation=cv2.INTER_LANCZOS4)
    T, UV = Z['skin_t'], Z['skin_uv'].astype('f8'); n = len(T); tt = np.arange(3 * n).reshape(n, 3); uu = UV.reshape(-1, 2); tid, b, _ = raster(uu[:, 0] * N, (1 - uu[:, 1]) * N, np.zeros(len(uu)), tt, N, N); mask = tid >= 0; P = sample(tid, b, tt, Z['skin_v'][T].reshape(-1, 3).astype('f8')); Nn = sample(tid, b, tt, Z['skin_n'][T].reshape(-1, 3).astype('f8')); W = Z['skin_w']; bn = [str(q) for q in Z['bones']]; g = lambda *p: sample(tid, b, tt, W[:, [i for i, q in enumerate(bn) if q.startswith(p)]].sum(1)[T].reshape(-1).astype('f8')); head = np.clip(g('head', 'jaw', 'eye', 'orbic', 'neck'), 0, 1); hand = np.clip(g('wrist', 'finger'), 0, 1); lipm = np.zeros(n)
    for k, nm in enumerate(Z['skin_mats']):
        if 'lips' in str(nm): lipm[Z['skin_m'] == k] = 1
    lip = ndi.gaussian_filter(np.where(mask, lipm[np.maximum(tid, 0)], 0).astype('f4'), 5); x, y, z = np.moveaxis(P, -1, 0); hc = H['head']; ey = (H['eye.L'][1] + H['eye.R'][1]) / 2; ez = H['eye.L'][2]
    # Local metres per texel, so that pores and hairs keep one physical size everywhere.
    gx = np.gradient(P, axis=1); pxm = np.linalg.norm(gx, axis=-1); pxm = np.where(mask & (pxm < .002), pxm, np.median(pxm[mask])); pxm = ndi.gaussian_filter(np.clip(pxm, 8e-5, 1e-3), 8); med = float(np.median(pxm[mask & (head > .5)])); print('head texel mm', med * 1e3)
    lum = im.mean(-1); lo = ndi.gaussian_filter(lum, 14); hi = np.clip((lum - lo) / np.maximum(lo, 20), -.35, .35)
    if who == 'orange': hi *= 1 - ndi.gaussian_filter(np.where(mask, np.maximum(ss(np.degrees(np.arctan2(np.abs(x), z - .03)) + 10 * ss(y, ey + .012, ey + .026), 36, 46), ss(y, ey + .046, ey + .056)) * ss(y, ey - .075, ey - .045) * head * (np.abs(x) < .079), 0).astype('f4'), 4)     # the source paints curls on the scalp. Real strands grow there
    r = np.random.default_rng(4); w1 = r.normal(size=(N, N)).astype('f4'); pore = ndi.gaussian_filter(w1, .00036 / med) ; pore = pore / pore.std() - .4 * ndi.gaussian_filter(w1, .0009 / med) / ndi.gaussian_filter(w1, .0009 / med).std(); cells = np.clip(-pore - .55, 0, 1.6); fine = warp(noise(N, N, .0030 / med, .0011 / med, 7, 2), 5, 40, 9)
    nose = np.exp(-((np.abs(x)) / .022) ** 2 - ((y - (ey - .034)) / .03) ** 2) * (z > ez); cheek = np.exp(-((np.abs(x) - .045) / .022) ** 2 - ((y - (ey - .045)) / .028) ** 2) * (z > ez - .03); fore = np.exp(-((y - (ey + .055)) / .03) ** 2) * (z > ez - .02) * head
    # Fine lines divide the skin into small fields, some deeper than others.
    def net(mm, wide, seed): q = np.random.default_rng(seed); c = mm * 1e-3 / med; k = int(N / c); p = ((np.stack(np.meshgrid(np.arange(k), np.arange(k)), -1) + .5 + q.uniform(-.48, .48, (k, k, 2))) * c).astype(int).clip(0, N - 1).reshape(-1, 2); dot = np.ones((N, N), 'u1'); dot[p[:, 1], p[:, 0]] = 0; a = cv2.distanceTransformWithLabels(dot, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)[1]; cut = ((a != np.roll(a, 1, 0)) | (a != np.roll(a, 1, 1))).astype('u1'); return warp(np.exp(-(cv2.distanceTransform(1 - cut, cv2.DIST_L2, 5) / wide) ** 2), 2.5, 9, seed)
    patch = np.clip(.6 + .4 * noise(N, N, .012 / med, .012 / med, 13, 2), .15, 1.3); lines = (.7 * net(1.0, 1.0, 11) + .8 * net(2.4, 1.3, 12) * patch) * (1 - lip) * (1 - .6 * nose)
    pa = (.35 + 1.0 * nose + .8 * cheek + .25 * fore) * head * (1 - lip) + .25 * hand; h = (hi * .00030 * (1 - .8 * head) - cells * .00006 * pa - lines * .000030 * (.5 + .5 * np.maximum(head, hand)) + fine * .000018 * (1 + 2.5 * hand)).astype('f4')
    # Soft lines: forehead, crow's feet, nasolabial — faint, they belong to people past forty.
    wa = dict(red=1.0, orange=.55, qa=.5)[who]; fl = np.sin((y - ey) / .0088 * np.pi + 1.4 * noise(N, N, 260, 260, 15, 2)); h -= (np.exp(-((fl - 1) / .22) ** 2) * .00012 * fore * np.exp(-(x / .045) ** 2) * wa).astype('f4'); an = np.arctan2(y - ey - .002, np.abs(x) - .043); cr = np.exp(-((np.hypot(np.abs(x) - .052, y - ey) - .010) / .008) ** 2) * (np.abs(x) > .046) * (z > ez - .045); h -= (np.clip(np.sin(an * 11), 0, 1) ** 4 * cr * .00014 * wa).astype('f4')
    for i, d in enumerate((.126, .143, .161)): h -= (np.exp(-((y - (ey - d) + .007 - .012 * np.clip(np.abs(x) / .05, 0, 1) ** 2 + .0022 * noise(N, N, 300, 300, 60 + i, 2)) / .0012) ** 2) * ss(z, ez - .13, ez - .09) * head * .00022 * wa * np.clip(.7 + .5 * noise(N, N, 200, 200, 66 + i, 2), .1, 1.2)).astype('f4')     # the neck folds where it bends
    lv = np.sin(x / .0016 + noise(N, N, 60, 60, 20) * .8); h += (lv * lip * .00006).astype('f4')
    target = dict(red=(186, 130, 103), orange=(126, 84, 62), qa=(211, 156, 131))[who]; fm = mask & (head > .8) & (y > ey - .06) & (y < ey + .06) & (z > ez - .05); lab = cv2.cvtColor((im / 255).astype('f4'), cv2.COLOR_RGB2LAB); want = cv2.cvtColor(np.array([[target]], 'f4') / 255, cv2.COLOR_RGB2LAB)[0, 0]; mean = np.median(lab[fm], 0); kl = want[0] / mean[0]
    lab = np.dstack([lab[..., 0] * kl + 0 * kl, want[1] + 9 * np.tanh((lab[..., 1] - mean[1]) * (.75 - .20 * head) / 9), want[2] + (lab[..., 2] - mean[2]) * .55]); 
    if who != 'orange': f_ = ss(lab[..., 0], want[0] - 18, want[0] + 6) * 0; lab[..., 0] = want[0] + (lab[..., 0] - want[0]) * np.where(lab[..., 0] > want[0], .55, .95 - .20 * head)
    if who != 'orange': rear = head * np.maximum(ss(np.degrees(np.arctan2(np.abs(x), z - .03)), 76, 92), ss(y, ey + .050, ey + .065)); lab[..., 1] -= rear * .7 * np.maximum(lab[..., 1] - want[1] + 1, 0); lab[..., 0] += rear * .5 * np.maximum(want[0] - 2 - lab[..., 0], 0)     # the source paints short red hair on scalp and nape
    if who == 'orange': low = head * ss(ey - y, .004, .034) * ss(z, ez - .100, ez - .070) * (1 - lip); lab[..., 0] += low * (want[0] - lab[..., 0]) * .45     # and cheeks and chin a good deal darker than the forehead
    if who == 'orange':     # the source paints the arms a third lighter than the face
        arm = ndi.gaussian_filter(np.where(mask, np.clip(g('upperarm', 'lowerarm', 'wrist', 'finger'), 0, 1), 0).astype('f4'), 6); am = np.median(lab[mask & (arm > .9)], 0); lab[..., 0] += arm * (am[0] - lab[..., 0]) * .25; lab += arm[..., None] * ((want - am) + np.array([-4, -3, -3])); lab[..., 0] = np.maximum(lab[..., 0], 4)
    col = np.clip(cv2.cvtColor(lab.astype('f4'), cv2.COLOR_LAB2RGB), 0, 1) * 255; print('face', mean.round(), '->', want.round())
    m = noise(N, N, .022 / med, .022 / med, 33, 4); red = np.clip(.55 * cheek + .6 * nose + .35 * np.exp(-((np.abs(x) - .075) / .012) ** 2) * head + .35 * hand * np.clip(m, 0, 1), 0, 1); k = dict(red=.08, orange=.06, qa=.08)[who]; col *= 1 + (red * k)[..., None] * np.array([.35, -1.0, -.75], 'f4'); col *= 1 + (fore * .5)[..., None] * np.array([.0, .012, -.03], 'f4'); col *= 1 + (lip * dict(red=.02, orange=.02, qa=.06)[who])[..., None] * np.array([.6, -1.2, -.8], 'f4'); col *= 1 - (lip * dict(red=.13, orange=.09, qa=.09)[who])[..., None]; col *= 1 + (m * .020 + noise(N, N, .0035 / med, .0035 / med, 35, 2) * .006 + noise(N, N, .0016 / med, .0016 / med, 37, 2) * .006)[..., None] * np.array([.7, 1, 1.15], 'f4') - (lines * .020)[..., None]
    frec = np.clip(noise(N, N, .0013 / med, .0013 / med, 51, 1) - 1.75, 0, 1) * np.clip(m * .5 + .6, 0, 1) * dict(red=.20, orange=.15, qa=.12)[who]; col *= 1 - frec[..., None] * np.array([.35, .5, .6], 'f4')
    q = np.random.default_rng(dict(red=21, orange=22, qa=23)[who]); c = np.flatnonzero((mask & (head > .6) & (lip < .05) & (y > ey - .16)).ravel())     # moles
    for i in q.choice(c, dict(red=34, orange=24, qa=22)[who]): j, i = divmod(int(i), N); s = q.uniform(.0005, .0013); o = int(3 * s / med) + 2; w = np.s_[max(0, j - o):j + o, max(0, i - o):i + o]; e = np.exp(-(np.linalg.norm(P[w] - P[j, i], axis=-1) / s) ** 4); col[w] *= 1 - e[..., None] * q.uniform(.25, .6) * np.array([.62, .85, .95], 'f4'); h[w] += (e * .00012 * (q.random() < .35)).astype('f4')
    rough = .50 + .018 * m + .022 * noise(N, N, .004 / med, .004 / med, 39, 2) - .11 * nose - .10 * fore + .03 * cheek - .12 * lip + .03 * np.clip(pore, -1, 1) + .03 * lines
    if who != 'qa':     # shaved beard and short scalp hair, one dot per hair
        jaw = ss(-(y - (ey - .050) + .35 * np.maximum(0, .02 - np.abs(x)) * (np.abs(y - (ey - .068)) < .02)), -.012, .012) * ss(z, ez - .105, ez - .07) * ss(y, ey - .150, ey - .118) * head * (1 - np.clip(lip * 1.6, 0, 1)); jaw = np.maximum(jaw, ss(-np.abs(x), -.030, -.024) * ss(-np.abs(y - (ey - .057)), -.0095, -.0055) * (z > ez) * head * (1 - np.clip(lip * 2, 0, 1))); side = ss(-np.abs(y - (ey - .02)), -.045, -.02) * ss(-np.abs(z - (ez - .078)), -.012, -.004) * head * .8; jaw = np.maximum(jaw * .95, side); dots = r.random((N, N)) > 1 - .9 * (med / .00055) ** 2; dt = ndi.gaussian_filter(dots.astype('f4'), .85) * 3.6; a = np.clip(jaw * (.42 + .45 * dt) * dict(red=.22, orange=.34)[who], 0, .6); col *= 1 - jaw[..., None] * np.array([.030, .012, 0], 'f4'); col = col * (1 - a[..., None]) + np.array(dict(red=[62, 52, 48], orange=[26, 20, 18])[who], 'f4') * a[..., None]; h += (dt * jaw * .00003).astype('f4'); rough += jaw * .06
    # Eye sockets blend: lighten makehuman's dark rims, keep a soft lash line.
    if who == 'orange': ring = np.exp(-(np.hypot((np.abs(x) - abs(H['eye.L'][0])) / 1.35, y - ey) / .021) ** 4) * (z > ez - .03) * head; want = np.array(target, 'f4'); f = np.clip(col.mean(-1) / want.mean(), .66, 1.05); q = .85 * ring; col = col * (1 - q[..., None]) + want * (f * q)[..., None]
    nr = normal_map(np.zeros((8, 8)), 1); gy, gx_ = np.gradient(h); n3 = np.stack([-gx_ / pxm, gy / pxm, np.ones_like(h)], -1); n3 /= np.linalg.norm(n3, axis=-1, keepdims=True); save(f'{who}_skin', col, n3, np.clip(rough, .2, .9), mask)
for t in todo:
    if os.path.exists(f'{cloth}/{who}_{t}.npz') or t == 'skin': globals()[t]()

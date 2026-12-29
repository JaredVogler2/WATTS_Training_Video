"""Grow hair, one strand at a time, for the film.

    python hair.py "$W"       → wear/hair_<who>.npz

Each person's scalp comes from their own head: short back and sides under the bump cap, a tight crop,
and long hair drawn back into a bun. Eyebrows are strands too. A strand is a row of control points in the
bind pose with the skin vertex it grows from, so it follows the head and catches light along its length.
Strands that start in the neck come first and carry the bones of the skin under them (wi, ww): that skin
slides when the head nods. Eyebrows come last. Strands that do not lie in the mass of the hair are marked (lone).
"""
import sys, os, pickle, numpy as np, cv2
from PIL import Image
from scipy.spatial import cKDTree
from scipy.interpolate import CubicSpline
from scipy import ndimage as ndi
from numba import njit, prange
sys.path.insert(0, os.path.dirname(__file__)); from clothlib import head_skin, lookup
W = sys.argv[1]; MH = os.path.join(os.path.expanduser(os.environ.get('MPFB_DATA', '~/.config/blender/5.2/extensions/.user/user_default/mpfb/data')), '')
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12); ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
class Head:
    def __init__(s, who):
        s.who = who; s.r = np.random.default_rng(dict(red=1, orange=2, qa=3)[who]); P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); s.P = {p['name']: p for p in P}; k = s.P['skin']; s.v, s.n, s.t, s.uv = k['v'].astype('f8'), k['n'].astype('f8'), k['t'], k['uv']; Z = np.load(f'{W}/people/{who}.npz'); s.Z = Z; b = [str(x) for x in Z['bones']]; s.eye = (Z['heads'][b.index('eye.L')] + Z['heads'][b.index('eye.R')]) / 2; s.near = head_skin(Z); s.below = np.array([k.startswith(('neck', 'spine')) for k in b]); s.frame = s.P['frame']; s.out = []
    def roots(s, mask, count):
        """Points on the skin, spread by area times a per-vertex density."""
        a, b, c = (s.v[s.t[:, i]] for i in range(3)); w = np.linalg.norm(np.cross(b - a, c - a), axis=1) * mask[s.t].mean(1); i = s.r.choice(len(s.t), count, p=w / w.sum()); q = s.r.random((count, 2)); q[q.sum(1) > 1] = 1 - q[q.sum(1) > 1]; B = np.stack([1 - q.sum(1), q[:, 0], q[:, 1]], 1); T = s.t[i]
        keep = s.r.random(count) < np.clip((mask[T] * B).sum(1) / np.maximum(mask[T].mean(1), 1e-6), 0, 1); T, B = T[keep], B[keep]; return (s.v[T] * B[..., None]).sum(1), unit((s.n[T] * B[..., None]).sum(1)), T[np.arange(len(T)), B.argmax(1)]
    def edge(s, inside):
        """Distance from every inside vertex to the hairline."""
        o = s.v[~inside & (np.linalg.norm(s.v - s.v[inside].mean(0), axis=1) < .16)]; return np.where(inside, cKDTree(o).query(s.v)[0], 0)
    def chart(s, p): return np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 2] - .03)), (p[:, 1] - s.eye[1]) * 1e3
    def hairline(s, line, amp=1):
        """Outline of the hair on the unrolled head: degrees round it from the nose, millimetres above the eyes. Each side gets its own irregularities. inside() is the distance to it."""
        Q = 4; A = np.zeros((270 * Q, 1200), 'u1'); cv2.fillPoly(A, [((np.array(line, 'f8') - [-20, -110]) * [1.36, 1] * Q).astype(int).reshape(-1, 1, 2)], 1); sd = (cv2.distanceTransform(A, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - A, cv2.DIST_L2, 5)) / Q; noise = lambda w: (lambda n: n / n.std())(cv2.GaussianBlur(s.r.normal(size=A.shape).astype('f4'), (0, 0), w * Q)); SD = [sd + amp * (2.1 * noise(4.5) + 1.5 * noise(1.9) + .7 * noise(.8)) for _ in range(2)]
        def inside(p): ph, y = s.chart(p); i = np.clip(((y + 110) * Q).astype(int), 0, A.shape[0] - 1); j = np.clip(((ph + 20) * 1.36 * Q).astype(int), 0, A.shape[1] - 1); return np.where(p[:, 0] > 0, SD[0][i, j], SD[1][i, j])
        s.inside = inside
    def press(s, p):
        """Hair under the arms of the glasses is pressed flat by them."""
        q = p.reshape(-1, 3).copy(); f, n = s.frame['v'].astype('f8'), s.frame['n'].astype('f8'); d, j = cKDTree(f).query(q, distance_upper_bound=.006); k = np.flatnonzero(np.isfinite(d)); e = ((q[k] - f[j[k]]) * n[j[k]]).sum(1); m = e < .0003; q[k[m]] += n[j[k[m]]] * (.0003 - e[m])[:, None]; return q.reshape(p.shape)
    def under(s, q):
        """Where points lie against the cloth of the cap: metres outside it, metres up from its hem, metres past its hem, and which way is out."""
        c = s.P['cap']; e = c['col'][:, 1].astype('f8'); t = c['t'][(e[c['t']] > 0).any(1)]; S, f, n, up = lookup(c['v'].astype('f8'), t, c['n'].astype('f8'))(q, e[:, None] * .04); w = ((q - f) * n).sum(1); return w, up[:, 0], np.sqrt(np.maximum(S * S - w * w, 0)), n
    def tuck(s, p):
        """Hair under the cap stays below its cloth and the band inside. It comes out under the hem and rises from there."""
        q = p.reshape(-1, 3).copy(); w, up, past, n = s.under(q); lid = -.0036 - .0032 * np.clip(up / .010, 0, 1) + .60 * past; q -= n * np.where(w > -.03, np.maximum(w - lid, 0), 0)[:, None]; return q.reshape(p.shape)
    def add(s, p, n, root, rad, tone, dark, lone=0): s.out.append((p.astype('f4'), n.astype('f4'), root.astype('i4'), rad.astype('f4'), tone.astype('f4'), dark.astype('f4'), np.full(len(p), lone, 'u1')))
    def brows(s, count):
        p = s.P['brows']; v, t, uv = p['v'].astype('f8'), p['t'], p['uv']; d = MH + 'eyebrows/' + dict(red='eyebrow001', orange='eyebrow006', qa='eyebrow010')[s.who]; f = [os.path.join(d, x) for x in sorted(os.listdir(d)) if x.lower().endswith('.png') and 'norm' not in x.lower() and 'thumb' not in x.lower()][0]; im = np.asarray(Image.open(f).convert('RGBA')).astype('f4')[..., 3] / 255; im = ndi.gaussian_filter(im, 3); N = count * 14
        i = s.r.integers(0, len(t), N); a, b, c = (v[t[:, k]] for k in range(3)); ar = np.linalg.norm(np.cross(b - a, c - a), axis=1); i = s.r.choice(len(t), N, p=ar / ar.sum()); q = s.r.random((N, 2)); q[q.sum(1) > 1] = 1 - q[q.sum(1) > 1]; B = np.stack([1 - q.sum(1), q[:, 0], q[:, 1]], 1); T = t[i]; P0 = (v[T] * B[..., None]).sum(1); u = (uv[T] * B[..., None]).sum(1); al = im[np.clip(((1 - u[:, 1]) * im.shape[0]).astype(int), 0, im.shape[0] - 1), np.clip((u[:, 0] * im.shape[1]).astype(int), 0, im.shape[1] - 1)]; k = np.flatnonzero(s.r.random(N) < np.clip((al - .10) * 1.6, 0, 1))[:count * 2]
        P0 = P0[k]; j = cKDTree(s.v).query(P0)[1]; n = s.n[j]; P0 = P0 - n * ((P0 - s.v[j]) * n).sum(1, keepdims=True); sg = np.sign(P0[:, :1]); x = np.abs(P0[:, 0]); lat = ss(x, .012, .050); up = (1 - lat) * .95 + lat * -.12 + s.r.normal(0, .16, len(x)); top = P0[:, 1] - np.interp(x, np.sort(x), P0[np.argsort(x), 1]); D = np.concatenate([sg * (.35 + .65 * lat)[:, None], up[:, None], np.zeros((len(x), 1))], 1); D = unit(D - n * (D * n).sum(1, keepdims=True)); L = s.r.uniform(.0050, .0082, len(x)) * (1 - .35 * lat); S = np.linspace(0, 1, 6)
        p = P0[:, None] + D[:, None] * (L[:, None] * S)[..., None] + n[:, None] * (.0011 * np.sin(S * 2.4))[None, :, None] + np.array([0, -1, 0]) * (L[:, None] * .22 * S ** 2 * (up[:, None] > .2))[..., None]; s.add(p, np.repeat(n[:, None], 6, 1), j, np.full(len(p), 4.2e-5), .8 + .4 * s.r.random(len(p)), np.tile(.75 + .25 * S, (len(p), 1)), 1)
    def save(s):
        K = max(o[0].shape[1] for o in s.out); L = []
        for p, n, root, rad, tone, dark, lone in s.out:
            k = p.shape[1]; x = np.linspace(0, k - 1, K); i = np.minimum(x.astype(int), k - 2); f = (x - i)[None, :, None]; g = lambda a: a[:, i] * (1 - f) + a[:, i + 1] * f; L.append((g(p), unit(g(n)), root, rad, tone, g(dark[..., None])[..., 0], lone))
        z = [np.concatenate([l[i] for l in L]).astype(t) for i, t in enumerate(('f4', 'f4', 'i4', 'f4', 'f4', 'f4', 'u1'))]; w = s.Z['skin_w'].astype('f8'); loose = (s.P['skin']['ww'] * s.below[s.P['skin']['wi']]).sum(1)[z[2]] > .03; loose[-len(s.out[-1][0]):] = False; k = np.r_[np.flatnonzero(loose), np.flatnonzero(~loose)]; z = [a[k] for a in z]; m = loose.sum(); a = s.near(z[0][:m].reshape(-1, 3), w)[3]
        if 'cap' in s.P: _, _, past, _ = s.under(z[0][:m, 0].astype('f8')); k = np.repeat(ss(-past, -.014, -.002), K)[:, None]; a = a * (1 - k) + (np.arange(a.shape[1]) == [str(b) for b in s.Z['bones']].index('head')) * k     # held by the cap
        wi = np.argsort(-a, 1)[:, :6]; ww = np.take_along_axis(a, wi, 1); ww /= ww.sum(1, keepdims=True)
        np.savez(f'{W}/wear/hair_{s.who}.npz', p=z[0], n=z[1], root=z[2], rad=z[3], tone=z[4], dark=z[5], lone=z[6], wi=wi.reshape(m, K, 6).astype('u1'), ww=ww.reshape(m, K, 6).astype('f4')); print(s.who, z[0].shape, 'of them in the neck', m)
def red():
    # Clipped short round ears and neck, longer upward, and on under the cap.
    h = Head('red'); g = h.r; h.hairline([[47, 160], [49, 34], [52.5, 22], [56, 9], [57.5, -6], [58.5, -21], [62, -24], [64, -11], [67.5, 1], [71, 9.5], [79, 12], [86, 9.5], [89.5, 4], [91.5, -9], [92.5, -23], [95, -37], [101, -48], [113, -55], [131, -59], [150, -58], [166, -60], [180, -57], [200, -57], [200, 160]], .8); near = np.linalg.norm(h.v - h.eye - [0, 0, -.09], axis=1) < .17; ph, y = h.chart(h.v); under = y < np.interp(ph, [44, 60, 80, 100, 120, 140, 160], [38, 31, 29, 26, 19, 15, 12]) + 13; sd = h.inside(h.v); p, n, r = h.roots(((sd > -4) & under & near) * 1., 80000); d = h.inside(p); k = g.random(len(p)) < np.clip(.12 + .88 * ss(d, 0, 7), 0, 1) * (d > 0); p, n, r, d = p[k], n[k], r[k], d[k]; k = len(p)
    # Clipped hair stands in small tufts, each with its own length, slant and shade.
    def tufts(N): c = p[g.permutation(k)[:N]]; i = cKDTree(c).query(p)[1]; return lambda v: g.normal(0, v, N)[i]
    A, B_ = tufts(1500), tufts(9000); L = (.0021 + .0118 * ss(d, 1.5, 42)) * g.uniform(.78, 1.12, k) * np.exp(A(.07) + B_(.09)); back = ss(-p[:, 2], -.03, .05); D = np.stack([np.zeros(k), -np.ones(k), -.55 * (1 - back)], 1) + g.normal(0, .11, (k, 3)); D = unit(D - n * (D * n).sum(1, keepdims=True)); D = unit(D + np.cross(n, D) * (A(.16) + B_(.16))[:, None]); S = np.linspace(0, 1, 7)
    q = p[:, None] + D[:, None] * (L[:, None] * S)[..., None] + n[:, None] * ((L[:, None] * .42 * np.sin(np.clip(S * 1.7, 0, 1.75))) * (g.uniform(.65, 1.15, k) * np.exp(B_(.20)))[:, None])[..., None]; h.add(h.tuck(h.press(q - n[:, None] * .0003)), np.repeat(n[:, None], 7, 1), r, np.full(k, 4.4e-5), g.uniform(.72, 1.28, k) * np.exp(A(.10) + B_(.13)), np.tile(.45 + .55 * S, (k, 1))); h.brows(330); h.save()
def orange():
    h = Head('orange'); im = np.asarray(Image.open(f'{W}/ctex/orange_skin_c.webp').convert('L')).astype('f4'); im = ndi.gaussian_filter(im, 14); N = im.shape[0]; lum = im[np.clip(((1 - h.uv[:, 1]) * N).astype(int), 0, N - 1), np.clip((h.uv[:, 0] * N).astype(int), 0, N - 1)]; top = h.v[:, 1].max(); y = h.v[:, 1]; back = h.v[:, 2] < .045; k = np.clip((52 - lum) / 22, 0, 1) * (y > top - .195) * ((y > h.eye[1] - .012) | back) * ((h.v[:, 2] < h.eye[2] + .005) | (y > h.eye[1] + .045)); p, n, r = h.roots(k, 60000); d = k[r]; m = len(p); L = (.0022 + .0042 * np.sqrt(d)) * h.r.uniform(.7, 1.2, m); a0 = h.r.random(m) * 6.28; R = h.r.uniform(.0005, .0011, m); t = unit(np.cross(n, [.3, .2, .9])); b = np.cross(n, t); S = np.linspace(0, 1, 7); w = a0[:, None] + S * h.r.uniform(4, 8, m)[:, None] * h.r.choice([-1, 1], m)[:, None]; rr = R[:, None] * np.sqrt(S)
    q = p[:, None] + n[:, None] * (L[:, None] * S - .0003)[..., None] + t[:, None] * (np.cos(w) * rr)[..., None] + b[:, None] * (np.sin(w) * rr)[..., None]; h.add(h.press(q), np.repeat(n[:, None], 7, 1), r, np.full(m, 4.4e-5), h.r.uniform(.7, 1.4, m), np.tile(.25 + .75 * S, (m, 1))); h.brows(330); h.save()
@njit(cache=True)
def lay(p, w, o, s, V):
    """Fill a grid with strands: length times width of the hair in each cell."""
    for i in range(p.shape[0]):
        for j in range(p.shape[1] - 1):
            d = p[i, j + 1] - p[i, j]; L = np.sqrt((d ** 2).sum()); n = int(L / (.7 * s)) + 1
            for k in range(n):
                q = (p[i, j] + d * ((k + .5) / n) - o) / s; x, y, z = int(q[0]), int(q[1]), int(q[2])
                if 0 <= x < V.shape[0] and 0 <= y < V.shape[1] and 0 <= z < V.shape[2]: V[x, y, z] += L / n * w[i]
@njit(cache=True, parallel=True)
def sky(p, n, dirs, o, s, V, step, N):
    """Share of the light from outside that reaches each point through the hair around it."""
    out = np.zeros(len(p), 'f4')
    for i in prange(len(p)):
        a = 0.; b = 0.
        for d in range(len(dirs)):
            c = n[i, 0] * dirs[d, 0] + n[i, 1] * dirs[d, 1] + n[i, 2] * dirs[d, 2]
            if c < .15: continue
            t = 0.
            for k in range(1, N + 1):
                x = int((p[i, 0] + dirs[d, 0] * step * k - o[0]) / s); y = int((p[i, 1] + dirs[d, 1] * step * k - o[1]) / s); z = int((p[i, 2] + dirs[d, 2] * step * k - o[2]) / s)
                if 0 <= x < V.shape[0] and 0 <= y < V.shape[1] and 0 <= z < V.shape[2]: t += V[x, y, z]
            a += c * np.exp(-t * step); b += c
        out[i] = a / b
    return out
def qa():
    h = Head('qa'); g = h.r; e = h.eye; near = h.near; hv = h.Z['hair_v'].astype('f8'); C = np.array([0, e[1] + .035, .018]); bun = hv[(hv[:, 1] > e[1] + .03) & (np.linalg.norm(hv - C, axis=1) > .128)]; cb = (bun.min(0) + bun.max(0)) / 2; cb[0] = 0; a = unit(cb - C); t = unit(np.cross(a, [1., 0, 0])); b = np.cross(a, t)
    # Everything on the scalp is measured from the tie: how far round the head (om), and to which side (az). All hair is combed toward om = 0.
    polar = lambda p: (np.arccos(np.clip(unit(p - C) @ a, -1, 1)), np.arctan2((p - C) @ b, (p - C) @ t)); ray = lambda om, az: np.cos(om)[..., None] * a + np.sin(om)[..., None] * (np.cos(az)[..., None] * t + np.sin(az)[..., None] * b); NO, NA = 512, 1024; cell = lambda om, az: np.clip((om / np.pi * NO).astype(int), 0, NO - 1) * NA + ((az / (2 * np.pi) % 1) * NA).astype(int) % NA
    def look(M, om, az): u = np.clip(om / np.pi * NO - .5, 0, NO - 1.001); v = (az / (2 * np.pi) % 1) * NA - .5; i, j = u.astype(int), np.floor(v).astype(int); f, q = u - i, v - j; return (M[i, j % NA] * (1 - q) + M[i, (j + 1) % NA] * q) * (1 - f) + (M[i + 1, j % NA] * (1 - q) + M[i + 1, (j + 1) % NA] * q) * f
    # How far the skull reaches in each direction, without the ears.
    T = h.Z['skin_t'][h.Z['skin_m'] != [i for i, k in enumerate(h.Z['skin_mats']) if 'ears' in str(k)][0]]; v = h.Z['skin_v'].astype('f8'); T = T[(v[T][:, :, 1] > e[1] - .115).all(1) & (np.abs(v[T][:, :, 0]) < .1).all(1)]; A, B, D = (v[T[:, k]] for k in range(3)); w = np.linalg.norm(np.cross(B - A, D - A), axis=1); i = g.choice(len(T), 2500000, p=w / w.sum()); q = g.random((len(i), 2)); q[q.sum(1) > 1] = 1 - q[q.sum(1) > 1]; P = A[i] + (B - A)[i] * q[:, :1] + (D - A)[i] * q[:, 1:]; i = cell(*polar(P)); w = np.bincount(i, minlength=NO * NA).reshape(NO, NA); r = np.bincount(i, np.linalg.norm(P - C, axis=1), NO * NA).reshape(NO, NA) / np.maximum(w, 1); w = (w > 0) * 1.; R, done = np.zeros((2, NO, NA))
    for sg in (1.2, 3, 8, 20, 50): x, y = (ndi.gaussian_filter(q, sg, mode=('nearest', 'wrap')) for q in (r * w, w)); k = np.clip(y * 6, 0, 1) * (1 - done); R += k * x / np.maximum(y, 1e-9); done += k
    R /= np.maximum(done, 1e-9); F = h.frame['v'].astype('f8'); arm = np.full(NO * NA, .1); i = cell(*polar(F)); np.minimum.at(arm, i, np.linalg.norm(F - C, axis=1) - R.ravel()[i]); arm = ndi.gaussian_filter(ndi.grey_erosion(arm.reshape(NO, NA), 13, mode='wrap'), 2, mode='wrap')     # room under the arms of the glasses
    # The hairline on the unrolled head: degrees round it from the nose, millimetres above the eyes. Each side has its own irregularities.
    h.hairline([[-20, 65], [0, 64], [10, 63.5], [20, 59], [28, 51.5], [34, 42], [38, 33], [42, 25], [46, 16], [50, 8], [53.5, -2], [56.5, -11], [59, -15], [61, -12], [62.5, -4], [65, 6], [71, 11], [79, 11], [85, 6.5], [89.5, -3], [92, -15], [94.5, -28], [98, -41], [105, -54], [117, -63], [133, -69], [150, -68], [165, -71], [180, -67], [200, -67], [200, 160], [-20, 160]]); chart, inside = h.chart, h.inside
    def comb(p, n): d = unit(p - C); q = a - d * (d @ a)[:, None]; return unit(q - n * (q * n).sum(1, keepdims=True))
    sv = inside(h.v); lid = (h.v[:, 1] > e[1] - .10) & (np.linalg.norm(h.v - C, axis=1) < .16) & (np.abs(h.v[:, 0]) < .092); out = []
    K = 22; END = .17; s = np.linspace(0, 1, K)[None]; sk = s ** 1.5; p, n, root = h.roots(((sv > -4) & lid) * 1., 150000); d = inside(p); ph, _ = chart(p); wide = np.interp(ph, [0, 25, 38, 55, 75, 95, 115, 180], [10, 10, 14, 11, 6, 5, 7, 7]); om0, az0 = polar(p); k = np.flatnonzero((g.random(len(p)) < np.clip(.12 + .88 * ss(d, 0, wide), 0, 1) * (d > 0)) & (om0 > END + .12)); k = np.sort(g.permutation(k)[:84000]); p, n, root, om0, az0 = (q[k] for q in (p, n, root, om0, az0)); m = len(p); tg = comb(p, n); side = np.cross(n, tg)
    # Hair hangs together in locks, and those in finer ones: long along the comb, narrow across.
    def locks(N, slim): c = g.permutation(m)[:N]; j = cKDTree(p[c]).query(p, 24, workers=2)[1]; q = p[:, None] - p[c][j]; x = (q * side[:, None]).sum(-1); i = np.argmin(((q * tg[:, None]).sum(-1) / slim) ** 2 + x ** 2, 1); r = np.arange(m); I, x = j[r, i], x[r, i]; w = np.sqrt(np.bincount(I, x * x, N) / np.maximum(np.bincount(I, minlength=N), 1)) * 1.9 + 2e-4; return I, x, np.clip(x / w[I], -1.3, 1.3)
    def sway(N, u, v, I): u, v, f = g.normal(0, u, N), g.normal(0, v, N), g.random(N) * 6.28; return (u[:, None] * np.sin(np.pi * s) + v[:, None] * (np.sin(2 * np.pi * s + f[:, None]) - np.sin(f)[:, None] * (1 - s)))[I]
    N1, N2 = 270, 2400; I1, x1, u1 = locks(N1, 4.); I2, x2, u2 = locks(N2, 5.); stray = g.random(m) < .03; off = sway(N1, .0032, .0016, I1) + sway(N2, .0011, .0007, I2) + sway(m, .0005, .0004, slice(None)) * np.where(stray, 7, 1)[:, None] - (x1[:, None] * .30 + x2[:, None] * .45) * ss(s, .04, .8); om = om0[:, None] + (END - om0)[:, None] * sk; u = np.degrees(np.abs(az0)); low = np.radians(np.where((om0 > 2.03) & (u < 84) & (u > 50), 84.5 + .15 * (u - 67) - u, 0)) * np.sign(az0); az = az0[:, None] + low[:, None] * ss(om, om0[:, None], 2.0) + off / (np.linalg.norm(p - C, axis=1) * np.sin(om0))[:, None]; r = look(R, om, az)
    # (What grows in front of an ear is combed up and over it.)
    # Hair from the hairline lies on top of what grows closer to the tie. It thickens from nothing at the edge.
    i = ((az0 / (2 * np.pi) % 1) * 180).astype(int); far = np.array([np.percentile(om0[i == j], 98.5) if (i == j).sum() > 8 else np.nan for j in range(180)]); ok = ~np.isnan(far); far = ndi.gaussian_filter1d(np.interp(np.arange(180), np.flatnonzero(ok), far[ok], period=180), 1.5, mode='wrap'); rim = np.interp((az / (2 * np.pi) % 1) * 180, np.arange(-1, 182) + .5, far[np.arange(-1, 182) % 180]); gone = np.maximum(rim - om, 0) * r; run = sk * (om0 - END)[:, None] * r; up = ss(run, 0, .012)
    H = (.0027 * (1 - np.exp(-gone / .018)) + .0024 * ss(gone, .03, .10)) * np.clip(.78 * np.clip((om0[:, None] - om) / np.maximum(rim - om, .10), 0, 1) + .30 * g.random(m)[:, None] * ss(sk, 0, .12) + .06 * stray[:, None], 0, 1) + up * (g.normal(0, .00075, N1)[I1][:, None] * np.sin(np.pi * np.clip(s * 1.1, 0, 1)) + g.normal(0, .00032, N2)[I2][:, None] + .0012 * (1 - u1 ** 2)[:, None] * ss(gone, .004, .03) + .00045 * (1 - u2 ** 2)[:, None] + stray[:, None] * .0010); H = np.maximum(np.minimum(H, np.maximum(look(arm, om, az) - .0004, .0002)), .00025 * ss(run, 0, .003)); q = C + ray(om, az) * (r + H)[..., None]; q[:, 0] = p - n * .0004
    S, c, nn = near(q[:, 1:].reshape(-1, 3)); need = np.minimum(H[:, 1:], .0006).ravel() * .8 + .0001; q[:, 1:] = np.where((S < need)[:, None], c + nn * need[:, None], q[:, 1:].reshape(-1, 3)).reshape(m, K - 1, 3); q[:, 2:-1] = .5 * q[:, 2:-1] + .25 * (q[:, 1:-2] + q[:, 3:]); some = lambda N, v: np.exp(g.normal(0, v, N)); out.append([q, root, np.full(m, 3.6e-5), some(N1, .11)[I1] * some(N2, .08)[I2] * some(m, .16)])
    # Bun: the tail, twisted into a rope and wound round its own root.
    M = 17000; c0 = C + a * look(R, np.array([.02]), np.array([0.]))[0]; x = np.linspace(0, 1, 400); f = 2 * np.pi * 1.95 * x + .9; mid = c0 + a * (.0238 - .0165 * x ** 1.1 + .0012 * np.sin(f * 1.7 + 1) - .012 * (1 - ss(x, 0, .16)))[:, None] + (np.cos(f)[:, None] * t + np.sin(f)[:, None] * b) * (.0035 + .0225 * x ** .72)[:, None]; fat = np.interp(x, [0, .12, .3, .8, .94, 1], [.0052, .0095, .0100, .0092, .0066, .0030]); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))]; tt = unit(np.gradient(mid, axis=0)); e1 = unit(a - tt * (tt @ a)[:, None]); e2 = np.cross(tt, e1); at = lambda z: np.stack([np.interp(l, L, z[:, i]) for i in range(3)], -1)
    l = np.clip((g.random(M) * (L[-1] + .03) - .03)[:, None] + g.uniform(.055, .105, M)[:, None] * s, 0, L[-1]); th0 = g.random(M) * 13; bundle = np.round(th0); th0 = (th0 + (bundle - th0) * .35) * 2 * np.pi / 13; bundle = bundle.astype(int) % 13; turn = 2 * np.pi * l / .088; th = th0[:, None] + turn + g.normal(0, .10, (M, 1)) * np.sin(3.1 * s) + .12 * np.sin(l / .013 + bundle[:, None] * 1.45); fly = (g.random(M) < .02) * g.uniform(.06, .32, M); rad = np.interp(l, L, fat) * (.45 + .55 * g.random(M) ** .33)[:, None] * (1 + .085 * np.cos(13 * th0)[:, None] + .07 * np.cos(3 * (th - turn))) * (1 - .30 * (1 - ss(s, 0, .14)) - .30 * ss(s, .86, 1)) * (1 + fly[:, None] * np.sin(np.pi * s)); q = at(mid) + (at(e1) * np.cos(th)[..., None] + at(e2) * np.sin(th)[..., None]) * rad[..., None]; out.append([q, np.full(M, cKDTree(h.v).query(c0)[1]), np.full(M, 3.6e-5), some(13, .10)[bundle] * some(M, .16)])
    # Fine short hair along the edge, in front of the ears and in the neck, and a few strands that got away.
    def short(mask, N, way, size, rise, curl, rad, tone, KK=9, sag=0):
        p, n, root = h.roots(mask * 1., N); k = g.random(len(p)) < way(p, n)[1]; p, n, root = p[k], n[k], root[k]; D = way(p, n)[0]; D = unit(D - n * (D * n).sum(1, keepdims=True)); m = len(p); L = g.uniform(*size, m)[:, None]; z = np.linspace(0, 1, KK); c = g.normal(0, curl, m)[:, None] + 1e-6; q = p[:, None] + (D[:, None] * np.sin(c * z)[..., None] + np.cross(n, D)[:, None] * (1 - np.cos(c * z))[..., None]) * (L / c)[..., None] + n[:, None] * (L * g.uniform(*rise, (m, 1)) * np.sin(z * 2.2))[..., None] - np.array([0, 1., 0]) * (sag * L * z ** 2)[..., None]
        S, _, nn = near(q[:, 1:].reshape(-1, 3)); q[:, 1:] += (nn * np.maximum(.00025 - S, 0)[:, None]).reshape(m, KK - 1, 3); q[:, 0] -= n * .0003; out.append([h.press(q), root, g.uniform(*rad, m), g.uniform(*tone, m)])
    jit = lambda p, v: g.normal(0, v, p.shape); gap = lambda ph: np.where((ph > 60) & (ph < 90), .15, 1)
    def edge(p, n): x = inside(p); return comb(p, n) + jit(p, .24) - [0, .10, 0], ss(x, -7, 0) * (1 - ss(x, 2, 7)) * gap(chart(p)[0])
    def burn(p, n): x = inside(p); ph, y = chart(p); return np.tile([0, -.9, -.45], (len(p), 1)) + jit(p, .15), ss(x, -11, -1) * (1 - ss(x, 1, 7)) * ((ph > 47) & (ph < 63.5) & (y < 8))
    def neck(p, n): x = inside(p); return comb(p, n) * .5 + np.stack([-np.sign(p[:, 0]) * .5, 0 * x - .25, 0 * x], 1) + jit(p, .22), ss(x, -13, -1) * (1 - ss(x, 0, 5)) * ss(chart(p)[0], 100, 112)
    def free(p, n): return comb(p, n) + jit(p, .16), (inside(p) > 5) * .9
    short(lid & (sv > -10) & (sv < 10), 11000, edge, (.004, .015), (.03, .12), .6, (1.4e-5, 2.4e-5), (1., 1.6)); short(lid & (sv > -25), 40000, burn, (.003, .010), (.02, .10), .5, (1.4e-5, 2.5e-5), (.9, 1.4)); short(lid & (sv > -20) & (sv < 9), 7000, neck, (.005, .014), (.03, .12), .7, (1.4e-5, 2.4e-5), (.9, 1.5)); short(lid & (sv > 3), 330, free, (.015, .055), (.05, .20), .9, (2.0e-5, 3.0e-5), (.9, 1.3), 14)
    def wisp(sg, path, N, wide, size):     # (degrees, millimetres, millimetres off the skin) …
        x = []
        for ph, y, up in path: c = np.array([0, e[1] + y * 1e-3, .03]); d = np.array([np.sin(np.radians(ph)) * sg, 0, np.cos(np.radians(ph))]); q = c + d * np.linspace(.02, .2, 600)[:, None]; x.append(q[np.argmax(near(q)[0] > up * 1e-3)])
        x = np.array(x); l = np.r_[0, np.cumsum(np.linalg.norm(np.diff(x, axis=0), axis=1))]; z = np.linspace(0, 1, 14); q = CubicSpline(l, x)(l[-1] * g.uniform(*size, N)[:, None] * z); o1, o2 = g.normal(size=(2, N, 1)); w = wide * 1e-3 * (.9 - .55 * np.sin(np.pi * z * .8) + .9 * z ** 3); q += np.array([sg * .35, 0, .94]) * (o1 * w)[..., None] + np.array([sg * .94, 0, -.35]) * (o2 * w * .5)[..., None] + g.normal(0, .0018, (N, 1, 3)) * z[None, :, None] ** 2 + np.array([0, 0, .0008]) * np.sin(z * 9 + g.normal(0, .5, (N, 1)))[..., None]; S, _, nn = near(q[:, 1:].reshape(-1, 3)); q[:, 1:] += (nn * np.maximum(.0004 - S, 0)[:, None]).reshape(N, 13, 3); out.append([h.press(q), cKDTree(h.v).query(q[:, 0])[1], np.full(N, 3e-5), g.uniform(.8, 1.35, N)])
    wisp(1, [(49, 14, .5), (48, 8, 1.6), (48, -4, 3), (49.5, -18, 4), (53, -32, 3.5), (57, -44, 2.5)], 26, 1.0, (.4, 1)); wisp(-1, [(51, 13, .5), (50, 6, 1.6), (50.5, -6, 3), (52.5, -18, 3.5), (55.5, -29, 3)], 18, .9, (.45, 1)); wisp(1, [(132, -66, 0), (131, -73, 3), (134, -83, 5), (139, -92, 5)], 12, .9, (.6, 1)); wisp(-1, [(158, -68, 0), (157, -75, 3), (154, -84, 4), (152, -94, 6)], 14, .9, (.6, 1)); wisp(-1, [(121, -61, 0), (119, -69, 3), (121, -78, 4)], 9, .8, (.6, 1))
    # Which way a strand faces and how open it lies are read from the finished hair, so locks, grooves and the hollow round the bun shade themselves.
    x = np.concatenate([o[0].reshape(-1, 3) for o in out]); lo = x.min(0) - .006; V = np.zeros(((x.max(0) + .006 - lo) / .001).astype(int) + 1, 'f4')
    for o in out: lay(o[0], o[2] * 2, lo, .001, V)
    V /= .001 ** 3; G = -np.stack(np.gradient(ndi.gaussian_filter(V, 1.3)), -1); V = ndi.gaussian_filter(V, .55) * .30; dirs = unit(np.random.default_rng(1).normal(size=(40, 3)))
    for i, (q, root, rad, tone) in enumerate(out): k = q.shape[1]; x = q.reshape(-1, 3); j = np.clip(((x - lo) / .001).astype(int), 0, np.array(V.shape) - 1); f = G[j[:, 0], j[:, 1], j[:, 2]]; w = np.linalg.norm(f, axis=1); nn = unit(unit(f) * np.clip(w / (np.percentile(w, 40) + 1e-6), 0, 1)[:, None] + .35 * unit(x - (c0 + a * .012 if i == 1 else C))); T = unit(np.gradient(q, axis=1)).reshape(-1, 3); nn = unit(nn - T * (nn * T).sum(1, keepdims=True)); h.add(q, nn.reshape(q.shape), root, rad, tone, np.clip(1.25 * sky(x, nn, dirs, lo, .001, V, .0011, 11), 0, 1).reshape(-1, k), i > 1)
    h.brows(260); h.save()
for f in (sys.argv[2:] or ['red', 'orange', 'qa']): globals()[f]()

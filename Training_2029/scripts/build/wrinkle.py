"""Bake the fine wrinkles of a garment into its texture space.

    python wrinkle.py <work> <who> <garment> [picture.jpg]   → wrinkle/<who>_<garment>.npz

Wrinkles set in cloth where the body folds it again and again: inside the elbow, at the armpit, behind
the knee, over the boot. The folds of the moment come from the simulation; these stay. wrinkle.cpp gives
the cut garment a little too much cloth in those places, mostly along the limb, and buckles a mesh with
2.5 mm between points over it: the creases run round the limb, as they do in worn twill. It works on the
garment as cut, not on a pose, where cloth pinched in a bent knee left a tangle.
Saved: slopes along the texture's two axes and height, 2048 px.
"""
import sys, os, subprocess, numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix, diags
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from raster import raster, sample, clay
work, who, g = sys.argv[1:4]; N = 2048
G = np.load(f'{work}/cloth/{who}_{g}.npz'); Z = np.load(f'{work}/people/{who}.npz'); J = dict(zip([str(b) for b in Z['bones']], Z['heads'].astype('f8')))
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12); ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
class Mesh:
    """Triangles on welded points (t) and on texture points (r), split four ways together."""
    def __init__(s, t, r, src): s.t, s.r, s.src, s.up = t, r, src, []
    def split(s, *P, uv):
        def one(t, n):
            e = np.sort(np.stack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]], 1).reshape(-1, 2), 1); u, i = np.unique(e, axis=0, return_inverse=True); i = i.reshape(-1, 3) + n; a, b, c = t.T; x, y, z = i.T
            return u, np.concatenate([np.stack(q, 1) for q in ((a, x, z), (x, b, y), (z, y, c), (x, y, z))])
        ew, t = one(s.t, len(P[0])); er, r = one(s.r, len(uv)); out = [np.concatenate([p, p[ew].mean(1)]) for p in P]; uv = np.concatenate([uv, uv[er].mean(1)]); src = np.empty(len(uv), 'i8'); src[r.ravel()] = t.ravel(); s.t, s.r, s.src = t, r, src; return *out, uv
    def edges(s): return np.unique(np.sort(np.concatenate([s.t[:, [0, 1]], s.t[:, [1, 2]], s.t[:, [2, 0]]]), 1), axis=0)
def normals(P, t): n = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); o = np.zeros_like(P); [np.add.at(o, t[:, k], n) for k in range(3)]; return unit(o)
def smoother(E, n):
    W = coo_matrix((np.ones(len(E)), E.T), (n, n)).tocsr(); W = W + W.T; return diags(1 / np.maximum(np.asarray(W.sum(1)).ravel(), 1)) @ W
def smooth(P, W, k, fix):
    for i in range(k): P = P + np.where(fix, 0, (.5 if i % 2 == 0 else -.52))[:, None] * (W @ P - P)   # Taubin: rounds the facets without shrinking
    return P
t0 = G['t'].astype('i8'); rt = G['rt'].astype('i8'); src = G['src'].astype('i8')
# Both triangle lists must run in the same order.
order = {tuple(sorted(q)): i for i, q in enumerate(t0.tolist())}; t0 = src[rt]; m = Mesh(t0, rt, src); F = {k[2:]: G[k].astype('f8') for k in G.files if k.startswith('F_')}; v = G['v'].astype('f8'); x, y = np.abs(v[:, 0]), v[:, 1]
bump = lambda d, w: np.exp(-(d / w) ** 2)
side = np.where(v[:, :1] > 0, 1., -1.) * [1, 0, 0] + [0, 1, 1]; way = lambda a, b: unit(J[b] - J[a]) * side   # from joint to joint, on the wearer's left or right
# Spare cloth along the limb and round it, as a share of the length that is there.
if g == 'shirt':
    st = F['station']; arm = ss(F['armhole'], 0, .01) * (st > 0); end = st.max(); crook = bump((st - 1) * .27, .075) * arm; pit = bump(F['armhole'], .06); low = ss(st, end - .5, end - .12) * arm
    axis = np.where(arm[:, None] > 0, unit(way('upperarm01.L', 'lowerarm01.L') * (1 - ss(st, .85, 1.15))[:, None] + way('lowerarm01.L', 'wrist.L') * ss(st, .85, 1.15)[:, None]), [0., 1., 0.])
    along = .022 + .024 * arm + .150 * crook + .066 * pit + .060 * low; across = .020 + .024 * crook + .024 * pit + .040 * low + .050 * (1 - arm) * bump(F['hem'] - .06, .07)
elif g == 'trousers':
    kn, hip = J['lowerleg01.L'][1], J['upperleg01.L'][1]; knee, crot, brk = bump(y - kn, .085) * np.where(F['side'] > 0, .5, 1.), bump(y - (hip - .05), .075) * bump(F['center'], .13), bump(F['hem'] - .02, .11)
    k = ss(y, kn - .06, kn + .06)[:, None]; axis = unit(way('upperleg01.L', 'lowerleg01.L') * k + way('lowerleg01.L', 'foot.L') * (1 - k)); along = .024 + .150 * knee + .100 * crot + .150 * brk; across = .016 + .020 * knee + .024 * crot + .032 * brk
else: axis = np.tile([0., 1., 0.], (len(v), 1)); along = across = np.full(len(v), .020)
# Spread evenly the creases would stack like a concertina. Real ones come in groups, with quiet cloth between.
rng = np.random.default_rng(5); q = rng.normal(size=(24, 3)); q *= 2 * np.pi / rng.uniform(.07, .16, 24)[:, None] / np.linalg.norm(q, axis=1, keepdims=True); patchy = np.clip(1 + .42 * np.cos(v @ q.T + rng.uniform(0, 2 * np.pi, 24)).sum(1) / 12 ** .5, .25, 1.7)
Fu = np.c_[along * patchy, across] * float(os.environ.get('FULL', 1.)); P, uv = v, G['uv'].astype('f8'); D = None; exe = f'{work}/wrinkle/solve'; os.makedirs(f'{work}/wrinkle', exist_ok=True)
if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wrinkle.cpp')): subprocess.run(['g++', '-O3', '-march=native', '-ffast-math', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wrinkle.cpp'), '-o', exe], check=True)
for lev, (k, it, bend, bed) in enumerate(((6, 1500, .17, .012), (4, 1500, .28, .005))):
    if D is None: P, Fu, axis, uv = m.split(P, Fu, axis, uv=uv)
    else: P, Fu, axis, D, uv = m.split(P, Fu, axis, D, uv=uv)
    E = m.edges(); n = len(P); W = smoother(E, n); cnt = np.unique(np.sort(np.concatenate([m.t[:, [0, 1]], m.t[:, [1, 2]], m.t[:, [2, 0]]]), 1), axis=0, return_counts=True); rim = np.zeros(n, bool); rim[cnt[0][cnt[1] == 1].ravel()] = True
    P = smooth(P, W, k, rim); Nr = normals(P, m.t); d = P[E[:, 0]] - P[E[:, 1]]; l = np.linalg.norm(d, axis=1); c = np.minimum((d * unit(axis[E].mean(1))).sum(1) / l, 1) ** 2; L = l * (1 + Fu[E, 0].mean(1) * c + Fu[E, 1].mean(1) * (1 - c))
    if D is None: q = rng.normal(size=n); q = W @ (W @ (W @ q)); D = Nr * (q / q.std() * .0004)[:, None]
    free = np.where(rim, .3, 1.0); a = [np.array([n, len(E)], 'i4'), P.astype('f4'), Nr.astype('f4'), D.astype('f4'), E.astype('i4'), L.astype('f4'), np.full(n, bed, 'f4'), np.full(n, bend, 'f4'), (.008 * free).astype('f4'), (.0035 * free).astype('f4')]
    io = f'{work}/wrinkle/{who}_{g}'; open(io + '.in', 'wb').write(b''.join(x.tobytes() for x in a)); subprocess.run([exe, io + '.in', io + '.out', str(it)], check=True); D = np.fromfile(io + '.out', 'f4').reshape(-1, 3).astype('f8'); h = (D * Nr).sum(1)
    print(f'{who} {g} level {lev}: {n} points, spacing {np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1).mean() * 1000:.1f} mm, height rms {h.std() * 1000:.2f} p1 {np.percentile(h, 1) * 1000:.1f} p99 {np.percentile(h, 99) * 1000:.1f} mm', flush=True)
os.remove(io + '.in'); os.remove(io + '.out')
# Slopes of the wrinkled surface seen from the smooth one, along the texture's axes.
r = m.r; p0, p1, p2 = (P[m.t[:, i]] for i in range(3)); u0, u1, u2 = (uv[r[:, i]] for i in range(3)); a, b = u1 - u0, u2 - u0; det = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]; det = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
T = ((p1 - p0) * b[:, 1:] - (p2 - p0) * a[:, 1:]) / det; B = ((p2 - p0) * a[:, :1] - (p1 - p0) * b[:, :1]) / det; w = np.abs(det); To, Bo = np.zeros((len(uv), 3)), np.zeros((len(uv), 3))
for i in range(3): np.add.at(To, r[:, i], T * w); np.add.at(Bo, r[:, i], B * w)
Nb = Nr[m.src]; Nw = normals(P + D, m.t)[m.src]; To = unit(To - Nb * (To * Nb).sum(1, keepdims=True)); Bo = unit(Bo - Nb * (Bo * Nb).sum(1, keepdims=True)); z = (Nw * Nb).sum(1); S = np.stack([(Nw * To).sum(1) / np.maximum(z, .4), (Nw * Bo).sum(1) / np.maximum(z, .4), h[m.src], z], 1)
tid, bc, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), r, N, N); I = sample(tid, bc, r, S).astype('f4'); mask = tid >= 0; ix = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True); I = I[ix[0], ix[1]]
# Where the relief stands steeper than 60 degrees the cloth has begun to fold over itself. Seen as a slope that is only specks: its surroundings take its place.
px = float(G['size']) / N; bad = ndi.binary_dilation(mask & (I[..., 3] < .5), iterations=round(.002 / px)); w = ndi.gaussian_filter((~bad).astype('f4'), .004 / px); fill = np.stack([ndi.gaussian_filter(I[..., i] * ~bad, .004 / px) / np.maximum(w, .02) for i in range(3)], -1); k = ndi.gaussian_filter(bad.astype('f4'), .0012 / px)[..., None]; I = I[..., :3] * (1 - k) + fill * k
print(f'{who} {g}: {100 * bad[mask].mean():.2f} % of the cloth folded over and filled in; slope p99 {np.percentile(np.hypot(I[..., 0], I[..., 1])[mask], 99):.2f}', flush=True)
np.savez_compressed(f'{work}/wrinkle/{who}_{g}.npz', s=I.astype('f2'))
if len(sys.argv) > 4:
    from PIL import Image; c = P.mean(0); ims = [clay([(q, m.t, (.62, .60, .58))], c + 3 * np.array([np.sin(d), .12, np.cos(d)]), c, fov=16, W=760, H=1000) for d in (.5, 2.8) for q in (P, P + D)]; Image.fromarray(np.concatenate(ims, 1)).save(sys.argv[4], quality=92)

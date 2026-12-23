"""Bake the fine wrinkles of a garment, worn in a working pose, into its texture space.

    python wrinkle.py <work> <who> <garment> <level> <study second>   → wrinkle/<who>_<garment>.npz

Wrinkles set in cloth where the body folds it again and again: inside the elbow, at the armpit, behind
the knee, over the boot. The pose comes from the finished simulation; wrinkle.cpp buckles a mesh with
2.5 mm between points over it. Saved: slopes along the texture's two axes and height, 2048 px.
"""
import sys, os, json, subprocess, numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix, diags
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from raster import raster, sample, clay
work, who, g, level, sec = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], float(sys.argv[5]); N = 2048
G = np.load(f'{work}/cloth/{who}_{g}.npz'); H = json.load(open(f'{work}/take/{level}.json')); Z = np.load(f'{work}/people/{who}.npz'); J = dict(zip([str(b) for b in Z['bones']], Z['heads']))
f = round((sec - H['t0']) * H['fps']); M = np.array(np.memmap(f'{work}/take/{level}_{who}.f32', 'f4', 'r').reshape(-1, H['bones'], 3, 4)[f], 'f8')
off = np.array(np.memmap(f'{work}/take/{level}_{who}_{g}.f32', 'f4', 'r').reshape(-1, len(G['v']), 3)[f], 'f8')
A = np.einsum('nb,bij->nij', G['w'].astype('f8'), M); posed = np.einsum('nij,nj->ni', A[:, :, :3], G['v'] + off) + A[:, :, 3]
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
if g == 'shirt':
    st = F['station']; arm = ss(F['armhole'], 0, .01) * (st > 0) if (st > 0).any() else 0 * x; el = abs(J['lowerarm01.L'][0]); full = .016 + arm * (.018 + .05 * bump(x - el, .075) + .03 * ss(st, st.max() - .13, st.max() - .03)) + .035 * bump(F['armhole'], .06) + .022 * (1 - arm) * bump(F['hem'] - .06, .07)
elif g == 'trousers':
    kn, hip = J['lowerleg01.L'][1], J['upperleg01.L'][1]; full = .014 + .042 * bump(y - kn, .085) + .036 * bump(y - (hip - .05), .075) * bump(F['center'], .13) + .055 * bump(F['hem'] - .02, .11)
else: full = np.full(len(v), .010)
Fu = full[:, None] * float(os.environ.get('FULL', 1.5)); P, R, uv = posed, v, G['uv'].astype('f8'); D = None; rng = np.random.default_rng(5); exe = f'{work}/wrinkle/solve'; os.makedirs(f'{work}/wrinkle', exist_ok=True)
if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wrinkle.cpp')): subprocess.run(['g++', '-O3', '-march=native', '-ffast-math', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wrinkle.cpp'), '-o', exe], check=True)
for lev, (k, it, bend, bed) in enumerate(((6, 1500, .17, .012), (4, 1500, .28, .005))):
    if D is None: P, R, Fu, uv = m.split(P, R, Fu, uv=uv)
    else: P, R, Fu, D, uv = m.split(P, R, Fu, D, uv=uv)
    E = m.edges(); n = len(P); W = smoother(E, n); cnt = np.unique(np.sort(np.concatenate([m.t[:, [0, 1]], m.t[:, [1, 2]], m.t[:, [2, 0]]]), 1), axis=0, return_counts=True); rim = np.zeros(n, bool); rim[cnt[0][cnt[1] == 1].ravel()] = True
    P, R = smooth(P, W, k, rim), smooth(R, W, k, rim); Nr = normals(P, m.t); L = np.linalg.norm(R[E[:, 0]] - R[E[:, 1]], axis=1) * (1 + Fu[E].mean(1)[:, 0])
    if D is None: q = rng.normal(size=n); q = W @ (W @ (W @ q)); D = Nr * (q / q.std() * .0004)[:, None]
    free = np.where(rim, .3, 1.0); a = [np.array([n, len(E)], 'i4'), P.astype('f4'), Nr.astype('f4'), D.astype('f4'), E.astype('i4'), L.astype('f4'), np.full(n, bed, 'f4'), np.full(n, bend, 'f4'), (.008 * free).astype('f4'), (.0035 * free).astype('f4')]
    io = f'{work}/wrinkle/{who}_{g}'; open(io + '.in', 'wb').write(b''.join(x.tobytes() for x in a)); subprocess.run([exe, io + '.in', io + '.out', str(it)], check=True); D = np.fromfile(io + '.out', 'f4').reshape(-1, 3).astype('f8'); h = (D * Nr).sum(1)
    print(f'{who} {g} level {lev}: {n} points, spacing {np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1).mean() * 1000:.1f} mm, height rms {h.std() * 1000:.2f} p1 {np.percentile(h, 1) * 1000:.1f} p99 {np.percentile(h, 99) * 1000:.1f} mm', flush=True)
os.remove(io + '.in'); os.remove(io + '.out')
# Slopes of the wrinkled surface seen from the smooth one, along the texture's axes.
r = m.r; p0, p1, p2 = (P[m.t[:, i]] for i in range(3)); u0, u1, u2 = (uv[r[:, i]] for i in range(3)); a, b = u1 - u0, u2 - u0; det = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]; det = np.where(np.abs(det) < 1e-14, 1e-14, det)[:, None]
T = ((p1 - p0) * b[:, 1:] - (p2 - p0) * a[:, 1:]) / det; B = ((p2 - p0) * a[:, :1] - (p1 - p0) * b[:, :1]) / det; w = np.abs(det); To, Bo = np.zeros((len(uv), 3)), np.zeros((len(uv), 3))
for i in range(3): np.add.at(To, r[:, i], T * w); np.add.at(Bo, r[:, i], B * w)
Nb = Nr[m.src]; Nw = normals(P + D, m.t)[m.src]; To = unit(To - Nb * (To * Nb).sum(1, keepdims=True)); Bo = unit(Bo - Nb * (Bo * Nb).sum(1, keepdims=True)); z = np.maximum((Nw * Nb).sum(1), .25); S = np.stack([(Nw * To).sum(1) / z, (Nw * Bo).sum(1) / z, h[m.src]], 1)
tid, bc, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), r, N, N); I = sample(tid, bc, r, S).astype('f4'); mask = tid >= 0; ix = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True); I = I[ix[0], ix[1]]
np.savez_compressed(f'{work}/wrinkle/{who}_{g}.npz', s=I.astype('f2'))
if len(sys.argv) > 6:
    from PIL import Image; c = P.mean(0); yaw = np.arctan2(M[0][0, 2], M[0][2, 2]); ims = [clay([(q, m.t, (.62, .60, .58))], c + 3 * np.array([np.sin(yaw + d), .12, np.cos(yaw + d)]), c, fov=16, W=760, H=1000) for d in (.8, 2.6) for q in (P, P + D)]; Image.fromarray(np.concatenate(ims, 1)).save(sys.argv[6], quality=92)

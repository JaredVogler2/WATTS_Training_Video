"""Everything a worker wears besides cloth: boots, gloves, belt, collar, cap, safety glasses, pouch.

    python wear.py red /opt/work/people /opt/work/cloth /opt/work/wear

All of it is built from this person's own body in the bind pose, so a glove is that hand plus a
millimetre of knit and the cap sits on that skull. Output is one npz of parts, each with six bone
weights and, for trims sewn to a garment, the cloth point they ride on.
"""
import sys, os, pickle, subprocess, numpy as np, igl
sys.path.insert(0, os.path.dirname(__file__))
from clothlib import *
from scipy.spatial import cKDTree

who, people, cloth, out = sys.argv[1:5]; os.makedirs(out, exist_ok=True)
B = Body(f'{people}/{who}.npz'); Z = B.z; H = {b: np.array(B.head(b), 'f8') for b in B.bones}; NB = len(B.bones)
G = {g: dict(np.load(f'{cloth}/{who}_{g}.npz')) for g in ('shirt', 'trousers', 'vest') if os.path.exists(f'{cloth}/{who}_{g}.npz')}
PARTS = []
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)

def top6(w):
    i = np.argsort(-w, 1)[:, :6]; q = np.take_along_axis(w, i, 1); q[q < 0.004] = 0; return i.astype('u1'), (q / q.sum(1, keepdims=True)).astype('f4')
def body_weights(v):
    S, I, C = B.closest(v); return B.at(I, C, B.w)
def rigid(v, *bones):
    w = np.zeros((len(v), NB))
    for b, k in bones: w[:, B.bi[b]] = k
    return w
def add(name, mat, v, t, w, uv=None, garment='', ci=None, n=None, col=None):
    i, q = top6(np.asarray(w, 'f8'))
    PARTS.append(dict(name=name, mat=mat, v=v.astype('f4'), n=(vnorm(v, t) if n is None else n).astype('f4'), t=np.asarray(t, 'i4'), uv=(np.zeros((len(v), 2)) if uv is None else uv).astype('f4'),
        wi=i, ww=q, garment=garment, ci=np.zeros(len(v), 'i4') if ci is None else np.asarray(ci, 'i4'), col=(np.ones((len(v), 4)) if col is None else col).astype('f4')))
    print(f'  {name:12s} {len(v):6d} verts {len(t):6d} tris  {mat}')
def vnorm(v, t):
    # Weld coincident points first so split seams still shade smoothly.
    _, inv = np.unique(np.round(v, 5), axis=0, return_inverse=True); inv = inv.ravel(); n = np.zeros((inv.max() + 1, 3)); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3): np.add.at(n, inv[t[:, k]], f)
    return unit(n)[inv]
def cloth_bind(g, v):
    """Nearest cloth point of a garment, and its bone weights."""
    i = cKDTree(G[g]['v']).query(v)[1]; return i, G[g]['w'][i].astype('f8')
def mirror(v, t, w):
    m = v * [-1, 1, 1]; w2 = w.copy()
    for i, b in enumerate(B.bones):
        if b.endswith('.L'): j = B.bi[b[:-2] + '.R']; w2[:, j] = w[:, i]; w2[:, i] = w[:, j]
    return m, t[:, ::-1], w2
def join(*ms):
    v, t, w, o = [], [], [], 0
    for a, b, c in ms: v.append(a); t.append(b + o); w.append(c); o += len(a)
    return np.concatenate(v), np.concatenate(t), np.concatenate(w)
def resample(P, n, closed=True):
    Q = np.concatenate([P, P[:1]]) if closed else P; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]
    x = np.linspace(0, s[-1], n, endpoint=not closed); return np.stack([np.interp(x, s, Q[:, k]) for k in range(3)], 1), s[-1]
def smooth_ring(P, n, closed=True):
    P = P.copy()
    for _ in range(n):
        q = P * 0.5 + 0.25 * (np.roll(P, 1, 0) + np.roll(P, -1, 0))
        if not closed: q[0], q[-1] = P[0], P[-1]
        P = q
    return P
def loft(R, closed_u=True, closed_v=False, flip=False):
    """R[k, i]: cross-section k, position i along the ring. Quads with uv = (i, k) fractions."""
    K, N = R.shape[:2]; v = R.reshape(-1, 3); uv = np.stack(np.meshgrid(np.arange(N) / N, np.arange(K) / max(K - 1, 1)), -1).reshape(-1, 2); t = []
    kk = np.arange(K if closed_v else K - 1); ii = np.arange(N if closed_u else N - 1); a, b = np.meshgrid(kk, ii, indexing='ij'); a, b = a.ravel(), b.ravel(); a2, b2 = (a + 1) % K, (b + 1) % N
    p, q, r, s = a * N + b, a * N + b2, a2 * N + b2, a2 * N + b; t = np.concatenate([np.stack([p, q, r], 1), np.stack([p, r, s], 1)])
    return v, (t[:, ::-1] if flip else t), uv
def outward(v, t, c):
    n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); m = v[t].mean(1) - c
    return t if (n * m).sum() > 0 else t[:, ::-1]
def tube(P, r, k=8, closed=False, caps=True):
    P = np.asarray(P, 'f8'); T = np.gradient(P, axis=0) if not closed else np.roll(P, -1, 0) - np.roll(P, 1, 0); T = unit(T); u = unit(np.cross(T[0], [0.3, 1, 0.2])); R = np.zeros((k, len(P), 3)); r = np.broadcast_to(r, (len(P),))
    for i in range(len(P)):
        u = unit(u - T[i] * (u @ T[i])); w = np.cross(T[i], u)
        for j in range(k): a = 2 * np.pi * j / k; R[j, i] = P[i] + r[i] * (np.cos(a) * u + np.sin(a) * w)
    v, t, uv = loft(R, closed_u=closed, closed_v=True); t = outward(v, t, P.mean(0)) if closed else t
    c = P[np.minimum(np.arange(len(v)) % len(P), len(P) - 1)]; n = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if ((n * (v[t].mean(1) - c[t].mean(1))).sum() > 0) else t[:, ::-1]
    if caps and not closed:
        for e in (0, len(P) - 1):
            i = len(v); v = np.concatenate([v, P[e:e + 1]]); ring = np.arange(k) * len(P) + e; f = np.stack([np.full(k, i), ring, np.roll(ring, -1)], 1); q = np.cross(v[f[0, 1]] - v[i], v[f[0, 2]] - v[i]) @ (T[e] * (1 if e else -1)); t = np.concatenate([t, f if q > 0 else f[:, ::-1]])
    return v, t
def rbox(c, X, Y, Zz, hx, hy, hz, r):
    """Rounded box from a cube sphere."""
    n = 5; g = np.linspace(-1, 1, 2 * n); v, t = [], []
    for ax in range(3):
        for s in (-1, 1):
            a, b = np.meshgrid(g, g, indexing='ij'); p = np.zeros((a.size, 3)); p[:, ax] = s; p[:, (ax + 1) % 3] = a.ravel(); p[:, (ax + 2) % 3] = b.ravel(); o = sum(map(len, v)); m = len(g)
            i, j = np.meshgrid(np.arange(m - 1), np.arange(m - 1), indexing='ij'); i, j = i.ravel(), j.ravel(); q = np.stack([i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1], 1)
            f = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); v.append(p); t.append((f if s > 0 else f[:, ::-1]) + o)
    p = np.concatenate(v); half = np.array([hx, hy, hz]); inner = np.maximum(half - r, 1e-5)
    # First and last few rows round the edge; the rest is flat.
    e = np.sign(p) * np.clip((np.abs(p) - 0.2) / 0.8, 0, 1) ** 3; core = np.sign(p) * inner; pos = np.clip(p * half * 1.02, -inner, inner); d = unit(np.where(np.abs(p) * half > inner * 0.999, p * half - pos, 0) + p * 1e-6)
    q = pos + d * r; return np.asarray(c) + q @ np.stack([X, Y, Zz]), np.concatenate(t)

# ---------------------------------------------------------------- skin that shows
def skin():
    v, n, t, uv, w, m = (Z['skin_' + k] for k in ('v', 'n', 't', 'uv', 'w', 'm')); w = w.astype('f8')
    grp = lambda *p: w[:, [i for i, b in enumerate(B.bones) if b.startswith(p)]].sum(1)
    hd = grp('head', 'neck', 'jaw', 'eye', 'orbic'); keep = v[:, 1] > H['neck01'][1] - 0.075; keep &= (np.abs(v[:, 0]) < 0.12)
    keep |= hd > 0.3
    if who == 'qa': keep |= (grp('wrist', 'finger') > 0.02) | ((grp('lowerarm02') > 0.5) & (np.abs(v[:, 0]) > abs(H['wrist.L'][0]) - 0.06))
    if who == 'orange': keep |= grp('lowerarm') > 0.02; keep |= (grp('upperarm') > 0.5) & (np.abs(v[:, 0]) > H['upperarm02.L'][0] - 0.02)
    if who == 'orange':   # nothing of the hand inside the glove, up to 15 mm short of its cuff
        for s in 'LR': E, W = H['lowerarm01.' + s], H['wrist.' + s]; keep &= ~((np.sign(v[:, 0]) == np.sign(W[0])) & ((v - W) @ unit(W - E) > -0.037) & (np.abs(v[:, 0]) > 0.3))
    f = keep[t].all(1); t, uv, m = t[f], uv[f], m[f]
    key = np.concatenate([t.reshape(-1, 1).astype('f8'), np.round(uv.reshape(-1, 2), 5)], 1); u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); src = t.reshape(-1)[first]
    lips = np.zeros(len(v)); 
    for k, name in enumerate(Z['skin_mats']):
        if 'lips' in str(name): np.maximum.at(lips, Z['skin_t'][Z['skin_m'] == k].ravel(), 1)
        if 'fingernails' in str(name): nails = np.zeros(len(v)); np.maximum.at(nails, Z['skin_t'][Z['skin_m'] == k].ravel(), 1)
    col = np.ones((len(src), 4)); col[:, 0] = lips[src]; col[:, 1] = nails[src]; col[:, 2] = np.clip(hd[src], 0, 1)
    add('skin', 'skin', v[src], inv.reshape(-1, 3), w[src], uv.reshape(-1, 2)[first], n=n[src], col=col)
def loose(part, mat, cut=None):
    v, n, t, uv, w = (Z[f'{part}_' + k] for k in ('v', 'n', 't', 'uv', 'w'))
    if cut is not None: f = cut(v)[t].all(1); t, uv = t[f], uv[f]
    key = np.concatenate([t.reshape(-1, 1).astype('f8'), np.round(uv.reshape(-1, 2), 5)], 1); u, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); src = t.reshape(-1)[first]
    add(part, mat, v[src], inv.reshape(-1, 3), w[src], uv.reshape(-1, 2)[first], n=n[src])

# ---------------------------------------------------------------- garments with real edges
def garment(name, mat):
    g = G[name]; v, src, uv = g['v'][g['src']].astype('f8'), g['src'], g['uv'].astype('f8'); gt, t = clean_edges(g['v'].astype('f8'), g['t'], g['rt'], src, uv * float(g['size'])); n = vnorm(g['v'].astype('f8'), gt)[src]; w = g['w'][src].astype('f8')
    if name == 'shirt' and str(g['kind']) != 'tee':
        k = g['F_hem'][src] > 0.024; t = t[k[t].any(1)]     # tucked: the rest is inside the waistband
    if name == 'trousers' and str(G['shirt']['kind']) == 'tee':      # hidden under the untucked tee: drop the waist, tuck the rest in a little
        s_ = G['shirt']; yh = float(s_['v'][s_['F_hem'] < 0.006][:, 1].mean()); t = t[(v[t][:, :, 1] < yh + 0.085).any(1)]; pull = 0.009 * np.clip((v[:, 1] - (yh - 0.09)) / 0.07, 0, 1); v = v - n * pull[:, None]
    ci = src.copy(); size = float(g['size'])
    # Turn every free edge under: 2 mm of thickness and a hem allowance on the inside.
    s2r = {}
    for r, s in enumerate(src): s2r.setdefault(int(s), r)
    gn = vnorm(g['v'].astype('f8'), gt)
    for L in loops(gt):
        if len(L) < 12: continue
        if name == 'shirt' and str(g['kind']) != 'tee' and g['F_hem'][L].mean() < 0.01: continue
        p = g['v'][L].astype('f8'); tan = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)); into = np.cross(gn[L], tan); into *= inward_sign(g['v'], g['t'], L, into); into, gl = even(into), even(gn[L])
        c = np.array([s2r[int(x)] for x in L]); o = len(v); r1 = p - gl * 0.0022 + into * 0.0006; r2 = r1 + into * 0.0065 - gl * 0.0042
        v = np.concatenate([v, p, r1, r2]); n = np.concatenate([n, unit(gn[L] - into), -unit(gn[L] * 0.3 + into), -gn[L]]); uv = np.concatenate([uv, uv[c], uv[c], uv[c]]); w = np.concatenate([w, w[c], w[c], w[c]]); ci = np.concatenate([ci, L, L, L])
        N = len(L); a = np.arange(N); b = (a + 1) % N
        for k in (0, 1): i, j = o + k * N, o + (k + 1) * N; t = np.concatenate([t, np.stack([i + b, i + a, j + a], 1), np.stack([i + b, j + a, j + b], 1)]).astype('i4')
    add(name, mat, v, t, w, uv, garment=name, ci=ci, n=n)

def clean_edges(v, t, rt, src, uv, near=0.0045, flat=0.0032):
    """Tidy a garment's cut edges for the hem: merge crowded points into the edge, then drop the flat triangles left on it.
    Works on the drawn triangles only (rt over the panels' own points src); the simulated points stay as they are."""
    m = len(v); t, rt = t.copy(), rt.copy()
    where = {tuple(np.sort(a)): k for k, a in enumerate(t)}; rt = rt[np.argsort([where[tuple(np.sort(a))] for a in src[rt]])]; t = src[rt]
    def free(t): e = np.stack([t, np.roll(t, -1, 1)], -1).astype('i8'); k = np.sort(e, -1); k = k[..., 0] * m + k[..., 1]; u, c = np.unique(k, return_counts=True); return e, c[np.searchsorted(u, k)] == 1
    for _ in range(400):
        e, f = free(t); rim = np.zeros(m, bool); rim[e[f].ravel()] = True; L = np.linalg.norm(v[e[..., 0]] - v[e[..., 1]], axis=-1); ok = (L < near) & rim[e].any(-1) & (f | ~rim[e].all(-1))
        if not ok.any(): break
        a, b = e[np.unravel_index(np.where(ok, L, 9).argmin(), L.shape)]; a, b = (a, b) if rim[b] else (b, a)      # a moves into b, which is on the edge
        for r in np.nonzero(src == a)[0]:
            c = np.nonzero(src == b)[0]; rt[rt == r] = c[np.linalg.norm(uv[c] - uv[r], axis=1).argmin()]
        t = src[rt]; k = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 2] != t[:, 0]); t, rt = t[k], rt[k]
    for _ in range(8):
        e, f = free(t); L = np.linalg.norm(v[e[..., 0]] - v[e[..., 1]], axis=-1); p = v[t]; h = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / L.max(1)
        bad = (h < flat) & f[np.arange(len(t)), L.argmax(1)]
        if not bad.any(): break
        t, rt = t[~bad], rt[~bad]
    return t, rt

def even(a, n=14):
    for _ in range(n): a = 0.5 * a + 0.25 * (np.roll(a, 1, 0) + np.roll(a, -1, 0))
    return unit(a)

def inward_sign(v, t, L, into):
    e = {(int(L[i]), int(L[(i + 1) % len(L)])): i for i in range(len(L))}; s = 0
    for a, b, c in t:
        for i, j, k in ((a, b, c), (b, c, a), (c, a, b)):
            q = e.get((int(i), int(j)), e.get((int(j), int(i)))); s += 0 if q is None else (v[k] - v[i]) @ into[q]
    return 1 if s > 0 else -1

def level_ring(g, field, c, n):
    """Closed curve where a cloth field equals c, ordered and evenly spaced."""
    v, t, f = G[g]['v'].astype('f8'), G[g]['t'], G[g][field] - c; seg = []
    for tri in t:
        p = []
        for i in range(3):
            a, b = tri[i], tri[(i + 1) % 3]
            if (f[a] > 0) != (f[b] > 0): p.append(v[a] + (v[b] - v[a]) * f[a] / (f[a] - f[b]))
        if len(p) == 2: seg.append(p)
    P = np.array(seg).mean(1); c0 = P.mean(0); o = np.argsort(np.arctan2(P[:, 0] - c0[0], P[:, 2] - c0[2])); P = P[o]
    P, L = resample(P, n); return smooth_ring(P, 10), L

def belt():
    P, L = level_ring('trousers', 'F_waist', 0.013, 200); c = P.mean(0); T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)); up = np.tile([0, 1.0, 0], (len(P), 1)); O = unit(np.cross(up, T)); O *= np.sign((O * (P - c)).sum(1))[:, None]
    P = P + O * 0.0035; hw, th = 0.019, 0.0042; prof = [(0, -hw), (th * 0.8, -hw), (th, -hw + 0.0012), (th, 0), (th, hw - 0.0012), (th * 0.8, hw), (0, hw)]
    R = np.stack([P + O * a + up * b for a, b in prof]); v, t, uv = loft(R); t = outward(v, t, c); uv = uv * [L / 0.1, 0.38]; ci, w = cloth_bind('trousers', v); add('belt', 'leather', v, t, w, uv)
    k = np.argmax(P[:, 2] * 1.0 - np.abs(P[:, 0]) * 2); o = O[k]; x = T[k]; q = P[k] + o * (th + 0.003); y = np.array([0, 1.0, 0])
    a = np.linspace(0, 2 * np.pi, 40, endpoint=False); sq = lambda z, e: np.sign(z) * np.abs(z) ** e; ring = q + x * (0.026 * sq(np.cos(a), 0.45))[:, None] + y * (0.0235 * sq(np.sin(a), 0.45))[:, None]
    v1, t1 = tube(ring, 0.0026, 8, closed=True); v2, t2 = tube(np.linspace(q - x * 0.025 + o * 0.001, q + x * 0.027 + o * 0.0035, 6), 0.0019, 8)
    v = np.concatenate([v1, v2]); t = np.concatenate([t1, t2 + len(v1)]); add('buckle', 'steel', v, t, cloth_bind('trousers', np.repeat(q[None], len(v), 0))[1])
    vs, ts, us = [], [], []; off = 0
    for ang in (-0.62, 0.62, -1.75, 1.75, -2.75, 2.75):
        i = np.argmin(np.abs(np.angle(np.exp(1j * (np.arctan2(P[:, 0] - c[0], P[:, 2] - c[2]) - ang))))); o, x = O[i], T[i]; y = np.array([0, 1.0, 0]); prof = [(-0.0035, 0.029), (0.005, 0.0275), (0.0066, 0.022), (0.0066, -0.022), (0.005, -0.0275), (-0.003, -0.030)]
        rows = np.stack([[P[i] + o * a + y * b + x * s for s in (-0.0065, -0.005, 0.005, 0.0065)] for a, b in prof]); v, t, uv = loft(rows, closed_u=False); t = outward(v, t, c); vs.append(v); ts.append(t + off); us.append(uv * [0.013, 0.06] * 12); off += len(v)
    v = np.concatenate(vs); t = np.concatenate(ts); add('loops', 'trim_trousers', v, t, cloth_bind('trousers', v)[1], np.concatenate(us))

def collar(kind):
    g = G['shirt']; v0 = g['v'].astype('f8'); L = min((l for l in loops(g['t']) if len(l) > 20), key=lambda l: np.linalg.norm(v0[l].mean(0) - H['neck01'])); P, per = resample(v0[L], 168); P = smooth_ring(P, 6); c = P.mean(0)
    k = np.argmax(P[:, 2] - 0.8 * np.abs(P[:, 0])); P = np.roll(P, -k, 0); 
    if P[len(P) // 4, 0] < 0: P = np.roll(P[::-1], 1, 0)
    N = len(P); u = np.arange(N) / N; front = np.minimum(u, 1 - u) * per; T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)); O = unit((P - c) * [1, 0, 1]); up = np.array([0, 1.0, 0]); tree = cKDTree(v0); gn = vnorm(v0, g['t'])
    def clear(q, body, shirt):
        for _ in range(6):
            S, I, C = B.closest(q); d = unit(q - C) * np.sign(S)[:, None]; q = q + d * np.maximum(0, body - S)[:, None]
            if shirt: j = tree.query(q)[1]; h = ((q - v0[j]) * gn[j]).sum(1); near = np.linalg.norm(q - v0[j], axis=1) < 0.03; q = q + gn[j] * (np.maximum(0, shirt - h) * near)[:, None]
        return q
    if kind == 'tee':
        prof = [(-0.0015, -0.007), (0.0040, -0.003), (0.0047, 0.003), (0.0035, 0.0085), (0.0005, 0.013), (-0.002, 0.0135), (-0.0025, 0.009), (-0.001, 0.0)]
        R = []
        for a, b in prof: R.append(P + O * a - O * 0.42 * b + up * b)
        R = np.stack(R); v, t, uv = loft(R); v = clear(v, np.repeat([0.0012 + 0.62 * (a + 0.0025) for a, _ in prof], N), 0); t = outward(v[:len(v)], t, c)   # the inside of the band stays inside the outside
        uv = uv * [per / 0.05, 0.4]; ci, w = cloth_bind('shirt', v); w = 0.5 * w + 0.5 * body_weights(v); w = diffuse(t, w, 6); add('neckband', 'trim_rib', v, t, w, uv, garment='shirt', ci=ci); return
    st, lf = (0.033, 0.037) if kind == 'work' else (0.028, 0.034); pt = 0.022 if kind == 'work' else 0.012; lean = 0.013   # the stand leans in to the neck
    # Open the front a finger's width; the leaf ends in points.
    gap = 0.004; open_ = smoothstep(front, 0, 0.03); ends = 1 - smoothstep(front, 0.0, 0.075)
    rise = st * (0.62 + 0.38 * smoothstep(front, 0, 0.09)); rows = []
    for s in np.linspace(0, 1, 6): rows.append(P + O * (0.0015 - lean * s) + up * (rise * s)[:, None])
    topr = rows[-1]; drop = lf + pt * ends
    for s in np.linspace(0, 1, 9)[1:]:
        roll = np.sin(np.clip(s * 4, 0, 1) * np.pi / 2); rows.append(topr + O * (0.0062 * roll + 0.021 * s) + up * (0.0022 * np.sin(np.clip(s * 4, 0, 1) * np.pi) - drop * (s ** 1.05))[:, None] + T * (np.sign(u - 0.5) * -1 * pt * 0.55 * ends * s)[:, None] * -1)
    R = np.stack(rows); K = len(rows); flat = clear(R[:6].reshape(-1, 3), 0.004, 0).reshape(6, N, 3); leaf = clear(R[6:].reshape(-1, 3), 0.009, 0.0065).reshape(-1, N, 3); push = leaf - R[6:]
    for _ in range(14): push = push * 0.5 + 0.25 * (np.roll(push, 1, 1) + np.roll(push, -1, 1)); push[1:-1] = push[1:-1] * 0.6 + 0.2 * (push[:-2] + push[2:])
    leaf = R[6:] + push + O[None] * (0.0022 * np.linspace(0, 1, len(push)) ** 0.5)[:, None, None]; R = np.concatenate([flat, leaf])
    idx = np.flatnonzero(front >= gap); j = np.argmin(np.where(front >= gap, u, 9)); order = np.roll(np.arange(N), -j)[: len(idx)]; R = R[:, order]
    for _ in range(3): R[1:-1] = 0.5 * R[1:-1] + 0.25 * (R[:-2] + R[2:]); 
    n = np.zeros_like(R); du = np.gradient(R, axis=1); dv = np.gradient(R, axis=0); n = unit(np.cross(du, dv)); 
    if (n[8] * O[order]).sum() < 0: n = -n
    # The leaf's outer face looks out; double the sheet for thickness.
    A = R + n * 0.0009; C2 = R - n * 0.0009; shell = np.concatenate([A, C2[::-1]]); v, t, uv = loft(shell, closed_u=False, closed_v=True); nn = np.concatenate([n, -n[::-1]]).reshape(-1, 3)
    f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if (f * nn[t[:, 0]]).sum() > 0 else t[:, ::-1]
    M = R.shape[1]; caps = []
    for e in (0, M - 1):
        for r in range(K - 1): a, b, d, q = r * M + e, (r + 1) * M + e, (2 * K - 2 - r) * M + e, (2 * K - 1 - r) * M + e; caps += [(a, b, d), (a, d, q), (b, a, d), (d, a, q)]
    t = np.concatenate([t, np.array(caps)]); s = np.concatenate([np.arange(K), np.arange(K)[::-1]]); uv = np.stack([np.tile(np.arange(M) / M * per, 2 * K), np.repeat(s / (K - 1) * (st + lf), M)], 1) * 8.0
    ci, w = cloth_bind('shirt', v); wb = body_weights(v); w = 0.45 * w + 0.55 * wb; w = diffuse(t, w, 10)
    # Collar edge coordinate for stitching: distance from the leaf edge.
    col = np.ones((len(v), 4)); x = np.arange(M) / M * per; side = np.minimum(x, x[-1] - x) + .0008; col[:, 0] = np.minimum(np.repeat(np.where(s > 5, (K - 1 - s) / (K - 6) * (lf + pt * .3), 1), M), np.tile(side, 2 * K)) / .012; col[:, 1] = 0; add('collar', 'trim_collar', v, t, w, uv, garment='shirt', ci=ci, n=nn, col=col)

def buttons():
    g = G['shirt']; v0 = g['v'].astype('f8'); n0 = vnorm(v0, g['t']); vs, ts, off, cis = [], [], 0, []
    ys = np.arange(H['clavicle.L'][1] - 0.01, float(g['v'][:, 1].min()) + 0.05, -0.088 if str(g['kind']) == 'work' else -0.05)
    if str(g['kind']) == 'polo': ys = ys[:3]
    f = v0[:, 2] > H['spine03'][2]
    for y in ys:
        cand = np.flatnonzero(f); i = cand[np.argmin(np.hypot(v0[cand, 0] - 0.0, v0[cand, 1] - y))]; near = cand[np.argsort(np.hypot(v0[cand, 0], v0[cand, 1] - y))[:7]]; ww_ = 1 / (1e-3 + np.hypot(v0[near, 0], v0[near, 1] - y)); ww_ /= ww_.sum(); o = unit((n0[near] * ww_[:, None]).sum(0)); m0 = (v0[near] * ww_[:, None]).sum(0); p = np.array([0, y, m0[2] - ((0 - m0[0]) * o[0] + (y - m0[1]) * o[1]) / o[2]]); x = unit(np.cross([0, 1.0, 0], o)); yy = np.cross(o, x); a = np.linspace(0, 2 * np.pi, 20, endpoint=False)
        prof = [(0.0, 0.0056), (0.0014, 0.0059), (0.0022, 0.0054), (0.0021, 0.0042), (0.0014, 0.0034), (0.0014, 0.0001)]; R = np.stack([[p + o * h + r * (np.cos(q) * x + np.sin(q) * yy) for q in a] for h, r in prof]); v, t, _ = loft(R); t = outward(v, t, p - o * 0.02); vs.append(v); ts.append(t + off); off += len(v); cis.append(np.full(len(v), i))
    v = np.concatenate(vs); ci = np.concatenate(cis); add('buttons', 'button', v, np.concatenate(ts), g['w'][ci].astype('f8'), garment='shirt', ci=ci)

# ---------------------------------------------------------------- boots
def boots():
    F = Body.__new__(Body); F.__dict__.update(B.__dict__); F.h = 0.003; a = H['foot.L']; toe = H['toe1-1.L']; tip = B.v[(B.v[:, 0] > 0) & (B.v[:, 1] < 0.05)][:, 2].max()
    lo = np.array([a[0] - 0.13, -0.02, a[2] - 0.11]); hi = np.array([a[0] + 0.10, 0.2, tip + 0.04]); S, I, C, P = F.grid(lo, hi); ax = unit((toe - a) * [1, 0, 1]); q = P - a; along_ = q @ ax; side = q @ np.array([ax[2], 0, -ax[0]])
    e = 0.0075 + 0.003 * smoothstep(along_, 0.05, 0.14) + 0.003 * smoothstep(P[:, 1], 0.09, 0.16); f = S.ravel() - e
    tc = a + ax * (tip - a[2] - 0.035) ; r = P - np.array([tc[0] - 0.001, 0.026, tc[2]]); L = r @ ax; X = r @ np.array([ax[2], 0, -ax[0]])
    # The last: a boot rises evenly from the toe box to the lacing, whatever the bare toes do inside it.
    La = tip - a[2]; lx = np.array([La - .040, La - .062, La - .085, La - .110, .040, .012]); lr = np.array([.0345, .0385, .0405, .0415, .0425, .0445]); ly = np.array([.0215, .0265, .0325, .0405, .0590, .0840]); u_ = np.linspace(0, 5, 41); k_ = np.arange(6)
    for x0, r0, y0_ in zip(np.interp(u_, k_, lx), np.interp(u_, k_, lr), np.interp(u_, k_, ly)): f = np.minimum(f, np.sqrt((along_ - x0) ** 2 + (side * .93) ** 2 + (P[:, 1] - y0_) ** 2) - r0)
    el = (np.sqrt((L / 0.050) ** 2 + (X / 0.045) ** 2 + (r[:, 1] / 0.034) ** 2) - 1) * 0.034; f = np.minimum(f, el); f = f.reshape(S.shape); ys = P[:, 1].reshape(S.shape); k0 = int(round((0.028 - F.lo[1]) / F.h))
    f = np.where(ys < 0.028, np.minimum(f, f[:, k0:k0 + 1] + 7 * (0.028 - ys) ** 2), f)      # no bare arch: the sides go straight down and turn in at the welt
    f = close_field(f, 0.03, F.h); f = ndi.gaussian_filter(f, 2.0)
    # Padded collar, toe cap and heel counter as raised leather layers.
    al, sd = along_.reshape(S.shape), side.reshape(S.shape); yy = P[:, 1].reshape(S.shape); cap = smoothstep(al, tip - a[2] - 0.075, tip - a[2] - 0.070); heel = smoothstep(-(al + 0.35 * (yy - 0.03)), 0.022, 0.027) * (1 - smoothstep(yy, 0.066, 0.071)); pad = smoothstep(yy, 0.118, 0.124) * (1 - smoothstep(yy, 0.15, 0.158)) * 0.002
    facing = smoothstep(-np.abs(np.abs(sd) - 0.034), -0.018, -0.014) * smoothstep(yy, 0.052, 0.058) * smoothstep(al, -0.012, 0.0); f = f - 0.0012 * np.maximum(np.maximum(cap, heel), facing) - pad
    v, t = isosurface(f, F.lo, F.h); t = t[:, ::-1] if (vnorm(v, t) * (v - np.array([a[0], v[:, 1:2].mean(), a[2]]))).sum() < 0 else t; v, t = clip(v, t, np.minimum(v[:, 1] - 0.002, 0.168 - v[:, 1])); v, t = largest(v, t); v = igl.per_vertex_normals(v, t) * 0 + v
    t = outward(v, t, v.mean(0))
    # Leather and sole move as one piece: they bend in one band across the ball of the foot, and only the shaft goes with the shin.
    def follow(p):
        shin = smoothstep(p[:, 1], 0.06, 0.165); fore = smoothstep((p - toe) @ ax, -0.06, 0.012) * (1 - shin); return rigid(p, ('lowerleg02.L', shin), ('toe1-1.L', fore), ('foot.L', 1 - shin - fore))
    w = follow(v)
    dark = np.ones((len(v), 4)); q = v - a; dl = q @ ax; dark[:, 0] = 1 - 0.35 * smoothstep(-v[:, 1], -0.022, -0.004); ups = [(v, t, w)]; cols = [dark]
    # Sole: the outline of the upper at the welt, pushed out, with a stepped heel.
    b = np.abs(v[:, 1] - 0.012) < 0.004; Q = v[b]; cc = np.array([Q[:, 0].mean(), 0, Q[:, 2].mean()]); an = np.arctan2(Q[:, 0] - cc[0], Q[:, 2] - cc[2]); th = np.linspace(-np.pi, np.pi, 161)[:-1]
    from scipy.spatial import ConvexHull
    hull = Q[ConvexHull(Q[:, [0, 2]]).vertices]; hullR, _ = resample(hull * [1, 0, 1], 160); hullR = smooth_ring(hullR, 5); nearest = Q[cKDTree(Q[:, [0, 2]]).query(hullR[:, [0, 2]])[1]] * [1, 0, 1]; ring = smooth_ring(0.7 * nearest + 0.3 * hullR, 8); m = ring.mean(0); T = unit(np.roll(ring, -1, 0) - np.roll(ring, 1, 0)); O = np.stack([T[:, 2], 0 * T[:, 0], -T[:, 0]], 1); O *= np.sign((O * (ring - m)).sum())
    zz = (ring - a) @ ax; tipz = tip - a[2]; arch = smoothstep(zz, -0.012, -0.004) * (1 - smoothstep(zz, 0.055, 0.075)); spring = 0.010 * smoothstep(zz, tipz - 0.06, tipz + 0.03) ** 1.5
    prof = [(-0.004, 0.0075), (0.0052, 0.0072), (0.0062, 0.0050), (0.0055, -0.001), (0.0040, -0.004), (0.0052, -0.007), (0.0050, -0.021), (0.0030, -0.0245), (-0.012, -0.025), (-0.03, -0.025)]
    R = np.stack([ring + O * o * (1 - (0.5 * arch[:, None] if y < -0.003 else 0)) + np.array([0, 1.0, 0]) * ((np.maximum(y, -0.0145) * arch + y * (1 - arch)) + spring * (y < 0) * min(1, -y / 0.02))[:, None] for o, y in prof]); vs, tss, uv = loft(R); tss = outward(vs, tss, vs.mean(0))
    # close the tread and top with fans
    for r in (len(prof) - 1, 0): i = len(vs); vs = np.concatenate([vs, R[r].mean(0)[None]]); k = np.arange(160) + r * 160; fan = np.stack([np.full(160, i), k, np.roll(k, -1)], 1); nn = np.cross(vs[fan[0, 1]] - vs[i], vs[fan[0, 2]] - vs[i])[1]; tss = np.concatenate([tss, fan if (nn < 0) == (r > 0) else fan[:, ::-1]])
    ws = follow(vs)
    # Laces over the tongue.
    KT = cKDTree(v); nv = vnorm(v, t); mid = v[np.abs((v - a) @ np.array([ax[2], 0, -ax[0]])) < 0.003]; mz = (mid - a) @ ax; arc = mid[(mz > 0.0) & (mid[:, 1] > 0.055)]; arc = arc[np.argsort(arc[:, 1])]; lv, lt, lo_ = [], [], 0; hv, ht, ho = [], [], 0; X = np.array([ax[2], 0, -ax[0]])
    st = [arc[np.argmin(np.abs(arc[:, 1] - y))] for y in np.linspace(0.066, 0.150, 6)]
    def on(p, h): i = KT.query(p)[1]; return v[i] + nv[i] * h
    for k, p in enumerate(st):
        for s in (-1, 1):
            e = on(p + X * 0.019 * s, 0.0008); i = KT.query(e)[1]; o = nv[i]; xx = unit(np.cross(o, [0.1, 1, 0.3])); y2 = np.cross(o, xx); aa = np.linspace(0, 2 * np.pi, 14, endpoint=False); vv, tt = tube(np.stack([e + 0.0034 * (np.cos(q) * xx + np.sin(q) * y2) for q in aa]), 0.0011, 6, closed=True); hv.append(vv); ht.append(tt + ho); ho += len(vv)
            if k < 5: e2 = st[k + 1] + X * 0.019 * -s; pts = np.stack([on(p + X * 0.019 * s + (e2 - p - X * 0.019 * s) * u, 0.0022 + 0.0016 * np.sin(np.pi * u) + (0.0012 if s > 0 else 0) * np.sin(np.pi * u)) for u in np.linspace(0, 1, 9)]); pts = smooth_ring(pts, 2, False); vv, tt = tube(pts, 0.0019, 7); lv.append(vv); lt.append(tt + lo_); lo_ += len(vv)
    for nme, mat, V, T_, W, col in (('boots', 'boot', v, t, w, dark), ('soles', 'rubber', vs, tss, ws, None), ('laces', 'lace', np.concatenate(lv), np.concatenate(lt), None, None), ('eyelets', 'steel', np.concatenate(hv), np.concatenate(ht), None, None)):
        if W is None: W = w[KT.query(V)[1]]
        V2, T2, W2 = mirror(V, T_, W); VV, TT, WW = join((V, T_, W), (V2, T2, W2)); add(nme, mat, VV, TT, WW, col=None if col is None else np.concatenate([col, col]))

# ---------------------------------------------------------------- gloves
def gloves():
    v, n, t, w = Z['skin_v'].astype('f8'), Z['skin_n'].astype('f8'), Z['skin_t'], Z['skin_w'].astype('f8'); hand = w[:, [i for i, b in enumerate(B.bones) if b.startswith(('wrist', 'finger'))]].sum(1)
    st = np.zeros(len(v)); 
    for s in 'LR': E, W = H['lowerarm01.' + s], H['wrist.' + s]; m = np.sign(v[:, 0]) == np.sign(W[0]); st[m] = ((v[m] - W) @ unit(W - E))
    keep = (hand > 0.5) | ((st > -0.052) & (np.abs(v[:, 0]) > 0.3)); f = keep[t].all(1); u, inv = np.unique(t[f], return_inverse=True); tt = inv.reshape(-1, 3).astype('i4'); vv, nn, ww, ss = v[u], n[u], w[u], st[u]
    p = vv.copy()
    for _ in range(7): q = diffuse(tt, p, 1, 0.6); p = q + (p - diffuse(tt, p, 1, 0.6)) * 0.25
    tip = np.min([np.linalg.norm(p - B.tails[B.bi[f'finger{k}-3.{s}']], axis=1) for k in range(1, 6) for s in 'LR'], 0); k_ = smoothstep(-tip, -0.034, -0.02)[:, None]; q = p.copy()
    for _ in range(26): q = diffuse(tt, q, 1, 0.6)
    p = p * (1 - k_) + (q + nn * 0.0012) * k_
    vol = ((vv - p) * nn).sum(1); p = p + nn * (np.maximum(vol, 0) * (0.8 - 0.25 * k_[:, 0]) + 0.0014)[:, None]; nn = vnorm(p, tt)
    c = np.zeros(len(p)); uv = np.zeros((len(p), 2))
    for s in 'LR':
        m = np.sign(p[:, 0]) == np.sign(H['wrist.' + s][0]); W = H['wrist.' + s]; idx, lit = H[f'finger2-1.{s}'], H[f'finger5-1.{s}']; d = unit((idx + lit) / 2 - W); th = H[f'finger1-2.{s}'] - W; pn = np.cross(d, idx - lit); pn = unit(pn) * (1 if np.cross(d, idx - lit) @ th > 0 or s == 'L' else -1)
        if s == 'L': PL = pn
        else: pn = PL * [-1, 1, 1]
        tipd = np.min([np.linalg.norm(p - B.tails[B.bi[f'finger{k}-3.{s}']], axis=1) for k in range(1, 6)], 0); fing = w[u][:, [i for i, b in enumerate(B.bones) if b.startswith('finger') and b.endswith(s)]].sum(1)
        a = unit(np.cross(pn, d)); uv[m] = np.stack([(p[m] - W) @ a, (p[m] - W) @ d], 1)      # stitches run along the fingers
        c[m] = ((nn @ pn) + 0.55 * smoothstep(-tipd, -0.030, -0.012) + 0.12 * fing - .5 * smoothstep(-ss, -.012, .002))[m]
    c = diffuse(tt, c, 14, .6)          # the dip line runs smoothly
    # Four times the triangles, then the knit is buckled over the closed hand, where a worn glove gets its folds.
    e = np.sort(np.stack([tt[:, [0, 1]], tt[:, [1, 2]], tt[:, [2, 0]]], 1).reshape(-1, 2), 1); E, q = np.unique(e, axis=0, return_inverse=True); q = q.reshape(-1, 3) + len(p); a, b, g = tt.T; x, y, z = q.T; T = np.concatenate([np.stack(k, 1) for k in ((a, x, z), (x, b, y), (z, y, g), (x, y, z))]).astype('i4')
    up = lambda k: np.concatenate([k, k[E].mean(1)]); P, ww, ss, c, uv = up(p), up(ww), up(ss), up(c), up(uv); R0 = P.copy()
    for i in range(6): P = P + (.5 if i % 2 == 0 else -.52) * (diffuse(T, P, 1, 1.) - P)
    P[np.unique(loops(T)[0])] = R0[np.unique(loops(T)[0])]
    M = np.load(f'{people}/../wear/grip.npz')[who].astype('f8'); A = np.einsum('nb,bij->nij', ww / ww.sum(1, keepdims=True), M); X = np.einsum('nij,nj->ni', A[:, :, :3], P) + A[:, :, 3]; N = vnorm(X, T); n = len(P)
    E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); k = [i for i, b in enumerate(B.bones) if b.startswith('finger')]; joint = np.min([np.linalg.norm(P - H[b], axis=1) for b in B.bones if b.startswith('finger') and not b.endswith(('-1.L', '-1.R')) or b.startswith('finger1-1')], 0)
    cuff = smoothstep(-ss, -.004, .010); full = .062 + .05 * np.exp(-(joint / .012) ** 2) + .05 * np.exp(-((ss - .004) / .012) ** 2); full = full * (1 - .35 * np.clip((c - .1) / .3, 0, 1)) * (1 - cuff * .8)
    rng = np.random.default_rng(7); D = rng.normal(size=n); D = diffuse(T, D, 4, .8); D = N * (D / D.std() * .00025)[:, None]; L = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1) * (1 + full[E].mean(1)); f = lambda k: np.full(n, k, 'f4'); io = f'{out}/{who}_glove'; exe = f'{out}/../wrinkle/solve'
    open(io + '.in', 'wb').write(b''.join(k.tobytes() for k in (np.array([n, len(E)], 'i4'), X.astype('f4'), N.astype('f4'), D.astype('f4'), E.astype('i4'), L.astype('f4'), f(.007), f(.36), f(.0026), f(.0009)))); subprocess.run([exe, io + '.in', io + '.out', '1500'], check=True); D = np.fromfile(io + '.out', 'f4').reshape(-1, 3).astype('f8'); os.remove(io + '.in'); os.remove(io + '.out')
    h = (D * N).sum(1); print(f'  glove folds {np.percentile(h, 1) * 1000:.1f} to {np.percentile(h, 99) * 1000:.1f} mm'); D = np.linalg.solve(A[:, :, :3], D[:, :, None])[:, :, 0]; nb = vnorm(P, T)
    # Ribbed cuff, with a bound edge.
    ang = np.zeros(n)
    for s in 'LR': m = np.sign(P[:, 0]) == np.sign(H['wrist.' + s][0]); ax = unit(H['wrist.' + s] - H['lowerarm01.' + s]); r = P[m] - H['wrist.' + s]; r = r - ax * (r @ ax)[:, None]; e1 = unit(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1); ang[m] = np.arctan2(r @ e2, r @ e1)
    lo = np.array([ss[P[:, 0] > 0].min(), ss[P[:, 0] < 0].min()])[(P[:, 0] < 0).astype(int)]; edge = ss - lo; band = 1 - smoothstep(edge, .0045, .0065); coat = np.clip(.5 + (c - .11) * 3.2, 0, 1)
    P = P + D + nb * (np.cos(ang * 44) * .00042 * cuff * (1 - band) + .0007 * band + coat * .0004)[:, None]
    S, _, C = B.closest(P); out_ = unit(P - C) * np.where(S < 0, -1, 1)[:, None]; P = P + out_ * (np.maximum(0, .0022 - S) * smoothstep(-ss, .014, .030))[:, None]     # the cuff stands clear of the wrist
    cav = np.clip((diffuse(T, h, 14, .7) - h) / .0009, 0, 1); col = np.ones((n, 4)); col[:, 0] = coat; col[:, 1] = 1 - band; col[:, 2] = 1 - .30 * cav - .16 * (1 - np.cos(ang * 44)) * .5 * cuff * (1 - band)
    add('gloves', 'glove', P, T, ww, uv, n=vnorm(P, T), col=col)

# ---------------------------------------------------------------- cap and glasses
def cap():
    e = (H['eye.L'] + H['eye.R']) / 2; F = Body.__new__(Body); F.__dict__.update(B.__dict__); F.h = 0.004; lo = np.array([-0.13, e[1] - 0.03, -0.12]); hi = np.array([0.13, e[1] + 0.20, 0.21]); S, I, C, P = F.grid(lo, hi); y = P[:, 1] - e[1]
    off = 0.0085 + 0.013 * smoothstep(y, 0.05, 0.13) + 0.004 * smoothstep(P[:, 2], 0.02, 0.12) * smoothstep(y, 0.03, 0.07); f = (S.ravel() - off).reshape(S.shape); f = close_field(f, 0.05, F.h); f = ndi.gaussian_filter(f, 4.0); v, t = isosurface(f, F.lo, F.h); zf, zb = e[2] + 0.02, -0.085
    s = np.clip((v[:, 2] - zb) / (zf - zb), 0, 1.1); edge = e[1] + 0.004 + 0.040 * s; ear = np.exp(-((v[:, 2] - 0.02) / 0.03) ** 2) * 0.006; v, t = clip(v, t, v[:, 1] - edge - ear); v, t = largest(v, t); v, t = remesh(v, t, 0.0055); L = loops(t)[0]
    for _ in range(12): v[L] = v[L] * 0.5 + 0.25 * (np.roll(v[L], 1, 0) + np.roll(v[L], -1, 0))
    t = outward(v, t, v.mean(0) - [0, 0.05, 0]); n = vnorm(v, t); c = v.mean(0); az = np.arctan2(v[:, 0], v[:, 2] - c[2])
    # The front is stiffened; the sides and the back have been in a locker.
    rng = np.random.default_rng(4); dent = diffuse(t, rng.normal(size=len(v)), 120, .6); dent = dent / dent.std(); soft = smoothstep(np.abs(az), .75, 1.35) * smoothstep(v[:, 1] - e[1], .035, .06); v = v + n * (np.clip(dent, -2, 1.2) * .0021 * soft)[:, None]; n = vnorm(v, t)
    # The panels meet in three planes through the crown. The mesh is cut along each seam and its rows of stitches, so that they run straight.
    a = np.arange(3) * np.pi / 3; m = np.stack([np.cos(a), 0 * a, -np.sin(a)], 1); q = np.c_[v, n]
    for k in range(3):
        for d in (0, -.0012, .0012, -.0024, .0024, -.0036, .0036, -.0060, .0060):
            f = (q[:, :3] - c) @ m[k] - d; (x, tx), (y, ty) = clip(q, t, f), clip(q, t, -f); q = np.concatenate([x, y]); u, i, j = np.unique((q[:, :3] * 2e6).round(), axis=0, return_index=True, return_inverse=True); q, t = q[i], j.reshape(-1)[np.concatenate([tx, ty + len(x)])]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    v, n = q[:, :3], unit(q[:, 3:]); L = loops(t)[0]; f = (v - c) @ m.T; k = np.argmin(np.abs(f), 1); f = f[np.arange(len(v)), k]; seam = np.abs(f); g = np.exp(-(seam / .0022) ** 2); q = m[k] * np.sign(f)[:, None]; q -= n * (q * n).sum(1, keepdims=True); v = v - n * (.0011 * g)[:, None]; n = unit(n - q * (.0022 * seam / .0022 ** 2 * g)[:, None])
    p = v[L]; tan = unit(np.roll(p, -1, 0) - np.roll(p, 1, 0)); into = np.cross(n[L], tan); into *= inward_sign(v, t, L, into); into, nl = even(into), even(n[L]); r1 = p - nl * 0.0028; r2 = r1 + into * 0.012 - nl * 0.0035; o = len(v); N = len(L); a = np.arange(N); b = (a + 1) % N; V = np.concatenate([v, p, r1, r2]); nn = np.concatenate([n, unit(n[L] - into), -n[L], -n[L]]); T = [t]
    for q in ((o, o + N), (o + N, o + 2 * N)): T += [np.stack([q[0] + b, q[0] + a, q[1] + a], 1), np.stack([q[0] + b, q[1] + a, q[1] + b], 1)]
    T = np.concatenate(T); col = np.ones((len(V), 4)); col[:len(v), 0] = np.clip(seam / 0.012, 0, 1); dl = cKDTree(p).query(V)[0]; col[:, 1] = np.clip(dl / 0.04, 0, 1); col[o:, 1] = 0; hw = [('head', 1.0)]
    add('cap', 'cap', V, T, rigid(V, *hw), n=nn, col=col); cn = nn
    # Bill: grows from the front of the edge, curved over the brow.
    fr = p[np.argsort(p[:, 0])]; fr = fr[fr[:, 2] > c[2] + 0.02]; fr = fr[np.abs(fr[:, 0]) < 0.074]; A, _ = resample(fr, 41, False); A = smooth_ring(A, 6, False); x = np.linspace(-1, 1, 41); rows = []
    zmid = A[20, 2]
    for u in np.linspace(0, 1, 15): fwd = np.sqrt(np.clip(1 - (np.abs(x) * 0.985) ** 2.6, 0, 1)); g = A + np.array([0, 0, 1.0]) * ((0.066 * fwd + 0.004) * u + 0.0)[:, None] + np.array([1.0, 0, 0]) * (x * 0.004 * u)[:, None]; g[:, 1] += (-0.0135 * u ** 1.2 - 0.015 * (x ** 2) * u ** 0.7) * np.clip(fwd * 1.25, 0, 1) + 0.002; g -= np.array([0, 0, 0.003]); rows.append(g)
    R = np.stack(rows); n = unit(np.cross(np.gradient(R, axis=1), np.gradient(R, axis=0))); n *= np.sign(n[..., 1].mean()); h = .0017 * np.sqrt(1 - np.abs(x) ** 14)[:, None]; o_ = unit(R[-1] - R[-2]); o_ = unit(o_ - n[-1] * (o_ * n[-1]).sum(1, keepdims=True)); b_ = np.radians(np.linspace(0, 180, 9))[1:-1]     # the cloth rolls round the stiff edge
    sh = np.concatenate([R + n * h, [R[-1] + (n[-1] * np.cos(q) + o_ * np.sin(q)) * h for q in b_], (R - n * h)[::-1]]); nn = np.concatenate([n, [n[-1] * np.cos(q) + o_ * np.sin(q) for q in b_], -n[::-1]]).reshape(-1, 3); v, t, uv = loft(sh, closed_u=False, closed_v=True); k = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if (k * nn[t[:, 0]]).sum() > 0 else t[:, ::-1]
    s = np.r_[np.linspace(0, 1, 15), np.ones(len(b_)), np.linspace(1, 0, 15)]; col = np.ones((len(v), 4)); col[:, 0] = np.repeat(s, 41); col[:, 1] = 2; add('bill', 'cap', v, t, rigid(v, *hw), np.stack([np.tile(x, len(s)), np.repeat(s, 41)], 1), n=nn, col=col)
    ey_ = []     # an eyelet in the middle of every panel
    for k in range(6):
        q = (k + .5) * np.pi / 3; m = np.abs(np.angle(np.exp(1j * (np.arctan2(V[:o, 0], V[:o, 2] - c[2]) - q)))); top_ = V[:o, 1].max(); i = np.argmin(m * .08 + np.abs(V[:o, 1] - (top_ - .030))); nq = cn[i]; x_ = unit(np.cross(nq, [0, 1., 0])); y_ = np.cross(nq, x_); a = np.linspace(0, 2 * np.pi, 20, endpoint=False)
        ey_.append(tube(V[i] + nq * .0006 + (x_ * np.cos(a)[:, None] + y_ * np.sin(a)[:, None]) * .0030, .0010, 8, closed=True)); R = np.stack([[V[i] + nq * h + (x_ * np.cos(b_) + y_ * np.sin(b_)) * r_ for b_ in a] for h, r_ in ((.0004, .0026), (.0005, .0001))]); vh, th, _ = loft(R); hole = (vh, outward(vh, th, V[i] - nq * .02)); add(f'eyelet{k}', 'rubber', hole[0], hole[1], rigid(hole[0], *hw))
    vs = np.concatenate([q[0] for q in ey_]); ts = np.concatenate([q[1] + i * len(ey_[0][0]) for i, q in enumerate(ey_)]); add('capeyelets', 'cap', vs, ts, rigid(vs, *hw))
    tp = V[:len(p) and o][np.argmax(V[:o, 1])]; a = np.linspace(0, 2 * np.pi, 20, endpoint=False); R = np.stack([[tp + [r * np.cos(q), h, r * np.sin(q)] for q in a] for h, r in ((-0.002, 0.0075), (0.0015, 0.0072), (0.003, 0.005), (0.0036, 0.0002))]); v, t, _ = loft(R); t = outward(v, t, tp - [0, 0.01, 0]); add('capbutton', 'cap', v, t, rigid(v, *hw))

def glasses():
    """Clear wrap-round lens under a brow bar. The bar runs on into the arms; a soft bridge lies on the nose, the arms on the roots of the ears."""
    e = (H['eye.L'] + H['eye.R']) / 2; near = head_skin(Z); head = ('head', 1.0); r, rx, W_ = .066, .0745, np.radians(79); q = np.linspace(-1, 1, 209); th = W_ * (.42 * q + .58 * q ** 3); K = 33; c = np.array([0, e[1] - .002, Z['eyes_v'][:, 2].max() + .012 - r])
    top = .0195 - .004 * (th / W_) ** 2; ax = rx * np.abs(np.sin(th)); low = -.0245 + .015 * np.abs(th / W_) ** 2.4; arch = -.0015 - .0230 * (ax / .0143) ** 2.5; bot = np.where(ax < .03, np.log(np.exp(low * 900) + np.exp(np.maximum(arch, -.06) * 900)) / 900, low)     # the arch over the nose runs round into the lower edge
    def lens(d, row=None):
        s = np.linspace(0, 1, K)[:, None] if row is None else row; y = bot + (top - bot) * s; rr = d - y ** 2 / .24; return np.stack(np.broadcast_arrays((rx + rr) * np.sin(th), c[1] + y, c[2] + (r + rr) * np.cos(th) - (.0195 - y) * .14), -1)
    while True:     # as close as brow, lashes and cheeks allow
        S = near(lens(-.0011).reshape(-1, 3))[0].reshape(K, -1); L_ = cKDTree(Z['lashes_v']).query(lens(-.0011).reshape(-1, 3))[0].min()
        if S[:, ax > .017].min() > .0028 and S.min() > .0022 and L_ > .0020: break
        c[2] += .0005
    print('   lens to skin, mm', (S[:, ax > .017].min() * 1e3).round(1), 'to lashes', (L_ * 1e3).round(1), 'front at', (lens(.0011)[..., 2].max() - e[2]).round(4))
    A, C = lens(.0011), lens(-.0011); N = len(th); g = lambda R: loft(R, closed_u=False)[:2]; v0, t0 = g(A); t0 = outward(v0, t0, c); n0 = vnorm(v0, t0); v1, t1 = g(C); t1 = outward(v1, t1, c)[:, ::-1]; n1 = vnorm(v1, t1)
    ring = lambda R: np.concatenate([R[0], R[1:-1, -1], R[-1, ::-1], R[-2:0:-1, 0]]); a, b = ring(A), ring(C); out_ = unit(np.cross(np.roll(a, -1, 0) - np.roll(a, 1, 0), a - b)); m = (a + b) / 2; out_ *= np.sign(((m - m.mean(0)) * out_).sum(1).mean()); R = np.stack([a, m + out_ * .0004, b]); v2, t2, _ = loft(R); k = np.cross(v2[t2[:, 1]] - v2[t2[:, 0]], v2[t2[:, 2]] - v2[t2[:, 0]]); t2 = t2 if (k * np.tile(out_, (3, 1))[t2[:, 0]]).sum() > 0 else t2[:, ::-1]
    v = np.concatenate([v0, v1, v2]); t = np.concatenate([t0, t1 + len(v0), t2 + len(v0) + len(v1)]); col = np.ones((len(v), 4)); col[len(v0) + len(v1):, 0] = 0     # the cut edge, which glows
    q = [z for f in (A, C) for z in (f[:, 0], f[:, -1], f[0, (ax > .0150) & (th < 0)], f[0, (ax > .0150) & (th > 0)])]; m = len(v0) + len(v1); col[:m, 1] = np.clip(cKDTree(np.concatenate([z[:-1] + np.diff(z, axis=0) * u for z in q for u in (0, .25, .5, .75)])).query(v[:m])[0] / .012, 0, 1)     # how far the rest is from it, but for the bar and the nose
    add('lens', 'glass', v, t, rigid(v, head), n=np.concatenate([n0, n1, np.tile(out_, (3, 1))]), col=col)
    # Soft bridge: grips the arch of the lens and folds back until it lies on both sides of the nose.
    i = np.flatnonzero((ax < .0150)); P, _ = resample(lens(0., 0.)[i], 61, False); u = np.linspace(-1, 1, 61); side = smoothstep(np.abs(u), .20, .46); end = np.sqrt(np.clip(1 - np.abs(u) ** 14, 0, 1)); s_ = np.sign(P[:, 0]); into = unit(np.cross(np.gradient(P, axis=0), [0, 0, 1])); into *= np.sign((into * (P.mean(0) - P)).sum(1).mean())
    aim = P + np.stack([-P[:, 0] * .20, -.0010 * side, np.full(61, -.0058)], 1); S, F, n = near(aim); h = .0009; lie = F + n * (h - .0002 + .0016 * (1 - side))[:, None]; S, F2, n2 = near(lie + np.stack([s_ * .0018 * side, 0 * u, -.0010 - .0036 * side * (1 - .5 * np.abs(u) ** 6)], 1)); rest = F2 + n2 * (h - .0002 + .0016 * (1 - side))[:, None]
    for q in (lie, rest):
        for _ in range(6): q[1:-1] = .25 * q[:-2] + .5 * q[1:-1] + .25 * q[2:]
    Q = np.stack([P - into * .0011, P + into * .0004, P * .5 + lie * .5 + n * .0005, lie, rest]); m = Q.mean(0); D = np.gradient(Q, axis=0); f = unit(np.cross(np.gradient(Q, axis=1), D)); f *= np.sign((f[3] * n).sum()); hh = h * np.array([1.0, 1.05, .9, 1.0, .75])[:, None] * end; back = unit(Q[4] - Q[3]); R = np.concatenate([Q + f * hh[..., None], (rest + back * h * end[:, None])[None], (Q - f * hh[..., None])[::-1]]); v, t, _ = loft(R, closed_u=False, closed_v=True); k = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); fn = np.concatenate([f, back[None], -f[::-1]]).reshape(-1, 3); t = t if (k * fn[t[:, 0]]).sum() > 0 else t[:, ::-1]; col = np.ones((len(v), 4)); col[:, 0] = .4; add('bridge', 'glass', v, t, rigid(v, head), col=col); g_ = near(v)[0].reshape(R.shape[:2])[5:8].min(0) * 1e3; print('   bridge to nose, mm', g_[np.abs(u) > .5].min().round(2), 'to', g_[(np.abs(u) > .5) & (np.abs(u) < .95)].max().round(2))
    # Bar and arms are one sweep. Each arm is a taut string from the corner of the lens over the root of the ear into the crease behind it.
    ms = []; ears = [i for i, k in enumerate(Z['skin_mats']) if 'ears' in str(k)][0]; ev = Z['skin_v'][Z['skin_t'][Z['skin_m'] == ears].ravel()]; ey = ev[:, 1].max(); T0 = lens(0., 1.); j = N // 2
    for s in (-1, 1):
        bar, _ = resample(T0[j::s], 40, False); bar[:, 1] -= .0006; a = bar[-1]; r_ = .0015; y1 = e[1] - .026; X = np.linspace(.064, .084, 41); zz = np.arange(-.012, .06, .0005); S = near(np.stack(np.meshgrid(s * X, [y1], zz, indexing='ij'), -1).reshape(-1, 3))[0].reshape(41, -1); free = np.cumprod(S > r_, 1).sum(1); z1 = zz[np.maximum(free - 1, 0)]; k = np.argmax(z1 - .5 * X - (free < 4)); tip = np.array([s * X[k], y1, z1[k]])
        P, _ = resample(np.array([a, [s * .078, ey + .006, .055], [s * .079, ey + .001, .034], tip]), 72, False)
        for _ in range(500):
            P[1:-1] = P[1:-1] * .5 + .25 * (P[:-2] + P[2:]); S, F, n = near(P); P[1:-1] += (n * np.maximum(r_ - S, 0)[:, None])[1:-1]
        S = near(P)[0]; k = np.argmax(P[:, 1] < ey + .004); print('   arm to skin, mm', 'over the ear', ((S[k - 8:k + 4].min() - r_) * 1e3).round(2), 'behind it', ((S[k + 4:].min() - r_) * 1e3).round(2), 'to', ((S[k + 4:].max() - r_) * 1e3).round(2))
        P = np.concatenate([bar[:-1], P]); P, L = resample(P, 150, False); P[1:-1] = smooth_ring(P, 4, False)[1:-1]; l = np.linspace(0, L, 150); lb = np.linalg.norm(np.diff(bar, axis=0), axis=1).sum(); x = l - lb; y = (l - L)
        ha = .0017 + .0017 * smoothstep(x, -.016, .002) - .0013 * smoothstep(x, .006, .040) + .0004 * smoothstep(y, -.020, -.008); hb = .0017 - .0005 * smoothstep(x, .004, .025); hinge = 1 - .16 * np.exp(-((x - .0045) / .0007) ** 2); round_ = np.sqrt(np.clip(1 - np.clip((y + .0022) / .0022, 0, 1) ** 2, 0, 1)); P[:, 1] -= .8 * (ha - .0017) * smoothstep(-x, -.02, .016)
        T_ = unit(np.gradient(P, axis=0)); w = unit(np.stack([P[:, 0], 0 * x, P[:, 2] - c[2]], 1)) * (1 - smoothstep(x, -.010, .010))[:, None] + np.array([s, 0, 0]) * smoothstep(x, -.010, .010)[:, None]; w = unit(w - T_ * (w * T_).sum(1, keepdims=True)); up = np.cross(T_, w); up *= np.sign(up[0, 1]); o = np.linspace(0, 2 * np.pi, 18, endpoint=False); sq = lambda z: np.sign(z) * np.abs(z) ** .62
        R = P[:, None] + up[:, None] * (sq(np.sin(o)) * (ha * hinge * round_)[:, None])[..., None] + w[:, None] * (sq(np.cos(o)) * (hb * hinge * round_)[:, None])[..., None]; v, t, _ = loft(R); k = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); t = t if (k * (v[t].mean(1) - np.repeat(P, 18, 0)[t[:, 0]])).sum() > 0 else t[:, ::-1]; ms.append((v, t, rigid(v, head)))
    V, T, w = join(*ms); add('frame', 'plastic', V, T, w)

def pouch():
    P, _ = level_ring('trousers', 'F_waist', 0.05, 200); c = P.mean(0); az = np.arctan2(P[:, 0] - c[0], P[:, 2] - c[2]); i = np.argmin(np.abs(az - 2.5)); o = unit((P[i] - c) * [1, 0, 1]); y = np.array([0, 1.0, 0]); x = np.cross(y, o); q = P[i] + o * 0.024 - y * 0.055; ms = []
    v, t = rbox(q, x, y, o, 0.052, 0.075, 0.024, 0.012); 
    taper = 1 - 0.12 * smoothstep(-(v[:, 1] - q[1]), -0.02, 0.075); v = q + ((v - q) @ x)[:, None] * x * taper[:, None] + ((v - q) @ y)[:, None] * y + ((v - q) @ o)[:, None] * o * taper[:, None]; ms.append((v, t)); v, t = rbox(q + o * 0.014 + y * 0.048, x, y, o, 0.054, 0.034, 0.0135, 0.006); ms.append((v, t))
    ms.append(rbox(q - o * 0.026 + y * 0.052, x, y, o, 0.040, 0.027, 0.013, 0.004))     # the loop the belt runs through
    V = np.concatenate([m[0] for m in ms]); T = np.concatenate([m[1] + sum(len(k[0]) for k in ms[:j]) for j, m in enumerate(ms)]); w = rigid(V, ('root', 0.72), ('upperleg01.L', 0.28)); add('pouch', 'leather', V, T, w); a = np.linspace(0, 2 * np.pi, 16, endpoint=False); p = q + o * 0.0275 + y * 0.028; R = np.stack([[p + o * h + r * (np.cos(k) * x + np.sin(k) * y) for k in a] for h, r in ((0, 0.0065), (0.002, 0.006), (0.0028, 0.004), (0.003, 0.0001))]); v, t, _ = loft(R); add('snap', 'steel', v, outward(v, t, p - o * 0.02), rigid(v, ('root', 0.72), ('upperleg01.L', 0.28)))

print(who); skin(); loose('eyes', 'eye'); loose('brows', 'brow'); loose('lashes', 'lash')
kind = str(G['shirt']['kind'])
garment('trousers', 'trousers'); garment('shirt', 'shirt'); collar(kind)
if kind != 'tee': belt(); buttons()
boots(); glasses()
if who != 'qa': gloves()
if who == 'qa': garment('vest', 'vest')
if who == 'red': cap(); pouch()
e = (H['eye.L'] + H['eye.R']) / 2
if 'hair_v' in Z.files: loose('hair', 'hair', (lambda v: v[:, 1] < e[1] + 0.012 + 0.040 * np.clip((v[:, 2] + 0.085) / (e[2] + 0.105), 0, 1.1)) if who == 'red' else None)
if who == 'red':
    h = PARTS[-1]; v = h['v'].astype('f8'); lim = e[1] - 0.004 + 0.040 * np.clip((v[:, 2] + 0.085) / (e[2] + 0.105), 0, 1.1); S, I, C = B.closest(v); d = unit(v - C) * np.sign(S)[:, None]; tuck = smoothstep(v[:, 1] - lim, -0.02, 0.004); h['v'] = (C + d * (S * (1 - tuck) + np.minimum(S, 0.004) * tuck)[:, None]).astype('f4')
pickle.dump(PARTS, open(f'{out}/{who}.pkl', 'wb')); print('total', sum(len(p['v']) for p in PARTS), 'verts', sum(len(p['t']) for p in PARTS), 'tris')

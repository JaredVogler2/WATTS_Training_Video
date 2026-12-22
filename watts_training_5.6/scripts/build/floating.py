"""Find parts of the set that touch nothing: every solid must reach the floor or the building through contact.

    blender -b --python floating.py -- <set dir> [gap metres]
"""
import sys, numpy as np
from mathutils.bvhtree import BVHTree
a = sys.argv[sys.argv.index('--') + 1:]; Z = np.load(f'{a[0]}/set.npz'); gap = float(a[1]) if len(a) > 1 else .004
V, T, own, n0 = [], [], [], 0
for i, (z, m) in enumerate(Z['names']): v, t = Z[f'{i}_v'], Z[f'{i}_t']; V.append(v); T.append(t + n0); own.append(np.full(len(t), i)); n0 += len(v)
V, T, own = np.concatenate(V).astype('f8'), np.concatenate(T), np.concatenate(own); _, w = np.unique(np.round(V, 4), axis=0, return_inverse=True); w = w.ravel(); par = np.arange(w.max() + 1)
def flat(par):
    while True:
        q = par[par]
        if (q == par).all(): return par
        par = q
def join(par, A, B):
    for _ in range(200):
        par = flat(par); x, y = par[A], par[B]; k = x != y
        if not k.any(): return par
        lo, hi = np.minimum(x[k], y[k]), np.maximum(x[k], y[k]); np.minimum.at(par, hi, lo)
    return par
W = w[T]; par = join(par, np.r_[W[:, 0], W[:, 1]], np.r_[W[:, 1], W[:, 2]]); comp = par[W[:, 0]]; _, c = np.unique(comp, return_inverse=True); c = c.ravel(); nc = c.max() + 1; print('triangles', len(T), 'solids', nc, flush=True)
tr = BVHTree.FromPolygons(V.tolist(), T.tolist(), all_triangles=True); P = np.arange(nc); pr = np.array(tr.overlap(tr)); P = join(P, c[pr[:, 0]], c[pr[:, 1]])
size = np.bincount(c); order = np.argsort(c, kind='stable'); st = np.r_[0, np.cumsum(size)]; rng = np.random.default_rng(1); A, B = [], []
for k in range(nc):
    f = order[st[k]:st[k + 1]]
    if len(f) > 4000: continue
    q = V[T[f]]; ar = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1); m = 60; g = rng.choice(len(f), m, p=ar / ar.sum()) if ar.sum() > 0 else rng.integers(0, len(f), m); b = rng.random((m, 2)); b = np.where(b.sum(1, keepdims=True) > 1, 1 - b, b); s = q[g, 0] + b[:, :1] * (q[g, 1] - q[g, 0]) + b[:, 1:] * (q[g, 2] - q[g, 0]); vs = np.unique(q.reshape(-1, 3), axis=0); s = np.concatenate([s, vs[rng.permutation(len(vs))[:60]]])
    for p in s:
        for _, _, j, _ in tr.find_nearest_range(p.tolist(), gap):
            if c[j] != k: A.append(k); B.append(c[j])
P = flat(join(P, np.array(A), np.array(B))); cen = V[T].mean(1); root = np.bincount(P[c]).argmax(); L = np.unique(P[P != root]); print('main body has', int((P == root).sum()), 'solids; floating groups:', len(L)); R = []
for l in L:
    f = np.isin(c, np.where(P == l)[0]); q = V[T[f]].reshape(-1, 3); q = q[rng.permutation(len(q))[:400]]; q = np.concatenate([q, V[T[f]].mean(1)[:200], V[T[f]].min((0, 1))[None], V[T[f]].max((0, 1))[None]]); mine = set(np.where(P == l)[0].tolist()); g = .6; way = ''
    for p in q:
        for loc, _, j, d in tr.find_nearest_range(p.tolist(), g):
            if d < g and c[j] not in mine: g = d; e = np.array(loc) - p; way = 'xyz'[np.abs(e).argmax()] + ('+' if e[np.abs(e).argmax()] > 0 else '-') + ' to ' + '/'.join(Z['names'][own[j]])
    lo, hi = V[T[f]].min((0, 1)), V[T[f]].max((0, 1)); R.append((*map(float, ((lo + hi) / 2).round(2)), *map(float, (hi - lo).round(3)), int(f.sum()), f'{g * 1e3:.0f} mm {way} | ' + ' '.join(dict.fromkeys('/'.join(Z['names'][o]) for o in own[f]))))
G = {}
for r in R: G.setdefault((r[-1].split('| ')[1], tuple(np.round(r[3:6], 2))), []).append(r)
for (n, z), q in sorted(G.items()): print(f'  {len(q):4d} x {n[:70]} size {q[0][3:6]}', (lambda b: f'at {b[:3]} gap ' + b[-1].split(' |')[0])(min(q, key=lambda r: abs(r[0] + 16) + abs(r[2] - 6))))

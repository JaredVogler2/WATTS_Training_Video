"""Compress the cloth takes: one PCA basis per garment, shared by every level.

    python cloth_basis.py <who> <garment> cloth take out [K]
Writes <who>_<garment>.basis.npz: mean, comps (K×V×3), scales, and per level the 24 Hz weights.
"""
import sys, json, glob, os, numpy as np
who, g, cloth, take, out = sys.argv[1:6]; K = int(sys.argv[6]) if len(sys.argv) > 6 else 48
C = np.load(f'{cloth}/{who}_{g}.npz'); n = len(C['v']); f = sorted(glob.glob(f'{take}/level-?_{who}_{g}.f32')); A = [np.memmap(p, 'f4', 'r').reshape(-1, n, 3) for p in f]; tot = sum(len(a) for a in A); st = max(1, tot // 3600)
X = np.concatenate([np.array(a[::st]) for a in A]).reshape(-1, n * 3); mean = X.mean(0); X -= mean
G = X @ X.T; w, U = np.linalg.eigh(G.astype('f8')); o = np.argsort(-w)[:K]; B = (U[:, o].T.astype('f4') @ X); B /= np.linalg.norm(B, axis=1, keepdims=True); W = {}; err = []; worst = 0
for p, a in zip(f, A):
    lv = os.path.basename(p)[:7]; q = [(np.array(a[i:i + 500]).reshape(-1, n * 3) - mean) @ B.T for i in range(0, len(a), 500)]; W[lv] = np.concatenate(q).astype('f4')
    i = np.arange(0, len(a), 97); d = np.linalg.norm((W[lv][i] @ B + mean).reshape(-1, n, 3) - a[i], axis=2); err.append(np.sqrt((d ** 2).mean())); worst = max(worst, np.percentile(d, 99.9))
print(who, g, 'verts', n, 'frames', tot, 'kept', round(1 - (w.sum() - w[o].sum()) / w.sum(), 4), 'rms mm', np.round(np.array(err) * 1e3, 2), 'p99.9 mm', round(worst * 1e3, 1), flush=True)
np.savez(f'{out}/{who}_{g}.basis.npz', mean=mean.reshape(n, 3), comps=B.reshape(-1, n, 3), **{'W_' + k: v for k, v in W.items()})

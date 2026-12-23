"""The part of the airframe a study works on: splice strap or access panel opening, in world space."""
import numpy as np
YC, RF = 3.9, 2.9; CY = dict(strap6=2.86, strap4=2.86, panel8=2.98); CX = -14.6
def extras(D, wp):
    Z = np.load(f'{D}/props.npz'); zone = 'opening' if wp == 'panel8' else wp; a = np.arcsin((CY[wp] - YC) / RF); R = np.array([[1, 0, 0], [0, np.cos(a), np.sin(a)], [0, -np.sin(a), np.cos(a)]]); o = np.array([CX, YC, 0]); out = []
    for i, (z, m) in enumerate(Z['names']):
        if z == zone:
            v = Z[f'{i}_v'].astype('f8') + [0, 0, RF]
            if zone == 'opening':      # structure behind the skin follows its curve instead of poking through it
                r = np.hypot(v[:, 1], v[:, 2]); out_ = (np.abs(v[:, 0]) > .52) | (np.abs(np.arctan2(v[:, 1], v[:, 2]) * RF) > .37); lim = np.where(out_, RF - .02, 9e9); k = np.minimum(1, lim / r); v[:, 1:] *= k[:, None]
            out.append((z, m, (v @ R.T + o).astype('f4'), (Z[f'{i}_n'] @ R.T).astype('f4'), Z[f'{i}_t'], Z[f'{i}_uv'], Z[f'{i}_c']))
    return out
def cut(v, n, t, uv, c, w=.455, h=.316, depth=4):
    """Open the skin behind an access panel."""
    f0 = np.arcsin((CY['panel8'] - YC) / RF); par = lambda p: np.stack([p[..., 0] - CX, (np.arctan2(p[..., 1] - YC, p[..., 2]) - f0) * RF], -1); A = [np.asarray(q, 'f8') for q in (v, n, uv, c[:, None])]; T = A and [a[t] for a in A]
    def near(P): q = par(P); lo, hi = q.min(1), q.max(1); return (lo[:, 0] < w) & (hi[:, 0] > -w) & (lo[:, 1] < h) & (hi[:, 1] > -h) & (P[:, :, 2].min(1) > 0)
    k = near(T[0]); keep = [a[~k] for a in T]; cur = [a[k] for a in T]
    for _ in range(depth):
        m = [np.stack([(a[:, 0] + a[:, 1]) / 2, (a[:, 1] + a[:, 2]) / 2, (a[:, 2] + a[:, 0]) / 2], 1) for a in cur]; cur = [np.concatenate([np.stack([a[:, 0], b[:, 0], b[:, 2]], 1), np.stack([b[:, 0], a[:, 1], b[:, 1]], 1), np.stack([b[:, 2], b[:, 1], a[:, 2]], 1), b]) for a, b in zip(cur, m)]; k = near(cur[0]); [L.__class__ for L in keep]; keep = [np.concatenate([x, a[~k]]) for x, a in zip(keep, cur)]; cur = [a[k] for a in cur]
    q = par(cur[0].mean(1)); k = ~((np.abs(q[:, 0]) < w) & (np.abs(q[:, 1]) < h)); keep = [np.concatenate([x, a[k]]) for x, a in zip(keep, cur)]; r = keep[0].reshape(-1, 3); nn = keep[1].reshape(-1, 3); nn = nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    return r.astype('f4'), nn.astype('f4'), np.arange(len(r)).reshape(-1, 3).astype('i4'), keep[2].reshape(-1, 2).astype('f4'), keep[3].reshape(-1).astype('f4')

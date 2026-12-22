"""Tiny z-buffer rasteriser: quick clay previews and UV-space attribute baking."""
import numpy as np
from numba import njit

@njit(cache=True, fastmath=True)
def fill(X, Y, Z, T, W, H, tid, bary, zb):
    for f in range(T.shape[0]):
        a, b, c = T[f, 0], T[f, 1], T[f, 2]
        x0, y0, x1, y1, x2, y2 = X[a], Y[a], X[b], Y[b], X[c], Y[c]
        ar = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(ar) < 1e-12: continue
        xa = max(0, int(np.floor(min(x0, x1, x2)))); xb = min(W - 1, int(np.ceil(max(x0, x1, x2))))
        ya = max(0, int(np.floor(min(y0, y1, y2)))); yb = min(H - 1, int(np.ceil(max(y0, y1, y2))))
        for j in range(ya, yb + 1):
            for i in range(xa, xb + 1):
                px, py = i + 0.5, j + 0.5
                w1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / ar
                w2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / ar
                w0 = 1 - w1 - w2
                if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6: continue
                z = w0 * Z[a] + w1 * Z[b] + w2 * Z[c]
                if z < zb[j, i]:
                    zb[j, i] = z; tid[j, i] = f; bary[j, i, 0] = w0; bary[j, i, 1] = w1; bary[j, i, 2] = w2

def raster(X, Y, Z, T, W, H):
    tid = -np.ones((H, W), 'i4'); b = np.zeros((H, W, 3), 'f4'); zb = np.full((H, W), 1e9)
    fill(np.asarray(X, 'f8'), np.asarray(Y, 'f8'), np.asarray(Z, 'f8'), np.ascontiguousarray(T, 'i4'), W, H, tid, b, zb)
    return tid, b, zb

def sample(tid, b, T, A):
    """Per-pixel interpolation of the vertex attribute A."""
    m = tid >= 0; q = T[tid[m]]; bb = b[m]
    r = (A[q] * (bb[:, :, None] if A.ndim == 2 else bb)).sum(1)
    out = np.zeros(tid.shape + A.shape[1:], 'f4'); out[m] = r
    return out

def clay(meshes, eye, target, fov=24, W=700, H=900, ss=2, bg=0.75):
    """meshes: [(v, t, rgb, normals or None)]. Returns an HxWx3 uint8 picture."""
    import sys, os; sys.path.insert(0, os.path.dirname(__file__))
    eye, target = np.array(eye, float), np.array(target, float)
    f = target - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r); u = np.cross(r, f)
    W2, H2 = W * ss, H * ss; k = 0.5 * H2 / np.tan(np.radians(fov) / 2)
    V, N, T, C, o = [], [], [], [], 0
    for m in meshes:
        v, t, col = m[0], m[1], m[2]; n = m[3] if len(m) > 3 and m[3] is not None else vnormals(v, t)
        V.append(v); N.append(n); T.append(np.asarray(t) + o); C.append(np.broadcast_to(np.asarray(col, 'f4'), (len(v), 3))); o += len(v)
    V, N, T, C = map(np.concatenate, (V, N, T, C)); d = V - eye
    z = d @ f; x = W2 / 2 + k * (d @ r) / z; y = H2 / 2 - k * (d @ u) / z
    tid, b, zb = raster(x, y, z, T, W2, H2)
    n = sample(tid, b, T, N); n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9); c = sample(tid, b, T, C)
    flip = (n @ f) > 0; n[flip] *= -1; c[flip] *= 0.5
    key = np.clip(n @ norm([0.5, 0.75, 0.45] @ np.stack([r, [0, 1, 0], -f])), 0, 1); fill_ = 0.5 + 0.5 * n[..., 1]; rim = np.clip(n @ norm(-r - f * 0.2), 0, 1)
    L = 0.75 * key + 0.3 * fill_ + 0.15 * rim
    img = np.where((tid >= 0)[..., None], c * L[..., None], bg)
    img = img.reshape(H, ss, W, ss, 3).mean((1, 3))
    return (np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype('u1')

def norm(a): a = np.asarray(a, float); return a / np.linalg.norm(a)
def vnormals(v, t):
    n = np.zeros_like(v, dtype='f8'); g = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], g)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

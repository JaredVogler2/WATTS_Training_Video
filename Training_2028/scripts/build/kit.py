"""Mesh kit for the factory set: bevelled boxes, bent pipe, rolled sections, lathes. Metres, Y up.

Geometry is collected per material and per zone. UV0 is in metres (box projection) unless a part
brings its own, so every material can tile at its true scale.
"""
import numpy as np
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
def rotY(a): c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rotX(a): c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def rotZ(a): c, s = np.cos(a), np.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def basis(x=None, y=None, z=None):
    if x is None: x = np.cross(y, z)
    if y is None: y = np.cross(z, x)
    if z is None: z = np.cross(x, y)
    return np.stack([unit(np.asarray(k, float)) for k in (x, y, z)], 1)

class Kit:
    def __init__(self): self.parts = []; self.zone = 'hall'; self.stack = [(np.eye(3), np.zeros(3))]
    def push(self, R=np.eye(3), t=(0, 0, 0)): A, o = self.stack[-1]; self.stack.append((A @ R, A @ np.asarray(t, float) + o))
    def pop(self): self.stack.pop()
    def add(self, mat, v, n, t, uv=None, tint=None):
        v, n, t = np.asarray(v, 'f8'), np.asarray(n, 'f8'), np.asarray(t, 'i4').reshape(-1, 3)
        if uv is None: uv = boxuv(v, n)
        A, o = self.stack[-1]; v = v @ A.T + o; n = unit(n @ A.T)
        if np.linalg.det(A) < 0: t = t[:, ::-1]
        self.parts.append((self.zone, mat, v, n, t, np.asarray(uv, 'f8'), np.broadcast_to(np.asarray(1.0 if tint is None else tint, 'f8'), (len(v),)).copy()))
    # -------------------------------------------------------------- primitives
    def box(self, mat, c, s, bevel=0.004, R=None, tint=None, skip=()):
        h = np.asarray(s, float) / 2; b = min(bevel, h.min() * 0.45); R = np.eye(3) if R is None else R; V, N, T, U = [], [], [], []; k = 0; idx = {}
        for ax in range(3):
            for sg in (-1, 1):
                if (ax, sg) in skip: continue
                a, d = (ax + 1) % 3, (ax + 2) % 3; q = []
                for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = np.zeros(3); p[ax] = sg * h[ax]; p[a] = x * (h[a] - b); p[d] = y * (h[d] - b); nn = np.zeros(3); nn[ax] = sg; V.append(p); N.append(nn); sgn = [0, 0, 0]; sgn[ax] = sg; sgn[a] = x; sgn[d] = y; idx[(ax, *sgn)] = k; q.append(k); k += 1
                T += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] if sg > 0 else [[q[0], q[2], q[1]], [q[0], q[3], q[2]]]
        if b > 1e-5 and not skip:
            for ax in range(3):       # edges run along ax
                a, d = (ax + 1) % 3, (ax + 2) % 3
                for x in (-1, 1):
                    for y in (-1, 1):
                        g = [0, 0, 0]; g[a] = x; g[d] = y; lo, hi = g.copy(), g.copy(); lo[ax] = -1; hi[ax] = 1
                        A1, A2, B1, B2 = idx[(a, *lo)], idx[(a, *hi)], idx[(d, *lo)], idx[(d, *hi)]; f = [[A1, A2, B2], [A1, B2, B1]]; T += f if x * y < 0 else [i[::-1] for i in f]
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1): f = [idx[(0, sx, sy, sz)], idx[(1, sx, sy, sz)], idx[(2, sx, sy, sz)]]; T.append(f if sx * sy * sz > 0 else f[::-1])
        V, N, T = np.array(V), np.array(N), np.array(T)
        # Check winding once: normals point out.
        e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * V[T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]
        self.add(mat, V @ R.T + np.asarray(c, float), N @ R.T, T, boxuv(V + np.asarray(c, float), N), tint)
    def plate(self, mat, c, x, y, w, h, uv=((0, 0), (1, 1)), off=0.0, tint=None):
        """A single textured rectangle, facing x × y."""
        x, y = unit(np.asarray(x, float)), unit(np.asarray(y, float)); n = np.cross(x, y); c = np.asarray(c, float) + n * off; (u0, v0), (u1, v1) = uv
        V = [c - x * w / 2 - y * h / 2, c + x * w / 2 - y * h / 2, c + x * w / 2 + y * h / 2, c - x * w / 2 + y * h / 2]; self.add(mat, V, [n] * 4, [[0, 1, 2], [0, 2, 3]], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], tint)
    def pipe(self, mat, P, r, seg=10, bend=0.0, caps=True, closed=False, tint=None):
        P = np.asarray(P, float)
        if bend and len(P) > 2:
            Q = [P[0]]
            for i in range(1, len(P) - 1):
                a, b = unit(P[i - 1] - P[i]), unit(P[i + 1] - P[i]); d = min(bend, 0.45 * np.linalg.norm(P[i - 1] - P[i]), 0.45 * np.linalg.norm(P[i + 1] - P[i]))
                for u in np.linspace(0, 1, 6): p, q = P[i] + a * d, P[i] + b * d; Q.append((1 - u) ** 2 * p + 2 * u * (1 - u) * P[i] + u * u * q)
            P = np.array(Q + [P[-1]])
        T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else unit(np.gradient(P, axis=0)); u = unit(np.cross(T[0], [0.31, 0.95, 0.17] if abs(T[0][1]) < 0.9 else [1.0, 0, 0.1])); a = np.arange(seg) * 2 * np.pi / seg; V, N, U = [], [], []; L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
        for i in range(len(P)):
            u = unit(u - T[i] * (u @ T[i])); w = np.cross(T[i], u); n = np.cos(a)[:, None] * u + np.sin(a)[:, None] * w; V.append(P[i] + n * r); N.append(n); U.append(np.stack([a * r, np.full(seg, L[i])], 1))
        m = len(P); V, N, U = map(np.concatenate, (V, N, U)); i, j = np.meshgrid(np.arange(m if closed else m - 1), np.arange(seg), indexing='ij'); i, j = i.ravel(), j.ravel(); i2, j2 = (i + 1) % m, (j + 1) % seg; p, q, s, t = i * seg + j, i * seg + j2, i2 * seg + j2, i2 * seg + j; F = np.concatenate([np.stack([p, q, s], 1), np.stack([p, s, t], 1)])
        if caps and not closed:
            for e, sg in ((0, -1), (m - 1, 1)):
                o = len(V); V = np.concatenate([V, V[e * seg:(e + 1) * seg]]); N = np.concatenate([N, np.repeat((T[e] * sg)[None], seg, 0)]); U = np.concatenate([U, U[e * seg:(e + 1) * seg]]); f = np.stack([np.full(seg - 2, o), np.arange(1, seg - 1) + o, np.arange(2, seg) + o], 1); F = np.concatenate([F, f if sg > 0 else f[:, ::-1]])
        self.add(mat, V, N, F, U, tint)
    def lathe(self, mat, prof, c=(0, 0, 0), axis=(0, 1, 0), seg=24, crease=0.6, tint=None):
        """Revolve [(r, h)] around an axis. Sharp profile corners stay sharp."""
        prof = np.asarray(prof, float); d = np.diff(prof, axis=0); sn = unit(np.stack([d[:, 1], -d[:, 0]], 1)); sn = -sn if (d[:, 1] * (prof[1:, 0] + prof[:-1, 0])).sum() < -1e-9 else sn; rows, nr = [], []
        for i in range(len(prof)):
            a, b = sn[max(i - 1, 0)], sn[min(i, len(sn) - 1)]
            if 0 < i < len(prof) - 1 and a @ b < crease: rows += [prof[i]] * 2; nr += [a, b]
            else: rows.append(prof[i]); nr.append(unit(a + b))
        rows, nr = np.array(rows), np.array(nr); y = unit(np.asarray(axis, float)); x = unit(np.cross(y, [0.0, 0, 1] if abs(y[2]) < 0.9 else [1.0, 0, 0])); z = np.cross(x, y); a = np.linspace(0, 2 * np.pi, seg + 1); dirs = np.cos(a)[:, None] * x + np.sin(a)[:, None] * z
        V = np.concatenate([np.asarray(c, float) + r * dirs + y * h for r, h in rows]); N = np.concatenate([p * dirs + q * y for p, q in nr]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(rows, axis=0), axis=1))]; U = np.concatenate([np.stack([a * max(r, 0.02), np.full(seg + 1, k)], 1) for (r, h), k in zip(rows, s)]); T = []
        for i in range(len(rows) - 1):
            if np.allclose(rows[i], rows[i + 1]): continue
            j = np.arange(seg); p, q = i * (seg + 1) + j, (i + 1) * (seg + 1) + j; T += [np.stack([p, p + 1, q + 1], 1), np.stack([p, q + 1, q], 1)]
        T = np.concatenate(T); e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * N[T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]; self.add(mat, V, N, T, U, tint)
    def extrude(self, mat, poly, a, b, up=(0, 1, 0), caps=True, tint=None):
        """Sweep a closed 2D outline (x sideways, y up) from a to b with flat faces."""
        a, b = np.asarray(a, float), np.asarray(b, float); z = unit(b - a); L = np.linalg.norm(b - a); x = unit(np.cross(np.asarray(up, float), z)); y = np.cross(z, x); q = np.asarray(poly, float); n = len(q); V, N, T, U = [], [], [], []; s = 0
        for i in range(n):
            p0, p1 = q[i], q[(i + 1) % n]; d = p1 - p0; l = np.linalg.norm(d); m = unit(np.array([d[1], -d[0]])); nn = m[0] * x + m[1] * y; o = len(V); V += [a + p0 @ np.stack([x, y]), a + p1 @ np.stack([x, y]), b + p1 @ np.stack([x, y]), b + p0 @ np.stack([x, y])]; N += [nn] * 4; U += [(s, 0), (s + l, 0), (s + l, L), (s, L)]; s += l; T += [[o, o + 1, o + 2], [o, o + 2, o + 3]]
        V, N, T, U = map(np.array, (V, N, T, U)); area = 0.5 * np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]); N = N if area > 0 else -N
        e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * N[T[:, 0]]).sum(1) < 0; T[fl] = T[fl][:, ::-1]; self.add(mat, V, N, T, U, tint)
        if caps:
            import mapbox_earcut as me
            f = me.triangulate_float64(q, np.array([n], 'u4')).reshape(-1, 3).astype(int)
            for e, sg in ((a, -1), (b, 1)): W = e + q @ np.stack([x, y]); ff = f.copy(); k = np.cross(W[ff[0, 1]] - W[ff[0, 0]], W[ff[0, 2]] - W[ff[0, 0]]) @ z; self.add(mat, W, np.repeat((z * sg)[None], n, 0), ff if k * sg > 0 else ff[:, ::-1], q, tint)
    def grid(self, mat, P, uv=None, flip=False, tint=None, double=False):
        """Smooth quad patch P[i, j]."""
        P = np.asarray(P, float); m, n = P.shape[:2]; N = unit(np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))); [N.__setitem__(e, unit(N[q].mean(0))) for e, q in ((0, 1), (-1, -2)) if m > 2 and np.ptp(P[e], axis=0).max() < 1e-5]; i, j = np.meshgrid(np.arange(m - 1), np.arange(n - 1), indexing='ij'); i, j = i.ravel(), j.ravel(); a, b, c, d = i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j; T = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)]); V, N = P.reshape(-1, 3), N.reshape(-1, 3); N = -N if flip else N
        e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * N[T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]
        if uv is None: uv = np.stack(np.meshgrid(np.linspace(0, 1, m), np.linspace(0, 1, n), indexing='ij'), -1)
        self.add(mat, V, N, T, np.asarray(uv).reshape(-1, 2), tint)
        if double: self.add(mat, V - N * 1.5e-4, -N, T[:, ::-1], np.asarray(uv).reshape(-1, 2), tint)
    def loft(self, mat, S, seg=28, caps=True, tint=None):
        """Skin over superellipse sections [(centre, x axis, y axis, half width, half height, exponent)]."""
        a = np.arange(seg + 1) * 2 * np.pi / seg; P = []
        for c, x, y, rx, ry, e in S: co, si = np.cos(a), np.sin(a); P.append(np.asarray(c, float) + (np.sign(co) * np.abs(co) ** (2 / e) * rx)[:, None] * unit(np.asarray(x, float)) + (np.sign(si) * np.abs(si) ** (2 / e) * ry)[:, None] * unit(np.asarray(y, float)))
        P = np.array(P); du = np.gradient(P, axis=0); dv = np.roll(P[:, :-1], -1, 1) - np.roll(P[:, :-1], 1, 1); dv = np.concatenate([dv, dv[:, :1]], 1); N = unit(np.cross(dv, du)); m, n = P.shape[:2]; mid = P[:, :-1].mean(1, keepdims=True)
        if ((P - mid) * N).sum() < 0: N = -N
        i, j = np.meshgrid(np.arange(m - 1), np.arange(n - 1), indexing='ij'); i, j = i.ravel(), j.ravel(); q = i * n + j; T = np.concatenate([np.stack([q, q + 1, q + n + 1], 1), np.stack([q, q + n + 1, q + n], 1)]); V, W = P.reshape(-1, 3), N.reshape(-1, 3); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(mid[:, 0], axis=0), axis=1))]; arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P[len(P) // 2], axis=0), axis=1))]
        U = np.stack(np.broadcast_arrays(arc[None, :], L[:, None]), -1).reshape(-1, 2); e = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fl = (e * W[T].mean(1)).sum(1) < 0; T[fl] = T[fl][:, ::-1]; self.add(mat, V, W, T, U, tint)
        if caps:
            for k, o in ((0, 1), (-1, -2)): d = unit(mid[k, 0] - mid[o, 0]); R = P[k, :-1]; f = np.stack([np.zeros(seg - 2, int), np.arange(1, seg - 1), np.arange(2, seg)], 1); g = np.cross(R[f[seg // 3, 1]] - R[0], R[f[seg // 3, 2]] - R[0]) @ d; self.add(mat, R, np.repeat(d[None], seg, 0), f if g > 0 else f[:, ::-1], None, tint)
    def soup(self, mat, V, uv=None, angle=40, tint=None):
        """Triangle soup (3n×3) with normals smoothed up to an angle."""
        V = np.asarray(V, float).reshape(-1, 3); T = np.arange(len(V)).reshape(-1, 3); f = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]]); fn = unit(f); _, w = np.unique(np.round(V, 4), axis=0, return_inverse=True); w = w.ravel(); o = np.argsort(w); s = np.searchsorted(w[o], np.arange(w.max() + 2)); N = np.zeros_like(V); c = np.cos(np.radians(angle)); fi = np.arange(len(V)) // 3
        for k in range(w.max() + 1):
            g = o[s[k]:s[k + 1]]; F = fn[fi[g]]; W = (F @ F.T > c); N[g] = W @ f[fi[g]]
        self.add(mat, V, unit(N), T, uv, tint)
    # -------------------------------------------------------------- sections
    def ibeam(self, mat, a, b, h=0.3, w=0.15, tf=0.012, tw=0.008, up=(0, 1, 0)):
        x, y = w / 2, h / 2; self.extrude(mat, [(-x, -y), (x, -y), (x, -y + tf), (tw / 2, -y + tf), (tw / 2, y - tf), (x, y - tf), (x, y), (-x, y), (-x, y - tf), (-tw / 2, y - tf), (-tw / 2, -y + tf), (-x, -y + tf)], a, b, up)
    def channel(self, mat, a, b, h=0.14, w=0.06, t=0.006, up=(0, 1, 0), side=1):
        p = np.array([(0, -h / 2), (w, -h / 2), (w, -h / 2 + t), (t, -h / 2 + t), (t, h / 2 - t), (w, h / 2 - t), (w, h / 2), (0, h / 2)]) * [side, 1]; self.extrude(mat, p, a, b, up)
    def angle(self, mat, a, b, s=0.05, t=0.005, up=(0, 1, 0)): self.extrude(mat, [(0, 0), (s, 0), (s, t), (t, t), (t, s), (0, s)], a, b, up)
    def rtube(self, mat, a, b, w=0.05, h=0.05, bevel=0.006, up=(0, 1, 0)):
        x, y, k = w / 2, h / 2, bevel; self.extrude(mat, [(-x + k, -y), (x - k, -y), (x, -y + k), (x, y - k), (x - k, y), (-x + k, y), (-x, y - k), (-x, -y + k)], a, b, up)
    def bolt(self, mat, c, n, r=0.009, h=0.006): self.lathe(mat, [(r * 1.5, 0), (r * 1.5, h * 0.25), (r, h * 0.25), (r, h), (r * 0.9, h * 1.15), (0.0005, h * 1.15)], c, n, seg=6)
    def caster(self, c, r=0.06, w=0.035, yaw=0.0, col='rubber'):
        self.push(rotY(yaw), c); self.lathe(col, [(r * 0.55, -w / 2), (r * 0.94, -w / 2), (r, -w / 2 + 0.006), (r, w / 2 - 0.006), (r * 0.94, w / 2), (r * 0.55, w / 2)], (0, r, 0), (1, 0, 0), 20); self.lathe('steel', [(0.0005, -w / 2 - 0.004), (r * 0.56, -w / 2 - 0.002), (r * 0.56, w / 2 + 0.002), (0.0005, w / 2 + 0.004)], (0, r, 0), (1, 0, 0), 14)
        for s in (-1, 1): self.box('steel', (s * (w / 2 + 0.007), r * 1.28, 0.0), (0.004, r * 1.35, r * 0.9), 0.001)
        self.box('steel', (0, r * 2.0, 0), (w + 0.05, 0.006, r * 1.5), 0.001); self.lathe('steel', [(0.0005, 0.006), (0.02, 0.006), (0.02, -0.004)], (0, r * 2.0 + 0.004, 0), seg=12); self.pop()

def boxuv(v, n):
    a = np.abs(n).argmax(1); return np.where((a == 0)[:, None], v[:, [2, 1]], np.where((a == 1)[:, None], v[:, [0, 2]], v[:, [0, 1]]))


def refine(V, rounds=2, sharp=50):
    """Loop subdivision of a triangle soup; borders and edges sharper than the given angle stay crisp."""
    P, t = np.unique(np.round(np.asarray(V, float).reshape(-1, 3), 4), axis=0, return_inverse=True); t = t.reshape(-1, 3)
    def edges(t): e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); u, i, c = np.unique(e, axis=0, return_inverse=True, return_counts=True); return u, i.reshape(3, -1).T, c
    u, te, c = edges(t); n = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; a = np.zeros((len(u), 3)); b = np.zeros((len(u), 3)); order = np.argsort(te.ravel(), kind='stable'); f = np.repeat(np.arange(len(t)), 3)[order]; k = te.ravel()[order]; first = np.r_[True, k[1:] != k[:-1]]; a[k[first]] = n[f[first]]; b[k] = n[f]; crease = (c < 2) | ((a * b).sum(1) < np.cos(np.radians(sharp)))
    for _ in range(rounds):
        opp = np.zeros((len(u), 3)); [np.add.at(opp, te[:, j], P[t[:, (j + 2) % 3]]) for j in range(3)]; mid = (P[u[:, 0]] + P[u[:, 1]]) / 2; E = np.where(crease[:, None], mid, .375 * (P[u[:, 0]] + P[u[:, 1]]) + .125 * opp)
        nb = np.zeros((len(P), 3)); val = np.zeros(len(P)); [(np.add.at(nb, u[:, i], P[u[:, 1 - i]]), np.add.at(val, u[:, i], 1)) for i in (0, 1)]; w = np.where(val == 3, 3 / 16, 3 / (8 * np.maximum(val, 1)))[:, None]; Q = P * (1 - w * val[:, None]) + nb * w
        cn = np.zeros((len(P), 3)); cv = np.zeros(len(P)); q = u[crease]; [(np.add.at(cn, q[:, i], P[q[:, 1 - i]]), np.add.at(cv, q[:, i], 1)) for i in (0, 1)]; Q = np.where((cv == 2)[:, None], .75 * P + .125 * cn, np.where((cv > 2)[:, None], P, Q)); N0 = len(P); m = te + N0
        seg = u[crease]; ids = np.flatnonzero(crease) + N0; keep = np.sort(np.concatenate([np.stack([seg[:, 0], ids], 1), np.stack([seg[:, 1], ids], 1)]), 1); t = np.concatenate([np.stack([t[:, 0], m[:, 0], m[:, 2]], 1), np.stack([t[:, 1], m[:, 1], m[:, 0]], 1), np.stack([t[:, 2], m[:, 2], m[:, 1]], 1), m]); P = np.concatenate([Q, E]); u, te, c = edges(t); crease = np.isin(u[:, 0] * len(P) + u[:, 1], keep[:, 0] * len(P) + keep[:, 1])
    return P[t].reshape(-1, 3)

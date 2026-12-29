"""Geometry helpers shared by the garment builders: body distance fields, clipping, remeshing, panels."""
import numpy as np, igl
from scipy import ndimage as ndi, sparse as sp
from scipy.sparse.linalg import factorized
from skimage import measure

class Body:
    """A person in the bind pose with a sampled distance field and closest-point lookups."""
    def __init__(self, path, h=0.006):
        z = np.load(path, allow_pickle=False)
        self.z = z
        self.v = z['body_v'].astype('f8'); self.t = z['body_t'].astype('i4'); self.w = z['body_w'].astype('f8')
        self.bones = [str(b) for b in z['bones']]; self.heads = z['heads']; self.tails = z['tails']
        self.bi = {b: i for i, b in enumerate(self.bones)}
        self.h = h
    def head(self, b): return self.heads[self.bi[b]]
    def group(self, *prefixes):
        """Summed weight of all bones whose name starts with one of the prefixes."""
        ids = [i for i, b in enumerate(self.bones) if b.startswith(prefixes)]
        return self.w[:, ids].sum(1)
    def grid(self, lo, hi):
        h = self.h
        n = np.ceil((np.asarray(hi) - lo) / h).astype(int) + 1
        ax = [lo[k] + h * np.arange(n[k]) for k in range(3)]
        P = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
        S, I, C, _ = igl.signed_distance(P, self.v, self.t, igl.SIGNED_DISTANCE_TYPE_FAST_WINDING_NUMBER)
        self.lo = np.asarray(lo); self.n = n
        return S.reshape(n), I, C, P
    def at(self, I, C, attr):
        """Interpolate a per-vertex attribute at closest points C on faces I."""
        a, b, c = (self.v[self.t[I, k]] for k in range(3))
        bc = igl.barycentric_coordinates(C, a, b, c)
        A = attr[self.t[I]]
        return (A * (bc[:, :, None] if attr.ndim == 2 else bc)).sum(1)
    def closest(self, P):
        S, I, C, _ = igl.signed_distance(np.asarray(P, 'f8'), self.v, self.t, igl.SIGNED_DISTANCE_TYPE_FAST_WINDING_NUMBER)
        return S, I, C

def smoothstep(x, a, b):
    u = np.clip((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u)

def close_field(f, r, h):
    """Bridge concavities narrower than about 2r, as a sheet of cloth would."""
    out = ndi.distance_transform_edt(f > 0) * h          # distance to the solid
    grown = out - r
    back = ndi.distance_transform_edt(grown < 0) * h     # inside the grown solid
    closed = r - back
    return np.minimum(f, np.where(grown < 0, closed, grown + 0.0))

def isosurface(f, lo, h):
    v, t, _, _ = measure.marching_cubes(f, 0.0)
    v = v * h + lo
    return v, t[:, ::-1].astype('i4')

def clip(v, t, c):
    """Keep the part of the mesh where the vertex scalar c > 0, cutting triangles on the zero line."""
    v = list(map(tuple, v)); c = list(c); cache = {}
    def cut(i, j):
        k = (min(i, j), max(i, j))
        if k not in cache:
            u = c[i] / (c[i] - c[j]); a, b = np.array(v[i]), np.array(v[j])
            cache[k] = len(v); v.append(tuple(a + (b - a) * u)); c.append(0.0)
        return cache[k]
    out = []
    for tri in t:
        s = [c[i] > 0 for i in tri]; n = sum(s)
        if n == 3: out.append(tuple(tri))
        elif n == 1:
            k = s.index(True); a, b, d = tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]
            out.append((a, cut(a, b), cut(a, d)))
        elif n == 2:
            k = s.index(False); a, b, d = tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]
            p, q = cut(a, b), cut(a, d); out += [(p, b, d), (p, d, q)]
    return compact(np.array(v), np.array(out, 'i4'))

def compact(v, t):
    used = np.unique(t); m = -np.ones(len(v), 'i4'); m[used] = np.arange(len(used))
    return v[used], m[t]

def largest(v, t):
    comp = igl.facet_components(t)
    if isinstance(comp, tuple): comp = comp[0] if np.ndim(comp[0]) else comp[1]
    k = np.bincount(comp).argmax()
    return compact(v, t[comp == k])

def remesh(v, t, edge, iters=8):
    import pymeshlab as ml
    ms = ml.MeshSet(); ms.add_mesh(ml.Mesh(v, t))
    ms.meshing_merge_close_vertices(threshold=ml.PureValue(edge * 0.05))
    ms.meshing_remove_duplicate_faces(); ms.meshing_repair_non_manifold_edges()
    ms.meshing_isotropic_explicit_remeshing(iterations=iters, targetlen=ml.PureValue(edge), checksurfdist=False)
    ms.meshing_repair_non_manifold_edges(); ms.meshing_repair_non_manifold_vertices()
    m = ms.current_mesh()
    return tidy(m.vertex_matrix(), m.face_matrix().astype('i4'))

def tidy(v, t):
    """Trim slivers and ears along the cut edges so every opening is one clean loop."""
    for _ in range(12):
        t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 2] != t[:, 0])]
        e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
        key = e[:, 0].astype('i8') * len(v) + e[:, 1]; _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
        single = (cnt[inv] == 1).reshape(3, -1).T.sum(1); many = (cnt[inv] > 2).reshape(3, -1).T.any(1)
        be = e[cnt[inv] == 1]; deg = np.bincount(be.ravel(), minlength=len(v)); pinch = deg > 2
        bad = (single >= 2) | many | (pinch[t].any(1) & (single >= 1))
        if not bad.any(): break
        t = t[~bad]
    v, t = largest(v, t)
    F, _ = igl.bfs_orient(t); a, b, c = (v[F[:, k]] for k in range(3))
    t = np.asarray(F, 'i4')
    # One consistent outside: away from the garment's own middle line.
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); k1 = e[:, 0].astype('i8') * len(v) + e[:, 1]
    u, cnt = np.unique(k1, return_counts=True)
    if (cnt > 1).any(): print('   still inconsistent edges', int((cnt > 1).sum()))
    return v, t

def normals(v, t):
    n = np.zeros_like(v); f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

def adjacency(t, n):
    i = np.concatenate([t[:, 0], t[:, 1], t[:, 2]]); j = np.concatenate([t[:, 1], t[:, 2], t[:, 0]])
    A = sp.coo_matrix((np.ones(len(i)), (i, j)), (n, n)).tocsr(); A = ((A + A.T) > 0).astype('f8')
    return A

def diffuse(t, x, iters=10, lam=0.5):
    A = adjacency(t, len(x)); d = np.asarray(A.sum(1)).ravel(); P = sp.diags(1 / np.maximum(d, 1)) @ A
    for _ in range(iters): x = (1 - lam) * x + lam * (P @ x)
    return x

def loops(t):
    """Ordered boundary loops."""
    e = {}
    for a, b, c in t:
        for i, j in ((a, b), (b, c), (c, a)): e[(i, j)] = e.get((i, j), 0) + 1
    nxt = {i: j for (i, j) in e if (j, i) not in e}
    out = []
    while nxt:
        s = next(iter(nxt)); L = [s]; k = nxt.pop(s)
        while k != s and k in nxt: L.append(k); k = nxt.pop(k)
        out.append(np.array(L))
    return sorted(out, key=len, reverse=True)

def flatten(v, t):
    """Isometric-as-possible flattening of one open panel (LSCM start, then ARAP)."""
    b = loops(t)[0]
    P = v[b]; i, j = 0, np.argmax(np.linalg.norm(P - P[0], axis=1))
    bc = np.array([[0.0, 0.0], [np.linalg.norm(P[j] - P[0]), 0.0]])
    uv = igl.lscm(v, t, np.array([b[i], b[j]]), bc)
    if isinstance(uv, tuple): uv = next(x for x in uv if getattr(x, 'ndim', 0) == 2 and x.shape == (len(v), 2))
    # ARAP: local rotations + global solve
    A = [v[t[:, k]] for k in range(3)]
    e1 = A[1] - A[0]; l1 = np.linalg.norm(e1, axis=1); x = e1 / l1[:, None]
    n = np.cross(e1, A[2] - A[0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-15); y = np.cross(n, x)
    L2 = np.stack([np.zeros((len(t), 2)), np.stack([l1, np.zeros(len(t))], 1), np.stack([((A[2] - A[0]) * x).sum(1), ((A[2] - A[0]) * y).sum(1)], 1)], 1)
    L = -igl.cotmatrix(v, t); C = igl.cotmatrix_entries(v, t)
    a2 = lambda q: 0.5 * ((q[t[:, 1]] - q[t[:, 0]])[:, 0] * (q[t[:, 2]] - q[t[:, 0]])[:, 1] - (q[t[:, 1]] - q[t[:, 0]])[:, 1] * (q[t[:, 2]] - q[t[:, 0]])[:, 0])
    if a2(uv).sum() < 0: uv = uv * [1, -1]
    solve = factorized((L + sp.eye(len(v)) * 1e-9).tocsc())
    for _ in range(40):
        S = np.zeros((len(t), 2, 2))
        for k in range(3):
            i, j = (k + 1) % 3, (k + 2) % 3
            S += C[:, k, None, None] * np.einsum('na,nb->nab', uv[t[:, i]] - uv[t[:, j]], L2[:, i] - L2[:, j])
        U, _, Vt = np.linalg.svd(S); D = np.linalg.det(U @ Vt); U[:, :, 1] *= np.sign(D)[:, None]; R = U @ Vt
        rhs = np.zeros((len(v), 2))
        for k in range(3):
            i, j = (k + 1) % 3, (k + 2) % 3
            q = C[:, k, None] * np.einsum('nab,nb->na', R, L2[:, i] - L2[:, j])
            np.add.at(rhs, t[:, i], q); np.add.at(rhs, t[:, j], -q)
        uv = np.stack([solve(rhs[:, 0]), solve(rhs[:, 1])], 1)
    return uv

def orient(uv, t, g):
    """Rotate a flattened panel so the scalar g increases along +v."""
    A = np.concatenate([uv, np.ones((len(uv), 1))], 1); c, *_ = np.linalg.lstsq(A, g, rcond=None)
    d = c[:2] / np.linalg.norm(c[:2]); R = np.array([[d[1], -d[0]], [d[0], d[1]]])
    return uv @ R.T

def lookup(v, t, n, u=None):
    """A lookup on a surface: signed distance, nearest point, normal and, if asked, any per-vertex attribute there."""
    def near(p, attr=None):
        p = np.asarray(p, 'f8'); d2, i, c = igl.point_mesh_squared_distance(p, v, t); w = igl.barycentric_coordinates(c, *(v[t[i, k]] for k in range(3)))[:, :, None]; m = (n[t[i]] * w).sum(1); m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9); s = np.sign(((p - c) * m).sum(1)); s[s == 0] = 1; r = (np.sqrt(d2) * s, c, m)
        return r if attr is None else r + (((attr if u is None else attr[u])[t[i]] * w).sum(1),)
    return near
def head_skin(Z):
    """The skin of the head as it is seen. The body cage lies up to 3 mm off."""
    v, t, n = Z['skin_v'].astype('f8'), Z['skin_t'], Z['skin_n'].astype('f8'); b = [str(x) for x in Z['bones']]; t = t[(v[t][:, :, 1] > Z['heads'][b.index('neck01')][1] - .06).all(1) & (np.abs(v[t][:, :, 0]) < .13).all(1)]; u, k = np.unique(t, return_inverse=True); return lookup(v[u], k.reshape(-1, 3), n[u], u)

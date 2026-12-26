"""Build the browser's asset packs from the same scene the film is rendered from.

    python web.py /opt/work ../../static/assets/live [set|people|levels|tex|probes ...]

A .pack file is gzip of: u32 header length, JSON header {name: [type, shape, offset]} plus "meta", then the arrays.
"""
import sys, os, json, gzip, struct, subprocess, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
W, OUT = sys.argv[1:3]; WHAT = sys.argv[3:] or ['set', 'people', 'levels', 'tex', 'probes']; os.makedirs(OUT + '/tex', exist_ok=True); os.makedirs(W + '/web', exist_ok=True)
L = [l.split() for l in open(f'{W}/pack/scene.txt')]; MATS = next(l[1:] for l in L if l[0] == 'matnames'); PROPS = next(l[1:] for l in L if l[0] == 'props'); IDX = {l[0]: (l[1], tuple(map(int, l[2].split(','))), int(l[3])) for l in L if l[0] not in ('matnames', 'props')}; BIN = np.memmap(f'{W}/pack/scene.bin', 'u1', 'r')
def G(n): t, s, o = IDX[n]; return np.frombuffer(BIN, np.dtype('<' + t), int(np.prod(s)), o).reshape(s)
MT = G('mats');  MI = {n: i for i, n in enumerate(MATS)}
def save(name, meta, **arr):
    head, blobs, o = {'meta': meta}, [], 0
    for k, a in arr.items(): a = np.ascontiguousarray(a); pad = -o % 8; blobs.append(b'\0' * pad + a.tobytes()); o += pad; head[k] = [a.dtype.str[1:], list(a.shape), o]; o += a.nbytes
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-(len(h) + 4) % 8); raw = struct.pack('<I', len(h)) + h + b''.join(blobs); z = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/{name}.pack', 'wb').write(z); print(f'{name}.pack {len(raw) / 1e6:.1f} MB → {len(z) / 1e6:.2f} MB', flush=True)
def bake(P, N, tag, level='level-1', lamps=48, rays=256):
    f = f'{W}/web/{tag}'; np.concatenate([P, N], 1).astype('f4').tofile(f + '.in'); subprocess.run([f'{W}/film/bake', W, level, f'points={f}.in', f'to={f}.out', f'lamps={lamps}', f'rays={rays}'], check=True, stderr=subprocess.DEVNULL); return np.fromfile(f + '.out', 'f4').reshape(-1, 3)
# ------------------------------------------------------------------ static geometry
BOX = np.array([[-31, 0, -3.2], [1, 7.5, 15.5]]); FLOOR = (-31., -4., 33., 21.)   # floor lightmap: x0 z0 width depth
THIN = {'truss', 'galv', 'lamp_body', 'gray', 'crane_yellow', 'crane_red', 'crane_green', 'column', 'steel_dark', 'red_paint', 'cable_blue', 'cable_yellow', 'light', 'skylight', 'light_office', 'roof'}; FLAT = {'floor', 'line_yellow', 'line_green', 'line_red', 'line_white'}
def limit(p, k):
    d = np.linalg.norm(np.maximum(0, np.maximum(BOX[0] - p, p - BOX[1])), axis=1); return np.where(d < .01, .5, np.where(d < 14, .6 + d * .25, 4 + (d - 14) * .4)) * k
KF = np.array([8. if n in THIN else 4. if n in FLAT else 1. for n in MATS])
def refine(A, t):
    """Split long edges so light can vary along them. Both sides of an edge always agree, so no gaps open."""
    for _ in range(12):
        e = np.stack([t, np.roll(t, -1, 1)], 2).reshape(-1, 2); p = A['v']; mid = (p[e[:, 0]] + p[e[:, 1]]) / 2; s = (np.linalg.norm(p[e[:, 0]] - p[e[:, 1]], axis=1) > limit(mid, np.repeat(KF[refine.m], 3))).reshape(-1, 3)
        if not s.any(): break
        q = np.sort(e[s.ravel()], 1); u, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.ravel(); base = len(p); M = np.full(s.size, -1); M[s.ravel()] = base + inv; M = M.reshape(-1, 3)
        for k in A: x = A[k]; y = (x[u[:, 0]] + x[u[:, 1]]) / 2; A[k] = np.concatenate([x, y / np.maximum(1e-9, np.linalg.norm(y, axis=1, keepdims=True)) if k == 'n' else y])
        n = s.sum(1); out, tag = [t[n == 0]], [np.flatnonzero(n == 0)]
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3; f = (n == 1) & s[:, i]; a, b, c, m = t[f, i], t[f, j], t[f, k], M[f, i]; w = np.flatnonzero(f); out += [np.stack([a, m, c], 1), np.stack([m, b, c], 1)]; tag += [w, w]
            f = (n == 2) & ~s[:, i]; a, b, c, m1, m2 = t[f, i], t[f, j], t[f, k], M[f, j], M[f, k]; w = np.flatnonzero(f); out += [np.stack([m1, c, m2], 1), np.stack([a, b, m1], 1), np.stack([a, m1, m2], 1)]; tag += [w] * 3
        f = n == 3; a, b, c = t[f].T; x, y, z = M[f].T; w = np.flatnonzero(f); out += [np.stack(q, 1) for q in ((a, x, z), (x, b, y), (z, y, c), (x, y, z))]; tag += [w] * 4
        t = np.concatenate(out); tag = np.concatenate(tag)
        refine.m = refine.m[tag]
    return A, t
def needles(v, t):
    """Triangles thinner than a hair but a hand long rasterize as sparkling dots. Their short side is welded shut."""
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    _, g = np.unique(np.round(v * 1e5).astype('i8'), axis=0, return_inverse=True); g = g.ravel(); ng = g.max() + 1; v = v.copy()
    for _ in range(3):
        e = np.stack([np.linalg.norm(v[t[:, i]] - v[t[:, (i + 1) % 3]], axis=1) for i in range(3)], 1); q = np.flatnonzero((e.min(1) < .0009) & (e.max(1) > .12) & (e.min(1) > 0)); k = e[q].argmin(1); a, b = g[t[q, k]], g[t[q, (k + 1) % 3]]
        if not len(q): break
        lab = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (ng, ng)), directed=False)[1]; n = np.bincount(lab[g]); c = np.stack([np.bincount(lab[g], v[:, i]) / n for i in range(3)], 1); many = np.bincount(lab) > 1; f = many[lab[g]]; v[f] = c[lab[g]][f]; _, g = np.unique(np.round(v * 1e5).astype('i8'), axis=0, return_inverse=True); g = g.ravel(); ng = g.max() + 1
    A2 = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); L = np.max([np.linalg.norm(v[t[:, i]] - v[t[:, (i + 1) % 3]], axis=1) for i in range(3)], 0); print('needles left', int(((A2 / np.maximum(L, 1e-9) < .0004) & (L > .12) & (A2 > 1e-9)).sum())); return v, A2 > 1e-9
def static(pre, name, level, tag):
    m = G(pre + '.m').copy(); t = G(pre + '.t').astype('i8'); A = {k: G(pre + '.' + k).astype('f8') for k in ('v', 'n', 'uv')}; A['c'] = G(pre + '.c').astype('f8').reshape(-1, 1)
    keep = np.linalg.norm(np.cross(A['v'][t[:, 1]] - A['v'][t[:, 0]], A['v'][t[:, 2]] - A['v'][t[:, 0]]), axis=1) > 1e-9; keep &= m != MI.get('lid', -1); t, m = t[keep], m[keep]; lit = np.isin(m, [MI[n] for n in ('light', 'skylight', 'light_office') if n in MI])
    A['v'], keep = needles(A['v'], t); t, m = t[keep], m[keep]; lit = np.isin(m, [MI[n] for n in ('light', 'skylight', 'light_office') if n in MI])
    refine.m = m; A, t = refine(A, t); m = refine.m; vm = np.zeros(len(A['v']), 'i8'); vm[t.ravel()] = np.repeat(m, 3)
    # Join identical corners.
    key = np.concatenate([np.round(A['v'] * 4000), np.round(A['n'] * 60), np.round(A['uv'] * 4000), np.round(A['c'] * 60), vm[:, None]], 1).astype('i8'); used = np.zeros(len(key), bool); used[t.ravel()] = 1; _, first, inv = np.unique(key[used], axis=0, return_index=True, return_inverse=True); wh = np.flatnonzero(used); remap = np.full(len(key), -1); remap[wh] = inv.ravel(); t = remap[t]; A = {k: a[wh[first]] for k, a in A.items()}; vm = vm[wh[first]]; nv = len(vm)
    ctr = np.zeros((nv, 3)); cn = np.zeros(nv); mid = A['v'][t].mean(1); np.add.at(ctr, t.ravel(), np.repeat(mid, 3, 0)); np.add.at(cn, t.ravel(), 1); d = ctr / cn[:, None] - A['v']; l = np.linalg.norm(d, axis=1, keepdims=True); P = A['v'] + d * np.minimum(.22, .04 / np.maximum(l, 1e-4)) + A['n'] * .004; E = bake(P, A['n'], tag, level)
    # Even out sampling noise along surfaces.
    k2 = np.round(np.concatenate([A['v'] * 1000, A['n'] * 4], 1)).astype('i8'); _, g = np.unique(k2, axis=0, return_inverse=True); g = g.ravel(); ng = g.max() + 1; cnt = np.bincount(g, minlength=ng)
    for _ in range(2):
        X = np.stack([np.bincount(g, E[:, i], ng) / cnt for i in range(3)], 1); s = np.zeros((ng, 3)); w = np.zeros(ng)
        for a, b in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)): q = np.maximum(0, (A['n'][t[:, a]] * A['n'][t[:, b]]).sum(1)); q = np.where(q > .9, q * q, 0) / (.05 + np.linalg.norm(A['v'][t[:, a]] - A['v'][t[:, b]], axis=1)); w += np.bincount(g[t[:, a]], q, ng); [s.__setitem__((slice(None), i), s[:, i] + np.bincount(g[t[:, a]], q * X[g[t[:, b]], i], ng)) for i in range(3)]
        E = np.where(w[g, None] > 0, .5 * X[g] + .5 * s[g] / np.maximum(w[g, None], 1e-9), X[g])
    print(name, len(t), 'tris', nv, 'verts, light p50/p99/max', np.round(np.percentile(E.max(1), (50, 99, 100)), 2)); EM = 12.
    # Sheets drawn on both sides lie exactly on each other and would flicker between their two lights: part them a little.
    ks = np.round(np.concatenate([A['v'] * 5000, A['n'] * 20], 1)).astype('i8'); ko = np.round(np.concatenate([A['v'] * 5000, -A['n'] * 20], 1)).astype('i8'); _, g2 = np.unique(np.concatenate([ks, ko]), axis=0, return_inverse=True); g2 = g2.ravel(); pair = np.isin(g2[nv:], g2[:nv]); A['v'][pair] += A['n'][pair] * .0015; print('two-sided corners', int(pair.sum()))
    near = np.linalg.norm(np.maximum(0, np.maximum(BOX[0] - A['v'][t].mean(1), A['v'][t].mean(1) - BOX[1])), axis=1) < 2; ch = []; R = {k: [] for k in ('p', 'n', 'uv', 'e', 'i')}; ov = oi = 0
    for mi in np.unique(m):
        for z in (1, 0):
            f = (m == mi) & (near == z)
            if not f.any(): continue
            u, tt = np.unique(t[f], return_inverse=True); tt = tt.reshape(-1, 3)
            for s in cells(A['v'], u, tt):
                u, tt = s; v = A['v'][u]; lo = v.min(0); sc = max(1 / 4096, float((v - lo).max()) / 65500); lo = np.floor(lo / sc) * sc; uv = A['uv'][u]; ul = uv.min(0); us = np.maximum((uv.max(0) - ul) / 65535, 1e-9); n = A['n'][u]; n = np.where(np.abs(n).sum(1, keepdims=True) > 1e-6, n, [[0, 1, 0]]); n = n / np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True)); oc = n[:, [0, 2]] / np.abs(n).sum(1, keepdims=True); neg = n[:, 1] < 0; oc[neg] = (1 - np.abs(oc[neg][:, ::-1])) * np.where(oc[neg] >= 0, 1, -1)
                # Reorder for the graphics card's vertex cache.
                import meshoptimizer as mo; ii = tt.astype('u4').ravel().copy(); mo.optimize_vertex_cache(ii, ii.copy(), vertex_count=len(u)); tt = ii.reshape(-1, 3)
                R['p'].append(np.concatenate([np.round((v - lo) / sc), np.zeros((len(u), 1))], 1).astype('u2')); R['n'].append(np.round(oc * 32767).astype('i2')); R['uv'].append(np.round((uv - ul) / us).astype('u2')); R['e'].append(np.concatenate([np.round(np.sqrt(np.clip(E[u] / EM, 0, 1)) * 65535), np.round(np.clip(A['c'][u] / 2, 0, 1) * 65535)], 1).astype('u2')); R['i'].append(tt.ravel().astype('u2'))
                ch.append(dict(m=int(mi), v0=ov, nv=len(u), i0=oi, ni=int(tt.size), o=[round(float(x), 6) for x in lo], s=sc, uo=[float(x) for x in ul], us=[float(x) for x in us], near=int(z))); ov += len(u); oi += tt.size
    save(name, dict(chunks=ch, emax=EM), **{k: np.concatenate(q) for k, q in R.items()})
def cells(V, u, tt):
    """Pieces under 16 m, so that every point sits on one shared 1/4 mm grid and neighbouring pieces leave no cracks."""
    T = u[tt]; c = np.floor(V[T].mean(1) / 11.).astype('i8') if np.ptp(V[u], axis=0).max() > 15.9 else np.zeros((len(T), 3), 'i8'); _, g = np.unique(c, axis=0, return_inverse=True); g = g.ravel(); out = []
    for k in range(g.max() + 1): w, x = np.unique(T[g == k], return_inverse=True); x = x.reshape(-1, 3); out += [(w, x)] if len(w) < 65000 else parts(w, x)
    return out
def parts(u, tt):
    o = np.argsort(np.round(tt.mean(1)), kind='stable'); out = []; n = 20000
    for i in range(0, len(tt), n): w, x = np.unique(tt[o[i:i + n]], return_inverse=True); out.append((u[w], x.reshape(-1, 3)))
    return out
if 'set' in WHAT: static('set', 'hall', 'level-1', 'hall')
if 'set' in WHAT or 'part' in WHAT:
    for wp, lv in (('strap6', 'level-1'), ('panel8', 'level-2'), ('strap4', 'level-3')): static('x.' + wp, wp, lv, wp)
if 'set' in WHAT:
    # Floor: a light map for contact shadows, 4 cm in the work area.
    x0, z0, w, d = FLOOR; nx, nz = 825, 525; X, Z = np.meshgrid(x0 + (np.arange(nx) + .5) * w / nx, z0 + (np.arange(nz) + .5) * d / nz); P = np.stack([X.ravel(), np.full(X.size, .008), Z.ravel()], 1); E = bake(P, np.tile([0., 1, 0], (len(P), 1)), 'floor', 'level-1', 64, 200).reshape(nz, nx, 3); S = cv2.GaussianBlur(E, (0, 0), 2.2); g = np.abs(cv2.GaussianBlur(E, (0, 0), 1.).mean(2) - S.mean(2)) / S.mean(2); k = np.clip(g * 18, 0, 1)[..., None]; E = E * 0 + cv2.GaussianBlur(E, (0, 0), .9) * k + S * (1 - k); np.save(f'{W}/web/floor.npy', E); im = np.clip(np.sqrt(E / 12) * 255 + .5, 0, 255).astype('u1'); cv2.imwrite(f'{W}/out/floor_e.jpg', im[..., ::-1]); save('floor', dict(rect=FLOOR, emax=12, size=[nx, nz]), e=np.concatenate([np.round(np.sqrt(np.clip(E / 12, 0, 1)) * 65535), np.full((nz, nx, 1), 65535)], 2).astype('u2'))
# ------------------------------------------------------------------ people
def simp(v, t, target, err=.004, extra=None):
    """Fewer triangles on the same points. extra: values per point that have to stay right in between, too."""
    import meshoptimizer as mo, ctypes as C
    d, i, v = np.zeros(t.size, 'u4'), t.astype('u4').ravel(), np.ascontiguousarray(v, 'f4'); n = int(target) * 3
    if extra is None: n = mo.simplify(d, i, v, target_index_count=n, target_error=err)
    else: f = mo.simplifier.lib.meshopt_simplifyWithAttributes; p, z = C.c_void_p, C.c_size_t; f.restype = z; f.argtypes = [p, p, z, p, z, z, p, z, p, z, p, z, C.c_float, C.c_uint, p]; a = np.ascontiguousarray(extra, 'f4'); w = np.full(a.shape[1], .1, 'f4'); n = f(d.ctypes.data, i.ctypes.data, len(i), v.ctypes.data, len(v), 12, a.ctypes.data, 4 * a.shape[1], w.ctypes.data, a.shape[1], None, n, err, 0, None)
    return d[:n].reshape(-1, 3).astype('i8')
KEEP = dict(boots=.2, soles=.4, laces=.5, eyelets=.25, lens=.05, bridge=.5, frame=.2, eyes=.4, gloves=.16, collar=.5, neckband=.6, belt=.4, buckle=.6, buttons=.5, skin=.72, pouch=.45, bill=.45, cap=.3, capeyelets=.3)
def rings(t, rep, n):
    """Neighbours of every vertex in turning order (at most 8), so a normal can be taken from their positions."""
    r = rep[t]; nx = {}; [nx.setdefault(a, {}).__setitem__(b, c) for q in r.tolist() for a, b, c in ((q[0], q[1], q[2]), (q[1], q[2], q[0]), (q[2], q[0], q[1]))]; out = np.zeros((n, 8), 'i8')
    for a, m in nx.items():
        ends = set(m.values()); st = next((b for b in m if b not in ends), next(iter(m))); L = [st]; b = st
        while b in m and len(L) < 24:
            b = m[b]
            if b == st: L.append(st); break
            L.append(b)
        k = len(L); L = L if k <= 8 else [L[int(round(i * (k - 1) / 7))] for i in range(8)]; out[a] = L + [L[-1]] * (8 - len(L))
    return out[rep]
def person(who):
    import pickle
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); P = [q for q in (P if isinstance(P, list) else P['parts']) if q['name'] not in ('brows', 'hair')]; A = {k: G(f'{who}.{k}') for k in ('v', 'n', 'uv', 'wi', 'ww', 'ci', 'g', 'col', 't', 'm', 'ng')}; T, M, o, pi = [], [], 0, 0; part = []
    from scipy.spatial import cKDTree; cap = [p for p in P if p['name'] == 'cap']
    vo = 0; A['v'] = np.array(A['v'])
    for p in P:
        nv = len(p['v']); h = slice(vo + nv // 2, vo + nv); vo += nv
        if p['name'] == 'collar': A['v'][h] += A['n'][h] * .0012 * np.clip(A['col'][h, :1], 0, 1)     # with fewer triangles the lining would come through at a bend
        nt = len(p['t']); t = A['t'][pi:pi + nt].astype('i8'); m = A['m'][pi:pi + nt]; k = KEEP.get(p['name'])
        if k: t = simp(A['v'], t, nt * k, extra=A['col'][:, :2] if p['name'] == 'cap' else None); m = np.full(len(t), m[0])
        if p['name'] == 'skin' and cap: d, j = cKDTree(cap[0]['v']).query(A['v'][t].reshape(-1, 3)); up = ~((d < .05) & (cap[0]['col'][j, 1] > .4)).reshape(-1, 3).all(1); t, m = t[up], m[up]     # nobody sees the scalp under a cap
        T.append(t); M.append(m); part += [p['name']] * len(t); pi += nt
    t = np.concatenate(T); m = np.concatenate(M); part = np.array(part); full = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]); t, m, part = t[full], m[full], part[full]; used = np.unique(t); mp = np.full(len(A['v']), -1); mp[used] = np.arange(len(used)); t = mp[t]; B = {k: A[k][used] for k in A if k not in ('t', 'm', 'ng')}; ng = A['ng'][used]; nv = len(used); assert nv < 65536, nv
    # Shared shading corners: cloth keeps the film's groups, skin joins texture seams.
    _, rep = np.unique(np.where(ng >= 0, ng, 10 ** 7 + np.arange(nv)), return_inverse=True); first = np.full(rep.max() + 1, -1); first[rep.ravel()[::-1]] = np.arange(nv)[::-1]; rep = first[rep.ravel()]
    key = np.concatenate([np.round(B['v'] * 20000), np.round(B['n'] * 3)], 1).astype('i8'); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); f2 = np.full(inv.max() + 1, -1); f2[inv[::-1]] = np.arange(nv)[::-1]; rep = np.where(ng >= 0, rep, f2[inv])
    _, tw, cnt = np.unique(np.sort(rep[t], 1), axis=0, return_inverse=True, return_counts=True); one = (cnt[tw.ravel()] == 1) | (ng[t] < 0).any(1); t, m, part = t[one], m[one], part[one]     # two sides of nothing, back to back, have no direction and would show black
    ring = rings(t, rep, nv)
    # Garment offsets: one list of cloth points for the whole person.
    gs = [g for g in ('shirt', 'trousers', 'vest') if os.path.exists(f'{W}/pca/{who}_{g}.basis.npz')]; Z = {g: np.load(f'{W}/pca/{who}_{g}.basis.npz') for g in gs}; base = {}; c0 = 0; ga = []
    for i, g in enumerate(('shirt', 'trousers', 'vest')):
        if g not in Z: continue
        base[i] = c0; n = len(Z[g]['mean']); ga.append(dict(name=g, start=c0, count=n)); c0 += n
    K = 48; off = np.concatenate([Z[g]['mean'] for g in gs]); C = np.concatenate([Z[g]['comps'] for g in gs], 1); sc = np.zeros((len(gs), K)); o = 0; Q = np.zeros((K, c0, 3), 'i2')
    for j, g in enumerate(gs): n = len(Z[g]['mean']); c = Z[g]['comps']; s = np.abs(c).reshape(K, -1).max(1); sc[j] = s; Q[:, o:o + n] = np.round(c / s[:, None, None] * 32767); o += n
    lo8 = np.clip(np.round(Q[14:] / 256.), -127, 127).astype('i1'); sc[:, 14:] *= 127 * 256 / 32767.
    cid = np.zeros(nv, 'u4'); trims = []
    for i in base:
        inG = B['g'] == i; cl = inG & (ng >= 0); w = np.flatnonzero(cl); cid[w] = (1 << 30) | (base[i] + B['ci'][w]); tr = np.flatnonzero(inG & (ng < 0))
        if not len(tr): continue
        full = np.flatnonzero((A['g'] == i) & (A['ng'] >= 0)); u, f = np.unique(A['ci'][full], return_index=True); d, j = cKDTree(A['v'][full[f]]).query(B['v'][tr], 12); ww = np.exp(-(d ** 2 - d[:, :1] ** 2) / (2 * .013 ** 2)); ww /= ww.sum(1, keepdims=True)
        for q, a in enumerate(tr): cid[a] = (2 << 30) | (len(trims) + q)
        trims += list((base[i] + u[j]).astype('u4') << 16 | np.round(ww * 65535).astype('u4'))
    lo, hi = B['v'].min(0), B['v'].max(0); w6 = np.round(B['ww'] / B['ww'].sum(1, keepdims=True) * 255).astype('i8'); w6[:, 0] += 255 - w6.sum(1); wi = B['wi'].astype('u4'); w6 = w6.astype('u4'); pk = lambda a: a[:, 0] | a[:, 1] << 8 | a[:, 2] << 16 | a[:, 3] << 24; bind = np.stack([pk(wi[:, :4]), pk(w6[:, :4]), pk(np.concatenate([wi[:, 4:], w6[:, 4:]], 1)), cid], 1)
    # Draw ranges by material, then a light version for shadows.
    import meshoptimizer as mo; I, dr = [], []; o = 0
    for mi in dict.fromkeys(m.tolist()):
        f = m == mi; ii = t[f].astype('u4').ravel().copy(); mo.optimize_vertex_cache(ii, ii.copy(), vertex_count=nv); dr.append(dict(m=int(mi), i0=o, ni=len(ii), parts=sorted(set(part[f])))); I.append(ii); o += len(ii)
    sh = ~np.isin(part, ['lens', 'bridge', 'lashes', 'eyelets', 'laces', 'snap', 'buttons', 'capbutton', 'buckle']); w = rep[t[sh]]; w = w[(w[:, 0] != w[:, 1]) & (w[:, 1] != w[:, 2]) & (w[:, 0] != w[:, 2])]; s2 = simp(B['v'], w, len(w) * .22, .02); uvs = np.abs(B['uv']).max(); us = max(1., float(uvs))
    # Hair: a share of the head's strands, each made wider to cover the same scalp, then a share of the loose ones and all brows, as fine as they are.
    hs = np.load(f'{W}/wear/hair_{who}.npz'); n = len(hs['p']); nb = dict(red=660, orange=660, qa=520)[who]; want = dict(red=15000, orange=16000, qa=15000)[who]; r = np.random.default_rng(1); lone = hs['lone'] > 0; mass, few = (r.permutation(np.flatnonzero(f[:n - nb])) for f in (~lone, lone)); few = few[:len(few) // 2]; pick = np.concatenate([np.sort(mass[:want]), few, np.arange(n - nb, n)]); nf = len(few) + nb
    k = hs['p'].shape[1]; pts = np.unique(np.round(np.linspace(0, k - 1, min(k, dict(red=5, orange=5, qa=10)[who]))).astype(int)); hp = hs['p'][pick][:, pts]; hn = hs['n'][pick][:, pts]; hd = hs['dark'][pick][:, pts]; rad = hs['rad'][pick] * np.where(lone[pick], 1, (len(mass) / want) ** .62); tone = hs['tone'][pick]; hl, hh = hp.reshape(-1, 3).min(0), hp.reshape(-1, 3).max(0); N8 = np.round(hn / np.maximum(1e-9, np.linalg.norm(hn, axis=2, keepdims=True)) * 127 + 128)
    so = [q['name'] for q in P].index('skin'); s0 = sum(len(q['v']) for q in P[:so]); sk = np.flatnonzero((used >= s0) & (used < s0 + len(P[so]['v']))); at = s0 + hs['root'][pick]; root = sk[cKDTree(B['v'][sk]).query(A['v'][at])[1]]
    # Where one lip lies on the other hardly any light gets in: noted in the fourth value of the skin's points.
    lip = sk[B['col'][sk, 0] > .1]; q, e = B['v'][lip], B['n'][lip]; d = np.linalg.norm(q[:, None] - q, axis=2); d[(e @ e.T > -.2) | (np.einsum('ij,ikj->ik', e, q[None] - q[:, None]) < 0)] = 1; d = np.clip((d.min(1) - .0008) / .0055, 0, 1); B['col'][lip, 3] = .08 + .92 * d * d * (3 - 2 * d)
    # Strands on the neck follow its skin when the head nods; the cap holds those at its hem.
    hb = int(G('head')[0]); loose = lambda wi, ww: 1 - (ww * (wi == hb)).sum(-1); j = np.flatnonzero(pick < len(hs['wi'])); follow = np.zeros(len(pick)); follow[j] = np.clip(loose(hs['wi'][pick[j], 0], hs['ww'][pick[j], 0]) / np.maximum(.02, loose(A['wi'][at[j]], A['ww'][at[j]])), 0, 1)
    B['col'] = np.clip(B['col'], 0, 2); save(who, dict(nv=nv, bones=73, head=int(G('head')[0]), lo=lo.tolist(), hi=hi.tolist(), uvs=us, draws=dr, garments=ga, K=K, K16=14, scale=sc.tolist(), cloth=int(c0), trims=len(trims), hair=dict(n=len(pick), k=len(pts), fine=nf, lo=hl.tolist(), hi=hh.tolist(), rad=float(rad.max()), col=dict(red=[.160, .106, .066], qa=[.104, .061, .038], orange=[.028, .020, .016])[who])), pos=np.concatenate([np.round((B['v'] - lo) / (hi - lo) * 65535), np.zeros((nv, 1))], 1).astype('u2'), nrm=np.concatenate([np.round(B['n'] * 32767), np.zeros((nv, 1))], 1).astype('i2'), uv=np.round(B['uv'] / us * 32767).astype('i2'), col=np.round(B['col'][:, :4] * 127).astype('u1'), bind=bind, ring=ring.astype('u2'), trim=np.array(trims, 'u4') if trims else np.zeros((1, 12), 'u4'), mean=off.astype('f4'), c16=Q[:14], c8=lo8, idx=np.concatenate(I).astype('u2'), sidx=s2.ravel().astype('u2'), hp=np.round((hp - hl) / (hh - hl) * 65535).astype('u2'), hn=np.concatenate([N8, np.round(np.clip(hd, 0, 1) * 255)[..., None]], 2).astype('u1'), hs=np.stack([root, np.round(rad / rad.max() * 65535), np.round(np.clip(tone / 2, 0, 1) * 65535), np.round(follow * 65535)], 1).astype('u2')); print(who, nv, 'verts', len(t), 'tris', len(s2), 'shadow tris', len(trims), 'trim points', flush=True)
if 'people' in WHAT:
    for who in ('red', 'orange', 'qa'): person(who)
# ------------------------------------------------------------------ each level: how the cloth moves, 12 times a second
if 'levels' in WHAT:
    for lv in ('level-1', 'level-2', 'level-3'):
        arr, meta = {}, {}
        for who in ('red', 'orange', 'qa'):
            for g in ('shirt', 'trousers', 'vest'):
                f = f'{W}/pca/{who}_{g}.basis.npz'
                if not os.path.exists(f) or not os.path.exists(f'{W}/take/{lv}_{who}_{g}.f32'): continue
                w = np.load(f)['W_' + lv]; w = np.concatenate([w[:1], w, w[-1:]]); w = (w[:-2] + 2 * w[1:-1] + w[2:])[::2] / 4; s = np.abs(w).max(0); q = np.round(w / s * 32767).astype('i2'); arr[f'{who}_{g}'] = np.diff(q, axis=0, prepend=0).T.astype('i2'); meta[f'{who}_{g}'] = s.tolist()
        save(lv, dict(fps=12, t0=-6, scale=meta), **arr)
# ------------------------------------------------------------------ textures and materials
if 'tex' in WHAT:
    KEY = json.load(open(f'{W}/pack/tex.json')); names, done, refs = {}, {}, {}
    def write(key, kind, size, q=88):
        """kind: rgb(a) colour, or planes (three data channels stacked in one grey picture, which survives compression)."""
        k = (key, kind, size)
        if k in done: return done[k]
        path = key.split('|')[0]
        if kind == 'height': im = cv2.imread(path, 0); assert im is not None, path
        else:
            i = next(i for i, x in KEY.items() if x == key); im = G('tex' + i)[::-1]; im = im[..., [2, 1, 0, 3]]
        h, w = im.shape[:2]; s = min(1, size / max(h, w)); im = cv2.resize(im, (max(4, round(w * s / 4) * 4), max(4, round(h * s / 4) * 4)), interpolation=cv2.INTER_AREA) if s < 1 else im; stem = os.path.splitext(os.path.basename(path))[0]; stem = os.path.basename(os.path.dirname(path)) + '_n' if stem == 'nor' else stem.removeprefix('t_'); n = f'{stem}{"" if kind == "colour" else "_d" if kind == "planes" else ""}'
        if n in names and names[n] != k: n += f'_{size}'
        names[n] = k; f = f'{OUT}/tex/{n}.webp'; meta = dict(f=n, w=im.shape[1], h=im.shape[0])
        if kind == 'planes': im = np.concatenate([im[..., 2], im[..., 1], im[..., 0]], 0); meta['planes'] = 1
        elif kind == 'height': meta['height'] = 1; q = 92
        elif im.shape[2] == 4 and (im[..., 3] == 255).all(): im = im[..., :3]
        else: meta['alpha'] = 1
        cv2.imwrite(f, im, [cv2.IMWRITE_WEBP_QUALITY, q]); done[k] = meta; return meta
    BIG = {'signs': 2048, 'floor': 1024, 'labels': 1024, 'panel_face': 2048, 'panel_text': 1024, 'strap_text': 768, 'fin': 1024, 'flag': 1024, 'door': 1024, 'screens': 1024}; out = []
    for n, r in zip(MATS, MT):
        d = dict(name=n, r=[round(float(x), 5) for x in r[:28]]); person_ = '.' in n
        for slot, j in (('base', 9), ('tile', 10), ('nh', 11), ('trough', 12), ('nor', 13), ('micro', 14)):
            if r[j] < 0: continue
            key = KEY[str(int(r[j]))]
            if slot == 'nh':
                p, dist, tx = key.split('|'); src = cv2.imread(p, 0); size = 4096 if 'skin' in p else 1024 if 'door' in p or 'floor' in p else 512; m = write(key, 'height', size, 92); d['nh'] = [m['f'], round(float(dist) / (2 * float(tx) * src.shape[1] / m['w']), 5)]; refs[m['f']] = m; continue
            if slot == 'base': m = write(key, 'colour', 2048 if n.endswith('.skin') else 1024 if person_ and n.split('.')[1] in ('shirt', 'trousers', 'vest') else 512 if person_ else 4096 if 'skin' in n else BIG.get(n, 1024), 90)
            elif slot in ('nor', 'micro'): m = write(key, 'planes', 2048 if n.endswith('.skin') else 1024 if slot == 'nor' else 512, 88)
            elif slot == 'trough': m = write(key, 'planes', 2048, 80)
            else: m = write(key, 'planes', 1024 if n in ('floor',) else 512, 85)
            d[slot] = m['f']; refs[m['f']] = m
        out.append(d)
    keep = {f'{k}.webp' for k in refs}; [os.remove(f'{OUT}/tex/{f}') for f in os.listdir(OUT + '/tex') if f not in keep]
    agx = np.fromfile(f'{W}/film/agx.f32', 'f4'); a8 = np.clip(np.round(agx * 255), 0, 255).astype('u1').reshape(-1, 3); Z = np.load(f'{W}/set/props.npz'); json.dump(dict(mats=out, tex={k: {a: b for a, b in m.items() if a != 'f'} for k, m in refs.items()}), open(f'{OUT}/materials.json', 'w'), separators=(',', ':')); print(len(refs), 'textures', sum(os.path.getsize(f'{OUT}/tex/{f}') for f in keep) / 1e6, 'MB')
    # Tools and parts, with how enclosed each point is.
    subprocess.run([f'{W}/film/bake', W, 'level-1', 'props=1', f'to={W}/pack/props_ao.bin'], check=True, stderr=subprocess.DEVNULL); ao = {}; b = np.fromfile(f'{W}/pack/props_ao.bin', 'i4'); f4 = b.view('f4'); o = 0
    for p in PROPS: n = b[o]; ao[p] = f4[o + 1:o + 1 + n]; o += 1 + n
    V = {k: [] for k in ('pos', 'nrm', 'uv', 'c', 'idx')}; P = []; ov = oi = 0
    for p in PROPS:
        v, n, uv, c, t, m = (G(f'p.{p}.{k}') for k in ('v', 'n', 'uv', 'c', 't', 'm')); dr = []; L_ = []
        for mi in dict.fromkeys(m.tolist()): f = t[m == mi]; dr.append([int(mi), oi + sum(map(len, L_)) * 3, int(f.size)]); L_.append(f)
        sh = simp(v, np.concatenate(L_), max(60, len(t) * .25), .02) if len(t) > 400 else np.concatenate(L_); V['pos'].append(v); V['nrm'].append(np.round(n * 32767).astype('i2')); V['uv'].append(uv); V['c'].append(np.round(np.clip(np.stack([c.reshape(len(v)) / 2, ao[p]], 1), 0, 1) * 255).astype('u1')); V['idx'] += [np.concatenate(L_).ravel().astype('u2'), sh.ravel().astype('u2')]; n_ = sum(map(len, L_)) * 3; P.append(dict(name=p, v0=ov, nv=len(v), draws=dr, s0=oi + n_, sn=int(sh.size), lo=v.min(0).tolist(), hi=v.max(0).tolist())); ov += len(v); oi += n_ + sh.size
    save('props', dict(props=P, agx=48), **{k: np.concatenate(q).astype('f4') if k in ('pos', 'uv') else np.concatenate(q) for k, q in V.items()}, agx=a8)
# ------------------------------------------------------------------ light in the air: harmonics on a grid
if 'probes' in WHAT:
    lo, st, n = np.array([-31., .12, -1.2]), np.array([.7, .5, .6]), (46, 9, 28); g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * st[i] for i in range(3)], indexing='ij'), -1).reshape(-1, 3).astype('f4'); g.tofile(f'{W}/web/pr.in'); subprocess.run([f'{W}/film/bake', W, 'level-1', f'probes={W}/web/pr.in', f'to={W}/web/pr.out', 'rays=512'], check=True, stderr=subprocess.DEVNULL); a = np.fromfile(f'{W}/web/pr.out', 'f4').reshape(*n, 28); bad = a[..., 27] > .12; sh = a[..., :27].copy(); w = (~bad).astype('f4'); sh[bad] = 0
    for _ in range(12):   # points inside things borrow from their neighbours
        if (w > 0).all(): break
        s = np.zeros_like(sh); c = np.zeros_like(w)
        for ax in range(3):
            for d in (-1, 1): r = np.roll(sh * w[..., None], d, ax); q = np.roll(w, d, ax); sl = [slice(None)] * 3; sl[ax] = 0 if d == 1 else -1; r[tuple(sl)] = 0; q[tuple(sl)] = 0; s += r; c += q
        f = (w == 0) & (c > 0); sh[f] = s[f] / c[f][:, None]; w[f] = 1
    sc = np.abs(sh).reshape(-1, 27).max(0); print('probes', len(g), 'inside', int(bad.sum()), 'up light', np.round(np.percentile(sh[..., 0], (5, 50, 95)), 2)); save('light', dict(lo=lo.tolist(), step=st.tolist(), n=list(n), scale=sc.tolist()), sh=np.round(sh / sc * 32767).astype('i2'))
# ------------------------------------------------------------------ what shiny things reflect: three panoramas, blurred in steps
if 'env' in WHAT:
    from numba import njit, prange
    @njit(parallel=True, fastmath=True)
    def blur(src, N, rough, K):
        H, Wd = src[0].shape[:2]; out = np.zeros((N, N, 3), np.float32); a = max(1e-3, rough * rough)
        for y in prange(N):
            for x in range(N):
                u, w = (x + .5) / N * 2 - 1, (y + .5) / N * 2 - 1; ny = 1 - abs(u) - abs(w); nx, nz = u, w
                if ny < 0: nx, nz = (1 - abs(w)) * (1 if u >= 0 else -1), (1 - abs(u)) * (1 if w >= 0 else -1)
                l = 1 / np.sqrt(nx * nx + ny * ny + nz * nz); nx *= l; ny *= l; nz *= l
                if abs(ny) < .9: tx, ty, tz = nz, 0., -nx
                else: tx, ty, tz = 0., -nz, ny
                l = 1 / np.sqrt(tx * tx + ty * ty + tz * tz); tx *= l; ty *= l; tz *= l; bx, by, bz = ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx; s0 = s1 = s2 = sw = 0.
                for k in range(K):
                    q = (k + .5) / K; ph = 2 * np.pi * ((k * .61803399) % 1); c = np.sqrt((1 - q) / (1 + (a * a - 1) * q)); s = np.sqrt(1 - c * c); hx, hy = s * np.cos(ph), s * np.sin(ph); lx, ly, lz = 2 * c * hx, 2 * c * hy, 2 * c * c - 1
                    if lz <= 0: continue
                    dx, dy, dz = tx * lx + bx * ly + nx * lz, ty * lx + by * ly + ny * lz, tz * lx + bz * ly + nz * lz; d = (a * a) / (np.pi * ((c * c) * (a * a - 1) + 1) ** 2); omS = 4 / (K * d + 1e-6); omP = 2 * np.pi * np.pi / (Wd * H); lod = max(0., min(len(src) - 1., .5 * np.log2(omS / omP) + .5)); L = int(lod); S = src[L]; h, wd = S.shape[:2]; fu = ((np.arctan2(dx, -dz) / (2 * np.pi) + .5) % 1) * wd - .5; fv = np.arccos(max(-1., min(1., dy))) / np.pi * h - .5; i0, j0 = int(np.floor(fu)), int(np.floor(fv)); fa, fb = fu - i0, fv - j0
                    for (di, dj, ww) in ((0, 0, (1 - fa) * (1 - fb)), (1, 0, fa * (1 - fb)), (0, 1, (1 - fa) * fb), (1, 1, fa * fb)): p = S[min(h - 1, max(0, j0 + dj)), (i0 + di) % wd]; g = ww * lz; s0 += p[0] * g; s1 += p[1] * g; s2 += p[2] * g; sw += g
                out[y, x, 0], out[y, x, 1], out[y, x, 2] = s0 / sw, s1 / sw, s2 / sw
        return out
    def rgb9e5(c): c = np.clip(c, 0, 60000.); m = c.max(-1); e = np.maximum(-16, np.floor(np.log2(np.maximum(m, 1e-9)))) + 1 + 15; dn = 2. ** (e - 15 - 9); f = np.round(m / dn) == 512; e = np.where(f, e + 1, e); dn = np.where(f, dn * 2, dn); r = np.round(c / dn[..., None]).astype('u4'); return r[..., 0] | r[..., 1] << 9 | r[..., 2] << 18 | e.astype('u4') << 27
    arr, meta = {}, []
    for n in ('stand', 'kiosk', 'desk'):
        q = np.fromfile(f'{W}/webenv/plates/env_{n}.bin', 'f4'); w, h = int(q[0]), int(q[1]); im = np.minimum(q[16:].reshape(h, w, 3), 60); mips = [im.astype('f4')]
        while mips[-1].shape[0] > 8: x = mips[-1]; mips.append(((x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]) / 4).astype('f4'))
        from numba.typed import List; tl = List(); [tl.append(np.ascontiguousarray(x)) for x in mips]; lv = [blur(tl, 512 >> i, max(.03, (i / 5) ** (1 / .7)), 24 if i == 0 else 160) for i in range(6)]; arr[n] = np.concatenate([rgb9e5(x).ravel() for x in lv]).astype('u4')
        th = (np.arange(h) + .5) / h * np.pi; ph = ((np.arange(w) + .5) / w - .5) * 2 * np.pi; T_, F_ = np.meshgrid(th, ph, indexing='ij'); dx, dy, dz = np.sin(T_) * np.sin(F_), np.cos(T_), -np.sin(T_) * np.cos(F_); Y = np.stack([0 * dx + .282095, .488603 * dy, .488603 * dz, .488603 * dx, 1.092548 * dx * dy, 1.092548 * dy * dz, .315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, .546274 * (dx * dx - dy * dy)]); om = np.sin(T_) * (np.pi / h) * (2 * np.pi / w); meta.append(dict(name=n, pos=[float(x) for x in q[2:5]], sh=np.einsum('khw,hwc,hw->kc', Y, im, om).round(5).tolist())); print(n, 'mean', im.mean((0, 1)).round(3))
    save('env', dict(size=512, levels=6, probes=meta), **arr)

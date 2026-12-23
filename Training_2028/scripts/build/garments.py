"""Cut garments for one person from their body's distance field.

    python garments.py red /opt/work/people /opt/work/cloth

Each garment is an open surface with real ease (fabric that is larger than the body), a triangle
size fine enough to fold, flattened pattern panels, and the scalar fields that the texture step
uses to place seams, hems, pockets and stitching. drape.c then lets it fall onto the moving body.
"""
import sys, os, numpy as np, igl
sys.path.insert(0, os.path.dirname(__file__))
from clothlib import *

who, people, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
B = Body(f'{people}/{who}.npz')
H = {b: B.head(b) for b in B.bones}
arm = B.group('upperarm', 'lowerarm', 'wrist', 'finger')
shoulder = B.group('clavicle', 'shoulder')
head = B.group('head', 'jaw', 'neck', 'eye', 'orbicularis')
leg = {s: sum(B.w[:, B.bi[b + s]] for b in ('upperleg01.', 'upperleg02.', 'lowerleg01.', 'lowerleg02.', 'foot.', 'toe1-1.')) for s in 'LR'}
waist = H['spine05'][1] + 0.075       # belt line
hipY = H['upperleg01.L'][1]
STYLE = {
    'red': dict(shirt='work', sleeve=0.985, neck=0.010, tuck=True),
    'orange': dict(shirt='tee', sleeve=0.47, neck=0.003, tuck=False),
    'qa': dict(shirt='polo', sleeve=0.985, neck=0.006, tuck=True),
}[who]

def along(P, a, b):
    """0..1 position of P along the segment a-b (unclamped)."""
    d = b - a; return ((P - a) @ d) / (d @ d)

def arm_station(P, s):
    """Arc position down the arm: 0 shoulder, 1 elbow, 2 wrist."""
    S, E, W = H['upperarm01.' + s], H['lowerarm01.' + s], H['wrist.' + s]
    u, v = along(P, S, E), along(P, E, W)
    bis = (E - S) / np.linalg.norm(E - S) + (W - E) / np.linalg.norm(W - E)
    return np.where((P - E) @ bis < 0, np.minimum(u, 1), 1 + np.maximum(v, 0))

def weights(v, t, drop=(), iters=12):
    S, I, C = B.closest(v); w = np.stack([B.at(I, C, B.w[:, k]) for k in range(B.w.shape[1])], 1)
    for b in drop:
        for i, n in enumerate(B.bones):
            if n.startswith(b[0]): w[:, B.bi[b[1].replace('*', n[-1])]] += w[:, i]; w[:, i] = 0
    w = diffuse(t, w, iters); w /= w.sum(1, keepdims=True)
    return w, S

def shirt(kind):
    y0, y1 = (waist - 0.045 if STYLE['tuck'] else waist - 0.155), H['neck02'][1] + 0.04
    x = max(abs(H['wrist.L'][0]), abs(H['wrist.R'][0])) + 0.1
    lo, hi = [-x, y0 - 0.06, B.v[:, 2].min() - 0.09], [x, y1 + 0.03, H['wrist.L'][2] + 0.14]
    S, I, C, P = B.grid(np.array(lo), np.array(hi))
    a = B.at(I, C, arm); hd = B.at(I, C, head)
    st = np.where(C[:, 0] > 0, arm_station(C, 'L'), arm_station(C, 'R'))
    y = C[:, 1]
    chest = H['spine02'][1]
    torso = 0.011 + 0.015 * smoothstep(-y, -(H['clavicle.L'][1] + 0.0), -chest) + 0.010 * smoothstep(-y, -chest, -(waist + 0.16))
    if STYLE['tuck']: torso *= 1 - 0.72 * smoothstep(-y, -(waist + 0.075), -(waist + 0.002)); torso = np.maximum(torso, 0.0085)
    else: torso += 0.006 * smoothstep(-y, -(waist + 0.05), -(waist - 0.1))
    if kind == 'tee': sl = 0.010 + 0.012 * smoothstep(st, 0.1, 0.7)
    else: sl = 0.011 + 0.009 * smoothstep(st, 0.15, 0.6) + 0.003 * smoothstep(st, 0.8, 1.2) - 0.0145 * smoothstep(st, 1.55, 1.93)
    if kind == 'polo': torso *= 0.72; sl *= 0.66
    ease = torso * (1 - a) + sl * a
    f = S.ravel() - ease
    f = np.where(hd > 0.5, np.maximum(f, S.ravel() - STYLE['neck']), f)
    f = f.reshape(S.shape)
    f = close_field(f, 0.035 if kind != 'polo' else 0.025, B.h)
    f = ndi.gaussian_filter(f, 2.0)
    v, t = isosurface(f, B.lo, B.h)
    Sv, Iv, Cv = B.closest(v)
    av = B.at(Iv, Cv, arm); sv = np.where(v[:, 0] > 0, arm_station(v, 'L'), arm_station(v, 'R'))
    cuff = STYLE['sleeve'] * 2
    c = v[:, 1] - y0
    c = np.minimum(c, np.where(diffuse(t, av, 6) > 0.5, (cuff - sv) * 0.26, 1))
    # The collar seam follows the root of the neck, a little lower in front.
    nb, nf = H['neck01'][1] - 0.012, H['clavicle.L'][1] + (0.012 if kind != 'tee' else 0.002)
    zb, zf = H['neck01'][2] - 0.075, H['neck01'][2] + 0.055
    nk = diffuse(t, B.at(Iv, Cv, B.group('neck', 'head', 'jaw')), 25)
    dip = {'work': 0.34, 'polo': 0.32, 'tee': 0.35}[kind]; rim = {'work': 0.66, 'polo': 0.64, 'tee': 0.69}[kind]
    c = np.minimum(c, (rim - dip * smoothstep(v[:, 2], zb + 0.03, zf) - nk) * 0.12)
    v, t = clip(v, t, c); v, t = largest(v, t)
    v = smooth_loops(v, t, 12)
    v, t = remesh(v, t, 0.0098)
    v = smooth_loops(v, t, 4); t = outward(v, t)
    # The neck seam lies on the skin. The field above bridges the hollow between neck and shoulder.
    near = loop_distance(v, t, H['neck01']); Sn, _, Cn = B.closest(v); k = (1 - smoothstep(near, 0.012, 0.075))[:, None]
    d = v - Cn; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6); lie = Cn + d * np.minimum(np.linalg.norm(v - Cn, axis=1), STYLE['neck'] + 0.12 * near)[:, None]
    v = v + (lie - v) * k; v = v + (diffuse(t, v, 3) - v) * smoothstep(near, 0.004, 0.02)[:, None] * k; v = smooth_loops(v, t, 10)
    w, S = weights(v, t, drop=[('wrist', 'lowerarm02.*'), ('finger', 'lowerarm02.*'), ('neck', 'spine01'), ('head', 'spine01'), ('jaw', 'spine01'), ('upperleg', 'root')])
    # --- pattern panels -------------------------------------------------------------------------
    aw = w[:, [i for i, b in enumerate(B.bones) if b.startswith(('upperarm', 'lowerarm'))]].sum(1)
    st = np.where(v[:, 0] > 0, arm_station(v, 'L'), arm_station(v, 'R'))
    S0 = {s: H['upperarm01.' + s] for s in 'LR'}
    # Armhole: a vertical ring just inside the deltoid.
    sx = np.abs(v[:, 0]); ah = H['upperarm01.L'][0] - 0.012 + 0.10 * np.maximum(0, (H['upperarm01.L'][1] - 0.02 - v[:, 1]))
    armhole = sx - ah
    # Side seam (torso) and sleeve underseam: signed front/back field.
    mid = H['spine03'][2] + 0.01
    side = v[:, 2] - mid - 0.012
    shoulder_line = v[:, 2] - (H['upperarm01.L'][2] - 0.006)
    topness = smoothstep(v[:, 1], H['spine01'][1] + 0.05, H['clavicle.L'][1] - 0.02)
    side = side * (1 - topness) + shoulder_line * topness
    F = dict(armhole=armhole, side=side, station=st, hem=v[:, 1] - y0, neck=loop_distance(v, t, H['neck01']), ease=S)
    lab = np.zeros(len(t), 'i4'); m = lambda q: q[t].mean(1)
    lab[(m(armhole) <= 0) & (m(side) > 0)] = 0
    lab[(m(armhole) <= 0) & (m(side) <= 0)] = 1
    lab[(m(armhole) > 0) & (v[t][:, :, 0].mean(1) > 0)] = 2
    lab[(m(armhole) > 0) & (v[t][:, :, 0].mean(1) < 0)] = 3
    # A sleeve opens along its underside.
    und = {}
    for k, s in ((2, 'L'), (3, 'R')):
        E, W = H['lowerarm01.' + s], H['wrist.' + s]
        ax1 = E - S0[s]; ax2 = W - E
        nrm = np.cross(ax1, ax2); nrm /= np.linalg.norm(nrm)  # hinge axis of the elbow
        und[k] = nrm
    return dict(v=v, t=t, w=w, lab=lab, F=F, und=und, kind=kind)

def vest():
    y0, y1 = waist - 0.125, H['neck02'][1] + 0.02
    lo, hi = [-0.4, y0 - 0.06, B.v[:, 2].min() - 0.1], [0.4, y1 + 0.03, 0.3]
    S, I, C, P = B.grid(np.array(lo), np.array(hi))
    a = B.at(I, C, arm); y = P[:, 1]
    # One size: it hangs straight from the chest to the hips instead of following the waist.
    ys = y.reshape(S.shape)[0, :, 0]; i0, i1 = np.searchsorted(ys, y0), np.searchsorted(ys, H['spine02'][1]); D = S.copy(); u = np.clip((ys - ys[i0]) / (ys[i1] - ys[i0]), 0, 1)
    for j in range(i0, i1): D[:, j] = np.minimum(S[:, j], S[:, i0] * (1 - u[j]) + S[:, i1] * u[j])
    D[:, :i0] = np.minimum(D[:, :i0], S[:, [i0]] + .004); e = 0.019 + 0.012 * smoothstep(-y, -(H['clavicle.L'][1] - 0.03), -(H['spine03'][1])) - 0.007 * smoothstep(-y, -waist, -y0)
    f = np.where(a > 0.6, S.ravel() + 0.01, D.ravel() - e).reshape(S.shape)
    f = close_field(f, 0.045, B.h); f = ndi.gaussian_filter(f, 2.4)
    v, t = isosurface(f, B.lo, B.h)
    sx = np.abs(v[:, 0]); ax = H['upperarm01.L'][0]; ay = H['upperarm01.L'][1]
    # Deep armholes, V neck in front, round neck behind.
    drop = np.clip((ay + 0.03 - v[:, 1]) / 0.21, 0, 1.4)
    c = np.minimum(v[:, 1] - y0, ax - 0.022 + 0.05 * smoothstep(drop, 0.45, 1.0) + 0.2 * np.maximum(drop - 1.0, 0) - sx)
    nx = H['neck01']; back = v[:, 2] < nx[2] - 0.02
    r = np.hypot(sx * 1.0, np.maximum(0, v[:, 1] - (nx[1] - 0.055)) * 0 + (v[:, 1] - nx[1]) * 0.0)
    vneck = sx - np.clip((v[:, 1] - (nx[1] - 0.25)) * 0.42, -0.02, 0.088)
    bneck = np.maximum(sx - 0.088, (nx[1] + 0.012) - v[:, 1])
    c = np.minimum(c, np.where(v[:, 2] > nx[2] - 0.01, vneck, bneck))
    v, t = clip(v, t, c); v, t = largest(v, t); v = smooth_loops(v, t, 10); v, t = remesh(v, t, 0.0112); v = smooth_loops(v, t, 5); t = outward(v, t)
    w, S = weights(v, t, drop=[('neck', 'spine01'), ('head', 'spine01'), ('jaw', 'spine01'), ('upperarm', 'shoulder01.*'), ('lowerarm', 'shoulder01.*'), ('upperleg', 'root')], iters=20)
    mid = H['spine03'][2] + 0.005; top = smoothstep(v[:, 1], H['spine01'][1] + 0.05, H['clavicle.L'][1] - 0.02)
    side = (v[:, 2] - mid) * (1 - top) + (v[:, 2] - H['upperarm01.L'][2] + 0.004) * top
    lab = np.where(side[t].mean(1) > 0, 0, 1).astype('i4')
    e0 = loop_distance(v, t, None)
    F = dict(side=side, hem=v[:, 1] - y0, edge=e0, x=v[:, 0], y=v[:, 1], ease=S)
    return dict(v=v, t=t, w=w, lab=lab, F=F, kind='vest')

def outward(v, t):
    S, I, C = B.closest(v); return t if (normals(v, t) * (v - C)).sum(1).mean() > 0 else t[:, ::-1].copy()

def smooth_loops(v, t, n):
    v = v.copy()
    for L in loops(t):
        if len(L) < 12: continue
        for _ in range(n): v[L] = v[L] * 0.5 + 0.25 * (np.roll(v[L], 1, 0) + np.roll(v[L], -1, 0))
    return v

def loop_distance(v, t, near):
    """Distance over the cloth from the boundary loop closest to a point."""
    from scipy.sparse.csgraph import dijkstra
    L = np.concatenate(loops(t)) if near is None else min((l for l in loops(t) if len(l) > 20), key=lambda l: np.linalg.norm(v[l].mean(0) - near))
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]); d = np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1)
    A = sp.coo_matrix((d, (e[:, 0], e[:, 1])), (len(v), len(v))).tocsr()
    return dijkstra(A.maximum(A.T), indices=L, min_only=True)

def plane_field(v, nb, nf, zb, zf):
    return -((v[:, 1] - nb) * (zf - zb) - (v[:, 2] - zb) * (nf - nb)) / np.hypot(zf - zb, nf - nb)

def trousers():
    y0, y1 = 0.035, waist
    lo, hi = [-0.42, -0.05, B.v[:, 2].min() - 0.09], [0.42, y1 + 0.08, 0.26]
    S, I, C, P = B.grid(np.array(lo), np.array(hi))
    a = B.at(I, C, arm); y = P[:, 1]
    knee = H['lowerleg01.L'][1]; ank = H['foot.L'][1]
    e = 0.007 + 0.008 * smoothstep(-y, -(waist - 0.02), -(hipY - 0.02)) + 0.010 * smoothstep(-y, -hipY, -(knee + 0.12))
    e += 0.006 * smoothstep(-y, -(ank + 0.24), -(ank + 0.10))
    if who == 'qa': e *= 0.86
    f = np.where(a > 0.5, 0.05, S.ravel() - e)
    # Below the ankle the leg opening keeps falling straight as a tube around the boot.
    f = f.reshape(S.shape)
    f = close_field(f, 0.018, B.h)
    f = ndi.gaussian_filter(f, 2.0)
    v, t = isosurface(f, B.lo, B.h)
    # Shape the leg opening: drop everything of the foot in front of the shin tube.
    c = np.minimum(y1 - v[:, 1] + 0.10 * np.clip(v[:, 2] - 0.02, -0.1, 0.1) * -1, 1)
    v2, t2 = clip(v, t, np.minimum(c, v[:, 1] - (ank + 0.055)))
    v2, t2 = largest(v2, t2)
    v2, t2 = remesh(v2, t2, 0.0108)
    # Extend the hems by sweeping the bottom loops down (a break over the boot).
    v2, t2 = extend(v2, t2, [L for L in loops(t2) if v2[L][:, 1].mean() < 0.3], 0.090, 8)
    v2, t2 = remesh(v2, t2, 0.0108, 5)
    t2 = outward(v2, t2)
    w, S = weights(v2, t2, drop=[('foot', 'lowerleg02.*'), ('toe', 'lowerleg02.*'), ('spine04', 'spine05'), ('spine03', 'spine05')], iters=14)
    x = v2[:, 0]; hipz = H['upperleg01.L'][2]
    lx = np.where(x > 0, H['upperleg01.L'][0], H['upperleg01.R'][0]); kx = np.where(x > 0, H['lowerleg01.L'][0], H['lowerleg01.R'][0]); fx = np.where(x > 0, H['foot.L'][0], H['foot.R'][0])
    kz = H['lowerleg01.L'][2]; fz = H['foot.L'][2]
    u = np.clip((hipY - v2[:, 1]) / (hipY - knee), 0, 1); q = np.clip((knee - v2[:, 1]) / (knee - ank), 0, 1)
    cz = np.where(v2[:, 1] > knee, hipz + (kz - hipz) * u, kz + (fz - kz) * q) - 0.002
    F = dict(side=v2[:, 2] - cz, hem=v2[:, 1] - v2[:, 1].min(), waist=y1 - v2[:, 1], center=x, ease=S,
             outer=np.abs(x) - np.abs(np.where(v2[:, 1] > knee, lx + (kx - lx) * u, kx + (fx - kx) * q)))
    m = lambda z: z[t2].mean(1)
    lab = np.where(m(x) > 0, 0, 1) + np.where(m(F['side']) > 0, 0, 2)
    return dict(v=v2, t=t2, w=w, lab=lab.astype('i4'), F=F, kind='trousers')

def extend(v, t, Ls, drop, n):
    for L in Ls:
        c = v[L].mean(0); ring = v[L]; base = L
        for k in range(1, n + 1):
            u = k / n; p = ring.copy(); p[:, 1] -= drop * u + (ring[:, 1] - c[1]) * u
            r = p[:, [0, 2]] - c[[0, 2]]; p[:, [0, 2]] = c[[0, 2]] + r * (1 + 0.025 * u)
            i = np.arange(len(L)) + len(v); v = np.concatenate([v, p])
            a, b = base, np.roll(base, -1); d, e = i, np.roll(i, -1)
            t = np.concatenate([t, np.stack([b, a, d], 1), np.stack([b, d, e], 1)]).astype('i4'); base = i
    return v, t

def fix_labels(t, lab, n):
    """Absorb stray label islands so every panel is one piece."""
    TT = igl.triangle_triangle_adjacency(t); TT = TT[0] if isinstance(TT, tuple) else TT
    for _ in range(6):
        for k in range(n):
            ids = np.flatnonzero(lab == k)
            if not len(ids): continue
            seen = {}; comps = []
            S = set(ids.tolist())
            while S:
                q = [S.pop()]; comp = [q[0]]
                while q:
                    f = q.pop()
                    for g in TT[f]:
                        if g in S: S.remove(g); q.append(g); comp.append(g)
                comps.append(comp)
            comps.sort(key=len)
            for comp in comps[:-1]:
                nb = [lab[g] for f in comp for g in TT[f] if g >= 0 and lab[g] != k]
                if nb: lab[comp] = np.bincount(nb).argmax()
    return lab

def panels(G, up):
    """Flatten the panels, pack them in one square, and split vertices along panel edges."""
    v, t = G['v'], G['t']; lab = fix_labels(t, G['lab'].copy(), G['lab'].max() + 1); G['lab'] = lab
    parts = []
    for k in range(lab.max() + 1):
        f = np.flatnonzero(lab == k); used, inv = np.unique(t[f], return_inverse=True); tt = inv.reshape(-1, 3).astype('i4')
        vv = v[used]
        if k in G.get('und', {}):  # cut the sleeve tube open on its underside
            vv, tt, src = slit(vv, tt, G, used, k); used = used[src]
        uv = flatten(vv, tt); uv = orient(uv, tt, up(k, vv)); uv -= uv.min(0)
        parts.append((k, f, used, tt, uv))
        A3 = igl.doublearea(vv, tt).sum(); e = np.linalg.norm(uv[tt[:, 1]] - uv[tt[:, 0]], axis=1); e3 = np.linalg.norm(vv[tt[:, 1]] - vv[tt[:, 0]], axis=1)
        print(f'  panel {k}: {len(used)} verts, size {uv.max(0).round(3)}, stretch {np.percentile(e / e3, [2, 50, 98]).round(3)}')
    # shelf packing
    gap = 0.012; best = None
    for W in np.arange(0.6, 2.4, 0.02):
        x = yy = row = 0; pos = []; ok = True
        for p in sorted(range(len(parts)), key=lambda q: -parts[q][4][:, 1].max()):
            s = parts[p][4].max(0) + gap
            if s[0] > W: ok = False; break
            if x + s[0] > W: x, yy, row = 0, yy + row, 0
            pos.append((p, x + gap / 2, yy + gap / 2)); x += s[0]; row = max(row, s[1])
        if ok and (best is None or max(W, yy + row) < best[0]): best = (max(W, yy + row), pos)
    size, pos = best; pos = {p: (x, y) for p, x, y in pos}
    src, uvs, tris, off = [], [], [], 0
    order = []
    for p, (k, f, used, tt, uv) in enumerate(parts):
        src.append(used); uvs.append((uv + pos[p]) / size); tris.append(tt + off); off += len(used); order.append(f)
    G['src'] = np.concatenate(src); G['uv'] = np.concatenate(uvs); G['rt'] = np.concatenate(tris).astype('i4'); G['size'] = size
    G['rlab'] = np.concatenate([np.full(len(x), parts[i][0]) for i, x in enumerate(src)])
    print(f'  atlas {size:.3f} m, sim {len(v)} verts {len(t)} tris, render {off} verts')

def slit(vv, tt, G, used, k):
    """Open a tube along the path that stays closest to the underside of the arm."""
    from scipy.sparse.csgraph import dijkstra
    s = 'L' if k == 2 else 'R'
    S, E, W = H['upperarm01.' + s], H['lowerarm01.' + s], H['wrist.' + s]
    st = arm_station(vv, s); u = np.clip(st, 0, 1)[:, None]; q = np.clip(st - 1, 0, 1.2)[:, None]
    axis = np.where(st[:, None] < 1, S + (E - S) * u, E + (W - E) * q)
    r = vv - axis; r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-9)
    down = np.array([-0.55 * np.sign(E[0]), -0.8, -0.25]); down /= np.linalg.norm(down)
    cost = 1.02 - r @ down
    e = np.concatenate([tt[:, [0, 1]], tt[:, [1, 2]], tt[:, [2, 0]]])
    L = np.linalg.norm(vv[e[:, 0]] - vv[e[:, 1]], axis=1) * (0.02 + (cost[e[:, 0]] + cost[e[:, 1]]) ** 2)
    A = sp.coo_matrix((L, (e[:, 0], e[:, 1])), (len(vv), len(vv))).tocsr()
    bl = loops(tt); top = min(bl[:2], key=lambda b: st[b].mean()); bot = max(bl[:2], key=lambda b: st[b].mean())
    a = top[np.argmin(cost[top])]; b = bot[np.argmin(cost[bot])]
    D, pred = dijkstra(A + A.T, indices=a, return_predecessors=True)
    path = [b]
    while path[-1] != a: path.append(pred[path[-1]])
    path = np.array(path[::-1])
    # Duplicate the path vertices for the triangles on its left side.
    nxt = {path[i]: path[i + 1] for i in range(len(path) - 1)}; onp = set(path.tolist())
    left = set(); edge = {}
    for f, tri in enumerate(tt):
        for i in range(3): edge[(tri[i], tri[(i + 1) % 3])] = f
    for i in range(len(path) - 1):
        f = edge.get((path[i], path[i + 1]))
        if f is not None: left.add(f)
    cut = {(path[i], path[i + 1]) for i in range(len(path) - 1)} | {(path[i + 1], path[i]) for i in range(len(path) - 1)}
    grow = list(left)
    while grow:  # fan around each path vertex without crossing the cut
        f = grow.pop(); tri = tt[f]
        for i in range(3):
            p, q = tri[i], tri[(i + 1) % 3]
            if (p, q) in cut or not (p in onp or q in onp): continue
            g = edge.get((q, p))
            if g is not None and g not in left and any(x in onp for x in tt[g]): left.add(g); grow.append(g)
    dup = {p: len(vv) + i for i, p in enumerate(path)}
    t2 = tt.copy()
    for f in left:
        for i in range(3):
            if t2[f, i] in dup: t2[f, i] = dup[t2[f, i]]
    G.setdefault('under', []).append(used[path])
    allv = np.concatenate([vv, vv[path]]); src = np.concatenate([np.arange(len(vv)), path])
    keep, inv = np.unique(t2, return_inverse=True)   # a path that runs along the armhole needs no twin there
    return allv[keep], inv.reshape(-1, 3).astype('i4'), src[keep]

def save(name, G):
    F = {('F_' + k): v.astype('f4') for k, v in G['F'].items()}
    np.savez_compressed(f'{out}/{who}_{name}.npz', v=G['v'].astype('f4'), t=G['t'], w=G['w'].astype('f4'), src=G['src'], uv=G['uv'].astype('f4'), rt=G['rt'], size=G['size'], rlab=G['rlab'],
        under=np.concatenate(G['under']) if 'under' in G else np.zeros(0, 'i4'), kind=G['kind'], **F)

if __name__ == '__main__':
    only = sys.argv[4].split(',') if len(sys.argv) > 4 else ['shirt', 'trousers'] + (['vest'] if who == 'qa' else [])
    if 'shirt' in only:
        print(who, 'shirt'); G = shirt(STYLE['shirt']); G['src0'] = None
        def up(k, vv):
            if k < 2: return vv[:, 1]
            return -arm_station(vv, 'L' if k == 2 else 'R')
        panels(G, up); save('shirt', G)
    if 'trousers' in only:
        print(who, 'trousers'); G = trousers(); panels(G, lambda k, vv: vv[:, 1]); save('trousers', G)
    if 'vest' in only:
        print(who, 'vest'); G = vest(); panels(G, lambda k, vv: vv[:, 1]); save('vest', G)

"""The part of the airframe a study works on: splice strap or access panel opening, in world space."""
import numpy as np
YC, RF = 3.9, 2.9; CY = dict(strap6=2.86, strap4=2.86, panel8=2.98, panel8f=2.98, lid=2.98); CX = -14.6
HOLES = [(.36, .24), (.43, 0), (.36, -.24), (0, -.24), (0, .24), (-.36, .24), (-.36, -.24), (-.43, 0)]      # the screws of the access panel in the order in which they go in, from its middle: along x and up the arc
SKIN = (-20.2, -9.6, 60, 5.45, 1.25, 50)     # the sheet of skin with the job on it: from, to and corners along x, then the same in height along the arc
def squares(x=.60, y=.46):
    """Lines of that sheet round the access panel, as far out as the skin is drawn finer there: distances from the middle of the panel, along x and up the arc."""
    a, b = (np.arccos((q - YC) / RF) for q in SKIN[3:5]); L = np.linspace(*SKIN[:3]) - CX, ((np.arccos((CY['panel8'] - YC) / RF) - np.linspace(a, b, SKIN[5])) * RF)[::-1]; return [q[np.searchsorted(q, -r) - 1:np.searchsorted(q, r) + 1] for q, r in zip(L, (x, y))]
def extras(D, wp):
    """What stands on the skin for a study: a strap, the opening for the access panel (panel8), that opening with the panel in place (panel8f), or with its first screws in as well (panel8f4)."""
    Z = np.load(f'{D}/props.npz'); wp, k = wp[:7], int(wp[7:] or 0); up = np.arcsin((CY[wp] - YC) / RF); A = []
    put = dict(panel8=[('opening',)], panel8f=[('opening',), ('panel', .0015)] + [('screw', .0015, *c, 2.4 * i) for i, c in enumerate(HOLES[:k])]).get(wp, [(wp,)])
    for q in put:
        z, out, x, y, turn = (*q, 0, 0, 0, 0)[:5]; a = up + y / RF; c, s = np.cos(turn), np.sin(turn); R = np.array([[1, 0, 0], [0, np.cos(a), np.sin(a)], [0, -np.sin(a), np.cos(a)]]) @ [[c, -s, 0], [s, c, 0], [0, 0, 1]]
        for i, (n, m) in enumerate(Z['names']):
            if n == z: v = Z[f'{i}_v'].astype('f8'); v = tight(v, HOLES[k:]) if z == 'panel' else v; A.append((z, m, ((v + [0, 0, RF + out]) @ R.T + [CX + x, YC, 0]).astype('f4'), (Z[f'{i}_n'] @ R.T).astype('f4'), Z[f'{i}_t'], Z[f'{i}_uv'], Z[f'{i}_c']))
    return A
def tight(v, holes):
    """The panel with the rims of its open holes a good millimetre further in. The film renderer draws a screw over the picture of the hole, and along the edge of the head each pixel lets some of that picture through: there it has to be paint, not the dark of the hole."""
    v = v.copy(); u = np.arctan2(v[:, 1], v[:, 2] + RF) * RF
    for x, y in holes: q = np.stack([v[:, 0] - x, u - y], 1); k = abs(np.hypot(*q.T) - .0101) < 2e-4; v[k, :2] -= q[k] * (1 - .0088 / .0101)
    return v
def cut(v, n, t, uv, c):
    """Take the squares round the access panel out of the skin. The finer sheet with the opening in it, drawn up in props.py, fills the place."""
    x, y = squares(); p = np.stack([v[:, 0] - CX, (np.arctan2(v[:, 1] - YC, v[:, 2]) - np.arcsin((CY['panel8'] - YC) / RF)) * RF], 1); gone = ((p > [x[0] - 1e-3, y[0] - 1e-3]) & (p < [x[-1] + 1e-3, y[-1] + 1e-3])).all(1) & (v[:, 2] > 0); k, t = np.unique(t[~gone[t].all(1)], return_inverse=True); return v[k], n[k], t.reshape(-1, 3).astype('i4'), uv[k], c[k]

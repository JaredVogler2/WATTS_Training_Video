"""The part of the airframe a study works on: splice strap or access panel opening, in world space."""
import numpy as np
YC, RF = 3.9, 2.9; CY = dict(strap6=2.86, strap4=2.86, panel8=2.98, panel8f=2.98, lid=2.98); CX = -14.6
SKIN = (-20.2, -9.6, 60, 5.45, 1.25, 50)     # the sheet of skin with the job on it: from, to and corners along x, then the same in height along the arc
def squares(x=.60, y=.46):
    """Lines of that sheet round the access panel, as far out as the skin is drawn finer there: distances from the middle of the panel, along x and up the arc."""
    a, b = (np.arccos((q - YC) / RF) for q in SKIN[3:5]); L = np.linspace(*SKIN[:3]) - CX, ((np.arccos((CY['panel8'] - YC) / RF) - np.linspace(a, b, SKIN[5])) * RF)[::-1]; return [q[np.searchsorted(q, -r) - 1:np.searchsorted(q, r) + 1] for q, r in zip(L, (x, y))]
def extras(D, wp):
    """What stands on the skin for a study: a strap, the opening for the access panel (panel8), or that opening with the panel in place (panel8f)."""
    Z = np.load(f'{D}/props.npz'); part = dict(panel8=dict(opening=0), panel8f=dict(opening=0, panel=.0015)).get(wp, {wp: 0}); a = np.arcsin((CY[wp] - YC) / RF); R = np.array([[1, 0, 0], [0, np.cos(a), np.sin(a)], [0, -np.sin(a), np.cos(a)]]); o = np.array([CX, YC, 0]); return [(z, m, ((Z[f'{i}_v'].astype('f8') + [0, 0, RF + part[z]]) @ R.T + o).astype('f4'), (Z[f'{i}_n'] @ R.T).astype('f4'), Z[f'{i}_t'], Z[f'{i}_uv'], Z[f'{i}_c']) for i, (z, m) in enumerate(Z['names']) if z in part]
def cut(v, n, t, uv, c):
    """Take the squares round the access panel out of the skin. The finer sheet with the opening in it, drawn up in props.py, fills the place."""
    x, y = squares(); p = np.stack([v[:, 0] - CX, (np.arctan2(v[:, 1] - YC, v[:, 2]) - np.arcsin((CY['panel8'] - YC) / RF)) * RF], 1); gone = ((p > [x[0] - 1e-3, y[0] - 1e-3]) & (p < [x[-1] + 1e-3, y[-1] + 1e-3])).all(1) & (v[:, 2] > 0); k, t = np.unique(t[~gone[t].all(1)], return_inverse=True); return v[k], n[k], t.reshape(-1, 3).astype('i4'), uv[k], c[k]

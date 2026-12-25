"""Keep a tucked shirt behind the belt. The solver lets the last inch of a shirt move a little: now and then a corner of it came
through the leather, and in a deep crouch its cut edge rose out of the waistband. Only cloth at the height of the belt is touched.
Runs after the shirts are simulated; running it twice changes nothing.

    python tuck.py /opt/work take/level-1_red_shirt.f32 … [--dry]
"""
import pickle, sys, numpy as np
from scipy.spatial import cKDTree
def band(W, who):
    """The points of the shirt behind the belt, each with the way out and how far it may go: to 1 mm behind the face of the belt.
    Shirt and belt do not follow quite the same bones, so both sets of weights are needed."""
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); P = {p['name']: p for p in (P if isinstance(P, list) else P['parts'])}; v = np.load(f'{W}/cloth/{who}_shirt.npz')['v'].astype('f8')
    if 'belt' not in P: return None
    B, S = P['belt'], P['shirt']; b, t = B['v'].astype('f8'), B['t']; c = (b.min(0) + b.max(0)) / 2; near = np.where((v[:, 1] > b[:, 1].min()) & (v[:, 1] < b[:, 1].max()) & (np.abs(v[:, 0]) < .25))[0]; A, E1, E2 = b[t[:, 0]], b[t[:, 1]] - b[t[:, 0]], b[t[:, 2]] - b[t[:, 0]]; I, top, out = [], [], []
    for i in near:   # outward from the middle of the body, at the height of this point
        p = v[i]; d = np.array([p[0] - c[0], 0, p[2] - c[2]]); r = np.linalg.norm(d); d /= r; q = np.cross(d, E2); det = (E1 * q).sum(1); ok = np.abs(det) > 1e-14; k = 1 / np.where(ok, det, 1); s = np.array([c[0], p[1], c[2]]) - A; a = (s * q).sum(1) * k; w = np.cross(s, E1); e = (w @ d) * k; h = (E2 * w).sum(1) * k; hit = ok & (a >= 0) & (e >= 0) & (a + e <= 1) & (h > 0)
        if hit.any(): I.append(i); top.append(h[hit].max() - r - .001); out.append(d)
    I = np.array(I); at = np.zeros(len(v), int); at[S['ci']] = np.arange(len(S['ci'])); j = cKDTree(b).query(v[I])[1]; edge = b[:, 1].max(); y = v[I, 1]; high = np.where(y < edge - .012, edge - .004 - .35 * (edge - .004 - y), 9.)   # the lower rows may rise in the waistband, not out of it
    return I, np.array(top), np.array(out), v[I], edge, high, (S['wi'][at[I]], S['ww'][at[I]]), (B['wi'][j], B['ww'][j])
def tuck(W, path, write=True):
    take, who = path[:-4].split('/')[-1].split('_')[:2]; Z = band(W, who); n = len(np.load(f'{W}/cloth/{who}_shirt.npz')['v']); O = np.memmap(path, 'f4', 'r+' if write else 'r').reshape(-1, n, 3); hit = rose = 0; worst = most = 0.
    if Z is None: return f'no belt in {len(O)} frames'
    I, top, out, v, edge, high, (si, sw), (bi, bw) = Z; M = np.memmap(f'{W}/take/{take}_{who}.f32', 'f4', 'r').reshape(len(O), -1, 3, 4)
    for a in range(0, len(O), 256):
        m = np.array(M[a:a + 256], 'f8'); As, Ab = (np.einsum('nk,fnkij->fnij', w, m[:, i]) for i, w in ((si, sw), (bi, bw))); o = np.array(O[a:a + 256, I]); x = np.linalg.solve(Ab[..., :3], (np.einsum('fnij,fnj->fni', As[..., :3], v + o.astype('f8')) + As[..., 3] - Ab[..., 3])[..., None])[..., 0]   # where each point lies for the belt
        up = x[..., 1] - high; up = np.where(up > 2e-6, up, 0); x[..., 1] -= up; over = ((x - v) * out).sum(2) - top; over = np.where((over > 2e-6) & (x[..., 1] < edge + .002), over, 0); x -= over[..., None] * out; k = (up > 0) | (over > 0)
        if not k.any(): continue
        hit += int((over > 0).sum()); worst = max(worst, float(over.max())); rose += int((up > 0).any(1).sum()); most = max(most, float(up.max()))
        if write: q = np.linalg.solve(As[..., :3], (np.einsum('fnij,fnj->fni', Ab[..., :3], x) + Ab[..., 3] - As[..., 3])[..., None])[..., 0] - v; o[k] = q[k]; O[a:a + 256, I] = o
    return f'{hit / len(O):.1f} points a frame put behind the belt, by up to {worst * 1e3:.1f} mm; edge held in the waistband in {rose} of {len(O)} frames, by up to {most * 1e3:.1f} mm'
if __name__ == '__main__':
    W = sys.argv[1]; dry = '--dry' in sys.argv
    for p in sys.argv[2:]:
        if p != '--dry': print(p.split('/')[-1] + (' would need: ' if dry else ': ') + tuck(W, p if p.startswith('/') else f'{W}/{p}', not dry), flush=True)

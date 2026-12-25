"""Keep a tucked shirt behind the belt. The solver knows nothing of the belt, and to it a shirt lies over the trousers: in a deep bend
or on the stairs the cloth above the belt slumped down in front of the leather, and its cut edge hung out below. Here the belt holds
it: the shirt goes down inside the waistband, stands out above it no flatter than a fold does, and what is tucked in neither rises out
of the waistband nor hangs out under it.
Runs after the shirts are simulated; running it twice changes nothing.

    python tuck.py /opt/work take/level-1_red_shirt.f32 … [--dry]
"""
import pickle, sys, numpy as np
from scipy.spatial import cKDTree
RISE, DEEP, LIP = 2.2, .018, .004      # how far cloth may stand out for every step it is above the waistband; how far in it goes below; the waistband ends that much above the belt
def band(W, who):
    """The points of the shirt that can come to the belt, and the belt as they meet it: its middle, its edges and how far out it lies
    in every direction. Shirt and belt do not follow quite the same bones, so both sets of weights are needed."""
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); P = {p['name']: p for p in (P if isinstance(P, list) else P['parts'])}; v = np.load(f'{W}/cloth/{who}_shirt.npz')['v'].astype('f8')
    if 'belt' not in P: return None
    B, S = P['belt'], P['shirt']; b = B['v'].astype('f8'); c = (b.min(0) + b.max(0)) / 2; lo, hi = b[:, 1].min(), b[:, 1].max()
    f = b - c; a, r = np.arctan2(f[:, 0], f[:, 2]), np.hypot(f[:, 0], f[:, 2]); k = np.round(a / (2 * np.pi) * 360).astype(int); back = np.full(361, 9.); np.minimum.at(back, k + 180, r); back[0] = back[360] = min(back[0], back[360]); some = np.nonzero(back < 9)[0]; back = np.interp(np.arange(361), some, back[some])
    seen = np.zeros(len(v), bool); seen[S['ci'][S['t']]] = True; I = np.where(seen & (v[:, 1] < hi + .13) & (np.abs(v[:, 0]) < .25))[0]; at = np.zeros(len(v), int); at[S['ci']] = np.arange(len(S['ci'])); j = cKDTree(b).query(v[I])[1]; y = v[I, 1]
    high = np.where(y < hi - .012, hi - .004 - .35 * (hi - .004 - y), 9.)   # the lower rows may rise in the waistband, not out of it
    return I, v[I], (c, lo, hi, back), high, (S['wi'][at[I]], S['ww'][at[I]]), (B['wi'][j], B['ww'][j])
def tuck(W, path, write=True, frames=None):
    take, who = path[:-4].split('/')[-1].split('_')[:2]; Z = band(W, who); n = len(np.load(f'{W}/cloth/{who}_shirt.npz')['v']); O = np.memmap(path, 'f4', 'r+' if write else 'r').reshape(-1, n, 3)
    if Z is None: return f'no belt in {len(O)} frames'
    I, v, (c, lo, hi, back), high, (si, sw), (bi, bw) = Z; M = np.memmap(f'{W}/take/{take}_{who}.f32', 'f4', 'r').reshape(len(O), -1, 3, 4); hit = np.zeros(3); far = np.zeros(3)
    for a in range(0, len(O), 128):
        m = np.array(M[a:a + 128], 'f8'); As, Ab = (np.einsum('nk,fnkij->fnij', w, m[:, i]) for i, w in ((si, sw), (bi, bw))); o = np.array(O[a:a + 128, I]); x = np.linalg.solve(Ab[..., :3], (np.einsum('fnij,fnj->fni', As[..., :3], v + o.astype('f8')) + As[..., 3] - Ab[..., 3])[..., None])[..., 0]   # where each point lies for the belt
        up = np.maximum(x[..., 1] - high, 0); down = np.maximum(lo + .004 - x[..., 1], 0); up, down = np.where(up > 2e-6, up, 0), np.where(down > 2e-6, down, 0); x[..., 1] += down - up
        d = x[..., [0, 2]] - c[[0, 2]]; r = np.maximum(np.hypot(d[..., 0], d[..., 1]), 1e-6); g = np.arctan2(d[..., 0], d[..., 1]) / (2 * np.pi) * 360 + 180; over = r - (np.interp(g, np.arange(361), back) + np.maximum(RISE * (x[..., 1] - hi - LIP), -DEEP)); over = np.where(over > 2e-6, over, 0); x[..., [0, 2]] -= d * (over / r)[..., None]
        for k, q in enumerate((over, up, down)): hit[k] += (q > 0).any(1).sum(); far[k] = max(far[k], q.max())
        k = (over > 0) | (up > 0) | (down > 0)
        if write and k.any(): q = np.linalg.solve(As[..., :3], (np.einsum('fnij,fnj->fni', Ab[..., :3], x) + Ab[..., 3] - As[..., 3])[..., None])[..., 0] - v; o[k] = q[k]; O[a:a + 128, I] = o
    return f'of {len(O)} frames, cloth put inside the waistband in {int(hit[0])}, by up to {far[0] * 1e3:.1f} mm; held in the waistband in {int(hit[1])}, by up to {far[1] * 1e3:.1f} mm; drawn up behind it in {int(hit[2])}, by up to {far[2] * 1e3:.1f} mm'
if __name__ == '__main__':
    W = sys.argv[1]; dry = '--dry' in sys.argv
    for p in sys.argv[2:]:
        if p != '--dry': print(p.split('/')[-1] + (' would need: ' if dry else ': ') + tuck(W, p if p.startswith('/') else f'{W}/{p}', not dry), flush=True)

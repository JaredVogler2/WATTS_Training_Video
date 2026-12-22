"""Tint the scalp under the hair, so skin does not glint between strands at a distance.

    python scalp.py /opt/work [who...]   → ctex/<who>_skin_h.webp
"""
import sys, os, pickle, numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__)); from raster import raster
from scipy.spatial import cKDTree
W = sys.argv[1]; COL = dict(red=((94, 68, 49), .62), orange=((25, 18, 14), .8), qa=((86, 61, 42), .92))
for who in (sys.argv[2:] or list(COL)):
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); s = next(p for p in P if p['name'] == 'skin'); v, t, uv = s['v'].astype('f8'), s['t'], s['uv']; h = np.load(f'{W}/wear/hair_{who}.npz'); r = h['p'][:, 0]; n = len(r) - dict(red=660, orange=660, qa=520)[who]; r = r[:n]; ey = v[:, 1].max() - .125
    T = cKDTree(r); near = np.linalg.norm(v - r.mean(0), axis=1) < .2; w = np.zeros(len(v)); k = np.flatnonzero(near); c = np.array([len(q) for q in T.query_ball_point(v[k], .005)]) / (np.pi * .5 ** 2); w[k] = c; ref = np.percentile(c[c > 4], 45); w = np.clip(w / ref, 0, 1) ** .6; print(who, 'strands/cm2 mid-scalp', round(ref), 'tinted vertices', int((w > .1).sum()))
    im = cv2.imread(f'{W}/ctex/{who}_skin_c.webp').astype('f4'); N = im.shape[0]; f = w[t].max(1) > 0; tid, b, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), t[f], N, N); m = tid >= 0; A = np.zeros((N, N), 'f4'); A[m] = (w[t[f]][tid[m]] * b[m]).sum(1); A = cv2.GaussianBlur(cv2.dilate(A, np.ones((5, 5))), (0, 0), 5); rng = np.random.default_rng(3); g = cv2.GaussianBlur(rng.normal(size=(N, N)).astype('f4'), (0, 0), 1.2); g /= g.std(); a = np.clip(A * COL[who][1] * (1 + .12 * g), 0, 1)[..., None]; col = np.array(COL[who][0][::-1], 'f4') * (.8 + .1 * g[..., None]); cv2.imwrite(f'{W}/ctex/{who}_skin_h.webp', np.clip(im * (1 - a) + col * a, 0, 255).astype('u1'), [cv2.IMWRITE_WEBP_QUALITY, 93])

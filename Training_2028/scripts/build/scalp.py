"""Tint and mark the scalp under the hair, so skin does not glint between strands.

    python scalp.py /opt/work [who...]   → ctex/<who>_skin_h.webp
"""
import sys, os, pickle, numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__)); from raster import raster
from scipy.spatial import cKDTree
W = sys.argv[1]; COL = dict(red=((178, 128, 88), .5), orange=((40, 28, 21), .8), qa=((128, 88, 58), .85))
for who in (sys.argv[2:] or list(COL)):
    P = pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')); s = next(p for p in P if p['name'] == 'skin'); v, t, uv = s['v'].astype('f8'), s['t'], s['uv']; h = np.load(f'{W}/wear/hair_{who}.npz'); r = h['p'][:, 0]; n = len(r) - dict(red=660, orange=660, qa=520)[who]; r = r[:n]; ey = v[:, 1].max() - .125
    T = cKDTree(r); near = np.linalg.norm(v - r.mean(0), axis=1) < .2; w = np.zeros(len(v)); k = np.flatnonzero(near); c = np.array([len(q) for q in T.query_ball_point(v[k], .005)]) / (np.pi * .5 ** 2); w[k] = c; ref = np.percentile(c[c > 4], 45); w = np.clip(w / ref, 0, 1) ** .6; print(who, 'strands/cm2 mid-scalp', round(ref), 'tinted vertices', int((w > .1).sum()))
    im = cv2.imread(f'{W}/ctex/{who}_skin_c.webp').astype('f4'); N = im.shape[0]
    if who == 'orange':     # The source paints curls on his scalp. Real strands grow there, so the paint becomes an even shade that fades out at the temples.
        ss = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1)); y = v[:, 1] - v[:, 1].max() + .1136; z = np.maximum(ss(np.degrees(np.arctan2(np.abs(v[:, 0]), v[:, 2] - .03)) + 10 * ss(y, .012, .026), 36, 46), ss(y, .046, .056)) * ss(y, -.075, -.045) * (np.abs(v[:, 0]) < .079); f = z[t].max(1) > 0; tid, b, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), t[f], N, N); m = tid >= 0; Q = np.zeros((N, N), 'f4'); Q[m] = (z[t[f]][tid[m]] * b[m]).sum(1); Q = cv2.GaussianBlur(Q, (0, 0), 4); blur = lambda q: cv2.GaussianBlur(q * m[..., None], (0, 0), 24); one = np.ones((N, N, 3), 'f4'); im += Q[..., None] * (blur(im * np.maximum(1, 36 / np.maximum(im.mean(-1, keepdims=True), 1))) / np.maximum(blur(one), .02) - im)
    f = w[t].max(1) > 0; tid, b, _ = raster(uv[:, 0] * N, (1 - uv[:, 1]) * N, np.zeros(len(uv)), t[f], N, N); m = tid >= 0; A = np.zeros((N, N), 'f4'); A[m] = (w[t[f]][tid[m]] * b[m]).sum(1); soft = dict(red=34, qa=14).get(who, 5); S = cv2.GaussianBlur(m.astype('f4'), (0, 0), soft); A = np.where(S > .02, cv2.GaussianBlur(A * m, (0, 0), soft) / np.maximum(S, .02), 0).astype('f4'); A = np.clip(A * 2 - 1, 0, 1) if soft > 5 else A;   # even up to the seams; under short sides it fades in from the hairline
    rng = np.random.default_rng(3); g = cv2.GaussianBlur(rng.normal(size=(N, N)).astype('f4'), (0, 0), 1.2); g /= g.std(); a = np.clip(A * COL[who][1] * (1 + .12 * g), 0, 1)[..., None]; col = np.array(COL[who][0][::-1], 'f4') * (.8 + .1 * g[..., None]); cv2.imwrite(f'{W}/ctex/{who}_skin_h.webp', np.clip(np.dstack([im * (1 - a) + col * a, 255 - 200 * A]), 0, 255).astype('u1'), [cv2.IMWRITE_WEBP_QUALITY, 93])      # alpha: how much hair stands here. The renderer takes the shine off the scalp there

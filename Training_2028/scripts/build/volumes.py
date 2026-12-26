"""Fit the simple shapes that stand for a body in the arm solver, so that no hand or elbow goes through it.

    python volumes.py /opt/work ../../static/assets/live/rigs.json

Flat ovals up the trunk, tapered tubes down the legs, each carried by one bone. They are the skin plus the clothes
as an arm would press them. Written as `body` into every rig: [bone, x, y, z, radius, x, y, z, radius] in the bind pose.
"""
import sys, json, pickle, numpy as np
W, live = sys.argv[1:3]; R = {}
for who in ('red', 'orange', 'qa'):
    Z = np.load(f'{W}/people/{who}.npz'); bn = [str(b) for b in Z['bones']]; H = dict(zip(bn, Z['heads'])); v, w = Z['skin_v'], Z['skin_w']; own = lambda *p: w[:, [i for i, b in enumerate(bn) if b.startswith(p)]].sum(1)
    arms = own('upperarm', 'lowerarm', 'wrist', 'finger', 'shoulder', 'clavicle') > .3; belt = next((p['v'] for p in pickle.load(open(f'{W}/wear/{who}.pkl', 'rb')) if p['name'] == 'belt'), np.zeros((0, 3))); body = []
    S = [H['root'][1] - .05, H['root'][1] + .02, H['spine04'][1] - .015, H['spine04'][1] + .05, H['spine03'][1] + .055, H['spine02'][1] + .055, H['spine02'][1] + .11, H['spine01'][1] + .02, H['spine01'][1] + .075]
    for y, b in zip(S, ('root', 'root', 'spine05', 'spine04', 'spine03', 'spine02', 'spine02', 'spine01', 'spine01')):
        p = v[~arms & (abs(v[:, 1] - y) < .015)]; q = belt[abs(belt[:, 1] - y) < .03]; lo, hi = p[:, 2].min(), p[:, 2].max(); x = np.percentile(abs(p[:, 0]), 99)
        if y > S[6]: lo, hi = np.percentile(p[:, 2], [2, 98])
        if len(q): lo, hi, x = min(lo, q[:, 2].min()), max(hi, q[:, 2].max()), max(x, abs(q[:, 0]).max())
        r = (hi - lo) / 2; h = max(.005, x - r); body.append([b, -h, y, (lo + hi) / 2, r + .004, h, y, (lo + hi) / 2, r + .004])
    hd = v[own('head', 'jaw', 'eye', 'orbic') > .6]; c = (hd.min(0) + hd.max(0)) / 2; r = (np.ptp(hd[:, 0]) + np.ptp(hd[:, 2])) / 4 + .02; body.append(['spine01', 0, c[1] - .045, c[2] + .005, r, 0, c[1] + .03, c[2] - .005, r])     # the head, with cap and glasses
    for s, sg in (('L', 1), ('R', -1)):
        for b, a, c, top, end in (('upperleg02', H['upperleg01.' + s], H['lowerleg01.' + s], .17, .97), ('lowerleg01', H['lowerleg01.' + s], H['foot.' + s], .02, .5), ('lowerleg02', H['lowerleg01.' + s], H['foot.' + s], .5, .92)):
            u = (c - a) / np.linalg.norm(c - a); L = np.linalg.norm(c - a); m = own(('upperleg' if 'upper' in b else 'lowerleg')) > .5; m &= v[:, 0] * sg > .004; q = v[m]; t = (q - a) @ u / L; out = []
            for k in (top, (top + end) / 2, end):
                g = q[abs(t - k) < .03]; ctr = np.array([(g[:, 0].min() + g[:, 0].max()) / 2, 0, (g[:, 2].min() + g[:, 2].max()) / 2]); ctr[1] = (a + (c - a) * k)[1]; r = (np.ptp(g[:, 0]) + np.ptp(g[:, 2])) / 4 + .007; out.append([*ctr, r])
            body += [[f'{b}.{s}', *out[0], *out[1]], [f'{b}.{s}', *out[1], *out[2]]]
    f = f'{W}/people/{who}_rig.json'; rig = json.load(open(f)); rig['body'] = [[b, *[round(float(x), 4) for x in q]] for b, *q in body]; json.dump(rig, open(f, 'w'), separators=(',', ':')); R[who] = rig
    print(who, len(body), 'shapes'); [print('  ', q) for q in rig['body'][:12]]
json.dump(R, open(live, 'w'), separators=(',', ':'))
